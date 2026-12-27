// Made-up workflow for tests: parallel reviewers, a relayed message, a tool inside a role, a hand-over to a second engineer.
import type { FactoryEvent } from "../events.ts";
const seq = { factory: 1_000, github: 1_000, a1: 0, a2: 0 };
let n = 0;
type Rest = Partial<FactoryEvent>;
const ev = (source: "factory" | "claude" | "github", type: string, data: Record<string, any>, rest: Rest = {}): FactoryEvent => {
  n++;
  const s = source === "claude" ? ++seq[rest.attempt as "a1" | "a2"] : ++seq[source];
  return { v: 1, id: `par-${String(n).padStart(3, "0")}`, workflow: "wf-T-7-01", source, seq: s, at: new Date(Date.UTC(2026, 11, 25, 10, 0, n * 20)).toISOString(), type, data, ...rest };
};
const c = (run: string | undefined, type: string, data: Record<string, any>, node?: string, to?: string, attempt = "a1") =>
  ev("claude", type, data, { attempt, ...(run && { run }), ...(node && { node }), ...(to && { to }) });

export const parallel: FactoryEvent[] = [
  ev("factory", "workflow.queued", { ticket: "T-7", title: "A change of the shop keeps the delivery address <b>bold</b>", project: "trips", cycle: 1, ticket_url: "https://app.clickup.com/t/example" }),
  ev("factory", "owner.assigned", { owner: "user-1", name: "Engineer One", reason: "Lowest load" }),
  c(undefined, "attempt.started", { fde: "Engineer One", vm: "vm-aa", ticket: "T-7", session_url: "https://claude.ai/code/session_example" }),
  c(undefined, "environment.ready", { profile: "trips", vm: "vm-aa" }),
  c("r1", "run.started", { purpose: "implementation", previous_run: null, base: "base-1" }),
  c("r1", "node.started", { role: "Lead", kind: "agent" }, "lead"),
  c("r1", "node.started", { role: "Builder", depends_on: ["lead"], input: "Keep the delivery address when the shop changes.", model: "claude-sonnet-5-6" }, "build-1"),
  c("r1", "node.finished", { output: "Delivery address kept in the session.", revision: "sha-1", verdict: "passed" }, "build-1"),
  c("r1", "node.started", { role: "Security", depends_on: ["build-1"], revision: "sha-1" }, "security-1"),
  c("r1", "node.started", { role: "Live tester", depends_on: ["build-1"], revision: "sha-1" }, "live-1"),
  c("r1", "node.started", { role: "Browser", kind: "tool", parent: "live-1" }, "tool-1"),
  c("r1", "node.failed", { error: "The other shop's page was shown.", assertion: "expected 403, received 200", revision: "sha-1", tests: { total: 12, passed: 11, failed: 1, skipped: 0 },
    checks: [{ id: "happy-path", result: "passed" }, { id: "negative-shop", result: "failed" }] }, "tool-1"),
  c("r1", "node.finished", { verdict: "failed", output: "11 of 12 checks passed." }, "live-1"),
  c("r1", "node.finished", { verdict: "accepted" }, "security-1"),
  c("r1", "node.started", { role: "Reviewer", depends_on: ["security-1", "live-1"], revision: "sha-1" }, "review-1"),
  c("r1", "message.sent", { message_id: "m-1", body: "The check for another shop fails. Please look at it.", classification: "redacted", relayed_by: "lead" }, "live-1", "review-1"),
  c("r1", "message.received", { message_id: "m-1" }, "review-1"),
  c("r1", "finding.raised", { finding_id: "f-1", summary: "A stranger can open the page of another shop.", severity: "high", place: "ShopChange.cs:41" }, "review-1"),
  c("r1", "message.sent", { message_id: "m-2", body: "Return 403 for another shop.", finding_id: "f-1", classification: "redacted", reply_to: "m-1" }, "review-1", "build-1"),
  c("r1", "message.sent", { message_id: "m-3", body: "Also cover it with a check.", finding_id: "f-1", classification: "redacted" }, "review-1", "build-1"),
  c("r1", "correction.requested", { finding_id: "f-1", next_run: "r2" }, "review-1", "build-1"),
  c("r1", "check.seen", { criterion: "Another shop is refused", tried: "GET /shops/2 signed in for shop 1", saw: "200 with the page of shop 2", result: "unmet", revision: "sha-1" }, "review-1"),
  c("r1", "node.finished", { verdict: "returned" }, "review-1"),
  c("r1", "node.finished", {}, "lead"),
  c("r1", "run.finished", { outcome: "correction" }),
  c("r2", "run.started", { purpose: "correction", previous_run: "r1", base: "sha-1" }),
  c("r2", "node.started", { role: "Builder" }, "build-2"),
  c("r2", "finding.resolved", { finding_id: "f-1", summary: "Answers 403 for another shop.", revision: "sha-2" }, "build-2"),
  c("r2", "node.finished", { revision: "sha-2", verdict: "passed" }, "build-2"),
  c("r2", "node.started", { role: "Live tester", depends_on: ["build-2"] }, "live-2"),
  c("r2", "evidence.linked", { evidence_id: "e-1", name: "Browser recording", url: "https://github.com/example/run/1", classification: "redacted", revision: "sha-2" }, "live-2"),
  c("r2", "node.finished", { verdict: "passed", tests: { total: 13, passed: 13, failed: 0, skipped: 0 }, checks: [{ id: "happy-path", result: "passed" }, { id: "negative-shop", result: "passed" }] }, "live-2"),
  c(undefined, "attempt.ended", { reason: "Handed over" }),
  ev("factory", "owner.assigned", { owner: "user-2", name: "Engineer Two", reason: "Reassigned in ClickUp" }),
  c(undefined, "attempt.started", { fde: "Engineer Two", vm: "vm-bb", ticket: "T-7" }, undefined, undefined, "a2"),
  c("r1", "run.started", { purpose: "recovery", previous_run: null, base: "sha-2" }, undefined, undefined, "a2"),
  c("r1", "node.started", { role: "Reviewer", revision: "sha-2" }, "review-1", undefined, "a2"),
];
