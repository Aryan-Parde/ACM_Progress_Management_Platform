import {
  ConflictError,
  NotFoundError,
  normalizeStoragePath,
  serializeStoragePayload,
  type StorageReadResult,
  type StorageService,
} from './StorageService.js';
import { WriteQueue } from './WriteQueue.js';
import { MemoryCache } from './MemoryCache.js';

export interface GitHubStorageOptions {
  token: string;
  owner: string;
  repo: string;
  branch?: string;
  cacheTtlMs?: number;
}

interface GitHubContentsResponse {
  type: 'file' | 'dir';
  sha: string;
  content?: string;
  encoding?: string;
  path: string;
}

/**
 * GitHub Contents API backed StorageService.
 * Uses SHA-based optimistic concurrency, a per-path write queue, and TTL caching.
 */
export class GitHubStorageService implements StorageService {
  private readonly token: string;
  private readonly owner: string;
  private readonly repo: string;
  private readonly branch: string;
  private readonly writeQueue = new WriteQueue();
  private readonly cache: MemoryCache;

  constructor(options: GitHubStorageOptions) {
    if (!options.token || !options.owner || !options.repo) {
      throw new Error('GitHubStorageService requires token, owner, and repo');
    }
    this.token = options.token;
    this.owner = options.owner;
    this.repo = options.repo;
    this.branch = options.branch || 'main';
    this.cache = new MemoryCache(options.cacheTtlMs ?? 30_000);
  }

  private apiUrl(filePath: string): string {
    const encodedPath = filePath
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
    return `https://api.github.com/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${encodedPath}`;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'acm-codehub-backend',
    };
  }

  private async readRaw(filePath: string): Promise<StorageReadResult<string> | null> {
    const normalized = normalizeStoragePath(filePath);
    const cached = this.cache.get<StorageReadResult<string>>(`file:${normalized}`);
    if (cached) return cached;

    const url = `${this.apiUrl(normalized)}?ref=${encodeURIComponent(this.branch)}`;
    const res = await fetch(url, { headers: this.headers() });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`GitHub read failed (${res.status}) for ${normalized}: ${text}`);
    }

    const payload = (await res.json()) as GitHubContentsResponse;
    if (payload.type !== 'file' || payload.content === undefined) {
      return null;
    }
    const decoded = Buffer.from(payload.content, 'base64').toString('utf8');
    const result: StorageReadResult<string> = {
      data: decoded,
      sha: payload.sha,
    };
    this.cache.set(`file:${normalized}`, result);
    return result;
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
    commitMessage?: string
  ): Promise<string> {
    const normalized = normalizeStoragePath(filePath);

    return this.writeQueue.enqueue(normalized, async () => {
      const content = serializeStoragePayload(data);
      const body: Record<string, string> = {
        message: commitMessage || `chore(data): update ${normalized}`,
        content: Buffer.from(content, 'utf8').toString('base64'),
        branch: this.branch,
      };
      if (expectedSha) {
        body.sha = expectedSha;
      }

      const res = await fetch(this.apiUrl(normalized), {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify(body),
      });

      if (res.status === 409 || res.status === 422) {
        const text = await res.text();
        throw new ConflictError(`GitHub SHA conflict on ${normalized}: ${text}`);
      }
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`GitHub write failed (${res.status}) for ${normalized}: ${text}`);
      }

      const json = (await res.json()) as { content: { sha: string } };
      this.cache.invalidate(`file:${normalized}`);
      this.cache.invalidatePrefix('list:');
      return json.content.sha;
    });
  }

  async delete(
    filePath: string,
    expectedSha: string,
    commitMessage?: string
  ): Promise<void> {
    const normalized = normalizeStoragePath(filePath);

    return this.writeQueue.enqueue(normalized, async () => {
      const res = await fetch(this.apiUrl(normalized), {
        method: 'DELETE',
        headers: this.headers(),
        body: JSON.stringify({
          message: commitMessage || `chore(data): delete ${normalized}`,
          sha: expectedSha,
          branch: this.branch,
        }),
      });

      if (res.status === 404) {
        throw new NotFoundError(`GitHub file not found: ${normalized}`);
      }
      if (res.status === 409 || res.status === 422) {
        const text = await res.text();
        throw new ConflictError(`GitHub SHA conflict deleting ${normalized}: ${text}`);
      }
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`GitHub delete failed (${res.status}) for ${normalized}: ${text}`);
      }

      this.cache.invalidate(`file:${normalized}`);
      this.cache.invalidatePrefix('list:');
    });
  }

  async list(dirPath: string): Promise<string[]> {
    const normalized = dirPath ? normalizeStoragePath(dirPath) : '';
    const cacheKey = `list:${normalized}`;
    const cached = this.cache.get<string[]>(cacheKey);
    if (cached) return cached;

    const url = `${this.apiUrl(normalized)}?ref=${encodeURIComponent(this.branch)}`;
    const res = await fetch(url, { headers: this.headers() });
    if (res.status === 404) {
      return [];
    }
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`GitHub list failed (${res.status}) for ${normalized}: ${text}`);
    }

    const items = (await res.json()) as Array<{
      type: 'file' | 'dir';
      path: string;
    }>;
    const files: string[] = [];
    for (const item of items) {
      if (item.type === 'file') {
        files.push(item.path);
      } else if (item.type === 'dir') {
        const nested = await this.list(item.path);
        files.push(...nested);
      }
    }
    files.sort();
    this.cache.set(cacheKey, files);
    return files;
  }

  async exists(filePath: string): Promise<boolean> {
    const res = await this.readRaw(filePath);
    return res !== null;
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
