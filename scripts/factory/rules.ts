// Code rules that fail by themselves. They look only at lines the ticket adds against its base, so old code never fails.
// An exception is a comment "rule-ok: <why>" on the line or the one above, which the reviewer sees. A finding names the place, never the text.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

interface Rule { name: string; only?: RegExp; find: RegExp; unless?: RegExp }
const CODE = /\.(cs|razor|cshtml|ts|tsx|js|jsx|py)$/i;
const RULES: Rule[] = [
  { name: "no-new-secret", unless: /\b(example|dummy|placeholder|changeme)\b|\$\{|<[^>]*>|\*{3}/i,
    find: /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(AKIA|ASIA)[0-9A-Z]{16}\b|\b(gh[pousr]_|github_pat_|sk_live_|rk_live_|sk-ant-|xox[abprs]-|glpat-)[A-Za-z0-9_-]{16,}|\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|:\/\/[^\s/:@"'{}$]+:[^\s@"'{}$]{3,}@|(password|passwd|pwd|secret|api[-_]?key|access[-_]?key|client[-_]?secret|signing[-_]?key|token)["']?\s*[:=]\s*@?["'][^"'\s{}]{8,}["']|[;"'](password|pwd)=[^;"'{}\s]{3,}[;"']/gi },
  // A string with SQL in capitals that takes a value in by interpolation or "+". In small letters too, every "could not delete from" would
  // count.
  { name: "no-sql-from-strings", only: CODE,
    find: /^(?=.*["'`][^"'`]*\b(SELECT\b[^"'`]*\bFROM|INSERT\s+INTO|UPDATE\s+[\w.[\]]+\s+SET|DELETE\s+FROM|WHERE\s+[\w.[\]]+\s*(=|LIKE\b|IN\b)))(?=.*((\$@?|@\$|\bf)("[^"]*\{|'[^']*\{)|`[^`]*\$\{|["']\s*\+\s*[A-Za-z_(]|[\w)\]]\s*\+\s*["'])).*$/gm },
  // Empty, or catching everything with only a comment. A comment on a named exception is taken as deliberate.
  { name: "no-silent-catch", only: CODE,
    find: /\bcatch\b\s*(\([^)]*\))?\s*(when\s*\([^)]*\)\s*)?\{\s*\}|\bcatch\b\s*(\(\s*(System\.)?Exception(\s+\w+)?\s*\))?\s*\{(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*\}|\.catch\(\s*(\(\s*\w*\s*\)|\w+)\s*=>\s*\{\s*\}\s*\)|^[ \t]*except\b[^\n:]*:[ \t]*(#[^\n]*)?(\n[ \t]*(#[^\n]*)?)*pass\b/gm },
  { name: "no-async-void", only: /\.(cs|razor)$/i, find: /\basync\s+void\s+\w+\s*(<[^>]*>)?\s*\((?![^)]*(\bsender\b|EventArgs))[^)]*\)/g },
];
// The factory's own files are guarded already; the rest is made by a tool.
const OURS = /^(factory|scripts\/factory)\/|(^|\/)(wwwroot\/lib\/|dist\/|package-lock\.json$|[^/]+\.min\.(js|css)$)/;

/** The lines each file gains against the base, counted from 1. Uncommitted and new files count too. */
function added(base: string): Map<string, { has: (n: number) => boolean }> {
  const git = (...a: string[]) => execFileSync("git", ["-c", "core.quotepath=false", ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
  let from = "";
  for (const ref of [`refs/remotes/origin/${base}`, `refs/heads/${base}`]) try { from ||= git("merge-base", "HEAD", ref).trim(); } catch { /* the next name */ }
  if (!from) throw new Error(`The base "${base}" is not here, so the rules cannot tell what is new. Fetch it with its history`);
  const out = new Map<string, Set<number>>(), whole = new Map<string, { has: () => boolean }>(); let file = "", head = false;
  for (const l of git("diff", "--no-color", "--no-ext-diff", "--no-textconv", "--text", "--find-renames", "--src-prefix=a/", "--dst-prefix=b/", "-U0", from, "--").split("\n")) {
    // "+++" names a file only between "diff" and the first change; later it is an added line that begins with "++".
    if (l.startsWith("diff --git ")) { head = true; file = ""; }
    if (head && l.startsWith("+++ b/")) file = l.slice(6).replace(/\t?\r?$/, "");
    if (l.startsWith("@@ ")) head = false;
    const h = file && /^@@ .* \+(\d+)(?:,(\d+))? @@/.exec(l); if (!h) continue;
    const set = out.get(file) ?? new Set<number>(); out.set(file, set);
    for (let n = 0; n < Number(h[2] ?? 1); n++) set.add(Number(h[1]) + n);
  }
  for (const f of git("ls-files", "--others", "--exclude-standard").split("\n").filter(Boolean)) whole.set(f, { has: () => true });
  return new Map<string, { has: (n: number) => boolean }>([...out, ...whole]);
}

/** One entry per rule, also when nothing applies, with the places that break it. sqlBuilders: files, or the ends of their paths, that build SQL on purpose. */
export function check(base: string, sqlBuilders: string[] = []): { name: string; places: string[] }[] {
  const found = RULES.map(r => ({ name: r.name, places: [] as string[] }));
  for (const [file, lines] of added(base)) {
    if (OURS.test(file)) continue;
    let bytes: Buffer; try { bytes = readFileSync(file); } catch { continue; /* removed again */ }
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
    let text = bytes.toString(wide ? "utf16le" : "utf8");
    if (text.includes("\0") && !CODE.test(file)) continue; // a picture or another binary file
    text = text.replace(/\r\n/g, "\n"); const all = text.split("\n");
    RULES.forEach((r, i) => {
      if (r.only && !r.only.test(file) || (r.name === "no-sql-from-strings" && sqlBuilders.some(b => file === b || file.endsWith(`/${b}`)))) return;
      for (const m of text.matchAll(r.find)) {
        const first = text.slice(0, m.index).split("\n").length, last = first + m[0].split("\n").length - 1;
        let hit = 0; for (let n = first; n <= last && !hit; n++) if (lines.has(n)) hit = n;
        if (!hit || r.unless?.test(m[0]) || /(\/\/|\/\*|@\*|<!--|#)[ \t]*rule-ok:[ \t]*[A-Za-z]{3}/.test(all.slice(Math.max(0, first - 2), last).join("\n"))) continue;
        found[i]!.places.push(`${file}:${hit}`);
      }
    });
  }
  return found;
}

/** The result as a test report, so that it counts like every other required test. */
export function report(found: { name: string; places: string[] }[]): string {
  const safe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return `<testsuites><testsuite name="rules">${found.map(r => r.places.length ? `<testcase name="rules.${r.name}"><failure message="${safe(r.places.join(", "))}"/></testcase>` : `<testcase name="rules.${r.name}"/>`).join("")}</testsuite></testsuites>\n`;
}
