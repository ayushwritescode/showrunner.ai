import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { notAccepted, onStaging, unchecked } from "../factory/handin.ts";
import { author } from "../factory/take.ts";
const TOOL = fileURLToPath(new URL("../../templates/claude/factory/factory.mjs", import.meta.url)), PAYLOAD = { run: "w1/1/a1", workflow: "wf-DEM-1-01", attempt: "a1", ticket: "DEM-1", scope: 1, base: "main", branch: "claude/cu-dem-1-a1" };

test("Claude starts one task twice: exactly one session gets the ticket, the other reports nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "factory-take-")), stored: any[] = [], web = createServer(async (q, a) => { let s = ""; for await (const d of q) s += d; const list = JSON.parse(s); stored.push(...list); a.end(JSON.stringify({ events: list.map((e: any) => ({ id: e.id, status: "accepted" })) })); }).listen(0, "127.0.0.1").unref(); // a failed check must not keep the file open
  await new Promise(ok => web.once("listening", ok)); const url = `http://127.0.0.1:${(web.address() as any).port}/`;
  const git = (cwd: string, ...a: string[]) => execFileSync("git", [cwd.endsWith(".git") ? "--git-dir" : "-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" }).trim();
  const server = join(dir, "server.git"), first = join(dir, "seed"); mkdirSync(first); execFileSync("git", ["init", "-q", "--bare", "-b", "main", server]);
  git(first, "init", "-q", "-b", "main"); writeFileSync(join(first, "a"), "1"); git(first, "add", "-A"); git(first, "commit", "-qm", "a"); git(first, "push", "-q", server, "main");
  const who = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const session = (n: string, args: string[], input = "") => { const cwd = join(dir, n); if (!existsSync(cwd)) execFileSync("git", ["clone", "-q", server, cwd]);
    return new Promise<{ code: number; out: string; err: string }>(ok => { const p = execFile(process.execPath, [TOOL, ...args], { cwd, env: { ...process.env, FACTORY_EVENTS_URL: url, ...who, FACTORY_HOME: join(dir, `home-${n}`) } }, (e, out, err) => ok({ code: e ? Number((e as any).code) : 0, out, err })); p.stdin!.end(input); }); };
  await Promise.all(["s1", "s2", "s3"].map(n => session(n, ["flush"])));
  const r = await Promise.all(["s1", "s2", "s3"].map(n => session(n, ["take"], JSON.stringify(PAYLOAD)))), won = r.findIndex(x => x.code === 0), lost = (won + 1) % 3;
  assert.deepEqual(r.map(x => x.code).sort(), [0, 5, 5], JSON.stringify(r)); assert.equal(git(server, "rev-parse", PAYLOAD.branch), JSON.parse(r[won]!.out).start); assert.equal(git(server, "rev-parse", `${PAYLOAD.branch}^`), git(server, "rev-parse", "main"));
  assert.equal(stored.filter(e => e.type === "attempt.started").length, 1);
  await session(`s${lost + 1}`, ["blocked", "another session has it"]); await session(`s${lost + 1}`, ["close"]); assert.equal(stored.length, 1); // also a session that does not listen does no harm
  assert.equal((await session(`s${lost + 1}`, ["guard"], JSON.stringify({ tool_input: { command: `git push origin HEAD:${PAYLOAD.branch}` } }))).code, 2);
  assert.equal((await session(`s${won + 1}`, ["take"], JSON.stringify(PAYLOAD))).code, 0); // the same session after a break
  assert.equal((await session("s4", ["take"], JSON.stringify({ ...PAYLOAD, branch: "staging" }))).code, 1); // never a branch that is not a ticket's
  const gone = join(dir, "s5"); execFileSync("git", ["clone", "-q", server, gone]); git(gone, "remote", "set-url", "--push", "origin", join(dir, "nowhere")); const no = await session("s5", ["take"], JSON.stringify({ ...PAYLOAD, branch: "claude/cu-dem-1-a2" })); assert.equal(no.code, 1); assert.match(no.err, /could not be pushed/);
  web.close();
});

test("commits belong to the engineer, not to Claude, and a person's own name stays", () => {
  const user = JSON.stringify({ type: "User", id: 7, login: "ann", name: "Ann B" });
  assert.deepEqual(author("Claude <noreply@anthropic.com> 1 +0000", () => user), { name: "Ann B", email: "7+ann@users.noreply.github.com" });
  assert.equal(author("Ann B <a@example.com> 1 +0000", () => { throw new Error("not asked"); }), null);
  assert.equal(author("Claude <x> 1 +0000", () => JSON.stringify({ type: "Bot", id: 8, login: "app[bot]" })), null); assert.equal(author("Claude <x> 1 +0000", () => { throw new Error("no gh"); }), null);
});

test("the accepted change is recognised on another base; nothing on both sides is not the same change", () => {
  const dir = mkdtempSync(join(tmpdir(), "factory-same-")), was = process.cwd(), git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" }).trim(), file = (f: string, s: string) => { writeFileSync(join(dir, f), s); git("add", "-A"); git("commit", "-qm", f); return git("rev-parse", "HEAD"); };
  git("init", "-q", "-b", "main"); const base = file("a", "1\n"), head = file("b", "2\n"); git("checkout", "-q", "-b", "staging", base); const staging = file("other", "3\n"); git("update-ref", "refs/remotes/origin/staging", staging); const same = file("b", "2\n"), more = file("c", "4\n");
  const s: any = { run: "r1", base: "main", reviews: { "Reviewer/Tester": { revision: head, verdict: "accepted" } } }, ask = (accepted: string, there: string) => notAccepted(s, { run: "r1", head: accepted, summary: {} }, base, there).join();
  try { process.chdir(dir); assert.equal(ask(head, same), ""); assert.match(ask(head, more), /differs from the change/); assert.match(ask(base, staging), /cannot compare/); assert.match(ask(head, staging), /cannot compare/); } finally { process.chdir(was); }
});
test("the answer of a look at the alarms goes once to the address it came from, with its key and without secrets", async () => {
  const { createServer } = await import("node:http"), { spawn } = await import("node:child_process"), got: any[] = []; let status = 200;
  const server = createServer((q, r) => { let b = ""; q.on("data", x => (b += x)); q.on("end", () => { got.push([q.url, q.headers.authorization, JSON.parse(b)]); r.writeHead(status).end("{}"); }); }); await new Promise<void>(ok => server.listen(0, "127.0.0.1", ok));
  const say = (report: object) => new Promise<number | null>(ok => { const p = spawn(process.execPath, [TOOL, "sorted"], { stdio: ["pipe", "ignore", "ignore"] }); p.on("close", ok); p.stdin.end(JSON.stringify({ run: "look-1", report, groups: [{ alarms: [1], do: "watch", why: "password=hunter2" }] })); });
  try {
    const at = `http://127.0.0.1:${(server.address() as any).port}`; assert.equal(await say({ address: at, key: "k1" }), 0); assert.deepEqual([got[0][0], got[0][1], got[0][2].run, "report" in got[0][2]], ["/dispatch/sorted", "Bearer k1", "look-1", false]); assert.doesNotMatch(JSON.stringify(got), /hunter2/);
    status = 400; assert.equal(await say({ address: at, key: "k1" }), 1); assert.equal(await say({ address: "http://else.test", key: "k1" }), 1); assert.equal(got.length, 2);
  } finally { server.close(); }
});

test("only what staging could not show is left to the person who merges; what failed or belongs to another revision is not", () => {
  const s: any = { run: "r1" }, is = (o: object) => unchecked(s, { run: "r1", result: "blocked", criteria: [{ id: "1", result: "met" }, { id: "2", result: "blocked" }], ...o });
  assert.deepEqual(is({}), { open: 1 }); assert.deepEqual(is({ result: "passed", criteria: [{ id: "1", result: "met" }] }), { open: 0 });
  for (const bad of [{ criteria: [{ id: "1", result: "unmet" }, { id: "2", result: "blocked" }], result: "failed" }, { criteria: [{ id: "1", result: "unmet" }] }, { reason: "nobody could say what staging runs" }, { result: "incomplete" }, { criteria: undefined }, { criteria: [] }, { run: "r0" }]) assert.match(is(bad).no!, /a person decides/, JSON.stringify(bad));
  assert.match(unchecked(s, null).no!, /a person decides/);
});
test("what an earlier session brought to staging is tested again and not merged again, and only for exactly that revision", async () => {
  const dir = mkdtempSync(join(tmpdir(), "factory-there-")), was = process.cwd(), before = process.env.FACTORY_TEST_API, git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main"); writeFileSync(join(dir, "a"), "1"); git("add", "-A"); git("commit", "-qm", "a"); const head = git("rev-parse", "HEAD"), later = new Date(Date.now() + 60_000).toISOString(), old = "claude/cu-dem-1-a1", merge = { merged_at: later, merge_commit_sha: "f".repeat(40), head: { ref: `${old}-staging` } };
  let there = head, list: any[] = [], asked = ""; const web = createServer((q, a) => { if (q.url!.includes("/pulls")) asked = decodeURIComponent(q.url!); a.end(JSON.stringify(q.url!.includes("/pulls") ? list : { sha: there })); }).listen(0, "127.0.0.1"); await new Promise(ok => web.once("listening", ok));
  const s: any = { run: "r2", recoverFrom: old }, a = { run: "r2", head, summary: {} }, no = async (x = s, y: any = a) => (await onStaging(x, y, "o/r")).no.join();
  try { process.chdir(dir); process.env.FACTORY_TEST_API = `http://127.0.0.1:${(web.address() as any).port}`;
    list = [{ ...merge, merged_at: null }, { ...merge, merge_commit_sha: "e".repeat(40), merged_at: new Date(Date.now() + 30_000).toISOString() }, merge]; assert.deepEqual(await onStaging(s, a, "o/r"), { sha: "f".repeat(40), no: [] }); assert.match(asked, /head=o:claude\/cu-dem-1-a1-staging/);
    assert.match(await no(s, null), /not handed in/); assert.match(await no({ run: "r2" }), /No earlier/); list = [{ ...merge, head: { ref: "claude/other-staging" } }]; assert.match(await no(), /merged nothing/);
    list = [{ ...merge, merged_at: "2020-01-01T00:00:00Z" }]; assert.match(await no(), /newer than what was merged/); list = [merge]; there = "0".repeat(40); assert.match(await no(), /not the revision/);
  } finally { process.chdir(was); if (before === undefined) delete process.env.FACTORY_TEST_API; else process.env.FACTORY_TEST_API = before; web.close(); }
});
