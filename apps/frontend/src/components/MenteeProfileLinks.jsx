import { PlatformLogo } from './PlatformLogo';
import { PLATFORM_GROUPS } from './PlatformHandlesPanel';
import { safeHttpUrl } from '../utils/safeUrl';

const PLATFORMS = PLATFORM_GROUPS.flatMap((g) => g.platforms);
const names = (keys) => PLATFORMS.filter((p) => keys.includes(p.key)).map((p) => p.name).join(', ');

/** The profiles a mentee has linked, as links, with their sync state. */
export function MenteeProfileLinks({ platforms, needsSync = [], syncFailed = [], lastSyncedAt }) {
    const linked = PLATFORMS.filter((p) => (platforms?.[p.key] ?? '').trim());
    if (linked.length === 0)
        return <span className="text-xs text-[#919EAB]">No profiles linked</span>;
    const hasStats = linked.some((p) => p.profileKey);
    return (<div>
      <div className="flex flex-wrap gap-1.5">
        {linked.map((p) => {
            const handle = platforms[p.key].trim();
            const profileUrl = safeHttpUrl(p.prefix + encodeURIComponent(handle)) ?? undefined;
            return (<a key={p.key} href={profileUrl} target="_blank" rel="noreferrer" title={`${p.name}: ${handle}`} aria-label={`${p.name} profile: ${handle}`}>
              <PlatformLogo platform={p} size="sm"/>
            </a>);
        })}
      </div>
      {needsSync.length > 0 && <p className="mt-1 text-[11px] font-medium text-[#B76E00]">Not synced yet: {names(needsSync)}</p>}
      {syncFailed.length > 0 && <p className="mt-1 text-[11px] font-medium text-[#B71D18]">Last sync failed: {names(syncFailed)}</p>}
      {hasStats && needsSync.length === 0 && syncFailed.length === 0 && lastSyncedAt && (<p className="mt-1 text-[11px] text-[#919EAB]">
          Synced {new Date(lastSyncedAt).toLocaleString()}
        </p>)}
    </div>);
}
