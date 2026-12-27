import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { asRole } from "../../apps/explorer/src/kit-files.ts";
import { redactText } from "../redact.ts";
import { readRole, writeRole } from "../kit.ts";
test("a role that went through the library comes back from the form unchanged", () => {
  const at = process.env.KIT_AGENTS ?? "templates/claude/factory/agents";
  for (const f of readdirSync(at)) { const r = readRole(f.slice(0, -3), readFileSync(`${at}/${f}`, "utf8"))!; assert.deepEqual(readRole(r.id, writeRole(asRole({ ...r, kind: "role", name: "", body: redactText(r.body), updated_at: "" }))), r, f); }
});
