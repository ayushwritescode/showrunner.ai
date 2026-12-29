// The run that looks for tickets may only read, and only in ticket systems.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { onlyReads } from "../local/reads.ts";

test("reading in a ticket system is allowed", () => {
  for (const t of ["mcp__claude_ai_ClickUp__clickup_filter_tasks", "mcp__claude_ai_ClickUp__clickup_get_user", "mcp__claude_ai_ClickUp__clickup_get_task_comments", "mcp__claude_ai_Atlassian__getJiraIssue", "mcp__claude_ai_Atlassian__searchJiraIssuesUsingJql", "mcp__claude_ai_Atlassian__atlassianUserInfo", "mcp__claude_ai_Linear__list_issues", "mcp__github__issue_read", "mcp__claude_ai_Notion__notion-fetch", "mcp__claude_ai_Asana__asana_typeahead_search"]) assert.ok(onlyReads(t), t);
});
test("changing something, other systems and other tools are refused", () => {
  for (const t of ["mcp__claude_ai_ClickUp__clickup_update_task", "mcp__claude_ai_ClickUp__clickup_create_task_comment", "mcp__claude_ai_ClickUp__clickup_execute_operator", "mcp__claude_ai_ClickUp__clickup_ask_brain", "mcp__claude_ai_ClickUp__clickup_send_chat_message", "mcp__claude_ai_Atlassian__addCommentToJiraIssue", "mcp__claude_ai_Atlassian__editJiraIssue", "mcp__claude_ai_Atlassian__transitionJiraIssue", "mcp__claude_ai_Linear__save_issue", "mcp__github__merge_pull_request", "mcp__claude_ai_Gmail__search_threads", "mcp__claude_ai_Google_Drive__search_files", "mcp__claude_ai_Datadog__search_logs", "Bash", "Read", "", "mcp__clickup__"]) assert.equal(onlyReads(t), false, t);
});
test("the packed hook answers always, and without a clear yes it is no", () => {
  const tool = fileURLToPath(new URL("../../plugins/showrunner/skills/ticket/scripts/showrunner.mjs", import.meta.url)), says = (input: string) => JSON.parse(execFileSync(process.execPath, [tool, "reads"], { input, encoding: "utf8" })).hookSpecificOutput.permissionDecision;
  assert.equal(says('{"tool_name":"mcp__claude_ai_ClickUp__clickup_get_task"}'), "allow"); assert.equal(says('{"tool_name":"mcp__claude_ai_ClickUp__clickup_delete_task"}'), "deny"); assert.equal(says("not readable"), "deny"); assert.equal(says("{}"), "deny");
});
