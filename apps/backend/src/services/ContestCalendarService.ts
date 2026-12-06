import type { ContestRecord } from '@acm-codehub/shared';
import type { DataRepository } from './DataRepository.js';

export type CalendarPlatform = 'LeetCode' | 'Codeforces' | 'CodeChef' | 'AtCoder';

export interface CalendarContestEvent {
  id: string;
  platform: CalendarPlatform;
  title: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  url: string;
  source: 'live' | 'schedule' | 'history';
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3500;

async function fetchCodeforcesUpcoming(): Promise<CalendarContestEvent[]> {
  const res = await fetch('https://codeforces.com/api/contest.list?gym=false', {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    status: string;
    result?: Array<{
      id: number;
      name: string;
      phase: string;
      startTimeSeconds?: number;
      durationSeconds?: number;
    }>;
  };
  if (data.status !== 'OK' || !Array.isArray(data.result)) return [];

  return data.result
    .filter((c) => c.phase === 'BEFORE' && typeof c.startTimeSeconds === 'number')
    .slice(0, 20)
    .map((c) => {
      const startMs = c.startTimeSeconds! * 1000;
      const durMin = Math.round((c.durationSeconds ?? 7200) / 60);
      return {
        id: `cf-live-${c.id}`,
        platform: 'Codeforces',
        title: c.name,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + durMin * 60_000).toISOString(),
        durationMinutes: durMin,
        url: `https://codeforces.com/contest/${c.id}`,
        source: 'live',
      };
    });
}

async function fetchCodeChefUpcoming(): Promise<CalendarContestEvent[]> {
  const res = await fetch(
    'https://www.codechef.com/api/list/contests/all?sort_by=START&sorting_order=asc&offset=0&mode=all',
    { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }
  );
  if (!res.ok) return [];
  const data = (await res.json()) as {
    future_contests?: Array<{
      contest_code: string;
      contest_name: string;
      contest_start_date_iso: string;
      contest_end_date_iso: string;
      contest_duration: string;
    }>;
  };
  if (!Array.isArray(data.future_contests)) return [];

  return data.future_contests.slice(0, 15).map((c) => {
    const startMs = Date.parse(c.contest_start_date_iso);
    const durMin = Number.parseInt(c.contest_duration, 10) || 120;
    const endIso = c.contest_end_date_iso
      ? new Date(Date.parse(c.contest_end_date_iso)).toISOString()
      : new Date(startMs + durMin * 60_000).toISOString();
    return {
      id: `cc-live-${c.contest_code}`,
      platform: 'CodeChef',
      title: c.contest_name,
      startTime: new Date(startMs).toISOString(),
      endTime: endIso,
      durationMinutes: durMin,
      url: `https://www.codechef.com/${c.contest_code}`,
      source: 'live',
    };
  });
}

async function fetchLeetCodeUpcoming(): Promise<CalendarContestEvent[]> {
  const res = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `{ topTwoContests { title titleSlug startTime duration } }`,
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: {
      topTwoContests?: Array<{
        title: string;
        titleSlug: string;
        startTime: number;
        duration: number;
      }>;
    };
  };
  const list = data.data?.topTwoContests ?? [];
  return list.map((c) => {
    const startMs = c.startTime * 1000;
    const durMin = Math.round((c.duration ?? 5400) / 60);
    return {
      id: `lc-live-${c.titleSlug}`,
      platform: 'LeetCode',
      title: c.title,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(startMs + durMin * 60_000).toISOString(),
      durationMinutes: durMin,
      url: `https://leetcode.com/contest/${c.titleSlug}`,
      source: 'live',
    };
  });
}

interface RecurringRule {
  platform: CalendarPlatform;
  weekdayUtc: number; // 0=Sun .. 6=Sat
  hourUtc: number;
  minuteUtc: number;
  durationMinutes: number;
  everyTwoWeeks?: boolean;
  anchorWeekIso?: string;
  baseNumber: number;
  anchorDateIso: string;
  titleForNumber: (n: number) => string;
  url: string;
}

const RECURRING_RULES: RecurringRule[] = [
  {
    platform: 'LeetCode',
    weekdayUtc: 0, // Sunday 02:30 UTC (08:00 IST)
    hourUtc: 2,
    minuteUtc: 30,
    durationMinutes: 90,
    baseNumber: 531,
    anchorDateIso: '2026-12-06',
    titleForNumber: (n) => `LeetCode Weekly Contest ${n}`,
    url: 'https://leetcode.com/contest/',
  },
  {
    platform: 'LeetCode',
    weekdayUtc: 6, // Alternating Saturday 14:30 UTC (20:00 IST)
    hourUtc: 14,
    minuteUtc: 30,
    durationMinutes: 90,
    everyTwoWeeks: true,
    anchorWeekIso: '2026-12-12',
    baseNumber: 196,
    anchorDateIso: '2026-12-12',
    titleForNumber: (n) => `LeetCode Biweekly Contest ${n}`,
    url: 'https://leetcode.com/contest/',
  },
  {
    platform: 'CodeChef',
    weekdayUtc: 3, // Wednesday 14:30 UTC (20:00 IST)
    hourUtc: 14,
    minuteUtc: 30,
    durationMinutes: 120,
    baseNumber: 268,
    anchorDateIso: '2026-12-09',
    titleForNumber: (n) => `CodeChef Starters ${n}`,
    url: 'https://www.codechef.com/contests',
  },
  {
    platform: 'AtCoder',
    weekdayUtc: 6, // Saturday 12:00 UTC (17:30 IST)
    hourUtc: 12,
    minuteUtc: 0,
    durationMinutes: 100,
    baseNumber: 486,
    anchorDateIso: '2026-12-12',
    titleForNumber: (n) => `AtCoder Beginner Contest ${n}`,
    url: 'https://atcoder.jp/contests',
  },
];

function buildRecurringEventsForPlatforms(
  missingPlatforms: Set<CalendarPlatform>,
  nowMs: number,
  weeksAhead = 8
): CalendarContestEvent[] {
  const events: CalendarContestEvent[] = [];
  const startDay = new Date(nowMs);
  startDay.setUTCHours(0, 0, 0, 0);
  const totalDays = weeksAhead * 7;

  for (const rule of RECURRING_RULES) {
    if (!missingPlatforms.has(rule.platform)) continue;

    const anchorMs = Date.parse(`${rule.anchorDateIso}T00:00:00Z`);
    const weekStepMs = (rule.everyTwoWeeks ? 14 : 7) * 86_400_000;

    for (let d = 0; d <= totalDays; d++) {
      const day = new Date(startDay.getTime() + d * 86_400_000);
      if (day.getUTCDay() !== rule.weekdayUtc) continue;

      if (rule.everyTwoWeeks && rule.anchorWeekIso) {
        const diffDays = Math.round(
          (day.getTime() - Date.parse(`${rule.anchorWeekIso}T00:00:00Z`)) /
            86_400_000
        );
        if (((diffDays % 14) + 14) % 14 !== 0) continue;
      }

      const startMs = Date.UTC(
        day.getUTCFullYear(),
        day.getUTCMonth(),
        day.getUTCDate(),
        rule.hourUtc,
        rule.minuteUtc,
        0
      );
      if (startMs + rule.durationMinutes * 60_000 < nowMs) continue;

      const offsetIndex = Math.round((day.getTime() - anchorMs) / weekStepMs);
      const contestNo = rule.baseNumber + offsetIndex;
      const dateIso = day.toISOString().slice(0, 10);

      events.push({
        id: `${rule.platform.toLowerCase()}-sched-${dateIso}-${rule.hourUtc}`,
        platform: rule.platform,
        title: rule.titleForNumber(contestNo),
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + rule.durationMinutes * 60_000).toISOString(),
        durationMinutes: rule.durationMinutes,
        url: rule.url,
        source: 'schedule',
      });
    }
  }

  // Add Codeforces scheduled rounds when live fetch unavailable
  if (missingPlatforms.has('Codeforces')) {
    const cfOffsetsDays = [2, 6, 10, 15, 21, 28, 35, 42];
    cfOffsetsDays.forEach((offset, i) => {
      const day = new Date(startDay.getTime() + offset * 86_400_000);
      const startMs = Date.UTC(
        day.getUTCFullYear(),
        day.getUTCMonth(),
        day.getUTCDate(),
        14,
        35,
        0
      );
      if (startMs < nowMs) return;
      const divLabel = i % 3 === 0 ? 'Div. 2' : i % 3 === 1 ? 'Div. 3' : 'Div. 1 + Div. 2';
      events.push({
        id: `cf-sched-${day.toISOString().slice(0, 10)}`,
        platform: 'Codeforces',
        title: `Codeforces Round ${1138 + i} (${divLabel})`,
        startTime: new Date(startMs).toISOString(),
        endTime: new Date(startMs + 120 * 60_000).toISOString(),
        durationMinutes: 120,
        url: 'https://codeforces.com/contests',
        source: 'schedule',
      });
    });
  }

  return events;
}

const HISTORY_PLATFORM_MAP: Record<string, CalendarPlatform | undefined> = {
  LeetCode: 'LeetCode',
  Codeforces: 'Codeforces',
  CodeChef: 'CodeChef',
  AtCoder: 'AtCoder',
};

function historyUrlFor(platform: CalendarPlatform, contestId: string): string {
  switch (platform) {
    case 'Codeforces':
      return `https://codeforces.com/contest/${contestId}`;
    case 'CodeChef':
      return `https://www.codechef.com/${contestId}`;
    case 'AtCoder':
      return `https://atcoder.jp/contests/${contestId}`;
    case 'LeetCode':
      return 'https://leetcode.com/contest/';
  }
}

function buildHistoricalEvents(contests: ContestRecord[]): CalendarContestEvent[] {
  const dedup = new Map<string, CalendarContestEvent>();
  for (const c of contests) {
    const platform = HISTORY_PLATFORM_MAP[c.platform];
    if (!platform) continue;
    const key = `${platform}:${c.contestId}:${c.date}`;
    if (dedup.has(key)) continue;

    const hourUtc = platform === 'LeetCode' ? 2 : 14;
    const minuteUtc = platform === 'Codeforces' ? 35 : 30;
    const durationMinutes = platform === 'LeetCode' ? 90 : 120;
    const startMs = Date.parse(
      `${c.date}T${String(hourUtc).padStart(2, '0')}:${String(minuteUtc).padStart(2, '0')}:00Z`
    );
    if (Number.isNaN(startMs)) continue;

    dedup.set(key, {
      id: `hist-${platform.toLowerCase()}-${c.contestId}-${c.date}`,
      platform,
      title: c.contestName,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(startMs + durationMinutes * 60_000).toISOString(),
      durationMinutes,
      url: historyUrlFor(platform, c.contestId),
      source: 'history',
    });
  }
  return Array.from(dedup.values());
}

export class ContestCalendarService {
  private cached: { expiresAt: number; events: CalendarContestEvent[] } | null = null;

  constructor(
    private readonly repo: DataRepository,
    private readonly allowLiveFetch: boolean
  ) {}

  async getCalendarEvents(forceRefresh = false): Promise<{
    events: CalendarContestEvent[];
    liveEnabled: boolean;
    fetchedAt: string;
  }> {
    const now = Date.now();
    if (!forceRefresh && this.cached && this.cached.expiresAt > now) {
      return {
        events: this.cached.events,
        liveEnabled: this.allowLiveFetch,
        fetchedAt: new Date(this.cached.expiresAt - CACHE_TTL_MS).toISOString(),
      };
    }

    const [historyContests, liveResults] = await Promise.all([
      this.repo.getContests(),
      this.allowLiveFetch
        ? Promise.allSettled([
            fetchCodeforcesUpcoming(),
            fetchCodeChefUpcoming(),
            fetchLeetCodeUpcoming(),
          ])
        : Promise.resolve([]),
    ]);

    const liveEvents: CalendarContestEvent[] = [];
    for (const r of liveResults) {
      if (r.status === 'fulfilled') {
        liveEvents.push(...r.value);
      }
    }

    const coveredLive = new Set(liveEvents.map((e) => e.platform));
    const missing = new Set<CalendarPlatform>(
      (['LeetCode', 'Codeforces', 'CodeChef', 'AtCoder'] as const).filter(
        (p) => !coveredLive.has(p)
      )
    );
    const scheduledEvents = buildRecurringEventsForPlatforms(missing, now, 8);
    const historicalEvents = buildHistoricalEvents(historyContests);

    const combined = [...historicalEvents, ...liveEvents, ...scheduledEvents].sort(
      (a, b) => Date.parse(a.startTime) - Date.parse(b.startTime)
    );

    this.cached = { expiresAt: now + CACHE_TTL_MS, events: combined };
    return {
      events: combined,
      liveEnabled: this.allowLiveFetch,
      fetchedAt: new Date(now).toISOString(),
    };
  }
}
