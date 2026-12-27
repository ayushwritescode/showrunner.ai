// The files that say who works in a team and what they know. The page, the set-up of a machine and the library all read them with these rules,
// so a file that somebody changed on GitHub by hand is held to the same.
import { judges } from "./roles.ts";

export const JOBS = ["plans", "builds", "judges"] as const;
export type Job = (typeof JOBS)[number];
export const LOOKS = ["Read", "Grep", "Glob"], RUNS = [...LOOKS, "Bash"];
export const MODELS = ["opus", "sonnet", "haiku"], EFFORTS = ["low", "medium", "high"];
/** needs: the roles whose result this one waits for. No tools means everything the session may use. */
export interface Role { id: string; about: string; job: Job; model?: string; effort?: string; tools: string[]; needs: string[]; skills: string[]; body: string }

export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
/** Names that a file name cannot spell. */
const SPELT: Record<string, string> = { "reviewer-tester": "Reviewer/Tester", dba: "DBA", "infra-aws": "Infra/AWS" };
export const title = (id: string) => SPELT[id] ?? id.split("-").map(w => w.slice(0, 1).toUpperCase() + w.slice(1)).join(" ");
const list = (s?: string) => (s ?? "").replace(/^\[(.*)\]$/, "$1").split(",").map(x => x.trim()).filter(Boolean);
/** Claude skips a whole file without a word when its head is no valid YAML, and a colon in a sentence is enough. So such a value gets quotes. */
const quoted = (v: string) => (/^[A-Za-z0-9]/.test(v) && !/: |:$| #|"/.test(v) ? v : JSON.stringify(v));
const plain = (v: string) => { if (/^".*"$/.test(v)) try { return String(JSON.parse(v)); } catch { /* taken as it stands */ } return v; };
/** The head of a file, `key: value` lines and lists of `- value` lines, and the text below it. bad: the line that Claude could not read. */
export function parse(text: string): { head: Record<string, string>; body: string; bad?: string } | null {
  const m = /^---\r?\n([^]*?)\r?\n---\r?\n([^]*)$/.exec(text); if (!m) return null;
  const head: Record<string, string> = {}; let last = "", bad: string | undefined;
  for (const l of m[1]!.split(/\r?\n/)) {
    const k = /^(\w[\w-]*):\s*(.*)$/.exec(l), item = /^\s*-\s+(.+)$/.exec(l);
    if (k) { last = k[1]!; head[last] = plain(k[2]!.trim()); if (/^[^"'\[{].*(: |:$)/.test(k[2]!.trim())) bad ??= l; } else if (item && last) head[last] = [head[last], plain(item[1]!.trim())].filter(Boolean).join(", ");
  }
  return { head, body: m[2]!.replace(/\r/g, "").trim(), ...(bad && { bad }) };
}
export function readRole(id: string, text: string): Role | null {
  const p = parse(text); if (!p || p.bad) return null; const h = p.head;
  return { id, about: h.description ?? "", job: (h.job as Job) ?? (judges(id) ? "judges" : writes(id) ? "builds" : "plans"), model: h.model, effort: h.effort, tools: list(h.tools), needs: list(h.needs), skills: list(h.skills), body: p.body };
}
export const writeRole = (r: Role) => `${["---", `name: ${r.id}`, `description: ${quoted(r.about)}`, `job: ${r.job}`, r.tools.length && `tools: ${r.tools.join(", ")}`, r.model && `model: ${r.model}`, r.effort && `effort: ${r.effort}`,
  r.needs.length && `needs: ${r.needs.join(", ")}`, r.skills.length && `skills:\n${r.skills.map(s => `  - ${s}`).join("\n")}`, "---"].filter(Boolean).join("\n")}\n${r.body.trim()}\n`;
export const writeSkill = (s: { id: string; name: string; about: string; body: string }) => `---\nname: ${s.id}\ndescription: ${quoted(s.about)}\n---\n# ${s.name}\n\n${s.body.trim()}\n`;
/** The one role that may push besides the session itself. */
export const writes = (id: string) => /^(builder|principal-software-engineer)$/.test(id);

/** What makes this role unsafe or useless on its own. Such a role is not installed. */
export function unfit(r: Role): string[] {
  const no: string[] = [];
  if (!/^[a-z][a-z0-9-]{2,50}$/.test(r.id)) no.push("The name needs at least three letters, and only letters, digits and spaces");
  if ([r.about, r.model ?? "", r.effort ?? "", ...r.tools, ...r.needs, ...r.skills].some(x => /[\r\n]/.test(x))) no.push("What it does has to be one line");
  if (!r.about.trim()) no.push("Say in one line what it does: the orchestrator chooses by that");
  if (r.about.length > 400) no.push("What it does is longer than 400 characters");
  if (r.body.trim().length < 20) no.push("The instructions are missing");
  if (!JOBS.includes(r.job)) no.push(`The job has to be one of: ${JOBS.join(", ")}`);
  if (r.job === "judges" && !judges(r.id)) no.push("Whoever judges the work needs Reviewer, Quality or Architect in the name: the rules for reviewers go by it");
  if (r.job !== "judges" && judges(r.id)) no.push("Reviewer, Quality and Architect in a name are only for roles that judge the work");
  if (r.job === "builds" && !writes(r.id)) no.push("There is one writer in a team, the Builder. Change that role instead of adding a second one");
  if (r.job !== "builds" && !r.tools.length) no.push("Without a list of tools it may use everything. Choose what it may use");
  if (r.job !== "builds" && r.tools.some(t => /^(Write|Edit|NotebookEdit|Agent|Task)\b|^\*$/.test(t))) no.push("Only the writer may change files or start others");
  if (r.model && !MODELS.includes(r.model)) no.push(`The model has to be one of: ${MODELS.join(", ")}`);
  if (r.effort && !EFFORTS.includes(r.effort)) no.push(`The effort has to be one of: ${EFFORTS.join(", ")}`);
  return no;
}
/** What it names and nobody has, or a circle. A machine only warns of these: a renamed skill must not cost a team its reviewer. */
export function loose(r: Role, others: Role[], skills?: string[]): string[] {
  const no: string[] = [], all = new Map([...others.filter(o => o.id !== r.id), r].map(x => [x.id, x]));
  for (const n of r.needs) if (!all.has(n)) no.push(`It waits for "${n}", and there is no such role`);
  if (skills) for (const s of r.skills) if (!skills.includes(s)) no.push(`There is no skill "${s}"`);
  const walk = (id: string, seen: string[]): string[] | null => { if (seen.includes(id)) return [...seen.slice(seen.indexOf(id)), id]; for (const n of all.get(id)?.needs ?? []) { const c = walk(n, [...seen, id]); if (c) return c; } return null; };
  const circle = walk(r.id, []); if (circle) no.push(`They would wait for each other: ${circle.map(title).join(" → ")}`);
  return no;
}
/** Everything that is wrong with this role next to the others, in words for whoever wrote it. */
export const wrong = (r: Role, others: Role[], skills?: string[]) => [...unfit(r), ...loose(r, others, skills)];
/** Who can work at the same time, from first to last. */
export function order(roles: { id: string; needs: string[] }[]): string[][] {
  const out: string[][] = [], left = new Map(roles.map(r => [r.id, r.needs.filter(n => roles.some(x => x.id === n))]));
  while (left.size) { const now = [...left].filter(([, n]) => n.every(x => !left.has(x))).map(([id]) => id); if (!now.length) { out.push([...left.keys()]); break; } out.push(now); now.forEach(id => left.delete(id)); }
  return out;
}
