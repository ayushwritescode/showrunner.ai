// The tool of the plugin: one ticket on a developer's own computer, without a server. It keeps what was agreed, tested and judged
// beside the repository's git data, and says "ready" only when all of it belongs to exactly this revision.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { redact } from "../../contracts/redact.ts";
import { judges, triesTheApp } from "../../contracts/roles.ts";
import { forbidden } from "../factory/guard.ts";
import { check as rules } from "../factory/rules.ts";
import { onlyReads } from "./reads.ts";
import { finished, judged, judging, working, type Round } from "./report.ts";

interface Point { id: string; text: string; refuses: boolean }
interface Seen { id?: string; tried: string; saw: string; result: "met" | "unmet" | "open" }
interface Review { role: string; head: string; verdict: "at work" | "accepted" | "returned" | "blocked"; seen: Seen[]; findings: string[] }
interface Task { title: string; ticket?: string; base: string; branch: string; criteria: Point[]; tests: Record<string, { head: string; ok: boolean }>; dropped: string[]; reviews: Record<string, Review>; rounds: number; round?: Round }

const [command = "", ...args] = process.argv.slice(2);
const stdin = () => readFileSync(0, "utf8");
/** A file, the text itself, or "-" for what is piped in. A file is the safe way: Windows PowerShell takes the quotes out of a text. */
const given = (at = 0) => { const a = args[at] ?? "-", raw = a === "-" ? stdin() : /^\s*\{/.test(a) ? a : readFileSync(a, "utf8"); try { return JSON.parse(raw.replace(/^\uFEFF/, "")); } catch { throw new Error("This is no valid JSON. Write it into a file and give the name of the file"); } };
const git = (at: string, ...a: string[]) => execFileSync("git", ["-C", at, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
const file = (at = ".") => join(git(at, "rev-parse", "--absolute-git-dir"), "showrunner.json"); // one for each worktree
const load = (at = "."): Task | null => { const f = file(at); return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; };
const keep = (t: Task) => { const f = file(); writeFileSync(`${f}.new`, JSON.stringify(t, null, 2)); renameSync(`${f}.new`, f); };
const need: (ok: unknown, why: string) => asserts ok = (ok, why) => { if (!ok) throw new Error(why); };
const line = (v: unknown, n = 500) => redact(String(v ?? "").replace(/\s+/g, " ").trim()).slice(0, n);
const mine = (): Task => { const t = load(); need(t, "No ticket has begun here. Run start first"); need(git(".", "rev-parse", "--abbrev-ref", "HEAD") === t.branch, `This ticket is on the branch ${t.branch}`); return t; };
const head = () => git(".", "rev-parse", "HEAD"), clean = () => !git(".", "status", "--porcelain", "--", ":/", ":(exclude,top)evidence");
/** The newest state of the base that this computer knows. */
const baseOf = (t: Task) => { for (const r of [`refs/remotes/origin/${t.base}`, `refs/heads/${t.base}`]) try { return git(".", "merge-base", "HEAD", r); } catch { /* the next name */ } throw new Error(`The base "${t.base}" is not here. Fetch it first`); };
const roleOf = (name = "") => name.split(":").at(-1)!; // Claude calls an agent of a plugin plugin:agent

const broken = (t: Task) => rules(t.base).filter(r => r.places.length).map(r => `${r.name}: ${r.places.join(", ")}`);
/** The guard is shared with the sessions in the cloud, which have other commands. Here a person merges. */
const local = (why: string) => (/factory\.mjs|staging/i.test(why) && !/^Push only/.test(why) ? "Merging, and changing branches on GitHub, is for a person" : why);

/** Why this revision is not ready. Nothing: it is. */
function open(t: Task): string[] {
  const now = head(), tests = Object.entries(t.tests), all = Object.values(t.reviews);
  return [!clean() && "Commit first: a verdict belongs to one exact revision", !tests.length && "No test has run", ...broken(t),
    ...tests.filter(([, x]) => !x.ok || x.head !== now).map(([c, x]) => `${x.head === now ? "It fails" : "It has not run on this revision"}: ${c}`),
    !all.some(r => triesTheApp(r.role)) && "No reviewer-tester has judged it", ...all.filter(r => r.verdict !== "accepted" || r.head !== now).map(r => `${r.role} has not accepted this revision`)].filter((x): x is string => !!x);
}
const words = (t: Task) => { const all = Object.values(t.reviews), by = all.find(r => triesTheApp(r.role))!, seen = (p: Point) => by.seen.find(s => s.id === p.id)!, left = t.criteria.filter(p => seen(p).result === "open");
  return [t.ticket ? `Ticket ${t.ticket}: ${t.title}` : t.title, "", ...(left.length ? ["**Not checked.** Nothing failed, but these points could not be tried on a developer's computer:", "", ...left.map(p => `- **${p.text}**\n  Why not: ${seen(p).saw}`), ""] : []),
    "**Seen working**", "", ...t.criteria.filter(p => !left.includes(p)).map(p => `- **${p.text}**\n  Tried: ${seen(p).tried}\n  Saw: ${seen(p).saw}`), "",
    `Tests that passed: ${Object.keys(t.tests).map(c => `\`${c}\``).join(", ")}. Accepted by: ${all.map(r => r.role).join(", ")}. Rounds of corrections: ${t.rounds}.${t.dropped.length ? ` Left out of the tests: ${t.dropped.join("; ")}.` : ""}`].join("\n"); };

function main(): number {
  switch (command) {
    case "start": { // start <file>, with {"title":"…","ticket":"…","base":"main","criteria":[{"text":"…"},{"text":"…","refuses":true}]}
      const p = given(), branch = git(".", "rev-parse", "--abbrev-ref", "HEAD"), base = line(p.base, 100) || "main", old = load();
      need(line(p.title), "A ticket needs a title"); need(branch !== "HEAD" && branch !== base && !/^(main|master|production|staging)$/.test(branch), "Make a branch for this ticket first");
      need(!old || old.branch === branch, `Another ticket is open here, on ${old?.branch}. Finish it with "done", or use a worktree of its own`);
      const criteria: Point[] = (Array.isArray(p.criteria) ? p.criteria : []).map((c: any, i: number) => ({ id: `AC${i + 1}`, text: line(c?.text), refuses: c?.refuses === true }));
      need(criteria.length && criteria.every(c => c.text), "Write what must be true afterwards, one criterion for each point"); need(criteria.some(c => c.refuses), 'At least one criterion says what must be refused or must not happen ("refuses": true)');
      const t: Task = { title: line(p.title, 200), ...(p.ticket && { ticket: line(p.ticket, 100) }), base, branch, criteria, tests: {}, dropped: [], reviews: {}, rounds: old?.rounds ?? 0, ...(old?.round && { round: old.round }) }; baseOf(t);
      const no = git(".", "rev-parse", "--git-path", "info/exclude"), has = existsSync(no) ? readFileSync(no, "utf8") : ""; if (!/^evidence\/$/m.test(has)) { mkdirSync(dirname(no), { recursive: true }); appendFileSync(no, `${has && !has.endsWith("\n") ? "\n" : ""}evidence/\n`); }
      working(t, !!old); keep(t); console.log(`Began on ${branch}, from ${base}:\n${criteria.map(c => `${c.id} ${c.text}`).join("\n")}`); return 0; }
    case "rules": { const bad = broken(mine()); bad.forEach(b => console.error(b)); console.log(bad.length ? 'Rules failed. Repair each place; a real exception gets a comment "rule-ok: <why>"' : "Rules passed"); return bad.length ? 1 : 0; }
    case "test": { // test <command…>: a result counts only for the revision it ran on
      const t = mine(), run = args.join(" "), was = head(); need(run, "Needs the command that runs the tests"); need(clean(), "Commit first: a test result belongs to one exact revision");
      const code = spawnSync(run, { shell: true, stdio: "inherit" }).status, still = head() === was && clean(); if (!still) console.error("The files changed during the test, so its result does not count");
      const now = mine(); working(now, true); now.tests[run] = { head: was, ok: code === 0 && still }; keep(now); console.log(now.tests[run]!.ok ? "Passed" : "Failed"); return now.tests[run]!.ok ? 0 : 1; }
    case "drop": { // drop "<command>" "<why>": a test that was mistyped or does not belong here. The text of the request names it
      const t = mine(), [run = "", why] = args; need(t.tests[run], `No such test. There are: ${Object.keys(t.tests).join("; ") || "none"}`); need(line(why), "Say why"); delete t.tests[run]; t.dropped.push(`${line(run, 200)} (${line(why, 200)})`); keep(t); console.log("Left out, and named in the text of the request"); return 0; }
    case "review": { // review <role>: before a reviewer starts. Writes down what they judge
      const t = mine(), role = roleOf(args[0]); need(judges(role), `"${role}" is no reviewer`); need(clean(), "Commit first: a reviewer judges one exact revision");
      mkdirSync("evidence", { recursive: true }); writeFileSync("evidence/change.diff", `${git(".", "diff", "--no-color", "--no-ext-diff", baseOf(t), "HEAD")}\n`); writeFileSync("evidence/summary.json", `${JSON.stringify({ head: head(), title: t.title, criteria: t.criteria, tests: t.tests }, null, 2)}\n`);
      t.reviews[role] = { role, head: head(), verdict: "at work", seen: [], findings: [] }; judging(t, role, head(), line(git(".", "log", "-1", "--format=%s"), 200), Object.entries(t.tests).filter(([, x]) => x.ok && x.head === head()).map(([c]) => c)); keep(t); console.log(`${role} judges ${head()}`); return 0; }
    case "verdict": { // verdict <role> <file>, with {"verdict":"accepted","seen":[{"id":"AC1","tried":"…","saw":"…","result":"met"}],"findings":["…"]}
      const role = roleOf(args[0]), p = given(1), t = mine(), r = t.reviews[role]; need(r, `Run "review ${role}" first`); need(["accepted", "returned", "blocked"].includes(p.verdict), 'The verdict is "accepted", "returned" or "blocked"');
      const seen: Seen[] = (Array.isArray(p.seen) ? p.seen : []).map((s: any) => ({ ...(s?.id && { id: line(s.id, 20) }), tried: line(s?.tried), saw: line(s?.saw), result: s?.result })), findings = (Array.isArray(p.findings) ? p.findings : []).map((f: unknown) => line(typeof f === "string" ? f : JSON.stringify(f)));
      need(seen.every(s => ["met", "unmet", "open"].includes(s.result) && s.tried && s.saw), 'Each line of "seen" needs tried, saw and a result: met, unmet or open');
      if (p.verdict === "accepted") {
        need(r.head === head() && clean(), "The code is not as it was when this review began, so it cannot be accepted"); need(seen.length, "Say what was tried and what was seen"); need(!seen.some(s => s.result === "unmet"), "A point is unmet, so it cannot be accepted");
        const left = triesTheApp(role) ? t.criteria.filter(c => !seen.some(s => s.id === c.id)) : []; need(!left.length, `Nothing was said about ${left.map(c => c.id).join(", ")}`); need(!triesTheApp(role) || seen.some(s => s.result === "met"), "Nothing was seen working");
      } else need(findings.length || seen.some(s => s.result !== "met"), "Say what has to be repaired, or what was missing");
      if (p.verdict === "returned" && r.verdict !== "returned") t.rounds++; t.reviews[role] = { ...r, verdict: p.verdict, seen, findings }; judged(t, role, { verdict: p.verdict, seen, findings }, r.head); keep(t); console.log(`${role}: ${p.verdict}`); return 0; }
    case "status": { const t = load(); if (!t) { console.log("No ticket is open here"); return 0; } const no = git(".", "rev-parse", "--abbrev-ref", "HEAD") === t.branch ? open(t) : [`Stand on ${t.branch}`];
      console.log([`${t.title} (${t.branch}, from ${t.base}), rounds of corrections: ${t.rounds}`, ...t.criteria.map(c => `  ${c.id} ${c.text}`), ...Object.entries(t.tests).map(([c, x]) => `  Test ${x.ok ? "passed" : "failed"} on ${x.head.slice(0, 7)}: ${c}`), ...Object.values(t.reviews).flatMap(r => [`  ${r.role} ${r.verdict} on ${r.head.slice(0, 7)}`, ...r.findings.map(f => `    - ${f}`)]), no.length ? `Still open:\n${no.map(x => `  - ${x}`).join("\n")}` : "Ready for a pull request"].join("\n")); return 0; }
    case "ready": { const t = mine(), no = open(t); if (no.length) { no.forEach(x => console.error(x)); return 1; } finished(t); keep(t); console.log(words(t)); return 0; }
    case "done": rmSync(file(), { force: true }); console.log("Closed. The guard is off here"); return 0;
    case "reads": { // The hook of the run that looks for tickets: an answer always comes, and without a clear yes it is no
      let ok = false; try { ok = onlyReads(String(JSON.parse(stdin())?.tool_name ?? "")); } catch { /* no */ }
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: ok ? "allow" : "deny", permissionDecisionReason: ok ? "It only reads" : "Here only reading in ticket systems is allowed" } })); return 0; }
    case "guard": { // The hook before each command. Without an open ticket it is never in the way
      let why: string | null = null; try { const i = JSON.parse(stdin()), t = load(i?.cwd || "."); if (t) { const run = String(i?.tool_input?.command ?? ""), who = roleOf(i?.agent_type ?? "");
        why = who && !judges(who) && /showrunner\.mjs["']?\s+verdict\b/.test(run) ? "Who built a change does not judge it" : forbidden(run, t.branch, who); why &&= local(why); } } catch { /* no repository, or not readable */ }
      if (!why) return 0; console.error(`Showrunner: ${why}`); return 2; }
  }
  console.error("Use: start, rules, test, drop, review, verdict, status, ready, done"); return 2;
}
try { process.exitCode = main(); } catch (e) { console.error(e instanceof Error ? e.message.split("\n")[0] : "Failed"); process.exitCode = 1; }
