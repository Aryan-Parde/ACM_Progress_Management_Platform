import { loadConfig } from '@acm-codehub/backend/dist/config.js';
import { createStorageService } from '@acm-codehub/backend/dist/storage/index.js';
import { DataRepository } from '@acm-codehub/backend/dist/services/DataRepository.js';
import { LeaderboardService } from '@acm-codehub/backend/dist/services/LeaderboardService.js';
import { SyncService } from '@acm-codehub/backend/dist/services/SyncService.js';

export async function runSyncProcessor() {
  const config = loadConfig();
  const storage = createStorageService(config);
  const repo = new DataRepository(storage);
  const leaderboard = new LeaderboardService(repo);
  const syncService = new SyncService(repo, leaderboard, config.allowLiveCpFetch);

  const summary = await syncService.syncAllMembers();
  console.log(
    `[worker:syncProcessor] Synced=${summary.syncedCount} Failed=${summary.failedCount}`
  );
  return summary;
}
