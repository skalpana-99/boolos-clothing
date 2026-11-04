import { resolve } from 'node:path';
import { loadSiteConfig, formatMoney, type SiteConfig } from '@surge/site-config';
import { env } from './env.ts';

let cached: SiteConfig | null = null;

/** The site settings file, read once per server start. */
export function site(): SiteConfig {
  cached ??= loadSiteConfig(resolve(process.cwd(), env.siteConfigPath));
  return cached;
}

export const money = (minor: number) => formatMoney(minor, site().locale.moneyFormat);

/** Three-letter country code for the gateway (PAYable wants ISO 3166 alpha-3). */
const ALPHA3: Record<string, string> = { LK: 'LKA', IN: 'IND', MV: 'MDV', GB: 'GBR', US: 'USA', AU: 'AUS' };
export const countryAlpha3 = () => ALPHA3[site().locale.country] ?? site().locale.country;
