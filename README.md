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

The link opens the **🚨 PUSH-UP POLICE** menu: 🚨 Issue Fine, 🪄 Cast Spell, 🔮
Spell Board, 💪 Repay Debt, ⚖️ Review Cases, 💸 My Balance, 🏆 Leaderboard, ⚙️
Settings.

- Fine: late minutes × the channel's fine rate, or an explicit amount, plus a
  reason.
- Spell Board: tabs for _All active_, _My spells_ and _Awaiting judgment_
  (newest ETA first; judgment queue longest-waiting first), 10 per page with ‹
  Newer / Older › buttons.
- Spell: promise an ETA. Report arrival: on time (≤ ETA) closes it with no
  penalty. If you arrive late, any _other_ member can Waive or Fine on the Spell
  Board, and only the minutes **over ETA** are charged. Nobody can fine a spell
  before the creator reports arrival (a missed ETA just shows "waiting for
  arrival").
- Review Cases: pending repayments of others, oldest first, 8 per page with ‹
  Previous / Next › buttons.
- Repayment: pick an exercise, enter the amount, add evidence. Someone else
  approves, or rejects with a comment. Photo/video evidence is a **link**; a
  witness must be someone other than the submitter.
- Leaderboard: week (Mon–Sun), sprint, calendar quarter, all-time (UTC). Ranked
  by what was **fined in that period**, then repaid in the period, then
  outstanding. "Owes" is the all-time balance.

### Economy (⚙️ Settings)

Each channel has its own virtual currency (default **Push-up Units, PU**).
Defaults: 10 push-ups, 20 squats, 30 sit-ups or 1 km running = 10 PU; 1 minute
late = 10 PU. Any channel member can edit the currency name/symbol, fine rate,
rates and sprint; the change is announced in the channel.

- A rate says "N reps (or km) are worth 10 units". Conversion is integer-only
  and must be exact: 15 squats at 20 per 10 PU is rejected with the allowed step
  (squats come in multiples of 2). Running accepts up to 3 decimals of a km.
- Rate changes only affect **future** fines and repayments. Existing fines and
  approved or pending repayments keep the value they were created with. Renaming
  the currency only changes how amounts are displayed.
- Data compatibility: no migration. Old fines/repayments keep working (legacy
  repayments read as push-ups; `pushups` is the stored currency amount), and
  channels without settings use the defaults.

## Layout

```
lib/        pure rules + datastore helpers (types, ledger, spells, periods, leaderboard, store)
features/   one module per menu entry (modals + handlers), wired by registry.ts
functions/  the single `police` function; workflows/ and triggers/ start it
datastores/ fines, repayments, spells, channel_config
```

## Known limits

- Datastores have no conditional writes. Fines, spells and repayments use ids
  derived from the Slack modal submission, and existing records are never
  overwritten, so a retried submission does not duplicate them. Decisions
  re-read, write, read back and only then fine/announce, but that is **not** an
  atomic first-writer-wins: two truly simultaneous judges can both pass the
  read-back, so a late announcement or a fine next to a "waived" spell is
  possible (a failed fine write only undoes the spell if it is still the same
  judge's decision). Approved repayments never push a balance below zero.
- Announcements are best-effort. If Slack fails to post after the record is
  saved, the record stays (no rollback) and the user is not told it failed.
- Lateness is fixed when the creator reports arrival. A user who never reports
  arrival can't be fined; there is no scheduler.
- Aggregation reads all of a channel's records; fine for a team, not for
  millions of rows.
- Membership checks (fine targets, repayment witnesses) need
  `channels:read`/`groups:read`. If Slack can't answer, the action is refused
  with "Couldn't verify channel membership" rather than skipped.
- Anyone in the channel can change the economy (by design, no admin roles).

## Manual Slack checks

The `features/` glue is type-checked only. After `slack run`, verify: menu
layout and every button; the Economy Settings modal (current rates shown,
validation errors land on the right field, announcement posted); Issue Fine with
a custom rate; Repay with each exercise (hint, step error, "🏃 2 km running = 20
PU" in announcement and review list); repayment errors appear under the right
field (exercise, amount, URL, witness); witness ≠ submitter and in the channel;
Spell Board tabs/paging with 11+ spells and a second user judging; Review Cases
paging with 9+ pending cases (approve on page 2 keeps you on a valid page); a
fine or witness for someone outside the channel is refused; reviewing someone
else's case only; double-clicking Submit creates one record; Spell flow (on-time
arrival, late arrival, judge buttons only after arrival, creator can't judge);
all four leaderboard periods; user text such as `@channel` or `<!here>` in
reasons/comments renders as plain text.
