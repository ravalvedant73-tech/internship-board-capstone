const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function openDb(file = process.env.DB_FILE || path.join(ROOT, 'data.sqlite')) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(fs.readFileSync(path.join(ROOT, 'db', 'schema.sql'), 'utf8'));
  return db;
}

/**
 * Insert or update records (IDs are preserved). Accepts an array or { internships: [...] }.
 * Every value goes through a parameterized statement.
 */
function importRecords(db, input) {
  const list = Array.isArray(input) ? input : input && (input.internships || input.data);
  if (!Array.isArray(list)) throw new Error('JSON must be an array or { "internships": [...] }');

  const stmt = db.prepare(`
    INSERT INTO internships (id, title, domain, mode, location, skills, openings)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title, domain = excluded.domain, mode = excluded.mode,
      location = excluded.location, skills = excluded.skills, openings = excluded.openings`);

  db.exec('BEGIN');
  try {
    for (const r of list) {
      if (!r || typeof r.id !== 'string' || typeof r.title !== 'string')
        throw new Error(`Record needs string "id" and "title": ${JSON.stringify(r)}`);
      const skills = Array.isArray(r.skills) ? r.skills.map(String) : [];
      const openings = Number.isInteger(r.openings) && r.openings >= 0 ? r.openings : 0;
      stmt.run(r.id, r.title, String(r.domain ?? 'General'), String(r.mode ?? 'Remote'), String(r.location ?? ''), JSON.stringify(skills), openings);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return list.length;
}

/** First run only: use db/internship-records.json if you added it, else the bundled db/seed.json */
function seedIfEmpty(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM internships').get().n > 0) return 0;
  const custom = path.join(ROOT, 'db', 'internship-records.json');
  const file = fs.existsSync(custom) ? custom : path.join(ROOT, 'db', 'seed.json');
  return importRecords(db, JSON.parse(fs.readFileSync(file, 'utf8')));
}

module.exports = { openDb, importRecords, seedIfEmpty };
