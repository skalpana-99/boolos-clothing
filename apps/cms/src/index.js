'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { errors } = require('@strapi/utils');
const { shopProducts } = require('./shop-products');

/*
 * On every start the CMS:
 *   1. takes every content permission away from the public role: the website reads with a read-only API token
 *      (CMS_TOKEN), because a public find on draft-and-publish types also answers ?status=draft;
 *   2. fills an EMPTY CMS with the sample content in seed/<SEED_DATASET>.json (SEED_ON_BOOT=false turns this off);
 *   3. after any content change, tells the website to clear its cache, so the change shows at once (decision DN-2).
 */

async function revokePublicRead(strapi) {
  const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'public' } });
  if (!role) return;
  const removed = await strapi.db.query('plugin::users-permissions.permission').deleteMany({ where: { role: role.id, action: { $startsWith: 'api::' } } });
  if (removed?.count) strapi.log.info(`[permissions] public role: removed ${removed.count} content permission(s); the website reads with its API token`);
}

async function seed(strapi) {
  if (process.env.SEED_ON_BOOT === 'false') return;
  const dataset = process.env.SEED_DATASET || 'test-shop';
  if (!/^[a-z0-9-]+$/.test(dataset)) throw new Error(`SEED_DATASET "${dataset}" is not a plain name`);
  const file = path.join(__dirname, '..', 'seed', `${dataset}.json`);
  if (!fs.existsSync(file)) {
    strapi.log.warn(`[seed] ${file} not found; nothing seeded`);
    return;
  }
  let text = fs.readFileSync(file, 'utf8');
  // A new site's own name replaces the sample shop's name in the sample content.
  const name = process.env.SITE_DISPLAY_NAME;
  if (name) text = text.split('Test Shop').join(JSON.stringify(name).slice(1, -1));
  const data = JSON.parse(text);
  const docs = (uid) => strapi.documents(uid);
  let made = 0;

  for (const [key, uid] of [
    ['site-setting', 'api::site-setting.site-setting'],
    ['navigation', 'api::navigation.navigation'],
    ['footer', 'api::footer.footer'],
    ['announcement', 'api::announcement.announcement'],
    ['order-copy', 'api::order-copy.order-copy'],
  ]) {
    if (data[key] && !(await docs(uid).findFirst())) {
      await docs(uid).create({ data: data[key] });
      made += 1;
    }
  }
  for (const [key, uid, draftAndPublish] of [
    ['pages', 'api::page.page', true],
    ['policies', 'api::policy.policy', true],
  ]) {
    if (!data[key]?.length || (await docs(uid).count({})) > 0) continue;
    for (const entry of data[key]) {
      await docs(uid).create({ data: entry, ...(draftAndPublish ? { status: 'published' } : {}) });
      made += 1;
    }
  }
  if (made) strapi.log.info(`[seed] added ${made} item(s) from ${dataset}.json`);
}

/*
 * A Product story names its product with the picker (custom field "product"). On save the CMS fills in the product's
 * name and handle from the shop, refuses a product the shop doesn't have, and gives a NEW story the product's ERP
 * photos as its gallery, so the editor can hide, move or add to them. If the shop can't be reached the story still
 * saves, without that help.
 */
function fillProductStories(strapi) {
  strapi.documents.use(async (ctx, next) => {
    const data = ctx.params?.data;
    if (ctx.uid !== 'api::product-content.product-content' || !['create', 'update'].includes(ctx.action) || !data?.storefrontUid) return next();
    let product = null;
    try {
      product = (await shopProducts()).find((p) => p.uid === data.storefrontUid) ?? false;
    } catch (err) {
      strapi.log.warn(`[product story] shop not reached, saved without its name and photos: ${err.message}`);
    }
    if (product === false) throw new errors.ValidationError('That product is not in the shop. Pick it from the list.');
    if (product) {
      data.productName = product.title;
      data.handle = product.handle;
      if (ctx.action === 'create' && !data.gallery?.length) {
        data.gallery = product.images.map((i) => ({ source: 'erp', erpImage: i.url, alt: i.alt, hidden: false }));
      }
    }
    return next();
  });
}

function notifyWebsite(strapi) {
  const url = process.env.WEB_REFRESH_URL;
  const secret = process.env.CMS_REFRESH_SECRET;
  if (!url || !secret) {
    strapi.log.warn('[refresh] WEB_REFRESH_URL or CMS_REFRESH_SECRET not set; the website will pick up changes when its cache runs out');
    return;
  }
  let timer = null;
  const ping = () => {
    clearTimeout(timer);
    // Several saves in a row (a publish touches drafts and published copies) become one ping.
    timer = setTimeout(() => {
      fetch(url, { method: 'POST', headers: { 'x-cms-secret': secret }, signal: AbortSignal.timeout(5000) })
        .then((r) => !r.ok && strapi.log.warn(`[refresh] website answered ${r.status}`))
        .catch((e) => strapi.log.warn(`[refresh] could not reach the website: ${e.message}`));
    }, 300);
  };
  strapi.documents.use(async (ctx, next) => {
    const result = await next();
    if (ctx.uid.startsWith('api::') && ['create', 'update', 'delete', 'publish', 'unpublish', 'discardDraft'].includes(ctx.action)) ping();
    return result;
  });
}

module.exports = {
  register({ strapi }) {
    strapi.customFields.register({ name: 'product', type: 'string' });
    fillProductStories(strapi);
    notifyWebsite(strapi);
  },
  async bootstrap({ strapi }) {
    await revokePublicRead(strapi);
    await seed(strapi);
  },
};
