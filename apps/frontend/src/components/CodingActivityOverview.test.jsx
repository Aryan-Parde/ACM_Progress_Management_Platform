import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { activityTotals, CodingActivityOverview, DayDetails, formatSolvedAt, hiddenSolvedSources, solvedOnDay } from './CodingActivityOverview';

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

describe('CodingActivityOverview', () => {
    it('merges submissions from every platform into one heatmap', () => {
        const cpProfile = {
            leetcode: { totalSolved: 100, submissionCalendar: { [daysAgo(0)]: 2, [daysAgo(1)]: 3 } },
            codeforces: { solvedCount: 40, submissionCalendar: { [daysAgo(1)]: 4 } },
            codechef: { solvedCount: 10, submissionCalendar: { [daysAgo(5)]: 1 } },
        };
        const html = renderToStaticMarkup(<CodingActivityOverview cpProfile={cpProfile} contests={[]} submissions={[]}/>);
        const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        expect(text).toContain('Questions Solved 150');      // 100 + 40 + 10
        expect(text).toContain('Active Days 3');              // 3 distinct days
        expect(text).toContain('Submissions 10');             // 2 + 3 + 4 + 1
        expect(text).toContain('Max.Streak 2');               // today + yesterday
        expect(text).toContain('Current.Streak 2');
        expect(html).toContain(': 7 submissions');            // yesterday = LC 3 + CF 4
    });

    it('lists the questions solved on a clicked day, per platform', () => {
        const day = '2026-12-03';
        const ts = Date.parse(`${day}T10:00:00Z`) / 1000;
        const cpProfile = {
            codeforces: { solvedByDate: { [day]: [{ id: '1775-B', title: 'Gardener and the Array', rating: 1300, tags: ['bitmasks'], timestamp: ts }] } },
            leetcode: { solvedByDate: { [day]: [{ id: 'two-sum', title: 'Two Sum', difficulty: 'Easy', timestamp: ts }] } },
        };
        const html = renderToStaticMarkup(<DayDetails date={day} activity={{ total: 5, lc: 2, cf: 3, cc: 0, acm: 0 }} cpProfile={cpProfile} submissions={[]} onClose={() => { }}/>);
        const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        // Compact summary first; question list only behind "View details".
        expect(text).toContain('5 submissions');
        expect(text).toContain('2 questions solved');
        expect(text).toContain('View details');
        expect(text).not.toContain('Gardener and the Array');

        const solved = solvedOnDay(day, cpProfile, []);
        expect(solved.cf.map((q) => q.title)).toEqual(['Gardener and the Array']);
        expect(solved.lc.map((q) => q.difficulty)).toEqual(['Easy']);
        expect(solved.cc).toEqual([]);
    });

    it('says LeetCode is hiding titles instead of reporting zero solved', () => {
        const date = '2026-12-10';
        const activity = { total: 12, lc: 12, cf: 0, cc: 0, acm: 0 };
        const cpProfile = { leetcode: { submissionCalendar: { [date]: 12 }, recentSubmissions: [] } };
        const solved = solvedOnDay(date, cpProfile, []);
        expect([...hiddenSolvedSources(activity, solved, cpProfile)]).toEqual(['lc']);
        const html = renderToStaticMarkup(<DayDetails date={date} activity={activity} cpProfile={cpProfile} submissions={[]} onClose={() => { }}/>);
        expect(html).toContain('solved questions not shared');
        expect(html).not.toContain('>0</span> questions solved');
        // A visible list with nothing on that day is a real zero, not hidden.
        const visible = { leetcode: { ...cpProfile.leetcode, recentSubmissions: [{ titleSlug: 'x' }] } };
        expect(hiddenSolvedSources(activity, solvedOnDay(date, visible, []), visible).size).toBe(0);
    });

    it('lists questions for profiles synced before solvedByDate existed', () => {
        const ts = String(Date.UTC(2026, 11, 10, 11, 23) / 1000);
        const cpProfile = {
            leetcode: {
                submissionCalendar: { '2026-12-10': 1 },
                recentSubmissions: [{ title: 'Replace Elements in an Array', titleSlug: 'replace-elements-in-an-array', timestamp: ts }],
            },
            codeforces: { recentAccepted: [{ contestId: 1775, index: 'B', title: 'Gardener and the Array', timestamp: Number(ts) }] },
        };
        const solved = solvedOnDay('2026-12-10', cpProfile, []);
        expect(solved.lc.map((q) => q.title)).toEqual(['Replace Elements in an Array']);
        expect(solved.cf.map((q) => q.id)).toEqual(['1775-B']);
        expect(solvedOnDay('2026-12-09', cpProfile, []).lc).toEqual([]);
        // Not duplicated when solvedByDate already has the same question.
        cpProfile.leetcode.solvedByDate = { '2026-12-10': [{ id: 'replace-elements-in-an-array', title: 'Replace Elements in an Array', difficulty: 'Easy' }] };
        expect(solvedOnDay('2026-12-10', cpProfile, []).lc).toHaveLength(1);
    });
});

describe('activityTotals', () => {
    it('adds up solved questions, active days and the longest streak', () => {
        const cpProfile = {
            leetcode: { totalSolved: 100, submissionCalendar: { '2026-03-01': 2, '2026-03-02': 1 } },
            codeforces: { solvedCount: 40, submissionCalendar: { '2026-03-02': 4, '2026-03-03': 1 } },
            codechef: { solvedCount: 10, submissionCalendar: { '2026-05-01': 1 } },
        };
        expect(activityTotals(cpProfile, [])).toEqual({ solved: 150, activeDays: 4, maxStreak: 3 });
        expect(activityTotals({}, undefined)).toEqual({ solved: 0, activeDays: 0, maxStreak: 0 });
    });
});

describe('formatSolvedAt', () => {
    it('accepts seconds or milliseconds and ignores missing times', () => {
        const ms = Date.UTC(2026, 11, 10, 11, 23);
        expect(formatSolvedAt(ms / 1000)).toBe(formatSolvedAt(ms));
        expect(formatSolvedAt(String(ms / 1000))).toMatch(/\d:\d{2}/);
        expect(formatSolvedAt(undefined)).toBeNull();
    });
});

describe('platformActivity', () => {
    it('counts LeetCode, CodeChef and Codeforces only', async () => {
        const { platformActivity } = await import('./CodingActivityOverview');
        const cpProfile = {
            leetcode: { submissionCalendar: { '2026-12-01': 2 } },
            codeforces: { submissionCalendar: { '2026-12-01': 3, '2026-12-02': 4 } },
            codechef: { submissionCalendar: { '2026-12-02': 1 } },
        };
        const contests = [{ platform: 'ACM', date: '2026-12-03', problemsSolved: 2 }];
        const days = platformActivity(cpProfile, contests);
        expect(days['2026-12-01']).toMatchObject({ lc: 2, cf: 3, total: 5 });
        expect(days['2026-12-02']).toMatchObject({ cf: 4, cc: 1, total: 5 });
        expect(days['2026-12-03']).toBeUndefined();
    });
});
