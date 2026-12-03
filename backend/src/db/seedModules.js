// Run with: npm run db:seed:modules
// Adds the official NESA/RTB modules to every existing class. Safe to re-run:
// existing modules are left alone, old guessed names are renamed in place.
const path = require('path');
require('dotenv').config();
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const pool = require('./pool');
const { seedCurriculumModules } = require('./curriculum');

async function seedModules() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await seedCurriculumModules(client);
    await client.query('COMMIT');
    console.log(`✅  Curriculum modules ready: ${result.classesUpdated} class(es) updated, ` +
                `${result.inserted} added, ${result.renamed} renamed, ${result.removed} stale removed.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌  Module seed failed:', err.message);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedModules().catch(() => process.exit(1));
