import type { APIRoute } from 'astro';
import { shop } from '../lib/shop.ts';
import { cms } from '../lib/cms.ts';
import { site } from '../lib/site.ts';
import { env } from '../lib/env.ts';

/** "Can it serve shoppers?" Checks the settings file, the ports (catalogue) and the CMS. */
export const GET: APIRoute = async () => {
  const checks: Record<string, boolean> = {};
  try { checks.siteConfig = !!site().id; } catch { checks.siteConfig = false; }
  try { checks.ports = (await shop().getProducts({ limit: 1 })).length >= 0; } catch { checks.ports = false; }
  checks.cms = (await cms.siteSetting()) !== null;
  const ok = checks.siteConfig && checks.ports; // the CMS being down degrades the site but does not stop sales
  return new Response(JSON.stringify({ ok, adapter: shop().adapter, environment: env.appEnv, checks }), {
    status: ok ? 200 : 503,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
};
