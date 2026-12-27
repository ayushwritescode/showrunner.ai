import test from "node:test";
import assert from "node:assert/strict";
import { join, messageOf, noted, readAlarm, sameness, ticketOf, wordsOf, type Alarm, type Group } from "../alerts.ts";
const NOW = "2026-12-28T09:00:00.000Z", at = (m: number) => new Date(Date.parse(NOW) + m * 60_000).toISOString();
const services = [{ name: "Shop.API", project: "shop" }, { name: "ShopPhoneApp", person: "1002" }, { name: "nightly-mail", project: "shop", environment: "production" as const }];
const datadog = (more = {}) => ({ source: "datadog", monitor: "123", transition: "Triggered", title: "[Triggered on {host:x}] Many errors", tags: "env:prod,service:Shop.API,version:1.4.2", url: "https://us5.datadoghq.com/monitors/123?token=abc", text: "Sign-in failed for ann@example.com password=hunter2", ...more });
const aws = (state = "ALARM", more = {}) => ({ Type: "Notification", Message: JSON.stringify({ AlarmName: "nightly-mail errors", NewStateValue: state, NewStateReason: "Threshold crossed", Trigger: { Dimensions: [{ name: "FunctionName", value: "nightly-mail" }] }, ...more }) });
const read = (x: unknown) => readAlarm(x, services) as Alarm;

test("Datadog and CloudWatch are read into one form, without secrets, addresses or signed links", () => {
  const d = read(datadog()); assert.deepEqual([d.project, d.environment, d.version, d.title, d.recovered], ["shop", "production", "1.4.2", "Many errors", false]);
  assert.doesNotMatch(JSON.stringify(d), /hunter2|ann@example|token=abc/); assert.equal(read(JSON.stringify(datadog())).key, d.key); assert.equal(read(datadog({ url: "https://evil.example/x" })).url, undefined);
  const a = read(aws()); assert.deepEqual([a.source, a.service, a.project, a.environment], ["cloudwatch", "nightly-mail", "shop", "production"]); assert.equal(read(JSON.parse(aws().Message)).key, a.key); assert.equal(read(aws("OK")).recovered, true);
});
test("an alarm that EventBridge passes on is the same alarm as the one from its topic", () => {
  // The form of AWS's own example of this event
  const event = (value: string) => ({ Type: "Notification", Message: JSON.stringify({ version: "0", "detail-type": "CloudWatch Alarm State Change", source: "aws.cloudwatch", region: "eu-west-2", detail: { alarmName: "nightly-mail errors", configuration: { description: "Too many \"errors\"", metrics: [{ id: "a", metricStat: { metric: { namespace: "AWS/Lambda", name: "Errors", dimensions: { FunctionName: "nightly-mail" } }, period: 300, stat: "Sum" }, returnData: true }] }, previousState: { value: "OK" }, state: { value, reason: "Threshold Crossed: 1 datapoint" } } }) });
  const a = read(event("ALARM")); assert.equal(a.key, read(aws()).key); assert.deepEqual([a.service, a.project, a.recovered], ["nightly-mail", "shop", false]); assert.match(a.text, /Too many "errors" Threshold Crossed/); assert.equal(read(event("OK")).recovered, true); assert.equal(readAlarm(event("INSUFFICIENT_DATA"), services), null);
  assert.equal(read({ Type: "Notification", Message: JSON.stringify({ "detail-type": "CloudWatch Alarm State Change", detail: { alarmName: "both", state: { value: "ALARM" } } }) }).service, ""); // an alarm made of other alarms has no sizes
});
test("what is not an alarm does nothing, and a person confirms AWS's question", () => {
  for (const x of [null, "{", "text", {}, { source: "datadog" }, aws("INSUFFICIENT_DATA"), { Type: "Notification", Message: "hello" }]) assert.equal(readAlarm(x, services), null);
  assert.match((readAlarm({ Type: "SubscriptionConfirmation", SubscribeURL: "https://x" }, services) as any).person, /person confirms/);
});
test("the same error at the same place is one kind, whatever numbers and machines stand in it; another error is another kind", () => {
  const mail = (error: string, path: string, server = "SERVER-1", n = "24.0") => `\\[P5\\] TRIGGERED: ERRORS\n\nService: Shop.API (production)\nError: ${error}\nRequest: ${path}\nServer: ${server}\nErrors in last 15 min: ${n}\nOpen in Datadog: [https://us5.datadoghq.com/monitors/123](https://us5.datadoghq.com/monitors/123)\n[mail.html](https://files.test/a?authz_token=eyJhbGciOi.secret)`;
  const of = (...x: [string, string, string?, string?]) => sameness(wordsOf(mail(...x))), says = wordsOf(mail("Could not find Colour", "/api/v2/orders/list")); assert.match(says, /Could not find Colour Request: \/api\/v2\/orders\/list/); assert.doesNotMatch(says, /https?:|token|secret|Open in/);
  assert.equal(of("no row 17", "/api/orders/991"), of("no row 4", "/api/orders/12", "SERVER-22", "3.0")); assert.notEqual(of("no row", "/api/orders"), of("no row", "/api/trips")); assert.notEqual(of("status 500", "/a"), of("status 404", "/a")); assert.equal(sameness(""), "-"); const first = wordsOf(mail("no row", "/a")); for (const again of ["RE-TRIGGERED", "Re-Triggered", "WARN"]) assert.equal(sameness(first.replace("TRIGGERED", again)), sameness(first)); assert.equal(sameness("[Triggered on {service:x}] Errors"), sameness("[Re-Triggered on {service:x}] Errors")); assert.match(wordsOf("only one line"), /only one line/);
});
test("the message in the chat that brought the alarm is found by its monitor, service, environment and time, and that it went off", () => {
  const t = Date.parse(NOW), mail = (id: string, monitor: string, min: number, first = "\\[P5\\] TRIGGERED: PROD ERROR", service = "shop") => ({ id, at: t + min * 60_000, text: `${first}\n\nService: ${service}\nOpen in Datadog: https://us5.datadoghq.com/monitors/${monitor}\n` }), key = "datadog|24|shop|production", id = (k: string, list: any[], used?: string[]) => messageOf(k, NOW, list, used)?.id;
  const list = [mail("a", "24", -200), mail("b", "24", 2, "[P5] RECOVERED: PROD ERROR"), mail("c", "245", 1), mail("d", "24", 6), mail("e", "24", 3)]; assert.equal(id(key, list), "e"); assert.equal(id(key, list, ["e"]), "d"); assert.equal(id(key, list, ["e", "d"]), undefined);
  assert.equal(id(key, [mail("a", "24", 45), mail("c", "245", 1)]), undefined); assert.equal(id("datadog||x|y", [mail("a", "24", 1)]), undefined);
  const two = [mail("w", "24", 1, undefined, "Trips.Api"), mail("r", "24", 9, undefined, "Shop.Web")]; assert.equal(id("datadog|24|acme.shop.web|production", two), "r"); assert.equal(id("datadog|24|acme.sign-in|production", two), undefined); // the right one is still on its way
  const where = [mail("s", "24", 1, undefined, "Shop.Web (staging)"), mail("p", "24", 5, undefined, "Shop.Web (production)")]; assert.equal(id("datadog|24|shop.web|production", where), "p"); assert.equal(id("datadog|24|shop.web|staging", where), "s");
  assert.equal(id("cloudwatch|shop-errors|-|production", [{ id: "o", at: t, text: 'OK: "shop-errors" in EU' }, { id: "g", at: t, text: 'ALARM: "shop-errors" in EU' }]), "g");
});
test("a repeat is only counted; what was left alone comes back when it keeps coming; after a finished ticket it is looked at again", () => {
  const a = read(datadog()); let g = join(a, "Error x", null, false, NOW); assert.deepEqual([g.state, g.count, g.project, g.version, noted(g)], ["waiting", 1, "shop", "1.4.2", "Noted."]);
  g = join(a, "Error x", g, false, at(1)); assert.deepEqual([g.state, g.count, g.asked, noted(g)], ["waiting", 2, NOW, "Noted. Seen 2 times."]);
  g = { ...g, state: "settled", looked: 2 }; for (let i = 3; i < 10; i++) { g = join(a, "Error x", g, false, at(i)); assert.equal(g.state, "settled"); } assert.equal(noted(g), "Noted. The same as before, seen 9 times.");
  g = join(a, "Error x", g, false, at(10)); assert.deepEqual([g.state, g.asked], ["waiting", at(10)]);
  g = { ...g, state: "settled", looked: 1, ticket: "t1", quiet: true }; g = join(a, "Error x", g, false, at(11)); assert.deepEqual([g.state, g.quiet], ["settled", false]); assert.match(noted(g), /seen 11 times\. Ticket: https:\/\/app\.clickup\.com\/t\/t1$/);
  g = join(a, "Error x", g, true, at(12)); assert.deepEqual([g.state, g.ticket], ["waiting", null]);
});
test("one ticket for all alarms with one cause: for triage, for the person or project they share, and never an order to work", () => {
  const kind = (more = {}, says = "Error x") => join(read(datadog(more)), says, null, false, NOW), v = { title: "Alerts cannot be listed", what: "The list fails.", criteria: ["The list answers"] };
  const t = ticketOf([kind(), kind({ monitor: "9" }, "Error y")], v); assert.deepEqual([t.name, t.tag, t.priority, t.status, t.fields], ["Incident: Alerts cannot be listed", "incident", 1, "Triage", { Project: "shop" }]); assert.match(t.description, /^The list fails\.[^]*Error x[^]*Error y[^]*1\. The list answers[^]*Nobody works on this yet/); assert.doesNotMatch(t.description, /accepted when|acceptance criteria/i);
  const staging = kind({ tags: "env:staging,service:Shop.API" }); assert.deepEqual([ticketOf([staging], v).tag, ticketOf([staging, kind()], v).tag, ticketOf([kind({ tags: "" })], v).tag], ["staging", "incident", "incident"]); assert.deepEqual([ticketOf([staging], v).name, ticketOf([staging], v).priority], ["Staging: Alerts cannot be listed", 4]); // unknown counts as serious
  const phone = kind({ tags: "service:shopphoneapp" }); assert.deepEqual([ticketOf([phone], v).person, ticketOf([phone], v).fields], ["1002", {}]); const mixed = ticketOf([phone, kind()], v); assert.deepEqual(["person" in mixed, mixed.fields], [false, {}]);
});
