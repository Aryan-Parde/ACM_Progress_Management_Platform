export const STUDY_YEAR_OPTIONS = [
  { value: '1st', label: '1st Year' },
  { value: '2nd', label: '2nd Year' },
  { value: '3rd', label: '3rd Year' },
  { value: '4th', label: '4th Year' },
];

export function normalizeStudyYear(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!cleaned) return '';
  if (cleaned === '1' || cleaned.startsWith('1st') || cleaned.includes('first')) return '1st';
  if (cleaned === '2' || cleaned.startsWith('2nd') || cleaned.includes('second')) return '2nd';
  if (cleaned === '3' || cleaned.startsWith('3rd') || cleaned.includes('third')) return '3rd';
  if (cleaned === '4' || cleaned.startsWith('4th') || cleaned.includes('fourth')) return '4th';
  return '';
}

export function inferStudyYear(user) {
  return normalizeStudyYear(user?.year) || normalizeStudyYear(user?.academicYear) || '';
}
