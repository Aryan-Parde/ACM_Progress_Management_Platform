import { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  RefreshCw,
  Trophy,
  UserX,
  Users,
} from 'lucide-react';
import type { ContestRecord, PlatformHandles } from '@acm-codehub/shared';
import { apiRequest } from '../services/api';
import { StatCard } from '../components/StatCard';
import { GlimpseCard } from '../components/GlimpseCard';

interface DailyContestResponse {
  date: string;
  totalActiveMembers: number;
  participatedCount: number;
  absentCount: number;
  participationPercentage: number;
  contestsOnDate: Array<{
    platform: string;
    contestId: string;
    contestName: string;
    participantCount: number;
  }>;
  participants: Array<{
    memberId: string;
    name: string;
    branch: string;
    academicYear: string;
    mentorName: string | null;
    contests: ContestRecord[];
  }>;
  nonParticipants: Array<{
    memberId: string;
    name: string;
    branch: string;
    academicYear: string;
    mentorName: string | null;
    platforms: PlatformHandles;
  }>;
  recentContestDates: Array<{
    date: string;
    participantCount: number;
    contests: string[];
  }>;
}

export function ContestAttendancePage() {
  const [selectedDate, setSelectedDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [platformFilter, setPlatformFilter] = useState('');
  const [data, setData] = useState<DailyContestResponse | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async (date = selectedDate, platform = platformFilter) => {
    const params = new URLSearchParams({ date });
    if (platform) params.set('platform', platform);
    const res = await apiRequest<DailyContestResponse>(
      `/analytics/contests/daily?${params.toString()}`
    );
    setData(res);
  };

  useEffect(() => {
    void load();
  }, [selectedDate, platformFilter]);

  const handleSyncAll = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ syncedCount: number; failedCount: number }>(
        '/admin/sync-all',
        { method: 'POST' }
      );
      await load();
      setNotice(
        `Club contest sync complete (${res.syncedCount} synced, ${res.failedCount} warnings).`
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleExportCsv = async () => {
    const params = new URLSearchParams({ date: selectedDate, format: 'csv' });
    if (platformFilter) params.set('platform', platformFilter);
    const csv = await apiRequest<string>(
      `/analytics/contests/daily?${params.toString()}`
    );
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `contest-attendance-${selectedDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!data) {
    return (
      <div className="py-12 text-center text-sm text-zinc-400">
        Loading contest attendance...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Daily Contest Attendance
          </h1>
          <p className="text-sm text-zinc-400">
            Track how many ACM members participated in contests on any given day.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleSyncAll()}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
            />
            {syncing ? 'Syncing Club...' : 'Sync Club Contests'}
          </button>
          <button
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-900"
          >
            <Download className="h-3.5 w-3.5 text-cyan-400" />
            Export Day CSV
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      {/* Controls + Quick Date Jump */}
      <GlimpseCard delayMs={0} className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-cyan-400" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="font-num rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
            />
          </div>
          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200"
          >
            <option value="">All Platforms</option>
            <option value="LeetCode">LeetCode</option>
            <option value="Codeforces">Codeforces</option>
            <option value="CodeChef">CodeChef</option>
            <option value="ACM">ACM</option>
          </select>
        </div>

        {data.recentContestDates.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-zinc-400">Recent contest dates:</span>
            {data.recentContestDates.map((d) => (
              <button
                key={d.date}
                onClick={() => setSelectedDate(d.date)}
                title={d.contests.join(', ')}
                className={`font-num rounded-md border px-2.5 py-1 text-[11px] transition ${
                  d.date === selectedDate
                    ? 'border-blue-500 bg-blue-600/25 text-blue-200'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {d.date} ({d.participantCount})
              </button>
            ))}
          </div>
        )}
      </GlimpseCard>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Participated"
          value={`${data.participatedCount} / ${data.totalActiveMembers}`}
          sublabel={`Members who gave contest on ${data.date}`}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="emerald"
        />
        <StatCard
          label="Attendance Rate"
          value={`${data.participationPercentage}%`}
          sublabel="Active club participation"
          icon={<Users className="h-5 w-5" />}
          accent="cyan"
        />
        <StatCard
          label="Did Not Participate"
          value={data.absentCount}
          sublabel="Active members absent"
          icon={<UserX className="h-5 w-5" />}
          accent="rose"
        />
        <StatCard
          label="Contests Held"
          value={data.contestsOnDate.length}
          sublabel={
            data.contestsOnDate.map((c) => c.platform).join(', ') ||
            'No recorded contests'
          }
          icon={<Trophy className="h-5 w-5" />}
          accent="amber"
        />
      </div>

      {data.contestsOnDate.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.contestsOnDate.map((c) => (
            <div
              key={`${c.platform}:${c.contestId}`}
              className="rounded-lg border border-zinc-800/80 bg-zinc-950/90 px-3 py-2 text-xs"
            >
              <span className="font-semibold text-cyan-300">{c.platform}</span>{' '}
              · <span className="text-zinc-200">{c.contestName}</span>{' '}
              <span className="font-num text-zinc-400">
                ({c.participantCount} participants)
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Participated Members Table */}
      <GlimpseCard delayMs={350} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-white">
          Participated on <span className="font-num">{data.date}</span> (
          <span className="font-num">{data.participatedCount}</span>)
        </h2>
        {data.participants.length === 0 ? (
          <p className="text-sm text-zinc-500">
            No club members have recorded contest participation on {data.date}.
            Click a recent contest date above or run &ldquo;Sync Club
            Contests&rdquo;.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
                <tr>
                  <th className="pb-2.5 pr-4">Member</th>
                  <th className="pb-2.5 pr-4">Mentor</th>
                  <th className="pb-2.5 pr-4">Platform</th>
                  <th className="pb-2.5 pr-4">Contest</th>
                  <th className="pb-2.5 pr-4">Rank</th>
                  <th className="pb-2.5 pr-4">Rating</th>
                  <th className="pb-2.5 text-right">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {data.participants.flatMap((p) =>
                  p.contests.map((c) => (
                    <tr key={`${p.memberId}-${c.id}`}>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-zinc-100">{p.name}</p>
                        <p className="text-xs text-zinc-500">
                          {p.branch} · {p.academicYear}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-xs text-zinc-400">
                        {p.mentorName ?? 'Unassigned'}
                      </td>
                      <td className="py-3 pr-4 text-xs font-semibold text-cyan-300">
                        {c.platform}
                      </td>
                      <td className="py-3 pr-4 text-xs text-zinc-200">
                        {c.contestName}
                      </td>
                      <td className="font-num py-3 pr-4 text-xs text-zinc-300">
                        #{c.rank ?? '—'}
                      </td>
                      <td className="font-num py-3 pr-4 text-xs text-zinc-200">
                        {c.ratingAfter ?? '—'}
                      </td>
                      <td className="font-num py-3 text-right text-xs">
                        {c.ratingDelta !== null ? (
                          <span
                            className={
                              c.ratingDelta >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }
                          >
                            {c.ratingDelta >= 0
                              ? `+${c.ratingDelta}`
                              : c.ratingDelta}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </GlimpseCard>

      {/* Non-participants Table */}
      <GlimpseCard delayMs={700} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-white">
          Did Not Participate on <span className="font-num">{data.date}</span> (
          <span className="font-num">{data.absentCount}</span>)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
              <tr>
                <th className="pb-2.5 pr-4">Member</th>
                <th className="pb-2.5 pr-4">Branch</th>
                <th className="pb-2.5 pr-4">Assigned Mentor</th>
                <th className="pb-2.5 text-right">Connected Handles</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {data.nonParticipants.map((m) => (
                <tr key={m.memberId}>
                  <td className="py-2.5 pr-4 font-medium text-zinc-200">
                    {m.name}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-zinc-400">
                    {m.branch} · {m.academicYear}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-zinc-400">
                    {m.mentorName ?? 'Unassigned'}
                  </td>
                  <td className="py-2.5 text-right font-mono text-[11px] text-zinc-500">
                    {[
                      m.platforms.leetcode && `LC:${m.platforms.leetcode}`,
                      m.platforms.codeforces && `CF:${m.platforms.codeforces}`,
                      m.platforms.codechef && `CC:${m.platforms.codechef}`,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'None'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlimpseCard>
    </div>
  );
}
