// Carries out what dispatch.ts decides. One at a time: the database hands out the turn. Whatever has to reach ClickUp is first
// written down together with the claim, and then sent, again and again until it has arrived. Only the start of a session is never repeated.
import { checkpoint, declined, launched, machineOf, merged, news, plan, type Action, type Claim, type Engineer, type Project } from "../dispatch.ts";
import { field, readEngineer, readTicket, unasked } from "../clickup.ts";
import { join, messageOf, noted, posted, readAlarm, sameness, wordsOf, type Group } from "../alerts.ts";
import { learn } from "../lessons.ts";
import { ready, sha256 } from "../../telemetry/ingest/handler.ts";
import type { FactoryEvent } from "../../contracts/events.ts";
import { note } from "../../contracts/notes.ts";
import { sort } from "./sort.ts";
import { differences, Refused, type ClickUp, type Fetch, type Order, type Press } from "./clickup.ts";

export type Store = (what: string, p?: object) => Promise<any>;
export interface Deps {
  store: Store;
  /** Writes the list of seats for the dashboard. */
  seats: (list: object[]) => Promise<unknown>;
  /** Writes the list of what waits in triage for the dashboard. */
  triage: (list: object[]) => Promise<unknown>;
  /** Says what became of an order from the dashboard. */
  pressed: (p: { id: number; refused?: string }) => Promise<unknown>;
  clickup: ClickUp; http: Fetch; now: () => number; log: (s: string) => void;
  /** The account that answers in the thread of an alarm or writes the alarm itself, and does nothing else. */
  bot?: ClickUp;
  /** Address and key of the routine of one engineer in one environment. */
  routine: (route: string) => { url: string; key: string } | undefined;
}
type Out = { ticket: string; what: { do: "ticket"; order: Order } | { do: "comment" | "alert"; text: string } | ({ do: "press" } & Press) | { do: "reply"; message: string; text: string } | { do: "post"; channel: string; text: string } };
export const LEASE = 300, BUDGET = 60_000; // seconds; Supabase ends a function long before the turn does
const NOBODY = "alarm", THREAD = "thread:";
/** The messages of every channel where alarms arrive (their ids stand in one text, with commas). One that cannot be read does not silence the others. */
async function heardIn(d: Deps, bot: ClickUp, settings: any) {
  const all = await Promise.allSettled(String(settings.thread_channel).split(",").map(c => bot.messages(settings.workspace, c))), bad = all.filter(x => x.status === "rejected");
  if (bad.length === all.length) throw bad[0]!.reason; if (bad.length) d.log(`The bot could not read ${bad.length} of ${all.length} channels`); return all.flatMap(x => (x.status === "fulfilled" ? x.value : []));
}
const iso = (d: Deps) => new Date(d.now()).toISOString();
export const alert = (text: string): Out => ({ ticket: NOBODY, what: { do: "alert", text } });

/** One request to the store: everything that belongs to these actions, or nothing of it. */
async function pack(actions: Action[], projectOf: (ticket: string) => string | undefined, was: (ticket: string) => string | undefined) {
  const p = { changes: [] as object[], outbox: [] as Out[], lessons: [] as object[], events: [] as { project: string; list: unknown[] }[] };
  for (const a of actions) {
    if (a.do === "claim") p.changes.push({ key: a.key, change: a.change });
    if (a.do === "lessons") p.lessons.push({ project: a.project, list: a.list });
    if (a.do === "alert") p.outbox.push(alert(a.reason));
    if (a.do === "ticket") { const { do: _, ticket, events: __, ...order } = a, w = was(ticket); p.outbox.push({ ticket, what: { do: "ticket", order: { ...order, ...(order.clearCommand && w && { was: w }) } } }); }
    const project = "ticket" in a ? projectOf(a.ticket) : undefined;
    if ("events" in a && a.events.length && project) p.events.push({ project, list: (await Promise.all(a.events.map((e: FactoryEvent) => ready(e)))).filter(Boolean) });
  }
  return p;
}

async function deliver(d: Deps, settings: any, ticket?: string) {
  const stuck = new Set<string>();
  for (let round = 0; round < 10; round++) {
    const list: (Out & { id: number; tries: number })[] = (await d.store("outbox", ticket ? { ticket } : {})).filter((x: Out) => !stuck.has(x.ticket)); if (!list.length) return;
    for (const x of list) {
      if (stuck.has(x.ticket)) continue;
      try {
        const w = x.what;
        if (w.do === "reply") { // help for the reader and nothing more: after a few tries it is left out, and nobody is told
          const done = !d.bot || !w.message || await d.bot.reply(settings.workspace, w.message, w.text).then(() => true, e => { d.log(`No reply in the chat: ${(e as Error).message}`); return false; });
          if (!done && x.tries < 5) { stuck.add(x.ticket); await d.store("unsent", { id: x.id, error: "The chat did not take the reply" }); continue; }
        }
        else if (w.do === "post") { // it is the alarm itself, so a person is told when it cannot be written; days later nobody needs it any more
          const e: Error | null = d.bot ? await d.bot.say(settings.workspace, w.channel, w.text).then(() => null, e => e) : null; if (e && x.tries < 7) throw e;
          if (e) await tellOnce(d, "post", `The bot cannot write alarms into the chat: ${e.message}`);
        }
        else if (w.do === "ticket") { const missing = await d.clickup.write(x.ticket, w.order); if (missing.length) await tellOnce(d, `missing|${missing.join(",")}`, `ClickUp has no field or choice for: ${missing.join(", ")}. The rest was written`); }
        else if (w.do === "press") { // while it is switched off nothing is kept for later: nobody expects an old order weeks after
          const no = settings?.enabled ? await d.clickup.press(x.ticket, settings.delivery_list, w) : "The factory was switched off meanwhile"; await d.pressed({ id: w.id, ...(no && { refused: no }) });
        }
        else if (w.do === "comment") await d.clickup.comment(x.ticket, w.text);
        else if (settings?.alarm_channel) await d.clickup.say(settings.workspace, settings.alarm_channel, w.text); else d.log(`No alarm channel is set up: ${w.text}`);
        await d.store("sent", { id: x.id });
      } catch (e) {
        if (x.what.do === "comment" && e instanceof Refused && e.status === 404) { await d.store("sent", { id: x.id }); continue; } // the ticket is gone
        stuck.add(x.ticket); d.log(`Not delivered yet: ${(e as Error).message}`); await d.store("unsent", { id: x.id, error: (e as Error).message });
        // After about an hour. It is still tried once an hour, but a person has to put something right.
        if (x.tries === 7 && x.ticket !== NOBODY) await d.store("save", { outbox: [alert(`Cannot be delivered for ${x.ticket}: ${(e as Error).message}. Nothing more happens there until this is put right`)] });
      }
    }
  }
}
/** Once a day for each thing, so that nobody learns to look away. */
async function tellOnce(d: Deps, what: string, text: string) {
  const key = `told|${what}|${iso(d).slice(0, 10)}`.slice(0, 300); if (await d.store("seen", { key })) return;
  await d.store("save", { seen: { key }, outbox: [alert(text)] });
}

/** Each alarm joins its kind and is acknowledged under its message in the chat. Whether a ticket is needed is decided in sort.ts. */
async function alarms(d: Deps, holder: string, s: any) {
  const talks = !!(d.bot && s.settings.thread_channel); let chat: { id: string; text: string; at: number }[] | undefined;
  for (const { id, alarm, at, tries } of await d.store("inbox")) {
    try {
      const a = readAlarm(alarm, s.services.map((x: any) => ({ name: x.name, ...(x.project && { project: x.project }), ...(x.person && { person: x.person }), ...(x.environment && { environment: x.environment }) }))), save = (p: object) => d.store("save", { holder, inbox: id, ...p }), now = iso(d);
      if (!a) { await save({}); continue; }
      if ("person" in a) { await save({ outbox: [alert(a.person)] }); continue; }
      // Its end does not say which error it was, so every kind of this monitor, service and environment is quiet.
      if (a.recovered) { const open: Group[] = (await d.store("groups", { base: a.key })).filter((g: Group) => !g.quiet); await save({ groups: open.map(g => ({ key: g.key, quiet: true })) }); continue; }
      const answered: string[] = (await d.store("seen", { key: "acknowledged" }))?.list ?? [];
      // Its whole message came along: then it is written into the chat here, and there is no message of somebody else to wait for.
      const own = d.bot && a.source === "datadog" && a.environment === "staging" && a.message ? s.settings.staging_channel : null;
      const m = talks && !own ? messageOf(a.key, at, chat ??= await heardIn(d, d.bot!, s.settings).catch(e => { d.log(`The chat cannot be read: ${(e as Error).message}`); return []; }), answered) : undefined;
      // The message often comes some seconds after the alarm, and it says what the alarm itself leaves out. It is waited for, but not for long.
      if (talks && !own && !m && tries < 4) { await d.store("later", { id }); continue; }
      const says = (m && wordsOf(m.text)) || (a.message ?? "").replace(/https?:\S+/gi, "").replace(/\s+/g, " ").trim().slice(0, 1000) || a.text, was: Group | null = await d.store("seen", { key: `${a.key}|${sameness(says)}`.slice(0, 300) }), old = was?.ticket ? await d.clickup.task(was.ticket) : null;
      const g = join(a, says, was, !!was?.ticket && (!old || old.archived === true || old.status?.type === "closed" || old.status?.type === "done"), now);
      await save({ groups: [g], ...(m && { seen: { key: "acknowledged", list: [...answered, m.id].slice(-200) }, outbox: [{ ticket: THREAD + m.id, what: { do: "reply", message: m.id, text: noted(g) } }] }), ...(own && { outbox: [{ ticket: `${THREAD}alarm-${id}`, what: { do: "post", channel: own, text: posted(a, g) } }] }) });
    } catch (e) { d.log(`An alarm waits: ${(e as Error).message}`); await d.store("later", { id }); }
  }
}

/** What waits in triage, for the dashboard. The project is only a first guess there, so none of it goes into the history. */
const inTriage = async (d: Deps, list: string) => d.triage((await d.clickup.list(list)).map(readTicket).map(t => ({ ticket: t.id, ref: t.ref, title: t.title.slice(0, 200), project: t.project, kind: t.kind, url: t.url, since: t.since })));

/** True when Claude said that this seat has reached its limit. */
async function start(d: Deps, holder: string, a: Extract<Action, { do: "launch" }>, was: string | undefined, settings: any): Promise<boolean> {
  // This run reports with a key of its own. Only its fingerprint is kept here; the key itself goes to the session and nowhere else.
  const key = `showrun_${[...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, "0")).join("")}`, report = { address: String(settings.address).replace(/\/dispatch$/, ""), key };
  const project = () => a.claim.project, first = await pack([{ do: "ticket", ticket: a.ticket, status: "Starting", engineer: a.engineer, fields: a.fields, events: a.events }], project, () => was);
  // From here on the ticket is taken, also when this program ends in the next moment.
  if (!(await d.store("save", { holder, claim: a.claim, sender: await sha256(key), ...first })).saved) return false;
  await deliver(d, settings, a.ticket);
  const r = d.routine(a.route); let answer: Parameters<typeof launched>[1];
  if (!r) answer = { status: 404 };
  else try {
    // The only request that is never sent twice: a repeat would start a second session.
    const x = await d.http(r.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(60_000), headers: { authorization: `Bearer ${r.key}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01" }, body: JSON.stringify({ text: JSON.stringify({ ...JSON.parse(a.text), report }) }) });
    answer = { status: x.status, body: await x.text() };
  } catch { answer = { failed: true }; }
  // Without the holder: what happened is written down also when the turn was lost meanwhile.
  await d.store("save", await pack(launched(a.claim, answer, iso(d)), project, () => was)); await deliver(d, settings, a.ticket);
  return "status" in answer && answer.status === 429;
}

/** The environments this engineer needs for the usual work, but cannot start: nobody saved the key. */
const noKey = (d: Deps, e: Engineer, projects: Project[], environments: Record<string, string[]>) => [...new Set(projects.filter(p => e.projects.includes(p.id)).map(p => machineOf(p, undefined, environments)))].filter((m): m is string => !!m && !d.routine(`${e.id}:${m}`));

async function assign(d: Deps, holder: string, settings: any, began: number): Promise<boolean> {
  const list = await d.clickup.list(settings.delivery_list), engineers = (await d.clickup.list(settings.capacity_list)).map(readEngineer).filter(e => e.id);
  const s = await d.store("read", { full: true, tickets: list.map(t => String(t.id)) }), claims: Claim[] = s.claims, busy = new Set(claims.filter(c => c.state !== "released").map(c => c.ticket)), waiting = new Set<string>(s.waiting);
  for (const id of busy) if (!list.some(t => String(t.id) === id)) { const t = await d.clickup.task(id); if (t) list.push(t); else await tellOnce(d, `gone|${id}`, `The ticket ${claims.find(c => c.ticket === id)!.ref} is gone from ClickUp, but its session holds a place. A person has to look`); }
  const raw = new Map(list.map(t => [String(t.id), t])), tickets = list.map(readTicket).map(t => (settings.automatic && !busy.has(t.id) ? unasked(t) : t)).filter(t => !waiting.has(t.id) && (t.command || busy.has(t.id)));
  const projects: Project[] = s.projects.map((p: any) => ({ id: p.project, repos: [p.repo], base: p.base, profile: p.profile, tests: p.tests, atOnce: p.at_once, ...(p.environment && { environment: p.environment }), ...(p.engineers && { engineers: p.engineers }) }));
  // Only for people to look at, so work goes on when it fails.
  await d.seats(engineers.map(e => ({ ...e, missing: noKey(d, e, projects, settings.environments) }))).catch((e: Error) => d.log(`The list of seats was not written: ${e.message}`));
  const of = (id: string) => tickets.find(t => t.id === id), project = (id: string) => of(id)?.project ?? claims.find(c => c.ticket === id)?.project, was = (id: string) => (of(id)?.unasked ? undefined : of(id)?.command);
  const actions = plan({ now: iso(d), workspace: settings.workspace, tickets, engineers, claims, projects, environments: settings.environments, lessons: s.lessons, all: list.map(readTicket) });
  for (const a of actions) {
    if (a.do === "launch") { if (d.now() - began > BUDGET) return true; 
      // The seat rests now. Plan anew at once, so that a seat with room takes the ticket instead of the next wake-up. Each round rests one more seat, so it ends.
      if (await start(d, holder, a, was(a.ticket), settings)) return assign(d, holder, settings, began);
      continue;
    }
    if (a.do === "alert") { await tellOnce(d, `waiting|${a.ticket}`, a.reason); continue; }
    if (a.do === "ticket" && !a.events.length && !differences(raw.get(a.ticket), { ...a, was: was(a.ticket) }).writes.length) continue;
    await d.store("save", { holder, ...(await pack([a], project, was)) });
  }
  await deliver(d, settings); return false;
}

/** Any number of these may run at the same time; one works, and the others leave a note that they came. */
export async function wake(d: Deps): Promise<void> {
  const holder = crypto.randomUUID(), began = d.now();
  if (!(await d.store("turn", { holder, seconds: LEASE })).mine) return;
  let leave = false, failed = false;
  do {
    try {
      const s = await d.store("read"); if (!s.settings) { d.log("The factory has no settings yet"); leave = true; }
      else { await deliver(d, s.settings); await alarms(d, holder, s); await deliver(d, s.settings); await sort(d, holder, s).catch((e: Error) => d.log(`The alarms wait for a look: ${e.message}`)); await deliver(d, s.settings); if (s.settings.triage_list) await inTriage(d, s.settings.triage_list).catch((e: Error) => d.log(`Triage was not shown: ${e.message}`)); if (s.settings.enabled) leave = failed = await assign(d, holder, s.settings, began); }
    } catch (e) { d.log(`Stopped: ${(e as Error).message}`); leave = failed = true; } // the clock wakes it again
    if (d.now() - began > BUDGET) leave = true;
  } while ((await d.store("rest", { holder, leave, failed })).again);
}

/** What a session asks, or GitHub says, about one run. A key of one project never reaches a run of another. */
async function about(d: Deps, run: string, project: string) {
  const s = await d.store("read", { run }), claim: Claim | undefined = s.claims.find((c: Claim) => c.key === run && c.project === project); if (!claim) return null;
  const raw = await d.clickup.task(claim.ticket); return { s, claim, claims: s.claims as Claim[], tickets: raw ? [readTicket(raw)] : [] };
}
export async function answerSession(d: Deps, project: string, b: any) {
  const x = await about(d, String(b.run ?? ""), project); if (!x) return { go: false, command: "Stop", reason: "This run is no longer valid" };
  const { claim, claims, tickets, s } = x, t = tickets[0], now = iso(d), actions: Action[] = [];
  if (t) { // its word can raise the count, stop the ticket, hand in, or teach
    const learned = b.learned && claim.state !== "released" ? learn(s.lessons[claim.project] ?? [], b.learned, claim.key, claim.ref, now) : null, corrections = Math.max(t.corrections, Math.trunc(Math.min(Number(b.corrections) || 0, 99)));
    if (learned) actions.push({ do: "lessons", project: claim.project, list: learned });
    // GitHub says the same by itself. Its message can get lost, and then this one frees the place.
    const repo = s.projects.find((p: any) => p.project === claim.project)?.repo; if (typeof b.opened === "string" && b.opened.toLowerCase().startsWith(`https://github.com/${repo}/pull/`.toLowerCase())) actions.push(...news(claim, "production-pr", { production: b.opened }, now));
    if (b.blocked) actions.push(...news(claim, "blocked", { reason: String(b.blocked), corrections }, now)); else if (corrections > t.corrections && claim.state !== "released") actions.push({ do: "ticket", ticket: t.id, fields: { Corrections: corrections }, events: [] });
    if (actions.length) await d.store("save", await pack(actions, () => claim.project, () => t.command));
  }
  return checkpoint(claim.key, tickets, claims);
}
/** Whose words count. In a public repository anybody may write; in a private one only who was let in, and GitHub does not always call them a member. */
const ours = (pr: any, x: any) => pr.base?.repo?.private === true || ["OWNER", "MEMBER", "COLLABORATOR"].includes(x?.author_association);
/** A request of the factory was opened, closed or reviewed. It names its run in its text, and only the branch of that run counts. */
export async function takeRequest(d: Deps, p: { project: string; base: string; staging: string }, what: "opened" | "closed" | "review", pr: any, review?: any): Promise<boolean> {
  const x = await about(d, String(note<{ run: string }>(pr.body, "run")?.run ?? ""), p.project), url = String(pr.html_url), now = iso(d); if (!x) return false;
  const c = x.claim, t = x.tickets[0], toStaging = pr.base?.ref === p.staging && pr.head.ref === `${c.branch}-staging`, toProduction = pr.base?.ref === p.base && pr.head.ref === c.branch; let actions: Action[] = [];
  if (toStaging && what === "closed" && pr.merged) actions = t?.status === "Needs attention" ? [{ do: "ticket", ticket: c.ticket, fields: { "Staging request": url }, events: [] }] : news(c, "staging", { staging: url }, now); // merged by a person: no session goes on by itself
  if (toProduction && what === "opened") actions = news(c, "production-pr", { production: url, revision: pr.head.sha }, now);
  if (toProduction && t && what === "closed") actions = pr.merged ? merged(c, t, x.claims, now) : declined(c, t, x.claims, { production: url, said: pr.comments + pr.review_comments > 0 }, now);
  // The words of a review are not among the comments that GitHub counts. So the ticket remembers that there are some.
  if (toProduction && t && what === "review" && review?.body?.trim() && review.state !== "approved" && ours(pr, review)) actions = [{ do: "ticket", ticket: t.id, fields: { "Returned because": `See ${url}` }, events: [] }];
  if (actions.length) await d.store("save", await pack(actions, () => c.project, () => t?.command)); return actions.length > 0;
}
/** Somebody or something else than the factory changed production with the work of a ticket that is still open. */
export async function outside(d: Deps, project: string, branch: string, messages: string[]) {
  const s = await d.store("read"), hit = (s.claims as Claim[]).filter(c => c.project === project && c.state !== "released" && messages.some(m => new RegExp(`(^|[^A-Za-z0-9])${c.ref.replace(/[^A-Za-z0-9-]/g, "")}([^A-Za-z0-9]|$)`, "i").test(m)));
  for (const c of hit) {
    if (field(await d.clickup.task(c.ticket), "Production request")) continue; // a person merged the request that was opened for it
    const reason = `Its work reached ${branch} without a production request of the factory. Look at that branch and at the session before anything else goes on`; await d.store("save", { ...(await pack([{ do: "ticket", ticket: c.ticket, status: "Needs attention", reason, events: [] }], () => c.project, () => undefined)) }); await d.store("save", { outbox: [alert(`${c.ref}: ${reason}`)] });
  }
  return hit.length;
}
