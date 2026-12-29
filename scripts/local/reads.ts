// Which tools of the connections that Claude Code has only read, and only in ticket systems.
export const TRACKERS = /clickup|jira|atlassian|linear|github|gitlab|asana|monday|notion|trello|shortcut|youtrack|azure|devops/i;
const READS = /(^|[_-])(get|list|search|filter|find|read|fetch|query|view|info|whoami)([_-]|$)/i, CHANGES = /(^|[_-])(create|update|delete|add|remove|send|set|merge|move|write|execute|run|attach|start|stop|post|edit|upload|archive|assign|close|resolve|transition|ask|share|invite)([_-]|$)/i;
/** Asked before each tool of that run. What is not clearly reading in a ticket system is refused. */
export function onlyReads(name: string): boolean {
  const [, server = "", tool = ""] = /^mcp__(.+?)__(.+)$/.exec(name) ?? [], words = tool.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return TRACKERS.test(server) && READS.test(words) && !CHANGES.test(words);
}
