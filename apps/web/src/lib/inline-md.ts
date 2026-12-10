/** Tiny inline markdown for content modules: [text](href) and **bold**. Everything else is escaped. Output is for set:html. */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Links an editor may write: a page on this site (/..., not //), #, http(s), mailto: and tel:. Others stay plain text. */
const SAFE_HREF = /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i;

export function inline(md: string): string {
  return esc(md)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole: string, text: string, href: string) => {
      if (!SAFE_HREF.test(href)) return whole; // javascript: and the like: left as the editor wrote it, never a link
      const external = /^https?:/i.test(href);
      return `<a href="${href}"${external ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}
