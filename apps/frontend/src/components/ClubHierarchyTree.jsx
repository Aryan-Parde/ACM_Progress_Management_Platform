import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Crown,
  GitBranch,
  GraduationCap,
  Search,
  Shield,
  User,
  Users,
  X,
} from 'lucide-react';
import { GlimpseCard } from './GlimpseCard';
import { StatusBadge } from './StatusBadge';
import { buildClubHierarchy } from '../utils/clubHierarchy';

function connectedPlatformLabels(platforms) {
  if (!platforms || typeof platforms !== 'object') return [];
  const labels = [];
  if (platforms.leetcode) labels.push('LC');
  if (platforms.codeforces) labels.push('CF');
  if (platforms.codechef) labels.push('CC');
  return labels;
}

function yearGroupBadgeTone(yearLabel) {
  const lower = String(yearLabel ?? '').toLowerCase();
  if (lower.includes('4th') || lower.includes('final')) {
    return 'bg-[#8E33FF]/12 text-[#5119B7] border-[#8E33FF]/25 dark:bg-[#8E33FF]/20 dark:text-[#C4B5FD] dark:border-[#8E33FF]/45';
  }
  if (lower.includes('3rd')) {
    return 'bg-[#006FEE]/12 text-[#0052CC] border-[#006FEE]/25 dark:bg-[#006FEE]/20 dark:text-[#93C5FD] dark:border-[#006FEE]/45';
  }
  if (lower.includes('2nd')) {
    return 'bg-[#00B8D9]/12 text-[#006C9C] border-[#00B8D9]/25 dark:bg-[#00B8D9]/20 dark:text-[#67E8F9] dark:border-[#00B8D9]/45';
  }
  return 'bg-slate-100 text-[#637381] border-slate-200 dark:bg-[#18181D] dark:text-[#CBD5E1] dark:border-[#2A2C36]';
}

function MemberLeafCard({ member, matched, isUnassigned = false }) {
  const platforms = connectedPlatformLabels(member.platforms);
  const tier =
    member.membershipType ?? (member.mentorId ? 'official' : 'unofficial');
  return (
    <div
      className={`rounded-lg border bg-[#F9FAFB] p-2.5 transition ${
        matched
          ? 'border-[#006FEE] bg-[#006FEE]/8 ring-2 ring-[#006FEE]/25'
          : 'border-slate-200/80'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <User
            className={`h-3.5 w-3.5 shrink-0 ${
              isUnassigned ? 'text-[#637381]' : 'text-[#006FEE]'
            }`}
          />
          <p className="truncate text-xs font-semibold text-[#1C252E]">
            {member.name}
          </p>
        </div>
        <StatusBadge status={member.status ?? 'active'} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#637381]">
        {member.enrollmentId && (
          <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#1C252E]">
            {member.enrollmentId}
          </span>
        )}
        <span>
          {member.branch} &middot; {member.academicYear}
        </span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
            tier === 'official'
              ? 'bg-[#006FEE]/12 text-[#0052CC]'
              : 'bg-slate-200/80 text-[#637381]'
          }`}
        >
          {tier === 'official' ? 'Official' : 'Unofficial'}
        </span>
        {platforms.length > 0 && (
          <span className="font-mono text-[10px] text-[#006C9C]">
            {platforms.join(' · ')}
          </span>
        )}
      </div>
    </div>
  );
}

export function ClubHierarchyTree({ coreMembers = [], mentors = [], members = [] }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState({});

  const hierarchy = useMemo(
    () =>
      buildClubHierarchy({
        coreMembers,
        mentors,
        members,
        searchQuery,
      }),
    [coreMembers, mentors, members, searchQuery]
  );

  const branchIds = useMemo(() => {
    const ids = [
      'root:core',
      ...hierarchy.mentorYearGroups.map((g) => g.id),
      ...hierarchy.mentorBranches.map((b) => b.id),
    ];
    if (hierarchy.unassignedBranch) ids.push(hierarchy.unassignedBranch.id);
    return ids;
  }, [hierarchy]);

  const isExpanded = (branchId) => {
    if (hierarchy.isSearching) return true;
    return Boolean(expandedIds[branchId]);
  };

  const toggleBranch = (branchId) => {
    if (hierarchy.isSearching) return;
    setExpandedIds((prev) => ({ ...prev, [branchId]: !prev[branchId] }));
  };

  const expandAll = () => {
    const next = {};
    for (const id of branchIds) next[id] = true;
    setExpandedIds(next);
  };
  const collapseAll = () => setExpandedIds({});

  return (
    <GlimpseCard delayMs={150} className="p-5">
      <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#006FEE]" />
            <h2 className="text-base font-semibold text-[#1C252E]">
              Club Hierarchy Tree
            </h2>
            <span className="rounded-full bg-[#006FEE]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#0052CC]">
              {hierarchy.counts.clubTotal} total
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#637381]">
            ACM Core ({hierarchy.counts.coreTotal}) &rarr; Mentors (
            {hierarchy.counts.mentorsTotal}) &rarr; Members (
            {hierarchy.counts.membersTotal})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[230px] flex-1 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#919EAB]" />
            <input
              type="search"
              aria-label="Search club members by name"
              placeholder="Search member, mentor, or core by name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-8 text-xs text-[#1C252E] placeholder:text-[#919EAB] focus:border-[#006FEE] focus:outline-none sm:w-72"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear hierarchy search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-2 rounded p-0.5 text-[#919EAB] hover:text-[#1C252E]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {!hierarchy.isSearching && branchIds.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={expandAll}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#637381] transition hover:bg-[#F4F6F8] hover:text-[#1C252E]"
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={collapseAll}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#637381] transition hover:bg-[#F4F6F8] hover:text-[#1C252E]"
              >
                Collapse All
              </button>
            </div>
          )}
        </div>
      </div>

      {hierarchy.isSearching && (
        <div className="mt-3 flex items-center justify-between rounded-lg bg-[#006FEE]/8 px-3 py-1.5 text-xs text-[#0052CC]">
          <span>
            Showing <strong>{hierarchy.counts.visibleCount}</strong> matching{' '}
            {hierarchy.counts.visibleCount === 1 ? 'person/branch' : 'people'} for &ldquo;
            {hierarchy.query}&rdquo;
          </span>
        </div>
      )}

      {hierarchy.counts.visibleCount === 0 ? (
        <div className="py-10 text-center text-sm text-[#637381]">
          No Core members, Mentors, or Club members matched &ldquo;{hierarchy.query}&rdquo;.
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {/* Level 0 Root Node: ACM Core */}
          <div className="rounded-xl border border-[#006FEE]/25 bg-gradient-to-r from-[#006FEE]/10 via-[#006FEE]/5 to-transparent p-3.5">
            <button
              type="button"
              onClick={() => toggleBranch('root:core')}
              className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/90 text-[#637381] shadow-xs dark:bg-[#18181D] dark:text-[#CBD5E1]">
                  {isExpanded('root:core') ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#006FEE] text-white shadow-xs">
                  <Crown className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#0052CC]">
                    ACM Core Leadership
                  </p>
                  <p className="text-[11px] text-[#637381]">
                    Root administrative tier overseeing all mentors and club cohorts
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-[#1C252E] shadow-xs dark:bg-[#18181D] dark:text-[#F8FAFC]">
                {hierarchy.coreMembers.length} Core
              </span>
            </button>

            {isExpanded('root:core') && hierarchy.coreMembers.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {hierarchy.coreMembers.map((core) => {
                  const matched = hierarchy.matchedCoreIds.has(core.id);
                  return (
                    <div
                      key={core.id}
                      className={`rounded-xl border bg-white p-3 transition ${
                        matched
                          ? 'border-[#006FEE] ring-2 ring-[#006FEE]/25'
                          : 'border-slate-200/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#1C252E]">
                            {core.name}
                          </p>
                          <p className="truncate text-[11px] font-medium text-[#0052CC]">
                            {core.title ?? 'ACM Core Coordinator'}
                          </p>
                        </div>
                        <StatusBadge status={core.status ?? 'active'} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#637381]">
                        {core.enrollmentId && (
                          <span className="rounded bg-[#F4F6F8] px-1.5 py-0.5 font-mono font-medium text-[#1C252E]">
                            {core.enrollmentId}
                          </span>
                        )}
                        <span>
                          {core.branch} &middot; {core.academicYear}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tree Trunk connecting Root -> Mentor Year Groups -> Mentor Branches -> Member Leaves */}
          {(hierarchy.mentorYearGroups.length > 0 || hierarchy.unassignedBranch) && (
            <div className="relative ml-4 space-y-4 border-l-2 border-slate-200 pl-5 sm:ml-6 sm:pl-6">
              {hierarchy.mentorYearGroups.map((yearGroup) => {
                const yearOpen = isExpanded(yearGroup.id);
                return (
                  <div key={yearGroup.id} className="relative">
                    {/* Horizontal year-tier connector */}
                    <span
                      aria-hidden="true"
                      className="absolute -left-5 top-5 h-0.5 w-5 bg-slate-200 sm:-left-6 sm:w-6"
                    />
                    <div className="rounded-xl border border-slate-200 bg-[#F9FAFB] p-3.5 dark:border-[#1F2028] dark:bg-[#0D0E13]">
                      <button
                        type="button"
                        onClick={() => toggleBranch(yearGroup.id)}
                        className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white text-[#637381] shadow-xs dark:bg-[#18181D] dark:text-[#CBD5E1]">
                            {yearOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${yearGroupBadgeTone(
                              yearGroup.yearLabel
                            )}`}
                          >
                            <GraduationCap className="h-3.5 w-3.5" />
                            {yearGroup.yearLabel} Mentors
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#637381] dark:text-[#CBD5E1]">
                          <span className="rounded-full bg-white px-2.5 py-0.5 shadow-xs dark:bg-[#18181D]">
                            {yearGroup.mentorCount}{' '}
                            {yearGroup.mentorCount === 1 ? 'mentor' : 'mentors'}
                          </span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 shadow-xs dark:bg-[#18181D]">
                            {yearGroup.menteeCount}{' '}
                            {yearGroup.menteeCount === 1 ? 'mentee' : 'mentees'}
                          </span>
                        </div>
                      </button>

                      {yearOpen && (
                        <div className="relative mt-3 ml-3 space-y-3 border-l-2 border-slate-200 pl-4 sm:ml-4 sm:pl-5">
                          {yearGroup.branches.map((branch) => {
                            const open = isExpanded(branch.id);
                            const { mentor } = branch;
                            return (
                              <div key={branch.id} className="relative">
                                <span
                                  aria-hidden="true"
                                  className="absolute -left-4 top-5 h-0.5 w-4 bg-slate-200 sm:-left-5 sm:w-5"
                                />
                                <div
                                  className={`rounded-xl border bg-white p-3.5 transition ${
                                    branch.mentorMatched
                                      ? 'border-[#006FEE] ring-2 ring-[#006FEE]/25'
                                      : 'border-slate-200/80'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleBranch(branch.id)}
                                    className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#F4F6F8] text-[#637381]">
                                        {open ? (
                                          <ChevronDown className="h-4 w-4" />
                                        ) : (
                                          <ChevronRight className="h-4 w-4" />
                                        )}
                                      </span>
                                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#8E33FF]/12 text-[#5119B7]">
                                        <Shield className="h-4 w-4" />
                                      </div>
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="truncate text-sm font-semibold text-[#1C252E]">
                                            {mentor.name}
                                          </span>
                                          <span className="rounded-full bg-[#8E33FF]/12 px-2 py-0.5 text-[10px] font-semibold text-[#5119B7]">
                                            Mentor
                                          </span>
                                          {mentor.enrollmentId && (
                                            <span className="rounded bg-[#F4F6F8] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#1C252E]">
                                              {mentor.enrollmentId}
                                            </span>
                                          )}
                                        </div>
                                        <p className="truncate text-[11px] text-[#637381]">
                                          {mentor.branch} &middot; {mentor.academicYear}
                                          {Array.isArray(mentor.specialization) &&
                                          mentor.specialization.length > 0
                                            ? ` · ${mentor.specialization.join(', ')}`
                                            : ''}
                                        </p>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                      <span className="rounded-full bg-[#F4F6F8] px-2.5 py-0.5 text-[11px] font-semibold text-[#637381]">
                                        {branch.totalMenteeCount}{' '}
                                        {branch.totalMenteeCount === 1
                                          ? 'mentee'
                                          : 'mentees'}
                                      </span>
                                      <StatusBadge status={mentor.status ?? 'active'} />
                                    </div>
                                  </button>

                                  {open && (
                                    <div className="mt-3 ml-3 border-l-2 border-slate-200 pl-4 sm:ml-4 sm:pl-5">
                                      {branch.mentees.length === 0 ? (
                                        <p className="py-1 text-xs italic text-[#919EAB]">
                                          No mentees assigned yet.
                                        </p>
                                      ) : (
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                                          {branch.mentees.map((member) => (
                                            <MemberLeafCard
                                              key={member.id}
                                              member={member}
                                              matched={branch.matchedMenteeIds.has(
                                                member.id
                                              )}
                                            />
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {hierarchy.unassignedBranch && (
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-5 top-5 h-0.5 w-5 bg-slate-200 sm:-left-6 sm:w-6"
                  />
                  <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                    <button
                      type="button"
                      onClick={() => toggleBranch(hierarchy.unassignedBranch.id)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#F4F6F8] text-[#637381]">
                          {isExpanded(hierarchy.unassignedBranch.id) ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFAB00]/15 text-[#B76E00]">
                          <Users className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-[#1C252E]">
                            Unassigned &amp; Independent Members
                          </p>
                          <p className="text-[11px] text-[#637381]">
                            Members not currently mapped to a mentor group
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-[#F4F6F8] px-2.5 py-0.5 text-[11px] font-semibold text-[#637381]">
                        {hierarchy.unassignedBranch.totalMenteeCount} members
                      </span>
                    </button>

                    {isExpanded(hierarchy.unassignedBranch.id) && (
                      <div className="mt-3 ml-3 border-l-2 border-slate-200 pl-4 sm:ml-4 sm:pl-5">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                          {hierarchy.unassignedBranch.mentees.map((member) => (
                            <MemberLeafCard
                              key={member.id}
                              member={member}
                              matched={hierarchy.unassignedBranch.matchedMenteeIds.has(
                                member.id
                              )}
                              isUnassigned
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </GlimpseCard>
  );
}
