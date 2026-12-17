export function normalizeMentorYearLabel(academicYear) {
  const cleaned = String(academicYear ?? '').trim();
  return cleaned || 'Other Year';
}

function mentorYearSortKey(yearLabel) {
  const lower = yearLabel.toLowerCase();
  if (lower.includes('4th') || lower.includes('fourth') || lower.includes('final')) return 10;
  if (lower.includes('3rd') || lower.includes('third')) return 20;
  if (lower.includes('2nd') || lower.includes('second')) return 30;
  if (lower.includes('1st') || lower.includes('first')) return 40;
  const yearNum = /^\d{4}$/.exec(yearLabel);
  if (yearNum) return 100 + Number(yearNum[0]);
  if (lower === 'other year') return 9999;
  return 500;
}

export function matchesUserQuery(user, rawQuery) {
  const query = String(rawQuery ?? '')
    .trim()
    .toLowerCase();
  if (!query) return true;

  const haystack = [
    user?.name,
    user?.enrollmentId,
    user?.email,
    user?.branch,
    user?.academicYear,
    user?.title,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return haystack.includes(query);
}

export function buildClubHierarchy({
  coreMembers = [],
  mentors = [],
  members = [],
  searchQuery = '',
}) {
  const query = String(searchQuery ?? '').trim();
  const isSearching = query.length > 0;

  const coreIds = new Set(coreMembers.map((c) => c.id));
  const mentorIds = new Set(mentors.map((m) => m.id));
  const pureMembers = members.filter(
    (m) => !coreIds.has(m.id) && !mentorIds.has(m.id)
  );

  const visibleCore = isSearching
    ? coreMembers.filter((c) => matchesUserQuery(c, query))
    : coreMembers;

  const menteesByMentor = new Map();
  const unassigned = [];
  for (const member of pureMembers) {
    if (member.mentorId && mentorIds.has(member.mentorId)) {
      const bucket = menteesByMentor.get(member.mentorId) ?? [];
      bucket.push(member);
      menteesByMentor.set(member.mentorId, bucket);
    } else {
      unassigned.push(member);
    }
  }

  const mentorBranches = [];
  let visibleMenteeCount = 0;

  for (const mentor of mentors) {
    const allMentees = menteesByMentor.get(mentor.id) ?? [];
    const mentorMatched = isSearching && matchesUserQuery(mentor, query);
    const matchingMentees = isSearching
      ? allMentees.filter((m) => matchesUserQuery(m, query))
      : allMentees;

    if (isSearching && !mentorMatched && matchingMentees.length === 0) {
      continue;
    }

    const displayedMentees =
      isSearching && matchingMentees.length > 0 ? matchingMentees : allMentees;

    visibleMenteeCount += displayedMentees.length;
    mentorBranches.push({
      id: mentor.id,
      type: 'mentor',
      mentor,
      mentorMatched,
      totalMenteeCount: allMentees.length,
      mentees: displayedMentees,
      matchedMenteeIds: new Set(
        isSearching ? matchingMentees.map((m) => m.id) : []
      ),
    });
  }

  const matchingUnassigned = isSearching
    ? unassigned.filter((m) => matchesUserQuery(m, query))
    : unassigned;

  const unassignedBranch =
    matchingUnassigned.length > 0
      ? {
          id: 'unassigned',
          type: 'unassigned',
          totalMenteeCount: unassigned.length,
          mentees: matchingUnassigned,
          matchedMenteeIds: new Set(
            isSearching ? matchingUnassigned.map((m) => m.id) : []
          ),
        }
      : null;

  const totalMembersCount =
    coreMembers.length + mentors.length + pureMembers.length;
  const visibleCount =
    visibleCore.length +
    mentorBranches.length +
    visibleMenteeCount +
    matchingUnassigned.length;

  const groupedByYear = new Map();
  for (const branch of mentorBranches) {
    const yearLabel = normalizeMentorYearLabel(branch.mentor?.academicYear);
    const group = groupedByYear.get(yearLabel) ?? [];
    group.push(branch);
    groupedByYear.set(yearLabel, group);
  }

  const mentorYearGroups = Array.from(groupedByYear.entries())
    .sort(([a], [b]) => {
      const diff = mentorYearSortKey(a) - mentorYearSortKey(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    })
    .map(([yearLabel, branches]) => ({
      id: `year:${yearLabel}`,
      yearLabel,
      mentorCount: branches.length,
      menteeCount: branches.reduce((sum, b) => sum + b.totalMenteeCount, 0),
      branches,
    }));

  return {
    isSearching,
    query,
    coreMembers: visibleCore,
    matchedCoreIds: new Set(isSearching ? visibleCore.map((c) => c.id) : []),
    mentorYearGroups,
    mentorBranches,
    unassignedBranch,
    counts: {
      coreTotal: coreMembers.length,
      mentorsTotal: mentors.length,
      membersTotal: pureMembers.length,
      clubTotal: totalMembersCount,
      visibleCount,
    },
  };
}
