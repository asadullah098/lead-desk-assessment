import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addUser, startTestServer } from './helpers.js';

async function setup(t) {
  const api = await startTestServer({ clock: () => new Date('2026-02-02T09:00:00+05:30') });
  t.after(api.close);
  addUser(api.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(api.db, { id: 2, role: 'manager', team: 'sales' });
  addUser(api.db, { id: 3, role: 'manager', team: 'accounts' });
  addUser(api.db, { id: 4, role: 'member', team: 'sales' });
  const insert = api.db.prepare(`INSERT INTO leads (id, name, email, message, team, owner_id, created_at)
    VALUES (?, 'Test', 'a@test.example', 'Hi', ?, ?, '2026-02-01T12:00:00.000Z')`);
  insert.run(1, 'sales', 2);
  insert.run(2, 'sales', 4);
  insert.run(3, 'sales', null);
  insert.run(4, 'accounts', null);
  return api;
}

test('admin, managers and members see only permitted leads', async (t) => {
  const { request } = await setup(t);
  for (const [userId, ids] of [[1, [1, 2, 3, 4]], [2, [1, 2, 3]], [3, [4]], [4, [2, 3]]]) {
    const list = await request('/api/leads', { userId });
    assert.deepEqual(list.body.map((l) => l.id).sort(), ids);
  }
});

test('the same permissions apply when reading by ID or adding notes', async (t) => {
  const { db, request } = await setup(t);
  for (const [userId, id, allowed] of [
    [2, 4, false], [3, 1, false], [4, 1, false], [4, 4, false], [2, 99, false],
    [1, 4, true], [2, 2, true], [4, 2, true], [4, 3, true],
  ]) {
    const path = '/api/leads/' + id;
    const detail = await request(path, { userId });
    assert.equal(detail.status, allowed ? 200 : 404);
    const note = await request(path + '/notes', { userId, method: 'POST', body: { text: 'Hi' } });
    assert.equal(note.status, allowed ? 201 : 404);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 4);
});

test('the dashboard receives digest totals without individual lead details', async (t) => {
  const { request } = await setup(t);
  const res = await request('/api/internal/digest', { method: 'POST', userId: 2 });
  assert.deepEqual(Object.keys(res.body).sort(), ['count', 'date']);
  assert.equal(res.body.count, 4);
});
