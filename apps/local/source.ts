// The dashboard's data from the program on this computer, instead of a hosted store.
import type { StoredEvent } from "../../contracts/events.ts";
import type { Link, Order, Source, Summary } from "../explorer/src/source.ts";

export async function call<T = any>(what: string, body: object = {}): Promise<T> {
  let r: Response; try { r = await fetch(`/api/${what}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); } catch { throw new Error("Showrunner is not running any more. Open it again with /showrunner in Claude Code"); }
  const a = await r.json().catch(() => null); if (!r.ok || !a) throw new Error(a?.error ?? "Open Showrunner again with /showrunner in Claude Code"); return a as T;
}
const read = async <T>(what: string): Promise<T> => { const r = await fetch(`/api/${what}`, { cache: "no-store" }); if (!r.ok) throw new Error(r.status === 401 ? "Open Showrunner again with /showrunner in Claude Code" : "Not here"); return r.json() as Promise<T>; };

const live = new EventSource("/api/live"); let state: Link = "offline"; const links = new Set<(l: Link) => void>();
const say = (l: Link) => { state = l; links.forEach(f => f(l)); }; live.addEventListener("hello", () => say("live")); live.addEventListener("error", () => say("offline"));
/** Calls back for one kind of news. `null` after a new connection: something may have been missed. */
export function on<T>(what: "ticket" | "event" | "state" | "output", got: (v: T | null) => void) {
  const f = (e: MessageEvent) => got(JSON.parse(e.data)), again = () => got(null); live.addEventListener(what, f); live.addEventListener("hello", again); return () => { live.removeEventListener(what, f); live.removeEventListener("hello", again); };
}
const linked = (l: (l: Link) => void) => { links.add(l); l(state); return () => { links.delete(l); }; };

const RUN: Order[] = ["Hold", "Cancel"], STOPPED: Order[] = ["Resume", "Retry", "Cancel"];
export const source: Source = {
  async user() { return "me"; }, onUser: () => () => {}, async signIn() {}, async signOut() {},
  async projects() { const s = await call<{ projects: { id: string; name: string }[] }>("state"); return Object.fromEntries(s.projects.map(p => [p.id, p.name])); },
  async power() { return { on: true, may: true, moves: { Queued: RUN, Starting: RUN, Building: RUN, Testing: RUN, Reviewing: RUN, "On hold": STOPPED, "Needs attention": STOPPED, "Production PR": ["Retry", "Cancel"] } }; },
  async press(r, order) { try { await call("press", { workflow: r.workflow, order }); return {}; } catch (e) { return { refused: (e as Error).message }; } },
  summaries(got, link, failed) {
    let rows = new Map<string, Summary>(); const load = () => void read<Summary[]>("tickets").then(l => { rows = new Map(l.map(r => [r.workflow, r])); got([...rows.values()]); }, e => failed(e.message));
    const stop = [on<Summary>("ticket", r => { if (!r) return load(); rows.set(r.workflow, r); got([...rows.values()]); }), linked(link)]; load(); return () => stop.forEach(s => s());
  },
  events: (_org, workflow, after) => read<StoredEvent[]>(`events?workflow=${encodeURIComponent(workflow)}&after=${after}`),
  watch(_org, workflow, event, link) { const stop = [on<StoredEvent>("event", e => { if (!e || e.workflow === workflow) event(e); }), linked(link)]; return () => stop.forEach(s => s()); },
  async detail() { return { purgedTo: 0 }; },
};
