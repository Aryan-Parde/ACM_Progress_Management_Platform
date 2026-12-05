import crypto from 'node:crypto';

export class ConflictError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export interface StorageReadResult<T = unknown> {
  data: T;
  sha: string;
}

export interface StorageService {
  read(filePath: string): Promise<StorageReadResult<unknown> | null>;
  readJson<T>(filePath: string): Promise<StorageReadResult<T> | null>;
  readText(filePath: string): Promise<StorageReadResult<string> | null>;
  write(
    filePath: string,
    data: unknown,
    expectedSha?: string,
    commitMessage?: string
  ): Promise<string>;
  delete(
    filePath: string,
    expectedSha: string,
    commitMessage?: string
  ): Promise<void>;
  list(dirPath: string): Promise<string[]>;
  exists(filePath: string): Promise<boolean>;
  updateJson<T>(
    filePath: string,
    updater: (current: T | null) => T,
    commitMessage?: string,
    maxRetries?: number
  ): Promise<{ data: T; sha: string }>;
}

/**
 * Computes a Git-compatible blob SHA-1 hash for deterministic optimistic concurrency.
 */
export function computeBlobSha(content: string | Buffer): string {
  const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  const header = Buffer.from(`blob ${buf.length}\0`, 'utf8');
  return crypto.createHash('sha1').update(header).update(buf).digest('hex');
}

export function normalizeStoragePath(inputPath: string): string {
  const cleaned = inputPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned.split('/').some((seg) => seg === '..' || seg === '.')) {
    throw new Error(`Invalid storage path: ${inputPath}`);
  }
  return cleaned;
}

export function serializeStoragePayload(data: unknown): string {
  if (typeof data === 'string') {
    return data;
  }
  return JSON.stringify(data, null, 2) + '\n';
}
