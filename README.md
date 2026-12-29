<div align="center">

# Showrunner

**Tickets in, checked changes out.**

AI agents build a ticket, other agents who did not build it try the running app, and a person decides about production.

[![Licence: Apache 2.0](https://img.shields.io/badge/licence-Apache_2.0-blue)](LICENSE)
![Node 22.18 or newer](https://img.shields.io/badge/node-%E2%89%A5_22.18-339933)
![Works with Claude Code](https://img.shields.io/badge/works_with-Claude_Code-d97757)
![Codex and Antigravity: to be built](https://img.shields.io/badge/Codex_and_Antigravity-to_be_built-444)
![Status: young](https://img.shields.io/badge/status-young-orange)

[Demo](#try-the-demo) · [Local, for developers](#showrunner-local-for-individual-developers) · [Cloud, for teams](#showrunner-cloud-for-teams) · [How it works](#how-it-works) · [Security](#security) · [Questions](#questions)

![Demo with made-up tickets: the board, one ticket, its workflow and its evidence](docs/pictures/demo.gif)

</div>

## Contents
- [Why](#why)
- [Local or Cloud?](#local-or-cloud)
- [Try the demo](#try-the-demo)
- [Showrunner Local: for individual developers](#showrunner-local-for-individual-developers)
- [Showrunner Cloud: for teams](#showrunner-cloud-for-teams)
- [Integrations](#integrations)
- [How it works](#how-it-works)
- [How it learns](#how-it-learns)
- [Security](#security)
- [When something does not work](#when-something-does-not-work)
- [Development](#development)
- [What is tested, and what is not](#what-is-tested-and-what-is-not)
- [Questions](#questions)
- [Contributing](#contributing)
- [Licence](#licence)

## Why
An agent that writes code also likes to say that it works. Showrunner does not take its word for it:

- **Criteria first.** Each ticket begins with points that can be tried on the running app, and at least one that must be refused.
- **Whoever built it does not judge it.** Fresh reviewers start without the builder's story, try every point and write down what they did and saw.
- **Everything belongs to one commit.** Tests and verdicts for an older commit do not count.
- **A person keeps the last word.** The agents are told never to release to production, and a guard refuses it.
- **It gets better.** What one ticket taught is told to the next ones in the same project ([Cloud only](#how-it-learns)).

## Local or Cloud?
**You are a developer and work on your own tickets: take [Showrunner Local](#showrunner-local-for-individual-developers).** A plugin in your own agent, on your own computer. Nothing to host, nobody else to ask.

**You are a team with a shared list of tickets: take [Showrunner Cloud](#showrunner-cloud-for-teams).** You host it once; then tickets are built, reviewed and brought to staging without anybody's computer.

| | **Local** | **Cloud** |
|---|---|---|
| For | Individual developers | Teams |
| Use it to | Build one ticket, or have a finished change reviewed | Work through a list of tickets, several projects and engineers at once |
| What it is | A plugin for Claude Code. Codex and Antigravity: to be built | A dashboard and a server that you host yourself |
| Starts | When you ask for it | By itself, when a ticket is queued in ClickUp |
| Runs on | Your computer | Claude's cloud, under each engineer's own account |
| Who sees it | Only you | The whole team, on the dashboard |
| Ends with | A checked branch and the text for the pull request | The change tested on staging and an open production request |
| Learns from earlier tickets | No | Yes, inside each project |
| Needs | Git, Node 20 and your agent | Claude with cloud sessions, ClickUp, GitHub, Supabase ([other providers in development](#integrations)) |
| Ready in | Two commands | [A set-up in eight parts](docs/Set-up.md), by an administrator |

Both use the same kind of reviewers and the same code rules, and a person releases in both. They share no data: a developer in a team with Cloud can still use Local for their own work.

## Try the demo
The dashboard with made-up tickets. It needs Git and Node 22.18 or newer. No account and no keys, and nothing you do in it leaves your computer.

```sh
git clone https://github.com/ayushwritescode/showrunner.ai.git
cd showrunner.ai
npm install
npm run demo
```

Your browser opens http://127.0.0.1:5191/?mode=demo. Things to look at:

1. **Workflows**, the ticket "A customer can open the order of another customer": the tester accepts it, the security reviewer finds the same gap in the invoice and returns it, the builder repairs it, both accept.
2. **Open full page**, then **Decisions and evidence**: what each reviewer tried and what they saw.
3. **Board**: one ticket waits for a person, because its text and the website say different things.
4. **Integrations**: how a team connects ClickUp, GitHub, Claude and its alarms.

![One ticket: returned by security, repaired, accepted](docs/pictures/workflows.png)

## Showrunner Local: for individual developers
One ticket at a time, on your own computer, started by you.

It needs Git, Node 20 or newer, and Claude Code. **Codex and Antigravity: to be built.**

### Install
Inside a session of Claude Code:
```
/plugin marketplace add ayushwritescode/showrunner.ai
/plugin install showrunner@showrunner
```

### Use
Go into your repository and say what you want:
```
/showrunner:ticket SHOP-12: a customer can open the order of another customer by its number
```
Your own words do as well.

**What happens.** The agent writes the criteria, makes a branch, builds, runs your tests, starts your app and hands the change to fresh reviewers. What they return is repaired and judged again. At the end you get a text like this one, shortened from a real run on a small example app:

```
Ticket SHOP-12: A customer cannot open another customer's order

Seen working
- A customer cannot open the order of somebody else
  Tried: GET /orders/1 as bob, then GET /orders/999 as bob, comparing status, headers and body
  Saw: both gave 404 with body {"error":"Not found"}. The headers were the same

Tests that passed: `npm test`. Accepted by: reviewer-tester, security. Rounds of corrections: 0.
```

**The reviewers.** `reviewer-tester` always; `security`, `dba` and `infra-aws` when the change touches their ground. A `planner` and a `builder` help with large tickets.

**The guard.** While a ticket is open, the agent can push only the ticket's own branch and cannot merge. Without an open ticket the plugin stays out of your way.

### Good to know
- Nothing is sent anywhere by the plugin itself. Its notes lie in the git folder of your repository and in `evidence/`, which git ignores there.
- The guard is a rail against mistakes, not a lock. It reads commands, it can be got round, and a computer that takes longer than 30 seconds to answer lets the command through. Protect your main branch on GitHub as well, where your plan allows it.
- The session that leads the ticket writes down what the reviewers answered. The tool checks that every point has an answer for this commit, not who gave it.
- Every reviewer is an agent of its own and counts against your limits.

### Update or remove
| | In a terminal |
|---|---|
| Update | `claude plugin marketplace update showrunner`, then `claude plugin update showrunner@showrunner`, then restart Claude Code |
| Remove | `claude plugin uninstall showrunner@showrunner` |

### Only the reviewers
You build in your own way and only want fresh eyes at the end? The plugin [Showrunner Reviewers](plugins/showrunner-reviewers/README.md) has the four reviewers without the rest: one tries every point on the running app, the others look at security, the database and AWS.

It is in Claude's plugin directory as **Showrunner Reviewers**. In a terminal:
```sh
claude plugin install showrunner-reviewers@anthropic-plugin-directory
```

Or from this repository, inside a session of Claude Code:
```
/plugin marketplace add ayushwritescode/showrunner.ai
/plugin install showrunner-reviewers@showrunner
```

Then ask for an independent review of your branch, or type `/showrunner-reviewers:review`. Codex and Antigravity: to be built.

## Showrunner Cloud: for teams
You put a ticket into a list in ClickUp. Showrunner gives it to an engineer with free capacity and starts one Claude cloud session, which builds, reviews and tests it, brings it to staging, tests it there and opens the production request. The dashboard shows what happens and why.

### Before you use it
- **You need** your own Claude account with cloud sessions, ClickUp, GitHub and Supabase. [Other providers](#integrations) are in development. Every session counts against the limits or the bill of the engineer's Claude account.
- **Agents push and merge to your staging branch by themselves.** They never release to production: a person merges that request. Try it first with an app where a mistake on staging does no harm.
- **It starts sessions through an interface of Claude that is still experimental** and may change or end. Then Showrunner has to be changed too.
- It is young, comes without any warranty, and is made for one organisation for each installation. Read [Security](docs/Security.md) first.

### Set it up
| Step | What | Guide |
|---|---|---|
| 1 | A Supabase project with the database and two functions | [Database and services](docs/Set-up.md#1-database-and-services) |
| 2 | Your organisation and its first person | [The organisation](docs/Set-up.md#2-the-organisation-and-its-first-person) |
| 3 | The page, on any web host or your own AWS account | [The page](docs/Set-up.md#3-the-page) |
| 4 | A private repository with your house rules and how each app starts | [Your shared repository](docs/Set-up.md#4-your-shared-repository) |
| 5 | Lists, statuses and fields in ClickUp | [ClickUp](docs/ClickUp.md) |
| 6 | Connect everything on the page Integrations, then switch on | [Integrations](docs/Set-up.md#6-integrations) |
| 7 | Show your roles, skills and rules on the dashboard | [Roles, skills and rules](docs/Set-up.md#7-roles-skills-and-rules-on-the-dashboard) |
| 8 | One small ticket that is easy to undo, watched to the end | [Try before you rely on it](docs/Set-up.md#8-try-before-you-rely-on-it) |

![Integrations: what is connected and what is missing](docs/pictures/integrations.png)

Daily work, and what to do when something stops: [Runbook](docs/Runbook.md).

### Settings of the page
Copy `apps/explorer/.env.example` to `apps/explorer/.env.local`. These values are public by design; the access rules of the database protect the data. Every real key goes into the page **Integrations** and never into a file.

| Name | What | Needed |
|---|---|---|
| `VITE_SUPABASE_URL` | The address of your Supabase project | Yes |
| `VITE_SUPABASE_KEY` | Its publishable key, never the secret one | Yes |
| `VITE_SIGN_IN` | How people sign in: `email`, `azure`, `google` or `github` | Yes |
| `VITE_AWS_TEMPLATE` | Where the file for AWS alarms lies in your own S3 | Only for AWS alarms in one click |

### One installation for each organisation
This repository holds the product and nothing about whoever uses it. What belongs to an organisation lies in three places, none of them here:

| What | Where |
|---|---|
| Lists, repositories, environments, people | Its own database, changed on the page **Integrations**; can be saved as a file without keys |
| Keys | The encrypted vault of its database. They go in on that page and never come out to a person |
| Tools, test set-ups, house rules, roles and skills | Its own shared repository, folder `factory` |

## Integrations
| For | Works today | Other providers |
|---|---|---|
| Tickets | ClickUp. Local takes a ticket as plain text from anywhere | In development |
| Code and production requests | GitHub. Local works in any Git repository | In development |
| Agents in Cloud | Claude cloud sessions | In development |
| Agents in Local | Claude Code | Codex and Antigravity: to be built |
| Alarms | Datadog and AWS CloudWatch | In development |
| Replies under alarms | ClickUp chat | In development |
| Database and server | Supabase, in your own project | In development |
| The page | Any web host, or your own AWS account | Not needed |

"In development" means that it cannot be used yet, and there is no date for it. Which one do you need? Say so in an [issue](https://github.com/ayushwritescode/showrunner.ai/issues).

## How it works

```mermaid
flowchart LR
  T[Ticket] --> C[Criteria] --> B[Builder]
  B --> R[Reviewer-tester<br/>tries the running app]
  B --> S[Security, DBA or infra<br/>when it concerns them]
  R -- returned --> B
  S -- returned --> B
  R -- accepted --> L[Local: text for<br/>the pull request]
  S -- accepted --> L
  R -- accepted --> G[Cloud: staging,<br/>tested again]
  S -- accepted --> G
  G --> P[Production request]
  L --> H((A person<br/>decides))
  P --> H
```

In Cloud these parts work together:

```mermaid
flowchart LR
  CU[ClickUp<br/>tickets] <--> D[Dispatcher<br/>Supabase function]
  D -- starts --> CS[Claude cloud session<br/>one for each ticket]
  CS -- branch, staging,<br/>production request --> GH[GitHub]
  GH -- merged or declined --> D
  CS -- reports --> E[Intake<br/>Supabase function]
  E --> DB[(Database)]
  D <--> DB
  DB --> UI[Dashboard]
```

- **Whether work is finished is decided by facts, not by a report.** Tests, verdicts and staging must all belong to the same commit.
- **Nothing asks around in circles.** ClickUp, GitHub and the alarms send their news; fixed code takes it in, and an agent runs only when there is work.
- **A lost report is shown as missing,** never as finished.

## How it learns
In Cloud every ticket can teach the next one:

1. **At the end every reviewer and the builder say what the ticket taught,** or that it taught nothing. The production request is not opened before they have answered.
2. **A lesson has to rest on something that was found** in that very ticket. One that sounds like leave to look less closely is refused.
3. **The next sessions of the same project get the lessons at their start:** the proven ones, and some new ones that take turns, so that each gets its chance.
4. **What helps is confirmed and stays. What nobody confirms fades** after 90 days.

Lessons never leave their project, are experience and never a rule, and can be switched off one by one ([Runbook](docs/Runbook.md)). Local does not learn from earlier tickets.

## Security
- **There is no shared server.** Local connects to nothing. Cloud talks only to the Supabase project that you set up yourself; no address is built in, and without one the page says "Not connected".
- **Keys** go into the encrypted vault of your own database, on the page Integrations. No function that a person may call gives one back.
- **Each session has a key of its own,** for one ticket and one attempt. A session that may use another key can also read it, so give it only keys of a test system.
- **People release to production.** The guard in the session is a rail, not a lock: protect your branches on GitHub too.
- **What it does not protect against** is written down as well.

Read [Security](docs/Security.md) before you set it up. Found a weakness? Follow [SECURITY.md](SECURITY.md) and do not open a public issue.

## When something does not work
| What you see | What to do |
|---|---|
| The demo does not start, or a syntax error in a `.ts` file | Look at `node --version`: it has to be 22.18 or newer |
| "Port 5191 is already in use" | An earlier demo still runs. Stop it, then start again |
| The page says "Not connected" | `apps/explorer/.env.local` is missing or empty. For a look without a set-up use `npm run demo` |
| The page tests find no browser | They use Microsoft Edge. Set `FACTORY_BROWSER=chrome` to use Chrome |
| The plugin refuses a push or a merge | While a ticket is open only its own branch may be pushed. Ask the agent for the status of the ticket, or to close it |
| The plugin says that something is still missing | It names what. After a new commit, tests and reviews count from the beginning |
| A queued ticket does not start | Open **Integrations**: the top says what is missing. A free Supabase project pauses after a week without use |

Everything about daily work with Cloud is in the [Runbook](docs/Runbook.md).

## Development
You need Node 22.18 or newer, and Microsoft Edge for the page tests.

```
npm run demo           the dashboard with made-up tickets
npm test               all tests, with a throw-away database, and the check for keys and names
npm run test:browser   the dashboard in Edge
npm run fixtures       the same page with the odd tickets that the tests use
npm run dev            the real dashboard, http://127.0.0.1:5180 ("Not connected" until it is set up)
npm run build          into apps/explorer/dist, plain files for any web host
npm run pack           renews the packed files for Supabase, the cloud session and the plugin
```

| Folder | What |
|---|---|
| `plugins/showrunner` | The plugin: skill, reviewers, guard |
| `plugins/showrunner-reviewers` | The reviewers alone, as a plugin of their own |
| `scripts/local` | The source of the plugin's tool |
| `apps/explorer` | The dashboard, and the page Integrations |
| `automation` | Who gets which ticket, commands, connections, and the dispatcher that runs on Supabase |
| `telemetry` | The database with its access rules, and the intake |
| `contracts` | The event format, redaction, and the picture made from events |
| `scripts/factory` | The helper of a cloud session: guard, reports, and the checks before staging and production |
| `templates/claude` | What an organisation copies into its shared repository: prompt, reviewers, hooks, scripts |
| `hosting` | The dashboard on your own AWS account, if you want that |

## What is tested, and what is not
| | State |
|---|---|
| Cloud | In use on real tickets, at one organisation |
| Learning by every role | New. Tested by programs, not yet seen on a real ticket |
| Local in Claude Code | A whole ticket and the guard, on Windows |
| Only the reviewers, in Claude Code | A real review on Windows, of a small example app with a planted gap. They found it |
| Codex and Antigravity | To be built |
| Local on macOS and Linux | Not tried yet |

Showrunner is young and comes without any warranty. Names, commands and the database can still change.

## Questions
**Does it replace code review by people?** No. It hands a person a change that was already tried, with what was seen. The person still decides.

**Can I use only Local?** Yes. It needs no server, no ClickUp and no account besides your agent's.

**What does it cost?** The software is free. The agents use your own Claude account, and several reviewers for each ticket use more than one agent would.

**Must it be ClickUp, GitHub and Claude?** For Cloud yes, today. [Other providers](#integrations) are in development. The plugin takes a ticket as plain text from anywhere.

**Can an agent release to production?** It is told not to, and the guard refuses it. That is no lock: a push with an engineer's own sign-in stays possible, unless GitHub protects the branch, which its free plan does not do for private repositories. More in [Security](docs/Security.md).

## Contributing
Ideas and repairs are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how; for anything larger than a repair, please open an issue first. A weakness goes the private way of [SECURITY.md](SECURITY.md).

## Licence
[Apache 2.0](LICENSE). An independent project, not made, supported or approved by Anthropic, OpenAI, ClickUp, GitHub, Supabase, Datadog or AWS. Their names and marks belong to them.
