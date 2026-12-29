// Packs our own code into single files for places that cannot install anything: Supabase and the session.
import * as esbuild from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = new URL("..", import.meta.url), at = (p: string) => fileURLToPath(new URL(p, root));
const FILES = {
  dispatch: { from: "automation/server/supabase.ts", to: "telemetry/supabase/functions/dispatch/index.js", options: { format: "esm", platform: "neutral", target: "es2022" }, after: "" },
  intake: { from: "telemetry/ingest/supabase.ts", to: "telemetry/supabase/functions/events/index.js", options: { format: "esm", platform: "neutral", target: "es2022" }, after: "" },
  kit: { from: "scripts/factory/cli.ts", to: "templates/claude/factory/factory.mjs", options: { format: "esm", platform: "node", target: "node20" }, after: "" },
  plugin: { from: "scripts/local/cli.ts", to: "plugins/showrunner/skills/ticket/scripts/showrunner.mjs", options: { format: "esm", platform: "node", target: "node20" }, after: "" },
  app: { from: "scripts/local/app.ts", to: "plugins/showrunner/app/showrunner.mjs", options: { format: "esm", platform: "node", target: "node20" }, after: "" },
} as const;
export type Pack = keyof typeof FILES;
export async function build(name: Pack): Promise<string> {
  const f = FILES[name];
  const r = await esbuild.build({ entryPoints: [at(f.from)], bundle: true, write: false, charset: "utf8", legalComments: "none", banner: { js: `${name === "app" ? "#!/usr/bin/env node\n" : ""}// Made by "npm run pack" from ${f.from}. Change that file, not this one.` }, ...f.options });
  return r.outputFiles[0]!.text + f.after;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const name of (process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(FILES)) as Pack[]) {
  const to = at(FILES[name].to); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, await build(name)); console.log(FILES[name].to);
}
