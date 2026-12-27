import { Prose } from "./Parts.tsx";
import { useState, type ReactNode } from "react";
import { compare, type FactoryEdge, type FactoryNode, type Message, type Workflow } from "../../../contracts/project.ts";
import { decisions, Proof, proofs, whole } from "./Decisions.tsx";
import { called, duty } from "./names.ts";
import { cycle, part, place, runOf, runTime, span, statusText } from "./view.ts";

const TABS = ["Summary", "Input", "Output", "Messages", "Tools", "Evidence", "Metrics"] as const;
type Tab = (typeof TABS)[number];
export interface Jump { node: (n: FactoryNode) => void; edge: (e: FactoryEdge) => void; run: (key: string) => void }

const Unknown = ({ why = "not reported" }: { why?: string }) => <span className="unknown">Unknown, {why}</span>;
const Fact = ({ name, children }: { name: string; children?: ReactNode }) => <><dt>{name}</dt><dd>{children || <Unknown />}</dd></>;
const Go = ({ url, children }: { url?: string; children: ReactNode }) => (url?.startsWith("https://") ? <a href={url} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>);
const time = (s?: string) => (s ? new Date(s).toLocaleString() : undefined);
const label = (w: Workflow, key: string) => {
  const n = w.nodes.find(n => n.key === key);
  return n ? `${n.role} (${[duty(n), place(w, runOf(n))].filter(Boolean).join(", ").toLowerCase()})` : key;
};
function StepLink({ w, id, jump }: { w: Workflow; id: string; jump: Jump }) {
  const n = w.nodes.find(n => n.key === id);
  return n ? <button className="inline" onClick={() => jump.node(n)}>{label(w, id)}</button> : <>{id}</>;
}

interface Props { w: Workflow; node?: FactoryNode; edge?: FactoryEdge; run?: string; against?: string; jump: Jump; setAgainst: (key?: string) => void }
export function Inspector({ w, node, edge, run, against, jump, setAgainst }: Props) {
  if (node) return <Step key={node.key} w={w} n={node} jump={jump} />;
  if (edge) return <Handoff w={w} e={edge} jump={jump} />;
  return <RunInfo w={w} run={run} against={against} jump={jump} setAgainst={setAgainst} />;
}

function Findings({ w, ids, jump }: { w: Workflow; ids: string[]; jump: Jump }) {
  return <>{ids.map(id => {
    const f = w.findings.find(f => f.id === id);
    if (!f) return <p key={id} className="card">{id}: <Unknown why="its details have not been received" /></p>;
    return <div key={id} className="card finding">
      <Prose text={f.summary} /><small>{f.id}{f.severity && ` · ${f.severity}`}{f.place && ` · ${f.place}`}</small>
      <p>State: <b>{f.state}</b></p>
      <p>Raised by <StepLink w={w} id={f.raisedBy} jump={jump} /></p>
      {f.resolvedBy && <p>Repaired by <StepLink w={w} id={f.resolvedBy} jump={jump} />: {f.resolution}</p>}
      {f.confirmedBy && <p>Accepted by <StepLink w={w} id={f.confirmedBy} jump={jump} /></p>}
    </div>;
  })}</>;
}

function MessageCard({ w, m, jump }: { w: Workflow; m: Message; jump: Jump }) {
  const asked = m.replyTo ? w.edges.find(e => e.messages.some(x => x.id === m.replyTo)) : undefined;
  return <div className="card message">
    <small><StepLink w={w} id={m.from} jump={jump} /> → <StepLink w={w} id={m.to} jump={jump} /></small>
    <p><Prose text={m.body} /></p>
    <small>{time(m.at)} · {m.id} · {m.acknowledged ? "Receipt confirmed" : "Receipt not confirmed"}{m.relayedBy && ` · passed on by ${m.relayedBy}`} · reported by the session</small>
    {m.replyTo && <small>Answer to {asked ? <button className="inline" onClick={() => jump.edge(asked)}>{m.replyTo}</button> : m.replyTo}</small>}
  </div>;
}

function Step({ w, n, jump }: { w: Workflow; n: FactoryNode; jump: Jump }) {
  const [tab, setTab] = useState<Tab>("Summary");
  const messages = w.edges.flatMap(e => e.messages).filter(m => m.from === n.key || m.to === n.key).sort((a, b) => a.cursor - b.cursor);
  const inside = w.nodes.filter(c => c.parent === n.id && runOf(c) === runOf(n) && c !== n);
  const attempt = w.attempts.find(a => a.id === n.attempt);
  const trusted = n.reportedBy.length > 0 && !n.reportedBy.includes("claude");
  const all = whole(w, n), amount: Partial<Record<Tab, number>> = { Messages: messages.length, Tools: inside.length, Evidence: proofs(all) };
  const move = (d: number) => { const t = TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]!; setTab(t); document.getElementById(`tab-${t}`)?.focus(); };
  return <>
    <h2>{called(n)}</h2><p className={`state ${n.status}`}>{statusText(n)}</p>
    {n.placeholder && <p className="bad">This step was mentioned but never announced. Its details are missing.</p>}
    <div role="tablist" aria-label="Details" className="tabs" onKeyDown={e => { if (e.key === "ArrowRight") move(1); if (e.key === "ArrowLeft") move(-1); }}>
      {TABS.map(t => <button key={t} id={`tab-${t}`} role="tab" aria-selected={t === tab} aria-controls="tab-panel" tabIndex={t === tab ? 0 : -1} onClick={() => setTab(t)}>{t}{amount[t] ? ` ${amount[t]}` : ""}</button>)}
    </div>
    <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {tab === "Summary" && <>
        <dl>
          <Fact name="Source">{trusted ? "Trusted system" : "Reported by the session itself"}</Fact>
          <Fact name="Step">{n.id}</Fact><Fact name="Attempt">{attempt && `${attempt.ordinal}${attempt.owner ? `, ${attempt.owner}` : ""}`}</Fact>
          <Fact name="Model">{n.model}</Fact><Fact name="Branch">{n.branch}</Fact><Fact name="Revision">{n.revision && <Go url={n.diffUrl}>{n.revision}</Go>}</Fact>
        </dl>
        {n.error !== undefined && <div className="card bad"><b>Failed</b><p>{n.error}</p>{n.assertion && <p>Check: {n.assertion}</p>}</div>}
        {n.checks.length > 0 && <ul className="checks">{n.checks.map(c => <li key={c.id} className={c.result}>{c.result === "passed" ? "✓" : c.result === "failed" ? "✕" : "–"} {c.id}: {c.result}</li>)}</ul>}
        {n.findings.length > 0 && <><h3>Findings</h3><Findings w={w} ids={n.findings} jump={jump} /></>}
        {decisions(w).includes(n) && <><h3>Evidence</h3><Proof n={all} /></>}
      </>}
      {tab === "Input" && <p className="text">{n.input ?? <Unknown />}</p>}
      {tab === "Output" && <p className="text">{n.output ? <Prose text={n.output} /> : <Unknown why={n.status === "running" ? "the step is still running" : undefined} />}</p>}
      {tab === "Messages" && (messages.length ? messages.map(m => <MessageCard key={m.id} w={w} m={m} jump={jump} />) : <p>No messages were reported.</p>)}
      {tab === "Tools" && (inside.length ? inside.map(c => <button key={c.key} className="card" onClick={() => jump.node(c)}><b>{called(c)}</b><small>{statusText(c)} · {span(c.durationMs)}</small></button>) : <p>No tools or inner steps were reported.</p>)}
      {tab === "Evidence" && (proofs(all) || decisions(w).includes(n) ? <><Proof n={all} />{n.evidence.map(e => <small key={e.id}>{e.name}: revision {e.revision ?? "unknown"}{e.expires && `, kept until ${e.expires}`}</small>)}</> : <p>No evidence was linked.</p>)}
      {tab === "Metrics" && <dl>
        <Fact name="Started">{time(n.started)}</Fact><Fact name="Finished">{time(n.finished)}</Fact><Fact name="Duration">{n.durationMs !== undefined && span(n.durationMs)}</Fact>
        <Fact name="Checks">{n.tests && `${n.tests.passed} passed, ${n.tests.failed} failed, ${n.tests.skipped} skipped, ${n.tests.total} in all`}</Fact>
        <Fact name="Tokens"><Unknown why="not reported by the session" /></Fact><Fact name="Cost"><Unknown why="the work runs on the engineer's plan" /></Fact>
      </dl>}
    </div>
  </>;
}

function Handoff({ w, e, jump }: { w: Workflow; e: FactoryEdge; jump: Jump }) {
  const next = e.nextRun ? w.runs.find(r => r.key === `${e.from.split("/")[0]}/${e.nextRun}`) : undefined;
  const kind = { rejection: "Changes requested", message: "Messages", dependency: "Dependency only: the second step waited for the first. No message was reported." }[e.kind];
  return <>
    <h2>{label(w, e.from)} → {label(w, e.to)}</h2><p className={`state ${e.kind === "rejection" ? "returned" : ""}`}>{kind}</p>
    <p>Sender: <StepLink w={w} id={e.from} jump={jump} /><br />Recipient: <StepLink w={w} id={e.to} jump={jump} /></p>
    {e.messages.map(m => <MessageCard key={m.id} w={w} m={m} jump={jump} />)}
    {e.kind === "rejection" && !e.messages.length && <p>The work was returned without a reported message.</p>}
    {e.findings.length > 0 && <><h3>Findings</h3><Findings w={w} ids={e.findings} jump={jump} /></>}
    {e.nextRun && (next ? <button className="main" onClick={() => jump.run(next.key)}>Go to {place(w, next.key).toLowerCase()}</button> : <p>The correction has not started.</p>)}
  </>;
}

function RunInfo({ w, run, against, jump, setAgainst }: Pick<Props, "w" | "run" | "against" | "jump" | "setAgainst">) {
  const r = w.runs.find(r => r.key === run), a = w.attempts.find(a => a.id === r?.attempt) ?? w.attempts.at(-1);
  const other = w.runs.find(x => x.key === against), diff = r && other ? compare(w, other.key, r.key) : [];
  const took = r && runTime(r), named = (what: string) => { const n = w.nodes.find(n => n.logical === what); return n ? called(n) : what; };
  return <>
    <h2>{r ? part(w, r.key) : w.ticket}</h2><p className={`state ${w.state === "Needs attention" ? "failed" : ""}`}>{w.state}{w.reason && `: ${w.reason}`}</p>
    <dl>
      <Fact name="Owner now">{w.owner}</Fact>
      {r && <><Fact name="Outcome">{r.outcome ?? (r.status === "running" ? "Still running" : r.status === "stopped" && "No end was reported")}</Fact><Fact name="Time">{took !== undefined && span(took)}</Fact></>}
      {a && <><Fact name="Run">{cycle(a.id).slice(4)}{a.owner && `, ${a.owner}`}</Fact><Fact name="Machine">{a.vm}</Fact><Fact name="Environment">{a.profile}</Fact>
        <Fact name="Session">{a.sessionUrl && <Go url={a.sessionUrl}>Open (only for people with access)</Go>}</Fact></>}
      <Fact name="Corrections">{String(w.corrections)}</Fact><Fact name="Deployed to staging">{w.deployed}</Fact>
      <Fact name="Staging check">{w.stagingVerified?.revision}</Fact>
      <Fact name="Production request">{w.production && <Go url={w.production.url}>Approval {w.production.approval}</Go>}</Fact>
    </dl>
    {r && w.runs.length > 1 && <label>Compare with<select value={against ?? ""} onChange={e => setAgainst(e.target.value || undefined)}><option value="">Nothing</option>{w.runs.filter(x => x.key !== r.key).map(x => <option key={x.key} value={x.key}>{place(w, x.key)}</option>)}</select></label>}
    {r && other && (diff.length ? <table><caption>From {place(w, other.key).toLowerCase()} to {place(w, r.key).toLowerCase()}</caption><thead><tr><th>What</th><th>{place(w, other.key)}</th><th>{place(w, r.key)}</th></tr></thead>
      <tbody>{diff.map(d => <tr key={d.what + d.name}><th>{d.what}: {named(d.name)}</th><td>{d.before}</td><td><b>{d.after}</b></td></tr>)}</tbody></table> : <p>No reported difference.</p>)}
    {w.findings.length > 0 && <><h3>All findings</h3><Findings w={w} ids={w.findings.map(f => f.id)} jump={jump} /></>}
  </>;
}
