// What the tests really showed, and whether a stack is safe to start.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Result = "passed" | "failed" | "skipped";
const attribute = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1]?.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
export function readResults(xml: string): { name: string; result: Result }[] {
  const out: { name: string; result: Result }[] = [];
  for (const m of xml.matchAll(/<UnitTestResult\b[^>]*>/g)) { const o = attribute(m[0], "outcome"); out.push({ name: attribute(m[0], "testName") ?? "", result: o === "Passed" ? "passed" : o === "NotExecuted" ? "skipped" : "failed" }); }
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) out.push({ name: attribute(m[1]!, "name") ?? "", result: /<(failure|error)\b/.test(m[3] ?? "") ? "failed" : /<skipped\b/.test(m[3] ?? "") ? "skipped" : "passed" });
  return out;
}
/** A test program can crash halfway: every test in its file has passed, but the rest is missing. The file itself says so. */
export function cutOff(xml: string): boolean {
  for (const root of ["TestRun", "testsuites"]) if (new RegExp(`<${root}\\b[^>]*[^/]>`).test(xml) && !xml.includes(`</${root}>`)) return true;
  if (!/<TestRun\b/.test(xml)) return false;
  const outcome = attribute(/<ResultSummary\b[^>]*>/.exec(xml)?.[0] ?? "", "outcome") ?? "";
  // An ordinary failed test also leaves outcome "Failed" and a RunInfo with "Error", so those alone say nothing.
  return /<Text>[^<]*\b(aborted|crashed)\b/i.test(/<RunInfos>[\s\S]*<\/RunInfos>/.exec(xml)?.[0] ?? "") || !["Completed", "Passed", "Warning"].includes(outcome) && !readResults(xml).some(t => t.result === "failed");
}
export interface Criterion { id: string; text: string; tests: string[]; negative?: boolean }
/** A criterion counts only through a test that ran and passed. Nobody can write "passed" here by hand. */
export function summary(dir: string, suites: string[], about: { run: string; ticket: string; scope: number; head: string; vm: string }) {
  const problems: string[] = [], all: { name: string; result: Result }[] = [], perSuite: Record<string, { total: number; passed: number; failed: number; skipped: number }> = {};
  let files: string[] = [], absent: string[] = []; try { const all = readdirSync(join(dir, "results")); files = all.filter(f => /\.(xml|trx)$/.test(f)); absent = all.filter(f => f.endsWith(".absent")).map(f => f.slice(0, -7)); } catch { /* none */ }
  if (!suites.length) problems.push("The project names no required tests");
  for (const s of suites) {
    const texts = files.filter(f => f === `${s}.xml` || f === `${s}.trx` || f.startsWith(`${s}.`)).map(f => readFileSync(join(dir, "results", f), "utf8")), r = texts.flatMap(readResults);
    if (texts.some(cutOff)) problems.push(`The tests "${s}" were cut off, so some may be missing`);
    const n = (x: Result) => r.filter(t => t.result === x).length;
    perSuite[s] = { total: r.length, passed: n("passed"), failed: n("failed"), skipped: n("skipped") }; all.push(...r);
    if (!r.length) problems.push(`The required tests "${s}" did not run`); else if (!n("passed")) problems.push(`No test of "${s}" passed`);
    if (existsSync(join(dir, "results", `${s}.failed`))) problems.push(`The tests "${s}" ended with an error`);
    if (n("failed")) problems.push(`${n("failed")} test${n("failed") > 1 ? "s" : ""} of "${s}" failed`);
  }
  let criteria: Criterion[] = []; try { criteria = JSON.parse(readFileSync(join(dir, "criteria.json"), "utf8")); } catch { problems.push("The list of acceptance criteria is missing"); }
  const shown = criteria.map(c => {
    const found = (c.tests ?? []).map(t => all.filter(a => a.name === t || a.name.endsWith(`.${t}`)));
    return { id: c.id, text: c.text, tests: c.tests ?? [], negative: !!c.negative, result: found.length && found.every(f => f.length && f.every(a => a.result === "passed")) ? "passed" : "not shown" };
  });
  for (const c of shown) if (c.result !== "passed") problems.push(`No passed test shows criterion ${c.id}`);
  if (criteria.length && !shown.some(c => c.negative)) problems.push("No criterion checks what must be refused");
  const t = Object.values(perSuite), sum = (k: "total" | "passed" | "failed" | "skipped") => t.reduce((n, x) => n + x[k], 0);
  return { ...about, at: new Date().toISOString(), result: problems.length ? "failed" : "passed", problems, tests: { total: sum("total"), passed: sum("passed"), failed: sum("failed"), skipped: sum("skipped") }, ...(absent.length && { absent }), suites: perSuite, criteria: shown };
}

/** Reads "docker compose config --format json". */
export function unsafe(c: any, project: string, folders: string[] = []): string[] {
  const plain = (s: string) => s.replaceAll("\\", "/").replace(/^\/?([A-Za-z]):?\//, (_, d) => `/${d.toLowerCase()}/`), mine = (s: string) => !s.split(/[\\/]/).includes("..") && folders.some(f => f && `${plain(s)}/`.startsWith(`${plain(f)}/`));
  const no: string[] = [], own = (n: unknown) => typeof n !== "string" || n.startsWith(`${project}_`);
  if (!/^factory-[a-z0-9][a-z0-9-]{1,50}$/.test(project) || c?.name !== project) no.push("The stack does not carry the name of this ticket");
  for (const [n, v] of Object.entries<any>({ ...c?.volumes, ...c?.networks })) if (v?.external || !own(v?.name)) no.push(`"${n}" is shared with other stacks`);
  for (const [n, s] of Object.entries<any>(c?.services ?? {})) {
    if (s.container_name) no.push(`${n} has a fixed container name`);
    if (s.privileged || s.cap_add?.length || s.devices?.length) no.push(`${n} asks for special rights`);
    if ([s.network_mode, s.pid, s.ipc, s.userns_mode].some(x => x === "host" || String(x ?? "").startsWith("container:"))) no.push(`${n} leaves its own network or process space`);
    for (const p of s.ports ?? []) if (p.host_ip !== "127.0.0.1") no.push(`${n} opens port ${p.published ?? p.target} to the outside`);
    for (const v of s.volumes ?? []) if (v.type === "bind" && !mine(v.source ?? "")) no.push(`${n} reaches into the machine (${v.target})`);
    if (!s.build && !/@sha256:[0-9a-f]{64}$/.test(s.image ?? "")) no.push(`${n} uses an image that is not pinned`);
    for (const [k, v] of Object.entries<any>(s.environment ?? {})) if (/rds\.amazonaws\.com|\.es\.amazonaws\.com|mongodb\.net|prod/i.test(String(v ?? "")) && /host|url|uri|server|conn|endpoint|database|db/i.test(k)) no.push(`${n}: ${k} does not point to a test database`);
  }
  if (!Object.keys(c?.services ?? {}).length) no.push("The stack has no services");
  return no;
}
