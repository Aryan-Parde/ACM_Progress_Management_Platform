import { useEffect, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Lightbulb,
  Plus,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  DifficultyLevel,
  PlatformName,
  PotdRecord,
  PotdRotationDay,
  PotdSubmission,
} from '@acm-codehub/shared';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/StatusBadge';

interface PendingSubmissionRow extends PotdSubmission {
  memberName: string;
  potdTitle: string;
}

export function PotdPage({
  mode = 'member',
}: {
  mode?: 'member' | 'manage' | 'verify';
}) {
  const { user } = useAuth();
  const [today, setToday] = useState<{
    potd: PotdRecord | null;
    mySubmission: PotdSubmission | null;
    todayTurn: { date: string; mentorId: string | null; mentorName: string | null };
  } | null>(null);
  const [schedule, setSchedule] = useState<PotdRotationDay[]>([]);
  const [history, setHistory] = useState<
    Array<PotdRecord & { mySubmission: PotdSubmission | null }>
  >([]);
  const [pendingQueue, setPendingQueue] = useState<PendingSubmissionRow[]>([]);
  const [proofUrl, setProofUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [showHints, setShowHints] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [autoCheckedOnce, setAutoCheckedOnce] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Direct POTD creation state (no question bank)
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newTitle, setNewTitle] = useState('');
  const [newPlatform, setNewPlatform] = useState<PlatformName>('LeetCode');
  const [newUrl, setNewUrl] = useState('');
  const [newDifficulty, setNewDifficulty] = useState<DifficultyLevel>('Medium');
  const [newTopics, setNewTopics] = useState('Arrays, Dynamic Programming');
  const [newDesc, setNewDesc] = useState('');
  const [newHints, setNewHints] = useState('');

  const loadData = async () => {
    try {
      const [t, h, rot] = await Promise.all([
        apiRequest<{
          potd: PotdRecord | null;
          mySubmission: PotdSubmission | null;
          todayTurn: {
            date: string;
            mentorId: string | null;
            mentorName: string | null;
          };
        }>('/potd/today'),
        apiRequest<{
          potds: Array<PotdRecord & { mySubmission: PotdSubmission | null }>;
        }>('/potd/history'),
        apiRequest<{ schedule: PotdRotationDay[] }>('/potd/rotation?days=7'),
      ]);
      setToday(t);
      setHistory(h.potds);
      setSchedule(rot.schedule);
      if (t.mySubmission) {
        setProofUrl(t.mySubmission.proofUrl ?? '');
        setNotes(t.mySubmission.notes ?? '');
      }

      if (user?.role === 'core' || user?.role === 'mentor') {
        const pRes = await apiRequest<{ submissions: PendingSubmissionRow[] }>(
          '/potd/pending'
        );
        setPendingQueue(pRes.submissions);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load POTD data');
    }
  };

  useEffect(() => {
    void loadData();
  }, [user?.role, mode]);

  const handleAutoDetect = async (silent = false) => {
    if (!today?.potd) return;
    setDetecting(true);
    if (!silent) {
      setError(null);
      setMessage(null);
    }
    try {
      const res = await apiRequest<{
        detected: PotdSubmission[];
        alreadyVerified?: PotdSubmission[];
        checkedPotds: number;
        syncWarnings: string[];
      }>('/potd/auto-detect', {
        method: 'POST',
        body: JSON.stringify({ date: today.potd.date }),
      });

      await loadData();

      if (res.detected.length > 0) {
        setMessage(
          `Auto-detected your accepted ${res.detected[0].detectedPlatform ?? 'platform'} submission for ${today.potd.date}!`
        );
      } else if (res.alreadyVerified && res.alreadyVerified.length > 0) {
        if (!silent) {
          setMessage(
            `Already verified! Accepted submission detected on ${res.alreadyVerified[0].detectedPlatform ?? 'your connected platform'} for ${today.potd.date}.`
          );
        }
      } else if (!silent) {
        setMessage(
          res.syncWarnings.length > 0
            ? `Checked platforms (warnings: ${res.syncWarnings.join('; ')}). No matching submission found yet for ${today.potd.date}.`
            : `Checked your connected platforms — no accepted submission found yet for "${today.potd.title}" on ${today.potd.date}.`
        );
      }
    } catch (err) {
      if (!silent) {
        setError(
          err instanceof Error ? err.message : 'Auto-detection failed'
        );
      }
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    if (
      mode === 'member' &&
      !autoCheckedOnce &&
      today?.potd &&
      today.mySubmission?.status !== 'Verified'
    ) {
      setAutoCheckedOnce(true);
      void handleAutoDetect(true);
    }
  }, [mode, today?.potd?.id, today?.mySubmission?.status, autoCheckedOnce]);

  const handleSubmitPotd = async (e: FormEvent) => {
    e.preventDefault();
    if (!today?.potd) return;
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
      setMessage(
        'Completion recorded! Status is awaiting mentor/Core verification.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    }
  };

  const handleCreatePotd = async (e: FormEvent) => {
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
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish POTD');
    }
  };

  const handleVerify = async (
    row: PendingSubmissionRow,
    decision: 'Verified' | 'Rejected'
  ) => {
    setError(null);
    try {
      await apiRequest('/potd/verify', {
        method: 'POST',
        body: JSON.stringify({
          memberId: row.memberId,
          submissionId: row.id,
          decision,
          comment:
            decision === 'Verified'
              ? 'Verified by mentor/Core'
              : 'Please attach valid accepted submission proof',
        }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  const handleCancelPotd = async (potdId: string) => {
    await apiRequest(`/potd/${potdId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
    await loadData();
  };

  const selectedDateTurn = schedule.find((s) => s.date === newDate);
  const isMyTurnOnSelectedDate =
    user?.role === 'core' ||
    !selectedDateTurn ||
    selectedDateTurn.mentorId === user?.id;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {mode === 'verify'
              ? 'POTD Submission Verification'
              : mode === 'manage'
                ? 'POTD Management & Mentor Rotation'
                : 'Daily Problem of the Day'}
          </h1>
          <p className="text-sm text-zinc-400">
            Daily mentor rotation posts a shared POTD for all ACM members.
          </p>
        </div>

        {today?.todayTurn?.mentorName && (
          <div className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-2 text-xs">
            <CalendarClock className="h-4 w-4 text-cyan-400" />
            <span className="text-zinc-300">
              Today&apos;s POTD Turn:{' '}
              <strong className="text-cyan-300">
                {today.todayTurn.mentorName}
                {today.todayTurn.mentorId === user?.id ? ' (You)' : ''}
              </strong>
            </span>
          </div>
        )}
      </div>

      {message && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* 7-Day Mentor Turn Schedule */}
      {(mode === 'manage' || user?.role !== 'member') && schedule.length > 0 && (
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
          <h2 className="mb-3 text-base font-semibold text-white">
            7-Day Mentor POTD Turn Schedule
          </h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-7">
            {schedule.map((day, idx) => {
              const isMine = day.mentorId === user?.id;
              return (
                <div
                  key={day.date}
                  className={`rounded-lg border p-3 text-xs ${
                    idx === 0
                      ? 'border-cyan-500/40 bg-cyan-500/10'
                      : 'border-zinc-800 bg-zinc-950/60'
                  }`}
                >
                  <p className="font-mono text-[11px] text-zinc-400">
                    {day.date} {idx === 0 ? '· Today' : ''}
                  </p>
                  <p className="mt-1 font-semibold text-zinc-100">
                    {day.mentorName}
                  </p>
                  {isMine && (
                    <span className="mt-1 inline-block rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                      Your Turn
                    </span>
                  )}
                  <p className="mt-2 truncate text-[11px] text-zinc-400">
                    {day.potd ? `Posted: ${day.potd.title}` : 'Not posted yet'}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Verification Queue for Mentors/Core */}
      {(mode === 'verify' ||
        (user?.role !== 'member' && pendingQueue.length > 0)) && (
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Submission Verification Queue
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
                <tr>
                  <th className="pb-2.5 pr-4">Member</th>
                  <th className="pb-2.5 pr-4">Problem</th>
                  <th className="pb-2.5 pr-4">Date</th>
                  <th className="pb-2.5 pr-4">Proof</th>
                  <th className="pb-2.5 pr-4">Status</th>
                  <th className="pb-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {pendingQueue.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 pr-4 font-medium text-zinc-200">
                      {row.memberName}
                    </td>
                    <td className="py-3 pr-4 text-zinc-300">{row.potdTitle}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-zinc-400">
                      {row.date}
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      {row.proofUrl ? (
                        <a
                          href={row.proofUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                        >
                          Submission
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-zinc-500">No link</span>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex gap-2">
                        <button
                          onClick={() => void handleVerify(row, 'Verified')}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Verify
                        </button>
                        <button
                          onClick={() => void handleVerify(row, 'Rejected')}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/25"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Direct POTD Publishing Form for Assigned Turn Mentor / Core */}
      {mode === 'manage' && user?.role !== 'member' && (
        <form
          onSubmit={handleCreatePotd}
          className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-cyan-400" />
              <h2 className="text-base font-semibold text-white">
                Post Daily POTD for All Members
              </h2>
            </div>
            {selectedDateTurn && (
              <span className="text-xs text-zinc-400">
                Turn for {newDate}:{' '}
                <strong className="text-cyan-300">
                  {selectedDateTurn.mentorName}
                </strong>
              </span>
            )}
          </div>

          {!isMyTurnOnSelectedDate && (
            <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
              It is {selectedDateTurn?.mentorName}&apos;s turn for {newDate}. Select one of your turn dates in the schedule above to post.
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Publication Date
              </label>
              <input
                type="date"
                required
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Problem Title
              </label>
              <input
                required
                placeholder="e.g. Subarray Sum Equals K"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Problem URL
              </label>
              <input
                required
                type="url"
                placeholder="https://leetcode.com/problems/..."
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Platform
              </label>
              <select
                value={newPlatform}
                onChange={(e) => setNewPlatform(e.target.value as PlatformName)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              >
                <option value="LeetCode">LeetCode</option>
                <option value="Codeforces">Codeforces</option>
                <option value="CodeChef">CodeChef</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Difficulty
              </label>
              <select
                value={newDifficulty}
                onChange={(e) =>
                  setNewDifficulty(e.target.value as DifficultyLevel)
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Topics (comma separated)
              </label>
              <input
                required
                value={newTopics}
                onChange={(e) => setNewTopics(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs text-zinc-400">
                Description / Instructions
              </label>
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Optional guidance for members..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Hints (one per line)
              </label>
              <textarea
                rows={2}
                value={newHints}
                onChange={(e) => setNewHints(e.target.value)}
                placeholder="Hint 1&#10;Hint 2"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={!isMyTurnOnSelectedDate}
            className="mt-4 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Publish POTD to All Members
          </button>
        </form>
      )}

      {/* Active Daily POTD Card */}
      {mode === 'member' && today?.potd && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-amber-400">
                <Flame className="h-4 w-4" />
                {today.potd.date} · {today.potd.id}
              </span>
              <StatusBadge status={today.potd.difficulty} />
            </div>
            <h2 className="mt-2 text-xl font-bold text-white">
              {today.potd.title}
            </h2>
            {today.potd.createdByName && (
              <p className="mt-0.5 text-xs text-cyan-400">
                Posted by {today.potd.createdByName}
              </p>
            )}
            <p className="mt-2 text-sm text-zinc-400">
              {today.potd.description}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {today.potd.topics.map((t) => (
                <span
                  key={t}
                  className="rounded-md bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300"
                >
                  {t}
                </span>
              ))}
            </div>
            <div className="mt-4 flex items-center gap-2 text-xs text-zinc-400">
              <Clock className="h-3.5 w-3.5 text-cyan-400" />
              <span>Deadline: {today.potd.deadline.replace('T', ' ')}</span>
            </div>

            {today.potd.hints && today.potd.hints.length > 0 && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setShowHints((s) => !s)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 hover:text-amber-200"
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  {showHints
                    ? 'Hide Hints'
                    : `Show Hints (${today.potd.hints.length})`}
                </button>
                {showHints && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-zinc-300">
                    {today.potd.hints.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <a
                href={today.potd.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
              >
                Solve on {today.potd.platform}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                disabled={detecting}
                onClick={() => void handleAutoDetect(false)}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${detecting ? 'animate-spin' : ''}`}
                />
                {detecting
                  ? 'Checking Platform...'
                  : 'Auto-Detect Submission'}
              </button>
            </div>
            {today.mySubmission?.autoDetected && (
              <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" />
                Auto-detected from {today.mySubmission.detectedPlatform}
              </p>
            )}
          </div>

          <form
            onSubmit={handleSubmitPotd}
            className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">
                Record Completion &amp; Proof
              </h2>
              <StatusBadge
                status={today.mySubmission?.status ?? 'Not Started'}
              />
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Submission Proof URL (LeetCode/Codeforces link)
                </label>
                <input
                  type="url"
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="https://leetcode.com/submissions/detail/..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Approach Notes / Complexity
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Briefly summarize your approach and time/space complexity..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-cyan-500 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-cyan-400"
              >
                Mark Completed &amp; Submit for Verification
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Historical POTDs */}
      <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-5">
        <h2 className="mb-4 text-base font-semibold text-white">
          POTD History
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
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
            <tbody className="divide-y divide-zinc-800/70">
              {history.map((p) => (
                <tr key={p.id}>
                  <td className="py-3 pr-4 font-mono text-xs text-zinc-400">
                    {p.date}
                  </td>
                  <td className="py-3 pr-4 font-medium text-zinc-100">
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-cyan-400"
                    >
                      {p.title}
                    </a>
                  </td>
                  <td className="py-3 pr-4 text-zinc-400">{p.platform}</td>
                  <td className="py-3 pr-4">
                    <StatusBadge status={p.difficulty} />
                  </td>
                  <td className="py-3 pr-4">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="py-3 text-right">
                    {mode === 'manage' && p.status !== 'cancelled' ? (
                      <button
                        onClick={() => void handleCancelPotd(p.id)}
                        className="text-xs text-rose-400 hover:underline"
                      >
                        Cancel
                      </button>
                    ) : (
                      <StatusBadge
                        status={p.mySubmission?.status ?? 'Not Started'}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
