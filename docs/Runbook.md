# Runbook

**Stop everything.** Integrations, **Switch off** (no more sessions start, and none gets a yes for staging or production), set the tickets to Hold, and ask the owners to stop their sessions in Claude. Production stays with people the whole time. Before going on, compare `private.claims` with the sessions in Claude.

| What you see | What to do |
|---|---|
| Needs attention, "not known whether the session began" | Look for the run key in the engineer's sessions. There: let it work and tick nothing. Not there: tick Session stopped, then Retry |
| "The session stopped: …" | It says why, for example that no test fits a criterion. Settle that, tick Session stopped, then Retry |
| The production request is open but ClickUp does not show it | Neither the session nor GitHub reached the dispatcher. On GitHub: the repository, Settings, Webhooks, the one that ends in `/dispatch/github`, Recent Deliveries, Redeliver. Otherwise the engineer's place stays taken |
| "Cannot be delivered for …" in the alarm channel | Tried for about an hour. The message has the reason, for example a status that ClickUp does not have. Put it right; it is sent within the hour. What waits is in `private.outbox` |
| "Its work reached … without a production request of the factory" | Somebody, or a session, pushed or merged directly into production. Look at the branch and the session, undo it if needed, tick Session stopped, then Retry |
| A merged or declined production request changes nothing in ClickUp | Without a GitHub key on the page Integrations that is normal: set Released yourself, or after a decline write why in the ticket, raise Cycle and give Ready. With one: the same webhook, as above |
| "A person has to agree to a database change first", or a change to sign-in | The session stops there on purpose, and nobody goes on by itself. Better keep such tickets out of Delivery and work them by hand. If one got there: whoever has to agree does so, a person merges the open request into staging, tests it and opens the production request. Tick Session stopped and give Cancel, so that the place is free: branch and request stay |
| Nothing happens at all | A free Supabase project is paused after a week without use; open it. Then look at the logs of the function `dispatch` |
| No news for over 5 minutes | It means only that nothing arrived. Open the session. Never treat it as finished |
| On hold: Went quiet, and nobody said how it ended | A session that the factory did not start, silent for five hours. Read the ticket. Never treat it as finished |
| Incomplete history | Some reports were lost. The work itself is judged by GitHub, so go on, but do not use the picture as proof |
| The session is stuck (the same fault came back after a second approach, or six correction rounds did not settle it) | Read the open findings in the explorer, then decide: repair by hand, change the scope, or Cancel |
| Scope changed during the work | Set Approved scope, then Resume. Tests made for the old scope no longer count |
| The production request is a draft | Nothing failed, but staging could not show some points. The request names them first, with the reason. If the tests before staging are enough for you, press Ready for review and merge; otherwise close it with a comment, and the ticket comes back by itself |
| "A point failed on staging, or nobody judged this revision there" | The session stops and says which and why. Send the ticket back with Retry, or change what it asks for |
| "Staging changed during the test" | Somebody else deployed. Deploy this change again and repeat the test. The old result stays invalid |
| The production request has a conflict | Decline it with that comment: the next session takes in what is new and tests again |
| The explorer is down | Work and release go on. Reports wait in the session and arrive later, or are shown as missing |
| Limit reached | The ticket waits in the queue. That engineer is tried again after half an hour, and it does not count as an attempt |

**An urgent fix.** Tick Urgent: the ticket goes first, on the same way. What cannot wait for that goes through the hotfix pipeline of the repository, which a person starts.

**A production request is not good enough.** Comment what is wrong and close the request without merging. The ticket goes back to the queue as a new cycle; the next session reads your comments there and starts from the old branch. Closed without a comment, it asks for one. "Request changes" alone does nothing, because the request stays open. If nothing happens within some minutes, write the reason into Returned because, raise Cycle, set Corrections to 0 and give Ready.
The old change is still on staging. When the repair touches the same lines, GitHub reports a conflict with staging and does not merge: a maintainer then settles that conflict on staging.

**An alarm.** The bot writes one line under its message and nothing more. Datadog's staging alarms it can also write into the chat itself, with the same key: under Integrations, Replies in ClickUp, choose the channel for them. For that Datadog's webhook must send the monitor's message (`"message":"$TEXT_ONLY_MSG"` in its payload; connecting Datadog again sets it), and the channel's email address comes out of the monitors, or each alarm arrives twice. The same error at the same place is counted. New kinds are collected for five minutes; then one session looks at them together with the open tickets (`templates/claude/alarms.md`, in its own scheduled task without repositories once that has a key) and answers for each cause: a ticket already covers it, a new one is needed, or it is only watched. A new ticket goes to Triage, starts no work, and a person gives Ready. What is only watched comes back to the next look when it has come five times as often. At most 12 looks a day. A production alarm that nobody could look at for four hours becomes a ticket by itself. The kinds are in `private.alarms`.

**Investigate incidents first.** `update private.factory set investigate = true;`. Then each new production incident starts one session that only reads, at most `investigations_a_day` (5). Its cause and proposed criteria come as a comment on the ticket. A person still gives Ready. Without an answer the ticket is as before.

**Two sessions for one ticket.** Claude did this once in a test. The one that brings the branch into being has the ticket; the other ends by itself. The link in the field Session may then lead to the one that ended: look in the list of sessions for the other.

**A wrong lesson.** Lessons are in Supabase, `private.lessons`, one list for each project. Set `"off":true` on the entry; then it is not given and not written again. They fade after 90 days when nothing confirms them.

**Explain a rejection.** Open the ticket, choose the run, click the red arrow. It shows who returned the work to whom and why, and "Go to run" leads to the repair. "Fixed, not confirmed" means the builder says so and no reviewer has agreed yet.

**Retry or new session?** A run is one round of work. An attempt is one session on one machine. A new round has the same attempt number; Retry and Reassign give a new one.

**Change a key.** On the page Integrations: Replace the key. It counts at the next request. A key that may be known to others is first made invalid where it came from (ClickUp, Claude, GitHub).

**Somebody leaves.** Set the member to not active, set the engineer to not Available, delete their routine in Claude and its key on the page Integrations, take away their GitHub access, reassign the tickets.

**A secret in the history.** Revoke the secret first. Then remove the event as the database owner; the normal rules forbid changes to the history on purpose.
