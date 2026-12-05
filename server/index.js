import { config } from './config.js';
import { initDb, db } from './db/index.js';
import { bootstrap } from './seed/bootstrap.js';
import { createApp } from './app.js';
import { syncAlerts } from './lib/stock.js';
import { startBackupSchedule } from './lib/backup.js';

async function main() {
  await initDb();
  await bootstrap();
  await syncAlerts();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`\nMediShop IMS API running on http://localhost:${config.port}`);
    console.log(`  Data mode: ${config.mode.toUpperCase()}   Database: ${db.label}`);
    if (config.mode === 'demo') console.log('  Demo logins: admin@demo.pharmacy / Admin@123, pharmacist@demo.pharmacy / Pharma@123, staff@demo.pharmacy / Staff@123');
  });
  server.on('error', async (e) => {
    console.error(e.code === 'EADDRINUSE'
      ? `\nPort ${config.port} is already in use — is MediShop already running in another window? Close it, or set PORT=<another port> in .env.`
      : `\nServer error: ${e.message}`);
    await db.close()?.catch?.(() => {});
    process.exit(1);
  });
  // Re-check expiry alerts every 30 minutes (dates roll over even when nobody touches stock)
  const alertTimer = setInterval(syncAlerts, 30 * 60 * 1000);
  const backupTimer = startBackupSchedule();

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    console.log('\nStopping MediShop...');
    clearInterval(alertTimer);
    clearInterval(backupTimer);
    server.closeAllConnections?.();
    server.close();
    await db.close()?.catch?.(() => {});
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(async (e) => {
  console.error('\nFailed to start:', e.message);
  await db.close()?.catch?.(() => {});
  process.exitCode = 1;
});
