export type UserRole = 'core' | 'mentor' | 'member';
export type UserStatus = 'active' | 'inactive' | 'invited';
export type PlatformName = 'LeetCode' | 'Codeforces' | 'CodeChef' | 'Other';
export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard';
export type PotdStatus = 'scheduled' | 'published' | 'cancelled';
export type SubmissionStatus =
  | 'Not Started'
  | 'Submitted'
  | 'Verified'
  | 'Rejected'
  | 'Late';

export interface PlatformHandles {
  leetcode?: string;
  codeforces?: string;
  codechef?: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  rollNumber?: string;
  role: UserRole;
  branch: string;
  academicYear: string;
  semester?: string;
  batchId?: string;
  mentorId?: string | null;
  alsoMember?: boolean;
  joinedAt: string;
  avatarUrl?: string;
  platforms: PlatformHandles;
  status: UserStatus;
  emailVerified: boolean;
}

export interface MentorRecord {
  id: string;
  name: string;
  email: string;
  role: 'mentor';
  branch: string;
  academicYear: string;
  specialization: string[];
  maxCapacity: number;
  joinedAt: string;
  status: UserStatus;
}

export interface CoreRecord {
  id: string;
  name: string;
  email: string;
  role: 'core';
  title: string;
  branch: string;
  academicYear: string;
  joinedAt: string;
  status: UserStatus;
}

export interface MentorAssignment {
  memberId: string;
  mentorId: string;
  assignedAt: string;
  assignedBy: string;
  semester: string;
  academicYear: string;
  reason?: string;
  active: boolean;
}

export interface AssignmentHistoryEntry {
  id: string;
  memberId: string;
  previousMentorId: string | null;
  newMentorId: string;
  changedAt: string;
  changedBy: string;
  semester: string;
  academicYear: string;
  reason: string;
}

export interface PotdRecord {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  platform: PlatformName;
  difficulty: DifficultyLevel;
  topics: string[];
  url: string;
  description?: string;
  hints?: string[];
  deadline: string; // ISO datetime
  createdBy: string;
  createdByName?: string;
  assignedMentorId?: string;
  createdAt: string;
  status: PotdStatus;
}

export interface PotdRotationConfig {
  anchorDate: string; // YYYY-MM-DD
  mentorOrder: string[]; // ordered mentor IDs rotating daily
  overrides?: Record<string, string>; // date -> mentorId
}

export interface PotdRotationDay {
  date: string;
  mentorId: string;
  mentorName: string;
  potd: PotdRecord | null;
}

export interface PotdSubmission {
  id: string;
  potdId: string;
  date: string;
  memberId: string;
  potdTitle?: string;
  status: SubmissionStatus;
  proofUrl?: string;
  notes?: string;
  submittedAt: string;
  verifiedBy?: string;
  verifiedAt?: string;
  verifierComment?: string;
  isLate: boolean;
  autoDetected?: boolean;
  detectedPlatform?: PlatformName;
}

export interface LeetCodeStats {
  username: string;
  globalRanking: number | null;
  reputation: number;
  totalSolved: number;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  contestRating: number | null;
  contestGlobalRanking: number | null;
  contestsAttended: number;
  currentStreak: number;
  activeDays: number;
  languages: Record<string, number>;
  topics: Record<string, number>;
  submissionCalendar: Record<string, number>; // YYYY-MM-DD -> count
  recentSubmissions: Array<{
    title: string;
    titleSlug: string;
    timestamp: string;
    lang: string;
  }>;
  lastSyncedAt: string | null;
  syncStatus: 'ok' | 'error' | 'pending';
  lastError?: string;
}

export interface CodeforcesStats {
  handle: string;
  rating: number | null;
  maxRating: number | null;
  rank: string | null;
  maxRank: string | null;
  totalSubmissions: number;
  acceptedSubmissions: number;
  solvedCount: number;
  topics: Record<string, number>;
  ratingDistribution: Record<string, number>;
  submissionCalendar?: Record<string, number>; // YYYY-MM-DD -> count
  recentAccepted?: Array<{
    id: number;
    contestId?: number;
    index: string;
    title: string;
    timestamp: number;
    lang: string;
    url?: string;
  }>;
  lastSyncedAt: string | null;
  syncStatus: 'ok' | 'error' | 'pending';
  lastError?: string;
}

export interface CodeChefStats {
  username: string;
  rating: number | null;
  highestRating: number | null;
  stars: string | null;
  globalRank: number | null;
  countryRank: number | null;
  solvedCount: number;
  solvedProblemCodes?: string[];
  submissionCalendar?: Record<string, number>; // YYYY-MM-DD -> count
  recentAccepted?: Array<{
    problemCode: string;
    timestamp: number;
    lang: string;
    url?: string;
  }>;
  lastSyncedAt: string | null;
  syncStatus: 'ok' | 'error' | 'pending';
  lastError?: string;
}

export interface MemberCpProfile {
  memberId: string;
  handles: PlatformHandles;
  leetcode: LeetCodeStats | null;
  codeforces: CodeforcesStats | null;
  codechef: CodeChefStats | null;
  updatedAt: string;
}

export interface ContestRecord {
  id: string;
  memberId: string;
  platform: 'LeetCode' | 'Codeforces' | 'CodeChef' | 'ACM';
  contestId: string;
  contestName: string;
  date: string;
  rank: number | null;
  ratingBefore: number | null;
  ratingAfter: number | null;
  ratingDelta: number | null;
  problemsSolved: number;
}

export interface DailySnapshot {
  date: string;
  memberId: string;
  totalSolvedAllPlatforms: number;
  leetcodeRating: number | null;
  codeforcesRating: number | null;
  codechefRating: number | null;
  acmPotdsVerified: number;
  acmScore: number;
}

export interface ScoringWeights {
  problemSolving: number; // P (default 0.35)
  contest: number; // C (default 0.25)
  consistency: number; // D (default 0.25)
  potdParticipation: number; // A (default 0.15)
}

export interface LeaderboardEntry {
  rank: number;
  memberId: string;
  name: string;
  branch: string;
  academicYear: string;
  mentorId: string | null;
  mentorName: string | null;
  acmScore: number;
  components: {
    P: number;
    C: number;
    D: number;
    A: number;
  };
  leetcodeRating: number | null;
  leetcodeSolved: number;
  codeforcesRating: number | null;
  codeforcesSolved: number;
  codechefRating: number | null;
  codechefSolved: number;
  potdsVerified: number;
  currentStreak: number;
  improvementDelta: number;
}

export type LeaderboardType =
  | 'acm-overall'
  | 'leetcode'
  | 'codeforces'
  | 'codechef'
  | 'acm-potd'
  | 'most-improved'
  | 'most-consistent'
  | 'mentor-group';

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: 'potd' | 'streak' | 'solving' | 'contest' | 'rating';
  threshold: number;
  metric: string;
}

export interface UserAchievement {
  id: string;
  memberId: string;
  achievementId: string;
  unlockedAt: string;
}

export interface AppNotification {
  id: string;
  recipientId: string; // userId or 'all'
  type:
    | 'potd_published'
    | 'potd_deadline'
    | 'potd_verified'
    | 'potd_rejected'
    | 'achievement'
    | 'contest_reminder'
    | 'sync_failed'
    | 'announcement';
  title: string;
  message: string;
  readBy: string[];
  createdAt: string;
  link?: string;
}

export interface MentorFeedback {
  id: string;
  memberId: string;
  mentorId: string;
  mentorName: string;
  message: string;
  focusTopics: string[];
  createdAt: string;
}

export type ProfileChangeStatus = 'pending' | 'approved' | 'rejected';

export interface ProfileChangeRequest {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  currentPlatforms: PlatformHandles;
  requestedPlatforms: PlatformHandles;
  approverRole: 'mentor' | 'core';
  approverMentorId?: string | null;
  reason?: string;
  status: ProfileChangeStatus;
  requestedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewerComment?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorRole: UserRole;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
}

export interface AcademicBatch {
  id: string;
  name: string;
  academicYear: string;
  semester: string;
  startDate: string;
  endDate: string;
  active: boolean;
}

export interface PlatformSettings {
  clubName: string;
  chapterName: string;
  scoringWeights: ScoringWeights;
  mentorPermissions: {
    canPublishPotdOnTurn: boolean;
  };
  syncScheduleCron: string;
  syncTimezone: string;
  integrationsEnabled: {
    leetcode: boolean;
    codeforces: boolean;
    codechef: boolean;
  };
  activeBatchId: string;
  batches: AcademicBatch[];
}

export interface RolePermissionMatrix {
  core: string[];
  mentor: string[];
  member: string[];
}
