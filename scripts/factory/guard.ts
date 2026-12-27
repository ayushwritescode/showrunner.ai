// Keeps a session from pushing or merging somewhere else by mistake. It is a rail and no lock: the alarm for every change
// of production that did not come from a request of the factory does not depend on it.
import { judges } from "../../contracts/roles.ts";
import { writes } from "../../contracts/kit.ts";
const parts = (s: string) => s.split(/&&|\|\||[;|\n&]/).map(x => x.trim()).filter(Boolean);
const words = (s: string) => (s.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(w => w.replace(/^(["'])(.*)\1$/, "$2"));

/** The one request that "to-staging" has checked: only the session itself may merge it, and only as it was then. */
export interface Cleared { repo: string; number: number; head: string }
const merges = (part: string, c?: Cleared | null) => !!c && new RegExp(`^gh api (?:-X|--method) PUT "?/?repos/${c.repo.replace(/[.]/g, "\\.")}/pulls/${c.number}/merge"? -f "?sha=${c.head}"? -f "?merge_method=squash"?(?: -f commit_title=(?:"[^"$\x60]*"|'[^']*'))?$`).test(part);

/** Why this request may not go to staging by the session's own hand. */
export function notToStaging(pr: any, files: any[], branch: string, repo: string): string[] {
  const guarded = files.flatMap(f => [f.filename, f.previous_filename]).filter(f => f && /^(\.github|\.claude|infra|\.ebextensions)\/|(^|\/)(CODEOWNERS|CLAUDE\.md|buildspec\.yml|Procfile)$/.test(f));
  const database = files.map(f => f.filename).filter(f => /\.sql$|^(db|database)([-_]scripts)?\/|(^|\/)migrations?\//i.test(f ?? ""));
  return [pr.base?.ref !== "staging" && "It does not go to staging", (pr.head?.ref !== `${branch}-staging` || pr.head?.repo?.full_name !== repo) && `Its branch is not ${branch}-staging`, (pr.state !== "open" || pr.merged) && "It is not open", pr.draft && "It is a draft",
    files.length !== pr.changed_files && "GitHub did not list every changed file", guarded.length && `Only a trusted maintainer may change ${guarded.slice(0, 5).join(", ")}`, database.length && `A person has to agree to a database change first: ${database.slice(0, 5).join(", ")}`].filter((x): x is string => !!x);
}

/** Why this command may not run, or null. */
export function forbidden(command: string, branch?: string, agent = "", cleared?: Cleared | null): string | null {
  const own = branch ? `Push only your own branch: git push origin HEAD:${branch}` : "Run factory.mjs begin first; then push only your own branch";
  for (const part of parts(command.replace(/\\\n/g, " "))) {
    if (!(judges(agent) || /^general/i.test(agent)) && /factory\.mjs["']?\s+judged\b/.test(part)) return "Who built a change does not judge it: a fresh reviewer runs judged";
    const w = words(part), g = w.findIndex(x => /(^|\/)git$/.test(x)), p = g < 0 ? -1 : w.indexOf("push", g + 1);
    if (p > 0 && !w.slice(g + 1, p).some(x => ["commit", "log", "grep", "stash", "show"].includes(x))) {
      if (judges(agent)) return "A reviewer judges and pushes nothing";
      if (agent && !writes(agent)) return "Only the session itself and its one writer push"; // a role that somebody added later is refused too
      const rest = w.slice(p + 1).filter(x => !/^\d?>/.test(x)), flags = rest.filter(x => x.startsWith("-")), refs = rest.filter(x => !x.startsWith("-")).slice(1);
      if (flags.some(f => /^(--all|--mirror|--tags|--delete|-d|--prune|--follow-tags)$/.test(f)) || !branch || !refs.length || refs.some(r => ![branch, `${branch}-staging`].includes((r.replace(/^\+/, "").split(":").at(-1) ?? "").replace(/^refs\/heads\//, "")))) return own;
    }
    if (!agent && merges(part, cleared)) continue;
    if (/(^|[\s/])gh(\s|$)|api\.github\.com/.test(part) && (/\bpr\s+(merge|review)\b|\/pulls\/\d+\/merge\b|\/merges\b|\/git\/refs|\/branches\/|\/dispatches\b|mergePullRequest|updateRef|enablePullRequestAutoMerge/.test(part) || (/\/pulls\/\d+\/reviews\b/.test(part) && /\s(-X|--method|-f|-F|--field|--raw-field|--input|-d|--data\S*)/.test(part)) || (/\/contents\//.test(part) && /(-X|--method)[\s=]*(PUT|DELETE)/i.test(part)))) return "A session merges only its own request into staging: run factory.mjs to-staging <number> first and use exactly the command it prints. Nothing else on GitHub is merged, approved, started or moved";
  }
  return null;
}
