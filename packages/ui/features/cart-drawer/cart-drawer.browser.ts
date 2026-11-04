// From the SC-component library (cart-drawer.browser.ts). Changed: removal goes to the site's route (no demo outcome),
// the panel is re-read from the server after every change, any successful add opens or refreshes the drawer, and basket
// counts anywhere on the page ([data-basket-count]) are updated, so a site header can show it too.
import { requestDrawerView } from './cart-drawer.api.ts';
import { initCartItems } from '../cart-item/cart-item.browser.ts';
import { requestRemoveCartItem } from '../cart-item/cart-item.api.ts';
import type { CartItemRemoveHandler } from '../cart-item/cart-item.types.ts';

export function initCartDrawers(): void {
  document.querySelectorAll<HTMLElement>('[data-cart-drawer]').forEach((root) => {
    if (root.dataset.enhanced === 'true') return;
    const dialog = root.querySelector<HTMLDialogElement>('dialog')!;
    const close = root.querySelector<HTMLButtonElement>('[data-close-cart]')!;
    const content = root.querySelector<HTMLElement>('[data-drawer-content]')!;
    const status = root.querySelector<HTMLElement>('[data-drawer-status]')!;
    const retry = root.querySelector<HTMLButtonElement>('[data-retry-cart]')!;
    const triggers = [...document.querySelectorAll<HTMLButtonElement>('[data-open-cart]')].filter((button) => button.dataset.openCart === dialog.id);
    let opener: HTMLElement | null = null;
    let previousOverflow = '';
    let pending = false;
    let dirty = false;
    let removing = false;
    let version = 0;
    let requestedVersion = -1;

    const setCount = (n: number) => document.querySelectorAll<HTMLElement>('[data-basket-count]').forEach((badge) => { badge.textContent = String(n); badge.hidden = false; });

    const remove: CartItemRemoveHandler = async (id) => {
      if (removing || pending) return { ok: false, message: 'Your basket is updating. Please try again shortly.' };
      removing = true;
      // Checkout stays inactive until the refreshed view confirms the new totals.
      content.querySelector<HTMLAnchorElement>('[data-checkout]')?.setAttribute('inert', '');
      try {
        const reply = await requestRemoveCartItem(id, root.dataset.removeEndpoint);
        if (reply.ok) {
          version++;
          // Refresh even if closing/reopening replaced the row while its handler was pending.
          void refresh();
        } else content.querySelector<HTMLAnchorElement>('[data-checkout]')?.removeAttribute('inert');
        return reply;
      } finally { removing = false; }
    };

    async function refresh(): Promise<void> {
      if (pending) { if (version !== requestedVersion) dirty = true; return; }
      pending = true;
      do {
        dirty = false;
        requestedVersion = version;
        if (content.contains(document.activeElement)) close.focus();
        content.inert = true;
        retry.hidden = true;
        status.textContent = 'Loading your basket…';
        try {
          const response = await requestDrawerView(root.dataset.viewEndpoint);
          content.replaceChildren(document.importNode(response.element, true));
          content.hidden = false;
          content.inert = false;
          initCartItems(remove, content);
          setCount(response.itemCount);
          status.textContent = response.itemCount === 0 ? 'Your basket is empty.' : 'Basket updated.';
        } catch {
          // Keep the last view, but do not allow checkout with an unconfirmed basket.
          content.querySelector<HTMLAnchorElement>('[data-checkout]')?.setAttribute('inert', '');
          status.textContent = 'We couldn’t refresh your basket. Please try again.';
          retry.hidden = false;
        }
      } while (dirty);
      pending = false;
    }

    function open(trigger: HTMLElement): void {
      if (dialog.open) return;
      opener = trigger;
      previousOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      dialog.showModal();
      triggers.forEach((button) => button.setAttribute('aria-expanded', 'true'));
      void refresh();
    }

    triggers.forEach((button) => { button.disabled = false; button.addEventListener('click', () => open(button)); });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]')]
        .filter((control) => control.tabIndex >= 0 && !control.closest('[inert], [hidden]') && control.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault(); first?.focus();
      }
    });
    dialog.addEventListener('close', () => {
      document.documentElement.style.overflow = previousOverflow;
      triggers.forEach((button) => button.setAttribute('aria-expanded', 'false'));
      opener?.focus();
    });
    dialog.addEventListener('click', (event) => {
      const bounds = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
    });
    retry.addEventListener('click', () => { void refresh(); });
    content.addEventListener('cartitemremoved', () => { void refresh(); });
    document.addEventListener('cartadded', (event) => {
      const source = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-add-to-cart]') : null;
      version++;
      if (dialog.open) void refresh();
      else open(source?.querySelector<HTMLElement>('button') ?? triggers[0] ?? close);
    });
    root.dataset.enhanced = 'true';
  });
}
