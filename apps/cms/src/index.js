'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { errors } = require('@strapi/utils');
const { shopProducts } = require('./shop-products');
const { validateEnv } = require('./env');
const { applyAdminSkin } = require('./admin-skin');
const { revokePublicAccess } = require('./public-access');
const adminWords = require('./admin-skin/comfort-outlet');

/*
 * On every start the CMS:
 *   1. takes every permission away from the public role and turns public sign-up off (src/public-access.js): the
 *      website reads with a read-only API token (CMS_TOKEN), and the shop has no customer accounts in Strapi;
 *   2. makes the first admin from BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD when there is none yet, so a fresh
 *      deploy never has an open "register the first admin" page;
 *   3. fills an EMPTY CMS with the sample content in seed/<SEED_DATASET>.json, once (a marker remembers it, so content an
 *      editor deletes doesn't come back). When SEED_VERSION goes up, pages, policies and single types in the file are
 *      added again if missing and replaced if no person has edited them yet. Off on live (NODE_ENV=production) unless SEED_ON_BOOT=true;
 *      SEED_ON_BOOT=false turns it off anywhere;
 *   4. after any content change, tells the website to clear its cache, so the change shows at once.
 */

async function ensureAdmin(strapi) {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  if (!email || (await strapi.db.query('admin::user').count()) > 0) return;
  await strapi.service('admin::role').createRolesIfNoneExist?.();
  const superAdmin = await strapi.db.query('admin::role').findOne({ where: { code: 'strapi-super-admin' } });
  if (!superAdmin) throw new Error('[bootstrap] the super admin role is missing');
  await strapi.service('admin::user').create({
    email, password: process.env.BOOTSTRAP_ADMIN_PASSWORD, firstname: 'Admin', lastname: 'User', roles: [superAdmin.id], isActive: true,
  });
  strapi.log.info(`[bootstrap] first admin created: ${email}`);
}

// Bump when the sample content changes in a way an existing CMS should get once more.
// 2: the home and about pages as blocks (Comfort Outlet's own content).
// 3: the parts on every page (announcement bar, header and phone menu, footer, help card, basket words, shop numbers);
//    FAQ, size guide, contact and track order as pages; the four policies with sections (the shop's own wording).
//    Single types, pages and policies no person has edited are replaced; the first sample policies (delivery, returns,
//    privacy) are removed when no person has edited them.
// 4: Collection settings (one per ERP collection, going by its handle) and Innerwear Deals as a page with deal sections.
// 5: Category settings (names of the ERP categories); the contact page's WhatsApp card opens a chat with a first line.
// 6: Launch copy and deal updates (COD removed, new opening hours format, Refresh Packs/deals copy, email in contact & footer, final policies).
// 7: Rebrand XYXX innerwear items and Underwear copy to Comforton.
const SEED_VERSION = 7;
const seedMarker = (strapi) => strapi.store({ type: 'core', name: 'seed', key: 'version' });

async function seed(strapi) {
  const flag = process.env.SEED_ON_BOOT;
  if (flag === 'false' || (flag !== 'true' && process.env.NODE_ENV === 'production')) return;
  if (((await seedMarker(strapi).get()) ?? 0) >= SEED_VERSION) return;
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
  // An untouched entry is updated in place, never deleted and made again: the website keeps finding it while the CMS
  // starts (a page missing for a moment was remembered by the website as "not found" and the home page answered 503).
  const put = async (uid, rows, entry, published) => {
    const opts = published ? { status: 'published' } : {};
    if (rows.length) await docs(uid).update({ documentId: rows[0].documentId, data: entry, ...opts });
    else await docs(uid).create({ data: entry, ...opts });
    made += 1;
  };

  // Single types: made when missing, and replaced when no person has edited them yet (as pages are, below).
  for (const key of ['site-setting', 'navigation', 'footer', 'announcement', 'help-card', 'basket-wording', 'order-copy']) {
    const uid = `api::${key}.${key}`;
    if (!data[key]) continue;
    const rows = await strapi.db.query(uid).findMany({ populate: ['updatedBy'] });
    if (rows.some((r) => r.updatedBy)) continue; // a person has edited it: theirs now
    await put(uid, rows, data[key], false);
  }
  // Pages and policies go by address. updatedBy is empty until a person saves the entry in the admin.
  const untouched = async (uid, slug) => {
    const rows = await strapi.db.query(uid).findMany({ where: { slug }, populate: ['updatedBy'] });
    return rows.some((r) => r.updatedBy) ? null : rows; // a person has edited it: theirs now
  };
  for (const [key, uid] of [['pages', 'api::page.page'], ['policies', 'api::policy.policy']]) {
    for (const entry of data[key] ?? []) {
      const rows = await untouched(uid, entry.slug);
      if (!rows) continue;
      await put(uid, rows, await withSeedFiles(strapi, entry), true);
    }
  }
  // Collection and category settings go by their ERP handle, under the same rule (no draft step).
  for (const [key, uid, field] of [
    ['collection-settings', 'api::collection-setting.collection-setting', 'collection'],
    ['category-settings', 'api::category-setting.category-setting', 'category'],
  ]) {
    for (const entry of data[key] ?? []) {
      const rows = await strapi.db.query(uid).findMany({ where: { [field]: entry[field] }, populate: ['updatedBy'] });
      if (rows.some((r) => r.updatedBy)) continue; // a person has edited it: theirs now
      await put(uid, rows, await withSeedFiles(strapi, entry), false);
    }
  }
  for (const slug of data.retiredPolicies ?? []) {
    const rows = await untouched('api::policy.policy', slug);
    if (rows?.length) await docs('api::policy.policy').delete({ documentId: rows[0].documentId });
  }
  if (made) strapi.log.info(`[seed] added ${made} item(s) from ${dataset}.json`);
  await seedMarker(strapi).set({ value: SEED_VERSION });
}

/*
 * A sample photo is written in the seed file as { "seedFile": "<name>" } (a file in seed/images); it is uploaded once
 * (found again by name after that) and replaced by its id.
 */
async function withSeedFiles(strapi, value) {
  if (Array.isArray(value)) return Promise.all(value.map((v) => withSeedFiles(strapi, v)));
  if (!value || typeof value !== 'object') return value;
  if (typeof value.seedFile === 'string') {
    const name = path.basename(value.seedFile);
    const found = await strapi.db.query('plugin::upload.file').findOne({ where: { name } });
    if (found) return found.id;
    const filepath = path.join(__dirname, '..', 'seed', 'images', name);
    const [file] = await strapi.plugin('upload').service('upload').upload({
      data: { fileInfo: { name, alternativeText: value.alt ?? '' } },
      files: { filepath, originalFilename: name, mimetype: name.endsWith('.png') ? 'image/png' : 'image/jpeg', size: fs.statSync(filepath).size },
    });
    return file.id;
  }
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await withSeedFiles(strapi, v)])));
}

/*
 * A page's or policy's address (slug) is set when it is made and cannot change after that, so links and search results keep
 * working. To move a page, make a new one and add a redirect.
 */
function lockPageAddress(strapi) {
  strapi.documents.use(async (ctx, next) => {
    const slug = ctx.params?.data?.slug;
    if (!['api::page.page', 'api::policy.policy'].includes(ctx.uid) || ctx.action !== 'update' || !slug || !ctx.params.documentId) return next();
    const current = await strapi.db.query(ctx.uid).findOne({ where: { documentId: ctx.params.documentId }, select: ['slug'] });
    if (current && current.slug !== slug) {
      throw new errors.ValidationError(`The address can't change once a page is saved (it is "${current.slug}"). Change the title instead, or make a new page and add a redirect.`);
    }
    return next();
  });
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
    if ((ctx.uid.startsWith('api::') || ctx.uid === 'plugin::redirects.redirect') && ['create', 'update', 'delete', 'publish', 'unpublish', 'discardDraft'].includes(ctx.action)) ping();
    return result;
  });
}

module.exports = {
  register({ strapi }) {
    validateEnv();
    // Node stops the whole process on an unhandled rejected promise; one bad request must not take the CMS down (as
    // in the company template). The request has already failed when this runs: log it with its stack and stay up.
    process.on('unhandledRejection', (reason) => {
      const err = reason instanceof Error ? reason : new Error(String(reason));
      strapi.log.error(`[unhandledRejection] ${err.stack ?? err.message}`);
    });
    strapi.customFields.register({ name: 'product', type: 'string' });
    strapi.customFields.register({ name: 'catalogue', type: 'string' });
    fillProductStories(strapi);
    lockPageAddress(strapi);
    notifyWebsite(strapi);
  },
  async bootstrap({ strapi }) {
    await revokePublicAccess(strapi);
    await ensureAdmin(strapi);
    await seed(strapi);
    await applyAdminSkin(strapi, adminWords);
  },
};
