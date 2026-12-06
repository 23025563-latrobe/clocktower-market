// Express API. The only write endpoint is POST /api/runs, which appends a brand-new
// run to the workspace database. There is deliberately no route that updates or
// deletes a run, its configuration or its history.
import express from 'express';
import { readDatabaseStatus } from './database.js';
import { getProducts, getRun, getRunConfig } from './reports/sql.js';
import { buildPerformance } from './reports/performance.js';
import { buildOperations } from './reports/operations.js';
import { buildAssurance } from './reports/assurance.js';
import { buildFindings } from './reports/findings.js';
import { buildDailyReport, getEvent, getOrder, getProductLedger, getTransaction, listDays, listEvents, listTransactions } from './reports/daily.js';
import { runDrill } from './reports/drill.js';
import { CLARIFIED_ON, PRICE_MATCH, RULE_CLARIFICATIONS, SOURCE_CLARIFICATIONS, priceProvenance, provenanceSummary } from './model/clarifications.js';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function toInt(raw, name, { min = 0, max = Number.MAX_SAFE_INTEGER, optional = false } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return null;
    throw new HttpError(400, `${name} is required.`);
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${name} must be a whole number between ${min} and ${max}.`);
  return n;
}

function shapeProduct(p) {
  return {
    productId: p.product_id, name: p.name, pack: p.pack_size, category: p.category, demandGroup: p.demand_group,
    costCents: p.cost_cents, priceCents: p.price_cents, openingQty: p.opening_qty, perishable: p.perishable === 1,
    shelfLifeDays: p.shelf_life_days, dateMark: p.date_mark, casePack: p.case_pack, popularity: p.popularity,
    plannedDailyUnits: p.planned_daily_units, priceBasis: p.price_basis, priceProvenance: priceProvenance(p.product_id, p.price_basis),
    openingCostCents: p.cost_cents * p.opening_qty, marginPct: (p.price_cents - p.cost_cents) / p.price_cents,
  };
}
function shapeModelProduct(p) {
  return {
    productId: p.id, name: p.name, pack: p.pack, category: p.category, demandGroup: p.group, costCents: p.cost,
    priceCents: p.price, openingQty: p.openingQty, perishable: p.perishable, shelfLifeDays: p.shelf, dateMark: p.dateMark,
    casePack: p.casePack, popularity: p.weight, plannedDailyUnits: p.plannedDailyUnits, priceBasis: p.basis, priceProvenance: priceProvenance(p.id, p.basis),
    openingCostCents: p.cost * p.openingQty, marginPct: (p.price - p.cost) / p.price,
  };
}
/** Clarifications shown beside a frozen declaration. Source corrections apply to runs made before model 1.0.1. */
function clarificationsFor(modelVersion) {
  return {
    clarifiedOn: CLARIFIED_ON,
    priceMatch: PRICE_MATCH,
    rules: RULE_CLARIFICATIONS,
    sources: modelVersion === '1.0.0' ? SOURCE_CLARIFICATIONS : {},
  };
}
function setupSummary(products, budgetCents, cashCents) {
  const byCategory = new Map();
  for (const p of products) {
    const c = byCategory.get(p.category) ?? { category: p.category, products: 0, perishable: 0, openingUnits: 0, openingCostCents: 0, openingRetailCents: 0 };
    c.products += 1; c.perishable += p.perishable ? 1 : 0; c.openingUnits += p.openingQty;
    c.openingCostCents += p.openingCostCents; c.openingRetailCents += p.openingQty * p.priceCents;
    byCategory.set(p.category, c);
  }
  const openingCostCents = products.reduce((a, p) => a + p.openingCostCents, 0);
  return {
    productCount: products.length,
    perishableCount: products.filter((p) => p.perishable).length,
    observedPriceCount: products.filter((p) => p.priceBasis.startsWith('observed')).length,
    priceMatchCounts: provenanceSummary(products),
    openingUnits: products.reduce((a, p) => a + p.openingQty, 0),
    openingCostCents, inventoryBudgetCents: budgetCents, unusedBudgetCents: budgetCents - openingCostCents,
    withinBudget: openingCostCents <= budgetCents, openingCashCents: cashCents,
    categories: [...byCategory.values()].sort((a, b) => b.openingCostCents - a.openingCostCents),
  };
}

export function createApp(store) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  const withRun = (handler) => (req, res) => {
    const runId = req.params.runId;
    const db = store.dbFor(runId);
    if (!db) throw new HttpError(404, `Run ${runId} was not found. It may belong to a different database.`);
    return handler(req, res, db, runId);
  };
  const report = (db, runId) => store.cached(runId, 'report', () => {
    const config = getRunConfig(db, runId);
    return { performance: buildPerformance(db, runId, config), operations: buildOperations(db, runId) };
  });
  const assurance = (db, runId) => store.cached(runId, 'assurance', () => buildAssurance(db, runId));
  const runMeta = (db, runId) => {
    const run = getRun(db, runId);
    return {
      runId: run.run_id, label: run.label, createdAt: run.created_at, completedAt: run.completed_at, durationMs: run.duration_ms,
      seed: run.seed, modelVersion: run.model_version, days: run.days, startDate: run.start_date,
      isSubmitted: runId === store.submittedRunId, location: store.locationOf(runId),
    };
  };

  app.get('/api/status', (_req, res) => {
    try {
      res.json({
        status: 'ok', service: 'Autonomous Supermarket API', database: readDatabaseStatus(store.work),
        submittedRunId: store.submittedRunId, archive: { present: store.archiveInfo.present, readOnly: true },
        modelVersion: store.modelVersion,
      });
    } catch (error) {
      console.error('Database status query failed:', error.message);
      res.status(503).json({ status: 'error', message: 'SQLite query failed. Check the API terminal and database access.' });
    }
  });

  app.get('/api/runs', (_req, res) => {
    res.json({ submittedRunId: store.submittedRunId, archive: store.archiveInfo, modelVersion: store.modelVersion, runs: store.listRuns() });
  });

  app.post('/api/runs', (req, res) => {
    const body = req.body ?? {};
    const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 60) : 'Verification run';
    const seed = toInt(body.seed, 'Seed', { min: 0, max: 2147483647, optional: true });
    const result = store.createRun({ label, seed: seed ?? undefined });
    res.status(201).json({ ...result, label, isSubmitted: false });
  });

  app.get('/api/model', (_req, res) => {
    const config = store.currentModel();
    const products = config.products.map(shapeModelProduct);
    const { products: _omit, ...rest } = config;
    res.json({ scope: 'current-model', config: rest, products, setup: setupSummary(products, config.constraints.inventoryBudgetCents, config.constraints.openingCashCents), clarifications: clarificationsFor(config.modelVersion) });
  });

  app.get('/api/runs/:runId', withRun((_req, res, db, runId) => {
    const r = report(db, runId);
    const a = assurance(db, runId);
    res.json({
      run: runMeta(db, runId), totals: r.performance.totals,
      assurance: { status: a.status, checksRun: a.checksRun, checksFailed: a.checksFailed },
      attention: {
        stockoutEvents: r.operations.stockouts.events, writeoffCents: r.operations.writeoffs.valueCents,
        slowMoverProducts: r.operations.slowMovers.products.length,
        cashConstrainedOrders: r.operations.replenishment.cash.ordersReducedByCash + r.operations.replenishment.cash.ordersSkippedByCash,
        lostRetailCents: r.operations.stockouts.unmet.lostRetailCents,
      },
    });
  }));

  app.get('/api/runs/:runId/declaration', withRun((_req, res, db, runId) => {
    const config = getRunConfig(db, runId);
    const products = getProducts(db, runId).map(shapeProduct);
    const run = getRun(db, runId);
    res.json({ scope: 'run', run: runMeta(db, runId), config, products, setup: setupSummary(products, run.inventory_budget_cents, run.opening_cash_cents), clarifications: clarificationsFor(run.model_version) });
  }));

  app.get('/api/runs/:runId/report', withRun((_req, res, db, runId) => res.json({ run: runMeta(db, runId), ...report(db, runId) })));
  app.get('/api/runs/:runId/findings', withRun((_req, res, db, runId) => res.json({ run: runMeta(db, runId), ...buildFindings(db, runId, report(db, runId), store.submittedRunId, store.commentaryFor(runId)) })));
  app.get('/api/runs/:runId/assurance', withRun((_req, res, db, runId) => res.json({ run: runMeta(db, runId), archive: store.locationOf(runId) === 'archive' ? store.archiveInfo : null, ...assurance(db, runId) })));
  app.get('/api/runs/:runId/days', withRun((_req, res, db, runId) => res.json({ run: runMeta(db, runId), days: listDays(db, runId) })));

  app.get('/api/runs/:runId/days/:day', withRun((req, res, db, runId) => {
    const day = toInt(req.params.day, 'Day', { min: 1, max: 10000 });
    const daily = buildDailyReport(db, runId, day);
    if (!daily) throw new HttpError(404, `Day ${day} does not exist in run ${runId}.`);
    res.json({ run: runMeta(db, runId), ...daily });
  }));

  app.get('/api/runs/:runId/days/:day/transactions', withRun((req, res, db, runId) => {
    const day = toInt(req.params.day, 'Day', { min: 1, max: 10000 });
    res.json(listTransactions(db, runId, day, {
      hour: toInt(req.query.hour, 'Hour', { min: 0, max: 23, optional: true }),
      productId: typeof req.query.product === 'string' && req.query.product ? req.query.product : null,
      limit: toInt(req.query.limit, 'Limit', { min: 1, max: 200, optional: true }) ?? 50,
      offset: toInt(req.query.offset, 'Offset', { optional: true }) ?? 0,
    }));
  }));

  app.get('/api/runs/:runId/transactions/:txnId', withRun((req, res, db, runId) => {
    const txn = getTransaction(db, runId, toInt(req.params.txnId, 'Transaction ID', { min: 1 }));
    if (!txn) throw new HttpError(404, 'Transaction not found in this run.');
    res.json(txn);
  }));

  app.get('/api/runs/:runId/products/:productId', withRun((req, res, db, runId) => {
    const ledger = getProductLedger(db, runId, req.params.productId);
    if (!ledger) throw new HttpError(404, 'Product not found in this run.');
    res.json({ run: runMeta(db, runId), ...ledger });
  }));

  app.get('/api/runs/:runId/events', withRun((req, res, db, runId) => {
    const text = (v) => (typeof v === 'string' && v ? v : null);
    res.json(listEvents(db, runId, {
      type: text(req.query.type), productId: text(req.query.product), action: text(req.query.action),
      day: toInt(req.query.day, 'Day', { min: 1, max: 10000, optional: true }),
      limit: toInt(req.query.limit, 'Limit', { min: 1, max: 200, optional: true }) ?? 50,
      offset: toInt(req.query.offset, 'Offset', { optional: true }) ?? 0,
    }));
  }));

  app.get('/api/runs/:runId/events/:eventId', withRun((req, res, db, runId) => {
    const event = getEvent(db, runId, toInt(req.params.eventId, 'Event ID', { min: 1 }));
    if (!event) throw new HttpError(404, 'Store Brain event not found in this run.');
    res.json(event);
  }));

  app.get('/api/runs/:runId/orders/:orderId', withRun((req, res, db, runId) => {
    const order = getOrder(db, runId, toInt(req.params.orderId, 'Order ID', { min: 1 }));
    if (!order) throw new HttpError(404, 'Order not found in this run.');
    res.json(order);
  }));

  app.post('/api/assurance/drill', (_req, res) => res.json(runDrill()));

  app.use('/api', (_req, res) => {
    res.status(404).json({ status: 'error', message: 'API route not found.' });
  });

  // Express recognises an error handler by its four parameters, so _next must stay.
  app.use((error, _req, res, _next) => {
    if (error instanceof HttpError) return res.status(error.status).json({ status: 'error', message: error.message });
    if (error?.type === 'entity.parse.failed') return res.status(400).json({ status: 'error', message: 'Request body is not valid JSON.' });
    console.error('Request failed:', error);
    return res.status(500).json({ status: 'error', message: 'The server could not complete the request. Check the API terminal.' });
  });
  return app;
}
