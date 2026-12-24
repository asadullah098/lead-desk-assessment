import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

function addLead(db, time) {
  db.prepare("INSERT INTO leads (name, email, message, created_at) VALUES (?, 'a@test.example', 'Hi', ?)")
    .run(time, time);
}

test('the morning digest covers all of yesterday in IST even on a UTC host', async (t) => {
  const previous = process.env.TZ;
  process.env.TZ = 'UTC';
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  const api = await startTestServer({ clock: () => new Date('2026-01-01T09:00:00+05:30') });
  t.after(api.close);
  addLead(api.db, '2025-12-30T18:29:59.999Z');
  addLead(api.db, '2025-12-30T18:30:00.000Z'); // midnight, 31 December
  addLead(api.db, '2025-12-31T18:29:59.999Z');
  addLead(api.db, '2025-12-31T18:30:00.000Z');

  const res = await api.request('/api/internal/digest', { method: 'POST' });
  assert.equal(res.body.date, '2025-12-31');
  assert.equal(res.body.count, 2);
  const email = api.db.prepare('SELECT body FROM outbox').get();
  assert.match(email.body, /2 new leads on 2025-12-31/);
  assert.ok(email.body.includes('2025-12-30T18:30:00.000Z'));
  assert.ok(email.body.includes('2025-12-31T18:29:59.999Z'));
});

test('stats survive a cold start, combine writes and roll over at IST midnight without a POST', async (t) => {
  let now = new Date('2026-03-31T18:29:59.999Z');
  const clock = () => now;
  const first = await startTestServer({ clock });
  t.after(first.close);
  const enquiry = { method: 'POST', body: { name: 'Test', email: 't@test.example', message: 'Hi' } };
  addLead(first.db, '2026-03-30T18:29:59.999Z'); // yesterday
  await first.request('/api/leads', enquiry);
  const second = await startTestServer({ db: first.db, clock });
  t.after(second.close);
  assert.equal((await second.request('/api/stats')).body.leadsToday, 1);

  await second.request('/api/leads', enquiry);
  assert.equal((await first.request('/api/stats')).body.leadsToday, 2);
  now = new Date('2026-03-31T18:30:00.000Z');
  assert.equal((await second.request('/api/stats')).body.leadsToday, 0);
  addLead(first.db, now.toISOString());
  assert.equal((await first.request('/api/stats')).body.leadsToday, 1);
});
