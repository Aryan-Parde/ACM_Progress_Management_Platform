import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { AppConfig } from './config.js';
import { createStorageService, type StorageService } from './storage/index.js';
import { AuthStore } from './services/AuthStore.js';
import { DataRepository } from './services/DataRepository.js';
import { AuditService } from './services/AuditService.js';
import { LeaderboardService } from './services/LeaderboardService.js';
import { SyncService } from './services/SyncService.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createUserRouter } from './routes/userRoutes.js';
import { createMentorRouter } from './routes/mentorRoutes.js';
import { createProfileRouter } from './routes/profileRoutes.js';
import { createPotdRouter } from './routes/potdRoutes.js';
import { createAnalyticsRouter } from './routes/analyticsRoutes.js';
import { createLeaderboardRouter } from './routes/leaderboardRoutes.js';
import {
  createAchievementsRouter,
  createNotificationRouter,
} from './routes/notificationRoutes.js';
import { createAdminRouter } from './routes/adminRoutes.js';
import { createDocsRouter } from './routes/openapi.js';
import { ensureSeedAuthCredentials } from './services/seedAuth.js';

export interface AppDependencies {
  config: AppConfig;
  storage?: StorageService;
  authStore?: AuthStore;
}

export async function createApp(deps: AppDependencies) {
  const storage = deps.storage ?? createStorageService(deps.config);
  const authStore =
    deps.authStore ?? new AuthStore(deps.config.authStoreDir, deps.config.jwtSecret);
  const repo = new DataRepository(storage);
  const audit = new AuditService(repo);
  const leaderboardService = new LeaderboardService(repo);
  const syncService = new SyncService(
    repo,
    leaderboardService,
    deps.config.allowLiveCpFetch,
    audit
  );

  // Ensure demo/seed users have local auth credentials outside acm-codehub-data
  await ensureSeedAuthCredentials(repo, authStore);

  const app = express();
  app.use(helmet());
  app.use(
    cors({
      origin: deps.config.frontendUrl,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', limiter);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      storageDriver: deps.config.storageDriver,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', createDocsRouter());

  const requireAuth = createAuthMiddleware(authStore, repo);

  app.use('/api/auth', createAuthRouter(authStore, repo, audit, requireAuth));
  app.use('/api/users', requireAuth, createUserRouter(authStore, repo, audit));
  app.use('/api/mentors', requireAuth, createMentorRouter(repo, audit));
  app.use(
    '/api/profiles',
    requireAuth,
    createProfileRouter(repo, syncService, audit)
  );
  app.use('/api/potd', requireAuth, createPotdRouter(repo, audit, syncService));
  app.use(
    '/api/analytics',
    requireAuth,
    createAnalyticsRouter(repo, leaderboardService, deps.config.allowLiveCpFetch)
  );
  app.use(
    '/api/leaderboard',
    requireAuth,
    createLeaderboardRouter(leaderboardService)
  );
  app.use(
    '/api/notifications',
    requireAuth,
    createNotificationRouter(repo, audit)
  );
  app.use('/api/achievements', requireAuth, createAchievementsRouter(repo));
  app.use(
    '/api/admin',
    requireAuth,
    createAdminRouter(repo, audit, syncService, leaderboardService)
  );

  app.use(errorHandler);

  return { app, storage, repo, authStore, syncService, leaderboardService };
}
