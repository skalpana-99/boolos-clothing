/*
 * Public pages (HTML, XML, JSON) go out gzipped when the browser accepts it: the home page drops from about 80 KB to
 * about 14 KB, a few round trips less on a slow or far connection. The node server doesn't compress them itself.
 * Pages about one shopper are left as they are: compressing a secret next to text a visitor can type into the page
 * can leak it (the "BREACH" attack), and those pages are small anyway.
 */
export function compressed(request: Request, res: Response, aboutOneShopper: boolean): Response {
  const type = res.headers.get('content-type') ?? '';
  const ok = res.body && res.status === 200 && request.method === 'GET' && !aboutOneShopper
    && !res.headers.has('content-encoding') && /^(text\/html|application\/(json|xml)|text\/xml)/.test(type)
    && /\bgzip\b/.test(request.headers.get('accept-encoding') ?? '');
  if (!ok) return res;
  const headers = new Headers(res.headers);
  headers.set('content-encoding', 'gzip');
  headers.delete('content-length');
  headers.append('vary', 'Accept-Encoding');
  return new Response(res.body!.pipeThrough(new CompressionStream('gzip')), { status: res.status, statusText: res.statusText, headers });
}
