import { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, ExternalLink, Flame, MessageSquare, Plus, RefreshCw, Sparkles, XCircle, } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';
import { GlimpseCard } from '../components/GlimpseCard';
import { PotdRevealControls } from '../components/PotdRevealControls';
import { safeHttpUrl } from '../utils/safeUrl';
function todayIstDate() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}
export function PotdPage({ mode = 'member', }) {
    const { user } = useAuth();
    const [today, setToday] = useState(null);
    const [schedule, setSchedule] = useState([]);
    const [history, setHistory] = useState([]);
    const [pendingQueue, setPendingQueue] = useState([]);
    const [editingStatusId, setEditingStatusId] = useState(null);
    const [showManualSubmission, setShowManualSubmission] = useState(false);
    const [lateDetectingId, setLateDetectingId] = useState(null);
    const [lateTargetPotd, setLateTargetPotd] = useState(null);
    const [lateProofUrl, setLateProofUrl] = useState('');
    const [lateNotes, setLateNotes] = useState('');
    const [feedbackTarget, setFeedbackTarget] = useState(null);
    const [feedbackText, setFeedbackText] = useState('');
    const [savingFeedback, setSavingFeedback] = useState(false);
    const [proofUrl, setProofUrl] = useState('');
    const [notes, setNotes] = useState('');
    const [detecting, setDetecting] = useState(false);
    const [message, setMessage] = useState(null);
    const [error, setError] = useState(null);
    // Direct POTD creation state (no question bank)
    const [newDate, setNewDate] = useState(todayIstDate);
    const [newTitle, setNewTitle] = useState('');
    const [newPlatform, setNewPlatform] = useState('LeetCode');
    const [newUrl, setNewUrl] = useState('');
    const [newDifficulty, setNewDifficulty] = useState('Medium');
    const [newTopics, setNewTopics] = useState('Arrays, Dynamic Programming');
    const [newDesc, setNewDesc] = useState('');
    const [newHints, setNewHints] = useState('');
    const loadData = async () => {
        try {
            const [t, h, rot] = await Promise.all([
                apiRequest('/potd/today'),
                apiRequest('/potd/history'),
                apiRequest('/potd/rotation?days=7'),
            ]);
            setToday(t);
            setHistory(h.potds);
            setSchedule(rot.schedule);
            if (t.mySubmission) {
                setProofUrl(t.mySubmission.proofUrl ?? '');
                setNotes(t.mySubmission.notes ?? '');
            }
            else {
                setProofUrl('');
                setNotes('');
            }
            if (user?.role === 'core' || user?.role === 'mentor') {
                const pRes = await apiRequest('/potd/pending');
                setPendingQueue(pRes.submissions);
            }
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load POTD data');
        }
    };
    useEffect(() => {
        void loadData();
    }, [user?.role, mode]);
    const handleAutoDetect = async (silent = false) => {
        if (!today?.potd)
            return;
        setDetecting(true);
        if (!silent) {
            setError(null);
            setMessage(null);
        }
        try {
            const res = await apiRequest('/potd/auto-detect', {
                method: 'POST',
                body: JSON.stringify({ date: today.potd.date }),
            });
            setEditingStatusId(null);
            await loadData();
            const detected = res.detected ?? [];
            const alreadyVerified = res.alreadyVerified ?? [];
            const alreadyPending = res.alreadyPending ?? [];
            const syncWarnings = res.syncWarnings ?? [];
            if (detected.length > 0) {
                setMessage(`Auto-detected your accepted ${detected[0].detectedPlatform ?? 'platform'} submission for ${today.potd.date} (Status: ${detected[0].status ?? 'Verified'}).`);
            }
            else if (alreadyVerified.length > 0) {
                if (!silent) {
                    setMessage(`Already verified! Accepted submission detected on ${alreadyVerified[0].detectedPlatform ?? 'your connected platform'} for ${today.potd.date}.`);
                }
            }
            else if (alreadyPending.length > 0) {
                if (!silent) {
                    const p = alreadyPending[0];
                    setMessage(`Already submitted via auto-detect on ${p.detectedPlatform ?? 'your connected platform'}${p.submissionId ? ` (#${p.submissionId})` : ''}.`);
                }
            }
            else if (!silent) {
                setMessage(syncWarnings.length > 0
                    ? `Checked platforms (warnings: ${syncWarnings.join('; ')}). No matching submission found yet for ${today.potd.date}.`
                    : `Checked your connected platforms — no accepted submission found yet for "${today.potd.title}" on ${today.potd.date}.`);
            }
        }
        catch (err) {
            if (!silent) {
                setError(err instanceof Error ? err.message : 'Auto-detection failed');
            }
        }
        finally {
            setDetecting(false);
        }
    };
    const handleSubmitPotd = async (e) => {
        e.preventDefault();
        if (!today?.potd)
            return;
        setError(null);
        setMessage(null);
        try {
            await apiRequest('/potd/submit', {
                method: 'POST',
                body: JSON.stringify({
                    potdId: today.potd.id,
                    date: today.potd.date,
                    proofUrl,
                    notes,
                }),
            });
            setMessage('Completion recorded! Status is awaiting mentor/Core verification.');
            setEditingStatusId(null);
            setShowManualSubmission(false);
            await loadData();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Submission failed');
        }
    };
    const handleLateAutoDetect = async (potdRow) => {
        setLateDetectingId(potdRow.id);
        setError(null);
        setMessage(null);
        try {
            const res = await apiRequest('/potd/auto-detect', {
                method: 'POST',
                body: JSON.stringify({ date: potdRow.date }),
            });
            await loadData();
            const detected = res.detected ?? [];
            const alreadyVerified = res.alreadyVerified ?? [];
            const alreadyPending = res.alreadyPending ?? [];
            if (detected.length > 0) {
                setMessage(`Late submission auto-detected on ${detected[0].detectedPlatform ?? 'platform'} for ${potdRow.title} (${potdRow.date})!`);
            }
            else if (alreadyVerified.length > 0) {
                setMessage(`Already verified for ${potdRow.title} (${potdRow.date}).`);
            }
            else if (alreadyPending.length > 0) {
                setMessage(`Late submission already recorded for ${potdRow.title} (${potdRow.date}).`);
            }
            else {
                setMessage(`No accepted submission found on your connected platforms for "${potdRow.title}" (${potdRow.date}). You can use Manual Late Submit instead.`);
            }
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Late auto-detection failed');
        }
        finally {
            setLateDetectingId(null);
        }
    };
    const handleLateManualSubmit = async (e) => {
        e.preventDefault();
        if (!lateTargetPotd) return;
        setError(null);
        setMessage(null);
        try {
            await apiRequest('/potd/submit', {
                method: 'POST',
                body: JSON.stringify({
                    potdId: lateTargetPotd.id,
                    date: lateTargetPotd.date,
                    proofUrl: lateProofUrl,
                    notes: lateNotes,
                }),
            });
            setMessage(`Late submission recorded for ${lateTargetPotd.title} (${lateTargetPotd.date}) and sent for mentor verification.`);
            setLateTargetPotd(null);
            setLateProofUrl('');
            setLateNotes('');
            await loadData();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Late submission failed');
        }
    };
    const handleSaveFeedback = async (e) => {
        e.preventDefault();
        if (!feedbackTarget || !feedbackText.trim()) return;
        setSavingFeedback(true);
        setError(null);
        setMessage(null);
        try {
            await apiRequest('/potd/feedback', {
                method: 'POST',
                body: JSON.stringify({
                    memberId: feedbackTarget.memberId,
                    submissionId: feedbackTarget.id,
                    feedback: feedbackText.trim(),
                }),
            });
            setMessage(`Feedback saved for ${feedbackTarget.memberName} (${feedbackTarget.potdTitle}).`);
            setFeedbackTarget(null);
            setFeedbackText('');
            await loadData();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to save feedback');
        }
        finally {
            setSavingFeedback(false);
        }
    };
    const handleCreatePotd = async (e) => {
        e.preventDefault();
        setError(null);
        setMessage(null);
        try {
            await apiRequest('/potd', {
                method: 'POST',
                body: JSON.stringify({
                    date: newDate,
                    title: newTitle,
                    platform: newPlatform,
                    url: newUrl,
                    difficulty: newDifficulty,
                    topics: newTopics
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    description: newDesc || undefined,
                    hints: newHints
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    status: 'published',
                }),
            });
            setMessage(`POTD published for all members on ${newDate}!`);
            setNewTitle('');
            setNewUrl('');
            setNewDesc('');
            setNewHints('');
            setEditingStatusId(null);
            await loadData();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to publish POTD');
        }
    };
    const handleVerify = async (row, decision) => {
        setError(null);
        try {
            await apiRequest('/potd/verify', {
                method: 'POST',
                body: JSON.stringify({
                    memberId: row.memberId,
                    submissionId: row.id,
                    decision,
                    comment: decision === 'Verified'
                        ? 'Verified by mentor/Core'
                        : 'Please attach valid accepted submission proof',
                }),
            });
            setEditingStatusId(null);
            await loadData();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Verification failed');
        }
    };
    const handleCancelPotd = async (potdId) => {
        setError(null);
        setMessage(null);
        try {
            await apiRequest(`/potd/${potdId}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: 'cancelled' }),
            });
            setMessage('POTD cancelled.');
            await loadData();
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to cancel POTD');
        }
    };
    const selectedDateTurn = schedule.find((s) => s.date === newDate);
    const isMyTurnOnSelectedDate = user?.role === 'core' ||
        !selectedDateTurn ||
        selectedDateTurn.mentorId === user?.id;
    return (<div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C252E]">
            {mode === 'verify'
            ? 'POTD Submission Verification'
            : mode === 'manage'
                ? 'POTD Management & Mentor Rotation'
                : 'Daily Problem of the Day'}
          </h1>
          <p className="text-sm text-[#637381]">
            Daily mentor rotation posts a shared POTD for all ACM members.
          </p>
        </div>

        {today?.todayTurn?.mentorName && (<div className="inline-flex items-center gap-2 rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/10 px-3.5 py-2 text-xs">
            <CalendarClock className="h-4 w-4 text-[#006FEE]"/>
            <span className="text-[#637381]">
              Today&apos;s POTD Turn:{' '}
              <strong className="text-[#0052CC]">
                {today.todayTurn.mentorName}
                {today.todayTurn.mentorId === user?.id ? ' (You)' : ''}
              </strong>
            </span>
          </div>)}
      </div>

      {message && (<div className="rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/10 px-4 py-2.5 text-sm font-medium text-[#0052CC]">
          {message}
        </div>)}
      {error && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
          {error}
        </div>)}

      {/* 7-Day Mentor Turn Schedule */}
      {(mode === 'manage' || user?.role !== 'member') && schedule.length > 0 && (<GlimpseCard delayMs={0} className="p-5">
          <h2 className="mb-3 text-base font-semibold text-[#1C252E]">
            7-Day Mentor POTD Turn Schedule
          </h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-7">
            {schedule.map((day, idx) => {
                const isMine = day.mentorId === user?.id;
                return (<div key={day.date} className={`rounded-xl border p-3 text-xs ${idx === 0
                        ? 'border-[#006FEE]/40 bg-[#006FEE]/[0.08]'
                        : 'border-slate-200/80 bg-[#F9FAFB]'}`}>
                  <p className="font-num text-[11px] text-[#637381]">
                    {day.date} {idx === 0 ? '· Today' : ''}
                  </p>
                  <p className="mt-1 font-semibold text-[#1C252E]">
                    {day.mentorName}
                  </p>
                  {isMine && (<span className="mt-1 inline-block rounded-full bg-[#FFAB00]/15 px-2 py-0.5 text-[10px] font-semibold text-[#B76E00]">
                      Your Turn
                    </span>)}
                  <p className="mt-2 truncate text-[11px] text-[#637381]">
                    {day.potd ? `Posted: ${day.potd.title}` : day.holiday ? 'No POTD' : 'Not posted yet'}
                  </p>
                </div>);
            })}
          </div>
        </GlimpseCard>)}

      {/* Verification Queue for Mentors/Core */}
      {(mode === 'verify' || (user?.role === 'mentor' && mode === 'manage')) && (<GlimpseCard delayMs={300} className="p-5">
          <h2 className="mb-4 text-base font-semibold text-[#1C252E]">
            Submission Verification Queue
          </h2>
          {pendingQueue.length === 0 ? (
            <p className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3 py-4 text-center text-xs text-[#919EAB]">
              No submissions in the verification queue yet.
            </p>
          ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-[#637381]">
                <tr>
                  <th className="pb-2.5 pr-4">Member</th>
                  <th className="pb-2.5 pr-4">Problem</th>
                  <th className="pb-2.5 pr-4">Date</th>
                  <th className="pb-2.5 pr-4">Submission ID</th>
                  <th className="pb-2.5 pr-4">Proof</th>
                  <th className="pb-2.5 pr-4">Status</th>
                  <th className="pb-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {pendingQueue.map((row) => {
                  const derivedSubId = row.submissionId ||
                    row.proofUrl?.match(/(?:submissions\/detail|submission|viewsolution)\/(\d+)/i)?.[1];
                  return (<tr key={row.id} className="hover:bg-[#F9FAFB]">
                    <td className="py-3 pr-4 font-medium text-[#1C252E]">
                      {row.memberName}
                    </td>
                    <td className="py-3 pr-4 text-[#637381]">
                      <div className="font-medium text-[#1C252E]">{row.potdTitle}</div>
                      {row.mentorFeedback && (
                        <div className="mt-1 text-[11px] text-[#006C9C]">
                          Feedback: {row.mentorFeedback}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-4 font-num text-xs text-[#637381]">
                      {row.date}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs font-semibold text-[#0052CC]">
                      {derivedSubId ? `#${derivedSubId}` : <span className="font-normal text-[#919EAB]">—</span>}
                      {row.detectedPlatform && (
                        <span className="ml-1.5 font-sans text-[10px] font-normal text-[#637381]">({row.detectedPlatform})</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      {safeHttpUrl(row.proofUrl) ? (<a href={safeHttpUrl(row.proofUrl)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-[#0052CC] hover:underline">
                          Submission
                          <ExternalLink className="h-3 w-3"/>
                        </a>) : (<span className="text-[#919EAB]">No link</span>)}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={row.status}/>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {row.memberId === user?.id ? (
                          <span className="text-xs text-[#919EAB]">Your submission</span>
                        ) : row.autoDetected ? (
                          <span className="text-xs font-medium text-[#0052CC]">
                            Auto-detected (No verification needed)
                          </span>
                        ) : row.status === 'Verified' ? (
                          <span className="text-xs font-medium text-[#0052CC]">
                            Verified
                          </span>
                        ) : row.status === 'Rejected' ? (
                          <button type="button" onClick={() => void handleVerify(row, 'Verified')} className="inline-flex items-center gap-1 rounded-lg bg-[#006FEE]/15 px-2.5 py-1 text-xs font-semibold text-[#0052CC] hover:bg-[#006FEE]/25">
                            <CheckCircle2 className="h-3.5 w-3.5"/>
                            Verify
                          </button>
                        ) : (
                          <>
                            <button type="button" onClick={() => void handleVerify(row, 'Verified')} className="inline-flex items-center gap-1 rounded-lg bg-[#006FEE]/15 px-2.5 py-1 text-xs font-semibold text-[#0052CC] hover:bg-[#006FEE]/25">
                              <CheckCircle2 className="h-3.5 w-3.5"/>
                              Verify
                            </button>
                            <button type="button" onClick={() => void handleVerify(row, 'Rejected')} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-[#FF5630]/10 px-2.5 py-1 text-xs font-semibold text-[#B71D18] hover:bg-[#FF5630]/20">
                              <XCircle className="h-3.5 w-3.5"/>
                              Reject
                            </button>
                          </>
                        )}
                        {row.memberId !== user?.id && (<button
                          type="button"
                          onClick={() => {
                            setFeedbackTarget(row);
                            setFeedbackText(row.mentorFeedback ?? '');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#006C9C] hover:bg-[#F4F6F8]"
                        >
                          <MessageSquare className="h-3.5 w-3.5"/>
                          {row.mentorFeedback ? 'Edit Feedback' : 'Feedback'}
                        </button>)}
                      </div>
                    </td>
                  </tr>);
                })}
              </tbody>
            </table>
          </div>
          )}
          {feedbackTarget && (
            <form onSubmit={handleSaveFeedback} className="mt-4 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0052CC]">
                  Feedback for {feedbackTarget.memberName} — {feedbackTarget.potdTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setFeedbackTarget(null);
                    setFeedbackText('');
                  }}
                  className="text-xs font-medium text-[#637381] hover:text-[#1C252E]"
                >
                  Cancel
                </button>
              </div>
              <textarea
                rows={2}
                required
                value={feedbackText}
                onChange={(e) => setFeedbackText(e.target.value)}
                placeholder="Write feedback or hints for this problem..."
                className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingFeedback}
                className="mt-2 rounded-lg bg-[#006FEE] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50"
              >
                {savingFeedback ? 'Saving...' : 'Save Feedback'}
              </button>
            </form>
          )}
        </GlimpseCard>)}

      {/* Direct POTD Publishing Form for Assigned Turn Mentor / Core */}
      {mode === 'manage' && user?.role !== 'member' && (<GlimpseCard delayMs={600} className="p-5">
          <form onSubmit={handleCreatePotd}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-[#006FEE]"/>
              <h2 className="text-base font-semibold text-[#1C252E]">
                Post Daily POTD for All Members
              </h2>
            </div>
            {selectedDateTurn && (<span className="text-xs text-[#637381]">
                Turn for {newDate}:{' '}
                <strong className="text-[#0052CC]">
                  {selectedDateTurn.mentorName}
                </strong>
              </span>)}
          </div>

          {!isMyTurnOnSelectedDate && (<div className="mb-4 rounded-xl border border-[#FFAB00]/30 bg-[#FFAB00]/10 px-3.5 py-2 text-xs font-medium text-[#B76E00]">
              {selectedDateTurn?.holiday ? `${newDate} is a POTD holiday.` : `It is ${selectedDateTurn?.mentorName}'s turn for ${newDate}.`} Select one of your turn dates in the schedule above to post.
            </div>)}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Publication Date
              </label>
              <input type="date" required value={newDate} onChange={(e) => setNewDate(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none"/>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Problem Title
              </label>
              <input required placeholder="e.g. Subarray Sum Equals K" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Problem URL
              </label>
              <input required type="url" placeholder="https://leetcode.com/problems/..." value={newUrl} onChange={(e) => setNewUrl(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Platform
              </label>
              <select
                value={newPlatform}
                onChange={(e) => {
                  const next = e.target.value;
                  const usesRating = next === 'Codeforces' || next === 'CodeChef';
                  setNewPlatform(next);
                  if (usesRating) {
                    if (['Easy', 'Medium', 'Hard'].includes(newDifficulty)) {
                      setNewDifficulty('');
                    }
                  } else if (!['Easy', 'Medium', 'Hard'].includes(newDifficulty)) {
                    setNewDifficulty('Medium');
                  }
                }}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none"
              >
                <option value="LeetCode">LeetCode</option>
                <option value="Codeforces">Codeforces</option>
                <option value="CodeChef">CodeChef</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                {newPlatform === 'Codeforces' || newPlatform === 'CodeChef' ? 'Rating' : 'Difficulty'}
              </label>
              {newPlatform === 'Codeforces' || newPlatform === 'CodeChef' ? (
                <input
                  required
                  type="number"
                  min={100}
                  max={4000}
                  placeholder="Enter rating (e.g. 1200)"
                  value={newDifficulty}
                  onChange={(e) => setNewDifficulty(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"
                />
              ) : (
                <select value={newDifficulty} onChange={(e) => setNewDifficulty(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Topics (comma separated)
              </label>
              <input required value={newTopics} onChange={(e) => setNewTopics(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none"/>
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Description / Instructions
              </label>
              <textarea rows={2} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Optional guidance for members..." className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Hints (one per line)
              </label>
              <textarea rows={2} value={newHints} onChange={(e) => setNewHints(e.target.value)} placeholder="Hint 1&#10;Hint 2" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
            </div>
          </div>
          <button type="submit" disabled={!isMyTurnOnSelectedDate} className="mt-4 rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:cursor-not-allowed disabled:opacity-40">
            Publish POTD to All Members
          </button>
          </form>
        </GlimpseCard>)}

      {/* Active Daily POTD Card */}
      {mode === 'member' && user?.role !== 'mentor' && !today?.potd && (
        <GlimpseCard delayMs={0} className="p-5">
          <div className="flex items-center justify-between">
            <span className="font-num inline-flex items-center gap-1.5 text-xs font-medium text-[#B76E00]">
              <Flame className="h-4 w-4 text-[#FFAB00]"/>
              {today?.todayTurn?.date ?? 'Today'}
            </span>
            <StatusBadge status="Not Started"/>
          </div>
          <h2 className="mt-2 text-lg font-semibold text-[#1C252E]">
            {today?.todayTurn?.holiday ? 'POTD Holiday Today' : 'No POTD Posted for Today Yet'}
          </h2>
          <p className="mt-1 text-sm text-[#637381]">
            {today?.todayTurn?.holiday ? 'No problem today. The mentor rotation resumes after the holiday.' : (<>
            Previous POTDs expire after their 24-hour window. Today&apos;s turn belongs to{' '}
            <span className="font-semibold text-[#0052CC]">
              {today?.todayTurn?.mentorName ?? 'the assigned mentor'}
            </span>
            .
            </>)}
          </p>
        </GlimpseCard>
      )}
      {mode === 'member' && user?.role !== 'mentor' && today?.potd && (
          <GlimpseCard delayMs={0} className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-num inline-flex items-center gap-1.5 text-xs font-medium text-[#B76E00]">
                <Flame className="h-4 w-4 text-[#FFAB00]"/>
                {today.potd.date}
              </span>
              <div className="flex items-center gap-2">
                <StatusBadge status={today.potd.difficulty}/>
                <StatusBadge status={today.mySubmission?.status ?? 'Not Started'}/>
              </div>
            </div>
            <h2 className="mt-2 text-xl font-bold text-[#1C252E]">
              {today.potd.title}
            </h2>
            {today.potd.createdByName && (<p className="mt-0.5 text-xs font-medium text-[#0052CC]">
                Posted by {today.potd.createdByName}
              </p>)}
            <p className="mt-2 text-sm text-[#637381]">
              {today.potd.description}
            </p>
            <div className="mt-4 flex items-center gap-2 text-xs text-[#637381]">
              <Clock className="h-3.5 w-3.5 text-[#006FEE]"/>
              <span>Deadline: {today.potd.deadline.replace('T', ' ')}</span>
            </div>

            <PotdRevealControls className="mt-4" hints={today.potd.hints} topics={today.potd.topics}/>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              {safeHttpUrl(today.potd.url) && (<a href={safeHttpUrl(today.potd.url)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#1C252E] transition hover:bg-[#F4F6F8]">
                  Solve on {today.potd.platform}
                  <ExternalLink className="h-3.5 w-3.5"/>
                </a>)}
              {today.mySubmission?.status !== 'Verified' && (<>
                <button type="button" disabled={detecting} onClick={() => void handleAutoDetect(false)} className="inline-flex items-center gap-2 rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50">
                  <RefreshCw className={`h-3.5 w-3.5 ${detecting ? 'animate-spin' : ''}`}/>
                  {detecting ? 'Submitting...' : 'Submit'}
                </button>
                <button type="button" onClick={() => setShowManualSubmission((prev) => !prev)} className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold transition ${
                  showManualSubmission
                    ? 'border-[#1C252E] bg-[#1C252E] text-white'
                    : 'border-slate-200 bg-white text-[#637381] hover:border-slate-300 hover:text-[#1C252E]'
                }`}>
                  Manual Submission
                </button>
              </>)}
            </div>
            {today.mySubmission?.autoDetected && (<p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#0052CC]">
                <Sparkles className="h-3.5 w-3.5"/>
                Auto-detected from {today.mySubmission.detectedPlatform}
                {today.mySubmission.submissionId ? ` (Submission ID: #${today.mySubmission.submissionId})` : ''}
              </p>)}
            {today.mySubmission?.mentorFeedback && (
              <div className="mt-4 rounded-xl border border-[#00B8D9]/25 bg-[#00B8D9]/10 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#006C9C]">
                  <MessageSquare className="h-3.5 w-3.5"/>
                  Mentor Feedback{today.mySubmission.feedbackByName ? ` (${today.mySubmission.feedbackByName})` : ''}
                </div>
                <p className="mt-1 text-[#1C252E]">{today.mySubmission.mentorFeedback}</p>
              </div>
            )}

            {showManualSubmission && today.mySubmission?.status !== 'Verified' && (
              <form onSubmit={handleSubmitPotd} className="mt-5 border-t border-slate-200 pt-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#1C252E]">
                    Record Completion &amp; Proof
                  </h3>
                </div>
                <div className="mt-4 space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#637381]">
                      Submission Proof URL (LeetCode/Codeforces link)
                    </label>
                    <input type="url" value={proofUrl} onChange={(e) => setProofUrl(e.target.value)} placeholder="https://leetcode.com/submissions/detail/..." className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#637381]">
                      Approach Notes / Complexity
                    </label>
                    <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Briefly summarize your approach and time/space complexity..." className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  </div>
                  <button type="submit" className="w-full rounded-lg bg-[#006FEE] py-2.5 text-sm font-semibold text-white transition hover:bg-[#0052CC]">
                    Mark Completed &amp; Submit for Verification
                  </button>
                </div>
              </form>
            )}
          </GlimpseCard>)}

      {/* Historical POTDs */}
      {!(user?.role === 'mentor' && mode === 'member') && (<GlimpseCard delayMs={400} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-[#1C252E]">
          POTD History
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-[#637381]">
              <tr>
                <th className="pb-2.5 pr-4">Date</th>
                <th className="pb-2.5 pr-4">Title</th>
                <th className="pb-2.5 pr-4">Platform</th>
                <th className="pb-2.5 pr-4">Difficulty</th>
                <th className="pb-2.5 pr-4">Status</th>
                <th className="pb-2.5 text-right">
                  {mode === 'manage' ? 'Manage' : 'My Status'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {history.map((p) => (<tr key={p.id} className="hover:bg-[#F9FAFB]">
                  <td className="py-3 pr-4 font-num text-xs text-[#637381]">
                    {p.date}
                  </td>
                  <td className="py-3 pr-4 font-medium text-[#1C252E]">
                    {safeHttpUrl(p.url) ? (<a href={safeHttpUrl(p.url)} target="_blank" rel="noreferrer" className="hover:text-[#0052CC]">
                        {p.title}
                      </a>) : p.title}
                    {p.mySubmission?.mentorFeedback && (
                      <div className="mt-1 text-[11px] font-normal text-[#006C9C]">
                        Mentor Feedback{p.mySubmission.feedbackByName ? ` (${p.mySubmission.feedbackByName})` : ''}: {p.mySubmission.mentorFeedback}
                      </div>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-[#637381]">{p.platform}</td>
                  <td className="py-3 pr-4">
                    <StatusBadge status={p.difficulty}/>
                  </td>
                  <td className="py-3 pr-4">
                    <StatusBadge status={p.status === 'published' && p.id !== today?.potd?.id && p.date < (today?.todayTurn?.date ?? new Date().toISOString().slice(0, 10)) ? 'expired' : p.status}/>
                  </td>
                  <td className="py-3 text-right">
                    {mode === 'manage' && p.status !== 'cancelled' && (user?.role === 'core' || p.createdBy === user?.id) ? (<button onClick={() => void handleCancelPotd(p.id)} className="text-xs font-medium text-[#B71D18] hover:underline">
                        Cancel
                      </button>) : (
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <StatusBadge status={p.mySubmission?.status ?? 'Not Started'}/>
                          {mode === 'member' &&
                            user?.role !== 'mentor' &&
                            p.status !== 'scheduled' &&
                            p.status !== 'cancelled' &&
                            p.id !== today?.potd?.id &&
                            (!p.mySubmission || p.mySubmission.status === 'Not Started' || p.mySubmission.status === 'Rejected') && (
                              <>
                                <button
                                  type="button"
                                  disabled={lateDetectingId === p.id}
                                  onClick={() => void handleLateAutoDetect(p)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#FFAB00]/30 bg-[#FFAB00]/12 px-2 py-1 text-xs font-semibold text-[#B76E00] hover:bg-[#FFAB00]/20 disabled:opacity-50"
                                >
                                  <RefreshCw className={`h-3 w-3 ${lateDetectingId === p.id ? 'animate-spin' : ''}`}/>
                                  {lateDetectingId === p.id ? 'Checking...' : 'Late Submit'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLateTargetPotd(p);
                                    setLateProofUrl('');
                                    setLateNotes('');
                                  }}
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-[#637381] hover:border-slate-300 hover:text-[#1C252E]"
                                >
                                  Manual
                                </button>
                              </>
                            )}
                        </div>
                      )}
                  </td>
                </tr>))}
            </tbody>
          </table>
        </div>
        {lateTargetPotd && (
          <form onSubmit={handleLateManualSubmit} className="mt-5 border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#B76E00]">
                Manual Late Submission: {lateTargetPotd.title} ({lateTargetPotd.date})
              </h3>
              <button
                type="button"
                onClick={() => setLateTargetPotd(null)}
                className="text-xs font-medium text-[#637381] hover:text-[#1C252E]"
              >
                Cancel
              </button>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#637381]">
                  Submission Proof URL
                </label>
                <input
                  type="url"
                  required
                  value={lateProofUrl}
                  onChange={(e) => setLateProofUrl(e.target.value)}
                  placeholder="https://leetcode.com/submissions/detail/..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#637381]">
                  Approach Notes / Complexity
                </label>
                <input
                  type="text"
                  value={lateNotes}
                  onChange={(e) => setLateNotes(e.target.value)}
                  placeholder="Briefly summarize your approach..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              className="mt-3 rounded-lg bg-[#FFAB00] px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-[#e69a00]"
            >
              Submit Late Proof for Verification
            </button>
          </form>
        )}
      </GlimpseCard>)}
    </div>);
}
