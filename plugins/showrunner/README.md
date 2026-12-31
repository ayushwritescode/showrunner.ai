# Showrunner

**Say in Claude Code what you want. An agent builds it on a branch of its own, others who did not build it try the running app, and you decide about the pull request.**

You stay in your conversation and can go on with something else. Claude tells you when the change is ready or when the agent has a question.

## Start
In the folder of your Git repository:
```
/showrunner a customer can open the order of another customer; it should answer 404
```
The first time a window opens for the set-up. It shows only what is missing: a sign-in, or which settings files the agent may have. After that everything happens in the conversation.

You need Git, Claude Code and [Node](https://nodejs.org) 22.18 or newer. For opening the pull request also GitHub's program [gh](https://cli.github.com). If something is missing, Claude offers to install it and shows you the command first.

## Examples
**A bug**
```
/showrunner the total of an order is wrong when it has a discount and two items
```
You get a ticket number at once. Later Claude reports what was changed, what the reviewers tried and what they saw, and asks whether to open the pull request.

**A new feature**
```
/showrunner orders can be searched by date; from and to are both optional; add tests
```
A large or unclear wish is planned first. If only you can decide something, the ticket waits and Claude asks you.

**How things stand**
```
/showrunner how are my tickets doing? show me the dashboard
```
The dashboard has who works on what, what each reviewer tried and saw, and what was sent back.

## Who works on a ticket
| | What it does | Takes part |
|---|---|---|
| **builder**, **planner** | Build, and plan what is large | When the ticket is hard |
| **reviewer-tester** | Runs your app, tries every criterion and what must be refused | Always |
| **security** | Who may call it, whose data it returns, what a stranger can send | When sign-in, rights, customer data or outside input is touched |
| **dba** | Old data, migrations, indexes, queries | When tables or queries are touched |
| **infra-aws** | Rights, what becomes reachable, secrets, cost | When deployment or configuration is touched |

## What it does on your computer
Read this before you install it. It does more than an ordinary plugin.

- **A program of its own goes on running.** `/showrunner` starts a small server with Node. It listens only on this computer (127.0.0.1, port 5190), needs a key, and refuses other websites. It goes on when you close the conversation, and ends when you tell Claude to stop Showrunner or restart the computer.
- **It starts Claude Code for each ticket,** without a window and with your own sign-in, so it counts against your limits. This agent works in a copy of your repository (a Git worktree) and **runs commands, writes files and starts your app without asking you each time,** with your rights on this computer. It is told to stay in the copy; that is an instruction, not a lock. Read a text that a stranger wrote before you make a ticket of it.
- **It pushes nothing by itself.** A push and the pull request come only after your yes, or a click on the dashboard. It never merges.
- **Settings files,** such as `.env`, get into the copy only if you choose them in the window. What the agent reads goes to Claude, so choose only files for development.
- **A hook looks at each command** while a ticket is open and refuses pushes to other branches and merges. Without an open ticket it lets everything pass. It changes none of your settings.
- **It opens windows:** the set-up or the dashboard in your browser, and a terminal when you sign in to Claude or GitHub. You sign in at the service itself; Showrunner sees no password.
- **It installs nothing itself.**

## What leaves your computer
Showrunner has no server on the internet, collects nothing and sends nothing to its makers. What does leave:
- What the agents read goes to Claude, as in every conversation.
- After your yes, the branch and the text of the pull request go to GitHub, with your own Git and `gh`.
- **Only if you ask for a ticket in the cloud:** its text goes to a Claude session in your own account. That session fetches the working rules of this plugin from its public repository, in one fixed state.

Tickets, their history and the copies lie in the folder `.showrunner` in your home folder until you delete it. That is the whole privacy policy: nothing is collected, so nothing is kept or passed on.

## Good to know
- Tickets run one after another. Each agent is told which other tickets of the project are open and which files they change. If two change the same file, Claude says so before you open the pull request.
- It works only on tickets that you make with `/showrunner`, never on those of ClickUp, Jira, Linear or GitHub.
- It is a careful second look, not a guarantee. A person decides about merging.
- Tried with whole tickets on Windows. Mac and Linux: not yet with a whole ticket from the conversation.
- To remove it: tell Claude to stop Showrunner, uninstall the plugin, delete `.showrunner` in your home folder, and run `git worktree prune` in your repository.

The readable source of the packed files is in the [repository](https://github.com/ayushwritescode/showrunner.ai): `scripts/local` for the server, `apps/local` and `apps/explorer` for the page. Questions and problems: [issues](https://github.com/ayushwritescode/showrunner.ai/issues). Apache-2.0.
