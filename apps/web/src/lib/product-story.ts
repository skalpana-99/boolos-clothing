import type { ProductImage } from '@surge/ports';
import type { Media } from './cms.ts';

/*
 * Product stories from the CMS ("Product story", matched by the product's storefront uid): the marketing half of a
 * product. Price, stock and sizes always come from the ERP; the name too, unless the story gives a title of its own.
 * A product without a story shows its ERP text and
 * ERP photos. Only pure functions here (tested in test/product-story.test.ts); cms.productStories() reads them.
 */

export interface GalleryItem { source: 'erp' | 'upload'; erpImage: string | null; file: Media | null; alt: string | null; hidden: boolean | null }
export interface Fact { label: string; value: string }
export interface FeatureTile { title: string; lucide: string | null; image: { file: Media | null; alt: string | null } | null }
export interface ProductStory {
  storefrontUid: string;
  handle: string | null;
  /** The name shown on the website instead of the ERP's (empty keeps the ERP's name). */
  title: string | null;
  tagline: string | null;
  /** A new name, not "description": the older text field of that name can't turn into rich text in place. */
  longDescription: Block[] | null;
  facts: Fact[] | null;
  featureTiles: FeatureTile[] | null;
  gallery: GalleryItem[] | null;
  preOrderNote: Block[] | null;
  seo: { metaTitle: string | null; metaDescription: string | null } | null;
}

/** Same image whether the address is relative or absolute (the ERP's and the CMS's copies can differ in host). */
const imageKey = (url: string) => {
  const u = new URL(url, 'http://x');
  return u.pathname + u.search;
};

/**
 * The photos to show, in order: the story's gallery (ERP photos it keeps, uploads it adds; hidden ones left out), then
 * any ERP photo the gallery doesn't mention yet, so a new ERP photo shows without anyone editing the story. An ERP
 * photo the ERP no longer has is dropped. No gallery: the ERP photos as they are.
 */
export function mergeGallery(gallery: GalleryItem[] | null | undefined, erp: ProductImage[], toUrl: (m: Media | null) => string | null): ProductImage[] {
  if (!gallery?.length) return erp;
  const byKey = new Map(erp.map((i) => [imageKey(i.url), i]));
  const mentioned = new Set<string>();
  const out: ProductImage[] = [];
  for (const g of gallery) {
    if (g.source === 'erp') {
      const key = g.erpImage ? imageKey(g.erpImage) : '';
      const image = byKey.get(key);
      if (!image) continue;
      mentioned.add(key);
      if (!g.hidden) out.push({ url: image.url, alt: g.alt?.trim() || image.alt });
    } else {
      const url = toUrl(g.file);
      if (url && !g.hidden) out.push({ url, alt: g.alt?.trim() || g.file?.alternativeText || '' });
    }
  }
  for (const i of erp) if (!mentioned.has(imageKey(i.url))) out.push(i);
  return out;
}

// ---- Strapi rich text ("blocks") to HTML: built from the typed nodes with every text escaped, so no HTML an editor
// types can reach the page. Headings start at h3 (the page has its h1 and h2).

type Inline = { type: 'text'; text: string; bold?: boolean; italic?: boolean; underline?: boolean; strikethrough?: boolean; code?: boolean } | { type: 'link'; url: string; children: Inline[] };
export type Block =
  | { type: 'paragraph' | 'quote'; children: Inline[] }
  | { type: 'heading'; level: number; children: Inline[] }
  | { type: 'list'; format: 'ordered' | 'unordered'; children: { type: 'list-item'; children: Inline[] }[] }
  | { type: string; children?: unknown[] };

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeHref = (url: string) => (/^(https?:|mailto:|\/(?!\/))/i.test(url.trim()) ? url.trim() : null);

function inline(nodes: Inline[] = []): string {
  return nodes.map((n) => {
    if (n.type === 'link') {
      const href = safeHref(n.url);
      return href ? `<a href="${escape(href)}">${inline(n.children)}</a>` : inline(n.children);
    }
    let t = escape(n.text ?? '').replace(/\n/g, '<br>');
    if (n.code) t = `<code>${t}</code>`;
    if (n.bold) t = `<strong>${t}</strong>`;
    if (n.italic) t = `<em>${t}</em>`;
    if (n.underline) t = `<u>${t}</u>`;
    if (n.strikethrough) t = `<s>${t}</s>`;
    return t;
  }).join('');
}

export function blocksToHtml(blocks: Block[] | null | undefined): string {
  return (blocks ?? []).map((b) => {
    const kids = (b.children ?? []) as Inline[];
    if (b.type === 'paragraph') return inline(kids).trim() ? `<p>${inline(kids)}</p>` : '';
    if (b.type === 'quote') return `<blockquote><p>${inline(kids)}</p></blockquote>`;
    if (b.type === 'heading') {
      const level = Math.min(6, Math.max(3, Number((b as { level: number }).level) + 2));
      return `<h${level}>${inline(kids)}</h${level}>`;
    }
    if (b.type === 'list') {
      const tag = (b as { format: string }).format === 'ordered' ? 'ol' : 'ul';
      return `<${tag}>${(b.children as { children: Inline[] }[]).map((li) => `<li>${inline(li.children)}</li>`).join('')}</${tag}>`;
    }
    return ''; // images and code blocks aren't used on product pages
  }).join('');
}

/** The product's name on the website: the story's own title when one is set, else the ERP's. Orders keep the ERP's. */
export const storyTitle = (story: Pick<ProductStory, 'title'> | null | undefined, erpTitle: string) => story?.title?.trim() || erpTitle;
