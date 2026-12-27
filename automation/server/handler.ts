// The one address of the dispatcher. It checks who is knocking, writes down what has to be done, answers at once, and works afterwards.
import { readBody, sha256 } from "../../telemetry/ingest/handler.ts";
import { desk, type Desk } from "./connect.ts";
import { found } from "./investigate.ts";
import { sorted } from "./sort.ts";
import { answerSession, outside, takeRequest, wake, type Deps } from "./dispatcher.ts";
import { senderOf } from "../alerts.ts";

export interface Settings { githubSecret?: string; clickupSecret?: string; later: (work: Promise<unknown>) => void;
  /** The page where a person connects other services. */
  desk?: Desk;
  /** Gives back to GitHub what nobody needs any more. */
  sweep?: () => Promise<unknown>;
  /** Notes that a service has knocked. */
  heard?: (kind: "github-hook" | "clickup-hook" | `alarm:${string}`) => Promise<unknown>;
  /** Remembers which monitor or topic sends here. */
  subscribed?: (p: object) => Promise<unknown>;
  /** What a session at work may use, or null. */
  sessionKeys?: (project: string, run: string) => Promise<Record<string, string> | null>;
}
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
/** The page lies on another host. Any page may ask: without the sign-in of a person, which only our own page has, the answer is no. */
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "POST", "access-control-max-age": "3600" };
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
async function signed(body: string, given: string | null, secret?: string) {
  if (!secret || !given?.startsWith("sha256=")) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), want = hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body)));
  return await sha256(want) === await sha256(given.slice(7)); // comparing fingerprints tells nothing about where they differ
}
/** Whether anything answers at this address. Asked before the vault is opened. */
export const known = (url: string) => /\/dispatch\/(desk|github|clickup|wake|check|keys|found|sorted|alarm(\/[A-Za-z0-9_-]{32,128})?)\/?$/.test(new URL(url).pathname);
const parse = (s: string) => { try { return JSON.parse(s); } catch { return undefined; } };

/** AWS sends alarms only after its own link has been opened. Whoever has the key of the alarms chose this address in AWS, so it is opened here, and only if it is a link of AWS for exactly that. */
async function confirmed(d: Deps, b: any): Promise<boolean> {
  if (b?.Type !== "SubscriptionConfirmation" || !/^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com\/\?Action=ConfirmSubscription&[\w=&%:.-]+$/.test(String(b.SubscribeURL))) return false;
  try { const r = await d.http(b.SubscribeURL, { redirect: "error", signal: AbortSignal.timeout(15_000) }); await r.body?.cancel(); if (r.ok) return true; d.log(`AWS did not confirm: ${r.status}`); } catch { d.log("AWS did not confirm: no answer"); } return false;
}

export async function handle(req: Request, d: Deps, set: Settings): Promise<Response> {
  const url = new URL(req.url), path = /\/dispatch(\/.*)?$/.exec(url.pathname)?.[1]?.replace(/\/$/, "") ?? "/", soon = () => set.later(wake(d).catch(e => d.log(`Stopped: ${e.message}`)));
  if (path === "/desk" && req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const heard = (kind: "github-hook" | "clickup-hook" | `alarm:${string}`) => set.heard && set.later(set.heard(kind).catch(() => {}));
  try {
    const text = req.method === "POST" ? await readBody(req) ?? "" : "";
    if (path === "/desk") {
      const b = req.method === "POST" ? parse(text) : undefined, a = b && typeof b === "object" && set.desk ? await desk(set.desk, /^Bearer (\S{20,4096})$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? "", b) : { status: 400, body: { error: "That is not understood" } };
      const r = reply(a.status, a.body); for (const [k, v] of Object.entries(CORS)) r.headers.set(k, v); return r;
    }
    if (path === "/github") { if (req.method !== "POST" || !(await signed(text, req.headers.get("x-hub-signature-256"), set.githubSecret))) return reply(403); heard("github-hook"); return await github(d, req.headers.get("x-github-event") ?? "", parse(text), soon); }
    // ClickUp signs what it sends with the secret of its webhook. It is only a wake-up: what it contains is never used.
    if (path === "/clickup") { if (req.method !== "POST" || !(await signed(text, `sha256=${req.headers.get("x-signature") ?? ""}`, set.clickupSecret))) return reply(403); heard("clickup-hook"); soon(); return reply(202); }
    // AWS cannot send a key in a header, so there it is the last part of the address.
    const aws = /^\/alarm\/([A-Za-z0-9_-]{32,128})$/.exec(path)?.[1], key = aws ?? /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.headers.get("authorization") ?? "")?.[1], who = key ? await d.store("who", { hash: await sha256(key) }) : {};
    // The key of one run speaks for that run only.
    const own = (b: any) => !who.run || who.run === b?.run;
    // 403 and never 401: ClickUp switches a webhook off for good after one 401.
    if (path === "/wake" && req.method === "POST" && (who.door === "clickup" || who.door === "clock")) { soon(); if (who.door === "clock" && set.sweep) set.later(set.sweep().catch(() => d.log("GitHub did not take an access back: no answer"))); return reply(202); }
    if ((path === "/alarm" || aws) && req.method === "POST" && who.door === "alarm") { const alarm = parse(text); if (alarm === undefined) return reply(400); heard(`alarm:${await sha256(key!)}`); const from = senderOf(alarm), sure = !!aws && await confirmed(d, alarm); if (from && set.subscribed && (from.heard || from.gone || sure)) set.later(set.subscribed(from).catch(() => {})); if (sure || from?.gone) return reply(200); await d.store("alarm", { alarm }); soon(); return reply(202); }
    if (path === "/check" && req.method === "POST" && who.door === "claude") { const b = parse(text); if (!b || typeof b !== "object") return reply(400); if (!own(b)) return reply(403); const a = await answerSession(d, who.project, b); soon(); return reply(200, a); }
    // Only with the key of that very run: a key that a whole project shares could ask for any run.
    if (path === "/keys" && req.method === "POST" && who.door === "claude") { const b = parse(text), k = who.run && own(b) && await set.sessionKeys?.(who.project, String(b?.run ?? "")); return k ? reply(200, k) : reply(403); }
    if (path === "/found" && req.method === "POST" && who.door === "claude" && !who.run) { if (!(await found(d, who.project, parse(text)))) return reply(400); soon(); return reply(200); }
    // The key of one look at the alarms brings one answer and opens nothing else.
    if (path === "/sorted" && req.method === "POST" && who.door === "sort") { if (!(await sorted(d, parse(text)))) return reply(400); soon(); return reply(200); }
    return reply(403);
  } catch (e) { d.log(`Not answered: ${(e as Error).message}`); return reply(503, { error: "Try again" }); }
}

/** GitHub's own signed word on what became of a request: merged into staging, opened for production, merged or declined there. */
async function github(d: Deps, event: string, b: any, soon: () => void): Promise<Response> {
  const p = b?.repository?.full_name ? await d.store("project", { repo: b.repository.full_name }) : {}; if (!p.project || !p.enabled) return reply(202);
  const pr = b.pull_request, what = event === "pull_request" && (b.action === "opened" || b.action === "closed") ? b.action : event === "pull_request_review" && b.action === "submitted" ? "review" : "";
  if (what && pr?.head?.repo?.full_name === b.repository.full_name && await takeRequest(d, p, what, pr, b.review)) soon();
  if (event === "push" && b.ref === `refs/heads/${p.base}` && !b.deleted && await outside(d, p.project, p.base, (b.commits ?? []).map((c: any) => String(c.message)))) soon();
  return reply(202);
}
