import {
  computeClubScores,
  type ContestRecord,
  type DailySnapshot,
  type MemberCpProfile,
} from '@acm-codehub/shared';
import type { DataRepository } from './DataRepository.js';
import type { LeaderboardService } from './LeaderboardService.js';
import { PotdAutoDetectService } from './PotdAutoDetectService.js';
import type { AuditService } from './AuditService.js';
import { LeetCodeClient } from '../integrations/LeetCodeClient.js';
import { CodeforcesClient } from '../integrations/CodeforcesClient.js';
import { CodeChefClient } from '../integrations/CodeChefClient.js';

export interface SyncMemberResult {
  memberId: string;
  success: boolean;
  errors: string[];
  profile: MemberCpProfile;
  autoDetectedPotds: string[];
}

export class SyncService {
  private readonly leetcode = new LeetCodeClient();
  private readonly codeforces = new CodeforcesClient();
  private readonly codechef = new CodeChefClient();
  private readonly autoDetect: PotdAutoDetectService;

  constructor(
    private readonly repo: DataRepository,
    private readonly leaderboardService: LeaderboardService,
    private readonly allowLiveCpFetch: boolean,
    audit?: AuditService
  ) {
    this.autoDetect = new PotdAutoDetectService(repo, audit);
  }

  async syncMember(memberId: string): Promise<SyncMemberResult> {
    const user = await this.repo.getMemberById(memberId);
    if (!user) {
      throw new Error(`Member ${memberId} not found`);
    }

    const settings = await this.repo.getPlatformSettings();
    const existing =
      (await this.repo.getCpProfile(memberId)) ?? {
        memberId,
        handles: { ...user.platforms },
        leetcode: null,
        codeforces: null,
        codechef: null,
        updatedAt: new Date().toISOString(),
      };

    const handles = { ...existing.handles, ...user.platforms };
    const errors: string[] = [];
    const contestsToAppend: ContestRecord[] = [];

    let nextLeetCode = existing.leetcode;
    if (handles.leetcode && settings.integrationsEnabled.leetcode) {
      try {
        const res = await this.leetcode.fetchProfile(
          handles.leetcode,
          memberId,
          existing.leetcode,
          this.allowLiveCpFetch
        );
        nextLeetCode = res.stats;
        contestsToAppend.push(...res.contests);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'LeetCode sync failed';
        errors.push(`LeetCode: ${msg}`);
        // Preserve existing valid data; never replace with null
        if (nextLeetCode) {
          nextLeetCode = {
            ...nextLeetCode,
            syncStatus: 'error',
            lastError: msg,
          };
        }
      }
    }

    let nextCodeforces = existing.codeforces;
    if (handles.codeforces && settings.integrationsEnabled.codeforces) {
      try {
        const res = await this.codeforces.fetchProfile(
          handles.codeforces,
          memberId,
          existing.codeforces,
          this.allowLiveCpFetch
        );
        nextCodeforces = res.stats;
        contestsToAppend.push(...res.contests);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Codeforces sync failed';
        errors.push(`Codeforces: ${msg}`);
        if (nextCodeforces) {
          nextCodeforces = {
            ...nextCodeforces,
            syncStatus: 'error',
            lastError: msg,
          };
        }
      }
    }

    let nextCodeChef = existing.codechef;
    if (handles.codechef && settings.integrationsEnabled.codechef) {
      try {
        const res = await this.codechef.fetchProfile(
          handles.codechef,
          memberId,
          existing.codechef,
          this.allowLiveCpFetch
        );
        nextCodeChef = res.stats;
        contestsToAppend.push(...res.contests);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'CodeChef sync failed';
        errors.push(`CodeChef: ${msg}`);
        if (nextCodeChef) {
          nextCodeChef = {
            ...nextCodeChef,
            syncStatus: 'error',
            lastError: msg,
          };
        }
      }
    }

    const updatedProfile: MemberCpProfile = {
      memberId,
      handles,
      leetcode: nextLeetCode,
      codeforces: nextCodeforces,
      codechef: nextCodeChef,
      updatedAt: new Date().toISOString(),
    };

    await this.repo.saveCpProfile(updatedProfile);
    if (contestsToAppend.length > 0) {
      await this.repo.appendContests(contestsToAppend);
    }

    if (errors.length > 0) {
      await this.repo.createNotification({
        recipientId: memberId,
        type: 'sync_failed',
        title: 'Profile Sync Warning',
        message: `Some platforms failed to refresh: ${errors.join('; ')}. Previous valid stats were preserved.`,
        link: '/profiles',
      });
    }

    const detection = await this.autoDetect.detectForMember(
      memberId,
      updatedProfile
    );

    await this.evaluateAchievementsForMember(memberId, updatedProfile);

    return {
      memberId,
      success: errors.length === 0,
      errors,
      profile: updatedProfile,
      autoDetectedPotds: detection.detected.map((d) => d.potdId),
    };
  }

  async syncAllMembers(): Promise<{
    syncedCount: number;
    failedCount: number;
    results: SyncMemberResult[];
  }> {
    const members = (await this.repo.getMembers()).filter(
      (m) => m.status === 'active'
    );
    const results: SyncMemberResult[] = [];
    for (const m of members) {
      results.push(await this.syncMember(m.id));
    }

    const today = new Date().toISOString().slice(0, 10);
    const [potdHistory, settings] = await Promise.all([
      this.repo.getPotdHistory(),
      this.repo.getPlatformSettings(),
    ]);
    const publishedCount = potdHistory.filter(
      (p) => p.status === 'published'
    ).length;

    const scoreInputs = await Promise.all(
      members.map(async (user) => ({
        user,
        profile: await this.repo.getCpProfile(user.id),
        submissions: await this.repo.getMemberSubmissions(user.id),
        snapshots: await this.repo.getMemberSnapshots(user.id),
        totalPublishedPotds: publishedCount,
      }))
    );

    const scores = computeClubScores(scoreInputs, settings.scoringWeights);

    const snapshots: DailySnapshot[] = await Promise.all(
      members.map(async (user) => {
        const profile = await this.repo.getCpProfile(user.id);
        const submissions = await this.repo.getMemberSubmissions(user.id);
        const s = scores.get(user.id);
        return {
          date: today,
          memberId: user.id,
          totalSolvedAllPlatforms: s?.totalSolved ?? 0,
          leetcodeRating: profile?.leetcode?.contestRating ?? null,
          codeforcesRating: profile?.codeforces?.rating ?? null,
          codechefRating: profile?.codechef?.rating ?? null,
          acmPotdsVerified: submissions.filter((sub) => sub.status === 'Verified')
            .length,
          acmScore: s?.acmScore ?? 0,
        };
      })
    );

    await this.repo.appendDailySnapshots(today, snapshots);
    const overall = await this.leaderboardService.getLeaderboard('acm-overall');
    await this.repo.saveLeaderboardsSnapshot(overall);

    return {
      syncedCount: results.filter((r) => r.success).length,
      failedCount: results.filter((r) => !r.success).length,
      results,
    };
  }

  async evaluateAchievementsForMember(
    memberId: string,
    profile: MemberCpProfile | null
  ): Promise<void> {
    const [defs, submissions] = await Promise.all([
      this.repo.getAchievementDefinitions(),
      this.repo.getMemberSubmissions(memberId),
    ]);

    const verifiedPotds = submissions.filter((s) => s.status === 'Verified').length;
    const totalSolved =
      (profile?.leetcode?.totalSolved ?? 0) +
      (profile?.codeforces?.solvedCount ?? 0) +
      (profile?.codechef?.solvedCount ?? 0);
    const streak = profile?.leetcode?.currentStreak ?? 0;
    const bestRating = Math.max(
      profile?.leetcode?.contestRating ?? 0,
      profile?.codeforces?.rating ?? 0,
      profile?.codechef?.rating ?? 0
    );

    for (const def of defs) {
      let currentVal = 0;
      if (def.metric === 'potd_verified') currentVal = verifiedPotds;
      else if (def.metric === 'total_solved') currentVal = totalSolved;
      else if (def.metric === 'streak_days') currentVal = streak;
      else if (def.metric === 'best_rating') currentVal = bestRating;

      if (currentVal >= def.threshold) {
        const unlocked = await this.repo.unlockAchievement(memberId, def.id);
        if (unlocked) {
          await this.repo.createNotification({
            recipientId: memberId,
            type: 'achievement',
            title: `Achievement Unlocked: ${def.title}`,
            message: def.description,
            link: '/achievements',
          });
        }
      }
    }
  }
}
