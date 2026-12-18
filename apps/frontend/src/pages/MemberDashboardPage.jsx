import { useEffect, useState } from 'react';
import { BadgeCheck, CalendarClock, ExternalLink, Flame, Megaphone, Users, } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { computeCombinedActivityStats, } from '../components/ActivityHeatmap';
import { CodingActivityOverview } from '../components/CodingActivityOverview';
import { ActivityViewSwitch, DevelopmentOverview, linkedGithub } from '../components/DevelopmentOverview';
import { LinkedPlatformsCard } from '../components/LinkedPlatformsCard';
import { GlimpseCard } from '../components/GlimpseCard';
import { PotdRevealControls } from '../components/PotdRevealControls';
import { SyncButton } from '../components/SyncButton';
import { hasSyncableProfile, linkedCpProfile } from '../services/linkedProfiles';
import { safeHttpUrl } from '../utils/safeUrl';
function formatNextContestCountdown(startIso, endIso, nowMs) {
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    if (nowMs >= startMs && nowMs <= endMs)
        return 'LIVE NOW';
    const diffMin = Math.max(0, Math.floor((startMs - nowMs) / 60_000));
    const days = Math.floor(diffMin / (60 * 24));
    const hours = Math.floor((diffMin % (60 * 24)) / 60);
    const mins = diffMin % 60;
    if (days > 0)
        return `In ${days}d ${hours}h`;
    if (hours > 0)
        return `In ${hours}h ${mins}m`;
    return `In ${mins}m`;
}
/** Personal dashboard for members and mentors. Mentors run POTDs, so they don't submit them. */
export function MemberDashboardPage({ onNavigate, }) {
    const { user } = useAuth();
    const isMentor = user?.role === 'mentor';
    const [activityView, setActivityView] = useState('coding');
    const [menteeCount, setMenteeCount] = useState(null);
    const [profileData, setProfileData] = useState(null);
    const [todayPotd, setTodayPotd] = useState(null);
    const [calendarEvents, setCalendarEvents] = useState(null);
    const [notices, setNotices] = useState([]);
    const [unreadNotices, setUnreadNotices] = useState(0);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(null);
    const [syncMessage, setSyncMessage] = useState(null);
    const [syncError, setSyncError] = useState(null);
    const loadDashboard = async () => {
        if (!user)
            return;
        setLoadError(null);
        // Secondary data (contest calendar, notices) loads in the background so
        // the page renders as soon as the member's own profile is available.
        apiRequest('/analytics/contests/calendar')
            .then((cal) => setCalendarEvents(cal.events ?? []))
            .catch(() => setCalendarEvents([]));
        apiRequest('/notifications')
            .then((notifRes) => {
            const list = notifRes.notifications ?? [];
            setNotices(list);
            setUnreadNotices(list.filter((n) => !n.read).length);
        })
            .catch(() => { });
        if (isMentor) {
            apiRequest('/mentors')
                .then((res) => setMenteeCount(res.mentors.find((m) => m.id === user.id)?.assignedCount ?? 0))
                .catch(() => { });
        }
        try {
            const [p, potd] = await Promise.all([
                apiRequest(`/profiles/${user.id}`),
                apiRequest('/potd/today'),
            ]);
            setProfileData(p);
            setTodayPotd(potd);
        }
        catch (err) {
            setLoadError(err instanceof Error ? err.message : 'Failed to load dashboard data.');
        }
    };
    const handleMarkAllNoticesRead = async () => {
        try {
            await apiRequest('/notifications/read-all', { method: 'POST' });
            setNotices((prev) => prev.map((n) => ({ ...n, read: true })));
            setUnreadNotices(0);
        }
        catch {
            // ignore transient error
        }
    };
    const handleMarkNoticeRead = async (id) => {
        try {
            await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
            setNotices((prev) => {
                const next = prev.map((n) => (n.id === id ? { ...n, read: true } : n));
                setUnreadNotices(next.filter((n) => !n.read).length);
                return next;
            });
        }
        catch {
            // ignore transient error
        }
    };
    useEffect(() => {
        if (!user)
            return;
        void loadDashboard().finally(() => setLoading(false));
    }, [user]);
    // A handle linked on My Profiles with no matching stats (just added or
    // changed) is synced automatically, once per handle set per browser session.
    useEffect(() => {
        if (!profileData || !user)
            return;
        const { needsSync } = linkedCpProfile(profileData.member.platforms, profileData.cpProfile);
        if (needsSync.length === 0)
            return;
        const marker = `autoSync:${user.id}:${needsSync.map((k) => `${k}=${profileData.member.platforms[k]}`).join(',')}`;
        try {
            if (window.sessionStorage.getItem(marker))
                return;
            window.sessionStorage.setItem(marker, '1');
        }
        catch {
            // storage unavailable: still try once for this render
        }
        setSyncMessage('Syncing newly linked profiles…');
        apiRequest(`/profiles/${user.id}/sync`, { method: 'POST' })
            .then(() => loadDashboard())
            .then(() => setSyncMessage('Linked profiles synced.'))
            .catch(() => setSyncMessage(null));
    }, [profileData, user]);
    useEffect(() => {
        const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
        return () => window.clearInterval(timer);
    }, []);
    useEffect(() => {
        if (!syncMessage && !syncError)
            return;
        const timer = window.setTimeout(() => {
            setSyncMessage(null);
            setSyncError(null);
        }, 5000);
        return () => window.clearTimeout(timer);
    }, [syncMessage, syncError]);
    if (loading) {
        return (<div className="py-12 text-center text-sm text-[#637381]">
        Loading your ACM Ascent dashboard...
      </div>);
    }
    if (!profileData) {
        return (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-3 text-sm font-medium text-[#B71D18]">
        {loadError || 'Unable to load your ACM Ascent dashboard.'}
        <button type="button" onClick={() => { setLoading(true); void loadDashboard().finally(() => setLoading(false)); }} className="ml-3 underline">
          Retry
        </button>
      </div>);
    }
    // Only stats for the handles saved on My Profiles.
    const cp = linkedCpProfile(profileData.member.platforms, profileData.cpProfile).profile;
    const { currentStreak, totalActiveDays } = computeCombinedActivityStats({
        cpProfile: cp,
        contests: profileData.contests,
        submissions: profileData.submissions,
    });
    const nextContest = [...(calendarEvents ?? [])]
        .filter((e) => Date.parse(e.endTime) >= nowMs)
        .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime))[0] ?? null;
    return (<div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#141A21] via-[#1C252E] to-[#0B2545] p-6 text-white shadow-[0_12px_24px_-4px_rgba(20,26,33,0.18)] dark:border dark:border-[#1F2028] dark:from-[#050507] dark:via-[#0A0B0F] dark:to-[#071936]">
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#006FEE]/20 blur-3xl"/>
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#60A5FA]">
              ACM Ascent Overview
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Welcome back, {profileData.member.name}
            </h1>
            <p className="mt-1 text-sm text-slate-300">
              {profileData.member.enrollmentId && (<>
                  <span className="font-mono font-medium text-white">{profileData.member.enrollmentId}</span> ·{' '}
                </>)}
              {profileData.member.branch} · Class of {profileData.member.academicYear}
              {profileData.mentor && (<>
                  {' '}
                  · Mentor:{' '}
                  <span className="font-medium text-[#60A5FA]">
                    {profileData.mentor.name}
                  </span>
                </>)}
            </p>
          </div>
          <SyncButton userId={profileData.member.id} disabled={isMentor && !hasSyncableProfile(profileData.member.platforms)} onSyncComplete={async (res) => {
              setSyncError(null);
              await loadDashboard();
              setSyncMessage(res.success
                  ? 'Profiles synchronized successfully.'
                  : `Completed with warnings: ${res.errors.join('; ')}`);
          }} onSyncError={(msg) => {
              setSyncMessage(null);
              setSyncError(msg);
          }}/>
        </div>
      </div>

      {syncMessage && (<div className="rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/10 px-4 py-2.5 text-sm font-medium text-[#0052CC]">
          {syncMessage}
        </div>)}
      {syncError && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
          {syncError}
        </div>)}

      {/* Coding activity, or GitHub development stats */}
      <div className="flex justify-end">
        <ActivityViewSwitch value={activityView} onChange={setActivityView}/>
      </div>
      {activityView === 'development'
            ? (<DevelopmentOverview handle={profileData.member.platforms?.github} github={linkedGithub(profileData.member.platforms, profileData.cpProfile)}/>)
            : (<CodingActivityOverview cpProfile={cp} contests={profileData.contests} submissions={profileData.submissions}/>)}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isMentor
            ? (<StatCard label="My Mentees" value={menteeCount ?? '—'} sublabel="View group overview" icon={<Users className="h-5 w-5"/>} accent="emerald" onClick={() => onNavigate('group-overview')}/>)
            : (<StatCard label="Verified POTDs" value={profileData.acmStats.potdsVerified} sublabel={`${profileData.acmStats.potdsSubmitted} submitted total`} icon={<BadgeCheck className="h-5 w-5"/>} accent="emerald"/>)}
        <StatCard label="Current Streak" value={`${currentStreak}d`} sublabel={`Total active days: ${totalActiveDays}`} icon={<Flame className="h-5 w-5"/>} accent="amber"/>
        <StatCard label="Next Upcoming Contest" value={nextContest
            ? formatNextContestCountdown(nextContest.startTime, nextContest.endTime, nowMs)
            : '—'} sublabel={nextContest
            ? `${nextContest.platform} · ${nextContest.title}`
            : calendarEvents === null
                ? 'Loading contests…'
                : 'No upcoming contests'} icon={<CalendarClock className="h-5 w-5"/>} accent="indigo" onClick={() => onNavigate('contest-calendar')}/>
      </div>

      {/* Today's POTD + Unified CP Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <GlimpseCard delayMs={0} wrapperClassName="lg:col-span-3" className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-[#FFAB00]"/>
              <h2 className="text-base font-semibold text-[#1C252E]">
                Problem of the Day
              </h2>
            </div>
            {isMentor ? null : todayPotd?.mySubmission ? (<StatusBadge status={todayPotd.mySubmission.status}/>) : (<StatusBadge status="Not Started"/>)}
          </div>

          {todayPotd?.potd ? (<div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-bold text-[#1C252E]">
                  {todayPotd.potd.title}
                </span>
                <StatusBadge status={todayPotd.potd.difficulty}/>
              </div>
              <p className="text-sm text-[#637381]">
                {todayPotd.potd.description ||
                (isMentor
                    ? 'Today’s challenge for members. Review their submissions in POTD & Verification.'
                    : 'Solve today’s challenge and submit your accepted submission URL for mentor verification.')}
              </p>
              <PotdRevealControls hints={todayPotd.potd.hints} topics={todayPotd.potd.topics}/>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {safeHttpUrl(todayPotd.potd.url) && (<a href={safeHttpUrl(todayPotd.potd.url)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#1C252E] transition hover:bg-[#F4F6F8]">
                    Open on {todayPotd.potd.platform}
                    <ExternalLink className="h-3.5 w-3.5"/>
                  </a>)}
                <button onClick={() => onNavigate(isMentor ? 'potd-manage' : 'potd')} className="rounded-lg bg-[#006FEE] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC]">
                  {isMentor ? 'Review Submissions' : todayPotd.mySubmission
                ? 'View / Update Submission'
                : 'Submit Completion'}
                </button>
              </div>
            </div>) : (<p className="mt-4 text-sm text-[#919EAB]">
              No POTD published yet for today.
            </p>)}
        </GlimpseCard>

        <div className="lg:col-span-2">
          <LinkedPlatformsCard platforms={profileData.member.platforms} cpProfile={cp} onAddPlatform={() => onNavigate('profiles')} onViewProgress={() => onNavigate('progress')} delayMs={350}/>
        </div>
      </div>

      {/* Notices */}
      <div>
        <GlimpseCard delayMs={1000} className="p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-[#FFAB00]"/>
              <h2 className="text-base font-semibold text-[#1C252E]">Notices</h2>
              {unreadNotices > 0 && (<span className="font-num rounded-full bg-[#006FEE]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#0052CC]">
                  {unreadNotices} new
                </span>)}
            </div>
            {unreadNotices > 0 && (<button type="button" onClick={() => void handleMarkAllNoticesRead()} className="text-xs font-semibold text-[#006FEE] transition hover:text-[#0052CC]">
                Mark all read
              </button>)}
          </div>

          {notices.length === 0 ? (<p className="text-sm text-[#919EAB]">
              No notices or announcements yet.
            </p>) : (<div className="max-h-[260px] space-y-2.5 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {notices.slice(0, 8).map((n) => (<div key={n.id} role={n.read ? undefined : 'button'} tabIndex={n.read ? undefined : 0} onClick={() => {
                    if (!n.read)
                        void handleMarkNoticeRead(n.id);
                }} onKeyDown={(e) => {
                    if (!n.read && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        void handleMarkNoticeRead(n.id);
                    }
                }} className={`rounded-xl border p-3.5 transition ${n.read
                    ? 'border-slate-200/80 bg-[#F9FAFB]'
                    : 'cursor-pointer border-[#006FEE]/30 bg-[#006FEE]/[0.06] hover:border-[#006FEE]/50'}`}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1C252E]">
                      {n.title}
                    </span>
                    <span className="font-num shrink-0 text-[11px] text-[#919EAB]">
                      {n.createdAt.slice(0, 10)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#637381]">
                    {n.message}
                  </p>
                </div>))}
            </div>)}
        </GlimpseCard>
      </div>
    </div>);
}
