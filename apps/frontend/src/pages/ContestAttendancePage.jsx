import { useEffect, useRef, useState } from 'react';
import { Calendar, CheckCircle2, Download, RefreshCw, Trophy, UserX, Users, } from 'lucide-react';
import { apiRequest } from '../services/api';
import { StatCard } from '../components/StatCard';
import { GlimpseCard } from '../components/GlimpseCard';
const ATTENDANCE_SCOPE_TABS = [
    { key: 'all', label: 'ACM Overall' },
    { key: 'members', label: 'Members' },
    { key: 'mentors', label: 'Mentors' },
    { key: 'core', label: 'Core' },
];
const YEAR_FILTER_OPTIONS = [
    { value: 'all', label: 'All Years' },
    { value: '1st', label: 'First Year' },
    { value: '2nd', label: 'Second Year' },
    { value: '3rd', label: 'Third Year' },
    { value: '4th', label: 'Fourth Year' },
];
function todayIstDate() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}
export function buildContestSyncPayload({ date, platform, contestId }) {
    const cleanContestId = (contestId ?? '').trim();
    return {
        date: cleanContestId ? undefined : date,
        platform: platform || undefined,
        contestId: cleanContestId || undefined,
    };
}
export function ContestAttendancePage() {
    const [selectedDate, setSelectedDate] = useState(todayIstDate);
    const [platformFilter, setPlatformFilter] = useState('');
    const [contestIdInput, setContestIdInput] = useState('');
    const [scopeFilter, setScopeFilter] = useState('all');
    const [yearFilter, setYearFilter] = useState('all');
    const [data, setData] = useState(null);
    const [syncing, setSyncing] = useState(false);
    const [notice, setNotice] = useState(null);
    const [errorBanner, setErrorBanner] = useState(null);
    const reqIdRef = useRef(0);
    const load = async (date = selectedDate, platform = platformFilter, scope = scopeFilter, year = yearFilter) => {
        const reqId = ++reqIdRef.current;
        const params = new URLSearchParams({ date, scope, year });
        if (platform)
            params.set('platform', platform);
        try {
            const res = await apiRequest(`/analytics/contests/daily?${params.toString()}`);
            if (reqIdRef.current === reqId) {
                setErrorBanner(null);
                setData(res);
            }
        }
        catch (err) {
            if (reqIdRef.current === reqId) {
                setErrorBanner(err instanceof Error ? err.message : 'Failed to load contest attendance');
            }
        }
    };
    useEffect(() => {
        void load();
    }, [selectedDate, platformFilter, scopeFilter, yearFilter]);
    const handleSyncContests = async () => {
        if (platformFilter === 'ACM') {
            setNotice('Select Codeforces, LeetCode, CodeChef, or All Platforms to sync external contests.');
            return;
        }
        setSyncing(true);
        setNotice(null);
        try {
            const payload = buildContestSyncPayload({
                date: selectedDate,
                platform: platformFilter,
                contestId: contestIdInput,
            });
            const res = await apiRequest('/admin/sync-contests', {
                method: 'POST',
                body: JSON.stringify(payload),
            });
            const targetDate = payload.contestId &&
                Array.isArray(res.matchedDates) &&
                res.matchedDates.length > 0 &&
                !res.matchedDates.includes(selectedDate)
                ? res.matchedDates[0]
                : selectedDate;
            if (targetDate !== selectedDate) {
                setSelectedDate(targetDate);
            }
            else {
                await load(targetDate, platformFilter, scopeFilter, yearFilter);
            }
            const label = res.contestId
                ? `${res.platform || platformFilter || 'Contest'} (${res.contestId})`
                : `${platformFilter || 'All Platforms'} on ${selectedDate}`;
            const warnings = res.errors?.length ? ` (${res.errors.length} warning(s))` : '';
            setNotice(`Synced ${res.syncedContestsCount} contest(s) · ${res.participantsRecorded} participant record(s) for ${label}${warnings}.`);
        }
        catch (err) {
            setNotice(err instanceof Error ? err.message : 'Contest sync failed');
        }
        finally {
            setSyncing(false);
        }
    };
    const handleExportCsv = async () => {
        try {
            setErrorBanner(null);
            const params = new URLSearchParams({ date: selectedDate, scope: scopeFilter, year: yearFilter, format: 'csv' });
            if (platformFilter)
                params.set('platform', platformFilter);
            const csv = await apiRequest(`/analytics/contests/daily?${params.toString()}`);
            const blob = new Blob([csv], { type: 'text/csv' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `contest-attendance-${selectedDate}.csv`;
            a.click();
            URL.revokeObjectURL(url);
        }
        catch (err) {
            setErrorBanner(err instanceof Error ? err.message : 'Failed to export CSV');
        }
    };
    if (!data) {
        return errorBanner ? (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-3 text-sm font-medium text-[#B71D18]">
          {errorBanner}
        </div>) : (<div className="py-12 text-center text-sm text-[#637381]">
        Loading contest attendance...
      </div>);
    }
    return (<div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C252E]">
            Daily Contest Attendance
          </h1>
          <p className="text-sm text-[#637381]">
            Track how many ACM members participated in contests on any given day.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void handleSyncContests()} disabled={syncing} className="inline-flex items-center gap-1.5 rounded-lg bg-[#006FEE] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}/>
            {syncing
                ? 'Syncing Contests...'
                : contestIdInput.trim()
                    ? 'Sync Specific Contest'
                    : `Sync ${platformFilter || 'Club'} Contests`}
          </button>
          <button onClick={() => void handleExportCsv()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#1C252E] transition hover:bg-[#F4F6F8]">
            <Download className="h-3.5 w-3.5 text-[#006FEE]"/>
            Export Day CSV
          </button>
        </div>
      </div>

      {errorBanner && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
          {errorBanner}
        </div>)}
      {notice && (<div className="rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/10 px-4 py-2.5 text-sm font-medium text-[#0052CC]">
          {notice}
        </div>)}

      {/* Controls + Quick Date Jump */}
      <GlimpseCard delayMs={0} className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {ATTENDANCE_SCOPE_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setScopeFilter(t.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  scopeFilter === t.key
                    ? 'bg-[#1C252E] text-white'
                    : 'border border-slate-200 bg-white text-[#637381] hover:border-slate-300 hover:text-[#1C252E]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#006FEE]"/>
              <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="font-num rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#1C252E] focus:border-[#006FEE] focus:outline-none"/>
            </div>
            <select aria-label="Filter by platform" value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
              <option value="">All Platforms</option>
              <option value="LeetCode">LeetCode</option>
              <option value="Codeforces">Codeforces</option>
              <option value="CodeChef">CodeChef</option>
              <option value="ACM">ACM</option>
            </select>
            {platformFilter !== 'ACM' && (<input type="text" aria-label="Optional contest ID or URL" value={contestIdInput} onChange={(e) => setContestIdInput(e.target.value)} placeholder="Contest ID or link (opt.)" title="Optional: paste a contest URL (Codeforces / LeetCode / CodeChef) or enter an ID/code (e.g. 2050, weekly-contest-428, START164)" className="font-num w-48 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>)}
            <select aria-label="Filter by year" value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
              {YEAR_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {data.recentContestDates.length > 0 && (<div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-[#637381]">Recent contest dates:</span>
            {data.recentContestDates.map((d) => (<button key={d.date} onClick={() => setSelectedDate(d.date)} title={d.contests.join(', ')} className={`font-num rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${d.date === selectedDate
                    ? 'border-[#006FEE] bg-[#006FEE]/12 font-semibold text-[#0052CC]'
                    : 'border-slate-200 bg-[#F9FAFB] text-[#637381] hover:border-slate-300 hover:text-[#1C252E]'}`}>
                {d.date} ({d.participantCount})
              </button>))}
          </div>)}
      </GlimpseCard>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Participated" value={`${data.participatedCount} / ${data.totalActiveMembers}`} sublabel={`Members who gave contest on ${data.date}`} icon={<CheckCircle2 className="h-5 w-5"/>} accent="emerald"/>
        <StatCard label="Attendance Rate" value={`${data.participationPercentage}%`} sublabel="Active club participation" icon={<Users className="h-5 w-5"/>} accent="cyan"/>
        <StatCard label="Did Not Participate" value={data.absentCount} sublabel="Active members absent" icon={<UserX className="h-5 w-5"/>} accent="rose"/>
        <StatCard label="Contests Held" value={data.contestsOnDate.length} sublabel={data.contestsOnDate.map((c) => c.platform).join(', ') ||
            'No recorded contests'} icon={<Trophy className="h-5 w-5"/>} accent="amber"/>
      </div>

      {data.contestsOnDate.length > 0 && (<div className="flex flex-wrap gap-2">
          {data.contestsOnDate.map((c) => (<div key={`${c.platform}:${c.contestId}`} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-xs">
              <span className="font-semibold text-[#0052CC]">{c.platform}</span>{' '}
              · <span className="font-medium text-[#1C252E]">{c.contestName}</span>{' '}
              <span className="font-num text-[#637381]">
                ({c.participantCount} participants)
              </span>
            </div>))}
        </div>)}

      {/* Participated Members Table */}
      <GlimpseCard delayMs={350} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-[#1C252E]">
          Participated on <span className="font-num">{data.date}</span> (
          <span className="font-num">{data.participatedCount}</span>)
        </h2>
        {data.participants.length === 0 ? (<p className="text-sm text-[#919EAB]">
            No club members have recorded contest participation on {data.date}.
            Click a recent contest date above or run &ldquo;Sync Club
            Contests&rdquo;.
          </p>) : (<div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-[#637381]">
                <tr>
                  <th className="pb-2.5 pr-4">Member</th>
                  <th className="pb-2.5 pr-4">Mentor</th>
                  <th className="pb-2.5 pr-4">Platform</th>
                  <th className="pb-2.5 pr-4">Contest</th>
                  <th className="pb-2.5 pr-4">Rank</th>
                  <th className="pb-2.5 pr-4">Rating</th>
                  <th className="pb-2.5 text-right">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {data.participants.flatMap((p) => p.contests.map((c) => (<tr key={`${p.memberId}-${c.id}`} className="hover:bg-[#F9FAFB]">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-[#1C252E]">{p.name}</p>
                        <p className="text-xs text-[#637381]">
                          {p.branch} · {p.academicYear}
                          {p.roleLabel ? ` · ${p.roleLabel}` : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#637381]">
                        {p.mentorName ?? 'Unassigned'}
                      </td>
                      <td className="py-3 pr-4 text-xs font-semibold text-[#0052CC]">
                        {c.platform}
                      </td>
                      <td className="py-3 pr-4 text-xs text-[#1C252E]">
                        {c.contestName}
                      </td>
                      <td className="font-num py-3 pr-4 text-xs text-[#637381]">
                        #{c.rank ?? '—'}
                      </td>
                      <td className="font-num py-3 pr-4 text-xs font-medium text-[#1C252E]">
                        {c.ratingAfter ?? '—'}
                      </td>
                      <td className="font-num py-3 text-right text-xs font-semibold">
                        {c.ratingDelta != null ? (<span className={c.ratingDelta >= 0
                        ? 'text-[#0052CC]'
                        : 'text-[#B71D18]'}>
                            {c.ratingDelta >= 0
                        ? `+${c.ratingDelta}`
                        : c.ratingDelta}
                          </span>) : ('—')}
                      </td>
                    </tr>)))}
              </tbody>
            </table>
          </div>)}
      </GlimpseCard>

      {/* Non-participants Table */}
      <GlimpseCard delayMs={700} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-[#1C252E]">
          Did Not Participate on <span className="font-num">{data.date}</span> (
          <span className="font-num">{data.absentCount}</span>)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-[#637381]">
              <tr>
                <th className="pb-2.5 pr-4">Member</th>
                <th className="pb-2.5 pr-4">Branch</th>
                <th className="pb-2.5 pr-4">Assigned Mentor</th>
                <th className="pb-2.5 text-right">Connected Handles</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {data.nonParticipants.map((m) => (<tr key={m.memberId} className="hover:bg-[#F9FAFB]">
                  <td className="py-2.5 pr-4 font-medium text-[#1C252E]">
                    <div>{m.name}</div>
                    {m.roleLabel && (
                      <div className="text-[11px] font-medium text-[#0052CC]">{m.roleLabel}</div>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-[#637381]">
                    {m.branch} · {m.academicYear}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-[#637381]">
                    {m.mentorName ?? 'Unassigned'}
                  </td>
                  <td className="py-2.5 text-right font-mono text-[11px] text-[#637381]">
                    {[
                m.platforms.leetcode && `LC:${m.platforms.leetcode}`,
                m.platforms.codeforces && `CF:${m.platforms.codeforces}`,
                m.platforms.codechef && `CC:${m.platforms.codechef}`,
            ]
                .filter(Boolean)
                .join(' · ') || 'None'}
                  </td>
                </tr>))}
            </tbody>
          </table>
        </div>
      </GlimpseCard>
    </div>);
}
