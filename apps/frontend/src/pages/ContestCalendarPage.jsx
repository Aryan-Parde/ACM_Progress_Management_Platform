import { useEffect, useMemo, useState } from 'react';
import { Calendar as CalendarIcon, CalendarPlus, ChevronLeft, ChevronRight, Clock, Download, ExternalLink, RefreshCw, Search, } from 'lucide-react';
import { apiRequest } from '../services/api';
import { GlimpseCard } from '../components/GlimpseCard';
import { safeHttpUrl } from '../utils/safeUrl';
const PLATFORMS = [
    'LeetCode',
    'Codeforces',
    'CodeChef',
    'AtCoder',
];
const PLATFORM_STYLE = {
    LeetCode: {
        badge: 'border-[#FFAB00]/30 bg-[#FFAB00]/12 text-[#B76E00]',
        chip: 'border-[#FFAB00]/30 bg-[#FFAB00]/12 text-[#B76E00]',
        dot: 'bg-[#FFAB00]',
        short: 'LC',
    },
    Codeforces: {
        badge: 'border-[#00B8D9]/30 bg-[#00B8D9]/12 text-[#006C9C]',
        chip: 'border-[#00B8D9]/30 bg-[#00B8D9]/12 text-[#006C9C]',
        dot: 'bg-[#00B8D9]',
        short: 'CF',
    },
    CodeChef: {
        badge: 'border-[#006FEE]/30 bg-[#006FEE]/12 text-[#0052CC]',
        chip: 'border-[#006FEE]/30 bg-[#006FEE]/12 text-[#0052CC]',
        dot: 'bg-[#006FEE]',
        short: 'CC',
    },
    AtCoder: {
        badge: 'border-[#8E33FF]/30 bg-[#8E33FF]/12 text-[#5119B7]',
        chip: 'border-[#8E33FF]/30 bg-[#8E33FF]/12 text-[#5119B7]',
        dot: 'bg-[#8E33FF]',
        short: 'AC',
    },
};
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function toLocalDateKey(dateInput) {
    const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
function toIcsUtcStamp(iso) {
    return new Date(iso)
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z');
}
function escapeIcsText(raw) {
    return String(raw ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/\r\n|\r|\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,');
}
function sanitizeFilename(raw) {
    return String(raw ?? 'event').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'event';
}
function googleCalendarUrl(event) {
    const safeUrl = safeHttpUrl(event.url) || '';
    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: `${event.platform}: ${event.title}`,
        dates: `${toIcsUtcStamp(event.startTime)}/${toIcsUtcStamp(event.endTime)}`,
        details: safeUrl ? `Contest link: ${safeUrl}` : '',
        location: safeUrl,
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
function downloadIcs(event) {
    const safeUrl = safeHttpUrl(event.url) || '';
    const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//ACM Ascent//Contest Calendar//EN',
        'BEGIN:VEVENT',
        `UID:${escapeIcsText(event.id)}@acm-ascent`,
        `DTSTAMP:${toIcsUtcStamp(new Date().toISOString())}`,
        `DTSTART:${toIcsUtcStamp(event.startTime)}`,
        `DTEND:${toIcsUtcStamp(event.endTime)}`,
        `SUMMARY:${escapeIcsText(`${event.platform}: ${event.title}`)}`,
        `DESCRIPTION:${escapeIcsText(safeUrl ? `Contest URL: ${safeUrl}` : '')}`,
        ...(safeUrl ? [`URL:${safeUrl.replace(/[\r\n]/g, '')}`] : []),
        'END:VEVENT',
        'END:VCALENDAR',
    ].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(event.platform.toLowerCase())}-${sanitizeFilename(event.id)}.ics`;
    a.click();
    URL.revokeObjectURL(url);
}
function formatCountdown(startIso, endIso, nowMs) {
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    if (nowMs >= startMs && nowMs <= endMs)
        return 'LIVE NOW';
    if (nowMs > endMs)
        return 'Completed';
    const diffMin = Math.floor((startMs - nowMs) / 60_000);
    const days = Math.floor(diffMin / (60 * 24));
    const hours = Math.floor((diffMin % (60 * 24)) / 60);
    const mins = diffMin % 60;
    if (days > 0)
        return `In ${days}d ${hours}h ${mins}m`;
    if (hours > 0)
        return `In ${hours}h ${mins}m`;
    return `In ${mins}m`;
}
function formatDuration(minutes) {
    const hrs = Math.floor(minutes / 60);
    const rem = minutes % 60;
    if (hrs === 0)
        return `${rem}m`;
    return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}
function formatLocalTimeRange(startIso, endIso) {
    const start = new Date(startIso);
    const end = new Date(endIso);
    const datePart = start.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
    });
    const startPart = start.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
    });
    const endPart = end.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
    });
    return `${datePart} · ${startPart} – ${endPart}`;
}
export function ContestCalendarPage() {
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState(null);
    const [selectedPlatform, setSelectedPlatform] = useState('ALL');
    const [search, setSearch] = useState('');
    const [nowMs, setNowMs] = useState(() => Date.now());
    const todayKey = toLocalDateKey(new Date());
    const [currentMonth, setCurrentMonth] = useState(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), 1);
    });
    const [selectedDate, setSelectedDate] = useState(todayKey);
    const [listMode, setListMode] = useState('upcoming');
    const loadCalendar = async (forceRefresh = false) => {
        setError(null);
        if (forceRefresh)
            setRefreshing(true);
        try {
            const res = await apiRequest(forceRefresh ? '/analytics/contests/calendar?refresh=1' : '/analytics/contests/calendar');
            setEvents(res.events);
        }
        catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load contest calendar');
        }
        finally {
            setLoading(false);
            setRefreshing(false);
        }
    };
    useEffect(() => {
        void loadCalendar(false);
    }, []);
    useEffect(() => {
        const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
        return () => window.clearInterval(timer);
    }, []);
    const filteredEvents = useMemo(() => {
        const q = search.trim().toLowerCase();
        return events.filter((e) => {
            if (selectedPlatform !== 'ALL' && e.platform !== selectedPlatform) {
                return false;
            }
            if (q && !e.title.toLowerCase().includes(q) && !e.platform.toLowerCase().includes(q)) {
                return false;
            }
            return true;
        });
    }, [events, selectedPlatform, search]);
    const upcomingEvents = useMemo(() => filteredEvents.filter((e) => Date.parse(e.endTime) >= nowMs), [filteredEvents, nowMs]);
    const eventsByDay = useMemo(() => {
        const map = new Map();
        for (const e of filteredEvents) {
            const key = toLocalDateKey(e.startTime);
            const list = map.get(key) ?? [];
            list.push(e);
            map.set(key, list);
        }
        return map;
    }, [filteredEvents]);
    const selectedDayEvents = eventsByDay.get(selectedDate) ?? [];
    const calendarCells = useMemo(() => {
        const year = currentMonth.getFullYear();
        const month = currentMonth.getMonth();
        const firstWeekday = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const cells = [];
        for (let i = 0; i < firstWeekday; i++) {
            cells.push({ dateKey: null, dayNumber: null });
        }
        for (let d = 1; d <= daysInMonth; d++) {
            const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            cells.push({ dateKey: key, dayNumber: d });
        }
        return cells;
    }, [currentMonth]);
    const shiftMonth = (delta) => {
        setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
    };
    const monthLabel = currentMonth.toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
    });
    if (loading) {
        return (<div className="py-12 text-center text-sm text-[#637381]">
        Loading contest calendar...
      </div>);
    }
    return (<div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1C252E]">Contest Calendar</h1>
          <p className="text-sm text-[#637381]">
            Track upcoming and past coding contests across LeetCode, Codeforces,
            CodeChef, and AtCoder.
          </p>
        </div>

        <button type="button" onClick={() => void loadCalendar(true)} disabled={refreshing} className="inline-flex items-center gap-2 rounded-lg bg-[#006FEE] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0052CC] disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}/>
          {refreshing ? 'Refreshing...' : 'Refresh Schedule'}
        </button>
      </div>

      {error && (<div className="rounded-xl border border-[#FF5630]/25 bg-[#FF5630]/10 px-4 py-2.5 text-sm font-medium text-[#B71D18]">
          {error}
        </div>)}

      {/* Filters Bar */}
      <GlimpseCard delayMs={0} className="flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setSelectedPlatform('ALL')} className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${selectedPlatform === 'ALL'
            ? 'bg-[#1C252E] text-white font-semibold'
            : 'border border-slate-200 bg-white text-[#637381] hover:border-slate-300 hover:text-[#1C252E]'}`}>
            All Platforms
          </button>
          {PLATFORMS.map((platform) => (<button key={platform} type="button" onClick={() => setSelectedPlatform(platform)} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${selectedPlatform === platform
                ? PLATFORM_STYLE[platform].badge
                : 'border-slate-200 bg-white text-[#637381] hover:border-slate-300 hover:text-[#1C252E]'}`}>
              <span className={`h-2 w-2 rounded-full ${PLATFORM_STYLE[platform].dot}`}/>
              {platform}
            </button>))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#919EAB]"/>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search contests..." className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none"/>
        </div>
      </GlimpseCard>

      {/* Next Up Cards */}
      {upcomingEvents.length > 0 && (<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {upcomingEvents.slice(0, 3).map((ev, idx) => {
                const style = PLATFORM_STYLE[ev.platform];
                const countdown = formatCountdown(ev.startTime, ev.endTime, nowMs);
                return (<GlimpseCard key={ev.id} delayMs={idx * 250} className="flex h-full flex-col justify-between p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${style.badge}`}>
                      {ev.platform}
                    </span>
                    <span className={`font-num inline-flex items-center gap-1 text-[11px] font-semibold ${countdown === 'LIVE NOW'
                        ? 'text-[#0052CC]'
                        : 'text-[#006C9C]'}`}>
                      <Clock className="h-3 w-3"/>
                      {countdown}
                    </span>
                  </div>
                  <h3 className="mt-2.5 line-clamp-2 text-sm font-semibold text-[#1C252E]">
                    {ev.title}
                  </h3>
                  <p className="font-num mt-1.5 text-xs text-[#637381]">
                    {formatLocalTimeRange(ev.startTime, ev.endTime)} ·{' '}
                    {formatDuration(ev.durationMinutes)}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
                  <a href={googleCalendarUrl(ev)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1C252E] transition hover:border-[#006FEE]/40 hover:text-[#0052CC]">
                    <CalendarPlus className="h-3 w-3"/>
                    Google Cal
                  </a>
                  <button type="button" onClick={() => downloadIcs(ev)} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1C252E] transition hover:bg-[#F4F6F8]">
                    <Download className="h-3 w-3"/>
                    .ics
                  </button>
                  {safeHttpUrl(ev.url) && (<a href={safeHttpUrl(ev.url)} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-[#0052CC] hover:text-[#006FEE]">
                      Open
                      <ExternalLink className="h-3 w-3"/>
                    </a>)}
                </div>
              </GlimpseCard>);
            })}
        </div>)}

      {/* Main Event Tracker Workspace: Monthly Grid + Feed */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Monthly Calendar Grid */}
        <GlimpseCard delayMs={300} wrapperClassName="lg:col-span-7" className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarIcon className="h-4 w-4 text-[#006FEE]"/>
              <h2 className="text-base font-semibold text-[#1C252E]">{monthLabel}</h2>
            </div>

            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => shiftMonth(-1)} className="rounded-lg border border-slate-200 bg-white p-1.5 text-[#637381] transition hover:bg-[#F4F6F8] hover:text-[#1C252E]" aria-label="Previous month">
                <ChevronLeft className="h-4 w-4"/>
              </button>
              <button type="button" onClick={() => {
            const now = new Date();
            setCurrentMonth(new Date(now.getFullYear(), now.getMonth(), 1));
            setSelectedDate(toLocalDateKey(now));
            setListMode('day');
        }} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-[#1C252E] transition hover:border-[#006FEE]/40 hover:text-[#0052CC]">
                Today
              </button>
              <button type="button" onClick={() => shiftMonth(1)} className="rounded-lg border border-slate-200 bg-white p-1.5 text-[#637381] transition hover:bg-[#F4F6F8] hover:text-[#1C252E]" aria-label="Next month">
                <ChevronRight className="h-4 w-4"/>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase text-[#637381]">
            {WEEKDAYS.map((day) => (<div key={day} className="py-1">
                {day}
              </div>))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) => {
            if (!cell.dateKey || cell.dayNumber === null) {
                return (<div key={`empty-${idx}`} className="min-h-[76px] rounded-lg border border-slate-100 bg-[#F9FAFB]/60"/>);
            }
            const dayEvents = eventsByDay.get(cell.dateKey) ?? [];
            const isToday = cell.dateKey === todayKey;
            const isSelected = cell.dateKey === selectedDate;
            return (<button key={cell.dateKey} type="button" onClick={() => {
                    setSelectedDate(cell.dateKey);
                    setListMode('day');
                }} className={`flex min-h-[76px] flex-col rounded-lg border p-1.5 text-left transition ${isSelected
                    ? 'border-[#006FEE] bg-[#006FEE]/10'
                    : isToday
                        ? 'border-[#006FEE]/40 bg-white'
                        : 'border-slate-200/80 bg-[#F9FAFB] hover:border-slate-300'}`}>
                  <div className="flex w-full items-center justify-between">
                    <span className={`font-num text-xs font-semibold ${isToday ? 'text-[#0052CC]' : 'text-[#1C252E]'}`}>
                      {cell.dayNumber}
                    </span>
                    {dayEvents.length > 0 && (<span className="font-num text-[10px] text-[#637381]">
                        {dayEvents.length}
                      </span>)}
                  </div>

                  <div className="mt-1 flex w-full flex-col gap-1">
                    {dayEvents.slice(0, 2).map((ev) => (<div key={ev.id} className={`truncate rounded border px-1 py-0.5 text-[10px] font-medium ${PLATFORM_STYLE[ev.platform].chip}`} title={`${ev.platform}: ${ev.title}`}>
                        {PLATFORM_STYLE[ev.platform].short} · {ev.title}
                      </div>))}
                    {dayEvents.length > 2 && (<span className="text-[10px] text-[#637381]">
                        +{dayEvents.length - 2} more
                      </span>)}
                  </div>
                </button>);
        })}
          </div>
        </GlimpseCard>

        {/* Right Side: Upcoming / Selected Day Contests */}
        <GlimpseCard delayMs={650} wrapperClassName="lg:col-span-5" className="flex flex-col p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex gap-1.5 rounded-lg bg-[#F4F6F8] p-1">
              <button type="button" onClick={() => setListMode('upcoming')} className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${listMode === 'upcoming'
            ? 'bg-[#1C252E] text-white'
            : 'text-[#637381] hover:text-[#1C252E]'}`}>
                Upcoming (<span className="font-num">{upcomingEvents.length}</span>)
              </button>
              <button type="button" onClick={() => setListMode('day')} className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${listMode === 'day'
            ? 'bg-[#1C252E] text-white'
            : 'text-[#637381] hover:text-[#1C252E]'}`}>
                <span className="font-num">{selectedDate}</span> (
                <span className="font-num">{selectedDayEvents.length}</span>)
              </button>
            </div>
          </div>

          <div className="max-h-[480px] space-y-2.5 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(listMode === 'upcoming' ? upcomingEvents : selectedDayEvents).length === 0 ? (<p className="py-10 text-center text-sm text-[#919EAB]">
                {listMode === 'day'
                ? `No contests found on ${selectedDate}.`
                : 'No upcoming contests match your filter.'}
              </p>) : ((listMode === 'upcoming' ? upcomingEvents : selectedDayEvents).map((ev) => {
            const style = PLATFORM_STYLE[ev.platform];
            const countdown = formatCountdown(ev.startTime, ev.endTime, nowMs);
            return (<div key={ev.id} className="rounded-xl border border-slate-200/80 bg-[#F9FAFB] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${style.badge}`}>
                            {ev.platform}
                          </span>
                          <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] capitalize text-[#637381]">
                            {ev.source === 'history' ? 'Past' : ev.source}
                          </span>
                        </div>
                        <span className="font-num text-[11px] font-semibold text-[#006C9C]">
                          {countdown}
                        </span>
                      </div>

                      <p className="mt-1.5 text-sm font-semibold text-[#1C252E]">
                        {ev.title}
                      </p>
                      <p className="font-num mt-0.5 text-xs text-[#637381]">
                        {formatLocalTimeRange(ev.startTime, ev.endTime)} ·{' '}
                        {formatDuration(ev.durationMinutes)}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <a href={googleCalendarUrl(ev)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-[#1C252E] hover:border-[#006FEE]/40 hover:text-[#0052CC]">
                          <CalendarPlus className="h-3 w-3"/>
                          Google Cal
                        </a>
                        <button type="button" onClick={() => downloadIcs(ev)} className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-[#1C252E] hover:bg-[#F4F6F8]">
                          <Download className="h-3 w-3"/>
                          .ics
                        </button>
                        {safeHttpUrl(ev.url) && (<a href={safeHttpUrl(ev.url)} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-[#0052CC] hover:text-[#006FEE]">
                            Contest
                            <ExternalLink className="h-3 w-3"/>
                          </a>)}
                      </div>
                    </div>);
        }))}
          </div>
        </GlimpseCard>
      </div>
    </div>);
}
