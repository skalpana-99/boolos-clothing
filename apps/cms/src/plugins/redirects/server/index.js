'use strict';

/**
 * Redirects plugin — collection + content API. The frontend reads the full
 * list (cached under the `redirects` tag, spec §8) and reports hits
 * fire-and-forget. Never a rendering dependency: with this plugin disabled
 * the frontend simply evaluates zero redirects.
 */
const { validateRedirect } = require('./validate');

const schema = {
  kind: 'collectionType',
  collectionName: 'redirects',
  info: { singularName: 'redirect', pluralName: 'redirects', displayName: '06. Redirects' }, // numbered: sidebar order (src/admin/app.jsx)
  options: { draftAndPublish: false, comment: 'Managed by the redirects plugin' },
  pluginOptions: { 'content-manager': { visible: true }, 'content-type-builder': { visible: true } },
  attributes: {
    from: { type: 'string', required: true, unique: true },
    to: { type: 'string', required: true },
    statusCode: { type: 'integer', default: 301, min: 300, max: 399 },
    isRegex: { type: 'boolean', default: false },
    hits: { type: 'integer', default: 0 },
    lastHitAt: { type: 'datetime' },
  },
};

const FLUSH_MS = 30_000;
const KNOWN_TTL_MS = 30_000;

const pendingHits = new Map(); // from -> count since last flush
let hitFlushTimer = null;

/**
 * `from` is attacker-supplied on an unauthenticated endpoint, so it is
 * checked against the redirects that actually EXIST before it is counted.
 * Without that, 10 000 fabricated keys meant 10 000 sequential findOne()
 * calls every flush — no writes, so the old comment's "one write per
 * redirect per window" stayed technically true while the database was
 * saturated. On a co-located deployment that is the same database the admin
 * and every content read depend on.
 *
 * The known-key set is one cheap column read, memoised for a flush window.
 */
let knownFroms = null;
let knownAt = 0;
async function isKnownFrom(strapi, from) {
  if (!knownFroms || Date.now() - knownAt > KNOWN_TTL_MS) {
    const rows = await strapi.db
      .query('plugin::redirects.redirect')
      .findMany({ select: ['from'], limit: 1000 });
    knownFroms = new Set(rows.map((r) => r.from));
    knownAt = Date.now();
  }
  return knownFroms.has(from);
}
/** Called by the lifecycles below so an editor's new redirect starts
 *  counting immediately instead of after the memo expires. */
function forgetKnownFroms() { knownFroms = null; }

function scheduleHitFlush(strapi) {
  if (hitFlushTimer) return;
  hitFlushTimer = setTimeout(async () => {
    hitFlushTimer = null;
    const batch = [...pendingHits];
    pendingHits.clear();
    if (batch.length === 0) return;
    try {
      // ONE read for the whole batch instead of one per key.
      const rows = await strapi.db
        .query('plugin::redirects.redirect')
        .findMany({ where: { from: { $in: batch.map(([from]) => from) } }, limit: 1000 });
      const byFrom = new Map(rows.map((r) => [r.from, r]));
      const now = new Date();
      for (const [from, n] of batch) {
        const row = byFrom.get(from);
        if (!row) continue;
        await strapi.db.query('plugin::redirects.redirect').update({
          where: { id: row.id },
          data: { hits: (row.hits ?? 0) + n, lastHitAt: now },
        });
      }
    } catch (err) {
      strapi.log.warn(`[redirects] hit flush failed: ${err.message}`);
    }
  }, FLUSH_MS);
  hitFlushTimer.unref?.();
}

module.exports = {
  contentTypes: {
    redirect: {
      schema,
      // A redirect saved or removed now must start (or stop) counting hits
      // immediately, not when the memo happens to expire.
      // Pattern rows are checked before they are saved (./validate.js).
      lifecycles: {
        beforeCreate: validateRedirect,
        beforeUpdate: validateRedirect,
        afterCreate: forgetKnownFroms,
        afterUpdate: forgetKnownFroms,
        afterDelete: forgetKnownFroms,
        afterDeleteMany: forgetKnownFroms,
      },
    },
  },

  controllers: {
    redirect: {
      async find(ctx) {
        const rows = await strapi.db.query('plugin::redirects.redirect').findMany({
          orderBy: { from: 'asc' },
          limit: 1000,
        });
        ctx.body = {
          data: rows.map((r) => ({
            from: r.from, to: r.to, statusCode: r.statusCode, isRegex: r.isRegex,
          })),
        };
      },
      /** Fire-and-forget hit counter — the data that shows which redirects
       *  are load-bearing before someone prunes them (spec §11.4).
       *  Unauthenticated by design, so it is bounded on BOTH axes: a `from`
       *  that is not a real redirect is dropped before it can occupy memory
       *  or provoke a query, and the survivors aggregate in memory and flush
       *  every 30s — one batched read plus at most one write per real
       *  redirect per window, whatever an anonymous caller sends.
       *  (Analytics: up to 30s of counts are lost on shutdown. Acceptable.) */
      async hit(ctx) {
        const { from } = ctx.request.body ?? {};
        // Answer identically either way: whether a path is a redirect is not
        // something an anonymous caller needs confirmed.
        ctx.body = { ok: true };
        if (typeof from !== 'string' || from.length > 2048) return;
        // Already counted this window — no lookup needed.
        if (pendingHits.has(from)) {
          pendingHits.set(from, pendingHits.get(from) + 1);
          return;
        }
        // Bounded by the number of redirects that exist, not by what a
        // caller can invent.
        if (!(await isKnownFrom(strapi, from))) return;
        pendingHits.set(from, 1);
        scheduleHitFlush(strapi);
      },
    },
  },

  routes: {
    'content-api': {
      type: 'content-api',
      routes: [
        { method: 'GET', path: '/list', handler: 'redirect.find' },
        { method: 'POST', path: '/hit', handler: 'redirect.hit', config: { auth: false } },
      ],
    },
  },
};
