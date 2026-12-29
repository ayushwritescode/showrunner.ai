// Made by "npm run pack" from telemetry/ingest/supabase.ts. Change that file, not this one.

// contracts/events.ts
var SOURCES = ["factory", "claude", "github"];
var STATES = [
  "Queued",
  "Starting",
  "Building",
  "Testing",
  "Reviewing",
  "Waiting for staging",
  "Staging test",
  "Production PR",
  "Needs attention",
  "On hold",
  "Cancelled",
  "Released"
];
var VERDICTS = ["accepted", "returned", "passed", "failed", "blocked"];
var KINDS = ["development", "incident", "bug", "security", "tests", "infrastructure"];
var ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
var text = (max) => (v) => typeof v !== "string" ? "must be text" : v.length > max ? `is longer than ${max} characters` : null;
var id = (v) => typeof v === "string" && ID.test(v) ? null : "is not a valid id";
var idOrNull = (v) => v === null ? null : id(v);
var runId = (v) => typeof v === "string" && /^r[1-9]\d{0,3}$/.test(v) ? null : "must look like r1";
var runIdOrNull = (v) => v === null ? null : runId(v);
var oneOf = (list2) => (v) => typeof v === "string" && list2.includes(v) ? null : `must be one of: ${list2.join(", ")}`;
var count = (v) => Number.isInteger(v) && v >= 0 && v <= 1e9 ? null : "must be a whole number";
var url = (v) => {
  if (typeof v !== "string" || v.length > 500) return "is not a valid link";
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? null : "must be an https link without a sign-in";
  } catch {
    return "is not a valid link";
  }
};
var list = (rule, max) => (v) => {
  if (!Array.isArray(v)) return "must be a list";
  if (v.length > max) return `has more than ${max} entries`;
  for (const x of v) {
    const e = rule(x);
    if (e) return `has an entry that ${e}`;
  }
  return null;
};
var shape = (fields) => (v) => checkFields(v, fields);
function checkFields(value, fields) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "must be an object";
  const v = value;
  for (const k of Object.keys(v)) if (!Object.hasOwn(fields, k)) return `has an unknown field "${k.slice(0, 40)}"`;
  for (const [k, f] of Object.entries(fields)) {
    if (v[k] === void 0) {
      if (f.required) return `needs "${k}"`;
      continue;
    }
    const e = f.rule(v[k]);
    if (e) return `"${k}" ${e}`;
  }
  return null;
}
var must = (rule) => ({ rule, required: true });
var may = (rule) => ({ rule });
var tests = shape({ total: must(count), passed: must(count), failed: must(count), skipped: must(count) });
var checks = list(shape({ id: must(id), result: must(oneOf(["passed", "failed", "skipped"])) }), 100);
var classification = oneOf(["redacted", "public"]);
var CLAUDE = ["claude"];
var TRUSTED = ["factory", "github"];
var RUNNER = ["claude", "github"];
var TYPES = {
  "workflow.queued": { from: ["factory"], needs: [], data: {
    ticket: must(id),
    title: must(text(200)),
    project: must(id),
    cycle: may(count),
    previous_workflow: may(id),
    ticket_url: may(url),
    priority: may(text(20)),
    scope: may(id),
    kind: may(oneOf(KINDS))
  } },
  "workflow.state": { from: TRUSTED, needs: [], data: { state: must(oneOf(STATES)), reason: may(text(300)) } },
  "owner.assigned": { from: ["factory"], needs: [], data: { owner: must(id), name: must(text(80)), reason: may(text(300)) } },
  "attempt.started": { from: ["factory", "claude"], needs: ["attempt"], data: {
    ticket: may(id),
    title: may(text(200)),
    fde: may(text(80)),
    vm: may(id),
    session: may(id),
    session_url: may(url),
    scope: may(id)
  } },
  "environment.ready": { from: CLAUDE, needs: ["attempt"], data: { profile: must(id), vm: may(id) } },
  "run.started": { from: RUNNER, needs: ["attempt", "run"], data: {
    purpose: must(oneOf(["implementation", "correction", "staging", "recovery"])),
    previous_run: may(runIdOrNull),
    cause: may(idOrNull),
    base: may(id),
    head: may(id)
  } },
  "run.finished": { from: RUNNER, needs: ["attempt", "run"], data: { outcome: must(text(80)) } },
  "node.started": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    role: must(text(60)),
    kind: may(oneOf(["agent", "tool", "operation", "ci", "decision"])),
    logical: may(id),
    parent: may(id),
    depends_on: may(list(id, 20)),
    model: may(text(60)),
    effort: may(text(20)),
    input: may(text(2e3)),
    branch: may(text(200)),
    revision: may(id)
  } },
  "node.finished": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    verdict: may(oneOf(VERDICTS)),
    output: may(text(2e3)),
    revision: may(id),
    diff_url: may(url),
    tests: may(tests),
    checks: may(checks)
  } },
  "node.failed": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    error: must(text(2e3)),
    assertion: may(text(500)),
    revision: may(id),
    tests: may(tests),
    checks: may(checks)
  } },
  "message.sent": { from: CLAUDE, needs: ["attempt", "run", "node", "to"], data: {
    message_id: must(id),
    body: must(text(4e3)),
    classification: must(classification),
    finding_id: may(id),
    reply_to: may(id),
    relayed_by: may(id)
  } },
  "message.received": { from: CLAUDE, needs: ["attempt", "run", "node"], data: { message_id: must(id) } },
  "finding.raised": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    finding_id: must(id),
    summary: must(text(1e3)),
    severity: may(oneOf(["low", "medium", "high"])),
    criterion: may(text(300)),
    place: may(text(300))
  } },
  "finding.resolved": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    finding_id: must(id),
    summary: must(text(1e3)),
    revision: may(id)
  } },
  "correction.requested": { from: RUNNER, needs: ["attempt", "run", "node", "to"], data: {
    finding_id: may(id),
    next_run: must(runId)
  } },
  /** One point of the ticket, what was done to try it and what was seen. A verdict stands on these. */
  "check.seen": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    criterion: must(text(300)),
    tried: must(text(600)),
    saw: must(text(1200)),
    result: must(oneOf(["met", "unmet", "open"])),
    revision: may(id)
  } },
  "evidence.linked": { from: RUNNER, needs: ["attempt", "run", "node"], data: {
    evidence_id: must(id),
    name: must(text(120)),
    url: may(url),
    digest: may(id),
    revision: may(id),
    classification: must(classification),
    expires: may(text(30))
  } },
  "deployment.ready": { from: RUNNER, needs: ["attempt", "run"], data: {
    revision: must(id),
    environment: may(oneOf(["staging"])),
    url: may(url)
  } },
  "staging.verified": { from: RUNNER, needs: ["attempt", "run"], data: { revision: must(id), vm: may(id) } },
  "production_pr.opened": { from: RUNNER, needs: ["attempt", "run"], data: {
    approval: must(oneOf(["pending", "approved"])),
    url: may(url),
    revision: may(id)
  } },
  "attempt.ended": { from: ["factory", "claude"], needs: ["attempt"], data: { reason: may(text(300)) } },
  "heartbeat": { from: CLAUDE, needs: ["attempt"], data: { activity: may(text(120)) } },
  "telemetry.gap": { from: CLAUDE, needs: ["attempt"], data: { lost: must(count), reason: must(text(200)) } }
};
var MAX_EVENT_BYTES = 16384;
var WHEN = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/;
var ENVELOPE = {
  v: must((v) => v === 1 ? null : "is not a known version"),
  id: must(id),
  workflow: must(id),
  attempt: may((v) => typeof v === "string" && /^a[1-9]\d{0,3}$/.test(v) ? null : "must look like a1"),
  run: may(runId),
  source: must(oneOf(SOURCES)),
  seq: must((v) => Number.isSafeInteger(v) && v > 0 ? null : "must be a positive whole number"),
  at: must((v) => typeof v === "string" && WHEN.test(v) && !Number.isNaN(Date.parse(v)) ? null : "must be a UTC time"),
  type: must((v) => typeof v === "string" && Object.hasOwn(TYPES, v) ? null : "is not a known type"),
  node: may(id),
  to: may(id),
  data: must((v) => typeof v === "object" && v !== null ? null : "must be an object")
};
function problem(value) {
  const e = checkFields(value, ENVELOPE);
  if (e) return `The event ${e}`;
  const ev = value;
  if (new TextEncoder().encode(JSON.stringify(ev)).length > MAX_EVENT_BYTES) return "The event is too large";
  const rule = TYPES[ev.type];
  if (!rule.from.includes(ev.source)) return `${ev.source} may not report ${ev.type}`;
  for (const p of rule.needs) if (ev[p] === void 0) return `${ev.type} needs "${p}"`;
  const d = checkFields(ev.data, rule.data);
  return d ? `The data of ${ev.type} ${d}` : null;
}
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value).filter(([, v]) => v !== void 0).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}

// contracts/redact.ts
var RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[key removed]"],
  [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/g, "[key removed]"],
  [/\b(gh[pousr]_|github_pat_|sk_live_|rk_live_|sk_test_|sk-ant-|sk-|xox[abprs]-|glpat-|showrun_|pk_\d+_)[A-Za-z0-9_-]{12,}/g, "[key removed]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]*)?/g, "[token removed]"],
  [/\b(bearer|basic)\s+[A-Za-z0-9+/=._~-]{8,}/gi, "$1 [token removed]"],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s@]+@/gi, "$1[sign-in removed]@"],
  [/((?:pass(?:word|wd)?|pwd|secret|token|api[-_ ]?key|access[-_ ]?key|client[-_ ]?secret|authorization|cookie|signingkey)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi, "$1[removed]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, "[address removed]"]
];
function redactText(s) {
  let out = s;
  for (const [find, put] of RULES) out = out.replace(find, put);
  return out;
}
function redact(value) {
  if (typeof value === "string") {
    if (/^https:\/\//.test(value) && !/\s/.test(value)) {
      try {
        const u = new URL(value);
        u.search = "";
        u.hash = "";
        return redactText(u.toString());
      } catch {
      }
    }
    return redactText(value);
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)]));
  return value;
}

// telemetry/ingest/handler.ts
var MAX_BODY = 262144;
var MAX_EVENTS = 100;
var reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
var sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
async function readBody(req) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY || !req.body) return null;
  const parts = [];
  let size = 0;
  for (const r = req.body.getReader(); ; ) {
    const { done, value } = await r.read();
    if (done) break;
    if ((size += value.length) > MAX_BODY) {
      await r.cancel();
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return new TextDecoder().decode(all);
}
async function ready(event) {
  const e = { ...event, data: redact(event.data) };
  return problem(e) ? null : { event: e, hash: await sha256(canonical(e)) };
}
async function handle(req, save) {
  if (req.method !== "POST") return reply(405, { error: "Only POST" });
  const key = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!key) return reply(401, { error: "A key is needed" });
  const body = await readBody(req);
  if (body === null) return reply(413, { error: "Empty or too large" });
  let list2;
  try {
    list2 = JSON.parse(body);
  } catch {
    return reply(400, { error: "Not valid JSON" });
  }
  if (!Array.isArray(list2) || !list2.length || list2.length > MAX_EVENTS) return reply(400, { error: `Send a list of 1 to ${MAX_EVENTS} events` });
  const answers = [], good = [];
  for (const raw of list2) {
    const why = problem(raw);
    if (why) {
      const id2 = raw?.id;
      answers.push({ id: typeof id2 === "string" ? redact(id2.slice(0, 80)) : "", status: "invalid", reason: why });
      continue;
    }
    const one = await ready(raw);
    if (!one) {
      answers.push({ id: raw.id, status: "invalid", reason: "It held a secret where an id belongs" });
      continue;
    }
    good.push(one);
  }
  if (good.length) {
    let out;
    try {
      out = await save(await sha256(key), good);
    } catch {
      return reply(503, { error: "Not stored, send it again" });
    }
    if (out.error) return reply(401, { error: "The key is not valid" });
    answers.push(...out.events);
  }
  return reply(200, { events: answers });
}

// telemetry/ingest/rpc.ts
function access(env) {
  const url2 = env("SUPABASE_URL"), keys = env("SUPABASE_SECRET_KEYS");
  const secret = keys ? JSON.parse(keys).default : void 0, old = env("SUPABASE_SERVICE_ROLE_KEY"), key = secret ?? old;
  if (!key) throw new Error("Supabase gave this function no key for the database");
  return { url: url2, key, secret };
}
function rpc(env) {
  const { url: url2, key, secret } = access(env);
  return async (name, body) => {
    const r = await fetch(`${url2}/rest/v1/rpc/${name}`, { method: "POST", signal: AbortSignal.timeout(1e4), headers: { "content-type": "application/json", apikey: key, ...!secret && { authorization: `Bearer ${key}` } }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`The store answered ${r.status}`);
    const s = await r.text();
    return s ? JSON.parse(s) : null;
  };
}

// telemetry/ingest/supabase.ts
var call = rpc((n) => Deno.env.get(n));
Deno.serve((r) => handle(r, (p_key_hash, p_events) => call("ingest_events", { p_key_hash, p_events })));
