/*
 * Product page copy that belongs to the CMS: fabric and fit per product. Sample text from the approved design.
 * It moves to Strapi in the CMS step; until then the product page reads it from here (keyed by product handle).
 */
import sampleContent from '../../../../sample-data/product-content.json';
export interface ProductContent {
  fabric: string;
  fit: string;
}

const sample = sampleContent as Record<string, ProductContent & { images?: { url: string; alt: string }[] }>;
export const productContent: Record<string, ProductContent> = Object.fromEntries(Object.entries(sample).map(([h, c]) => [h, { fabric: c.fabric, fit: c.fit }]));

/** Fabric and fit for a product, or null when the CMS has none. */
export const contentFor = (handle: string): ProductContent | null => productContent[handle] ?? null;

/**
 * Product photos are CMS content: the ERP sends none (the storefront connector's products have no pictures). Until the
 * CMS step they come from the shop's sample content file, by product handle.
 */
export const imagesFor = (handle: string): { url: string; alt: string }[] => sample[handle]?.images ?? [];

/* Delivery and Returns texts (the demo's, without the pickup sentences: this shop has no pickup). */
/** Instalment wording and the providers' logos (CMS site settings later). Logos carry their names as alt text. */
export const instalments = {
  lead: 'or with {count} instalments of',
  count: 3,
  label: 'Instalment providers',
  logos: [
    { name: 'Mintpay', src: '/images/payments/mintpay.webp', width: 90, height: 24 },
    { name: 'Koko', src: '/images/payments/koko.png', width: 66, height: 24 },
  ],
};

/** For search engines (structured data): the returns rule in plain terms. 7-day exchanges accepted. */
export const returnPolicy = { returnsAccepted: true, country: 'LK' };

export const productInfo = {
  delivery: ['Island-wide delivery to all 25 districts in Sri Lanka. Free delivery on orders over Rs 10,000.'],
  returns: ['7-day exchange on unworn items with original tags attached. Fitness accessories cannot be exchanged once opened.'],
  returnsWhatsapp: { before: 'If your item arrives wrong or damaged, ', link: 'WhatsApp us', after: " within 24 hours of delivery with photos, and we'll arrange a swift replacement." },
};
