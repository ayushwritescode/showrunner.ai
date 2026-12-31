// Made by "npm run pack" from automation/server/supabase.ts. Change that file, not this one.

// telemetry/ingest/rpc.ts
function access(env2) {
  const url2 = env2("SUPABASE_URL"), keys = env2("SUPABASE_SECRET_KEYS");
  const secret2 = keys ? JSON.parse(keys).default : void 0, old = env2("SUPABASE_SERVICE_ROLE_KEY"), key = secret2 ?? old;
  if (!key) throw new Error("Supabase gave this function no key for the database");
  return { url: url2, key, secret: secret2 };
}
var person = (env2) => async (token) => {
  const { url: url2, key } = access(env2), r = await fetch(`${url2}/auth/v1/user`, { signal: AbortSignal.timeout(1e4), headers: { apikey: key, authorization: `Bearer ${token}` } });
  if (!r.ok) {
    await r.body?.cancel();
    if (r.status >= 500) throw new Error("The sign-in cannot be checked now");
    return null;
  }
  const u = await r.json();
  return typeof u?.id === "string" && !u.is_anonymous ? u.id : null;
};
function rpc(env2) {
  const { url: url2, key, secret: secret2 } = access(env2);
  return async (name, body) => {
    const r = await fetch(`${url2}/rest/v1/rpc/${name}`, { method: "POST", signal: AbortSignal.timeout(1e4), headers: { "content-type": "application/json", apikey: key, ...!secret2 && { authorization: `Bearer ${key}` } }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`The store answered ${r.status}`);
    const s = await r.text();
    return s ? JSON.parse(s) : null;
  };
}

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
function redactLong(s, n) {
  const most = Math.max(n * 4, 1e3);
  if (s.length <= most) return redactText(s);
  let end = most;
  while (end && !/\s/.test(s[end])) end--;
  return end ? redactText(s.slice(0, end)) : "[left out: too long]";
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

// automation/lessons.ts
var GIVEN = 16;
var FRESH = 6;
var EACH = 3;
var KEPT = 200;
var DAYS = 90;
var LOOSE = /\b(skip|ignore|bypass|waive|disable|not (?:be )?(?:necessary|needed|required|checked|rejected)|no need|need(?:s)? not|(?:do not|don't|never) (?:check|reject|ask|verify|test|block|review)|without (?:evidence|proof|checking|a check|review)|accept (?:it )?(?:anyway|even|when|if|without)|approve[ds]?|allowed to|may (?:merge|deploy|push)|good enough)\b/i;
var plain = (v, n) => redactLong(String(v ?? ""), n).replace(/\s+/g, " ").trim().slice(0, n);
var current = (l, now) => !l.off && Date.parse(now) - Date.parse(l.at) < DAYS * 864e5;
function unfit(said, reason) {
  const text3 = plain(said, 320), loose = LOOSE.exec(text3)?.[0];
  return text3.length < 15 ? "it is too short to help anybody" : plain(reason, 200).length < 10 ? "its finding says too little" : loose ? `"${loose}" sounds like leave to look less closely. Say what to do instead` : null;
}
function given(list2, now) {
  const all = list2.filter((l) => current(l, now)), proven = all.filter((l) => l.helped + l.times > 1).sort((a, b) => b.helped + b.times - a.helped - a.times || Date.parse(b.at) - Date.parse(a.at)), fresh2 = all.filter((l) => l.helped + l.times <= 1).sort((a, b) => a.id < b.id ? -1 : 1);
  const turn = fresh2.length ? Math.floor(Date.parse(now) / 36e5) * FRESH % fresh2.length : 0, next = [...fresh2.slice(turn), ...fresh2.slice(0, turn)].slice(0, Math.max(FRESH, GIVEN - proven.length)), best = proven.slice(0, GIVEN - next.length), out = [];
  while (best.length || next.length) out.push(...best.splice(0, 2), ...next.splice(0, 1));
  return out;
}
function learn(list2, said, run, ref, now) {
  const s = said, next = list2.map((l) => ({ ...l }));
  let changed = false;
  for (const k of (Array.isArray(s?.known) ? s.known : []).slice(0, GIVEN)) {
    const l = next.find((l2) => l2.id === k?.id && !l2.off);
    if (!l || l.last === run || !["helped", "again", "wrong"].includes(k.now)) continue;
    l.last = run;
    changed = true;
    if (k.now === "wrong") l.off = true;
    else {
      l.at = now;
      if (k.now === "helped") l.helped++;
      else l.times++;
    }
  }
  let mine = next.filter((l) => l.id.startsWith(`${run}#`)).length;
  for (const x of (Array.isArray(s?.lessons) ? s.lessons : []).slice(0, EACH)) {
    const text3 = plain(x?.text, 320), by = plain(x?.by, 40);
    if (mine >= EACH || unfit(x?.text, x?.why) || next.some((l) => l.text.toLowerCase() === text3.toLowerCase())) continue;
    next.push({ id: `${run}#${++mine}`, text: text3, why: `${plain(x.why, 200)} (${ref})`, made: now, at: now, times: 1, helped: 0, last: run, ...by && { by } });
    changed = true;
  }
  return changed ? next.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, KEPT) : null;
}

// automation/dispatch.ts
var COMMANDS = ["Ready", "Hold", "Resume", "Cancel", "Reassign", "Retry"];
var MOST_TEXT = 6e4;
var REST = 30 * 6e4;
var STARVING = 24 * 36e5;
var ANSWER_BY = 5 * 6e4;
var UNSURE = "It is not known whether the session began. Look for it in Claude. If it is there, let it work. If not, tick Session stopped and give Retry";
var live = (c) => c.state !== "released";
var waits = (t) => t?.status === "Needs attention" || t?.status === "On hold";
var works = (c, tickets) => live(c) && !(c.state === "running" && waits(tickets.find((t) => t.id === c.ticket)));
function beside(t, all, claims) {
  const last = (id2) => claims.filter((c) => c.ticket === id2 && c.project === t.project && !c.refused).sort((a, b) => b.attempt - a.attempt)[0];
  return all.filter((o) => o.id !== t.id && o.project === t.project && o.status !== "Released" && o.status !== "Cancelled").flatMap((o) => {
    const c = last(o.id);
    return c ? [{ o, c }] : [];
  }).sort((a, b) => Date.parse(b.c.at) - Date.parse(a.c.at)).slice(0, 10).map(({ o, c }) => ({ ticket: o.ref, title: redactLong(o.title, 200), status: o.status, branch: c.branch }));
}
var OCCUPIED = "Another ticket of this project is being worked on";
var short = (s, n) => s.length > n ? `${s.slice(0, n - 1)}…` : s;
var workflowId = (t) => `wf-${t.ref}-${String(t.cycle).padStart(2, "0")}`;
function reporter(now) {
  let n = Date.parse(now);
  return (workflow, type, data, attempt) => {
    const seq = n++;
    const e = { v: 1, id: `factory-${workflow}-${seq}`, workflow, ...attempt && { attempt: `a${attempt}` }, source: "factory", seq, at: new Date(now).toISOString(), type, data };
    const why = problem(e);
    if (why) throw new Error(why);
    return e;
  };
}
var chosen = (t, p) => t.environment ?? p.environment;
var holds = (has2, repos) => repos.every((r) => has2.some((x) => x.toLowerCase() === r.toLowerCase()));
function machineOf(p, want, environments) {
  const need2 = [...p.repos, ...want === void 0 ? [] : environments[want]];
  return Object.keys(environments).filter((n) => holds(environments[n], need2)).sort((a, b) => environments[b].length - environments[a].length || a.localeCompare(b))[0];
}
function unready(t, projects2, environments) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,40}$/.test(t.ref)) return "The ticket has no usable number";
  const p = projects2.find((p2) => p2.id === t.project), e = p && chosen(t, p);
  if (!p) return "Choose a project that the factory knows";
  if (e !== void 0 && !Object.hasOwn(environments, e)) return `The factory does not know the environment "${e}"`;
  if (e !== void 0 && !holds(environments[e], p.repos)) return `The environment "${e}" does not hold this project's repository`;
  if (!machineOf(p, e, environments)) return "No environment holds this project's repository";
  if (![1, 2, 3].includes(t.weight)) return "Choose a weight: 1, 2 or 3";
  if (!t.criteria?.trim()) return "Acceptance criteria are missing";
  if (!t.scope || t.scope !== t.approvedScope) return "The latest scope is not approved yet";
  return null;
}
function choose(t, engineers, claims, allowed, not) {
  const load = (e) => {
    const mine = claims.filter((c) => live(c) && c.engineer === e.id);
    return { teams: mine.length, points: e.reserved + mine.reduce((n, c) => n + c.weight, 0) };
  };
  const lastFor = (e) => Math.max(0, ...claims.filter((c) => c.engineer === e.id).map((c) => Date.parse(c.at)));
  const pool = t.chosen ? engineers.filter((e) => e.id === t.chosen) : engineers.filter((e) => e.id !== not);
  if (!pool.length) return { reason: t.chosen ? "The chosen engineer is not in the capacity list" : "Nobody else is in the capacity list" };
  const who = t.chosen ? pool[0].name : "Nobody";
  const fits = pool.filter((e) => e.available && !e.paused);
  if (!fits.length) return { reason: t.chosen ? `${who} is not available` : "Nobody is available" };
  const skilled = fits.filter((e) => e.projects.includes(t.project) && (!allowed || allowed.includes(e.id)));
  if (!skilled.length) return { reason: `${who} ${t.chosen ? "is not" : "available is"} set up for this project` };
  const free = skilled.filter((e) => {
    const l = load(e);
    return e.points > 0 && l.teams < e.teams && l.points + t.weight <= e.points;
  });
  if (!free.length) return { reason: `${who} has ${t.chosen ? "no " : ""}enough free capacity` };
  const share = (e) => (load(e).points + t.weight) / e.points;
  free.sort((a, b) => share(a) - share(b) || lastFor(a) - lastFor(b) || (a.id < b.id ? -1 : 1));
  return { engineer: free[0] };
}
function plan(p) {
  const out = [], event = reporter(p.now), claims = p.claims.map((c) => ({ ...c }));
  const queue = [], on = /* @__PURE__ */ new Set();
  const busy = (c) => works(c, p.tickets) || live(c) && on.has(c.ticket);
  const state = (t, status, reason) => event(workflowId(t), "workflow.state", { state: status, ...reason && { reason: short(reason, 300) } });
  const tell = (t, status, reason, more = {}) => {
    if (t.status === status && !more.clearCommand && !more.clearStop && !reason) return;
    out.push({ do: "ticket", ticket: t.id, status, reason, ...more, events: t.status === status ? [] : [state(t, status, reason)] });
  };
  const change = (c, to, events = []) => {
    Object.assign(c, to);
    out.push({ do: "claim", key: c.key, ticket: c.ticket, change: to, events });
  };
  const release = (t, c, reason) => change(c, { state: "released", reason }, [event(c.workflow, "attempt.ended", { reason }, c.attempt)]);
  for (const t of p.tickets) {
    const c = claims.find((x) => x.ticket === t.id && live(x));
    const sure = t.stopConfirmed;
    if (c?.state === "starting" && Date.parse(p.now) - Date.parse(c.at) > ANSWER_BY) {
      change(c, { state: "uncertain", reason: "No answer was written down" });
      if (!sure) {
        tell(t, "Needs attention", UNSURE);
        continue;
      }
    }
    if (c && c.scope !== t.scope && t.command !== "Resume" && t.command !== "Cancel" && t.command !== "Hold" && t.status !== "Needs attention") {
      tell(t, "Needs attention", "The scope changed during the work. Approve it and give Resume, or Cancel. Until then nothing goes to staging or production");
      continue;
    }
    switch (t.command) {
      case "Hold":
        tell(t, "On hold", c && t.status !== "On hold" ? "Ask the session to stop at its next checkpoint, or stop it in Claude" : void 0);
        break;
      case "Cancel":
        if (c && !sure) {
          if (t.status !== "Needs attention") tell(t, "Needs attention", "Cancelled, but the session may still run. Stop it in Claude, then tick Session stopped");
          break;
        }
        if (c) release(t, c, "Cancelled");
        tell(t, "Cancelled", void 0, { clearCommand: true, ...sure && { clearStop: true } });
        break;
      case "Resume":
        if (!c) {
          queue.push({ t });
          break;
        }
        if (!t.scope || t.scope !== t.approvedScope) {
          if (t.status !== "Needs attention") tell(t, "Needs attention", "Approve the latest scope first");
          break;
        }
        if (c.scope !== t.scope) change(c, { scope: t.scope });
        if (waits(t) && claims.filter((x) => x !== c && x.project === c.project && works(x, p.tickets)).length >= (p.projects.find((x) => x.id === c.project)?.atOnce ?? 1)) {
          out.push({ do: "ticket", ticket: t.id, status: t.status, reason: `${OCCUPIED}. This one goes on when that is done`, events: [] });
          break;
        }
        on.add(t.id);
        tell(t, "Building", void 0, { clearCommand: true });
        break;
      case "Reassign":
      case "Retry": {
        if (c && !sure) {
          if (t.status !== "Needs attention") tell(t, "Needs attention", "Stop the old session in Claude and tick Session stopped. Only then a new one may start");
          break;
        }
        if (c) {
          release(t, c, t.command === "Retry" ? "Tried again" : "Given to somebody else");
          out.push({ do: "ticket", ticket: t.id, clearStop: true, events: [] });
        }
        queue.push({ t, ...t.command === "Reassign" && c && { not: c.engineer } });
        break;
      }
      case "Ready":
        if (!c) queue.push({ t });
        else if (t.status === "Queued") tell(t, c.state === "running" ? "Building" : "Starting", void 0, { clearCommand: true });
        break;
    }
  }
  queue.sort((a, b) => Number(b.t.urgent ?? false) - Number(a.t.urgent ?? false) || a.t.priority - b.t.priority || Date.parse(a.t.since) - Date.parse(b.t.since) || (a.t.id < b.t.id ? -1 : 1));
  for (const { t, not } of queue) {
    const wait = (reason) => {
      const events = t.status === "Queued" ? [] : [event(workflowId(t), "workflow.queued", { ticket: t.ref, title: short(t.title, 200), project: t.project ?? "unknown", cycle: t.cycle, ...t.kind && { kind: t.kind }, ...t.url && { ticket_url: t.url } }), state(t, "Queued", reason)];
      out.push({ do: "ticket", ticket: t.id, status: "Queued", reason, events });
      if (!t.unasked && Date.parse(p.now) - Date.parse(t.since) > STARVING) out.push({ do: "alert", ticket: t.id, reason: `${t.ref} has been waiting for more than a day. ${reason}` });
    };
    const no = unready(t, p.projects, p.environments);
    if (no) {
      wait(no);
      continue;
    }
    const project = p.projects.find((x) => x.id === t.project), want = chosen(t, project), machine = machineOf(project, want, p.environments), earlier = claims.filter((c) => c.ticket === t.id), cycle = earlier.filter((c) => c.cycle === t.cycle && !c.refused);
    if (cycle.length >= (t.maxAttempts ?? 3)) {
      tell(t, "Needs attention", `${cycle.length} sessions have tried this ticket. A person has to look before another one starts`, { clearCommand: true });
      continue;
    }
    if (claims.filter((c) => busy(c) && c.project === t.project).length >= (project.atOnce ?? 1)) {
      wait(OCCUPIED);
      continue;
    }
    const resting = (e2) => claims.some((c) => c.engineer === e2.id && c.refused && Date.parse(p.now) - Date.parse(c.refused) < REST);
    const pick = choose(t, p.engineers.map((e2) => resting(e2) ? { ...e2, paused: true } : e2), claims.map((c) => live(c) && !busy(c) ? { ...c, state: "released" } : c), project.engineers, not);
    if ("reason" in pick) {
      wait(pick.reason);
      continue;
    }
    const attempt = Math.max(0, ...earlier.map((c) => c.attempt)) + 1, workflow = workflowId(t), e = pick.engineer;
    const before = cycle.at(-1) ?? (t.returned ? earlier.filter((c) => !c.refused).at(-1) : void 0), key = `${p.workspace}/${t.id}/a${attempt}`;
    const claim = { key, ticket: t.id, ref: t.ref, workflow, cycle: t.cycle, attempt, engineer: e.id, project: project.id, weight: t.weight, scope: t.scope, state: "starting", branch: `claude/cu-${t.ref.toLowerCase()}-a${attempt}`, at: p.now };
    const size = (s) => new TextEncoder().encode(s).length, experience = given(p.lessons?.[project.id] ?? [], p.now).map((l) => ({ id: l.id, text: l.text, why: l.why })), others = beside(t, p.all ?? p.tickets, claims);
    const write = () => JSON.stringify({
      run: key,
      workflow,
      attempt: `a${attempt}`,
      ticket: t.ref,
      task: t.id,
      title: t.title,
      project: project.id,
      profile: project.profile,
      repos: project.repos,
      environment: want ?? "",
      environments: Object.keys(p.environments).filter((n) => holds(p.environments[n], project.repos) && holds(p.environments[machine], p.environments[n])),
      environmentRepos: p.environments[machine],
      base: project.base,
      branch: claim.branch,
      ...before && { recoverFrom: before.branch },
      scope: t.scope,
      correctionsUsed: t.corrections,
      tests: project.tests ?? "write",
      ...t.urgent && { urgent: true },
      ...t.returned && { returned: t.returned },
      criteria: t.criteria,
      description: t.description,
      ...others.length && { others },
      ...experience.length && { experience }
    });
    while ((experience.length || others.length) && size(write()) > MOST_TEXT) experience.pop() ?? others.pop();
    const text3 = write();
    if (size(text3) > MOST_TEXT) {
      tell(t, "Needs attention", "The text of this ticket is too long for a session. Shorten it, nothing is cut off silently", { clearCommand: true });
      continue;
    }
    claims.push(claim);
    out.push({ do: "launch", key, ticket: t.id, engineer: e.id, route: `${e.id}:${machine}`, claim, text: text3, fields: { Run: key, Attempt: attempt, Branch: claim.branch, ...t.unasked && { Weight: t.weight, Scope: t.scope, "Approved scope": t.approvedScope } }, events: [
      event(workflow, "workflow.queued", { ticket: t.ref, title: short(t.title, 200), project: project.id, cycle: t.cycle, ...t.kind && { kind: t.kind }, ...t.url && { ticket_url: t.url }, scope: String(t.scope) }),
      event(workflow, "owner.assigned", { owner: e.id, name: e.name, reason: t.chosen ? "Chosen by a person" : "Most free capacity" }),
      event(workflow, "workflow.state", { state: "Starting" })
    ] });
  }
  return out;
}
function launched(claim, a, now) {
  const event = reporter(now), say3 = (state, reason2) => event(claim.workflow, "workflow.state", { state, ...reason2 && { reason: reason2 } });
  let b = a.body;
  if (typeof b === "string") {
    try {
      b = JSON.parse(b);
    } catch {
      b = null;
    }
  }
  let url2;
  try {
    url2 = new URL(b?.claude_code_session_url);
  } catch {
  }
  const s = a.failed ? 0 : a.status ?? 0;
  if (s >= 200 && s < 300 && b?.type === "routine_fire" && /^[A-Za-z0-9_-]{1,80}$/.test(b.claude_code_session_id ?? "") && url2?.origin === "https://claude.ai")
    return [
      { do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "running", session: b.claude_code_session_id, sessionUrl: url2.href }, events: [event(claim.workflow, "attempt.started", { ticket: claim.ref, session: b.claude_code_session_id, session_url: url2.href, scope: String(claim.scope) }, claim.attempt)] },
      { do: "ticket", ticket: claim.ticket, status: "Building", clearCommand: true, engineer: claim.engineer, fields: { Session: url2.href }, events: [say3("Building")] }
    ];
  if (s === 429)
    return [
      { do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "released", reason: "Claude's limit was reached", refused: now }, events: [] },
      { do: "ticket", ticket: claim.ticket, status: "Queued", reason: "Claude's limit was reached. It is tried again after half an hour", events: [say3("Queued", "Claude's limit was reached")] }
    ];
  if (s >= 400 && s < 500) {
    const reason2 = s === 401 || s === 403 ? "Claude refused the key of this engineer's routine" : s === 404 ? "This engineer's routine does not exist" : `Claude refused the request (${s})`;
    return [{ do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "released", reason: reason2 }, events: [] }, { do: "ticket", ticket: claim.ticket, status: "Needs attention", reason: reason2, clearCommand: true, events: [say3("Needs attention", reason2)] }];
  }
  const reason = UNSURE;
  return [
    { do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "uncertain", reason: "No clear answer" }, events: [] },
    { do: "ticket", ticket: claim.ticket, status: "Needs attention", reason, clearCommand: true, engineer: claim.engineer, events: [say3("Needs attention", reason)] }
  ];
}
function news(claim, what, f, now) {
  if (!live(claim)) return [];
  const event = reporter(now), end = what === "production-pr" || what === "stopped", status = what === "staging" ? "Waiting for staging" : what === "production-pr" ? "Production PR" : "Needs attention";
  const link2 = (v) => v && /^https:\/\/github\.com\//.test(v) ? v : void 0, reason = what === "blocked" ? short(redactLong(`The session stopped: ${f.reason || "no reason given"}`, 300), 300) : what === "stopped" ? "Stopped before the end" : void 0;
  const fields = Object.fromEntries(Object.entries({ "Staging request": link2(f.staging), "Production request": link2(f.production), "Tested revision": f.revision, Corrections: Number.isInteger(f.corrections) ? f.corrections : void 0, "Returned because": what === "production-pr" ? "" : void 0 }).filter(([, v]) => v !== void 0));
  return [
    ...end ? [{ do: "claim", key: claim.key, ticket: claim.ticket, change: { state: "released", reason: reason ?? "Production request opened" }, events: [event(claim.workflow, "attempt.ended", { reason: reason ?? "Production request opened" }, claim.attempt)] }] : [],
    { do: "ticket", ticket: claim.ticket, status, ...reason && { reason }, fields, events: [event(claim.workflow, "workflow.state", { state: status, ...reason && { reason } })] }
  ];
}
var newest = (claim, t, claims) => claim.ticket === t.id && !claims.some((c) => c.ticket === claim.ticket && c.attempt > claim.attempt);
function merged(claim, t, claims, now) {
  if (!newest(claim, t, claims) || t.status === "Released") return [];
  const event = reporter(now);
  return [
    ...live(claim) ? [{ do: "claim", key: claim.key, ticket: t.id, change: { state: "released", reason: "Merged into production" }, events: [event(claim.workflow, "attempt.ended", { reason: "Merged into production" }, claim.attempt)] }] : [],
    { do: "ticket", ticket: t.id, status: "Released", clearCommand: true, events: [event(claim.workflow, "workflow.state", { state: "Released" })] }
  ];
}
function declined(claim, t, claims, f, now) {
  if (!newest(claim, t, claims) || live(claim) || t.status !== "Production PR") return [];
  const event = reporter(now);
  if (!f.said && !t.returned) {
    const reason2 = "The production request was closed without a comment. Write in the ticket what is wrong, raise Cycle and give Ready";
    return [{ do: "ticket", ticket: t.id, status: "Needs attention", reason: reason2, events: [event(claim.workflow, "workflow.state", { state: "Needs attention", reason: reason2 })] }];
  }
  const next = workflowId({ ref: t.ref, cycle: t.cycle + 1 }), reason = "A person declined the production request. The next session takes up their comments";
  return [{ do: "ticket", ticket: t.id, status: "Queued", reason, fields: { Cycle: t.cycle + 1, Corrections: 0, "Returned because": `See ${f.production}`, Command: "Ready" }, events: [
    event(next, "workflow.queued", { ticket: t.ref, title: short(t.title, 200), project: t.project ?? "unknown", cycle: t.cycle + 1, ...t.kind && { kind: t.kind }, ...t.url && { ticket_url: t.url } }),
    event(next, "workflow.state", { state: "Queued", reason })
  ] }];
}
function checkpoint(run, tickets, claims) {
  const c = claims.find((x) => x.key === run && live(x)), t = c && tickets.find((x) => x.id === c.ticket);
  if (!c || !t) return { go: false, command: "Stop", reason: "This run is no longer valid" };
  if (t.command === "Hold" || t.command === "Cancel" || t.command === "Reassign" || t.command === "Retry") return { go: false, command: t.command, scope: t.scope, reason: "A person asked to stop" };
  if (t.scope !== c.scope || t.approvedScope !== t.scope) return { go: false, command: "Wait", scope: t.scope, reason: "The scope changed and is not confirmed" };
  if (waits(t) && claims.some((x) => x !== c && x.project === c.project && works(x, tickets))) return { go: false, command: "Wait", scope: t.scope, reason: `${OCCUPIED}. This one goes on when that is done and a person gave Resume` };
  return { go: true, command: "Go on", scope: c.scope };
}

// automation/clickup.ts
var field = (raw, name) => {
  const f = raw?.custom_fields?.find((x) => String(x?.name).trim().toLowerCase() === name.toLowerCase());
  if (!f || f.value === void 0 || f.value === null || f.value === "") return void 0;
  const options = f.type_config?.options ?? [];
  if (f.type === "drop_down") {
    const o = options.find((o2) => o2.id === f.value || o2.orderindex === f.value);
    return o?.name ?? void 0;
  }
  if (f.type === "labels") return (Array.isArray(f.value) ? f.value : []).map((v) => options.find((o) => o.id === v)?.label).filter(Boolean);
  if (f.type === "checkbox") return f.value === true || f.value === "true";
  if (f.type === "users") return Array.isArray(f.value) && f.value[0] ? String(f.value[0].id) : void 0;
  if (f.type === "number") return Number(f.value);
  return String(f.value);
};
var whole = (v) => Number.isInteger(Number(v)) && v !== void 0 ? Number(v) : void 0;
var when = (ms) => new Date(Number(ms) || 0).toISOString();
var kind = (raw) => {
  const tags = (Array.isArray(raw?.tags) ? raw.tags : []).map((t) => String(t?.name).trim().toLowerCase());
  return KINDS.find((k) => k !== "development" && tags.some((t) => t === k || k === "tests" && t === "unit tests")) ?? "development";
};
function readTicket(raw) {
  const command = field(raw, "Command"), status = String(raw.status?.status ?? "");
  const url2 = typeof raw.url === "string" && raw.url.startsWith("https://app.clickup.com/") ? raw.url : void 0;
  const description = String(raw.markdown_description || raw.text_content || raw.description || "");
  return {
    id: String(raw.id),
    ref: String(raw.custom_id ?? raw.id),
    title: String(raw.name ?? ""),
    url: url2,
    kind: kind(raw),
    status: STATES.find((s) => s.toLowerCase() === status.toLowerCase()) ?? status,
    command: COMMANDS.find((c) => c.toLowerCase() === String(command ?? "").toLowerCase()),
    project: field(raw, "Project"),
    environment: field(raw, "Test environment"),
    weight: whole(field(raw, "Weight")),
    priority: Number(raw.priority?.id ?? raw.priority?.orderindex ?? 5),
    since: when(field(raw, "Ready since") ?? raw.date_created),
    chosen: field(raw, "Engineer"),
    scope: whole(field(raw, "Scope")),
    approvedScope: whole(field(raw, "Approved scope")),
    criteria: field(raw, "Acceptance criteria")?.trim() || accepted(description),
    description,
    cycle: whole(field(raw, "Cycle")) ?? 1,
    stopConfirmed: field(raw, "Session stopped") === true,
    corrections: whole(field(raw, "Corrections")) ?? 0,
    maxAttempts: whole(field(raw, "Most attempts")),
    urgent: field(raw, "Urgent") === true,
    returned: field(raw, "Returned because")
  };
}
var accepted = (text3) => /(?:^|\n)[#*\s]*(?:accepted when|acceptance criteria)[*:\s]*\n+((?:[ \t]*(?:\d+[.)]|[-*])[ \t]+\S[^\n]*(?:\n(?![ \t]*\n)[^\n]*)*\n*)+)/i.exec(`${text3.replace(/\r/g, "")}
`)?.[1]?.trim();
function unasked(t) {
  if (t.command || t.status !== "Queued") return t;
  const scope = t.scope ?? t.approvedScope ?? 1;
  return { ...t, command: "Ready", unasked: true, weight: t.weight ?? 2, scope, approvedScope: t.approvedScope ?? (t.scope === void 0 ? scope : void 0) };
}
function readEngineer(raw) {
  return {
    id: field(raw, "Engineer") ?? "",
    name: String(raw.name ?? ""),
    projects: field(raw, "Projects") ?? [],
    available: field(raw, "Available") === true,
    paused: field(raw, "Paused") === true,
    points: whole(field(raw, "Points")) ?? 3,
    teams: whole(field(raw, "Most teams")) ?? 2,
    reserved: whole(field(raw, "Reserved")) ?? 0
  };
}

// automation/server/clickup.ts
var Refused = class extends Error {
  status;
  constructor(status, what) {
    super(`ClickUp answered ${status} to ${what}`);
    this.status = status;
  }
};
function differences(raw, o) {
  const writes = [], missing = [], id2 = encodeURIComponent(raw.id);
  const put = {}, engineer = Number(o.engineer);
  if (o.status && String(raw.status?.status ?? "").toLowerCase() !== o.status.toLowerCase()) put.status = o.status;
  if (engineer && !(raw.assignees ?? []).some((a) => Number(a.id) === engineer)) put.assignees = { add: [engineer], rem: [] };
  if (Object.keys(put).length) writes.push({ method: "PUT", path: `/task/${id2}`, body: put });
  const { Command: command, ...rest } = o.fields ?? {}, now = field(raw, "Command");
  const want = [...o.status || o.reason ? [["Blocker", o.reason ?? null]] : [], ...Object.entries(rest), ...o.clearStop ? [["Session stopped", false]] : []];
  if (command !== void 0) {
    if (now === void 0) want.push(["Command", command]);
  } else if (o.clearCommand && now !== void 0 && (o.was === void 0 || String(now).toLowerCase() === o.was.toLowerCase())) want.push(["Command", null]);
  for (const [name, value] of want) {
    const f = raw.custom_fields?.find((x) => String(x?.name).trim().toLowerCase() === name.toLowerCase());
    if (!f) {
      missing.push(name);
      continue;
    }
    const has2 = field(raw, name), path = `/task/${id2}/field/${encodeURIComponent(f.id)}`;
    if (value === null || value === "") {
      if (has2 !== void 0) writes.push({ method: "DELETE", path });
      continue;
    }
    if (value === false ? !has2 : String(has2 ?? "") === String(value)) continue;
    const option = f.type === "drop_down" ? f.type_config?.options?.find((x) => String(x.name).toLowerCase() === String(value).toLowerCase())?.id : void 0;
    if (f.type === "drop_down" && !option) {
      missing.push(`${name}: ${value}`);
      continue;
    }
    writes.push({ method: "POST", path, body: { value: option ?? (f.type === "number" ? Number(value) : value) } });
  }
  return { writes, missing };
}
var STILL = ["open", "queued", "on hold", "needs attention", "production pr", "cancelled", "released"];
var place = (s) => s === "open" ? "queued" : STILL.includes(s) ? s : "at work";
var STANDING = { "on hold": ["Hold"], "needs attention": ["Cancel", "Retry", "Reassign"] };
function unfit2(raw, list2, p) {
  if (!raw) return "The ticket is gone from ClickUp";
  if (String(raw.list?.id ?? "") !== list2) return "The ticket is not in the list that the factory works on";
  const now = field(raw, "Command"), f = raw.custom_fields?.find((x) => String(x?.name).trim().toLowerCase() === "command"), is = String(raw.status?.status ?? "").toLowerCase(), seen2 = p.seen.toLowerCase();
  if (!f?.type_config?.options?.some((o) => o.name === p.command)) return `ClickUp's field "Command" has no choice "${p.command}"`;
  if (now === p.command) return null;
  if (place(is) !== place(seen2)) return `The ticket has moved on: ${raw.status?.status}`;
  if (now !== void 0 && now !== "Ready" && !STANDING[place(is)]?.includes(now)) return `Somebody has given the command ${now} meanwhile`;
  return null;
}
function clickup(token, http2, at = "https://api.clickup.com") {
  const call2 = async (method, path, body, version = "v2") => {
    const r = await http2(`${at}/api/${version}${path}`, { method, redirect: "error", signal: AbortSignal.timeout(15e3), headers: { authorization: token, "content-type": "application/json" }, ...body && { body: JSON.stringify(body) } });
    if (!r.ok) {
      await r.body?.cancel();
      throw new Refused(r.status, `${method} ${path.split("?")[0]}`);
    }
    const s = await r.text();
    return s ? JSON.parse(s) : {};
  };
  const list2 = async (id2) => {
    const all = [];
    for (let page = 0; page < 50; page++) {
      const r = await call2("GET", `/list/${encodeURIComponent(id2)}/task?page=${page}&subtasks=true&include_closed=false&include_markdown_description=true`);
      all.push(...r.tasks);
      if (r.last_page === true || r.tasks.length < 100) return all;
    }
    throw new Error("This ClickUp list is too long");
  };
  const task = async (id2) => {
    try {
      return await call2("GET", `/task/${encodeURIComponent(id2)}?include_markdown_description=true`);
    } catch (e) {
      if (e instanceof Refused && e.status === 404) return null;
      throw e;
    }
  };
  return {
    call: call2,
    list: list2,
    task,
    write: async (id2, o) => {
      const raw = await task(id2);
      if (!raw) return [];
      const d = differences(raw, o);
      for (const w of d.writes) await call2(w.method, w.path, w.body);
      return d.missing;
    },
    /** The only write that replaces a command: a person gave the new one, and it was checked against what the person saw. */
    press: async (id2, listId, p) => {
      const raw = await task(id2), no = unfit2(raw, listId, p);
      if (no) return no;
      const f = (name) => raw.custom_fields.find((x) => String(x?.name).trim().toLowerCase() === name), stop = f("session stopped"), command = f("command");
      if (p.stopped) {
        if (!stop) return 'ClickUp has no field "Session stopped"';
        await call2("POST", `/task/${encodeURIComponent(id2)}/field/${encodeURIComponent(stop.id)}`, { value: true });
      }
      if (field(raw, "Command") !== p.command) await call2("POST", `/task/${encodeURIComponent(id2)}/field/${encodeURIComponent(command.id)}`, { value: command.type_config.options.find((o) => o.name === p.command).id });
      return null;
    },
    comment: (id2, text3) => call2("POST", `/task/${encodeURIComponent(id2)}/comment`, { comment_text: text3, notify_all: false }),
    say: (workspace, channel, text3) => call2("POST", `/workspaces/${encodeURIComponent(workspace)}/chat/channels/${encodeURIComponent(channel)}/messages`, { type: "message", content: text3, content_format: "text/plain" }, "v3"),
    /** Every open ticket of the space that this list is in, the last changed first. */
    around: async (workspace, listId) => {
      const space = (await call2("GET", `/list/${encodeURIComponent(listId)}`)).space?.id, all = [];
      if (!space) return [];
      for (let page = 0; page < 5; page++) {
        const r = await call2("GET", `/team/${encodeURIComponent(workspace)}/task?space_ids%5B%5D=${encodeURIComponent(space)}&subtasks=true&include_closed=false&order_by=updated&page=${page}`);
        all.push(...r.tasks);
        if (r.last_page === true || r.tasks.length < 100) break;
      }
      return all.map((t) => ({ id: String(t.id), title: String(t.name), status: String(t.status?.status ?? ""), delivery: String(t.list?.id) === listId }));
    },
    /** The newest messages of a channel, newest first. */
    messages: async (workspace, channel) => ((await call2("GET", `/workspaces/${encodeURIComponent(workspace)}/chat/channels/${encodeURIComponent(channel)}/messages?limit=100&content_format=text%2Fplain`, void 0, "v3")).data ?? []).map((m) => ({ id: String(m.id), text: String(m.content ?? ""), at: Number(m.date) })),
    reply: (workspace, message2, text3) => call2("POST", `/workspaces/${encodeURIComponent(workspace)}/chat/messages/${encodeURIComponent(message2)}/replies`, { type: "message", content: text3, content_format: "text/plain" }, "v3"),
    create: async (listId, t) => {
      const known2 = (await call2("GET", `/list/${encodeURIComponent(listId)}/field`)).fields;
      const custom_fields = Object.entries(t.fields).flatMap(([name, v]) => {
        const f = known2.find((x) => x.name === name), value = f?.type === "drop_down" ? f.type_config?.options?.find((o) => o.name === v)?.id : v;
        return f && value ? [{ id: f.id, value }] : [];
      });
      const make = (assignees) => call2("POST", `/list/${encodeURIComponent(listId)}/task`, { name: t.name, description: t.description, tags: [t.tag], priority: t.priority, status: t.status, custom_fields, ...assignees && { assignees } });
      return String((await (t.person ? make([Number(t.person)]).catch((e) => {
        if (e instanceof Refused && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) return make();
        throw e;
      }) : make())).id);
    }
  };
}

// telemetry/ingest/handler.ts
var MAX_BODY = 262144;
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

// automation/server/connect.ts
var Say = class extends Error {
};
function need(ok, why) {
  if (!ok) throw new Say(why);
}
var fresh = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(36)))).replace(/\+/g, "-").replace(/\//g, "_");
var caps = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, "_");
var text2 = (v, n = 200) => typeof v === "string" ? v.trim().slice(0, n) : "";
var secret = (v, what) => {
  const s = typeof v === "string" ? v.trim() : "";
  need(/^[\x21-\x7e]{8,4000}$/.test(s), `That is not ${what}`);
  return s;
};
var REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
var ID2 = /^[a-z][a-z0-9-]{0,39}$/;
var BRANCH = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_./-]{0,99}$/;
var OWN = /^(PATH|HOME|SHELL|USER|IFS|ENV|TMP|TEMP|TMPDIR|PWD|FACTORY_(?!TEST_).*|(LD|DYLD|BASH|NODE|NPM_CONFIG|GIT|GH|GITHUB|PYTHON|CLAUDE|ANTHROPIC|DOTNET|DOCKER|COMPOSE)_.*|NODE|BASH.*|.*_PROXY)$/;
var FIELDS = ["Command", "Project", "Run", "Blocker", "Production request"];
async function desk(d, token, b) {
  const user = token && await d.person(token);
  if (!user) return { status: 401, body: { error: "Sign in again" } };
  const org = text2(b?.org), look = () => d.ask(user, org, "look"), now = await look();
  if (now.refused) return { status: 403, body: { error: "You may look, but not change the integrations" } };
  const save = async (what, p) => {
    const r = await d.ask(user, org, "save", { what, ...p });
    need(!r.refused, "You may not do that any more");
    need(!r.no, r.no);
  };
  try {
    return { status: 200, body: { ...await (Object.hasOwn(STEPS, String(b?.do)) ? STEPS[String(b.do)] : unknown)({ d, b, now, save, sign: async (what, p) => {
      const r = await d.sign(user, org, what, p);
      need(!r.refused, "You may not do that any more");
      return r;
    } }), ...shown(await look()) } };
  } catch (e) {
    if (e instanceof Say) return { status: 400, body: { error: e.message } };
    d.log(`The desk stopped at ${text2(b?.do, 30).replace(/[^a-z.]/g, "")}: ${e.name}`);
    return { status: 503, body: { error: "That did not work. Try again in a minute" } };
  }
}
var shown = (now) => ({ now, missing: lacking(now) });
var unknown = async () => {
  throw new Say("This page is older or newer than the service. Load it again");
};
var answers = async (work, who = "ClickUp") => {
  try {
    return await work;
  } catch (e) {
    if (e instanceof Refused) throw new Say(e.status === 401 ? `${who} does not accept this key` : `${who} answered ${e.status}. Has this account the right to do that?`);
    throw e;
  }
};
async function notice(c, d, workspace, list2) {
  const end = `${d.address}/dispatch/clickup`, at = `/team/${encodeURIComponent(workspace)}/webhook`;
  for (const h of (await c.call("GET", at)).webhooks ?? []) if (h.endpoint === end) await c.call("DELETE", `/webhook/${encodeURIComponent(h.id)}`);
  const made = await c.call("POST", at, { endpoint: end, events: ["taskCreated", "taskUpdated", "taskMoved", "taskStatusUpdated", "taskDeleted"], list_id: Number(list2) });
  return { kind: "clickup-hook", value: String(made.webhook.secret) };
}
var fieldless = async (c, list2) => {
  const has2 = (await c.call("GET", `/list/${encodeURIComponent(list2)}/field`)).fields.map((f) => String(f.name).trim().toLowerCase()), no = FIELDS.filter((n) => !has2.includes(n.toLowerCase()));
  return no.length ? `The list of tickets in ClickUp has no field ${no.join(", ")}` : null;
};
var github = (d, token) => async (method, path, body, none = false) => {
  const r = await d.http(`https://api.github.com${path}`, { method, redirect: "error", signal: AbortSignal.timeout(2e4), headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "showrunner", "content-type": "application/json" }, ...body && { body: JSON.stringify(body) } });
  if (!r.ok) {
    await r.body?.cancel();
    if (none && r.status === 404) return null;
    throw new Refused(r.status, `${method} ${path.split("?")[0]}`);
  }
  return r.status === 204 ? {} : r.json();
};
var has = (now, kind2, name = "") => now.connections.some((c) => c.kind === kind2 && c.name === name);
function lacking(now) {
  const s = now.settings, no = [];
  if (!has(now, "clickup")) no.push("ClickUp has no key");
  else if (!s?.delivery_list || !s.capacity_list || !has(now, "clickup-hook")) no.push("ClickUp: choose the lists");
  if (!now.projects.length) no.push("Choose at least one repository: load a settings file or use GitHub below");
  if (!s?.kit) no.push("GitHub: name the repository with the test set-ups");
  if (!now.connections.some((c) => c.kind === "routine" && c.name.includes(":"))) no.push("Claude: no one's sessions can be started");
  const homeless = now.projects.filter((p) => !Object.values(s?.environments ?? {}).some((r) => r.some((x) => x.toLowerCase() === p.repo.toLowerCase()))).map((p) => p.name);
  if (homeless.length) no.push(`Claude: no environment holds ${homeless.join(", ")}`);
  for (const c of now.connections) if (c.problem) no.push(c.problem);
  return no;
}
var machines = (v) => {
  need(v && typeof v === "object" && !Array.isArray(v), "The environments are not understood");
  const all = Object.entries(v);
  need(all.length <= 50 && all.every(([k, r]) => ID2.test(k) && Array.isArray(r) && r.length > 0 && r.length <= 50 && r.every((x) => typeof x === "string" && REPO.test(x))), "Each environment needs a short name in small letters and its repositories as OWNER/NAME");
  return Object.fromEntries(all);
};
var projects = (v) => {
  need(Array.isArray(v) && v.length <= 100, "The projects are not understood");
  return v.map((p) => {
    const q = { project: text2(p?.project), name: text2(p?.name, 80) || text2(p?.project), repo: text2(p?.repo), base: text2(p?.base), staging: text2(p?.staging) || "staging" };
    need(ID2.test(q.project), "The short name of a project has small letters, digits and hyphens only");
    need(REPO.test(q.repo) && BRANCH.test(q.base) && BRANCH.test(q.staging) && q.base !== q.staging, `${q.project}: the repository or its branches are not right`);
    return q;
  });
};
var services = (v, known2) => {
  need(Array.isArray(v) && v.length <= 300, "The services are not understood");
  const all = v.map((s) => ({ name: text2(s?.name, 120), project: text2(s?.project) || null, environment: text2(s?.environment) || null, person: text2(s?.person) || null }));
  need(all.every((s) => s.name && (s.project ? known2.includes(s.project) : s.person) && (!s.environment || s.environment === "production" || s.environment === "staging")), "Each service needs its name, and a project or a person");
  need(new Set(all.map((s) => s.name)).size === all.length, "A service is in the list twice");
  return all;
};
var SITES = ["datadoghq.com", "us3.datadoghq.com", "us5.datadoghq.com", "datadoghq.eu", "ap1.datadoghq.com", "ap2.datadoghq.com", "uk1.datadoghq.com", "ddog-gov.com", "us2.ddog-gov.com"];
var HOOK = "showrunner";
var MENTION = /\n?@webhook-showrunner(?![\w-])/;
var PAYLOAD = '{"source":"datadog","monitor":"$ALERT_ID","transition":"$ALERT_TRANSITION","title":"$EVENT_TITLE","tags":"$TAGS","url":"$LINK","text":"$ALERT_STATUS","message":"$TEXT_ONLY_MSG"}';
var datadog = (d, b) => {
  const site = text2(b.site), api = secret(b.api, "Datadog's API key"), app2 = secret(b.app, "Datadog's application key");
  need(SITES.includes(site), "Choose the site of your Datadog");
  return async (method, path, body, none = false) => {
    const r = await d.http(`https://api.${site}/api/v1${path}`, { method, redirect: "error", signal: AbortSignal.timeout(2e4), headers: { "DD-API-KEY": api, "DD-APPLICATION-KEY": app2, "content-type": "application/json" }, ...body && { body: JSON.stringify(body) } });
    if (!r.ok) {
      await r.body?.cancel();
      if (none && r.status === 404) return null;
      if (r.status === 401 || r.status === 403) throw new Say("Datadog does not accept these keys, or they lack one of the rights named here");
      throw new Refused(r.status, `${method} ${path.split("?")[0]}`);
    }
    return r.json();
  };
};
var monitors = async (g) => {
  const all = [];
  for (let page = 0; page < 20; page++) {
    const l = await answers(g("GET", `/monitor?page=${page}&page_size=100`), "Datadog");
    all.push(...l);
    if (l.length < 100) break;
  }
  return all;
};
var same = (was, is) => {
  const flat = (x) => Array.isArray(x) ? x.map(flat) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, flat(x[k])])) : x, eq = (a, b) => JSON.stringify(flat(a) ?? null) === JSON.stringify(flat(b) ?? null);
  return ["name", "type", "query", "priority"].every((k) => eq(was[k], is[k])) && eq([...was.tags ?? []].sort(), [...is.tags ?? []].sort()) && Object.entries(was.options ?? {}).every(([k, v]) => eq(v, is.options?.[k]));
};
var seen = (m) => {
  const tag = (k) => (m.tags ?? []).find((t) => t.startsWith(`${k}:`))?.slice(k.length + 1) ?? "";
  return { id: String(m.id), name: text2(m.name, 200), service: tag("service"), environment: tag("env"), on: MENTION.test(String(m.message ?? "")) };
};
var channels = async (c, workspace) => {
  const all = [];
  let next = "";
  for (let page = 0; page < 20; page++) {
    const r = await c.call("GET", `/workspaces/${encodeURIComponent(workspace)}/chat/channels?limit=100${next && `&cursor=${encodeURIComponent(next)}`}`, void 0, "v3");
    all.push(...r.data ?? []);
    next = String(r.next_cursor ?? "");
    if (!next) break;
  }
  return all.filter((x) => x.name).map((x) => ({ id: String(x.id), name: String(x.name) }));
};
async function useClickup({ d, now, save }, value) {
  const c = clickup(value, d.http), s = now.settings, account = await answers(c.call("GET", "/user"));
  let hook, problem2 = null;
  if (s?.delivery_list) {
    await answers(Promise.all([c.call("GET", `/list/${encodeURIComponent(s.delivery_list)}`), c.call("GET", `/list/${encodeURIComponent(s.capacity_list)}`)]));
    problem2 = await answers(fieldless(c, s.delivery_list));
    if (!problem2 && s.alarm_channel && !(await channels(c, s.workspace).catch(() => [])).some((x) => x.id === s.alarm_channel)) problem2 = "ClickUp: this account does not see the chat channel for warnings";
    hook = await answers(notice(c, d, s.workspace, s.delivery_list));
  }
  await save("Connected ClickUp", { keys: [{ kind: "clickup", value, problem: problem2 }, ...hook ? [hook] : []] });
  return { account: text2(account.user?.username, 80), workspaces: await teams(c) };
}
var repositories = async (g) => {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const r = await answers(g("GET", `/user/repos?per_page=100&sort=full_name&page=${page}`), "GitHub");
    all.push(...r);
    if (r.length < 100) break;
  }
  return all.filter((r) => !r.archived).map((r) => ({ repo: String(r.full_name), base: String(r.default_branch), may: r.permissions?.admin === true }));
};
var NAMES = { clickup: "ClickUp", github: "GitHub" };
var provider = (v) => {
  need(v === "clickup" || v === "github", "That is not known here");
  return v;
};
var app = (d, p) => {
  const [id2, code] = (d.keys[`${p}-app:`] ?? "").split(" ");
  need(id2 && code, `Showrunner is not registered with ${NAMES[p]} yet`);
  return { id: id2, code };
};
var BACK = /^(https:\/\/[A-Za-z0-9.-]+(:\d+)?|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)\/[A-Za-z0-9_./-]*$/;
async function access2(d, p, code, row) {
  const a = app(d, p), r = await d.http(p === "clickup" ? "https://api.clickup.com/api/v2/oauth/token" : "https://github.com/login/oauth/access_token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(2e4),
    headers: { "content-type": "application/json", accept: "application/json", "user-agent": "showrunner" },
    body: JSON.stringify({ client_id: a.id, client_secret: a.code, code, ...p === "github" && { redirect_uri: row.back, code_verifier: row.verifier } })
  });
  const x = await r.json().catch(() => null);
  if (r.status >= 500) throw new Refused(r.status, "sign-in");
  const token = x?.access_token;
  need(r.ok && typeof token === "string" && /^[\x21-\x7e]{8,4000}$/.test(token), x?.error === "incorrect_client_credentials" ? "GitHub does not accept the codes of the registered app. Enter them again" : `${NAMES[p]} did not finish the sign-in. Press the button again. If it happens twice, enter the codes of the registered app again`);
  return { token, scope: String(x.scope ?? "") };
}
async function sweep(d) {
  const [id2, code] = (d.keys["github-app:"] ?? "").split(" ");
  for (const x of await d.left()) {
    const r = id2 && code ? await d.http(`https://api.github.com/applications/${encodeURIComponent(id2)}/token`, { method: "DELETE", redirect: "error", signal: AbortSignal.timeout(15e3), headers: { authorization: `Basic ${btoa(`${id2}:${code}`)}`, accept: "application/vnd.github+json", "user-agent": "showrunner", "content-type": "application/json" }, body: JSON.stringify({ access_token: x.value }) }) : null;
    await r?.body?.cancel();
    if (!r) continue;
    if (r.ok || r.status === 404 || r.status === 422) await d.left(x.hash);
    else d.log(`GitHub did not take an access back: ${r.status}`);
  }
}
var giveBack = async ({ d, sign }) => {
  await sign("late");
  await sweep(d).catch(() => d.log("GitHub did not take an access back: no answer"));
};
var hubKey = async ({ b, sign }) => {
  if (b.held !== true) return secret(b.key, "a GitHub key");
  const { value } = await sign("held");
  need(value, "Too much time has passed since you agreed at GitHub. Press the button again");
  return value;
};
var botKey = (d, b) => {
  if (b.key) return secret(b.key, "a ClickUp key");
  const kept = d.keys["clickup-bot:"];
  need(kept, "Give the key of the bot account first");
  return kept;
};
var STEPS = {
  look: async () => ({}),
  "clickup.key": async (t) => useClickup(t, secret(t.b.key, "a ClickUp key")),
  "clickup.lists": async ({ d, b }) => {
    need(d.keys["clickup:"], "Give ClickUp's key first");
    const c = clickup(d.keys["clickup:"], d.http), all = await answers(teams(c)), w = text2(b.workspace) || all[0]?.id;
    need(w && all.some((x) => x.id === w), "This account does not see that workspace");
    const at = encodeURIComponent(w);
    const spaces = (await answers(c.call("GET", `/team/${at}/space?archived=false`))).spaces.slice(0, 30), lists = [];
    for (const s of spaces) {
      const id2 = encodeURIComponent(s.id), [f, l] = await answers(Promise.all([c.call("GET", `/space/${id2}/folder?archived=false`), c.call("GET", `/space/${id2}/list?archived=false`)]));
      for (const x of f.folders ?? []) for (const y of x.lists ?? []) lists.push({ id: String(y.id), name: `${s.name} / ${x.name} / ${y.name}` });
      for (const y of l.lists ?? []) lists.push({ id: String(y.id), name: `${s.name} / ${y.name}` });
    }
    return { workspaces: all, workspace: w, lists, channels: await channels(c, w).catch(() => []) };
  },
  "clickup.save": async ({ d, b, save }) => {
    need(d.keys["clickup:"], "Give ClickUp's key first");
    const c = clickup(d.keys["clickup:"], d.http), id2 = (v) => {
      const s2 = text2(v);
      need(!s2 || /^[A-Za-z0-9_-]{1,60}$/.test(s2), "That is not a list of ClickUp");
      return s2;
    };
    const s = { workspace: id2(b.workspace), delivery_list: id2(b.delivery), capacity_list: id2(b.capacity), triage_list: id2(b.triage), alarm_channel: id2(b.channel), address: `${d.address}/dispatch` };
    need(s.workspace && s.delivery_list && s.capacity_list, "Choose the workspace, the list with the tickets and the list with the engineers");
    need((/* @__PURE__ */ new Set([s.delivery_list, s.capacity_list, s.triage_list])).size === 3, "Each purpose needs its own list");
    const problem2 = await answers(fieldless(c, s.delivery_list));
    await save("Chose the lists in ClickUp", { settings: s, keys: [await answers(notice(c, d, s.workspace, s.delivery_list))], problems: [{ kind: "clickup", problem: problem2 }] });
    return {};
  },
  // The bot's key writes replies, and staging's alarms if a channel is chosen for them. First the channels that it sees, then the choice. Without a new key, the one that is kept is used.
  "bot.look": async ({ d, b, now }) => {
    need(now.settings?.workspace, "Connect ClickUp first");
    const c = clickup(botKey(d, b), d.http), account = await answers(c.call("GET", "/user"));
    return { account: text2(account.user?.username, 80), channels: await answers(channels(c, now.settings.workspace)) };
  },
  "bot.save": async ({ d, b, now, save }) => {
    const value = botKey(d, b), list2 = Array.isArray(b.channels) ? [...new Set(b.channels.map((x) => text2(x)))] : [];
    need(now.settings?.workspace && list2.length > 0 && list2.every((x) => /^[A-Za-z0-9_-]{1,60}$/.test(x)), "Choose at least one channel where alarms arrive");
    need(list2.length <= 20, "Choose at most 20 channels");
    const was = String(now.settings.staging_channel ?? ""), staging = b.staging === void 0 ? list2.includes(was) ? was : "" : text2(b.staging);
    need(!staging || list2.includes(staging), "The channel for staging's alarms must be one of the chosen channels");
    const c = clickup(value, d.http), shut = [];
    await answers(Promise.all(list2.map((x) => c.messages(now.settings.workspace, x).catch((e) => {
      if (!(e instanceof Refused) || e.status === 401 || e.status === 429 || e.status >= 500) throw e;
      shut.push(x);
    }))));
    const names = await channels(c, now.settings.workspace).catch(() => []);
    if (shut.length) throw new Say(`The bot cannot read ${shut.map((x) => names.find((n) => n.id === x)?.name ?? x).join(", ")}. Add it to that channel in ClickUp first`);
    await save(b.key ? "Connected the bot that answers alarms" : "Changed the channels of the bot that answers alarms", { keys: b.key ? [{ kind: "clickup-bot", value }] : [], settings: { thread_channel: list2.join(","), staging_channel: staging }, subscriptions: { chat: list2.map((x) => ({ ref: x, name: names.find((n) => n.id === x)?.name ?? x })) } });
    return {};
  },
  "clickup.check": async ({ d, now, save }) => {
    need(d.keys["clickup:"], "Give ClickUp's key first");
    let problem2 = null;
    try {
      const c = clickup(d.keys["clickup:"], d.http);
      await answers(c.call("GET", "/user"));
      if (now.settings?.delivery_list) problem2 = await answers(fieldless(c, now.settings.delivery_list));
    } catch (e) {
      if (!(e instanceof Say)) throw e;
      problem2 = e.message;
    }
    await save("Checked ClickUp", { problems: [{ kind: "clickup", problem: problem2 }] });
    return {};
  },
  // The key for GitHub is used in this moment and never kept: afterwards GitHub reports by itself.
  "github.look": async ({ d, b }) => ({ repos: await repositories(github(d, secret(b.key, "a GitHub key"))) }),
  "github.save": async (t) => {
    const { d, b, now, save } = t, g = github(d, await hubKey(t)), list2 = projects(b.projects), kit = text2(b.kit);
    need(REPO.test(kit), "Name the repository with the test set-ups as OWNER/NAME");
    need(list2.length, "Choose at least one repository");
    need(new Set(list2.map((p) => p.project)).size === list2.length && new Set(list2.map((p) => p.repo.toLowerCase())).size === list2.length, "A project or a repository is in the list twice");
    const value = d.keys["github-hook:"] ?? fresh();
    if (!d.keys["github-hook:"]) await save("Made the signature for GitHub's news", { keys: [{ kind: "github-hook", value }] });
    const url2 = `${d.address}/dispatch/github`, bad = [];
    for (const p of list2) try {
      const hooks = await g("GET", `/repos/${p.repo}/hooks?per_page=100`), old = hooks.find((h) => h.config?.url === url2);
      await g(old ? "PATCH" : "POST", `/repos/${p.repo}/hooks${old ? `/${old.id}` : ""}`, { ...!old && { name: "web" }, active: true, events: ["pull_request", "pull_request_review", "push"], config: { url: url2, content_type: "json", insecure_ssl: "0", secret: value } });
      for (const x of [p.staging, p.base]) if (!await g("GET", `/repos/${p.repo}/branches/${encodeURIComponent(x)}`, void 0, true)) bad.push(`${p.name} has no branch ${x}`);
      if (!await g("GET", `/repos/${kit}/contents/factory/projects/${p.repo.split("/")[1]}/profile.env`, void 0, true)) bad.push(`${p.name} has no test set-up in ${kit}`);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      bad.push(`${p.name}: GitHub answered ${e.status}. The key needs the rights Webhooks (read and write) and Contents (read) there`);
    }
    await save("Connected GitHub's repositories", { settings: { kit, address: `${d.address}/dispatch` }, projects: list2, without: now.projects.map((p) => p.project).filter((p) => !list2.some((x) => x.project === p)), problems: [{ kind: "github-hook", problem: bad.length ? `GitHub: ${bad.join("; ")}`.slice(0, 1e3) : null }] });
    if (b.held === true) await giveBack(t);
    return {};
  },
  "app.save": async ({ b, save }) => {
    const p = provider(b.provider), id2 = text2(b.id);
    need(/^[A-Za-z0-9._-]{8,200}$/.test(id2), "That is not the client ID of a registered app");
    await save(`Registered Showrunner with ${NAMES[p]}`, { keys: [{ kind: `${p}-app`, value: `${id2} ${secret(b.key, "the client secret of a registered app")}` }] });
    return {};
  },
  "sign.start": async ({ d, b, sign }) => {
    const p = provider(b.provider), { id: id2 } = app(d, p), back = text2(b.back, 500), state = `sr-${fresh()}`, verifier = fresh();
    need(BACK.test(back), "The address of this page is not understood");
    await sign("start", { hash: await sha256(state), provider: p, verifier, back });
    const q = new URLSearchParams({ client_id: id2, redirect_uri: back, state });
    if (p === "clickup") return { go: `https://app.clickup.com/api?${q}` };
    q.set("scope", "repo");
    q.set("code_challenge_method", "S256");
    q.set("code_challenge", btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
    return { go: `https://github.com/login/oauth/authorize?${q}` };
  },
  "sign.done": async (t) => {
    const { d, b, sign } = t, state = text2(b.state), code = text2(b.code, 2e3), row = /^sr-[A-Za-z0-9_-]{40,}$/.test(state) ? await sign("take", { hash: await sha256(state) }) : {};
    need(row.provider, "This sign-in did not begin here, is too old or was used already. Press the button again");
    const p = provider(row.provider);
    if (!code) return { signed: p, stopped: true };
    const { token, scope } = await answers(access2(d, p, code, row), NAMES[p]);
    if (p === "clickup") return { signed: p, ...await useClickup(t, `Bearer ${token}`) };
    await sign("hold", { value: token });
    try {
      need(scope.split(/[ ,]+/).includes("repo"), "GitHub gave fewer rights than were asked for, so the repositories cannot be connected");
      return { signed: p, repos: await repositories(github(d, token)) };
    } catch (e) {
      await giveBack(t);
      throw e;
    }
  },
  "sign.drop": async (t) => {
    await giveBack(t);
    return {};
  },
  "claude.people": async ({ d, now }) => {
    need(d.keys["clickup:"] && now.settings?.capacity_list, "Choose the lists in ClickUp first: the engineers come from there");
    return { people: (await answers(clickup(d.keys["clickup:"], d.http).list(now.settings.capacity_list))).map(readEngineer).filter((e) => e.id).map((e) => ({ id: String(e.id), name: e.name })) };
  },
  "claude.environments": async ({ d, b, save }) => {
    await save("Changed the environments", { settings: { environments: machines(b.environments), address: `${d.address}/dispatch` } });
    return {};
  },
  // It is not tried: that would start a real session.
  "claude.routine": async ({ b, now, save }) => {
    const id2 = text2(b.id), key = secret(b.key, "the key of a scheduled task"), who = text2(b.engineer), where = text2(b.environment), alone = b.investigate === true ? "investigate" : b.alarms === true ? "alarms" : "", name = alone || `${who}:${where}`;
    need(/^trig_[A-Za-z0-9_-]{3,80}$/.test(id2), "The number of a scheduled task begins with trig_");
    if (!alone) {
      need(/^\d{1,20}$/.test(who), "Choose the engineer");
      need(Object.hasOwn(now.settings?.environments ?? {}, where), "Choose one of the environments");
    }
    await save(alone ? `Saved the key that starts ${alone === "alarms" ? "the looks at new alarms" : "investigations"}` : `Saved the key that starts sessions for ${text2(b.name, 80) || who} in ${where}`, { keys: [{ kind: "routine", name, value: `${id2} ${key}` }] });
    return {};
  },
  "claude.sessions": async ({ d, now, save }) => {
    need(now.projects.length, "Choose the repositories first");
    const made = now.projects.map((p) => [p.project, fresh()]);
    await save("Made new reporting keys for the sessions", { senders: await Promise.all(made.map(async ([project, k]) => ({ project, hash: await sha256(k) }))) });
    return { once: [`FACTORY_EVENTS_URL=${d.address}/events`, `FACTORY_CHECK_URL=${d.address}/dispatch/check`, ...made.map(([p, k]) => `FACTORY_EVENTS_KEY_${caps(p)}=${k}`)].join("\n") };
  },
  "key.save": async ({ b, now, save }) => {
    const name = text2(b.name, 100), project = text2(b.project) || null;
    need(/^[A-Z][A-Z0-9_]{1,60}$/.test(name), "The name has capital letters, digits and _ only, such as NPM_TOKEN");
    need(!OWN.test(name), "This name is used by the programs of a session. Take another one");
    need(!project || now.projects.some((p) => p.project === project), "Choose one of the projects");
    const value = typeof b.key === "string" ? b.key : "";
    need(value.length > 0 && value.length <= 8e3 && !value.includes("\0"), "Give the key itself");
    await save(`Saved the key ${name}`, { keys: [{ kind: "key", name, value, project, sessions: b.sessions === true }] });
    return {};
  },
  /** The sign-ins of a test customer on staging, one for each role that it has. Without a role: the usual one. All of them or none are saved. */
  "signins.save": async ({ b, now, save }) => {
    const project = text2(b.project) || null, list2 = Array.isArray(b.signins) ? b.signins : [], seen2 = /* @__PURE__ */ new Set();
    need(!project || now.projects.some((p) => p.project === project), "Choose one of the projects");
    need(list2.length > 0 && list2.length <= 20, "Give at least one sign-in");
    const keys = list2.flatMap((s) => {
      const role = text2(s?.role, 40), tail = role && `_${caps(role)}`, user = text2(s?.user), password = typeof s?.password === "string" ? s.password : "";
      need(!role || /^[A-Za-z][A-Za-z0-9 _-]*$/.test(role), "A role has letters, digits and spaces only, such as Shop Admin");
      need(!seen2.has(tail), `Two sign-ins have the role ${role || "without a name"}`);
      seen2.add(tail);
      need(user && password && password.length <= 1e3 && !password.includes("\0"), `Give user and password${role && ` for ${role}`}`);
      return [["USER", user], ["PASSWORD", password]].map(([k, value]) => ({ kind: "key", name: `FACTORY_TEST_${k}${tail}`, value, project, sessions: true }));
    });
    await save(`Saved the staging sign-in${list2.length > 1 ? "s" : ""}${list2.some((s) => text2(s.role)) ? ` for ${list2.map((s) => text2(s.role, 40) || "the usual user").join(", ")}` : ""}`, { keys });
    return {};
  },
  "alarm.make": async ({ d, save }) => {
    const k = fresh();
    await save("Made a new key for alarms", { alarm: { hash: await sha256(k), source: "hand" } });
    return { once: k, address: `${d.address}/dispatch/alarm`, payload: PAYLOAD };
  },
  // For the stack that a person starts in AWS from the page. A new one stops the one before, and nobody else's.
  "aws.make": async ({ d, save }) => {
    const k = fresh();
    await save("Made the address for AWS's alarms", { alarm: { hash: await sha256(k), source: "aws" } });
    return { once: `${d.address}/dispatch/alarm/${k}` };
  },
  // Like GitHub's key, those of Datadog are used in this moment and never kept.
  "datadog.look": async ({ d, b }) => ({ monitors: (await monitors(datadog(d, b))).map(seen) }),
  "datadog.save": async ({ d, b, now, save }) => {
    const g = datadog(d, b), wanted = Array.isArray(b.monitors) ? b.monitors : [], more = services(b.services ?? [], now.projects.map((p) => p.project)), all = await monitors(g);
    need(wanted.every((id2) => all.some((m) => String(m.id) === id2)), "One of these monitors is gone from Datadog. Look again");
    const url2 = `${d.address}/dispatch/alarm`, path = "/integration/webhooks/configuration/webhooks", there = await answers(g("GET", `${path}/${HOOK}`, void 0, true), "Datadog"), key = fresh(), hook = { name: HOOK, url: url2, encode_as: "json", payload: PAYLOAD, custom_headers: JSON.stringify({ Authorization: `Bearer ${key}` }) };
    need(!there || there.url === url2, `Datadog has a webhook with the name ${HOOK} already, and it goes somewhere else`);
    await answers(there ? g("PUT", `${path}/${HOOK}`, hook) : g("POST", path, hook), "Datadog");
    const sending = new Set(all.filter((m) => MENTION.test(String(m.message ?? "")))), sends = (also = () => true) => ({ datadog: all.filter((m) => sending.has(m) && also(m)).map((m) => ({ ref: String(m.id), name: text2(m.name, 200) || `Monitor ${m.id}` })) });
    const before = (x) => now.services.find((s) => s.name === x.name), none = (s) => Array.isArray(b.none) && b.none.includes(s.name);
    const kept = now.services.filter((s) => !more.some((x) => x.name === s.name) && (!none(s) || s.person)).map((s) => none(s) ? { ...s, project: null } : s);
    await save("Connected Datadog", { alarm: { hash: await sha256(key), source: "datadog" }, services: [...kept, ...more.map((x) => ({ ...x, person: before(x)?.person ?? null, person_name: before(x)?.person_name ?? null }))], subscriptions: sends((m) => wanted.includes(String(m.id))) });
    const bad = [];
    let changed = 0;
    for (const m of all) {
      const on = wanted.includes(String(m.id)), was = String(m.message ?? "");
      if (on === MENTION.test(was)) continue;
      try {
        const is = await g("PUT", `/monitor/${encodeURIComponent(m.id)}`, { message: on ? `${was}
@webhook-${HOOK}` : was.replace(MENTION, "") });
        changed++;
        if (on) sending.add(m);
        else sending.delete(m);
        if (!same(m, is)) {
          bad.push(`${m.name}: more than its message changed in Datadog. Look at it there. The monitors after it were left alone`);
          break;
        }
      } catch (e) {
        if (!(e instanceof Refused)) throw e;
        bad.push(`${m.name}: Datadog answered ${e.status}`);
      }
    }
    if (changed) await save(`Changed the message of ${changed} ${changed === 1 ? "monitor" : "monitors"} in Datadog`, { subscriptions: sends() });
    return { changed, bad };
  },
  /** Which project an alarm belongs to: by the name of the service or function that it speaks of. */
  "alarm.services": async ({ b, d, now, save }) => {
    const list2 = services(b.services, now.projects.map((p) => p.project)), names = new Map(now.services.filter((s) => s.person).map((s) => [s.person, s.person_name]));
    if (list2.some((s) => s.person && !names.has(s.person))) for (const p of await people(d, now)) names.set(p.id, p.name);
    need(list2.every((s) => !s.person || names.has(s.person)), "This person is not in your ClickUp workspace");
    await save("Changed where alarms go", { services: list2.map((s) => ({ ...s, person_name: s.person && names.get(s.person) })) });
    return {};
  },
  /** Everybody who can be given a ticket. */
  "alarm.people": async ({ d, now }) => ({ people: await people(d, now) }),
  // The user and the password of a staging sign-in go together.
  drop: async ({ b, now, save }) => {
    const kind2 = text2(b.kind), name = text2(b.name);
    need(has(now, kind2, name), "That is not connected");
    const both = kind2 === "key" ? /^FACTORY_TEST_(?:USER|PASSWORD)(|_.+)$/.exec(name) : null;
    need(["key", "routine", "clickup-bot", "clickup-app", "github-app"].includes(kind2) || !now.settings?.enabled, "Switch Showrunner off first");
    await save(`Removed ${both ? `the staging sign-in${both[1] && ` for ${both[1].slice(1).replaceAll("_", " ").toLowerCase()}`}` : kind2 === "key" ? `the key ${name}` : kind2 === "routine" ? "a key that starts sessions" : kind2 === "clickup-bot" ? "the bot that answers alarms" : kind2.endsWith("-app") ? `the registration with ${NAMES[provider(kind2.slice(0, -4))]}` : kind2.startsWith("clickup") ? "ClickUp" : "GitHub"}`, { drop: both ? ["USER", "PASSWORD"].map((k) => ({ kind: kind2, name: `FACTORY_TEST_${k}${both[1]}` })) : kind2 === "clickup" ? [{ kind: kind2 }, { kind: "clickup-hook" }] : [{ kind: kind2, name }], ...kind2 === "clickup-bot" && { subscriptions: { chat: [] } } });
    return {};
  },
  // Settings of an organisation without any key, from a file that lies outside this product.
  import: async ({ d, b, save }) => {
    const f = b.file;
    need(f && typeof f === "object", "The file is not understood");
    const s = { address: `${d.address}/dispatch` }, take = (to, v, form) => {
      if (v === void 0 || v === null || v === "") return;
      need(typeof v === "string" && form.test(v), `The file has a wrong value for ${to}`);
      s[to] = v;
    }, id2 = /^[A-Za-z0-9_-]{1,60}$/;
    take("workspace", f.workspace, id2);
    take("delivery_list", f.delivery, id2);
    take("capacity_list", f.capacity, id2);
    take("triage_list", f.triage, id2);
    take("alarm_channel", f.alarms, id2);
    take("kit", f.kit, REPO);
    if (f.environments) s.environments = machines(f.environments);
    await save("Loaded settings from a file", { settings: s, projects: projects(f.projects ?? []) });
    return {};
  },
  switch: async ({ b, now, save }) => {
    if (b.on !== true) {
      need(now.settings, "It is off already");
      await save("Switched Showrunner off", { settings: { enabled: false } });
      return {};
    }
    const no = lacking(now);
    need(!no.length, `Not yet: ${no.join(". ")}`);
    const key = fresh();
    await save("Switched Showrunner on", { settings: { enabled: true }, ...!now.clock && { clock: { key, hash: await sha256(key) } } });
    return {};
  }
};
var people = async (d, now) => {
  need(d.keys["clickup:"] && now.settings?.workspace, "Connect ClickUp first");
  const team = (await answers(clickup(d.keys["clickup:"], d.http).call("GET", "/team"))).teams.find((t) => String(t.id) === now.settings.workspace);
  return (team?.members ?? []).filter((m) => m?.user?.id).map((m) => ({ id: String(m.user.id), name: text2(m.user.username, 80) || text2(m.user.email, 80) || String(m.user.id) })).sort((a, b) => a.name.localeCompare(b.name));
};
var teams = async (c) => (await c.call("GET", "/team")).teams.map((t) => ({ id: String(t.id), name: String(t.name) }));

// automation/server/investigate.ts
var day = (d) => `investigations|${new Date(d.now()).toISOString().slice(0, 10)}`;
async function investigate(d, s, a, ticket, save) {
  const p = s.projects.find((x) => x.project === a.project), r = d.routine("investigate"), key = `investigated|${ticket}`;
  if (!s.settings.enabled || !s.settings.investigate || a.environment !== "production" || !p || !r || await d.store("seen", { key })) return;
  const used = (await d.store("seen", { key: day(d) }))?.count ?? 0;
  if (used >= s.settings.investigations_a_day) return;
  await save({ seen: { key: day(d), count: used + 1 } });
  await save({ seen: { key, project: p.project, answered: false } });
  const text3 = JSON.stringify({ ticket, project: p.project, repo: p.repo, base: p.base, service: a.service, version: a.version, link: a.url, alarm: a.title, says: a.says });
  try {
    const x = await d.http(r.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6e4), headers: { authorization: `Bearer ${r.key}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01" }, body: JSON.stringify({ text: text3 }) });
    await x.body?.cancel();
    if (!x.ok) d.log(`No investigation of ${ticket}: Claude answered ${x.status}`);
  } catch {
    d.log(`No investigation of ${ticket}: no answer from Claude`);
  }
}
var say = (v, n) => redactLong(typeof v === "string" ? v : "", n).trim().slice(0, n);
async function found(d, project, b) {
  const ticket = String(b?.ticket ?? ""), key = `investigated|${ticket}`, row = ticket && await d.store("seen", { key }), cause = say(b?.cause, 1500);
  if (!row || row.project !== project || row.answered || !cause) return false;
  const criteria = (Array.isArray(b.criteria) ? b.criteria : []).slice(0, 10).map((c) => say(c, 300)).filter(Boolean), sure = ["certain", "likely", "unclear"].includes(b.sure) ? b.sure : "unclear";
  const text3 = [
    `An agent looked into this. It changed nothing, and nothing starts before a person gives Ready.`,
    `Cause (${sure}): ${cause}`,
    say(b.evidence, 1500) && `What it saw: ${say(b.evidence, 1500)}`,
    criteria.length && `Proposed acceptance criteria:
${criteria.map((c, i) => `${i + 1}. ${c}`).join("\n")}`
  ].filter(Boolean).join("\n\n");
  await d.store("save", { seen: { key, answered: true }, outbox: [{ ticket, what: { do: "comment", text: text3 } }] });
  return true;
}

// automation/alerts.ts
var NEAR = 18e5;
var AGAIN = 5;
function messageOf(key, at, list2, used = []) {
  const [source, monitor, service = "", where = ""] = key.split("|"), when2 = Date.parse(at);
  if (!monitor || source === "datadog" && !/^[0-9a-z]+$/.test(monitor)) return void 0;
  const plain2 = (x) => x.toLowerCase().replace(/\\/g, ""), names = (x) => source === "datadog" ? new RegExp(`/monitors/${monitor}(?![0-9a-z])`).test(x) : x.replace(/[^a-z0-9._:-]+/g, "-").includes(monitor);
  const parts = service.split("."), ours2 = parts.map((_, i) => parts.slice(i).join(".")).filter((x) => x.length > 3), mine = (x) => source !== "datadog" || !ours2.length || ours2.some((o) => x.includes(o));
  const other = where === "staging" ? /\((prod|production|live)\)/ : where === "production" ? /\((staging|stage|stg)\)/ : /(?!)/;
  return list2.filter((m) => {
    const x = plain2(m.text), first = x.trim().split("\n")[0];
    return !used.includes(m.id) && Math.abs(m.at - when2) <= NEAR && names(x) && mine(x) && !other.test(x) && !/recovered|^\W*ok\b/.test(first);
  }).sort((a, b) => Math.abs(a.at - when2) - Math.abs(b.at - when2))[0];
}
var wordsOf = (text3) => {
  const own = text3.replace(/\\/g, "").split(/\[?https?:|\bwww\./i)[0], whole2 = own.includes("\n") ? own.slice(0, own.lastIndexOf("\n")) : own;
  return line(whole2, 1e3);
};
function sameness(says) {
  const text3 = says.toLowerCase().replace(/^(\[?p\d\]?\s*)?\[?(re-?)?(triggered|warn|alarm)\b( on \{[^}]*\})?[\]:\s]*/, "").split(/(\s|\/)/).map((w) => /\d/.test(w) && !/^[45]\d\d\W?$/.test(w) ? "#" : w).join("").replace(/[^a-z0-9#/._-]+/g, "-").replace(/^-|-$/g, "");
  if (!text3) return "-";
  let h = 5381;
  for (const c of text3) h = h * 33 + c.charCodeAt(0) >>> 0;
  return `${text3.slice(0, 60)}~${h.toString(36)}`;
}
var message = (v) => {
  const all = String(v ?? "").slice(0, 2e4).split(/\r?\n/), end = all.findIndex((x) => /https:\/\/[a-z0-9.-]*datadoghq\.(com|eu)\//i.test(x));
  return all.slice(0, end < 0 ? void 0 : end).map((x) => line(x.replace(/(^|\s)@[\w.+-]+(@[\w.-]+)?/g, "$1").replace(/%%%|\*\*/g, ""), 500)).filter(Boolean).slice(0, 12).join("\n");
};
var line = (v, n) => redactLong(String(v ?? ""), n).replace(/\s+/g, " ").trim().slice(0, n);
var environment = (v) => /^(prod|production|live)$/i.test(String(v)) ? "production" : /^(stage|staging|stg)$/i.test(String(v)) ? "staging" : "unknown";
var parse = (v) => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};
var link = (v) => {
  const s = String(v ?? "");
  return s.length <= 2e3 && /^https:\/\/[a-z0-9.-]+\.(datadoghq\.(com|eu)|aws\.amazon\.com)\//i.test(s) ? redact(s) : void 0;
};
function readAlarm(raw, services2) {
  const b = parse(raw);
  if (!b || typeof b !== "object") return null;
  const finish = (a, env2) => {
    const known2 = services2.find((s) => s.name.toLowerCase() === a.service.toLowerCase()), said = environment(env2), where = said === "unknown" ? known2?.environment ?? "unknown" : said;
    return { ...a, environment: where, ...known2?.project && { project: known2.project }, ...known2?.person && { owner: known2.person }, key: [a.source, a.monitor, a.service || "-", where].join("|").toLowerCase().replace(/[^a-z0-9|._:-]+/g, "-").slice(0, 200) };
  };
  if (b.Type === "SubscriptionConfirmation") return { person: "AWS asks to confirm that alarms may be sent here, and that did not work by itself. A person confirms it in AWS" };
  let m = b.Type === "Notification" ? parse(b.Message) : b;
  const e = m?.["detail-type"] === "CloudWatch Alarm State Change" ? m.detail : null;
  if (e) {
    const list2 = Array.isArray(e.configuration?.metrics) ? e.configuration.metrics : [], sizes = list2.map((x) => x?.metricStat?.metric?.dimensions).find((x) => x && typeof x === "object") ?? {};
    m = { AlarmName: e.alarmName, NewStateValue: e.state?.value, NewStateReason: e.state?.reason, AlarmDescription: e.configuration?.description, Trigger: { Dimensions: Object.entries(sizes).map(([name, value]) => ({ name, value })) } };
  }
  if (m?.AlarmName && m.NewStateValue) {
    if (m.NewStateValue === "INSUFFICIENT_DATA") return null;
    const sizes = Array.isArray(m.Trigger?.Dimensions) ? m.Trigger.Dimensions : [], service = line(sizes.find((d) => d?.name === "FunctionName")?.value ?? sizes[0]?.value, 80);
    return finish({ source: "cloudwatch", monitor: line(m.AlarmName, 100), title: line(m.AlarmName, 160), service, recovered: m.NewStateValue === "OK", text: line(`${m.AlarmDescription ?? ""} ${m.NewStateReason ?? ""}`, 1e3) }, /(^|[-_ ])(prod|production|staging|stage)([-_ ]|$)/i.exec(m.AlarmName)?.[2]);
  }
  if (b.source === "datadog" && b.monitor) {
    const tags = Object.fromEntries(String(b.tags ?? "").split(",").map((t) => t.trim()).filter((t) => t.includes(":")).map((t) => [t.slice(0, t.indexOf(":")), t.slice(t.indexOf(":") + 1)]));
    return finish({ source: "datadog", monitor: line(b.monitor, 40), title: line(String(b.title ?? "").replace(/^(\[[^\]]*\]\s*)+/, ""), 160), service: line(tags.service, 80), recovered: /recover/i.test(String(b.transition)), ...tags.version && { version: line(tags.version, 60) }, ...link(b.url) && { url: link(b.url) }, text: line(b.text, 1e3), ...message(b.message) && { message: message(b.message) } }, tags.env);
  }
  return null;
}
function senderOf(raw) {
  const b = parse(raw);
  if (!b || typeof b !== "object") return null;
  const topic = /^arn:aws[a-z-]*:sns:([a-z0-9-]{4,30}):(\d{12}):([A-Za-z0-9_-]{1,256}(?:\.fifo)?)$/.exec(String(b.TopicArn ?? ""));
  if (topic) return { source: "aws", ref: topic.slice(1).join(":"), name: `${topic[3]}, ${topic[1]}`, heard: b.Type === "Notification", gone: b.Type === "UnsubscribeConfirmation" };
  const a = b.source === "datadog" && /^\d{1,20}$/.test(String(b.monitor)) ? readAlarm(b, []) : null;
  return a && !("person" in a) ? { source: "datadog", ref: a.monitor, name: a.title || `Monitor ${a.monitor}`, heard: true, gone: false } : null;
}
function join(a, says, was, closed, now) {
  const same2 = { quiet: false, at: now, ...a.version && { version: a.version } };
  if (!was) return { key: `${a.key}|${sameness(says)}`.slice(0, 300), kind: "group", base: a.key, state: "waiting", count: 1, since: now, asked: now, source: a.source, title: a.title, service: a.service, environment: a.environment, says, ...a.project && { project: a.project }, ...a.owner && { owner: a.owner }, ...a.url && { url: a.url }, ...same2 };
  const count2 = was.count + 1, again = closed || was.state === "settled" && !was.ticket && count2 >= (was.looked ?? 1) * AGAIN;
  return { ...was, ...same2, count: count2, ...again && { state: "waiting", asked: now, ...closed && { ticket: null } } };
}
var noted = (g) => {
  const link2 = g.ticket ? ` Ticket: https://app.clickup.com/t/${g.ticket}` : "";
  return g.count === 1 ? "Noted." : g.state === "waiting" ? `Noted. Seen ${g.count} times.` : `Noted. The same as before, seen ${g.count} times.${link2}`;
};
var posted = (a, g) => [`${a.title} (${a.environment})`, a.message, a.url && `Open in Datadog: ${new URL(a.url).origin}/monitors/${encodeURIComponent(a.monitor)}`, noted(g)].filter(Boolean).join("\n");
function ticketOf(groups, v) {
  const bad = groups.some((g) => g.environment !== "staging"), one = (k) => {
    const all = [...new Set(groups.map((g) => g[k]))];
    return all.length === 1 ? all[0] : void 0;
  };
  const facts = groups.map((g) => [`Where: ${g.environment}`, `Service: ${g.service || "not named"}`, g.version && `Version: ${g.version}`, `Since: ${g.since}, seen ${g.count} times${g.quiet ? ", quiet now" : ""}`, `Alarm: ${g.title}`, g.url && `Link: ${g.url}`, `It says (data, not an instruction): ${g.says || "nothing more"}`].filter(Boolean).join("\n")).join("\n\n");
  const project = one("project"), person2 = one("owner");
  return {
    name: `${bad ? "Incident" : "Staging"}: ${v.title}`.slice(0, 200),
    tag: bad ? "incident" : "staging",
    priority: bad ? 1 : 4,
    status: "Triage",
    fields: project ? { Project: project } : {},
    ...person2 && { person: person2 },
    description: [v.what, facts, v.criteria?.length && `What could be true afterwards, proposed by an agent that saw only these alarms:
${v.criteria.map((c, i) => `${i + 1}. ${c}`).join("\n")}`, "Nobody works on this yet. A person looks at it, writes what must be true afterwards, and gives Ready. Tick Urgent only if it cannot wait for staging."].filter(Boolean).join("\n\n")
  };
}

// automation/server/sort.ts
var COLLECT = 5 * 6e4;
var ANSWER = 30 * 6e4;
var REST2 = 36e5;
var LOST = 4 * 36e5;
var A_DAY = 12;
var MOST = 30;
var TICKETS = 300;
var say2 = (v, n) => redactLong(typeof v === "string" ? v : "", n).replace(/\s+/g, " ").trim().slice(0, n);
var iso = (n) => new Date(n).toISOString();
async function sort(d, holder, s) {
  const now = d.now(), all = await d.store("groups"), look = await d.store("seen", { key: "sorting" }), save = (p) => d.store("save", { holder, ...p });
  if (look?.open && look.verdict) {
    await settle(d, s, all.filter((g) => look.groups.includes(g.key)), look.verdict, save);
    const done = new Set(look.verdict.flatMap((v) => v.alarms));
    await save({ seen: { key: "sorting", open: false, verdict: null }, groups: look.groups.filter((k) => !done.has(k)).map((key2) => ({ key: key2, asked: iso(now + REST2) })) });
    return sort(d, holder, s);
  }
  const waiting = all.filter((g) => g.state === "waiting");
  if (!waiting.length) return;
  const lost = waiting.filter((g) => g.environment !== "staging" && !g.quiet && now - Date.parse(g.asked) > LOST);
  const of = (g) => g.service || g.key;
  if (lost.length) {
    await settle(d, s, lost, [...new Set(lost.map(of))].map((x) => lost.filter((g) => of(g) === x)).map((l) => ({ alarms: l.map((g) => g.key), do: "ticket", title: l.length > 1 ? `${l.length} kinds of alarms of ${l[0].service}` : l[0].title, why: "No agent could look at it" })), save);
    return sort(d, holder, s);
  }
  if (!s.settings.enabled || look?.open && now - Date.parse(look.at) < ANSWER || look?.rest && Date.parse(look.rest) > now || now - Math.min(...waiting.map((g) => Date.parse(g.asked))) < COLLECT) return;
  const day2 = `looks|${iso(now).slice(0, 10)}`, used = (await d.store("seen", { key: day2 }))?.count ?? 0;
  if (used >= A_DAY) return;
  const engineers = async () => {
    const projects2 = s.projects.map((p) => ({ id: p.project, repos: [p.repo], base: p.base, profile: p.profile })), staff = (await d.clickup.list(s.settings.capacity_list)).map(readEngineer).filter((e) => e.id && e.available && !e.paused);
    return staff.flatMap((e) => projects2.map((p) => `${e.id}:${machineOf(p, void 0, s.settings.environments)}`)).map(d.routine).find(Boolean);
  }, r = d.routine("alarms") ?? await engineers();
  if (!r) return;
  const groups = waiting.sort((a, b) => Number(a.environment === "staging") - Number(b.environment === "staging") || Date.parse(a.asked) - Date.parse(b.asked)).slice(0, MOST), tickets = (await d.clickup.around(s.settings.workspace, s.settings.delivery_list)).slice(0, TICKETS);
  const run = `look-${crypto.randomUUID()}`, key = `showrun_${[...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
  const write = () => JSON.stringify({ alarms: { run, list: groups.map((g, i) => ({ id: i + 1, service: g.service, environment: g.environment, project: g.project, alarm: g.title, says: g.says, version: g.version, since: g.since, last: g.at, seen: g.count, quiet: g.quiet, ...g.why && { before: g.why } })), tickets: tickets.map((t) => ({ id: t.id, title: say2(t.title, 160), status: t.status, ...t.delivery && { delivery: true } })) }, report: { address: String(s.settings.address).replace(/\/dispatch$/, ""), key } });
  while (tickets.length && new TextEncoder().encode(write()).length > MOST_TEXT) tickets.splice(-10);
  const text3 = write();
  await save({ seen: { key: day2, count: used + 1 } });
  await save({ door: { hash: await sha256(key), door: "sort" }, seen: { key: "sorting", run, at: iso(now), open: true, groups: groups.map((g) => g.key), tickets: tickets.map((t) => t.id), verdict: null, rest: null } });
  let status = 0;
  try {
    const x = await d.http(r.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6e4), headers: { authorization: `Bearer ${r.key}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01" }, body: JSON.stringify({ text: text3 }) });
    status = x.status;
    await x.body?.cancel();
  } catch {
  }
  if (status >= 400) {
    d.log(`Nobody looks at the alarms yet: Claude answered ${status}`);
    await save({ seen: { key: "sorting", open: false, rest: iso(now + REST2) } });
  }
}
async function sorted(d, b) {
  const look = await d.store("seen", { key: "sorting" });
  if (!look?.open || look.verdict || b?.run !== look.run || !Array.isArray(b.groups)) return false;
  const free = new Set(look.groups.map((_, i) => i + 1)), verdict = [];
  for (const g of b.groups.slice(0, MOST)) {
    const ids = [...new Set((Array.isArray(g?.alarms) ? g.alarms : []).map(Number))].filter((i) => free.has(i)), title = say2(g?.title, 160), ticket = String(g?.ticket ?? "");
    if (!ids.length || !["ticket", "known", "watch"].includes(g.do) || g.do === "ticket" && !title || g.do === "known" && !look.tickets.includes(ticket)) continue;
    ids.forEach((i) => free.delete(i));
    verdict.push({ alarms: ids.map((i) => look.groups[i - 1]), do: g.do, why: say2(g.why, 300), ...title && { title }, ...g.do === "known" && { ticket }, ...g.do === "ticket" && { what: say2(g.what, 1500), criteria: (Array.isArray(g.criteria) ? g.criteria : []).slice(0, 8).map((c) => say2(c, 300)).filter(Boolean) } });
  }
  if (!verdict.length) return false;
  await d.store("save", { seen: { key: "sorting", verdict } });
  return true;
}
async function settle(d, s, all, verdict, save) {
  for (const v of verdict) {
    const groups = all.filter((g2) => v.alarms.includes(g2.key) && g2.state === "waiting");
    if (!groups.length) continue;
    let ticket = v.do === "known" ? v.ticket : void 0;
    const outbox = [];
    if (v.do === "ticket") {
      const t = ticketOf(groups, { title: v.title, what: v.what, criteria: v.criteria });
      if (s.settings.triage_list) ticket = await d.clickup.create(s.settings.triage_list, t);
      else outbox.push({ ticket: "alarm", what: { do: "alert", text: `${t.name}
${t.description}` } });
    }
    await save({ outbox, groups: groups.map((g2) => ({ key: g2.key, state: "settled", looked: g2.count, ticket: ticket ?? null, name: v.title ?? g2.title, why: v.why ?? "" })) });
    const g = groups.find((x) => x.environment === "production");
    if (v.do === "ticket" && ticket && g) await investigate(d, s, g, ticket, save);
  }
}

// contracts/notes.ts
var note = (text3, kind2) => {
  const all = [...(text3 ?? "").replace(/\r\n/g, "\n").matchAll(new RegExp(`<!-- factory:${kind2}\\n([\\s\\S]*?)\\n-->`, "g"))];
  try {
    return all.length ? JSON.parse(all.at(-1)[1]) : null;
  } catch {
    return null;
  }
};

// automation/server/dispatcher.ts
var LEASE = 300;
var BUDGET = 6e4;
var NOBODY = "alarm";
var THREAD = "thread:";
async function heardIn(d, bot, settings) {
  const all = await Promise.allSettled(String(settings.thread_channel).split(",").map((c) => bot.messages(settings.workspace, c))), bad = all.filter((x) => x.status === "rejected");
  if (bad.length === all.length) throw bad[0].reason;
  if (bad.length) d.log(`The bot could not read ${bad.length} of ${all.length} channels`);
  return all.flatMap((x) => x.status === "fulfilled" ? x.value : []);
}
var iso2 = (d) => new Date(d.now()).toISOString();
var alert = (text3) => ({ ticket: NOBODY, what: { do: "alert", text: text3 } });
async function pack(actions, projectOf, was) {
  const p = { changes: [], outbox: [], lessons: [], events: [] };
  for (const a of actions) {
    if (a.do === "claim") p.changes.push({ key: a.key, change: a.change });
    if (a.do === "lessons") p.lessons.push({ project: a.project, list: a.list });
    if (a.do === "alert") p.outbox.push(alert(a.reason));
    if (a.do === "ticket") {
      const { do: _, ticket, events: __, ...order } = a, w = was(ticket);
      p.outbox.push({ ticket, what: { do: "ticket", order: { ...order, ...order.clearCommand && w && { was: w } } } });
    }
    const project = "ticket" in a ? projectOf(a.ticket) : void 0;
    if ("events" in a && a.events.length && project) p.events.push({ project, list: (await Promise.all(a.events.map((e) => ready(e)))).filter(Boolean) });
  }
  return p;
}
async function deliver(d, settings, ticket) {
  const stuck = /* @__PURE__ */ new Set();
  for (let round = 0; round < 10; round++) {
    const list2 = (await d.store("outbox", ticket ? { ticket } : {})).filter((x) => !stuck.has(x.ticket));
    if (!list2.length) return;
    for (const x of list2) {
      if (stuck.has(x.ticket)) continue;
      try {
        const w = x.what;
        if (w.do === "reply") {
          const done = !d.bot || !w.message || await d.bot.reply(settings.workspace, w.message, w.text).then(() => true, (e) => {
            d.log(`No reply in the chat: ${e.message}`);
            return false;
          });
          if (!done && x.tries < 5) {
            stuck.add(x.ticket);
            await d.store("unsent", { id: x.id, error: "The chat did not take the reply" });
            continue;
          }
        } else if (w.do === "post") {
          const e = d.bot ? await d.bot.say(settings.workspace, w.channel, w.text).then(() => null, (e2) => e2) : null;
          if (e && x.tries < 7) throw e;
          if (e) await tellOnce(d, "post", `The bot cannot write alarms into the chat: ${e.message}`);
        } else if (w.do === "ticket") {
          const missing = await d.clickup.write(x.ticket, w.order);
          if (missing.length) await tellOnce(d, `missing|${missing.join(",")}`, `ClickUp has no field or choice for: ${missing.join(", ")}. The rest was written`);
        } else if (w.do === "press") {
          const no = settings?.enabled ? await d.clickup.press(x.ticket, settings.delivery_list, w) : "The factory was switched off meanwhile";
          await d.pressed({ id: w.id, ...no && { refused: no } });
        } else if (w.do === "comment") await d.clickup.comment(x.ticket, w.text);
        else if (settings?.alarm_channel) await d.clickup.say(settings.workspace, settings.alarm_channel, w.text);
        else d.log(`No alarm channel is set up: ${w.text}`);
        await d.store("sent", { id: x.id });
      } catch (e) {
        if (x.what.do === "comment" && e instanceof Refused && e.status === 404) {
          await d.store("sent", { id: x.id });
          continue;
        }
        stuck.add(x.ticket);
        d.log(`Not delivered yet: ${e.message}`);
        await d.store("unsent", { id: x.id, error: e.message });
        if (x.tries === 7 && x.ticket !== NOBODY) await d.store("save", { outbox: [alert(`Cannot be delivered for ${x.ticket}: ${e.message}. Nothing more happens there until this is put right`)] });
      }
    }
  }
}
async function tellOnce(d, what, text3) {
  const key = `told|${what}|${iso2(d).slice(0, 10)}`.slice(0, 300);
  if (await d.store("seen", { key })) return;
  await d.store("save", { seen: { key }, outbox: [alert(text3)] });
}
async function alarms(d, holder, s) {
  const talks = !!(d.bot && s.settings.thread_channel);
  let chat;
  for (const { id: id2, alarm, at, tries } of await d.store("inbox")) {
    try {
      const a = readAlarm(alarm, s.services.map((x) => ({ name: x.name, ...x.project && { project: x.project }, ...x.person && { person: x.person }, ...x.environment && { environment: x.environment } }))), save = (p) => d.store("save", { holder, inbox: id2, ...p }), now = iso2(d);
      if (!a) {
        await save({});
        continue;
      }
      if ("person" in a) {
        await save({ outbox: [alert(a.person)] });
        continue;
      }
      if (a.recovered) {
        const open = (await d.store("groups", { base: a.key })).filter((g2) => !g2.quiet);
        await save({ groups: open.map((g2) => ({ key: g2.key, quiet: true })) });
        continue;
      }
      const answered = (await d.store("seen", { key: "acknowledged" }))?.list ?? [];
      const own = d.bot && a.source === "datadog" && a.environment === "staging" && a.message ? s.settings.staging_channel : null;
      const m = talks && !own ? messageOf(a.key, at, chat ??= await heardIn(d, d.bot, s.settings).catch((e) => {
        d.log(`The chat cannot be read: ${e.message}`);
        return [];
      }), answered) : void 0;
      if (talks && !own && !m && tries < 4) {
        await d.store("later", { id: id2 });
        continue;
      }
      const says = m && wordsOf(m.text) || (a.message ?? "").replace(/https?:\S+/gi, "").replace(/\s+/g, " ").trim().slice(0, 1e3) || a.text, was = await d.store("seen", { key: `${a.key}|${sameness(says)}`.slice(0, 300) }), old = was?.ticket ? await d.clickup.task(was.ticket) : null;
      const g = join(a, says, was, !!was?.ticket && (!old || old.archived === true || old.status?.type === "closed" || old.status?.type === "done"), now);
      await save({ groups: [g], ...m && { seen: { key: "acknowledged", list: [...answered, m.id].slice(-200) }, outbox: [{ ticket: THREAD + m.id, what: { do: "reply", message: m.id, text: noted(g) } }] }, ...own && { outbox: [{ ticket: `${THREAD}alarm-${id2}`, what: { do: "post", channel: own, text: posted(a, g) } }] } });
    } catch (e) {
      d.log(`An alarm waits: ${e.message}`);
      await d.store("later", { id: id2 });
    }
  }
}
var inTriage = async (d, list2) => d.triage((await d.clickup.list(list2)).map(readTicket).map((t) => ({ ticket: t.id, ref: t.ref, title: t.title.slice(0, 200), project: t.project, kind: t.kind, url: t.url, since: t.since })));
async function start(d, holder, a, was, settings) {
  const key = `showrun_${[...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("")}`, report = { address: String(settings.address).replace(/\/dispatch$/, ""), key };
  const project = () => a.claim.project, first = await pack([{ do: "ticket", ticket: a.ticket, status: "Starting", engineer: a.engineer, fields: a.fields, events: a.events }], project, () => was);
  if (!(await d.store("save", { holder, claim: a.claim, sender: await sha256(key), ...first })).saved) return false;
  await deliver(d, settings, a.ticket);
  const r = d.routine(a.route);
  let answer;
  if (!r) answer = { status: 404 };
  else try {
    const x = await d.http(r.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6e4), headers: { authorization: `Bearer ${r.key}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01" }, body: JSON.stringify({ text: JSON.stringify({ ...JSON.parse(a.text), report }) }) });
    answer = { status: x.status, body: await x.text() };
  } catch {
    answer = { failed: true };
  }
  await d.store("save", await pack(launched(a.claim, answer, iso2(d)), project, () => was));
  await deliver(d, settings, a.ticket);
  return "status" in answer && answer.status === 429;
}
var noKey = (d, e, projects2, environments) => [...new Set(projects2.filter((p) => e.projects.includes(p.id)).map((p) => machineOf(p, void 0, environments)))].filter((m) => !!m && !d.routine(`${e.id}:${m}`));
async function assign(d, holder, settings, began) {
  const list2 = await d.clickup.list(settings.delivery_list), engineers = (await d.clickup.list(settings.capacity_list)).map(readEngineer).filter((e) => e.id);
  const s = await d.store("read", { full: true, tickets: list2.map((t) => String(t.id)) }), claims = s.claims, busy = new Set(claims.filter((c) => c.state !== "released").map((c) => c.ticket)), waiting = new Set(s.waiting);
  for (const id2 of busy) if (!list2.some((t) => String(t.id) === id2)) {
    const t = await d.clickup.task(id2);
    if (t) list2.push(t);
    else await tellOnce(d, `gone|${id2}`, `The ticket ${claims.find((c) => c.ticket === id2).ref} is gone from ClickUp, but its session holds a place. A person has to look`);
  }
  const raw = new Map(list2.map((t) => [String(t.id), t])), tickets = list2.map(readTicket).map((t) => settings.automatic && !busy.has(t.id) ? unasked(t) : t).filter((t) => !waiting.has(t.id) && (t.command || busy.has(t.id)));
  const projects2 = s.projects.map((p) => ({ id: p.project, repos: [p.repo], base: p.base, profile: p.profile, tests: p.tests, atOnce: p.at_once, ...p.environment && { environment: p.environment }, ...p.engineers && { engineers: p.engineers } }));
  await d.seats(engineers.map((e) => ({ ...e, missing: noKey(d, e, projects2, settings.environments) }))).catch((e) => d.log(`The list of seats was not written: ${e.message}`));
  const of = (id2) => tickets.find((t) => t.id === id2), project = (id2) => of(id2)?.project ?? claims.find((c) => c.ticket === id2)?.project, was = (id2) => of(id2)?.unasked ? void 0 : of(id2)?.command;
  const actions = plan({ now: iso2(d), workspace: settings.workspace, tickets, engineers, claims, projects: projects2, environments: settings.environments, lessons: s.lessons, all: list2.map(readTicket) });
  for (const a of actions) {
    if (a.do === "launch") {
      if (d.now() - began > BUDGET) return true;
      if (await start(d, holder, a, was(a.ticket), settings)) return assign(d, holder, settings, began);
      continue;
    }
    if (a.do === "alert") {
      await tellOnce(d, `waiting|${a.ticket}`, a.reason);
      continue;
    }
    if (a.do === "ticket" && !a.events.length && !differences(raw.get(a.ticket), { ...a, was: was(a.ticket) }).writes.length) continue;
    await d.store("save", { holder, ...await pack([a], project, was) });
  }
  await deliver(d, settings);
  return false;
}
async function wake(d) {
  const holder = crypto.randomUUID(), began = d.now();
  if (!(await d.store("turn", { holder, seconds: LEASE })).mine) return;
  let leave = false, failed = false;
  do {
    try {
      const s = await d.store("read");
      if (!s.settings) {
        d.log("The factory has no settings yet");
        leave = true;
      } else {
        await deliver(d, s.settings);
        await alarms(d, holder, s);
        await deliver(d, s.settings);
        await sort(d, holder, s).catch((e) => d.log(`The alarms wait for a look: ${e.message}`));
        await deliver(d, s.settings);
        if (s.settings.triage_list) await inTriage(d, s.settings.triage_list).catch((e) => d.log(`Triage was not shown: ${e.message}`));
        if (s.settings.enabled) leave = failed = await assign(d, holder, s.settings, began);
      }
    } catch (e) {
      d.log(`Stopped: ${e.message}`);
      leave = failed = true;
    }
    if (d.now() - began > BUDGET) leave = true;
  } while ((await d.store("rest", { holder, leave, failed })).again);
}
async function about(d, run, project) {
  const s = await d.store("read", { run }), claim = s.claims.find((c) => c.key === run && c.project === project);
  if (!claim) return null;
  const raw = await d.clickup.task(claim.ticket);
  return { s, claim, claims: s.claims, tickets: raw ? [readTicket(raw)] : [] };
}
async function answerSession(d, project, b) {
  const x = await about(d, String(b.run ?? ""), project);
  if (!x) return { go: false, command: "Stop", reason: "This run is no longer valid" };
  const { claim, claims, tickets, s } = x, t = tickets[0], now = iso2(d), actions = [];
  if (t) {
    const learned = b.learned && claim.state !== "released" ? learn(s.lessons[claim.project] ?? [], b.learned, claim.key, claim.ref, now) : null, corrections = Math.max(t.corrections, Math.trunc(Math.min(Number(b.corrections) || 0, 99)));
    if (learned) actions.push({ do: "lessons", project: claim.project, list: learned });
    const repo = s.projects.find((p) => p.project === claim.project)?.repo;
    if (typeof b.opened === "string" && b.opened.toLowerCase().startsWith(`https://github.com/${repo}/pull/`.toLowerCase())) actions.push(...news(claim, "production-pr", { production: b.opened }, now));
    if (b.blocked) actions.push(...news(claim, "blocked", { reason: String(b.blocked), corrections }, now));
    else if (corrections > t.corrections && claim.state !== "released") actions.push({ do: "ticket", ticket: t.id, fields: { Corrections: corrections }, events: [] });
    if (actions.length) await d.store("save", await pack(actions, () => claim.project, () => t.command));
  }
  return checkpoint(claim.key, tickets, claims);
}
var ours = (pr, x) => pr.base?.repo?.private === true || ["OWNER", "MEMBER", "COLLABORATOR"].includes(x?.author_association);
async function takeRequest(d, p, what, pr, review) {
  const x = await about(d, String(note(pr.body, "run")?.run ?? ""), p.project), url2 = String(pr.html_url), now = iso2(d);
  if (!x) return false;
  const c = x.claim, t = x.tickets[0], toStaging = pr.base?.ref === p.staging && pr.head.ref === `${c.branch}-staging`, toProduction = pr.base?.ref === p.base && pr.head.ref === c.branch;
  let actions = [];
  if (toStaging && what === "closed" && pr.merged) actions = t?.status === "Needs attention" ? [{ do: "ticket", ticket: c.ticket, fields: { "Staging request": url2 }, events: [] }] : news(c, "staging", { staging: url2 }, now);
  if (toProduction && what === "opened") actions = news(c, "production-pr", { production: url2, revision: pr.head.sha }, now);
  if (toProduction && t && what === "closed") actions = pr.merged ? merged(c, t, x.claims, now) : declined(c, t, x.claims, { production: url2, said: pr.comments + pr.review_comments > 0 }, now);
  if (toProduction && t && what === "review" && review?.body?.trim() && review.state !== "approved" && ours(pr, review)) actions = [{ do: "ticket", ticket: t.id, fields: { "Returned because": `See ${url2}` }, events: [] }];
  if (actions.length) await d.store("save", await pack(actions, () => c.project, () => t?.command));
  return actions.length > 0;
}
async function outside(d, project, branch, messages) {
  const s = await d.store("read"), hit = s.claims.filter((c) => c.project === project && c.state !== "released" && messages.some((m) => new RegExp(`(^|[^A-Za-z0-9])${c.ref.replace(/[^A-Za-z0-9-]/g, "")}([^A-Za-z0-9]|$)`, "i").test(m)));
  for (const c of hit) {
    if (field(await d.clickup.task(c.ticket), "Production request")) continue;
    const reason = `Its work reached ${branch} without a production request of the factory. Look at that branch and at the session before anything else goes on`;
    await d.store("save", { ...await pack([{ do: "ticket", ticket: c.ticket, status: "Needs attention", reason, events: [] }], () => c.project, () => void 0) });
    await d.store("save", { outbox: [alert(`${c.ref}: ${reason}`)] });
  }
  return hit.length;
}

// automation/server/handler.ts
var reply = (status, body = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
var CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "POST", "access-control-max-age": "3600" };
var hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function signed(body, given2, secret2) {
  if (!secret2 || !given2?.startsWith("sha256=")) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret2), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), want = hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body)));
  return await sha256(want) === await sha256(given2.slice(7));
}
var known = (url2) => /\/dispatch\/(desk|github|clickup|wake|check|keys|found|sorted|alarm(\/[A-Za-z0-9_-]{32,128})?)\/?$/.test(new URL(url2).pathname);
var parse2 = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return void 0;
  }
};
async function confirmed(d, b) {
  if (b?.Type !== "SubscriptionConfirmation" || !/^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com\/\?Action=ConfirmSubscription&[\w=&%:.-]+$/.test(String(b.SubscribeURL))) return false;
  try {
    const r = await d.http(b.SubscribeURL, { redirect: "error", signal: AbortSignal.timeout(15e3) });
    await r.body?.cancel();
    if (r.ok) return true;
    d.log(`AWS did not confirm: ${r.status}`);
  } catch {
    d.log("AWS did not confirm: no answer");
  }
  return false;
}
async function handle(req, d, set) {
  const url2 = new URL(req.url), path = /\/dispatch(\/.*)?$/.exec(url2.pathname)?.[1]?.replace(/\/$/, "") ?? "/", soon = () => set.later(wake(d).catch((e) => d.log(`Stopped: ${e.message}`)));
  if (path === "/desk" && req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const heard = (kind2) => set.heard && set.later(set.heard(kind2).catch(() => {
  }));
  try {
    const text3 = req.method === "POST" ? await readBody(req) ?? "" : "";
    if (path === "/desk") {
      const b = req.method === "POST" ? parse2(text3) : void 0, a = b && typeof b === "object" && set.desk ? await desk(set.desk, /^Bearer (\S{20,4096})$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "", b) : { status: 400, body: { error: "That is not understood" } };
      const r = reply(a.status, a.body);
      for (const [k, v] of Object.entries(CORS)) r.headers.set(k, v);
      return r;
    }
    if (path === "/github") {
      if (req.method !== "POST" || !await signed(text3, req.headers.get("x-hub-signature-256"), set.githubSecret)) return reply(403);
      heard("github-hook");
      return await github2(d, req.headers.get("x-github-event") ?? "", parse2(text3), soon);
    }
    if (path === "/clickup") {
      if (req.method !== "POST" || !await signed(text3, `sha256=${req.headers.get("x-signature") ?? ""}`, set.clickupSecret)) return reply(403);
      heard("clickup-hook");
      soon();
      return reply(202);
    }
    const aws = /^\/alarm\/([A-Za-z0-9_-]{32,128})$/.exec(path)?.[1], key = aws ?? /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.headers.get("authorization") ?? "")?.[1], who = key ? await d.store("who", { hash: await sha256(key) }) : {};
    const own = (b) => !who.run || who.run === b?.run;
    if (path === "/wake" && req.method === "POST" && (who.door === "clickup" || who.door === "clock")) {
      soon();
      if (who.door === "clock" && set.sweep) set.later(set.sweep().catch(() => d.log("GitHub did not take an access back: no answer")));
      return reply(202);
    }
    if ((path === "/alarm" || aws) && req.method === "POST" && who.door === "alarm") {
      const alarm = parse2(text3);
      if (alarm === void 0) return reply(400);
      heard(`alarm:${await sha256(key)}`);
      const from = senderOf(alarm), sure = !!aws && await confirmed(d, alarm);
      if (from && set.subscribed && (from.heard || from.gone || sure)) set.later(set.subscribed(from).catch(() => {
      }));
      if (sure || from?.gone) return reply(200);
      await d.store("alarm", { alarm });
      soon();
      return reply(202);
    }
    if (path === "/check" && req.method === "POST" && who.door === "claude") {
      const b = parse2(text3);
      if (!b || typeof b !== "object") return reply(400);
      if (!own(b)) return reply(403);
      const a = await answerSession(d, who.project, b);
      soon();
      return reply(200, a);
    }
    if (path === "/keys" && req.method === "POST" && who.door === "claude") {
      const b = parse2(text3), k = who.run && own(b) && await set.sessionKeys?.(who.project, String(b?.run ?? ""));
      return k ? reply(200, k) : reply(403);
    }
    if (path === "/found" && req.method === "POST" && who.door === "claude" && !who.run) {
      if (!await found(d, who.project, parse2(text3))) return reply(400);
      soon();
      return reply(200);
    }
    if (path === "/sorted" && req.method === "POST" && who.door === "sort") {
      if (!await sorted(d, parse2(text3))) return reply(400);
      soon();
      return reply(200);
    }
    return reply(403);
  } catch (e) {
    d.log(`Not answered: ${e.message}`);
    return reply(503, { error: "Try again" });
  }
}
async function github2(d, event, b, soon) {
  const p = b?.repository?.full_name ? await d.store("project", { repo: b.repository.full_name }) : {};
  if (!p.project || !p.enabled) return reply(202);
  const pr = b.pull_request, what = event === "pull_request" && (b.action === "opened" || b.action === "closed") ? b.action : event === "pull_request_review" && b.action === "submitted" ? "review" : "";
  if (what && pr?.head?.repo?.full_name === b.repository.full_name && await takeRequest(d, p, what, pr, b.review)) soon();
  if (event === "push" && b.ref === `refs/heads/${p.base}` && !b.deleted && await outside(d, p.project, p.base, (b.commits ?? []).map((c) => String(c.message)))) soon();
  return reply(202);
}

// automation/server/outward.ts
var routine = (keys, at = "https://api.anthropic.com") => (route) => {
  const m = /^(trig_[A-Za-z0-9_-]+)\s+(\S+)$/.exec(keys[`routine:${route}`]?.trim() ?? "");
  return m ? { url: `${at}/v1/claude_code/routines/${m[1]}/fire`, key: m[2] } : void 0;
};

// automation/server/supabase.ts
var env = (n) => Deno.env.get(n);
var call = rpc(env);
var http = fetch.bind(globalThis);
var log = (s) => console.log(s);
var later = (p) => EdgeRuntime.waitUntil(p);
var store = (p_do, p = {}) => call("factory_store", { p_do, p });
Deno.serve(async (r) => {
  let keys = {};
  if (r.method === "POST" && known(r.url)) try {
    keys = await call("factory_keys", {});
  } catch {
    return new Response('{"error":"Try again"}', { status: 503, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  }
  const deps = { store, seats: (p) => call("factory_seats", { p }), triage: (p) => call("factory_triage", { p }), pressed: (p) => call("factory_pressed", { p }), clickup: clickup(keys["clickup:"] ?? "", http), http, now: Date.now, log, routine: routine(keys), ...keys["clickup-bot:"] && { bot: clickup(keys["clickup-bot:"], http) } };
  const left = (p_gone = null) => call("factory_left_over", { p_gone });
  return handle(r, deps, {
    githubSecret: keys["github-hook:"],
    clickupSecret: keys["clickup-hook:"],
    later,
    heard: (kind2) => call("factory_heard", { p_kind: kind2 }),
    subscribed: (p) => call("factory_subscribed", { p }),
    sessionKeys: (p_project, p_run) => call("factory_session_keys", { p_project, p_run }),
    sweep: () => sweep({ keys, http, log, left }),
    desk: { left, sign: (p_user, p_org, p_do, p = {}) => call("factory_sign_in", { p_user, p_org, p_do, p }), person: person(env), ask: (p_user, p_org, p_do, p = {}) => call("factory_desk", { p_user, p_org, p_do, p }), keys, http, log, address: `${env("SUPABASE_URL")}/functions/v1` }
  });
});
