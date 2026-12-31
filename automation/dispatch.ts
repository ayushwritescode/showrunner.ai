// Who gets which ticket, and what a command in ClickUp leads to. Pure: it reads a picture of ClickUp and of the
// claims, and answers with a list of actions. The same picture always gives the same answer, so a wake-up that
// arrives twice changes nothing the second time. The server carries the actions out (server/dispatcher.ts); it decides nothing itself.
import { problem, type FactoryEvent, type Kind } from "../contracts/events.ts";
import { redactLong } from "../contracts/redact.ts";
import { given, type Lesson } from "./lessons.ts";

export const COMMANDS = ["Ready", "Hold", "Resume", "Cancel", "Reassign", "Retry"] as const;
export type Command = (typeof COMMANDS)[number];
export interface Ticket { kind?: Kind;
  id: string; ref: string; title: string; url?: string; status: string; command?: Command; project?: string; weight?: number; priority: number; since: string;
  /** The engineer a person chose. Respected or left waiting, never replaced. */
  chosen?: string; scope?: number; approvedScope?: number; criteria?: string; description: string; cycle: number;
  /** A person has seen that the old session has ended. */
  stopConfirmed: boolean; corrections: number; maxAttempts?: number;
  /** A person marked it as urgent: it goes first. It takes the same way with the same checks. */
  urgent?: boolean;
  /** The local apps and databases to work with. Empty: what the project normally uses. */
  environment?: string;
  /** Why a person declined the last production request, in their own words. */
  returned?: string;
  /** Nobody gave a command: with the automatic start its place in the list is the order. */
  unasked?: true;
}
export interface Engineer { id: string; name: string; projects: string[]; available: boolean; paused: boolean; points: number; teams: number; reserved: number }
export type ClaimState = "starting" | "running" | "uncertain" | "released";
export interface Claim {
  key: string; ticket: string; ref: string; workflow: string; cycle: number; attempt: number; engineer: string; project: string; weight: number; scope: number;
  state: ClaimState; branch: string; at: string; session?: string; sessionUrl?: string; reason?: string;
  /** Claude's limit was reached: no session began, so it is no attempt of the ticket, and its engineer rests a while. */
  refused?: string;
}
export interface Project { id: string; repos: string[]; base: string; profile: string; engineers?: string[]; environment?: string;
  /** "write", also when left out: every ticket adds tests for what it changes. "existing": tickets only run and repair the tests that exist. */
  tests?: "write" | "existing";
  /** Tickets of this project at the same time. One, also when left out: they share one staging, and a second deployment would spoil the first one's test. */
  atOnce?: number }
export interface Picture { now: string; workspace: string; tickets: Ticket[]; engineers: Engineer[]; claims: Claim[]; projects: Project[];
  /** Every environment with its repositories. */
  environments: Record<string, string[]>;
  /** What earlier sessions learned, by project. */
  lessons?: Record<string, Lesson[]>;
  /** Every ticket of the delivery list, also those with nothing to do now, such as one whose production request waits. */
  all?: Ticket[] }
/** Another open ticket of the same project, for the session that starts. */
export interface Other { ticket: string; title: string; status: string; branch: string }
export type Action =
  | { do: "launch"; key: string; ticket: string; engineer: string; route: string; claim: Claim; text: string; fields: Record<string, string | number>; events: FactoryEvent[] }
  | { do: "claim"; key: string; ticket: string; change: Partial<Claim>; events: FactoryEvent[] }
  | { do: "ticket"; ticket: string; status?: string; reason?: string; clearCommand?: true; clearStop?: true; engineer?: string; fields?: Record<string, string | number>; events: FactoryEvent[] }
  | { do: "lessons"; project: string; list: Lesson[] }
  | { do: "alert"; ticket: string; reason: string };

export const MOST_TEXT = 60_000;
const REST = 30 * 60_000, STARVING = 24 * 3_600_000, ANSWER_BY = 5 * 60_000;
const UNSURE = "It is not known whether the session began. Look for it in Claude. If it is there, let it work. If not, tick Session stopped and give Retry";
const live = (c: Claim) => c.state !== "released";
/** A ticket that waits for a person keeps its session and its branch, but not its place: others go on meanwhile. Where it is not known whether a session runs, the place stays taken. */
const waits = (t?: Ticket) => t?.status === "Needs attention" || t?.status === "On hold";
const works = (c: Claim, tickets: Ticket[]) => live(c) && !(c.state === "running" && waits(tickets.find(t => t.id === c.ticket)));
/** The open tickets of a project that already have a branch, the last begun first. */
function beside(t: Ticket, all: Ticket[], claims: Claim[]): Other[] {
  const last = (id: string) => claims.filter(c => c.ticket === id && c.project === t.project && !c.refused).sort((a, b) => b.attempt - a.attempt)[0];
  return all.filter(o => o.id !== t.id && o.project === t.project && o.status !== "Released" && o.status !== "Cancelled").flatMap(o => { const c = last(o.id); return c ? [{ o, c }] : []; })
    .sort((a, b) => Date.parse(b.c.at) - Date.parse(a.c.at)).slice(0, 10).map(({ o, c }) => ({ ticket: o.ref, title: redactLong(o.title, 200), status: o.status, branch: c.branch }));
}
const OCCUPIED = "Another ticket of this project is being worked on";
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export const workflowId = (t: { ref: string; cycle: number }) => `wf-${t.ref}-${String(t.cycle).padStart(2, "0")}`;

/** The dispatcher's own events only count upwards: the clock, plus the place in this answer. */
function reporter(now: string) {
  let n = Date.parse(now);
  return (workflow: string, type: string, data: Record<string, unknown>, attempt?: number): FactoryEvent => {
    const seq = n++;
    const e = { v: 1, id: `factory-${workflow}-${seq}`, workflow, ...(attempt && { attempt: `a${attempt}` }), source: "factory", seq, at: new Date(now).toISOString(), type, data } as FactoryEvent;
    const why = problem(e);
    if (why) throw new Error(why);
    return e;
  };
}

/** What a person chose for the ticket or the project. Undefined: the agent looks at the work and chooses. */
const chosen = (t: Ticket, p: Project) => t.environment ?? p.environment;
const holds = (has: string[], repos: string[]) => repos.every(r => has.some(x => x.toLowerCase() === r.toLowerCase()));
/** A routine in Claude has a fixed set of repositories. The widest one that fits leaves the agent the most to choose from; more repositories cost only seconds. */
export function machineOf(p: Project, want: string | undefined, environments: Record<string, string[]>): string | undefined {
  const need = [...p.repos, ...(want === undefined ? [] : environments[want]!)];
  return Object.keys(environments).filter(n => holds(environments[n]!, need)).sort((a, b) => environments[b]!.length - environments[a]!.length || a.localeCompare(b))[0];
}

/** Why a ticket cannot start yet, whoever would take it. */
function unready(t: Ticket, projects: Project[], environments: Record<string, string[]>): string | null {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,40}$/.test(t.ref)) return "The ticket has no usable number";
  const p = projects.find(p => p.id === t.project), e = p && chosen(t, p);
  if (!p) return "Choose a project that the factory knows";
  if (e !== undefined && !Object.hasOwn(environments, e)) return `The factory does not know the environment "${e}"`;
  if (e !== undefined && !holds(environments[e]!, p.repos)) return `The environment "${e}" does not hold this project's repository`;
  if (!machineOf(p, e, environments)) return "No environment holds this project's repository";
  if (![1, 2, 3].includes(t.weight!)) return "Choose a weight: 1, 2 or 3";
  if (!t.criteria?.trim()) return "Acceptance criteria are missing";
  if (!t.scope || t.scope !== t.approvedScope) return "The latest scope is not approved yet";
  return null;
}

export function choose(t: Ticket, engineers: Engineer[], claims: Claim[], allowed?: string[], not?: string): { engineer: Engineer } | { reason: string } {
  const load = (e: Engineer) => { const mine = claims.filter(c => live(c) && c.engineer === e.id); return { teams: mine.length, points: e.reserved + mine.reduce((n, c) => n + c.weight, 0) }; };
  const lastFor = (e: Engineer) => Math.max(0, ...claims.filter(c => c.engineer === e.id).map(c => Date.parse(c.at)));
  const pool = t.chosen ? engineers.filter(e => e.id === t.chosen) : engineers.filter(e => e.id !== not);
  if (!pool.length) return { reason: t.chosen ? "The chosen engineer is not in the capacity list" : "Nobody else is in the capacity list" };
  const who = t.chosen ? pool[0]!.name : "Nobody";
  const fits = pool.filter(e => e.available && !e.paused);
  if (!fits.length) return { reason: t.chosen ? `${who} is not available` : "Nobody is available" };
  const skilled = fits.filter(e => e.projects.includes(t.project!) && (!allowed || allowed.includes(e.id)));
  if (!skilled.length) return { reason: `${who} ${t.chosen ? "is not" : "available is"} set up for this project` };
  const free = skilled.filter(e => { const l = load(e); return e.points > 0 && l.teams < e.teams && l.points + t.weight! <= e.points; });
  if (!free.length) return { reason: `${who} has ${t.chosen ? "no " : ""}enough free capacity` };
  const share = (e: Engineer) => (load(e).points + t.weight!) / e.points;
  free.sort((a, b) => share(a) - share(b) || lastFor(a) - lastFor(b) || (a.id < b.id ? -1 : 1));
  return { engineer: free[0]! };
}

export function plan(p: Picture): Action[] {
  const out: Action[] = [], event = reporter(p.now), claims = p.claims.map(c => ({ ...c }));
  const queue: { t: Ticket; not?: string }[] = [], on = new Set<string>(); // on: goes on in this very moment
  const busy = (c: Claim) => works(c, p.tickets) || (live(c) && on.has(c.ticket));
  const state = (t: Ticket, status: string, reason?: string) => event(workflowId(t), "workflow.state", { state: status, ...(reason && { reason: short(reason, 300) }) });
  /** Writes only what differs, so that its own change does not wake it for ever. */
  const tell = (t: Ticket, status: string, reason?: string, more: { clearCommand?: true; clearStop?: true } = {}) => {
    if (t.status === status && !more.clearCommand && !more.clearStop && !reason) return;
    out.push({ do: "ticket", ticket: t.id, status, reason, ...more, events: t.status === status ? [] : [state(t, status, reason)] });
  };
  const change = (c: Claim, to: Partial<Claim>, events: FactoryEvent[] = []) => { Object.assign(c, to); out.push({ do: "claim", key: c.key, ticket: c.ticket, change: to, events }); };
  const release = (t: Ticket, c: Claim, reason: string) => change(c, { state: "released", reason }, [event(c.workflow, "attempt.ended", { reason }, c.attempt)]);

  for (const t of p.tickets) {
    const c = claims.find(x => x.ticket === t.id && live(x));
    const sure = t.stopConfirmed;
    if (c?.state === "starting" && Date.parse(p.now) - Date.parse(c.at) > ANSWER_BY) { // the dispatcher broke off between the claim and the answer
      change(c, { state: "uncertain", reason: "No answer was written down" });
      if (!sure) { tell(t, "Needs attention", UNSURE); continue; }
    }
    if (c && c.scope !== t.scope && t.command !== "Resume" && t.command !== "Cancel" && t.command !== "Hold" && t.status !== "Needs attention") {
      tell(t, "Needs attention", "The scope changed during the work. Approve it and give Resume, or Cancel. Until then nothing goes to staging or production"); continue;
    }
    switch (t.command) {
      case "Hold": tell(t, "On hold", c && t.status !== "On hold" ? "Ask the session to stop at its next checkpoint, or stop it in Claude" : undefined); break;
      case "Cancel":
        if (c && !sure) { if (t.status !== "Needs attention") tell(t, "Needs attention", "Cancelled, but the session may still run. Stop it in Claude, then tick Session stopped"); break; }
        if (c) release(t, c, "Cancelled");
        tell(t, "Cancelled", undefined, { clearCommand: true, ...(sure && { clearStop: true }) }); break;
      case "Resume":
        if (!c) { queue.push({ t }); break; }
        if (!t.scope || t.scope !== t.approvedScope) { if (t.status !== "Needs attention") tell(t, "Needs attention", "Approve the latest scope first"); break; }
        if (c.scope !== t.scope) change(c, { scope: t.scope });
        if (waits(t) && claims.filter(x => x !== c && x.project === c.project && works(x, p.tickets)).length >= (p.projects.find(x => x.id === c.project)?.atOnce ?? 1)) { out.push({ do: "ticket", ticket: t.id, status: t.status, reason: `${OCCUPIED}. This one goes on when that is done`, events: [] }); break; }
        on.add(t.id);
        tell(t, "Building", undefined, { clearCommand: true }); break;
      case "Reassign": case "Retry": {
        if (c && !sure) { if (t.status !== "Needs attention") tell(t, "Needs attention", "Stop the old session in Claude and tick Session stopped. Only then a new one may start"); break; }
        if (c) { release(t, c, t.command === "Retry" ? "Tried again" : "Given to somebody else"); out.push({ do: "ticket", ticket: t.id, clearStop: true, events: [] }); }
        queue.push({ t, ...(t.command === "Reassign" && c && { not: c.engineer }) }); break;
      }
      case "Ready": if (!c) queue.push({ t }); else if (t.status === "Queued") tell(t, c.state === "running" ? "Building" : "Starting", undefined, { clearCommand: true }); break;
    }
  }

  queue.sort((a, b) => Number(b.t.urgent ?? false) - Number(a.t.urgent ?? false) || a.t.priority - b.t.priority || Date.parse(a.t.since) - Date.parse(b.t.since) || (a.t.id < b.t.id ? -1 : 1));
  for (const { t, not } of queue) {
    const wait = (reason: string) => {
      const events = t.status === "Queued" ? [] : [event(workflowId(t), "workflow.queued", { ticket: t.ref, title: short(t.title, 200), project: t.project ?? "unknown", cycle: t.cycle, ...(t.kind && { kind: t.kind }), ...(t.url && { ticket_url: t.url }) }), state(t, "Queued", reason)];
      out.push({ do: "ticket", ticket: t.id, status: "Queued", reason, events });
      if (!t.unasked && Date.parse(p.now) - Date.parse(t.since) > STARVING) out.push({ do: "alert", ticket: t.id, reason: `${t.ref} has been waiting for more than a day. ${reason}` });
    };
    const no = unready(t, p.projects, p.environments);
    if (no) { wait(no); continue; }
    const project = p.projects.find(x => x.id === t.project)!, want = chosen(t, project), machine = machineOf(project, want, p.environments)!, earlier = claims.filter(c => c.ticket === t.id), cycle = earlier.filter(c => c.cycle === t.cycle && !c.refused);
    if (cycle.length >= (t.maxAttempts ?? 3)) { tell(t, "Needs attention", `${cycle.length} sessions have tried this ticket. A person has to look before another one starts`, { clearCommand: true }); continue; }
    if (claims.filter(c => busy(c) && c.project === t.project).length >= (project.atOnce ?? 1)) { wait(OCCUPIED); continue; }
    const resting = (e: Engineer) => claims.some(c => c.engineer === e.id && c.refused && Date.parse(p.now) - Date.parse(c.refused) < REST);
    const pick = choose(t, p.engineers.map(e => (resting(e) ? { ...e, paused: true } : e)), claims.map(c => (live(c) && !busy(c) ? { ...c, state: "released" as const } : c)), project.engineers, not);
    if ("reason" in pick) { wait(pick.reason); continue; }
    const attempt = Math.max(0, ...earlier.map(c => c.attempt)) + 1, workflow = workflowId(t), e = pick.engineer;
    const before = cycle.at(-1) ?? (t.returned ? earlier.filter(c => !c.refused).at(-1) : undefined), key = `${p.workspace}/${t.id}/a${attempt}`;
    const claim: Claim = { key, ticket: t.id, ref: t.ref, workflow, cycle: t.cycle, attempt, engineer: e.id, project: project.id, weight: t.weight!, scope: t.scope!, state: "starting", branch: `claude/cu-${t.ref.toLowerCase()}-a${attempt}`, at: p.now };
    const size = (s: string) => new TextEncoder().encode(s).length, experience = given(p.lessons?.[project.id] ?? [], p.now).map(l => ({ id: l.id, text: l.text, why: l.why })), others = beside(t, p.all ?? p.tickets, claims);
    const write = () => JSON.stringify({ run: key, workflow, attempt: `a${attempt}`, ticket: t.ref, task: t.id, title: t.title, project: project.id, profile: project.profile, repos: project.repos, environment: want ?? "", environments: Object.keys(p.environments).filter(n => holds(p.environments[n]!, project.repos) && holds(p.environments[machine]!, p.environments[n]!)), environmentRepos: p.environments[machine], base: project.base, branch: claim.branch,
      ...(before && { recoverFrom: before.branch }), scope: t.scope, correctionsUsed: t.corrections, tests: project.tests ?? "write", ...(t.urgent && { urgent: true }), ...(t.returned && { returned: t.returned }), criteria: t.criteria, description: t.description, ...(others.length && { others }), ...(experience.length && { experience }) });
    while ((experience.length || others.length) && size(write()) > MOST_TEXT) experience.pop() ?? others.pop(); // the ticket comes first
    const text = write();
    if (size(text) > MOST_TEXT) { tell(t, "Needs attention", "The text of this ticket is too long for a session. Shorten it, nothing is cut off silently", { clearCommand: true }); continue; }
    claims.push(claim); // counts at once, so the next ticket in this list sees it
    out.push({ do: "launch", key, ticket: t.id, engineer: e.id, route: `${e.id}:${machine}`, claim, text, fields: { Run: key, Attempt: attempt, Branch: claim.branch, ...(t.unasked && { Weight: t.weight!, Scope: t.scope!, "Approved scope": t.approvedScope! }) }, events: [
      event(workflow, "workflow.queued", { ticket: t.ref, title: short(t.title, 200), project: project.id, cycle: t.cycle, ...(t.kind && { kind: t.kind }), ...(t.url && { ticket_url: t.url }), scope: String(t.scope) }),
      event(workflow, "owner.assigned", { owner: e.id, name: e.name, reason: t.chosen ? "Chosen by a person" : "Most free capacity" }),
      event(workflow, "workflow.state", { state: "Starting" }),
    ] });
  }
  return out;
}

export interface Answer { status?: number; body?: unknown; failed?: boolean }
/** What the answer to the one request means. Whatever is not certain is never asked again. */
export function launched(claim: Claim, a: Answer, now: string): Action[] {
  const event = reporter(now), say = (state: string, reason?: string) => event(claim.workflow, "workflow.state", { state, ...(reason && { reason }) });
  let b: any = a.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = null; } }
  let url: URL | undefined;
  try { url = new URL(b?.claude_code_session_url); } catch { /* not a link */ }
  const s = a.failed ? 0 : a.status ?? 0;
  if (s >= 200 && s < 300 && b?.type === "routine_fire" && /^[A-Za-z0-9_-]{1,80}$/.test(b.claude_code_session_id ?? "") && url?.origin === "https://claude.ai")
    return [
      { do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "running", session: b.claude_code_session_id, sessionUrl: url.href }, events: [event(claim.workflow, "attempt.started", { ticket: claim.ref, session: b.claude_code_session_id, session_url: url.href, scope: String(claim.scope) }, claim.attempt)] },
      { do: "ticket", ticket: claim.ticket, status: "Building", clearCommand: true, engineer: claim.engineer, fields: { Session: url.href }, events: [say("Building")] }];
  if (s === 429) // refused for certain: nothing began, and the ticket keeps its command and its place
    return [{ do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "released", reason: "Claude's limit was reached", refused: now }, events: [] },
      { do: "ticket", ticket: claim.ticket, status: "Queued", reason: "Claude's limit was reached. It is tried again after half an hour", events: [say("Queued", "Claude's limit was reached")] }];
  if (s >= 400 && s < 500) {
    const reason = s === 401 || s === 403 ? "Claude refused the key of this engineer's routine" : s === 404 ? "This engineer's routine does not exist" : `Claude refused the request (${s})`;
    return [{ do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "released", reason }, events: [] }, { do: "ticket", ticket: claim.ticket, status: "Needs attention", reason, clearCommand: true, events: [say("Needs attention", reason)] }];
  }
  const reason = UNSURE;
  return [{ do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "uncertain", reason: "No clear answer" }, events: [] },
    { do: "ticket", ticket: claim.ticket, status: "Needs attention", reason, clearCommand: true, engineer: claim.engineer, events: [say("Needs attention", reason)] }];
}

export interface Facts { staging?: string; production?: string; revision?: string; corrections?: number; reason?: string }
/** News about a run. "staging" and "production-pr" come from GitHub's signed messages, "stopped" from a person, "blocked" from the session.
 *  Only an open production request or a person's word frees the engineer. Silence never does. */
export function news(claim: Claim, what: "staging" | "production-pr" | "stopped" | "blocked", f: Facts, now: string): Action[] {
  if (!live(claim)) return [];
  const event = reporter(now), end = what === "production-pr" || what === "stopped", status = what === "staging" ? "Waiting for staging" : what === "production-pr" ? "Production PR" : "Needs attention";
  const link = (v?: string) => (v && /^https:\/\/github\.com\//.test(v) ? v : undefined), reason = what === "blocked" ? short(redactLong(`The session stopped: ${f.reason || "no reason given"}`, 300), 300) : what === "stopped" ? "Stopped before the end" : undefined;
  const fields = Object.fromEntries(Object.entries({ "Staging request": link(f.staging), "Production request": link(f.production), "Tested revision": f.revision, Corrections: Number.isInteger(f.corrections) ? f.corrections : undefined, "Returned because": what === "production-pr" ? "" : undefined }).filter(([, v]) => v !== undefined)) as Record<string, string | number>;
  return [...(end ? [{ do: "claim" as const, key: claim.key, ticket: claim.ticket, change: { state: "released" as const, reason: reason ?? "Production request opened" }, events: [event(claim.workflow, "attempt.ended", { reason: reason ?? "Production request opened" }, claim.attempt)] }] : []),
    { do: "ticket", ticket: claim.ticket, status, ...(reason && { reason }), fields, events: [event(claim.workflow, "workflow.state", { state: status, ...(reason && { reason }) })] }];
}
const newest = (claim: Claim, t: Ticket, claims: Claim[]) => claim.ticket === t.id && !claims.some(c => c.ticket === claim.ticket && c.attempt > claim.attempt);
/** A person merged the production request. The ticket is finished, also when its session has not said goodbye yet. */
export function merged(claim: Claim, t: Ticket, claims: Claim[], now: string): Action[] {
  if (!newest(claim, t, claims) || t.status === "Released") return [];
  const event = reporter(now);
  return [...(live(claim) ? [{ do: "claim" as const, key: claim.key, ticket: t.id, change: { state: "released" as const, reason: "Merged into production" }, events: [event(claim.workflow, "attempt.ended", { reason: "Merged into production" }, claim.attempt)] }] : []),
    { do: "ticket", ticket: t.id, status: "Released", clearCommand: true, events: [event(claim.workflow, "workflow.state", { state: "Released" })] }];
}

/** A person closed the production request without merging it. When they said why, the work comes back by itself, as a new cycle of the
 *  same approved scope, and the next session reads their words on the request. Only the newest attempt counts, and only while the ticket waits for production, so a repeat changes nothing. */
export function declined(claim: Claim, t: Ticket, claims: Claim[], f: { production: string; said: boolean }, now: string): Action[] {
  if (!newest(claim, t, claims) || live(claim) || t.status !== "Production PR") return [];
  const event = reporter(now);
  if (!f.said && !t.returned) { const reason = "The production request was closed without a comment. Write in the ticket what is wrong, raise Cycle and give Ready"; return [{ do: "ticket", ticket: t.id, status: "Needs attention", reason, events: [event(claim.workflow, "workflow.state", { state: "Needs attention", reason })] }]; }
  const next = workflowId({ ref: t.ref, cycle: t.cycle + 1 }), reason = "A person declined the production request. The next session takes up their comments";
  return [{ do: "ticket", ticket: t.id, status: "Queued", reason, fields: { Cycle: t.cycle + 1, Corrections: 0, "Returned because": `See ${f.production}`, Command: "Ready" }, events: [
    event(next, "workflow.queued", { ticket: t.ref, title: short(t.title, 200), project: t.project ?? "unknown", cycle: t.cycle + 1, ...(t.kind && { kind: t.kind }), ...(t.url && { ticket_url: t.url }) }), event(next, "workflow.state", { state: "Queued", reason })] }];
}

/** What a session may read at a checkpoint: its own command and scope, nothing else. */
export function checkpoint(run: string, tickets: Ticket[], claims: Claim[]): { go: boolean; command: string; scope?: number; reason?: string } {
  const c = claims.find(x => x.key === run && live(x)), t = c && tickets.find(x => x.id === c.ticket);
  if (!c || !t) return { go: false, command: "Stop", reason: "This run is no longer valid" };
  if (t.command === "Hold" || t.command === "Cancel" || t.command === "Reassign" || t.command === "Retry") return { go: false, command: t.command, scope: t.scope, reason: "A person asked to stop" };
  if (t.scope !== c.scope || t.approvedScope !== t.scope) return { go: false, command: "Wait", scope: t.scope, reason: "The scope changed and is not confirmed" };
  // Its place was given away while it waited, and two tickets of one project would spoil each other's test on staging.
  if (waits(t) && claims.some(x => x !== c && x.project === c.project && works(x, tickets))) return { go: false, command: "Wait", scope: t.scope, reason: `${OCCUPIED}. This one goes on when that is done and a person gave Resume` };
  return { go: true, command: "Go on", scope: c.scope };
}
