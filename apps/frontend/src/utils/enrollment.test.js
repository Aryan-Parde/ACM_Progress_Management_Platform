import { describe, expect, it } from 'vitest';
import { normalizeEnrollmentId, parseEnrollmentId } from './enrollment';

describe('enrollment utilities', () => {
  it('normalizes lowercase and padded Enrollment IDs and extracts metadata', () => {
    expect(normalizeEnrollmentId('  bt25cse027 ')).toBe('BT25CSE027');

    const parsed = parseEnrollmentId('bt25cse027');
    expect(parsed.valid).toBe(true);
    expect(parsed.normalized).toBe('BT25CSE027');
    expect(parsed.error).toBeNull();
    expect(parsed.parts).toEqual({
      program: 'BT',
      yearDigits: '25',
      enrollmentYear: 2025,
      department: 'CSE',
      studentNumber: '027',
    });
  });

  it('rejects malformed, out-of-range year, and zero roll Enrollment IDs', () => {
    expect(parseEnrollmentId('').valid).toBe(false);
    expect(parseEnrollmentId('bt25').valid).toBe(false);
    expect(parseEnrollmentId('BT25C027').valid).toBe(false);
    expect(parseEnrollmentId('BT99CSE027').valid).toBe(false);
    expect(parseEnrollmentId('BT25CSE000').valid).toBe(false);
    expect(parseEnrollmentId('MT24AIDS012').valid).toBe(true);
  });
});
