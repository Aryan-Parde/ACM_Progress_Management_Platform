import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.resolve(backendRoot, '.env') });

export interface AppConfig {
  port: number;
  nodeEnv: string;
  frontendUrl: string;
  jwtSecret: string;
  storageDriver: 'local' | 'github';
  dataDir: string;
  authStoreDir: string;
  github: {
    token: string;
    owner: string;
    repo: string;
    branch: string;
  };
  enableCron: boolean;
  allowLiveCpFetch: boolean;
}

export function loadConfig(): AppConfig {
  const rawDataDir = process.env.DATA_DIR;
  const defaultDataDir = path.resolve(backendRoot, '..', '..', '..', 'acm-codehub-data');
  const dataDir = rawDataDir
    ? path.resolve(backendRoot, rawDataDir)
    : defaultDataDir;

  const rawAuthDir = process.env.AUTH_STORE_DIR;
  const authStoreDir = rawAuthDir
    ? path.resolve(backendRoot, rawAuthDir)
    : path.resolve(backendRoot, '.auth-store');

  return {
    port: Number(process.env.PORT || 4000),
    nodeEnv: process.env.NODE_ENV || 'development',
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
    jwtSecret: process.env.JWT_SECRET || 'dev-acm-codehub-secret-change-in-production',
    storageDriver: process.env.STORAGE_DRIVER === 'github' ? 'github' : 'local',
    dataDir,
    authStoreDir,
    github: {
      token: process.env.GITHUB_TOKEN || '',
      owner: process.env.GITHUB_OWNER || '',
      repo: process.env.GITHUB_REPO || 'acm-codehub-data',
      branch: process.env.GITHUB_BRANCH || 'main',
    },
    enableCron: process.env.ENABLE_CRON !== 'false',
    allowLiveCpFetch: process.env.ALLOW_LIVE_CP_FETCH === 'true',
  };
}
