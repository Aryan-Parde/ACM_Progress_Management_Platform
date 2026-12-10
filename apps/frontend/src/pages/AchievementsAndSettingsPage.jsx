import { useState } from 'react';
import { Save } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { GlimpseCard } from '../components/GlimpseCard';
export function SettingsPage() {
    const { user, refreshUser } = useAuth();
    const [name, setName] = useState(user?.name ?? '');
    const [branch, setBranch] = useState(user?.branch ?? '');
    const [academicYear, setAcademicYear] = useState(user?.academicYear ?? '');
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [message, setMessage] = useState(null);
    const [error, setError] = useState(null);
    const handleSave = async (e) => {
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
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Update failed');
        }
    };
    return (<div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Account Settings</h1>
        <p className="text-sm text-zinc-400">
          Update profile metadata and manage your credentials.
        </p>
      </div>

      {message && (<div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          {message}
        </div>)}
      {error && (<div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
          {error}
        </div>)}

      <GlimpseCard className="p-6">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Full Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Branch</label>
              <input value={branch} onChange={(e) => setBranch(e.target.value)} className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Academic Year
              </label>
              <input value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
            </div>
          </div>

          <hr className="border-zinc-800"/>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Change Password (optional)
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <input type="password" placeholder="Current password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
            <input type="password" placeholder="New password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"/>
          </div>

          <button type="submit" className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500">
            <Save className="h-3.5 w-3.5"/>
            Save Changes
          </button>
        </form>
      </GlimpseCard>
    </div>);
}
