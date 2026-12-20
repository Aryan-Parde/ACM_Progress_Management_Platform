import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Download, GripVertical, Megaphone, RefreshCw, RotateCcw, Save, Search, Shield, Sliders, UserCheck, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, } from 'recharts';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { GlimpseCard } from '../components/GlimpseCard';
import { ProfileChangeRequestsPanel } from '../components/ProfileChangeRequestsPanel';
import { SearchableSelect } from '../components/SearchableSelect';
import { ClubHierarchyTree } from '../components/ClubHierarchyTree';
import { UserManageModal } from '../components/UserManageModal';
import { AdminClubNoticesPanel, AdminNoticeComposer } from '../components/AdminClubNoticesCard';
import { matchesUserQuery } from '../utils/clubHierarchy';
import { normalizeEnrollmentId, parseEnrollmentId } from '../utils/enrollment';
import { isMainAdminUser } from '../utils/adminAccess';
import { STUDY_YEAR_OPTIONS } from '../utils/studyYear';
export function CoreDashboardPage({ tab }) {
  const { user: currentUser } = useAuth();
  const isMainAdmin = isMainAdminUser(currentUser);
  const [club, setClub] = useState(null);
  const [members, setMembers] = useState([]);
  const [mentors, setMentors] = useState([]);
  const [coreMembers, setCoreMembers] = useState([]);
  const [history, setHistory] = useState([]);
  const [settings, setSettings] = useState(null);
  const [rotation, setRotation] = useState(null);
  const [rotationHistory, setRotationHistory] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [clubNotices, setClubNotices] = useState([]);
  const [noticeComposerOpen, setNoticeComposerOpen] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [noticeSubmitting, setNoticeSubmitting] = useState(false);
  const [pendingProfileRequests, setPendingProfileRequests] = useState([]);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  // Create member/invite form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newEnrollmentId, setNewEnrollmentId] = useState('');
  const [newBranch, setNewBranch] = useState('CSE');
  const [newYear, setNewYear] = useState('2027');
  const [newStudyYear, setNewStudyYear] = useState('1st');
  const [newMentorId, setNewMentorId] = useState('');
  const [newRole, setNewRole] = useState('member');
  const [newMembershipType, setNewMembershipType] = useState('official');
  const [newPassword, setNewPassword] = useState('');
  const [tierFilter, setTierFilter] = useState('all');
  const [memberSearch, setMemberSearch] = useState('');
  const [mentorSearch, setMentorSearch] = useState('');
  const [coreSearch, setCoreSearch] = useState('');
  const [managedTarget, setManagedTarget] = useState(null);
  const [lastInviteToken, setLastInviteToken] = useState(null);
  const [lastTempPassword, setLastTempPassword] = useState(null);
  const [syncingClub, setSyncingClub] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const rotationDirtyRef = useRef(false);
  // Assign mentor form
  const [assignMemberId, setAssignMemberId] = useState('');
  const [assignMentorId, setAssignMentorId] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  // Role switch (Member <-> Mentor <-> Core)
  const [rolePromoteMemberId, setRolePromoteMemberId] = useState('');
  const [roleDemoteMentorId, setRoleDemoteMentorId] = useState('');
  const [rolePromoteCoreUserId, setRolePromoteCoreUserId] = useState('');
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
      const [clubRes, usersRes, mentorsRes, coresRes, histRes, settingsRes, rotRes, logsRes, reqRes, noticesRes] = await Promise.all([
        apiRequest('/analytics/club'),
        apiRequest('/users?role=member&limit=500'),
        apiRequest('/mentors'),
        apiRequest('/users?role=core&limit=200'),
        apiRequest('/mentors/assignments/history'),
        isMainAdmin ? apiRequest('/admin/settings') : Promise.resolve({ settings: null }),
        apiRequest('/potd/rotation?days=7'),
        isMainAdmin ? apiRequest('/admin/audit-logs?limit=50') : Promise.resolve({ logs: [] }),
        apiRequest('/profiles/change-requests').catch(() => ({ pendingApprovals: [] })),
        isMainAdmin ? apiRequest('/admin/notices').catch(() => ({ notices: [] })) : Promise.resolve({ notices: [] }),
      ]);
      setClub(clubRes);
      setMembers(usersRes.items);
      setMentors(mentorsRes.mentors);
      setCoreMembers(coresRes.items ?? []);
      setHistory(histRes.history);
      setSettings(settingsRes.settings);
      setRotation(rotRes.rotation);
      setRotationHistory(rotRes.history ?? []);
      if (!rotationDirtyRef.current) {
        setDraftMentorOrder(rotRes.rotation?.mentorOrder ?? []);
        setDraftAnchorDate(rotRes.rotation?.anchorDate ?? '');
      }
      setAuditLogs(logsRes.logs);
      setClubNotices(noticesRes.notices ?? []);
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
      const nonCorePool = [...mentorsRes.mentors, ...usersRes.items];
      if ((!rolePromoteCoreUserId || !nonCorePool.some((u) => u.id === rolePromoteCoreUserId)) && nonCorePool[0]) {
        setRolePromoteCoreUserId(nonCorePool[0].id);
      }
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Core data');
    }
  };
  useEffect(() => {
    setLastInviteToken(null);
    setLastTempPassword(null);
    void loadAll();
  }, [tab]);
  const handleInviteUser = async (e) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLastTempPassword(null);
    if (newPassword.trim() && !newEmail.trim()) {
      setError('College email is required when creating an account with a temporary password.');
      return;
    }
    const cleanedEnrollment = normalizeEnrollmentId(newEnrollmentId);
    if (cleanedEnrollment) {
      const parsed = parseEnrollmentId(cleanedEnrollment);
      if (!parsed.valid) {
        setError(parsed.error);
        return;
      }
    }
    try {
      const res = await apiRequest('/users', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          email: newEmail.trim() || undefined,
          enrollmentId: cleanedEnrollment || undefined,
          branch: newBranch,
          academicYear: newYear,
          year: newStudyYear || undefined,
          role: newRole,
          membershipType: newRole === 'member' ? newMembershipType : undefined,
          mentorId: newRole === 'member' && newMentorId ? newMentorId : undefined,
          password: newPassword.trim() || undefined,
        }),
      });
      setNewName('');
      setNewEmail('');
      setNewEnrollmentId('');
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
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
      return false;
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
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Resend invite failed');
      return false;
    }
  };
  const handleCancelInvite = async (m) => {
    setError(null);
    setMessage(null);
    setLastTempPassword(null);
    setLastInviteToken(null);
    try {
      await apiRequest(`/users/${m.id}/cancel-invite`, {
        method: 'POST',
      });
      setMessage(`Cancelled pending invitation for ${m.name}.`);
      await loadAll();
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel invite failed');
      return false;
    }
  };
  const handleUpdateUserYear = async (m, year) => {
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/users/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ year }),
      });
      setMessage(`Updated ${m.name}'s year to ${year} Year.`);
      await loadAll();
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update year');
      return false;
    }
  };
  const handleAssignMentorForUser = async (m, mentorId) => {
    setError(null);
    setMessage(null);
    try {
      await apiRequest('/mentors/assign', {
        method: 'POST',
        body: JSON.stringify({
          memberId: m.id,
          mentorId,
          reason: m.mentorId ? 'Mentor changed via member actions' : 'Mentor assigned via member actions',
        }),
      });
      const targetMentor = mentors.find((mt) => mt.id === mentorId);
      setMessage(`Assigned ${m.name} to ${targetMentor?.name ?? 'mentor'} and preserved assignment history.`);
      await loadAll();
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign mentor');
      return false;
    }
  };
  const handleToggleStatus = async (m) => {
    setError(null);
    setMessage(null);
    try {
      const endpoint = m.status === 'active'
        ? `/users/${m.id}/deactivate`
        : `/users/${m.id}/activate`;
      await apiRequest(endpoint, { method: 'POST' });
      setMessage(`${m.status === 'active' ? 'Deactivated' : 'Activated'} ${m.name}.`);
      await loadAll();
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account status');
      return false;
    }
  };
  const handlePromote = async (memberId) => {
    if (!memberId) return false;
    setError(null);
    setMessage(null);
    try {
      const target = members.find((m) => m.id === memberId);
      await apiRequest(`/users/${memberId}/promote`, { method: 'POST' });
      setMessage(`Promoted ${target?.name ?? memberId} to Mentor.`);
      await loadAll();
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to promote member');
      return false;
    }
  };
  const handleDemote = async (mentorId) => {
    if (!mentorId) return false;
    setError(null);
    setMessage(null);
    try {
      const target = mentors.find((m) => m.id === mentorId);
      await apiRequest(`/users/${mentorId}/demote`, { method: 'POST' });
      setMessage(`Changed ${target?.name ?? mentorId} from Mentor to Member.`);
      await loadAll();
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to demote mentor');
      return false;
    }
  };
  const handlePromoteToCore = async (userId) => {
    if (!userId) return false;
    setError(null);
    setMessage(null);
    try {
      const target = mentors.find((m) => m.id === userId) ?? members.find((m) => m.id === userId);
      await apiRequest(`/users/${userId}/promote-core`, { method: 'POST' });
      setMessage(`Promoted ${target?.name ?? userId} to ACM Core.`);
      await loadAll();
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to promote to ACM Core');
      return false;
    }
  };
  const handleDemoteCore = async (coreId, targetRole = 'mentor') => {
    if (!coreId) return false;
    setError(null);
    setMessage(null);
    try {
      const target = coreMembers.find((c) => c.id === coreId);
      await apiRequest(`/users/${coreId}/demote-core`, {
        method: 'POST',
        body: JSON.stringify({ targetRole }),
      });
      setMessage(`Moved ${target?.name ?? coreId} from ACM Core to ${targetRole === 'mentor' ? 'Mentor' : 'Member'}.`);
      await loadAll();
      return true;
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update ACM Core role');
      return false;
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
  const isFirstYearMember = (m) => m.year === '1st' || (m.academicYear ?? '').toLowerCase().includes('1st') || m.id.startsWith('fy-');
  const filteredAssignMembers = useMemo(() => {
    if (memberFilter === '1st-year') {
      return members.filter(isFirstYearMember);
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
  const coreCandidateOptions = useMemo(() => [
    ...mentors.map((mt) => ({
      value: mt.id,
      label: `${mt.name} (Mentor)`,
      sublabel: mt.email,
      searchText: `${mt.id} mentor`,
    })),
    ...members.map((m) => ({
      value: m.id,
      label: `${m.name} (${m.academicYear ?? 'Member'})`,
      sublabel: m.email,
      searchText: `${m.rollNumber ?? ''} ${m.id} member`,
    })),
  ], [mentors, members]);
  const rotationDirty = useMemo(() => {
    if (!rotation) return false;
    if ((draftAnchorDate || '') !== (rotation.anchorDate || '')) return true;
    if (draftMentorOrder.length !== (rotation.mentorOrder?.length ?? 0)) return true;
    return draftMentorOrder.some((id, idx) => id !== rotation.mentorOrder[idx]);
  }, [rotation, draftAnchorDate, draftMentorOrder]);
  rotationDirtyRef.current = rotationDirty;
  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!settings || savingSettings)
      return;
    setError(null);
    setMessage(null);
    setSavingSettings(true);
    try {
      await apiRequest('/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          scoringWeights: settings.scoringWeights,
          mentorPermissions: settings.mentorPermissions,
          integrationsEnabled: settings.integrationsEnabled,
        }),
      });
      setMessage('Platform settings and scoring weights saved.');
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    }
    finally {
      setSavingSettings(false);
    }
  };
  const handleSyncClub = async () => {
    if (syncingClub) return;
    setError(null);
    setMessage(null);
    setSyncingClub(true);
    try {
      const res = await apiRequest('/admin/sync-all', { method: 'POST' });
      setMessage(`Club sync finished: ${res.syncedCount} synced, ${res.failedCount} failed.`);
      await loadAll();
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Club sync failed');
    }
    finally {
      setSyncingClub(false);
    }
  };
  const handlePostClubNotice = async (e) => {
    e.preventDefault();
    if (!isMainAdmin || noticeSubmitting) return;
    setError(null);
    setMessage(null);
    setNoticeSubmitting(true);
    try {
      const res = await apiRequest('/admin/notices', {
        method: 'POST',
        body: JSON.stringify({
          title: noticeTitle.trim(),
          message: noticeMessage.trim(),
        }),
      });
      if (res?.notification) {
        setClubNotices((prev) => [res.notification, ...prev]);
      }
      setNoticeTitle('');
      setNoticeMessage('');
      setNoticeComposerOpen(false);
      setMessage('Notice posted to all club members.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post notice');
    } finally {
      setNoticeSubmitting(false);
    }
  };
  const handleExportClubCsv = async () => {
    if (exportingCsv) return;
    setError(null);
    setExportingCsv(true);
    try {
      const csv = await apiRequest('/admin/export?format=csv');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'acm-ascent-club-report.csv';
      a.click();
      URL.revokeObjectURL(url);
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    }
    finally {
      setExportingCsv(false);
    }
  };
  const handleCreateBatch = async (e) => {
    e.preventDefault();
    if (creatingBatch) return;
    setError(null);
    setMessage(null);
    setCreatingBatch(true);
    try {
      await apiRequest('/admin/batches', {
        method: 'POST',
        body: JSON.stringify({
          name: batchName.trim(),
          academicYear: batchYear.trim(),
          semester: batchSem.trim(),
          startDate: '2027-01-10',
          endDate: '2027-05-15',
          active: true,
        }),
      });
      setBatchName('');
      setMessage('New academic batch activated.');
      await loadAll();
    }
    catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create batch');
    }
    finally {
      setCreatingBatch(false);
    }
  };
  if (!club) {
    return error ? (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-3 text-sm font-medium text-[#B71D18]">
      {error}
      <button type="button" onClick={() => { setError(null); void loadAll(); }} className="ml-3 underline">
        Retry
      </button>
    </div>) : (<div className="py-12 text-center text-sm text-[#637381]">
      Loading ACM Core console...
    </div>);
  }
  return (<div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-[#1C252E]">
          ACM Core Command Center
        </h1>
        <p className="text-sm text-[#637381]">
          Club-wide administration, mentor hierarchy, scoring, and audit logs.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {tab === 'overview' && isMainAdmin && (
          <button type="button" onClick={() => setNoticeComposerOpen((v) => !v)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#1C252E] transition hover:bg-[#F4F6F8]">
            <Megaphone className="h-3.5 w-3.5 text-[#FFAB00]" />
            Post Notice
          </button>
        )}
        <button onClick={() => void handleSyncClub()} disabled={syncingClub} className="inline-flex items-center gap-1.5 rounded-lg bg-[#006FEE] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${syncingClub ? 'animate-spin' : ''}`} />
          {syncingClub ? 'Syncing...' : 'Sync All Members'}
        </button>
        <button onClick={() => void handleExportClubCsv()} disabled={exportingCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#1C252E] transition hover:bg-[#F4F6F8] disabled:opacity-50">
          <Download className="h-3.5 w-3.5 text-[#006FEE]" />
          {exportingCsv ? 'Exporting...' : 'Export Club CSV'}
        </button>
      </div>
    </div>

    {message && (<div className="rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/10 px-4 py-2.5 text-sm font-medium text-[#0052CC]">
      {message}
    </div>)}
    {error && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
      {error}
    </div>)}

    {tab === 'overview' && isMainAdmin && (
      <AdminNoticeComposer
        open={noticeComposerOpen}
        title={noticeTitle}
        message={noticeMessage}
        submitting={noticeSubmitting}
        onTitleChange={setNoticeTitle}
        onMessageChange={setNoticeMessage}
        onCancel={() => setNoticeComposerOpen(false)}
        onSubmit={handlePostClubNotice}
      />
    )}

    {(tab === 'overview' ||
      tab === 'mentors-admin' ||
      tab === 'members-admin') && (<ProfileChangeRequestsPanel title="Profile Change Requests" subtitle={isMainAdmin ? "Review all pending CP profile handle updates across members and mentors." : "Review pending CP profile handle updates requiring ACM Core approval."} requests={pendingProfileRequests} onReviewed={async (msg) => {
        setError(null);
        setMessage(msg);
        await loadAll();
      }} onError={(errMsg) => setError(errMsg)} />)}

    {(tab === 'overview' || tab === 'club-analytics') && (<>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active Members" value={`${club.overview.activeMembers}/${club.overview.totalMembers}`} sublabel={`${club.overview.connectedAccounts} connected CP handles`} icon={<Users className="h-5 w-5" />} accent="cyan" />
        <StatCard label="Total Mentors" value={club.overview.totalMentors} sublabel="Active cohort mentors" icon={<Shield className="h-5 w-5" />} accent="indigo" />
        <StatCard label="Verified POTDs" value={club.overview.verifiedCompletions} sublabel={`${club.overview.totalPotdsPublished} POTDs published`} accent="emerald" />
        <StatCard label="Avg ACM Score" value={club.overview.averageAcmScore} sublabel="Club-wide performance score" accent="amber" />
      </div>

      <GlimpseCard delayMs={0} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-[#1C252E]">
          Mentor-wise Group Performance
        </h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={club.mentorAnalytics}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--minimals-chart-grid)" />
              <XAxis dataKey="mentorName" stroke="var(--minimals-chart-axis)" fontSize={12} />
              <YAxis stroke="var(--minimals-chart-axis)" fontSize={12} />
              <Tooltip contentStyle={{
                backgroundColor: 'var(--minimals-tooltip-bg)',
                borderColor: 'var(--minimals-tooltip-border)',
                borderRadius: '12px',
                color: 'var(--minimals-ink)',
              }} />
              <Legend />
              <Bar dataKey="avgProblemsSolved" name="Avg Solved" fill="#00B8D9" radius={[6, 6, 0, 0]} />
              <Bar dataKey="avgAcmScore" name="Avg ACM Score" fill="#006FEE" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </GlimpseCard>

      {tab === 'overview' && (<ClubHierarchyTree coreMembers={coreMembers} mentors={mentors} members={members} />)}
      {tab === 'overview' && isMainAdmin && (
        <AdminClubNoticesPanel
          notices={clubNotices}
          composerOpen={noticeComposerOpen}
          onToggleComposer={() => setNoticeComposerOpen((v) => !v)}
        />
      )}
    </>)}

    {tab === 'members-admin' && (<div className="space-y-6">
      <GlimpseCard delayMs={0} className="p-5">
        <form onSubmit={handleInviteUser}>
          <div className="mb-3 flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[#006FEE]" />
            <h2 className="text-base font-semibold text-[#1C252E]">
              Invite Member, Mentor, or ACM Core
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <input required placeholder="Full Name" value={newName} onChange={(e) => setNewName(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
            <input type="email" placeholder={newPassword.trim() ? 'College Email' : 'College Email (optional)'} value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
            <input placeholder="Enrollment ID (optional, BT25CSE027)" value={newEnrollmentId} onChange={(e) => setNewEnrollmentId(e.target.value.toUpperCase())} className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase text-[#1C252E] placeholder:normal-case placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
            <input required placeholder="Branch" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
            <select aria-label="Study Year" value={newStudyYear} onChange={(e) => setNewStudyYear(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
              {STUDY_YEAR_OPTIONS.map((opt) => (<option key={opt.value} value={opt.value}>
                {opt.label}
              </option>))}
            </select>
            <input required placeholder="Academic Year" value={newYear} onChange={(e) => setNewYear(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
            <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
              <option value="member">Member</option>
              <option value="mentor">Mentor</option>
              <option value="core">ACM Core</option>
            </select>
            {newRole === 'member' && (<>
              <select value={newMembershipType} onChange={(e) => setNewMembershipType(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                <option value="official">Official Member</option>
                <option value="unofficial">Unofficial / Basic Member</option>
              </select>
              <select value={newMentorId} onChange={(e) => setNewMentorId(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                <option value="">No Mentor Assigned</option>
                {mentors.map((m) => (<option key={m.id} value={m.id}>
                  {m.name}
                </option>))}
              </select>
            </>)}
            <input type="text" placeholder="Temp Password (optional)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
          </div>
          <button type="submit" className="mt-3 rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC]">
            {newPassword.trim() ? 'Create with Temp Password' : 'Generate Verified Invite'}
          </button>
          {lastInviteToken && (<p className="mt-2 font-mono text-xs font-semibold text-[#B76E00]">
            Invite Token: {lastInviteToken}
          </p>)}
          {lastTempPassword && (<p className="mt-2 rounded-lg border border-[#FFAB00]/30 bg-[#FFAB00]/12 px-3 py-2 font-mono text-xs text-[#B76E00]">
            Temp Password for {lastTempPassword.email}: <strong>{lastTempPassword.password}</strong> (share privately; user must change on login)
          </p>)}
        </form>
      </GlimpseCard>

      <GlimpseCard delayMs={300} className="p-5">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-[#1C252E]">
              All Club Members
            </h2>
            <span className="rounded-full bg-[#F4F6F8] px-2.5 py-0.5 text-xs font-semibold text-[#637381]">
              {members.length}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[210px] flex-1 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#919EAB]" />
              <input type="search" aria-label="Search club members by name" placeholder="Search member by name..." value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-8 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none sm:w-60" />
              {memberSearch && (<button type="button" aria-label="Clear member search" onClick={() => setMemberSearch('')} className="absolute right-2 top-2 rounded p-0.5 text-[#919EAB] hover:text-[#1C252E]">
                <X className="h-3.5 w-3.5" />
              </button>)}
            </div>
            <div className="flex gap-1.5 rounded-lg bg-[#F4F6F8] p-1 text-xs">
              {[['all', 'All'], ['official', 'Official'], ['unofficial', 'Unofficial']].map(([val, label]) => (<button key={val} type="button" onClick={() => setTierFilter(val)} className={`rounded-md px-2.5 py-1 font-medium transition ${tierFilter === val
                ? 'bg-[#1C252E] text-white'
                : 'text-[#637381] hover:text-[#1C252E]'}`}>
                {label}
              </button>))}
            </div>
          </div>
        </div>
        {(() => {
          const visibleMembers = members.filter((m) => {
            const tier = m.membershipType ?? (m.mentorId ? 'official' : 'unofficial');
            return (tierFilter === 'all' || tier === tierFilter) && matchesUserQuery(m, memberSearch);
          });
          if (visibleMembers.length === 0) {
            return (<div className="py-8 text-center text-sm text-[#637381]">
              No members match your current filter.
            </div>);
          }
          return (<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleMembers.map((m) => (<div key={m.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3.5 py-3 transition hover:border-[#006FEE]/35 hover:bg-white dark:hover:bg-[#141418]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold text-[#1C252E]">
                    {m.name}
                  </p>
                  <StatusBadge status={m.status} />
                </div>
                <p className="mt-1 truncate text-xs text-[#637381]">
                  {m.enrollmentId && (<span className="mr-1.5 rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#1C252E]">
                    {m.enrollmentId}
                  </span>)}
                  {m.branch} · <span className="font-num">{m.year ? `${m.year} Year` : m.academicYear}</span>
                </p>
              </div>
              <button type="button" onClick={() => setManagedTarget({ kind: 'member', user: m })} className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C252E] transition hover:border-[#006FEE] hover:text-[#0052CC]">
                Actions
              </button>
            </div>))}
          </div>);
        })()}
      </GlimpseCard>

      <GlimpseCard delayMs={375} className="p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-[#1C252E]">
              Mentors
            </h2>
            <span className="rounded-full bg-[#F4F6F8] px-2.5 py-0.5 text-xs font-semibold text-[#637381]">
              {mentors.length}
            </span>
          </div>
          <div className="relative min-w-[200px] sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#919EAB]" />
            <input type="search" aria-label="Search mentors by name" placeholder="Search mentor by name..." value={mentorSearch} onChange={(e) => setMentorSearch(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-8 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none sm:w-56" />
            {mentorSearch && (<button type="button" aria-label="Clear mentor search" onClick={() => setMentorSearch('')} className="absolute right-2 top-2 rounded p-0.5 text-[#919EAB] hover:text-[#1C252E]">
              <X className="h-3.5 w-3.5" />
            </button>)}
          </div>
        </div>
        {(() => {
          const visibleMentors = mentors.filter((mt) => matchesUserQuery(mt, mentorSearch));
          if (visibleMentors.length === 0) {
            return (<div className="py-8 text-center text-sm text-[#637381]">
              {mentorSearch
                ? `No mentors match “${mentorSearch}”.`
                : 'No mentors added yet.'}
            </div>);
          }
          return (<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleMentors.map((mt) => (<div key={mt.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3.5 py-3 transition hover:border-[#006FEE]/35 hover:bg-white dark:hover:bg-[#141418]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold text-[#1C252E]">
                    {mt.name}
                  </p>
                  <StatusBadge status={mt.status ?? 'active'} />
                </div>
                <p className="mt-1 truncate text-xs text-[#637381]">
                  {mt.enrollmentId && (<span className="mr-1.5 rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#1C252E]">
                    {mt.enrollmentId}
                  </span>)}
                  {mt.branch} · <span className="font-num">{mt.year ? `${mt.year} Year` : mt.academicYear}</span>
                </p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-[#0052CC]">
                  <span className="font-num">{mt.assignedCount ?? 0}</span> mentee{(mt.assignedCount ?? 0) === 1 ? '' : 's'} assigned
                </p>
              </div>
              <button type="button" onClick={() => setManagedTarget({ kind: 'mentor', user: mt })} className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C252E] transition hover:border-[#006FEE] hover:text-[#0052CC]">
                Actions
              </button>
            </div>))}
          </div>);
        })()}
      </GlimpseCard>

      <GlimpseCard delayMs={450} className="p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#1C252E]">
              ACM Core Team ({coreMembers.length})
            </h2>
            <p className="text-xs text-[#637381]">
              All active ACM Core members share full administrative authority and can track their own self progress.
            </p>
          </div>
          <div className="relative min-w-[200px] sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#919EAB]" />
            <input type="search" aria-label="Search ACM Core team by name" placeholder="Search Core member..." value={coreSearch} onChange={(e) => setCoreSearch(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-8 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none sm:w-56" />
            {coreSearch && (<button type="button" aria-label="Clear Core search" onClick={() => setCoreSearch('')} className="absolute right-2 top-2 rounded p-0.5 text-[#919EAB] hover:text-[#1C252E]">
              <X className="h-3.5 w-3.5" />
            </button>)}
          </div>
        </div>
        {(() => {
          const visibleCores = coreMembers.filter((c) => matchesUserQuery(c, coreSearch));
          if (visibleCores.length === 0) {
            return (<div className="py-8 text-center text-sm text-[#637381]">
              No ACM Core members match &ldquo;{coreSearch}&rdquo;.
            </div>);
          }
          return (<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCores.map((c) => {
              const isSelf = c.id === currentUser?.id;
              return (<div key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3.5 py-3 transition hover:border-[#006FEE]/35 hover:bg-white dark:hover:bg-[#141418]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-sm font-semibold text-[#1C252E]">
                      {c.name}
                    </p>
                    {isSelf && (<span className="rounded-full bg-[#006FEE]/15 px-2 py-0.5 text-[10px] font-semibold text-[#0052CC]">
                      You
                    </span>)}
                    <StatusBadge status={c.status ?? 'active'} />
                  </div>
                  <p className="mt-0.5 truncate text-[11px] font-medium text-[#0052CC]">
                    {c.title ?? 'ACM Core Coordinator'}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[#637381]">
                    {c.enrollmentId && (<span className="mr-1.5 rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#1C252E]">
                      {c.enrollmentId}
                    </span>)}
                    {c.branch} · <span className="font-num">{c.year ? `${c.year} Year` : c.academicYear}</span>
                  </p>
                </div>
                <button type="button" onClick={() => setManagedTarget({ kind: 'core', user: c })} className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C252E] transition hover:border-[#006FEE] hover:text-[#0052CC]">
                  Actions
                </button>
              </div>);
            })}
          </div>);
        })()}
      </GlimpseCard>

      <UserManageModal target={managedTarget?.user ?? null} kind={managedTarget?.kind ?? 'member'} mentorName={managedTarget?.user?.mentorId
        ? mentors.find((mt) => mt.id === managedTarget.user.mentorId)?.name ?? null
        : null} mentors={mentors} isSelf={managedTarget?.user?.id === currentUser?.id} isLastActiveCore={managedTarget?.kind === 'core' &&
          (managedTarget?.user?.status ?? 'active') === 'active' &&
          coreMembers.filter((cm) => (cm.status ?? 'active') === 'active').length <= 1} onClose={() => setManagedTarget(null)} onResendInvite={handleResendInvite} onCancelInvite={handleCancelInvite} onUpdateYear={handleUpdateUserYear} onAssignMentor={handleAssignMentorForUser} onResetPassword={handleResetPassword} onPromoteToMentor={handlePromote} onDemoteMentor={handleDemote} onPromoteToCore={handlePromoteToCore} onDemoteCore={handleDemoteCore} onToggleStatus={handleToggleStatus} />
    </div>)}

    {tab === 'mentors-admin' && (<div className="space-y-6">
      <GlimpseCard delayMs={0} className="p-5">
        <form onSubmit={handleAssignMentor}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#1C252E]">
                Assign / Reassign Member to Mentor
              </h2>
              <p className="text-xs text-[#637381]">
                Type to search or use the dropdown to assign any 1st-year mentee or member to any available mentor.
              </p>
            </div>
            <div className="flex items-center gap-1.5 rounded-lg bg-[#F4F6F8] p-1 text-xs">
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
                      ? members.filter(isFirstYearMember)
                      : f.key === 'unassigned'
                        ? members.filter((m) => !m.mentorId)
                        : members;
                    if (nextList.length > 0 && !nextList.some((m) => m.id === assignMemberId)) {
                      setAssignMemberId(nextList[0].id);
                    }
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${memberFilter === f.key
                    ? 'bg-[#1C252E] text-white'
                    : 'text-[#637381] hover:text-[#1C252E]'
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
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!assignMemberId || !assignMentorId}
            className="mt-3 rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50"
          >
            Update Assignment (Preserve History)
          </button>
        </form>
      </GlimpseCard>

      <GlimpseCard delayMs={150} className="p-5">
        <h2 className="mb-1 text-base font-semibold text-[#1C252E]">
          Role Management (Member ↔ Mentor)
        </h2>
        <p className="mb-4 text-xs text-[#637381]">
          Promote any member to Mentor, or demote a Mentor back to Member (assigned mentees will become unassigned).
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#0052CC]">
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
                className="shrink-0 rounded-lg bg-[#006FEE] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50"
              >
                Promote to Mentor
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#B76E00]">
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
                className="shrink-0 rounded-lg border border-[#FFAB00]/40 bg-[#FFAB00]/15 px-3.5 py-2 text-xs font-semibold text-[#B76E00] transition hover:bg-[#FFAB00]/25 disabled:opacity-50"
              >
                Demote to Member
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-4 md:col-span-2">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#0052CC]">
              <Shield className="h-4 w-4" />
              Promote Member / Mentor → ACM Core
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <SearchableSelect
                className="flex-1"
                options={coreCandidateOptions}
                value={rolePromoteCoreUserId}
                onChange={setRolePromoteCoreUserId}
                placeholder="Search member or mentor to grant ACM Core authority..."
              />
              <button
                type="button"
                disabled={!rolePromoteCoreUserId}
                onClick={() => void handlePromoteToCore(rolePromoteCoreUserId)}
                className="shrink-0 rounded-lg bg-[#006FEE] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50"
              >
                Promote to ACM Core
              </button>
            </div>
          </div>
        </div>
      </GlimpseCard>

      {rotation && (<GlimpseCard delayMs={300} className="p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1C252E]">
              Daily Mentor POTD Turn Rotation
            </h2>
            <p className="mt-1 text-xs text-[#637381]">
              Drag cards or use arrows to reorder the rotation sequence. Mentors rotate daily from the anchor date to post one shared POTD.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-[#637381]">
              <span>Anchor Date:</span>
              <input
                type="date"
                value={draftAnchorDate}
                onChange={(e) => setDraftAnchorDate(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-num text-xs text-[#1C252E] focus:border-[#006FEE] focus:outline-none"
              />
            </label>
            {rotationDirty && (
              <button
                type="button"
                onClick={() => {
                  setDraftMentorOrder(rotation.mentorOrder ?? []);
                  setDraftAnchorDate(rotation.anchorDate ?? '');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#637381] hover:bg-[#F4F6F8] hover:text-[#1C252E]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSaveRotation()}
              disabled={!rotationDirty}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#006FEE] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-40"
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
              className={`inline-flex cursor-grab select-none items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition active:cursor-grabbing ${isDropTarget
                ? 'scale-105 border-[#006FEE] bg-[#006FEE]/20 text-[#1C252E] ring-2 ring-[#006FEE]/50'
                : isDragging
                  ? 'border-[#006FEE]/40 bg-[#006FEE]/10 text-[#0052CC] opacity-40'
                  : 'border-[#006FEE]/30 bg-[#006FEE]/10 text-[#0052CC]'
                }`}
            >
              <GripVertical className="h-3.5 w-3.5 shrink-0 text-[#006FEE]" />
              <span className="font-semibold text-[#006FEE]">Day {idx + 1}:</span>
              <span className="font-semibold text-[#1C252E]">{mName}</span>
              <div className="ml-1 inline-flex items-center gap-0.5 border-l border-[#006FEE]/20 pl-1.5">
                <button
                  type="button"
                  title="Move earlier"
                  disabled={idx === 0}
                  onClick={() => moveRotationItem(idx, idx - 1)}
                  className="rounded p-0.5 text-[#0052CC] hover:bg-[#006FEE]/20 disabled:opacity-30"
                >
                  <ArrowLeft className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Move later"
                  disabled={idx === draftMentorOrder.length - 1}
                  onClick={() => moveRotationItem(idx, idx + 1)}
                  className="rounded p-0.5 text-[#0052CC] hover:bg-[#006FEE]/20 disabled:opacity-30"
                >
                  <ArrowRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Remove from rotation"
                  disabled={draftMentorOrder.length <= 1}
                  onClick={() => setDraftMentorOrder((prev) => prev.filter((id) => id !== mId))}
                  className="rounded p-0.5 text-[#637381] hover:bg-[#FF5630]/15 hover:text-[#B71D18] disabled:opacity-30"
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
            }} className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${included
              ? 'border-[#006FEE]/30 bg-[#006FEE]/12 text-[#0052CC]'
              : 'border-slate-200 bg-white text-[#637381] hover:text-[#1C252E]'}`}>
              {included ? `✓ ${mt.name}` : `+ Add ${mt.name}`}
            </button>);
          })}
        </div>

        <div className="mt-5 border-t border-slate-200 pt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#637381]">
            Sequence Change History
          </h3>
          {rotationHistory.length === 0 ? (
            <p className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-3 text-center text-xs text-[#919EAB]">
              No rotation sequence changes recorded yet.
            </p>
          ) : (
            <div className="max-h-52 space-y-2 overflow-y-auto text-xs">
              {rotationHistory.map((rh) => {
                const newOrderNames = (rh.newOrder ?? []).map(
                  (id, i) => `${i + 1}. ${mentors.find((m) => m.id === id)?.name ?? id}`,
                );
                return (
                  <div key={rh.id} className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#1C252E]">
                        Updated by{' '}
                        <span className="font-semibold text-[#0052CC]">
                          {rh.changedByName ?? rh.changedBy}
                        </span>
                        {rh.previousAnchorDate !== rh.newAnchorDate && (
                          <span className="ml-2 text-[#637381]">
                            (Anchor: {rh.previousAnchorDate} → {rh.newAnchorDate})
                          </span>
                        )}
                      </span>
                      <span className="font-num text-[#919EAB]">
                        {(rh.changedAt ?? '').slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[#637381]">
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
        <h2 className="mb-3 text-base font-semibold text-[#1C252E]">
          Assignment History Log
        </h2>
        {history.length === 0 ? (
          <p className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-4 text-center text-xs text-[#919EAB]">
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
                <div key={h.id} className="flex flex-wrap items-center justify-between rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-2 text-[#1C252E]">
                  <span>
                    <span className="font-mono font-semibold text-[#006C9C]">{memberName}</span>{' '}
                    moved from{' '}
                    <span className="text-[#637381]">{prevName}</span>{' '}
                    → <span className="font-semibold text-[#0052CC]">{nextName}</span>{' '}
                    <span className="text-[#637381]">({h.reason})</span>
                  </span>
                  <span className="font-num text-[#919EAB]">
                    {h.changedAt.slice(0, 10)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </GlimpseCard>
    </div>)}

    {isMainAdmin && tab === 'batches' && settings && (<div className="space-y-6">
      <GlimpseCard delayMs={0} className="p-5">
        <form onSubmit={handleCreateBatch}>
          <h2 className="mb-3 text-base font-semibold text-[#1C252E]">
            Start New Academic Semester / Batch
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <input required placeholder="Batch Name (e.g. Spring 2027)" value={batchName} onChange={(e) => setBatchName(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
            <input required placeholder="Academic Year" value={batchYear} onChange={(e) => setBatchYear(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
            <input required placeholder="Semester" value={batchSem} onChange={(e) => setBatchSem(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none" />
          </div>
          <button type="submit" disabled={creatingBatch} className="mt-3 rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50">
            {creatingBatch ? 'Creating...' : 'Create & Activate Batch'}
          </button>
        </form>
      </GlimpseCard>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {settings.batches.map((b, idx) => (<GlimpseCard key={b.id} delayMs={300 + idx * 180} className="p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-[#1C252E]">{b.name}</h3>
            <StatusBadge status={b.active ? 'active' : 'inactive'} />
          </div>
          <p className="font-num mt-1 text-xs text-[#637381]">
            {b.semester} · AY {b.academicYear} · {b.startDate} to{' '}
            {b.endDate}
          </p>
        </GlimpseCard>))}
      </div>
    </div>)}

    {isMainAdmin && tab === 'integrations' && settings && (<GlimpseCard delayMs={0} className="p-6">
      <form onSubmit={handleSaveSettings} className="space-y-6">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-[#006FEE]" />
          <h2 className="text-base font-semibold text-[#1C252E]">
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
            <label className="mb-1 block text-xs font-medium text-[#637381]">
              {label}
            </label>
            <input type="number" step="0.05" min="0" max="1" value={settings.scoringWeights[key]} onChange={(e) => setSettings({
              ...settings,
              scoringWeights: {
                ...settings.scoringWeights,
                [key]: Number(e.target.value),
              },
            })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-num text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none" />
          </div>))}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex items-center gap-2.5 text-sm text-[#1C252E]">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-[#006FEE] accent-[#006FEE]" checked={settings.mentorPermissions.canPublishPotdOnTurn} onChange={(e) => setSettings({
              ...settings,
              mentorPermissions: {
                ...settings.mentorPermissions,
                canPublishPotdOnTurn: e.target.checked,
              },
            })} />
            Allow Mentors to Publish POTD on Their Daily Turn
          </label>
        </div>

        <button type="submit" disabled={savingSettings} className="rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50">
          {savingSettings ? 'Saving...' : 'Save Configuration'}
        </button>
      </form>
    </GlimpseCard>)}

    {isMainAdmin && tab === 'audit-logs' && (<GlimpseCard delayMs={0} className="p-5">
      <h2 className="mb-4 text-base font-semibold text-[#1C252E]">
        Platform Audit Logs
      </h2>
      <div className="space-y-2 text-xs">
        {auditLogs.map((log) => (<div key={log.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-2">
          <div>
            <span className="font-mono font-semibold text-[#0052CC]">{log.action}</span>{' '}
            <span className="text-[#1C252E]">by {log.actorName}</span>{' '}
            <span className="text-[#637381]">
              ({log.actorRole}) → {log.targetType}:{log.targetId}
            </span>
          </div>
          <span className="font-num text-[#919EAB]">{log.timestamp}</span>
        </div>))}
      </div>
    </GlimpseCard>)}
  </div>);
}
