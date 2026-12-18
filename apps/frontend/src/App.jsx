import { Component, lazy, Suspense, useEffect, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { LoginPage } from './pages/LoginPage';
import { MemberDashboardPage } from './pages/MemberDashboardPage';
import { isMainAdminUser, MAIN_ADMIN_ONLY_TABS } from './utils/adminAccess';
class ErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, message: '' };
    }
    static getDerivedStateFromError(error) {
        return {
            hasError: true,
            message: error instanceof Error ? error.message : 'Unexpected UI error',
        };
    }
    render() {
        if (this.state.hasError) {
            return (<div className="flex min-h-screen items-center justify-center bg-[#F9FAFB] p-6">
          <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
            <h1 className="text-base font-bold text-[#1C252E]">Something went wrong</h1>
            <p className="mt-2 text-xs text-[#637381]">{this.state.message}</p>
            <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0052CC]">
              Reload page
            </button>
          </div>
        </div>);
        }
        return this.props.children;
    }
}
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
    useEffect(() => {
        setActiveNav('dashboard');
    }, [user?.id]);
    if (loading) {
        return (<div className="flex min-h-screen items-center justify-center bg-[#F9FAFB] text-sm font-medium text-[#637381]">
        Loading your workspace…
      </div>);
    }
    if (!user) {
        return <LoginPage />;
    }
    const canManagePotd = user.role === 'core' || user.role === 'mentor';
    const renderPage = () => {
        if (activeNav === 'contest-calendar') {
            return <ContestCalendarPage />;
        }
        if (activeNav === 'leaderboard') {
            return <LeaderboardPage userRole={user.role} currentUserId={user.id}/>;
        }
        if (activeNav === 'settings') {
            return <SettingsPage />;
        }
        if (activeNav === 'potd') {
            return <PotdPage mode="member"/>;
        }
        if (activeNav === 'potd-manage' && canManagePotd) {
            return <PotdPage mode="manage"/>;
        }
        if (activeNav === 'verify' && canManagePotd) {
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
    return (<ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <AppShell />
        </AuthProvider>
      </ThemeProvider>
      <Analytics />
    </ErrorBoundary>);
}
