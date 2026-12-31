// Showrunner Local: tickets of one project know of each other, as long as they are not merged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { at, begin, call, calls, git, row, shop, ticket, top, until } from "./app.bench.ts";

const more = (w: string) => call("more", { workflow: w }), told = (title: string) => { const w = calls().filter(c => c.words.includes(`: ${title}\nThe text between`)).at(-1).words as string; return /Other open tickets of this project[^]*?what both of you change\./.exec(w)?.[0] ?? ""; };
let one = "", two = "";

test("the first ticket hears of nobody, the second of the first and its files", async () => {
  await begin(); await call("settings", { project: "shop", files: [] });
  one = await ticket("First ASK in the list"); await at(one, "Needs attention"); assert.equal(told("First ASK in the list"), ""); await call("answer", { workflow: one, words: "Go on" }); await at(one, "Production PR"); assert.deepEqual((await more(one)).overlaps, []);
  two = await ticket("Second"); await at(two, "Production PR"); const said = told("Second"), b = (await more(one)).branch;
  assert.match(said, /T-1 \(checked and ready\): First ASK in the list\n  branch ticket\/t-1-1-\S+, changes orders\.js\n/); assert.match(said, /git diff origin\/main\.\.\.BRANCH/); assert.doesNotMatch(said, /evidence|Second/);
  assert.equal(git(shop, "diff", "--name-only", `origin/main...${b}`), "orders.js", "the command it is given shows the other change");
});

test("both show that they change the same file", async () => {
  assert.deepEqual((await more(two)).overlaps, [{ ticket: "T-1", title: "First ASK in the list", files: ["orders.js"] }]); assert.deepEqual((await more(one)).overlaps, [{ ticket: "T-2", title: "Second", files: ["orders.js"] }]);
});

test("a ticket that goes on hears it too, also of work that nobody committed", async () => {
  const w = await ticket("HANG here"); await until(async () => (await more(w)).output.length); await call("press", { workflow: w, order: "Hold" }); await at(w, "On hold"); writeFileSync(join((await more(w)).folder, "new file.js"), "1");
  await call("answer", { workflow: two, words: "Make it shorter" }); await at(two, "Production PR"); const said = calls().at(-1); assert.ok(said.args.includes("--resume")); assert.match(said.words, /^Make it shorter\n\nOther open tickets[^]*T-3 \(on hold\): HANG here\n  branch \S+, changes new file\.js\n[^]*T-1 /); await call("press", { workflow: w, order: "Cancel" });
});

test("another project hears nothing, and what is merged or cancelled no longer counts", async () => {
  const other = join(top, "other"); mkdirSync(other); git(other, "init", "-q", "-b", "main"); git(other, "commit", "-q", "--allow-empty", "-m", "x"); await call("project", { folder: other }); const o = await ticket("ASK elsewhere", { project: "other" }); await at(o, "Needs attention"); assert.equal(told("ASK elsewhere"), ""); assert.deepEqual((await more(o)).overlaps, []);
  // merged on GitHub as one new commit, and nobody pressed "It is merged"
  git(shop, "merge", "-q", "--squash", (await more(one)).branch); git(shop, "commit", "-qm", "First, squashed"); git(shop, "push", "-q", "origin", "main"); assert.equal((await row(one)).state, "Production PR");
  await call("press", { workflow: two, order: "Cancel" }); const w = await ticket("ASK after it"); await at(w, "Needs attention"); assert.equal(told("ASK after it"), ""); assert.deepEqual((await more(w)).overlaps, []); assert.deepEqual((await more(two)).overlaps, []); assert.match(readFileSync(join(shop, "orders.js"), "utf8"), /orders = 2/);
});
