import { useApi } from '../api.js';
import { evidenceHref, navigate, runHref, useSectionFocus, withQuery } from '../router.jsx';
import { Async, Callout, Card, DataTable, Kpi, KpiGrid, PageHeader, Pager, Section, Status, Tag } from '../components/ui.jsx';
import { BarList, ChartFrame, ColumnChart, DAY_TYPE_COLOR, SERIES } from '../components/charts.jsx';
import { ACTION_LABEL, DAY_TYPE, EVENT_LABEL, dateLabel, decimal, eventId, hour, money, moneyCompact, moneyRound, number, percent } from '../format.js';

const STAGE_TONE = { 'Condition detected': 'detect', 'Brain action': 'act', 'Recorded outcome': 'outcome', 'Earlier decision': 'prior', Evidence: 'outcome' };

function CaseFile({ item, runId }) {
  return (
    <article className={`casefile ${item.occurred ? '' : 'casefile-zero'}`}>
      <header>
        <h3>{item.title}</h3>
        <p>{item.summary}</p>
        {!item.occurred && <Status tone="info">Did not occur: reported as zero</Status>}
      </header>
      {item.steps.length > 0 && (
        <ol className="chain">
          {item.steps.map((step, index) => (
            <li key={index} className={`chain-step chain-${STAGE_TONE[step.stage] ?? 'outcome'}`}>
              <span className="chain-stage">{step.stage}{step.day ? <span> · Day {step.day}</span> : null}</span>
              <p>{step.text}</p>
              {step.link && <a href={evidenceHref(runId, step.link)}>Open the stored record →</a>}
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

// The selected event type and page are kept in the URL (?events=&eventsPage=) so that
// opening an event and returning restores the same list.
function EventExplorer({ runId, summary, route }) {
  const type = route.query.get('events') ?? 'SOLD_OUT';
  const limit = 12;
  const offset = (Math.max(1, Number(route.query.get('eventsPage')) || 1) - 1) * limit;
  const setList = (changes) => navigate(withQuery(route, { section: 'brain', ...changes }), { replace: true });
  const events = useApi(`/api/runs/${runId}/events?type=${encodeURIComponent(type)}&limit=${limit}&offset=${offset}`, { context: `${runId}|${type}` });
  return (
    <Card title="Store Brain event log" subtitle="Every alert and action is stored with the inputs the Brain used. Pick a type, then open an event.">
      <div className="filters">
        <label>Event type
          <select value={type} onChange={(e) => setList({ events: e.target.value, eventsPage: null })}>
            {summary.map((s) => <option key={s.type} value={s.type}>{s.label} ({number(s.count)})</option>)}
          </select>
        </label>
      </div>
      <Async resource={events} loadingLabel="Loading events…">
        {(data) => (
          <>
            <DataTable caption="Store Brain events" dense rowKey={(e) => e.eventId} empty="This event type did not occur in this run (0 events)."
              columns={[
                { key: 'eventId', label: 'Event', sortable: false, render: (e) => <a href={runHref(runId, 'event', e.eventId)}><code>{eventId(e.eventId)}</code></a> },
                { key: 'day', label: 'Day', sortable: false, render: (e) => <a href={runHref(runId, 'day', e.day)}>Day {e.day}</a> },
                { key: 'productName', label: 'Product', sortable: false, render: (e) => (e.productId ? <a href={runHref(runId, 'product', e.productId)}>{e.productName}</a> : '—') },
                { key: 'action', label: 'Action', sortable: false, render: (e) => ACTION_LABEL[e.action] ?? e.action },
                { key: 'reason', label: 'Recorded reason', sortable: false },
              ]} rows={data.rows} />
            <Pager offset={offset} limit={limit} total={data.total} onChange={(next) => setList({ events: type, eventsPage: next / limit + 1 })} />
          </>
        )}
      </Async>
    </Card>
  );
}

export default function Operations({ runId, route }) {
  const resource = useApi(`/api/runs/${runId}/report`);
  useSectionFocus(route, Boolean(resource.data));
  return (
    <Async resource={resource}>
      {({ run, performance, operations: ops }) => {
        const { stockouts, lowStock, writeoffs, slowMovers, replenishment, closingInventory, brain, cases, shortLifePolicy, inventoryPositions } = ops;
        const totals = performance.totals;
        const cashHits = replenishment.cash.ordersReducedByCash + replenishment.cash.ordersSkippedByCash;
        return (
          <>
            <PageHeader eyebrow="60-Day Commercial Report · Part 2" title="Inventory & autonomous operations" question="What operational problems occurred, and what did the Store Brain do?">
              <p>Conditions the Store Brain detected in run <code>{run.runId}</code>, the action it took, and the outcome recorded afterwards. An event type that never occurred is shown as zero, not left out.</p>
            </PageHeader>

            <Callout tone="summary" title="Operations in brief">
              <ul>
                <li><strong>Availability:</strong> {number(stockouts.events)} stock-out events across {stockouts.productsAffected} products ({percent(stockouts.stockoutRate)} of all product-days), on average selling out around {hour(Math.round(stockouts.averageSellOutHour ?? 0))}. {stockouts.byCategory[0] ? `${stockouts.byCategory[0].category} accounts for ${stockouts.byCategory[0].events}.` : ''}</li>
                <li><strong>Waste:</strong> {number(writeoffs.units)} units expired, worth {money(writeoffs.valueCents)} at cost{writeoffs.byCategory[0]?.valueCents ? `; ${writeoffs.byCategory[0].category} is ${percent(writeoffs.byCategory[0].valueCents / writeoffs.valueCents, 0)} of it` : ''}. Of {number(writeoffs.nearExpiry.flaggedUnits)} units flagged on their last day, {percent(writeoffs.nearExpiry.rescueRate, 0)} sold that day.</li>
                <li><strong>Replenishment:</strong> {number(replenishment.orders)} orders for {number(replenishment.units)} units and {moneyRound(replenishment.spendCents)}, all with a one-day lead time; last order placed at the close of Day {replenishment.lastOrderDay}.</li>
                <li><strong>Cash:</strong> {cashHits === 0 ? `no order was reduced or skipped for lack of cash (0). The lowest balance left after any order was ${moneyRound(replenishment.cash.minCashAfterOrderCents)}.` : `${cashHits} order(s) were reduced or skipped for lack of cash.`}</li>
              </ul>
            </Callout>

            <Section id="health" title="Inventory health" description="The six measures the client asked for.">
              <KpiGrid columns={3}>
                <Kpi tone="warn" label="Stock-out events" value={number(stockouts.events)} note={`${stockouts.productsAffected} products · ${number(stockouts.outAtOpenEvents)} already empty at opening`} section="stockouts" route={route} />
                <Kpi label="Low-stock events" value={number(lowStock.events)} note={`${percent(lowStock.protectionRate, 0)} of resulting orders kept the product in stock next day`} section="brain" route={route} />
                <Kpi tone="warn" label="Expired / written off" value={`${number(writeoffs.units)} units`} note={`${money(writeoffs.valueCents)} at cost`} section="writeoffs" route={route} />
                <Kpi label="Slow-moving products" value={number(slowMovers.products.length)} note={`${number(slowMovers.productDays)} flagged product-days`} section="slow" route={route} />
                <Kpi label="Replenishment" value={`${number(replenishment.units)} units`} note={`${number(replenishment.orders)} orders · ${moneyRound(replenishment.spendCents)}`} section="replenishment" route={route} />
                <Kpi label="Closing inventory" value={money(closingInventory.valueCents)} note={`${number(closingInventory.units)} units · ${closingInventory.productsOut} products at zero`} section="closing" route={route} />
              </KpiGrid>
            </Section>

            <Section id="cases" title="Condition → action → outcome" description="The most material case of each kind, traced through the stored records.">
              <div className="case-grid">{cases.map((item) => <CaseFile key={item.kind} item={item} runId={runId} />)}</div>
            </Section>

            <Section id="brain" title="Store Brain operations" description="Counts of every decision type over the run.">
              <DataTable caption="Store Brain decisions by type" rowKey={(r) => r.type} dense
                columns={[
                  { key: 'label', label: 'Decision type', sortable: false },
                  { key: 'count', label: 'Events', align: 'right', sortable: false, render: (r) => (r.count === 0 ? <strong>0</strong> : number(r.count)) },
                  { key: 'actions', label: 'What the Brain did', sortable: false, render: (r) => (r.actions.length ? r.actions.map((a) => `${ACTION_LABEL[a.action] ?? a.action}: ${number(a.count)}`).join(' · ') : <span className="muted">Did not occur in this run</span>) },
                ]} rows={brain} />
              <EventExplorer runId={runId} summary={brain} route={route} />
            </Section>

            <Section id="stockouts" title="Stock-outs" description="A stock-out event is one product with nothing left to sell at some point in one trading day.">
              <div className="grid-2">
                <Card>
                  <ChartFrame title="Stock-out events by day" subtitle="Products that ran out each day. Select a day to open it."
                    legend={Object.entries(DAY_TYPE).map(([key, label]) => ({ label, color: DAY_TYPE_COLOR[key] }))}>
                    <ColumnChart ariaLabel="Number of products that sold out on each day" height={210} format={(v) => decimal(v, 0)} xTick={(d) => `D${d.label}`}
                      onSelect={(d) => navigate(runHref(runId, 'day', d.key))}
                      data={performance.daily.map((d) => ({ key: d.day, label: `${d.day}`, value: d.stockouts, color: DAY_TYPE_COLOR[d.dayType], tipTitle: `Day ${d.day} · ${d.weekday.slice(0, 3)} ${dateLabel(d.date)}`, tip: [{ label: 'products sold out', value: d.stockouts }] }))} />
                  </ChartFrame>
                </Card>
                <Card>
                  <ChartFrame title="Most frequent stock-outs" subtitle="Days sold out, of 60">
                    <BarList color={SERIES.orange} max={60} labelHeader="Product" valueLabel="Days sold out"
                      rows={stockouts.byProduct.slice(0, 8).map((p) => ({ key: p.productId, label: p.name, sub: `${p.category} · typically out by ${hour(Math.round(p.avgHour ?? 0))}`, value: p.events, href: runHref(runId, 'product', p.productId) }))}
                      format={(v) => `${v} days`} />
                  </ChartFrame>
                </Card>
              </div>
              <Callout tone="info" title="What stock-outs cost: simulation truth the Brain cannot see">
                <p>Because this is a simulation, every request that could not be met is recorded. {number(stockouts.unmet.substitutedUnits)} were switched to another product in store; <strong>{number(stockouts.unmet.lostUnits)} units worth about {moneyRound(stockouts.unmet.lostRetailCents)} at shelf price were lost</strong>, including {number(stockouts.unmet.walkoutCustomers)} customers who left with nothing. {stockouts.unmet.note}</p>
              </Callout>
              <DataTable caption="Lost sales by product" dense rowKey={(r) => r.productId}
                columns={[
                  { key: 'name', label: 'Product', render: (r) => <a href={runHref(runId, 'product', r.productId)}>{r.name}</a> },
                  { key: 'category', label: 'Category' },
                  { key: 'unmetUnits', label: 'Requests not met', align: 'right' },
                  { key: 'substitutedUnits', label: 'Substituted', align: 'right' },
                  { key: 'lostUnits', label: 'Lost', align: 'right' },
                  { key: 'lostRetailCents', label: 'Lost at shelf price', align: 'right', render: (r) => money(r.lostRetailCents) },
                  { key: 'lostMarginCents', label: 'Lost gross margin', align: 'right', render: (r) => money(r.lostMarginCents) },
                ]} rows={stockouts.unmet.byProduct} initialSort={{ key: 'lostRetailCents', dir: 'desc' }} />
            </Section>

            <Section id="writeoffs" title="Expiry and write-offs" description="Expired stock is removed before opening and valued at purchase cost.">
              <div className="grid-2">
                <Card title="By category" subtitle="Categories with no perishable loss are shown as zero">
                  <DataTable caption="Write-offs by category" dense rowKey={(r) => r.category}
                    columns={[
                      { key: 'category', label: 'Category', sortable: false },
                      { key: 'units', label: 'Units', align: 'right', sortable: false, render: (r) => number(r.units) },
                      { key: 'valueCents', label: 'Value at cost', align: 'right', sortable: false, render: (r) => money(r.valueCents) },
                      { key: 'share', label: 'Share', align: 'right', sortable: false, render: (r) => (writeoffs.valueCents ? percent(r.valueCents / writeoffs.valueCents, 0) : '—') },
                    ]} rows={writeoffs.byCategory}
                    footer={<tr><th scope="row">Total</th><td className="num">{number(writeoffs.units)}</td><td className="num">{money(writeoffs.valueCents)}</td><td className="num">{percent(totals.writeoffShareOfRevenue, 2)} of revenue</td></tr>} />
                </Card>
                <Card title="Near-expiry warnings" subtitle="Did flagged stock sell on its last day?">
                  <KpiGrid columns={2}>
                    <Kpi label="Warnings raised" value={number(writeoffs.nearExpiry.warnings)} note={`${number(writeoffs.nearExpiry.flaggedUnits)} units on their last day`} />
                    <Kpi label="Sold on their last day" value={percent(writeoffs.nearExpiry.rescueRate, 0)} note={`${number(writeoffs.nearExpiry.soldOnLastDay)} sold · ${number(writeoffs.nearExpiry.removedNextMorning)} removed next morning${writeoffs.nearExpiry.unresolvedAtHorizon ? ` · ${number(writeoffs.nearExpiry.unresolvedAtHorizon)} unsold at run end` : ''}`} />
                  </KpiGrid>
                  <p className="fine">{writeoffs.nearExpiry.note} One-day products such as sushi have no warning stage: anything unsold at close is removed the next morning. A warning means "sell this first"; because demand in the model does not react to warnings or price, the share sold is not evidence that the warning itself caused those sales.</p>
                </Card>
              </div>
              <DataTable caption="Write-offs by product" rowKey={(r) => r.productId} initialSort={{ key: 'valueCents', dir: 'desc' }} empty="No stock expired in this run (0 units)."
                columns={[
                  { key: 'name', label: 'Product', render: (r) => <><a href={runHref(runId, 'product', r.productId)}><strong>{r.name}</strong></a><span className="cell-sub">{r.pack} · {r.category}</span></> },
                  { key: 'shelfLifeDays', label: 'Shelf life', align: 'right', render: (r) => `${r.shelfLifeDays} d` },
                  { key: 'units', label: 'Units expired', align: 'right' },
                  { key: 'valueCents', label: 'Value at cost', align: 'right', render: (r) => money(r.valueCents) },
                  { key: 'wasteRate', label: 'Of units supplied', align: 'right', render: (r) => percent(r.wasteRate) },
                  { key: 'days', label: 'Days with a write-off', align: 'right' },
                ]} rows={writeoffs.byProduct} />
            </Section>

            <Section id="short-life" title="Short-life ordering (shelf life of two days or less)" description="For these lines the order is the forecast for the cover period plus a 10% buffer, but never more than the forecast demand before the stock expires (the shelf-life cap). Perishable orders are rounded to the nearest case; a sold-out or low line with any forecast gets at least one case.">
              <DataTable caption="How the ordering rule applied to each short-life line" rowKey={(r) => r.productId} initialSort={{ key: 'shelfLifeDays', dir: 'asc' }}
                columns={[
                  { key: 'name', label: 'Product', render: (r) => <a href={runHref(runId, 'product', r.productId)}><strong>{r.name}</strong></a> },
                  { key: 'shelfLifeDays', label: 'Shelf life', align: 'right', render: (r) => `${r.shelfLifeDays} d` },
                  { key: 'casePack', label: 'Case', align: 'right' },
                  { key: 'orders', label: 'Orders', align: 'right' },
                  { key: 'capBoundOrders', label: 'Set by the cap', align: 'right' },
                  { key: 'aboveCapByRounding', label: 'Rounded above the cap', align: 'right' },
                  { key: 'minimumCaseOrders', label: 'Minimum-case orders', align: 'right' },
                  { key: 'soldOutDays', label: 'Days sold out', align: 'right' },
                  { key: 'leftoverDays', label: 'Days with stock left', align: 'right' },
                  { key: 'expiredUnits', label: 'Units expired', align: 'right' },
                ]} rows={shortLifePolicy} />
              <p className="fine">For a one-day line the cap is one day of forecast, which is always below the buffered target, so the buffer never applies and the order is the forecast rounded to the case. Each order's arithmetic is shown on its Store Brain decision page.</p>
            </Section>

            <Section id="slow" title="Slow-moving products" description="From Day 7, stock above 21 days of cover at last week's sales rate (for perishables, the lower of 21 days and the shelf life; lines with a shelf life of seven days or less are not assessed). The Brain flags the product and cuts its next reorder target.">
              <DataTable caption="Slow-moving products" rowKey={(r) => r.productId} empty="No product met the slow-mover rule in this run (0 flags)."
                columns={[
                  { key: 'name', label: 'Product', render: (r) => <><a href={runHref(runId, 'product', r.productId)}><strong>{r.name}</strong></a><span className="cell-sub">{r.pack} · {r.category}</span></> },
                  { key: 'plannedDailyUnits', label: 'Planned / day', align: 'right', render: (r) => decimal(r.plannedDailyUnits) },
                  { key: 'unitsPerDay', label: 'Sold / day', align: 'right', render: (r) => decimal(r.unitsPerDay) },
                  { key: 'openingQty', label: 'Opening qty', align: 'right' },
                  { key: 'firstFlagDay', label: 'Flagged', align: 'right', render: (r) => <a href={runHref(runId, 'day', r.firstFlagDay)}>Day {r.firstFlagDay}–{r.lastFlagDay}</a> },
                  { key: 'flaggedDays', label: 'Days flagged', align: 'right' },
                  { key: 'closingQty', label: 'Closing qty', align: 'right', render: (r) => <>{r.closingQty}{r.flaggedAtClose ? <span className="cell-sub"><Tag tone="warn">still flagged</Tag></span> : null}</> },
                ]} rows={slowMovers.products} initialSort={{ key: 'flaggedDays', dir: 'desc' }} />
              <p className="fine">{number(slowMovers.flagEvents)} flag event(s), {number(slowMovers.clearedEvents)} cleared; {number(slowMovers.reducedTargetOrders)} later order(s) used the reduced target.</p>
            </Section>

            <Section id="replenishment" title="Replenishment" description="What the Brain ordered, why, and whether cash ever limited it.">
              <Card>
                <ChartFrame title="Replenishment spending by day" subtitle="A$ ordered at each close, paid immediately. Day 60 is zero by rule."
                  legend={Object.entries(DAY_TYPE).map(([key, label]) => ({ label, color: DAY_TYPE_COLOR[key] }))}>
                  <ColumnChart ariaLabel="Replenishment spending at the close of each day" height={210} format={moneyCompact} xTick={(d) => `D${d.label}`}
                    onSelect={(d) => navigate(runHref(runId, 'day', d.key))}
                    data={performance.daily.map((d) => ({ key: d.day, label: `${d.day}`, value: d.replenishmentCents, color: DAY_TYPE_COLOR[d.dayType], tipTitle: `Close of Day ${d.day}`, tip: [{ label: 'ordered', value: money(d.replenishmentCents) }, { label: 'revenue that day', value: money(d.revenueCents) }] }))} />
                </ChartFrame>
              </Card>
              <div className="grid-2">
                <Card title="By category">
                  <DataTable caption="Replenishment by category" dense rowKey={(r) => r.category}
                    columns={[
                      { key: 'category', label: 'Category' },
                      { key: 'orders', label: 'Orders', align: 'right', render: (r) => number(r.orders) },
                      { key: 'units', label: 'Units', align: 'right', render: (r) => number(r.units) },
                      { key: 'spendCents', label: 'Spending', align: 'right', render: (r) => money(r.spendCents) },
                    ]} rows={replenishment.byCategory} initialSort={{ key: 'spendCents', dir: 'desc' }}
                    footer={<tr><th scope="row">Total</th><td className="num">{number(replenishment.orders)}</td><td className="num">{number(replenishment.units)}</td><td className="num">{money(replenishment.spendCents)}</td></tr>} />
                </Card>
                <Card title="By trigger, and the cash constraint">
                  <DataTable caption="Replenishment by trigger" dense rowKey={(r) => r.trigger}
                    columns={[
                      { key: 'trigger', label: 'Why the order was placed', sortable: false, render: (r) => EVENT_LABEL[r.trigger] ?? r.trigger },
                      { key: 'orders', label: 'Orders', align: 'right', sortable: false, render: (r) => number(r.orders) },
                      { key: 'spendCents', label: 'Spending', align: 'right', sortable: false, render: (r) => money(r.spendCents) },
                    ]} rows={replenishment.byTrigger} />
                  <dl className="facts" style={{ '--fact-cols': 2 }}>
                    <div><dt>Orders reduced by cash</dt><dd><strong>{replenishment.cash.ordersReducedByCash}</strong></dd></div>
                    <div><dt>Orders skipped by cash</dt><dd><strong>{replenishment.cash.ordersSkippedByCash}</strong></dd></div>
                    <div><dt>Lowest cash after an order</dt><dd>{money(replenishment.cash.minCashAfterOrderCents)}{replenishment.cash.tightestOrder && <> (<a href={runHref(runId, 'order', replenishment.cash.tightestOrder.orderId)}>Day {replenishment.cash.tightestOrder.day}</a>)</>}</dd></div>
                    <div><dt>Largest ordering day</dt><dd>{replenishment.cash.largestOrderingDay ? <><a href={runHref(runId, 'day', replenishment.cash.largestOrderingDay.day)}>Day {replenishment.cash.largestOrderingDay.day}</a>: {money(replenishment.cash.largestOrderingDay.spendCents)}</> : '—'}</dd></div>
                  </dl>
                  <p className="fine">{cashHits === 0 ? 'Cash never constrained replenishment in this run: each day\'s takings exceeded that night\'s orders, so the balance only grew. The rule is still enforced on every order and is exercised in the automated tests and the assurance drill.' : 'See the cash-constraint case above.'}</p>
                </Card>
              </div>
            </Section>

            <Section id="inventory-positions" title="Inventory value through the run" description={inventoryPositions.note}>
              <Card>
                <ChartFrame title="Closing inventory plus stock already paid for, by day" subtitle="A$ at cost. Orders are paid at the close and delivered before the next opening.">
                  <ColumnChart ariaLabel="Closing inventory plus paid stock arriving next morning, each day" height={190} format={moneyCompact} xTick={(d) => `D${d.label}`}
                    onSelect={(d) => navigate(runHref(runId, 'day', d.key))}
                    data={inventoryPositions.daily.map((d) => ({ key: d.day, label: `${d.day}`, value: d.closingPlusInboundCents, color: SERIES.blue, tipTitle: `Day ${d.day}`, tip: [{ label: 'before trading', value: money(d.preTradeCents) }, { label: 'at close', value: money(d.closingCents) }, { label: 'paid, arriving next morning', value: money(d.inboundPaidCents) }, { label: 'products still holding opening stock', value: number(d.openingBatchesHeld) }] }))} />
                </ChartFrame>
              </Card>
              <dl className="facts" style={{ '--fact-cols': 4 }}>
                <div><dt>Opening stock (Day 1, before trading)</dt><dd>{money(performance.totals.openingInventoryCents)}</dd></div>
                <div><dt>Average close, Days {inventoryPositions.settled.fromDay}–{inventoryPositions.settled.toDay}</dt><dd>{money(inventoryPositions.settled.meanClosingCents)}</dd></div>
                <div><dt>Range of closes, same days</dt><dd>{money(inventoryPositions.settled.minClosingCents)} – {money(inventoryPositions.settled.maxClosingCents)}</dd></div>
                <div><dt>Closing stock, Day {closingInventory.day}</dt><dd>{money(closingInventory.valueCents)}</dd></div>
              </dl>
              <p className="fine">The settled level is what this Store Brain chose to hold with perfect next-day supply. It is an observation, not the minimum stock the store needs.</p>
            </Section>

            <Section id="closing" title={`Closing inventory position, end of Day ${closingInventory.day}`} description="No order follows the final day, so low and sold-out lines are reported but not replenished.">
              <DataTable caption="Closing inventory by category" rowKey={(r) => r.category} initialSort={{ key: 'valueCents', dir: 'desc' }}
                columns={[
                  { key: 'category', label: 'Category' },
                  { key: 'products', label: 'Products', align: 'right' },
                  { key: 'units', label: 'Units on hand', align: 'right', render: (r) => number(r.units) },
                  { key: 'valueCents', label: 'Value at cost', align: 'right', render: (r) => money(r.valueCents) },
                  { key: 'productsOut', label: 'At zero', align: 'right' },
                  { key: 'productsLow', label: 'Low', align: 'right' },
                  { key: 'productsSlow', label: 'Slow-flagged', align: 'right' },
                ]} rows={closingInventory.byCategory}
                footer={<tr><th scope="row">Total</th><td className="num">{closingInventory.byCategory.reduce((a, c) => a + c.products, 0)}</td><td className="num">{number(closingInventory.units)}</td><td className="num">{money(closingInventory.valueCents)}</td><td className="num">{closingInventory.productsOut}</td><td className="num">{closingInventory.productsLow}</td><td className="num">{closingInventory.productsSlow}</td></tr>} />
              <p className="fine">{number(closingInventory.datedToExpireNextMorning.units)} unit(s) worth {money(closingInventory.datedToExpireNextMorning.valueCents)} would reach expiry on the morning after the run ends; they are still counted in closing inventory because the horizon stops at Day {closingInventory.day}. The closing value ties to the <a href={runHref(runId, 'assurance')}>inventory reconciliation</a>.</p>
            </Section>
          </>
        );
      }}
    </Async>
  );
}
