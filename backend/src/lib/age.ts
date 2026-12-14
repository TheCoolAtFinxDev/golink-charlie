export const MIN_AGE = 18;

/**
 * Validate a YYYY-MM-DD date of birth and check the person is at least MIN_AGE today.
 * Returns the normalised date on success.
 */
export function isAdult(dateOfBirth: unknown, today = new Date()): { ok: true; dob: string } | { ok: false; error: string } {
  if (typeof dateOfBirth !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
    return { ok: false, error: 'dateOfBirth must be YYYY-MM-DD' };
  }
  const [y, m, d] = dateOfBirth.split('-').map(Number);
  const dob = new Date(Date.UTC(y, m - 1, d));
  if (dob.getUTCFullYear() !== y || dob.getUTCMonth() !== m - 1 || dob.getUTCDate() !== d) {
    return { ok: false, error: 'dateOfBirth is not a valid date' };
  }
  if (y < 1900 || dob > today) return { ok: false, error: 'dateOfBirth is out of range' };

  let age = today.getUTCFullYear() - y;
  const beforeBirthday = today.getUTCMonth() < m - 1 || (today.getUTCMonth() === m - 1 && today.getUTCDate() < d);
  if (beforeBirthday) age--;
  if (age < MIN_AGE) return { ok: false, error: `You must be ${MIN_AGE} or older to use GoLink` };
  return { ok: true, dob: dateOfBirth };
}
