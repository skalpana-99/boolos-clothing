'use strict';

/*
 * Admin skin engine (reusable: no shop words in here; copy this file into any Strapi 5 project).
 *
 * The admin "skin": plain field names, help under the fields, the order of fields on each edit screen, and the
 * columns and name used in the lists. Strapi keeps all of this in its own view settings (core_store), not in the
 * schemas or Strapi's code, so this never changes the data or the API and survives Strapi updates.
 *
 * Applied every time Strapi starts (bootstrap). What is written here wins: change the words or the order in this file,
 * not in "Configure the view" in the admin (an admin change there lasts until the next restart). Fields not listed
 * here get a readable name made from the code name (productName -> "Product name") while their name is still the code
 * name, and keep their place; a field added later and not placed here goes to the bottom of its screen.
 *
 * Layout rows list field names; each field keeps the width Strapi gave it, and a row that is too wide is split.
 */

// Code-name words read out in plain English by readable().
const WORDS = { seo: 'SEO', href: 'link', url: 'link', cta: 'button', faq: 'FAQ', erp: 'ERP', uid: 'ID', svg: 'SVG', lucide: 'icon' };
/** productName -> "Product name", viewAllHref -> "View all link". */
const readable = (name) => {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_]+/).map((w) => WORDS[w.toLowerCase()] ?? w.toLowerCase());
  const s = words.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** The stored layout reordered to `rows` (each field keeps its width; unplaced fields stay at the bottom). */
function arrange(current, rows) {
  const width = new Map(current.flat().map((f) => [f.name, f.size]));
  const placed = new Set();
  const out = [];
  for (const row of rows) {
    let line = [];
    let used = 0;
    for (const name of row) {
      if (!width.has(name) || placed.has(name)) continue;
      const size = width.get(name);
      if (used + size > 12 && line.length) { out.push(line); line = []; used = 0; }
      line.push({ name, size });
      used += size;
      placed.add(name);
    }
    if (line.length) out.push(line);
  }
  for (const row of current) {
    const rest = row.filter((f) => !placed.has(f.name));
    if (rest.length) out.push(rest);
  }
  return out;
}

/** One view configuration with the skin applied; `changed` says whether anything moved. */
function skinned(config, skin = {}) {
  const metadatas = structuredClone(config.metadatas ?? {});
  const before = JSON.stringify([config.metadatas, config.layouts, config.settings]);
  for (const [name, meta] of Object.entries(metadatas)) {
    if (!meta.edit || meta.edit.label === undefined) continue; // id and timestamps: nothing to name
    const want = skin.fields?.[name];
    const label = want?.label ?? (meta.edit.label === name ? readable(name) : meta.edit.label);
    meta.edit = {
      ...meta.edit,
      label,
      ...(want?.help !== undefined ? { description: want.help } : {}),
      ...(want?.editable !== undefined ? { editable: want.editable } : {}),
    };
    if (meta.list) meta.list = { ...meta.list, label };
  }
  const layouts = { ...config.layouts };
  if (skin.layout && Array.isArray(layouts.edit)) layouts.edit = arrange(layouts.edit, skin.layout);
  if (skin.list && Array.isArray(layouts.list)) layouts.list = skin.list.filter((f) => metadatas[f]);
  const settings = { ...config.settings, ...(skin.mainField && metadatas[skin.mainField] ? { mainField: skin.mainField, defaultSortBy: skin.mainField } : {}) };
  const next = { settings, metadatas, layouts, ...(config.options ? { options: config.options } : {}) };
  return { next, changed: JSON.stringify([next.metadatas, next.layouts, next.settings]) !== before };
}

/** `skin` = { types: { uid: { mainField, list, fields: { name: { label, help, editable } }, layout } }, components: { ... } } */
async function applyAdminSkin(strapi, skin) {
  const cm = strapi.plugin('content-manager');
  const jobs = [
    ...Object.keys(strapi.contentTypes).filter((uid) => uid.startsWith('api::')).map((uid) => [cm.service('content-types'), strapi.contentTypes[uid], skin.types?.[uid]]),
    ...Object.keys(strapi.components).map((uid) => [cm.service('components'), strapi.components[uid], skin.components?.[uid]]),
  ];
  let views = 0;
  for (const [service, model, skin] of jobs) {
    try {
      const { next, changed } = skinned(await service.findConfiguration(model), skin);
      if (!changed) continue;
      await service.updateConfiguration(model, next); // replaces the whole record, so everything is passed back
      views += 1;
    } catch (err) {
      strapi.log.warn(`[admin skin] ${model.uid}: ${err.message}`); // looks only; the CMS works without it
    }
  }
  if (views) strapi.log.info(`[admin skin] updated ${views} edit screens`);
}

module.exports = { applyAdminSkin, readable, arrange, skinned };
