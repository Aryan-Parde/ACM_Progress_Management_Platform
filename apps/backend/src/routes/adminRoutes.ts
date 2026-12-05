import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireRoles, type AuthenticatedRequest } from '../middleware/auth.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { AuditService } from '../services/AuditService.js';
import type { SyncService } from '../services/SyncService.js';
import type { LeaderboardService } from '../services/LeaderboardService.js';

const settingsPatchSchema = z.object({
  clubName: z.string().min(2).optional(),
  chapterName: z.string().min(2).optional(),
  scoringWeights: z
    .object({
      problemSolving: z.number().min(0).max(1),
      contest: z.number().min(0).max(1),
      consistency: z.number().min(0).max(1),
      potdParticipation: z.number().min(0).max(1),
    })
    .optional(),
  mentorPermissions: z
    .object({
      canPublishPotdOnTurn: z.boolean(),
    })
    .optional(),
  integrationsEnabled: z
    .object({
      leetcode: z.boolean(),
      codeforces: z.boolean(),
      codechef: z.boolean(),
    })
    .optional(),
  activeBatchId: z.string().optional(),
});

const batchSchema = z.object({
  name: z.string().min(2),
  academicYear: z.string().min(2),
  semester: z.string().min(2),
  startDate: z.string().min(4),
  endDate: z.string().min(4),
  active: z.boolean().default(true),
});

export function createAdminRouter(
  repo: DataRepository,
  audit: AuditService,
  syncService: SyncService,
  leaderboardService: LeaderboardService
) {
  const router = Router();
  router.use(requireRoles('core'));

  router.get('/overview', async (_req, res, next) => {
    try {
      const [
        members,
        mentors,
        potds,
        assignments,
        assignmentHistory,
        settings,
        auditLogs,
      ] = await Promise.all([
        repo.getMembers(),
        repo.getMentors(),
        repo.getPotdHistory(),
        repo.getCurrentAssignments(),
        repo.getAssignmentHistory(),
        repo.getPlatformSettings(),
        repo.getAuditLogs(25),
      ]);

      res.json({
        counts: {
          members: members.length,
          activeMembers: members.filter((m) => m.status === 'active').length,
          mentors: mentors.length,
          potds: potds.length,
          assignments: assignments.length,
        },
        settings,
        assignmentHistory: assignmentHistory.slice(-20).reverse(),
        recentAuditLogs: auditLogs,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/assign-mentor', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z
        .object({
          memberId: z.string().min(1),
          mentorId: z.string().min(1),
          semester: z.string().default('Fall 2026'),
          academicYear: z.string().default('2026'),
          reason: z.string().default('Core administrative assignment'),
        })
        .parse(req.body);

      const assignment = await repo.assignMemberToMentor({
        memberId: body.memberId,
        newMentorId: body.mentorId,
        assignedBy: req.auth!.userId,
        semester: body.semester,
        academicYear: body.academicYear,
        reason: body.reason,
      });
      await audit.log(req.auth!.user, 'admin.assign_mentor', 'assignment', body.memberId, body);
      res.json({ assignment });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit || 100)));
      const logs = await repo.getAuditLogs(limit);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  router.get('/settings', async (_req, res, next) => {
    try {
      const settings = await repo.getPlatformSettings();
      res.json({ settings });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/settings', async (req: AuthenticatedRequest, res, next) => {
    try {
      const patch = settingsPatchSchema.parse(req.body);
      const current = await repo.getPlatformSettings();
      const updated = {
        ...current,
        ...patch,
      };
      await repo.savePlatformSettings(updated);
      await audit.log(req.auth!.user, 'admin.update_settings', 'settings', 'platform', patch);
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get('/batches', async (_req, res, next) => {
    try {
      const settings = await repo.getPlatformSettings();
      res.json({
        activeBatchId: settings.activeBatchId,
        batches: settings.batches,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/batches', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = batchSchema.parse(req.body);
      const settings = await repo.getPlatformSettings();
      const newBatch = {
        id: `batch-${crypto.randomUUID().slice(0, 8)}`,
        ...body,
      };
      const batches = body.active
        ? settings.batches.map((b) => ({ ...b, active: false }))
        : [...settings.batches];
      batches.unshift(newBatch);

      const updated = {
        ...settings,
        activeBatchId: body.active ? newBatch.id : settings.activeBatchId,
        batches,
      };
      await repo.savePlatformSettings(updated);
      await audit.log(req.auth!.user, 'admin.create_batch', 'batch', newBatch.id, body);
      res.status(201).json({ batch: newBatch, settings: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sync-all', async (req: AuthenticatedRequest, res, next) => {
    try {
      const summary = await syncService.syncAllMembers();
      await audit.log(req.auth!.user, 'admin.sync_all', 'sync', 'club', {
        syncedCount: summary.syncedCount,
        failedCount: summary.failedCount,
      });
      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  router.get('/export', async (req, res, next) => {
    try {
      const format = req.query.format === 'csv' ? 'csv' : 'json';
      const leaderboard = await leaderboardService.getLeaderboard('acm-overall');
      if (format === 'csv') {
        const header =
          'rank,memberId,name,branch,academicYear,mentorName,acmScore,leetcodeRating,leetcodeSolved,codeforcesRating,codeforcesSolved,codechefRating,potdsVerified';
        const rows = leaderboard.entries.map(
          (e) =>
            `${e.rank},${e.memberId},"${e.name}",${e.branch},${e.academicYear},"${e.mentorName ?? ''}",${e.acmScore},${e.leetcodeRating ?? ''},${e.leetcodeSolved},${e.codeforcesRating ?? ''},${e.codeforcesSolved},${e.codechefRating ?? ''},${e.potdsVerified}`
        );
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="acm-codehub-club-report.csv"'
        );
        res.send([header, ...rows].join('\n'));
        return;
      }

      res.json(leaderboard);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
