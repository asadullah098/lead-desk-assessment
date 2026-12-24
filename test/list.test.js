import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('listing 400 leads takes only a user lookup and one query, including owners and counts', async (t) => {
  const { db, request, close } = await startTestServer();
  t.after(close);
  addUser(db, { id: 1, role: 'admin', team: 'sales' });
  const insert = db.prepare(`INSERT INTO leads (name, email, message, owner_id, created_at)
    VALUES ('Test', 'a@test.example', 'Hi', ?, ?)`);
  for (let i = 0; i < 400; i++) {
    insert.run(i % 2 ? 1 : null, new Date(i * 1000).toISOString());
  }
  db.exec(`INSERT INTO notes (lead_id, author_id, body, content)
    VALUES (400, 1, 'one', 'one'), (400, 1, 'two', 'two')`);

  const statement = Object.getPrototypeOf(insert);
  const reads = t.mock.method(statement, 'get');
  const lists = t.mock.method(statement, 'all');
  const { status, body } = await request('/api/leads', { userId: 1 });
  assert.equal(status, 200);
  assert.equal(body.length, 400);
  assert.deepEqual(body.slice(0, 2).map((r) => [r.id, r.owner_name, r.notes_count]), [
    [400, 'User 1', 2],
    [399, null, 0],
  ]);
  assert.equal(reads.mock.callCount() + lists.mock.callCount(), 2);
});
