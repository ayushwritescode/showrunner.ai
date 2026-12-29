// Pieces that several views share.
import { useState, type ReactNode } from "react";
import type { Summary } from "./source.ts";
import { STATUS, span } from "./view.ts";
import { ICON } from "./Canvas.tsx";
import { queueOf, stageOf, standing, STEPS, type Standing } from "./standing.ts";
import { Icon } from "./icons.tsx";

export const NOBODY = "Not assigned";
const STALE = 5 * 60_000;
export const isStale = (r: Summary, now: number) => r.active && now - Date.parse(r.last_received) > STALE;
export const ago = (at: string, now: number) => {
  const m = Math.max(0, now - Date.parse(at)) / 60_000;
  return m < 1 ? "just now" : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
};
/** An agent's own words: its line breaks stay, and **this** becomes bold. */
export const Prose = ({ text }: { text: string }) => <span className="text">{text.split(/\*\*(.+?)\*\*/g).map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</span>;
export const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export const date = (at: string) => new Date(at).toLocaleDateString([], { day: "numeric", month: "short" }) + ", " + clock(at);
export const Project = ({ id, names }: { id: string; names: Record<string, string> }) => <span className="chip">{names[id] ?? id}</span>;
export const Queue = ({ r }: { r: Pick<Summary, "kind"> }) => { const q = queueOf(r); return <span className={`queue ${q.key}`}><Icon name={q.icon} />{q.one}</span>; };
export const Avatar = ({ name }: { name?: string | null }) => <span className={`avatar${name ? "" : " none"}`} aria-hidden>{name ? name.split(/\s+/).map(p => p[0]).slice(0, 2).join("") : "–"}</span>;
export const Pill = ({ s, children }: { s: Standing; children?: ReactNode }) => <span className={`pill ${s.stage}`}><Icon name={stageOf(s.stage).icon} />{children ?? stageOf(s.stage).name}</span>;

/** Which step this is for a reader, or how many there are. */
const nth = (step = STEPS.length - 1) => STEPS.slice(0, step + 1).filter(s => !s.skip).length;
/** The way from ticket to production. `sure` are the steps that the history really shows. */
export function Journey({ s, sure }: { s: Standing; sure?: ReadonlySet<number> }) {
  if (!sure) return s.step === undefined ? null : <span className={`way ${s.stage}`}><span className="dots" aria-hidden>{STEPS.map((x, i) => !x.skip && <i key={x.name} className={i < s.step! ? "past" : i === s.step ? "at" : ""} />)}</span>
    Step {nth(s.step)} of {nth()}: {STEPS[s.step]!.name}</span>;
  return <ol className="journey" aria-label="From ticket to production">{STEPS.map((x, i) => {
    if (x.skip) return null;
    const at = i === s.step, past = s.step !== undefined && i < s.step, ok = sure.has(i) && (past || (at && s.who === "done"));
    return <li key={x.name} aria-current={at ? "step" : undefined} className={`${at ? "at" : ok ? "ok" : past ? "past" : ""} ${at && s.problem ? "problem" : `s${i}`}`}>
      <span className="knob"><Icon name={ok ? "check" : x.icon} /></span><b>{x.name}</b><small>{at ? (s.who === "done" ? "Done" : "Now") : ok ? "Done" : past ? "No record here" : ""}</small></li>;
  })}</ol>;
}

export function Agents({ r, now }: { r: Summary; now: number }) {
  if (!r.active || !r.agents?.length) return null;
  return <span className="agents" role="list" aria-label={`Agents of ${r.ticket}`}>{r.agents.map(a => <span key={a.id} role="listitem" className={a.status}>
    <i aria-hidden>{ICON[a.status]}</i> <b>{a.role}</b> {STATUS[a.status]}{a.status === "running" && a.started_at && ` ${span(Math.max(0, now - Date.parse(a.started_at)))}`}</span>)}</span>;
}
export function Marks({ r, now }: { r: Summary; now: number }) {
  const l = [isStale(r, now) && "No news for over 5 minutes", r.incomplete && "Incomplete history", r.failures && "Has failures", r.corrections > 0 && `Sent back ${r.corrections}×`].filter(Boolean) as string[];
  return l.length ? <span className="marks">{l.map(x => <i key={x}>{x}</i>)}</span> : null;
}

/** Which date the last column shows. */
export type Day = "last_received" | "added_at" | "started_at" | "finished_at";
export interface ListProps { rows: Summary[]; names: Record<string, string>; now: number; open: (r: Summary) => void; day?: Day }
/** One ticket on one line. Everything longer is on the ticket's own page. */
export function Row({ r, names, now, open, day = "last_received", on }: { r: Summary; on?: boolean } & Omit<ListProps, "rows">) {
  const s = standing(r), stale = isStale(r, now), at = r[day];
  return <li className={`row ${s.stage}${on ? " on" : ""}`}>
    <button className="ticket" aria-current={on || undefined} title={r.title} onClick={() => open(r)}><b>{r.title || r.ticket}</b>{r.title && <span className="id">{r.ticket}</span>}</button>
    <span className="at"><Pill s={s} />{s.step !== undefined && <span className="dots" role="img" aria-label={`Step ${nth(s.step)} of ${nth()}`}>{STEPS.map((x, i) => !x.skip && <i key={x.name} className={i < s.step! ? "past" : i === s.step ? "at" : ""} />)}</span>}</span>
    <span className={`doing${stale ? " stale" : ""}`}>{(r.active || r.attempt > 1) && r.attempt > 0 && <b>Run {r.attempt}</b>} {stale ? "No news for over 5 minutes" : s.now}</span>
    <span className="of">{r.kind && <Queue r={r} />}<Project id={r.project} names={names} /></span>
    <span className="who"><Avatar name={r.owner} />{r.owner ?? NOBODY}</span>
    {at ? <time dateTime={at} title={new Date(at).toLocaleString()}>{day === "last_received" ? ago(at, now) : date(at)}</time> : <span className="none" title="Not yet">–</span>}
  </li>;
}
/** A long text, of which only the beginning shows until somebody wants the rest. */
export function Long({ text, max = 160 }: { text: string; max?: number }) {
  const [all, setAll] = useState(false);
  if (text.length <= max + 40) return <Prose text={text} />;
  return <><Prose text={all ? text : `${text.slice(0, max).replace(/\s+\S*$/, "").replace(/\*\*/g, "")}…`} /> <button className="inline" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Less" : "More"}</button></>;
}
