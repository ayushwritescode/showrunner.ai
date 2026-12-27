// Where the keys of Claude's routines go: to exactly this host.
import type { Keys } from "./connect.ts";
/** The key "routine:<engineer>:<environment>" is "<routine id> <key>". */
export const routine = (keys: Keys, at = "https://api.anthropic.com") => (route: string) => {
  const m = /^(trig_[A-Za-z0-9_-]+)\s+(\S+)$/.exec(keys[`routine:${route}`]?.trim() ?? "");
  return m ? { url: `${at}/v1/claude_code/routines/${m[1]}/fire`, key: m[2]! } : undefined;
};
