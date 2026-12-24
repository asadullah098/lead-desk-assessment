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
  assert.deepEqual(res.body.leads.map((lead) => lead.id), [2, 3]);
  const email = api.db.prepare('SELECT body FROM outbox').get();
  assert.match(email.body, /2 new leads on 2025-12-31/);
});
