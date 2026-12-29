// What earlier sessions learned in a project. Experience, never a rule and never a permission: it cannot make a check weaker,
// it is only taken when it rests on a finding of that very session, and it fades when nothing confirms it.
import { redactLong } from "../contracts/redact.ts";

export interface Lesson { id: string; text: string; why: string; made: string; at: string; times: number; helped: number; last: string; /** the role that learned it */ by?: string; off?: true }
/** FRESH places are for lessons that nobody has confirmed yet, EACH is the most that one run may add. */
export const GIVEN = 16, FRESH = 6, EACH = 3, KEPT = 200, DAYS = 90;
/** Words that would make somebody look less closely, or that sound like leave to do something. */
const LOOSE = /\b(skip|ignore|bypass|waive|disable|not (?:be )?(?:necessary|needed|required|checked|rejected)|no need|need(?:s)? not|(?:do not|don't|never) (?:check|reject|ask|verify|test|block|review)|without (?:evidence|proof|checking|a check|review)|accept (?:it )?(?:anyway|even|when|if|without)|approve[ds]?|allowed to|may (?:merge|deploy|push)|good enough)\b/i;
const plain = (v: unknown, n: number) => redactLong(String(v ?? ""), n).replace(/\s+/g, " ").trim().slice(0, n);
const current = (l: Lesson, now: string) => !l.off && Date.parse(now) - Date.parse(l.at) < DAYS * 86_400_000;

/** Why a lesson is not taken, for the session that wrote it: then it can say it better. */
export function unfit(said: unknown, reason: unknown): string | null {
  const text = plain(said, 320), loose = LOOSE.exec(text)?.[0];
  return text.length < 15 ? "it is too short to help anybody" : plain(reason, 200).length < 10 ? "its finding says too little" : loose ? `"${loose}" sounds like leave to look less closely. Say what to do instead` : null;
}

/** The ones worth telling: those that proved themselves, best first, and between them some that nobody has tried yet. These take turns, hour by hour, or a new one would never be seen and never be confirmed. */
export function given(list: Lesson[], now: string): Lesson[] {
  const all = list.filter(l => current(l, now)), proven = all.filter(l => l.helped + l.times > 1).sort((a, b) => b.helped + b.times - a.helped - a.times || Date.parse(b.at) - Date.parse(a.at)), fresh = all.filter(l => l.helped + l.times <= 1).sort((a, b) => a.id < b.id ? -1 : 1);
  const turn = fresh.length ? Math.floor(Date.parse(now) / 3_600_000) * FRESH % fresh.length : 0, next = [...fresh.slice(turn), ...fresh.slice(0, turn)].slice(0, Math.max(FRESH, GIVEN - proven.length)), best = proven.slice(0, GIVEN - next.length), out: Lesson[] = [];
  while (best.length || next.length) out.push(...best.splice(0, 2), ...next.splice(0, 1)); // mixed, because the last ones go when the ticket needs the room
  return out;
}

/** The new list, or null when nothing changes. The same report twice changes nothing the second time. */
export function learn(list: Lesson[], said: unknown, run: string, ref: string, now: string): Lesson[] | null {
  const s = said as { lessons?: unknown; known?: unknown } | null, next = list.map(l => ({ ...l })); let changed = false;
  for (const k of (Array.isArray(s?.known) ? s.known : []).slice(0, GIVEN)) {
    const l = next.find(l => l.id === k?.id && !l.off);
    if (!l || l.last === run || !["helped", "again", "wrong"].includes(k.now)) continue;
    l.last = run; changed = true;
    if (k.now === "wrong") l.off = true; else { l.at = now; if (k.now === "helped") l.helped++; else l.times++; }
  }
  let mine = next.filter(l => l.id.startsWith(`${run}#`)).length;
  for (const x of (Array.isArray(s?.lessons) ? s.lessons : []).slice(0, EACH) as any[]) {
    const text = plain(x?.text, 320), by = plain(x?.by, 40);
    if (mine >= EACH || unfit(x?.text, x?.why) || next.some(l => l.text.toLowerCase() === text.toLowerCase())) continue;
    next.push({ id: `${run}#${++mine}`, text, why: `${plain(x.why, 200)} (${ref})`, made: now, at: now, times: 1, helped: 0, last: run, ...(by && { by }) }); changed = true;
  }
  return changed ? next.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, KEPT) : null;
}
