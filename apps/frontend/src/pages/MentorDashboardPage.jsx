import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, BarChart3, CalendarDays, CheckCircle2, Code2, Download, Flame, Megaphone, Trophy, RefreshCw, Users, } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, } from 'recharts';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { ContestRankingsCard, ContestsAttendedCard, contestCounts, mergeTopics, ProblemsSolvedCard, topicTotals } from '../components/ProgressStatsCards';
import { activityTotals, CodingActivityOverview } from '../components/CodingActivityOverview';
import { ActivityViewSwitch, DevelopmentOverview, linkedGithub } from '../components/DevelopmentOverview';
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
    const [menteeActivityView, setMenteeActivityView] = useState('coding');
    const [menteeAnalytics, setMenteeAnalytics] = useState(null);
    const [noticeComposerOpen, setNoticeComposerOpen] = useState(false);
    const [noticeRecipientId, setNoticeRecipientId] = useState('');
    const [noticeTitle, setNoticeTitle] = useState('');
    const [noticeMessage, setNoticeMessage] = useState('');
    const [notice, setNotice] = useState(null);
    const [errorBanner, setErrorBanner] = useState(null);
    const [pendingProfileRequests, setPendingProfileRequests] = useState([]);
    const [syncProgress, setSyncProgress] = useState(null);
    const autoSynced = useRef(new Set());
    const syncRunning = useRef(false);
    const selectedRef = useRef('');
    selectedRef.current = selectedMemberId;
    const loadGroup = async () => {
        if (!user)
            return;
        try {
            const [res, reqRes] = await Promise.all([
                apiRequest(`/analytics/mentor/${user.id}`),
                apiRequest('/profiles/change-requests').catch(() => ({ pendingApprovals: [] })),
            ]);
            setErrorBanner(null);
            setData(res);
            setPendingProfileRequests(reqRes.pendingApprovals ?? []);
            if (!selectedRef.current && res.memberSummaries[0]) {
                setSelectedMemberId(res.memberSummaries[0].memberId);
            }
            if (!noticeRecipientId && res.memberSummaries[0]) {
                setNoticeRecipientId(res.memberSummaries[0].memberId);
            }
        }
        catch (err) {
            setErrorBanner(err instanceof Error ? err.message : 'Failed to load mentor analytics');
        }
    };
    const loadMentee = async (memberId) => {
        if (!memberId)
            return;
        try {
            const res = await apiRequest(`/analytics/member/${memberId}`);
            // Ignore a slow response for a mentee who is no longer selected.
            if (selectedRef.current === memberId)
                setMenteeAnalytics(res);
        }
        catch (err) {
            if (selectedRef.current === memberId) {
                setMenteeAnalytics(null);
                setErrorBanner(err instanceof Error ? err.message : 'Failed to load mentee analytics');
            }
        }
    };
    useEffect(() => {
        void loadGroup();
    }, [user?.id]);
    useEffect(() => {
        setMenteeAnalytics(null);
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
                    const platformFailed = ['leetcode', 'codeforces', 'codechef', 'github']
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
        setErrorBanner(null);
        const target = isMenteeView
            ? selectedMentee
            : data?.memberSummaries.find((m) => m.memberId === noticeRecipientId);
        if (!target) {
            setErrorBanner('Select an assigned mentee to send a message.');
            return;
        }
        try {
            await apiRequest('/notifications/announce', {
                method: 'POST',
                body: JSON.stringify({
                    title: noticeTitle,
                    message: noticeMessage,
                    recipientId: target.memberId,
                }),
            });
            setNoticeTitle('');
            setNoticeMessage('');
            setNoticeComposerOpen(false);
            setNotice(`Message sent to ${target.name}.`);
        }
        catch (err) {
            setErrorBanner(err instanceof Error ? err.message : 'Failed to send message');
        }
    };
    const handleExportCsv = async () => {
        if (!user)
            return;
        try {
            setErrorBanner(null);
            const csv = await apiRequest(`/analytics/mentor/${user.id}/report?format=csv`);
            const blob = new Blob([csv], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `mentor-${user.id}-group-report.csv`;
            a.click();
            URL.revokeObjectURL(url);
        }
        catch (err) {
            setErrorBanner(err instanceof Error ? err.message : 'Failed to export group CSV');
        }
    };
    if (!data) {
        return errorBanner ? (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-3 text-sm font-medium text-[#B71D18]">
          {errorBanner}
        </div>) : (<div className="py-12 text-center text-sm text-[#637381]">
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
          <h1 className="text-2xl font-bold text-[#1C252E]">
            {isMenteeView
            ? 'Mentee Performance & Analytics'
            : 'Mentor Group Overview'}
          </h1>
          <p className="text-sm text-[#637381]">
            {isMenteeView
            ? "Inspect each mentee's ratings, topics, heatmap, contests, and POTD progress."
            : 'Combined progress of all your mentees.'}
          </p>
          {!isMenteeView && (<p className="mt-1 text-xs text-[#919EAB]">
              Stats from {syncable.length} of {data.memberSummaries.length} mentees
              {oldestSync && ` · last updated ${new Date(oldestSync).toLocaleString()}`}
              {failedSyncs.length > 0 && (<span className="text-[#B71D18]"> · last sync failed for {failedSyncs.join(', ')}</span>)}
            </p>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setNoticeComposerOpen((v) => !v)} disabled={isMenteeView ? !selectedMentee : data.memberSummaries.length === 0} className="inline-flex items-center gap-2 rounded-lg bg-[#006FEE] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:cursor-not-allowed disabled:opacity-50">
            <Megaphone className="h-3.5 w-3.5"/>
            Message Mentee
          </button>
          <button type="button" onClick={() => void syncMentees(syncable)} disabled={!!syncProgress || syncable.length === 0} title={syncable.length === 0 ? 'No mentee has linked LeetCode, Codeforces or CodeChef yet' : undefined} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#1C252E] transition hover:bg-[#F4F6F8] disabled:cursor-not-allowed disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 text-[#006FEE] ${syncProgress ? 'animate-spin' : ''}`}/>
            {syncProgress
            ? `Syncing ${syncProgress.name} (${syncProgress.done + 1}/${syncProgress.total})`
            : isMenteeView ? 'Sync Mentees' : 'Sync Group'}
          </button>
          {!isMenteeView && (<button type="button" onClick={() => void handleExportCsv()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#1C252E] transition hover:bg-[#F4F6F8]">
            <Download className="h-3.5 w-3.5 text-[#006FEE]"/>
            Export Group CSV
          </button>)}
        </div>
      </div>

      {noticeComposerOpen && (<GlimpseCard delayMs={0} className="p-4">
          <form onSubmit={handlePostNotice} className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-[#FFAB00]"/>
                <h2 className="text-sm font-semibold text-[#1C252E]">
                  Message Mentee
                </h2>
              </div>
              {isMenteeView ? (<span className="text-xs text-[#637381]">
                  To:{' '}
                  <span className="font-semibold text-[#1C252E]">
                    {selectedMentee?.name}
                  </span>
                </span>) : (<select aria-label="Select mentee recipient" value={noticeRecipientId} onChange={(e) => setNoticeRecipientId(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                  {data.memberSummaries.map((m) => (<option key={m.memberId} value={m.memberId}>
                      {m.name}
                    </option>))}
                </select>)}
            </div>
            <input required value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)} placeholder="Notice title..." className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
            <textarea required rows={2} value={noticeMessage} onChange={(e) => setNoticeMessage(e.target.value)} placeholder="Write announcement or notice details..." className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNoticeComposerOpen(false)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#637381] hover:bg-[#F4F6F8]">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#006FEE] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0052CC]">
                Send Notice
              </button>
            </div>
          </form>
        </GlimpseCard>)}

      {errorBanner && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
          {errorBanner}
        </div>)}
      {notice && (<div className="rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/10 px-4 py-2.5 text-sm font-medium text-[#0052CC]">
          {notice}
        </div>)}

      {isMenteeView && <ProfileChangeRequestsPanel title="Member Profile Change Requests" subtitle="Members require your permission before their CP handles are updated." requests={pendingProfileRequests} onReviewed={async (msg) => {
            setNotice(msg);
            await loadGroup();
            if (selectedRef.current)
                await loadMentee(selectedRef.current);
        }} onError={(errMsg) => setErrorBanner(errMsg)}/>}

      {!isMenteeView && (<>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard label="Assigned Mentees" value={data.overview.assignedCount} sublabel={`${data.overview.activeMembers} active · ${data.overview.inactiveMembers} inactive`} icon={<Users className="h-5 w-5"/>} accent="cyan"/>
            <StatCard label="POTD Completion" value={`${data.overview.potdCompletionPercentage}%`} sublabel="Verified group rate" icon={<CheckCircle2 className="h-5 w-5"/>} accent="emerald"/>
            <StatCard label="Group Total Solved" value={data.overview.totalGroupSolved} sublabel="Across LeetCode, CF & CC" icon={<Code2 className="h-5 w-5"/>} accent="indigo"/>
          </div>

          <GlimpseCard delayMs={0} className="p-5">
            <h2 className="mb-4 text-base font-semibold text-[#1C252E]">
              Group Topic Coverage
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={groupTopicData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--minimals-chart-grid)"/>
                  <XAxis dataKey="topic" stroke="var(--minimals-chart-axis)" fontSize={11}/>
                  <YAxis stroke="var(--minimals-chart-axis)" fontSize={11}/>
                  <Tooltip contentStyle={{
                backgroundColor: 'var(--minimals-tooltip-bg)',
                borderColor: 'var(--minimals-tooltip-border)',
                borderRadius: '12px',
                color: 'var(--minimals-ink)',
            }}/>
                  <Bar dataKey="count" fill="#006FEE" radius={[6, 6, 0, 0]}/>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlimpseCard>
        </>)}

      {/* Assigned Mentees Roster (click any mentee to inspect full analytics) */}
      {isMenteeView && (<GlimpseCard delayMs={300} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-[#1C252E]">
          My Assigned Mentees (
          <span className="font-num">{data.memberSummaries.length}</span>)
          <span className="ml-2 text-xs font-normal text-[#637381]">
            <span className="font-num">{data.overview.linkedCount}</span> with linked profiles
          </span>
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-[#637381]">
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
            <tbody className="divide-y divide-slate-200/70">
              {data.memberSummaries.map((m) => {
            const selected = m.memberId === selectedMemberId;
            return (<tr key={m.memberId} className={selected ? 'bg-[#006FEE]/[0.06]' : 'hover:bg-[#F9FAFB]'}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-[#1C252E]">{m.name}</p>
                      <p className="text-xs text-[#637381]">
                        {m.branch} · {m.academicYear}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      <MenteeProfileLinks platforms={m.platforms} needsSync={m.needsSync} syncFailed={m.syncFailed} lastSyncedAt={m.lastSyncedAt}/>
                    </td>
                    <td className="font-num py-3 pr-4 font-semibold text-[#1C252E]">
                      {m.totalSolved}
                    </td>
                    <td className="font-num py-3 pr-4 font-medium text-[#B76E00]">
                      {m.leetcodeRating ?? '—'}
                    </td>
                    <td className="font-num py-3 pr-4 font-medium text-[#006C9C]">
                      {m.codeforcesRating ?? '—'}
                    </td>
                    <td className="font-num py-3 pr-4 font-medium text-[#0052CC]">
                      {m.codechefRating ?? '—'}
                    </td>
                    <td className="font-num py-3 pr-4 font-semibold text-[#0052CC]">
                      {m.potdsVerified}
                    </td>
                    <td className="font-num py-3 pr-4 font-medium text-[#B76E00]">
                      {m.currentStreak}d
                    </td>
                    <td className="py-3 text-right">
                      <button onClick={() => setSelectedMemberId(m.memberId)} className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${selected
                    ? 'bg-[#1C252E] text-white'
                    : 'border border-slate-200 bg-white text-[#1C252E] hover:border-[#006FEE]/50 hover:text-[#0052CC]'}`}>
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
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#006FEE]">
                Mentee Deep-Dive Analytics
              </p>
              <h2 className="text-xl font-bold text-[#1C252E]">
                {menteeAnalytics.member.name}
              </h2>
              <p className="text-xs text-[#637381]">
                {menteeAnalytics.member.email} · {menteeAnalytics.member.branch}{' '}
                · Class of {menteeAnalytics.member.academicYear}
              </p>
            </div>
            <div className="font-num flex flex-wrap gap-3 text-xs text-[#1C252E]">
              <div className="rounded-lg border border-slate-200/80 bg-[#F9FAFB] px-3 py-2">
                <span className="font-semibold text-[#B76E00]">LC:</span>{' '}
                {menteeCp.leetcode?.contestRating ?? '—'} (
                {menteeCp.leetcode?.totalSolved ?? 0} solved)
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-[#F9FAFB] px-3 py-2">
                <span className="font-semibold text-[#006C9C]">CF:</span>{' '}
                {menteeCp.codeforces?.rating ?? '—'} (
                {menteeCp.codeforces?.solvedCount ?? 0} solved)
              </div>
              <div className="rounded-lg border border-slate-200/80 bg-[#F9FAFB] px-3 py-2">
                <span className="font-semibold text-[#0052CC]">CC:</span>{' '}
                {menteeCp.codechef?.rating ?? '—'}{' '}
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
            <div className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-4">
              <h3 className="mb-3 text-sm font-semibold text-[#1C252E]">
                Rating Progression
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={menteeAnalytics.snapshots}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--minimals-chart-grid)"/>
                    <XAxis dataKey="date" stroke="var(--minimals-chart-axis)" fontSize={11}/>
                    <YAxis stroke="var(--minimals-chart-axis)" fontSize={11}/>
                    <Tooltip contentStyle={{
                backgroundColor: 'var(--minimals-tooltip-bg)',
                borderColor: 'var(--minimals-tooltip-border)',
                borderRadius: '12px',
                color: 'var(--minimals-ink)',
            }}/>
                    <Legend />
                    <Line type="monotone" dataKey="leetcodeRating" name="LeetCode" stroke="#FFAB00" strokeWidth={2}/>
                    <Line type="monotone" dataKey="codeforcesRating" name="Codeforces" stroke="#00B8D9" strokeWidth={2}/>
                    <Line type="monotone" dataKey="codechefRating" name="CodeChef" stroke="#006FEE" strokeWidth={2}/>
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-4">
              <h3 className="mb-3 text-sm font-semibold text-[#1C252E]">
                Mentee Topic Breakdown
              </h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={menteeTopicData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--minimals-chart-grid)"/>
                    <XAxis dataKey="topic" stroke="var(--minimals-chart-axis)" fontSize={10}/>
                    <YAxis stroke="var(--minimals-chart-axis)" fontSize={11}/>
                    <Tooltip contentStyle={{
                backgroundColor: 'var(--minimals-tooltip-bg)',
                borderColor: 'var(--minimals-tooltip-border)',
                borderRadius: '12px',
                color: 'var(--minimals-ink)',
            }}/>
                    <Bar dataKey="solved" fill="#006FEE" radius={[6, 6, 0, 0]}/>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#1C252E]">
                {menteeActivityView === 'development' ? 'Development Stats' : 'Activity Heatmap'} &amp; POTD History
              </h3>
              <ActivityViewSwitch value={menteeActivityView} onChange={setMenteeActivityView}/>
            </div>
            {menteeActivityView === 'development'
                ? (<DevelopmentOverview key={menteeAnalytics.member.id} menteeView handle={menteeAnalytics.member.platforms?.github} github={linkedGithub(menteeAnalytics.member.platforms, menteeAnalytics.cpProfile)}/>)
                : (<CodingActivityOverview key={menteeAnalytics.member.id} menteeView cpProfile={menteeCp} contests={menteeAnalytics.contests} submissions={menteeAnalytics.submissions}/>)}
            <div className="mt-4 space-y-2">
              {menteeAnalytics.submissions.slice(0, 4).map((s) => {
                const subId = s.submissionId || s.proofUrl?.match(/(?:submissions\/detail|submission|viewsolution)\/(\d+)/i)?.[1];
                return (<div key={s.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-xs">
                  <span className="text-[#1C252E]">
                    {s.date} · {s.potdTitle ?? s.potdId}
                    {subId && <span className="ml-2 font-mono font-semibold text-[#0052CC]">#{subId}</span>}
                  </span>
                  <StatusBadge status={s.status}/>
                </div>);
              })}
            </div>
          </div>
        </GlimpseCard>)}
    </div>);
}
