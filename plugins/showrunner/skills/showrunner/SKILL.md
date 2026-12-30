---
name: showrunner
description: Opens the Showrunner dashboard on this computer, where the user writes a ticket, presses Start and watches agents build and check it. Use when the user asks for Showrunner, its dashboard or its tickets, or wants to stop it.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/app/showrunner.mjs" *), PowerShell(node "${CLAUDE_PLUGIN_ROOT}/app/showrunner.mjs" *)
---
# Open the dashboard

Run this from the folder of the user's repository, and nothing before it:

```
node "${CLAUDE_PLUGIN_ROOT}/app/showrunner.mjs" open
```

It starts the dashboard if it is not running, opens the browser and comes back at once. Say in one short sentence what it printed. The rest happens on the page: it asks what to build, and offers one button for a program or a sign-in that is missing. Do not explore the code, and do not build anything here.

**To stop it:** the same command with `stop` instead of `open`. An agent at work is then put on hold, so say that first if the user did not ask for it.

**If `node` is missing or older than 22.18:** Showrunner needs it. Say so, and offer to install it: on Windows `winget install --exact --id OpenJS.NodeJS.LTS --source winget`, on a Mac `brew install node`, elsewhere with the system's own installer. Run that only after the user's yes. This session does not know the new program yet, so then call it by its full path, on Windows usually `C:\Program Files\nodejs\node.exe`.

**If it prints an error,** show it to the user as it is. Do not end other programs to make room.

**If the user already said what they want built,** open the dashboard all the same and give them their words to paste into the first field. Showrunner works only on tickets that are made in it, never on those of ClickUp, Jira, GitHub or another system. For one ticket in this conversation, without the dashboard, there is `/showrunner:ticket`.
