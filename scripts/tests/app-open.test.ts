// Showrunner Local, opened by the command /showrunner: it goes on after the command, and nobody but Showrunner gets the key.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { APP, around, home, PORT, shop, top } from "./app.bench.ts";

const run = (what: string | string[], more: Record<string, string> = {}, cwd = shop, says = "") => new Promise<{ code: number | null; out: string }>(done => { const c = spawn(process.execPath, [APP, ...[what].flat()], { cwd, env: { ...around(), ...more } }); c.stdin.on("error", () => {}); c.stdin.end(says); let out = ""; c.stdout.on("data", d => out += d); c.stderr.on("data", d => out += d); c.on("close", code => done({ code, out })); });
const key = () => readFileSync(join(home, "key"), "utf8").trim(), from = `http://127.0.0.1:${PORT}`;
const call = async (what: string, body: object = {}) => { const r = await fetch(`${from}/api/${what}`, { method: "POST", headers: { origin: from, cookie: `showrunner_${PORT}=${key()}`, "content-type": "application/json" }, body: JSON.stringify(body) }); return r.json() as any; };
const version = async () => ((await (await fetch(`${from}/api/who?n=1`)).json()) as any).version, dead = () => fetch(from).then(() => false, () => true);
after(() => run("stop"));

test("another program on the address is left alone, and never gets the key", async () => {
  const got: string[] = [], other = createServer((q, r) => { got.push(q.url + JSON.stringify(q.headers)); r.end("{}"); }); await new Promise<void>(r => other.listen(PORT, "127.0.0.1", r));
  for (const what of ["open", "stop", ""]) { const r = await run(what); assert.equal(r.code, 1, r.out); assert.match(r.out, /Another program uses/); }
  assert.ok(got.length); assert.ok(!got.join().includes(key())); await new Promise(r => { other.close(r); other.closeAllConnections(); });
});

const windows = () => { try { return readFileSync(join(top, "windows.txt"), "utf8").trim().split("\n"); } catch { return []; } };
test("until set-up is done only its window opens, with a code that works once, and a ticket waits for it", async () => {
  const r = await run("open", { SHOWRUNNER_QUIET: "" }); assert.equal(r.code, 0, r.out); assert.match(r.out, /Set-up is open in a window of its own\. It still needs: which settings files/); for (let i = 0; i < 100 && !windows().length; i++) await new Promise(r => setTimeout(r, 100));
  const url = /^--app=(http\S+)$/.exec(windows()[0] ?? "")?.[1] ?? ""; assert.ok(url.startsWith(`${from}/?key=`), url); for (const x of [url, r.out, readFileSync(join(home, "log.txt"), "utf8")]) assert.ok(!x.includes(key()), "the key is shown to nobody");
  const first = await fetch(url, { redirect: "manual" }), second = await fetch(url, { redirect: "manual" }); assert.equal(first.status, 303); assert.ok(first.headers.get("set-cookie")?.includes("HttpOnly")); assert.equal(second.status, 403); assert.equal(second.headers.get("set-cookie"), null);
  const b = await call("begin"); assert.deepEqual([b.project.id, b.needs, b.files.map((f: any) => f.name)], ["shop", ["files"], [".env", ".env.production", "config/local.json"]]);
  assert.match((await run(["new", "--project", "shop"], {}, top, "Sees own orders")).out, /^T-1 is made, .* It begins by itself when set-up is done, .* which settings files/); assert.match((await run(["new"], {}, shop, "Not this one")).out, /^T-2 is made/); assert.match((await run(["hold", "T-2"])).out, /On hold/);
  const t = await call("more", { workflow: "wf-T-1-1" }); assert.deepEqual([t.folder, t.output], [null, []], "nothing began yet"); const waits = run(["wait", "T-1"]); await call("settings", { project: "shop", files: [] }); assert.match((await waits).out, /^T-1 is checked and ready/);
  assert.match((await run("list")).out, /^T-2 {2}On hold/m, "what was held stays held"); for (const n of ["T-1", "T-2"]) await run(["cancel", n]);
});

test("after that no window opens, and a ticket is made, answered and brought back in the conversation", async () => {
  const was = windows().length; assert.match((await run("open", { SHOWRUNNER_QUIET: "" })).out, /Set-up is done, for the project shop\. Ask/);
  assert.equal((await run(["new"], {}, shop, "https://app.example.com/t/1")).code, 1); assert.match((await run("list")).out, /No open tickets/);
  const lost = await run(["new"], {}, top, "Sees own orders"); assert.equal(lost.code, 1, lost.out); assert.match(lost.out, /no Git repository in this folder\. Go to .* one of: shop/); assert.match((await run("list")).out, /No open tickets/, "never in the wrong code");
  const r = await run(["new", "--kind", "bug", "--project", "shop"], { SHOWRUNNER_QUIET: "" }, top, 'ASK about "own" orders & $HOME `x` ä\nBob sees 100 % of them\n'); assert.match(r.out, /^T-3 is made, in the project shop\. An agent begins now/); assert.equal(windows().length, was, "no window");
  assert.match((await run("list")).out, /^T-3 {2}\S.* {2}shop {2}ASK about "own" orders & \$HOME `x` ä/); const t = (await call("more", { workflow: "wf-T-3-1" })); assert.equal(t.text, "Bob sees 100 % of them");
  assert.match((await run(["wait", "T-3"])).out, /^T-3 waits for the user\. Should cancelled orders be shown\?/); assert.match((await run(["answer", "T-3"], {}, shop, "Yes, them too")).out, /goes on/);
  const done = (await run(["wait", "t-3"])).out; assert.match(done, /^T-3 is checked and ready\. Nothing is pushed yet\. Branch: ticket\//); assert.match(done, /Seen working/); assert.match((await run("list")).out, /^T-3 {2}Checked and ready/m); assert.match((await run(["pull", "T-3"])).out, /Pull request: https:\/\/github\.com\/ann\/shop\/pull\/5/); assert.match((await run(["cancel", "T-3"])).out, /Cancelled/);
  assert.match((await run(["wait", "T-9"])).out, /no ticket T-9/); assert.match((await run("dashboard", { SHOWRUNNER_QUIET: "" })).out, /dashboard is open in a window/);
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
