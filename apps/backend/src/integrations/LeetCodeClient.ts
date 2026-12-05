import type { ContestRecord, LeetCodeStats } from '@acm-codehub/shared';

export interface LeetCodeSyncResult {
  stats: LeetCodeStats;
  contests: ContestRecord[];
}

export class LeetCodeClient {
  private readonly endpoint = 'https://leetcode.com/graphql';

  async fetchProfile(
    username: string,
    memberId: string,
    existing: LeetCodeStats | null,
    allowLiveFetch: boolean
  ): Promise<LeetCodeSyncResult> {
    if (!allowLiveFetch) {
      if (existing) {
        return {
          stats: {
            ...existing,
            username,
            lastSyncedAt: new Date().toISOString(),
            syncStatus: 'ok',
            lastError: undefined,
          },
          contests: [],
        };
      }
      return {
        stats: {
          username,
          globalRanking: null,
          reputation: 0,
          totalSolved: 0,
          easySolved: 0,
          mediumSolved: 0,
          hardSolved: 0,
          contestRating: null,
          contestGlobalRanking: null,
          contestsAttended: 0,
          currentStreak: 0,
          activeDays: 0,
          languages: {},
          topics: {},
          submissionCalendar: {},
          recentSubmissions: [],
          lastSyncedAt: new Date().toISOString(),
          syncStatus: 'ok',
        },
        contests: [],
      };
    }

    const query = `
      query getUserProfile($username: String!) {
        matchedUser(username: $username) {
          username
          profile { ranking reputation }
          submitStatsGlobal {
            acSubmissionNum { difficulty count }
          }
          languageProblemCount { languageName problemsSolved }
          tagProblemCounts {
            advanced { tagName problemsSolved }
            intermediate { tagName problemsSolved }
            fundamental { tagName problemsSolved }
          }
          userCalendar {
            streak
            totalActiveDays
            submissionCalendar
          }
        }
        userContestRanking(username: $username) {
          attendedContestsCount
          rating
          globalRanking
        }
        userContestRankingHistory(username: $username) {
          attended
          rating
          ranking
          problemsSolved
          contest { title startTime }
        }
        recentAcSubmissionList(username: $username, limit: 20) {
          title
          titleSlug
          timestamp
          lang
        }
      }
    `;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'acm-codehub-sync/1.0',
        },
        body: JSON.stringify({ query, variables: { username } }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`LeetCode GraphQL HTTP ${res.status}`);
      }

      const payload = (await res.json()) as {
        data?: {
          matchedUser?: {
            username: string;
            profile?: { ranking?: number; reputation?: number };
            submitStatsGlobal?: {
              acSubmissionNum?: Array<{ difficulty: string; count: number }>;
            };
            languageProblemCount?: Array<{
              languageName: string;
              problemsSolved: number;
            }>;
            tagProblemCounts?: {
              advanced?: Array<{ tagName: string; problemsSolved: number }>;
              intermediate?: Array<{ tagName: string; problemsSolved: number }>;
              fundamental?: Array<{ tagName: string; problemsSolved: number }>;
            };
            userCalendar?: {
              streak?: number;
              totalActiveDays?: number;
              submissionCalendar?: string;
            };
          };
          userContestRanking?: {
            attendedContestsCount?: number;
            rating?: number;
            globalRanking?: number;
          };
          userContestRankingHistory?: Array<{
            attended: boolean;
            rating: number;
            ranking: number;
            problemsSolved: number;
            contest: { title: string; startTime: number };
          }>;
          recentAcSubmissionList?: Array<{
            title: string;
            titleSlug: string;
            timestamp: string;
            lang: string;
          }>;
        };
      };

      const user = payload.data?.matchedUser;
      if (!user) {
        throw new Error(`LeetCode user "${username}" not found`);
      }

      const counts = user.submitStatsGlobal?.acSubmissionNum ?? [];
      const getCount = (diff: string) =>
        counts.find((c) => c.difficulty === diff)?.count ?? 0;

      const languages: Record<string, number> = {};
      for (const l of user.languageProblemCount ?? []) {
        languages[l.languageName] = l.problemsSolved;
      }

      const topics: Record<string, number> = {};
      for (const group of [
        user.tagProblemCounts?.fundamental ?? [],
        user.tagProblemCounts?.intermediate ?? [],
        user.tagProblemCounts?.advanced ?? [],
      ]) {
        for (const t of group) {
          topics[t.tagName] = (topics[t.tagName] ?? 0) + t.problemsSolved;
        }
      }

      const submissionCalendar: Record<string, number> = {};
      if (user.userCalendar?.submissionCalendar) {
        const rawCal = JSON.parse(
          user.userCalendar.submissionCalendar
        ) as Record<string, number>;
        for (const [ts, count] of Object.entries(rawCal)) {
          const iso = new Date(Number(ts) * 1000).toISOString().slice(0, 10);
          submissionCalendar[iso] = (submissionCalendar[iso] ?? 0) + count;
        }
      }

      const contestInfo = payload.data?.userContestRanking;
      const stats: LeetCodeStats = {
        username: user.username,
        globalRanking: user.profile?.ranking ?? existing?.globalRanking ?? null,
        reputation: user.profile?.reputation ?? existing?.reputation ?? 0,
        totalSolved: getCount('All'),
        easySolved: getCount('Easy'),
        mediumSolved: getCount('Medium'),
        hardSolved: getCount('Hard'),
        contestRating: contestInfo?.rating
          ? Math.round(contestInfo.rating)
          : (existing?.contestRating ?? null),
        contestGlobalRanking:
          contestInfo?.globalRanking ?? existing?.contestGlobalRanking ?? null,
        contestsAttended:
          contestInfo?.attendedContestsCount ??
          existing?.contestsAttended ??
          0,
        currentStreak:
          user.userCalendar?.streak ?? existing?.currentStreak ?? 0,
        activeDays:
          user.userCalendar?.totalActiveDays ?? existing?.activeDays ?? 0,
        languages,
        topics,
        submissionCalendar,
        recentSubmissions: payload.data?.recentAcSubmissionList ?? [],
        lastSyncedAt: new Date().toISOString(),
        syncStatus: 'ok',
      };

      const history = (payload.data?.userContestRankingHistory ?? []).filter(
        (h) => h.attended
      );
      const contests: ContestRecord[] = history.map((h, idx) => {
        const prevRating = idx > 0 ? Math.round(history[idx - 1].rating) : null;
        const currRating = Math.round(h.rating);
        return {
          id: `lc-${memberId}-${h.contest.startTime}`,
          memberId,
          platform: 'LeetCode',
          contestId: String(h.contest.startTime),
          contestName: h.contest.title,
          date: new Date(h.contest.startTime * 1000).toISOString().slice(0, 10),
          rank: h.ranking,
          ratingBefore: prevRating,
          ratingAfter: currRating,
          ratingDelta: prevRating !== null ? currRating - prevRating : null,
          problemsSolved: h.problemsSolved,
        };
      });

      return { stats, contests };
    } finally {
      clearTimeout(timeout);
    }
  }
}
