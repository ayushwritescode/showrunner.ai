// Where a ticket stands, in one answer that every view shows: who it waits for, what is happening, and what comes next.
import type { Workflow } from "../../../contracts/project.ts";
import type { Kind, State } from "../../../contracts/events.ts";
import type { Summary } from "./source.ts";
import type { Sign } from "./icons.tsx";

export type Who = "person" | "agents" | "waiting" | "hold" | "done";
export const WHO: Record<Who, { name: string; icon: Sign; about: string }> = {
  person: { name: "Needs a person", icon: "person", about: "Nothing goes on here until somebody decides or merges" },
  agents: { name: "Agents at work", icon: "build", about: "A team is building, testing or reviewing" },
  waiting: { name: "In line", icon: "wait", about: "Waits for a team or for staging" },
  hold: { name: "On hold", icon: "hold", about: "Drafts, work that somebody stopped, and work that went quiet" },
  done: { name: "Finished", icon: "check", about: "Live, or cancelled" },
};
export const STEPS: { name: string; icon: Sign; skip?: boolean }[] = [
  { name: "Planned", icon: "ticket" }, { name: "Build", icon: "build" }, { name: "Review", icon: "review" }, { name: "To staging", icon: "deploy" },
  { name: "Staging check", icon: "staging" }, { name: "Production request", icon: "pr" }, { name: "Live", icon: "live" }];
/** One colour for each stage, everywhere the same (style.css). Colour says nothing else than the stage; red is only for what stopped. */
export type Stage = "problem" | "triage" | "s0" | "s1" | "s2" | "s3" | "s4" | "s5" | "s6" | "hold" | "off";
export const STAGES: { key: Stage; name: string; icon: Sign; skip?: boolean }[] = [
  { key: "problem", name: "Needs attention", icon: "incident" }, { key: "triage", name: "In triage", icon: "message" }, ...STEPS.map((s, i) => ({ key: `s${i}` as Stage, ...s })),
  { key: "hold", name: "On hold", icon: "hold" }, { key: "off", name: "Cancelled", icon: "off" }];
export const stageOf = (key: Stage) => STAGES.find(s => s.key === key)!;
/** The queues. A ticket is in exactly one. */
export const QUEUES: { key: Kind; name: string; one: string; icon: Sign }[] = [
  { key: "development", name: "Development", one: "Development", icon: "build" }, { key: "incident", name: "Incidents", one: "Incident", icon: "alarm" }, { key: "bug", name: "Bugs", one: "Bug", icon: "bug" },
  { key: "security", name: "Security", one: "Security", icon: "shield" }, { key: "tests", name: "Unit tests", one: "Unit tests", icon: "test" }, { key: "infrastructure", name: "Infrastructure", one: "Infrastructure", icon: "staging" }];
export const queueOf = (r: Pick<Summary, "kind">) => QUEUES.find(q => q.key === r.kind) ?? QUEUES[0]!;
export interface Standing { who: Who; stage: Stage; step?: number; now: string; next?: string; problem?: boolean }

type Known = Pick<Summary, "state" | "attempt" | "role" | "activity" | "active" | "quiet">;
const PLACE: Record<State | "In triage", Omit<Standing, "stage"> & { stage?: Stage }> = {
  "In triage": { who: "person", stage: "triage", now: "Nobody has looked at it yet", next: "Somebody gives it to a team" },
  Queued: { who: "waiting", step: 0, now: "Waits for a free team", next: "A team builds it" },
  Starting: { who: "agents", step: 1, now: "The team is starting", next: "Building" },
  Building: { who: "agents", step: 1, now: "Being built", next: "Review" },
  Testing: { who: "agents", step: 1, now: "Being tested", next: "Review" },
  Reviewing: { who: "agents", step: 2, now: "Being reviewed", next: "Merge into staging" },
  "Waiting for staging": { who: "waiting", step: 3, now: "Waits for staging", next: "Agents check it on staging" },
  "Staging test": { who: "agents", step: 4, now: "Being checked on staging", next: "Production request" },
  "Production PR": { who: "person", step: 5, now: "The production request is open", next: "A person reviews and merges it" },
  "Needs attention": { who: "person", stage: "problem", now: "The team stopped before it was finished", next: "A person decides", problem: true },
  "On hold": { who: "hold", stage: "hold", now: "On hold", next: "Somebody takes it up again" },
  Cancelled: { who: "done", stage: "off", now: "Cancelled" },
  Released: { who: "done", step: 6, now: "Live" },
};
/** On a developer's own computer there is no staging and no factory: those steps are left out, and the words say who acts. Called once, before anything is drawn. */
export function onThisComputer() {
  for (const n of [3, 4]) STEPS[n]!.skip = STAGES.find(s => s.key === `s${n}`)!.skip = true;
  for (const [n, name] of [[5, "Pull request"], [6, "Merged"]] as const) STEPS[n]!.name = STAGES.find(s => s.key === `s${n}`)!.name = name;
  Object.assign(PLACE.Queued, { now: "Waits for its turn", next: "An agent builds it" }); Object.assign(PLACE.Starting, { now: "The agent is starting" }); Object.assign(PLACE.Reviewing, { next: "The pull request" });
  Object.assign(PLACE["Production PR"], { now: "Checked, waits for you", next: "You look at it and merge it" }); Object.assign(PLACE["Needs attention"], { now: "The agent stopped and needs you", next: "You answer or decide" }); Object.assign(PLACE.Released, { now: "Merged" }); Object.assign(PLACE["On hold"], { next: "You start it again" });
}
/** A machine's own note, such as "reviewer-tester finished", tells a reader nothing. */
const said = (a?: string | null) => (a && !/^[a-z0-9-]+ (started|finished)$/.test(a) ? a : undefined);
export function standing(r: Known): Standing {
  if (r.quiet) return { who: "hold", stage: "hold", now: "Went quiet, and nobody said how it ended", next: "Somebody reads the ticket" };
  const activity = said(r.activity);
  const p = PLACE[r.state as State] ?? { who: "waiting" as const, step: 0, now: r.state }, s: Standing = { ...p, stage: p.stage ?? `s${p.step ?? 0}` as Stage };
  if (s.who === "agents" && r.active && (activity || r.role)) return { ...s, now: r.role && activity && activity !== r.role ? `${r.role}: ${activity}` : `${r.role ?? activity} is at work` };
  if (s.problem && !r.attempt) return { ...s, now: "Somebody has to decide" };
  return s.step === undefined && r.attempt > 0 ? { ...s, step: 1 } : s;
}
/** A session that the factory did not start has nobody who reports its end. After five silent hours it is no longer at work, and still not finished. */
export const quiet = (r: Summary, now: number): Summary =>
  r.active && !r.workflow.startsWith("wf-") && standing(r).who === "agents" && now - Date.parse(r.last_received) > 5 * 3_600_000 ? { ...r, active: false, quiet: true } : r;
/** Shown on staging: the trusted check says so, or the newest staging tester accepted it. */
export const onStaging = (w: Workflow) => !!w.stagingVerified || w.nodes.findLast(n => /^staging tester$/i.test(n.logical) && n.verdict)?.verdict === "accepted";
/** Which steps the history really shows. A later state alone does not prove the earlier ones. */
export const proven = (w: Workflow): ReadonlySet<number> => new Set([
  [0, true], [1, w.nodes.some(n => n.verdict === "passed" || n.verdict === "accepted")], [2, w.nodes.some(n => n.verdict === "accepted")], [3, !!w.deployed || onStaging(w)],
  [4, onStaging(w)], [5, !!w.production], [6, w.state === "Released"]].filter(x => x[1]).map(x => x[0] as number));
