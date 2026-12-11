import { useEffect, useState } from 'react';
import { BadgeCheck, CalendarClock, ExternalLink, Flame, Megaphone, Users, } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { computeCombinedActivityStats, } from '../components/ActivityHeatmap';
import { CodingActivityOverview } from '../components/CodingActivityOverview';
import { LinkedPlatformsCard } from '../components/LinkedPlatformsCard';
import { GlimpseCard } from '../components/GlimpseCard';
import { PotdRevealControls } from '../components/PotdRevealControls';
import { SyncButton } from '../components/SyncButton';
import { hasSyncableProfile, linkedCpProfile } from '../services/linkedProfiles';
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
    const [menteeCount, setMenteeCount] = useState(null);
    const [profileData, setProfileData] = useState(null);
    const [todayPotd, setTodayPotd] = useState(null);
    const [calendarEvents, setCalendarEvents] = useState(null);
    const [notices, setNotices] = useState([]);
    const [unreadNotices, setUnreadNotices] = useState(0);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [loading, setLoading] = useState(true);
    const [syncMessage, setSyncMessage] = useState(null);
    const [syncError, setSyncError] = useState(null);
    const loadDashboard = async () => {
        if (!user)
            return;
        // Secondary data (contest calendar, notices) loads in the background so
        // the page renders as soon as the member's own profile is available.
        apiRequest('/analytics/contests/calendar')
            .then((cal) => setCalendarEvents(cal.events ?? []))
            .catch(() => setCalendarEvents([]));
        apiRequest('/notifications')
            .then((notifRes) => {
            setNotices(notifRes.notifications ?? []);
            setUnreadNotices(notifRes.unreadCount ?? 0);
        })
            .catch(() => { });
        if (isMentor) {
            apiRequest('/mentors')
                .then((res) => setMenteeCount(res.mentors.find((m) => m.id === user.id)?.assignedCount ?? 0))
                .catch(() => { });
        }
        const [p, potd] = await Promise.all([
            apiRequest(`/profiles/${user.id}`),
            apiRequest('/potd/today'),
        ]);
        setProfileData(p);
        setTodayPotd(potd);
    };
    const handleMarkAllNoticesRead = async () => {
        await apiRequest('/notifications/read-all', { method: 'POST' });
        setNotices((prev) => prev.map((n) => ({ ...n, read: true })));
        setUnreadNotices(0);
    };
    const handleMarkNoticeRead = async (id) => {
        await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
        setNotices((prev) => {
            const next = prev.map((n) => (n.id === id ? { ...n, read: true } : n));
            setUnreadNotices(next.filter((n) => !n.read).length);
            return next;
        });
    };
    useEffect(() => {
        if (!user)
            return;
        loadDashboard().finally(() => setLoading(false));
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
    if (loading || !profileData) {
        return (<div className="py-12 text-center text-sm text-zinc-400">
        Loading your CodeHub dashboard...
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Welcome back, {profileData.member.name}
          </h1>
          <p className="text-sm text-zinc-400">
            {profileData.member.branch} · Class of {profileData.member.academicYear}
            {profileData.mentor && (<>
                {' '}
                · Mentor:{' '}
                <span className="font-medium text-cyan-300">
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

      {syncMessage && (<div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {syncMessage}
        </div>)}
      {syncError && (<div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
          {syncError}
        </div>)}

      {/* Coding activity across all connected platforms */}
      <CodingActivityOverview cpProfile={cp} contests={profileData.contests} submissions={profileData.submissions}/>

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
              <Flame className="h-5 w-5 text-amber-400"/>
              <h2 className="text-base font-semibold text-white">
                Problem of the Day
              </h2>
            </div>
            {isMentor ? null : todayPotd?.mySubmission ? (<StatusBadge status={todayPotd.mySubmission.status}/>) : (<StatusBadge status="Not Started"/>)}
          </div>

          {todayPotd?.potd ? (<div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-bold text-white">
                  {todayPotd.potd.title}
                </span>
                <StatusBadge status={todayPotd.potd.difficulty}/>
              </div>
              <p className="text-sm text-zinc-400">
                {todayPotd.potd.description ||
                (isMentor
                    ? 'Today’s challenge for members. Review their submissions in POTD & Verification.'
                    : 'Solve today’s challenge and submit your accepted submission URL for mentor verification.')}
              </p>
              <PotdRevealControls hints={todayPotd.potd.hints} topics={todayPotd.potd.topics}/>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <a href={todayPotd.potd.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700">
                  Open on {todayPotd.potd.platform}
                  <ExternalLink className="h-3.5 w-3.5"/>
                </a>
                <button onClick={() => onNavigate(isMentor ? 'potd-manage' : 'potd')} className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-500">
                  {isMentor ? 'Review Submissions' : todayPotd.mySubmission
                ? 'View / Update Submission'
                : 'Submit Completion'}
                </button>
              </div>
            </div>) : (<p className="mt-4 text-sm text-zinc-500">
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
              <Megaphone className="h-4 w-4 text-amber-400"/>
              <h2 className="text-base font-semibold text-white">Notices</h2>
              {unreadNotices > 0 && (<span className="font-num rounded-full border border-cyan-500/30 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                  {unreadNotices} new
                </span>)}
            </div>
            {unreadNotices > 0 && (<button type="button" onClick={() => void handleMarkAllNoticesRead()} className="text-xs font-medium text-cyan-400 transition hover:text-cyan-300">
                Mark all read
              </button>)}
          </div>

          {notices.length === 0 ? (<p className="text-sm text-zinc-500">
              No notices or announcements yet.
            </p>) : (<div className="max-h-[260px] space-y-2.5 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {notices.slice(0, 8).map((n) => (<div key={n.id} onClick={() => {
                    if (!n.read)
                        void handleMarkNoticeRead(n.id);
                }} className={`rounded-lg border p-3 transition ${n.read
                    ? 'border-zinc-800 bg-zinc-950/60'
                    : 'cursor-pointer border-cyan-500/30 bg-cyan-500/10 hover:border-cyan-400/50'}`}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-zinc-100">
                      {n.title}
                    </span>
                    <span className="font-num shrink-0 text-[11px] text-zinc-400">
                      {n.createdAt.slice(0, 10)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                    {n.message}
                  </p>
                </div>))}
            </div>)}
        </GlimpseCard>
      </div>
    </div>);
}
