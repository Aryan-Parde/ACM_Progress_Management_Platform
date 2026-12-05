import type { ReactNode } from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: ReactNode;
  accent?: 'cyan' | 'emerald' | 'amber' | 'indigo' | 'rose';
}

const ACCENT_MAP = {
  cyan: 'border-cyan-500/20 bg-cyan-500/5 text-cyan-400',
  emerald: 'border-emerald-500/20 bg-emerald-500/5 text-emerald-400',
  amber: 'border-amber-500/20 bg-amber-500/5 text-amber-400',
  indigo: 'border-indigo-500/20 bg-indigo-500/5 text-indigo-400',
  rose: 'border-rose-500/20 bg-rose-500/5 text-rose-400',
};

export function StatCard({
  label,
  value,
  sublabel,
  icon,
  accent = 'cyan',
}: StatCardProps) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-4 shadow-sm transition hover:border-zinc-700">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            {label}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-zinc-100">
            {value}
          </p>
          {sublabel && (
            <p className="mt-1 text-xs text-zinc-400">{sublabel}</p>
          )}
        </div>
        {icon && (
          <div className={`rounded-lg border p-2 ${ACCENT_MAP[accent]}`}>
            {icon}
          </div>
        )}
      </div>
    </div>
  );
}
