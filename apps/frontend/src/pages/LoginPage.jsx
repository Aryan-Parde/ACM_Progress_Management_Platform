import { useState } from 'react';
import { ChevronDown, KeyRound, Lock, Mail, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../services/api';
import { normalizeEnrollmentId, parseEnrollmentId } from '../utils/enrollment';
const QUICK_ACCESS_USERS = [
    { label: 'Aryan Parde', email: 'aryan@college.edu', role: '2nd Yr · Mentor' },
    { label: 'ACM Core', email: 'core@acm.college.edu', role: 'Platform Authority' },
    { label: 'Divyansh Sir', email: 'divyansh@acm.college.edu', role: '3rd Yr Mentor' },
    { label: 'Kush Hariani', email: 'kush.hariani@college.edu', role: '1st Yr Member' },
];
export function LoginPage() {
    const { login, acceptInvite } = useAuth();
    const { isDark, toggleTheme } = useTheme();
    const [mode, setMode] = useState('login');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [inviteToken, setInviteToken] = useState('');
    const [name, setName] = useState('');
    const [enrollmentId, setEnrollmentId] = useState('');
    const [showQuickAccess, setShowQuickAccess] = useState(false);
    const [error, setError] = useState(null);
    const [info, setInfo] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const handleSubmit = async (e) => {
        e.preventDefault();
        setError(null);
        setInfo(null);
        setSubmitting(true);
        try {
            if (mode === 'login') {
                await login(email, password);
            }
            else if (mode === 'invite') {
                const cleanedEnrollment = normalizeEnrollmentId(enrollmentId);
                if (cleanedEnrollment) {
                    const parsed = parseEnrollmentId(cleanedEnrollment);
                    if (!parsed.valid) {
                        setError(parsed.error);
                        setSubmitting(false);
                        return;
                    }
                }
                await acceptInvite(inviteToken, password, name || undefined, cleanedEnrollment || undefined);
            }
            else {
                const res = await apiRequest('/auth/forgot-password', {
                    method: 'POST',
                    body: JSON.stringify({ email }),
                });
                setInfo(res.message || 'Recovery request recorded. Ask ACM Core for a temporary password.');
            }
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Authentication failed');
        }
        finally {
            setSubmitting(false);
        }
    };
    return (<div className="relative flex min-h-screen items-center justify-center bg-[#F4F6F8] px-4 py-10 text-[#1C252E]">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className="fixed right-4 top-4 z-20 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#637381] shadow-xs transition hover:bg-[#F4F6F8] hover:text-[#1C252E]"
      >
        {isDark ? <Sun className="h-3.5 w-3.5 text-[#FFAB00]"/> : <Moon className="h-3.5 w-3.5 text-[#006FEE]"/>}
        <span>{isDark ? 'Light' : 'Dark'}</span>
      </button>
      <div className="grid w-full max-w-5xl items-stretch overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_0_2px_0_rgba(145,158,171,0.2),0_20px_48px_-8px_rgba(145,158,171,0.18)] lg:grid-cols-12">
        {/* Left Brand Panel (Dark Charcoal + Blue Accent matching Minimals hero) */}
        <div className="relative flex flex-col justify-between overflow-hidden bg-gradient-to-br from-[#141A21] via-[#1C252E] to-[#0B2545] p-8 text-white dark:from-[#050507] dark:via-[#0A0B0F] dark:to-[#071936] lg:col-span-5 lg:p-10">
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[#006FEE]/20 blur-3xl"/>
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 -left-16 h-64 w-64 rounded-full bg-[#00B8D9]/15 blur-3xl"/>

          <div className="relative flex items-center gap-3">
            <img src={`${import.meta.env.BASE_URL}acm-logo.png`} alt="ACM" className="h-10 w-10 object-contain drop-shadow-[0_0_10px_rgba(0,111,238,0.45)]"/>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#60A5FA]">
                ACM Ascent
              </p>
              <p className="text-[11px] text-[#919EAB]">
                Club Management Portal
              </p>
            </div>
          </div>

          <div className="relative my-auto py-8 space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#006FEE]/15 px-3 py-1 text-[11px] font-semibold text-[#60A5FA]">
              Club Progress &amp; Analytics
            </span>
            <h1 className="text-2xl font-bold leading-tight text-white sm:text-3xl">
              Welcome back to ACM Ascent
            </h1>
            <p className="text-sm leading-relaxed text-[#919EAB]">
              Track daily POTD streaks, multi-platform ratings, contest attendance, and club leaderboards in one clean workspace.
            </p>
          </div>
        </div>

        {/* Right Sign-in Form */}
        <div className="flex flex-col justify-center bg-white p-7 sm:p-10 lg:col-span-7">
          <div className="mx-auto w-full max-w-md space-y-6">
            <div>
              <h2 className="text-xl font-bold text-[#1C252E]">
                {mode === 'login'
                    ? 'Sign in to your account'
                    : mode === 'invite'
                        ? 'Activate your invitation'
                        : 'Reset your password'}
              </h2>
              <p className="mt-1 text-xs text-[#637381]">
                Use your college email address to access your ACM portal.
              </p>
            </div>

            <div className="flex gap-1.5 rounded-xl bg-[#F4F6F8] p-1">
              <button type="button" onClick={() => { setMode('login'); setError(null); setInfo(null); }} className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${mode === 'login'
            ? 'bg-white text-[#1C252E] shadow-xs'
            : 'text-[#637381] hover:text-[#1C252E]'}`}>
                Sign In
              </button>
              <button type="button" onClick={() => { setMode('invite'); setError(null); setInfo(null); }} className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${mode === 'invite'
            ? 'bg-white text-[#1C252E] shadow-xs'
            : 'text-[#637381] hover:text-[#1C252E]'}`}>
                Accept Invite
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode !== 'invite' ? (<div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1C252E]">
                    College Email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#919EAB]"/>
                    <input type="email" required placeholder="you@college.edu" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  </div>
                </div>) : (<>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#1C252E]">
                      Invitation Token
                    </label>
                    <input required value={inviteToken} onChange={(e) => setInviteToken(e.target.value)} placeholder="Paste invite token from ACM Core" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#1C252E]">
                      Full Name (optional)
                    </label>
                    <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-[#1C252E] focus:border-[#006FEE] focus:outline-none"/>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#1C252E]">
                      Enrollment ID (optional)
                    </label>
                    <input placeholder="BT25CSE027 (can also add after login)" value={enrollmentId} onChange={(e) => setEnrollmentId(e.target.value.toUpperCase())} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm uppercase text-[#1C252E] placeholder:normal-case placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  </div>
                </>)}

              {mode !== 'forgot' && (<div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1C252E]">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#919EAB]"/>
                  <input type="password" required placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                </div>
              </div>)}

              {error && (<div className="rounded-xl border border-rose-200 bg-[#FF5630]/10 px-3.5 py-2.5 text-xs font-medium text-[#B71D18]">
                  {error}
                </div>)}
              {info && (<div className="rounded-xl border border-blue-200 bg-[#006FEE]/10 px-3.5 py-2.5 text-xs font-medium text-[#0052CC]">
                  {info}
                </div>)}

              <button type="submit" disabled={submitting} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#006FEE] py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0052CC] disabled:opacity-50">
                <ShieldCheck className="h-4 w-4"/>
                {submitting
            ? 'Please wait...'
            : mode === 'login'
                ? 'Login'
                : mode === 'invite'
                    ? 'Activate Account'
                    : 'Request Password Reset'}
              </button>

              {(mode === 'login' || mode === 'forgot') && (<div className="flex items-center justify-end pt-0.5">
                  <button type="button" onClick={() => { setMode(mode === 'forgot' ? 'login' : 'forgot'); setError(null); setInfo(null); }} className="text-xs font-medium text-[#0052CC] transition hover:underline">
                    {mode === 'forgot' ? 'Back to Sign In' : 'Forgot password?'}
                  </button>
                </div>)}
            </form>

            {/* Quick Access button + collapsible presets */}
            <div className="border-t border-slate-200/80 pt-4">
              <button type="button" onClick={() => setShowQuickAccess((v) => !v)} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-[#F9FAFB] px-3.5 py-2.5 text-xs font-semibold text-[#1C252E] transition hover:bg-slate-100">
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-[#006FEE]"/>
                  Quick Access
                </span>
                <ChevronDown className={`h-3.5 w-3.5 text-[#637381] transition-transform ${showQuickAccess ? 'rotate-180' : ''}`}/>
              </button>

              {showQuickAccess && (<div className="mt-2.5 grid grid-cols-2 gap-2">
                  {QUICK_ACCESS_USERS.map((demo) => (<button key={demo.email} type="button" onClick={() => {
                    setMode('login');
                    setEmail(demo.email);
                    setPassword('CodeHub@123');
                    setShowQuickAccess(false);
                }} className="rounded-xl border border-slate-200 bg-white p-2.5 text-left transition hover:border-[#006FEE]/50 hover:bg-[#006FEE]/[0.04]">
                      <p className="text-xs font-semibold text-[#1C252E]">
                        {demo.label}
                      </p>
                      <p className="text-[10px] text-[#637381]">
                        {demo.role}
                      </p>
                    </button>))}
                </div>)}
            </div>
          </div>
        </div>
      </div>
    </div>);
}
