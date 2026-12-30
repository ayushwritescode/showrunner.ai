# Contributing

Thank you for looking into it. Small, clear changes are the easiest to take in.

1. Open an issue first when the change is larger than a repair, so that nobody builds the wrong thing.
2. `npm install`, then make your change on a branch of its own. You need Node 22.18 or newer, and Microsoft Edge for the page tests.
3. Change the source, never a packed file. After a change in `automation`, `scripts/factory`, `scripts/local`, `telemetry/ingest` or `contracts`, run `npm run pack`.
4. A change of the database is a new file in `telemetry/supabase/migrations`. An earlier one is never edited.
5. Run `npm run typecheck`, `npm test` and, for the page, `npm run test:browser`. A repair comes with a test that failed before it. To run only some of the tests, `node scripts/test.ts <words>` runs only the test files whose names match, and an unknown word lists the names you can give.
6. Say in the pull request what changes for whoever uses it, and how you saw it working.

**Nothing about an organisation belongs in here:** no names, customers, account numbers, addresses or keys, not in a test either. `npm test` looks for them. Put words of your own organisation into `.private-words`, one in each line; that file stays out of git.

A weakness goes the way that [SECURITY.md](SECURITY.md) describes, not into an issue. What you contribute is under the [Apache 2.0](LICENSE) licence.
