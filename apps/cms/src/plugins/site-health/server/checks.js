'use strict';

/*
 * Site health checks (from the company template's site-health plugin, the six that fit this CMS): each says pass,
 * warn or fail, in plain words, with what to do about it. They store nothing and send no email, so they are safe to
 * run any time. Everything they touch is handed in, so the tests can run them without a CMS.
 */
const { envProblems } = require('../../../env');

const TIMEOUT_MS = 8000;
const pass = (message) => ({ status: 'pass', message });
const warn = (message, remedy) => ({ status: 'warn', message, remedy });
const fail = (message, remedy) => ({ status: 'fail', message, remedy });
const isSet = (env, k) => typeof env[k] === 'string' && env[k].trim() !== '';

/** The shop's address: from WEB_REFRESH_URL (always set on Railway), else SHOP_PUBLIC_URL. */
function shopOrigin(env) {
  for (const k of ['WEB_REFRESH_URL', 'SHOP_PUBLIC_URL']) {
    try { if (isSet(env, k)) return new URL(env[k]).origin; } catch { /* not a web address: the settings check says so */ }
  }
  return '';
}

// redirect: 'error' so the refresh secret is never carried to wherever a redirect points.
const get = (fetchFn, url, init = {}) => fetchFn(url, { redirect: 'error', ...init, signal: AbortSignal.timeout(5000) });

const CHECKS = [
  {
    name: 'Database',
    verifies: 'The CMS reaches its database quickly.',
    async run({ db }) {
      const t0 = Date.now();
      await db.raw('select 1');
      const ms = Date.now() - t0;
      if (ms > 1500) return warn(`The database answered in ${ms} ms, so the admin will feel slow.`, "Use the database's private (internal) address, not the public one.");
      return pass(`The database answered in ${ms} ms.`);
    },
  },
  {
    name: 'Settings',
    verifies: 'Every setting the CMS needs is present and well formed.',
    async run({ env }) {
      const problems = envProblems(env);
      if (problems.length) return fail(problems.join('; '), 'Fix these in the service variables (Railway) or .env, then restart.');
      return pass('All settings are present and well formed.');
    },
  },
  {
    name: 'Photo storage',
    verifies: 'Uploads reach their storage (the bucket, or the Railway volume) and can be removed again.',
    async run({ env, upload }) {
      const where = isSet(env, 'S3_BUCKET') ? `the bucket "${env.S3_BUCKET}"` : isSet(env, 'RAILWAY_VOLUME_MOUNT_PATH') ? 'the Railway volume' : null;
      if (!where) {
        if (isSet(env, 'RAILWAY_ENVIRONMENT_NAME')) return fail('No bucket or volume is set, so uploads are saved on a disk that is wiped on every deploy.', 'Attach a Railway volume at public/uploads, or set the S3_* settings to a Railway bucket.');
        return warn('No bucket is set: uploads are saved on this computer (fine for local work).');
      }
      // A fixed name, so a failed delete leaves at most one test file behind.
      const probe = { hash: 'site-health-check', ext: '.txt', mime: 'text/plain', name: 'site-health-check.txt', buffer: Buffer.from('site health check'), size: 0.02 };
      await upload.upload(probe);
      const removed = await upload.delete(probe).then(() => true, () => false);
      if (!removed) return warn(`A test file was saved to ${where} but could not be removed (site-health-check.txt is left there).`, 'Give the storage permission to delete files: editors replacing photos need it too.');
      return pass(`A test file was saved to ${where} and removed again.`);
    },
  },
  {
    name: 'CMS emails',
    verifies: "Strapi's own emails (forgot password, inviting an editor) can be sent.",
    async run({ emailProvider }) {
      if (!emailProvider || emailProvider === 'sendmail') {
        return warn("Strapi's own emails are not set up, so forgot-password and invite emails don't arrive. (The shop's emails to customers are separate and not affected.)", 'Until this is set up, a super admin resets passwords and shares invite links by hand.');
      }
      return pass(`Strapi sends its emails through ${emailProvider}.`);
    },
  },
  {
    name: 'Website refresh',
    verifies: 'After a publish, the website is told to show the new content at once.',
    async run({ env, fetchFn }) {
      if (!isSet(env, 'WEB_REFRESH_URL') || !isSet(env, 'CMS_REFRESH_SECRET')) {
        return warn('WEB_REFRESH_URL or CMS_REFRESH_SECRET is not set: published changes show only when the website\'s copy runs out (a few minutes).', 'Set both, with the same secret as the website.');
      }
      const without = await get(fetchFn, env.WEB_REFRESH_URL, { method: 'POST' });
      if (without.status !== 403) return fail(`The website accepted a refresh without the secret (answer ${without.status}).`, 'Check the website\'s CMS_REFRESH_SECRET is set.');
      const res = await get(fetchFn, env.WEB_REFRESH_URL, { method: 'POST', headers: { 'x-cms-secret': env.CMS_REFRESH_SECRET } });
      if (res.status === 403) return fail('The website refused our secret: the two services have different CMS_REFRESH_SECRET values.', 'Set the same value on both and redeploy.');
      if (!res.ok) return fail(`The website answered ${res.status} to the refresh.`, 'Check the web service is running and WEB_REFRESH_URL points at its /api/cms/refresh.');
      return pass('The website accepts our refresh and refuses one without the secret.');
    },
  },
  {
    name: 'Website',
    verifies: 'The shop is up and can read the CMS.',
    async run({ env, fetchFn }) {
      const origin = shopOrigin(env);
      if (!origin) return warn("The shop's address is unknown (WEB_REFRESH_URL and SHOP_PUBLIC_URL are not set).");
      const t0 = Date.now();
      const res = await get(fetchFn, `${origin}/readyz`);
      const ms = Date.now() - t0;
      let body = null;
      try { body = await res.json(); } catch { /* not JSON */ }
      if (!res.ok || !body?.ok) return fail(`The shop at ${origin} is not ready (answer ${res.status}).`, 'Check the web service deployment and its logs.');
      if (body.checks?.cms === false) return warn(`The shop is up (${ms} ms) but cannot read the CMS, so it shows its built-in wording.`, "Check the website's CMS_URL and CMS_TOKEN.");
      return pass(`The shop is up at ${origin} (${ms} ms) and reads the CMS.`);
    },
  },
];

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(() => resolve(fail(`No answer within ${ms / 1000} seconds.`)), ms); })])
    .finally(() => clearTimeout(timer));
}

/** Runs every check (all at once); a check that throws is a fail with its error. */
async function runChecks(deps, timeoutMs = TIMEOUT_MS) {
  return Promise.all(CHECKS.map(async (c) => {
    const t0 = Date.now();
    let result;
    try { result = await withTimeout(c.run(deps), timeoutMs); } catch (err) { result = fail(String(err?.message ?? err)); }
    return { name: c.name, verifies: c.verifies, ms: Date.now() - t0, ...result };
  }));
}

module.exports = { runChecks, shopOrigin };
