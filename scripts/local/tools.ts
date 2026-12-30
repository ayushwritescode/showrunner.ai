// The programs of others that Showrunner Local uses: whether they are here, how they are installed, how somebody signs in.
// Nothing goes through a shell. A ticket's text is never part of a command that a shell reads.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";

const win = process.platform === "win32", mac = process.platform === "darwin";
export interface Program { file: string; first: string[] }
/** Where installers put things that this process, started before, does not have in its PATH yet. */
const ALSO = win ? [join(process.env.APPDATA ?? "", "npm"), join(process.env.ProgramFiles ?? "C:\\Program Files", "GitHub CLI"), join(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "cmd"), join(process.env.USERPROFILE ?? "", ".local", "bin")]
  : ["/opt/homebrew/bin", "/usr/local/bin", join(process.env.HOME ?? "", ".local", "bin"), join(dirname(process.execPath))];

/** Finds a program. On Windows npm puts a small .cmd file in its place; what that file starts is started directly. */
export function find(name: string): Program | null {
  if (name === "node") return { file: process.execPath, first: [] };
  if (name === "npm") { const f = [join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"), join(dirname(process.execPath), "../lib/node_modules/npm/bin/npm-cli.js")].find(existsSync); if (f) return { file: process.execPath, first: [f] }; }
  for (const d of [...(process.env.PATH ?? "").split(delimiter), ...ALSO].filter(Boolean)) {
    if (!win) { const f = join(d, name); if (existsSync(f)) return { file: f, first: [] }; continue; }
    const exe = join(d, `${name}.exe`), cmd = join(d, `${name}.cmd`); if (existsSync(exe)) return { file: exe, first: [] };
    if (existsSync(cmd)) { const m = /"%(?:~dp0|dp0%)\\?([^"%]+\.(exe|js|mjs|cjs))"/i.exec(readFileSync(cmd, "utf8").replace(/"%_prog%"/g, "")), f = m && join(d, m[1]!);
      if (f && existsSync(f)) return m![2]!.toLowerCase() === "exe" ? { file: f, first: [] } : { file: process.execPath, first: [f] }; }
  }
  // Claude Code itself opened Showrunner, and is not in the PATH, as with the desktop app.
  const own = process.env.CLAUDE_CODE_EXECPATH; return name === "claude" && own && /[\\/]claude(\.exe)?$/i.test(own) && existsSync(own) ? { file: own, first: [] } : null;
}
/** A browser that can show a page in a window of its own, without tabs and address. */
export function windowed(): Program | null {
  for (const n of win ? ["chrome", "msedge"] : ["google-chrome", "google-chrome-stable", "microsoft-edge", "chromium", "chromium-browser"]) { const p = find(n); if (p) return p; }
  if (mac) for (const n of ["Google Chrome", "Microsoft Edge", "Chromium"]) if (existsSync(`/Applications/${n}.app`)) return { file: "open", first: ["-na", n, "--args"] };
  if (win) for (const n of ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"]) for (const d of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]) if (d && existsSync(join(d, n))) return { file: join(d, n), first: [] };
  return null;
}
/** The surroundings of a program we start: ours, without the marks that say "you run inside another agent". */
export const surroundings = (more: Record<string, string> = {}) => { const e = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE$|CLAUDE_PID$|CLAUDE_EFFORT$|CLAUDE_CODE_|CLAUDE_AGENT|CLAUDE_PLUGIN|SHOWRUNNER_)/i.test(k))) as Record<string, string>;
  const path = Object.keys(e).find(k => k.toUpperCase() === "PATH") ?? "PATH"; return { ...e, [path]: [e[path], ...ALSO].filter(Boolean).join(delimiter), ...more }; };
/** Runs a program to its end, without standing still meanwhile. */
export const later = (name: string, args: string[], cwd?: string, ms = 60_000, more: Record<string, string> = {}) => new Promise<{ ok: boolean; out: string }>(done => {
  const p = find(name); if (!p) return done({ ok: false, out: `${name} is not installed` });
  const c = spawn(p.file, [...p.first, ...args], { cwd, env: surroundings(more), windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: ms }); let out = "", bad = "";
  c.stdout.on("data", d => out += d); c.stderr.on("data", d => bad += d); c.on("error", e => done({ ok: false, out: e.message })); c.on("close", code => done({ ok: code === 0, out: (code === 0 ? out : out + bad).trim() }));
});
/** Ends a program with everything that it started, and nothing else. */
export function end(p: ChildProcess) { if (!p.pid || p.exitCode !== null) return; if (win) spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true }); else try { process.kill(-p.pid, "SIGTERM"); } catch { p.kill(); } }

/** Ends an agent that outlived the Showrunner which started it. A number can meanwhile belong to another program, so its command line has to name our folder. */
export function endLeft(pid: number, mark: string) {
  const said = win ? spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}').CommandLine`], { encoding: "utf8", windowsHide: true, timeout: 20_000 }).stdout : spawnSync("ps", ["-ww", "-o", "command=", "-p", String(Number(pid))], { encoding: "utf8" }).stdout;
  if (!said?.includes(mark)) return; if (win) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }); else try { process.kill(-pid, "SIGTERM"); } catch { /* gone */ }
}

/** Opens a window in which a person can answer: for a sign-in, and for what only works in a terminal. The arguments are our own fixed words. */
export function terminal(args: string[]): boolean {
  if (args.some(a => /["%^&|<>`$\r\n]/.test(a))) return false;
  const quoted = [process.execPath, ...args].map(a => `"${a}"`).join(" ");
  try {
    if (win) spawn("cmd.exe", ["/d", "/s", "/c", `start "Showrunner" ${quoted}`], { detached: true, stdio: "ignore", env: surroundings(), windowsVerbatimArguments: true }).unref();
    else if (mac) spawn("osascript", ["-e", `tell application "Terminal" to do script ${JSON.stringify(quoted.replace(/"/g, "'"))}`, "-e", 'tell application "Terminal" to activate'], { detached: true, stdio: "ignore" }).unref();
    else { const t = ["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"].find(x => find(x)); if (!t) return false; spawn(t, [...(t === "gnome-terminal" ? ["--"] : ["-e"]), process.execPath, ...args], { detached: true, stdio: "ignore", env: surroundings() }).unref(); }
    return true;
  } catch { return false; }
}

export type ToolId = "git" | "claude" | "gh";
export interface Tool { id: ToolId; name: string; why: string; needed: boolean; installed: boolean; version?: string; signedIn?: boolean; /** what a person can type instead */ install?: string; signIn?: string }
interface Known { id: ToolId; name: string; why: string; needed: boolean; install?: [string, string[]]; signIn?: string[]; signedIn?: () => Promise<boolean>; site: string }
const WINGET = (id: string): [string, string[]] => ["winget", ["install", "--exact", "--id", id, "--source", "winget"]], BREW = (id: string): [string, string[]] => ["brew", ["install", id]];
export const TOOLS: Known[] = [
  { id: "git", name: "Git", why: "Keeps each ticket on a branch of its own", needed: true, site: "https://git-scm.com/downloads", ...(win ? { install: WINGET("Git.Git") } : mac ? { install: BREW("git") } : {}) },
  { id: "claude", name: "Claude Code", why: "The agent that builds and reviews", needed: true, site: "https://claude.com/claude-code", install: ["npm", ["install", "-g", "@anthropic-ai/claude-code"]], signIn: ["auth", "login"],
    signedIn: async () => { try { return JSON.parse((await later("claude", ["auth", "status"], undefined, 20_000)).out).loggedIn === true; } catch { return false; } } },
  { id: "gh", name: "GitHub", why: "Opens pull requests. Without it everything else still works", needed: false, site: "https://cli.github.com", ...(win ? { install: WINGET("GitHub.cli") } : mac ? { install: BREW("gh") } : {}),
    signIn: ["auth", "login", "--web", "--hostname", "github.com", "--git-protocol", "https"], signedIn: async () => (await later("gh", ["auth", "status", "--hostname", "github.com"], undefined, 20_000)).ok },
];
export const look = (): Promise<Tool[]> => Promise.all(TOOLS.map(async t => { const installed = !!find(t.id), [v, signedIn] = installed ? await Promise.all([later(t.id, ["--version"], undefined, 20_000), t.signedIn?.()]) : [null, false];
  return { id: t.id, name: t.name, why: t.why, needed: t.needed, installed: installed && !!v?.ok, ...(v?.ok && { version: /\d+(?:\.\d+)+/.exec(v.out)?.[0] }), ...(t.signedIn && { signedIn: !!v?.ok && !!signedIn }), install: t.install ? [t.install[0], ...t.install[1]].join(" ") : t.site, ...(t.signIn && { signIn: [t.id, ...t.signIn].join(" ") }) }; }));
