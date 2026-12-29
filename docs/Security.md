# Security

**Who can do what**
| Who | Can |
|---|---|
| A visitor | See the sign-in page. Nothing in the database answers without a sign-in |
| A member | See the tickets of their projects; level `detail` also messages and findings. The names of the projects and engineers, and new tickets that nobody has put to a project yet, are seen by the whole team |
| A member with `may_command` | Hold, resume, restart and cancel tickets |
| A member with `may_connect` | Use the page Integrations: give, replace and remove keys, choose lists and repositories, switch on and off. They see the list of tickets of every project; messages and findings only of their own |
| A session | Report about its own project, ask whether its run still stands, and get the keys meant for that project while the run is alive, with the key of that very run only |

**Keys**
- Every run reports with a key of its own. It is made at the start, travels only in the assignment to that session, is good for that ticket and that attempt, and opens nothing a day after the run has ended, three days after the start at the latest. The service keeps its fingerprint only. A session can read its own key, as it can read its whole assignment; it can speak for no other run with it.
- Investigations belong to no ticket and use a key of their project in the Claude environment. Everybody who uses that environment can read it.
- A key goes from the form straight to the service, over HTTPS, in the body of the request. The form is emptied at once. It is in no address, no log, no event and no storage of the browser.
- The service tries it with the provider where that is possible and then puts it into the vault of the database, which encrypts it. A key that does not work changes nothing.
- No function that a person may call returns a key. The page shows that there is one, who gave it and when. Only the service itself reads keys, for each request anew.
- The keys for GitHub and Datadog are used once, in the moment they are given, to make the webhooks (and, in Datadog, to add one line to the monitors you tick). They are not kept.
- One click: the way back from ClickUp or GitHub is taken out of the address before anything reads it. It works once, for ten minutes, and only for the person who began it; GitHub's code is also tied to a word that only the service knows. The access goes from the service to the vault and never to the page.
- ClickUp's access works like that person's own key, with all their rights, until somebody takes it away in ClickUp. GitHub has no smaller right for this than full access to the person's repositories, so the access is kept for a quarter of an hour at most and given back as soon as the repositories are chosen. If GitHub does not answer, this is tried again every minute for a day.
- The address for AWS's alarms holds its key, and is written in the stack in AWS and in the link that opens it. Whoever reads it there can report false alarms, which are looked at and at most become tickets that wait for a person, and nothing else.
- One session looks at new kinds of alarms. It gets their text and the titles of the open tickets, and a key that brings one answer within an hour and opens nothing else. A ticket that it names must be one it was shown. The text of an alarm can come from a stranger, so this session should have a scheduled task of its own without any repository ([Set-up](Set-up.md), part 6). While that has no key, an engineer's task does it, which can push to its repositories.
- When a production request is declined, only the words of owners, members and collaborators go to the next session. In a private repository that is everybody who can write there.
- More than 500 alarms that nobody has taken in yet, or 1000 kinds that wait for a look, are refused, so that their sender tries again later.
- The bot that answers alarms has a key of its own. The service reads the chosen channels with it and writes replies there, and the staging alarms if a channel is chosen for them, and never uses the main key of ClickUp for this.
- Keys that Showrunner makes itself are shown once. The database has only their fingerprint. A new one for the sessions leaves the one before valid for a day.
- An "other key" reaches a session only if "Sessions may use it" was ticked. **A session that may use a key can also read it,** so allow only keys with few rights, for a test system.
- Every change is written into a log that nobody can alter, with the person and the time.

**What stays with people:** production is released by merging the request; who is a member and with which rights is decided in the database by its administrator.

**What this does not protect against**
- Whoever administers the Supabase project can read the vault. Keep that to one or two people, each with a second factor on their Supabase account.
- Whoever may change the files of the hosted page could make it read what a person types into it. Give that right to nobody who may not see the keys.
- The staging sign-ins, one for each role, are read by the sessions that test with them. So they are users of a test organisation, with passwords that are used nowhere else.
- GitHub's free plan cannot protect a branch of a private repository. A guard in the session refuses to push to staging directly or to production, and such a push is noticed and reported, but a push with an engineer's sign-in is not technically impossible.

**Before a commit** `npm test` looks for keys, addresses and account numbers. Words of your organisation go into `.private-words`, one on each line; that file is never part of the repository.

**Something wrong?** Switch off on the page Integrations, make the key invalid where it came from, then read [Runbook](Runbook.md).
