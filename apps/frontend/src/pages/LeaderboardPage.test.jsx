import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
    findMyRank,
    getColumnsForLeaderboardType,
    getYearFilterOptionsForRole,
    isPlatformLeaderboardType,
    LeaderboardPage,
    YEAR_FILTER_OPTIONS,
} from './LeaderboardPage';

const sampleRow = {
    rank: 1,
    memberId: 'm-1',
    name: 'Aarav',
    branch: 'CSE',
    academicYear: '2026',
    mentorName: 'Vikram',
    acmScore: 88.5,
    components: { P: 80, C: 75, D: 90, A: 85 },
    leetcodeHandle: 'aarav_lc',
    leetcodeRating: 1850,
    leetcodeSolved: 420,
    leetcodeEasy: 150,
    leetcodeMedium: 220,
    leetcodeHard: 50,
    leetcodeContests: 18,
    codeforcesHandle: 'aarav_cf',
    codeforcesRating: 1510,
    codeforcesMaxRating: 1580,
    codeforcesRank: 'specialist',
    codeforcesSolved: 310,
    codechefHandle: 'aarav_cc',
    codechefRating: 1720,
    codechefHighestRating: 1790,
    codechefStars: '3★',
    codechefSolved: 145,
    potdsVerified: 24,
    currentStreak: 12,
};

describe('Leaderboard platform columns', () => {
    it('hides platform handles from mentors and members', () => {
        for (const role of ['mentor', 'member']) {
            for (const type of ['leetcode', 'codeforces', 'codechef']) {
                const labels = getColumnsForLeaderboardType(type, role).map((c) => c.label);
                expect(labels).not.toContain('Handle');
            }
        }
    });

    it('shows only LeetCode details for leetcode filter', () => {
        const cols = getColumnsForLeaderboardType('leetcode', 'core');
        expect(cols.map((c) => c.label)).toEqual([
            'Rank',
            'Member',
            'Handle',
            'Contest Rating',
            'Solved',
            'Easy / Med / Hard',
            'Contests',
        ]);
        const values = cols.slice(2).map((c) => String(c.render(sampleRow)));
        expect(values).toEqual(['aarav_lc', '1850', '420', '150 / 220 / 50', '18']);
    });

    it('shows only Codeforces details for codeforces filter', () => {
        const cols = getColumnsForLeaderboardType('codeforces', 'core');
        expect(cols.map((c) => c.label)).toEqual([
            'Rank',
            'Member',
            'Handle',
            'Rating',
            'Max Rating',
            'Rank Title',
            'Solved',
        ]);
        const values = cols.slice(2).map((c) => String(c.render(sampleRow)));
        expect(values).toEqual(['aarav_cf', '1510', '1580', 'specialist', '310']);
    });

    it('shows only CodeChef details for codechef filter', () => {
        const cols = getColumnsForLeaderboardType('codechef', 'core');
        expect(cols.map((c) => c.label)).toEqual([
            'Rank',
            'Member',
            'Handle',
            'Rating',
            'Highest Rating',
            'Stars',
            'Solved',
        ]);
        const values = cols.slice(2).map((c) => String(c.render(sampleRow)));
        expect(values).toEqual(['aarav_cc', '1720', '1790', '3★', '145']);
    });

    it('shows overall columns for acm-overall filter', () => {
        const cols = getColumnsForLeaderboardType('acm-overall');
        expect(cols.map((c) => c.label)).toEqual([
            'Rank',
            'Member',
            'Mentor',
            'ACM Score',
            'P / C / D / A',
            'Overall Streak',
        ]);
        expect(cols[5].render({ ...sampleRow, overallStreak: 15 })).toBe('15d');
    });

    it('renders staff rows without a POTD component value', () => {
        const cols = getColumnsForLeaderboardType('acm-overall');
        const staffRow = {
            ...sampleRow,
            role: 'mentor',
            components: { P: 40, C: 80, D: 47.5, A: null },
        };
        expect(String(cols[4].render(staffRow))).toBe('40/80/48/—');
    });

    it('enables Rating / Questions Solved toggle only for platform filters', () => {
        expect(isPlatformLeaderboardType('leetcode')).toBe(true);
        expect(isPlatformLeaderboardType('codeforces')).toBe(true);
        expect(isPlatformLeaderboardType('codechef')).toBe(true);
        expect(isPlatformLeaderboardType('acm-overall')).toBe(false);
        expect(isPlatformLeaderboardType('acm-potd')).toBe(false);

        for (const platform of ['leetcode', 'codeforces', 'codechef']) {
            const metrics = getColumnsForLeaderboardType(platform)
                .map((c) => c.metric)
                .filter(Boolean);
            expect(metrics).toEqual(['rating', 'solved']);
        }
    });

    it('provides All Years, 1st Years, 2nd Years, 3rd Years and 4th Years filter options', () => {
        expect(YEAR_FILTER_OPTIONS).toEqual([
            { value: 'all', label: 'All Years' },
            { value: '1st', label: '1st Years' },
            { value: '2nd', label: '2nd Years' },
            { value: '3rd', label: '3rd Years' },
            { value: '4th', label: '4th Years' },
        ]);
    });

    it('shows Core the year filter as buttons, with All Years selected', () => {
        const html = renderToStaticMarkup(<LeaderboardPage userRole="core"/>);
        for (const label of ['All Years', '1st Years', '2nd Years', '3rd Years', '4th Years']) {
            expect(html).toContain(`>${label}</button>`);
        }
        expect(html).toMatch(/aria-pressed="true"[^>]*>All Years</);
    });

    it('shows the year of study under the member name when known', () => {
        const member = getColumnsForLeaderboardType('acm-overall')[1];
        const known = renderToStaticMarkup(member.render({ ...sampleRow, academicYear: '2026', yearOfStudy: '1st' }));
        expect(known).toContain('1st Year');
        expect(known).not.toContain('2026');
        const unknown = renderToStaticMarkup(member.render({ ...sampleRow, academicYear: 'CSE-A', yearOfStudy: null }));
        expect(unknown).toContain('CSE-A');
    });

    it('shows only Mentor, POTDs Solved, and POTD Streak for acm-potd filter', () => {
        const cols = getColumnsForLeaderboardType('acm-potd');
        expect(cols.map((c) => c.label)).toEqual([
            'Rank',
            'Member',
            'Mentor',
            'POTDs Solved',
            'POTD Streak',
        ]);
        const values = cols.slice(2).map((c) => String(c.render({ ...sampleRow, potdStreak: 7 })));
        expect(values).toEqual(['Vikram', '24', '7d']);
    });

    it('renders score info button instead of visible formula under heading on ACM Overall', () => {
        const html = renderToStaticMarkup(<LeaderboardPage />);
        expect(html).toContain('How ACM Score is calculated');
        expect(html).not.toContain('Normalized scoring:');
    });

    it('gives each role its own year buttons', () => {
        const labels = (role) => getYearFilterOptionsForRole(role).map((o) => o.label);
        expect(labels('core')).toEqual(['All Years', '1st Years', '2nd Years', '3rd Years', '4th Years']);
        expect(labels('mentor')).toEqual(['1st + 2nd Years', '1st Years', '2nd Years']);
        expect(labels('member')).toEqual(['My Year']);

        const mentorHtml = renderToStaticMarkup(<LeaderboardPage userRole="mentor"/>);
        expect(mentorHtml).toMatch(/aria-pressed="true"[^>]*>1st \+ 2nd Years</);
        expect(mentorHtml).toContain('>2nd Years</button>');
        expect(mentorHtml).not.toContain('3rd Years');
        expect(mentorHtml).not.toContain('All Years');
    });

    it('shows mentees a fixed label for their own year instead of buttons', () => {
        const html = renderToStaticMarkup(<LeaderboardPage userRole="member"/>);
        expect(html).toContain('My Year');
        expect(html).not.toContain('aria-pressed');
        expect(html).not.toContain('2nd Years');
    });

    it('finds the signed-in user in the rows', () => {
        const rows = [{ memberId: 'a', rank: 1 }, { memberId: 'me', rank: 7 }];
        expect(findMyRank(rows, 'me')).toBe(7);
        expect(findMyRank(rows, 'nobody')).toBeNull();
        expect(findMyRank(rows, undefined)).toBeNull();
    });
});
