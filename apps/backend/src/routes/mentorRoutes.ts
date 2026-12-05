import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireRoles, type AuthenticatedRequest } from '../middleware/auth.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { AuditService } from '../services/AuditService.js';

const assignSchema = z.object({
  memberId: z.string().min(1),
  mentorId: z.string().min(1),
  semester: z.string().default('Fall 2026'),
  academicYear: z.string().default('2026'),
  reason: z.string().default('Mentor assignment update'),
});

const feedbackSchema = z.object({
  memberId: z.string().min(1),
  message: z.string().min(3),
  focusTopics: z.array(z.string()).default([]),
});

export function createMentorRouter(repo: DataRepository, audit: AuditService) {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const [mentors, members] = await Promise.all([
        repo.getMentors(),
        repo.getMembers(),
      ]);
      const enriched = mentors.map((mentor) => ({
        ...mentor,
        assignedCount: members.filter(
          (m) => m.mentorId === mentor.id && m.status === 'active'
        ).length,
      }));
      res.json({ mentors: enriched });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/:id/members',
    requireRoles('core', 'mentor'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const mentorId = String(req.params.id);
        if (req.auth!.role === 'mentor' && req.auth!.userId !== mentorId) {
          res.status(403).json({
            error: 'Mentors can only view their own assigned members',
          });
          return;
        }
        const members = (await repo.getMembers()).filter(
          (m) => m.mentorId === mentorId
        );
        const enriched = await Promise.all(
          members.map(async (member) => ({
            ...member,
            cpProfile: await repo.getCpProfile(member.id),
            submissions: await repo.getMemberSubmissions(member.id),
          }))
        );
        res.json({ members: enriched });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/assign',
    requireRoles('core'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = assignSchema.parse(req.body);
        const [member, mentors] = await Promise.all([
          repo.getMemberById(body.memberId),
          repo.getMentors(),
        ]);
        if (!member) {
          res.status(404).json({ error: 'Member not found' });
          return;
        }
        if (!mentors.some((m) => m.id === body.mentorId)) {
          res.status(404).json({ error: 'Target mentor not found' });
          return;
        }

        const assignment = await repo.assignMemberToMentor({
          memberId: body.memberId,
          newMentorId: body.mentorId,
          assignedBy: req.auth!.userId,
          semester: body.semester,
          academicYear: body.academicYear,
          reason: body.reason,
        });

        await repo.createNotification({
          recipientId: body.memberId,
          type: 'announcement',
          title: 'Mentor Assignment Updated',
          message: `You have been assigned to mentor ${mentors.find((m) => m.id === body.mentorId)?.name}.`,
          link: '/dashboard',
        });

        await audit.log(req.auth!.user, 'mentors.assign', 'assignment', body.memberId, {
          mentorId: body.mentorId,
          reason: body.reason,
        });

        res.json({ assignment });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/assignments/history',
    requireRoles('core'),
    async (_req, res, next) => {
      try {
        const history = await repo.getAssignmentHistory();
        res.json({ history });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/feedback',
    requireRoles('mentor', 'core'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = feedbackSchema.parse(req.body);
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
            error: 'Mentors can only give feedback to their assigned members',
          });
          return;
        }

        const feedback = {
          id: `fb-${crypto.randomUUID().slice(0, 8)}`,
          memberId: body.memberId,
          mentorId: req.auth!.userId,
          mentorName: req.auth!.user.name,
          message: body.message,
          focusTopics: body.focusTopics,
          createdAt: new Date().toISOString(),
        };
        await repo.addMentorFeedback(feedback);
        await repo.createNotification({
          recipientId: body.memberId,
          type: 'announcement',
          title: 'New Mentor Feedback',
          message: `${req.auth!.user.name} left feedback on your progress.`,
          link: '/progress',
        });
        await audit.log(req.auth!.user, 'mentors.feedback', 'member', body.memberId);
        res.status(201).json({ feedback });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/feedback/:memberId', async (req: AuthenticatedRequest, res, next) => {
    try {
      const memberId = String(req.params.memberId);
      const member = await repo.getMemberById(memberId);
      if (!member) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }
      if (
        req.auth!.role === 'member' &&
        req.auth!.userId !== memberId
      ) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (
        req.auth!.role === 'mentor' &&
        req.auth!.userId !== memberId &&
        member.mentorId !== req.auth!.userId
      ) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const feedback = await repo.getMemberFeedback(memberId);
      res.json({ feedback });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
