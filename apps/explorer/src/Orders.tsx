// Hold, resume, restart and cancel. The page only asks: the store decides whether it fits, and the dispatcher writes it to the ticket in ClickUp.
import { useEffect, useId, useRef, useState } from "react";
import type { Answer, Order, Power, Press, Summary } from "./source.ts";
import { Icon, type Sign } from "./icons.tsx";
import { ago } from "./Parts.tsx";

const ALL: Order[] = ["Hold", "Resume", "Retry", "Cancel"];
export const ORDERS: Record<Order, { name: string; icon: Sign; about: string; sure?: string }> = {
  Hold: { name: "Hold", icon: "hold", about: "Stops the ticket. A team at work stops at its next checkpoint" },
  Resume: { name: "Resume", icon: "live", about: "Goes on where it stopped, or back in line" },
  Retry: { name: "Restart", icon: "again", about: "A new team begins again from the last saved work", sure: "A new team starts and goes on from the last saved work. This uses up one more attempt." },
  Cancel: { name: "Cancel ticket", icon: "off", about: "Ends the ticket for good. The branch stays", sure: "The ticket ends and cannot be resumed here. Its branch and its history stay." },
};
export interface Steering { power: Power | null; presses: Press[]; press?: (r: Summary, order: Order, stopped: boolean) => Promise<Answer> }
/** Why nobody can steer this ticket from here. Null: it can be done. */
export function locked(r: Summary, power: Power | null): string | null {
  if (!r.workflow.startsWith("wf-")) return "The factory did not start this ticket, so these buttons cannot reach it. A session that is at work is stopped in Claude";
  if (!power) return "These buttons are not set up on this store yet";
  if (!power.on) return "The factory is switched off, so nobody would carry this out";
  return power.may ? null : "You may look at tickets, but not steer them";
}
export const offered = (r: Summary, power: Power | null): Order[] => (r.state === "Released" || r.state === "Cancelled" || r.state === "In triage" ? [] : power ? power.moves[r.state] ?? [] : ALL);

export function Orders({ r, steer, now }: { r: Summary; steer: Steering; now: number }) {
  const [ask, setAsk] = useState<{ order: Order; session?: string | null } | null>(null), [stopped, setStopped] = useState(false), [busy, setBusy] = useState(false), [no, setNo] = useState("");
  const box = useRef<HTMLDialogElement>(null), id = useId(), list = offered(r, steer.power), why = locked(r, steer.power), last = steer.presses.find(p => p.org === r.org && p.workflow === r.workflow), waits = !!last && !last.done_at;
  useEffect(() => { if (ask) box.current?.showModal(); else box.current?.close(); }, [ask]);
  if (!list.length) return null;
  const send = async (order: Order, sure = false) => {
    setBusy(true); setNo("");
    const a = await steer.press!(r, order, sure).catch((e: Error): Answer => ({ refused: `It did not arrive: ${e.message}` }));
    setBusy(false);
    if (a.ask) { setStopped(false); setAsk({ order, session: a.session ?? null }); return; }
    setAsk(null); if (a.refused) setNo(a.refused);
  };
  return <div className="orders" role="group" aria-label={`Steer ${r.ticket}`}>
    <div className="line">{list.map(o => <button key={o} className={o === "Cancel" ? "danger" : ""} disabled={!!why || !steer.press || busy || waits} title={ORDERS[o].about} aria-describedby={why ? id : undefined} onClick={() => (ORDERS[o].sure ? setAsk({ order: o }) : void send(o))}><Icon name={ORDERS[o].icon} />{ORDERS[o].name}</button>)}</div>
    {why ? <small id={id}>{why}.</small> : no ? <small role="alert" className="bad">{no}.</small> : last && <small role="status">{waits ? `${last.by_name} asked for ${ORDERS[last.command].name.toLowerCase()}. It is carried out within about a minute` : last.refused ? `${ORDERS[last.command].name} was not carried out: ${last.refused}` : `${last.by_name}: ${ORDERS[last.command].name.toLowerCase()}, ${ago(last.at, now)}`}.</small>}
    <dialog ref={box} aria-labelledby={`${id}t`} onClose={() => setAsk(null)}>{ask && <form method="dialog" onSubmit={e => { e.preventDefault(); void send(ask.order, ask.session !== undefined && stopped); }}>
      <h2 id={`${id}t`}>{ORDERS[ask.order].name}: {r.ticket}</h2><p>{r.title}</p>
      {ask.session === undefined ? <p>{ORDERS[ask.order].sure}</p> : <>
        <p>A session may still be at work on this ticket. Stop it in Claude first, otherwise two of them could write to the same branch.</p>
        {ask.session?.startsWith("https://") && <p><a className="button" href={ask.session} target="_blank" rel="noreferrer">Open the session</a></p>}
        <label className="tick"><input type="checkbox" checked={stopped} onChange={e => setStopped(e.target.checked)} />I have stopped the session</label></>}
      <div className="line"><button type="button" onClick={() => setAsk(null)}>Back</button><button className={ask.order === "Cancel" ? "main danger" : "main"} disabled={busy || (ask.session !== undefined && !stopped)}>{ORDERS[ask.order].name}</button></div>
    </form>}</dialog>
  </div>;
}
/** On a card of the board: closed until somebody wants it, so that the board stays easy to read. */
export function Options(p: { r: Summary; steer: Steering; now: number }) {
  const [open, setOpen] = useState(false), here = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const away = (e: MouseEvent) => { if (!here.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) setOpen(false); };
    addEventListener("pointerdown", away); addEventListener("keydown", key); return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", key); }; }, [open]);
  if (!offered(p.r, p.steer.power).length) return null;
  return <div className="options" ref={here}><button className="quiet" aria-expanded={open} aria-label={`Options for ${p.r.ticket}`} onClick={() => setOpen(!open)}>Options</button>{open && <Orders {...p} />}</div>;
}
