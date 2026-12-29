import { expect, test, type Page } from "@playwright/test";

const DEMO = "/?org=o1&workflow=wf-DEM-101-01", T7 = "/?org=o1&workflow=wf-T-7-01";
const inspector = (p: Page) => p.getByRole("complementary", { name: "Inspector" });
const node = (p: Page, id: string) => p.locator(`.react-flow__node[data-id="${id}"]`);
const full = (p: Page) => p.getByRole("button", { name: "Open full page" }).click();
const badge = (p: Page, id: string) => p.locator(`.badge[data-edge="${id}"]`);
let errors: string[];
test.beforeEach(({ page }) => { errors = []; page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error") errors.push(m.text()); }); });
test.afterEach(() => expect(errors).toEqual([]));

test("a colleague finds the finding of the first correction and follows its repair into the second", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /DEM-101/ }).click(); await full(page);
  await expect(page.getByRole("navigation", { name: "Runs" })).toHaveCount(0); // one complete cycle is one run, and one diagram, however many corrections it took
  for (const id of ["a1/r1", "a1/r2", "a1/r3"]) await expect(page.locator(`.react-flow__node[data-id^="${id}/"]`).first()).toBeAttached();
  await badge(page, "a1/r2/review-2>a1/r2/builder-2").click();
  await expect(inspector(page)).toContainText("The two empty orders need a test of their own.");
  // Why it went back, what was asked for, what was done about it and who looked at it again, in this order; what only a specialist needs is folded away.
  await expect(inspector(page).getByRole("heading", { level: 3 })).toHaveText(["Why it was returned", "What was asked for", "What the builder did about it", "Was it checked again, and by whom?"]); await expect(inspector(page)).toContainText(/Yes\. Reviewer.*accepted it/); await expect(inspector(page).getByText("finding-17")).toBeHidden(); await inspector(page).getByText("Technical details").click(); await expect(inspector(page).getByText("finding-17")).toBeVisible();
  await page.screenshot({ path: "test-results/run-2.png" });
  await inspector(page).getByRole("button", { name: "Builder (correction 2)" }).first().click();
  await expect(page).toHaveURL(/run=r3/);
  await expect(node(page, "a1/r3/builder-3").locator(".step")).toHaveClass(/picked/);
  await expect(inspector(page)).toContainText("Added test and updated evidence");
  const link = page.url();
  await page.goBack(); await expect(inspector(page)).toContainText("Changes requested");
  await page.goto(link); await expect(inspector(page).getByRole("heading", { name: "Builder", exact: true })).toBeVisible();
});
test("workflows are the first page: one line per ticket, groups, filters, stale mark, harmless titles", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".row").getByText("No news for over 5 minutes")).toHaveCount(1);
  await expect(page.locator(".row").getByText("<b>bold</b>")).toBeVisible(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Workflows"); await expect(page.getByRole("navigation", { name: "Views" }).locator("[aria-current]")).toHaveText("Workflows");
  await expect(page.locator(".row").filter({ hasText: "T-7" })).toContainText(/Run \d/); for (const r of await page.locator(".row").all()) expect((await r.boundingBox())!.height).toBeLessThan(115);
  await page.screenshot({ path: "test-results/teams.png" });
  await page.getByLabel(/^Engineer/).selectOption("Engineer Two"); await expect(page.locator(".rows li")).toHaveCount(1);
  await page.getByLabel(/^Engineer/).selectOption(""); await page.getByRole("searchbox").fill("nothing like this");
  await expect(page.getByText("No ticket matches")).toBeVisible();
});
const chosen = (p: Page) => p.getByRole("complementary", { name: "Chosen ticket" });
test("the first page shows the runs of a ticket with their diagrams, below one another, with nothing clicked", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 620 }); await page.goto("/"); await expect(chosen(page).locator(".still .step").first()).toBeVisible(); expect(await page.locator(".still").evaluateAll(all => all.every(e => e.scrollHeight <= e.clientHeight))).toBe(true); await expect(page.locator(".row.on")).toHaveCount(1);
  await page.getByRole("button", { name: /DEM-101/ }).click(); const run = chosen(page).getByRole("region", { name: "Run 1" }); await expect(run.locator(".still")).toHaveCount(1); await expect(run.getByRole("heading")).toContainText("2 corrections");
  // One diagram from left to right: each round stands right of the one before, and what is returned points on to the next round.
  const lefts = async (r: string) => (await run.locator(".step").filter({ hasText: r }).evaluateAll(all => all.map(e => (e as HTMLElement).offsetLeft))), one = await lefts("Correction 1"), two = await lefts("Correction 2");
  expect(one.length).toBeGreaterThan(0); expect(two.length).toBeGreaterThan(0); expect(Math.min(...two)).toBeGreaterThan(Math.max(...one)); expect(Math.min(...one)).toBeGreaterThan(0); await expect(run).not.toContainText("Not announced");
  const pane = chosen(page); await page.screenshot({ path: "test-results/beside.png" });
  // Details open below their own diagram.
  const details = run.getByRole("complementary", { name: "Details" }); await run.locator('.badge[data-edge="a1/r2/review-2>a1/r2/builder-2"]').click(); await expect(details).toContainText("The two empty orders need a test of their own.");
  await details.getByRole("button", { name: "Builder (correction 2)" }).first().click(); await expect(details.getByRole("heading", { name: "Builder", exact: true })).toBeVisible(); await expect(run.locator(".step.picked")).toContainText("Correction 2");
  // The wheel goes on over a diagram.
  const box = (await run.locator(".still").boundingBox())!; await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); const from = await pane.evaluate(e => e.scrollTop = 0);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 160); await page.waitForTimeout(30); } expect(await pane.evaluate(e => e.scrollTop)).toBeGreaterThan(from);
  // Every box stands inside its diagram, and arrows are drawn.
  for (const s of await pane.locator(".still").all()) expect(await s.evaluate(e => { const w = e.querySelector(".drawn")!.getBoundingClientRect(); return [...e.querySelectorAll(".step")].every(b => { const r = b.getBoundingClientRect(); return r.left >= w.left && r.right <= w.right + 1 && r.top >= w.top - 1 && r.bottom <= w.bottom + 1; }) && e.querySelectorAll("svg > path").length > 0; })).toBe(true);
  await full(page); await expect(page).toHaveURL(/workflow=wf-DEM-101-01/); await page.goBack(); await expect(page.locator(".row.on")).toContainText("DEM-101");
});
test("a further run says why it began, and a second check why it was needed", async ({ page }) => {
  await page.goto("/"); await page.evaluate(() => { const at = new Date().toISOString(), e = (n: number, attempt: string, type: string, data: object, node?: string) => (window as any).factory.add({ v: 1, id: `why-${n}${attempt}`, workflow: "wf-WHY-1", attempt: attempt || undefined, run: attempt ? "r1" : undefined, node, source: attempt ? "claude" : "factory", seq: n, at, type, data });
    e(1, "a1", "attempt.started", { ticket: "WHY-1" }); e(2, "a1", "run.started", { purpose: "implementation" });
    ["one", "two"].forEach((revision, i) => { e(3 + 2 * i, "a1", "node.started", { role: "Security" }, `s-${i}`); e(4 + 2 * i, "a1", "node.finished", { verdict: "accepted", revision, output: "- Good." }, `s-${i}`); });
    e(7, "a1", "attempt.ended", { reason: "One point could not be tried on staging." }); e(1, "", "workflow.state", { state: "Needs attention", reason: "The session stopped: One point" }); e(8, "a2", "attempt.started", {}); e(9, "a2", "run.started", { purpose: "implementation" }); e(10, "a2", "node.started", { role: "Security" }, "s-1"); });
  await page.getByRole("button", { name: /WHY-1/ }).first().click(); const pane = chosen(page), first = pane.getByRole("region", { name: "Run 1" });
  await expect(pane.getByRole("region", { name: "Run 2" })).toContainText("Why run 2: Run 1 stopped before it was finished, so the ticket was tried again. One point could not be tried on staging."); await expect(first.getByRole("heading", { level: 3 }).first()).toContainText("stopped before it was finished"); await expect(first).not.toContainText("Why run 1");
  await first.locator(".step").filter({ hasText: "checks it with staging" }).click(); await expect(first).toContainText("Why this was checked again");
  await pane.getByRole("button", { name: "Open full page" }).click(); await expect(page.locator(".whys")).toContainText("Why run 2:"); await page.getByRole("navigation", { name: "Runs" }).getByRole("button", { name: /Run 1/ }).click(); await expect(page.locator(".whys")).toContainText("Why it stopped: One point could not be tried on staging.");
});
test("the chosen ticket and its place stay while news arrive; older role names read like today's", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 320 }); await page.goto("/"); await page.getByRole("button", { name: /T-7/ }).click(); const pane = chosen(page); await expect(pane.getByRole("heading", { level: 3 })).toHaveText([/^Run 2/, /^Run 1/]);
  await expect(pane.locator(".still .step").first()).toBeVisible(); await pane.evaluate(e => { e.scrollTop = 50; }); const at = await pane.evaluate(e => e.scrollTop); expect(at).toBeGreaterThan(0);
  const add = (e: object) => page.evaluate(e => (window as any).factory.add(e), e);
  await add({ ...ev(900, "node.started", { role: "Builder" }, { node: "z" }), workflow: "wf-DEM-101-01", attempt: "a1", run: "r3" }); await expect(page.locator(".row.on")).toContainText("T-7"); expect(await pane.evaluate(e => e.scrollTop)).toBe(at);
  for (const [n, node, role] of [[4, "c", "Code reviewer"], [5, "d", "Database"], [6, "i", "Infrastructure"], [7, "q", "Cost Reviewer"]] as const) await add(ev(n, "node.started", { role }, { node }));
  const run = pane.getByRole("region", { name: "Run 2" }), named = (x: RegExp) => run.locator(".step").filter({ hasText: x }); for (const x of [/^Reviewer\/Tester.*Code$/, /^DBA/, /^Infra\/AWS/, /^Cost Reviewer/]) await expect(named(x)).toHaveCount(1); await expect(run).not.toContainText("Code reviewer");
  await pane.getByRole("button", { name: /^(Next|Previous) ticket$/, disabled: false }).first().click(); await expect(page.locator(".row.on")).not.toContainText("T-7"); expect(await chosen(page).evaluate(e => e.scrollTop)).toBe(0);
});
test("a session that announced only its reviewers still shows who built, and every return with its reason", async ({ page }) => {
  await page.setViewportSize({ width: 1912, height: 1000 }); await page.goto("/"); await expect(page.locator(".row").first()).toBeVisible();
  await page.evaluate(() => { let n = 0; const say = (type: string, more: object, data: object) => { n++; (window as any).factory.add({ v: 1, id: `s${n}`, workflow: "wf-SOLO-1", source: "claude", seq: n, at: "2026-12-25T12:00:00Z", type, data, ...more }); }, at = (run: string, node?: string, to?: string) => ({ attempt: "a1", run, ...(node && { node }), ...(to && { to }) });
    say("workflow.queued", { source: "factory" }, { ticket: "SOLO-1", title: "Orders get lost", project: "shop" }); say("attempt.started", { attempt: "a1" }, { ticket: "SOLO-1" }); say("run.started", at("r1"), { purpose: "implementation" }); say("node.started", at("r1", "review-1"), { role: "Reviewer/Tester" });
    say("finding.raised", at("r1", "review-1"), { finding_id: "f-1", summary: "Half of the orders are lost when many arrive at once.", severity: "high" }); say("finding.raised", at("r1", "review-1"), { finding_id: "f-2", summary: "Old orders load slowly." }); say("node.finished", at("r1", "review-1"), { verdict: "returned", output: "- The rest works." });
    say("run.started", at("r2"), { purpose: "correction" }); say("correction.requested", at("r1", "review-1", "build-1"), { finding_id: "f-1", next_run: "r2" }); say("node.started", at("r2", "review-2"), { role: "Reviewer/Tester" }); say("finding.resolved", at("r2", "build-1"), { finding_id: "f-1", summary: "Every order is stored." });
    say("check.seen", at("r2", "review-2"), { criterion: "No order is lost", tried: "100 at once", saw: "100 stored", result: "met" }); say("node.finished", at("r2", "review-2"), { verdict: "accepted", output: "- No order is lost." }); });
  await page.getByRole("button", { name: /SOLO-1/ }).click(); const run = chosen(page).getByRole("region", { name: "Run 1" }), steps = run.locator(".step");
  await expect(steps).toHaveText([/^Builder.*Built.*The session gave no details/, /^Reviewer\/Tester.*Changes requested.*\+1 more.*Half of the orders are lost/, /^Builder.*Repaired.*Correction 1.*Every order is stored/, /^Reviewer\/Tester.*Accepted.*1 of 1 criteria met/]);
  for (const e of await steps.all()) expect(await e.evaluate(e => e.scrollHeight <= e.clientHeight + 1)).toBe(true); // everything has its place in the box
  await run.locator(".badge").click(); const details = run.getByRole("complementary", { name: "Details" }); await expect(details).toContainText("Old orders load slowly."); await expect(details).toContainText("Every order is stored."); await expect(details).toContainText(/Yes\. Reviewer\/Tester \(correction 1\) accepted it/); await page.screenshot({ path: "test-results/solo.png" });
  await steps.first().click(); await expect(details).toContainText("No builder was announced for this step."); await steps.last().click(); await expect(details).toContainText("100 stored");
});
test("without room beside the list the runs open below the ticket, and close again", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 }); await page.goto("/"); await expect(page.locator(".row").first()).toBeVisible(); await expect(page.locator(".peek")).toHaveCount(0);
  const ticket = page.getByRole("button", { name: /DEM-101/ }); await ticket.click(); await expect(page.locator(".peek .still .step").first()).toBeVisible(); expect(await page.locator(".page").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: "test-results/below-phone.png" });
  await ticket.click(); await expect(page.locator(".peek")).toHaveCount(0);
});
test("teams: every agent of the current run, with its state and time, also on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/?view=teams");
  const chips = page.getByRole("list", { name: "Agents of T-7" }).getByRole("listitem");
  await expect(chips).toHaveText([/Reviewer\/Tester Running \d+/]);
  const add = (n: number, type: string, node: string, data: object) => page.evaluate(e => (window as any).factory.add(e), ev(n, type, data, { node }));
  await add(4, "node.started", "b", { role: "Builder" }); await add(5, "node.finished", "b", { verdict: "passed" });
  await add(6, "node.started", "s", { role: "Security" }); await add(7, "node.finished", "s", { verdict: "returned" });
  await add(8, "node.started", "l", { role: "Live tester with a name that is much too long for it" }); await add(9, "node.failed", "l", { error: "no" });
  await expect(chips).toHaveText([/Reviewer\/Tester Running/, /Builder Finished$/, /Security Changes requested$/, /too long for it Failed$/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await page.locator(".page").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "test-results/agents-phone.png", fullPage: true });
});
test("parallel reviewers, relayed message, tools, first failure, comparison", async ({ page }) => {
  await page.goto(`${T7}&attempt=a1&run=r1`);
  for (const id of ["security-1", "live-1", "review-1", "build-1"]) await expect(node(page, `a1/r1/${id}`)).toBeVisible();
  await expect(node(page, "a1/r1/tool-1")).toHaveCount(0);
  await badge(page, "a1/r1/live-1>a1/r1/review-1").click();
  await expect(inspector(page)).toContainText("passed on by lead"); await expect(inspector(page)).toContainText("Receipt confirmed");
  await badge(page, "a1/r1/review-1>a1/r1/build-1").click(); await expect(inspector(page)).toContainText("Return 403 for another shop."); await expect(inspector(page)).toContainText("Also cover it with a check."); await expect(node(page, "a1/r1/review-1")).toContainText("A stranger can open the page of another shop."); await expect(badge(page, "a1/r1/review-1>a1/r1/build-1")).toHaveText("returned");
  // The round that was opened fits, the zoom buttons show their icons, and a run whose session is over does not say it runs.
  const pane = (await page.locator(".flow").boundingBox())!;
  for (const n of await page.locator('.react-flow__node[data-id^="a1/r1/"]').all()) { const b = (await n.boundingBox())!; expect(b.x).toBeGreaterThan(pane.x + 10); expect(b.x + b.width).toBeLessThan(pane.x + pane.width - 10); }
  expect((await page.locator(".react-flow__controls-button svg").first().boundingBox())!.width).toBeGreaterThan(8);
  await expect(page.getByRole("navigation", { name: "Runs" }).getByRole("button", { name: /Run 1/ })).toContainText("No end reported · 1 correction");
  await page.screenshot({ path: "test-results/parallel.png" });
  await expect(badge(page, "a1/r1/build-1>a1/r1/security-1:needs")).toHaveCount(0); // a line that only says "waited for" has no number
  await page.getByRole("button", { name: "First failure" }).click();
  await expect(inspector(page)).toContainText("expected 403, received 200"); await expect(page.getByText(/Replay: event \d+ of/)).toBeVisible();
  await page.goto(`${T7}&attempt=a1&run=r2&with=a1%2Fr1`);
  await expect(inspector(page).getByRole("row", { name: /negative-shop/ })).toContainText("passed");
});
const ev = (n: number, type: string, data: object, more = {}) => ({ v: 1, id: `new-${n}`, workflow: "wf-T-7-01", attempt: "a2", run: "r1", source: "claude", seq: n, at: "2026-12-25T12:00:00Z", type, data, ...more });
test("live: keeps selection and view, survives repeats, holes and a lost connection", async ({ page }) => {
  await page.goto(`${T7}&attempt=a2&run=r1`);
  await node(page, "a2/r1/review-1").click();
  await page.getByRole("button", { name: "Zoom In" }).click(); await page.waitForTimeout(500);
  const before = await page.locator(".react-flow__viewport").getAttribute("style");
  const add = (e: object, how?: string) => page.evaluate(([e, how]) => (window as any).factory.add(e, how), [e, how] as const);
  await add(ev(4, "node.started", { role: "Extra one" }, { node: "x1" }), "twice"); await expect(node(page, "a2/r1/x1")).toHaveCount(1);
  await add(ev(5, "node.started", { role: "Extra two" }, { node: "x2" }), "missed"); await add(ev(6, "node.started", { role: "Extra three" }, { node: "x3" }));
  await expect(node(page, "a2/r1/x2")).toHaveCount(1); await expect(node(page, "a2/r1/x3")).toHaveCount(1);
  await page.evaluate(() => (window as any).factory.connection(false)); await expect(page.getByText(/Offline, last news/)).toBeVisible();
  await add(ev(8, "node.finished", { verdict: "accepted" }, { node: "review-1" }));
  await page.evaluate(() => (window as any).factory.connection(true));
  await expect(inspector(page).locator(".state")).toHaveText("Accepted"); await expect(page.getByText(/1 event not received/)).toBeVisible();
  expect(await page.locator(".react-flow__viewport").getAttribute("style")).toBe(before);
});
test("replay stands still while new events arrive, and plays", async ({ page }) => {
  await page.goto(`${T7}&at=8`);
  await expect(page.getByText("Replay: event 8 of 37")).toBeVisible(); await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await page.evaluate(e => (window as any).factory.add(e), ev(4, "heartbeat", {}));
  await expect(page.getByText("Replay: event 8 of 38")).toBeVisible(); await expect(page.locator(".react-flow__node")).toHaveCount(2);
  await page.getByLabel("Speed").selectOption("10"); await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("Replay: event 38 of 38")).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Back to latest" }).click(); await expect(page).not.toHaveURL(/at=/);
});
test("keyboard: open a step, change tabs, use the list instead of the diagram", async ({ page }) => {
  await page.goto(`${DEMO}&run=r2`);
  await node(page, "a1/r2/review-2").focus(); await page.keyboard.press("Enter");
  await expect(inspector(page).getByRole("heading", { name: "Reviewer" })).toBeVisible();
  await page.getByRole("tab", { name: "Summary" }).focus(); await page.keyboard.press("ArrowLeft"); await expect(page.getByRole("tab", { name: "Metrics" })).toBeFocused();
  await expect(inspector(page)).toContainText("Unknown, not reported by the session");
  await page.getByRole("button", { name: "List" }).click(); await page.getByLabel("Search").fill("returned"); await page.getByLabel("Search").fill("rejection");
  await page.getByRole("button", { name: /Reviewer.Tester → Builder returned · Correction 1/ }).press("Enter"); await expect(inspector(page)).toContainText("Changes requested");
});
test("phone: ticket picker, full-width diagram, inspector from below", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/"); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goto(`${DEMO}&run=r2`); await expect(inspector(page)).toHaveCSS("position", "static");
  await node(page, "a1/r2/review-2").click(); await expect(inspector(page)).toBeVisible();
  const box = (await inspector(page).boundingBox())!; expect(Math.round(box.width)).toBe(390); expect(Math.round(box.y + box.height)).toBe(780);
  await page.screenshot({ path: "test-results/phone.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Close" }).click(); await expect(inspector(page)).toHaveCSS("position", "static");
});
test("no access, no connection, signed out", async ({ page }) => {
  await page.goto("/?org=o1&workflow=wf-hidden"); await expect(page.getByText(/not its details/)).toBeVisible();
  await page.goto("/?org=o1&workflow=wf-unknown"); await expect(page.getByText(/does not exist, or you have no access/)).toBeVisible();
  await page.goto("/?mode=none"); await expect(page.getByText("Not connected")).toBeVisible();
  await page.goto("/?mode=out"); await expect(page.getByText("DEM-101")).toHaveCount(0); await page.getByRole("button", { name: "Sign in" }).click(); await expect(page.getByRole("button", { name: /DEM-101/ })).toBeVisible();
});
test("sign-in with e-mail and password", async ({ page }) => {
  await page.goto("/?mode=email"); await page.getByLabel("E-mail").fill("a@example.test"); await page.getByLabel("Password").fill("wrong"); await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Invalid login credentials"); await expect(page.getByText("DEM-101")).toHaveCount(0);
  await page.getByLabel("Password").fill("right"); await page.getByRole("button", { name: "Sign in" }).click(); await expect(page.getByRole("button", { name: /DEM-101/ })).toBeVisible();
});
test("a thousand events stay usable", async ({ page }) => {
  await page.goto("/?mode=big&org=o1&workflow=wf-big&run=r5"); await expect(page.locator('.react-flow__node[data-id^="a1/r5/"]').first()).toBeAttached({ timeout: 8000 }); // too large to read at once: it opens at the round that was asked for
  const t = Date.now(); await page.getByRole("button", { name: "Tools", exact: true }).click(); await expect(page.locator(".react-flow__node").first()).toBeAttached();
  expect(Date.now() - t).toBeLessThan(3000);
});
const part = (p: Page, name: RegExp) => p.getByRole("group", { name: "Parts of this ticket" }).getByRole("button", { name }).click();
test("every Claude seat is on the dashboard, with its teams, its room and why it cannot work, and changes live", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: "Teams", exact: true }).click(); await expect(page).toHaveURL(/view=teams/);
  for (const [name, says] of [["Engineer Two", "1 of 2 teams"], ["Engineer Four", "no start key saved (all)"], ["Engineer One", "1 of 2 teams"], ["Engineer Three", "0 of 2 teams"], ["Demo FDE", "No Claude seat"], ["Engineer Nine", "No Claude seat"]] as const) await expect(page.getByRole("region", { name, exact: true })).toContainText(says);
  const two = page.getByRole("region", { name: "Engineer Two" }), three = page.getByRole("region", { name: "Engineer Three" });
  await expect(two.getByRole("article")).toContainText("T-7"); await expect(two.getByRole("list", { name: "Agents of T-7" })).toContainText("Reviewer"); await expect(three).toContainText("No team at work");
  await page.screenshot({ path: "test-results/seats.png", fullPage: true });
  await page.evaluate(() => (window as any).factory.seat("user-3", { rests_until: new Date(Date.now() + 9e5).toISOString() })); await expect(three).toContainText("Claude's limit reached, rests until");
  await page.evaluate(() => (window as any).factory.seat("user-3", { rests_until: null, busy_teams: 2 })); await expect(three).toContainText("Full");
  // A session that somebody started by hand knows only a name; it stands with the seat of that name.
  await page.evaluate(() => { const f = (window as any).factory, e = (n: number, type: string, data: object) => f.add({ v: 1, id: `hand-${n}`, workflow: "wf-H-1-01", attempt: "a1", source: "claude", seq: n, at: new Date().toISOString(), type, data });
    e(1, "attempt.started", { fde: "Engineer Three", vm: "v", ticket: "H-1" }); });
  await expect(three.getByRole("article")).toContainText("H-1"); await expect(page.locator(".engineer")).toHaveCount(7);
  // A colleague without a seat is shown by name, and nothing can be started for them.
  await page.evaluate(() => (window as any).factory.seat("user-1", { teams: 0, points: 0, available: false, busy_teams: 0 })); const one = page.getByRole("region", { name: "Engineer One" }); await expect(one).toContainText("No Claude seat yet"); await expect(one).not.toContainText("of 0 teams");
});
test("loaded older work: a readable list, a board, and a ticket without a session still shows where it stands", async ({ page }) => {
  for (const [width, height] of [[1440, 900], [604, 800], [390, 780]] as const) {
    await page.setViewportSize({ width, height }); await page.goto("/?mode=import");
    await expect(page.locator("#person")).toContainText("Orders: the overview"); await expect(page.locator("#hold")).not.toHaveAttribute("open");
    expect(await page.locator(".page").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: `test-results/workflows-${width}.png` });
    await page.goto("/?mode=import&view=board"); await expect(page.getByRole("region", { name: /^Production request, 11$/ }).locator("li")).toHaveCount(11);
    expect(await page.locator(".page").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: `test-results/board-${width}.png` });
    await page.goto("/?mode=import&org=o1&workflow=import-p1-101"); await expect(page.getByRole("list", { name: "From ticket to production" }).locator("[aria-current]")).toContainText("Production request");
    await expect(page.getByText("No runs were recorded for this ticket")).toBeVisible(); await page.screenshot({ path: `test-results/ticket-${width}.png` });
  }
  // The arrow of an Integrations row belongs to that row alone, not to every line of text.
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto("/?mode=import&look=o1%2Fimport-p1-101"); await expect(page.locator(".peek header .line").first()).toBeVisible();
  expect(await page.locator(".peek header .line").evaluateAll(l => l.map(e => getComputedStyle(e, "::after").content))).toEqual(["none", "none"]); await page.screenshot({ path: "test-results/peek.png" });
});
test("the story tells the same as the diagram, in words, and leads to it", async ({ page }) => {
  await page.goto(DEMO); await expect(page.getByRole("region", { name: "Diagram" })).toBeInViewport({ ratio: 0.3 }); await part(page, /^History/); const story = page.getByRole("region", { name: "Story" });
  await story.getByRole("button", { name: /^Conversation/ }).click(); await expect(story.getByRole("listitem").first()).toContainText("wrote to");
  await story.getByRole("button", { name: /^Everything/ }).click(); await story.getByRole("button", { name: /Reviewer.Tester asked for changes/ }).first().click(); await expect(inspector(page).getByRole("heading", { name: "Reviewer" })).toBeVisible();
  await part(page, /^History/); await story.getByRole("button", { name: "Show this moment" }).last().click(); await expect(page.getByText(/^Replay: event/)).toBeVisible();
  await page.getByRole("button", { name: /Theme/ }).click(); await page.getByRole("button", { name: /Theme/ }).click(); await expect(page.locator("html")).toHaveAttribute("data-theme", "dark"); await page.screenshot({ path: "test-results/dark.png" });
});
test("decisions: each one shows what was tried and seen, or says that nothing was recorded", async ({ page }) => {
  await page.goto(T7); await part(page, /^Decisions and evidence \(\d+\)/);
  const box = page.getByRole("region", { name: "Decisions" }); await expect(box).toBeVisible();
  const review = box.locator("article", { hasText: "Reviewer/Tester asked for changes" }).first(); await expect(review.locator(".short li").first()).toContainText(/Does not work:|To repair:/); await expect(review.getByText("GET /shops/2 signed in for shop 1")).toBeHidden(); await review.locator("summary").click(); // first in plain points, then how it was checked
  await expect(review).toContainText("GET /shops/2 signed in for shop 1"); await expect(review).toContainText("200 with the page of shop 2");
  await expect(box.locator("article", { hasText: "Reviewer/Tester (running app) saw it fail" }).locator(".short")).toContainText("11 of 12 automated tests passed, 1 failed");
  const bare = box.locator("article", { hasText: "Security accepted the work" }).first();
  await expect(bare).toContainText("No evidence was recorded"); await expect(box).toContainText("without evidence");
  await page.screenshot({ path: "test-results/decisions.png", fullPage: true }); await review.getByRole("button", { name: "Show this step" }).click(); await expect(inspector(page)).toContainText("Another shop is refused");
  
});
test("roles: who waits for whom, a new role is checked and handed to GitHub, a changed one over the clipboard", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]); await context.route("https://github.com/**", r => r.fulfill({ body: "GitHub" })); await page.goto("/?mode=import&view=roles");
  const flow = page.getByRole("region", { name: "Who waits for whom" }); await expect(flow.locator("li")).toHaveCount(2); await flow.getByRole("button", { name: "Reviewer", exact: true }).click();
  await expect(page.getByRole("article")).toContainText("Waits for"); await expect(page.getByRole("article").getByRole("button", { name: "Products" })).toBeVisible();
  await page.getByRole("button", { name: "Add a role" }).click(); const form = page.getByRole("article", { name: "Form" });
  await form.getByLabel(/^Name/).fill("Cost Checker"); await form.getByLabel(/^What it does/).fill("Looks at what a change costs"); await form.getByLabel(/^Instructions/).fill("Judge what this change costs each month."); await form.getByLabel("Builder").check();
  await form.getByRole("button", { name: "Go on to GitHub" }).click(); await expect(form.getByRole("alert")).toContainText("needs Reviewer, Quality or Architect"); expect(context.pages()).toHaveLength(1);
  await form.getByLabel(/^Name/).fill("Cost Reviewer"); let [next] = await Promise.all([context.waitForEvent("page"), form.getByRole("button", { name: "Go on to GitHub" }).click()]);
  let to = new URL(next.url()); expect(to.origin + to.pathname).toBe("https://github.com/o/kit/new/main"); expect(to.searchParams.get("filename")).toBe("factory/agents/cost-reviewer.md");
  expect(to.searchParams.get("value")).toBe("---\nname: cost-reviewer\ndescription: Looks at what a change costs\njob: judges\ntools: Read, Grep, Glob\nmodel: sonnet\neffort: high\nneeds: builder\n---\nJudge what this change costs each month.\n");
  await page.screenshot({ path: "test-results/role-form.png", fullPage: true }); await next.close(); await form.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Change", exact: true }).click(); await expect(form.getByRole("link", { name: "See on GitHub" })).toHaveAttribute("href", "https://github.com/o/kit/commits/main/factory/agents/reviewer.md"); await form.getByLabel(/^What it does/).fill("Tries it all"); [next] = await Promise.all([context.waitForEvent("page"), form.getByRole("button", { name: "Go on to GitHub" }).click()]);
  expect(next.url()).toBe("https://github.com/o/kit/edit/main/factory/agents/reviewer.md"); await next.close(); expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("description: Tries it all"); await form.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Add a skill" }).click(); await form.getByLabel(/^Name/).fill("Billing"); await form.getByLabel(/^When to read it/).fill("Anything about invoices"); await form.getByLabel(/^Text/).fill("Invoices are made on the first."); [next] = await Promise.all([context.waitForEvent("page"), form.getByRole("button", { name: "Go on to GitHub" }).click()]);
  expect(new URL(next.url()).searchParams.get("filename")).toBe("factory/skills/billing/SKILL.md");
});
test("queues: incidents, bugs and the rest stand apart, with what waits in triage, on every view", async ({ page }) => {
  await page.goto("/?mode=import"); const queues = page.getByRole("group", { name: "Queue" }), titles = page.locator(".row .queue"); await expect(page.locator(".row").first()).toBeVisible();
  const all = await queues.getByRole("button").allTextContents(), n = (s: string) => Number(/\d+$/.exec(s)![0]); expect(all.map(s => s.replace(/\d+$/, ""))).toEqual(["Everything", "Development", "Incidents", "Bugs", "Security", "Unit tests", "Infrastructure"]);
  expect(n(all[0]!)).toBe(all.slice(1).reduce((x, s) => x + n(s), 0));
  await queues.getByRole("button", { name: /^Incidents/ }).click(); await expect(page).toHaveURL(/queue=incident/); expect(new Set(await titles.allTextContents())).toEqual(new Set(["Incident"]));
  await expect(page.locator(".row.triage")).toContainText("Nobody has looked at it yet"); await expect(page.locator(".row.triage")).toContainText("No project yet");
  await page.getByRole("button", { name: "Board", exact: true }).click(); await expect(page.getByRole("region", { name: "In triage, 1" })).toContainText("ALARM-1"); await expect(page).toHaveURL(/queue=incident/);
  const [ticket] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("button", { name: /many errors/ }).click()]); expect(ticket.url()).toMatch(/app\.clickup\.com|about:blank|chrome-error/); await ticket.close();
  await page.evaluate(() => (window as any).factory.triage([])); await expect(page.getByRole("region", { name: /In triage/ })).toHaveCount(0);
  await queues.getByRole("button", { name: /^Infrastructure/ }).click(); await expect(page.getByText("Nothing is in this queue")).toBeVisible();
  await queues.getByRole("button", { name: /^Everything/ }).click(); await page.getByRole("button", { name: "Per queue" }).click(); await expect(page.locator(".lane h2").first()).toHaveText("Development"); await page.screenshot({ path: "test-results/queues.png" });
});
for (const theme of ["light", "dark"]) test(`every stage has its own colour, the same in the list and on the board, readable in ${theme}`, async ({ page }) => {
  await page.addInitScript(t => { localStorage.theme = t; }, theme); await page.goto("/?mode=import&view=board"); await expect(page.locator(".column").first()).toBeVisible();
  const colours = await page.locator(".column").evaluateAll(l => l.map(b => getComputedStyle(b).borderTopColor)); expect(colours.length).toBeGreaterThanOrEqual(9); expect(new Set(colours).size).toBe(colours.length);
  // The words in a stage's colour stand out enough from what is behind them.
  const weak = await page.evaluate(() => { const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!, rgb = (s: string[]) => { c.clearRect(0, 0, 1, 1); for (const x of s) { c.fillStyle = x; c.fillRect(0, 0, 1, 1); } return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); }, light = (p: number[]) => { const [r, g, b] = p.map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
    return [...document.querySelectorAll(".column h3 span,.pill,.way")].map(e => { const back: string[] = []; for (let x: Element | null = e; x; x = x.parentElement) back.unshift(getComputedStyle(x).backgroundColor); const b = light(rgb(back)), t = light(rgb([...back, getComputedStyle(e).color])); return { text: e.textContent, ratio: (Math.max(b, t) + 0.05) / (Math.min(b, t) + 0.05) }; }).filter(x => x.ratio < 4.5); });
  expect(weak).toEqual([]);
  await page.screenshot({ path: `test-results/board-${theme}.png` }); const s5 = await page.locator(".column.s5").evaluate(b => getComputedStyle(b).borderTopColor);
  await page.goto("/?mode=import"); await page.getByLabel(/^Stage/).selectOption("s5"); await expect(page.locator(".row").first()).toContainText("Production request"); await expect(page.locator(".row").first().getByRole("img")).toHaveAccessibleName("Step 6 of 7"); expect(await page.locator(".row:not(.s5)").count()).toBe(0);
  expect(await page.locator(".row").first().evaluate(b => getComputedStyle(b).borderLeftColor)).toBe(s5); await page.getByLabel(/^Stage/).selectOption(""); await page.screenshot({ path: `test-results/list-${theme}.png` });
});
test("teams: everybody by name once, the whole team of a ticket, and from there to what each role is told", async ({ page }) => {
  await page.goto("/?view=teams"); await expect(page.getByRole("region", { name: "Engineer One" })).toHaveCount(1); await expect(page.getByRole("region", { name: "Engineer Nine" })).toContainText("No Claude seat set up");
  await expect(page.getByRole("region", { name: "Engineer Two" })).toContainText("Not started in this step: Builder, Security reviewer"); await page.screenshot({ path: "test-results/teams-all.png", fullPage: true });
  await page.getByRole("region", { name: "Every team has" }).getByRole("button", { name: /^Reviewer.Tester/ }).click(); await expect(page).toHaveURL(/view=roles/);
  const text = page.getByRole("article", { name: "Reviewer/Tester" }); await expect(text).toContainText("Read, Bash"); await expect(text).toContainText("<img src=x onerror=alert(1)>"); await expect(text.getByRole("button", { name: "Change", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Roles and skills" }).getByRole("button", { name: "Products" }).click(); await expect(page.getByRole("article", { name: "Products" }).getByRole("link", { name: "Change it on GitHub" })).toHaveAttribute("href", /^https:\/\/github\.com/); await page.screenshot({ path: "test-results/roles.png" });
  await page.setViewportSize({ width: 390, height: 780 }); expect(await page.locator(".page").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: "test-results/roles-phone.png" });
});
test("sorting: by when a ticket was added, begun, completed or by title, both ways; kept while a ticket is open", async ({ page }) => {
  await page.goto("/?mode=days"); const group = (id: string) => page.locator(`details#${id} .row b:first-child`).filter({ hasNotText: "Run" }), by = page.getByLabel("Sort by"), way = page.getByRole("button", { name: /^Direction/ });
  // As it comes, problems go first.
  await expect(group("person")).toHaveText(["Zulu", "Kilo"]); await expect(page.locator("details#done")).not.toHaveAttribute("open");
  await by.selectOption("added"); await expect(group("person")).toHaveText(["Kilo", "Zulu"]); await expect(page.locator(".heads")).toContainText("Added"); await expect(page.locator("details#person time").first()).toHaveAttribute("datetime", "2026-12-07T09:00:00Z");
  await way.click(); await expect(way).toHaveText("Oldest first"); await expect(group("person")).toHaveText(["Zulu", "Kilo"]);
  await page.locator("details#hold summary").click(); await expect(group("hold")).toHaveText(["Delta", "Echo"]);
  // Completed: the finished ones come first and are in sight; the others have no such date.
  await by.selectOption("finished"); await expect(page.locator("details.group").first()).toHaveAttribute("id", "done"); await expect(group("done")).toHaveText(["Alpha", "Gamma", "Beta"]); await expect(page.locator("details#person time")).toHaveCount(0);
  await way.click(); await expect(group("done")).toHaveText(["Beta", "Gamma", "Alpha"]);
  // It stays after opening a ticket, going back and loading again.
  await page.locator("details#done button.ticket").first().click(); await full(page); await expect(page.locator(".explorer")).toBeVisible(); await page.goBack(); await expect(by).toHaveValue("finished"); await expect(group("done")).toHaveText(["Beta", "Gamma", "Alpha"]);
  await page.goto("/?mode=days&sort=finished&turned=1"); await expect(group("done")).toHaveText(["Beta", "Gamma", "Alpha"]);
  await by.selectOption("title"); await expect(way).toHaveText("A to Z"); await page.locator("details#done summary").click(); await expect(group("done")).toHaveText(["Alpha", "Beta", "Gamma"]); await expect(page.locator(".heads")).toContainText("Last news");
  await page.goto("/?mode=old"); await expect(by.locator("option")).toHaveText(["Last news", "Title"]);
  await page.setViewportSize({ width: 390, height: 800 }); await page.goto("/?mode=days"); await by.selectOption("added"); await page.screenshot({ path: "test-results/sorting-phone.png" }); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
test("a store from before the queues still shows everything else", async ({ page }) => {
  await page.goto("/?mode=old"); await expect(page.getByRole("button", { name: /DEM-101/ })).toBeVisible(); await expect(page.getByRole("group", { name: "Queue" })).toHaveCount(0);
  await page.getByRole("button", { name: "Roles", exact: true }).click(); await expect(page.getByText("have not been loaded")).toBeVisible();
});
test("buttons: hold from the board, restart only after the session was stopped, and what became of it", async ({ page }) => {
  await page.goto("/?org=o1&view=board"); const card = page.locator(".column li").filter({ hasText: "T-7" });
  await card.getByRole("button", { name: "Options for T-7" }).click(); const box = page.getByRole("group", { name: "Steer T-7" });
  await expect(box.getByRole("button")).toHaveText(["Hold", "Restart", "Cancel ticket"]); await page.screenshot({ path: "test-results/buttons-board.png" });
  await box.getByRole("button", { name: "Hold" }).click(); await expect(box.getByRole("status")).toContainText("Engineer One asked for hold"); await expect(box.getByRole("button", { name: "Hold" })).toBeDisabled();
  await page.evaluate(() => (window as any).factory.pressed("The ticket has moved on: Released")); await expect(box.getByRole("status")).toContainText("Hold was not carried out: The ticket has moved on");
  await page.goto(T7); const steer = page.getByRole("group", { name: "Steer T-7" }), dialog = page.getByRole("dialog");
  await steer.getByRole("button", { name: "Restart" }).click(); await expect(dialog).toContainText("uses up one more attempt"); await dialog.getByRole("button", { name: "Back" }).click(); await expect(dialog).toHaveCount(0);
  await steer.getByRole("button", { name: "Restart" }).click(); await dialog.getByRole("button", { name: "Restart" }).click();
  await expect(dialog.getByRole("link", { name: "Open the session" })).toHaveAttribute("href", "https://claude.ai/code/cse_1"); await expect(dialog.getByRole("button", { name: "Restart" })).toBeDisabled(); await page.screenshot({ path: "test-results/buttons-dialog.png" });
  await dialog.getByLabel("I have stopped the session").check(); await dialog.getByRole("button", { name: "Restart" }).click(); await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).factory.asked)).toEqual([{ workflow: "wf-T-7-01", order: "Retry", stopped: true }]);
});
test("buttons: switched off, not allowed or brought over from earlier work say why; refused says why; fits a phone", async ({ page }) => {
  await page.goto("/?mode=import&org=o1&view=board"); await page.getByRole("button", { name: /^On hold/ }).first().click(); await page.getByRole("button", { name: /^Options for/ }).first().click();
  const earlier = page.getByRole("group", { name: /^Steer/ }); await expect(earlier).toContainText("cannot reach it"); await expect(earlier.getByRole("button").first()).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 780 }); await page.goto(T7); const steer = page.getByRole("group", { name: "Steer T-7" });
  await page.evaluate(() => (window as any).factory.refuse("Somebody has just asked for something here")); await steer.getByRole("button", { name: "Hold" }).click(); await expect(steer.getByRole("alert")).toContainText("just asked");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); await page.screenshot({ path: "test-results/buttons-phone.png" });
});
/** Opens the line of one service on the page Integrations; only one is open at a time. */
const unfold = async (page: Page, name: string) => { const line = page.getByRole("region", { name, exact: true }).locator("button.line"); if ((await line.getAttribute("aria-expanded")) !== "true") await line.click(); };
test("integrations: from nothing to switched on, and no key stays on the page, in its address or in the browser", async ({ page }) => {
  const KEYS = ["pk_planted_clickup", "ghp_planted_github", "sk-planted-claude", "planted-staging-password", "planted-dog-api", "planted-dog-app", "planted-bot-key"], [CLICK, HUB, CLAUDE, STAGING] = KEYS as [string, string, string, string];
  await page.goto("/?view=connect"); const card = (name: string) => page.getByRole("region", { name, exact: true }), press = async (name: string, b: string) => { if (name !== "Switch") await unfold(page, name); await card(name).getByRole("button", { name: b, exact: true }).click(); };
  await expect(card("Switch")).toContainText("ClickUp has no key"); await expect(card("Switch").getByRole("button", { name: "Switch on" })).toBeDisabled();
  await press("Switch", "Claude: no one's sessions can be started"); await expect(card("Claude")).toBeFocused(); await expect(card("Claude")).toBeInViewport();
  await expect(page.locator(".inside")).toHaveCount(1); await unfold(page, "ClickUp"); await expect(page.locator(".inside")).toHaveCount(1); await page.evaluate(() => (window as any).factory.desk.refuse(401)); const click = card("ClickUp").getByLabel(/^Key of the account/); await expect(click).toHaveAttribute("type", "password"); await click.fill("pk_wrong_key"); await press("ClickUp", "Connect with the key");
  await expect(page.getByRole("alert")).toHaveText("ClickUp does not accept this key"); await expect(click).toHaveValue(""); await page.evaluate(() => (window as any).factory.desk.refuse(0));
  await click.fill(CLICK); await press("ClickUp", "Connect with the key"); for (const [l, v] of [["Tickets", "1"], ["Engineers", "2"], ["Alarms", "3"]]) await card("ClickUp").getByLabel(new RegExp(`^${l}`)).selectOption(v!); await press("ClickUp", "Save the lists"); await expect(card("ClickUp").locator(".state-chip")).toHaveText("Connected");
  await press("GitHub", "Connect"); await card("GitHub").getByLabel(/^A GitHub key/).fill(HUB); await press("GitHub", "Show the repositories"); await card("GitHub").getByLabel("example/shop-api").check(); await card("GitHub").getByLabel(/^Repository with the test/).fill("example/set-ups"); await press("GitHub", "Connect these"); await expect(card("GitHub").locator(".state-chip")).toHaveText("1 repository");
  await press("Claude", "Add the first one"); await expect(card("Claude").getByLabel(/^Repositories, one/)).toHaveValue("example/set-ups\nexample/shop-api"); await press("Claude", "Save");
  await press("Claude", "Add an engineer's key"); await card("Claude").getByLabel(/^Engineer/).selectOption("1001"); await card("Claude").getByLabel(/^Number of the/).fill("trig_abc"); await card("Claude").getByLabel(/^Key of its/).fill(CLAUDE); await press("Claude", "Save"); await expect(card("Claude")).toContainText("Engineer One");
  await expect(card("Claude")).toContainText("Sessions report by themselves"); await expect(card("Claude").getByRole("button", { name: /Make the keys/ })).toHaveCount(0);
  const alarms = card("Datadog"); await press("Datadog", "Connect Datadog"); await alarms.getByLabel(/^Site/).selectOption("us5.datadoghq.com"); await expect(alarms.getByRole("link", { name: "Make one in Datadog" }).first()).toHaveAttribute("href", /^https:\/\/app\.us5\.datadoghq\.com\//); await alarms.getByLabel(/^API key/).fill(KEYS[4]!); await alarms.getByLabel(/^Application key/).fill(KEYS[5]!); await press("Datadog", "Show the monitors");
  await alarms.getByLabel(/^Errors in the shop/).check(); await expect(alarms.getByLabel("Project of Shop.Api")).toHaveValue("shop-api"); await press("Datadog", "Connect these"); await expect(alarms).toContainText("1 monitor changed in Datadog"); await expect(alarms.locator(".state-chip")).toHaveText("1 monitor"); await expect(alarms.locator(".subs")).toHaveText(/^Errors in the shop.* no alarm yet$/); expect(await page.evaluate(() => (window as any).factory.desk.monitors.map((m: any) => m.message))).toEqual(["Look\n@webhook-showrunner", "Slow"]);
  // A service without a project, whose tickets go to a person.
  const where = card("Services"); await press("Services", "Change"); await press("Services", "Add another"); await where.getByLabel("Service or function").last().fill("Phone.App"); await where.getByLabel("Project").last().selectOption({ label: "None of these" }); await where.getByLabel("Tickets go to").last().selectOption({ label: "Engineer Two" }); await page.screenshot({ path: "test-results/integrations-services.png" });
  await press("Services", "Save"); await expect(where.locator("li")).toHaveText([/^Shop\.Api/, "Phone.App tickets to Engineer Two"]); await expect(where.locator(".state-chip")).toHaveText("2 services");
  const bot = card("Replies in ClickUp"), chosen = () => page.evaluate(() => (window as any).factory.desk.now.settings.thread_channel); await press("Replies in ClickUp", "Add a bot account"); await bot.getByLabel(/^Key of the bot account/).fill("planted-bot-key"); await press("Replies in ClickUp", "Next"); await expect(bot.getByRole("button", { name: "Choose a channel" })).toBeDisabled();
  await bot.getByLabel("Find a channel").fill("alarms"); await expect(bot.getByRole("checkbox")).toHaveCount(2); await bot.getByLabel("alarms", { exact: true }).check(); await bot.getByLabel("alarms staging").check(); await page.screenshot({ path: "test-results/integrations-channels.png" }); const own = bot.getByLabel(/^Write Datadog's staging alarms into/); await expect(own.locator("option")).toHaveText(["Not used", "alarms", "alarms staging"]); await own.selectOption({ label: "alarms staging" }); await press("Replies in ClickUp", "Use 2 channels"); await expect(bot.locator(".state-chip")).toHaveText("2 channels"); expect(await chosen()).toBe("c1,c4");
  // Later, without the key: the chosen ones stand first, and one more is added.
  await press("Replies in ClickUp", "Change the channels"); await expect(bot.getByLabel(/^Key of the bot/)).toHaveCount(0); await expect(bot.locator(".tick").first()).toHaveText("alarms"); await expect(bot.locator(".tick").nth(1)).toHaveText("alarms staging"); await bot.getByLabel("backend").check(); await press("Replies in ClickUp", "Use 3 channels"); await expect(bot.locator(".state-chip")).toHaveText("3 channels"); expect(await chosen()).toBe("c1,c4,c9"); expect(await page.evaluate(() => (window as any).factory.desk.now.settings.staging_channel)).toBe("c4"); await expect(bot.locator(".subs li")).toHaveText([/^alarms/, /^alarms staging/, /^backend/]); await page.screenshot({ path: "test-results/integrations-subscribed.png" });
  const aws = card("AWS"); await unfold(page, "AWS"); await expect(aws.getByRole("button", { name: "Connect AWS" })).toBeDisabled(); await aws.getByLabel("Region").selectOption("eu-west-2"); await press("AWS", "Connect AWS"); await expect(aws.getByRole("link", { name: "Open AWS" })).toHaveAttribute("href", /^https:\/\/eu-west-2\.console\.aws\.amazon\.com\/cloudformation\/home\?region=eu-west-2#\/stacks\/create/); await expect(aws.getByLabel("Address for AWS")).toHaveValue(/\/dispatch\/alarm\/[\w-]{48}$/); await press("AWS", "Done"); await expect(aws.getByLabel("Address for AWS")).toHaveCount(0); await expect(aws).toContainText("AWS has sent no alarm yet");
  await press("Other keys", "Add staging sign-ins"); await press("Other keys", "Add another role"); await press("Other keys", "Add another role"); await card("Other keys").getByRole("button", { name: "Take out sign-in 2" }).click();
  for (const [n, role] of [[1, "Manager"], [2, "Shop Admin"]] as const) { const one = card("Other keys").getByRole("group", { name: `Sign-in ${n}` }); await one.getByLabel("Role").fill(role); await one.getByLabel("User").fill("tester"); await expect(one.getByLabel("Password")).toHaveAttribute("type", "password"); await one.getByLabel("Password").fill(STAGING); }
  await press("Other keys", "Save"); for (const role of ["Manager", "Shop admin"]) await expect(card("Other keys")).toContainText(`Staging sign-in: ${role} all projects, sessions may use it`); await expect(card("Other keys").locator(".state-chip")).toHaveText("2 stored");
  await card("Switch").scrollIntoViewIfNeeded(); await page.screenshot({ path: "test-results/integrations.png" });
  await press("Switch", "Switch on"); await press("Switch", "Yes, switch on"); await expect(card("Switch")).toContainText("Showrunner is on");
  const left = await page.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll("input,textarea")].map(i => (i as HTMLInputElement).value).join() + location.href + JSON.stringify([{ ...localStorage }, { ...sessionStorage }, (window as any).factory.desk.now])); for (const k of KEYS) expect(left).not.toContain(k);
  await card("Other keys").getByRole("button", { name: "Remove Staging sign-in: Manager" }).click(); await press("Other keys", "Yes, remove"); await expect(card("Other keys")).not.toContainText("Manager"); await expect(card("Other keys")).toContainText("Shop admin");
});
test("integrations: what was chosen in a form stays while news arrive and when saving is refused", async ({ page }) => {
  await page.goto("/?view=connect"); const card = (name: string) => page.getByRole("region", { name, exact: true }), news = async () => { for (let i = 0; i < 3; i++) { await page.evaluate(i => { (window as any).factory.seat("1", { busy_teams: i }); (window as any).factory.connection(i % 2 === 1); }, i); } await page.evaluate(() => (window as any).factory.connection(true)); };
  await unfold(page, "ClickUp"); await card("ClickUp").getByLabel(/^Key of the account/).fill("pk_planted_clickup"); await card("ClickUp").getByRole("button", { name: "Connect with the key" }).click(); const tickets = card("ClickUp").getByLabel(/^Tickets/); await tickets.selectOption("1"); await card("ClickUp").getByLabel(/^Engineers/).selectOption("1"); await news(); await expect(tickets).toHaveValue("1");
  await card("ClickUp").getByRole("button", { name: "Save the lists" }).click(); await expect(page.getByRole("alert")).toHaveText("Each purpose needs its own list"); await expect(tickets).toHaveValue("1"); await card("ClickUp").getByRole("button", { name: "Cancel" }).click();
  await unfold(page, "Settings file"); await card("Settings file").locator("input").setInputFiles({ name: "s.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ projects: [{ project: "shop", name: "Shop", repo: "example/shop-api", base: "main" }] })) }); await expect(card("GitHub").locator(".state-chip")).toHaveText("1 repository"); await unfold(page, "GitHub"); await expect(card("GitHub")).toContainText("example/shop-api");
  await unfold(page, "Other keys"); await card("Other keys").getByRole("button", { name: "Add a key" }).click(); const where = card("Other keys").locator("select"); await card("Other keys").getByLabel(/^Name/).fill("GIT_KEY"); await card("Other keys").getByLabel("The key").fill("planted-value"); await where.selectOption("shop"); await news(); await expect(where).toHaveValue("shop");
  await card("Other keys").getByRole("button", { name: "Save" }).click(); await expect(page.getByRole("alert")).toContainText("Take another one"); await expect(where).toHaveValue("shop"); await card("Other keys").getByLabel(/^Name/).fill("SHOP_KEY"); await card("Other keys").getByLabel("The key").fill("planted-value"); await card("Other keys").getByRole("button", { name: "Save" }).click();
  await expect(card("Other keys")).toContainText("SHOP_KEY"); expect(await page.evaluate(() => (window as any).factory.desk.now.connections.find((c: any) => c.name === "SHOP_KEY"))).toMatchObject({ project: "shop", sessions: false });
});
test("integrations: only for whoever may change them, says what is wrong, takes a settings file, fits a phone and the dark", async ({ page }) => {
  for (const mode of ["looks", "old"]) { await page.goto(`/?mode=${mode}&view=connect`); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Workflows"); await expect(page.getByRole("navigation", { name: "Views" }).getByRole("button", { name: "Integrations" })).toHaveCount(0); }
  await page.emulateMedia({ colorScheme: "dark" }); await page.setViewportSize({ width: 390, height: 780 }); await page.goto("/?view=connect"); const card = (name: string) => page.getByRole("region", { name, exact: true });
  const file = { workspace: "w1", delivery: "1", capacity: "2", kit: "example/set-ups", projects: [{ id: "trips", repo: "example/trips-api", base: "main" }], environments: { all: ["example/set-ups", "example/trips-api"] } }, load = (x: string) => card("Settings file").locator("input").setInputFiles({ name: "s.json", mimeType: "application/json", buffer: Buffer.from(x) });
  await unfold(page, "Settings file"); await load("not json"); await expect(card("Settings file").getByRole("alert")).toHaveText("This file cannot be read"); await load(JSON.stringify(file)); await unfold(page, "GitHub"); await expect(card("GitHub")).toContainText("example/trips-api");
  await card("GitHub").getByRole("button", { name: "Change or connect again" }).click(); await card("GitHub").getByLabel(/^A GitHub key/).fill("ghp_planted_github"); await card("GitHub").getByRole("button", { name: "Show the repositories" }).click(); await card("GitHub").getByRole("button", { name: "Connect these" }).click();
  await expect(card("GitHub")).toContainText("trips has no test set-up in example/set-ups"); await expect(card("GitHub").locator(".state-chip")).toHaveText("Needs a look");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); for (const b of await page.getByRole("navigation", { name: "Views" }).getByRole("button").all()) expect(await b.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); await page.screenshot({ path: "test-results/integrations-phone.png" });
});
test("integrations: one click at ClickUp and GitHub, set up once; stopping there or a strange way back changes nothing", async ({ page }) => {
  const card = (name: string) => page.getByRole("region", { name, exact: true }), press = async (name: string, b: string) => { await unfold(page, name); await card(name).getByRole("button", { name: b, exact: true }).click(); }, PLANTED = ["planted-app-secret", "planted-code", "planted-clickup-access", "planted-github-access"]; let stop = false; const asked: URL[] = [];
  // The other service: it notes what it was asked and sends the person back, with or without a yes.
  for (const at of ["https://app.clickup.com/**", "https://github.com/**"]) await page.route(at, r => { const u = new URL(r.request().url()); asked.push(u); const to = `${u.searchParams.get("redirect_uri")}?${stop ? "error=access_denied&error_description=no" : "code=planted-code"}&state=${u.searchParams.get("state")}`; return r.fulfill({ status: 302, headers: { location: to } }); });
  await page.goto("/?view=connect"); for (const [name, open] of [["ClickUp", false], ["GitHub", true]] as const) { await unfold(page, name); if (open) await press(name, "Connect"); await card(name).getByText("Connect with one click instead").click(); await expect(card(name).locator("ol code")).toHaveText(/^http:\/\/127\.0\.0\.1:\d+\/$/); await card(name).getByLabel("Client ID").fill(`app-of-${name}`); await card(name).getByLabel("Client secret").fill("planted-app-secret"); await press(name, "Save"); }
  stop = true; await press("GitHub", "Connect with GitHub"); await expect(page.getByRole("status").filter({ hasText: "You did not agree there" })).toBeVisible(); await expect(card("GitHub").locator(".state-chip")).toHaveText("Not connected"); await expect(page).toHaveURL(/\/\?view=connect$/);
  stop = false; await press("ClickUp", "Connect with ClickUp"); for (const [l, v] of [["Tickets", "1"], ["Engineers", "2"]]) await card("ClickUp").getByLabel(new RegExp(`^${l}`)).selectOption(v!); await press("ClickUp", "Save the lists"); await expect(card("ClickUp").locator(".state-chip")).toHaveText("Connected");
  await press("GitHub", "Connect"); await page.screenshot({ path: "test-results/one-click.png", fullPage: true }); await press("GitHub", "Connect with GitHub"); await card("GitHub").getByLabel("example/shop-api").check(); await card("GitHub").getByLabel(/^Repository with the test/).fill("example/set-ups"); await press("GitHub", "Connect these"); await expect(card("GitHub").locator(".state-chip")).toHaveText("1 repository");
  expect(asked.map(u => [u.host, u.searchParams.get("client_id"), u.searchParams.get("scope")])).toEqual([["github.com", "app-of-GitHub", "repo"], ["app.clickup.com", "app-of-ClickUp", null], ["github.com", "app-of-GitHub", "repo"]]); await expect(page).toHaveURL(/\/\?view=connect$/);
  const left = await page.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll("input")].map(i => i.value).join() + location.href + JSON.stringify([{ ...localStorage }, { ...sessionStorage }, (window as any).factory.desk.now])); for (const k of PLANTED) expect(left).not.toContain(k);
  await page.goto(`/?code=planted-code&state=sr-${"x".repeat(48)}`); await expect(page.getByRole("alert")).toContainText("did not begin here"); await expect(card("ClickUp")).toBeVisible(); await expect(page).toHaveURL(/\/\?view=connect$/);
});

test("the demo of the README: believable tickets, and every decision has its evidence", async ({ page }) => {
  await page.goto("/?mode=demo"); await expect(page.getByText("SHOP-12")).toBeVisible(); await expect(page.getByText("No title")).toHaveCount(0);
  await page.goto("/?mode=demo&org=o1&workflow=wf-SHOP-12-01"); await expect(page.getByText("it was seen working on staging")).toBeVisible();
  await page.getByText(/^Decisions and evidence/).first().click(); await expect(page.getByText("Nobody opens the order or the invoice of somebody else on staging").first()).toBeVisible(); await expect(page.getByText(/without evidence/)).toHaveCount(0);
});
