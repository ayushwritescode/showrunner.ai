// A new incident is looked into before a person sees it, when a person has switched that on. The session only reads. What it found
// becomes one comment on the ticket: it cannot give Ready, approve a scope or change anything, because it never talks to ClickUp itself.
import { redactLong } from "../../contracts/redact.ts";
import type { Group } from "../alerts.ts";
import type { Deps } from "./dispatcher.ts";

const day = (d: Deps) => `investigations|${new Date(d.now()).toISOString().slice(0, 10)}`;
export async function investigate(d: Deps, s: any, a: Group, ticket: string, save: (p: object) => Promise<any>): Promise<void> {
  const p = s.projects.find((x: any) => x.project === a.project), r = d.routine("investigate"), key = `investigated|${ticket}`;
  if (!s.settings.enabled || !s.settings.investigate || a.environment !== "production" || !p || !r || await d.store("seen", { key })) return;
  const used = (await d.store("seen", { key: day(d) }))?.count ?? 0; if (used >= s.settings.investigations_a_day) return;
  // Written down first. The start is never repeated: without an investigation a person looks, as before.
  await save({ seen: { key: day(d), count: used + 1 } }); await save({ seen: { key, project: p.project, answered: false } });
  const text = JSON.stringify({ ticket, project: p.project, repo: p.repo, base: p.base, service: a.service, version: a.version, link: a.url, alarm: a.title, says: a.says });
  try {
    const x = await d.http(r.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(60_000), headers: { authorization: `Bearer ${r.key}`, "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01" }, body: JSON.stringify({ text }) });
    await x.body?.cancel(); if (!x.ok) d.log(`No investigation of ${ticket}: Claude answered ${x.status}`);
  } catch { d.log(`No investigation of ${ticket}: no answer from Claude`); }
}

const say = (v: unknown, n: number) => redactLong(typeof v === "string" ? v : "", n).trim().slice(0, n);
/** One answer for each investigation, and only from the project it belongs to. */
export async function found(d: Deps, project: string, b: any): Promise<boolean> {
  const ticket = String(b?.ticket ?? ""), key = `investigated|${ticket}`, row = ticket && await d.store("seen", { key }), cause = say(b?.cause, 1500);
  if (!row || row.project !== project || row.answered || !cause) return false;
  const criteria = (Array.isArray(b.criteria) ? b.criteria : []).slice(0, 10).map((c: unknown) => say(c, 300)).filter(Boolean), sure = ["certain", "likely", "unclear"].includes(b.sure) ? b.sure : "unclear";
  const text = [`An agent looked into this. It changed nothing, and nothing starts before a person gives Ready.`, `Cause (${sure}): ${cause}`, say(b.evidence, 1500) && `What it saw: ${say(b.evidence, 1500)}`,
    criteria.length && `Proposed acceptance criteria:\n${criteria.map((c: string, i: number) => `${i + 1}. ${c}`).join("\n")}`].filter(Boolean).join("\n\n");
  await d.store("save", { seen: { key, answered: true }, outbox: [{ ticket, what: { do: "comment", text } }] }); return true;
}
