import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, GripVertical, RefreshCw, RotateCcw, Save, Shield, Sliders, UserCheck, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, } from 'recharts';
import { apiRequest } from '../services/api';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { GlimpseCard } from '../components/GlimpseCard';
import { ProfileChangeRequestsPanel } from '../components/ProfileChangeRequestsPanel';
import { SearchableSelect } from '../components/SearchableSelect';
export function CoreDashboardPage({ tab }) {
    const [club, setClub] = useState(null);
    const [members, setMembers] = useState([]);
    const [mentors, setMentors] = useState([]);
    const [history, setHistory] = useState([]);
    const [settings, setSettings] = useState(null);
    const [rotation, setRotation] = useState(null);
    const [rotationHistory, setRotationHistory] = useState([]);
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
    const [assignReason, setAssignReason] = useState('');
    const [memberFilter, setMemberFilter] = useState('all');
    // Role switch (Member <-> Mentor)
    const [rolePromoteMemberId, setRolePromoteMemberId] = useState('');
    const [roleDemoteMentorId, setRoleDemoteMentorId] = useState('');
    // POTD rotation sequence editor
    const [draftMentorOrder, setDraftMentorOrder] = useState([]);
    const [draftAnchorDate, setDraftAnchorDate] = useState('');
    const [draggedMentorIndex, setDraggedMentorIndex] = useState(null);
    const [dragOverIndex, setDragOverIndex] = useState(null);
    // New batch form
    const [batchName, setBatchName] = useState('');
    const [batchYear, setBatchYear] = useState('2027');
    const [batchSem, setBatchSem] = useState('Spring 2027');
    const loadAll = async () => {
        try {
            const [clubRes, usersRes, mentorsRes, histRes, settingsRes, rotRes, logsRes, reqRes,] = await Promise.all([
                apiRequest('/analytics/club'),
                apiRequest('/users?role=member&limit=500'),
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
            setRotationHistory(rotRes.history ?? []);
            setDraftMentorOrder(rotRes.rotation?.mentorOrder ?? []);
            setDraftAnchorDate(rotRes.rotation?.anchorDate ?? '');
            setAuditLogs(logsRes.logs);
            setPendingProfileRequests(reqRes.pendingApprovals ?? []);
            if ((!assignMemberId || !usersRes.items.some((u) => u.id === assignMemberId)) && usersRes.items[0]) {
                setAssignMemberId(usersRes.items[0].id);
            }
            if ((!assignMentorId || !mentorsRes.mentors.some((m) => m.id === assignMentorId)) && mentorsRes.mentors[0]) {
                setAssignMentorId(mentorsRes.mentors[0].id);
            }
            if ((!rolePromoteMemberId || !usersRes.items.some((u) => u.id === rolePromoteMemberId)) && usersRes.items[0]) {
                setRolePromoteMemberId(usersRes.items[0].id);
            }
            if ((!roleDemoteMentorId || !mentorsRes.mentors.some((m) => m.id === roleDemoteMentorId)) && mentorsRes.mentors[0]) {
                setRoleDemoteMentorId(mentorsRes.mentors[0].id);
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
        if (!memberId) return;
        setError(null);
        setMessage(null);
        try {
            const target = members.find((m) => m.id === memberId);
            await apiRequest(`/users/${memberId}/promote`, { method: 'POST' });
            setMessage(`Promoted ${target?.name ?? memberId} to Mentor.`);
            await loadAll();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to promote member');
        }
    };
    const handleDemote = async (mentorId) => {
        if (!mentorId) return;
        setError(null);
        setMessage(null);
        try {
            const target = mentors.find((m) => m.id === mentorId);
            await apiRequest(`/users/${mentorId}/demote`, { method: 'POST' });
            setMessage(`Changed ${target?.name ?? mentorId} from Mentor to Member.`);
            await loadAll();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to demote mentor');
        }
    };
    const handleAssignMentor = async (e) => {
        e.preventDefault();
        if (!assignMemberId || !assignMentorId) return;
        setError(null);
        setMessage(null);
        try {
            await apiRequest('/mentors/assign', {
                method: 'POST',
                body: JSON.stringify({
                    memberId: assignMemberId,
                    mentorId: assignMentorId,
                    reason: assignReason.trim() || 'Mentor assignment update',
                }),
            });
            setMessage('Member assigned and assignment history preserved.');
            await loadAll();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to assign mentor');
        }
    };
    const moveRotationItem = (fromIdx, toIdx) => {
        if (toIdx < 0 || toIdx >= draftMentorOrder.length || fromIdx === toIdx) return;
        const next = [...draftMentorOrder];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        setDraftMentorOrder(next);
    };
    const handleSaveRotation = async () => {
        if (draftMentorOrder.length === 0) {
            setError('Rotation sequence must include at least one mentor.');
            return;
        }
        setError(null);
        setMessage(null);
        try {
            const res = await apiRequest('/potd/rotation', {
                method: 'PUT',
                body: JSON.stringify({
                    anchorDate: draftAnchorDate || rotation?.anchorDate,
                    mentorOrder: draftMentorOrder,
                }),
            });
            setRotation(res.rotation);
            if (Array.isArray(res.history)) {
                setRotationHistory(res.history);
            }
            setDraftMentorOrder(res.rotation.mentorOrder ?? []);
            setDraftAnchorDate(res.rotation.anchorDate ?? '');
            setMessage('Mentor POTD rotation sequence updated.');
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to update POTD rotation');
        }
    };
    const filteredAssignMembers = useMemo(() => {
        if (memberFilter === '1st-year') {
            return members.filter((m) => (m.academicYear ?? '').toLowerCase().includes('1st') || m.id.startsWith('fy-'));
        }
        if (memberFilter === 'unassigned') {
            return members.filter((m) => !m.mentorId);
        }
        return members;
    }, [members, memberFilter]);
    const assignMemberOptions = useMemo(() => filteredAssignMembers.map((m) => {
        const currentMentorName = mentors.find((mt) => mt.id === m.mentorId)?.name ?? m.mentorId ?? 'Unassigned';
        return {
            value: m.id,
            label: `${m.name} (${m.academicYear ?? 'Member'})`,
            sublabel: `Mentor: ${currentMentorName}`,
            searchText: `${m.email ?? ''} ${m.rollNumber ?? ''} ${m.id} ${currentMentorName}`,
        };
    }), [filteredAssignMembers, mentors]);
    const mentorOptions = useMemo(() => mentors.map((mt) => ({
        value: mt.id,
        label: mt.name,
        sublabel: `${mt.assignedCount ?? 0} members • ${mt.academicYear ?? 'Mentor'}`,
        searchText: `${mt.email ?? ''} ${mt.id}`,
    })), [mentors]);
    const allMemberOptions = useMemo(() => members.map((m) => ({
        value: m.id,
        label: `${m.name} (${m.academicYear ?? 'Member'})`,
        sublabel: m.email,
        searchText: `${m.rollNumber ?? ''} ${m.id}`,
    })), [members]);
    const rotationDirty = useMemo(() => {
        if (!rotation) return false;
        if ((draftAnchorDate || '') !== (rotation.anchorDate || '')) return true;
        if (draftMentorOrder.length !== (rotation.mentorOrder?.length ?? 0)) return true;
        return draftMentorOrder.some((id, idx) => id !== rotation.mentorOrder[idx]);
    }, [rotation, draftAnchorDate, draftMentorOrder]);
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
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Assign / Reassign Member to Mentor
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Type to search or use the dropdown to assign any 1st-year mentee or member to any available mentor.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 p-1 text-xs">
                  {[
                    { key: 'all', label: 'All Members' },
                    { key: '1st-year', label: '1st Year Mentees' },
                    { key: 'unassigned', label: 'Unassigned' },
                  ].map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => {
                        setMemberFilter(f.key);
                        const nextList = f.key === '1st-year'
                          ? members.filter((m) => (m.academicYear ?? '').toLowerCase().includes('1st') || m.id.startsWith('fy-'))
                          : f.key === 'unassigned'
                            ? members.filter((m) => !m.mentorId)
                            : members;
                        if (nextList.length > 0 && !nextList.some((m) => m.id === assignMemberId)) {
                          setAssignMemberId(nextList[0].id);
                        }
                      }}
                      className={`rounded-md px-2.5 py-1 transition ${
                        memberFilter === f.key
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <SearchableSelect
                  options={assignMemberOptions}
                  value={assignMemberId}
                  onChange={setAssignMemberId}
                  placeholder="Search member / 1st-year mentee..."
                  emptyMessage="No matching members"
                />
                <SearchableSelect
                  options={mentorOptions}
                  value={assignMentorId}
                  onChange={setAssignMentorId}
                  placeholder="Search available mentor..."
                  emptyMessage="No matching mentors"
                />
                <input
                  value={assignReason}
                  onChange={(e) => setAssignReason(e.target.value)}
                  placeholder="Reason for assignment"
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-500/60 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={!assignMemberId || !assignMentorId}
                className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
              >
                Update Assignment (Preserve History)
              </button>
            </form>
          </GlimpseCard>

          <GlimpseCard delayMs={150} className="p-5">
            <h2 className="mb-1 text-base font-semibold text-white">
              Role Management (Member ↔ Mentor)
            </h2>
            <p className="mb-4 text-xs text-zinc-400">
              Promote any member to Mentor, or demote a Mentor back to Member (assigned mentees will become unassigned).
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4">
                <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <UserCheck className="h-4 w-4" />
                  Promote Member → Mentor
                </div>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <SearchableSelect
                    className="flex-1"
                    options={allMemberOptions}
                    value={rolePromoteMemberId}
                    onChange={setRolePromoteMemberId}
                    placeholder="Search member to promote..."
                  />
                  <button
                    type="button"
                    disabled={!rolePromoteMemberId}
                    onClick={() => void handlePromote(rolePromoteMemberId)}
                    className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                  >
                    Promote to Mentor
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4">
                <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <UserMinus className="h-4 w-4" />
                  Demote Mentor → Member
                </div>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <SearchableSelect
                    className="flex-1"
                    options={mentorOptions}
                    value={roleDemoteMentorId}
                    onChange={setRoleDemoteMentorId}
                    placeholder="Search mentor to demote..."
                  />
                  <button
                    type="button"
                    disabled={!roleDemoteMentorId}
                    onClick={() => void handleDemote(roleDemoteMentorId)}
                    className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    Demote to Member
                  </button>
                </div>
              </div>
            </div>
          </GlimpseCard>

          {rotation && (<GlimpseCard delayMs={300} className="p-5">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Daily Mentor POTD Turn Rotation
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Drag cards or use arrows to reorder the rotation sequence. Mentors rotate daily from the anchor date to post one shared POTD.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-xs text-zinc-400">
                    <span>Anchor Date:</span>
                    <input
                      type="date"
                      value={draftAnchorDate}
                      onChange={(e) => setDraftAnchorDate(e.target.value)}
                      className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-num text-xs text-zinc-100 focus:border-cyan-500/60 focus:outline-none"
                    />
                  </label>
                  {rotationDirty && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftMentorOrder(rotation.mentorOrder ?? []);
                        setDraftAnchorDate(rotation.anchorDate ?? '');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSaveRotation()}
                    disabled={!rotationDirty}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-40"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Sequence
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {draftMentorOrder.map((mId, idx) => {
                    const mName = mentors.find((m) => m.id === mId)?.name ?? mId;
                    const isDragging = draggedMentorIndex === idx;
                    const isDropTarget = dragOverIndex === idx && draggedMentorIndex !== null && draggedMentorIndex !== idx;
                    return (<div
                      key={mId}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', mId);
                        setDraggedMentorIndex(idx);
                        setDragOverIndex(idx);
                      }}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        if (draggedMentorIndex !== null && dragOverIndex !== idx) {
                          setDragOverIndex(idx);
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (draggedMentorIndex !== null && draggedMentorIndex !== idx) {
                          moveRotationItem(draggedMentorIndex, idx);
                        }
                        setDraggedMentorIndex(null);
                        setDragOverIndex(null);
                      }}
                      onDragEnd={() => {
                        setDraggedMentorIndex(null);
                        setDragOverIndex(null);
                      }}
                      className={`inline-flex cursor-grab select-none items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:cursor-grabbing ${
                        isDropTarget
                          ? 'scale-105 border-cyan-400 bg-cyan-500/25 text-white ring-2 ring-cyan-400/60'
                          : isDragging
                            ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200 opacity-40'
                            : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200'
                      }`}
                    >
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-cyan-400/70" />
                      <span className="text-cyan-400">Day {idx + 1}:</span>
                      <span>{mName}</span>
                      <div className="ml-1 inline-flex items-center gap-0.5 border-l border-cyan-500/20 pl-1.5">
                        <button
                          type="button"
                          title="Move earlier"
                          disabled={idx === 0}
                          onClick={() => moveRotationItem(idx, idx - 1)}
                          className="rounded p-0.5 text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-30"
                        >
                          <ArrowLeft className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Move later"
                          disabled={idx === draftMentorOrder.length - 1}
                          onClick={() => moveRotationItem(idx, idx + 1)}
                          className="rounded p-0.5 text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-30"
                        >
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Remove from rotation"
                          disabled={draftMentorOrder.length <= 1}
                          onClick={() => setDraftMentorOrder((prev) => prev.filter((id) => id !== mId))}
                          className="rounded p-0.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-30"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>);
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {mentors.map((mt) => {
                    const included = draftMentorOrder.includes(mt.id);
                    return (<button key={mt.id} type="button" onClick={() => {
                            const nextOrder = included
                                ? draftMentorOrder.filter((id) => id !== mt.id)
                                : [...draftMentorOrder, mt.id];
                            if (nextOrder.length === 0)
                                return;
                            setDraftMentorOrder(nextOrder);
                        }} className={`rounded-md border px-2.5 py-1 text-xs ${included
                            ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'}`}>
                      {included ? `✓ ${mt.name}` : `+ Add ${mt.name}`}
                    </button>);
                })}
              </div>

              <div className="mt-5 border-t border-zinc-800/80 pt-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Sequence Change History
                </h3>
                {rotationHistory.length === 0 ? (
                  <p className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-3 text-center text-xs text-zinc-500">
                    No rotation sequence changes recorded yet.
                  </p>
                ) : (
                  <div className="max-h-52 space-y-2 overflow-y-auto text-xs">
                    {rotationHistory.map((rh) => {
                      const newOrderNames = (rh.newOrder ?? []).map(
                        (id, i) => `${i + 1}. ${mentors.find((m) => m.id === id)?.name ?? id}`,
                      );
                      return (
                        <div key={rh.id} className="rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-zinc-200">
                              Updated by{' '}
                              <span className="font-medium text-cyan-300">
                                {rh.changedByName ?? rh.changedBy}
                              </span>
                              {rh.previousAnchorDate !== rh.newAnchorDate && (
                                <span className="ml-2 text-zinc-400">
                                  (Anchor: {rh.previousAnchorDate} → {rh.newAnchorDate})
                                </span>
                              )}
                            </span>
                            <span className="font-num text-zinc-500">
                              {(rh.changedAt ?? '').slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-zinc-400">
                            {newOrderNames.join(' → ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </GlimpseCard>)}

          <GlimpseCard delayMs={600} className="p-5">
            <h2 className="mb-3 text-base font-semibold text-white">
              Assignment History Log
            </h2>
            {history.length === 0 ? (
              <p className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-4 text-center text-xs text-zinc-500">
                No assignment changes recorded yet.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {history.map((h) => {
                  const memberName =
                    members.find((m) => m.id === h.memberId)?.name ??
                    mentors.find((mt) => mt.id === h.memberId)?.name ??
                    h.memberId;
                  const prevName = h.previousMentorId
                    ? (mentors.find((mt) => mt.id === h.previousMentorId)?.name ?? h.previousMentorId)
                    : 'unassigned';
                  const nextName = h.newMentorId
                    ? (mentors.find((mt) => mt.id === h.newMentorId)?.name ?? h.newMentorId)
                    : 'unassigned';
                  return (
                    <div key={h.id} className="flex flex-wrap items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2">
                      <span>
                        <span className="font-mono text-cyan-300">{memberName}</span>{' '}
                        moved from{' '}
                        <span className="text-zinc-400">{prevName}</span>{' '}
                        → <span className="text-emerald-300">{nextName}</span>{' '}
                        ({h.reason})
                      </span>
                      <span className="font-num text-zinc-500">
                        {h.changedAt.slice(0, 10)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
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
