// Runs every test file, a few at the same time. Node's own runner sometimes ended early here and still said "success",
// so a file counts only when it reports its total and every test in it passed.
import { spawn } from "node:child_process";
import { globSync } from "node:fs";
import { basename } from "node:path";
const wanted = process.argv.slice(2), every = globSync("{contracts,telemetry,automation,scripts}/tests/*.test.ts"), files = every.filter(f => !wanted.length || wanted.some(w => f.includes(w)));
// Words that match nothing would end as "FAILED: 1 of 0 files", which says nothing: say what is wrong and what one could give.
const names = every.map(f => basename(f, ".test.ts")).join(", ");
if (!files.length) console.log(wanted.length ? `No test file matches ${wanted.map(w => `"${w}"`).join(", ")}. Names you can give: ${names}` : "No test file found.");
let bad = files.length ? 0 : 1, all = 0;
const one = (f: string) => new Promise<void>(done => {
  const p = spawn(process.execPath, ["--test-reporter=tap", f], { timeout: 240_000 }); let out = "";
  p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
  p.on("close", code => {
    // "1..9" is written after the last test, so it is there only when the file came to its end.
    const total = Number(/^1\.\.(\d+)\r?$/m.exec(out)?.[1] ?? 0), passed = (out.match(/^ok \d+ (?!.*# (SKIP|TODO))/gm) ?? []).length, ok = code === 0 && total > 0 && passed === total && !/^not ok/m.test(out);
    console.log(`${ok ? "PASS" : "FAIL"} ${f}: ${total ? `${passed} of ${total}` : "ended without a total"}`); if (ok) all += total; else { bad++; console.log((/^not ok/m.test(out) ? out.slice(out.search(/^not ok/m)).slice(0, 6000) : out.slice(-6000))); } done();
  });
});
const queue = [...files]; await Promise.all(Array.from({ length: 4 }, async () => { for (let f; (f = queue.shift()); ) await one(f); }));
if (files.length) console.log(bad ? `FAILED: ${bad} of ${files.length} files` : `All ${all} tests passed`); process.exitCode = bad ? 1 : 0;
