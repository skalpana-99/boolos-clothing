'use strict';

/**
 * Activity log — who changed what, and when.
 *
 * Capture: one document-service middleware sees every create / update /
 * delete / publish / unpublish / discardDraft / clone on any type editors can
 * see in the Content Manager, whether it came from the admin, the content API
 * or code. Media Library files do not go through the document service, so a
 * DB lifecycle on plugin::upload.file covers them. The actor comes from the
 * request the write happened in: an admin user, an API token, an end user —
 * or "System" for writes with no request (bootstrap, scheduled jobs).
 *
 * What is stored: the actor, the action, the content type, the entry's id and
 * title, and for updates a readable list of what changed — sections and
 * repeatable items added / removed / edited / reordered (named by type and
 * title, at any nesting depth), relations and media linked or unlinked, and
 * the NAMES of other fields that were set, changed or cleared. Field values
 * themselves are never copied: a log of values would be a second, less
 * protected copy of the content (passwords included).
 *
 * Logging never breaks a write: it runs after the write succeeded, and any
 * failure is a warning in the server log, not an error for the editor.
 *
 * Retention: entries older than `retentionDays` (default 90) are pruned at
 * boot and every 24h.
 */

const { Readable } = require('node:stream');
const { errors } = require('@strapi/utils');

const UID = 'plugin::activity-log.entry';
const WRITE_ACTIONS = new Set(['create', 'update', 'delete', 'publish', 'unpublish', 'discardDraft', 'clone']);
const MEDIA_UID = 'plugin::upload.file';
const PRUNE_EVERY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE_MAX = 100;
const EXPORT_BATCH = 1000;
const EXPORT_MAX_ROWS = 200_000;
// Sidebar order prefix ("01. Page", see the app's admin/app.tsx) — the log
// shows the name editors know.
const ORDER_PREFIX = /^\d+\.\s+/;
const TITLE_FIELDS = ['title', 'name', 'label', 'heading', 'question', 'metaTitle', 'slug', 'path', 'from', 'username', 'email', 'url', 'value'];
const MAX_CHANGES = 60;
const LABEL_MAX = 60;
// Bookkeeping the document service writes on every save — never "a change".
const IGNORED_FIELDS = new Set([
  'id', 'documentId', 'createdAt', 'updatedAt', 'publishedAt', 'firstPublishedAt',
  'createdBy', 'updatedBy', 'locale', 'localizations',
]);

const entrySchema = {
  kind: 'collectionType',
  collectionName: 'activity_log_entries',
  info: { singularName: 'entry', pluralName: 'entries', displayName: 'Activity log entry' },
  options: { draftAndPublish: false, comment: 'Managed by the activity-log plugin' },
  // Read through the Activity log page only — editing or deleting history
  // from the Content Manager would defeat the point of keeping it.
  pluginOptions: { 'content-manager': { visible: false }, 'content-type-builder': { visible: false } },
  attributes: {
    occurredAt: { type: 'datetime', required: true },
    action: { type: 'string', required: true },
    contentType: { type: 'string' },
    contentTypeName: { type: 'string' },
    targetDocumentId: { type: 'string' },
    entryTitle: { type: 'string' },
    targetLocale: { type: 'string' },
    changedFields: { type: 'json' },
    // [{ kind: added|removed|edited|moved|set|changed|cleared, text }]
    changes: { type: 'json' },
    actorType: { type: 'string' },
    actorId: { type: 'string' },
    actorName: { type: 'string' },
    actorEmail: { type: 'string' },
  },
};

// ── Actor ──────────────────────────────────────────────────────────────

function currentActor(strapi) {
  const ctx = strapi.requestContext?.get?.();
  if (!ctx) return { actorType: 'system', actorId: null, actorName: 'System', actorEmail: null };
  const strategy = ctx.state?.auth?.strategy?.name;
  const who = ctx.state?.auth?.credentials ?? ctx.state?.user ?? null;
  if (strategy === 'admin' && who) {
    const name = [who.firstname, who.lastname].filter(Boolean).join(' ') || who.username || who.email;
    return { actorType: 'admin', actorId: String(who.id), actorName: name, actorEmail: who.email ?? null };
  }
  if (strategy === 'api-token' && who) {
    return { actorType: 'api-token', actorId: String(who.id), actorName: `API token: ${who.name}`, actorEmail: null };
  }
  if (strategy === 'users-permissions' && who) {
    return { actorType: 'user', actorId: String(who.id), actorName: who.username ?? who.email, actorEmail: who.email ?? null };
  }
  return { actorType: 'anonymous', actorId: null, actorName: 'Anonymous request', actorEmail: null };
}

// ── Snapshots and diffs ────────────────────────────────────────────────

/** Populate spec that reaches every component / dynamic-zone level, with
 *  relations and media reduced to their ids — enough to tell what changed. */
function deepPopulate(strapi, uid, depth = 0) {
  const model = strapi.getModel(uid);
  if (!model || depth > 6) return undefined;
  const populate = {};
  for (const [name, attr] of Object.entries(model.attributes)) {
    if (IGNORED_FIELDS.has(name)) continue;
    if (attr.type === 'component') {
      const inner = deepPopulate(strapi, attr.component, depth + 1);
      populate[name] = inner && Object.keys(inner).length ? { populate: inner } : true;
    } else if (attr.type === 'dynamiczone') {
      const on = {};
      for (const c of attr.components) {
        const inner = deepPopulate(strapi, c, depth + 1);
        on[c] = inner && Object.keys(inner).length ? { populate: inner } : true;
      }
      populate[name] = { on };
    } else if (attr.type === 'relation' && !String(attr.target ?? '').startsWith('admin::')) {
      const titleField = titleFieldOf(strapi, attr.target);
      populate[name] = { fields: titleField ? ['documentId', titleField] : ['documentId'] };
    } else if (attr.type === 'media') {
      populate[name] = { fields: ['id', 'name'] };
    }
  }
  return populate;
}

/** Drop row ids so a component re-saved with identical content compares equal. */
function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (k === 'id' && !('documentId' in value)) continue; // component row id
      out[k] = normalize(value[k]);
    }
    return out;
  }
  return value;
}

async function snapshot(strapi, uid, documentId, locale) {
  if (!documentId) return null;
  try {
    return await strapi.documents(uid).findOne({
      documentId,
      locale,
      status: 'draft',
      populate: deepPopulate(strapi, uid),
    });
  } catch {
    return null;
  }
}

function changedFields(strapi, uid, before, after) {
  if (!before || !after) return null;
  const model = strapi.getModel(uid);
  const out = [];
  for (const [name, attr] of Object.entries(model.attributes)) {
    // Private fields (tokens, hashes) are internal bookkeeping, not edits.
    if (IGNORED_FIELDS.has(name) || attr.private === true || attr.type === 'password') continue;
    if (JSON.stringify(normalize(before[name] ?? null)) !== JSON.stringify(normalize(after[name] ?? null))) out.push(name);
  }
  return out;
}

/** First TITLE_FIELDS attribute a model has as plain text, if any. */
function titleFieldOf(strapi, uid) {
  const attrs = strapi.getModel(uid)?.attributes ?? {};
  return TITLE_FIELDS.find((f) => ['string', 'text', 'uid', 'email'].includes(attrs[f]?.type)) ?? null;
}

const same = (a, b) => JSON.stringify(normalize(a ?? null)) === JSON.stringify(normalize(b ?? null));
const isEmpty = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);
const humanize = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
const quote = (t) => (t ? ` “${t.length > LABEL_MAX ? `${t.slice(0, LABEL_MAX - 1)}…` : t}”` : '');

/** "Hero “Welcome to…”" — component display name plus its title, if it has one. */
function itemLabel(strapi, componentUid, item) {
  const name = strapi.components?.[componentUid]?.info?.displayName ?? componentUid ?? 'Item';
  return `${name}${quote(titleOf(item))}`;
}

/**
 * Pair two component lists: by row id first (unchanged rows keep theirs),
 * then by identical content (in case the save re-created rows). Whatever is
 * left unpaired was removed (before) or added (after).
 */
function pairItems(before, after) {
  const pairs = [];
  const left = [...before];
  const right = [...after];
  for (let i = right.length - 1; i >= 0; i--) {
    const j = left.findIndex((b) => b?.id != null && b.id === right[i]?.id && b.__component === right[i].__component);
    if (j >= 0) { pairs.push([left[j], right[i]]); left.splice(j, 1); right.splice(i, 1); }
  }
  for (let i = right.length - 1; i >= 0; i--) {
    const j = left.findIndex((b) => b?.__component === right[i]?.__component && same(b, right[i]));
    if (j >= 0) { pairs.push([left[j], right[i]]); left.splice(j, 1); right.splice(i, 1); }
  }
  return { pairs, removed: left, added: right };
}

/**
 * What changed between two versions of a model's data, as readable lines.
 * Recurses through components and dynamic zones, so a card added inside a
 * section reads "Sections › Card grid “Work” › Cards: added Card “New”".
 */
function describeChanges(strapi, uid, before, after, path = [], out = []) {
  const model = strapi.getModel(uid);
  if (!model) return out;
  const at = (name) => [...path, humanize(name)].join(' › ');
  const push = (kind, text) => { if (out.length < MAX_CHANGES) out.push({ kind, text }); };

  for (const [name, attr] of Object.entries(model.attributes)) {
    if (out.length >= MAX_CHANGES) break;
    if (IGNORED_FIELDS.has(name) || attr.private === true || attr.type === 'password') continue;
    const b = before?.[name];
    const a = after?.[name];
    if (same(b, a)) continue;

    if (attr.type === 'dynamiczone' || (attr.type === 'component' && attr.repeatable)) {
      const compOf = (item) => (attr.type === 'dynamiczone' ? item?.__component : attr.component);
      const tag = (list) => (list ?? []).map((item) => ({ ...item, __component: compOf(item) }));
      const bl = tag(b);
      const al = tag(a);
      const { pairs, removed, added } = pairItems(bl, al);
      for (const item of removed) push('removed', `${at(name)}: removed ${itemLabel(strapi, item.__component, item)}`);
      for (const item of added) push('added', `${at(name)}: added ${itemLabel(strapi, item.__component, item)}`);
      // Edits in page order, not pairing order.
      pairs.sort((x, y) => al.indexOf(x[1]) - al.indexOf(y[1]));
      for (const [bi, ai] of pairs) {
        if (!same(bi, ai)) describeChanges(strapi, ai.__component, bi, ai, [...path, humanize(name), itemLabel(strapi, ai.__component, ai)], out);
      }
      // Same items, different order.
      const kept = (list, side) => list.filter((x) => pairs.some((p) => p[side] === x));
      const order = (list, side) => kept(list, side).map((x) => pairs.findIndex((p) => p[side] === x)).join(',');
      if (!removed.length && !added.length && order(bl, 0) !== order(al, 1)) push('moved', `${at(name)}: reordered`);
    } else if (attr.type === 'component') {
      if (isEmpty(b)) push('added', `${at(name)}: added`);
      else if (isEmpty(a)) push('removed', `${at(name)}: removed`);
      else describeChanges(strapi, attr.component, b, a, [...path, humanize(name)], out);
    } else if (attr.type === 'relation' || attr.type === 'media') {
      const key = (x) => (attr.type === 'media' ? x?.id : x?.documentId);
      const label = (x) => (attr.type === 'media' ? quote(x?.name) : quote(titleOf(x))) || ` #${key(x)}`;
      const bl = [b ?? []].flat().filter(Boolean);
      const al = [a ?? []].flat().filter(Boolean);
      const verb = attr.type === 'media' ? ['added', 'removed'] : ['linked', 'unlinked'];
      for (const x of bl) if (!al.some((y) => key(y) === key(x))) push('removed', `${at(name)}: ${verb[1]}${label(x)}`);
      for (const x of al) if (!bl.some((y) => key(y) === key(x))) push('added', `${at(name)}: ${verb[0]}${label(x)}`);
      if (bl.length > 1 && bl.length === al.length && bl.every((x) => al.some((y) => key(y) === key(x)))) push('moved', `${at(name)}: reordered`);
    } else if (isEmpty(b)) {
      push('set', `${at(name)}: set`);
    } else if (isEmpty(a)) {
      push('cleared', `${at(name)}: cleared`);
    } else {
      push('changed', `${at(name)}: changed`);
    }
  }
  return out;
}

function titleOf(doc) {
  if (!doc || typeof doc !== 'object') return null;
  for (const f of TITLE_FIELDS) {
    if (typeof doc[f] === 'string' && doc[f].trim()) return doc[f].trim().slice(0, 255);
  }
  return null;
}

function typeName(strapi, uid) {
  const name = strapi.getModel(uid)?.info?.displayName ?? uid;
  return String(name).replace(ORDER_PREFIX, '');
}

// ── Writing entries ────────────────────────────────────────────────────

async function record(strapi, entry) {
  try {
    await strapi.db.query(UID).create({
      data: { occurredAt: new Date(), ...currentActor(strapi), ...entry },
    });
  } catch (err) {
    strapi.log.warn(`[activity-log] could not record ${entry.action} on ${entry.contentType}: ${err?.message ?? err}`);
  }
}

function tracked(strapi, uid) {
  if (uid === UID || !uid) return false;
  const model = strapi.getModel(uid);
  if (!model || model.modelType !== 'contentType') return false;
  if (!uid.startsWith('api::') && !uid.startsWith('plugin::')) return false;
  // What editors can see in the Content Manager is what they can change.
  return model.pluginOptions?.['content-manager']?.visible !== false;
}

function documentMiddleware(strapi) {
  return async (context, next) => {
    const { uid, action, params = {} } = context;
    // History is append-only: the plugin writes through strapi.db.query, so
    // any document-service write to the log is someone editing the past —
    // the hidden type is still reachable through the Content Manager API.
    if (uid === UID && WRITE_ACTIONS.has(action)) throw new errors.ForbiddenError('The activity log is read-only.');
    if (!WRITE_ACTIONS.has(action) || !tracked(strapi, uid)) return next();

    const documentId = params.documentId;
    const before = action === 'update' || action === 'delete' ? await snapshot(strapi, uid, documentId, params.locale) : null;

    const result = await next();

    try {
      const resultId = result?.documentId ?? result?.entries?.[0]?.documentId ?? documentId ?? null;
      const after = action === 'update' ? await snapshot(strapi, uid, resultId, params.locale) : null;
      const fields = action === 'update' ? changedFields(strapi, uid, before, after) : null;
      const changes = action === 'update' && before && after ? describeChanges(strapi, uid, before, after) : null;
      // Passwords are never readable back, so a sent one counts as changed.
      if (fields) {
        const attrs = strapi.getModel(uid).attributes;
        for (const k of Object.keys(params.data ?? {})) {
          if (attrs[k]?.type !== 'password') continue;
          fields.push(k);
          changes?.push({ kind: 'changed', text: `${humanize(k)}: changed` });
        }
      }
      // An update that changed nothing (a plain re-save) is not activity.
      if (action === 'update' && fields && fields.length === 0) return result;
      await record(strapi, {
        action,
        contentType: uid,
        contentTypeName: typeName(strapi, uid),
        targetDocumentId: resultId,
        entryTitle: titleOf(after ?? before ?? result) ?? titleOf(result?.entries?.[0]),
        targetLocale: typeof params.locale === 'string' && params.locale !== '*' ? params.locale : result?.locale ?? null,
        changedFields: fields,
        changes,
      });
    } catch (err) {
      strapi.log.warn(`[activity-log] ${err?.message ?? err}`);
    }
    return result;
  };
}

function mediaLifecycles(strapi) {
  const log = (action) => async (event) => {
    const file = event.result;
    if (!file) return;
    await record(strapi, {
      action,
      contentType: MEDIA_UID,
      contentTypeName: 'Media Library',
      targetDocumentId: file.documentId ?? (file.id != null ? String(file.id) : null),
      entryTitle: file.name ?? null,
      targetLocale: null,
      changedFields: action === 'update' ? Object.keys(event.params?.data ?? {}).filter((k) => !IGNORED_FIELDS.has(k)) : null,
    });
  };
  return {
    models: [MEDIA_UID],
    afterCreate: log('upload'),
    afterUpdate: log('update'),
    afterDelete: log('delete'),
  };
}

// ── Retention ──────────────────────────────────────────────────────────

let pruneTimer = null;

async function prune(strapi) {
  const days = Number(strapi.plugin('activity-log').config('retentionDays')) || 90;
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  try {
    const { count } = await strapi.db.query(UID).deleteMany({ where: { occurredAt: { $lt: cutoff } } });
    if (count) strapi.log.info(`[activity-log] pruned ${count} entries older than ${days} days`);
  } catch (err) {
    strapi.log.warn(`[activity-log] prune failed: ${err?.message ?? err}`);
  }
}

// ── Reading ────────────────────────────────────────────────────────────

/** Query-string filters → a where clause. Every input is optional. */
function whereFrom(query = {}) {
  const and = [];
  const date = (v) => {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const from = query.from ? date(query.from) : null;
  // A bare date ("2026-10-05") means the whole of that day.
  let to = query.to ? date(query.to) : null;
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(query.to))) to = new Date(to.getTime() + 24 * 60 * 60 * 1000 - 1);
  if (from) and.push({ occurredAt: { $gte: from } });
  if (to) and.push({ occurredAt: { $lte: to } });
  if (query.action) and.push({ action: String(query.action) });
  if (query.contentType) and.push({ contentType: String(query.contentType) });
  if (query.actorType) and.push({ actorType: String(query.actorType) });
  if (query.actor) {
    const q = String(query.actor).slice(0, 100);
    and.push({ $or: [{ actorName: { $containsi: q } }, { actorEmail: { $containsi: q } }] });
  }
  if (query.q) {
    const q = String(query.q).slice(0, 100);
    and.push({ $or: [{ entryTitle: { $containsi: q } }, { targetDocumentId: { $eq: q } }] });
  }
  return and.length ? { $and: and } : {};
}

const CSV_COLUMNS = [
  ['occurredAt', 'Time (UTC)'],
  ['actorName', 'Account'],
  ['actorEmail', 'Email'],
  ['actorType', 'Account type'],
  ['action', 'Action'],
  ['contentTypeName', 'Content type'],
  ['contentType', 'Content type UID'],
  ['entryTitle', 'Entry'],
  ['targetDocumentId', 'Document ID'],
  ['targetLocale', 'Locale'],
  ['changedFields', 'Changed fields'],
  ['changes', 'What changed'],
];

/** One CSV cell. Titles are editor input (rule 11): a value that starts with
 *  = + - @ or a control character is a formula to Excel/Sheets, so it is
 *  prefixed with ' — the classic CSV-injection guard. */
function csvCell(value) {
  let s = value == null ? ''
    : value instanceof Date ? value.toISOString()
    : Array.isArray(value) ? value.map((v) => (v && typeof v === 'object' ? v.text : v)).join('; ')
    : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

async function* csvRows(strapi, where) {
  yield '﻿' + CSV_COLUMNS.map(([, label]) => csvCell(label)).join(',') + '\r\n';
  let offset = 0;
  while (offset < EXPORT_MAX_ROWS) {
    const rows = await strapi.db.query(UID).findMany({
      where,
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      offset,
      limit: EXPORT_BATCH,
    });
    for (const r of rows) yield CSV_COLUMNS.map(([key]) => csvCell(r[key])).join(',') + '\r\n';
    if (rows.length < EXPORT_BATCH) return;
    offset += EXPORT_BATCH;
  }
}

/** documentIds per content type that still exist — so the page never links
 *  to an entry that was deleted after the logged change. One query per type. */
async function existingIds(strapi, rows) {
  const byType = new Map();
  for (const r of rows) {
    if (!r.targetDocumentId || !tracked(strapi, r.contentType)) continue;
    if (!byType.has(r.contentType)) byType.set(r.contentType, new Set());
    byType.get(r.contentType).add(r.targetDocumentId);
  }
  const live = new Set();
  await Promise.all([...byType].map(async ([uid, ids]) => {
    const found = await strapi.db.query(uid).findMany({ where: { documentId: { $in: [...ids] } }, select: ['documentId'] });
    for (const f of found) live.add(`${uid}:${f.documentId}`);
  }));
  return live;
}

/** Admin route of the entry in the Content Manager, when it still exists there. */
function editPath(strapi, row, live) {
  if (!row.targetDocumentId || !tracked(strapi, row.contentType)) return null;
  if (!live.has(`${row.contentType}:${row.targetDocumentId}`)) return null;
  const kind = strapi.getModel(row.contentType).kind;
  return kind === 'singleType'
    ? `/content-manager/single-types/${row.contentType}`
    : `/content-manager/collection-types/${row.contentType}/${row.targetDocumentId}`;
}

const readPolicy = [{ name: 'admin::hasPermissions', config: { actions: ['plugin::activity-log.read'] } }];
const exportPolicy = [{ name: 'admin::hasPermissions', config: { actions: ['plugin::activity-log.export'] } }];

module.exports = {
  config: {
    default: { retentionDays: 90 },
    validator(config) {
      const days = Number(config.retentionDays);
      if (!Number.isInteger(days) || days < 1) throw new Error('activity-log: retentionDays must be a whole number of days >= 1');
    },
  },

  contentTypes: { entry: { schema: entrySchema } },

  register({ strapi }) {
    strapi.documents.use(documentMiddleware(strapi));
  },

  async bootstrap({ strapi }) {
    strapi.db.lifecycles.subscribe(mediaLifecycles(strapi));
    // Super Admin holds both by default; grant to other roles in
    // Settings → Roles → Plugins. Export is separate: a CSV leaves the CMS.
    await strapi.service('admin::permission').actionProvider.registerMany([
      { section: 'plugins', displayName: 'Read activity log', uid: 'read', pluginName: 'activity-log' },
      { section: 'plugins', displayName: 'Export activity log', uid: 'export', pluginName: 'activity-log' },
    ]);
    await prune(strapi);
    pruneTimer = setInterval(() => prune(strapi), PRUNE_EVERY_MS);
    pruneTimer.unref?.();
  },

  destroy() {
    if (pruneTimer) clearInterval(pruneTimer);
    pruneTimer = null;
  },

  routes: {
    admin: {
      type: 'admin',
      routes: [
        { method: 'GET', path: '/entries', handler: 'log.find', config: { policies: readPolicy } },
        { method: 'GET', path: '/filters', handler: 'log.filters', config: { policies: readPolicy } },
        { method: 'GET', path: '/export', handler: 'log.export', config: { policies: exportPolicy } },
      ],
    },
  },

  controllers: {
    log: {
      async find(ctx) {
        const page = Math.max(1, Number.parseInt(ctx.query.page, 10) || 1);
        const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, Number.parseInt(ctx.query.pageSize, 10) || 25));
        const where = whereFrom(ctx.query);
        const [results, total] = await Promise.all([
          strapi.db.query(UID).findMany({
            where,
            orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
            offset: (page - 1) * pageSize,
            limit: pageSize,
          }),
          strapi.db.query(UID).count({ where }),
        ]);
        const live = await existingIds(strapi, results);
        ctx.body = {
          results: results.map((r) => ({ ...r, editPath: editPath(strapi, r, live) })),
          pagination: { page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)) },
          retentionDays: Number(strapi.plugin('activity-log').config('retentionDays')) || 90,
        };
      },

      /** Choices for the filter dropdowns: the types and actions present. */
      async filters(ctx) {
        const knex = strapi.db.connection;
        const table = entrySchema.collectionName;
        const [types, actions] = await Promise.all([
          knex(table).distinct('content_type', 'content_type_name').whereNotNull('content_type').orderBy('content_type_name'),
          knex(table).distinct('action').orderBy('action'),
        ]);
        ctx.body = {
          contentTypes: types.map((t) => ({ uid: t.content_type, name: t.content_type_name ?? t.content_type })),
          actions: actions.map((a) => a.action),
        };
      },

      async export(ctx) {
        const stamp = new Date().toISOString().slice(0, 10);
        ctx.set('Content-Type', 'text/csv; charset=utf-8');
        ctx.set('Content-Disposition', `attachment; filename="activity-log-${stamp}.csv"`);
        ctx.set('Cache-Control', 'no-store');
        ctx.body = Readable.from(csvRows(strapi, whereFrom(ctx.query)));
      },
    },
  },

};
