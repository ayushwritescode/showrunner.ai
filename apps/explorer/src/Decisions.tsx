// Every decision on a ticket with what it stands on: what was tried, what was seen, the test numbers and the links.
import { useState } from "react";
import type { FactoryNode, Workflow } from "../../../contracts/project.ts";
import { Icon } from "./icons.tsx";
import { place, runOf } from "./view.ts";
import { called } from "./names.ts";
import { onStaging } from "./standing.ts";
import { Long, Prose } from "./Parts.tsx";

const SAID: Record<string, string> = { accepted: "accepted the work", returned: "asked for changes", passed: "said it works", failed: "saw it fail", blocked: "could not judge it" };
const MARK = { met: ["✓", "Met"], unmet: ["✕", "Not met"], open: ["?", "Could not be tried here"] } as const;
const Go = ({ url, children }: { url: string; children: string }) => <a href={url} target="_blank" rel="noreferrer">{children}</a>;
const safe = (url?: string) => (url?.startsWith("https://") ? url : undefined);
/** How many things a decision can point at. Its own words do not count. */
export const proofs = (n: FactoryNode) => n.seen.length + n.evidence.length + n.checks.length + (n.tests ? 1 : 0);
/** A step together with the tools it used: what a tool saw is the evidence of whoever used it. */
export const whole = (w: Workflow, n: FactoryNode): FactoryNode => w.nodes.filter(c => c !== n && c.parent === n.id && runOf(c) === runOf(n)).reduce((a, c) => ({ ...a, tests: a.tests ?? c.tests,
  seen: [...a.seen, ...c.seen], checks: [...a.checks, ...c.checks], evidence: [...a.evidence, ...c.evidence] }), n);
const isStaging = (n: FactoryNode) => n.role === "Staging check";
export const decisions = (w: Workflow) => w.nodes.filter(n => !n.parent && (n.verdict || isStaging(n))).sort((a, b) => a.first - b.first);

export function Proof({ n }: { n: FactoryNode }) {
  if (!proofs(n)) return <p className="noproof"><Icon name="incident" />No evidence was recorded for this decision. Only the agent's word stands behind it.</p>;
  return <div className="proof">
    {n.seen.length > 0 && <ul>{n.seen.map(s => <li key={s.criterion} className={s.result}><span className="mark" title={MARK[s.result][1]}>{MARK[s.result][0]}</span><div><b>{s.criterion}</b>
      <dl><dt>Tried</dt><dd>{s.tried}</dd><dt>Seen</dt><dd>{s.saw}</dd></dl></div></li>)}</ul>}
    {n.tests && <p>Automated tests: {n.tests.passed} of {n.tests.total} passed{n.tests.failed > 0 && `, ${n.tests.failed} failed`}{n.tests.skipped > 0 && `, ${n.tests.skipped} skipped`}</p>}
    {n.checks.length > 0 && <p>{n.checks.map(c => `${c.result === "passed" ? "✓" : c.result === "failed" ? "✕" : "–"} ${c.id}`).join(" · ")}</p>}
    {n.evidence.length > 0 && <p>{n.evidence.map((e, i) => <span key={e.id}>{i > 0 && " · "}{safe(e.url) ? <Go url={e.url!}>{e.name}</Go> : e.name}</span>)}</p>}
  </div>;
}

/** An agent's own words as points: its list, or else its sentences. */
export const points = (text = "") => { const list = text.split("\n").map(l => /^\s*[-*•]\s+(.+)$/.exec(l)?.[1]).filter((l): l is string => !!l); return list.length ? list : text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map(s => s.trim()).filter(Boolean); };
const listed = (text = "") => /^\s*[-*•]\s/m.test(text);
/** A decision in a few short points for a person. How it was checked stands behind them. */
function Short({ n, found }: { n: FactoryNode; found: string[] }) {
  const [every, setEvery] = useState(false), t = n.tests, say = (kind: string, mark: string, lead: string, text: string) => ({ kind, mark, lead, text });
  const all = [
    ...n.seen.filter(s => s.result === "unmet").map(s => say("unmet", "✕", "Does not work:", s.criterion)),
    ...found.map(x => say("unmet", "✕", "To repair:", x)),
    ...(listed(n.output) || !n.seen.length ? points(n.output).map(x => say("", "•", "", x)) : []),
    ...n.seen.filter(s => s.result === "met").map(s => say("met", "✓", "Works:", s.criterion)),
    ...n.seen.filter(s => s.result === "open").map(s => say("open", "?", "Could not be tried here:", s.criterion)),
    ...(t ? [say(t.failed ? "unmet" : "met", t.failed ? "✕" : "✓", "", `${t.passed} of ${t.total} automated tests passed${t.failed ? `, ${t.failed} failed` : ""}`)] : []),
    ...(proofs(n) ? [] : [say("open", "!", "", "No evidence was recorded. Only the agent's word stands behind this.")]),
  ], show = every ? all : all.slice(0, 6);
  return <><ul className="short">{show.map((x, i) => <li key={i} className={x.kind}><span className="mark" aria-hidden="true">{x.mark}</span><span>{x.lead && <b>{x.lead} </b>}<Long text={x.text} max={180} /></span></li>)}</ul>
    {all.length > show.length && <button className="inline" onClick={() => setEvery(true)}>{all.length - show.length} more</button>}</>;
}

/** What the person who merges has to know, in one sentence. */
export function Ask({ w }: { w: Workflow }) {
  if (!w.production || w.state === "Released") return null;
  const accepted = decisions(w).map(n => whole(w, n)).findLast(n => n.verdict === "accepted");
  return <p className="ask"><b>For the person who merges:</b> {accepted ? `${called(accepted)} accepted it${proofs(accepted) ? "" : ", without recorded evidence"}` : "no reviewer has accepted it"}; {onStaging(w) ? "it was seen working on staging" : "it has not been shown on staging yet"}.</p>;
}
export function Decisions({ w, open }: { w: Workflow; open: (n: FactoryNode) => void }) {
  const [every, setEvery] = useState(false), all = decisions(w).map(n => whole(w, n));
  if (!all.length) return <p className="empty">Nobody has decided anything on this ticket yet.</p>;
  const bare = all.filter(n => !proofs(n)).length;
  return <section className="card decisions" aria-label="Decisions"><header><h2>Decisions and their evidence</h2>{bare > 0 && <small className="lack">{bare} without evidence</small>}</header>
    {(every ? [...all] : all.slice(-6)).reverse().map(n => { const f = w.findings.filter(f => n.findings.includes(f.id) && f.raisedBy === n.key);
      return <article key={n.key} className="decision"><header><b>{called(n)}</b> {isStaging(n) ? "checked it on staging" : SAID[n.verdict!]}<small>{place(w, runOf(n))}{n.finished && ` · ${new Date(n.finished).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`} · {proofs(n) ? n.seen.length ? `${n.seen.length} ${n.seen.length === 1 ? "point" : "points"} tried` : "with evidence" : "no evidence"}</small></header>
        <Short n={n} found={f.map(f => f.summary)} />
        <details><summary>How it was checked</summary>{n.output && <p><Prose text={n.output} /></p>}{f.map(f => f.place && <p key={f.id}><b>Place:</b> {f.place}</p>)}<Proof n={n} />
        <button className="quiet" onClick={() => open(w.nodes.find(x => x.key === n.key)!)}>Show this step</button></details></article>; })}
    {!every && all.length > 6 && <button className="quiet" onClick={() => setEvery(true)}>Show all {all.length} decisions</button>}
  </section>;
}
