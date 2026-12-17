import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildClubHierarchy } from './clubHierarchy';
import { ClubHierarchyTree } from '../components/ClubHierarchyTree';

const CORE = [
  { id: 'core-001', name: 'Ananya Verma', title: 'ACM Chair', branch: 'CSE', academicYear: '2026', enrollmentId: 'BT23CSE001' },
];

const MENTORS = [
  { id: 'mentor-001', name: 'Vikram Nair', branch: 'CSE', academicYear: '2nd Year', enrollmentId: 'BT24CSE010' },
  { id: 'mentor-002', name: 'Riya Kapoor', branch: 'ECE', academicYear: '3rd Year', enrollmentId: 'BT23ECE005' },
];

const MEMBERS = [
  { id: 'm-1', name: 'Arjun Mehta', branch: 'CSE', academicYear: '2029', mentorId: 'mentor-001', enrollmentId: 'BT25CSE027' },
  { id: 'm-2', name: 'Kush Hariani', branch: 'CSE', academicYear: '2029', mentorId: 'mentor-001', enrollmentId: 'BT25CSE030' },
  { id: 'm-3', name: 'Sneha Rao', branch: 'ECE', academicYear: '2028', mentorId: 'mentor-002', enrollmentId: 'BT24ECE041' },
  { id: 'm-4', name: 'Devansh Joshi', branch: 'IT', academicYear: '2029', mentorId: null, membershipType: 'unofficial' },
  // Promoted mentor/core duplicate IDs should not create extra leaf cards
  { id: 'mentor-001', name: 'Vikram Nair', branch: 'CSE', academicYear: '2027' },
];

describe('buildClubHierarchy', () => {
  it('groups core, mentors, mentored members, and unassigned members into a deduplicated tree', () => {
    const tree = buildClubHierarchy({ coreMembers: CORE, mentors: MENTORS, members: MEMBERS });

    expect(tree.isSearching).toBe(false);
    expect(tree.coreMembers).toHaveLength(1);
    expect(tree.mentorBranches).toHaveLength(2);
    expect(tree.mentorYearGroups.map((g) => g.yearLabel)).toEqual([
      '3rd Year',
      '2nd Year',
    ]);
    expect(tree.mentorYearGroups[0]).toMatchObject({
      yearLabel: '3rd Year',
      mentorCount: 1,
      menteeCount: 1,
    });
    expect(tree.mentorYearGroups[1]).toMatchObject({
      yearLabel: '2nd Year',
      mentorCount: 1,
      menteeCount: 2,
    });
    expect(tree.mentorBranches[0].mentees.map((m) => m.name)).toEqual([
      'Arjun Mehta',
      'Kush Hariani',
    ]);
    expect(tree.mentorBranches[1].mentees.map((m) => m.name)).toEqual(['Sneha Rao']);
    expect(tree.unassignedBranch?.mentees.map((m) => m.name)).toEqual(['Devansh Joshi']);
    expect(tree.counts.clubTotal).toBe(7);
  });

  it('filters hierarchy branches by member name while keeping parent mentor paths visible', () => {
    const tree = buildClubHierarchy({
      coreMembers: CORE,
      mentors: MENTORS,
      members: MEMBERS,
      searchQuery: 'kush',
    });

    expect(tree.isSearching).toBe(true);
    expect(tree.coreMembers).toHaveLength(0);
    expect(tree.mentorBranches).toHaveLength(1);
    expect(tree.mentorBranches[0].mentor.name).toBe('Vikram Nair');
    expect(tree.mentorBranches[0].mentees.map((m) => m.name)).toEqual(['Kush Hariani']);
    expect(tree.mentorBranches[0].matchedMenteeIds.has('m-2')).toBe(true);
    expect(tree.unassignedBranch).toBeNull();
  });

  it('keeps mentor subtree visible when searching by mentor name', () => {
    const tree = buildClubHierarchy({
      coreMembers: CORE,
      mentors: MENTORS,
      members: MEMBERS,
      searchQuery: 'riya',
    });

    expect(tree.mentorBranches).toHaveLength(1);
    expect(tree.mentorBranches[0].mentorMatched).toBe(true);
    expect(tree.mentorBranches[0].mentees.map((m) => m.name)).toEqual(['Sneha Rao']);
  });

  it('renders ClubHierarchyTree collapsed by default', () => {
    const html = renderToStaticMarkup(
      createElement(ClubHierarchyTree, {
        coreMembers: CORE,
        mentors: MENTORS,
        members: MEMBERS,
      })
    );
    expect(html).toContain('ACM Core Leadership');
    expect(html).toContain('3rd Year Mentors');
    expect(html).toContain('2nd Year Mentors');
    expect(html).not.toContain('Vikram Nair');
    expect(html).not.toContain('Arjun Mehta');
    expect(html).not.toContain('Ananya Verma');
  });
});
