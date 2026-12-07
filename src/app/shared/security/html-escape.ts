/**
 * Escape a value for interpolation into an HTML string.
 *
 * Print popups build HTML with template strings and write it with
 * `document.write`, which bypasses Angular's sanitiser. Patient-entered text
 * (name, remarks, … — some typed on the public website or WhatsApp bot) must
 * go through this, or a name like `<img src=x onerror=…>` runs as script in a
 * window that shares our origin and can read the session token.
 */
const MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (c) => MAP[c]);
}
