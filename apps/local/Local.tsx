// What only the dashboard on a developer's own computer has: set-up, and the agent's own words.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Summary } from "../explorer/src/source.ts";
import { Brand, Icon } from "../explorer/src/icons.tsx";
import { Prose } from "../explorer/src/Parts.tsx";
import { call, on } from "./source.ts";

interface Project { id: string; name: string; folder: string; base: string; github?: string; settings?: string[]; how?: string; own?: boolean }
interface Offer { name: string; live: boolean }
interface Tool { id: string; name: string; why: string; needed: boolean; installed: boolean; version?: string; signedIn?: boolean; install?: string; signIn?: string }
interface State { projects: Project[]; here?: string; tools: Tool[]; installing: { id: string; name: string; failed?: string } | null; busy: string[]; ready: boolean }
interface More { text: string; where: "here" | "cloud"; branch: string; folder: string | null; said: string | null; missing: string[]; request: string | null; pull: string | null; github: boolean; output: string[]; waits: boolean }

function useLocal() {
  const [s, set] = useState<State | null>(null), [no, setNo] = useState("");
  const load = useCallback(() => void call<State>("state").then(v => { set(v); setNo(""); }, e => setNo(e.message)), []);
  useEffect(() => { load(); return on("state", load); }, [load]);
  return { s, no };
}
/** Runs one request; its button waits meanwhile, and what went wrong stands beside it. */
function useAct() {
  const [busy, setBusy] = useState(""), [no, setNo] = useState("");
  const act = async (name: string, f: () => Promise<unknown>) => { setBusy(name); setNo(""); try { await f(); } catch (e) { setNo((e as Error).message); } setBusy(""); };
  return { busy, no, act };
}
const Wrong = ({ children }: { children: ReactNode }) => <p role="alert" className="bad">{children}</p>;

/** The question which settings files may go into each ticket's copy. `null` as an answer: nothing is chosen yet. */
function Files({ offers, value, put }: { offers: Offer[]; value: string[] | null; put: (v: string[] | null) => void }) {
  const all = value ?? [];
  return <fieldset className="field"><legend>May these settings files go into the agent's copy?</legend>
    <p><small>Git leaves them out, so the app may not start in the copy without them. The agent can read what is in them, also passwords and keys, and what it reads goes to Claude: choose only files for development. This question comes once for each project.</small></p>
    {offers.map(o => <label className="tick" key={o.name}><input type="checkbox" checked={all.includes(o.name)} onChange={e => put(e.target.checked ? [...all, o.name] : all.filter(n => n !== o.name))} /><span><code>{o.name}</code>{o.live && <b> looks like a live system</b>}</span></label>)}
    <label className="tick"><input type="checkbox" checked={value !== null && !value.length} onChange={e => put(e.target.checked ? [] : null)} />None of them</label></fieldset>;
}
/** What Showrunner knows about one project, and the developer can change. */
function About({ p }: { p: Project }) {
  const { busy, no, act } = useAct(), [offers, setOffers] = useState<Offer[] | null>(null), [files, setFiles] = useState<string[] | null>(p.settings ?? null), [how, setHow] = useState(p.how ?? "");
  useEffect(() => setHow(p.how ?? ""), [p.how]);
  return <details onToggle={e => { if (e.currentTarget.open && !offers) void act("look", async () => setOffers(await call<Offer[]>("settings", { project: p.id }))); }}><summary>Settings files and notes</summary>
    {offers && (offers.length ? <><Files offers={offers} value={files} put={setFiles} /><p><button disabled={!!busy || !files} onClick={() => void act("files", () => call("settings", { project: p.id, files: files!.filter(f => offers.some(o => o.name === f)) }))}>Save the choice</button></p></> : <p><small>No settings file was found that Git leaves out.</small></p>)}
    <label>How it is installed, started and tested<textarea rows={5} value={how} maxLength={4000} onChange={e => setHow(e.target.value)} placeholder="The first ticket that gets to the end writes this down. You can also do it yourself. No passwords here" /></label>
    {p.own && <p><small>You wrote these notes, so no ticket changes them. Empty them, and the next ticket writes them anew.</small></p>}
    <p><button disabled={!!busy || how === (p.how ?? "")} onClick={() => void act("how", () => call("how", { project: p.id, how }))}>Save the notes</button></p>{no && <Wrong>{no}</Wrong>}</details>;
}

export function SetUp() {
  const { s, no } = useLocal(), { busy, no: wrong, act } = useAct(), [folder, setFolder] = useState("");
  if (!s) return no ? <Wrong>{no}</Wrong> : <p className="empty">Looking at this computer…</p>;
  const missing = s.tools.filter(t => !t.installed), run = s.installing && !s.installing.failed;
  return <div className="local">
    <section className="card"><h2>Programs</h2>
      {!s.tools.length ? <p>Looking at this computer…</p> : <ul className="tools-list">{s.tools.map(t => { const ok = t.installed && t.signedIn !== false; return <li key={t.id} className={ok ? "ok" : t.needed ? "needs" : ""}>
        <Icon name={ok ? "check" : "wait"} /><div><b>{t.name}</b>{!t.needed && <span className="chip">optional</span>}<small>{t.why}</small>
          <small>{!t.installed ? s.installing?.id === t.id && run ? "Is being installed. This can take a few minutes" : "Not installed" : t.signedIn === false ? "Installed, not signed in" : `Ready${t.version ? `, version ${t.version}` : ""}`}</small></div>
        {t.installed && t.signedIn === false && <button className={t.needed ? "main" : ""} disabled={!!busy} onClick={() => void act(t.id, () => call("sign-in", { id: t.id }))}>Sign in</button>}</li>; })}</ul>}
      {missing.length > 0 && <p><button className="main" disabled={!!run || !!busy} onClick={() => void act("setup", () => call("setup", { all: true }))}>{run ? `Installing ${s.installing!.name}…` : "Install what is missing"}</button></p>}
      {missing.length > 0 && <p><small>This runs {missing.map(t => t.install).filter(Boolean).join(", then ")}. Windows may ask you to agree.</small></p>}
      {s.installing?.failed && <Wrong>{s.installing.failed}</Wrong>}
      <p><small>You sign in at the service itself, in a window that opens. Showrunner never sees a password.</small> <button className="inline" onClick={() => void act("look", () => call("look"))}>Look again</button></p></section>
    <section className="card"><h2>Projects</h2>
      {s.projects.length ? <ul className="tools-list">{s.projects.map(p => <li key={p.id} className="ok"><Icon name="check" /><div><b>{p.name}</b><small>{p.folder}</small><small>Tickets start from {p.base}{p.github ? `, on GitHub as ${p.github}` : ", not on GitHub"}</small><About p={p} /></div><button onClick={() => void act("drop", () => call("drop-project", { id: p.id }))}>Take out</button></li>)}</ul> : <p>Which code should tickets be built in? Your own folder stays untouched: each ticket gets a copy and a branch of its own.</p>}
      <form className="line" onSubmit={e => { e.preventDefault(); void act("project", async () => { await call("project", { folder }); setFolder(""); }); }}>
        <label className="grow">Folder of a Git repository<input value={folder} onChange={e => setFolder(e.target.value)} placeholder="Its full path" required /></label><button className={s.projects.length ? "" : "main"} disabled={!!busy}>Add</button></form></section>
    <section className="card"><h2>Stop</h2><p>Showrunner goes on running on this computer until you stop it. An agent at work is then put on hold, and can go on at the next start.</p>
      <p><button disabled={!!busy} onClick={() => void act("quit", () => call("quit"))}>Stop Showrunner</button></p></section>
    {wrong && <Wrong>{wrong}</Wrong>}
  </div>;
}

/** One button for whatever is still missing. Nothing is shown of what is there already. */
function Missing({ s }: { s: State }) {
  const { busy, no, act } = useAct(), l = s.tools.filter(t => t.needed && (!t.installed || t.signedIn === false)), away = l.filter(t => !t.installed), run = s.installing && !s.installing.failed;
  return <section className="card"><h2>{away.length ? "One thing first" : "Sign in once"}</h2>
    {l.map(t => <p key={t.id}><b>{t.name}</b> {t.installed ? "is here, but you are not signed in." : "is missing."} {t.why}.</p>)}
    <p><button className="main" disabled={!!run || !!busy} onClick={() => void act("setup", () => call("setup"))}>{run ? `Installing ${s.installing!.name}…` : away.length ? `Install ${away.map(t => t.name).join(" and ")}${l.some(t => t.signIn) ? " and sign in" : ""}` : "Sign in"}</button></p>
    <p><small>{away.length > 0 && <>This runs {away.map(t => t.install).filter(Boolean).join(", then ")}. Windows may ask you to agree. </>}You sign in at the service itself, in a window that opens. Showrunner never sees a password.</small> <button className="inline" onClick={() => void act("look", () => call("look"))}>Look again</button></p>
    {s.installing?.failed && <Wrong>{s.installing.failed}</Wrong>}{no && <Wrong>{no}</Wrong>}</section>;
}
/** Which code? Asked only when Showrunner was not started inside a repository. */
function Which() {
  const { busy, no, act } = useAct(), [folder, setFolder] = useState(""), [known, setKnown] = useState<string[]>([]); useEffect(() => { void call<string[]>("folders").then(setKnown, () => {}); }, []);
  const add = (f: string) => act("project", () => call("project", { folder: f }));
  return <section className="card"><h2>Which code?</h2><p>Your own folder stays as it is: each ticket gets a copy and a branch of its own.</p>
    {known.length > 0 && <label>Where you used Claude Code before<select value="" disabled={!!busy} onChange={e => void add(e.target.value)}><option value="" disabled>Choose a folder</option>{known.map(f => <option key={f} value={f}>{f}</option>)}</select></label>}
    <form className="line" onSubmit={e => { e.preventDefault(); void add(folder); }}><label className="grow">{known.length ? "Or another folder" : "Folder of a Git repository"}<input value={folder} onChange={e => setFolder(e.target.value)} placeholder="Its full path" required /></label><button className={known.length ? "" : "main"} disabled={!!busy}>Use it</button></form>{no && <Wrong>{no}</Wrong>}</section>;
}
/** Which settings files may go along? Once for each project, and only when there are any. */
function Ask({ p, offers }: { p: Project; offers: Offer[] }) {
  const { busy, no, act } = useAct(), [files, setFiles] = useState<string[] | null>(null);
  return <section className="card"><h2>One question about {p.name}</h2><Files offers={offers} value={files} put={setFiles} />
    <p><button className="main" disabled={!!busy || !files} onClick={() => void act("files", () => call("settings", { project: p.id, files }))}>Save</button></p>{no && <Wrong>{no}</Wrong>}</section>;
}
const Say = () => <p>Go back to Claude Code and say there what you want: <code>/showrunner</code> and your words.</p>;
interface Begin { project: Project | null; files: Offer[]; needs: ("programs" | "code" | "files")[] }
/** Until set-up is done the window shows only what is missing. Tickets are made in the conversation, not here. */
export function Door({ children }: { children: ReactNode }) {
  const { s, no } = useLocal(), [b, set] = useState<Begin | null>(null), [wrong, setWrong] = useState(""), [was, setWas] = useState(false), [inside, setInside] = useState(false);
  useEffect(() => { if (s && !inside) void call<Begin>("begin").then(v => { set(v); setWrong(""); if (v.needs.length) setWas(true); }, e => setWrong(e.message)); }, [s, inside]);
  if (inside || (b && !b.needs.length && !was)) return <>{children}</>;
  const need = b?.needs[0];
  return <main className="page"><header className="top"><div><h1>{b && !need ? "Set-up is done" : "Set up Showrunner"}</h1>{need && <p>Only what is missing. You do this once</p>}</div></header><div className="local">
    {!s || !b ? no || wrong ? <Wrong>{no || wrong}</Wrong> : <p className="empty">Looking at this computer…</p> : need === "programs" ? <Missing s={s} /> : need === "code" ? <Which /> : need === "files" ? <Ask key={b.project!.id} p={b.project!} offers={b.files} />
      : <section className="card"><p>You can close this window. What you already asked for begins now. For the next ticket, say in Claude Code <code>/showrunner</code> and what you want.</p><p>Claude tells you in the conversation when a ticket is ready or has a question.</p><p><button onClick={() => setInside(true)}>Look at the dashboard</button></p></section>}</div></main>;
}
/** The dashboard before the first ticket. */
export const Start = () => <div className="local"><section className="card"><Say /></section></div>;

const WHO: Record<string, string> = { agent: "Agent", does: "", reviewer: "Reviewer", "reviewer does": "Reviewer", error: "Error" };
export function Panel({ row }: { row: Summary }) {
  const [m, set] = useState<More | null>(null), [lines, setLines] = useState<string[]>([]), [words, setWords] = useState(""), [news, setNews] = useState(""), [copied, setCopied] = useState(false), [hand, setHand] = useState(""), { busy, no, act } = useAct(), end = useRef<HTMLDivElement>(null);
  useEffect(() => { const load = () => void call<More>("more", { workflow: row.workflow }).then(v => { set(v); setLines(v.output); }, () => {}); load();
    const stop = [on("state", load), on<{ workflow: string; line: string }>("output", o => { if (!o) load(); else if (o.workflow === row.workflow) setLines(l => [...l.slice(-399), o.line.trimEnd()]); })]; return () => stop.forEach(s => s()); }, [row.workflow, row.state]);
  useEffect(() => { const b = end.current; if (b && b.scrollHeight - b.scrollTop - b.clientHeight < 160) b.scrollTop = b.scrollHeight; }, [lines]);
  if (!m) return null;
  const stopped = row.state === "Needs attention" || row.state === "On hold", go = (what: string, more: object = {}) => call(what, { workflow: row.workflow, ...more });
  return <div className="local">
    {m.missing.length > 0 && row.state !== "Released" && row.state !== "Cancelled" && <section className="card"><h2>Not in the agent's copy</h2><ul>{m.missing.map(x => <li key={x}>{x}.</li>)}</ul></section>}
    {m.where === "cloud" && row.state !== "Released" && row.state !== "Cancelled" && <section className="card"><h2>Runs in the cloud</h2><p>Follow the session and answer it in Claude. It ends with a draft pull request from the branch <code>{m.branch}</code>.</p>
      <p className="line"><a className="button" href="https://claude.ai/code" target="_blank" rel="noreferrer"><Brand name="claude" />Open Claude</a><button disabled={!!busy} onClick={() => void act("news", async () => setNews((await go("news")).news))}>Is there a pull request?</button>{news && <span role="status">{news}</span>}</p></section>}
    {m.request && m.where === "here" && <section className="card"><h2>{m.pull ? "The pull request is open" : "Checked and ready"}</h2>
      {!m.pull && <p>Every point was tried by a reviewer who did not build it. Look at the change on the branch <code>{m.branch}</code>{m.folder && <> in <code>{m.folder}</code></>}.</p>}
      <p className="line">{m.pull ? <a className="button main" href={m.pull} target="_blank" rel="noreferrer"><Brand name="github" />Open it on GitHub</a> : m.github && <button className="main" disabled={!!busy} onClick={() => void act("pull", async () => { const r = await go("pull"); if (r.byHand) setHand(r.url); })}><Brand name="github" />{busy === "pull" ? "Pushing…" : "Push and open pull request"}</button>}
        <button onClick={() => void navigator.clipboard.writeText(m.request!).then(() => setCopied(true))}>{copied ? "Copied" : "Copy the text"}</button>{row.state !== "Released" && <button disabled={!!busy} onClick={() => void act("finish", () => go("finish"))}>It is merged</button>}</p>
      {hand && !m.pull && <p role="status">The branch is on GitHub. Copy the text, then <a href={hand} target="_blank" rel="noreferrer">create the pull request there</a>. With GitHub's program, under Set-up, this button does it all.</p>}
      <details><summary>Text of the pull request</summary><pre>{m.request}</pre></details></section>}
    {m.where === "here" && !m.request && stopped && m.said && <section className="card"><h2>What the agent said last</h2><p><Prose text={m.said} /></p></section>}
    {m.where === "here" && (stopped || row.state === "Production PR") && !m.waits && <section className="card"><form onSubmit={e => { e.preventDefault(); void act("answer", async () => { await go("answer", { words }); setWords(""); }); }}>
      <label>{m.request ? "Something to change?" : "Answer, or say what to do differently"}<textarea rows={3} value={words} onChange={e => setWords(e.target.value)} required /></label><p><button className={m.request ? "" : "main"} disabled={!!busy}>Send and go on</button></p></form></section>}
    {no && <Wrong>{no}</Wrong>}
    {lines.length > 0 && <details className="card" open={row.active}><summary>What the agent does</summary><div className="output" ref={end} tabIndex={0} aria-label="Output of the agent">{lines.map((l, i) => { const [at, who, ...t] = l.split("\t"); return <p key={i} className={(who ?? "").replace(" ", "-")}><time>{at ? new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}</time><span>{WHO[who ?? ""] && <b>{WHO[who!]} </b>}{t.join(" ").replace(/ ⏎ /g, "\n")}</span></p>; })}</div></details>}
    {m.text && <details className="card"><summary>The ticket's text</summary><p><Prose text={m.text} /></p></details>}
  </div>;
}
