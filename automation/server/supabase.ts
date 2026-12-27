// Entry point on Supabase. `npm run pack` packs it into telemetry/supabase/functions/dispatch/index.js.
import { person, rpc, type Env } from "../../telemetry/ingest/rpc.ts";
import { clickup } from "./clickup.ts";
import { sweep, type Keys } from "./connect.ts";
import { handle, known } from "./handler.ts";
import { routine } from "./outward.ts";
declare const Deno: { env: { get: Env }; serve(h: (r: Request) => Promise<Response>): void };
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const env: Env = n => Deno.env.get(n), call = rpc(env), http = fetch.bind(globalThis), log = (s: string) => console.log(s), later = (p: Promise<unknown>) => EdgeRuntime.waitUntil(p);
const store = (p_do: string, p: object = {}) => call("factory_store", { p_do, p });
Deno.serve(async r => {
  // Read for every request, so that a key that was replaced on the page counts at once.
  let keys: Keys = {}; if (r.method === "POST" && known(r.url)) try { keys = await call("factory_keys", {}); } catch { return new Response('{"error":"Try again"}', { status: 503, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } }); }
  const deps = { store, seats: (p: object[]) => call("factory_seats", { p }), triage: (p: object[]) => call("factory_triage", { p }), pressed: (p: object) => call("factory_pressed", { p }), clickup: clickup(keys["clickup:"] ?? "", http), http, now: Date.now, log, routine: routine(keys), ...(keys["clickup-bot:"] && { bot: clickup(keys["clickup-bot:"], http) }) };
  const left = (p_gone: string | null = null) => call("factory_left_over", { p_gone });
  return handle(r, deps, { githubSecret: keys["github-hook:"], clickupSecret: keys["clickup-hook:"], later, heard: kind => call("factory_heard", { p_kind: kind }), subscribed: p => call("factory_subscribed", { p }), sessionKeys: (p_project, p_run) => call("factory_session_keys", { p_project, p_run }),
    sweep: () => sweep({ keys, http, log, left }), desk: { left, sign: (p_user, p_org, p_do, p = {}) => call("factory_sign_in", { p_user, p_org, p_do, p }), person: person(env), ask: (p_user, p_org, p_do, p = {}) => call("factory_desk", { p_user, p_org, p_do, p }), keys, http, log, address: `${env("SUPABASE_URL")}/functions/v1` } });
});
