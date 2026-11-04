/** The site's tagger (dev tags, `data-sc-id`): returns the full tag for a component name, or is absent when tags are off. */
export type DevTag = (component: string) => string;

/**
 * A tagger for item `n` (from 1) of a list, so repeated items are told apart: `product-card` becomes `product-card-3`
 * and its part `product-card__price` becomes `product-card-3__price`. Absent stays absent (tags off).
 */
export function indexedTag(devTag: DevTag | undefined, n: number): DevTag | undefined {
  if (!devTag) return undefined;
  return (component) => {
    const [name, ...part] = component.split('__');
    return devTag(part.length ? `${name}-${n}__${part.join('__')}` : `${name}-${n}`);
  };
}
