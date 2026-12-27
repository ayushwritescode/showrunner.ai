// Calls one function of the database with the key that only Supabase's own functions have.
export type Env = (name: string) => string | undefined;
function access(env: Env) {
  const url = env("SUPABASE_URL")!, keys = env("SUPABASE_SECRET_KEYS");
  // New projects have secret keys, which go into "apikey" only. Older ones have a service key, which is also a sign-in.
  const secret = keys ? (JSON.parse(keys) as Record<string, string>).default : undefined, old = env("SUPABASE_SERVICE_ROLE_KEY"), key = secret ?? old;
  if (!key) throw new Error("Supabase gave this function no key for the database");
  return { url, key, secret };
}
/** Whose sign-in this is. Supabase itself is asked, so a person who was removed or signed out is nobody. */
export const person = (env: Env) => async (token: string): Promise<string | null> => {
  const { url, key } = access(env), r = await fetch(`${url}/auth/v1/user`, { signal: AbortSignal.timeout(10_000), headers: { apikey: key, authorization: `Bearer ${token}` } });
  if (!r.ok) { await r.body?.cancel(); if (r.status >= 500) throw new Error("The sign-in cannot be checked now"); return null; }
  const u: any = await r.json(); return typeof u?.id === "string" && !u.is_anonymous ? u.id : null;
};
export function rpc(env: Env) {
  const { url, key, secret } = access(env);
  return async (name: string, body: object): Promise<any> => {
    const r = await fetch(`${url}/rest/v1/rpc/${name}`, { method: "POST", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/json", apikey: key, ...(!secret && { authorization: `Bearer ${key}` }) }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`The store answered ${r.status}`);
    const s = await r.text(); return s ? JSON.parse(s) : null; // a function that returns nothing answers with nothing
  };
}
