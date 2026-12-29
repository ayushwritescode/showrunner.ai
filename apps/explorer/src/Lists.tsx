// The three ways to look at all tickets: the list of workflows, the board by stage, and who works on what.
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { TRIAGE, type Member, type Seat, type Summary, type Text } from "./source.ts";
import { Agents, Avatar, clock, isStale, Journey, Marks, NOBODY, Project, Queue, Row, type Day, type ListProps } from "./Parts.tsx";
import type { Sort } from "./view.ts";
import { queueOf, QUEUES, STAGES, standing, WHO, type Stage, type Who } from "./standing.ts";
import { Icon } from "./icons.tsx";
import { Options, type Steering } from "./Orders.tsx";

export interface Filter { text: string; project: string; owner: string; stage: Stage | ""; since: string; problems: boolean }
export const NONE: Filter = { text: "", project: "", owner: "", stage: "", since: "", problems: false };
export const passes = (r: Summary, f: Filter, now: number) => {
  const words = f.text.trim().toLowerCase().split(/\s+/), all = `${r.ticket} ${r.title} ${r.project} ${r.owner ?? ""}`.toLowerCase();
  return words.every(t => all.includes(t)) && (!f.project || r.project === f.project) && (!f.owner || (r.owner ?? NOBODY) === f.owner) && (!f.stage || standing(r).stage === f.stage)
    && (!f.since || Date.parse(r.last_received) >= Date.parse(f.since)) && (!f.problems || r.failures || r.incomplete || r.quiet || !!standing(r).problem || isStale(r, now));
};
export function Filters({ rows, names, f, set, stages, children }: { rows: Summary[]; names: Record<string, string>; f: Filter; set: (f: Filter) => void; stages: boolean; children?: ReactNode }) {
  const values = (k: "project" | "owner") => [...new Set(rows.map(r => r[k] ?? NOBODY))].sort();
  const pick = (k: "project" | "owner", label: string) => <label>{label}<select value={f[k]} onChange={e => set({ ...f, [k]: e.target.value })}>
    <option value="">All</option>{values(k).map(v => <option key={v} value={v}>{k === "project" ? names[v] ?? v : v}</option>)}</select></label>;
  const more = Number(!!f.since) + Number(f.problems), any = more || f.text || f.project || f.owner || f.stage;
  return <form className="filters" onSubmit={e => e.preventDefault()}>
    <label className="find">Ticket<input type="search" value={f.text} onChange={e => set({ ...f, text: e.target.value })} placeholder="Title, number or name" /></label>
    {stages && <label>Stage<select value={f.stage} onChange={e => set({ ...f, stage: e.target.value as Stage | "" })}><option value="">All</option>{STAGES.map(s => { const n = rows.filter(r => standing(r).stage === s.key).length; return (n > 0 || s.key === f.stage) && <option key={s.key} value={s.key}>{s.name} ({n})</option>; })}</select></label>}
    {pick("project", "Project")}{pick("owner", "Engineer")}
    <details className="more"><summary>More{more > 0 && ` (${more})`}</summary><div>
      <label>News since<input type="date" value={f.since} onChange={e => set({ ...f, since: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={f.problems} onChange={e => set({ ...f, problems: e.target.checked })} />Only with problems</label></div></details>
    {any ? <button type="button" className="quiet" onClick={() => set(NONE)}>Clear</button> : null}
    {children}
  </form>;
}
const OPEN = (r: Summary) => standing(r).who !== "done";
/** The queues, each with what is still open in it. */
export function Queues({ rows, queue, set }: { rows: Summary[]; queue?: string; set: (q?: string) => void }) {
  // A store from before the queues says nothing about them.
  if (!rows.some(r => r.kind)) return null;
  const n = (k?: string) => rows.filter(r => OPEN(r) && (!k || queueOf(r).key === k)).length;
  return <div className="queues" role="group" aria-label="Queue"><button aria-pressed={!queue} onClick={() => set()}>Everything<b>{n()}</b></button>
    {QUEUES.map(q => <button key={q.key} className={q.key} aria-pressed={queue === q.key} onClick={() => set(q.key)}><Icon name={q.icon} />{q.name}<b>{n(q.key)}</b></button>)}</div>;
}
const newest = (a: Summary, b: Summary) => Number(b.active) - Number(a.active) || Date.parse(b.last_received) - Date.parse(a.last_received) || a.project.localeCompare(b.project);
/** What the workflows can be sorted by. The first direction is the one that somebody expects first. */
const SORTS: Record<Sort, { name: string; day?: Day; ways: [string, string] }> = {
  news: { name: "Last news", day: "last_received", ways: ["Newest first", "Oldest first"] }, added: { name: "Added", day: "added_at", ways: ["Newest first", "Oldest first"] },
  started: { name: "Started", day: "started_at", ways: ["Newest first", "Oldest first"] }, finished: { name: "Completed", day: "finished_at", ways: ["Newest first", "Oldest first"] }, title: { name: "Title", ways: ["A to Z", "Z to A"] } };
export interface Order { sort: Sort; turned: boolean }
const usual = (o: Order) => o.sort === "news" && !o.turned;
/** What has no such date yet comes last, whichever way round. */
const sorted = ({ sort, turned }: Order) => (a: Summary, b: Summary) => {
  const { day } = SORTS[sort], way = turned ? -1 : 1; if (!day) return way * a.title.localeCompare(b.title, undefined, { numeric: true }) || newest(a, b);
  const x = a[day], y = b[day]; return Number(!x) - Number(!y) || (x && y ? way * (Date.parse(y) - Date.parse(x)) : 0) || newest(a, b);
};
export function Sorting({ rows, o, set }: { rows: Summary[]; o: Order; set: (o: Order) => void }) {
  // A store from before these dates cannot sort by them.
  const dated = rows.some(r => r.added_at && r.cursor);
  return <div className="sorting"><label>Sort by<select value={o.sort} onChange={e => set({ sort: e.target.value as Sort, turned: false })}>{(Object.keys(SORTS) as Sort[]).filter(k => k === "news" || k === "title" || dated || k === o.sort).map(k => <option key={k} value={k}>{SORTS[k].name}</option>)}</select></label>
    <button type="button" aria-label={`Direction: ${SORTS[o.sort].ways[Number(o.turned)]}`} title="Turn round" onClick={() => set({ ...o, turned: !o.turned })}>{SORTS[o.sort].ways[Number(o.turned)]}</button></div>;
}
const FEW = 8;
const keyOf = (r: Summary) => `${r.org}/${r.workflow}`;
/** Room for the list and the chosen ticket side by side. */
const WIDE = matchMedia("(min-width:901px)"), useWide = () => useSyncExternalStore(f => { WIDE.addEventListener("change", f); return () => WIDE.removeEventListener("change", f); }, () => WIDE.matches);
function Some({ rows, chosen, under, ...p }: ListProps & { chosen?: string; under?: ReactNode }) {
  const [all, setAll] = useState(false);
  return <><ul className="rows">{(all ? rows : rows.slice(0, FEW)).map(r => <Fragment key={keyOf(r)}><Row r={r} on={chosen === keyOf(r)} {...p} />{under && chosen === keyOf(r) && <li className="peek">{under}</li>}</Fragment>)}</ul>
    {rows.length > FEW && <button className="quiet" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}</>;
}

const ORDER: Who[] = ["agents", "person", "waiting", "hold", "done"];
interface Beside { look?: string; setLook: (key?: string) => void; peek: (r: Summary, turn?: (d: 1 | -1) => (() => void) | undefined) => ReactNode }
export function Workflows({ rows, sort, turned, look, setLook, peek, open, ...p }: ListProps & Order & Beside) {
  const by = useMemo(() => { const o = { sort, turned }, own = usual(o), g = Object.fromEntries(ORDER.map(w => [w, [] as Summary[]])) as Record<Who, Summary[]>; for (const r of [...rows].sort(own ? newest : sorted(o))) g[standing(r).who].push(r);
    if (own) g.person.sort((a, b) => Number(!!standing(b).problem) - Number(!!standing(a).problem)); return g; }, [rows, sort, turned]);
  // Only what is finished has a date of completion, so then it comes first and is open.
  const ends = sort === "finished", order: Who[] = ends ? ["done", ...ORDER.filter(w => w !== "done")] : ORDER, day = SORTS[sort].day ?? "last_received";
  // Beside the list stands the ticket that somebody chose, or else the first one with a run. It stays while news arrive and the list sorts itself anew.
  const wide = useWide(), all = order.flatMap(w => by[w]).filter(r => !r.workflow.startsWith(TRIAGE)), [first, setFirst] = useState<string>(), find = (k?: string) => (k ? all.find(r => keyOf(r) === k) : undefined);
  const row = find(look) ?? (wide ? find(first) ?? all.find(r => r.attempt > 0) : undefined), chosen = row && keyOf(row), at = row ? all.indexOf(row) : -1;
  useEffect(() => { if (wide && chosen) setFirst(chosen); }, [wide, chosen]);
  const pick = (r: Summary) => (r.workflow.startsWith(TRIAGE) ? open(r) : setLook(!wide && chosen === keyOf(r) ? undefined : keyOf(r)));
  const turn = (d: 1 | -1) => { const r = all[at + d]; return r && (() => setLook(keyOf(r))); };
  return <div className={wide ? "split" : undefined}><div><div className="heads" aria-hidden><span>Ticket</span><span>Stage</span><span>Now</span><span>Project</span><span>Engineer</span><span>{SORTS[sort].day ? SORTS[sort].name : "Last news"}</span></div>
    {order.filter(w => by[w].length || w === "person" || w === "agents").map(w => <details key={`${w}${ends}`} id={w} className={`group ${w}`} open={w === "done" ? ends : w !== "hold"}>
      <summary title={WHO[w].about}><h2><Icon name={WHO[w].icon} />{WHO[w].name}</h2><span className="count">{by[w].length}</span></summary>
      {by[w].length ? <Some rows={by[w]} day={day} chosen={chosen} under={!wide && row ? peek(row) : undefined} open={pick} {...p} /> : <p className="empty">{w === "person" ? "Nothing waits for a person." : "No agent is working at the moment."}</p>}
    </details>)}</div>
    {wide && <aside key={chosen} className="peek" aria-label="Chosen ticket" tabIndex={0}>{row ? peek(row, turn) : <p className="empty">None of these tickets has a run yet. Click one to see more about it.</p>}</aside>}</div>;
}

const SHUT: Stage[] = ["hold", "off"];
type By = "" | "project" | "owner" | "kind";
type Steered = ListProps & { steer: (org: string) => Steering };
function Lane({ rows, names, now, open, steer }: Steered) {
  const [flipped, flip] = useState<ReadonlySet<string>>(new Set());
  return <div className="board">{STAGES.filter(c => !c.skip).map(c => {
    const own = rows.filter(r => standing(r).stage === c.key).sort(newest), wide = own.length > 0 && SHUT.includes(c.key) === flipped.has(c.key);
    if (!own.length && !c.key.startsWith("s")) return null;
    return <section key={c.key} className={`column ${c.key}${wide ? "" : " thin"}`} aria-label={`${c.name}, ${own.length}`}>
      <h3><button disabled={!own.length} aria-expanded={wide} onClick={() => flip(s => { const n = new Set(s); if (!n.delete(c.key)) n.add(c.key); return n; })}><span><Icon name={c.icon} />{c.name}</span><b>{own.length}</b></button></h3>
      {wide && <ul>{own.map(r => { const s = standing(r); return <li key={`${r.org}/${r.workflow}`}><button className={`tcard ${s.stage}`} onClick={() => open(r)}>
        <b>{r.title || r.ticket}</b><span className="line">{r.kind && <Queue r={r} />}<Project id={r.project} names={names} /></span><span className="line">{r.owner && <span className="who"><Avatar name={r.owner} />{r.owner}</span>}{r.title && <span className="id">{r.ticket}</span>}</span>
        <Agents r={r} now={now} /><Marks r={r} now={now} /></button><Options r={r} steer={steer(r.org)} now={now} /></li>; })}</ul>}
    </section>;
  })}</div>;
}
export function Board({ rows, ...p }: Steered) {
  const [by, setBy] = useState<By>(""), of = (r: Summary) => (by === "kind" ? queueOf(r).key : (by && r[by]) || NOBODY), title = (l: string) => (by === "project" ? p.names[l] ?? l : by === "kind" ? queueOf({ kind: l }).name : l);
  const lanes = by ? [...new Set(rows.map(of))].sort((a, b) => Number(a === NOBODY) - Number(b === NOBODY) || (by === "kind" ? QUEUES.findIndex(q => q.key === a) - QUEUES.findIndex(q => q.key === b) : title(a).localeCompare(title(b)))) : [];
  return <><div className="picks" role="group" aria-label="One board">{([["", "All together"], ["project", "Per project"], ["owner", "Per engineer"], ["kind", "Per queue"]] as const).filter(([k]) => k !== "kind" || rows.some(r => r.kind)).map(([k, n]) => <button key={k} aria-pressed={by === k} onClick={() => setBy(k)}>{n}</button>)}</div>
    {by ? lanes.map(l => <section key={l} className="lane"><h2>{title(l)}</h2><Lane rows={rows.filter(r => of(r) === l)} {...p} /></section>) : <Lane rows={rows} {...p} />}</>;
}

/** What a seat can do at this moment, in the order in which it matters. */
export function able(s: Seat, now: number): { text: string; kind: Who | "problem" } {
  if (!s.teams) return { text: "No Claude seat yet", kind: "hold" };
  if (s.missing.length) return { text: `Cannot start: no start key saved (${s.missing.join(", ")})`, kind: "problem" };
  if (s.paused) return { text: "Paused", kind: "hold" };
  if (!s.available) return { text: "Not available", kind: "hold" };
  if (s.rests_until && Date.parse(s.rests_until) > now) return { text: `Claude's limit reached, rests until ${clock(s.rests_until)}`, kind: "person" };
  if (s.busy_teams >= s.teams || s.busy_points + s.reserved >= s.points) return { text: s.busy_teams >= s.teams ? "Full" : "Full: heavy tickets", kind: "agents" };
  return s.busy_teams ? { text: "Working, has room", kind: "agents" } : { text: "Free", kind: "done" };
}
const Room = ({ s }: { s: Seat }) => !s.teams ? null : <span className="room" role="img" aria-label={`${s.busy_teams} of ${s.teams} teams in use`}>
  <span>{Array.from({ length: Math.min(12, Math.max(s.teams, s.busy_teams)) }, (_, i) => <i key={i} className={i < s.busy_teams ? "full" : ""} />)}</span>{s.busy_teams} of {s.teams} teams</span>;

interface Person { key: string; name?: string | null; seat?: Seat; member?: boolean; rows: Summary[] }
/** Everybody: each seat, each colleague who may sign in, and whoever else is named on a ticket, also without work. Two people may have the same name, so the id goes first. */
export function people(rows: Summary[], seats: Seat[], members: Member[] = []): Person[] {
  const m = new Map<string, Person>(seats.map(s => [s.id, { key: s.id, name: s.name, seat: s, rows: [] }]));
  for (const r of rows) {
    // A session that was started by hand knows only the name of its person.
    const named = !r.owner_id && r.owner ? seats.filter(s => s.name === r.owner) : [], key = r.owner_id ?? (named.length === 1 ? named[0]!.id : r.owner ?? "");
    const x = m.get(key) ?? { key, name: r.owner, rows: [] }; x.rows.push(r); m.set(key, x);
  }
  // The sign-in and ClickUp know a person by different ids, so here only the name can say that it is the same one.
  const same = (a?: string | null, b?: string | null) => !!a && a.trim().toLowerCase() === b?.trim().toLowerCase();
  for (const c of members) { const known = [...m.values()].filter(x => !x.member && same(x.name, c.name)); if (known.length === 1) known[0]!.member = true; else m.set(`member/${c.id}`, { key: `member/${c.id}`, name: c.name, member: true, rows: [] }); }
  const busy = (x: Person) => x.rows.filter(r => r.active).length;
  return [...m.values()].sort((a, b) => Number(!a.key) - Number(!b.key) || busy(b) - busy(a) || Number(!!b.seat) - Number(!!a.seat) || (a.name ?? "").localeCompare(b.name ?? ""));
}
/** The whole team of one ticket: who is at work, and which roles were not needed so far. The orchestrator is the session itself. */
function Crew({ r, now, roles }: { r: Summary; now: number; roles: Text[] }) {
  const has = (name: string) => r.agents?.some(a => a.role.toLowerCase().replace(/[^a-z]/g, "") === name.toLowerCase().replace(/[^a-z]/g, "")), rest = roles.filter(t => !["lead", "delivery-director", "orchestrator"].includes(t.id) && !has(t.id) && !has(t.name));
  return <><Agents r={r} now={now} />{rest.length > 0 && <p className="idle"><small>Not started in this step:</small> {rest.map(t => t.name).join(", ")}</p>}</>;
}
export function Teams({ rows, seats, members, roles, toRole, ...p }: ListProps & { seats: Seat[]; members: Member[]; roles: Text[]; toRole: (key: string) => void }) {
  const all = people([...rows].sort(newest), seats, members);
  return <>{roles.length > 0 && <section className="card roster" aria-label="Every team has"><h2>Every team has</h2><ul>{roles.map(t => <li key={t.id}><button onClick={() => toRole(`role/${t.id}`)}><b>{t.name}</b><small>{t.about}</small>{t.model && <small className="id">{t.model}{t.effort && `, ${t.effort} effort`}</small>}</button></li>)}</ul></section>}
  <div className="people">{all.map(({ key, name, seat, rows: l }) => {
    const on = l.filter(r => r.active), rest = l.filter(r => !r.active), a = seat && able(seat, p.now);
    return <section key={key} className={`card engineer${l.length ? "" : " idle"}`} aria-label={name ?? NOBODY}>
      <header><Avatar name={name} /><div><h2>{name ?? NOBODY}</h2><small>{on.length ? `${on.length} team${on.length > 1 ? "s" : ""} at work` : "No team at work"} · {l.length} ticket{l.length === 1 ? "" : "s"}{seat && ` · works on ${seat.projects.map(x => p.names[x] ?? x).join(", ") || "no project yet"}`}</small></div>
        {a ? <span className={`note ${a.kind}`}>{a.text}</span> : key && <span className="note">No Claude seat set up</span>}{seat && <Room s={seat} />}</header>
      {on.length > 0 && <div className="crews">{on.map(r => { const s = standing(r); return <article key={`${r.org}/${r.workflow}`} className={isStale(r, p.now) ? "problem" : s.stage}>
        <button className="ticket" onClick={() => p.open(r)}><b>{r.title || r.ticket}</b>{r.title && <span className="id">{r.ticket}</span>}</button>
        <span className="line">{r.kind && <Queue r={r} />}<Project id={r.project} names={p.names} /><span>Run {r.attempt}</span>{r.environment && <span className="who"><Icon name="box" />{r.environment} environment</span>}</span>
        <Journey s={s} /><p>{s.now}</p><Crew r={r} now={p.now} roles={roles} /><Marks r={r} now={p.now} /></article>; })}</div>}
      {rest.length > 0 && <Some rows={rest} {...p} />}
    </section>;
  })}</div></>;
}
