const { openDb, seedIfEmpty } = require('./db');
const { createApp } = require('./app');

const db = openDb();
const seeded = seedIfEmpty(db);
if (seeded) console.log(`Seeded ${seeded} internships`);

const PORT = process.env.PORT || 3000;
createApp(db).listen(PORT, '0.0.0.0', () => console.log(`Internship board running on http://localhost:${PORT}`));