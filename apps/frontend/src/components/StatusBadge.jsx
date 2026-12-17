export function StatusBadge({ status }) {
    const styles = {
        Verified: 'border-emerald-200 bg-emerald-500/15 text-emerald-700',
        Submitted: 'border-sky-200 bg-[#00B8D9]/15 text-[#006C9C]',
        'Submitted Manually': 'border-violet-200 bg-[#8E33FF]/12 text-[#5119B7]',
        Late: 'border-amber-200 bg-[#FFAB00]/16 text-[#B76E00]',
        Rejected: 'border-rose-200 bg-[#FF5630]/15 text-[#B71D18]',
        'Not Started': 'border-slate-200 bg-slate-100 text-[#637381]',
        active: 'border-emerald-200 bg-emerald-500/15 text-emerald-700',
        inactive: 'border-rose-200 bg-[#FF5630]/15 text-[#B71D18]',
        invited: 'border-amber-200 bg-[#FFAB00]/16 text-[#B76E00]',
        published: 'border-emerald-200 bg-emerald-500/15 text-emerald-700',
        scheduled: 'border-violet-200 bg-[#8E33FF]/12 text-[#5119B7]',
        expired: 'border-amber-200 bg-[#FFAB00]/16 text-[#B76E00]',
        cancelled: 'border-rose-200 bg-[#FF5630]/15 text-[#B71D18]',
        Easy: 'border-emerald-200 bg-emerald-500/15 text-emerald-700',
        Medium: 'border-amber-200 bg-[#FFAB00]/16 text-[#B76E00]',
        Hard: 'border-rose-200 bg-[#FF5630]/15 text-[#B71D18]',
    };
    const numericRating = /^\d+$/.test(String(status)) ? Number(status) : null;
    const ratingStyle = numericRating !== null
        ? numericRating < 1200
            ? 'border-emerald-200 bg-emerald-500/15 text-emerald-700'
            : numericRating < 1600
                ? 'border-sky-200 bg-[#00B8D9]/15 text-[#006C9C]'
                : numericRating < 2000
                    ? 'border-amber-200 bg-[#FFAB00]/16 text-[#B76E00]'
                    : 'border-rose-200 bg-[#FF5630]/15 text-[#B71D18]'
        : null;
    return (<span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${ratingStyle ?? styles[status] ?? 'border-slate-200 bg-slate-100 text-[#637381]'}`}>
      {status}
    </span>);
}
