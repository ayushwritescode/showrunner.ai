// The event format, version 1. Used by the session helper, the intake and the explorer.
// Only erasable TypeScript here, so that Node, Deno and the browser can all load it.

export const SOURCES = ["factory", "claude", "github"] as const;
export type Source = (typeof SOURCES)[number];

export const STATES = [
  "Queued", "Starting", "Building", "Testing", "Reviewing", "Waiting for staging",
  "Staging test", "Production PR", "Needs attention", "On hold", "Cancelled", "Released",
] as const;
export type State = (typeof STATES)[number];
export const ENDED_STATES: readonly State[] = ["Cancelled", "Released"];

export const VERDICTS = ["accepted", "returned", "passed", "failed", "blocked"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** What sort of work a ticket is. Each one is a queue of its own on the dashboard. */
export const KINDS = ["development", "incident", "bug", "security", "tests", "infrastructure"] as const;
export type Kind = (typeof KINDS)[number];

type Rule = (value: unknown) => string | null;
type Fields = Record<string, { rule: Rule; required?: true }>;
type Place = "attempt" | "run" | "node" | "to";
interface TypeRule { from: readonly Source[]; needs: readonly Place[]; data: Fields }

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const text = (max: number): Rule => v =>
  typeof v !== "string" ? "must be text" : v.length > max ? `is longer than ${max} characters` : null;
const id: Rule = v => (typeof v === "string" && ID.test(v) ? null : "is not a valid id");
const idOrNull: Rule = v => (v === null ? null : id(v));
const runId: Rule = v => (typeof v === "string" && /^r[1-9]\d{0,3}$/.test(v) ? null : "must look like r1");
const runIdOrNull: Rule = v => (v === null ? null : runId(v));
const oneOf = (list: readonly string[]): Rule => v =>
  typeof v === "string" && list.includes(v) ? null : `must be one of: ${list.join(", ")}`;
const count: Rule = v => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1e9 ? null : "must be a whole number");
const url: Rule = v => {
  if (typeof v !== "string" || v.length > 500) return "is not a valid link";
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? null : "must be an https link without a sign-in";
  } catch { return "is not a valid link"; }
};
const list = (rule: Rule, max: number): Rule => v => {
  if (!Array.isArray(v)) return "must be a list";
  if (v.length > max) return `has more than ${max} entries`;
  for (const x of v) { const e = rule(x); if (e) return `has an entry that ${e}`; }
  return null;
};
const shape = (fields: Fields): Rule => v => checkFields(v, fields);

function checkFields(value: unknown, fields: Fields): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "must be an object";
  const v = value as Record<string, unknown>;
  for (const k of Object.keys(v)) if (!Object.hasOwn(fields, k)) return `has an unknown field "${k.slice(0, 40)}"`;
  for (const [k, f] of Object.entries(fields)) {
    if (v[k] === undefined) { if (f.required) return `needs "${k}"`; continue; }
    const e = f.rule(v[k]);
    if (e) return `"${k}" ${e}`;
  }
  return null;
}

const must = (rule: Rule) => ({ rule, required: true as const });
const may = (rule: Rule) => ({ rule });
const tests = shape({ total: must(count), passed: must(count), failed: must(count), skipped: must(count) });
const checks = list(shape({ id: must(id), result: must(oneOf(["passed", "failed", "skipped"])) }), 100);
const classification = oneOf(["redacted", "public"]);

const CLAUDE = ["claude"] as const;
const TRUSTED = ["factory", "github"] as const;
const RUNNER = ["claude", "github"] as const;

export const TYPES: Record<string, TypeRule> = {
  "workflow.queued": { from: ["factory"], needs: [], data: {
    ticket: must(id), title: must(text(200)), project: must(id), cycle: may(count),
    previous_workflow: may(id), ticket_url: may(url), priority: may(text(20)), scope: may(id), kind: may(oneOf(KINDS)) } },
  "workflow.state": { from: TRUSTED, needs: [], data: { state: must(oneOf(STATES)), reason: may(text(300)) } },
  "owner.assigned": { from: ["factory"], needs: [], data: { owner: must(id), name: must(text(80)), reason: may(text(300)) } },
  "attempt.started": { from: ["factory", "claude"], needs: ["attempt"], data: {
    ticket: may(id), title: may(text(200)), fde: may(text(80)), vm: may(id), session: may(id), session_url: may(url), scope: may(id) } },
  "environment.ready": { from: CLAUDE, needs: ["attempt"], data: { profile: must(id), vm: may(id) } },
  "run.started": { from: RUNNER, needs: ["attempt", "run"], data: {
    purpose: must(oneOf(["implementation", "correction", "staging", "recovery"])),
    previous_run: may(runIdOrNull), cause: may(idOrNull), base: may(id), head: may(id) } },
  "run.finished": { from: RUNNER, needs: ["attempt", "run"], data: { outcome: must(text(80)) } },
  "node.started": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    role: must(text(60)), kind: may(oneOf(["agent", "tool", "operation", "ci", "decision"])), logical: may(id),
    parent: may(id), depends_on: may(list(id, 20)), model: may(text(60)), effort: may(text(20)), input: may(text(2000)),
    branch: may(text(200)), revision: may(id) } },
  "node.finished": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    verdict: may(oneOf(VERDICTS)), output: may(text(2000)), revision: may(id), diff_url: may(url),
    tests: may(tests), checks: may(checks) } },
  "node.failed": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    error: must(text(2000)), assertion: may(text(500)), revision: may(id), tests: may(tests), checks: may(checks) } },
  "message.sent": { from: CLAUDE, needs: ["attempt", "run", "node", "to"], data: {
    message_id: must(id), body: must(text(4000)), classification: must(classification),
    finding_id: may(id), reply_to: may(id), relayed_by: may(id) } },
  "message.received": { from: CLAUDE, needs: ["attempt", "run", "node"], data: { message_id: must(id) } },
  "finding.raised": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    finding_id: must(id), summary: must(text(1000)), severity: may(oneOf(["low", "medium", "high"])),
    criterion: may(text(300)), place: may(text(300)) } },
  "finding.resolved": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    finding_id: must(id), summary: must(text(1000)), revision: may(id) } },
  "correction.requested": { from: RUNNER, needs: ["attempt", "run", "node", "to"], data: {
    finding_id: may(id), next_run: must(runId) } },
  /** One point of the ticket, what was done to try it and what was seen. A verdict stands on these. */
  "check.seen": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    criterion: must(text(300)), tried: must(text(600)), saw: must(text(1200)), result: must(oneOf(["met", "unmet", "open"])), revision: may(id) } },
  "evidence.linked": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    evidence_id: must(id), name: must(text(120)), url: may(url), digest: may(id), revision: may(id),
    classification: must(classification), expires: may(text(30)) } },
  "deployment.ready": { from: RUNNER, needs: ["attempt", "run"], data: {
    revision: must(id), environment: may(oneOf(["staging"])), url: may(url) } },
  "staging.verified": { from: RUNNER, needs: ["attempt", "run"], data: { revision: must(id), vm: may(id) } },
  "production_pr.opened": { from: RUNNER, needs: ["attempt", "run"], data: {
    approval: must(oneOf(["pending", "approved"])), url: may(url), revision: may(id) } },
  "attempt.ended": { from: ["factory", "claude"], needs: ["attempt"], data: { reason: may(text(300)) } },
  "heartbeat": { from: CLAUDE, needs: ["attempt"], data: { activity: may(text(120)) } },
  "telemetry.gap": { from: CLAUDE, needs: ["attempt"], data: { lost: must(count), reason: must(text(200)) } },
};

export interface FactoryEvent {
  v: 1; id: string; workflow: string; attempt?: string; run?: string;
  source: Source; seq: number; at: string; type: string; node?: string; to?: string;
  data: Record<string, any>;
}
/** An event as the store returns it. */
export interface StoredEvent extends FactoryEvent { cursor: number; received_at: string }

export const MAX_EVENT_BYTES = 16_384;
const WHEN = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/;
const ENVELOPE: Fields = {
  v: must(v => (v === 1 ? null : "is not a known version")),
  id: must(id), workflow: must(id),
  attempt: may(v => (typeof v === "string" && /^a[1-9]\d{0,3}$/.test(v) ? null : "must look like a1")),
  run: may(runId), source: must(oneOf(SOURCES)), seq: must(v => (Number.isSafeInteger(v) && (v as number) > 0 ? null : "must be a positive whole number")),
  at: must(v => (typeof v === "string" && WHEN.test(v) && !Number.isNaN(Date.parse(v)) ? null : "must be a UTC time")),
  type: must(v => (typeof v === "string" && Object.hasOwn(TYPES, v) ? null : "is not a known type")),
  node: may(id), to: may(id), data: must(v => (typeof v === "object" && v !== null ? null : "must be an object")),
};

/** Returns the reason why this is not a valid event, or null. */
export function problem(value: unknown): string | null {
  const e = checkFields(value, ENVELOPE);
  if (e) return `The event ${e}`;
  const ev = value as FactoryEvent;
  if (new TextEncoder().encode(JSON.stringify(ev)).length > MAX_EVENT_BYTES) return "The event is too large";
  const rule = TYPES[ev.type]!;
  if (!rule.from.includes(ev.source)) return `${ev.source} may not report ${ev.type}`;
  for (const p of rule.needs) if (ev[p] === undefined) return `${ev.type} needs "${p}"`;
  const d = checkFields(ev.data, rule.data);
  return d ? `The data of ${ev.type} ${d}` : null;
}

/** The same content always gives the same text, whatever the order of the fields. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
