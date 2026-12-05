import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  ConflictError,
  NotFoundError,
  computeBlobSha,
  normalizeStoragePath,
  serializeStoragePayload,
  type StorageReadResult,
  type StorageService,
} from './StorageService.js';
import { WriteQueue } from './WriteQueue.js';
import { MemoryCache } from './MemoryCache.js';

export class LocalFileStorageService implements StorageService {
  private readonly rootDir: string;
  private readonly writeQueue = new WriteQueue();
  private readonly cache: MemoryCache;

  constructor(rootDir: string, cacheTtlMs = 15_000) {
    this.rootDir = path.resolve(rootDir);
    this.cache = new MemoryCache(cacheTtlMs);
  }

  private resolveAbsolute(relPath: string): string {
    const normalized = normalizeStoragePath(relPath);
    const abs = path.resolve(this.rootDir, normalized);
    if (!abs.startsWith(this.rootDir + path.sep) && abs !== this.rootDir) {
      throw new Error(`Path escapes storage root: ${relPath}`);
    }
    return abs;
  }

  private async readRaw(filePath: string): Promise<StorageReadResult<string> | null> {
    const normalized = normalizeStoragePath(filePath);
    const cached = this.cache.get<StorageReadResult<string>>(`file:${normalized}`);
    if (cached) {
      return cached;
    }

    const abs = this.resolveAbsolute(normalized);
    try {
      const content = await fs.readFile(abs, 'utf8');
      const result: StorageReadResult<string> = {
        data: content,
        sha: computeBlobSha(content),
      };
      this.cache.set(`file:${normalized}`, result);
      return result;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  async read(filePath: string): Promise<StorageReadResult<unknown> | null> {
    const raw = await this.readRaw(filePath);
    if (!raw) return null;
    if (filePath.endsWith('.json')) {
      return {
        data: JSON.parse(raw.data) as unknown,
        sha: raw.sha,
      };
    }
    return raw;
  }

  async readJson<T>(filePath: string): Promise<StorageReadResult<T> | null> {
    const raw = await this.readRaw(filePath);
    if (!raw) return null;
    return {
      data: JSON.parse(raw.data) as T,
      sha: raw.sha,
    };
  }

  async readText(filePath: string): Promise<StorageReadResult<string> | null> {
    return this.readRaw(filePath);
  }

  async write(
    filePath: string,
    data: unknown,
    expectedSha?: string,
    _commitMessage?: string
  ): Promise<string> {
    const normalized = normalizeStoragePath(filePath);

    return this.writeQueue.enqueue(normalized, async () => {
      const abs = this.resolveAbsolute(normalized);
      let currentSha: string | null = null;

      try {
        const existing = await fs.readFile(abs, 'utf8');
        currentSha = computeBlobSha(existing);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw err;
        }
      }

      if (expectedSha !== undefined) {
        if (currentSha === null) {
          throw new NotFoundError(
            `Cannot update missing file ${normalized} with expectedSha=${expectedSha}`
          );
        }
        if (currentSha !== expectedSha) {
          throw new ConflictError(
            `SHA conflict writing ${normalized}: expected ${expectedSha}, actual ${currentSha}`
          );
        }
      } else if (currentSha !== null) {
        throw new ConflictError(
          `File ${normalized} already exists; provide expectedSha to update`
        );
      }

      const serialized = serializeStoragePayload(data);
      const newSha = computeBlobSha(serialized);

      await fs.mkdir(path.dirname(abs), { recursive: true });
      const tmpPath = `${abs}.${crypto.randomUUID()}.tmp`;
      await fs.writeFile(tmpPath, serialized, 'utf8');
      await fs.rename(tmpPath, abs);

      this.cache.invalidate(`file:${normalized}`);
      this.cache.invalidatePrefix('list:');
      return newSha;
    });
  }

  async delete(
    filePath: string,
    expectedSha: string,
    _commitMessage?: string
  ): Promise<void> {
    const normalized = normalizeStoragePath(filePath);

    return this.writeQueue.enqueue(normalized, async () => {
      const abs = this.resolveAbsolute(normalized);
      let existing: string;
      try {
        existing = await fs.readFile(abs, 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          throw new NotFoundError(`File not found: ${normalized}`);
        }
        throw err;
      }

      const currentSha = computeBlobSha(existing);
      if (currentSha !== expectedSha) {
        throw new ConflictError(
          `SHA conflict deleting ${normalized}: expected ${expectedSha}, actual ${currentSha}`
        );
      }

      await fs.unlink(abs);
      this.cache.invalidate(`file:${normalized}`);
      this.cache.invalidatePrefix('list:');
    });
  }

  async list(dirPath: string): Promise<string[]> {
    const normalized = dirPath ? normalizeStoragePath(dirPath) : '';
    const cacheKey = `list:${normalized}`;
    const cached = this.cache.get<string[]>(cacheKey);
    if (cached) return cached;

    const abs = normalized
      ? this.resolveAbsolute(normalized)
      : this.rootDir;

    try {
      const entries = await fs.readdir(abs, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const rel = normalized ? `${normalized}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          const nested = await this.list(rel);
          files.push(...nested);
        } else if (entry.isFile()) {
          files.push(rel);
        }
      }
      files.sort();
      this.cache.set(cacheKey, files);
      return files;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }
  }

  async exists(filePath: string): Promise<boolean> {
    const normalized = normalizeStoragePath(filePath);
    const abs = this.resolveAbsolute(normalized);
    try {
      await fs.access(abs);
      return true;
    } catch {
      return false;
    }
  }

  async updateJson<T>(
    filePath: string,
    updater: (current: T | null) => T,
    commitMessage?: string,
    maxRetries = 15
  ): Promise<{ data: T; sha: string }> {
    let lastError: unknown;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const existing = await this.readJson<T>(filePath);
      const nextData = updater(existing ? existing.data : null);
      try {
        const sha = await this.write(
          filePath,
          nextData,
          existing?.sha,
          commitMessage
        );
        return { data: nextData, sha };
      } catch (err) {
        if (err instanceof ConflictError && attempt < maxRetries - 1) {
          this.cache.invalidate(`file:${normalizeStoragePath(filePath)}`);
          lastError = err;
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }
}
