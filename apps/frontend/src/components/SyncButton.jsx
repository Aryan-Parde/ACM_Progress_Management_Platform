import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, X } from 'lucide-react';
import { apiRequest } from '../services/api';
export const SYNC_COOLDOWN_MS = 10 * 60 * 1000;
const POPUP_AUTO_HIDE_MS = 5000;
function lastSyncStorageKey(userId) {
    return `acm_last_sync_click_at:${userId}`;
}
function recordManualSyncClick(userId, ms = Date.now()) {
    if (typeof window === 'undefined')
        return;
    try {
        window.localStorage.setItem(lastSyncStorageKey(userId), String(ms));
    }
    catch {
        // ignore storage errors
    }
}
function getLastSyncClickMs(userId) {
    if (typeof window === 'undefined')
        return null;
    try {
        const stored = window.localStorage.getItem(lastSyncStorageKey(userId));
        if (!stored)
            return null;
        const parsed = Number(stored);
        return Number.isFinite(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
function formatCountdown(remainingSec) {
    const mins = Math.floor(remainingSec / 60);
    const secs = remainingSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
export function SyncButton({ userId, disabled = false, onSyncComplete, onSyncError, }) {
    const [syncing, setSyncing] = useState(false);
    const [popupOpen, setPopupOpen] = useState(false);
    const [nowMs, setNowMs] = useState(() => Date.now());
    const hideTimerRef = useRef(null);
    const [localLastSyncMs, setLocalLastSyncMs] = useState(() => getLastSyncClickMs(userId));
    useEffect(() => {
        setLocalLastSyncMs(getLastSyncClickMs(userId));
    }, [userId]);
    const clearHideTimer = () => {
        if (hideTimerRef.current !== null) {
            window.clearTimeout(hideTimerRef.current);
            hideTimerRef.current = null;
        }
    };
    useEffect(() => clearHideTimer, []);
    const remainingMs = localLastSyncMs !== null
        ? Math.max(0, localLastSyncMs + SYNC_COOLDOWN_MS - nowMs)
        : 0;
    const remainingSec = Math.ceil(remainingMs / 1000);
    // Tick every second only while the cooldown popup is visible
    useEffect(() => {
        if (!popupOpen || remainingMs <= 0)
            return;
        const id = window.setInterval(() => {
            setNowMs(Date.now());
        }, 1000);
        return () => window.clearInterval(id);
    }, [popupOpen, remainingMs > 0]);
    useEffect(() => {
        if (popupOpen && remainingSec <= 0) {
            clearHideTimer();
            setPopupOpen(false);
        }
    }, [popupOpen, remainingSec]);
    const dismissPopup = () => {
        clearHideTimer();
        setPopupOpen(false);
    };
    const showCooldownPopup = () => {
        clearHideTimer();
        setNowMs(Date.now());
        setPopupOpen(true);
        hideTimerRef.current = window.setTimeout(() => {
            hideTimerRef.current = null;
            setPopupOpen(false);
        }, POPUP_AUTO_HIDE_MS);
    };
    const handleClick = async () => {
        if (syncing || disabled)
            return;
        const latestMs = getLastSyncClickMs(userId);
        const currentNow = Date.now();
        if (latestMs !== null &&
            latestMs + SYNC_COOLDOWN_MS - currentNow > 0) {
            setLocalLastSyncMs(latestMs);
            showCooldownPopup();
            return;
        }
        setSyncing(true);
        try {
            const res = await apiRequest(`/profiles/${userId}/sync`, {
                method: 'POST',
            });
            const now = Date.now();
            recordManualSyncClick(userId, now);
            setLocalLastSyncMs(now);
            setNowMs(now);
            setPopupOpen(false);
            await onSyncComplete?.(res);
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : 'Sync failed';
            const cooldownMatch = msg.match(/wait\s+(\d+)m\s+(\d+)s/i);
            if (cooldownMatch) {
                const waitSec = Number(cooldownMatch[1]) * 60 + Number(cooldownMatch[2]);
                const now = Date.now();
                const inferredStart = now - (SYNC_COOLDOWN_MS - waitSec * 1000);
                recordManualSyncClick(userId, inferredStart);
                setLocalLastSyncMs(inferredStart);
                showCooldownPopup();
                return;
            }
            onSyncError?.(msg);
        }
        finally {
            setSyncing(false);
        }
    };
    return (<>
      <button type="button" onClick={() => void handleClick()} disabled={syncing || disabled} className="rounded-lg bg-[#006FEE] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#0052CC] disabled:cursor-not-allowed disabled:opacity-50">
        {syncing ? 'Syncing...' : 'Sync'}
      </button>

      {popupOpen &&
            remainingSec > 0 &&
            typeof document !== 'undefined' &&
            createPortal(<div role="status" aria-live="polite" className="fixed right-5 top-20 z-50 flex w-80 items-start gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-[0_0_2px_0_rgba(145,158,171,0.24),0_20px_40px_-4px_rgba(145,158,171,0.24)]">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#006FEE]"/>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#1C252E]">
                Sync Cooldown Active
              </p>
              <p className="mt-0.5 text-xs text-[#637381]">
                Please wait{' '}
                <span className="font-num font-semibold text-[#0052CC]">
                  {formatCountdown(remainingSec)}
                </span>{' '}
                before syncing again.
              </p>
            </div>
            <button type="button" onClick={dismissPopup} aria-label="Dismiss notification" className="rounded p-0.5 text-[#919EAB] transition hover:bg-slate-100 hover:text-[#1C252E]">
              <X className="h-3.5 w-3.5"/>
            </button>
          </div>, document.body)}
    </>);
}
