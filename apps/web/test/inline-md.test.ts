import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inline } from '../src/lib/inline-md.ts';

test('inline text: safe links become links, everything else stays plain text', () => {
  assert.equal(inline('See [Delivery](/policies/shipping-policy).'), 'See <a href="/policies/shipping-policy">Delivery</a>.');
  assert.equal(inline('[Us](https://wa.me/1)'), '<a href="https://wa.me/1" target="_blank" rel="noopener">Us</a>');
  assert.equal(inline('[Mail](mailto:a@b.test) [Call](tel:+94) [Top](#top)'), '<a href="mailto:a@b.test">Mail</a> <a href="tel:+94">Call</a> <a href="#top">Top</a>');
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', '//evil.test/x', 'vbscript:x']) {
    assert.doesNotMatch(inline(`[x](${bad})`), /<a /, bad);
  }
  assert.equal(inline('**<b>bold</b>**'), '<strong>&lt;b&gt;bold&lt;/b&gt;</strong>');
});
