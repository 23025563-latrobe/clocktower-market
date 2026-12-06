import { useState } from 'react';
import { useApi } from '../api.js';
import { runHref } from '../router.jsx';
import { Async, Basis, Callout, Card, DataTable, Kpi, KpiGrid, PageHeader, Section, Tag } from '../components/ui.jsx';
import { SegmentedBar } from '../components/charts.jsx';
import { DATE_MARK, decimal, money, moneyRound, number, percent } from '../format.js';

const MATCH_LABEL = {
  exact: 'exact match', 'alternative-listing': 'alternative listing', 'different-variety': 'different variety',
  'different-pack': 'different pack', promotion: 'promotional price', 'per-kg-derived': 'from per-kg price',
};

export default function Setup({ runId }) {
  const resource = useApi(`/api/runs/${runId}/declaration`);
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  return (
    <Async resource={resource}>
      {({ run, config, products, setup }) => {
        const filtered = products.filter((p) => (category === 'all' || p.category === category)
          && (!query || `${p.name} ${p.productId} ${p.pack}`.toLowerCase().includes(query.toLowerCase())));
        return (
          <>
            <PageHeader eyebrow="Store setup" title="Opening position & product catalogue">
              <p>The configuration frozen when run <code>{run.runId}</code> started. Opening quantities are a starting plan; stock on any later day follows only from sales, deliveries and expiry, and is shown in the <a href={runHref(runId, 'day', 1)}>Daily Reports</a>.</p>
            </PageHeader>

            <Section id="funding" title="Two separate pots of money" description="The client provides an inventory budget and operating cash. They are not interchangeable.">
              <div className="grid-2">
                <Card title="Opening inventory budget" subtitle={<Basis kind="constraint" />}>
                  <SegmentedBar ariaLabel="Opening inventory budget" parts={[
                    { label: 'Opening inventory at purchase cost', value: setup.openingCostCents, display: moneyRound(setup.openingCostCents), color: 'var(--brand)' },
                    { label: 'Unused budget', value: setup.unusedBudgetCents, display: moneyRound(setup.unusedBudgetCents), color: 'var(--track)', ink: 'var(--ink-1)' },
                  ]} />
                  <p className="fine">Σ (unit purchase cost × opening quantity) = <strong>{money(setup.openingCostCents)}</strong>, {setup.withinBudget ? 'within' : 'ABOVE'} the {moneyRound(setup.inventoryBudgetCents)} maximum. The unused {money(setup.unusedBudgetCents)} is not spent and does <strong>not</strong> become operating cash.</p>
                </Card>
                <Card title="Operating cash" subtitle={<Basis kind="constraint" />}>
                  <p className="big-figure">{moneyRound(setup.openingCashCents)}</p>
                  <p className="fine">Available from Day 1 for replenishment only. Opening inventory is not paid for from this cash. From then on: closing cash = opening cash + sales revenue − replenishment spending, checked in <a href={runHref(runId, 'assurance')}>Commercial Assurance</a>.</p>
                </Card>
              </div>
              <KpiGrid columns={4}>
                <Kpi label="Products" value={number(setup.productCount)} note={`${setup.categories.length} categories`} />
                <Kpi label="Perishable lines" value={number(setup.perishableCount)} note="tracked by receipt batch" />
                <Kpi label="Opening units" value={number(setup.openingUnits)} note="across all products" />
                <Kpi label="Prices from a public listing" value={`${setup.observedPriceCount} of ${setup.productCount}`} note="the rest are labelled assumptions" />
              </KpiGrid>
            </Section>

            <Section id="opening-rule" title="How opening quantities were set" description="Explainable quantities, not a budget to be used up.">
              <Callout tone="info" title="Opening rule">
                <p>{config.openingPlan?.rule} <Basis kind="assumption" /></p>
                <p className="fine">The planner is assumed to know roughly how much of each <em>kind</em> of product a store here sells, but not which individual products local shoppers prefer. Best-sellers therefore open under-stocked and tail lines over-stocked; the Store Brain corrects this from observed sales.</p>
              </Callout>
              <DataTable caption="Opening inventory by category" rowKey={(r) => r.category} initialSort={{ key: 'openingCostCents', dir: 'desc' }}
                columns={[
                  { key: 'category', label: 'Category' },
                  { key: 'products', label: 'Products', align: 'right' },
                  { key: 'perishable', label: 'Perishable', align: 'right' },
                  { key: 'openingUnits', label: 'Opening units', align: 'right', render: (r) => number(r.openingUnits) },
                  { key: 'openingCostCents', label: 'At purchase cost', align: 'right', render: (r) => money(r.openingCostCents) },
                  { key: 'share', label: 'Share of opening cost', align: 'right', sortValue: (r) => r.openingCostCents, render: (r) => percent(r.openingCostCents / setup.openingCostCents) },
                  { key: 'openingRetailCents', label: 'At shelf price', align: 'right', render: (r) => money(r.openingRetailCents) },
                ]} rows={setup.categories}
                footer={<tr><th scope="row">Total</th><td className="num">{setup.productCount}</td><td className="num">{setup.perishableCount}</td><td className="num">{number(setup.openingUnits)}</td><td className="num">{money(setup.openingCostCents)}</td><td className="num">100.0%</td><td className="num">{money(setup.categories.reduce((a, c) => a + c.openingRetailCents, 0))}</td></tr>} />
            </Section>

            <Section id="catalogue" title="Product catalogue" description="Frozen for this run. Select a product to see its stock ledger, batches and orders.">
              <div className="filters" role="search">
                <label>Category
                  <select value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="all">All categories ({products.length})</option>
                    {setup.categories.map((c) => <option key={c.category} value={c.category}>{c.category} ({c.products})</option>)}
                  </select>
                </label>
                <label>Search
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or product ID" />
                </label>
                <span className="filters-count" aria-live="polite">{filtered.length} product{filtered.length === 1 ? '' : 's'}</span>
              </div>
              <DataTable caption="Product catalogue" rowKey={(r) => r.productId} maxHeight="640px" empty="No products match these filters."
                columns={[
                  { key: 'productId', label: 'ID', render: (p) => <a href={runHref(runId, 'product', p.productId)}><code>{p.productId}</code></a> },
                  { key: 'name', label: 'Product', render: (p) => <><strong>{p.name}</strong><span className="cell-sub">{p.pack} · {p.category}</span></> },
                  { key: 'costCents', label: 'Unit cost', align: 'right', render: (p) => money(p.costCents) },
                  { key: 'priceCents', label: 'Shelf price', align: 'right', render: (p) => <>{money(p.priceCents)}<span className="cell-sub">{p.priceBasis.startsWith('observed') ? <Tag tone="observed">{p.priceBasis}</Tag> : <Tag>assumed</Tag>}</span>{p.priceProvenance && p.priceProvenance.match !== 'assumption' && <span className="cell-sub" title={p.priceProvenance.source}>{MATCH_LABEL[p.priceProvenance.match] ?? p.priceProvenance.match}</span>}</> },
                  { key: 'marginPct', label: 'Margin', align: 'right', render: (p) => percent(p.marginPct, 0) },
                  { key: 'shelfLifeDays', label: 'Shelf life', align: 'right', sortValue: (p) => p.shelfLifeDays ?? 9999, render: (p) => (p.perishable ? <>{p.shelfLifeDays} d<span className="cell-sub">{DATE_MARK[p.dateMark]}</span></> : <span className="muted">Not perishable<span className="cell-sub">{DATE_MARK[p.dateMark]}</span></span>) },
                  { key: 'plannedDailyUnits', label: 'Planned / day', align: 'right', render: (p) => decimal(p.plannedDailyUnits) },
                  { key: 'openingQty', label: 'Opening qty', align: 'right', render: (p) => <>{number(p.openingQty)}<span className="cell-sub">cases of {p.casePack}</span></> },
                  { key: 'openingCostCents', label: 'Opening cost', align: 'right', render: (p) => money(p.openingCostCents) },
                ]} rows={filtered} initialSort={{ key: 'productId', dir: 'asc' }} />
              <p className="fine">Shelf prices marked “observed #n” come from row n of a public IGA Shop Online listing for a small CBD store, retrieved 29 Nov 2026. The second line says how closely the price matches that row (exact, alternative listing, different variety, different pack, promotional or per-kg); this clarification was added on 5 Dec 2026 and changes no stored price. Supplier cost is always an assumption: shelf price × (1 − assumed gross margin). Sources and limits are in the <a href={runHref(runId, 'declaration')}>Model Declaration</a>.</p>
            </Section>
          </>
        );
      }}
    </Async>
  );
}
