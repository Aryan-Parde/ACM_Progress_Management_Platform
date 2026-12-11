import { describe, expect, it } from 'vitest';
import { getColumnsForLeaderboardType } from './LeaderboardPage';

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
    it('shows only LeetCode details for leetcode filter', () => {
        const cols = getColumnsForLeaderboardType('leetcode');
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
        const cols = getColumnsForLeaderboardType('codeforces');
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
        const cols = getColumnsForLeaderboardType('codechef');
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
            'LC',
            'CF',
            'POTDs',
            'Streak',
        ]);
    });
});
