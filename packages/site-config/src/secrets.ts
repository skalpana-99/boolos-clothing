/*
 * A settings file must never hold a secret. This finds values that look like one (long random strings,
 * PEM keys, JWTs, tokens with known prefixes), so a pasted key is caught before it is committed.
 */
const SECRET_SHAPES: { why: string; test: (s: string) => boolean }[] = [
  { why: 'a PEM key', test: (s) => s.includes('-----BEGIN') },
  { why: 'a JWT', test: (s) => /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(s) },
  { why: 'a known token prefix', test: (s) => /^(sk_|pk_live_|ghp_|gho_|xox[bap]-|AKIA)/.test(s) },
  { why: 'a long random string', test: (s) => s.length >= 32 && /^[A-Za-z0-9+/=_-]+$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s) },
];

export function secretShapedValues(value: unknown, path: string[] = []): { path: string; why: string }[] {
  if (typeof value === 'string') {
    const hit = SECRET_SHAPES.find((shape) => shape.test(value));
    return hit ? [{ path: path.join('.') || '(root)', why: hit.why }] : [];
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => secretShapedValues(v, [...path, String(i)]));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => (k === '$schema' ? [] : secretShapedValues(v, [...path, k])));
  }
  return [];
}
