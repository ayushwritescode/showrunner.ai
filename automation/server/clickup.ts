// Talks to ClickUp. Writes only what differs, so the same order carried out twice changes nothing the second time.
import { field } from "../clickup.ts";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export class Refused extends Error { status: number; constructor(status: number, what: string) { super(`ClickUp answered ${status} to ${what}`); this.status = status; } }
/** An order for one ticket. `was`: the command that was read when it was decided. A newer command of a person is never wiped out. */
export interface Order { status?: string; reason?: string; clearCommand?: true; clearStop?: true; engineer?: string; fields?: Record<string, string | number>; was?: string }
/** What a person asked for on the dashboard, and the state that the page showed at that moment. */
export interface Press { id: number; command: string; seen: string; stopped: boolean; by: string }
export interface Message { id: string; text: string; at: number }
export interface Write { method: "PUT" | "POST" | "DELETE"; path: string; body?: object }

export function differences(raw: any, o: Order): { writes: Write[]; missing: string[] } {
  const writes: Write[] = [], missing: string[] = [], id = encodeURIComponent(raw.id);
  const put: Record<string, unknown> = {}, engineer = Number(o.engineer);
  if (o.status && String(raw.status?.status ?? "").toLowerCase() !== o.status.toLowerCase()) put.status = o.status;
  if (engineer && !(raw.assignees ?? []).some((a: any) => Number(a.id) === engineer)) put.assignees = { add: [engineer], rem: [] };
  if (Object.keys(put).length) writes.push({ method: "PUT", path: `/task/${id}`, body: put });
  const { Command: command, ...rest } = o.fields ?? {}, now = field(raw, "Command");
  const want: [string, string | number | false | null][] = [...(o.status || o.reason ? [["Blocker", o.reason ?? null] as [string, string | null]] : []), ...Object.entries(rest), ...(o.clearStop ? [["Session stopped", false] as [string, false]] : [])];
  // The command comes last: whoever reads it finds everything else in place.
  if (command !== undefined) { if (now === undefined) want.push(["Command", command]); } else if (o.clearCommand && now !== undefined && (o.was === undefined || String(now).toLowerCase() === o.was.toLowerCase())) want.push(["Command", null]);
  for (const [name, value] of want) {
    const f = raw.custom_fields?.find((x: any) => String(x?.name).trim().toLowerCase() === name.toLowerCase());
    if (!f) { missing.push(name); continue; }
    const has = field(raw, name), path = `/task/${id}/field/${encodeURIComponent(f.id)}`;
    if (value === null || value === "") { if (has !== undefined) writes.push({ method: "DELETE", path }); continue; }
    if (value === false ? !has : String(has ?? "") === String(value)) continue;
    const option = f.type === "drop_down" ? f.type_config?.options?.find((x: any) => String(x.name).toLowerCase() === String(value).toLowerCase())?.id : undefined;
    if (f.type === "drop_down" && !option) { missing.push(`${name}: ${value}`); continue; }
    writes.push({ method: "POST", path, body: { value: option ?? (f.type === "number" ? Number(value) : value) } });
  }
  return { writes, missing };
}

// A session's own steps change between a look and a press, and no order depends on them. ClickUp itself knows only "Building" for most of them.
const STILL = ["open", "queued", "on hold", "needs attention", "production pr", "cancelled", "released"], place = (s: string) => (s === "open" ? "queued" : STILL.includes(s) ? s : "at work");
/** The commands that may stand in the field for this state. Any other one is newer than what the person saw. */
const STANDING: Record<string, string[]> = { "on hold": ["Hold"], "needs attention": ["Cancel", "Retry", "Reassign"] };
/** Why an order from the dashboard does not fit the ticket any more. Null: write it. */
export function unfit(raw: any, list: string, p: Press): string | null {
  if (!raw) return "The ticket is gone from ClickUp";
  if (String(raw.list?.id ?? "") !== list) return "The ticket is not in the list that the factory works on";
  const now = field(raw, "Command"), f = raw.custom_fields?.find((x: any) => String(x?.name).trim().toLowerCase() === "command"), is = String(raw.status?.status ?? "").toLowerCase(), seen = p.seen.toLowerCase();
  if (!f?.type_config?.options?.some((o: any) => o.name === p.command)) return `ClickUp's field "Command" has no choice "${p.command}"`;
  if (now === p.command) return null; // written before, and only the answer was lost
  if (place(is) !== place(seen)) return `The ticket has moved on: ${raw.status?.status}`;
  if (now !== undefined && now !== "Ready" && !STANDING[place(is)]?.includes(now)) return `Somebody has given the command ${now} meanwhile`;
  return null;
}

export function clickup(token: string, http: Fetch, at = "https://api.clickup.com") {
  const call = async (method: string, path: string, body?: object, version = "v2"): Promise<any> => {
    const r = await http(`${at}/api/${version}${path}`, { method, redirect: "error", signal: AbortSignal.timeout(15_000), headers: { authorization: token, "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
    if (!r.ok) { await r.body?.cancel(); throw new Refused(r.status, `${method} ${path.split("?")[0]}`); }
    const s = await r.text(); return s ? JSON.parse(s) : {};
  };
  const list = async (id: string): Promise<any[]> => {
    const all: any[] = [];
    for (let page = 0; page < 50; page++) { const r = await call("GET", `/list/${encodeURIComponent(id)}/task?page=${page}&subtasks=true&include_closed=false&include_markdown_description=true`); all.push(...r.tasks); if (r.last_page === true || r.tasks.length < 100) return all; }
    throw new Error("This ClickUp list is too long");
  };
  const task = async (id: string): Promise<any | null> => { try { return await call("GET", `/task/${encodeURIComponent(id)}?include_markdown_description=true`); } catch (e) { if (e instanceof Refused && e.status === 404) return null; throw e; } };
  return { call, list, task,
    write: async (id: string, o: Order): Promise<string[]> => { const raw = await task(id); if (!raw) return []; const d = differences(raw, o); for (const w of d.writes) await call(w.method, w.path, w.body); return d.missing; },
    /** The only write that replaces a command: a person gave the new one, and it was checked against what the person saw. */
    press: async (id: string, listId: string, p: Press): Promise<string | null> => {
      const raw = await task(id), no = unfit(raw, listId, p); if (no) return no;
      const f = (name: string) => raw.custom_fields.find((x: any) => String(x?.name).trim().toLowerCase() === name), stop = f("session stopped"), command = f("command");
      if (p.stopped) { if (!stop) return 'ClickUp has no field "Session stopped"'; await call("POST", `/task/${encodeURIComponent(id)}/field/${encodeURIComponent(stop.id)}`, { value: true }); }
      if (field(raw, "Command") !== p.command) await call("POST", `/task/${encodeURIComponent(id)}/field/${encodeURIComponent(command.id)}`, { value: command.type_config.options.find((o: any) => o.name === p.command).id });
      return null;
    },
    comment: (id: string, text: string) => call("POST", `/task/${encodeURIComponent(id)}/comment`, { comment_text: text, notify_all: false }),
    say: (workspace: string, channel: string, text: string) => call("POST", `/workspaces/${encodeURIComponent(workspace)}/chat/channels/${encodeURIComponent(channel)}/messages`, { type: "message", content: text, content_format: "text/plain" }, "v3"),
    /** Every open ticket of the space that this list is in, the last changed first. */
    around: async (workspace: string, listId: string): Promise<{ id: string; title: string; status: string; delivery: boolean }[]> => {
      const space = (await call("GET", `/list/${encodeURIComponent(listId)}`)).space?.id, all: any[] = []; if (!space) return [];
      for (let page = 0; page < 5; page++) { const r = await call("GET", `/team/${encodeURIComponent(workspace)}/task?space_ids%5B%5D=${encodeURIComponent(space)}&subtasks=true&include_closed=false&order_by=updated&page=${page}`); all.push(...r.tasks); if (r.last_page === true || r.tasks.length < 100) break; }
      return all.map(t => ({ id: String(t.id), title: String(t.name), status: String(t.status?.status ?? ""), delivery: String(t.list?.id) === listId }));
    },
    /** The newest messages of a channel, newest first. */
    messages: async (workspace: string, channel: string): Promise<Message[]> => ((await call("GET", `/workspaces/${encodeURIComponent(workspace)}/chat/channels/${encodeURIComponent(channel)}/messages?limit=100&content_format=text%2Fplain`, undefined, "v3")).data ?? []).map((m: any) => ({ id: String(m.id), text: String(m.content ?? ""), at: Number(m.date) })),
    reply: (workspace: string, message: string, text: string) => call("POST", `/workspaces/${encodeURIComponent(workspace)}/chat/messages/${encodeURIComponent(message)}/replies`, { type: "message", content: text, content_format: "text/plain" }, "v3"),
    create: async (listId: string, t: { name: string; description: string; tag: string; priority: number; status: string; fields: Record<string, string>; person?: string }): Promise<string> => {
      const known = (await call("GET", `/list/${encodeURIComponent(listId)}/field`)).fields as any[];
      const custom_fields = Object.entries(t.fields).flatMap(([name, v]) => { const f = known.find(x => x.name === name), value = f?.type === "drop_down" ? f.type_config?.options?.find((o: any) => o.name === v)?.id : v; return f && value ? [{ id: f.id, value }] : []; });
      const make = (assignees?: number[]) => call("POST", `/list/${encodeURIComponent(listId)}/task`, { name: t.name, description: t.description, tags: [t.tag], priority: t.priority, status: t.status, custom_fields, ...(assignees && { assignees }) });
      // Somebody who left, or who may not see the list, must not cost the ticket: then it comes without a person.
      return String((await (t.person ? make([Number(t.person)]).catch(e => { if (e instanceof Refused && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) return make(); throw e; }) : make())).id);
    } };
}
export type ClickUp = ReturnType<typeof clickup>;
