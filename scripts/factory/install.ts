// A session with several repositories loads no hooks and no agents from any of them. So the set-up of the machine puts them where
// every session finds them: in the home folder. Only for machines that exist for sessions; there the guard has no "only in the cloud".
import { loose, readRole, unfit, type Role } from "../../contracts/kit.ts";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The image of a machine can hold an older copy of this tool, and hooks and reviewers run that copy. Each start renews it. */
export function renew(self: string, home = homedir()) {
  const at = join(home, ".factory-kit", "factory.mjs");
  try { if (existsSync(at) && !readFileSync(at).equals(readFileSync(self))) { copyFileSync(self, `${at}.new`); renameSync(`${at}.new`, at); } } catch { /* then the old one goes on */ }
}
export function install(self: string, kit: string, home = homedir()): string[] {
  const to = join(home, ".factory-kit"), claude = join(home, ".claude"), at = join(claude, "settings.json"), done: string[] = [];
  mkdirSync(to, { recursive: true }); mkdirSync(join(claude, "agents"), { recursive: true }); copyFileSync(self, join(to, "factory.mjs"));
  const files = readdirSync(join(kit, "agents")).filter(f => f.endsWith(".md")), known = existsSync(join(kit, "skills")) ? readdirSync(join(kit, "skills")) : undefined, kept = join(to, "agents.json");
  const roles = files.map(f => readRole(f.slice(0, -3), readFileSync(join(kit, "agents", f), "utf8"))).filter((r): r is Role => !!r);
  for (const f of existsSync(kept) ? JSON.parse(readFileSync(kept, "utf8")) as string[] : []) rmSync(join(claude, "agents", `${f}.md`), { force: true }); // renamed or taken away since the last time
  for (const f of files) {
    const r = roles.find(r => `${r.id}.md` === f), no = r ? unfit(r) : ["its head cannot be read. A sentence with a colon needs quotes"];
    if (no.length) { console.error(`${f} is left out: ${no.join(". ")}`); continue; } // one bad file does not stop every ticket
    for (const w of loose(r!, roles, known)) console.error(`${f} is used, but: ${w}`);
    copyFileSync(join(kit, "agents", f), join(claude, "agents", f)); done.push(r!.id);
  }
  writeFileSync(kept, JSON.stringify(done));
  // What the team knows about its products. Claude reads the short descriptions and opens the one that fits the work.
  if (existsSync(join(kit, "skills"))) cpSync(join(kit, "skills"), join(claude, "skills"), { recursive: true });
  const wanted = JSON.parse(readFileSync(join(kit, "settings.json"), "utf8")).hooks as Record<string, any[]>, has: any = existsSync(at) ? JSON.parse(readFileSync(at, "utf8")) : {}; has.hooks ??= {};
  for (const [event, groups] of Object.entries(wanted)) for (const g of groups) {
    const own = { ...g, hooks: g.hooks.map((h: any) => ({ ...h, command: `node "$HOME/.factory-kit/factory.mjs" ${h.command.trim().split(/\s+/).at(-1)}` })) }, list: any[] = has.hooks[event] ??= [];
    if (!list.some(x => JSON.stringify(x) === JSON.stringify(own))) list.push(own);
  }
  writeFileSync(at, `${JSON.stringify(has, null, 2)}\n`); return done;
}
