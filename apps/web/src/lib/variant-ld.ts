/*
 * The per-variant parts of a product's JSON-LD (schema.ts productLd). Pure, so it can be tested without the site's settings.
 */

/** A variant's own page link: the product page with that variant chosen (the page reads ?variant=<sku>). */
export const variantPath = (handle: string, sku: string) => `/products/${handle}?variant=${encodeURIComponent(sku)}`;

const NAMED: Record<string, 'color' | 'size'> = { Colour: 'color', Size: 'size' };

/** The schema.org property an option maps to (Colour -> color, Size -> size), or null for any other option. */
export const namedProperty = (option: string) => NAMED[option] ?? null;

/** A variant's colour and size, and every other option (Pack: Single / 3-pack) as a PropertyValue, not only inside the name. */
export function variantFacts(options: Record<string, string>) {
  const extra = Object.entries(options).filter(([n]) => !NAMED[n]).map(([name, value]) => ({ '@type': 'PropertyValue', name, value }));
  return {
    ...(options.Colour ? { color: options.Colour } : {}),
    ...(options.Size ? { size: options.Size } : {}),
    ...(extra.length ? { additionalProperty: extra } : {}),
  };
}
