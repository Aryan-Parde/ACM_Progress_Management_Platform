import { Router } from 'express';
import type { LeaderboardType } from '@acm-codehub/shared';
import type { LeaderboardService } from '../services/LeaderboardService.js';
import { requireRoles } from '../middleware/auth.js';

const VALID_TYPES = new Set<LeaderboardType>([
  'acm-overall',
  'leetcode',
  'codeforces',
  'codechef',
  'acm-potd',
  'most-improved',
  'most-consistent',
  'mentor-group',
]);

export function createLeaderboardRouter(leaderboardService: LeaderboardService) {
  const router = Router();

  router.get('/', requireRoles('core'), async (req, res, next) => {
    try {
      const rawType = String(req.query.type || 'acm-overall') as LeaderboardType;
      const type = VALID_TYPES.has(rawType) ? rawType : 'acm-overall';
      const mentorId = req.query.mentorId ? String(req.query.mentorId) : undefined;
      const result = await leaderboardService.getLeaderboard(type, mentorId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
