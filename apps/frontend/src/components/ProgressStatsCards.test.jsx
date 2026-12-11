import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AwardsCard, collectBadges, contestCounts, contestRankings, mergeTopics, ProblemsSolvedCard, topicTotals } from './ProgressStatsCards';

const cpProfile = {
    leetcode: {
        contestRating: 1680, easySolved: 262, mediumSolved: 352, hardSolved: 30,
        topics: { Array: 250, 'Hash Table': 85, 'Depth-First Search': 50 },
        badges: [{ id: '1', name: '100 Days Badge 2026', icon: 'https://assets.leetcode.com/x.png', date: '2026-04-17' }],
    },
    codechef: { rating: 1484, highestRating: 1484, stars: '2★', solvedCount: 116, badges: [{ id: 'cc', name: 'Problem Solver - Bronze Badge', icon: null }] },
    codeforces: { rating: 1112, maxRating: 1123, rank: 'newbie', solvedCount: 274, topics: { arrays: 59, 'dfs and similar': 16, greedy: 133 } },
};
const contests = [
    { platform: 'LeetCode', ratingAfter: 1700 }, { platform: 'LeetCode', ratingAfter: 1650 },
    { platform: 'CodeChef', ratingAfter: 1400 }, { platform: 'Codeforces', ratingAfter: 1123 },
];
const all = new Set(['leetcode', 'codechef', 'codeforces']);

describe('mergeTopics', () => {
    it('joins LeetCode and Codeforces names and drops special tags', () => {
        expect(mergeTopics([['math', 260], ['Math', 140], ['Array', 500], ['*special', 1]])).toEqual([
            { name: 'Arrays', count: 500 }, { name: 'Math', count: 400 },
        ]);
    });
});

describe('Progress stats cards', () => {
    it('counts contests per linked platform', () => {
        expect(contestCounts(contests, all)).toMatchObject({ total: 4 });
        expect(contestCounts(contests, new Set(['leetcode'])).rows.map((r) => r.name)).toEqual(['LeetCode', 'CodeChef', 'Codeforces']);
        expect(contestCounts([], new Set(['leetcode'])).rows.map((r) => r.name)).toEqual(['LeetCode']);
    });
    it('reports current and max rating per platform', () => {
        const rows = contestRankings(cpProfile, contests, all);
        expect(rows.map((r) => [r.name, r.rating, r.max])).toEqual([
            ['LeetCode', 1680, 1700], ['CodeChef', 1484, 1484], ['Codeforces', 1112, 1123],
        ]);
        expect(contestRankings(cpProfile, contests, new Set(['codeforces']))).toHaveLength(1);
    });
    it('merges LeetCode and Codeforces tags into one topic list', () => {
        const topics = topicTotals(cpProfile, all);
        expect(topics[0]).toEqual({ name: 'Arrays', count: 309 });
        expect(topics.find((t) => t.name === 'DFS').count).toBe(66);
        expect(topics.find((t) => t.name === 'HashMap and Set').count).toBe(85);
    });
    it('shows difficulty and CP totals, and badges from linked platforms', () => {
        const html = renderToStaticMarkup(<ProblemsSolvedCard cpProfile={cpProfile} linkedKeys={all}/>);
        expect(html).toContain('644');
        expect(html).toContain('390');
        expect(collectBadges(cpProfile, new Set(['leetcode']))).toHaveLength(1);
        const awards = renderToStaticMarkup(<AwardsCard cpProfile={cpProfile} linkedKeys={all}/>);
        expect(awards).toContain('100 Days Badge 2026');
    });
});
