import { useEffect, useRef, useState } from 'react';
import { Bell, Calendar, CalendarDays, CheckCheck, Code2, Flame, GraduationCap, LayoutDashboard, LogOut, Menu, ScrollText, Settings, Shield, Sliders, Trophy, UserCheck, Users, X, } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';
const NAV_BY_ROLE = {
    member: [
        { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4"/> },
        { key: 'potd', label: 'Daily POTD', icon: <Flame className="h-4 w-4"/> },
        { key: 'progress', label: 'My Progress', icon: <Code2 className="h-4 w-4"/> },
        { key: 'profiles', label: 'My Profiles', icon: <UserCheck className="h-4 w-4"/> },
        { key: 'contest-calendar', label: 'Contest Calendar', icon: <Calendar className="h-4 w-4"/> },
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
        { key: 'members-admin', label: 'Member Management', icon: <Users className="h-4 w-4"/> },
        { key: 'mentors-admin', label: 'Mentor & Rotation', icon: <Shield className="h-4 w-4"/> },
        { key: 'potd-manage', label: 'POTD Management', icon: <Flame className="h-4 w-4"/> },
        { key: 'verify', label: 'Verify Submissions', icon: <CheckCheck className="h-4 w-4"/> },
        { key: 'club-analytics', label: 'Platform Analytics', icon: <Code2 className="h-4 w-4"/> },
        { key: 'contest-calendar', label: 'Contest Calendar', icon: <Calendar className="h-4 w-4"/> },
        { key: 'contest-attendance', label: 'Contest Attendance', icon: <CalendarDays className="h-4 w-4"/> },
        { key: 'leaderboard', label: 'Leaderboards', icon: <Trophy className="h-4 w-4"/> },
        { key: 'batches', label: 'Academic Batches', icon: <GraduationCap className="h-4 w-4"/> },
        { key: 'integrations', label: 'Integrations & Scoring', icon: <Sliders className="h-4 w-4"/> },
        { key: 'audit-logs', label: 'Audit Logs', icon: <ScrollText className="h-4 w-4"/> },
        { key: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4"/> },
    ],
};
export function DashboardLayout({ activeNav, onNavigate, children, }) {
    const { user, logout, refreshUser } = useAuth();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [notifOpen, setNotifOpen] = useState(false);
    const notifRef = useRef(null);
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [currentPw, setCurrentPw] = useState('');
    const [newPw, setNewPw] = useState('');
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
        void loadNotifications();
    }, [activeNav]);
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
        await apiRequest('/notifications/read-all', { method: 'POST' });
        await loadNotifications();
    };
    const handleForcePasswordChange = async (e) => {
        e.preventDefault();
        setPwError(null);
        setPwSaving(true);
        try {
            await apiRequest('/auth/profile', {
                method: 'PATCH',
                body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
            });
            setCurrentPw('');
            setNewPw('');
            await refreshUser();
        }
        catch (err) {
            setPwError(err instanceof Error ? err.message : 'Failed to update password');
        }
        finally {
            setPwSaving(false);
        }
    };
    if (!user)
        return null;
    const navItems = NAV_BY_ROLE[user.role];
    return (<div className="flex min-h-screen bg-black text-zinc-100">
      {/* Mobile backdrop */}
      {sidebarOpen && (<div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setSidebarOpen(false)}/>)}

      {/* Left Sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-zinc-800/80 bg-zinc-950/95 backdrop-blur transition-transform lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="relative flex h-16 shrink-0 items-center justify-between overflow-hidden border-b border-zinc-800/80 px-5">
          <div aria-hidden="true" className="pointer-events-none absolute -left-4 top-1/2 h-14 w-36 -translate-y-1/2 rounded-full bg-cyan-500/15 blur-xl"/>
          <div className="relative flex items-center gap-2.5">
            <img src={`${import.meta.env.BASE_URL}acm-logo.png`} alt="ACM Logo" className="h-9 w-9 object-contain drop-shadow-[0_0_8px_rgba(56,189,248,0.45)]"/>
            <p className="relative text-sm font-bold tracking-tight">
              <span className="text-zinc-300/85">
                ACM <span className="capitalize">{user.role}</span> Portal
              </span>
              <span aria-hidden="true" className="animate-light-flow pointer-events-none absolute inset-0 bg-clip-text text-transparent drop-shadow-[0_0_10px_rgba(103,232,249,0.75)]">
                ACM <span className="capitalize">{user.role}</span> Portal
              </span>
            </p>
          </div>
          <button className="rounded p-1 text-zinc-400 hover:bg-zinc-800 lg:hidden" onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5"/>
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {navItems.map((item) => {
            const active = activeNav === item.key;
            return (<button key={item.key} onClick={() => {
                    onNavigate(item.key);
                    setSidebarOpen(false);
                }} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition ${active
                    ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30'
                    : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'}`}>
                {item.icon}
                <span>{item.label}</span>
              </button>);
        })}
        </nav>

        <div className="shrink-0 border-t border-zinc-800/80 p-3">
          <div className="flex items-center justify-between rounded-lg bg-zinc-950/80 px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-zinc-100">
                {user.name}
              </p>
              <p className="truncate text-xs text-zinc-400">{user.email}</p>
            </div>
            <button onClick={() => void logout()} title="Sign out" className="ml-2 rounded-md p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-rose-400">
              <LogOut className="h-4 w-4"/>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-x-clip">
        {/* Dark blue radial glimpse lights from top center & bottom center over black background */}
        <div aria-hidden="true" style={{
            background: ['-10%', '110%']
                .map((y) => `radial-gradient(ellipse 85% 65% at 50% ${y}, rgba(30, 64, 175, 0.34) 0%, rgba(30, 64, 175, 0.21) 25%, rgba(30, 64, 175, 0.09) 52%, rgba(30, 64, 175, 0.025) 78%, rgba(30, 64, 175, 0) 100%)`)
                .join(', '),
        }} className="pointer-events-none absolute inset-0 z-0"/>

        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-zinc-800/80 bg-black/55 px-4 backdrop-blur-md lg:px-6">
          <div className="flex items-center gap-3">
            <button className="rounded-lg border border-zinc-800 p-2 text-zinc-300 hover:bg-zinc-950 lg:hidden" onClick={() => setSidebarOpen(true)}>
              <Menu className="h-4 w-4"/>
            </button>
            <p className="text-xs font-medium text-zinc-400">
              ACM Club Management Platform
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div ref={notifRef} className="relative">
              <button aria-label="Notifications" aria-expanded={notifOpen} onClick={() => setNotifOpen((v) => !v)} className="relative rounded-lg border border-zinc-800/80 bg-zinc-950/90 p-2 text-zinc-300 transition hover:border-zinc-700 hover:text-white">
                <Bell className="h-4 w-4"/>
                {unreadCount > 0 && (<span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan-500 px-1 text-[10px] font-bold text-zinc-950">
                    {unreadCount}
                  </span>)}
              </button>

              {notifOpen && (<div className="absolute right-0 mt-2 w-80 rounded-xl border border-zinc-800/80 bg-zinc-950/95 p-3 shadow-2xl backdrop-blur-xl">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Notifications
                    </span>
                    <button onClick={() => void markAllRead()} className="text-xs text-cyan-400 hover:text-cyan-300">
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {notifications.length === 0 ? (<p className="py-4 text-center text-xs text-zinc-500">
                        No notifications yet.
                      </p>) : (notifications.slice(0, 8).map((n) => (<div key={n.id} className={`rounded-lg border p-2.5 text-xs ${n.read
                    ? 'border-zinc-800 bg-zinc-950/50 text-zinc-400'
                    : 'border-cyan-500/30 bg-cyan-500/10 text-zinc-200'}`}>
                          <p className="font-semibold">{n.title}</p>
                          <p className="mt-0.5 text-zinc-400">{n.message}</p>
                        </div>)))}
                  </div>
                </div>)}
            </div>
          </div>
        </header>

        <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6">
          {user.mustChangePassword ? (<div className="mx-auto max-w-md rounded-xl border border-amber-500/40 bg-zinc-950 p-6 shadow-2xl">
              <h2 className="text-base font-semibold text-amber-300">
                Change Temporary Password
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                You signed in with a temporary password. Please set your own password to continue.
              </p>
              <form onSubmit={handleForcePasswordChange} className="mt-4 space-y-3">
                <input type="password" required placeholder="Current (Temporary) Password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none"/>
                <input type="password" required minLength={6} placeholder="New Password (min 6 chars)" value={newPw} onChange={(e) => setNewPw(e.target.value)} className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none"/>
                {pwError && <p className="text-xs text-rose-400">{pwError}</p>}
                <button type="submit" disabled={pwSaving} className="w-full rounded-lg bg-cyan-500 py-2 text-sm font-semibold text-zinc-950 hover:bg-cyan-400 disabled:opacity-50">
                  {pwSaving ? 'Updating...' : 'Save New Password'}
                </button>
              </form>
            </div>) : children}
        </main>
      </div>
    </div>);
}
