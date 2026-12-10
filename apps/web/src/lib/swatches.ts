import type { ProductOptionValue } from '@surge/ports';

/*
 * Product colour swatches. The ERP sends colour names only (ERPNext has no colour value for an attribute), so the dot
 * for each colour comes from Strapi: Brand colours > Product colour swatches, a colour name and its colour.
 */

/** Strapi's swatch list as colour name (lower case) -> #rrggbb; anything not a name and a #RRGGBB is left out. */
export function swatchesFrom(list: unknown): Map<string, string> {
  if (!Array.isArray(list)) return new Map();
  return new Map(list.flatMap((s: { name?: unknown; hex?: unknown }) =>
    typeof s?.name === 'string' && s.name.trim() && typeof s.hex === 'string' && /^#[0-9a-f]{6}$/i.test(s.hex) ? [[s.name.trim().toLowerCase(), s.hex.toLowerCase()] as [string, string]] : []));
}

/** A colour value with its swatch: the ERP's own when it sends one, else Strapi's for that name. */
export const withSwatch = (v: ProductOptionValue, swatches: Map<string, string>): ProductOptionValue =>
  v.swatch || !swatches.has(v.value.trim().toLowerCase()) ? v : { ...v, swatch: swatches.get(v.value.trim().toLowerCase())! };
