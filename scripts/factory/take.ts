// Claude sometimes starts one task twice. The first session that brings the ticket's branch into being has the ticket; every other one ends quietly.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

/** A cloud machine commits as "Claude". Commits belong to the engineer whose GitHub sign-in the session uses. Null: leave it as it is. */
export function author(now: string, ask: () => string): { name: string; email: string } | null {
  if (!/^claude\b/i.test(now)) return null;
  try { const u = JSON.parse(ask()); return u.type === "User" && u.id && u.login ? { name: u.name || u.login, email: `${u.id}+${u.login}@users.noreply.github.com` } : null; } catch { return null; }
}

export type Taken = { mine: true; start: string } | { mine: false };
export function take(p: { ticket: string; attempt: string; base: string; branch: string }): Taken {
  if (!/^claude\/[a-z0-9][a-z0-9-]*$/.test(p.branch)) throw new Error("The branch of a ticket is claude/ and a plain name");
  const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(), ref = `refs/heads/${p.branch}`, from = `refs/remotes/origin/${p.base}`;
  const by = () => git("var", "GIT_AUTHOR_IDENT"), who = author(by(), () => execFileSync("gh", ["api", "user"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 20_000 }));
  if (who) { git("config", "user.name", who.name); git("config", "user.email", who.email); }
  if (/^claude\b/i.test(by())) console.error("Commits here still carry the name Claude. Say so in the summary.");
  git("fetch", "--quiet", "origin", `+refs/heads/${p.base}:${from}`);
  // An own, empty commit: pushing the bare base would look like "already there" to the second session, and both would go on.
  const start = git("commit-tree", `${from}^{tree}`, "-p", from, "-m", `${p.ticket} Start of ${p.attempt} (${randomBytes(6).toString("hex")})`);
  try { git("push", "--quiet", "origin", `${start}:${ref}`); return { mine: true, start }; }
  catch (e) { // refused, or done and only the answer was lost: the server knows
    const there = git("ls-remote", "origin", ref).split(/\s/)[0];
    if (there === start) return { mine: true, start };
    if (there) return { mine: false };
    throw new Error(`The branch could not be pushed: ${String((e as { stderr?: unknown }).stderr ?? e).trim().slice(0, 300)}`);
  }
}
