// First-run setup: guards against mixing demo and live data and initializes the single-owner flow.
import { db } from '../db/index.js';
import { config } from '../config.js';
import { seedDemo } from './demo.js';
import { removeUserDataFromBackups } from '../lib/backup.js';

export async function bootstrap() {
  const marker = await db.one(`SELECT value FROM app_meta WHERE key = 'data_mode'`);
  if (marker && marker.value !== config.mode) {
    throw new Error(
      `This database holds ${marker.value.toUpperCase()} data but the app was started with DATA_MODE=${config.mode}. ` +
      'Refusing to start so demo and real pharmacy records are never mixed.'
    );
  }
  if (!marker) {
    await db.query(`INSERT INTO app_meta (key, value) VALUES ('data_mode', $1)`, [config.mode]);
  }
  const reset = await db.one(`SELECT value FROM app_meta WHERE key = 'single_owner_reset_v1'`);
  if (!reset) {
    removeUserDataFromBackups();
    await db.tx(async (q) => {
      await q('DELETE FROM users');
      await q(`INSERT INTO app_meta (key, value) VALUES ('single_owner_reset_v1', 'complete')`);
      await q(`INSERT INTO app_meta (key, value) VALUES ('owner_setup', 'open') ON CONFLICT (key) DO NOTHING`);
    });
  }

  if (config.mode === 'demo') {
    const medicines = (await db.one('SELECT COUNT(*)::int AS n FROM medicines')).n;
    if (medicines === 0) {
      try {
        await seedDemo();
      } catch (e) {
        // Leave no half-seeded demo database behind
        const { TABLES } = await import('../lib/backup.js');
        await db.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`).catch(() => {});
        throw new Error(`Demo data seeding failed: ${e.message}`);
      }
    }
    return;
  }
}
