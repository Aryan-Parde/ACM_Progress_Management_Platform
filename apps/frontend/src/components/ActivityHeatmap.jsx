const CELL_SIZE_CLASS = {
    sm: 'h-2 w-2',
    md: 'h-[10px] w-[10px]',
    lg: 'h-3 w-3',
};
const MONTH_LABELS = [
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
function toUtcDateKey(raw) {
    if (raw === undefined || raw === null || raw === '')
        return null;
    if (typeof raw === 'number') {
        if (!Number.isFinite(raw) || raw <= 0)
            return null;
        const ms = raw > 1e12 ? raw : raw * 1000;
        return new Date(ms).toISOString().slice(0, 10);
    }
    const s = raw.trim();
    if (/^\d+$/.test(s)) {
        const n = Number(s);
        if (!Number.isFinite(n) || n <= 0)
            return null;
        const ms = n > 1e12 ? n : n * 1000;
        return new Date(ms).toISOString().slice(0, 10);
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
        return s.slice(0, 10);
    }
    const parsed = Date.parse(s);
    return Number.isFinite(parsed)
        ? new Date(parsed).toISOString().slice(0, 10)
        : null;
}
export function buildCombinedActivity({ calendar, cpProfile, contests, submissions, }) {
    const byDate = {};
    const ensure = (date) => {
        if (!byDate[date]) {
            byDate[date] = { total: 0, lc: 0, cf: 0, cc: 0, acm: 0 };
        }
        return byDate[date];
    };
    // 1. LeetCode calendar + recentSubmissions fallback
    const lcSource = cpProfile ? cpProfile.leetcode?.submissionCalendar : calendar;
    for (const [date, count] of Object.entries(lcSource ?? {})) {
        if (count > 0) {
            ensure(date).lc += count;
        }
    }
    const recentLcByDate = {};
    for (const r of cpProfile?.leetcode?.recentSubmissions ?? []) {
        const d = toUtcDateKey(r.timestamp);
        if (d)
            recentLcByDate[d] = (recentLcByDate[d] ?? 0) + 1;
    }
    for (const [d, count] of Object.entries(recentLcByDate)) {
        const entry = ensure(d);
        if (count > entry.lc)
            entry.lc = count;
    }
    // 2. Codeforces calendar + recentAccepted fallback + contest date fallback
    for (const [date, count] of Object.entries(cpProfile?.codeforces?.submissionCalendar ?? {})) {
        if (count > 0) {
            ensure(date).cf += count;
        }
    }
    const recentCfByDate = {};
    for (const r of cpProfile?.codeforces?.recentAccepted ?? []) {
        const d = toUtcDateKey(r.timestamp);
        if (d)
            recentCfByDate[d] = (recentCfByDate[d] ?? 0) + 1;
    }
    for (const [d, count] of Object.entries(recentCfByDate)) {
        const entry = ensure(d);
        if (count > entry.cf)
            entry.cf = count;
    }
    // 3. CodeChef calendar + recentAccepted fallback
    for (const [date, count] of Object.entries(cpProfile?.codechef?.submissionCalendar ?? {})) {
        if (count > 0) {
            ensure(date).cc += count;
        }
    }
    const recentCcByDate = {};
    for (const r of cpProfile?.codechef?.recentAccepted ?? []) {
        const d = toUtcDateKey(r.timestamp);
        if (d)
            recentCcByDate[d] = (recentCcByDate[d] ?? 0) + 1;
    }
    for (const [d, count] of Object.entries(recentCcByDate)) {
        const entry = ensure(d);
        if (count > entry.cc)
            entry.cc = count;
    }
    // 4. Contest dates fallback (Codeforces, CodeChef, ACM)
    for (const c of contests ?? []) {
        const d = toUtcDateKey(c.date);
        if (!d)
            continue;
        const entry = ensure(d);
        if (c.platform === 'Codeforces' && entry.cf === 0) {
            entry.cf = Math.max(1, c.problemsSolved || 1);
        }
        else if (c.platform === 'CodeChef' && entry.cc === 0) {
            entry.cc = Math.max(1, c.problemsSolved || 1);
        }
        else if (c.platform === 'ACM' && entry.acm === 0) {
            entry.acm = Math.max(1, c.problemsSolved || 1);
        }
    }
    // 5. Manual ACM POTD submissions (non-auto-detected so external platforms aren't double-counted)
    for (const s of submissions ?? []) {
        if (s.status === 'Rejected' ||
            s.status === 'Not Started' ||
            s.autoDetected) {
            continue;
        }
        const d = toUtcDateKey(s.submittedAt || s.date);
        if (d)
            ensure(d).acm += 1;
    }
    for (const entry of Object.values(byDate)) {
        entry.total = entry.lc + entry.cf + entry.cc + entry.acm;
    }
    return byDate;
}
function formatDayTooltip(date, activity) {
    const count = activity.total;
    const base = `${date}: ${count} ${count === 1 ? 'submission' : 'submissions'}`;
    const parts = [];
    if (activity.lc > 0)
        parts.push(`LC ${activity.lc}`);
    if (activity.cf > 0)
        parts.push(`CF ${activity.cf}`);
    if (activity.cc > 0)
        parts.push(`CC ${activity.cc}`);
    if (activity.acm > 0)
        parts.push(`ACM ${activity.acm}`);
    return parts.length > 0 ? `${base} (${parts.join(' · ')})` : base;
}
export function computeCombinedActivityStats(input, precomputedMerged) {
    const merged = precomputedMerged ?? buildCombinedActivity(input);
    const todayUtc = new Date().toISOString().slice(0, 10);
    const todayIdx = Math.floor(Date.parse(`${todayUtc}T00:00:00Z`) / 86400_000);
    const windowStartIdx = todayIdx - 364;
    const activeSet = new Set();
    let totalActiveDays = 0;
    for (const [date, activity] of Object.entries(merged)) {
        if (activity.total <= 0)
            continue;
        const idx = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400_000);
        if (!Number.isFinite(idx))
            continue;
        activeSet.add(idx);
        if (idx >= windowStartIdx && idx <= todayIdx) {
            totalActiveDays++;
        }
    }
    let currentStreak = 0;
    let cursor = activeSet.has(todayIdx)
        ? todayIdx
        : activeSet.has(todayIdx - 1)
            ? todayIdx - 1
            : -1;
    while (cursor >= 0 && activeSet.has(cursor)) {
        currentStreak++;
        cursor--;
    }
    const sortedIndices = Array.from(activeSet).sort((a, b) => a - b);
    let maxStreak = 0;
    let run = 0;
    let prev = null;
    for (const idx of sortedIndices) {
        run = prev !== null && idx === prev + 1 ? run + 1 : 1;
        if (run > maxStreak)
            maxStreak = run;
        prev = idx;
    }
    return { currentStreak, maxStreak, totalActiveDays };
}
export function ActivityHeatmap({ calendar, cpProfile, contests, submissions, cellSize = 'md', }) {
    const merged = buildCombinedActivity({
        calendar,
        cpProfile,
        contests,
        submissions,
    });
    // Show rolling 365 days ending today (UTC date), grouped by calendar month
    const todayUtc = new Date().toISOString().slice(0, 10);
    const anchor = new Date(`${todayUtc}T00:00:00Z`);
    const days = [];
    for (let i = 364; i >= 0; i--) {
        const d = new Date(anchor.getTime() - i * 86400_000);
        const date = d.toISOString().slice(0, 10);
        days.push({
            date,
            ym: date.slice(0, 7),
            monthLabel: MONTH_LABELS[d.getUTCMonth()],
            dow: d.getUTCDay(),
            activity: merged[date] ?? { total: 0, lc: 0, cf: 0, cc: 0, acm: 0 },
        });
    }
    const months = [];
    for (const day of days) {
        const last = months[months.length - 1];
        if (!last || last.ym !== day.ym) {
            months.push({
                ym: day.ym,
                label: day.monthLabel,
                leadingEmpty: day.dow,
                days: [day],
            });
        }
        else {
            last.days.push(day);
        }
    }
    const { totalActiveDays, maxStreak } = computeCombinedActivityStats({ calendar, cpProfile, contests, submissions }, merged);
    const HEATMAP_SWATCHES = [
        'bg-[#2c2c30]',
        'bg-[#1e3a8a]',
        'bg-[#1d4ed8]',
        'bg-[#3b82f6]',
        'bg-[#93c5fd]',
    ];
    function colorFor(count) {
        if (count === 0)
            return HEATMAP_SWATCHES[0];
        if (count === 1)
            return HEATMAP_SWATCHES[1];
        if (count <= 3)
            return HEATMAP_SWATCHES[2];
        if (count <= 5)
            return HEATMAP_SWATCHES[3];
        return HEATMAP_SWATCHES[4];
    }
    return (<div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-zinc-400">
        <span>
          Total active days:{' '}
          <strong className="font-num font-semibold text-zinc-100">
            {totalActiveDays}
          </strong>
        </span>
        <span>
          All-time max streak:{' '}
          <strong className="font-num font-semibold text-zinc-100">
            {maxStreak}
          </strong>
        </span>
      </div>

      <div className="overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="inline-flex min-w-max items-start gap-2">
          {months.map((m) => {
            const colCount = Math.ceil((m.leadingEmpty + m.days.length) / 7);
            return (<div key={m.ym} className="flex flex-col items-center">
                <div className="grid grid-flow-col grid-rows-7 gap-[3px]">
                  {Array.from({ length: m.leadingEmpty }).map((_, idx) => (<span key={`pad-${m.ym}-${idx}`} aria-hidden="true" className={CELL_SIZE_CLASS[cellSize]}/>))}
                  {m.days.map((d) => (<div key={d.date} title={formatDayTooltip(d.date, d.activity)} className={`${CELL_SIZE_CLASS[cellSize]} rounded-[2.5px] transition-colors hover:ring-1 hover:ring-white/45 ${colorFor(d.activity.total)}`}/>))}
                </div>
                {colCount >= 2 && (<span className="mt-1.5 text-[11px] leading-none text-zinc-400">
                    {m.label}
                  </span>)}
              </div>);
        })}
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 text-[11px] text-zinc-500">
        <span>Less</span>
        {HEATMAP_SWATCHES.map((bg) => (<span key={bg} className={`h-[10px] w-[10px] rounded-[2.5px] ${bg}`}/>))}
        <span>More</span>
      </div>
    </div>);
}
