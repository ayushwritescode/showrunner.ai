/** A report inside the text of a request or a remark, read as data. */
export const block = (kind: string, v: unknown) => `<!-- factory:${kind}\n${JSON.stringify(v).replace(/--/g, "\\u002d\\u002d")}\n-->`;
export const note = <T>(text: string | null | undefined, kind: string): T | null => { const all = [...(text ?? "").replace(/\r\n/g, "\n").matchAll(new RegExp(`<!-- factory:${kind}\\n([\\s\\S]*?)\\n-->`, "g"))]; try { return all.length ? JSON.parse(all.at(-1)![1]!) : null; } catch { return null; } };
