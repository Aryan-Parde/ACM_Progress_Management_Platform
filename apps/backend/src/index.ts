import cron from 'node-cron';
import { loadConfig } from './config.js';
import { createApp } from './app.js';

async function main() {
  const config = loadConfig();
  const { app, syncService } = await createApp({ config });

  if (config.enableCron) {
    // Daily automatic synchronization at 12:00 AM IST
    cron.schedule(
      '0 0 * * *',
      async () => {
        try {
          console.log('[cron] Starting daily CP profile synchronization...');
          const summary = await syncService.syncAllMembers();
          console.log(
            `[cron] Sync complete: ${summary.syncedCount} ok, ${summary.failedCount} failed`
          );
        } catch (err) {
          console.error('[cron] Daily sync error:', err);
        }
      },
      { timezone: 'Asia/Kolkata' }
    );
  }

  app.listen(config.port, () => {
    console.log(
      `ACM CodeHub API listening on http://localhost:${config.port} (storage=${config.storageDriver}, dataDir=${config.dataDir})`
    );
  });
}

main().catch((err) => {
  console.error('Failed to start ACM CodeHub backend:', err);
  process.exit(1);
});
