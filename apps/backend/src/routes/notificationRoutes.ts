import { Router } from 'express';
import { z } from 'zod';
import { requireRoles, type AuthenticatedRequest } from '../middleware/auth.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { AuditService } from '../services/AuditService.js';

const announceSchema = z.object({
  title: z.string().min(2),
  message: z.string().min(3),
  recipientId: z.string().default('all'),
});

export function createNotificationRouter(
  repo: DataRepository,
  audit: AuditService
) {
  const router = Router();

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const items = await repo.getNotifications(req.auth!.userId);
      const enriched = items.map((n) => ({
        ...n,
        read: n.readBy.includes(req.auth!.userId),
      }));
      res.json({
        notifications: enriched,
        unreadCount: enriched.filter((n) => !n.read).length,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id/read', async (req: AuthenticatedRequest, res, next) => {
    try {
      await repo.markNotificationRead(String(req.params.id), req.auth!.userId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/read-all', async (req: AuthenticatedRequest, res, next) => {
    try {
      await repo.markAllNotificationsRead(req.auth!.userId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/announce',
    requireRoles('core', 'mentor'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = announceSchema.parse(req.body);
        const notif = await repo.createNotification({
          recipientId: body.recipientId,
          type: 'announcement',
          title: body.title,
          message: body.message,
        });
        await audit.log(req.auth!.user, 'notifications.announce', 'notification', notif.id, {
          recipientId: body.recipientId,
        });
        res.status(201).json({ notification: notif });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

export function createAchievementsRouter(repo: DataRepository) {
  const router = Router();

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const memberId = req.query.memberId
        ? String(req.query.memberId)
        : req.auth!.userId;
      const [definitions, unlocked] = await Promise.all([
        repo.getAchievementDefinitions(),
        repo.getUserAchievements(memberId),
      ]);
      const unlockedMap = new Map(unlocked.map((u) => [u.achievementId, u]));
      res.json({
        achievements: definitions.map((d) => ({
          ...d,
          unlocked: unlockedMap.has(d.id),
          unlockedAt: unlockedMap.get(d.id)?.unlockedAt ?? null,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
