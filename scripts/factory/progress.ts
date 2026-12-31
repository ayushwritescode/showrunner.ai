// Reports what happens in a session. It must never stop the work: whatever goes wrong here ends in a note on the
// screen. The one exception is a session that corrects without end: the agents judge themselves whether they get on, and this is only the last brake.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { problem, type FactoryEvent } from "../../contracts/events.ts";
import { redact } from "../../contracts/redact.ts";
import { judges } from "../../contracts/roles.ts";
import type { Other } from "../../automation/dispatch.ts";

/** No rule of the work: it only ends a session that turns in circles. */
export const MOST_ROUNDS = 6;
export const home = () => process.env.FACTORY_HOME ?? join(homedir(), ".factory");
const file = (n: string) => join(home(), n);
export interface State { project?: string; run: string; workflow: string; attempt: string; ticket: string; scope: number; base: string; branch: string; /** the branch of an earlier attempt, whose work may be on staging already */ recoverFrom?: string; /** the other open tickets of the project when this one started */ others?: Other[]; vm: string; seq: number; corrections: string[]; used: number; lost: number; beat: number; now: string; roles: Record<string, string>; reviews: Record<string, { revision: string; verdict: string }>; findings: Record<string, string>; /** what was tried, per step: the point and its result */ seen?: Record<string, Record<string, string>>; /** per round: what it is for, who builds in it, and whether that was reported as finished */ rounds?: Record<string, { purpose: string; builder?: string; built?: boolean }>; repo?: string; heads?: Record<string, string>; /** where this run reports, and the key that is good for this run only */ report?: { address: string; key: string } }
const MOST_KEPT = 2000, LOCK_WAIT = Number(process.env.FACTORY_LOCK_WAIT ?? 10_000);
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Agents of one session may report at the same moment. */
function locked<T>(name: string, wait: number, work: () => T): T | undefined {
  const dir = file(name), until = Date.now() + wait;
  for (;;) {
    try { mkdirSync(dir); break; } catch (e: any) {
      if (e.code === "ENOENT") throw e;
      try { if (Date.now() - statSync(dir).mtimeMs > 30_000) { rmSync(dir, { recursive: true, force: true }); continue; } } catch { continue; }
      if (Date.now() >= until) return undefined;
      pause(20);
    }
  }
  try { return work(); } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); }
}
export const state = (): State | null => { try { return JSON.parse(readFileSync(file("state.json"), "utf8")); } catch { return null; } };
const put = (name: string, content: string) => { writeFileSync(file(`${name}.new`), content, { mode: 0o600 }); renameSync(file(`${name}.new`), file(name)); };
const spool = (): FactoryEvent[] => { try { return readFileSync(file("spool.jsonl"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };

/** The ticket's code as it is now. A reviewer may stand in another folder, so the place is remembered at the start. */
function code(repo = "."): { head: string; clean: boolean; top: string } | null {
  const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try { return { top: git("rev-parse", "--show-toplevel"), head: git("rev-parse", "HEAD"), clean: !git("status", "--porcelain", "--", ":/", ":(exclude,top)evidence") }; } catch { return null; }
}

/** The same as long as it is the same machine: a random mark on the disk together with the boot. */
export function machine(): string {
  mkdirSync(home(), { recursive: true });
  if (!existsSync(file("mark"))) writeFileSync(file("mark"), randomBytes(16).toString("hex"));
  let boot = ""; try { boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(); } catch { /* not Linux */ }
  return `vm-${createHash("sha256").update(readFileSync(file("mark"), "utf8") + boot).digest("hex").slice(0, 12)}`;
}

export function begin(text: string): State {
  const p = JSON.parse(text), old = state();
  for (const k of ["run", "workflow", "attempt", "ticket", "branch", "base"]) if (typeof p[k] !== "string" || !p[k]) throw new Error(`The assignment has no "${k}"`);
  if (old?.run === p.run) return old!;
  mkdirSync(home(), { recursive: true }); rmSync(file("spool.jsonl"), { force: true }); for (const f of readdirSync(home())) if (f.startsWith("missed-")) rmSync(file(f), { force: true });
  const s: State = { ...(typeof p.project === "string" && { project: p.project }), run: p.run, workflow: p.workflow, attempt: p.attempt, ticket: p.ticket, scope: Number(p.scope), base: p.base, branch: p.branch, ...(typeof p.recoverFrom === "string" && { recoverFrom: p.recoverFrom }), ...(Array.isArray(p.others) && { others: p.others.filter((o: any) => /^claude\/[a-z0-9][a-z0-9-]*$/.test(o?.branch)).map((o: any) => ({ ticket: String(o.ticket), title: String(o.title), status: String(o.status), branch: o.branch })) }), vm: machine(), seq: 0, corrections: [], used: Number(p.correctionsUsed) || 0, lost: 0, beat: 0, now: "r1", roles: {}, reviews: {}, findings: {}, repo: code()?.top, heads: {}, ...(typeof p.report?.address === "string" && typeof p.report.key === "string" && { report: { address: p.report.address, key: p.report.key } }) };
  put("state.json", JSON.stringify(s));
  report("attempt.started", { data: { ticket: s.ticket, vm: s.vm, scope: String(s.scope), ...(typeof p.title === "string" && p.title && { title: p.title.slice(0, 200) }) } });
  return s;
}

/** Why these results prove nothing, or nothing at all. */
const unproven = (r: string[]) => (r.includes("unmet") ? "a point is recorded as unmet" : r.includes("met") ? "" : "nothing is recorded that was tried and seen");
const buildFirst = (run: string) => `Nobody has reported the building of ${run}, so a person could not see who built what is reviewed here. Report it first, then start the review again: node.started {"run":"${run}","node":"build-${run.slice(1)}","data":{"role":"Builder","input":"what was to be built or repaired"}} and node.finished {"run":"${run}","node":"build-${run.slice(1)}","data":{"verdict":"passed","revision":"...","output":"- what works now, in one or two plain sentences"}}. If you took over earlier work unchanged, say that in the output`;
export interface Told { ok: boolean; note?: string; stop?: boolean }
export function report(type: string, more: { run?: string; node?: string; to?: string; data?: Record<string, unknown> } = {}): Told {
  const judging = (type === "node.started" && judges(`${more.data?.role}`)) || (type === "node.finished" && more.data?.verdict === "accepted"), is = judging ? code(state()?.repo) : null;
  const r = locked("lock", LOCK_WAIT, (): Told => {
    const s = state();
    if (!s) return { ok: false, note: "No ticket has begun in this session" };
    if (type === "correction.requested") {
      const next = `${more.data?.next_run}`;
      if (!s.corrections.includes(next)) {
        if (s.used + s.corrections.length >= MOST_ROUNDS) return { ok: false, stop: true, note: `${MOST_ROUNDS} correction rounds did not settle it. Do not correct again: save the work, report the open findings and hand over to a person` };
        s.corrections.push(next);
      }
    }
    const place = `${more.run}/${more.node}`, round = s.rounds?.[`${more.run}`];
    if (type === "node.started" && judges(`${more.data?.role}`) && round && round.purpose !== "staging" && !round.built) return { ok: false, stop: true, note: buildFirst(`${more.run}`) };
    if (type === "node.finished" && more.data?.verdict === "accepted" && s.roles[place]) { // whoever judges may run things now, so it has to be the code that was handed over
      const no = !is ? "git did not answer" : !is.clean ? "there are changes that are not committed" : is.head !== s.heads?.[place] ? "there are other commits than when the review began" : more.data.revision !== is.head ? "the verdict names another revision" : "";
      const bare = unproven(Object.values(s.seen?.[place] ?? {}));
      if (!no && bare) return { ok: false, stop: true, note: `This verdict does not count: ${bare}. Record every point with check.seen, then give the verdict again` };
      if (no) return { ok: false, stop: true, note: `This verdict does not count: ${no}. The code must be exactly as it was at node.started. Put it back and start a new review` };
    }
    if (type === "staging.verified") {
      const bare = unproven(Object.entries(s.seen ?? {}).filter(([k]) => k.startsWith(`${more.run}/`)).flatMap(([, v]) => Object.values(v)));
      if (bare) return { ok: false, stop: true, note: `Staging does not count as checked: ${bare}. Record every point with check.seen in this run first` };
    }
    const e = { v: 1, id: `${s.workflow}-${s.attempt}-${s.seq + 1}`, workflow: s.workflow, attempt: s.attempt, ...(more.run && { run: more.run }), source: "claude", seq: s.seq + 1, at: new Date().toISOString(), type,
      ...(more.node && { node: more.node }), ...(more.to && { to: more.to }), data: redact(more.data ?? {}) } as FactoryEvent;
    const why = problem(e);
    if (why) { put("state.json", JSON.stringify(s)); return { ok: false, note: `Not reported: ${why}` }; }
    s.seq++;
    // Remembered for the request: the last verdict of each reviewer, and the round that is going on.
    if (type === "run.started") { s.now = more.run!; (s.rounds ??= {})[more.run!] = { purpose: `${more.data?.purpose}` }; }
    if (round && type === "node.started" && /build/i.test(`${more.data?.role}`)) round.builder = more.node;
    if (round && type === "node.finished" && round.builder === more.node) round.built = true;
    if (type === "node.started" && judges(`${more.data?.role}`)) { s.roles[place] = `${more.data?.role}`; s.reviews[`${more.data?.role}`] = { revision: "", verdict: "not finished" }; (s.heads ??= {})[place] = is?.head ?? ""; delete s.seen?.[place]; }
    if (type === "check.seen") ((s.seen ??= {})[place] ??= {})[`${(e.data as any).criterion}`] = `${more.data?.result}`;
    if (type === "finding.raised") s.findings[`${more.data?.finding_id}`] = `${(e.data as any).summary ?? ""}`.slice(0, 200);
    const role = s.roles[place];
    if (role && (type === "node.finished" || type === "node.failed")) s.reviews[role] = { revision: `${more.data?.revision ?? ""}`, verdict: type === "node.failed" ? "failed" : `${more.data?.verdict ?? "none"}` };
    if (spool().length >= MOST_KEPT) { s.lost++; put("state.json", JSON.stringify(s)); return { ok: false, note: "Too many reports are waiting, this one is dropped" }; }
    appendFileSync(file("spool.jsonl"), `${JSON.stringify(e)}\n`);
    put("state.json", JSON.stringify(s));
    return { ok: true };
  });
  if (r) return r;
  try { writeFileSync(file(`missed-${randomBytes(6).toString("hex")}`), ""); } catch { /* then it is only on the screen */ } // counted at the end, so that the gap shows
  return { ok: false, note: "Somebody else is reporting, this one is dropped" };
}

/** A setting of this machine. Several projects share one machine set-up, so NAME_PROJECT goes before NAME. */
export const setting = (name: string): string | undefined => { const own = state()?.project?.toUpperCase().replace(/[^A-Z0-9]/g, "_"); return (own && process.env[`${name}_${own}`]) || process.env[name]; };

/** Where this run reports and with which key: as the assignment says, or as this machine is set up. */
const line = (to: "events" | "check" | "keys"): { url?: string; key?: string } => { const r = state()?.report; return r ? { url: `${r.address}/${to === "events" ? to : `dispatch/${to}`}`, key: r.key } : { url: to === "events" ? setting("FACTORY_EVENTS_URL") : setting("FACTORY_CHECK_URL")?.replace(/\/check$/, `/${to}`), key: setting("FACTORY_EVENTS_KEY") }; };

/** Sends what waits. Sent again later under the same id if there is no answer. Returns how many still wait. */
export async function flush(timeout = 5000): Promise<number> {
  const { url, key } = line("events");
  if (!url || !state()) return spool().length;
  if (!/^https:\/\//.test(url) && !/^http:\/\/127\.0\.0\.1:/.test(url)) return spool().length;
  for (let i = 0; i < 10; i++) {
    const some = spool().slice(0, 50);
    if (!some.length) return 0;
    let answers: { id: string; status: string }[];
    try {
      const r = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(timeout), headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) }, body: JSON.stringify(some) });
      if (!r.ok) return spool().length;
      answers = ((await r.json()) as any).events;
    } catch { return spool().length; }
    const stored = new Set(answers.filter(a => a.status === "accepted" || a.status === "duplicate").map(a => a.id)), refused = new Set(answers.filter(a => !stored.has(a.id)).map(a => a.id));
    if (!stored.size && !refused.size) return spool().length;
    const done = locked("lock", 3000, () => {
      put("spool.jsonl", spool().filter(e => !stored.has(e.id) && !refused.has(e.id)).map(e => `${JSON.stringify(e)}\n`).join(""));
      const s = state()!; s.lost += refused.size; put("state.json", JSON.stringify(s)); return true;
    });
    if (!done) return spool().length;
  }
  return spool().length;
}
/** The last word of a session. What could not be sent is not left lying on the machine. */
export async function close(reason: string, tries = 3): Promise<Told> {
  const missed = state() ? readdirSync(home()).filter(f => f.startsWith("missed-")) : [], lost = (state()?.lost ?? 0) + missed.length;
  if (lost) report("telemetry.gap", { data: { lost, reason: "Refused or dropped during the work" } });
  report("attempt.ended", { data: { reason } });
  let left = 1;
  for (let i = 0; i < tries && left; i++) { left = await flush(); if (left && i < tries - 1) await new Promise(ok => setTimeout(ok, 1000 * 2 ** i)); }
  rmSync(file("spool.jsonl"), { force: true });
  return left ? { ok: false, note: `${left} reports could not be delivered and were removed. The history of this ticket is incomplete` } : { ok: true };
}
/** Called by Claude Code itself. It says only that something happened, never what was in it. */
export function hook(input: any) {
  const s = state();
  if (!s) return;
  const name = /^[A-Za-z0-9 _-]{1,40}$/.test(input?.agent_type ?? "") ? input.agent_type : "";
  const activity = input?.hook_event_name === "SubagentStart" && name ? `${name} started` : input?.hook_event_name === "SubagentStop" && name ? `${name} finished` : "";
  if (!activity && Date.now() - s.beat < 60_000) return;
  locked("lock", 500, () => { const n = state()!; n.beat = Date.now(); put("state.json", JSON.stringify(n)); });
  report("heartbeat", activity ? { data: { activity } } : {});
}
/** What an investigation found, for the ticket. It belongs to no ticket that this session builds. */
export async function found(b: any): Promise<boolean> {
  const own = (n: string) => process.env[`${n}_${String(b?.project).toUpperCase().replace(/[^A-Z0-9]/g, "_")}`] || process.env[n], url = own("FACTORY_CHECK_URL")?.replace(/\/check$/, "/found"), key = own("FACTORY_EVENTS_KEY");
  if (!url?.endsWith("/found")) return false;
  try { const r = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) }, body: JSON.stringify(redact(b)) }); await r.body?.cancel(); return r.ok; } catch { return false; }
}
/** The answer of a look at the alarms. It belongs to no ticket, so the address and the key come with it. */
export async function sorted(b: any): Promise<boolean> {
  const { report, ...rest } = b ?? {}; if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(String(report?.address)) || !report.key) return false;
  try { const r = await fetch(`${report.address}/dispatch/sorted`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json", authorization: `Bearer ${report.key}` }, body: JSON.stringify(redact(rest)) }); await r.body?.cancel(); return r.ok; } catch { return false; }
}
/** Asks whether the ticket still stands. No answer is not a yes: nothing is merged or handed in without one. */
/** What this organisation lets its sessions use, from the vault, while this run is alive. Handed on to a program and never written down or printed. */
export async function sessionKeys(): Promise<Record<string, string>> {
  const { url, key } = line("keys"), s = state(); if (!url || !s) return {};
  try { const r = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) }, body: JSON.stringify({ run: s.run }) }); if (!r.ok) { await r.body?.cancel(); return {}; } return await r.json() as Record<string, string>; } catch { return {}; }
}
export async function check(blocked?: string, learned?: object, opened?: string): Promise<{ go: boolean | "unknown"; command?: string; scope?: number; reason?: string }> {
  const { url, key } = line("check"), s = state();
  if (!url || !s) return { go: "unknown", reason: "No checkpoint address is set up" };
  try {
    const r = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) },
      body: JSON.stringify({ run: s.run, corrections: s.used + s.corrections.length, ...(blocked && { blocked: redact(blocked).slice(0, 250) }), ...(learned && { learned: redact(learned) }), ...(opened && { opened }) }) });
    const a: any = await r.json();
    if (!r.ok || typeof a?.go !== "boolean") throw new Error();
    return a;
  } catch { return { go: "unknown", reason: "The checkpoint did not answer" }; }
}
