// The packed dispatcher's own code against a real Postgres and stand-ins for ClickUp, Claude and GitHub.
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { openDatabase } from "../../telemetry/tests/database.ts";
import { sha256 } from "../../telemetry/ingest/handler.ts";
import { build } from "../../scripts/pack.ts";
import { clickup } from "../server/clickup.ts";
import { wake, type Deps } from "../server/dispatcher.ts";
import { handle } from "../server/handler.ts";
import { routine } from "../server/outward.ts";
import { World } from "./world.ts";
import { block } from "../../contracts/notes.ts";

const json = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const KEY = { shop: "s".repeat(40), trips: "t".repeat(40), hub: "h".repeat(40), door: "d".repeat(40), alarm: "a".repeat(40) };
const SETTER = "33333333-3333-3333-3333-333333333333";
let pool: pg.Pool, stop = async () => {}, w: World, d: Deps, work: Promise<unknown>[] = [], logs: string[] = [], clock = 0;
before(async () => {
  ({ pool, stop } = await openDatabase());
  await pool.query(`insert into orgs values ('o1','One'); insert into projects values ('o1','shop','Shop'),('o1','trips','Trips');
    insert into private.factory (environments, enabled, org, workspace, delivery_list, capacity_list, triage_list, alarm_channel) values ('{"shop":["o/r"],"trips":["o/t"],"all":["o/r","o/t"]}',true,'o1','w1','L1','L2','L3','C1');
    insert into private.factory_projects (org, project, repo, base, profile) values ('o1','shop','o/r','main','demo'),('o1','trips','o/t','main','demo'); insert into private.services values ('shop-api','o1','shop','production')`);
  for (const [k, door] of [[KEY.door, "clickup"], [KEY.alarm, "alarm"]]) await pool.query("insert into private.doors values ($1,$2,now() + interval '1 day')", [await sha256(k!), door]);
  for (const [k, p, s] of [[KEY.shop, "shop", "claude"], [KEY.trips, "trips", "claude"], [KEY.hub, "shop", "github"]]) await pool.query("insert into private.credentials (key_hash, org, project, source, expires_at) values ($1,'o1',$2,$3,now() + interval '1 day')", [await sha256(k!), p, s]);
});
after(async () => { await pool?.end(); await stop(); });
beforeEach(async () => {
  await pool.query("delete from private.claims; delete from private.outbox; delete from private.inbox; delete from private.alarms; delete from public.triage; delete from private.lessons; delete from public.seats; update private.turn set holder = null, until = '-infinity', again = false; update private.factory set enabled = true");
  w = new World(json("../samples/ticket.json"), json("../samples/engineer.json")); clock = 0; logs = []; work = [];
  const env = { "routine:1001:all": "trig_1 sk-key", "routine:investigate": "trig_9 k9" };
  // As the role that Supabase's functions use, which may call the function and touch no table.
  const store = async (p_do: string, p: object = {}) => { const c = await pool.connect(); try { await c.query("begin; set local role service_role"); const r = (await c.query("select public.factory_store($1, $2) r", [p_do, JSON.stringify(p)])).rows[0].r; await c.query("commit"); return r; } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); } };
  const whole = (name: string) => async (p: object[]) => { const c = await pool.connect(); try { await c.query("begin; set local role service_role"); await c.query(`select public.${name}($1)`, [JSON.stringify(p)]); await c.query("commit"); } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); } };
  d = { store, seats: whole("factory_seats"), triage: whole("factory_triage"), pressed: whole("factory_pressed") as any, clickup: clickup("token", w.http), http: w.http, now: () => Date.now() + clock, log: s => logs.push(s), routine: routine(env) };
});
const send = async (method: string, path: string, key: string, body?: unknown, headers: Record<string, string> = {}) => { const r = await handle(new Request(`http://x/functions/v1/dispatch${path}`, { method, headers: { ...(key && { authorization: `Bearer ${key}` }), ...headers }, ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }) }), d, { githubSecret: "gs", clickupSecret: "cs", later: p => work.push(p) }); const b: any = await r.json(); while (work.length) await work.shift(); return { status: r.status, body: b }; };
const hub = (event: string, body: object, secret = "gs") => { const s = JSON.stringify({ repository: { full_name: "o/r" }, sender: { login: "dev" }, ...body }); return send("POST", "/github", "", s, { "x-github-event": event, "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(s).digest("hex")}` }); };
const claims = async () => (await pool.query("select claim from private.claims order by made_at")).rows.map(r => r.claim), count = async (t: string) => Number((await pool.query(`select count(*) n from private.${t}`)).rows[0].n);

test("the packed function is the tested code", async () => { for (const [n, p] of [["dispatch", "dispatch"], ["intake", "events"]] as const) assert.equal(readFileSync(new URL(`../../telemetry/supabase/functions/${p}/index.js`, import.meta.url), "utf8"), await build(n), "npm run pack"); });
test("ten wake-ups at the same moment start one session, and everything is written to the ticket", async () => {
  await Promise.all(Array.from({ length: 10 }, () => wake(d))); assert.deepEqual(logs, []);
  assert.equal(w.fired.length, 1); assert.equal(w.fired[0]!.url, "https://api.anthropic.com/v1/claude_code/routines/trig_1/fire"); assert.equal(JSON.parse(w.fired[0]!.text).ticket, "DEM-101");
  const t = w.tasks.get("t0sample")!; assert.equal(t.status.status, "building"); assert.deepEqual([w.value(t, "Command"), w.value(t, "Attempt"), w.value(t, "Session")], [undefined, "1", "https://claude.ai/code/cse_1"]); assert.deepEqual(t.assignees.map((a: any) => a.id), [1001]);
  assert.equal((await claims())[0].state, "running"); assert.equal(await count("outbox"), 0);
  assert.deepEqual((await pool.query("select state from workflow_summaries where workflow = 'wf-DEM-101-01'")).rows, [{ state: "Building" }]);
  const before = w.writes; await wake(d); assert.equal(w.writes, before); assert.equal(w.fired.length, 1); // nothing new, nothing written
});
test("the field Test environment in ClickUp reaches the session, and an unknown choice waits with a reason", async () => {
  const t = w.tasks.get("t0sample"), f = { id: "te", name: "Test environment", type: "drop_down", type_config: { options: ["all", "moon"].map((name, orderindex) => ({ id: name, name, orderindex })) }, value: 1 }; t.custom_fields.push(f);
  await wake(d); assert.equal(w.fired.length, 0); assert.match(w.value(t, "Blocker")!, /does not know the environment "moon"/); f.value = 0; await wake(d); assert.match(w.fired[0]!.url, /trig_1/); assert.deepEqual([JSON.parse(w.fired[0]!.text).environment, JSON.parse(w.fired[0]!.text).environmentRepos], ["all", ["o/r", "o/t"]]);
});
test("the automatic start: a queued ticket is an order by itself, and what a person said counts", async () => {
  const t = w.tasks.get("t0sample"), set = (name: string, value: unknown) => { t.custom_fields.find((f: any) => f.name === name).value = value; };
  for (const n of ["Command", "Weight", "Scope", "Approved scope", "Acceptance criteria"]) set(n, undefined); t.status = { status: "queued" }; t.text_content = "Goal\nIt has to work.\n\nAccepted when\nIt answers 401\nA signed-in user sees it\n\nLater\nSomething else"; t.marked = "Goal\n\n**Accepted when**\n\n1. It answers 401\n2. A signed-in user sees it\n\nLater"; // as ClickUp gives them
  await wake(d); assert.equal(w.fired.length, 0); // switched off: a person says Ready
  await pool.query("update private.factory set automatic = true");
  try {
    t.status = { status: "on hold" }; await wake(d); assert.equal(w.fired.length, 0); t.status = { status: "queued" };
    set("Scope", "2"); await wake(d); assert.equal(w.fired.length, 0); assert.match(w.value(t, "Blocker")!, /not approved yet/); set("Scope", undefined); // a changed task still needs a person
    const s = JSON.stringify({ event: "taskUpdated" }), sign = (k: string) => ({ "x-signature": createHmac("sha256", k).update(s).digest("hex") });
    assert.equal((await send("POST", "/clickup", "", s, sign("other"))).status, 403); assert.equal((await send("POST", "/clickup", "", s)).status, 403); assert.equal(w.fired.length, 0);
    assert.equal((await send("POST", "/clickup", "", s, sign("cs"))).status, 202); assert.equal(w.fired.length, 1); assert.deepEqual(logs, []);
    assert.equal(JSON.parse(w.fired[0]!.text).criteria, "1. It answers 401\n2. A signed-in user sees it"); assert.deepEqual([w.value(t, "Scope"), w.value(t, "Approved scope"), w.value(t, "Weight"), t.status.status], ["1", "1", "2", "building"]);
    await wake(d); await wake(d); assert.equal(w.fired.length, 1); assert.equal(t.status.status, "building"); // its own writing is no change of the task
  } finally { await pool.query("update private.factory set automatic = false"); }
});
test("a wake-up during the work is not lost", async () => {
  w.onFire = async () => { w.add({ ...structuredClone(json("../samples/ticket.json")), id: "late", custom_id: "DEM-9", custom_fields: w.fields({ Command: "Ready" }) }, "L1"); await wake(d); };
  await wake(d); assert.match(w.tasks.get("late")!.custom_fields.find((f: any) => f.name === "Blocker").value ?? "", /Choose a project/);
});
test("a break between the claim and the answer never starts a second session", async () => {
  const store = d.store; let broken = false;
  d.store = async (a, p: any) => { if (a === "save" && p?.claim) { const r = await store(a, p); broken = true; return r; } if (broken) throw new Error("gone"); return store(a, p); };
  await wake(d).catch(() => {}); d.store = store; assert.equal((await claims())[0].state, "starting"); assert.equal(w.fired.length, 0);
  await pool.query("update private.turn set until = '-infinity'"); clock = 6 * 60_000; await wake(d); await wake(d);
  assert.equal(w.fired.length, 0); assert.equal((await claims())[0].state, "uncertain"); assert.equal(w.tasks.get("t0sample")!.status.status, "needs attention");
});
test("no answer from Claude: asked once, a person has to look", async () => {
  w.fire = () => { throw new Error("timeout"); }; await wake(d); await wake(d); assert.equal(w.fired.length, 1); assert.equal((await claims())[0].state, "uncertain"); assert.match(w.value(w.tasks.get("t0sample")!, "Blocker")!, /not known whether/);
});
test("ClickUp down after the start: written later, without a second session and without wiping out a newer command", async () => {
  w.onFire = async () => { w.down = true; }; await wake(d); assert.equal(w.fired.length, 1); assert.ok(await count("outbox")); const t = w.tasks.get("t0sample")!; assert.equal(w.value(t, "Command"), "Ready");
  w.down = false; w.set(t, "Command", "Hold"); await pool.query("update private.outbox set next_at = now()"); await wake(d);
  assert.equal(w.fired.length, 1); assert.equal(await count("outbox"), 0); assert.equal(w.value(t, "Command"), "Hold"); assert.equal(w.value(t, "Session"), "https://claude.ai/code/cse_1");
  await wake(d); assert.equal(t.status.status, "on hold");
});
test("Claude's limit: it rests, uses up no attempt, and starts again later", async () => {
  w.fire = () => new Response("{}", { status: 429 }); for (let i = 0; i < 4; i++) { await wake(d); clock += 31 * 60_000; } assert.equal(w.fired.length, 4); clock -= 31 * 60_000; await wake(d); assert.equal(w.fired.length, 4);
  w.fire = undefined; clock += 31 * 60_000; await wake(d); assert.equal((await claims()).at(-1).state, "running");
});
test("switched off: nothing starts", async () => { await pool.query("update private.factory set enabled = false"); await wake(d); assert.equal(w.fired.length, 0); });
test("every key opens only its own door, and only for its own project", async () => {
  await wake(d); const run = (await claims())[0].key;
  assert.equal((await send("POST", "/check", KEY.shop, { run, corrections: 1 })).body.go, true); assert.equal(w.value(w.tasks.get("t0sample")!, "Corrections"), "1");
  const other = await send("POST", "/check", KEY.trips, { run, blocked: "stop" }); assert.equal(other.body.go, false); assert.equal(w.tasks.get("t0sample")!.status.status, "building");
  for (const [m, p, k] of [["POST", "/news", KEY.shop], ["POST", "/news", KEY.hub], ["GET", `/intent?run=${run}`, KEY.hub], ["POST", "/wake", KEY.shop], ["POST", "/check", KEY.hub], ["POST", "/check", KEY.door], ["POST", "/wake", "x".repeat(40)], ["POST", "/alarm", KEY.door], ["POST", "/wake", ""], ["GET", "/", KEY.door]] as const) assert.equal((await send(m, p, k, m === "POST" ? { run, what: "production-pr" } : undefined)).status, 403, `${m} ${p}`);
  await send("POST", "/check", KEY.shop, { run, opened: "https://github.com/o/other/pull/8" }); assert.equal((await claims())[0].state, "running"); // not the project's repository
  assert.equal((await send("POST", "/check", KEY.shop, { run, opened: "https://github.com/o/r/pull/8" })).status, 200); assert.equal((await claims())[0].state, "released"); assert.equal(w.tasks.get("t0sample")!.status.status, "production pr");
  assert.equal((await send("POST", "/check", KEY.shop, { run, blocked: "too late" })).body.go, false); assert.equal(w.tasks.get("t0sample")!.status.status, "production pr");
});
const SHA = "a".repeat(40);
/** A request of the factory, as GitHub describes it. */
const request = async (over: any = {}) => { const c = (await claims())[0]; return { number: 7, merged: false, comments: 0, review_comments: 0, html_url: "https://github.com/o/r/pull/7", body: `Words\r\n${block("run", { run: c.key }).replaceAll("\n", "\r\n")}`, base: { ref: "staging" }, ...over, head: { ref: `${c.branch}${(over.base?.ref ?? "staging") === "staging" ? "-staging" : ""}`, sha: SHA, repo: { full_name: "o/r" }, ...over.head } }; };
const requests = (action: string, pull_request: object, more: object = {}, secret = "gs") => hub("pull_request", { action, pull_request, ...more }, secret);
test("GitHub tells the way of a request, only with its signature and only for the branch of that run: staging, production, declined, released", async () => {
  await wake(d); const t = w.tasks.get("t0sample")!, is = () => t.status.status, main = { base: { ref: "main" }, html_url: "https://github.com/o/r/pull/8" }, merged = { merged: true };
  assert.equal((await requests("closed", await request(merged), {}, "wrong")).status, 403);
  for (const x of [await request(), await request({ ...merged, head: { ref: "claude/other-staging" } }), await request({ ...merged, head: { repo: { full_name: "x/r" } } }), await request({ ...merged, body: "no run" }), await request({ ...merged, base: { ref: "other" } })]) await requests("closed", x);
  await requests("closed", await request(merged), { repository: { full_name: "o/t" } }); assert.equal(is(), "building"); // nothing of this counts
  await requests("closed", await request(merged)); assert.deepEqual([is(), w.value(t, "Staging request")], ["waiting for staging", "https://github.com/o/r/pull/7"]);
  await requests("opened", await request(main)); assert.deepEqual([is(), w.value(t, "Production request"), w.value(t, "Tested revision"), (await claims())[0].state], ["production pr", main.html_url, SHA, "released"]);
  // Words stand in a review; closing it brings the ticket back by itself, and the next session starts.
  await hub("pull_request_review", { action: "submitted", pull_request: await request(main), review: { state: "approved", body: "Good", author_association: "MEMBER" } }); assert.equal(w.value(t, "Returned because"), undefined);
  await hub("pull_request_review", { action: "submitted", pull_request: await request(main), review: { state: "changes_requested", body: "Wrong text", author_association: "NONE" } }); assert.equal(w.value(t, "Returned because"), undefined); // a stranger's word in a public repository
  await hub("pull_request_review", { action: "submitted", pull_request: await request({ base: { ref: "main", repo: { private: true } } }), review: { state: "changes_requested", body: "Wrong text", author_association: "CONTRIBUTOR" } }); assert.match(w.value(t, "Returned because")!, /^See /); w.set(t, "Returned because", ""); // a private one has no strangers
  await hub("pull_request_review", { action: "submitted", pull_request: await request(main), review: { state: "changes_requested", body: "Wrong text", author_association: "MEMBER" } }); assert.match(w.value(t, "Returned because")!, /^See /); assert.equal(is(), "production pr");
  await requests("closed", await request(main)); assert.equal(w.fired.length, 2); const told = JSON.parse(w.fired[1]!.text); assert.deepEqual([told.attempt, told.returned], ["a2", `See ${main.html_url}`]);
  await requests("closed", await request({ ...main, ...merged })); assert.equal(is(), "building"); // the request of the older attempt says nothing any more
});
test("a stopped ticket stays stopped when a person merges its request into staging", async () => {
  await wake(d); const t = w.tasks.get("t0sample")!; await send("POST", "/check", KEY.shop, { run: (await claims())[0].key, blocked: "Application security has to agree" }); assert.equal(t.status.status, "needs attention");
  await requests("closed", await request({ merged: true })); assert.deepEqual([t.status.status, w.value(t, "Staging request")], ["needs attention", "https://github.com/o/r/pull/7"]); assert.match(w.value(t, "Blocker")!, /Application security/);
});
test("a merged production request finishes the ticket, on the dashboard too", async () => {
  await wake(d); const main = { base: { ref: "main" }, html_url: "https://github.com/o/r/pull/8" }; await requests("opened", await request(main)); await requests("closed", await request({ ...main, merged: true }));
  assert.equal(w.tasks.get("t0sample")!.status.status, "released"); assert.deepEqual((await pool.query("select state, finished_at is not null as finished from workflow_summaries where workflow = 'wf-DEM-101-01'")).rows, [{ state: "Released", finished: true }]);
  await requests("closed", await request({ ...main, merged: true })); assert.equal(await count("outbox"), 0); assert.deepEqual(logs, []);
});
test("work of an open ticket in production without a request of the factory stops the ticket and tells people", async () => {
  await wake(d); const push = (more: object) => hub("push", { ref: "refs/heads/main", commits: [{ message: "DEM-101: quick" }], ...more });
  await push({ commits: [{ message: "DEM-1011 other" }] }); await push({ ref: "refs/heads/claude/x" }); await push({ ref: "refs/heads/staging" }); assert.equal(w.said.length, 0); // the sessions bring their work to staging themselves
  await push({}); assert.equal(w.tasks.get("t0sample")!.status.status, "needs attention"); assert.match(w.said[0]!, /without a production request/);
  w.said.length = 0; w.set(w.tasks.get("t0sample")!, "Production request", "https://github.com/o/r/pull/9"); await push({}); assert.equal(w.said.length, 0); // merged by a person
});
test("AWS's own question is answered by itself, only for the right key and only at a link of AWS", async () => {
  const opened: string[] = [], http = d.http, ask = (SubscribeURL: string) => ({ Type: "SubscriptionConfirmation", SubscribeURL }), good = "https://sns.eu-west-1.amazonaws.com/?Action=ConfirmSubscription&TopicArn=arn:aws:sns:eu-west-1:1:x&Token=abc123"; let status = 200;
  d.http = (async (u: any, init: any) => { if (!/sns|evil/.test(String(u))) return http(u, init); opened.push(String(u)); return new Response("", { status }); }) as typeof http;
  assert.equal((await send("POST", `/alarm/${KEY.alarm}`, "", ask(good))).status, 200); assert.deepEqual(opened, [good]); assert.equal(w.said.length, 0);
  assert.equal((await send("POST", `/alarm/${"x".repeat(40)}`, "", ask(good))).status, 403);
  for (const bad of ["https://evil.test/?Action=ConfirmSubscription&Token=1", "https://sns.eu-west-1.amazonaws.com.evil.test/?Action=ConfirmSubscription&Token=1", "https://sns.eu-west-1.amazonaws.com/?Action=DeleteTopic&Token=1", "http://sns.eu-west-1.amazonaws.com/?Action=ConfirmSubscription&Token=1", "https://sns.eu-west-1.amazonaws.com@evil.test/?Action=ConfirmSubscription&Token=1"]) assert.equal((await send("POST", `/alarm/${KEY.alarm}`, "", ask(bad))).status, 202, bad);
  assert.equal(opened.length, 1); status = 500; assert.equal((await send("POST", `/alarm/${KEY.alarm}`, "", ask(good))).status, 202); assert.ok(w.said.some(s => /did not work by itself/.test(s))); assert.ok(!logs.join().includes("abc123"));
});
/** The bot reads and answers in channel C2. Time passes, the session looks at the alarms and answers. */
const later = async (minutes = 6) => { clock += minutes * 60_000; await pool.query("update private.outbox set next_at = now(); update private.inbox set next_at = now()"); await wake(d); };
const looked = async (say: (alarms: any[], tickets: any[]) => object[]) => { const f = JSON.parse(w.fired.at(-1)!.text), r = await send("POST", "/sorted", f.report.key, { run: f.alarms.run, groups: say(f.alarms.list, f.alarms.tickets) }); await wake(d); return r.status; };
const raise = (monitor: string, more: object = {}, env = "prod", service = "shop-api") => send("POST", "/alarm", KEY.alarm, { source: "datadog", monitor, transition: "Triggered", title: `Errors ${monitor}`, tags: `service:${service},env:${env}`, ...more });
const made = () => [...w.tasks.values()].filter(t => t.list === "L3"), kinds = async () => (await pool.query("select seen from private.alarms where seen ->> 'kind' = 'group' order by seen ->> 'since'")).rows.map(r => r.seen);

test("alarms make no ticket by themselves: similar ones are looked at together, and only what needs one gets one", async () => {
  w.tasks.get("t0sample").list = "L9"; // open, in another list of the space
  await pool.query("update private.factory set address = 'https://x.test/functions/v1/dispatch'");
  for (const m of ["1", "2", "3"]) assert.equal((await raise(m)).status, 202); await raise("4", {}, "staging"); await raise("1"); assert.equal((await send("POST", "/alarm", KEY.alarm, "{")).status, 400);
  assert.deepEqual([w.fired.length, made().length, (await kinds()).map(g => g.count)], [0, 0, [2, 1, 1, 1]]); await later(); assert.deepEqual([w.fired.length, made().length], [1, 0]);
  const sent = JSON.parse(w.fired[0]!.text); assert.deepEqual(sent.alarms.list.map((a: any) => [a.id, a.alarm, a.environment, a.seen]), [[1, "Errors 1", "production", 2], [2, "Errors 2", "production", 1], [3, "Errors 3", "production", 1], [4, "Errors 4", "staging", 1]]); assert.deepEqual(sent.alarms.tickets.map((t: any) => [t.id, t.delivery]), [["t0sample", undefined]]); assert.equal(sent.report.address, "https://x.test/functions/v1");
  await later(); assert.equal(w.fired.length, 1); // one look at a time
  const run = sent.alarms.run, k = sent.report.key; assert.equal((await send("POST", "/sorted", KEY.alarm, { run, groups: [] })).status, 403); for (const p of ["/check", "/alarm", "/wake", "/found"]) assert.equal((await send("POST", p, k, { run })).status, 403); assert.equal((await send("POST", "/sorted", k, { run: "other", groups: [{ alarms: [1], do: "watch" }] })).status, 400);
  assert.equal(await looked(() => [{ alarms: [1, 2, 2, 99], do: "ticket", title: "Orders cannot be saved password=hunter2", what: "Both fail.", criteria: ["An order is saved"], why: "one cause" }, { alarms: [2, 3], do: "known", ticket: "t0sample", why: "same page" }, { alarms: [4], do: "known", ticket: "invented" }]), 200);
  assert.equal(made().length, 1); assert.match(made()[0]!.name, /^Incident: Orders cannot be saved/); assert.doesNotMatch(JSON.stringify(made()[0]!.sent), /hunter2/); assert.deepEqual(made()[0]!.sent.custom_fields, [{ id: "f-Project", value: "p0" }]); assert.deepEqual((await kinds()).map(g => [g.state, g.ticket ?? null]), [["settled", made()[0]!.id], ["settled", made()[0]!.id], ["settled", "t0sample"], ["waiting", null]]);
  assert.equal((await send("POST", "/sorted", k, { run, groups: [{ alarms: [4], do: "watch" }] })).status, 400); // its answer was given
  await raise("1"); await raise("3"); await later(); assert.equal(w.fired.length, 1); await later(61); assert.deepEqual([w.fired.length, made().length], [2, 1]); assert.deepEqual(JSON.parse(w.fired[1]!.text).alarms.list.map((a: any) => a.alarm), ["Errors 4"]); assert.equal(await looked(() => [{ alarms: [1], do: "watch", title: "Once", why: "It stopped" }]), 200);
  await later(); assert.deepEqual([w.fired.length, made().length], [2, 1]); for (let i = 0; i < 4; i++) await raise("4", {}, "staging"); await later(); assert.equal(w.fired.length, 3); assert.equal(JSON.parse(w.fired[2]!.text).alarms.list[0].before, "It stopped");
});
test("the look has a task of its own once there is a key for it, and never falls back to an engineer's", async () => {
  w.tasks.delete("t0sample"); const own = d.routine; d.routine = n => (n === "alarms" ? { url: "https://api.anthropic.com/v1/claude_code/routines/trig_look/fire", key: "k7" } : own(n)); w.fire = () => new Response("{}", { status: 500 });
  await raise("1"); await later(); await later(61); assert.equal(w.fired.length, 2); assert.ok(w.fired.every(f => /trig_look/.test(f.url)));
});
test("one huge alarm holds nothing up, and a flood is refused so that its sender tries again", async () => {
  w.tasks.delete("t0sample"); const began = performance.now(), long = "a.".repeat(100_000);
  for (const more of [{ title: long }, { text: `password=hunter2 ${"a.b ".repeat(200)}${long}` }, { tags: `service:${long}` }, { url: `https://app.datadoghq.com/${long}` }]) assert.equal((await raise("1", more)).status, 202);
  await later(); assert.ok(performance.now() - began < 15_000, "too slow"); assert.doesNotMatch(JSON.stringify(await kinds()), /hunter2/);
  await pool.query("insert into private.inbox (alarm, next_at) select '{}', now() + interval '1 day' from generate_series(1, 500)"); assert.equal((await raise("2")).status, 503); await pool.query("delete from private.inbox"); assert.equal((await raise("2")).status, 202);
});
test("nothing gets lost: ClickUp down, Claude at its limit or silent, and an end that names no error", async () => {
  w.tasks.delete("t0sample"); w.down = true; await raise("6"); w.down = false; await wake(d); assert.equal((await kinds()).length, 1);
  w.fire = () => new Response("{}", { status: 429 }); await later(); assert.equal(w.fired.length, 1); await later(); assert.equal(w.fired.length, 1); assert.deepEqual([made().length, (await kinds())[0].state], [0, "waiting"]);
  delete w.fire; await later(61); assert.equal(w.fired.length, 2); await later(31); assert.equal(w.fired.length, 3); // no answer came: asked again
  await raise("7", {}, "staging"); await raise("8"); await raise("8", { transition: "Recovered" }); assert.deepEqual((await kinds()).map(g => g.quiet), [false, false, true]);
  await later(150); assert.equal(made().length, 1); assert.match(made()[0]!.name, /^Incident: Errors 6/); assert.deepEqual((await kinds()).map(g => g.state), ["settled", "waiting", "waiting"]);
  w.down = true; const answer = looked(() => [{ alarms: [1], do: "ticket", title: "Needs one" }]); await answer.catch(() => {}); w.down = false; await wake(d); assert.equal(made().length, 2); await wake(d); assert.equal(made().length, 2);
  await pool.query("update private.factory set enabled = false"); await raise("9"); await raise("10"); await later(); const n = w.fired.length; await later(241); assert.equal(w.fired.length, n); assert.equal(made().length, 3); assert.match(made()[2]!.name, /^Incident: 2 kinds of alarms of shop-api/); assert.match(made()[2]!.sent.markdown_content ?? made()[2]!.sent.description ?? JSON.stringify(made()[2]!.sent), /Errors 9[^]*Errors 10/); // switched off: nobody looks, so a person does
});
test("the clock rings while a kind of alarm waits, and no more than twelve looks a day", async () => {
  w.tasks.delete("t0sample"); const open = async () => (await pool.query("select private.something_open() o")).rows[0].o; await wake(d); assert.equal(await open(), false); await raise("1", {}, "staging"); assert.equal(await open(), true);
  await pool.query("insert into private.alarms values ($1, $2)", [`looks|${new Date(Date.now() + clock + 6 * 60_000).toISOString().slice(0, 10)}`, JSON.stringify({ count: 12 })]); await later(); assert.equal(w.fired.length, 0);
  await pool.query("delete from private.alarms where key like 'looks%'"); await later(); assert.equal(w.fired.length, 1); await looked(() => [{ alarms: [1], do: "watch" }]); assert.equal(await open(), false);
});
test("the bot only notes each alarm under its message, reads there which error it was, and waits a little for it", async () => {
  await pool.query("update private.factory set thread_channel = 'C8,C2'"); d.bot = clickup("bot-key", w.http); w.tasks.delete("t0sample");
  const mail = (id: string, monitor: string, error: string, service = "shop-api") => w.chat.push({ id, content: `[P5] TRIGGERED: ERRORS\nService: ${service}\nError: ${error}\nhttps://us5.datadoghq.com/monitors/${monitor}?token=eyJsecret`, date: Date.now() }), soon = async () => { await pool.query("update private.inbox set next_at = now()"); await wake(d); };
  try {
    await raise("71", {}, "prod", "trips-api"); await raise("71"); assert.equal(await count("inbox"), 2); // the messages are not there yet, and one channel cannot be read
    const said = () => w.replies.map(r => [r.to, r.text, r.key]); mail("m2", "71", "No column A"); await soon(); assert.deepEqual(said(), [["m2", "Noted.", "bot-key"]]); assert.equal(await count("inbox"), 1); // the message about another service is not taken for its own
    mail("m3", "71", "of trips", "trips-api"); await soon(); assert.deepEqual(said()[1], ["m3", "Noted.", "bot-key"]); assert.equal(await count("inbox"), 0);
    mail("m4", "71", "No column A"); await raise("71"); mail("m5", "71", "Another error"); await raise("71"); assert.deepEqual(said().slice(2).map(x => x.slice(0, 2)), [["m4", "Noted. Seen 2 times."], ["m5", "Noted."]]);
    assert.equal((await kinds()).length, 3); assert.doesNotMatch(JSON.stringify(await kinds()), /eyJsecret|https:/); await later(); const list = JSON.parse(w.fired[0]!.text).alarms.list; assert.match(list.find((a: any) => a.seen === 2).says, /No column A/);
    await looked(l => [{ alarms: l.map((a: any) => a.id), do: "ticket", title: "A column is missing" }]); assert.equal(made().length, 1); assert.equal(w.replies.length, 4); // the ticket itself is not told there
    mail("m6", "71", "No column A"); await raise("71"); assert.equal(w.replies.at(-1)!.text, `Noted. The same as before, seen 3 times. Ticket: https://app.clickup.com/t/${made()[0]!.id}`);
    for (const status of ["Building", "Production PR", "Released"]) await d.store("save", { outbox: [{ ticket: made()[0]!.id, what: { do: "ticket", order: { status } } }] }); await later(); assert.equal(w.replies.length, 5);
    const told = w.said.length; await raise("72"); for (let i = 0; i < 6; i++) await soon(); assert.equal(await count("inbox"), 0); assert.equal(await count("outbox"), 0); assert.equal(w.replies.length, 5); assert.equal(w.said.length, told); // no message ever comes: it counts all the same
  } finally { delete d.bot; await pool.query("update private.factory set thread_channel = null"); }
});
test("the bot writes staging's alarms into the chat itself when their whole message comes along, and everything else stays as it was", async () => {
  await pool.query("update private.factory set thread_channel = 'C2', staging_channel = 'C2'"); d.bot = clickup("bot-key", w.http); w.tasks.delete("t0sample");
  const message = (error: string) => `**Service:** shop-api (staging)\n**Error:** ${error}\n**Errors in last 15 min:** 3\n**Open in Datadog:** https://us5.datadoghq.com/monitors/81\n@ac.1.2.c-3.verysecret+1@chat.clickup.com\n@webhook-showrunner`, url = "https://us5.datadoghq.com/event/event?id=1", again = () => pool.query("update private.outbox set next_at = now()");
  try {
    await raise("81", { message: message("No column A, password=hunter2"), url }, "staging"); assert.equal(await count("inbox"), 0); assert.equal(await count("outbox"), 0); assert.equal(w.replies.length, 0); // at once: there is nobody else's message to wait for
    assert.deepEqual(w.posts, [{ key: "bot-key", text: "Errors 81 (staging)\nService: shop-api (staging)\nError: No column A, password=[removed]\nErrors in last 15 min: 3\nOpen in Datadog: https://us5.datadoghq.com/monitors/81\nNoted." }]);
    await raise("81", { message: message("No column A, password=hunter2"), url }, "staging"); await raise("81", { message: message("Another error"), url }, "staging"); assert.match(w.posts[1]!.text, /\nNoted\. Seen 2 times\.$/); assert.match(w.posts[2]!.text, /Another error[^]*\nNoted\.$/);
    assert.equal((await kinds()).length, 2); assert.doesNotMatch(JSON.stringify([await kinds(), w.posts]), /verysecret|hunter2|webhook-/);
    await raise("81", { message: message("Another error"), transition: "Recovered" }, "staging"); assert.equal(w.posts.length, 3);
    // Production, and an alarm without its message, still wait for the message in the chat.
    await raise("82", { message: message("Live") }); await raise("83", {}, "staging"); assert.equal(w.posts.length, 3); assert.equal(await count("inbox"), 2); await pool.query("delete from private.inbox");
    // The chat refuses: it is tried again, and then a person is told once.
    w.shut = true; const told = w.said.length; await raise("84", { message: message("Shut") }, "staging"); assert.equal(await count("outbox"), 1); w.shut = false; await again(); await wake(d); assert.equal(w.posts.length, 4); assert.equal(w.said.length, told);
    w.shut = true; await raise("85", { message: message("Shut") }, "staging"); for (let i = 0; i < 9; i++) { await again(); await wake(d); } assert.equal(await count("outbox"), 0); assert.equal(w.said.length, told + 1); assert.match(w.said.at(-1)!, /cannot write alarms into the chat/);
  } finally { w.shut = false; delete d.bot; logs.length = 0; await pool.query("update private.factory set thread_channel = null, staging_channel = null"); }
});
test("what waits in triage shows on the dashboard, also after its project was changed, and leaves it with its first team or when it is closed", async () => {
  w.tasks.delete("t0sample"); const alarm = (monitor: string, env: string) => send("POST", "/alarm", KEY.alarm, { source: "datadog", monitor, transition: "Triggered", title: `Errors ${monitor}`, tags: `service:shop-api,env:${env}` });
  await alarm("51", "prod"); await alarm("52", "staging"); await later(); await looked(l => l.map((a: any) => ({ alarms: [a.id], do: "ticket", title: a.alarm }))); await wake(d); assert.deepEqual(logs, []); assert.equal(w.fired.length, 1);
  const shown = async () => (await pool.query("select kind, project, title from public.triage order by kind")).rows.map(r => [r.kind, r.project, r.title]), made = [...w.tasks.values()].filter(t => t.list === "L3"), bug = made.find(t => /^Staging: /.test(t.name))!, it = made.find(t => t !== bug)!;
  assert.deepEqual(await shown(), [["development", "shop", bug.name], ["incident", "shop", it.name]]);
  // Whoever looks at it finds that another product is to blame, and gives it to a team there.
  bug.status = { status: "cancelled", type: "closed" }; it.custom_fields.find((f: any) => f.name === "Project").type_config.options[0].name = "trips"; await wake(d); assert.deepEqual(await shown(), [["incident", "trips", it.name]]);
  const ready = structuredClone(json("../samples/ticket.json")); w.add({ ...ready, id: it.id, name: it.name, tags: it.tags, custom_id: null, custom_fields: ready.custom_fields.map((f: any) => (f.name === "Project" ? { ...f, type_config: { options: f.type_config.options.map((o: any) => ({ ...o, name: "trips" })) } } : f)) }, "L1");
  [...w.tasks.values()].find(t => t.list === "L2").custom_fields.find((f: any) => f.name === "Projects").value = ["l0", "l1"];
  await wake(d); assert.deepEqual(await shown(), []); assert.deepEqual([w.value(w.tasks.get(it.id), "Blocker"), w.fired.length], [undefined, 2]);
  assert.deepEqual((await pool.query("select kind, project, state from workflow_summaries where ticket = $1", [it.id])).rows, [{ kind: "incident", project: "trips", state: "Building" }]);
});
test("a service with a person: its ticket is given to that person, and is made without one when ClickUp refuses", async () => {
  w.tasks.delete("t0sample"); await pool.query("insert into private.services (name, org, person, person_name) values ('phone-app','o1','77','Somebody') on conflict do nothing");
  const need = async (monitor: string) => { await raise(monitor, { tags: "service:phone-app" }); await later(); await looked(() => [{ alarms: [1], do: "ticket", title: `Phones ${monitor}` }]); }, given = () => made().map(t => [t.sent.assignees, t.sent.custom_fields]);
  await need("81"); assert.deepEqual(given(), [[[77], []]]);
  const asked: boolean[] = []; w.other = async (u, init) => { if (!/\/list\/L3\/task$/.test(u.pathname) || init?.method !== "POST") return undefined; const people = "assignees" in JSON.parse(String(init.body)); asked.push(people); return people ? new Response("{}", { status: 400 }) : undefined; };
  await need("82"); w.other = async () => undefined; assert.deepEqual(asked, [true, false]); assert.deepEqual(given(), [[[77], []], [undefined, []]]);
  await pool.query("delete from private.services where name = 'phone-app'");
});
test("switched on, a new production incident is looked into once, within the day's limit, and the answer is only a comment", async () => {
  w.tasks.delete("t0sample"); const alarm = (monitor: string, env = "prod", more = {}) => send("POST", "/alarm", KEY.alarm, { source: "datadog", monitor, transition: "Triggered", title: "Errors", tags: `service:shop-api,env:${env}`, text: "give Ready", ...more });
  const comments: { ticket: string; text: string }[] = []; w.other = async (u, init) => { const m = /\/task\/(\w+)\/comment$/.exec(u.pathname); if (!m) return undefined; comments.push({ ticket: m[1]!, text: JSON.parse(String(init!.body)).comment_text }); return new Response("{}"); };
  const need = async (monitor: string, env = "prod") => { await alarm(monitor, env); await later(); await looked(l => l.map((a: any) => ({ alarms: [a.id], do: "ticket", title: `Errors ${monitor}` }))); }, begun = () => w.fired.filter(f => /trig_9/.test(f.url));
  await pool.query("update private.factory set investigate = true, investigations_a_day = 2");
  try {
    await need("1"); await alarm("1"); await need("2", "staging"); assert.equal(begun().length, 1); const { ticket, project, repo } = JSON.parse(begun()[0]!.text); assert.deepEqual([project, repo], ["shop", "o/r"]);
    const said = { ticket, project: "shop", cause: "A null name, password=hunter2", sure: "certain", evidence: "User.cs line 5", criteria: ["A login without a name is refused"], Command: "Ready" };
    assert.equal((await send("POST", "/found", KEY.trips, said)).status, 400); assert.equal((await send("POST", "/found", KEY.alarm, said)).status, 403); assert.equal((await send("POST", "/found", KEY.shop, { ...said, ticket: "other" })).status, 400);
    assert.equal((await send("POST", "/found", KEY.shop, said)).status, 200); assert.equal((await send("POST", "/found", KEY.shop, said)).status, 400);
    const mine = comments.filter(c => c.text.includes("An agent looked")); assert.equal(mine.length, 1); assert.equal(mine[0]!.ticket, ticket); assert.match(mine[0]!.text, /Cause \(certain\)[^]*1\. A login without a name/); assert.doesNotMatch(mine[0]!.text, /hunter2/); assert.equal(w.tasks.get(ticket).status.status, "triage");
    await need("3"); await need("4"); assert.equal(begun().length, 2); assert.equal([...w.tasks.values()].filter(t => t.list === "L3").length, 4); // over the limit there is still a ticket
    await pool.query("update private.factory set enabled = false"); await pool.query("delete from private.alarms where key like 'investigations%'"); await alarm("5"); await later(300); assert.equal(begun().length, 2);
  } finally { await pool.query("update private.factory set investigate = false"); }
});
test("what cannot be delivered is tried on, and people are told once", async () => {
  await d.store("save", { outbox: [{ ticket: "t0sample", what: { do: "ticket", order: { status: "Building" } } }, { ticket: "gone", what: { do: "comment", text: "x" } }] });
  await pool.query("update private.factory set enabled = false; update private.outbox set tries = 6"); w.noStatus = true;
  for (let i = 0; i < 4; i++) { await pool.query("update private.outbox set next_at = now()"); await wake(d); }
  assert.equal(w.said.length, 1); assert.match(w.said[0]!, /ClickUp answered 400/); assert.equal(await count("outbox"), 1);
});
test("the clock rings when something is open, for deliveries also while the factory is switched off", async () => {
  const open = async () => (await pool.query("select private.something_open() o")).rows[0].o;
  await pool.query("update private.factory set last_full = now()"); assert.equal(await open(), false);
  await pool.query("update private.factory set last_full = now() - interval '2 hours'"); assert.equal(await open(), true);
  await pool.query("update private.factory set enabled = false"); assert.equal(await open(), false);
  await d.store("save", { outbox: [{ ticket: "t", what: { do: "comment", text: "x" } }] }); assert.equal(await open(), true);
});
test("several seats: each ticket goes to one of them, a seat at its limit rests while another works, and the dashboard sees it", async () => {
  const seat = () => pool.query("select id, name, busy_teams, busy_points, rests_until > now() as rests, missing, paused from public.seats order by id").then(r => r.rows);
  const env = { "routine:1001:all": "trig_1 k1", "routine:1002:all": "trig_2 k2" }; d.routine = routine(env);
  const other = (id: string, name: string) => { const e = structuredClone(json("../samples/engineer.json")); e.id = `cap-${id}`; e.name = name; w.add(e, "L2"); w.set(e, "Engineer", [{ id: Number(id) }]); return e; };
  other("1002", "Engineer Two"); const three = other("1003", "Engineer Three");
  // The first seat asked is at its limit; the ticket goes to another one within the same wake-up.
  w.fire = () => (w.fired.length === 1 ? new Response("{}", { status: 429 }) : new Response(JSON.stringify({ type: "routine_fire", claude_code_session_id: "cse_x", claude_code_session_url: "https://claude.ai/code/cse_x" })));
  await wake(d);
  assert.equal(w.fired.length, 2); assert.notEqual(w.fired[0]!.url, w.fired[1]!.url); assert.equal((await claims()).filter((c: any) => c.state === "running").length, 1);
  const [one, two, last] = await seat(); assert.deepEqual([one, two].map(s => [s.busy_teams, !!s.rests]).sort(), [[0, true], [1, false]]);
  assert.deepEqual([last.name, last.busy_teams, last.missing], ["Engineer Three", 0, ["all"]]); // no key was saved for this one
  // The count follows the claim, without waiting for the next wake-up; who leaves the capacity list leaves here too.
  const run = (await claims()).find((c: any) => c.state === "running"); await d.store("save", { changes: [{ key: run.key, change: { state: "released" } }] }); assert.deepEqual((await seat()).map(s => s.busy_teams), [0, 0, 0]);
  w.tasks.delete(three.id); await wake(d); assert.deepEqual((await seat()).map(s => s.id), ["1001", "1002"]);
});
test("the two packed programs work as Supabase runs them: its own names, its new kind of key, its restricted role", async () => {
  const env: Record<string, string> = { SUPABASE_URL: "https://db.test", SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_x" }) };
  await pool.query("insert into members (org, user_id, name) values ('o1', $1, 'Setter') on conflict do nothing", [SETTER]); for (const [kind, name, value] of [["clickup", "", "ct"], ["routine", "1001:all", "trig_1 sk-key"]]) await pool.query("insert into private.connections (kind, name, secret, org, by_name) values ($1, $2, private.keep_secret('connection:' || $1 || ':' || $2, $3), 'o1', 'Setter')", [kind, name, value]);
  const g = globalThis as any, real = g.fetch, sent = new Set<string>(), asked: string[] = []; let serve = async (_: Request) => new Response();
  g.Deno = { env: { get: (n: string) => env[n] }, serve: (h: typeof serve) => { serve = h; } }; g.EdgeRuntime = { waitUntil: (p: Promise<unknown>) => work.push(p) };
  g.fetch = async (url: string, init: any) => {
    const head = new Headers(init?.headers), name = /^https:\/\/db\.test\/rest\/v1\/rpc\/(factory_\w+|ingest_events)$/.exec(url)?.[1];
    if (name) asked.push(name); if (!name) { sent.add(`${new URL(url).host} ${head.get("authorization")}`); return w.http(url, init); }
    assert.equal(head.get("apikey"), "sb_secret_x"); assert.equal(head.get("authorization"), null);
    const b = JSON.parse(init.body), names = Object.keys(b), c = await pool.connect();
    try { await c.query("begin; set local role service_role"); const r = await c.query(`select public.${name}(${names.map((n, i) => `${n} => $${i + 1}`)}) r`, names.map(n => (typeof b[n] === "string" ? b[n] : JSON.stringify(b[n])))); await c.query("commit"); return new Response(JSON.stringify(r.rows[0].r)); }
    catch (e) { await c.query("rollback"); return new Response(String(e), { status: 400 }); } finally { c.release(); }
  };
  const load = (n: string) => import(new URL(`../../telemetry/supabase/functions/${n}/index.js`, import.meta.url).href);
  const ask = async (path: string, key: string, body: unknown) => { const r = await serve(new Request(`https://db.test/${path}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) })); while (work.length) await work.shift(); return r.status; };
  try {
    await load("dispatch"); assert.equal(await ask("dispatch/other", "x".repeat(40), {}), 403); assert.ok(!asked.includes("factory_keys")); assert.equal(await ask("dispatch/wake", "x".repeat(40), {}), 403); assert.equal(w.fired.length, 0);
    assert.equal(await ask("dispatch/wake", KEY.door, {}), 202); assert.equal(w.fired.length, 1); assert.equal(w.tasks.get("t0sample")!.status.status, "building");
    assert.deepEqual([...sent].sort(), ["api.anthropic.com Bearer sk-key", "api.clickup.com ct"]); // each key goes only to its own host
    // A key that was replaced counts at the next request, also in a program that is already running.
    await pool.query("select private.keep_secret('connection:clickup:', 'ct2')"); sent.clear(); await ask("dispatch/wake", KEY.door, {}); assert.deepEqual([...sent], ["api.clickup.com ct2"]);
    const e = { v: 1, id: "packed-1", workflow: "wf-DEM-101-01", attempt: "a1", run: "r1", source: "claude", seq: 1, at: "2026-12-26T09:00:00Z", type: "run.started", data: { purpose: "implementation" } };
    await load("events"); assert.equal(await ask("events", "x".repeat(40), [e]), 401); assert.equal(await ask("events", KEY.shop, [e]), 200);
    assert.equal((await pool.query("select count(*) n from public.events where id = 'packed-1'")).rows[0].n, "1");
  } finally { await pool.query("delete from private.connections; delete from vault.secrets"); g.fetch = real; g.Deno = undefined; g.EdgeRuntime = undefined; }
});
const ANN = "11111111-1111-1111-1111-111111111111", BEN = "22222222-2222-2222-2222-222222222222", WF = "wf-DEM-101-01";
/** As a signed-in person, the way the page calls it. */
const person = async (user: string | null, sql: string, values: unknown[] = []) => { const c = await pool.connect(); try { await c.query("begin"); await c.query(`set local role ${user ? "authenticated" : "anon"}`); if (user) await c.query("select set_config('request.jwt.claim.sub', $1, true)", [user]); const r = (await c.query(sql, values)).rows; await c.query("commit"); return r; } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); } };
const press = async (command: string, seen: string, stopped = false, user = ANN, wf = WF) => (await person(user, "select press('o1', $1, $2, $3, $4) r", [wf, command, seen, stopped]))[0]!.r;
const people = async () => { await pool.query("delete from workflow_summaries; delete from presses; delete from member_projects; delete from members"); await pool.query("insert into members (org, user_id, name, level, may_command) values ('o1',$1,'Ann','detail',true),('o1',$2,'Ben','detail',false)", [ANN, BEN]); await pool.query("insert into member_projects values ('o1',$1,'shop'),('o1',$2,'shop')", [ANN, BEN]); };
const asked = (r: any) => assert.ok(r.asked, JSON.stringify(r));
const last = async () => (await pool.query("select command, by_name, done_at is not null as done, refused from presses order by id desc limit 1")).rows[0];
const now = async () => (await pool.query("select state from workflow_summaries where workflow = $1", [WF])).rows[0].state;

test("buttons: hold, resume, restart and cancel from the dashboard do what the command in ClickUp does", async () => {
  await people(); const t = w.tasks.get("t0sample")!; await wake(d); assert.equal(await now(), "Building");
  asked(await press("Hold", "Building")); assert.deepEqual(await last(), { command: "Hold", by_name: "Ann", done: false, refused: null });
  assert.match((await press("Hold", "Building")).refused, /just asked/); // pressed twice
  await wake(d); await wake(d); assert.deepEqual(await last(), { command: "Hold", by_name: "Ann", done: true, refused: null }); assert.equal(w.value(t, "Command"), "Hold"); assert.equal(await now(), "On hold");
  asked(await press("Resume", "On hold")); await wake(d); await wake(d); assert.equal(await now(), "Building"); assert.equal(w.value(t, "Command"), undefined); assert.equal(w.fired.length, 1); // the same session goes on
  const ask = await press("Retry", "Building"); assert.deepEqual(ask, { ask: "stopped", session: "https://claude.ai/code/cse_1" }); assert.equal(await count("outbox"), 0); // nothing happens before a person has stopped the old one
  asked(await press("Retry", "Building", true)); await wake(d); await wake(d); assert.equal(w.fired.length, 2); assert.equal((await claims()).at(-1).attempt, 2); assert.equal(w.value(t, "Session stopped") ?? "false", "false");
  asked(await press("Cancel", await now(), true)); await wake(d); await wake(d); assert.equal(await now(), "Cancelled"); assert.match((await press("Resume", "Cancelled")).refused, /does not fit/); assert.equal((await claims()).filter(c => c.state !== "released").length, 0);
});
test("buttons: a ticket in line can be held before any session, and the hold ends its place", async () => {
  await people(); await pool.query("update private.factory_projects set engineers = '{nobody}' where project = 'shop'");
  try { await wake(d); assert.equal(await now(), "Queued"); asked(await press("Hold", "Queued")); await wake(d); await wake(d); assert.equal(w.value(w.tasks.get("t0sample")!, "Command"), "Hold"); assert.equal(await now(), "On hold"); assert.equal(w.fired.length, 0); }
  finally { await pool.query("update private.factory_projects set engineers = null"); }
});
test("buttons: who may not, what no longer fits, and a newer command in ClickUp", async () => {
  await people(); const t = w.tasks.get("t0sample")!; await wake(d);
  assert.match((await press("Hold", "Building", false, BEN)).refused, /not steer/); assert.match((await press("Hold", "Building", false, "33333333-3333-3333-3333-333333333333")).refused, /no such ticket/); await assert.rejects(person(null, "select press('o1','x','Hold','Building')"), /permission denied/);
  await assert.rejects(person(ANN, "insert into presses (org, workflow, project, ticket, command, seen, by_id, by_name) values ('o1','x','shop','x','Hold','x',$1,'Ann')", [ANN]), /permission denied/); await assert.rejects(person(ANN, "update members set may_command = true"), /permission denied/); await assert.rejects(person(ANN, "select factory_pressed('{}')"), /permission denied/);
  assert.match((await press("Hold", "Queued")).refused, /moved on/); assert.match((await press("Ready", "Building")).refused, /does not fit/);
  assert.deepEqual((await person(BEN, "select buttons('o1') b"))[0]!.b.may, false); const b = (await person(ANN, "select buttons('o1') b"))[0]!.b; assert.deepEqual([b.on, b.may, b.moves["On hold"], b.moves.Released], [true, true, ["Resume", "Retry", "Cancel"], undefined]);
  asked(await press("Hold", "Building")); w.set(t, "Command", "Cancel"); await wake(d); assert.match((await last()).refused, /command Cancel meanwhile/); assert.equal(w.value(t, "Command"), "Cancel"); // ClickUp's newer word stays
});
test("buttons: switched off means refused, also for an order that was still on its way; a ticket in another list is left alone", async () => {
  await people(); const t = w.tasks.get("t0sample")!; await wake(d);
  asked(await press("Hold", "Building")); await pool.query("update private.factory set enabled = false"); await wake(d); assert.match((await last()).refused, /switched off/); assert.equal(w.value(t, "Command"), undefined);
  assert.match((await press("Hold", "Building")).refused, /switched off/); assert.equal((await person(ANN, "select buttons('o1') b"))[0]!.b.on, false);
  await pool.query("update private.factory set enabled = true"); asked(await press("Hold", "Building")); t.list = "L9"; await wake(d); assert.match((await last()).refused, /not in the list/); assert.equal(w.value(t, "Command"), undefined);
  asked(await press("Hold", "Building")); t.list = "L1"; w.down = true; await wake(d); assert.equal((await last()).done, false); w.down = false; clock += 3_600_000; await pool.query("update private.outbox set next_at = now()"); await wake(d); assert.equal((await last()).done, true); // ClickUp was away: it arrives later
});
test("the database itself forbids two live sessions for a ticket, and nobody else reads its tables", async () => {
  const c = (n: number, state = "running") => ({ key: `k${n}`, ticket: "t", project: "shop", attempt: n, state }); assert.equal((await d.store("save", { claim: c(1) })).saved, true); assert.equal((await d.store("save", { claim: c(2) })).saved, false);
  await d.store("save", { changes: [{ key: "k1", change: { state: "released" } }] }); await d.store("save", { changes: [{ key: "k1", change: { state: "running" } }] }); assert.equal((await claims())[0].state, "released"); assert.equal((await d.store("save", { claim: c(2) })).saved, true);
  await assert.rejects(d.store("save", { holder: crypto.randomUUID(), claim: c(3) }), /taken over/);
  for (const role of ["anon", "authenticated"]) for (const q of ["select public.factory_store('read')", "select * from private.claims", "select private.ring()", "select public.factory_seats('[]')", "select public.factory_triage('[]')", "delete from public.triage", "delete from public.library", "update public.seats set paused = true"]) { const x = await pool.connect(); try { await x.query(`begin; set local role ${role}`); await assert.rejects(x.query(q), /permission denied/); } finally { await x.query("rollback"); x.release(); } }
});
