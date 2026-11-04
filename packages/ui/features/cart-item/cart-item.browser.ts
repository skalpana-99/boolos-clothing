// From the SC-component library (cart-item.browser.ts). Changed: no demo mode; by default removal posts to the endpoint on
// the element (the site's same-origin route). A parent such as the cart drawer can pass its own handler and root.
import { requestRemoveCartItem } from './cart-item.api.ts';
import { removeCartItem } from './cart-item.service.ts';
import type { CartItemRemoveHandler, CartItemRemovedDetail } from './cart-item.types.ts';

export function initCartItems(removeHandler?: CartItemRemoveHandler, root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-cart-item]').forEach((element) => {
    if (element.dataset.managed === 'true' && root === document) return;
    if (element.dataset.enhanced === 'true') return;
    const button = element.querySelector<HTMLButtonElement>('[data-remove-cart-item]')!;
    const status = element.querySelector<HTMLElement>('[role="status"]')!;
    const itemId = element.dataset.itemId!;
    const removeLabel = button.getAttribute('aria-label')!;
    const remove = removeHandler ?? ((id: string) => requestRemoveCartItem(id, element.dataset.endpoint));
    let pending = false;
    let uncertain = false;
    element.dataset.enhanced = 'true';
    if (element.dataset.disabled === 'true') {
      status.textContent = 'Removal is unavailable right now.';
      return;
    }
    button.disabled = false;
    button.addEventListener('click', async () => {
      if (pending || uncertain) return;
      pending = true;
      element.dataset.state = 'loading';
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = 'Removing…';
      button.setAttribute('aria-label', `Removing: ${removeLabel}`);
      status.textContent = 'Removing this item…';
      const result = await removeCartItem(itemId, remove);
      pending = false;
      button.setAttribute('aria-busy', 'false');
      element.dataset.state = result.state;
      if (result.state === 'removed') {
        const nextControl = element.parentElement?.querySelector<HTMLButtonElement>('[data-cart-item]:not([data-state="removed"]) [data-remove-cart-item]:not(:disabled)');
        element.dispatchEvent(new CustomEvent<CartItemRemovedDetail>('cartitemremoved', {
          bubbles: true, detail: { itemId, itemCount: result.itemCount },
        }));
        element.remove();
        nextControl?.focus();
      } else {
        uncertain = result.state === 'uncertain';
        button.disabled = uncertain;
        button.textContent = uncertain ? 'Check cart' : 'Try again';
        button.setAttribute('aria-label', `${button.textContent}: ${removeLabel}`);
        status.textContent = result.message;
      }
    });
  });
}
