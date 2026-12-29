# Showrunner Reviewers

**Fresh eyes for a finished change.** An agent that writes code also likes to say that it works. These reviewers did not build the change, do not get the builder's story, and one of them tries every point on the running app before anybody says "accepted".

## The reviewers
| Reviewer | What it does | Takes part |
|---|---|---|
| **reviewer-tester** | Runs your app, tries every criterion and what must be refused, then tries to break it | Always |
| **security** | Who may call it, whose data it returns, what a stranger can send, what reaches a log | When sign-in, rights, customer data or outside input is touched |
| **dba** | Old data, migrations, indexes, queries that stay inside one customer | When tables or queries are touched |
| **infra-aws** | Rights, what becomes reachable, secrets, cost, the way back | When deployment or configuration is touched |

## Install
In Claude Code:
```
/plugin marketplace add ayushwritescode/showrunner.ai
/plugin install showrunner-reviewers@showrunner
```

Codex and Antigravity: to be built.

## Use
Go to the branch with your change and ask in your own words, for example "have this branch reviewed independently", or:
```
/showrunner-reviewers:review A customer can see only their own orders
```

You get a verdict (accepted, returned or blocked), what was tried and seen for each point, the findings with file and line, and what nobody could check. Nothing is repaired unless you ask for it.

## What it does on your computer
- It runs git, your repository's own tests and your app, on your computer and with test data. Your agent asks for permission as it always does.
- It writes its material into the folder `.showrunner-review` in your repository, which git ignores, and removes it at the end.
- It has no server, no hooks and no background program, needs no key, and sends nothing anywhere by itself. What your agent reads goes to your agent's provider, as always.
- The security, database and AWS reviewers can only read files. The reviewer-tester can run commands and is told to change nothing: that is an instruction, not a lock.

## Good to know
- Every reviewer is an agent of its own and counts against your limits.
- It is a second look, not a guarantee and not a replacement for a security audit. A person still decides about merging.
- The app has to start on your computer. If it does not, the verdict is "blocked", never "accepted".

Want the whole way from a ticket to a checked branch? That is the plugin `showrunner` in the [same repository](https://github.com/ayushwritescode/showrunner.ai).

## Licence and help
[Apache 2.0](LICENSE). Questions and faults: [issues](https://github.com/ayushwritescode/showrunner.ai/issues). A weakness: please follow the [security policy](https://github.com/ayushwritescode/showrunner.ai/blob/main/SECURITY.md).
