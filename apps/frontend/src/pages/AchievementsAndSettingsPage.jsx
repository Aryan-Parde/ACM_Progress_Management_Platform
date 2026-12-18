import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { GlimpseCard } from '../components/GlimpseCard';
import { normalizeEnrollmentId, parseEnrollmentId } from '../utils/enrollment';
import { inferStudyYear, STUDY_YEAR_OPTIONS } from '../utils/studyYear';
export function SettingsPage() {
    const { user, refreshUser } = useAuth();
    const [name, setName] = useState(user?.name ?? '');
    const [branch, setBranch] = useState(user?.branch ?? '');
    const [academicYear, setAcademicYear] = useState(user?.academicYear ?? '');
    const [studyYear, setStudyYear] = useState(() => inferStudyYear(user));
    const [enrollmentId, setEnrollmentId] = useState(user?.enrollmentId ?? '');
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [message, setMessage] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
        setName(user?.name ?? '');
        setBranch(user?.branch ?? '');
        setAcademicYear(user?.academicYear ?? '');
        setStudyYear(inferStudyYear(user));
        setEnrollmentId(user?.enrollmentId ?? '');
    }, [user?.id, user?.name, user?.branch, user?.academicYear, user?.year, user?.enrollmentId]);
    const isCore = user?.role === 'core';
    const yearLocked = !isCore && Boolean(user?.year);
    const parsedEnrollment = parseEnrollmentId(enrollmentId);
    const handleSave = async (e) => {
        e.preventDefault();
        setMessage(null);
        setError(null);
        const trimmedName = name.trim();
        const trimmedBranch = branch.trim();
        const trimmedAcademicYear = academicYear.trim();
        if (!trimmedName) {
            setError('Full Name cannot be blank.');
            return;
        }
        const cleanedEnrollment = normalizeEnrollmentId(enrollmentId);
        if (cleanedEnrollment && !parsedEnrollment.valid) {
            setError(parsedEnrollment.error);
            return;
        }
        if (newPassword) {
            if (!newPassword.trim()) {
                setError('New password cannot be whitespace only.');
                return;
            }
            if (!currentPassword) {
                setError('Enter your current password to set a new password.');
                return;
            }
            if (newPassword !== confirmPassword) {
                setError('New password and confirm password do not match.');
                return;
            }
        }
        try {
            await apiRequest('/auth/profile', {
                method: 'PATCH',
                body: JSON.stringify({
                    name: trimmedName,
                    branch: trimmedBranch || undefined,
                    academicYear: yearLocked ? undefined : (trimmedAcademicYear || undefined),
                    ...(!yearLocked && studyYear ? { year: studyYear } : {}),
                    ...(cleanedEnrollment ? { enrollmentId: cleanedEnrollment } : {}),
                    ...(newPassword ? { currentPassword, newPassword } : {}),
                }),
            });
            await refreshUser();
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
            setMessage('Account settings updated.');
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Update failed');
        }
    };
    return (<div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#1C252E]">Account Settings</h1>
        <p className="text-sm text-[#637381]">
          Update profile metadata and manage your credentials.
        </p>
      </div>

      {message && (<div className="rounded-xl border border-[#006FEE]/25 bg-[#006FEE]/10 px-4 py-2.5 text-sm font-medium text-[#0052CC]">
          {message}
        </div>)}
      {error && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
          {error}
        </div>)}

      <GlimpseCard className="p-6">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">Full Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none"/>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">Branch</label>
              <input value={branch} onChange={(e) => setBranch(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none"/>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Study Year (Leaderboard)
              </label>
              <select aria-label="Study Year" disabled={yearLocked} value={studyYear} onChange={(e) => setStudyYear(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60">
                <option value="">Select Year</option>
                {STUDY_YEAR_OPTIONS.map((opt) => (<option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>))}
              </select>
              {yearLocked && <p className="mt-1 text-[11px] text-[#637381]">Managed by ACM Core after onboarding.</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Academic Year
              </label>
              <input disabled={yearLocked} value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"/>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#637381]">
                Enrollment ID
              </label>
              <input placeholder="BT25CSE027" value={enrollmentId} onChange={(e) => setEnrollmentId(e.target.value.toUpperCase())} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase text-[#1C252E] placeholder:normal-case placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
              {enrollmentId.trim() && (<p className={`mt-1 text-[11px] ${parsedEnrollment.valid ? 'text-[#637381]' : 'text-[#B71D18]'}`}>
                  {parsedEnrollment.valid && parsedEnrollment.parts
                    ? `Year ${parsedEnrollment.parts.enrollmentYear} · Dept ${parsedEnrollment.parts.department} · ID ${parsedEnrollment.parts.studentNumber}`
                    : parsedEnrollment.error}
                </p>)}
            </div>
          </div>

          <hr className="border-slate-200"/>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#637381]">
            Change Password (optional)
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <input type="password" placeholder="Current password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
            <input type="password" placeholder="New password" minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
            <input type="password" placeholder="Confirm new password" required={Boolean(newPassword)} minLength={6} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
          </div>

          <button type="submit" className="inline-flex items-center gap-2 rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC]">
            <Save className="h-3.5 w-3.5"/>
            Save Changes
          </button>
        </form>
      </GlimpseCard>
    </div>);
}
