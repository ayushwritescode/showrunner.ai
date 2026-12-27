// The page talks to the real service here; only the database and the other services are stand-ins, in the memory of this page.
import { desk, type Keys } from "../../automation/server/connect.ts";
import type { DeskAnswer } from "../../apps/explorer/src/source.ts";

const monitors = [{ id: 1, name: "Errors in the shop", type: "log alert", query: "a", message: "Look", tags: ["service:Shop.Api", "env:production"] }, { id: 2, name: "Slow answers", type: "metric alert", query: "b", message: "Slow", tags: [] }];
const at = () => new Date().toISOString(), keys: Keys = {}, repos = ["example/shop-api", "example/trips-api", "example/set-ups"];
const now: any = { settings: null, projects: [], connections: [], senders: [], services: [], alarm: false, clock: false, log: [] }; let refuse = 0; const sent: { url: string; method: string }[] = [];
const http = async (url: string, init: any = {}): Promise<Response> => {
  const p = new URL(url).pathname, m = init.method ?? "GET", ok = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status }); sent.push({ url, method: m }); if (refuse) return ok({}, refuse);
  if (p.endsWith("/monitor")) return ok(monitors); if (p.includes("/monitor/")) return ok(Object.assign(monitors.find(x => p.endsWith(`/${x.id}`))!, JSON.parse(init.body))); if (p.includes("/integration/webhooks/")) return m === "GET" ? ok({}, 404) : ok({});
  if (p.endsWith("/oauth/token")) return ok({ access_token: "planted-clickup-access" }); if (p === "/login/oauth/access_token") return ok({ access_token: "planted-github-access", scope: "repo" });
  if (p === "/user/repos") return ok(repos.map(full_name => ({ full_name, default_branch: "main", permissions: { admin: true } }))); if (p.endsWith("/hooks")) return ok(m === "GET" ? [] : {});
  if (p.includes("/contents/")) return p.includes("trips") ? ok({}, 404) : ok({}); if (p.startsWith("/repos/")) return ok({});
  if (p.endsWith("/user")) return ok({ user: { username: "Showrunner bot" } }); if (p.endsWith("/team")) return ok({ teams: [{ id: "w1", name: "Example", members: [{ user: { id: 1002, username: "Engineer Two" } }, { user: { id: 1001, username: "Engineer One" } }] }] }); if (p.endsWith("/webhook")) return ok(m === "GET" ? { webhooks: [] } : { webhook: { id: "h1", secret: "hook-secret-of-the-demo" } });
  if (p.endsWith("/space")) return ok({ spaces: [{ id: "s1", name: "Work" }] }); if (p.endsWith("/folder")) return ok({ folders: [{ name: "Factory", lists: ["Delivery", "Capacity", "Triage"].map((name, i) => ({ id: `${i + 1}`, name })) }] }); if (p.endsWith("/space/s1/list")) return ok({ lists: [] });
  if (p.endsWith("/channels")) return ok({ data: ["alarms", "general", "releases", "alarms staging", "design", "support", "sales", "random", "backend", "web"].map((name, i) => ({ id: `c${i + 1}`, name })) }); if (p.endsWith("/messages")) return ok({ data: [] }); if (p.endsWith("/field")) return ok({ fields: ["Command", "Project", "Run", "Blocker", "Production request"].map(name => ({ name })) });
  return ok({ last_page: true, tasks: [{ id: "e1", name: "Engineer One", custom_fields: [{ name: "Engineer", type: "users", value: [{ id: 1001, username: "Engineer One" }] }] }] });
};
const ask = async (_u: string, _o: string, what: string, p: any = {}) => {
  if (what === "look") return structuredClone(now); const same = (x: any) => (c: any) => c.kind === x.kind && c.name === (x.name ?? "");
  if (p.settings) now.settings = { enabled: false, workspace: "", delivery_list: "", capacity_list: "", environments: {}, ...now.settings, ...p.settings }; if (p.projects) now.projects = [...now.projects.filter((x: any) => !p.projects.some((y: any) => y.project === x.project)), ...p.projects].filter((x: any) => !p.without?.includes(x.project));
  for (const k of p.keys ?? []) { keys[`${k.kind}:${k.name ?? ""}`] = k.value; now.connections = [...now.connections.filter((c: any) => !same(k)(c)), { kind: k.kind, name: k.name ?? "", project: k.project, sessions: !!k.sessions, by: "Engineer One", at: at() }]; }
  for (const x of p.drop ?? []) { delete keys[`${x.kind}:${x.name ?? ""}`]; now.connections = now.connections.filter((c: any) => !same(x)(c)); } for (const x of p.problems ?? []) { const c = now.connections.find(same(x)); if (c) c.problem = x.problem; }
  if (p.senders) now.senders = p.senders.map((x: any) => x.project); if (p.services) now.services = p.services; for (const [source, l] of Object.entries<any[]>(p.subscriptions ?? {})) now.subscriptions = [...(now.subscriptions ?? []).filter((x: any) => x.source !== source), ...l.map(x => ({ source, name: x.name, at: at(), heard_at: null }))]; if (p.alarm) { now.alarm = true; now.alarm_from = [...(now.alarm_from ?? []).filter((x: any) => x.source !== p.alarm.source), { source: p.alarm.source, heard_at: null }]; } if (p.clock) now.clock = true; now.log.unshift({ what: p.what, by: "Engineer One", at: at() }); return {};
};
// A sign-in leaves the page and comes back, so what the store knew waits in this tab.
let begun: any = null, held = ""; try { const was = JSON.parse(sessionStorage.getItem("demo") ?? "null"); sessionStorage.removeItem("demo"); if (was) { begun = was.begun; Object.assign(now, was.now); Object.assign(keys, was.keys); } } catch { /* a new tab */ }
const sign = async (_u: string, _o: string, what: string, p: any = {}): Promise<any> => {
  if (what === "start") { sessionStorage.setItem("demo", JSON.stringify({ begun: p, now, keys })); return {}; } if (what === "take") { const x = begun; begun = null; return x?.hash === p.hash ? x : {}; }
  if (what === "hold") held = p.value; if (what === "late") held = ""; return what === "held" ? { value: held || undefined } : {};
};
export const demo = { sent, monitors, now, refuse(n: number) { refuse = n; }, repos };
export async function answer(b: object): Promise<DeskAnswer> {
  const r = await desk({ person: async () => "u1", ask, keys, http, log: () => {}, sign, left: async () => [], address: "https://showrunner.example.test/functions/v1" }, "signed-in", b); if (r.status !== 200) throw new Error((r.body as any).error); return r.body as DeskAnswer;
}
