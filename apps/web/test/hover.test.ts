import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

// As in the shared template (golden e40ce6c): a hover never moves an item, so cards and buttons never shift.
const root = join(import.meta.dirname, '..', '..', '..');
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.(astro|css)$/.test(f.name) ? [join(dir, f.name)] : []));

test('a hover never moves an item: no translate, transform or size change in a :hover rule', () => {
  const found: string[] = [];
  for (const f of [...files(join(root, 'apps/web/src')), ...files(join(root, 'packages/ui/styles'))]) {
    for (const m of readFileSync(f, 'utf8').matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)) {
      // Allowed: a photo zooming inside its clipped frame, an arrow icon nudging inside its link, and an overlay
      // sliding inside the clipped photo frame (.view): the card, the text and the layout stay put.
      if (/\bimg\b|\.arrow|\.view\b/.test(m[1])) continue;
      if (m[2].split(';').some((d) => /^\s*(translate|transform|top|bottom|margin|padding|width|height)\s*:/.test(d))) found.push(`${relative(root, f)}: ${m[1].trim()}`);
    }
  }
  assert.deepEqual(found, [], `hover rules that move an item:\n${found.join('\n')}`);
});
