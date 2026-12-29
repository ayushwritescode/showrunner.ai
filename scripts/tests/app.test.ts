// Showrunner Local: who gets in, a ticket from its text to the pull request, and what it knows about a project.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "../pack.ts";
import { APP, app, ask, at, begin, call, calls, events, far, git, mine, PORT, printedKey, row, shop, ticket, top, until } from "./app.bench.ts";

test("the packed app is the tested code", async () => assert.equal(readFileSync(APP, "utf8"), await build("app"), "npm run pack:local"));

test("only this person's browser gets in", async () => {
  await begin(); const get = (headers: Record<string, string>, path = "/api/tickets") => ask(path, { headers }).then(r => r.code);
  assert.equal(await get({}), 401); assert.equal(await get({ cookie: `showrunner_${PORT}=wrong` }), 401); assert.equal(await get({ ...mine(), host: "evil.example" }), 403); assert.equal(await get({ ...mine(), origin: "https://evil.example" }), 403); assert.equal(await get(mine()), 200);
  const post = (headers: Record<string, string>) => ask("/api/state", { method: "POST", headers, body: {} }).then(r => r.code), { origin, ...without } = mine(); assert.equal(await post(without), 403); assert.equal(await post({ ...mine(), origin: "null" }), 403); assert.equal(await post({ ...mine(), "content-type": "text/plain" }), 403); assert.equal(await post(mine()), 200); assert.ok(origin);
  assert.equal(await get({}, "/?key=wrong"), 403); const door = await ask(`/?key=${printedKey()}`); assert.equal(door.code, 303); assert.match(door.headers["set-cookie"][0], /HttpOnly; SameSite=Strict/);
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

test("settings files are asked about once, by name only, and what a ticket found out about the project goes to the next one", async () => {
  const list = async () => JSON.parse((await ask("/api/settings", { method: "POST", headers: mine(), body: { project: "shop" } })).text), shopNow = async () => (await call("state")).projects[0];
  assert.deepEqual(await list(), [{ name: ".env", live: false }, { name: ".env.production", live: true }, { name: "config/local.json", live: false }]); assert.equal((await shopNow()).settings, undefined); assert.deepEqual(calls()[0].files, [], "nothing is copied before the answer"); assert.match(calls()[0].words, /No local settings files were copied/);
  assert.match((await call("settings", { project: "shop", files: ["../app.js"] })).error, /from the list/); assert.match((await call("settings", { project: "shop", files: ["notes.txt"] })).error, /from the list/); assert.equal((await call("settings", { project: "shop", files: [".env"] })).code, 200); assert.deepEqual((await shopNow()).settings, [".env"]);
  const how = (await shopNow()).how; assert.match(how, /npm ci/); assert.doesNotMatch(how, /hunter2/, "no password in the notes");
  assert.equal((await call("how", { project: "shop", how: "My own notes: npm ci" })).code, 200); const w = await ticket("Second one"); await at(w, "Production PR"); const c = calls().at(-1); assert.deepEqual(c.files, [".env"]); assert.match(c.words, /npm ci/); assert.match(c.words, /copied here[^]*\.env/); assert.doesNotMatch(JSON.stringify(c) + JSON.stringify(await events(w)) + JSON.stringify(await call("more", { workflow: w })), /only-for-here/, "what is in it goes nowhere");
  assert.equal((await shopNow()).how, "My own notes: npm ci", "what the developer wrote stays"); assert.equal(git(shop, "ls-tree", "-r", "--name-only", (await call("more", { workflow: w })).branch).includes(".env"), false); assert.equal((await call("how", { project: "shop", how: "Start: npm run dev" })).code, 200); assert.equal((await shopNow()).how, "Start: npm run dev"); assert.equal((await call("state")).here, "shop"); assert.equal((await call("press", { workflow: w, order: "Cancel" })).code, 200);
  // What the copy lacks is said on the ticket's page, not only in the window of the program.
  assert.deepEqual((await call("more", { workflow: w })).missing, []); const env = readFileSync(join(shop, ".env")); rmSync(join(shop, ".env")); git(shop, "-c", "user.name=Ann", "-c", "user.email=ann@example.com", "commit", "-q", "--allow-empty", "-m", "Not pushed");
  const v = await ticket("Third one"); await at(v, "Production PR"); assert.match((await call("more", { workflow: v })).missing.join("\n"), /^One commit of your branch main[^]*\n\.env, because it is no longer in your folder$/); writeFileSync(join(shop, ".env"), env); assert.equal((await call("press", { workflow: v, order: "Cancel" })).code, 200);
});

