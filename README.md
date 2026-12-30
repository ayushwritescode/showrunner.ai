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
**You are a developer and work on your own tickets: take [Showrunner Local](#showrunner-local-for-individual-developers).** A plugin for Claude Code: you say what you want, and agents build and check it on your own computer. Nothing to host, nobody else to ask.

**You are a team with a shared list of tickets: take [Showrunner Cloud](#showrunner-cloud-for-teams).** You host it once; then tickets are built, reviewed and brought to staging without anybody's computer.

| | **Local** | **Cloud** |
|---|---|---|
| For | Individual developers | Teams |
| Use it to | Hand your own tickets to an agent, one after another, and see what it does | Work through a list of tickets, several projects and engineers at once |
| What it is | A plugin with a dashboard on your computer. It uses Claude Code; Codex and Antigravity: to be built | A dashboard and a server that you host yourself |
| Starts | When you say what you want in Claude Code | By itself, when a ticket is queued in ClickUp |
| Runs on | Your computer, or [your own Claude cloud](#run-a-ticket-in-the-cloud) | Claude's cloud, under each engineer's own account |
| Who sees it | Only you | The whole team, on the dashboard |
| Ends with | A checked branch, and a pull request when you press the button | The change tested on staging and an open production request |
| Learns from earlier tickets | No | Yes, inside each project |
| Needs | Node 22.18 or newer, and Claude Code. It installs what is missing | Claude with cloud sessions, ClickUp, GitHub, Supabase ([other providers in development](#integrations)) |
| Ready in | One plugin, one command | [A set-up in eight parts](docs/Set-up.md), by an administrator |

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
You say in Claude Code what you want; an agent builds it, others check it, and you decide about the pull request. All of it on your own computer.

### Start
In a session of Claude Code, once:
```
/plugin install showrunner --marketplace ayushwritescode/showrunner.ai
/reload-plugins
```
An older Claude Code does not know `--marketplace`. There it is `/plugin marketplace add ayushwritescode/showrunner.ai`, then `/plugin install showrunner@showrunner`.

And from then on, in the folder of your repository:
```
/showrunner
```
**The first time a window opens for the set-up,** and it shows only what is missing: a program, a sign-in, or which settings files the agent may have. One button does it at the service itself; Showrunner never sees a password. Nothing has to be connected and no key is needed. When it is done, close the window. It comes back only when something is missing again, or for another project that has settings files.

**From then on you stay in Claude Code** and say what you want:
```
/showrunner a customer can open the order of another customer; it should answer 404
```
It needs [Node](https://nodejs.org) 22.18 or newer, and if that is missing, Claude offers to install it. **Codex and Antigravity: to be built.**

Showrunner goes on running when you close the conversation. To end it, tell Claude to stop Showrunner.

**Update:** `claude plugin marketplace update showrunner`, then `claude plugin update showrunner@showrunner`. The next `/showrunner` starts the new version, unless an agent is at work. **Remove:** `claude plugin uninstall showrunner@showrunner`.

### Use
1. **Say what you want,** in your own words. Claude makes a ticket of it and tells you its number.
2. **Go on with something else.** The agent gets a copy of the code and a branch of its own, so the folder you work in stays as it is. Tickets run one after another.
3. **Claude comes back to you** when the ticket is ready or its agent has a question. You answer in the conversation, and the agent goes on where it was. If you closed the conversation meanwhile, ask `/showrunner` how the tickets stand.
4. **Say yes to the pull request.** Nothing is pushed before that. Merging stays with you.

**Do you want to watch?** Tell `/showrunner` to show the dashboard. It has who works on what, what each reviewer tried and saw, and what was sent back.

**A real project needs more than its code to run.**
- **Settings files,** such as `.env`, are left out by Git, so a copy lacks them. With a project's first ticket Showrunner asks once which ones may be copied. It shows only their names, and marks those that look like a live system. The agent can read what is in them, and what it reads goes to Claude: choose only files for development. A file that Git would not ignore in the copy is never copied.
- **A ticket starts from what is on the server,** not from commits that you have not pushed. If such commits or a settings file are missing in the copy, the ticket's page says so.
- **How to install, start and test it** is written down by the first ticket that gets to the end, and given to every later one. Both are under Set-up, where you can change them.

**What the agent does.** It writes the criteria, builds, runs your tests, starts your app and hands the change to fresh reviewers. What they return is repaired and judged again. The text of the pull request says what was seen, like this one, shortened from a real run on a small example app:

```
Ticket T-12: A customer cannot open another customer's order

Seen working
- A customer cannot open the order of somebody else
  Tried: GET /orders/1 as bob, then GET /orders/999 as bob, comparing status, headers and body
  Saw: both gave 404 with body {"error":"Not found"}. The headers were the same

Tests that passed: `npm test`. Accepted by: reviewer-tester, security. Rounds of corrections: 0.
```

**The reviewers.** `reviewer-tester` always; `security`, `dba` and `infra-aws` when the change touches their ground. A `planner` and a `builder` help with large tickets.

### What is a ticket, and what is not
- **Showrunner works only on tickets that were made in it.** You make one with `/showrunner` and your words. It never reads, takes over or changes tickets in ClickUp, Jira, Linear or GitHub. If the wish stands there, say it here in your own words.
- **Your chat with Claude is not the ticket.** Only what you say to `/showrunner` goes into it, with what the agent needs to know from the conversation.
- **Every ticket has its own number and branch.** Answer it, resume it or restart it: each of these is a further run of the same ticket, with its history.
- **Work that you began yourself,** in a chat or on a branch, cannot be taken over.

### Run a ticket in the cloud
Say that the ticket should run in the cloud. A window opens and starts a session in your own Claude account, which works on your repository on GitHub and is told to open a draft pull request. You follow it in Claude. The dashboard asks GitHub for the result when you press the button, and does not show the steps in between. This is new and has not been tried on a whole ticket.

### Good to know
- **It runs commands without asking,** in its copy of your code but with your rights on this computer, as your agent does when you allow it. Read a text that a stranger wrote before you put it into a ticket.
- **Nobody else can open the dashboard.** It listens only on this computer, needs the key in the address, and refuses requests from other websites.
- **It sends nothing anywhere by itself.** Tickets, history and copies lie in `.showrunner` in your home folder. Your agent works with your own account, and every reviewer counts against its limits.
- **The agent cannot push or merge** through the usual commands. That is a rail against mistakes, not a lock: protect your main branch on GitHub as well, where your plan allows it.
- **An agent that is cut off goes on by itself,** twice at most. After that the ticket waits for you.
- **Stopping Showrunner or the computer stops the agent.** The next start shows the ticket as on hold, and goes on when you say so.
- To remove it, delete `.showrunner` in your home folder, and `git worktree prune` in your repository.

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
| Tickets | ClickUp for Cloud. Local needs none: its tickets are written in it | In development |
| Code and production requests | GitHub. Local builds in any Git repository; its button for the pull request needs GitHub | In development |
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
- **There is no shared server.** Local runs on your computer and has no server of ours. Cloud talks only to the Supabase project that you set up yourself; no address is built in, and without one the page says "Not connected".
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
| Local says that the address is too old, or asks to be opened again | Type `/showrunner` in Claude Code; it opens the right address |
| `/showrunner` says that another program uses its address | An older Showrunner still runs in a window: close that. Or set `SHOWRUNNER_PORT` to another number |
| The agent refuses a push or a merge | While a ticket is open only its own branch may be pushed. Ask the agent for the status of the ticket, or to close it |
| The agent says that something is still missing | It names what. After a new commit, tests and reviews count from the beginning |
| A queued ticket does not start | Open **Integrations**: the top says what is missing. A free Supabase project pauses after a week without use |

Everything about daily work with Cloud is in the [Runbook](docs/Runbook.md).

## Development
You need Node 22.18 or newer, and Microsoft Edge for the page tests.

```
npm run demo           the dashboard with made-up tickets
npm run local          Showrunner Local from this folder
npm run pack:local     renews the packed app and page of Local
npm test               all tests, with a throw-away database, and the check for keys and names
npm run test:browser   the dashboard in Edge
npm run fixtures       the same page with the odd tickets that the tests use
npm run dev            the real dashboard, http://127.0.0.1:5180 ("Not connected" until it is set up)
npm run build          into apps/explorer/dist, plain files for any web host
npm run pack           renews the packed files for Supabase, the cloud session and the plugin
```

| Folder | What |
|---|---|
| `plugins/showrunner` | Local as it is shipped: the packed app and its page, skill, reviewers, guard |
| `plugins/showrunner-reviewers` | The reviewers alone, as a plugin of their own |
| `scripts/local` | The source of Local: server, runner, ticket tool |
| `apps/local` | What only the page of Local has; the rest comes from `apps/explorer` |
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
| Local, the app | New. A whole ticket with a real agent on Windows, on a small example app |
| Local, settings files, going on after a cut | New. Seen with real agents on Windows, on a small example app that does not start without its `.env`: two agents were ended by force, went on within seconds and got to "ready" |
| Local, installing programs and opening sign-ins | Built, not yet tried on a computer where they are missing |
| Local, a ticket in the cloud | Built, not yet tried on a whole ticket |
| Local as a plugin | Installed fresh, set up in a window of its own, a whole ticket made and brought back in the conversation, and still running after the session had ended, on Windows |
| Only the reviewers, in Claude Code | A real review on Windows, of a small example app with a planted gap. They found it |
| Codex and Antigravity | To be built |
| Local on a larger project | New. One small bug in Showrunner's own code was repaired with it and taken over; not seen yet on a project with several services |
| Local on Linux | New. One whole ticket seen in a cloud machine: with a settings file, and with its agent ended by force |
| Local on macOS | Not tried yet |

Showrunner is young and comes without any warranty. Names, commands and the database can still change.

## Questions
**Does it replace code review by people?** No. It hands a person a change that was already tried, with what was seen. The person still decides.

**Can I use only Local?** Yes. It needs no server, no ClickUp and no account besides your agent's.

**Does an existing chat become a ticket?** No, neither in Local nor in Cloud. A ticket begins with `/showrunner` and your words in Local, and with a queued task in ClickUp in Cloud.

**What does it cost?** The software is free. The agents use your own Claude account, and several reviewers for each ticket use more than one agent would.

**Must it be ClickUp, GitHub and Claude?** For Cloud yes, today. [Other providers](#integrations) are in development. Local needs Claude Code and takes a ticket in your own words.

**Can an agent release to production?** It is told not to, and the guard refuses it. That is no lock: a push with an engineer's own sign-in stays possible, unless GitHub protects the branch, which its free plan does not do for private repositories. More in [Security](docs/Security.md).

## Contributing
Ideas and repairs are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how; for anything larger than a repair, please open an issue first. A weakness goes the private way of [SECURITY.md](SECURITY.md).

## Licence
[Apache 2.0](LICENSE). An independent project, not made, supported or approved by Anthropic, OpenAI, ClickUp, GitHub, Supabase, Datadog or AWS. Their names and marks belong to them.
