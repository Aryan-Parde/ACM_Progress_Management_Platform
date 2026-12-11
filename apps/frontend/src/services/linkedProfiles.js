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

/** Whether any LeetCode/CodeChef/Codeforces handle is linked, i.e. there is something to sync. */
export function hasSyncableProfile(platforms) {
    return SYNCED.some(({ key }) => norm(platforms?.[key]));
}

/**
 * Mentees whose stats can be synced, i.e. with a LeetCode/CodeChef/Codeforces handle.
 * `onlyNew` keeps just those with a linked handle that was never synced.
 */
export function menteesToSync(summaries, { onlyNew = false } = {}) {
    return (summaries ?? []).filter((m) => onlyNew
        ? (m.needsSync ?? []).length > 0
        : hasSyncableProfile(m.platforms));
}
