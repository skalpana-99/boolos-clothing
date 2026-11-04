import type { ProductImage } from '@surge/ports';

/*
 * Alternative text for product photos. The words come from the data (the ERP or the CMS, later per photo); when a photo
 * has none, a generic description is built from the product's own data, never typed into a component:
 * "Classic Crew Vest, White, photo 2".
 */
export function imageAlt(image: Pick<ProductImage, 'alt'> | null | undefined, product: { title: string }, index: number, detail?: string | null): string {
  const given = image?.alt?.trim();
  if (given) return given;
  return [product.title, detail?.trim()].filter(Boolean).join(', ') + `, photo ${index + 1}`;
}
