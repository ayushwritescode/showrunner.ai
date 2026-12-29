import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
const run = (...words: string[]) => spawnSync(process.execPath, ["scripts/test.ts", ...words], { encoding: "utf8" });
test("words that match no test file are named, with the names one could give, and the runner ends with 1", () => {
  const r = run("nosuchfile", "alsonot"), out = r.stdout.trim();
  assert.equal(r.status, 1);
  assert.equal(out.split("\n").length, 1);
  assert.match(out, /^No test file matches "nosuchfile", "alsonot"\. Names you can give: .*\bguard\b/);
  assert.doesNotMatch(out, /FAILED|of 0 files/);
});
