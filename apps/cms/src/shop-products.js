'use strict';

/*
 * The shop's product list (uid, handle, name and its ERP photos), for the product picker and for filling a new
 * Product story. Read from the website, which has the ERP's products; kept for a minute. The website's address is
 * the origin of WEB_REFRESH_URL (the same website the CMS already pings), and CMS_REFRESH_SECRET proves it is us.
 */
let cache = { at: 0, list: null };

async function shopProducts() {
  if (cache.list && Date.now() - cache.at < 60_000) return cache.list;
  const url = process.env.WEB_REFRESH_URL;
  const secret = process.env.CMS_REFRESH_SECRET;
  if (!url || !secret) throw new Error('WEB_REFRESH_URL and CMS_REFRESH_SECRET are needed to read the shop products');
  const res = await fetch(`${new URL(url).origin}/api/cms/products`, { headers: { 'x-cms-secret': secret }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`the website answered ${res.status}`);
  cache = { at: Date.now(), list: (await res.json()).products };
  return cache.list;
}

module.exports = { shopProducts };
