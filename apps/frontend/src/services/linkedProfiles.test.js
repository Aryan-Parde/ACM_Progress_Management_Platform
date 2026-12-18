import { describe, expect, it } from 'vitest';
import { hasSyncableProfile, linkedCpProfile, menteesToSync } from './linkedProfiles';

describe('linkedCpProfile', () => {
    const cpProfile = {
        leetcode: { username: 'Code_Crafter_01', totalSolved: 467 },
        codeforces: { handle: 'Sahil11Soni', solvedCount: 274 },
        codechef: { username: 'old_handle', solvedCount: 5 },
    };
    it('keeps only stats for the handles saved on My Profiles', () => {
        const { profile, needsSync } = linkedCpProfile({ leetcode: 'code_crafter_01', codeforces: 'Sahil11Soni', codechef: 'vnit_sahilsoni' }, cpProfile);
        expect(profile.leetcode.totalSolved).toBe(467);
        expect(profile.codeforces.solvedCount).toBe(274);
        expect(profile.codechef).toBeNull();
        expect(needsSync).toEqual(['codechef']);
    });
    it('drops platforms removed from My Profiles without asking for a sync', () => {
        const { profile, needsSync } = linkedCpProfile({ leetcode: 'Code_Crafter_01' }, cpProfile);
        expect(profile.codeforces).toBeNull();
        expect(profile.codechef).toBeNull();
        expect(needsSync).toEqual([]);
    });
    it('asks for a sync when a linked handle has never synced', () => {
        expect(linkedCpProfile({ codeforces: 'tourist' }, null).needsSync).toEqual(['codeforces']);
    });
});

describe('menteesToSync', () => {
    const mentees = [
        { memberId: 'a', platforms: { leetcode: 'a_lc' }, needsSync: [] },
        { memberId: 'b', platforms: { codeforces: 'b_cf' }, needsSync: ['codeforces'] },
        { memberId: 'c', platforms: { github: 'c_gh' }, needsSync: [] },
        { memberId: 'd', platforms: {}, needsSync: [] },
    ];
    it('includes every mentee with a handle that has stats (GitHub included)', () => {
        expect(menteesToSync(mentees).map((m) => m.memberId)).toEqual(['a', 'b', 'c']);
    });
    it('can be limited to new handles and stats over a day old', () => {
        const now = Date.parse('2026-12-11T12:00:00Z');
        const due = [
            ...mentees,
            { memberId: 'old', platforms: { leetcode: 'x' }, needsSync: [], lastSyncedAt: '2026-12-10T11:00:00Z' },
            { memberId: 'fresh', platforms: { leetcode: 'y' }, needsSync: [], lastSyncedAt: '2026-12-11T09:00:00Z' },
            { memberId: 'bad-date', platforms: { leetcode: 'z' }, needsSync: [], lastSyncedAt: 'not-a-date' },
        ];
        // Mentees with no valid lastSyncedAt (a, c, bad-date) are also due for sync.
        expect(menteesToSync(due, { onlyDue: true, now }).map((m) => m.memberId)).toEqual(['a', 'b', 'c', 'old', 'bad-date']);
        expect(menteesToSync(undefined)).toEqual([]);
    });
});

describe('hasSyncableProfile', () => {
    it('counts GitHub as syncable, but not link-only platforms', () => {
        expect(hasSyncableProfile({ github: 'octo' })).toBe(true);
        expect(hasSyncableProfile({ leetcode: 'lc' })).toBe(true);
        expect(hasSyncableProfile({ kaggle: 'kg', hackerrank: 'hr' })).toBe(false);
        expect(hasSyncableProfile(undefined)).toBe(false);
    });
});
