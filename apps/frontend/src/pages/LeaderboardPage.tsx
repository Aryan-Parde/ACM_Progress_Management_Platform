import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import type { LeaderboardEntry, LeaderboardType, MentorRecord } from '@acm-codehub/shared';
import { apiRequest } from '../services/api';
import { GlimpseCard } from '../components/GlimpseCard';

const LEADERBOARD_TABS: Array<{ type: LeaderboardType; label: string }> = [
  { type: 'acm-overall', label: 'ACM Overall' },
  { type: 'leetcode', label: 'LeetCode' },
  { type: 'codeforces', label: 'Codeforces' },
  { type: 'codechef', label: 'CodeChef' },
  { type: 'acm-potd', label: 'ACM POTD' },
  { type: 'most-improved', label: 'Most Improved' },
  { type: 'most-consistent', label: 'Most Consistent' },
  { type: 'mentor-group', label: 'Mentor Group' },
];

export function LeaderboardPage() {
  const [activeType, setActiveType] = useState<LeaderboardType>('acm-overall');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [mentors, setMentors] = useState<MentorRecord[]>([]);
  const [mentorFilter, setMentorFilter] = useState('');

  useEffect(() => {
    apiRequest<{ mentors: MentorRecord[] }>('/mentors').then((r) =>
      setMentors(r.mentors)
    );
  }, []);

  useEffect(() => {
    const params = new URLSearchParams({ type: activeType });
    if (activeType === 'mentor-group' && mentorFilter) {
      params.set('mentorId', mentorFilter);
    }
    apiRequest<{ entries: LeaderboardEntry[] }>(
      `/leaderboard?${params.toString()}`
    ).then((res) => setEntries(res.entries));
  }, [activeType, mentorFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Club Leaderboards</h1>
          <p className="text-sm text-zinc-400">
            Normalized scoring: S = 0.35P + 0.25C + 0.25D + 0.15A (configurable by
            ACM Core).
          </p>
        </div>
        {activeType === 'mentor-group' && (
          <select
            value={mentorFilter}
            onChange={(e) => setMentorFilter(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs text-zinc-200"
          >
            <option value="">All Mentor Groups</option>
            {mentors.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {LEADERBOARD_TABS.map((t) => (
          <button
            key={t.type}
            onClick={() => setActiveType(t.type)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activeType === t.type
                ? 'bg-cyan-500 text-zinc-950'
                : 'border border-zinc-800 bg-zinc-950/90 text-zinc-300 hover:border-zinc-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <GlimpseCard className="p-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
              <tr>
                <th className="pb-2.5 pr-4">Rank</th>
                <th className="pb-2.5 pr-4">Member</th>
                <th className="pb-2.5 pr-4">Mentor</th>
                <th className="pb-2.5 pr-4">ACM Score</th>
                <th className="pb-2.5 pr-4">P / C / D / A</th>
                <th className="pb-2.5 pr-4">LC</th>
                <th className="pb-2.5 pr-4">CF</th>
                <th className="pb-2.5 pr-4">POTDs</th>
                <th className="pb-2.5 text-right">Streak</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {entries.map((row) => (
                <tr key={row.memberId} className="hover:bg-zinc-900/50">
                  <td className="font-num py-3 pr-4 text-xs font-bold text-cyan-400">
                    {row.rank <= 3 ? (
                      <span className="inline-flex items-center gap-1">
                        <Trophy
                          className={`h-3.5 w-3.5 ${
                            row.rank === 1
                              ? 'text-amber-400'
                              : row.rank === 2
                                ? 'text-zinc-300'
                                : 'text-amber-600'
                          }`}
                        />
                        #{row.rank}
                      </span>
                    ) : (
                      `#${row.rank}`
                    )}
                  </td>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-zinc-100">{row.name}</p>
                    <p className="text-xs text-zinc-500">
                      {row.branch} · {row.academicYear}
                    </p>
                  </td>
                  <td className="py-3 pr-4 text-xs text-zinc-400">
                    {row.mentorName ?? 'Unassigned'}
                  </td>
                  <td className="font-num py-3 pr-4 text-sm font-bold text-emerald-400">
                    {row.acmScore.toFixed(1)}
                  </td>
                  <td className="font-num py-3 pr-4 text-[11px] text-zinc-400">
                    {Math.round(row.components.P)}/{Math.round(row.components.C)}/
                    {Math.round(row.components.D)}/{Math.round(row.components.A)}
                  </td>
                  <td className="font-num py-3 pr-4 text-xs text-amber-300">
                    {row.leetcodeRating ?? '—'} ({row.leetcodeSolved})
                  </td>
                  <td className="font-num py-3 pr-4 text-xs text-cyan-300">
                    {row.codeforcesRating ?? '—'} ({row.codeforcesSolved})
                  </td>
                  <td className="font-num py-3 pr-4 text-xs text-zinc-200">
                    {row.potdsVerified}
                  </td>
                  <td className="font-num py-3 text-right text-xs text-amber-400">
                    {row.currentStreak}d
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
