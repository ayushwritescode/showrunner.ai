// Which part of a workflow is on the canvas, and where everything stands.
import dagre from "@dagrejs/dagre";
import { duty, stepOf } from "./names.ts";
import type { FactoryEdge, FactoryNode, NodeStatus, Run, Workflow } from "../../../contracts/project.ts";

export type Level = "run" | "detail";
export interface Box { id: string; title: string; sub: string; status: NodeStatus; note?: string; x: number; y: number; w: number; h: number; node: FactoryNode }
export interface Line { id: string; from: string; to: string; number: number; kind: "message" | "dependency" | "rejection" | "next" | "contains"; label?: string; /** Only for work that goes back to a box on its left: the height at which the arrow passes above the others. */ top?: number; /** Where a long arrow passes the columns between, so that it runs through a gap and not behind a box. */ way?: [x: number, y: number][]; /** For returned work: its place among these arrows, and half the height of the box it ends on. */ lane?: number; half?: number; edge?: FactoryEdge }
export const W = 190; const H = 76;

export const STATUS: Record<NodeStatus, string> = { unknown: "Not announced", running: "Running", stopped: "No end reported", done: "Finished", returned: "Changes requested", failed: "Failed" };
export const statusText = (n: FactoryNode) => (n.verdict ? { accepted: "Accepted", returned: "Changes requested", passed: "Passed", failed: "Failed", blocked: "Blocked" }[n.verdict] : STATUS[n.status]);
export const runOf = (n: { attempt: string; run: string }) => `${n.attempt}/${n.run}`;
/** For people, a run is one complete cycle: from the start to the production request. The events call that an attempt, and call the steps inside it runs. */
export const cycle = (attempt: string) => `Run ${attempt.replace(/\D/g, "") || "?"}`;
const PART: Record<string, string> = { implementation: "Build", correction: "Correction", staging: "Staging test", recovery: "Continued" };
export function part(w: Workflow, key?: string): string {
  const r = w.runs.find(r => r.key === key); if (!r) return "Unknown step";
  const name = (x: Run) => stepOf(x) ?? PART[x.purpose] ?? "Step", like = w.runs.filter(x => x.attempt === r.attempt && name(x) === name(r)), n = like.indexOf(r) + 1;
  return `${name(r)}${r.purpose === "correction" || n > 1 ? ` ${n}` : ""}`;
}
/** The step, with its run where a ticket has several. */
export const place = (w: Workflow, key?: string) => { const r = w.runs.find(r => r.key === key); return r && w.attempts.length > 1 ? `${cycle(r.attempt)}, ${part(w, key).toLowerCase()}` : part(w, key); };
export const span = (ms?: number) => ms === undefined ? "unknown" : ms < 60_000 ? `${Math.round(ms / 1000)} s`
  : ms < 3_600_000 ? `${Math.floor(ms / 60_000)} min ${Math.floor((ms % 60_000) / 1000)} s` : `${Math.floor(ms / 3_600_000)} h ${Math.floor((ms % 3_600_000) / 60_000)} min`;
export const runTime = (r: { started?: string; finished?: string }) => (r.started && r.finished ? Date.parse(r.finished) - Date.parse(r.started) : undefined);

function layout(boxes: Box[], lines: Line[], ahead: (l: Line) => boolean, tight = false) {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: tight ? 12 : 46, edgesep: 24, ranksep: 54 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const b of boxes) g.setNode(b.id, { width: b.w, height: b.h });
  for (const l of lines) if (ahead(l)) g.setEdge(l.from, l.to, l.label ? { width: 64, height: 26, labelpos: "c" } : {}); // room for the word on the arrow
  dagre.layout(g);
  for (const b of boxes) { const p = g.node(b.id) as { x: number; y: number }; b.x = p.x - b.w / 2; b.y = p.y - b.h / 2; }
  // Between two columns the layout puts one more point; every second one stands in a column.
  for (const l of lines) if (ahead(l)) { const p = (g.edge(l.from, l.to) as { points?: { x: number; y: number }[] } | undefined)?.points ?? []; if (p.length > 3) l.way = p.slice(1, -1).filter((_, i) => i % 2 === 1).map(({ x, y }) => [x, y]); }
  // Work returned to a box on the left runs above everything else; each arrow gets its own height.
  const roof = Math.min(...boxes.map(b => b.y));
  let k = 0;
  for (const l of lines) if (l.kind === "rejection" && !ahead(l)) { l.top = roof - 46 - 28 * k; l.lane = k++ % 5; l.half = boxes.find(b => b.id === l.to)!.h / 2; }
}

/** One run from its start to the production request, corrections included, from left to right. */
export function picture(w: Workflow, level: Level, attempt?: string, tight = false): { boxes: Box[]; lines: Line[] } {
  const own = w.nodes.filter(n => n.attempt === attempt), rounds = w.runs.filter(r => r.attempt === attempt).map(r => r.key), round = (n: FactoryNode) => rounds.indexOf(runOf(n));
  const parentOf = (n: FactoryNode) => (n.parent ? own.find(p => p.id === n.parent && p.run === n.run && p !== n) : undefined);
  const shown = own.filter(n => level === "detail" || !parentOf(n)), here = new Map(shown.map(n => [n.key, n])), main = shown.filter(n => !n.parent && !n.placeholder);
  // In the roles view the arrows of a hidden step belong to the step around it.
  const visible = (key: string): string => {
    let n = own.find(x => x.key === key);
    for (let i = 0; n && !here.has(n.key) && i < 10; i++) n = parentOf(n);
    return n?.key ?? key;
  };
  // Returned work goes on to the agent that takes it up in the next round.
  const receiver = (e: FactoryEdge) => {
    const to = own.find(n => n.key === e.to), next = main.filter(n => n.run === e.nextRun);
    return !next.length || (to?.run === e.nextRun && !to?.placeholder) ? e.to : (next.find(n => n.logical === to?.logical) ?? next[0]!).key;
  };
  const lines: Line[] = [], index = new Map(shown.map((n, i) => [n.key, i]));
  const ahead = (l: Line) => (l.kind !== "rejection" && l.kind !== "message") || index.get(l.from)! < index.get(l.to)!;
  for (const e of w.edges) {
    const from = visible(e.from), to = visible(e.kind === "rejection" ? receiver(e) : e.to);
    if (from === to || !here.has(from) || !here.has(to) || (e.kind === "rejection" && here.get(to)!.placeholder)) continue;
    lines.push({ id: e.key, from, to, number: 0, kind: e.kind, edge: e, label: e.kind === "rejection" ? "returned" : undefined });
  }
  // What a trusted system reported names no step before it, so it follows the last one that began earlier.
  // An agent that names nobody follows whoever had ended when it began, or is followed by the next one. Agents that worked at the same time stay without a line.
  // The first of a new round always follow the round before.
  const over = (a: FactoryNode, b: FactoryNode) => (a.finished ? !!b.started && a.finished <= b.started : a.status === "stopped");
  main.forEach((n, i) => {
    if (lines.some(l => l.to === n.key && ahead(l))) return;
    const alone = !lines.some(l => l.to === n.key || l.from === n.key), earlier = main.slice(0, i);
    const before = (alone ? earlier.findLast(b => round(b) === round(n) && (n.kind === "operation" || over(b, n))) : undefined) ?? earlier.findLast(b => round(b) < round(n));
    const after = before || !alone ? undefined : main.slice(i + 1).find(a => round(a) === round(n) && a.kind !== "operation" && over(n, a)), [from, to] = before ? [before, n] : [n, after];
    if (to) lines.push({ id: `then:${n.key}`, from: from.key, to: to.key, number: 0, kind: "next" });
  });
  if (level === "detail") for (const n of shown) { const p = parentOf(n); if (p) lines.push({ id: `in:${n.key}`, from: p.key, to: n.key, number: 0, kind: "contains" }); }
  // A dependency next to messages in the same direction would only repeat the line.
  const pairs = new Set(lines.filter(l => l.kind !== "dependency").map(l => `${l.from}>${l.to}`)), kept = lines.filter(l => l.kind !== "dependency" || !pairs.has(`${l.from}>${l.to}`));
  kept.filter(l => l.edge && l.kind !== "dependency").forEach((l, i) => { l.number = i + 1; });
  const used = new Set(kept.flatMap(l => [l.from, l.to])), boxes = shown.filter(n => !n.placeholder || used.has(n.key)).map((n): Box => {
    const inside = own.filter(c => c.parent === n.id && c.run === n.run).length, counted = n.tests ? `${n.tests.passed} of ${n.tests.total} checks` : inside && level === "run" ? `${inside} inside` : undefined;
    return { id: n.key, node: n, title: n.role, status: n.placeholder ? "unknown" : n.status, x: 0, y: 0, w: W, h: tight ? 62 : H, sub: statusText(n), note: [round(n) > 0 && part(w, runOf(n)), duty(n), counted].filter(Boolean).join(" · ") || undefined };
  });
  if (boxes.length) layout(boxes, kept, ahead, tight);
  return { boxes, lines: kept };
}

export type View = "workflows" | "board" | "teams" | "roles" | "connect";
export type Sort = "news" | "added" | "started" | "finished" | "title";
export interface Place { view?: View; queue?: string; sort?: Sort; turned?: boolean; look?: string; org?: string; workflow?: string; attempt?: string; run?: string; pick?: string; at?: number; level: Level; with?: string }
export const readPlace = (search: string): Place => {
  const q = new URLSearchParams(search), level = q.get("level"), view = q.get("view"), at = Number(q.get("at")), sort = q.get("sort");
  const get = (k: string) => q.get(k) ?? undefined;
  return {
    view: view === "board" || view === "teams" || view === "roles" || view === "connect" ? view : "workflows", queue: get("queue"),
    sort: sort === "added" || sort === "started" || sort === "finished" || sort === "title" ? sort : undefined, turned: q.has("turned") || undefined,
    look: get("look"), org: get("org"), workflow: get("workflow"), attempt: get("attempt"), run: get("run"), pick: get("pick"), with: get("with"),
    at: Number.isInteger(at) && at > 0 ? at : undefined, level: level === "detail" ? level : "run",
  };
};
export const writePlace = (p: Place) => {
  const q = new URLSearchParams();
  for (const k of ["queue", "look", "org", "workflow", "attempt", "run", "pick", "at", "with"] as const) if (p[k] !== undefined) q.set(k, String(p[k]));
  if (p.view && p.view !== "workflows") q.set("view", p.view);
  if (p.sort && p.sort !== "news") q.set("sort", p.sort);
  if (p.turned) q.set("turned", "1");
  if (p.level !== "run") q.set("level", p.level);
  return q.size ? `?${q}` : location.pathname;
};
