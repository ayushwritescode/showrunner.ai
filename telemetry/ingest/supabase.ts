// Entry point on Supabase. `npm run pack` packs it into telemetry/supabase/functions/events/index.js.
import { handle } from "./handler.ts";
import { rpc, type Env } from "./rpc.ts";
declare const Deno: { env: { get: Env }; serve(h: (r: Request) => Promise<Response>): void };
const call = rpc(n => Deno.env.get(n));
Deno.serve(r => handle(r, (p_key_hash, p_events) => call("ingest_events", { p_key_hash, p_events })));
