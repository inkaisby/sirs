/**
 * Utility Sanitasi & Pencegahan Cross-Site Scripting (XSS)
 * RSUD Dr. M. Soewandhie Surabaya
 */

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeInput(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[<>'";\\]/g, '')
    .trim();
}
