import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Lightbulb, Tag, X } from 'lucide-react';
/** Popup panel triggers for POTD Hints and Topic Tags (avoids inline card expansion). */
export function PotdRevealControls({ hints = [], topics = [], className = '', }) {
    const [activePanel, setActivePanel] = useState(null);
    const [expandedHints, setExpandedHints] = useState({});
    useEffect(() => {
        if (!activePanel) {
            setExpandedHints({});
            return;
        }
        const onKeyDown = (e) => {
            if (e.key === 'Escape')
                setActivePanel(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activePanel]);
    return (<div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setActivePanel((prev) => (prev === 'hints' ? null : 'hints'))} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${activePanel === 'hints'
            ? 'border-amber-200 bg-[#FFAB00]/15 text-[#B76E00]'
            : 'border-slate-200 bg-[#F9FAFB] text-[#637381] hover:border-amber-200 hover:text-[#B76E00]'}`}>
          <Lightbulb className="h-3.5 w-3.5"/>
          <span>Hints</span>
        </button>

        <button type="button" onClick={() => setActivePanel((prev) => (prev === 'topics' ? null : 'topics'))} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${activePanel === 'topics'
            ? 'border-blue-200 bg-[#006FEE]/15 text-[#0052CC]'
            : 'border-slate-200 bg-[#F9FAFB] text-[#637381] hover:border-[#006FEE]/40 hover:text-[#0052CC]'}`}>
          <Tag className="h-3.5 w-3.5"/>
          <span>Topic Tags</span>
        </button>
      </div>

      {activePanel &&
            typeof document !== 'undefined' &&
            createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C252E]/45 p-4 backdrop-blur-xs" onClick={() => setActivePanel(null)} role="dialog" aria-modal="true" aria-label={activePanel === 'hints' ? 'POTD Hints' : 'POTD Topic Tags'}>
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_0_2px_0_rgba(145,158,171,0.24),0_20px_40px_-4px_rgba(145,158,171,0.24)]" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
                <div className="flex items-center gap-2">
                  {activePanel === 'hints' ? (<Lightbulb className="h-4 w-4 text-[#FFAB00]"/>) : (<Tag className="h-4 w-4 text-[#006FEE]"/>)}
                  <h3 className="text-sm font-bold text-[#1C252E]">
                    {activePanel === 'hints' ? 'Hints' : 'Topic Tags'}
                  </h3>
                </div>
                <button type="button" onClick={() => setActivePanel(null)} aria-label="Close panel" className="rounded-lg border border-slate-200 bg-[#F9FAFB] p-1 text-[#637381] transition hover:bg-slate-100 hover:text-[#1C252E]">
                  <X className="h-4 w-4"/>
                </button>
              </div>

              <div className="mt-4">
                {activePanel === 'hints' ? (hints.length > 0 ? (<div className="space-y-2">
                      {hints.map((h, i) => {
                        const isOpen = Boolean(expandedHints[i]);
                        return (<div key={i} className="overflow-hidden rounded-xl border border-slate-200 bg-[#F9FAFB]">
                            <button type="button" aria-expanded={isOpen} onClick={() => setExpandedHints((prev) => ({
                                ...prev,
                                [i]: !prev[i],
                            }))} className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-[#1C252E] transition hover:bg-slate-100/80 hover:text-[#B76E00]">
                              <span className="inline-flex items-center gap-2">
                                <Lightbulb className="h-3.5 w-3.5 text-[#FFAB00]"/>
                                <span>
                                  Hint <span className="font-num">{i + 1}</span>
                                </span>
                              </span>
                              <ChevronDown className={`h-4 w-4 text-[#637381] transition-transform duration-200 ${isOpen ? 'rotate-180 text-[#B76E00]' : ''}`}/>
                            </button>
                            {isOpen && (<div className="border-t border-slate-200/80 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-[#637381]">
                                {h}
                              </div>)}
                          </div>);
                    })}
                    </div>) : (<p className="text-sm text-[#919EAB]">
                      No hints added for this POTD.
                    </p>)) : topics.length > 0 ? (<div className="flex flex-wrap gap-2">
                    {topics.map((t) => (<span key={t} className="rounded-lg border border-slate-200 bg-[#F4F6F8] px-2.5 py-1 text-xs font-medium text-[#1C252E]">
                        {t}
                      </span>))}
                  </div>) : (<p className="text-sm text-[#919EAB]">
                    No topic tags added for this POTD.
                  </p>)}
              </div>
            </div>
          </div>, document.body)}
    </div>);
}
