import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Lightbulb, Tag, X } from 'lucide-react';

interface PotdRevealControlsProps {
  hints?: string[];
  topics?: string[];
  className?: string;
}

/** Popup panel triggers for POTD Hints and Topic Tags (avoids inline card expansion). */
export function PotdRevealControls({
  hints = [],
  topics = [],
  className = '',
}: PotdRevealControlsProps) {
  const [activePanel, setActivePanel] = useState<'hints' | 'topics' | null>(
    null
  );
  const [expandedHints, setExpandedHints] = useState<Record<number, boolean>>(
    {}
  );

  useEffect(() => {
    if (!activePanel) {
      setExpandedHints({});
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePanel(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel]);

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() =>
            setActivePanel((prev) => (prev === 'hints' ? null : 'hints'))
          }
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            activePanel === 'hints'
              ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              : 'border-zinc-800 bg-zinc-950/90 text-zinc-300 hover:border-zinc-700 hover:text-amber-300'
          }`}
        >
          <Lightbulb className="h-3.5 w-3.5" />
          <span>Hints</span>
        </button>

        <button
          type="button"
          onClick={() =>
            setActivePanel((prev) => (prev === 'topics' ? null : 'topics'))
          }
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            activePanel === 'topics'
              ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
              : 'border-zinc-800 bg-zinc-950/90 text-zinc-300 hover:border-zinc-700 hover:text-cyan-300'
          }`}
        >
          <Tag className="h-3.5 w-3.5" />
          <span>Topic Tags</span>
        </button>
      </div>

      {activePanel &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setActivePanel(null)}
            role="dialog"
            aria-modal="true"
            aria-label={activePanel === 'hints' ? 'POTD Hints' : 'POTD Topic Tags'}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-zinc-800/90 bg-zinc-950/95 p-5 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.95)] backdrop-blur-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                <div className="flex items-center gap-2">
                  {activePanel === 'hints' ? (
                    <Lightbulb className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Tag className="h-4 w-4 text-cyan-400" />
                  )}
                  <h3 className="text-sm font-semibold text-white">
                    {activePanel === 'hints' ? 'Hints' : 'Topic Tags'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePanel(null)}
                  aria-label="Close panel"
                  className="rounded-lg border border-zinc-800 bg-zinc-950 p-1 text-zinc-400 transition hover:border-zinc-700 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4">
                {activePanel === 'hints' ? (
                  hints.length > 0 ? (
                    <div className="space-y-2">
                      {hints.map((h, i) => {
                        const isOpen = Boolean(expandedHints[i]);
                        return (
                          <div
                            key={i}
                            className="overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/50"
                          >
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() =>
                                setExpandedHints((prev) => ({
                                  ...prev,
                                  [i]: !prev[i],
                                }))
                              }
                              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-zinc-200 transition hover:bg-zinc-900/80 hover:text-amber-300"
                            >
                              <span className="inline-flex items-center gap-2">
                                <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
                                <span>
                                  Hint <span className="font-num">{i + 1}</span>
                                </span>
                              </span>
                              <ChevronDown
                                className={`h-4 w-4 text-zinc-400 transition-transform duration-200 ${
                                  isOpen ? 'rotate-180 text-amber-300' : ''
                                }`}
                              />
                            </button>
                            {isOpen && (
                              <div className="border-t border-zinc-800/70 px-3.5 py-2.5 text-xs leading-relaxed text-zinc-300">
                                {h}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-zinc-500">
                      No hints added for this POTD.
                    </p>
                  )
                ) : topics.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {topics.map((t) => (
                      <span
                        key={t}
                        className="rounded-md border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-xs text-zinc-200"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-zinc-500">
                    No topic tags added for this POTD.
                  </p>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
