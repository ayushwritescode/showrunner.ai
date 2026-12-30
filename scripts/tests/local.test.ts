// The plugin's tool, as it is shipped, on small repositories made for the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../pack.ts";
import { readRole } from "../../contracts/kit.ts";
const PLUGIN = fileURLToPath(new URL("../../plugins/showrunner/", import.meta.url)), TOOL = join(PLUGIN, "skills/ticket/scripts/showrunner.mjs");
const TICKET = { title: "Own orders only", ticket: "SHOP-12", base: "main", criteria: [{ text: "A customer sees their orders" }, { text: "Nobody opens the order of somebody else", refuses: true }] };
const MET = [{ id: "AC1", tried: "GET /orders", saw: "200", result: "met" }, { id: "AC2", tried: "GET /orders/9", saw: "404", result: "met" }];

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "sr-local-")), git = (...a: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...a], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const run = (args: string[], input = "") => { const r = spawnSync(process.execPath, [TOOL, ...args], { cwd: dir, encoding: "utf8", input }); return { code: r.status, out: r.stdout, err: r.stderr }; };
  const put = (name: string, v: unknown) => { mkdirSync(join(dir, "evidence"), { recursive: true }); writeFileSync(join(dir, "evidence", name), typeof v === "string" ? v : JSON.stringify(v)); return `evidence/${name}`; };
  const commit = (name: string, text: string) => { writeFileSync(join(dir, name), text); git("add", name); git("commit", "-qm", name); };
  const guard = (command: string, agent_type?: string, tool_name = "Bash") => run(["guard"], JSON.stringify({ cwd: dir, tool_name, tool_input: { command }, agent_type }));
  git("init", "-q", "-b", "main"); commit("app.js", "export const a = 1;\n");
  return { dir, git, run, put, commit, guard };
}
const begun = () => { const r = repo(); r.git("switch", "-qc", "shop-12"); assert.equal(r.run(["start", r.put("ticket.json", TICKET)]).code, 0); r.commit("orders.js", "export const orders = [];\n"); return r; };
const no = (r: { code: number | null; err: string }, why: RegExp, code = 1) => { assert.equal(r.code, code, r.err); assert.match(r.err, why); };

test("the packed tool is the tested code", async () => assert.equal(readFileSync(TOOL, "utf8"), await build("plugin"), "npm run pack"));

test("a ticket begins on a branch of its own, with something that must be refused", () => {
  const r = repo(), file = r.put("ticket.json", TICKET); no(r.run(["start", file]), /branch/); r.git("switch", "-qc", "shop-12");
  no(r.run(["start", r.put("weak.json", { ...TICKET, criteria: [{ text: "It works" }] })]), /refused/); no(r.run(["start", r.put("bad.json", "{title:x}")]), /JSON/);
  assert.equal(r.run(["start", r.put("bom.json", `\uFEFF${JSON.stringify(TICKET)}`)]).code, 0); assert.equal(r.run(["start", "-"], JSON.stringify(TICKET)).code, 0);
  assert.equal(r.git("status", "--porcelain"), "", "the evidence stays out of git"); r.git("switch", "-qc", "other"); no(r.run(["start", file]), /Another ticket/);
});

test("ready only when tests, rules and every reviewer belong to this commit", () => {
  const r = begun(), yes = r.put("yes.json", { verdict: "accepted", seen: MET }); no(r.run(["ready"]), /No test has run[^]*No reviewer-tester/); no(r.run(["verdict", "reviewer-tester", yes]), /Run "review/);
  assert.equal(r.run(["test", "node", "--version"]).code, 0); assert.equal(r.run(["test", "node", "nothing-here.js"]).code, 1); assert.equal(r.run(["review", "showrunner:reviewer-tester"]).code, 0); assert.match(readFileSync(join(r.dir, "evidence/change.diff"), "utf8"), /orders\.js/);
  no(r.run(["verdict", "reviewer-tester", r.put("part.json", { verdict: "accepted", seen: [MET[0]] })]), /AC2/); no(r.run(["verdict", "reviewer-tester", r.put("unmet.json", { verdict: "accepted", seen: [MET[0], { ...MET[1], result: "unmet" }] })]), /unmet/);
  assert.equal(r.run(["verdict", "reviewer-tester", yes]).code, 0); no(r.run(["ready"]), /It fails: node nothing-here/); no(r.run(["drop", "node nothing-here.js"]), /why/); assert.equal(r.run(["drop", "node nothing-here.js", "mistyped"]).code, 0);
  const done = r.run(["ready"]); assert.equal(done.code, 0, done.err); assert.match(done.out, /SHOP-12[^]*Tried: GET \/orders\/9[^]*reviewer-tester[^]*Left out of the tests: node nothing-here\.js \(mistyped\)/);
  r.commit("late.js", "export const late = 1;\n"); no(r.run(["ready"]), /has not run on this revision[^]*has not accepted/); no(r.run(["verdict", "reviewer-tester", yes]), /not as it was/);
});

test("a key in the change is never ready, and a returned change counts as a round", () => {
  const r = begun(); r.commit("key.js", `export const k = "${["ghp", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join("_")}";\n`); no(r.run(["rules"]), /no-new-secret: key\.js/); no(r.run(["ready"]), /no-new-secret/);
  r.run(["review", "security"]); no(r.run(["verdict", "security", r.put("empty.json", { verdict: "returned" })]), /repaired/); assert.equal(r.run(["verdict", "security", r.put("no.json", { verdict: "returned", findings: ["A key is in key.js"] })]).code, 0);
  assert.match(r.run(["status"]).out, /rounds of corrections: 1[^]*A key is in key\.js/); no(r.run(["review", "builder"]), /no reviewer/);
});

test("the guard: silent without a ticket, and with one only this branch goes out", () => {
  const r = repo(); assert.equal(r.guard("git push origin main").code, 0); const t = begun();
  for (const tool of ["Bash", "PowerShell"]) for (const c of ["git push origin main", "git push", "git push --force --all", "gh pr merge 3"]) no(t.guard(c, undefined, tool), /^Showrunner: /, 2);
  const merge = t.guard("gh pr merge 3"); assert.doesNotMatch(merge.err, /factory|staging/); assert.match(merge.err, /for a person/);
  assert.equal(t.guard("git push origin HEAD:shop-12").code, 0); assert.equal(t.guard("npm test").code, 0); no(t.guard("git push origin HEAD:main", "showrunner:builder"), /only your own/i, 2); no(t.guard("git push origin HEAD:shop-12", "showrunner:security"), /reviewer/, 2);
  no(t.guard(`node "x/showrunner.mjs" verdict reviewer-tester a.json`, "showrunner:builder"), /does not judge/, 2); assert.equal(t.run(["done"]).code, 0); assert.equal(t.guard("git push origin main").code, 0);
});

test("the plugin: both manifests agree, and every file the skill names is there", () => {
  const json = (f: string) => JSON.parse(readFileSync(join(PLUGIN, f), "utf8")), a = json(".claude-plugin/plugin.json"), b = json("plugin.json"); assert.deepEqual([a.name, a.version], [b.name, b.version]);
  const skill = readFileSync(join(PLUGIN, "skills/ticket/SKILL.md"), "utf8"); assert.match(skill, /^---\nname: ticket\ndescription: [^:\n]+\nuser-invocable: false\n---\n/);
  const open = readFileSync(join(PLUGIN, "skills/showrunner/SKILL.md"), "utf8"); assert.match(open, /^---\nname: showrunner\ndescription: [^:\n]+\nargument-hint: [^:\n]+\nallowed-tools: [^\n]+\n---\n/); assert.match(open, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/app\/showrunner\.mjs" open/); assert.ok(existsSync(join(PLUGIN, "app/showrunner.mjs")));
  for (const f of readdirSync(join(PLUGIN, "agents"))) { const text = readFileSync(join(PLUGIN, "agents", f), "utf8"), role = readRole(f.slice(0, -3), text); assert.ok(role?.about, f); assert.doesNotMatch(text, /factory\.mjs|up\.sh/, f); assert.ok(skill.includes(f.slice(0, -3)), f); }
  assert.match(json("hooks/hooks.json").hooks.PreToolUse[0].hooks[0].command, /skills\/ticket\/scripts\/showrunner\.mjs" guard$/); assert.ok(existsSync(TOOL));
});

test("the reviewers alone: both manifests agree, the skill names each of them, and nothing leans on the other plugin", () => {
  const pack = join(PLUGIN, "../showrunner-reviewers"), text = (f: string) => readFileSync(join(pack, f), "utf8"), a = JSON.parse(text(".claude-plugin/plugin.json")), b = JSON.parse(text("plugin.json")); assert.deepEqual([a.name, a.version, a.description], [b.name, b.version, b.description]);
  const skill = text("skills/review/SKILL.md"); assert.match(skill, /^---\r?\nname: review\r?\ndescription: [^:\n]+\n---\r?\n/); assert.ok(existsSync(join(pack, "LICENSE")));
  for (const f of readdirSync(join(pack, "agents"))) { const agent = text(`agents/${f}`); assert.ok(readRole(f.slice(0, -3), agent)?.about, f); assert.ok(skill.includes(`\`${f.slice(0, -3)}\``), f); assert.doesNotMatch(agent, /evidence\/|showrunner\.mjs|rule-ok/, f); assert.doesNotMatch(/^tools: .+$/m.exec(agent)![0], /Edit|Write/, f); }
  assert.ok(JSON.parse(readFileSync(join(PLUGIN, "../../.claude-plugin/marketplace.json"), "utf8")).plugins.some((p: any) => p.name === a.name && existsSync(join(PLUGIN, "../..", p.source))));
});

test("only the ticket's own copy reports, not a repository that some program of the agent works in", () => {
  const says = (folder: (own: string) => string) => { const r = repo(), box = join(r.dir, "evidence", "box.jsonl"), file = r.put("ticket.json", TICKET); r.git("switch", "-qc", "shop-12");
    const p = spawnSync(process.execPath, [TOOL, "start", file], { cwd: r.dir, encoding: "utf8", env: { ...process.env, SHOWRUNNER_OUTBOX: box, SHOWRUNNER_ATTEMPT: "a1", SHOWRUNNER_FOLDER: folder(r.dir) } }); assert.equal(p.status, 0, p.stderr); return existsSync(box); };
  assert.equal(says(own => own), true); assert.equal(says(() => tmpdir()), false);
});
