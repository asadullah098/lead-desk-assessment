import express from 'express';
import { createMailer } from './lib/mailer.js';
import { leadScope } from './lib/access.js';
import { istDay, runDigest } from './lib/digest.js';

const TEAMS = ['sales', 'accounts'];

export function createApp({ db, mailer = createMailer(db), clock = () => new Date() } = {}) {
  const app = express();
  app.use(express.json());

  function currentUser(req) {
    const id = Number(req.get('x-user-id'));
    if (!id) return null;
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id) ?? null;
  }

  function requireUser(req, res, next) {
    const user = currentUser(req);
    if (!user) return res.status(401).json({ error: 'Not signed in' });
    req.user = user;
    next();
  }

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/users', (req, res) => {
    res.json(db.prepare('SELECT id, name, role, team FROM users ORDER BY id').all());
  });

  // Public enquiry form.
  app.post('/api/leads', async (req, res) => {
    const { name, email, phone, message, team, submission_id } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !email.includes('@') ||
        typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Name, a valid email and a message are required' });
    }
    if ((submission_id != null && typeof submission_id !== 'string') ||
        (phone != null && typeof phone !== 'string')) {
      return res.status(400).json({ error: 'Phone and submission ID must be strings' });
    }
    const leadTeam = TEAMS.includes(team) ? team : 'sales';
    const key = submission_id?.trim() || null;
    // Claim the submission in SQLite before starting any asynchronous work.
    const lead = db.prepare(`
      INSERT INTO leads (name, email, phone, message, team, submission_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(submission_id) DO NOTHING
      RETURNING id
    `).get(name.trim(), email.trim(), phone ?? null, message.trim(), leadTeam, key, clock().toISOString());

    if (!lead) {
      const existing = db.prepare('SELECT id FROM leads WHERE submission_id = ?').get(key);
      return res.status(200).json(existing);
    }

    await mailer.send({
      to: email.trim(),
      subject: 'Thanks for your enquiry',
      body: `Hi ${name.trim()}, thanks for getting in touch. Our ${leadTeam} team will reply shortly.`,
    });

    res.status(201).json(lead);
  });

  app.get('/api/stats', (req, res) => {
    const { start, end } = istDay(clock());
    const stats = db.prepare('SELECT COUNT(*) AS leadsToday FROM leads WHERE created_at >= ? AND created_at < ?')
      .get(start.toISOString(), end.toISOString());
    res.json(stats);
  });

  app.get('/api/leads', requireUser, (req, res) => {
    const scope = leadScope(req.user);
    const leads = db
      .prepare(`SELECT leads.*, users.name AS owner_name,
                       (SELECT COUNT(*) FROM notes WHERE lead_id = leads.id) AS notes_count
                FROM leads LEFT JOIN users ON users.id = leads.owner_id
                WHERE ${scope.where}
                ORDER BY leads.created_at DESC`)
      .all(...scope.params);

    res.json(leads);
  });

  function visibleLead(req) {
    const scope = leadScope(req.user);
    return db.prepare(`SELECT * FROM leads WHERE id = ? AND ${scope.where}`)
      .get(Number(req.params.id), ...scope.params);
  }

  app.get('/api/leads/:id', requireUser, (req, res) => {
    const lead = visibleLead(req);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const notes = db
      .prepare(
        `SELECT notes.id, notes.content AS text, notes.created_at, users.name AS author
         FROM notes JOIN users ON users.id = notes.author_id
         WHERE notes.lead_id = ? ORDER BY notes.created_at`,
      )
      .all(lead.id);

    res.json({ ...lead, notes });
  });

  app.post('/api/leads/:id/notes', requireUser, (req, res) => {
    const text = req.body?.text?.trim();
    if (!text) return res.status(400).json({ error: 'Note text is required' });
    const lead = visibleLead(req);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const result = db
      .prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)')
      .run(lead.id, req.user.id, text, text);
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  // Called by the scheduler every morning at 9:00 AM IST.
  app.post('/api/internal/digest', async (req, res) => {
    const { date, count } = await runDigest(db, mailer, clock());
    res.json({ date, count });
  });

  return app;
}
