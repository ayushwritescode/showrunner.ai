import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { StoredEvent } from "../../../contracts/events.ts";
import type { FactoryEdge, FactoryNode } from "../../../contracts/project.ts";
import type { Link, Source, Summary } from "./source.ts";
import { follow } from "./feed.ts";
import { told } from "./names.ts";
import { cycle, part, picture, runOf, statusText, type Box, type Level, type Line, type Place } from "./view.ts";
import { Canvas, COLOR, ICON } from "./Canvas.tsx";
import { Inspector, type Jump } from "./Inspector.tsx";
import { Notice, useNow } from "./App.tsx";
import { noRuns, WhyRun } from "./Peek.tsx";
import { Avatar, isStale, Journey, Long, NOBODY, Pill, Project, Queue } from "./Parts.tsx";
import { proven, standing } from "./standing.ts";
import { Ask, Decisions, decisions } from "./Decisions.tsx";
import { Orders, type Steering } from "./Orders.tsx";
import { Story } from "./Story.tsx";
import { Brand, Icon } from "./icons.tsx";
const inView = (e: HTMLElement | null) => { const row = e?.parentElement; if (e && row) row.scrollLeft = e.offsetLeft - row.offsetLeft - (row.clientWidth - e.offsetWidth) / 2; }; // the chosen run, however many there are

const isFailure = (e: StoredEvent) => e.type === "node.failed" || e.type === "correction.requested" || ["failed", "blocked", "returned"].includes(e.data.verdict);
const LEVELS: Record<Level, string> = { run: "Roles", detail: "Tools" };
type Tab = "work" | "decisions" | "history";
interface Props { source: Source; names: Record<string, string>; own: ReadonlySet<string>; row?: Summary; steer: Steering; back: { name: string; go: () => void }; place: Place; go: (p: Partial<Place>, step?: boolean) => void; /** stands below where the ticket stands */ extra?: ReactNode }

export function Explorer({ source, names, own, row, steer, place, go, back, extra }: Props) {
  const [events, setEvents] = useState<StoredEvent[] | null>(null);
  const [link, setLink] = useState<Link>("offline");
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [chase, setChase] = useState(false);
  const [asList, setAsList] = useState(false);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("work");
  const now = useNow();
  useEffect(() => follow(source, place.org!, place.workflow!, e => { setEvents(e); setError(""); }, setLink, setError), [source, place.org, place.workflow]);

  const first = events?.[0]?.cursor ?? 0, end = events?.at(-1)?.cursor ?? 0;
  const at = place.at === undefined ? undefined : Math.min(Math.max(place.at, first), end);
  const seen = useMemo(() => (at === undefined ? events ?? [] : (events ?? []).filter(e => e.cursor <= at)), [events, at]);
  const w = useMemo(() => told(seen, own), [seen, own]);
  const setAt = useCallback((n?: number) => go({ at: n }, false), [go]);
  const still = (n?: number) => { setPlaying(false); setAt(n); };
  useEffect(() => {
    if (!playing || at === undefined) return;
    if (at >= end) { setPlaying(false); return; }
    const t = setTimeout(() => setAt(at + 1), 900 / speed);
    return () => clearTimeout(t);
  }, [playing, at, end, speed, setAt]);

  const run = useMemo(() => {
    const asked = w?.runs.find(r => r.id === place.run && (!place.attempt || r.attempt === place.attempt));
    return (asked ?? w?.runs.at(-1))?.key;
  }, [w, place.run, place.attempt]);
  const inside = run?.split("/")[0], { boxes, lines } = useMemo(() => (w ? picture(w, place.level, inside) : { boxes: [], lines: [] }), [w, place.level, inside]);
  const node = w?.nodes.find(n => `node:${n.key}` === place.pick), edge = w?.edges.find(e => `edge:${e.key}` === place.pick);
  const jump: Jump = useMemo(() => {
    const level = place.level;
    const to = (key: string, more: Partial<Place>) => { const [attempt, r] = key.split("/"); go({ attempt, run: r, pick: undefined, with: undefined, level, ...more }); };
    return {
      node: (n: FactoryNode) => to(runOf(n), { pick: `node:${n.key}`, level: n.parent ? "detail" : level }),
      edge: (e: FactoryEdge) => to(e.from.split("/").slice(0, 2).join("/"), { pick: `edge:${e.key}` }),
      run: (key: string) => to(key, {}),
    };
  }, [go, place.level]);
  const pickBox = useCallback((b: Box) => jump.node(b.node), [jump]);
  const pickLine = useCallback((l: Line) => { if (l.edge) go({ pick: `edge:${l.edge.key}` }); }, [go]);
  const clear = useCallback(() => { if (place.pick) go({ pick: undefined }); }, [go, place.pick]);

  if (error === "denied") return <Notice title="No access">{row ? "You can see the summary of this ticket, but not its details. Ask an administrator for access to this project." : "This workflow does not exist, or you have no access to it."}</Notice>;
  if (!events || !w) return <Notice title={row?.ticket ?? "Workflow"}>{error ? `Could not load: ${error}. Trying again.` : events ? "The details of this workflow are no longer kept, or nothing has been reported yet." : "Loading…"}</Notice>;

  const failure = events.find(isFailure), current = w.runs.find(r => r.key === run), stale = !!row && at === undefined && isStale(row, now);
  const matches = (s: string) => s.toLowerCase().includes(search.trim().toLowerCase());
  const title = (id: string) => boxes.find(b => b.id === id)?.title ?? id;
  const notes = [link === "offline" && `Offline, last news ${new Date(w.lastReceived!).toLocaleTimeString()}`, stale && "No news for over 5 minutes",
    w.incomplete.length > 0 && `Incomplete: ${w.incomplete.join("; ")}`, error].filter(Boolean);
  const cycles = w.attempts.filter(a => w.runs.some(r => r.attempt === a.id)), attempt = w.attempts.at(-1), sure = proven(w), at0 = standing({ quiet: at === undefined && row?.quiet, state: w.state, attempt: w.attempts.length, active: w.active, role: w.nodes.findLast(n => n.status === "running")?.role, activity: w.lastActivity }),
    s = at0.who === "hold" || at0.problem ? { ...at0, step: Math.max(at0.step ?? 0, ...sure) } : at0; // stopped: as far as the history shows it came
  const out = (url: string | undefined, brand: "clickup" | "github" | "claude", name: string) => url?.startsWith("https://") && <a className="button" href={url} target="_blank" rel="noreferrer"><Brand name={brand} />{name}</a>;
  const open = (n: FactoryNode) => { setTab("work"); jump.node(n); }, decided = decisions(w).length;
  return <main className={`explorer${place.pick ? " open" : ""}`}>
    <header className="top"><button className="quiet" onClick={back.go}><Icon name="back" />{back.name}</button><h1>{w.title || w.ticket}</h1>
      <p className="line">{(row?.kind ?? w.kind) && <Queue r={{ kind: row?.kind ?? w.kind }} />}{w.project && <Project id={w.project} names={names} />}<span className="id">{w.ticket}{w.cycle > 1 && `, cycle ${w.cycle}`}</span><span className="who"><Avatar name={w.owner} />{w.owner ?? NOBODY}</span>
        {out(w.ticketUrl, w.ticketUrl?.includes("github.com") ? "github" : "clickup", w.ticketUrl?.includes("github.com") ? "Request" : "Ticket")}{out(w.production?.url, "github", "Production request")}{out(attempt?.sessionUrl, "claude", "Session")}</p></header>
    <Journey s={s} sure={sure} />
    <section className={`stand ${s.stage}`} aria-label="Where it stands"><Pill s={s} /><div><b>{s.now}</b>{w.reason && <p><Long text={w.reason} /></p>}<Ask w={w} /></div>{s.next && <p className="next"><small>Next</small>{s.next}</p>}{row && <Orders r={row} steer={steer} now={now} />}</section>
    {extra}
    <div className="parts" role="group" aria-label="Parts of this ticket">{([["work", "Workflow"], ["decisions", `Decisions and evidence (${decided})`], ["history", "History"]] as [Tab, string][]).map(([k, n]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{n}</button>)}</div>
    {tab === "decisions" ? <Decisions w={w} open={open} /> : tab === "history" ? <Story w={w} events={seen} open={open} moment={n => { setTab("work"); still(n); }} /> : !w.runs.length ? <section className="card nothing"><Icon name="teams" /><div><h2>{noRuns(w.state)[0]}</h2><p>{noRuns(w.state)[1]}.</p></div></section> : <>
    {cycles.length > 1 && <nav className="runs" aria-label="Runs"><ol>{cycles.map(a => { const steps = w.runs.filter(r => r.attempt === a.id), last = steps.at(-1)!, again = steps.filter(r => r.purpose === "correction").length, on = a.id === inside; return <li key={a.id} ref={on ? inView : undefined}><button className={on ? "on" : ""} aria-current={on ? "true" : undefined} onClick={() => jump.run(last.key)}>
      <b>{cycle(a.id)}</b><small>{[last.status === "running" ? "▶ Running" : a.requested ? "✓ Production request opened" : a.ended && a.stopped ? "■ Stopped before it was finished" : last.status === "stopped" ? "■ No end reported" : last.returned ? "↩ Returned" : "Ended", again > 0 && `${again} ${again === 1 ? "correction" : "corrections"}`].filter(Boolean).join(" · ")}</small></button></li>; })}</ol></nav>}
    <div className="work">
    <section className="stage" aria-label="Diagram">
      <div className="tools">
        {(Object.keys(LEVELS) as Level[]).map(l => <button key={l} aria-pressed={place.level === l} className={place.level === l ? "on" : ""} onClick={() => go({ level: l })}>{LEVELS[l]}</button>)}
        <button aria-pressed={asList} className={asList ? "on" : ""} onClick={() => setAsList(!asList)}>List</button>
        <button aria-pressed={chase} className={chase ? "on" : ""} disabled={at !== undefined} onClick={() => setChase(!chase)}>Follow active</button>
        <span className="where">{current ? cycle(current.attempt) : "No run yet"} · {w.owner ?? "Not assigned"} · {w.state}</span>
      </div>
      {inside && <div className="whys"><WhyRun w={w} id={inside} alone /></div>}
      {notes.length > 0 && <p className="bar warn" role="status">{notes.join(" · ")}</p>}
      {asList ? <div className="aslist">
        <label>Search<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <h3>Steps</h3><ul>{boxes.filter(b => matches(`${b.title} ${b.sub}`)).map(b => <li key={b.id}><button className={place.pick === `node:${b.id}` ? "on" : ""} onClick={() => pickBox(b)}>
          <span style={{ color: COLOR[b.status] }}>{ICON[b.status]}</span> {b.title} <small>{[statusText(b.node), b.note, b.gist].filter(Boolean).join(" · ")}</small></button></li>)}</ul>
        <h3>Handoffs</h3><ul>{lines.filter(l => l.edge && matches(`${title(l.from)} ${title(l.to)} ${l.kind}`)).map(l => <li key={l.id}><button className={place.pick === `edge:${l.id}` ? "on" : ""} onClick={() => pickLine(l)}>
          {title(l.from)} → {title(l.to)} <small>{l.kind === "rejection" ? "returned" : l.kind} · {part(w, l.from.split("/").slice(0, 2).join("/"))}</small></button></li>)}</ul>
      </div>
        : !boxes.length ? <p className="empty flow">No agent had begun in this run.</p> : <Canvas boxes={boxes} lines={lines} picked={place.pick?.replace(/^(node|edge):/, "")} pickBox={pickBox} pickLine={pickLine} clear={clear} follow={chase && at === undefined} scene={`${place.level}/${inside}/${place.run ?? ""}`} near={b => runOf(b.node) === run} />}
      <div className="time" role="group" aria-label="Replay">
        <button aria-label="First event" onClick={() => still(first)}>⏮</button>
        <button aria-label="One event back" onClick={() => still(Math.max(first, (at ?? end) - 1))}>◀</button>
        <button aria-label={playing ? "Pause" : "Play"} onClick={() => { if (!playing && (at === undefined || at >= end)) setAt(first); setPlaying(!playing); }}>{playing ? "⏸" : "▶"}</button>
        <button aria-label="One event forward" disabled={at === undefined} onClick={() => still(Math.min(end, at! + 1))}>▶|</button>
        <input type="range" aria-label="Point in time" min={first} max={end} value={at ?? end} onChange={e => still(Number(e.target.value))} />
        <label>Speed<select value={speed} onChange={e => setSpeed(Number(e.target.value))}>{[1, 2, 5, 10].map(s => <option key={s} value={s}>{s}×</option>)}</select></label>
        {failure && <button onClick={() => { setPlaying(false); go({ at: failure.cursor, attempt: failure.attempt, run: failure.run, pick: failure.node && `node:${failure.attempt}/${failure.run}/${failure.node}`, level: "detail" }); }}>First failure</button>}
        <button className={at === undefined ? "on" : ""} onClick={() => still(undefined)}>{at === undefined ? "Latest" : "Back to latest"}</button>
        <small>{at === undefined ? `${end} events` : `Replay: event ${at} of ${end}`}</small>
      </div>
    </section>
    <aside className="inspector" aria-label="Inspector">
      {place.pick && <button className="close" onClick={() => go({ pick: undefined })}>Close</button>}
      {place.pick && !node && !edge && <p className="bad">The selected step does not exist at this point in time.</p>}
      <Inspector w={w} node={node} edge={edge} run={run} against={place.with} jump={jump} setAgainst={k => go({ with: k })} />
    </aside></div></>}
  </main>;
}
