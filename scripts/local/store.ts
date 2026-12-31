// The tickets of one developer, as files in their own home folder. Only the running app writes here.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { problem, type FactoryEvent, type Kind, type State, type StoredEvent } from "../../contracts/events.ts";
import { currentAgents, project } from "../../contracts/project.ts";
import type { Summary } from "../../apps/explorer/src/source.ts";

export const HOME = process.env.SHOWRUNNER_HOME || join(homedir(), ".showrunner"), ORG = "local";
export interface Shop { id: string; name: string; folder: string; base: string; /** owner/name on GitHub */ github?: string;
  /** settings files that the developer allowed to be copied; not there: not asked yet */ settings?: string[]; /** how it is installed, started and tested, as a ticket found out */ how?: string; /** the developer wrote that, so no ticket overwrites it */ own?: boolean }
export type Where = "here" | "cloud";
export interface Ticket {
  workflow: string; ticket: string; title: string; text: string; project: string; kind: Kind; where: Where; /** only on tickets from before, which could come from another system */ url?: string; added: string;
  branch: string; folder: string; attempt: number; /** the agent's own conversation, to go on with it */ session?: string;
  /** what the agent said last, when it stopped before it was ready */ said?: string; /** the text for the pull request */ request?: string; pull?: string; started?: string; finished?: string; wants?: Want; /** begins by itself when set-up is done */ waits?: true; /** the agent's process, while it is at work */ pid?: number;
  /** how often it was cut off and went on by itself */ cut?: number; /** what the developer might expect in the copy, and is not there */ missing?: string[];
  /** what it changes and the base does not have yet; not there: not known */ files?: string[];
}
/** Waits for its turn: from the beginning, or going on, perhaps with an answer. */
export interface Want { fresh: boolean; words?: string }

mkdirSync(join(HOME, "tickets"), { recursive: true, mode: 0o700 });
export function write(file: string, value: unknown) { writeFileSync(`${file}.new`, typeof value === "string" ? value : JSON.stringify(value, null, 2), { mode: 0o600 }); renameSync(`${file}.new`, file); }
const read = <T>(file: string, or: T): T => { try { return JSON.parse(readFileSync(file, "utf8")) as T; } catch { return or; } };
export const place = (workflow: string, name = "") => join(HOME, "tickets", workflow, name);

export const shops: Shop[] = read(join(HOME, "projects.json"), []);
export const keepShops = () => write(join(HOME, "projects.json"), shops);
export const tickets = new Map<string, Ticket>(), events = new Map<string, StoredEvent[]>();
for (const id of readdirSync(join(HOME, "tickets"))) {
  const t = read<Ticket | null>(place(id, "ticket.json"), null); if (!t) continue; tickets.set(id, t);
  // A line that was cut off by a power failure is left out. The numbers stay without a hole, because the page waits for a missing one.
  const l: StoredEvent[] = []; if (existsSync(place(id, "events.jsonl"))) for (const x of readFileSync(place(id, "events.jsonl"), "utf8").split("\n")) try { if (x) l.push({ ...JSON.parse(x), cursor: l.length + 1 }); } catch { /* cut off */ }
  events.set(id, l);
}
export const keep = (t: Ticket) => write(place(t.workflow, "ticket.json"), t);

type Hear = (what: "ticket" | "event" | "state" | "output", data: unknown) => void;
const ears = new Set<Hear>();
export const hear = (f: Hear) => { ears.add(f); return () => { ears.delete(f); }; };
export const say: Hear = (what, data) => ears.forEach(f => f(what, data));

/** Adds one event. It counts the numbers itself, so none is missing and none is there twice. */
export function add(workflow: string, e: { type: string; data?: Record<string, unknown>; attempt?: string; run?: string; node?: string; to?: string; source?: "factory" | "claude" }): string | null {
  const l = events.get(workflow)!, source = e.source ?? "claude", seq = l.filter(x => x.source === source && (source === "factory" || x.attempt === e.attempt)).length + 1, at = new Date().toISOString();
  const x = { v: 1, id: `${workflow}-${l.length + 1}`, workflow, source, seq, at, type: e.type, data: e.data ?? {}, ...(e.attempt && { attempt: e.attempt }), ...(e.run && { run: e.run }), ...(e.node && { node: e.node }), ...(e.to && { to: e.to }) } as FactoryEvent;
  const why = problem(x); if (why) return why;
  const s: StoredEvent = { ...x, cursor: l.length + 1, received_at: at }; l.push(s); appendFileSync(place(workflow, "events.jsonl"), `${JSON.stringify(s)}\n`); say("event", s); say("ticket", summary(workflow)); return null;
}
export const state = (t: Ticket, to: State, reason?: string) => add(t.workflow, { source: "factory", type: "workflow.state", data: { state: to, ...(reason && { reason: reason.slice(0, 300) }) } });
export const stateOf = (workflow: string) => project(events.get(workflow)!)!.state;

export function summary(id: string): Summary {
  const t = tickets.get(id)!, w = project(events.get(id)!)!, a = w.attempts.at(-1);
  return { org: ORG, workflow: id, project: t.project, ticket: t.ticket, title: t.title, cycle: 1, ticket_url: t.url ?? null, owner_id: w.ownerId ?? null, owner: w.owner ?? null, state: w.state, reason: w.reason ?? null, active: w.active,
    role: w.lastActivity ?? null, activity: w.lastActivity ?? null, attempt: a?.ordinal ?? 0, run: w.runs.length, corrections: w.corrections, failures: w.nodes.some(n => n.status === "failed"), incomplete: w.incomplete.length > 0,
    added_at: t.added, started_at: t.started ?? null, finished_at: t.finished ?? null, last_received: w.lastReceived!, cursor: w.cursor, agents: currentAgents(w), kind: t.kind };
}
/** Every ticket is made here and gets the next number. */
export function make(p: { title: string; text: string; project: string; kind: Kind; where: Where }): Ticket {
  const used = [...tickets.values()].map(t => Number(/^T-(\d+)$/.exec(t.ticket)?.[1] ?? 0)), ticket = `T-${Math.max(0, ...used) + 1}`, base = `wf-${ticket}`;
  let n = 1; while (tickets.has(`${base}-${n}`)) n++;
  const workflow = `${base}-${n}`, words = p.title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  // A session in the cloud may push only to branches that begin with claude/.
  const branch = `${p.where === "cloud" ? "claude" : "ticket"}/${[workflow.slice(3).toLowerCase(), words].filter(Boolean).join("-")}`;
  const t: Ticket = { ...p, ticket, workflow, branch, folder: join(HOME, "work", workflow), attempt: 0, added: new Date().toISOString() };
  mkdirSync(place(workflow), { recursive: true, mode: 0o700 }); tickets.set(workflow, t); events.set(workflow, []); keep(t);
  const no = add(workflow, { source: "factory", type: "workflow.queued", data: { ticket, title: t.title, project: t.project, kind: t.kind, cycle: 1 } }); if (no) { tickets.delete(workflow); events.delete(workflow); throw new Error(no); }
  return t;
}
