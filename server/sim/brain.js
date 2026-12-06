// The Autonomous Store Brain: a rule-based closing review.
//
// The Brain only uses what an unattended store could really observe: stock counts,
// batch dates, completed sales, the hour a product sold out, the calendar and cash.
// It never sees shoppers' intentions (the unmet_demand table is simulation truth kept
// for analysis only).
//
// closingReview() does not touch the database: it returns the events to record and the
// orders to place, and the engine persists them. Its only side effect is updating each
// product's in-memory flags (nextSlowFlag, nextLowFlag, lastSlowDay) for the next review.
// That keeps every rule unit-testable without SQLite.

const round2 = (n) => Math.round(n * 100) / 100;

/** Observed demand for one product-day, corrected for the hours it was sold out. */
export function adjustedDemand(observation, rules, trading) {
  const tradingHours = trading.closeHour - trading.openHour;
  if (observation.availableAtOpen <= 0) return null; // nothing on shelf: no information
  if (observation.stockoutHour === null) return observation.sold;
  const hoursInStock = Math.max(1, observation.stockoutHour - trading.openHour + 1);
  const uplift = Math.min(rules.stockoutUpliftCap, tradingHours / hoursInStock);
  return observation.sold * uplift;
}

/**
 * Average daily demand estimate from the last `demandWindowDays` usable days.
 * Until a full window exists, the pre-opening planning rate counts as
 * `coldStartPriorDays` extra days of evidence.
 */
export function baseDailyDemand(product, rules, trading) {
  const window = product.history.slice(-rules.demandWindowDays);
  let sum = 0;
  let n = 0;
  for (const observation of window) {
    const adjusted = adjustedDemand(observation, rules, trading);
    if (adjusted === null) continue;
    sum += adjusted;
    n += 1;
  }
  const priorDays = n >= rules.demandWindowDays ? 0 : rules.coldStartPriorDays;
  if (n + priorDays === 0) return { rate: product.plannedDailyUnits, usableDays: 0, priorDays: 0 };
  return { rate: (product.plannedDailyUnits * priorDays + sum) / (n + priorDays), usableDays: n, priorDays };
}

/** Learned ratio of a demand group's sales on one day type to its all-day average. */
export function dayTypeIndex(groupHistory, dayType, rules) {
  const cfg = rules.dayTypeIndex;
  if (!groupHistory || groupHistory.length < cfg.minHistoryDays) return 1;
  let all = 0;
  let typed = 0;
  let typedCount = 0;
  for (const entry of groupHistory) {
    all += entry.units;
    if (entry.dayType === dayType) { typed += entry.units; typedCount += 1; }
  }
  if (typedCount < cfg.minObservations || all <= 0) return 1;
  const ratio = (typed / typedCount) / (all / groupHistory.length);
  return Math.min(cfg.clamp[1], Math.max(cfg.clamp[0], ratio));
}

function roundToCase(qty, casePack, mode) {
  const cases = mode === 'up' ? Math.ceil(qty / casePack) : Math.round(qty / casePack);
  return cases * casePack;
}

/**
 * @param ctx.day            current simulated day (closing)
 * @param ctx.finalDay       last day of the horizon
 * @param ctx.cashCents      operating cash after today's sales
 * @param ctx.rules          config.brain
 * @param ctx.trading        config.trading
 * @param ctx.dayTypeAhead   (offset) => day type of day+offset
 * @param ctx.groupHistory   { [group]: [{ dayType, units }] } observed group sales per day
 * @param ctx.products       product states (see engine)
 */
export function closingReview(ctx) {
  const { day, finalDay, rules, trading } = ctx;
  const events = [];
  const candidates = [];
  const isFinalDay = day >= finalDay;

  for (const product of ctx.products) {
    const base = baseDailyDemand(product, rules, trading);
    const forecast = (offset) => base.rate * dayTypeIndex(ctx.groupHistory[product.group], ctx.dayTypeAhead(offset), rules);
    const forecastTomorrow = forecast(1);
    const saleableTomorrow = product.onHand - product.expiringTomorrow;
    const soldOut = product.onHand === 0;
    const lowCover = product.perishable ? rules.lowStockCoverDays.perishable : rules.lowStockCoverDays.ambient;
    const lowThreshold = lowCover * forecastTomorrow;
    const low = !soldOut && saleableTomorrow < lowThreshold;

    // Slow mover: stock is high relative to what the last week actually sold.
    const lastWeek = product.history.slice(-rules.demandWindowDays);
    const soldLastWeek = lastWeek.reduce((a, o) => a + o.sold, 0);
    const observedRate = lastWeek.length ? soldLastWeek / lastWeek.length : 0;
    const coverDaysObserved = observedRate > 0 ? product.onHand / observedRate : (product.onHand > 0 ? Infinity : 0);
    const slowThreshold = product.perishable ? Math.min(rules.slowMover.coverDaysThreshold, product.shelf) : rules.slowMover.coverDaysThreshold;
    const slowEligible = !product.perishable || product.shelf > rules.demandWindowDays;
    const slow = slowEligible && day >= rules.slowMover.fromDay && product.onHand > 0 && coverDaysObserved > slowThreshold;

    const commonInputs = {
      onHand: product.onHand,
      expiringTomorrow: product.expiringTomorrow,
      saleableTomorrow,
      soldToday: product.soldToday,
      demandRate: round2(base.rate),
      usableHistoryDays: base.usableDays,
      planningPriorDays: base.priorDays,
      forecastTomorrow: round2(forecastTomorrow),
      dayTypeTomorrow: ctx.dayTypeAhead(1),
    };

    if (slow && !product.slowFlag) {
      events.push({
        type: 'SLOW_MOVER', productId: product.id, action: 'FLAG_AND_REDUCE_TARGET',
        reason: `Stock of ${product.onHand} units is ${Number.isFinite(coverDaysObserved) ? round2(coverDaysObserved) + ' days' : 'unlimited days'} of cover at the last ${lastWeek.length} days' sales rate (${round2(observedRate)}/day); threshold ${slowThreshold} days. Flagged for range review; the next reorder target is cut to ${rules.slowMoverTargetCoverDays} days of cover.`,
        inputs: { ...commonInputs, soldLastWeek, observedRate: round2(observedRate), coverDaysObserved: Number.isFinite(coverDaysObserved) ? round2(coverDaysObserved) : null, thresholdDays: slowThreshold },
      });
    } else if (!slow && product.slowFlag) {
      events.push({
        type: 'SLOW_MOVER_CLEARED', productId: product.id, action: 'FLAG_REMOVED',
        reason: `Cover fell to ${Number.isFinite(coverDaysObserved) ? round2(coverDaysObserved) : 0} days (threshold ${slowThreshold}); slow-mover flag removed. The reduced reorder target stays for ${rules.slowMover.memoryDays} days.`,
        inputs: { ...commonInputs, soldLastWeek, observedRate: round2(observedRate), thresholdDays: slowThreshold },
      });
    }
    product.nextSlowFlag = slow;
    product.nextLowFlag = low;
    if (slow) product.lastSlowDay = day;
    const recentlySlow = product.lastSlowDay !== null && product.lastSlowDay !== undefined && day - product.lastSlowDay <= rules.slowMover.memoryDays;

    // Target stock for tomorrow's opening.
    let target;
    let coverDays;
    let cap = null;
    if (product.perishable) {
      coverDays = Math.max(1, Math.min(rules.perishableCoverDaysMax, product.shelf - 1));
      const safety = product.shelf <= 2 ? rules.perishableSafety.shortLife : rules.perishableSafety.longerLife;
      let sum = 0;
      for (let j = 1; j <= coverDays; j += 1) sum += forecast(j);
      target = sum * (1 + safety);
      cap = 0;
      for (let j = 1; j <= product.shelf; j += 1) cap += forecast(j); // cannot sell more than this before it expires
    } else {
      coverDays = recentlySlow ? rules.slowMoverTargetCoverDays : rules.ambientTargetCoverDays;
      target = 0;
      for (let j = 1; j <= coverDays; j += 1) target += forecast(j);
    }

    let trigger = null;
    if (soldOut) trigger = 'SOLD_OUT';
    else if (low) trigger = 'LOW_STOCK';
    else if (product.perishable) trigger = 'ROUTINE_TOPUP';

    let requested = 0;
    if (trigger) {
      let need = target - saleableTomorrow;
      if (cap !== null) need = Math.min(need, cap - saleableTomorrow);
      if (need > 0) {
        requested = product.perishable ? roundToCase(need, product.casePack, 'nearest') : roundToCase(need, product.casePack, 'up');
        // A sold-out or low product always gets at least one case when demand exists.
        if (requested === 0 && trigger !== 'ROUTINE_TOPUP' && forecastTomorrow > 0) requested = product.casePack;
      }
    }

    const inputs = {
      ...commonInputs,
      stockoutHour: product.stockoutHour,
      lowThresholdUnits: round2(lowThreshold),
      targetCoverDays: coverDays,
      targetUnits: round2(target),
      shelfLifeCapUnits: cap === null ? null : round2(cap),
      casePack: product.casePack,
      unitCostCents: product.cost,
      slowAdjusted: !product.perishable && recentlySlow,
      requestedUnits: requested,
    };

    if (!trigger) continue; // healthy stock: no condition, no order
    if (trigger === 'ROUTINE_TOPUP' && requested === 0) continue; // enough stock: nothing to record
    candidates.push({ product, trigger, requested, inputs, coverNow: forecastTomorrow > 0 ? saleableTomorrow / forecastTomorrow : Infinity });
  }

  const rank = { SOLD_OUT: 0, LOW_STOCK: 1, ROUTINE_TOPUP: 2 };
  candidates.sort((a, b) => rank[a.trigger] - rank[b.trigger] || a.coverNow - b.coverNow || a.product.id.localeCompare(b.product.id));

  const orders = [];
  let cash = ctx.cashCents;
  let constrainedCount = 0;
  let constrainedShortfallCents = 0;
  const describe = {
    SOLD_OUT: (c) => (c.inputs.stockoutHour !== null && c.inputs.stockoutHour !== undefined
      ? `Sold out at ${String(c.inputs.stockoutHour).padStart(2, '0')}:00 after selling ${c.inputs.soldToday} units.`
      : 'No stock on hand at close.'),
    LOW_STOCK: (c) => `Saleable stock for tomorrow is ${c.inputs.saleableTomorrow} units, below the low-stock threshold of ${c.inputs.lowThresholdUnits} (${c.product.perishable ? rules.lowStockCoverDays.perishable : rules.lowStockCoverDays.ambient} day(s) of forecast demand).`,
    ROUTINE_TOPUP: (c) => `Daily perishable top-up: ${c.inputs.saleableTomorrow} saleable units against a ${c.inputs.targetCoverDays}-day target of ${c.inputs.targetUnits}.`,
  };

  for (const candidate of candidates) {
    const { product, trigger, requested, inputs } = candidate;
    const lead = describe[trigger](candidate);
    if (isFinalDay) {
      if (trigger === 'ROUTINE_TOPUP') continue;
      events.push({
        type: trigger, productId: product.id, action: 'NO_ORDER_FINAL_DAY',
        reason: `${lead} Reported only: no order is placed after the final day because there is no following trading day.`,
        inputs: { ...inputs, cashBeforeCents: cash },
      });
      continue;
    }
    if (requested === 0) {
      events.push({
        type: trigger, productId: product.id, action: 'NO_ORDER_NEEDED',
        reason: `${lead} No order: stock already covers the target, or the product's shelf life caps further stock.`,
        inputs: { ...inputs, cashBeforeCents: cash },
      });
      continue;
    }
    const available = cash - rules.cashReserveCents;
    const fullCost = requested * product.cost;
    let qty = requested;
    let action = 'ORDER_PLACED';
    if (fullCost > available) {
      const affordableCases = Math.floor(available / (product.casePack * product.cost));
      qty = Math.max(0, affordableCases * product.casePack);
      action = qty > 0 ? 'ORDER_REDUCED_CASH' : 'ORDER_SKIPPED_CASH';
      constrainedCount += 1;
      constrainedShortfallCents += (requested - qty) * product.cost;
    }
    const cashBefore = cash;
    if (qty > 0) {
      const total = qty * product.cost;
      cash -= total;
      const order = { productId: product.id, trigger, qtyRequested: requested, qtyOrdered: qty, unitCostCents: product.cost, totalCents: total, cashBeforeCents: cashBefore, cashAfterCents: cash, cashConstrained: action === 'ORDER_REDUCED_CASH' };
      orders.push(order);
      const tail = action === 'ORDER_PLACED'
        ? `Ordered ${qty} units (${qty / product.casePack} case(s) of ${product.casePack}) for A$${(total / 100).toFixed(2)}, arriving before opening on Day ${day + 1}.`
        : `Wanted ${requested} units but cash of A$${(available / 100).toFixed(2)} only covers ${qty}; ordered ${qty} for A$${(total / 100).toFixed(2)}.`;
      events.push({ type: trigger, productId: product.id, action, order, reason: `${lead} ${tail}`, inputs: { ...inputs, orderedUnits: qty, orderCostCents: total, cashBeforeCents: cashBefore, cashAfterCents: cash } });
    } else {
      events.push({
        type: trigger, productId: product.id, action,
        reason: `${lead} Wanted ${requested} units (A$${(fullCost / 100).toFixed(2)}) but available cash of A$${(available / 100).toFixed(2)} cannot fund one case; no order placed.`,
        inputs: { ...inputs, orderedUnits: 0, orderCostCents: 0, cashBeforeCents: cashBefore, cashAfterCents: cash },
      });
    }
  }

  if (constrainedCount > 0) {
    events.push({
      type: 'CASH_CONSTRAINT', productId: null, action: 'ORDERS_LIMITED_BY_CASH',
      reason: `${constrainedCount} replenishment request(s) were reduced or skipped because operating cash was insufficient; unfunded value A$${(constrainedShortfallCents / 100).toFixed(2)}. Funded in priority order: sold out, then low stock, then routine top-ups.`,
      inputs: { constrainedCount, unfundedCents: constrainedShortfallCents, cashAtReviewCents: ctx.cashCents, cashAfterOrdersCents: cash },
    });
  }
  if (isFinalDay) {
    events.push({
      type: 'FINAL_DAY', productId: null, action: 'NO_ORDERS_PLACED',
      reason: `Close of Day ${day}, the final day: closing conditions are reported but no replenishment is ordered.`,
      inputs: { cashAtCloseCents: cash },
    });
  }
  return { events, orders, cashAfterCents: cash };
}
