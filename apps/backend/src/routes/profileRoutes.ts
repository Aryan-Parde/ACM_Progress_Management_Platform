import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { PlatformHandles, ProfileChangeRequest } from '@acm-codehub/shared';
import { requireRoles, type AuthenticatedRequest } from '../middleware/auth.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { SyncService } from '../services/SyncService.js';
import type { AuditService } from '../services/AuditService.js';

const MANUAL_SYNC_COOLDOWN_MS = 10 * 60 * 1000;

const connectSchema = z.object({
  leetcode: z.string().trim().optional(),
  codeforces: z.string().trim().optional(),
  codechef: z.string().trim().optional(),
  reason: z.string().trim().max(300).optional(),
});

const reviewRequestSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  comment: z.string().trim().max(300).optional(),
});

function normalizeHandles(handles: PlatformHandles): PlatformHandles {
  const clean = (val?: string) => {
    const trimmed = val?.trim();
    return trimmed ? trimmed : undefined;
  };
  return {
    leetcode: clean(handles.leetcode),
    codeforces: clean(handles.codeforces),
    codechef: clean(handles.codechef),
  };
}

function handlesEqual(a: PlatformHandles, b: PlatformHandles): boolean {
  return (
    (a.leetcode ?? '') === (b.leetcode ?? '') &&
    (a.codeforces ?? '') === (b.codeforces ?? '') &&
    (a.codechef ?? '') === (b.codechef ?? '')
  );
}

export function createProfileRouter(
  repo: DataRepository,
  syncService: SyncService,
  audit: AuditService
) {
  const router = Router();
  const lastManualSyncClickMs = new Map<string, number>();

  router.post('/connect', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = connectSchema.parse(req.body);
      const userId = req.auth!.userId;
      const role = req.auth!.role;
      let targetProfile = await repo.getMemberById(userId);
      if (!targetProfile) {
        const userRec = await repo.getUserById(userId);
        if (!userRec || (role !== 'member' && role !== 'mentor' && role !== 'core')) {
          res.status(400).json({ error: 'Only member/mentor accounts connect CP profiles' });
          return;
        }
        targetProfile = userRec;
      }

      const currentPlatforms = normalizeHandles(targetProfile.platforms ?? {});
      const requestedPlatforms = normalizeHandles({
        leetcode:
          body.leetcode !== undefined ? body.leetcode : currentPlatforms.leetcode,
        codeforces:
          body.codeforces !== undefined
            ? body.codeforces
            : currentPlatforms.codeforces,
        codechef:
          body.codechef !== undefined ? body.codechef : currentPlatforms.codechef,
      });

      if (handlesEqual(currentPlatforms, requestedPlatforms)) {
        res.json({
          changed: false,
          pendingApproval: false,
          platforms: currentPlatforms,
        });
        return;
      }

      // Core accounts apply directly without needing higher approval
      if (role === 'core') {
        await repo.saveMember({ ...targetProfile, platforms: requestedPlatforms });
        const syncResult = await syncService.syncMember(userId);
        await audit.log(req.auth!.user, 'profiles.connect', 'member', userId, {
          ...requestedPlatforms,
        });
        res.json({ platforms: requestedPlatforms, syncResult, pendingApproval: false });
        return;
      }

      // Members require their Mentor's permission; Mentors require ACM Core's permission
      const approverRole: 'mentor' | 'core' =
        role === 'mentor' || !targetProfile.mentorId ? 'core' : 'mentor';
      const approverMentorId =
        approverRole === 'mentor' ? (targetProfile.mentorId ?? null) : null;

      const changeRequest: ProfileChangeRequest = {
        id: `pcr-${crypto.randomUUID().slice(0, 8)}`,
        userId,
        userName: targetProfile.name,
        userRole: role,
        currentPlatforms,
        requestedPlatforms,
        approverRole,
        approverMentorId,
        reason: body.reason || undefined,
        status: 'pending',
        requestedAt: new Date().toISOString(),
      };

      await repo.saveProfileChangeRequest(changeRequest);

      if (approverRole === 'mentor' && approverMentorId) {
        await repo.createNotification({
          recipientId: approverMentorId,
          type: 'announcement',
          title: 'Profile Change Request',
          message: `${targetProfile.name} requested permission to update CP profile handles.`,
          link: '/my-members',
        });
      } else {
        const coreUsers = await repo.getCoreUsers();
        await Promise.all(
          coreUsers.map((c) =>
            repo.createNotification({
              recipientId: c.id,
              type: 'announcement',
              title: 'Mentor Profile Change Request',
              message: `${targetProfile!.name} (${role}) requested ACM Core approval to update CP profile handles.`,
              link: '/mentors-admin',
            })
          )
        );
      }

      await audit.log(
        req.auth!.user,
        'profiles.change_requested',
        role,
        userId,
        {
          requestId: changeRequest.id,
          approverRole,
          approverMentorId,
          requestedPlatforms,
        }
      );

      res.status(202).json({
        pendingApproval: true,
        request: changeRequest,
        platforms: currentPlatforms,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/change-requests', async (req: AuthenticatedRequest, res, next) => {
    try {
      const all = await repo.getProfileChangeRequests();
      const userId = req.auth!.userId;
      const role = req.auth!.role;

      const myRequests = all.filter((r) => r.userId === userId);
      let pendingApprovals: ProfileChangeRequest[] = [];
      let history: ProfileChangeRequest[] = [];

      if (role === 'mentor') {
        pendingApprovals = all.filter(
          (r) =>
            r.status === 'pending' &&
            r.approverRole === 'mentor' &&
            r.approverMentorId === userId &&
            r.userId !== userId
        );
        history = all.filter(
          (r) =>
            r.status !== 'pending' &&
            r.approverRole === 'mentor' &&
            r.approverMentorId === userId
        );
      } else if (role === 'core') {
        pendingApprovals = all.filter(
          (r) => r.status === 'pending' && r.approverRole === 'core'
        );
        history = all.filter((r) => r.status !== 'pending');
      }

      res.json({ myRequests, pendingApprovals, history });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/change-requests/:requestId/review',
    requireRoles('mentor', 'core'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const requestId = String(req.params.requestId);
        const body = reviewRequestSchema.parse(req.body);
        const all = await repo.getProfileChangeRequests();
        const item = all.find((r) => r.id === requestId);
        if (!item) {
          res.status(404).json({ error: 'Profile change request not found' });
          return;
        }
        if (item.status !== 'pending') {
          res.status(409).json({ error: 'Request has already been reviewed' });
          return;
        }
        if (item.userId === req.auth!.userId) {
          res.status(403).json({
            error: 'You cannot approve or reject your own profile change request',
          });
          return;
        }

        if (item.approverRole === 'mentor') {
          if (
            req.auth!.role !== 'mentor' ||
            item.approverMentorId !== req.auth!.userId
          ) {
            res.status(403).json({
              error: 'Only the assigned mentor can approve this member profile change',
            });
            return;
          }
        } else if (req.auth!.role !== 'core') {
          res.status(403).json({
            error: 'ACM Core approval is required for mentor profile changes',
          });
          return;
        }

        let syncResult: Awaited<ReturnType<SyncService['syncMember']>> | null =
          null;
        if (body.decision === 'approved') {
          let targetMember = await repo.getMemberById(item.userId);
          if (!targetMember) {
            const fallbackUser = await repo.getUserById(item.userId);
            if (!fallbackUser) {
              res.status(404).json({ error: 'Target user not found' });
              return;
            }
            targetMember = {
              ...fallbackUser,
              alsoMember: fallbackUser.role === 'mentor' ? true : fallbackUser.alsoMember,
            };
          }
          await repo.saveMember({
            ...targetMember,
            platforms: normalizeHandles(item.requestedPlatforms),
          });
          syncResult = await syncService.syncMember(item.userId);
        }

        const updated = await repo.updateProfileChangeRequest(item.id, {
          status: body.decision,
          reviewedAt: new Date().toISOString(),
          reviewedBy: req.auth!.userId,
          reviewedByName: req.auth!.user.name,
          reviewerComment: body.comment || undefined,
        });

        await repo.createNotification({
          recipientId: item.userId,
          type: 'announcement',
          title:
            body.decision === 'approved'
              ? 'Profile Change Approved'
              : 'Profile Change Rejected',
          message:
            body.decision === 'approved'
              ? `${req.auth!.user.name} approved your CP profile handle update and synced your stats.`
              : `${req.auth!.user.name} rejected your CP profile handle update${body.comment ? `: ${body.comment}` : '.'}`,
          link: '/profiles',
        });

        await audit.log(
          req.auth!.user,
          `profiles.change_${body.decision}`,
          item.userRole,
          item.userId,
          { requestId: item.id, comment: body.comment }
        );

        res.json({ request: updated, syncResult });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/change-requests/:requestId',
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const requestId = String(req.params.requestId);
        const deleted = await repo.deletePendingProfileChangeRequest(
          requestId,
          req.auth!.userId
        );
        if (!deleted) {
          res.status(404).json({ error: 'Pending request not found' });
          return;
        }
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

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
        const prevClickMs = lastManualSyncClickMs.get(targetId);
        if (prevClickMs !== undefined) {
          const elapsedMs = Date.now() - prevClickMs;
          if (elapsedMs >= 0 && elapsedMs < MANUAL_SYNC_COOLDOWN_MS) {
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
      if (req.auth!.role === 'member') {
        lastManualSyncClickMs.set(targetId, Date.now());
      }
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
