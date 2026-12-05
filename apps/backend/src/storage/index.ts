import type { AppConfig } from '../config.js';
import type { StorageService } from './StorageService.js';
import { LocalFileStorageService } from './LocalFileStorageService.js';
import { GitHubStorageService } from './GitHubStorageService.js';

export * from './StorageService.js';
export * from './LocalFileStorageService.js';
export * from './GitHubStorageService.js';

export function createStorageService(config: AppConfig): StorageService {
  if (config.storageDriver === 'github') {
    return new GitHubStorageService({
      token: config.github.token,
      owner: config.github.owner,
      repo: config.github.repo,
      branch: config.github.branch,
    });
  }
  return new LocalFileStorageService(config.dataDir);
}
