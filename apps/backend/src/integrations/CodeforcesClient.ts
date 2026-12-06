import type { CodeforcesStats, ContestRecord } from '@acm-codehub/shared';

export interface CodeforcesSyncResult {
  stats: CodeforcesStats;
  contests: ContestRecord[];
}

export class CodeforcesClient {
  private readonly baseUrl = 'https://codeforces.com/api';

  async fetchProfile(
    handle: string,
    memberId: string,
    existing: CodeforcesStats | null,
    allowLiveFetch: boolean
  ): Promise<CodeforcesSyncResult> {
    if (!allowLiveFetch) {
      if (existing) {
        return {
          stats: {
            ...existing,
            handle,
            lastSyncedAt: new Date().toISOString(),
            syncStatus: 'ok',
            lastError: undefined,
          },
          contests: [],
        };
      }
      return {
        stats: {
          handle,
          rating: null,
          maxRating: null,
          rank: null,
          maxRank: null,
          totalSubmissions: 0,
          acceptedSubmissions: 0,
          solvedCount: 0,
          topics: {},
          ratingDistribution: {},
          lastSyncedAt: new Date().toISOString(),
          syncStatus: 'ok',
        },
        contests: [],
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const [infoRes, ratingRes, statusRes] = await Promise.all([
        fetch(`${this.baseUrl}/user.info?handles=${encodeURIComponent(handle)}`, {
          signal: controller.signal,
        }),
        fetch(`${this.baseUrl}/user.rating?handle=${encodeURIComponent(handle)}`, {
          signal: controller.signal,
        }),
        fetch(
          `${this.baseUrl}/user.status?handle=${encodeURIComponent(handle)}&from=1&count=1000`,
          { signal: controller.signal }
        ),
      ]);

      if (!infoRes.ok) {
        throw new Error(`Codeforces user.info HTTP ${infoRes.status}`);
      }

      const infoJson = (await infoRes.json()) as {
        status: string;
        result?: Array<{
          handle: string;
          rating?: number;
          maxRating?: number;
          rank?: string;
          maxRank?: string;
        }>;
      };
      const user = infoJson.result?.[0];
      if (!user) {
        throw new Error(`Codeforces handle "${handle}" not found`);
      }

      const statusJson = statusRes.ok
        ? ((await statusRes.json()) as {
            result?: Array<{
              id: number;
              contestId?: number;
              creationTimeSeconds: number;
              programmingLanguage?: string;
              verdict?: string;
              problem: {
                contestId?: number;
                index: string;
                name?: string;
                rating?: number;
                tags?: string[];
              };
            }>;
          })
        : { result: [] };

      const submissions = statusJson.result ?? [];
      const solvedKeys = new Set<string>();
      const topics: Record<string, number> = {};
      const ratingDistribution: Record<string, number> = {};
      const freshCalendar: Record<string, number> = {};
      let earliestFetchedDate: string | null = null;
      const recentAccepted: NonNullable<CodeforcesStats['recentAccepted']> = [];
      let acceptedSubmissions = 0;

      for (const sub of submissions) {
        if (sub.creationTimeSeconds) {
          const isoDate = new Date(sub.creationTimeSeconds * 1000)
            .toISOString()
            .slice(0, 10);
          freshCalendar[isoDate] = (freshCalendar[isoDate] ?? 0) + 1;
          if (!earliestFetchedDate || isoDate < earliestFetchedDate) {
            earliestFetchedDate = isoDate;
          }
        }
        if (sub.verdict === 'OK') {
          acceptedSubmissions++;
          const cId = sub.contestId ?? sub.problem.contestId;
          if (recentAccepted.length < 30) {
            recentAccepted.push({
              id: sub.id,
              contestId: cId,
              index: sub.problem.index,
              title: sub.problem.name ?? `${cId ?? ''}${sub.problem.index}`,
              timestamp: sub.creationTimeSeconds,
              lang: sub.programmingLanguage ?? 'Unknown',
              url: cId
                ? `https://codeforces.com/contest/${cId}/submission/${sub.id}`
                : undefined,
            });
          }
          const key = `${sub.problem.contestId ?? 'x'}-${sub.problem.index}`;
          if (!solvedKeys.has(key)) {
            solvedKeys.add(key);
            for (const tag of sub.problem.tags ?? []) {
              topics[tag] = (topics[tag] ?? 0) + 1;
            }
            if (sub.problem.rating) {
              const bucket = String(sub.problem.rating);
              ratingDistribution[bucket] = (ratingDistribution[bucket] ?? 0) + 1;
            }
          }
        }
      }

      const ratingJson = ratingRes.ok
        ? ((await ratingRes.json()) as {
            result?: Array<{
              contestId: number;
              contestName: string;
              rank: number;
              oldRating: number;
              newRating: number;
              ratingUpdateTimeSeconds: number;
            }>;
          })
        : { result: [] };

      const contests: ContestRecord[] = (ratingJson.result ?? []).map((c) => ({
        id: `cf-${memberId}-${c.contestId}`,
        memberId,
        platform: 'Codeforces',
        contestId: String(c.contestId),
        contestName: c.contestName,
        date: new Date(c.ratingUpdateTimeSeconds * 1000)
          .toISOString()
          .slice(0, 10),
        rank: c.rank,
        ratingBefore: c.oldRating,
        ratingAfter: c.newRating,
        ratingDelta: c.newRating - c.oldRating,
        problemsSolved: 0,
      }));

      const submissionCalendar: Record<string, number> = {};
      if (existing?.submissionCalendar) {
        for (const [d, count] of Object.entries(existing.submissionCalendar)) {
          if (!earliestFetchedDate || d < earliestFetchedDate) {
            submissionCalendar[d] = count;
          }
        }
      }
      for (const [d, count] of Object.entries(freshCalendar)) {
        submissionCalendar[d] = count;
      }

      return {
        stats: {
          handle: user.handle,
          rating: user.rating ?? existing?.rating ?? null,
          maxRating: user.maxRating ?? existing?.maxRating ?? null,
          rank: user.rank ?? existing?.rank ?? null,
          maxRank: user.maxRank ?? existing?.maxRank ?? null,
          totalSubmissions: submissions.length,
          acceptedSubmissions,
          solvedCount: solvedKeys.size,
          topics,
          ratingDistribution,
          submissionCalendar,
          recentAccepted,
          lastSyncedAt: new Date().toISOString(),
          syncStatus: 'ok',
        },
        contests,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
