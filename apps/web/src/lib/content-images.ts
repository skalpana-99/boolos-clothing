import type { Cart, Ports, Product, ProductImage } from '@surge/ports';
import { imagesFor } from '../content/products.ts';
import { mergeGallery } from './product-story.ts';
import { cms, mediaUrl } from './cms.ts';

/*
 * Joins photos onto the ERP's products and cart lines. The ERP's photos are the default (until the connector sends
 * them, the shop's sample photos stand in, by product handle); a Product story in the CMS can hide them, reorder them
 * and add its own (lib/product-story.ts mergeGallery).
 */
const erpImages = (p: Pick<Product, 'images' | 'handle'>): ProductImage[] => (p.images.length ? p.images : imagesFor(p.handle));

let raw: Ports | null = null;

/** Every product with its ERP photos only (no story applied): what the CMS's product picker offers. */
export async function erpCatalogue(): Promise<Product[]> {
  return raw ? (await raw.browse({})).products.map((p) => ({ ...p, images: erpImages(p) })) : [];
}

export function withContentImages<P extends Ports>(ports: P): P {
  raw = ports;
  const withPhotos = async <T extends Product | null>(p: T): Promise<T> => {
    if (!p) return p;
    const story = (await cms.productStories()).get(p.uid);
    return { ...p, images: mergeGallery(story?.gallery, erpImages(p), mediaUrl) };
  };
  const cartWithPhotos = async (c: Cart): Promise<Cart> => {
    const stories = await cms.productStories();
    return {
      ...c,
      lines: c.lines.map((l) => {
        const erp = l.image ? [l.image] : imagesFor(l.handle);
        return { ...l, image: mergeGallery(stories.get(l.productUid ?? l.uid)?.gallery, erp, mediaUrl)[0] ?? null };
      }),
    };
  };
  return {
    ...ports,
    getProduct: async (handle) => withPhotos(await ports.getProduct(handle)),
    getProducts: async (q) => Promise.all((await ports.getProducts(q)).map(withPhotos)),
    browse: async (q) => {
      const r = await ports.browse(q);
      return { ...r, products: await Promise.all(r.products.map(withPhotos)) };
    },
    getCart: async (ctx) => cartWithPhotos(await ports.getCart(ctx)),
    addToCart: async (ctx, input) => cartWithPhotos(await ports.addToCart(ctx, input)),
    updateCart: async (ctx, input) => cartWithPhotos(await ports.updateCart(ctx, input)),
    removeFromCart: async (ctx, lineId) => cartWithPhotos(await ports.removeFromCart(ctx, lineId)),
  };
}
