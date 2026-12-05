import type {
  DailySnapshot,
  MemberCpProfile,
  PotdSubmission,
  ScoringWeights,
  UserProfile,
} from './types/index.js';
import { DEFAULT_SCORING_WEIGHTS } from './constants/index.js';

export interface MemberScoreInput {
  user: UserProfile;
  profile: MemberCpProfile | null;
  submissions: PotdSubmission[];
  snapshots: DailySnapshot[];
  totalPublishedPotds: number;
}

export interface ComputedMemberScore {
  memberId: string;
  P: number;
  C: number;
  D: number;
  A: number;
  acmScore: number;
  totalSolved: number;
  weightedSolved: number;
  bestRating: number;
  contestsAttended: number;
  potdsVerified: number;
  currentStreak: number;
  activeDays: number;
  improvementDelta: number;
}

function clamp100(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 100) / 100));
}

function normalizeWeights(weights: ScoringWeights): ScoringWeights {
  const sum =
    weights.problemSolving +
    weights.contest +
    weights.consistency +
    weights.potdParticipation;
  if (sum <= 0) {
    return DEFAULT_SCORING_WEIGHTS;
  }
  return {
    problemSolving: weights.problemSolving / sum,
    contest: weights.contest / sum,
    consistency: weights.consistency / sum,
    potdParticipation: weights.potdParticipation / sum,
  };
}

/**
 * Computes normalized 0-100 P, C, D, A components and overall ACM score:
 *   S = w_P * P + w_C * C + w_D * D + w_A * A
 * Uses club-wide relative normalization + soft caps so older members with huge raw
 * solved counts don't dominate unfairly over recent consistency and POTD participation.
 */
export function computeClubScores(
  inputs: MemberScoreInput[],
  rawWeights: ScoringWeights = DEFAULT_SCORING_WEIGHTS
): Map<string, ComputedMemberScore> {
  const weights = normalizeWeights(rawWeights);

  const rawMetrics = inputs.map((item) => {
    const lc = item.profile?.leetcode;
    const cf = item.profile?.codeforces;
    const cc = item.profile?.codechef;

    const lcSolved = lc?.totalSolved ?? 0;
    const cfSolved = cf?.solvedCount ?? 0;
    const ccSolved = cc?.solvedCount ?? 0;
    const totalSolved = lcSolved + cfSolved + ccSolved;

    // Weight difficulty & recent snapshot growth instead of pure raw volume
    const difficultyWeighted =
      (lc ? lc.easySolved * 1 + lc.mediumSolved * 2 + lc.hardSolved * 3.5 : 0) +
      cfSolved * 1.8 +
      ccSolved * 1.4;

    const snapshots = [...item.snapshots].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    const earliest = snapshots[0];
    const latest = snapshots[snapshots.length - 1];
    const recentGrowth =
      earliest && latest
        ? Math.max(0, latest.totalSolvedAllPlatforms - earliest.totalSolvedAllPlatforms)
        : 0;

    // Combine log-scaled total depth with recent growth so newcomers can compete
    const problemRaw = Math.log1p(difficultyWeighted) * 12 + recentGrowth * 0.9;

    const lcRating = lc?.contestRating ?? 0;
    const cfRating = cf?.rating ?? 0;
    const ccRating = cc?.rating ?? 0;
    const bestRating = Math.max(lcRating, cfRating, ccRating);
    const contestsAttended = lc?.contestsAttended ?? 0;

    // Normalize platform ratings roughly onto a 0-100 baseline
    const normalizedLcRating = lcRating > 0 ? ((lcRating - 1200) / 1000) * 100 : 0;
    const normalizedCfRating = cfRating > 0 ? ((cfRating - 800) / 1200) * 100 : 0;
    const normalizedCcRating = ccRating > 0 ? ((ccRating - 1200) / 1000) * 100 : 0;
    const peakRatingNorm = Math.max(
      0,
      normalizedLcRating,
      normalizedCfRating,
      normalizedCcRating
    );
    const contestRaw = peakRatingNorm * 0.75 + Math.min(25, contestsAttended * 1.5);

    const activeDays = lc?.activeDays ?? 0;
    const currentStreak = lc?.currentStreak ?? 0;
    const consistencyRaw = Math.min(100, currentStreak * 2.5 + activeDays * 0.45);

    const verifiedSubmissions = item.submissions.filter(
      (s) => s.status === 'Verified'
    );
    const lateSubmissions = item.submissions.filter((s) => s.status === 'Late');
    const potdsVerified = verifiedSubmissions.length;
    const denom = Math.max(1, item.totalPublishedPotds);
    const potdRaw = Math.min(
      100,
      ((potdsVerified + lateSubmissions.length * 0.5) / denom) * 100
    );

    const improvementDelta =
      earliest && latest
        ? Math.round((latest.acmScore - earliest.acmScore) * 10) / 10 + recentGrowth
        : recentGrowth;

    return {
      memberId: item.user.id,
      totalSolved,
      weightedSolved: Math.round(difficultyWeighted),
      bestRating,
      contestsAttended,
      potdsVerified,
      currentStreak,
      activeDays,
      improvementDelta,
      problemRaw,
      contestRaw,
      consistencyRaw,
      potdRaw,
    };
  });

  const maxProblem = Math.max(1, ...rawMetrics.map((m) => m.problemRaw));
  const maxContest = Math.max(1, ...rawMetrics.map((m) => m.contestRaw));

  const results = new Map<string, ComputedMemberScore>();

  for (const m of rawMetrics) {
    const P = clamp100((m.problemRaw / maxProblem) * 100);
    const C = clamp100(
      m.contestRaw > 0 ? (m.contestRaw / Math.max(70, maxContest)) * 100 : 0
    );
    const D = clamp100(m.consistencyRaw);
    const A = clamp100(m.potdRaw);

    const acmScore = clamp100(
      weights.problemSolving * P +
        weights.contest * C +
        weights.consistency * D +
        weights.potdParticipation * A
    );

    results.set(m.memberId, {
      memberId: m.memberId,
      P,
      C,
      D,
      A,
      acmScore,
      totalSolved: m.totalSolved,
      weightedSolved: m.weightedSolved,
      bestRating: m.bestRating,
      contestsAttended: m.contestsAttended,
      potdsVerified: m.potdsVerified,
      currentStreak: m.currentStreak,
      activeDays: m.activeDays,
      improvementDelta: m.improvementDelta,
    });
  }

  return results;
}
