# redirects

Editor-managed redirects (spec §11.4): a collection (from, to, statusCode,
isRegex) served to the frontend as one cached list (`GET /redirects/list`,
tag `redirects`), plus a hit counter (`POST /redirects/hit`) showing which
redirects are load-bearing before someone prunes them.

The hit endpoint is unauthenticated by design and therefore write-bounded:
hits aggregate in memory and flush every 30s — at most one DB write per
distinct redirect per window, whatever an anonymous caller sends. Up to 30s
of counts are lost on shutdown; acceptable for analytics.

**Boundary (spec §11.5):** never a rendering dependency. With
`PLUGIN_REDIRECTS=false` the frontend evaluates zero redirects and every page
still renders. The plugin imports no app code.
