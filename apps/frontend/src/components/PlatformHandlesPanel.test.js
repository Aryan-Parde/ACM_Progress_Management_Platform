import { describe, expect, it } from 'vitest';
import { extractHandle, shownHandles } from './PlatformHandlesPanel';

const LC = 'https://leetcode.com/u/';
const CF = 'https://codeforces.com/profile/';
const GFG = 'https://www.geeksforgeeks.org/user/';
describe('extractHandle', () => {
    it.each([
        ['Code_Crafter_01', LC, 'Code_Crafter_01'],
        ['https://leetcode.com/u/Code_Crafter_01/', LC, 'Code_Crafter_01'],
        ['https://leetcode.com/Code_Crafter_01/', LC, 'Code_Crafter_01'],
        ['leetcode.com/u/Om_Swapnil_Gade', LC, 'Om_Swapnil_Gade'],
        ['https://codeforces.com/profile/Sahil11Soni', CF, 'Sahil11Soni'],
        ['codeforces.com/submissions/Sahil11Soni?page=2', CF, 'Sahil11Soni'],
        ['https://www.codechef.com/users/vnit_sahilsoni', 'https://www.codechef.com/users/', 'vnit_sahilsoni'],
        ['https://auth.geeksforgeeks.org/user/5539611etechn1zac/practice', GFG, '5539611etechn1zac'],
        ['https://www.geeksforgeeks.org/profile/abc?tab=activity', GFG, 'abc'],
        ['https://www.naukri.com/code360/profile/sahilsoni', 'https://www.naukri.com/code360/profile/', 'sahilsoni'],
        ['https://www.hackerearth.com/@sahil', 'https://www.hackerearth.com/@', 'sahil'],
        ['https://github.com/SahilSoni1111?tab=repositories', 'https://github.com/', 'SahilSoni1111'],
        ['@sahil', 'https://github.com/', 'sahil'],
    ])('%s -> %s', (raw, prefix, want) => {
        expect(extractHandle(raw, prefix)).toBe(want);
    });
});

describe('shownHandles', () => {
    it('keeps requested handles in the boxes while they wait for approval', () => {
        const shown = shownHandles({ leetcode: 'saved_lc' }, { requestedPlatforms: { leetcode: 'saved_lc', github: 'octo' } });
        expect(shown.github).toBe('octo');
        expect(shown.leetcode).toBe('saved_lc');
        expect(shown.kaggle).toBe('');
    });
    it('shows the saved handles when nothing is pending', () => {
        expect(shownHandles({ leetcode: 'saved_lc' }, null).leetcode).toBe('saved_lc');
    });
});
