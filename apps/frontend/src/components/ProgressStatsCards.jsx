import { useState } from 'react';
import { ChevronDown, Maximize2, Minimize2, Trophy } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';
import { PlatformLogo } from './PlatformLogo';
import { PLATFORM_GROUPS } from './PlatformHandlesPanel';

const PLATFORM_BY_KEY = Object.fromEntries(PLATFORM_GROUPS.flatMap((g) => g.platforms).map((p) => [p.key, p]));
// Rated platforms, as named in contest history, with their My Profiles key.
export const RATED_PLATFORMS = [
    { name: 'LeetCode', key: 'leetcode' },
    { name: 'CodeChef', key: 'codechef' },
    { name: 'Codeforces', key: 'codeforces' },
];

function CardTitle({ children, right }) {
    return (<div className="mb-4 flex items-start justify-between gap-2">
      <h3 className="text-sm font-bold text-[#1C252E]">{children}</h3>
      {right}
    </div>);
}

/* ------------------------------------------------------------------ */
/* Contests attended                                                   */
/* ------------------------------------------------------------------ */

export function contestCounts(contests, linkedKeys) {
    const rows = RATED_PLATFORMS.map((p) => ({
        ...p,
        count: (contests ?? []).filter((c) => c.platform === p.name).length,
    })).filter((r) => linkedKeys.has(r.key) || r.count > 0);
    return { rows, total: rows.reduce((n, r) => n + r.count, 0) };
}

export function ContestsAttendedCard({ contests, linkedKeys, delayMs = 0, menteeView = false }) {
    const { rows, total } = contestCounts(contests, linkedKeys);
    return (<GlimpseCard delayMs={delayMs} className="p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
        <div className="shrink-0 text-center sm:min-w-[7rem]">
          <p className="text-xs font-semibold text-[#637381]">Contests Attended</p>
          <p className="font-num mt-1 text-5xl font-black text-[#1C252E]">{total}</p>
        </div>
        <ul className="min-w-0 flex-1 space-y-1.5">
          {rows.length === 0 && (<li className="text-xs text-[#919EAB]">{menteeView ? 'No contest platform linked.' : 'Link a contest platform in My Profiles.'}</li>)}
          {rows.map((r) => (<li key={r.key} className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-1.5">
              <PlatformLogo platform={PLATFORM_BY_KEY[r.key]} size="sm"/>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#1C252E]">{r.name}</span>
              <span className="font-num shrink-0 text-sm font-bold text-[#1C252E]">{r.count}</span>
            </li>))}
        </ul>
      </div>
    </GlimpseCard>);
}

/* ------------------------------------------------------------------ */
/* Problems solved                                                     */
/* ------------------------------------------------------------------ */

const DIFFICULTY = [
    { key: 'easySolved', label: 'Easy', color: '#006FEE', text: 'text-[#0052CC]' },
    { key: 'mediumSolved', label: 'Medium', color: '#FFAB00', text: 'text-[#B76E00]' },
    { key: 'hardSolved', label: 'Hard', color: '#FF5630', text: 'text-[#B71D18]' },
];

/** Donut ring drawn with stroke dashes; `parts` = [{value, color}]. */
function Ring({ parts, label }) {
    const r = 42;
    const circ = 2 * Math.PI * r;
    const total = parts.reduce((n, p) => n + p.value, 0);
    let offset = 0;
    return (<div className="relative h-28 w-28 shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--minimals-chart-grid)" strokeWidth="9"/>
        {total > 0 &&
            parts.map((p, i) => {
                const len = (p.value / total) * circ;
                const el = (<circle key={i} cx="50" cy="50" r={r} fill="none" stroke={p.color} strokeWidth="9" strokeDasharray={`${len} ${circ - len}`} strokeDashoffset={-offset}/>);
                offset += len;
                return el;
            })}
      </svg>
      <span className="font-num absolute inset-0 flex items-center justify-center text-2xl font-black text-[#1C252E]">
        {label}
      </span>
    </div>);
}

function StatRow({ label, value, className }) {
    return (<li className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-1.5 text-sm">
      <span className={`font-semibold ${className}`}>{label}</span>
      <span className="font-num font-bold text-[#1C252E]">{value}</span>
    </li>);
}

export function ProblemsSolvedCard({ cpProfile, linkedKeys, delayMs = 0, menteeView = false }) {
    const lc = linkedKeys.has('leetcode') ? cpProfile?.leetcode : null;
    const cp = [
        { key: 'codechef', label: 'CodeChef', className: 'text-[#0052CC]', value: cpProfile?.codechef?.solvedCount },
        { key: 'codeforces', label: 'Codeforces', className: 'text-[#006C9C]', value: cpProfile?.codeforces?.solvedCount },
    ].filter((p) => linkedKeys.has(p.key) && p.value != null);
    const dsaTotal = lc ? DIFFICULTY.reduce((n, d) => n + (lc[d.key] ?? 0), 0) : 0;
    const cpTotal = cp.reduce((n, p) => n + p.value, 0);
    return (<GlimpseCard delayMs={delayMs} className="p-5">
      <CardTitle right={<span className="font-num text-xs font-medium text-[#637381]">Total {dsaTotal + cpTotal}</span>}>
        Problems Solved
      </CardTitle>

      <section>
        <p className="text-center text-sm font-bold text-[#1C252E]">DSA</p>
        <p className="mb-3 text-center text-[11px] text-[#919EAB]">Based on difficulty · LeetCode</p>
        {lc ? (<div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-4">
            <Ring label={dsaTotal} parts={DIFFICULTY.map((d) => ({ value: lc[d.key] ?? 0, color: d.color }))}/>
            <ul className="w-full flex-1 space-y-1.5">
              {DIFFICULTY.map((d) => (<StatRow key={d.key} label={d.label} value={lc[d.key] ?? 0} className={d.text}/>))}
            </ul>
          </div>) : (<p className="text-center text-xs text-[#919EAB]">{menteeView ? 'LeetCode is not linked or synced yet.' : 'Link LeetCode in My Profiles.'}</p>)}
      </section>

      <section className="mt-5 border-t border-slate-200/80 pt-4">
        <p className="mb-3 text-center text-sm font-bold text-[#1C252E]">Competitive Programming</p>
        {cp.length > 0 ? (<div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-4">
            <Ring label={cpTotal} parts={cp.map((p) => ({ value: p.value, color: p.key === 'codechef' ? '#006FEE' : '#00B8D9' }))}/>
            <ul className="w-full flex-1 space-y-1.5">
              {cp.map((p) => (<StatRow key={p.key} label={p.label} value={p.value} className={p.className}/>))}
            </ul>
          </div>) : (<p className="text-center text-xs text-[#919EAB]">{menteeView ? 'CodeChef and Codeforces are not linked or synced yet.' : 'Link CodeChef or Codeforces in My Profiles.'}</p>)}
      </section>
    </GlimpseCard>);
}

/* ------------------------------------------------------------------ */
/* Contest rankings                                                    */
/* ------------------------------------------------------------------ */

const maxOf = (...vals) => {
    const nums = vals.filter((v) => typeof v === 'number' && Number.isFinite(v));
    return nums.length ? Math.max(...nums) : null;
};

export function contestRankings(cpProfile, contests, linkedKeys) {
    const peak = (name) => maxOf(...(contests ?? []).filter((c) => c.platform === name).map((c) => c.ratingAfter));
    const lc = cpProfile?.leetcode;
    const cc = cpProfile?.codechef;
    const cf = cpProfile?.codeforces;
    const lcRating = lc?.contestRating ?? null;
    const ccRating = cc?.rating ?? null;
    return [
        { key: 'leetcode', name: 'LeetCode', rating: lcRating, max: maxOf(lcRating, peak('LeetCode')) },
        { key: 'codechef', name: 'CodeChef', rating: ccRating, max: maxOf(ccRating, cc?.highestRating, peak('CodeChef')), stars: cc?.stars },
        { key: 'codeforces', name: 'Codeforces', rating: cf?.rating ?? null, max: maxOf(cf?.rating, cf?.maxRating, peak('Codeforces')), rank: cf?.rank },
    ].filter((r) => linkedKeys.has(r.key));
}

function leetcodeTitle(rating) {
    if (rating >= 2200)
        return { text: 'Guardian', cls: 'text-[#B71D18]' };
    if (rating >= 1850)
        return { text: 'Knight', cls: 'text-[#006C9C]' };
    return null;
}
const CF_RANK_COLOR = [
    [/legendary|international grandmaster|^grandmaster/i, 'text-[#B71D18]'],
    [/international master|^master/i, 'text-[#B76E00]'],
    [/candidate master/i, 'text-[#5119B7]'],
    [/expert/i, 'text-blue-700'],
    [/specialist/i, 'text-[#006C9C]'],
    [/pupil/i, 'text-[#0052CC]'],
];

function RankBadge({ row }) {
    if (row.key === 'leetcode') {
        const t = row.rating != null ? leetcodeTitle(row.rating) : null;
        return (<span className={`text-sm font-bold ${t ? t.cls : 'text-[#919EAB]'}`}>{t ? t.text : 'Unranked'}</span>);
    }
    if (row.key === 'codechef') {
        const n = parseInt(row.stars, 10) || 0;
        return (<span className="flex gap-0.5" aria-label={`${n} star`}>
        {Array.from({ length: Math.max(n, 1) }, (_, i) => (<span key={i} className={`flex h-5 w-5 items-center justify-center rounded-sm text-[11px] ${n ? 'bg-[#006FEE] text-white' : 'bg-slate-200 text-[#637381]'}`}>
            ★
          </span>))}
      </span>);
    }
    const cls = CF_RANK_COLOR.find(([re]) => re.test(row.rank ?? ''))?.[1] ?? 'text-[#637381]';
    return <span className={`text-lg font-bold capitalize ${cls}`}>{row.rank ?? 'Unrated'}</span>;
}

export function ContestRankingsCard({ cpProfile, contests, linkedKeys, delayMs = 0, menteeView = false }) {
    const rows = contestRankings(cpProfile, contests, linkedKeys);
    return (<GlimpseCard delayMs={delayMs} className="p-5">
      <CardTitle>Contest Rankings</CardTitle>
      {rows.length === 0 && (<p className="text-xs text-[#919EAB]">{menteeView ? 'No rated platform linked.' : 'Link a rated platform in My Profiles.'}</p>)}
      <ul className="divide-y divide-slate-200/80">
        {rows.map((r) => (<li key={r.key} className="py-3 first:pt-0 last:pb-0">
            <p className="text-center text-[11px] font-bold uppercase tracking-wider text-[#637381]">{r.name}</p>
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <RankBadge row={r}/>
              <div className="text-right">
                <p className="font-num text-3xl font-black text-[#1C252E]">{r.rating ?? '—'}</p>
                <p className="font-num text-[11px] text-[#637381]">(max : {r.max ?? '—'})</p>
              </div>
            </div>
          </li>))}
      </ul>
    </GlimpseCard>);
}

/* ------------------------------------------------------------------ */
/* DSA topic analysis                                                  */
/* ------------------------------------------------------------------ */

// LeetCode tags and Codeforces tags folded into one set of topic names.
const TOPIC_ALIASES = {
    array: 'Arrays', arrays: 'Arrays',
    string: 'String', strings: 'String',
    'hash table': 'HashMap and Set', hashing: 'HashMap and Set', 'hash function': 'HashMap and Set',
    math: 'Math', 'number theory': 'Number Theory',
    tree: 'Trees', trees: 'Trees', 'binary tree': 'Trees', 'binary search tree': 'Trees',
    sorting: 'Sorting', sortings: 'Sorting',
    'depth-first search': 'DFS', 'dfs and similar': 'DFS',
    'breadth-first search': 'BFS',
    'dynamic programming': 'Dynamic Programming', dp: 'Dynamic Programming',
    'linked list': 'Linked Lists',
    'two pointers': 'Two Pointers',
    greedy: 'Greedy',
    'binary search': 'Binary Search',
    graph: 'Graphs', graphs: 'Graphs', 'shortest paths': 'Graphs',
    'bit manipulation': 'Bit Manipulation', bitmasks: 'Bit Manipulation',
    stack: 'Stack', queue: 'Queue',
    'heap (priority queue)': 'Heap', 'prefix sum': 'Prefix Sum',
    'sliding window': 'Sliding Window', recursion: 'Recursion', backtracking: 'Backtracking',
    'constructive algorithms': 'Constructive', implementation: 'Implementation', 'brute force': 'Brute Force',
    'data structures': 'Data Structures', combinatorics: 'Combinatorics',
};

/** Merge [tag, count] pairs under one name per topic, most solved first. */
export function mergeTopics(entries) {
    const totals = {};
    for (const [tag, count] of entries) {
        // Codeforces marks special contests with tags like "*special".
        if (tag.startsWith('*'))
            continue;
        const name = TOPIC_ALIASES[tag.toLowerCase()] ?? tag.replace(/\b\w/g, (c) => c.toUpperCase());
        totals[name] = (totals[name] ?? 0) + (Number(count) || 0);
    }
    return Object.entries(totals)
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([name, count]) => ({ name, count }));
}

export function topicTotals(cpProfile, linkedKeys) {
    return mergeTopics(['leetcode', 'codeforces']
        .filter((key) => linkedKeys.has(key))
        .flatMap((key) => Object.entries(cpProfile?.[key]?.topics ?? {})));
}

const BAR_SHADES = ['bg-[#0052CC]', 'bg-[#006FEE]', 'bg-[#00B8D9]'];

export function TopicAnalysisCard({ cpProfile, linkedKeys, delayMs = 0 }) {
    const [showAll, setShowAll] = useState(false);
    const topics = topicTotals(cpProfile, linkedKeys);
    const shown = showAll ? topics : topics.slice(0, 10);
    const max = topics[0]?.count ?? 1;
    return (<GlimpseCard delayMs={delayMs} className="p-5">
      <CardTitle right={<span className="text-[11px] text-[#637381]">LeetCode + Codeforces tags</span>}>
        DSA Topic Analysis
      </CardTitle>
      {topics.length === 0 ? (<p className="text-xs text-[#919EAB]">Sync LeetCode or Codeforces to see your topics.</p>) : (<ul className="space-y-1.5">
          {shown.map((t, i) => (<li key={t.name} className="grid grid-cols-[8.5rem_1fr] items-center gap-3 text-xs">
              <span className="truncate text-right font-medium text-[#637381]" title={t.name}>{t.name}</span>
              <span className="relative h-5 overflow-hidden rounded-sm bg-[#F4F6F8]">
                <span className={`absolute inset-y-0 left-0 flex min-w-[2rem] items-center justify-center rounded-sm text-[11px] font-bold text-white ${BAR_SHADES[i % BAR_SHADES.length]}`} style={{ width: `${(t.count / max) * 100}%` }}>
                  <span className="font-num">{t.count}</span>
                </span>
              </span>
            </li>))}
        </ul>)}
      {topics.length > 10 && (<button type="button" onClick={() => setShowAll((v) => !v)} aria-label={showAll ? 'Show fewer topics' : 'Show all topics'} className="mx-auto mt-3 flex items-center gap-1 text-[11px] font-semibold text-[#637381] hover:text-[#1C252E]">
          {showAll ? 'Show less' : `Show all ${topics.length}`}
          <ChevronDown className={`h-4 w-4 transition-transform ${showAll ? 'rotate-180' : ''}`}/>
        </button>)}
    </GlimpseCard>);
}

/* ------------------------------------------------------------------ */
/* Awards (platform badges)                                            */
/* ------------------------------------------------------------------ */

export function collectBadges(cpProfile, linkedKeys) {
    const out = [];
    for (const [key, platform] of [['leetcode', 'LeetCode'], ['codechef', 'CodeChef']]) {
        if (!linkedKeys.has(key))
            continue;
        for (const b of cpProfile?.[key]?.badges ?? [])
            out.push({ ...b, platform, uid: `${key}:${b.id}` });
    }
    return out;
}

function BadgeIcon({ badge, size }) {
    const [failed, setFailed] = useState(false);
    if (!badge.icon || failed) {
        return (<span className={`flex items-center justify-center rounded-full bg-[#FFAB00]/15 text-[#B76E00] ${size}`}>
        <Trophy className="h-1/2 w-1/2"/>
      </span>);
    }
    return (<img src={badge.icon} alt={badge.name} loading="lazy" onError={() => setFailed(true)} className={`object-contain ${size}`}/>);
}

export function AwardsCard({ cpProfile, linkedKeys, delayMs = 0 }) {
    const [expanded, setExpanded] = useState(false);
    const badges = collectBadges(cpProfile, linkedKeys);
    return (<GlimpseCard delayMs={delayMs} className="p-5">
      <CardTitle right={badges.length > 0 && (<button type="button" onClick={() => setExpanded((v) => !v)} aria-label={expanded ? 'Collapse awards' : 'Expand awards'} className="rounded-lg p-1 text-[#637381] hover:bg-slate-100 hover:text-[#1C252E]">
            {expanded ? <Minimize2 className="h-4 w-4"/> : <Maximize2 className="h-4 w-4"/>}
          </button>)}>
        Awards
        <span className="font-num block text-xs font-normal text-[#637381]">{badges.length}</span>
      </CardTitle>
      {badges.length === 0 ? (<p className="text-xs text-[#919EAB]">
          No badges yet. LeetCode and CodeChef badges appear here after a sync.
        </p>) : expanded ? (<ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {badges.map((b) => (<li key={b.uid} className="flex flex-col items-center rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-3 text-center">
              <BadgeIcon badge={b} size="h-16 w-16"/>
              <span className="mt-2 text-xs font-semibold text-[#1C252E]">{b.name}</span>
              <span className="text-[10px] text-[#637381]">
                {b.platform}
                {b.date ? ` · ${b.date}` : ''}
              </span>
              {b.description && <span className="mt-0.5 text-[10px] text-[#919EAB]">{b.description}</span>}
            </li>))}
        </ul>) : (<ul className="flex flex-wrap items-center justify-center gap-4">
          {badges.map((b) => (<li key={b.uid} title={`${b.name} · ${b.platform}`}>
              <BadgeIcon badge={b} size="h-16 w-16"/>
            </li>))}
        </ul>)}
    </GlimpseCard>);
}
