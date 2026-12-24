# Lead Desk incident report

Run `npm test` on Node 22.13 or later. On Windows with Node 22.18 the original
command tried to load the directory as a module. The test script now targets
the test files explicitly. All four original tests passed before the app changes.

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
