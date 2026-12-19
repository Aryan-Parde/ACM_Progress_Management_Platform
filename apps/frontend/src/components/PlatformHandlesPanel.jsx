import { useEffect, useRef, useState } from 'react';
import { AlertCircle, BadgeCheck, ChevronRight, Clock, Loader2, Trash2 } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';
import { PlatformLogo } from './PlatformLogo';
import { safeHttpUrl } from '../utils/safeUrl';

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
            link('github', 'GitHub', 'https://github.com/', 'GH', 'bg-slate-900/10 text-[#1C252E] ring-slate-300'),
        ],
    },
    {
        title: 'Machine Learning Platforms',
        platforms: [
            link('tensortonic', 'TensorTonic', 'https://www.tensortonic.com/profile/', 'TT', 'bg-teal-500/15 text-teal-700 ring-teal-500/30'),
            link('kaggle', 'Kaggle', 'https://www.kaggle.com/', 'K', 'bg-sky-500/15 text-[#006C9C] ring-sky-500/30'),
        ],
    },
    {
        title: 'Problem Solving',
        platforms: [
            {
                ...link('leetcode', 'LeetCode', 'https://leetcode.com/u/', 'LC', 'bg-[#FFAB00]/15 text-[#B76E00] ring-amber-400/40'),
                profileKey: 'leetcode',
                profileHandleField: 'username',
            },
            link('codestudio', 'CodeStudio', 'https://www.naukri.com/code360/profile/', 'CS', 'bg-orange-500/15 text-orange-700 ring-orange-400/40'),
            // GeeksforGeeks: stats integration not yet available — hidden until backend support is added.
            // link('geeksforgeeks', 'GeeksforGeeks', 'https://www.geeksforgeeks.org/user/', 'GfG', 'bg-[#006FEE]/15 text-[#0052CC] ring-blue-400/40'),
            link('interviewbit', 'InterviewBit', 'https://www.interviewbit.com/profile/', 'IB', 'bg-blue-500/15 text-blue-700 ring-blue-400/40'),
            {
                ...link('codechef', 'CodeChef', 'https://www.codechef.com/users/', 'CC', 'bg-[#006FEE]/15 text-[#0052CC] ring-blue-400/40'),
                profileKey: 'codechef',
                profileHandleField: 'username',
            },
            {
                ...link('codeforces', 'Codeforces', 'https://codeforces.com/profile/', 'CF', 'bg-[#00B8D9]/15 text-[#006C9C] ring-sky-400/40'),
                profileKey: 'codeforces',
                profileHandleField: 'handle',
            },
            link('hackerrank', 'HackerRank', 'https://www.hackerrank.com/profile/', 'HR', 'bg-lime-500/15 text-lime-700 ring-lime-400/40'),
            link('hackerearth', 'HackerEarth', 'https://www.hackerearth.com/@', 'HE', 'bg-indigo-500/15 text-indigo-700 ring-indigo-400/40'),
            link('atcoder', 'AtCoder', 'https://atcoder.jp/users/', 'AC', 'bg-stone-500/15 text-stone-700 ring-stone-400/40'),
            link('algomaster', 'AlgoMaster', 'https://algomaster.io/u/', 'AM', 'bg-violet-500/15 text-violet-700 ring-violet-400/40'),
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
    const looksLikeUrl = /^(https?:\/\/)[^\s]+/i.test(value) ||
        /^([a-z0-9-]+\.)+(com|org|net|io|dev|in|jp|me|co|edu|app|ai)(:\d+)?(\/|$)/i.test(value) ||
        /^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?\//i.test(value);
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
    const cleanedSaved = String(saved ?? '').trim().toLowerCase();
    const stats = cpProfile?.[p.profileKey];
    const statsHandle = String(stats?.[p.profileHandleField] ?? cpProfile?.handles?.[p.key] ?? '').trim().toLowerCase();
    const matches = Boolean(cleanedSaved && stats && statsHandle && statsHandle === cleanedSaved);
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
/** What each box shows: the handle waiting for approval if there is one, else the saved one. */
export function shownHandles(platforms, pending) {
    const source = pending?.requestedPlatforms ?? platforms;
    return Object.fromEntries(ALL_PLATFORMS.map((p) => [p.key, source?.[p.key] ?? '']));
}
export function PlatformHandlesPanel({ user, platforms, cpProfile, syncErrors, latestRequest, onSubmit, onCancelRequest, }) {
    const [drafts, setDrafts] = useState({});
    const [busyKey, setBusyKey] = useState(null);
    const [reason, setReason] = useState('');
    const needsApproval = user?.role !== 'core';
    const pending = latestRequest?.status === 'pending' ? latestRequest : null;
    const shown = shownHandles(platforms, pending);
    const shownRef = useRef({});
    // Reset only rows whose saved or requested handle changed, so a reload
    // after submitting one link keeps what is typed in the others.
    useEffect(() => {
        const changed = {};
        for (const p of ALL_PLATFORMS) {
            if (shownRef.current[p.key] !== shown[p.key])
                changed[p.key] = shown[p.key];
        }
        shownRef.current = shown;
        setDrafts((d) => ({ ...d, ...changed }));
    }, [platforms, latestRequest]);
    const run = async (key, value) => {
        setBusyKey(key);
        try {
            const ok = await onSubmit({ [key]: value, reason: reason.trim() || undefined });
            if (ok) {
                setReason('');
                setDrafts((d) => ({ ...d, [key]: shownRef.current[key] ?? '' }));
            }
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
        <h2 className="text-xl font-bold text-[#1C252E]">Platforms</h2>
        <p className="text-sm text-[#637381]">
          You can update and verify your platform details here.
          {needsApproval && (<span className="font-medium text-[#B76E00]">
              {' '}
              Changes need{' '}
              {user?.role === 'mentor' || !user?.mentorId ? 'ACM Core' : 'your mentor’s'} approval.
            </span>)}
        </p>
      </div>

      {PLATFORM_GROUPS.map((group, gi) => (<section key={group.title} className={gi > 0 ? 'mt-6 border-t border-slate-200/80 pt-6' : 'mt-6'}>
          <h3 className="mb-4 text-base font-bold text-[#1C252E]">{group.title}</h3>
          <div className="space-y-3">
            {group.platforms.map((p) => {
                const saved = platforms?.[p.key] ?? '';
                const draft = drafts[p.key] ?? '';
                const dirty = draft.trim() !== shown[p.key];
                const isPending = shown[p.key] !== saved;
                // Going back to the saved handle takes this link out of the request.
                const isUndo = isPending && draft.trim() === saved;
                const sync = rowSyncState(p, saved, cpProfile, syncErrors);
                const isBusy = busyKey === p.key;
                return (<div key={p.key} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(150px,200px)_1fr_auto] sm:gap-4">
                  {/* Name */}
                  <a href={saved ? safeHttpUrl(p.prefix + encodeURIComponent(saved)) ?? undefined : undefined} target="_blank" rel="noreferrer" className={`group flex items-center gap-3 ${saved ? 'cursor-pointer' : 'pointer-events-none'}`}>
                    <PlatformLogo platform={p}/>
                    <span className="font-semibold text-[#1C252E] group-hover:text-[#0052CC]">
                      {p.name}
                    </span>
                    <ChevronRight className="h-4 w-4 text-[#919EAB] transition group-hover:translate-x-0.5 group-hover:text-[#006FEE]"/>
                  </a>

                  {/* URL input */}
                  <div>
                    <label className="flex min-w-0 items-center rounded-xl border border-slate-200 bg-[#F9FAFB] px-3 py-2 text-sm focus-within:border-[#006FEE] focus-within:bg-white">
                      <span className="shrink-0 select-none text-[#637381]">{p.prefix}</span>
                      <input value={draft} onChange={(e) => setDrafts((d) => ({ ...d, [p.key]: e.target.value }))} onBlur={(e) => setDrafts((d) => ({
                        ...d,
                        [p.key]: extractHandle(e.target.value, p.prefix),
                    }))} onKeyDown={(e) => {
                        if (e.key === 'Enter' && dirty && (draft.trim() || isUndo)) {
                            e.preventDefault();
                            void run(p.key, extractHandle(draft, p.prefix));
                        }
                    }} placeholder="johndoe" aria-label={`${p.name} handle`} className="ml-1 min-w-0 flex-1 bg-transparent font-mono text-[#1C252E] placeholder:text-[#919EAB] outline-none"/>
                    </label>
                    {isPending && (<p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[#B76E00]">
                        <Clock className="h-3 w-3"/>
                        Pending approval:{' '}
                        <span className="font-mono">{shown[p.key] || 'remove handle'}</span>
                      </p>)}
                    {saved && !dirty && !isPending && p.profileKey && sync.note && (<p className={`mt-1 text-[11px] ${sync.state === 'error'
                        ? 'text-[#B71D18]'
                        : sync.state === 'pending'
                            ? 'text-[#B76E00]'
                            : 'text-[#637381]'}`}>
                        {sync.note}
                      </p>)}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-2 sm:w-[104px]">
                    {isBusy ? (<Loader2 className="h-5 w-5 animate-spin text-[#637381]"/>) : saved && !dirty && !isPending ? (<>
                        {sync.state === 'ok' ? (<span title={p.profileKey ? 'Verified and synced' : 'Linked (stats are not tracked for this platform)'}>
                            <BadgeCheck className="h-7 w-7 fill-[#006FEE] text-white" aria-label="Verified"/>
                          </span>) : (<span title={sync.note ?? ''}>
                            <AlertCircle className={`h-6 w-6 ${sync.state === 'error' ? 'text-[#FF5630]' : 'text-[#FFAB00]'}`}/>
                          </span>)}
                        <button type="button" onClick={() => handleDelete(p)} disabled={busyKey !== null} aria-label={`Remove ${p.name} handle`} className="rounded-lg border border-slate-200 bg-white p-2 text-[#637381] transition hover:border-rose-200 hover:bg-[#FF5630]/10 hover:text-[#B71D18] disabled:opacity-50">
                          <Trash2 className="h-4 w-4"/>
                        </button>
                      </>) : (<button type="button" onClick={() => void run(p.key, extractHandle(draft, p.prefix))} disabled={(!draft.trim() && !isUndo) || !dirty || busyKey !== null} className="w-full rounded-lg bg-[#006FEE] px-4 py-1.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0052CC] disabled:cursor-not-allowed disabled:opacity-40">
                        {isUndo ? 'Undo' : isPending && !dirty ? 'Requested' : needsApproval ? 'Request' : 'Submit'}
                      </button>)}
                  </div>
                </div>);
            })}
          </div>
        </section>))}

      {needsApproval && (<div className="mt-6">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason for change (optional, sent with your request)" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
        </div>)}

      {latestRequest && (<div className="mt-4 rounded-xl border border-slate-200 bg-[#F9FAFB] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#1C252E]">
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
              <span className="font-num text-[#637381]">
                {latestRequest.requestedAt.slice(0, 10)}
              </span>
              {latestRequest.status === 'pending' && (<button type="button" onClick={() => onCancelRequest(latestRequest.id)} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-[#637381] hover:border-rose-200 hover:text-[#B71D18]">
                  Cancel
                </button>)}
            </div>
          </div>
          {latestRequest.reviewerComment && (<p className="mt-1 text-[#637381]">Note: {latestRequest.reviewerComment}</p>)}
        </div>)}

      <p className="mt-5 flex items-center gap-2 text-xs text-[#637381]">
        <AlertCircle className="h-4 w-4 shrink-0 text-[#FFAB00]"/>
        Press Sync (top right) to refresh LeetCode, Codeforces and CodeChef stats. Amber means not synced yet; red means the last sync failed — check the handle spelling and that the profile is public. All other platforms are saved as profile links only.
      </p>
    </GlimpseCard>);
}
