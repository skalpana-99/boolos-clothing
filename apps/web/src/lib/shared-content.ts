/*
 * The parts shown on every page, from Strapi's single types: announcement bar, header and phone menu, footer, help
 * card, basket words and the shop details (WhatsApp and phone in Site settings). What each entry holds, and the small
 * rules that turn it into what the shop shows. The cart's amounts, counts and deal messages never come from here.
 */
import { BRAND_COLOURS, BRAND_COLOUR_NAMES, type Link } from './blocks.ts';

/** A colour field (component shared.colour): a brand colour by name, or a hex of its own (the hex wins). */
export interface Colour { brand: string | null; hex: string | null }

export interface ShopDetails { whatsapp: string | null; phone: string | null }

export interface Announcement { message?: string | null; href?: string | null; enabled: boolean | null; label: string | null; messages: { text: string; href: string | null }[] }

export interface MenuItem {
  label: string;
  labelColour: Colour | null;
  badge: string | null;
  badgeColour: Colour | null;
  href: string;
  links: Link[];
}
export interface ExtraLink { label: string; href: string; external: boolean | null }
export interface Header {
  header?: Link[];
  menu: MenuItem[];
  searchPlaceholder: string | null;
  searchLabel: string;
  accountLabel: string;
  cartLabel: string;
  phoneMenuTitle: string;
  phoneLinks: ExtraLink[];
}

export interface Footer {
  text?: string | null;
  blurb: string | null;
  serviceLinks: (ExtraLink & { sublabel: string | null })[];
  columns: { title: string; links: Link[] }[];
  visitTitle: string | null;
  address: string | null;
  email?: string | null;
  hours: { days: string; time: string }[];
  legal: string | null;
}

export interface HelpCard { heading: string; body: string | null; linkLabel: string | null; linkHref: string | null }

export interface BasketWords {
  drawerTitle: string; closeLabel: string; drawerEmptyHeading: string; drawerEmptyBody: string | null;
  pageTitle: string; pageEmptyHeading: string; pageEmptyBody: string | null; emptyButtons: Link[];
  itemsLabel: string; subtotalLabel: string; deliveryNote: string | null; checkoutLabel: string;
  continueLabel: string; continueHref: string; summaryLabel: string; deliveryLabel: string; deliveryValue: string;
  totalLabel: string; paymentNote: string | null; beingPaid: string; backToCheckout: string;
  removeLabel: string; decreaseLabel: string; increaseLabel: string;
}

/* What to ask Strapi for, so every list and colour arrives. */
export const QUERIES = {
  announcement: '/announcement?populate=*',
  header: '/navigation?populate[menu][populate]=*&populate[phoneLinks]=true&populate[header]=true',
  footer: '/footer?populate[columns][populate]=*&populate[serviceLinks]=true&populate[hours]=true',
  helpCard: '/help-card',
  basket: '/basket-wording?populate=*',
} as const;

/*
 * When Strapi has never answered (no copy at all) the page stays usable: no announcement bar, help card or footer
 * wording, a header with only the logo, search, account and cart, and a basket with only the words needed to buy.
 */
export const HEADER_FALLBACK: Header = {
  menu: [], searchPlaceholder: null, searchLabel: 'Search products', accountLabel: 'Account', cartLabel: 'Cart', phoneMenuTitle: 'Menu', phoneLinks: [],
};
export const BASKET_FALLBACK: BasketWords = {
  drawerTitle: 'Your cart', closeLabel: 'Close', drawerEmptyHeading: 'Your cart is empty', drawerEmptyBody: null,
  pageTitle: 'Your cart', pageEmptyHeading: 'Your cart is empty', pageEmptyBody: null, emptyButtons: [],
  itemsLabel: 'Items', subtotalLabel: 'Subtotal', deliveryNote: null, checkoutLabel: 'Checkout',
  continueLabel: 'Continue shopping', continueHref: '/', summaryLabel: 'Summary', deliveryLabel: 'Delivery', deliveryValue: 'Chosen at checkout',
  totalLabel: 'Total', paymentNote: null, beingPaid: 'This cart is being paid for.', backToCheckout: 'Back to checkout',
  removeLabel: 'Remove', decreaseLabel: 'Decrease quantity', increaseLabel: 'Increase quantity',
};

/* A colour field names a brand colour as in Strapi's "Brand colours" (BRAND_COLOURS gives its kit variable). */
const HEX = /^#[0-9a-f]{6}$/i;

/** A colour field as CSS: the hex when it is #RRGGBB, else the brand colour's variable, else nothing (today's colour). */
export function colourValue(c: Colour | null | undefined): string | undefined {
  if (typeof c?.hex === 'string' && HEX.test(c.hex)) return c.hex.toLowerCase();
  if (typeof c?.brand === 'string' && Object.hasOwn(BRAND_COLOUR_NAMES, c.brand)) return `var(${BRAND_COLOURS[BRAND_COLOUR_NAMES[c.brand as keyof typeof BRAND_COLOUR_NAMES]]})`;
  return undefined;
}
/** For a style attribute: `color:<value>`, or nothing so the element keeps its usual colour. */
export const colourStyle = (c: Colour | null | undefined) => {
  const v = colourValue(c);
  return v ? `color:${v}` : undefined;
};

/** {whatsapp} and {phone} in wording become the shop's numbers from Site settings. */
export const fillIn = (text: string | null | undefined, shop: ShopDetails | null | undefined) =>
  (text ?? '').replace(/\{(whatsapp|phone)\}/g, (_, k: keyof ShopDetails) => shop?.[k] ?? '');

const SAFE_HREF = /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i;
/**
 * A link as written in Strapi. "whatsapp" is a chat with the shop's WhatsApp number; "whatsapp:Some words" starts
 * the chat with those words. Other links must be a path on this site (/...), #, http(s), mailto: or tel:; anything
 * else (javascript: and the like) gives null and the link is left out.
 */
export function shopHref(href: string | null | undefined, shop: ShopDetails | null | undefined): string | null {
  const h = href?.trim();
  if (!h) return null;
  const chat = /^whatsapp(?::([\s\S]*))?$/i.exec(h);
  if (chat) {
    const digits = (shop?.whatsapp ?? '').replace(/\D/g, '');
    if (digits.length < 8) return null;
    const text = chat[1]?.trim();
    return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  }
  return SAFE_HREF.test(h) ? h : null;
}

/** A WhatsApp chat with the shop's number from Site settings, opening with `text`; null when no number is set. */
export const whatsappLink = (shop: ShopDetails | null | undefined, text?: string) => shopHref(text ? `whatsapp:${text}` : 'whatsapp', shop);

/** Text written one line per line in Strapi (address, legal lines). */
export const lines = (text: string | null | undefined) => (text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/**
 * Dev-tag names for header menu items, the same as before they came from Strapi: a link is header__nav-<label>
 * (header__nav-sale), a dropdown is header__<last word>-menu (header__deals-menu).
 */
export const menuTag = (item: Pick<MenuItem, 'label' | 'links'>) =>
  item.links?.length ? `header__${slug(item.label).split('-').at(-1)}-menu` : `header__nav-${slug(item.label)}`;
