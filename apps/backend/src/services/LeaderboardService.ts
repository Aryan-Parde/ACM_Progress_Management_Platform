import {
  computeClubScores,
  type LeaderboardEntry,
  type LeaderboardType,
} from '@acm-codehub/shared';
import type { DataRepository } from './DataRepository.js';

export class LeaderboardService {
  constructor(private readonly repo: DataRepository) {}

  async getLeaderboard(
    type: LeaderboardType = 'acm-overall',
    mentorIdFilter?: string
  ): Promise<{
    type: LeaderboardType;
    generatedAt: string;
    entries: LeaderboardEntry[];
  }> {
    const [members, mentors, potdHistory, settings] = await Promise.all([
      this.repo.getMembers(),
      this.repo.getMentors(),
      this.repo.getPotdHistory(),
      this.repo.getPlatformSettings(),
    ]);

    const activeMembers = members.filter((m) => m.status === 'active');
    const mentorMap = new Map(mentors.map((m) => [m.id, m.name]));
    const publishedPotdsCount = potdHistory.filter(
      (p) => p.status === 'published'
    ).length;

    const scoreInputs = await Promise.all(
      activeMembers.map(async (user) => {
        const [profile, submissions, snapshots] = await Promise.all([
          this.repo.getCpProfile(user.id),
          this.repo.getMemberSubmissions(user.id),
          this.repo.getMemberSnapshots(user.id),
        ]);
        return {
          user,
          profile,
          submissions,
          snapshots,
          totalPublishedPotds: publishedPotdsCount,
        };
      })
    );

    const computed = computeClubScores(scoreInputs, settings.scoringWeights);

    let entries: LeaderboardEntry[] = scoreInputs.map((input) => {
      const s = computed.get(input.user.id)!;
      const lc = input.profile?.leetcode;
      const cf = input.profile?.codeforces;
      const cc = input.profile?.codechef;

      return {
        rank: 0,
        memberId: input.user.id,
        name: input.user.name,
        branch: input.user.branch,
        academicYear: input.user.academicYear,
        mentorId: input.user.mentorId ?? null,
        mentorName: input.user.mentorId
          ? (mentorMap.get(input.user.mentorId) ?? null)
          : null,
        acmScore: s.acmScore,
        components: { P: s.P, C: s.C, D: s.D, A: s.A },
        leetcodeRating: lc?.contestRating ?? null,
        leetcodeSolved: lc?.totalSolved ?? 0,
        codeforcesRating: cf?.rating ?? null,
        codeforcesSolved: cf?.solvedCount ?? 0,
        codechefRating: cc?.rating ?? null,
        codechefSolved: cc?.solvedCount ?? 0,
        potdsVerified: s.potdsVerified,
        currentStreak: s.currentStreak,
        improvementDelta: s.improvementDelta,
      };
    });

    if (mentorIdFilter) {
      entries = entries.filter((e) => e.mentorId === mentorIdFilter);
    }

    entries.sort((a, b) => {
      switch (type) {
        case 'leetcode':
          return (
            (b.leetcodeRating ?? 0) - (a.leetcodeRating ?? 0) ||
            b.leetcodeSolved - a.leetcodeSolved
          );
        case 'codeforces':
          return (
            (b.codeforcesRating ?? 0) - (a.codeforcesRating ?? 0) ||
            b.codeforcesSolved - a.codeforcesSolved
          );
        case 'codechef':
          return (
            (b.codechefRating ?? 0) - (a.codechefRating ?? 0) ||
            b.codechefSolved - a.codechefSolved
          );
        case 'acm-potd':
          return b.potdsVerified - a.potdsVerified || b.acmScore - a.acmScore;
        case 'most-improved':
          return b.improvementDelta - a.improvementDelta || b.acmScore - a.acmScore;
        case 'most-consistent':
          return b.currentStreak - a.currentStreak || b.components.D - a.components.D;
        case 'mentor-group':
        case 'acm-overall':
        default:
          return b.acmScore - a.acmScore;
      }
    });

    entries = entries.map((e, idx) => ({ ...e, rank: idx + 1 }));

    return {
      type,
      generatedAt: new Date().toISOString(),
      entries,
    };
  }
}
