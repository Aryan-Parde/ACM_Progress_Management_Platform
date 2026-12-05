import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import {
  Bar,
  BarChart,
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
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const topicEntries = Object.entries(data.cpProfile?.leetcode?.topics ?? {}).map(
    ([topic, solved]) => ({ topic, solved })
  );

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

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Rating Progression
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.snapshots}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis dataKey="date" stroke="#a1a1aa" fontSize={11} />
                <YAxis stroke="#a1a1aa" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#09090b',
                    borderColor: '#27272a',
                  }}
                />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="leetcodeRating"
                  name="LeetCode"
                  stroke="#fbbf24"
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="codeforcesRating"
                  name="Codeforces"
                  stroke="#22d3ee"
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="codechefRating"
                  name="CodeChef"
                  stroke="#34d399"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Topic-wise Problems Solved
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topicEntries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                <XAxis dataKey="topic" stroke="#a1a1aa" fontSize={11} />
                <YAxis stroke="#a1a1aa" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#09090b',
                    borderColor: '#27272a',
                  }}
                />
                <Bar dataKey="solved" fill="#22d3ee" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Heatmap & Contests */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Submission Heatmap
          </h2>
          <ActivityHeatmap
            calendar={data.cpProfile?.leetcode?.submissionCalendar ?? {}}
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
