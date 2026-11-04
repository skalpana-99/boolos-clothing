import { env } from './env.ts';
import type { ProductStory } from './product-story.ts';

/*
 * Reads content from the site's Strapi: live from the server, kept for
 * CMS_CACHE_SECONDS, and cleared at once when Strapi calls /api/cms/refresh after a publish.
 * If Strapi is down, the last good copy is served; if there is none, `null` and pages fall back.
 */

type Json = Record<string, unknown>;
const cache = new Map<string, { at: number; data: unknown }>();

export function clearCmsCache() {
  cache.clear();
}

async function get<T>(path: string): Promise<T | null> {
  const hit = cache.get(path);
  const fresh = hit && Date.now() - hit.at < env.cmsCacheSeconds * 1000;
  if (fresh) return hit.data as T;
  try {
    const res = await fetch(`${env.cmsUrl}/api${path}`, {
      headers: { accept: 'application/json', ...(env.cmsToken ? { authorization: `Bearer ${env.cmsToken}` } : {}) },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) {
      cache.set(path, { at: Date.now(), data: null });
      return null;
    }
    if (!res.ok) throw new Error(`CMS ${res.status} for ${path}`);
    const body = (await res.json()) as { data: T };
    cache.set(path, { at: Date.now(), data: body.data });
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
export const mediaUrl = (m: Media | null | undefined) =>
  !m?.url ? null : m.url.startsWith('http') ? m.url : `${process.env.CMS_PUBLIC_URL ?? env.cmsUrl}${m.url}`;

export interface Hotspot {
  pinNumber: number;
  xPercent: number;
  yPercent: number;
  productHandle: string;
  label?: string;
}

export interface ShopTheLookBlock extends Block {
  __component: 'blocks.shop-the-look';
  eyebrow?: string;
  heading: string;
  description?: string;
  image?: { file?: Media; alt?: string } | null;
  imageUrl?: string;
  hotspots: Hotspot[];
}

export interface Block extends Json {
  __component: string;
  id: number;
}

export interface Page {
  title: string;
  slug: string;
  blocks: Block[];
  seo: { metaTitle: string | null; metaDescription: string | null } | null;
}

export interface SiteSetting {
  siteName: string;
  tagline: string | null;
  logo: Media | null;
}

export interface NavItem {
  label: string;
  href: string;
}

export const cms = {
  page: async (slug: string) =>
    (await get<Page[]>(`/pages?filters[slug][$eq]=${encodeURIComponent(slug)}&populate[blocks][populate]=*&populate[seo]=true`))?.[0] ?? null,
  siteSetting: () => get<SiteSetting>('/site-setting?populate=*'),
  navigation: () => get<{ header: NavItem[]; footer: NavItem[] }>('/navigation?populate=*'),
  orderCopy: () => get<Record<string, unknown>>('/order-copy'),
  announcement: () => get<{ enabled: boolean; message: string; href: string | null }>('/announcement'),
  footer: () => get<{ text: string | null; columns: { title: string; links: NavItem[] }[] }>('/footer?populate[columns][populate]=*'),
  /** Every Product story, by storefront uid (one request for all of them, cached like the rest). */
  // shortcut: reads the first 100 stories (Strapi's page limit); page through when a shop has more products than that.
  productStories: async () =>
    new Map(
      ((await get<ProductStory[]>(
        '/product-contents?pagination[pageSize]=100&populate[gallery][populate]=file&populate[facts]=true&populate[featureTiles][populate][image][populate]=file&populate[seo]=true',
      )) ?? []).map((s) => [s.storefrontUid, s]),
    ),
  policy: async (slug: string) =>
    (await get<{ title: string; slug: string; body: string }[]>(`/policies?filters[slug][$eq]=${encodeURIComponent(slug)}`))?.[0] ?? null,
};
