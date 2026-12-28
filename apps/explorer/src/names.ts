// What roles and steps were called before, so that older tickets read like new ones. The stored history stays as it was reported.
import type { StoredEvent } from "../../../contracts/events.ts";
import { complete } from "./sense.ts";
import { project, type FactoryNode, type Run, type Workflow } from "../../../contracts/project.ts";

/** Several of the old roles are one role today; the duty says which part of it this agent did. */
const BEFORE: Record<string, [role: string, duty?: string]> = {
  "Code reviewer": ["Reviewer/Tester", "Code"], "Unit tester": ["Reviewer/Tester", "Unit tests"], "Integration tester": ["Reviewer/Tester", "Services together"], "Live tester": ["Reviewer/Tester", "Running app"],
  "Release reviewer": ["Reviewer/Tester", "Release"], "Staging tester": ["Reviewer/Tester", "Staging"], "Principal Quality Engineer": ["Reviewer/Tester"], Reviewer: ["Reviewer/Tester"],
  "Principal Software Engineer": ["Builder"], "Security Architect": ["Security"], Database: ["DBA"], Infrastructure: ["Infra/AWS"], "First responder": ["Planner", "Incident"], "Incident lead": ["Orchestrator", "Incident"], Lead: ["Orchestrator"] };
const old = (name: string) => (Object.hasOwn(BEFORE, name) ? BEFORE[name] : undefined);
/** Today's name. A name that the team has given to a role of its own stays. */
export const today = (name: string, own?: ReadonlySet<string>) => (own?.has(name) ? name : old(name)?.[0] ?? name);
export const duty = (n: Pick<FactoryNode, "role" | "logical">) => { const o = old(n.logical); return o && n.role !== n.logical && n.role === o[0] ? o[1] : undefined; };
/** The role in a sentence, with its duty where the role alone would not tell two agents apart. */
export const called = (n: Pick<FactoryNode, "role" | "logical">) => { const d = duty(n); return d ? `${n.role} (${d.toLowerCase()})` : n.role; };

const STEP: Record<string, string> = { "Review before staging": "Review before staging", "Review before production": "Review before production", "Test on staging": "Staging test", "Look into the incident": "Incident" };
/** Older steps say in their outcome what they were for, more exactly than their purpose does. */
export const stepOf = (r: Pick<Run, "outcome">) => { const said = r.outcome?.split(": ")[0] ?? ""; return Object.hasOwn(STEP, said) ? STEP[said] : undefined; };

/** What the events say, in today's names. */
export function told(events: readonly StoredEvent[], own?: ReadonlySet<string>): Workflow | null {
  const w = project(events); if (!w) return null;
  for (const n of w.nodes) n.role = today(n.role, own);
  for (const r of w.runs) r.outcome = r.outcome?.replace(/(?<=: returned by ).+$/, l => [...new Set(l.split(", ").map(x => today(x, own)))].join(", "));
  if (w.lastActivity) w.lastActivity = today(w.lastActivity, own);
  return complete(w);
}
