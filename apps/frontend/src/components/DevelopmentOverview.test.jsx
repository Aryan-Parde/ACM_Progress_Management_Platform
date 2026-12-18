import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ActivityViewSwitch, DevelopmentOverview, devRangeStats, linkedGithub } from './DevelopmentOverview';

const calendar = {
    '2025-06-01': 4,
    '2026-12-10': 2,
    '2026-12-11': 1,
    '2026-12-12': 5,
    '2026-12-16': 3,
    '2026-12-17': 1,
    '2026-12-18': 2,
};
const github = {
    username: 'aarav-gh',
    calendar,
    commits: 115,
    pullRequests: 3,
    issues: 0,
    stars: 2,
    publicRepos: 4,
    languages: [
        { name: 'JavaScript', percent: 75 },
        { name: 'Python', percent: 25 },
    ],
    syncStatus: 'success',
};

describe('devRangeStats', () => {
    it('counts contributions and streaks for the last 365 days', () => {
        const s = devRangeStats(calendar, 'current', '2026-12-18');
        expect(s.contributions).toBe(14);
        expect(s.activeDays).toBe(6);
        expect(s.maxStreak).toBe(3);
        expect(s.currentStreak).toBe(3);
    });

    it('counts a calendar year on its own, and lists the years with data', () => {
        const s = devRangeStats(calendar, '2025', '2026-12-18');
        expect(s.contributions).toBe(4);
        expect(s.currentStreak).toBe(3);
        expect(s.years).toEqual([2026, 2025]);
    });

    it('keeps the current streak when today has no contributions yet', () => {
        const s = devRangeStats(calendar, 'current', '2026-12-19');
        expect(s.currentStreak).toBe(3);
        expect(devRangeStats(calendar, 'current', '2026-12-20').currentStreak).toBe(0);
    });
});

describe('linkedGithub', () => {
    it('uses synced stats only when they belong to the linked handle', () => {
        expect(linkedGithub({ github: 'Aarav-GH' }, { github })).toBe(github);
        expect(linkedGithub({ github: 'someone-else' }, { github })).toBeNull();
        expect(linkedGithub({}, { github })).toBeNull();
    });
});

describe('DevelopmentOverview', () => {
    it('asks to link GitHub when no handle is saved', () => {
        const html = renderToStaticMarkup(<DevelopmentOverview handle="" github={null}/>);
        expect(html).toContain('Link your GitHub on My Profiles');
    });

    it('asks to sync when the handle has no stats yet', () => {
        const html = renderToStaticMarkup(<DevelopmentOverview handle="aarav-gh" github={null}/>);
        expect(html).toContain('Press Sync');
    });

    it('shows totals, heatmap header, languages and stats', () => {
        const html = renderToStaticMarkup(<DevelopmentOverview handle="aarav-gh" github={github}/>);
        for (const text of ['Total Contributions', 'Total Active Days', 'Contributions', 'Max.Streak', 'Current.Streak', 'Languages', 'JavaScript', '75%', 'Stars', 'Commits', 'PRs', 'Issues', '115']) {
            expect(html).toContain(text);
        }
    });
});

describe('ActivityViewSwitch', () => {
    it('shows both views and marks the selected one', () => {
        const html = renderToStaticMarkup(<ActivityViewSwitch value="development" onChange={() => { }}/>);
        expect(html).toContain('Problem Solving');
        expect(html).toMatch(/aria-pressed="true"[^>]*>Development</);
    });
});
