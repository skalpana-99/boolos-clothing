'use strict';

const fs = require('node:fs');

/*
 * Strapi refuses HTML and XML uploads by type (config/plugins.js), but it can only tell a type from the content for
 * binary files: an HTML file renamed to photo.png gets through as an image. This looks at the start of every
 * uploaded file:
 *   - an SVG drawing is cleaned (DOMPurify's SVG rules: no scripts, event handlers, embedded HTML or javascript:
 *     links) and the cleaned file is what gets stored; one with nothing safe left is refused;
 *   - any other markup (HTML, XML) is refused, whatever its name and type say.
 */
const MARKUP = /^(?:﻿)?\s*<(?:!doctype|html|\?xml|svg|script|body|head|iframe|!--)/i;

function head(filepath, bytes = 512) {
  const fd = fs.openSync(filepath, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function looksLikeMarkup(filepath) {
  return MARKUP.test(head(filepath));
}

/** An SVG drawing: named or typed as one, or starting with <svg (after an optional XML line and comments). */
function isSvg(file, start) {
  const name = String(file.originalFilename ?? file.name ?? '');
  return /\.svg$/i.test(name) || file.mimetype === 'image/svg+xml' || /^(?:﻿)?\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(start);
}

let purifier = null;
function purify() {
  if (!purifier) {
    const { JSDOM } = require('jsdom');
    const createDOMPurify = require('dompurify');
    purifier = createDOMPurify(new JSDOM('').window);
  }
  return purifier;
}

/** The SVG with everything that could run removed; null when no <svg> drawing is left. */
function cleanSvg(text) {
  const clean = purify().sanitize(text, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['foreignObject', 'script', 'style'], FORBID_ATTR: ['style'] });
  return /<svg[\s>]/i.test(clean) ? clean : null;
}

const refuse = (ctx, file, why) => {
  ctx.status = 400;
  ctx.body = { data: null, error: { status: 400, name: 'ValidationError', message: `${file.originalFilename ?? file.name ?? 'This file'} ${why}` } };
};

const uploadContentCheck = () => async (ctx, next) => {
  const files = ctx.request.files ? Object.values(ctx.request.files).flat() : [];
  for (const file of files) {
    const filepath = file.filepath ?? file.path;
    if (!filepath) continue;
    const start = head(filepath);
    if (isSvg(file, start)) {
      const clean = cleanSvg(fs.readFileSync(filepath, 'utf8'));
      if (!clean) return refuse(ctx, file, "isn't a drawing that can be shown safely.");
      fs.writeFileSync(filepath, clean);
      file.size = Buffer.byteLength(clean);
      file.mimetype = 'image/svg+xml';
      continue;
    }
    if (MARKUP.test(start)) return refuse(ctx, file, 'is a web page or markup file, which can\'t be uploaded.');
  }
  await next();
};

module.exports = uploadContentCheck;
module.exports.looksLikeMarkup = looksLikeMarkup;
module.exports.cleanSvg = cleanSvg;
module.exports.isSvg = isSvg;
