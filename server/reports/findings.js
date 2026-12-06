// Part 3 - Commercial Diagnosis and Management Recommendations.
//
// Written findings are analyst commentary about ONE specific run. They are stored in
// run_commentary keyed by run_id, so a different run can never display them as its own.
// Commentary is versioned and insert-only. For the Submitted Run, version 1 lives inside
// the read-only archive; later versions live in a separate commentary database
// (submission/commentary.sqlite) so that a correction never changes the archive file.
// The highest version is shown, and earlier versions stay readable.
//
// Every figure a finding cites names where it came from: a report metric (recomputed
// from stored history, cached per server process because sealed history cannot change)
// or a single stored record (a Store Brain event's inputs or a product-day stock count).
// The cited number is compared with that source and any drift is flagged, not hidden.
import { all, one } from './sql.js';

/** Resolves paths like "operations.writeoffs.byCategory[category=Bakery].valueCents". */
export function resolveMetric(root, path) {
  let node = root;
  for (const part of path.match(/[^.[\]]+|\[[^\]]+\]/g) ?? []) {
    if (node === null || node === undefined) return undefined;
    if (part.startsWith('[')) {
      const [key, raw] = part.slice(1, -1).split('=');
      if (!Array.isArray(node)) return undefined;
      node = node.find((item) => String(item[key]) === raw);
    } else {
      node = node[part];
    }
  }
  return node;
}

function matches(current, cited, precision) {
  if (typeof current !== 'number' || typeof cited !== 'number') return current === cited;
  if (precision === undefined || precision === null) return current === cited;
  const factor = 10 ** precision;
  return Math.round(current * factor) === Math.round(cited * factor);
}

const STATE_FIELDS = new Set(['opening_qty', 'received_qty', 'expired_qty', 'sold_qty', 'closing_qty', 'unmet_qty', 'stockout_hour', 'near_expiry_qty']);

/** Reads one stored record field: { kind: 'event', eventId, field } or { kind: 'state', productId, day, field }. */
export function recordLookup(db, runId) {
  return (record) => {
    if (record.kind === 'event') {
      const row = one(db, 'SELECT inputs_json, order_id FROM brain_events WHERE run_id = ? AND event_id = ?', runId, record.eventId);
      if (!row) return undefined;
      return record.field === 'order_id' ? row.order_id : JSON.parse(row.inputs_json)[record.field];
    }
    if (record.kind === 'state' && STATE_FIELDS.has(record.field)) {
      return one(db, `SELECT ${record.field} AS v FROM day_product_state WHERE run_id = ? AND product_id = ? AND day = ?`, runId, record.productId, record.day)?.v;
    }
    return undefined;
  };
}

/** A cited figure is one report metric, one stored record, or simple arithmetic over several metrics. */
export function currentValue(report, item, lookup = () => undefined) {
  if (item.record) return lookup(item.record);
  if (item.calc) {
    const values = item.calc.of.map((path) => resolveMetric(report, path));
    if (values.some((v) => typeof v !== 'number')) return undefined;
    if (item.calc.op === 'sum') return values.reduce((a, b) => a + b, 0);
    if (item.calc.op === 'diff') return values.slice(1).reduce((a, b) => a - b, values[0]);
    if (item.calc.op === 'ratio') return values[1] === 0 ? undefined : values[0] / values[1];
    // share: sum of all but the last path, divided by the last
    if (item.calc.op === 'share') return values[values.length - 1] === 0 ? undefined : values.slice(0, -1).reduce((a, b) => a + b, 0) / values[values.length - 1];
    return undefined;
  }
  return resolveMetric(report, item.metric);
}

const describeSource = (item) => {
  if (item.metric) return item.metric;
  if (item.calc) return `${item.calc.op}(${item.calc.of.join(', ')})`;
  if (item.record.kind === 'event') return `Store Brain event ${item.record.eventId}: ${item.record.field}`;
  return `Stock count ${item.record.productId}, Day ${item.record.day}: ${item.record.field}`;
};

export function verifyCommentary(content, report, lookup) {
  let cited = 0;
  let matched = 0;
  const findings = content.findings.map((finding) => ({
    ...finding,
    evidence: finding.evidence.map((item) => {
      if (!item.metric && !item.calc && !item.record) return item;
      const current = currentValue(report, item, lookup);
      const ok = matches(current, item.cited, item.precision);
      cited += 1;
      if (ok) matched += 1;
      return { ...item, metric: describeSource(item), current: current ?? null, verified: ok };
    }),
  }));
  return { ...content, findings, citations: { cited, matched, allMatch: cited === matched } };
}

const versionsIn = (db, runId, location) => (db
  ? all(db, 'SELECT version, authored_at, content_json FROM run_commentary WHERE run_id = ? ORDER BY version', runId).map((r) => ({ ...r, location }))
  : []);

/**
 * Latest commentary for a run across the run's own database and the optional separate
 * commentary database, with a list of every stored version.
 */
export function getCommentary(db, runId, commentaryDb = null) {
  const rows = [...versionsIn(db, runId, 'run database'), ...versionsIn(commentaryDb, runId, 'commentary database')].sort((a, b) => a.version - b.version);
  if (rows.length === 0) return null;
  const latest = rows[rows.length - 1];
  const history = rows.map((r) => {
    const content = JSON.parse(r.content_json);
    return { version: r.version, authoredAt: r.authored_at, location: r.location, title: content.title, revision: content.revision ?? null };
  });
  return { version: latest.version, authoredAt: latest.authored_at, storedIn: latest.location, history, ...JSON.parse(latest.content_json) };
}

/** Neutral, automatically computed pointers shown for runs that have no written commentary. */
export function autoIndicators(report) {
  const { performance, operations } = report;
  const topWaste = operations.writeoffs.byCategory[0];
  const topStockout = operations.stockouts.byProduct[0];
  const slow = operations.slowMovers.products[0];
  const indicators = [
    { label: 'Gross margin', text: `${(performance.totals.grossMargin * 100).toFixed(1)}% on revenue of A$${(performance.totals.revenueCents / 100).toLocaleString('en-AU', { maximumFractionDigits: 0 })}`, link: 'performance' },
  ];
  if (topWaste && topWaste.valueCents > 0) indicators.push({ label: 'Largest write-off category', text: `${topWaste.category}: ${topWaste.units} units, A$${(topWaste.valueCents / 100).toFixed(2)} at cost`, link: 'operations' });
  if (topStockout) indicators.push({ label: 'Most frequent stock-out', text: `${topStockout.name}: sold out on ${topStockout.events} day(s)`, link: 'operations' });
  if (slow) indicators.push({ label: 'Longest slow-mover flag', text: `${slow.name}: flagged ${slow.flaggedDays} day(s)`, link: 'operations' });
  indicators.push({ label: 'Orders limited by cash', text: String(operations.replenishment.cash.ordersReducedByCash + operations.replenishment.cash.ordersSkippedByCash), link: 'operations' });
  return indicators;
}

export function buildFindings(db, runId, report, submittedRunId, commentaryDb = null) {
  const commentary = getCommentary(db, runId, commentaryDb);
  return {
    runId,
    isSubmittedRun: runId === submittedRunId,
    submittedRunId,
    commentary: commentary ? verifyCommentary(commentary, report, recordLookup(db, runId)) : null,
    indicators: autoIndicators(report),
  };
}
