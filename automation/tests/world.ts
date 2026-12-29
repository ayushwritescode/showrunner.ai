// Stand-ins for ClickUp and Claude, as far as the dispatcher uses them.
import { field } from "../clickup.ts";
const TEXT = ["Run", "Branch", "Session", "Staging request", "Production request", "Tested revision", "Blocker", "Returned because"], NUMBER = ["Attempt", "Corrections", "Cycle"];
export class World {
  tasks = new Map<string, any>(); fired: { url: string; text: string }[] = []; said: string[] = []; chat: { id: string; content: string; date: number }[] = []; replies: { to: string; text: string; key: string }[] = []; posts: { text: string; key: string }[] = []; shut = false; writes = 0; down = false; noStatus = false;
  fire?: () => Response; onFire?: () => Promise<void>; other?: (url: URL, init?: RequestInit) => Promise<Response | undefined>;
  constructor(ticket: any, engineer: any) { this.add(ticket, "L1"); this.add(engineer, "L2"); }
  fields(set: Record<string, string>) { const t = { custom_fields: [{ name: "Command", type: "drop_down", type_config: { options: ["Ready", "Hold", "Retry", "Resume", "Cancel"].map((name, orderindex) => ({ id: `c${orderindex}`, name, orderindex })) } }] as any[] }; for (const [k, v] of Object.entries(set)) this.set(t, k, v); return t.custom_fields; }
  add(t: any, list: string) { t.list = list; t.assignees = []; t.status ??= { status: "Open" }; for (const n of [...TEXT, ...NUMBER]) if (!t.custom_fields.some((f: any) => f.name === n)) t.custom_fields.push({ name: n, type: TEXT.includes(n) ? "text" : "number" }); for (const f of t.custom_fields) f.id = `f-${f.name}`; this.tasks.set(t.id, t); return t; }
  value(t: any, name: string) { const v = field(t, name); return v === undefined ? undefined : String(v); }
  set(t: any, name: string, v: any) { const f = t.custom_fields.find((f: any) => f.name === name); f.value = f.type === "drop_down" && v !== undefined ? f.type_config.options.find((o: any) => o.name === v || o.id === v).orderindex : v; }
  http = async (address: string, init?: RequestInit): Promise<Response> => {
    const u = new URL(address), m = init?.method ?? "GET", b = init?.body ? JSON.parse(String(init.body)) : undefined, ok = (x: unknown = {}, status = 200) => new Response(JSON.stringify(x), { status });
    const more = await this.other?.(u, init); if (more) return more;
    if (u.host === "api.anthropic.com") { this.fired.push({ url: address, text: b.text }); await this.onFire?.(); return this.fire?.() ?? ok({ type: "routine_fire", claude_code_session_id: `cse_${this.fired.length}`, claude_code_session_url: `https://claude.ai/code/cse_${this.fired.length}` }); }
    if (this.down) return ok({}, 500);
    const p = u.pathname.replace(/^\/api\/v\d/, ""); if (m !== "GET") this.writes++; let x: RegExpExecArray | null;
    if ((x = /^\/list\/(\w+)\/task$/.exec(p)) && m === "GET") { const all = [...this.tasks.values()].filter(t => t.list === x![1] && t.status.type !== "closed"), page = Number(u.searchParams.get("page")); const marked = u.searchParams.get("include_markdown_description") === "true"; return ok({ tasks: structuredClone(all.slice(page * 100, page * 100 + 100)).map((t: any) => ({ ...t, ...(marked && t.marked && { markdown_description: t.marked }) })), last_page: all.length <= page * 100 + 100 }); }
    if (/^\/list\/\w+$/.test(p) && m === "GET") return ok({ space: { id: "s1" } }); if (/^\/team\/\w+\/task$/.test(p)) return ok({ tasks: u.searchParams.get("space_ids[]") === "s1" ? [...this.tasks.values()].filter(t => t.list !== "L2" && t.status.type !== "closed").map(t => ({ ...t, list: { id: t.list } })) : [], last_page: true });
    if ((x = /^\/list\/(\w+)\/field$/.exec(p))) return ok({ fields: [{ id: "f-Project", name: "Project", type: "drop_down", type_config: { options: [{ id: "p0", name: "shop" }] } }] });
    if ((x = /^\/list\/(\w+)\/task$/.exec(p))) { const id = `new${this.tasks.size}`; this.add({ id, name: b.name, status: { status: b.status.toLowerCase() }, custom_fields: (b.custom_fields ?? []).map((f: any) => ({ name: f.id.replace(/^f-/, ""), type: "drop_down", type_config: { options: [{ id: f.value, name: "shop", orderindex: 0 }] }, value: 0 })), tags: (b.tags ?? []).map((name: string) => ({ name })), sent: b }, x[1]!); return ok({ id }); }
    if (m === "POST" && /\/chat\/channels\/C2\/messages$/.test(p)) { if (this.shut) return ok({}, 403); this.posts.push({ text: b.content, key: new Headers(init?.headers).get("authorization") ?? "" }); return ok({ id: "p" }, 201); }
    if (/\/chat\/channels\/C2\/messages$/.test(p)) return ok({ data: this.chat }); const under = /\/chat\/messages\/(\w+)\/replies$/.exec(p); if (under) { this.replies.push({ to: under[1]!, text: b.content, key: new Headers(init?.headers).get("authorization") ?? "" }); return ok({ id: "r" }, 201); }
    if (/\/chat\/channels\/C1\/messages$/.test(p)) { this.said.push(b.content); return ok({}, 201); }
    const t = this.tasks.get(/^\/task\/([^/]+)/.exec(p)?.[1] ?? ""); if (!t) return ok({}, 404);
    if ((x = /\/field\/(.+)$/.exec(p))) { const f = t.custom_fields.find((f: any) => f.id === decodeURIComponent(x![1]!)); if (!f) return ok({}, 400); if (m === "DELETE") delete f.value; else this.set(t, f.name, b.value); return ok(); }
    if (m === "PUT" && this.noStatus) return ok({ err: "Status not found" }, 400);
    if (m === "PUT") { if (b.status) t.status = { status: b.status.toLowerCase() }; /* as ClickUp keeps it */ for (const id of b.assignees?.add ?? []) t.assignees.push({ id }); }
    return ok({ ...structuredClone(t), list: { id: t.list } });
  };
}
