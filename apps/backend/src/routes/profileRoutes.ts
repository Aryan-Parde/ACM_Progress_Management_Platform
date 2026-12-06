import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { SyncService } from '../services/SyncService.js';
import type { AuditService } from '../services/AuditService.js';

const MANUAL_SYNC_COOLDOWN_MS = 10 * 60 * 1000;

const connectSchema = z.object({
  leetcode: z.string().trim().optional(),
  codeforces: z.string().trim().optional(),
  codechef: z.string().trim().optional(),
});

export function createProfileRouter(
  repo: DataRepository,
  syncService: SyncService,
  audit: AuditService
) {
  const router = Router();

  router.post('/connect', async (req: AuthenticatedRequest, res, next) => {
    try {
      const handles = connectSchema.parse(req.body);
      const memberId = req.auth!.userId;
      const member = await repo.getMemberById(memberId);
      if (!member) {
        res.status(400).json({ error: 'Only member accounts connect CP profiles' });
        return;
      }

      const updatedPlatforms = {
        leetcode: handles.leetcode ?? member.platforms.leetcode,
        codeforces: handles.codeforces ?? member.platforms.codeforces,
        codechef: handles.codechef ?? member.platforms.codechef,
      };
      await repo.saveMember({ ...member, platforms: updatedPlatforms });

      const syncResult = await syncService.syncMember(memberId);
      await audit.log(req.auth!.user, 'profiles.connect', 'member', memberId, updatedPlatforms);
      res.json({ platforms: updatedPlatforms, syncResult });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const member = await repo.getMemberById(targetId);
      if (!member) {
        res.status(404).json({ error: 'Member profile not found' });
        return;
      }

      if (
        req.auth!.role === 'mentor' &&
        req.auth!.userId !== targetId &&
        member.mentorId !== req.auth!.userId
      ) {
        res.status(403).json({ error: 'Cannot view unassigned member profile' });
        return;
      }

      const [cpProfile, submissions, contests, feedback, mentors] =
        await Promise.all([
          repo.getCpProfile(targetId),
          repo.getMemberSubmissions(targetId),
          repo.getContests(targetId),
          repo.getMemberFeedback(targetId),
          repo.getMentors(),
        ]);

      const mentor = member.mentorId
        ? mentors.find((m) => m.id === member.mentorId) ?? null
        : null;

      res.json({
        member,
        mentor,
        cpProfile,
        acmStats: {
          potdsSubmitted: submissions.length,
          potdsVerified: submissions.filter((s) => s.status === 'Verified').length,
        },
        contests,
        submissions,
        feedback,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/stats', async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const member = await repo.getMemberById(targetId);
      if (!member) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }
      if (
        req.auth!.role === 'mentor' &&
        req.auth!.userId !== targetId &&
        member.mentorId !== req.auth!.userId
      ) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [cpProfile, snapshots, contests] = await Promise.all([
        repo.getCpProfile(targetId),
        repo.getMemberSnapshots(targetId),
        repo.getContests(targetId),
      ]);
      res.json({ cpProfile, snapshots, contests });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/sync', async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      if (req.auth!.role === 'member' && req.auth!.userId !== targetId) {
        res.status(403).json({ error: 'Members can only sync their own profile' });
        return;
      }
      const member = await repo.getMemberById(targetId);
      if (!member) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }
      if (
        req.auth!.role === 'mentor' &&
        req.auth!.userId !== targetId &&
        member.mentorId !== req.auth!.userId
      ) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      if (req.auth!.role === 'member') {
        const existingCp = await repo.getCpProfile(targetId);
        if (existingCp?.updatedAt) {
          const elapsedMs = Date.now() - Date.parse(existingCp.updatedAt);
          if (
            Number.isFinite(elapsedMs) &&
            elapsedMs >= 0 &&
            elapsedMs < MANUAL_SYNC_COOLDOWN_MS
          ) {
            const retryAfterSeconds = Math.ceil(
              (MANUAL_SYNC_COOLDOWN_MS - elapsedMs) / 1000
            );
            const mins = Math.floor(retryAfterSeconds / 60);
            const secs = retryAfterSeconds % 60;
            res.status(429).json({
              error: `Sync cooldown active. Please wait ${mins}m ${String(secs).padStart(2, '0')}s before syncing again.`,
              retryAfterSeconds,
            });
            return;
          }
        }
      }

      const result = await syncService.syncMember(targetId);
      await audit.log(req.auth!.user, 'profiles.sync', 'member', targetId, {
        success: result.success,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
