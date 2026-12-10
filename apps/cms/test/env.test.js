'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { envProblems } = require('../src/env');

const base = {
  APP_KEYS: 'a,b', API_TOKEN_SALT: 's', ADMIN_JWT_SECRET: 's', TRANSFER_TOKEN_SALT: 's', JWT_SECRET: 's', ENCRYPTION_KEY: 's',
  DATABASE_URL: 'postgres://cms@db/cms',
};
const bucket = { S3_ENDPOINT: 'https://t3.storageapi.dev', S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's' };
const refresh = { WEB_REFRESH_URL: 'http://web:4321/api/cms/refresh', CMS_REFRESH_SECRET: 's' };

test('settings check: complete settings pass, locally and on Railway', () => {
  assert.deepEqual(envProblems(base), []);
  assert.deepEqual(envProblems({ ...base, ...bucket, ...refresh, RAILWAY_ENVIRONMENT_NAME: 'Staging' }), []);
});

test('settings check: a missing secret or database is named', () => {
  const { JWT_SECRET, DATABASE_URL, ...rest } = base;
  assert.deepEqual(envProblems(rest), ['JWT_SECRET is not set', 'DATABASE_URL (or DATABASE_PASSWORD) is not set']);
  assert.deepEqual(envProblems({ ...rest, JWT_SECRET: 's', DATABASE_PASSWORD: 'p' }), []);
});

test('settings check: a half-set group is refused; on Railway the bucket and refresh are required', () => {
  assert.match(envProblems({ ...base, S3_BUCKET: 'b' }).join(), /bucket: S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY not set/);
  assert.match(envProblems({ ...base, BOOTSTRAP_ADMIN_EMAIL: 'a@b.test' }).join(), /first admin: BOOTSTRAP_ADMIN_PASSWORD/);
  const railway = envProblems({ ...base, RAILWAY_ENVIRONMENT_NAME: 'Staging' }).join('\n');
  assert.match(railway, /bucket: .* \(required on Railway unless a volume holds the uploads\)/);
  assert.match(railway, /refresh: .* \(required on Railway\)/);
  // A Railway volume holding the uploads stands in for the bucket (as on Dose of Island).
  const volume = envProblems({ ...base, ...refresh, RAILWAY_ENVIRONMENT_NAME: 'Staging', RAILWAY_VOLUME_MOUNT_PATH: '/app/apps/cms/public/uploads' });
  assert.deepEqual(volume, []);
});

test('settings check: addresses must be web addresses; a short first-admin password is refused', () => {
  assert.deepEqual(envProblems({ ...base, ...bucket, S3_ENDPOINT: 'not a url' }), ['S3_ENDPOINT is not a web address']);
  assert.deepEqual(envProblems({ ...base, CORS_ORIGINS: 'https://shop.test, nope' }), ['CORS_ORIGINS: "nope" is not a web address']);
  assert.deepEqual(envProblems({ ...base, BOOTSTRAP_ADMIN_EMAIL: 'a@b.test', BOOTSTRAP_ADMIN_PASSWORD: 'short' }), ['BOOTSTRAP_ADMIN_PASSWORD is shorter than 8 characters']);
});

test('settings check: the database encryption flags are exactly true or false when set (Strapi reads a blank as false)', () => {
  assert.deepEqual(envProblems({ ...base, DATABASE_SSL: 'true', DATABASE_SSL_REJECT_UNAUTHORIZED: 'false' }), []);
  assert.deepEqual(envProblems({ ...base, DATABASE_SSL_REJECT_UNAUTHORIZED: '' }), ['DATABASE_SSL_REJECT_UNAUTHORIZED must be true or false (or not set at all)']);
  assert.deepEqual(envProblems({ ...base, DATABASE_SSL: 'TRUE' }), ['DATABASE_SSL must be true or false (or not set at all)']);
});
