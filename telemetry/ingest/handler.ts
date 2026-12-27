// The intake: checks the key, the form of every event and removes secrets, then stores.
import { canonical, problem, type FactoryEvent } from "../../contracts/events.ts";
import { redact } from "../../contracts/redact.ts";

export interface Answer { id: string; status: "accepted" | "duplicate" | "conflict" | "refused" | "invalid"; cursor?: number; reason?: string }
export type Save = (keyHash: string, events: { event: FactoryEvent; hash: string }[]) => Promise<{ error?: string; events?: Answer[] }>;

const MAX_BODY = 262_144, MAX_EVENTS = 100;
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export const sha256 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");

export async function readBody(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY || !req.body) return null;
  const parts: Uint8Array[] = []; let size = 0;
  for (const r = req.body.getReader(); ;) {
    const { done, value } = await r.read();
    if (done) break;
    if ((size += value.length) > MAX_BODY) { await r.cancel(); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size); let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return new TextDecoder().decode(all);
}

/** Removes secrets and works out the fingerprint, as the store expects it. */
export async function ready(event: FactoryEvent): Promise<{ event: FactoryEvent; hash: string } | null> { const e = { ...event, data: redact(event.data) } as FactoryEvent; return problem(e) ? null : { event: e, hash: await sha256(canonical(e)) }; }

export async function handle(req: Request, save: Save): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "Only POST" });
  const key = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!key) return reply(401, { error: "A key is needed" });
  const body = await readBody(req);
  if (body === null) return reply(413, { error: "Empty or too large" });
  let list: unknown;
  try { list = JSON.parse(body); } catch { return reply(400, { error: "Not valid JSON" }); }
  if (!Array.isArray(list) || !list.length || list.length > MAX_EVENTS) return reply(400, { error: `Send a list of 1 to ${MAX_EVENTS} events` });

  const answers: Answer[] = [], good: { event: FactoryEvent; hash: string }[] = [];
  for (const raw of list) {
    const why = problem(raw);
    // The reason never repeats what was sent.
    if (why) { const id = (raw as any)?.id; answers.push({ id: typeof id === "string" ? redact(id.slice(0, 80)) : "", status: "invalid", reason: why }); continue; }
    const one = await ready(raw as FactoryEvent);
    if (!one) { answers.push({ id: (raw as FactoryEvent).id, status: "invalid", reason: "It held a secret where an id belongs" }); continue; }
    good.push(one);
  }
  if (good.length) {
    let out;
    try { out = await save(await sha256(key), good); } catch { return reply(503, { error: "Not stored, send it again" }); }
    if (out.error) return reply(401, { error: "The key is not valid" });
    answers.push(...out.events!);
  }
  return reply(200, { events: answers });
}
