import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { order, readRole, writeRole, wrong, type Role } from "../kit.ts";
import { forbidden } from "../../scripts/factory/guard.ts";
import { install } from "../../scripts/factory/install.ts";
const KIT = "templates/claude", AT = `${KIT}/factory/agents`, roles = readdirSync(AT).map(f => readRole(f.slice(0, -3), readFileSync(join(AT, f), "utf8"))!);
const role = (p: Partial<Role>): Role => ({ id: "cost-reviewer", about: "Costs", job: "judges", tools: ["Read"], needs: [], skills: [], body: "Judge what this change costs.", ...p }), no = (p: Partial<Role>, skills?: string[]) => wrong(role(p), roles, skills).join();
test("the roles of the kit are in order, and a file reads back as it was written", () => {
  for (const r of roles) { assert.deepEqual(wrong(r, roles), [], r.id); assert.deepEqual(readRole(r.id, writeRole(r)), r); }
  assert.deepEqual(order(roles).slice(0, 2), [["planner"], ["builder"]]); assert.ok(order(roles)[2]!.includes("infra-aws"));
});
test("a colon or a quote in a sentence does not cost the whole file, and skills are a list as Claude wants it", () => {
  const r = role({ about: 'Looks at two things: cost and "waste" # both', needs: ["builder"], skills: ["products", "aws"] }), text = writeRole(r);
  assert.match(text, /^description: "Looks at two things: cost and \\"waste\\" # both"$/m); assert.match(text, /^skills:\n  - products\n  - aws$/m); assert.deepEqual(readRole(r.id, text), { ...r, model: undefined, effort: undefined });
  assert.equal(readRole("x", "---\nname: x\ndescription: Two things: a and b\n---\nText"), null);
});
test("a role that would escape a rule is refused", () => {
  assert.equal(no({}), "");
  assert.match(no({ id: "cost-checker" }), /needs Reviewer/); assert.match(no({ id: "solution-architect", job: "plans" }), /only for roles that judge/); assert.match(no({ id: "second-writer", job: "builds" }), /one writer/);
  assert.match(no({ tools: [] }), /may use everything/); assert.match(no({ tools: ["Read", "Write"] }), /Only the writer/); assert.match(no({ about: "Costs\ntools: Write" }), /one line/);
  assert.match(no({ needs: ["nobody"] }), /no such role/); assert.match(no({ skills: ["nothing"] }, ["products"]), /no skill/);
  assert.match(wrong(role({ id: "a-reviewer", needs: ["b-reviewer"] }), [role({ id: "b-reviewer", needs: ["a-reviewer"] })]).join(), /wait for each other/); assert.match(no({ needs: ["cost-reviewer"] }), /wait for each other/);
});
test("only the session and its one writer push, whatever a role is called", () => {
  const push = (a: string) => forbidden("git push origin HEAD:claude/x", "claude/x", a);
  for (const a of ["", "builder"]) assert.equal(push(a), null); for (const a of ["planner", "cost-checker", "general-purpose", "infra-aws"]) assert.ok(push(a), a);
});
test("a machine gets new roles, loses old ones and leaves a bad file out", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-")), kit = join(dir, "kit"), home = join(dir, "home"), has = (f: string) => existsSync(join(home, ".claude/agents", f));
  try {
    mkdirSync(join(kit, "agents"), { recursive: true }); mkdirSync(join(home, ".claude/agents"), { recursive: true }); writeFileSync(join(kit, "settings.json"), '{"hooks":{}}'); writeFileSync(join(dir, "f.mjs"), ""); writeFileSync(join(home, ".claude/agents/mine.md"), "x");
    const put = (r: Role) => writeFileSync(join(kit, "agents", `${r.id}.md`), writeRole(r)); put(role({})); assert.deepEqual(install(join(dir, "f.mjs"), kit, home), ["cost-reviewer"]);
    rmSync(join(kit, "agents/cost-reviewer.md")); put(role({ id: "price-reviewer" })); put(role({ id: "sly-checker" })); assert.deepEqual(install(join(dir, "f.mjs"), kit, home), ["price-reviewer"]);
    put(role({ id: "price-reviewer", needs: ["gone"], skills: ["renamed"] })); assert.deepEqual(install(join(dir, "f.mjs"), kit, home), ["price-reviewer"]); // a missing link costs no reviewer
    assert.deepEqual([has("cost-reviewer.md"), has("price-reviewer.md"), has("sly-checker.md"), has("mine.md")], [false, true, false, true]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
