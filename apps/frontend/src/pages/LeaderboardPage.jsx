import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { apiRequest } from '../services/api';
import { GlimpseCard } from '../components/GlimpseCard';
const LEADERBOARD_TABS = [
    { type: 'acm-overall', label: 'ACM Overall' },
    { type: 'leetcode', label: 'LeetCode' },
    { type: 'codeforces', label: 'Codeforces' },
    { type: 'codechef', label: 'CodeChef' },
    { type: 'acm-potd', label: 'ACM POTD' },
    { type: 'most-improved', label: 'Most Improved' },
];
const fmtNum = (val) => (val != null ? Math.round(val) : '—');
const RANK_AND_MEMBER_COLS = [
    {
        key: 'rank',
        label: 'Rank',
        className: 'font-num py-3 pr-4 text-xs font-bold text-cyan-400',
        render: (row) => (row.rank <= 3 ? (<span className="inline-flex items-center gap-1">
            <Trophy className={`h-3.5 w-3.5 ${row.rank === 1
                ? 'text-amber-400'
                : row.rank === 2
                    ? 'text-zinc-300'
                    : 'text-amber-600'}`}/>
            #{row.rank}
          </span>) : (`#${row.rank}`)),
    },
    {
        key: 'member',
        label: 'Member',
        className: 'py-3 pr-4',
        render: (row) => (<>
            <p className="font-medium text-zinc-100">{row.name}</p>
            <p className="text-xs text-zinc-500">
              {row.branch} · {row.academicYear}
            </p>
          </>),
    },
];
const PLATFORM_COLUMNS = {
    leetcode: [
        ...RANK_AND_MEMBER_COLS,
        {
            key: 'handle',
            label: 'Handle',
            className: 'py-3 pr-4 text-xs text-zinc-300',
            render: (row) => row.leetcodeHandle || '—',
        },
        {
            key: 'rating',
            label: 'Contest Rating',
            className: 'font-num py-3 pr-4 text-xs font-semibold text-amber-300',
            render: (row) => fmtNum(row.leetcodeRating),
        },
        {
            key: 'solved',
            label: 'Solved',
            className: 'font-num py-3 pr-4 text-xs text-zinc-100',
            render: (row) => row.leetcodeSolved ?? 0,
        },
        {
            key: 'split',
            label: 'Easy / Med / Hard',
            className: 'font-num py-3 pr-4 text-xs text-zinc-300',
            render: (row) => `${row.leetcodeEasy ?? 0} / ${row.leetcodeMedium ?? 0} / ${row.leetcodeHard ?? 0}`,
        },
        {
            key: 'contests',
            label: 'Contests',
            alignRight: true,
            className: 'font-num py-3 text-right text-xs text-zinc-300',
            render: (row) => row.leetcodeContests ?? 0,
        },
    ],
    codeforces: [
        ...RANK_AND_MEMBER_COLS,
        {
            key: 'handle',
            label: 'Handle',
            className: 'py-3 pr-4 text-xs text-zinc-300',
            render: (row) => row.codeforcesHandle || '—',
        },
        {
            key: 'rating',
            label: 'Rating',
            className: 'font-num py-3 pr-4 text-xs font-semibold text-cyan-300',
            render: (row) => fmtNum(row.codeforcesRating),
        },
        {
            key: 'maxRating',
            label: 'Max Rating',
            className: 'font-num py-3 pr-4 text-xs text-zinc-300',
            render: (row) => fmtNum(row.codeforcesMaxRating),
        },
        {
            key: 'title',
            label: 'Rank Title',
            className: 'py-3 pr-4 text-xs capitalize text-zinc-300',
            render: (row) => row.codeforcesRank || '—',
        },
        {
            key: 'solved',
            label: 'Solved',
            alignRight: true,
            className: 'font-num py-3 text-right text-xs text-zinc-100',
            render: (row) => row.codeforcesSolved ?? 0,
        },
    ],
    codechef: [
        ...RANK_AND_MEMBER_COLS,
        {
            key: 'handle',
            label: 'Handle',
            className: 'py-3 pr-4 text-xs text-zinc-300',
            render: (row) => row.codechefHandle || '—',
        },
        {
            key: 'rating',
            label: 'Rating',
            className: 'font-num py-3 pr-4 text-xs font-semibold text-emerald-300',
            render: (row) => fmtNum(row.codechefRating),
        },
        {
            key: 'highest',
            label: 'Highest Rating',
            className: 'font-num py-3 pr-4 text-xs text-zinc-300',
            render: (row) => fmtNum(row.codechefHighestRating),
        },
        {
            key: 'stars',
            label: 'Stars',
            className: 'py-3 pr-4 text-xs text-amber-300',
            render: (row) => row.codechefStars || '—',
        },
        {
            key: 'solved',
            label: 'Solved',
            alignRight: true,
            className: 'font-num py-3 text-right text-xs text-zinc-100',
            render: (row) => row.codechefSolved ?? 0,
        },
    ],
};
const OVERALL_COLUMNS = [
    ...RANK_AND_MEMBER_COLS,
    {
        key: 'mentor',
        label: 'Mentor',
        className: 'py-3 pr-4 text-xs text-zinc-400',
        render: (row) => row.mentorName ?? 'Unassigned',
    },
    {
        key: 'acmScore',
        label: 'ACM Score',
        className: 'font-num py-3 pr-4 text-sm font-bold text-emerald-400',
        render: (row) => row.acmScore.toFixed(1),
    },
    {
        key: 'components',
        label: 'P / C / D / A',
        className: 'font-num py-3 pr-4 text-[11px] text-zinc-400',
        render: (row) => `${Math.round(row.components.P)}/${Math.round(row.components.C)}/${Math.round(row.components.D)}/${Math.round(row.components.A)}`,
    },
    {
        key: 'lc',
        label: 'LC',
        className: 'font-num py-3 pr-4 text-xs text-amber-300',
        render: (row) => `${fmtNum(row.leetcodeRating)} (${row.leetcodeSolved})`,
    },
    {
        key: 'cf',
        label: 'CF',
        className: 'font-num py-3 pr-4 text-xs text-cyan-300',
        render: (row) => `${fmtNum(row.codeforcesRating)} (${row.codeforcesSolved})`,
    },
    {
        key: 'potds',
        label: 'POTDs',
        className: 'font-num py-3 pr-4 text-xs text-zinc-200',
        render: (row) => row.potdsVerified,
    },
    {
        key: 'streak',
        label: 'Streak',
        alignRight: true,
        className: 'font-num py-3 text-right text-xs text-amber-400',
        render: (row) => `${row.currentStreak}d`,
    },
];
export function getColumnsForLeaderboardType(type) {
    return PLATFORM_COLUMNS[type] ?? OVERALL_COLUMNS;
}
export function LeaderboardPage() {
    const [activeType, setActiveType] = useState('acm-overall');
    const [entries, setEntries] = useState([]);
    useEffect(() => {
        const params = new URLSearchParams({ type: activeType });
        apiRequest(`/leaderboard?${params.toString()}`).then((res) => setEntries(res.entries));
    }, [activeType]);
    const columns = getColumnsForLeaderboardType(activeType);
    return (<div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Club Leaderboards</h1>
          <p className="text-sm text-zinc-400">
            Normalized scoring: S = 0.35P + 0.25C + 0.25D + 0.15A (configurable by
            ACM Core).
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {LEADERBOARD_TABS.map((t) => (<button key={t.type} onClick={() => setActiveType(t.type)} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${activeType === t.type
                ? 'bg-cyan-500 text-zinc-950'
                : 'border border-zinc-800 bg-zinc-950/90 text-zinc-300 hover:border-zinc-700'}`}>
            {t.label}
          </button>))}
      </div>

      <GlimpseCard className="p-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
              <tr>
                {columns.map((col) => (<th key={col.key} className={col.alignRight ? 'pb-2.5 text-right' : 'pb-2.5 pr-4'}>
                    {col.label}
                  </th>))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {entries.map((row) => (<tr key={row.memberId} className="hover:bg-zinc-900/50">
                  {columns.map((col) => (<td key={col.key} className={col.className}>
                      {col.render(row)}
                    </td>))}
                </tr>))}
            </tbody>
          </table>
        </div>
      </GlimpseCard>
    </div>);
}
