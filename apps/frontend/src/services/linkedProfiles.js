// The dashboard and My Progress follow the handles saved on My Profiles:
// synced stats only count when they belong to the handle linked there.

const SYNCED = [
    { key: 'leetcode', handleField: 'username' },
    { key: 'codechef', handleField: 'username' },
    { key: 'codeforces', handleField: 'handle' },
];

const norm = (v) => String(v ?? '').trim().toLowerCase();

/**
 * Returns `profile`: cpProfile with only the LeetCode/CodeChef/Codeforces stats
 * whose handle matches My Profiles (others set to null), and `needsSync`: linked
 * platforms that have no matching stats yet.
 */
export function linkedCpProfile(platforms, cpProfile) {
    const profile = { ...(cpProfile ?? {}) };
    const needsSync = [];
    for (const { key, handleField } of SYNCED) {
        const linked = norm(platforms?.[key]);
        const stats = cpProfile?.[key];
        const matches = !!linked && !!stats && norm(stats[handleField]) === linked;
        profile[key] = matches ? stats : null;
        if (linked && !matches)
            needsSync.push(key);
    }
    return { profile, needsSync };
}

/** Whether a LeetCode/CodeChef/Codeforces or GitHub handle is linked, i.e. there is something to sync. */
export function hasSyncableProfile(platforms) {
    return SYNCED.some(({ key }) => norm(platforms?.[key])) || !!norm(platforms?.github);
}

const STALE_MS = 24 * 60 * 60 * 1000;

/**
 * Mentees whose stats can be synced, i.e. with a LeetCode/CodeChef/Codeforces handle.
 * `onlyDue` keeps just those with a newly linked handle or stats over a day old.
 */
export function menteesToSync(summaries, { onlyDue = false, now = Date.now() } = {}) {
    return (summaries ?? []).filter((m) => {
        if (!hasSyncableProfile(m.platforms))
            return false;
        if (!onlyDue || (m.needsSync ?? []).length > 0)
            return true;
        const parsed = Date.parse(m.lastSyncedAt);
        return !Number.isFinite(parsed) || now - parsed > STALE_MS;
    });
}
