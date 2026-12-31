import test from "node:test";
import assert from "node:assert/strict";
import { checkpoint, choose, declined, merged, launched, news, plan, type Action, type Claim, type Engineer, type Picture, type Ticket } from "../dispatch.ts";
import { readTicket, unasked } from "../clickup.ts";
import { problem } from "../../contracts/events.ts";

const NOW = "2026-12-28T09:00:00.000Z";
const ticket = (id: string, more: Partial<Ticket> = {}): Ticket => ({ id, ref: `DEM-${id}`, title: "Lock routes", status: "Open", command: "Ready", project: "shop", weight: 1, priority: 3, since: "2026-12-28T08:00:00.000Z", scope: 1, approvedScope: 1, criteria: "1. It works", description: "", cycle: 1, stopConfirmed: false, corrections: 0, ...more });
const engineer = (id: string, more: Partial<Engineer> = {}): Engineer => ({ id, name: `Engineer ${id}`, projects: ["shop", "trips"], available: true, paused: false, points: 3, teams: 2, reserved: 0, ...more });
const picture = (more: Partial<Picture> = {}): Picture => ({ now: NOW, workspace: "w1", tickets: [], engineers: [engineer("u1"), engineer("u2")], claims: [], projects: [{ id: "shop", repos: ["o/shop"], base: "release", profile: "shop", atOnce: 10 }, { id: "trips", repos: ["o/trips"], base: "release", profile: "trips" }], environments: { shop: ["o/shop"], trips: ["o/trips"], all: ["O/Shop", "o/trips"] }, ...more });
const starts = (a: Action[]) => a.filter(x => x.do === "launch");
const words = (a: Action[]) => a.filter(x => x.do === "ticket").map(x => x.status);
test("a session is told of the other open tickets of its project that have a branch", () => {
  const claim = (id: string, attempt: number, more: Partial<Claim> = {}): Claim => ({ key: `w1/${id}/a${attempt}`, ticket: id, ref: `DEM-${id}`, workflow: `wf-DEM-${id}-01`, cycle: 1, attempt, engineer: "u1", project: "shop", weight: 1, scope: 1, state: "released", branch: `claude/cu-dem-${id}-a${attempt}`, at: `2026-12-2${attempt}T08:00:00.000Z`, ...more });
  const idle = (id: string, status: string, more: Partial<Ticket> = {}) => ticket(id, { status, command: undefined, ...more }), me = ticket("1");
  const all = [me, idle("2", "Production PR", { title: "Sort the list, key=hunter2hunter2" }), idle("3", "Cancelled"), idle("4", "Released"), idle("5", "Queued"), idle("6", "Production PR", { project: "trips" }), idle("7", "Needs attention")];
  const claims = [claim("1", 1), claim("2", 1), claim("2", 2), claim("2", 3, { refused: NOW }), claim("3", 1), claim("4", 1), claim("6", 1, { project: "trips" }), claim("7", 1)];
  const told = JSON.parse((starts(plan(picture({ tickets: [me], all, claims })))[0] as any).text).others; assert.deepEqual(told.map((o: any) => [o.ticket, o.status, o.branch]), [["DEM-2", "Production PR", "claude/cu-dem-2-a2"], ["DEM-7", "Needs attention", "claude/cu-dem-7-a1"]]);
  assert.equal(JSON.parse((starts(plan(picture({ tickets: [me], all: [me] })))[0] as any).text).others, undefined);
  const long = ticket("1", { description: "x".repeat(59_400) }), full = JSON.parse((starts(plan(picture({ tickets: [long], all: [long, ...all.slice(1)].map(t => ({ ...t, title: "y".repeat(200) })), claims })))[0] as any).text); assert.equal(full.description.length, 59_400); assert.ok((full.others?.length ?? 0) < 2); // the ticket comes first
});
/** Make's data store, as documented: adding a key that exists is an error. */
function store() {
  const m = new Map<string, Claim>();
  return { m, add(c: Claim) { if (m.has(c.key)) throw new Error("exists"); m.set(c.key, structuredClone(c)); }, apply(list: Action[]) { for (const a of list) if (a.do === "claim") Object.assign(m.get(a.key)!, a.change); }, all: () => [...m.values()] };
}
const good = { status: 200, body: { type: "routine_fire", claude_code_session_id: "session_01", claude_code_session_url: "https://claude.ai/code/session_01" } };

test("two tickets ready at once and every wake-up twice: one claim each, nobody over capacity", () => {
  const s = store(), tickets = ["1", "2", "3", "4", "5", "6"].map(i => ticket(i));
  let fired = 0;
  for (let wake = 0; wake < 2; wake++) for (const a of starts(plan(picture({ tickets, claims: s.all() })))) { s.add(a.claim); fired++; }
  assert.equal(fired, 4); // two engineers, at most two teams each
  for (const e of ["u1", "u2"]) { const mine = s.all().filter(c => c.engineer === e); assert.equal(mine.length, 2); assert.ok(mine.reduce((n, c) => n + c.weight, 0) <= 3); }
});
test("a person may choose the environment; without a choice the agent does, on the machine with the most repositories", () => {
  const go = (more: Partial<Ticket>, p: Partial<Picture> = {}) => plan(picture({ tickets: [ticket("1", more)], ...p })), [a] = starts(go({})), [b] = starts(go({ environment: "all" }));
  assert.deepEqual([a!.route, b!.route], ["u1:all", "u1:all"]); assert.deepEqual([JSON.parse(a!.text).environment, JSON.parse(a!.text).environments.sort(), JSON.parse(a!.text).environmentRepos], ["", ["all", "shop"], ["O/Shop", "o/trips"]]); assert.deepEqual([JSON.parse(b!.text).environment, JSON.parse(b!.text).environmentRepos, JSON.parse(b!.text).repos], ["all", ["O/Shop", "o/trips"], ["o/shop"]]);
  assert.equal(starts(go({}, { projects: [{ id: "shop", repos: ["o/shop"], base: "m", profile: "shop", environment: "shop" }] }))[0]!.text.includes('"environment":"shop"'), true); assert.equal(starts(go({}, { environments: { shop: ["o/shop"], trips: ["o/trips"] } }))[0]!.route, "u1:shop");
  { const r = go({}, { environments: { trips: ["o/trips"] } }); assert.equal(starts(r).length, 0); assert.match((r[0] as any).reason, /No environment holds/); }
  for (const [e, why] of [["trips", /does not hold this project's repository/], ["nowhere", /does not know the environment/], ["constructor", /does not know/]] as const) { const r = go({ environment: e }); assert.equal(starts(r).length, 0); assert.match((r[0] as any).reason, why); }
});
test("two handlers that saw the same picture: the second cannot claim", () => {
  const s = store(), p = picture({ tickets: [ticket("1")] }), [a] = starts(plan(p)), [b] = starts(plan(p));
  s.add(a!.claim); assert.equal(a!.key, b!.key); assert.throws(() => s.add(b!.claim), /exists/);
});
test("the least loaded engineer, then the one who waited longest, then the id", () => {
  const claim = (engineer: string, at: string, state: Claim["state"] = "running"): Claim => ({ key: `k${engineer}${at}`, ticket: `x${engineer}`, ref: "X", workflow: "wf-X-01", cycle: 1, attempt: 1, engineer, project: "shop", weight: 1, scope: 1, state, branch: "b", at });
  const who = (e: Engineer[], c: Claim[]) => { const r = choose(ticket("1"), e, c); return "engineer" in r ? r.engineer.id : r.reason; };
  assert.equal(who([engineer("u1"), engineer("u2")], [claim("u1", NOW)]), "u2");
  assert.equal(who([engineer("u1"), engineer("u2")], [claim("u1", "2026-12-27T00:00:00Z", "released"), claim("u2", "2026-12-20T00:00:00Z", "released")]), "u2");
  assert.equal(who([engineer("u2"), engineer("u1")], []), "u1");
  assert.equal(who([engineer("u1", { reserved: 1 }), engineer("u2", { points: 6 })], []), "u2");
  assert.equal(who([engineer("u1", { paused: true }), engineer("u2", { projects: ["trips"] })], []), "Nobody available is set up for this project");
});
test("a chosen engineer is respected, also when there is no room", () => {
  const [a] = starts(plan(picture({ tickets: [ticket("1", { chosen: "u2" })] }))); assert.equal(a!.engineer, "u2");
  const r = plan(picture({ tickets: [ticket("1", { chosen: "u2" })], engineers: [engineer("u1"), engineer("u2", { available: false })] }));
  assert.equal(starts(r).length, 0); assert.match((r[0] as any).reason, /Engineer u2 is not available/);
});
test("urgent first, then oldest; an unready ticket says why and does not hold up the others; long waits raise an alert", () => {
  const r = plan(picture({ engineers: [engineer("u1", { teams: 1 })], tickets: [ticket("old", { since: "2026-12-20T00:00:00Z" }), ticket("urgent", { priority: 1 }), ticket("bare", { priority: 1, criteria: "" })] }));
  assert.deepEqual(starts(r).map(a => a.ticket), ["urgent"]);
  assert.ok(r.some(a => a.do === "ticket" && a.ticket === "bare" && /criteria/.test(a.reason!))); assert.ok(r.some(a => a.do === "alert" && a.ticket === "old"));
  for (const bad of [{ weight: undefined }, { project: "x" }, { approvedScope: undefined }, { scope: 2 }]) assert.equal(starts(plan(picture({ tickets: [ticket("1", bad)] }))).length, 0);
});
test("an unclear answer is never asked again and keeps its place; only a person lets it go", () => {
  for (const answer of [{ failed: true }, { status: 500 }, { status: 200, body: "<html>" }, { status: 200, body: { ...good.body, claude_code_session_url: "https://evil.example/x" } }]) {
    const s = store(), [a] = starts(plan(picture({ tickets: [ticket("1")] }))); s.add(a!.claim); s.apply(launched(a!.claim, answer, NOW));
    assert.equal(s.all()[0]!.state, "uncertain");
    for (const command of ["Ready", "Retry", "Reassign"] as const) assert.equal(starts(plan(picture({ tickets: [ticket("1", { command, status: "Needs attention" })], claims: s.all() }))).length, 0, command);
    const next = plan(picture({ tickets: [ticket("1", { command: "Retry", status: "Needs attention", stopConfirmed: true })], claims: s.all() }));
    assert.equal(starts(next)[0]!.claim.attempt, 2); assert.match(starts(next)[0]!.text, /"recoverFrom":"claude\/cu-dem-1-a1"/);
  }
});
test("a clear yes starts, a clear no frees the place", () => {
  const c = starts(plan(picture({ tickets: [ticket("1")] })))[0]!.claim;
  const yes = launched(c, good, NOW); assert.equal((yes[0] as any).change.state, "running"); assert.deepEqual(words(yes), ["Building"]);
  assert.equal((launched(c, { ...good, body: JSON.stringify(good.body) }, NOW)[0] as any).change.state, "running");
  assert.deepEqual(words(launched(c, { status: 429 }, NOW)), ["Queued"]); assert.deepEqual(words(launched(c, { status: 401 }, NOW)), ["Needs attention"]);
  assert.equal((launched(c, { status: 401 }, NOW)[0] as any).change.state, "released");
});
test("edit, hold, cancel and reassign during the work", () => {
  const c: Claim = { ...starts(plan(picture({ tickets: [ticket("1")] })))[0]!.claim, state: "running" };
  const at = (more: Partial<Ticket>) => { const t = ticket("1", { command: undefined, status: "Building", ...more }); return { r: plan(picture({ tickets: [t], claims: [c] })), go: checkpoint(c.key, [t], [c]) }; };
  assert.deepEqual(at({}).r, []); assert.equal(at({}).go.go, true);
  assert.deepEqual(words(at({ scope: 2 }).r), ["Needs attention"]); assert.equal(at({ scope: 2 }).go.go, false);
  const again = at({ scope: 2, approvedScope: 2, command: "Resume", status: "Needs attention" }).r; assert.deepEqual((again[0] as any).change, { scope: 2 }); assert.deepEqual(words(again), ["Building"]);
  assert.deepEqual(words(at({ command: "Hold" }).r), ["On hold"]); assert.equal(at({ command: "Hold" }).go.go, false); assert.deepEqual(at({ command: "Hold", status: "On hold" }).r, []);
  assert.deepEqual(words(at({ command: "Cancel" }).r), ["Needs attention"]);
  const gone = at({ command: "Cancel", stopConfirmed: true, status: "Needs attention" }).r; assert.equal((gone[0] as any).change.state, "released"); assert.deepEqual(words(gone), ["Cancelled"]);
  assert.equal(starts(at({ command: "Reassign" }).r).length, 0);
  const moved = starts(at({ command: "Reassign", stopConfirmed: true, status: "Needs attention" }).r)[0]!; assert.equal(moved.engineer, "u2"); assert.equal(moved.claim.attempt, 2);
  assert.equal(checkpoint(c.key, [ticket("1", { command: undefined })], [{ ...c, state: "released" }, moved.claim]).go, false); // the old session
});
test("after three sessions a person has to look", () => {
  const c = [1, 2, 3].map((attempt): Claim => ({ ...starts(plan(picture({ tickets: [ticket("1")] })))[0]!.claim, attempt, state: "released" }));
  const r = plan(picture({ tickets: [ticket("1", { command: "Retry" })], claims: c })); assert.equal(starts(r).length, 0); assert.deepEqual(words(r), ["Needs attention"]);
  assert.equal(starts(plan(picture({ tickets: [ticket("1", { cycle: 2 })], claims: c })))[0]!.claim.workflow, "wf-DEM-1-02");
});
test("a ticket that waits for a person gives its place away, and never runs beside another one of its project", () => {
  const trip = (id: string, more: Partial<Ticket> = {}) => ticket(id, { project: "trips", weight: 2, ...more }), first: Claim = { ...starts(plan(picture({ tickets: [trip("1")] })))[0]!.claim, state: "running" }, one = [engineer("u1", { teams: 1, points: 2 })];
  const next = (more: Partial<Ticket>, c: Claim = first) => starts(plan(picture({ engineers: one, tickets: [trip("1", { command: undefined, ...more }), trip("2")], claims: [c] })));
  assert.equal(next({ status: "Building" }).length, 0); for (const status of ["Needs attention", "On hold"]) assert.equal(next({ status })[0]?.ticket, "2", status);
  assert.equal(next({ status: "Needs attention" }, { ...first, state: "uncertain" }).length, 0); // perhaps a session is running
  assert.equal(starts(plan(picture({ engineers: one, tickets: [trip("2")], claims: [first] }))).length, 0); // its ticket cannot be seen
  const second: Claim = { ...next({ status: "Needs attention" })[0]!.claim, state: "running" }, both = (a: Partial<Ticket>, b: Partial<Ticket>) => { const tickets = [trip("1", { command: undefined, status: "Needs attention", ...a }), trip("2", { command: undefined, status: "Building", ...b }), trip("3")], p = picture({ engineers: [engineer("u1", { teams: 9, points: 9 })], tickets, claims: [first, second] }); return { r: plan(p), go: checkpoint(first.key, tickets, [first, second]).go }; };
  const held = both({ command: "Resume" }, {}); assert.deepEqual(words(held.r), ["Needs attention", "Queued"]); assert.match((held.r[0] as any).reason, /Another ticket of this project/); assert.equal(held.go, false); assert.equal(both({}, {}).go, false);
  const free = both({ command: "Resume" }, { status: "Needs attention" }); assert.deepEqual(words(free.r), ["Building", "Queued"]); assert.equal(free.go, true); // and the third does not start beside it
});
test("capacity is free again only after a confirmed end, once", () => {
  const c: Claim = { ...starts(plan(picture({ tickets: [ticket("1")] })))[0]!.claim, state: "running" };
  const done = news(c, "production-pr", { production: "https://github.com/o/r/pull/8", staging: "javascript:x", corrections: 1 }, NOW);
  assert.deepEqual(words(done), ["Production PR"]); assert.equal((done[0] as any).change.state, "released"); assert.deepEqual((done[1] as any).fields, { "Production request": "https://github.com/o/r/pull/8", Corrections: 1, "Returned because": "" });
  assert.deepEqual(news({ ...c, state: "released" }, "stopped", {}, NOW), []);
  for (const what of ["blocked", "staging"] as const) assert.ok(!news(c, what, { reason: "password=x" }, NOW).some(a => a.do === "claim"));
});
test("every event that it reports is valid, and too long a text is refused, not cut", () => {
  const all = [...plan(picture({ tickets: [ticket("1"), ticket("2", { criteria: "" }), ticket("3", { command: "Cancel" })] })), ...launched(starts(plan(picture({ tickets: [ticket("1")] })))[0]!.claim, good, NOW)];
  const events = all.flatMap(a => ("events" in a ? a.events : [])); assert.ok(events.length > 6); for (const e of events) assert.equal(problem(e), null);
  assert.equal(starts(plan(picture({ tickets: [ticket("1", { description: "x".repeat(61_000) })] }))).length, 0);
});
test("a start that was never written down is not silent", () => {
  const c = starts(plan(picture({ tickets: [ticket("1")] })))[0]!.claim, later = "2026-12-28T09:06:00.000Z", at = (now: string, more: Partial<Ticket> = {}) => plan(picture({ now, tickets: [ticket("1", { status: "Queued", ...more })], claims: [c] }));
  assert.ok(!at("2026-12-28T09:01:00.000Z").some(a => a.do === "claim")); const r = at(later); assert.equal((r[0] as any).change.state, "uncertain"); assert.deepEqual(words(r), ["Needs attention"]); assert.equal(starts(r).length, 0);
  assert.equal(starts(at(later, { command: "Retry", stopConfirmed: true }))[0]!.claim.attempt, 2);
});
test("tickets of one project take turns, other projects go on beside it", () => {
  const p = picture({ engineers: [engineer("u1"), engineer("u2")], tickets: [ticket("1", { project: "trips" }), ticket("2", { project: "trips" }), ticket("3")] }); const r = plan(p);
  assert.deepEqual(starts(r).map(a => a.ticket), ["1", "3"]); assert.ok(r.some(a => a.do === "ticket" && a.ticket === "2" && /Another ticket/.test(a.reason!)));
});

test("a declined production request comes back by itself, with the old branch, and only once", () => {
  const s = store(), first = starts(plan(picture({ tickets: [ticket("1")] })))[0] as any; s.add(first.claim); s.apply(launched(first.claim, good, NOW)); const c = s.all()[0]!, waiting = ticket("1", { status: "Production PR", command: undefined, corrections: 2 }), url = "https://github.com/o/r/pull/8", no = { production: url, said: true };
  assert.deepEqual(declined(c, waiting, s.all(), no, NOW), []); // the session is still at work
  const opened = news(c, "production-pr", { production: url }, NOW); s.apply(opened); assert.equal((opened.at(-1) as any).fields["Returned because"], ""); assert.deepEqual(news(s.all()[0]!, "production-pr", { production: url }, NOW), []); // said twice, by the session and by GitHub
  const [back] = declined(s.all()[0]!, waiting, s.all(), no, NOW) as any[];
  assert.deepEqual([back.status, back.fields.Cycle, back.fields.Corrections, back.fields.Command, back.fields["Returned because"]], ["Queued", 2, 0, "Ready", `See ${url}`]);
  const again = ticket("1", { status: "Queued", cycle: 2, returned: back.fields["Returned because"] }); assert.deepEqual(declined(s.all()[0]!, again, s.all(), no, NOW), []);
  const next = starts(plan(picture({ tickets: [again], claims: s.all() })))[0] as any, told = JSON.parse(next.text); assert.deepEqual([told.attempt, told.workflow, told.recoverFrom, told.correctionsUsed, told.returned], ["a2", "wf-DEM-1-02", c.branch, 0, `See ${url}`]);
  s.add(next.claim); assert.deepEqual(declined(c, waiting, s.all(), no, NOW), []); // an older attempt says nothing any more
  const over = { ...c, state: "released" as const }, [silent] = declined(over, waiting, [over], { ...no, said: false }, NOW) as any[]; assert.deepEqual([silent.status, silent.fields], ["Needs attention", undefined]);
  assert.equal((declined(over, { ...waiting, returned: `See ${url}` }, [over], { ...no, said: false }, NOW)[0] as any).status, "Queued"); // the words stood in a review
});
test("merged into production: released once, also when the session has not said goodbye yet", () => {
  const s = store(), first = starts(plan(picture({ tickets: [ticket("1")] })))[0] as any; s.add(first.claim); s.apply(launched(first.claim, good, NOW)); const c = s.all()[0]!, t = ticket("1", { status: "Production PR", command: undefined });
  const live = merged(c, t, s.all(), NOW); assert.deepEqual(live.map(a => a.do), ["claim", "ticket"]); assert.deepEqual(words(live), ["Released"]); s.apply(live); assert.deepEqual(merged(s.all()[0]!, t, s.all(), NOW).map(a => a.do), ["ticket"]);
  assert.deepEqual(merged(s.all()[0]!, { ...t, status: "Released" }, s.all(), NOW), []); for (const e of live.flatMap(a => ("events" in a ? a.events : []))) assert.equal(problem(e), null);
});
test("without a command only a queued ticket counts, criteria come from its text, and a long wait is no alarm", () => {
  const written = (text: string, own?: string) => readTicket({ id: "1", name: "x", status: { status: "needs attention" }, markdown_description: text, custom_fields: [{ name: "Acceptance criteria", type: "text", value: own }] });
  const plain = (more: Partial<Ticket> = {}) => unasked(ticket("1", { command: undefined, status: "Queued", ...more }));
  assert.equal(plain().command, "Ready"); for (const status of ["On hold", "Needs attention", "Cancelled", "Released", "Building"]) assert.equal(plain({ status }).command, undefined, status); assert.equal(unasked(ticket("1", { command: "Hold", status: "Queued" })).unasked, undefined);
  for (const [text, want] of [["**Accepted when**\n1. One\n2. Two\n\nMore\ntext", "1. One\n2. Two"], ["## Acceptance criteria\n\n- One\n- Two", "- One\n- Two"], ["Accepted when it works", undefined], ["Nothing", undefined]] as const) assert.equal(written(text).criteria, want, text); // also when a person restarts it
  assert.equal(written("**Accepted when**\n1. One", "1. Another").criteria, "1. Another"); // the field counts first
  const a = plan(picture({ tickets: [plain({ criteria: undefined, since: "2026-12-01T00:00:00.000Z" })] })); assert.equal(starts(a).length, 0); assert.equal(a.some(x => x.do === "alert"), false); assert.match((a[0] as any).reason, /criteria are missing/);
});
