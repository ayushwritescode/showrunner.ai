// The one tool of a session: node factory.mjs <command>. The session's instructions are in templates/claude/routine.md.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TYPES } from "../../contracts/events.ts";
import { redact } from "../../contracts/redact.ts";
import { EACH, unfit } from "../../automation/lessons.ts";
import { begin, check, close, flush, found, home, hook, machine, MOST_ROUNDS, report, sessionKeys, setting, sorted, state, type Told } from "./progress.ts";
import { forbidden, notToStaging, type Cleared } from "./guard.ts";
import { install, renew } from "./install.ts";
import { check as rules, report as ruleReport } from "./rules.ts";
import { take } from "./take.ts";
import { others, told, type Beside } from "./others.ts";
import { summary, unsafe } from "./proof.ts";
import { api, missing, notAccepted, onStaging, running, unchecked, waitFor, words, type Accepted } from "./handin.ts";

const [command = "", ...args] = process.argv.slice(2);
const stdin = () => readFileSync(0, "utf8");
const text = () => (args[0] && args[0] !== "-" ? args[0] : stdin());
const tell = (t: Told) => { if (t.note) console.error(t.note); };
const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" }).trim();
const project = () => { const s = state(); if (!s) throw new Error("No ticket has begun in this session"); return `factory-${s.ticket}-${s.attempt}`.toLowerCase().replace(/[^a-z0-9-]/g, "-"); };
/** OWNER/NAME of the repository that the session stands in. */
const repoName = () => { const url = git("remote", "get-url", "origin"); return /github\.com[:/](?:x-access-token@)?([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url)?.[1] ?? url.replace(/\.git$/, "").split("/").slice(-2).join("/"); };
/** Files of this project that build SQL on purpose, as the shared repository says. Never from the app's own repository: a ticket could excuse itself there. */
const sqlBuilders = () => { try { return /^SQL_BUILDERS=(.*)$/m.exec(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "projects", repoName().split("/").at(-1)!, "profile.env"), "utf8"))?.[1]!.trim().split(/\s+/).filter(Boolean) ?? []; } catch { return []; } };
const read = (path: string): any => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };
/** A run of the dispatcher is called workspace/ticket/a1. A ticket that was started by hand has another name and no dispatcher to ask. */
const dispatched = (run: string) => /^[^/]+\/[^/]+\/a\d+$/.test(run);
/** Does a person still want this? No answer is not a yes. */
const wanted = async () => { const a = await check(); return a.go === true ? [] : [a.go === false ? `A person stopped it: ${a.reason ?? a.command ?? ""}` : "The dispatcher does not answer, so nobody knows whether the ticket still stands. Try again in some minutes"]; };
/** The accepted change has to be on GitHub exactly as it was judged. */
const pushed = async (repo: string, branch: string, head?: string) => { const sha = (await api(`repos/${repo}/commits/${encodeURIComponent(branch)}`)).sha; return sha === head ? [] : [`${branch} on GitHub is not the accepted revision`]; };
/** The evidence of a ticket lies in the app's repository and never gets into a commit. */
const ownFolder = () => { try { const at = git("rev-parse", "--git-path", "info/exclude"), has = existsSync(at) ? readFileSync(at, "utf8") : ""; if (!/^evidence\/$/m.test(has)) { mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, `${has.replace(/\n?$/, "\n")}evidence/\n`); } } catch { /* not in a repository */ } };
const save = (name: string, v: unknown) => { mkdirSync("evidence", { recursive: true }); writeFileSync(`evidence/${name}`, `${JSON.stringify(v, null, 2)}\n`); };

const cleared = (): Cleared | null => read(`${home()}/cleared.json`), accepted = (): Accepted | null => read(`${home()}/accepted.json`);
/** Who of this run has said what the ticket taught. */
const taught = (run: string): { run: string; roles: string[]; lessons: number } => { const t = read(`${home()}/learned.json`); return t?.run === run ? t : { run, roles: [], lessons: 0 }; };
const refuse = (why: string[]) => { why.forEach(x => console.error(x)); return why.length ? 1 : 0; };

async function main(): Promise<number> {
  switch (command) {
    case "to-staging": { // to-staging <number>: may this session merge this request? Prints the one command that the guard then lets through
      const s = state(), n = Number(args[0]), repo = repoName(); if (!s || !Number.isInteger(n) || n < 1) throw new Error("Needs a ticket and the number of its request into staging");
      const pr = await api(`repos/${repo}/pulls/${n}`), files: any[] = await api(`repos/${repo}/pulls/${n}/files?per_page=100`), no = notToStaging(pr, files, s.branch, repo);
      if (dispatched(s.run) && !no.length) no.push(...notAccepted(s, accepted(), `refs/remotes/origin/${s.base}`, pr.head.sha), ...await pushed(repo, s.branch, accepted()?.head), ...await wanted());
      if (refuse(no)) return 1;
      writeFileSync(`${home()}/cleared.json`, JSON.stringify({ repo, number: n, head: pr.head.sha }));
      console.log(`gh api -X PUT repos/${repo}/pulls/${n}/merge -f sha=${pr.head.sha} -f merge_method=squash -f commit_title="${s.ticket} <what changes, in a few words>"`); return 0; }
    case "on-staging": { // an earlier session merged this very revision into staging: prints the merged revision for staging.sh
      const s = state(), repo = repoName(); if (!s) throw new Error("No ticket has begun in this session");
      const r = await onStaging(s, accepted(), repo); if (!r.no.length) r.no.push(...await pushed(repo, s.branch, accepted()?.head), ...await wanted());
      if (refuse(r.no)) return 1; console.log(r.sha); return 0; }
    case "take": case "begin": { // "take" is for a session; "begin" alone is for a repeat of the tests, where the branch is there already
      const given = text(), p = JSON.parse(given), won = command === "take" && state()?.run !== p.run ? take(p) : undefined;
      if (won && !won.mine) { console.error("Another session has this ticket. End now: report nothing, write nothing, push nothing"); return 5; }
      if (won) renew(fileURLToPath(import.meta.url));
      const s = begin(given); ownFolder(); await flush(); console.log(JSON.stringify({ run: s.run, ...(won && { start: won.start }), branch: s.branch, base: s.base, vm: s.vm, project: project(), correctionRoundsLeft: Math.max(0, MOST_ROUNDS - s.used - s.corrections.length) })); return 0; }
    case "install": console.log(`Guard and reports are on for this machine. Agents: ${install(fileURLToPath(import.meta.url), args[0]!).join(", ")}`); return 0;
    case "found": if (await found(JSON.parse(text()))) return 0; console.error("Not delivered. Say it at the end of the session"); return 1;
    case "sorted": if (await sorted(JSON.parse(text()))) return 0; console.error("The answer was not taken. Check the form once; do not send it more than twice"); return 1;
    case "hook": try { hook(JSON.parse(stdin())); await flush(3000); } catch { /* never in the way */ } return 0;
    case "guard": { let why: string | null = null; try { const i = JSON.parse(stdin()); why = forbidden(String(i?.tool_input?.command ?? ""), state()?.branch, String(i?.agent_type ?? ""), cleared()); } catch { /* not readable: the alarm for staging and production is still there */ } if (!why) return 0; console.error(why); return 2; }
    case "flush": { const n = await flush(); if (n) console.error(`${n} reports wait`); return 0; }
    case "close": tell(await close(args[0] ?? "Finished")); return 0;
    case "blocked": { const reason = args[0] ?? "No reason given", a = await check(reason); report("heartbeat", { data: { activity: "Stopped, waits for a person" } }); if (a.go === "unknown") console.error("ClickUp was not told. Say it at the end of the session"); tell(await close(reason)); return 0; }
    case "learned": { // a lesson needs a finding of this session: what nobody found here is an opinion
      const s = state(), v = JSON.parse(text()); if (!s) throw new Error("No ticket has begun in this session");
      const list = (x: unknown): any[] => Array.isArray(x) ? x : [], t = taught(s.run), lessons: { text: string; why: string; by?: string }[] = [], known = list(v.known);
      list(v.lessons).forEach((l, n) => {
        const why = s.findings[l?.finding_id], no = !why ? "it names no finding of this session" : t.lessons + lessons.length >= EACH ? `one ticket teaches at most ${EACH}` : unfit(l.text, why);
        if (no) console.error(`Lesson ${n + 1} was left out: ${no}`); else lessons.push({ text: l.text, why: why!, ...(typeof l.by === "string" && { by: l.by }) });
      });
      if ((lessons.length || known.length) && (await check(undefined, { lessons, known })).go === "unknown") { console.error("The lessons were not delivered. Send them once more"); return 1; }
      writeFileSync(`${home()}/learned.json`, JSON.stringify({ run: s.run, roles: [...new Set([...t.roles, ...lessons.flatMap(l => l.by ?? []), ...list(v.none).map(String)])], lessons: t.lessons + lessons.length })); return 0; }
    case "request": { // hands the change in: the text for the request into staging, or what is still missing
      const s = state(), r = read("evidence/summary.json"), head = git("rev-parse", "HEAD"); if (!s) throw new Error("No ticket has begun in this session");
      if (refuse([...missing(s, r, head), ...(git("rev-parse", "--abbrev-ref", "HEAD") === s.branch ? [] : [`Stand on ${s.branch}`])])) return 1;
      writeFileSync(`${home()}/accepted.json`, JSON.stringify({ run: s.run, head, summary: r } satisfies Accepted)); console.log(words(s, r)); return 0; }
    case "production": { // the text for the request into production. A point that staging cannot show is named in it and left to the person who merges; one that failed stops here
      const s = state(), staging = read("evidence/staging.json"), a = accepted(); if (!s) throw new Error("No ticket has begun in this session");
      const said = taught(s.run).roles, quiet = ["Builder", ...Object.keys(s.reviews)].filter(r => !said.includes(r));
      const left = unchecked(s, staging), no = [(!a || a.run !== s.run) && "It was not handed in", left.no, quiet.length > 0 && `Nobody has said what this ticket taught ${quiet.join(", ")}. Hand it in with "learned", as step 13 says: a lesson with "by", or the role in "none"`].filter((x): x is string => !!x);
      if (!no.length) no.push(...await pushed(repoName(), s.branch, a!.head), ...await wanted());
      if (refuse(no)) return 1; console.error(left.open ? `Open it as a draft (draft=true): ${left.open} of ${staging.criteria.length} points were not checked on staging` : "Open it as a normal request");
      let same: Beside[] = []; try { same = others(s, a!.head).filter(o => o.same.length); } catch { console.error("Whether other open tickets change the same files could not be looked up. Say so in the request"); }
      console.log(words(s, a!.summary, staging, same)); return 0; }
    case "others": { // the other open tickets of the project and what they change. Only information: it never stops the work
      const s = state(); if (!s) throw new Error("No ticket has begun in this session");
      try { console.log(told(s, others(s))); } catch { console.log("What the other open tickets change could not be looked up. Go on without it"); } return 0; }
    case "opened": { // opened <link>: the production request is there. This gives the place to the next ticket
      const s = state(), url = args[0] ?? "", repo = repoName(); if (!s || !new RegExp(`^https://github\\.com/${repo.replace(/[.]/g, "\\.")}/pull/\\d+$`, "i").test(url)) throw new Error("Needs a ticket and the link of its production request");
      tell(report("production_pr.opened", { run: s.now, data: { approval: "pending", url, revision: accepted()?.head } })); if ((await check(undefined, undefined, url)).go === "unknown") console.error("The dispatcher was not told. GitHub tells it as well"); await flush(); return 0; }
    case "check": { const a = await check(); console.log(JSON.stringify(a)); return a.go === false ? 4 : 0; }
    case "project": console.log(project()); return 0;
    case "rules": { // rules [report.xml]: the code rules on what this ticket adds
      const s = state(); if (!s) throw new Error("No ticket has begun in this session");
      const r = rules(s.base, sqlBuilders()), bad = r.filter(x => x.places.length);
      if (args[0]) writeFileSync(args[0], ruleReport(r));
      for (const x of bad) console.error(`${x.name}: ${x.places.join(", ")}`);
      console.log(bad.length ? 'Rules failed. Repair each place; a real exception gets a comment "rule-ok: <why>"' : "Rules passed"); return bad.length ? 1 : 0; }
    case "stack-check": { const no = unsafe(JSON.parse(stdin()), project(), [process.env.APP_DIR ?? "", process.env.FACTORY_DIR ?? ""]); no.forEach(n => console.error(n)); return no.length ? 1 : 0; }
    case "summary": {
      const s = state(); if (!s) throw new Error("No ticket has begun in this session");
      if (git("status", "--porcelain")) { console.error("Commit first: a test report belongs to one exact revision"); return 1; }
      const r = summary("evidence", args, { run: s.run, ticket: s.ticket, scope: s.scope, head: git("rev-parse", "HEAD"), vm: machine() });
      save("summary.json", r); console.log(JSON.stringify(r.tests)); r.problems.forEach(p => console.error(p)); return r.result === "passed" ? 0 : 1;
    }
    case "staging": { // staging <revision> <command…>
      const s = state(), workflow = process.env.STAGING_WORKFLOW || "deploy-staging.yml", [want, ...run] = args, repo = repoName();
      if (!s || !want || !run.length) throw new Error("Needs a ticket, the merged revision and the test command");
      const before = read("evidence/staging.json"), now = () => running(repo, workflow, want);
      if (before?.run === s.run && before.wanted === want && before.criteria?.some((k: any) => k.result === "unmet")) throw new Error("A criterion was unmet on this revision. Another test does not undo that: a person decides");
      const out: Record<string, unknown> = { run: s.run, round: s.now, wanted: want, workflow, vm: machine(), result: "incomplete" };
      const first = await waitFor(now, Number(process.env.FACTORY_STAGING_MINUTES ?? 60)); out.before = first.seen; out.deployment = first.link;
      if (!first.ok) { out.reason = first.stop; save("staging.json", out); console.error(out.reason); return 1; }
      tell(report("deployment.ready", { run: s.now, data: { revision: want, environment: "staging" } }));
      const keys = await sessionKeys(), t = spawnSync(run[0]!, run.slice(1), { stdio: "inherit", env: { ...process.env, FACTORY_VM: machine(), FACTORY_TEST_USER: setting("FACTORY_TEST_USER") ?? "", FACTORY_TEST_PASSWORD: setting("FACTORY_TEST_PASSWORD") ?? "", ...keys } });
      out.after = (await now().catch(() => undefined))?.seen;
      if (out.after !== out.before) out.reason = "Staging changed during the test, so its result does not count"; else out.result = t.status === 0 ? "passed" : t.status === 75 || t.status === null ? "blocked" : "failed"; // 75: the test says that it could not check
      save("staging.json", out); if (out.reason) console.error(out.reason); return out.result === "passed" ? 0 : 1;
    }
    case "with-keys": { // with-keys <command…>: runs one program with the keys that this organisation lets its sessions use
      if (!args.length) throw new Error("Needs a command"); return spawnSync(args[0]!, args.slice(1), { stdio: "inherit", env: { ...process.env, ...await sessionKeys() } }).status ?? 1;
    }
    case "judged": { // judged '[{"id":"AC1","result":"met","seen":"..."}]': what a reviewer saw on staging, for every criterion
      const s = state(), out = read("evidence/staging.json");
      if (!s || out?.run !== s.run || out.result !== "passed" || out.criteria) throw new Error("Run staging.sh first: each passed staging test is judged once");
      const ids: string[] = (accepted()?.run === s.run ? accepted()!.summary : read("evidence/summary.json")).criteria.map((k: any) => String(k.id)), given = JSON.parse(text());
      if (!Array.isArray(given) || given.length !== ids.length || !ids.every(id => given.some(g => g?.id === id))) throw new Error(`Give one result for each criterion: ${ids.join(", ")}`);
      if (!given.every(g => ["met", "unmet", "blocked"].includes(g.result) && typeof g.seen === "string" && g.seen.trim())) throw new Error('Each result is "met", "unmet" or "blocked", with what you saw in "seen"');
      const after = (await running(repoName(), out.workflow, out.wanted).catch(() => undefined))?.seen, has = (r: string) => given.some(g => g.result === r);
      out.criteria = given.map(g => ({ id: g.id, result: g.result, seen: redact(g.seen).slice(0, 200) }));
      if (!after) { out.result = "blocked"; out.reason = "After it was judged, nobody could say what staging runs"; }
      else if (after !== out.before) { out.after = after; out.result = "incomplete"; out.reason = "Staging changed while it was judged, so the result does not count"; }
      else out.result = has("unmet") ? "failed" : has("blocked") ? "blocked" : "passed";
      save("staging.json", out); console.log(`Staging: ${out.result}`); if (out.reason) console.error(out.reason); return out.result === "passed" ? 0 : 1;
    }
  }
  if (Object.hasOwn(TYPES, command)) { const t = report(command, args[0] ? JSON.parse(text()) : {}); tell(t); if (t.stop) return 3; if (t.ok && command === "node.finished") console.log("Recorded"); await flush(3000); return 0; }
  console.error(`Unknown command "${command}"`); return 2;
}
const reporting = Object.hasOwn(TYPES, command) || ["hook", "guard", "flush", "close"].includes(command);
main().then(c => { process.exitCode = c; }, e => { console.error(e instanceof Error ? e.message : "Failed"); process.exitCode = reporting ? 0 : 1; });
