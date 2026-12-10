import { useEffect, useState } from 'react';
import { AlertCircle, BadgeCheck, ChevronRight, Clock, Loader2, Trash2 } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';
import { PlatformLogo } from './PlatformLogo';

/**
 * Platform rows, grouped by category. To add a platform later, add an entry
 * here (and backend support for its handle in /profiles/connect).
 */
// `profileKey` is set only for platforms whose stats are synced; the rest are saved as links.
const link = (key, name, prefix, monogram, tile) => ({ key, name, prefix, monogram, tile });
export const PLATFORM_GROUPS = [
    {
        title: 'Development',
        platforms: [
            link('github', 'GitHub', 'https://github.com/', 'GH', 'bg-zinc-500/15 text-zinc-200 ring-zinc-500/30'),
        ],
    },
    {
        title: 'Machine Learning Platforms',
        platforms: [
            link('tensortonic', 'TensorTonic', 'https://www.tensortonic.com/profile/', 'TT', 'bg-teal-500/15 text-teal-300 ring-teal-500/30'),
            link('kaggle', 'Kaggle', 'https://www.kaggle.com/', 'K', 'bg-sky-500/15 text-sky-300 ring-sky-500/30'),
        ],
    },
    {
        title: 'Problem Solving',
        platforms: [
            {
                ...link('leetcode', 'LeetCode', 'https://leetcode.com/u/', 'LC', 'bg-amber-500/15 text-amber-300 ring-amber-500/30'),
                profileKey: 'leetcode',
                profileHandleField: 'username',
            },
            link('codestudio', 'CodeStudio', 'https://www.naukri.com/code360/profile/', 'CS', 'bg-orange-500/15 text-orange-300 ring-orange-500/30'),
            link('geeksforgeeks', 'GeeksforGeeks', 'https://www.geeksforgeeks.org/user/', 'GfG', 'bg-green-500/15 text-green-300 ring-green-500/30'),
            link('interviewbit', 'InterviewBit', 'https://www.interviewbit.com/profile/', 'IB', 'bg-blue-500/15 text-blue-300 ring-blue-500/30'),
            {
                ...link('codechef', 'CodeChef', 'https://www.codechef.com/users/', 'CC', 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'),
                profileKey: 'codechef',
                profileHandleField: 'username',
            },
            {
                ...link('codeforces', 'Codeforces', 'https://codeforces.com/profile/', 'CF', 'bg-cyan-500/15 text-cyan-300 ring-cyan-500/30'),
                profileKey: 'codeforces',
                profileHandleField: 'handle',
            },
            link('hackerrank', 'HackerRank', 'https://www.hackerrank.com/profile/', 'HR', 'bg-lime-500/15 text-lime-300 ring-lime-500/30'),
            link('hackerearth', 'HackerEarth', 'https://www.hackerearth.com/@', 'HE', 'bg-indigo-500/15 text-indigo-300 ring-indigo-500/30'),
            link('atcoder', 'AtCoder', 'https://atcoder.jp/users/', 'AC', 'bg-stone-500/15 text-stone-200 ring-stone-500/30'),
            link('algomaster', 'AlgoMaster', 'https://algomaster.io/u/', 'AM', 'bg-violet-500/15 text-violet-300 ring-violet-500/30'),
        ],
    },
];

const ALL_PLATFORMS = PLATFORM_GROUPS.flatMap((g) => g.platforms);

/** Accept either a bare handle or a pasted profile URL. */
// Path words that come before the handle in profile URLs on these sites.
const URL_MARKERS = new Set(['u', 'user', 'users', 'profile', 'profiles', 'submissions', 'code360']);
/**
 * The handle from whatever the member typed: a bare handle, or any common form
 * of the profile URL (with or without https/www, `/u/`, trailing paths, ?query).
 * e.g. leetcode.com/Name/, leetcode.com/u/Name, auth.geeksforgeeks.org/user/Name/practice
 */
export function extractHandle(raw, prefix) {
    const value = String(raw ?? '').trim();
    const looksLikeUrl = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/|$)/i.test(value);
    if (!looksLikeUrl)
        return value.replace(/^@/, '').split(/[/?#\s]/)[0];
    let url;
    try {
        url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    }
    catch {
        return value;
    }
    const segments = url.pathname
        .split('/')
        .map((seg) => {
        try {
            return decodeURIComponent(seg).trim();
        }
        catch {
            return seg.trim();
        }
    })
        .filter(Boolean);
    // Prefer the segment right after the platform's own prefix path (e.g. /u/).
    const prefixPath = (() => {
        try {
            return new URL(prefix).pathname.split('/').filter(Boolean);
        }
        catch {
            return [];
        }
    })();
    let handle;
    if (prefixPath.length && prefixPath.every((p, i) => segments[i]?.toLowerCase() === p.toLowerCase().replace(/^@$/, ''))) {
        handle = segments[prefixPath.length];
    }
    if (!handle) {
        let lastMarker = -1;
        segments.forEach((seg, i) => {
            if (URL_MARKERS.has(seg.toLowerCase()) && i < segments.length - 1)
                lastMarker = i;
        });
        handle = lastMarker >= 0 ? segments[lastMarker + 1] : segments[0];
    }
    return (handle ?? '').replace(/^@/, '');
}

function timeAgo(iso) {
    if (!iso)
        return null;
    const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (sec < 60)
        return 'just now';
    if (sec < 3600)
        return `${Math.floor(sec / 60)} min ago`;
    if (sec < 86400)
        return `${Math.floor(sec / 3600)} h ago`;
    return `${Math.floor(sec / 86400)} d ago`;
}
/** Sync state of one synced platform row: 'ok' | 'error' | 'pending'. */
export function rowSyncState(p, saved, cpProfile, syncErrors) {
    if (!p.profileKey)
        return { state: 'ok', note: null };
    const stats = cpProfile?.[p.profileKey];
    const statsHandle = stats?.[p.profileHandleField];
    const matches = !!statsHandle && statsHandle.toLowerCase() === saved.toLowerCase();
    const freshError = syncErrors?.find((e) => e.startsWith(`${p.name}:`))?.slice(p.name.length + 1).trim();
    if (matches && stats.syncStatus === 'error') {
        return {
            state: 'error',
            note: `Last sync failed: ${freshError || stats.lastError || 'unknown error'}. Showing previous stats.`,
        };
    }
    if (matches) {
        const ago = timeAgo(stats.lastSyncedAt);
        return { state: 'ok', note: ago ? `Synced ${ago}` : null };
    }
    if (freshError)
        return { state: 'error', note: `Sync failed: ${freshError}` };
    return { state: 'pending', note: 'Not synced yet. Press Sync to fetch your stats.' };
}
export function PlatformHandlesPanel({ user, platforms, cpProfile, syncErrors, latestRequest, onSubmit, onCancelRequest, }) {
    const [drafts, setDrafts] = useState({});
    const [busyKey, setBusyKey] = useState(null);
    const [reason, setReason] = useState('');
    const needsApproval = user?.role !== 'core';
    useEffect(() => {
        const next = {};
        for (const p of ALL_PLATFORMS)
            next[p.key] = platforms?.[p.key] ?? '';
        setDrafts(next);
    }, [platforms]);
    const pending = latestRequest?.status === 'pending' ? latestRequest : null;
    const run = async (key, value) => {
        setBusyKey(key);
        try {
            const ok = await onSubmit({ [key]: value, reason: reason.trim() || undefined });
            if (ok)
                setReason('');
        }
        finally {
            setBusyKey(null);
        }
    };
    const handleDelete = (p) => {
        const msg = needsApproval
            ? `Request removal of your ${p.name} handle? This needs approval.`
            : `Remove your ${p.name} handle?`;
        if (window.confirm(msg))
            void run(p.key, '');
    };
    return (<GlimpseCard delayMs={0} className="p-5 sm:p-6">
      <div className="mb-2">
        <h2 className="text-xl font-semibold text-white">Platforms</h2>
        <p className="text-sm text-zinc-400">
          You can update and verify your platform details here.
          {needsApproval && (<span className="text-amber-300/90">
              {' '}
              Changes need{' '}
              {user?.role === 'mentor' ? 'ACM Core' : 'your mentor’s'} approval.
            </span>)}
        </p>
      </div>

      {PLATFORM_GROUPS.map((group, gi) => (<section key={group.title} className={gi > 0 ? 'mt-6 border-t border-zinc-800 pt-6' : 'mt-6'}>
          <h3 className="mb-4 text-base font-semibold text-zinc-100">{group.title}</h3>
          <div className="space-y-3">
            {group.platforms.map((p) => {
                const saved = platforms?.[p.key] ?? '';
                const draft = drafts[p.key] ?? '';
                const dirty = draft.trim() !== saved;
                const sync = rowSyncState(p, saved, cpProfile, syncErrors);
                const pendingValue = pending &&
                    (pending.requestedPlatforms?.[p.key] ?? '') !== saved
                    ? pending.requestedPlatforms?.[p.key] || null
                    : undefined;
                const isBusy = busyKey === p.key;
                return (<div key={p.key} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(150px,200px)_1fr_auto] sm:gap-4">
                  {/* Name */}
                  <a href={saved ? p.prefix + saved : undefined} target="_blank" rel="noreferrer" className={`group flex items-center gap-3 ${saved ? 'cursor-pointer' : 'pointer-events-none'}`}>
                    <PlatformLogo platform={p}/>
                    <span className="font-medium text-zinc-100 group-hover:text-white">
                      {p.name}
                    </span>
                    <ChevronRight className="h-4 w-4 text-zinc-500 transition group-hover:translate-x-0.5 group-hover:text-zinc-300"/>
                  </a>

                  {/* URL input */}
                  <div>
                    <label className="flex min-w-0 items-center rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm focus-within:border-zinc-600">
                      <span className="shrink-0 select-none text-zinc-400">{p.prefix}</span>
                      <input value={draft} onChange={(e) => setDrafts((d) => ({ ...d, [p.key]: e.target.value }))} onBlur={(e) => setDrafts((d) => ({
                        ...d,
                        [p.key]: extractHandle(e.target.value, p.prefix),
                    }))} onKeyDown={(e) => {
                        if (e.key === 'Enter' && dirty && draft.trim()) {
                            e.preventDefault();
                            void run(p.key, extractHandle(draft, p.prefix));
                        }
                    }} placeholder="johndoe" aria-label={`${p.name} handle`} className="ml-1 min-w-0 flex-1 bg-transparent font-mono text-zinc-100 placeholder-zinc-600 outline-none"/>
                    </label>
                    {pendingValue !== undefined && (<p className="mt-1 flex items-center gap-1 text-[11px] text-amber-300/90">
                        <Clock className="h-3 w-3"/>
                        Pending approval:{' '}
                        <span className="font-mono">{pendingValue ?? 'remove handle'}</span>
                      </p>)}
                    {saved && !dirty && p.profileKey && sync.note && (<p className={`mt-1 text-[11px] ${sync.state === 'error'
                        ? 'text-rose-300'
                        : sync.state === 'pending'
                            ? 'text-amber-300/90'
                            : 'text-zinc-500'}`}>
                        {sync.note}
                      </p>)}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-2 sm:w-[104px]">
                    {isBusy ? (<Loader2 className="h-5 w-5 animate-spin text-zinc-400"/>) : saved && !dirty ? (<>
                        {sync.state === 'ok' ? (<span title={p.profileKey ? 'Verified and synced' : 'Linked (stats are not tracked for this platform)'}>
                            <BadgeCheck className="h-7 w-7 fill-emerald-500 text-zinc-950" aria-label="Verified"/>
                          </span>) : (<span title={sync.note ?? ''}>
                            <AlertCircle className={`h-6 w-6 ${sync.state === 'error' ? 'text-rose-400' : 'text-amber-400'}`}/>
                          </span>)}
                        <button type="button" onClick={() => handleDelete(p)} disabled={busyKey !== null} aria-label={`Remove ${p.name} handle`} className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-blue-400 transition hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-50">
                          <Trash2 className="h-4 w-4"/>
                        </button>
                      </>) : (<button type="button" onClick={() => void run(p.key, extractHandle(draft, p.prefix))} disabled={!draft.trim() || !dirty || busyKey !== null} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-1.5 text-sm text-zinc-100 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40">
                        {needsApproval ? 'Request' : 'Submit'}
                      </button>)}
                  </div>
                </div>);
            })}
          </div>
        </section>))}

      {needsApproval && (<div className="mt-6">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason for change (optional, sent with your request)" className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500"/>
        </div>)}

      {latestRequest && (<div className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-zinc-200">
              Latest change request (
              {latestRequest.status === 'pending'
                ? latestRequest.approverRole === 'mentor'
                    ? 'Awaiting Mentor Approval'
                    : 'Awaiting ACM Core Approval'
                : latestRequest.status === 'approved'
                    ? `Approved by ${latestRequest.reviewedByName ?? 'Reviewer'}`
                    : `Rejected by ${latestRequest.reviewedByName ?? 'Reviewer'}`}
              )
            </span>
            <div className="flex items-center gap-2">
              <span className="font-num text-zinc-500">
                {latestRequest.requestedAt.slice(0, 10)}
              </span>
              {latestRequest.status === 'pending' && (<button type="button" onClick={() => onCancelRequest(latestRequest.id)} className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-rose-500/40 hover:text-rose-300">
                  Cancel
                </button>)}
            </div>
          </div>
          {latestRequest.reviewerComment && (<p className="mt-1 text-zinc-400">Note: {latestRequest.reviewerComment}</p>)}
        </div>)}

      <p className="mt-5 flex items-center gap-2 text-xs text-zinc-400">
        <AlertCircle className="h-4 w-4 shrink-0 text-amber-400"/>
        Press Sync (top right) to refresh LeetCode, Codeforces and CodeChef stats. Amber means not synced yet; red means the last sync failed, so check the handle spelling and that the profile is public. Other platforms are saved as links.
      </p>
    </GlimpseCard>);
}
