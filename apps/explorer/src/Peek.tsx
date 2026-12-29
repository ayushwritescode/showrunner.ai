// The chosen ticket beside the list: all its runs below one another, each with one diagram from the start to the production request. Nothing has to be opened to see them.
import { useEffect, useMemo, useRef, useState } from "react";
import type { StoredEvent } from "../../../contracts/events.ts";
import type { Workflow } from "../../../contracts/project.ts";
import type { Source, Summary } from "./source.ts";
import { follow } from "./feed.ts";
import { told } from "./names.ts";
import { Inspector, type Jump } from "./Inspector.tsx";
import { Avatar, isStale, Long, NOBODY, Pill, Project } from "./Parts.tsx";
import { standing } from "./standing.ts";
import { Still } from "./Still.tsx";
import { cycle, picture } from "./view.ts";
import { runEnd, whyRun } from "./sense.ts";
import { Brand, Icon } from "./icons.tsx";

/** Why there are no runs: a team is still to come, or the work went past Showrunner. */
export const noRuns = (state: string): [string, string] => ["In triage", "Queued", "Starting"].includes(state) ? ["No agent has worked on this here yet", "Its runs appear here as soon as a team starts"]
  : ["No runs were recorded for this ticket", "Work done outside Showrunner does not show here"];
/** What was clicked, and below which diagram its details stand. */
interface Pick { node?: string; edge?: string; under: string }
interface Props { source: Source; row: Summary; names: Record<string, string>; own: ReadonlySet<string>; now: number; full: () => void; turn?: (d: 1 | -1) => (() => void) | undefined }
export function Peek({ source, row, names, own, now, full, turn }: Props) {
  const [events, setEvents] = useState<StoredEvent[] | null>(null), [error, setError] = useState(""), [pick, setPick] = useState<Pick>(), parts = useRef(new Map<string, HTMLElement>());
  useEffect(() => follow(source, row.org, row.workflow, e => { setEvents(e); setError(""); }, () => {}, setError), [source, row.org, row.workflow]);
  const w = useMemo(() => told(events ?? [], own), [events, own]), s = standing(row), show = (key: string) => parts.current.get(key)?.scrollIntoView({ block: "start" });
  const jump: Jump = { node: n => { setPick({ node: n.key, under: n.attempt }); show(n.attempt); }, edge: e => { const under = e.from.split("/")[0]!; setPick({ edge: e.key, under }); show(under); }, run: key => show(key.split("/")[0]!) };
  const say = (text: string) => <p className="empty">{text}</p>, before = turn?.(-1), after = turn?.(1), link = row.ticket_url;
  return <>
    <header><h2>{row.title || row.ticket}</h2>
      <p className="line"><Pill s={s} /><Project id={row.project} names={names} /><span className="who"><Avatar name={row.owner} />{row.owner ?? NOBODY}</span>{link?.startsWith("https://") && <a href={link} target="_blank" rel="noreferrer"><Brand name={link.includes("github.com") ? "github" : "clickup"} />{link.includes("github.com") ? "Request" : "Ticket"}</a>}</p>
      <p className="now"><b>{isStale(row, now) ? "No news for over 5 minutes" : s.now}</b>{row.reason && <> <Long text={row.reason} max={110} /></>}</p>
      <p className="line"><button className="main" onClick={full}>Open full page</button>{turn && <><button disabled={!before} onClick={before} aria-label="Previous ticket"><Icon name="back" />Previous</button><button disabled={!after} onClick={after} aria-label="Next ticket">Next</button></>}</p></header>
    {error === "denied" ? say("You can see the summary of this ticket, but not its details.") : !events ? say(error ? `Could not load: ${error}. Trying again.` : "Loading…") : !w?.runs.length ? say(noRuns(row.state).join(". ") + ".")
      : [...w.attempts].reverse().map(a => { const again = w.runs.filter(r => r.attempt === a.id && r.purpose === "correction").length; return <section key={a.id} className="cycle" aria-label={cycle(a.id)} ref={e => { if (e) parts.current.set(a.id, e); else parts.current.delete(a.id); }}>
        <h3>{cycle(a.id)}<small>{a.started && new Date(a.started).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}{again > 0 && ` · ${again} ${again === 1 ? "correction" : "corrections"}`}{!a.ended && a === w.attempts.at(-1) ? w.active && " · at work" : ` · ${runEnd(w, a)}`}</small></h3>
        <WhyRun w={w} id={a.id} />
        <Drawn w={w} id={a.id} pick={pick?.under === a.id ? pick : undefined} set={setPick} jump={jump} /></section>; })}
  </>;
}
/** What a reader asks first when there is a further run: why. In a view of one run alone, also why that one stopped. */
export function WhyRun({ w, id, alone }: { w: Workflow; id: string; alone?: boolean }) {
  const why = whyRun(w, id), a = w.attempts.find(a => a.id === id), over = alone && a !== w.attempts.at(-1) && !a?.requested ? a?.stopped : undefined;
  return <>{why && <p className="why"><b>Why {cycle(id).toLowerCase()}:</b> {why.lead}{why.reason && <> <Long text={why.reason} max={260} /></>}</p>}{over && <p className="why"><b>Why it stopped:</b> <Long text={over} max={260} /></p>}</>;
}
function Drawn({ w, id, pick, set, jump }: { w: Workflow; id: string; pick?: Pick; set: (p?: Pick) => void; jump: Jump }) {
  const { boxes, lines } = useMemo(() => picture(w, "run", id, true), [w, id]), node = w.nodes.find(n => n.key === pick?.node), edge = w.edges.find(e => e.key === pick?.edge);
  return <>{boxes.length ? <Still boxes={boxes} lines={lines} label={`Diagram: ${cycle(id)}`} picked={pick?.node ?? pick?.edge} pickBox={b => set(pick?.node === b.id ? undefined : { node: b.id, under: id })} pickLine={l => set(pick?.edge === l.edge!.key ? undefined : { edge: l.edge!.key, under: id })} /> : <p className="empty">No agent had begun in this run.</p>}
    {(node || edge) && <aside className="inspector" aria-label="Details"><button className="close" onClick={() => set()}>Close</button><Inspector w={w} node={node} edge={edge} jump={jump} setAgainst={() => {}} /></aside>}</>;
}
