/*
 * Redirects editors manage in Strapi (the redirects plugin, from the company template): an old address and where it
 * goes now, exact or a pattern. Pure code, used by the middleware on every page request, so a pattern is compiled once
 * and bad rows (empty, pointing at themselves, too long, invalid) are dropped instead of breaking the page they rescue.
 */

export interface RedirectRow {
  from: string;
  to: string;
  statusCode: 301 | 302 | 303 | 307 | 308;
  isRegex: boolean;
}

const VALID_STATUS = [301, 302, 303, 307, 308] as const;
// A long editor-written pattern can take ages to test (catastrophic backtracking) and stall every request.
const MAX_PATTERN = 200;
const compiled = new Map<string, RegExp | null>();

function pattern(from: string): RegExp | null {
  if (compiled.has(from)) return compiled.get(from)!;
  let re: RegExp | null = null;
  if (from.length > MAX_PATTERN) console.warn(`[redirects] pattern longer than ${MAX_PATTERN} characters, ignored: ${from.slice(0, 60)}`);
  else {
    try { re = new RegExp(`^${from}$`); } catch (err) { console.warn(`[redirects] invalid pattern "${from}", ignored: ${err}`); }
  }
  if (compiled.size > 2000) compiled.clear();
  compiled.set(from, re);
  return re;
}

/** The rows the website can use: complete, not pointing at themselves, and with a status Astro accepts. */
export function cleanRedirects(rows: unknown): RedirectRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r) => {
    const from = typeof r?.from === 'string' ? r.from.trim() : '';
    const to = typeof r?.to === 'string' ? r.to.trim() : '';
    if (!from || !to || from === to) return [];
    const statusCode = VALID_STATUS.includes(r.statusCode) ? r.statusCode : 301;
    return [{ from, to, statusCode, isRegex: Boolean(r.isRegex) }];
  });
}

/** Where this path should go, or null. A pattern's groups can be used in the target ($1). */
export function findRedirect(rows: RedirectRow[], pathname: string): { to: string; statusCode: RedirectRow['statusCode']; from: string } | null {
  for (const r of rows) {
    let to: string | null = null;
    if (r.isRegex) {
      const re = pattern(r.from);
      if (re?.test(pathname)) to = pathname.replace(re, r.to);
      // A pattern fills the target with the visitor's own text: "/go//evil.test" through "/$1" would become
      // "//evil.test", which browsers open as another site. A same-site target must stay on this site.
      if (to && r.to.startsWith('/') && /^[/\\][/\\]/.test(to)) to = null;
    } else if (r.from === pathname) to = r.to;
    if (to && to !== pathname) return { to, statusCode: r.statusCode, from: r.from };
  }
  return null;
}
