import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronsRight, ExternalLink, Info, X } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';
import { buildCombinedActivity } from './ActivityHeatmap';
import { safeHttpUrl } from '../utils/safeUrl';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86_400_000;
const EMPTY_DAY = { total: 0, lc: 0, cf: 0, cc: 0, acm: 0 };
const SOURCES = [
    { key: 'lc', label: 'LeetCode', dot: 'bg-[#FFAB00]', text: 'text-[#B76E00]', profileKey: 'leetcode' },
    { key: 'cf', label: 'Codeforces', dot: 'bg-[#00B8D9]', text: 'text-[#006C9C]', profileKey: 'codeforces' },
    { key: 'cc', label: 'CodeChef', dot: 'bg-[#006FEE]', text: 'text-[#0052CC]', profileKey: 'codechef' },
];
const DIFFICULTY_STYLE = {
    Easy: 'border-blue-200 bg-[#006FEE]/15 text-[#0052CC]',
    Medium: 'border-amber-200 bg-[#FFAB00]/16 text-[#B76E00]',
    Hard: 'border-rose-200 bg-[#FF5630]/15 text-[#B71D18]',
};
function cfRatingStyle(rating) {
    if (rating < 1200)
        return 'border-slate-200 bg-slate-100 text-[#637381]';
    if (rating < 1400)
        return 'border-blue-200 bg-[#006FEE]/15 text-[#0052CC]';
    if (rating < 1600)
        return 'border-sky-200 bg-[#00B8D9]/15 text-[#006C9C]';
    if (rating < 1900)
        return 'border-blue-200 bg-blue-500/15 text-blue-700';
    if (rating < 2100)
        return 'border-violet-200 bg-[#8E33FF]/12 text-[#5119B7]';
    return 'border-rose-200 bg-[#FF5630]/15 text-[#B71D18]';
}
function toDateKey(iso) {
    return typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10) : null;
}
/**
 * Platforms whose submissions on `date` exist but whose question titles can't be
 * known: LeetCode only shares the recent-submissions list when the account's
 * "show recent submissions" privacy option is on. The calendar still counts them.
 */
export function hiddenSolvedSources(activity, solved, cpProfile) {
    const hidden = new Set();
    const lc = cpProfile?.leetcode;
    if (lc && activity.lc > 0 && solved.lc.length === 0 && (lc.recentSubmissions ?? []).length === 0)
        hidden.add('lc');
    return hidden;
}
function SolvedCount({ solvedTotal, hidden }) {
    if (hidden.size > 0 && solvedTotal === 0)
        return <>solved questions not shared</>;
    return (<>
      <span className="font-num font-bold text-[#1C252E]">{solvedTotal}{hidden.size > 0 ? '+' : ''}</span> question
      {solvedTotal === 1 && hidden.size === 0 ? '' : 's'} solved
    </>);
}
function utcDateOf(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0)
        return null;
    return new Date(n > 1e12 ? n : n * 1000).toISOString().slice(0, 10);
}
/** Solved-question entries rebuilt from a platform's stored recent-solves list. */
function recentSolvedEntries(key, platform) {
    if (!platform)
        return [];
    if (key === 'lc') {
        return (platform.recentSubmissions ?? [])
            .filter((r) => r.titleSlug)
            .map((r) => ({
            id: r.titleSlug,
            title: r.title || r.titleSlug,
            url: `https://leetcode.com/problems/${r.titleSlug}/`,
            lang: r.lang,
            timestamp: r.timestamp,
        }));
    }
    if (key === 'cf') {
        return (platform.recentAccepted ?? [])
            .filter((r) => r.contestId && r.index)
            .map((r) => ({
            id: `${r.contestId}-${r.index}`,
            title: r.title || `${r.contestId}${r.index}`,
            url: `https://codeforces.com/${r.contestId >= 100000 ? 'gym' : 'contest'}/${r.contestId}/problem/${r.index}`,
            lang: r.lang,
            timestamp: r.timestamp,
        }));
    }
    if (key === 'cc') {
        return (platform.recentAccepted ?? [])
            .filter((r) => r.problemCode)
            .map((r) => ({
            id: r.problemCode,
            title: r.problemCode,
            url: `https://www.codechef.com/problems/${r.problemCode}`,
            lang: r.lang,
            timestamp: r.timestamp,
        }));
    }
    return [];
}
/** Problems solved on `date`, per platform, from the synced history + POTD submissions. */
export function solvedOnDay(date, cpProfile, submissions) {
    const out = {};
    for (const src of SOURCES) {
        if (!src.profileKey)
            continue;
        const platform = cpProfile?.[src.profileKey];
        // `solvedByDate` only exists for profiles synced by the newer backend; the
        // recent-solves list has been stored all along, so merge it in as well.
        const merged = [...(platform?.solvedByDate?.[date] ?? [])];
        const seen = new Set(merged.map((e) => String(e.id)));
        for (const e of recentSolvedEntries(src.key, platform)) {
            if (utcDateOf(e.timestamp) === date && !seen.has(String(e.id))) {
                seen.add(String(e.id));
                merged.push(e);
            }
        }
        out[src.key] = merged;
    }
    return out;
}
/** When a question was solved, in the viewer's local time. */
export function formatSolvedAt(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0)
        return null;
    return new Date(n > 1e12 ? n : n * 1000).toLocaleString(undefined, {
        day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
    });
}
function ProblemRow({ item }) {
    const solvedAt = formatSolvedAt(item.timestamp);
    const badge = item.difficulty
        ? { text: item.difficulty, cls: DIFFICULTY_STYLE[item.difficulty] ?? DIFFICULTY_STYLE.Medium }
        : item.rating
            ? { text: String(item.rating), cls: cfRatingStyle(item.rating) }
            : item.status
                ? { text: item.status, cls: 'border-violet-200 bg-[#8E33FF]/12 text-[#5119B7]' }
                : null;
    return (<li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
      {safeHttpUrl(item.url) ? (<a href={safeHttpUrl(item.url)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[#1C252E] hover:text-[#0052CC]">
          {item.title}
          <ExternalLink className="h-3 w-3 text-[#919EAB]"/>
        </a>) : (<span className="font-semibold text-[#1C252E]">{item.title}</span>)}
      {badge && (<span className={`font-num rounded border px-1.5 py-px text-[10px] font-semibold ${badge.cls}`}>
          {badge.text}
        </span>)}
      {(item.tags ?? []).slice(0, 3).map((t) => (<span key={t} className="rounded bg-[#F4F6F8] px-1.5 py-px text-[10px] font-medium text-[#637381]">
          {t}
        </span>))}
      {(item.lang || solvedAt) && (<span className="ml-auto text-[10px] text-[#919EAB]">
          {[item.lang, solvedAt && `Solved ${solvedAt}`].filter(Boolean).join(' · ')}
        </span>)}
    </li>);
}
function DetailsModal({ date, activity, solved, hidden, rows, solvedTotal, onClose, menteeView }) {
    // Close on Escape.
    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape')
                onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);
    return createPortal(<div data-day-modal="" className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C252E]/45 p-4 backdrop-blur-xs" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Questions solved on ${formatLongDate(date)}`} onClick={(e) => e.stopPropagation()} className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-[0_0_2px_0_rgba(145,158,171,0.24),0_20px_40px_-4px_rgba(145,158,171,0.24)]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-[#1C252E]">{formatLongDate(date)}</h3>
            <p className="mt-0.5 text-xs text-[#637381]">
              <span className="font-num font-bold text-[#1C252E]">{activity.total}</span> submission
              {activity.total === 1 ? '' : 's'} ·{' '}
              <SolvedCount solvedTotal={solvedTotal} hidden={hidden}/>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-[#637381] hover:bg-slate-100 hover:text-[#1C252E]">
            <X className="h-4 w-4"/>
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto px-5 py-4 text-xs">
          {rows.map((s) => (<section key={s.key}>
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${s.dot}`}/>
                <span className={`text-sm font-bold ${s.text}`}>{s.label}</span>
                <span className="text-[#637381]">
                  <span className="font-num font-semibold text-[#1C252E]">{hidden.has(s.key) ? '?' : solved[s.key].length}</span> solved ·{' '}
                  <span className="font-num font-semibold text-[#1C252E]">{activity[s.key]}</span> submission
                  {activity[s.key] === 1 ? '' : 's'}
                </span>
              </div>
              {solved[s.key].length > 0 ? (<ul className="mt-1 divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-[#F9FAFB] px-3">
                  {solved[s.key].map((item) => (<ProblemRow key={item.id} item={item}/>))}
                </ul>) : hidden.has(s.key) ? (<p className="mt-1 text-[11px] text-[#B76E00]">
                  LeetCode isn't sharing which questions these were.{' '}
                  {menteeView
                    ? 'Ask the mentee to turn on "Show recent submissions" in their LeetCode privacy settings, then sync again.'
                    : 'Turn on "Show recent submissions" in your LeetCode privacy settings, then sync again.'}
                </p>) : (<p className="mt-1 text-[11px] text-[#919EAB]">No solved questions recorded for this day.</p>)}
            </section>))}
        </div>
      </div>
    </div>, document.body);
}
export function DayDetails({ date, activity, cpProfile, submissions, onClose, panelRef, menteeView = false }) {
    // Mentors go straight to the question list; members see the summary first.
    const [open, setOpen] = useState(menteeView);
    const solved = solvedOnDay(date, cpProfile, submissions);
    const rows = SOURCES.filter((s) => activity[s.key] > 0 || solved[s.key].length > 0);
    const solvedTotal = rows.reduce((n, s) => n + solved[s.key].length, 0);
    const hidden = hiddenSolvedSources(activity, solved, cpProfile);
    useEffect(() => setOpen(menteeView), [date, menteeView]);
    return (<div ref={panelRef} className="mt-2 rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/[0.06] px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-sm font-bold text-[#1C252E]">{formatLongDate(date)}</span>
        <span className="text-[#637381]">
          <span className="font-num font-bold text-[#1C252E]">{activity.total}</span> submission
          {activity.total === 1 ? '' : 's'}
        </span>
        <span className="text-[#637381]">
          <SolvedCount solvedTotal={solvedTotal} hidden={hidden}/>
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          {rows.length > 0 && (<button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-[#006FEE] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#0052CC]">
              View details
            </button>)}
          <button type="button" onClick={onClose} aria-label="Close day details" className="rounded p-0.5 text-[#637381] hover:text-[#1C252E]">
            <X className="h-3.5 w-3.5"/>
          </button>
        </div>
      </div>
      {open && rows.length > 0 && typeof document !== 'undefined' && (<DetailsModal date={date} activity={activity} solved={solved} hidden={hidden} rows={rows} solvedTotal={solvedTotal} menteeView={menteeView} onClose={() => setOpen(false)}/>)}
    </div>);
}
// Blue scale, lightest = fewest submissions.
const SWATCHES = ['bg-slate-200/80', 'bg-[#BFDBFE]', 'bg-[#60A5FA]', 'bg-[#006FEE]', 'bg-[#0052CC]'];
function swatchFor(count) {
    if (count <= 0)
        return SWATCHES[0];
    if (count === 1)
        return SWATCHES[1];
    if (count <= 3)
        return SWATCHES[2];
    if (count <= 6)
        return SWATCHES[3];
    return SWATCHES[4];
}
const dayIndex = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
const dateFromIndex = (idx) => new Date(idx * DAY_MS).toISOString().slice(0, 10);
function formatLongDate(date) {
    const d = new Date(`${date}T00:00:00Z`);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** Longest run of consecutive active days among the given indices. */
function longestRun(indices) {
    let best = 0;
    let run = 0;
    let prev = null;
    for (const idx of indices) {
        run = prev !== null && idx === prev + 1 ? run + 1 : 1;
        best = Math.max(best, run);
        prev = idx;
    }
    return best;
}
function InfoTip({ text }) {
    return (<span title={text} className="text-[#919EAB] transition hover:text-[#1C252E]">
      <Info className="h-4 w-4"/>
    </span>);
}

/**
 * Dashboard top row: Questions Solved, Active Days, and a blue submission
 * heatmap that merges the three synced coding profiles: LeetCode, CodeChef
 * and Codeforces. Click a day for its breakdown.
 */
/** Daily activity from LeetCode, CodeChef and Codeforces only. */
export function platformActivity(cpProfile, contests) {
    const byDate = buildCombinedActivity({
        cpProfile,
        contests: (contests ?? []).filter((c) => c.platform !== 'ACM'),
        submissions: [],
    });
    const out = {};
    for (const [date, a] of Object.entries(byDate)) {
        const total = a.lc + a.cf + a.cc;
        if (total > 0)
            out[date] = { ...a, acm: 0, total };
    }
    return out;
}
const activeDayIndices = (byDate) => Object.entries(byDate)
    .filter(([, a]) => a.total > 0)
    .map(([d]) => dayIndex(d))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
/** All-time totals across LeetCode, CodeChef and Codeforces. */
export function activityTotals(cpProfile, contests) {
    const days = activeDayIndices(platformActivity(cpProfile, contests));
    return {
        solved: (cpProfile?.leetcode?.totalSolved ?? 0) +
            (cpProfile?.codeforces?.solvedCount ?? 0) +
            (cpProfile?.codechef?.solvedCount ?? 0),
        activeDays: days.length,
        maxStreak: longestRun(days),
    };
}
/** Shown under the heatmap so it's clear what each platform contributed. */
function PlatformTotals({ cpProfile, totals }) {
    return (<div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#637381]">
      {SOURCES.map((s) => {
            const p = cpProfile?.[s.profileKey];
            const note = !p ? 'not synced' : p.syncStatus === 'error' ? 'last sync failed' : null;
            return (<span key={s.key} className="inline-flex items-center gap-1.5" title={p?.lastError ?? ''}>
            <span className={`h-2 w-2 rounded-full ${s.dot}`}/>
            {s.label}
            <span className="font-num font-semibold text-[#1C252E]">{totals[s.key]}</span>
            {note && <span className={p ? 'text-[#B71D18]' : 'text-[#919EAB]'}>({note})</span>}
          </span>);
        })}
    </div>);
}
export function CodingActivityOverview({ cpProfile, contests, submissions, menteeView = false }) {
    const merged = useMemo(() => platformActivity(cpProfile, contests), [cpProfile, contests]);
    const todayIdx = dayIndex(new Date().toISOString().slice(0, 10));
    const activeIdx = useMemo(() => activeDayIndices(merged), [merged]);
    const activeSet = useMemo(() => new Set(activeIdx), [activeIdx]);
    const years = useMemo(() => {
        const ys = new Set(activeIdx.map((i) => Number(dateFromIndex(i).slice(0, 4))));
        return [...ys].sort((a, b) => b - a);
    }, [activeIdx]);
    const [range, setRange] = useState('current');
    const [selected, setSelected] = useState(null);
    const [hover, setHover] = useState(null); // { date, total, x, y }
    const scrollRef = useRef(null);
    const detailsRef = useRef(null);
    // Clicking anywhere except a day square or the details box clears the selection.
    useEffect(() => {
        if (!selected)
            return;
        const onPointerDown = (e) => {
            const target = e.target;
            if (target.closest?.('[data-heat-cell], [data-day-modal]') || detailsRef.current?.contains(target))
                return;
            setSelected(null);
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [selected]);
    // Range bounds: "current" = rolling 365 days ending today, else a calendar year.
    const [startIdx, endIdx] = range === 'current'
        ? [todayIdx - 364, todayIdx]
        : [dayIndex(`${range}-01-01`), Math.min(dayIndex(`${range}-12-31`), todayIdx)];
    const inRange = activeIdx.filter((i) => i >= startIdx && i <= endIdx);
    const rangeTotals = inRange.reduce((t, i) => {
        const a = merged[dateFromIndex(i)];
        return { lc: t.lc + a.lc, cf: t.cf + a.cf, cc: t.cc + a.cc };
    }, { lc: 0, cf: 0, cc: 0 });
    const rangeSubmissions = rangeTotals.lc + rangeTotals.cf + rangeTotals.cc;
    const rangeMaxStreak = longestRun(inRange);
    let currentStreak = 0;
    for (let c = activeSet.has(todayIdx) ? todayIdx : todayIdx - 1; activeSet.has(c); c--)
        currentStreak++;
    // Month blocks for the grid.
    const months = [];
    for (let i = startIdx; i <= endIdx; i++) {
        const date = dateFromIndex(i);
        const d = new Date(`${date}T00:00:00Z`);
        const ym = date.slice(0, 7);
        let block = months[months.length - 1];
        if (!block || block.ym !== ym) {
            block = { ym, label: MONTHS[d.getUTCMonth()], lead: d.getUTCDay(), days: [] };
            months.push(block);
        }
        block.days.push({ date, activity: merged[date] ?? EMPTY_DAY });
    }
    // Start scrolled to the newest month.
    useEffect(() => {
        const el = scrollRef.current;
        if (el)
            el.scrollLeft = range === 'current' ? el.scrollWidth : 0;
    }, [range, months.length]);
    const totalSolved = (cpProfile?.leetcode?.totalSolved ?? 0) +
        (cpProfile?.codeforces?.solvedCount ?? 0) +
        (cpProfile?.codechef?.solvedCount ?? 0);
    const selectedActivity = selected ? merged[selected] ?? EMPTY_DAY : null;
    // Mentee Analytics shows the totals in its own summary row.
    return (<div className={menteeView ? undefined : 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,3fr)]'}>
      {!menteeView && (<>
      {/* Questions Solved */}
      <GlimpseCard wrapperClassName="h-full" className="flex h-full flex-col p-4">
        <div className="flex justify-end">
          <InfoTip text="Problems solved on LeetCode + Codeforces + CodeChef (from your last sync)."/>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center pb-2 text-center">
          <p className="text-sm font-semibold text-[#637381]">Questions Solved</p>
          <p className="font-num mt-1 text-4xl font-extrabold text-[#1C252E]">{totalSolved}</p>
          <p className="font-num mt-2 text-[11px] text-[#919EAB]">
            LC {cpProfile?.leetcode?.totalSolved ?? 0} · CF {cpProfile?.codeforces?.solvedCount ?? 0} · CC{' '}
            {cpProfile?.codechef?.solvedCount ?? 0}
          </p>
        </div>
      </GlimpseCard>

      {/* Active Days */}
      <GlimpseCard wrapperClassName="h-full" className="flex h-full flex-col p-4">
        <div className="flex justify-end">
          <InfoTip text="All-time days with at least one submission on any connected platform."/>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center pb-2 text-center">
          <p className="text-sm font-semibold text-[#637381]">Active Days</p>
          <p className="font-num mt-1 text-4xl font-extrabold text-[#1C252E]">{activeIdx.length}</p>
          <p className="mt-2 text-[11px] text-[#919EAB]">across all platforms</p>
        </div>
      </GlimpseCard>
      </>)}

      {/* Combined heatmap */}
      <GlimpseCard wrapperClassName="h-full md:col-span-2 xl:col-span-1" className="h-full p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#637381]">
          <span>
            Submissions <strong className="font-num text-sm text-[#1C252E]">{rangeSubmissions}</strong>
          </span>
          <span>
            Max.Streak <strong className="font-num text-sm text-[#1C252E]">{rangeMaxStreak}</strong>
          </span>
          <span>
            Current.Streak <strong className="font-num text-sm text-[#1C252E]">{currentStreak}</strong>
          </span>
          <div className="ml-auto flex items-center gap-2">
            <select value={range} onChange={(e) => {
            setRange(e.target.value);
            setSelected(null);
        }} aria-label="Heatmap period" className="rounded-lg border border-slate-200 bg-[#F9FAFB] px-2.5 py-1 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
              <option value="current">Current</option>
              {years.map((y) => (<option key={y} value={String(y)}>
                  {y}
                </option>))}
            </select>
            <button type="button" onClick={() => {
            const el = scrollRef.current;
            if (el)
                el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
        }} aria-label="Scroll to latest" className="rounded p-1 text-[#637381] transition hover:bg-slate-100 hover:text-[#1C252E]">
              <ChevronsRight className="h-4 w-4"/>
            </button>
            <InfoTip text="Combined daily submissions from LeetCode, CodeChef and Codeforces. Click a day to see its breakdown. Press Sync to refresh."/>
          </div>
        </div>
        <PlatformTotals cpProfile={cpProfile} totals={rangeTotals}/>

        {hover &&
            typeof document !== 'undefined' &&
            createPortal(<div role="tooltip" style={{ left: hover.x, top: hover.y - 8 }} className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-slate-200 bg-[#141A21] px-2.5 py-1.5 text-center text-xs text-white shadow-lg">
              <span className="font-num font-bold text-[#60A5FA]">{hover.total}</span>
              <span className="text-slate-200"> submission{hover.total === 1 ? '' : 's'}</span>
              <span className="block text-[10px] text-[#919EAB]">{formatLongDate(hover.date)}</span>
            </div>, document.body)}

        <div ref={scrollRef} onScroll={() => setHover(null)} className="mt-3 overflow-x-auto pb-2 [scrollbar-color:#cbd5e1_transparent] [scrollbar-width:thin]">
          <div className="inline-flex min-w-max items-start gap-2">
            {months.map((m) => (<div key={m.ym} className="flex flex-col items-center">
                <div className="grid grid-flow-col grid-rows-7 gap-[3px]">
                  {Array.from({ length: m.lead }).map((_, i) => (<span key={`pad-${i}`} aria-hidden="true" className="h-3 w-3"/>))}
                  {m.days.map((d) => (<button key={d.date} type="button" data-heat-cell="" onClick={() => {
                setHover(null);
                setSelected((prev) => (prev === d.date ? null : d.date));
            }} onMouseEnter={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setHover({ date: d.date, total: d.activity.total, x: r.left + r.width / 2, y: r.top });
            }} onMouseLeave={() => setHover(null)} aria-label={`${formatLongDate(d.date)}: ${d.activity.total} submissions`} className={`h-3 w-3 rounded-[3px] transition focus:outline-none ${swatchFor(d.activity.total)} ${selected === d.date
                ? 'ring-2 ring-[#1C252E] dark:ring-[#60A5FA]'
                : 'hover:ring-1 hover:ring-[#006FEE]'}`}/>))}
                </div>
                <span className="mt-1.5 text-[11px] font-medium text-[#637381]">{m.label}</span>
              </div>))}
          </div>
        </div>

        {selectedActivity ? (<DayDetails date={selected} activity={selectedActivity} cpProfile={cpProfile} submissions={submissions} onClose={() => setSelected(null)} panelRef={detailsRef} menteeView={menteeView}/>) : (<div className="mt-2 flex items-center justify-end gap-1.5 text-[11px] text-[#637381]">
            <span>Less</span>
            {SWATCHES.map((s) => (<span key={s} className={`h-[10px] w-[10px] rounded-[2.5px] ${s}`}/>))}
            <span>More</span>
          </div>)}
      </GlimpseCard>
    </div>);
}
