// Turns the events of one workflow into what the explorer shows. Pure: the same events give the
// same picture in any order of arrival, and replay is this function over fewer events.
import { ENDED_STATES, type Kind, type Source, type State, type StoredEvent, type Verdict } from "./events.ts";
import { judges } from "./roles.ts";

/** "stopped": it began, its attempt is over, and nobody reported how it ended. */
export type NodeStatus = "unknown" | "running" | "stopped" | "done" | "returned" | "failed";
export type EdgeKind = "message" | "dependency" | "rejection";
export interface Tests { total: number; passed: number; failed: number; skipped: number }
export interface Evidence { id: string; name: string; url?: string; digest?: string; revision?: string; classification: string; expires?: string }
export interface Seen { criterion: string; tried: string; saw: string; result: "met" | "unmet" | "open"; revision?: string }
export interface Message {
  id: string; from: string; to: string; body: string; at: string; finding?: string; replyTo?: string;
  relayedBy?: string; acknowledged: boolean; cursor: number;
}
export interface FactoryNode {
  key: string; id: string; attempt: string; run: string; role: string; logical: string; kind: string;
  parent?: string; status: NodeStatus; verdict?: Verdict; model?: string; input?: string; output?: string;
  branch?: string; revision?: string; diffUrl?: string; error?: string; assertion?: string;
  tests?: Tests; checks: { id: string; result: string }[]; evidence: Evidence[]; seen: Seen[]; findings: string[];
  started?: string; finished?: string; durationMs?: number; reportedBy: Source[]; placeholder: boolean; first: number;
  /** Nobody announced this step, but it has to have taken place: somebody built what was reviewed. */ assumed?: boolean;
  /** It repairs what was returned. */ mends?: boolean;
  /** Another builder went on with it in the same round. */ partly?: boolean;
}
export interface FactoryEdge {
  key: string; kind: EdgeKind; from: string; to: string; messages: Message[]; findings: string[]; nextRun?: string; first: number;
  /** Something to look at, from somebody who accepted the work. */ remark?: boolean;
}
export interface Finding {
  /** The numbers start again in every attempt, so the attempt belongs to the key. */ key: string; id: string; summary: string; severity?: string; criterion?: string; place?: string;
  raisedBy: string; raisedRun: string; resolvedBy?: string; resolvedRun?: string; resolution?: string;
  state: "open" | "fixed, not confirmed" | "confirmed"; confirmedBy?: string;
}
export interface Run {
  key: string; id: string; attempt: string; ordinal: number; purpose: string; previous?: string; base?: string; head?: string;
  started?: string; finished?: string; outcome?: string; status: "running" | "stopped" | "finished" | "unknown"; returned: boolean;
}
export interface Attempt {
  id: string; ordinal: number; owner?: string; session?: string; sessionUrl?: string; vm?: string; profile?: string;
  started?: string; ended?: string; endReason?: string; /** why it stopped before it was finished, in the words that were reported */ stopped?: string; /** it opened its request into production */ requested?: boolean; /** what the session itself said at its end */ said?: string; lost: number; missing: number[]; vmMismatch: boolean;
}
export interface Workflow {
  id: string; ticket: string; title: string; project?: string; cycle: number; previous?: string; ticketUrl?: string; kind?: Kind;
  owner?: string; ownerId?: string; state: State; reason?: string; attempts: Attempt[]; runs: Run[]; nodes: FactoryNode[]; edges: FactoryEdge[];
  findings: Finding[]; corrections: number; cursor: number; lastReceived?: string; lastActivity?: string; incomplete: string[]; active: boolean;
  production?: { approval: string; url?: string }; deployed?: string; stagingVerified?: { revision: string; by: Source };
}

const number = (s: string) => Number(s.slice(1));
const runKey = (e: { attempt?: string; run?: string }) => `${e.attempt}/${e.run}`;
const first = <T,>(...v: (T | undefined)[]) => v.find(x => x !== undefined);

export function project(input: readonly StoredEvent[]): Workflow | null {
  if (!input.length) return null;
  const seen = new Map<string, StoredEvent>();
  for (const e of [...input].sort((a, b) => a.cursor - b.cursor)) if (!seen.has(e.id)) seen.set(e.id, e);
  const events = [...seen.values()];
  // Within one source its own numbering decides. Between sources only the order of receipt is known.
  const last = (type: string, pick: (e: StoredEvent) => boolean = () => true) =>
    events.filter(e => e.type === type && pick(e)).sort((a, b) => (a.source === b.source ? a.seq - b.seq : a.cursor - b.cursor)).at(-1);

  const attempts = new Map<string, Attempt>();
  const runs = new Map<string, Run>();
  const nodes = new Map<string, FactoryNode>();
  const edges = new Map<string, FactoryEdge>();
  const findings = new Map<string, Finding>(), known = (e: StoredEvent) => `${e.attempt}/${e.data.finding_id}`;

  const attemptOf = (id: string) => {
    let a = attempts.get(id);
    if (!a) attempts.set(id, a = { id, ordinal: number(id), lost: 0, missing: [], vmMismatch: false });
    return a;
  };
  const runOf = (e: StoredEvent) => {
    const key = runKey(e);
    let r = runs.get(key);
    if (!r) runs.set(key, r = { key, id: e.run!, attempt: e.attempt!, ordinal: 0, purpose: "unknown", status: "unknown", returned: false });
    return r;
  };
  const makeNode = (attempt: string, run: string, id: string, cursor: number): FactoryNode => {
    const n: FactoryNode = { key: `${attempt}/${run}/${id}`, id, attempt, run, role: id, logical: id, kind: "agent", status: "unknown",
      checks: [], evidence: [], seen: [], findings: [], reportedBy: [], placeholder: true, first: cursor };
    nodes.set(n.key, n);
    return n;
  };
  const nodeOf = (e: StoredEvent, id = e.node!) => nodes.get(`${runKey(e)}/${id}`) ?? makeNode(e.attempt!, e.run!, id, e.cursor);

  // First what exists, so that a message that arrives before its receiver still finds it.
  const announced = new Set(events.filter(e => e.type === "node.started" && e.run).map(e => `${runKey(e)}/${e.node}`));
  for (const e of events) {
    if (e.attempt) attemptOf(e.attempt);
    if (e.attempt && e.run) runOf(e);
    if (e.type === "node.started" && e.run) nodeOf(e);
  }
  /** A name may point to a node of another run of the same attempt: the nearest earlier one, or one that begins later. Otherwise a placeholder is kept. */
  const find = (e: StoredEvent, id: string) => {
    const here = nodes.get(`${runKey(e)}/${id}`);
    if (here) return here;
    const at = number(e.run!), away = (n: FactoryNode) => (number(n.run) <= at ? at - number(n.run) : 1e6 + number(n.run));
    const other = [...nodes.values()].filter(n => n.attempt === e.attempt && n.id === id && (!n.placeholder || announced.has(n.key))).sort((a, b) => away(a) - away(b))[0];
    return other ?? makeNode(e.attempt!, e.run!, id, e.cursor);
  };
  const edge = (kind: EdgeKind, from: FactoryNode, to: FactoryNode, cursor: number) => {
    const key = `${from.key}>${to.key}${kind === "dependency" ? ":needs" : ""}`;
    let x = edges.get(key);
    if (!x) edges.set(key, x = { key, kind, from: from.key, to: to.key, messages: [], findings: [], first: cursor });
    if (kind === "rejection") x.kind = "rejection";
    return x;
  };

  const received = new Set(events.filter(e => e.type === "message.received").map(e => `${e.attempt}:${e.data.message_id}`));
  for (const e of events) {
    const d = e.data;
    const a = e.attempt ? attemptOf(e.attempt) : undefined;
    const n = e.node && e.run ? nodeOf(e) : undefined;
    if (n && !n.reportedBy.includes(e.source)) n.reportedBy.push(e.source);
    switch (e.type) {
      case "attempt.started":
        if (a!.vm && d.vm && a!.vm !== d.vm) a!.vmMismatch = true;
        a!.owner ??= d.fde; a!.vm ??= d.vm; a!.session ??= d.session; a!.sessionUrl ??= d.session_url; a!.started ??= e.at; break;
      case "environment.ready":
        if (a!.vm && d.vm && a!.vm !== d.vm) a!.vmMismatch = true;
        a!.profile = d.profile; a!.vm ??= d.vm; break;
      case "attempt.ended": a!.ended = e.at; a!.endReason = d.reason; break;
      case "telemetry.gap": a!.lost += d.lost; break;
      case "run.started": Object.assign(runOf(e), { purpose: d.purpose, previous: d.previous_run ?? undefined, base: d.base, head: d.head, started: e.at }); break;
      case "run.finished": Object.assign(runOf(e), { outcome: d.outcome, finished: e.at }); break;
      case "node.started":
        Object.assign(n!, { role: d.role, logical: d.logical ?? d.role, kind: d.kind ?? "agent", parent: d.parent, model: d.model, input: d.input,
          branch: d.branch, revision: first(n!.revision, d.revision), started: e.at, placeholder: false });
        for (const id of d.depends_on ?? []) edge("dependency", find(e, id), n!, e.cursor);
        break;
      case "node.finished":
        Object.assign(n!, { verdict: d.verdict, output: d.output, revision: first(d.revision, n!.revision), diffUrl: d.diff_url,
          tests: first(d.tests, n!.tests), checks: d.checks ?? n!.checks, finished: e.at }); break;
      case "node.failed":
        Object.assign(n!, { error: d.error, assertion: d.assertion, revision: first(d.revision, n!.revision), tests: first(d.tests, n!.tests),
          checks: d.checks ?? n!.checks, finished: e.at }); break;
      case "message.sent": {
        const to = find(e, e.to!);
        const x = edge("message", n!, to, e.cursor);
        x.messages.push({ id: d.message_id, from: n!.key, to: to.key, body: d.body, at: e.at, finding: d.finding_id, replyTo: d.reply_to,
          relayedBy: d.relayed_by, acknowledged: received.has(`${e.attempt}:${d.message_id}`), cursor: e.cursor });
        if (d.finding_id && !x.findings.includes(known(e))) x.findings.push(known(e));
        break;
      }
      case "correction.requested": {
        const next = `${e.attempt}/${d.next_run}/${e.to}`, x = edge("rejection", n!, announced.has(next) ? nodes.get(next)! : find(e, e.to!), e.cursor);
        x.nextRun = d.next_run;
        if (d.finding_id && !x.findings.includes(known(e))) x.findings.push(known(e));
        runOf(e).returned = true;
        break;
      }
      case "finding.raised":
        n!.findings.push(known(e));
        findings.set(known(e), { key: known(e), id: d.finding_id, summary: d.summary, severity: d.severity, criterion: d.criterion, place: d.place,
          raisedBy: n!.key, raisedRun: runKey(e), state: "open" }); break;
      case "check.seen": { // tried again: the last answer counts
        const s: Seen = { criterion: d.criterion, tried: d.tried, saw: d.saw, result: d.result, revision: d.revision }, i = n!.seen.findIndex(x => x.criterion === s.criterion);
        if (i < 0) n!.seen.push(s); else n!.seen[i] = s;
        break;
      }
      case "evidence.linked":
        n!.evidence.push({ id: d.evidence_id, name: d.name, url: d.url, digest: d.digest, revision: d.revision, classification: d.classification, expires: d.expires }); break;
      case "deployment.ready": case "production_pr.opened": case "staging.verified":
        if (!e.node && e.run) {
          const role = { "deployment.ready": "Staging deployment", "production_pr.opened": "Production PR", "staging.verified": "Staging check" }[e.type]!;
          const s = makeNode(e.attempt!, e.run, e.id, e.cursor);
          Object.assign(s, { role, logical: role, kind: "operation", placeholder: false, reportedBy: [e.source], finished: e.at, revision: d.revision, output: d.approval ? `Approval: ${d.approval}` : undefined });
        } else if (n && d.revision) n.revision = d.revision;
        break;
    }
  }

  // Findings may be repaired in a later run than the one that raised them.
  for (const e of events.filter(e => e.type === "finding.resolved")) {
    const f = findings.get(known(e));
    const n = nodeOf(e);
    if (!n.findings.includes(known(e))) n.findings.push(known(e));
    if (f) Object.assign(f, { resolvedBy: n.key, resolvedRun: runKey(e), resolution: e.data.summary, state: "fixed, not confirmed" });
  }

  const order = [...runs.values()].sort((x, y) => number(x.attempt) - number(y.attempt) || number(x.id) - number(y.id));
  order.forEach((r, i) => { r.ordinal = i + 1; });
  const newest = Math.max(0, ...[...attempts.values()].map(a => a.ordinal));
  const over = (attempt: string) => number(attempt) < newest || !!attempts.get(attempt)!.ended;
  const position = new Map(order.map(r => [r.key, r.ordinal]));

  for (const n of nodes.values()) {
    n.status = n.error !== undefined || n.verdict === "failed" || n.verdict === "blocked" ? "failed"
      : n.verdict === "returned" ? "returned" : n.finished ? "done" : !n.started ? "unknown" : over(n.attempt) ? "stopped" : "running";
    if (n.started && n.finished && n.reportedBy.length === 1) n.durationMs = Math.max(0, Date.parse(n.finished) - Date.parse(n.started));
  }
  for (const f of findings.values()) {
    if (!f.resolvedRun) continue;
    // A repair counts only when the same role that raised it accepted a run that contains the repair.
    const role = nodes.get(f.raisedBy)!.logical;
    const by = [...nodes.values()].find(n => n.logical === role && n.verdict === "accepted" && position.get(`${n.attempt}/${n.run}`)! >= position.get(f.resolvedRun!)!);
    if (by) { f.state = "confirmed"; f.confirmedBy = by.key; }
  }
  for (const r of runs.values()) r.status = r.finished ? "finished" : !r.started ? "unknown" : over(r.attempt) ? "stopped" : "running";

  // Missing numbers. The session numbers its events 1, 2, 3 …; the other sources only count upwards.
  for (const a of attempts.values()) {
    const mine = events.filter(e => e.attempt === a.id);
    const used = new Set(mine.map(e => e.seq));
    const top = Math.max(0, ...mine.filter(e => e.source === "claude").map(e => e.seq));
    for (let i = 1; i <= top && a.missing.length < 50; i++) if (!used.has(i)) a.missing.push(i);
  }

  const attemptList = [...attempts.values()].sort((x, y) => x.ordinal - y.ordinal);
  for (const [i, a] of attemptList.entries()) {
    const of = (x: Attempt) => events.find(e => e.attempt === x.id)!.cursor, from = of(a), to = attemptList[i + 1] ? of(attemptList[i + 1]!) : Infinity, mine = events.filter(e => e.attempt === a.id);
    // Where the ticket stood last in this run, before the next one was queued and prepared. Only that says whether a run was finished: an end alone does not.
    const stood = events.findLast(e => e.type === "workflow.state" && e.cursor > from && e.cursor < to && !["Queued", "Starting"].includes(e.data.state)), reason = stood?.data.reason as string | undefined, prefix = "The session stopped: ";
    a.said = mine.findLast(e => e.type === "attempt.ended" && e.source === "claude" && e.data.reason && e.data.reason !== "Finished")?.data.reason;
    if (mine.some(e => e.type === "production_pr.opened") || stood?.data.state === "Production PR") a.requested = true;
    // The session's own words are the fullest; what the server or a person said about it stands in the ticket's state.
    else if (stood && ["Needs attention", "On hold"].includes(stood.data.state)) a.stopped = (reason && !reason.startsWith(prefix) ? reason : a.said ?? reason?.slice(prefix.length)) ?? "No reason was recorded.";
  }
  const current = attemptList.at(-1);
  const queued = last("workflow.queued"), owner = last("owner.assigned"), stated = last("workflow.state"), prod = last("production_pr.opened");
  const verified = last("staging.verified", e => e.attempt === current?.id), deployed = last("deployment.ready", e => e.attempt === current?.id);
  const running = [...nodes.values()].filter(n => n.attempt === current?.id && n.status === "running");
  let state: State = "Queued";
  if (current) {
    state = "Starting";
    if (order.some(r => r.attempt === current.id)) state = running.some(n => judges(n.role) || /security|database/i.test(n.role)) ? "Reviewing" : "Building";
    if (deployed) state = "Staging test";
    if (current.ended || current.vmMismatch) state = "Needs attention";
    if (prod && prod.attempt === current.id) state = "Production PR";
  }
  // What the trusted sources say goes before what is worked out here, unless a newer attempt has begun since.
  const begun = events.find(e => e.type === "attempt.started" && e.attempt === current?.id);
  if (stated && (!begun || stated.cursor > begun.cursor || ENDED_STATES.includes(stated.data.state))) {
    if (!(prod && stated.cursor < prod.cursor)) state = stated.data.state;
  }
  const incomplete: string[] = [];
  for (const a of attemptList) {
    if (a.missing.length) incomplete.push(`Attempt ${a.ordinal}: ${a.missing.length} event${a.missing.length > 1 ? "s" : ""} not received`);
    if (a.lost) incomplete.push(`Attempt ${a.ordinal}: the session reported ${a.lost} lost event${a.lost > 1 ? "s" : ""}`);
    if (a.vmMismatch) incomplete.push(`Attempt ${a.ordinal}: the machine changed during the attempt`);
  }
  if ([...nodes.values()].some(n => n.placeholder)) incomplete.push("A step is mentioned that was never announced");
  const start = events.find(e => e.type === "attempt.started");
  return {
    id: events[0]!.workflow, ticket: queued?.data.ticket ?? start?.data.ticket ?? events[0]!.workflow, title: queued?.data.title ?? events.find(e => e.type === "attempt.started" && e.data.title)?.data.title ?? "",
    project: queued?.data.project, cycle: queued?.data.cycle ?? 1, previous: queued?.data.previous_workflow, ticketUrl: queued?.data.ticket_url, kind: queued?.data.kind,
    owner: owner?.data.name ?? current?.owner, ownerId: owner?.data.owner, state, reason: stated?.data.reason, attempts: attemptList, runs: order,
    nodes: [...nodes.values()].sort((a, b) => a.first - b.first), edges: [...edges.values()].sort((a, b) => a.first - b.first),
    findings: [...findings.values()],
    corrections: new Set(events.filter(e => e.type === "correction.requested").map(e => `${e.attempt}/${e.data.next_run}`)).size,
    cursor: events.at(-1)!.cursor, lastReceived: events.at(-1)!.received_at, lastActivity: last("heartbeat", e => e.attempt === current?.id)?.data.activity ?? running.at(-1)?.role, incomplete,
    active: !!current && !current.ended && !ENDED_STATES.includes(state),
    production: prod ? { approval: prod.data.approval, url: prod.data.url } : undefined,
    deployed: deployed?.data.revision, stagingVerified: verified ? { revision: verified.data.revision, by: verified.source } : undefined,
  };
}

/** The agents of the newest run of the newest attempt, for the list: at most 20, those still running first, then the newest. */
export function currentAgents(w: Workflow) {
  const run = w.runs.filter(r => r.attempt === w.attempts.at(-1)?.id).at(-1);
  const all = w.nodes.filter(n => `${n.attempt}/${n.run}` === run?.key && n.kind === "agent" && !n.placeholder);
  const kept = new Set([...all].sort((a, b) => Number(b.status === "running") - Number(a.status === "running") || b.first - a.first).slice(0, 20));
  return all.filter(n => kept.has(n)).map(n => ({ id: n.id, role: n.role, status: n.status, started_at: n.started, finished_at: n.finished }));
}

export interface RunDifference { what: string; name: string; before: string; after: string }
/** What changed between two runs, matched by role, finding and test. */
export function compare(w: Workflow, before: string, after: string): RunDifference[] {
  const out: RunDifference[] = [];
  const add = (what: string, name: string, a = "not in this run", b = "not in this run") => { if (a !== b) out.push({ what, name, before: a, after: b }); };
  const of = (key: string) => w.nodes.filter(n => `${n.attempt}/${n.run}` === key);
  const roles = (key: string) => new Map(of(key).map(n => [n.logical, n.verdict ?? n.status]));
  const [ra, rb] = [roles(before), roles(after)];
  for (const k of new Set([...ra.keys(), ...rb.keys()])) add("Role", k, ra.get(k), rb.get(k));
  const at = (f: Finding, key: string) => (f.raisedRun === key ? "raised" : f.resolvedRun === key ? f.state : undefined);
  for (const f of w.findings) add("Finding", f.id, at(f, before), at(f, after));
  const checks = (key: string) => new Map(of(key).flatMap(n => n.checks.map(c => [c.id, c.result] as const)));
  const [ca, cb] = [checks(before), checks(after)];
  for (const k of new Set([...ca.keys(), ...cb.keys()])) add("Test", k, ca.get(k), cb.get(k));
  return out;
}
