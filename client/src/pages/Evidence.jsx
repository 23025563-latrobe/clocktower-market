// Evidence drill-downs: the stored record behind a figure, alert or decision.
import { useApi } from '../api.js';
import { navigate, runHref } from '../router.jsx';
import { Async, Callout, Card, DataTable, Equation, Facts, Kpi, KpiGrid, PageHeader, Section, Status, Tag } from '../components/ui.jsx';
import { ChartFrame, ColumnChart, LineChart, SERIES } from '../components/charts.jsx';
import { ACTION_LABEL, DATE_MARK, EVENT_LABEL, MISSION_LABEL, batchId, decimal, eventId, hour, money, number, orderId, percent, txnId } from '../format.js';

const INPUT_LABEL = {
  onHand: 'On hand at close (units)', expiringTomorrow: 'Expiring tomorrow morning', saleableTomorrow: 'Saleable tomorrow', soldToday: 'Sold today',
  demandRate: 'Demand estimate (units/day)', usableHistoryDays: 'Days of sales history used', planningPriorDays: 'Pre-opening plan weight (days)',
  forecastTomorrow: 'Forecast for tomorrow', dayTypeTomorrow: 'Tomorrow is a', stockoutHour: 'Sold out at', lowThresholdUnits: 'Low-stock threshold (units)',
  targetCoverDays: 'Target cover (days)', targetUnits: 'Target stock (units)', shelfLifeCapUnits: 'Shelf-life cap (forecast demand before expiry)', casePack: 'Case size',
  unitCostCents: 'Unit cost', slowAdjusted: 'Slow-mover target applied', requestedUnits: 'Units wanted', orderedUnits: 'Units ordered',
  orderCostCents: 'Order cost', cashBeforeCents: 'Cash before', cashAfterCents: 'Cash after', units: 'Units', valueCents: 'Value at cost',
  batchIds: 'Batches', shelfLifeDays: 'Shelf life (days)', remainingOnHand: 'Left on hand', lastDayUnits: 'Units on last day', valueAtCostCents: 'Value at cost',
  removalDay: 'Removed if unsold on', soldLastWeek: 'Sold in last 7 days', observedRate: 'Observed sales rate (units/day)', coverDaysObserved: 'Days of cover',
  thresholdDays: 'Slow-mover threshold (days)', constrainedCount: 'Requests limited', unfundedCents: 'Unfunded value', cashAtReviewCents: 'Cash at review',
  cashAfterOrdersCents: 'Cash after orders', cashAtCloseCents: 'Cash at close',
};
const formatInput = (key, value) => {
  if (value === null || value === undefined) return '—';
  if (key.endsWith('Cents')) return money(value);
  if (key === 'stockoutHour') return hour(value);
  if (key === 'removalDay') return `Day ${value} (morning)`;
  if (Array.isArray(value)) return value.map(batchId).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
};

/** Back link. A `from` query (set by the page that linked here) returns to that exact view. */
function Back({ runId, day, label, route }) {
  const from = route?.query.get('from');
  if (from && from.startsWith(`#/run/${encodeURIComponent(runId)}/`)) {
    return <p className="back"><a href={from}>← Back to the list you came from{day ? ` (Day ${day})` : ''}</a></p>;
  }
  return <p className="back"><a href={day ? runHref(runId, 'day', day) : runHref(runId, 'overview')}>← {label ?? (day ? `Day ${day} Daily Report` : 'Overview')}</a></p>;
}

export function ProductLedger({ runId, productId, route }) {
  const resource = useApi(`/api/runs/${runId}/products/${encodeURIComponent(productId)}`);
  const focusDay = Number(route.query.get('day')) || null;
  return (
    <Async resource={resource}>
      {({ product: p, totals: t, days, batches, orders, events }) => {
        const dayColor = (d) => (d.outAtOpen || d.stockoutHour !== null ? SERIES.orange : SERIES.blue);
        const keyEvents = events.filter((e) => e.type !== 'ROUTINE_TOPUP');
        return (
          <>
            <Back runId={runId} day={focusDay} route={route} />
            <PageHeader eyebrow={`Product ledger · ${p.productId}`} title={`${p.name} · ${p.pack}`}
              actions={<Status tone={t.reconciles ? 'pass' : 'fail'}>{t.reconciles ? 'Stock reconciles' : 'Stock does not reconcile'}</Status>}>
              <p>{p.category} · demand group “{p.demandGroup.replace('_', ' ')}” · {p.perishable ? `perishable, ${p.shelfLifeDays}-day shelf life (${DATE_MARK[p.dateMark]})` : `not perishable (${DATE_MARK[p.dateMark]})`}. Everything below is this product's stored history in run <code>{runId}</code>.</p>
            </PageHeader>
            <KpiGrid columns={4}>
              <Kpi label="Units sold" value={number(t.units)} note={`${decimal(t.units / days.length)} a day · planned ${decimal(p.plannedDailyUnits)}`} />
              <Kpi label="Revenue" value={money(t.revenueCents)} note={`gross profit ${money(t.grossProfitCents)}`} />
              <Kpi tone={t.stockoutDays ? 'warn' : undefined} label="Days sold out" value={number(t.stockoutDays)} note={`${t.unmetUnits} requests not met`} />
              <Kpi tone={t.expiredUnits ? 'warn' : undefined} label="Expired" value={`${number(t.expiredUnits)} units`} note={`${money(t.writeoffCents)} at cost`} />
            </KpiGrid>
            <Card title="Stock reconciliation for this product">
              <Equation terms={[{ label: 'Opening stock', value: number(p.openingQty) }, { label: 'Received', value: number(t.receivedUnits), op: '+' }, { label: 'Sold', value: number(t.units), op: '−' }, { label: 'Expired', value: number(t.expiredUnits), op: '−' }, { label: 'Closing stock', value: number(t.closingQty), op: '=', result: true }]} />
              <Facts columns={4} items={[
                { label: 'Unit cost', value: money(p.costCents) }, { label: 'Shelf price', value: `${money(p.priceCents)} (${p.priceBasis})` },
                { label: 'Margin', value: percent((p.priceCents - p.costCents) / p.priceCents, 0) }, { label: 'Order multiple', value: `cases of ${p.casePack}` },
              ]} />
            </Card>

            <Section id="history" title="Day by day" description="Select a day to open its Daily Report.">
              <div className="grid-2">
                <Card>
                  <ChartFrame title="Units sold per day" subtitle="Orange days ended sold out"
                    legend={[{ label: 'In stock all day', color: SERIES.blue }, { label: 'Sold out during the day', color: SERIES.orange }]}>
                    <ColumnChart ariaLabel="Units sold each day" height={200} format={(v) => decimal(v, 0)} xTick={(d) => `D${d.label}`} selectedKey={focusDay ?? undefined}
                      onSelect={(d) => navigate(runHref(runId, 'day', d.key))}
                      data={days.map((d) => ({ key: d.day, label: `${d.day}`, value: d.soldQty, color: dayColor(d), tipTitle: `Day ${d.day} · ${d.weekday.slice(0, 3)}`, tip: [{ label: 'sold', value: d.soldQty }, { label: 'closing stock', value: d.closingQty }, ...(d.stockoutHour !== null ? [{ label: 'sold out at', value: hour(d.stockoutHour) }] : [])] }))} />
                  </ChartFrame>
                </Card>
                <Card>
                  <ChartFrame title="Closing stock per day" subtitle="Units on hand at each close">
                    <LineChart ariaLabel="Closing stock each day" height={200} stepped xFormat={(v) => `D${v}`} format={(v) => decimal(v, 0)} xEvery={5}
                      series={[{ name: 'Closing stock', color: SERIES.blue, values: days.map((d) => ({ x: d.day, y: d.closingQty })) }]} />
                  </ChartFrame>
                </Card>
              </div>
              <DataTable caption="Daily stock ledger" dense maxHeight="420px" rowKey={(d) => d.day} initialSort={{ key: 'day', dir: 'asc' }}
                columns={[
                  { key: 'day', label: 'Day', render: (d) => <a href={runHref(runId, 'day', d.day)} className={d.day === focusDay ? 'focus-row' : undefined}>Day {d.day} · {d.weekday.slice(0, 3)}</a> },
                  { key: 'openingQty', label: 'Opening', align: 'right' }, { key: 'receivedQty', label: 'Received', align: 'right' },
                  { key: 'expiredQty', label: 'Expired', align: 'right' }, { key: 'soldQty', label: 'Sold', align: 'right' },
                  { key: 'closingQty', label: 'Closing', align: 'right' },
                  { key: 'status', label: 'Status', sortable: false, render: (d) => <span className="flag-row">{d.outAtOpen ? <Tag tone="bad">Empty at opening</Tag> : d.stockoutHour !== null ? <Tag tone="bad">Sold out {hour(d.stockoutHour)}</Tag> : null}{d.lowStock ? <Tag tone="warn">Low</Tag> : null}{d.slowMover ? <Tag tone="warn">Slow</Tag> : null}{d.nearExpiryQty > 0 ? <Tag tone="warn">{d.nearExpiryQty} last-day</Tag> : null}</span> },
                ]} rows={days} />
            </Section>

            <Section id="batches" title="Receipt batches" description={p.perishable ? 'Each delivery keeps its own received day and expiry. Stock is sold oldest batch first.' : 'Deliveries of a non-perishable product; no expiry applies.'}>
              <DataTable caption="Receipt batches" dense maxHeight="420px" rowKey={(b) => b.batchId} initialSort={{ key: 'batchId', dir: 'asc' }}
                columns={[
                  { key: 'batchId', label: 'Batch', render: (b) => <code>{batchId(b.batchId)}</code> },
                  { key: 'source', label: 'Source', render: (b) => (b.orderId ? <a href={runHref(runId, 'order', b.orderId)}>{orderId(b.orderId)}</a> : 'Opening inventory') },
                  { key: 'receivedDay', label: 'Received', align: 'right', render: (b) => `Day ${b.receivedDay}` },
                  { key: 'expiryDay', label: 'Saleable until', align: 'right', sortValue: (b) => b.expiryDay ?? 9999, render: (b) => (b.expiryDay ? `end of Day ${b.expiryDay - 1}` : 'no expiry') },
                  { key: 'qtyReceived', label: 'Received', align: 'right' }, { key: 'sold', label: 'Sold', align: 'right' },
                  { key: 'writtenOff', label: 'Expired', align: 'right', render: (b) => (b.writtenOff ? <strong>{b.writtenOff}</strong> : 0) },
                  { key: 'remaining', label: 'Left', align: 'right' },
                ]} rows={batches} />
            </Section>

            <Section id="decisions" title="Store Brain decisions and orders" description={`${orders.length} orders totalling ${money(t.orderSpendCents)}. Routine top-ups are in the orders list only.`}>
              <div className="grid-2">
                <Card title={`Alerts and actions (${keyEvents.length})`}>
                  <DataTable caption="Store Brain events for this product" dense maxHeight="420px" rowKey={(e) => e.eventId} empty="No alert was raised for this product."
                    columns={[
                      { key: 'day', label: 'Day', sortable: false, render: (e) => <a href={runHref(runId, 'day', e.day)}>Day {e.day}</a> },
                      { key: 'type', label: 'Condition', sortable: false, render: (e) => <a href={runHref(runId, 'event', e.eventId)}>{EVENT_LABEL[e.type] ?? e.type}</a> },
                      { key: 'action', label: 'Action', sortable: false, render: (e) => ACTION_LABEL[e.action] ?? e.action },
                    ]} rows={keyEvents} />
                </Card>
                <Card title={`Orders (${orders.length})`}>
                  <DataTable caption="Orders for this product" dense maxHeight="420px" rowKey={(o) => o.orderId} empty="This product was never reordered."
                    columns={[
                      { key: 'orderId', label: 'Order', sortable: false, render: (o) => <a href={runHref(runId, 'order', o.orderId)}><code>{orderId(o.orderId)}</code></a> },
                      { key: 'placedDay', label: 'Placed', sortable: false, render: (o) => `Day ${o.placedDay}` },
                      { key: 'trigger', label: 'Why', sortable: false, render: (o) => EVENT_LABEL[o.trigger] ?? o.trigger },
                      { key: 'qtyOrdered', label: 'Units', align: 'right', sortable: false },
                      { key: 'totalCents', label: 'Cost', align: 'right', sortable: false, render: (o) => money(o.totalCents) },
                    ]} rows={orders} />
                </Card>
              </div>
            </Section>
          </>
        );
      }}
    </Async>
  );
}

export function TransactionDetail({ runId, txnId: id, route }) {
  const resource = useApi(`/api/runs/${runId}/transactions/${id}`);
  return (
    <Async resource={resource}>
      {(t) => (
        <>
          <Back runId={runId} day={t.day} route={route} />
          <PageHeader eyebrow="Stored record · transaction" title={txnId(t.txnId)} actions={<Status tone={t.reconciles ? 'pass' : 'fail'}>{t.reconciles ? 'Total = sum of lines' : 'Total differs from lines'}</Status>}>
            <p>Completed sale on Day {t.day} ({t.weekday}) in the {hour(t.hour)} hour, customer #{t.customerId} on a “{MISSION_LABEL[t.mission] ?? t.mission}” mission. It is one of the records that make up Day {t.day}'s revenue.</p>
          </PageHeader>
          <Card title="Lines">
            <DataTable caption="Transaction lines" rowKey={(l) => l.lineNo}
              columns={[
                { key: 'lineNo', label: '#', sortable: false },
                { key: 'name', label: 'Product', sortable: false, render: (l) => <><a href={`${runHref(runId, 'product', l.productId)}?day=${t.day}`}>{l.name} {l.pack}</a>{l.substitutedFor && <span className="cell-sub">substitute for {l.substitutedFor}, which was sold out</span>}</> },
                { key: 'qty', label: 'Qty', align: 'right', sortable: false },
                { key: 'unitPriceCents', label: 'Unit price', align: 'right', sortable: false, render: (l) => money(l.unitPriceCents) },
                { key: 'lineTotalCents', label: 'Line total', align: 'right', sortable: false, render: (l) => money(l.lineTotalCents) },
                { key: 'unitCostCents', label: 'Cost of goods', align: 'right', sortable: false, render: (l) => money(l.unitCostCents * l.qty) },
              ]} rows={t.lines}
              footer={<tr><th scope="row" colSpan={2}>Transaction total</th><td className="num">{t.units}</td><td /><td className="num"><strong>{money(t.totalCents)}</strong></td><td className="num">{money(t.lines.reduce((a, l) => a + l.unitCostCents * l.qty, 0))}</td></tr>} />
          </Card>
          <div className="grid-2">
            <Card title="Stock it was drawn from" subtitle="One inventory movement per batch. Oldest saleable batch first.">
              <DataTable caption="Inventory movements for this transaction" dense rowKey={(m) => m.movementId}
                columns={[
                  { key: 'productId', label: 'Product', sortable: false },
                  { key: 'batchId', label: 'Batch', sortable: false, render: (m) => <code>{batchId(m.batchId)}</code> },
                  { key: 'qty', label: 'Units', align: 'right', sortable: false },
                  { key: 'receivedDay', label: 'Batch received', align: 'right', sortable: false, render: (m) => `Day ${m.receivedDay}` },
                  { key: 'expiryDay', label: 'Saleable until', align: 'right', sortable: false, render: (m) => (m.expiryDay ? <>{`end of Day ${m.expiryDay - 1}`} {t.day < m.expiryDay ? <Tag tone="observed">in date</Tag> : <Tag tone="bad">EXPIRED</Tag>}</> : 'no expiry') },
                ]} rows={t.movements} />
            </Card>
            <Card title="The shopper's visit">
              <Facts items={[
                { label: 'Units wanted', value: t.unitsWanted }, { label: 'Units bought', value: t.units },
                { label: 'Outcome', value: t.outcome }, { label: 'Day', value: <a href={runHref(runId, 'day', t.day)}>Day {t.day} Daily Report</a> },
              ]} />
              {t.unmet.length > 0
                ? <ul className="plain-list">{t.unmet.map((u, i) => <li key={i}>Wanted {u.name}: {u.resolution === 'substituted' ? `took ${u.substituteProductId} instead` : 'not available, sale lost'}.</li>)}</ul>
                : <p className="fine">Everything this shopper wanted was in stock.</p>}
            </Card>
          </div>
        </>
      )}
    </Async>
  );
}

/**
 * Re-states the quantity rule with this decision's stored inputs (server/sim/brain.js):
 * need = min(target, shelf-life cap) - saleable stock; perishables round to the nearest
 * case, ambient lines round up; a sold-out or low product gets at least one case.
 */
function OrderMath({ inputs: i, type }) {
  if (i.targetUnits === undefined || i.requestedUnits === undefined) return null;
  const capped = i.shelfLifeCapUnits !== null && i.shelfLifeCapUnits !== undefined;
  const aim = capped ? Math.min(i.targetUnits, i.shelfLifeCapUnits) : i.targetUnits;
  const need = aim - i.saleableTomorrow;
  const capBinds = capped && i.shelfLifeCapUnits < i.targetUnits;
  const minimumCase = need > 0 && i.requestedUnits === i.casePack && Math.round(need / i.casePack) === 0 && type !== 'ROUTINE_TOPUP';
  return (
    <Card title="How the order quantity was worked out" subtitle="The stored inputs above, put through the Store Brain's quantity rule.">
      <ol className="plain-list math-steps">
        <li>Target stock: {decimal(i.targetUnits, 2)} units ({i.targetCoverDays} day(s) of forecast demand{capped ? ', plus the perishable safety buffer' : ''}{i.slowAdjusted ? ', cut because of a recent slow-mover flag' : ''}).</li>
        {capped && <li>Shelf-life cap: {decimal(i.shelfLifeCapUnits, 2)} units, the forecast demand over the product's shelf life. This is an expected value, not a physical maximum. {capBinds ? <strong>The cap is lower than the target, so it binds and the safety buffer has no effect on this order.</strong> : 'The target is below the cap, so the cap does not bind.'}</li>}
        <li>Units needed: {decimal(aim, 2)} − {i.saleableTomorrow} saleable tomorrow = {decimal(need, 2)}.</li>
        <li>{need <= 0 ? 'Nothing needed.' : capped
          ? <>Rounded to the nearest case of {i.casePack}: {i.requestedUnits} units{i.requestedUnits > need ? ' (rounding up by up to half a case can take the order slightly above the cap)' : ''}.</>
          : <>Rounded up to whole cases of {i.casePack}: {i.requestedUnits} units.</>}
          {minimumCase && <> Rounding gave zero, but a sold-out or low product with any forecast demand always gets one case.</>}</li>
        {i.orderedUnits !== undefined && i.orderedUnits !== i.requestedUnits && <li>Cash allowed only {i.orderedUnits} units.</li>}
      </ol>
    </Card>
  );
}

function Inputs({ inputs }) {
  const entries = Object.entries(inputs).filter(([, v]) => v !== null && v !== undefined);
  return <Facts columns={3} items={entries.map(([key, value]) => ({ label: INPUT_LABEL[key] ?? key, value: formatInput(key, value) }))} />;
}

export function EventDetail({ runId, eventId: id, route }) {
  const resource = useApi(`/api/runs/${runId}/events/${id}`);
  return (
    <Async resource={resource}>
      {({ event: e, order, outcome }) => (
        <>
          <Back runId={runId} day={e.day} route={route} />
          <PageHeader eyebrow={`Stored record · Store Brain event ${eventId(e.eventId)}`} title={`${EVENT_LABEL[e.type] ?? e.type}${e.productName ? `: ${e.productName}` : ''}`}
            actions={<Tag>{e.phase === 'pre_open' ? `Before opening, Day ${e.day}` : `Closing review, Day ${e.day}`}</Tag>}>
            <p>What the Store Brain detected, the inputs it used, what it did, and what the records show happened next.</p>
          </PageHeader>
          <ol className="chain chain-wide">
            <li className="chain-step chain-detect">
              <span className="chain-stage">Condition detected · Day {e.day}</span>
              <p>{e.reason}</p>
            </li>
            <li className="chain-step chain-act">
              <span className="chain-stage">Brain action</span>
              <p><strong>{ACTION_LABEL[e.action] ?? e.action}</strong>{order ? <>: order <a href={runHref(runId, 'order', order.orderId)}>{orderId(order.orderId)}</a> for {order.qtyOrdered} units, {money(order.totalCents)}, paid at once from {money(order.cashBeforeCents)} cash.</> : '.'}</p>
            </li>
            {outcome && (
              <li className="chain-step chain-outcome">
                <span className="chain-stage">Recorded outcome · Day {outcome.day}</span>
                <p>{e.phase === 'close' ? `Next day: received ${outcome.receivedQty} units, ` : 'That day: '}sold {outcome.soldQty}, expired {outcome.expiredQty}, closed with {outcome.closingQty}{outcome.stockoutHour !== null ? `; sold out at ${hour(outcome.stockoutHour)}` : '; did not sell out'}.</p>
                <a href={`${runHref(runId, 'product', e.productId)}?day=${outcome.day}`}>Open the product ledger →</a>
              </li>
            )}
          </ol>
          <Card title="Inputs the Brain used" subtitle="Stored with the event when the decision was made.">
            <Inputs inputs={e.inputs} />
          </Card>
          <OrderMath inputs={e.inputs} type={e.type} />
          {e.productId && <p className="card-links"><a href={runHref(runId, 'product', e.productId)}>Product ledger</a><a href={runHref(runId, 'day', e.day)}>Day {e.day} Daily Report</a></p>}
        </>
      )}
    </Async>
  );
}

export function OrderDetail({ runId, orderId: id, route }) {
  const resource = useApi(`/api/runs/${runId}/orders/${id}`);
  return (
    <Async resource={resource}>
      {(o) => (
        <>
          <Back runId={runId} day={o.placedDay} route={route} />
          <PageHeader eyebrow="Stored record · replenishment order" title={`${orderId(o.orderId)} · ${o.name} ${o.pack}`}
            actions={<Status tone={o.chargedOnce ? 'pass' : 'fail'}>{o.chargedOnce ? 'Paid once, at order time' : 'Payment does not match'}</Status>}>
            <p>Placed by the Store Brain at the close of Day {o.placedDay} because of <strong>{EVENT_LABEL[o.trigger] ?? o.trigger}</strong>; received before opening on Day {o.receiveDay}.</p>
          </PageHeader>
          <Card title="Cash at the moment of ordering">
            <Equation terms={[{ label: 'Cash before', value: money(o.cashBeforeCents) }, { label: `${o.qtyOrdered} × ${money(o.unitCostCents)}`, value: money(o.totalCents), op: '−' }, { label: 'Cash after', value: money(o.cashAfterCents), op: '=', result: true }]} />
            <Facts columns={4} items={[
              { label: 'Units wanted', value: o.qtyRequested }, { label: 'Units ordered', value: o.qtyOrdered },
              { label: 'Limited by cash', value: o.cashConstrained ? 'Yes' : 'No' }, { label: 'Lead time', value: `${o.receiveDay - o.placedDay} day` },
            ]} />
          </Card>
          <div className="grid-2">
            <Card title="Cash ledger" subtitle="An order is charged when placed and never again on receipt.">
              <DataTable caption="Cash ledger entries for this order" dense rowKey={(l) => l.entryId}
                columns={[
                  { key: 'day', label: 'When', sortable: false, render: (l) => `Day ${l.day}, ${l.phase === 'close' ? 'closing review' : l.phase}` },
                  { key: 'amountCents', label: 'Amount', align: 'right', sortable: false, render: (l) => money(l.amountCents) },
                  { key: 'balanceAfterCents', label: 'Balance after', align: 'right', sortable: false, render: (l) => money(l.balanceAfterCents) },
                ]} rows={o.ledger} />
            </Card>
            <Card title="Receipt" subtitle="The delivery became one batch of stock.">
              {o.batch ? (
                <Facts items={[
                  { label: 'Batch', value: <code>{batchId(o.batch.batchId)}</code> }, { label: 'Received', value: <a href={runHref(runId, 'day', o.batch.receivedDay)}>before opening, Day {o.batch.receivedDay}</a> },
                  { label: 'Units received', value: o.batch.qtyReceived }, { label: 'Saleable until', value: o.batch.expiryDay ? `end of Day ${o.batch.expiryDay - 1}` : 'no expiry' },
                  { label: 'Sold from this batch', value: o.batch.sold }, { label: 'Expired from this batch', value: o.batch.writtenOff },
                ]} />
              ) : <Callout tone="bad"><p>No receipt batch is recorded for this order.</p></Callout>}
            </Card>
          </div>
          <p className="card-links">{o.eventId && <a href={runHref(runId, 'event', o.eventId)}>The decision behind this order ({eventId(o.eventId)})</a>}<a href={runHref(runId, 'product', o.productId)}>Product ledger</a></p>
        </>
      )}
    </Async>
  );
}
