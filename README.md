# Showrunner

Tickets in, checked production requests out. An open-source software factory on top of [Claude Code](https://claude.com/claude-code), which you host yourself.

You put a ticket into a list in ClickUp. Showrunner gives it to an engineer with free capacity and starts one Claude cloud session, which builds, reviews and tests it, brings it to staging, tests it there and opens the production request. A person decides about production. The dashboard shows what happens and why.

![The workflows](docs/pictures/workflows.png)

## Before you use it
- **You need** your own Claude account with cloud sessions, ClickUp, GitHub and Supabase. Every session counts against the limits or the bill of the engineer's Claude account.
- **Agents push and merge to your staging branch by themselves.** They never release to production: a person merges that request. Try it first with an app where a mistake on staging does no harm.
- **It starts sessions through an interface of Claude that is still experimental** and may change or end. Then Showrunner has to be changed too.
- It is young, comes without any warranty, and is made for one organisation for each installation. Read [Security](docs/Security.md) first.
- It is an independent project, not made, supported or approved by Anthropic, ClickUp, GitHub, Supabase, Datadog or AWS. Their names and marks belong to them.

## One installation for each organisation
This repository holds the product and nothing about whoever uses it. An organisation has its own installation: its own database, its own page, its own keys. What belongs to it lies in three places, none of them here:

| What | Where |
|---|---|
| Lists, repositories, environments, people | Its own database, changed on the page **Integrations**; can be saved as a file without keys |
| Keys | The encrypted vault of its database. They go in on that page and never come out to a person |
| Tools, test set-ups, house rules, roles and skills | Its own shared repository, folder `factory` |

![Integrations](docs/pictures/integrations.png)

## Folders
| Folder | What |
|---|---|
| `apps/explorer` | The dashboard, and the page Integrations |
| `contracts` | The event format, redaction, and the picture made from events |
| `telemetry` | The database with its access rules, and the intake |
| `automation` | Who gets which ticket, commands, connections, and the dispatcher that runs on Supabase |
| `scripts/factory` | The session's helper: guard, reports, and the checks before staging and production |
| `templates/claude` | What an organisation copies into its shared repository: prompt, reviewers, hooks, scripts |
| `hosting` | The dashboard on your own AWS account, if you want that |

## Commands
```
npm install
npm test               all tests, with a throw-away database, and the check for keys and names
npm run test:browser   the dashboard in Edge
npm run fixtures       the dashboard with made-up tickets, http://127.0.0.1:5191
npm run dev            the real dashboard, http://127.0.0.1:5180 ("Not connected" until it is set up)
npm run build          into apps/explorer/dist, plain files for any web host
npm run pack           renews the packed files for Supabase and the session
```
Guides: [Set-up](docs/Set-up.md), [ClickUp](docs/ClickUp.md), [Runbook](docs/Runbook.md), [Security](docs/Security.md).

## Licence
[Apache 2.0](LICENSE). Found a weakness? See [SECURITY.md](SECURITY.md).
