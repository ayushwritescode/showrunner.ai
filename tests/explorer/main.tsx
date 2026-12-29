// The real explorer on a stand-in for the store. Only for tests; it is not part of the product's build.
import { createRoot } from "react-dom/client";
import "@xyflow/react/dist/style.css";
import "../../apps/explorer/src/style.css";
import { App } from "../../apps/explorer/src/App.tsx";
import type { Answer, Link, Order, Power, Press, Seat, Source, Summary, Waiting } from "../../apps/explorer/src/source.ts";
import { currentAgents, project } from "../../contracts/project.ts";
import type { FactoryEvent, StoredEvent } from "../../contracts/events.ts";
import { parallel } from "../../contracts/fixtures/parallel.ts";
import sample from "../../contracts/fixtures/sample-events.json";
import { demo } from "./demo.ts";

import { answer as answerDesk, demo as desk } from "./desk.ts";
import { land } from "../../apps/explorer/src/landing.ts";
land(); const mode = new URLSearchParams(location.search).get("mode") ?? "";
const org = "o1", hidden = "wf-hidden";
const store = new Map<string, StoredEvent[]>();
const save = (e: FactoryEvent): StoredEvent => {
  const l = store.get(e.workflow) ?? []; const s = { ...e, cursor: l.length + 1, received_at: new Date().toISOString() };
  store.set(e.workflow, [...l, s]); return s;
};
if (mode === "demo") demo.forEach(save); else { (sample as FactoryEvent[]).forEach(save); parallel.forEach(save); }
if (mode === "big") for (let i = 0; i < 1000; i++) save({ v: 1, id: `b${i}`, workflow: "wf-big", attempt: "a1", run: `r${1 + Math.floor(i / 200)}`, source: "claude", seq: i + 1, at: "2026-12-25T09:00:00Z",
  type: i % 2 ? "node.finished" : "node.started", node: `n${Math.floor(i / 2)}`, data: i % 2 ? { verdict: "passed" } : { role: `Step ${Math.floor(i / 2)}`, ...(i % 200 > 1 && { depends_on: [`n${Math.floor(i / 2) - 1}`] }) } });
// As after loading older work: nobody assigned, no session, long titles, numbers of another system.
const STATES = ["On hold", "Production PR", "Waiting for staging", "On hold", "Needs attention", "Queued"];
if (mode === "import") { store.clear(); (sample as FactoryEvent[]).forEach(save); for (let i = 0; i < 50; i++) { const wf = `import-p${i % 6}-${100 + i}`, at = "2026-12-24T09:00:00Z";
  save({ v: 1, id: `${wf}-q`, workflow: wf, source: "factory", seq: 1, at, type: "workflow.queued", data: { ticket: i % 3 ? `t0demo${(i * 7919).toString(36)}` : `Request ${100 + i}`, title: `Orders: the overview of all open orders ${i} leaves out every order without a delivery date when the list is sorted`, project: `p${i % 6}`, cycle: 1, ticket_url: "https://github.com/o/r/pull/1" } });
  save({ v: 1, id: `${wf}-s`, workflow: wf, source: "factory", seq: 2, at, type: "workflow.state", data: { state: STATES[i % 6]!, reason: "Open before the factory began; its earlier history is not here" } }); } }
const seat = (id: string, name: string, more: Partial<Seat> = {}): Seat => ({ org, id, name, projects: ["shop", "trips"], available: true, paused: false, teams: 2, points: 3, reserved: 0, missing: [], busy_teams: 0, busy_points: 0, ...more });
let seats: Seat[] = [seat("user-1", "Engineer One", { busy_teams: 1, busy_points: 1 }), seat("user-2", "Engineer Two", { busy_teams: 1, busy_points: 3 }), seat("user-3", "Engineer Three"), seat("user-4", "Engineer Four", { missing: ["all"] })], toldSeats: ((l: Seat[]) => void) | undefined;
const members = [{ id: "u1", name: "Engineer One" }, { id: "u9", name: "Engineer Nine" }];
const text = (kind: "role" | "skill" | "rules", id: string, name: string, about: string, more = {}) => ({ kind, id, name, about, tools: [], body: "You write one change.\n\n# Order\n- Build\n- Test\n\n<img src=x onerror=alert(1)>", revision: "0123456789", updated_at: "2026-12-26T09:00:00Z", url: "https://github.com/o/kit/edit/main/x.md", ...more });
const library = [text("role", "lead", "Lead", "Runs the ticket from start to finish"), text("role", "builder", "Builder", "Writes the change for a hard ticket", { model: "opus", effort: "high", job: "builds", url: "https://github.com/o/kit/edit/main/factory/agents/builder.md" }), text("role", "reviewer", "Reviewer/Tester", "Tries every criterion on the running app", { model: "sonnet", effort: "high", tools: ["Read", "Bash"], job: "judges", needs: ["builder"], skills: ["products"], url: "https://github.com/o/kit/edit/main/factory/agents/reviewer.md" }), text("role", "security-reviewer", "Security reviewer", "Sign-in, rights and secrets", { model: "opus", effort: "high" }), text("skill", "products", "Products", "What the products do"), text("rules", "rules", "Rules", "What no session may do")];
const KINDS = ["development", "incident", "bug", "security", "tests"];
let triage: Waiting[] = mode === "import" ? [{ org, ticket: "t1", ref: "ALARM-1", title: "Incident: many errors in the sign-in service", project: null, kind: "incident", url: "https://app.clickup.com/t/t1", since: new Date(Date.now() - 36e5).toISOString() }] : [], toldTriage: ((l: Waiting[]) => void) | undefined;
// Three finished tickets, and others that have no end.
const DAYS: Record<string, [string, string?]> = {};
if (mode === "days") { store.clear(); const own = [["Beta", "Released", 3, 9], ["Alpha", "Released", 1, 12], ["Gamma", "Cancelled", 5, 10], ["Delta", "On hold", 2], ["Echo", "On hold", 6], ["Zulu", "Needs attention", 4], ["Kilo", "Production PR", 7]] as const, day = (d: number) => `2026-12-${`${d}`.padStart(2, "0")}T09:00:00Z`;
  for (const [title, state, from, to] of own) { const wf = `wf-${title}`; DAYS[wf] = [day(from), to && day(to)]; save({ v: 1, id: `${wf}-q`, workflow: wf, source: "factory", seq: 1, at: day(from), type: "workflow.queued", data: { ticket: `T-${title}`, title, project: "shop", cycle: 1 } });
    save({ v: 1, id: `${wf}-s`, workflow: wf, source: "factory", seq: 2, at: day(to ?? from), type: "workflow.state", data: { state } }); } }
const row = (id: string): Summary => {
  const w = project(store.get(id)!)!, a = w.attempts.at(-1);
  return { org, workflow: id, project: w.project ?? "shop", ticket: w.ticket, title: w.title, cycle: w.cycle, ticket_url: w.ticketUrl, owner_id: w.ownerId, owner: w.owner, state: w.state, reason: w.reason, active: w.active, role: w.lastActivity,
    activity: w.lastActivity, attempt: a?.ordinal ?? 0, run: w.runs.length, corrections: w.corrections, failures: w.nodes.some(n => n.status === "failed"), incomplete: w.incomplete.length > 0, environment: a?.profile,
    started_at: a?.started, ...(mode !== "old" && { added_at: DAYS[id]?.[0] ?? store.get(id)![0]!.at, finished_at: DAYS[id]?.[1] }), last_received: id === "wf-T-7-01" ? new Date(Date.now() - 6 * 60_000).toISOString() : w.lastReceived!, cursor: w.cursor, agents: currentAgents(w), ...(mode !== "old" && { kind: w.kind ?? KINDS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 5] }) };
};
const rows = () => [...[...store.keys()].map(row), ...(mode === "days" || mode === "demo" ? [] : [{ ...row("wf-DEM-101-01"), workflow: hidden, ticket: "DEM-999", owner: "Someone Else", owner_id: "x" }])];
let list: ((r: Summary[]) => void) | undefined; let links: ((l: Link) => void)[] = []; let live: ((e: StoredEvent | null) => void) | undefined; let up = true, user: string | null = mode === "out" || mode === "email" ? null : "u1";
let told: ((u: string | null) => void) | undefined;
let power: Power | null = { on: true, may: true, moves: { Building: ["Hold", "Retry", "Cancel"], Reviewing: ["Hold", "Retry", "Cancel"], Queued: ["Hold", "Cancel"], "On hold": ["Resume", "Retry", "Cancel"], "Needs attention": ["Resume", "Retry", "Cancel"], "Production PR": ["Hold", "Cancel"] } };
let presses: Press[] = [], toldPresses: ((l: Press[]) => void) | undefined, answer: Answer | undefined; const asked: { workflow: string; order: Order; stopped: boolean }[] = [];
const source: Source = {
  password: mode === "email",
  async user() { return user; }, onUser(d) { told = d; return () => {}; }, async signIn(email, password) { if (mode === "email" && (email !== "a@example.test" || password !== "right")) throw new Error("Invalid login credentials"); user = "u1"; told!(user); }, async signOut() { user = null; told!(null); },
  async projects() { return { shop: "Web shop", trips: "Trip planner" }; },
  seats(got) { toldSeats = got; got(seats); return () => { toldSeats = undefined; }; },
  ...(mode !== "old" && { async orgs() { return [{ id: org, name: "Example", may_connect: mode !== "looks" }]; }, desk: answerDesk }),
  ...(mode !== "old" && { async members() { return members; }, async library() { return library; }, triage(got: (l: Waiting[]) => void) { toldTriage = got; got(triage); return () => { toldTriage = undefined; }; } }),
  summaries(got, link) { list = got; links.push(link); link("live"); setTimeout(() => got(rows()), 20); return () => { list = undefined; }; },
  async events(_o, w, after) { if (!up) throw new Error("No connection"); return (store.get(w) ?? []).filter(e => e.cursor > after); },
  watch(_o, _w, event, link) { live = event; links.push(link); link("live"); event(null); return () => { live = undefined; }; },
  async power() { return power; }, presses(got) { toldPresses = got; got(presses); return () => { toldPresses = undefined; }; },
  async press(r, order, stopped) { if (!stopped && order !== "Hold" && order !== "Resume" && r.active) return { ask: "stopped", session: "https://claude.ai/code/cse_1" }; if (answer) return answer;
    asked.push({ workflow: r.workflow, order, stopped }); presses = [{ id: asked.length, org, workflow: r.workflow, command: order, by_name: "Engineer One", at: new Date().toISOString() }, ...presses]; toldPresses?.(presses); return { asked: asked.length }; },
  async detail(_o, w) { return w !== hidden && store.has(w) ? { purgedTo: 0 } : null; },
};
Object.assign(window, { factory: {
  /** Stores an event; `how` says whether the page hears of it. */
  add(e: FactoryEvent, how: "heard" | "missed" | "twice" = "heard") { const s = save(e); if (how !== "missed" && up) { live?.(s); if (how === "twice") live?.(s); } if (up) list?.(rows()); },
  seat(id: string, change: Partial<Seat>) { seats = seats.map(s => (s.id === id ? { ...s, ...change } : s)); toldSeats?.(seats); },
  triage(l: Waiting[]) { triage = l; toldTriage?.(l); },
  desk, asked, power(p: Partial<Power> | null) { power = p && { ...power!, ...p }; }, refuse(why?: string) { answer = why ? { refused: why } : undefined; },
  pressed(refused?: string) { presses = presses.map(p => ({ ...p, done_at: new Date().toISOString(), refused })); toldPresses?.(presses); },
  connection(on: boolean) { up = on; links.forEach(l => l(on ? "live" : "offline")); if (on) { live?.(null); list?.(rows()); } },
} });
createRoot(document.getElementById("root")!).render(<App source={mode === "none" ? null : source} />);
