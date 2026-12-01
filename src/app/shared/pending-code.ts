// An invite code picked up from a /try/:code link, kept in this browser until the organiser's first crawl
// uses it (the wizard redeems it straight after creating the crawl). Storage can throw in private windows,
// so every access is guarded and the app works without it (the code box on Crawl Setup still takes it).
const KEY = 'crawlr.pendingCode';

export function getPendingCode(): string {
  try { return (localStorage.getItem(KEY) || '').trim(); } catch { return ''; }
}

export function setPendingCode(code: string) {
  try { localStorage.setItem(KEY, code.trim().toUpperCase()); } catch { /* private window */ }
}

export function clearPendingCode() {
  try { localStorage.removeItem(KEY); } catch { /* private window */ }
}

/** Only same-site paths (never //host or a full URL) are allowed as a ?next= target after login. */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null;
  return next;
}
