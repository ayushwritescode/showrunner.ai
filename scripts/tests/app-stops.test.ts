// Showrunner Local: everything that interrupts a ticket.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { again, ask, at, begin, call, calls, events, looks, mine, row, ticket, top, until } from "./app.bench.ts";

test("it starts", begin);

test("an agent that is cut off goes on by itself, but not for ever", async () => {
  const w = await ticket("CUT in the middle"); await at(w, "Production PR"); assert.ok((await row(w)).attempt >= 2); const c = calls().at(-1); assert.ok(c.args.includes("--resume")); assert.match(c.words, /cut off/); assert.ok((await events(w)).some(e => e.type === "attempt.ended" && /Cut off/.test(e.data.reason)));
  const bad = await ticket("CUT ALWAYS"); await at(bad, "Needs attention"); assert.equal((await row(bad)).attempt, 3); assert.equal((await call("press", { workflow: bad, order: "Cancel" })).code, 200);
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

/** Ended. In a container an ended program without a parent can stay in the list, as state Z. */
const gone = (pid: number) => { try { process.kill(pid, 0); } catch { return true; } try { return /^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
test("after a restart nothing is lost, and what was at work says so", async () => {
  const w = await ticket("HANG again"); await until(async () => (await call("more", { workflow: w })).output.length); const before = (await events(w)).length, left = Number(readFileSync(join(top, "child.txt"), "utf8")); await again();
  await at(w, "On hold"); const r = await row(w); assert.match(r.reason, /was closed/); await until(() => gone(left)); /* the agent from before is ended */ assert.ok((await events(w)).length > before); assert.equal((await call("press", { workflow: w, order: "Cancel" })).code, 200); await at(w, "Cancelled");
});

test("what does not fit is refused, and an issue comes in from GitHub", async () => {
  assert.match((await call("ticket", { project: "shop", title: " " })).error, /what you want/); assert.match((await call("ticket", { project: "nope", title: "x" })).error, /project/); assert.match((await call("ticket", { project: "shop", title: "x", ticket: "../x" })).error, /number/); assert.match((await call("project", { folder: top })).error, /no Git repository/);
  assert.equal((await ask("/api/constructor", { method: "POST", headers: mine(), body: {} })).code, 404); const i = JSON.parse((await ask("/api/issues", { method: "POST", headers: mine(), body: { project: "shop" } })).text); assert.deepEqual([i[0].ticket, i[0].bug], ["7", true]);
  const w = await ticket("Later", { start: false, ticket: "7" }); assert.match((await call("ticket", { project: "shop", title: "Once more", ticket: "7" })).error, /here already: "Later"/); assert.equal((await row(w)).state, "On hold"); assert.equal((await call("press", { workflow: w, order: "Cancel" })).code, 200);
});

test("tickets come through the connections that Claude has already, by reading only", async () => {
  const r = await call("mine"); assert.deepEqual(r.systems, ["ClickUp"]); assert.deepEqual(r.tickets.map((t: any) => [t.ticket, t.title, t.text]), [["CU-86-x", "Own orders", ""]], "what no system answered is left out"); assert.equal(looks().length, 2, "an empty answer without connections is asked again");
  const t = await call("read", { url: "https://app.example.com/t/86x" }); assert.equal(t.text, "Customers see all orders"); assert.match((await call("read", { url: "javascript:x" })).error, /no address/);
  const { args, cwd } = looks()[0], after = (n: string) => args[args.indexOf(n) + 1]; assert.equal(after("--tools"), "ToolSearch"); assert.equal(after("--permission-prompts"), "none"); assert.equal(after("--setting-sources"), ""); assert.match(after("--settings"), /mcp__\.\*[^]*showrunner\.mjs[^]*reads/); assert.match(cwd, /reading$/);
});
