# Lead Desk incident report

Run `npm test` on Node 22.13 or later. On Windows with Node 22.18 the original
command tried to load the directory as a module. The test script now targets
the test files explicitly. All four original tests passed before the app changes.

I ran the final test files against the original server at `5f0bd3d`. Nine of
14 tests failed, covering all six incidents. All 14 pass after the fixes.
To upgrade an existing database, run `npm run migrate`. Migrations 001 through
003 are unchanged.

## 1. Missing leads in the morning summary

I ran the 1 January digest at 09:00 IST with the process set to UTC. Of two
leads at the first and last milliseconds of 31 December IST, only the last
appeared. The report of late-night losses pointed to the date boundaries.
The observed gap on UTC was actually 00:00 through 05:29 IST.

The start timestamp had no offset, so JavaScript used the host clock. The end
used an explicit Indian offset. The region alone cannot guarantee the process
time zone. Both boundaries now use the Indian calendar day, with the next
midnight excluded. The query compares those instants as UTC ISO strings,
matching SQLite storage.

`test/days.test.js` checks the two included leads, the adjacent excluded
instants, the year change and the email count.

## 2. Dashboard counter resets

I submitted a lead through one API instance and started a second against the
same database. Its first stats request returned zero. Each Lambda instance
held its own count in memory. A new instance started at zero and a warm one
could keep yesterday's count until the next submission.

The stats route now counts saved leads for the current IST day on each read.
Migration 004 indexes the timestamp for this range query and the digest.
New leads and stats both use the injected clock, so requests agree even in
tests with a fixed date.

The second test in `test/days.test.js` verifies a cold start, writes through
two instances and a midnight rollover before another enquiry arrives.

## 3. Slow lead list

I counted SQLite reads for a list of 400 leads with 200 assigned owners.
The route made 602 calls. Two fetched the user and list, 400 counted notes,
and 200 looked up owners. At the documented 10 ms per round trip, that
accounts for roughly six seconds of network time alone.

One list query now joins the owner and counts matching notes inside SQLite.
Migration 005 indexes `notes.lead_id` so each count can use an index lookup.
A left join keeps unassigned leads in the response.

`test/list.test.js` measures two reads including authentication on the same
fixture. It also checks newest-first ordering, owner names, missing owners,
multiple notes and zero notes.

## 4. Team access

The sales manager's list returned an Accounts lead. Reading that lead by ID
also returned 200. The access helper granted managers the admin predicate,
and the detail and note routes only checked that the lead existed.
The digest endpoint also returned every matching name and email to its caller.

Managers now see their own team. Members retain access to their own and
unassigned leads within their team. Admins retain full access. The detail and
note routes use the same scope as the list and return 404 for both invisible
and missing leads. The scheduler still emails the complete summary to the
sales head. The HTTP response now contains just the date and count used by
the dashboard.

`test/access.test.js` checks both teams, all roles, direct reads, note writes
and the summary response. This assumes the existing demo user selector.
A real deployment would need to authenticate the caller instead of trusting
the supplied user ID and restrict who can trigger the scheduler.

## 5. Notes appear empty after migration

I inserted a note under schema 002 and ran 003. The text was still in
`body`, but the API read `content`, which was NULL. Migration 003 added a
nullable column and copied only rows where it was already non-null. The
seed script also inserted body-only notes after migrations finished.

The migration runner records completed files. Editing 003 would leave
production unchanged. Migration 006 copies the original body only into
missing content. The seed now writes both columns just like the API.

`test/migrations.test.js` runs the original migrations in order, adds a note
with edited content after 003, then upgrades. It checks both notes and
confirms that running the migrations again is a no-op.

## 6. Duplicate enquiries and thank-you messages

Three concurrent requests and one later retry with the same form ID produced
four emails. The form already reused a UUID until success, but the route
sent mail before saving the lead and the database allowed repeated IDs.

Migration 007 makes the submission ID unique. For old duplicates it keeps
the key on the earliest row by ID and clears it on the others, preserving
every lead and its notes for review. Blank or missing IDs become NULL, so
legacy clients can still submit independent enquiries.

The API now inserts first. Only the successful insert sends mail and returns
201. A conflict returns the original ID with 200. The form disables Send
while waiting. The database constraint works across instances even if two
requests reach the API at once.

`test/submissions.test.js` verifies one row and one email across two servers,
a later retry, independent IDs and clients without IDs. The migration test
also covers existing duplicates.

This gives one send attempt per key. If a provider fails after the database
commit, the lead survives and another POST will not resend the message.
Reliable delivery would need a durable mail queue and provider-side
deduplication.
