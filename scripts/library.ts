// Writes the SQL that shows the roles, skills and rules on the dashboard. It reads the same files that the sessions load:
//   node scripts/library.ts <org> <folder with agents/ and skills/> <text that starts a session> [address for changes] > library.sql
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parse, readRole, title, wrong, type Role } from "../contracts/kit.ts";
import { redactText } from "../contracts/redact.ts";

const [org, kit, start, edit] = process.argv.slice(2);
if (!org || !kit || !start) { console.error("Give the organisation, the folder and the file with the start text"); process.exit(1); }
/** The page names a version, so what it shows has to be committed. */
function version(folder: string, what: string) {
  const git = (...a: string[]) => execFileSync("git", ["-C", folder, ...a], { encoding: "utf8" }).trim();
  if (git("status", "--porcelain", "--", what)) { console.error(`${folder}/${what} has changes that are not committed. Commit them first`); process.exit(1); }
  return git("log", "-1", "--format=%H", "--", what);
}
const revision = version(kit, "."), startVersion = version(dirname(start), basename(start)), rows: Record<string, unknown>[] = [];
const words = title;
const role = (id: string, about: string) => ({ kind: "role", id, name: words(id), about });
const parsed = (file: string) => { const p = parse(readFileSync(file, "utf8")); if (!p) throw new Error(`${file} has no head`); return p; };
const text = readFileSync(start, "utf8").replace(/\r/g, ""), at = text.search(/^RULES OF THIS TEAM/m);
rows.push({ ...role("orchestrator", "The session itself: takes the ticket, builds or has it built, calls the reviewers and hands the work in. This is the text for the automatic start"), body: (at < 0 ? text : text.slice(0, at)).trim(), revision: startVersion });
const skills = existsSync(join(kit, "skills")) ? readdirSync(join(kit, "skills")).sort() : [];
const roles = readdirSync(join(kit, "agents")).filter(f => f.endsWith(".md")).sort().map(f => { const r = readRole(f.slice(0, -3), readFileSync(join(kit, "agents", f), "utf8")); if (!r) throw new Error(`The head of ${f} cannot be read. A sentence with a colon needs quotes`); return r; });
for (const r of roles as Role[]) {
  const no = wrong(r, roles, skills); if (no.length) throw new Error(`${r.id}: ${no.join(". ")}`);
  if (redactText(r.body) !== r.body) throw new Error(`${r.id}: a part of its text looks like a secret and would be masked on the page, and then lost with the next change there. Say it in other words`);
  const { about, ...rest } = r; rows.push({ ...rest, ...role(r.id, about), url: edit && `${edit}/agents/${r.id}.md` });
}
for (const d of skills) {
  const { head, body } = parsed(join(kit, "skills", d, "SKILL.md"));
  const more = readdirSync(join(kit, "skills", d)).filter(f => f.endsWith(".md") && f !== "SKILL.md").sort().map(f => `# ${f}\n${readFileSync(join(kit, "skills", d, f), "utf8").replace(/\r/g, "").trim()}`);
  rows.push({ kind: "skill", id: d, name: /^# (.+)$/m.exec(body)?.[1] ?? words(d), about: head.description ?? "", body: [body.replace(/^# .+\n+/, ""), ...more].join("\n\n"), url: edit && `${edit}/skills/${d}/SKILL.md` });
}
if (at >= 0) rows.push({ kind: "rules", id: "rules", name: "Rules", about: "They go before everything else in a session. Part of the text for the automatic start", body: text.slice(at).replace(/^.*\n/, "").trim(), revision: startVersion });
const list = rows.map((r, place) => ({ ...r, body: redactText(String(r.body)), tools: r.tools ?? [], needs: r.needs ?? [], skills: r.skills ?? [], revision: r.revision ?? revision, place })), json = JSON.stringify(list);
if (json.includes("$library$")) throw new Error("The text contains the mark that ends it");
const org_ = `'${org.replace(/'/g, "''")}'`;
console.log(`-- Made by scripts/library.ts from version ${revision}. Replaces the roles, skills and rules of one organisation.
begin;
delete from public.library where org = ${org_};
insert into public.library (org, kind, id, name, about, job, model, effort, tools, needs, skills, body, url, revision, place)
  select ${org_}, x.kind, x.id, x.name, x.about, x.job, x.model, x.effort, x.tools, x.needs, x.skills, x.body, x.url, x.revision, x.place
  from jsonb_to_recordset($library$${json}$library$) as x(kind text, id text, name text, about text, job text, model text, effort text, tools text[], needs text[], skills text[], body text, url text, revision text, place int);
commit;`);
