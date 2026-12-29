// The desk behind the page "Integrations". A person signs in, gives a key once, and it is tried and put into the vault. Nothing here ever gives a stored key back.
import { clickup, Refused, type Fetch } from "./clickup.ts";
import { readEngineer } from "../clickup.ts";
import { sha256 } from "../../telemetry/ingest/handler.ts";

/** The keys that lie in the vault for the dispatcher, by kind and name. */
export type Keys = Record<string, string>;
export interface Desk {
  /** The number of the person this sign-in belongs to. Null: it is not valid. */
  person: (token: string) => Promise<string | null>;
  ask: (user: string, org: string, what: "look" | "save", p?: object) => Promise<any>;
  /** The sign-ins at ClickUp and GitHub that have begun, and GitHub's access until the repositories are chosen. */
  sign: (user: string, org: string, what: "start" | "take" | "hold" | "held" | "late", p?: object) => Promise<any>;
  /** What GitHub has to take back. With a name: this one is done. */
  left: (gone?: string) => Promise<{ hash: string; value: string }[]>;
  keys: Keys; http: Fetch; log: (s: string) => void;
  /** Where our own functions can be reached. */
  address: string;
}
/** Something that the person can put right. Only these words are shown; everything else is only "Try again". */
class Say extends Error {}
function need(ok: unknown, why: string): asserts ok { if (!ok) throw new Say(why); }
const fresh = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(36)))).replace(/\+/g, "-").replace(/\//g, "_");
const caps = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "_"), text = (v: unknown, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const secret = (v: unknown, what: string) => { const s = typeof v === "string" ? v.trim() : ""; need(/^[\x21-\x7e]{8,4000}$/.test(s), `That is not ${what}`); return s; };
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, ID = /^[a-z][a-z0-9-]{0,39}$/, BRANCH = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_./-]{0,99}$/;
/** Names that would change how the session's own programs work, or stand for something of ours. */
const OWN = /^(PATH|HOME|SHELL|USER|IFS|ENV|TMP|TEMP|TMPDIR|PWD|FACTORY_(?!TEST_).*|(LD|DYLD|BASH|NODE|NPM_CONFIG|GIT|GH|GITHUB|PYTHON|CLAUDE|ANTHROPIC|DOTNET|DOCKER|COMPOSE)_.*|NODE|BASH.*|.*_PROXY)$/;
const FIELDS = ["Command", "Project", "Run", "Blocker", "Production request"];

export async function desk(d: Desk, token: string, b: any): Promise<{ status: number; body: object }> {
  const user = token && await d.person(token); if (!user) return { status: 401, body: { error: "Sign in again" } };
  const org = text(b?.org), look = () => d.ask(user, org, "look"), now = await look(); if (now.refused) return { status: 403, body: { error: "You may look, but not change the integrations" } };
  const save = async (what: string, p: object) => { const r = await d.ask(user, org, "save", { what, ...p }); need(!r.refused, "You may not do that any more"); need(!r.no, r.no); };
  try { return { status: 200, body: { ...(await (Object.hasOwn(STEPS, String(b?.do)) ? STEPS[String(b.do)]! : unknown)({ d, b, now, save, sign: async (what, p) => { const r = await d.sign(user, org, what, p); need(!r.refused, "You may not do that any more"); return r; } })), ...shown(await look()) } }; }
  catch (e) { if (e instanceof Say) return { status: 400, body: { error: e.message } }; d.log(`The desk stopped at ${text(b?.do, 30).replace(/[^a-z.]/g, "")}: ${(e as Error).name}`); return { status: 503, body: { error: "That did not work. Try again in a minute" } }; }
}
/** What the page gets: the state without any key, and what is still missing. */
const shown = (now: any) => ({ now, missing: lacking(now) });
interface Turn { d: Desk; b: any; now: any; save: (what: string, p: object) => Promise<void>; sign: (what: "start" | "take" | "hold" | "held" | "late", p?: object) => Promise<any> }
const unknown = async () => { throw new Say("This page is older or newer than the service. Load it again"); };

const answers = async <T>(work: Promise<T>, who = "ClickUp"): Promise<T> => { try { return await work; } catch (e) { if (e instanceof Refused) throw new Say(e.status === 401 ? `${who} does not accept this key` : `${who} answered ${e.status}. Has this account the right to do that?`); throw e; } };
/** ClickUp signs with a secret that it makes itself, so a new notice always comes with a new secret. */
async function notice(c: ReturnType<typeof clickup>, d: Desk, workspace: string, list: string) {
  const end = `${d.address}/dispatch/clickup`, at = `/team/${encodeURIComponent(workspace)}/webhook`; for (const h of (await c.call("GET", at)).webhooks ?? []) if (h.endpoint === end) await c.call("DELETE", `/webhook/${encodeURIComponent(h.id)}`);
  const made = await c.call("POST", at, { endpoint: end, events: ["taskCreated", "taskUpdated", "taskMoved", "taskStatusUpdated", "taskDeleted"], list_id: Number(list) }); return { kind: "clickup-hook", value: String(made.webhook.secret) };
}
/** Fields that the dispatcher cannot do without. Null: all are there. */
const fieldless = async (c: ReturnType<typeof clickup>, list: string) => { const has = ((await c.call("GET", `/list/${encodeURIComponent(list)}/field`)).fields as any[]).map(f => String(f.name).trim().toLowerCase()), no = FIELDS.filter(n => !has.includes(n.toLowerCase())); return no.length ? `The list of tickets in ClickUp has no field ${no.join(", ")}` : null; };
const github = (d: Desk, token: string) => async (method: string, path: string, body?: object, none = false): Promise<any> => {
  const r = await d.http(`https://api.github.com${path}`, { method, redirect: "error", signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "showrunner", "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
  if (!r.ok) { await r.body?.cancel(); if (none && r.status === 404) return null; throw new Refused(r.status, `${method} ${path.split("?")[0]}`); } return r.status === 204 ? {} : r.json();
};
const has = (now: any, kind: string, name = "") => now.connections.some((c: any) => c.kind === kind && c.name === name);
/** What is still missing before a ticket can go its whole way. */
export function lacking(now: any): string[] {
  const s = now.settings, no: string[] = [];
  if (!has(now, "clickup")) no.push("ClickUp has no key"); else if (!s?.delivery_list || !s.capacity_list || !has(now, "clickup-hook")) no.push("ClickUp: choose the lists");
  if (!now.projects.length) no.push("Choose at least one repository: load a settings file or use GitHub below"); if (!s?.kit) no.push("GitHub: name the repository with the test set-ups");
  if (!now.connections.some((c: any) => c.kind === "routine" && c.name.includes(":"))) no.push("Claude: no one's sessions can be started");
  const homeless = now.projects.filter((p: any) => !Object.values(s?.environments ?? {}).some((r: any) => r.some((x: string) => x.toLowerCase() === p.repo.toLowerCase()))).map((p: any) => p.name); if (homeless.length) no.push(`Claude: no environment holds ${homeless.join(", ")}`);
  for (const c of now.connections) if (c.problem) no.push(c.problem); return no;
}
const machines = (v: unknown): Record<string, string[]> => { need(v && typeof v === "object" && !Array.isArray(v), "The environments are not understood"); const all = Object.entries(v as object); need(all.length <= 50 && all.every(([k, r]) => ID.test(k) && Array.isArray(r) && r.length > 0 && r.length <= 50 && r.every(x => typeof x === "string" && REPO.test(x))), "Each environment needs a short name in small letters and its repositories as OWNER/NAME"); return Object.fromEntries(all); };
const projects = (v: unknown) => { need(Array.isArray(v) && v.length <= 100, "The projects are not understood"); return (v as any[]).map(p => { const q = { project: text(p?.project), name: text(p?.name, 80) || text(p?.project), repo: text(p?.repo), base: text(p?.base), staging: text(p?.staging) || "staging" };
  need(ID.test(q.project), "The short name of a project has small letters, digits and hyphens only"); need(REPO.test(q.repo) && BRANCH.test(q.base) && BRANCH.test(q.staging) && q.base !== q.staging, `${q.project}: the repository or its branches are not right`); return q; }); };

const services = (v: unknown, known: string[]) => { need(Array.isArray(v) && v.length <= 300, "The services are not understood"); const all = (v as any[]).map(s => ({ name: text(s?.name, 120), project: text(s?.project) || null, environment: text(s?.environment) || null, person: text(s?.person) || null }));
  need(all.every(s => s.name && (s.project ? known.includes(s.project) : s.person) && (!s.environment || s.environment === "production" || s.environment === "staging")), "Each service needs its name, and a project or a person"); need(new Set(all.map(s => s.name)).size === all.length, "A service is in the list twice"); return all; };

// Only Datadog's own addresses, so that nobody can send these keys elsewhere.
const SITES = ["datadoghq.com", "us3.datadoghq.com", "us5.datadoghq.com", "datadoghq.eu", "ap1.datadoghq.com", "ap2.datadoghq.com", "uk1.datadoghq.com", "ddog-gov.com", "us2.ddog-gov.com"], HOOK = "showrunner", MENTION = /\n?@webhook-showrunner(?![\w-])/;
const PAYLOAD = '{"source":"datadog","monitor":"$ALERT_ID","transition":"$ALERT_TRANSITION","title":"$EVENT_TITLE","tags":"$TAGS","url":"$LINK","text":"$ALERT_STATUS","message":"$TEXT_ONLY_MSG"}';
const datadog = (d: Desk, b: any) => { const site = text(b.site), api = secret(b.api, "Datadog's API key"), app = secret(b.app, "Datadog's application key"); need(SITES.includes(site), "Choose the site of your Datadog");
  return async (method: string, path: string, body?: object, none = false): Promise<any> => {
    const r = await d.http(`https://api.${site}/api/v1${path}`, { method, redirect: "error", signal: AbortSignal.timeout(20_000), headers: { "DD-API-KEY": api, "DD-APPLICATION-KEY": app, "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
    if (!r.ok) { await r.body?.cancel(); if (none && r.status === 404) return null; if (r.status === 401 || r.status === 403) throw new Say("Datadog does not accept these keys, or they lack one of the rights named here"); throw new Refused(r.status, `${method} ${path.split("?")[0]}`); } return r.json(); }; };
const monitors = async (g: ReturnType<typeof datadog>): Promise<any[]> => { const all: any[] = []; for (let page = 0; page < 20; page++) { const l = await answers(g("GET", `/monitor?page=${page}&page_size=100`), "Datadog"); all.push(...l); if (l.length < 100) break; } return all; };
/** Whether a monitor is as before, apart from its message. What Datadog adds by itself does not count. */
const same = (was: any, is: any) => { const flat = (x: any): any => Array.isArray(x) ? x.map(flat) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map(k => [k, flat(x[k])])) : x, eq = (a: unknown, b: unknown) => JSON.stringify(flat(a) ?? null) === JSON.stringify(flat(b) ?? null);
  return ["name", "type", "query", "priority"].every(k => eq(was[k], is[k])) && eq([...(was.tags ?? [])].sort(), [...(is.tags ?? [])].sort()) && Object.entries(was.options ?? {}).every(([k, v]) => eq(v, is.options?.[k])); };
const seen = (m: any) => { const tag = (k: string) => (m.tags as string[] ?? []).find(t => t.startsWith(`${k}:`))?.slice(k.length + 1) ?? ""; return { id: String(m.id), name: text(m.name, 200), service: tag("service"), environment: tag("env"), on: MENTION.test(String(m.message ?? "")) }; };

const channels = async (c: ReturnType<typeof clickup>, workspace: string): Promise<{ id: string; name: string }[]> => { const all: any[] = []; let next = "";
  for (let page = 0; page < 20; page++) { const r = await c.call("GET", `/workspaces/${encodeURIComponent(workspace)}/chat/channels?limit=100${next && `&cursor=${encodeURIComponent(next)}`}`, undefined, "v3"); all.push(...(r.data ?? [])); next = String(r.next_cursor ?? ""); if (!next) break; }
  return all.filter(x => x.name).map(x => ({ id: String(x.id), name: String(x.name) })); };

async function useClickup({ d, now, save }: Turn, value: string) {
  const c = clickup(value, d.http), s = now.settings, account = await answers(c.call("GET", "/user"));
  // Before anything is kept: an account that cannot open the lists in use would stop all work.
  let hook, problem: string | null = null; if (s?.delivery_list) {
    await answers(Promise.all([c.call("GET", `/list/${encodeURIComponent(s.delivery_list)}`), c.call("GET", `/list/${encodeURIComponent(s.capacity_list)}`)])); problem = await answers(fieldless(c, s.delivery_list));
    if (!problem && s.alarm_channel && !(await channels(c, s.workspace).catch(() => [])).some(x => x.id === s.alarm_channel)) problem = "ClickUp: this account does not see the chat channel for warnings";
    hook = await answers(notice(c, d, s.workspace, s.delivery_list)); }
  await save("Connected ClickUp", { keys: [{ kind: "clickup", value, problem }, ...(hook ? [hook] : [])] }); return { account: text(account.user?.username, 80), workspaces: await teams(c) };
}
const repositories = async (g: ReturnType<typeof github>) => { const all: any[] = []; for (let page = 1; page <= 10; page++) { const r = await answers(g("GET", `/user/repos?per_page=100&sort=full_name&page=${page}`), "GitHub"); all.push(...r); if (r.length < 100) break; } return all.filter(r => !r.archived).map(r => ({ repo: String(r.full_name), base: String(r.default_branch), may: r.permissions?.admin === true })); };

// One click: the person agrees on the provider's own page, which sends them back here with a code. For that, whoever runs Showrunner has registered it there once.
type Provider = "clickup" | "github"; const NAMES = { clickup: "ClickUp", github: "GitHub" }; const provider = (v: unknown): Provider => { need(v === "clickup" || v === "github", "That is not known here"); return v; };
const app = (d: Desk, p: Provider) => { const [id, code] = (d.keys[`${p}-app:`] ?? "").split(" "); need(id && code, `Showrunner is not registered with ${NAMES[p]} yet`); return { id, code }; };
const BACK = /^(https:\/\/[A-Za-z0-9.-]+(:\d+)?|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)\/[A-Za-z0-9_./-]*$/;
/** The code is worth something only together with the secret of the registered app, and for GitHub with a word that only we know. */
async function access(d: Desk, p: Provider, code: string, row: { verifier: string; back: string }): Promise<{ token: string; scope: string }> {
  const a = app(d, p), r = await d.http(p === "clickup" ? "https://api.clickup.com/api/v2/oauth/token" : "https://github.com/login/oauth/access_token", { method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000), headers: { "content-type": "application/json", accept: "application/json", "user-agent": "showrunner" },
    body: JSON.stringify({ client_id: a.id, client_secret: a.code, code, ...(p === "github" && { redirect_uri: row.back, code_verifier: row.verifier }) }) });
  const x: any = await r.json().catch(() => null); if (r.status >= 500) throw new Refused(r.status, "sign-in"); const token = x?.access_token;
  need(r.ok && typeof token === "string" && /^[\x21-\x7e]{8,4000}$/.test(token), x?.error === "incorrect_client_credentials" ? "GitHub does not accept the codes of the registered app. Enter them again" : `${NAMES[p]} did not finish the sign-in. Press the button again. If it happens twice, enter the codes of the registered app again`);
  return { token, scope: String(x.scope ?? "") };
}
/** GitHub's access is taken back there as soon as it is not needed. What does not work now is tried again every minute. */
export async function sweep(d: Pick<Desk, "keys" | "http" | "log" | "left">): Promise<void> {
  const [id, code] = (d.keys["github-app:"] ?? "").split(" "); for (const x of await d.left()) {
    const r = id && code ? await d.http(`https://api.github.com/applications/${encodeURIComponent(id)}/token`, { method: "DELETE", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { authorization: `Basic ${btoa(`${id}:${code}`)}`, accept: "application/vnd.github+json", "user-agent": "showrunner", "content-type": "application/json" }, body: JSON.stringify({ access_token: x.value }) }) : null;
    await r?.body?.cancel(); if (!r) continue; if (r.ok || r.status === 404 || r.status === 422) await d.left(x.hash); else d.log(`GitHub did not take an access back: ${r.status}`); }
}
const giveBack = async ({ d, sign }: Turn) => { await sign("late"); await sweep(d).catch(() => d.log("GitHub did not take an access back: no answer")); };
const hubKey = async ({ b, sign }: Turn): Promise<string> => { if (b.held !== true) return secret(b.key, "a GitHub key"); const { value } = await sign("held"); need(value, "Too much time has passed since you agreed at GitHub. Press the button again"); return value; };

const botKey = (d: Desk, b: any): string => { if (b.key) return secret(b.key, "a ClickUp key"); const kept = d.keys["clickup-bot:"]; need(kept, "Give the key of the bot account first"); return kept!; };
const STEPS: Record<string, (t: Turn) => Promise<object>> = {
  look: async () => ({}),
  "clickup.key": async t => useClickup(t, secret(t.b.key, "a ClickUp key")),
  "clickup.lists": async ({ d, b }) => {
    need(d.keys["clickup:"], "Give ClickUp's key first"); const c = clickup(d.keys["clickup:"]!, d.http), all = await answers(teams(c)), w = text(b.workspace) || all[0]?.id; need(w && all.some(x => x.id === w), "This account does not see that workspace"); const at = encodeURIComponent(w);
    const spaces = ((await answers(c.call("GET", `/team/${at}/space?archived=false`))).spaces as any[]).slice(0, 30), lists: { id: string; name: string }[] = [];
    for (const s of spaces) { const id = encodeURIComponent(s.id), [f, l] = await answers(Promise.all([c.call("GET", `/space/${id}/folder?archived=false`), c.call("GET", `/space/${id}/list?archived=false`)])); for (const x of f.folders ?? []) for (const y of x.lists ?? []) lists.push({ id: String(y.id), name: `${s.name} / ${x.name} / ${y.name}` }); for (const y of l.lists ?? []) lists.push({ id: String(y.id), name: `${s.name} / ${y.name}` }); }
    return { workspaces: all, workspace: w, lists, channels: await channels(c, w).catch(() => []) };
  },
  "clickup.save": async ({ d, b, save }) => {
    need(d.keys["clickup:"], "Give ClickUp's key first"); const c = clickup(d.keys["clickup:"]!, d.http), id = (v: unknown) => { const s = text(v); need(!s || /^[A-Za-z0-9_-]{1,60}$/.test(s), "That is not a list of ClickUp"); return s; };
    const s = { workspace: id(b.workspace), delivery_list: id(b.delivery), capacity_list: id(b.capacity), triage_list: id(b.triage), alarm_channel: id(b.channel), address: `${d.address}/dispatch` }; need(s.workspace && s.delivery_list && s.capacity_list, "Choose the workspace, the list with the tickets and the list with the engineers"); need(new Set([s.delivery_list, s.capacity_list, s.triage_list]).size === 3, "Each purpose needs its own list");
    const problem = await answers(fieldless(c, s.delivery_list));
    await save("Chose the lists in ClickUp", { settings: s, keys: [await answers(notice(c, d, s.workspace, s.delivery_list))], problems: [{ kind: "clickup", problem }] }); return {};
  },
  // The bot's key writes replies, and staging's alarms if a channel is chosen for them. First the channels that it sees, then the choice. Without a new key, the one that is kept is used.
  "bot.look": async ({ d, b, now }) => { need(now.settings?.workspace, "Connect ClickUp first"); const c = clickup(botKey(d, b), d.http), account = await answers(c.call("GET", "/user")); return { account: text(account.user?.username, 80), channels: await answers(channels(c, now.settings.workspace)) }; },
  "bot.save": async ({ d, b, now, save }) => {
    const value = botKey(d, b), list = Array.isArray(b.channels) ? [...new Set((b.channels as unknown[]).map(x => text(x)))] : []; need(now.settings?.workspace && list.length > 0 && list.every(x => /^[A-Za-z0-9_-]{1,60}$/.test(x)), "Choose at least one channel where alarms arrive"); need(list.length <= 20, "Choose at most 20 channels"); const was = String(now.settings.staging_channel ?? ""), staging = b.staging === undefined ? (list.includes(was) ? was : "") : text(b.staging); need(!staging || list.includes(staging), "The channel for staging's alarms must be one of the chosen channels");
    const c = clickup(value, d.http), shut: string[] = []; await answers(Promise.all(list.map(x => c.messages(now.settings.workspace, x).catch(e => { if (!(e instanceof Refused) || e.status === 401 || e.status === 429 || e.status >= 500) throw e; shut.push(x); }))));
    const names = await channels(c, now.settings.workspace).catch(() => []); if (shut.length) throw new Say(`The bot cannot read ${shut.map(x => names.find(n => n.id === x)?.name ?? x).join(", ")}. Add it to that channel in ClickUp first`);
    await save(b.key ? "Connected the bot that answers alarms" : "Changed the channels of the bot that answers alarms", { keys: b.key ? [{ kind: "clickup-bot", value }] : [], settings: { thread_channel: list.join(","), staging_channel: staging }, subscriptions: { chat: list.map(x => ({ ref: x, name: names.find(n => n.id === x)?.name ?? x })) } }); return {};
  },
  "clickup.check": async ({ d, now, save }) => {
    need(d.keys["clickup:"], "Give ClickUp's key first"); let problem: string | null = null; try { const c = clickup(d.keys["clickup:"]!, d.http); await answers(c.call("GET", "/user")); if (now.settings?.delivery_list) problem = await answers(fieldless(c, now.settings.delivery_list)); } catch (e) { if (!(e instanceof Say)) throw e; problem = e.message; }
    await save("Checked ClickUp", { problems: [{ kind: "clickup", problem }] }); return {};
  },
  // The key for GitHub is used in this moment and never kept: afterwards GitHub reports by itself.
  "github.look": async ({ d, b }) => ({ repos: await repositories(github(d, secret(b.key, "a GitHub key"))) }),
  "github.save": async t => {
    const { d, b, now, save } = t, g = github(d, await hubKey(t)), list = projects(b.projects), kit = text(b.kit); need(REPO.test(kit), "Name the repository with the test set-ups as OWNER/NAME"); need(list.length, "Choose at least one repository"); need(new Set(list.map(p => p.project)).size === list.length && new Set(list.map(p => p.repo.toLowerCase())).size === list.length, "A project or a repository is in the list twice");
    // Kept first and used again: a new secret would silence the repositories that this key does not reach.
    const value = d.keys["github-hook:"] ?? fresh(); if (!d.keys["github-hook:"]) await save("Made the signature for GitHub's news", { keys: [{ kind: "github-hook", value }] });
    const url = `${d.address}/dispatch/github`, bad: string[] = [];
    for (const p of list) try {
      const hooks = (await g("GET", `/repos/${p.repo}/hooks?per_page=100`)) as any[], old = hooks.find(h => h.config?.url === url); // others stay as they are
      await g(old ? "PATCH" : "POST", `/repos/${p.repo}/hooks${old ? `/${old.id}` : ""}`, { ...(!old && { name: "web" }), active: true, events: ["pull_request", "pull_request_review", "push"], config: { url, content_type: "json", insecure_ssl: "0", secret: value } });
      for (const x of [p.staging, p.base]) if (!(await g("GET", `/repos/${p.repo}/branches/${encodeURIComponent(x)}`, undefined, true))) bad.push(`${p.name} has no branch ${x}`);
      if (!(await g("GET", `/repos/${kit}/contents/factory/projects/${p.repo.split("/")[1]}/profile.env`, undefined, true))) bad.push(`${p.name} has no test set-up in ${kit}`);
    } catch (e) { if (!(e instanceof Refused)) throw e; bad.push(`${p.name}: GitHub answered ${e.status}. The key needs the rights Webhooks (read and write) and Contents (read) there`); }
    await save("Connected GitHub's repositories", { settings: { kit, address: `${d.address}/dispatch` }, projects: list, without: now.projects.map((p: any) => p.project).filter((p: string) => !list.some(x => x.project === p)), problems: [{ kind: "github-hook", problem: bad.length ? `GitHub: ${bad.join("; ")}`.slice(0, 1000) : null }] }); if (b.held === true) await giveBack(t); return {};
  },
  "app.save": async ({ b, save }) => {
    const p = provider(b.provider), id = text(b.id); need(/^[A-Za-z0-9._-]{8,200}$/.test(id), "That is not the client ID of a registered app"); await save(`Registered Showrunner with ${NAMES[p]}`, { keys: [{ kind: `${p}-app`, value: `${id} ${secret(b.key, "the client secret of a registered app")}` }] }); return {};
  },
  "sign.start": async ({ d, b, sign }) => {
    const p = provider(b.provider), { id } = app(d, p), back = text(b.back, 500), state = `sr-${fresh()}`, verifier = fresh(); need(BACK.test(back), "The address of this page is not understood"); await sign("start", { hash: await sha256(state), provider: p, verifier, back });
    const q = new URLSearchParams({ client_id: id, redirect_uri: back, state }); if (p === "clickup") return { go: `https://app.clickup.com/api?${q}` };
    q.set("scope", "repo"); q.set("code_challenge_method", "S256"); q.set("code_challenge", btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")); return { go: `https://github.com/login/oauth/authorize?${q}` };
  },
  "sign.done": async t => {
    const { d, b, sign } = t, state = text(b.state), code = text(b.code, 2000), row = /^sr-[A-Za-z0-9_-]{40,}$/.test(state) ? await sign("take", { hash: await sha256(state) }) : {}; need(row.provider, "This sign-in did not begin here, is too old or was used already. Press the button again");
    const p = provider(row.provider); if (!code) return { signed: p, stopped: true }; const { token, scope } = await answers(access(d, p, code, row), NAMES[p]); if (p === "clickup") return { signed: p, ...(await useClickup(t, `Bearer ${token}`)) };
    await sign("hold", { value: token }); try { need(scope.split(/[ ,]+/).includes("repo"), "GitHub gave fewer rights than were asked for, so the repositories cannot be connected"); return { signed: p, repos: await repositories(github(d, token)) }; } catch (e) { await giveBack(t); throw e; }
  },
  "sign.drop": async t => { await giveBack(t); return {}; },
  "claude.people": async ({ d, now }) => { need(d.keys["clickup:"] && now.settings?.capacity_list, "Choose the lists in ClickUp first: the engineers come from there"); return { people: (await answers(clickup(d.keys["clickup:"]!, d.http).list(now.settings.capacity_list))).map(readEngineer).filter((e: any) => e.id).map((e: any) => ({ id: String(e.id), name: e.name })) }; },
  "claude.environments": async ({ d, b, save }) => { await save("Changed the environments", { settings: { environments: machines(b.environments), address: `${d.address}/dispatch` } }); return {}; },
  // It is not tried: that would start a real session.
  "claude.routine": async ({ b, now, save }) => {
    const id = text(b.id), key = secret(b.key, "the key of a scheduled task"), who = text(b.engineer), where = text(b.environment), alone = b.investigate === true ? "investigate" : b.alarms === true ? "alarms" : "", name = alone || `${who}:${where}`; need(/^trig_[A-Za-z0-9_-]{3,80}$/.test(id), "The number of a scheduled task begins with trig_");
    if (!alone) { need(/^\d{1,20}$/.test(who), "Choose the engineer"); need(Object.hasOwn(now.settings?.environments ?? {}, where), "Choose one of the environments"); }
    await save(alone ? `Saved the key that starts ${alone === "alarms" ? "the looks at new alarms" : "investigations"}` : `Saved the key that starts sessions for ${text(b.name, 80) || who} in ${where}`, { keys: [{ kind: "routine", name, value: `${id} ${key}` }] }); return {};
  },
  "claude.sessions": async ({ d, now, save }) => {
    need(now.projects.length, "Choose the repositories first"); const made: [string, string][] = now.projects.map((p: any) => [p.project, fresh()]);
    await save("Made new reporting keys for the sessions", { senders: await Promise.all(made.map(async ([project, k]) => ({ project, hash: await sha256(k) }))) });
    return { once: [`FACTORY_EVENTS_URL=${d.address}/events`, `FACTORY_CHECK_URL=${d.address}/dispatch/check`, ...made.map(([p, k]) => `FACTORY_EVENTS_KEY_${caps(p)}=${k}`)].join("\n") };
  },
  "key.save": async ({ b, now, save }) => {
    const name = text(b.name, 100), project = text(b.project) || null; need(/^[A-Z][A-Z0-9_]{1,60}$/.test(name), "The name has capital letters, digits and _ only, such as NPM_TOKEN"); need(!OWN.test(name), "This name is used by the programs of a session. Take another one"); need(!project || now.projects.some((p: any) => p.project === project), "Choose one of the projects");
    const value = typeof b.key === "string" ? b.key : ""; need(value.length > 0 && value.length <= 8000 && !value.includes("\0"), "Give the key itself"); await save(`Saved the key ${name}`, { keys: [{ kind: "key", name, value, project, sessions: b.sessions === true }] }); return {};
  },
  /** The sign-ins of a test customer on staging, one for each role that it has. Without a role: the usual one. All of them or none are saved. */
  "signins.save": async ({ b, now, save }) => {
    const project = text(b.project) || null, list: any[] = Array.isArray(b.signins) ? b.signins : [], seen = new Set<string>(); need(!project || now.projects.some((p: any) => p.project === project), "Choose one of the projects"); need(list.length > 0 && list.length <= 20, "Give at least one sign-in");
    const keys = list.flatMap(s => {
      const role = text(s?.role, 40), tail = role && `_${caps(role)}`, user = text(s?.user), password = typeof s?.password === "string" ? s.password : ""; need(!role || /^[A-Za-z][A-Za-z0-9 _-]*$/.test(role), "A role has letters, digits and spaces only, such as Shop Admin"); need(!seen.has(tail), `Two sign-ins have the role ${role || "without a name"}`); seen.add(tail);
      need(user && password && password.length <= 1000 && !password.includes("\0"), `Give user and password${role && ` for ${role}`}`); return [["USER", user], ["PASSWORD", password]].map(([k, value]) => ({ kind: "key", name: `FACTORY_TEST_${k}${tail}`, value, project, sessions: true }));
    });
    await save(`Saved the staging sign-in${list.length > 1 ? "s" : ""}${list.some(s => text(s.role)) ? ` for ${list.map(s => text(s.role, 40) || "the usual user").join(", ")}` : ""}`, { keys }); return {};
  },
  "alarm.make": async ({ d, save }) => { const k = fresh(); await save("Made a new key for alarms", { alarm: { hash: await sha256(k), source: "hand" } }); return { once: k, address: `${d.address}/dispatch/alarm`, payload: PAYLOAD }; },
  // For the stack that a person starts in AWS from the page. A new one stops the one before, and nobody else's.
  "aws.make": async ({ d, save }) => { const k = fresh(); await save("Made the address for AWS's alarms", { alarm: { hash: await sha256(k), source: "aws" } }); return { once: `${d.address}/dispatch/alarm/${k}` }; },
  // Like GitHub's key, those of Datadog are used in this moment and never kept.
  "datadog.look": async ({ d, b }) => ({ monitors: (await monitors(datadog(d, b))).map(seen) }),
  "datadog.save": async ({ d, b, now, save }) => {
    const g = datadog(d, b), wanted: unknown[] = Array.isArray(b.monitors) ? b.monitors : [], more = services(b.services ?? [], now.projects.map((p: any) => p.project)), all = await monitors(g); need(wanted.every(id => all.some(m => String(m.id) === id)), "One of these monitors is gone from Datadog. Look again");
    const url = `${d.address}/dispatch/alarm`, path = "/integration/webhooks/configuration/webhooks", there = await answers(g("GET", `${path}/${HOOK}`, undefined, true), "Datadog"), key = fresh(), hook = { name: HOOK, url, encode_as: "json", payload: PAYLOAD, custom_headers: JSON.stringify({ Authorization: `Bearer ${key}` }) };
    need(!there || there.url === url, `Datadog has a webhook with the name ${HOOK} already, and it goes somewhere else`);
    await answers(there ? g("PUT", `${path}/${HOOK}`, hook) : g("POST", path, hook), "Datadog");
    // Listed is only what really sends here, not what could not be changed.
    const sending = new Set(all.filter(m => MENTION.test(String(m.message ?? "")))), sends = (also: (m: any) => boolean = () => true) => ({ datadog: all.filter(m => sending.has(m) && also(m)).map(m => ({ ref: String(m.id), name: text(m.name, 200) || `Monitor ${m.id}` })) });
    const before = (x: any) => now.services.find((s: any) => s.name === x.name), none = (s: any) => Array.isArray(b.none) && b.none.includes(s.name);
    // The person of a service is chosen elsewhere and stays, also when it belongs to no project.
    const kept = now.services.filter((s: any) => !more.some(x => x.name === s.name) && (!none(s) || s.person)).map((s: any) => (none(s) ? { ...s, project: null } : s)); await save("Connected Datadog", { alarm: { hash: await sha256(key), source: "datadog" }, services: [...kept, ...more.map(x => ({ ...x, person: before(x)?.person ?? null, person_name: before(x)?.person_name ?? null }))], subscriptions: sends(m => wanted.includes(String(m.id))) });
    const bad: string[] = []; let changed = 0;
    for (const m of all) { const on = wanted.includes(String(m.id)), was = String(m.message ?? ""); if (on === MENTION.test(was)) continue;
      try { const is = await g("PUT", `/monitor/${encodeURIComponent(m.id)}`, { message: on ? `${was}\n@webhook-${HOOK}` : was.replace(MENTION, "") }); changed++; if (on) sending.add(m); else sending.delete(m); if (!same(m, is)) { bad.push(`${m.name}: more than its message changed in Datadog. Look at it there. The monitors after it were left alone`); break; } }
      catch (e) { if (!(e instanceof Refused)) throw e; bad.push(`${m.name}: Datadog answered ${e.status}`); } }
    if (changed) await save(`Changed the message of ${changed} ${changed === 1 ? "monitor" : "monitors"} in Datadog`, { subscriptions: sends() }); return { changed, bad };
  },
  /** Which project an alarm belongs to: by the name of the service or function that it speaks of. */
  "alarm.services": async ({ b, d, now, save }) => {
    const list = services(b.services, now.projects.map((p: any) => p.project)), names = new Map<string, string>(now.services.filter((s: any) => s.person).map((s: any) => [s.person, s.person_name]));
    if (list.some(s => s.person && !names.has(s.person))) for (const p of await people(d, now)) names.set(p.id, p.name);
    need(list.every(s => !s.person || names.has(s.person)), "This person is not in your ClickUp workspace"); await save("Changed where alarms go", { services: list.map(s => ({ ...s, person_name: s.person && names.get(s.person) })) }); return {};
  },
  /** Everybody who can be given a ticket. */
  "alarm.people": async ({ d, now }) => ({ people: await people(d, now) }),
  // The user and the password of a staging sign-in go together.
  drop: async ({ b, now, save }) => {
    const kind = text(b.kind), name = text(b.name); need(has(now, kind, name), "That is not connected"); const both = kind === "key" ? /^FACTORY_TEST_(?:USER|PASSWORD)(|_.+)$/.exec(name) : null; need(["key", "routine", "clickup-bot", "clickup-app", "github-app"].includes(kind) || !now.settings?.enabled, "Switch Showrunner off first");
    await save(`Removed ${both ? `the staging sign-in${both[1] && ` for ${both[1].slice(1).replaceAll("_", " ").toLowerCase()}`}` : kind === "key" ? `the key ${name}` : kind === "routine" ? "a key that starts sessions" : kind === "clickup-bot" ? "the bot that answers alarms" : kind.endsWith("-app") ? `the registration with ${NAMES[provider(kind.slice(0, -4))]}` : kind.startsWith("clickup") ? "ClickUp" : "GitHub"}`, { drop: both ? ["USER", "PASSWORD"].map(k => ({ kind, name: `FACTORY_TEST_${k}${both[1]}` })) : kind === "clickup" ? [{ kind }, { kind: "clickup-hook" }] : [{ kind, name }], ...(kind === "clickup-bot" && { subscriptions: { chat: [] } }) }); return {};
  },
  // Settings of an organisation without any key, from a file that lies outside this product.
  import: async ({ d, b, save }) => {
    const f = b.file; need(f && typeof f === "object", "The file is not understood"); const s: Record<string, unknown> = { address: `${d.address}/dispatch` }, take = (to: string, v: unknown, form: RegExp) => { if (v === undefined || v === null || v === "") return; need(typeof v === "string" && form.test(v), `The file has a wrong value for ${to}`); s[to] = v; }, id = /^[A-Za-z0-9_-]{1,60}$/;
    take("workspace", f.workspace, id); take("delivery_list", f.delivery, id); take("capacity_list", f.capacity, id); take("triage_list", f.triage, id); take("alarm_channel", f.alarms, id); take("kit", f.kit, REPO); if (f.environments) s.environments = machines(f.environments);
    await save("Loaded settings from a file", { settings: s, projects: projects(f.projects ?? []) }); return {};
  },
  switch: async ({ b, now, save }) => {
    if (b.on !== true) { need(now.settings, "It is off already"); await save("Switched Showrunner off", { settings: { enabled: false } }); return {}; }
    const no = lacking(now); need(!no.length, `Not yet: ${no.join(". ")}`); const key = fresh();
    await save("Switched Showrunner on", { settings: { enabled: true }, ...(!now.clock && { clock: { key, hash: await sha256(key) } }) }); return {};
  },
};
const people = async (d: Desk, now: any): Promise<{ id: string; name: string }[]> => {
  need(d.keys["clickup:"] && now.settings?.workspace, "Connect ClickUp first"); const team = ((await answers(clickup(d.keys["clickup:"]!, d.http).call("GET", "/team"))).teams as any[]).find(t => String(t.id) === now.settings.workspace);
  return ((team?.members ?? []) as any[]).filter(m => m?.user?.id).map(m => ({ id: String(m.user.id), name: text(m.user.username, 80) || text(m.user.email, 80) || String(m.user.id) })).sort((a, b) => a.name.localeCompare(b.name));
};
const teams = async (c: ReturnType<typeof clickup>) => ((await c.call("GET", "/team")).teams as any[]).map(t => ({ id: String(t.id), name: String(t.name) }));
