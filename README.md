# Clocktower Market

**Autonomous Supermarket Simulation, Intelligent Operations and Commercial Assurance**<br>
Cloud-Based Web Application — Assignment 4<br>
**Ruixin Huang · La Trobe University Student ID: 23025563**

Clocktower Market is a fictional small supermarket on Swanston Street, near Melbourne Town Hall, with no staff on site. The application opens the store within the client's two budgets and then runs it for 60 simulated trading days. Customers arrive and shop, stock sells or expires, and each night a rule-based Store Brain reviews every product and reorders what the available cash allows. Every sale, stock movement, order, payment and decision is stored in SQLite. The website then reports what happened, what the Store Brain did and what management should consider next, and checks that the figures reconcile with the stored history.

**Submitted Run:** `RUN-20261129-084028-3PIZ`, which opens automatically when the application starts.

## Design approach and market research

The brief places the store in the Melbourne CBD, so I wanted demand to come from that location rather than from a generic curve. Customer arrivals follow hourly counts from the City of Melbourne pedestrian sensor at Town Hall (West), averaged over twelve weeks of published data. The share of passers-by who walk in (1.2%) is my assumption, because no verified public figure could be found. A city footpath carries very different people across the day, so I split shoppers into four missions: morning grab-and-go, quick lunch, drink or snack stop, and grocery top-up. Each mission has its own basket size and product groups.

I did the pricing research.The catalogue uses a public online listing for a small IGA store on Exhibition Street. Only 14 of the 30 listed prices are exact matches. The other 16 come from comparable products, a different pack, a promotion or a per-kilogram price, and each is labelled that way in the app. The remaining 46 prices and all supplier costs are assumptions.

Opening stock follows a cover rule rather than the budget, which is why only A$17,007.88 of the A$40,000 allowance was used. Short-life food needed its own ordering rules: in the Submitted Run, the two one-day sushi lines either sold out or were written off on all 120 of their product-days. I kept the detailed records behind each figure so that results like these can be traced and checked, not just reported. The simulation is a prototype, not a forecast for a real store.

## Video demonstration

A recorded demonstration of Clocktower Market is available through Google Drive:

[**Watch the Clocktower Market video demonstration**](https://drive.google.com/file/d/1FgiQL2unvbQW99Tmt3s_jsdBtyXuyKDX/view?usp=sharing)

The video is a handover to the client's Project Manager. It introduces the store model and the Store Brain, shows the opening budgets and product data, and identifies the Submitted Run. It then covers the four parts of the 60-Day Commercial Report with most time on the three findings. Finally it opens a Daily Report, follows one Store Brain decision to its evidence, traces a reported figure to individual transactions, shows the assurance checks and explains how AI was used.


## Install and run locally

Node.js **24 or later** and npm are required for run. The application uses Node's built-in `node:sqlite` module, so no database server, account, API key or internet connection is needed once the dependencies are installed. It was tested with **Node.js 25.6.1 and npm 11.9.0** on macOS; other versions have not been verified.

1. Extract the submitted ZIP into an empty folder and open a terminal in that folder. The project files are at the top level of the archive.
2. Install the dependencies and start the application:

   ```bash
   npm ci
   npm run dev
   ```

3. Open **http://127.0.0.1:5173**. The Submitted Run opens automatically. `npm run dev` starts the Express API on port 3002 and the Vite web server on port 5173; press Ctrl+C to stop both.

The source code is also available on GitHub: [Clocktower Market GitHub repository](https://github.com/23025563-latrobe/clocktower-market.git). A Git checkout is not needed to run the submitted ZIP.

**Production build.** `npm run build` builds the React app into `dist/`. `npm start` then serves the built app and the API together at http://127.0.0.1:3002.

**If a port is busy.** The web server stops with an error rather than moving to another port. Choose a free pair instead:

```bash
PORT=3102 WEB_PORT=5273 npm run dev     # then open http://127.0.0.1:5273
PORT=3102 npm start                     # production build at http://127.0.0.1:3102
```

**Tests.** `npm test` runs the 53 automated tests, one file at a time, usually in under a minute. They use in-memory or temporary databases and never write to the submitted database.

**Environment variables.** None are required. These optional overrides take paths relative to the project root:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3002` | Express API port, and the address of the production build |
| `WEB_PORT` | `5173` | Vite development server port |
| `SUBMITTED_DB` | `submission/submitted-run.sqlite` | Submitted Run database, opened read-only |
| `COMMENTARY_DB` | `submission/commentary.sqlite` | Later versions of the written findings, opened read-only |
| `DATABASE_PATH` | `data/workspace.sqlite` | Database for runs created in the application |

**Troubleshooting.**

| Symptom | Likely cause and fix |
| --- | --- |
| `Port 5173 is already in use` | Another program holds the port. Use the alternative-port command above. |
| "Unable to connect to the store database" | The API is not running or is on another port. Check the terminal, then press **Try again**. |
| `No such built-in module: node:sqlite` | Node.js is older than version 24. Install a current release. |
| `npm start` serves only the API | The React build is missing. Run `npm run build` first. |

### Finding the Submitted Run and reports

The sidebar shows the selected run on every page, and the bold labels below match it.

| What to inspect | Where in the application |
| --- | --- |
| Submitted Run and Run ID | Sidebar on every page; **Overview** → "Run record"; **Runs & new simulation** |
| Setup, budgets and product data | **Store setup & catalogue** |
| Model Declaration | **Model declaration** |
| 60-Day Commercial Report | **1 Business performance**, **2 Inventory & operations**, **3 Diagnosis & recommendations** |
| Commercial Assurance | **4 Commercial assurance** |
| Daily Reports, Days 1–60 | **Daily reports**, or select a day in any daily chart |
| Product, transaction, order and Store Brain records | Any linked item in a report. Tiles marked "Trace →" open the evidence behind them; "Show ↓" moves to the records further down the page. |

To trace a figure end to end, open **1 Business performance** and select a day in the daily chart. The Daily Report shows that day's revenue, **Transactions** lists every sale behind it, and each transaction shows the stock batches its units came from.

## Application screenshots

These figures were captured from the running application with the Submitted Run selected.

### Store overview

*Figure 1 — The handover view of the Submitted Run: headline revenue and gross profit, the four conditions that need the manager's attention, and the three findings to act on.*

![Store overview for RUN-20261129-084028-3PIZ showing A$243,831 revenue, A$92,760 gross profit, 23,465 customers, the assurance PASS badge and the three findings](evidence/screenshots/01-overview.png)

### Store setup and catalogue

*Figure 2 — The inventory budget and operating cash are kept as separate pots. A$17,007.88 of opening stock sits within the A$40,000 allowance, and the unused A$22,992.12 never becomes cash.*

![Store setup showing the opening inventory budget bar, A$15,000 operating cash, catalogue totals and the opening-quantity rule](evidence/screenshots/02-store-setup.png)

### Model declaration

*Figure 3 — Each Store Brain rule is stated with its basis, so a reader can tell the client's constraints from my modelling assumptions.*

![Model declaration section 6 listing the Store Brain rules, each labelled as our assumption or a client constraint](evidence/screenshots/03-model-declaration.png)

### Business performance

*Figure 4 — Part 1 of the report: the nine headline figures, and daily customer numbers showing the opening ramp and the Saturday peaks. The note under the figures explains why closing cash is not profit.*

![Business performance figures and a 60-day customer chart coloured by weekday, Saturday and Sunday or holiday](evidence/screenshots/04-business-performance.png)

### Inventory and operations

*Figure 5 — Part 2: the six inventory-health measures. The figure of zero orders limited by cash is shown rather than omitted.*

![Inventory and operations summary with 170 stock-out events, 670 low-stock events, 581 units written off, 5 slow movers, 47,270 units replenished and closing inventory of A$7,545.83](evidence/screenshots/05-inventory-operations.png)

### Commercial findings

*Figure 6 — Part 3: version 3 of the written findings, with all 52 cited figures checked against the stored run when the page loads.*

![Commercial diagnosis page showing 52 of 52 cited figures matching the stored run, version 3 of 3, the summary paragraph and the start of Finding 1](evidence/screenshots/06-commercial-findings.png)

### Daily Report

*Figure 7 — The Daily Report for Day 8. Its stored totals agree with figures recomputed from the day's records, and the stock and cash equations balance.*

![Daily Report for Day 8, Monday 10 May 2027, with the day's figures and the stock and operating-cash reconciliation showing 7 of 7 checks agreeing](evidence/screenshots/07-daily-report.png)

### Store Brain decision

*Figure 8 — Salmon & Avocado Sushi sold out at 13:00 on Day 8. The shelf-life cap of 14.65 units sat below the buffered target of 16.11, so the Store Brain ordered 14 units for the next morning, and the buffer had no effect.*

![Store Brain event SB-00264 showing the detected condition, the order placed, the next-day outcome, the stored inputs and the order calculation](evidence/screenshots/08-store-brain-decision.png)

### Transaction evidence

*Figure 9 — Transaction T-002207 from Day 8. Its two lines total A$15.37, and each unit is linked to the stock batch it came from.*

![Transaction T-002207 with two lines totalling A$15.37, the in-date batches the units were drawn from, and the shopper's quick-lunch visit](evidence/screenshots/09-transaction-evidence.png)

### Commercial assurance

*Figure 10 — Part 4: 26 of 26 checks pass across 420,189 record comparisons. The page also states what a PASS does not prove.*

![Commercial assurance page showing PASS with 26 of 26 checks, the Run ID, 60 of 60 days retained and no integrity exceptions](evidence/screenshots/10-commercial-assurance.png)

## Features

- Opening stock and replenishment kept within the client's constraints: an A$40,000 inventory ceiling and A$15,000 of operating cash, used only for replenishment.
- A 76-product catalogue in 8 categories, frozen with each run, with pack sizes, costs, prices, shelf life, date marks and supplier case sizes.
- Customer arrivals driven by observed pedestrian counts, with shopping missions, substitution and walk-outs.
- Batch-level stock with received and expiry days. The oldest stock sells first, and expired stock is removed and written off at cost.
- A Store Brain that detects low stock, sell-outs, near-expiry and expired stock and slow movers, and places affordable orders with a one-day lead time.
- Append-only history: database triggers block edits and deletions, and the API has no update or delete routes.
- The four-part 60-Day Commercial Report, a Daily Report for every day, and links from report figures to stored records.
- Written findings stored as numbered versions, with every cited figure checked against the run.
- 26 assurance checks and a tamper drill that corrupts a throw-away run to show the checks can fail.
- Further 60-day runs can be created; they are stored apart from the Submitted Run.
- Filters and page sections are kept in the URL, so refresh and Back return to the same view.

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite 8 and plain CSS, with a small hash router written for the project |
| Backend | Node.js 24 or later, Express 5 |
| Database | SQLite through Node's built-in `node:sqlite` module |
| Simulation | JavaScript modules: a seeded random-number generator, the daily-cycle engine and the rule-based Store Brain |
| Visualisation | Hand-built SVG charts, each with a data table |
| Automated testing | Node.js built-in test runner (`node --test`) |
| Browser verification | Google Chrome, manual checks and scripted headless capture |
| Development tooling | `concurrently` to run both servers, `@vitejs/plugin-react` |

## Architecture and data flow

```mermaid
flowchart LR
  UI["React app<br/>(browser)"] -- "JSON over /api" --> API["Express API"]
  API -- "POST /api/runs" --> ENG["Simulation engine"]
  CFG["Model configuration<br/>catalogue, customers, rules"] --> ENG
  ENG <--> BRAIN["Store Brain<br/>nightly review"]
  ENG -- "whole run in one transaction, then sealed" --> WS[("data/workspace.sqlite<br/>runs created in the app")]
  API --> REP["Reports, findings<br/>and assurance"]
  REP -- "SQL on stored history" --> ARC[("submission/submitted-run.sqlite<br/>Submitted Run, read-only")]
  REP -- "SQL on stored history" --> WS
  REP -- "latest commentary version" --> COM[("submission/commentary.sqlite<br/>commentary versions, read-only")]
```

1. **Configuration.** `server/model` holds the catalogue, opening plan, Store Brain settings and sources. When a run starts, this configuration is frozen into SQLite with the Run ID, seed and model version, so a later model change cannot alter an existing run.
2. **History.** For each day the engine receives deliveries, removes expired stock, serves customers, runs the nightly Store Brain review and pays for orders. It appends every customer, transaction and line, stock batch and movement, order, write-off, cash entry, Store Brain event, daily stock count and day-close summary. The whole run is written in one database transaction and then sealed.
3. **Reports and assurance.** Every report figure and assurance check is calculated from the stored history; none is typed in. A sealed run cannot change, so each report is calculated on first request and cached while the server runs.
4. **Commentary.** The written findings are analyst commentary on one run and are stored apart from the simulation history. Each cited figure names the report measure or stored record it comes from and is checked whenever the findings are served.

Money is held as integer cents throughout. The main folders are `client/src` (pages, components, router), `server/model`, `server/sim`, `server/reports` and `scripts/`. The schema and append-only triggers are in `server/database.js`, database files are opened in `server/store.js`, and API routes are in `server/app.js`.

## Database and simulation runs

| File | Contents | Access |
| --- | --- | --- |
| `submission/submitted-run.sqlite` | The Submitted Run: frozen configuration, full 60-day history and version 1 of its written findings | Read-only; the application never modifies it |
| `submission/commentary.sqlite` | Later versions of the Submitted Run's written findings | Read-only in the application; insert-only tables |
| `data/workspace.sqlite` | Runs created in the application | Created on first start |

- **Loading.** No import step is needed. On start, the server opens the Submitted Run read-only, reads its Run ID from the database and creates the workspace database if it does not exist. `RUN-20261129-084028-3PIZ` (seed 20270503, model version 1.0.0) opens by default and is labelled as the Submitted Run throughout the site.
- **New runs.** Open **Runs & new simulation** and press **Run 60-day simulation**, optionally with a label and seed. A run takes a few seconds, gets its own Run ID and is stored only in the workspace database. Demand is random, so a different seed gives different results. Written findings belong to the Submitted Run, so a new run shows automatic indicators instead.
- **No edits to history.** SQLite triggers reject any update or deletion of configuration and history, and any insertion into a sealed run. A change to the model means a new run.
- **Commentary versions.** A correction to the written findings is stored as a new version, and only after every figure it cites has been checked against the run. Earlier versions stay unchanged. The site shows the latest version by default (currently **version 3**) and lists all versions on **3 Diagnosis & recommendations**. [`submission/README.md`](submission/README.md) has the details.

## Supermarket model and Store Brain

**Model declaration** gives the full rules for the Submitted Run. Each one is labelled as a client constraint, observed evidence or a modelling assumption, and section 9 lists dated clarifications.

| Area | Rule | Basis |
| --- | --- | --- |
| Budgets | Opening stock at most A$40,000 at cost (A$17,007.88 used); A$15,000 operating cash for replenishment only | Client constraint |
| Trading | 60 days from Monday 3 May 2027, 06:00 to midnight. The King's Birthday holiday (Monday 14 June 2027, Day 43) trades like a Sunday | Assumption; holiday date from Business Victoria |
| Catalogue | 76 products in 8 categories, 33 of them perishable. 30 shelf prices come from a public listing (14 exact matches); the other prices and all supplier costs are assumed | Observed and assumed |
| Arrivals | Hourly Poisson arrivals: pedestrian count for that hour and day type × 1.2% capture × a new-store awareness ramp (70% on Day 1 to 100% from Day 15) × day-to-day variation | Footfall observed; the rest assumed |
| Shopping | Four missions whose mix changes by hour and day type; the mission sets basket size and product groups | Assumption |
| Unavailable products | The shopper substitutes within the group with a set probability, or the item is lost. A lunch shopper who cannot get a main leaves without buying | Assumption informed by published out-of-stock research |
| Expiry | A batch received on day R with shelf life S sells on days R to R+S−1 and is removed before opening on day R+S. The oldest stock sells first | Assumption based on FSANZ date-mark guidance |

**Store Brain.** Before opening, the Store Brain checks expiry. After each day's trading it reviews every product using only what an unattended store could observe: stock counts, batch dates, completed sales, the hour a product sold out, the calendar and cash. It never sees what shoppers wanted but could not buy.

| Condition or step | Rule |
| --- | --- |
| Demand estimate | Average of the last 7 days' sales, scaled up for hours lost to a sell-out (at most 1.5×), with a learned weekday, Saturday and Sunday index |
| Low stock | Stock saleable tomorrow below 2 days of forecast demand (1 day for perishables) |
| Sold out | Recorded with the hour the last unit sold; reordered first |
| Near expiry and expired | Before opening, stock on its last day is flagged, sold first and left out of that night's order calculation. Expired stock is removed and written off at cost |
| Slow mover | From Day 7, an ambient line, or a perishable with more than 7 days' shelf life, holding over 21 days of cover (or its shelf life, if shorter). Its reorder target drops from 7 to 4 days for 28 days |
| Order quantity | Ambient lines: up to 7 days of cover, rounded up to whole cases. Perishables: up to 3 days of cover plus a 10% buffer (shelf life of 2 days or less) or 15%, never more than forecast demand before expiry, rounded to the nearest case. A sold-out or low line gets at least one case. For one-day sushi the cap always applies, so the buffer never does |
| Affordability | Orders are paid when placed and can never exceed cash on hand. Sold-out products are funded first, then low stock by fewest days of cover, then routine top-ups. An unaffordable order is cut to whole cases or skipped, and the shortfall is recorded |
| Lead time | Orders arrive before opening the next day. No order is placed at the close of Day 60 |

Every Store Brain event stores its inputs and reason, so any decision can be opened and checked in the application.

## Commercial reporting and assurance

The commercial analysis itself is on the website. The main results of the Submitted Run are below.

| Measure | Submitted Run |
| --- | --- |
| Customers / transactions / units sold | 23,465 / 23,386 / 49,901 |
| Revenue | A$243,831.27 |
| Cost of goods sold | A$151,071.01 |
| Gross profit (margin) | A$92,760.26 (38.0%) |
| Expired stock written off | 581 units, A$2,613.68 at cost |
| Gross profit after write-offs | A$90,146.58, or A$1,502.44 a day before any operating cost |
| Closing operating cash | A$114,608.63 |
| Closing inventory at cost | A$7,545.83 |
| Stock-out events / replenishment orders / orders limited by cash | 170 / 2,060 / 0 |
| Commercial assurance | PASS, 26 of 26 checks |

Closing cash is not profit. The model has no rent, energy, hardware, payment fees, staff or overheads, and A$9,462.05 of the cash increase reflects the fall in inventory value over the run. Opening stock was funded from the separate inventory budget, so selling it turned stock into cash. Write-offs generate no cash.

The three findings cover short-life ordering, the opening stock plan, and what the cash result does and does not show. On sushi, the frequencies were similar: across 120 product-days the two lines sold out on 55 and had packs to write off on 65. The costs were not. Sushi write-offs cost A$1,442.62 at cost, more than four times the A$326.54 estimated gross margin associated with unmet sushi demand. For all five lunch lines that estimate is A$686.43. It is a model estimate, not a measured loss, and leaves out other items in a walk-out shopper's basket, effects on return visits, and the extra stock and waste needed to meet the demand.

**What the assurance checks establish.** **4 Commercial assurance** compares different kinds of stored evidence: transactions, orders and write-offs against the stock ledger, the daily stock counts, the cash ledger and the stored Daily Reports. The three central equations are:

- **Inventory:** opening stock + replenishment received − units sold − units expired = closing stock, for every product and day, with checks for negative stock, overselling and sales of expired stock.
- **Revenue:** each day's revenue equals the sum of that day's transaction totals, and 60-day revenue equals the sum of the daily figures.
- **Operating cash:** closing cash = opening cash + revenue − replenishment spending, and no order cost more than the cash available when it was placed.

Other checks cover history completeness (60 of 60 days, no gaps in record numbers, a Store Brain event behind every order), batch identity and the allocation of each sale to stock. A PASS means none of the checks found a contradiction in the stored history. It does not show that the model's assumptions are right, and all of the evidence was written by the same simulation engine.

## Testing and verification

Last verified on 5 December 2026 on macOS with Node.js 25.6.1.

| Area | What was checked | How to repeat |
| --- | --- | --- |
| Automated tests | 53 of 53 pass. They cover the Store Brain rules (low stock, sell-outs, slow movers, shelf-life cap, minimum case, cold start), affordability under a cash shortage, no order on Day 60, expiry boundaries, order and receipt timing, and API responses | `npm test` |
| Historical integrity | Append-only triggers hold. Creating a run leaves earlier runs and the Submitted Run file unchanged, and a run that fails part-way (a failure injected at Day 30) leaves no rows behind | `npm test` |
| Financial reconciliation | The 26 assurance checks pass on the Submitted Run, and a separate SQL recalculation matches the reported revenue, gross profit, cash and inventory to the cent | **4 Commercial assurance** |
| Negative tests | The tamper drill corrupts a separate in-memory run in 18 ways, such as an inflated transaction, a deleted Store Brain event or a sale from expired stock, and each is caught by the expected checks | **Run the tamper drill** on **4 Commercial assurance**; `npm test` |
| Written findings | 52 of 52 figures cited in version 3 match the stored run | **3 Diagnosis & recommendations** |
| Browser behaviour | Section links, the skip link, unknown addresses, filters, refresh and Back, checked in Chrome. The ten screenshots were captured from the production build at 1440 px wide | Manual |
| Responsive layout | Pages checked at 1440, 1280, 768 and 390 px with no page-level horizontal scrolling; wide tables scroll inside their own frame | Manual |
| Clean copy | A copy without `node_modules`, build output or the workspace database installed with `npm ci`, built and started with the Submitted Run | Steps above |

Two tests check that a 60-day run finishes in under 5 seconds, so they can fail on a heavily loaded computer even when the run itself is correct. The browser checks covered keyboard use, contrast and layout; they are not a full accessibility audit.

## AI assistance and verification

I used three AI tools during the project. I remain responsible for the submitted system, the Submitted Run and the claims in the commercial report.

| Tool | Main tasks |
| --- | --- |
| ChatGPT (OpenAI) | Interpreting the assignment and planning the project; identifying relevant market research; reviewing modelling assumptions and financial reasoning; weighing the findings of the independent audits; refining documentation and presentation structure |
| OpenAI Codex | Requirements analysis and the initial React, Express and SQLite implementation; an independent technical and commercial audit, including financial reconciliation and browser checks, that identified implementation and analytical defects |

**AI output that was corrected.** Each of these was found to be wrong when it was checked against evidence, either in review or in the independent audit, and was changed:

- **Catalogue prices.** The first catalogue used prices remembered by the model, such as 2 L milk at A$3.90. They were replaced with prices from a real listing for a small Melbourne CBD store (2 L milk A$5.99), and the rest were labelled as assumptions. A later check found that only 14 of the 30 listed prices are exact matches, so each price now shows how closely it matches.
- **Opening inventory.** The first opening plan used the simulated shoppers' true product preferences, so stock was perfectly placed and no slow mover could ever appear. The planner was limited to group-level demand, separating what a store could know before opening from the simulated truth.
- **Assurance independence.** An early check compared a total with a figure derived from the same rows, so it could never fail. The checks were rewritten to compare different kinds of evidence, and the tamper drill was added to show that each one can fail.
- **Commercial interpretation.** The first written findings described the sushi ordering rule wrongly (the buffer never applies to one-day lines), compared stock values taken at different times of day, and treated lost revenue as lost profit. The second version then called the sushi rule "roughly balanced", although write-offs cost more than four times the estimated margin on unmet sushi demand. Both corrections were stored as new commentary versions, and the earlier versions remain available.

<!-- STUDENT_REVIEW_PENDING Ruixin will provide a personally verified example of an AI-generated suggestion that was changed or rejected. -->

## Limitations

- **Customer volume is assumed.** Customer numbers scale directly with the 1.2% capture rate, and revenue, profit and cash scale with them.
- **Supplier costs are assumed.** Costs are shelf price × (1 − an assumed category margin), so the 38% gross margin is a model outcome. It is not comparable with the major chains' reported 27.4–28.6%, which is measured after loss and logistics costs.
- **Simplified behaviour.** Demand does not respond to price, promotions or repeated stock-outs, and shoppers always take the oldest stock. Unmet demand is known only because this is a simulation.
- **Simplified supply.** Suppliers always deliver in full the next morning at a fixed cost. There are no supply failures, markdowns or price changes.
- **Excluded costs.** Rent, energy, refrigeration, store hardware, payment fees, remote monitoring, staff and overheads are outside the model, so gross profit is not operating profit.
- **No real store data.** Footfall comes from one footpath in spring 2026, while the simulated calendar runs from May to July 2027. Calibration would need data from an operating store.
- **Technical.** Node.js marks `node:sqlite` as experimental, so the scripts suppress its warning. Reports are cached in memory for each server process.

## References

Accessed between 29 November and 5 December 2026. Retrieval details, the figures used and their limits are recorded in `docs/research-record.md`, and design decisions with their alternatives in `docs/decisions.md`. Both files are included in the submission ZIP.

- City of Melbourne. *Pedestrian Counting System — counts per hour* (sensor 4, Town Hall West). City of Melbourne Open Data, CC BY 4.0. https://data.melbourne.vic.gov.au/explore/dataset/pedestrian-counting-system-monthly-counts-per-hour/
- IGA Shop Online. Product listings for IGA X-press Exhibition Street, Melbourne 3000 (shelf prices and pack sizes). https://www.igashop.com.au/
- Food Standards Australia New Zealand. *Use-by and best-before dates.* https://www.foodstandards.gov.au/consumer/labelling/dates
- Coles Group. *FY25 results* (ASX release, 26 August 2025). https://announcements.asx.com.au/asxpdf/20250826/pdf/06nb8z0vs5n4gj.pdf
- Woolworths Group. *F25 results* (ASX release, 27 August 2025). https://announcements.asx.com.au/asxpdf/20250827/pdf/06ndg33dn1d2qr.pdf
- Gruen, T. W., Corsten, D. S. & Bharadwaj, S. (2002). *Retail out-of-stocks: a worldwide examination of extent, causes and consumer responses.* Results as tabulated in Revista Brasileira de Gestão de Negócios. https://scielo.br/j/rbgn/a/G3PcfMjvCKtmPqMm5PJgnFm/?lang=en
- Wageningen University & Research. *Food waste in Dutch supermarkets, annual monitor.* https://www.wur.nl/en/news/food-waste-supermarkets-annual-Dutch-survey
- Business Victoria. *Victorian public holidays 2027.* https://business.vic.gov.au/business-information/public-holidays/victorian-public-holidays-2027

## Academic use and disclaimer

© 2026 Ruixin Huang · La Trobe University Student ID: 23025563. Developed for the Cloud-Based Web Application course. Clocktower Market is a fictional store created for an educational simulation and has no commercial affiliation with IGA, Metcash or any other retailer. Public product listings were used only as price references. The simulated results are not a forecast for a real store and are not commercial advice.
