import { useEffect, useState, type FormEvent } from 'react';
import { Save, SlidersHorizontal } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ContestRecord,
  DailySnapshot,
  MemberCpProfile,
  ProfileChangeRequest,
  UserProfile,
} from '@acm-codehub/shared';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { GlimpseCard } from '../components/GlimpseCard';
import { RecentContestsPanel } from '../components/RecentContestsPanel';
import { SyncButton } from '../components/SyncButton';

interface MemberAnalyticsResponse {
  member: UserProfile;
  cpProfile: MemberCpProfile | null;
  snapshots: DailySnapshot[];
  contests: ContestRecord[];
  acmStats: {
    acmQuestionsSolved: number;
    totalPotdsPublished: number;
    potdsCompleted: number;
    potdsVerified: number;
    completionPercentage: number;
    currentStreak: number;
  };
}

interface RatingPoint {
  date: string;
  leetcodeRating: number | null;
  codeforcesRating: number | null;
  codechefRating: number | null;
}

const PLATFORM_RATING_FIELD: Record<
  Exclude<ContestRecord['platform'], 'ACM'>,
  keyof Omit<RatingPoint, 'date'>
> = {
  LeetCode: 'leetcodeRating',
  Codeforces: 'codeforcesRating',
  CodeChef: 'codechefRating',
};

function buildRatingProgression(
  contests: ContestRecord[],
  snapshots: DailySnapshot[],
  cpProfile: MemberCpProfile | null
): RatingPoint[] {
  const byDate = new Map<string, RatingPoint>();
  const ensure = (date: string): RatingPoint => {
    let row = byDate.get(date);
    if (!row) {
      row = {
        date,
        leetcodeRating: null,
        codeforcesRating: null,
        codechefRating: null,
      };
      byDate.set(date, row);
    }
    return row;
  };

  for (const c of contests) {
    if (c.ratingAfter === null || c.platform === 'ACM') continue;
    const field = PLATFORM_RATING_FIELD[c.platform];
    ensure(c.date)[field] = c.ratingAfter;
  }

  for (const s of snapshots) {
    const row = ensure(s.date);
    if (s.leetcodeRating !== null && row.leetcodeRating === null) {
      row.leetcodeRating = s.leetcodeRating;
    }
    if (s.codeforcesRating !== null && row.codeforcesRating === null) {
      row.codeforcesRating = s.codeforcesRating;
    }
    if (s.codechefRating !== null && row.codechefRating === null) {
      row.codechefRating = s.codechefRating;
    }
  }

  const points = Array.from(byDate.values())
    .filter(
      (p) =>
        p.leetcodeRating !== null ||
        p.codeforcesRating !== null ||
        p.codechefRating !== null
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  if (points.length === 0 && cpProfile) {
    const fallback: RatingPoint = {
      date: (cpProfile.updatedAt || new Date().toISOString()).slice(0, 10),
      leetcodeRating: cpProfile.leetcode?.contestRating ?? null,
      codeforcesRating: cpProfile.codeforces?.rating ?? null,
      codechefRating:
        cpProfile.codechef?.rating ?? cpProfile.codechef?.highestRating ?? null,
    };
    if (
      fallback.leetcodeRating !== null ||
      fallback.codeforcesRating !== null ||
      fallback.codechefRating !== null
    ) {
      points.push(fallback);
    }
  }

  return points;
}

function latestRatedValue(
  contests: ContestRecord[],
  platform: Exclude<ContestRecord['platform'], 'ACM'>
): number | null {
  const matches = contests
    .filter((c) => c.platform === platform && c.ratingAfter !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
  return matches[0]?.ratingAfter ?? null;
}

function getCodeforcesTitle(
  rating: number | null,
  existingRank?: string | null
): string | null {
  if (existingRank && existingRank.trim()) {
    return existingRank.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  if (rating === null) return null;
  if (rating < 1200) return 'Newbie';
  if (rating < 1400) return 'Pupil';
  if (rating < 1600) return 'Specialist';
  if (rating < 1900) return 'Expert';
  if (rating < 2100) return 'Candidate Master';
  if (rating < 2300) return 'Master';
  if (rating < 2400) return 'International Master';
  if (rating < 2600) return 'Grandmaster';
  if (rating < 3000) return 'International Grandmaster';
  return 'Legendary Grandmaster';
}

const CF_TITLE_STYLE: Record<string, string> = {
  Newbie: 'border-zinc-500/30 bg-zinc-500/15 text-zinc-300',
  Pupil: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  Specialist: 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300',
  Expert: 'border-blue-500/30 bg-blue-500/15 text-blue-300',
  'Candidate Master': 'border-purple-500/30 bg-purple-500/15 text-purple-300',
  Master: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  'International Master': 'border-amber-500/30 bg-amber-500/15 text-amber-300',
};

function codeforcesTitleBadge(title: string): string {
  return (
    CF_TITLE_STYLE[title] ??
    'border-rose-500/30 bg-rose-500/15 text-rose-300'
  );
}

function getCodeChefStars(
  rating: number | null,
  existingStars?: string | null
): string | null {
  if (existingStars && existingStars.trim()) return existingStars;
  if (rating === null) return null;
  if (rating < 1400) return '1★';
  if (rating < 1600) return '2★';
  if (rating < 1800) return '3★';
  if (rating < 2000) return '4★';
  if (rating < 2200) return '5★';
  if (rating < 2500) return '6★';
  return '7★';
}

function getLeetCodeTitle(rating: number | null): string | null {
  if (rating === null) return null;
  if (rating >= 2200) return 'Guardian';
  if (rating >= 1850) return 'Knight';
  return null;
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatMonthTick(dateStr: string): string {
  const parts = dateStr.split('-');
  const monthIdx = Number(parts[1]) - 1;
  return MONTH_NAMES[monthIdx] ?? dateStr;
}

function getFirstDatePerMonth(points: RatingPoint[]): string[] {
  const seen = new Set<string>();
  const ticks: string[] = [];
  for (const p of points) {
    const ym = p.date.slice(0, 7);
    if (!seen.has(ym)) {
      seen.add(ym);
      ticks.push(p.date);
    }
  }
  return ticks;
}

interface GraphSettings {
  chartHeight: number;
  chartWidthPct: number;
  yScaleMode: 'auto' | 'zero';
}

const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  chartHeight: 260,
  chartWidthPct: 100,
  yScaleMode: 'auto',
};

function graphSettingsKey(userId: string): string {
  return `acm_progress_graph_settings:${userId}`;
}

function loadGraphSettings(userId: string | undefined): GraphSettings {
  if (!userId || typeof window === 'undefined') return DEFAULT_GRAPH_SETTINGS;
  try {
    const raw = window.localStorage.getItem(graphSettingsKey(userId));
    if (!raw) return DEFAULT_GRAPH_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<GraphSettings>;
    return {
      chartHeight:
        typeof parsed.chartHeight === 'number' &&
        parsed.chartHeight >= 160 &&
        parsed.chartHeight <= 540
          ? parsed.chartHeight
          : DEFAULT_GRAPH_SETTINGS.chartHeight,
      chartWidthPct:
        typeof parsed.chartWidthPct === 'number' &&
        parsed.chartWidthPct >= 50 &&
        parsed.chartWidthPct <= 200
          ? parsed.chartWidthPct
          : DEFAULT_GRAPH_SETTINGS.chartWidthPct,
      yScaleMode:
        parsed.yScaleMode === 'zero' || parsed.yScaleMode === 'auto'
          ? parsed.yScaleMode
          : DEFAULT_GRAPH_SETTINGS.yScaleMode,
    };
  } catch {
    return DEFAULT_GRAPH_SETTINGS;
  }
}

const RATING_SERIES = [
  {
    id: 'LeetCode' as const,
    key: 'leetcodeRating' as const,
    name: 'LeetCode',
    color: '#fbbf24',
    pillActive:
      'border-amber-400/50 bg-amber-500/15 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.16)]',
    dot: 'bg-amber-400',
  },
  {
    id: 'Codeforces' as const,
    key: 'codeforcesRating' as const,
    name: 'Codeforces',
    color: '#22d3ee',
    pillActive:
      'border-cyan-400/50 bg-cyan-500/15 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.16)]',
    dot: 'bg-cyan-400',
  },
  {
    id: 'CodeChef' as const,
    key: 'codechefRating' as const,
    name: 'CodeChef',
    color: '#34d399',
    pillActive:
      'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 shadow-[0_0_12px_rgba(52,211,153,0.16)]',
    dot: 'bg-emerald-400',
  },
];

export function ProgressAndProfilesPage({
  tab = 'progress',
}: {
  tab?: 'progress' | 'profiles';
}) {
  const { user, refreshUser } = useAuth();
  const [data, setData] = useState<MemberAnalyticsResponse | null>(null);
  const [leetcodeHandle, setLeetcodeHandle] = useState('');
  const [codeforcesHandle, setCodeforcesHandle] = useState('');
  const [codechefHandle, setCodechefHandle] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const [myChangeRequests, setMyChangeRequests] = useState<
    ProfileChangeRequest[]
  >([]);
  const [syncing, setSyncing] = useState(false);
  const [editingGraphs, setEditingGraphs] = useState(false);
  const [focusedSeries, setFocusedSeries] = useState<
    'LeetCode' | 'Codeforces' | 'CodeChef' | null
  >(null);
  const [graphSettings, setGraphSettings] = useState<GraphSettings>(() =>
    loadGraphSettings(user?.id)
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setGraphSettings(loadGraphSettings(user?.id));
  }, [user?.id]);

  const updateGraphSettings = (
    updater: Partial<GraphSettings> | ((prev: GraphSettings) => GraphSettings)
  ) => {
    setGraphSettings((prev) => {
      const next =
        typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      if (user?.id && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            graphSettingsKey(user.id),
            JSON.stringify(next)
          );
        } catch {
          // ignore storage quota errors
        }
      }
      return next;
    });
  };

  const load = async () => {
    if (!user) return;
    setError(null);
    try {
      const [res, reqRes] = await Promise.all([
        apiRequest<MemberAnalyticsResponse>(`/analytics/member/${user.id}`),
        apiRequest<{ myRequests: ProfileChangeRequest[] }>(
          '/profiles/change-requests'
        ).catch(() => ({ myRequests: [] })),
      ]);
      setData(res);
      setMyChangeRequests(reqRes.myRequests ?? []);
      setLeetcodeHandle(res.member.platforms.leetcode ?? '');
      setCodeforcesHandle(res.member.platforms.codeforces ?? '');
      setCodechefHandle(res.member.platforms.codechef ?? '');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load profile analytics'
      );
    }
  };

  useEffect(() => {
    void load();
  }, [user?.id]);

  useEffect(() => {
    if (!message && (!error || !data)) return;
    const timer = window.setTimeout(() => {
      setMessage(null);
      if (data) setError(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [message, error, data]);

  const handleSaveHandles = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSyncing(true);
    try {
      const res = await apiRequest<{
        changed?: boolean;
        pendingApproval?: boolean;
        request?: ProfileChangeRequest;
      }>('/profiles/connect', {
        method: 'POST',
        body: JSON.stringify({
          leetcode: leetcodeHandle.trim(),
          codeforces: codeforcesHandle.trim(),
          codechef: codechefHandle.trim(),
          reason: changeReason.trim() || undefined,
        }),
      });
      await refreshUser();
      await load();
      if (res.changed === false) {
        setMessage('No changes detected in your platform handles.');
      } else if (res.pendingApproval && res.request) {
        setChangeReason('');
        setMessage(
          res.request.approverRole === 'mentor'
            ? 'Profile change request sent to your mentor for approval.'
            : 'Profile change request sent to ACM Core for approval.'
        );
      } else {
        setMessage('Programming platform handles saved and synced!');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    setError(null);
    try {
      await apiRequest(`/profiles/change-requests/${requestId}`, {
        method: 'DELETE',
      });
      setMessage('Pending profile change request cancelled.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel request');
    }
  };

  if (error && !data) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
        {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="py-12 text-center text-sm text-zinc-400">
        Loading analytics...
      </div>
    );
  }

  const ratingProgression = buildRatingProgression(
    data.contests,
    data.snapshots,
    data.cpProfile
  );
  const activeMeta = focusedSeries
    ? RATING_SERIES.find((s) => s.id === focusedSeries)
    : undefined;
  const visibleSeries = activeMeta ? [activeMeta] : RATING_SERIES;
  const displayedProgression = activeMeta
    ? ratingProgression.filter((p) => p[activeMeta.key] !== null)
    : ratingProgression;
  const monthTicks = getFirstDatePerMonth(displayedProgression);
  const lcRating =
    data.cpProfile?.leetcode?.contestRating ??
    latestRatedValue(data.contests, 'LeetCode');
  const cfRating =
    data.cpProfile?.codeforces?.rating ??
    latestRatedValue(data.contests, 'Codeforces');
  const ccRating =
    data.cpProfile?.codechef?.rating ??
    data.cpProfile?.codechef?.highestRating ??
    latestRatedValue(data.contests, 'CodeChef');

  const lcTitle = getLeetCodeTitle(lcRating);
  const cfTitle = getCodeforcesTitle(cfRating, data.cpProfile?.codeforces?.rank);
  const ccStars = getCodeChefStars(ccRating, data.cpProfile?.codechef?.stars);

  const platformRatings = [
    {
      platform: 'LeetCode',
      rating: lcRating,
      title: lcTitle,
      labelClass: 'text-amber-300',
      titleClass:
        lcTitle === 'Guardian'
          ? 'border-rose-500/30 bg-rose-500/15 text-rose-300'
          : 'border-amber-500/30 bg-amber-500/15 text-amber-300',
    },
    {
      platform: 'Codeforces',
      rating: cfRating,
      title: cfTitle,
      labelClass: 'text-cyan-300',
      titleClass: cfTitle ? codeforcesTitleBadge(cfTitle) : '',
    },
    {
      platform: 'CodeChef',
      rating: ccRating,
      title: ccStars,
      labelClass: 'text-emerald-300',
      titleClass: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
    },
  ];

  const contestCountsByPlatform = (
    [
      {
        platform: 'LeetCode',
        accent: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
      },
      {
        platform: 'Codeforces',
        accent: 'border-cyan-500/25 bg-cyan-500/10 text-cyan-300',
      },
      {
        platform: 'CodeChef',
        accent: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
      },
    ] as const
  ).map((item) => ({
    ...item,
    count: data.contests.filter((c) => c.platform === item.platform).length,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {tab === 'profiles'
              ? 'Programming Platform Profiles'
              : 'My Progress & Analytics'}
          </h1>
          <p className="text-sm text-zinc-400">
            {tab === 'profiles'
              ? 'Manage your connected LeetCode, Codeforces, and CodeChef accounts.'
              : 'Rating progression, topic mastery, contest history, and daily sync.'}
          </p>
        </div>
        {user && (
          <SyncButton
            userId={user.id}
            disabled={syncing}
            onSyncComplete={async (res) => {
              setError(null);
              await load();
              setMessage(
                res.success
                  ? 'Profiles synchronized successfully.'
                  : `Completed with warnings: ${res.errors.join('; ')}`
              );
            }}
            onSyncError={(msg) => {
              setMessage(null);
              setError(msg);
            }}
          />
        )}
      </div>

      {message && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
          {error}
        </div>
      )}

      {tab === 'profiles' && (
        <>
          <GlimpseCard delayMs={0} className="p-5">
            <form onSubmit={handleSaveHandles}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-white">
                  Connect Platform Handles
                </h2>
                {user?.role !== 'core' && (
                  <span className="text-xs text-amber-300/90">
                    {user?.role === 'mentor'
                      ? 'Changes require ACM Core permission'
                      : 'Changes require your Mentor’s permission'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    LeetCode Username
                  </label>
                  <input
                    value={leetcodeHandle}
                    onChange={(e) => setLeetcodeHandle(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    Codeforces Handle
                  </label>
                  <input
                    value={codeforcesHandle}
                    onChange={(e) => setCodeforcesHandle(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">
                    CodeChef Username
                  </label>
                  <input
                    value={codechefHandle}
                    onChange={(e) => setCodechefHandle(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
                  />
                </div>
              </div>
              {user?.role !== 'core' && (
                <div className="mt-3">
                  <input
                    value={changeReason}
                    onChange={(e) => setChangeReason(e.target.value)}
                    placeholder="Reason for profile change (optional)"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={syncing}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {user?.role === 'mentor'
                  ? 'Request Core Permission'
                  : user?.role === 'member'
                    ? 'Request Mentor Permission'
                    : 'Save & Sync Handles'}
              </button>
            </form>

            {myChangeRequests[0] && (
              <div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-200">
                    Latest Profile Change Request (
                    {myChangeRequests[0].status === 'pending'
                      ? myChangeRequests[0].approverRole === 'mentor'
                        ? 'Awaiting Mentor Approval'
                        : 'Awaiting ACM Core Approval'
                      : myChangeRequests[0].status === 'approved'
                        ? `Approved by ${myChangeRequests[0].reviewedByName ?? 'Reviewer'}`
                        : `Rejected by ${myChangeRequests[0].reviewedByName ?? 'Reviewer'}`}
                    )
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-num text-zinc-500">
                      {myChangeRequests[0].requestedAt.slice(0, 10)}
                    </span>
                    {myChangeRequests[0].status === 'pending' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCancelRequest(myChangeRequests[0].id)
                        }
                        className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-rose-500/40 hover:text-rose-300"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-zinc-400">
                  Requested — LC:{' '}
                  {myChangeRequests[0].requestedPlatforms.leetcode || 'none'} · CF:{' '}
                  {myChangeRequests[0].requestedPlatforms.codeforces || 'none'} · CC:{' '}
                  {myChangeRequests[0].requestedPlatforms.codechef || 'none'}
                </p>
                {myChangeRequests[0].reviewerComment && (
                  <p className="mt-1 text-zinc-400">
                    Note: {myChangeRequests[0].reviewerComment}
                  </p>
                )}
              </div>
            )}
          </GlimpseCard>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <GlimpseCard delayMs={250} className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-amber-300">LeetCode</span>
                <span className="font-mono text-xs text-zinc-400">
                  {data.cpProfile?.leetcode?.username ?? 'Not connected'}
                </span>
              </div>
              <p className="font-num mt-2 text-2xl font-bold text-white">
                {data.cpProfile?.leetcode?.contestRating ?? '—'}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Solved:{' '}
                <span className="font-num">
                  {data.cpProfile?.leetcode?.totalSolved ?? 0}
                </span>{' '}
                (E{' '}
                <span className="font-num">
                  {data.cpProfile?.leetcode?.easySolved ?? 0}
                </span>{' '}
                · M{' '}
                <span className="font-num">
                  {data.cpProfile?.leetcode?.mediumSolved ?? 0}
                </span>{' '}
                · H{' '}
                <span className="font-num">
                  {data.cpProfile?.leetcode?.hardSolved ?? 0}
                </span>
                )
              </p>
            </GlimpseCard>

            <GlimpseCard delayMs={500} className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-cyan-300">Codeforces</span>
                <span className="font-mono text-xs text-zinc-400">
                  {data.cpProfile?.codeforces?.handle ?? 'Not connected'}
                </span>
              </div>
              <p className="font-num mt-2 text-2xl font-bold text-white">
                {data.cpProfile?.codeforces?.rating ?? '—'}{' '}
                <span className="font-sans text-xs font-normal capitalize text-cyan-400">
                  {data.cpProfile?.codeforces?.rank ?? ''}
                </span>
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Solved:{' '}
                <span className="font-num">
                  {data.cpProfile?.codeforces?.solvedCount ?? 0}
                </span>{' '}
                · Max:{' '}
                <span className="font-num">
                  {data.cpProfile?.codeforces?.maxRating ?? '—'}
                </span>
              </p>
            </GlimpseCard>

            <GlimpseCard delayMs={750} className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-emerald-300">CodeChef</span>
                <span className="font-mono text-xs text-zinc-400">
                  {data.cpProfile?.codechef?.username ?? 'Not connected'}
                </span>
              </div>
              <p className="font-num mt-2 text-2xl font-bold text-white">
                {data.cpProfile?.codechef?.rating ??
                  data.cpProfile?.codechef?.highestRating ??
                  '—'}{' '}
                <span className="font-sans text-xs font-normal text-emerald-400">
                  {data.cpProfile?.codechef?.stars ?? ''}
                </span>
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Solved:{' '}
                <span className="font-num">
                  {data.cpProfile?.codechef?.solvedCount ?? 0}
                </span>{' '}
                · Peak:{' '}
                <span className="font-num">
                  {data.cpProfile?.codechef?.highestRating ?? '—'}
                </span>{' '}
                · Global:{' '}
                <span className="font-num">
                  {data.cpProfile?.codechef?.globalRank ?? '—'}
                </span>
              </p>
            </GlimpseCard>
          </div>
        </>
      )}

      {/* Rating Progression Chart (Progress tab only) */}
      {tab === 'progress' && (
        <GlimpseCard delayMs={0} className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-white">
            Rating Progression
          </h2>

          <button
            type="button"
            onClick={() => setEditingGraphs((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              editingGraphs
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {editingGraphs ? 'Done' : 'Graph Settings'}
          </button>
        </div>

        {editingGraphs && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-400">
            <label className="flex items-center gap-1.5">
              <span>Vertical</span>
              <input
                type="range"
                min={160}
                max={540}
                step={10}
                value={graphSettings.chartHeight}
                onChange={(e) =>
                  updateGraphSettings({ chartHeight: Number(e.target.value) })
                }
                className="h-1.5 w-24 cursor-pointer accent-cyan-400"
                aria-label="Graph vertical height"
              />
              <span className="font-num w-11 text-zinc-300">
                {graphSettings.chartHeight}px
              </span>
            </label>

            <label className="flex items-center gap-1.5">
              <span>Horizontal</span>
              <input
                type="range"
                min={50}
                max={200}
                step={5}
                value={graphSettings.chartWidthPct}
                onChange={(e) =>
                  updateGraphSettings({ chartWidthPct: Number(e.target.value) })
                }
                className="h-1.5 w-24 cursor-pointer accent-cyan-400"
                aria-label="Graph horizontal width scale"
              />
              <span className="font-num w-10 text-zinc-300">
                {graphSettings.chartWidthPct}%
              </span>
            </label>

            <button
              type="button"
              onClick={() =>
                updateGraphSettings((prev) => ({
                  ...prev,
                  yScaleMode: prev.yScaleMode === 'auto' ? 'zero' : 'auto',
                }))
              }
              className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
            >
              Y-Scale: {graphSettings.yScaleMode === 'auto' ? 'Auto' : '0–Max'}
            </button>

            {(graphSettings.chartHeight !== DEFAULT_GRAPH_SETTINGS.chartHeight ||
              graphSettings.chartWidthPct !== DEFAULT_GRAPH_SETTINGS.chartWidthPct ||
              graphSettings.yScaleMode !== DEFAULT_GRAPH_SETTINGS.yScaleMode) && (
              <button
                type="button"
                onClick={() => updateGraphSettings(DEFAULT_GRAPH_SETTINGS)}
                className="rounded-md border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
              >
                Reset
              </button>
            )}
          </div>
        )}

        {displayedProgression.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-sm text-zinc-500">
            {focusedSeries
              ? `No rated contests recorded for ${focusedSeries}.`
              : 'Connect a CP handle and sync to plot rating progression.'}
          </div>
        ) : (
          <div className="w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div
              style={{
                width: `${graphSettings.chartWidthPct}%`,
                height: `${graphSettings.chartHeight}px`,
              }}
              className="mx-auto min-w-[280px]"
            >
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <LineChart data={displayedProgression}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis
                    dataKey="date"
                    ticks={monthTicks}
                    tickFormatter={formatMonthTick}
                    stroke="#a1a1aa"
                    fontSize={11}
                  />
                  <YAxis
                    stroke="#a1a1aa"
                    fontSize={11}
                    tick={{ fontFamily: 'Rubik, Inter, sans-serif' }}
                    domain={
                      graphSettings.yScaleMode === 'auto'
                        ? ['auto', 'auto']
                        : [0, 'auto']
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#09090b',
                      borderColor: '#27272a',
                    }}
                  />
                  {visibleSeries.map((series) => (
                    <Line
                      key={series.key}
                      type="monotone"
                      dataKey={series.key}
                      name={series.name}
                      stroke={series.color}
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Classic Interactive Platform Selector Legend */}
        {ratingProgression.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 border-t border-white/[0.07] pt-3.5">
            <button
              type="button"
              onClick={() => setFocusedSeries(null)}
              className={`rounded-full border px-3 py-1 text-xs font-medium tracking-wide transition ${
                focusedSeries === null
                  ? 'border-white/25 bg-white/10 text-white'
                  : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
              }`}
            >
              All Platforms
            </button>

            {RATING_SERIES.map((series) => {
              const isSelected = focusedSeries === series.id;
              const isDimmed = focusedSeries !== null && !isSelected;
              return (
                <button
                  key={series.id}
                  type="button"
                  onClick={() =>
                    setFocusedSeries((prev) =>
                      prev === series.id ? null : series.id
                    )
                  }
                  aria-pressed={isSelected}
                  className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-medium tracking-wide transition ${
                    isSelected
                      ? series.pillActive
                      : isDimmed
                        ? 'border-zinc-800/80 bg-zinc-950/40 text-zinc-500 opacity-55 hover:opacity-90 hover:text-zinc-200'
                        : 'border-zinc-800 bg-zinc-950/70 text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  <span className={`h-0.5 w-3.5 rounded-full ${series.dot}`} />
                  {series.name}
                </button>
              );
            })}
          </div>
        )}
        </GlimpseCard>
      )}

      {/* Ratings, Contests Given & Recent Contests (Progress tab only) */}
      {tab === 'progress' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="min-w-0 space-y-6">
            <GlimpseCard delayMs={400} className="p-4">
              <h3 className="mb-3 text-sm font-semibold text-white">
                Current Ratings &amp; Titles
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {platformRatings.map((item) => (
                  <div
                    key={item.platform}
                    className="flex flex-col justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 p-3"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`text-xs font-semibold ${item.labelClass}`}>
                        {item.platform}
                      </span>
                      {item.title && (
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${item.titleClass}`}
                        >
                          {item.title}
                        </span>
                      )}
                    </div>
                    <p className="font-num mt-2 text-xl font-bold text-white">
                      {item.rating ?? '—'}
                    </p>
                  </div>
                ))}
              </div>
            </GlimpseCard>

            <GlimpseCard delayMs={800} className="p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Contests Given
                </h3>
                <span className="font-num text-xs text-zinc-400">
                  Total: {data.contests.length}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {contestCountsByPlatform.map(({ platform, accent, count }) => (
                  <div
                    key={platform}
                    className="rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-center"
                  >
                    <span
                      className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${accent}`}
                    >
                      {platform}
                    </span>
                    <p className="font-num mt-1.5 text-lg font-bold text-white">
                      {count}
                    </p>
                  </div>
                ))}
              </div>
            </GlimpseCard>
          </div>

          <RecentContestsPanel contests={data.contests} />
        </div>
      )}
    </div>
  );
}
