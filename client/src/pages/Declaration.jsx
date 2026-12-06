import { useApi } from '../api.js';
import { runHref } from '../router.jsx';
import { Async, Basis, BasisLegend, Callout, Card, DataTable, PageHeader, ScrollTable, Section, Tag } from '../components/ui.jsx';
import { ChartFrame, LineChart, SERIES } from '../components/charts.jsx';
import { hour, moneyRound, number, percent } from '../format.js';

const MATCH_ORDER = ['exact', 'alternative-listing', 'different-variety', 'different-pack', 'promotion', 'per-kg-derived'];
const MATCH_TEXT = { exact: 'exact', 'alternative-listing': 'from an alternative listing in the same row', 'different-variety': 'a different variety', 'different-pack': 'a different pack', promotion: 'promotional prices', 'per-kg-derived': 'derived from per-kg prices' };
const MISSION_ORDER = ['morning', 'lunch', 'snack', 'topup'];
const bandLabel = (b) => (b.from === b.to ? hour(b.from) : `${hour(b.from)}–${String(b.to).padStart(2, '0')}:59`);
const groupList = (groups) => Object.entries(groups).sort((a, b) => b[1] - a[1]).map(([g, w]) => `${g.replace('_', ' ')} ${Math.round(w * 100)}%`).join(' · ');

function Rule({ label, basis, children }) {
  return (
    <div className="rule">
      <div className="rule-head"><h3>{label}</h3>{basis && <Basis kind={basis} />}</div>
      <div className="rule-body">{children}</div>
    </div>
  );
}

export default function Declaration({ runId }) {
  const resource = useApi(`/api/runs/${runId}/declaration`);
  return (
    <Async resource={resource}>
      {({ run, config, products, setup, clarifications }) => {
        const c = config.customer;
        const b = config.brain;
        const hours = Array.from({ length: config.trading.closeHour - config.trading.openHour }, (_, i) => config.trading.openHour + i);
        const expected = (type) => hours.map((h) => ({ x: h, y: config.footfall.hourly[type][h] * c.captureRate.value }));
        const perDay = (type) => expected(type).reduce((a, v) => a + v.y, 0);
        const groups = {};
        for (const p of products) (groups[p.demandGroup] ??= []).push(p);
        return (
          <>
            <PageHeader eyebrow="Model declaration" title="How this simulated store works">
              <p>The assumptions frozen with run <code>{run.runId}</code> (model version {run.modelVersion}, seed {run.seed}). This is a pre-operational prototype: it shows whether the store and its Store Brain behave coherently, not what a real store would earn. Real operating data would be needed to calibrate it.</p>
              <BasisLegend />
            </PageHeader>

            <Section id="boundary" title="1. Client conditions and model boundary">
              <div className="rule-grid">
                <Rule label="Fixed by the client" basis="constraint">
                  <ul>
                    <li>{config.store.location}. {config.store.format}.</li>
                    <li>{config.store.staffing}.</li>
                    <li>{config.constraints.days} consecutive simulated days; replenishment lead time {config.constraints.leadTimeDays} day.</li>
                    <li>Opening inventory at most {moneyRound(config.constraints.inventoryBudgetCents)} (this run uses {moneyRound(setup.openingCostCents)}); operating cash {moneyRound(config.constraints.openingCashCents)} from Day 1. {config.constraints.note}</li>
                    <li>Daily cycle: receive yesterday's order → remove expired stock → customers → closing review and order, paid at once. No order after the final day.</li>
                  </ul>
                </Rule>
                <Rule label="Outside the model" basis="constraint">
                  <p>Rent, fit-out, refrigeration, utilities, insurance, store hardware, staff and corporate overhead are not modelled. <strong>Gross profit here is not net profit</strong>, and cash only moves for sales and replenishment, which is why cash accumulates.</p>
                </Rule>
                <Rule label="Calendar and trading hours" basis="assumption">
                  <p>{config.calendar.note} Day 1 is {config.calendar.startDate}. {Object.entries(config.calendar.publicHolidays).map(([d, n]) => `${n} (${d})`).join(', ')} falls inside the window. {config.trading.note}</p>
                </Rule>
              </div>
            </Section>

            <Section id="customers" title="2. How customer activity is generated" description="Passing footfall is observed; the share who come in is our assumption.">
              <Card>
                <ChartFrame title="Expected customers per hour at full awareness" subtitle={`Sensor passes × ${percent(c.captureRate.value)} capture rate, by day type`}
                  legend={[{ label: `Weekday (≈${Math.round(perDay('weekday'))}/day)`, color: SERIES.blue, line: true }, { label: `Saturday (≈${Math.round(perDay('saturday'))}/day)`, color: SERIES.orange, line: true }, { label: `Sunday / public holiday (≈${Math.round(perDay('sunday'))}/day)`, color: SERIES.aqua, line: true }]}
                  table={<ScrollTable label="Hourly footfall"><table className="mini-table"><thead><tr><th scope="col">Hour</th><th scope="col">Weekday passes</th><th scope="col">Saturday passes</th><th scope="col">Sunday passes</th></tr></thead><tbody>{hours.map((h) => <tr key={h}><th scope="row">{hour(h)}</th><td>{number(config.footfall.hourly.weekday[h])}</td><td>{number(config.footfall.hourly.saturday[h])}</td><td>{number(config.footfall.hourly.sunday[h])}</td></tr>)}</tbody></table></ScrollTable>}>
                  <LineChart ariaLabel="Expected customers per trading hour by day type" xFormat={hour} format={(v) => v.toFixed(0)} yLabel="customers / hour"
                    series={[{ name: 'Weekday', color: SERIES.blue, values: expected('weekday') }, { name: 'Saturday', color: SERIES.orange, values: expected('saturday') }, { name: 'Sunday / holiday', color: SERIES.aqua, values: expected('sunday') }]} />
                </ChartFrame>
              </Card>
              <div className="rule-grid">
                <Rule label="Passing footfall" basis="observed">
                  <p>{config.footfall.sensor}, mean hourly passes for {config.footfall.period}. Mean daily passes: weekday {number(config.footfall.meanDailyPasses.weekday)}, Saturday {number(config.footfall.meanDailyPasses.saturday)}, Sunday {number(config.footfall.meanDailyPasses.sunday)}.</p>
                  <p className="fine">{config.footfall.note}</p>
                </Rule>
                <Rule label="Capture rate" basis="assumption">
                  <p><strong>{percent(c.captureRate.value)}</strong> of passes become store visits in every trading hour. {c.captureRate.note}</p>
                </Rule>
                <Rule label="Arrivals" basis="assumption"><p>{c.arrivals}</p></Rule>
                <Rule label="New-store awareness" basis="assumption"><p>{c.awarenessRamp.note}</p></Rule>
                <Rule label="Day-to-day variation" basis="assumption"><p>{c.dayNoiseSigma.note} Standard deviation {percent(c.dayNoiseSigma.value, 0)} of the day's expected volume.</p></Rule>
              </div>
            </Section>

            <Section id="shopping" title="3. How shopping behaviour and product demand are generated" description="Each customer arrives on one mission. The mission decides basket size and which demand groups are shopped; popularity decides the product.">
              <div className="mission-grid">
                {MISSION_ORDER.map((key) => {
                  const m = c.missions[key];
                  return (
                    <Card key={key} title={m.label} subtitle={<Basis kind="assumption" />}>
                      <p>{m.description}</p>
                      {m.kind === 'slots'
                        ? <ul className="slot-list">{m.slots.map((s) => <li key={s.name}><strong>{s.anchor ? 'Always' : `${Math.round(s.prob * 100)}%`}</strong> a {s.name}: <span className="muted">{groupList(s.groups)}</span></li>)}</ul>
                        : <ul className="slot-list"><li><strong>Items:</strong> {m.base}{m.extraProbs ? ` + one more with ${m.extraProbs.map((p) => `${Math.round(p * 100)}%`).join(', then ')} chance` : ''}{m.poissonMean ? ` + Poisson(${m.poissonMean}), at most ${m.max}` : ''}</li><li><strong>Each item from:</strong> <span className="muted">{groupList(m.groups)}</span></li></ul>}
                    </Card>
                  );
                })}
              </div>
              <div className="grid-2">
                {['weekday', 'weekend'].map((type) => (
                  <Card key={type} title={`Mission mix by time of day: ${type === 'weekday' ? 'weekdays' : 'weekends and public holidays'}`} subtitle={<Basis kind="assumption" />}>
                    <ScrollTable label="Mission mix by time of day"><table className="mini-table">
                      <thead><tr><th scope="col">Hours</th>{MISSION_ORDER.map((k) => <th key={k} scope="col">{c.missions[k].label}</th>)}</tr></thead>
                      <tbody>{c.missionMix[type].map((band) => <tr key={band.from}><th scope="row">{bandLabel(band)}</th>{MISSION_ORDER.map((k) => <td key={k}>{band.mix[k] ? `${Math.round(band.mix[k] * 100)}%` : '–'}</td>)}</tr>)}</tbody>
                    </table></ScrollTable>
                  </Card>
                ))}
              </div>
              <div className="rule-grid">
                <Rule label="Product choice" basis="assumption">
                  <p>Within a demand group a product is chosen in proportion to its popularity weight, so demand is deliberately not uniform. Example: {groups.meal ? groups.meal.slice().sort((x, y) => y.popularity - x.popularity).slice(0, 3).map((p) => `${p.name} (${p.popularity})`).join(', ') : ''} in the lunch range.</p>
                </Rule>
                <Rule label="When a product is unavailable" basis="assumption">
                  <p>{c.unavailable}</p>
                  <p className="fine">Chance of accepting a substitute: {Object.entries(c.substitution).sort((x, y) => y[1] - x[1]).map(([g, p]) => `${g.replace('_', ' ')} ${Math.round(p * 100)}%`).join(' · ')}. Anchored on published shopper-response research (see sources).</p>
                </Rule>
                <Rule label="What is recorded" basis="measured">
                  <p>Every visit creates a customer record. Every completed purchase creates one transaction with its lines and reduces a specific receipt batch. Unmet requests are stored separately as simulation truth: the Store Brain never sees them.</p>
                </Rule>
              </div>
            </Section>

            <Section id="products" title="4. Product world">
              <div className="rule-grid">
                <Rule label="Range" basis="assumption"><p>{setup.productCount} products in {setup.categories.length} categories ({setup.categories.map((x) => `${x.category} ${x.products}`).join(', ')}); {setup.perishableCount} are perishable. Catalogue size was chosen to behave like a small supermarket, not to maximise the count. See <a href={runHref(runId, 'setup')}>Store setup & catalogue</a>.</p></Rule>
                <Rule label="Shelf prices" basis="observed"><p>{setup.observedPriceCount} products take their price from a public listing for a small-format Melbourne CBD store; the other {setup.productCount - setup.observedPriceCount} (including all sandwiches, sushi and salads, which have no public listing) are assumptions set at a comparable level.</p>{setup.priceMatchCounts && <p className="fine">How close the {setup.observedPriceCount} listed prices are: {MATCH_ORDER.filter((k) => setup.priceMatchCounts[k]).map((k) => `${setup.priceMatchCounts[k]} ${MATCH_TEXT[k]}`).join(', ')}. Only the exact matches are the same product and pack at the listed price. The match for each product is on <a href={runHref(runId, 'setup')}>Store setup</a>.</p>}</Rule>
                <Rule label="Supplier cost" basis="assumption"><p>Unit cost = shelf price × (1 − assumed gross margin). Margins are assumed by category (ready-to-eat 45%, drinks 40%, staples such as milk 25%), which gives a blended margin of about 38%. The major chains report 27.4–28.6%, but that is not a like-for-like benchmark: they are full-line supermarkets and Coles measures margin after loss and logistics costs. No public category-level cost data was found.</p></Rule>
                <Rule label="Opening quantities" basis="assumption"><p>{config.openingPlan?.rule}</p></Rule>
              </div>
            </Section>

            <Section id="expiry" title="5. Perishable stock and shelf life">
              <div className="rule-grid">
                <Rule label="Expiry boundary" basis="assumption"><p>{config.expiry.rule}</p><p className="fine">Example: a 2-day sandwich received before opening on Day 10 can be sold on Days 10 and 11 and is removed before opening on Day 12.</p></Rule>
                <Rule label="Batches and picking" basis="assumption"><p>Every delivery is stored as its own receipt batch with a received day and an expiry day. {config.expiry.picking} {config.expiry.openingStock}</p></Rule>
                <Rule label="Date marks" basis="observed"><p>Use-by food cannot legally be sold after its date; best-before food can if still fit; bread under seven days' life may carry a baked-on date (FSANZ).</p><p className="fine">{config.expiry.conservative}</p></Rule>
                <Rule label="Warnings and value" basis="assumption"><p>{config.expiry.nearExpiry} {config.expiry.writeOffValue}</p></Rule>
              </div>
            </Section>

            <Section id="brain" title="6. Store Brain rules" description="A rule-based closing review. It uses only what an unattended store can observe: stock counts, batch dates, completed sales, the hour a product sold out, the calendar and cash.">
              <div className="rule-grid">
                <Rule label="Demand estimate" basis="assumption"><p>Average of the last {b.demandWindowDays} days of sales per product. A day that sold out is scaled up for the trading hours lost (capped at {b.stockoutUpliftCap}×); a day with an empty shelf is ignored. Until {b.demandWindowDays} usable days exist, the pre-opening plan counts as {b.coldStartPriorDays} days of evidence. Tomorrow's forecast is adjusted by a weekday / Saturday / Sunday index the Brain learns for each demand group.</p></Rule>
                <Rule label="Low stock" basis="assumption"><p>Flagged at close when stock saleable tomorrow is below {b.lowStockCoverDays.ambient} days of forecast demand (ambient) or {b.lowStockCoverDays.perishable} day (perishable). Stock that expires tomorrow morning is not counted.</p></Rule>
                <Rule label="Sold out" basis="assumption"><p>Recorded with the hour the last unit sold. Sold-out products are ordered first, using the uplifted demand estimate.</p></Rule>
                <Rule label="Near expiry and expiry" basis="assumption"><p>Before opening, expired batches are removed and written off; stock on its last day is flagged, sold first and excluded from that night's order calculation.</p></Rule>
                <Rule label="Slow movers" basis="assumption"><p>From Day {b.slowMover.fromDay}, an ambient product, or a perishable with a shelf life over seven days, whose stock exceeds {b.slowMover.coverDaysThreshold} days of cover at last week's sales rate (for perishables, the shelf life if shorter) is flagged for range review, and for {b.slowMover.memoryDays} days its reorder target is cut from {b.ambientTargetCoverDays} to {b.slowMoverTargetCoverDays} days of cover.</p></Rule>
                <Rule label="Replenishment quantity" basis="assumption"><p>Ambient lines reorder only when low or sold out, up to {b.ambientTargetCoverDays} days of forecast demand in whole cases. Perishables are topped up daily to cover up to {b.perishableCoverDaysMax} days (never more than shelf life minus one) plus a {percent(b.perishableSafety.shortLife, 0)} buffer (shelf life up to two days) or {percent(b.perishableSafety.longerLife, 0)} (longer), but never more than the forecast demand before the stock expires. For a one-day line that cap is one day of forecast, so the buffer never applies. Perishable orders are rounded to the nearest case (so an order can sit up to half a case above the cap) and ambient orders up; a sold-out or low line with any forecast gets at least one case.</p></Rule>
                <Rule label="Cash constraint" basis="constraint"><p>An order is paid when placed and can never exceed the cash on hand. {b.priority} If cash runs short the order is cut to the whole cases it can afford, or skipped, and the shortfall is recorded.</p></Rule>
                <Rule label="Final day" basis="constraint"><p>{b.finalDay}</p></Rule>
              </div>
            </Section>

            <Section id="limits" title="7. Other assumptions that materially affect the result">
              <Callout tone="warn" title="Read the commercial results with these limits in mind">
                <ul>
                  <li><strong>Customer numbers scale directly with the capture rate</strong>, which is assumed. Revenue, profit and cash scale with it; ratios such as margin, waste rate and stock-out rate are less sensitive.</li>
                  <li><strong>No operating costs are modelled</strong>, so closing cash is not a measure of profitability.</li>
                  <li><strong>Shoppers take the oldest stock first</strong>. Real shoppers often pick the freshest, which would raise waste.</li>
                  <li><strong>Suppliers always deliver in full, next morning</strong>, in case multiples, at a fixed cost. No supply failures, price changes, promotions or markdowns.</li>
                  <li><strong>Demand does not react</strong> to price, to repeated stock-outs or to competitors; a lost sale has no lasting effect on loyalty.</li>
                  <li><strong>Footfall data is from spring</strong> (Sep–Nov 2026) while the simulated calendar is May–July 2027.</li>
                </ul>
              </Callout>
            </Section>

            <Section id="sources" title="8. Evidence and sources" description="What each external source was used for, and where it stops.">
              <DataTable caption="External sources" rowKey={(s) => s.id} dense
                columns={[
                  { key: 'title', label: 'Source', sortable: false, render: (s) => <><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a><span className="cell-sub">{s.publisher} · accessed {s.accessed} · <Tag tone={s.status === 'verified' ? 'observed' : undefined}>{s.status === 'verified' ? 'read directly' : 'secondary source'}</Tag></span></> },
                  { key: 'finding', label: 'What it showed', sortable: false },
                  { key: 'informs', label: 'Decision it informed', sortable: false },
                  { key: 'limitation', label: 'Limitation', sortable: false, render: (s) => <>{s.limitation}{clarifications?.sources?.[s.id] && <span className="clarification"><strong>Clarified {clarifications.clarifiedOn}:</strong> {clarifications.sources[s.id].correction}{clarifications.sources[s.id].url && <> <a href={clarifications.sources[s.id].url} target="_blank" rel="noreferrer">Corrected source</a></>}</span>}</> },
                ]} rows={config.sources} />
              <Callout tone="info" title="Looked for but not found">
                <p>No opened public source supported these, so the related parameters are assumptions:</p>
                <ul>{(config.evidenceGaps ?? []).map((g) => <li key={g}>{g}</li>)}</ul>
              </Callout>
            </Section>

            {clarifications && (
              <Section id="clarifications" title="9. Clarifications added after the run" description={`Added ${clarifications.clarifiedOn}. They state more precisely what the frozen declaration meant. No stored rule, price, cost or result was changed.`}>
                <div className="rule-grid">
                  {clarifications.rules.map((r) => <Rule key={r.rule} label={r.rule}><p>{r.text}</p></Rule>)}
                </div>
                {Object.keys(clarifications.sources ?? {}).length > 0 && <p className="fine">Source corrections for this run are shown in the Limitation column of section 8.</p>}
              </Section>
            )}
          </>
        );
      }}
    </Async>
  );
}
