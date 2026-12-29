// Whether a diagram tells a story that makes sense, whatever a session left out of its reports.
import test from "node:test";
import assert from "node:assert/strict";
import { told } from "../../apps/explorer/src/names.ts";
import type { Summary } from "../../apps/explorer/src/source.ts";
import { quiet, standing } from "../../apps/explorer/src/standing.ts";
import { after, builds, gist, isJudge, more, own, reasons, roundOf, runEnd, standOf, whyCheck, whyRun } from "../../apps/explorer/src/sense.ts";
import { picture } from "../../apps/explorer/src/view.ts";
import type { FactoryEvent, StoredEvent } from "../events.ts";
import { parallel } from "../fixtures/parallel.ts";
import sample from "../fixtures/sample-events.json" with { type: "json" };

type Say = [type: string, at: string, data?: object, to?: string];
/** "a1/r1/review-1" in short; the numbers of the events follow the order. */
const make = (l: Say[]): StoredEvent[] => l.map(([type, at, data = {}, to], i) => { const [attempt, run, node] = at.split("/"); return { v: 1, id: `e${i + 1}`, workflow: "w", attempt, run, node, to, source: "claude", seq: i + 1, cursor: i + 1, at: new Date(Date.UTC(2026, 11, 28, 10, i)).toISOString(), received_at: "2026-12-28T10:00:00.000Z", type, data } as StoredEvent; });
const stored = (l: FactoryEvent[]) => l.map((e, i) => ({ ...e, cursor: i + 1, received_at: e.at })) as StoredEvent[];
const begin = (run: string, purpose: string): Say => ["run.started", run, { purpose }];
const judge = (at: string, verdict?: string, role = "Reviewer/Tester"): Say[] => [["node.started", at, { role }], ...(verdict ? [["node.finished", at, { verdict, output: "- The rest works." }] as Say] : [])];

/** What has to hold in every diagram. */
function sense(events: StoredEvent[], name: string) {
  const w = told(events)!;
  for (const a of w.attempts) {
    const { boxes, lines } = picture(w, "run", a.id), rounds = w.runs.filter(r => r.attempt === a.id), of = new Map(boxes.map(b => [b.id, b])), at = (id: string) => rounds.findIndex(r => r.key === roundOf(of.get(id)!.node));
    for (const l of lines.filter(l => l.kind === "rejection")) {
      assert.ok(!isJudge(of.get(l.to)!.node), `${name}: returned work never goes to somebody who judges`);
      assert.ok(builds(of.get(l.to)!.node), `${name}: a return leads to a repair`); assert.ok(at(l.to) > at(l.from), `${name}: a repair comes after the return`);
    }
    for (const [i, r] of rounds.entries()) {
      const here = boxes.filter(b => roundOf(b.node) === r.key).map(b => b.node), judged = here.filter(isJudge), b = here.find(builds);
      if (r.purpose === "staging") continue;
      if (judged.length) assert.ok(b && judged.every(j => j.first > b.first), `${name}: ${r.key} has a builder before its reviewers`);
      const next = rounds[i + 1]; if (!next || next.purpose === "staging") continue;
      for (const j of judged.filter(j => j.verdict === "returned" && !judged.some(m => m.first > j.first && m.role === j.role))) assert.ok(lines.some(l => l.from === j.key && l.kind === "rejection"), `${name}: ${j.key} was returned and leads on`);
    }
    for (const n of boxes.map(b => b.node)) if (n.assumed) assert.deepEqual([n.started, n.finished, n.verdict, n.evidence, n.seen, n.tests], [undefined, undefined, undefined, [], [], undefined], `${name}: nothing is invented`);
    for (const n of boxes.map(b => b.node)) if (["returned", "blocked", "accepted"].includes(n.verdict ?? "") && (n.output || n.seen.length || own(w, n).length)) assert.ok(gist(w, n), `${name}: ${n.key} says why`);
  }
  return w;
}

// A session that built everything itself and announced only its reviewers.
const silent: Say[] = [["attempt.started", "a1"], begin("a1/r1", "implementation"), ...judge("a1/r1/review-1", "returned"),
  ["finding.raised", "a1/r1/review-1", { finding_id: "f-2", summary: "Old orders load slowly.", severity: "low" }], ["finding.raised", "a1/r1/review-1", { finding_id: "f-1", summary: "Half of the orders are lost.", severity: "high", place: "Orders.cs:4" }],
  begin("a1/r2", "correction"), ["correction.requested", "a1/r1/review-1", { finding_id: "f-1", next_run: "r2" }, "build-1"], ...judge("a1/r2/review-2"),
  ["finding.resolved", "a1/r2/build-1", { finding_id: "f-1", summary: "Every order is stored." }]];
const key = (w: { nodes: { key: string }[] }, k: string) => w.nodes.find(n => n.key === k) as any;

test("every known history gives a diagram that makes sense, at every moment", () => {
  for (const [name, all] of [["sample", stored(sample as FactoryEvent[])], ["parallel", stored(parallel)], ["silent", make(silent)]] as const) for (let i = 1; i <= all.length; i++) sense(all.slice(0, i), `${name} at ${i}`);
});
test("a round without an announced builder shows one, marked, and returned work goes there", () => {
  const w = sense(make(silent), "silent"), { boxes, lines } = picture(w, "run", "a1");
  assert.deepEqual(boxes.map(b => [b.title, b.sub]), [["Builder", "Built"], ["Reviewer/Tester", "Changes requested"], ["Builder", "Repaired"], ["Reviewer/Tester", "Running"]]);
  assert.deepEqual(lines.filter(l => l.kind === "rejection").map(l => [l.from, l.to]), [["a1/r1/review-1", "a1/r2/build-1"]]);
  assert.ok(boxes[0]!.node.assumed); assert.equal(boxes[0]!.gist, "The session gave no details"); assert.equal(boxes[2]!.gist, "Every order is stored."); assert.deepEqual(w.incomplete, []);
});
test("a box says why, the most serious first, and the details say what came of it", () => {
  const w = told(make(silent))!, n = key(w, "a1/r1/review-1");
  assert.equal(gist(w, n), "Half of the orders are lost."); assert.equal(more(w, n), "+1 more"); assert.deepEqual(reasons(w, n).map(r => r.finding!.id), ["f-1", "f-2"]);
  assert.equal(after(w, n).builder!.key, "a1/r2/build-1"); assert.equal(after(w, n).again!.key, "a1/r2/review-2"); assert.equal(standOf(w, own(w, n)[0]!), "Repaired, being checked again");
  const done = told(make([...silent, ["check.seen", "a1/r2/review-2", { criterion: "Orders are kept", tried: "x", saw: "y", result: "met" }], ["node.finished", "a1/r2/review-2", { verdict: "accepted", output: "- Good." }]]))!;
  assert.equal(gist(done, key(done, "a1/r2/review-2")), "1 of 1 criteria met"); assert.equal(standOf(done, own(done, key(done, "a1/r1/review-1"))[0]!), "Repaired and accepted");
});
test("a verdict of returned leads on although nobody asked for the correction, and not when the same role accepts after all", () => {
  const two = (last: Say[]) => make([["attempt.started", "a1"], begin("a1/r1", "implementation"), ...judge("a1/r1/review-1", "accepted"), ...judge("a1/r1/security-1", "returned", "Security"), ...last, begin("a1/r2", "correction"), ...judge("a1/r2/review-2")]);
  const from = (l: Say[]) => picture(sense(two(l), "asked by nobody"), "run", "a1").lines.filter(l => l.kind === "rejection").map(l => l.from);
  assert.deepEqual(from([]), ["a1/r1/security-1"]); assert.deepEqual(from(judge("a1/r1/security-2", "accepted", "Security")), []);
});
test("a correction that has just begun shows its builder at work; one that never came is said on the box", () => {
  const open = make([["attempt.started", "a1"], begin("a1/r1", "implementation"), ...judge("a1/r1/review-1", "returned"), begin("a1/r2", "correction")]), w = sense(open, "just begun");
  assert.equal(picture(w, "run", "a1").boxes.at(-1)!.sub, "Running"); assert.equal(picture(w, "run", "a1").boxes.length, 3);
  const over = sense(make([["attempt.started", "a1"], begin("a1/r1", "implementation"), ...judge("a1/r1/review-1", "returned"), ["attempt.ended", "a1"]]), "never came");
  assert.match(picture(over, "run", "a1").boxes.at(-1)!.note!, /not repaired in this run/);
});
test("a remark of somebody who accepted is no return, and a look into an incident has no builder", () => {
  const w = sense(make([["attempt.started", "a1"], begin("a1/r1", "implementation"), ...judge("a1/r1/review-1", "accepted"), begin("a1/r2", "correction"), ["correction.requested", "a1/r1/review-1", { next_run: "r2" }, "build-1"], ...judge("a1/r2/review-2")]), "remark");
  assert.deepEqual(picture(w, "run", "a1").lines.filter(l => l.label).map(l => [l.kind, l.label]), [["message", "remark"]]);
  assert.deepEqual(told(make([["attempt.started", "a1"], begin("a1/r1", "implementation"), ["node.started", "a1/r1/plan-1", { role: "Planner" }]]))!.nodes.map(n => n.role), ["Planner"]);
});
test("a further run says why it began, and an ended one how it ended", () => {
  const stop = (n: number, reason: string): Say[] => [["heartbeat", `a${n}`], ["attempt.ended", `a${n}`, { reason }]], state = (s: string, reason?: string): Say => ["workflow.state", "//", { state: s, reason }];
  const all: Say[] = [["attempt.started", "a1"], begin("a1/r1", "implementation"), ...judge("a1/r1/review-1", "accepted"), state("Needs attention", "The session stopped: One point could not"), ...stop(1, "One point could not be tried on staging."), ["attempt.ended", "a1", { reason: "Tried again" }], state("Queued", "Another ticket is being worked on"), state("Starting"),
    ["attempt.started", "a2"], begin("a2/r1", "implementation"), ["production_pr.opened", "a2/r1", { approval: "pending" }], ["attempt.ended", "a2", { reason: "Finished" }], ["attempt.started", "a3"], state("Needs attention", "The session did not answer"), ["attempt.started", "a4"], ["attempt.started", "a5"]];
  const l = make(all).map(e => ({ ...e, attempt: e.attempt || undefined, run: e.run || undefined, node: e.node || undefined, source: e.type === "workflow.state" || (e.data as any).reason === "Tried again" ? "factory" : e.source })) as StoredEvent[], w = told(l)!;
  assert.deepEqual(w.attempts.map(a => runEnd(w, a)), ["stopped before it was finished", "production request opened", "stopped before it was finished", "no end reported", undefined]);
  assert.equal(whyRun(w, "a1"), undefined); assert.deepEqual(whyRun(w, "a2"), { lead: "Run 1 stopped before it was finished, so the ticket was tried again.", reason: "One point could not be tried on staging." });
  assert.match(whyRun(w, "a3")!.lead, /Nobody recorded why/); assert.equal(whyRun(w, "a4")!.reason, "The session did not answer"); assert.match(whyRun(w, "a5")!.lead, /never reported its end/);
});
test("a run that only ended is not called stopped: finished, handed over, or work brought over from elsewhere", () => {
  const end = (reason: string, ...states: string[]) => { const w = told(make([["attempt.started", "a1"], begin("a1/r1", "implementation"), ["attempt.ended", "a1", { reason }], ...states.map((state): Say => ["workflow.state", "//", { state }])]).map(e => ({ ...e, attempt: e.attempt || undefined, run: e.run || undefined, node: e.node || undefined })) as StoredEvent[])!; return runEnd(w, w.attempts[0]!); };
  assert.equal(end("Brought over", "Released"), "ended"); assert.equal(end("Finished"), "ended"); assert.equal(end("Brought over", "Needs attention", "Production PR"), "production request opened"); assert.equal(end("Brought over", "On hold"), "stopped before it was finished");
});
test("whoever judges once more says why: a repair, or the change put together with staging", () => {
  const at = (n: string, revision: string): Say[] => [["node.started", n, { role: "Security" }], ["node.finished", n, { verdict: "accepted", revision, output: "- Good." }]];
  const w = told(make([["attempt.started", "a1"], begin("a1/r1", "implementation"), ...at("a1/r1/s-1", "one"), ...judge("a1/r1/review-1", "returned"), begin("a1/r2", "correction"), ...at("a1/r2/s-2", "two"), ...at("a1/r2/s-3", "three"), ...at("a1/r2/s-4", "three")]))!;
  assert.deepEqual(["a1/r1/s-1", "a1/r2/s-2", "a1/r2/s-3", "a1/r2/s-4"].map(k => whyCheck(w, key(w, k))?.note), [undefined, "checks the repair", "checks it with staging", "looked again"]);
  assert.equal(picture(w, "run", "a1").boxes.find(b => b.id === "a1/r2/s-2")!.note, "Correction 1 · checks the repair");
});
test("on staging the second look follows the second deployment", () => {
  const w = told(make([["attempt.started", "a1"], begin("a1/r1", "staging"), ["deployment.ready", "a1/r1", { revision: "x" }], ...judge("a1/r1/review-1", "blocked"), ["deployment.ready", "a1/r1", { revision: "x" }], ...judge("a1/r1/review-2", "accepted")]))!, { boxes, lines } = picture(w, "run", "a1");
  assert.deepEqual(boxes.map(b => lines.filter(l => l.from === b.id).length), [1, 1, 1, 0], "one straight line"); assert.equal(lines.find(l => l.to === "a1/r1/review-2")!.from, boxes[2]!.id);
});
test("each run keeps its own reasons, although every session counts its findings from one", () => {
  const w = told(make([...silent, ["attempt.ended", "a1"], ["attempt.started", "a2"], begin("a2/r1", "implementation"), ...judge("a2/r1/review-1", "returned"), ["finding.raised", "a2/r1/review-1", { finding_id: "f-1", summary: "Something else." }]]))!;
  assert.equal(gist(w, key(w, "a1/r1/review-1")), "Half of the orders are lost."); assert.equal(gist(w, key(w, "a2/r1/review-1")), "Something else."); assert.equal(w.findings.length, 3);
});

test("a session that the factory did not start is no longer at work after five silent hours, and never finished", () => {
  const row = { workflow: "abc123", state: "Starting", active: true, attempt: 1, last_received: "2026-12-29T00:00:00Z" } as Summary;
  const at = (hours: number, r = row) => standing(quiet(r, Date.parse(r.last_received) + hours * 3_600_000)).who;
  assert.deepEqual([at(4), at(6), at(6, { ...row, workflow: "wf-DEM-1-01" }), at(6, { ...row, state: "Production PR" })], ["agents", "hold", "agents", "person"]);
});
