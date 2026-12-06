import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Save, SlidersHorizontal } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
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
  UserProfile,
} from '@acm-codehub/shared';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { ActivityHeatmap } from '../components/ActivityHeatmap';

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

function buildActivityCalendar(cpProfile: MemberCpProfile | null): Record<string, number> {
  const calendar: Record<string, number> = {
    ...(cpProfile?.leetcode?.submissionCalendar ?? {}),
  };
  const recordTimestamp = (ts: number) => {
    const day = new Date(ts * 1000).toISOString().slice(0, 10);
    calendar[day] = (calendar[day] ?? 0) + 1;
  };
  for (const sub of cpProfile?.codeforces?.recentAccepted ?? []) {
    recordTimestamp(sub.timestamp);
  }
  for (const sub of cpProfile?.codechef?.recentAccepted ?? []) {
    recordTimestamp(sub.timestamp);
  }
  return calendar;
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
  heatmapSize: 'sm' | 'md' | 'lg';
}

const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  chartHeight: 260,
  chartWidthPct: 100,
  yScaleMode: 'auto',
  heatmapSize: 'md',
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
      heatmapSize:
        parsed.heatmapSize === 'sm' ||
        parsed.heatmapSize === 'md' ||
        parsed.heatmapSize === 'lg'
          ? parsed.heatmapSize
          : DEFAULT_GRAPH_SETTINGS.heatmapSize,
    };
  } catch {
    return DEFAULT_GRAPH_SETTINGS;
  }
}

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
  const [syncing, setSyncing] = useState(false);
  const [editingGraphs, setEditingGraphs] = useState(false);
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
      const res = await apiRequest<MemberAnalyticsResponse>(
        `/analytics/member/${user.id}`
      );
      setData(res);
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

  const handleSaveHandles = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSyncing(true);
    try {
      await apiRequest('/profiles/connect', {
        method: 'POST',
        body: JSON.stringify({
          leetcode: leetcodeHandle || undefined,
          codeforces: codeforcesHandle || undefined,
          codechef: codechefHandle || undefined,
        }),
      });
      await refreshUser();
      await load();
      setMessage('Competitive programming handles saved and synced!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleManualSync = async () => {
    if (!user) return;
    setSyncing(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiRequest<{ success: boolean; errors: string[] }>(
        `/profiles/${user.id}/sync`,
        { method: 'POST' }
      );
      await load();
      setMessage(
        res.success
          ? 'Profiles synchronized successfully.'
          : `Completed with warnings: ${res.errors.join('; ')}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync error');
    } finally {
      setSyncing(false);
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
  const monthTicks = getFirstDatePerMonth(ratingProgression);
  const activityCalendar = buildActivityCalendar(data.cpProfile);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {tab === 'profiles'
              ? 'Competitive Programming Profiles'
              : 'My Progress & Analytics'}
          </h1>
          <p className="text-sm text-zinc-400">
            Rating progression, topic mastery, contest history, and daily sync.
          </p>
        </div>
        <button
          onClick={() => void handleManualSync()}
          disabled={syncing}
          className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing...' : 'Sync Now'}
        </button>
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
          <form
            onSubmit={handleSaveHandles}
            className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5"
          >
            <h2 className="mb-4 text-base font-semibold text-white">
              Connect Platform Handles
            </h2>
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
            <button
              type="submit"
              disabled={syncing}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-cyan-400"
            >
              <Save className="h-3.5 w-3.5" />
              Save &amp; Sync Handles
            </button>
          </form>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-amber-300">LeetCode</span>
                <span className="font-mono text-xs text-zinc-400">
                  {data.cpProfile?.leetcode?.username ?? 'Not connected'}
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-white">
                {data.cpProfile?.leetcode?.contestRating ?? '—'}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Solved: {data.cpProfile?.leetcode?.totalSolved ?? 0} (E{' '}
                {data.cpProfile?.leetcode?.easySolved ?? 0} · M{' '}
                {data.cpProfile?.leetcode?.mediumSolved ?? 0} · H{' '}
                {data.cpProfile?.leetcode?.hardSolved ?? 0})
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-cyan-300">Codeforces</span>
                <span className="font-mono text-xs text-zinc-400">
                  {data.cpProfile?.codeforces?.handle ?? 'Not connected'}
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-white">
                {data.cpProfile?.codeforces?.rating ?? '—'}{' '}
                <span className="text-xs font-normal capitalize text-cyan-400">
                  {data.cpProfile?.codeforces?.rank ?? ''}
                </span>
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Solved: {data.cpProfile?.codeforces?.solvedCount ?? 0} · Max:{' '}
                {data.cpProfile?.codeforces?.maxRating ?? '—'}
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-emerald-300">CodeChef</span>
                <span className="font-mono text-xs text-zinc-400">
                  {data.cpProfile?.codechef?.username ?? 'Not connected'}
                </span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-white">
                {data.cpProfile?.codechef?.rating ??
                  data.cpProfile?.codechef?.highestRating ??
                  '—'}{' '}
                <span className="text-xs font-normal text-emerald-400">
                  {data.cpProfile?.codechef?.stars ?? ''}
                </span>
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Solved: {data.cpProfile?.codechef?.solvedCount ?? 0} · Peak:{' '}
                {data.cpProfile?.codechef?.highestRating ?? '—'} · Global:{' '}
                {data.cpProfile?.codechef?.globalRank ?? '—'}
              </p>
            </div>
          </div>
        </>
      )}

      {/* Rating Progression Chart */}
      <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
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
              <span className="w-11 font-mono text-zinc-300">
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
              <span className="w-10 font-mono text-zinc-300">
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
              className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
            >
              Y-Scale: {graphSettings.yScaleMode === 'auto' ? 'Auto' : '0–Max'}
            </button>

            {(graphSettings.chartHeight !== DEFAULT_GRAPH_SETTINGS.chartHeight ||
              graphSettings.chartWidthPct !== DEFAULT_GRAPH_SETTINGS.chartWidthPct ||
              graphSettings.yScaleMode !== DEFAULT_GRAPH_SETTINGS.yScaleMode ||
              graphSettings.heatmapSize !== DEFAULT_GRAPH_SETTINGS.heatmapSize) && (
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

        {ratingProgression.length === 0 ? (
          <div className="flex h-64 items-center justify-center text-sm text-zinc-500">
            Connect a CP handle and sync to plot rating progression.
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
                <LineChart data={ratingProgression}>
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
                  <Legend />
                  {[
                    { key: 'leetcodeRating', name: 'LeetCode', color: '#fbbf24' },
                    { key: 'codeforcesRating', name: 'Codeforces', color: '#22d3ee' },
                    { key: 'codechefRating', name: 'CodeChef', color: '#34d399' },
                  ].map((series) => (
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
      </div>

      {/* Heatmap & Contests */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white">
              Submission Heatmap
            </h2>
            {editingGraphs && (
              <div className="flex items-center gap-1 text-[11px]">
                {(['sm', 'md', 'lg'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => updateGraphSettings({ heatmapSize: sz })}
                    className={`rounded px-2 py-0.5 uppercase transition ${
                      graphSettings.heatmapSize === sz
                        ? 'bg-cyan-500/20 font-semibold text-cyan-300'
                        : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            )}
          </div>
          <ActivityHeatmap
            calendar={activityCalendar}
            cellSize={graphSettings.heatmapSize}
          />
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Recent Contests
          </h2>
          {data.contests.length === 0 ? (
            <p className="text-sm text-zinc-500">No contest history recorded.</p>
          ) : (
            <div className="space-y-2.5">
              {data.contests.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-zinc-200">
                      {c.contestName}
                    </p>
                    <p className="text-zinc-500">
                      {c.platform} · {c.date} · Rank #{c.rank ?? '—'}
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    <p className="font-semibold text-zinc-100">
                      {c.ratingAfter ?? '—'}
                    </p>
                    {c.ratingDelta !== null && (
                      <p
                        className={
                          c.ratingDelta >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }
                      >
                        {c.ratingDelta >= 0
                          ? `+${c.ratingDelta}`
                          : c.ratingDelta}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
