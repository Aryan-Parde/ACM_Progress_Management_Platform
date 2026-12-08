import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  Megaphone,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ContestRecord,
  DailySnapshot,
  MemberCpProfile,
  MentorFeedback,
  PotdSubmission,
  ProfileChangeRequest,
  UserProfile,
} from '@acm-codehub/shared';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { ActivityHeatmap } from '../components/ActivityHeatmap';
import { GlimpseCard } from '../components/GlimpseCard';
import { ProfileChangeRequestsPanel } from '../components/ProfileChangeRequestsPanel';

interface MentorAnalyticsResponse {
  mentorId: string;
  overview: {
    assignedCount: number;
    activeMembers: number;
    inactiveMembers: number;
    potdCompletionPercentage: number;
    totalGroupSolved: number;
  };
  topicBreakdown: Array<{ topic: string; count: number }>;
  weakTopics: Array<{ topic: string; count: number }>;
  memberSummaries: Array<{
    memberId: string;
    name: string;
    branch: string;
    academicYear: string;
    totalSolved: number;
    leetcodeRating: number | null;
    codeforcesRating: number | null;
    codechefRating: number | null;
    potdsVerified: number;
    currentStreak: number;
    pendingSubmissions: number;
  }>;
}

interface MenteeFullAnalytics {
  member: UserProfile;
  cpProfile: MemberCpProfile | null;
  snapshots: DailySnapshot[];
  contests: ContestRecord[];
  feedback: MentorFeedback[];
  submissions: PotdSubmission[];
  acmStats: {
    totalPotdsPublished: number;
    potdsCompleted: number;
    potdsVerified: number;
    completionPercentage: number;
    currentStreak: number;
  };
}

export function MentorDashboardPage({
  view = 'overview',
}: {
  view?: 'overview' | 'mentees';
}) {
  const { user } = useAuth();
  const [data, setData] = useState<MentorAnalyticsResponse | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [menteeAnalytics, setMenteeAnalytics] =
    useState<MenteeFullAnalytics | null>(null);
  const [noticeComposerOpen, setNoticeComposerOpen] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [noticeTarget, setNoticeTarget] = useState<'all' | 'selected'>('all');
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingProfileRequests, setPendingProfileRequests] = useState<
    ProfileChangeRequest[]
  >([]);

  const loadGroup = async () => {
    if (!user) return;
    const [res, reqRes] = await Promise.all([
      apiRequest<MentorAnalyticsResponse>(`/analytics/mentor/${user.id}`),
      apiRequest<{ pendingApprovals: ProfileChangeRequest[] }>(
        '/profiles/change-requests'
      ).catch(() => ({ pendingApprovals: [] })),
    ]);
    setData(res);
    setPendingProfileRequests(reqRes.pendingApprovals ?? []);
    if (!selectedMemberId && res.memberSummaries[0]) {
      setSelectedMemberId(res.memberSummaries[0].memberId);
    }
  };

  const loadMentee = async (memberId: string) => {
    if (!memberId) return;
    const res = await apiRequest<MenteeFullAnalytics>(
      `/analytics/member/${memberId}`
    );
    setMenteeAnalytics(res);
  };

  useEffect(() => {
    void loadGroup();
  }, [user?.id]);

  useEffect(() => {
    if (selectedMemberId) {
      void loadMentee(selectedMemberId);
    }
  }, [selectedMemberId]);

  const handlePostNotice = async (e: FormEvent) => {
    e.preventDefault();
    const recipientId =
      noticeTarget === 'selected' && selectedMemberId ? selectedMemberId : 'all';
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
    setNotice('Notice posted successfully!');
  };

  const handleExportCsv = async () => {
    if (!user) return;
    const csv = await apiRequest<string>(
      `/analytics/mentor/${user.id}/report?format=csv`
    );
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mentor-${user.id}-group-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!data) {
    return (
      <div className="py-12 text-center text-sm text-zinc-400">
        Loading mentor analytics...
      </div>
    );
  }

  const menteeTopicData = Object.entries(
    menteeAnalytics?.cpProfile?.leetcode?.topics ?? {}
  )
    .map(([topic, solved]) => ({ topic, solved }))
    .sort((a, b) => b.solved - a.solved)
    .slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            {view === 'mentees'
              ? 'Mentee Performance & Analytics'
              : 'Mentor Group Overview'}
          </h1>
          <p className="text-sm text-zinc-400">
            Inspect every assigned mentee&apos;s CP ratings, topic coverage,
            heatmaps, contests, and POTD progress.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setNoticeComposerOpen((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-500"
          >
            <Megaphone className="h-3.5 w-3.5" />
            Post Notice
          </button>
          <button
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-900"
          >
            <Download className="h-3.5 w-3.5 text-cyan-400" />
            Export Group CSV
          </button>
        </div>
      </div>

      {noticeComposerOpen && (
        <GlimpseCard delayMs={0} className="p-4">
          <form onSubmit={handlePostNotice} className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-white">
                  Publish Notice
                </h2>
              </div>
              <select
                value={noticeTarget}
                onChange={(e) =>
                  setNoticeTarget(e.target.value as 'all' | 'selected')
                }
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200"
              >
                <option value="all">All Members</option>
                {menteeAnalytics && (
                  <option value="selected">
                    Only {menteeAnalytics.member.name}
                  </option>
                )}
              </select>
            </div>
            <input
              required
              value={noticeTitle}
              onChange={(e) => setNoticeTitle(e.target.value)}
              placeholder="Notice title..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
            />
            <textarea
              required
              rows={2}
              value={noticeMessage}
              onChange={(e) => setNoticeMessage(e.target.value)}
              placeholder="Write announcement or notice details..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoticeComposerOpen(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500"
              >
                Send Notice
              </button>
            </div>
          </form>
        </GlimpseCard>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      <ProfileChangeRequestsPanel
        title="Member Profile Change Requests"
        subtitle="Members require your permission before their CP handles are updated."
        requests={pendingProfileRequests}
        onReviewed={async (msg) => {
          setNotice(msg);
          await loadGroup();
          if (selectedMemberId) await loadMentee(selectedMemberId);
        }}
        onError={(errMsg) => setNotice(errMsg)}
      />

      {view === 'overview' && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Assigned Mentees"
              value={data.overview.assignedCount}
              sublabel={`${data.overview.activeMembers} active · ${data.overview.inactiveMembers} inactive`}
              icon={<Users className="h-5 w-5" />}
              accent="cyan"
            />
            <StatCard
              label="POTD Completion"
              value={`${data.overview.potdCompletionPercentage}%`}
              sublabel="Verified group rate"
              icon={<CheckCircle2 className="h-5 w-5" />}
              accent="emerald"
            />
            <StatCard
              label="Group Total Solved"
              value={data.overview.totalGroupSolved}
              sublabel="Across LeetCode, CF & CC"
              accent="indigo"
            />
            <StatCard
              label="Weakest Topic"
              value={data.weakTopics[0]?.topic ?? 'N/A'}
              sublabel={`${data.weakTopics[0]?.count ?? 0} solved by group`}
              icon={<AlertTriangle className="h-5 w-5" />}
              accent="amber"
            />
          </div>

          <GlimpseCard delayMs={0} className="p-5">
            <h2 className="mb-4 text-base font-semibold text-white">
              Group Topic Coverage
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.topicBreakdown.slice(0, 8)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                  <XAxis dataKey="topic" stroke="#a1a1aa" fontSize={11} />
                  <YAxis stroke="#a1a1aa" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#09090b',
                      borderColor: '#27272a',
                    }}
                  />
                  <Bar dataKey="count" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlimpseCard>
        </>
      )}

      {/* Assigned Mentees Roster (click any mentee to inspect full analytics) */}
      <GlimpseCard delayMs={300} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-white">
          My Assigned Mentees (
          <span className="font-num">{data.memberSummaries.length}</span>)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-800 text-xs uppercase text-zinc-400">
              <tr>
                <th className="pb-2.5 pr-4">Mentee</th>
                <th className="pb-2.5 pr-4">Total Solved</th>
                <th className="pb-2.5 pr-4">LeetCode</th>
                <th className="pb-2.5 pr-4">Codeforces</th>
                <th className="pb-2.5 pr-4">CodeChef</th>
                <th className="pb-2.5 pr-4">Verified POTDs</th>
                <th className="pb-2.5 pr-4">Streak</th>
                <th className="pb-2.5 text-right">Analytics</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70">
              {data.memberSummaries.map((m) => {
                const selected = m.memberId === selectedMemberId;
                return (
                  <tr
                    key={m.memberId}
                    className={selected ? 'bg-cyan-500/5' : undefined}
                  >
                    <td className="py-3 pr-4">
                      <p className="font-medium text-zinc-100">{m.name}</p>
                      <p className="text-xs text-zinc-500">
                        {m.branch} · {m.academicYear}
                      </p>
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
                      <button
                        onClick={() => setSelectedMemberId(m.memberId)}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                          selected
                            ? 'bg-blue-600 text-white'
                            : 'border border-zinc-700 bg-zinc-800 text-zinc-200 hover:border-cyan-500/50'
                        }`}
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        {selected ? 'Inspecting' : 'View Analytics'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </GlimpseCard>

      {/* Full Mentee Performance & Analytics Inspector */}
      {menteeAnalytics && (
        <GlimpseCard delayMs={600} className="space-y-6 p-5">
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
                {menteeAnalytics.cpProfile?.leetcode?.contestRating ?? '—'} (
                {menteeAnalytics.cpProfile?.leetcode?.totalSolved ?? 0} solved)
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                <span className="text-cyan-300">CF:</span>{' '}
                {menteeAnalytics.cpProfile?.codeforces?.rating ?? '—'} (
                {menteeAnalytics.cpProfile?.codeforces?.solvedCount ?? 0} solved)
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                <span className="text-emerald-300">CC:</span>{' '}
                {menteeAnalytics.cpProfile?.codechef?.rating ??
                  menteeAnalytics.cpProfile?.codechef?.highestRating ??
                  '—'}{' '}
                ({menteeAnalytics.cpProfile?.codechef?.solvedCount ?? 0} solved)
              </div>
            </div>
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
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="date" stroke="#a1a1aa" fontSize={11} />
                    <YAxis stroke="#a1a1aa" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#09090b',
                        borderColor: '#27272a',
                      }}
                    />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="leetcodeRating"
                      name="LeetCode"
                      stroke="#fbbf24"
                      strokeWidth={2}
                    />
                    <Line
                      type="monotone"
                      dataKey="codeforcesRating"
                      name="Codeforces"
                      stroke="#22d3ee"
                      strokeWidth={2}
                    />
                    <Line
                      type="monotone"
                      dataKey="codechefRating"
                      name="CodeChef"
                      stroke="#34d399"
                      strokeWidth={2}
                    />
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
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="topic" stroke="#a1a1aa" fontSize={10} />
                    <YAxis stroke="#a1a1aa" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#09090b',
                        borderColor: '#27272a',
                      }}
                    />
                    <Bar dataKey="solved" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
            <h3 className="mb-3 text-sm font-semibold text-white">
              Activity Heatmap &amp; POTD History
            </h3>
            <ActivityHeatmap
              cpProfile={menteeAnalytics.cpProfile}
              contests={menteeAnalytics.contests}
              submissions={menteeAnalytics.submissions}
            />
            <div className="mt-4 space-y-2">
              {menteeAnalytics.submissions.slice(0, 4).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded border border-zinc-800 px-3 py-1.5 text-xs"
                >
                  <span className="text-zinc-200">
                    {s.date} · {s.potdTitle ?? s.potdId}
                  </span>
                  <StatusBadge status={s.status} />
                </div>
              ))}
            </div>
          </div>
        </GlimpseCard>
      )}
    </div>
  );
}
