/** What ClickUp or GitHub sent back with a person who agreed there. It is taken out of the address before anything else reads it, and handed out once. */
export interface Landed { state: string; code: string }
let back: Landed | null = null;
export function land() {
  const q = new URLSearchParams(location.search), state = q.get("state") ?? "", code = q.get("code") ?? ""; if (!state.startsWith("sr-") && !code) return;
  back = { state, code }; history.replaceState(null, "", `${location.pathname}?view=connect`);
}
export const landed = (): Landed | null => { const x = back; back = null; return x; };
