import crypto from 'node:crypto';
import type { UserProfile } from '@acm-codehub/shared';
import type { DataRepository } from './DataRepository.js';

export class AuditService {
  constructor(private readonly repo: DataRepository) {}

  async log(
    actor: Pick<UserProfile, 'id' | 'role' | 'name'>,
    action: string,
    targetType: string,
    targetId: string,
    details: Record<string, unknown> = {}
  ): Promise<void> {
    await this.repo.appendAuditLog({
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      actorId: actor.id,
      actorRole: actor.role,
      actorName: actor.name,
      action,
      targetType,
      targetId,
      details,
    });
  }
}
