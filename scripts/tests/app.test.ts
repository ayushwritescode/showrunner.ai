// Showrunner Local as it is shipped, with a stand-in for the agent and for GitHub's program. Nothing here reaches a real service.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../pack.ts";
const PLUGIN = fileURLToPath(new URL("../../plugins/showrunner/", import.meta.url)), APP = join(PLUGIN, "app/showrunner.mjs"), TOOL = join(PLUGIN, "skills/ticket/scripts/showrunner.mjs"), top = mkdtempSync(join(tmpdir(), "sr-app-")), bin = join(top, "bin"), home = join(top, "home"), PORT = 20_000 + Math.floor(Math.random() * 20_000);

/** The agent: does what the ticket's text says, with the real ticket tool. */
const AGENT = `import { execFileSync, spawn } from "node:child_process"; import { appendFileSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2), say = o => console.log(JSON.stringify(o)); if (args[0] === "--version") { console.log("9.9.9 (Claude Code)"); process.exit(0); } if (args[0] === "auth") { console.log('{"loggedIn":true}'); process.exit(0); }
const words = readFileSync(0, "utf8"), again = args.includes("--resume"); appendFileSync(${JSON.stringify(join(top, "calls.jsonl"))}, JSON.stringify({ args, words, cwd: process.cwd(), nested: process.env.CLAUDECODE ?? null }) + "\\n");
const run = (f, ...a) => execFileSync(f, a, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }), tool = (...a) => run(process.execPath, ${JSON.stringify(TOOL)}, ...a), git = (...a) => run("git", "-c", "user.name=T", "-c", "user.email=t@example.com", ...a), put = (n, v) => { mkdirSync("evidence", { recursive: true }); writeFileSync("evidence/" + n, JSON.stringify(v)); return "evidence/" + n; };
say({ type: "system", subtype: "init", session_id: "11111111-2222-4333-8444-555555555555" }); const text = t => say({ type: "assistant", message: { content: [{ type: "text", text: t }] } });
if (/CRASH/.test(words)) { console.error("the agent fell over"); process.exit(3); }
if (/HANG/.test(words)) { const c = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"]); writeFileSync(${JSON.stringify(join(top, "child.txt"))}, String(c.pid)); text("Working on it"); setInterval(() => {}, 1000); }
else if (/ASK/.test(words) && !again) { text("Should cancelled orders be shown?"); say({ type: "result", subtype: "success", result: "Should cancelled orders be shown?" }); }
else { say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "npm test", description: "Runs the tests" } }] } });
  tool("start", put("ticket.json", { title: "Own orders", ticket: "SHOP-12", base: "main", criteria: [{ text: "Sees own orders" }, { text: "Sees no others", refuses: true }] }));
  const judge = (verdict, second, findings = []) => { tool("test", "node", "--version"); tool("review", "reviewer-tester"); tool("verdict", "reviewer-tester", put("v.json", { verdict, findings, seen: [{ id: "AC1", tried: "GET /orders", saw: "200", result: "met" }, { id: "AC2", tried: "GET /orders/9", saw: second === "met" ? "404" : "200", result: second }] })); };
  writeFileSync("orders.js", "export const orders = 1;\\n"); git("add", "orders.js"); git("commit", "-qm", "Own orders only"); if (/their/.test(words)) judge("returned", "unmet", ["Order 9 opens for everybody"]);
  writeFileSync("orders.js", "export const orders = 2;\\n"); git("commit", "-qam", "Check the owner"); judge("accepted", "met"); say({ type: "result", subtype: "success", result: "First part" }); text("It is ready"); say({ type: "result", subtype: "success", result: "It is ready" }); if (/their/.test(words)) setInterval(() => {}, 1000); }`;
const GH = `import { appendFileSync, readFileSync } from "node:fs"; const a = process.argv.slice(2); if (a[0] === "--version") console.log("gh version 9.9.9"); else if (a[0] === "issue") console.log(JSON.stringify([{ number: 7, title: "Broken total", body: "It adds twice", url: "https://github.com/ann/shop/issues/7", labels: [{ name: "bug" }] }]));
else if (a[1] === "create") { appendFileSync(${JSON.stringify(join(top, "pr.txt"))}, a.join(" ") + "\\n" + readFileSync(a[a.indexOf("--body-file") + 1], "utf8")); console.log("https://github.com/ann/shop/pull/5"); } else if (a[1] === "list") console.log("[]");`;
mkdirSync(bin); for (const [name, code] of [["claude", AGENT], ["gh", GH]] as const) { writeFileSync(join(bin, `${name}.mjs`), code);
  if (process.platform === "win32") writeFileSync(join(bin, `${name}.cmd`), `@"%~dp0\\${name}.mjs" %*\r\n`); else { writeFileSync(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, name)}.mjs" "$@"\n`); chmodSync(join(bin, name), 0o755); } }
const shop = join(top, "shop"), far = join(top, "far.git"), git = (at: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...a], { cwd: at, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
mkdirSync(shop); git(top, "init", "-q", "--bare", "-b", "main", far); git(shop, "init", "-q", "-b", "main"); writeFileSync(join(shop, "app.js"), "export const a = 1;\n"); git(shop, "add", "."); git(shop, "commit", "-qm", "app");
git(shop, "config", `url.${far.replace(/\\/g, "/")}.insteadOf`, "https://github.com/ann/shop.git"); git(shop, "remote", "add", "origin", "https://github.com/ann/shop.git"); git(shop, "push", "-q", "origin", "main"); writeFileSync(join(shop, "mine.txt"), "not committed");

let app: ChildProcess, key = "", printed = "";
async function begin() { const { PATH, Path, ...env } = process.env; app = spawn(process.execPath, [APP], { cwd: shop, env: { ...env, PATH: `${bin}${delimiter}${PATH ?? Path}`, SHOWRUNNER_HOME: home, SHOWRUNNER_PORT: String(PORT), SHOWRUNNER_QUIET: "1", SHOWRUNNER_QUIET_SECONDS: "2", CLAUDECODE: "1" } });
  app.on("exit", (c, s) => { printed += `\n[the app ended: ${c} ${s} ${new Date().toISOString()}]\n`; }); app.stdout!.on("data", d => printed += d); app.stderr!.on("data", d => printed += d); await until(() => /\?key=(\S+)/.test(printed)); key = /\?key=(\S+)/.exec(printed)![1]!; }
async function until(f: () => unknown | Promise<unknown>, ms = 40_000) { const end = Date.now() + ms; for (;;) { if (await f()) return; if (Date.now() > end) throw new Error(`Waited in vain: ${f}\n${printed.slice(-1500)}`); await new Promise(r => setTimeout(r, 150)); } }
const ask = (path: string, o: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) => new Promise<{ code: number; text: string; headers: any }>((done, no) => { const r = request({ host: "127.0.0.1", port: PORT, path, method: o.method ?? "GET", headers: { host: `127.0.0.1:${PORT}`, ...o.headers } }, a => { let t = ""; a.on("data", d => t += d); a.on("end", () => done({ code: a.statusCode!, text: t, headers: a.headers })); }); r.on("error", no); r.end(o.body === undefined ? undefined : JSON.stringify(o.body)); });
const mine = () => ({ cookie: `showrunner_${PORT}=${key}`, origin: `http://127.0.0.1:${PORT}`, "content-type": "application/json" });
const call = async (what: string, body: object = {}) => { const r = await ask(`/api/${what}`, { method: "POST", headers: mine(), body }); return { code: r.code, ...JSON.parse(r.text) }; };
const row = async (w: string) => JSON.parse((await ask("/api/tickets", { headers: mine() })).text).find((r: any) => r.workflow === w), events = async (w: string) => JSON.parse((await ask(`/api/events?workflow=${w}&after=0`, { headers: mine() })).text) as any[];
const ticket = async (title: string, more: object = {}) => (await call("ticket", { project: "shop", title, text: title, ...more })).workflow as string, at = (w: string, state: string) => until(async () => (await row(w)).state === state);
const calls = () => readFileSync(join(top, "calls.jsonl"), "utf8").trim().split("\n").map(l => JSON.parse(l));
after(() => { app?.kill(); if (process.env.SHOW) console.error(printed.replace(/key=\S+/, "key=(hidden)")); });

test("the packed app is the tested code", async () => assert.equal(readFileSync(APP, "utf8"), await build("app"), "npm run pack:local"));

test("only this person's browser gets in", async () => {
  await begin(); const get = (headers: Record<string, string>, path = "/api/tickets") => ask(path, { headers }).then(r => r.code);
  assert.equal(await get({}), 401); assert.equal(await get({ cookie: `showrunner_${PORT}=wrong` }), 401); assert.equal(await get({ ...mine(), host: "evil.example" }), 403); assert.equal(await get({ ...mine(), origin: "https://evil.example" }), 403); assert.equal(await get(mine()), 200);
  const post = (headers: Record<string, string>) => ask("/api/state", { method: "POST", headers, body: {} }).then(r => r.code), { origin, ...without } = mine(); assert.equal(await post(without), 403); assert.equal(await post({ ...mine(), origin: "null" }), 403); assert.equal(await post({ ...mine(), "content-type": "text/plain" }), 403); assert.equal(await post(mine()), 200); assert.ok(origin);
  assert.equal(await get({}, "/?key=wrong"), 403); const door = await ask(`/?key=${key}`); assert.equal(door.code, 303); assert.match(door.headers["set-cookie"][0], /HttpOnly; SameSite=Strict/);
  const page = await ask("/", { headers: mine() }); assert.match(page.text, /Showrunner Local/); assert.match(page.headers["content-security-policy"], /connect-src 'self'/); assert.equal(page.headers["access-control-allow-origin"], undefined);
  assert.equal(await get(mine(), "/..%2f..%2fplugin.json"), 404); assert.equal(await get(mine(), "/%2e%2e/showrunner.mjs"), 404);
});

test("a typed ticket is built, returned, repaired and ready, and the developer's own folder stays as it was", async () => {
  await until(async () => { const s = await call("state"); return s.ready && s.projects.length; }); const s = await call("state"); assert.equal(s.projects[0].github, "ann/shop"); assert.equal(s.projects[0].base, "main");
  const w = await ticket("Customers see only \"their\" orders & nothing else %PATH%"); assert.match(w, /^wf-T-1-1$/); await at(w, "Production PR"); const l = await events(w), r = await row(w), m = await call("more", { workflow: w });
  assert.deepEqual(l.map(e => e.cursor), l.map((_, i) => i + 1)); assert.equal(r.incomplete, false); assert.equal(r.corrections, 1); assert.equal(r.attempt, 1);
  assert.deepEqual(l.filter(e => e.type === "node.finished").map(e => e.data.verdict), ["passed", "returned", "passed", "accepted"]); assert.ok(l.some(e => e.type === "finding.resolved")); assert.ok(l.some(e => e.type === "heartbeat"));
  assert.match(m.request, /Sees no others[^]*reviewer-tester/); assert.equal(git(shop, "rev-parse", "--abbrev-ref", "HEAD"), "main"); assert.equal(git(shop, "status", "--porcelain"), "?? mine.txt"); assert.ok(!existsSync(join(shop, "orders.js")));
  const c = calls()[0]; assert.equal(c.nested, null); assert.match(c.words, /nothing else %PATH%/); assert.ok(!c.args.some((a: string) => /PATH%|bypass|dangerously/i.test(a))); assert.ok(c.cwd.includes("work"));
  assert.throws(() => git(far, "rev-parse", "--verify", m.branch), "nothing is pushed by itself");
  const pr = await call("pull", { workflow: w }); assert.equal(pr.url, "https://github.com/ann/shop/pull/5"); assert.ok(git(far, "rev-parse", "--verify", m.branch)); assert.match(readFileSync(join(top, "pr.txt"), "utf8"), /--repo ann\/shop --base main[^]*Seen working/);
  assert.equal((await call("finish", { workflow: w })).code, 200); assert.equal((await row(w)).state, "Released"); assert.ok((await call("more", { workflow: w })).request, "the text stays after the folder is gone");
});

test("a question waits for an answer, and the same conversation goes on with it", async () => {
  const w = await ticket("ASK about orders", { ticket: "SHOP-12" }); await at(w, "Needs attention"); assert.match((await call("more", { workflow: w })).said, /cancelled orders/);
  assert.equal((await call("answer", { workflow: w, words: "Yes, show them" })).code, 200); await at(w, "Production PR"); const c = calls().at(-1); assert.ok(c.args.includes("--resume")); assert.equal(c.words, "Yes, show them"); assert.equal((await row(w)).attempt, 2); assert.equal((await row(w)).incomplete, false);
});

test("a crash is said, one ticket runs at a time, and stop ends everything that it started", async () => {
  const bad = await ticket("CRASH"); await at(bad, "Needs attention"); assert.match((await row(bad)).reason, /fell over|code 3/);
  const one = await ticket("HANG"), two = await ticket("The next one"); await until(() => existsSync(join(top, "child.txt"))); assert.equal((await row(two)).state, "Queued"); const child = Number(readFileSync(join(top, "child.txt"), "utf8")), lives = () => { try { process.kill(child, 0); return true; } catch { return false; } }; assert.ok(lives());
  assert.equal((await call("press", { workflow: one, order: "Hold" })).code, 200); await at(one, "On hold"); await until(() => !lives()); await at(two, "Production PR");
});

test("after a restart nothing is lost, and what was at work says so", async () => {
  const w = await ticket("HANG again"); await until(async () => (await call("more", { workflow: w })).output.length); const before = (await events(w)).length, left = Number(readFileSync(join(top, "child.txt"), "utf8")); app.kill("SIGKILL"); await new Promise(r => app.once("exit", r)); printed = ""; await begin();
  await at(w, "On hold"); const r = await row(w); assert.match(r.reason, /was closed/); assert.throws(() => process.kill(left, 0), "the agent from before is ended"); assert.ok((await events(w)).length > before); assert.equal((await call("press", { workflow: w, order: "Cancel" })).code, 200); await at(w, "Cancelled");
});

test("what does not fit is refused, and an issue comes in from GitHub", async () => {
  assert.match((await call("ticket", { project: "shop", title: " " })).error, /what you want/); assert.match((await call("ticket", { project: "nope", title: "x" })).error, /project/); assert.match((await call("ticket", { project: "shop", title: "x", ticket: "../x" })).error, /number/); assert.match((await call("project", { folder: top })).error, /no Git repository/);
  assert.equal((await ask("/api/constructor", { method: "POST", headers: mine(), body: {} })).code, 404); const i = JSON.parse((await ask("/api/issues", { method: "POST", headers: mine(), body: { project: "shop" } })).text); assert.deepEqual([i[0].ticket, i[0].bug], ["7", true]);
  const w = await ticket("Later", { start: false, ticket: "7" }); assert.match((await call("ticket", { project: "shop", title: "Once more", ticket: "7" })).error, /here already: "Later"/); assert.equal((await row(w)).state, "On hold"); assert.equal((await call("press", { workflow: w, order: "Cancel" })).code, 200);
});
