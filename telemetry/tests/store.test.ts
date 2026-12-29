import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { openDatabase } from "./database.ts";
import { handle, sha256, type Save } from "../ingest/handler.ts";
import { currentAgents, project } from "../../contracts/project.ts";
import { parallel } from "../../contracts/fixtures/parallel.ts";
import type { FactoryEvent, StoredEvent } from "../../contracts/events.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const sample: FactoryEvent[] = JSON.parse(read("../../contracts/fixtures/sample-events.json"));
let pool: pg.Pool, stop = async () => {};
const KEY = { claude: "c".repeat(40), github: "g".repeat(40), factory: "m".repeat(40), other: "o".repeat(40), run: "r".repeat(40), old: "x".repeat(40) };
const [ALICE, BOB, EVE, GONE] = [1, 2, 3, 4].map(n => `00000000-0000-0000-0000-00000000000${n}`) as [string, string, string, string];

before(async () => {
  ({ pool, stop } = await openDatabase());
  await pool.query("insert into orgs values ('o1','One'),('o2','Two'); insert into projects values ('o1','shop','Shop'),('o1','trips','Trips'),('o2','shop','Other')");
  await pool.query(`insert into members values ('o1','${ALICE}','Alice','detail',true),('o1','${BOB}','Bob','summary',true),('o1','${GONE}','Gone','detail',false),('o2','${EVE}','Eve','detail',true);
    insert into member_projects values ('o1','${ALICE}','shop'),('o1','${BOB}','shop'),('o1','${GONE}','shop'),('o2','${EVE}','shop')`);
  const add = async (key: string, project: string, source: string, extra = "null, null, now() + interval '1 day'") =>
    pool.query(`insert into private.credentials (key_hash, org, project, source, workflow, attempt, expires_at) values ('${await sha256(key)}','o1','${project}','${source}', ${extra})`);
  await add(KEY.claude, "shop", "claude"); await add(KEY.github, "shop", "github"); await add(KEY.factory, "trips", "factory"); await add(KEY.other, "trips", "claude");
  await add(KEY.run, "shop", "claude", "'wf-only', 'a1', now() + interval '1 day'"); await add(KEY.old, "shop", "claude", "null, null, now() - interval '1 minute'");
});
after(async () => { await pool?.end(); await stop(); });

const save: Save = async (k, e) => (await pool.query("select ingest_events($1, $2) r", [k, JSON.stringify(e)])).rows[0].r;
const send = async (key: string, events: unknown, how = save) => {
  const r = await handle(new Request("http://x/events", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: typeof events === "string" ? events : JSON.stringify(events) }), how);
  return { status: r.status, body: await r.json() as any };
};
const as = async (user: string | null, sql: string, role = "authenticated") => {
  const c = await pool.connect();
  try {
    await c.query("begin"); await c.query("select set_config('request.jwt.claim.sub', $1, true)", [user ?? ""]); await c.query(`set local role ${role}`);
    return (await c.query(sql)).rows;
  } finally { await c.query("rollback"); c.release(); }
};
const load = async (wf: string): Promise<StoredEvent[]> => (await pool.query("select * from events where org='o1' and workflow=$1 order by cursor", [wf])).rows.map(r => ({
  ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null)), cursor: Number(r.cursor), seq: Number(r.seq), at: r.at.toISOString(), received_at: r.received_at.toISOString() })) as any;
// The database and JavaScript write a time differently, and leave out what is unknown differently.
const agree = async (wf: string, at: string) => {
  const plain = (l: any[]) => l.map(a => [a.id, a.role, a.status, a.started_at ? Date.parse(a.started_at) : null, a.finished_at ? Date.parse(a.finished_at) : null]);
  const [s] = (await pool.query("select agents from workflow_summaries where workflow=$1", [wf])).rows;
  assert.deepEqual(plain(s.agents), plain(currentAgents(project(await load(wf))!)), at);
  return s.agents as { id: string; status: string }[];
};
const rename = (l: FactoryEvent[], wf: string, tag: string): FactoryEvent[] => l.map(e => ({ ...e, id: `${tag}-${e.id}`, workflow: wf }));

test("the sample arrives, numbered without holes, and a repeat changes nothing", async () => {
  for (const e of sample) assert.equal((await send(KEY[e.source as "claude"], [e])).body.events[0].status, "accepted", e.id);
  const again = await send(KEY.claude, sample.filter(e => e.source === "claude"));
  assert.ok(again.body.events.every((a: any) => a.status === "duplicate"));
  const l = await load("wf-DEM-101-01");
  assert.deepEqual(l.map(e => e.cursor), sample.map((_, i) => i + 1));
  assert.equal(project(l)!.findings.find(f => f.id === "finding-17")!.state, "confirmed");
});
test("other content under a known id is set aside and the first stays", async () => {
  const r = await send(KEY.claude, [{ ...sample[4]!, data: { ...sample[4]!.data, body: "changed" } }]);
  assert.equal(r.body.events[0].status, "conflict");
  assert.equal((await pool.query("select data->>'body' b from events where id='evt-005'")).rows[0].b, "Review the updated order tests.");
  assert.equal((await pool.query("select count(*)::int n from private.quarantine where event_id='evt-005'")).rows[0].n, 1);
});
test("keys: missing, unknown, expired, wrong source, wrong project, one ticket only", async () => {
  const e = rename(sample.slice(0, 1), "wf-keys", "k");
  assert.equal((await send("short", e)).status, 401); assert.equal((await send("z".repeat(40), e)).status, 401); assert.equal((await send(KEY.old, e)).status, 401);
  assert.equal((await send(KEY.github, e)).body.events[0].status, "refused");
  assert.equal((await send(KEY.other, [{ ...sample[2]!, id: "cross" }])).body.events[0].status, "refused");
  assert.equal((await send(KEY.run, e)).body.events[0].status, "refused");
  assert.equal((await send(KEY.run, rename(sample.slice(0, 1), "wf-only", "own"))).body.events[0].status, "accepted");
  assert.equal((await pool.query("select count(*)::int n from workflows where id='wf-keys'")).rows[0].n, 0);
});
test("a secret is removed before storing, a wrong event is named, a store that is down asks for a repeat", async () => {
  const secret = "ghp_" + "Z".repeat(30);
  const e = { ...rename([sample[4]!], "wf-secret", "s")[0]!, data: { ...sample[4]!.data, body: `use ${secret} <img src=x onerror=alert(1)>` } };
  const r = await send(KEY.claude, [e, { ...e, id: "s-2", extra: secret }]);
  assert.deepEqual(r.body.events.map((a: any) => a.status), ["invalid", "accepted"]); assert.ok(!JSON.stringify(r.body).includes(secret));
  assert.ok(!JSON.stringify((await pool.query("select * from events where workflow='wf-secret'")).rows).includes(secret));
  assert.equal((await send(KEY.claude, [e], async () => { throw new Error("down"); })).status, 503);
  assert.equal((await send(KEY.claude, "{")).status, 400); assert.equal((await send(KEY.claude, "x".repeat(300_000))).status, 413);
  assert.equal((await send(KEY.claude, Array(101).fill(e))).status, 400);
});
test("twenty senders at the same moment: every event once, no holes, no waiting for each other", async () => {
  const mk = (n: number): FactoryEvent => ({ ...sample[2]!, id: `c-${n}`, workflow: n % 2 ? "wf-busy-1" : "wf-busy-2", seq: n + 1, node: `n-${n}` });
  const jobs = Array.from({ length: 20 }, (_, i) => send(KEY.claude, Array.from({ length: 10 }, (_, k) => mk(i * 5 + k))));
  const all = (await Promise.all(jobs)).flatMap(r => { assert.equal(r.status, 200); return r.body.events; });
  assert.equal(all.filter((a: any) => a.status === "accepted").length, 105);
  for (const wf of ["wf-busy-1", "wf-busy-2"]) { const l = await load(wf); assert.deepEqual(l.map(e => e.cursor), l.map((_, i) => i + 1)); }
});
test("who sees what", async () => {
  const wf = "'wf-DEM-101-01'";
  assert.equal((await as(ALICE, `select * from events where workflow=${wf}`)).length, 36);
  assert.equal((await as(ALICE, `select * from edges where workflow=${wf} and finding_id='finding-17'`)).length, 2);
  assert.equal((await as(BOB, `select * from workflow_summaries where workflow=${wf}`)).length, 1);
  for (const t of ["events", "workflows", "attempts", "runs", "nodes", "edges", "artifacts"]) {
    assert.equal((await as(BOB, `select * from ${t}`)).length, 0, `Bob ${t}`); assert.equal((await as(GONE, `select * from ${t}`)).length, 0, `Gone ${t}`);
    assert.equal((await as(EVE, `select * from ${t}`)).length, 0, `Eve ${t}`); await assert.rejects(as(null, `select * from ${t}`, "anon"), /permission denied/);
  }
  for (const u of [EVE, GONE]) assert.equal((await as(u, "select * from workflow_summaries")).length, 0);
  // Titles, owners and links too: only of one's own projects. Whoever connects projects sees the list of all, and still no message in them.
  await pool.query("insert into triage values ('o1', 'own', 'T-8', 'Own', 'shop', 'bug', null, now()), ('o1', 'far', 'T-9', 'Far', 'trips', 'bug', null, now())"); const far = async (u: string) => [(await as(u, "select * from workflow_summaries where project = 'trips'")).length, (await as(u, "select ticket from triage order by ticket")).map(r => r.ticket).join()];
  assert.equal((await send(KEY.factory, [{ v: 1, id: "far-1", workflow: "wf-far", source: "factory", seq: 1, at: "2026-12-25T09:00:00Z", type: "workflow.queued", data: { ticket: "T-9", title: "Far", project: "trips", cycle: 1 } }])).status, 200);
  assert.deepEqual([await far(ALICE), await far(BOB), await far(EVE)], [[0, "own"], [0, "own"], [0, ""]]);
  await pool.query(`update members set may_connect = true where user_id = '${BOB}'`); assert.deepEqual(await far(BOB), [1, "far,own"]); assert.equal((await as(BOB, "select * from events")).length, 0); await pool.query(`update members set may_connect = false where user_id = '${BOB}'; delete from triage`);
  await assert.rejects(as(ALICE, "insert into events select * from events limit 1"), /permission denied/);
  await assert.rejects(as(ALICE, "update workflow_summaries set state='Released'"), /permission denied/);
  await assert.rejects(as(ALICE, "select * from private.credentials"), /permission denied/);
  await assert.rejects(as(ALICE, "select ingest_events('x','[]')"), /permission denied/);
  await assert.rejects(as(ALICE, "select private.remove_old_history(1)"), /permission denied/);
});
test("history cannot be changed, only cleaned when it is old", async () => {
  await assert.rejects(pool.query("update events set data='{}'"), /cannot be changed/);
  await assert.rejects(pool.query("delete from events"), /cannot be changed/); await assert.rejects(pool.query("truncate events"), /cannot be changed/);
  await send(KEY.claude, rename(sample.slice(0, 3), "wf-old", "old"));
  await pool.query("update workflow_summaries set last_received = now() - interval '40 days' where workflow='wf-old'");
  assert.equal(Number((await pool.query("select private.remove_old_history(30) n")).rows[0].n), 3);
  assert.equal((await load("wf-DEM-101-01")).length, 36);
  assert.equal((await pool.query("select purged_to::int p from workflows where id='wf-old'")).rows[0].p, 3);
  assert.equal((await pool.query("select 1 from workflow_summaries where workflow='wf-old'")).rowCount, 1);
  await assert.rejects(pool.query("delete from events"), /cannot be changed/);
});
test("the summary in the list always agrees with the diagram", async () => {
  await pool.query("insert into private.credentials (key_hash, org, project, source, expires_at) values ($1,'o1','trips','github',now() + interval '1 day')", [await sha256("h".repeat(40))]);
  const extra = (n: number, source: string, type: string, data: object, more = {}) => ({ v: 1, id: `x-${n}`, workflow: "wf-T-7-01", source, seq: 5000 + n, at: "2026-12-25T11:00:00Z", type, data, ...more });
  const events = [...parallel, extra(1, "factory", "workflow.state", { state: "On hold", reason: "Asked by the owner" }), extra(2, "factory", "workflow.state", { state: "Building" }),
    extra(3, "github", "deployment.ready", { revision: "sha-3" }, { attempt: "a2", run: "r1" }), extra(4, "github", "production_pr.opened", { approval: "pending" }, { attempt: "a2", run: "r1" }), extra(5, "github", "workflow.state", { state: "Released" })];
  for (const e of events) {
    const key = e.source === "factory" ? KEY.factory : e.source === "github" ? "h".repeat(40) : KEY.other;
    assert.equal((await send(key, [e])).body.events[0].status, "accepted", e.id);
    const w = project(await load("wf-T-7-01"))!, s = (await pool.query("select * from workflow_summaries where workflow='wf-T-7-01'")).rows[0];
    assert.deepEqual([s.state, s.owner ?? undefined, s.active, s.corrections, s.attempt, s.run, s.incomplete, s.ticket, s.role ?? undefined],
      [w.state, w.owner, w.active, w.corrections, w.attempts.at(-1)?.ordinal ?? 0, w.runs.length, w.incomplete.length > 0, w.ticket, w.nodes.filter(n => n.attempt === w.attempts.at(-1)?.id && n.status === "running").at(-1)?.role], `${e.id} ${e.type}`);
    await agree("wf-T-7-01", `${e.id} ${e.type}`);
  }
});
test("the agents in the list agree with the diagram, also out of order and repeated", async () => {
  // Backwards: ends before starts, the newest run before the older ones.
  const back = rename(parallel, "wf-back", "back").filter(e => e.source === "claude").reverse();
  for (const e of back) { assert.equal((await send(KEY.claude, [e])).body.events[0].status, "accepted", e.id); await agree("wf-back", e.id); }
  const before = await agree("wf-back", "all");
  await send(KEY.claude, back); assert.deepEqual(await agree("wf-back", "repeated"), before);
  // Every status, a tool and an unannounced step, a second end without a verdict, more than twenty, then the session is over.
  let n = 0;
  const one = async (type: string, node: string, data: object) => {
    await send(KEY.claude, [{ v: 1, id: `many-${++n}`, workflow: "wf-many", attempt: "a1", run: "r1", source: "claude", seq: n, at: new Date(Date.UTC(2026, 11, 25, 9, 0, n)).toISOString(), type, node, data }]);
    return agree("wf-many", `${n} ${type} ${node}`);
  };
  await one("node.finished", "early", { verdict: "returned" }); await one("node.started", "early", { role: "Early" });
  await one("node.finished", "early", {}); await one("node.started", "early", { role: "Early again" });
  await one("node.started", "old", { role: "Lead" }); await one("node.started", "tool", { role: "Browser", kind: "tool" }); await one("node.finished", "nobody", {});
  await one("node.started", "bad", { role: "Tester" }); await one("node.failed", "bad", { error: "no" }); await one("node.finished", "bad", { verdict: "passed" });
  await one("node.started", "no", { role: "Reviewer" }); await one("node.finished", "no", { verdict: "returned" });
  for (let i = 0; i < 22; i++) { await one("node.started", `n${i}`, { role: "Builder" }); await one("node.finished", `n${i}`, { verdict: "passed" }); }
  let got = await one("node.started", "live", { role: "Builder" });
  assert.equal(got.length, 20); assert.deepEqual([got[0]!.id, got[0]!.status], ["old", "running"]);
  await send(KEY.claude, [{ v: 1, id: "many-end", workflow: "wf-many", attempt: "a1", source: "claude", seq: ++n, at: "2026-12-25T10:00:00Z", type: "attempt.ended", data: {} }]);
  got = await agree("wf-many", "ended"); assert.ok(got.some(a => a.status === "stopped") && !got.some(a => a.status === "running"));
});
test("the migration fills what is listed and leaves a cleaned history alone", async () => {
  const all = async () => (await pool.query("select * from workflow_summaries order by org, workflow")).rows;
  const before = await all();
  await pool.query("update workflow_summaries set agents = '[]'");
  const sql = read("../supabase/migrations/20261226120000_agents_in_overview.sql");
  await pool.query(sql.slice(sql.indexOf("update public.workflow_summaries s set agents")));
  // What was cleaned has nothing to read from, so it stays empty and the rest of its line stays as it was.
  assert.deepEqual(await all(), before.map(r => (r.workflow === "wf-old" ? { ...r, agents: [] } : r)));
});
test("the note in the list is the newest run's, although every session counts its reports from one", async () => {
  const say = (id: string, attempt: string, seq: number, type: string, data: object, more = {}) => ({ v: 1, id: `note-${id}`, workflow: "wf-note", attempt, source: "claude", seq, at: "2026-12-28T10:00:00Z", type, data, ...more });
  const listed = async () => (await pool.query("select activity, role from workflow_summaries where workflow = 'wf-note'")).rows[0], both = async () => { const s = await listed(); assert.equal(s.activity ?? undefined, project(await load("wf-note"))!.lastActivity); return s.activity; };
  await send(KEY.claude, [say("1", "a1", 1, "attempt.started", { ticket: "N-1" }), say("2", "a1", 90, "heartbeat", { activity: "Stopped, waits for a person" })]); assert.equal(await both(), "Stopped, waits for a person");
  await send(KEY.claude, [say("3", "a2", 1, "attempt.started", { ticket: "N-1" }), say("4", "a2", 2, "node.started", { role: "Security" }, { run: "r1", node: "sec-1" })]); assert.equal(await both(), "Security");
  await send(KEY.claude, [say("5", "a2", 3, "heartbeat", { activity: "security started" })]); assert.equal(await both(), "security started");
  // What was listed wrongly before is put right, and nothing else changes.
  const all = async () => (await pool.query("select * from workflow_summaries order by org, workflow")).rows, before = await all(); await pool.query("update workflow_summaries set activity = 'Stopped, waits for a person' where workflow = 'wf-note'");
  const sql = read("../supabase/migrations/20261228220000_newest_note.sql"); await pool.query(sql.slice(sql.indexOf("update public.workflow_summaries s set activity"))); assert.deepEqual(await all(), before);
});
test("a workflow of a thousand events stays quick", async () => {
  const many: FactoryEvent[] = Array.from({ length: 1000 }, (_, i) => ({ v: 1, id: `big-${i}`, workflow: "wf-big", attempt: "a1", run: `r${1 + Math.floor(i / 100)}`, source: "claude", seq: i + 1, at: "2026-12-25T09:00:00Z",
    type: i % 2 ? "node.finished" : "node.started", node: `n-${Math.floor(i / 2)}`, data: i % 2 ? { verdict: "passed" } : { role: "Builder" } }));
  let slowest = 0;
  for (let i = 0; i < 1000; i += 50) { const t = performance.now(); let r = await send(KEY.claude, many.slice(i, i + 50));
    // Like the real sender: "not stored" means the same events once more. Seen when the test database dropped a connection.
    for (let n = 0; r.status === 503 && n < 3; n++) { console.log("Not stored, sent again"); r = await send(KEY.claude, many.slice(i, i + 50)); }
    assert.equal(r.status, 200, JSON.stringify(r.body)); slowest = Math.max(slowest, performance.now() - t); }
  const t = performance.now(); const w = project(await load("wf-big"))!;
  console.log(`slowest intake of 50: ${Math.round(slowest)} ms; reading and drawing 1000: ${Math.round(performance.now() - t)} ms`);
  assert.equal(w.nodes.length, 500); assert.ok(slowest < 2000);
});
test("each ticket has a kind: what was put right by hand stays, and what the sender says goes before it", async () => {
  const e = (n: number, data: object, type = "workflow.queued") => ({ v: 1, id: `kind-${n}`, workflow: "wf-kind-01", source: "factory", seq: n, at: "2026-12-26T09:00:00Z", type, data }), kind = async () => (await pool.query("select kind from workflow_summaries where workflow = 'wf-kind-01'")).rows[0].kind;
  const queued = { ticket: "K-1", title: "Errors", project: "trips", cycle: 1 };
  await send(KEY.factory, [e(1, queued)]); assert.equal(await kind(), "development");
  await pool.query("update workflow_summaries set kind = 'incident' where workflow = 'wf-kind-01'"); await send(KEY.factory, [e(2, { state: "On hold" }, "workflow.state")]); assert.equal(await kind(), "incident");
  await send(KEY.factory, [e(3, { ...queued, kind: "bug" })]); assert.equal(await kind(), "bug");
  assert.notEqual((await send(KEY.factory, [e(4, { ...queued, kind: "party" })])).body.events?.[0]?.status, "accepted"); assert.equal(await kind(), "bug");
});
test("a ticket knows when it was added, begun and finished, also when it was loaded later or cleaned", async () => {
  const wf = "wf-days-01", e = (n: number, at: string, type: string, data: object, more = {}) => ({ v: 1, id: `day-${n}`, workflow: wf, source: "factory", seq: n, at, type, data, ...more });
  const days = async () => { const r = (await pool.query("select added_at, started_at, finished_at from workflow_summaries where workflow = $1", [wf])).rows[0]; return [r.added_at, r.started_at, r.finished_at].map(x => x?.toISOString().slice(0, 13) ?? null); };
  const ok = async (key: string, x: object) => assert.equal((await send(key, [x])).body.events[0].status, "accepted");
  await ok(KEY.factory, e(1, "2026-12-01T08:00:00Z", "workflow.queued", { ticket: "D-1", title: "Days", project: "trips", cycle: 1 })); assert.deepEqual(await days(), ["2026-12-01T08", null, null]);
  await ok(KEY.other, e(2, "2026-12-03T09:00:00Z", "attempt.started", { ticket: "D-1" }, { source: "claude", attempt: "a1" })); await ok(KEY.other, e(3, "2026-12-05T09:00:00Z", "attempt.started", { ticket: "D-1" }, { source: "claude", attempt: "a2" })); assert.deepEqual(await days(), ["2026-12-01T08", "2026-12-03T09", null]);
  await ok(KEY.factory, e(4, "2026-12-07T10:00:00Z", "workflow.state", { state: "Released" })); assert.deepEqual(await days(), ["2026-12-01T08", "2026-12-03T09", "2026-12-07T10"]);
  // The newest word counts, also when it says that it was earlier.
  await ok(KEY.factory, e(5, "2026-12-06T10:00:00Z", "workflow.state", { state: "Released" })); assert.equal((await days())[2], "2026-12-06T10");
  // After the clean-up nothing can be read again, and the dates stay.
  await pool.query("update workflow_summaries set last_received = now() - interval '40 days' where workflow = $1", [wf]); await pool.query("select private.remove_old_history(30)"); assert.equal((await load(wf)).length, 0);
  await pool.query("update workflow_summaries set cursor = cursor where workflow = $1", [wf]); assert.deepEqual(await days(), ["2026-12-01T08", "2026-12-03T09", "2026-12-06T10"]);
  await ok(KEY.factory, e(6, "2026-12-20T10:00:00Z", "workflow.state", { state: "On hold" })); assert.deepEqual(await days(), ["2026-12-01T08", "2026-12-03T09", null]);
});
test("colleagues see each other's names and the team's roles, and nobody from outside or without access does", async () => {
  await pool.query("insert into library (org, kind, id, name, body) values ('o1', 'role', 'builder', 'Builder', 'You write one change'); insert into triage values ('o1', 't1', 'T-1', 'Errors', null, 'bug', null, now())");
  assert.deepEqual((await as(ALICE, "select name from members order by name")).map(r => r.name), ["Alice", "Bob"]); assert.deepEqual((await as(EVE, "select name from members")).map(r => r.name), ["Eve"]); assert.deepEqual(await as(GONE, "select name from members"), []);
  await assert.rejects(as(ALICE, "select * from members"), /permission denied/); await assert.rejects(as(null, "select name from members", "anon"), /permission denied/);
  for (const t of ["library", "triage"]) {
    assert.equal((await as(BOB, `select * from ${t}`)).length, 1); for (const u of [EVE, GONE]) assert.deepEqual(await as(u, `select * from ${t}`), []);
    await assert.rejects(as(null, `select * from ${t}`, "anon"), /permission denied/); await assert.rejects(as(ALICE, `delete from ${t}`), /permission denied/);
  }
});

test("every update and delete in a function names its rows, because Supabase's API refuses it otherwise", async () => {
  const { rows } = await pool.query("select p.proname name, p.prosrc body from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')"); assert.ok(rows.length > 10);
  const bare = (body: string) => { let t = body.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''"), was = ""; while (t !== was) { was = t; t = t.replace(/\([^()]*\)/g, ""); } // what stands in brackets belongs to something inside
    return t.replace(/\bcase\b[^;]*?\bend\b/gi, "").split(/;|\bthen\b|\belse\b|\bloop\b|\bbegin\b/i).filter(s => /\b(update\s+(?!set\b)[\w.]+(\s+\w+)?\s+set|delete\s+from)\b/i.test(s) && !/\bwhere\b/i.test(s)); };
  assert.equal(bare("begin update a set b = (select 1 from c where d); end").length, 1); assert.equal(bare("delete from a where b; update a x set b = 1 where true").length, 0);
  assert.deepEqual(rows.flatMap(r => bare(r.body).map(s => `${r.name}: ${s.trim().slice(0, 120)}`)), []);
});
test("a session that the factory did not start names its ticket, in the list and on its page", async () => {
  const e = { v: 1, id: "title-1", workflow: "abc123", attempt: "a1", source: "claude", seq: 1, at: "2026-12-29T00:00:00Z", type: "attempt.started", data: { ticket: "abc123", title: "Its own name" } };
  assert.equal((await send(KEY.claude, [e])).body.events[0].status, "accepted");
  assert.equal((await pool.query("select title from workflow_summaries where workflow='abc123'")).rows[0].title, "Its own name");
  assert.equal(project(await load("abc123"))!.title, "Its own name");
  // A later session on an old ticket takes the next number: it is at work again, and names it.
  const next = (id: string, attempt: string, seq: number, type: string, data: object, more = {}) => ({ ...e, id, workflow: "old1", attempt, seq, type, data, ...more });
  await send(KEY.claude, [next("old-1", "a1", 1, "attempt.started", { ticket: "old1" }), next("old-2", "a1", 2, "attempt.ended", { reason: "Finished" })]);
  await send(KEY.claude, [next("old-3", "a2", 1, "attempt.started", { ticket: "old1", title: "Named later" }), next("old-4", "a2", 2, "run.started", { purpose: "staging" }, { run: "r1" })]);
  assert.deepEqual((await pool.query("select title, active, state from workflow_summaries where workflow='old1'")).rows[0], { title: "Named later", active: true, state: "Building" });
  assert.equal(project(await load("old1"))!.title, "Named later");
});
