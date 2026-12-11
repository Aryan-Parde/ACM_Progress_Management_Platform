import { describe, expect, it } from 'vitest';
import { linkedCpProfile, menteesToSync } from './linkedProfiles';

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
    it('includes every mentee with a handle that has stats', () => {
        expect(menteesToSync(mentees).map((m) => m.memberId)).toEqual(['a', 'b']);
    });
    it('can be limited to newly linked handles', () => {
        expect(menteesToSync(mentees, { onlyNew: true }).map((m) => m.memberId)).toEqual(['b']);
        expect(menteesToSync(undefined)).toEqual([]);
    });
});
