import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { MentorRecord, UserProfile } from '@acm-codehub/shared';
import { hashPassword, type AuthStore } from '../services/AuthStore.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { AuditService } from '../services/AuditService.js';
import { requireRoles, type AuthenticatedRequest } from '../middleware/auth.js';

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  rollNumber: z.string().optional(),
  role: z.enum(['member', 'mentor', 'core']).default('member'),
  branch: z.string().min(2),
  academicYear: z.string().min(2),
  semester: z.string().optional(),
  mentorId: z.string().nullable().optional(),
  password: z.string().min(6).optional(),
  specialization: z.array(z.string()).optional(),
});

const patchUserSchema = z.object({
  name: z.string().min(2).optional(),
  branch: z.string().min(2).optional(),
  academicYear: z.string().min(2).optional(),
  semester: z.string().optional(),
  rollNumber: z.string().optional(),
  status: z.enum(['active', 'inactive', 'invited']).optional(),
});

export function createUserRouter(
  authStore: AuthStore,
  repo: DataRepository,
  audit: AuditService
) {
  const router = Router();

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const role = req.auth!.role;
      const all = await repo.getAllUsers();
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
      const search = String(req.query.search || '').toLowerCase();
      const roleFilter = req.query.role ? String(req.query.role) : undefined;

      let visible = all;
      if (role === 'mentor') {
        visible = all.filter(
          (u) =>
            u.id === req.auth!.userId ||
            u.mentorId === req.auth!.userId
        );
      } else if (role === 'member') {
        visible = all.filter(
          (u) =>
            u.id === req.auth!.userId ||
            u.id === req.auth!.user.mentorId ||
            u.role === 'core'
        );
      }

      if (roleFilter) {
        visible = visible.filter((u) => u.role === roleFilter);
      }
      if (search) {
        visible = visible.filter(
          (u) =>
            u.name.toLowerCase().includes(search) ||
            u.email.toLowerCase().includes(search) ||
            (u.rollNumber ?? '').toLowerCase().includes(search)
        );
      }

      const start = (page - 1) * limit;
      res.json({
        items: visible.slice(start, start + limit),
        total: visible.length,
        page,
        limit,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const user = await repo.getUserById(targetId);
      if (!user) {
        res.status(404).json({ error: 'User not found' });
        return;
      }

      const actor = req.auth!;
      if (
        actor.role === 'member' &&
        actor.userId !== user.id &&
        actor.user.mentorId !== user.id
      ) {
        res.status(403).json({ error: 'Access denied to other member details' });
        return;
      }
      if (
        actor.role === 'mentor' &&
        actor.userId !== user.id &&
        user.mentorId !== actor.userId
      ) {
        res.status(403).json({ error: 'Cannot access another mentor’s member' });
        return;
      }

      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requireRoles('core'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createUserSchema.parse(req.body);
      const existing = await repo.getUserByEmail(body.email);
      if (existing) {
        res.status(409).json({ error: 'Email is already registered' });
        return;
      }

      const now = new Date().toISOString();
      const today = now.slice(0, 10);

      if (body.role === 'mentor') {
        const mentors = await repo.getMentors();
        const mentorId = `mentor-${String(mentors.length + 1).padStart(3, '0')}`;
        const mentor: MentorRecord = {
          id: mentorId,
          name: body.name,
          email: body.email.toLowerCase(),
          role: 'mentor',
          branch: body.branch,
          academicYear: body.academicYear,
          specialization: body.specialization ?? ['DSA', 'Competitive Programming'],
          maxCapacity: 15,
          joinedAt: today,
          status: body.password ? 'active' : 'invited',
        };
        await repo.saveMentors([...mentors, mentor]);
        const inviteToken = body.password
          ? undefined
          : await authStore.createInvite(mentorId, mentor.email, 'mentor');
        if (body.password) {
          await authStore.upsertCredential({
            userId: mentorId,
            email: mentor.email,
            passwordHash: hashPassword(body.password),
            role: 'mentor',
            emailVerified: true,
            updatedAt: now,
          });
        }
        await audit.log(req.auth!.user, 'users.create_mentor', 'mentor', mentorId, {
          email: mentor.email,
        });
        res.status(201).json({ user: mentor, inviteToken });
        return;
      }

      if (body.role === 'core') {
        const cores = await repo.getCoreUsers();
        const coreId = `core-${String(cores.length + 1).padStart(3, '0')}`;
        const core = {
          id: coreId,
          name: body.name,
          email: body.email.toLowerCase(),
          role: 'core' as const,
          title: 'ACM Core Coordinator',
          branch: body.branch,
          academicYear: body.academicYear,
          joinedAt: today,
          status: 'active' as const,
        };
        await repo.saveCoreUsers([...cores, core]);
        await authStore.upsertCredential({
          userId: coreId,
          email: core.email,
          passwordHash: hashPassword(body.password || 'CodeHub@123'),
          role: 'core',
          emailVerified: true,
          updatedAt: now,
        });
        await audit.log(req.auth!.user, 'users.create_core', 'core', coreId);
        res.status(201).json({ user: core });
        return;
      }

      const members = await repo.getMembers();
      const memberId = `member-${String(members.length + 1).padStart(3, '0')}-${crypto.randomBytes(2).toString('hex')}`;
      const member: UserProfile = {
        id: memberId,
        name: body.name,
        email: body.email.toLowerCase(),
        rollNumber: body.rollNumber,
        role: 'member',
        branch: body.branch,
        academicYear: body.academicYear,
        semester: body.semester ?? 'Fall 2026',
        mentorId: body.mentorId ?? null,
        joinedAt: today,
        platforms: {},
        status: body.password ? 'active' : 'invited',
        emailVerified: Boolean(body.password),
      };

      await repo.saveMember(member);
      let inviteToken: string | undefined;
      if (body.password) {
        await authStore.upsertCredential({
          userId: memberId,
          email: member.email,
          passwordHash: hashPassword(body.password),
          role: 'member',
          emailVerified: true,
          updatedAt: now,
        });
      } else {
        inviteToken = await authStore.createInvite(memberId, member.email, 'member');
      }

      if (body.mentorId) {
        await repo.assignMemberToMentor({
          memberId,
          newMentorId: body.mentorId,
          assignedBy: req.auth!.userId,
          semester: member.semester ?? 'Fall 2026',
          academicYear: member.academicYear,
          reason: 'Initial member onboarding',
        });
      }

      await audit.log(req.auth!.user, 'users.create_member', 'member', memberId, {
        email: member.email,
        mentorId: body.mentorId,
      });

      res.status(201).json({ user: member, inviteToken });
    } catch (err) {
      next(err);
    }
  });

  router.post('/invite', requireRoles('core'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = createUserSchema.omit({ password: true }).parse(req.body);
      req.body = { ...body };
      const existing = await repo.getUserByEmail(body.email);
      if (existing) {
        res.status(409).json({ error: 'User with this email already exists' });
        return;
      }

      const members = await repo.getMembers();
      const memberId = `member-${String(members.length + 1).padStart(3, '0')}-${crypto.randomBytes(2).toString('hex')}`;
      const member: UserProfile = {
        id: memberId,
        name: body.name,
        email: body.email.toLowerCase(),
        rollNumber: body.rollNumber,
        role: 'member',
        branch: body.branch,
        academicYear: body.academicYear,
        semester: body.semester ?? 'Fall 2026',
        mentorId: body.mentorId ?? null,
        joinedAt: new Date().toISOString().slice(0, 10),
        platforms: {},
        status: 'invited',
        emailVerified: false,
      };
      await repo.saveMember(member);
      const inviteToken = await authStore.createInvite(memberId, member.email, 'member');
      if (body.mentorId) {
        await repo.assignMemberToMentor({
          memberId,
          newMentorId: body.mentorId,
          assignedBy: req.auth!.userId,
          semester: member.semester ?? 'Fall 2026',
          academicYear: member.academicYear,
          reason: 'Invited onboarding',
        });
      }
      await audit.log(req.auth!.user, 'users.invite', 'member', memberId, {
        email: member.email,
      });
      res.status(201).json({ user: member, inviteToken });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', requireRoles('core'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const patch = patchUserSchema.parse(req.body);
      const member = await repo.getMemberById(targetId);
      if (member) {
        const updated: UserProfile = { ...member, ...patch };
        await repo.saveMember(updated);
        await audit.log(req.auth!.user, 'users.update', 'member', member.id, patch);
        res.json({ user: updated });
        return;
      }

      const mentors = await repo.getMentors();
      const idx = mentors.findIndex((m) => m.id === targetId);
      if (idx >= 0) {
        const updated: MentorRecord = {
          ...mentors[idx],
          name: patch.name ?? mentors[idx].name,
          branch: patch.branch ?? mentors[idx].branch,
          academicYear: patch.academicYear ?? mentors[idx].academicYear,
          status: patch.status ?? mentors[idx].status,
        };
        const copy = [...mentors];
        copy[idx] = updated;
        await repo.saveMentors(copy);
        await audit.log(req.auth!.user, 'users.update_mentor', 'mentor', updated.id, patch);
        res.json({ user: updated });
        return;
      }

      res.status(404).json({ error: 'User not found' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/promote', requireRoles('core'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const member = await repo.getMemberById(targetId);
      if (!member) {
        res.status(404).json({ error: 'Member not found for promotion' });
        return;
      }

      const mentors = await repo.getMentors();
      const mentorId = `mentor-${String(mentors.length + 1).padStart(3, '0')}`;
      const newMentor: MentorRecord = {
        id: mentorId,
        name: member.name,
        email: member.email,
        role: 'mentor',
        branch: member.branch,
        academicYear: member.academicYear,
        specialization: ['DSA', 'Competitive Programming'],
        maxCapacity: 15,
        joinedAt: member.joinedAt,
        status: 'active',
      };
      await repo.saveMentors([...mentors, newMentor]);
      await repo.saveMember({ ...member, status: 'inactive' });

      const cred = await authStore.findByUserId(member.id);
      if (cred) {
        await authStore.upsertCredential({
          ...cred,
          userId: mentorId,
          role: 'mentor',
          updatedAt: new Date().toISOString(),
        });
      }

      await audit.log(req.auth!.user, 'users.promote_to_mentor', 'member', member.id, {
        newMentorId: mentorId,
      });

      res.json({ mentor: newMentor });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/deactivate', requireRoles('core'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const member = await repo.getMemberById(targetId);
      if (!member) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }
      const updated = { ...member, status: 'inactive' as const };
      await repo.saveMember(updated);
      await audit.log(req.auth!.user, 'users.deactivate', 'member', member.id);
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/activate', requireRoles('core'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const member = await repo.getMemberById(targetId);
      if (!member) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }
      const updated = { ...member, status: 'active' as const };
      await repo.saveMember(updated);
      await audit.log(req.auth!.user, 'users.activate', 'member', member.id);
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
