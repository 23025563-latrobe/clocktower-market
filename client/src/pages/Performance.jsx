import { useState } from 'react';
import { useApi } from '../api.js';
import { navigate, runHref } from '../router.jsx';
import { Async, Callout, Card, DataTable, Kpi, KpiGrid, PageHeader, ScrollTable, Section, TabPanel, Tabs, Tag } from '../components/ui.jsx';
import { BarList, ChartFrame, ColumnChart, DAY_TYPE_COLOR, LineChart, SERIES } from '../components/charts.jsx';
import { DAY_TYPE, dateLabel, decimal, hour, money, moneyCompact, moneyRound, number, percent } from '../format.js';

const productLabel = (p) => `${p.name} ${p.pack}`;

function Narrative({ data }) {
  const { totals, dayTypes, weeks, categories, missions, bestDay, worstDay } = data;
  const fullWeeks = weeks.filter((w) => w.days === 7);
  const first = fullWeeks[0];
  const steady = fullWeeks.slice(2);
  const steadyAvg = steady.reduce((a, w) => a + w.avgRevenueCents, 0) / Math.max(1, steady.length);
  const topCat = categories[0];
  const topProfit = [...categories].sort((a, b) => b.grossProfitCents - a.grossProfitCents)[0];
  const sat = dayTypes.rows.find((r) => r.dayType === 'saturday');
  const sun = dayTypes.rows.find((r) => r.dayType === 'sunday');
  const wk = dayTypes.weekday;
  const lunch = missions.find((m) => m.mission === 'lunch');
  const topup = missions.find((m) => m.mission === 'topup');
  return (
    <Callout tone="summary" title="What happened, in brief">
      <ul>
        <li>The store served <strong>{number(totals.customers)} customers</strong> in {totals.days} days and turned them into {number(totals.transactions)} transactions ({percent(totals.conversionRate)} bought something), for <strong>{moneyRound(totals.revenueCents)}</strong> revenue and <strong>{moneyRound(totals.grossProfitCents)}</strong> gross profit ({percent(totals.grossMargin)}). After {money(totals.writeoffCents)} of expired stock, {moneyRound(totals.grossProfitAfterWriteoffCents)} remains before any operating cost, none of which is modelled.</li>
        {first && <li>Trade built up as assumed: week 1 averaged {moneyRound(first.avgRevenueCents)} a day against {moneyRound(steadyAvg)} from week 3 on. The opening fortnight is a ramp, not the steady state.</li>}
        {wk && sat && sun && <li>Saturday is the busiest day type ({number(Math.round(sat.avgCustomers))} customers, {moneyRound(sat.avgRevenueCents)}) but each visit is worth less than on a weekday ({money(sat.avgTransactionCents)} against {money(wk.avgTransactionCents)}): more snack stops, fewer lunches. Sundays and the public holiday are the quietest ({number(Math.round(sun.avgCustomers))} customers).</li>}
        {lunch && topup && <li>Two missions carry the business: quick lunch brings {percent(lunch.revenueCents / totals.revenueCents, 0)} of revenue from {percent(lunch.share, 0)} of customers, and grocery top-up {percent(topup.revenueCents / totals.revenueCents, 0)} from {percent(topup.share, 0)}.</li>}
        <li>{topCat.category} is the largest category ({percent(topCat.revenueShare, 0)} of revenue){topProfit.category === topCat.category ? ` and the largest profit contributor (${percent(topProfit.profitShare, 0)} of gross profit)` : `; ${topProfit.category} contributes most gross profit (${percent(topProfit.profitShare, 0)})`}. Best day: Day {bestDay.day} ({moneyRound(bestDay.revenueCents)}); weakest: Day {worstDay.day} ({moneyRound(worstDay.revenueCents)}).</li>
      </ul>
    </Callout>
  );
}

export default function Performance({ runId }) {
  const resource = useApi(`/api/runs/${runId}/report`);
  const [productTab, setProductTab] = useState('top');
  const [dailyMetric, setDailyMetric] = useState('customers');
  return (
    <Async resource={resource}>
      {({ run, performance: data }) => {
        const { totals, daily, dayTypes, hourly, missions, categories, products, weeks } = data;
        const byId = new Map(products.map((p) => [p.productId, p]));
        const top = data.topProducts.map((id) => byId.get(id));
        const weak = data.weakProducts.map((id) => byId.get(id));
        const hours = [...new Set(hourly.map((h) => h.hour))].sort((a, b) => a - b);
        const hourlySeries = ['weekday', 'saturday', 'sunday'].map((type) => ({
          name: DAY_TYPE[type], color: DAY_TYPE_COLOR[type],
          values: hours.map((h) => ({ x: h, y: hourly.find((r) => r.dayType === type && r.hour === h)?.avgCustomers ?? 0 })),
        }));
        const metric = {
          customers: { label: 'Customers', get: (d) => d.customers, format: (v) => number(Math.round(v)) },
          revenue: { label: 'Revenue', get: (d) => d.revenueCents, format: moneyCompact },
          profit: { label: 'Gross profit', get: (d) => d.grossProfitCents, format: moneyCompact },
        }[dailyMetric];
        return (
          <>
            <PageHeader eyebrow="60-Day Commercial Report · Part 1" title="Business performance" question="What happened to the business over the 60 days?">
              <p>All figures are aggregated from the transactions, write-offs, orders and cash ledger stored for run <code>{run.runId}</code>. Select any figure marked “Trace” or any chart column to reach the records behind it.</p>
            </PageHeader>

            <Narrative data={data} />

            <Section id="store" title="Store performance" description="The nine headline figures the client asked for.">
              <KpiGrid columns={3}>
                <Kpi label="Total customers" value={number(totals.customers)} note={`${number(totals.walkouts)} left without buying`} href={runHref(runId, 'day', 1)} />
                <Kpi label="Total transactions" value={number(totals.transactions)} note={`${percent(totals.conversionRate)} of visits`} href={runHref(runId, 'day', 1)} />
                <Kpi label="Total units sold" value={number(totals.unitsSold)} note={`${decimal(totals.avgBasketUnits, 2)} per transaction`} />
                <Kpi label="Sales revenue" value={money(totals.revenueCents)} note="sum of all transaction lines" href={runHref(runId, 'assurance')} title="See the revenue reconciliation" />
                <Kpi label="Cost of goods sold" value={money(totals.cogsCents)} note="units sold × purchase cost" />
                <Kpi label="Gross profit" value={money(totals.grossProfitCents)} note={`${percent(totals.grossMargin)} of revenue`} />
                <Kpi tone="warn" label="Expiry / write-off value" value={money(totals.writeoffCents)} note={`${number(totals.writeoffUnits)} units at cost · ${percent(totals.writeoffShareOfRevenue, 2)} of revenue`} href={runHref(runId, 'operations')} />
                <Kpi label="Closing operating cash" value={money(totals.closingCashCents)} note={`${moneyRound(totals.openingCashCents)} + revenue − ${moneyRound(totals.replenishmentSpendCents)} replenishment`} href={runHref(runId, 'assurance')} title="See the cash reconciliation" />
                <Kpi label="Closing inventory value" value={money(totals.closingInventoryCents)} note={`${number(totals.closingInventoryUnits)} units at cost · opened at ${moneyRound(totals.openingInventoryCents)}`} href={runHref(runId, 'operations')} />
              </KpiGrid>
              <p className="fine">Gross profit is before write-offs and excludes every cost outside the model boundary (rent, energy, hardware, staff). Closing cash is high because only replenishment is paid from it, and because ending with less stock than the store opened with turned {moneyRound(totals.openingInventoryCents - totals.closingInventoryCents)} of stock into cash. It is not profit.</p>
            </Section>

            <Section id="shoppers" title="Shopper and basket performance" description="How many people came, when, and what a visit was worth.">
              <KpiGrid columns={4}>
                <Kpi label="Average customers per day" value={decimal(totals.avgCustomersPerDay, 0)} />
                <Kpi label="Average basket size" value={`${decimal(totals.avgBasketUnits, 2)} units`} />
                <Kpi label="Average transaction value" value={money(Math.round(totals.avgTransactionCents))} />
                <Kpi label="Average revenue per day" value={moneyRound(totals.avgRevenuePerDayCents)} />
              </KpiGrid>

              <Card>
                <div className="chart-controls">
                  <Tabs label="Daily measure" panelId="daily-measure-panel" active={dailyMetric} onChange={setDailyMetric} tabs={[{ id: 'customers', label: 'Customers' }, { id: 'revenue', label: 'Revenue' }, { id: 'profit', label: 'Gross profit' }]} />
                </div>
                <TabPanel id="daily-measure-panel" label={`${metric.label} across the 60 days`}>
                <ChartFrame title={`${metric.label} across the 60 days`} subtitle="One column per simulated day, coloured by day type. Select a day to open its Daily Report."
                  legend={Object.entries(DAY_TYPE).map(([key, label]) => ({ label, color: DAY_TYPE_COLOR[key] }))}
                  table={<ScrollTable label="Data table"><table className="mini-table"><thead><tr><th scope="col">Day</th><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Customers</th><th scope="col">Transactions</th><th scope="col">Revenue</th><th scope="col">Gross profit</th></tr></thead><tbody>{daily.map((d) => <tr key={d.day}><th scope="row"><a href={runHref(runId, 'day', d.day)}>Day {d.day}</a></th><td>{d.weekday.slice(0, 3)} {dateLabel(d.date)}</td><td>{d.holidayName ?? DAY_TYPE[d.dayType]}</td><td>{number(d.customers)}</td><td>{number(d.transactions)}</td><td>{money(d.revenueCents)}</td><td>{money(d.grossProfitCents)}</td></tr>)}</tbody></table></ScrollTable>}>
                  <ColumnChart ariaLabel={`${metric.label} for each simulated day`} height={240} format={metric.format} xTick={(d) => `D${d.label}`}
                    onSelect={(d) => navigate(runHref(runId, 'day', d.key))}
                    data={daily.map((d) => ({
                      key: d.day, label: `${d.day}`, value: metric.get(d), color: DAY_TYPE_COLOR[d.dayType],
                      tipTitle: `Day ${d.day} · ${d.weekday.slice(0, 3)} ${dateLabel(d.date)}${d.holidayName ? ` · ${d.holidayName}` : ''}`,
                      tip: [{ label: 'customers', value: number(d.customers) }, { label: 'revenue', value: money(d.revenueCents) }, { label: 'gross profit', value: money(d.grossProfitCents) }],
                    }))} />
                </ChartFrame>
                </TabPanel>
              </Card>

              <div className="grid-2">
                <Card title="Weekday / weekend comparison" subtitle="Daily averages by day type">
                  <DataTable caption="Weekday and weekend comparison" rowKey={(r) => r.dayType} dense
                    columns={[
                      { key: 'label', label: 'Day type', sortable: false, render: (r) => <><span className="legend-key inline" style={{ background: DAY_TYPE_COLOR[r.dayType] ?? 'var(--ink-3)' }} aria-hidden="true" />{r.label}</> },
                      { key: 'days', label: 'Days', align: 'right', sortable: false },
                      { key: 'avgCustomers', label: 'Customers / day', align: 'right', sortable: false, render: (r) => decimal(r.avgCustomers, 0) },
                      { key: 'avgRevenueCents', label: 'Revenue / day', align: 'right', sortable: false, render: (r) => moneyRound(r.avgRevenueCents) },
                      { key: 'avgBasketUnits', label: 'Basket (units)', align: 'right', sortable: false, render: (r) => decimal(r.avgBasketUnits, 2) },
                      { key: 'avgTransactionCents', label: 'Transaction value', align: 'right', sortable: false, render: (r) => money(Math.round(r.avgTransactionCents)) },
                    ]} rows={[...dayTypes.rows, dayTypes.weekend]} />
                  {dayTypes.weekend.holidays.length > 0 && <p className="fine">{dayTypes.weekend.holidays.map((h) => <span key={h.day}><a href={runHref(runId, 'day', h.day)}>Day {h.day}</a> is {h.name}, a public holiday trading on the Sunday pattern. </span>)}</p>}
                </Card>
                <Card>
                  <ChartFrame title="Customer activity by hour" subtitle="Average customers per trading hour, by day type"
                    legend={hourlySeries.map((s) => ({ label: s.name, color: s.color, line: true }))}
                    table={<ScrollTable label="Data table"><table className="mini-table"><thead><tr><th scope="col">Hour</th>{hourlySeries.map((s) => <th key={s.name} scope="col">{s.name}</th>)}</tr></thead><tbody>{hours.map((h, i) => <tr key={h}><th scope="row">{hour(h)}</th>{hourlySeries.map((s) => <td key={s.name}>{decimal(s.values[i].y)}</td>)}</tr>)}</tbody></table></ScrollTable>}>
                    <LineChart ariaLabel="Average customers per hour by day type" series={hourlySeries} xFormat={hour} format={(v) => decimal(v, 0)} height={230} yLabel="customers / hour" />
                  </ChartFrame>
                </Card>
              </div>

              <div className="grid-2">
                <Card title="Shopping missions" subtitle="Who came in, and what each mission was worth">
                  <DataTable caption="Performance by shopping mission" rowKey={(r) => r.mission} dense
                    columns={[
                      { key: 'label', label: 'Mission' },
                      { key: 'customers', label: 'Customers', align: 'right', render: (r) => <>{number(r.customers)}<span className="cell-sub">{percent(r.share, 0)}</span></> },
                      { key: 'avgBasketUnits', label: 'Basket', align: 'right', render: (r) => decimal(r.avgBasketUnits, 2) },
                      { key: 'avgTransactionCents', label: 'Transaction', align: 'right', render: (r) => money(Math.round(r.avgTransactionCents)) },
                      { key: 'revenueCents', label: 'Revenue', align: 'right', render: (r) => <>{moneyRound(r.revenueCents)}<span className="cell-sub">{percent(r.revenueCents / totals.revenueCents, 0)}</span></> },
                      { key: 'walkouts', label: 'Left empty-handed', align: 'right' },
                    ]} rows={missions} initialSort={{ key: 'revenueCents', dir: 'desc' }} />
                </Card>
                <Card title="Week by week" subtitle="Average per day; the final period is a part week">
                  <DataTable caption="Weekly averages" rowKey={(r) => r.week} dense
                    columns={[
                      { key: 'week', label: 'Week', sortable: false, render: (w) => <a href={runHref(runId, 'day', w.fromDay)}>Days {w.fromDay}–{w.toDay}</a> },
                      { key: 'avgCustomers', label: 'Customers / day', align: 'right', sortable: false, render: (w) => decimal(w.avgCustomers, 0) },
                      { key: 'avgRevenueCents', label: 'Revenue / day', align: 'right', sortable: false, render: (w) => moneyRound(w.avgRevenueCents) },
                      { key: 'writeoffCents', label: 'Write-offs', align: 'right', sortable: false, render: (w) => money(w.writeoffCents) },
                      { key: 'stockouts', label: 'Stock-outs', align: 'right', sortable: false },
                    ]} rows={weeks} />
                </Card>
              </div>
            </Section>

            <Section id="categories" title="Category performance" description="Units, revenue and gross profit by category.">
              <div className="grid-2">
                <Card>
                  <ChartFrame title="Revenue by category" subtitle="A$ over 60 days">
                    <BarList rows={categories.map((c) => ({ key: c.category, label: c.category, sub: `${number(c.units)} units · ${percent(c.revenueShare, 0)} of revenue`, value: c.revenueCents }))} format={moneyRound} labelHeader="Category" valueLabel="Revenue" />
                  </ChartFrame>
                </Card>
                <Card>
                  <ChartFrame title="Gross profit by category" subtitle="A$ over 60 days, before write-offs">
                    <BarList color={SERIES.aqua} rows={[...categories].sort((a, b) => b.grossProfitCents - a.grossProfitCents).map((c) => ({ key: c.category, label: c.category, sub: `${percent(c.grossMargin, 0)} margin · ${percent(c.profitShare, 0)} of gross profit`, value: c.grossProfitCents }))} format={moneyRound} labelHeader="Category" valueLabel="Gross profit" />
                  </ChartFrame>
                </Card>
              </div>
              <DataTable caption="Category performance" rowKey={(r) => r.category} initialSort={{ key: 'revenueCents', dir: 'desc' }}
                columns={[
                  { key: 'category', label: 'Category' },
                  { key: 'products', label: 'Products', align: 'right' },
                  { key: 'units', label: 'Units sold', align: 'right', render: (c) => number(c.units) },
                  { key: 'revenueCents', label: 'Revenue', align: 'right', render: (c) => money(c.revenueCents) },
                  { key: 'grossProfitCents', label: 'Gross profit', align: 'right', render: (c) => money(c.grossProfitCents) },
                  { key: 'grossMargin', label: 'Margin', align: 'right', render: (c) => percent(c.grossMargin) },
                  { key: 'writeoffCents', label: 'Write-offs', align: 'right', render: (c) => money(c.writeoffCents) },
                  { key: 'grossProfitAfterWriteoffCents', label: 'Profit after write-offs', align: 'right', render: (c) => money(c.grossProfitAfterWriteoffCents) },
                ]} rows={categories}
                footer={<tr><th scope="row">Total</th><td className="num">{products.length}</td><td className="num">{number(totals.unitsSold)}</td><td className="num">{money(totals.revenueCents)}</td><td className="num">{money(totals.grossProfitCents)}</td><td className="num">{percent(totals.grossMargin)}</td><td className="num">{money(totals.writeoffCents)}</td><td className="num">{money(totals.grossProfitAfterWriteoffCents)}</td></tr>} />
            </Section>

            <Section id="products" title="Product performance" description="Best sellers, and the weak or slow sellers. Select a product for its stock ledger.">
              <Tabs label="Product list" panelId="product-list-panel" active={productTab} onChange={setProductTab} tabs={[{ id: 'top', label: 'Top sellers by revenue', count: top.length }, { id: 'weak', label: 'Weak or slow sellers', count: weak.length }, { id: 'all', label: 'All products', count: products.length }]} />
              <TabPanel id="product-list-panel" label="Product performance">
              {productTab === 'weak' && <p className="fine">Ranked by fewest units sold per day. “Against plan” compares actual sales with the pre-opening estimate; “Closing cover” is closing stock divided by the last 14 days' sales rate.</p>}
              <DataTable caption="Product performance" rowKey={(p) => p.productId} maxHeight={productTab === 'all' ? '640px' : undefined}
                initialSort={productTab === 'weak' ? { key: 'unitsPerDay', dir: 'asc' } : { key: 'revenueCents', dir: 'desc' }} key={productTab}
                columns={[
                  { key: 'name', label: 'Product', render: (p) => <><a href={runHref(runId, 'product', p.productId)}><strong>{productLabel(p)}</strong></a><span className="cell-sub">{p.productId} · {p.category}{p.slowMoverDays > 0 && <> · <Tag tone="warn">slow-flagged {p.slowMoverDays} d</Tag></>}</span></> },
                  { key: 'units', label: 'Units', align: 'right', render: (p) => number(p.units) },
                  { key: 'unitsPerDay', label: 'Per day', align: 'right', render: (p) => decimal(p.unitsPerDay) },
                  { key: 'planRatio', label: 'Against plan', align: 'right', render: (p) => (p.planRatio === null ? '—' : percent(p.planRatio, 0)) },
                  { key: 'revenueCents', label: 'Revenue', align: 'right', render: (p) => money(p.revenueCents) },
                  { key: 'grossProfitCents', label: 'Gross profit', align: 'right', render: (p) => money(p.grossProfitCents) },
                  { key: 'stockoutDays', label: 'Stock-out days', align: 'right' },
                  { key: 'writeoffCents', label: 'Written off', align: 'right', render: (p) => (p.expiredUnits ? <>{money(p.writeoffCents)}<span className="cell-sub">{p.expiredUnits} units</span></> : '—') },
                  { key: 'closingCoverDays', label: 'Closing cover', align: 'right', sortValue: (p) => p.closingCoverDays ?? 9999, render: (p) => (p.closingCoverDays === null ? (p.closingQty > 0 ? 'no recent sales' : '0 d') : `${decimal(p.closingCoverDays)} d`) },
                ]} rows={productTab === 'top' ? top : productTab === 'weak' ? weak : products} />
              </TabPanel>
            </Section>
          </>
        );
      }}
    </Async>
  );
}
