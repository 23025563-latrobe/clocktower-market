// Simulation engine: operates the store for the configured horizon and appends the
// complete history to SQLite inside one database transaction. A failed run rolls back
// entirely; a completed run is sealed by its run_completions row.
//
// Daily cycle (fixed by the client brief):
//   pre-open  receive yesterday's orders -> remove expired stock -> near-expiry check
//   trading   customers arrive hour by hour; sales reduce the oldest saleable batch
//   close     takings added to cash -> Store Brain review -> orders paid immediately
import { calendarDay, footfallFor, missionMixFor } from '../model/config.js';
import { createRng } from './rng.js';
import { closingReview } from './brain.js';

function insertStatement(db, table, columns) {
  return db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
}

export function generateRunId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0');
  return `RUN-${stamp}-${suffix}`;
}

/**
 * Runs a full simulation and stores it.
 * @param db      writable DatabaseSync
 * @param config  frozen model configuration with planned opening inventory
 * @param options { runId?, seed?, label?, days? (tests only) }
 */
export function simulateRun(db, config, options = {}) {
  const started = performance.now();
  const createdAt = new Date();
  const runId = options.runId ?? generateRunId(createdAt);
  const seed = (options.seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
  const days = options.days ?? config.constraints.days;
  const label = options.label ?? 'Simulation run';
  const rng = createRng(seed);
  const { trading } = config;
  const rules = config.brain;

  const st = {
    run: insertStatement(db, 'runs', ['run_id', 'label', 'created_at', 'seed', 'model_version', 'days', 'start_date', 'opening_cash_cents', 'inventory_budget_cents', 'opening_inventory_cost_cents', 'config_json']),
    product: insertStatement(db, 'run_products', ['run_id', 'product_id', 'name', 'pack_size', 'category', 'demand_group', 'cost_cents', 'price_cents', 'opening_qty', 'perishable', 'shelf_life_days', 'date_mark', 'case_pack', 'popularity', 'planned_daily_units', 'price_basis']),
    day: insertStatement(db, 'run_days', ['run_id', 'day', 'date', 'weekday', 'day_type', 'holiday_name', 'awareness_factor', 'noise_factor', 'customers', 'walkouts', 'transactions', 'units_sold', 'revenue_cents', 'cogs_cents', 'received_units', 'writeoff_units', 'writeoff_cents', 'orders_placed', 'order_units', 'order_spend_cents', 'opening_cash_cents', 'closing_cash_cents', 'opening_inventory_cents', 'closing_inventory_cents']),
    state: insertStatement(db, 'day_product_state', ['run_id', 'day', 'product_id', 'opening_qty', 'received_qty', 'expired_qty', 'sold_qty', 'closing_qty', 'unmet_qty', 'stockout_hour', 'out_at_open', 'low_stock', 'slow_mover', 'near_expiry_qty']),
    customer: insertStatement(db, 'customers', ['run_id', 'customer_id', 'day', 'hour', 'mission', 'units_wanted', 'units_bought', 'outcome', 'txn_id']),
    txn: insertStatement(db, 'transactions', ['run_id', 'txn_id', 'day', 'hour', 'customer_id', 'units', 'total_cents']),
    line: insertStatement(db, 'transaction_lines', ['run_id', 'txn_id', 'line_no', 'product_id', 'qty', 'unit_price_cents', 'line_total_cents', 'unit_cost_cents', 'substituted_for']),
    unmet: insertStatement(db, 'unmet_demand', ['run_id', 'unmet_id', 'day', 'hour', 'customer_id', 'product_id', 'qty', 'resolution', 'substitute_product_id']),
    batch: insertStatement(db, 'batches', ['run_id', 'batch_id', 'product_id', 'source', 'order_id', 'received_day', 'expiry_day', 'qty_received', 'unit_cost_cents']),
    move: insertStatement(db, 'inventory_movements', ['run_id', 'movement_id', 'day', 'phase', 'product_id', 'batch_id', 'type', 'qty', 'ref_id']),
    order: insertStatement(db, 'orders', ['run_id', 'order_id', 'placed_day', 'receive_day', 'product_id', 'trigger', 'qty_requested', 'qty_ordered', 'unit_cost_cents', 'total_cents', 'cash_before_cents', 'cash_after_cents', 'cash_constrained']),
    writeoff: insertStatement(db, 'writeoffs', ['run_id', 'writeoff_id', 'day', 'product_id', 'batch_id', 'qty', 'unit_cost_cents', 'value_cents', 'reason']),
    cash: insertStatement(db, 'cash_ledger', ['run_id', 'entry_id', 'day', 'phase', 'type', 'amount_cents', 'balance_after_cents', 'ref_id', 'note']),
    event: insertStatement(db, 'brain_events', ['run_id', 'event_id', 'day', 'phase', 'type', 'product_id', 'action', 'order_id', 'reason', 'inputs_json']),
    complete: insertStatement(db, 'run_completions', ['run_id', 'completed_at', 'duration_ms', 'days_completed']),
  };

  const ids = { customer: 0, txn: 0, unmet: 0, batch: 0, move: 0, order: 0, writeoff: 0, cash: 0, event: 0 };
  const products = config.products.map((p) => ({
    ...p, onHand: 0, batches: [], history: [], slowFlag: false, lowFlag: false, lastSlowDay: null,
    stockoutHour: null, soldToday: 0, expiringTomorrow: 0,
  }));
  const byId = new Map(products.map((p) => [p.id, p]));
  const byGroup = {};
  for (const p of products) (byGroup[p.group] ??= []).push(p);
  const groupHistory = Object.fromEntries(Object.keys(byGroup).map((g) => [g, []]));
  const dayInfo = (day) => calendarDay(config.calendar, day);

  const addBatch = (product, day, qty, source, orderId) => {
    ids.batch += 1;
    const expiryDay = product.perishable ? day + product.shelf : null;
    product.batches.push({ id: ids.batch, qty, expiryDay });
    product.onHand += qty;
    st.batch.run(runId, ids.batch, product.id, source, orderId, day, expiryDay, qty, product.cost);
    ids.move += 1;
    st.move.run(runId, ids.move, day, 'pre_open', product.id, ids.batch, source === 'opening' ? 'opening' : 'receipt', qty, orderId);
  };
  const recordEvent = (day, phase, event, orderId = null) => {
    ids.event += 1;
    st.event.run(runId, ids.event, day, phase, event.type, event.productId ?? null, event.action, orderId, event.reason, JSON.stringify(event.inputs ?? {}));
  };
  const inventoryValue = () => products.reduce((sum, p) => sum + p.onHand * p.cost, 0);

  db.exec('BEGIN IMMEDIATE');
  try {
    const openingCost = products.reduce((sum, p) => sum + p.openingQty * p.cost, 0);
    if (openingCost > config.constraints.inventoryBudgetCents) throw new Error('Opening inventory exceeds the client inventory budget.');
    const { products: _omit, ...configWithoutProducts } = config;
    st.run.run(runId, label, createdAt.toISOString(), seed, config.modelVersion, days, config.calendar.startDate,
      config.constraints.openingCashCents, config.constraints.inventoryBudgetCents, openingCost, JSON.stringify(configWithoutProducts));
    for (const p of products) {
      st.product.run(runId, p.id, p.name, p.pack, p.category, p.group, p.cost, p.price, p.openingQty, p.perishable ? 1 : 0,
        p.shelf, p.dateMark, p.casePack, p.weight, p.plannedDailyUnits, p.basis);
    }

    let cash = config.constraints.openingCashCents;
    ids.cash += 1;
    st.cash.run(runId, ids.cash, 1, 'pre_open', 'opening_cash', cash, cash, null, 'Opening operating cash provided by the client');
    let pendingOrders = [];

    for (let day = 1; day <= days; day += 1) {
      const info = dayInfo(day);
      const openingCash = cash;
      const openingInventoryCents = day === 1 ? openingCost : inventoryValue();
      const dayStats = new Map(products.map((p) => [p.id, { opening: day === 1 ? p.openingQty : p.onHand, received: 0, expired: 0, unmet: 0, nearExpiry: 0 }]));

      // ---- pre-open: receipts -------------------------------------------------
      let receivedUnits = 0;
      if (day === 1) {
        for (const p of products) if (p.openingQty > 0) addBatch(p, 1, p.openingQty, 'opening', null);
      }
      for (const order of pendingOrders) {
        const p = byId.get(order.productId);
        addBatch(p, day, order.qtyOrdered, 'replenishment', order.orderId);
        dayStats.get(p.id).received += order.qtyOrdered;
        receivedUnits += order.qtyOrdered;
      }
      pendingOrders = [];

      // ---- pre-open: expiry removal and near-expiry warnings ------------------
      let writeoffUnits = 0;
      let writeoffCents = 0;
      for (const p of products) {
        if (!p.perishable) continue;
        let removed = 0;
        const batchIds = [];
        for (const batch of p.batches) {
          if (batch.qty > 0 && batch.expiryDay <= day) {
            ids.writeoff += 1;
            st.writeoff.run(runId, ids.writeoff, day, p.id, batch.id, batch.qty, p.cost, batch.qty * p.cost, 'expired');
            ids.move += 1;
            st.move.run(runId, ids.move, day, 'pre_open', p.id, batch.id, 'writeoff', -batch.qty, ids.writeoff);
            removed += batch.qty;
            batchIds.push(batch.id);
            batch.qty = 0;
          }
        }
        p.batches = p.batches.filter((b) => b.qty > 0);
        if (removed > 0) {
          p.onHand -= removed;
          dayStats.get(p.id).expired = removed;
          writeoffUnits += removed;
          writeoffCents += removed * p.cost;
          recordEvent(day, 'pre_open', {
            type: 'EXPIRED', productId: p.id, action: 'REMOVED_FROM_SALE',
            reason: `${removed} unit(s) reached expiry and were removed before opening; written off at cost A$${((removed * p.cost) / 100).toFixed(2)}.`,
            inputs: { units: removed, valueCents: removed * p.cost, batchIds, shelfLifeDays: p.shelf, remainingOnHand: p.onHand },
          });
        }
        if (p.shelf >= 2) {
          const lastDayUnits = p.batches.reduce((sum, b) => sum + (b.expiryDay === day + 1 ? b.qty : 0), 0);
          if (lastDayUnits > 0) {
            dayStats.get(p.id).nearExpiry = lastDayUnits;
            recordEvent(day, 'pre_open', {
              type: 'NEAR_EXPIRY', productId: p.id, action: 'SELL_FIRST_AND_NET_FROM_ORDER',
              reason: `${lastDayUnits} unit(s) are on their last day of sale. They are dispensed first today and will not be counted as stock when tonight's order is calculated.`,
              inputs: { lastDayUnits, valueAtCostCents: lastDayUnits * p.cost, onHand: p.onHand, removalDay: day + 1 },
            });
          }
        }
      }
      for (const p of products) {
        p.availableAtOpen = p.onHand;
        p.stockoutHour = null;
        p.soldToday = 0;
      }

      // ---- trading --------------------------------------------------------------
      const ramp = config.customer.awarenessRamp;
      const awareness = day >= ramp.fullFromDay ? 1 : ramp.startFactor + ((1 - ramp.startFactor) * (day - 1)) / (ramp.fullFromDay - 1);
      const noise = Math.exp(config.customer.dayNoiseSigma.value * rng.normal());
      let customers = 0;
      let walkouts = 0;
      let transactions = 0;
      let unitsSold = 0;
      let revenueCents = 0;
      let cogsCents = 0;

      for (let hour = trading.openHour; hour < trading.closeHour; hour += 1) {
        const mean = footfallFor(config, info.dayType, hour) * config.customer.captureRate.value * awareness * noise;
        const arrivals = rng.poisson(mean);
        const mix = missionMixFor(config, info.dayType, hour);
        const missionKeys = Object.keys(mix);
        const missionWeights = missionKeys.map((k) => mix[k]);

        for (let c = 0; c < arrivals; c += 1) {
          ids.customer += 1;
          customers += 1;
          const customerId = ids.customer;
          const missionKey = missionKeys[rng.pickIndex(missionWeights)];
          const mission = config.customer.missions[missionKey];
          const basket = new Map(); // productId -> { qty, substitutedFor, allocations }
          let wanted = 0;
          let bought = 0;
          let abandoned = false;

          const sell = (product, substitutedFor) => {
            // Earliest-expiry-first: batches are kept in receipt order.
            const batch = product.batches[0];
            batch.qty -= 1;
            if (batch.qty === 0) product.batches.shift();
            product.onHand -= 1;
            product.soldToday += 1;
            if (product.onHand === 0 && product.stockoutHour === null) product.stockoutHour = hour;
            let entry = basket.get(product.id);
            if (!entry) { entry = { qty: 0, substitutedFor: substitutedFor ?? null, allocations: new Map() }; basket.set(product.id, entry); }
            entry.qty += 1;
            entry.allocations.set(batch.id, (entry.allocations.get(batch.id) ?? 0) + 1);
            bought += 1;
          };
          const recordUnmet = (product, resolution, substitute) => {
            ids.unmet += 1;
            st.unmet.run(runId, ids.unmet, day, hour, customerId, product.id, 1, resolution, substitute?.id ?? null);
            dayStats.get(product.id).unmet += 1;
          };
          /** One wanted unit from a demand-group mix. Returns false if nothing was bought. */
          const want = (groups, isAnchor) => {
            const groupKeys = Object.keys(groups);
            const group = groupKeys[rng.pickIndex(groupKeys.map((g) => groups[g]))];
            const range = byGroup[group];
            const product = range[rng.pickIndex(range.map((p) => p.weight))];
            wanted += 1;
            if (product.onHand > 0) { sell(product); return true; }
            if (rng.chance(config.customer.substitution[group] ?? 0)) {
              const alternatives = range.filter((p) => p.onHand > 0);
              if (alternatives.length > 0) {
                const substitute = alternatives[rng.pickIndex(alternatives.map((p) => p.weight))];
                recordUnmet(product, 'substituted', substitute);
                sell(substitute, product.id);
                return true;
              }
            }
            recordUnmet(product, isAnchor ? 'walkout' : 'lost', null);
            return false;
          };

          if (mission.kind === 'slots') {
            let any = false;
            for (const slot of mission.slots) {
              if (slot.anchor) {
                if (!want(slot.groups, true)) { abandoned = true; break; }
                any = true;
              } else if (rng.chance(slot.prob)) {
                want(slot.groups, false);
                any = true;
              }
            }
            // A shopper who came in always wants at least one thing.
            if (!any && !abandoned) want(mission.slots[mission.slots.length - 1].groups, false);
          } else {
            let count = mission.base;
            for (const p of mission.extraProbs ?? []) if (rng.chance(p)) count += 1;
            if (mission.poissonMean) count += rng.poisson(mission.poissonMean);
            if (mission.max) count = Math.min(count, mission.max);
            for (let i = 0; i < count; i += 1) want(mission.groups, false);
          }

          let txnId = null;
          if (bought > 0) {
            ids.txn += 1;
            txnId = ids.txn;
            let total = 0;
            let lineNo = 0;
            const lines = [];
            for (const [productId, entry] of basket) {
              const product = byId.get(productId);
              lineNo += 1;
              const lineTotal = entry.qty * product.price;
              total += lineTotal;
              cogsCents += entry.qty * product.cost;
              lines.push([runId, txnId, lineNo, productId, entry.qty, product.price, lineTotal, product.cost, entry.substitutedFor]);
              for (const [batchId, qty] of entry.allocations) {
                ids.move += 1;
                st.move.run(runId, ids.move, day, 'trading', productId, batchId, 'sale', -qty, txnId);
              }
            }
            st.txn.run(runId, txnId, day, hour, customerId, bought, total);
            for (const line of lines) st.line.run(...line);
            transactions += 1;
            unitsSold += bought;
            revenueCents += total;
          } else {
            walkouts += 1;
          }
          const outcome = bought === 0 ? 'walkout' : (bought < wanted || abandoned ? 'partial' : 'purchased');
          st.customer.run(runId, customerId, day, hour, missionKey, wanted, bought, outcome, txnId);
        }
      }

      // ---- close: takings, Brain review, orders ---------------------------------
      cash += revenueCents;
      ids.cash += 1;
      st.cash.run(runId, ids.cash, day, 'close', 'sales', revenueCents, cash, null, `Day ${day} sales takings (${transactions} transactions)`);

      for (const p of products) {
        p.history.push({ sold: p.soldToday, stockoutHour: p.stockoutHour, availableAtOpen: p.availableAtOpen });
        p.expiringTomorrow = p.perishable ? p.batches.reduce((sum, b) => sum + (b.expiryDay === day + 1 ? b.qty : 0), 0) : 0;
      }
      for (const [group, range] of Object.entries(byGroup)) {
        groupHistory[group].push({ dayType: info.dayType, units: range.reduce((sum, p) => sum + p.soldToday, 0) });
      }

      const review = closingReview({
        day, finalDay: days, cashCents: cash, rules, trading, products, groupHistory,
        dayTypeAhead: (offset) => dayInfo(day + offset).dayType,
      });
      let orderUnits = 0;
      let orderSpend = 0;
      const orderIdFor = new Map();
      for (const order of review.orders) {
        ids.order += 1;
        order.orderId = ids.order;
        orderIdFor.set(order, ids.order);
        if (order.totalCents > cash) throw new Error(`Integrity guard: order ${ids.order} costs more than available cash.`);
        cash -= order.totalCents;
        st.order.run(runId, ids.order, day, day + 1, order.productId, order.trigger, order.qtyRequested, order.qtyOrdered,
          order.unitCostCents, order.totalCents, order.cashBeforeCents, order.cashAfterCents, order.cashConstrained ? 1 : 0);
        ids.cash += 1;
        st.cash.run(runId, ids.cash, day, 'close', 'replenishment', -order.totalCents, cash, ids.order, `Order ${ids.order}: ${order.qtyOrdered} x ${order.productId}`);
        orderUnits += order.qtyOrdered;
        orderSpend += order.totalCents;
      }
      for (const event of review.events) recordEvent(day, 'close', event, event.order ? orderIdFor.get(event.order) : null);
      pendingOrders = review.orders;

      for (const p of products) {
        const s = dayStats.get(p.id);
        st.state.run(runId, day, p.id, s.opening, s.received, s.expired, p.soldToday, p.onHand, s.unmet,
          p.stockoutHour, p.availableAtOpen === 0 ? 1 : 0, p.nextLowFlag ? 1 : 0, p.nextSlowFlag ? 1 : 0, s.nearExpiry);
        p.slowFlag = p.nextSlowFlag;
        p.lowFlag = p.nextLowFlag;
      }
      st.day.run(runId, day, info.date, info.weekday, info.dayType, info.holidayName, awareness, noise, customers, walkouts,
        transactions, unitsSold, revenueCents, cogsCents, receivedUnits, writeoffUnits, writeoffCents, review.orders.length,
        orderUnits, orderSpend, openingCash, cash, openingInventoryCents, inventoryValue());
    }

    const durationMs = Math.round(performance.now() - started);
    st.complete.run(runId, new Date().toISOString(), durationMs, days);
    db.exec('COMMIT');
    return { runId, seed, days, durationMs: Math.round(performance.now() - started) };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
