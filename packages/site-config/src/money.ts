/**
 * Write an amount in minor units (cents) using the site's money format, e.g.
 * formatMoney(440000, 'Rs {{amount}}') -> "Rs 4,400.00", or with {{amount_no_decimals}} -> "Rs 4,400" (rounded).
 * Money is always whole minor units, never floats.
 */
export function formatMoney(minor: number, format = '{{amount}}', locale = 'en-US'): string {
  if (!Number.isInteger(minor)) throw new TypeError(`money must be whole minor units, got ${minor}`);
  if (format.includes('{{amount_no_decimals}}')) {
    return format.replace('{{amount_no_decimals}}', new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Math.round(minor / 100)));
  }
  const amount = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100);
  return format.replace('{{amount}}', amount);
}
