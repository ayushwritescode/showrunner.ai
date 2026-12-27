// What the agents of every team are told: their roles, their skills and the rules, and who waits for whom. A change is written here and
// saved on GitHub under the name of whoever makes it, because the teams load it from there.
import { useState } from "react";
import { order, title } from "../../../contracts/kit.ts";
import { asRole, place as home } from "./kit-files.ts";
import { RoleForm, SkillForm } from "./KitForm.tsx";
import type { Text } from "./source.ts";
import { Icon, type Sign } from "./icons.tsx";

const GROUPS: { kind: Text["kind"]; name: string; icon: Sign; about: string }[] = [
  { kind: "role", name: "Roles", icon: "person", about: "Who works in a team" }, { kind: "skill", name: "Skills", icon: "book", about: "What they know about the products" }, { kind: "rules", name: "Rules", icon: "shield", about: "What holds for everybody" }];
const keyOf = (t: Text) => `${t.kind}/${t.id}`;
/** Headings, lists and paragraphs. Everything stays text, so nothing in it can run. */
function Body({ text }: { text: string }) {
  return <div className="reading">{text.split(/\n{2,}|\n(?=#)/).map((p, i) => { const h = /^#+\s+([^\n]*)\n?([^]*)$/.exec(p); return h ? <div key={i}><h3>{h[1]}</h3>{h[2] && <p>{h[2]}</p>}</div> : <p key={i}>{p}</p>; })}</div>;
}
export function Library({ list, pick, set }: { list: Text[] | null; pick?: string; set: (key: string) => void }) {
  if (!list) return <p className="empty">Loading…</p>;
  if (!list.length) return <p className="empty">The roles and skills have not been loaded into the store yet.</p>;
  const [form, setForm] = useState<"role" | "skill" | "change" | null>(null);
  const t = list.find(x => keyOf(x) === pick) ?? list[0]!, github = t.url?.startsWith("https://github.com/"), kit = home(list), roles = list.filter(x => x.kind === "role").map(asRole), skills = list.filter(x => x.kind === "skill");
  const crew = roles.filter(r => kit && list.some(x => x.id === r.id && x.url)), show = (kind: string, id: string) => <button key={id} className="chip" onClick={() => { setForm(null); set(`${kind}/${id}`); }}>{title(id)}</button>, after = crew.filter(r => r.needs.includes(t.id));
  const own = t.kind === "role" ? roles.find(r => r.id === t.id) : undefined, linked = crew.some(r => r.needs.length > 0);
  return <>
    {kit && <div className="kit"><button onClick={() => setForm("role")}><Icon name="person" />Add a role</button><button onClick={() => setForm("skill")}><Icon name="book" />Add a skill</button></div>}
    {linked && <section className="flow card" aria-label="Who waits for whom"><h2>Who waits for whom</h2><ol>{order(crew).map((step, i) => <li key={i}>{step.map(id => show("role", id))}</li>)}</ol><small>The orchestrator takes only the roles that a ticket needs. Those in one column work at the same time.</small></section>}
    <div className="library">
    <nav aria-label="Roles and skills">{GROUPS.map(g => { const own = list.filter(x => x.kind === g.kind); return own.length > 0 && <section key={g.kind}><h2><Icon name={g.icon} />{g.name}</h2><small>{g.about}</small>
      <ul>{own.map(x => <li key={x.id}><button aria-current={x === t ? "true" : undefined} onClick={() => { setForm(null); set(keyOf(x)); }}><b>{x.name}</b>{x.model && <small>{x.model}{x.effort && `, ${x.effort} effort`}</small>}</button></li>)}</ul></section>; })}</nav>
    {form && kit ? <article className="card" aria-label="Form">{form === "skill" ? <SkillForm kit={kit} taken={skills.map(s => s.id)} close={() => setForm(null)} /> : <RoleForm key={form + t.id} kit={kit} from={form === "change" ? own : undefined} version={t.revision} roles={crew} skills={skills} close={() => setForm(null)} />}</article>
    : <article className="card" aria-label={t.name}>
      <header><div><h2>{t.name}</h2><p>{t.about}</p></div>{own && t.job && t.url && kit ? <button onClick={() => setForm("change")}>Change</button> : t.url?.startsWith("https://") && <a className="button" href={t.url} target="_blank" rel="noreferrer"><Icon name="out" />{github ? "Change it on GitHub" : "Open"}</a>}</header>
      <dl>{t.model && <><dt>Model</dt><dd>{t.model}</dd></>}{t.effort && <><dt>Effort</dt><dd>{t.effort}</dd></>}{t.kind === "role" && <><dt>May use</dt><dd>{t.tools.length ? t.tools.join(", ") : "Everything the session may use"}</dd></>}
        {own && t.url && <><dt>Waits for</dt><dd>{own.needs.length ? own.needs.map(n => show("role", n)) : "Nobody"}</dd><dt>Before</dt><dd>{after.length ? after.map(r => show("role", r.id)) : "Nobody waits for it"}</dd><dt>Skills</dt><dd>{own.skills.length ? own.skills.map(s => show("skill", s)) : "It opens the ones that fit the work"}</dd></>}
        <dt>As of</dt><dd>{new Date(t.updated_at).toLocaleDateString()}{t.revision && `, version ${t.revision.slice(0, 7)}`}</dd></dl>
      <Body text={t.body} />
      <p className="empty">The teams load this from GitHub. A change counts for tickets that start after it was saved there, and shows here after the next load.</p>
    </article>}</div></>;
}
