export const MAIN_ADMIN_EMAIL = 'core@acm.college.edu';

export const MAIN_ADMIN_ONLY_TABS = new Set([
  'batches',
  'integrations',
  'audit-logs',
]);

export function isMainAdminUser(user) {
  if (!user || user.role !== 'core') return false;
  if (typeof user.isMainAdmin === 'boolean') return user.isMainAdmin;
  return String(user.email ?? '').trim().toLowerCase() === MAIN_ADMIN_EMAIL;
}

export function filterNavItemsForUser(items, user) {
  const mainAdmin = isMainAdminUser(user);
  return items.filter((item) => !item.mainAdminOnly || mainAdmin);
}
