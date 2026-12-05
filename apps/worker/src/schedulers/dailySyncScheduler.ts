import cron from 'node-cron';
import { runSyncProcessor } from '../processors/syncProcessor.js';

export function startSchedulers() {
  console.log('[worker] Scheduling daily CP synchronization at 00:00 Asia/Kolkata');
  cron.schedule(
    '0 0 * * *',
    async () => {
      try {
        await runSyncProcessor();
      } catch (err) {
        console.error('[worker] Scheduled sync failed:', err);
      }
    },
    { timezone: 'Asia/Kolkata' }
  );
}
