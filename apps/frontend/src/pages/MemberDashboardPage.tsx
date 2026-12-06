import { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ExternalLink,
  Flame,
  MessageSquare,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type {
  ContestRecord,
  MemberCpProfile,
  MentorFeedback,
  MentorRecord,
  PotdRecord,
  PotdSubmission,
  UserProfile,
} from '@acm-codehub/shared';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { StatCard } from '../components/StatCard';
import { StatusBadge } from '../components/StatusBadge';
import { ActivityHeatmap } from '../components/ActivityHeatmap';
import { GlimpseCard } from '../components/GlimpseCard';
import { SyncButton } from '../components/SyncButton';
import type { NavKey } from '../layouts/DashboardLayout';

interface MemberProfileResponse {
  member: UserProfile;
  mentor: MentorRecord | null;
  cpProfile: MemberCpProfile | null;
  acmStats: {
    potdsSubmitted: number;
    potdsVerified: number;
  };
  contests?: ContestRecord[];
  submissions?: PotdSubmission[];
  feedback: MentorFeedback[];
}

export function MemberDashboardPage({
  onNavigate,
}: {
  onNavigate: (k: NavKey) => void;
}) {
  const { user } = useAuth();
  const [profileData, setProfileData] = useState<MemberProfileResponse | null>(
    null
  );
  const [todayPotd, setTodayPotd] = useState<{
    potd: PotdRecord | null;
    mySubmission: PotdSubmission | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const loadDashboard = async () => {
    if (!user) return;
    const [p, potd] = await Promise.all([
      apiRequest<MemberProfileResponse>(`/profiles/${user.id}`),
      apiRequest<{ potd: PotdRecord | null; mySubmission: PotdSubmission | null }>(
        '/potd/today'
      ),
    ]);
    setProfileData(p);
    setTodayPotd(potd);
  };

  useEffect(() => {
    if (!user) return;
    loadDashboard().finally(() => setLoading(false));
  }, [user]);

  useEffect(() => {
    if (!syncMessage && !syncError) return;
    const timer = window.setTimeout(() => {
      setSyncMessage(null);
      setSyncError(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [syncMessage, syncError]);

  if (loading || !profileData) {
    return (
      <div className="py-12 text-center text-sm text-zinc-400">
        Loading your CodeHub dashboard...
      </div>
    );
  }

  const cp = profileData.cpProfile;
  const totalCpSolved =
    (cp?.leetcode?.totalSolved ?? 0) +
    (cp?.codeforces?.solvedCount ?? 0) +
    (cp?.codechef?.solvedCount ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Welcome back, {profileData.member.name}
          </h1>
          <p className="text-sm text-zinc-400">
            {profileData.member.branch} · Class of {profileData.member.academicYear}
            {profileData.mentor && (
              <>
                {' '}
                · Mentor:{' '}
                <span className="font-medium text-cyan-300">
                  {profileData.mentor.name}
                </span>
              </>
            )}
          </p>
        </div>
        <SyncButton
          userId={profileData.member.id}
          lastSyncedAt={cp?.updatedAt}
          onSyncComplete={async (res) => {
            setSyncError(null);
            await loadDashboard();
            setSyncMessage(
              res.success
                ? 'Profiles synchronized successfully.'
                : `Completed with warnings: ${res.errors.join('; ')}`
            );
          }}
          onSyncError={(msg) => {
            setSyncMessage(null);
            setSyncError(msg);
          }}
        />
      </div>

      {syncMessage && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {syncMessage}
        </div>
      )}
      {syncError && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
          {syncError}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total CP Solved"
          value={totalCpSolved}
          sublabel="LeetCode + Codeforces + CodeChef"
          icon={<TrendingUp className="h-5 w-5" />}
          accent="cyan"
        />
        <StatCard
          label="Verified POTDs"
          value={profileData.acmStats.potdsVerified}
          sublabel={`${profileData.acmStats.potdsSubmitted} submitted total`}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="emerald"
        />
        <StatCard
          label="Current Streak"
          value={`${cp?.leetcode?.currentStreak ?? 0}d`}
          sublabel={`${cp?.leetcode?.activeDays ?? 0} active days`}
          icon={<Flame className="h-5 w-5" />}
          accent="amber"
        />
        <StatCard
          label="Best Contest Rating"
          value={
            Math.max(
              cp?.leetcode?.contestRating ?? 0,
              cp?.codeforces?.rating ?? 0,
              cp?.codechef?.rating ?? cp?.codechef?.highestRating ?? 0
            ) || '—'
          }
          sublabel="Peak across LC / CF / CC"
          icon={<Award className="h-5 w-5" />}
          accent="indigo"
        />
      </div>

      {/* Today's POTD + Unified CP Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <GlimpseCard delayMs={0} wrapperClassName="lg:col-span-3" className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-amber-400" />
              <h2 className="text-base font-semibold text-white">
                Problem of the Day
              </h2>
            </div>
            {todayPotd?.mySubmission ? (
              <StatusBadge status={todayPotd.mySubmission.status} />
            ) : (
              <StatusBadge status="Not Started" />
            )}
          </div>

          {todayPotd?.potd ? (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-cyan-400">
                  {todayPotd.potd.id}
                </span>
                <span className="text-lg font-bold text-white">
                  {todayPotd.potd.title}
                </span>
                <StatusBadge status={todayPotd.potd.difficulty} />
              </div>
              <p className="text-sm text-zinc-400">
                {todayPotd.potd.description ||
                  'Solve today’s challenge and submit your accepted submission URL for mentor verification.'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {todayPotd.potd.topics.map((t) => (
                  <span
                    key={t}
                    className="rounded-md bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300"
                  >
                    {t}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <a
                  href={todayPotd.potd.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  Open on {todayPotd.potd.platform}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  onClick={() => onNavigate('potd')}
                  className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-500"
                >
                  {todayPotd.mySubmission
                    ? 'View / Update Submission'
                    : 'Submit Completion'}
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-zinc-500">
              No POTD published yet for today.
            </p>
          )}
        </GlimpseCard>

        <GlimpseCard delayMs={350} wrapperClassName="lg:col-span-2" className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">
              Connected Platforms
            </h2>
            <Sparkles className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-4 overflow-hidden rounded-lg border border-zinc-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-950/70 text-xs uppercase text-zinc-400">
                <tr>
                  <th className="px-3 py-2">Platform</th>
                  <th className="px-3 py-2">Rating</th>
                  <th className="px-3 py-2 text-right">Solved</th>
                </tr>
              </thead>
              <tbody className="font-num divide-y divide-zinc-800/70 text-xs">
                <tr>
                  <td className="px-3 py-2.5 font-sans font-medium text-amber-300">
                    LeetCode
                  </td>
                  <td className="px-3 py-2.5 text-zinc-200">
                    {cp?.leetcode?.contestRating ?? '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right text-zinc-200">
                    {cp?.leetcode?.totalSolved ?? 0}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-sans font-medium text-cyan-300">
                    Codeforces
                  </td>
                  <td className="px-3 py-2.5 text-zinc-200">
                    {cp?.codeforces?.rating ?? '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right text-zinc-200">
                    {cp?.codeforces?.solvedCount ?? 0}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-sans font-medium text-emerald-300">
                    CodeChef
                  </td>
                  <td className="px-3 py-2.5 text-zinc-200">
                    {cp?.codechef?.rating ?? '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right text-zinc-200">
                    {cp?.codechef?.solvedCount ?? 0}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-zinc-500">
            Raw platform ratings are kept separate; club rank uses the weighted
            ACM Performance Score.
          </p>
        </GlimpseCard>
      </div>

      {/* Heatmap + Mentor Feedback */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <GlimpseCard delayMs={700} className="p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Daily Activity Heatmap
          </h2>
          <ActivityHeatmap
            cpProfile={cp}
            contests={profileData.contests}
            submissions={profileData.submissions}
          />
        </GlimpseCard>

        <GlimpseCard delayMs={1000} className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-white">
              Mentor Feedback
            </h2>
          </div>
          {profileData.feedback.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No mentor feedback recorded yet.
            </p>
          ) : (
            <div className="space-y-3">
              {profileData.feedback.slice(0, 3).map((fb) => (
                <div
                  key={fb.id}
                  className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3"
                >
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span className="font-semibold text-indigo-300">
                      {fb.mentorName}
                    </span>
                    <span className="font-num">{fb.createdAt.slice(0, 10)}</span>
                  </div>
                  <p className="mt-1.5 text-sm text-zinc-200">{fb.message}</p>
                  {fb.focusTopics.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {fb.focusTopics.map((topic) => (
                        <span
                          key={topic}
                          className="rounded bg-indigo-500/15 px-2 py-0.5 text-[11px] text-indigo-300"
                        >
                          Focus: {topic}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </GlimpseCard>
      </div>
    </div>
  );
}
