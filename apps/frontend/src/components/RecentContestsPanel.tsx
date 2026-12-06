import { useEffect, useMemo, useState } from 'react';
import { Search, Trophy, X } from 'lucide-react';
import type { ContestRecord } from '@acm-codehub/shared';
import { GlimpseCard } from './GlimpseCard';

const PLATFORM_BADGE: Record<ContestRecord['platform'], string> = {
  LeetCode: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  Codeforces: 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300',
  CodeChef: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  ACM: 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300',
};

function ContestRow({ contest }: { contest: ContestRecord }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 text-xs">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${PLATFORM_BADGE[contest.platform]}`}
          >
            {contest.platform}
          </span>
          <p className="truncate font-semibold text-zinc-200">
            {contest.contestName}
          </p>
        </div>
        <p className="mt-1 text-zinc-500">
          <span className="font-num">{contest.date}</span> · Rank{' '}
          <span className="font-num">#{contest.rank ?? '—'}</span>
          {contest.problemsSolved > 0 ? (
            <>
              {' '}
              · <span className="font-num">{contest.problemsSolved}</span> solved
            </>
          ) : null}
        </p>
      </div>

      <div className="font-num shrink-0 text-right">
        <p className="font-semibold text-zinc-100">{contest.ratingAfter ?? '—'}</p>
        {contest.ratingDelta !== null && (
          <p
            className={
              contest.ratingDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }
          >
            {contest.ratingDelta >= 0
              ? `+${contest.ratingDelta}`
              : contest.ratingDelta}
          </p>
        )}
      </div>
    </div>
  );
}

export function RecentContestsPanel({ contests }: { contests: ContestRecord[] }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [platformFilter, setPlatformFilter] = useState<'ALL' | ContestRecord['platform']>('ALL');
  const [deltaFilter, setDeltaFilter] = useState<'all' | 'gain' | 'drop'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'best-rank'>('newest');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const sortedNewest = useMemo(
    () => [...contests].sort((a, b) => b.date.localeCompare(a.date)),
    [contests]
  );

  const latestThree = sortedNewest.slice(0, 3);

  const availablePlatforms = useMemo(() => {
    const set = new Set(contests.map((c) => c.platform));
    return (['LeetCode', 'Codeforces', 'CodeChef', 'ACM'] as const).filter((p) =>
      set.has(p)
    );
  }, [contests]);

  const filteredContests = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = contests.filter((c) => {
      if (platformFilter !== 'ALL' && c.platform !== platformFilter) return false;
      if (deltaFilter === 'gain' && (c.ratingDelta === null || c.ratingDelta < 0)) {
        return false;
      }
      if (deltaFilter === 'drop' && (c.ratingDelta === null || c.ratingDelta >= 0)) {
        return false;
      }
      if (
        q &&
        !c.contestName.toLowerCase().includes(q) &&
        !c.contestId.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === 'oldest') return a.date.localeCompare(b.date);
      if (sortBy === 'best-rank') {
        return (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER);
      }
      return b.date.localeCompare(a.date);
    });
  }, [contests, platformFilter, deltaFilter, sortBy, search]);

  const resetFilters = () => {
    setPlatformFilter('ALL');
    setDeltaFilter('all');
    setSortBy('newest');
    setSearch('');
  };

  return (
    <>
      <GlimpseCard delayMs={1100} className="p-5">
        <h2 className="mb-4 text-base font-semibold text-white">
          Recent Contests
        </h2>

        {latestThree.length === 0 ? (
          <p className="text-sm text-zinc-500">No contest history recorded.</p>
        ) : (
          <>
            <div className="space-y-2.5">
              {latestThree.map((c) => (
                <ContestRow key={c.id} contest={c} />
              ))}
            </div>

            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="mt-4 w-full rounded-lg bg-blue-600 py-2 text-center text-xs font-semibold text-white transition hover:bg-blue-500"
            >
              See More
            </button>
          </>
        )}
      </GlimpseCard>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="All Contest History"
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-zinc-800/80 bg-zinc-950/95 shadow-2xl backdrop-blur-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Window Header */}
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Trophy className="h-5 w-5 text-cyan-400" />
                <h3 className="text-base font-bold text-white">
                  All Contest History
                </h3>
                <span className="font-num rounded-full bg-zinc-800 px-2.5 py-0.5 text-[11px] text-zinc-300">
                  {filteredContests.length} / {contests.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 transition hover:border-zinc-700 hover:text-white"
                aria-label="Close contest history"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Filter Bar */}
            <div className="space-y-3 border-b border-zinc-800/80 bg-black/40 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPlatformFilter('ALL')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    platformFilter === 'ALL'
                      ? 'bg-cyan-500 font-semibold text-zinc-950'
                      : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  All Platforms
                </button>
                {availablePlatforms.map((platform) => (
                  <button
                    key={platform}
                    type="button"
                    onClick={() => setPlatformFilter(platform)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      platformFilter === platform
                        ? PLATFORM_BADGE[platform]
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    {platform}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search contest name or ID..."
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <select
                  value={deltaFilter}
                  onChange={(e) =>
                    setDeltaFilter(e.target.value as 'all' | 'gain' | 'drop')
                  }
                  aria-label="Filter by rating change"
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="all">All Rating Changes</option>
                  <option value="gain">Positive (+Δ)</option>
                  <option value="drop">Negative (-Δ)</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as 'newest' | 'oldest' | 'best-rank')
                  }
                  aria-label="Sort contests"
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="best-rank">Best Rank</option>
                </select>
              </div>
            </div>

            {/* Scrollable Contest List */}
            <div className="flex-1 space-y-2.5 overflow-y-auto p-5">
              {filteredContests.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-zinc-500">
                    No contests match your active filters.
                  </p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-3 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:border-cyan-500/40"
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                filteredContests.map((c) => <ContestRow key={c.id} contest={c} />)
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
