import { useApi } from '../api.js';
import { navigate, runHref } from '../router.jsx';
import { Async, Card, Kpi, KpiGrid, PageHeader, Section, Status, Facts } from '../components/ui.jsx';
import { ChartFrame, ColumnChart, DAY_TYPE_COLOR } from '../components/charts.jsx';
import { DAY_TYPE, dateLabel, dateTime, money, moneyCompact, moneyRound, number, percent } from '../format.js';

export default function Overview({ runId, submittedRunId }) {
  const summary = useApi(`/api/runs/${runId}`);
  const days = useApi(`/api/runs/${runId}/days`);
  const findings = useApi(`/api/runs/${runId}/findings`);
  const isSubmitted = runId === submittedRunId;
  return (
    <Async resource={summary}>
      {({ run, totals, assurance, attention }) => (
        <>
          <PageHeader eyebrow={isSubmitted ? 'Submitted Run · 60-day handover' : 'Verification run'} title="Store overview"
            actions={<Status tone={assurance.status === 'PASS' ? 'pass' : 'fail'}>Assurance {assurance.status} · {assurance.checksRun - assurance.checksFailed}/{assurance.checksRun} checks</Status>}>
            <p>Clocktower Market is a simulated unattended supermarket near Melbourne Town Hall. This run operated the store for {run.days} consecutive days from {dateLabel(run.startDate)}. Every figure below is computed from the stored history of run <code>{run.runId}</code>.</p>
          </PageHeader>

          <KpiGrid columns={4}>
            <Kpi label="Sales revenue" value={moneyRound(totals.revenueCents)} note={`${moneyRound(totals.avgRevenuePerDayCents)} a day`} href={runHref(runId, 'performance')} />
            <Kpi label="Gross profit" value={moneyRound(totals.grossProfitCents)} note={`${percent(totals.grossMargin)} margin before write-offs`} href={runHref(runId, 'performance')} />
            <Kpi label="Customers" value={number(totals.customers)} note={`${number(Math.round(totals.avgCustomersPerDay))} a day · ${number(totals.transactions)} transactions`} href={runHref(runId, 'performance')} />
            <Kpi label="Closing operating cash" value={moneyRound(totals.closingCashCents)} note={`from ${moneyRound(totals.openingCashCents)} opening cash`} href={runHref(runId, 'assurance')} />
          </KpiGrid>

          <Section id="needs-attention" title="What needs the manager's attention" description="Business outcomes recorded in this run. They are not data errors: each links to the evidence and to what the Store Brain did.">
            <KpiGrid columns={4}>
              <Kpi tone="warn" label="Stock-out events" value={number(attention.stockoutEvents)} note={`about ${moneyRound(attention.lostRetailCents)} of requests not met`} href={`${runHref(runId, 'operations')}`} />
              <Kpi tone="warn" label="Expired and written off" value={money(attention.writeoffCents)} note={`${percent(totals.writeoffShareOfRevenue, 2)} of revenue, at cost`} href={runHref(runId, 'operations')} />
              <Kpi label="Slow-moving products flagged" value={number(attention.slowMoverProducts)} note="stock high relative to sales" href={runHref(runId, 'operations')} />
              <Kpi label="Orders limited by cash" value={number(attention.cashConstrainedOrders)} note="replenishment requests cut or skipped" href={runHref(runId, 'operations')} />
            </KpiGrid>
          </Section>

          {findings.data?.commentary && (
            <Section id="findings" title="Three things to act on" description="The written findings for this run. Each opens the full reasoning and evidence in Part 3.">
              <div className="finding-index">
                {findings.data.commentary.findings.map((f, i) => <a key={f.id} href={runHref(runId, 'findings')}><span>{i + 1}</span>{f.title}</a>)}
              </div>
            </Section>
          )}

          <Section id="trading" title="Sixty days of trading" description="Daily revenue. Select a day to open its Daily Report.">
            <Async resource={days}>
              {(data) => (
                <Card>
                  <ChartFrame title="Revenue by day" subtitle="A$ per day, coloured by day type"
                    legend={Object.entries(DAY_TYPE).map(([key, label]) => ({ label, color: DAY_TYPE_COLOR[key] }))}>
                    <ColumnChart ariaLabel="Daily revenue for each simulated day" height={230}
                      data={data.days.map((d) => ({
                        key: d.day, label: `${d.day}`, value: d.revenueCents, color: DAY_TYPE_COLOR[d.dayType],
                        tipTitle: `Day ${d.day} · ${d.weekday.slice(0, 3)} ${dateLabel(d.date)}${d.holidayName ? ` · ${d.holidayName}` : ''}`,
                        tip: [{ label: 'revenue', value: money(d.revenueCents) }, { label: 'customers', value: number(d.customers) }, { label: 'stock-outs', value: number(d.stockouts) }],
                      }))}
                      format={moneyCompact} onSelect={(d) => navigate(runHref(runId, 'day', d.key))} xTick={(d) => `D${d.label}`} />
                  </ChartFrame>
                </Card>
              )}
            </Async>
          </Section>

          <Section id="handover" title="Where to look" description="The client's four acceptance questions, plus the audit trail behind them.">
            <div className="link-grid">
              {[
                ['performance', 'Part 1', 'Business performance', 'What happened to the business over the 60 days?'],
                ['operations', 'Part 2', 'Inventory & autonomous operations', 'What problems occurred and what did the Store Brain do?'],
                ['findings', 'Part 3', 'Diagnosis & recommendations', 'What should the client consider next?'],
                ['assurance', 'Part 4', 'Commercial assurance', 'Can the client trust the report?'],
              ].map(([page, part, title, question]) => (
                <a key={page} className="link-card" href={runHref(runId, page)}>
                  <span className="link-card-part">{part}</span>
                  <strong>{title}</strong>
                  <span>{question}</span>
                </a>
              ))}
            </div>
            <Card title="Run record" className="run-record">
              <Facts columns={3} items={[
                { label: 'Run ID', value: <code>{run.runId}</code> },
                { label: 'Status', value: isSubmitted ? 'Submitted Run (read-only archive)' : 'Verification run (workspace database)' },
                { label: 'Model version', value: run.modelVersion },
                { label: 'Simulated period', value: `${run.days} days from ${dateLabel(run.startDate)}` },
                { label: 'Created', value: dateTime(run.createdAt) },
                { label: 'Simulation time', value: `${(run.durationMs / 1000).toFixed(2)} s on the machine that ran it` },
                { label: 'Random seed', value: run.seed },
                { label: 'Opening inventory', value: `${money(totals.openingInventoryCents)} of ${moneyRound(totals.inventoryBudgetCents)} budget` },
                { label: 'Closing inventory', value: `${money(totals.closingInventoryCents)} at cost` },
              ]} />
              <p className="card-links"><a href={runHref(runId, 'setup')}>Store setup & catalogue</a><a href={runHref(runId, 'declaration')}>Model declaration</a><a href={runHref(runId, 'day', 1)}>Daily reports, Days 1–{run.days}</a></p>
            </Card>
          </Section>
        </>
      )}
    </Async>
  );
}
