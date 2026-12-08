import type { ReactNode } from 'react';
import { GlimpseCard } from './GlimpseCard';

interface StatCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: ReactNode;
  accent?: 'cyan' | 'emerald' | 'amber' | 'indigo' | 'rose';
  onClick?: () => void;
}

const ACCENT_MAP = {
  cyan: 'border-cyan-400/25 bg-gradient-to-br from-cyan-500/20 via-cyan-500/5 to-transparent text-cyan-300 shadow-[0_0_18px_-4px_rgba(34,211,238,0.28),inset_0_1px_0_rgba(255,255,255,0.12)]',
  emerald:
    'border-emerald-400/25 bg-gradient-to-br from-emerald-500/20 via-emerald-500/5 to-transparent text-emerald-300 shadow-[0_0_18px_-4px_rgba(52,211,153,0.28),inset_0_1px_0_rgba(255,255,255,0.12)]',
  amber:
    'border-amber-400/25 bg-gradient-to-br from-amber-500/20 via-amber-500/5 to-transparent text-amber-300 shadow-[0_0_18px_-4px_rgba(251,191,36,0.28),inset_0_1px_0_rgba(255,255,255,0.12)]',
  indigo:
    'border-indigo-400/25 bg-gradient-to-br from-indigo-500/20 via-indigo-500/5 to-transparent text-indigo-300 shadow-[0_0_18px_-4px_rgba(129,140,248,0.28),inset_0_1px_0_rgba(255,255,255,0.12)]',
  rose: 'border-rose-400/25 bg-gradient-to-br from-rose-500/20 via-rose-500/5 to-transparent text-rose-300 shadow-[0_0_18px_-4px_rgba(251,113,133,0.28),inset_0_1px_0_rgba(255,255,255,0.12)]',
};

export function StatCard({
  label,
  value,
  sublabel,
  icon,
  accent = 'cyan',
  onClick,
}: StatCardProps) {
  return (
    <GlimpseCard
      wrapperClassName="h-full"
      className={`h-full p-4 ${onClick ? 'cursor-pointer' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
            {label}
          </p>
          <p className="font-num mt-1.5 text-2xl font-bold tracking-tight text-zinc-100">
            {value}
          </p>
          {sublabel && (
            <p title={sublabel} className="mt-1 truncate text-xs text-zinc-400">
              {sublabel}
            </p>
          )}
        </div>
        {icon && (
          <div className={`shrink-0 rounded-xl border p-2.5 ${ACCENT_MAP[accent]}`}>
            {icon}
          </div>
        )}
      </div>
    </GlimpseCard>
  );
}
