import { describe, expect, it } from 'vitest';
import type { MemberCpProfile, PotdRecord } from '@acm-codehub/shared';
import { findMatchingSubmissionForPotd } from './PotdAutoDetectService.js';

const baseProfile = (): MemberCpProfile => ({
  memberId: 'member-007',
  handles: { leetcode: 'Code_Crafter_01', codeforces: 'Aryan_Parde_' },
  leetcode: {
    username: 'Code_Crafter_01',
    globalRanking: 1000,
    reputation: 0,
    totalSolved: 466,
    easySolved: 183,
    mediumSolved: 257,
    hardSolved: 26,
    contestRating: 1761,
    contestGlobalRanking: 90000,
    contestsAttended: 20,
    currentStreak: 90,
    activeDays: 266,
    languages: {},
    topics: {},
    submissionCalendar: {},
    recentSubmissions: [
      {
        title: 'Course Schedule II',
        titleSlug: 'course-schedule-ii',
        timestamp: String(
          Math.floor(Date.parse('2026-12-05T15:00:00+05:30') / 1000)
        ),
        lang: 'cpp',
      },
      {
        title: 'Two Sum',
        titleSlug: 'two-sum',
        timestamp: String(
          Math.floor(Date.parse('2026-10-01T10:00:00+05:30') / 1000)
        ),
        lang: 'cpp',
      },
    ],
    lastSyncedAt: '2026-12-05T10:00:00Z',
    syncStatus: 'ok',
  },
  codeforces: {
    handle: 'Aryan_Parde_',
    rating: 1248,
    maxRating: 1248,
    rank: 'pupil',
    maxRank: 'pupil',
    totalSubmissions: 347,
    acceptedSubmissions: 215,
    solvedCount: 213,
    topics: {},
    ratingDistribution: {},
    recentAccepted: [
      {
        id: 294811223,
        contestId: 1899,
        index: 'C',
        title: 'Yarik and Array',
        timestamp: Math.floor(Date.parse('2026-12-05T16:10:00+05:30') / 1000),
        lang: 'GNU C++20',
        url: 'https://codeforces.com/contest/1899/submission/294811223',
      },
    ],
    lastSyncedAt: '2026-12-05T10:00:00Z',
    syncStatus: 'ok',
  },
  codechef: null,
  updatedAt: '2026-12-05T10:00:00Z',
});

describe('PotdAutoDetectService matching', () => {
  it('matches LeetCode POTD by slug within the POTD date window', () => {
    const potd: PotdRecord = {
      id: 'POTD-2026-003',
      date: '2026-12-05',
      title: 'Course Schedule II',
      platform: 'LeetCode',
      difficulty: 'Medium',
      topics: ['Graphs'],
      url: 'https://leetcode.com/problems/course-schedule-ii/',
      deadline: '2026-12-05T23:59:00',
      createdBy: 'core-001',
      createdAt: '2026-12-05T00:01:00Z',
      status: 'published',
    };

    const match = findMatchingSubmissionForPotd(potd, baseProfile());
    expect(match).not.toBeNull();
    expect(match!.platform).toBe('LeetCode');
    expect(match!.isLate).toBe(false);
    expect(match!.proofUrl).toBe(
      'https://leetcode.com/problems/course-schedule-ii/'
    );
  });

  it('ignores old submissions from months before the POTD date', () => {
    const potd: PotdRecord = {
      id: 'POTD-2026-004',
      date: '2026-12-05',
      title: 'Two Sum',
      platform: 'LeetCode',
      difficulty: 'Easy',
      topics: ['Arrays'],
      url: 'https://leetcode.com/problems/two-sum/',
      deadline: '2026-12-05T23:59:00',
      createdBy: 'core-001',
      createdAt: '2026-12-05T00:01:00Z',
      status: 'published',
    };

    const match = findMatchingSubmissionForPotd(potd, baseProfile());
    expect(match).toBeNull();
  });

  it('matches Codeforces POTD by contestId and problem index with direct submission URL', () => {
    const potd: PotdRecord = {
      id: 'POTD-2026-005',
      date: '2026-12-05',
      title: 'Yarik and Array',
      platform: 'Codeforces',
      difficulty: 'Medium',
      topics: ['Greedy'],
      url: 'https://codeforces.com/problemset/problem/1899/C',
      deadline: '2026-12-05T23:59:00',
      createdBy: 'core-001',
      createdAt: '2026-12-05T00:01:00Z',
      status: 'published',
    };

    const match = findMatchingSubmissionForPotd(potd, baseProfile());
    expect(match).not.toBeNull();
    expect(match!.platform).toBe('Codeforces');
    expect(match!.proofUrl).toBe(
      'https://codeforces.com/contest/1899/submission/294811223'
    );
  });

  it('matches CodeChef POTD by problem code from recentAccepted within the day window', () => {
    const profile = baseProfile();
    profile.codechef = {
      username: 'code_crafter29',
      rating: 1585,
      highestRating: 1585,
      stars: '2★',
      globalRank: 17206,
      countryRank: 16164,
      solvedCount: 107,
      recentAccepted: [
        {
          problemCode: 'PHOTOSHT',
          timestamp: Math.floor(
            Date.parse('2026-12-05T18:08:00+05:30') / 1000
          ),
          lang: 'C++',
          url: 'https://www.codechef.com/viewsolution/1405649328',
        },
        {
          problemCode: 'PHOTOSHT',
          timestamp: Math.floor(
            Date.parse('2026-12-02T21:02:00+05:30') / 1000
          ),
          lang: 'C++',
          url: 'https://www.codechef.com/viewsolution/1404298953',
        },
      ],
      lastSyncedAt: '2026-12-05T12:40:00Z',
      syncStatus: 'ok',
    };

    const potd: PotdRecord = {
      id: 'POTD-2026-004',
      date: '2026-12-05',
      title: 'photo',
      platform: 'CodeChef',
      difficulty: 'Medium',
      topics: ['Arrays'],
      url: 'https://www.codechef.com/START267C/problems/PHOTOSHT',
      deadline: '2026-12-05T23:59:00',
      createdBy: 'core-001',
      createdAt: '2026-12-05T12:37:00Z',
      status: 'published',
    };

    const match = findMatchingSubmissionForPotd(potd, profile);
    expect(match).not.toBeNull();
    expect(match!.platform).toBe('CodeChef');
    expect(match!.proofUrl).toBe(
      'https://www.codechef.com/viewsolution/1405649328'
    );
    expect(match!.isLate).toBe(false);
  });
});
