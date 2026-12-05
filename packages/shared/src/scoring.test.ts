import { describe, expect, it } from 'vitest';
import { computeClubScores } from './scoring.js';
import type { UserProfile } from './types/index.js';

const baseUser = (id: string): UserProfile => ({
  id,
  name: `User ${id}`,
  email: `${id}@college.edu`,
  role: 'member',
  branch: 'CSE',
  academicYear: '2026',
  joinedAt: '2026-08-01',
  platforms: { leetcode: id },
  status: 'active',
  emailVerified: true,
});

describe('computeClubScores', () => {
  it('computes 0-100 normalized components and weighted ACM score', () => {
    const scores = computeClubScores(
      [
        {
          user: baseUser('m1'),
          profile: {
            memberId: 'm1',
            handles: { leetcode: 'm1' },
            leetcode: {
              username: 'm1',
              globalRanking: 50000,
              reputation: 10,
              totalSolved: 300,
              easySolved: 100,
              mediumSolved: 150,
              hardSolved: 50,
              contestRating: 1850,
              contestGlobalRanking: 20000,
              contestsAttended: 15,
              currentStreak: 20,
              activeDays: 90,
              languages: { 'C++': 300 },
              topics: { Arrays: 80, DP: 40 },
              submissionCalendar: {},
              recentSubmissions: [],
              lastSyncedAt: '2026-12-05T00:00:00Z',
              syncStatus: 'ok',
            },
            codeforces: null,
            codechef: null,
            updatedAt: '2026-12-05T00:00:00Z',
          },
          submissions: [
            {
              id: 's1',
              potdId: 'POTD-1',
              date: '2026-12-04',
              memberId: 'm1',
              potdTitle: 'Two Sum',
              status: 'Verified',
              submittedAt: '2026-12-04T12:00:00Z',
              isLate: false,
            },
          ],
          snapshots: [],
          totalPublishedPotds: 1,
        },
        {
          user: baseUser('m2'),
          profile: null,
          submissions: [],
          snapshots: [],
          totalPublishedPotds: 1,
        },
      ],
      {
        problemSolving: 0.35,
        contest: 0.25,
        consistency: 0.25,
        potdParticipation: 0.15,
      }
    );

    const m1 = scores.get('m1')!;
    const m2 = scores.get('m2')!;

    expect(m1.P).toBeGreaterThan(m2.P);
    expect(m1.A).toBe(100);
    expect(m1.acmScore).toBeGreaterThan(70);
    expect(m1.acmScore).toBeLessThanOrEqual(100);
    expect(m2.acmScore).toBe(0);
  });
});
