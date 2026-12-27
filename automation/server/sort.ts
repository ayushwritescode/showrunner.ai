// Which alarms need a ticket. New kinds of alarms are collected for some minutes, then one session looks at all of them together with the
// open tickets. It only answers: this program checks the answer, and makes at most one ticket for each cause. It reads no code and no log.
import { redactLong } from "../../contracts/redact.ts";
import { sha256 } from "../../telemetry/ingest/handler.ts";
import { machineOf, MOST_TEXT, type Engineer, type Project } from "../dispatch.ts";
import { readEngineer } from "../clickup.ts";
import { ticketOf, type Group } from "../alerts.ts";
import { investigate } from "./investigate.ts";
import type { Deps } from "./dispatcher.ts";

/** One look at a time. `verdict` waits here until it has been carried out. */
interface Look { key: "sorting"; run: string; at: string; open: boolean; groups: string[]; tickets: string[]; verdict?: Verdict[] | null; rest?: string | null }
export interface Verdict { alarms: string[]; do: "ticket" | "known" | "watch"; ticket?: string; title?: string; what?: string; criteria?: string[]; why?: string }
const COLLECT = 5 * 60_000, ANSWER = 30 * 60_000, REST = 3_600_000, LOST = 4 * 3_600_000, A_DAY = 12, MOST = 30, TICKETS = 300;
const say = (v: unknown, n: number) => redactLong(typeof v === "string" ? v : "", n).replace(/\s+/g, " ").trim().slice(0, n), iso = (n: number) => new Date(n).toISOString();

export async function sort(d: Deps, holder: string, s: any): Promise<void> {
  const now = d.now(), all: Group[] = await d.store("groups"), look: Look | null = await d.store("seen", { key: "sorting" }), save = (p: object) => d.store("save", { holder, ...p });
  if (look?.open && look.verdict) { await settle(d, s, all.filter(g => look.groups.includes(g.key)), look.verdict, save); 
    // What the answer left out is asked again in an hour, or together with the next new kind.
    const done = new Set(look.verdict.flatMap(v => v.alarms)); await save({ seen: { key: "sorting", open: false, verdict: null }, groups: look.groups.filter(k => !done.has(k)).map(key => ({ key, asked: iso(now + REST) })) }); return sort(d, holder, s); }
  const waiting = all.filter(g => g.state === "waiting"); if (!waiting.length) return;
  // Nobody looked for hours: an incident in production is not left lying. One ticket for each service, not for each alarm.
  const lost = waiting.filter(g => g.environment !== "staging" && !g.quiet && now - Date.parse(g.asked) > LOST);
  const of = (g: Group) => g.service || g.key; if (lost.length) { await settle(d, s, lost, [...new Set(lost.map(of))].map(x => lost.filter(g => of(g) === x)).map(l => ({ alarms: l.map(g => g.key), do: "ticket", title: l.length > 1 ? `${l.length} kinds of alarms of ${l[0]!.service}` : l[0]!.title, why: "No agent could look at it" })), save); return sort(d, holder, s); }
  if (!s.settings.enabled || (look?.open && now - Date.parse(look.at) < ANSWER) || (look?.rest && Date.parse(look.rest) > now) || now - Math.min(...waiting.map(g => Date.parse(g.asked))) < COLLECT) return;
  const day = `looks|${iso(now).slice(0, 10)}`, used = (await d.store("seen", { key: day }))?.count ?? 0; if (used >= A_DAY) return;
  // The text of an alarm can come from a stranger. So the look has a task of its own, without any repository; an engineer's is only taken while there is none, never because it failed.
  const engineers = async () => { const projects: Project[] = s.projects.map((p: any) => ({ id: p.project, repos: [p.repo], base: p.base, profile: p.profile })), staff: Engineer[] = (await d.clickup.list(s.settings.capacity_list)).map(readEngineer).filter(e => e.id && e.available && !e.paused);
    return staff.flatMap(e => projects.map(p => `${e.id}:${machineOf(p, undefined, s.settings.environments)}`)).map(d.routine).find(Boolean); }, r = d.routine("alarms") ?? await engineers(); if (!r) return;
  const groups = waiting.sort((a, b) => Number(a.environment === "staging") - Number(b.environment === "staging") || Date.parse(a.asked) - Date.parse(b.asked)).slice(0, MOST), tickets = (await d.clickup.around(s.settings.workspace, s.settings.delivery_list)).slice(0, TICKETS);
  const run = `look-${crypto.randomUUID()}`, key = `showrun_${[...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, "0")).join("")}`;
  const write = () => JSON.stringify({ alarms: { run, list: groups.map((g, i) => ({ id: i + 1, service: g.service, environment: g.environment, project: g.project, alarm: g.title, says: g.says, version: g.version, since: g.since, last: g.at, seen: g.count, quiet: g.quiet, ...(g.why && { before: g.why }) })), tickets: tickets.map(t => ({ id: t.id, title: say(t.title, 160), status: t.status, ...(t.delivery && { delivery: true }) })) }, report: { address: String(s.settings.address).replace(/\/dispatch$/, ""), key } });
  while (tickets.length && new TextEncoder().encode(write()).length > MOST_TEXT) tickets.splice(-10); const text = write();
  // Written down first: the start is never repeated in the same minute, and the key opens nothing but this one answer.
  await save({ seen: { key: day, count: used + 1 } }); await save({ door: { hash: await sha256(key), door: "sort" }, seen: { key: "sorting", run, at: iso(now), open: true, groups: groups.map(g => g.key), tickets: tickets.map(t => t.id), verdict: null, rest: null } });
  let status = 0; try { const x = await d.http(r.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(60_000), headers: { authorization: `Bearer ${r.key}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01" }, body: JSON.stringify({ text }) }); status = x.status; await x.body?.cancel(); } catch { /* it may have begun: its answer is waited for */ }
  if (status >= 400) { d.log(`Nobody looks at the alarms yet: Claude answered ${status}`); await save({ seen: { key: "sorting", open: false, rest: iso(now + REST) } }); }
}

/** The answer of the session, once, and only about what it was asked. What does not fit is left out, and those alarms wait for the next look. */
export async function sorted(d: Deps, b: any): Promise<boolean> {
  const look: Look | null = await d.store("seen", { key: "sorting" }); if (!look?.open || look.verdict || b?.run !== look.run || !Array.isArray(b.groups)) return false;
  const free = new Set(look.groups.map((_, i) => i + 1)), verdict: Verdict[] = [];
  for (const g of b.groups.slice(0, MOST)) {
    const ids = [...new Set<number>((Array.isArray(g?.alarms) ? g.alarms : []).map(Number))].filter(i => free.has(i)), title = say(g?.title, 160), ticket = String(g?.ticket ?? "");
    if (!ids.length || !["ticket", "known", "watch"].includes(g.do) || (g.do === "ticket" && !title) || (g.do === "known" && !look.tickets.includes(ticket))) continue;
    ids.forEach(i => free.delete(i)); verdict.push({ alarms: ids.map(i => look.groups[i - 1]!), do: g.do, why: say(g.why, 300), ...(title && { title }), ...(g.do === "known" && { ticket }), ...(g.do === "ticket" && { what: say(g.what, 1500), criteria: (Array.isArray(g.criteria) ? g.criteria : []).slice(0, 8).map((c: unknown) => say(c, 300)).filter(Boolean) }) });
  }
  if (!verdict.length) return false; await d.store("save", { seen: { key: "sorting", verdict } }); return true;
}

/** Each cause on its own, so that a break in between costs at most one ticket too many and never one too few. */
async function settle(d: Deps, s: any, all: Group[], verdict: Verdict[], save: (p: object) => Promise<any>) {
  for (const v of verdict) {
    const groups = all.filter(g => v.alarms.includes(g.key) && g.state === "waiting"); if (!groups.length) continue;
    let ticket = v.do === "known" ? v.ticket : undefined;
    const outbox: object[] = [];
    if (v.do === "ticket") { const t = ticketOf(groups, { title: v.title!, what: v.what, criteria: v.criteria }); if (s.settings.triage_list) ticket = await d.clickup.create(s.settings.triage_list, t); else outbox.push({ ticket: "alarm", what: { do: "alert", text: `${t.name}\n${t.description}` } }); }
    await save({ outbox, groups: groups.map(g => ({ key: g.key, state: "settled", looked: g.count, ticket: ticket ?? null, name: v.title ?? g.title, why: v.why ?? "" })) });
    const g = groups.find(x => x.environment === "production"); if (v.do === "ticket" && ticket && g) await investigate(d, s, g, ticket, save);
  }
}
