'use strict';

/*
 * The public role (anyone without a login) gets nothing, on every start. The website reads with its API token
 * (CMS_TOKEN), because a public find on draft-and-publish types also answers ?status=draft. And the shop has no
 * customer accounts in Strapi, but on a fresh database users-permissions gives the public role its auth.* grants
 * (sign-up, login, password reset, ...) and stores allow_register: true, so anyone could make an account and get a
 * login token (company template, 1f7bb2e). Both are undone here; a box ticked in the admin lasts until the next start.
 */
async function revokePublicAccess(strapi) {
  const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'public' } });
  if (role) {
    const removed = await strapi.db.query('plugin::users-permissions.permission').deleteMany({ where: { role: role.id } });
    if (removed?.count) strapi.log.info(`[permissions] public role: removed ${removed.count} permission(s); the website reads with its API token`);
  }
  // Sign-up is a stored setting as well as a grant: the register route checks allow_register alone.
  const store = strapi.store({ type: 'plugin', name: 'users-permissions' });
  const advanced = await store.get({ key: 'advanced' });
  if (advanced && advanced.allow_register !== false) {
    await store.set({ key: 'advanced', value: { ...advanced, allow_register: false } });
    strapi.log.warn('[permissions] public sign-up turned off (users-permissions allow_register)');
  }
}

module.exports = { revokePublicAccess };
