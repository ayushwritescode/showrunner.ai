// Made by "npm run pack" from scripts/local/cli.ts. Change that file, not this one.

// scripts/local/cli.ts
import { execFileSync as execFileSync2, spawnSync } from "node:child_process";
import { appendFileSync as appendFileSync2, existsSync as existsSync2, mkdirSync, readFileSync as readFileSync2, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname as dirname2, join as join2 } from "node:path";

// contracts/redact.ts
var RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[key removed]"],
  [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/g, "[key removed]"],
  [/\b(gh[pousr]_|github_pat_|sk_live_|rk_live_|sk_test_|sk-ant-|sk-|xox[abprs]-|glpat-|showrun_|pk_\d+_)[A-Za-z0-9_-]{12,}/g, "[key removed]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]*)?/g, "[token removed]"],
  [/\b(bearer|basic)\s+[A-Za-z0-9+/=._~-]{8,}/gi, "$1 [token removed]"],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s@]+@/gi, "$1[sign-in removed]@"],
  [/((?:pass(?:word|wd)?|pwd|secret|token|api[-_ ]?key|access[-_ ]?key|client[-_ ]?secret|authorization|cookie|signingkey)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi, "$1[removed]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, "[address removed]"]
];
function redactText(s) {
  let out = s;
  for (const [find, put] of RULES) out = out.replace(find, put);
  return out;
}
function redact(value) {
  if (typeof value === "string") {
    if (/^https:\/\//.test(value) && !/\s/.test(value)) {
      try {
        const u = new URL(value);
        u.search = "";
        u.hash = "";
        return redactText(u.toString());
      } catch {
      }
    }
    return redactText(value);
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)]));
  return value;
}

// contracts/roles.ts
var judges = (role) => /review|quality|architect|^(dba|security|infra([ /-]aws)?)$/i.test(role);
var triesTheApp = (role) => /^(reviewer([ /-]tester)?|principal[ -]quality[ -]engineer)$/i.test(role);

// contracts/kit.ts
var LOOKS = ["Read", "Grep", "Glob"];
var RUNS = [...LOOKS, "Bash"];
var writes = (id) => /^(builder|principal-software-engineer)$/.test(id);

// scripts/factory/guard.ts
var parts = (s) => s.split(/&&|\|\||[;|\n&]/).map((x) => x.trim()).filter(Boolean);
var words = (s) => (s.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => w.replace(/^(["'])(.*)\1$/, "$2"));
var merges = (part, c) => !!c && new RegExp(`^gh api (?:-X|--method) PUT "?/?repos/${c.repo.replace(/[.]/g, "\\.")}/pulls/${c.number}/merge"? -f "?sha=${c.head}"? -f "?merge_method=squash"?(?: -f commit_title=(?:"[^"$\`]*"|'[^']*'))?$`).test(part);
function forbidden(command2, branch, agent = "", cleared) {
  const own2 = branch ? `Push only your own branch: git push origin HEAD:${branch}` : "Run factory.mjs begin first; then push only your own branch";
  for (const part of parts(command2.replace(/\\\n/g, " "))) {
    if (!(judges(agent) || /^general/i.test(agent)) && /factory\.mjs["']?\s+judged\b/.test(part)) return "Who built a change does not judge it: a fresh reviewer runs judged";
    const w = words(part), g = w.findIndex((x) => /(^|\/)git$/.test(x)), p = g < 0 ? -1 : w.indexOf("push", g + 1);
    if (p > 0 && !w.slice(g + 1, p).some((x) => ["commit", "log", "grep", "stash", "show"].includes(x))) {
      if (judges(agent)) return "A reviewer judges and pushes nothing";
      if (agent && !writes(agent)) return "Only the session itself and its one writer push";
      const rest = w.slice(p + 1).filter((x) => !/^\d?>/.test(x)), flags = rest.filter((x) => x.startsWith("-")), refs = rest.filter((x) => !x.startsWith("-")).slice(1);
      if (flags.some((f) => /^(--all|--mirror|--tags|--delete|-d|--prune|--follow-tags)$/.test(f)) || !branch || !refs.length || refs.some((r) => ![branch, `${branch}-staging`].includes((r.replace(/^\+/, "").split(":").at(-1) ?? "").replace(/^refs\/heads\//, "")))) return own2;
    }
    if (!agent && merges(part, cleared)) continue;
    if (/(^|[\s/])gh(\s|$)|api\.github\.com/.test(part) && (/\bpr\s+(merge|review)\b|\/pulls\/\d+\/merge\b|\/merges\b|\/git\/refs|\/branches\/|\/dispatches\b|mergePullRequest|updateRef|enablePullRequestAutoMerge/.test(part) || /\/pulls\/\d+\/reviews\b/.test(part) && /\s(-X|--method|-f|-F|--field|--raw-field|--input|-d|--data\S*)/.test(part) || /\/contents\//.test(part) && /(-X|--method)[\s=]*(PUT|DELETE)/i.test(part))) return "A session merges only its own request into staging: run factory.mjs to-staging <number> first and use exactly the command it prints. Nothing else on GitHub is merged, approved, started or moved";
  }
  return null;
}

// scripts/factory/rules.ts
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
var CODE = /\.(cs|razor|cshtml|ts|tsx|js|jsx|py)$/i;
var RULES2 = [
  {
    name: "no-new-secret",
    unless: /\b(example|dummy|placeholder|changeme)\b|\$\{|<[^>]*>|\*{3}/i,
    find: /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(AKIA|ASIA)[0-9A-Z]{16}\b|\b(gh[pousr]_|github_pat_|sk_live_|rk_live_|sk-ant-|xox[abprs]-|glpat-)[A-Za-z0-9_-]{16,}|\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|:\/\/[^\s/:@"'{}$]+:[^\s@"'{}$]{3,}@|(password|passwd|pwd|secret|api[-_]?key|access[-_]?key|client[-_]?secret|signing[-_]?key|token)["']?\s*[:=]\s*@?["'][^"'\s{}]{8,}["']|[;"'](password|pwd)=[^;"'{}\s]{3,}[;"']/gi
  },
  // A string with SQL in capitals that takes a value in by interpolation or "+". In small letters too, every "could not delete from" would
  // count.
  {
    name: "no-sql-from-strings",
    only: CODE,
    find: /^(?=.*["'`][^"'`]*\b(SELECT\b[^"'`]*\bFROM|INSERT\s+INTO|UPDATE\s+[\w.[\]]+\s+SET|DELETE\s+FROM|WHERE\s+[\w.[\]]+\s*(=|LIKE\b|IN\b)))(?=.*((\$@?|@\$|\bf)("[^"]*\{|'[^']*\{)|`[^`]*\$\{|["']\s*\+\s*[A-Za-z_(]|[\w)\]]\s*\+\s*["'])).*$/gm
  },
  // Empty, or catching everything with only a comment. A comment on a named exception is taken as deliberate.
  {
    name: "no-silent-catch",
    only: CODE,
    find: /\bcatch\b\s*(\([^)]*\))?\s*(when\s*\([^)]*\)\s*)?\{\s*\}|\bcatch\b\s*(\(\s*(System\.)?Exception(\s+\w+)?\s*\))?\s*\{(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*\}|\.catch\(\s*(\(\s*\w*\s*\)|\w+)\s*=>\s*\{\s*\}\s*\)|^[ \t]*except\b[^\n:]*:[ \t]*(#[^\n]*)?(\n[ \t]*(#[^\n]*)?)*pass\b/gm
  },
  { name: "no-async-void", only: /\.(cs|razor)$/i, find: /\basync\s+void\s+\w+\s*(<[^>]*>)?\s*\((?![^)]*(\bsender\b|EventArgs))[^)]*\)/g }
];
var OURS = /^(factory|scripts\/factory)\/|(^|\/)(wwwroot\/lib\/|dist\/|package-lock\.json$|[^/]+\.min\.(js|css)$)/;
function added(base) {
  const git2 = (...a) => execFileSync("git", ["-c", "core.quotepath=false", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
  let from = "";
  for (const ref of [`refs/remotes/origin/${base}`, `refs/heads/${base}`]) try {
    from ||= git2("merge-base", "HEAD", ref).trim();
  } catch {
  }
  if (!from) throw new Error(`The base "${base}" is not here, so the rules cannot tell what is new. Fetch it with its history`);
  const out = /* @__PURE__ */ new Map(), whole = /* @__PURE__ */ new Map();
  let file3 = "", head2 = false;
  for (const l of git2("diff", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "--find-renames", "--src-prefix=a/", "--dst-prefix=b/", "-U0", from, "--").split("\n")) {
    if (l.startsWith("diff --git ")) {
      head2 = true;
      file3 = "";
    }
    if (head2 && l.startsWith("+++ b/")) file3 = l.slice(6).replace(/\t?\r?$/, "");
    if (l.startsWith("@@ ")) head2 = false;
    const h = file3 && /^@@ .* \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (!h) continue;
    const set = out.get(file3) ?? /* @__PURE__ */ new Set();
    out.set(file3, set);
    for (let n = 0; n < Number(h[2] ?? 1); n++) set.add(Number(h[1]) + n);
  }
  for (const f of git2("ls-files", "--others", "--exclude-standard").split("\n").filter(Boolean)) whole.set(f, { has: () => true });
  return new Map([...out, ...whole]);
}
function check(base, sqlBuilders = []) {
  const found = RULES2.map((r) => ({ name: r.name, places: [] }));
  for (const [file3, lines] of added(base)) {
    if (OURS.test(file3)) continue;
    let bytes;
    try {
      bytes = readFileSync(file3);
    } catch {
      continue;
    }
    const wide = bytes[0] === 255 && bytes[1] === 254;
    let text = bytes.toString(wide ? "utf16le" : "utf8");
    if (text.includes("\0") && !CODE.test(file3)) continue;
    text = text.replace(/\r\n/g, "\n");
    const all = text.split("\n");
    RULES2.forEach((r, i) => {
      if (r.only && !r.only.test(file3) || r.name === "no-sql-from-strings" && sqlBuilders.some((b) => file3 === b || file3.endsWith(`/${b}`))) return;
      for (const m of text.matchAll(r.find)) {
        const first = text.slice(0, m.index).split("\n").length, last = first + m[0].split("\n").length - 1;
        let hit = 0;
        for (let n = first; n <= last && !hit; n++) if (lines.has(n)) hit = n;
        if (!hit || r.unless?.test(m[0]) || /(\/\/|\/\*|@\*|<!--|#)[ \t]*rule-ok:[ \t]*[A-Za-z]{3}/.test(all.slice(Math.max(0, first - 2), last).join("\n"))) continue;
        found[i].places.push(`${file3}:${hit}`);
      }
    });
  }
  return found;
}

// scripts/local/reads.ts
var TRACKERS = /clickup|jira|atlassian|linear|github|gitlab|asana|monday|notion|trello|shortcut|youtrack|azure|devops/i;
var READS = /(^|[_-])(get|list|search|filter|find|read|fetch|query|view|info|whoami)([_-]|$)/i;
var CHANGES = /(^|[_-])(create|update|delete|add|remove|send|set|merge|move|write|execute|run|attach|start|stop|post|edit|upload|archive|assign|close|resolve|transition|ask|share|invite)([_-]|$)/i;
function onlyReads(name) {
  const [, server = "", tool = ""] = /^mcp__(.+?)__(.+)$/.exec(name) ?? [], words3 = tool.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return TRACKERS.test(server) && READS.test(words3) && !CHANGES.test(words3);
}

// scripts/local/report.ts
import { appendFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
function own(folder) {
  const real = (p) => {
    const r = realpathSync.native(p);
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  try {
    let at = process.cwd();
    while (!existsSync(join(at, ".git"))) {
      if (dirname(at) === at) return false;
      at = dirname(at);
    }
    return real(at) === real(folder);
  } catch {
    return false;
  }
}
var file = !process.env.SHOWRUNNER_FOLDER || own(process.env.SHOWRUNNER_FOLDER) ? process.env.SHOWRUNNER_OUTBOX : void 0;
var attempt = process.env.SHOWRUNNER_ATTEMPT ?? "a1";
var NAMES = { "reviewer-tester": "Reviewer/Tester", security: "Security", dba: "DBA", "infra-aws": "Infra AWS" };
var tell = (e) => {
  if (file) appendFileSync(file, `${JSON.stringify({ attempt, ...e })}
`);
};
var run = (r) => `r${r.n}`;
var builder = (r) => `b${r.n}`;
function next(t, purpose) {
  const old = t.round?.attempt === attempt ? t.round : void 0, r = t.round = { attempt, n: (old?.n ?? 0) + 1, nodes: {}, found: t.round?.attempt === attempt ? t.round.found : [] };
  tell({ type: "run.started", run: run(r), data: { purpose, previous_run: old ? run(old) : null } });
  tell({ type: "node.started", run: run(r), node: builder(r), data: { role: "Builder", branch: t.branch, ...purpose === "implementation" && { input: t.criteria.map((c) => `- ${c.text}`).join("\n").slice(0, 2e3) } } });
}
function working(t, again) {
  if (file && t.round?.attempt !== attempt) next(t, again ? "recovery" : "implementation");
}
function judging(t, role, head2, about, tests) {
  if (!file) return;
  working(t, true);
  const r = t.round;
  if (!r.built) {
    for (const f of r.found.filter((f2) => f2.open)) {
      tell({ type: "finding.resolved", run: run(r), node: builder(r), data: { finding_id: f.id, summary: about.slice(0, 1e3) || "Repaired", revision: head2 } });
      f.open = false;
    }
    tell({ type: "node.finished", run: run(r), node: builder(r), data: { verdict: "passed", revision: head2, output: [`- ${about}`, ...tests.map((x) => `- Passed: ${x}`)].join("\n").slice(0, 2e3) } });
    r.built = true;
  }
  r.nodes[role] = `${role}-${run(r)}-${Object.keys(r.nodes).length + 1}`;
  tell({ type: "node.started", run: run(r), node: r.nodes[role], data: { role: NAMES[role] ?? role, depends_on: [builder(r)], revision: head2 } });
}
function judged(t, role, a, head2) {
  const r = t.round, node = r?.nodes[role];
  if (!file || !r || !node) return;
  for (const s of a.seen) tell({ type: "check.seen", run: run(r), node, data: { criterion: (t.criteria.find((c) => c.id === s.id)?.text ?? s.tried).slice(0, 300), tried: s.tried, saw: s.saw, result: s.result, revision: head2 } });
  for (const f of a.findings) {
    const id = `f${r.found.length + 1}`;
    r.found.push({ id, open: true, node });
    tell({ type: "finding.raised", run: run(r), node, data: { finding_id: id, summary: f } });
  }
  tell({ type: "node.finished", run: run(r), node, data: { verdict: a.verdict, revision: head2, ...a.findings.length && { output: a.findings.map((f) => `- ${f}`).join("\n").slice(0, 2e3) } } });
  const here = Object.keys(r.nodes).map((k) => t.reviews[k]).filter((x) => !!x);
  if (here.some((x) => x.verdict === "at work") || !here.some((x) => x.verdict === "returned")) return;
  for (const x of here.filter((x2) => x2.verdict === "returned")) {
    const from = r.nodes[x.role], own2 = r.found.filter((f) => f.open && f.node === from);
    for (const f of own2.length ? own2 : [void 0]) tell({ type: "correction.requested", run: run(r), node: from, to: `b${r.n + 1}`, data: { ...f && { finding_id: f.id }, next_run: `r${r.n + 1}` } });
  }
  tell({ type: "run.finished", run: run(r), data: { outcome: "correction" } });
  next(t, "correction");
}
function finished(t) {
  const r = t.round;
  if (!file || !r || r.over || r.attempt !== attempt) return;
  r.over = true;
  tell({ type: "run.finished", run: run(r), data: { outcome: "accepted" } });
}

// scripts/local/cli.ts
var [command = "", ...args] = process.argv.slice(2);
var stdin = () => readFileSync2(0, "utf8");
var given = (at = 0) => {
  const a = args[at] ?? "-", raw = a === "-" ? stdin() : /^\s*\{/.test(a) ? a : readFileSync2(a, "utf8");
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("This is no valid JSON. Write it into a file and give the name of the file");
  }
};
var git = (at, ...a) => execFileSync2("git", ["-C", at, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trim();
var file2 = (at = ".") => join2(git(at, "rev-parse", "--absolute-git-dir"), "showrunner.json");
var load = (at = ".") => {
  const f = file2(at);
  return existsSync2(f) ? JSON.parse(readFileSync2(f, "utf8")) : null;
};
var keep = (t) => {
  const f = file2();
  writeFileSync(`${f}.new`, JSON.stringify(t, null, 2));
  renameSync(`${f}.new`, f);
};
var need = (ok, why) => {
  if (!ok) throw new Error(why);
};
var line = (v, n = 500) => redact(String(v ?? "").replace(/\s+/g, " ").trim()).slice(0, n);
var mine = () => {
  const t = load();
  need(t, "No ticket has begun here. Run start first");
  need(git(".", "rev-parse", "--abbrev-ref", "HEAD") === t.branch, `This ticket is on the branch ${t.branch}`);
  return t;
};
var head = () => git(".", "rev-parse", "HEAD");
var clean = () => !git(".", "status", "--porcelain", "--", ":/", ":(exclude,top)evidence");
var baseOf = (t) => {
  for (const r of [`refs/remotes/origin/${t.base}`, `refs/heads/${t.base}`]) try {
    return git(".", "merge-base", "HEAD", r);
  } catch {
  }
  throw new Error(`The base "${t.base}" is not here. Fetch it first`);
};
var roleOf = (name = "") => name.split(":").at(-1);
var broken = (t) => check(t.base).filter((r) => r.places.length).map((r) => `${r.name}: ${r.places.join(", ")}`);
var local = (why) => /factory\.mjs|staging/i.test(why) && !/^Push only/.test(why) ? "Merging, and changing branches on GitHub, is for a person" : why;
function open(t) {
  const now = head(), tests = Object.entries(t.tests), all = Object.values(t.reviews);
  return [
    !clean() && "Commit first: a verdict belongs to one exact revision",
    !tests.length && "No test has run",
    ...broken(t),
    ...tests.filter(([, x]) => !x.ok || x.head !== now).map(([c, x]) => `${x.head === now ? "It fails" : "It has not run on this revision"}: ${c}`),
    !all.some((r) => triesTheApp(r.role)) && "No reviewer-tester has judged it",
    ...all.filter((r) => r.verdict !== "accepted" || r.head !== now).map((r) => `${r.role} has not accepted this revision`)
  ].filter((x) => !!x);
}
var words2 = (t) => {
  const all = Object.values(t.reviews), by = all.find((r) => triesTheApp(r.role)), seen = (p) => by.seen.find((s) => s.id === p.id), left = t.criteria.filter((p) => seen(p).result === "open");
  return [
    t.ticket ? `Ticket ${t.ticket}: ${t.title}` : t.title,
    "",
    ...left.length ? ["**Not checked.** Nothing failed, but these points could not be tried on a developer's computer:", "", ...left.map((p) => `- **${p.text}**
  Why not: ${seen(p).saw}`), ""] : [],
    "**Seen working**",
    "",
    ...t.criteria.filter((p) => !left.includes(p)).map((p) => `- **${p.text}**
  Tried: ${seen(p).tried}
  Saw: ${seen(p).saw}`),
    "",
    `Tests that passed: ${Object.keys(t.tests).map((c) => `\`${c}\``).join(", ")}. Accepted by: ${all.map((r) => r.role).join(", ")}. Rounds of corrections: ${t.rounds}.${t.dropped.length ? ` Left out of the tests: ${t.dropped.join("; ")}.` : ""}`
  ].join("\n");
};
function main() {
  switch (command) {
    case "start": {
      const p = given(), branch = git(".", "rev-parse", "--abbrev-ref", "HEAD"), base = line(p.base, 100) || "main", old = load();
      need(line(p.title), "A ticket needs a title");
      need(branch !== "HEAD" && branch !== base && !/^(main|master|production|staging)$/.test(branch), "Make a branch for this ticket first");
      need(!old || old.branch === branch, `Another ticket is open here, on ${old?.branch}. Finish it with "done", or use a worktree of its own`);
      const criteria = (Array.isArray(p.criteria) ? p.criteria : []).map((c, i) => ({ id: `AC${i + 1}`, text: line(c?.text), refuses: c?.refuses === true }));
      need(criteria.length && criteria.every((c) => c.text), "Write what must be true afterwards, one criterion for each point");
      need(criteria.some((c) => c.refuses), 'At least one criterion says what must be refused or must not happen ("refuses": true)');
      const t = { title: line(p.title, 200), ...p.ticket && { ticket: line(p.ticket, 100) }, base, branch, criteria, tests: {}, dropped: [], reviews: {}, rounds: old?.rounds ?? 0, ...old?.round && { round: old.round } };
      baseOf(t);
      const no = git(".", "rev-parse", "--git-path", "info/exclude"), has = existsSync2(no) ? readFileSync2(no, "utf8") : "";
      if (!/^evidence\/$/m.test(has)) {
        mkdirSync(dirname2(no), { recursive: true });
        appendFileSync2(no, `${has && !has.endsWith("\n") ? "\n" : ""}evidence/
`);
      }
      working(t, !!old);
      keep(t);
      console.log(`Began on ${branch}, from ${base}:
${criteria.map((c) => `${c.id} ${c.text}`).join("\n")}`);
      return 0;
    }
    case "rules": {
      const bad = broken(mine());
      bad.forEach((b) => console.error(b));
      console.log(bad.length ? 'Rules failed. Repair each place; a real exception gets a comment "rule-ok: <why>"' : "Rules passed");
      return bad.length ? 1 : 0;
    }
    case "test": {
      const t = mine(), run2 = args.join(" "), was = head();
      need(run2, "Needs the command that runs the tests");
      need(clean(), "Commit first: a test result belongs to one exact revision");
      const code = spawnSync(run2, { shell: true, stdio: "inherit" }).status, still = head() === was && clean();
      if (!still) console.error("The files changed during the test, so its result does not count");
      const now = mine();
      working(now, true);
      now.tests[run2] = { head: was, ok: code === 0 && still };
      keep(now);
      console.log(now.tests[run2].ok ? "Passed" : "Failed");
      return now.tests[run2].ok ? 0 : 1;
    }
    case "drop": {
      const t = mine(), [run2 = "", why] = args;
      need(t.tests[run2], `No such test. There are: ${Object.keys(t.tests).join("; ") || "none"}`);
      need(line(why), "Say why");
      delete t.tests[run2];
      t.dropped.push(`${line(run2, 200)} (${line(why, 200)})`);
      keep(t);
      console.log("Left out, and named in the text of the request");
      return 0;
    }
    case "review": {
      const t = mine(), role = roleOf(args[0]);
      need(judges(role), `"${role}" is no reviewer`);
      need(clean(), "Commit first: a reviewer judges one exact revision");
      mkdirSync("evidence", { recursive: true });
      writeFileSync("evidence/change.diff", `${git(".", "diff", "--no-color", "--no-ext-diff", baseOf(t), "HEAD")}
`);
      writeFileSync("evidence/summary.json", `${JSON.stringify({ head: head(), title: t.title, criteria: t.criteria, tests: t.tests }, null, 2)}
`);
      t.reviews[role] = { role, head: head(), verdict: "at work", seen: [], findings: [] };
      judging(t, role, head(), line(git(".", "log", "-1", "--format=%s"), 200), Object.entries(t.tests).filter(([, x]) => x.ok && x.head === head()).map(([c]) => c));
      keep(t);
      console.log(`${role} judges ${head()}`);
      return 0;
    }
    case "verdict": {
      const role = roleOf(args[0]), p = given(1), t = mine(), r = t.reviews[role];
      need(r, `Run "review ${role}" first`);
      need(["accepted", "returned", "blocked"].includes(p.verdict), 'The verdict is "accepted", "returned" or "blocked"');
      const seen = (Array.isArray(p.seen) ? p.seen : []).map((s) => ({ ...s?.id && { id: line(s.id, 20) }, tried: line(s?.tried), saw: line(s?.saw), result: s?.result })), findings = (Array.isArray(p.findings) ? p.findings : []).map((f) => line(typeof f === "string" ? f : JSON.stringify(f)));
      need(seen.every((s) => ["met", "unmet", "open"].includes(s.result) && s.tried && s.saw), 'Each line of "seen" needs tried, saw and a result: met, unmet or open');
      if (p.verdict === "accepted") {
        need(r.head === head() && clean(), "The code is not as it was when this review began, so it cannot be accepted");
        need(seen.length, "Say what was tried and what was seen");
        need(!seen.some((s) => s.result === "unmet"), "A point is unmet, so it cannot be accepted");
        const left = triesTheApp(role) ? t.criteria.filter((c) => !seen.some((s) => s.id === c.id)) : [];
        need(!left.length, `Nothing was said about ${left.map((c) => c.id).join(", ")}`);
        need(!triesTheApp(role) || seen.some((s) => s.result === "met"), "Nothing was seen working");
      } else need(findings.length || seen.some((s) => s.result !== "met"), "Say what has to be repaired, or what was missing");
      if (p.verdict === "returned" && r.verdict !== "returned") t.rounds++;
      t.reviews[role] = { ...r, verdict: p.verdict, seen, findings };
      judged(t, role, { verdict: p.verdict, seen, findings }, r.head);
      keep(t);
      console.log(`${role}: ${p.verdict}`);
      return 0;
    }
    case "status": {
      const t = load();
      if (!t) {
        console.log("No ticket is open here");
        return 0;
      }
      const no = git(".", "rev-parse", "--abbrev-ref", "HEAD") === t.branch ? open(t) : [`Stand on ${t.branch}`];
      console.log([`${t.title} (${t.branch}, from ${t.base}), rounds of corrections: ${t.rounds}`, ...t.criteria.map((c) => `  ${c.id} ${c.text}`), ...Object.entries(t.tests).map(([c, x]) => `  Test ${x.ok ? "passed" : "failed"} on ${x.head.slice(0, 7)}: ${c}`), ...Object.values(t.reviews).flatMap((r) => [`  ${r.role} ${r.verdict} on ${r.head.slice(0, 7)}`, ...r.findings.map((f) => `    - ${f}`)]), no.length ? `Still open:
${no.map((x) => `  - ${x}`).join("\n")}` : "Ready for a pull request"].join("\n"));
      return 0;
    }
    case "ready": {
      const t = mine(), no = open(t);
      if (no.length) {
        no.forEach((x) => console.error(x));
        return 1;
      }
      finished(t);
      keep(t);
      console.log(words2(t));
      return 0;
    }
    case "done":
      rmSync(file2(), { force: true });
      console.log("Closed. The guard is off here");
      return 0;
    case "reads": {
      let ok = false;
      try {
        ok = onlyReads(String(JSON.parse(stdin())?.tool_name ?? ""));
      } catch {
      }
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: ok ? "allow" : "deny", permissionDecisionReason: ok ? "It only reads" : "Here only reading in ticket systems is allowed" } }));
      return 0;
    }
    case "guard": {
      let why = null;
      try {
        const i = JSON.parse(stdin()), t = load(i?.cwd || ".");
        if (t) {
          const run2 = String(i?.tool_input?.command ?? ""), who = roleOf(i?.agent_type ?? "");
          why = who && !judges(who) && /showrunner\.mjs["']?\s+verdict\b/.test(run2) ? "Who built a change does not judge it" : forbidden(run2, t.branch, who);
          why &&= local(why);
        }
      } catch {
      }
      if (!why) return 0;
      console.error(`Showrunner: ${why}`);
      return 2;
    }
  }
  console.error("Use: start, rules, test, drop, review, verdict, status, ready, done");
  return 2;
}
try {
  process.exitCode = main();
} catch (e) {
  console.error(e instanceof Error ? e.message.split("\n")[0] : "Failed");
  process.exitCode = 1;
}
