import type { Cart, Ports, Product, ProductImage } from '@surge/ports';
import { swatchesFrom, withSwatch } from './swatches.ts';
import { imagesFor } from '../content/products.ts';
import { mergeGallery, storyTitle } from './product-story.ts';
import { cms, mediaUrl } from './cms.ts';

/*
 * Joins photos (and a Product story's own title, when set) onto the ERP's products and cart lines. The ERP's photos are the default (until the connector sends
 * them, the shop's sample photos stand in, by product handle); a Product story in the CMS can hide them, reorder them
 * and add its own (lib/product-story.ts mergeGallery).
 */
const erpImages = (p: Pick<Product, 'images' | 'handle'>): ProductImage[] => (p.images.length ? p.images : imagesFor(p.handle));

let raw: Ports | null = null;
const swatchMap = async () => swatchesFrom((await cms.brand())?.swatches);


import { storyTitles } from './story-titles.ts';
export { storyTitles };

/** Every product with its ERP photos only (no story applied): what the CMS's product picker offers. */
export async function erpCatalogue(): Promise<Product[]> {
  return raw ? (await raw.browse({})).products.map((p) => ({ ...p, images: erpImages(p) })) : [];
}

export function withContentImages<P extends Ports>(ports: P): P {
  raw = ports;
  const withPhotos = async <T extends Product | null>(p: T): Promise<T> => {
    if (!p) return p;
    const [story, swatches] = await Promise.all([cms.productStories().then((m) => m.get(p.uid)), swatchMap()]);
    const options = p.options?.map((o) => (o.name === 'Colour' ? { ...o, values: o.values.map((v) => withSwatch(v, swatches)) } : o));
    return { ...p, title: storyTitle(story, p.title), images: mergeGallery(story?.gallery, erpImages(p), mediaUrl), ...(options ? { options } : {}) };
  };
  const cartWithPhotos = async (c: Cart): Promise<Cart> => {
    const stories = await cms.productStories();
    return {
      ...c,
      lines: c.lines.map((l) => {
        const erp = l.image ? [l.image] : imagesFor(l.handle);
        const story = stories.get(l.productUid ?? l.uid);
        return { ...l, title: storyTitle(story, l.title), image: mergeGallery(story?.gallery, erp, mediaUrl)[0] ?? null };
      }),
    };
  };
  return {
    ...ports,
    getProduct: async (handle) => withPhotos(await ports.getProduct(handle)),
    getProducts: async (q) => Promise.all((await ports.getProducts(q)).map(withPhotos)),
    browse: async (q) => {
      // A search also finds a product by the title its Product story gives it, not only by its ERP name.
      const alsoNames = q.q?.trim() ? Object.fromEntries(await storyTitles()) : undefined;
      const r = await ports.browse(alsoNames ? { ...q, alsoNames } : q);
      const swatches = await swatchMap();
      return { ...r, facets: { ...r.facets, colours: r.facets.colours.map((v) => withSwatch(v, swatches)) }, products: await Promise.all(r.products.map(withPhotos)) };
    },
    getCart: async (ctx) => cartWithPhotos(await ports.getCart(ctx)),
    addToCart: async (ctx, input) => cartWithPhotos(await ports.addToCart(ctx, input)),
    updateCart: async (ctx, input) => cartWithPhotos(await ports.updateCart(ctx, input)),
    removeFromCart: async (ctx, lineId) => cartWithPhotos(await ports.removeFromCart(ctx, lineId)),
  };
}
