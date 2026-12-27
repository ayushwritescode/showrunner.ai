// Where the files of roles and skills live on GitHub, and how a new text gets there.
import { readRole, type Job, type Role } from "../../../contracts/kit.ts";
import type { Text } from "./source.ts";

export interface Kit { repo: string; branch: string; folder: string }
/** Where the files live, from the address of any role. */
export function place(list: Text[]): Kit | null {
  for (const t of list) { const m = /^(https:\/\/github\.com\/[\w.-]+\/[\w.-]+)\/edit\/([^/]+)\/(.*?)\/?agents\/[\w-]+\.md$/.exec(t.url ?? ""); if (m) return { repo: m[1]!, branch: m[2]!, folder: m[3]! ? `${m[3]}/` : "" }; }
  return null;
}
export const asRole = (t: Text): Role => ({ ...readRole(t.id, `---\nname: ${t.id}\n---\n`)!, about: t.about, ...(t.job && { job: t.job as Job }), model: t.model ?? undefined, effort: t.effort ?? undefined, tools: t.tools, needs: t.needs ?? [], skills: t.skills ?? [], body: t.body });
/** GitHub takes a new file from the address, up to a length. Anything else goes over the clipboard. */
const LONGEST = 7000;
export function handover(kit: Kit, path: string, text: string, exists: boolean): { url: string; paste: boolean } {
  const full = `${kit.folder}${path}`; if (exists) return { url: `${kit.repo}/edit/${kit.branch}/${full}`, paste: true };
  const url = `${kit.repo}/new/${kit.branch}?filename=${encodeURIComponent(full)}`, filled = `${url}&value=${encodeURIComponent(text)}`;
  return filled.length > LONGEST ? { url, paste: true } : { url: filled, paste: false };
}
