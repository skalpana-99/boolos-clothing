import { env } from './env.ts';
import type { ProductStory } from './product-story.ts';
import { cleanRedirects } from './redirects.ts';
import { cleanLinks, categorySettingsQuery, collectionSettingsQuery, pageQuery, policyQuery, type CategorySetting, type CmsPage, type CmsPolicy, type CollectionSetting } from './blocks.ts';
import { QUERIES, type Announcement, type BasketWords, type Footer, type Header, type HelpCard } from './shared-content.ts';

/*
 * Reads content from the site's Strapi: live from the server, kept for
 * CMS_CACHE_SECONDS, and cleared at once when Strapi calls /api/cms/refresh after a publish.
 * If Strapi is down, the last good copy is served; if there is none, `null` and pages fall back.
 */

const cache = new Map<string, { at: number; data: unknown }>();

export function clearCmsCache() {
  cache.clear();
}

async function get<T>(path: string, opts: { draft?: boolean } = {}): Promise<T | null> {
  // A draft (preview link) is always asked for afresh and never kept: it is not what shoppers see.
  if (opts.draft) path += `${path.includes('?') ? '&' : '?'}status=draft`;
  const hit = opts.draft ? undefined : cache.get(path);
  const fresh = hit && Date.now() - hit.at < env.cmsCacheSeconds * 1000;
  if (fresh) return hit.data as T;
  try {
    const res = await fetch(`${env.cmsUrl}/api${path}`, {
      headers: { accept: 'application/json', ...(env.cmsToken ? { authorization: `Bearer ${env.cmsToken}` } : {}) },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) {
      if (!opts.draft) cache.set(path, { at: Date.now(), data: null });
      return null;
    }
    if (!res.ok) throw new Error(`CMS ${res.status} for ${path}`);
    const body = (await res.json()) as { data: T };
    if (!opts.draft) cache.set(path, { at: Date.now(), data: body.data });
    return body.data;
  } catch (err) {
    console.warn(`[cms] ${(err as Error).message}; ${hit ? 'serving the last good copy' : 'no copy yet'}`);
    return (hit?.data as T) ?? null;
  }
}

export interface Media {
  url: string;
  alternativeText: string | null;
  width: number | null;
  height: number | null;
}

/** Make a CMS upload URL absolute for the browser. */
/** An upload's address for shoppers: through the image proxy when IMAGE_PROXY_URL is set (keeps the CMS address out of pages). */
export const mediaUrl = (m: Media | null | undefined) =>
  !m?.url ? null : m.url.startsWith('http') ? m.url : `${(process.env.IMAGE_PROXY_URL || process.env.CMS_PUBLIC_URL || env.cmsUrl).replace(/\/+$/, '')}${m.url}`;

export interface SiteSetting {
  siteName: string;
  tagline: string | null;
  logo: Media | null;
  /** The shop's numbers as shown, for example +94 77 287 2626 (wording uses {whatsapp} and {phone}). */
  whatsapp: string | null;
  phone: string | null;
}

export const cms = {
  /** The redirects editors manage (redirects plugin); none when it isn't there. Cached like the rest. */
  redirects: async () => cleanRedirects(await get<unknown[]>('/redirects/list')),
  /** A published page and all its blocks (lib/blocks.ts says what each block holds). */
  page: async (slug: string, draft = false) => cleanLinks((await get<CmsPage[]>(`/pages?${pageQuery(slug)}`, { draft }))?.[0] ?? null),
  /** Brand colours set in Strapi (#RRGGBB each, or empty for the brand kit's own). */
  // shortcut: the first 100 pages (Strapi's page limit); page through if a shop ever has more.
  /** The addresses of every published page, for the sitemap. `null` when Strapi is down and nothing is kept. */
  pageSlugs: async () => (await get<{ slug: string }[]>('/pages?fields[0]=slug&pagination[pageSize]=100'))?.map((p) => p.slug) ?? null,
  brand: () => get<Record<string, unknown>>('/brand-setting?populate[swatches]=true'),
  siteSetting: () => get<SiteSetting>('/site-setting?populate=*'),
  orderCopy: () => get<Record<string, unknown>>('/order-copy'),
  /* The parts on every page (lib/shared-content.ts says what each holds). */
  announcement: () => get<Announcement>(QUERIES.announcement),
  header: () => get<Header>(QUERIES.header),
  footer: () => get<Footer>(QUERIES.footer),
  helpCard: () => get<HelpCard>(QUERIES.helpCard),
  basket: () => get<BasketWords>(QUERIES.basket),
  /** Every Product story, by storefront uid (one request for all of them, cached like the rest). */
  // shortcut: reads the first 100 stories (Strapi's page limit); page through when a shop has more products than that.
  productStories: async () =>
    new Map(
      ((await get<ProductStory[]>(
        '/product-contents?pagination[pageSize]=100&populate[gallery][populate]=file&populate[facts]=true&populate[featureTiles][populate][image][populate]=file&populate[seo]=true',
      )) ?? []).map((s) => [s.storefrontUid, s]),
    ),
  /** A published policy with its sections. */
  /** Every collection's settings, by ERP collection handle (one request, cached like the rest). */
  // shortcut: the first 100 (Strapi's page limit); page through when a shop has more collections than that.
  collectionSettings: async () => new Map(cleanLinks((await get<CollectionSetting[]>(`/collection-settings?${collectionSettingsQuery}`)) ?? []).map((s) => [s.collection, s])),
  /** Every ERP category's settings (name, tile photo), by category handle. */
  // shortcut: the first 100 (Strapi's page limit); page through when a shop has more categories than that.
  categorySettings: async () => new Map(((await get<CategorySetting[]>(`/category-settings?${categorySettingsQuery}`)) ?? []).map((s) => [s.category, s])),
  policy: async (slug: string, draft = false) => (await get<CmsPolicy[]>(`/policies?${policyQuery(slug)}`, { draft }))?.[0] ?? null,
};
