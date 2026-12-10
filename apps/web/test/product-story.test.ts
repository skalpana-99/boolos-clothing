import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksToHtml, mergeGallery, type GalleryItem } from '../src/lib/product-story.ts';

const erp = [{ url: '/images/a.jpg', alt: 'A' }, { url: '/images/b.jpg', alt: 'B' }, { url: '/images/c.jpg', alt: 'C' }];
const upload = (url: string, hidden = false): GalleryItem => ({ source: 'upload', erpImage: null, file: { url, alternativeText: 'Up', width: null, height: null }, alt: null, hidden });
const fromErp = (url: string, hidden = false, alt: string | null = null): GalleryItem => ({ source: 'erp', erpImage: url, file: null, alt, hidden });
const urls = (g: GalleryItem[] | null) => mergeGallery(g, erp, (m) => m?.url ?? null).map((i) => i.url);

test('gallery: no story keeps the ERP photos; the story orders, hides and adds; new ERP photos go last', () => {
  assert.deepEqual(urls(null), ['/images/a.jpg', '/images/b.jpg', '/images/c.jpg']);
  // b first, an upload, a hidden; c is not in the gallery yet (a new ERP photo), so it follows.
  assert.deepEqual(urls([fromErp('http://shop.test/images/b.jpg'), upload('/uploads/x.jpg'), fromErp('/images/a.jpg', true)]), ['/images/b.jpg', '/uploads/x.jpg', '/images/c.jpg']);
  // An ERP photo the ERP no longer has is dropped; a hidden upload is left out.
  assert.deepEqual(urls([fromErp('/images/gone.jpg'), upload('/uploads/y.jpg', true), fromErp('/images/c.jpg')]), ['/images/c.jpg', '/images/a.jpg', '/images/b.jpg']);
  // The story's alt text wins over the ERP's.
  assert.equal(mergeGallery([fromErp('/images/a.jpg', false, 'Front view')], erp, () => null)[0].alt, 'Front view');
});

test('rich text: built from the blocks with everything escaped; only safe links', () => {
  const html = blocksToHtml([
    { type: 'heading', level: 2, children: [{ type: 'text', text: 'Fit' }] },
    { type: 'paragraph', children: [{ type: 'text', text: '<script>x</script> & ', bold: true }, { type: 'link', url: 'javascript:alert(1)', children: [{ type: 'text', text: 'bad' }] }, { type: 'link', url: '/pages/size-guide', children: [{ type: 'text', text: 'size guide' }] }] },
    { type: 'list', format: 'unordered', children: [{ type: 'list-item', children: [{ type: 'text', text: 'Soft' }] }] },
    { type: 'paragraph', children: [{ type: 'text', text: '' }] },
  ]);
  assert.equal(html, '<h4>Fit</h4><p><strong>&lt;script&gt;x&lt;/script&gt; &amp; </strong>bad<a href="/pages/size-guide">size guide</a></p><ul><li>Soft</li></ul>');
  assert.equal(blocksToHtml(null), '');
});

test('product name: the story title when set, else the ERP name', async () => {
  const { storyTitle } = await import('../src/lib/product-story.ts');
  assert.equal(storyTitle({ title: 'Classic Crew Vest, cotton' }, 'Classic Crew Vest'), 'Classic Crew Vest, cotton');
  assert.equal(storyTitle({ title: '  ' }, 'Classic Crew Vest'), 'Classic Crew Vest');
  assert.equal(storyTitle({ title: null }, 'Classic Crew Vest'), 'Classic Crew Vest');
  assert.equal(storyTitle(undefined, 'Classic Crew Vest'), 'Classic Crew Vest');
});
