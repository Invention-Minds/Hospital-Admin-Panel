/**
 * Wipe everything the signed-in user left in the browser.
 *
 * Logout used to remove only a few keys, leaving the cached patient list
 * (`appointments`: names, phones, emails), user ids and other per-user data
 * on shared ward / front-desk PCs. This clears ALL of localStorage and
 * sessionStorage except a short allowlist of device settings that are not
 * about any user (TV-screen preferences, the public menu's diet choice) and
 * the one-shot message the login page shows after an automatic sign-out.
 */
const KEEP_PREFIXES = ['tv-'];
const KEEP_KEYS = new Set(['dm-public-menu-diet', 'logoutReason']);

export function clearSessionData(): void {
  if (typeof window === 'undefined') return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && !KEEP_KEYS.has(k) && !KEEP_PREFIXES.some((p) => k.startsWith(p))) localStorage.removeItem(k);
    }
  } catch { /* storage unavailable */ }
  try {
    sessionStorage.clear();
  } catch { /* storage unavailable */ }
}
