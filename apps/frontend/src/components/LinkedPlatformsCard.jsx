import { useState } from 'react';
import { AlertCircle, BadgeCheck, ChevronDown, ExternalLink, LineChart, Plus } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';
import { PlatformLogo } from './PlatformLogo';
import { PLATFORM_GROUPS, rowSyncState } from './PlatformHandlesPanel';

// Dashboard-friendly names for the groups defined on the Profiles page.
const GROUP_TITLES = {
    'Problem Solving': 'Problem Solving Stats',
    Development: 'Development Stats',
    'Machine Learning Platforms': 'Machine Learning Stats',
};
// Problem solving first, as it is the main focus of the dashboard.
const GROUP_ORDER = ['Problem Solving', 'Development', 'Machine Learning Platforms'];

/**
 * Linked coding profiles, grouped like the Profiles page. Each row opens the
 * member's profile on the original platform; "Add Platform" goes to My Profiles.
 */
export function LinkedPlatformsCard({ platforms, cpProfile, onAddPlatform, onViewProgress, delayMs = 0 }) {
    const [collapsed, setCollapsed] = useState({});
    const groups = GROUP_ORDER.map((title) => PLATFORM_GROUPS.find((g) => g.title === title))
        .filter(Boolean)
        .map((g) => ({
        ...g,
        linked: g.platforms.filter((p) => (platforms?.[p.key] ?? '').trim()),
    }));
    const linkedCount = groups.reduce((n, g) => n + g.linked.length, 0);
    return (<GlimpseCard delayMs={delayMs} wrapperClassName="h-full" className="h-full p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-white">My Platforms</h2>
        <div className="flex items-center gap-3">
          <span className="font-num text-xs text-zinc-500">{linkedCount} linked</span>
          {onViewProgress && (<button type="button" onClick={onViewProgress} className="inline-flex items-center gap-1 rounded-md border border-zinc-800 px-2 py-1 text-[11px] font-semibold text-zinc-300 transition hover:border-blue-500/50 hover:text-blue-300">
              <LineChart className="h-3.5 w-3.5"/>
              View progress
            </button>)}
        </div>
      </div>

      <div className="mt-3 space-y-3">
        {groups
            .filter((g) => g.linked.length > 0 || g.title === 'Problem Solving')
            .map((g) => {
            const isCollapsed = !!collapsed[g.title];
            return (<section key={g.title}>
                <button type="button" onClick={() => setCollapsed((c) => ({ ...c, [g.title]: !c[g.title] }))} aria-expanded={!isCollapsed} className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left text-sm font-semibold text-zinc-100 transition hover:border-zinc-700">
                  {GROUP_TITLES[g.title] ?? g.title}
                  <ChevronDown className={`h-4 w-4 text-zinc-400 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}/>
                </button>

                {!isCollapsed && (<ul className="mt-1.5 space-y-0.5">
                    {g.linked.length === 0 && (<li className="px-3 py-2 text-xs text-zinc-500">No platforms linked yet.</li>)}
                    {g.linked.map((p) => {
                        const handle = platforms[p.key].trim();
                        const sync = rowSyncState(p, handle, cpProfile, []);
                        return (<li key={p.key}>
                          <a href={p.prefix + handle} target="_blank" rel="noreferrer" title={`Open ${p.name} profile (${handle})`} className="group flex items-center gap-3 rounded-lg px-3 py-2 transition hover:bg-zinc-900">
                            <PlatformLogo platform={p} size="sm"/>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold text-zinc-100 group-hover:text-white">
                                {p.name}
                              </span>
                              <span className="block truncate font-mono text-[11px] text-zinc-500">{handle}</span>
                            </span>
                            {sync.state === 'ok' ? (<BadgeCheck className="h-6 w-6 shrink-0 fill-emerald-500 text-zinc-950" aria-label="Verified"/>) : (<span title={sync.note ?? ''}>
                                <AlertCircle className={`h-5 w-5 shrink-0 ${sync.state === 'error' ? 'text-rose-400' : 'text-amber-400'}`}/>
                              </span>)}
                            <ExternalLink className="h-4 w-4 shrink-0 text-zinc-500 transition group-hover:text-blue-300"/>
                          </a>
                        </li>);
                    })}
                  </ul>)}
              </section>);
        })}
      </div>

      <button type="button" onClick={onAddPlatform} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-blue-500/50 bg-blue-500/10 px-3 py-2 text-sm font-semibold text-blue-300 transition hover:bg-blue-500/20">
        <Plus className="h-4 w-4"/>
        Add Platform
      </button>
    </GlimpseCard>);
}
