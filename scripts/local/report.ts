// What the ticket tool tells the dashboard. The dashboard starts the agent and names a file; every line in it is one event.
// Without that file nothing is written, so the plugin alone works as before.
import { appendFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

export interface Told { type: string; data: Record<string, unknown>; attempt?: string; run?: string; node?: string; to?: string }
/** One round: a builder, then those who judge. It begins again in each attempt. */
export interface Round { attempt: string; n: number; built?: boolean; over?: boolean; nodes: Record<string, string>; found: { id: string; open: boolean; node: string }[] }
interface Known { title: string; branch: string; criteria: { id: string; text: string }[]; reviews: Record<string, { role: string; verdict: string }>; rounds: number; round?: Round }
interface Answer { verdict: string; seen: { id?: string; tried: string; saw: string; result: string }[]; findings: string[] }

/** Is this the ticket's own copy? Programs that the agent starts inherit its surroundings, also tests that use this tool in a repository of theirs. */
function own(folder: string) { const real = (p: string) => { const r = realpathSync.native(p); return process.platform === "win32" ? r.toLowerCase() : r; }; try { let at = process.cwd(); while (!existsSync(join(at, ".git"))) { if (dirname(at) === at) return false; at = dirname(at); } return real(at) === real(folder); } catch { return false; } }
const file = !process.env.SHOWRUNNER_FOLDER || own(process.env.SHOWRUNNER_FOLDER) ? process.env.SHOWRUNNER_OUTBOX : undefined, attempt = process.env.SHOWRUNNER_ATTEMPT ?? "a1";
const NAMES: Record<string, string> = { "reviewer-tester": "Reviewer/Tester", security: "Security", dba: "DBA", "infra-aws": "Infra AWS" };
const tell = (e: Told) => { if (file) appendFileSync(file, `${JSON.stringify({ attempt, ...e })}\n`); };
const run = (r: Round) => `r${r.n}`, builder = (r: Round) => `b${r.n}`;

function next(t: Known, purpose: "implementation" | "correction" | "recovery") {
  const old = t.round?.attempt === attempt ? t.round : undefined, r: Round = t.round = { attempt, n: (old?.n ?? 0) + 1, nodes: {}, found: (t.round?.attempt === attempt ? t.round.found : []) };
  tell({ type: "run.started", run: run(r), data: { purpose, previous_run: old ? run(old) : null } });
  tell({ type: "node.started", run: run(r), node: builder(r), data: { role: "Builder", branch: t.branch, ...(purpose === "implementation" && { input: t.criteria.map(c => `- ${c.text}`).join("\n").slice(0, 2000) }) } });
}
/** Somebody works on the ticket. In a new attempt that is a new round. */
export function working(t: Known, again: boolean) { if (file && t.round?.attempt !== attempt) next(t, again ? "recovery" : "implementation"); }
/** The builder is done and `role` begins to judge. */
export function judging(t: Known, role: string, head: string, about: string, tests: string[]) {
  if (!file) return; working(t, true); const r = t.round!;
  if (!r.built) {
    for (const f of r.found.filter(f => f.open)) { tell({ type: "finding.resolved", run: run(r), node: builder(r), data: { finding_id: f.id, summary: about.slice(0, 1000) || "Repaired", revision: head } }); f.open = false; }
    tell({ type: "node.finished", run: run(r), node: builder(r), data: { verdict: "passed", revision: head, output: [`- ${about}`, ...tests.map(x => `- Passed: ${x}`)].join("\n").slice(0, 2000) } }); r.built = true;
  }
  r.nodes[role] = `${role}-${run(r)}-${Object.keys(r.nodes).length + 1}`;
  tell({ type: "node.started", run: run(r), node: r.nodes[role], data: { role: NAMES[role] ?? role, depends_on: [builder(r)], revision: head } });
}
/** What a reviewer answered. When all have answered and something was returned, the next round begins. */
export function judged(t: Known, role: string, a: Answer, head: string) {
  const r = t.round, node = r?.nodes[role]; if (!file || !r || !node) return;
  for (const s of a.seen) tell({ type: "check.seen", run: run(r), node, data: { criterion: (t.criteria.find(c => c.id === s.id)?.text ?? s.tried).slice(0, 300), tried: s.tried, saw: s.saw, result: s.result, revision: head } });
  for (const f of a.findings) { const id = `f${r.found.length + 1}`; r.found.push({ id, open: true, node }); tell({ type: "finding.raised", run: run(r), node, data: { finding_id: id, summary: f } }); }
  tell({ type: "node.finished", run: run(r), node, data: { verdict: a.verdict, revision: head, ...(a.findings.length && { output: a.findings.map(f => `- ${f}`).join("\n").slice(0, 2000) }) } });
  const here = Object.keys(r.nodes).map(k => t.reviews[k]).filter(x => !!x); if (here.some(x => x.verdict === "at work") || !here.some(x => x.verdict === "returned")) return;
  for (const x of here.filter(x => x.verdict === "returned")) { const from = r.nodes[x.role]!, own = r.found.filter(f => f.open && f.node === from);
    for (const f of own.length ? own : [undefined]) tell({ type: "correction.requested", run: run(r), node: from, to: `b${r.n + 1}`, data: { ...(f && { finding_id: f.id }), next_run: `r${r.n + 1}` } }); }
  tell({ type: "run.finished", run: run(r), data: { outcome: "correction" } }); next(t, "correction");
}
export function finished(t: Known) { const r = t.round; if (!file || !r || r.over || r.attempt !== attempt) return; r.over = true; tell({ type: "run.finished", run: run(r), data: { outcome: "accepted" } }); }
