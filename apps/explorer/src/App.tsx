import { useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { asSummary, NO_PROJECT, TRIAGE, type Link, type Member, type Org, type Power, type Press, type Seat, type Source, type Summary, type Text, type Waiting } from "./source.ts";
import { readPlace, writePlace, type Place, type View } from "./view.ts";
import { ago } from "./Parts.tsx";
import { Board, Filters, NONE, passes, Queues, Sorting, Teams, Workflows, type Filter } from "./Lists.tsx";
import type { Steering } from "./Orders.tsx";
import { Library } from "./Library.tsx";
import { Connect } from "./Connect.tsx";
import { queueOf, quiet } from "./standing.ts";
import { Explorer } from "./Explorer.tsx";
import { Peek } from "./Peek.tsx";
import { today } from "./names.ts";
import { Icon, type Sign } from "./icons.tsx";

const HOME: Place = { org: undefined, workflow: undefined, attempt: undefined, run: undefined, pick: undefined, at: undefined, with: undefined, level: "run" };
const VIEWS: Record<View, { name: string; menu?: string; icon: Sign; about: string }> = {
  workflows: { name: "Workflows", icon: "now", about: "Every ticket and where it stands, with all runs of the chosen one" },
  board: { name: "Board", icon: "board", about: "The same tickets, side by side per stage" },
  teams: { name: "Teams", icon: "teams", about: "Who is in charge of which team, and what each agent does" },
  roles: { name: "Roles and skills", menu: "Roles", icon: "book", about: "What each agent is told and what it knows" },
  connect: { name: "Integrations", icon: "plug", about: "What Showrunner is connected to. A key goes in here once and is never shown again." },
  setup: { name: "Set-up", icon: "plug", about: "The programs and projects that Showrunner uses on this computer" },
};
/** What only the dashboard on a developer's own computer has. */
export interface Local { Start: ComponentType; SetUp: ComponentType; NewTicket: ComponentType; Panel: ComponentType<{ row: Summary }> }
const HERE: View[] = ["workflows", "board", "setup"];
export const useNow = (every = 15_000) => {
  const [now, set] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => set(Date.now()), every); return () => clearInterval(t); }, [every]);
  return now;
};
const THEMES = ["system", "light", "dark"] as const;
function useTheme() {
  const [theme, set] = useState<(typeof THEMES)[number]>(() => { try { return THEMES.find(t => t === localStorage.theme) ?? "system"; } catch { return "system"; } });
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.theme = theme; } catch { /* the choice then lasts until the page closes */ } }, [theme]);
  return [theme, () => set(THEMES[(THEMES.indexOf(theme) + 1) % 3]!)] as const;
}

export function App({ source, local }: { source: Source | null; local?: Local }) {
  const [user, setUser] = useState<string | null | undefined>(undefined);
  const [place, setPlace] = useState<Place>(() => readPlace(location.search));
  const [stored, setRows] = useState<Summary[] | null>(null);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [library, setLibrary] = useState<Text[] | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [seats, setSeats] = useState<Seat[]>([]);
  const [powers, setPowers] = useState<Record<string, Power | null>>({});
  const [presses, setPresses] = useState<Press[]>([]);
  const [link, setLink] = useState<Link>("offline");
  const [error, setError] = useState("");
  const [f, setF] = useState<Filter>(NONE);
  const [theme, nextTheme] = useTheme();
  const now = useNow();

  useEffect(() => {
    if (!source) return;
    source.user().then(setUser, () => setUser(null));
    return source.onUser(setUser);
  }, [source]);
  useEffect(() => {
    const back = () => setPlace(readPlace(location.search));
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    setRows(null); setError("");
    if (!source || !user) return;
    source.projects?.().then(n => setNames({ [NO_PROJECT]: "No project yet", ...n }), () => {});
    source.orgs?.().then(setOrgs, () => setOrgs([]));
    source.members?.().then(setMembers, () => {});
    if (source.library) source.library().then(setLibrary, () => setLibrary([])); else setLibrary([]);
    const stop = [source.summaries(r => { setRows(r); setError(""); }, setLink, setError), source.seats?.(setSeats), source.triage?.(setWaiting), source.presses?.(setPresses)];
    return () => stop.forEach(s => s?.());
  }, [source, user]);
  // Asked again now and then: somebody may switch the factory on or off meanwhile.
  const seen = [...new Set((stored ?? []).map(r => r.org))].sort().join("|"), minutes = Math.floor(now / 60_000);
  useEffect(() => { if (source?.power && user) for (const o of seen.split("|").filter(Boolean)) source.power(o).then(p => setPowers(all => ({ ...all, [o]: p })), () => {}); }, [source, user, seen, minutes]);
  const steer = (org: string): Steering => ({ power: powers[org] ?? null, presses, ...(source?.press && { press: source.press.bind(source) }) });
  /** A step adds an entry to the browser's history; small moves such as replay do not. */
  const go = useCallback((change: Partial<Place>, step = true) => {
    const next = { ...readPlace(location.search), ...change };
    history[step ? "pushState" : "replaceState"](null, "", writePlace(next));
    setPlace(next);
  }, []);
  const own = useMemo<ReadonlySet<string>>(() => new Set((library ?? []).filter(t => t.kind === "role").map(t => t.name)), [library]);
  const rows = useMemo(() => stored && [...waiting.map(asSummary), ...stored.map(r => quiet({ ...r, role: r.role && today(r.role, own), activity: r.activity && today(r.activity, own), agents: r.agents?.map(a => ({ ...a, role: today(a.role, own) })) }, now))], [stored, waiting, own, now]);
  const queue = useMemo(() => (rows ?? []).filter(r => !place.queue || queueOf(r).key === place.queue), [rows, place.queue]);
  // Before the stage is chosen, so that the numbers of the other stages stay in sight.
  const before = useMemo(() => queue.filter(r => passes(r, { ...f, stage: "" }, now)), [queue, f, now]);
  const board = place.view === "board", found = useMemo(() => (board ? before : before.filter(r => passes(r, f, now))), [before, board, f, now]);

  if (!source) return <Notice title="Not connected">This explorer has no data source yet. An administrator sets the address and the public key of the event store when it is built; the steps are in the set-up guide.</Notice>;
  if (user === undefined) return <Notice title="Showrunner">Checking your sign-in…</Notice>;
  if (!user) return <Notice title="Showrunner">
    <p>Sign in with your work account to see the work of your team.</p>
    <form onSubmit={e => {
      e.preventDefault(); setError("");
      const d = new FormData(e.currentTarget);
      source.signIn(`${d.get("email") ?? ""}`, `${d.get("password") ?? ""}`).catch((x: Error) => setError(x.message));
    }}>
      {source.password && <>
        <label>E-mail<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      </>}
      <button className="main">Sign in</button>
    </form>
    {error && <p role="alert" className="bad">{error}</p>}
  </Notice>;
  const desk = source.desk ? orgs.find(o => o.may_connect) : undefined, ask = source.desk, may = (v: View) => (local ? HERE.includes(v) : v === "connect" ? !!desk : v !== "setup"), first = !!local && rows?.length === 0, view = place.view && may(place.view) ? place.view : "workflows", inside = !!(place.org && place.workflow), row = rows?.find(r => r.org === place.org && r.workflow === place.workflow);
  const last = rows?.reduce((m, r) => (r.last_received > m ? r.last_received : m), "");
  // A filter on tickets hides the seats that have none of them.
  const narrow = !!(f.text || f.since || f.problems || place.queue || (f.stage && !board)), shown = narrow ? seats.filter(s => found.some(r => r.owner_id === s.id)) : seats.filter(s => (!f.owner || s.name === f.owner) && (!f.project || s.projects.includes(f.project)));
  const colleagues = narrow || f.project ? [] : members.filter(m => !f.owner || m.name === f.owner);
  const order = { sort: place.sort ?? "news", turned: !!place.turned };
  const list = { rows: found, names, now, steer, open: (r: Summary) => { if (!r.workflow.startsWith(TRIAGE)) go({ ...HOME, org: r.org, workflow: r.workflow }); else if (r.ticket_url?.startsWith("https://")) window.open(r.ticket_url, "_blank", "noopener"); } };
  return <div className="app">
    <nav className="side" aria-label="Views">
      <span className="brand"><Icon name="show" /><b>Showrunner{local ? <small>on this computer</small> : orgs.length === 1 && <small>{orgs[0]!.name}</small>}</b></span>
      {(Object.keys(VIEWS) as View[]).filter(may).map(v => <button key={v} aria-current={view === v ? "page" : undefined} onClick={() => go({ ...HOME, view: v })}><Icon name={VIEWS[v].icon} />{VIEWS[v].menu ?? VIEWS[v].name}</button>)}
      <span className="fill" />
      <span className={`link ${link}`} role="status"><span>{link === "live" ? "Connected" : "Offline"}</span>{last && <small>last news {ago(last, now)}</small>}</span>
      <button className="small" onClick={nextTheme} title="Light, dark, or as the system"><Icon name="theme" /><span>Theme: {theme}</span></button>
      {!local && <button className="small" title="Sign out" onClick={() => void source.signOut()}><Icon name="out" /><span>Sign out</span></button>}
    </nav>
    {error && <p role="alert" className="bar bad">Could not load the list: {error}</p>}
    {inside ? <Explorer key={`${place.org}/${place.workflow}`} source={source} names={names} own={own} row={row} steer={steer(place.org!)} place={place} go={go} back={{ name: VIEWS[view].name, go: () => go({ ...HOME }) }} extra={local && row && <local.Panel row={row} />} />
      : <main className="page"><header className="top"><div><h1>{first && view !== "setup" ? "What should be built?" : VIEWS[view].name}</h1><p>{first && view !== "setup" ? "An agent builds it in a copy of your code, others check it, and you decide" : VIEWS[view].about}</p></div>{local && view !== "setup" && !!rows?.length && <local.NewTicket />}</header>
        {local && view === "setup" ? <local.SetUp /> : local && first ? <local.Start /> : view === "connect" ? <Connect key={desk!.id} org={desk!} ask={ask!} now={now} /> : view === "roles" ? <Library list={library} pick={place.pick} set={pick => go({ pick })} /> : rows === null ? <p className="empty">Loading…</p> : !rows.length ? <p className="empty">No ticket has reported yet, or you have no access to a project.</p> : <>
          <Queues rows={rows} queue={place.queue} set={queue => go({ queue })} />
          <Filters rows={queue} names={names} f={f} set={setF} stages={!board}>{view === "workflows" && <Sorting rows={rows} o={order} set={o => go({ sort: o.sort, turned: o.turned || undefined }, false)} />}</Filters>
          {link === "offline" && <p className="bar warn">Offline: this may be out of date.</p>}
          {!found.length ? <p className="empty">{queue.length ? "No ticket matches these filters." : "Nothing is in this queue."}</p> : view === "board" ? <Board {...list} /> : view === "teams" ? <Teams {...list} seats={shown} members={colleagues} roles={(library ?? []).filter(t => t.kind === "role")} toRole={pick => go({ ...HOME, view: "roles", pick })} />
            : <Workflows {...list} {...order} look={place.look} setLook={look => go({ look }, false)} peek={(r, turn) => <Peek key={`${r.org}/${r.workflow}`} source={source} row={r} names={names} own={own} now={now} turn={turn} full={() => go({ ...HOME, look: `${r.org}/${r.workflow}`, org: r.org, workflow: r.workflow })} />} />}</>}
      </main>}
  </div>;
}
export const Notice = ({ title, children }: { title: string; children: ReactNode }) => <main className="notice"><h1>{title}</h1><div>{children}</div></main>;
