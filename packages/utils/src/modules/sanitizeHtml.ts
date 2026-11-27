import DOMPurify from 'dompurify';

/** Filter HTML produced from user documents while retaining ordinary HTML formatting. */
export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}
