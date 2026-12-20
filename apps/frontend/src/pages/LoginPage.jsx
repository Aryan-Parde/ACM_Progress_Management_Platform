import { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, Moon, ShieldCheck, Sun, TreePine } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../services/api';
// All four contributed equally: the order is shuffled on every visit, so no
// name is always first or last.
const DEVELOPERS = ['Aryan Parde', 'Garv Khatri', 'Netralochan Bhoi', 'Sahil Soni'];
function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}
// Christmas touch: on from 1 December to 6 January, then off by itself.
export function isChristmasSeason(today = new Date()) {
    const month = today.getMonth();
    return month === 11 || (month === 0 && today.getDate() <= 6);
}
const BULB_COLORS = ['#FF4D4F', '#22C55E', '#FFC53D', '#4DA3FF', '#F472B6'];
// Three swags of wire across the panel top; bulbs hang straight down from it.
const SWAGS = 3;
const SAG = 24; // how far each swag dips, in viewBox units (height 40)
const STRAND_HEIGHT = 52; // px
const BULBS = Array.from({ length: SWAGS }, (_, swag) => [0.18, 0.39, 0.61, 0.82].map((t) => ({
    x: (swag + t) / SWAGS,
    y: 3 + 2 * SAG * t * (1 - t),
}))).flat().map((b, i) => ({
    ...b,
    color: BULB_COLORS[i % BULB_COLORS.length],
    delay: `${-((i * 0.37) % 2.4).toFixed(2)}s`,
    duration: `${2.2 + (i % 3) * 0.5}s`,
}));
const WIRE_PATH = Array.from({ length: SWAGS }, (_, i) => `Q${(i + 0.5) * 100} ${3 + SAG} ${(i + 1) * 100} 3`).join(' ');
function ChristmasLights() {
    return (<div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10" style={{ height: STRAND_HEIGHT }}>
      <svg viewBox={`0 0 ${SWAGS * 100} 40`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <path d={`M0 3 ${WIRE_PATH}`} fill="none" stroke="#1F3326" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
        <path d={`M0 3 ${WIRE_PATH}`} fill="none" stroke="#4E6B57" strokeWidth="1" vectorEffect="non-scaling-stroke"/>
      </svg>
      {BULBS.map((b, i) => (<span key={i} className="xmas-bulb" style={{
                left: `${b.x * 100}%`,
                top: (b.y / 40) * STRAND_HEIGHT,
                '--bulb-color': b.color,
                animationDelay: b.delay,
                animationDuration: b.duration,
            }}/>))}
    </div>);
}
const FLAKE_COUNT = 40;
// Fixed pseudo-random layout so flakes don't jump around on re-render.
const FLAKES = Array.from({ length: FLAKE_COUNT }, (_, i) => {
    const r = (n) => ((Math.sin((i + 1) * n) * 10000) % 1 + 1) % 1;
    const size = 1.5 + r(12.9) * 2;
    return {
        left: `${r(78.2) * 100}%`,
        size,
        duration: 14 + r(39.4) * 10,
        delay: -r(93.7) * 24,
        drift: `${(r(17.3) - 0.5) * 50}px`,
        opacity: 0.25 + ((size - 1.5) / 2) * 0.35,
    };
});
function Snowfall() {
    // Covers the whole login page; clicks pass straight through to the form.
    return (<div aria-hidden="true" className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
      {FLAKES.map((f, i) => (<span key={i} className="xmas-flake" style={{
                left: f.left,
                width: f.size,
                height: f.size,
                animationDuration: `${f.duration}s`,
                animationDelay: `${f.delay}s`,
                '--flake-drift': f.drift,
                '--flake-opacity': f.opacity,
            }}/>))}
    </div>);
}
export function LoginPage() {
    const { login, acceptInvite } = useAuth();
    const { isDark, toggleTheme } = useTheme();
    const [developers] = useState(() => shuffled(DEVELOPERS));
    const [festive] = useState(() => isChristmasSeason());
    const [mode, setMode] = useState('login');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [inviteToken, setInviteToken] = useState('');
    const [name, setName] = useState('');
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
                if (password !== confirmPassword) {
                    setError('Passwords do not match.');
                    setSubmitting(false);
                    return;
                }
                await acceptInvite(inviteToken, password, name || undefined);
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
      {festive && <Snowfall/>}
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
          {festive && (<>
              <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 right-0 h-56 w-56 rounded-full bg-[#FF5630]/10 blur-3xl"/>
              <ChristmasLights/>
            </>)}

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
            <div className="flex flex-wrap gap-2">
            {festive && (<span className="inline-flex items-center gap-1.5 rounded-full border border-[#22C55E]/30 bg-[#22C55E]/10 px-3 py-1 text-[11px] font-semibold text-[#86EFAC]">
                <TreePine className="h-3.5 w-3.5"/>
                Merry Christmas from ACM
              </span>)}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#006FEE]/15 px-3 py-1 text-[11px] font-semibold text-[#60A5FA]">
              Club Progress &amp; Analytics
            </span>
            </div>
            <h1 className="text-2xl font-bold leading-tight text-white sm:text-3xl">
              Welcome back to ACM Ascent
            </h1>
            <p className="text-sm leading-relaxed text-[#919EAB]">
              Track daily POTD streaks, multi-platform ratings, contest attendance, and club leaderboards in one clean workspace.
            </p>
          </div>

          {/* Equal credit: same style for every name, in a random order each visit. */}
          <div className="relative border-t border-white/10 pt-4 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#637381]">
              Developed by
            </p>
            <p className="mt-1.5 text-xs font-semibold text-white">
              {developers.join(' · ')}
            </p>
            <p className="mt-1.5 text-[11px] text-[#919EAB]">Batch of 2029</p>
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
              <button type="button" onClick={() => { setMode('login'); setConfirmPassword(''); setShowPassword(false); setShowConfirmPassword(false); setError(null); setInfo(null); }} className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${mode === 'login'
            ? 'bg-white text-[#1C252E] shadow-xs'
            : 'text-[#637381] hover:text-[#1C252E]'}`}>
                Sign In
              </button>
              <button type="button" onClick={() => { setMode('invite'); setConfirmPassword(''); setShowPassword(false); setShowConfirmPassword(false); setError(null); setInfo(null); }} className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${mode === 'invite'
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
                </>)}

              {mode !== 'forgot' && (<div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1C252E]">
                  {mode === 'invite' ? 'Set Password' : 'Password'}
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#919EAB]"/>
                  <input type={showPassword ? 'text' : 'password'} required minLength={mode === 'invite' ? 6 : undefined} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-10 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-2.5 top-2 rounded-md p-1 text-[#919EAB] transition hover:text-[#1C252E]">
                    {showPassword ? <EyeOff className="h-4 w-4"/> : <Eye className="h-4 w-4"/>}
                  </button>
                </div>
              </div>)}

              {mode === 'invite' && (<div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1C252E]">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#919EAB]"/>
                  <input type={showConfirmPassword ? 'text' : 'password'} required minLength={6} placeholder="••••••••" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-10 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                  <button type="button" onClick={() => setShowConfirmPassword((v) => !v)} aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'} className="absolute right-2.5 top-2 rounded-md p-1 text-[#919EAB] transition hover:text-[#1C252E]">
                    {showConfirmPassword ? <EyeOff className="h-4 w-4"/> : <Eye className="h-4 w-4"/>}
                  </button>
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
          </div>
        </div>
      </div>
    </div>);
}
