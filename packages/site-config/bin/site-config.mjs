#!/usr/bin/env node
// Usage: node packages/site-config/bin/site-config.mjs validate [site.config.json]
import { loadSiteConfig, SiteConfigError } from '../src/index.ts';

const [cmd = 'validate', file = 'site.config.json'] = process.argv.slice(2);
if (cmd !== 'validate') {
  console.error('Usage: site-config validate [file]');
  process.exit(2);
}
try {
  const cfg = loadSiteConfig(file);
  console.log(`OK: ${file} (${cfg.id}, "${cfg.displayName}", environments: ${Object.keys(cfg.environments).join(', ') || 'none'})`);
} catch (err) {
  console.error(err instanceof SiteConfigError ? err.message : err);
  process.exit(1);
}
