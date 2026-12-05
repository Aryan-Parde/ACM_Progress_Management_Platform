interface ActivityHeatmapProps {
  calendar: Record<string, number>;
}

export function ActivityHeatmap({ calendar }: ActivityHeatmapProps) {
  // Show last 42 days (6 weeks) ending 2026-12-05
  const anchor = new Date('2026-12-05T00:00:00Z');
  const days: Array<{ date: string; count: number }> = [];
  for (let i = 41; i >= 0; i--) {
    const d = new Date(anchor.getTime() - i * 86400_000);
    const key = d.toISOString().slice(0, 10);
    days.push({ date: key, count: calendar[key] ?? 0 });
  }

  const colorFor = (count: number) => {
    if (count === 0) return 'bg-zinc-800/80 border-zinc-800';
    if (count <= 2) return 'bg-emerald-900/70 border-emerald-700/60';
    if (count <= 4) return 'bg-emerald-600/80 border-emerald-500/60';
    return 'bg-emerald-400 border-emerald-300';
  };

  return (
    <div>
      <div className="grid grid-cols-14 gap-1.5 sm:grid-cols-21">
        {days.map((d) => (
          <div
            key={d.date}
            title={`${d.date}: ${d.count} submissions`}
            className={`h-4 w-4 rounded-sm border transition ${colorFor(d.count)}`}
          />
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
        <span>42-day coding activity</span>
        <div className="flex items-center gap-1">
          <span>Less</span>
          <span className="h-3 w-3 rounded-sm bg-zinc-800/80" />
          <span className="h-3 w-3 rounded-sm bg-emerald-900/70" />
          <span className="h-3 w-3 rounded-sm bg-emerald-600/80" />
          <span className="h-3 w-3 rounded-sm bg-emerald-400" />
          <span>More</span>
        </div>
      </div>
    </div>
  );
}
