<div align="center">

# Showrunner

**Tickets in, checked changes out.**

AI agents build a ticket, other agents who did not build it try the running app, and a person decides about production.

[![Licence: Apache 2.0](https://img.shields.io/badge/licence-Apache_2.0-blue)](LICENSE)
![Node 22.18 or newer](https://img.shields.io/badge/node-%E2%89%A5_22.18-339933)
![Works with Claude Code](https://img.shields.io/badge/works_with-Claude_Code-d97757)
![Works with Codex: first version](https://img.shields.io/badge/Codex-first_version-444)
![Status: young](https://img.shields.io/badge/status-young-orange)

[Try the demo](#try-the-demo) · [Plugin for one developer](#showrunner-local-a-plugin-for-one-developer) · [For a whole team](#showrunner-cloud-for-a-whole-team) · [How it works](#how-it-works) · [Questions](#questions)

![Demo with made-up tickets: the board, one ticket, its workflow and its evidence](docs/pictures/demo.gif)

</div>

## Why
An agent that writes code also likes to say that it works. Showrunner does not take its word for it:

- **Criteria first.** Each ticket begins with points that can be tried on the running app, and at least one that must be refused.
- **Whoever built it does not judge it.** Fresh reviewers start without the builder's story, try every point and write down what they did and saw.
- **Everything belongs to one commit.** Tests and verdicts for an older commit do not count.
- **A person keeps the last word.** The agents never release to production.

## Two ways to use it

| | **Local** | **Cloud** |
|---|---|---|
| For | One developer, on their own computer | A team with a list of tickets |
| What it is | A plugin for Claude Code and Codex | A dashboard and a server that you host yourself |
| Starts | When you ask for it | By itself, when a ticket is queued in ClickUp |
| Ends with | A checked branch and the text for the pull request | The change tested on staging and an open production request |
| Needs | Git, Node 20 and your agent | Claude with cloud sessions, ClickUp, GitHub, Supabase |
| Ready in | Two commands | [A set-up in eight parts](docs/Set-up.md), by an administrator |

They share the reviewers, the code rules and the guard, and do not get in each other's way.

## Try the demo
The dashboard with made-up tickets. No account, no keys, nothing leaves your computer.

```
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

## Showrunner local: a plugin for one developer

**Claude Code**, inside a session:
```
/plugin marketplace add ayushwritescode/showrunner.ai
/plugin install showrunner@showrunner
```

**Codex**, in a terminal:
```
codex plugin marketplace add ayushwritescode/showrunner.ai
codex plugin add showrunner@showrunner
```

Then go into your repository and say what you want:
```
/showrunner:ticket SHOP-12: a customer can open the order of another customer by its number
```
In Codex, type `$` and choose the skill `ticket`, or ask for it in your own words.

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

**Good to know**
- Nothing is sent anywhere by the plugin itself. Its notes lie in the git folder of your repository and in `evidence/`, which git ignores there.
- The guard is a rail against mistakes, not a lock. It reads commands, it can be got round, and a computer that takes longer than 30 seconds to answer lets the command through. Protect your main branch on GitHub as well, where your plan allows it.
- The session that leads the ticket writes down what the reviewers answered. The tool checks that every point has an answer for this commit, not who gave it.
- Every reviewer is an agent of its own and counts against your limits.
- **Tested:** a whole ticket and the guard in Claude Code on Windows. **Not tested yet:** a whole ticket in Codex, where so far only the installation was tried. Codex asks you to trust the guard before it runs.

To try a change of the plugin itself: `claude --plugin-dir ./plugins/showrunner`.

## Showrunner cloud: for a whole team
You put a ticket into a list in ClickUp. Showrunner gives it to an engineer with free capacity and starts one Claude cloud session, which builds, reviews and tests it, brings it to staging, tests it there and opens the production request. The dashboard shows what happens and why.

### Before you use it
- **You need** your own Claude account with cloud sessions, ClickUp, GitHub and Supabase. Every session counts against the limits or the bill of the engineer's Claude account.
- **Agents push and merge to your staging branch by themselves.** They never release to production: a person merges that request. Try it first with an app where a mistake on staging does no harm.
- **It starts sessions through an interface of Claude that is still experimental** and may change or end. Then Showrunner has to be changed too.
- It is young, comes without any warranty, and is made for one organisation for each installation. Read [Security](docs/Security.md) first.

### Set it up
| Step | What | Guide |
|---|---|---|
| 1 | A Supabase project with the database and two functions | [Set-up, part 1](docs/Set-up.md) |
| 2 | Your organisation and its first person | [Set-up, part 2](docs/Set-up.md) |
| 3 | The page, on any web host or your own AWS account | [Set-up, part 3](docs/Set-up.md) |
| 4 | A private repository with your house rules and how each app starts | [Set-up, part 4](docs/Set-up.md) |
| 5 | Lists, statuses and fields in ClickUp | [ClickUp](docs/ClickUp.md) |
| 6 | Connect everything on the page Integrations, then switch on | [Set-up, part 6](docs/Set-up.md) |
| 7 | One small ticket that is easy to undo, watched to the end | [Set-up, part 8](docs/Set-up.md) |

![Integrations: what is connected and what is missing](docs/pictures/integrations.png)

Daily work, and what to do when something stops: [Runbook](docs/Runbook.md).

### One installation for each organisation
This repository holds the product and nothing about whoever uses it. What belongs to an organisation lies in three places, none of them here:

| What | Where |
|---|---|
| Lists, repositories, environments, people | Its own database, changed on the page **Integrations**; can be saved as a file without keys |
| Keys | The encrypted vault of its database. They go in on that page and never come out to a person |
| Tools, test set-ups, house rules, roles and skills | Its own shared repository, folder `factory` |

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

| Folder | What |
|---|---|
| `plugins/showrunner` | The plugin: skill, reviewers, guard |
| `scripts/local` | The source of the plugin's tool |
| `apps/explorer` | The dashboard, and the page Integrations |
| `automation` | Who gets which ticket, commands, connections, and the dispatcher that runs on Supabase |
| `telemetry` | The database with its access rules, and the intake |
| `contracts` | The event format, redaction, and the picture made from events |
| `scripts/factory` | The helper of a cloud session: guard, reports, and the checks before staging and production |
| `templates/claude` | What an organisation copies into its shared repository: prompt, reviewers, hooks, scripts |
| `hosting` | The dashboard on your own AWS account, if you want that |

## Commands
```
npm run demo           the dashboard with made-up tickets
npm test               all tests, with a throw-away database, and the check for keys and names
npm run test:browser   the dashboard in Edge
npm run fixtures       the same page with the odd tickets that the tests use
npm run dev            the real dashboard, http://127.0.0.1:5180 ("Not connected" until it is set up)
npm run build          into apps/explorer/dist, plain files for any web host
npm run pack           renews the packed files for Supabase, the cloud session and the plugin
```

## Questions
**Does it replace code review by people?** No. It hands a person a change that was already tried, with what was seen. The person still decides.

**Can I use only the plugin?** Yes. It needs no server, no ClickUp and no account besides your agent's.

**What does it cost?** The software is free. The agents use your own Claude or Codex account, and several reviewers for each ticket use more than one agent would.

**Must it be ClickUp?** For the cloud version yes, today. The plugin takes a ticket as plain text from anywhere.

**Can an agent release to production?** It is told not to, and the guard refuses it. That is no lock: a push with an engineer's own sign-in stays possible, unless GitHub protects the branch, which its free plan does not do for private repositories. More in [Security](docs/Security.md).

## Contributing and security
Ideas and repairs are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Found a weakness? Please follow [SECURITY.md](SECURITY.md) and do not open an issue.

## Licence
[Apache 2.0](LICENSE). An independent project, not made, supported or approved by Anthropic, OpenAI, ClickUp, GitHub, Supabase, Datadog or AWS. Their names and marks belong to them.
