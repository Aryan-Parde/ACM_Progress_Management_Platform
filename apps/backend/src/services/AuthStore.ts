import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { UserRole } from '@acm-codehub/shared';
import { WriteQueue } from '../storage/WriteQueue.js';

export interface AuthCredentialRecord {
  userId: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  inviteToken?: string;
  inviteExpiresAt?: string;
  resetToken?: string;
  resetExpiresAt?: string;
  emailVerified: boolean;
  updatedAt: string;
}

interface AuthStoreData {
  credentials: AuthCredentialRecord[];
  revokedTokens: string[];
}

export interface SessionPayload {
  sub: string;
  email: string;
  role: UserRole;
  jti: string;
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

/**
 * Isolated authentication credential store outside acm-codehub-data so no
 * password hashes, invite tokens, or secrets are ever committed to GitHub JSON.
 */
export class AuthStore {
  private readonly filePath: string;
  private readonly jwtSecret: string;
  private readonly writeQueue = new WriteQueue();

  constructor(authStoreDir: string, jwtSecret: string) {
    this.filePath = path.join(authStoreDir, 'credentials.json');
    this.jwtSecret = jwtSecret;
  }

  private async load(): Promise<AuthStoreData> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return JSON.parse(raw) as AuthStoreData;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return { credentials: [], revokedTokens: [] };
      }
      throw err;
    }
  }

  private async save(data: AuthStoreData): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    await fs.rename(tmp, this.filePath);
  }

  async findByEmail(email: string): Promise<AuthCredentialRecord | undefined> {
    const data = await this.load();
    const target = email.trim().toLowerCase();
    return data.credentials.find((c) => c.email.toLowerCase() === target);
  }

  async findByUserId(userId: string): Promise<AuthCredentialRecord | undefined> {
    const data = await this.load();
    return data.credentials.find((c) => c.userId === userId);
  }

  async upsertCredential(record: AuthCredentialRecord): Promise<void> {
    await this.writeQueue.enqueue('auth-store', async () => {
      const data = await this.load();
      const idx = data.credentials.findIndex((c) => c.userId === record.userId);
      if (idx >= 0) {
        data.credentials[idx] = record;
      } else {
        data.credentials.push(record);
      }
      await this.save(data);
    });
  }

  async createInvite(
    userId: string,
    email: string,
    role: UserRole
  ): Promise<string> {
    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    await this.upsertCredential({
      userId,
      email: email.toLowerCase(),
      passwordHash: '',
      role,
      inviteToken: token,
      inviteExpiresAt: expiresAt,
      emailVerified: false,
      updatedAt: new Date().toISOString(),
    });
    return token;
  }

  async acceptInvite(
    inviteToken: string,
    password: string
  ): Promise<AuthCredentialRecord | null> {
    return this.writeQueue.enqueue('auth-store', async () => {
      const data = await this.load();
      const rec = data.credentials.find((c) => c.inviteToken === inviteToken);
      if (!rec) return null;
      if (rec.inviteExpiresAt && Date.now() > Date.parse(rec.inviteExpiresAt)) {
        return null;
      }
      rec.passwordHash = hashPassword(password);
      rec.inviteToken = undefined;
      rec.inviteExpiresAt = undefined;
      rec.emailVerified = true;
      rec.updatedAt = new Date().toISOString();
      await this.save(data);
      return rec;
    });
  }

  async createPasswordReset(email: string): Promise<string | null> {
    return this.writeQueue.enqueue('auth-store', async () => {
      const data = await this.load();
      const rec = data.credentials.find(
        (c) => c.email.toLowerCase() === email.trim().toLowerCase()
      );
      if (!rec) return null;
      const token = crypto.randomBytes(20).toString('hex');
      rec.resetToken = token;
      rec.resetExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      rec.updatedAt = new Date().toISOString();
      await this.save(data);
      return token;
    });
  }

  async resetPassword(token: string, newPassword: string): Promise<boolean> {
    return this.writeQueue.enqueue('auth-store', async () => {
      const data = await this.load();
      const rec = data.credentials.find((c) => c.resetToken === token);
      if (!rec) return false;
      if (rec.resetExpiresAt && Date.now() > Date.parse(rec.resetExpiresAt)) {
        return false;
      }
      rec.passwordHash = hashPassword(newPassword);
      rec.resetToken = undefined;
      rec.resetExpiresAt = undefined;
      rec.updatedAt = new Date().toISOString();
      await this.save(data);
      return true;
    });
  }

  signToken(payload: Omit<SessionPayload, 'jti' | 'exp'>, ttlSeconds = 86400 * 7): string {
    const full: SessionPayload = {
      ...payload,
      jti: crypto.randomUUID(),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
    const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const bodyB64 = Buffer.from(JSON.stringify(full)).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.jwtSecret)
      .update(`${headerB64}.${bodyB64}`)
      .digest('base64url');
    return `${headerB64}.${bodyB64}.${sig}`;
  }

  async verifyToken(token: string): Promise<SessionPayload | null> {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, bodyB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.jwtSecret)
      .update(`${headerB64}.${bodyB64}`)
      .digest('base64url');
    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return null;
    }
    const payload = JSON.parse(
      Buffer.from(bodyB64, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    const data = await this.load();
    if (data.revokedTokens.includes(payload.jti)) {
      return null;
    }
    return payload;
  }

  async revokeToken(jti: string): Promise<void> {
    await this.writeQueue.enqueue('auth-store', async () => {
      const data = await this.load();
      if (!data.revokedTokens.includes(jti)) {
        data.revokedTokens.push(jti);
        if (data.revokedTokens.length > 500) {
          data.revokedTokens = data.revokedTokens.slice(-500);
        }
        await this.save(data);
      }
    });
  }
}
