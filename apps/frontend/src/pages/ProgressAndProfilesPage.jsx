import { useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, } from 'recharts';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { GlimpseCard } from '../components/GlimpseCard';
import { RecentContestsPanel } from '../components/RecentContestsPanel';
import { SyncButton } from '../components/SyncButton';
import { PlatformHandlesPanel } from '../components/PlatformHandlesPanel';
import { hasSyncableProfile, linkedCpProfile } from '../services/linkedProfiles';
import { AwardsCard, ContestRankingsCard, ContestsAttendedCard, ProblemsSolvedCard, TopicAnalysisCard, } from '../components/ProgressStatsCards';
import { inferStudyYear, STUDY_YEAR_OPTIONS } from '../utils/studyYear';
// Rated platforms on this page, mapped to their handle key on My Profiles.
const RATED_PLATFORM_KEYS = { LeetCode: 'leetcode', Codeforces: 'codeforces', CodeChef: 'codechef' };
const PLATFORM_RATING_FIELD = {
    LeetCode: 'leetcodeRating',
    Codeforces: 'codeforcesRating',
    CodeChef: 'codechefRating',
};
function buildRatingProgression(contests, snapshots, cpProfile) {
    const byDate = new Map();
    const ensure = (date) => {
        let row = byDate.get(date);
        if (!row) {
            row = {
                date,
                leetcodeRating: null,
                codeforcesRating: null,
                codechefRating: null,
            };
            byDate.set(date, row);
        }
        return row;
    };
    for (const c of contests) {
        if (c.ratingAfter == null || c.platform === 'ACM')
            continue;
        const field = PLATFORM_RATING_FIELD[c.platform];
        if (!field)
            continue;
        ensure(c.date)[field] = c.ratingAfter;
    }
    for (const s of snapshots) {
        const row = ensure(s.date);
        if (s.leetcodeRating != null && row.leetcodeRating === null) {
            row.leetcodeRating = s.leetcodeRating;
        }
        if (s.codeforcesRating != null && row.codeforcesRating === null) {
            row.codeforcesRating = s.codeforcesRating;
        }
        if (s.codechefRating != null && row.codechefRating === null) {
            row.codechefRating = s.codechefRating;
        }
    }
    if (cpProfile) {
        const row = ensure((cpProfile.updatedAt || new Date().toISOString()).slice(0, 10));
        const lcRating = cpProfile.leetcode?.contestRating ?? null;
        const cfRating = cpProfile.codeforces?.rating ?? null;
        const ccRating = cpProfile.codechef?.rating ?? null;
        if (lcRating !== null) {
            row.leetcodeRating = lcRating;
        }
        if (cfRating !== null) {
            row.codeforcesRating = cfRating;
        }
        if (ccRating !== null) {
            row.codechefRating = ccRating;
        }
    }
    return Array.from(byDate.values())
        .filter((p) => p.leetcodeRating !== null ||
        p.codeforcesRating !== null ||
        p.codechefRating !== null)
        .sort((a, b) => a.date.localeCompare(b.date));
}
const MONTH_NAMES = [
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
function formatMonthTick(dateStr) {
    const parts = dateStr.split('-');
    const monthIdx = Number(parts[1]) - 1;
    return MONTH_NAMES[monthIdx] ?? dateStr;
}
function getFirstDatePerMonth(points) {
    const seen = new Set();
    const ticks = [];
    for (const p of points) {
        const ym = p.date.slice(0, 7);
        if (!seen.has(ym)) {
            seen.add(ym);
            ticks.push(p.date);
        }
    }
    return ticks;
}
const DEFAULT_GRAPH_SETTINGS = {
    chartHeight: 260,
    chartWidthPct: 100,
    yScaleMode: 'auto',
};
function graphSettingsKey(userId) {
    return `acm_progress_graph_settings:${userId}`;
}
function loadGraphSettings(userId) {
    if (!userId || typeof window === 'undefined')
        return DEFAULT_GRAPH_SETTINGS;
    try {
        const raw = window.localStorage.getItem(graphSettingsKey(userId));
        if (!raw)
            return DEFAULT_GRAPH_SETTINGS;
        const parsed = JSON.parse(raw);
        return {
            chartHeight: typeof parsed.chartHeight === 'number' &&
                parsed.chartHeight >= 160 &&
                parsed.chartHeight <= 540
                ? parsed.chartHeight
                : DEFAULT_GRAPH_SETTINGS.chartHeight,
            chartWidthPct: typeof parsed.chartWidthPct === 'number' &&
                parsed.chartWidthPct >= 50 &&
                parsed.chartWidthPct <= 200
                ? parsed.chartWidthPct
                : DEFAULT_GRAPH_SETTINGS.chartWidthPct,
            yScaleMode: parsed.yScaleMode === 'zero' || parsed.yScaleMode === 'auto'
                ? parsed.yScaleMode
                : DEFAULT_GRAPH_SETTINGS.yScaleMode,
        };
    }
    catch {
        return DEFAULT_GRAPH_SETTINGS;
    }
}
const RATING_SERIES = [
    {
        id: 'LeetCode',
        key: 'leetcodeRating',
        name: 'LeetCode',
        color: '#FFAB00',
        pillActive: 'border-[#FFAB00]/50 bg-[#FFAB00]/15 text-[#B76E00]',
        dot: 'bg-[#FFAB00]',
    },
    {
        id: 'Codeforces',
        key: 'codeforcesRating',
        name: 'Codeforces',
        color: '#00B8D9',
        pillActive: 'border-[#00B8D9]/50 bg-[#00B8D9]/15 text-[#006C9C]',
        dot: 'bg-[#00B8D9]',
    },
    {
        id: 'CodeChef',
        key: 'codechefRating',
        name: 'CodeChef',
        color: '#006FEE',
        pillActive: 'border-[#006FEE]/50 bg-[#006FEE]/15 text-[#0052CC]',
        dot: 'bg-[#006FEE]',
    },
];
export function ProgressAndProfilesPage({ tab = 'progress', onNavigate, }) {
    const { user, refreshUser } = useAuth();
    const [data, setData] = useState(null);
    const [myChangeRequests, setMyChangeRequests] = useState([]);
    const [syncing, setSyncing] = useState(false);
    const [editingGraphs, setEditingGraphs] = useState(false);
    const [focusedSeries, setFocusedSeries] = useState(null);
    const [graphSettings, setGraphSettings] = useState(() => loadGraphSettings(user?.id));
    const [message, setMessage] = useState(null);
    const [syncErrors, setSyncErrors] = useState([]);
    const [error, setError] = useState(null);
    const [studyYear, setStudyYear] = useState(() => inferStudyYear(user));
    const [savingYear, setSavingYear] = useState(false);
    useEffect(() => {
        setStudyYear(inferStudyYear(user));
    }, [user?.id, user?.year, user?.academicYear]);
    useEffect(() => {
        setGraphSettings(loadGraphSettings(user?.id));
    }, [user?.id]);
    const updateGraphSettings = (updater) => {
        setGraphSettings((prev) => {
            const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
            if (user?.id && typeof window !== 'undefined') {
                try {
                    window.localStorage.setItem(graphSettingsKey(user.id), JSON.stringify(next));
                }
                catch {
                    // ignore storage quota errors
                }
            }
            return next;
        });
    };
    const load = async () => {
        if (!user)
            return;
        setError(null);
        try {
            const [res, reqRes] = await Promise.all([
                apiRequest(`/analytics/member/${user.id}`),
                apiRequest('/profiles/change-requests').catch(() => ({ myRequests: [] })),
            ]);
            setData(res);
            setMyChangeRequests(reqRes.myRequests ?? []);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load profile analytics');
        }
    };
    useEffect(() => {
        void load();
    }, [user?.id]);
    useEffect(() => {
        if (!message && (!error || !data))
            return;
        const timer = window.setTimeout(() => {
            setMessage(null);
            if (data)
                setError(null);
        }, 5000);
        return () => window.clearTimeout(timer);
    }, [message, error, data]);
    const handleSaveYear = async (e) => {
        e.preventDefault();
        if (!studyYear) {
            setError('Please select your year (1st, 2nd, 3rd, or 4th).');
            return;
        }
        setError(null);
        setMessage(null);
        setSavingYear(true);
        try {
            await apiRequest('/auth/profile', {
                method: 'PATCH',
                body: JSON.stringify({ year: studyYear }),
            });
            await refreshUser();
            await load();
            setMessage(`Profile year updated to ${studyYear} Year for leaderboards.`);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to update year');
        }
        finally {
            setSavingYear(false);
        }
    };
    const handleSaveHandles = async (payload) => {
        setError(null);
        setMessage(null);
        setSyncing(true);
        try {
            const res = await apiRequest('/profiles/connect', {
                method: 'POST',
                body: JSON.stringify(payload),
            });
            await refreshUser();
            await load();
            if (res.changed === false) {
                setMessage(myChangeRequests[0]?.status === 'pending'
                    ? 'Pending profile change request cancelled.'
                    : 'No changes detected in your platform handles.');
            }
            else if (res.pendingApproval && res.request) {
                setMessage(res.request.approverRole === 'mentor'
                    ? 'Profile change request sent to your mentor for approval.'
                    : 'Profile change request sent to ACM Core for approval.');
            }
            else {
                setMessage('Platform handle saved and synced!');
            }
            return true;
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Request failed');
            return false;
        }
        finally {
            setSyncing(false);
        }
    };
    const handleCancelRequest = async (requestId) => {
        setError(null);
        try {
            await apiRequest(`/profiles/change-requests/${requestId}`, {
                method: 'DELETE',
            });
            setMessage('Pending profile change request cancelled.');
            await load();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to cancel request');
        }
    };
    if (error && !data) {
        return (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-3 text-sm font-medium text-[#B71D18]">
        {error}
      </div>);
    }
    if (!data) {
        return (<div className="py-12 text-center text-sm text-[#637381]">
        Loading analytics...
      </div>);
    }
    // The Progress tab follows the profiles linked on My Profiles: a rated
    // platform only appears once the member has saved a handle for it.
    const isLinked = (platform) => !!(data.member?.platforms?.[RATED_PLATFORM_KEYS[platform]] ?? '').trim();
    const linkedSeries = RATING_SERIES.filter((s) => isLinked(s.id));
    // Progress only uses stats for the handles saved on My Profiles.
    const linkedCp = linkedCpProfile(data.member?.platforms, data.cpProfile).profile;
    const ratingProgression = buildRatingProgression(data.contests, data.snapshots, linkedCp)
        .filter((row) => linkedSeries.some((s) => row[s.key] !== null));
    const activeMeta = focusedSeries
        ? linkedSeries.find((s) => s.id === focusedSeries)
        : undefined;
    const visibleSeries = activeMeta ? [activeMeta] : linkedSeries;
    const displayedProgression = activeMeta
        ? ratingProgression.filter((p) => p[activeMeta.key] !== null)
        : ratingProgression;
    const monthTicks = getFirstDatePerMonth(displayedProgression);
    const linkedKeys = new Set(Object.entries(data.member?.platforms ?? {})
        .filter(([, handle]) => (handle ?? '').trim())
        .map(([key]) => key));
    return (<div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C252E]">
            {tab === 'profiles'
            ? 'Programming Platform Profiles'
            : 'My Progress & Analytics'}
          </h1>
          <p className="text-sm text-[#637381]">
            {tab === 'profiles'
            ? 'Link your coding, development and ML profiles in one place.'
            : 'Rating progression, topic mastery, contest history, and daily sync.'}
          </p>
        </div>
        {user && (<SyncButton userId={user.id} disabled={syncing || (user.role === 'mentor' && !hasSyncableProfile(data.member?.platforms))} onSyncComplete={async (res) => {
                setError(null);
                setSyncErrors(res.errors ?? []);
                await load();
                setMessage(res.success
                    ? 'Profiles synchronized successfully.'
                    : `Completed with warnings: ${res.errors.join('; ')}`);
            }} onSyncError={(msg) => {
                setMessage(null);
                setError(msg);
            }}/>)}
      </div>

      {message && (<div className="rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/10 px-4 py-2.5 text-sm font-medium text-[#0052CC]">
          {message}
        </div>)}
      {error && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
          {error}
        </div>)}

      {tab === 'profiles' && (<>
          <GlimpseCard delayMs={0} className="p-5">
            <form onSubmit={handleSaveYear} className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#1C252E]">
                  Academic Study Year
                </h2>
                <p className="text-xs text-[#637381]">
                  Select your current year (1st, 2nd, 3rd, or 4th). This places you in the matching year leaderboard.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Study Year" value={studyYear} onChange={(e) => setStudyYear(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                  <option value="">Select Year</option>
                  {STUDY_YEAR_OPTIONS.map((opt) => (<option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>))}
                </select>
                <button type="submit" disabled={savingYear || !studyYear} className="rounded-lg bg-[#006FEE] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50">
                  {savingYear ? 'Saving...' : 'Save Year'}
                </button>
              </div>
            </form>
          </GlimpseCard>
          <PlatformHandlesPanel user={user} platforms={data.member.platforms} cpProfile={data.cpProfile} syncErrors={syncErrors} latestRequest={myChangeRequests[0]} onSubmit={handleSaveHandles} onCancelRequest={(id) => void handleCancelRequest(id)}/>
        </>)}

      {/* Rating Progression Chart (Progress tab only) */}
      {tab === 'progress' && (<GlimpseCard delayMs={0} className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#1C252E]">
            Rating Progression
          </h2>

          <button type="button" onClick={() => setEditingGraphs((v) => !v)} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${editingGraphs
                ? 'border-[#006FEE]/40 bg-[#006FEE]/12 text-[#0052CC]'
                : 'border-slate-200 bg-white text-[#637381] hover:border-slate-300 hover:text-[#1C252E]'}`}>
            <SlidersHorizontal className="h-3.5 w-3.5"/>
            {editingGraphs ? 'Done' : 'Graph Settings'}
          </button>
        </div>

        {editingGraphs && (<div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-2 text-xs text-[#637381]">
            <label className="flex items-center gap-1.5">
              <span>Vertical</span>
              <input type="range" min={160} max={540} step={10} value={graphSettings.chartHeight} onChange={(e) => updateGraphSettings({ chartHeight: Number(e.target.value) })} className="h-1.5 w-24 cursor-pointer accent-[#006FEE]" aria-label="Graph vertical height"/>
              <span className="font-num w-11 text-[#1C252E]">
                {graphSettings.chartHeight}px
              </span>
            </label>

            <label className="flex items-center gap-1.5">
              <span>Horizontal</span>
              <input type="range" min={50} max={200} step={5} value={graphSettings.chartWidthPct} onChange={(e) => updateGraphSettings({ chartWidthPct: Number(e.target.value) })} className="h-1.5 w-24 cursor-pointer accent-[#006FEE]" aria-label="Graph horizontal width scale"/>
              <span className="font-num w-10 text-[#1C252E]">
                {graphSettings.chartWidthPct}%
              </span>
            </label>

            <button type="button" onClick={() => updateGraphSettings((prev) => ({
                    ...prev,
                    yScaleMode: prev.yScaleMode === 'auto' ? 'zero' : 'auto',
                }))} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1C252E] transition hover:border-[#006FEE]/40 hover:text-[#0052CC]">
              Y-Scale: {graphSettings.yScaleMode === 'auto' ? 'Auto' : '0–Max'}
            </button>

            {(graphSettings.chartHeight !== DEFAULT_GRAPH_SETTINGS.chartHeight ||
                    graphSettings.chartWidthPct !== DEFAULT_GRAPH_SETTINGS.chartWidthPct ||
                    graphSettings.yScaleMode !== DEFAULT_GRAPH_SETTINGS.yScaleMode) && (<button type="button" onClick={() => updateGraphSettings(DEFAULT_GRAPH_SETTINGS)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-[#637381] transition hover:text-[#1C252E]">
                Reset
              </button>)}
          </div>)}

        {displayedProgression.length === 0 ? (<div className="flex h-64 items-center justify-center text-sm text-[#919EAB]">
            {focusedSeries
                    ? `No rated contests recorded for ${focusedSeries}.`
                    : linkedSeries.length === 0
                        ? 'Link LeetCode, Codeforces or CodeChef in My Profiles to plot rating progression.'
                        : 'Sync your linked profiles to plot rating progression.'}
          </div>) : (<div className="w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div style={{
                    width: `${graphSettings.chartWidthPct}%`,
                    height: `${graphSettings.chartHeight}px`,
                }} className="mx-auto min-w-[280px]">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <LineChart data={displayedProgression}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--minimals-chart-grid)"/>
                  <XAxis dataKey="date" ticks={monthTicks} tickFormatter={formatMonthTick} stroke="var(--minimals-chart-axis)" fontSize={11}/>
                  <YAxis stroke="var(--minimals-chart-axis)" fontSize={11} tick={{ fontFamily: 'Public Sans, Rubik, Inter, sans-serif' }} domain={graphSettings.yScaleMode === 'auto'
                    ? ['auto', 'auto']
                    : [0, 'auto']}/>
                  <Tooltip contentStyle={{
                    backgroundColor: 'var(--minimals-tooltip-bg)',
                    borderColor: 'var(--minimals-tooltip-border)',
                    borderRadius: '12px',
                    color: 'var(--minimals-ink)',
                }}/>
                  {visibleSeries.map((series) => (<Line key={series.key} type="monotone" dataKey={series.key} name={series.name} stroke={series.color} strokeWidth={2} dot={{ r: 3 }} connectNulls/>))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>)}

        {/* Classic Interactive Platform Selector Legend */}
        {ratingProgression.length > 0 && (<div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 border-t border-slate-200/80 pt-3.5">
            <button type="button" onClick={() => setFocusedSeries(null)} className={`rounded-full border px-3 py-1 text-xs font-medium tracking-wide transition ${focusedSeries === null
                    ? 'border-[#1C252E] bg-[#1C252E] text-white'
                    : 'border-slate-200 bg-white text-[#637381] hover:border-slate-300 hover:text-[#1C252E]'}`}>
              All Platforms
            </button>

            {linkedSeries.map((series) => {
                    const isSelected = focusedSeries === series.id;
                    const isDimmed = focusedSeries !== null && !isSelected;
                    return (<button key={series.id} type="button" onClick={() => setFocusedSeries((prev) => prev === series.id ? null : series.id)} aria-pressed={isSelected} className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-medium tracking-wide transition ${isSelected
                            ? series.pillActive
                            : isDimmed
                                ? 'border-slate-200 bg-[#F9FAFB] text-[#919EAB] opacity-65 hover:opacity-100 hover:text-[#1C252E]'
                                : 'border-slate-200 bg-white text-[#1C252E] hover:border-slate-300'}`}>
                  <span className={`h-0.5 w-3.5 rounded-full ${series.dot}`}/>
                  {series.name}
                </button>);
                })}
          </div>)}
        </GlimpseCard>)}

      {/* Contest, problem, topic and badge stats (Progress tab only) */}
      {tab === 'progress' && (<div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0 space-y-6">
            <ContestsAttendedCard contests={data.contests} linkedKeys={linkedKeys} delayMs={200}/>
            <ContestRankingsCard cpProfile={linkedCp} contests={data.contests} linkedKeys={linkedKeys} delayMs={400}/>
          </div>
          <div className="min-w-0 space-y-6">
            <ProblemsSolvedCard cpProfile={linkedCp} linkedKeys={linkedKeys} delayMs={300}/>
            <AwardsCard cpProfile={linkedCp} linkedKeys={linkedKeys} delayMs={500}/>
          </div>
          <div className="min-w-0 space-y-6 md:col-span-2 lg:col-span-1">
            <TopicAnalysisCard cpProfile={linkedCp} linkedKeys={linkedKeys} delayMs={400}/>
          </div>
        </div>)}

      {tab === 'progress' && <RecentContestsPanel contests={data.contests}/>}
    </div>);
}
