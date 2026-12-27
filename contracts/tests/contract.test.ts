import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { problem, canonical, type FactoryEvent, type StoredEvent } from "../events.ts";
import { redact } from "../redact.ts";
import { compare, project } from "../project.ts";
import { parallel } from "../fixtures/parallel.ts";

const sample: FactoryEvent[] = JSON.parse(readFileSync(new URL("../fixtures/sample-events.json", import.meta.url), "utf8"));
const stored = (l: FactoryEvent[]): StoredEvent[] => l.map((e, i) => ({ ...e, cursor: i + 1, received_at: e.at }));
const view = (l: FactoryEvent[]) => project(stored(l))!;

test("the supplied sample is valid as it stands, and so is the richer one", () => {
  for (const e of [...sample, ...parallel]) assert.equal(problem(e), null, e.id);
});
test("wrong events are refused", () => {
  const e = sample[4]!;
  const bad: [string, unknown][] = [
    ["version", { ...e, v: 2 }], ["unknown field", { ...e, extra: 1 }], ["unknown data field", { ...e, data: { ...e.data, env: "x" } }],
    ["type", { ...e, type: "node.exploded" }], ["prototype type", { ...e, type: "constructor" }], ["no receiver", { ...e, to: undefined }],
    ["too long", { ...e, data: { ...e.data, body: "x".repeat(4001) } }], ["time", { ...e, at: "yesterday" }], ["not an object", null],
    ["session sets the state of a ticket", { ...sample.find(e => e.type === "workflow.state")!, source: "claude" }],
    ["script link", { ...e, type: "evidence.linked", data: { evidence_id: "x", name: "x", classification: "redacted", url: "javascript:alert(1)" } }],
  ];
  for (const [name, x] of bad) assert.ok(problem(x), name);
});
test("the same content gives the same text", () => assert.equal(canonical({ b: 1, a: [{ d: 2, c: undefined }] }), canonical({ a: [{ d: 2 }], b: 1 })));
test("secrets and addresses are taken out", () => {
  const fake = ["AKIA" + "ABCDEFGHIJKLMNOP", "ghp_" + "a".repeat(30), "eyJ" + "a".repeat(12) + "." + "b".repeat(12) + ".c", "hunter2", "someone@example.com", "s3cr3t"];
  const out = JSON.stringify(redact({ body: `${fake[0]} ${fake[1]} ${fake[2]} password=${fake[3]} ${fake[4]} mysql://root:${fake[5]}@db/x`, url: "https://x.example/a?X-Amz-Signature=abc" }));
  for (const f of [...fake, "X-Amz"]) assert.ok(!out.includes(f), f);
  assert.equal(redact("The two empty orders need a test of their own."), "The two empty orders need a test of their own.");
});
test("the first useful question: run 2, reviewer to builder, finding, repair in run 3", () => {
  const w = view(sample);
  assert.deepEqual(w.runs.map(r => [r.id, r.returned]), [["r1", true], ["r2", true], ["r3", false]]);
  const x = w.edges.find(e => e.from === "a1/r2/review-2" && e.to === "a1/r2/builder-2")!;
  assert.equal(x.kind, "rejection"); assert.equal(x.nextRun, "r3"); assert.match(x.messages[0]!.body, /two empty orders/);
  const f = w.findings.find(f => f.id === "finding-17")!;
  assert.equal(f.resolvedBy, "a1/r3/builder-3"); assert.equal(f.state, "confirmed");
  assert.equal(w.corrections, 2); assert.equal(w.attempts.length, 1); assert.equal(w.state, "Production PR"); assert.deepEqual(w.incomplete, []);
});
test("a repair is not confirmed before the reviewer accepts", () => {
  const w = view(sample.filter(e => e.seq < 28));
  assert.equal(w.findings.find(f => f.id === "finding-17")!.state, "fixed, not confirmed");
  assert.equal(view(sample.filter(e => e.seq < 25)).findings.find(f => f.id === "finding-17")!.state, "open");
});
test("arrival order, repeats and late events do not change the picture", () => {
  const plain = (w: any) => JSON.parse(JSON.stringify(w, (k, v) => (["cursor", "first", "received_at", "lastReceived"].includes(k) ? undefined : v)));
  const byKey = (w: any) => { w.nodes.sort((a: any, b: any) => (a.key < b.key ? -1 : 1)); w.edges.sort((a: any, b: any) => (a.key < b.key ? -1 : 1)); w.findings.sort((a: any, b: any) => (a.id < b.id ? -1 : 1)); return w; };
  const late = [...sample.filter(e => e.seq !== 12), sample[11]!];
  assert.deepEqual(byKey(plain(view([...sample, sample[3]!]))), byKey(plain(view(sample))));
  assert.deepEqual(byKey(plain(view(late))).nodes, byKey(plain(view(sample))).nodes);
  assert.deepEqual(view(late).runs.map(r => r.purpose), view(sample).runs.map(r => r.purpose));
});
test("a missing event is shown and never becomes a pass", () => {
  const w = view(sample.filter(e => e.seq !== 28));
  assert.deepEqual(w.attempts[0]!.missing, [28]); assert.equal(w.incomplete.length, 1);
  assert.equal(w.nodes.find(n => n.id === "review-3")!.status, "stopped");
});
test("parallel reviewers, a relayed message, nesting, dependencies and two attempts", () => {
  const w = view(parallel);
  assert.equal(w.attempts.length, 2);
  assert.deepEqual([w.attempts[0]!.owner, w.attempts[1]!.owner], ["Engineer One", "Engineer Two"]); assert.equal(w.owner, "Engineer Two");
  const deps = w.edges.filter(e => e.kind === "dependency" && e.from === "a1/r1/build-1").map(e => e.to).sort();
  assert.deepEqual(deps, ["a1/r1/live-1", "a1/r1/security-1"]);
  assert.equal(w.edges.flatMap(e => e.messages).find(m => m.relayedBy)!.relayedBy, "lead");
  assert.equal(w.nodes.find(n => n.id === "tool-1")!.parent, "live-1");
  assert.equal(w.edges.find(e => e.from.endsWith("review-1") && e.to.endsWith("build-1"))!.messages.length, 2);
  const diff = compare(w, "a1/r1", "a1/r2");
  assert.deepEqual(diff.find(d => d.name === "negative-shop"), { what: "Test", name: "negative-shop", before: "failed", after: "passed" });
  assert.equal(w.nodes.filter(n => n.placeholder).length, 0);
});
test("an old attempt cannot overtake a newer one", () => {
  const w = view([...parallel, { ...parallel[0]!, id: "late-1", source: "claude", seq: 99, type: "attempt.ended", attempt: "a1", data: {} }]);
  assert.equal(w.active, true); assert.equal(w.attempts.at(-1)!.ended, undefined);
});
test("work returned to an agent that begins only in the next run points at that agent, and invents no step", () => {
  let n = 0; const e = (type: string, run: string, node: string | undefined, data: object, to?: string) => ({ v: 1, id: `e${++n}`, workflow: "w", attempt: "a1", run, node, to, source: "claude", seq: n, cursor: n, at: "2026-12-28T10:00:00.000Z", received_at: "2026-12-28T10:00:00.000Z", type, data }) as any;
  const events = [e("run.started", "r1", undefined, { purpose: "implementation" }), e("node.started", "r1", "review-1", { role: "Reviewer/Tester" }), e("node.finished", "r1", "review-1", { verdict: "returned" }),
    e("run.started", "r2", undefined, { purpose: "correction", previous_run: "r1" }), e("correction.requested", "r1", "review-1", { next_run: "r2" }, "build-2"), e("node.started", "r2", "build-2", { role: "Builder", depends_on: ["review-1"] })];
  const w = project(events)!; assert.deepEqual(w.nodes.map(n => n.key), ["a1/r1/review-1", "a1/r2/build-2"]); assert.equal(w.edges.find(x => x.kind === "rejection")!.to, "a1/r2/build-2"); assert.deepEqual(w.incomplete, []);
  assert.equal(project(events.slice(0, 5))!.nodes.filter(n => n.placeholder).length, 1); // before it began, it is only a name
});
