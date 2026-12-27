// Keeps the events of one workflow complete: listen first, then load, then fill any hole.
import type { StoredEvent } from "../../../contracts/events.ts";
import type { Link, Source } from "./source.ts";

export function follow(source: Source, org: string, workflow: string,
  got: (events: StoredEvent[]) => void, link: (l: Link) => void, failed: (why: string) => void): () => void {
  const known = new Map<number, StoredEvent>();
  let stopped = false, loading = false, again = false, purged = 0, timer: ReturnType<typeof setTimeout> | undefined;
  /** The last number up to which nothing is missing. */
  const whole = () => { let n = purged; while (known.has(n + 1)) n++; return n; };
  const show = () => { if (!stopped) got([...known.values()].sort((a, b) => a.cursor - b.cursor)); };
  const fill = async () => {
    if (loading) { again = true; return; }
    loading = true;
    try {
      do { again = false; for (const e of await source.events(org, workflow, whole())) known.set(e.cursor, e); } while (again && !stopped);
      show();
    } catch (e) { if (!stopped) { failed(e instanceof Error ? e.message : "Loading failed"); timer = setTimeout(fill, 5000); } }
    finally { loading = false; }
  };
  const stop = source.watch(org, workflow, e => {
    if (stopped) return;
    if (!e) { void fill(); return; }
    known.set(e.cursor, e);
    if (e.cursor > whole()) void fill(); else if (!loading) show();
  }, link);
  source.detail(org, workflow).then(d => { if (stopped) return; if (!d) failed("denied"); else { purged = d.purgedTo; void fill(); } }, e => { if (!stopped) failed(e.message); });
  return () => { stopped = true; clearTimeout(timer); stop(); };
}
