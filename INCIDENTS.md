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
