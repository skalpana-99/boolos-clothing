'use strict';

/*
 * Draft preview for Strapi 5's built-in Preview panel (reusable: no shop words in here; copy into any Strapi 5 project
 * whose shop checks the same signature, see apps/web/src/lib/preview.ts).
 *
 * Strapi asks `handler` for a page address whenever an editor opens Preview. We look up the entry, turn it into its
 * shop address with the project's `routes`, and add `?preview=<expiry>.<signature>`: an HMAC (SHA-256) of the address
 * and expiry, keyed with previewKey(CMS_REFRESH_SECRET): a key of its own made from the secret both sides already
 * share. The shop shows the saved draft only for a valid, unexpired signature, so no secret is ever in the address. A content type without a route gets no Preview button.
 *
 *   previewConfig({ shopUrl, secret: previewKey(env('CMS_REFRESH_SECRET')), routes: { 'api::page.page': (doc) => `/pages/${doc.slug}` } })
 */
const { createHmac } = require('node:crypto');

const LIFETIME_SECONDS = 60 * 60;

/** The signing key, made from the CMS and shop's shared secret (empty when that is not set: preview off). */
const previewKey = (shared) => (shared ? createHmac('sha256', shared).update('draft-preview').digest('hex') : '');

/** `?preview=` value for `path` (path only, no query), valid for `seconds`. */
function signPreview(path, secret, seconds = LIFETIME_SECONDS, now = Date.now()) {
  const exp = Math.floor(now / 1000) + seconds;
  const sig = createHmac('sha256', secret).update(`${path}:${exp}`).digest('base64url');
  return `${exp}.${sig}`;
}

/** Strapi's `preview` admin setting. Off (no button) unless both the shop address and the secret are set. */
function previewConfig({ shopUrl, secret, routes }) {
  const shop = (shopUrl || '').replace(/\/+$/, '');
  if (!shop || !secret) return { enabled: false };
  return {
    enabled: true,
    config: {
      allowedOrigins: [new URL(shop).origin],
      async handler(uid, { documentId, locale, status }) {
        const route = routes[uid];
        if (!route) return null;
        const doc = await strapi.documents(uid).findOne({ documentId, locale, status: status === 'published' ? 'published' : 'draft' });
        const path = doc && route(doc);
        if (!path) return null;
        return `${shop}${path}?preview=${signPreview(path, secret)}`;
      },
    },
  };
}

module.exports = { previewConfig, previewKey, signPreview };
