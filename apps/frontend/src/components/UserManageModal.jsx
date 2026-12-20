import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  Mail,
  Shield,
  X,
} from 'lucide-react';
import { StatusBadge } from './StatusBadge';
import { inferStudyYear, STUDY_YEAR_OPTIONS } from '../utils/studyYear';

export function buildUserManageActions({
  target,
  kind,
  isSelf = false,
  isLastActiveCore = false,
  onResendInvite,
  onCancelInvite,
  onResetPassword,
  onPromoteToMentor,
  onDemoteMentor,
  onPromoteToCore,
  onDemoteCore,
  onToggleStatus,
}) {
  if (!target) return [];
  const isMember = kind === 'member';
  const isMentor = kind === 'mentor';
  const status = target.status ?? 'active';
  const hasEmail = Boolean(String(target.email ?? '').trim());
  const actions = [];

  if (status === 'invited') {
    actions.push({
      id: 'resend-invite',
      label: 'Resend Invite',
      confirmText: `Generate a fresh invitation token for ${target.name}?`,
      tone: 'border-[#FFAB00]/35 bg-[#FFAB00]/12 text-[#B76E00] hover:bg-[#FFAB00]/20',
      run: () => onResendInvite(target),
    });
    if (!isSelf && onCancelInvite) {
      actions.push({
        id: 'cancel-invite',
        label: 'Cancel Invite',
        confirmText: `Cancel and remove the pending invitation for ${target.name}? Their invite token will stop working immediately.`,
        tone: 'border-rose-200 bg-[#FF5630]/10 text-[#B71D18] hover:bg-[#FF5630]/20',
        run: () => onCancelInvite(target),
      });
    }
  }
  if (status !== 'invited' || hasEmail) {
    actions.push({
      id: 'reset-password',
      label: 'Reset Password',
      confirmText: `Generate a temporary password for ${target.name}? They will be required to change it on next login.`,
      tone: 'border-[#00B8D9]/35 bg-[#00B8D9]/12 text-[#006C9C] hover:bg-[#00B8D9]/20',
      run: () => onResetPassword(target),
    });
  }

  if (isMember) {
    if (status !== 'invited') {
      actions.push({
        id: 'promote-mentor',
        label: 'Promote to Mentor',
        confirmText: `Promote ${target.name} from Member to Mentor?`,
        tone: 'border-[#8E33FF]/35 bg-[#8E33FF]/12 text-[#5119B7] hover:bg-[#8E33FF]/20',
        run: () => onPromoteToMentor(target.id),
      });
      actions.push({
        id: 'promote-core',
        label: 'Promote to ACM Core',
        confirmText: `Grant ${target.name} full ACM Core administrative authority?`,
        tone: 'border-[#006FEE]/35 bg-[#006FEE]/10 text-[#0052CC] hover:bg-[#006FEE]/20',
        run: () => onPromoteToCore(target.id),
      });
    }
    actions.push({
      id: 'toggle-status',
      label: status === 'active' ? 'Deactivate Member' : 'Activate Member',
      confirmText:
        status === 'active'
          ? `Deactivate ${target.name}'s account? They will no longer be able to log in.`
          : `Reactivate ${target.name}'s account?`,
      tone:
        status === 'active'
          ? 'border-rose-200 bg-[#FF5630]/10 text-[#B71D18] hover:bg-[#FF5630]/20'
          : 'border-emerald-200 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20',
      run: () => onToggleStatus(target),
    });
  } else if (isMentor) {
    if (status !== 'invited') {
      actions.push({
        id: 'promote-core',
        label: 'Promote to ACM Core',
        confirmText: `Grant ${target.name} full ACM Core administrative authority?`,
        tone: 'border-[#006FEE]/35 bg-[#006FEE]/10 text-[#0052CC] hover:bg-[#006FEE]/20',
        run: () => onPromoteToCore(target.id),
      });
      if (onDemoteMentor) {
        actions.push({
          id: 'demote-member',
          label: 'Demote to Member',
          confirmText: `Move ${target.name} from Mentor to Member? Any assigned mentees will become unassigned.`,
          tone: 'border-[#FFAB00]/35 bg-[#FFAB00]/12 text-[#B76E00] hover:bg-[#FFAB00]/20',
          run: () => onDemoteMentor(target.id),
        });
      }
    }
    actions.push({
      id: 'toggle-status',
      label: status === 'active' ? 'Deactivate Mentor' : 'Activate Mentor',
      confirmText:
        status === 'active'
          ? `Deactivate ${target.name}'s mentor account? They will no longer be able to log in.`
          : `Reactivate ${target.name}'s mentor account?`,
      tone:
        status === 'active'
          ? 'border-rose-200 bg-[#FF5630]/10 text-[#B71D18] hover:bg-[#FF5630]/20'
          : 'border-emerald-200 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20',
      run: () => onToggleStatus(target),
    });
  } else if (!isSelf && !isLastActiveCore) {
    actions.push({
      id: 'demote-mentor',
      label: 'Demote to Mentor',
      confirmText: `Remove ACM Core access from ${target.name} and move them to Mentor?`,
      tone: 'border-[#FFAB00]/35 bg-[#FFAB00]/12 text-[#B76E00] hover:bg-[#FFAB00]/20',
      run: () => onDemoteCore(target.id, 'mentor'),
    });
    actions.push({
      id: 'demote-member',
      label: 'Demote to Member',
      confirmText: `Remove ACM Core access from ${target.name} and move them to Member?`,
      tone: 'border-slate-200 bg-white text-[#637381] hover:bg-[#F4F6F8] hover:text-[#1C252E]',
      run: () => onDemoteCore(target.id, 'member'),
    });
    actions.push({
      id: 'toggle-core-status',
      label: status === 'active' ? 'Deactivate Core User' : 'Activate Core User',
      confirmText:
        status === 'active'
          ? `Deactivate ${target.name}'s ACM Core account?`
          : `Reactivate ${target.name}'s ACM Core account?`,
      tone:
        status === 'active'
          ? 'border-rose-200 bg-[#FF5630]/10 text-[#B71D18] hover:bg-[#FF5630]/20'
          : 'border-emerald-200 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20',
      run: () => onToggleStatus(target),
    });
  }

  return actions;
}

export function UserManageModal({
  target,
  kind,
  mentorName,
  mentors = [],
  isSelf = false,
  isLastActiveCore = false,
  onClose,
  onResendInvite,
  onCancelInvite,
  onUpdateYear,
  onAssignMentor,
  onResetPassword,
  onPromoteToMentor,
  onDemoteMentor,
  onPromoteToCore,
  onDemoteCore,
  onToggleStatus,
}) {
  const [pendingAction, setPendingAction] = useState(null);
  const [draftYear, setDraftYear] = useState(() => inferStudyYear(target));
  const [draftMentorId, setDraftMentorId] = useState(() => target?.mentorId ?? '');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    setPendingAction(null);
    setDraftYear(inferStudyYear(target));
    setDraftMentorId(target?.mentorId ?? '');
    setBusy(false);
    setActionError(null);
  }, [target?.id, target?.year, target?.academicYear, target?.mentorId, kind]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [target, busy, onClose]);

  if (!target) return null;

  const isMember = kind === 'member';
  const isMentor = kind === 'mentor';
  const tier =
    target.membershipType ?? (target.mentorId ? 'official' : 'unofficial');
  const status = target.status ?? 'active';

  const actions = buildUserManageActions({
    target,
    kind,
    isSelf,
    isLastActiveCore,
    onResendInvite,
    onCancelInvite,
    onResetPassword,
    onPromoteToMentor,
    onDemoteMentor,
    onPromoteToCore,
    onDemoteCore,
    onToggleStatus,
  });

  const handleConfirm = async () => {
    if (!pendingAction) return;
    setBusy(true);
    setActionError(null);
    try {
      const ok = await pendingAction.run();
      if (ok !== false) {
        onClose();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Manage ${target.name}`}
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 pb-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-base font-bold text-[#1C252E]">
                {target.name}
              </h3>
              <StatusBadge status={status} />
            </div>
            <p className="mt-0.5 text-xs text-[#637381]">
              {isMember ? 'Club Member' : isMentor ? 'Club Mentor' : target.title ?? 'ACM Core Coordinator'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close member window"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg p-1 text-[#919EAB] transition hover:bg-[#F4F6F8] hover:text-[#1C252E] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Details grid */}
        <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-3.5 text-xs">
          <div className="col-span-2">
            <dt className="flex items-center gap-1 text-[11px] font-medium text-[#637381]">
              <Mail className="h-3 w-3" /> Email
            </dt>
            <dd className="mt-0.5 break-all font-medium text-[#1C252E]">
              {target.email?.trim() || 'Pending (added on first login)'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-[#637381]">
              Enrollment ID
            </dt>
            <dd className="mt-0.5 font-mono font-semibold text-[#1C252E]">
              {target.enrollmentId ?? 'Not set'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-[#637381]">
              Branch &amp; Year
            </dt>
            <dd className="mt-0.5 font-medium text-[#1C252E]">
              {target.branch} &middot; {target.year ? `${target.year} Year` : target.academicYear}
            </dd>
          </div>
          {isMember ? (
            <>
              <div>
                <dt className="text-[11px] font-medium text-[#637381]">Tier</dt>
                <dd className="mt-0.5">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      tier === 'official'
                        ? 'bg-[#006FEE]/15 text-[#0052CC]'
                        : 'bg-slate-200/80 text-[#637381]'
                    }`}
                  >
                    {tier === 'official' ? 'Official' : 'Unofficial'}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#637381]">
                  Mentor
                </dt>
                <dd className="mt-0.5 font-medium text-[#006C9C]">
                  {mentorName ?? 'Unassigned'}
                </dd>
              </div>
            </>
          ) : isMentor ? (
            <>
              <div>
                <dt className="text-[11px] font-medium text-[#637381]">
                  Assigned Mentees
                </dt>
                <dd className="mt-0.5 font-num font-semibold text-[#0052CC]">
                  {target.assignedCount ?? 0}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#637381]">
                  Specialization
                </dt>
                <dd className="mt-0.5 font-medium text-[#1C252E]">
                  {Array.isArray(target.specialization) && target.specialization.length > 0
                    ? target.specialization.join(', ')
                    : 'General'}
                </dd>
              </div>
            </>
          ) : (
            <div className="col-span-2">
              <dt className="flex items-center gap-1 text-[11px] font-medium text-[#637381]">
                <Shield className="h-3 w-3" /> Role Authority
              </dt>
              <dd className="mt-0.5 font-medium text-[#0052CC]">
                {isSelf
                  ? 'Your active Core account (self-demotion disabled)'
                  : isLastActiveCore
                    ? 'Last active ACM Core account'
                    : 'Full ACM Core administrative access'}
              </dd>
            </div>
          )}
        </dl>

        {/* Actions or Confirmation Step */}
        {pendingAction ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-[#FFAB00]/10 p-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B76E00]" />
              <div>
                <p className="text-xs font-bold text-[#1C252E]">
                  Confirm {pendingAction.label}
                </p>
                <p className="mt-1 text-xs text-[#637381]">
                  {pendingAction.confirmText}
                </p>
              </div>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPendingAction(null);
                  setActionError(null);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#637381] hover:bg-[#F4F6F8] hover:text-[#1C252E] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirm()}
                className="rounded-lg bg-[#006FEE] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50"
              >
                {busy ? 'Applying...' : 'Confirm'}
              </button>
            </div>
            {actionError && (
              <p className="mt-2 text-xs font-medium text-[#B71D18]">{actionError}</p>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#637381]">
              <KeyRound className="h-3 w-3" /> Actions
            </p>
            {isMember && onAssignMentor && (() => {
              const activeMentors = mentors.filter(
                (mt) => (mt.status ?? 'active') === 'active' && mt.id !== target.id
              );
              const selectedMentor = activeMentors.find((mt) => mt.id === draftMentorId);
              const hasChanged = Boolean(draftMentorId) && draftMentorId !== (target.mentorId ?? '');
              const actionLabel = target.mentorId ? 'Change Mentor' : 'Assign Mentor';
              return (
                <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-2.5">
                  <select
                    aria-label="Assign Mentor"
                    value={draftMentorId}
                    onChange={(e) => setDraftMentorId(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none"
                  >
                    <option value="">Select Mentor</option>
                    {activeMentors.map((mt) => (
                      <option key={mt.id} value={mt.id}>
                        {mt.name}{mt.year ? ` (${mt.year} Year)` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!hasChanged}
                    onClick={() =>
                      setPendingAction({
                        id: 'assign-mentor',
                        label: actionLabel,
                        confirmText: target.mentorId
                          ? `Reassign ${target.name} from ${mentorName ?? 'current mentor'} to ${selectedMentor?.name ?? 'selected mentor'}?`
                          : `Assign ${target.name} to mentor ${selectedMentor?.name ?? 'selected mentor'}? Their tier will become Official.`,
                        run: () => onAssignMentor(target, draftMentorId),
                      })
                    }
                    className="shrink-0 rounded-lg border border-[#006FEE]/35 bg-[#006FEE]/10 px-3 py-1.5 text-xs font-semibold text-[#0052CC] hover:bg-[#006FEE]/20 disabled:opacity-45"
                  >
                    {actionLabel}
                  </button>
                </div>
              );
            })()}
            {onUpdateYear && (
              <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-2.5">
                <select
                  aria-label="Member Year"
                  value={draftYear}
                  onChange={(e) => setDraftYear(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none"
                >
                  <option value="">Select Year (1st–4th)</option>
                  {STUDY_YEAR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!draftYear || draftYear === inferStudyYear(target)}
                  onClick={() =>
                    setPendingAction({
                      id: 'update-year',
                      label: `Set Year to ${draftYear} Year`,
                      confirmText: `Change ${target.name}'s study year to ${draftYear} Year? Leaderboards will update accordingly.`,
                      run: () => onUpdateYear(target, draftYear),
                    })
                  }
                  className="rounded-lg border border-[#006FEE]/35 bg-[#006FEE]/10 px-3 py-1.5 text-xs font-semibold text-[#0052CC] hover:bg-[#006FEE]/20 disabled:opacity-45"
                >
                  Update Year
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {actions.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => setPendingAction(act)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${act.tone}`}
                >
                  {act.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
