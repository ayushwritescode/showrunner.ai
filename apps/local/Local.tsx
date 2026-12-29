// What only the dashboard on a developer's own computer has: the first start, a new ticket, and the agent's own words.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Summary } from "../explorer/src/source.ts";
import { Brand, Icon } from "../explorer/src/icons.tsx";
import { Prose } from "../explorer/src/Parts.tsx";
import { QUEUES } from "../explorer/src/standing.ts";
import { call, on } from "./source.ts";

interface Project { id: string; name: string; folder: string; base: string; github?: string; settings?: string[]; how?: string; own?: boolean }
interface Offer { name: string; live: boolean }
interface Tool { id: string; name: string; why: string; needed: boolean; installed: boolean; version?: string; signedIn?: boolean; install?: string; signIn?: string }
interface State { projects: Project[]; here?: string; tools: Tool[]; installing: { id: string; name: string; failed?: string } | null; busy: string[]; ready: boolean }
interface More { text: string; where: "here" | "cloud"; branch: string; folder: string | null; said: string | null; missing: string[]; request: string | null; pull: string | null; github: boolean; output: string[]; waits: boolean }
interface Issue { ticket: string; title: string; text: string; url: string; bug: boolean }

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
        <label className="grow">Folder of a Git repository<input value={folder} onChange={e => setFolder(e.target.value)} placeholder="C:\code\my-app" required /></label><button className={s.projects.length ? "" : "main"} disabled={!!busy}>Add</button></form></section>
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
    <form className="line" onSubmit={e => { e.preventDefault(); void add(folder); }}><label className="grow">{known.length ? "Or another folder" : "Folder of a Git repository"}<input value={folder} onChange={e => setFolder(e.target.value)} placeholder="C:\code\my-app" required /></label><button className={known.length ? "" : "main"} disabled={!!busy}>Use it</button></form>{no && <Wrong>{no}</Wrong>}</section>;
}
/** The first screen: the question what to build, and before it only what really is missing. */
export function Start() {
  const { s, no } = useLocal(); if (!s) return no ? <Wrong>{no}</Wrong> : <p className="empty">Looking at this computer…</p>;
  return <div className="local">{!s.ready ? <Missing s={s} /> : !s.projects.length ? <Which /> : <section className="card"><Form s={s} /></section>}</div>;
}
export function NewTicket() {
  const box = useRef<HTMLDialogElement>(null), { s } = useLocal(), [shown, setShown] = useState(false);
  return <><button className="main" onClick={() => { setShown(true); box.current?.showModal(); }}><Icon name="ticket" />New ticket</button>
    <dialog ref={box} className="wide" aria-label="New ticket"><h2>New ticket</h2>{!s ? <p>Loading…</p> : !s.ready ? <><Missing s={s} /><button onClick={() => box.current?.close()}>Back</button></> : !s.projects.length ? <Which /> : shown && <Form s={s} back={() => box.current?.close()} />}</dialog></>;
}
const LINK = /^https:\/\/\S+$/;
function Form({ s, back }: { s: State; back?: () => void }) {
  const { busy, no, act } = useAct(), [found, setFound] = useState<{ list: Issue[]; from: string[] } | null>(null), [ask, setAsk] = useState<{ project: string; offers: Offer[] } | null>(null), [files, setFiles] = useState<string[] | null>(null);
  const [f, set] = useState({ project: "", title: "", text: "", ticket: "", url: "", kind: "development", where: "here" }), p = s.projects.find(x => x.id === f.project) ?? s.projects.find(x => x.id === s.here) ?? s.projects[0]!, put = (x: Partial<typeof f>) => set(o => ({ ...o, ...x }));
  const gh = s.tools.find(t => t.id === "gh"), hub = !!p.github && !!gh?.installed && gh.signedIn !== false, link = LINK.test(f.title.trim());
  // Asked once for each project, and only when there is something to ask about.
  const open = p.settings === undefined, here = f.where === "here"; useEffect(() => { if (!open) return; let on = true; setFiles(null); void call<Offer[]>("settings", { project: p.id }).then(offers => { if (on) setAsk({ project: p.id, offers }); }, () => {}); return () => { on = false; }; }, [open, p.id]);
  const question = here && open && ask?.project === p.id && ask.offers.length > 0, take = (i: Issue) => put({ title: i.title, text: i.text, ticket: i.ticket, url: i.url, kind: i.bug ? "bug" : "development" });
  const send = (start: boolean) => act("ticket", async () => { if (question && files) await call("settings", { project: p.id, files }); const r = await call<{ workflow: string }>("ticket", { ...f, project: p.id, start }); back?.(); location.search = `?org=local&workflow=${encodeURIComponent(r.workflow)}`; });
  const read = (url: string) => act("read", async () => take(await call<Issue>("read", { url })));
  // GitHub answers at once, through its own program. The rest is looked up by Claude, with the connections it has already.
  const look = () => act("look", async () => { const l: Issue[] = hub ? await call<Issue[]>("issues", { project: p.id }).catch(() => []) : []; if (l.length) setFound({ list: l, from: ["GitHub"] });
    try { const r = await call<{ systems: string[]; tickets: Issue[] }>("mine"); setFound({ list: [...l, ...r.tickets.filter(t => !l.some(x => x.url === t.url))], from: [...new Set([...(l.length ? ["GitHub"] : []), ...r.systems])] }); } catch (e) { if (!l.length) throw e; } });
  return <form className="fields" onSubmit={(e: FormEvent) => { e.preventDefault(); void (link ? read(f.title.trim()) : send(true)); }}>
    {s.projects.length > 1 && <label>Project<select value={p.id} onChange={e => { put({ project: e.target.value }); setFound(null); }}>{s.projects.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
    <label>What do you want?<input value={f.title} maxLength={500} onChange={e => put({ title: e.target.value })} placeholder="Say it in your own words, or paste the link of a ticket" required /></label>
    {found && found.list.length > 0 && <label>Your open tickets{found.from.length > 0 && ` in ${found.from.join(", ")}`}<select value={f.url} disabled={busy === "read"} onChange={e => { const i = found.list.find(i => i.url === e.target.value); if (i) { take(i); if (!i.text) void read(i.url); } }}><option value="" disabled>Choose one</option>{found.list.map(i => <option key={i.url} value={i.url}>{i.ticket}: {i.title}</option>)}</select></label>}
    {found && !found.list.length && busy !== "look" && <p><small>{found.from.length ? `No open ticket is assigned to you in ${found.from.join(", ")}.` : "Claude has no ticket system connected, or did not reach it just now. You can connect one in Claude's settings under Connectors, or simply write what you want."}</small></p>}
    {(!found || busy === "look") && <p><button type="button" disabled={!!busy} onClick={() => void look()}>{busy === "look" ? "Claude is looking for your tickets. This can take a minute…" : "Find my open tickets"}</button></p>}
    {busy === "read" && <p role="status"><small>Claude is reading the ticket. This can take a minute…</small></p>}
    {!link && <label>More about it<textarea rows={back ? 6 : 5} value={f.text} onChange={e => put({ text: e.target.value })} placeholder="What happens now, what should happen, and how you would notice that it works" /></label>}
    {question && !link && <Files offers={ask!.offers} value={files} put={setFiles} />}
    <details><summary>More choices</summary><div className="fields">
      <div className="line"><label>Kind<select value={f.kind} onChange={e => put({ kind: e.target.value })}>{QUEUES.map(q => <option key={q.key} value={q.key}>{q.one}</option>)}</select></label><label>Number, if it has one<input value={f.ticket} maxLength={40} onChange={e => put({ ticket: e.target.value })} placeholder="SHOP-12" /></label></div>
      <fieldset className="field"><legend>Where does the agent work?</legend>
        <label className="tick"><input type="radio" name="where" checked={here} onChange={() => put({ where: "here" })} />On this computer, in a copy of its own</label>
        <label className="tick"><input type="radio" name="where" disabled={!p.github} checked={!here} onChange={() => put({ where: "cloud" })} />In the cloud, in your Claude account{!p.github && " (needs a project on GitHub)"}</label></fieldset></div></details>
    <p><small>{s.projects.length === 1 && <>Project: <b>{p.name}</b>. </>}{here ? "The agent may run commands and change files in its copy without asking. It cannot push; you do that with a button. Read a ticket that a stranger wrote before you start it." : "A window opens that starts the session. You follow it in Claude; here you see the pull request."}</small></p>
    {no && <Wrong>{no}</Wrong>}
    <div className="line">{back && <button type="button" onClick={back}>Back</button>}{!link && <button type="button" disabled={!!busy || !f.title.trim()} onClick={() => void send(false)}>Save for later</button>}<button className="main" disabled={!!busy || (!link && question && !files)} title={!link && question && !files ? "Answer the question about the settings files first" : undefined}>{link ? "Read this ticket" : "Start"}</button></div></form>;
}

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
