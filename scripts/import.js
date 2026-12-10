// Usage: npm run import -- path/to/records.json
const fs = require('fs');
const { openDb, importRecords } = require('../src/db');

const file = process.argv[2];
if (!file) { console.error('Usage: npm run import -- path/to/records.json'); process.exit(1); }
const db = openDb();
const n = importRecords(db, JSON.parse(fs.readFileSync(file, 'utf8')));
console.log(`Imported ${n} records. Total now: ${db.prepare('SELECT COUNT(*) AS n FROM internships').get().n}`);
