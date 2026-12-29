# ClickUp

ClickUp is the only source of tickets for the cloud version today. [Other providers](../README.md#integrations) are in development.

Field names must be exactly these. People change the first group; the factory writes the second.

**On every ticket, by people**

| Field | Type | Meaning |
|---|---|---|
| Command | Drop-down: Ready, Hold, Resume, Cancel, Reassign, Retry | What a person wants. The factory empties it when it is done |
| Project | Drop-down, the project ids (`shop`, `maps`, `trips`, `backend`, …) | Decides repository and set-up |
| Test environment | Drop-down, the names in `private.factory.environments` | The local apps and databases for the work, for example only the APIs, or everything with the web apps. Normally empty: the agent looks at the work and starts what it needs. A choice must hold the project's repository |
| Weight | Number | 1 small fix, 2 several services, 3 complex migration |
| Acceptance criteria | Text | Numbered, each one checkable |
| Scope, Approved scope | Number | Raise Scope with every change of the task. Work goes on only when both are equal |
| Engineer | People, one | Empty: the factory chooses. Filled: respected, also when that means waiting |
| Ready since | Date | Set together with Ready; decides who is first within a priority |
| Session stopped | Checkbox | Ticked only after looking in Claude that the old session has ended |
| Urgent | Checkbox | The ticket goes first. The way and the checks stay the same; what cannot wait for them goes through the hotfix pipeline that a person starts |
| Cycle, Most attempts | Number | Cycle goes up when finished work is opened again. Attempts: 3 if empty |

**By the factory:** Run, Attempt, Session (link), Branch, Staging request, Production request, Tested revision, Corrections, Blocker, Returned because (the link of a declined production request; the next session reads the comments there). When a person raises Cycle, set Corrections back to 0.

**Status:** Queued, Starting, Building, Testing, Reviewing, Waiting for staging, Staging test, Production PR, Needs attention, On hold, Cancelled, Released.

ClickUp shows and keeps them in lower case; the factory reads both. Queued is the opening status, Cancelled counts as done, Released as closed.

**Where:** one folder with the lists Delivery, Triage and Capacity. Project and Engineer belong to the folder, so a ticket keeps its project when it moves from Triage to Delivery. When ClickUp already knows a field of the same name and type, it links that one instead of making a new one: do not rename such a shared field. A new project needs its id as an option in Project (folder) and in Projects (Capacity).

**Queues:** the tag `incident`, `bug`, `security`, `tests` or `infrastructure` puts a ticket in that queue on the dashboard; without one it is development. It only sorts: priority and Urgent decide who goes first.

**Triage list,** where the tickets of alarms arrive when one is needed: status Triage, the field Project, tags `incident` and `bug`. A person looks, writes the criteria, then moves the task to the delivery list and gives Ready.

**Capacity list,** one task for each engineer: Engineer (people), Projects (labels), Available, Paused (checkboxes), Points (3), Most teams (2), Reserved (points for other work).

**Automatic start:** with `private.factory.automatic` a ticket needs no command. Every ticket in Delivery with the status Queued, a Project and criteria (the field, or a list under "Accepted when" in its text) starts by itself; Weight counts as 2 and Scope as 1 when empty. A command, another status or two different scopes still count. So putting a ticket into that list is the order: only people who may order work should have access to it.

**Wake-up:** a ClickUp webhook on the Delivery list to `ADDRESS/dispatch/clickup`, signed by ClickUp; it is made when the lists are chosen on the page Integrations. It is only a wake-up; what it contains is never used.

**Who may give commands:** ClickUp cannot be relied on to say who changed a field. Restrict the list to the engineers.

What happens after a command:

| Command | Before a session | During a session |
|---|---|---|
| Hold | Leaves the queue | The release stops at once. The session stops at its next checkpoint, or its owner stops it in Claude |
| Resume | Back in the queue | Goes on, with the newest approved scope |
| Cancel | Cancelled | Needs attention until Session stopped is ticked |
| Reassign | Another engineer | The same, then a new attempt by somebody else, from the old branch |
| Retry | Starts | The same, then a new attempt |

**From the dashboard:** Hold, Resume, Restart (Retry) and Cancel are also buttons on the ticket. A press is kept with the person's name (`presses`), and the dispatcher writes it into Command, so ClickUp stays the one place that says what a person wants. A press is refused when the factory is off, when the ticket has moved on, when somebody gave another command in ClickUp meanwhile, or when the ticket is not in the Delivery list. Who may press: `update members set may_command = true` for that person; nobody may until then.
