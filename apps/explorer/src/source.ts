// Where the explorer gets its data. The app knows only this interface.
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import type { StoredEvent } from "../../../contracts/events.ts";
import type { NodeStatus } from "../../../contracts/project.ts";

export interface Agent { id: string; role: string; status: NodeStatus; started_at?: string | null; finished_at?: string | null }
export interface Summary {
  org: string; workflow: string; project: string; ticket: string; title: string; cycle: number; ticket_url?: string | null;
  owner_id?: string | null; owner?: string | null; state: string; reason?: string | null; active: boolean; role?: string | null; activity?: string | null;
  attempt: number; run: number; corrections: number; failures: boolean; incomplete: boolean; environment?: string | null;
  added_at?: string | null; started_at?: string | null; finished_at?: string | null; last_received: string; cursor: number;
  agents?: Agent[]; kind?: string; /** set by this page, never by the store: see quiet() */ quiet?: boolean;
}
/** A ticket that no team has yet. */
export interface Waiting { org: string; ticket: string; ref: string; title: string; project?: string | null; kind: string; url?: string | null; since: string }
/** Shown like every other ticket. It has no history yet, so it opens in ClickUp. */
export const TRIAGE = "triage/", NO_PROJECT = "-";
export const asSummary = (t: Waiting): Summary => ({ org: t.org, workflow: TRIAGE + t.ticket, project: t.project ?? NO_PROJECT, ticket: t.ref, title: t.title, kind: t.kind, ticket_url: t.url, cycle: 1, state: "In triage",
  active: false, attempt: 0, run: 0, corrections: 0, failures: false, incomplete: false, added_at: t.since, last_received: t.since, cursor: 0 });
export interface Member { id: string; name: string }
/** A role, a skill or the rules, as the sessions load them. */
export interface Text { kind: "role" | "skill" | "rules"; id: string; name: string; about: string; model?: string | null; effort?: string | null; tools: string[]; job?: string | null; needs?: string[]; skills?: string[]; body: string; url?: string | null; revision?: string | null; updated_at: string }
/** One person's Claude account that the factory may start sessions with. */
export interface Seat {
  org: string; id: string; name: string; projects: string[]; available: boolean; paused: boolean; teams: number; points: number; reserved: number;
  missing: string[]; busy_teams: number; busy_points: number; rests_until?: string | null;
}
export type Order = "Hold" | "Resume" | "Retry" | "Cancel";
/** What the page may offer: whether anybody carries it out, whether this person may, and what fits each state. */
export interface Power { on: boolean; may: boolean; moves: Record<string, Order[]> }
/** Something that a person asked for on this page, and what became of it. */
export interface Press { id: number; org: string; workflow: string; command: Order; by_name: string; at: string; done_at?: string | null; refused?: string | null }
export interface Answer { asked?: number; refused?: string; ask?: "stopped"; session?: string | null }
/** An organisation of this person, and whether they may change what it is connected to. */
export interface Org { id: string; name: string; may_connect: boolean }
export interface Project { project: string; name: string; repo: string; base: string; staging: string }
/** That a key is there, and who gave it. Never the key. */
export interface Connection { kind: "clickup" | "clickup-hook" | "clickup-bot" | "clickup-app" | "github-hook" | "github-app" | "routine" | "key"; name: string; who?: string | null; project?: string | null; sessions: boolean; by: string; at: string; heard_at?: string | null; problem?: string | null }
export interface Desk {
  settings: { enabled: boolean; workspace: string; delivery_list: string; capacity_list: string; triage_list?: string | null; alarm_channel?: string | null; thread_channel?: string | null; staging_channel?: string | null; kit?: string | null; environments: Record<string, string[]> } | null;
  projects: Project[]; connections: Connection[]; senders: string[]; services: { name: string; project?: string | null; environment?: string | null; /** who gets the tickets of its alarms */ person?: string | null; person_name?: string | null }[]; alarm: boolean; /** what is subscribed, as far as Showrunner has set it up or heard it */ subscriptions?: { source: "datadog" | "aws" | "chat"; name: string; at: string; heard_at?: string | null }[]; /** each way in for alarms, and when it was last heard */ alarm_from?: { source: "hand" | "datadog" | "aws"; heard_at?: string | null }[]; clock: boolean; log: { what: string; by: string; at: string }[];
}
/** What the service says after each step. "once" is shown a single time and cannot be asked for again. */
export interface DeskAnswer { now: Desk; missing: string[]; account?: string; workspaces?: Named[]; workspace?: string; lists?: Named[]; channels?: Named[]; people?: Named[]; repos?: { repo: string; base: string; may: boolean }[]; once?: string; address?: string; payload?: string; monitors?: Monitor[]; /** where to go to agree, and what came of it */ go?: string; signed?: "clickup" | "github"; stopped?: boolean; changed?: number; bad?: string[] }
export interface Monitor { id: string; name: string; service: string; environment: string; on: boolean }
interface Named { id: string; name: string }
export type Link = "live" | "offline";
export interface Source {
  /** The names of the projects, by id. */
  projects?(): Promise<Record<string, string>>;
  /** Every seat, then every change. */
  seats?(got: (list: Seat[]) => void): () => void;
  /** What waits in triage, then every change. */
  triage?(got: (list: Waiting[]) => void): () => void;
  /** Null: the store does not know the buttons yet. */
  power?(org: string): Promise<Power | null>;
  press?(r: Summary, order: Order, stopped: boolean): Promise<Answer>;
  /** The newest orders, then every change. */
  presses?(got: (list: Press[]) => void): () => void;
  /** Everybody who may sign in here. */
  members?(): Promise<Member[]>;
  /** The roles, skills and rules of the teams. */
  library?(): Promise<Text[]>;
  /** The organisations of this person. A store that does not know them yet says none. */
  orgs?(): Promise<Org[]>;
  /** One step at the desk where an organisation is connected to other services. */
  desk?(b: object): Promise<DeskAnswer>;
  user(): Promise<string | null>;
  onUser(done: (user: string | null) => void): () => void;
  /** True when people sign in here with e-mail and password instead of at another service. */
  password?: boolean;
  signIn(email?: string, password?: string): Promise<void>;
  signOut(): Promise<void>;
  /** Everything the reader may see now, then every change. */
  summaries(got: (rows: Summary[]) => void, link: (l: Link) => void, failed: (why: string) => void): () => void;
  events(org: string, workflow: string, after: number): Promise<StoredEvent[]>;
  /** Calls back whenever there may be something new, also after a lost connection. */
  watch(org: string, workflow: string, event: (e: StoredEvent | null) => void, link: (l: Link) => void): () => void;
  /** How far the old history of this workflow was removed; null when the reader may not see its details. */
  detail(org: string, workflow: string): Promise<{ purgedTo: number } | null>;
}

const clean = (row: any): StoredEvent => {
  const e = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)) as any;
  return { ...e, cursor: Number(e.cursor), seq: Number(e.seq) };
};
const COLUMNS = "id,workflow,cursor,attempt,run,node,to,source,seq,at,received_at,type,data,v";
const PAGE = 500;

export function supabaseSource(url: string, key: string, provider: string): Source {
  const db: SupabaseClient = createClient(url, key);
  let count = 0;
  const listen = (channel: RealtimeChannel, back: () => void, link: (l: Link) => void) => {
    // Where the live connection is blocked or lost, the page asks again by itself until it is back.
    let ask: ReturnType<typeof setInterval> | undefined;
    channel.subscribe(s => { clearInterval(ask); if (s === "SUBSCRIBED") link("live"); else { link("offline"); ask = setInterval(back, 30_000); } if (s === "SUBSCRIBED") back(); });
    return () => { void db.removeChannel(channel); clearInterval(ask); };
  };
  /** A small table as a whole, again after every change. A store without this table has nothing to show yet. */
  const table = (name: string, order: string, got: (rows: any[]) => void, newest = false) => {
    let stop = () => {}, stopped = false;
    const load = async () => { const { data, error } = await db.from(name).select("*").order(order, { ascending: !newest }).limit(newest ? 200 : 1000); if (!stopped && !error) got(data); return !error; };
    void load().then(ok => { if (ok && !stopped) stop = listen(db.channel(`${name}-${++count}`).on("postgres_changes", { event: "*", schema: "public", table: name }, () => void load()), () => void load(), () => {}); });
    return () => { stopped = true; stop(); };
  };
  return {
    password: provider === "email",
    async projects() { const { data } = await db.from("projects").select("id,name"); return Object.fromEntries((data ?? []).map(p => [p.id, p.name])); },
    seats: got => table("seats", "name", got),
    triage: got => table("triage", "since", got),
    presses: got => table("presses", "id", got, true),
    async power(org) { const { data, error } = await db.rpc("buttons", { p_org: org }); return error ? null : (data as Power | null); },
    async press(r, order, stopped) { const { data, error } = await db.rpc("press", { p_org: r.org, p_workflow: r.workflow, p_command: order, p_seen: r.state, p_stopped: stopped }); if (error) throw new Error(error.message); return data as Answer; },
    async members() { const { data } = await db.from("members").select("user_id,name").order("name"); return (data ?? []).map(m => ({ id: m.user_id, name: m.name })); },
    async library() { const { data } = await db.from("library").select("*").order("place"); return (data ?? []) as Text[]; },
    async orgs() { const { data } = await db.rpc("my_orgs"); return (data ?? []) as Org[]; },
    async desk(b) {
      const token = (await db.auth.getSession()).data.session?.access_token; let r: Response; if (!token) throw new Error("Sign in again");
      try { r = await fetch(`${url}/functions/v1/dispatch/desk`, { method: "POST", cache: "no-store", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(b) }); } catch { throw new Error("The service does not answer. Try again in a minute"); }
      const a = await r.json().catch(() => null); if (!r.ok || !a) throw new Error(a?.error ?? `The service answered ${r.status}`); return a as DeskAnswer;
    },
    async user() { return (await db.auth.getSession()).data.session?.user.id ?? null; },
    onUser(done) { const { data } = db.auth.onAuthStateChange((_e, s) => done(s?.user.id ?? null)); return () => data.subscription.unsubscribe(); },
    async signIn(email = "", password = "") {
      const { error } = provider === "email" ? await db.auth.signInWithPassword({ email, password }) : await db.auth.signInWithOAuth({ provider: provider as any, options: { redirectTo: location.href } });
      if (error) throw new Error(error.message);
    },
    async signOut() { await db.auth.signOut(); },
    summaries(got, link, failed) {
      let rows = new Map<string, Summary>(), stopped = false;
      const put = (r: Summary) => { const k = `${r.org}/${r.workflow}`; const old = rows.get(k); if (!old || Number(old.cursor) <= Number(r.cursor)) rows.set(k, { ...r, cursor: Number(r.cursor) }); };
      const load = async () => {
        const all: Summary[] = [];
        for (let from = 0; ; from += PAGE) {
          const { data, error } = await db.from("workflow_summaries").select("*").order("org").order("workflow").range(from, from + PAGE - 1);
          if (error) { if (!stopped) failed(error.message); return; }
          all.push(...(data as Summary[])); if (data.length < PAGE) break;
        }
        if (stopped) return;
        const before = rows; rows = new Map(); all.forEach(put);
        // What arrived live while this was loading may be newer.
        for (const [k, r] of before) if (rows.has(k)) put(r);
        got([...rows.values()]);
      };
      const stop = listen(db.channel(`list-${++count}`).on("postgres_changes", { event: "*", schema: "public", table: "workflow_summaries" }, p => {
        if (p.eventType === "DELETE") { void load(); return; }
        put(p.new as Summary); got([...rows.values()]);
      }), load, link);
      void load();
      return () => { stopped = true; stop(); };
    },
    async events(org, workflow, after) {
      const all: StoredEvent[] = [];
      for (let from = after; ;) {
        const { data, error } = await db.from("events").select(COLUMNS).eq("org", org).eq("workflow", workflow).gt("cursor", from).order("cursor").limit(PAGE);
        if (error) throw new Error(error.message);
        all.push(...data.map(clean)); if (data.length < PAGE) return all;
        from = all.at(-1)!.cursor;
      }
    },
    watch(org, workflow, event, link) {
      return listen(db.channel(`one-${++count}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "events", filter: `workflow=eq.${workflow}` },
        p => { if ((p.new as any).org === org) event(clean(p.new)); }), () => event(null), link);
    },
    async detail(org, workflow) {
      const { data, error } = await db.from("workflows").select("purged_to").eq("org", org).eq("id", workflow).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? { purgedTo: Number(data.purged_to) } : null;
    },
  };
}
