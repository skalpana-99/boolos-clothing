import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { resolveUpstreamUrl } from '../src/path.js';
import { HttpError } from '../src/errors.js';

const cfg = loadConfig({ STRAPI_URL: 'https://cms.example.com' });

function status(fn: () => unknown): number | undefined {
  try {
    fn();
    return undefined;
  } catch (err) {
    return err instanceof HttpError ? err.status : -1;
  }
}

describe('resolveUpstreamUrl', () => {
  it('resolves an allowed path against the upstream origin', () => {
    const url = resolveUpstreamUrl('/uploads/photo_abc123.jpg', cfg);
    expect(url.href).toBe('https://cms.example.com/uploads/photo_abc123.jpg');
  });

  it('strips query and hash from the upstream URL', () => {
    const url = resolveUpstreamUrl('/uploads/a.png?x=1#frag', cfg);
    expect(url.href).toBe('https://cms.example.com/uploads/a.png');
  });

  it('rejects an empty path with 404', () => {
    expect(status(() => resolveUpstreamUrl('', cfg))).toBe(404);
    expect(status(() => resolveUpstreamUrl('/', cfg))).toBe(404);
  });

  it('rejects paths outside the allowed prefixes with 403', () => {
    expect(status(() => resolveUpstreamUrl('/admin/secret.png', cfg))).toBe(403);
    expect(status(() => resolveUpstreamUrl('/uploads-evil/x.png', cfg))).toBe(403);
  });

  it('rejects dot-segment traversal escaping the prefix', () => {
    expect(status(() => resolveUpstreamUrl('/uploads/../secret.png', cfg))).toBe(403);
    expect(status(() => resolveUpstreamUrl('/uploads/a/../../secret.png', cfg))).toBe(403);
  });

  it('rejects percent-encoded dot-segment traversal', () => {
    expect(status(() => resolveUpstreamUrl('/uploads/%2e%2e/secret.png', cfg))).toBe(403);
    expect(status(() => resolveUpstreamUrl('/uploads/%2E%2E/secret.png', cfg))).toBe(403);
  });

  it('rejects encoded path separators (%2f / %5c) that smuggle a traversal', () => {
    // these would slip past a raw startsWith('/uploads/') and reach an upstream
    // that decodes them back into ../ traversal
    expect(status(() => resolveUpstreamUrl('/uploads/a%2f..%2f..%2fadmin/x.png', cfg))).toBe(400);
    expect(status(() => resolveUpstreamUrl('/uploads/a%2F..%2F..%2Fadmin/x.png', cfg))).toBe(400);
    expect(status(() => resolveUpstreamUrl('/uploads/a%2e%2e%2f%2e%2e%2fadmin/x.png', cfg))).toBe(400);
    expect(status(() => resolveUpstreamUrl('/uploads/a%5c..%5csecret.png', cfg))).toBe(400);
  });

  it('keeps in-prefix dot segments that do not escape', () => {
    const url = resolveUpstreamUrl('/uploads/sub/../photo.jpg', cfg);
    expect(url.href).toBe('https://cms.example.com/uploads/photo.jpg');
  });

  it('rejects protocol-relative URLs targeting another origin', () => {
    expect(status(() => resolveUpstreamUrl('//evil.example/a.png', cfg))).toBe(403);
  });

  it('rejects backslashes', () => {
    const backslashPath = '/uploads' + String.fromCharCode(92) + '..' + String.fromCharCode(92) + 'secret.png';
    expect(status(() => resolveUpstreamUrl(backslashPath, cfg))).toBe(400);
  });

  it('rejects control characters (tab, newline, NUL)', () => {
    for (const code of [0, 9, 10, 127]) {
      const path = '/uploads/a' + String.fromCharCode(code) + '.png';
      expect(status(() => resolveUpstreamUrl(path, cfg)), `char ${code}`).toBe(400);
    }
  });

  it('allows spaces in filenames (percent-encoded upstream)', () => {
    const url = resolveUpstreamUrl('/uploads/my photo.png', cfg);
    expect(url.pathname).toBe('/uploads/my%20photo.png');
  });

  it('supports multiple allowed prefixes', () => {
    const multi = loadConfig({
      STRAPI_URL: 'https://cms.example.com',
      ALLOWED_PATH_PREFIXES: '/uploads/, /assets/',
    });
    expect(resolveUpstreamUrl('/assets/logo.png', multi).pathname).toBe('/assets/logo.png');
    expect(status(() => resolveUpstreamUrl('/other/logo.png', multi))).toBe(403);
  });

  it('normalizes prefixes without a trailing slash so /uploads does not match /uploads-evil', () => {
    const cfgNoSlash = loadConfig({
      STRAPI_URL: 'https://cms.example.com',
      ALLOWED_PATH_PREFIXES: '/uploads',
    });
    expect(resolveUpstreamUrl('/uploads/a.png', cfgNoSlash).pathname).toBe('/uploads/a.png');
    expect(status(() => resolveUpstreamUrl('/uploads-evil/a.png', cfgNoSlash))).toBe(403);
  });
});
