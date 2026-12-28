// A diagram that stands still: no zoom and no dragging, so the page scrolls on over it. For many diagrams below one another.
import { useId, useLayoutEffect, useRef, useState } from "react";
import { ICON, lineColor, route } from "./Canvas.tsx";
import { W, type Box, type Line } from "./view.ts";

const SMALLEST = 0.8; // below this nobody can read it; then the diagram scrolls sideways
interface Props { boxes: Box[]; lines: Line[]; label: string; picked?: string; pickBox: (b: Box) => void; pickLine: (l: Line) => void }
export function Still({ boxes, lines, label, picked, pickBox, pickLine }: Props) {
  const holder = useRef<HTMLDivElement>(null), [room, setRoom] = useState(0), id = useId();
  useLayoutEffect(() => { const e = holder.current!, see = () => setRoom(e.clientWidth); let turn = 0; const o = new ResizeObserver(() => { cancelAnimationFrame(turn); turn = requestAnimationFrame(see); }); see(); o.observe(e); return () => { cancelAnimationFrame(turn); o.disconnect(); }; }, []);
  const of = new Map(boxes.map(b => [b.id, b])), ways = lines.flatMap(l => l.way ?? []).map(p => p[1]), round = lines.some(l => l.top !== undefined || (of.get(l.to)?.x ?? 0) < (of.get(l.from)?.x ?? 0) + W);
  const left = Math.min(...boxes.map(b => b.x)) - 6, top = Math.min(...boxes.map(b => b.y), ...ways.map(y => y - 10), ...lines.flatMap(l => (l.top === undefined ? [] : [l.top - 8]))) - 6;
  const width = Math.max(...boxes.map(b => b.x + b.w)) + (round ? 46 : 6) - left, height = Math.max(...boxes.map(b => b.y + b.h), ...ways.map(y => y + 10)) + 6 - top, scale = room ? Math.max(SMALLEST, Math.min(1, room / width)) : 1;
  // A long run opens where it is at work; from then on it stays where the reader leaves it.
  const now = boxes.findLast(b => b.status === "running"), ready = room > 0;
  useLayoutEffect(() => { if (ready && now) holder.current!.scrollLeft = (now.x + now.w - left) * scale - room + 24; }, [ready]);
  useLayoutEffect(() => { // a step that was opened from elsewhere comes into sight
    const b = boxes.find(b => b.id === picked), e = holder.current!; if (!b || !ready) return;
    const x = (b.x - left) * scale; if (x < e.scrollLeft || x + b.w * scale > e.scrollLeft + e.clientWidth) e.scrollLeft = x - 24;
  }, [picked, ready]);
  const drawn = lines.flatMap(l => { const a = of.get(l.from), b = of.get(l.to); return a && b ? [{ l, at: route(l, a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2) }] : []; });
  return <div className="still" ref={holder} role="group" aria-label={label}><div style={{ width: width * scale, height: height * scale }}><div className="drawn" style={{ width, height, transform: `scale(${scale}) translate(${-left}px,${-top}px)` }}>
    <svg width={1} height={1} aria-hidden><defs>{(["rejection", "message", "dependency"] as const).map(k => <marker key={k} id={`${id}${k}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" fill={lineColor(k)} /></marker>)}</defs>
      {drawn.map(({ l, at }) => <path key={l.id} d={at[0]} fill="none" stroke={lineColor(l.kind)} strokeWidth={picked === l.id ? 3 : 1.7} strokeDasharray={l.kind === "dependency" ? "5 5" : undefined} markerEnd={`url(#${id}${l.kind === "rejection" || l.kind === "message" ? l.kind : "dependency"})`} />)}</svg>
    {boxes.map(b => <button key={b.id} className={`step ${b.status}${b.node.assumed ? " assumed" : ""}${picked === b.id ? " picked" : ""}`} aria-pressed={picked === b.id} style={{ left: b.x, top: b.y, width: b.w, height: b.h }} onClick={() => pickBox(b)}>
      <b>{b.title}</b><span><i aria-hidden>{ICON[b.status]}</i> {b.sub}</span>{b.note && <small>{b.note}</small>}{b.gist && <em title={b.gist}>{b.gist}</em>}</button>)}
    {drawn.filter(({ l }) => l.label).map(({ l, at }) => <button key={l.id} className={`badge ${l.kind}${picked === l.id ? " picked" : ""}`} data-edge={l.id} style={{ transform: `translate(-50%,-50%) translate(${at[1]}px,${at[2]}px)` }}
      aria-label={`${of.get(l.from)!.title} to ${of.get(l.to)!.title}, ${l.kind === "rejection" ? "returned" : l.kind}`} onClick={() => pickLine(l)}>{l.label}</button>)}
  </div></div></div>;
}
