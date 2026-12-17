import { useState } from 'react';
import { CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import { apiRequest } from '../services/api';
import { GlimpseCard } from './GlimpseCard';
import { StatusBadge } from './StatusBadge';
const PLATFORM_FIELDS = [
    { key: 'leetcode', label: 'LC' },
    { key: 'codeforces', label: 'CF' },
    { key: 'codechef', label: 'CC' },
];
function ChangedHandlesSummary({ current, requested, }) {
    const diffs = PLATFORM_FIELDS.filter(({ key }) => (current[key] ?? '') !== (requested[key] ?? ''));
    if (diffs.length === 0) {
        return <span className="text-xs text-[#919EAB]">No handle changes</span>;
    }
    return (<div className="flex flex-wrap gap-2">
      {diffs.map(({ key, label }) => (<span key={key} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-[#1C252E]">
          <span className="font-sans font-semibold text-[#006C9C]">{label}:</span>
          <span className="text-[#919EAB]">{current[key] || 'none'}</span>
          <span className="text-[#919EAB]">→</span>
          <span className="font-semibold text-[#0052CC]">{requested[key] || 'cleared'}</span>
        </span>))}
    </div>);
}
/** Approval queue card used by Mentors (for members) and ACM Core (for mentors). */
export function ProfileChangeRequestsPanel({ requests, title, subtitle, delayMs = 0, onReviewed, onError, }) {
    const [busyId, setBusyId] = useState(null);
    if (requests.length === 0)
        return null;
    const handleReview = async (reqItem, decision) => {
        setBusyId(reqItem.id);
        try {
            await apiRequest(`/profiles/change-requests/${reqItem.id}/review`, {
                method: 'POST',
                body: JSON.stringify({
                    decision,
                    comment: decision === 'approved'
                        ? 'Approved profile handle change'
                        : 'Profile handle change rejected',
                }),
            });
            await onReviewed(decision === 'approved'
                ? `Approved profile change for ${reqItem.userName} and synced stats.`
                : `Rejected profile change request from ${reqItem.userName}.`);
        }
        catch (err) {
            onError?.(err instanceof Error ? err.message : 'Failed to review request');
        }
        finally {
            setBusyId(null);
        }
    };
    return (<GlimpseCard delayMs={delayMs} className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#FFAB00]"/>
          <div>
            <h2 className="text-base font-bold text-[#1C252E]">{title}</h2>
            {subtitle && (<p className="text-xs text-[#637381]">{subtitle}</p>)}
          </div>
        </div>
        <span className="font-num rounded-full border border-amber-200 bg-[#FFAB00]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#B76E00]">
          {requests.length} pending
        </span>
      </div>

      <div className="space-y-3">
        {requests.map((r) => {
            const isBusy = busyId === r.id;
            return (<div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-3.5">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#1C252E]">
                    {r.userName}
                  </span>
                  <StatusBadge status={r.userRole}/>
                  <span className="font-num text-[11px] text-[#919EAB]">
                    {r.requestedAt.slice(0, 10)}
                  </span>
                </div>
                <ChangedHandlesSummary current={r.currentPlatforms} requested={r.requestedPlatforms}/>
                {r.reason && (<p className="text-xs text-[#637381]">Reason: {r.reason}</p>)}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button type="button" disabled={isBusy} onClick={() => void handleReview(r, 'approved')} className="inline-flex items-center gap-1 rounded-lg bg-[#006FEE] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50">
                  <CheckCircle2 className="h-3.5 w-3.5"/>
                  Approve
                </button>
                <button type="button" disabled={isBusy} onClick={() => void handleReview(r, 'rejected')} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-[#FF5630]/12 px-3 py-1.5 text-xs font-semibold text-[#B71D18] transition hover:bg-[#FF5630]/20 disabled:opacity-50">
                  <XCircle className="h-3.5 w-3.5"/>
                  Reject
                </button>
              </div>
            </div>);
        })}
      </div>
    </GlimpseCard>);
}
