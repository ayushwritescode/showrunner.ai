// The settings files of a project that exist only on the developer's computer, such as .env. Git ignores them, so a ticket's copy
// lacks them and the app does not start there. The developer says once for each project which ones may be copied. This file
// handles names and copies whole files; it never reads what is in one.
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { later } from "./tools.ts";

export interface Offer { name: string; /** its name speaks of a live system */ live: boolean }
const LOOKS = /(^|\/)(\.env(\.[^/]+)?|[^/]+\.env|\.dev\.vars|appsettings(\.[^/]+)?\.json|local\.settings\.json|(settings|config|application|database|secrets?)([.-][^/]+)?\.(json|ya?ml|toml|ini|py|js|ts|properties)|[^/]+\.local(\.[^/.]+)?|local\.[^/.]+)$/i;
const NEVER = /(^|\/)(\.showrunner|\.git|\.claude|evidence)(\/|$)/i, LIVE = /(^|[^a-z])(prod(uction)?|live)([^a-z]|$)/i;
const plain = (f: string) => { try { const s = lstatSync(f); return s.isFile() && s.size < 1_000_000; } catch { return false; } };

/** What could be copied. Folders that Git ignores as a whole, such as node_modules, are not looked into. */
export async function offers(folder: string): Promise<Offer[]> {
  const r = await later("git", ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"], folder); if (!r.ok) return [];
  return r.out.split("\0").filter(n => n && !n.endsWith("/") && LOOKS.test(n) && !NEVER.test(n) && plain(join(folder, n))).sort().slice(0, 40).map(name => ({ name, live: LIVE.test(name) }));
}
/** Copies the agreed files. One that is there stays; one that Git would not ignore in the copy is left out, because it could be committed. */
export async function bring(names: string[], from: string, to: string): Promise<string[]> {
  const left: string[] = [];
  for (const name of names) {
    const a = join(from, name), b = join(to, name); if (existsSync(b)) continue;
    if (!plain(a) || !(await later("git", ["check-ignore", "--quiet", "--", name], to)).ok) { left.push(name); continue; }
    mkdirSync(dirname(b), { recursive: true }); if (!(realpathSync(dirname(b)) + sep).startsWith(realpathSync(to) + sep)) { left.push(name); continue; } // a link that leads out of the copy
    copyFileSync(a, b, constants.COPYFILE_EXCL);
  }
  return left;
}
