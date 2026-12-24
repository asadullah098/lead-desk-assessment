import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

const enquiry = { name: 'Test', email: 't@test.example', message: 'Hello' };

test('concurrent submissions and a later retry share a single lead and thank-you', async (t) => {
  const first = await startTestServer();
  t.after(first.close);
  const second = await startTestServer({ db: first.db });
  t.after(second.close);
  const send = (api) => api.request('/api/leads', {
    method: 'POST', body: { ...enquiry, submission_id: 'same-form' },
  });

  const results = await Promise.all([send(first), send(second), send(first)]);
  results.push(await send(second));
  assert.equal(first.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  assert.equal(first.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 200, 201]);
  for (const result of results) assert.equal(result.body.id, 1);
});

test('distinct submissions and clients without a key can repeat the same message', async (t) => {
  const { request, db, close } = await startTestServer();
  t.after(close);
  for (const submission_id of ['first', 'second', undefined, undefined, '', ' ']) {
    const res = await request('/api/leads', { method: 'POST', body: { ...enquiry, submission_id } });
    assert.equal(res.status, 201);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 6);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 6);
});
