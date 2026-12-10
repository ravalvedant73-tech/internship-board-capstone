const { openDb, seedIfEmpty } = require('./db');
const { createApp } = require('./app');

const db = openDb();
const seeded = seedIfEmpty(db);
if (seeded) console.log(`Seeded ${seeded} internships`);

const PORT = process.env.PORT || 3000;
createApp(db).listen(PORT, () => console.log(`Internship board running on http://localhost:${PORT}`));
