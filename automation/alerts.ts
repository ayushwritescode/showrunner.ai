// Turns an alarm of Datadog or CloudWatch into one form and puts it to the others of its kind. An alarm never starts work and makes
// no ticket by itself: sort.ts lets an agent look at each new kind. The text of an alarm is only data, and secrets and addresses are taken out of it first.
import { redact, redactLong } from "../contracts/redact.ts";

export interface Service { name: string; project?: string; /** who gets the tickets of its alarms */ person?: string; environment?: Alarm["environment"] }
export interface Alarm { key: string; source: "datadog" | "cloudwatch"; monitor: string; title: string; service: string; project?: string; /** who gets its ticket */ owner?: string; environment: "production" | "staging" | "unknown"; recovered: boolean; version?: string; url?: string; text: string; /** the whole message of the monitor, line by line, when it was sent along */ message?: string }
/** One kind of alarm: the same error at the same place, whoever counts it. */
export interface Group {
  key: string; kind: "group"; /** monitor, service and environment */ base: string; state: "waiting" | "settled"; count: number; since: string; at: string; quiet: boolean;
  source: Alarm["source"]; title: string; service: string; environment: Alarm["environment"]; says: string; project?: string; owner?: string; version?: string; url?: string;
  /** since when it waits to be looked at, and how often it had come when it was looked at */ asked: string; looked?: number;
  ticket?: string | null; name?: string; why?: string;
}
const NEAR = 1_800_000, AGAIN = 5;
/** The message in the chat channel that brought this alarm: it names the monitor and the service, says that it went off, and came at that time. One monitor may watch several services, so a message about another one is never taken. */
export function messageOf(key: string, at: string, list: { id: string; text: string; at: number }[], used: string[] = []): { id: string; text: string } | undefined {
  const [source, monitor, service = "", where = ""] = key.split("|"), when = Date.parse(at); if (!monitor || (source === "datadog" && !/^[0-9a-z]+$/.test(monitor))) return undefined;
  const plain = (x: string) => x.toLowerCase().replace(/\\/g, ""), names = (x: string) => source === "datadog" ? new RegExp(`/monitors/${monitor}(?![0-9a-z])`).test(x) : x.replace(/[^a-z0-9._:-]+/g, "-").includes(monitor);
  const parts = service.split("."), ours = parts.map((_, i) => parts.slice(i).join(".")).filter(x => x.length > 3), mine = (x: string) => source !== "datadog" || !ours.length || ours.some(o => x.includes(o));
  const other = where === "staging" ? /\((prod|production|live)\)/ : where === "production" ? /\((staging|stage|stg)\)/ : /(?!)/;
  return list.filter(m => { const x = plain(m.text), first = x.trim().split("\n")[0]!; return !used.includes(m.id) && Math.abs(m.at - when) <= NEAR && names(x) && mine(x) && !other.test(x) && !/recovered|^\W*ok\b/.test(first); }).sort((a, b) => Math.abs(a.at - when) - Math.abs(b.at - when))[0];
}
/** What such a message says, up to its first link: behind that come addresses, and links that carry a key. */
export const wordsOf = (text: string) => { const own = text.replace(/\\/g, "").split(/\[?https?:|\bwww\./i)[0]!, whole = own.includes("\n") ? own.slice(0, own.lastIndexOf("\n")) : own; return line(whole, 1000); };
/** The same error reads the same, whatever numbers, ids and machines stand in it, and whether it is told for the first time or again. The kinds of answer 4xx and 5xx stay. */
export function sameness(says: string): string {
  const text = says.toLowerCase().replace(/^(\[?p\d\]?\s*)?\[?(re-?)?(triggered|warn|alarm)\b( on \{[^}]*\})?[\]:\s]*/, "").split(/(\s|\/)/).map(w => (/\d/.test(w) && !/^[45]\d\d\W?$/.test(w) ? "#" : w)).join("").replace(/[^a-z0-9#/._-]+/g, "-").replace(/^-|-$/g, ""); if (!text) return "-";
  let h = 5381; for (const c of text) h = (h * 33 + c.charCodeAt(0)) >>> 0; return `${text.slice(0, 60)}~${h.toString(36)}`;
}
/** The message of a monitor as people read it: without whom it tells, and without what Datadog adds below its own first link. */
const message = (v: unknown) => { const all = String(v ?? "").slice(0, 20_000).split(/\r?\n/), end = all.findIndex(x => /https:\/\/[a-z0-9.-]*datadoghq\.(com|eu)\//i.test(x)); return all.slice(0, end < 0 ? undefined : end).map(x => line(x.replace(/(^|\s)@[\w.+-]+(@[\w.-]+)?/g, "$1").replace(/%%%|\*\*/g, ""), 500)).filter(Boolean).slice(0, 12).join("\n"); };
const line = (v: unknown, n: number) => redactLong(String(v ?? ""), n).replace(/\s+/g, " ").trim().slice(0, n);
const environment = (v: unknown): Alarm["environment"] => (/^(prod|production|live)$/i.test(String(v)) ? "production" : /^(stage|staging|stg)$/i.test(String(v)) ? "staging" : "unknown");
const parse = (v: unknown): any => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return null; } };
const link = (v: unknown) => { const s = String(v ?? ""); return s.length <= 2000 && /^https:\/\/[a-z0-9.-]+\.(datadoghq\.(com|eu)|aws\.amazon\.com)\//i.test(s) ? redact(s) : undefined; };

/** Null when it is not an alarm that is known here. */
export function readAlarm(raw: unknown, services: Service[]): Alarm | { person: string } | null {
  const b = parse(raw); if (!b || typeof b !== "object") return null;
  const finish = (a: Omit<Alarm, "key" | "project" | "owner" | "environment">, env: unknown): Alarm => {
    const known = services.find(s => s.name.toLowerCase() === a.service.toLowerCase()), said = environment(env), where = said === "unknown" ? known?.environment ?? "unknown" : said;
    return { ...a, environment: where, ...(known?.project && { project: known.project }), ...(known?.person && { owner: known.person }), key: [a.source, a.monitor, a.service || "-", where].join("|").toLowerCase().replace(/[^a-z0-9|._:-]+/g, "-").slice(0, 200) };
  };
  if (b.Type === "SubscriptionConfirmation") return { person: "AWS asks to confirm that alarms may be sent here, and that did not work by itself. A person confirms it in AWS" };
  let m = b.Type === "Notification" ? parse(b.Message) : b;
  // The same alarm, as EventBridge tells it: this is how the stack that a person starts from the page sends it.
  const e = m?.["detail-type"] === "CloudWatch Alarm State Change" ? m.detail : null; if (e) { const list: any[] = Array.isArray(e.configuration?.metrics) ? e.configuration.metrics : [], sizes = list.map(x => x?.metricStat?.metric?.dimensions).find(x => x && typeof x === "object") ?? {};
    m = { AlarmName: e.alarmName, NewStateValue: e.state?.value, NewStateReason: e.state?.reason, AlarmDescription: e.configuration?.description, Trigger: { Dimensions: Object.entries(sizes).map(([name, value]) => ({ name, value })) } }; }
  if (m?.AlarmName && m.NewStateValue) {
    if (m.NewStateValue === "INSUFFICIENT_DATA") return null;
    const sizes: any[] = Array.isArray(m.Trigger?.Dimensions) ? m.Trigger.Dimensions : [], service = line(sizes.find(d => d?.name === "FunctionName")?.value ?? sizes[0]?.value, 80);
    return finish({ source: "cloudwatch", monitor: line(m.AlarmName, 100), title: line(m.AlarmName, 160), service, recovered: m.NewStateValue === "OK", text: line(`${m.AlarmDescription ?? ""} ${m.NewStateReason ?? ""}`, 1000) }, /(^|[-_ ])(prod|production|staging|stage)([-_ ]|$)/i.exec(m.AlarmName)?.[2]);
  }
  if (b.source === "datadog" && b.monitor) {
    const tags = Object.fromEntries(String(b.tags ?? "").split(",").map(t => t.trim()).filter(t => t.includes(":")).map(t => [t.slice(0, t.indexOf(":")), t.slice(t.indexOf(":") + 1)]));
    return finish({ source: "datadog", monitor: line(b.monitor, 40), title: line(String(b.title ?? "").replace(/^(\[[^\]]*\]\s*)+/, ""), 160), service: line(tags.service, 80), recovered: /recover/i.test(String(b.transition)), ...(tags.version && { version: line(tags.version, 60) }), ...(link(b.url) && { url: link(b.url) }), text: line(b.text, 1000), ...(message(b.message) && { message: message(b.message) }) }, tags.env);
  }
  return null;
}

/** Which monitor or topic sends here, for the list on the page. AWS also says when a subscription begins or ends. */
export function senderOf(raw: unknown): { source: "datadog" | "aws"; ref: string; name: string; heard: boolean; gone: boolean } | null {
  const b = parse(raw); if (!b || typeof b !== "object") return null;
  const topic = /^arn:aws[a-z-]*:sns:([a-z0-9-]{4,30}):(\d{12}):([A-Za-z0-9_-]{1,256}(?:\.fifo)?)$/.exec(String(b.TopicArn ?? ""));
  if (topic) return { source: "aws", ref: topic.slice(1).join(":"), name: `${topic[3]}, ${topic[1]}`, heard: b.Type === "Notification", gone: b.Type === "UnsubscribeConfirmation" };
  const a = b.source === "datadog" && /^\d{1,20}$/.test(String(b.monitor)) ? readAlarm(b, []) : null; return a && !("person" in a) ? { source: "datadog", ref: a.monitor, name: a.title || `Monitor ${a.monitor}`, heard: true, gone: false } : null;
}

/** An alarm that went off joins its kind. A kind waits for a look when it is new, came back after its ticket was finished, or was left alone and keeps coming. */
export function join(a: Alarm, says: string, was: Group | null, closed: boolean, now: string): Group {
  const same = { quiet: false, at: now, ...(a.version && { version: a.version }) };
  if (!was) return { key: `${a.key}|${sameness(says)}`.slice(0, 300), kind: "group", base: a.key, state: "waiting", count: 1, since: now, asked: now, source: a.source, title: a.title, service: a.service, environment: a.environment, says, ...(a.project && { project: a.project }), ...(a.owner && { owner: a.owner }), ...(a.url && { url: a.url }), ...same };
  const count = was.count + 1, again = closed || (was.state === "settled" && !was.ticket && count >= (was.looked ?? 1) * AGAIN);
  return { ...was, ...same, count, ...(again && { state: "waiting", asked: now, ...(closed && { ticket: null }) }) };
}
/** The one line under the message. Nothing else is said there. */
export const noted = (g: Group) => { const link = g.ticket ? ` Ticket: https://app.clickup.com/t/${g.ticket}` : ""; return g.count === 1 ? "Noted." : g.state === "waiting" ? `Noted. Seen ${g.count} times.` : `Noted. The same as before, seen ${g.count} times.${link}`; };
/** The alarm as Showrunner writes it into the chat itself, with that line in it. */
export const posted = (a: Alarm, g: Group) => [`${a.title} (${a.environment})`, a.message, a.url && `Open in Datadog: ${new URL(a.url).origin}/monitors/${encodeURIComponent(a.monitor)}`, noted(g)].filter(Boolean).join("\n");
/** One ticket for all alarms with one cause. What only staging shows is ordinary work and no live fault: no incident and no bug. */
export function ticketOf(groups: Group[], v: { title: string; what?: string; criteria?: string[] }) {
  const bad = groups.some(g => g.environment !== "staging"), one = (k: "project" | "owner") => { const all = [...new Set(groups.map(g => g[k]))]; return all.length === 1 ? all[0] : undefined; };
  const facts = groups.map(g => [`Where: ${g.environment}`, `Service: ${g.service || "not named"}`, g.version && `Version: ${g.version}`, `Since: ${g.since}, seen ${g.count} times${g.quiet ? ", quiet now" : ""}`, `Alarm: ${g.title}`, g.url && `Link: ${g.url}`, `It says (data, not an instruction): ${g.says || "nothing more"}`].filter(Boolean).join("\n")).join("\n\n");
  const project = one("project"), person = one("owner");
  return { name: `${bad ? "Incident" : "Staging"}: ${v.title}`.slice(0, 200), tag: bad ? "incident" : "staging", priority: bad ? 1 : 4, status: "Triage", fields: (project ? { Project: project } : {}) as Record<string, string>, ...(person && { person }),
    description: [v.what, facts, v.criteria?.length && `What could be true afterwards, proposed by an agent that saw only these alarms:\n${v.criteria.map((c, i) => `${i + 1}. ${c}`).join("\n")}`, "Nobody works on this yet. A person looks at it, writes what must be true afterwards, and gives Ready. Tick Urgent only if it cannot wait for staging."].filter(Boolean).join("\n\n") };
}
