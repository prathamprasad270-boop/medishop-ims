// Deletes the DEMO database so it is re-created with fresh sample data on next start.
// Never touches live pharmacy data.
import fs from 'node:fs';
import { config } from '../config.js';

if (config.mode !== 'demo') {
  console.error('Refusing: DATA_MODE is not "demo". This script only resets demo data.');
  process.exit(1);
}
if (config.databaseUrl) {
  console.error('Refusing: DATABASE_URL is set. Reset the demo database on your PostgreSQL server manually (drop and recreate it).');
  process.exit(1);
}
// Stop the app first (Ctrl+C) so the database files are not in use.
for (const dir of [config.nativeDbDir, config.embeddedDbDir]) fs.rmSync(dir, { recursive: true, force: true });
console.log('Demo database removed. Start the app to re-create it with fresh sample data.');
