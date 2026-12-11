import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, BarChart3, CalendarDays, CheckCircle2, Code2, Download, Flame, Megaphone, Trophy, RefreshCw, Users, } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, } from 'recharts';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { ContestRankingsCard, ContestsAttendedCard, contestCounts, mergeTopics, ProblemsSolvedCard, topicTotals } from '../components/ProgressStatsCards';
import { activityTotals, CodingActivityOverview } from '../components/CodingActivityOverview';
import { GlimpseCard } from '../components/GlimpseCard';
import { ProfileChangeRequestsPanel } from '../components/ProfileChangeRequestsPanel';
import { MenteeProfileLinks } from '../components/MenteeProfileLinks';
import { linkedCpProfile, menteesToSync } from '../services/linkedProfiles';
/** `view`: 'overview' shows the group as a whole, 'mentees' shows mentees one by one. */
export function MentorDashboardPage({ view = 'overview', }) {
    const isMenteeView = view === 'mentees';
    const { user } = useAuth();
    const [data, setData] = useState(null);
    const [selectedMemberId, setSelectedMemberId] = useState('');
    const [menteeAnalytics, setMenteeAnalytics] = useState(null);
    const [noticeComposerOpen, setNoticeComposerOpen] = useState(false);
    const [noticeTitle, setNoticeTitle] = useState('');
    const [noticeMessage, setNoticeMessage] = useState('');
    const [notice, setNotice] = useState(null);
    const [pendingProfileRequests, setPendingProfileRequests] = useState([]);
    const [syncProgress, setSyncProgress] = useState(null);
    const autoSynced = useRef(new Set());
    const syncRunning = useRef(false);
    const selectedRef = useRef('');
    selectedRef.current = selectedMemberId;
    const loadGroup = async () => {
        if (!user)
            return;
        const [res, reqRes] = await Promise.all([
            apiRequest(`/analytics/mentor/${user.id}`),
            apiRequest('/profiles/change-requests').catch(() => ({ pendingApprovals: [] })),
        ]);
        setData(res);
        setPendingProfileRequests(reqRes.pendingApprovals ?? []);
        if (!selectedMemberId && res.memberSummaries[0]) {
            setSelectedMemberId(res.memberSummaries[0].memberId);
        }
    };
    const loadMentee = async (memberId) => {
        if (!memberId)
            return;
        const res = await apiRequest(`/analytics/member/${memberId}`);
        // Ignore a slow response for a mentee who is no longer selected.
        if (selectedRef.current === memberId)
            setMenteeAnalytics(res);
    };
    useEffect(() => {
        void loadGroup();
    }, [user?.id]);
    useEffect(() => {
        if (isMenteeView && selectedMemberId) {
            void loadMentee(selectedMemberId);
        }
    }, [selectedMemberId, isMenteeView]);
    // Each page posts to a different audience, so a draft never carries over.
    useEffect(() => {
        setNoticeComposerOpen(false);
        setNoticeTitle('');
        setNoticeMessage('');
        setNotice(null);
    }, [isMenteeView]);
    // One request per mentee keeps each call short and avoids platform rate limits.
    const syncMentees = async (mentees) => {
        if (syncRunning.current || mentees.length === 0)
            return;
        syncRunning.current = true;
        const failed = [];
        try {
            for (const [i, m] of mentees.entries()) {
                setSyncProgress({ done: i, total: mentees.length, name: m.name });
                try {
                    const res = await apiRequest(`/profiles/${m.memberId}/sync`, { method: 'POST' });
                    // A platform can also report its failure in the saved stats.
                    const platformFailed = ['leetcode', 'codeforces', 'codechef']
                        .some((key) => res.profile?.[key]?.syncStatus === 'error');
                    if (!res.success || platformFailed)
                        failed.push(m.name);
                }
                catch {
                    failed.push(m.name);
                }
            }
            await loadGroup();
            if (selectedRef.current)
                await loadMentee(selectedRef.current);
            setNotice(failed.length > 0
                ? `Synced ${mentees.length - failed.length} of ${mentees.length} mentees. Some platforms could not be refreshed for: ${failed.join(', ')}.`
                : `Synced ${mentees.length} mentee${mentees.length === 1 ? '' : 's'} with linked profiles.`);
        }
        catch (err) {
            setNotice(err instanceof Error ? err.message : 'Could not reload mentee analytics');
        }
        finally {
            syncRunning.current = false;
            setSyncProgress(null);
        }
    };
    // Refresh new handles and day-old stats, once per mentee per visit.
    useEffect(() => {
        if (syncRunning.current)
            return;
        const fresh = menteesToSync(data?.memberSummaries, { onlyDue: true })
            .filter((m) => !autoSynced.current.has(m.memberId));
        fresh.forEach((m) => autoSynced.current.add(m.memberId));
        void syncMentees(fresh);
    }, [data]);
    const selectedMentee = data?.memberSummaries.find((m) => m.memberId === selectedMemberId);
    const handlePostNotice = async (e) => {
        e.preventDefault();
        if (isMenteeView && !selectedMentee)
            return;
        const recipientId = isMenteeView ? selectedMentee.memberId : 'all';
        await apiRequest('/notifications/announce', {
            method: 'POST',
            body: JSON.stringify({
                title: noticeTitle,
                message: noticeMessage,
                recipientId,
            }),
        });
        setNoticeTitle('');
        setNoticeMessage('');
        setNoticeComposerOpen(false);
        setNotice(isMenteeView ? `Notice sent to ${selectedMentee.name}.` : 'Notice posted to all members.');
    };
    const handleExportCsv = async () => {
        if (!user)
            return;
        const csv = await apiRequest(`/analytics/mentor/${user.id}/report?format=csv`);
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mentor-${user.id}-group-report.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };
    if (!data) {
        return (<div className="py-12 text-center text-sm text-zinc-400">
        Loading mentor analytics...
      </div>);
    }
    const syncable = menteesToSync(data.memberSummaries);
    // Only show stats that belong to the handles the mentee has linked now.
    const menteeCp = linkedCpProfile(menteeAnalytics?.member?.platforms, menteeAnalytics?.cpProfile).profile;
    const menteeTotals = activityTotals(menteeCp, menteeAnalytics?.contests);
    const menteeLinkedKeys = new Set(Object.entries(menteeAnalytics?.member?.platforms ?? {})
        .filter(([, handle]) => (handle ?? '').trim())
        .map(([key]) => key));
    const menteeContests = contestCounts(menteeAnalytics?.contests, menteeLinkedKeys);
    const menteeTopicData = topicTotals(menteeCp, menteeLinkedKeys)
        .slice(0, 10)
        .map(({ name, count }) => ({ topic: name, solved: count }));
    const groupTopicData = mergeTopics(data.topicBreakdown.map((t) => [t.topic, t.count]))
        .slice(0, 8)
        .map(({ name, count }) => ({ topic: name, count }));
    // The group is only as fresh as its least recently synced mentee. A failed
    // sync also updates the time, so those mentees are listed separately.
    const oldestSync = syncable.filter((m) => m.syncFailed.length === 0).map((m) => m.lastSyncedAt).filter(Boolean).sort()[0];
    const failedSyncs = syncable.filter((m) => m.syncFailed.length > 0).map((m) => m.name);
    return (<div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {isMenteeView
            ? 'Mentee Performance & Analytics'
            : 'Mentor Group Overview'}
          </h1>
          <p className="text-sm text-zinc-400">
            {isMenteeView
            ? "Inspect each mentee's ratings, topics, heatmap, contests, and POTD progress."
            : 'Combined progress of all your mentees.'}
          </p>
          {!isMenteeView && (<p className="mt-1 text-xs text-zinc-500">
              Stats from {syncable.length} of {data.memberSummaries.length} mentees
              {oldestSync && ` · last updated ${new Date(oldestSync).toLocaleString()}`}
              {failedSyncs.length > 0 && (<span className="text-rose-400"> · last sync failed for {failedSyncs.join(', ')}</span>)}
            </p>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setNoticeComposerOpen((v) => !v)} disabled={isMenteeView && !selectedMentee} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50">
            <Megaphone className="h-3.5 w-3.5"/>
            {isMenteeView ? 'Message Mentee' : 'Post Notice'}
          </button>
          <button type="button" onClick={() => void syncMentees(syncable)} disabled={!!syncProgress || syncable.length === 0} title={syncable.length === 0 ? 'No mentee has linked LeetCode, Codeforces or CodeChef yet' : undefined} className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 text-cyan-400 ${syncProgress ? 'animate-spin' : ''}`}/>
            {syncProgress
            ? `Syncing ${syncProgress.name} (${syncProgress.done + 1}/${syncProgress.total})`
            : isMenteeView ? 'Sync Mentees' : 'Sync Group'}
          </button>
          {!isMenteeView && (<button type="button" onClick={() => void handleExportCsv()} className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-900">
            <Download className="h-3.5 w-3.5 text-cyan-400"/>
            Export Group CSV
          </button>)}
        </div>
      </div>

      {noticeComposerOpen && (<GlimpseCard delayMs={0} className="p-4">
          <form onSubmit={handlePostNotice} className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-amber-400"/>
                <h2 className="text-sm font-semibold text-white">
                  {isMenteeView ? 'Message Mentee' : 'Publish Notice'}
                </h2>
              </div>
              <span className="text-xs text-zinc-400">
                To:{' '}
                <span className="font-semibold text-zinc-200">
                  {isMenteeView ? selectedMentee?.name : 'All Members'}
                </span>
              </span>
            </div>
            <input required value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)} placeholder="Notice title..." className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"/>
            <textarea required rows={2} value={noticeMessage} onChange={(e) => setNoticeMessage(e.target.value)} placeholder="Write announcement or notice details..." className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"/>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNoticeComposerOpen(false)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500">
                Send Notice
              </button>
            </div>
          </form>
        </GlimpseCard>)}

      {notice && (<div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {notice}
        </div>)}

      {isMenteeView && <ProfileChangeRequestsPanel title="Member Profile Change Requests" subtitle="Members require your permission before their CP handles are updated." requests={pendingProfileRequests} onReviewed={async (msg) => {
            setNotice(msg);
            await loadGroup();
            if (selectedMemberId)
                await loadMentee(selectedMemberId);
        }} onError={(errMsg) => setNotice(errMsg)}/>}

      {!isMenteeView && (<>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard label="Assigned Mentees" value={data.overview.assignedCount} sublabel={`${data.overview.activeMembers} active · ${data.overview.inactiveMembers} inactive`} icon={<Users className="h-5 w-5"/>} accent="cyan"/>
            <StatCard label="POTD Completion" value={`${data.overview.potdCompletionPercentage}%`} sublabel="Verified group rate" icon={<CheckCircle2 className="h-5 w-5"/>} accent="emerald"/>
            <StatCard label="Group Total Solved" value={data.overview.totalGroupSolved} sublabel="Across LeetCode, CF & CC" icon={<Code2 className="h-5 w-5"/>} accent="indigo"/>
          </div>

          <GlimpseCard delayMs={0} className="p-5">
            <h2 className="mb-4 text-base font-semibold text-white">
              Group Topic Coverage
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={groupTopicData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a"/>
                  <XAxis dataKey="topic" stroke="#a1a1aa" fontSize={11}/>
                  <YAxis stroke="#a1a1aa" fontSize={11}/>
                  <Tooltip contentStyle={{
                backgroundColor: '#09090b',
                borderColor: '#27272a',
            }}/>
                  <Bar dataKey="count" fill="#22d3ee" radius={[4, 4, 0, 0]}/>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlimpseCard>
        </>)}

      {/* Assigned Mentees Roster (click any mentee to inspect full analytics) */}
      {isMenteeView && (<GlimpseCard delayMs={300} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-white">
          My Assigned Mentees (
          <span className="font-num">{data.memberSummaries.length}</span>)
          <span className="ml-2 text-xs font-normal text-zinc-400">
            <span className="font-num">{data.overview.linkedCount}</span> with linked profiles
          </span>
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
              <tr>
                <th className="pb-2.5 pr-4">Mentee</th>
                <th className="pb-2.5 pr-4">Linked Profiles</th>
                <th className="pb-2.5 pr-4">Total Solved</th>
                <th className="pb-2.5 pr-4">LeetCode</th>
                <th className="pb-2.5 pr-4">Codeforces</th>
                <th className="pb-2.5 pr-4">CodeChef</th>
                <th className="pb-2.5 pr-4">Verified POTDs</th>
                <th className="pb-2.5 pr-4">Current Streak</th>
                <th className="pb-2.5 text-right">Analytics</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {data.memberSummaries.map((m) => {
            const selected = m.memberId === selectedMemberId;
            return (<tr key={m.memberId} className={selected ? 'bg-cyan-500/5' : undefined}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-zinc-100">{m.name}</p>
                      <p className="text-xs text-zinc-500">
                        {m.branch} · {m.academicYear}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      <MenteeProfileLinks platforms={m.platforms} needsSync={m.needsSync} syncFailed={m.syncFailed} lastSyncedAt={m.lastSyncedAt}/>
                    </td>
                    <td className="font-num py-3 pr-4 text-zinc-200">
                      {m.totalSolved}
                    </td>
                    <td className="font-num py-3 pr-4 text-amber-300">
                      {m.leetcodeRating ?? '—'}
                    </td>
                    <td className="font-num py-3 pr-4 text-cyan-300">
                      {m.codeforcesRating ?? '—'}
                    </td>
                    <td className="font-num py-3 pr-4 text-emerald-300">
                      {m.codechefRating ?? '—'}
                    </td>
                    <td className="font-num py-3 pr-4 text-emerald-400">
                      {m.potdsVerified}
                    </td>
                    <td className="font-num py-3 pr-4 text-amber-400">
                      {m.currentStreak}d
                    </td>
                    <td className="py-3 text-right">
                      <button onClick={() => setSelectedMemberId(m.memberId)} className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${selected
                    ? 'bg-blue-600 text-white'
                    : 'border border-zinc-700 bg-zinc-800 text-zinc-200 hover:border-cyan-500/50'}`}>
                        <BarChart3 className="h-3.5 w-3.5"/>
                        {selected ? 'Inspecting' : 'View Analytics'}
                      </button>
                    </td>
                  </tr>);
        })}
            </tbody>
          </table>
        </div>
      </GlimpseCard>)}

      {/* Full Mentee Performance & Analytics Inspector */}
      {isMenteeView && menteeAnalytics && (<GlimpseCard delayMs={600} className="space-y-6 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                Mentee Deep-Dive Analytics
              </p>
              <h2 className="text-xl font-bold text-white">
                {menteeAnalytics.member.name}
              </h2>
              <p className="text-xs text-zinc-400">
                {menteeAnalytics.member.email} · {menteeAnalytics.member.branch}{' '}
                · Class of {menteeAnalytics.member.academicYear}
              </p>
            </div>
            <div className="font-num flex flex-wrap gap-3 text-xs">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                <span className="text-amber-300">LC:</span>{' '}
                {menteeCp.leetcode?.contestRating ?? '—'} (
                {menteeCp.leetcode?.totalSolved ?? 0} solved)
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                <span className="text-cyan-300">CF:</span>{' '}
                {menteeCp.codeforces?.rating ?? '—'} (
                {menteeCp.codeforces?.solvedCount ?? 0} solved)
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                <span className="text-emerald-300">CC:</span>{' '}
                {menteeCp.codechef?.rating ??
                menteeCp.codechef?.highestRating ??
                '—'}{' '}
                ({menteeCp.codechef?.solvedCount ?? 0} solved)
              </div>
            </div>
          </div>

          {/* Mentee totals */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <StatCard label="Questions Solved" value={menteeTotals.solved} sublabel="LC + CF + CC" icon={<Code2 className="h-5 w-5"/>} accent="cyan"/>
            <StatCard label="Active Days" value={menteeTotals.activeDays} sublabel="All time" icon={<CalendarDays className="h-5 w-5"/>} accent="indigo"/>
            <StatCard label="Max Streak" value={`${menteeTotals.maxStreak}d`} sublabel="All time" icon={<Flame className="h-5 w-5"/>} accent="amber"/>
            <StatCard label="POTDs Solved" value={menteeAnalytics.acmStats.potdsVerified} sublabel={`of ${menteeAnalytics.acmStats.totalPotdsPublished} published`} icon={<BadgeCheck className="h-5 w-5"/>} accent="emerald"/>
            <StatCard label="Contests Attended" value={menteeContests.total} sublabel="All platforms" icon={<Trophy className="h-5 w-5"/>} accent="rose"/>
          </div>

          {/* Same cards the mentee sees on My Progress */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
            <div className="space-y-6">
              <ContestsAttendedCard contests={menteeAnalytics.contests} linkedKeys={menteeLinkedKeys} menteeView/>
              <ContestRankingsCard cpProfile={menteeCp} contests={menteeAnalytics.contests} linkedKeys={menteeLinkedKeys} menteeView/>
            </div>
            <ProblemsSolvedCard cpProfile={menteeCp} linkedKeys={menteeLinkedKeys} menteeView/>
          </div>

          {/* Mentee Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
              <h3 className="mb-3 text-sm font-semibold text-white">
                Rating Progression
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={menteeAnalytics.snapshots}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a"/>
                    <XAxis dataKey="date" stroke="#a1a1aa" fontSize={11}/>
                    <YAxis stroke="#a1a1aa" fontSize={11}/>
                    <Tooltip contentStyle={{
                backgroundColor: '#09090b',
                borderColor: '#27272a',
            }}/>
                    <Legend />
                    <Line type="monotone" dataKey="leetcodeRating" name="LeetCode" stroke="#fbbf24" strokeWidth={2}/>
                    <Line type="monotone" dataKey="codeforcesRating" name="Codeforces" stroke="#22d3ee" strokeWidth={2}/>
                    <Line type="monotone" dataKey="codechefRating" name="CodeChef" stroke="#34d399" strokeWidth={2}/>
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
              <h3 className="mb-3 text-sm font-semibold text-white">
                Mentee Topic Breakdown
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={menteeTopicData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a"/>
                    <XAxis dataKey="topic" stroke="#a1a1aa" fontSize={10}/>
                    <YAxis stroke="#a1a1aa" fontSize={11}/>
                    <Tooltip contentStyle={{
                backgroundColor: '#09090b',
                borderColor: '#27272a',
            }}/>
                    <Bar dataKey="solved" fill="#22d3ee" radius={[4, 4, 0, 0]}/>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
            <h3 className="mb-3 text-sm font-semibold text-white">
              Activity Heatmap &amp; POTD History
            </h3>
            <CodingActivityOverview key={menteeAnalytics.member.id} menteeView cpProfile={menteeCp} contests={menteeAnalytics.contests} submissions={menteeAnalytics.submissions}/>
            <div className="mt-4 space-y-2">
              {menteeAnalytics.submissions.slice(0, 4).map((s) => {
                const subId = s.submissionId || s.proofUrl?.match(/(?:submissions\/detail|submission|viewsolution)\/(\d+)/i)?.[1];
                return (<div key={s.id} className="flex items-center justify-between gap-2 rounded border border-zinc-800 px-3 py-1.5 text-xs">
                  <span className="text-zinc-200">
                    {s.date} · {s.potdTitle ?? s.potdId}
                    {subId && <span className="ml-2 font-mono text-cyan-300">#{subId}</span>}
                  </span>
                  <StatusBadge status={s.status}/>
                </div>);
              })}
            </div>
          </div>
        </GlimpseCard>)}
    </div>);
}
