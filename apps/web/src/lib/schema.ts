import type { DeliveryOption, Product } from '@surge/ports';
import { env } from './env.ts';
import { site } from './site.ts';
import { footer } from '../content/shell.ts';
import { returnPolicy } from '../content/products.ts';
import { namedProperty, variantFacts, variantPath } from './variant-ld.ts';

/*
 * Structured data (schema.org JSON-LD) for search engines' rich results. Every value comes from the shop's data:
 * site settings, content (CMS later) and the catalogue (ERP side). Nothing here is typed per page.
 *   home: the store (ClothingStore) and the site search (WebSite)
 *   listings: BreadcrumbList + ItemList; product: BreadcrumbList + ProductGroup with a Product per variant;
 *   FAQ: FAQPage; info pages: BreadcrumbList.
 */

type Json = Record<string, unknown>;
const abs = (path: string) => new URL(path, env.siteOrigin).toString();
const price = (minor: number) => (minor / 100).toFixed(2);
const IN = 'https://schema.org/InStock';
const OUT = 'https://schema.org/OutOfStock';
const LIMITED = 'https://schema.org/LimitedAvailability';
const availability = (a: Product['availability'], purchasable: boolean) => (!purchasable || a === 'out' ? OUT : a === 'low' ? LIMITED : IN);

export const ld = (data: Json | Json[]) => JSON.stringify(data).replace(/</g, '\\u003c');

/** The shop itself, with its store address and opening hours. */
export function storeLd(): Json {
  const cfg = site();
  const v = footer.visit;
  return {
    '@context': 'https://schema.org',
    '@type': 'ClothingStore',
    '@id': abs('/#store'),
    name: cfg.displayName,
    url: abs('/'),
    logo: abs('/logo.svg'),
    image: abs('/logo.svg'),
    ...(cfg.contact.supportPhone ? { telephone: cfg.contact.supportPhone } : {}),
    ...(cfg.contact.supportEmail ? { email: cfg.contact.supportEmail } : {}),
    address: { '@type': 'PostalAddress', streetAddress: v.street, addressLocality: v.locality, addressCountry: v.country },
    openingHoursSpecification: v.hours.map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: h.dayOfWeek, opens: h.opens, closes: h.closes })),
    currenciesAccepted: cfg.locale.currency,
  };
}

/** The site and its search box (sitelinks search). */
export function websiteLd(): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: site().displayName,
    url: abs('/'),
    potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${abs('/search')}?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
  };
}

/** Breadcrumbs from the trail a page already shows (the last item is the page itself). */
export function breadcrumbLd(trail: { label: string; href?: string }[], selfPath: string): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, item: abs(c.href ?? selfPath) })),
  };
}

/** A listing's products, in the order shown. */
export function itemListLd(name: string, products: Product[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    numberOfItems: products.length,
    itemListElement: products.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(`/products/${p.handle}`), name: p.title })),
  };
}

/** Question/answer pairs; answers may hold [text](link) and **bold**, written out as HTML. */
export function faqLd(items: { q: string; a: string }[]): Json {
  const html = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, h) => `<a href="${abs(h)}">${t}</a>`);
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: html(i.a) } })),
  };
}

/** Delivery and returns for every offer (merchant listing details). */
function offerExtras(delivery: DeliveryOption | null, currency: string): Json {
  return {
    ...(delivery ? {
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: { '@type': 'MonetaryAmount', value: price(delivery.feeMinor), currency },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: site().locale.country },
        ...(delivery.etaDays !== null ? { deliveryTime: { '@type': 'ShippingDeliveryTime', transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: delivery.etaDays, unitCode: 'DAY' } } } : {}),
      },
    } : {}),
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: returnPolicy.country,
      returnPolicyCategory: returnPolicy.returnsAccepted ? 'https://schema.org/MerchantReturnFiniteReturnWindow' : 'https://schema.org/MerchantReturnNotPermitted',
    },
  };
}

/** A product: a ProductGroup with one Product per variant (colour, size, pack), or a single Product. */
export function productLd(p: Product, delivery: DeliveryOption | null): Json {
  const url = abs(`/products/${p.handle}`);
  const brand = p.vendor ? { brand: { '@type': 'Brand', name: p.vendor } } : {};
  const images = p.images.map((i) => abs(i.url));
  const extras = offerExtras(delivery, p.currency);
  const offer = (minor: number, a: Product['availability'], purchasable: boolean, sku?: string, link = url) => ({
    '@type': 'Offer',
    url: link,
    priceCurrency: p.currency,
    price: price(minor),
    availability: availability(a, purchasable),
    itemCondition: 'https://schema.org/NewCondition',
    ...(sku ? { sku } : {}),
    ...extras,
  });
  if (!p.variants?.length) {
    return { '@context': 'https://schema.org', '@type': 'Product', '@id': url, name: p.title, description: p.summary, image: images, sku: p.handle, ...brand, offers: offer(p.priceMinor, p.availability, p.purchasable) };
  }
  const varies = (p.options ?? []).map((o) => o.name);
  return {
    '@context': 'https://schema.org',
    '@type': 'ProductGroup',
    '@id': url,
    name: p.title,
    description: p.summary,
    url,
    productGroupID: p.handle,
    image: images,
    ...brand,
    variesBy: varies.map((n) => (namedProperty(n) ? `https://schema.org/${namedProperty(n)}` : n)),
    hasVariant: p.variants.map((v) => {
      // Each variant has its own link (?variant=<sku>, which the product page preselects), as Google's variant guidance asks.
      const link = abs(variantPath(p.handle, v.sku));
      return {
        '@type': 'Product',
        sku: v.sku,
        name: [p.title, ...Object.values(v.options)].join(' – '),
        url: link,
        image: images[0],
        ...variantFacts(v.options),
        offers: offer(v.priceMinor, v.availability, v.purchasable, v.sku, link),
      };
    }),
  };
}
