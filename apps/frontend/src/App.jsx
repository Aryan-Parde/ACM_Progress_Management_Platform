import { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { LoginPage } from './pages/LoginPage';
import { MemberDashboardPage } from './pages/MemberDashboardPage';
import { PotdPage } from './pages/PotdPage';
import { ProgressAndProfilesPage } from './pages/ProgressAndProfilesPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { AchievementsPage, SettingsPage, } from './pages/AchievementsAndSettingsPage';
import { MentorDashboardPage } from './pages/MentorDashboardPage';
import { CoreDashboardPage } from './pages/CoreDashboardPage';
import { ContestAttendancePage } from './pages/ContestAttendancePage';
import { ContestCalendarPage } from './pages/ContestCalendarPage';
function AppShell() {
    const { user, loading } = useAuth();
    const [activeNav, setActiveNav] = useState('dashboard');
    if (loading) {
        return (<div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        Initializing ACM CodeHub...
      </div>);
    }
    if (!user) {
        return <LoginPage />;
    }
    const renderPage = () => {
        if (activeNav === 'contest-calendar') {
            return <ContestCalendarPage />;
        }
        if (activeNav === 'leaderboard' && user.role === 'core') {
            return <LeaderboardPage />;
        }
        if (activeNav === 'achievements') {
            return <AchievementsPage />;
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
            return <ProgressAndProfilesPage tab="progress"/>;
        }
        if (activeNav === 'profiles') {
            return <ProgressAndProfilesPage tab="profiles"/>;
        }
        if (user.role === 'mentor') {
            return (<MentorDashboardPage view={activeNav === 'my-members' ? 'mentees' : 'overview'}/>);
        }
        if (user.role === 'core') {
            if (activeNav === 'contest-attendance') {
                return <ContestAttendancePage />;
            }
            const coreTab = activeNav === 'members-admin' ||
                activeNav === 'mentors-admin' ||
                activeNav === 'club-analytics' ||
                activeNav === 'batches' ||
                activeNav === 'integrations' ||
                activeNav === 'audit-logs'
                ? activeNav
                : 'overview';
            return <CoreDashboardPage tab={coreTab}/>;
        }
        return <MemberDashboardPage onNavigate={setActiveNav}/>;
    };
    return (<DashboardLayout activeNav={activeNav} onNavigate={setActiveNav}>
      {renderPage()}
    </DashboardLayout>);
}
export default function App() {
    return (<AuthProvider>
      <AppShell />
    </AuthProvider>);
}
