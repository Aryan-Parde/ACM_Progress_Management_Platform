import { useState, type FormEvent, type MouseEvent } from 'react';
import { ChevronDown, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { HangingAcmLogo } from '../components/HangingAcmLogo';

const QUICK_ACCESS_USERS = [
  { label: 'Aryan Parde', email: 'aryan@college.edu', role: '2nd Yr · Mentor' },
  { label: 'ACM Core', email: 'core@acm.college.edu', role: 'Platform Authority' },
  { label: 'Divyansh Sir', email: 'divyansh@acm.college.edu', role: '3rd Yr Mentor' },
  { label: 'Kush Hariani', email: 'kush.hariani@college.edu', role: '1st Yr Member' },
];

export function LoginPage() {
  const { login, acceptInvite } = useAuth();
  const [mode, setMode] = useState<'login' | 'invite'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [name, setName] = useState('');
  const [showQuickAccess, setShowQuickAccess] = useState(false);
  const [lampOn, setLampOn] = useState(false);
  const [panelRevealed, setPanelRevealed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [tilt, setTilt] = useState({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 50,
    hovering: false,
  });

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    const ry = (x - 0.5) * 8;
    const rx = (0.5 - y) * 8;
    setTilt({
      rx,
      ry,
      gx: x * 100,
      gy: y * 100,
      hovering: true,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, hovering: false });
  };

  const handleToggleLamp = () => {
    setLampOn((prev) => {
      const next = !prev;
      if (next) {
        setPanelRevealed(true);
      }
      return next;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await acceptInvite(inviteToken, password, name || undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-zinc-950 px-4 py-10">
      {/* Two imaginary halves: Left Logo Stage with Dual Spotlights | Right 3D Floating Login Panel */}
      <div className="relative z-10 grid w-full max-w-6xl items-center gap-10 lg:grid-cols-2 lg:gap-12">
        {/* Left Portion: Two Spotlights + Interactive Hanging ACM Logo */}
        <div
          className={`flex flex-col items-center justify-center transition-colors duration-1000 lg:border-r lg:pr-8 ${
            panelRevealed ? 'lg:border-white/[0.06]' : 'lg:border-transparent'
          }`}
        >
          <HangingAcmLogo
            lampOn={lampOn}
            onToggleLamp={handleToggleLamp}
          />
        </div>

        {/* Right Portion: 3D Floating Login Panel (starts invisible, reveals permanently on first light-on) */}
        <div
          aria-hidden={!panelRevealed}
          className={`mx-auto w-full max-w-md [perspective:1400px] transition-all duration-1000 ease-out ${
            panelRevealed
              ? 'translate-y-0 scale-100 opacity-100'
              : 'pointer-events-none translate-y-4 scale-95 opacity-0'
          }`}
          onMouseMove={panelRevealed ? handleMouseMove : undefined}
          onMouseLeave={panelRevealed ? handleMouseLeave : undefined}
        >
          <div className="animate-float-3d relative">
            {/* Grounded floating shadow beneath panel */}
            <div
              aria-hidden="true"
              className="animate-shadow-3d pointer-events-none absolute -bottom-10 left-8 right-8 h-12 rounded-full bg-black/90 blur-2xl"
            />
            <div
              aria-hidden="true"
              className="animate-shadow-3d pointer-events-none absolute -bottom-8 left-14 right-14 h-10 rounded-full bg-cyan-500/20 blur-3xl"
            />

            <div
              style={{
                transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                transformStyle: 'preserve-3d',
              }}
              className={`relative w-full space-y-5 rounded-2xl border border-white/15 bg-zinc-900/70 p-7 backdrop-blur-2xl sm:p-8 shadow-[0_35px_90px_-15px_rgba(0,0,0,0.95),0_0_55px_-18px_rgba(34,211,238,0.22),inset_0_1px_0_0_rgba(255,255,255,0.18)] ${
                tilt.hovering
                  ? 'transition-transform duration-150 ease-out'
                  : 'transition-transform duration-500 ease-out'
              }`}
            >
              {/* Dynamic whitish specular glass sheen following cursor */}
              <div
                aria-hidden="true"
                style={{
                  background: `radial-gradient(460px circle at ${tilt.gx}% ${tilt.gy}%, rgba(255, 255, 255, 0.2), rgba(224, 242, 254, 0.08) 35%, transparent 55%)`,
                }}
                className="pointer-events-none absolute inset-0 rounded-2xl"
              />
              {/* Top glass rim highlight */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/45 to-transparent"
              />

              {/* Compact Header */}
              <div
                style={{ transform: 'translateZ(20px)' }}
                className="relative flex items-center justify-center gap-2.5"
              >
                <img
                  src={`${import.meta.env.BASE_URL}acm-logo.png`}
                  alt="ACM"
                  className="h-8 w-8 object-contain"
                />
                <h1 className="relative text-xl font-bold tracking-wider uppercase">
                  <span className="text-zinc-400/80">MANAGEMENT SYSTEM</span>
                  <span
                    aria-hidden="true"
                    className="animate-light-flow pointer-events-none absolute inset-0 bg-clip-text text-transparent drop-shadow-[0_0_10px_rgba(103,232,249,0.75)]"
                  >
                    MANAGEMENT SYSTEM
                  </span>
                </h1>
              </div>

              {/* Form card with light rotating blue-shades fluorescent glow */}
              <div
                style={{ transform: 'translateZ(28px)', transformStyle: 'preserve-3d' }}
                className="relative"
              >
                {/* Light diffused rotating outer halo in shades of blue */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-1.5 flex items-center justify-center overflow-hidden rounded-2xl opacity-25 blur-md"
                >
                  <div className="aspect-square w-[190%] shrink-0 animate-[spin_7s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0deg,rgba(147,197,253,0.45)_55deg,rgba(56,189,248,0.55)_115deg,rgba(103,232,249,0.5)_165deg,transparent_225deg,rgba(37,99,235,0.35)_285deg,rgba(96,165,250,0.45)_330deg,transparent_360deg)]" />
                </div>

                {/* Thin light rotating blue-shades rim around inner black box */}
                <div className="relative overflow-hidden rounded-xl p-[1.5px] shadow-[0_0_18px_rgba(56,189,248,0.12),0_20px_50px_-12px_rgba(0,0,0,0.9)]">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  >
                    <div className="aspect-square w-[190%] shrink-0 animate-[spin_7s_linear_infinite] bg-[conic-gradient(from_0deg,rgba(56,189,248,0.06)_0deg,rgba(191,219,254,0.48)_50deg,rgba(56,189,248,0.58)_105deg,rgba(34,211,238,0.52)_155deg,rgba(56,189,248,0.06)_215deg,rgba(29,78,216,0.36)_275deg,rgba(96,165,250,0.48)_325deg,rgba(56,189,248,0.06)_360deg)]" />
                  </div>
                  <div className="relative rounded-[10.5px] bg-zinc-950/92 p-6 shadow-[inset_0_0_12px_rgba(56,189,248,0.06),inset_0_1px_0_0_rgba(224,242,254,0.12)]">
                <div className="mb-5 flex gap-2 rounded-lg bg-zinc-900 p-1">
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className={`flex-1 rounded-md py-1.5 text-xs font-medium transition ${
                      mode === 'login'
                        ? 'bg-cyan-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('invite')}
                    className={`flex-1 rounded-md py-1.5 text-xs font-medium transition ${
                      mode === 'invite'
                        ? 'bg-cyan-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Accept Invite
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4">
                  {mode === 'login' ? (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                        College Email
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                        <input
                          type="email"
                          required
                          placeholder="you@college.edu"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-600 focus:border-cyan-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                          Invitation Token
                        </label>
                        <input
                          required
                          value={inviteToken}
                          onChange={(e) => setInviteToken(e.target.value)}
                          placeholder="Paste invite token from ACM Core"
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 placeholder-zinc-600 focus:border-cyan-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                          Full Name (optional)
                        </label>
                        <input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                      <input
                        type="password"
                        required
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-600 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  {error && (
                    <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-cyan-400 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {submitting
                      ? 'Authenticating...'
                      : mode === 'login'
                        ? 'Login'
                        : 'Activate Account'}
                  </button>
                </form>

                {/* Quick Access button + collapsible presets */}
                <div className="mt-4 border-t border-zinc-800/80 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowQuickAccess((v) => !v)}
                    className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-white/20 hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-cyan-400" />
                      Quick Access
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${
                        showQuickAccess ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {showQuickAccess && (
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      {QUICK_ACCESS_USERS.map((demo) => (
                        <button
                          key={demo.email}
                          type="button"
                          onClick={() => {
                            setMode('login');
                            setEmail(demo.email);
                            setPassword('CodeHub@123');
                            setShowQuickAccess(false);
                          }}
                          className="rounded-lg border border-zinc-800 bg-zinc-900/90 p-2 text-left transition hover:border-cyan-400/50 hover:bg-zinc-800"
                        >
                          <p className="text-xs font-semibold text-zinc-100">
                            {demo.label}
                          </p>
                          <p className="text-[10px] text-zinc-400">
                            {demo.role}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
