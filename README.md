# Wazo Moja Self-Help Group — contribution system

Digital record-keeping for the group (a chama) — replaces the manual book. Admins log
contributions; members check their own history by their ID number (no login, rate-limited, exact
match only). Built mobile-first: 98% of usage is on phones. Live at https://wazomojashg.co.ke

## Stack

- **Frontend:** React + Vite + Tailwind CSS (v4) — `frontend/`
- **Backend:** Node.js + Express + Mongoose — `backend/`
- **Database:** MongoDB (Atlas free tier works)
- **Auth:** JWT, admins only. Members are never authenticated.

## Member data in this repository — what already happened, and what is left

**This repository has been public, and it contained the group's real member data.**

What was exposed: two spreadsheets and an earlier revision of one of them —
`backend/test.xlsx` (one member's full statement), `backend/data/ledger_weeks_61_86_template.xlsx`
and `backend/data/ledger_weeks_62_84_template.xlsx` — plus twenty one-off scripts from the
migration, of which `importHarambeeContributions.js` alone carried 355 phone numbers, and
`findWrongAmounts.js`, `Fixwrongamounts.js`, `importWeek60Ledger.js`, `importWeek61Ledger.js`,
`importWeek75Ledger.js`, `Liststraymembercontributions.js`,
`Listrealopeningbalancescontributions.js` and others carried names, amounts or phones. A
phone number is not a name here: it is the *credential* for the members' area.

**Done (2026-09-18).** The files were removed from the tree, the ignore rules now cover
`backend/data/` and every spreadsheet under `backend/` (`npm run check:data` fails a build
in which one is tracked again), and the **history was rewritten** with `git filter-repo`:
194 commits replayed, all 23 paths purged, the rewritten `main` force-pushed, and verified —
no leaked path is reachable from any remote ref, the old blob objects are gone from the
object store, and GitHub refuses to serve the pre-purge commits at all
(`git fetch origin 9925d94` → `couldn't find remote ref`).

A full copy of the **old** history — which still contains all of it — was taken first and
lives outside the repository:

```
%USERPROFILE%\chama-history-backup-<date>.bundle       (git bundle)
```

Keep it somewhere the committee controls, never inside the repository, and treat it exactly
as the register: it is the only remaining copy of those old scripts.

**Still to do — and it matters more than the purge did:**

1. **Make the repository private.** GitHub → Settings → Danger zone → Change visibility.
   Anyone who cloned, forked or scraped the repository before the rewrite still has the
   data, and a private repository stops new copies being made.
2. **Tell the committee what was exposed** — names, phone numbers, amounts, balances, and
   the scripts that carried them — and let them decide whether members should be told. It
   is their call, not a technical one; it is also the honest default.
3. **Rotate what the leak protects**: every admin password, and `JWT_SECRET` on the server
   (which logs everybody out). The material that leaked is the material those protect.
4. Optionally ask GitHub Support to expire cached copies of the unreachable objects, for
   completeness.
5. **Keep the constitution out of it too** — done: the text is seeded into the database
   (`npm run seed:constitution`) and `backend/src/data/constitution.js` is out of the tree.

If a copy of the spreadsheets is needed for the audit, keep it outside the repository (or in
`backend/data/`, which is ignored) — never in the tree that gets pushed.

## Local setup

### Backend

```bash
cd backend
npm install
cp .env.example .env   # fill in MONGO_URI and a JWT_SECRET of 32+ random chars
npm run dev            # starts on http://localhost:5000
```

Create the first super admin (one-time, run manually — this is deliberately not an API endpoint):

```bash
node src/scripts/seedSuperAdmin.js "Your Name" you@example.com "a-strong-password"
```

### Checks and tests

```bash
npm test                    # the week engine, money, uploads, minutes, 2FA, the audit chain,
                            # the job schedules, and the API's own behaviour (no database needed)
npm run test:integration    # the rehearsal: the money paths, the audit chain and the scheduled
                            # jobs, against a real MongoDB (below)
npm run check:data          # refuses to pass if any spreadsheet or dump is tracked
npm run check:national-ids  # read-only: two members sharing a national ID
npm run verify:audit        # read-only: has anybody edited the audit trail (see below)
npm audit --omit=dev        # dependency advisories
```

In `frontend/`:

```bash
npm test                    # the pure frontend logic (formatting, ID handling, links)
npm run report:bundle -- --max=150   # the critical path in gzip KB, and fails if it is over 150
```

`npm test` needs no database and no `.env`. `npm run test:integration` is the rehearsal: it starts
the API against a scratch MongoDB, signs in, logs a payment, checks a duplicate submit is not
counted twice, issues and settles a fine, records an expense and checks it is deducted from the fund
and the group's total (and that a loan fund is listed but not deducted), watches the quarter-drop
guard refuse a save, takes a backup through the real endpoint and restores it into a second database
— then writes audit entries, edits one *behind the API's back* and checks the chain notices, drives
the job runner, and writes a real backup file and reads it back. CI runs it against a `mongo:7`
service container. The runner switches the two fine emails off (`FINE_EMAILS=off`) so a rehearsal on
a machine with a working mail configuration cannot email anybody.

```bash
docker run -d --name chama-rehearsal -p 27017:27017 mongo:7   # once
npm run test:integration
docker start chama-rehearsal                                  # next time
```

Or with Compose, from the repository root (`docker compose up -d mongo`, or `up --build` for the
API too).

Point it somewhere else with `TEST_MONGO_URI=mongodb://host:27017/chama-scratch`; it
creates and drops its own databases and refuses a URL that does not look like a scratch one.


The first test to reach for when a balance looks wrong is `test/weekCycle.test.js`:
it pins the Friday→Thursday boundary, the history back to week 1, and the rule that
money dated before the cycle opens is credited to the opening week.

### Maintenance scripts

| Script | What it does |
| --- | --- |
| `npm run restore:backup -- <file.json>` | Puts a downloaded backup back into a database. Dry run without `--confirm-write`; upserts by `_id` unless `--replace`; refuses the live database unless `--replace-live` as well. Restore into a scratch database (`--target=…`) before you ever need it |
| `npm run test:integration` | The rehearsal: the money paths and a backup round trip against a scratch MongoDB (see Checks and tests) |
| `npm run books:check` | Read-only health check of the books: every figure adds up, no payment counted twice, the audit trail whole, the backup and the weekly audit check ran, the security settings are what the group meant. Writes nothing; the day-to-day guide is `OPERATIONS.md` |
| `npm run seed:constitution -- --confirm-write` | Copies the constitution into the database (then the file can leave git). `--from=/path` seeds from a copy kept outside the repository |
| `npm run check:national-ids` | Reports duplicate/blank/free-text IDs. Exit code 1 on duplicates — a unique index cannot build while two members share a number, and the gate refuses both |
| `npm run audit:prune -- --days=730 --confirm-write` | Trims the audit trail to a retention window. Dry run without `--confirm-write`; the prune itself is recorded in what remains |
| `npm run receipts:backfill` · `-- --apply` | Gives the payments that predate receipts their numbers (oldest first) and files the page for every numbered payment that has none. Dry run by default and never renumbers; stops if numbers already exist and older payments turn up, unless `--apply --force`. The same sweep is in the Control Room (*Payments that predate receipts*), for a host with no shell — look, then run with the password |
| `npm run balances:restore` · `ledger:clear-contributions` · `ledger:reset-to-paper` | The destructive ones that remain. Both dry-run by default, both back up to `backend/data/` (gitignored), both write a `System` audit entry naming the operator (`--by=<email>`, or the earliest super admin) |
| `node scripts/reportMoneyLine.js` · `node scripts/verifyLedgerFigures.js` | The two read-only checks to reach for when the figures are argued about — a balance in a meeting, or an email somebody says was sent to the wrong member. Neither writes anything, builds an index, creates a Settings row or sends anything. The first prints every member's held money, what he owes, his fines, whether he is told about any of it and why (the money line included); the second recomputes each member the long way — carried in + what he paid since the cycle opened − tea — and compares it with the engine, member by member, so "the system says X" can be answered with "and a plain sum of the documents says the same". `--rows` on the second lists every shilling logged since the books opened with the week it belongs to; `--member=<part of a name>` narrows it to one member |

**The go-live scripts are gone, because the go-live happened.** Five commands were removed on
2026-09-21, once the Week-92 reset was behind us and the books had opened:

  * `ledger:import` and `ledger:import-incremental` — the two spreadsheet importers of the paper
    books. They read an Excel file and wrote ledger entries straight into the **live** database, each
    with its own rules for turning a row into member totals, welfare liabilities and fines. Those
    rules describe the pre-reset books, so what is left is a tool that can only be wrong — and one
    nobody had run for months, which is how a ledger ends up with a second set of books.
  * `ledger:template` — the sheet those two read. It was hard-coded to weeks 61–86
    (`START_WEEK`/`END_WEEK`/`END_DATE` = 2026-08-06), which the reset replaced, and it is the script
    that generated `ledger_weeks_61_86_template.xlsx` — one of the files the privacy section records
    as having been exposed and purged.
  * `reset:week92` — the go-live wipe itself, named for the week it was performed in. See its own
    note below.
  * `ledger:collect-week` — posting Week 91 in one batch, described in its own header as the case it
    existed for. The app does that from the ledger setup screen, so the command-line copy was a second
    way to do a job that has a screen.
  * `verify:figures` — **this one never existed.** The README documented it as a read-only check for
    figures stored against the old rules, and `package.json` pointed at
    `scripts/verifyMoneyFigures.js`, which has never been in this repository (no commit has ever
    contained it). A command that fails when somebody reaches for it after a bad deploy is worse than
    one that was never offered, so both the entry and its paragraph are gone. What it promised is
    mostly covered elsewhere: `check:national-ids` for duplicated IDs, `test/money.test.js` and
    `test/models.test.js` for the rounding and range rules.

To put historical figures back now: set opening balances from the ledger setup screen or
`npm run balances:restore`, or restore a whole database with `npm run restore:backup`. Git history
holds every one of these scripts if the rules are ever wanted for reference.

A fine can be cleared in two ways: automatically (a logged payment pays down pending
fines oldest-first, on both the ledger's own log endpoint and `/api/contributions`),
or by hand — **Fines → Record a payment**, or **Pay** on a member's page. Voiding a fine is
for a fine that should never have been issued, not for one that has been paid.

**A fine paid out of a member's money comes off his money.** A hand payment always says how it
was made (`source`), because the two ways move different money: **`balance`** takes it out of
what the group already holds for him (his held figure drops by that amount, never below nothing,
and the group's cash does not move), **`cash`** is money he handed over separately (his held
figure is untouched). A payment redirected out of a logged contribution comes off his held figure
too, while the week still counts the whole cash he handed in. The engine
(`utils/memberLedger.js`) subtracts both — the redirected part from the contribution rows
(`fineDeducted`), the balance part from dated entries on the member (`Member.fineDebits`, written in
the same transaction as the fine's own settlement) — so every screen, statement and passbook says
the same thing. Voiding a fine gives balance deductions back; a payment keyed in by mistake can be
taken back from the fine's history. Payments recorded before the system asked have no `source`:
they are listed under **Fines → To check** and move nothing until the office says, one by one or
all at once. `backend/test/integration/finePayments.test.js` pins all of it against a real database.

**Hardening that came with it** (each has its own test):

- *Limits that survive a restart.* The credential limits (sign-in, second factor, passbook lookup,
  password change and reset) count in MongoDB (`middleware/rateLimitStore.js`, collection
  `ratelimits`, removed by a TTL index) rather than in the process, so a deploy no longer hands
  back a fresh set of tries. It fails open: with the database unreachable it counts in memory.
- *Passbook second check.* `Settings.passbookPhoneCheck` (super admin, **off by default**) makes
  the member's passbook and its two statement downloads ask for the phone number on his record as
  well as his ID. Turn it on from Settings → Passbook access once the register's numbers are right.
  The group's documents, minutes and constitution stay on the ID alone.
- *Forgotten passwords by email.* `POST /api/auth/forgot-password` answers the same whether or not
  the address has an account, mails a 30-minute single-use link (only its hash is stored), and the
  link resets the password and ends every older session. The link is only offered when mail is
  configured. A second factor, if on, is still asked at sign-in.
- *Duplicate protection.* A fine payment carries a `clientRequestId`, so a retried submit returns the
  payment already recorded; a payment whose pasted M-Pesa code is already on another payment is
  refused with a 409 until the treasurer confirms it is a second payment.
- *Dates in the group's own time.* "Date cannot be in the future" compares calendar days in EAT
  (`utils/futureDate.js`); between midnight and 3am the server's UTC clock used to refuse today.
- *Leaving the group.* A member who holds money or owes fines is not resigned until a settlement
  note says what became of it (`Member.resignationSettlement`). His accounting **ends the day he is
  made inactive** (`Member.deactivatedAt`, `utils/membership.js`): the engine reads him as at that
  day, so no more tea is charged and no more weeks count as missed, and the group's tea income
  (`utils/teaCharges.js`) keeps what he paid while he was a member and stops there. An optional
  payout at resignation is recorded as the group spending that money on that day. Members made
  inactive before the day was recorded are filled from the audit trail at startup
  (`npm run members:backfill-inactive` shows it first). Reactivating clears the day, so the gap is
  charged again, which is right for a member made inactive by mistake.
- *Idle sign-out and update prompt.* A session with no activity for 30 minutes ends (a minute's
  warning first; the offline outbox is kept), and an open tab is told when a new build is deployed.
- *Needs attention.* The dashboard says, to the people who can act, when no copy of the books has left
  the server recently, two-factor is off, or fine payments are waiting to be sorted.

**"Who owes what" is a list you work, not one you read** (`components/fines/WhoOwesWhat.jsx`,
used by Reports → Fines and by the discipline screen, so the two cannot describe the same debts
differently). It leads with the three figures a meeting asks for — how many members owe, how much
between them, and how far back the oldest unpaid debt goes — then a search that finds a member by
name, registration number or phone number typed any way the office writes one (`0712 345 678`,
`+254 712 345 678`, `254712345678` are the same number), and a choice of order: most owed, most
fines, longest owing, or name. Every member's own row carries both ways of reaching him and the
date of his oldest unpaid fine, and opens **what for** — his debt split by fine type, biggest line
first, each with its own date. `/api/reports/fines` carries the per-member breakdown and the group's
true count of members owing; the list is capped at 500 names and the screen says so when the cap
bites, rather than a truncated list reading as the whole answer. Both the fixture-covered logic
(`utils/finesOwed.js`, `test/finesOwed.test.js`) and the report's own cut
(`test/fineReport.test.js`, `test/integration/finesReport.test.js`) are tested, including that the
workbook's *By member* sheet stays readable — a nested breakdown written straight into a sheet is a
cell reading `[object Object]`.

### Frontend

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173
```

The frontend reads `VITE_API_URL` (defaults to `http://localhost:5000`). For production builds,
set it to the deployed API URL.

## Routes

- `/` — public lookup: group totals, your own record by ID number, and the members' area
  (documents, minutes, constitution). Standalone — loads no admin code.
- `/constitution` — the constitution, members only: the page fetches the text for an ID recorded
  against a member, and there is no public link to it.
- `/admin/login` — admin sign in
- `/admin/dashboard` · `/admin/members` · `/admin/reports` · `/admin/minutes` ·
  `/admin/reminders` · `/admin/documents` · `/admin/disciplinary` · `/admin/fines` ·
  `/admin/audit` — protected
- `/admin/fines` — **Fines**, the office's desk for them (admin and super admin; the API refuses a
  financial fine to anybody else): the totals above four tabs — **Who owes** (every member in debt,
  Pay on each row), **All fines** (filtered owed/cleared/all/voided, searched by member, each with
  its payment history and *Take back*), **Issue a fine** (find the member, then the form) and **To
  check** (earlier payments waiting to be marked cash or taken-from-balance) — a **Record a
  payment** button that opens one dialog over any of them (who, which fine, how much, how it was
  paid, with what each answer does to his figures shown before it is recorded), and the group's
  fines record as a PDF or a workbook. Issuing a fine and clearing one both email the member (see Key behaviors). The
  disciplinary officer's `/admin/disciplinary` screen stays separate and narrowed to his category.
- `/admin/control` — the **Control Room**, the super admin's alone (the API refuses every other role
  on each of its `/api/superadmin/*` routes; the route guard only keeps the page out of their way).
  Eight sections on one page: what needs attention and how healthy the system is; accounts and
  sessions (sign out, freeze, change a role, preview the app as another role, read-only); maintenance
  mode and the on/off switches; closing the books through a date and repairing records (merge two
  members, reinstate one who left); audit powers (an entry as stored, flag for review, search by
  address, the full export); backups, restore and the scheduled jobs; a permission table generated
  from the real routes; and the danger zone. Every action is in the audit trail, and every one that
  cannot be undone with a tap asks for the password again. See *The Control Room* under Key behaviors.
- `/admin/loans` — **Loans** (admin, treasurer and super admin): lend to a member out of the loan fund,
  record repayments, take the last one back, see who is behind. See *Loans* under Key behaviors.
- `/admin/account` — **My account**, reachable by every signed-in role: change your own password and
  enrol your own second factor. It exists because those two panels otherwise live on the dashboard
  (money roles only) and on `/admin/settings` (admins only), which left the treasurer, secretary and
  disciplinary officer with no screen for either.
- `/admin/audit` — the audit trail: every change, filtered by category, who, when and what, with the
  unusual entries flagged and an export of the view on screen. Its own destination because it is the
  screen somebody opens when a figure needs explaining. **Admin and super admin only**: the treasurer
  and the secretary, whose own work it records, do not read it (the API answers 403).
- `/admin/finance` · `/admin/finance/setup` · `/admin/finance/expenses` · `/admin/finance/:id` — the
  ledger: the member list, one member's page, the go-live figures, and **Fund spending** — every
  expense on the books, the form that records one, and the spending report as a PDF or workbook.
  This is the only place money is logged or spent — the admin dashboard shows the same list,
  `/admin/log` redirects here, and the old weekly grid and per-type/expense panels are gone.

**The navigation itself.** One list of destinations feeds both shells
(`frontend/src/components/layout/navItems.jsx`), and the role on the account decides what is in
it — a screen `RoleGuard` would refuse never appears, so the menu has no dead ends. Its order does
two jobs: the sections are `Money` · `Records` · `Administration`, and **a phone takes the first
four destinations as its tabs** (Dashboard, Members, Finance, Reports) with the rest in a **More**
sheet, so the busiest screens are simply listed first (`navGroups.js`, covered by
`frontend/test/navGroups.test.js`). The desktop sidebar scrolls its list and pins **My account**
and **Sign out** to the foot of the panel — eleven destinations are taller than a laptop screen, and
a fixed panel that cannot scroll hides whatever sits below it, permanently.

Admin accounts are managed from Settings → Accounts, which is open to admins and the super admin:
the super admin creates any of the four staff roles, and a plain admin creates and manages the
secretary and disciplinary accounts (never an admin or a treasurer — those two roles carry authority
over money, and the API refuses them). Nobody can deactivate the super admin account, or his own.

## Key behaviors

- **The week cycle (the treasurer's maths).** `weekAnchorDate` + `cycleStartWeek` in Settings
  pin the group to one shared week number — week 92 when this went live, closing on its
  Thursday — and it advances by itself every Friday, so nobody ever has to "start" a week. The
  anchor is checked against the group's own ledger, which labelled its weeks by the Thursday they
  closed on (week 86 = Thu 6 Aug 2026, week 87 = 13 Aug, …), and it reproduces that to the day.
  Week boundaries are pinned to East African time (a fixed +3) rather than the server's clock,
  because the API runs on hosts that default to UTC while the treasurer's phone is on EAT. The
  opening week (**week 92**) is the **baseline** and is never scored: every member's money for it
  is already on the books as the opening balance the treasurer verified against the paper ledger,
  so requiring the week's 1,400 would report the whole group as being behind on the day the cycle
  started and take a week's tea off a balance that was checked without one. Week 92 therefore
  expects nothing and costs nothing — the totals keyed in for it are the members' money for that
  week, its chai already deducted — and a week after it is scored the day *after* its Thursday, not
  while it is still running: the group collects a week's money on that Thursday, so counting it
  earlier would charge the open book for money nobody has been asked for yet. A sheet keyed in on a
  Friday therefore reads exactly as keyed, and from the Friday after the first collection that week
  counts. Per member:
  `required so far = weeklyAmount × the weeks that have closed` (0 while week 93 is running, 1,400
  from the day after it closes, 2,800 the week after, …), and
  `his money = openingBalance + what he has paid since the cycle opened − tea`.
  Paying above the 1,400 pushes his money up instead of being swallowed, and **a closed week nobody
  paid is reported rather than taken off his money**: it is the accumulated credit/arrears of §7.5,
  shown as `owed` beside the figure, which is how the paper ledger's total column read it
  ("Previous + Weekly + Extra − Chai"). Nobody's balance is ever reduced for money that was never
  collected — a member holding 1,400 who misses a week reads 1,300 held and 1,400 owed, not a
  negative balance — and the figure the older statements printed is still on the payload as
  `moneyNetOfDues` (`money − required`), so a statement from before the change reconciles against
  today's with one subtraction.
  **Two questions live side by side in the engine, and confusing them is what makes a member argue
  with his own passbook.** `settled` is the paper ledger's weekly column — was that week's money in
  by the time the week closed — and it is what the §7.5 NILL fine is built on. `weeksBehind` and the
  per-week `shortfall` are the *money*: is any of it still owing now. And **each closed week carries
  its own 1,400**: what answers a week is what he paid **in that week**, so a surplus in one week is
  his money — it is not the next week's payment — and a week nobody paid is 1,400 short whatever he
  paid somewhere else. A member below the group's line is therefore told he is short by 1,400 for the
  week he missed, never by 800 because he overpaid the week before. The arrears are the sum of those
  per-week shortfalls, so the weeks add up to `arrears` to the shilling, and
  `test/memberLedger.test.js` pins both halves of that — the record and the money. Catching up is one
  line per week, dated in the week it belongs to, exactly as the paper ledger was written: the
  treasurer's page logs the earliest week still short and moves on to the next.
  **The group's money line governs every use of the word "behind", not just the emails.** A member
  holding at least `Settings.reminderMoneyLimit` is above the line (utils/reminderLimit), and the
  engine reports the policy beside the money: `arrears` and `weeksBehind` stay the record of what is
  unpaid, `chasedArrears`/`chasedWeeksBehind` (0 above the line) are what the group actually asks
  him for, and every screen that shows the word — the finance ledger's pill, the members register's
  "behind" label, the member's page and his passbook, the reminders list and the emails — reads the
  chased pair. An above-the-line member with a week still uncollected reads "Ahead of the cycle —
  Ksh 1,400 not collected" in the neutral tone instead of a red "1 week behind", and the header
  totals keep every shilling: "owed Ksh 23,800 (of which Ksh 7,000 is not chased)". A payload from
  before this existed (no chased figure) falls back to the plain record, which is the safe way to be
  wrong — it never tells a member he is fine when he is not. **Tea is automatic**:
  `chaiAmount` is deducted from every member for every closed scored week of the cycle whether or
  not anybody logged anything, it needs no entry, it can never be in arrears, and it is shown per
  member so each can see the total he has put into the Group's Tea Fund. That mirrors the paper
  ledger's "Previous + Weekly + Extra − Chai = Member Total". A closed NILL week is flagged for the
  §7.5 KES 50 fine (the engine's `nillFineDue`, surfaced as `nillWeeksDueFine`), and the system can
  **charge it**: once the super admin switches on Settings → Late contribution fine, the nightly
  `late-contribution-fines` job (02:30 EAT, or the first start after it — a night the free host slept
  through is made up then) writes one fine per member-week under the
  "Late contribution" fine type, from the first week the cycle scores — the week after the
  carried-forward week, so the opening week's own money is never billed twice — to the last week that
  closed. It is off by default and a deploy never starts charging by itself; while it is off the job
  still reports who it would fine. Each fine carries `autoKey` = `late:<memberId>:<week>` under a
  unique index, so a repeated run, two instances, or a night the server missed and a later night that
  catches up all charge a member-week once, and a voided fine keeps its key so a waived week is never
  re-issued. Above the group's money line nobody is fined, a week part-paid is arrears rather than a
  fine, and a member who joined after a week closed (or left before it) is left out. The list on that
  settings card is the job's own working, and `POST /api/fines/late/run` (super admin) charges what is
  waiting without waiting for the night. The rule is `utils/lateFines`; `test/lateFines.test.js` pins
  it. The baseline week is labelled as the opening week everywhere it appears — the week strip,
  the week table, the passbook's schedule and the weekly reconciliation — and it is excluded from
  the "weeks expected" figure on the performance report, along with the week still running, so
  neither can ever be counted against anybody. The rule lives in one place, `scoredWeeks()` in
  `weekCycle.js`, so the ledger, the funds, the public page and the performance report cannot drift
  apart on it.
- **Speed, and how it is kept:** the cost of a page here is *round trips to the database*, so the
  app counts them. Settings is held in-process for 30 seconds rather than re-read by nearly every
  request; one member's ledger is three round trips; the member list and each member's ledger are
  cached in the browser for 30 seconds and prefetched on touch-down, so tapping a name opens a
  panel *over* the list — no page change, no lazily-loaded chunk, and closing it leaves the scroll
  exactly where it was; logging money inside the panel refreshes the list underneath in place.
  Navigation is warmed on intent (`frontend/src/services/prefetch.js`): hovering or pressing a nav
  link, a workflow tile or a member card starts the destination's chunk loading and, on the screens
  that show one, fetches the ledger or the member list into the cache — so the click swaps a page
  that is already there rather than waiting on the press. The sidebar and bottom bar also stay
  painted while a page's chunk arrives (`Suspense` sits *inside* the admin shell, not above it), and
  a list painted from cache quietly revalidates in the background instead of showing stale figures
  until its 30-second TTL runs out. If the hosted app still feels slow, the first thing to check is
  that the API and the Atlas cluster are in the same region: a cross-region round trip measures
  around half a second, and no handler tuning beats that. The free tier of some hosts also spins the
  service down after idling, which makes the first load of the day slow for a reason nothing in this
  repo can fix.
- **Every list counts the same money as the ledger:** the cards at `/admin/members` and a
  member's own passbook both show his balance from the cycle engine (opening balance + what he
  has paid − required − tea), not a sum of contribution rows. After go-live those two are
  different figures — the money that carried across from the paper ledger lives in
  `openingBalance`, so a row sum reads 0 for everybody — and a card reading "no contributions
  yet" next to a ledger that says he holds money is exactly the confusion this avoids. The
  passbook's own row column is labelled "Paid to date" for the same reason: it is cash logged
  against him, while the stamped total underneath ("Held by member") is what he actually holds.
  The PDF and Excel statements lead with that same figure and print the four numbers it is made
  of.
- **The weekly reconciliation names both sides of a week:** the drill-down behind each week
  (`/admin/reports` → Weekly reconciliation) leads with the members who **paid in full**, each with
  what he put in ("Who paid in full (2)"), and then — under a "Still to pay" heading — the members
  who still owe their weekly minimum. The payers lead because that is the question the page is held
  open to answer ("did he pay?"); they used to sit at the bottom, behind a click, under a roster of
  everybody who had *not* paid. Neither list is decoration: a week with two payers and thirty
  non-payers otherwise shows Ksh 9,000 collected on the fund line with every name beneath it reading
  zero — money from nobody. The two lists are complements, so between them they account for every
  eligible member, and both are cut from the same `personalPaid` on each member's own ledger row —
  which is what makes the names add up to the figure above them
  (`backend/test/memberLedger.test.js`). The `.xlsx` export keeps the same order: **Paid in full**
  before **Shortfalls**.
- **Every money label says what it means.** The paper ledger's shorthand is not what a new
  treasurer knows, so each figure carries its own explanation in brackets, and the same words are
  used for the same thing on every screen — the dashboard and finance list (which set the pattern,
  `frontend/src/components/ledger/MemberLedgerList.jsx`), the member's page, the passbook, the
  reports and the PDF/Excel statements (`backend/src/utils/memberStatement.js`):
  - **money held by member** — carried in + paid in − tea
  - **carried in at week 92** — what the paper ledger held when these books opened
  - **paid in since week 92** — contributions logged on this ledger
  - **weeks that have closed** — the weekly amount × the number of closed weeks: what was *expected*
    of him, reported and never taken off the money held (the paper ledger's total column read it the
    same way)
  - **owed** — closed weeks still unpaid (never a week still running: its Thursday is to come). The
    figure the older statements netted out of the balance is `held − owed` where nothing has been paid
    ahead, and `moneyNetOfDues` (= held − weeks that have closed) exactly
  - **paid in** — what he has given: "Ksh 2,000 paid in (his money — the weeks that have closed asked
    only Ksh 1,400)". The weekly 1,400 is the *minimum* each closed week asks for, not a pot of its
    own, so nothing is called "extra saved" or "paid ahead" anywhere: a member who pays 2,000 has
    2,000 more of his own money in the group's hands, and the surplus is never counted as the next
    week's payment.
  - **tea** — deducted automatically, the weekly tea × the weeks that have closed
  - **settled** — every closed week paid, by payment or by money he paid earlier
  - **nothing due yet** — no week has closed, so nobody owes and nobody has settled anything; the
    pill says this rather than "settled" while the first week is still running
- **"Show the working" — the same figures, one step at a time.** Every member screen carries one
  closed line, *How this figure was worked out*, and nothing else until somebody taps it. Opened, it
  walks the money in the order it happened — what he carried in at the opening week, every payment
  with the week it belongs to, the tea each closed week took, and the fines **on a column of their
  own** — with the running figure after each step and the closing sum printed in the same words the
  card above it uses (`backend/src/utils/ledgerWalk.js`,
  `frontend/src/components/shared/LedgerWalk.jsx`). It is the same arithmetic as the card, not a
  second opinion about it: the walk calls `computeMemberLedger` itself and reports `balanced` against
  its own answer, so a panel that ever disagreed with the office's page would say so out loud instead
  of quietly printing a second total. Two rules ride with it, because a member reading his own page
  asks about both: a closed week nobody paid is never taken *off* the money (it is what he owes, named
  at the foot of the walk), and what a member merely *owes* in fines never moves the money held — only the fines column — until
  a fine is paid out of his money, when it comes off both (a fine he paid in cash on the side comes
  off only the fines column). Money the
  weekly figure does not follow (a group fund, tea paid at the desk, a personal fund outside the
  cycle) is still listed, with no effect and a line saying why, so nothing a member paid is missing
  from the page. It sits on the member's own passbook, his record page and the treasurer's member
  page; a record with a single step in its walk draws nothing at all. See
  `backend/test/ledgerWalk.test.js` (eleven cases, including that the walk closes on the engine's own
  `money`, `arrears` and fines) and the rehearsal's own check on both endpoints.
- **One-time opening balances:** `/admin/finance/setup` is where each member's current total is
  keyed in at go-live. Every member is listed with his ledger figure already filled in as a
  suggestion, any of them can be typed over, and one save applies the lot. That is the only manual
  figure entry the system needs. The entry point sits at the **top** of both the finance page and
  the dashboard (next to the week they are working in) rather than below the member list, and the
  resulting **brought-forward total is one of the headline tiles** on that same header, so the
  figure the books opened with is always visible without scrolling.
  A save that would **cut** the members' total by a quarter or more is held back once: the API answers
  `409` with both totals and the number of members it would move (`summary`), the screen puts them in a
  confirm dialog, and only a deliberate second click (`confirm: true`) writes it. Nothing is written on
  the refused path, so the mistyped box is still there to fix. The footer under the table also prints the
  entered total beside the total already saved — the one comparison that makes a wrong sheet obvious
  *before* it is stored rather than after.
- **A wrong sheet can be put back:** every save writes a before/after snapshot of each member to the
  audit trail, so the figures it replaced are never actually lost.
  `npm run balances:restore --prefix backend` reads them back and prints, member by member, what each
  balance is now and what it would become — a dry run by default, `--confirm-write` applies it (after
  copying the members to `backend/data/`). It also takes `--as-of=<time>` for the figures as they stood
  at that moment, `--from-backup=data/reset-backup-….json` for the roll-forward recomputed from the
  imported ledger, and `--member=<name>` to do one person.
- **The performance report reads 0/0 for everybody until the first week has closed — and that is
  correct.** Its "weeks closed" ratio counts only weeks that have closed and been scored, and by
  design the opening week is the baseline (never scored) and the week running now is not scored
  either (its Thursday is to come). So between the day a cycle opens and the first Thursday after
  it, every member shows `0/0` with a consistency of `—` while the ledger and the passbook plainly
  show money coming in — a report that looks broken on the day somebody is most likely to read it.
  What answers the question then is **paid this week (running)**, on each row and in the workbook's
  own column, and the screen says so in a line above the list rather than leaving it to be
  discovered. The `0/0` is asserted, deliberately, in
  `backend/test/integration/performance.test.js`: the tempting "fix" is to count the running week as
  expected, which would mark every member late for money nobody has been asked for yet and put this
  screen in disagreement with the passbook, the reminders and the ledger.
- **"All time" carries the opening balances.** The reports headline, the per-member performance column
  and the public group page all count what the members and the funds already held when the books opened
  — read from the same `openingBalance` figures the ledger header shows — plus everything logged since
  (`GET /api/reports/summary`, `…/performance`, `GET /api/public/overview`). A total built from
  contribution rows alone reads Ksh 44,800 against the Ksh 3.4M actually on the books, which tells every
  member that the years they paid into the paper ledger never happened. The breakdowns underneath
  (by method, by type, by fund) stay rows-only and are labelled **since the books opened**, so the parts
  are never mistaken for the whole; the headline names its own parts in the same breath.
- **The funds get the same one-time carry-in:** the same screen lists every fund the group collects
  — the Tea Fund, plus registration, resignation, welfare or anything else — each with a
  **Carried in** figure: what that fund already held before this ledger started counting
  (`ContributionType.openingBalance`). A fund's balance is then `carried in + collected + derived
  − spent`, wherever it is shown: the member's page, the public group page, and the balance check
  before an expense is logged. Without it every fund would read as if the group had never collected
  anything — the same trap the members' opening balances exist to avoid. A fund the system does not
  have yet can be **added from that page** (name, whether it belongs to the group, whether the group
  spends from it) through the ordinary `/api/types` API, so registration and resignation do not need
  a separate screen.
- **The fund list is seeded, not typed:** `seedGroupFunds()` (boot, and again whenever the go-live
  screen is opened) creates the funds the group's own ledger kept — Registration Fees, Resignation
  Fines, Fines & Penalties, Welfare Contribution, Welfare & Gifts Fund, Member Refunds & Loans Fund,
  Group Objectives Fund, Group Expenses, Former Member Deposits and Bank Interest — alongside the
  weekly contribution and Chai. It only ever *inserts what is missing*, so a fund renamed or
  re-flagged by hand is left alone, and `Extra Contributions` is deliberately not among them.
  The four rows the old import built from a bank statement (Bank Opening Balance, Unallocated Bank
  Deposits, Audit Assessed Contribution, Audit Member Balance Reconciliation) are left out too: they
  describe a reconciliation rather than a fund the group collects, and the float behind them is
  carried in through the funds above. Any of them can still be added by hand.
- **`openingBalance`** on each member carries his verified paper-ledger balance into the cycle,
  so his money starts where the old sheet left him. It is shown at the top wherever a member
  appears — the header tile on the ledger list, a "Brought forward" tile on his own page, the first
  figure in his passbook's at-a-glance strip, and at the top of his admin record (which reads
  "Held by member", not a row sum that says 0). `/admin/finance/setup` suggests each figure from
  what the ledger already says he holds (`GET /api/ledger/setup`), so the 32 balances never have to
  be retyped by hand.
- **A whole week collected in one go (one-time):** `/admin/finance/setup` carries a bulk entry for a
  week that was paid in cash for everybody at once — **week 91**, the week the paper ledger closed
  just before the books opened, is the case it exists for. It posts two rows per active member (the
  week's contribution and the week's tea) dated on the Thursday that week closed, so the money shows
  against week 91 rather than against the opening week, and each member's figure moves by the
  contribution less the tea while the Tea Fund gains the tea. It **previews before it writes
  anything**, every row carries a deterministic `clientRequestId` so running it twice posts nothing
  the second time and a dropped response cannot double a member up, and
  `DELETE /api/ledger/collect-week?weekNumber=91` soft-deletes the batch again — the trail stays in
  the audit log as one System entry carrying the member ids and the totals.
- **Tea before the cycle:** the automatic `chaiAmount` covers the *scored* weeks. Tea for the weeks
  the ledger only lists (1–91) was collected off the paper ledger, so it is counted from the rows
  logged for those weeks (`chai.beforeCycle`) — that is what puts the week-91 tea into the Tea Fund
  and takes it off the member, without the automatic figure counting it twice.
- **One write for the treasurer:** `POST /api/ledger/members/:id/log` with
  `kind: weekly | expense` decides which collection the entry lands in, so the UI keeps a single
  "Add a log" panel. There is no tea entry and no "extra contribution" — tea is deducted
  automatically, and anything above the 1,400 is simply a bigger weekly payment, which the
  cumulative credit carries forward on its own. Every entry — contributions *and* expenses —
  carries a free text `note`, which is where the M-Pesa or bank message gets pasted, so the
  evidence sits on the entry it explains. `clientRequestId` makes a retried submit resolve to
  the entry already written instead of charging the member twice.
- **Logging an earlier week:** the member's page has a week strip (every cycle week with its
  `now` / `settled` / `owing` state). Picking one moves the date into that Friday→Thursday week
  and prefills what that week still needs, so a late payment is recorded against the week it
  belongs to instead of landing on today's date as anonymous credit. Where a member is behind,
  one button fills in the whole arrears total against the earliest week he owes — the cumulative
  credit of §7.5 then settles the weeks after it on its own, so there is no need to enter a line
  per week. Below that, the week table and the passbook's schedule both list **every week back to
  week 1** (from 13 Dec 2024), each one running Friday to Thursday exactly as the paper ledger
  numbered them; the weeks before the cycle opened are marked "carried forward" and never scored,
  because their money is already inside the member's `openingBalance`.
- **The Week-92 reset** was the go-live wipe, and it has been performed: it rolled every member's
  ledger balance into `openingBalance`, cleared contributions, expenses, fines, fine types,
  contribution types and pledges, and reseeded the three ledger types, leaving members, accounts,
  minutes, documents and Settings untouched. It backed up every collection it was about to touch to
  `backend/data/reset-backup-*.json` first (gitignored — that file carries real names, phones and
  balances) and left a `System` audit entry naming whoever ran it. **The script has since been
  removed** (see the note on the go-live scripts above): a wipe named after a week that has passed is
  not a tool, it is a loaded gun in a drawer. What remains of it is the narrow half —
  `npm run ledger:clear-contributions`, where the contribution rows go and nothing else moves.
- **Putting a balance back** (`npm run balances:restore --prefix backend`, dry run by default) is the
  undo for that screen: it reads the before/after snapshots the audit trail kept of each member and
  prints what every balance is now against what it would become. `--confirm-write` applies it after
  copying the members to `backend/data/opening-balances-*.json`, and the write is itself audit-logged,
  so a wrong undo is recoverable too.
- **The week-91 batch** — the paper ledger's last week, where every member paid the week's 1,400 and
  the 100 tea — was posted in one go rather than 64 rows by hand, and the app still does it from the
  ledger setup screen: `POST /api/ledger/collect-week` posts the week's 1,400 and tea for every active
  member, dated on the Thursday that week closed, skipping anyone who already has a row that week and
  anyone the batch already posted, and `DELETE /api/ledger/collect-week?weekNumber=91` soft-deletes the
  batch again (the trail stays). The command-line copy of it was removed with the other go-live
  scripts. One distinction worth keeping if it is ever posted again: do it while `Week number now` is
  **92**, not 91 — a week that ended before the cycle opened is history (its tea is deducted and added
  to the Tea Fund), whereas the cycle's own opening week is the baseline and carries no tea at all.
- **Phone normalization:** `+2547…`, `2547…`, `07…` all resolve to one stored format
  (`07XXXXXXXX`) — enforced on member create/edit and CSV import. The phone is how the office
  reaches a member; it is no longer the key to his record (see the ID below).
- **The member's ID is the key to his own record:** a member opens his passbook, the group's
  documents, the minutes and the constitution by typing the `nationalId` recorded for him —
  exactly as written on the register, so spaces, dashes and slashes are ignored and a passport
  number's letters are accepted (`utils/nationalId` normalizes; `utils/publicAccess` checks).
  **Phone numbers were the old key and are no longer accepted anywhere on the public side.** The
  group keys its records on the ID instead: it is the number the register already holds for every
  member, it does not change, and it is not something a member has to read off a bill to be
  recognised. It is also the one field the office has to fill in: an active member with no
  ID (or a note like "not yet issued" in it) cannot look himself up, so `/admin/members` counts
  those members for the office and each card of one is marked "No ID". IDs can be loaded in bulk
  from a spreadsheet — the CSV import already reads a `nationalId` column.
  One ID belongs to one member: create, edit and import refuse a duplicate, and if two records ever
  end up sharing one the gate answers 409 rather than showing the wrong passbook.
- **The ID, the phone number and the next of kin are an admin's to *replace*.** The treasurer keeps
  the register — adding members, editing them, resigning them, importing a sheet of them, printing
  their statements — but those three fields are more than a description of a member: the ID is the
  key to his own record, the phone number is the office's line to him, and his next of kin is
  somebody else's contact details. Recording a value that is missing stays open to whoever is
  holding the phone (most of the register was entered from a name and a phone number, and the office
  chases the members who have no ID); replacing one that is already on the record answers 403 for a
  treasurer, and the member form locks the field so the refusal is not the first he hears of it
  (`utils/memberCredentials.js`, `test/memberCredentials.test.js`).
- **The disciplinary officer's member list is narrowed on the server, not on his screen.** The list
  endpoint is shared, so `GET /api/members` answers that role with five fields — name, phone number,
  registration number, national ID and whether the member is active — which is what it takes to pick
  the right person and issue a fine. A member's family, contacts, notes, photograph and money never
  reach him, and the per-member figures are not even computed for him. A screen that does not show
  something is not a permission; the register is the one collection here that holds everybody.
- **The spreadsheets are meant to be edited, and the members one comes back in.** Every export is a
  real `.xlsx` (`utils/xlsxExport`), and the member register is the one that round-trips: the
  export, the blank import template and the importer share one table of headings
  (`FORM_EXPORT_COLUMNS`), the parser accepts several spellings of each, and
  `POST /api/members/import` reads `.csv` or `.xlsx` (the browser converts the workbook, so no
  upload endpoint is needed). Three details are what make that work rather than nearly work. A date
  is written as **text** (`1990-04-17`), because SheetJS would otherwise write a serial number the
  office has to fix by hand before the file reads properly — and the importer could not read it
  back. A date typed day-first (`17/04/1990`) is read **as the office writes it**, because
  JavaScript reads a slash-separated date as American month-first and would have stored `05/04/1990`
  as 4 May when the treasurer meant 5 April; a date that does not exist (`31/04/1990`) is refused
  rather than rolled forward into May. A national ID keeps its leading zero for the same reason: as a number it would not have one,
  and the ID is the key to a member's own record. And a cell starting `=`, `+`, `-` or `@` gets a
  quote in front of it so Excel cannot run it as a formula (CWE-1236) — a guard the importer
  **undoes**, because that quote is a character in the cell, not a formatting flag: a next-of-kin
  phone of `+254712345678` would otherwise come back as `'+254712345678`, a contact number that does
  not work, and a note of `-50 owed` would come back quoted. `test/xlsxRoundTrip.test.js` runs the
  whole pipeline — write the workbook, read it back the way the browser does, parse it — and asserts
  both halves at once: the file stays inert to open, and the data comes back as it went in. The
  contributions template (`GET /api/contributions/bulk/template` + `POST /bulk`) is deliberately
  API-only: the bulk weekly grid it was written for was retired in favour of logging member by
  member, and it is kept for a scripted one-off backfill. Every other workbook — statements, fines,
  performance, monthly, weekly reconciliation, audit trail — is a report to read, to hand to a
  committee or to give an auditor. None of them is disguised as an import format.
- **The attendance register a meeting is signed on.** `GET
  /api/members/attendance-register[?date=YYYY-MM-DD]` is the register the office carries to a meeting,
  behind `Members → Attendance register`: A4 portrait, **the members on the roll only, down the
  alphabet**, with No. / Name / ID no. / Phone and a ruled line under *Signature*, the meeting's date,
  the group cycle's week for that day and a ruled gap for the venue, then `Members present: ___ of N`
  and a signing line for the Secretary, the Chairperson and the Treasurer
  (`utils/attendanceRegisterPdf`). It is a page of its own
  rather than a filter on the workbook export beside it (`GET /api/members/export`, which stays the
  office's spreadsheet): the register answers one question — is this the person in front of me — so no
  money, family or notes are read for it. It **does carry the ID**, because at a meeting the register is
  checked against the member's card — so it is behind the register's three roles (the secretary gets
  a 403) and its own letterhead says *Office copy - contains ID numbers*. A member with a blank ID, or
  a note like "not yet issued", still gets a row printing what the office typed rather than being
  hidden. A day that does not exist (`31 April`) answers 400 instead of being rolled into May, and a
  long roster repeats the column headings on each page and numbers every page.
- **Who is on that register, and who is not.** Three things decide it: `active` — a man who has resigned is
  not expected at the meeting, and the workbook still accounts for him — `Member.attendanceRoll`,
  which is on for everyone by default, and `Member.attendanceRollLast`, which moves a line to the foot
  of the register. Turning the roll off takes a member's line off the register **without resigning him**: his
  contributions, his fines and what the group holds for him are left exactly as they are, he simply has
  no line to sign, which is what a roll kept to a fixed list needs. `npm run members:roll --
  --off "Erick Njogu"` shows what it would do and `--apply` does it; `--on` puts a member back. Names
  are matched case- and space-insensitively as stored, and one name that is not on the books refuses
  the whole run. The rows come down the alphabet, because that is how the office reads its own book,
  and then whoever is marked `attendanceRollLast` — the client's register signs off under one name, so
  `npm run members:roll -- --last "Isaiah Maina" --apply` keeps that line last on the page (`--not-last`
  puts it back in the alphabet). A member with no register number is simply filed by his name.
- **Public lookup — your own record, nobody else's:** exact ID match only, `POST /api/public/lookup`
  (the ID and the phone number travel in the body, never in a URL), behind four limits — see *The
  members' gate* below — returning the member's masked phone, member-since date, what he holds
  today with the four figures it is made of, the rows he has logged since the cycle opened,
  pledges by type, fines (pending + settled) and the weekly schedule. Never returns internal ids
  or admin metadata. There is deliberately **no public member directory**: a member's record is
  opened by proving his own ID, never by browsing a list of names, balances and phone
  numbers. The home page carries group-wide totals only (`GET /api/public/overview` — chama name,
  membership size, raised by fund, fund balances), which hold no per-member data at all. The same
  response carries the group's identity for that page: its **logo** (Settings, uploaded to
  Cloudinary like a member photo) and its **vision and mission**, which default to Chapter 2 of the
  published constitution — clauses 2.1 and 2.2 — unless an admin rewrites either in Settings
  (`utils/groupIdentity`). Those two clauses are resolved on the server precisely because the rest
  of the constitution stays behind the ID gate; a group's vision and mission are meant to be read
  by anyone, its rules are not.
- **The members' page has a shape, and the record comes first.** `/` is three bands, in the order the
  questions get asked: **who this is** (the group's mark and name), **where he stands**, and **what
  happened**. A successful lookup stands the hero down to one line — *Record open · Member № 12345 ·
  ID •••••678*, with **Check another ID** — rather than leaving a 3rem headline and a form card
  filling the first screen while the member's own record began below the fold. The passbook is a
  dashboard from `xl`: the position card (**money held**, the sum behind that figure, and what he
  owes), his details and his statement downloads form a 21rem rail, and the ledger — with the fines
  and the week-by-week schedule beneath it — takes the main column at twice the rail's width, because
  a ledger is the one thing on the page that wants horizontal room. On a phone there is no rail, so
  the position card comes first, directly under his name, because *"how much do I have, and am I
  behind?"* is why most members open the page at all. The card that answers it is built by
  `frontend/src/utils/passbookPosition.js`, asserted in `frontend/test/passbookPosition.test.js`,
  so it cannot say "money held" while showing a different question's figure. The group's own totals
  are the last band, behind their own rule and heading (*The group's figures*) — public information,
  marked as something other than the member's record instead of one more identical card in the same
  stack.

- **Chama documents, minutes and the constitution (ID-gated):** title deeds, certificates and
  other group records are uploaded from `/admin/documents` (PDF, Word/Excel, or a photo, up to
  8 MB) and minutes are written at `/admin/minutes`. Both are stored in MongoDB itself —
  Render/Railway disks are ephemeral, so a file written to disk would not survive a deploy or a
  backup. Members open those, and the constitution, on the public page only after entering the
  ID recorded for them. The ID is spent once, at `POST /api/public/records/unlock` (or at the lookup),
  and what comes back is a one-hour **member pass** sent in an `X-Member-Token` header to
  `GET /api/public/documents`, `…/documents/:id/file`, `GET /api/public/minutes`, `…/minutes/:id` and
  `GET /api/public/constitution` (30 requests/minute/IP) — none of them takes an ID any more.
  A `q` on the minutes list searches the whole of every published minute — see
  *Searching the minutes* below.
  An upload or a minute can be marked hidden from members to keep it admin-only; removals are soft
  deletes, like every other record. The ID is the only credential — anyone who knows a member's ID
  can open the members' area, so treat it as group-visible material, not private documents. It is
  also a short number, which is why the rate limits here are the tight ones they are.
- **The constitution is served, not bundled:** the published edition lives in
  `backend/src/data/constitution.js` and reaches the browser only through the ID-gated
  endpoint above, so the members-only gate is real rather than cosmetic — a reader that shipped
  the text inside the app bundle would leave it one devtools download away for anybody who never
  signed in. The page (`/constitution`) has no public link and asks for an ID itself when
  opened directly; arriving from the members' area it opens straight onto the document, since the
  ID was just proved there.
- **Member profile photos:** uploaded from the member form (`POST /api/uploads/member-photo`,
  image-only, 5 MB) and stored on Cloudinary, cropped square around the face at 512px. The
  publicId is saved with the member so a replaced photo's old asset is deleted rather than
  orphaned. Without `CLOUDINARY_*` configured, the picker reports that uploads aren't set up and
  everything else keeps working.
- **The group's logo:** uploaded from Admin → Chama identity (`POST /api/uploads/chama-logo` — the
  same proxied Cloudinary path, admin-only because the logo is a Settings field, not a member
  field). It is stored in its own folder and never face-cropped, and the page falls back to the mark
  the app ships (`public/icon.svg`) while Settings holds no URL.
- **The credit line:** one line sits at the foot of every screen a member or an officer can reach —
  the members' page, the sign-in card, the constitution's footer, and every admin page (it lives in
  `AdminLayout`, so each role's screens carry it from one place rather than from per-page copies).
  It reads *Created and managed by GlimmerInk Creations* and links to `glimmerink.co.ke` in a new
  tab, so nobody loses the ID he has just typed (`components/shared/CreditLine.jsx`).
- **Email reminders:** `/admin/reminders` lists every member who is behind on the weekly
  contribution or has unpaid fines, computed from the same cycle engine the member's own page
  shows (`computeMemberLedger`), so a reminder can never quote a week number or an amount the
  member isn't seeing himself (`POST /api/notifications/reminders` sends). A week still in
  progress is never counted as late, and the cycle only reaches back as far as week 92, so
  nobody is emailed about unreconcilable history. Sending needs a mail configuration — `SMTP_*`
  + `MAIL_FROM`, or `MAIL_API_PROVIDER` + `MAIL_API_KEY` + `MAIL_FROM` for the HTTPS road;
  without one the page says so and the API returns a 503 with the same explanation. A batch is
  sent one member at a time and can take a minute or more, so it runs under its own 120-second
  ceiling rather than the client's 20-second default; the connection (or the API key) is proved
  once before the first message, so an unreachable provider costs one wait rather than one per
  member — and its refusal is reported in the provider's own words, on the screen and in the log,
  before anybody is emailed. Every send — or its failure, with the provider's code in it — leaves
  a line in the request log as it happens.
  `MAIL_FROM` must contain an address — `Name <chama@example.com>`, or the bare address — and a
  display name on its own is refused here, before anything is sent, rather than by the provider
  with "valid sender email required". Every send is audit-logged, members can be opted out
  individually (`emailNotifications`), and a member with no address is listed as un-emailable
  rather than silently skipped.
  **A member is not emailed endlessly.** Each member has a weekly budget —
  `reminderMaxPerWeek` in Settings, 1 by default, 0 for no limit — counted over the group's own
  week (Friday → Thursday) from the audit entry every send already writes (`utils/reminderLog`),
  so nothing resets on a Friday and a member emailed before this existed is still counted. The
  reminders screen shows "already emailed once this week" on the row and refuses the tick until
  somebody deliberately overrules it for that batch ("Send anyway…", off by default, recorded in
  the audit entry); the weekly sweep leaves those members out and its report says how many of the
  people who are behind have already had theirs, so a quiet Sunday cannot be misread as a Sunday
  with nothing to do. The two fine emails are never counted — they record something that happened
  to the member rather than nudging him about it. `GET /api/notifications/history` answers the
  other half of the same question: who has actually been emailed, about what, when and by whom,
  read from those same audit entries, so it can never report a message that did not go.
  **And nobody holding enough money is told he is behind.** A member who brought a hundred
  thousand shillings into the cycle and then missed a Thursday is behind on the week-by-week count
  and by that count alone, so `Settings.reminderMoneyLimit` (114,600 measured in week 92 by
  default, 0 for off) is a line in *money*: at or above it, his closed weeks stop being something
  he is written to about — his unpaid fines still are, and his own passbook still reports the week,
  because that is his record. The line **moves with the cycle**: `weeklyAmount` is added every week
  after the week it was measured in (114,600 in week 92, 116,100 in week 93, 117,600 in week 94,
  …), because what it is compared against is what the group expected a member to have put in by
  then — a frozen figure would stop excluding anybody within a fortnight. It is compared against
  the money the group is actually holding for him (`ledger.money`, carried in + paid in − tea) —
  and **that figure begins with what he carried into the cycle**, so every query that loads members
  for the reminders path has to ask for `openingBalance`: a projection that leaves it out reads
  every member as having carried in nothing, which silently turns the line into "chase everybody"
  and emails the members who are furthest ahead. `computeMemberDues` therefore reads the field
  itself when a caller's projection has forgotten it, rather than trusting the projection (the
  reminders list, the send and the sweep all select it, so the extra read only ever happens for a
  caller that would otherwise be wrong). The decision is the pure `coveredByBalance` in
  `utils/reminderLimit`, the reminders screen says how
  many names the line took off the list and why, and the weekly sweep names them in its report
  rather than reporting a smaller number than the ledger holds. A member the line covers cannot be
  emailed from the screen either: the send is skipped with the reason on the row, and the response
  counts those skips separately (`skippedByMoneyLimit`).
- **Fund spending, and the fines that email themselves:** `/admin/finance/expenses` (admins, the
  treasurer and the super admin) is where money leaves the funds. An expense carries the fund it
  came from, the amount, the date, what it was for, the voucher or receipt number it is backed by
  and a free-text note for an M-Pesa message — every write is audit-logged, and deleting one is a
  soft delete that returns the money to the fund and stays in the trail. The source is either **a
  fund** (the pot the group collects into — the picker shows each one's balance, leads with the one
  holding most, and groups the funds nothing has been collected into yet) or **the group's total
  money**, for what the group buys as a whole like land: no fund is charged, no member's own balance
  moves, and it comes straight off what the group holds. Spending is deducted from
  the all-time contribution total the moment it is saved (`utils/moneyPosition`, shared with the
  reports summary, so the screen and `GET /api/reports/summary` can never disagree); a fund flagged
  `isRecoverable` is a loan, so its payouts are listed but not deducted — that money is still owed
  back. `GET /api/expenses/summary` is the screen's data, and `GET /api/expenses/export?format=pdf|xlsx`
  is the same record as a document. Spending is deducted from **the fund it came from, the group's
  total fund, and the group's all-time total** — the funds are added up into one figure
  (`moneyPosition.groupFund`: what came in, less what was spent, less what is out on loan and owed
  back), so "what does the fund hold?" is answered with the spending already off it, on the spending
  screen, under the reports totals and in both documents. Separately, a fine writes two emails on its own — one to the
  member when it is issued, one when money clears it (including a contribution that pays it down under
  `autoSettleFines`) — off the same fine records the screens show. Neither can fail the write that
  caused it, both are skipped for a member with no address or `emailNotifications: false`, and
  `FINE_EMAILS=off` switches them off for a deployment.
- **Member records:** each member carries an email address, a profile photo, a next of kin
  (name, relationship, phone, email) and an email-reminders switch. Next of kin and notes stay
  on the admin side; only the photo and public passbook fields are exposed publicly.
- **Backups** include document files, base64-encoded (`{$binary: "…"}`) rather than as raw
  byte arrays, so a backup of a 5 MB scan stays a sane size. Member photos are *not* in the
  backup (they live on Cloudinary) — the photo URL is, so a restore re-links them.
- **Soft delete only:** members and contributions are never hard-deleted. Every
  create/edit/delete writes an audit log entry with full before/after snapshots
  (Oversight → Audit trail, `/admin/audit`).
- **CSV import:** columns `name, phone, regNumber (optional), nationalId (optional), notes
  (optional)`, plus the rest of the admission form when the sheet carries it. Duplicate
  phones are skipped and reported, never overwritten — and so is an ID another member already
  holds, since the ID is how a member opens his own record. A sheet of IDs is the quickest way to
  fill the register in for members who have none yet.
- **CSV export:** members and full contribution register, UTF-8 with BOM so Excel opens them
  correctly.

### Loans

Simple loans to members: one amount lent, one **flat** interest rate charged once on it (not per month),
repaid in equal monthly instalments from the day it was lent (`utils/loanMath`, pure and tested to the
cent). There are no guarantors.

- **A loan does not have a ledger of its own.** The books already know how to hold money that is out on
  loan: a fund flagged `isRecoverable` has its payouts counted as *owed back*, not *spent*. So lending
  records an ordinary expense from that fund (`Loan.expenseId`), and each repayment gives principal back
  by **reducing that expense** and records only the **interest** as income (a contribution into the loan
  fund from the borrower). Every figure the group already reads — the fund's balance, what is out on loan,
  what the group holds — stays right without knowing loans exist. (Booking a repayment as a contribution
  would count the principal twice in what the group holds; `test/integration/loans.test.js` checks the
  figures at every step.)
- **A repayment is split in the proportion the loan was priced in**, worked from the running total paid, so
  however the borrower pays — in full instalments, odd amounts, all at once — principal and interest add up
  to exactly what was lent and exactly what was charged. Each repayment records its split. Paying more
  than is owed is refused with the figure.
- **Instalments are counted off in order from what has been paid in total.** A loan is *behind* when an
  instalment has fallen due (East African time) and the total paid does not cover it; the screen, the
  member's page and the Control Room say by how much and for how many days.
- **The loan fund is a decision about the books, so it is the admin's.** Flagging a fund as a loan fund
  changes how money *already* paid out of it is counted (spent → owed back), which raises what the group
  is shown as holding. The screen shows how much that is and asks for confirmation; nothing changes
  without it, and the change is in the audit trail.
- **A loan's expense is the loan's to change.** Editing or deleting it from Expenses is refused (`LOAN_EXPENSE`);
  record a repayment, take the last one back, or cancel the loan instead. Only the *latest* repayment can
  be taken back (each split is worked from the total before it); a loan with no repayments can be
  cancelled, with a reason, and the books forget it.
- **The same rules as other money.** Lending and repaying go through the closed-books lock and the overdraw
  check (lending more than the fund holds needs the tick), the spending limit applies to the amount lent
  (needs the approving minute above it), every step is in the audit trail, and a member with a loan out
  cannot be resigned without writing down what became of it.

### Spending limit

Settings → *Spending limit* (0 = off, the default). Above it, an expense — and a loan — must say which
minute approved it, in its own **Approved in** box (separate from the voucher number). Asked for only
above the limit, on create and when a correction raises an amount past it; shown on the list and in the
workbook. It does not decide whether the approval was real; it makes sure somebody wrote down which one
it was, so it can be found in the minutes.

### Numbered receipts

Every payment is acknowledged with a numbered receipt — `R-00001`, `R-00002`, … — and the number is
minted where the payment is written, inside its transaction, by an atomic counter (`utils/receiptNumber`).
It is never re-used and never reissued: an edit to the amount keeps it, and a payment that is taken back
out leaves a gap in the book rather than handing the same number to different money. A gap can be
explained; two receipts with one number cannot.

A numbered receipt always has a filed page beside it. That holds on **every** path money comes in by, and
it is the rule this implementation is held to on every group's installation:

| how the money arrived | receipt | statement |
| --- | --- | --- |
| a payment logged at the counter or in the member panel | one, filed, the statement emailed | one, filed |
| a week collected for the whole group (`POST /api/ledger/collect-week`) | one per row — weekly and tea are two payments | none: thirty-two statements in one request would hold the screen and email thirty-two people who did not ask |
| a batch typed into the logging grid (`POST /api/contributions/bulk`) | one per cell | none, same reason |
| the interest booked by a loan repayment | one | none: the repayment is the event, not a fresh whole statement |
| the pages filed for payments that predate receipts (`npm run receipts:backfill`) | one per payment | none, and no email |

Receipts are best-effort on all of these: the money is committed first, so a page that cannot be drawn
comes back as `{ issued, failed }` (or `receipts: { issued, failed }`) and a line in the request log — it
never fails the request that took the money.

**Undo takes the receipt with it.** Deleting a payment (`DELETE /api/contributions/:id`, which answers
`{ ok: true, receiptsRemoved }`), cancelling a collected week (`DELETE /api/ledger/collect-week`, which
answers `{ removed, receiptsRemoved }`) and taking back a loan repayment all delete the receipt rows for
the money being reversed. The number stays spent. A register that still shows a receipt for money the
books have given back is worse than a gap in the sequence: a member could come back holding it and be
told he never paid.

**Books that predate receipts.** `npm run receipts:backfill` (dry run by default, `--apply` to write) does
the two jobs the arrival of receipts leaves behind: it numbers the payments that have none, oldest first
by payment date so the book reads like a book, and it files the page for payments that were numbered but
never had one filed. It never renumbers a payment that already has a number — somebody may be holding
that paper — so if a payment older than the newest number on the books turns up afterwards, it stops the
numbering and says so, in the dry run as well as the real one (`--apply --force` numbers them after the
existing ones instead, which is honest but reads out of date order). A payment that is *newer* than
every number already handed out — the ordinary case of one more week logged after the sweep — is simply
numbered, with no decision to make. A refusal stops the numbering only: the pages for
payments that already carry a number are filed anyway, because a number with nothing behind it is the
gap the command exists to close, and how the old payments are numbered is a separate decision. Soft-deleted
payments are left alone. Running it twice changes nothing the second time. It reads
the group's own Settings and its own counter, so it is the same command on this group's books and on the
next group's, which starts at `R-00001` on its first payment. The pages it files are dated the day the
money came in, carry no name in the "received by" line, and are credited on the audit trail to the
account that owns the system.

It is meant to be run once, from a laptop, against books that are being used — so a dropped connection
is not a dead end. Numbering a payment and filing its page are separate writes, each one safe to repeat
(a payment that has a number keeps it; a page already filed is not filed twice; a payment numbered just
before the line went down is what the next run looks for), so the command tries a dropped socket three
times, saying so, and if it still cannot get through it tells the operator to run the same command again
rather than leaving a half-finished register and a stack trace. Errors that are facts about the books — a
duplicate key, a validation failure — are not retried.

**When there is no terminal to run it from.** The same sweep is a super admin action in the Control Room
(Backups, restore and jobs → *Payments that predate receipts*), because the production host has no shell
and an office line is not a guarantee. `GET /api/superadmin/receipts/backfill` is the look — it writes
nothing and says what a run would do, refusal included — and `POST /api/superadmin/receipts/backfill` with
the super admin's password is the run, on the server, next to the database, in one request. It is the same
function underneath (`utils/receiptBackfill`), not a second implementation, so the button and the command
cannot do different things; the command remains the better way when there is a terminal open, because it can
be read line by line before anything is written. Two differences: the pages it files are credited on the
audit trail to the super admin who pressed it rather than to the account that owns the system, and a second
press while a run is in flight is refused rather than run twice. The numbering write only ever lands on a
payment that still has no number, so two runs cannot mint two numbers for one payment — the second number
is spent and shows as a gap, which is the one thing a book can explain.

### Emailed statements

*Email statement* on a member's page sends **his own copy** of his statement (the one his passbook
downloads) as a PDF attachment, for the period chosen beside it, to the address on his record. It is held
back when there is no usable address or he has switched emails off, capped at three a day per member, and
every send is in the audit trail. The same renderer as the download makes the PDF, so what is mailed is what
the office would hand over. Attachments work on SMTP and on all three mail APIs.

### Server errors

Every 5xx and every crash is recorded (`ServerError`, kept 30 days), grouped by what it was and where
(`/api/members/:id/ledger` is one route, whichever member), counted, and the super admin is **emailed once
per distinct error per six hours** (inside the existing alert budget; `SECURITY_ALERTS=off` silences it).
The Control Room lists them. No third-party service and no new dependency. It cannot see a server that is
down or asleep. (An uptime monitor on `GET /api/health` would, but it also keeps a free instance awake and
spends its monthly hours; see *Running on Render's free tier*.)

### Running on Render's free tier

A free instance has two properties that matter here: its disk is **wiped on every deploy and restart**,
and it **sleeps when idle**. It also has a fixed number of running hours a month. The group's decision is
**not to keep it awake with outside timers**: a pinger on `/api/health` every few minutes holds the
instance up around the clock, spends the month's hours in a few weeks, and the service is then switched
off until the month turns. So no timer is set up, and that has consequences worth knowing:

1. **Off-server backups still work.** With the Cloudinary variables set (they already are, for photos),
   each backup is also gzipped and stored privately in Cloudinary (`BACKUP_OFFSITE`, default on), the
   newest 14 kept. The Control Room lists them, downloads one (through the API; the storage is private)
   and restores from it (the compressed file is read as it is). It says so loudly when the copy is
   missing, failed, or older than three days. The free plan limits one file to about 10 MB compressed;
   when the database outgrows that the Control Room names it.
2. **The 02:00 backup runs the first time the app is opened after 02:00, or at 02:00 if it is awake.**
   The jobs run on a timer inside the app, and a sleeping app has no timer: at 02:00 there was nothing
   to run them. So the app catches up as it starts — alongside the first page it serves, it runs
   whatever was due and missed (`runMissedJobs`, the same catch-up the address below uses). The backup
   and the late-contribution fines are therefore made up the first time somebody opens the system that
   day, and the Control Room shows the run marked `catch-up`. Take the backup by hand too after any day
   the office has recorded money, and before anything risky (a restore, a clear, a merge): Control Room
   → Backups → *Run now* on `nightly-backup` (it makes the copy and sends it off the server in one go).
   The Control Room's warning that the newest off-server copy is more than three days old is the
   reminder.
3. **The catch-up happens by itself; the address is for keeping the clock exact.** `GET /api/cron/tick`
   runs any job that was due in the last day and a half and did not run, and it needs `JOBS_CRON_TOKEN`.
   The app already asks the same question when it starts, so leaving that variable unset is fine. Set it
   only if a spare machine the group already runs can call the address once a day — worth it for the
   weekly jobs, whose window is a day and a half: a Saturday audit check missed while the app slept all
   weekend is not made up on Monday, and an outside call at 02:00 would have run it.
4. A free MongoDB Atlas cluster has no backups of its own, so the off-server copy above is the group's only
   protection against losing the database. Download one now and then too (Control Room → Backups).

### The Control Room

The super admin's one screen for seeing the whole system and putting it right (`/admin/control`,
`backend/src/routes/superAdminRoutes.js`). It is mounted behind `requireAuth` **and**
`requireRole('super_admin')` as a whole, so a route added to that file is protected before it is
written; `backend/test/superAdmin.test.js` fails if any `/api/superadmin` route is found without it.

- **Sessions.** An account's last sign-in, address and last activity are booked as it happens
  (`User.lastLoginAt` and friends, written best-effort — a failed bookkeeping write never fails the
  sign-in). *Sign out* sets `sessionsRevokedAt`; *freeze* sets `frozenAt` and a reason; `requireAuth`
  checks both on **every request**, so either takes hold on the very next one, not when the token
  expires. A role change also ends the account's sessions.
- **Preview.** *See the app as the treasurer* mints a 30-minute token with a `viewAs` claim. It is
  honoured only when the real account behind it is a super admin, and only for reading: every write
  is refused before it reaches a controller (`preview_read_only`), the Control Room itself is
  unreachable from inside it, and the session never overrides a lock.
- **Maintenance mode.** `middleware/maintenance` refuses every write with a 503 (`maintenance`) for
  everyone but the super admin, with the message the super admin wrote. Sign-in and the password
  reset stay open — locking out sign-in would lock out the one person who has to switch it off. The
  members' constitution verdict is a write and stops too. `/api/auth/me` carries the banner text.
- **Closing the books.** `middleware/periodLock` sits in front of the money routes (contributions,
  ledger logs, collecting or undoing a week, expenses, voiding a fine). Money dated on or before the
  closing day answers 423 (`period_locked`). The super admin can go through with a written reason
  (`X-Override-Reason`, at least five characters, honoured for no one else and never in a preview);
  the pass is written to the audit trail as its own entry before the change it allowed. The browser
  asks for the reason in a dialog and repeats the same request once.
- **Switches** (`Settings.membersAreaEnabled`, `fineEmailsEnabled`, `reminderEmailsEnabled`,
  `constitutionVotingEnabled`): all on by default, so deploying this changes nothing. Each lives in
  the database, not an environment variable, so it is flipped without a redeploy. The fine-email
  switch sits beside `FINE_EMAILS`; either one off stops the email.
- **Restore** reads a backup file in two steps — look (nothing is written; it says what is in the file
  and what would be added or replaced), then restore, which needs maintenance mode, the password and
  the word `RESTORE`, writes a safety copy first (and writes nothing if that fails), and only ever
  adds and replaces — it never empties a collection. The destructive `--replace` restore stays on the
  command line. The reading and writing is `utils/restore.js`, shared with `npm run restore:backup`.
- **Payments that predate receipts.** The same sweep as `npm run receipts:backfill` (see *Receipts*),
  for a host with no shell: look first (writes nothing, refusal included), then run with the password.
  It is the same function underneath (`utils/receiptBackfill`), and the numbers it gives out are never
  renumbered. The pages it files are credited to the super admin who pressed it.
- **Danger zone.** *Clear the rehearsal's money* marks contributions, expenses and fines deleted (the
  system never hard-deletes money) and clears the fine debits left on members; it keeps members,
  accounts, settings, funds and opening balances. Maintenance mode, the password, the phrase
  `RESET REHEARSAL DATA` and a successful safety copy are all required.
- **Merging two members** moves contributions, fines, the opening balance (added), fine debits and
  constitution verdicts onto the record kept, and retires the duplicate with a note saying where it
  went. Nothing is deleted. A verdict is permanent, so one that would collide with a chapter the kept
  record already voted on stays on the duplicate, and the preview says so.
- **Reviews of audit entries** live in their own collection (`AuditReview`), never on the entry: the
  trail is hash-chained, and a note about an entry must not be able to touch the chain.
- **Where it stops.** The Control Room does not duplicate Audit → Oversight (the officers' table,
  failed sign-ins and passbook tries, account posture, the chain check); it counts them and links
  there. Changing the week cycle or anyone's opening balance stays on Finance → Setup, deliberately.

### The members' gate

The ID number is the key to a member's own record, so the two places it is spent — the passbook
lookup and the records unlock — are the most guarded endpoints in the API.

- **Four limits, each closing a way round the others** (`middleware/rateLimiter.js`, `gateGuard`):
  a per-address volume ceiling; per address, *failures only*; per address and ID, failures only; and
  per ID from *any* address, failures only. Successful requests are not counted, so a member who
  opens his passbook and downloads two statements has used none of his budget — the old single limit
  of 5 requests a minute counted all three and shared them with everyone on his connection (an
  office, or a mobile carrier's shared address). Addresses are counted per IPv6 /64, not per
  address. The per-ID limit is what stops a phone number being ground down from many addresses at
  once; the price is that someone can lock a member out for 15 minutes by failing on purpose.
- **The ID is spent once.** The lookup and the records unlock hand back a signed one-hour pass
  (`utils/memberToken.js`) sent in `X-Member-Token`. It cannot be used as an office session or the
  other way round, it is re-checked against the register on every use (a member who leaves loses
  it at once), and it remembers whether the phone number was proved — the statements need that
  whenever the group's phone check is on.
- **One answer for every wrong try.** With the phone check on, an ID nobody holds, an ID held by two
  people, a wrong phone and a missing phone all get the same status and the same words
  (`publicAccess.js`). The lookup form reads `passbookPhoneCheck` from the public overview and asks
  for both fields at once.
- **Contacts need the phone.** An ID alone opens the passbook but not the member's email or next of
  kin (`contactsHeld`); those come with the phone number.
- **Nothing is stored by a browser.** Everything under `/api/public` except the group totals is
  `Cache-Control: no-store`.
- **Failed tries are recorded** (`models/SecurityEvent.js`, 90 days) with a one-way tag of the ID,
  never the number, and shown to the super admin under Audit → Oversight. Five wrong phones on one
  real member's passbook, or ten failed tries from one address, email the super admin
  (`SECURITY_ALERTS=off` silences it).
- **The disciplinary officer** gets neither the ID nor the whole phone number from
  `GET /api/members` (the phone is masked), and cannot search them by fragment.

Tests: `test/integration/memberGate.test.js` (the limits, IPv6, the per-ID lock, the pass, the cache
headers, the disciplinary view), `passbookPhone.test.js`.

## Deploying

This is a monorepo (`frontend/` + `backend/` at the root) — both hosts need to be told which
subfolder to build. The live site is **https://wazomojashg.co.ke**, served by Netlify; the API is
on its own host (Render/Railway).

### Frontend → Netlify

`netlify.toml` at the repo root already sets base directory `frontend`, build command
`npm run build`, publish directory `dist`, Node 20, the SPA fallback (`/* → /index.html`, 200) so
client-side routes like `/admin/dashboard` or `/member/:id` don't 404 on refresh, cache rules
(fingerprinted `/assets/*` for a year, `index.html` always revalidated) and security headers.
`frontend/public/_redirects` carries the SPA rule as a backup, since Vite copies anything in
`public/` straight into `dist/`.

Go-live steps for the domain:

1. **Registrar** (where `wazomojashg.co.ke` was bought): set the nameservers to the four Netlify
   shows under **Domain management → Netlify DNS** (they look like `dns1.p05.nsone.net`). Copy all
   four; the zone is managed by Netlify, so no A/CNAME records are needed for the apex. `.co.ke`
   delegation usually lands within a few hours, but give it a full day before worrying.
2. **Netlify → Domain management:** add `wazomojashg.co.ke`, and add `www.wazomojashg.co.ke` as a
   domain alias as well. Whichever one is marked **primary** is served; Netlify 301s the other to
   it, so there is one origin rather than two.
3. **Wait for "Netlify DNS verified", then provision the certificate** (Let's Encrypt, automatic).
   If it says the certificate is waiting on DNS, click **Verify DNS configuration**, then
   **Provision certificate**.
4. **Environment variables** (Site configuration → Environment variables): set
   `VITE_API_URL` to the API's address, e.g. `https://api.wazomojashg.co.ke` or the host's own
   `https://<service>.onrender.com`. It is baked in at build time, so after changing it run
   **Deploys → Trigger deploy → Clear cache and deploy site**.
5. Keep the free `<site>.netlify.app` address working — it is handy for a preview before the
   domain is live.

### Backend → Render / Railway

Root `backend/`, start `npm start`, health check `/api/health`. Set every variable from
`.env.example`; at minimum `MONGO_URI`, `JWT_SECRET`, `NODE_ENV=production` and `FRONTEND_URL`.
`trust proxy` is already enabled so per-IP rate limiting works behind their proxies.

`FRONTEND_URL` is the CORS allow-list, and it takes a **comma-separated list** — list every
origin the app is opened from, because a member who opens the site on `www.` while the API only
allows the apex would see every request fail:

```
FRONTEND_URL=https://wazomojashg.co.ke,https://www.wazomojashg.co.ke,https://<site>.netlify.app
```

**Optional custom API domain:** in **Netlify DNS** add a CNAME `api → <service>.onrender.com`, then
add `api.wazomojashg.co.ke` as a custom domain on the backend host so it issues its own
certificate for it. That keeps the API address on the group's own domain (and out of the frontend
bundle as a foreign-looking URL).

### After the first deploy

- Sign in as the super admin, check **Settings → chama name** reads `WAZO MOJA SELF-HELP GROUP`.
- Email and Cloudinary keep working only if their variables are set on the host too (the mail
  configuration and the `CLOUDINARY_*` trio) — on the server they are silently disabled otherwise.
  The values being present is not the same as the host being able to reach the provider, so the
  first batch sent after a change is the check: a refusal appears on the screen in the provider's
  own words, before a single member is emailed.
- **Two host-side traps, both met for real.** `connect ENETUNREACH ...:587` is the host having no
  route to the provider's IPv6 address — the API resolves `SMTP_HOST` to IPv4 itself before
  handing it to nodemailer, which picks an address family at random and counts IPv6 as usable
  whenever a local interface carries an IPv6 address, true in a container with no route to one.
  Then `ETIMEDOUT: Connection timeout` on that IPv4 address means the port itself is dropped, and
  that is the host's policy, not the app's: **Render's Free instances "can't send outbound
  network traffic on ports 25, 465, or 587"**, their own words, which is why the group's Gmail
  account could not send from one at all. Ways out, cheapest first: a transactional provider
  offering SMTP on **port 2525** (Brevo, Mailgun, Mailjet, Postmark, SendGrid — no code change,
  just `SMTP_HOST`/`SMTP_PORT` and a verified sender); a provider's **HTTPS mail API** on 443
  (`MAIL_API_PROVIDER` + `MAIL_API_KEY`, one of `brevo`, `resend`, `sendgrid` — implemented, and
  the only one of the three that no port policy can close, which makes it the road to use on a
  free host); or a **paid Render instance**, which is what the limitation is documented as
  belonging to. Whichever is chosen, the first batch after the change is the check: it proves the
  connection, or asks the provider whether the key is real, before it sends anybody anything — and
  a refusal names the provider's own reason on the screen. This deployment took the middle one —
  Brevo's API over HTTPS, with the group's own address verified as the sender there — and
  reminders have sent from it since.
- **Sending from a machine, when the host cannot.** A deployment whose host blocks 465/587 and has
  no relay configured yet can still send from any machine whose network opens those ports — the
  office PC, where the credentials already live in `backend/.env`:

  ```
  cd backend
  npm run job:reminders                              # report only: who is behind, who is reachable
  $env:REMINDER_SWEEP_SEND='true'; npm run job:reminders   # now it emails them and audit-logs each
  ```

  It runs the same `executeJob` → `runReminderJob` → `deliverReminders` path the timer runs, so the
  message and the figures are the ones the screen would send. Three things to keep straight: the
  job writes to whatever `MONGO_URI` `backend/.env` holds, so read the report before enabling
  sending; it emails **everyone** reachable who is behind rather than a hand-picked list, and the
  optional extra line is empty (a chosen few is what the screen is for, which needs the API
  reachable); and `REMINDER_SWEEP_SEND` should stay **off on a host that cannot send**, so its
  weekly sweep keeps working out and reporting who is behind instead of recording a failure it
  cannot avoid. On a host that can send — the API road above — switching it on is what makes the
  reminders automatic, every Sunday at 18:00 EAT. If it answers `Skipped: … lease`, the host holds
  the job lock: add `--force`.
- Open a member's passbook from a phone on mobile data (not the office Wi-Fi) to confirm the
  public lookup and the gated PDF/Excel work over the real domain.

## Environment variables (backend)

| Variable | Purpose |
| --- | --- |
| `PORT` | API port (default 5000) |
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | 32+ random characters — the server refuses to start without it |
| `JWT_EXPIRES_IN` | Token lifetime, default `8h`. A password change ends every existing session immediately, so this is a ceiling rather than a promise |
| `FRONTEND_URL` | Allowed CORS origins — one, or several separated by commas. **Required in production**: without it every request from the live site is refused, so the server refuses to start instead of failing quietly |
| `GATE_WINDOW_MS` | Window for the members' gate failure limits (default 900000, 15 minutes) |
| `GATE_SPRAY_MAX` | Failed tries per address per window (default 20) |
| `GATE_ATTEMPT_MAX` | Failed tries per address **and** ID per window (default 8) |
| `GATE_TARGET_MAX` | Failed tries on one ID, from anywhere, per window, before it locks (default 15) |
| `PUBLIC_CEILING_MAX` | Requests a minute per address at the gate, any outcome (default 120) |
| `SECURITY_ALERTS` | `off` stops the super admin's alert emails (default on) |
| `LOGIN_RATE_LIMIT_WINDOW_MS` · `LOGIN_RATE_LIMIT_MAX` | Sign-in budget per (address + email), default 5 per 15 minutes |
| `LOGIN_SPRAY_LIMIT_MAX` | Sign-in attempts per address regardless of email, default 30 per 15 minutes |
| `API_RATE_LIMIT_MAX` | Authenticated requests per minute per session, default 300 |
| `LOG_LEVEL` | `silent` switches the request log off; every other value logs one JSON line per request |
| `CLOUDINARY_URL` *or* `CLOUDINARY_CLOUD_NAME` + `CLOUDINARY_API_KEY` + `CLOUDINARY_API_SECRET` | Member profile photo storage |
| `CLOUDINARY_FOLDER` | Where photos are stored in the Cloudinary account (default `chama-system/members`) |
| `CLOUDINARY_BRANDING_FOLDER` | Where the group's logo is stored (default `chama-system/branding`) |
| `SMTP_HOST` · `SMTP_PORT` · `SMTP_USER` · `SMTP_PASS` · `SMTP_SECURE` | Outgoing mail for reminders |
| `MAIL_FROM` | Address reminders are sent as — required for sending to work at all |
| `MAIL_REPLY_TO` | Optional reply-to (e.g. the treasurer's own inbox) |
| `MAIL_API_PROVIDER` · `MAIL_API_KEY` | Send through a mail API over **HTTPS** instead of SMTP — `brevo`, `resend` or `sendgrid`. The road to use where the host blocks outbound 25/465/587 (Render's Free instances do), and the only one no port policy can close. A key here wins over `SMTP_HOST`; the key is checked before every batch |
| `TWO_FACTOR_RATE_LIMIT_MAX` | Code attempts per challenge, default 10 per 15 minutes |
| `JOBS_ENABLED` | `false` switches the scheduled jobs off. Safe to leave on with more than one instance — the lease in the database decides who runs |
| `JOB_BACKUP_SCHEDULE` · `JOB_AUDIT_SCHEDULE` · `JOB_REMINDER_SCHEDULE` | `daily@HH:MM` · `weekly@<day>@HH:MM` · `monthly@<day>@HH:MM`, in EAT. Defaults `daily@02:00`, `weekly@sat@04:00`, `weekly@sun@18:00` |
| `BACKUP_DIR` | Where the nightly backup is written (default `backend/data/backups`, gitignored). **Point this at a mounted volume on a host with an ephemeral disk** |
| `BACKUP_RETENTION` | How many backup files to keep, default 14 |
| `BACKUP_STALE_DAYS` | How many days may pass without a download before the weekly report says so, default 30 |
| `AUDIT_RETENTION_DAYS` | Blank or 0 keeps everything (the default). Only pre-chain entries are ever pruned automatically |
| `AUDIT_HEAD_EMAIL` | Where the weekly audit check sends the chain's head. Defaults to `MAIL_REPLY_TO`, then `MAIL_FROM` |
| `REMINDER_SWEEP_SEND` | `true` lets the weekly sweep actually email members who are behind. Off by default |
| `REMINDER_SWEEP_MAX` | Most members one sweep will email, default 200 |
| `FINE_EMAILS` | `off` stops the emails a fine sends on its own — the one that tells a member a fine has been recorded and the one that acknowledges his payment. On by default, because both are triggered by somebody recording or settling a fine, not by a schedule. Needs a mail configuration either way; a member with no address or with email reminders switched off is skipped |
| `BACKUP_OFFSITE` · `CLOUDINARY_BACKUP_FOLDER` · `OFFSITE_BACKUP_MAX_MB` · `OFFSITE_BACKUP_RETENTION` | Off-server copies of the nightly backup, in the same Cloudinary account as the photos. On whenever Cloudinary is configured (`off` to stop); folder default `chama-system/backups`; largest compressed file default 10 MB (the free plan's limit); newest 14 kept |
| `JOBS_CRON_TOKEN` | Secret for `GET /api/cron/tick` (header `X-Cron-Token`), an address an outside timer could call to run jobs a sleeping host missed. **Leave unset on Render's free tier** (the group does not run timers there: pinging spends the free hours); unset means the address does not exist. See *Running on Render's free tier* |
| `RESTORE_MAX_MB` | Largest backup file the Control Room's restore screen will take, default 50. A bigger one is restored from the command line (`npm run restore:backup`) |
| `SYSTEM_ACTOR_EMAIL` | Which account automatic writes are credited to in the audit trail. Defaults to the earliest super admin |
| `PDF_FONTS` | Set to `standard` to put every PDF back in the standard fonts. Normally unset: the documents are set in an embedded font (Liberation Sans, `src/assets/fonts`) so names like Wĩlson print as written. An emergency switch if a deploy ever makes a PDF unreadable; names with ĩ or ũ then print as i and u |

**Not an environment variable: how often one member may be emailed.** That is
`Settings.reminderMaxPerWeek` (1 by default, 0 for no limit), set from Settings → Reminders by an
admin or the super admin — because it is a decision the committee can change without a developer,
where `REMINDER_SWEEP_SEND` above is a deploy-time switch about whether the group emails anybody at
all.

## Environment variables (frontend)

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | The API's address. Baked in at build time; unset falls back to `http://localhost:5000`. See `frontend/.env.example` |

## Server behaviour worth knowing

**Sessions.** A JWT is signed with `JWT_SECRET` and verified against `HS256` only.
`PATCH /api/auth/me/password` and an admin password reset both stamp
`passwordChangedAt` on the account, and every token issued before that instant is
refused from then on — so "change the password" really does end the other sessions,
including a thief's. There is no logout endpoint on purpose: a JWT has no server-side
session to end, and an endpoint that pretended otherwise would be a lie in the API.

**One settings row.** `Settings` is identified by `key: 'main'`, which is unique.
Two concurrent cold starts used to be able to create two rows, and since that document
holds the week anchor and the amounts, a second row would mean two members' arrears
differing between requests. A database that predates the key has its existing row
adopted on first read.

**Money.** Amounts are Kenyan shillings held as numbers and rounded to two decimal
places at the model layer (`utils/money.js`), so no arithmetic path — including a
future one nobody has written yet — can store a figure that has drifted. The UI
collects whole shillings; two decimal places is the conservative choice, because
rounding to whole shillings would silently alter a figure somebody did type with
cents on it.

**Uploads.** The declared `Content-Type` is only used to decide which signature to
expect; the bytes decide what the file is (`middleware/uploadDocument.js`). SVG and
HTML are refused outright — both are markup wearing an image's content type — and
anything that is not a PDF or an image is served back as a download rather than
inline.

**Minutes.** Written through `sanitize-html` against the editor's own schema
(`utils/sanitizeHtml.js`), so a script cannot reach a member's page whatever client
posted it. The editor cannot produce anything outside that allowlist, so a legitimate
minute round-trips unchanged. An existing Word document is imported in the browser
(`utils/importDocx.js` — mammoth, reached with `import()` and warmed on the way to the
button, so the file dialog opens before the download finishes and the pick usually costs
nothing): a dialog closed without a file leaves the page exactly as it was, and what
comes back is put into the editor rather than only into the form state behind it.

**Searching the minutes.** The office's list (`/admin/minutes`) and the members' minutes
tab both search *every word of every minute* — the title, the body, and the date as the
office writes it (`21/05/2026`, `2026-05-21`, or just `2026`) — rather than filtering the
handful of rows already on the screen. That is the point: the minute somebody wants is
usually one from months back, and a minute's body is not in the list payload at all. The
candidates come from a regex over the stored HTML (`GET /api/minutes?q=…`,
`GET /api/public/minutes?q=…` with the member pass) and are then checked against the minute's own
text (`utils/minuteSearch.js`), so `href`, `li` and `strong` are never offered as words
somebody said in a meeting. A result opens with the sentence the word was found in, with
the term marked, and one search scans the newest hundred candidates — saying so when it
runs out of room rather than letting a truncated list read as the whole answer. A minute
withheld from members is still found by the office, and never by a member.

**The minutes screen.** The office's copy is two panels: the record on the left, the minute
being written or read on the right. The record is grouped by month — newest first, the year
in every heading, each month folded shut until it is asked for, and one control to open or
close the lot — because a flat list of years of meetings is a wall of dates and nobody
remembers the scroll position that held the May meeting. It asks for the newest hundred
minutes (`?limit=100`, the endpoint's own ceiling) rather than the twenty it used to be sent
by default, and says out loud when the office holds more than the screen is showing. The
figures are on the screen rather than left to be worked out: how many minutes the group has
on file sits above both panels — the one number that does not move while the list is
searched or a month is opened — the documents panel says how many it is holding (`100 of
140` when the office holds more than was loaded), and a search answers with how many
meetings the word was found in. A search does not
filter that panel: the answer takes the wide panel on the right, where a
snippet has room, and the term stays in the box so following a word through the next meeting
it was said in is one tap — `← Back to the search results`. On a phone the record's list
stands down while a search is running, so the answer comes directly under the search box
instead of below a year of months. Opening a minute does the same thing on a phone, and for
the same reason: the two panels are one column there, so the minute used to sit *below* every
month in the record — tapping a title highlighted a row and otherwise looked like it had done
nothing at all, and the minute itself was a screen of scrolling away. With a minute open the
whole record panel stands down (search box included), the panel comes to the top of the screen
by itself (`scroll-mt-20` clears the sticky phone header), and `← All minutes` on the panel is
the way back — guarded by the same unsaved-changes question as every other way out of a minute.
The one control needed *while writing* rides with the writer there: on a phone the Save row is
sticky above the tab bar (64px plus the home-indicator inset), because a 384px editor plus a
wrapping toolbar puts a plain row at its foot below the fold for the whole time somebody is
typing. Both columns carry `min-w-0`, and `.minute-editor` wraps long words and gives a pasted
table its own horizontal scroll (`components/minutes/minutes.css`) — a minute imported from
Word carries whatever Word put in it, and a wide table or a 900px image used to stretch the
whole page sideways on a phone, in the office's copy and the member's reader alike. The grouping itself is a plain module
(`utils/minuteGroups.js`, covered by `test/minuteGroups.test.js`), which is where the two
quiet mistakes live: a month key that sorts as a word, and a label built from the wrong
index.

**How many pages a minute is.** Every minute carries its own page count — A4 at 12pt with
one-inch margins, counted from the document itself (`utils/minutePages`) — which is the figure the
office bills by, and which tells a member on a phone whether he is opening a two-page note or a
fifty-page record before he spends his bundle. It is not an estimate of a page: the minute is laid
out at the group's own page size with pdfkit (the engine the statements and the fines reports are
already rendered with), and the count is the page range that layout reports — roughly 10-30ms a
minute, so it is worked out when the minute is *saved* and stored, never recomputed for a list of a
hundred. The Word copy the office downloads is set to the same page (A4, 12pt, one-inch margins,
Arial — metrically compatible with the face the counter measures), so the sheets on the printer and
the figure on the screen are the same document; that alignment is why the count is worth anything at
all, and it is what the `title` on the figure states. A minute saved before this existed shows no
figure rather than a wrong one, and `npm run minutes:count-pages` (dry run by default;
`--confirm-write` to save, `--all` to recount the lot) fills them in — on this library, 66 minutes
came to 147 pages. The number is counted, never derived from a word count, so a minute of bullet
lists and a minute of prose are both right.

**The audit trail** (`/admin/audit`, its own destination — it was a panel under the reports; admin and
super admin only). The
trail is read when something needs explaining, by whoever has to explain it, so it is not buried
under four cards of figures. Every entry arrives read by `utils/auditFlags.js`: put in one of four
categories (money, people, records, settings), and flagged when it is worth a second look — an amount
cut or raised, a contribution moved to another member or another fund, one re-dated, a member's phone
number or ID or carried-in balance changed, an account's role changed, a group-wide operation like a
ledger reset. A trail of four hundred ordinary edits says nothing without those flags, and a flag that
fires on every save says nothing either, so the watched fields are listed per entity and a change is
only reported where one of them moved. The screen filters by category, action, record type, who did
it, a date range and free text, with an "Unusual only" view and an `.xlsx` export of exactly the view
on screen (an "Unusual" sheet included). The API is `GET /api/audit` (+ `/api/audit/export`), append-only
like the collection behind it, newest-first off the index, and **the screen still only receives what it
prints** — the stored snapshots contain whole member records (national ID, family, next of kin), and
they are read to work out the flags and never sent. The counts say what they counted: they cover the
newest 2,000 matching entries rather than walking a collection that only ever grows.
`npm run audit:prune` is how the trail is trimmed to whatever retention the committee decides; the
prune records itself.

**Backups.** `GET /api/backup` is super-admin only, streamed a collection at a time
(the whole database with its document scans will not fit in memory twice on a small
instance), and written to the audit trail. `?slim=1` leaves the document bytes out —
that copy is for reading or emailing, not for restoring. The file is format version 2:
dates are written as `{$date: ISO}` and document bytes as `{$binary: base64}`, which is
what makes a restore faithful. **Any backup downloaded before 2026-09-18 is version 1
and cannot be trusted**: a bug turned every date in it into `{}`, so take a fresh one.
`npm run restore:backup` reads version 2 back, reporting what it will write before it
writes it, and refusing the live database unless it is told twice. The full file is the
database as it stands, password hashes included, because that is what makes it
restorable: treat it the way the register itself is treated.

`GET /api/backup/status` is what the Backup panel prints around the button, and it exists to keep
two things apart that both look like "we have a backup": when a copy last left the machine, and
what is merely sitting on the host. The first is read from the audit trail, so it is the same fact
the audit screen shows rather than a second record that could drift from it; the second reports the
files in the backup directory, the newest of them, and **whether `BACKUP_DIR` is configured** —
which is the straight answer to "will last night's file still exist after a deploy?". A download
that has never happened reads **Never**, not a blank, because "nothing has ever been taken off this
machine" is exactly the state that needs saying out loud.

**And it nags.** The failure this guards against is an absence — a copy of the books nobody has
taken off the machine for two months — and an absence announces itself on no screen, so the age of
the last download is computed once (`utils/backupHealth.js`) and said in four places: the Backup
panel, the **weekly reconciliation** (a line above the week list, and the same line on the
workbook's cover sheet), the weekly reminder sweep's own record, and `GET /api/backup/status`. Past
`BACKUP_STALE_DAYS` (30 by default) — or the day a group that has never downloaded one opens the
page — the line appears; a copy taken recently means **nothing is said at all**, because a reminder
that keeps firing after somebody has done the thing is a reminder everybody learns to ignore. The
rule is pinned in `test/backupHealth.test.js`: the day before the mark, the mark itself (the rule is
*older than*, so 30 days is not yet stale), the day after, and a clock that disagrees with the record.

**Observability.** One JSON line per request on stdout (`rid`, method, path, status,
duration, account, address) and `X-Request-Id` on every response. A 5xx logs the
message, the route and the account; failed sign-ins log the address attempted (not the
password) with a reason; a refused lookup at the members' gate logs a hash of the ID
attempted, which is how enumeration shows up in the logs. `/api/health` returns 503
when MongoDB is not connected — a health check that says "healthy" while the database
is unreachable keeps traffic pointed at a broken instance. `SIGTERM` finishes in-flight
requests before exiting, so a deploy mid-collection does not leave a half-posted week.

**Two things left for the committee.** (1) The members' gate is a single factor: the
ID alone opens the papers. A second one — the last three digits of the phone number on
the record, or a short code sent by SMS — is a change to what members must carry, not
a bug to patch, so it waits on a decision. What is in place meanwhile is the rate limit
(four limits at the gate — see *The members' gate*), `Cache-Control: no-store` on everything under
`/api/public` except the group totals, the refusal to answer at all when an ID matches two members, and the denial log
above. (2) Money is stored as two-decimal numbers rather than integer cents; exact to
two places, which is what the shilling needs, but integer cents would be exact beyond
it if the group ever trades in fractions of a shilling.

**Staff accounts can have a second factor — switched off by default.** `/admin/settings`
→ **Security** has a master switch that only the super admin can flip: **two-factor
authentication is off for the group until he turns it on**. Off means off for everybody,
including accounts that had already enrolled — nobody is asked for a code and nobody can
enrol, and their setup is kept rather than deleted so turning it back on restores exactly
what was there. An account can still turn its own second factor off while the group has it
off, because the switch must not trap anybody. It is built and tested and waiting; turn it
on when the committee has decided who will use it.

**Every role can enrol, not only the admins.** `/admin/account` — "My account", from the
Account link in the top bar or the sidebar — carries the password form and the security
panel, and it is open to every signed-in role. Before it existed those two panels sat on the
dashboard (open to the three money roles) and on `/admin/settings` (admin-only), so a
treasurer could not enrol a second factor at all and a secretary or disciplinary officer could
neither that nor change his own password. Turning the group's switch on now protects every
account that enrols, which is the point of having a switch.

Once it is on: an admin enrols from the same screen, with an authenticator app — the same
RFC 6238 standard every one of them implements, so nothing needs installing that the admin
does not already have. `utils/totp.js` is the implementation and it carries no dependency —
`crypto`, base32, and the published RFC test vectors in `test/totp.test.js`, which is the
only way to be sure a code works in Google Authenticator and not merely in this codebase.

Three decisions in it are worth knowing:

  * **Nothing is switched on until a code from the app verifies.** The secret is held as
    *pending* until then, so an admin who starts enrolling and gets distracted is not
    locked out of his own account by a half-finished setup.
  * **Signing in is two steps, and the first one is not a session.** A correct password
    returns a five-minute `scope: '2fa'` challenge, which `middleware/auth` refuses
    everywhere a session is accepted — otherwise the challenge would itself be a working
    token and the second factor would be decoration.
  * **The secret never leaves the server as a picture.** There is no QR code, because
    drawing one means handing the account's shared secret to a third-party image service.
    The key is shown as one run of characters with a copy button, and every authenticator
    app accepts manual entry. It is deliberately **not** grouped into fours for
    readability: Google Authenticator answers a space in the key box with "key value has
    illegal character", so a key displayed with spaces in it is a key that cannot be typed
    in by anybody who copies what is on the screen.

Ten single-use **recovery codes** cover the lost phone, stored only as HMACs keyed on
`JWT_SECRET` (so a dump of the accounts table cannot be worked through offline) and removed
as they are spent. Using one is logged and said out loud at sign-in, because a recovery code
is the weakest link in any 2FA setup: it is written down, and it does not expire. A code
already used for one sign-in cannot be used again — the accepted thirty-second slot is
recorded on the account. Turning the second factor off, or reissuing codes, needs the
password *and* a live code, because either one alone is something a thief holding the phone
already has. An admin whose phone is gone is unblocked by another admin from the accounts
panel, which leaves the loudest entry the trail takes.

**How often a member may be emailed is the committee's decision, not a deploy's.** Settings →
**Reminders** carries two things: *reminders per member per week*, 1 by default, 0 for no limit,
and *leave members alone above this much* — the money line described above
(`reminderMoneyLimit`, 114,600 in week 92, and the week it was measured in; 0 tells every member
who is behind). The first is the other half of the fine-email and sweeping machinery above — a
member who is behind stays behind until he pays, so without it the Sunday sweep and a treasurer
with the screen open would say the same thing four times in a month, and the message people learn
to ignore is the one that matters the week the meeting is on Thursday. The count is taken over the
group's own week (Friday → Thursday, `utils/weekCycle`) from the `Notification` entry every send
already writes (`utils/reminderLog`), which is why nothing has to be reset on a Friday and why the
reminders screen can show its work: each row says "already emailed once this week", a member at the
limit cannot be ticked, and **Send anyway** exists for a correction or a member who asked to be
told again — off by default, and named in the audit entry when it is used. The money line has no
"send anyway": it is a statement about the member's own money rather than a budget, so it is
changed in Settings or not at all. The weekly sweep leaves those members out and reports how many
of the people who are behind have already had theirs, so a quiet Sunday is not mistaken for a
Sunday with nothing to do. The same audit entries are read back
as `GET /api/notifications/history` — who was emailed, in what words, when and by whom — which is
the question "was Joseph actually told?" that no screen used to answer.


**The audit trail is tamper-evident.** Every entry carries the hash of the entry before it
(`utils/auditChain`), so a stored document that has been edited, an entry that has been
deleted, or one that has been inserted is no longer a quiet change: it breaks every hash
after it, and `npm run verify:audit` names the first entry that does not add up — with the
exit code as the answer, so it can run on a schedule or in CI. The canonical form is
key-sorted, because a verifier that re-serialised a stored document and compared strings
would report breaks that are not there, and a verifier that cries wolf gets ignored.

Two honest limits, written into the module rather than left implied:

  * **A chain cannot catch entries removed from the end** — a shortened trail is internally
    perfect. That is what the recorded head is for: `verify:audit` prints it, and the weekly
    job emails it (see below). A head written down or received a month ago is what proves
    nothing was dropped since.
  * **It is not a signature.** Somebody who rewrites every entry from the break onward and
    recomputes the hashes defeats it; that needs the anchor kept somewhere the operator cannot
    reach, which is exactly what the emailed head is.

Entries written before the chain existed carry no hash and are skipped by the verifier:
inventing a hash for history nobody can honestly recompute would be a worse lie than an honest
gap. Writes retry against the real head if two land at once (`chainSequence` is unique, so a
fork is refused by the database rather than by hope), and the chain is a *reason to notice*,
never a reason to refuse the payment being audited.

**The things nobody has to remember.** `jobs/` runs three jobs, and their whole point is that
they happen without a person: everything in this system has always waited for somebody to press
something, which is right for the books and wrong for a backup.

| Job | Default | What it does |
| --- | --- | --- |
| `nightly-backup` | `daily@02:00` EAT | Writes the whole database to a file — the same format and the same code as the download button (`utils/backup`) — and keeps the newest `BACKUP_RETENTION` (14) |
| `audit-check` | `weekly@sat@04:00` | Verifies the chain, records the head, and emails it |
| `reminder-sweep` | `weekly@sun@18:00` | Works out who is behind; emails them **only** if `REMINDER_SWEEP_SEND=true` |

Four things about the runner are deliberate:

  * **A job runs once, even with two instances.** A lease in the database (`models/JobLock`,
    insert-then-steal against a unique index) is the arbiter, because a timer alone would happily
    take the nightly backup twice during a deploy. The lease expires, so a container killed
    mid-job does not stop the job happening ever again.
  * **A failing job never takes the process down**, and it is recorded either way: the absence of
    a backup is what this guards against, and an absence is invisible without a record of
    presence. `GET /api/jobs` (super admin) lists the schedules, the next run and the last five
    runs, and reads the backup directory from disk rather than from those records — because the
    question is whether the files are there.
  * **Schedules are East African time**, a fixed +3 like the week engine, and they are written
    the way a person says them: `daily@02:00`, `weekly@fri@03:00`, `monthly@1@04:00`.
  * **The reminder sweep reports before it sends.** It computes and reports every week and emails
    only when switched on — the same principle as `autoSettleFines`: a deploy must never begin
    writing to the membership on its own. Its report also says what the weekly limit
    (`Settings.reminderMaxPerWeek`) leaves alone: how many of the people who are behind have
    already had this week's reminder, and how many are still waiting for theirs.

Run one by hand with `npm run job:backup` (or `job:audit`, `job:reminders`), or
`POST /api/jobs/<name>/run`. Both go through the same code as the timer, so "run it now" is a
real rehearsal of the schedule rather than a second implementation of it.

**Where a backup goes matters.** `BACKUP_DIR` defaults to `backend/data/backups/`, which is
gitignored — and on a host with an ephemeral disk (Render, Railway) it does **not** survive a
deploy. Point it at a mounted volume, or copy the directory off the host. A backup that lives
only on the machine it is backing up is not a backup, and the job records the directory it wrote
to so the question is answerable. The Backup panel answers it on screen as well, so nobody has to
read an environment variable to find out whether last night's file is somewhere that survives:
it names the directory, and says plainly when the files are on the app's own disk. Relying on the
download button instead is a legitimate choice — a copy in an official's hands is better than a
file on an ephemeral disk — which is why the panel reports when the last one was taken, and why the
weekly report says so once `BACKUP_STALE_DAYS` (default 30) have passed with nothing downloaded.

**The ledger works with no signal.** `frontend/src/services/offlineQueue.js` keeps a ledger entry
that failed for a network reason and sends it when the signal returns, and
`frontend/public/sw.js` caches the app shell so the page opens at all on a bad cell. The outbox is
safe *because* of `clientRequestId` on `Contribution` — a unique sparse index, so a replay
resolves to the same payment instead of a second one — and it is **opt-in per request**
(`offlineQueue: true`), because silently keeping a failed save is only acceptable where the API
already treats a repeat as the same write.

**What opens first is the group's mark, not a blank page.** `frontend/index.html` carries a splash
inline — the logo on white, with one line of text under it — because a phone on Kenyan mobile data
spends a second or two downloading a bundle before React can draw anything, and an empty white screen
for that second is indistinguishable from a site that is down. Three details are deliberate: the
splash is written into the HTML rather than rendered by React (so it cannot be waiting for the very
code it is covering for), the group's name and tagline are left to the logo itself rather than typed
under it, and the background is white because the logo is drawn on white — on the app's own canvas
the JPEG would show as a grey-edged rectangle. `src/App.jsx` takes it down in an effect, so it goes
only once the app's own first screen has committed; if the bundle never arrives, an inline timer in
`index.html` says so after seven seconds and offers a reload after twenty, and `sw.js` keeps the
logo in its precache list so a cold launch with no signal shows the mark instead of a broken image.

Three rules keep it honest:

  * **It never skips ahead.** If the first queued entry cannot be sent, the ones behind it wait: a
    member's later payment must not land before his earlier one, or his statement reads as though
    the second came first.
  * **A refusal is not retried.** A 4xx means the API understood and said no; it is discarded and
    *reported*, because an entry that can never succeed would otherwise hide the real one behind
    it forever. A conflict is reported as "already went through" rather than as a failure. The
    banner says "could not be saved and will not be retried" — the one message in this system that
    must never be softened.
  * **The clerk's next entry gets a new key.** After a queued save the screen rotates its request
    id; reusing it would make the API treat the next, different payment as a duplicate of the
    queued one and silently drop it. That is the single way an outbox loses money instead of
    saving it.
  * **What is stored is the request as the caller wrote it.** The queue keeps `config.data` and
    replays it later, so the HTTP client hands over the caller's own object and serialises it only at
    the moment of sending (`services/api.js`). It used to hand over axios's already-serialised string,
    and `{...body}` on a string spreads it into `{"0":"{","1":"\""…}` — so a queued payment was stored
    as something the API could never accept and discarded, unreadable, on the next flush. `queueRequest`
    also parses a JSON string back if one ever arrives again, and refuses a body it cannot read rather
    than storing something it knows it cannot send.

The service worker caches **nothing under `/api/`** — not the ledger, and above all not the
ID-gated documents, minutes or constitution. The API marks those `no-store`, and a worker that
kept a copy anyway would leave a member's papers sitting in a browser cache after the page was
closed. It is registered in production only, because a worker serving the shell from a cache
fights Vite's hot-reload; test it with `npm run build && npm run preview`.

**A statement can cover a period.** Every statement has always been "everything": the figures to
date, the last twelve months summarised, the schedule, every row. What it could not answer is the
question members and the committee actually ask — *what happened in this year, this quarter, this
month?* — and the picker next to the two statement buttons now answers it, on the office's member
page and on the members' own passbook. Both download whatever period is chosen, at
`/api/members/:id/statement[.xlsx]` and `/api/public/lookup/statement[.xlsx]`.

The API takes any of these, and a request with **none** of them is the whole-book statement,
unchanged:

```
?year=2026                    the whole of 2026 (or to today, if 2026 is still running)
?year=2026&quarter=2          Q2
?year=2026&month=3            March
?range=this-year              this-year · last-year · this-quarter · last-quarter · this-month · last-month
?from=2026-03-01&to=2026-06-30   an explicit pair; `to` alone means "to today"
```

**Why the figures are not a sum of the rows in the period.** A member's money is not what he paid;
it is `openingBalance + paid − required − tea`, where `required` and `tea` accrue automatically for
every week that has *closed* since the books opened (`utils/memberLedger`). Slice the rows to March
and add them up and the total is a number that appears nowhere in the system and that nobody can
reconcile — and a statement whose figures do not add up is worse than no statement, because it will
be argued with. So the period's figures are **differences of two calls to that same engine**, taken
as at the period's two ends (`utils/statementPeriod`):

```
opening (at the start)              = computeMemberLedger(…, now = from).money
closing (at the end)                = computeMemberLedger(…, now = to).money
paid in / tea                       = the differences of the same two figures
```

and the balance moves by what actually came in — the weeks that closed are printed as what was
*expected* of him and what of it is still unpaid, never subtracted from the figure (a closed week
nobody paid is arrears, exactly as utils/memberLedger reads the paper ledger's total column).

which turns the reconciliation into an identity rather than an assertion:

```
closing − opening  =  paidIn − required − tea
```

`balanced` checks exactly that, and both renderers print the sum — the PDF as a section headed
"How that adds up", the workbook as rows on the summary sheet above the line *The arithmetic adds
up: Yes*. Where it does not balance, the PDF says **"THESE FIGURES DO NOT RECONCILE. Do not issue
this statement"** in red rather than handing it over as though it did. A statement that is quietly
wrong is the one failure this whole feature is built to avoid.

Four things the period does that are worth knowing:

  * **A period that has not finished is clamped to today, and says so on the statement.** Asking
    for `?year=2027` in June gives you January to today with a printed note, because a closing
    balance for a period that has not happened is a figure that is simply wrong.
  * **Only weeks that have closed are scored**, exactly as in the passbook — so the opening week
    (92, the baseline) and the week still running both come to nothing, and a month's "weeks that
    closed" count is the engine's own, not a count of Thursdays. The tests pin this.
  * **The weeks and the tea always move together** (`tea = weeksClosed × chaiAmount`), which is what
    makes "less the weeks" checkable by eye across a table.
  * **A bad period is a 400 with a sentence, never a file.** `2026-02-31` is caught (the regex
    accepts it; the calendar does not), as are a backwards range, `quarter=9` and `range=forever`.
    The message names what is allowed, because an operator is the one who reads it.

The office's copy is unchanged in the one way that matters: it names the Tea Fund and the member's
own does not, because that money is the Group's and listing it among his contributions would read as
money he paid in. A period statement also lists the months the period touches and only the rows
inside it, drops the "carried forward" summary (its money is not part of the period), and still
prints **money held today** — the question that always follows the period one.

**How the period is tested.** `test/statementPeriod.test.js` covers the resolving (a year, a
quarter, a month, leap Februaries, "last quarter" asked for in January, clamping, and every refusal)
and, more importantly, the reconciliation: the identity above is asserted for a year, a quarter, a
single month, a month with no payments at all, **a single week** (Friday to the following Thursday),
a single day, a period entirely before the cycle opened, and one straddling it.
`test/integration/statements.test.js` then does it for real — through the API, against a real
MongoDB, reading the workbook back out of the response bytes — including that a statement with no
period is still exactly what it always was, that both formats really are the format they claim to
be, and that another member's money cannot appear on one.


98% of this app's usage is a phone on Kenyan mobile data: a 375px Android on 3G, a
5-inch iPhone on a good day of 4G. The following are not preferences — they are the
things that make the difference between the passbook opening and not opening.

**Weight.** The document, JavaScript, CSS, the one font that loads **and the images the page draws**
must stay under about **150 KB gzip** between them — currently **146.2 KB**. `npm run build && npm run
report:bundle` prints the figure, and it is the number CI gates on. Two rules keep it there: anything
over ~50 KB is loaded with `await import()` at the moment it is used (`xlsx`, `docx`, `mammoth`, the
Tiptap-based minute reader), and any new page goes into `App.jsx` as a `lazy()` route. The minute
reader in particular must stay lazy — it is the rich-text editor's schema, and the members' page must
never carry ProseMirror for somebody who came to see a balance.

That count used to leave images out, which made it a report that could not see the biggest thing on
the page: an 87 KB logo, sitting on the critical path, in a budget whose whole subject is what a
phone pays. It counts them now, and the three things that got the figure back under the line are
worth knowing because they are the shape of every future win here:

- **The splash image is a 29 KB WebP**, down from an 87 KB JPEG, for a mark drawn at most 320px wide
  (`wazo-moja-logo.webp`, generated with Pillow from the master the group pasted in; the master stays
  in `public/Logo/` for print and branding, and nothing downloads it). Formats were measured rather
  than guessed: for this artwork lossy WebP beat JPEG by half, and PNG and lossless WebP were *worse*
  than the original because JPEG noise across the white margins made them enormous.
- **The HTTP client is `fetch`**, not axios. It was 17.7 KB on the wire for four things
  (`services/api.js` keeps its call signatures and error shape, so no call site changed). A tenth of
  the budget for a base URL, a token header, a timeout and an error shape.
- **The logo is cached for 30 days** (`netlify.toml`), so a returning visitor paints the splash from
  disk instead of revalidating it, and the API origin is `preconnect`ed at build time
  (`vite.config.js`) so the handshake happens while the bundle is still arriving.

What is left is the honest floor of a React app: the framework chunk at 52.4 KB gzip, the one font at
34.1 KB, and everything else in between. **The font stays.** It is 24% of what remains and a system
font stack would remove all of it in one line, but the group's typeface is not a performance question:
Archivo was chosen and keeping it is settled, so the 34 KB is the price of the app looking the way the
group wants it to look. Nobody should re-open this by accident — it is recorded here as decided, which
leaves the framework itself (Preact in place of React, roughly 40 KB, across every page) as the only
large lever still on the table.

**Touch.** Every control a finger is meant to hit is at least 44px (`min-h-11`, `h-11`,
`min-h-12` for primary actions). Text links that do something — "Issue fine", "Week by
week", the ledger panel's dismiss — get `inline-flex min-h-11 items-center` rather than
`text-xs`, because a 16px line of text is a 16px target.

**Layers.** One scale, deliberately narrow:
`20` the sticky mobile header · `30` the bottom navigation · `40` the desktop sidebar ·
`50` dialogs and sheets · `60` the "More" menu · `70` toasts.
Anything that covers the page goes through `components/shared/Modal.jsx`, which portals
to `<body>` — a dialog rendered inside a page inherits that page's stacking context, and
a fixed bar rendered after it wins any z-index tie.

**Type.** Nothing below 11px. `text-[10px]` and `text-[9px]` were used for eyebrow
labels and are gone; the bottom navigation's own labels sit at 11px because five
columns of a 320px screen cannot hold "Dashboard" at 12px.

**Forms.** Every field has a real `<label>` (or `aria-label` where a visible label would
duplicate a heading). The 16px font floor for coarse pointers in `src/index.css` is what
stops iOS zooming the page in on focus and never zooming back out — do not remove it.
Dialogs are bottom sheets on a phone (`items-end`, `max-h-[85dvh]`, `overflow-y-auto`)
with their action row pinned, and long forms (`MemberForm`) keep that row `sticky`.

**Failure.** `services/api.js` carries a 20s timeout; `apiMessage()` names a timeout or
a lost connection instead of saying "something went wrong". A screen whose fetch failed
shows `ErrorState` with a **Try again** button rather than an empty list. Error toasts
persist until dismissed and can carry a retry action — `toast(message, 'error', { action: { label, onClick } })`.

**Where things live.** The dashboard is the logging screen: the week's figures, the
member list, and a grouped second navigation (`components/layout/WorkspaceNav.jsx`).
The member list is capped there at eight names — the full list is `/admin/finance` —
because a dashboard is not the place to read through 32 names to reach what is under
them. The admin tooling lives at `/admin/settings`, grouped, with its own rail. When
you add an admin screen, give it a group in `WorkspaceNav` (and a section in
`AdminSettings`), not a card at the foot of the dashboard.

**Two conventions that came out of that.** A navigation row is
`components/shared/NavTile.jsx` — a bordered chip with a chevron, a 44px target and
hover/press/focus states, because a label sitting inside a card reads as a caption
and the one thing on the page that cannot be pressed should not look like the rest of
the page. A screen that is not one of the five bottom-nav destinations opens with
`components/shared/BackLink.jsx`, always pointing at a real parent route rather than
`navigate(-1)`: back that goes wherever you came from is unpredictable after a form
submit or a link somebody sent.

**Figures that cannot be changed by accident.** Finance → Opening balances holds the
member balances, the fund floats and the week cycle — the base every balance in the
system is counted from. Every one of those boxes is read-only until somebody presses
**Unlock to edit** and confirms, the save locks the page again, and **Lock again**
drops anything that was not saved. It is a deliberate two-step because a scroll wheel
over a focused number, or a thumb on the wrong row, is otherwise a silent change to a
member's money. Two things on that page are *not* locked, on purpose: adding a fund
(that is creating something, not changing a figure) and the "whole week collected for
everybody" panel, which has its own preview, confirmation and undo.



**Icons.** `npm run icons` regenerates `public/icon-*.png` from the geometry in
`public/icon.svg` (iOS will not take an SVG apple-touch-icon and Android wants a
maskable one); `prebuild` runs it automatically, and `npm run verify:icons` parses the
output back to check the PNGs are well formed.

