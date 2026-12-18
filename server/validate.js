/**
 * Input validation shared by the auth routes.
 *
 * Rules are deliberately simple and explainable: an email must look like an
 * email, and a password must be at least 8 characters with a letter and a
 * number. The same rules run in the browser as a hint, but the server is the
 * only place that decides.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function validEmail(email) {
  const value = normalizeEmail(email);
  return value.length >= 5 && value.length <= 254 && EMAIL_RE.test(value) && !value.includes('..');
}

/** Returns null when the password is fine, or a short reason code. */
export function passwordProblem(password) {
  const value = String(password || '');
  if (value.length < 8) return 'password_short';
  if (value.length > 200) return 'password_long';
  if (!/[A-Za-z\u0600-\u06FF]/.test(value)) return 'password_needs_letter';
  if (!/\d/.test(value)) return 'password_needs_digit';
  return null;
}

export const PASSWORD_HINT = 'At least 8 characters, with a letter and a number.';
