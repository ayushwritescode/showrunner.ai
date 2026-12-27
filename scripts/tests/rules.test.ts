import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { check, report } from "../factory/rules.ts";
import { readResults } from "../factory/proof.ts";

const repo = mkdtempSync(join(tmpdir(), "factory-rules-")), here = process.cwd();
const git = (...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...a]);
const file = (p: string, s: string) => { mkdirSync(dirname(join(repo, p)), { recursive: true }); writeFileSync(join(repo, p), s); };
// Put together here, so that this file holds nothing that looks like a secret.
const key = "AKIA" + "ABCDEFGHIJKLMNOP", word = "pass" + "word";
const BAD: [string, string, string][] = [
  ["no-new-secret", "a.cs", `var k = "${key}";`], ["no-new-secret", "b.ts", `const ${word} = "hunter2hunter2";`], ["no-new-secret", "c.json", `{"c": "Server=x;${word}=abc123;"}`],
  ["no-sql-from-strings", "d.cs", `var q = $"SELECT Name FROM Users WHERE Id = {id}";`], ["no-sql-from-strings", "e.cs", `var q = "DELETE FROM Users WHERE Id = " + id;`], ["no-sql-from-strings", "k.cs", `var q = $"SELECT Id FROM Users WHERE Name = '{name}'";`], ["no-sql-from-strings", "f.py", `q = f"UPDATE users SET name = '{name}'"`],
  ["no-silent-catch", "g.cs", "try { Go(); }\ncatch (Exception)\n{\n  // later\n}"], ["no-silent-catch", "h.ts", "go().catch(() => {});"], ["no-silent-catch", "i.py", "try:\n    go()\nexcept Exception:\n    pass"],
  ["no-silent-catch", "l.cs", "try { Go(); } catch (IOException) { }"], ["no-async-void", "m.cs", `var s = "rule-ok: not a comment";\nprivate async void Load() { }`],
  ["no-async-void", "j.razor", "private async void Load(int id) { }"],
];
const FINE = `var q = "SELECT Name FROM Users WHERE Id = @id";
var m = $"Could not delete from the list {id}";
var ${word} = request.Password; var s = "\${SECRET}";
try { Go(); } catch (Exception ex) { log.Error(ex); }
private async void OnClick(object sender, EventArgs e) { }
private async void Fire() { } // rule-ok: the timer needs this shape
try { Go(); } catch (IOException) { /* gone already */ }
`;

test("only what the ticket adds is judged, one result per rule, and no finding repeats the text", () => {
  git("init", "-q", "-b", "main"); file("old.cs", "private async void Old() { }\n"); git("add", "-A"); git("commit", "-qm", "base"); git("checkout", "-qb", "claude/t");
  process.chdir(repo);
  try {
    file("old.cs", "private async void Old() { }\nint x;\n"); file("fine.cs", FINE); file("factory/x.cs", "private async void No() { }\n");
    assert.deepEqual(check("main").flatMap(r => r.places), []); assert.deepEqual(readResults(report(check("main"))).map(t => t.result), ["passed", "passed", "passed", "passed"]);
    for (const [rule, name, text] of BAD) {
      file(name, `${text}\n`);
      const found = check("main"), hit = found.filter(r => r.places.length);
      assert.deepEqual(hit.map(r => r.name), [rule], name); assert.ok(hit[0]!.places.every(p => p.startsWith(`${name}:`)));
      assert.doesNotMatch(report(found), /AKIA|hunter2|abc123/);
      if (name === "f.py") { assert.deepEqual(check("main", ["other.py"]).flatMap(r => r.places), ["f.py:1"]); assert.deepEqual(check("main", ["f.py"]).flatMap(r => r.places), []); } // the project says which files build SQL on purpose
      file(name, "");
    }
    // A line that begins with "++" must not end the reading of its file, and a ticket cannot hide its own changes.
    file(".gitattributes", "*.cs -diff\n"); file("old.cs", "private async void Old() { }\n++ i;\nint y;\nprivate async void Late() { }\n");
    assert.deepEqual(check("main").flatMap(r => r.places), ["old.cs:4"]); file(".gitattributes", "");
    git("mv", "old.cs", "moved.cs"); file("moved.cs", "private async void Old() { }\nint x;\n"); assert.deepEqual(check("main").flatMap(r => r.places), []); git("mv", "moved.cs", "old.cs"); // a move alone is no new code
    file("old.cs", "private async void Old() { }\nprivate async void New() { }\n"); git("add", "-A"); git("commit", "-qm", "t"); assert.deepEqual(check("main").flatMap(r => r.places), ["old.cs:2"]);
    assert.throws(() => check("nowhere"), /cannot tell what is new/);
  } finally { process.chdir(here); }
});
