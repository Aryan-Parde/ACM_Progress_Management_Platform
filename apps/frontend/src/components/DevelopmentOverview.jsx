import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronsRight, CircleDot, GitCommitHorizontal, GitPullRequest, Info, Star } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';

/**
 * Development view: GitHub contributions, languages and repo stats, shown in
 * place of the problem-solving heatmap when "Development" is picked.
 * Data comes from the member's linked GitHub handle at their last Sync.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86_400_000;
const SWATCHES = ['bg-slate-200/80', 'bg-[#BFDBFE]', 'bg-[#60A5FA]', 'bg-[#006FEE]', 'bg-[#0052CC]'];
const LANGUAGE_COLORS = {
    JavaScript: '#F1E05A',
    TypeScript: '#3178C6',
    Python: '#3572A5',
    Java: '#B07219',
    'C++': '#F34B7D',
    C: '#555555',
    'C#': '#178600',
    Go: '#00ADD8',
    Rust: '#DEA584',
    Kotlin: '#A97BFF',
    Swift: '#F05138',
    Dart: '#00B4AB',
    PHP: '#4F5D95',
    Ruby: '#701516',
    HTML: '#E34C26',
    CSS: '#663399',
    SCSS: '#C6538C',
    Shell: '#89E051',
    'Jupyter Notebook': '#DA5B0B',
    Vue: '#41B883',
    R: '#198CE7',
    Solidity: '#AA6746',
};
const FALLBACK_COLORS = ['#8E33FF', '#00B8D9', '#FFAB00', '#FF5630', '#22C55E', '#637381'];

const dayIndex = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
const dateFromIndex = (idx) => new Date(idx * DAY_MS).toISOString().slice(0, 10);
const todayIso = () => new Date().toISOString().slice(0, 10);

function swatchFor(count) {
    if (count <= 0)
        return SWATCHES[0];
    if (count <= 2)
        return SWATCHES[1];
    if (count <= 5)
        return SWATCHES[2];
    if (count <= 9)
        return SWATCHES[3];
    return SWATCHES[4];
}
function formatLongDate(date) {
    const d = new Date(`${date}T00:00:00Z`);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function languageColor(name, i) {
    return LANGUAGE_COLORS[name] ?? FALLBACK_COLORS[i % FALLBACK_COLORS.length];
}

/** GitHub stats only when they were synced for the handle linked on My Profiles. */
export function linkedGithub(platforms, cpProfile) {
    const handle = String(platforms?.github ?? '').trim().toLowerCase();
    const stats = cpProfile?.github;
    if (!handle || !stats || String(stats.username ?? '').trim().toLowerCase() !== handle)
        return null;
    return stats;
}

/**
 * Totals for one period: "current" is the 365 days ending `today`, otherwise a
 * calendar year. The current streak always counts back from today (or
 * yesterday, so a streak isn't lost before today's first contribution).
 */
export function devRangeStats(calendar, range, today = todayIso()) {
    const cal = calendar ?? {};
    const todayIdx = dayIndex(today);
    const active = Object.entries(cal)
        .filter(([, c]) => c > 0)
        .map(([d]) => dayIndex(d))
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
    const activeSet = new Set(active);
    const [startIdx, endIdx] = range === 'current'
        ? [todayIdx - 364, todayIdx]
        : [dayIndex(`${range}-01-01`), Math.min(dayIndex(`${range}-12-31`), todayIdx)];
    const inRange = active.filter((i) => i >= startIdx && i <= endIdx);
    let maxStreak = 0;
    let run = 0;
    let prev = null;
    for (const idx of inRange) {
        run = prev !== null && idx === prev + 1 ? run + 1 : 1;
        maxStreak = Math.max(maxStreak, run);
        prev = idx;
    }
    let currentStreak = 0;
    for (let c = activeSet.has(todayIdx) ? todayIdx : todayIdx - 1; activeSet.has(c); c--)
        currentStreak++;
    const years = [...new Set(active.map((i) => Number(dateFromIndex(i).slice(0, 4))))].sort((a, b) => b - a);
    return {
        startIdx,
        endIdx,
        contributions: inRange.reduce((sum, i) => sum + cal[dateFromIndex(i)], 0),
        activeDays: inRange.length,
        maxStreak,
        currentStreak,
        years,
    };
}

export function ActivityViewSwitch({ value, onChange }) {
    const options = [
        { value: 'coding', label: 'Problem Solving' },
        { value: 'development', label: 'Development' },
    ];
    return (<div role="group" aria-label="Activity view" className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
      {options.map((opt) => (<button key={opt.value} type="button" aria-pressed={value === opt.value} onClick={() => onChange(opt.value)} className={`rounded-md px-3 py-1 text-xs font-semibold transition ${value === opt.value
                ? 'bg-[#1C252E] text-white'
                : 'text-[#637381] hover:bg-[#F4F6F8] hover:text-[#1C252E]'}`}>{opt.label}</button>))}
    </div>);
}

function InfoTip({ text }) {
    return (<span title={text} className="text-[#919EAB] transition hover:text-[#1C252E]">
      <Info className="h-4 w-4"/>
    </span>);
}
function BigNumberCard({ label, value, hint, sub }) {
    return (<GlimpseCard wrapperClassName="h-full" className="flex h-full flex-col p-4">
      <div className="flex justify-end">
        <InfoTip text={hint}/>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center pb-2 text-center">
        <p className="text-sm font-semibold text-[#637381]">{label}</p>
        <p className="font-num mt-1 text-4xl font-extrabold text-[#1C252E]">{value}</p>
        {sub && <p className="mt-2 text-[11px] text-[#919EAB]">{sub}</p>}
      </div>
    </GlimpseCard>);
}
function Notice({ children }) {
    return (<GlimpseCard className="p-6 text-center text-sm text-[#637381]">{children}</GlimpseCard>);
}

function ContributionHeatmap({ calendar }) {
    const [range, setRange] = useState('current');
    const [hover, setHover] = useState(null);
    const scrollRef = useRef(null);
    const stats = useMemo(() => devRangeStats(calendar, range), [calendar, range]);
    const months = useMemo(() => {
        const out = [];
        for (let i = stats.startIdx; i <= stats.endIdx; i++) {
            const date = dateFromIndex(i);
            const d = new Date(`${date}T00:00:00Z`);
            const ym = date.slice(0, 7);
            let block = out[out.length - 1];
            if (!block || block.ym !== ym) {
                block = { ym, label: MONTHS[d.getUTCMonth()], lead: d.getUTCDay(), days: [] };
                out.push(block);
            }
            block.days.push({ date, count: calendar?.[date] ?? 0 });
        }
        return out;
    }, [calendar, stats.startIdx, stats.endIdx]);
    useEffect(() => {
        const el = scrollRef.current;
        if (el)
            el.scrollLeft = range === 'current' ? el.scrollWidth : 0;
    }, [range, months.length]);
    return (<GlimpseCard wrapperClassName="h-full md:col-span-2 xl:col-span-1" className="h-full p-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#637381]">
        <span>
          Contributions <strong className="font-num text-sm text-[#1C252E]">{stats.contributions}</strong>
        </span>
        <span>
          Max.Streak <strong className="font-num text-sm text-[#1C252E]">{stats.maxStreak}</strong>
        </span>
        <span>
          Current.Streak <strong className="font-num text-sm text-[#1C252E]">{stats.currentStreak}</strong>
        </span>
        <div className="ml-auto flex items-center gap-2">
          <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Contribution period" className="rounded-lg border border-slate-200 bg-[#F9FAFB] px-2.5 py-1 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
            <option value="current">Current</option>
            {stats.years.map((y) => (<option key={y} value={String(y)}>{y}</option>))}
          </select>
          <button type="button" onClick={() => scrollRef.current?.scrollTo({ left: scrollRef.current.scrollWidth, behavior: 'smooth' })} aria-label="Scroll to latest" className="rounded p-1 text-[#637381] transition hover:bg-slate-100 hover:text-[#1C252E]">
            <ChevronsRight className="h-4 w-4"/>
          </button>
          <InfoTip text="Daily GitHub contributions (commits, PRs, issues, reviews) as shown on the GitHub profile. Press Sync to refresh."/>
        </div>
      </div>

      {hover && typeof document !== 'undefined' && createPortal(<div role="tooltip" style={{ left: hover.x, top: hover.y - 8 }} className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-slate-200 bg-[#141A21] px-2.5 py-1.5 text-center text-xs text-white shadow-lg">
          <span className="font-num font-bold text-[#60A5FA]">{hover.count}</span>
          <span className="text-slate-200"> contribution{hover.count === 1 ? '' : 's'}</span>
          <span className="block text-[10px] text-[#919EAB]">{formatLongDate(hover.date)}</span>
        </div>, document.body)}

      <div ref={scrollRef} onScroll={() => setHover(null)} className="mt-3 overflow-x-auto pb-2 [scrollbar-color:#cbd5e1_transparent] [scrollbar-width:thin]">
        <div className="inline-flex min-w-max items-start gap-2">
          {months.map((m) => (<div key={m.ym} className="flex flex-col items-center">
              <div className="grid grid-flow-col grid-rows-7 gap-[3px]">
                {Array.from({ length: m.lead }).map((_, i) => (<span key={`pad-${i}`} aria-hidden="true" className="h-3 w-3"/>))}
                {m.days.map((d) => (<span key={d.date} role="img" onMouseEnter={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setHover({ date: d.date, count: d.count, x: r.left + r.width / 2, y: r.top });
                }} onMouseLeave={() => setHover(null)} aria-label={`${formatLongDate(d.date)}: ${d.count} contributions`} className={`h-3 w-3 rounded-[3px] ${swatchFor(d.count)}`}/>))}
              </div>
              <span className="mt-1.5 text-[11px] font-medium text-[#637381]">{m.label}</span>
            </div>))}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px] text-[#637381]">
        <span>Less</span>
        {SWATCHES.map((s) => (<span key={s} className={`h-[10px] w-[10px] rounded-[2.5px] ${s}`}/>))}
        <span>More</span>
      </div>
    </GlimpseCard>);
}

function LanguagesCard({ languages }) {
    const list = languages ?? [];
    return (<GlimpseCard wrapperClassName="h-full" className="h-full p-5">
      <h3 className="text-sm font-semibold text-[#1C252E]">Languages</h3>
      {list.length === 0 ? (<p className="mt-6 text-center text-xs text-[#919EAB]">No language data yet.</p>) : (<>
          <div className="mt-5 flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
            {list.map((l, i) => (<span key={l.name} title={`${l.name} ${l.percent}%`} style={{ width: `${l.percent}%`, backgroundColor: languageColor(l.name, i) }}/>))}
          </div>
          <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2.5">
            {list.slice(0, 8).map((l, i) => (<li key={l.name} className="flex items-center gap-2 text-sm text-[#1C252E]">
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: languageColor(l.name, i) }}/>
                <span className="truncate">{l.name}</span>
                <span className="font-num text-xs text-[#637381]">{Math.round(l.percent)}%</span>
              </li>))}
          </ul>
          <p className="mt-4 text-[11px] text-[#919EAB]">By size of the member's own public repositories.</p>
        </>)}
    </GlimpseCard>);
}

function StatsCard({ github }) {
    const rows = [
        { label: 'Stars', value: github.stars, icon: <Star className="h-5 w-5 fill-[#FFAB00] text-[#FFAB00]"/> },
        { label: 'Commits', value: github.commits, icon: <GitCommitHorizontal className="h-5 w-5 text-[#FF6B00]"/> },
        { label: 'PRs', value: github.pullRequests, icon: <GitPullRequest className="h-5 w-5 text-[#22C55E]"/> },
        { label: 'Issues', value: github.issues, icon: <CircleDot className="h-5 w-5 text-[#FF5630]"/> },
    ];
    return (<GlimpseCard wrapperClassName="h-full" className="h-full p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-[#1C252E]">Stats</h3>
        <InfoTip text="Stars on the member's own public repos; commits (not counting forks), pull requests and issues they authored in public repos, all time, from GitHub search."/>
      </div>
      <ul className="mt-4 space-y-3.5">
        {rows.map((r) => (<li key={r.label} className="flex items-center gap-3 text-sm text-[#1C252E]">
            {r.icon}
            <span className="flex-1">{r.label}</span>
            <span className="font-num font-bold">{r.value ?? '—'}</span>
          </li>))}
      </ul>
    </GlimpseCard>);
}

export function DevelopmentOverview({ handle, github, menteeView = false }) {
    if (!handle) {
        return (<Notice>
        {menteeView
                ? 'This mentee has not linked a GitHub profile yet.'
                : 'Link your GitHub on My Profiles to see your development stats here.'}
      </Notice>);
    }
    if (!github) {
        return (<Notice>
        GitHub <span className="font-semibold text-[#1C252E]">{handle}</span> is linked.{' '}
        {menteeView ? 'Press Sync on this mentee to load their stats.' : 'Press Sync to load your development stats.'}
      </Notice>);
    }
    const allTime = devRangeStats(github.calendar, 'current');
    const totalContributions = Object.values(github.calendar ?? {}).reduce((a, b) => a + b, 0);
    const totalActiveDays = Object.keys(github.calendar ?? {}).length;
    return (<div className="space-y-4">
      {github.syncStatus === 'error' && github.lastError && (<p className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2 text-xs font-medium text-[#B71D18]">
          Last GitHub sync failed: {github.lastError}. Showing the last saved stats.
        </p>)}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,3fr)]">
        <BigNumberCard label="Total Contributions" value={totalContributions} hint="All GitHub contributions saved from syncs (GitHub shows the last year or two)." sub={`${allTime.contributions} in the last year`}/>
        <BigNumberCard label="Total Active Days" value={totalActiveDays} hint="Days with at least one GitHub contribution." sub={github.publicRepos != null ? `${github.publicRepos} public repos` : undefined}/>
        <ContributionHeatmap calendar={github.calendar ?? {}}/>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <LanguagesCard languages={github.languages}/>
        <StatsCard github={github}/>
      </div>
    </div>);
}
