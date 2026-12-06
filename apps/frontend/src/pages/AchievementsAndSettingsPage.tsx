import { useEffect, useState, type FormEvent } from 'react';
import { Award, CheckCircle2, Lock, Save } from 'lucide-react';
import type { AchievementDefinition } from '@acm-codehub/shared';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { GlimpseCard } from '../components/GlimpseCard';

interface AchievementRow extends AchievementDefinition {
  unlocked: boolean;
  unlockedAt: string | null;
}

export function AchievementsPage() {
  const [items, setItems] = useState<AchievementRow[]>([]);

  useEffect(() => {
    apiRequest<{ achievements: AchievementRow[] }>('/achievements').then((r) =>
      setItems(r.achievements)
    );
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Achievements &amp; Badges</h1>
        <p className="text-sm text-zinc-400">
          Milestones earned automatically from POTD streaks and competitive
          programming progress.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((a, idx) => (
          <GlimpseCard
            key={a.id}
            delayMs={(idx % 6) * 200}
            className={`p-5 transition ${a.unlocked ? '' : 'opacity-75'}`}
          >
            <div className="flex items-start justify-between">
              <div
                className={`rounded-lg p-2.5 ${
                  a.unlocked
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-500'
                }`}
              >
                {a.unlocked ? (
                  <Award className="h-5 w-5" />
                ) : (
                  <Lock className="h-5 w-5" />
                )}
              </div>
              {a.unlocked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Unlocked
                </span>
              )}
            </div>
            <h3 className="mt-3 text-base font-semibold text-white">
              {a.title}
            </h3>
            <p className="mt-1 text-xs text-zinc-400">{a.description}</p>
            {a.unlockedAt && (
              <p className="font-num mt-2 text-[11px] text-emerald-400">
                Earned {a.unlockedAt.slice(0, 10)}
              </p>
            )}
          </GlimpseCard>
        ))}
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [branch, setBranch] = useState(user?.branch ?? '');
  const [academicYear, setAcademicYear] = useState(user?.academicYear ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await apiRequest('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          branch,
          academicYear,
          ...(newPassword ? { currentPassword, newPassword } : {}),
        }),
      });
      await refreshUser();
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Account settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Account Settings</h1>
        <p className="text-sm text-zinc-400">
          Update profile metadata and manage your credentials.
        </p>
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

      <GlimpseCard className="p-6">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Full Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Branch</label>
              <input
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Academic Year
              </label>
              <input
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              />
            </div>
          </div>

          <hr className="border-zinc-800" />
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Change Password (optional)
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <input
              type="password"
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            />
            <input
              type="password"
              placeholder="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            />
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500"
          >
            <Save className="h-3.5 w-3.5" />
            Save Changes
          </button>
        </form>
      </GlimpseCard>
    </div>
  );
}
