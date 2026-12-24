import { useEffect, useState } from 'react';
import { Info, Trophy, X } from 'lucide-react';
import { apiRequest } from '../services/api';
import { GlimpseCard } from '../components/GlimpseCard';
const LEADERBOARD_TABS = [
    { type: 'acm-overall', label: 'ACM Overall' },
    { type: 'leetcode', label: 'LeetCode' },
    { type: 'codeforces', label: 'Codeforces' },
    { type: 'codechef', label: 'CodeChef' },
    { type: 'acm-potd', label: 'ACM POTD' },
];
const PLATFORM_RANK_OPTIONS = [
    { value: 'rating', label: 'Rating' },
    { value: 'solved', label: 'Questions Solved' },
];
export const YEAR_FILTER_OPTIONS = [
    { value: 'all', label: 'All Years' },
    { value: '1st', label: '1st Years' },
    { value: '2nd', label: '2nd Years' },
    { value: '3rd', label: '3rd Years' },
    { value: '4th', label: '4th Years' },
];
// Core: every year. Mentors: 1st and 2nd years, together or one at a time.
// Mentees: their own year only (the server picks it). The server enforces the same rules.
export function getYearFilterOptionsForRole(role) {
    if (role === 'mentor') {
        return [
            { value: 'all', label: '1st + 2nd Years' },
            { value: '1st', label: '1st Years' },
            { value: '2nd', label: '2nd Years' },
        ];
    }
    if (role === 'member') {
        return [{ value: 'all', label: 'My Year' }];
    }
    return YEAR_FILTER_OPTIONS;
}
export function findMyRank(rows, userId) {
    if (!userId) {
        return null;
    }
    const mine = rows.find((r) => r.memberId === userId);
    return mine ? mine.rank : null;
}
export function isPlatformLeaderboardType(type) {
    return type === 'leetcode' || type === 'codeforces' || type === 'codechef';
}
const fmtNum = (val) => (val != null ? Math.round(val) : '—');
// Mentors and Core users are ranked too; their row says so instead of naming a mentor.
const STAFF_LABELS = { mentor: 'Mentor', core: 'Core' };
const RANK_AND_MEMBER_COLS = [
    {
        key: 'rank',
        label: 'Rank',
        className: 'font-num py-3 pr-4 text-xs font-bold text-[#0052CC]',
        render: (row) => (row.rank <= 3 ? (<span className="inline-flex items-center gap-1">
            <Trophy className={`h-3.5 w-3.5 ${row.rank === 1
                ? 'text-[#FFAB00]'
                : row.rank === 2
                    ? 'text-slate-400'
                    : 'text-amber-700 dark:text-amber-400'}`}/>
            #{row.rank}
          </span>) : (`#${row.rank}`)),
    },
    {
        key: 'member',
        label: 'Member',
        className: 'py-3 pr-4',
        render: (row) => (<>
            <p className="font-medium text-[#1C252E]">{row.name}</p>
            <p className="text-xs text-[#637381]">
              {[
                row.branch,
                STAFF_LABELS[row.role],
                row.yearOfStudy ? `${row.yearOfStudy} Year` : STAFF_LABELS[row.role] ? null : row.academicYear,
            ].filter(Boolean).join(' · ')}
            </p>
          </>),
    },
];
const MENTOR_COL = {
    key: 'mentor',
    label: 'Mentor',
    className: 'py-3 pr-4 text-xs text-[#637381]',
    render: (row) => (STAFF_LABELS[row.role] ? '—' : row.mentorName ?? 'Unassigned'),
};
const PLATFORM_COLUMNS = {
    leetcode: [
        ...RANK_AND_MEMBER_COLS,
        {
            key: 'handle',
            label: 'Handle',
            coreOnly: true,
            className: 'py-3 pr-4 text-xs text-[#637381]',
            render: (row) => row.leetcodeHandle || '—',
        },
        {
            key: 'rating',
            metric: 'rating',
            label: 'Contest Rating',
            className: 'font-num py-3 pr-4 text-xs font-semibold text-[#B76E00]',
            render: (row) => fmtNum(row.leetcodeRating),
        },
        {
            key: 'solved',
            metric: 'solved',
            label: 'Solved',
            className: 'font-num py-3 pr-4 text-xs font-medium text-[#1C252E]',
            render: (row) => row.leetcodeSolved ?? 0,
        },
        {
            key: 'split',
            label: 'Easy / Med / Hard',
            className: 'font-num py-3 pr-4 text-xs text-[#637381]',
            render: (row) => `${row.leetcodeEasy ?? 0} / ${row.leetcodeMedium ?? 0} / ${row.leetcodeHard ?? 0}`,
        },
        {
            key: 'contests',
            label: 'Contests',
            alignRight: true,
            className: 'font-num py-3 text-right text-xs text-[#637381]',
            render: (row) => row.leetcodeContests ?? 0,
        },
    ],
    codeforces: [
        ...RANK_AND_MEMBER_COLS,
        {
            key: 'handle',
            label: 'Handle',
            coreOnly: true,
            className: 'py-3 pr-4 text-xs text-[#637381]',
            render: (row) => row.codeforcesHandle || '—',
        },
        {
            key: 'rating',
            metric: 'rating',
            label: 'Rating',
            className: 'font-num py-3 pr-4 text-xs font-semibold text-[#006C9C]',
            render: (row) => fmtNum(row.codeforcesRating),
        },
        {
            key: 'maxRating',
            label: 'Max Rating',
            className: 'font-num py-3 pr-4 text-xs text-[#637381]',
            render: (row) => fmtNum(row.codeforcesMaxRating),
        },
        {
            key: 'title',
            label: 'Rank Title',
            className: 'py-3 pr-4 text-xs capitalize text-[#637381]',
            render: (row) => row.codeforcesRank || '—',
        },
        {
            key: 'solved',
            metric: 'solved',
            label: 'Solved',
            alignRight: true,
            className: 'font-num py-3 text-right text-xs font-medium text-[#1C252E]',
            render: (row) => row.codeforcesSolved ?? 0,
        },
    ],
    codechef: [
        ...RANK_AND_MEMBER_COLS,
        {
            key: 'handle',
            label: 'Handle',
            coreOnly: true,
            className: 'py-3 pr-4 text-xs text-[#637381]',
            render: (row) => row.codechefHandle || '—',
        },
        {
            key: 'rating',
            metric: 'rating',
            label: 'Rating',
            className: 'font-num py-3 pr-4 text-xs font-semibold text-[#0052CC]',
            render: (row) => fmtNum(row.codechefRating),
        },
        {
            key: 'highest',
            label: 'Highest Rating',
            className: 'font-num py-3 pr-4 text-xs text-[#637381]',
            render: (row) => fmtNum(row.codechefHighestRating),
        },
        {
            key: 'stars',
            label: 'Stars',
            className: 'py-3 pr-4 text-xs font-medium text-[#B76E00]',
            render: (row) => row.codechefStars || '—',
        },
        {
            key: 'solved',
            metric: 'solved',
            label: 'Solved',
            alignRight: true,
            className: 'font-num py-3 text-right text-xs font-medium text-[#1C252E]',
            render: (row) => row.codechefSolved ?? 0,
        },
    ],
    'acm-potd': [
        ...RANK_AND_MEMBER_COLS,
        MENTOR_COL,
        {
            key: 'potds',
            label: 'POTDs Solved',
            className: 'font-num py-3 pr-4 text-xs font-semibold text-[#1C252E]',
            render: (row) => row.potdsVerified ?? 0,
        },
        {
            key: 'potdStreak',
            label: 'POTD Streak',
            alignRight: true,
            className: 'font-num py-3 text-right text-xs font-semibold text-[#B76E00]',
            render: (row) => `${row.potdStreak ?? 0}d`,
        },
    ],
};
const OVERALL_COLUMNS = [
    ...RANK_AND_MEMBER_COLS,
    MENTOR_COL,
    {
        key: 'acmScore',
        label: 'ACM Score',
        className: 'font-num py-3 pr-4 text-sm font-bold text-[#0052CC]',
        render: (row) => row.acmScore.toFixed(1),
    },
    {
        key: 'components',
        label: 'P / C / D / A',
        className: 'font-num py-3 pr-4 text-[11px] text-[#637381]',
        render: (row) => {
            const a = row.components.A == null ? '—' : Math.round(row.components.A);
            return `${Math.round(row.components.P)}/${Math.round(row.components.C)}/${Math.round(row.components.D)}/${a}`;
        },
    },
    {
        key: 'overallStreak',
        label: 'Overall Streak',
        alignRight: true,
        className: 'font-num py-3 text-right text-xs font-semibold text-[#B76E00]',
        render: (row) => `${row.overallStreak ?? row.currentStreak ?? 0}d`,
    },
];
// Platform handles (usernames) are shown to Core only.
export function getColumnsForLeaderboardType(type, role) {
    const cols = PLATFORM_COLUMNS[type] ?? OVERALL_COLUMNS;
    return role === 'core' ? cols : cols.filter((c) => !c.coreOnly);
}
const OVERALL_SCORE_BREAKDOWN = [
    {
        code: 'P',
        title: 'Problem Solving (35%)',
        detail: 'Difficulty-weighted solves across LeetCode (Easy ×1, Med ×2, Hard ×3.5), Codeforces (×1.8), and CodeChef (×1.4) plus recent snapshot growth, scaled against the club top solver.',
    },
    {
        code: 'C',
        title: 'Contest Performance (25%)',
        detail: 'Highest normalized rating across LeetCode, Codeforces, and CodeChef plus contest attendance bonus, scaled against the club ceiling.',
    },
    {
        code: 'D',
        title: 'Daily Consistency (25%)',
        detail: 'Active coding habit scored directly as min(100, currentStreak × 2.5 + activeDays × 0.45).',
    },
    {
        code: 'A',
        title: 'ACM POTD Participation (15%, members only)',
        detail: 'Share of published club POTDs solved (Verified = 1.0, Late = 0.5), capped at 100. Applies to member rows; Mentors and Core are exempt because the POTD track is a 1st-year member duty.',
    },
];
// Mentors and Core are ranked without the POTD component: rating carries the
// most weight, then solved volume, then consistency/streak.
const STAFF_SCORE_FORMULA = 'Staff S = 0.5C + 0.3P + 0.2D';
export function LeaderboardPage({ userRole = 'core', currentUserId }) {
    const yearOptions = getYearFilterOptionsForRole(userRole);
    const [activeType, setActiveType] = useState('acm-overall');
    const [rankBy, setRankBy] = useState('rating');
    const [yearFilter, setYearFilter] = useState(yearOptions[0].value);
    const [entries, setEntries] = useState([]);
    const [shownYear, setShownYear] = useState(null);
    const [loadError, setLoadError] = useState(null);
    const [scoreInfoOpen, setScoreInfoOpen] = useState(false);
    const isPlatformTab = isPlatformLeaderboardType(activeType);
    const isOverallTab = activeType === 'acm-overall';
    const effectiveYearFilter = yearFilter;
    const myRank = findMyRank(entries, currentUserId);
    useEffect(() => {
        if (!isOverallTab) {
            setScoreInfoOpen(false);
        }
    }, [isOverallTab]);
    useEffect(() => {
        if (!scoreInfoOpen)
            return;
        const onKey = (e) => {
            if (e.key === 'Escape')
                setScoreInfoOpen(false);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [scoreInfoOpen]);
    useEffect(() => {
        let cancelled = false;
        setLoadError(null);
        const params = new URLSearchParams({ type: activeType });
        if (isPlatformTab) {
            params.set('sortBy', rankBy);
        }
        if (effectiveYearFilter !== 'all') {
            params.set('year', effectiveYearFilter);
        }
        apiRequest(`/leaderboard?${params.toString()}`)
            .then((res) => {
            if (!cancelled) {
                setEntries(res.entries ?? []);
                setShownYear(res.year ?? null);
            }
        })
            .catch((err) => {
            if (!cancelled) {
                setEntries([]);
                setLoadError(err instanceof Error ? err.message : 'Failed to load leaderboard');
            }
        });
        return () => {
            cancelled = true;
        };
    }, [activeType, rankBy, effectiveYearFilter, isPlatformTab]);
    const columns = getColumnsForLeaderboardType(activeType, userRole);
    return (<div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-[#1C252E]">Club Leaderboards</h1>
          {isOverallTab && (<button type="button" onClick={() => setScoreInfoOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#0052CC] transition hover:border-[#006FEE]/40 hover:bg-[#006FEE]/10">
              <Info className="h-3.5 w-3.5"/>
              How ACM Score is calculated
            </button>)}
        </div>
      </div>

      {isOverallTab && scoreInfoOpen && (<div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C252E]/45 p-4 backdrop-blur-xs" onClick={() => setScoreInfoOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="acm-score-info-title" className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_0_2px_0_rgba(145,158,171,0.24),0_20px_40px_-4px_rgba(145,158,171,0.24)]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 id="acm-score-info-title" className="text-base font-semibold text-[#1C252E]">
                  How ACM Score Is Calculated
                </h2>
                <p className="font-num mt-1 text-xs font-semibold text-[#0052CC]">
                  Members: S = 0.35P + 0.25C + 0.25D + 0.15A
                </p>
                <p className="font-num mt-1 text-xs font-semibold text-[#B76E00]">
                  Mentors / Core: {STAFF_SCORE_FORMULA} (no POTD)
                </p>
              </div>
              <button type="button" aria-label="Close score calculation info" onClick={() => setScoreInfoOpen(false)} className="rounded-lg p-1 text-[#637381] hover:bg-[#F4F6F8] hover:text-[#1C252E]">
                <X className="h-4 w-4"/>
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {OVERALL_SCORE_BREAKDOWN.map((item) => (<div key={item.code} className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-3">
                  <div className="flex items-center gap-2">
                    <span className="font-num inline-flex h-5 w-5 items-center justify-center rounded bg-[#006FEE]/15 text-[11px] font-bold text-[#0052CC]">
                      {item.code}
                    </span>
                    <p className="text-xs font-semibold text-[#1C252E]">
                      {item.title}
                    </p>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#637381]">
                    {item.detail}
                  </p>
                </div>))}
            </div>

            <p className="mt-4 text-[11px] text-[#919EAB]">
              Each component is scaled 0–100, and weights are configurable by ACM Core.
            </p>
          </div>
        </div>)}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {LEADERBOARD_TABS.map((t) => (<button key={t.type} onClick={() => setActiveType(t.type)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${activeType === t.type
                ? 'bg-[#1C252E] text-white'
                : 'border border-slate-200 bg-white text-[#637381] hover:border-slate-300 hover:text-[#1C252E]'}`}>
              {t.label}
            </button>))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {myRank !== null && (<span className="rounded-lg bg-[#006FEE]/10 px-3 py-1.5 text-xs font-semibold text-[#0052CC]">
              Your rank: <span className="font-num">#{myRank}</span>
            </span>)}
          {yearOptions.length === 1 ? (<div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#637381]">
              <span>Year</span>
              <span className="font-semibold text-[#0052CC]">{shownYear ? `${shownYear} Years` : yearOptions[0].label}</span>
            </div>) : (<div role="group" aria-label="Filter by year" className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
              {yearOptions.map((opt) => (<button key={opt.value} type="button" aria-pressed={yearFilter === opt.value} onClick={() => setYearFilter(opt.value)} className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${yearFilter === opt.value
                    ? 'bg-[#006FEE] text-white'
                    : 'text-[#637381] hover:bg-[#F4F6F8] hover:text-[#1C252E]'}`}>{opt.label}</button>))}
            </div>)}

          {isPlatformTab && (<label className="flex items-center gap-2 text-xs text-[#637381]">
              <span>Rank by</span>
              <select aria-label="Rank platform leaderboard by" value={rankBy} onChange={(e) => setRankBy(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                {PLATFORM_RANK_OPTIONS.map((opt) => (<option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>))}
              </select>
            </label>)}
        </div>
      </div>

      {loadError && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
          {loadError}
        </div>)}

      <GlimpseCard className="p-4">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-[#637381]">
              <tr>
                {columns.map((col) => (<th key={col.key} className={`${col.alignRight ? 'pb-2.5 text-right' : 'pb-2.5 pr-4'} ${isPlatformTab && col.metric === rankBy ? 'font-bold text-[#0052CC]' : ''}`}>
                    {col.label}
                  </th>))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {entries.length === 0 ? (<tr>
                  <td colSpan={columns.length} className="py-8 text-center text-xs text-[#919EAB]">
                    No members found for the selected year filter.
                  </td>
                </tr>) : (entries.map((row) => (<tr key={row.memberId} className={row.memberId === currentUserId ? 'bg-[#006FEE]/10' : 'hover:bg-[#F9FAFB]'}>
                    {columns.map((col) => {
                    const activeMetricClass = isPlatformTab && col.metric === rankBy
                        ? 'font-semibold text-[#0052CC]'
                        : '';
                    return (<td key={col.key} className={`${col.className} ${activeMetricClass}`}>
                          {col.render(row)}
                        </td>);
                })}
                  </tr>)))}
            </tbody>
          </table>
        </div>
      </GlimpseCard>
    </div>);
}
