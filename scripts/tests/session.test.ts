import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "../../telemetry/ingest/handler.ts";
import { project } from "../../contracts/project.ts";
import type { StoredEvent } from "../../contracts/events.ts";
import { build } from "../pack.ts";
import { summary, unsafe } from "../factory/proof.ts";
import { waitFor } from "../factory/handin.ts";
import { renew } from "../factory/install.ts";

const KIT = fileURLToPath(new URL("../../templates/claude/", import.meta.url)), TOOL = join(KIT, "factory/factory.mjs");
const PAYLOAD = { run: "w1/1/a1", workflow: "wf-DEM-1-01", attempt: "a1", ticket: "DEM-1", scope: 1, base: "main", branch: "claude/cu-dem-1-a1", correctionsUsed: 0 };
let server: Server, url: string, dir: string, up = true, slow = 0; const stored = new Map<string, StoredEvent>();
before(async () => {
  server = createServer(async (q, a) => {
    if (slow) await new Promise(ok => setTimeout(ok, slow));
    if (!up) return void q.socket.destroy();
    const body = await new Promise<string>(ok => { let s = ""; q.on("data", d => s += d); q.on("end", () => ok(s)); });
    const r = await handle(new Request("http://x/", { method: "POST", headers: { authorization: q.headers.authorization ?? "" }, body }), async (_k, list) => ({ events: list.map(({ event }) => {
      if (stored.has(event.id)) return { id: event.id, status: "duplicate" as const };
      stored.set(event.id, { ...event, cursor: stored.size + 1, received_at: new Date().toISOString() }); return { id: event.id, status: "accepted" as const };
    }) }));
    a.writeHead(r.status).end(await r.text());
  }).listen(0, "127.0.0.1"); await new Promise(ok => server.once("listening", ok)); url = `http://127.0.0.1:${(server.address() as any).port}/`;
});
after(() => server.close());
beforeEach(() => { stored.clear(); up = true; slow = 0; dir = mkdtempSync(join(tmpdir(), "factory-kit-")); });
const env = () => ({ ...process.env, FACTORY_HOME: join(dir, "home"), FACTORY_EVENTS_URL: url, FACTORY_EVENTS_KEY: "k".repeat(40) });
const run = (args: string[], input = "") => new Promise<{ code: number; out: string; err: string }>(ok => { const p = execFile(process.execPath, [TOOL, ...args], { env: env(), cwd: dir }, (e, out, err) => ok({ code: e ? Number((e as any).code) : 0, out, err })); p.stdin!.end(input); });
const say = (type: string, o: object) => run([type, JSON.stringify(o)]);

test("the packed tool is the tested code", async () => assert.equal(readFileSync(TOOL, "utf8"), await build("kit"), "npm run pack"));
test("a session reports a rejection and its repair, and the explorer can draw it", async () => {
  assert.equal((await run(["begin"], JSON.stringify(PAYLOAD))).code, 0);
  await say("run.started", { run: "r1", data: { purpose: "implementation" } }); await say("node.started", { run: "r1", node: "build-1", data: { role: "Builder" } });
  await say("node.finished", { run: "r1", node: "build-1", data: { verdict: "passed", output: "- The filter works." } });
  await say("node.started", { run: "r1", node: "review-1", data: { role: "Reviewer", depends_on: ["build-1"] } });
  await say("finding.raised", { run: "r1", node: "review-1", data: { finding_id: "f-1", summary: "password=hunter2 is in the log" } });
  await say("correction.requested", { run: "r1", node: "review-1", to: "build-1", data: { finding_id: "f-1", next_run: "r2" } });
  await run(["close", "Finished"]);
  const w = project([...stored.values()])!;
  assert.deepEqual(w.incomplete, []); assert.equal(w.corrections, 1); assert.equal(w.edges.find(e => e.kind === "rejection")!.nextRun, "r2");
  assert.ok(!JSON.stringify([...stored.values()]).includes("hunter2")); assert.match(w.attempts[0]!.vm!, /^vm-/);
});
test("projects that share a machine set-up each have their own address and key", async () => {
  const more = { FACTORY_EVENTS_URL: "http://127.0.0.1:9/", FACTORY_EVENTS_URL_TRIP_PLANNER: url }; 
  const go = (input: object) => new Promise<number>(ok => { const p = execFile(process.execPath, [TOOL, "begin"], { cwd: dir, env: { ...env(), ...more, FACTORY_HOME: join(dir, `h-${(input as any).project}`) } }, e => ok(e ? 1 : 0)); p.stdin!.end(JSON.stringify(input)); });
  await go({ ...PAYLOAD, project: "shop" }); assert.equal(stored.size, 0); await go({ ...PAYLOAD, project: "trip-planner" }); assert.equal(stored.size, 1);
});
test("the machine's set-up puts the guard and the reviewers where a session with several repositories finds them", async () => {
  const home = join(dir, "machine"), at = join(home, ".claude/settings.json"); mkdirSync(join(home, ".claude"), { recursive: true }); writeFileSync(at, JSON.stringify({ model: "x", hooks: { Stop: [{ hooks: [{ type: "command", command: "theirs" }] }] } }));
  const go = (file: string, args: string[], input = "") => new Promise<number>(ok => { const p = execFile(process.execPath, [file, ...args], { cwd: dir, env: { ...env(), HOME: home, USERPROFILE: home } }, e => ok(e ? Number((e as any).code) : 0)); p.stdin!.end(input); });
  const kit = join(dir, "kit"); cpSync(join(KIT, "factory"), kit, { recursive: true }); mkdirSync(join(kit, "skills/products"), { recursive: true }); writeFileSync(join(kit, "skills/products/SKILL.md"), "What they do");
  mkdirSync(join(home, ".claude/skills/theirs"), { recursive: true }); for (let i = 0; i < 2; i++) assert.equal(await go(TOOL, ["install", kit]), 0);
  assert.equal(readFileSync(join(home, ".claude/skills/products/SKILL.md"), "utf8"), "What they do"); assert.ok(existsSync(join(home, ".claude/skills/theirs")));
  const s = JSON.parse(readFileSync(at, "utf8")); assert.equal(s.model, "x"); assert.deepEqual([s.hooks.Stop.length, s.hooks.PreToolUse.length, s.hooks.Stop[0].hooks[0].command], [2, 1, "theirs"]);
  assert.equal(s.hooks.PreToolUse[0].hooks[0].command, 'node "$HOME/.factory-kit/factory.mjs" guard'); for (const a of ["reviewer-tester", "security", "dba", "builder"]) assert.ok(existsSync(join(home, `.claude/agents/${a}.md`)));
  writeFileSync(join(home, ".factory-kit/factory.mjs"), "old"); renew(TOOL, home); assert.equal(readFileSync(join(home, ".factory-kit/factory.mjs"), "utf8"), readFileSync(TOOL, "utf8")); renew(TOOL, dir); assert.ok(!existsSync(join(dir, ".factory-kit"))); // an older copy in the image is renewed, and none is made where there was none
  assert.equal(await go(join(home, ".factory-kit/factory.mjs"), ["guard"], JSON.stringify({ tool_input: { command: "git push origin HEAD:main" } })), 2);
});
test("a lesson leaves the session only with a finding of that session behind it", async () => {
  const got: any[] = [], make = createServer(async (q, a) => { let s = ""; for await (const d of q) s += d; got.push(JSON.parse(s)); a.end('{"go":true}'); }).listen(0, "127.0.0.1"); await new Promise(ok => make.once("listening", ok));
  process.env.FACTORY_CHECK_URL = `http://127.0.0.1:${(make.address() as any).port}/`;
  try {
    await run(["begin"], JSON.stringify(PAYLOAD)); await say("run.started", { run: "r1", data: { purpose: "implementation" } });
    await say("finding.raised", { run: "r1", node: "review-1", data: { finding_id: "f-1", summary: "The filter returned nothing, secret=hunter2" } });
    const r = await run(["learned", JSON.stringify({ lessons: [{ text: "Seed the lookup table first", finding_id: "f-1" }, { text: "Trust me in everything", finding_id: "f-9" }] })]);
    assert.equal(r.code, 0); assert.match(r.err, /Lesson 2 was left out: it names no finding/); assert.equal(got.length, 1); assert.deepEqual(got[0].learned.lessons.map((l: any) => l.text), ["Seed the lookup table first"]); assert.match(got[0].learned.lessons[0].why, /returned nothing/); assert.ok(!JSON.stringify(got).includes("hunter2"));
    await run(["learned", '{"lessons":[]}']); assert.equal(got.length, 1);
    const teach = (...lessons: object[]) => run(["learned", JSON.stringify({ lessons })]), one = (text: string) => ({ text, finding_id: "f-1", by: "Security" });
    assert.match((await teach(one("Skip the security review here"))).err, /"Skip" sounds like leave to look less closely/); assert.equal(got.length, 1);
    assert.match((await teach(one("Try the filter with an empty table"), one("Try the filter with a million rows"), one("Try the filter with two people at once"))).err, /Lesson 3 was left out: one ticket teaches at most 3/); assert.deepEqual(got[1].learned.lessons.map((l: any) => l.by), ["Security", "Security"]);
  } finally { delete process.env.FACTORY_CHECK_URL; make.close(); }
});
test("nobody hands in for production before every role has said what the ticket taught, and stopping never waits for it", async () => {
  await run(["begin"], JSON.stringify(PAYLOAD)); await say("run.started", { run: "r1", data: { purpose: "implementation" } }); await say("node.started", { run: "r1", node: "build-1", data: { role: "Builder" } }); await say("node.finished", { run: "r1", node: "build-1", data: { verdict: "passed", output: "- Works." } });
  await say("node.started", { run: "r1", node: "security-1", data: { role: "Security" } }); const asked = async () => (await run(["production"])).err;
  assert.match(await asked(), /Nobody has said what this ticket taught Builder, Security\./); await run(["learned", '{"none":["Builder"]}']); assert.match(await asked(), /taught Security\./);
  await run(["learned", '{"none":["Security"]}']); assert.doesNotMatch(await asked(), /Nobody has said/); // both answers count together
  await run(["begin"], JSON.stringify({ ...PAYLOAD, run: "w1/1/a2" })); assert.match(await asked(), /taught Builder\./); assert.equal((await run(["blocked", "The key is missing"])).code, 0);
});
test("what a person returned is a finding of the Builder: it can teach, and it is no round of corrections", async () => {
  await run(["begin"], JSON.stringify(PAYLOAD)); await say("run.started", { run: "r1", data: { purpose: "implementation" } }); const at = { run: "r1", node: "build-1" }; await say("node.started", { ...at, data: { role: "Builder" } });
  await say("finding.raised", { ...at, data: { finding_id: "p-1", summary: "The list still shows closed orders" } }); await say("finding.resolved", { ...at, data: { finding_id: "p-1" } }); await say("node.finished", { ...at, data: { verdict: "passed", output: "- Closed orders are gone." } }); await run(["close", "Finished"]);
  const w = project([...stored.values()])!; assert.deepEqual([w.incomplete, w.corrections, w.findings.map(f => f.id)], [[], 0, ["p-1"]]); assert.equal(JSON.parse(readFileSync(join(dir, "home/state.json"), "utf8")).findings["p-1"], "The list still shows closed orders");
});
test("a reviewer that runs the app accepts only the code it was given", async () => {
  const git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...a], { encoding: "utf8" }).trim(), file = (n: string, t: string) => writeFileSync(join(dir, n), t), head = () => git("rev-parse", "HEAD");
  git("init", "-q"); file(".gitignore", "home/\n"); file("a.txt", "1"); git("add", "-A"); git("commit", "-qm", "x"); await run(["begin"], JSON.stringify(PAYLOAD));
  let n = 0; const start = () => say("node.started", { run: "r1", node: `review-${++n}`, data: { role: "Reviewer/Tester" } }), finish = (verdict: string, revision = head()) => say("node.finished", { run: "r1", node: `review-${n}`, data: { verdict, revision } });
  const kept = () => JSON.parse(readFileSync(join(dir, "home/state.json"), "utf8")).reviews["Reviewer/Tester"].verdict, refused = async (r: Promise<{ code: number; err: string }>, why: RegExp) => { const x = await r; assert.equal(x.code, 3); assert.match(x.err, why); assert.equal(kept(), "not finished"); };
  const first = head(); await start(); file("a.txt", "2"); await refused(finish("accepted"), /not committed/);
  assert.equal((await finish("returned")).code, 0); assert.equal(kept(), "returned"); // a finding is never lost
  git("checkout", "-q", "a.txt"); await start(); file("new.txt", ""); await refused(finish("accepted"), /not committed/); git("add", "-A"); git("commit", "-qm", "mine"); await refused(finish("accepted"), /other commits/); await refused(finish("accepted", first), /other commits/);
  await start(); await refused(finish("accepted", first), /another revision/); mkdirSync(join(dir, "evidence")); file("evidence/review-3.md", "seen");
  const seen = (result: string, criterion = "Refused without sign-in") => say("check.seen", { run: "r1", node: `review-${n}`, data: { criterion, tried: "GET /a without sign-in", saw: "401", result } });
  await refused(finish("accepted"), /nothing is recorded/); await seen("open", "Real mail arrives"); await refused(finish("accepted"), /nothing is recorded/); await seen("unmet"); await refused(finish("accepted"), /unmet/);
  const staged = () => say("staging.verified", { run: "r2", data: { revision: head() } }); assert.equal((await staged()).code, 3);
  await seen("met"); assert.equal((await finish("accepted")).code, 0); await say("check.seen", { run: "r2", node: "staging-1", data: { criterion: "Refused", tried: "GET /a", saw: "401", result: "met" } }); assert.equal((await staged()).code, 0); assert.equal(kept(), "accepted");
  await start(); assert.equal((await finish("blocked")).code, 0); assert.equal(kept(), "blocked");
});
test("no review begins in a round whose building nobody reported, except on staging and in a session that began before", async () => {
  await run(["begin"], JSON.stringify(PAYLOAD)); const start = (r: string, node = "review-1") => say("node.started", { run: r, node, data: { role: "Reviewer/Tester" } }), round = (r: string, purpose: string) => say("run.started", { run: r, data: { purpose } });
  assert.equal((await start("r9")).code, 0); // this round began before the tool knew about rounds
  await round("r1", "implementation"); const no = await start("r1"); assert.equal(no.code, 3); assert.match(no.err, /Nobody has reported the building of r1/); assert.match(no.err, /"node":"build-1","data":\{"role":"Builder"/);
  await say("node.started", { run: "r1", node: "build-1", data: { role: "Builder" } }); assert.equal((await start("r1")).code, 3); await say("node.finished", { run: "r1", node: "build-1", data: { verdict: "passed", output: "- Works." } }); assert.equal((await start("r1")).code, 0); assert.equal((await start("r1", "review-2")).code, 0);
  await round("r2", "correction"); assert.equal((await start("r2", "review-3")).code, 3); await round("r3", "staging"); assert.equal((await start("r3", "review-4")).code, 0);
});
test("a planner is no reviewer: its plan neither counts as a verdict nor holds up the request", async () => {
  await run(["begin"], JSON.stringify(PAYLOAD)); await say("node.started", { run: "r1", node: "plan-1", data: { role: "Planner" } }); assert.equal((await say("node.finished", { run: "r1", node: "plan-1", data: { verdict: "passed" } })).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "home/state.json"), "utf8")).reviews, {});
  await say("node.started", { run: "r1", node: "infra-1", data: { role: "Infra/AWS" } }); assert.equal(JSON.parse(readFileSync(join(dir, "home/state.json"), "utf8")).reviews["Infra/AWS"].verdict, "not finished");
});
test("corrections go on until a session turns in circles, and repeating the same round does not count", async () => {
  await run(["begin"], JSON.stringify({ ...PAYLOAD, correctionsUsed: 5 })); const ask = (n: string) => say("correction.requested", { run: "r1", node: "a", to: "b", data: { next_run: n } });
  assert.equal((await ask("r2")).code, 0); assert.equal((await ask("r2")).code, 0); const r = await ask("r3"); assert.equal(r.code, 3); assert.match(r.err, /hand over to a person/);
});
test("without the store the work goes on, and later everything arrives once", async () => {
  await run(["begin"], JSON.stringify(PAYLOAD)); up = false;
  for (let i = 0; i < 3; i++) assert.equal((await say("heartbeat", { data: { activity: `step ${i}` } })).code, 0);
  assert.match(readFileSync(join(dir, "home/spool.jsonl"), "utf8"), /step 2/); up = true; await run(["flush"]); await run(["flush"]);
  assert.deepEqual(project([...stored.values()])!.incomplete, []); assert.equal(stored.size, 4);
  up = false; const r = await run(["close", "Finished"]); assert.equal(r.code, 0); assert.match(r.err, /could not be delivered/); assert.equal(existsSync(join(dir, "home/spool.jsonl")), false);
});
test("agents that report at the same moment do not lose or repeat numbers", async () => {
  await run(["begin"], JSON.stringify(PAYLOAD)); await Promise.all(Array.from({ length: 8 }, (_, i) => say("heartbeat", { data: { activity: `n${i}` } }))); await run(["flush"]);
  assert.deepEqual([...stored.values()].map(e => e.seq).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});
test("a report that had to be dropped shows as a gap", async () => {
  await run(["begin"], JSON.stringify(PAYLOAD)); mkdirSync(join(dir, "home/lock")); process.env.FACTORY_LOCK_WAIT = "50";
  try { const r = await say("heartbeat", { data: { activity: "x" } }); assert.equal(r.code, 0); assert.match(r.err, /dropped/); } finally { delete process.env.FACTORY_LOCK_WAIT; rmSync(join(dir, "home/lock"), { recursive: true }); }
  await run(["close", "Finished"]); assert.equal([...stored.values()].find(e => e.type === "telemetry.gap")!.data.lost, 1);
});
test("a wrong report or a broken hook never fails the work, and a hook passes nothing on", async () => {
  assert.equal((await run(["hook"], "not json")).code, 0); assert.equal((await say("heartbeat", {})).code, 0); await run(["begin"], JSON.stringify(PAYLOAD));
  const r = await say("node.finished", { run: "r1", node: "x", data: { invented: 1 } }); assert.equal(r.code, 0); assert.match(r.err, /unknown field/); assert.equal((await run(["node.started", "{broken"])).code, 0);
  await run(["hook"], JSON.stringify({ hook_event_name: "SubagentStop", agent_type: "reviewer", last_assistant_message: "PRIVATE", tool_input: { command: "PRIVATE" } }));
  const all = JSON.stringify([...stored.values()]); assert.match(all, /reviewer finished/); assert.ok(!all.includes("PRIVATE"));
});
const junit = (...t: [string, string?][]) => `<testsuites><testsuite name="s">${t.map(([n, x]) => (x ? `<testcase name="${n}"><${x}/></testcase>` : `<testcase name="${n}"/>`)).join("")}</testsuite></testsuites>`;
test("only a test that ran and passed proves a criterion", () => {
  mkdirSync(join(dir, "results")); const about = { run: "r", ticket: "t", scope: 1, head: "h", vm: "v" }, set = (xml: string, c: unknown) => { writeFileSync(join(dir, "results/api.xml"), xml); writeFileSync(join(dir, "criteria.json"), JSON.stringify(c)); return summary(dir, ["api"], about); };
  const c = [{ id: "AC1", text: "works", tests: ["works"] }, { id: "AC2", text: "refuses", tests: ["refuses"], negative: true, result: "passed" }];
  assert.equal(set(junit(["works"], ["refuses"]), c).result, "passed");
  for (const xml of [junit(), junit(["works"]), junit(["works"], ["refuses", "skipped"]), junit(["works"], ["refuses", "failure"])]) assert.equal(set(xml, c).result, "failed");
  assert.equal(set(junit(["works"]), [c[0]]).result, "failed"); assert.equal(summary(dir, ["api", "browser"], about).result, "failed"); assert.equal(summary(dir, [], about).result, "failed");
  writeFileSync(join(dir, "results/api.trx"), '<UnitTestResult testName="Ns.C.works" outcome="Passed" /><UnitTestResult testName="Ns.C.refuses" outcome="NotExecuted" />'); rmSync(join(dir, "results/api.xml")); assert.equal(summary(dir, ["api"], about).tests.skipped, 1);
  // A test program that crashed halfway: every test that it wrote down had passed.
  const trx = (outcome: string, info = "", end = "</TestRun>") => { writeFileSync(join(dir, "results/api.trx"), `<TestRun id="1"><UnitTestResult testName="Ns.C.works" outcome="Passed" /><UnitTestResult testName="Ns.C.refuses" outcome="Passed" /><ResultSummary outcome="${outcome}">${info}</ResultSummary>${end}`); return summary(dir, ["api"], about); };
  writeFileSync(join(dir, "criteria.json"), JSON.stringify(c));
  assert.deepEqual(trx("Completed").problems, []);
  for (const bad of [trx("Failed", '<RunInfos><RunInfo computerName="x" outcome="Error"><Text>The active test run was aborted. Reason: Test host process crashed</Text></RunInfo></RunInfos>'), trx("Failed"), trx("Aborted"), trx("Completed", "", "")]) { assert.equal(bad.result, "failed"); assert.match(bad.problems.join(), /cut off/); }
  const ordinary = '<TestRun id="1"><UnitTestResult testName="a" outcome="Failed" /><ResultSummary outcome="Failed"><RunInfos><RunInfo outcome="Error"><Text>[xUnit.net 00:00:00.32] OrdinaryFailure.Fails [FAIL]</Text></RunInfo></RunInfos></ResultSummary></TestRun>';
  writeFileSync(join(dir, "results/api.trx"), ordinary); assert.match(summary(dir, ["api"], about).problems.join(), /1 test of "api" failed/); assert.doesNotMatch(summary(dir, ["api"], about).problems.join(), /cut off/);
});
test("an unsafe stack is refused", () => {
  const p = "factory-dem-1-a1", ok = () => ({ name: p, volumes: { db: { name: `${p}_db` } }, networks: { default: { name: `${p}_default` } }, services: { db: { image: `mysql@sha256:${"a".repeat(64)}`, ports: [{ host_ip: "127.0.0.1", target: 3306 }] }, api: { build: { context: "." }, environment: { DB_HOST: "db" } } } }) as any;
  assert.deepEqual(unsafe(ok(), p), []);
  // A stack may use the folders of the app and of its set-up, also below /home, and nothing beside them.
  const binds = (source: string) => { const c = ok(); c.services.api.volumes = [{ type: "bind", source, target: "/x" }]; return unsafe(c, p, ["/home/user/App", "/home/user/kit/factory/projects/App"]).length; };
  for (const s of ["/home/user/App/DB", "/home/user/kit/factory/projects/App/db"]) assert.equal(binds(s), 0, s); for (const s of ["/home/user", "/home/user/App2", "/home/user/App/../.ssh", "/", "/etc", "/var/run/docker.sock"]) assert.equal(binds(s), 1, s);
  for (const change of [(c: any) => { c.volumes.db.external = true; }, (c: any) => { c.services.db.container_name = "x"; }, (c: any) => { c.services.db.privileged = true; }, (c: any) => { c.services.db.image = "mysql:8"; }, (c: any) => { delete c.services.db.ports[0].host_ip; }, (c: any) => { c.services.api.network_mode = "host"; },
    (c: any) => { c.services.api.volumes = [{ type: "bind", source: "/var/run/docker.sock", target: "/x" }]; }, (c: any) => { c.services.api.environment.DB_HOST = "live.rds.amazonaws.com"; }, (c: any) => { c.name = "other"; }]) { const c = ok(); change(c); assert.equal(unsafe(c, p).length, 1); }
});
test("the wait for staging ends by itself, and a failed deployment is not waited for", async () => {
  let t = 0; const pause = async (ms: number) => { t += ms; }, now = () => t;
  assert.deepEqual(await waitFor(async () => ({ ok: t > 60_000, seen: "new" }), 60, pause, now), { ok: true, seen: "new" });
  t = 0; assert.match((await waitFor(async () => { throw new Error(); }, 60, pause, now)).stop!, /in time/); assert.ok(t <= 3_600_000);
  t = 0; assert.equal((await waitFor(async () => ({ ok: false, stop: "failed" }), 60, pause, now)).stop, "failed"); assert.equal(t, 0);
});
test("the scripts: revision, required tests, original result, and only this ticket's stack is removed", () => {
  // Docker is a stand-in here: it writes down what it was asked. A real stack has to be tried separately.
  const repo = join(dir, "repo"), bin = join(dir, "bin"); const kit = join(dir, "kit-of-the-team/factory"), at = join(kit, "projects/App"); mkdirSync(repo); mkdirSync(bin);
  cpSync(join(KIT, "factory"), kit, { recursive: true }); mkdirSync(join(at, "tests"), { recursive: true });
  writeFileSync(join(bin, "docker"), '#!/usr/bin/env bash\necho "$*" >> "$DOCKER_LOG"\ncase "$*" in *"--format json"*config*|*config*json*) echo "$STACK";; *"config --services"*) echo "${WANTS-a}";; *"ps --services"*) [ -z "${PS_DOWN-}" ] || exit 1; if [ -n "${EARLY-}" ] && [ -e "$EARLY" ]; then rm "$EARLY"; else echo "${RUNS-a}"; fi;; "container ls"*) if [ -n "${EARLY-}" ] && [ -e "$EARLY" ]; then rm "$EARLY"; echo c1; else echo "${LEFT-}"; fi;; esac\nexit 0\n', { mode: 0o755 });
  const real = execFileSync(process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  writeFileSync(join(bin, "git"), `#!/usr/bin/env bash\n[ -z "\${GIT_DOWN-}" ] || [ "$*" != "rev-parse HEAD" ] || exit 0\nexec "${real}" "$@"\n`, { mode: 0o755 });
  writeFileSync(join(at, "profile.env"), "# test\nPROFILE=demo\nSUITES=api\n"); writeFileSync(join(at, "compose.yaml"), "services: {}\n"); writeFileSync(join(repo, "a.cs"), "1");
  writeFileSync(join(at, "tests/api.sh"), `printf '%s' '${junit(["works"], ["refuses"])}' > "$1"\nexit "\${SUITE_CODE:-0}"\n`);
  const git = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...a]); git("init", "-q", "-b", "main"); git("remote", "add", "origin", "https://github.com/o/App.git"); git("add", "-A"); git("commit", "-qm", "x");
  const p = "factory-dem-1-a1", posix = (s: string) => s.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replaceAll("\\", "/");
  const bash = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash";
  const sh = (script: string, more: Record<string, string> = {}) => { const r = spawnSync(bash, ["-c", /* no exec: on Windows it sometimes loses the exit code */ `PATH="${posix(bin)}:$PATH" bash "${posix(kit)}/"${script}; exit $?`], { cwd: repo, encoding: "utf8", env: { ...env(), FACTORY_EVENTS_URL: "", SETTLE_SECONDS: "0", PAUSE_SECONDS: "0", DOCKER_LOG: join(dir, "log"), STACK: JSON.stringify({ name: p, services: { a: { build: {} } } }), ...more } }); return { code: r.status, err: r.stderr }; };
  assert.notEqual(sh("up.sh").code, 0); // no ticket has begun
  spawnSync(process.execPath, [TOOL, "begin", JSON.stringify(PAYLOAD)], { env: { ...env(), FACTORY_EVENTS_URL: "" }, cwd: repo });
  assert.notEqual(sh("verify.sh").code, 0); // not started from this revision
  { const r = sh("up.sh", { RUNS: "" }); assert.notEqual(r.code, 0, `ended with 0: ${r.err}`); assert.match(r.err, /do not run: a/); } // Docker says yes, but nothing runs
  { const r = sh("up.sh", { WANTS: "" }); assert.notEqual(r.code, 0, `ended with 0: ${r.err}`); assert.match(r.err, /did not say which services/); } // an empty answer is no answer
  { const r = sh("up.sh", { PS_DOWN: "1" }); assert.notEqual(r.code, 0); assert.match(r.err, /docker did not answer/); } // no answer is not a yes
  assert.notEqual(sh("verify.sh").code, 0); // a failed start leaves nothing to verify
  { const r = sh("verify.sh", { GIT_DOWN: "1" }); assert.notEqual(r.code, 0); assert.match(r.err, /Git did not name/); } // nor are two empty answers the same revision
  const u = sh("up.sh"); assert.equal(u.code, 0, u.err); mkdirSync(join(repo, "evidence"), { recursive: true });
  writeFileSync(join(repo, "evidence/criteria.json"), JSON.stringify([{ id: "AC1", text: "", tests: ["works"] }, { id: "AC2", text: "", tests: ["refuses"], negative: true }]));
  const v = sh("verify.sh"); assert.equal(v.code, 0, v.err); assert.equal(JSON.parse(readFileSync(join(repo, "evidence/summary.json"), "utf8")).result, "passed");
  assert.equal(sh("verify.sh", { SUITE_CODE: "5" }).code, 5); assert.equal(JSON.parse(readFileSync(join(repo, "evidence/summary.json"), "utf8")).result, "failed"); // every test passed, but the script did not
  { const suite = join(at, "tests/unit.sh"), profile = join(at, "profile.env"), kept = readFileSync(profile, "utf8"); writeFileSync(suite, "exit 77\n"); writeFileSync(profile, kept.replace("SUITES=api", "SUITES=unit api")); const r = sh("verify.sh"), s = () => JSON.parse(readFileSync(join(repo, "evidence/summary.json"), "utf8")); assert.equal(r.code, 0, r.err); assert.deepEqual([s().result, s().absent], ["passed", ["unit"]]); // the repository has none, and it says so
    writeFileSync(suite, "exit 1\n"); assert.equal(sh("verify.sh").code, 1); assert.equal(s().result, "failed"); writeFileSync(profile, kept); }
  // A file that builds SQL on purpose is named beside the project's set-up, never in the app's repository.
  { const profile = join(at, "profile.env"), kept = readFileSync(profile, "utf8"), tool = () => spawnSync(process.execPath, [join(kit, "factory.mjs"), "rules"], { cwd: repo, encoding: "utf8", env: env() }).status; writeFileSync(join(repo, "q.ts"), 'const q = "SELECT a FROM b WHERE c = " + d;\n'); assert.equal(tool(), 1); writeFileSync(profile, `${kept}SQL_BUILDERS=q.ts\n`); assert.equal(tool(), 0); writeFileSync(profile, kept); rmSync(join(repo, "q.ts")); }
  assert.equal(git("status", "--porcelain").toString(), ""); assert.deepEqual(readdirSync(repo).filter(f => f !== ".git").sort(), ["a.cs", "evidence"]); // nothing of the factory in the app's repository, and its evidence never gets into a commit
  assert.equal(sh("down.sh 7").code, 7);
  { const r = sh("down.sh", { LEFT: "c1" }); assert.notEqual(r.code, 0); assert.match(r.err, /could not be removed/); } // Docker says yes, but a container stays
  const early = join(dir, "early"); for (const s of ["down.sh", "up.sh"]) { writeFileSync(early, ""); const r = sh(s, { EARLY: posix(early) }); assert.equal(r.code, 0, r.err); assert.ok(!existsSync(early)); } // it ends early once: done again
  const log = readFileSync(join(dir, "log"), "utf8").split("\n").filter(l => /down|up /.test(l)); assert.ok(log.length >= 2); for (const l of log) assert.match(l, new RegExp(`^compose -p ${p} `)); assert.ok(!/prune/.test(log.join()));
  writeFileSync(join(at, "profile.env"), "PROFILE=demo\nPATH=/evil\n"); assert.notEqual(sh("up.sh").code, 0);
  git("remote", "set-url", "origin", "https://github.com/o/Unknown"); assert.match(sh("up.sh").err, /has no test set-up/);
});
test("a session sees what the other open tickets change, in a shallow copy too, and merged work is gone from the list", async () => {
  const hub = join(dir, "hub.git"), far = join(dir, "far"), near = join(dir, "near"), at = (where: string) => (...a: string[]) => execFileSync("git", ["-C", where, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", hub]); execFileSync("git", ["init", "-q", "-b", "main", far]); const g = at(far), put = (f: string, t: string, m: string) => { writeFileSync(join(far, f), t); g("add", "-A"); g("commit", "-qm", m); };
  g("remote", "add", "origin", hub); put("list.js", "1\n2\n3\n", "one"); put("other.js", "1\n", "two"); const start = g("rev-parse", "HEAD");
  const branch = (n: number, f: string, t: string) => { g("checkout", "-q", "-B", `claude/cu-dem-${n}-a1`, start); put(f, t, `DEM-${n}`); };
  branch(2, "list.js", "1\n2\n3\nsorted\n"); branch(3, "done.js", "x\n"); g("checkout", "-q", "main"); g("merge", "-q", "--squash", "claude/cu-dem-3-a1"); g("commit", "-qm", "DEM-3 merged by a person"); g("push", "-q", "origin", "--all");
  execFileSync("git", ["clone", "-q", "--depth", "1", "--single-branch", `file:///${hub.replaceAll("\\", "/").replace(/^\//, "")}`, near]); const n = at(near); n("checkout", "-qb", PAYLOAD.branch);
  const look = async () => { const r = await new Promise<{ code: number; out: string }>(ok => execFile(process.execPath, [TOOL, "others"], { env: env(), cwd: near }, (e, out) => ok({ code: e ? Number((e as any).code) : 0, out }))); assert.equal(r.code, 0); return r.out; };
  const other = (n: number) => ({ ticket: `DEM-${n}`, title: `Work ${n}`, status: "Production PR", branch: `claude/cu-dem-${n}-a1` });
  await run(["begin"], JSON.stringify({ ...PAYLOAD, others: [other(2), other(3), other(4), { ...other(5), branch: "--upload-pack=x" }] }));
  const first = await look(); assert.match(first, /- DEM-2 \(Production PR\): Work 2\n  branch claude\/cu-dem-2-a1, changes list\.js\n/); assert.doesNotMatch(first, /DEM-[345]|You change/); // merged, never pushed, and no branch of ours
  assert.match(n("diff", "refs/remotes/origin/main...refs/remotes/origin/claude/cu-dem-2-a1", "--", "list.js"), /\+sorted/); // the command that it names works
  writeFileSync(join(near, "list.js"), "1\n2\n3\nfiltered\n"); n("commit", "-qam", "DEM-1"); assert.match(await look(), /You change the same: list\.js/);
  n("remote", "set-url", "origin", join(dir, "gone")); assert.match(await look(), /could not be looked up/); // never in the way
});
