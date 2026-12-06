import { useEffect, useState } from 'react';
import { useApi } from '../api.js';
import { lastDay, navigate, runHref, useSectionFocus, withQuery } from '../router.jsx';
import { Async, Callout, Card, DataTable, Empty, Equation, Kpi, KpiGrid, PageHeader, Pager, ScrollTable, Section, Status, TabPanel, Tabs, Tag } from '../components/ui.jsx';
import { ChartFrame, ColumnChart, DAY_TYPE_COLOR, SERIES } from '../components/charts.jsx';
import { ACTION_LABEL, EVENT_LABEL, MISSION_LABEL, batchId, dateLabel, decimal, eventId, hour, money, moneyCompact, number, orderId, txnId } from '../format.js';

const EVENT_TONE = { SOLD_OUT: 'bad', LOW_STOCK: 'warn', NEAR_EXPIRY: 'warn', EXPIRED: 'bad', SLOW_MOVER: 'warn', SLOW_MOVER_CLEARED: 'neutral', ROUTINE_TOPUP: 'neutral', CASH_CONSTRAINT: 'bad', FINAL_DAY: 'neutral' };

function DaySelector({ runId, day, days }) {
  const total = days.length;
  const go = (n) => navigate(runHref(runId, 'day', Math.min(total, Math.max(1, n))));
  useEffect(() => {
    const onKey = (event) => {
      if (event.target.closest('input, select, textarea, [role="group"]')) return;
      if (event.key === '[') go(day - 1);
      if (event.key === ']') go(day + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <>
      <div className="day-selector-controls">
        <button type="button" className="btn btn-quiet" onClick={() => go(day - 1)} disabled={day <= 1} aria-label="Previous day">← Day {Math.max(1, day - 1)}</button>
        <label className="day-select">
          <span className="sr-only">Select a day</span>
          <select value={day} onChange={(e) => go(Number(e.target.value))}>
            {days.map((d) => <option key={d.day} value={d.day}>Day {d.day} · {d.weekday.slice(0, 3)} {dateLabel(d.date)}{d.holidayName ? ` · ${d.holidayName}` : ''}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-quiet" onClick={() => go(day + 1)} disabled={day >= total} aria-label="Next day">Day {Math.min(total, day + 1)} →</button>
        <span className="muted day-hint">Keys <kbd>[</kbd> <kbd>]</kbd> step through days</span>
      </div>
      <div className="day-selector">
      <ColumnChart ariaLabel="Revenue for every day of the run; select a day to open it" height={92} format={moneyCompact} xTick={(d) => d.label} selectedKey={day}
        onSelect={(d) => go(d.key)}
        data={days.map((d) => ({ key: d.day, label: `${d.day}`, value: d.revenueCents, color: DAY_TYPE_COLOR[d.dayType], tipTitle: `Day ${d.day} · ${d.weekday.slice(0, 3)}`, tip: [{ label: 'revenue', value: money(d.revenueCents) }, { label: 'stock-outs', value: d.stockouts }] }))} />
      </div>
    </>
  );
}

// Filters and the page of results live in the URL (?hour=&product=&page=), so opening a
// transaction and coming back - by its Back link or the browser - restores the same list.
function Transactions({ runId, day, products, route }) {
  const limit = 15;
  const hourFilter = route.query.get('hour') ?? '';
  const product = route.query.get('product') ?? '';
  const page = Math.max(1, Number(route.query.get('page')) || 1);
  const offset = (page - 1) * limit;
  const setFilters = (changes) => navigate(withQuery(route, { section: 'transactions', page: null, ...changes }), { replace: true });
  const params = new URLSearchParams({ limit, offset });
  if (hourFilter !== '') params.set('hour', hourFilter);
  if (product) params.set('product', product);
  const resource = useApi(`/api/runs/${runId}/days/${day}/transactions?${params}`, { context: `${runId}|${day}|${hourFilter}|${product}` });
  const from = encodeURIComponent(withQuery(route, { section: 'transactions' }));
  return (
    <>
      <div className="filters">
        <label>Hour
          <select value={hourFilter} onChange={(e) => setFilters({ hour: e.target.value })}>
            <option value="">All trading hours</option>
            {Array.from({ length: 18 }, (_, i) => i + 6).map((h) => <option key={h} value={h}>{hour(h)}</option>)}
          </select>
        </label>
        <label>Containing product
          <select value={product} onChange={(e) => setFilters({ product: e.target.value })}>
            <option value="">Any product</option>
            {products.filter((p) => p.soldQty > 0).map((p) => <option key={p.productId} value={p.productId}>{p.name} {p.pack}</option>)}
          </select>
        </label>
      </div>
      <Async resource={resource} loadingLabel="Loading transactions…">
        {(data) => (
          <>
            <p className="fine" aria-live="polite"><strong>{number(data.total)}</strong> transaction(s) totalling <strong>{money(data.totalCents)}</strong> match. {hourFilter === '' && !product ? 'This total is the day\'s revenue.' : ''}</p>
            <DataTable caption={`Transactions on day ${day}`} dense rowKey={(t) => t.txnId} empty="No transactions match these filters."
              columns={[
                { key: 'txnId', label: 'Transaction', sortable: false, render: (t) => <a href={`${runHref(runId, 'txn', t.txnId)}?from=${from}`}><code>{txnId(t.txnId)}</code></a> },
                { key: 'hour', label: 'Hour', sortable: false, render: (t) => hour(t.hour) },
                { key: 'mission', label: 'Mission', sortable: false, render: (t) => MISSION_LABEL[t.mission] ?? t.mission },
                { key: 'items', label: 'Items', sortable: false },
                { key: 'units', label: 'Units', align: 'right', sortable: false },
                { key: 'totalCents', label: 'Total', align: 'right', sortable: false, render: (t) => money(t.totalCents) },
              ]} rows={data.rows} />
            <Pager offset={offset} limit={limit} total={data.total} onChange={(next) => setFilters({ hour: hourFilter, product, page: next / limit + 1 })} />
          </>
        )}
      </Async>
    </>
  );
}

function DayBody({ runId, d, route }) {
  const [stockTab, setStockTab] = useState('attention');
  const s = d.summary;
  const preOpen = d.events.filter((e) => e.phase === 'pre_open');
  const closing = d.events.filter((e) => e.phase === 'close' && e.type !== 'ROUTINE_TOPUP');
  const routine = d.events.filter((e) => e.type === 'ROUTINE_TOPUP');
  const attention = d.products.filter((p) => p.stockoutHour !== null || p.outAtOpen || p.lowStock || p.slowMover || p.expiredQty > 0 || p.nearExpiryQty > 0);
  const failed = d.checks.filter((c) => c.status === 'FAIL');
  const fmtCheck = (c, v) => (c.unit === 'cents' ? money(v) : number(v));
  return (
    <>
      <KpiGrid columns={4}>
        <Kpi label="Customers" value={number(s.customers)} note={`${number(s.transactions)} transactions · ${s.walkouts} left empty-handed`} />
        <Kpi label="Revenue" value={money(s.revenueCents)} note={`${money(Math.round(s.avgTransactionCents))} per transaction · ${decimal(s.avgBasketUnits, 2)} units`} section="transactions" route={route} title="Show the transactions that make up this figure" />
        <Kpi label="Gross profit" value={money(s.grossProfitCents)} note={`COGS ${money(s.cogsCents)}`} />
        <Kpi tone={s.stockouts ? 'warn' : undefined} label="Stock-outs" value={number(s.stockouts)} note={`${s.lowStock} low · ${s.slowMovers} slow-flagged at close`} section="stock" route={route} />
        <Kpi label="Received before opening" value={`${number(s.receivedUnits)} units`} note={`${d.receipts.length} deliveries from yesterday's orders`} section="pre-open" route={route} />
        <Kpi tone={s.writeoffCents ? 'warn' : undefined} label="Expired & removed" value={`${number(s.writeoffUnits)} units`} note={`${money(s.writeoffCents)} at cost`} section="pre-open" route={route} />
        <Kpi label="Ordered at close" value={money(s.orderSpendCents)} note={d.isFinalDay ? 'final day: no orders by rule' : `${s.ordersPlaced} orders · ${number(s.orderUnits)} units`} section="closing" route={route} />
        <Kpi label="Closing cash" value={money(s.closingCashCents)} note={`opened at ${money(s.openingCashCents)}`} section="closing" route={route} />
      </KpiGrid>

      <Section id="reconcile" title="Does this day add up?" description="The stored Daily Report totals beside the same figures recomputed from the day's records."
        aside={<Status tone={failed.length ? 'fail' : 'pass'}>{failed.length ? `${failed.length} mismatch(es)` : `${d.checks.length} of ${d.checks.length} agree`}</Status>}>
        <div className="grid-2">
          <Card title="Stock (units)">
            <Equation terms={[{ label: 'Opening', value: number(d.stock.opening) }, { label: 'Received', value: number(d.stock.received), op: '+' }, { label: 'Expired', value: number(d.stock.expired), op: '−' }, { label: 'Sold', value: number(d.stock.sold), op: '−' }, { label: 'Closing', value: number(d.stock.closing), op: '=', result: true }]} />
          </Card>
          <Card title="Operating cash">
            <Equation terms={[{ label: 'Opening', value: money(s.openingCashCents) }, { label: 'Sales', value: money(s.revenueCents), op: '+' }, { label: 'Orders paid', value: money(s.orderSpendCents), op: '−' }, { label: 'Closing', value: money(s.closingCashCents), op: '=', result: true }]} />
          </Card>
        </div>
        <details className="disclosure">
          <summary>Show all {d.checks.length} day-level checks</summary>
          <ScrollTable label="Day-level checks"><table className="mini-table">
            <thead><tr><th scope="col">Check</th><th scope="col">Stored Daily Report</th><th scope="col">Recomputed from records</th><th scope="col">Result</th></tr></thead>
            <tbody>{d.checks.map((c) => <tr key={c.label}><th scope="row">{c.label}</th><td>{fmtCheck(c, c.stored)}</td><td>{fmtCheck(c, c.recomputed)}</td><td><Status tone={c.status === 'PASS' ? 'pass' : 'fail'}>{c.status}</Status></td></tr>)}</tbody>
          </table></ScrollTable>
        </details>
      </Section>

      <Section id="pre-open" title="1 · Before opening" description="Yesterday's orders arrive, then expired stock is removed, then stock on its last day is flagged.">
        <div className="grid-2">
          <Card title={`Deliveries received (${d.receipts.length})`} subtitle={d.day === 1 ? 'Day 1 opens with the opening inventory; nothing was on order.' : 'Ordered and paid at yesterday\'s close. No cash moves on receipt.'}>
            <DataTable caption="Deliveries received" dense maxHeight="320px" rowKey={(r) => r.orderId} empty={d.day === 1 ? 'No deliveries on Day 1.' : 'No deliveries this morning.'}
              columns={[
                { key: 'orderId', label: 'Order', sortable: false, render: (r) => <a href={runHref(runId, 'order', r.orderId)}><code>{orderId(r.orderId)}</code></a> },
                { key: 'name', label: 'Product', sortable: false, render: (r) => <a href={runHref(runId, 'product', r.productId)}>{r.name}</a> },
                { key: 'qty', label: 'Units', align: 'right', sortable: false },
                { key: 'expiryDay', label: 'Last sale day', align: 'right', sortable: false, render: (r) => (r.expiryDay ? `Day ${r.expiryDay - 1}` : '—') },
              ]} rows={d.receipts} />
          </Card>
          <Card title={`Expired stock removed (${number(s.writeoffUnits)} units)`} subtitle="Written off at purchase cost before any customer arrives.">
            <DataTable caption="Expired stock removed" dense maxHeight="320px" rowKey={(r) => r.writeoffId} empty="Nothing expired this morning (0 units)."
              columns={[
                { key: 'name', label: 'Product', sortable: false, render: (r) => <a href={runHref(runId, 'product', r.productId)}>{r.name}</a> },
                { key: 'batchId', label: 'Batch', sortable: false, render: (r) => <><code>{batchId(r.batchId)}</code><span className="cell-sub">received Day {r.receivedDay}</span></> },
                { key: 'qty', label: 'Units', align: 'right', sortable: false },
                { key: 'valueCents', label: 'At cost', align: 'right', sortable: false, render: (r) => money(r.valueCents) },
              ]} rows={d.writeoffs} />
          </Card>
        </div>
        {preOpen.filter((e) => e.type === 'NEAR_EXPIRY').length > 0 && (
          <Card title={`Near-expiry warnings (${preOpen.filter((e) => e.type === 'NEAR_EXPIRY').length})`} subtitle="On the last day of sale today: sold first, and not counted when tonight's order is calculated.">
            <ul className="chip-list">
              {preOpen.filter((e) => e.type === 'NEAR_EXPIRY').map((e) => <li key={e.eventId}><a href={runHref(runId, 'event', e.eventId)}>{e.productName}</a> <span className="muted">{e.inputs.lastDayUnits} units · {money(e.inputs.valueAtCostCents)}</span></li>)}
            </ul>
          </Card>
        )}
      </Section>

      <Section id="trading" title="2 · Trading" description={`${hour(6)} to midnight. Awareness factor ${decimal(d.awarenessFactor, 2)}, day variation ${decimal(d.noiseFactor, 2)}.`}>
        <div className="grid-2">
          <Card>
            <ChartFrame title="Customers by hour" subtitle="Visits in each trading hour"
              table={<ScrollTable label="Customers by hour"><table className="mini-table"><thead><tr><th scope="col">Hour</th><th scope="col">Customers</th><th scope="col">Transactions</th><th scope="col">Revenue</th></tr></thead><tbody>{d.hourly.map((h) => <tr key={h.hour}><th scope="row">{hour(h.hour)}</th><td>{h.customers}</td><td>{h.transactions}</td><td>{money(h.revenueCents)}</td></tr>)}</tbody></table></ScrollTable>}>
              <ColumnChart ariaLabel="Customers in each trading hour" height={200} format={(v) => decimal(v, 0)} xTick={(x) => x.label} xEvery={2}
                data={d.hourly.map((h) => ({ key: h.hour, label: String(h.hour).padStart(2, '0'), value: h.customers, color: SERIES.blue, tipTitle: hour(h.hour), tip: [{ label: 'customers', value: h.customers }, { label: 'transactions', value: h.transactions }, { label: 'revenue', value: money(h.revenueCents) }] }))} />
            </ChartFrame>
          </Card>
          <Card title="Missions and best sellers">
            <ScrollTable label="Missions"><table className="mini-table">
              <thead><tr><th scope="col">Mission</th><th scope="col">Customers</th><th scope="col">Transactions</th><th scope="col">Revenue</th></tr></thead>
              <tbody>{d.missions.map((m) => <tr key={m.mission}><th scope="row">{MISSION_LABEL[m.mission] ?? m.mission}</th><td>{m.customers}</td><td>{m.transactions}</td><td>{money(m.revenueCents)}</td></tr>)}</tbody>
            </table></ScrollTable>
            <ScrollTable label="Top products"><table className="mini-table">
              <thead><tr><th scope="col">Top products</th><th scope="col">Units</th><th scope="col">Revenue</th></tr></thead>
              <tbody>{d.topProducts.slice(0, 5).map((p) => <tr key={p.productId}><th scope="row"><a href={`${runHref(runId, 'product', p.productId)}?day=${d.day}`}>{p.name}</a></th><td>{p.units}</td><td>{money(p.revenueCents)}</td></tr>)}</tbody>
            </table></ScrollTable>
            <p className="fine">Requests not met today (simulation truth): {d.unmet.substituted?.units ?? 0} substituted, {(d.unmet.lost?.units ?? 0) + (d.unmet.walkout?.units ?? 0)} lost (about {money((d.unmet.lost?.retailCents ?? 0) + (d.unmet.walkout?.retailCents ?? 0))} at shelf price).</p>
          </Card>
        </div>
      </Section>

      <Section id="closing" title="3 · Closing review" description={d.isFinalDay ? 'Final day: the Brain reports closing conditions but places no order.' : 'Takings are added to cash, the Store Brain reviews every product, and orders are paid immediately for delivery tomorrow.'}>
        {d.isFinalDay && <Callout tone="info" title="No replenishment after the final day"><p>There is no Day {d.totalDays + 1} in the horizon, so no order is placed. Low and sold-out conditions are still recorded below.</p></Callout>}
        <Card title={`Conditions and decisions (${closing.length})`} subtitle={`Plus ${routine.length} routine perishable top-up order(s), listed under Orders.`}>
          <DataTable caption="Store Brain conditions at close" dense maxHeight="420px" rowKey={(e) => e.eventId} empty="No stock condition needed attention at close."
            columns={[
              { key: 'type', label: 'Condition', sortable: false, render: (e) => <Tag tone={EVENT_TONE[e.type]}>{EVENT_LABEL[e.type] ?? e.type}</Tag> },
              { key: 'productName', label: 'Product', sortable: false, render: (e) => (e.productId ? <a href={`${runHref(runId, 'product', e.productId)}?day=${d.day}`}>{e.productName}</a> : 'Whole store') },
              { key: 'action', label: 'Action', sortable: false, render: (e) => ACTION_LABEL[e.action] ?? e.action },
              { key: 'reason', label: 'Recorded reason', sortable: false },
              { key: 'eventId', label: 'Record', sortable: false, render: (e) => <a href={runHref(runId, 'event', e.eventId)}><code>{eventId(e.eventId)}</code></a> },
            ]} rows={closing} />
        </Card>
        <div className="grid-2">
          <Card title={`Orders placed (${d.orders.length})`} subtitle="Each order shows the cash available immediately before it.">
            <DataTable caption="Orders placed at close" dense maxHeight="360px" rowKey={(o) => o.orderId} empty={d.isFinalDay ? 'No orders: final day.' : 'No orders were needed.'}
              columns={[
                { key: 'orderId', label: 'Order', sortable: false, render: (o) => <a href={runHref(runId, 'order', o.orderId)}><code>{orderId(o.orderId)}</code></a> },
                { key: 'name', label: 'Product', sortable: false, render: (o) => <>{o.name}<span className="cell-sub">{EVENT_LABEL[o.trigger] ?? o.trigger}{o.cashConstrained ? ' · reduced by cash' : ''}</span></> },
                { key: 'qtyOrdered', label: 'Units', align: 'right', sortable: false },
                { key: 'totalCents', label: 'Cost', align: 'right', sortable: false, render: (o) => money(o.totalCents) },
                { key: 'cashBeforeCents', label: 'Cash before', align: 'right', sortable: false, render: (o) => money(o.cashBeforeCents) },
              ]} rows={d.orders}
              footer={d.orders.length ? <tr><th scope="row" colSpan={2}>Total ordered</th><td className="num">{number(s.orderUnits)}</td><td className="num">{money(s.orderSpendCents)}</td><td /></tr> : null} />
          </Card>
          <Card title="Cash ledger for the day" subtitle="Every cash movement, in order.">
            <DataTable caption="Cash ledger entries" dense maxHeight="360px" rowKey={(l) => l.entryId}
              columns={[
                { key: 'note', label: 'Entry', sortable: false, render: (l) => (l.type === 'replenishment' ? <a href={runHref(runId, 'order', l.refId)}>{l.note}</a> : l.note) },
                { key: 'amountCents', label: 'Amount', align: 'right', sortable: false, render: (l) => <span className={l.amountCents < 0 ? 'neg' : undefined}>{money(l.amountCents)}</span> },
                { key: 'balanceAfterCents', label: 'Balance', align: 'right', sortable: false, render: (l) => money(l.balanceAfterCents) },
              ]} rows={d.ledger} />
          </Card>
        </div>
      </Section>

      <Section id="stock" title="Stock by product" description="Opening + received − expired − sold = closing, for every product.">
        <Tabs label="Products shown" panelId="stock-panel" active={stockTab} onChange={setStockTab} tabs={[{ id: 'attention', label: 'Needing attention', count: attention.length }, { id: 'all', label: 'All products', count: d.products.length }]} />
        <TabPanel id="stock-panel" label={stockTab === 'attention' ? 'Products needing attention' : 'All products'}>
        <DataTable caption="Stock by product for the day" dense maxHeight="560px" rowKey={(p) => p.productId} empty="No product needed attention on this day."
          columns={[
            { key: 'name', label: 'Product', render: (p) => <><a href={`${runHref(runId, 'product', p.productId)}?day=${d.day}`}>{p.name}</a><span className="cell-sub">{p.pack} · {p.category}</span></> },
            { key: 'openingQty', label: 'Opening', align: 'right' },
            { key: 'receivedQty', label: 'Received', align: 'right' },
            { key: 'expiredQty', label: 'Expired', align: 'right' },
            { key: 'soldQty', label: 'Sold', align: 'right' },
            { key: 'closingQty', label: 'Closing', align: 'right', render: (p) => <strong>{p.closingQty}</strong> },
            { key: 'flags', label: 'Status', sortable: false, render: (p) => (
              <span className="flag-row">
                {p.outAtOpen ? <Tag tone="bad">Empty at opening</Tag> : p.stockoutHour !== null ? <Tag tone="bad">Sold out {hour(p.stockoutHour)}</Tag> : null}
                {p.lowStock ? <Tag tone="warn">Low</Tag> : null}
                {p.slowMover ? <Tag tone="warn">Slow</Tag> : null}
                {p.nearExpiryQty > 0 ? <Tag tone="warn">{p.nearExpiryQty} last-day</Tag> : null}
                {p.unmetQty > 0 ? <span className="muted">{p.unmetQty} unmet</span> : null}
              </span>
            ) },
          ]} rows={stockTab === 'attention' ? attention : d.products} />
        </TabPanel>
      </Section>

      <Section id="transactions" title="Transactions" description="Every completed sale of the day. Open one to see its lines and the batches it drew stock from.">
        <Transactions runId={runId} day={d.day} products={d.products} route={route} />
      </Section>
    </>
  );
}

export default function Daily({ runId, day, route }) {
  const days = useApi(`/api/runs/${runId}/days`);
  const report = useApi(`/api/runs/${runId}/days/${day}`);
  const ready = report.data?.day === day;
  useEffect(() => { lastDay.set(runId, day); }, [runId, day]);
  useSectionFocus(route, ready);
  return (
    <>
      <PageHeader eyebrow="Audit trail · Daily Report" title={report.data && report.data.day === day ? `Day ${day} · ${report.data.weekday} ${dateLabel(report.data.date)}` : `Day ${day}`}
        actions={report.data && report.data.day === day ? <Tag tone={report.data.holidayName ? 'warn' : undefined}>{report.data.holidayName ? `${report.data.holidayName} · trades as Sunday` : report.data.dayTypeLabel}</Tag> : null}>
        <p>One reusable report for any of the simulated days of run <code>{runId}</code>, read back from stored history in the order the day happened.</p>
      </PageHeader>
      {days.data ? <DaySelector runId={runId} day={day} days={days.data.days} /> : days.status === 'error' ? null : <Empty title="Loading days…" />}
      <Async resource={report} loadingLabel={`Loading Day ${day}…`}>{(d) => <DayBody key={d.day} runId={runId} d={d} route={route} />}</Async>
    </>
  );
}
