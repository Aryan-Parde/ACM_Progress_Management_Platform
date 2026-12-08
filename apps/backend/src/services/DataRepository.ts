import crypto from 'node:crypto';
import type {
  AchievementDefinition,
  AppNotification,
  AssignmentHistoryEntry,
  AuditLogEntry,
  ContestRecord,
  CoreRecord,
  DailySnapshot,
  MemberCpProfile,
  MentorAssignment,
  MentorFeedback,
  MentorRecord,
  PlatformSettings,
  PotdRecord,
  PotdRotationConfig,
  PotdSubmission,
  ProfileChangeRequest,
  UserAchievement,
  UserProfile,
} from '@acm-codehub/shared';
import { DEFAULT_SCORING_WEIGHTS } from '@acm-codehub/shared';
import type { StorageService } from '../storage/index.js';

export class DataRepository {
  constructor(private readonly storage: StorageService) {}

  async getCoreUsers(): Promise<CoreRecord[]> {
    const res = await this.storage.readJson<CoreRecord[]>('users/core.json');
    return res?.data ?? [];
  }

  async saveCoreUsers(records: CoreRecord[]): Promise<void> {
    await this.storage.updateJson<CoreRecord[]>(
      'users/core.json',
      () => records,
      'chore(users): update core users'
    );
  }

  async getMentors(): Promise<MentorRecord[]> {
    const res = await this.storage.readJson<MentorRecord[]>('users/mentors.json');
    return res?.data ?? [];
  }

  async saveMentors(records: MentorRecord[]): Promise<void> {
    await this.storage.updateJson<MentorRecord[]>(
      'users/mentors.json',
      () => records,
      'chore(users): update mentors'
    );
  }

  async getMembers(): Promise<UserProfile[]> {
    const files = await this.storage.list('users/members');
    const jsonFiles = files.filter((f) => f.endsWith('.json'));
    const results = await Promise.all(
      jsonFiles.map((f) => this.storage.readJson<UserProfile>(f))
    );
    return results
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .map((r) => r.data);
  }

  async getMemberById(id: string): Promise<UserProfile | null> {
    const res = await this.storage.readJson<UserProfile>(`users/members/${id}.json`);
    return res?.data ?? null;
  }

  async saveMember(member: UserProfile): Promise<void> {
    await this.storage.updateJson<UserProfile>(
      `users/members/${member.id}.json`,
      () => member,
      `feat(users): update member ${member.id}`
    );
  }

  async getAllUsers(): Promise<UserProfile[]> {
    const [cores, mentors, members] = await Promise.all([
      this.getCoreUsers(),
      this.getMentors(),
      this.getMembers(),
    ]);

    const coreProfiles: UserProfile[] = cores.map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email,
      role: 'core',
      branch: c.branch,
      academicYear: c.academicYear,
      joinedAt: c.joinedAt,
      platforms: {},
      status: c.status,
      emailVerified: true,
    }));

    const mentorProfiles: UserProfile[] = mentors.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      role: 'mentor',
      branch: m.branch,
      academicYear: m.academicYear,
      joinedAt: m.joinedAt,
      platforms: {},
      status: m.status,
      emailVerified: true,
    }));

    const byId = new Map<string, UserProfile>();
    for (const u of [...coreProfiles, ...mentorProfiles, ...members]) {
      byId.set(u.id, u);
    }
    return [...byId.values()];
  }

  async getUserById(id: string): Promise<UserProfile | null> {
    const member = await this.getMemberById(id);
    if (member) return member;
    const all = await this.getAllUsers();
    return all.find((u) => u.id === id) ?? null;
  }

  async getUserByEmail(email: string): Promise<UserProfile | null> {
    const target = email.trim().toLowerCase();
    const all = await this.getAllUsers();
    return all.find((u) => u.email.toLowerCase() === target) ?? null;
  }

  async getCurrentAssignments(): Promise<MentorAssignment[]> {
    const res = await this.storage.readJson<MentorAssignment[]>('assignments/current.json');
    return res?.data ?? [];
  }

  async getAssignmentHistory(): Promise<AssignmentHistoryEntry[]> {
    const res = await this.storage.readJson<AssignmentHistoryEntry[]>('assignments/history.json');
    return res?.data ?? [];
  }

  async assignMemberToMentor(params: {
    memberId: string;
    newMentorId: string;
    assignedBy: string;
    semester: string;
    academicYear: string;
    reason: string;
  }): Promise<MentorAssignment> {
    let previousMentorId: string | null = null;
    const now = new Date().toISOString();

    const newAssignment: MentorAssignment = {
      memberId: params.memberId,
      mentorId: params.newMentorId,
      assignedAt: now,
      assignedBy: params.assignedBy,
      semester: params.semester,
      academicYear: params.academicYear,
      reason: params.reason,
      active: true,
    };

    await this.storage.updateJson<MentorAssignment[]>(
      'assignments/current.json',
      (curr) => {
        const list = curr ?? [];
        const existing = list.find((a) => a.memberId === params.memberId);
        if (existing) {
          previousMentorId = existing.mentorId;
          return list.map((a) =>
            a.memberId === params.memberId ? newAssignment : a
          );
        }
        return [...list, newAssignment];
      },
      `feat(assignments): assign ${params.memberId} to ${params.newMentorId}`
    );

    const historyEntry: AssignmentHistoryEntry = {
      id: `assign-${crypto.randomUUID().slice(0, 8)}`,
      memberId: params.memberId,
      previousMentorId,
      newMentorId: params.newMentorId,
      changedAt: now,
      changedBy: params.assignedBy,
      semester: params.semester,
      academicYear: params.academicYear,
      reason: params.reason,
    };

    await this.storage.updateJson<AssignmentHistoryEntry[]>(
      'assignments/history.json',
      (curr) => [...(curr ?? []), historyEntry],
      `chore(assignments): log assignment history for ${params.memberId}`
    );

    const member = await this.getMemberById(params.memberId);
    if (member) {
      await this.saveMember({ ...member, mentorId: params.newMentorId });
    }

    return newAssignment;
  }

  async getPotdRotation(): Promise<PotdRotationConfig> {
    const res = await this.storage.readJson<PotdRotationConfig>('potds/rotation.json');
    if (res?.data && res.data.mentorOrder.length > 0) {
      return res.data;
    }
    const mentors = await this.getMentors();
    return {
      anchorDate: '2026-12-01',
      mentorOrder: mentors.filter((m) => m.status === 'active').map((m) => m.id),
      overrides: {},
    };
  }

  async savePotdRotation(config: PotdRotationConfig): Promise<void> {
    await this.storage.updateJson<PotdRotationConfig>(
      'potds/rotation.json',
      () => config,
      'chore(potd): update mentor POTD rotation schedule'
    );
  }

  async getPotdByDate(date: string): Promise<PotdRecord | null> {
    const [year, month, day] = date.split('-');
    if (!year || !month || !day) return null;
    const res = await this.storage.readJson<PotdRecord>(
      `potds/${year}/${month}-${day}.json`
    );
    return res?.data ?? null;
  }

  async savePotd(potd: PotdRecord): Promise<void> {
    const [year, month, day] = potd.date.split('-');
    const filePath = `potds/${year}/${month}-${day}.json`;
    await this.storage.updateJson<PotdRecord>(
      filePath,
      () => potd,
      `feat(potd): save POTD ${potd.id} for ${potd.date}`
    );

    await this.storage.updateJson<PotdRecord[]>(
      'potds/history.json',
      (curr) => {
        const list = curr ?? [];
        const idx = list.findIndex((p) => p.id === potd.id || p.date === potd.date);
        if (idx >= 0) {
          const copy = [...list];
          copy[idx] = potd;
          return copy;
        }
        return [potd, ...list].sort((a, b) => b.date.localeCompare(a.date));
      },
      `chore(potd): update POTD history for ${potd.date}`
    );
  }

  async getPotdHistory(): Promise<PotdRecord[]> {
    const res = await this.storage.readJson<PotdRecord[]>('potds/history.json');
    return res?.data ?? [];
  }

  async getMemberSubmissions(memberId: string): Promise<PotdSubmission[]> {
    const res = await this.storage.readJson<PotdSubmission[]>(
      `submissions/${memberId}/potd-submissions.json`
    );
    return res?.data ?? [];
  }

  async saveMemberSubmissions(
    memberId: string,
    submissions: PotdSubmission[]
  ): Promise<void> {
    await this.storage.updateJson<PotdSubmission[]>(
      `submissions/${memberId}/potd-submissions.json`,
      () => submissions,
      `feat(submissions): update POTD submissions for ${memberId}`
    );
  }

  async getAllSubmissions(): Promise<PotdSubmission[]> {
    const members = await this.getMembers();
    const lists = await Promise.all(
      members.map((m) => this.getMemberSubmissions(m.id))
    );
    return lists.flat();
  }

  async getCpProfile(memberId: string): Promise<MemberCpProfile | null> {
    const res = await this.storage.readJson<MemberCpProfile>(
      `profiles/${memberId}.json`
    );
    return res?.data ?? null;
  }

  async saveCpProfile(profile: MemberCpProfile): Promise<void> {
    await this.storage.updateJson<MemberCpProfile>(
      `profiles/${profile.memberId}.json`,
      () => profile,
      `chore(profiles): update CP profile for ${profile.memberId}`
    );
  }

  async getMemberSnapshots(memberId: string): Promise<DailySnapshot[]> {
    const files = await this.storage.list('statistics/snapshots');
    const jsonFiles = files.filter((f) => f.endsWith('.json')).sort();
    const results = await Promise.all(
      jsonFiles.map((f) => this.storage.readJson<DailySnapshot[]>(f))
    );
    const out: DailySnapshot[] = [];
    for (const r of results) {
      if (!r) continue;
      for (const snap of r.data) {
        if (snap.memberId === memberId) {
          out.push(snap);
        }
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  async appendDailySnapshots(date: string, snapshots: DailySnapshot[]): Promise<void> {
    const filePath = `statistics/snapshots/${date}.json`;
    const exists = await this.storage.exists(filePath);
    if (exists) {
      // Never overwrite historical snapshot entries; only merge missing members
      await this.storage.updateJson<DailySnapshot[]>(
        filePath,
        (curr) => {
          const existing = curr ?? [];
          const byId = new Set(existing.map((s) => s.memberId));
          const additions = snapshots.filter((s) => !byId.has(s.memberId));
          return [...existing, ...additions];
        },
        `chore(stats): append snapshots for ${date}`
      );
      return;
    }
    await this.storage.write(
      filePath,
      snapshots,
      undefined,
      `chore(stats): create snapshots for ${date}`
    );
  }

  async getContests(memberId?: string): Promise<ContestRecord[]> {
    const res = await this.storage.readJson<ContestRecord[]>(
      'contests/contest-history.json'
    );
    const list = res?.data ?? [];
    return memberId ? list.filter((c) => c.memberId === memberId) : list;
  }

  async appendContests(records: ContestRecord[]): Promise<void> {
    await this.storage.updateJson<ContestRecord[]>(
      'contests/contest-history.json',
      (curr) => {
        const list = curr ?? [];
        const existingKeys = new Set(
          list.map((c) => `${c.memberId}:${c.platform}:${c.contestId}`)
        );
        const deduped = records.filter(
          (r) => !existingKeys.has(`${r.memberId}:${r.platform}:${r.contestId}`)
        );
        return [...list, ...deduped].sort((a, b) => b.date.localeCompare(a.date));
      },
      'chore(contests): append deduplicated contest records'
    );
  }

  async getAchievementDefinitions(): Promise<AchievementDefinition[]> {
    const res = await this.storage.readJson<AchievementDefinition[]>(
      'achievements/definitions.json'
    );
    return res?.data ?? [];
  }

  async getUserAchievements(memberId?: string): Promise<UserAchievement[]> {
    const res = await this.storage.readJson<UserAchievement[]>(
      'achievements/user-achievements.json'
    );
    const list = res?.data ?? [];
    return memberId ? list.filter((a) => a.memberId === memberId) : list;
  }

  async unlockAchievement(
    memberId: string,
    achievementId: string
  ): Promise<UserAchievement | null> {
    let created: UserAchievement | null = null;
    await this.storage.updateJson<UserAchievement[]>(
      'achievements/user-achievements.json',
      (curr) => {
        const list = curr ?? [];
        if (
          list.some(
            (a) => a.memberId === memberId && a.achievementId === achievementId
          )
        ) {
          return list;
        }
        created = {
          id: `ua-${crypto.randomUUID().slice(0, 8)}`,
          memberId,
          achievementId,
          unlockedAt: new Date().toISOString(),
        };
        return [...list, created];
      },
      `feat(achievements): unlock ${achievementId} for ${memberId}`
    );
    return created;
  }

  async getNotifications(userId: string): Promise<AppNotification[]> {
    const res = await this.storage.readJson<AppNotification[]>(
      'notifications/notifications.json'
    );
    const list = res?.data ?? [];
    return list
      .filter((n) => n.recipientId === userId || n.recipientId === 'all')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createNotification(
    input: Omit<AppNotification, 'id' | 'readBy' | 'createdAt'>
  ): Promise<AppNotification> {
    const item: AppNotification = {
      ...input,
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      readBy: [],
      createdAt: new Date().toISOString(),
    };
    await this.storage.updateJson<AppNotification[]>(
      'notifications/notifications.json',
      (curr) => [item, ...(curr ?? [])].slice(0, 300),
      `chore(notifications): ${item.type}`
    );
    return item;
  }

  async markNotificationRead(id: string, userId: string): Promise<void> {
    await this.storage.updateJson<AppNotification[]>(
      'notifications/notifications.json',
      (curr) =>
        (curr ?? []).map((n) =>
          n.id === id && !n.readBy.includes(userId)
            ? { ...n, readBy: [...n.readBy, userId] }
            : n
        ),
      'chore(notifications): mark notification read'
    );
  }

  async markAllNotificationsRead(userId: string): Promise<void> {
    await this.storage.updateJson<AppNotification[]>(
      'notifications/notifications.json',
      (curr) =>
        (curr ?? []).map((n) =>
          (n.recipientId === userId || n.recipientId === 'all') &&
          !n.readBy.includes(userId)
            ? { ...n, readBy: [...n.readBy, userId] }
            : n
        ),
      'chore(notifications): mark all read'
    );
  }

  async getMemberFeedback(memberId: string): Promise<MentorFeedback[]> {
    const res = await this.storage.readJson<MentorFeedback[]>(
      `feedback/${memberId}.json`
    );
    return (res?.data ?? []).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  async addMentorFeedback(feedback: MentorFeedback): Promise<void> {
    await this.storage.updateJson<MentorFeedback[]>(
      `feedback/${feedback.memberId}.json`,
      (curr) => [feedback, ...(curr ?? [])],
      `feat(feedback): mentor feedback for ${feedback.memberId}`
    );
  }

  async appendAuditLog(entry: AuditLogEntry): Promise<void> {
    const dateKey = entry.timestamp.slice(0, 10);
    await this.storage.updateJson<AuditLogEntry[]>(
      `audit-logs/${dateKey}.json`,
      (curr) => [entry, ...(curr ?? [])],
      `chore(audit): ${entry.action}`
    );
  }

  async getAuditLogs(limit = 100): Promise<AuditLogEntry[]> {
    const files = await this.storage.list('audit-logs');
    const jsonFiles = files.filter((f) => f.endsWith('.json')).sort().reverse();
    const results: AuditLogEntry[] = [];
    for (const file of jsonFiles) {
      const res = await this.storage.readJson<AuditLogEntry[]>(file);
      if (res) {
        results.push(...res.data);
      }
      if (results.length >= limit) break;
    }
    return results
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, limit);
  }

  async getPlatformSettings(): Promise<PlatformSettings> {
    const res = await this.storage.readJson<PlatformSettings>(
      'config/platform-settings.json'
    );
    return (
      res?.data ?? {
        clubName: 'ACM Student Chapter',
        chapterName: 'ACM CodeHub',
        scoringWeights: DEFAULT_SCORING_WEIGHTS,
        mentorPermissions: {
          canPublishPotdOnTurn: true,
        },
        syncScheduleCron: '0 0 * * *',
        syncTimezone: 'Asia/Kolkata',
        integrationsEnabled: {
          leetcode: true,
          codeforces: true,
          codechef: true,
        },
        activeBatchId: 'batch-2026-fall',
        batches: [],
      }
    );
  }

  async savePlatformSettings(settings: PlatformSettings): Promise<void> {
    await this.storage.updateJson<PlatformSettings>(
      'config/platform-settings.json',
      () => settings,
      'chore(config): update platform settings'
    );
  }

  async saveLeaderboardsSnapshot(payload: unknown): Promise<void> {
    await this.storage.updateJson(
      'statistics/leaderboards.json',
      () => payload,
      'chore(stats): update computed leaderboards'
    );
  }

  async getProfileChangeRequests(): Promise<ProfileChangeRequest[]> {
    const res = await this.storage.readJson<ProfileChangeRequest[]>(
      'profiles/change-requests.json'
    );
    return (res?.data ?? []).sort((a, b) =>
      b.requestedAt.localeCompare(a.requestedAt)
    );
  }

  async saveProfileChangeRequest(req: ProfileChangeRequest): Promise<void> {
    await this.storage.updateJson<ProfileChangeRequest[]>(
      'profiles/change-requests.json',
      (curr) => {
        const list = (curr ?? []).filter(
          (item) => !(item.userId === req.userId && item.status === 'pending')
        );
        return [req, ...list];
      },
      `feat(profiles): request handle change for ${req.userId}`
    );
  }

  async updateProfileChangeRequest(
    id: string,
    patch: Partial<ProfileChangeRequest>
  ): Promise<ProfileChangeRequest | null> {
    let updated: ProfileChangeRequest | null = null;
    await this.storage.updateJson<ProfileChangeRequest[]>(
      'profiles/change-requests.json',
      (curr) =>
        (curr ?? []).map((item) => {
          if (item.id !== id) return item;
          updated = { ...item, ...patch };
          return updated;
        }),
      `feat(profiles): update change request ${id}`
    );
    return updated;
  }

  async deletePendingProfileChangeRequest(
    id: string,
    userId: string
  ): Promise<boolean> {
    let deleted = false;
    await this.storage.updateJson<ProfileChangeRequest[]>(
      'profiles/change-requests.json',
      (curr) =>
        (curr ?? []).filter((item) => {
          if (
            item.id === id &&
            item.userId === userId &&
            item.status === 'pending'
          ) {
            deleted = true;
            return false;
          }
          return true;
        }),
      `chore(profiles): cancel change request ${id}`
    );
    return deleted;
  }
}
