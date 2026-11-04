/**
 * The shopper's IP address for ShopperContext.ip (the per-IP limit on link emails).
 *
 * Behind proxies the site trusts (`trustedHops`, e.g. 1 on Railway), each proxy appends the address it got the
 * request from to X-Forwarded-For, so the shopper's address is `trustedHops` entries from the right. Entries further
 * left were sent by the client and can say anything, so they are never used. Without trusted proxies (0: local,
 * compose) the header is ignored and the connection's own address is used.
 *
 * Returns undefined when it can't tell (then there is no per-IP limit; the per-session and per-account ones still
 * apply): never the proxy's own address, which every shopper would share.
 */
export function clientIp(o: { forwardedFor?: string | null; clientAddress?: () => string; trustedHops: number }): string | undefined {
  const ok = (ip: string | undefined) => (ip && /^[0-9A-Fa-f:.]{2,45}$/.test(ip) ? ip : undefined);
  if (o.trustedHops > 0) {
    const entries = (o.forwardedFor ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return entries.length >= o.trustedHops ? ok(entries[entries.length - o.trustedHops]) : undefined;
  }
  try {
    return ok(o.clientAddress?.());
  } catch {
    return undefined; // not known (prerendering, some adapters)
  }
}
