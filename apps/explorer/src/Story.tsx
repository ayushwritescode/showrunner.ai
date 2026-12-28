// Everything that happened on a ticket, in plain words and in order. The same events as the diagram.
import { Long } from "./Parts.tsx";
import { useMemo, useState } from "react";
import type { StoredEvent } from "../../../contracts/events.ts";
import type { FactoryNode, Workflow } from "../../../contracts/project.ts";
import { judges } from "../../../contracts/roles.ts";
import { cycle, part } from "./view.ts";
import { called } from "./names.ts";
import { Icon, type Sign } from "./icons.tsx";

type Kind = "step" | "decision" | "message" | "problem";
interface Moment { e: StoredEvent; icon: Sign; kind: Kind; text: string; body?: string; node?: FactoryNode; tone?: "good" | "bad" }
const KINDS: [Kind | "", string][] = [["", "Everything"], ["decision", "Decisions"], ["message", "Conversation"], ["problem", "Problems"]];
const DID: Record<string, string> = { accepted: "accepted the work", returned: "asked for changes", passed: "finished, all passed", failed: "did not pass", blocked: "is blocked" };

export function tell(w: Workflow, e: StoredEvent): Moment | null {
  const d = e.data, find = (id?: string) => w.nodes.find(n => n.key === `${e.attempt}/${e.run}/${id}`) ?? w.nodes.findLast(n => n.attempt === e.attempt && n.id === id);
  const node = find(e.node), who = node ? called(node) : e.node ?? "The team", other = find(e.to), to = other ? called(other) : e.to, step = () => part(w, `${e.attempt}/${e.run}`);
  const say = (icon: Sign, kind: Kind, text: string, body?: string, tone?: "good" | "bad"): Moment => ({ e, icon, kind, text, body, node, tone });
  switch (e.type) {
    case "workflow.queued": return say("ticket", "step", "The ticket came in");
    case "workflow.state": return say(d.state === "Needs attention" ? "incident" : "now", d.state === "Needs attention" ? "problem" : "decision", `Now: ${d.state}`, d.reason);
    case "owner.assigned": return say("person", "decision", `${d.name} is in charge`, d.reason);
    case "attempt.started": return say("teams", "step", `${cycle(e.attempt!)}: a team started${d.fde ? ` for ${d.fde}` : ""}`);
    case "environment.ready": return say("box", "step", `The ${d.profile} environment is ready`);
    case "run.started": return say("now", "step", `${step()} began`);
    case "run.finished": return say("check", "step", `${step()} ended`, d.outcome);
    case "node.started": return d.kind && d.kind !== "agent" ? null : say(judges(who) || /security|database/i.test(who) ? "review" : /test/i.test(who) ? "test" : "build", "step", `${who} started`, d.input);
    case "node.finished": return say(d.verdict === "returned" || d.verdict === "failed" ? "incident" : "check", d.verdict === "failed" || d.verdict === "blocked" ? "problem" : d.verdict ? "decision" : "step", `${who} ${DID[d.verdict] ?? "finished"}`,
      [d.output, d.tests && `${d.tests.passed} of ${d.tests.total} checks passed`].filter(Boolean).join("\n") || undefined, ["accepted", "passed"].includes(d.verdict) ? "good" : d.verdict ? "bad" : undefined);
    case "node.failed": return say("incident", "problem", `${who} failed`, [d.error, d.assertion].filter(Boolean).join("\n"), "bad");
    case "message.sent": return say("message", "message", `${who} wrote to ${to}`, d.body);
    case "finding.raised": return say("incident", "problem", `${who} found something`, d.summary, "bad");
    case "finding.resolved": return say("check", "decision", `${who} repaired a finding`, d.summary, "good");
    case "correction.requested": return say("back", "decision", `${who} sent the work back to ${to}`, w.findings.find(f => f.key === `${e.attempt}/${d.finding_id}`)?.summary, "bad");
    case "check.seen": return say(d.result === "unmet" ? "incident" : "check", d.result === "unmet" ? "problem" : "step", `${who} tried: ${d.criterion}`, `${d.tried}\n${d.saw}`, d.result === "met" ? "good" : d.result === "unmet" ? "bad" : undefined);
    case "evidence.linked": return say("ticket", "step", `${who} added evidence`, d.name);
    case "deployment.ready": return say("staging", "step", "Staging runs this version", d.revision, "good");
    case "staging.verified": return say("staging", "decision", "Checked on staging", undefined, "good");
    case "production_pr.opened": return say("pr", "decision", "The production request was opened", `Approval: ${d.approval}`);
    case "attempt.ended": return say("hold", "step", "The team stopped", d.reason);
    case "telemetry.gap": return say("incident", "problem", "Part of the history was lost", d.reason, "bad");
    default: return null;
  }
}
const FEW = 60;
export function Story({ w, events, open, moment }: { w: Workflow; events: StoredEvent[]; open: (n: FactoryNode) => void; moment: (cursor: number) => void }) {
  const [kind, setKind] = useState<Kind | "">(""), [more, setMore] = useState(FEW), [up, setUp] = useState(false);
  const all = useMemo(() => events.map(e => tell(w, e)).filter(m => m !== null), [w, events]);
  const seen = all.filter(m => !kind || m.kind === kind), list = up ? seen : [...seen].reverse();
  return <section className="card story" aria-label="Story"><header><h2>What happened</h2>
    <div className="picks" role="group" aria-label="Show">{KINDS.map(([k, n]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{n}<small>{k ? all.filter(m => m.kind === k).length : all.length}</small></button>)}</div>
    <button className="quiet" onClick={() => setUp(!up)}>{up ? "Oldest first" : "Newest first"}</button></header>
    {!list.length && <p className="empty">{kind === "message" ? "No messages between agents were reported." : "Nothing of this kind."}</p>}
    <ol>{list.slice(0, more).map(m => <li key={m.e.id} className={m.tone}><span className="knob"><Icon name={m.icon} /></span><div>
      <p>{m.node ? <button className="inline" onClick={() => open(m.node!)}>{m.text}</button> : <b>{m.text}</b>}</p>{m.body && <p><Long text={m.body} /></p>}
      <small><time dateTime={m.e.at}>{new Date(m.e.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</time><button className="quiet" onClick={() => moment(m.e.cursor)}>Show this moment</button></small></div></li>)}</ol>
    {list.length > more && <button className="quiet" onClick={() => setMore(more + 200)}>Show more ({list.length - more} left)</button>}
  </section>;
}
