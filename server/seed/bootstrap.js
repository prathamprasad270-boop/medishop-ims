// First-run setup: guards against mixing demo and live data, seeds demo data or creates the first admin.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { seedDemo } from './demo.js';

export async function bootstrap() {
  const marker = await db.one(`SELECT value FROM app_meta WHERE key = 'data_mode'`);
  if (marker && marker.value !== config.mode) {
    throw new Error(
      `This database holds ${marker.value.toUpperCase()} data but the app was started with DATA_MODE=${config.mode}. ` +
      'Refusing to start so demo and real pharmacy records are never mixed.'
    );
  }
  const users = (await db.one('SELECT COUNT(*)::int AS n FROM users')).n;
  if (!marker) {
    await db.query(`INSERT INTO app_meta (key, value) VALUES ('data_mode', $1)`, [config.mode]);
  }
  if (users > 0) return;

  if (config.mode === 'demo') {
    try {
      await seedDemo();
    } catch (e) {
      // Leave no half-seeded demo database behind
      const { TABLES } = await import('../lib/backup.js');
      await db.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`).catch(() => {});
      throw new Error(`Demo data seeding failed: ${e.message}`);
    }
    return;
  }

  // LIVE mode: create the first administrator. Nothing else is pre-filled.
  const generated = !config.adminPassword;
  const password = config.adminPassword || `${crypto.randomBytes(6).toString('base64url')}9a`;
  await db.query(
    `INSERT INTO users (name, username, password_hash, role, must_change_password) VALUES ('Administrator', $1, $2, 'admin', TRUE)`,
    [config.adminUsername, await bcrypt.hash(password, 11)]
  );
  console.log('\n================ FIRST ADMIN ACCOUNT ================');
  console.log(`  Username: ${config.adminUsername}`);
  console.log(`  Password: ${generated ? password : '(from ADMIN_PASSWORD)'}`);
  console.log('  You will be asked to change this password at first login.');
  console.log('=====================================================\n');
}
