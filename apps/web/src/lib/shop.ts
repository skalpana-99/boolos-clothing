import { env } from './env.ts';
import { withContentImages } from './content-images.ts';
import { buildPorts, type BuiltPorts } from './ports-build.ts';
import { remotePorts } from './ports-remote.ts';

/*
 * The one ports instance for this server. Pages and API routes import `shop()` and never talk to
 * the ERP any other way (house rule: packages/ports is the only code that knows about the ERP).
 * With COMMERCE_URL set (staging, live) every call goes to the private commerce service, which holds the ERP keys;
 * without it (local, tests) the ports run here.
 */
let instance: BuiltPorts | null = null;

export function shop(): BuiltPorts {
  if (instance) return instance;
  const ports = env.commerceUrl
    ? remotePorts(env.commerceUrl, env.commerceSecret, env.portsAdapter === 'mock' ? 'mock' : 'storefront')
    : buildPorts();
  instance = withContentImages(ports);
  return instance;
}

/**
 * Start the feed sync job, once. Called from the middleware on the first request the server gets, which is the health
 * check (/livez) seconds after boot. Never awaited by a request; a shop without the job does nothing here.
 * When the shop is split, the sync-worker service runs the job and this does nothing.
 */
let started = false;
export function startBackgroundJobs(): void {
  if (started || env.commerceUrl) return;
  started = true;
  try {
    shop().feedSync?.start();
  } catch (err) {
    console.error(JSON.stringify({ event: 'background_jobs_not_started', error: err instanceof Error ? err.message : String(err) }));
  }
}
