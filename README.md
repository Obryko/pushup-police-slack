# Push-up Police 🚨💪

A small Slack app (Deno + the official Slack Deno SDK, Slack-hosted, Slack
Datastores). Fine teammates for being late, let them repay in push-ups, and
check the leaderboard. No external backend or database.

## Prerequisites

- A Slack workspace on a paid plan (Slack-hosted apps need it) where you can
  install apps
- [Slack CLI](https://api.slack.com/automation/cli/install)
- Deno 2.x (`deno --version`)

## Run locally

```sh
slack login          # authorize the CLI against your workspace
slack run            # starts a dev copy of the app, creates the dev datastores
slack trigger create --trigger-def triggers/start.ts   # prints a shortcut link
```

Paste the printed link into a channel and click it: the menu opens. The bot
needs to be in the channel (or have `chat:write.public`, already requested).

## Deploy

```sh
slack deploy
slack trigger create --trigger-def triggers/start.ts   # once per deployed app
```

### Deploy from GitHub Actions

`.github/workflows/ci.yml` runs `deno task check` on every PR and push to
`main`. To deploy from CI (Actions → CI → Run workflow → tick _deploy_):

1. Deploy once locally with `slack deploy` and note the app and team IDs in
   `.slack/apps.json`.
2. In the repo settings add variables `SLACK_APP_ID` and `SLACK_TEAM_ID`, and a
   secret `SLACK_SERVICE_TOKEN` (create it yourself with `slack auth token`).

## Use it

The link opens a menu with: **Issue Fine**, **Check Balance**, **Submit
Repayment**, **Review Repayment**, **Cast Spell**, **Spell Board**, **View
Leaderboard**, **Configure Sprint**.

- Fine: late minutes × 10 push-ups, or an explicit amount, plus a reason.
- Spell: promise an ETA. Arrive in time and it is closed. If late, any _other_
  member opens the Spell Board and chooses Waive or Fine.
- Repayment: submit push-ups with evidence. Someone else approves, or rejects
  with a comment. Photo/video evidence is entered as a **link** to the media.
- Leaderboard: week (Mon–Sun), sprint (default 14 days), calendar quarter,
  all-time. Periods are UTC. Fined/Repaid are per period; Outstanding is the
  all-time balance.

## Tests

```sh
deno task check     # fmt --check, lint, type-check, tests
deno test           # tests only (52)
```

Tests cover the pure rules in `lib/` (fine maths, balance, approve/reject,
self-approval, duplicates and over-repayment, spell ETA and judge rules,
leaderboard and sprint boundaries). The Slack modal glue in `features/` is
type-checked but **not** exercised by automated tests.

## Layout

```
lib/        pure rules + datastore helpers (types, ledger, spells, periods, leaderboard, store)
features/   one module per menu entry (modals + handlers), wired by registry.ts
functions/  the single `police` function; workflows/ and triggers/ start it
datastores/ fines, repayments, spells, channel_config
```

## Known limits

- Datastores have no conditional writes. Decisions re-read, write and read back,
  which catches most races but cannot make "first decision wins" airtight for
  truly simultaneous clicks.
- Lateness is evaluated when someone opens the board or clicks; nothing is
  scheduled.
- Aggregation reads all of a channel's records; fine for a team, not for
  millions of rows.
- Member check on Issue Fine needs `channels:read`/`groups:read`; if the API
  call fails the check is skipped.
