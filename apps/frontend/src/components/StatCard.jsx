import { GlimpseCard } from './GlimpseCard';
const ACCENT_MAP = {
    cyan: 'border-sky-200 bg-[#00B8D9]/12 text-[#006C9C]',
    emerald: 'border-blue-200 bg-[#006FEE]/12 text-[#0052CC]',
    blue: 'border-blue-200 bg-[#006FEE]/12 text-[#0052CC]',
    amber: 'border-amber-200 bg-[#FFAB00]/15 text-[#B76E00]',
    indigo: 'border-violet-200 bg-[#8E33FF]/12 text-[#5119B7]',
    rose: 'border-rose-200 bg-[#FF5630]/12 text-[#B71D18]',
};
export function StatCard({ label, value, sublabel, icon, accent = 'blue', onClick, }) {
    return (<GlimpseCard wrapperClassName="h-full" className={`h-full p-5 ${onClick ? 'cursor-pointer' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onClick();
                }
            }
            : undefined}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[#637381]">
            {label}
          </p>
          <p className="font-num mt-2 text-3xl font-bold tracking-tight text-[#1C252E]">
            {value}
          </p>
          {sublabel && (<p title={sublabel} className="mt-1.5 truncate text-xs text-[#637381]">
              {sublabel}
            </p>)}
        </div>
        {icon && (<div className={`shrink-0 rounded-xl border p-2.5 ${ACCENT_MAP[accent] ?? ACCENT_MAP.emerald}`}>
            {icon}
          </div>)}
      </div>
    </GlimpseCard>);
}
