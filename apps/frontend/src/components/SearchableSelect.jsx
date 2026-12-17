import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';

export function SearchableSelect({
    options,
    value,
    onChange,
    placeholder = 'Type to search or select...',
    emptyMessage = 'No matching options',
    className = '',
}) {
    const containerRef = useRef(null);
    const dropdownRef = useRef(null);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const [coords, setCoords] = useState({ top: 0, left: 0, width: 0 });

    const selectedOption = useMemo(
        () => options.find((opt) => opt.value === value) ?? null,
        [options, value],
    );

    const filteredOptions = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter((opt) => {
            const haystack = `${opt.label} ${opt.sublabel ?? ''} ${opt.searchText ?? ''} ${opt.value}`.toLowerCase();
            return haystack.includes(q);
        });
    }, [options, query]);

    const updatePosition = useCallback(() => {
        if (!containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        setCoords({
            top: rect.bottom + 4,
            left: rect.left,
            width: rect.width,
        });
    }, []);

    useEffect(() => {
        if (!open) return;
        updatePosition();
        window.addEventListener('scroll', updatePosition, true);
        window.addEventListener('resize', updatePosition);
        return () => {
            window.removeEventListener('scroll', updatePosition, true);
            window.removeEventListener('resize', updatePosition);
        };
    }, [open, updatePosition]);

    useEffect(() => {
        const handleClickOutside = (event) => {
            const inContainer = containerRef.current?.contains(event.target);
            const inDropdown = dropdownRef.current?.contains(event.target);
            if (!inContainer && !inDropdown) {
                setOpen(false);
                setQuery('');
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        setHighlightedIndex(0);
    }, [query, open]);

    const handleSelect = (opt) => {
        onChange(opt.value);
        setOpen(false);
        setQuery('');
    };

    const handleKeyDown = (e) => {
        if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
            e.preventDefault();
            setOpen(true);
            return;
        }
        if (!open) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightedIndex((i) => Math.min(i + 1, Math.max(0, filteredOptions.length - 1)));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightedIndex((i) => Math.max(i - 1, 0));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const target = filteredOptions[highlightedIndex];
            if (target) handleSelect(target);
        } else if (e.key === 'Escape') {
            setOpen(false);
            setQuery('');
        }
    };

    return (
        <div ref={containerRef} className={`relative ${className}`}>
            <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#919EAB]" />
                <input
                    type="text"
                    role="combobox"
                    aria-expanded={open}
                    aria-autocomplete="list"
                    value={open ? query : (selectedOption?.label ?? '')}
                    placeholder={open && selectedOption ? selectedOption.label : placeholder}
                    onFocus={() => {
                        setOpen(true);
                        setQuery('');
                    }}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        if (!open) setOpen(true);
                    }}
                    onKeyDown={handleKeyDown}
                    className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-14 text-sm text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"
                />
                {open && query && (
                    <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setQuery('')}
                        className="absolute right-8 rounded p-0.5 text-[#919EAB] hover:text-[#1C252E]"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                )}
                <button
                    type="button"
                    aria-label="Toggle dropdown"
                    onClick={() => {
                        setOpen((prev) => !prev);
                        setQuery('');
                    }}
                    className="absolute right-2 rounded p-1 text-[#637381] hover:text-[#1C252E]"
                >
                    <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
            </div>

            {open && createPortal(
                <div
                    ref={dropdownRef}
                    role="listbox"
                    style={{
                        position: 'fixed',
                        top: `${coords.top}px`,
                        left: `${coords.left}px`,
                        width: `${coords.width}px`,
                    }}
                    className="z-[9999] max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-[0_0_2px_0_rgba(145,158,171,0.24),0_20px_40px_-4px_rgba(145,158,171,0.24)]"
                >
                    {filteredOptions.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-[#919EAB]">{emptyMessage}</div>
                    ) : (
                        filteredOptions.map((opt, idx) => {
                            const isSelected = opt.value === value;
                            const isHighlighted = idx === highlightedIndex;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onMouseEnter={() => setHighlightedIndex(idx)}
                                    onClick={() => handleSelect(opt)}
                                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                                        isSelected
                                            ? 'bg-[#006FEE]/12 font-semibold text-[#0052CC]'
                                            : isHighlighted
                                                ? 'bg-[#F4F6F8] text-[#1C252E]'
                                                : 'text-[#637381] hover:bg-[#F4F6F8] hover:text-[#1C252E]'
                                    }`}
                                >
                                    <span className="truncate font-medium">{opt.label}</span>
                                    {opt.sublabel && (
                                        <span className="shrink-0 text-[11px] text-[#919EAB]">
                                            {opt.sublabel}
                                        </span>
                                    )}
                                </button>
                            );
                        })
                    )}
                </div>,
                document.body,
            )}
        </div>
    );
}
