// Made-up tickets that look like a working day: for the demo (npm run demo) and the pictures in the README.
import type { FactoryEvent } from "../../contracts/events.ts";
const all: FactoryEvent[] = []; let n = 0;
/** One ticket. Its events are minutes apart and end `ago` minutes before now. */
function ticket(ref: string, title: string, project: string, kind: string, ago: number, tell: (f: (type: string, data?: Record<string, any>) => void, c: (run: string, type: string, data?: Record<string, any>, node?: string, to?: string) => void) => void) {
  const own: FactoryEvent[] = [], seq = { factory: 0, claude: 0 }, workflow = `wf-${ref}-01`;
  const add = (source: "factory" | "claude", type: string, data: Record<string, any>, rest = {}) => { own.push({ v: 1, id: `demo-${++n}`, workflow, source, seq: ++seq[source], at: "", type, data, ...rest }); };
  add("factory", "workflow.queued", { ticket: ref, title, project, kind, cycle: 1 });
  tell((type, data = {}) => add("factory", type, data), (run, type, data = {}, node, to) => add("claude", type, data, { attempt: "a1", ...(run && { run }), ...(node && { node }), ...(to && { to }) }));
  own.forEach((e, i) => { e.at = new Date(Date.now() - (ago + (own.length - 1 - i) * 2) * 60_000).toISOString(); }); all.push(...own);
}
const OWNER = { ann: { owner: "user-1", name: "Engineer One" }, ben: { owner: "user-2", name: "Engineer Two" } };

ticket("SHOP-12", "A customer can open the order of another customer", "shop", "security", 9, (f, c) => {
  f("owner.assigned", OWNER.ann); c("", "attempt.started", { fde: "Engineer One", ticket: "SHOP-12", vm: "vm-1" });
  c("r1", "run.started", { purpose: "implementation", previous_run: null });
  c("r1", "node.started", { role: "Builder", input: "An order is shown only to the customer it belongs to." }, "b1"); c("r1", "node.finished", { verdict: "passed", tests: { total: 42, passed: 42, failed: 0, skipped: 0 }, output: "- The order is looked up together with its customer\n- Three new tests", revision: "a1b2c3d" }, "b1");
  c("r1", "node.started", { role: "Reviewer/Tester", depends_on: ["b1"], revision: "a1b2c3d" }, "t1"); c("r1", "node.started", { role: "Security", depends_on: ["b1"], revision: "a1b2c3d" }, "s1");
  c("r1", "check.seen", { criterion: "A customer opens their own order", tried: "GET /orders/2 as Bob", saw: "200 with order 2", result: "met", revision: "a1b2c3d" }, "t1");
  c("r1", "check.seen", { criterion: "Nobody opens the order of somebody else", tried: "GET /orders/1 as Bob", saw: "404, the same as for a number that does not exist", result: "met", revision: "a1b2c3d" }, "t1");
  c("r1", "node.finished", { verdict: "accepted", output: "- Both points were seen working on the running app" }, "t1");
  c("r1", "check.seen", { criterion: "The invoice of an order is protected too", tried: "The route /orders/{id}/invoice", saw: "It still looks the order up by its number alone", result: "unmet", revision: "a1b2c3d" }, "s1");
  c("r1", "finding.raised", { finding_id: "f1", summary: "The invoice of somebody else's order can still be downloaded.", severity: "high", place: "invoice.ts:31" }, "s1");
  c("r1", "message.sent", { message_id: "m1", body: "The invoice of somebody else's order can still be downloaded.", finding_id: "f1", classification: "redacted" }, "s1", "b1");
  c("r1", "correction.requested", { finding_id: "f1", next_run: "r2" }, "s1", "b1"); c("r1", "node.finished", { verdict: "returned", output: "- The invoice route has the same gap" }, "s1"); c("r1", "run.finished", { outcome: "correction" });
  c("r2", "run.started", { purpose: "correction", previous_run: "r1" }); c("r2", "node.started", { role: "Builder" }, "b2"); c("r2", "finding.resolved", { finding_id: "f1", summary: "The invoice asks for the customer too, with a test", revision: "d4e5f6a" }, "b2"); c("r2", "node.finished", { verdict: "passed", tests: { total: 43, passed: 43, failed: 0, skipped: 0 }, revision: "d4e5f6a" }, "b2");
  c("r2", "node.started", { role: "Reviewer/Tester", depends_on: ["b2"], revision: "d4e5f6a" }, "t2"); c("r2", "node.started", { role: "Security", depends_on: ["b2"], revision: "d4e5f6a" }, "s2");
  c("r2", "check.seen", { criterion: "The invoice of somebody else is refused", tried: "GET /orders/1/invoice as Bob", saw: "404", result: "met", revision: "d4e5f6a" }, "t2"); c("r2", "node.finished", { verdict: "accepted" }, "t2");
  c("r2", "check.seen", { criterion: "Every route of an order asks for its customer", tried: "All four routes below /orders", saw: "Each one looks the order up together with the customer", result: "met", revision: "d4e5f6a" }, "s2"); c("r2", "node.finished", { verdict: "accepted" }, "s2");
  c("r2", "run.finished", { outcome: "accepted" }); c("r3", "run.started", { purpose: "staging", previous_run: "r2" }); c("r3", "deployment.ready", { revision: "e7f8a9b", environment: "staging" });
  c("r3", "node.started", { role: "Reviewer/Tester", revision: "e7f8a9b" }, "t3"); c("r3", "check.seen", { criterion: "Nobody opens the order or the invoice of somebody else on staging", tried: "GET /orders/1 and /orders/1/invoice on staging, signed in as another customer", saw: "404 both times", result: "met", revision: "e7f8a9b" }, "t3");
  c("r3", "check.seen", { criterion: "A customer still opens their own order on staging", tried: "GET /orders/2 on staging", saw: "200 with order 2", result: "met", revision: "e7f8a9b" }, "t3"); c("r3", "node.finished", { verdict: "passed", revision: "e7f8a9b" }, "t3"); c("r3", "staging.verified", { revision: "e7f8a9b", vm: "vm-1" }, "t3"); c("r3", "production_pr.opened", { approval: "pending", revision: "d4e5f6a" });
});
ticket("SHOP-18", "Show the delivery date on the order page", "shop", "development", 1, (f, c) => {
  f("owner.assigned", OWNER.ben); c("", "attempt.started", { fde: "Engineer Two", ticket: "SHOP-18", vm: "vm-2" }); c("r1", "run.started", { purpose: "implementation", previous_run: null });
  c("r1", "node.started", { role: "Planner" }, "p1"); c("r1", "node.finished", { output: "- Four points, one of them for an order without a date" }, "p1");
  c("r1", "node.started", { role: "Builder", depends_on: ["p1"] }, "b1"); c("r1", "node.finished", { verdict: "passed", revision: "b2c3d4e" }, "b1"); c("r1", "node.started", { role: "Reviewer/Tester", depends_on: ["b1"], revision: "b2c3d4e" }, "t1");
  c("r1", "check.seen", { criterion: "The order page shows the delivery date", tried: "Opened order 2 in the browser", saw: "\"Arrives on 4 January\"", result: "met", revision: "b2c3d4e" }, "t1");
});
ticket("TRIP-7", "The route is drawn twice after a reload", "trips", "bug", 2, (f, c) => {
  f("owner.assigned", OWNER.ann); c("", "attempt.started", { fde: "Engineer One", ticket: "TRIP-7", vm: "vm-3" }); c("r1", "run.started", { purpose: "implementation", previous_run: null }); c("r1", "node.started", { role: "Builder" }, "b1");
});
ticket("TRIP-9", "Decide how long a trip can still be cancelled", "trips", "development", 40, f => { f("owner.assigned", OWNER.ben); f("workflow.state", { state: "Needs attention", reason: "The ticket names 24 hours, the terms on the website name 48. Which one holds?" }); });
ticket("SHOP-21", "Tests for the discount rules", "shop", "tests", 12, () => {});
ticket("SHOP-22", "The search finds nothing when a word has an accent", "shop", "bug", 6, () => {});
ticket("SHOP-9", "Download an invoice as PDF", "shop", "development", 1500, f => { f("owner.assigned", OWNER.ann); f("workflow.state", { state: "Released" }); });
export const demo = all;
