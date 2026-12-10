import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { parseParams } from '../src/params.js';
import { HttpError } from '../src/errors.js';

const cfg = loadConfig({ STRAPI_URL: 'https://cms.example.com' });

describe('parseParams', () => {
  it('returns null only when the query is entirely empty (passthrough)', () => {
    expect(parseParams({}, cfg)).toBeNull();
  });

  it('rejects unknown query keys instead of ignoring them', () => {
    // a typo'd param would otherwise silently ship the full-size original
    expect(() => parseParams({ width: '800' }, cfg)).toThrowError(HttpError);
    expect(() => parseParams({ W: '800' }, cfg)).toThrowError(HttpError);
    expect(() => parseParams({ utm_source: 'fb' }, cfg)).toThrowError(HttpError);
    expect(() => parseParams({ w: '800', bogus: '1' }, cfg)).toThrowError(HttpError);
  });

  it('parses width, height, quality, format, fit', () => {
    expect(parseParams({ w: '800', h: '600', q: '70', f: 'webp', fit: 'contain' }, cfg)).toEqual({
      width: 800,
      height: 600,
      quality: 70,
      format: 'webp',
      fit: 'contain',
    });
  });

  it('defaults fit to cover', () => {
    expect(parseParams({ w: '100' }, cfg)).toEqual({ width: 100, fit: 'cover' });
  });

  it('accepts jpg as an alias for jpeg', () => {
    expect(parseParams({ f: 'jpg' }, cfg)?.format).toBe('jpeg');
  });

  it('rejects non-integer dimensions', () => {
    for (const bad of ['abc', '1.5', '-5', '1e3', '', '10px']) {
      expect(() => parseParams({ w: bad }, cfg)).toThrowError(HttpError);
    }
  });

  it('rejects zero and out-of-range dimensions instead of clamping', () => {
    expect(() => parseParams({ w: '0' }, cfg)).toThrowError(HttpError);
    expect(() => parseParams({ w: String(cfg.maxWidth + 1) }, cfg)).toThrowError(HttpError);
    expect(() => parseParams({ h: String(cfg.maxHeight + 1) }, cfg)).toThrowError(HttpError);
  });

  it('rejects quality outside 1-100', () => {
    expect(() => parseParams({ q: '0' }, cfg)).toThrowError(HttpError);
    expect(() => parseParams({ q: '101' }, cfg)).toThrowError(HttpError);
  });

  it('rejects formats not in the allowlist', () => {
    expect(() => parseParams({ f: 'bmp' }, cfg)).toThrowError(HttpError);
    expect(() => parseParams({ f: 'gif' }, cfg)).toThrowError(HttpError); // not in default allowlist
  });

  it('rejects unknown fit values', () => {
    expect(() => parseParams({ fit: 'zoom' }, cfg)).toThrowError(HttpError);
  });
});
