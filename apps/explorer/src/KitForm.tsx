// Forms for a role and a skill. They check what was written, make the file and hand it to GitHub, where whoever fills them in saves it
// with their own sign-in. So the page needs no key, and only people who may change the repository can change what agents are told.
import { useState, type ReactNode } from "react";
import { EFFORTS, LOOKS, MODELS, RUNS, slug, title, wrong, writeRole, writeSkill, type Job, type Role } from "../../../contracts/kit.ts";
import { handover, type Kit } from "./kit-files.ts";
import type { Text } from "./source.ts";

const JOB: Record<Job, string> = { plans: "Plans or looks into something", judges: "Judges the work", builds: "Writes the change" };

function Save({ kit, path, text, exists, version, no, close }: { version?: string | null; kit: Kit; path: string; text: string; exists: boolean; no: string[]; close: () => void }) {
  const [tried, setTried] = useState(false), [note, setNote] = useState(""), to = handover(kit, path, text, exists);
  const go = async () => {
    setTried(true); if (no.length) return;
    let copied = !to.paste; if (to.paste) try { await navigator.clipboard.writeText(text); copied = true; } catch { /* then it is copied by hand from below */ }
    window.open(to.url, "_blank", "noopener"); setNote(!copied ? "Copy the file below, replace everything on the GitHub page with it, and save it there." : to.paste ? "The file is copied. On the GitHub page, replace everything with it and save it there." : "The file is filled in on the GitHub page. Save it there.");
  };
  return <>
    {tried && no.length > 0 && <ul className="wrong" role="alert">{no.map(n => <li key={n}>{n}</li>)}</ul>}
    {exists && <p className="empty">This form was made from version {version?.slice(0, 7) ?? "unknown"}. <a href={`${kit.repo}/commits/${kit.branch}/${kit.folder}${path}`} target="_blank" rel="noreferrer">See on GitHub</a> whether the file was changed since. If it was, do not replace it: change it there by hand.</p>}
    <p className="kit"><button className="main" onClick={() => void go()}>Go on to GitHub</button><button className="quiet" onClick={close}>Cancel</button></p>
    {note && <p role="status">{note} Tickets that start afterwards work with it.</p>}
    <details><summary>The file</summary><pre>{text}</pre></details></>;
}
const Row = ({ name, hint, children }: { name: string; hint?: string; children: ReactNode }) => <label className="field"><b>{name}</b>{hint && <small>{hint}</small>}{children}</label>;
function Many({ name, hint, all, on, set }: { name: string; hint: string; all: { id: string; name: string }[]; on: string[]; set: (l: string[]) => void }) {
  return <fieldset className="field"><legend>{name}</legend><small>{hint}</small>{all.map(x => <label key={x.id} className="tick"><input type="checkbox" checked={on.includes(x.id)} onChange={e => set(e.target.checked ? [...on, x.id] : on.filter(i => i !== x.id))} />{x.name}</label>)}</fieldset>;
}

export function RoleForm({ kit, from, version, roles, skills, close }: { version?: string | null; kit: Kit; from?: Role; roles: Role[]; skills: Text[]; close: () => void }) {
  const [name, setName] = useState(from ? title(from.id) : ""), [r, setR] = useState<Role>(from ?? { id: "", about: "", job: "judges", model: "sonnet", effort: "high", tools: LOOKS, needs: [], skills: [], body: "" });
  const put = (p: Partial<Role>) => setR({ ...r, ...p }), role = { ...r, id: from?.id ?? slug(name) }, no = wrong(role, roles, skills.map(s => s.id));
  if (!from && roles.some(x => x.id === role.id)) no.push("There is a role with this name already. Open it and choose Change");
  const looks = r.tools.length > 0 && !r.tools.includes("Bash");
  return <form onSubmit={e => e.preventDefault()}><h2>{from ? `Change ${title(from.id)}` : "Add a role"}</h2>
    {!from && <Row name="Name" hint="Whoever judges the work needs Reviewer, Quality or Architect in the name"><input value={name} onChange={e => setName(e.target.value)} /></Row>}
    <Row name="What it does" hint="One line. The orchestrator chooses by it, so say when it is needed"><input value={r.about} onChange={e => put({ about: e.target.value })} /></Row>
    {r.job !== "builds" && <><Row name="Its job"><select value={r.job} onChange={e => put({ job: e.target.value as Job })}>{(["plans", "judges"] as Job[]).map(j => <option key={j} value={j}>{JOB[j]}</option>)}</select></Row>
      <Row name="May use" hint="Neither can change code or push"><select value={looks ? "looks" : "runs"} onChange={e => put({ tools: e.target.value === "looks" ? LOOKS : RUNS })}><option value="looks">Reading and searching</option><option value="runs">Also running commands and the app</option></select></Row></>}
    <Row name="Model"><select value={r.model ?? ""} onChange={e => put({ model: e.target.value || undefined })}><option value="">The orchestrator chooses</option>{MODELS.map(m => <option key={m}>{m}</option>)}</select></Row>
    <Row name="Effort"><select value={r.effort ?? ""} onChange={e => put({ effort: e.target.value || undefined })}><option value="">The orchestrator chooses</option>{EFFORTS.map(m => <option key={m}>{m}</option>)}</select></Row>
    <Many name="Waits for" hint="It starts after these, when a ticket needs them" all={roles.filter(x => x.id !== role.id).map(x => ({ id: x.id, name: title(x.id) }))} on={r.needs} set={needs => put({ needs })} />
    <Many name="Skills" hint="It gets these from the start. The others it opens when they fit" all={skills} on={r.skills} set={s => put({ skills: s })} />
    <Row name="Instructions" hint="What it judges or plans, what it must not do, and what its answer has to contain"><textarea rows={14} value={r.body} onChange={e => put({ body: e.target.value })} /></Row>
    <Save kit={kit} path={`agents/${role.id || "name"}.md`} text={writeRole(role)} exists={!!from} version={version} no={no} close={close} /></form>;
}
export function SkillForm({ kit, taken, close }: { kit: Kit; taken: string[]; close: () => void }) {
  const [name, setName] = useState(""), [about, setAbout] = useState(""), [body, setBody] = useState(""), id = slug(name), no: string[] = [];
  if (!/^[a-z][a-z0-9-]{2,50}$/.test(id)) no.push("The name needs at least three letters"); if (taken.includes(id)) no.push("There is a skill with this name already");
  if (!about.trim() || /[\r\n]/.test(about)) no.push("Say in one line when an agent should read it"); if (body.trim().length < 20) no.push("The text is missing");
  return <form onSubmit={e => e.preventDefault()}><h2>Add a skill</h2>
    <Row name="Name"><input value={name} onChange={e => setName(e.target.value)} /></Row>
    <Row name="When to read it" hint="One line. Agents see only this until they open the skill"><input value={about} onChange={e => setAbout(e.target.value)} /></Row>
    <Row name="Text" hint="Facts and ways of working. No passwords, keys or customer data"><textarea rows={16} value={body} onChange={e => setBody(e.target.value)} /></Row>
    <Save kit={kit} path={`skills/${id || "name"}/SKILL.md`} text={writeSkill({ id, name: name.trim(), about, body })} exists={false} no={no} close={close} /></form>;
}
