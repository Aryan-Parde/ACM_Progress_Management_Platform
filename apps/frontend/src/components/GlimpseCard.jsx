export function GlimpseCard({ children, className = 'p-5', wrapperClassName = '', role, tabIndex, onClick, onKeyDown, }) {
    return (<div className={`relative min-w-0 ${wrapperClassName}`}>
      <div role={role} tabIndex={tabIndex} onClick={onClick} onKeyDown={onKeyDown} className="relative h-full overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_0_2px_0_rgba(145,158,171,0.2),0_12px_24px_-4px_rgba(145,158,171,0.12)] transition-shadow duration-200 ease-out hover:shadow-[0_0_2px_0_rgba(145,158,171,0.24),0_16px_32px_-4px_rgba(145,158,171,0.16)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.03),0_16px_32px_-8px_rgba(0,0,0,0.85)]">
        <div className={`relative z-10 ${className}`}>{children}</div>
      </div>
    </div>);
}
