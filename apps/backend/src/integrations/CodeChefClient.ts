import type { CodeChefStats, ContestRecord } from '@acm-codehub/shared';

export interface CodeChefSyncResult {
  stats: CodeChefStats;
  contests: ContestRecord[];
}

interface CodeChefContestJson {
  code?: string;
  name?: string;
  rating?: string | number;
  rank?: string | number;
  end_date?: string;
}

export function parseCodeChefTime(raw: string, nowMs = Date.now()): number | null {
  const s = raw.trim();
  if (!s) return null;

  const secMatch = s.match(/^(\d+)\s*sec/i);
  if (secMatch) return Math.floor((nowMs - Number(secMatch[1]) * 1000) / 1000);

  const minMatch = s.match(/^(\d+)\s*min/i);
  if (minMatch) return Math.floor((nowMs - Number(minMatch[1]) * 60_000) / 1000);

  const hrMatch = s.match(/^(\d+)\s*hour/i);
  if (hrMatch) return Math.floor((nowMs - Number(hrMatch[1]) * 3600_000) / 1000);

  const dayMatch = s.match(/^(\d+)\s*day/i);
  if (dayMatch) return Math.floor((nowMs - Number(dayMatch[1]) * 86400_000) / 1000);

  // Format: "09:02 PM 02/12/26" (IST DD/MM/YY)
  const absMatch = s.match(
    /^(\d{1,2}):(\d{2})\s*(AM|PM)\s*(\d{2})\/(\d{2})\/(\d{2,4})$/i
  );
  if (absMatch) {
    let hour = Number(absMatch[1]);
    const min = absMatch[2];
    const ampm = absMatch[3].toUpperCase();
    const dd = absMatch[4];
    const mm = absMatch[5];
    const yy = absMatch[6].length === 2 ? `20${absMatch[6]}` : absMatch[6];
    if (ampm === 'PM' && hour !== 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;
    const hh = String(hour).padStart(2, '0');
    const ms = Date.parse(`${yy}-${mm}-${dd}T${hh}:${min}:00+05:30`);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
  }

  return null;
}

export function parseCodeChefRecentSubmissions(
  contentHtml: string,
  nowMs = Date.now()
): NonNullable<CodeChefStats['recentAccepted']> {
  const results: NonNullable<CodeChefStats['recentAccepted']> = [];
  const rowMatches = contentHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);

  for (const rowMatch of rowMatches) {
    const row = rowMatch[1];
    // Only accepted submissions (tick-icon or title='accepted')
    const isAccepted =
      /title=['"]accepted['"]/i.test(row) || /tick-icon\.gif/i.test(row);
    if (!isAccepted) continue;

    const probMatch =
      row.match(/\/problems\/([A-Z0-9_]+)/i) ??
      row.match(/<td[^>]*title=['"]([A-Z0-9_]+)['"][^>]*>\s*<a/i);
    if (!probMatch) continue;
    const problemCode = probMatch[1].toUpperCase();

    const timeMatch =
      row.match(/class=['"]tooltiptext['"]>([^<]+)</i) ??
      row.match(/<td[^>]*title=['"]([^'"]+)['"]/i);
    const ts = timeMatch ? parseCodeChefTime(timeMatch[1], nowMs) : null;
    if (!ts) continue;

    const solMatch = row.match(/\/viewsolution\/(\d+)/i);
    const tdCells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(
      (m) => m[1].replace(/<[^>]+>/g, '').trim()
    );
    const lang = tdCells[3] || 'Unknown';

    results.push({
      problemCode,
      timestamp: ts,
      lang,
      url: solMatch
        ? `https://www.codechef.com/viewsolution/${solMatch[1]}`
        : undefined,
    });
  }

  return results;
}

export function parseCodeChefSubmissionCalendar(
  contentHtml: string,
  nowMs = Date.now()
): Record<string, number> {
  const calendar: Record<string, number> = {};
  const rowMatches = contentHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);

  for (const rowMatch of rowMatches) {
    const row = rowMatch[1];
    const timeMatch =
      row.match(/class=['"]tooltiptext['"]>([^<]+)</i) ??
      row.match(/<td[^>]*title=['"]([^'"]+)['"]/i);
    const ts = timeMatch ? parseCodeChefTime(timeMatch[1], nowMs) : null;
    if (!ts) continue;

    const isoDate = new Date(ts * 1000).toISOString().slice(0, 10);
    calendar[isoDate] = (calendar[isoDate] ?? 0) + 1;
  }

  return calendar;
}

export function parseCodeChefProfileHtml(
  html: string,
  username: string,
  memberId: string,
  existing: CodeChefStats | null,
  recentAccepted?: CodeChefStats['recentAccepted'],
  recentCalendar?: Record<string, number>
): CodeChefSyncResult {
  // 1. Parse embedded contest history array (`var all_rating = [...]`)
  let contests: ContestRecord[] = [];
  let latestContestRating: number | null = null;
  const allRatingMatch = html.match(/all_rating\s*=\s*(\[[\s\S]*?\]);/);
  if (allRatingMatch) {
    try {
      const parsed = JSON.parse(allRatingMatch[1]) as CodeChefContestJson[];
      contests = parsed.map((c, idx) => {
        const prevRating =
          idx > 0 && parsed[idx - 1].rating !== undefined
            ? Number(parsed[idx - 1].rating)
            : null;
        const currRating = c.rating !== undefined ? Number(c.rating) : null;
        return {
          id: `cc-${memberId}-${c.code ?? idx}`,
          memberId,
          platform: 'CodeChef',
          contestId: String(c.code ?? idx),
          contestName: c.name || c.code || 'CodeChef Contest',
          date: c.end_date
            ? c.end_date.slice(0, 10)
            : new Date().toISOString().slice(0, 10),
          rank: c.rank !== undefined ? Number(c.rank) : null,
          ratingBefore: prevRating,
          ratingAfter: currRating,
          ratingDelta:
            prevRating !== null && currRating !== null
              ? currRating - prevRating
              : null,
          problemsSolved: 0,
        };
      });
      if (parsed.length > 0) {
        const last = parsed[parsed.length - 1];
        if (last.rating !== undefined && !Number.isNaN(Number(last.rating))) {
          latestContestRating = Number(last.rating);
        }
      }
    } catch {
      // ignore malformed script JSON
    }
  }

  const ratingMatch = html.match(/class="rating-number"[^>]*>\s*(\d+)/i);
  const highMatch = html.match(/Highest Rating[^0-9]{0,40}(\d+)/i);
  const starsMatch = html.match(/class="rating-star"[^>]*>([\s\S]*?)<\/div>/i);

  const globalRankMatch =
    html.match(/([\d,]+)\s*<\/strong>(?:\s*<\/a>)?[\s\S]{0,60}?Global Rank/i) ??
    html.match(/Global Rank[\s\S]{0,120}?<strong>\s*([\d,]+)/i);
  const countryRankMatch =
    html.match(/([\d,]+)\s*<\/strong>(?:\s*<\/a>)?[\s\S]{0,60}?Country Rank/i) ??
    html.match(/Country Rank[\s\S]{0,120}?<strong>\s*([\d,]+)/i);

  const solvedMatch =
    html.match(/Total Problems Solved:\s*(\d+)/i) ??
    html.match(/Fully Solved\s*\((\d+)\)/i);

  const solvedCodesSet = new Set<string>();
  const problemsSection = html.match(
    /problems-solved[\s\S]*?<\/section>/i
  )?.[0];
  if (problemsSection) {
    const codeMatches = problemsSection.matchAll(
      /\/problems\/([A-Z0-9_]+)/gi
    );
    for (const m of codeMatches) {
      solvedCodesSet.add(m[1].toUpperCase());
    }
  }
  for (const r of recentAccepted ?? []) {
    solvedCodesSet.add(r.problemCode);
  }

  const parseRank = (m: RegExpMatchArray | null): number | null =>
    m ? Number(m[1].replace(/,/g, '')) : null;

  const rating = ratingMatch
    ? Number(ratingMatch[1])
    : (latestContestRating ?? existing?.rating ?? null);

  const starCount = starsMatch
    ? (starsMatch[1].match(/&#9733;|★/g) ?? []).length
    : 0;

  const freshCalendar: Record<string, number> = { ...(recentCalendar ?? {}) };
  if (Object.keys(freshCalendar).length === 0) {
    for (const r of recentAccepted ?? []) {
      const isoDate = new Date(r.timestamp * 1000).toISOString().slice(0, 10);
      freshCalendar[isoDate] = (freshCalendar[isoDate] ?? 0) + 1;
    }
  }
  const freshDates = Object.keys(freshCalendar).sort();
  const earliestFreshDate = freshDates[0] ?? null;

  const submissionCalendar: Record<string, number> = {};
  if (existing?.submissionCalendar) {
    for (const [d, count] of Object.entries(existing.submissionCalendar)) {
      if (!earliestFreshDate || d < earliestFreshDate) {
        submissionCalendar[d] = count;
      }
    }
  }
  for (const [d, count] of Object.entries(freshCalendar)) {
    submissionCalendar[d] = count;
  }
  for (const c of contests) {
    if (c.date && !submissionCalendar[c.date]) {
      submissionCalendar[c.date] = 1;
    }
  }

  return {
    stats: {
      username,
      rating,
      highestRating: highMatch
        ? Number(highMatch[1])
        : (existing?.highestRating ?? rating),
      stars: starCount > 0 ? `${starCount}★` : (existing?.stars ?? null),
      globalRank: parseRank(globalRankMatch) ?? existing?.globalRank ?? null,
      countryRank: parseRank(countryRankMatch) ?? existing?.countryRank ?? null,
      solvedCount: solvedMatch
        ? Number(solvedMatch[1])
        : (existing?.solvedCount ?? 0),
      solvedProblemCodes:
        solvedCodesSet.size > 0
          ? [...solvedCodesSet]
          : existing?.solvedProblemCodes,
      submissionCalendar,
      recentAccepted: recentAccepted ?? existing?.recentAccepted,
      lastSyncedAt: new Date().toISOString(),
      syncStatus: 'ok',
    },
    contests,
  };
}

export class CodeChefClient {
  async fetchProfile(
    username: string,
    memberId: string,
    existing: CodeChefStats | null,
    allowLiveFetch: boolean
  ): Promise<CodeChefSyncResult> {
    if (!allowLiveFetch) {
      if (existing) {
        return {
          stats: {
            ...existing,
            username,
            lastSyncedAt: new Date().toISOString(),
            syncStatus: 'ok',
            lastError: undefined,
          },
          contests: [],
        };
      }
      return {
        stats: {
          username,
          rating: null,
          highestRating: null,
          stars: null,
          globalRank: null,
          countryRank: null,
          solvedCount: 0,
          lastSyncedAt: new Date().toISOString(),
          syncStatus: 'ok',
        },
        contests: [],
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/json',
    };

    try {
      const [profileRes, recentRes] = await Promise.all([
        fetch(`https://www.codechef.com/users/${encodeURIComponent(username)}`, {
          headers,
          signal: controller.signal,
        }),
        fetch(
          `https://www.codechef.com/recent/user?user_handle=${encodeURIComponent(username)}&page=0`,
          {
            headers,
            signal: controller.signal,
          }
        ).catch(() => null),
      ]);

      if (!profileRes.ok) {
        throw new Error(`CodeChef profile HTTP ${profileRes.status}`);
      }
      const html = await profileRes.text();

      let recentAccepted: CodeChefStats['recentAccepted'];
      let recentCalendar: Record<string, number> | undefined;
      if (recentRes && recentRes.ok) {
        try {
          const json = (await recentRes.json()) as { content?: string };
          if (json.content) {
            recentAccepted = parseCodeChefRecentSubmissions(json.content);
            recentCalendar = parseCodeChefSubmissionCalendar(json.content);
          }
        } catch {
          // ignore recent activity parse error
        }
      }

      return parseCodeChefProfileHtml(
        html,
        username,
        memberId,
        existing,
        recentAccepted,
        recentCalendar
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
