CHAMA SYSTEM - WHAT WAS ADDED
=============================

A plain-English record of everything added to the system, in the order it was
built. It is written for two readers: whoever maintains the code, and the
committee that has to be told what changed. Nothing here needs a developer to
explain it.

Read the section headings first, then dip into what you need. Every section says
what the thing does, why it matters, how to use it, and how it was proved to work.


SUMMARY OF WHAT CHANGED
-----------------------

Five things were built, plus the supporting work that makes them safe in
production.

  1. Two-factor authentication for admin accounts. A code from an authenticator
     app is now needed at sign-in, so a stolen or guessed password is no longer
     enough on its own to reach the books.

     IT IS SWITCHED OFF BY DEFAULT. Nothing changes until the super admin turns it
     on, from Settings -> Security. It can be turned off again just as easily, at
     any time, by the same person. See section 1.

  2. A tamper-evident audit trail. Every audit entry now carries the fingerprint
     of the entry before it, so an edited, deleted or inserted entry is visible
     rather than silent. There is a command to check it.

  3. Scheduled jobs: a nightly backup, a weekly audit check, and a weekly reminder
     sweep. These are the things nobody remembers to do by hand. The backup is the
     important one - until now, a backup happened only if somebody opened the
     Backup screen and pressed download.

  4. The finance ledger works with no phone signal. An entry that fails because
     there is no network is kept and sent when the signal returns, instead of
     being lost.

  5. Statements can cover a period: this year, last year, a quarter, a month, or
     any pair of dates. "His 2026 statement" is now something the office can print
     and hand over.

Supporting work: frontend tests (there were none), a Docker setup so the project
runs the same everywhere, CI checks that fail a build rather than whisper, and
documentation.


THE NUMBERS
-----------

  Backend test suite             159 checks, all passing, 0 failures. Without a
                                 database, 28 of them skip themselves on purpose
                                 and the rest still pass.
  Backend rehearsal suite        34 checks against a real MongoDB, all passing:
                                 money paths 6, audit chain and jobs 14,
                                 statements 6, two-factor switch 8.
  Frontend test suite            6 checks, all passing. There were zero before.
  Frontend build                 builds clean.
  Members' page download size    129.8 KB gzip, against a 150 KB limit that is now
                                 enforced by CI.
  Member data check              clean - no spreadsheet or dump in the repository.

Two real bugs were found by the new tests. They are described in section 11.

SECTIONS
--------
  1  Two-factor authentication for admin accounts
  2  A tamper-evident audit trail
  3  Scheduled jobs (backup, audit check, reminder sweep)
  4  The ledger works with no phone signal
  5  Statements for a period
  6  Testing
  7  Running it anywhere: Docker
  8  Checks that fail a build
  9  New settings (environment variables)
  10 New commands (shortcuts)
  11 Two real bugs the new tests found
  12 Documentation added
  13 Not done, and why
  14 Where the new files live
  15 The short version, for a committee


1. TWO-FACTOR AUTHENTICATION FOR ADMIN ACCOUNTS
===============================================

IS IT ON? THE MASTER SWITCH
---------------------------
Off. Two-factor authentication is built and ready, but it is **switched off for the
group by default**, and nothing about signing in changes until somebody turns it on.

Who can turn it on and off: the SUPER ADMIN only, in Settings -> Security. There is
one button: "Turn two-factor authentication ON for the group", which becomes "Turn
... OFF for the group" once it is on. It can be flipped as often as needed.

What "off" means, exactly:

  - Nobody is asked for a code at sign-in. Not even an account that had already
    set it up - "off" has to mean off, or the switch is decoration.
  - Nobody can enrol: the Security panel will not offer it, and the API refuses
    with a sentence saying who can turn it on.
  - An account that had enrolled keeps its setup. Nothing is deleted, so turning
    the switch back on restores exactly the state it was in. The panel tells the
    super admin how many accounts are affected, before the button is pressed.
  - An account that wants out can still turn its own second factor off, even while
    the group has it off. "Off" must not trap anybody.
  - If the switch is flipped while somebody is half-way through signing in, their
    code is refused with "Two-factor authentication has been switched off. Please
    sign in with your password." - rather than a confusing "wrong code".

The recommendation: leave it off until the committee has decided who will use it and
has checked that those people have the app installed, then turn it on.

What it is
----------
When it is switched on, an admin who turns it on for his own account signs in with
his password AND a six-digit code from an authenticator app on his phone - Google
Authenticator, Authy, 1Password, Microsoft Authenticator, Aegis, any of them. The
code changes every 30 seconds.

Why it matters
--------------
An admin account can move a member's money, and without it the only thing between a
password and the books is the password. A password can be read over a shoulder,
guessed, or reused from an older leak. A code that changes every 30 seconds cannot
be reused by whoever learns it.

How to use it
-------------
1. The super admin turns the switch on: Settings -> Security -> "Turn two-factor
   authentication ON for the group".

2. An admin signs in, goes to Settings -> Security, and presses "Turn on two-factor
   authentication". The screen shows a setup key to type into the authenticator app,
   and then asks for the six-digit code the app shows. Nothing is switched on until
   that code verifies, so an admin who starts the setup and gets distracted is not
   locked out of his own account.

3. The screen then shows ten recovery codes, once. These are the way in if the phone is
   lost or broken. They are single use, and they must be written down and kept
   somewhere other than the phone, because the system keeps only a fingerprint of
   them and cannot read them back later. There is a button to issue a fresh set once
   they are used up.

   The setup key is shown as one run of characters with a Copy button, and it is
   deliberately NOT grouped into fours: Google Authenticator rejects a space in its key
   box with "key value has illegal character", so a key displayed with spaces cannot be
   typed in by anyone reading it off the screen. Copy it rather than selecting it by
   hand, and note that the otpauth:// link is only for apps that offer "add from a link"
   (1Password, Bitwarden) — Google Authenticator and Authy take the key and nothing else.

Turning the second factor off for your own account, or issuing new recovery codes,
needs your password AND a live code. Either one alone is something a thief holding
the phone already has.

If an admin loses his phone entirely, the super admin can clear his second factor
from the accounts panel. That leaves the loudest entry the audit trail takes, and
whoever does it should change that password at the same time.

Why there is no QR code
-----------------------
Every "scan this" screen on the web sends the account's secret key to some
third-party service, so that the service can draw a picture of it. That secret IS
the security of the account. So the key is shown as text, grouped in fours, with a
copy button, and the app is set up by typing or pasting it. Every authenticator app
supports that.

How it was built (for a developer)
----------------------------------
The algorithm is RFC 4226 and RFC 6238, written using only Node's built-in crypto.
No third-party package was added. It is tested against the published test numbers
from those two documents, which is the only way to know a code works in Google
Authenticator and not merely in our own code.

The sign-in is two steps. A correct password returns a five-minute "challenge"
which is NOT a session - the rest of the API refuses it. This matters: a challenge
that also worked as a session would make the second step decorative.

A code already used once cannot be used again. The accepted 30-second slot is
recorded on the account, so a code somebody read over a shoulder is not still good
for the remaining twenty seconds.

Files     backend/src/utils/totp.js                    new
          backend/src/models/User.js                   two-factor fields
          backend/src/controllers/authController.js    the flows
          backend/src/routes/authRoutes.js             the endpoints
          backend/src/middleware/auth.js               refuses a challenge as a session
          backend/src/middleware/rateLimiter.js        two new limits
          frontend/src/pages/AdminLogin.jsx            two-step sign-in
          frontend/src/components/shared/TwoFactorPanel.jsx   new
          frontend/src/context/AuthContext.jsx
          frontend/src/pages/AdminSettings.jsx         new Security section

Tests     backend/test/totp.test.js - 14 checks, including the published RFC test
          numbers, replay prevention, and recovery codes.


2. A TAMPER-EVIDENT AUDIT TRAIL
===============================

What it is
----------
The audit trail already recorded who changed what and when. Now each entry also
carries the fingerprint (a SHA-256 hash) of the entry before it. Entries written
before this existed have no fingerprint and are left alone, because inventing one
for history nobody can honestly recompute would be a lie.

Why it matters
--------------
The trail is a set of records in a database, and anyone who can edit a record can
edit an entry, or delete one, and leave a trail that reads perfectly while being
false. The collection was append-only by convention, but a convention is not a
control, and the person most motivated to break it is exactly the person the trail
exists to watch.

With the chain, editing any field of any entry, deleting one, or inserting one
breaks every fingerprint after it. The trail cannot be quietly rewritten, only
visibly broken.

How to use it
-------------
Run this whenever you want to know:

    npm run verify:audit --prefix backend

It reads the whole trail and prints either "Intact", with the number of entries
checked and the chain's fingerprint (the "head"), or the first entry that does not
add up and what is wrong with it. It never writes anything, and its exit code is
the answer, so it can be run on a schedule or by CI.

The head is the important part. The chain cannot detect entries removed from the
END - a shortened trail is perfect in itself. So the weekly audit job (section 3)
emails the head out. A head received or written down a month ago is what proves
nothing has been dropped since.

Two honest limits, written into the code rather than left implied:

  - A chain cannot catch entries removed from the end. The recorded head covers
    that, if it is kept somewhere outside the database.
  - It is not a signature. Somebody who rewrites every entry from the break onward,
    and recomputes all the fingerprints, defeats it. Keeping the head somewhere the
    operator cannot reach is what closes that gap.

What it does NOT do
-------------------
It never refuses the payment or edit being recorded. If the trail cannot be
written, that is logged and the operation carries on, because refusing a member's
payment because the audit write failed would be the tail wagging the dog.

Two entries written at the same instant are handled: the second re-reads the end of
the chain and tries again, so the chain can never fork.

Files     backend/src/utils/auditChain.js             new
          backend/src/models/AuditLog.js              three chain fields, one unique index
          backend/src/utils/auditLogger.js            chains every write
          backend/src/scripts/verifyAuditChain.js     new

Tests     backend/test/auditChain.test.js - 12 checks, most of them tampering: an
          edited entry, a deleted entry, a reordered pair, a forged insertion, and
          entries removed from the end.
          Plus 14 checks in test/integration/maintenance.test.js, which edit a
          stored document behind the API's back in a real database and confirm it
          is caught.


3. SCHEDULED JOBS (BACKUP, AUDIT CHECK, REMINDER SWEEP)
=======================================================

What it is
----------
Three jobs that run on a timetable, without anybody pressing anything:

  nightly-backup    every night at 02:00 East African time. Writes the whole
                    database to a backup file, and keeps the newest 14.

  audit-check       every Saturday at 04:00. Checks the audit chain (section 2),
                    records the result, and emails the chain's fingerprint.

  reminder-sweep    every Sunday at 18:00. Works out which members are behind and
                    reports it. It only EMAILS them if that is switched on
                    deliberately.

Why it matters
--------------
Everything in this system has always waited for somebody to press something, which
is right for the books and wrong for a backup. The real answer to "how old is our
most recent backup?" used to be "whenever somebody last remembered to download
one". This is the one safety net that protects against the database itself being
gone, rather than against a mistake.

How to use it
-------------
Nothing to do day to day: it runs by itself. To see what it has been doing, a super
admin can open:

    GET /api/jobs

which lists each job, when it runs next, its last five runs with what each one did,
and the backup files actually on disk - read from the disk, not from the notes,
because the question is whether the files are really there.

To run one by hand, either

    POST /api/jobs/nightly-backup/run

or from the command line:

    npm run job:backup --prefix backend
    npm run job:audit --prefix backend
    npm run job:reminders --prefix backend

Both go through exactly the same code as the timer, so "run it now" is a real
rehearsal of the schedule rather than a second implementation of it.

IMPORTANT - where backups go
----------------------------
The default folder is backend/data/backups, which is ignored by git for the same
reason the other dumps are: it carries real names, phone numbers and balances.

On a host with a temporary disk (Render, Railway) that folder does NOT survive a
deploy. BACKUP_DIR must be pointed at permanent storage, or the folder copied off
the host. A backup that lives only on the machine it is backing up is not a backup.
See section 15 - this is the one item that needs a decision.

Four design decisions worth knowing
-----------------------------------
  - A job runs once, even if two copies of the app are running. A "lease" is kept
    in the database, so a deploy that briefly has two instances cannot take the
    nightly backup twice. The lease expires, so a process killed mid-job does not
    stop the job happening ever again.

  - A failing job is recorded, and never takes the app down. The absence of a
    backup is the thing being guarded against, and an absence is invisible unless
    something records that the job ran.

  - Times are East African time, a fixed +3, the same calendar the week engine
    uses. "02:00" has to mean 2am in the office.

  - The reminder sweep reports before it sends. It works out who is behind every
    week and shows it; emailing the membership is switched on separately with
    REMINDER_SWEEP_SEND=true, by the people whose names go on the message. A deploy
    must never start writing to members on its own.

Schedules are written the way a person says them, and can be changed without a code
change: daily@02:00, weekly@fri@03:00, monthly@1@04:00.

Files     backend/src/jobs/backupJob.js                new
          backend/src/jobs/auditJob.js                 new
          backend/src/jobs/reminderJob.js              new
          backend/src/jobs/index.js                    new - the timer and the lease
          backend/src/models/JobRun.js                 new
          backend/src/models/JobLock.js                new
          backend/src/utils/jobSchedule.js             new - the timetable arithmetic
          backend/src/utils/systemActor.js             new - who a job is credited to
          backend/src/utils/backup.js                  new - one backup format
          backend/src/controllers/jobController.js     new
          backend/src/routes/jobRoutes.js              new
          backend/src/scripts/runJob.js                new
          backend/src/app.js                           starts the jobs, stops them cleanly
          backend/src/controllers/backupController.js  now shares the one format
          backend/src/controllers/notificationController.js  shares the reminder send

Tests     backend/test/jobSchedule.test.js - 10 checks on the timetable, including
          a monthly schedule in a month that has no 31st.
          Plus 14 checks in test/integration/maintenance.test.js: the lease, a job
          that fails, the real backup file written and read back, retention, and
          the audit job reporting a broken trail.


4. THE LEDGER WORKS WITH NO PHONE SIGNAL
========================================

What it is
----------
Two pieces. First, a "service worker": a small file the browser keeps, which caches
the app itself so the page OPENS at all on a bad cell instead of showing the
browser's "no connection" page. Second, an "outbox": a ledger entry that fails
because there is no network is kept on the phone and sent automatically when the
signal comes back.

Why it matters
--------------
The treasurer collects on a Thursday evening, in a hall, on a phone, on a cell that
has given up. Until now every one of those attempts ended in "No connection. Check
your data or Wi-Fi and try again." - and the figure he had just read out of a
member's hand went nowhere. This keeps it instead.

How to use it
-------------
Nothing to learn. If a save cannot reach the server, the screen says "No signal -
kept, and it will be sent when you are back online", and the banner at the top of
the page says how many entries are waiting. They are sent by themselves as soon as
the phone has signal again, or on the next visit.

The banner's message changed for this reason. It used to say "Anything you send now
will not be saved", which was true and is not any more. Keeping that message would
have pushed the treasurer into typing a payment in twice - exactly the double
entry this feature exists to prevent.

Why it is safe to keep an entry and send it later
-------------------------------------------------
Because the API was already built for it. Every contribution carries a hidden
"client request id" which the database refuses to store twice, so a payment that is
sent twice - or sent again after the phone was reloaded - resolves to the SAME
payment rather than creating a second one.

That is also why this is switched on per request, deliberately. Silently keeping a
failed save is only acceptable where the API already treats a repeat as the same
write. It is switched on for the ledger, which is where the money is typed in, and
nowhere else.

Three rules that keep it honest
-------------------------------
  - It never skips ahead. If the first waiting entry cannot be sent, the ones
    behind it wait. A member's later payment must not land before his earlier one,
    or his statement reads as though the second came first.

  - A refusal is not retried. If the server understood the entry and said no, it is
    thrown away and REPORTED - the banner says "could not be saved and will not be
    retried", with the reason. Retrying something that can never succeed would hide
    the real problem behind it forever. A "this already went through" answer is
    reported as "already went through", not as a failure.

  - After a queued save, the screen uses a NEW id for the next entry. If it reused
    the old one, the API would treat the treasurer's next, different payment as a
    duplicate of the queued one and silently drop it. That is the single way an
    outbox could lose money instead of saving it.

What is NOT cached
------------------
Nothing under /api is ever cached by the service worker - not the ledger, and above
all not the ID-gated documents, minutes or constitution. Those are marked "do not
store" by the API, and a cache that kept a copy anyway would leave a member's papers
sitting on a shared phone after the page was closed.

The service worker is switched on in production only, because one that serves the
app from a cache fights the development hot-reload. To test it: build, then preview.

Files     frontend/src/services/offlineQueue.js              new - the outbox
          frontend/public/sw.js                              new - the service worker
          frontend/src/main.jsx                              registers it, sends the outbox
          frontend/src/services/api.js                       queues a marked request
          frontend/src/components/shared/OfflineBanner.jsx    now says what is waiting
          frontend/src/pages/FinanceMemberLedger.jsx          marks the ledger save queueable


5. STATEMENTS FOR A PERIOD
==========================

What it is
----------
Both statements - the office's copy and the member's own - can now cover a chosen
period instead of always covering everything:

    Everything (to date)   the default, unchanged
    This year / Last year
    This quarter / Last quarter
    This month / Last month
    Choose dates...        any pair of dates

Members often ask "what have I paid this year?", and the committee asks the same
question at an AGM. The old statement answered "everything, with the last twelve
months summarised", which is a different question.

For the period chosen, the statement now shows:

  - Money at the start of the period
  - Plus what he paid in during it
  - Less the weeks that closed in it
  - Less tea
  - Money at the end of the period
  - Money held today (the question that always follows the period one)

Plus only the rows, months, funds and fines that fall inside the period.

How to use it
-------------
Admin: Members, open a member, and use the "Statement period" box next to the
Statement PDF and Statement Excel buttons. Whatever is chosen there is what both
buttons download.

Member: the same box appears on his own passbook, above his two statement buttons,
so he can download his own year without asking the office.

The API accepts any of these, and a request with NONE of them is the whole-book
statement, exactly as it always was:

    ?year=2026                        the whole of 2026, or to today if 2026 is
                                      still running
    ?year=2026&quarter=2              Q2
    ?year=2026&month=3                March
    ?range=this-year                  also last-year, this-quarter, last-quarter,
                                      this-month, last-month
    ?from=2026-03-01&to=2026-06-30    any pair; "to" alone means "to today"

The single most important design decision
-----------------------------------------
A member's money is not the sum of what he paid. It is:

    carried in + paid in - the weeks that have closed - tea

where "the weeks that have closed" and the tea accrue automatically, week by week,
from the day the books opened. So if we had simply added up the rows that fell
inside the period, the total would be a number that appears nowhere in the system
and that nobody could reconcile on paper.

Instead, the period's figures are the DIFFERENCE between two calls to the very same
engine that produces the passbook - one taken at the start of the period, one at the
end. That turns the arithmetic into something that must be true:

    money at the end - money at the start  =  paid in - weeks closed - tea

The system checks that sum and prints it. If it does not add up, the PDF says so in
red:

    "THESE FIGURES DO NOT RECONCILE. Do not issue this statement - report it to
     whoever maintains the system."

and the workbook says "The arithmetic adds up: No". A statement that is quietly
wrong is the one failure this whole feature is built to avoid, because it would be
taken to a meeting and argued over.

Four details worth knowing
--------------------------
  - A period that has not finished is shortened to today, and the statement says so
    on its face. Asking for 2027 in June gives you January to today with a printed
    note, because a closing balance for a period that has not happened would simply
    be wrong.

  - Only weeks that have CLOSED are counted, exactly as in the passbook. The opening
    week (week 92) and the week still running both count for nothing.

  - The weeks and the tea always move together - one week's tea for each week
    counted - which is what makes "less the weeks" checkable by eye.

  - A period that cannot be understood is refused with a plain sentence rather than
    producing a file. 2026-02-31 is refused (the shape is right, the calendar is
    not), as are a backwards range, quarter 9, and nonsense words. The message names
    what is allowed, because an operator is the one who reads it.

What stayed the same
--------------------
The office's copy still names the Tea Fund and the member's own copy does not,
because that money belongs to the Group - listing it among his contributions would
read as money he paid in. A period statement also drops the "carried forward" line,
because that money is not part of the period, and still prints "money held today".

Files     backend/src/utils/statementPeriod.js                     new
          backend/src/utils/memberStatement.js                     period figures and sheets
          backend/src/utils/memberStatementPdf.js                  the period on the page
          backend/src/controllers/memberController.js              all four endpoints
          frontend/src/utils/statementPeriod.js                    new
          frontend/src/components/shared/StatementPeriodPicker.jsx new
          frontend/src/pages/MemberDetail.jsx                      the office's picker
          frontend/src/components/public/PassbookCard.jsx          the member's picker

Tests     backend/test/statementPeriod.test.js - 13 checks. The important ones prove
          the sum above holds for: a year, a quarter, a single month, a month with no
          payments at all, ONE WEEK (Friday to the following Thursday), a single day,
          a period entirely before the books opened, and a period straddling that
          opening.
          backend/test/integration/statements.test.js - 6 checks through the real API
          and a real database: both files really are a PDF and a spreadsheet, the
          workbook's figures reconcile, a month/quarter/year each cover the right
          months, a bad period is refused, a member can download his own and only his
          own, and a statement with no period is still exactly what it always was.


6. TESTING
==========

The frontend had NO tests at all. It now has a test command, using Node's own test
runner - no new package was added:

    npm test --prefix frontend

It covers the logic that is pure and therefore cheap to test: money and date
formatting, the national ID rules (so an ID is judged the same way in the browser as
at the gate), the password rule, the WhatsApp and email links, and the statement
period query. The screens themselves are still untested - that needs a browser
environment and is a separate decision - but everything that decides what an admin
is TOLD now has a test, and that is where a false statement would live.

The backend suite grew from 82 checks to 159. New files:

    backend/test/totp.test.js                       14 checks
    backend/test/auditChain.test.js                 12 checks
    backend/test/jobSchedule.test.js                10 checks
    backend/test/statementPeriod.test.js            13 checks
    backend/test/integration/maintenance.test.js    14 checks (real database)
    backend/test/integration/statements.test.js      6 checks (real database)
    backend/test/integration/twoFactor.test.js       8 checks (real database)

The rehearsal suite now runs EVERY file in test/integration rather than one
hard-coded file, so a new one is picked up just by adding it. Run it with:

    npm run test:integration --prefix backend

It needs a scratch MongoDB:

    docker run -d --name chama-rehearsal -p 27017:27017 mongo:7

or, with the new Docker setup described in section 7, "docker compose up -d mongo".


7. RUNNING IT ANYWHERE: DOCKER
==============================

Before this, the setup instructions asked whoever was installing to run a particular
docker command by hand for the database, which is fine until somebody runs it twice
or attaches the wrong folder.

Now, from the project folder:

    docker compose up -d mongo      just the database
    docker compose up --build       the database and the API
    docker compose run --rm api npm run test:integration

There is also a backend/Dockerfile, so the API can be built and run as a container
with the same Node version CI uses (22), running as a non-privileged user, with a
health check and a clean shutdown.

One important detail: backend/.dockerignore keeps backend/data OUT of the image. That
folder is where the dumps, spreadsheets and backups live, and an image is a file that
gets pushed, pulled and kept - exactly the wrong place for the register.


8. CHECKS THAT FAIL A BUILD
===========================

Continuous integration now runs, on every push:

  backend    the member-data check (no spreadsheet or dump may be tracked)
             the test suite
             the test suite again with coverage reported
             the rehearsal suite against a real MongoDB
             a dependency audit

  frontend   the frontend test suite
             a check that the icons are well formed
             the build
             a check on the download size of the members' page

The size check is new, and it is a real gate: the members' page must stay under
150 KB gzip, because most people open it on a phone on Kenyan mobile data. Before
this, the 150 KB was a note in the README that nothing enforced. Run it yourself:

    npm run report:bundle -- --max=150 --prefix frontend

It prints the size of everything a first-time visitor downloads, and fails if it is
over the line.

The audit-trail check from section 2 is also available to CI:

    npm run verify:audit --prefix backend


9. NEW SETTINGS (ENVIRONMENT VARIABLES)
=======================================

All of these are optional, all have sensible defaults, and all are documented in
backend/.env.example. None is needed to keep the system working as it did.

One switch is NOT an environment variable, because it is the committee's decision rather
than a deployment's: **two-factor authentication** is turned on and off by the super admin
in Settings -> Security. It is OFF by default. It is stored with the group's other settings
and every change to it is written to the audit trail, like any other change to Settings.

Two-factor
    TWO_FACTOR_RATE_LIMIT_MAX        code attempts per challenge (default 10)

Scheduled jobs
    JOBS_ENABLED                     "false" switches the jobs off (default on)
    JOB_BACKUP_SCHEDULE              default daily@02:00
    JOB_AUDIT_SCHEDULE               default weekly@sat@04:00
    JOB_REMINDER_SCHEDULE            default weekly@sun@18:00

Backups
    BACKUP_DIR                       where backups are written. On most hosts the
                                     default folder is temporary, so set this
    BACKUP_RETENTION                 how many files to keep (default 14)

Audit trail
    AUDIT_RETENTION_DAYS             blank or 0 keeps everything (the default)
    AUDIT_HEAD_EMAIL                 where the weekly fingerprint is emailed

Reminders
    REMINDER_SWEEP_SEND              "true" lets the sweep email members (off by default)
    REMINDER_SWEEP_MAX               most members one sweep will email (default 200)
    (how often ONE member may be emailed is not an environment variable - it is
     Settings -> Reminders, "reminders per member per week", 1 by default, 0 for no limit)

Audit attribution
    SYSTEM_ACTOR_EMAIL               which account automatic writes are credited to


10. NEW COMMANDS (SHORTCUTS)
============================

In backend/
    npm run verify:audit             check the audit trail has not been altered
    npm run job:backup               run the nightly backup now
    npm run job:audit                run the audit check now
    npm run job:reminders            work out who is behind (and email, if enabled)

In frontend/
    npm test                         the frontend tests
    npm run report:bundle -- --max=150   the download size, and fail if over


11. TWO REAL BUGS THE NEW TESTS FOUND
=====================================

Both were in the new backup job, both were silent, and both are now fixed and covered
by tests. They are worth recording because of what they say about testing.

BUG 1: two backups taken in the same second overwrote each other.
The backup file is named after the date and time, to the second. Pressing "run now"
while the scheduled run was finishing landed in the same second, and the second file
replaced the first. That is the worst kind of loss: a backup you believed you had.
Fixed by never reusing an existing name - a counter is added instead.

BUG 2: the rule that deletes old backups never deleted anything.
The rule matches file names to decide what counts as "a backup of ours". The first
version of that pattern expected a letter "T" in the name that the name generator
never produces, so it matched nothing, so old backups accumulated forever - and the
failure was invisible, because "delete nothing" looks exactly like "there was nothing
to delete". Fixed, and the pattern is now written out explicitly with a comment
explaining why it is written that way.

Neither bug was in the money paths. Both were found by writing down what should be
true and then checking it, which is the only reason they are in this document instead
of in the group's backups folder.


12. DOCUMENTATION ADDED
=======================

  README.md                  new sections: the two-factor step, the audit chain, the
                             scheduled jobs, the offline ledger, the statement period,
                             and the new settings.

  CONTRIBUTING.md            new. The rules that are not style: no member data in the
                             tree, money rounded at the model boundary, nothing about
                             a member cached, every write audited, new screens loaded
                             on demand, every job runnable by hand.

  ROLES_AND_PERMISSIONS.md   the second-factor rules per role, and the new rows in the
                             feature table.

  backend/.env.example       every new setting, with why it exists.

  WHAT-WE-ADDED.md           this document.


13. NOT DONE, AND WHY
=====================

Written down so nobody wonders whether something was forgotten.

  M-Pesa integration         NOT NEEDED. The group does not take payments through the
                             system, so nothing was built for it.

  Loans and credit           The biggest remaining gap. The group's own ledger
                             already has a "refunds-and-loans" fund, but there is no
                             loan record, no interest, no repayment schedule and no
                             guarantors. This is a real piece of work, not a small
                             one.

  A print view of a statement  The statement downloads as a PDF and is printed from
                             there. A paper-sized page in the browser would be nicer,
                             but it matters less now that a period can be chosen.

  All members' statements at once  One workbook holding every member's statement, for
                             an audit or the committee. Would reuse the same work.

  Emailing a statement       Sending a member his own statement as an attachment. The
                             mail system is already in place for reminders.

  Error monitoring           Nothing reports an error to anybody outside the host's own
                             log today.

  SMS / WhatsApp sending     Reminders go by email, and WhatsApp is a link the admin
                             presses himself. In this context email is the least
                             likely channel to be read, so this matters more than it
                             looks.

  Kiswahili translation      Everything is in English.

  Year-end share-out         Working out each member's share of the funds at the end
                             of a year. Done on paper today.

  Meeting attendance, quorum Minutes have no attendance list, so a decision cannot be
                             tied to whether enough members were present.

  Money as whole cents       Amounts are held to two decimal places, which is what the
                             shilling needs. Worth revisiting only if loans with
                             interest are ever added.

  Splitting the largest files Several screens and two of the backend modules are 800
                             to 1,000 lines long. They work; they are just long.


14. WHERE THE NEW FILES LIVE
============================

New backend files
    src/utils/totp.js                     the authenticator codes
    src/utils/auditChain.js               the audit fingerprint chain
    src/utils/jobSchedule.js              when a job runs next
    src/utils/backup.js                   one implementation of the backup format
    src/utils/statementPeriod.js          choosing a period, computing its figures
    src/utils/systemActor.js              who an automatic action is credited to
    src/jobs/backupJob.js                 the nightly backup
    src/jobs/auditJob.js                  the weekly audit check
    src/jobs/reminderJob.js               the weekly reminder sweep
    src/jobs/index.js                     the timer, and the lease
    src/models/JobRun.js                  what each run did
    src/models/JobLock.js                 the lease that stops double runs
    src/controllers/jobController.js      seeing and running the jobs
    src/routes/jobRoutes.js               /api/jobs
    src/scripts/verifyAuditChain.js       npm run verify:audit
    src/scripts/runJob.js                 run one job by hand

New backend tests
    test/totp.test.js
    test/auditChain.test.js
    test/jobSchedule.test.js
    test/statementPeriod.test.js
    test/integration/maintenance.test.js
    test/integration/statements.test.js
    test/integration/twoFactor.test.js

New frontend files
    src/components/shared/TwoFactorPanel.jsx          Settings, Security
    src/components/shared/StatementPeriodPicker.jsx   the period box
    src/services/offlineQueue.js                      the outbox
    src/utils/statementPeriod.js                      the period query
    public/sw.js                                      the service worker
    test/utils.test.js                                the first frontend tests

New project files
    backend/Dockerfile               the API as a container
    backend/.dockerignore            keeps member data out of the image
    docker-compose.yml               database and API, one command
    CONTRIBUTING.md                  how to work on this
    WHAT-WE-ADDED.md                 this document


15. THE SHORT VERSION, FOR A COMMITTEE
======================================

If you only read one paragraph:

Admin accounts CAN require a code from a phone as well as a password, but it is
switched OFF: the super admin turns it on when the committee decides to use it, and
can turn it off again at any time. The audit trail can no longer be altered without it
being detectable, and it is checked every week automatically. The database backs itself
up every night without anybody remembering to do it, and keeps two weeks of copies.
The ledger can be used where there is no phone signal, and sends what was typed in as
soon as the signal returns. And a member's statement can now be printed for any period
- this year, a quarter, a month, or any two dates - with the arithmetic shown on the
statement so it can be checked by hand.

Two things were found and fixed along the way: backups taken in the same second could
overwrite each other, and the rule that was meant to delete old backups was matching
no files at all, so nothing was ever deleted. Both are fixed and now have tests.
Neither affected any member's money.

ONE ITEM NEEDS A DECISION - TWO, IN FACT:

1. Two-factor authentication is switched off. It is built and tested; say the word and
   the super admin can turn it on from Settings -> Security. See section 1.

2. The nightly backup is written to a folder that is TEMPORARY on the hosting service,
   so it does not survive a redeploy. It must be pointed at permanent storage, or
   copied off the host - see section 3. Until that is done, the backups exist but are
   not durable.


ADDENDUM - 22 SEPTEMBER 2026: PERMISSIONS TIGHTENED, ONE SCREEN ADDED
====================================================================

The documentation for the roles was read back against the code, and six places disagreed
with what the system actually does. Five were fixed in the code; the sixth was a note that
had gone stale.

WHAT CHANGED, IN PLAIN ENGLISH

  1. MY ACCOUNT - A NEW SCREEN EVERY ROLE CAN OPEN
     Until now the "change my password" form lived on the dashboard (which only the
     chairman/admin, the treasurer and the super admin can open) and the two-factor
     setup lived on the Settings page (admin only). That meant a treasurer could not
     set up a second factor at all, and a secretary or disciplinary officer could do
     neither that nor change his own password.

     There is now one screen, "My account", reachable by every signed-in role from the
     Account link at the top of a phone screen or the sidebar. Same two things on it:
     your password, and your second factor.

     Why it matters: two-factor authentication is a decision for the whole group. With
     the old arrangement, switching it on would have protected the admins' accounts
     and nobody else's.

  2. A MEMBER'S ID, PHONE NUMBER AND NEXT OF KIN ARE AN ADMIN'S TO CHANGE
     The treasurer keeps the whole register - adding members, editing them, resigning
     them, importing a spreadsheet of them, printing their statements. But those three
     fields are more than a description of a member: the ID is the key to his own
     record and to the members' area, the phone number is how the office reaches him,
     and his next of kin is somebody else's contact details.

     So: a treasurer (or anyone without admin rights) can still FILL IN a field that is
     empty - which is most of what the office is doing, since many members have no ID on
     their record yet - but cannot REPLACE one that is already there. The form locks
     the box and says so, and the server refuses it if the screen is bypassed.

     Where the committee stands: the register's day-to-day work is unchanged for the
     treasurer. The one act that has moved is re-keying a member's door.

  3. THE DISCIPLINARY OFFICER NO LONGER RECEIVES WHOLE MEMBER FILES
     His screen only ever showed a name and a phone number, but the list it reads was
     sending every member's family, next of kin, notes, photograph and balance along
     with it. The server now sends him the four fields his screen uses, and nothing
     else - and stops computing the money figures for him altogether.

  4. "ADD ACCOUNT" NOW OFFERS ONLY WHAT THE SERVER ACCEPTS
     The dialog offered a Treasurer to a plain admin, and the server refused it. Worse,
     a request it did not recognise was quietly treated as "admin", so a Treasurer
     created by the super admin's own dialog was in fact an Admin account with full
     admin rights, while the message on screen said "Treasurer added". That is fixed:
     the super admin can create a treasurer properly, an admin is offered only the
     secretary and disciplinary accounts it may create and manage, and a role the
     endpoint does not serve is named in the refusal instead of being turned into an
     admin.

  5. THE ROLE DOCUMENT WAS CORRECTED
     ROLES_AND_PERMISSIONS.md said the treasurer could not manage member accounts, that
     the secretary could not manage the minutes, and that the disciplinary officer saw
     names and phone numbers only. All three were wrong about the code. It has been
     rewritten against what the system actually does, and it now carries a short list of
     the corrections so nobody re-finds them.

  6. "WHO OWES WHAT" BECAME A LIST YOU CAN WORK
     On Reports -> Fines it was a plain list of names and amounts, with no search and no
     way to change the order, and on the discipline screen it stopped at the ten biggest
     debtors without saying so.

     It now leads with the three figures a meeting asks for - how many members owe, how
     much between them, and how far back the oldest unpaid debt goes - and then gives the
     office what it needs to act on them:

       * search a member by name, registration number or phone number, however the
         number is written (0712 345 678, +254 712 345 678 and 254712345678 all find the
         same person);
       * order the list by most owed, most fines, longest owing, or name;
       * each member's row shows both his registration number and his phone number - the
         line somebody reads out before a telephone call - and the date of his oldest
         unpaid fine;
       * tap a member and his row opens into WHAT FOR: his debt split by fine type,
         biggest line first, each with its own date. Deciding who to chase no longer
         needs a second screen;
       * both screens show the same list, so the office and the disciplinary officer
         cannot describe the same debt differently;
       * the workbook export carries the same columns - phone, owing since, what for -
         and the sheet stays readable.

     The list is capped at 500 names, and when that bites the screen says so instead of
     letting a cut list read as the whole answer.

HOW THIS WAS PROVED

  Backend        242 checks, 180 passing and 0 failing; 62 skip themselves without a
                 database, as they always do. Nine new checks cover the credential rule
                 on its own (utils/memberCredentials), and six more cover the fines
                 report's "who owes what" (fineReport.test.js).
  Rehearsal      62 checks against a real MongoDB across 9 suites, all passing, including
                 the 9 in memberAccess.test.js (the treasurer's access to the register,
                 the refusals, the disciplinary officer's narrowed list, who may create
                 which account) and the 5 in finesReport.test.js (the report's dates and
                 breakdown, the totals, the cap, the discipline screen's own report, and
                 that the workbook's By member sheet stays readable). (Running it first
                 found three mistakes in the new tests themselves - one tried to change an
                 ID it had just recorded, one expected the oldest debtor to also be the
                 biggest, and one used a password the group's own policy rejects - which
                 is the reason it is worth running.)
  Frontend       25 checks, all passing, including 9 new ones for the "who owes what"
                 list's searching and ordering (finesOwed.test.js).
  Build          builds clean, with a new lazily-loaded page for My account. The
                 members' page download is 145.3 KB gzip against the 150 KB limit.
  Data check     check:data passes - no spreadsheet or dump is tracked.

WHAT IS STILL OPEN FOR THE COMMITTEE

  * The treasurer can still ADD and EDIT members and their statements - that was the
    committee's choice in this round (the alternative was to make the register read-only
    for that role). If that is revisited, it is a short change.
  * Two-factor authentication remains switched off. With this change, every role can
    now enrol - so when the committee decides to turn it on, it protects everybody who
    does.
  * The fines list is capped at 500 members on screen. A group this size will never reach
    it; if it ever did, the export carries every member.


ADDENDUM - 24 SEPTEMBER 2026: SPENDING AND FINES GET THEIR OWN DESKS
===================================================================

Three things asked for by the committee, all about money nobody had to press a button
to account for, or had to hunt through three screens to find.

WHAT CHANGED, IN PLAIN ENGLISH

  1. MONEY OUT NOW HAS ITS OWN SCREEN

     Spending used to be recorded from a member's own page - which read as though it were
     something done to him rather than something done with the group's money - and there
     was nowhere to see all of it together, and nothing to hand over when a meeting asked
     "what has the Tea Fund spent this year?".

     Finance -> Expenses (/admin/finance/expenses, for the admin, the treasurer and the
     super admin) is that screen:

       * one form to record an expense: the fund it came from, the amount, the date,
         what it was for, THE VOUCHER OR RECEIPT NUMBER it is backed by, and a note for
         the M-Pesa message or the supplier's name. The fund picker shows each fund's
         balance, leads with the fund holding the most (which is where the group's money
         usually is), and groups the funds nothing has been collected into yet under a
         heading of their own instead of standing beside it as equal choices;
       * every expense on the books, newest first, with its note and the person who
         logged it;
       * corrections (cash spent differs from the estimate) and deletions. A deletion
         returns the money to the fund and stays in the audit trail - this system never
         erases a money record, it only marks it dead;
       * a purchase the group makes AS A WHOLE - land, a building, an asset - is recorded
         against THE GROUP'S TOTAL MONEY instead of a fund: it needs no fund to charge,
         takes nothing off any member's own balance, and comes straight off what the
         group holds. Before this, the only way to record the land was to charge a fund
         that never held the money, which left that fund reading as overdrawn;
       * a date in the future is refused, because that is almost always a mistyped year
         and it would put the spending in a month that has not happened.

  2. SPENDING IS DEDUCTED FROM THE CONTRIBUTIONS, ON EVERY SCREEN

     The reports screen has always subtracted what was spent from the totals. The new
     screen does the same arithmetic - and both now come from one function
     (utils/moneyPosition), so the figure on the spending screen and the figure under the
     reports headline can never drift apart. The screen shows its working: money in (all
     time, including what was carried in from the paper ledger), money spent out of the
     funds, and what the group holds now.

     THE GROUP'S TOTAL FUND IS ONE OF THE FIGURES NOW. The funds are added up into a
     single "Group funds hold" figure, with the spending already off it, so the question a
     meeting actually asks - what does the fund hold? - has one answer instead of a list to
     add up by hand:

       in  -  spent (bought and paid out, gone)  -  out on loan (owed back)  =  holds

     That figure is on the spending screen, beside the reports totals under "What each fund
     holds", and in both documents (the PDF's summary block and the workbook's Summary
     sheet). It deliberately does NOT include the members' brought-forward balances: that
     money is held for them, not owned by the group, and folding it in is how a chama
     convinces itself it is richer than it is. The funds' rows and the total come from the
     same per-fund balances, so they cannot disagree.

     One deliberate exception, carried over from the ledger: a fund marked as a LOAN or
     advance fund is listed but NOT deducted from the group's spending. That money left the
     fund - the fund is genuinely lighter by it, and the group total says so - but it is
     owed back, so counting it as spent would make a healthy group look like a deficit.

     A purchase out of the group's total money is deducted the same way - what the group
     holds comes down by it, on every screen and in both documents - but it is named as
     having come out of the group's money rather than out of a fund, and the funds' own
     figure is left alone. That is the difference between "we bought land" and "we spent
     the tea money": one is the group's own decision with its own money, the other is a
     fund's spending.

  3. THE SPENDING REPORT, AS A DOCUMENT

     Two buttons on the screen, and two endpoints behind them:

       * a PDF page for a meeting: what the group holds, how each fund stands, spending
         by month, and every expense with its voucher number and note;
       * an Excel workbook with the same content in four sheets - Summary, Expenses,
         By fund, By month - each with a total row, for the office to sort and total.

     Both are built from the same rows the screen shows, so the paper and the screen are
     the same record.

  4. A FINE NOW EMAILS THE MEMBER - TWICE

     Members found out about a fine at the next meeting, or did not find out at all, and a
     payment that was never acknowledged is a payment somebody makes again. Two emails now
     send themselves:

       * WHEN A FINE IS ISSUED: the group, the fine, the reason it was given, the amount,
         what is still owed, and what to do if he believes it is wrong;
       * WHEN MONEY CLEARS A FINE: what was paid, which fines it cleared, and what is
         still owed. One email per payment, listing every fine the money touched, rather
         than one per fine - that is how the money arrived and how the member will
         remember it. This covers a settlement recorded by the office AND a weekly payment
         that pays down a fine automatically (when the super admin has switched that
         setting on).

     Two rules make this safe to have automatic:

       * IT CANNOT FAIL THE ENTRY. The fine or the payment is written and audited first;
         the email goes out afterwards and is deliberately not waited on. A mail server
         that is down, or not set up at all, cannot leave the office unable to record a
         fine. Every attempt - sent, skipped or failed - leaves a line in the request log,
         so "were those emails sent?" has an answer on the server.
       * IT IS ON BY DEFAULT, WITH ONE SETTING TO SWITCH IT OFF. That is the opposite of
         the weekly reminder sweep, which stays off until somebody turns it on - and for a
         good reason: the sweep emails the whole membership on its own, while these two are
         triggered by a person deliberately recording or settling a fine on one member's
         record. A committee that does not want them sets FINE_EMAILS=off. Nothing is sent
         at all without a mail configuration, and a member with no address, or who has
         email reminders switched off, is skipped - with the reason recorded.

WHAT THIS LOOKS LIKE ON THE GROUND

  Committee meeting, the treasurer is asked what the tea money has bought:

    1. Finance -> Expenses. Four figures at the top: money in all time, what the group's
       funds hold with the spending already off them, what has been spent (and how much of
       it came out of the funds and how much out of the group's total money), and what the
       group holds now. Below them, each fund with what came in and what left.

       The picker under "Spent from" leads with THE GROUP'S TOTAL MONEY - which is what
       land, a building or any purchase the group makes as a whole comes out of - then the
       funds by what they hold. Recording Ksh 200,000 for land against the group's total
       leaves every fund exactly where it was and takes 200,000 off what the group holds.
    2. "Every expense (23)" - press PDF and hand the page round. Every line carries its
       voucher number, and the M-Pesa message where there was one.
    3. Somebody queries one line. Press Excel instead if they want to sort it, or open
       Audit -> Money and read the entry that recorded it, with who and when.

  A member is fined for arriving late:

    1. The admin records the fine on the member's page, exactly as before.
    2. The member's email that evening: the fine, the amount, the reason, what he owes.
    3. He sends the money. The treasurer logs it; the fine is paid down.
    4. A second email: Ksh X received, this fine cleared, nothing outstanding.

HOW THIS WAS PROVED

  Backend        267 checks, 198 passing and 0 failing; 69 skip themselves without a
                 database, as they always do. Eighteen are new: ten on the spending
                 report (the deduction, the group's funds added up with the spending off
                 them, a purchase out of the group's total money that charges no fund,
                 the loan exception that is listed but not deducted, a fund the
                 ledger no longer lists, the month cut, the workbook sheets, an empty
                 group, and the PDF itself), and eight on the two fine
                 emails (the switch and its default, each reason a member is skipped, in
                 the order that helps the office, the figures and wording of both
                 messages, and that a member's own name or a fine's reason cannot become
                 markup in the email).
  Frontend       29 checks, all passing. Two new screens build clean as their own lazily
                 loaded chunks (Fund spending 13.8 KB / 4.3 KB gzipped, Fines 11.0 KB /
                 3.7 KB gzipped) - a member's page pays nothing for either. The fines desk
                 is UI over endpoints that were already there and already covered: issuing,
                 settling and voiding call the same three API calls the member's own page
                 does, so the two cannot behave differently. Four of the checks are new and
                 cover the menu's grouping (navGroups.test.js): a role sees only what it may
                 open, an empty section is left out rather than shown as a bare heading, and
                 a destination whose section is misspelled or missing still appears instead
                 of silently vanishing from the menu.
  Rehearsal      69 checks against a real MongoDB across 10 suites, all passing -
                 including the 7 new ones in expenses.test.js, which record an expense
                 through the API and check that the fund's balance, the group's total
                 fund and the group's total all move by it, that a correction moves them
                 and a deletion puts them back, that a loan fund is listed, leaves the
                 fund lighter, and is named as owed back rather than spent, that a purchase
                 out of the group's total money (land) leaves every fund untouched and a
                 member's own money untouched while the group's total comes down, that a
                 secretary is refused a read and a write, that tomorrow's date, a nameless
                 group purchase and a personal weekly type are refused, and that the PDF
                 and the workbook come back as real files. The runner sets FINE_EMAILS=off,
                 so a rehearsal on a machine with a working mail configuration emails
                 nobody.
  Data check     check:data passes - no spreadsheet or dump is tracked.

WHAT IS STILL OPEN FOR THE COMMITTEE

  * FINE_EMAILS is on. If the group would rather fines were only discussed face to face,
    set FINE_EMAILS=off on the server, and nothing else changes.
  * Spending has no period filter yet. The report covers everything recorded and splits it
    by month; "the quarter the committee is arguing about" is a later request, if wanted.
  * A receipt can be typed in as a voucher number and pasted in as a note, but a scan of it
    is not attached yet. The Documents screen is where a scan would live.
  * The fines desk collects one fine at a time. Cash handed over at a meeting for several
    members' fines is still recorded member by member (or as one contribution each on the
    ledger). A batch collect, like the one-time week collection on Finance -> Setup, is a
    later change if the committee wants it.

  5. A FINES DESK, INSTEAD OF THREE PLACES TO GO

     Everything a fine needs already existed, and every piece was somewhere else. The debt
     list lived on Reports -> Fines. Issuing a fine, recording a payment and voiding a
     wrong one were reachable only from inside a single member's record - so working a
     meeting's list meant opening a member, going back, opening the next one.

     Fines (/admin/fines, for the admin and the super admin) is one screen that works in
     the order a meeting does:

       * the figures first: still owed, paid off, how many members owe and how far back
         the oldest unpaid fine goes;
       * ISSUE A FINE: search the member, then the same form a member's own page opens -
         type, amount, reason, date. He is emailed as it is recorded;
       * the list, filtered to WHAT IS OWED (where it opens), CLEARED, ALL or VOIDED, with
         every fine's member, type, reason, date and both its issued and outstanding
         figures. PAY and VOID sit on the row the fine is on, and the member's own record
         is one tap away for anything deeper;
       * WHO OWES WHAT beside it - the same working list Reports shows, with the search,
         the ordering and each member's own breakdown of what he owes;
       * the group's fines record as a PDF or a workbook, off the same records as the
         screen.

     Paying a fine from here says the money came in; voiding says the fine should never
     have been issued. The two are deliberately different words, and the screen asks which
     one is meant rather than guessing.

     The dashboard also carries the figure now: "Fines owed" sits beside the week's figures
     with one tap into that screen, so the question "how much are we owed?" is answered
     where the rest of the week is.

  6. THE MENU IS GROUPED, AND SIGN OUT CANNOT BE PUSHED OFF THE SCREEN

     Two small things that came out of using the system rather than reading it.

     The desktop menu had grown to eleven destinations in one flat column, where Members sat
     between Finance and Reports and Discipline sat under Audit. It is now three sections -
     MONEY (Dashboard, Finance, Expenses, Fines, Reminders), RECORDS (Members, Reports,
     Minutes, Docs) and ADMINISTRATION (Audit, Discipline) - the same three words the
     dashboard's own "Go to" panel uses, so the two menus describe the work the same way. A
     role only ever sees the sections it may open: a secretary gets Records and
     Administration, a disciplinary officer gets Administration alone, and no heading is ever
     left standing over an empty list.

     The menu also could not scroll. It is a panel fixed to the height of the window, so once
     the list grew taller than a laptop screen it pushed MY ACCOUNT and SIGN OUT past the
     bottom edge - and scrolling the page could not reach them, because the page scrolls and
     the panel does not. On a 768-pixel-tall laptop the panel wanted about 815 pixels of
     content. The list now scrolls and only the list; the brand at the top and the account
     row with Sign out at the foot stay where they are, at any window height. The phone's
     More sheet had the shape of the same problem and got the same treatment.

     The phone is unchanged: still four tabs and a More sheet, still taking the four busiest
     destinations - Dashboard, Members, Finance, Reports - from the same list.

  7. THE MINUTES SCREEN: THE ANSWER ON THE RIGHT, THE RECORD BY MONTH

     Two complaints from using it, and both were about the same screen.

     FIRST, SEARCHING. The minutes are searched on the server - every word of every meeting,
     because the body of a minute is not in the list the screen holds - and the answer used to
     come back into the narrow column that the search box sits in. Titles, dates and the
     sentence the word was found in were being read in a strip about as wide as a phone.

     The office's minutes screen is two panels now: the record on the left, the minute being
     written or read on the right. A search answer takes the right-hand panel, where a result
     can show the sentence the word was found in with the word marked. Opening a result opens
     that minute for editing exactly as clicking it in the list did, and BACK TO THE SEARCH
     RESULTS returns to the answer with the word still in the box - so a word searched once can
     be followed through every meeting that mentions it without being typed again. A result
     whose only match is the date says so, rather than showing a blank line the reader cannot
     account for.

     SECOND, THE LIST. It had reached the stage where every meeting ever minuted was in one
     column, newest first, and the meeting somebody wanted was found by scrolling and hunting.
     The record is grouped by month now: newest month first, the year printed in the heading so
     "May" is never ambiguous, each month shut until it is opened, and one control to open or
     close the lot. A minute whose date cannot be read is put into a "No date" month at the
     foot of the list rather than disappearing from it.

     Two smaller things came out of the same work. The list now asks for the newest hundred
     minutes instead of the twenty the API sends by default - an office with two years of
     minutes could not reach the older ones at all - and when the office holds more than the
     screen is showing, the list says so rather than letting a truncated list read as the whole
     record. And on a phone a search stands the browse list down, so the answer sits directly
     under the search box instead of below a year of months.

     THE NUMBERS ARE ON THE SCREEN. How many minutes the group has on file now sits above both
     panels - the one figure that does not change while a list is searched or a month is opened,
     and held back until the count is known so that "0 minutes on file" never flashes on the
     way in. The documents panel carries a pill saying how many minutes it is holding, and says
     "100 of 140" rather than "100 minutes" whenever the office holds more than was loaded. A
     search answers with a pill saying how many meetings the word was found in - the whole
     answer to the question, rather than a number to be added up from the rows below.

     HOW THIS WAS PROVED. The grouping is a plain module (frontend/src/utils/minuteGroups.js)
     with seven checks of its own in frontend/test/minuteGroups.test.js: months newest first
     across a year boundary, the zero-padded key that keeps September below December, the month
     names, that nothing is dropped on the way into a group, and that a date nothing can be read
     from lands in "No date" rather than vanishing. The frontend suite is 36 checks, all
     passing. The screen builds clean as its own lazily loaded chunk (19.1 KB / 6.2 KB
     gzipped), so a member's page pays nothing for it, and the members' page is still inside
     its 150 KB budget at 145.5 KB gzipped.

  8. A REMINDER IS SENT ONCE A WEEK, AND THE OFFICE CAN SEE WHO GOT IT

     Two halves of the same complaint, both from the same place: nobody could tell what the
     system had actually said to the members.

     THE FIRST HALF: NOBODY WAS COUNTING. A member who is behind stays behind until he pays.
     The weekly sweep runs every Sunday, and the reminders screen sends whenever somebody has
     it open - so a member who owes week 93 was told so on Sunday, again on Tuesday, and again
     the Sunday after. The third copy of the same message is not a reminder any more; it is the
     reason he stops reading them, and the reason the one that mattered - the week before the
     meeting - is the one nobody read.

     Each member now has a WEEKLY BUDGET, and it belongs to the committee rather than to the
     code: Settings -> Reminders, REMINDERS PER MEMBER PER WEEK, one by default and 0 for no
     limit. It is the same kind of switch as the two-factor one next to it - the group's own
     decision, changeable without a developer, and it stays off the moment somebody sets it
     back.

     The count is not kept in a new table. Every reminder already wrote an entry to the audit
     trail, and that entry is now the only record of the send: the week counted is the group's
     own week (Friday to Thursday, the week the contributions on the same screen belong to),
     and the entries written before a kind was recorded on them are counted too - the
     alternative is a cap that forgets this week's sends on the day it is deployed. A member at
     his limit is skipped, with a reason that names the count, the limit and where to change it,
     never a silent skip.

     ON THE SCREEN, the count is visible before it is enforced. Each row says "Already emailed
     once this week - last 18 Sept", a member at the limit is listed but cannot be ticked, and
     the figure at the top says how much of the week's budget has been spent (14 members, 15
     emails, most get 1). SEND ANYWAY is there for the correction - a wrong figure, a member
     who asked to be told again - and it is a deliberate tick rather than a remembered one,
     because a checkbox that stays on quietly undoes the limit it was added to enforce. When it
     is used, the audit entry says so.

     The weekly sweep obeys the same budget through the same code - one implementation, so an
     email sent by hand and one sent on a Sunday say exactly the same thing and count the same
     way - and its report now says what the limit left alone: how many of the people who are
     behind have already had theirs, how many are still waiting, and why nothing went out on a
     Sunday that looks quiet. The two fine emails are NOT counted: they record something that
     happened to the member rather than nudging him about it, and each carries its own kind in
     the trail.

     THE SECOND HALF: WHO WAS EMAILED? "Was Joseph actually told?" used to be answerable only
     from a line in the request log and an audit entry nobody could read back. The bottom of
     the Reminders screen now lists everything this system has emailed members, newest first -
     the reminders, the fine that was issued, the payment that cleared it - with the address it
     went to, the subject it went out under, the time, and the account that pressed send (or
     "the system" for the sweep and the fine emails). GET /api/notifications/history is the
     same list for anything that wants it, and the full record stays where it always was, in
     Audit trail filtered to "Notification".

     HOW THIS WAS PROVED. The arithmetic is a plain module (backend/src/utils/reminderLog.js)
     with ten checks of its own in backend/test/reminderLog.test.js: one a week for a blank or
     unreadable setting, a fraction or a negative limit refused rather than obeyed, the week
     opening at Friday 00:00 EAT and a Thursday-night send counted against the week that has
     closed rather than the one starting, the audit filter that recognises a reminder including
     the entries written before the kind existed, and the reason that names the count, the
     limit and where to change it. The one-a-week default is pinned in test/models.test.js, and
     /api/notifications/history was added to the list of routes that must refuse a stranger in
     test/http.test.js. The backend suite is 278 checks, none failing; the frontend suite is
     36; the frontend builds clean.


  9. THE MEMBERS' PAGE: HIS RECORD FIRST, AND THE FIGURE HE CAME FOR AT THE TOP

     The page a member opens with his ID number had grown into one column of identical white
     cards. Every block carried the same weight - the hero, his passbook, the members' area, the
     group's totals, the vision statement - and they were stacked in a 1280px column that nothing
     used. Three things were wrong with it, and all three were the same fault seen from different
     angles: the page had no hierarchy, so nothing on it said "this is your record".

       * THE HERO KEPT ITS FULL HEIGHT AFTER THE ANSWER ARRIVED. A member typed his ID and was
         still looking at a 3rem headline and the form he had just used, with his own record
         beginning below the fold. The page's whole reason for existing was the second thing on
         the screen.
       * THE PASSBOOK PUT ITS FACTS ABOVE ITS LEDGER, so on a laptop the actual record - the rows
         - started about 400px down, under a grid of seven statistics the ledger then explained.
       * THE GROUP'S OWN FIGURES LOOKED LIKE PART OF HIS RECORD. Public information (anybody may
         read it) and private information (only he can) were the same card, the same border and
         the same shadow, three blocks apart with a locked documents card between them.

     WHAT THE PAGE IS NOW. Three bands, in the order the questions get asked.

       * WHO THIS IS: the identity band, full width - name, member number, the date he joined.
       * WHERE HE STANDS: the position card (what he holds, the sum that figure is made of, and
         what he owes), then his details, then his statement downloads.
       * WHAT HAPPENED: the ledger, with his fines and his week-by-week schedule under it.

     THE LOOKUP STANDS DOWN ONCE IT HAS DONE ITS JOB. A successful lookup replaces the hero with
     one line - "Record open . Member No. 12345 . ID ....678" - and a CHECK ANOTHER ID button
     that brings the form back with the cursor already in the field. The ID is shown masked to its
     last three digits: the line's job is to say which number is open, and a shared phone or a
     screenshot should not spell out the credential the gate rides on. Pressing it also clears the
     ID that was verified, which locks the members' area again - that gate follows the number it
     checked, and leaving it open behind a member who has moved on to a different record is the one
     thing it must not do.

     HIS PASSBOOK IS A DASHBOARD FROM A LAPTOP SCREEN UP. The position, his details and his
     downloads become a 336px rail down the right-hand side, so the ledger takes the remaining
     width and reaches the top of the screen; the figure he came for sits beside the rows that
     prove it rather than above them. On a phone there is no rail and the order is simply the
     reading order: his name, then what he holds and what he owes, then his details and downloads,
     then the rows. The group's totals and the vision and mission are the last band, behind their
     own rule and their own heading ("The group's figures", with an eyebrow saying who may read
     it), which is what stops them reading as one more panel of his passbook.

     TWO SMALLER THINGS CAME OUT OF THE SAME WORK. The duplicate heading is gone - the hero says
     "Check your contributions" and the form's own "Find your record" heading said it again, so the
     form is now named for screen readers instead of by a heading nobody needed. And the
     "No record found" panel moved out of the hero's two-column grid, where on a wide screen it
     landed under the left-hand column, a screen away from the field that produced it.

     THE POSITION CARD IS THE ONE PIECE OF WORDING WORTH PINNING DOWN, so it is now a plain module
     (frontend/src/utils/passbookPosition.js) with six checks of its own in
     frontend/test/passbookPosition.test.js. The figure at the top is "money held" - carried in,
     plus what he has paid, less what was due - and the card says so; the fallback used when the
     cycle engine has no answer for a member is a DIFFERENT figure ("paid in his own name"), so the
     label changes with it. The checks cover the sum spelled out behind the number, the plural that
     turns "1 week behind" into "3 weeks behind", money owed with no week count to go with it, and
     a missing or unreadable total printing Ksh 0 rather than "Ksh NaN" on somebody's passbook.

     HOW THIS WAS PROVED. The build is clean, the frontend suite is 42 checks and none fails, and
     the members' page still fits the weight budget that governs it: the critical path - document,
     JavaScript, CSS, the one font and the images the page draws - measures 146.2 KB gzip against
     the 150 KB ceiling CI gates on, up 0.6 KB for the new module and markup. No new dependency,
     no new request, and the page's own chunk is still lazy.


ONE WEEK'S MONEY IS NEVER TAKEN OFF A MEMBER'S FIGURE, AND THE GROUP
STOPS CHASING ANYBODY HOLDING ENOUGH
-------------------------------------------------------------------

TWO CHANGES, BOTH ABOUT A MEMBER WHO MISSES A THURSDAY.

1. BEING BEHIND IS SHOWN AS MONEY OWED, NOT AS MONEY TAKEN. The books used to work out a member's
   held figure as "carried in + paid in - what he was expected to have paid - tea". That meant the
   week's 1,400 came off him the moment the week closed, whether or not he had paid it: a member
   holding 1,400 who missed a week read MINUS 100 (1,300 after the tea, less the 1,400 that was
   never collected). The paper ledger never did that - its total column was "Previous + Weekly +
   Extra - Chai" - and the Ksh 1,400 he owes is not a movement of money, it is a debt against the
   next collection. So the figure he holds is now exactly that: carried in + paid in - tea. A
   closed week nobody paid shows beside it as "Ksh 1,400 owed (1 week behind)", and nothing else
   about his page changes: the week is still flagged, the tea is still deducted, and his fines are
   still his own.

   IT HAS ALREADY HAPPENED, SO THE TWO READINGS RECONCILE. The deduction was never stored anywhere
   - it was worked out on the way to the screen - so the whole book moves the moment the rule does,
   and no member's opening balance or payment has to be touched. Every screen and statement that
   needs to tie back to what was printed before now carries the old figure as well: it is the new
   one less every week that has closed, and the server publishes it as `moneyNetOfDues`
   (`money - required`). The treasurer's member page prints the sentence in full; the period
   statement prints the old sum under the new one ("Money at the start + what he paid in - the tea =
   money at the end", with the weeks that closed and what is owed named beneath the total, and the
   PDF prints it as an equation). "The arithmetic adds up" is still checked on every statement, and
   it now proves the new identity instead of the old one.

2. NOBODY HOLDING AT LEAST THE GROUP'S LINE IS TOLD HE IS BEHIND. A member who brought a hundred
   thousand shillings into the cycle and then missed one Thursday is behind on the week-by-week
   count and by that count alone. Settings -> Reminders gains "Leave members alone above this much":
   114,600 measured in week 92, which is the treasurer's own figure, and 0 to switch the rule off.
   At or above the line, a member's closed weeks stop being something he is emailed about. It is
   not a limit the reminders screen can overrule, and it never touches his fines: a fine is
   something he was charged for breaking a rule, and having money in hand is not a defence.

   THE LINE MOVES WITH THE CYCLE, which is the part that makes it work. The weekly contribution is
   added every week after the week the figure was measured in - 114,600 in week 92, 116,000 in week
   93, 117,400 in week 94 - because what it is compared against is what the group expected a member
   to have put in by then. A frozen figure would stop excluding anybody within a fortnight, and
   nobody would notice until the emails started again.

   IT IS COMPARED AGAINST THE MONEY THE GROUP ACTUALLY HOLDS for him (carried in + paid in - tea),
   which is the first change read the other way round: a member's arrears no longer lower the
   figure he is measured by. The reminders screen says, in words, how many names the line took off
   the list, who they are and where to change it, and the weekly sweep names them in its report
   instead of reporting "nobody behind" about a week the ledger says was missed. A batch that has
   one of them in it is skipped with the reason on the row, and the counts are returned separately
   so "held by the money line" can never be misread as a failed send.

FILES

  backend/src/utils/memberLedger.js        the rule: money is carried in + paid in - tea;
                                           `moneyNetOfDues` carries the old figure
  backend/src/utils/statementPeriod.js     the period identity is now paid in - tea
  backend/src/utils/memberStatement.js     the statements relabel the weeks as what was expected and
                                           print what is still owed under the total
  backend/src/utils/reminderLimit.js       NEW - the money line, its growth, and the covered decision
  backend/src/models/Settings.js           reminderMoneyLimit (default 114600), reminderMoneyLimitWeek
  backend/src/controllers/settingsController.js   both fields validated, 0 allowed and meaning off
  backend/src/controllers/notificationController.js  the line applied to the dues, the list and every
                                           batch, and named in the skips
  backend/src/jobs/reminderJob.js          the sweep's report counts and names the members it left out
  frontend/src/utils/passbookPosition.js   the card's sum spelled out without the dues
  frontend/src/components/shared/ReminderSettingsPanel.jsx   the money line, with the week it was
                                           measured in
  frontend/src/pages/Reminders.jsx, MemberDetail.jsx, FinanceMemberLedger.jsx,
  components/ledger/MemberLedgerList.jsx   the labels and the reconciliation sentences

HOW THIS WAS PROVED. The backend suite is 287 checks with 0 failures (69 rehearsal checks skip
themselves with no database, on purpose), including new checks that a closed week nobody paid
leaves the held figure alone, that the old figure is exactly `held - weeks that closed`, and that
the line reads 114,600 in week 92 and 1,400 higher every week after, with 0 switching it off and a
shilling below it still being told. The frontend suite is 43 checks with 0 failures and the
production build is clean.


TWO NUMBERS THAT WERE WRONG, FOUND BY CHECKING THE LIVE BOOKS
------------------------------------------------------------

Both were found the same way: by running the app's own maths against the real database and reading
the answer, rather than by reasoning about the code. Both are fixed, and neither moves a shilling.

1. THE MONEY LINE WAS MEASURED AGAINST THE WRONG FIGURE. The line that decides who is not told he
   is behind is measured against what the group is holding for a member — and what it holds begins
   with what he carried into the cycle. The three queries that load members for the reminders
   screen, the send and the weekly sweep all projected a list of fields that did NOT include
   `openingBalance`, so the engine saw every member as having carried in nothing and measured them
   against what they had paid since week 92 alone. On the live books — where members hold up to
   Ksh 198,840 — the rule was therefore a no-op: the members who were furthest ahead were the ones
   being emailed about a missed week. All three projections now select the field, and
   `computeMemberDues` reads it itself if a caller's projection has forgotten it, so a future
   screen cannot silently disarm the rule the same way. Checked against the real database: the line
   reads 117,400 in week 94 and leaves the five members furthest ahead (198,840, 173,300, 154,400,
   127,200 and 117,800) alone.

2. A MEMBER WHO HAD PAID EVERYTHING WAS STILL QUOTED AS SHORT. One member paid Ksh 3,000 on 26
   September — the day after the week that had just closed. The money therefore covered the missed
   week and left credit beside it, so his ledger said he owed nothing and his passbook said
   "up to date"; the weekly table, which records what arrived during each week, still marked that
   week as never paid, and the reminders list quoted the weekly table. The result would have been
   an email telling a member who owes nothing that he is "1,400 short". Two questions now live
   side by side and are named differently: `settled` stays the paper ledger's column (was the money
   in by the Thursday — what the KES 50 NILL fine is built on), and `weeksBehind`, with a per-week
   `owed`, is the money: any of it still owing now. The arrears are handed to the weeks
   oldest-first, so the weeks add up to `arrears` to the shilling, and
   `backend/test/memberLedger.test.js` pins both halves — the deadline record and the debt — on the
   ordinary case, the paid-late case, and the part-paid case.

   SUPERSEDED, ONE PART OF IT: the weekly rules were changed again the same day — each closed week
   now carries its own 1,400 and a surplus is never the next week's payment, so the late payment
   above does NOT clear the week he missed (see the last section, "Each week carries its own 1,400").
   What survives from this entry is the naming: `settled` is the paper ledger's column, and what a
   member is *told* he owes is the money.

WHAT CAME OUT OF IT BESIDES THE FIXES: two read-only tools, for a committee that doubts a number
(see the maintenance-scripts table in the README). `node scripts/reportMoneyLine.js` prints every
member's held money, what he owes, his fines, whether he is told about any of it and why.
`node scripts/verifyLedgerFigures.js` recomputes each member the long way and compares it with the
engine, member by member, and prints the totals both ways — on the live books all 31 members
agreed and the figures reconciled exactly (carried in 3,370,830 + paid in 30,350 − tea 3,100 =
3,398,080 held, 23,800 owed). `--rows` lists every shilling logged since the books opened with the
week it belongs to. Neither writes anything, builds an index or creates a Settings row.

FILES

  backend/src/controllers/notificationController.js  the three member projections, the guard in
                                           computeMemberDues, and the late weeks taken from what is
                                           still owed rather than from the deadline
  backend/src/jobs/reminderJob.js          the sweep's own projection, same reason
  backend/src/utils/memberLedger.js        `owed` per week and `weeksBehind` from the money;
                                           `settled`/`shortfall`/the NILL flag untouched
  backend/test/memberLedger.test.js        the paid-late and part-paid cases, and the invariant that
                                           the weeks' owed amounts add up to the arrears
  backend/scripts/reportMoneyLine.js       NEW - read-only: who is told, who the line leaves alone
  backend/scripts/verifyLedgerFigures.js   NEW - read-only: the engine against a plain sum of the
                                           documents, member by member (--rows, --member=)


THE WORD "BEHIND" NOW FOLLOWS THE LINE EVERYWHERE, NOT JUST IN EMAILS
---------------------------------------------------------------------

The money line was built for the reminder emails, and it worked — the members above it stopped being
emailed. But the office screens kept saying "1 week behind" beside a member holding 198,840, because
the line only governed who was emailed and not what the app *said*. A committee reading that has one
question — "which is it?" — so the answer is now the same everywhere.

WHAT CHANGED. The engine reports two readings of the same money:

  arrears / weeksBehind        the record: he missed a closed week and 1,400 of it is unpaid.
  chasedArrears / chasedWeeksBehind   the policy: what the group actually asks him for. Both are 0
                               for a member holding at least the line, and 0 is the whole of it —
                               nothing is written off, and `arrears` is still on every payload.

Every screen that shows the word "behind" reads the chased pair: the finance ledger's row pill, the
members register's card, the member's detail page, the weekly sweep and the reminders list, and the
member's own passbook (whose position card now says "Ahead of the cycle — Ksh 1,400 of a closed week
is not collected yet, and nothing is being asked of you", in the calm tone rather than the red one).
The treasurer's own page still shows the uncollected week and can still log it the moment the member
brings it — what it no longer does is call him behind, and it says why in words: "He is above the
Ksh 117,400 line, so that uncollected week is not chased and he is not told he is behind."

NOTHING LEFT THE TOTALS. The header now prints both halves of what is owed — "owed Ksh 23,800 (of
which Ksh 7,000 is not chased: those members hold more than the group's line)" — so the money the
line takes off the individual rows is still on the page, named, rather than disappearing from the
group's receivable. `totalLedger` is where that split is worked out, from the same per-member figures
the rows are drawn from.

AND THE SAFE DIRECTION FOR A HALF-DEPLOYED APP. A payload from before this change carries no chased
figure, and every screen then falls back to the plain record — a member under the line can never be
shown as fine because a field was missing. That is tested on both sides: the engine
(`backend/test/memberLedger.test.js`, including the line switched off with 0 and holding two hundred
thousand) and the card (`frontend/test/passbookPosition.test.js`, including an older payload with no
chased figure at all).


FILES

  backend/src/utils/weekCycle.js           resolveConfig carries the line's values
  backend/src/utils/memberLedger.js        moneyLimit, coveredByBalance, chasedArrears,
                                           chasedWeeksBehind on the ledger, the list projection and
                                           the header totals (chased / notChased)
  backend/src/controllers/memberController.js  the three hand-mapped payloads
  frontend/src/components/ledger/MemberLedgerList.jsx  the row pill and the header's owed split
  frontend/src/components/members/MemberCards.jsx      the register's "behind" label
  frontend/src/components/public/PassbookCard.jsx      the position card and the "weeks behind" fact
  frontend/src/pages/MemberDetail.jsx · FinanceMemberLedger.jsx  the member's page and the ledger
                                           page: the uncollected week named, not called behind
  frontend/src/utils/passbookPosition.js   aheadText, and upToDate from what is chased


A SURPLUS IS HIS MONEY, NOT "EXTRA SAVED"
------------------------------------------

The 1,400 a week is the *minimum* the cycle asks of a member, not a pot with anything set aside from
it: when a member pays 2,000, the whole 2,000 is his money in the group's hands (that is what the
ledger has always done — the row is kept at its full value and the balance moves by all of it). The
screens, though, kept describing the part above the closed weeks' expectation as "extra saved",
"extra credit" and "the rest is extra saved", which reads as though the money had been split into two
piles: the week's payment and something else. It has not.

So the wording changed wherever it appeared, and nothing else did:

  the row under a member's money   "Ksh 2,000 paid in (his money — the weeks that have closed asked
                                   only Ksh 1,400)"
  the member's page stat           "Extra saved" → "Paid ahead" (more than the weeks that have closed
                                   asked for — all of it is his money)
  the statement                    "Extra saved (paid more than was due)" → "Paid ahead (more than
                                   the weeks that have closed asked for)"
  the week table                   "(covered by earlier extra)" → "(covered by what he paid earlier)"
  the log panel                    "counts as extra saved / extra credit on top" → "is simply more of
                                   his money"

There is no "Extra savings" contribution type in the group's books to go with the old wording (their
types are Weekly Contribution, Chai, and the non-weekly ones: registration, fines, welfare, funds), so
nothing was being diverted anywhere — it was the labels that suggested a split that does not exist.

FILES

  frontend/src/components/ledger/MemberLedgerList.jsx  the row's line under his money
  frontend/src/pages/FinanceMemberLedger.jsx           the stat, the log panel and the week table
  backend/src/utils/memberStatement.js                 the statement's line
  README.md                                            the label list gains "paid ahead"


EACH WEEK CARRIES ITS OWN 1,400 — A SURPLUS IS NEVER NEXT WEEK'S PAYMENT
-----------------------------------------------------------------------

This replaces the credit-carrying rule that shipped a week earlier, and the committee asked for it in
as many words: *"even though he paid 'extra' in one week, the next week it should not depend on that,
so long he has not passed the weekly line he'll be told less by 1,400."*

WHAT WAS WRONG WITH THE OLD RULE. The engine walked the weeks with a running credit: money paid above
one week's requirement was carried forward and settled the next week nobody paid. So a member who paid
2,000 in week 93 and nothing in week 94 owed 800 — his 600 surplus was quietly paying for part of a
week he never paid. That reads as one pot of money against a total, and it is not how the group works
or how the paper ledger was written: the weekly column was what that week collected, and the extra
line was his money.

WHAT IT DOES NOW. Every closed week stands on its own. It asks for the weekly amount (1,400), and what
answers it is what he paid **in that week**:

  paid 2,000 in week 93, nothing in week 94   →  week 93 settled, week 94 short 1,400. He is told
                                                 1,400, and the 600 is his money.
  paid 1,000 in week 93, nothing in week 94   →  week 93 short 400, week 94 short 1,400. Owed 1,800.
  paid 1,400 dated in week 94 (a late week 93) → week 94 settled, week 93 still short 1,400, and the
                                                 §7.5 NILL flag is raised for it.

The arrears are the sum of the per-week shortfalls, so the weeks add up to what he owes to the
shilling. Nothing about the money moved: what he holds is still what he handed over less the tea, and
the totals on the live books are identical to the day before this change (held 3,398,080; the group's
arrears went from 23,800 to 25,200 because a member whose 3,000 arrived the day after a missed week is
now properly short for that week — and he is above the money line, so nothing is asked of him).

WHAT ELSE HAD TO FOLLOW, because the arithmetic promised it:

  - **Catching up is one line per week.** The treasurer's one-tap catch-up used to log the whole
    arrears total against the earliest week and let credit flow forward; it now fills that week's own
    shortfall and moves to the next week when it is logged.
  - **The week table's "(covered by what he paid earlier)"** is gone: with no credit carrying, a week
    is either paid in its own week or it is short.
  - **"Extra saved" / "Paid ahead" / "extra credit" are gone from the words**, and with them the
    surplus's own figure: the member page's fourth stat is now simply *Paid in* (what he has given)
    when he owes nothing, and the row under his money says "Ksh 2,000 paid in (his money — the weeks
    that have closed asked only Ksh 1,400)".
  - **The independent checker changed with it.** `scripts/verifyLedgerFigures.js` re-derives each
    member the long way, week by week, and it now proves the per-week rule: on the live books all 31
    members agree and the totals reconcile (3,370,830 carried in + 30,350 paid − 3,100 tea =
    3,398,080 held, 25,200 owed).

FILES

  backend/src/utils/memberLedger.js       the walk is per week; `arrears` is the sum of the weeks'
                                          shortfalls; `credit` is gone
  backend/src/controllers/notificationController.js  the late weeks are the weeks short, each with
                                          its own shortfall
  backend/src/controllers/memberController.js  the payloads no longer carry `credit`
  backend/src/utils/memberStatement.js    the statement's "paid ahead" line is gone
  frontend/src/pages/FinanceMemberLedger.jsx  catch-up per week; "Paid in" instead of "Paid ahead";
                                          the week table's credit note removed
  frontend/src/components/ledger/MemberLedgerList.jsx  the row states what he gave
  backend/test/memberLedger.test.js       the surplus case, the late case, the part-paid case, and
                                          the invariant that the weeks add up to the arrears
  backend/scripts/verifyLedgerFigures.js  the independent check re-derives the per-week rule


"SHOW THE WORKING" — THE MATHS, ON REQUEST AND NOWHERE ELSE
==========================================================

The ask: a member or the office should be able to see *how* a balance was arrived at — "this day he
had 23,000, then 1,400 came in, then the week's tea came off, then a fine was charged; which of those
got him to what he holds now?" — without that working cluttering the screens that already answer a
dozen other questions.

WHAT IT IS

  - **One closed line on each member screen** ("How this figure was worked out"), which opens into a
    step-by-step walk: the carried-in figure at the opening week, every payment with the week it
    belongs to, the tea each closed week took on its own Thursday, and the fines on a column of their
    own — each step carrying the running figure after it, so a row can be read on its own.
  - **The same arithmetic as the card above it, not a second opinion.** The walk calls
    `computeMemberLedger` itself and carries its `money`, `arrears` and the fines' own total through
    as `closing.*`; `balanced` is the walk's own check that it arrived at the same numbers, and the
    panel prints the closing sum in the card's own words when it did — and says so out loud when it
    did not, rather than quietly showing a second total.
  - **The two rules that make it reconcilable, kept exactly as the engine keeps them.** A closed week
    nobody paid is *never* taken off the money held: it is money that never came in, so it is reported
    at the foot as what is owed ("the week table says which weeks") and is not a step at all. And a
    fine never moves the money held — paying one is not money that went missing — so fines ride the
    walk's own column, "fines owed", ending on the figure the passbook prints as outstanding.
  - **Nothing a member paid is missing from it.** Money the weekly figure does not follow — a group
    fund, tea paid at the desk inside the cycle (already inside the automatic deduction), a personal
    fund outside the weekly cycle — is listed, with no effect on either column and a line saying why.
  - **Hidden until asked, and absent when there is nothing to explain.** Collapsed to a single line at
    the foot of the position card / under the money figure; a record whose walk is one step (nothing
    but "carried in 0") draws nothing at all.

THREE SCREENS, ONE BUILD

  The member's own passbook (`PassbookCard`), the member's record (`MemberDetail`) and the treasurer's
  member page (`FinanceMemberLedger`) each mount the same component; the walk arrives on the payload
  each of them already fetches (`walk`), built from the same annotated rows the ledger above it was
  built from — no second query, no second endpoint, and nothing that can disagree about a figure.

FILES

  backend/src/utils/ledgerWalk.js             NEW - the walk itself: pure, no database, `now` passed in
  backend/src/controllers/ledgerController.js  the treasurer's payload carries `walk` (plus the fines
                                             query behind its column)
  backend/src/controllers/memberController.js  the member's record and the public passbook both carry
                                             `walk`, from the annotated rows each already loads
  frontend/src/components/shared/LedgerWalk.jsx   NEW - the panel: one line closed, the walk open
  frontend/src/components/public/PassbookCard.jsx  mounted under the position card (his own page)
  frontend/src/pages/MemberDetail.jsx         mounted under the money figure (the office's copy)
  frontend/src/pages/FinanceMemberLedger.jsx  mounted under the sentence that states the sum
  backend/test/ledgerWalk.test.js             NEW - 11 cases: the walk closes on the engine's `money`,
                                             `arrears` and fines; a NILL week is not deducted; a fine
                                             steps only the fines column; a fine cleared from a payment
                                             credits the whole cash and names the 400; tea before the
                                             cycle; the roll-up after twelve weeks; rows that move
                                             nothing; the grouped and flat fine shapes
  backend/test/integration/ledger.test.js     the rehearsal now checks both endpoints close on the
                                             figure above them, with a real fine issued and settled in
                                             two payments
  README.md                                   the money-labels list carries the new panel

WHAT IT DOES NOT DO

  - It changes no figure anywhere: `memberLedger`, the statements, the reports and the reminders are
    untouched, and the walk exists only to explain what they already say.
  - It does not print the members' M-Pesa notes twice. The ledger rows on all three screens already
    carry each note verbatim, so the walk keeps only what a row alone cannot say — "Ksh 400 of this
    cleared his fines".

TWO THINGS THE WALK EXPOSED WHILE BEING BUILT (not changed — both need the treasurer's decision)

  1. **A payment that clears a fine credits the money held with the whole cash.** The engine "follows
     cash in" (`utils/memberLedger`), so 1,400 handed over with 400 going to a fine adds 1,400 to the
     member's held money *and* collects 400 of fine income — 1,800 of value from 1,400 of cash. It
     only bites with `Settings.autoSettleFines` switched on (off by default), and it is the one case
     the walk cannot make read as a single equation; the walk mirrors the engine and names the 400 on
     the row. `utils/finesCollected` exists for exactly this money, which is how the two halves are
     reconciled today.
  2. **A personal contribution outside the weekly cycle is not in the money held.** `bucketForType`
     puts any personal type that is not the weekly one (or the retired "Extra") into `other`, and
     `memberLedger` adds `otherPaid` to the payload without counting it in `paid` — so a Welfare
     Contribution of 5,000 (a type seeded as "held as his") moves no member's figure today. The walk
     mirrors that too, and lists the row as "outside the weekly cycle" rather than hiding it.

  Fixing either means moving members' figures, which is a decision about the books rather than
  something to slip into a screen. Both are named here so nobody finds them for the first time on a
  member's phone.


MINUTES ON A PHONE: ONE PANEL AT A TIME
======================================

The complaint: the office's minutes screen is badly broken on a phone. It was — and the reason was
one line of the layout.

WHAT WAS WRONG

  The screen has been two panels since the search work: the record on the left, the minute being
  written or read on the right. On a wide screen that is exactly right. On a phone the two panels
  become one column, in that order — so the minute sat *below* the whole record, which is months of
  meetings, each month holding rows. Tapping a title in the list did select the minute (the row
  turned green) and then left the office where they were, looking at a list, with "now scroll past
  every month you already scrolled past" as the only instruction. The search case had already been
  fixed this way — the list stands down so the answer is under the box — and selection, the far more
  common tap, never was.

WHAT IT IS NOW

  - **The record stands down while a minute is open.** One panel at a time on a phone, both on a wide
    screen. Opening a minute replaces the list, so the tap visibly does something.
  - **The panel comes to the top of the screen itself.** The page gets shorter when the list goes, and
    a browser left to its own devices clamps the scroll somewhere inside a newly-shortened page — the
    office could land halfway down the editor. The panel scrolls itself to the top instead, with
    `scroll-mt-20` so the sticky phone header does not cover it. Never on a wide screen: there nothing
    moved, and a page that jumps for no reason is its own kind of broken.
  - **`← All minutes` is on the panel** (phone only), because the list is no longer beside it to be
    tapped. It goes through the same unsaved-changes question as every other way out of a minute, and
    the search case keeps its own `← Back to the search results`.
  - **Save rides with the writer.** On a phone the Save/Delete row is sticky above the tab bar (64px
    plus the home-indicator inset), instead of sitting below a 384px editor and a wrapping toolbar —
    it was below the fold for the entire time somebody was typing a minute.
  - **Imported Word content cannot stretch the page.** Both panels carry `min-w-0` (a grid item's
    automatic minimum width is its content), and `.minute-editor` now wraps long words and gives a
    pasted table its own horizontal scroll rather than being clipped at the panel's edge. A minute
    imported from Word carries whatever Word put in it — a wide table, a 900px image, a reference
    number nobody broke up — and the editor is one of two columns, so that content used to drag the
    whole screen sideways. It applies to the member's reader as much as the office's editor: both
    render `.minute-editor`, and both are opened on the same phones.

WHAT DID NOT CHANGE

  The two panels on a wide screen, the month grouping, the hundred-minute ask, the counts, the search
  behaviour (term stays in the box, answer takes the right panel), and the members' own minutes view —
  which already swaps its list for the minute it opens, and only gained the wrapping fix.

FILES

  frontend/src/pages/Minutes.jsx                 one panel at a time on a phone; the panel scrolls
                                                itself to the top; `← All minutes`; the Save row
                                                sticky above the tab bar; `min-w-0` on both columns
  frontend/src/components/minutes/minutes.css     `.minute-editor` wraps long words, caps images, and
                                                gives tables their own horizontal scroll
  README.md                                       the minutes-screen paragraph carries the phone
                                                behaviour

HOW IT WAS CHECKED

  The frontend suite (45 checks) passes, the screen still builds as its own lazy chunk (19.8 KB /
  6.5 KB gzipped — a member's page still pays nothing for it), and the critical path is 147.3 KB
  gzipped against the 150 KB budget. The behaviour itself is layout, so it is checked the way layout
  is: at 360px, the three paths are — record → tap a title → the minute on screen with `← All minutes`
  and Save in reach; `New minute` → the editor, list gone; search → the answer under the box, list
  gone, box kept.


THE PAGE COUNT OF A MINUTE: A4, 12PT, COUNTED NOT GUESSED
=========================================================

The ask: how many pages is a minute? The office bills by the page, and a figure it bills by has to be
one somebody can check — a number that says four when the paper says three is an argument, and it is
the treasurer who has to have it.

WHAT THE NUMBER IS

  Each minute carries the number of A4 pages it is at 12pt with one-inch margins — the group's own
  rule, chosen by the treasurer. It is not a word count divided by a constant: the minute is laid out
  at that page size with **pdfkit**, already a backend dependency (the member statements, the fines
  reports and the expense reports are rendered with it), and the count is the page range that layout
  reports. Line breaks are the real line breaks, from the real font metrics, so a minute of bullet
  lists and a minute of prose are both right rather than both approximated.

  On this library: 66 minutes, two at one page, 47 at two, 17 at three — **147 pages in total**, laid
  out in 1.9 seconds.

WHY IT IS COUNTED AT SAVE TIME

  One layout is 10-30ms. A hundred of them — the office's list loads a hundred minutes — would be two
  seconds on every visit, so the count is worked out when a minute is written (`Minute.pages`, saved on
  create and recomputed on every update, because the title, the date and the body are all the
  document) and read off the payload thereafter. `npm run minutes:count-pages` fills in the minutes
  saved before the field existed: a dry run by default that prints every minute and the page
  distribution, `--confirm-write` to save, `--all` to recount the lot (which is what to run if the rule
  ever changes). A minute never counted shows **no figure** rather than "0 pages".

WHY IT AGREES WITH THE PAPER

  A page count only means something if the document it counts is the document somebody prints. The
  Word download was quietly Letter at 11pt in the library's default font — so the screen and the
  printer were two different documents. `frontend/utils/exportDocx` now writes **A4, 12pt, one-inch
  margins, Arial**, and Arial is metrically compatible with the Helvetica the counter measures, so Word
  breaks the lines in the same places and paginates the same way. The heading sizes are pinned in both
  (16pt, 14pt, 13pt) for the same reason. A figure whose rule cannot be stated is a figure somebody
  can argue with, so the rule travels with it: the count carries *"A4 at 12pt, one-inch margins,
  counted from the minute as a document"* as its hover text on every screen.

WHERE IT SHOWS

  - **The office's list** — a pill beside each minute's date, so a month's work can be added up without
    opening anything, and the open minute's header carries it too (it hides while the minute has
    unsaved edits, because the count is of what is stored).
  - **The members' page** — beside each minute in the list and in the minute once opened: a member on a
    data bundle can see that this is a three-page note before he opens it.
  - **Not in the totals above the panels.** That line counts minutes on file, and the panel behind it is
    truncated at a hundred; a page total built from a truncated list would read as the whole library.
    The script's dry run prints the true total instead.

FILES

  backend/src/utils/minutePages.js          NEW - the document and its page count: the layout
                                            (A4/12pt/1in), the HTML block walker (headings, lists,
                                            quotes, pre, rules), and `countMinutePages`
  backend/src/utils/minuteSearch.js         `entityText` exported, so `&amp;` is one character to the
                                            counter as it is to a search
  backend/src/models/Minute.js              `pages` (Number, null = never counted)
  backend/src/controllers/minuteController.js  counted on create and update; `pages` on the office's
                                            and the members' payloads
  backend/src/scripts/countMinutePages.js   NEW - the backfill, dry run by default
  backend/package.json                      `npm run minutes:count-pages`
  backend/test/minutePages.test.js          NEW - 11 checks: an empty minute is one page; ~500 words of
                                            prose is a page; more words never means fewer pages;
                                            headings, lists, quotes and rules take their own room; a
                                            forced line break is a line; entities are one character;
                                            the 200k-character ceiling is a document, not a hang
  frontend/src/utils/exportDocx.js          the Word file is now the page the count counts
  frontend/src/utils/minutePages.js         NEW - "3 pages", and the rule, in one place
  frontend/test/minutePages.test.js         NEW - 5 checks: "1 page" not "1 pages"; no figure for a
                                            minute nobody has counted; a count arriving as text;
                                            nonsense treated as no answer
  frontend/src/components/minutes/MinuteListRow.jsx  the pill on every row, browse and search results
  frontend/src/pages/Minutes.jsx            the count in the open minute's header
  frontend/src/components/public/PublicRecords.jsx   the count in the members' list and reader
  README.md, WHAT-WE-ADDED.md               this

WHAT IT DOES NOT DO

  - It does not put a **total** on a screen. That is the natural next ask — a month heading carrying
    "14 minutes · 38 pages" is the shape of an invoice — and it is a small piece of work once the
    counts are stored, but the office asked for the number of pages, and the script prints the
    library's total today.
  - It does not give the minute a PDF. Everything for one is now in place — `drawMinute` is the whole
    document, and a route streaming it would carry a "Page 2 of 3" footer for free — so a member,
    whose phone cannot open a .docx at all, is one small step from a readable copy that matches the
    bill exactly.
  - It does not charge anything. The figure is there to be billed on; nothing in the app reads it for
    anything else.


AND WHAT REPLACED IT: "THIS WEEK, AND WHO IS STILL TO PAY"
=========================================================

  The slot the chart occupied is now the one question the office opens the reports screen to ask on a
  collection day:

    THIS WEEK — WEEK 95                      Fri 25 Sep → Thu 1 Oct
    Ksh 26,600 of Ksh 43,400
    ██████████████░░░░░░░░░░░░░░░░░░
    17 of 31 members have brought the whole Ksh 1,400 · 4 part-paid · 10 still to pay
    Ksh 16,800 still to come this week
    The week asks Ksh 1,400 from each of the 31 active members (1,400 × 31 = 43,400). What has come
    in is counted from the weekly contributions dated inside the week — tea and the other funds are
    collected alongside it, not instead of it.

  Why this and not another chart: it changes. It reads 0% on a Friday morning and fills through the
  week to the Thursday collection, so a glance at it says what has happened *since last time* — which
  is the thing the twelve bars could never say, because they were all the same height. The count is
  the actionable half: a gap of 16,800 is a figure, "ten members still to pay" is a list of phone
  calls, and it is the same roster the weekly reconciliation names week by week.

  The rule is a pure function with its own checks (`utils/weekProgress`,
  `test/weekProgress.test.js`, 7 of them): a week nobody has paid reads as the whole roster still to
  pay; a part-week reads as a part-week; somebody paying above the week does not make the bar lie; a
  payment from a member who has since left is money but not a member, so it comes off the gap and is
  not counted among the people the week is asking; and the three counts always add up to the roster.

  One more request left the screen with it: the summary used to read `/api/reports/summary` and
  `/api/reports/trend` together (the chart needed the second). It makes one request now — on the app's
  slowest, most-used screen, that is a round trip back.

FILES

  backend/src/utils/weekProgress.js            NEW - the week's arithmetic, and the reasons it is
                                               this and not a chart
  backend/test/weekProgress.test.js            NEW - the 7 checks above
  backend/src/controllers/reportController.js  `/api/reports/summary` carries a `thisWeek` block:
                                               the week's number and dates, what it asked for, what
                                               has come in, how many members are in full / part /
                                               still to pay, and the gap
  frontend/src/components/reports/WeekProgressCard.jsx  NEW - the card: the figure, the bar, the
                                               counts, the gap, and the arithmetic in words
  frontend/src/pages/Reports.jsx               the card at the top of the summary

=====================================

  The summary used to open with "Member contributions — last 12 weeks": a stacked bar per week,
  the dark part what the members paid in and the pale part the funds collected alongside them,
  folded to an 88px strip with an Expand button.

  It showed a row of bars of the same height. Every active member pays the same weekly amount, so
  every week's bar is the same 1,400 × the roster — a chart that says "thirty-one members paid
  1,400" twelve times, in a shape that cannot show the one thing it looked like it was showing
  (which is the weeks somebody *didn't* pay, and those are named week by week in the weekly
  reconciliation, where a name can be read). The user's verdict: "looks kinda useless, what does it
  even show?" — which is the right test for a figure on a screen, and it failed it.

  Removed: the section, the Expand/Hide toggle, the twelve-week trend request. The summary now makes
  one request instead of two and opens straight on the four figures it exists for.

  Kept: `ContributionChart` itself (the member's own twelve-month chart in his sheet, and the
  monthly totals chart on the Reports screen, both of which compare months that genuinely differ),
  and the `GET /api/reports/trend` endpoint, which now has no screen reading it. That endpoint is
  the only thing left of this chart; say the word and it and its route go too.

FILES

  frontend/src/pages/Reports.jsx   the summary's chart section, its toggle, its state and the
                                   /api/reports/trend request are gone
  WHAT-WE-ADDED.md                 this


FINES: A PAID FINE NOW COMES OFF THE PERSON, AND PAYING ONE IS A DIALOG
-----------------------------------------------------------------------

THE PROBLEM

  Marking a fine as paid lowered what the member owed in fines and did nothing else. A fine paid
  out of a member's money left every figure of his untouched: his held balance, his passbook, his
  statement and the group's totals all still counted money that had been spent on the fine. The
  same was true of the part of a payment redirected to a fine as it was logged. And the screen made
  it hard to use: Pay opened its form at the top of a long page whichever row it was pressed on,
  so on a phone it looked as though nothing had happened.

WHAT IT DOES NOW

  - A payment says how it was made. Taken from his balance: his held money drops by that amount,
    never more than he holds. Paid in cash or M-Pesa on the side: his balance is untouched, because
    that money was never in it. A payment with no answer is refused, in words.
  - The part of a logged payment that went to a fine now comes off his held money too, while the
    week still counts the whole cash he handed over (a week is paid when he brought its 1,400).
  - Everything that prints his balance agrees: the cycle engine, the member's page, the passbook, the
    treasurer's ledger, "Show the working", period statements (opening + paid in - tea - fines paid
    out of his money = closing), reminders and the weekly reconciliation.
  - A fine taken from a balance is not new cash for the group, so it is left out of "collected from
    fines". A fine paid in cash is.
  - Voiding a fine gives back anything taken from the member's balance for it. A payment keyed in by
    mistake can be taken back from the fine's history.
  - The fines screen is a desk with tabs - Who owes, All fines, Issue a fine, To check - and a
    Record a payment button that opens one dialog over any of them: who, which fine (one at a time, never spread over several),
    how much, how it was paid, a date, and a plain line saying what he will owe and
    what the group will hold for him afterwards. After it is recorded the dialog says what happened
    in a sentence that can be read out. The member's own page opens the same dialog.
  - The fines list can be searched by a bit of a member's name, phone or reg number.

PAYMENTS ALREADY RECORDED

  Every payment recorded before this change has no way of saying whether the money came out of the
  member's balance or was handed over separately, and nothing can tell the two apart afterwards. So
  none of them moves any balance on its own. They are listed under Fines -> To check, and the office
  says for each one - or for all at once - whether it was cash or taken from the balance. Taking one
  from a balance dates the deduction to the day that payment was recorded for, and is refused for a
  member who does not hold that much (mark it cash instead). Each answer is written to the audit trail.

  The one exception, deliberately: a payment that was redirected out of a logged contribution
  (only possible with "autoSettleFines" switched on) did say where it came from, so the part that
  went to a fine comes off that member's held money as soon as this is deployed.

FILES

  backend/src/utils/memberLedger.js          the engine subtracts fines paid out of his money
  backend/src/utils/fineSettlement.js        record / take back / sort out earlier payments
  backend/src/utils/memberMoney.js           one member's held money, for the balance check
  backend/src/utils/ledgerWalk.js            the working shows each fine coming off
  backend/src/utils/statementPeriod.js       statements reconcile with fines in the sum
  backend/src/models/Fine.js, Member.js      how a payment was made; dated balance deductions
  backend/src/controllers/fineController.js  pay, position, take back, to-check, void
  backend/test/integration/finePayments.test.js
  frontend/src/pages/Fines.jsx               the desk, with tabs
  frontend/src/components/fines/PayFinesModal.jsx, PaymentsToCheck.jsx
  frontend/src/utils/finePayment.js          the arithmetic the dialog shows (and its test)


HARDENING AFTER THE AUDIT: WHAT WAS FIXED AND WHAT STILL NEEDS A DECISION
-------------------------------------------------------------------------

FIXED IN CODE

  - Dependencies: the backend now reports no known vulnerabilities (the critical one let a request fake
    its IP address, which weakens every limit keyed on it). The frontend's remaining five need a
    breaking upgrade and do not apply here: they concern server rendering and link targets the app does
    not take from users.
  - Rate limits that mean something: the limits on sign-in, the second factor, the members' passbook,
    password change and password reset are counted in the database, so a restart or a deploy no longer
    resets them. If the database cannot be reached they count in memory instead of failing.
  - Passbook second check: off by default, switched on by the super admin (Settings -> Passbook access).
    Asks for the phone number registered on the member's record as well as his ID.
  - Fine payments cannot be recorded twice by a retry, and a fine voided after it was paid out of a
    logged payment gives that money back to the payment (the gap in the first version of the fines work).
  - "Date cannot be in the future" now means the group's today (EAT), not the server's.
  - Resigning a member who holds money or owes fines needs a note saying what became of it.
  - The same M-Pesa code on a second payment is flagged before it is written, and the treasurer can
    confirm it really is a second one. A pasted message also offers its own amount as a button.
  - Forgotten passwords: a link by email, offered only where mail works, single-use, 30 minutes.
  - Sessions end after 30 idle minutes (with a warning), and open tabs are told when a new version is out.
  - Member pickers on the issue-a-fine screen search the server instead of loading the first 500; the
    discipline screen says so when its list is cut.
  - Members the system cannot email get a ready-written WhatsApp message in the payment dialog.
  - The dashboard has a "Needs attention" strip: no copy of the books taken off the server, two-factor
    off, fine payments waiting to be sorted. The audit trail now says how a fine was paid.

STILL NEEDS A PERSON (code cannot decide these)

  - Backups: the nightly copy is written to the server's own disk. Unless BACKUP_DIR points at a
    persistent volume, a deploy removes it. The dashboard now says so, but the volume is a hosting
    setting. Until it is set, download a copy regularly (Settings -> Backup).
  - Switching on the passbook second check and two-factor are the committee's decisions.
  - SMS or WhatsApp sent by the system itself needs an account with a provider; the WhatsApp link covers
    the gap by hand.


MEMBERS WHO HAVE LEFT: THEIR ACCOUNTING STOPS THE DAY THEY DO
-------------------------------------------------------------

THE PROBLEM

  A member made inactive was still being accounted for. His own record went on taking the week's tea off
  his money and counting every new week as one he had missed, for as long as the system ran. The group's
  Tea Fund went the other way: it counted only the members who are active today, so the weeks he had
  really paid tea in vanished from the fund the moment he was made inactive.

WHAT IT DOES NOW

  - The day a member is made inactive is recorded (by resigning, by deactivating, or by switching him off
    on his form). From that day nothing is charged to him: his figures are read as at that day, on his
    record page, the treasurer's page, his statements and the working behind his balance.
  - The Tea Fund counts him up to that day and no further, on all three screens that work it out.
  - When he resigns, the office can enter what was paid out to him. It is recorded as the group spending
    that money on that day, so the group's balance drops on the day he leaves instead of carrying his money
    for ever. The settlement note is filled in for it.
  - Members who were made inactive before the day was recorded are given it from the audit trail the
    first time the server starts, and from his resignation date or the last change to his record where the
    audit trail has nothing. `npm run members:backfill-inactive` shows what that will do without writing.
  - Reactivating a member clears the day. The weeks since are charged again: correct for somebody made
    inactive by mistake, and for somebody who really returns after a gap, adjust his carried-in balance.

NOT CHANGED, ON PURPOSE

  - A resigned member's unpaid fines stay on the record and in the fines totals: they are a debt, and
    resigning does not clear it. The resign screen shows them before he goes.


A REPORT YOU CAN PRINT: THE MEETING REPORT
------------------------------------------

THE PROBLEM

  Every figure a meeting asks for already existed — the week's collection, who owes a fine, the
  spending, what the funds hold — but each lived behind its own tab, and the only way to put them in
  front of a room was to read them off a phone one tab at a time. Nothing could be printed with its
  total beside it, and nothing said who held less than the group's money line and who held more.

WHAT IT DOES NOW

  Reports -> "Print a report": tick what the meeting needs and download one PDF. Each part is closed
  by its total, and the first block, "At a glance", repeats the closing figure of every part chosen.

    Where the money stands          money in, spent and held; each fund's in, out and what it holds
    This week's collection          what the week asks for, what has come in, who is still to pay
    Members below the line (debts)  who holds LESS than this week's money line, and by how much
    Members above the line (extra)  who holds MORE than the line, and by how much
    Fines                           issued / paid off / still owed, by type, and who owes what for
    Expenses                        what was spent, by fund, with vouchers and notes (this week,
                                    this month, or everything on record)

  - THE LINE is the group's own money line (Settings -> Reminders, utils/reminderLimit): 114,600 in
    the week the books opened, rising by the weekly amount each week. "Holds" is what the group is
    keeping for the member - carried in, plus paid in, less the tea and any fines that came off it -
    which is exactly the figure the reminders screen measures against the line. A member exactly on
    the line counts as above it, with nothing extra. A line of 0 is the group switching the rule off:
    both parts say so rather than printing empty lists.
  - The debts part also shows how many CLOSED WEEKS each member has unpaid. A member can be below the
    line with none: the line already counts the week now running, so he sits under it until he brings
    that week's contribution, and fines paid out of what he holds lower it too. The page says so.
  - A loan or advance is listed under Expenses but is not counted as spent - the same rule the
    spending report and the group's total follow.
  - Only the parts ticked are read and printed: a page for the fines alone does not wait on every
    member's ledger and does not carry the spending.
  - Every page is numbered, and a table that runs over a page has its heading put back at the top.
  - Spending is itemised by voucher, which only the admin, super admin and treasurer see elsewhere, so
    the secretary is not offered it and the server refuses it by name. A secretary who asks for
    nothing in particular gets everything else.

THE LINE NOW RISES BY THE CONTRIBUTION LESS THE TEA

  The tea (100) is cut from every member's contribution, so a member who pays in full gains the
  contribution less 100 in what the group holds for him (1,500 paid: 1,400 held). The line used to rise
  by the whole contribution, so he slipped 100 a week further below it with nothing owed (measured:
  100 below in week 94, 1,900 in week 112, no unpaid week). It now rises by weeklyAmount - chaiAmount
  (utils/reminderLimit lineStep), so he stays on it. This is the same line the Reminders screen, the
  weekly sweep, the member list and the passbook use, so it changes who is chased: members who were
  below the line only because of the drift are no longer told they are behind. The base figure
  (Settings -> Reminders) is untouched, and both screens that state the weekly rise now say "the
  contribution less the tea". `moneyLimitStep` is on the reminders payload.

  backend/src/utils/reminderLimit.js, notificationController.js, test/reminderLimit.test.js (a member
  who pays every week stays on the line in weeks 93, 94, 102 and 112), test/memberLedger.test.js
  (its 1,400 / 100 config now reads 117,200 in week 94), frontend Reminders.jsx and
  ReminderSettingsPanel.jsx.

FILES

  backend/src/utils/meetingReport.js           NEW - the sections, the split about the line, the
                                               totals and the PDF
  backend/src/controllers/reportController.js `GET /api/reports/print?sections=&expenses=`; the
                                               week's figures are now one function
                                               (computeThisWeek) shared by the summary card and
                                               this page
  backend/src/routes/reportRoutes.js           the route (same four roles as the other reports)
  backend/test/meetingReport.test.js           NEW - 20 checks: the split about the line, every
                                               total, the periods, and the printed text read back
  backend/test/integration/meetingReport.test.js  NEW - 6 checks on a real database: the line, the
                                               role gate, the periods, and the summary card
  frontend/src/utils/printReport.js            NEW - the menu, who is offered what, the request
  frontend/src/components/reports/PrintReportPanel.jsx  NEW - the tick-list and the download
  frontend/src/pages/Reports.jsx               the "Print a report" tab
  frontend/test/printReport.test.js            NEW - the menu and the request


THE CONTROL ROOM: ONE SCREEN FOR THE SUPER ADMIN TO SEE THE WHOLE SYSTEM AND PUT IT RIGHT
=========================================================================================

THE PROBLEM

  The super admin's powers were spread thin. Oversight of the officers lived at the top of the audit
  screen, the backup button in Settings, the accounts list in Settings, and a good deal of what a
  person in that seat actually needs had no screen at all: nobody could see who was signed in, end a
  session that might be somebody else's, stop the office saving while a correction was being made,
  agree that last month's figures were final, or look at the app the way the secretary sees it to
  find out why she cannot find something. The backup could be downloaded, but there was no way back
  in except a command line.

WHAT IT IS

  A new screen, Control Room (/admin/control, in the menu for the super admin only), with eight
  sections on one page. It was built from the same idea as the Control Room in the newer copy of
  this system, then fitted to how this one works: the weekly 1,400 and the 100 of tea, the members'
  gate with its pass, and the oversight that already exists on the audit screen. Anything the newer
  copy has that this one does not (a meeting roll, joining fees, spending approvals) was left out.

  1. NEEDS YOUR ATTENTION

     Worst first, in plain words, each with a button to where it is dealt with: the database is down,
     the books have never been downloaded (or not for 30 days), a scheduled job failed, the audit
     trail did not verify, a fund is overdrawn, an account has had three or more wrong passwords in a
     row, accounts created a week ago and never used, only one super admin, maintenance mode left on,
     the members' area closed, members with no usable ID, serious entries by other people this
     week, and failed sign-ins and passbook tries in the last day. Beside it: system health (server,
     database, email, photos, age of the last downloaded copy, the audit chain) and the group's
     figures read straight off the books with no role filters. A part that cannot be read says so,
     rather than going blank.

  2. ACCOUNTS AND SESSIONS

     Every account with its last sign-in, the address it came from, whether it is here now, and
     whether it has a second factor. The super admin can:
       - SIGN AN ACCOUNT OUT (ends every session it has, on its very next request), or sign
         everyone else out ("I think somebody has a copy of a password", or after a restore);
       - FREEZE an account, with a reason the person is shown when they try to sign in, and lift it
         again. A frozen account is not deactivated: nothing about it is lost;
       - CHANGE A ROLE (password required; the account is signed out and comes back with the new
         role). Before this, a treasurer who became the chairman meant a new account and a lost
         history;
       - LOOK AT THE APP AS ANOTHER ROLE, read-only, for 30 minutes: exactly that role's menu and
         screens, and nothing tapped can change anything. A bar stays at the foot of the screen
         saying so, with an Exit button. If the 30 minutes run out, the real session is put back
         rather than signing the super admin out.
     Nobody can freeze, sign out or re-role their own account, so the system cannot be left without
     a super admin by this screen.

  3. MAINTENANCE MODE AND SWITCHES

     Maintenance mode: everyone except the super admin can read but not save, and every screen shows
     a banner with the super admin's own message. For the hour a restore or a correction is being
     done, so nobody's payment is lost in the middle of it. Signing in always works (it has to, so
     the super admin can switch it off). A member's verdict on a chapter of the constitution is a
     write too, so it stops as well.

     Four switches, all ON, so installing this changes nothing until somebody turns one off: the
     members' area, fine emails, reminder emails, and constitution voting. They are kept with the
     group's settings rather than as environment variables, so they are flipped without a redeploy.
     The weekly reminder sweep still works out who is behind when reminder emails are off; it just
     sends nothing, and says why.

  4. CLOSE THE BOOKS, AND FIX RECORDS

     Close the books through a date (yesterday at the latest, with a reason that is shown to anyone
     who is stopped by it). After that, the office cannot add, change or remove money dated on or
     before it: not a contribution, not a payment logged on a member's page, not a week collected in
     one go (or undone), not an expense, not a fine voided. Last month's figures, once agreed, stay
     agreed. The super admin can still go through, but only by writing a reason; the screen asks for
     it in a dialog, the same request is then repeated once, and the reason is written to the audit
     trail as its own entry beside the change. A treasurer or admin who is stopped is told the date
     and the reason, and that only the super admin can change it.

     Merge two records of one member: the same person entered twice, once from the sheet and once
     by hand. Everything the duplicate holds and owes (contributions, fines, the carried-in
     balance, payments taken from his balance, constitution verdicts) moves onto the record that is
     kept, and the duplicate is retired with a note of where it went. A preview shows exactly what
     would move before anything does; the reason and the password are required; nothing is deleted.

     Bring back a member who left: the register could switch a member off but had no way to switch
     him on again, which is how duplicate records get made. This clears the resignation, keeps what
     it said in the audit trail, and writes the reason on his record. His weeks while he was away
     are not forgiven.

  5. AUDIT POWERS

     The audit screen now lets the super admin (and only the super admin): see the network address
     each entry was made from, search by address, open any entry "as stored" (the whole before and
     after, which the ordinary screen never sends; the changed fields listed; the chain hash and
     what it points back to), and flag an entry for a second look and clear it later. Flags are the
     super admin's own notes, kept in a collection of their own so that writing one can never touch
     the hash chain. The whole trail, with hashes, snapshots and addresses, can be downloaded as one
     file, for checking the chain independently.

  6. BACKUPS, RESTORE AND JOBS

     The backup button is here too, with a way back in. Restore is in two steps: choose a backup file
     and LOOK (nothing is written; it says what is in the file, how many rows would be added and how
     many would replace what is there, and warns if it came from a different database, is a
     data-only copy, or includes the accounts). Then restore, which needs maintenance mode, the
     password and the word RESTORE; writes a safety copy of today first and writes nothing at all if
     that copy cannot be written; and only ever adds and replaces. The accounts are left unticked,
     because putting old passwords and roles back is the one part of a restore that surprises
     people. Replace-everything stays on the command line (npm run restore:backup).

     The three scheduled jobs can be run now, paused (the timer skips a paused job; running it by
     hand still works) and resumed, with the last runs listed.

  7. WHO CAN DO WHAT

     A permission table generated from the server's own route rules, so it cannot drift from what is
     enforced: one row per area, one column per role, View / Edit / part. Tap an area to list every
     endpoint behind it and the roles allowed on each. (Rules written inside a controller, such as an
     admin only managing secretary and disciplinary accounts, are finer than a role; they stay in
     ROLES_AND_PERMISSIONS.md and a cell marked "part" is where to look.)

  8. DANGER ZONE

     Clear the rehearsal's money: contributions, expenses and fines are marked deleted (the system
     never destroys a money record) and the fine payments taken from members' balances are cleared
     with them. Members, accounts, settings, funds and opening balances are not touched. Needs
     maintenance mode, the password, the typed phrase RESET REHEARSAL DATA, and a safety copy
     written first.

WHAT CHANGED ELSEWHERE, IN PLAIN ENGLISH

  - Every sign-in is now booked against the account (when, from where) and a wrong password or code
    is counted; a good sign-in starts the count again. A frozen account that gives the right password
    is told why it is frozen.
  - The audit trail now remembers the network address of every entry made from here on. It is part
    of the stored entry but not part of the hash, so entries written before it existed still
    verify. The office never sees it.
  - The entries the Control Room writes about itself are kept from the people they concern: freezing,
    signing out or re-roling an admin or a treasurer is readable only by the super admin (the same
    rule that already hid role changes), and so are previewing, checking the chain by hand and
    taking the full export. Going through closed books, merging and reinstating stay readable by the
    committee, because they are decisions the committee should be able to see.
  - The audit screen reads the new group-wide entries as sentences ("went through closed books:
    Receipt 0412 was 600", "merged two member records") and names a lever when it moves
    ("maintenance mode"), instead of a blank line.
  - A save that is refused on purpose (maintenance, or a closed members' area) is never kept in the
    offline outbox to be replayed later. The ledger's "no signal, kept, will send" promise is for
    network failures; keeping a write somebody has just been told cannot be saved would be a lie.
  - One small existing fault was fixed on the audit screen: the little flag labels on each entry
    were list items inside list items, which browsers complain about.

HOW IT WAS PROVED

  Backend        29 checks through the real API and a real database in the new
                 test/integration/superAdmin.test.js, plus 16 that need no database in
                 test/superAdmin.test.js. Among them: a frozen or signed-out account stops on its very
                 next request; a preview cannot write and cannot reach the Control Room; closed books
                 stop the treasurer on contributions, ledger logs, a collected week, expenses and a
                 voided fine, stop the super admin until a reason is given, and put that reason in the
                 trail; maintenance lets reads through and stops writes; a restore refuses without
                 maintenance mode, the word and the password and then brings back a lost member; a
                 merge moves the money; the reset clears money and nothing else; and every route under
                 /api/superadmin is found behind the super admin guard.
  Rehearsal      all 18 suites in test/integration pass against a real MongoDB (none of the existing
                 ones needed changing).
  Backend unit   the whole existing suite still passes, with the new tests in it.
  Screens        the real screens were run in a browser-like environment against the real server and a
                 real database (not kept in the repository): the Control Room opens and every section
                 is there; switching maintenance mode on puts the banner on every screen and off takes
                 it away; a switch is saved; freezing needs a reason and is shown against the account;
                 previewing shows the other role's menu and exiting puts the real session back;
                 picking two members previews a merge; closing the books saves; a save into closed
                 books asks the super admin why, leaving it closed changes nothing, and giving a
                 reason lets the same save through and records it; the audit screen opens an entry
                 from a link and flags it. No warnings were raised by the page.
  Frontend       101 checks pass, 12 of them new (the closed-books prompt repeats the same request
                 exactly once with the reason attached, a role that was not offered the way through is
                 never asked, an expired preview puts the real session back, a refused save is not
                 queued).
  Download size  the members' page is 149.9 KB gzip against the 150 KB limit CI enforces. The
                 Control Room is its own lazy chunk (14 KB gzip) and no member downloads it, but the
                 sign-in plumbing and a few styles that every page shares grew the members' page by
                 0.6 KB, which is most of the 0.7 KB it had to spare. The next thing added to that
                 page will need something taken out of it.

WHAT IS STILL OPEN

  - The danger zone's wording ("rehearsal") is from the newer copy. If this group is already live,
    the button is still the right tool for clearing money, but the committee may want the word
    changed; it is in one place (backend/src/controllers/dataRecoveryController.js and
    ControlDanger.jsx).
  - Replace-everything restore is deliberately not on the screen. If a full restore to the moment of
    a backup is ever needed, it is done from the command line with two flags.
  - Merging does not move the failed passbook-try records that name the duplicate; they are a record
    of attempts, not of money, and age out after ninety days.

FILES

  backend/src/routes/superAdminRoutes.js                NEW - every route behind the super admin guard
  backend/src/controllers/controlRoomController.js      NEW - the overview, the permission grid, the by-hand chain check
  backend/src/controllers/accountControlController.js   NEW - sign out, freeze, change role, preview
  backend/src/controllers/groupControlController.js     NEW - maintenance, closing the books, switches, jobs, audit powers
  backend/src/controllers/dataRecoveryController.js     NEW - look inside a backup, restore, the danger zone
  backend/src/controllers/memberMergeController.js      NEW - merge two members, reinstate one
  backend/src/middleware/maintenance.js                 NEW - read-only for everyone but the super admin
  backend/src/middleware/periodLock.js                  NEW - closed books, with the accountable way through
  backend/src/middleware/membersArea.js                 NEW - the members' area switch
  backend/src/middleware/auth.js                        frozen, signed-out-everywhere, preview, last seen
  backend/src/models/AuditReview.js                     NEW - flags on audit entries, outside the chain
  backend/src/models/User.js, Settings.js, AuditLog.js, SecurityEvent.js   the new fields
  backend/src/utils/overrides.js, reauth.js, permissionMatrix.js, requestContext.js   NEW
  backend/src/utils/restore.js                          NEW - reading and writing a backup, shared with the command line
  backend/src/scripts/restoreBackup.js                  now uses the shared restore
  backend/src/controllers/authController.js             sign-in bookkeeping, frozen accounts, banner and preview in /me
  backend/src/controllers/auditController.js            the address, its filter, review badges (super admin only)
  backend/src/controllers/constitutionController.js, notificationController.js,
    backend/src/utils/fineEmails.js, backend/src/jobs/reminderJob.js, backend/src/jobs/index.js   the switches, paused jobs
  backend/src/utils/auditFlags.js, auditVisibility.js, auditLogger.js   sentences, what the office may read, the address
  backend/src/routes/contributionRoutes.js, expenseRoutes.js, ledgerRoutes.js, fineRoutes.js   the closed-books guard
  backend/src/app.js                                    the guards and the mount
  backend/test/superAdmin.test.js                       NEW - 16 checks, no database
  backend/test/integration/superAdmin.test.js           NEW - 29 checks, real database
  frontend/src/pages/ControlRoom.jsx                    NEW
  frontend/src/components/control/                      NEW - the eight sections, the confirm dialog, the closed-books prompt, the entry reader
  frontend/src/components/layout/StatusBanners.jsx      NEW - the maintenance banner and the preview bar
  frontend/src/services/preview.js                      NEW - start and leave a preview
  frontend/src/utils/timeAgo.js, auditDiff.js           NEW
  frontend/src/services/api.js, context/AuthContext.jsx   the closed-books prompt, the parked session, maintenance and preview state
  frontend/src/pages/AuditTrail.jsx                     address filter, read an entry as stored, flagged badge
  frontend/src/App.jsx, components/layout/AdminLayout.jsx, navItems.jsx, services/prefetch.js   route, menu entry, banners
  frontend/test/controlRoom.test.js                     NEW - 12 checks
  ROLES_AND_PERMISSIONS.md, README.md, ADDING_NEW_ROLES_GUIDE.md, backend/.env.example   documented


SIX MORE THINGS: LOANS, SPENDING APPROVALS, EMAILED STATEMENTS, BACKUPS THAT SURVIVE A FREE HOST,
ERROR ALERTS, AND A TRUTHFUL "LAST SEEN"
=================================================================================================

Written for the committee. Each one says what it does, why, and what to know.

1. LOANS TO MEMBERS  (Loans, in the Money menu)

   What it does. A member can borrow from the group. The treasurer records the amount, the interest
   (one flat percentage on the amount lent, charged once - not per month) and the number of months, and
   the system works out the monthly instalment and the date each one falls due. Repayments are recorded
   as they come in. The screen shows what is out on loan, what is still to come in, who is behind and by
   how much and for how many days, and the interest earned. A member's own page shows his loans. There
   are no guarantors; that was the committee's choice.

   Why it matters. Until now a loan was a payment out of the "refunds and loans" fund with a note, and
   nothing tracked what came back. Now every loan has a number, a schedule and a balance.

   The important part - it does not disturb the group's figures. Money lent is counted as "owed back",
   not "spent", so what the group holds does not drop when it lends. Each repayment gives back its share
   of principal (which reduces what is owed back) and only its share of interest counts as income. So the
   group holds exactly the interest more, never the principal twice. This was checked to the cent through
   lending, repaying, paying off, taking a repayment back, and cancelling: every existing figure ends up
   exactly where it should.

   Rules worth knowing.
     - Each repayment is split in the proportion the loan was priced in, so however the member pays
       (in full instalments, odd amounts, all at once) the principal and interest add up exactly.
     - Paying more than is owed is refused, with the figure.
     - Only the most recent repayment can be taken back; a loan with nothing repaid can be cancelled
       with a reason, and the books forget it.
     - A loan counts as behind once an instalment's date has passed and the total paid does not cover it.
       The Control Room says when any loan is behind.
     - A member with a loan out cannot be resigned without writing down what became of it, as with money
       he holds or fines he owes.
     - Lending follows the same rules as other money: the closed-books lock, the "more than the fund
       holds" tick, the spending limit (below), and every step is in the audit trail.
     - CHOOSING THE LOAN FUND IS AN ADMIN'S DECISION, NOT THE TREASURER'S. The first time, the group has
       to say which fund is its loan fund. Doing so changes how money ALREADY paid out of that fund is
       counted (it stops being "spent" and becomes "owed back"), which raises what the group is shown as
       holding. The screen says by how much and asks for confirmation before anything changes.

   Not done: writing off a loan nobody will repay. It needs the committee's decision on how to show the
   loss; until then a loan stays on the books until it is repaid or, if made in error, cancelled.

2. A SPENDING LIMIT  (Settings -> Spending limit)

   The group sets a figure (0 means none, which is how it starts). Above it, an expense - and a loan -
   must say which minute approved it, in an "Approved in" box that appears only for amounts above the
   limit. It shows on the expenses list and in the workbook. It does not check that the approval was real;
   it makes sure somebody wrote down which one, so it can be found in the minutes and argued in a meeting.
   Correcting an old expense is never held up for an approval it never had, unless the correction raises it
   past the limit.

3. EMAIL A MEMBER HIS STATEMENT  (Email statement, on the member's page)

   Sends his own copy of his statement, as a PDF attachment, for whichever period is chosen beside the
   button, to the address on his record. It is the same document his own passbook downloads. It will not
   send when there is no usable address or he has switched emails off, it sends at most three a day to one
   member, and every send is in the audit trail. It works through whichever mail service the group uses.

4. BACKUPS THAT SURVIVE A FREE HOST  (important if the group stays on Render's free plan)

   The problem. On a free Render instance the server's disk is wiped on every deploy and restart, so the
   nightly backup files were wiped with it. They were a copy on the same machine, not a backup. And the
   instance goes to sleep when nobody is using it, so a "02:00 backup" could simply not happen.

   What was done.
     - Each nightly backup is now ALSO compressed and stored, privately, in the same Cloudinary account the
       photos use. It cannot be reached by an address; only the super admin can download it, through the
       system. The newest 14 are kept. The Control Room lists them, downloads one, and restores from it.
       It warns when the off-server copy is missing, failed, or more than three days old.
     - An address exists that an outside timer could call (GET /api/cron/tick, with a secret) to run a
       missed job. THE GROUP HAS DECIDED NOT TO USE IT. Keeping a free instance awake with a pinger spends
       the month's free hours and the service is then switched off, so no timer is set up and the secret
       (JOBS_CRON_TOKEN) is left unset, which makes the address not exist at all.
     - What that means in practice: the 02:00 backup only happens if the server happens to be awake at
       02:00, and on the free plan it usually is not. Take the backup by hand instead - Control Room ->
       Backups -> Run now on nightly-backup makes the copy and sends it off the server in one go. Do it
       after any day money was recorded, and before anything risky. The Control Room warns when the
       newest off-server copy is more than three days old; that warning is the reminder.
     - Limits to know about: Cloudinary's free plan allows about 10 MB for one file. How big the group's
       real backup is when compressed depends mostly on the scanned documents in the vault, and was not
       measured (the test database was tiny); it grows as documents and members are added, and the
       Control Room names the problem if an upload is ever refused for size. A free MongoDB Atlas cluster has no backups of its own, so
       this copy is the group's only protection against losing the database.

   A caution from building it: the first test runs of this feature uploaded test backups (made-up members,
   no real data) to the group's real Cloudinary account, because the developer's configuration was loaded.
   They were found, listed, and removed the same day, and the code now refuses to touch a real account
   while running tests.

5. ERROR ALERTS  (Control Room -> Server errors)

   Whenever the server itself fails (not a mistyped form: a fault), it is recorded, grouped by what and
   where, counted, and the super admin is emailed once per distinct fault per six hours. The Control Room
   lists the last week's. No outside service is needed. It cannot see a server that is down or asleep (an
   uptime monitor could, but it would keep the free instance awake and spend its hours, so none is used).

6. "LAST SEEN" TELLS THE TRUTH  (Control Room -> Accounts)

   Sign-ins were only recorded from when the Control Room was added, so accounts that had been in daily use
   read as "never signed in". Those accounts now get a last-seen time from the audit trail (the newest thing
   each one did), and an account with nothing on file says "no sign-in recorded yet" instead of "never". The
   "created a week ago and never used" warning no longer fires for accounts that simply pre-date the tracking.

ALSO

   - The admin screens now load as one separate piece the moment someone goes to /admin. Before, the table
     of every admin address was carried by every member who only wanted to check a balance. The members'
     page is now 148.7 KB against its 150 KB limit, with 1.3 KB to spare; it had been down to 0.1 KB.
   - The audit screen's flag labels were list items inside list items; fixed.

HOW IT WAS PROVED

   Backend: all 20 rehearsal suites against a real MongoDB pass (195 checks), including 10 new for loans
   (every figure checked at every step), 6 for emailed statements, 4 more for spending limits, and new
   ones for the off-server copy, the timer address, the error recorder and the last-seen fix; 362 tests that
   need no database also pass. Loan arithmetic has its own 8 tests, including odd amounts in awkward orders
   that must still add up to the cent.
   Screens: the real screens were driven in a browser-like environment against the real server: opening
   every admin address and being turned away by the role guard where it should, then the whole of lending
   (make the loan fund, pick the member, read the terms back, lend, repay, see the split, take it back,
   see every figure return). No warnings. Not yet looked at in a real browser or on a phone.
   Off-server backups were checked against the real Cloudinary account: upload, listing and a signed
   download all work (the first download method tried was refused by the service and was replaced).

WHAT THE GROUP HAS TO DO

   - Choose the loan fund (Loans -> Lend to a member) before the first loan.
   - Optionally set a spending limit (Settings).
   - On the free host: do NOT set JOBS_CRON_TOKEN or create timers. Instead, run the nightly backup by hand
     (Control Room -> Backups -> Run now) after any day money was recorded, and before anything risky.

THE LINE RISES BY THE FULL CONTRIBUTION AGAIN, AND THE SETUP SAVE IS GUARDED (2 NOV 2026)

  The group's paper register adds the whole weekly contribution to its line every week (114,600 in
  week 92, 123,600 in week 98, 125,100 in week 99), so the line follows it: utils/reminderLimit
  lineStep is weeklyAmount again, not weeklyAmount - chaiAmount. The entry above is the history of
  the other rule. A member who pays in full nets 1,400 after the tea, so he drifts 100 a week below
  the line with nothing owed - by the group's decision, and nobody is chased for it (he is not behind).

  RESETTING THE BOOKS TO THE PAPER REGISTER
  backend/src/scripts/resetToPaperSheet.js (npm run ledger:reset-to-paper, dry run by default) takes
  the register's PREVIOUS column from backend/data/paper-sheet-week98.json (gitignored: it holds real
  names and amounts), makes the week the register closed the opening week, sets every opening balance,
  clears the contribution rows, voids the fines and members' fine debits, sets the Tea, Registration
  and Resignation funds so they read the register, backs everything up first, audit-logs each change,
  and re-reads every member through the ledger engine - it fails loudly if any figure differs.

  THE SETUP SAVE (PATCH /api/ledger/setup)
  - A balance below nothing or past a billion is refused whole (utils/money readAmount, now shared).
    The model's min/max only run on save(), and this write is an update, so nothing held the range.
  - Tea larger than the weekly amount is refused.
  - A request refused part-way no longer leaves its cycle figures in the cached settings document:
    everything is read and checked first, applied together, and the cache is dropped if the save fails.
  - Closed books now hold the setup like any other money write (periodLock('setup')): a save that
    really changes a cycle figure or a balance is a 423 for the office, and goes through for the super
    admin with a written reason. Saving the screen with nothing altered still works.

  Dependencies: npm audit fix cleared six advisories (multer, body-parser, qs, nodemailer,
  sanitize-html, deepmerge); the front end's react-router advisory needs a major upgrade and is
  not applied.

  Tests: test/integration/setupGuards.test.js (new), test/money.test.js, test/reminderLimit.test.js,
  test/memberLedger.test.js.


EVERY FILE OVER 600 LINES, SPLIT BY JOB (2 NOV 2026)

  Sixteen files had grown past 600 lines, each holding a dozen unrelated jobs. Each is now a folder of
  small files, one per job. The original path stays and is only the index (backend) or the page
  itself (frontend), so every route, script, test and router import is unchanged.

  Backend (9 files, 2 passes)
    controllers/member/        common, read, write, register, profile, statements, gate
    controllers/report/        performance, summary, monthly, contributions, member, fines, print
    controllers/ledger/        read, logs, week, setup
    controllers/auth/          common, signIn, admins, twoFactor, passwordReset
    controllers/fine/          common, read, office, payments
    controllers/notification/  dues, read, send
    utils/mailer/              providers, config, api, smtp, send, failures, templates
    utils/meetingReport/       data, format, layout, sections, pdf
    utils/fineReport/          format, layout, single, group

  Front end (11 pages; each page file stays the default export and loses its big JSX sections)
    pages/reports/ (Reports 1,159 -> 283 lines)        pages/memberDetail/     pages/memberLedger/
    pages/constitution/   pages/financeSetup/   pages/minutes/   pages/fines/   pages/expenses/
    pages/disciplinary/   components/members/memberForm/   components/public/records/
  A section receives exactly the variables it reads from the page as props (1 to 25 of them); helpers
  two sections share live in that folder's shared.jsx.

  HOW IT WAS DONE, AND HOW IT WAS PROVED
  The cuts were made with a parser and scope analysis, not by hand, so each new file imports exactly
  what it uses; the dependency graph has no cycles. Then:
    - no undefined or unused names anywhere (lint pass), unit tests (584 backend, 105 front end), the
      production build, and all 22 integration suites through the real routes;
    - the 11 pages were opened in a real browser against a throwaway database: every tab, a payment
      added in the ledger, an expense recorded, a minute opened, the members' sign-in and the
      constitution. 12 of 12 interactions passed with no console errors;
    - screenshots of 18 page states were taken from the ORIGINAL code and from the split code on the
      same data and compared pixel by pixel: no difference anywhere except the 36x36 logo tile, which
      renders in several variants within either build (load timing).
  The browser pass caught a real fault in the first attempt that lint and the build could not: a
  section was handed the browser's own window.performance instead of the page's performance state,
  because a browser global shares the name. The tool now treats any name the page declares as its own.

  THE CONSTITUTION PAGE, TAKEN FURTHER (2 NOV 2026)
  pages/PublicConstitution.jsx was still 597 lines because its logic (the ID gate, the document fetch,
  the member's decisions, search, open/close and scroll tracking) sat in the page itself. That logic is
  now three hooks in pages/constitution/ - useConstitutionAccess, useConstitutionDecisions and
  useConstitutionReader - copied over line for line, and the locked screen is ConstitutionGate. The
  page file is 180 lines and only arranges the screen; the largest file in the folder is 319.
  Proved in a real browser with a four-chapter constitution loaded, on desktop and on a phone-width
  screen: the gate (malformed ID, unknown ID, the right ID), search and Escape, expand all, chapter
  navigation, approving a chapter, rejecting one with a reason, back to top. The same test on the
  original code gives the same results, and 20 of 22 screenshots are pixel-identical; the other two
  differ from themselves between runs of the ORIGINAL code, so they say nothing about this change.


  Also: three copies of the same compact figure tile and two of the same icons became
  components/shared/CompactStat.jsx and icons.jsx; dead imports and variables found by the lint pass
  were removed.


ISSUING A FINE RESPECTS CLOSED BOOKS (3 NOV 2026)

  Settling, undoing and voiding a fine were already held by the period lock (Control Room -> Close the books),
  but issuing one was not, so a fine could still be back-dated into a period the committee had agreed. POST
  /api/fines now runs through periodLock('body'): a fine dated on or before the closed day is refused with the
  same message as any other money write, and the super admin can still go through with a written reason, which
  is recorded. A fine dated after the lock, or with no date (today), is unaffected.

  backend/src/routes/fineRoutes.js; test/integration/fineLock.test.js (four cases).

THE MEMBER LEDGER SHOWS THE EXPECTED FIGURE (3 NOV 2026)

  The treasurer's member ledger showed what a member holds and the weekly 1,500 expectation, which reads 0
  until a week has closed. It did not show the figure the group actually measures him against: the money line
  for the week (123,600 in week 98, 125,100 in week 99). A new tile, "Expected by week N", now shows it, with
  how far he is below or above it (below is what the group calls a debt, at or above is extra), and the
  explanation under the tiles says the same in a sentence. Nothing is shown when the line is switched off.
  The comparison is utils/linePosition (pure, tested); the figure itself is the server's own, already on the
  ledger payload, so every screen agrees.

  frontend/src/pages/FinanceMemberLedger.jsx, src/utils/linePosition.js, test/linePosition.test.js.

THE GROUP'S RULE ON THE LINE, SAID PLAINLY (3 NOV 2026)

  The group's rule: everybody is expected to be level with the week's line, whenever they joined. A member
  ABOVE it who pays nothing in a week is fine; a member BELOW it who pays nothing is fined (clause 7.5).
  The engine did not know this: a closed week with nothing paid was flagged for the fine for everybody. Now
  (utils/memberLedger) the flag is lifted for a member at or above the line, judged by the same comparison
  every other screen makes (what he holds now against this week's line). With the line switched off nobody
  is covered and the flag applies to everyone, as before. The week itself still reads as missed, and the
  arrears are unchanged; only the fine flag moves.

  The member ledger says it in words for each case: below the line he must contribute every week and an empty
  week is fined; at the line or above he is not required to contribute weekly and is not fined. The tile that
  put a money amount under a "weeks" heading is now "Due from closed weeks"; the explanation under the tiles is
  rewritten more plainly, and the "this figure used to read" note only appears when it differs.

  The group overview now says when the members' money includes members who are no longer active ("includes
  Ksh 138,350 still held for 1 member who is no longer active"), which is why that figure is more than what the
  active members hold between them. utils/carriedIn reports it; it stays inside the members' total.

  backend: utils/memberLedger.js, utils/carriedIn.js, controllers/overviewController.js and report/summary.js;
  frontend: pages/FinanceMemberLedger.jsx, components/public/GroupOverview.jsx.
  tests: test/memberLedger.test.js (three cases), test/integration/carriedIn.test.js.

REPORT WORDING AFTER A RE-BASE (3 NOV 2026)

  After the books were re-based to the paper register, the reports read oddly: "Total contributed (all time)"
  was almost entirely money the members and funds already held, and "N members are yet to contribute" read as
  though everybody was delinquent. Wording only, no figure changes:
    - "Total contributed (all time)", "Paid between them" and "Collected, all time" are now "Brought forward +
      paid in" (the summary, the performance tab and the Control Room overview);
    - "N of M active members are yet to contribute" is "... have paid nothing since the books opened";
    - the empty monthly report says "No payments logged since the books opened. Earlier months are in the paper
      ledger and the backups."

  frontend: pages/reports/SummaryTab.jsx, MonthlyTab.jsx, PerformanceTab.jsx; components/control/ControlOverview.jsx.

THE MEMBER LEDGER'S WEEKS TABLE NO LONGER LISTS EVERY WEEK (3 NOV 2026)

  The week-by-week table on a member's ledger printed every week before the cycle (1 to 97) as a row saying
  "counted in his carried-in money", on top of the live weeks: about a hundred rows, burying the week that is
  running. Now the live cycle shows its latest 8 weeks (with "Show all N weeks of this cycle" when there are
  more), and the weeks before the cycle fold behind one line - "Weeks 1-97 ran before this ledger opened.
  Their money is already inside the Ksh X brought forward, so they are never scored again. Show the other N
  weeks". A week before the cycle in which money WAS collected (the one-time week 91 entry) always stays on
  show. The shared schedule table on the member record and the passbook already folded its history.

  frontend/src/pages/memberLedger/LedgerEntries.jsx. Checked in a browser at phone width: 4 rows when first
  opened, the toggle shows the other 96 weeks and folds them again.

THE MEMBER LEDGER'S "EXPECTED", IN THE WAY THE HERITAGE SYSTEM SHOWS IT (3 NOV 2026)

  The client asked for the expected figure to look like the one in the Heritage (New Chama) system. On Finance ->
  click a member: a plain "Expected" tile (the week's line, 125,100 in week 99) that says how it is made up and what he
  holds against it; a short status line that is always visible and states the group's rule for his side of the line
  (below: he must contribute every week and an empty week is fined; at or above: he is not required to and is not
  fined); and the long explanation moved into a collapsible "The sum, in words", closed to begin with.

  Heritage's own "Expected" is the cumulative dues (joining fee plus the weeks that have closed). This group's
  expected figure is the line, as on the paper ledger's header, so the pattern is borrowed and the number is ours;
  the tile "Due from closed weeks" next to it keeps the weekly-dues figure. The Wazo Moja palette is kept.

  frontend/src/pages/FinanceMemberLedger.jsx. Checked in a browser along the route Finance -> click a member, for a
  member below the line and one above it.

THE EXPECTED FIGURE ON THE MEMBERS' PASSBOOK TOO (3 NOV 2026)

  The same expected figure the treasurer now sees on the member ledger is on the members' own passbook. In the
  position card, under the money he holds: "The group's line for week 99 is Ksh 125,100." followed, in words
  addressed to him, by what the group's rule makes of his side of it - below the line: everyone is expected to
  be level with it, so he contributes every week and a week with nothing paid is fined (clause 7.5); at or above
  it: being ahead, he is not required to contribute weekly and is not fined for a week with nothing paid. And an
  "Expected" entry in "Your details" (the line, how it rises, and what he holds against it).

  The green "Up to date - nothing owing in arrears" is no longer shown to a member below the line, because the
  line just above it tells him he is behind and the two would argue. Nothing changes for a member at or above it.

  No backend change: the passbook already receives what he holds, the line, the week and the weekly amount.
  frontend/src/components/public/PassbookCard.jsx. Checked as a member, with an ID, below and above the line.

RAISING THE WEEKLY CONTRIBUTION FROM A GIVEN WEEK (3 NOV 2026)

  The weekly amount was one number for all time, so changing it rewrote history: weeks already asked at 1,500
  would suddenly have asked 2,000, a member who had paid in full would read as short, and the group's line would
  jump for the weeks behind it (week 99 would have read 125,600 instead of 125,100). It is now a dated change:
  "from week N the weekly amount is X". Every week before N keeps what it asked, what members paid stays paid,
  and the group's line rises by the new amount each week from N. The tea does not change with it.

  HOW IT WORKS
    - Settings keeps the amount the cycle OPENED with (weeklyAmount) and the dated rises (weeklyAmountChanges:
      fromWeek, amount, who, when, why). utils/weeklyAmounts holds the three helpers every part reads (the
      amount for a week, the sum over weeks, a clean list); it has no requires, because weekCycle and
      reminderLimit both need it and one already requires the other.
    - The line is 123,600 at week 98 plus, for every week after it, THAT week's amount: 125,100 in week 99, and
      with 2,000 from week 103, 131,600 in week 103 (not 133,600), 133,600 in 104.
    - Each week of a member's ledger carries the amount it asked (weeks[].weeklyAmount). The closed weeks'
      total (required), each week's paid / partly paid / short, the arrears, the weekly schedules and the weekly
      reconciliation all read that week's own amount. config.weeklyAmount still means what is asked THIS week, so
      every screen that says "the weekly amount" stays right after a rise.
    - Finance -> Setup has "Change the weekly amount from a week": the amount, the week it starts from (this week
      or later: a week that has closed cannot be changed), and an optional reason. It PREVIEWS first ("From week
      104 each member is asked 2,000 instead of 1,500. The group's line in that week goes from 132,600 to
      133,100") and saves only on confirmation. A change can be replaced or taken back until its week closes, and
      one whose week has closed stays. Every change and every take-back is in the audit trail, and closed books
      hold a change that starts inside the closed period (the super admin can go through with a reason).
    - The opening amount cannot be overwritten once a week has been asked at it (PATCH /api/ledger/setup refuses
      it, and its box is greyed out); a rise goes through POST /api/ledger/weekly-amount instead.
    - The log-a-payment form works out what is still due for the chosen week from THAT week's amount.

  PROVED, NOT ASSUMED
    With no rise scheduled the new backend and the one that was live gave identical answers to 38 requests
    (dashboard, every ledger, reports, reminders, passbook, weekly reconciliation, control room) on the same
    data; the only differences were the new per-week amount field and the folder each test server ran from.
    10 unit tests (the helpers, the line, a member's ledger across a rise, the schedule) and 10 integration tests
    (preview saves nothing, refusals, no retroactive effect, replace and take back, the lock, the opening-amount
    guard, the reconciliation) pass, with all 25 integration suites and the front end's 114 tests. The screen was
    walked in a browser: preview, a refused closed week, confirm, the ledger unchanged, take back.

  backend: utils/weeklyAmounts.js, weekCycle.js, reminderLimit.js, memberLedger.js, weeklySchedule.js,
  weeklyReconciliation.js, ledgerTypes.js, models/Settings.js, controllers/ledger/weekly.js and setup.js,
  settingsController.js, controlRoomController.js, middleware/periodLock.js, routes/ledgerRoutes.js.
  frontend: pages/financeSetup/WeeklyAmountSection.jsx, FinanceSetup.jsx, FinanceMemberLedger.jsx,
  memberLedger/AddLogForm.jsx, components/shared/ReminderSettingsPanel.jsx.
  tests: test/weeklyAmounts.test.js, test/integration/weeklyAmount.test.js; setupGuards.test.js updated for the
  guard on the opening amount.

- Dated weekly amount, follow-up (2026-11-03, after comparing with the Heritage version). The contribution import template
  (the legacy bulk-import sheet) now prefills the weekly column with the amount the running week asks, not the contribution
  type's stored copy, which only refreshes when the figures are saved and so falls behind once a dated change reaches its
  week. OPERATIONS.md has a new section 7 saying how to change the weekly contribution, take a change back, and what the
  screen refuses. backend: controllers/contributionController.js.

THE ATTENDANCE REGISTER A MEETING IS SIGNED ON (30 NOV 2026)

  The register the office keeps is a spreadsheet (Members -> Export Excel): every member, what each has
  contributed, where each stands. It is not the register anybody carries to a meeting,
  which answers one question at the door - is this the person in front of me - and gives each member a
  line to sign. Members -> Attendance register prints that register: A4 portrait, on the group's
  letterhead, a row of just four things - No., Name, ID no., Phone - and a ruled line under "Signature".

  The members on the roll, down the alphabet - how the office reads its own book, and how the register it
  replaced was set, so a man looks for his line where he has always found it - and then the line the
  client's register signs off under, kept last on the page by Member.attendanceRollLast. Three things
  keep a name off the register: `active` (a
  member who has resigned is not expected at the meeting, and the workbook still accounts for him) and
  Member.attendanceRoll, which is on by default. That flag is what takes a member off the register
  without resigning him: his contributions, his fines and what the group holds for him are left exactly as
  they are, he simply has no line to sign - for a roll the client keeps to a fixed list, or a name struck
  off it.
  "npm run members:roll -- --off "<name>"" shows what it would do, --apply does it and --on puts him back; the
  names are matched as stored (case and doubled spaces ignored), and one name that is not on the books
  refuses the whole run rather than half-doing it. The line the client's register signs off under is moved
  to the foot of the register with "npm run members:roll -- --last "<name>" --apply", and --not-last puts
  him back in the alphabet: the register ends where the group's own book ends, rather than wherever a
  surname files.

  A member with no ID, or one whose ID holds a note ("not yet issued"), still gets a row printing exactly
  what the office typed: hiding either would make the register look complete while somebody is still to
  be chased. A member with no reg no yet is simply filed by his name, like everybody else.

  The ID is on this register because at a meeting it is checked against the member's card - the one
  field on the page that is nobody's business but the office's. That makes it the most sensitive page the
  system prints, so it
  is open to the same three roles as the rest of the register (super admin, admin, treasurer - the secretary,
  who reads the register but does not keep it, is refused), and its letterhead says "Office copy - contains
  ID numbers" so a copy left on a table is recognisable for what it is.

  Above the first name: the meeting's date (today when it is printed, or the day the office names), the
  group's week number for that day, and a ruled gap for the venue. Under the last name: "Members present:
  ____ of N" and a line each for the Secretary, the Chairperson and the Treasurer - a register that cannot be
  signed is a list of names, not a record of a meeting. A day that does not exist (31 April) is refused
  rather than rolled forward into May, the same rule the member form and the spreadsheet import follow. A
  roster too long for one page continues with the column headings repeated, and every page is numbered out
  of the total, so a loose sheet can be put back in order.

  backend: utils/attendanceRegisterPdf.js (new; each row is measured before the stripe is drawn, so a long
  name or an ID holding a note wraps inside its own column), controllers/member/register.js,
  controllers/memberController.js, routes/memberRoutes.js - GET /api/members/attendance-register with an
  optional ?date=YYYY-MM-DD, beside /export and behind its role gate - models/Member.js (attendanceRoll,
  attendanceRollLast) and
  src/scripts/setAttendanceRoll.js (new) - npm run members:roll. frontend: pages/MembersList.jsx (a
  third button beside Import and Export Excel, in the same two-column row). tests:
  test/attendanceRegister.test.js (12 checks on the page itself) and test/integration/attendanceRegister.test.js
  (4 checks through the endpoint: who the roll leaves out, the date and week line, the refused day, the role
  gate).

  Not looked at: the sheet coming out of a printer. The PDF and every word on it were read back, not paper;
  the button row was compiled and built clean, but not looked at on a phone.

A RECEIPT NUMBER ALWAYS HAS A PAGE BESIDE IT - ON EVERY WAY MONEY COMES IN, AND THE UNDO TAKES IT BACK
=======================================================================================================

  What it was. Receipts existed, and they were right on the one path they were written on: a payment
  logged at the counter minted R-000NN, filed the page and mailed the statement. The other ways money
  arrives had been added one at a time and each had stopped short - a week collected for the whole group
  filed nothing, a batch typed into the logging grid filed nothing, the interest booked by a loan
  repayment filed nothing, and taking a payment back out left its receipt behind on the register, so a
  member could come back holding a receipt for money the books had already given back.

  What it does now. One rule, held on every path: a number that is minted has a page filed beside it, and
  money that is reversed takes its page with it. Nothing about how the money is logged changed; the
  receipt work is added after the money is committed, so a page that cannot be drawn is reported as a
  count (`receipts: { issued, failed }`, or `{ issued, failed }` where the route answers in that shape)
  and a line in the request log - it never fails the request that took the money.

    - the logging grid (`POST /api/contributions/bulk`): one receipt per cell, no statements and no
      emails - a batch is one office action over thirty members, and thirty-two statements in one
      request would hold the screen and mail people who did not ask.
    - collecting the week (`POST /api/ledger/collect-week`): one per row, so a member who pays weekly and
      tea in the same week holds two receipts for two payments, and the response says what was filed.
    - the interest a loan repayment books (`POST /api/loans/:id/repayments`): a receipt for the payment
      the member made, no fresh whole statement.
    - undo: `DELETE /api/contributions/:id` now deletes the payment's receipt inside the same
      transaction and answers `{ ok: true, receiptsRemoved }`; `DELETE /api/ledger/collect-week` answers
      `{ removed, receiptsRemoved }`; taking a repayment back does the same. The number stays spent - a
      gap in the book can be explained, two receipts with one number cannot - and each removal is on the
      audit trail. This is the part that had to be fixed last: a single payment deleted from the ledger
      was the one undo that left its receipt standing, which made one-off deletes behave differently
      from undoing a whole week.

  Books that predate receipts. A group that has been keeping the books in this system for months has
  payments with no numbers and numbers with no page. `npm run receipts:backfill` does both jobs and is a
  dry run until `--apply`: it numbers the payments that have none, oldest first by payment date, and it
  files the page for every numbered payment that has none. It never renumbers a payment that already has
  a number, because somebody may be holding that paper - so when a payment older than the newest number
  on the books turns up afterwards, it stops the numbering and says so, in the dry run as well as the
  real one, and `--apply --force` numbers them after the existing ones instead (honest, and out of date
  order). A payment newer than every number already handed out - one more week logged after the sweep -
  is numbered without any decision. A refusal stops the numbering only: the pages for payments that
  already carry a number are filed anyway, because a number with nothing behind it is the gap the
  command exists to close, and how the old payments get numbered is a separate decision. Soft-deleted
  payments are left unnumbered. The
  second run changes nothing. The pages carry the day the money came in, no name in the "received by"
  line, and are credited on the audit trail to the account that owns the system rather than to no one.

  Run over a link that drops. This command is meant to be run once, from a laptop, against books that are
  in use, and the first real attempt to apply it died with `connection 1 to 159.143.51.12:27017 closed`
  before it wrote anything. Numbering a payment and filing its page are separate writes and every one of
  them is safe to repeat, so a dropped socket is now tried again: three attempts, two seconds apart and
  then four, each announced, and if it still cannot get through the operator is told to run the same
  command again - never handed a half-finished register and a stack trace. The failures worth retrying are
  named in utils/receiptBackfill.js beside the work that survives them, and a failure that is a fact about
  the books (a duplicate key, a validation error) is not retried at all.

  When there is no terminal at all. The production host is on a free plan with no shell, and the office
  line dropped the only run that had been attempted, so the same sweep is now a super-admin action in the
  Control Room: `GET /api/superadmin/receipts/backfill` is the look (writes nothing, says what a run would
  do, refusal included) and `POST /api/superadmin/receipts/backfill` with the password is the run. It is the
  same function underneath - utils/receiptBackfill, not a second implementation - so the button and the
  command cannot drift apart; the command stays the better way when there is a terminal open, because it can
  be read line by line before anything is written. Three things it does that the command does not: the pages
  it files are credited to the super admin who pressed it rather than to the account that owns the system;
  the reply reports the books as they are after the run, read back rather than inferred from the plan it
  started with (otherwise the panel would show the list it had just emptied); and a second press while a run
  is in flight is refused outright rather than run twice. Beside that, the numbering write now only lands on
  a payment that still has no number, so two runs can never mint two numbers for one payment - the extra
  number is spent and shows as a gap, which is the one thing a book can explain. Once there is nothing left
  to do the panel says so in a line and stays out of the way.

  backend: controllers/receiptBackfillController.js (NEW), routes/superAdminRoutes.js (two routes added
  under the existing super-admin guard, so they were protected before they were written),
  utils/receiptBackfill.js (takes `auditedAs`; the numbering write is guarded on "still unnumbered") -
  frontend: components/control/ControlData.jsx (one card in Backups, restore and jobs, with the password
  asked for again because a number once handed out is never renumbered). tests:
  test/integration/receiptsControlRoom.test.js (NEW - 5 checks: everyone but the super admin refused and the
  look writing nothing, the password asked for again, oldest-first numbering with a page for each and the
  audit trail naming who pressed it, the second press doing nothing at all, a number that already exists
  getting its page and keeping its number).

  Not looked at: the panel on a real deployment. It is behind the deploy, and the live books are the first
  thing it will be pointed at.

  Why it is the same on every group's books. The number comes from an atomic counter inside the same
  transaction that writes the payment, and the page comes from the payment row, so a new group's first
  payment is R-00001 whatever the counter starts at and the backfill reads each group's own counter and
  its own settings. Nothing in this work names a group, a member, a week or a figure.

  backend: controllers/contributionController.js (bulk and the single delete), controllers/ledger/week.js,
  controllers/loanController.js, controllers/contributionDocuments.js, utils/receiptRegister.js
  (`recordIssuedReceipt` takes `auditedAs`, and a receipt that resolves to no performer logs a
  `receipt_not_audited` error event rather than writing an audit entry with nobody's name on it),
  utils/receiptBackfill.js (NEW - the two jobs as functions, shared with the script, and
  `isTransientDbError` for what is worth trying again),
  scripts/backfillReceipts.js (NEW) - npm run receipts:backfill. tests:
  test/integration/receiptBackfill.test.js (NEW - 7 checks: the empty book, oldest-first numbering with a
  page per payment and payment/receipt parity, the second run doing nothing, an existing number kept and
  its page filed under it, the out-of-order refusal and what `--force` does instead, a payment logged
  after the books were numbered being numbered with no decision, a soft-deleted
  payment staying unnumbered - all of it asserted on the audit trail as well),
  test/backfillRetry.test.js (NEW - which dropped connections are retried and which failures are facts
  about the books, the first case being the message Atlas actually returned on the live run),
  test/integration/batchReceipts.test.js (NEW), test/integration/paymentDocuments.test.js (the delete now
  reports `receiptsRemoved: 1`, the register comes back empty and the next number carries on),
  test/integration/loans.test.js and test/integration/superAdmin.test.js (its job count caught up with the
  fourth scheduled job, the late-contribution fines).

  Not looked at: the filed pages on paper, and a real backfill against the live books - that is run first
  as the dry run, read, and only then applied.

END OF DOCUMENT
===============










