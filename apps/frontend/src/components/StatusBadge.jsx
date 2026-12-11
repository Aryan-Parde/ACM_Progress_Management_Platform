export function StatusBadge({ status }) {
    const styles = {
        Verified: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
        Submitted: 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300',
        'Submitted Manually': 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300',
        Late: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
        Rejected: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
        'Not Started': 'border-zinc-700 bg-zinc-800/70 text-zinc-400',
        active: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
        inactive: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
        invited: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
        published: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
        scheduled: 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300',
        expired: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
        cancelled: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
        Easy: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
        Medium: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
        Hard: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
    };
    const numericRating = /^\d+$/.test(String(status)) ? Number(status) : null;
    const ratingStyle = numericRating !== null
        ? numericRating < 1200
            ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
            : numericRating < 1600
                ? 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300'
                : numericRating < 2000
                    ? 'border-amber-500/30 bg-amber-500/15 text-amber-300'
                    : 'border-rose-500/30 bg-rose-500/15 text-rose-300'
        : null;
    return (<span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${ratingStyle ?? styles[status] ?? 'border-zinc-700 bg-zinc-800 text-zinc-300'}`}>
      {status}
    </span>);
}
