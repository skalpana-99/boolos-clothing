# Lighthouse report viewer (vendored)

`standalone.js` is Lighthouse's own report renderer, copied unchanged from the npm package `lighthouse@13.5.0`
(`dist/report/standalone.js`; Apache-2.0, see `LICENSE`). It is the same viewer pagespeed.web.dev and Chrome DevTools
use. The Site speed page uses it to show a saved run's full report (`server/report-page.js`) without asking Google again.

It is copied rather than installed because the `lighthouse` package pulls in a browser driver the CMS never needs.

To update: download `https://registry.npmjs.org/lighthouse/-/lighthouse-<version>.tgz`, take
`package/dist/report/standalone.js` and `package/LICENSE`, and change the version here. Match the Lighthouse version
PageSpeed Insights reports (the Site speed page shows it on each run); newer viewers read older reports.
