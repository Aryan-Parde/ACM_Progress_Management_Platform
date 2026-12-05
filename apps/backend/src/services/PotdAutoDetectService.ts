import crypto from 'node:crypto';
import type {
  MemberCpProfile,
  PlatformName,
  PotdRecord,
  PotdSubmission,
} from '@acm-codehub/shared';
import type { DataRepository } from './DataRepository.js';
import type { AuditService } from './AuditService.js';

export interface AutoDetectedMatch {
  platform: PlatformName;
  proofUrl: string;
  submittedAt: string;
  lang?: string;
  isLate: boolean;
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function extractLeetCodeSlug(url: string): string | null {
  const m = url.match(/leetcode\.com\/problems\/([^/?#]+)/i);
  return m ? m[1].toLowerCase() : null;
}

export function extractCodeforcesKey(
  url: string
): { contestId: number; index: string } | null {
  const m =
    url.match(/codeforces\.com\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)/i) ??
    url.match(/codeforces\.com\/(?:contest|gym)\/(\d+)\/problem\/([A-Za-z0-9]+)/i);
  if (!m) return null;
  return { contestId: Number(m[1]), index: m[2].toUpperCase() };
}

export function extractCodeChefCode(url: string): string | null {
  const m = url.match(/codechef\.com\/(?:[^/]+\/)?problems\/([A-Za-z0-9_]+)/i);
  return m ? m[1].toUpperCase() : null;
}

function parseIstDateMs(value: string): number {
  if (/Z$|[+-]\d{2}:\d{2}$/.test(value)) {
    return Date.parse(value);
  }
  return Date.parse(`${value}+05:30`);
}

export function findMatchingSubmissionForPotd(
  potd: PotdRecord,
  profile: MemberCpProfile
): AutoDetectedMatch | null {
  // Allow a 6h buffer before IST midnight on potd.date to handle timezone boundary
  const windowStartMs = Date.parse(`${potd.date}T00:00:00+05:30`) - 6 * 3600_000;
  const deadlineMs = parseIstDateMs(potd.deadline);
  const normPotdTitle = normalizeTitle(potd.title);

  // 1. LeetCode check
  const lcSlug = extractLeetCodeSlug(potd.url);
  if (
    (potd.platform === 'LeetCode' || lcSlug !== null) &&
    profile.leetcode?.recentSubmissions?.length
  ) {
    const matches = profile.leetcode.recentSubmissions
      .map((sub) => ({
        sub,
        ms: Number(sub.timestamp) * 1000,
      }))
      .filter(({ sub, ms }) => {
        if (!Number.isFinite(ms) || ms < windowStartMs) return false;
        if (lcSlug && sub.titleSlug.toLowerCase() === lcSlug) return true;
        return normalizeTitle(sub.title) === normPotdTitle;
      })
      .sort((a, b) => a.ms - b.ms);

    if (matches.length > 0) {
      const earliest = matches[0];
      return {
        platform: 'LeetCode',
        proofUrl: `https://leetcode.com/problems/${earliest.sub.titleSlug}/`,
        submittedAt: new Date(earliest.ms).toISOString(),
        lang: earliest.sub.lang,
        isLate: Number.isFinite(deadlineMs) ? earliest.ms > deadlineMs : false,
      };
    }
  }

  // 2. Codeforces check
  const cfKey = extractCodeforcesKey(potd.url);
  if (
    (potd.platform === 'Codeforces' || cfKey !== null) &&
    profile.codeforces?.recentAccepted?.length
  ) {
    const matches = profile.codeforces.recentAccepted
      .map((sub) => ({
        sub,
        ms: sub.timestamp * 1000,
      }))
      .filter(({ sub, ms }) => {
        if (!Number.isFinite(ms) || ms < windowStartMs) return false;
        if (
          cfKey &&
          sub.contestId === cfKey.contestId &&
          sub.index.toUpperCase() === cfKey.index
        ) {
          return true;
        }
        return normalizeTitle(sub.title) === normPotdTitle;
      })
      .sort((a, b) => a.ms - b.ms);

    if (matches.length > 0) {
      const earliest = matches[0];
      return {
        platform: 'Codeforces',
        proofUrl: earliest.sub.url || potd.url,
        submittedAt: new Date(earliest.ms).toISOString(),
        lang: earliest.sub.lang,
        isLate: Number.isFinite(deadlineMs) ? earliest.ms > deadlineMs : false,
      };
    }
  }

  // 3. CodeChef check (recent accepted submissions with timestamps, falling back to solvedProblemCodes)
  const ccCode = extractCodeChefCode(potd.url);
  if ((potd.platform === 'CodeChef' || ccCode !== null) && ccCode) {
    if (profile.codechef?.recentAccepted?.length) {
      const matches = profile.codechef.recentAccepted
        .map((sub) => ({ sub, ms: sub.timestamp * 1000 }))
        .filter(({ sub, ms }) => {
          if (!Number.isFinite(ms) || ms < windowStartMs) return false;
          return sub.problemCode.toUpperCase() === ccCode;
        })
        .sort((a, b) => a.ms - b.ms);

      if (matches.length > 0) {
        const earliest = matches[0];
        return {
          platform: 'CodeChef',
          proofUrl: earliest.sub.url || potd.url,
          submittedAt: new Date(earliest.ms).toISOString(),
          lang: earliest.sub.lang,
          isLate: Number.isFinite(deadlineMs) ? earliest.ms > deadlineMs : false,
        };
      }
    } else if (profile.codechef?.solvedProblemCodes?.includes(ccCode)) {
      const nowMs = Date.now();
      return {
        platform: 'CodeChef',
        proofUrl: potd.url,
        submittedAt: new Date(nowMs).toISOString(),
        isLate: Number.isFinite(deadlineMs) ? nowMs > deadlineMs : false,
      };
    }
  }

  return null;
}

export class PotdAutoDetectService {
  constructor(
    private readonly repo: DataRepository,
    private readonly audit?: AuditService
  ) {}

  async detectForMember(
    memberId: string,
    profile: MemberCpProfile,
    targetDate?: string
  ): Promise<{
    detected: PotdSubmission[];
    alreadyVerified: PotdSubmission[];
    checkedPotds: number;
  }> {
    const [potdHistory, existingSubs, member] = await Promise.all([
      this.repo.getPotdHistory(),
      this.repo.getMemberSubmissions(memberId),
      this.repo.getMemberById(memberId),
    ]);

    const istNow = new Date(Date.now() + 5.5 * 3600_000);
    const todayStr = istNow.toISOString().slice(0, 10);
    const minWindowDate = new Date(istNow.getTime() - 2 * 86400_000)
      .toISOString()
      .slice(0, 10);

    const candidatePotds = potdHistory.filter((p) => {
      if (p.status !== 'published') return false;
      if (targetDate) return p.date === targetDate;
      return p.date >= minWindowDate && p.date <= todayStr;
    });

    if (candidatePotds.length === 0) {
      return { detected: [], alreadyVerified: [], checkedPotds: 0 };
    }

    const subByPotd = new Map(existingSubs.map((s) => [s.potdId, s]));
    const detected: PotdSubmission[] = [];
    const alreadyVerified: PotdSubmission[] = [];
    let updatedSubs = [...existingSubs];

    for (const potd of candidatePotds) {
      const prev = subByPotd.get(potd.id);
      if (prev && prev.status === 'Verified') {
        alreadyVerified.push(prev);
        continue;
      }

      const match = findMatchingSubmissionForPotd(potd, profile);
      if (!match) continue;

      const nowIso = new Date().toISOString();
      const nextSub: PotdSubmission = {
        id: prev?.id ?? `sub-${crypto.randomUUID().slice(0, 8)}`,
        potdId: potd.id,
        date: potd.date,
        memberId,
        potdTitle: potd.title,
        status: match.isLate ? 'Late' : 'Verified',
        proofUrl: match.proofUrl,
        notes:
          prev?.notes ||
          `Auto-detected from ${match.platform}${match.lang ? ` (${match.lang})` : ''}`,
        submittedAt: match.submittedAt,
        verifiedBy: 'system:auto-detect',
        verifiedAt: nowIso,
        verifierComment: `Auto-detected accepted submission on ${match.platform}${match.isLate ? ' (after deadline)' : ''}`,
        isLate: match.isLate,
        autoDetected: true,
        detectedPlatform: match.platform,
      };

      updatedSubs = [
        nextSub,
        ...updatedSubs.filter((s) => s.potdId !== potd.id),
      ];
      detected.push(nextSub);

      await this.repo.createNotification({
        recipientId: memberId,
        type: 'potd_verified',
        title: `POTD Auto-Detected: ${potd.title}`,
        message: `Your accepted ${match.platform} submission for ${potd.date} was automatically detected and recorded.`,
        link: '/potd',
      });

      if (this.audit && member) {
        await this.audit.log(member, 'potd.auto_detect', 'submission', nextSub.id, {
          potdId: potd.id,
          platform: match.platform,
          isLate: match.isLate,
        });
      }
    }

    if (detected.length > 0) {
      await this.repo.saveMemberSubmissions(memberId, updatedSubs);
    }

    return { detected, alreadyVerified, checkedPotds: candidatePotds.length };
  }
}
