import { useEffect, useState } from 'react';
import { Download, RefreshCw, Shield, Sliders, UserPlus, Users, } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, } from 'recharts';
import { apiRequest } from '../services/api';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { GlimpseCard } from '../components/GlimpseCard';
import { ProfileChangeRequestsPanel } from '../components/ProfileChangeRequestsPanel';
export function CoreDashboardPage({ tab }) {
    const [club, setClub] = useState(null);
    const [members, setMembers] = useState([]);
    const [mentors, setMentors] = useState([]);
    const [history, setHistory] = useState([]);
    const [settings, setSettings] = useState(null);
    const [rotation, setRotation] = useState(null);
    const [auditLogs, setAuditLogs] = useState([]);
    const [pendingProfileRequests, setPendingProfileRequests] = useState([]);
    const [message, setMessage] = useState(null);
    const [error, setError] = useState(null);
    // Create member/invite form
    const [newName, setNewName] = useState('');
    const [newEmail, setNewEmail] = useState('');
    const [newBranch, setNewBranch] = useState('CSE');
    const [newYear, setNewYear] = useState('2027');
    const [newMentorId, setNewMentorId] = useState('mentor-001');
    const [newRole, setNewRole] = useState('member');
    const [newMembershipType, setNewMembershipType] = useState('official');
    const [newPassword, setNewPassword] = useState('');
    const [tierFilter, setTierFilter] = useState('all');
    const [lastInviteToken, setLastInviteToken] = useState(null);
    const [lastTempPassword, setLastTempPassword] = useState(null);
    // Assign mentor form
    const [assignMemberId, setAssignMemberId] = useState('');
    const [assignMentorId, setAssignMentorId] = useState('');
    const [assignReason, setAssignReason] = useState('Semester rebalancing');
    // New batch form
    const [batchName, setBatchName] = useState('');
    const [batchYear, setBatchYear] = useState('2027');
    const [batchSem, setBatchSem] = useState('Spring 2027');
    const loadAll = async () => {
        try {
            const [clubRes, usersRes, mentorsRes, histRes, settingsRes, rotRes, logsRes, reqRes,] = await Promise.all([
                apiRequest('/analytics/club'),
                apiRequest('/users?role=member&limit=100'),
                apiRequest('/mentors'),
                apiRequest('/mentors/assignments/history'),
                apiRequest('/admin/settings'),
                apiRequest('/potd/rotation?days=7'),
                apiRequest('/admin/audit-logs?limit=50'),
                apiRequest('/profiles/change-requests').catch(() => ({ pendingApprovals: [] })),
            ]);
            setClub(clubRes);
            setMembers(usersRes.items);
            setMentors(mentorsRes.mentors);
            setHistory(histRes.history);
            setSettings(settingsRes.settings);
            setRotation(rotRes.rotation);
            setAuditLogs(logsRes.logs);
            setPendingProfileRequests(reqRes.pendingApprovals ?? []);
            if (!assignMemberId && usersRes.items[0]) {
                setAssignMemberId(usersRes.items[0].id);
            }
            if (!assignMentorId && mentorsRes.mentors[0]) {
                setAssignMentorId(mentorsRes.mentors[0].id);
            }
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load Core data');
        }
    };
    useEffect(() => {
        void loadAll();
    }, [tab]);
    const handleInviteUser = async (e) => {
        e.preventDefault();
        setError(null);
        setMessage(null);
        setLastTempPassword(null);
        try {
            const res = await apiRequest('/users', {
                method: 'POST',
                body: JSON.stringify({
                    name: newName,
                    email: newEmail,
                    branch: newBranch,
                    academicYear: newYear,
                    role: newRole,
                    membershipType: newRole === 'member' ? newMembershipType : undefined,
                    mentorId: newRole === 'member' && newMentorId ? newMentorId : undefined,
                    password: newPassword.trim() || undefined,
                }),
            });
            setNewName('');
            setNewEmail('');
            setNewPassword('');
            setLastInviteToken(res.inviteToken ?? null);
            setMessage(res.inviteToken
                ? 'Account created with verified invitation token.'
                : 'Account created with temporary password (user must change on first login).');
            await loadAll();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Create user failed');
        }
    };
    const handleResetPassword = async (m) => {
        setError(null);
        setMessage(null);
        setLastInviteToken(null);
        try {
            const res = await apiRequest(`/users/${m.id}/reset-password`, {
                method: 'POST',
                body: JSON.stringify({}),
            });
            setLastTempPassword({ email: m.email, password: res.temporaryPassword });
            setMessage(`Temporary password generated for ${m.name}.`);
            await loadAll();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Password reset failed');
        }
    };
    const handleResendInvite = async (m) => {
        setError(null);
        setMessage(null);
        setLastTempPassword(null);
        try {
            const res = await apiRequest(`/users/${m.id}/resend-invite`, {
                method: 'POST',
            });
            setLastInviteToken(res.inviteToken ?? null);
            setMessage(`Fresh invite token generated for ${m.name}.`);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Resend invite failed');
        }
    };
    const handleToggleStatus = async (m) => {
        const endpoint = m.status === 'active'
            ? `/users/${m.id}/deactivate`
            : `/users/${m.id}/activate`;
        await apiRequest(endpoint, { method: 'POST' });
        await loadAll();
    };
    const handlePromote = async (memberId) => {
        await apiRequest(`/users/${memberId}/promote`, { method: 'POST' });
        setMessage(`Promoted ${memberId} to Mentor.`);
        await loadAll();
    };
    const handleAssignMentor = async (e) => {
        e.preventDefault();
        await apiRequest('/mentors/assign', {
            method: 'POST',
            body: JSON.stringify({
                memberId: assignMemberId,
                mentorId: assignMentorId,
                reason: assignReason,
            }),
        });
        setMessage('Member assigned and assignment history preserved.');
        await loadAll();
    };
    const handleSaveSettings = async (e) => {
        e.preventDefault();
        if (!settings)
            return;
        await apiRequest('/admin/settings', {
            method: 'PATCH',
            body: JSON.stringify({
                scoringWeights: settings.scoringWeights,
                mentorPermissions: settings.mentorPermissions,
                integrationsEnabled: settings.integrationsEnabled,
            }),
        });
        setMessage('Platform settings and scoring weights saved.');
    };
    const handleSyncClub = async () => {
        const res = await apiRequest('/admin/sync-all', { method: 'POST' });
        setMessage(`Club sync finished: ${res.syncedCount} synced, ${res.failedCount} failed.`);
        await loadAll();
    };
    const handleExportClubCsv = async () => {
        const csv = await apiRequest('/admin/export?format=csv');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'acm-codehub-club-report.csv';
        a.click();
        URL.revokeObjectURL(url);
    };
    const handleCreateBatch = async (e) => {
        e.preventDefault();
        await apiRequest('/admin/batches', {
            method: 'POST',
            body: JSON.stringify({
                name: batchName,
                academicYear: batchYear,
                semester: batchSem,
                startDate: '2027-01-10',
                endDate: '2027-05-15',
                active: true,
            }),
        });
        setBatchName('');
        setMessage('New academic batch activated.');
        await loadAll();
    };
    if (!club) {
        return (<div className="py-12 text-center text-sm text-zinc-400">
        Loading ACM Core console...
      </div>);
    }
    return (<div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            ACM Core Command Center
          </h1>
          <p className="text-sm text-zinc-400">
            Club-wide administration, mentor hierarchy, scoring, and audit logs.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void handleSyncClub()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-500">
            <RefreshCw className="h-3.5 w-3.5"/>
            Sync All Members
          </button>
          <button onClick={() => void handleExportClubCsv()} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-900">
            <Download className="h-3.5 w-3.5"/>
            Export Club CSV
          </button>
        </div>
      </div>

      {message && (<div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {message}
        </div>)}
      {error && (<div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
          {error}
        </div>)}

      {(tab === 'overview' ||
            tab === 'mentors-admin' ||
            tab === 'members-admin') && (<ProfileChangeRequestsPanel title="Mentor Profile Change Requests" subtitle="Mentors require ACM Core permission before their CP profile handles can be updated." requests={pendingProfileRequests} onReviewed={async (msg) => {
                setError(null);
                setMessage(msg);
                await loadAll();
            }} onError={(errMsg) => setError(errMsg)}/>)}

      {(tab === 'overview' || tab === 'club-analytics') && (<>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Active Members" value={`${club.overview.activeMembers}/${club.overview.totalMembers}`} sublabel={`${club.overview.connectedAccounts} connected CP handles`} icon={<Users className="h-5 w-5"/>} accent="cyan"/>
            <StatCard label="Total Mentors" value={club.overview.totalMentors} sublabel="Active cohort mentors" icon={<Shield className="h-5 w-5"/>} accent="indigo"/>
            <StatCard label="Verified POTDs" value={club.overview.verifiedCompletions} sublabel={`${club.overview.totalPotdsPublished} POTDs published`} accent="emerald"/>
            <StatCard label="Avg ACM Score" value={club.overview.averageAcmScore} sublabel="Club-wide performance score" accent="amber"/>
          </div>

          <GlimpseCard delayMs={0} className="p-5">
            <h2 className="mb-4 text-base font-semibold text-white">
              Mentor-wise Group Performance
            </h2>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={club.mentorAnalytics}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a"/>
                  <XAxis dataKey="mentorName" stroke="#a1a1aa" fontSize={12}/>
                  <YAxis stroke="#a1a1aa" fontSize={12}/>
                  <Tooltip contentStyle={{
                backgroundColor: '#09090b',
                borderColor: '#27272a',
            }}/>
                  <Legend />
                  <Bar dataKey="avgProblemsSolved" name="Avg Solved" fill="#22d3ee" radius={[4, 4, 0, 0]}/>
                  <Bar dataKey="avgAcmScore" name="Avg ACM Score" fill="#34d399" radius={[4, 4, 0, 0]}/>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlimpseCard>
        </>)}

      {tab === 'members-admin' && (<div className="space-y-6">
          <GlimpseCard delayMs={0} className="p-5">
            <form onSubmit={handleInviteUser}>
            <div className="mb-3 flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-cyan-400"/>
              <h2 className="text-base font-semibold text-white">
                Invite Member or Create Mentor
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <input required placeholder="Full Name" value={newName} onChange={(e) => setNewName(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
              <input required type="email" placeholder="College Email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
              <input required placeholder="Branch" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
              <input required placeholder="Academic Year" value={newYear} onChange={(e) => setNewYear(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
              <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100">
                <option value="member">Member</option>
                <option value="mentor">Mentor</option>
              </select>
              {newRole === 'member' && (<>
                  <select value={newMembershipType} onChange={(e) => setNewMembershipType(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100">
                    <option value="official">Official Member (Mentee)</option>
                    <option value="unofficial">Unofficial / Basic Member</option>
                  </select>
                  <select value={newMentorId} onChange={(e) => setNewMentorId(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100">
                    <option value="">No Mentor Assigned</option>
                    {mentors.map((m) => (<option key={m.id} value={m.id}>
                        {m.name}
                      </option>))}
                  </select>
                </>)}
              <input type="text" placeholder="Temp Password (optional)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
            </div>
            <button type="submit" className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500">
              {newPassword.trim() ? 'Create with Temp Password' : 'Generate Verified Invite'}
            </button>
            {lastInviteToken && (<p className="mt-2 font-mono text-xs text-amber-300">
                Invite Token: {lastInviteToken}
              </p>)}
            {lastTempPassword && (<p className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 font-mono text-xs text-amber-200">
                Temp Password for {lastTempPassword.email}: <strong>{lastTempPassword.password}</strong> (share privately; user must change on login)
              </p>)}
            </form>
          </GlimpseCard>

          <GlimpseCard delayMs={300} className="p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-white">
                All Club Members
              </h2>
              <div className="flex gap-1.5 rounded-lg bg-zinc-900 p-1 text-xs">
                {[['all', 'All'], ['official', 'Official (Mentees)'], ['unofficial', 'Unofficial']].map(([val, label]) => (<button key={val} type="button" onClick={() => setTierFilter(val)} className={`rounded-md px-2.5 py-1 font-medium transition ${tierFilter === val
            ? 'bg-cyan-500 text-zinc-950'
            : 'text-zinc-400 hover:text-zinc-200'}`}>
                    {label}
                  </button>))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
                  <tr>
                    <th className="pb-2.5 pr-4">Name</th>
                    <th className="pb-2.5 pr-4">Email</th>
                    <th className="pb-2.5 pr-4">Tier</th>
                    <th className="pb-2.5 pr-4">Branch</th>
                    <th className="pb-2.5 pr-4">Mentor</th>
                    <th className="pb-2.5 pr-4">Status</th>
                    <th className="pb-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {members
            .filter((m) => {
            const tier = m.membershipType ?? (m.mentorId ? 'official' : 'unofficial');
            return tierFilter === 'all' || tier === tierFilter;
        })
            .map((m) => {
            const tier = m.membershipType ?? (m.mentorId ? 'official' : 'unofficial');
            return (<tr key={m.id}>
                      <td className="py-3 pr-4 font-medium text-zinc-100">
                        {m.name}
                      </td>
                      <td className="py-3 pr-4 text-xs text-zinc-400">
                        {m.email}
                      </td>
                      <td className="py-3 pr-4">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${tier === 'official'
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'bg-zinc-800 text-zinc-400'}`}>
                          {tier === 'official' ? 'Official' : 'Unofficial'}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-xs text-zinc-300">
                        {m.branch} ·{' '}
                        <span className="font-num">{m.academicYear}</span>
                      </td>
                      <td className="py-3 pr-4 text-xs text-cyan-300">
                        {mentors.find((mt) => mt.id === m.mentorId)?.name ??
                    'Unassigned'}
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={m.status}/>
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {m.status === 'invited' && (<button onClick={() => void handleResendInvite(m)} className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-300 hover:bg-amber-500/20">
                              Resend Invite
                            </button>)}
                          <button onClick={() => void handleResetPassword(m)} className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-xs text-cyan-300 hover:bg-cyan-500/20">
                            Reset Password
                          </button>
                          <button onClick={() => void handlePromote(m.id)} className="rounded border border-indigo-500/30 bg-indigo-500/10 px-2 py-1 text-xs text-indigo-300 hover:bg-indigo-500/20">
                            Promote
                          </button>
                          <button onClick={() => void handleToggleStatus(m)} className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800">
                            {m.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>);
        })}
                </tbody>
              </table>
            </div>
          </GlimpseCard>
        </div>)}

      {tab === 'mentors-admin' && (<div className="space-y-6">
          <GlimpseCard delayMs={0} className="p-5">
            <form onSubmit={handleAssignMentor}>
            <h2 className="mb-3 text-base font-semibold text-white">
              Assign / Reassign Member to Mentor
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <select value={assignMemberId} onChange={(e) => setAssignMemberId(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100">
                {members.map((m) => (<option key={m.id} value={m.id}>
                    {m.name} (current: {m.mentorId ?? 'none'})
                  </option>))}
              </select>
              <select value={assignMentorId} onChange={(e) => setAssignMentorId(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100">
                {mentors.map((mt) => (<option key={mt.id} value={mt.id}>
                    {mt.name} ({mt.assignedCount} members)
                  </option>))}
              </select>
              <input value={assignReason} onChange={(e) => setAssignReason(e.target.value)} placeholder="Reason for assignment" className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
            </div>
            <button type="submit" className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500">
              Update Assignment (Preserve History)
            </button>
            </form>
          </GlimpseCard>

          {rotation && (<GlimpseCard delayMs={300} className="p-5">
              <h2 className="mb-2 text-base font-semibold text-white">
                Daily Mentor POTD Turn Rotation
              </h2>
              <p className="mb-3 text-xs text-zinc-400">
                Mentors rotate daily starting from anchor date{' '}
                <span className="font-num text-zinc-200">
                  {rotation.anchorDate}
                </span>{' '}
                to post one shared POTD for all members.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {rotation.mentorOrder.map((mId, idx) => {
                    const mName = mentors.find((m) => m.id === mId)?.name ?? mId;
                    return (<span key={mId} className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300">
                      Day {idx + 1}: {mName}
                    </span>);
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {mentors.map((mt) => {
                    const included = rotation.mentorOrder.includes(mt.id);
                    return (<button key={mt.id} type="button" onClick={async () => {
                            const nextOrder = included
                                ? rotation.mentorOrder.filter((id) => id !== mt.id)
                                : [...rotation.mentorOrder, mt.id];
                            if (nextOrder.length === 0)
                                return;
                            const res = await apiRequest('/potd/rotation', {
                                method: 'PUT',
                                body: JSON.stringify({
                                    anchorDate: rotation.anchorDate,
                                    mentorOrder: nextOrder,
                                }),
                            });
                            setRotation(res.rotation);
                            setMessage('Mentor POTD rotation updated.');
                        }} className={`rounded-md border px-2.5 py-1 text-xs ${included
                            ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-700 bg-zinc-950 text-zinc-400'}`}>
                      {included ? `✓ ${mt.name}` : `+ Add ${mt.name}`}
                    </button>);
                })}
              </div>
            </GlimpseCard>)}

          <GlimpseCard delayMs={600} className="p-5">
            <h2 className="mb-3 text-base font-semibold text-white">
              Assignment History Log
            </h2>
            <div className="space-y-2 text-xs">
              {history.map((h) => (<div key={h.id} className="flex flex-wrap items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2">
                  <span>
                    <span className="font-mono text-cyan-300">{h.memberId}</span>{' '}
                    moved from{' '}
                    <span className="text-zinc-400">
                      {h.previousMentorId ?? 'unassigned'}
                    </span>{' '}
                    → <span className="text-emerald-300">{h.newMentorId}</span>{' '}
                    ({h.reason})
                  </span>
                  <span className="font-num text-zinc-500">
                    {h.changedAt.slice(0, 10)}
                  </span>
                </div>))}
            </div>
          </GlimpseCard>
        </div>)}

      {tab === 'batches' && settings && (<div className="space-y-6">
          <GlimpseCard delayMs={0} className="p-5">
            <form onSubmit={handleCreateBatch}>
            <h2 className="mb-3 text-base font-semibold text-white">
              Start New Academic Semester / Batch
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <input required placeholder="Batch Name (e.g. Spring 2027)" value={batchName} onChange={(e) => setBatchName(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
              <input required placeholder="Academic Year" value={batchYear} onChange={(e) => setBatchYear(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
              <input required placeholder="Semester" value={batchSem} onChange={(e) => setBatchSem(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
            </div>
            <button type="submit" className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500">
              Create &amp; Activate Batch
            </button>
            </form>
          </GlimpseCard>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {settings.batches.map((b, idx) => (<GlimpseCard key={b.id} delayMs={300 + idx * 180} className="p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-white">{b.name}</h3>
                  <StatusBadge status={b.active ? 'active' : 'inactive'}/>
                </div>
                <p className="font-num mt-1 text-xs text-zinc-400">
                  {b.semester} · AY {b.academicYear} · {b.startDate} to{' '}
                  {b.endDate}
                </p>
              </GlimpseCard>))}
          </div>
        </div>)}

      {tab === 'integrations' && settings && (<GlimpseCard delayMs={0} className="p-6">
          <form onSubmit={handleSaveSettings} className="space-y-6">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-cyan-400"/>
            <h2 className="text-base font-semibold text-white">
              Scoring Weights, Mentor Permissions &amp; Platform Integrations
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {[
                ['problemSolving', 'Problem Solving (P)'],
                ['contest', 'Contest Perf (C)'],
                ['consistency', 'Consistency (D)'],
                ['potdParticipation', 'POTD Participation (A)'],
            ].map(([key, label]) => (<div key={key}>
                <label className="mb-1 block text-xs text-zinc-400">
                  {label}
                </label>
                <input type="number" step="0.05" min="0" max="1" value={settings.scoringWeights[key]} onChange={(e) => setSettings({
                    ...settings,
                    scoringWeights: {
                        ...settings.scoringWeights,
                        [key]: Number(e.target.value),
                    },
                })} className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-num text-sm text-zinc-100"/>
              </div>))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex items-center gap-2.5 text-sm text-zinc-200">
              <input type="checkbox" checked={settings.mentorPermissions.canPublishPotdOnTurn} onChange={(e) => setSettings({
                ...settings,
                mentorPermissions: {
                    ...settings.mentorPermissions,
                    canPublishPotdOnTurn: e.target.checked,
                },
            })}/>
              Allow Mentors to Publish POTD on Their Daily Turn
            </label>
          </div>

          <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500">
            Save Configuration
          </button>
          </form>
        </GlimpseCard>)}

      {tab === 'audit-logs' && (<GlimpseCard delayMs={0} className="p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Platform Audit Logs
          </h2>
          <div className="space-y-2 text-xs">
            {auditLogs.map((log) => (<div key={log.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2">
                <div>
                  <span className="font-mono text-cyan-400">{log.action}</span>{' '}
                  <span className="text-zinc-300">by {log.actorName}</span>{' '}
                  <span className="text-zinc-500">
                    ({log.actorRole}) → {log.targetType}:{log.targetId}
                  </span>
                </div>
                <span className="font-num text-zinc-500">{log.timestamp}</span>
              </div>))}
          </div>
        </GlimpseCard>)}
    </div>);
}
