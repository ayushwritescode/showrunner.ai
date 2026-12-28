import { Long, Prose } from "./Parts.tsx";
import { useState, type ReactNode } from "react";
import { compare, type FactoryEdge, type FactoryNode, type Finding, type Message, type Workflow } from "../../../contracts/project.ts";
import { decisions, Proof, proofs, whole } from "./Decisions.tsx";
import { after, builds, isJudge, mended, own, points, reasons, roundOf, standOf, whyCheck, type Reason } from "./sense.ts";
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

/** What only somebody who knows the code needs. Only what was reported is listed. */
function Technical({ facts }: { facts: [name: string, value: ReactNode][] }) {
  const known = facts.filter(([, v]) => v); if (!known.length) return null;
  return <details className="fold technical"><summary>Technical details</summary><dl>{known.map(([k, v], i) => <Fact key={k + i} name={k}>{v}</Fact>)}</dl></details>;
}
const facts = (l: Finding[]): [string, ReactNode][] => l.map(f => [f.id, [f.severity, f.place].filter(Boolean).join(" · ") || "No place was given"]);
/** Findings with how far each has come, for a whole ticket. */
function Findings({ w, all, jump }: { w: Workflow; all: Finding[]; jump: Jump }) {
  return <>{all.map(f => <div key={f.key} className="card finding"><Long text={f.summary} max={240} />
    <p><b>{standOf(w, f)}</b></p><p>Found by <StepLink w={w} id={f.raisedBy} jump={jump} /></p>{f.resolution && <p>{f.resolution}</p>}</div>)}<Technical facts={facts(all)} /></>;
}
/** Points one below the other; numbered where the parts below speak of them again. */
const Points = ({ all, numbered, plain }: { all: Reason[]; numbered?: boolean; plain?: boolean }) => { const List = numbered && all.length > 1 ? "ol" : "ul"; return <List className={all.length > 1 && !plain ? "points" : "points one"}>{all.map((r, i) => <li key={i}>{r.lead && <b>{r.lead} </b>}<Long text={r.text} max={320} /></li>)}</List>; };
const words = (text?: string): Reason[] => points(text).map(text => ({ text }));

/** What was done about each point. The same words for several points are said once. */
const repairs = (all: Finding[]): Reason[] => { const by = new Map<string, number[]>(); all.forEach((f, i) => { if (f.resolution) by.set(f.resolution, [...(by.get(f.resolution) ?? []), i + 1]); });
  return [...by].map(([text, n]) => ({ text, lead: all.length < 2 ? undefined : n.length === all.length ? `All ${n.length}:` : `${n.join(", ")}.` })); };
/** Why work was returned and what came of it, in the order in which a person asks. */
function Returned({ w, n, jump }: { w: Workflow; n: FactoryNode; jump: Jump }) {
  const why = reasons(w, n), { edge, builder, again, others, over } = after(w, n), found = own(w, n), at = (x: FactoryNode) => place(w, runOf(x)).toLowerCase();
  const asked: Reason[] = edge?.messages.length ? edge.messages.map(m => ({ text: m.body })) : [...new Set([...found.map(f => f.criterion), ...n.seen.filter(s => s.result === "unmet").map(s => s.criterion)])].filter(c => c && !why.some(r => r.text === c)).map(c => ({ text: c!, lead: "This has to hold:" }));
  const fixed = repairs(found), done = [...fixed, ...(builder?.output && (!fixed.length || fixed.length < found.length) ? words(builder.output) : [])];
  const link = (x: FactoryNode) => <StepLink w={w} id={x.key} jump={jump} />;
  return <>
    <h3>Why it was returned</h3>{why.length ? <Points all={why} numbered /> : <p>No reason was reported.</p>}
    <h3>What was asked for</h3>{asked.length ? <Points all={asked} /> : <p>{why.length > 1 ? "To repair these points." : "To repair this."}</p>}
    <h3>What the builder did about it</h3>
    {done.length ? <Points all={done} plain={!!fixed[0]?.lead} /> : <p>{builder ? builder.status === "running" ? "The repair is going on now." : "It was repaired, but nobody reported how." : again ? "Nothing had to be changed." : over ? "Nothing. This run ended before a repair." : "The repair has not started yet."}</p>}
    {builder && <p className="by">{link(builder)}</p>}
    <h3>Was it checked again, and by whom?</h3>
    {again ? again.verdict === "accepted" || again.verdict === "passed" ? <p>Yes. {link(again)} accepted it.</p> : again.verdict === "returned" ? <><p>Yes. {link(again)} looked at it again and asked for more:</p><Points all={reasons(w, again)} /></> : again.status === "running" ? <p>{link(again)} is checking it now.</p> : <p>{link(again)} looked at it again, but gave no verdict on it.</p>
      : others.length ? <p>Not by {called(n)}. The repaired work was seen by {others.map((o, i) => <span key={o.key}>{i > 0 && ", "}{link(o)}{o.verdict && ` (${statusText(o).toLowerCase()})`}</span>)}.</p> : <p>{over ? "No. This run ended before that." : "Not yet."}</p>}
    <Technical facts={[...facts(found), ...(edge?.messages ?? []).map((m): [string, ReactNode] => ["Message", `${m.id} · ${time(m.at)}${m.relayedBy ? ` · passed on by ${m.relayedBy}` : ""}`]), ["Reviewed in", at(n)], ["Step", n.id], ["Model", n.model], ["Revision", n.revision]]} />
  </>;
}
/** What a builder was given, what came of it and who judged it. */
function Built({ w, n, jump }: { w: Workflow; n: FactoryNode; jump: Jump }) {
  const from = w.edges.filter(e => e.kind === "rejection" && !e.remark && e.to === n.key).map(e => w.nodes.find(x => x.key === e.from)).filter(x => !!x), done = mended(w, n), judged = w.nodes.filter(m => roundOf(m) === roundOf(n) && isJudge(m) && !m.placeholder);
  return <>
    {n.assumed && <p>No builder was announced for this step. The session built it itself or took over earlier work, and reported no times and no result.</p>}
    {from.length > 0 ? <><h3>What was asked for</h3>{from.map(x => <div key={x.key}><p className="by"><StepLink w={w} id={x.key} jump={jump} /></p><Points all={reasons(w, x)} /></div>)}</> : n.input && <><h3>What was asked for</h3><p className="text">{n.input}</p></>}
    {(done.length > 0 || n.output) && <><h3>What the builder did</h3><Points all={[...words(n.output), ...repairs(done).filter(r => !r.lead?.startsWith("All") || !n.output).map(({ text }) => ({ text }))]} /></>}
    {judged.length > 0 && <><h3>Who checked it</h3><ul className="points one">{judged.map(m => <li key={m.key}><StepLink w={w} id={m.key} jump={jump} />: {statusText(m).toLowerCase()}</li>)}</ul></>}
  </>;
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
        {whyCheck(w, n) && <><h3>Why this was checked again</h3><p>{whyCheck(w, n)!.text}</p></>}{n.verdict === "returned" ? <><Returned w={w} n={n} jump={jump} />{all.seen.length > 0 && <><h3>What was tried and what was seen</h3><Proof n={all} /></>}</> : builds(n) ? <Built w={w} n={n} jump={jump} /> : <>
          {n.verdict === "blocked" && <><h3>Why it could not be judged</h3><Points all={reasons(w, n)} /></>}
          {n.output && <>{decisions(w).includes(n) && <h3>What the decision says</h3>}<Points all={words(n.output)} /></>}
          {own(w, n).length > 0 && <><h3>What was found</h3><Findings w={w} all={own(w, n)} jump={jump} /></>}
          {decisions(w).includes(n) && <><h3>What was tried and what was seen</h3><Proof n={all} /></>}
        </>}
        {n.error !== undefined && <div className="card bad"><b>Failed</b><p>{n.error}</p>{n.assertion && <p>Check: {n.assertion}</p>}</div>}
        {n.checks.length > 0 && <ul className="checks">{n.checks.map(c => <li key={c.id} className={c.result}>{c.result === "passed" ? "✓" : c.result === "failed" ? "✕" : "–"} {c.id}: {c.result}</li>)}</ul>}
        {n.verdict !== "returned" && !n.assumed && <Technical facts={[["Source", trusted ? "Trusted system" : "Reported by the session itself"], ["Step", n.id], ["Attempt", attempt && `${attempt.ordinal}${attempt.owner ? `, ${attempt.owner}` : ""}`], ["Model", n.model], ["Branch", n.branch], ["Revision", n.revision && <Go url={n.diffUrl}>{n.revision}</Go>], ...facts(builds(n) ? mended(w, n) : own(w, n))]} />}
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
  const from = w.nodes.find(n => n.key === e.from), back = e.kind === "rejection" && !e.remark, found = e.findings.map(k => w.findings.find(f => f.key === k)).filter((f): f is Finding => !!f);
  const kind = e.remark ? "Accepted, with a remark" : { rejection: "Changes requested", message: "Messages", dependency: "The second step waited for the first." }[e.kind];
  return <>
    <h2><StepLink w={w} id={e.from} jump={jump} /> → <StepLink w={w} id={e.to} jump={jump} /></h2><p className={`state ${back ? "returned" : ""}`}>{kind}</p>
    {back && from ? <Returned w={w} n={from} jump={jump} /> : <>{e.messages.map(m => <MessageCard key={m.id} w={w} m={m} jump={jump} />)}{found.length > 0 && <Findings w={w} all={found} jump={jump} />}</>}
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
    {w.findings.length > 0 && <><h3>All findings</h3><Findings w={w} all={w.findings} jump={jump} /></>}
  </>;
}
