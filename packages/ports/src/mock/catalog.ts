import type { Collection, DeliveryOption } from '../contract.ts';
import type { CatalogueItem } from '../core/backend.ts';

/*
 * The mock catalogue for the neutral "Test Shop". Prices are LKR minor units (cents). The uids are fixed
 * UUIDs so the CMS seed can attach product text and photos to them, the same way a real site joins
 * Strapi content to the ERP's `storefront_uid`.
 */

const img = (name: string, alt: string) => [{ url: `/mock-products/${name}.svg`, alt }];

const item = (p: Omit<CatalogueItem, 'currency' | 'purchasable' | 'compareAtMinor'> & Partial<Pick<CatalogueItem, 'compareAtMinor' | 'purchasable'>>): CatalogueItem => ({
  currency: 'LKR',
  purchasable: true,
  compareAtMinor: null,
  ...p,
});

export const MOCK_PRODUCTS: CatalogueItem[] = [
  item({ uid: '0193a000-0000-7000-8000-000000000001', handle: 'everyday-tote', title: 'Everyday tote', summary: 'Heavy cotton canvas, inside pocket.', priceMinor: 450000, availability: 'in_stock', sellableQty: 40, images: img('tote', 'A natural canvas tote bag'), collections: ['essentials', 'gifts'] }),
  item({ uid: '0193a000-0000-7000-8000-000000000002', handle: 'ceramic-mug', title: 'Ceramic mug', summary: 'Stoneware, 350 ml, dishwasher safe.', priceMinor: 180000, compareAtMinor: 220000, availability: 'in_stock', sellableQty: 120, images: img('mug', 'A speckled ceramic mug'), collections: ['essentials', 'new-in'] }),
  item({ uid: '0193a000-0000-7000-8000-000000000003', handle: 'linen-napkins', title: 'Linen napkins, set of 4', summary: 'Washed linen in four colours.', priceMinor: 320000, availability: 'low', sellableQty: 3, images: img('napkins', 'Four folded linen napkins'), collections: ['new-in', 'gifts'] }),
  item({ uid: '0193a000-0000-7000-8000-000000000004', handle: 'notebook', title: 'Notebook A5', summary: 'Dotted pages, lay-flat binding.', priceMinor: 95000, availability: 'in_stock', sellableQty: 200, images: img('notebook', 'A closed A5 notebook'), collections: ['essentials'] }),
  item({ uid: '0193a000-0000-7000-8000-000000000005', handle: 'scented-candle', title: 'Scented candle', summary: 'Soy wax, 40 hours, cinnamon.', priceMinor: 275000, availability: 'in_stock', sellableQty: 25, images: img('candle', 'A candle in a glass jar'), collections: ['gifts', 'new-in'] }),
  item({ uid: '0193a000-0000-7000-8000-000000000006', handle: 'wooden-tray', title: 'Wooden serving tray', summary: 'Teak, hand finished.', priceMinor: 680000, availability: 'out', sellableQty: 0, images: img('tray', 'A rectangular wooden tray'), collections: ['gifts'] }),
];

export const MOCK_COLLECTIONS: Collection[] = [
  { handle: 'new-in', title: 'New in', description: 'The latest arrivals.', productUids: [] },
  { handle: 'essentials', title: 'Essentials', description: 'Things you use every day.', productUids: [] },
  { handle: 'gifts', title: 'Gifts', description: 'Easy presents.', productUids: [] },
].map((c) => ({ ...c, productUids: MOCK_PRODUCTS.filter((p) => p.collections.includes(c.handle)).map((p) => p.uid) }));

export const MOCK_DELIVERY: DeliveryOption[] = [
  { id: 'delivery-colombo', kind: 'delivery', label: 'Delivery in Colombo', feeMinor: 35000, etaDays: 1, areas: ['Colombo'] },
  { id: 'delivery-island', kind: 'delivery', label: 'Island-wide delivery', feeMinor: 65000, etaDays: 3, areas: [] },
  { id: 'pickup-main', kind: 'pickup', label: 'Pick up from our store', feeMinor: 0, etaDays: 0, areas: [] },
];
