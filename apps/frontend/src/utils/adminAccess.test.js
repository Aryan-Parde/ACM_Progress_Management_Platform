import { describe, expect, it } from 'vitest';
import { filterNavItemsForUser, isMainAdminUser } from './adminAccess';

describe('adminAccess', () => {
  const coreNav = [
    { key: 'dashboard', label: 'Overview' },
    { key: 'members-admin', label: 'Member & Core Team' },
    { key: 'batches', label: 'Academic Batches', mainAdminOnly: true },
    { key: 'integrations', label: 'Integrations & Scoring', mainAdminOnly: true },
    { key: 'audit-logs', label: 'Audit Logs', mainAdminOnly: true },
    { key: 'settings', label: 'Settings' },
  ];

  it('grants main admin tabs only to core@acm.college.edu', () => {
    const mainAdmin = { id: 'core-001', role: 'core', email: 'core@acm.college.edu' };
    const secondaryCore = { id: 'core-002', role: 'core', email: 'aryan@college.edu' };
    const member = { id: 'm-1', role: 'member', email: 'core@acm.college.edu' };

    expect(isMainAdminUser(mainAdmin)).toBe(true);
    expect(isMainAdminUser(secondaryCore)).toBe(false);
    expect(isMainAdminUser(member)).toBe(false);

    expect(filterNavItemsForUser(coreNav, mainAdmin).map((i) => i.key)).toEqual([
      'dashboard',
      'members-admin',
      'batches',
      'integrations',
      'audit-logs',
      'settings',
    ]);

    expect(filterNavItemsForUser(coreNav, secondaryCore).map((i) => i.key)).toEqual([
      'dashboard',
      'members-admin',
      'settings',
    ]);
  });
});
