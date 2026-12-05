import { Router } from 'express';
import { z } from 'zod';
import {
  hashPassword,
  verifyPassword,
  type AuthStore,
} from '../services/AuthStore.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { AuditService } from '../services/AuditService.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const acceptInviteSchema = z.object({
  inviteToken: z.string().min(10),
  password: z.string().min(6),
  name: z.string().min(2).optional(),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(8),
  password: z.string().min(6),
});

const updateProfileSchema = z.object({
  name: z.string().min(2).optional(),
  branch: z.string().min(2).optional(),
  academicYear: z.string().min(2).optional(),
  avatarUrl: z.string().url().optional().or(z.literal('')),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(6).optional(),
});

export function createAuthRouter(
  authStore: AuthStore,
  repo: DataRepository,
  audit: AuditService,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.post('/login', async (req, res, next) => {
    try {
      const { email, password } = loginSchema.parse(req.body);
      const cred = await authStore.findByEmail(email);
      if (!cred || !cred.passwordHash || !verifyPassword(password, cred.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password' });
        return;
      }

      const user = await repo.getUserById(cred.userId);
      if (!user || user.status === 'inactive') {
        res.status(403).json({ error: 'Account is inactive' });
        return;
      }

      const token = authStore.signToken({
        sub: user.id,
        email: user.email,
        role: user.role,
      });

      await audit.log(user, 'auth.login', 'user', user.id);
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth) {
        await authStore.revokeToken(req.auth.jti);
        await audit.log(req.auth.user, 'auth.logout', 'user', req.auth.userId);
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    res.json({ user: req.auth!.user });
  });

  router.post('/register-invite', async (req, res, next) => {
    try {
      const body = acceptInviteSchema.parse(req.body);
      const cred = await authStore.acceptInvite(body.inviteToken, body.password);
      if (!cred) {
        res.status(400).json({ error: 'Invalid or expired invite token' });
        return;
      }

      const member = await repo.getMemberById(cred.userId);
      if (member) {
        await repo.saveMember({
          ...member,
          name: body.name ?? member.name,
          status: 'active',
          emailVerified: true,
        });
      }

      const user = await repo.getUserById(cred.userId);
      if (!user) {
        res.status(404).json({ error: 'User profile not found' });
        return;
      }

      const token = authStore.signToken({
        sub: user.id,
        email: user.email,
        role: user.role,
      });

      await audit.log(user, 'auth.invite_accepted', 'user', user.id);
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/forgot-password', async (req, res, next) => {
    try {
      const { email } = forgotSchema.parse(req.body);
      const resetToken = await authStore.createPasswordReset(email);
      res.json({
        ok: true,
        message: 'If the email exists, a recovery token has been issued.',
        // Returned in non-production for local testing
        ...(process.env.NODE_ENV !== 'production' && resetToken
          ? { devResetToken: resetToken }
          : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/reset-password', async (req, res, next) => {
    try {
      const { token, password } = resetSchema.parse(req.body);
      const ok = await authStore.resetPassword(token, password);
      if (!ok) {
        res.status(400).json({ error: 'Invalid or expired reset token' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = updateProfileSchema.parse(req.body);
      const user = req.auth!.user;

      if (body.newPassword) {
        const cred = await authStore.findByUserId(user.id);
        if (!cred || !body.currentPassword || !verifyPassword(body.currentPassword, cred.passwordHash)) {
          res.status(400).json({ error: 'Current password is incorrect' });
          return;
        }
        await authStore.upsertCredential({
          ...cred,
          passwordHash: hashPassword(body.newPassword),
          updatedAt: new Date().toISOString(),
        });
      }

      if (user.role === 'member') {
        const current = await repo.getMemberById(user.id);
        if (current) {
          const updated = {
            ...current,
            name: body.name ?? current.name,
            branch: body.branch ?? current.branch,
            academicYear: body.academicYear ?? current.academicYear,
            avatarUrl: body.avatarUrl !== undefined ? body.avatarUrl : current.avatarUrl,
          };
          await repo.saveMember(updated);
          res.json({ user: updated });
          return;
        }
      }

      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
