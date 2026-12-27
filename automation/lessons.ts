// What earlier sessions learned in a project. Experience, never a rule and never a permission: it cannot make a check weaker,
// it is only taken when it rests on a finding of that very session, and it fades when nothing confirms it.
import { redactLong } from "../contracts/redact.ts";

export interface Lesson { id: string; text: string; why: string; made: string; at: string; times: number; helped: number; last: string; off?: true }
export const GIVEN = 8, KEPT = 200, DAYS = 90;
/** Words that would make somebody look less closely, or that sound like leave to do something. */
const LOOSE = /\b(skip|ignore|bypass|waive|disable|not (?:be )?(?:necessary|needed|required|checked|rejected)|no need|need(?:s)? not|(?:do not|don't|never) (?:check|reject|ask|verify|test|block|review)|without (?:evidence|proof|checking|a check|review)|accept (?:it )?(?:anyway|even|when|if|without)|approve[ds]?|allowed to|may (?:merge|deploy|push)|good enough)\b/i;
const plain = (v: unknown, n: number) => redactLong(String(v ?? ""), n).replace(/\s+/g, " ").trim().slice(0, n);
const current = (l: Lesson, now: string) => !l.off && Date.parse(now) - Date.parse(l.at) < DAYS * 86_400_000;

/** The ones worth telling, best first. */
export const given = (list: Lesson[], now: string) => list.filter(l => current(l, now)).sort((a, b) => b.helped + b.times - a.helped - a.times || Date.parse(b.at) - Date.parse(a.at)).slice(0, GIVEN);

/** The new list, or null when nothing changes. The same report twice changes nothing the second time. */
export function learn(list: Lesson[], said: unknown, run: string, ref: string, now: string): Lesson[] | null {
  const s = said as { lessons?: unknown; known?: unknown } | null, next = list.map(l => ({ ...l })); let changed = false;
  for (const k of (Array.isArray(s?.known) ? s.known : []).slice(0, GIVEN)) {
    const l = next.find(l => l.id === k?.id && !l.off);
    if (!l || l.last === run || !["helped", "again", "wrong"].includes(k.now)) continue;
    l.last = run; changed = true;
    if (k.now === "wrong") l.off = true; else { l.at = now; if (k.now === "helped") l.helped++; else l.times++; }
  }
  if (!next.some(l => l.id.startsWith(`${run}#`))) (Array.isArray(s?.lessons) ? s.lessons : []).slice(0, 3).forEach((x: any, n: number) => {
    const text = plain(x?.text, 320), why = plain(x?.why, 200);
    if (text.length < 15 || why.length < 10 || LOOSE.test(text) || next.some(l => l.text.toLowerCase() === text.toLowerCase())) return;
    next.push({ id: `${run}#${n + 1}`, text, why: `${why} (${ref})`, made: now, at: now, times: 1, helped: 0, last: run }); changed = true;
  });
  return changed ? next.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, KEPT) : null;
}
