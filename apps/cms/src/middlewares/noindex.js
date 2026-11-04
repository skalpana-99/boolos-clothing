'use strict';

/** The CMS is never for search engines: every answer (admin, API, uploads) says so. */
module.exports = () => async (ctx, next) => {
  await next();
  ctx.set('X-Robots-Tag', 'noindex, nofollow');
};
