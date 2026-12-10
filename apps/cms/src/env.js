'use strict';

/*
 * Settings check on start (as in the company template's src/env.ts): the CMS refuses to start and names every setting
 * that is missing or half-set, instead of starting broken. Settings that work as a group (the bucket, the website
 * refresh, the first admin) must be all set or all unset. On Railway the refresh is required (without it the website
 * shows old content), and so is somewhere to keep uploads: the bucket, or a Railway volume on public/uploads (as Dose of
 * Island does), because Railway wipes the service's own disk on every deploy.
 */

const REQUIRED = ['APP_KEYS', 'API_TOKEN_SALT', 'ADMIN_JWT_SECRET', 'TRANSFER_TOKEN_SALT', 'JWT_SECRET', 'ENCRYPTION_KEY'];
const GROUPS = {
  bucket: ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
  refresh: ['WEB_REFRESH_URL', 'CMS_REFRESH_SECRET'],
  'first admin': ['BOOTSTRAP_ADMIN_EMAIL', 'BOOTSTRAP_ADMIN_PASSWORD'],
};
const URLS = ['S3_ENDPOINT', 'WEB_REFRESH_URL', 'SHOP_PUBLIC_URL', 'PUBLIC_URL'];

/** Every problem with the settings, in plain words (empty when they are fine). */
function envProblems(env) {
  const set = (k) => typeof env[k] === 'string' && env[k].trim() !== '';
  const onRailway = set('RAILWAY_ENVIRONMENT_NAME');
  const problems = REQUIRED.filter((k) => !set(k)).map((k) => `${k} is not set`);
  if (!set('DATABASE_URL') && !set('DATABASE_PASSWORD')) problems.push('DATABASE_URL (or DATABASE_PASSWORD) is not set');
  for (const [name, keys] of Object.entries(GROUPS)) {
    const missing = keys.filter((k) => !set(k));
    // Railway sets RAILWAY_VOLUME_MOUNT_PATH when a volume is attached: uploads then live on it, and no bucket is needed.
    const required = onRailway && (name === 'refresh' || (name === 'bucket' && !set('RAILWAY_VOLUME_MOUNT_PATH')));
    if (missing.length && (required || missing.length < keys.length)) {
      problems.push(`${name}: ${missing.join(', ')} not set${required ? (name === 'bucket' ? ' (required on Railway unless a volume holds the uploads)' : ' (required on Railway)') : ' (set all of the group, or none)'}`);
    }
  }
  for (const k of URLS.filter(set)) {
    try { new URL(env[k]); } catch { problems.push(`${k} is not a web address`); }
  }
  for (const origin of (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    try { new URL(origin); } catch { problems.push(`CORS_ORIGINS: "${origin}" is not a web address`); }
  }
  // Strapi's env.bool reads anything but exactly "true" as false, so a blank line or "TRUE" would quietly turn database
  // encryption or its certificate check off (company template, 1f7bb2e). Unset keeps the safe default.
  for (const k of ['DATABASE_SSL', 'DATABASE_SSL_REJECT_UNAUTHORIZED']) {
    if (k in env && !['true', 'false'].includes(env[k])) problems.push(`${k} must be true or false (or not set at all)`);
  }
  if (set('BOOTSTRAP_ADMIN_PASSWORD') && env.BOOTSTRAP_ADMIN_PASSWORD.length < 8) problems.push('BOOTSTRAP_ADMIN_PASSWORD is shorter than 8 characters');
  return problems;
}

function validateEnv(env = process.env) {
  const problems = envProblems(env);
  if (problems.length) throw new Error(`The CMS settings are not complete:\n  ${problems.join('\n  ')}`);
}

module.exports = { envProblems, validateEnv };
