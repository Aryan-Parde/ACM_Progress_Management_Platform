import type { NextFunction, Request, Response } from 'express';
import type { UserProfile, UserRole } from '@acm-codehub/shared';
import type { AuthStore } from '../services/AuthStore.js';
import type { DataRepository } from '../services/DataRepository.js';

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    role: UserRole;
    email: string;
    jti: string;
    user: UserProfile;
  };
}

export function createAuthMiddleware(authStore: AuthStore, repo: DataRepository) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const header = req.headers.authorization;
      const token = header?.startsWith('Bearer ')
        ? header.slice('Bearer '.length).trim()
        : undefined;

      if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const payload = await authStore.verifyToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Invalid or expired session token' });
        return;
      }

      const user = await repo.getUserById(payload.sub);
      if (!user || user.status === 'inactive') {
        res.status(403).json({ error: 'Account is inactive or unavailable' });
        return;
      }

      req.auth = {
        userId: user.id,
        role: user.role,
        email: user.email,
        jti: payload.jti,
        user,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRoles(...roles: UserRole[]) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.auth.role)) {
      res.status(403).json({
        error: `Forbidden: requires role ${roles.join(' or ')}`,
      });
      return;
    }
    next();
  };
}
