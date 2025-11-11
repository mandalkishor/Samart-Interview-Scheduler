// server.js
// Simple Express server with SQLite backend for Smart Interview Scheduler
// Run: npm install express cors body-parser sqlite3 uuid
// Then: node server.js

const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const { open } = require('sqlite');
const { v4: uuidv4 } = require('uuid');

const PORT = process.env.PORT || 4000;
const app = express();

app.use(cors());
app.use(bodyParser.json());

// initialize sqlite db
let db;
(async () => {
  db = await open({
    filename: './bookings.db',
    driver: sqlite3.Database
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      duration INTEGER NOT NULL,
      interviewer TEXT,
      notes TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT
    );
  `);

  console.log('DB ready');
})();

// utility: overlap check
function overlaps(startA, endA, startB, endB){
  const aStart = new Date(startA).getTime();
  const aEnd = new Date(endA).getTime();
  const bStart = new Date(startB).getTime();
  const bEnd = new Date(endB).getTime();
  return aStart < bEnd && bStart < aEnd;
}

// GET all bookings (sorted)
app.get('/api/bookings', async (req, res) => {
  try {
    const rows = await db.all('SELECT * FROM bookings ORDER BY start ASC');
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'DB error' });
  }
});

// GET single booking
app.get('/api/bookings/:id', async (req, res) => {
  try {
    const row = await db.get('SELECT * FROM bookings WHERE id = ?', req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  } catch(err){
    res.status(500).json({ error: 'DB error' });
  }
});

// POST create booking with server-side conflict detection
app.post('/api/bookings', async (req, res) => {
  try {
    const { role, start, end, duration, interviewer, notes } = req.body;
    // basic validation
    if (!role || !start || !end || !duration) return res.status(400).json({ error: 'Missing fields' });

    // server-side conflict check
    const existing = await db.all('SELECT id, start, end FROM bookings');
    for (const b of existing) {
      if (overlaps(start, end, b.start, b.end)) {
        return res.status(409).json({ error: 'Conflict with existing booking', conflictWith: b.id });
      }
    }

    const id = uuidv4();
    const now = new Date().toISOString();
    await db.run(`
      INSERT INTO bookings (id, role, start, end, duration, interviewer, notes, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [id, role, start, end, duration, interviewer || '', notes || '', now]);

    const created = await db.get('SELECT * FROM bookings WHERE id = ?', id);
    res.status(201).json(created);
  } catch(err){
    console.error(err);
    res.status(500).json({ error: 'DB error' });
  }
});

// PUT update booking (also checks conflicts ignoring itself)
app.put('/api/bookings/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const { role, start, end, duration, interviewer, notes } = req.body;
    if (!role || !start || !end || !duration) return res.status(400).json({ error: 'Missing fields' });
    // conflict check
    const existing = await db.all('SELECT id, start, end FROM bookings WHERE id != ?', id);
    for (const b of existing) {
      if (overlaps(start, end, b.start, b.end)) {
        return res.status(409).json({ error: 'Conflict with existing booking', conflictWith: b.id });
      }
    }
    const updatedAt = new Date().toISOString();
    await db.run(`
      UPDATE bookings
      SET role=?, start=?, end=?, duration=?, interviewer=?, notes=?, updatedAt=?
      WHERE id=?
    `, [role, start, end, duration, interviewer||'', notes||'', updatedAt, id]);

    const updated = await db.get('SELECT * FROM bookings WHERE id = ?', id);
    if (!updated) return res.status(404).json({ error: 'Not found' });
    res.json(updated);
  } catch(err){
    console.error(err);
    res.status(500).json({ error: 'DB error' });
  }
});

// DELETE booking
app.delete('/api/bookings/:id', async (req, res) => {
  try {
    const id = req.params.id;
    await db.run('DELETE FROM bookings WHERE id = ?', id);
    res.json({ ok: true });
  } catch(err){
    res.status(500).json({ error: 'DB error' });
  }
});

// basic health
app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => console.log(`Server started on http://localhost:${PORT}`));
