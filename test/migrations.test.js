import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, migrate } from '../server/db.js';
import { addUser } from './helpers.js';

function productionDb(t) {
  const db = openDb();
  t.after(() => db.close());
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const apply = (file) => {
    copyFileSync(new URL('../server/migrations/' + file, import.meta.url), join(dir, file));
    migrate(db, dir);
  };
  apply('001_init.sql');
  apply('002_notes.sql');
  addUser(db, { id: 1, role: 'admin', team: 'sales' });
  db.exec(`INSERT INTO leads (id, name, email, message) VALUES (1, 'Test', 'a@test.example', 'Hi');
           INSERT INTO notes (lead_id, author_id, body) VALUES (1, 1, 'Original note')`);
  apply('003_notes_content.sql');
  return db;
}

test('upgrading a database already on 003 restores missing notes and keeps edited content', (t) => {
  const db = productionDb(t);
  assert.equal(db.prepare('SELECT content FROM notes').get().content, null);
  db.exec(`INSERT INTO notes (lead_id, author_id, body, content)
           VALUES (1, 1, 'Earlier draft', 'Edited note')`);
  migrate(db);
  const notes = db.prepare('SELECT content FROM notes ORDER BY id').all();
  assert.deepEqual(notes.map((n) => n.content), ['Original note', 'Edited note']);
  assert.deepEqual(migrate(db), []);
});
