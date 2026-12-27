// Takes secrets and personal details out of text. Runs before sending and again before storing.
const RULES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[key removed]"],
  [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/g, "[key removed]"],
  [/\b(gh[pousr]_|github_pat_|sk_live_|rk_live_|sk_test_|sk-ant-|sk-|xox[abprs]-|glpat-|showrun_|pk_\d+_)[A-Za-z0-9_-]{12,}/g, "[key removed]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]*)?/g, "[token removed]"],
  [/\b(bearer|basic)\s+[A-Za-z0-9+/=._~-]{8,}/gi, "$1 [token removed]"],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s@]+@/gi, "$1[sign-in removed]@"],
  [/((?:pass(?:word|wd)?|pwd|secret|token|api[-_ ]?key|access[-_ ]?key|client[-_ ]?secret|authorization|cookie|signingkey)["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi, "$1[removed]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, "[address removed]"],
];
export function redactText(s: string): string {
  let out = s;
  for (const [find, put] of RULES) out = out.replace(find, put);
  return out;
}
/** For text of any length of which at most n characters are kept: the rules get slow on long text, so it is cut first. Half a secret is not recognised, so the word at the cut goes too. */
export function redactLong(s: string, n: number): string {
  const most = Math.max(n * 4, 1000); if (s.length <= most) return redactText(s);
  let end = most; while (end && !/\s/.test(s[end]!)) end--;
  return end ? redactText(s.slice(0, end)) : "[left out: too long]";
}
export function redact<T>(value: T): T {
  if (typeof value === "string") {
    if (/^https:\/\//.test(value) && !/\s/.test(value)) {
      // Links keep their address only: signed links carry their key after the question mark.
      try { const u = new URL(value); u.search = ""; u.hash = ""; return redactText(u.toString()) as T; } catch { /* plain text */ }
    }
    return redactText(value) as T;
  }
  if (Array.isArray(value)) return value.map(redact) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)])) as T;
  return value;
}
