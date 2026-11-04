// Lightbox index maths, kept pure so it can be tested without a browser.

/** The photo after `index` in direction `dir` (1 next, -1 previous), wrapping round at either end. */
export function stepIndex(index: number, count: number, dir: 1 | -1): number {
  return count > 0 ? (index + dir + count) % count : 0;
}

/** Which photo a scroll-snap track is showing, from its scroll position and slide width. */
export function indexFromScroll(scrollLeft: number, slideWidth: number, count: number): number {
  if (count <= 0 || slideWidth <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(scrollLeft / slideWidth)));
}
