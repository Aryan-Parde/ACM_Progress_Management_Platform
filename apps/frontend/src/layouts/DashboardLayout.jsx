import { useEffect, useRef, useState } from 'react';
import { Bell, Calendar, CalendarDays, CheckCheck, Code2, Flame, GraduationCap, LayoutDashboard, LogOut, Menu, Moon, ScrollText, Settings, Shield, Sliders, Sun, Trophy, UserCheck, Users, X, } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../services/api';
import { parseEnrollmentId } from '../utils/enrollment';
import { filterNavItemsForUser } from '../utils/adminAccess';
import { inferStudyYear, STUDY_YEAR_OPTIONS } from '../utils/studyYear';
const NAV_BY_ROLE = {
    member: [
        { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4"/> },
        { key: 'potd', label: 'Daily POTD', icon: <Flame className="h-4 w-4"/> },
        { key: 'progress', label: 'My Progress', icon: <Code2 className="h-4 w-4"/> },
        { key: 'profiles', label: 'My Profiles', icon: <UserCheck className="h-4 w-4"/> },
        { key: 'contest-calendar', label: 'Contest Calendar', icon: <Calendar className="h-4 w-4"/> },
        { key: 'leaderboard', label: 'Leaderboards', icon: <Trophy className="h-4 w-4"/> },
        { key: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4"/> },
    ],
    mentor: [
        { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4"/> },
        { key: 'group-overview', label: 'Group Overview', icon: <GraduationCap className="h-4 w-4"/> },
        { key: 'my-members', label: 'Mentee Analytics', icon: <Users className="h-4 w-4"/> },
        { key: 'potd-manage', label: 'POTD & Verification', icon: <Flame className="h-4 w-4"/> },
        { key: 'contest-calendar', label: 'Contest Calendar', icon: <Calendar className="h-4 w-4"/> },
        { key: 'leaderboard', label: 'Leaderboards', icon: <Trophy className="h-4 w-4"/> },
        { key: 'progress', label: 'My Progress', icon: <Code2 className="h-4 w-4"/> },
        { key: 'profiles', label: 'My Profiles', icon: <UserCheck className="h-4 w-4"/> },
        { key: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4"/> },
    ],
    core: [
        { key: 'dashboard', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4"/> },
        { key: 'my-dashboard', label: 'My Dashboard', section: 'My Workspace', icon: <UserCheck className="h-4 w-4"/> },
        { key: 'potd', label: 'Daily POTD', icon: <Flame className="h-4 w-4"/> },
        { key: 'progress', label: 'My Progress', icon: <Code2 className="h-4 w-4"/> },
        { key: 'profiles', label: 'My Profiles', icon: <UserCheck className="h-4 w-4"/> },
        { key: 'members-admin', label: 'Member & Core Team', section: 'Club Administration', icon: <Users className="h-4 w-4"/> },
        { key: 'mentors-admin', label: 'Mentor & Rotation', icon: <Shield className="h-4 w-4"/> },
        { key: 'potd-manage', label: 'POTD Management', icon: <Flame className="h-4 w-4"/> },
        { key: 'verify', label: 'Verify Submissions', icon: <CheckCheck className="h-4 w-4"/> },
        { key: 'club-analytics', label: 'Platform Analytics', icon: <Code2 className="h-4 w-4"/> },
        { key: 'contest-calendar', label: 'Contest Calendar', icon: <Calendar className="h-4 w-4"/> },
        { key: 'contest-attendance', label: 'Contest Attendance', icon: <CalendarDays className="h-4 w-4"/> },
        { key: 'leaderboard', label: 'Leaderboards', icon: <Trophy className="h-4 w-4"/> },
        { key: 'batches', label: 'Academic Batches', icon: <GraduationCap className="h-4 w-4"/>, mainAdminOnly: true },
        { key: 'integrations', label: 'Integrations & Scoring', icon: <Sliders className="h-4 w-4"/>, mainAdminOnly: true },
        { key: 'audit-logs', label: 'Audit Logs', icon: <ScrollText className="h-4 w-4"/>, mainAdminOnly: true },
        { key: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4"/> },
    ],
};
export function DashboardLayout({ activeNav, onNavigate, children, }) {
    const { user, logout, refreshUser } = useAuth();
    const { isDark, toggleTheme } = useTheme();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [notifOpen, setNotifOpen] = useState(false);
    const notifRef = useRef(null);
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [currentPw, setCurrentPw] = useState('');
    const [newPw, setNewPw] = useState('');
    const [confirmNewPw, setConfirmNewPw] = useState('');
    const [emailInput, setEmailInput] = useState('');
    const [enrollmentIdInput, setEnrollmentIdInput] = useState('');
    const [studyYearInput, setStudyYearInput] = useState('');
    const [pwError, setPwError] = useState(null);
    const [pwSaving, setPwSaving] = useState(false);
    const loadNotifications = async () => {
        try {
            const res = await apiRequest('/notifications');
            setNotifications(res.notifications);
            setUnreadCount(res.unreadCount);
        }
        catch {
            // ignore
        }
    };
    useEffect(() => {
        if (user?.id) {
            void loadNotifications();
        }
        else {
            setNotifications([]);
            setUnreadCount(0);
        }
    }, [activeNav, user?.id]);
    // Close the notifications panel on a click outside it, or on Escape.
    useEffect(() => {
        if (!notifOpen)
            return;
        const onPointerDown = (e) => {
            if (!notifRef.current?.contains(e.target))
                setNotifOpen(false);
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape')
                setNotifOpen(false);
        };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [notifOpen]);
    const markAllRead = async () => {
        try {
            await apiRequest('/notifications/read-all', { method: 'POST' });
            await loadNotifications();
        }
        catch {
            // ignore transient notification errors
        }
    };
    const rawEmail = String(user?.email ?? '').trim().toLowerCase();
    const needsEmail = Boolean(user?.needsEmail) || !rawEmail || rawEmail.endsWith('@pending.acm.local');
    const needsEnrollmentId = !user?.enrollmentId;
    const needsStudyYear = !user?.year;
    const needsOnboarding = Boolean(user?.mustChangePassword || needsEmail || needsEnrollmentId);
    const parsedEnrollment = parseEnrollmentId(enrollmentIdInput);
    const effectiveStudyYear = studyYearInput || inferStudyYear(user);
    const handleForcePasswordChange = async (e) => {
        e.preventDefault();
        setPwError(null);
        const payload = {};
        if (user.mustChangePassword) {
            if (newPw !== confirmNewPw) {
                setPwError('New password and confirm password do not match.');
                return;
            }
            payload.currentPassword = currentPw;
            payload.newPassword = newPw;
        }
        if (needsEmail) {
            const cleanedEmail = emailInput.trim().toLowerCase();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanedEmail)) {
                setPwError('Please enter a valid college email address.');
                return;
            }
            payload.email = cleanedEmail;
        }
        if (needsEnrollmentId) {
            if (!parsedEnrollment.valid) {
                setPwError(parsedEnrollment.error);
                return;
            }
            payload.enrollmentId = parsedEnrollment.normalized;
        }
        if (needsStudyYear) {
            if (!effectiveStudyYear) {
                setPwError('Please select your study year (1st, 2nd, 3rd, or 4th).');
                return;
            }
            payload.year = effectiveStudyYear;
        }
        setPwSaving(true);
        try {
            await apiRequest('/auth/profile', {
                method: 'PATCH',
                body: JSON.stringify(payload),
            });
            setCurrentPw('');
            setNewPw('');
            setConfirmNewPw('');
            setEmailInput('');
            setEnrollmentIdInput('');
            setStudyYearInput('');
            await refreshUser();
        }
        catch (err) {
            setPwError(err instanceof Error ? err.message : 'Failed to complete first-login setup');
        }
        finally {
            setPwSaving(false);
        }
    };
    if (!user)
        return null;
    const navItems = filterNavItemsForUser(NAV_BY_ROLE[user.role], user);
    return (<div className="flex min-h-screen bg-[#F9FAFB] text-[#1C252E]">
      {/* Mobile backdrop */}
      {sidebarOpen && (<div className="fixed inset-0 z-30 bg-[#1C252E]/50 backdrop-blur-xs lg:hidden" onClick={() => setSidebarOpen(false)}/>)}

      {/* Left Sidebar (Deep Charcoal Minimals Style) */}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/[0.08] bg-[#141A21] text-white transition-transform dark:bg-[#050507] lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="relative flex h-16 shrink-0 items-center justify-between overflow-hidden border-b border-white/[0.08] px-5">
          <div aria-hidden="true" className="pointer-events-none absolute -left-4 top-1/2 h-14 w-36 -translate-y-1/2 rounded-full bg-[#006FEE]/20 blur-xl"/>
          <div className="relative flex items-center gap-2.5">
            <img src={`${import.meta.env.BASE_URL}acm-logo.png`} alt="ACM Logo" className="h-9 w-9 object-contain drop-shadow-[0_0_8px_rgba(0,111,238,0.45)]"/>
            <p className="relative text-sm font-bold tracking-tight">
              <span className="text-white/90">
                ACM <span className="capitalize">{user.role}</span> Portal
              </span>
              <span aria-hidden="true" className="animate-light-flow pointer-events-none absolute inset-0 bg-clip-text text-transparent">
                ACM <span className="capitalize">{user.role}</span> Portal
              </span>
            </p>
          </div>
          <button className="rounded-lg p-1 text-[#919EAB] hover:bg-white/[0.08] hover:text-white lg:hidden" onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5"/>
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#637381]">
            Overview
          </p>
          {navItems.map((item) => {
            const active = activeNav === item.key;
            return (<div key={item.key}>
                {item.section && (<p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-[#637381]">
                    {item.section}
                  </p>)}
                <button onClick={() => {
                    onNavigate(item.key);
                    setSidebarOpen(false);
                }} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition ${active
                    ? 'bg-[#006FEE]/16 text-[#60A5FA]'
                    : 'text-[#919EAB] hover:bg-white/[0.06] hover:text-white'}`}>
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              </div>);
        })}
        </nav>

        <div className="shrink-0 border-t border-white/[0.08] p-3">
          <div className="flex items-center justify-between rounded-xl bg-white/[0.05] px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">
                {user.name}
              </p>
              <p className="truncate text-xs text-[#919EAB]">{user.email}</p>
            </div>
            <button onClick={() => void logout()} title="Sign out" className="ml-2 rounded-lg p-1.5 text-[#919EAB] transition hover:bg-white/[0.08] hover:text-[#FF5630]">
              <LogOut className="h-4 w-4"/>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-x-clip bg-[#F9FAFB]">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md lg:px-6">
          <div className="flex items-center gap-3">
            <button className="rounded-lg border border-slate-200 p-2 text-[#637381] hover:bg-slate-100 lg:hidden" onClick={() => setSidebarOpen(true)}>
              <Menu className="h-4 w-4"/>
            </button>
            <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-[#F4F6F8] px-3 py-1 text-xs font-semibold text-[#1C252E]">
              <span className="h-2 w-2 rounded-full bg-[#006FEE]"/>
              ACM Club Management Platform
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-[#F4F6F8] px-3 py-1.5 text-xs font-semibold text-[#637381] transition hover:bg-slate-200/70 hover:text-[#1C252E]"
            >
              {isDark ? <Sun className="h-3.5 w-3.5 text-[#FFAB00]"/> : <Moon className="h-3.5 w-3.5 text-[#006FEE]"/>}
              <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
            </button>
            <div ref={notifRef} className="relative">
              <button aria-label="Notifications" aria-expanded={notifOpen} onClick={() => setNotifOpen((v) => !v)} className="relative rounded-full border border-slate-200 bg-[#F4F6F8] p-2 text-[#637381] transition hover:bg-slate-200/70 hover:text-[#1C252E]">
                <Bell className="h-4 w-4"/>
                {unreadCount > 0 && (<span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF5630] px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>)}
              </button>

              {notifOpen && (<div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_0_2px_0_rgba(145,158,171,0.24),0_20px_40px_-4px_rgba(145,158,171,0.24)]">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#637381]">
                      Notifications
                    </span>
                    <button onClick={() => void markAllRead()} className="text-xs font-semibold text-[#006FEE] hover:text-[#0052CC]">
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {notifications.length === 0 ? (<p className="py-4 text-center text-xs text-[#919EAB]">
                        No notifications yet.
                      </p>) : (notifications.slice(0, 8).map((n) => (<div key={n.id} className={`rounded-xl border p-2.5 text-xs ${n.read
                    ? 'border-slate-200/80 bg-[#F9FAFB] text-[#637381]'
                    : 'border-[#006FEE]/25 bg-[#006FEE]/10 text-[#1C252E]'}`}>
                          <p className="font-semibold text-[#1C252E]">{n.title}</p>
                          <p className="mt-0.5 text-[#637381]">{n.message}</p>
                        </div>)))}
                  </div>
                </div>)}
            </div>
          </div>
        </header>

        <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6">
          {needsOnboarding ? (<div className="mx-auto max-w-md rounded-2xl border border-amber-200 bg-white p-6 shadow-[0_0_2px_0_rgba(145,158,171,0.2),0_12px_24px_-4px_rgba(145,158,171,0.12)]">
              <h2 className="text-base font-bold text-[#B76E00]">
                {user.mustChangePassword
            ? 'Complete First-Login Security Setup'
            : needsEmail && needsEnrollmentId
                ? 'Complete Your Account Profile'
                : needsEmail
                    ? 'Add Your College Email'
                    : 'Add Your Enrollment ID'}
              </h2>
              <p className="mt-1 text-xs text-[#637381]">
                {user.mustChangePassword
            ? 'Complete the required details below and replace your temporary password to continue.'
            : needsEmail && needsEnrollmentId
                ? 'Enter your college email and official Enrollment ID (BT25CSE027) to finish setting up your account.'
                : needsEmail
                    ? 'Enter your college email address to finish setting up your account.'
                    : 'Enter your official Enrollment ID (BT25CSE027) once to finish setting up your account.'}
              </p>
              <form onSubmit={handleForcePasswordChange} className="mt-4 space-y-3">
                {needsEmail && (<div>
                    <label className="mb-1 block text-xs font-semibold text-[#1C252E]">
                      College Email
                    </label>
                    <input type="email" required placeholder="you@college.edu" value={emailInput} onChange={(e) => setEmailInput(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  </div>)}
                {needsEnrollmentId && (<div>
                    <label className="mb-1 block text-xs font-semibold text-[#1C252E]">
                      Enrollment ID
                    </label>
                    <input type="text" required placeholder="BT25CSE027" value={enrollmentIdInput} onChange={(e) => setEnrollmentIdInput(e.target.value.toUpperCase())} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase text-[#1C252E] placeholder:normal-case placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                    <p className="mt-1 text-[11px] text-[#637381]">
                      {parsedEnrollment.valid && parsedEnrollment.parts
                    ? `Year ${parsedEnrollment.parts.enrollmentYear} · Dept ${parsedEnrollment.parts.department} · ID ${parsedEnrollment.parts.studentNumber}`
                    : 'Format: 2-letter program + 2-digit year + dept + 3-digit roll (BT25CSE027)'}
                    </p>
                  </div>)}
                {needsStudyYear && (<div>
                    <label className="mb-1 block text-xs font-semibold text-[#1C252E]">
                      Year of Study
                    </label>
                    <select required aria-label="Onboarding Year of Study" value={effectiveStudyYear} onChange={(e) => setStudyYearInput(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                      <option value="">Select Year (1st, 2nd, 3rd, or 4th)</option>
                      {STUDY_YEAR_OPTIONS.map((opt) => (<option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>))}
                    </select>
                  </div>)}
                {user.mustChangePassword && (<>
                    <input type="password" required placeholder="Current (Temporary) Password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                    <input type="password" required minLength={6} placeholder="Set New Password (min 6 chars)" value={newPw} onChange={(e) => setNewPw(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                    <input type="password" required minLength={6} placeholder="Confirm New Password" value={confirmNewPw} onChange={(e) => setConfirmNewPw(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  </>)}
                {pwError && <p className="text-xs text-[#B71D18]">{pwError}</p>}
                <button type="submit" disabled={pwSaving} className="w-full rounded-lg bg-[#006FEE] py-2 text-sm font-semibold text-white hover:bg-[#0052CC] disabled:opacity-50">
                  {pwSaving
            ? 'Saving...'
            : 'Save & Continue'}
                </button>
              </form>
            </div>) : children}
        </main>
      </div>
    </div>);
}
