import { useState } from 'react';
import { AlertCircle, BadgeCheck, ChevronDown, ExternalLink, LineChart, Plus } from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';
import { PlatformLogo } from './PlatformLogo';
import { PLATFORM_GROUPS, rowSyncState } from './PlatformHandlesPanel';
import { safeHttpUrl } from '../utils/safeUrl';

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
        <h2 className="text-base font-bold text-[#1C252E]">My Platforms</h2>
        <div className="flex items-center gap-3">
          <span className="font-num text-xs font-medium text-[#637381]">{linkedCount} linked</span>
          {onViewProgress && (<button type="button" onClick={onViewProgress} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-semibold text-[#1C252E] transition hover:border-[#006FEE]/40 hover:text-[#0052CC]">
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
                <button type="button" onClick={() => setCollapsed((c) => ({ ...c, [g.title]: !c[g.title] }))} aria-expanded={!isCollapsed} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-[#F4F6F8] px-3 py-2 text-left text-sm font-semibold text-[#1C252E] transition hover:bg-slate-200/70">
                  {GROUP_TITLES[g.title] ?? g.title}
                  <ChevronDown className={`h-4 w-4 text-[#637381] transition-transform ${isCollapsed ? '-rotate-90' : ''}`}/>
                </button>

                {!isCollapsed && (<ul className="mt-1.5 space-y-0.5">
                    {g.linked.length === 0 && (<li className="px-3 py-2 text-xs text-[#919EAB]">No platforms linked yet.</li>)}
                    {g.linked.map((p) => {
                        const handle = platforms[p.key].trim();
                        const sync = rowSyncState(p, handle, cpProfile, []);
                        const profileUrl = safeHttpUrl(p.prefix + encodeURIComponent(handle)) ?? undefined;
                        return (<li key={p.key}>
                          <a href={profileUrl} target="_blank" rel="noreferrer" title={`Open ${p.name} profile (${handle})`} className="group flex items-center gap-3 rounded-xl px-3 py-2 transition hover:bg-[#F4F6F8]">
                            <PlatformLogo platform={p} size="sm"/>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold text-[#1C252E] group-hover:text-[#0052CC]">
                                {p.name}
                              </span>
                              <span className="block truncate font-mono text-[11px] text-[#637381]">{handle}</span>
                            </span>
                            {sync.state === 'ok' ? (<BadgeCheck className="h-6 w-6 shrink-0 fill-[#006FEE] text-white" aria-label="Verified"/>) : (<span title={sync.note ?? ''}>
                                <AlertCircle className={`h-5 w-5 shrink-0 ${sync.state === 'error' ? 'text-[#FF5630]' : 'text-[#FFAB00]'}`}/>
                              </span>)}
                            <ExternalLink className="h-4 w-4 shrink-0 text-[#919EAB] transition group-hover:text-[#006FEE]"/>
                          </a>
                        </li>);
                    })}
                  </ul>)}
              </section>);
        })}
      </div>

      <button type="button" onClick={onAddPlatform} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-[#006FEE]/30 bg-[#006FEE]/10 px-3 py-2.5 text-sm font-semibold text-[#0052CC] transition hover:bg-[#006FEE]/18">
        <Plus className="h-4 w-4"/>
        Add Platform
      </button>
    </GlimpseCard>);
}
