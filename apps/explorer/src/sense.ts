// Makes the reports of a session readable as a story: who built, who judged it, why it went back, and who repaired it.
// Nothing is invented here. A step that nobody announced is marked as such and gets no time, no result and no evidence.
import { judges } from "../../../contracts/roles.ts";
import type { Attempt, FactoryEdge, FactoryNode, Finding, Run, Workflow } from "../../../contracts/project.ts";

export const roundOf = (n: Pick<FactoryNode, "attempt" | "run">) => `${n.attempt}/${n.run}`;
export const builds = (n: Pick<FactoryNode, "role">) => /build/i.test(n.role);
export const isJudge = (n: Pick<FactoryNode, "role" | "kind">) => n.kind === "agent" && !builds(n) && (judges(n.role) || /security|database|tester/i.test(n.role));
export const same = (a: FactoryNode, b: FactoryNode) => a.logical === b.logical || (a.role === b.role && a.logical === a.role && b.logical === b.role);
/** The names under which sessions spoke of whoever builds, without announcing it. */
const BUILDER = /^(build|worker|lead)/i;

/** Every round of building gets its builder, and what was returned leads to whoever repaired it. */
export function complete(w: Workflow): Workflow {
  for (const a of w.attempts) {
    const rounds = w.runs.filter(r => r.attempt === a.id), last = a === w.attempts.at(-1);
    const inside = (r: Run) => w.nodes.filter(n => roundOf(n) === r.key && !n.parent).sort((x, y) => x.first - y.first);
    const back = (r: Run) => w.edges.filter(e => e.kind === "rejection" && e.nextRun === r.id && e.from.startsWith(`${a.id}/`));
    rounds.forEach((r, i) => {
      const next = rounds[i + 1], judged = inside(r).filter(isJudge);
      // A return that was only given as a verdict. Somebody of the same role who looked again and accepted has settled it.
      if (next && next.purpose !== "staging") for (const n of judged) {
        if (n.verdict !== "returned" || w.edges.some(e => e.from === n.key && e.kind === "rejection") || judged.some(m => m.first > n.first && same(m, n) && m.verdict === "accepted")) continue;
        w.edges.push({ key: `${n.key}>${next.key}`, kind: "rejection", from: n.key, to: n.key, messages: [], findings: own(w, n).map(f => f.key), nextRun: next.id, first: n.first });
      }
    });
    rounds.forEach((r, i) => {
      if (r.purpose === "staging") return;
      const here = inside(r), real = here.filter(n => !n.placeholder), named = here.find(n => n.placeholder && BUILDER.test(n.id)), mends = r.purpose === "correction";
      for (const n of real) if (builds(n) && mends) n.mends = true;
      if (!real.some(builds) && (real.some(isJudge) || named?.findings.length || back(r).length)) {
        const judged = real.some(isJudge), busy = !judged && last && w.active && !r.finished;
        const b: FactoryNode = named ?? { key: `${r.key}/builder`, id: "builder", attempt: a.id, run: r.id, role: "Builder", logical: "Builder", kind: "agent", status: "done", checks: [], evidence: [], seen: [], findings: [], reportedBy: [], placeholder: true, first: 0 };
        // The first of its round, whenever it was mentioned; between two whole numbers, so that nothing else moves.
        Object.assign(b, { role: "Builder", logical: "Builder", placeholder: false, assumed: true, mends, status: busy ? "running" : "done", first: Math.min(b.first || Infinity, ...real.map(n => n.first), ...rounds.slice(i + 1).flatMap(inside).map(n => n.first), 1e9) - 0.5 });
        if (!named) w.nodes.push(b);
      }
      // Whoever judged first in this round judged what was built in it. A second look by the same role follows the first one.
      const all = inside(r).filter(n => !n.placeholder && builds(n)), b = all[0]; if (!b) return;
      for (const n of all.slice(0, -1)) n.partly = true;
      const met: FactoryNode[] = [];
      for (const n of real.filter(isJudge)) {
        if (!met.some(m => same(m, n)) && n.first > b.first && !w.edges.some(e => e.to === n.key && e.kind === "dependency")) w.edges.push({ key: `${b.key}>${n.key}:needs`, kind: "dependency", from: (all.findLast(x => x.first < n.first) ?? b).key, to: n.key, messages: [], findings: [], first: n.first });
        met.push(n);
      }
    });
    for (const e of w.edges) {
      if (e.kind !== "rejection" || !e.from.startsWith(`${a.id}/`)) continue;
      const to = w.nodes.find(n => n.key === e.to), from = w.nodes.find(n => n.key === e.from), next = rounds.find(r => r.id === e.nextRun);
      if (from?.verdict === "accepted") e.remark = true;
      if (!next || (to && to.run === next.id && !to.placeholder && !isJudge(to))) continue;
      e.to = (inside(next).find(n => !n.placeholder && builds(n)) ?? to)?.key ?? e.to;
    }
  }
  w.nodes.sort((x, y) => x.first - y.first); w.edges.sort((x, y) => x.first - y.first);
  if (!w.nodes.some(n => n.placeholder)) w.incomplete = w.incomplete.filter(x => !x.includes("never announced"));
  return w;
}

// ---- Why
/** One reason in plain words, and the finding behind it where there is one. */
export interface Reason { text: string; finding?: Finding; lead?: string }
const WEIGHT: Record<string, number> = { high: 0, medium: 1, low: 3 }, weight = (f: Finding) => WEIGHT[f.severity ?? ""] ?? 2;
/** What this step itself found, the most serious first. What it only repaired does not count. */
export const own = (w: Workflow, n: FactoryNode) => n.findings.map(k => w.findings.find(f => f.key === k)).filter((f): f is Finding => !!f && (f.raisedBy === n.key || isJudge(n))).sort((a, b) => weight(a) - weight(b));
export const mended = (w: Workflow, n: FactoryNode) => w.findings.filter(f => f.resolvedBy === n.key).sort((a, b) => weight(a) - weight(b));
/** An agent's own words as points: its list, or else its sentences. */
export const points = (text = "") => { const list = text.split("\n").map(l => /^\s*[-*•]\s+(.+)$/.exec(l)?.[1]).filter((l): l is string => !!l); return list.length ? list : text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map(s => s.trim()).filter(Boolean); };
/** Older reports are whole pages, and their first line is the headline. */
const head = (text = "") => (text.split("\n").find(l => l.trim()) ?? "").replace(/^\s*[-*•#]+\s+/, "").replace(/\*\*/g, "").trim();

export function reasons(w: Workflow, n: FactoryNode): Reason[] {
  const found = own(w, n).map((f): Reason => ({ text: f.summary, finding: f })), of = (result: string, lead: string) => n.seen.filter(s => s.result === result).map((s): Reason => ({ text: s.criterion, lead }));
  if (n.error !== undefined) return [{ text: n.error }, ...(n.assertion ? [{ text: n.assertion, lead: "Check:" }] : [])];
  if (n.verdict === "returned" || n.verdict === "failed") { const all = found.length ? found : of("unmet", "Does not work yet:"); return all.length ? all : n.output ? [{ text: n.output }] : []; }
  if (n.verdict === "blocked") { const all = of("open", "Could not be tried:"); return all.length ? all : n.output ? [{ text: n.output }] : []; }
  return [];
}
/** What the box in the diagram says about it, in a few words. */
export function gist(w: Workflow, n: FactoryNode): string | undefined {
  const why = reasons(w, n);
  if (why.length) return [why[0]!.lead, head(why[0]!.text)].filter(Boolean).join(" ");
  if (builds(n)) { const done = mended(w, n); return head(n.output) || (done.length ? head(done[0]!.resolution) : n.assumed && n.status !== "running" ? "The session gave no details" : undefined); }
  if (n.verdict === "accepted" || n.verdict === "passed") {
    const open = n.seen.filter(s => s.result === "open").length;
    if (n.seen.length) return `${n.seen.filter(s => s.result === "met").length} of ${n.seen.length} criteria met${open ? `, ${open} could not be tried` : ""}`;
    if (n.tests) return `${n.tests.passed} of ${n.tests.total} checks passed`;
  }
  return n.kind === "agent" ? head(n.output) || undefined : undefined;
}

/** How much more there is than the box has room for. */
export const more = (w: Workflow, n: FactoryNode) => { const all = reasons(w, n).length || (builds(n) && !n.output ? mended(w, n).length : 0); return all > 1 ? `+${all - 1} more` : undefined; };

// ---- And then
/** The steps that a returned piece of work went through afterwards. */
export function after(w: Workflow, n: FactoryNode) {
  const e = w.edges.find(e => e.kind === "rejection" && e.from === n.key), rounds = w.runs.filter(r => r.attempt === n.attempt), at = rounds.findIndex(r => r.key === roundOf(n));
  const builder = e?.nextRun ? w.nodes.find(b => b.key === e.to && b.run === e.nextRun && builds(b)) : undefined;
  const later = w.nodes.filter(m => m.attempt === n.attempt && m !== n && isJudge(m) && !m.placeholder && m.first > n.first && rounds.findIndex(r => r.key === roundOf(m)) >= at);
  const again = later.find(m => same(m, n) && (!builder || m.first > builder.first)), others = builder ? later.filter(m => roundOf(m) === roundOf(builder) && !same(m, n)) : [];
  return { edge: e, builder, again, others, over: !w.active || n.attempt !== w.attempts.at(-1)?.id };
}
/** How far a finding has come, for a person. */
export function standOf(w: Workflow, f: Finding): string {
  if (f.state === "confirmed") return "Repaired and accepted";
  const from = w.nodes.find(n => n.key === f.raisedBy), next = from && after(w, from);
  if (f.state === "open") return next?.over ? "Not repaired in this run" : "Being repaired";
  return next?.again?.status === "running" ? "Repaired, being checked again" : next?.over ? "Repaired, not checked again in this run" : "Repaired, waits to be checked again";
}
/** How a run ended, in a few words. Nothing while it is at work. */
export const runEnd = (w: Workflow, a: Attempt) => (!a.ended && a === w.attempts.at(-1) ? undefined : a.requested ? "production request opened" : a.stopped ? "stopped before it was finished" : a.ended ? "ended" : "no end reported");
/** Why a further run began although there was one before: what kept that one from being finished. */
export function whyRun(w: Workflow, id: string): { lead: string; reason?: string } | undefined {
  const i = w.attempts.findIndex(a => a.id === id), p = w.attempts[i - 1]; if (!p) return;
  const run = `Run ${p.ordinal}`;
  return p.requested ? { lead: `${run} had opened its production request. Nobody recorded why the ticket was started again.` } : p.stopped ? { lead: `${run} stopped before it was finished, so the ticket was tried again.`, reason: p.stopped } : { lead: `${run} ${p.ended ? "had ended" : "never reported its end"}. Nobody recorded why the ticket was started again.`, reason: p.said };
}
/** Why somebody judges here although the change had been judged before: new code needs a new verdict. */
export function whyCheck(w: Workflow, n: FactoryNode): { note: string; text: string } | undefined {
  if (!isJudge(n)) return;
  const here = w.nodes.filter(m => roundOf(m) === roundOf(n) && m.first < n.first), before = here.findLast(m => isJudge(m) && same(m, n)), run = w.runs.find(r => r.key === roundOf(n));
  if (before) return run?.purpose !== "staging" && before.verdict === "accepted" && before.revision && n.revision && before.revision !== n.revision
    ? { note: "checks it with staging", text: "The same change was put together with what is already on staging. That is new code, so it is judged again before it is merged." } : { note: "looked again", text: "The same reviewer looked at this once more." };
  return run?.purpose === "correction" && here.some(builds) ? { note: "checks the repair", text: "The builder changed the code. A verdict counts only for the code it was given for, so the reviewers look again, also those who had accepted before." } : undefined;
}
