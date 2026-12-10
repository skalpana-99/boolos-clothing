/*
 * Pages from Strapi: the block types a page is made of (apps/cms/src/components/blocks), what to ask Strapi for so
 * every block arrives whole, and the small rules that turn a block's settings into what the shop shows.
 * Products, prices, counts and discounts never come from here: the blocks only say which ones, and shop() answers.
 */
import type { BrowseQuery } from '@surge/ports';
import type { Media } from './cms.ts';

export interface Link { label: string; href: string }
export interface BannerCopy { href: string; eyebrow: string | null; headline: string; body: string | null; cta: string; tone: 'ink' | 'sand'; plain: boolean }

interface Base { id: number }
export interface Hotspot {
  pinNumber: number;
  xPercent: number;
  yPercent: number;
  productHandle: string;
  label?: string;
}

export interface ShopTheLookBlock {
  __component: 'blocks.shop-the-look';
  eyebrow?: string;
  heading: string;
  description?: string;
  image?: { file?: Media; alt?: string } | null;
  imageUrl?: string;
  hotspots: Hotspot[];
}

export type Block = Base & (
  | ShopTheLookBlock
  | { __component: 'blocks.banners'; label: string | null; banners: { eyebrow: string | null; headline: string; body: string | null; ctaLabel: string; href: string; tone: 'ink' | 'sand'; secondLineSameColour: boolean | null }[]; stackOnPhones: boolean | null }
  | { __component: 'blocks.quick-links'; label: string | null; links: { label: string; sublabel: string | null; href: string; highlighted: boolean | null }[] }
  | ({ __component: 'blocks.product-grid' } & ProductGridBlock)
  | { __component: 'blocks.category-tiles'; heading: string; viewAllLabel: string | null; viewAllHref: string | null; collection: string | null; tiles: CategoryTileBlock[] }
  | { __component: 'blocks.trust-strip'; label: string | null; items: { title: string; body: string | null; icon: string }[] }
  | { __component: 'blocks.wide-image'; image: Media | null; alt: string | null }
  | { __component: 'blocks.intro'; eyebrow: string | null; heading: string; body: string | null; buttons: Link[] }
  | { __component: 'blocks.rich-text'; heading: string | null; body: string }
  | { __component: 'blocks.faq'; heading: string | null; items: { question: string; answer: string }[] }
  | { __component: 'blocks.small-print'; text: string }
  | { __component: 'blocks.page-header'; intro: string | null; breadcrumb: boolean | null; breadcrumbLabel: string | null; rule: boolean | null; sizeTableLinks: boolean | null; linksLabel: string | null; showDealCount: boolean | null }
  | ({ __component: 'blocks.size-table' } & SizeTableBlock)
  | { __component: 'blocks.contact-cards'; cards: { kind: 'whatsapp' | 'email' | 'address' | 'hours'; label: string; lines: string | null; linkLabel: string | null; linkHref: string | null }[] }
  | { __component: 'blocks.contact-form'; heading: string; intro: string | null; sideLinkLabel: string | null; sideLinkHref: string | null; nameLabel: string; mobileLabel: string; mobilePlaceholder: string | null; emailLabel: string; messageLabel: string; submitLabel: string; thanks: string }
  | { __component: 'blocks.track-order-form'; numberLabel: string; numberPlaceholder: string | null; mobileLabel: string; mobilePlaceholder: string | null; submitLabel: string; notFound: string; whatsappLabel: string; whatsappMessage: string }
  | { __component: 'blocks.help-card'; beside: boolean | null }
  | { __component: 'blocks.note'; text: string }
  | ({ __component: 'blocks.deal-sections' } & DealSectionsBlock)
);

export interface DealSectionsBlock {
  sortLabel: string; sortNote: string | null; endsLabel: string; packNote: string | null; emptyText: string;
  shopAllLinks: { deal: string; label: string; href: string }[] | null;
}

export interface SizeTableBlock { productType: string; heading: string; intro: string | null; shopLinkLabel: string | null; shopLinkHref: string | null; table: string }

export interface ProductGridBlock {
  heading: string;
  viewAllLabel: string | null;
  viewAllHref: string | null;
  choose: 'by-hand' | 'automatic' | null;
  products: { product: string }[] | null;
  collection: string | null;
  category: string | null;
  onSaleOnly: boolean | null;
  minDiscountPercent: number | null;
  sort: 'newest' | 'price-low-high' | 'price-high-low' | 'biggest-discount' | 'random' | null;
  limit: number | null;
}

/** A category tile as drawn: name, link and colour from Strapi; badge, count and fallback photo from the shop. */
export interface Tile { name: string; badge: string; count: string; href: string; tone: 'sand' | 'steel' | 'ink-soft' | 'ink'; image?: { url: string; alt: string } }

export interface CategoryTileBlock { category: string; name: string | null; tone: 'sand' | 'steel' | 'ink-soft' | 'ink' | null; image: Media | null; imageAlt: string | null; href: string | null }

/** A policy (Strapi "Policy"), at /policies/<slug>. Each section body is text as textBlocks() reads it. */
export interface CmsPolicy {
  body?: string | null; title: string; slug: string; intro: string | null; draftNote: string | null; sections: { heading: string | null; body: string }[]; helpCard: boolean | null; seo: CmsPage['seo'] }

export interface CmsPage { title: string; slug: string; heading: string | null; blocks: Block[]; seo: { metaTitle: string | null; metaDescription: string | null } | null }

/* Strapi sends only what is asked for: every block, with its lists and photos (two levels deep for tile photos). */
const POPULATE = {
  'blocks.shop-the-look': { populate: { image: { populate: { file: true } }, hotspots: true } },
  'blocks.banners': { populate: { banners: true } },
  'blocks.quick-links': { populate: { links: true } },
  'blocks.product-grid': { populate: { products: true } },
  'blocks.category-tiles': { populate: { tiles: { populate: { image: true } } } },
  'blocks.trust-strip': { populate: { items: true } },
  'blocks.wide-image': { populate: { image: true } },
  'blocks.intro': { populate: { buttons: true } },
  'blocks.faq': { populate: { items: true } },
  'blocks.rich-text': true,
  'blocks.small-print': true,
  'blocks.page-header': true,
  'blocks.size-table': true,
  'blocks.contact-cards': { populate: { cards: true } },
  'blocks.contact-form': true,
  'blocks.track-order-form': true,
  'blocks.help-card': true,
  'blocks.note': true,
  'blocks.deal-sections': { populate: { shopAllLinks: true } },
};

/** Nested settings as Strapi's bracket query (populate[blocks][on][blocks.banners][populate][banners]=true). */
function brackets(prefix: string, value: unknown): string[] {
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => brackets(`${prefix}[${k}]`, v));
  return [`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`];
}
export const pageQuery = (slug: string) =>
  [`filters[slug][$eq]=${encodeURIComponent(slug)}`, ...brackets('populate[blocks][on]', POPULATE), 'populate[seo]=true'].join('&');

export const policyQuery = (slug: string) => `filters[slug][$eq]=${encodeURIComponent(slug)}&populate[sections]=true&populate[seo]=true`;

export const bannerCopy = (b: Extract<Block, { __component: 'blocks.banners' }>['banners'][number]): BannerCopy => ({
  href: b.href, eyebrow: b.eyebrow, headline: b.headline, body: b.body, cta: b.ctaLabel, tone: b.tone === 'sand' ? 'sand' : 'ink', plain: !!b.secondLineSameColour,
});

export interface HeadlineSegment { text: string; options?: string[] }
/** Parse inline rotating tokens like `Buy {2|3|5} CO vests` into static and rotating segments. */
export function parseBannerLine(line: string): HeadlineSegment[] {
  const out: HeadlineSegment[] = [];
  const re = /\{([^{}|]+(?:\|[^{}|]+)+)\}/g;
  let last = 0;
  for (const m of line.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ text: line.slice(last, idx) });
    const options = m[1]!.split('|');
    out.push({ text: options[0]!, options });
    last = idx + m[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last) });
  return out;
}

/** Pool size for a random grid: the browser shuffles these and shows `limit` of them. */
export const RANDOM_POOL = 24;
const SORTS: Record<NonNullable<ProductGridBlock['sort']>, BrowseQuery['sort']> = {
  newest: 'newest', 'price-low-high': 'price-asc', 'price-high-low': 'price-desc', 'biggest-discount': 'discount', random: 'newest',
};

/** What an automatic grid asks the shop for. */
export function gridQuery(b: ProductGridBlock): BrowseQuery {
  const limit = Math.min(Math.max(b.limit ?? 8, 1), 24);
  return {
    ...(b.collection ? { collection: b.collection } : {}),
    ...(b.category ? { productType: [b.category] } : {}),
    ...(b.onSaleOnly ? { onSale: true } : {}),
    ...(b.minDiscountPercent ? { minDiscountPercent: b.minDiscountPercent } : {}),
    sort: SORTS[b.sort ?? 'newest'] ?? 'newest',
    limit: b.sort === 'random' ? Math.max(RANDOM_POOL, limit) : limit,
  };
}

/** A category tile's link: its own, or the category within the block's collection. */
export const tileHref = (t: CategoryTileBlock, collection: string | null) =>
  t.href || `/collections/${encodeURIComponent(collection || 'all')}?category=${encodeURIComponent(t.category)}`;

export const stylesLabel = (n: number) => `${n} ${n === 1 ? 'style' : 'styles'}`;

/* Brand colours (Strapi "Brand colours"): each field sets one of the brand kit's colour variables. */
export const BRAND_COLOURS = {
  text: '--sc-color-text', background: '--sc-color-bg', muted: '--sc-color-muted', border: '--sc-color-border',
  accent: '--sc-color-accent', accentText: '--sc-color-accent-text', sale: '--sc-color-sale', sand: '--sc-color-sand',
  steel: '--sc-color-steel', inkSoft: '--sc-color-ink-soft', onDark: '--sc-color-on-dark',
} as const;
/** The brand colours by the names editors pick in a colour field (shared.colour), each the Brand colours field it uses. */
export const BRAND_COLOUR_NAMES = {
  text: 'text', background: 'background', 'muted-text': 'muted', lines: 'border', buttons: 'accent', 'button-text': 'accentText',
  sale: 'sale', sand: 'sand', steel: 'steel', 'dark-grey': 'inkSoft', 'text-on-dark': 'onDark',
} as const satisfies Record<string, keyof typeof BRAND_COLOURS>;
const HEX = /^#[0-9a-f]{6}$/i;

/** The :root rule for the colours set in Strapi; only #RRGGBB values pass, so nothing else can reach the CSS. */
export function brandCss(settings: Record<string, unknown> | null | undefined): string {
  const rules = Object.entries(BRAND_COLOURS)
    .filter(([key]) => typeof settings?.[key] === 'string' && HEX.test(settings[key] as string))
    .map(([key, name]) => `${name}:${(settings![key] as string).toLowerCase()}`);
  return rules.length ? `:root{${rules.join(';')}}` : '';
}

/* Text as editors type it (Text blocks, policy sections): an empty line between paragraphs; a paragraph whose lines all
   start with "- " is a bullet list, with "1. " a numbered list. Inline **bold** and [links](/x) are left for inline(). */
export type ProseBlock = { p: string } | { ul: string[] } | { ol: string[] };
export interface ProseSection { heading?: string; blocks: ProseBlock[] }
const BULLET = /^[-*]\s+/;
const NUMBER = /^\d+[.)]\s+/;
const LINE = /\r?\n/;
export function textBlocks(text: string): ProseBlock[] {
  return text.split(/\r?\n\s*\r?\n/).map((c) => c.trim()).filter(Boolean).map((chunk) => {
    const lines = chunk.split(LINE).map((l) => l.trim()).filter(Boolean);
    if (lines.every((l) => BULLET.test(l))) return { ul: lines.map((l) => l.replace(BULLET, '')) };
    if (lines.every((l) => NUMBER.test(l))) return { ol: lines.map((l) => l.replace(NUMBER, '')) };
    return { p: lines.join(' ') };
  });
}

/** A size table as drawn: its key (the product type), heading, column headings and rows. */
export interface SizeTable { key: string; heading: string; headers: string[]; rows: string[][] }
/** "Size | Chest (cm)" lines: the first is the headings, each other one a row. */
export function sizeTable(b: SizeTableBlock): SizeTable {
  const [headers = [], ...rows] = b.table.split(LINE).filter((l) => l.trim()).map((l) => l.split('|').map((c) => c.trim()));
  return { key: b.productType, heading: b.heading, headers, rows };
}
/** Every size table on a page (the size guide page feeds the product page popup). */
export const sizeTables = (page: CmsPage | null): SizeTable[] =>
  (page?.blocks ?? []).flatMap((b) => (b.__component === 'blocks.size-table' ? [sizeTable(b)] : []));

/** Contact card lines, one per line; hours lines split into days and times at the |. */
export const lines = (text: string | null) => (text ?? '').split(LINE).map((l) => l.trim()).filter(Boolean);
export const hoursRows = (text: string | null) => lines(text).map((l) => { const [term = '', ...def] = l.split('|'); return { term: term.trim(), def: def.join('|').trim() }; });

/*
 * Blocks in drawing order, each with its dev tag name (its kind and its number among blocks of that kind:
 * banner-pair-1, product-grid-2, ...). A help card set "beside" takes the Text, FAQ and Note blocks just before it
 * into a main column, with the card on the right on wide screens.
 */
export interface Placed { block: Block; index: number; name: string }
export type Row = Placed | { column: Placed[]; help: Placed };
const COLUMN = new Set(['blocks.faq', 'blocks.rich-text', 'blocks.note']);
export function layoutBlocks(blocks: Block[]): Row[] {
  const seen: Record<string, number> = {};
  const rows: Row[] = [];
  blocks.forEach((block, index) => {
    const kind = block.__component === 'blocks.banners' ? (block.banners.length > 1 ? 'banner-pair' : 'banner') : block.__component.replace('blocks.', '');
    seen[kind] = (seen[kind] ?? 0) + 1;
    const placed = { block, index, name: `${kind}-${seen[kind]}` };
    if (block.__component !== 'blocks.help-card' || block.beside === false) return void rows.push(placed);
    let start = rows.length;
    while (start > 0 && 'block' in rows[start - 1]! && COLUMN.has((rows[start - 1] as Placed).block.__component)) start -= 1;
    const column = rows.splice(start) as Placed[];
    rows.push(column.length ? { column, help: placed } : placed);
  });
  return rows;
}

/* Collection settings (Strapi "Collection settings", one per ERP collection): the words around a collection page. */
export interface CollectionSetting {
  collection: string;
  title: string | null;
  intro: string | null;
  trail: Link[] | null;
  deal: string | null;
  defaultSort: 'newest' | 'price-low-high' | 'price-high-low' | 'biggest-discount' | null;
  extraFilters: boolean | null;
  barLabel: string | null;
  barText: string | null;
  barFacts: string | null;
  tabsLabel: string | null;
  categoryTabs: { category: string; label: string }[] | null;
  seo: { metaTitle: string | null; metaDescription: string | null } | null;
}
export const collectionSettingsQuery = 'pagination[pageSize]=100&populate[trail]=true&populate[categoryTabs]=true&populate[seo]=true';

/** A collection page's words: Strapi's where set, else the ERP collection's own name and description. */
export function collectionCopy(s: CollectionSetting | null | undefined, erp: { title: string; description: string }) {
  return {
    title: s?.title || erp.title,
    intro: s?.intro || (s ? undefined : erp.description || undefined),
    metaTitle: s?.seo?.metaTitle || undefined,
    description: s?.seo?.metaDescription || undefined,
    trail: (s?.trail ?? []).filter((t) => t.label && t.href),
    dealId: s?.deal || undefined,
    defaultSort: SORTS[s?.defaultSort ?? 'newest'] ?? 'newest',
    wideFilters: !!s?.extraFilters,
    bar: s?.barText ? { label: s.barLabel || s.barText, text: s.barText, facts: s.barFacts || '' } : null,
    tabs: s?.categoryTabs?.length ? { label: s.tabsLabel || 'Categories', items: s.categoryTabs } : null,
  };
}

/* Category settings (Strapi "Category settings", one per ERP category): its name and tile photo. */
export interface CategorySetting { category: string; name: string | null; tileImage: Media | null; tileImageAlt: string | null }
export const categorySettingsQuery = 'pagination[pageSize]=100&populate[tileImage]=true';

/** Links an editor may type: a page on this site (/..., not //), #, http(s), mailto:, tel:, or a whatsapp chat link. */
const SAFE_LINK = /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:|whatsapp(:|$))/i;
/**
 * Every link field (a field whose name ends in "href") in content from Strapi, kept only when it is a safe link; any
 * other (javascript: and the like) becomes null, so the website never renders it. Checked where the content arrives.
 */
export function cleanLinks<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cleanLinks) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, /href$/i.test(k) && typeof v === 'string' ? (SAFE_LINK.test(v.trim()) ? v.trim() : null) : cleanLinks(v)])) as T;
}
