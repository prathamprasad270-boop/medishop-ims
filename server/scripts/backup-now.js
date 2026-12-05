// Writes a full JSON backup to the backups folder. Schedule with Windows Task Scheduler or cron if desired.
import { initDb, db } from '../db/index.js';
import { writeBackupFile } from '../lib/backup.js';

await initDb();
const file = await writeBackupFile('manual');
console.log(`Backup written: ${file}`);
await db.close();
