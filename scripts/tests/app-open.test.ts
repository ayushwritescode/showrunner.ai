// Showrunner Local, opened by the command /showrunner: it goes on after the command, and nobody but Showrunner gets the key.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { APP, around, home, PORT, shop, top } from "./app.bench.ts";

const run = (what: string, more: Record<string, string> = {}, cwd = shop) => new Promise<{ code: number | null; out: string }>(done => { const c = spawn(process.execPath, [APP, what], { cwd, env: { ...around(), ...more } }); let out = ""; c.stdout.on("data", d => out += d); c.stderr.on("data", d => out += d); c.on("close", code => done({ code, out })); });
const key = () => readFileSync(join(home, "key"), "utf8").trim(), from = `http://127.0.0.1:${PORT}`;
const call = async (what: string, body: object = {}) => { const r = await fetch(`${from}/api/${what}`, { method: "POST", headers: { origin: from, cookie: `showrunner_${PORT}=${key()}`, "content-type": "application/json" }, body: JSON.stringify(body) }); return r.json() as any; };
const version = async () => ((await (await fetch(`${from}/api/who?n=1`)).json()) as any).version, dead = () => fetch(from).then(() => false, () => true);
after(() => run("stop"));

test("another program on the address is left alone, and never gets the key", async () => {
  const got: string[] = [], other = createServer((q, r) => { got.push(q.url + JSON.stringify(q.headers)); r.end("{}"); }); await new Promise<void>(r => other.listen(PORT, "127.0.0.1", r));
  for (const what of ["open", "stop", ""]) { const r = await run(what); assert.equal(r.code, 1, r.out); assert.match(r.out, /Another program uses/); }
  assert.ok(got.length); assert.ok(!got.join().includes(key())); await new Promise(r => { other.close(r); other.closeAllConnections(); });
});

test("open starts it with this project, comes back, and shows the same one the next time", async () => {
  const r = await run("open"); assert.equal(r.code, 0, r.out); assert.match(r.out, /open in the browser, with the project shop/); assert.ok(!r.out.includes(key()), "the key is not printed"); assert.ok(!readFileSync(join(home, "log.txt"), "utf8").includes(key()));
  const s = await call("state"); assert.deepEqual([s.projects.length, s.here], [1, "shop"]); const again = await run("open", {}, top); assert.equal(again.code, 0); assert.match(again.out, /which code to use/); assert.equal((await call("state")).projects.length, 1);
});

test("after an update the new version takes over, but not while an agent is at work", async () => {
  await run("stop"); const old = join(top, "old"); mkdirSync(old); writeFileSync(join(old, "plugin.json"), '{"version":"0.0.1"}'); assert.equal((await run("open", { SHOWRUNNER_PLUGIN: old })).code, 0); assert.equal(await version(), "0.0.1");
  const w = (await call("ticket", { project: "shop", title: "HANG on" })).workflow; for (let i = 0; i < 200 && !(await call("state")).busy.includes(w); i++) await new Promise(r => setTimeout(r, 100));
  assert.match((await run("open")).out, /An agent is at work/); assert.equal(await version(), "0.0.1"); await call("press", { workflow: w, order: "Cancel" }); for (let i = 0; i < 200 && (await call("state")).busy.length; i++) await new Promise(r => setTimeout(r, 100));
  const r = await run("open"); assert.equal(r.code, 0, r.out); assert.notEqual(await version(), "0.0.1");
});

test("stop ends it, and neither an agent nor a session in the cloud opens it", async () => {
  assert.match((await run("stop")).out, /has stopped/); assert.ok(await dead()); assert.match((await run("stop")).out, /not running/);
  for (const [more, why] of [[{ SHOWRUNNER_ATTEMPT: "a1" }, /agent at work/], [{ CLAUDE_CODE_REMOTE: "true" }, /in the cloud/]] as const) { const r = await run("open", more); assert.equal(r.code, 1); assert.match(r.out, why); } assert.ok(await dead());
});
