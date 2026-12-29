# Set-up

This is for teams that host **Showrunner Cloud**. A developer who works alone needs none of it: take [Showrunner Local](../README.md#showrunner-local-for-individual-developers).

One installation serves one organisation. An administrator does parts 1 to 3 once; the rest happens on the page **Integrations**. Keys are typed by a person into that page, never into a chat, a ticket or a repository.

You need Claude, ClickUp, GitHub and Supabase; [other providers](../README.md#integrations) are in development. The free plans of GitHub and Supabase are enough to begin.

## 1. Database and services
In a new Supabase project, with public sign-up switched off:
```
npx supabase login
npx supabase link --workdir telemetry
npx supabase db push --workdir telemetry --remote --dry-run
npx supabase db push --workdir telemetry --remote
npm run pack
npx supabase functions deploy events dispatch --workdir telemetry --use-api
```
`select jobname from cron.job;` then shows `factory-clock` and `factory-clean-up`. The last two commands again after every change of the programs. Load changes of the database only this way, not through the SQL editor.

## 2. The organisation and its first person
Add the person in Supabase under Authentication, Users. Then in the SQL editor:
```sql
insert into orgs (id, name) values ('acme', 'Acme');
insert into members (org, user_id, name, level, may_command, may_connect) values ('acme', '<number of the user>', 'Ann', 'detail', true, true);
```
`may_connect` is the right to give keys and to switch on and off. Give it to few. Everybody else gets a row without it, and `member_projects` says which projects they see. Whoever has it sees the list of tickets of every project.

## 3. The page
Copy `apps/explorer/.env.example` to `.env.local`, fill in the address and the public key, and run `npm run build`. `apps/explorer/dist` works on any web host. For your own AWS account and domain there is `hosting/aws.yaml`; `hosting/deploy.ps1` shows the account and the changes and waits for a yes. Its rules (the content security policy) let the page talk to your Supabase project only. Another web host does not set them by itself: take them over from that file.

## 4. Your shared repository
One private repository of your organisation holds, in its folder `factory`:
- a copy of `templates/claude/factory`, the tools of the session, with `routine.md` and `alarms.md` beside them;
- `house-rules.md`, how your organisation works;
- `projects/<name of the app's repository>/` for each app: `profile.env`, `compose.yaml`, `seed.sh`, `tests/*.sh`, `stand-ins` for what the app calls outside, and `tests/staging.sh`. In `compose.yaml`, `${APP_DIR}` is the app's folder and `${FACTORY_DIR}` this one. `profile.env` names staging's address and the workflow that deploys it, and with `SQL_BUILDERS` the files that build SQL from strings on purpose.

Nothing goes into the repositories of the apps. Each needs a branch for staging and a workflow that deploys it; the session reads that workflow's runs to know what staging runs.

## 5. ClickUp
Make the lists, statuses and fields as in [ClickUp](ClickUp.md), and one task for each engineer in the list of engineers.

## 6. Integrations
Sign in and open **Integrations**. The top always says what is still missing. If you have a settings file, load it first.

**One click for ClickUp and GitHub.** Whoever runs Showrunner registers it once with each of them; the page shows where, and the exact address to enter. ClickUp needs an owner or administrator of the workspace. In GitHub it is an "OAuth app": nothing is installed in a repository. The client ID and the client secret go onto the page. From then on a person presses **Connect with ClickUp** or **Connect with GitHub**, agrees there and comes back. Without the registration, a key works as before.

1. **ClickUp:** the key of the account that writes for Showrunner, then the lists.
2. **GitHub:** a fine-grained key with Webhooks (read and write) and Contents (read). It is used once and not kept. Choose the repositories, their branches and your shared repository. If a settings file names them, this step is optional: the sessions push with their own access, and the key only lets GitHub tell Showrunner when a production request is merged or declined. Without it, a person sets the ticket to Released.
3. **Claude:**
   - the environments: which repositories a session gets;
   - for each engineer, in their own Claude account, a cloud environment whose setup script runs `node factory/factory.mjs install factory` in the shared repository, and one scheduled task with an API trigger only, no connectors, the repositories of the environment, and `templates/claude/routine.md` as its text. Its number and key go onto the page. How sessions report needs no key from you: every start brings its own.
4. **Other keys:** the sign-ins of a test customer on staging, one for each role, and whatever else the tests need.
5. **Alarms,** if you want them, from Datadog and AWS; other providers are in development. Datadog: give an API key and an application key once, tick the monitors, done; both keys are used in that moment and not kept. AWS: choose the region, press **Connect AWS** and then **Open AWS**, and create the stack that is shown there. For that, `apps/explorer/public/aws-alarms.yaml` lies in a bucket that the person may read, and `VITE_AWS_TEMPLATE` names it; without it the page hands out the file to upload. An SNS topic of your own can be subscribed under **Alarms by hand** instead; do only one of the two, or alarms arrive twice. Then say which service belongs to which project. If the alarms also arrive in a ClickUp channel, a bot account can answer under each of them: make an account of its own in ClickUp, add it to the channels where alarms arrive, give its API token under **Replies in ClickUp**, and tick these channels. The channels can be changed later without the token. Under **Services** a service gets a project, a person who is given the tickets of its alarms, or both. Each line also lists what is subscribed: monitors, topics and channels, as far as Showrunner has set them up or heard from them.
6. **Switch on.** From then on every ticket in the list of tickets with the status Queued, a project and criteria starts by itself. Take out first what should not start.

New alarms are looked at by one session. Give it a scheduled task of its own, because the text of an alarm can come from a stranger: an API trigger only, no connectors, **no repository** (if Claude asks for one, an empty one), and `templates/claude/alarms.md` as its text. Its cloud environment is a new one without a setup script and without variables, whose network access is limited to the address of your Supabase project. Its number and key go onto the page under Claude, as **New alarms**. Until then an engineer's task does it.

Investigations of new incidents need their own scheduled task with `templates/claude/investigate.md`, and `update private.factory set investigate = true;`. They are off otherwise. The page then also offers the keys they report with, for the variables of the Claude environment.

## 7. Roles, skills and rules on the dashboard
`node scripts/library.ts <organisation> <folder with agents/ and skills/> templates/claude/routine.md <address for changes> > library.sql`, then load that file; again after every change. A role is shown by the name of its file. Whoever may judge but not push is decided in `contracts/roles.ts`: change that rule with the names.

## 8. Try before you rely on it
- [ ] Sign in as a second engineer and as somebody without access: they see their own projects, and nothing.
- [ ] The first ticket is an ordinary, small bug that is easy to undo. Watch it to the production request.
- [ ] Docker starts the app within the 4 processors and 16 GB of a cloud session.
- [ ] **These must fail from a session, also when it is asked to do them:** push to staging directly; merge into production.
- [ ] Then two and more at the same time. `at_once` is how many tickets of one project may run together: leave it at 1, because they share one staging, and never above 2. A ticket that needs a person gives its place to the next one, and goes on when its project is free again.
- [ ] Paid overage in Claude is off during the trial.
