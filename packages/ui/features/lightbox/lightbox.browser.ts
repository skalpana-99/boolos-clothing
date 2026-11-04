// Full-view photos. Each [data-lightbox] root holds opener buttons [data-lightbox-open="<index>"] and a native
// <dialog data-lightbox-dialog> (showModal gives the focus trap, Esc to close and focus back on the opener). Inside the
// dialog: a scroll-snap track of the photos [data-lightbox-track], [data-lightbox-prev] / [data-lightbox-next],
// [data-lightbox-close] and a counter [data-lightbox-current]. The markup and look belong to the shop's gallery.
import { indexFromScroll, stepIndex } from './lightbox.service.ts';

export function initLightboxes(): void {
  document.querySelectorAll<HTMLElement>('[data-lightbox]').forEach((root) => {
    if (root.dataset.enhanced === 'true') return;
    const dialog = root.querySelector<HTMLDialogElement>('[data-lightbox-dialog]');
    const track = dialog?.querySelector<HTMLElement>('[data-lightbox-track]');
    if (!dialog || !track) return;
    root.dataset.enhanced = 'true';
    const count = track.children.length;
    const current = dialog.querySelector<HTMLElement>('[data-lightbox-current]');
    const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The photo shown is kept here (fast clicks during a smooth scroll stay right); a swipe updates it from the track.
    let shown = 0;
    const show = (index: number) => {
      shown = index;
      if (current) current.textContent = String(index + 1);
    };
    const go = (index: number, smooth: boolean) => {
      show(index);
      track.scrollTo({ left: index * track.clientWidth, behavior: smooth && !reduced() ? 'smooth' : 'instant' });
    };

    root.querySelectorAll<HTMLElement>('[data-lightbox-open]').forEach((opener) => {
      opener.addEventListener('click', () => {
        dialog.showModal();
        go(Number(opener.dataset.lightboxOpen) || 0, false);
      });
    });
    dialog.querySelector('[data-lightbox-close]')?.addEventListener('click', () => dialog.close());
    dialog.querySelector('[data-lightbox-prev]')?.addEventListener('click', () => go(stepIndex(shown, count, -1), true));
    dialog.querySelector('[data-lightbox-next]')?.addEventListener('click', () => go(stepIndex(shown, count, 1), true));
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        go(stepIndex(shown, count, e.key === 'ArrowLeft' ? -1 : 1), true);
      }
    });
    // A click outside the photo (the backdrop, or the empty space round the photo in its slide) closes it.
    dialog.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === dialog || t.parentElement === track) dialog.close();
    });
    // After a swipe settles (no scroll event for 120 ms; Safari has no scrollend), take the photo from the track.
    let settle = 0;
    track.addEventListener('scroll', () => {
      clearTimeout(settle);
      settle = window.setTimeout(() => show(indexFromScroll(track.scrollLeft, track.clientWidth, count)), 120);
    }, { passive: true });
  });
}
