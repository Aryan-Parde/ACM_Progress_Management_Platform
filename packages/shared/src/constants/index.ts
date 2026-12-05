import type { RolePermissionMatrix, ScoringWeights } from '../types/index.js';

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  problemSolving: 0.35,
  contest: 0.25,
  consistency: 0.25,
  potdParticipation: 0.15,
};

export const ROLE_PERMISSIONS: RolePermissionMatrix = {
  core: [
    'users:create',
    'users:edit',
    'users:deactivate',
    'users:invite',
    'users:promote',
    'mentors:manage',
    'assignments:manage',
    'potd:manage',
    'potd:verify',
    'analytics:club',
    'analytics:mentor',
    'analytics:member',
    'settings:manage',
    'audit:view',
    'reports:export',
    'batches:manage',
    'announcements:send',
  ],
  mentor: [
    'members:view_assigned',
    'potd:verify',
    'potd:publish_on_turn',
    'analytics:mentor_own',
    'analytics:mentee_full',
    'reports:mentor_own',
    'feedback:write',
    'announcements:send_group',
  ],
  member: [
    'profile:view_own',
    'profile:connect_cp',
    'potd:view',
    'potd:submit',
    'leaderboard:view',
    'achievements:view',
  ],
};

export const CORE_TOPICS = [
  'Arrays',
  'Strings',
  'Two Pointers',
  'Sliding Window',
  'Binary Search',
  'Recursion & Backtracking',
  'Linked Lists',
  'Stacks & Queues',
  'Trees',
  'Heaps',
  'Graphs',
  'Dynamic Programming',
  'Greedy',
  'Bit Manipulation',
  'Number Theory',
  'Segment Trees',
] as const;
