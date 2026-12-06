import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adjustedDemand, baseDailyDemand, closingReview } from './sim/brain.js';
import { buildModelConfig } from './model/config.js';

const config = buildModelConfig();
const rules = config.brain;
const trading = config.trading;

const history = (sold, days = 7) => Array.from({ length: days }, () => ({ sold, stockoutHour: null, availableAtOpen: 100 }));
const product = (overrides) => ({
  id: 'TST-01', group: 'pantry', cost: 200, price: 400, perishable: false, shelf: null, casePack: 6,
  plannedDailyUnits: 10, onHand: 0, expiringTomorrow: 0, stockoutHour: null, soldToday: 10,
  history: history(10), slowFlag: false, lastSlowDay: null, ...overrides,
});
const review = (products, overrides = {}) => closingReview({
  day: 20, finalDay: 60, cashCents: 5000000, rules, trading, products,
  groupHistory: {}, dayTypeAhead: () => 'weekday', ...overrides,
});

test('healthy ambient stock raises no condition and no order', () => {
  const result = review([product({ onHand: 60 })]);
  assert.deepEqual([result.events.length, result.orders.length], [0, 0]);
});

test('low stock: below two days of forecast demand triggers an order up to seven days of cover, in whole cases', () => {
  const result = review([product({ onHand: 19 })]);
  const [event] = result.events;
  assert.deepEqual([event.type, event.action], ['LOW_STOCK', 'ORDER_PLACED']);
  assert.equal(event.inputs.lowThresholdUnits, 20);
  assert.equal(result.orders[0].qtyOrdered, 54); // need 70 - 19 = 51, rounded up to 9 cases of 6
  assert.equal(review([product({ onHand: 20 })]).orders.length, 0, 'exactly at the threshold is not low');
});

test('sold out: demand is uplifted for the hours lost, capped at 1.5x', () => {
  assert.equal(adjustedDemand({ sold: 10, stockoutHour: null, availableAtOpen: 10 }, rules, trading), 10);
  assert.equal(adjustedDemand({ sold: 10, stockoutHour: 14, availableAtOpen: 10 }, rules, trading), 15); // 18h / 9h = 2.0 -> cap 1.5
  assert.equal(adjustedDemand({ sold: 12, stockoutHour: 20, availableAtOpen: 12 }, rules, trading), 12 * (18 / 15));
  assert.equal(adjustedDemand({ sold: 0, stockoutHour: null, availableAtOpen: 0 }, rules, trading), null, 'an empty shelf gives no information');
  const result = review([product({ onHand: 0, stockoutHour: 14, history: [...history(10, 6), { sold: 10, stockoutHour: 14, availableAtOpen: 10 }] })]);
  assert.deepEqual([result.events[0].type, result.events[0].action], ['SOLD_OUT', 'ORDER_PLACED']);
  assert.ok(result.events[0].inputs.demandRate > 10);
});

test('cold start blends the planning rate as three days of evidence until a full week exists', () => {
  const p = product({ plannedDailyUnits: 20, history: history(10, 2) });
  assert.equal(baseDailyDemand(p, rules, trading).rate, (20 * 3 + 20) / 5);
  assert.equal(baseDailyDemand(product({ plannedDailyUnits: 20 }), rules, trading).rate, 10, 'a full week replaces the plan');
});

test('affordability: sold-out products are funded first; the rest are reduced to whole cases or skipped', () => {
  const soldOut = product({ id: 'A-OUT', onHand: 0, stockoutHour: 15 });
  const low = product({ id: 'B-LOW', onHand: 12 });
  const lowest = product({ id: 'C-LOW', onHand: 18 });
  // Sold-out wants 72 x $2 = $144 (uplifted); cash of $200 then leaves $56 -> 24 units ($48) of the next request.
  const result = review([lowest, low, soldOut], { cashCents: 20000 });
  assert.equal(result.orders[0].productId, 'A-OUT');
  assert.ok(result.orders[0].qtyOrdered >= 66);
  const second = result.orders[1];
  assert.equal(second.productId, 'B-LOW', 'fewest days of cover is funded next');
  assert.equal(second.cashConstrained, true);
  assert.equal(second.qtyOrdered % 6, 0);
  assert.ok(second.qtyOrdered < second.qtyRequested);
  const skipped = result.events.find((e) => e.productId === 'C-LOW');
  assert.equal(skipped.action, 'ORDER_SKIPPED_CASH');
  assert.ok(result.events.some((e) => e.type === 'CASH_CONSTRAINT'));
  let cash = 20000;
  for (const order of result.orders) {
    assert.ok(order.totalCents <= cash, 'no order may exceed the cash left when it is placed');
    assert.equal(order.cashBeforeCents, cash);
    cash -= order.totalCents;
    assert.equal(order.cashAfterCents, cash);
  }
  assert.ok(cash >= 0);
  assert.equal(result.cashAfterCents, cash);
});

test('with no cash at all nothing is ordered and the constraint is recorded', () => {
  const result = review([product({ onHand: 0 })], { cashCents: 0 });
  assert.equal(result.orders.length, 0);
  assert.equal(result.events[0].action, 'ORDER_SKIPPED_CASH');
});

test('final day: conditions are reported but no order is placed', () => {
  const result = review([product({ onHand: 0 }), product({ id: 'TST-02', onHand: 5 })], { day: 60 });
  assert.equal(result.orders.length, 0);
  assert.deepEqual(result.events.map((e) => e.action).sort(), ['NO_ORDERS_PLACED', 'NO_ORDER_FINAL_DAY', 'NO_ORDER_FINAL_DAY']);
});

test('slow mover: more than 21 days of cover is flagged once, cleared when cover falls, and shrinks the next target', () => {
  const slow = product({ onHand: 50, history: history(2), soldToday: 2 });
  const flagged = review([slow]);
  assert.deepEqual([flagged.events[0].type, flagged.events[0].action], ['SLOW_MOVER', 'FLAG_AND_REDUCE_TARGET']);
  assert.equal(slow.nextSlowFlag, true);
  assert.equal(review([product({ onHand: 50, history: history(2), slowFlag: true })]).events.length, 0, 'no repeat event while still flagged');
  assert.equal(review([product({ onHand: 42, history: history(2) })]).events.length, 0, 'exactly 21 days is not slow');
  const cleared = review([product({ onHand: 30, history: history(2), slowFlag: true, lastSlowDay: 19 })]);
  assert.equal(cleared.events[0].type, 'SLOW_MOVER_CLEARED');
  const reorder = review([product({ onHand: 3, history: history(2), lastSlowDay: 10 })]);
  assert.equal(reorder.events[0].inputs.targetCoverDays, rules.slowMoverTargetCoverDays);
  assert.equal(reorder.events[0].inputs.slowAdjusted, true);
  assert.equal(review([product({ onHand: 50, history: history(2) })], { day: 6 }).events.length, 0, 'not assessed before a week of sales exists');
});

test('perishables: stock expiring tomorrow is not counted, and shelf life caps the order', () => {
  const sandwich = product({ id: 'RTE-X', group: 'meal', perishable: true, shelf: 2, casePack: 2, onHand: 8, expiringTomorrow: 8 });
  const result = review([sandwich]);
  assert.equal(result.events[0].inputs.saleableTomorrow, 0);
  assert.equal(result.events[0].type, 'LOW_STOCK');
  assert.equal(result.orders[0].qtyOrdered, 12); // 1 day x 10 x 1.10 = 11 -> nearest case of 2 is 12
  const fresh = product({ id: 'RTE-Y', group: 'meal', perishable: true, shelf: 2, casePack: 2, onHand: 20, expiringTomorrow: 0 });
  assert.equal(review([fresh]).orders.length, 0, 'enough fresh stock: no top-up');
  const milk = product({ id: 'DAI-X', group: 'dairy', perishable: true, shelf: 9, casePack: 6, onHand: 12 });
  const topUp = review([milk]);
  assert.equal(topUp.events[0].type, 'ROUTINE_TOPUP');
  assert.equal(topUp.events[0].inputs.targetCoverDays, 3);
  assert.equal(topUp.orders[0].qtyOrdered, 24); // 3 x 10 x 1.15 = 34.5 - 12 = 22.5 -> 24
});

test('the learned day-type index lowers a forecast for a weak day type', () => {
  const groupHistory = { pantry: [...Array.from({ length: 10 }, () => ({ dayType: 'weekday', units: 100 })), { dayType: 'sunday', units: 50 }, { dayType: 'sunday', units: 50 }] };
  const weekday = review([product({ onHand: 5 })], { groupHistory });
  const sunday = review([product({ onHand: 5 })], { groupHistory, dayTypeAhead: () => 'sunday' });
  assert.ok(sunday.events[0].inputs.forecastTomorrow < weekday.events[0].inputs.forecastTomorrow * 0.7);
});

test('one-day lines: the shelf-life cap equals one day of forecast, so the buffer never applies', () => {
  const sushi = product({ id: 'RTE-S', group: 'meal', perishable: true, shelf: 1, casePack: 2, onHand: 0, history: history(14) });
  const event = review([sushi]).events[0];
  assert.ok(event.inputs.targetUnits > event.inputs.shelfLifeCapUnits, 'the buffered target is above the cap');
  assert.equal(event.inputs.shelfLifeCapUnits, event.inputs.forecastTomorrow);
  assert.equal(review([sushi]).orders[0].qtyOrdered, 14); // cap 14, already a whole number of cases
  const odd = product({ id: 'RTE-T', group: 'meal', perishable: true, shelf: 1, casePack: 2, onHand: 0, history: history(15) });
  assert.equal(review([odd]).orders[0].qtyOrdered, 16, 'nearest-case rounding can take a perishable order one case-step above the cap');
});

test('minimum case: a sold-out perishable whose need rounds to zero cases still gets one case', () => {
  const croissant = product({ id: 'BAK-X', group: 'bakery', perishable: true, shelf: 2, casePack: 6, onHand: 0, soldToday: 1, stockoutHour: 16, history: history(1) });
  const result = review([croissant]);
  assert.equal(result.events[0].type, 'SOLD_OUT');
  assert.ok(result.events[0].inputs.forecastTomorrow * 1.1 < 3, 'need is under half a case, so nearest rounding gives zero');
  assert.equal(result.orders[0].qtyOrdered, 6);
});
