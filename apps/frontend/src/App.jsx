import { lazy, Suspense, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { LoginPage } from './pages/LoginPage';
import { MemberDashboardPage } from './pages/MemberDashboardPage';
import { isMainAdminUser, MAIN_ADMIN_ONLY_TABS } from './utils/adminAccess';
// Pages other than the member dashboard are loaded on demand so the first
// screen doesn't wait for every page's code to download.
const lazyNamed = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const PotdPage = lazyNamed(() => import('./pages/PotdPage'), 'PotdPage');
const ProgressAndProfilesPage = lazyNamed(() => import('./pages/ProgressAndProfilesPage'), 'ProgressAndProfilesPage');
const LeaderboardPage = lazyNamed(() => import('./pages/LeaderboardPage'), 'LeaderboardPage');
const SettingsPage = lazyNamed(() => import('./pages/AchievementsAndSettingsPage'), 'SettingsPage');
const MentorDashboardPage = lazyNamed(() => import('./pages/MentorDashboardPage'), 'MentorDashboardPage');
const CoreDashboardPage = lazyNamed(() => import('./pages/CoreDashboardPage'), 'CoreDashboardPage');
const ContestAttendancePage = lazyNamed(() => import('./pages/ContestAttendancePage'), 'ContestAttendancePage');
const ContestCalendarPage = lazyNamed(() => import('./pages/ContestCalendarPage'), 'ContestCalendarPage');
function AppShell() {
    const { user, loading } = useAuth();
    const [activeNav, setActiveNav] = useState('dashboard');
    if (loading) {
        return (<div className="flex min-h-screen items-center justify-center bg-[#F9FAFB] text-sm font-medium text-[#637381]">
        Loading your workspace…
      </div>);
    }
    if (!user) {
        return <LoginPage />;
    }
    const renderPage = () => {
        if (activeNav === 'contest-calendar') {
            return <ContestCalendarPage />;
        }
        if (activeNav === 'leaderboard' && (user.role === 'core' || user.role === 'mentor')) {
            return <LeaderboardPage userRole={user.role}/>;
        }
        if (activeNav === 'settings') {
            return <SettingsPage />;
        }
        if (activeNav === 'potd') {
            return <PotdPage mode="member"/>;
        }
        if (activeNav === 'potd-manage') {
            return <PotdPage mode="manage"/>;
        }
        if (activeNav === 'verify') {
            return <PotdPage mode="verify"/>;
        }
        if (activeNav === 'progress') {
            return <ProgressAndProfilesPage tab="progress" onNavigate={setActiveNav}/>;
        }
        if (activeNav === 'profiles') {
            return <ProgressAndProfilesPage tab="profiles" onNavigate={setActiveNav}/>;
        }
        if (activeNav === 'my-dashboard') {
            return <MemberDashboardPage onNavigate={setActiveNav}/>;
        }
        if (user.role === 'mentor' && activeNav !== 'dashboard') {
            return (<MentorDashboardPage view={activeNav === 'my-members' ? 'mentees' : 'overview'}/>);
        }
        if (user.role === 'core') {
            if (activeNav === 'contest-attendance') {
                return <ContestAttendancePage />;
            }
            const allowRestricted = isMainAdminUser(user);
            const coreTab = activeNav === 'members-admin' ||
                activeNav === 'mentors-admin' ||
                activeNav === 'club-analytics' ||
                (allowRestricted && MAIN_ADMIN_ONLY_TABS.has(activeNav))
                ? activeNav
                : 'overview';
            return <CoreDashboardPage tab={coreTab}/>;
        }
        return <MemberDashboardPage onNavigate={setActiveNav}/>;
    };
    return (<DashboardLayout activeNav={activeNav} onNavigate={setActiveNav}>
      <Suspense fallback={<div className="py-12 text-center text-sm text-[#637381]">Loading…</div>}>
        {renderPage()}
      </Suspense>
    </DashboardLayout>);
}
export default function App() {
    return (<ThemeProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ThemeProvider>);
}
