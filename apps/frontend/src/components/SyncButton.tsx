import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, X } from 'lucide-react';
import { apiRequest } from '../services/api';

export const SYNC_COOLDOWN_MS = 10 * 60 * 1000;
const POPUP_AUTO_HIDE_MS = 5000;

function lastSyncStorageKey(userId: string): string {
  return `acm_last_sync_at:${userId}`;
}

export function recordManualSyncTime(userId: string, ms = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(lastSyncStorageKey(userId), String(ms));
  } catch {
    // ignore storage errors
  }
}

function getLatestSyncMs(
  userId: string,
  lastSyncedAt?: string | null
): number | null {
  let latest: number | null = null;
  if (lastSyncedAt) {
    const parsed = Date.parse(lastSyncedAt);
    if (Number.isFinite(parsed)) latest = parsed;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(lastSyncStorageKey(userId));
      if (stored) {
        const parsedStored = Number(stored);
        if (
          Number.isFinite(parsedStored) &&
          (latest === null || parsedStored > latest)
        ) {
          latest = parsedStored;
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return latest;
}

function formatCountdown(remainingSec: number): string {
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface SyncResponse {
  success: boolean;
  errors: string[];
}

interface SyncButtonProps {
  userId: string;
  lastSyncedAt?: string | null;
  disabled?: boolean;
  onSyncComplete?: (res: SyncResponse) => Promise<void> | void;
  onSyncError?: (message: string) => void;
}

export function SyncButton({
  userId,
  lastSyncedAt,
  disabled = false,
  onSyncComplete,
  onSyncError,
}: SyncButtonProps) {
  const [syncing, setSyncing] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const hideTimerRef = useRef<number | null>(null);
  const [localLastSyncMs, setLocalLastSyncMs] = useState<number | null>(() =>
    getLatestSyncMs(userId, lastSyncedAt)
  );

  useEffect(() => {
    setLocalLastSyncMs(getLatestSyncMs(userId, lastSyncedAt));
  }, [userId, lastSyncedAt]);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => clearHideTimer, []);

  const remainingMs =
    localLastSyncMs !== null
      ? Math.max(0, localLastSyncMs + SYNC_COOLDOWN_MS - nowMs)
      : 0;
  const remainingSec = Math.ceil(remainingMs / 1000);

  // Tick every second only while the cooldown popup is visible
  useEffect(() => {
    if (!popupOpen || remainingMs <= 0) return;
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
    if (syncing || disabled) return;

    const latestMs = getLatestSyncMs(userId, lastSyncedAt);
    const currentNow = Date.now();
    if (
      latestMs !== null &&
      latestMs + SYNC_COOLDOWN_MS - currentNow > 0
    ) {
      setLocalLastSyncMs(latestMs);
      showCooldownPopup();
      return;
    }

    setSyncing(true);
    try {
      const res = await apiRequest<SyncResponse>(`/profiles/${userId}/sync`, {
        method: 'POST',
      });
      const now = Date.now();
      recordManualSyncTime(userId, now);
      setLocalLastSyncMs(now);
      setNowMs(now);
      setPopupOpen(false);
      await onSyncComplete?.(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      const cooldownMatch = msg.match(/wait\s+(\d+)m\s+(\d+)s/i);
      if (cooldownMatch) {
        const waitSec =
          Number(cooldownMatch[1]) * 60 + Number(cooldownMatch[2]);
        const now = Date.now();
        const inferredStart = now - (SYNC_COOLDOWN_MS - waitSec * 1000);
        recordManualSyncTime(userId, inferredStart);
        setLocalLastSyncMs(inferredStart);
        showCooldownPopup();
        return;
      }
      onSyncError?.(msg);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={syncing || disabled}
        className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {syncing ? 'Syncing...' : 'Sync'}
      </button>

      {popupOpen &&
        remainingSec > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            className="fixed right-5 top-20 z-50 flex w-80 items-start gap-3 rounded-xl border border-zinc-800/90 bg-zinc-950/95 p-3.5 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.95)] backdrop-blur-xl"
          >
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white">
                Sync Cooldown Active
              </p>
              <p className="mt-0.5 text-xs text-zinc-400">
                Please wait{' '}
                <span className="font-num font-semibold text-cyan-300">
                  {formatCountdown(remainingSec)}
                </span>{' '}
                before syncing again.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissPopup}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>,
          document.body
        )}
    </>
  );
}
