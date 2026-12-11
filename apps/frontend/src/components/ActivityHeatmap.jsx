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
