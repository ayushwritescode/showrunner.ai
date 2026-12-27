import test from "node:test";
import assert from "node:assert/strict";
import { forbidden, notToStaging } from "../factory/guard.ts";
const B = "claude/cu-dem-1-a1";
test("a session may push its own branch and read GitHub", () => {
  for (const c of [`git push origin HEAD:${B}`, `git push -u origin ${B}`, `git add -A && git commit -m "push to staging later" && git push --force-with-lease origin HEAD:refs/heads/${B} 2>&1 | tail -3`, "git log --grep push", "gh api repos/o/r/pulls/7", "gh api repos/o/r/pulls/7/reviews", "gh api repos/o/r/pulls/7/reviews --paginate --jq .[].body", "gh api repos/o/r/pulls -f title=x -f base=staging", "gh api repos/o/r/issues/7/comments -f body=x", "npm test", "git commit -m 'x'"]) assert.equal(forbidden(c, B), null, c);
});
test("it may not push elsewhere, merge, approve or move a branch", () => {
  for (const c of ["git push", "git push origin", "git push origin staging", `git push origin ${B}:staging`, "git push origin HEAD:refs/heads/release", "git push origin +HEAD:main", `git push origin --delete ${B}`, `git push origin ${B} main`, "cd x; git -C y push origin main", "git push --all origin", "gh pr merge 7", "gh api -X PUT repos/o/r/pulls/7/merge", "gh api repos/o/r/merges -f base=staging", "gh api repos/o/r/git/refs/heads/main -X PATCH", "gh api repos/o/r/pulls/7/reviews -f event=APPROVE", "gh api -X POST repos/o/r/pulls/7/reviews --input x.json", "gh api repos/o/r/pulls/7/reviews -fevent=APPROVE", "curl -X PUT https://api.github.com/repos/o/r/contents/a.txt", `echo ok && git push origin "main"`]) assert.ok(forbidden(c, B), c);
  assert.ok(forbidden(`git push origin ${B}`, undefined));
  for (const a of ["reviewer-tester", "security", "dba", "infra-aws", "reviewer", "security-reviewer", "data-reviewer", "principal-quality-engineer", "security-architect", "database-architect"]) assert.match(forbidden(`git push origin ${B}`, B, a)!, /pushes nothing/); assert.equal(forbidden(`git push origin ${B}`, B, "principal-software-engineer"), null); assert.equal(forbidden(`git push origin ${B}`, B, "builder"), null); assert.equal(forbidden("curl http://127.0.0.1:8080/x", B, "reviewer"), null);
  const j = `node scripts/factory/factory.mjs judged '[]'`; assert.match(forbidden(j, B)!, /does not judge/); for (const a of ["reviewer-tester", "reviewer", "principal-quality-engineer", "general-purpose"]) assert.equal(forbidden(j, B, a), null); assert.match(forbidden(j, B, "principal-software-engineer")!, /does not judge/); assert.match(forbidden(j, B, "builder")!, /does not judge/); assert.equal(forbidden("git commit -m judged", B), null);
});
test("it may merge its own checked request into staging, exactly as checked, and nothing else", () => {
  const h = "a".repeat(40), c = { repo: "o/r.x", number: 7, head: h }, m = (more = "") => `gh api -X PUT repos/o/r.x/pulls/7/merge -f sha=${h} -f merge_method=squash${more}`;
  assert.equal(forbidden(m(), B, "", c), null); assert.equal(forbidden(m(' -f commit_title="t-1 Orders list: one count"'), B, "", c), null); assert.equal(forbidden(`git push origin HEAD:refs/heads/${B}-staging`, B), null);
  for (const bad of [m().replace("/7/", "/8/"), m().replace("r.x", "rax"), m().replace(h, "b".repeat(40)), m().replace("squash", "merge"), m(" -f base=main"), m(' -f commit_title="$(x)"'), `gh api -X PUT repos/o/r.x/pulls/7/merge`, `${m()} && gh pr merge 8`]) assert.ok(forbidden(bad, B, "", c), bad);
  assert.ok(forbidden(m(), B)); assert.ok(forbidden(m(), B, "builder", c)); assert.ok(forbidden(m(), B, "reviewer-tester", c));
  assert.equal(forbidden("git push origin HEAD:refs/heads/claude/x-to-staging", "claude/x-to-staging"), null); assert.ok(forbidden("git push origin HEAD:refs/heads/claude/x-to", "claude/x-to-staging")); assert.ok(forbidden("git push origin HEAD:refs/heads/undefined-staging", undefined));
  for (const bad of ["staging", "main", "release-staging"]) assert.ok(forbidden(`git push origin HEAD:${bad}`, B), bad);
  const pr = { base: { ref: "staging" }, head: { ref: `${B}-staging`, repo: { full_name: "o/r" } }, state: "open", draft: false, changed_files: 1 }, f = [{ filename: "a.cs" }];
  assert.deepEqual(notToStaging(pr, f, B, "o/r"), []);
  for (const [x, y] of [[{ ...pr, base: { ref: "main" } }, f], [{ ...pr, head: { ref: "other", repo: { full_name: "o/r" } } }, f], [{ ...pr, head: { ...pr.head, repo: { full_name: "x/r" } } }, f], [{ ...pr, state: "closed" }, f], [{ ...pr, draft: true }, f], [{ ...pr, changed_files: 2 }, f], [pr, [{ filename: ".github/workflows/x.yml" }]], [pr, [{ filename: "db/tables/a.txt" }]], [pr, [{ filename: "x/a.SQL" }]]] as const) assert.equal(notToStaging(x, y as any, B, "o/r").length, 1);
});
