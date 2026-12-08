import type {
  KeyboardEventHandler,
  MouseEventHandler,
  ReactNode,
} from 'react';

interface GlimpseCardProps {
  children: ReactNode;
  className?: string;
  wrapperClassName?: string;
  delayMs?: number;
  role?: string;
  tabIndex?: number;
  onClick?: MouseEventHandler<HTMLDivElement>;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
}

export function GlimpseCard({
  children,
  className = 'p-5',
  wrapperClassName = '',
  delayMs = 0,
  role,
  tabIndex,
  onClick,
  onKeyDown,
}: GlimpseCardProps) {
  return (
    <div
      style={{ animationDelay: `${delayMs}ms` }}
      className={`animate-levitate relative min-w-0 ${wrapperClassName}`}
    >
      {/* Grounded levitation shadow */}
      <div
        aria-hidden="true"
        style={{ animationDelay: `${delayMs}ms` }}
        className="animate-levitate-shadow pointer-events-none absolute -bottom-3.5 left-8 right-8 h-5 rounded-full bg-black/85 blur-xl"
      />

      {/* Soft subtle side bulge depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-[1.5px] inset-y-4 rounded-[14px] bg-gradient-to-r from-white/[0.05] via-transparent to-white/[0.05] blur-[1px]"
      />

      {/* Floating Panel Body with Smooth Convex Side Shading */}
      <div
        role={role}
        tabIndex={tabIndex}
        onClick={onClick}
        onKeyDown={onKeyDown}
        className="relative h-full overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-950/90 backdrop-blur-xl shadow-[0_24px_56px_-14px_rgba(0,0,0,0.94),inset_14px_0_26px_-14px_rgba(255,255,255,0.05),inset_-14px_0_26px_-14px_rgba(255,255,255,0.05),inset_0_-8px_20px_-10px_rgba(0,0,0,0.75)] transition-transform duration-300 ease-out hover:scale-[1.01]"
      >
        {/* Smooth eased side-cushion shading (faded vertically at corners) */}
        <div
          aria-hidden="true"
          style={{
            background:
              'linear-gradient(90deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0.015) 3%, rgba(255,255,255,0.004) 7%, transparent 14%, transparent 86%, rgba(255,255,255,0.004) 93%, rgba(255,255,255,0.015) 97%, rgba(255,255,255,0.04) 100%)',
            maskImage:
              'linear-gradient(to bottom, transparent 4%, black 22%, black 78%, transparent 96%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, transparent 4%, black 22%, black 78%, transparent 96%)',
          }}
          className="pointer-events-none absolute inset-0"
        />

        <div className={`relative z-10 ${className}`}>{children}</div>
      </div>
    </div>
  );
}
