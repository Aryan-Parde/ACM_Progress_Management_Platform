import { useEffect, useMemo, useState } from 'react';
import { Search, Trophy, X } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';
const PLATFORM_BADGE = {
    LeetCode: 'border-amber-200 bg-[#FFAB00]/15 text-[#B76E00]',
    Codeforces: 'border-sky-200 bg-[#00B8D9]/15 text-[#006C9C]',
    CodeChef: 'border-blue-200 bg-[#006FEE]/15 text-[#0052CC]',
    ACM: 'border-violet-200 bg-[#8E33FF]/12 text-[#5119B7]',
};
function ContestRow({ contest }) {
    return (<div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-[#F9FAFB] px-3.5 py-2.5 text-xs">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${PLATFORM_BADGE[contest.platform]}`}>
            {contest.platform}
          </span>
          <p className="truncate font-semibold text-[#1C252E]">
            {contest.contestName}
          </p>
        </div>
        <p className="mt-1 text-[#637381]">
          <span className="font-num">{contest.date}</span> · Rank{' '}
          <span className="font-num">#{contest.rank ?? '—'}</span>
          {contest.problemsSolved > 0 ? (<>
              {' '}
              · <span className="font-num">{contest.problemsSolved}</span> solved
            </>) : null}
        </p>
      </div>

      <div className="font-num shrink-0 text-right">
        <p className="font-bold text-[#1C252E]">{contest.ratingAfter ?? '—'}</p>
        {contest.ratingDelta !== null && (<p className={`font-semibold ${contest.ratingDelta >= 0 ? 'text-[#0052CC]' : 'text-[#B71D18]'}`}>
            {contest.ratingDelta >= 0
                ? `+${contest.ratingDelta}`
                : contest.ratingDelta}
          </p>)}
      </div>
    </div>);
}
export function RecentContestsPanel({ contests }) {
    const [modalOpen, setModalOpen] = useState(false);
    const [platformFilter, setPlatformFilter] = useState('ALL');
    const [deltaFilter, setDeltaFilter] = useState('all');
    const [sortBy, setSortBy] = useState('newest');
    const [search, setSearch] = useState('');
    useEffect(() => {
        if (!modalOpen)
            return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape')
                setModalOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [modalOpen]);
    const sortedNewest = useMemo(() => [...contests].sort((a, b) => b.date.localeCompare(a.date)), [contests]);
    const latestThree = sortedNewest.slice(0, 3);
    const availablePlatforms = useMemo(() => {
        const set = new Set(contests.map((c) => c.platform));
        return ['LeetCode', 'Codeforces', 'CodeChef', 'ACM'].filter((p) => set.has(p));
    }, [contests]);
    const filteredContests = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = contests.filter((c) => {
            if (platformFilter !== 'ALL' && c.platform !== platformFilter)
                return false;
            if (deltaFilter === 'gain' && (c.ratingDelta === null || c.ratingDelta < 0)) {
                return false;
            }
            if (deltaFilter === 'drop' && (c.ratingDelta === null || c.ratingDelta >= 0)) {
                return false;
            }
            if (q &&
                !c.contestName.toLowerCase().includes(q) &&
                !c.contestId.toLowerCase().includes(q)) {
                return false;
            }
            return true;
        });
        return list.sort((a, b) => {
            if (sortBy === 'oldest')
                return a.date.localeCompare(b.date);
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
    return (<>
      <GlimpseCard delayMs={1100} className="p-5">
        <h2 className="mb-4 text-base font-bold text-[#1C252E]">
          Recent Contests
        </h2>

        {latestThree.length === 0 ? (<p className="text-sm text-[#919EAB]">No contest history recorded.</p>) : (<>
            <div className="space-y-2.5">
              {latestThree.map((c) => (<ContestRow key={c.id} contest={c}/>))}
            </div>

            <button type="button" onClick={() => setModalOpen(true)} className="mt-4 w-full rounded-xl bg-[#006FEE] py-2.5 text-center text-xs font-semibold text-white shadow-xs transition hover:bg-[#0052CC]">
              See More
            </button>
          </>)}
      </GlimpseCard>

      {modalOpen && (<div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C252E]/45 p-4 backdrop-blur-xs" onClick={() => setModalOpen(false)} role="dialog" aria-modal="true" aria-label="All Contest History">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-[0_0_2px_0_rgba(145,158,171,0.24),0_20px_40px_-4px_rgba(145,158,171,0.24)]" onClick={(e) => e.stopPropagation()}>
            {/* Window Header */}
            <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <Trophy className="h-5 w-5 text-[#006FEE]"/>
                <h3 className="text-base font-bold text-[#1C252E]">
                  All Contest History
                </h3>
                <span className="font-num rounded-full bg-[#F4F6F8] px-2.5 py-0.5 text-[11px] font-semibold text-[#637381]">
                  {filteredContests.length} / {contests.length}
                </span>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-200 bg-[#F9FAFB] p-1.5 text-[#637381] transition hover:bg-slate-100 hover:text-[#1C252E]" aria-label="Close contest history">
                <X className="h-4 w-4"/>
              </button>
            </div>

            {/* Filter Bar */}
            <div className="space-y-3 border-b border-slate-200/80 bg-[#F9FAFB] px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setPlatformFilter('ALL')} className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${platformFilter === 'ALL'
                ? 'bg-[#1C252E] text-white'
                : 'border border-slate-200 bg-white text-[#637381] hover:text-[#1C252E]'}`}>
                  All Platforms
                </button>
                {availablePlatforms.map((platform) => (<button key={platform} type="button" onClick={() => setPlatformFilter(platform)} className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${platformFilter === platform
                    ? PLATFORM_BADGE[platform]
                    : 'border-slate-200 bg-white text-[#637381] hover:text-[#1C252E]'}`}>
                    {platform}
                  </button>))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#919EAB]"/>
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search contest name or ID..." className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
                </div>

                <select value={deltaFilter} onChange={(e) => setDeltaFilter(e.target.value)} aria-label="Filter by rating change" className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                  <option value="all">All Rating Changes</option>
                  <option value="gain">Positive (+Δ)</option>
                  <option value="drop">Negative (-Δ)</option>
                </select>

                <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort contests" className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C252E] focus:border-[#006FEE] focus:outline-none">
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="best-rank">Best Rank</option>
                </select>
              </div>
            </div>

            {/* Scrollable Contest List */}
            <div className="flex-1 space-y-2.5 overflow-y-auto p-5">
              {filteredContests.length === 0 ? (<div className="py-10 text-center">
                  <p className="text-sm text-[#919EAB]">
                    No contests match your active filters.
                  </p>
                  <button type="button" onClick={resetFilters} className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#006FEE] hover:border-[#006FEE]/40">
                    Clear filters
                  </button>
                </div>) : (filteredContests.map((c) => <ContestRow key={c.id} contest={c}/>))}
            </div>
          </div>
        </div>)}
    </>);
}
