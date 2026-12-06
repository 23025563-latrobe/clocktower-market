// Display formatting. All money arrives as integer cents; nothing here changes a
// stored figure, it only renders it.
const aud0 = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 });
const aud2 = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 0 });

export const money = (cents) => (cents === null || cents === undefined ? '—' : aud2.format(cents / 100).replace('$', 'A$'));
export const moneyRound = (cents) => (cents === null || cents === undefined ? '—' : aud0.format(cents / 100).replace('$', 'A$'));
export const moneyCompact = (cents) => {
  const dollars = cents / 100;
  if (Math.abs(dollars) >= 10000) return `A$${(dollars / 1000).toFixed(0)}K`;
  if (Math.abs(dollars) >= 1000) return `A$${(dollars / 1000).toFixed(1)}K`;
  return `A$${dollars.toFixed(0)}`;
};
export const number = (n) => (n === null || n === undefined ? '—' : int.format(n));
export const decimal = (n, digits = 1) => (n === null || n === undefined ? '—' : Number(n).toFixed(digits));
export const percent = (ratio, digits = 1) => (ratio === null || ratio === undefined ? '—' : `${(ratio * 100).toFixed(digits)}%`);
export const hour = (h) => (h === null || h === undefined ? '—' : `${String(h).padStart(2, '0')}:00`);
export const txnId = (id) => `T-${String(id).padStart(6, '0')}`;
export const orderId = (id) => `PO-${String(id).padStart(5, '0')}`;
export const eventId = (id) => `SB-${String(id).padStart(5, '0')}`;
export const batchId = (id) => `B-${String(id).padStart(5, '0')}`;
export const dateLabel = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const dateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const DAY_TYPE = { weekday: 'Weekday', saturday: 'Saturday', sunday: 'Sunday / holiday' };

export const EVENT_LABEL = {
  LOW_STOCK: 'Low stock', SOLD_OUT: 'Sold out', NEAR_EXPIRY: 'Near expiry', EXPIRED: 'Expired',
  SLOW_MOVER: 'Slow mover', SLOW_MOVER_CLEARED: 'Slow mover cleared', ROUTINE_TOPUP: 'Routine top-up',
  CASH_CONSTRAINT: 'Cash constraint', FINAL_DAY: 'Final day',
};
export const ACTION_LABEL = {
  ORDER_PLACED: 'Order placed', ORDER_REDUCED_CASH: 'Order reduced (cash)', ORDER_SKIPPED_CASH: 'Order skipped (cash)',
  NO_ORDER_FINAL_DAY: 'Reported only (final day)', NO_ORDER_NEEDED: 'No order needed', REMOVED_FROM_SALE: 'Removed from sale',
  SELL_FIRST_AND_NET_FROM_ORDER: 'Sell first; excluded from order', FLAG_AND_REDUCE_TARGET: 'Flagged; reorder target cut',
  FLAG_REMOVED: 'Flag removed', ORDERS_LIMITED_BY_CASH: 'Orders limited by cash', NO_ORDERS_PLACED: 'No orders placed',
};
export const DATE_MARK = {
  use_by: 'Use-by', best_before: 'Best-before', baked_on: 'Baked-on', none_fresh: 'Fresh, undated',
  best_before_long: 'Best-before beyond horizon', not_dated: 'Not date-marked',
};
export const MISSION_LABEL = { morning: 'Morning grab-and-go', lunch: 'Quick lunch', snack: 'Drink / snack stop', topup: 'Grocery top-up' };
