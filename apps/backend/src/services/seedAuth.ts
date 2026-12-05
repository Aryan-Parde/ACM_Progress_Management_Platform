import { hashPassword, type AuthStore } from './AuthStore.js';
import type { DataRepository } from './DataRepository.js';

/**
 * Ensures every user present in the data repository has a local credential
 * entry in the isolated AuthStore (default demo password: CodeHub@123) when
 * no credential exists yet. Never writes passwords into acm-codehub-data.
 */
export async function ensureSeedAuthCredentials(
  repo: DataRepository,
  authStore: AuthStore
): Promise<void> {
  const users = await repo.getAllUsers();
  const defaultHash = hashPassword('CodeHub@123');
  const now = new Date().toISOString();

  for (const user of users) {
    const existing = await authStore.findByUserId(user.id);
    if (!existing) {
      await authStore.upsertCredential({
        userId: user.id,
        email: user.email.toLowerCase(),
        passwordHash: defaultHash,
        role: user.role,
        emailVerified: true,
        updatedAt: now,
      });
    }
  }
}
