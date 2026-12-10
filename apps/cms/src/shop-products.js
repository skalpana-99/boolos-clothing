'use strict';

/*
 * The shop's product list (uid, handle, name and its ERP photos), collections and categories, for the pickers and for
 * filling a new Product story. Read from the website, which has the ERP's products; kept for a minute. The website's address is
 * the origin of WEB_REFRESH_URL (the same website the CMS already pings), and CMS_REFRESH_SECRET proves it is us.
 */
let cache = { at: 0, catalogue: null };

async function shopCatalogue() {
  if (cache.catalogue && Date.now() - cache.at < 60_000) return cache.catalogue;
  const url = process.env.WEB_REFRESH_URL;
  const secret = process.env.CMS_REFRESH_SECRET;
  if (!url || !secret) throw new Error('WEB_REFRESH_URL and CMS_REFRESH_SECRET are needed to read the shop products');
  const res = await fetch(`${new URL(url).origin}/api/cms/products`, { headers: { 'x-cms-secret': secret }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`the website answered ${res.status}`);
  const body = await res.json();
  cache = { at: Date.now(), catalogue: { products: body.products, collections: body.collections ?? [], categories: body.categories ?? [], deals: body.deals ?? [] } };
  return cache.catalogue;
}

const shopProducts = async () => (await shopCatalogue()).products;

module.exports = { shopCatalogue, shopProducts };
