import { Router } from 'express';
import { requireRoles, type AuthenticatedRequest } from '../middleware/auth.js';
import type { DataRepository } from '../services/DataRepository.js';
import type { LeaderboardService } from '../services/LeaderboardService.js';
import { ContestCalendarService } from '../services/ContestCalendarService.js';

export function createAnalyticsRouter(
  repo: DataRepository,
  leaderboardService: LeaderboardService,
  allowLiveCpFetch = false
) {
  const router = Router();
  const contestCalendar = new ContestCalendarService(repo, allowLiveCpFetch);

  router.get('/member/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const memberId = String(req.params.id);
      const member = await repo.getMemberById(memberId);
      if (!member) {
        res.status(404).json({ error: 'Member not found' });
        return;
      }
      if (
        req.auth!.role === 'member' &&
        req.auth!.userId !== memberId
      ) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (
        req.auth!.role === 'mentor' &&
        req.auth!.userId !== memberId &&
        member.mentorId !== req.auth!.userId
      ) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const [
        cpProfile,
        snapshots,
        submissions,
        potdHistory,
        contests,
        feedback,
        achievements,
        allAchievements,
      ] = await Promise.all([
        repo.getCpProfile(memberId),
        repo.getMemberSnapshots(memberId),
        repo.getMemberSubmissions(memberId),
        repo.getPotdHistory(),
        repo.getContests(memberId),
        repo.getMemberFeedback(memberId),
        repo.getUserAchievements(memberId),
        repo.getAchievementDefinitions(),
      ]);

      const publishedPotds = potdHistory.filter((p) => p.status === 'published');
      const verifiedCount = submissions.filter(
        (s) => s.status === 'Verified'
      ).length;

      res.json({
        member,
        cpProfile,
        snapshots,
        contests,
        feedback,
        achievements: achievements.map((ua) => ({
          ...ua,
          definition: allAchievements.find((d) => d.id === ua.achievementId),
        })),
        acmStats: {
          totalPotdsPublished: publishedPotds.length,
          potdsCompleted: submissions.filter((s) => s.status !== 'Rejected').length,
          potdsVerified: verifiedCount,
          completionPercentage:
            publishedPotds.length > 0
              ? Math.round((verifiedCount / publishedPotds.length) * 100)
              : 0,
          currentStreak: cpProfile?.leetcode?.currentStreak ?? 0,
        },
        submissions,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/mentor/:id',
    requireRoles('core', 'mentor'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const mentorId = String(req.params.id);
        if (req.auth!.role === 'mentor' && req.auth!.userId !== mentorId) {
          res.status(403).json({ error: 'Mentors can only view their own group' });
          return;
        }

        const [members, potdHistory, leaderboard] = await Promise.all([
          repo.getMembers(),
          repo.getPotdHistory(),
          leaderboardService.getLeaderboard('acm-overall', mentorId),
        ]);

        const groupMembers = members.filter(
          (m) => m.mentorId === mentorId && m.status === 'active'
        );

        const topicTotals: Record<string, number> = {};
        let totalGroupSolved = 0;
        let totalVerifiedPotds = 0;
        let inactiveCount = 0;

        const memberSummaries = await Promise.all(
          groupMembers.map(async (m) => {
            const [cp, subs] = await Promise.all([
              repo.getCpProfile(m.id),
              repo.getMemberSubmissions(m.id),
            ]);

            const solved =
              (cp?.leetcode?.totalSolved ?? 0) +
              (cp?.codeforces?.solvedCount ?? 0) +
              (cp?.codechef?.solvedCount ?? 0);
            totalGroupSolved += solved;

            const verified = subs.filter((s) => s.status === 'Verified').length;
            totalVerifiedPotds += verified;

            const streak = cp?.leetcode?.currentStreak ?? 0;
            if (streak === 0 && subs.length === 0) {
              inactiveCount++;
            }

            for (const [topic, count] of Object.entries(
              cp?.leetcode?.topics ?? {}
            )) {
              topicTotals[topic] = (topicTotals[topic] ?? 0) + count;
            }
            for (const [topic, count] of Object.entries(
              cp?.codeforces?.topics ?? {}
            )) {
              topicTotals[topic] = (topicTotals[topic] ?? 0) + count;
            }

            return {
              memberId: m.id,
              name: m.name,
              branch: m.branch,
              academicYear: m.academicYear,
              totalSolved: solved,
              leetcodeRating: cp?.leetcode?.contestRating ?? null,
              codeforcesRating: cp?.codeforces?.rating ?? null,
              codechefRating: cp?.codechef?.rating ?? null,
              potdsVerified: verified,
              currentStreak: streak,
              pendingSubmissions: subs.filter(
                (s) => s.status === 'Submitted' || s.status === 'Late'
              ).length,
            };
          })
        );

        const topicBreakdown = Object.entries(topicTotals)
          .map(([topic, count]) => ({ topic, count }))
          .sort((a, b) => b.count - a.count);

        const weakTopics = [...topicBreakdown]
          .sort((a, b) => a.count - b.count)
          .slice(0, 4);

        const publishedCount = Math.max(
          1,
          potdHistory.filter((p) => p.status === 'published').length
        );
        const potdCompletionPercentage =
          groupMembers.length > 0
            ? Math.round(
                (totalVerifiedPotds / (groupMembers.length * publishedCount)) * 100
              )
            : 0;

        res.json({
          mentorId,
          overview: {
            assignedCount: groupMembers.length,
            activeMembers: groupMembers.length - inactiveCount,
            inactiveMembers: inactiveCount,
            potdCompletionPercentage,
            totalGroupSolved,
          },
          topicBreakdown,
          weakTopics,
          memberSummaries,
          leaderboard: leaderboard.entries,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/mentor/:id/report',
    requireRoles('core', 'mentor'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const mentorId = String(req.params.id);
        if (req.auth!.role === 'mentor' && req.auth!.userId !== mentorId) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const members = (await repo.getMembers()).filter(
          (m) => m.mentorId === mentorId
        );
        const rows = await Promise.all(
          members.map(async (m) => {
            const [cp, subs] = await Promise.all([
              repo.getCpProfile(m.id),
              repo.getMemberSubmissions(m.id),
            ]);
            return {
              memberId: m.id,
              name: m.name,
              email: m.email,
              leetcodeSolved: cp?.leetcode?.totalSolved ?? 0,
              leetcodeRating: cp?.leetcode?.contestRating ?? '',
              codeforcesRating: cp?.codeforces?.rating ?? '',
              codechefRating: cp?.codechef?.rating ?? '',
              potdsVerified: subs.filter((s) => s.status === 'Verified').length,
            };
          })
        );

        if (req.query.format === 'csv') {
          const header =
            'memberId,name,email,leetcodeSolved,leetcodeRating,codeforcesRating,codechefRating,potdsVerified';
          const lines = rows.map(
            (r) =>
              `${r.memberId},"${r.name}",${r.email},${r.leetcodeSolved},${r.leetcodeRating},${r.codeforcesRating},${r.codechefRating},${r.potdsVerified}`
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="mentor-${mentorId}-report.csv"`
          );
          res.send([header, ...lines].join('\n'));
          return;
        }

        res.json({ mentorId, generatedAt: new Date().toISOString(), rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/club',
    requireRoles('core'),
    async (_req, res, next) => {
      try {
        const [members, mentors, potds, allSubs, leaderboard] =
          await Promise.all([
            repo.getMembers(),
            repo.getMentors(),
            repo.getPotdHistory(),
            repo.getAllSubmissions(),
            leaderboardService.getLeaderboard('acm-overall'),
          ]);

        const activeMembers = members.filter((m) => m.status === 'active');
        const connectedAccounts = activeMembers.filter(
          (m) =>
            m.platforms.leetcode ||
            m.platforms.codeforces ||
            m.platforms.codechef
        ).length;

        const mentorAnalytics = mentors.map((mentor) => {
          const groupEntries = leaderboard.entries.filter(
            (e) => e.mentorId === mentor.id
          );
          const count = groupEntries.length;
          const avgSolved =
            count > 0
              ? Math.round(
                  groupEntries.reduce(
                    (acc, e) =>
                      acc +
                      e.leetcodeSolved +
                      e.codeforcesSolved +
                      e.codechefSolved,
                    0
                  ) / count
                )
              : 0;
          const avgScore =
            count > 0
              ? Math.round(
                  (groupEntries.reduce((acc, e) => acc + e.acmScore, 0) /
                    count) *
                    10
                ) / 10
              : 0;
          const totalVerified = groupEntries.reduce(
            (acc, e) => acc + e.potdsVerified,
            0
          );

          return {
            mentorId: mentor.id,
            mentorName: mentor.name,
            memberCount: count,
            avgProblemsSolved: avgSolved,
            avgAcmScore: avgScore,
            potdsVerified: totalVerified,
          };
        });

        res.json({
          overview: {
            totalMembers: members.length,
            activeMembers: activeMembers.length,
            totalMentors: mentors.length,
            totalPotdsPublished: potds.filter((p) => p.status === 'published').length,
            verifiedCompletions: allSubs.filter((s) => s.status === 'Verified')
              .length,
            connectedAccounts,
            averageAcmScore:
              leaderboard.entries.length > 0
                ? Math.round(
                    (leaderboard.entries.reduce(
                      (acc, e) => acc + e.acmScore,
                      0
                    ) /
                      leaderboard.entries.length) *
                      10
                  ) / 10
                : 0,
          },
          mentorAnalytics,
          topMembers: leaderboard.entries.slice(0, 10),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/contests/daily',
    requireRoles('core'),
    async (req, res, next) => {
      try {
        const targetDate = req.query.date
          ? String(req.query.date)
          : new Date().toISOString().slice(0, 10);
        const platformFilter = req.query.platform
          ? String(req.query.platform)
          : undefined;

        const [members, mentors, allContests] = await Promise.all([
          repo.getMembers(),
          repo.getMentors(),
          repo.getContests(),
        ]);

        const activeMembers = members.filter((m) => m.status === 'active');
        const mentorMap = new Map(mentors.map((m) => [m.id, m.name]));

        const dayContests = allContests.filter(
          (c) =>
            c.date === targetDate &&
            (!platformFilter || c.platform === platformFilter)
        );

        const contestsByMember = new Map<string, typeof dayContests>();
        const contestGroups = new Map<
          string,
          {
            platform: string;
            contestId: string;
            contestName: string;
            memberIds: Set<string>;
          }
        >();

        for (const c of dayContests) {
          const list = contestsByMember.get(c.memberId) ?? [];
          list.push(c);
          contestsByMember.set(c.memberId, list);

          const cKey = `${c.platform}:${c.contestId}`;
          const existing = contestGroups.get(cKey) ?? {
            platform: c.platform,
            contestId: c.contestId,
            contestName: c.contestName,
            memberIds: new Set<string>(),
          };
          existing.memberIds.add(c.memberId);
          contestGroups.set(cKey, existing);
        }

        const participants = activeMembers
          .filter((m) => contestsByMember.has(m.id))
          .map((m) => ({
            memberId: m.id,
            name: m.name,
            branch: m.branch,
            academicYear: m.academicYear,
            mentorName: m.mentorId ? (mentorMap.get(m.mentorId) ?? null) : null,
            contests: contestsByMember.get(m.id) ?? [],
          }));

        const nonParticipants = activeMembers
          .filter((m) => !contestsByMember.has(m.id))
          .map((m) => ({
            memberId: m.id,
            name: m.name,
            branch: m.branch,
            academicYear: m.academicYear,
            mentorName: m.mentorId ? (mentorMap.get(m.mentorId) ?? null) : null,
            platforms: m.platforms,
          }));

        // Build recent contest dates summary across club
        const dateBuckets = new Map<
          string,
          { members: Set<string>; contests: Set<string> }
        >();
        for (const c of allContests) {
          if (platformFilter && c.platform !== platformFilter) continue;
          const b = dateBuckets.get(c.date) ?? {
            members: new Set<string>(),
            contests: new Set<string>(),
          };
          b.members.add(c.memberId);
          b.contests.add(`${c.platform}: ${c.contestName}`);
          dateBuckets.set(c.date, b);
        }

        const recentContestDates = [...dateBuckets.entries()]
          .sort((a, b) => b[0].localeCompare(a[0]))
          .slice(0, 12)
          .map(([date, info]) => ({
            date,
            participantCount: info.members.size,
            contests: [...info.contests],
          }));

        if (req.query.format === 'csv') {
          const header =
            'date,memberId,name,branch,mentorName,participated,platform,contestName,rank,ratingAfter,ratingDelta,problemsSolved';
          const pLines = participants.flatMap((p) =>
            p.contests.map(
              (c) =>
                `${targetDate},${p.memberId},"${p.name}",${p.branch},"${p.mentorName ?? ''}",YES,${c.platform},"${c.contestName}",${c.rank ?? ''},${c.ratingAfter ?? ''},${c.ratingDelta ?? ''},${c.problemsSolved}`
            )
          );
          const npLines = nonParticipants.map(
            (m) =>
              `${targetDate},${m.memberId},"${m.name}",${m.branch},"${m.mentorName ?? ''}",NO,,,,,`
          );
          res.setHeader('Content-Type', 'text/csv');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="contest-attendance-${targetDate}.csv"`
          );
          res.send([header, ...pLines, ...npLines].join('\n'));
          return;
        }

        const participationPercentage =
          activeMembers.length > 0
            ? Math.round((participants.length / activeMembers.length) * 100)
            : 0;

        res.json({
          date: targetDate,
          totalActiveMembers: activeMembers.length,
          participatedCount: participants.length,
          absentCount: nonParticipants.length,
          participationPercentage,
          contestsOnDate: [...contestGroups.values()].map((g) => ({
            platform: g.platform,
            contestId: g.contestId,
            contestName: g.contestName,
            participantCount: g.memberIds.size,
          })),
          participants,
          nonParticipants,
          recentContestDates,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/contests/calendar', async (req, res, next) => {
    try {
      const forceRefresh = req.query.refresh === '1';
      const result = await contestCalendar.getCalendarEvents(forceRefresh);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
