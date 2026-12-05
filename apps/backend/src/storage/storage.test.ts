import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, LocalFileStorageService } from './index.js';

describe('LocalFileStorageService', () => {
  let tmpDir: string;
  let storage: LocalFileStorageService;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'acm-codehub-storage-'));
    storage = new LocalFileStorageService(tmpDir, 5000);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('writes, reads, lists, and deletes with SHA concurrency checks', async () => {
    const sha1 = await storage.write('users/test.json', { hello: 'world' });
    const read1 = await storage.readJson<{ hello: string }>('users/test.json');
    expect(read1?.data.hello).toBe('world');
    expect(read1?.sha).toBe(sha1);

    await expect(
      storage.write('users/test.json', { hello: 'stale' }, 'bad-sha')
    ).rejects.toThrow(ConflictError);

    const sha2 = await storage.write(
      'users/test.json',
      { hello: 'updated' },
      sha1
    );
    expect(sha2).not.toBe(sha1);

    const files = await storage.list('');
    expect(files).toEqual(['users/test.json']);

    await expect(storage.delete('users/test.json', sha1)).rejects.toThrow(
      ConflictError
    );
    await storage.delete('users/test.json', sha2);
    expect(await storage.exists('users/test.json')).toBe(false);
  });

  it('serializes concurrent updateJson operations without losing updates', async () => {
    await storage.write('counters/count.json', { items: [] as number[] });

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        storage.updateJson<{ items: number[] }>('counters/count.json', (curr) => ({
          items: [...(curr?.items ?? []), idx],
        }))
      )
    );

    const final = await storage.readJson<{ items: number[] }>('counters/count.json');
    expect(final?.data.items).toHaveLength(10);
    expect(new Set(final?.data.items).size).toBe(10);
  });
});
