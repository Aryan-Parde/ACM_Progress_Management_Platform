import { useState, type FormEvent } from 'react';
import { Lock, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const DEMO_USERS = [
  { label: 'Aryan Parde (2nd Yr · Mentor)', email: 'aryan@college.edu', role: 'Mentee of Divyansh · Mentors 1st Yr' },
  { label: 'ACM Core', email: 'core@acm.college.edu', role: 'Platform Authority' },
  { label: 'Divyansh Sir (3rd Yr Mentor)', email: 'divyansh@acm.college.edu', role: 'Mentors 2nd Yr Group' },
  { label: 'Kush Hariani (1st Yr Member)', email: 'kush.hariani@college.edu', role: 'Mentee of Aryan Parde' },
];

export function LoginPage() {
  const { login, acceptInvite } = useAuth();
  const [mode, setMode] = useState<'login' | 'invite'>('login');
  const [email, setEmail] = useState('aryan@college.edu');
  const [password, setPassword] = useState('CodeHub@123');
  const [inviteToken, setInviteToken] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 py-12">
      <div className="grid w-full max-w-4xl gap-8 rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-6 shadow-2xl backdrop-blur md:grid-cols-2 md:p-10">
        {/* Left info panel */}
        <div className="flex flex-col justify-between space-y-6">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              ACM Chapter Competitive Programming Hub
            </div>
            <h1 className="mt-4 text-3xl font-bold tracking-tight text-white">
              ACM CodeHub
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              Unified coding practice, daily POTD workflows, LeetCode &amp;
              Codeforces sync, mentor group analytics, and club leaderboards
              backed by Git-versioned JSON storage.
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Quick Demo Credentials (Password: CodeHub@123)
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEMO_USERS.map((demo) => (
                <button
                  key={demo.email}
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setEmail(demo.email);
                    setPassword('CodeHub@123');
                  }}
                  className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 text-left transition hover:border-cyan-500/40 hover:bg-zinc-900"
                >
                  <p className="text-xs font-semibold text-zinc-200">
                    {demo.label}
                  </p>
                  <p className="text-[11px] text-zinc-500">{demo.role}</p>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right form panel */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-6">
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
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none"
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
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-cyan-500 focus:outline-none"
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
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pl-9 pr-3 text-sm text-zinc-100 focus:border-cyan-500 focus:outline-none"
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
                  ? 'Sign in to CodeHub'
                  : 'Activate Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
