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
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-zinc-500" />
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
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-8 pr-14 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-500/60 focus:outline-none"
                />
                {open && query && (
                    <button
                        type="button"
                        aria-label="Clear search"
                        onClick={() => setQuery('')}
                        className="absolute right-8 rounded p-0.5 text-zinc-500 hover:text-zinc-200"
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
                    className="absolute right-2 rounded p-1 text-zinc-400 hover:text-zinc-200"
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
                    className="z-[9999] max-h-64 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950 py-1 shadow-2xl"
                >
                    {filteredOptions.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-zinc-500">{emptyMessage}</div>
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
                                            ? 'bg-cyan-500/15 text-cyan-200'
                                            : isHighlighted
                                                ? 'bg-zinc-900 text-zinc-100'
                                                : 'text-zinc-300 hover:bg-zinc-900'
                                    }`}
                                >
                                    <span className="truncate font-medium">{opt.label}</span>
                                    {opt.sublabel && (
                                        <span className="shrink-0 text-[11px] text-zinc-500">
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
