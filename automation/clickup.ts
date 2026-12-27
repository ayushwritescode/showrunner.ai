// Reads tickets and engineers from ClickUp's own answers, by the names of the fields in docs/ClickUp.md.
import { KINDS, STATES, type Kind } from "../contracts/events.ts";
import { COMMANDS, type Command, type Engineer, type Ticket } from "./dispatch.ts";

export const field = (raw: any, name: string): any => {
  const f = raw?.custom_fields?.find((x: any) => String(x?.name).trim().toLowerCase() === name.toLowerCase());
  if (!f || f.value === undefined || f.value === null || f.value === "") return undefined;
  const options: any[] = f.type_config?.options ?? [];
  if (f.type === "drop_down") { const o = options.find(o => o.id === f.value || o.orderindex === f.value); return o?.name ?? undefined; }
  if (f.type === "labels") return (Array.isArray(f.value) ? f.value : []).map((v: any) => options.find(o => o.id === v)?.label).filter(Boolean);
  if (f.type === "checkbox") return f.value === true || f.value === "true";
  if (f.type === "users") return Array.isArray(f.value) && f.value[0] ? String(f.value[0].id) : undefined;
  if (f.type === "number") return Number(f.value);
  return String(f.value);
};
const whole = (v: any) => (Number.isInteger(Number(v)) && v !== undefined ? Number(v) : undefined);
const when = (ms: any) => new Date(Number(ms) || 0).toISOString();

/** From the tags of the ticket. Without one it is ordinary development. */
const kind = (raw: any): Kind => { const tags: string[] = (Array.isArray(raw?.tags) ? raw.tags : []).map((t: any) => String(t?.name).trim().toLowerCase()); return KINDS.find(k => k !== "development" && tags.some(t => t === k || (k === "tests" && t === "unit tests"))) ?? "development"; };
// The plain text of ClickUp has lost the numbers of a list, so the marked-up text goes first.
export function readTicket(raw: any): Ticket {
  const command = field(raw, "Command"), status = String(raw.status?.status ?? ""); // ClickUp keeps "Production PR" as "production pr"
  const url = typeof raw.url === "string" && raw.url.startsWith("https://app.clickup.com/") ? raw.url : undefined;
  const description = String(raw.markdown_description || raw.text_content || raw.description || "");
  return {
    id: String(raw.id), ref: String(raw.custom_id ?? raw.id), title: String(raw.name ?? ""), url, kind: kind(raw), status: STATES.find(s => s.toLowerCase() === status.toLowerCase()) ?? status,
    command: COMMANDS.find(c => c.toLowerCase() === String(command ?? "").toLowerCase()) as Command | undefined,
    project: field(raw, "Project"), environment: field(raw, "Test environment"), weight: whole(field(raw, "Weight")), priority: Number(raw.priority?.id ?? raw.priority?.orderindex ?? 5),
    since: when(field(raw, "Ready since") ?? raw.date_created), chosen: field(raw, "Engineer"), scope: whole(field(raw, "Scope")), approvedScope: whole(field(raw, "Approved scope")),
    criteria: field(raw, "Acceptance criteria")?.trim() || accepted(description), description, cycle: whole(field(raw, "Cycle")) ?? 1,
    stopConfirmed: field(raw, "Session stopped") === true, corrections: whole(field(raw, "Corrections")) ?? 0, maxAttempts: whole(field(raw, "Most attempts")), urgent: field(raw, "Urgent") === true, returned: field(raw, "Returned because"),
  };
}
/** The numbered part under "Accepted when" or "Acceptance criteria" in the text of a ticket, up to the next heading or empty line after it. */
const accepted = (text: string) => /(?:^|\n)[#*\s]*(?:accepted when|acceptance criteria)[*:\s]*\n+((?:[ \t]*(?:\d+[.)]|[-*])[ \t]+\S[^\n]*(?:\n(?![ \t]*\n)[^\n]*)*\n*)+)/i.exec(`${text.replace(/\r/g, "")}\n`)?.[1]?.trim();
/** The automatic start: whoever puts a ticket into the delivery list has ordered it. What a person left empty gets the usual value, and whatever a
 *  person did say counts: a command, another status, or two scopes that differ. Without a project or criteria it waits and says so. */
export function unasked(t: Ticket): Ticket {
  if (t.command || t.status !== "Queued") return t;
  const scope = t.scope ?? t.approvedScope ?? 1;
  return { ...t, command: "Ready", unasked: true, weight: t.weight ?? 2, scope, approvedScope: t.approvedScope ?? (t.scope === undefined ? scope : undefined), };
}
export function readEngineer(raw: any): Engineer {
  return { id: field(raw, "Engineer") ?? "", name: String(raw.name ?? ""), projects: field(raw, "Projects") ?? [], available: field(raw, "Available") === true, paused: field(raw, "Paused") === true,
    points: whole(field(raw, "Points")) ?? 3, teams: whole(field(raw, "Most teams")) ?? 2, reserved: whole(field(raw, "Reserved")) ?? 0 };
}
