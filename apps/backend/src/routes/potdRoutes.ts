import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type {
  PotdRecord,
  PotdRotationConfig,
  PotdRotationDay,
  PotdSubmission,
} from '@acm-codehub/shared';
import { requireRoles, type AuthenticatedRequest } from '../middleware/auth.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { AuditService } from '../services/AuditService.js';
import type { SyncService } from '../services/SyncService.js';
import { PotdAutoDetectService } from '../services/PotdAutoDetectService.js';

const createPotdSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(2),
  platform: z.enum(['LeetCode', 'Codeforces', 'CodeChef', 'Other']),
  url: z.string().url(),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']),
  topics: z.array(z.string()).min(1),
  description: z.string().optional(),
  hints: z.array(z.string()).default([]),
  deadline: z.string().optional(),
  status: z.enum(['scheduled', 'published', 'cancelled']).default('published'),
});

const patchPotdSchema = z.object({
  status: z.enum(['scheduled', 'published', 'cancelled']).optional(),
  title: z.string().min(2).optional(),
  url: z.string().url().optional(),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']).optional(),
  topics: z.array(z.string()).optional(),
  description: z.string().optional(),
  hints: z.array(z.string()).optional(),
  deadline: z.string().optional(),
});

const updateRotationSchema = z.object({
  anchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  mentorOrder: z.array(z.string().min(1)).min(1),
  overrides: z.record(z.string(), z.string()).optional(),
});

const submitPotdSchema = z.object({
  potdId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  proofUrl: z.string().url().optional().or(z.literal('')),
  notes: z.string().optional(),
});

const verifySchema = z.object({
  memberId: z.string().min(1),
  submissionId: z.string().min(1),
  decision: z.enum(['Verified', 'Rejected']),
  comment: z.string().optional(),
});

function resolveAssignedMentorForDate(
  date: string,
  rotation: PotdRotationConfig
): string | null {
  if (rotation.overrides?.[date]) {
    return rotation.overrides[date];
  }
  if (rotation.mentorOrder.length === 0) return null;
  const anchorMs = Date.parse(`${rotation.anchorDate}T00:00:00Z`);
  const targetMs = Date.parse(`${date}T00:00:00Z`);
  const diffDays = Math.floor((targetMs - anchorMs) / 86400_000);
  const idx =
    ((diffDays % rotation.mentorOrder.length) + rotation.mentorOrder.length) %
    rotation.mentorOrder.length;
  return rotation.mentorOrder[idx];
}

export function createPotdRouter(
  repo: DataRepository,
  audit: AuditService,
  syncService?: SyncService
) {
  const router = Router();
  const autoDetect = new PotdAutoDetectService(repo, audit);

  router.get('/rotation', async (req, res, next) => {
    try {
      const days = Math.min(30, Math.max(1, Number(req.query.days || 7)));
      const [rotation, mentors, history] = await Promise.all([
        repo.getPotdRotation(),
        repo.getMentors(),
        repo.getPotdHistory(),
      ]);
      const mentorMap = new Map(mentors.map((m) => [m.id, m.name]));
      const potdByDate = new Map(history.map((p) => [p.date, p]));

      const todayStr = new Date().toISOString().slice(0, 10);
      const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
      const schedule: PotdRotationDay[] = [];

      for (let i = 0; i < days; i++) {
        const d = new Date(todayMs + i * 86400_000).toISOString().slice(0, 10);
        const mentorId = resolveAssignedMentorForDate(d, rotation) ?? '';
        schedule.push({
          date: d,
          mentorId,
          mentorName: mentorMap.get(mentorId) ?? (mentorId || 'Unassigned'),
          potd: potdByDate.get(d) ?? null,
        });
      }

      res.json({
        rotation,
        today: schedule[0] ?? null,
        schedule,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/rotation',
    requireRoles('core'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = updateRotationSchema.parse(req.body);
        const existing = await repo.getPotdRotation();
        const updated: PotdRotationConfig = {
          anchorDate: body.anchorDate ?? existing.anchorDate,
          mentorOrder: body.mentorOrder,
          overrides: body.overrides ?? existing.overrides ?? {},
        };
        await repo.savePotdRotation(updated);
        await audit.log(req.auth!.user, 'potd.rotation_update', 'potd', 'rotation', {
          anchorDate: updated.anchorDate,
          mentorOrder: updated.mentorOrder,
        });
        res.json({ rotation: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/today', async (req: AuthenticatedRequest, res, next) => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const [rotation, mentors] = await Promise.all([
        repo.getPotdRotation(),
        repo.getMentors(),
      ]);
      const assignedMentorId = resolveAssignedMentorForDate(today, rotation);
      const assignedMentorName = assignedMentorId
        ? mentors.find((m) => m.id === assignedMentorId)?.name ?? assignedMentorId
        : null;

      let potd = await repo.getPotdByDate(today);
      if (!potd || potd.status === 'cancelled') {
        const history = await repo.getPotdHistory();
        potd = history.find((p) => p.status === 'published') ?? null;
      }

      if (!potd) {
        res.json({
          potd: null,
          mySubmission: null,
          todayTurn: {
            date: today,
            mentorId: assignedMentorId,
            mentorName: assignedMentorName,
          },
        });
        return;
      }

      const subs = await repo.getMemberSubmissions(req.auth!.userId);
      const mySubmission = subs.find((s) => s.potdId === potd!.id) ?? null;
      res.json({
        potd,
        mySubmission,
        todayTurn: {
          date: today,
          mentorId: assignedMentorId,
          mentorName: assignedMentorName,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auto-detect', async (req: AuthenticatedRequest, res, next) => {
    try {
      const memberId = req.auth!.userId;
      const targetDate =
        typeof req.body?.date === 'string' ? req.body.date : undefined;

      const member = await repo.getMemberById(memberId);
      if (!member) {
        res.status(400).json({
          error: 'Only member/mentoring-member accounts can auto-detect submissions',
        });
        return;
      }

      const syncResult = syncService
        ? await syncService.syncMember(memberId)
        : null;
      const profile =
        syncResult?.profile ?? (await repo.getCpProfile(memberId));

      if (!profile) {
        res.json({ detected: [], checkedPotds: 0, syncResult });
        return;
      }

      const result = await autoDetect.detectForMember(
        memberId,
        profile,
        targetDate
      );
      const subs = await repo.getMemberSubmissions(memberId);
      const newlyDetectedIds = new Set(syncResult?.autoDetectedPotds ?? []);
      const newlyDetectedFromSync = subs.filter((s) =>
        newlyDetectedIds.has(s.potdId)
      );
      const allDetected = [
        ...result.detected,
        ...newlyDetectedFromSync.filter(
          (s) => !result.detected.some((d) => d.id === s.id)
        ),
      ];
      const alreadyVerified = result.alreadyVerified.filter(
        (s) => !allDetected.some((d) => d.id === s.id)
      );

      res.json({
        detected: allDetected,
        alreadyVerified,
        checkedPotds: result.checkedPotds,
        submissions: subs,
        syncWarnings: syncResult?.errors ?? [],
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/history', async (req: AuthenticatedRequest, res, next) => {
    try {
      const [history, mySubs] = await Promise.all([
        repo.getPotdHistory(),
        repo.getMemberSubmissions(req.auth!.userId),
      ]);
      const subMap = new Map(mySubs.map((s) => [s.potdId, s]));
      res.json({
        potds: history.map((p) => ({
          ...p,
          mySubmission: subMap.get(p.id) ?? null,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/pending',
    requireRoles('core', 'mentor'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const [members, allSubs, potds] = await Promise.all([
          repo.getMembers(),
          repo.getAllSubmissions(),
          repo.getPotdHistory(),
        ]);

        const visibleMemberIds = new Set(
          members
            .filter((m) =>
              req.auth!.role === 'core'
                ? true
                : m.mentorId === req.auth!.userId
            )
            .map((m) => m.id)
        );

        const memberMap = new Map(members.map((m) => [m.id, m]));
        const potdMap = new Map(potds.map((p) => [p.id, p]));

        const queue = allSubs
          .filter((s) => visibleMemberIds.has(s.memberId))
          .map((s) => ({
            ...s,
            memberName: memberMap.get(s.memberId)?.name ?? s.memberId,
            potdTitle: potdMap.get(s.potdId)?.title ?? s.potdTitle ?? s.potdId,
          }))
          .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

        res.json({ submissions: queue });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const role = req.auth!.role;
      const [settings, rotation, mentors] = await Promise.all([
        repo.getPlatformSettings(),
        repo.getPotdRotation(),
        repo.getMentors(),
      ]);

      if (role === 'member') {
        res.status(403).json({ error: 'Members cannot publish POTDs' });
        return;
      }

      const body = createPotdSchema.parse(req.body);
      const assignedMentorId = resolveAssignedMentorForDate(body.date, rotation);

      if (role === 'mentor') {
        if (!settings.mentorPermissions.canPublishPotdOnTurn) {
          res.status(403).json({
            error: 'Mentor POTD publishing is disabled by Core',
          });
          return;
        }
        if (assignedMentorId && assignedMentorId !== req.auth!.userId) {
          const turnName =
            mentors.find((m) => m.id === assignedMentorId)?.name ??
            assignedMentorId;
          res.status(403).json({
            error: `It is ${turnName}'s turn to post the POTD for ${body.date}`,
          });
          return;
        }
      }

      const history = await repo.getPotdHistory();
      const potdId = `POTD-${body.date.slice(0, 4)}-${String(history.length + 1).padStart(3, '0')}`;

      const potd: PotdRecord = {
        id: potdId,
        date: body.date,
        title: body.title,
        platform: body.platform,
        difficulty: body.difficulty,
        topics: body.topics,
        url: body.url,
        description: body.description,
        hints: body.hints,
        deadline: body.deadline || `${body.date}T23:59:00`,
        createdBy: req.auth!.userId,
        createdByName: req.auth!.user.name,
        assignedMentorId: assignedMentorId ?? req.auth!.userId,
        createdAt: new Date().toISOString(),
        status: body.status,
      };

      await repo.savePotd(potd);
      if (potd.status === 'published') {
        await repo.createNotification({
          recipientId: 'all',
          type: 'potd_published',
          title: `New POTD by ${req.auth!.user.name}: ${potd.title}`,
          message: `${potd.difficulty} problem on ${potd.platform} is live for all members!`,
          link: '/potd',
        });
      }

      await audit.log(req.auth!.user, 'potd.create', 'potd', potdId, {
        date: potd.date,
        title: potd.title,
      });

      res.status(201).json({ potd });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:id',
    requireRoles('core', 'mentor'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const potdId = String(req.params.id);
        const patch = patchPotdSchema.parse(req.body);
        const history = await repo.getPotdHistory();
        const existing = history.find((p) => p.id === potdId);
        if (!existing) {
          res.status(404).json({ error: 'POTD not found' });
          return;
        }
        if (
          req.auth!.role === 'mentor' &&
          existing.createdBy !== req.auth!.userId
        ) {
          res.status(403).json({
            error: 'Mentors can only edit POTDs they created',
          });
          return;
        }
        const updated: PotdRecord = { ...existing, ...patch };
        await repo.savePotd(updated);
        await audit.log(req.auth!.user, 'potd.update', 'potd', existing.id, patch);
        res.json({ potd: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/submit', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = submitPotdSchema.parse(req.body);
      const potd = await repo.getPotdByDate(body.date);
      if (!potd || potd.id !== body.potdId) {
        res.status(404).json({ error: 'POTD not found for this date' });
        return;
      }

      const now = new Date();
      const isLate = now.getTime() > Date.parse(potd.deadline);
      const memberId = req.auth!.userId;
      const existing = await repo.getMemberSubmissions(memberId);

      const submission: PotdSubmission = {
        id: `sub-${crypto.randomUUID().slice(0, 8)}`,
        potdId: potd.id,
        date: potd.date,
        memberId,
        potdTitle: potd.title,
        status: isLate ? 'Late' : 'Submitted',
        proofUrl: body.proofUrl || undefined,
        notes: body.notes,
        submittedAt: now.toISOString(),
        isLate,
      };

      const filtered = existing.filter((s) => s.potdId !== potd.id);
      await repo.saveMemberSubmissions(memberId, [submission, ...filtered]);

      await audit.log(req.auth!.user, 'potd.submit', 'submission', submission.id, {
        potdId: potd.id,
        isLate,
      });

      res.status(201).json({ submission });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/verify',
    requireRoles('core', 'mentor'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = verifySchema.parse(req.body);
        const member = await repo.getMemberById(body.memberId);
        if (!member) {
          res.status(404).json({ error: 'Member not found' });
          return;
        }
        if (
          req.auth!.role === 'mentor' &&
          member.mentorId !== req.auth!.userId
        ) {
          res.status(403).json({
            error: 'Mentors can only verify submissions of their assigned members',
          });
          return;
        }

        const subs = await repo.getMemberSubmissions(body.memberId);
        const idx = subs.findIndex((s) => s.id === body.submissionId);
        if (idx < 0) {
          res.status(404).json({ error: 'Submission not found' });
          return;
        }

        const updated: PotdSubmission = {
          ...subs[idx],
          status: body.decision,
          verifiedBy: req.auth!.userId,
          verifiedAt: new Date().toISOString(),
          verifierComment: body.comment,
        };
        const copy = [...subs];
        copy[idx] = updated;
        await repo.saveMemberSubmissions(body.memberId, copy);

        await repo.createNotification({
          recipientId: body.memberId,
          type: body.decision === 'Verified' ? 'potd_verified' : 'potd_rejected',
          title:
            body.decision === 'Verified'
              ? 'POTD Submission Verified'
              : 'POTD Submission Needs Attention',
          message:
            body.comment ||
            `Your POTD submission for ${updated.date} was marked ${body.decision}.`,
          link: '/potd',
        });

        await audit.log(req.auth!.user, 'potd.verify', 'submission', updated.id, {
          memberId: body.memberId,
          decision: body.decision,
        });

        res.json({ submission: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:id/analytics',
    requireRoles('core', 'mentor'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const potdId = String(req.params.id);
        const [members, allSubs] = await Promise.all([
          repo.getMembers(),
          repo.getAllSubmissions(),
        ]);
        const scopedMembers = members.filter((m) =>
          req.auth!.role === 'core'
            ? m.status === 'active'
            : m.status === 'active' && m.mentorId === req.auth!.userId
        );
        const subMap = new Map(
          allSubs
            .filter((s) => s.potdId === potdId)
            .map((s) => [s.memberId, s])
        );

        const memberRows = scopedMembers.map((m) => ({
          memberId: m.id,
          name: m.name,
          status: subMap.get(m.id)?.status ?? 'Not Started',
          submittedAt: subMap.get(m.id)?.submittedAt ?? null,
        }));

        const verified = memberRows.filter((r) => r.status === 'Verified').length;
        const pending = memberRows.filter(
          (r) => r.status === 'Submitted' || r.status === 'Late'
        ).length;
        const completed = memberRows.filter(
          (r) => r.status !== 'Not Started' && r.status !== 'Rejected'
        ).length;

        res.json({
          potdId,
          totalAssigned: scopedMembers.length,
          completedCount: completed,
          pendingCount: pending,
          verifiedCount: verified,
          completionPercentage:
            scopedMembers.length > 0
              ? Math.round((completed / scopedMembers.length) * 100)
              : 0,
          members: memberRows,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
