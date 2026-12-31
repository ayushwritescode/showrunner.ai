// The way of a finished change: what has to be true before it goes on, what its requests say, and what staging runs.
import { execFileSync } from "node:child_process";
import { block } from "../../contracts/notes.ts";
import { triesTheApp } from "../../contracts/roles.ts";
import { few, type Beside } from "./others.ts";
import { MOST_ROUNDS, type State } from "./progress.ts";

/** GitHub as the session's own sign-in sees it. A test puts its own GitHub on this machine in that place. */
export async function api(path: string): Promise<any> {
  const own = process.env.FACTORY_TEST_API; if (!own) return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 1e8 }));
  if (!own.startsWith("http://127.0.0.1:")) throw new Error("FACTORY_TEST_API is for tests on this machine only");
  const r = await fetch(`${own}/${path}`); if (!r.ok) throw new Error(`GitHub answered ${r.status}`); return r.json();
}
/** The change that all reviewers accepted, with its test report, kept outside the repository when it was handed in: later tests on the staging branch write over the report there. */
export interface Accepted { run: string; head: string; summary: any }
const judgedOn = (s: State, head: string) => { const all = Object.entries(s.reviews); return [!all.some(([role]) => triesTheApp(role)) && "No Reviewer/Tester has judged it", ...all.filter(([, x]) => x.verdict !== "accepted" || x.revision !== head).map(([role]) => `${role} has not accepted this revision`)].filter((x): x is string => !!x); };
/** What is still missing before this revision may be handed in. */
export const missing = (s: State, summary: any, head: string): string[] => [summary?.result !== "passed" && "The tests did not pass", (summary?.head !== head || summary?.run !== s.run) && "The test report belongs to another revision",
  s.used + s.corrections.length > MOST_ROUNDS && `More than ${MOST_ROUNDS} rounds of corrections: a person decides`, ...judgedOn(s, head)].filter((x): x is string => !!x);

/** The lines a change adds and takes away, without their place: staging and production differ around them. */
const lines = (from: string, to: string) => { const diff = execFileSync("git", ["diff", "-U0", "--no-color", "--no-ext-diff", "--full-index", from, to], { maxBuffer: 1e8 }); const id = execFileSync("git", ["patch-id", "--stable"], { input: diff, encoding: "utf8" }).split(" ")[0]; if (!id) throw new Error("No change to compare"); return id; }; // nothing on both sides is not the same change
/** A copy in the cloud is shallow and knows one branch. */
const FETCH = (base: string) => `Run: git fetch --unshallow origin (only if the copy is shallow), then git fetch origin +refs/heads/staging:refs/remotes/origin/staging +refs/heads/${base}:refs/remotes/origin/${base}`;
const forkOf = (a: string, b: string) => execFileSync("git", ["merge-base", a, b], { encoding: "utf8" }).trim();
/** Does this branch bring to staging what the reviewers accepted, and nothing else? A conflict that was settled needs its own verdict. */
export function notAccepted(s: State, a: Accepted | null, base: string, head: string): string[] {
  if (!a || a.run !== s.run) return ["It was not handed in yet: run factory.mjs request on your own branch first"];
  try { if (lines(forkOf(base, a.head), a.head) === lines(forkOf("refs/remotes/origin/staging", head), head)) return []; } catch { return [`Git cannot compare it with the accepted change. ${FETCH(s.base)}`]; }
  const open = judgedOn(s, head); return open.length ? [`It differs from the change that the reviewers accepted. Every reviewer that took part has to judge this branch as it is: ${open.join(", ")}`] : [];
}

/** What the staging test leaves open for the person who merges, or why there can be no production request yet. A point that failed, and a
 *  result that belongs to another revision, are never left to a request. */
export function unchecked(s: State, staging: any): { no?: string; open: number } {
  const all: any[] = staging?.criteria ?? [], bad = staging?.run !== s.run || !all.length || !!staging.reason || !["passed", "blocked"].includes(staging.result) || all.some(k => k.result !== "met" && k.result !== "blocked");
  return { open: all.filter(k => k.result === "blocked").length, ...(bad && { no: "A point failed on staging, or nobody judged this revision there: a person decides" }) };
}
/** An earlier session brought exactly this revision to staging. Its merge is tested again, not made again. */
export async function onStaging(s: State, a: Accepted | null, repo: string): Promise<{ sha?: string; no: string[] }> {
  if (!a || a.run !== s.run) return { no: ["It was not handed in yet: run factory.mjs request on your own branch first"] };
  if (!s.recoverFrom) return { no: ["No earlier attempt is known"] };
  const old = `${s.recoverFrom}-staging`, there = (await api(`repos/${repo}/commits/${encodeURIComponent(s.recoverFrom)}`)).sha;
  const done = ((await api(`repos/${repo}/pulls?state=closed&base=staging&per_page=50&head=${encodeURIComponent(`${repo.split("/")[0]}:${old}`)}`)) as any[]).filter(p => p.merged_at && p.head?.ref === old).sort((x, y) => Date.parse(y.merged_at) - Date.parse(x.merged_at))[0];
  const made = Date.parse(execFileSync("git", ["show", "-s", "--format=%cI", a.head], { encoding: "utf8" }).trim());
  const no = [!done && "The earlier attempt merged nothing into staging", there !== a.head && "Your branch is not the revision of the earlier attempt", done && !(made <= Date.parse(done.merged_at)) && "This revision is newer than what was merged"].filter((x): x is string => !!x);
  return no.length ? { no: [...no, "Go the usual way: bring to staging what it lacks"] } : { sha: done.merge_commit_sha, no };
}

const plain = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
/** What a person reads in a request: the points of the ticket and what showed them. The last line tells the dispatcher which run it is. */
export function words(s: State, summary: any, staging?: any, beside: Beside[] = []): string {
  const seen = new Map<string, any>((staging?.criteria ?? []).map((k: any) => [String(k.id), k])), at = (k: any) => seen.get(String(k.id)), open: any[] = staging ? summary.criteria.filter((k: any) => at(k)?.result !== "met") : [], shown = summary.criteria.filter((k: any) => !open.includes(k)), name = (k: any) => `- **${plain(k.text) || k.id}**`;
  return [`Ticket ${s.ticket}. ${staging ? `${shown.length} of ${summary.criteria.length} points were seen working on staging by the agents.` : "Tested by the agents on the running app:"}`, "",
    // What nobody saw there comes first: that is what a person decides on.
    ...(open.length ? ["**Not checked on staging.** Nothing failed, but these points could not be tried there. Before staging, their automated tests passed. Whoever merges decides whether that is enough:", "", ...open.map(k => `${name(k)}\n  Why not: ${plain(at(k)?.seen)}`), "", ...(shown.length ? ["**Seen on staging**", ""] : [])] : []),
    ...shown.map((k: any) => `${name(k)}${staging ? `\n  Seen on staging: ${plain(at(k)?.seen)}` : ""}`), "",
    `Automated tests: ${summary.tests.passed} passed, ${summary.tests.failed} failed.${summary.absent?.length ? ` This repository has no ${summary.absent.join(" and ")} tests yet.` : ""} Accepted${staging ? " before staging" : ""} by: ${Object.keys(s.reviews).join(", ")}. Rounds of corrections: ${s.used + s.corrections.length}.`,
    ...(staging?.deployment ? [`On staging since [this deployment](${staging.deployment}).`] : []), "",
    ...(beside.length ? ["**Other open tickets change the same files.** Merge one of them first; the other may then have to be adjusted:", "", ...beside.map(o => `- **${plain(o.ticket)}: ${plain(o.title)}** (${o.branch}): ${few(o.same, 10)}`), ""] : []), block("run", { run: s.run })].join("\n");
}

/** What staging runs now, read from the runs of its deployment workflow. */
export interface Running { ok: boolean; seen?: string; link?: string; stop?: string }
export async function running(repo: string, workflow: string, want: string): Promise<Running> {
  const all: any[] = (await api(`repos/${repo}/actions/workflows/${workflow}/runs?branch=staging&per_page=20`)).workflow_runs.sort((a: any, b: any) => b.run_number - a.run_number);
  const holds = async (sha: string) => sha === want || (await api(`repos/${repo}/compare/${want}...${sha}`)).behind_by === 0, done = all.find(r => r.conclusion === "success"), busy = all.some(r => r.status !== "completed");
  if (done && await holds(done.head_sha)) return { ok: !busy, seen: busy ? undefined : done.head_sha, link: done.html_url }; // while the next one is being put there, nobody can say what answers
  const own = all.find(r => r.head_sha === want);
  return { ok: false, seen: busy ? undefined : done?.head_sha, ...(!busy && own?.conclusion === "failure" && { stop: `The deployment of this revision failed: ${own.html_url}` }) };
}
/** Waits a limited time. A deployment that failed is not waited for. */
export async function waitFor(read: () => Promise<Running>, minutes: number, pause = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms)), now = Date.now): Promise<Running> {
  const until = now() + minutes * 60_000; let gap = 15_000, last: Running = { ok: false };
  for (;;) {
    try { last = await read(); } catch { /* not reachable now */ }
    if (last.ok || last.stop) return last;
    if (now() + gap > until) return { ...last, stop: "Staging did not show this revision in time" };
    await pause(gap); gap = Math.min(gap * 1.5, 120_000);
  }
}
