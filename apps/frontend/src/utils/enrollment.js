export const ENROLLMENT_ID_RE = /^([A-Z]{2})(\d{2})([A-Z]{2,6})(\d{3})$/;

export function normalizeEnrollmentId(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

export function parseEnrollmentId(value) {
  const cleaned = normalizeEnrollmentId(value);
  if (!cleaned) {
    return {
      valid: false,
      normalized: '',
      error: 'Enrollment ID is required (BT25CSE027).',
      parts: null,
    };
  }

  const match = ENROLLMENT_ID_RE.exec(cleaned);
  if (!match) {
    return {
      valid: false,
      normalized: cleaned,
      error: 'Use format BT25CSE027 (2-letter program + 2-digit year + dept + 3-digit roll).',
      parts: null,
    };
  }

  const [, program, yearDigits, department, studentNumber] = match;
  const yy = Number(yearDigits);
  const seq = Number(studentNumber);

  if (yy < 15 || yy > 35) {
    return {
      valid: false,
      normalized: cleaned,
      error: 'Enrollment year must be between 15 and 35 (25 for 2025).',
      parts: null,
    };
  }

  if (seq < 1) {
    return {
      valid: false,
      normalized: cleaned,
      error: 'Student roll number must be between 001 and 999.',
      parts: null,
    };
  }

  return {
    valid: true,
    normalized: cleaned,
    error: null,
    parts: {
      program,
      yearDigits,
      enrollmentYear: 2000 + yy,
      department,
      studentNumber,
    },
  };
}
