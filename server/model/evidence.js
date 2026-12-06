// External evidence used by the model, with the decision each source informed.
// Full retrieval notes, query URLs and limitations: docs/research-record.md.
// status: 'verified' = opened and read on the access date; 'secondary' = figure read
// on a secondary source, original not opened. Corrections to entries frozen with older
// runs are listed in clarifications.js.

// City of Melbourne Pedestrian Counting System, sensor 4 "Town Hall (West)".
// Mean pedestrians per clock hour, both directions, Mon 31 Aug 2026 to Sun 22 Nov 2026
// (12 full weeks: 60 weekdays, 12 Saturdays, 12 Sundays; 2,015 hourly records).
const weekday = [186, 86, 49, 33, 36, 70, 202, 429, 946, 1148, 1539, 2144, 3091, 3214, 2861, 2803, 2864, 3257, 2568, 2087, 1764, 1410, 956, 593];
const saturday = [636, 337, 216, 131, 76, 60, 109, 204, 493, 1022, 1754, 2515, 3005, 3425, 3667, 3770, 3739, 3636, 3159, 3027, 2565, 2244, 1904, 1477];
const sunday = [830, 548, 351, 238, 128, 138, 160, 195, 364, 839, 1415, 2300, 2826, 3226, 3282, 3154, 2906, 2648, 2062, 1797, 1367, 1110, 693, 369];

export const FOOTFALL = {
  basis: 'observed',
  sourceId: 'com-pedestrian',
  sensor: 'City of Melbourne sensor 4, Town Hall (West), Swanston St west footpath',
  period: '31 Aug 2026 to 22 Nov 2026 (12 full weeks)',
  meanDailyPasses: { weekday: 34333, saturday: 43169, sunday: 32948 },
  note: 'Counts are passes under one sensor in both directions: not unique people and not store entries. The window is spring; June trading may differ.',
  captureRate: 0.012,
  hourly: { weekday, saturday, sunday },
};

export const SOURCES = [
  {
    id: 'com-pedestrian',
    title: 'Pedestrian Counting System (counts per hour) and sensor locations',
    publisher: 'City of Melbourne Open Data',
    url: 'https://data.melbourne.vic.gov.au/explore/dataset/pedestrian-counting-system-monthly-counts-per-hour/',
    accessed: '2026-11-29',
    status: 'verified',
    licence: 'CC BY 4.0',
    finding: 'Sensor 4 Town Hall (West): mean 34,333 passes on weekdays, 43,169 on Saturdays, 32,948 on Sundays; weekday peaks at 13:00 and 17:00 with a weak morning peak; Saturday plateau 14:00-17:00.',
    informs: 'Hourly arrival shape and the weekday / Saturday / Sunday difference in customer numbers.',
    limitation: 'Passing activity only. The share who enter the store (capture rate) is an assumption.',
  },
  {
    id: 'iga-listing',
    title: 'IGA Shop Online product listings, IGA X-press Exhibition Street (Melbourne 3000)',
    publisher: 'IGA Shop Online (Metcash)',
    url: 'https://www.igashop.com.au/',
    accessed: '2026-11-29',
    status: 'verified',
    finding: '31 comparable items with pack size and listed price from a small-format CBD store, e.g. full cream milk 2 L $5.99, white loaf 700 g $4.49, cola 600 mL $4.80, chilled ready meal 350 g $11.95.',
    informs: 'Pack sizes and shelf prices of the 30 catalogue products marked "observed"; price level for the rest.',
    limitation: 'Online prices on one date, some on promotion. No listing existed for sandwiches, sushi or salad bowls, so those prices are assumptions. Woolworths and Coles sites blocked automated access.',
  },
  {
    id: 'fsanz-dates',
    title: 'Use-by and best-before dates',
    publisher: 'Food Standards Australia New Zealand',
    url: 'https://www.foodstandards.gov.au/consumer/labelling/dates',
    accessed: '2026-11-29',
    status: 'verified',
    finding: 'Food cannot legally be sold after its use-by date. Best-before food can be sold after the date if still fit for consumption. Bread with a shelf life under seven days may carry a baked-on or baked-for date. Food with a shelf life of two years or more needs no date mark.',
    informs: 'Date-mark type per product, removal of use-by stock at expiry, and treating long-life ambient lines as non-perishable within 60 days.',
    limitation: 'The store conservatively removes best-before stock at its date as well because nobody is on site to judge fitness for sale; this overstates waste for those lines.',
  },
  {
    id: 'chain-margins',
    title: 'FY25 results: Coles Supermarkets gross margin 27.4% (27.5% underlying); Woolworths Australian Food 28.6%',
    publisher: 'Coles Group ASX release (26 Aug 2025); Woolworths Group ASX release (27 Aug 2025)',
    url: 'https://announcements.asx.com.au/asxpdf/20250827/pdf/06ndg33dn1d2qr.pdf',
    urls: ['https://announcements.asx.com.au/asxpdf/20250826/pdf/06nb8z0vs5n4gj.pdf', 'https://announcements.asx.com.au/asxpdf/20250827/pdf/06ndg33dn1d2qr.pdf'],
    accessed: '2026-12-05',
    status: 'verified',
    finding: 'Coles Supermarkets gross margin 27.4% reported, 27.5% underlying, stated after total loss and logistics costs. Woolworths Australian Food gross margin 28.6%, down 25 basis points.',
    informs: 'Context only for assumed supplier costs. Category margins are assumptions, higher for ready-to-eat and drinks and lower for milk, pantry and household.',
    limitation: 'Whole-chain figures for full-line supermarkets. Coles measures margin after loss and logistics; this model measures it before write-offs with no logistics cost, so the 38% simulated margin is not a like-for-like comparison. No public category-level or convenience-format margin was found.',
  },
  {
    id: 'oos-response',
    title: 'Retail Out-of-Stocks: A Worldwide Examination of Extent, Causes and Consumer Responses (Gruen, Corsten & Bharadwaj, 2002), as tabulated in Revista Brasileira de Gestao de Negocios',
    publisher: 'SciELO open-access article citing the original report',
    url: 'https://scielo.br/j/rbgn/a/G3PcfMjvCKtmPqMm5PJgnFm/?lang=en',
    accessed: '2026-11-29',
    status: 'secondary',
    finding: 'When an item is out of stock: 26% switch brand and 19% switch item within the brand (45% substitute in store), 31% buy elsewhere, 15% delay, 9% do not buy. Average out-of-stock rate 8.3%.',
    informs: 'Substitution probabilities (centred near 45%, higher for impulse drinks and snacks, lower for specific grocery and personal needs) and treating unsubstituted demand as lost.',
    limitation: 'Global supermarket averages from 2002; not Australian or convenience-specific. Group-level probabilities are assumptions around this anchor.',
  },
  {
    id: 'wur-waste',
    title: 'Food waste in Dutch supermarkets, annual monitor (data year 2025, published 9 July 2026)',
    publisher: 'Wageningen University & Research',
    url: 'https://www.wur.nl/en/news/food-waste-supermarkets-annual-Dutch-survey',
    accessed: '2026-12-05',
    status: 'verified',
    finding: 'Dutch supermarket food losses 1.2% (of which 0.9% waste); bread and pastries 5.3%; produce 2.0%; dairy, eggs and chilled ready meals 1.5%; meat and fish 1.6%.',
    informs: 'External yardstick for judging the simulated write-off rate in the commercial diagnosis. Not used as a model input.',
    limitation: 'Large Dutch supermarkets with established markdown practice. The base is described both as food purchased by supermarkets and as sales volume, and category shares are by weight, so it is not directly comparable with write-offs measured in dollars at cost. A new unattended store without markdowns would plausibly waste more.',
  },
  {
    id: 'vic-holidays',
    title: 'Victorian public holidays 2027',
    publisher: 'Business Victoria (Victorian Government); cross-checked with publicholidays.com.au',
    url: 'https://business.vic.gov.au/business-information/public-holidays/victorian-public-holidays-2027',
    urls: ['https://business.vic.gov.au/business-information/public-holidays/victorian-public-holidays-2027', 'https://publicholidays.com.au/victoria/2027-dates/'],
    accessed: '2026-12-05',
    status: 'verified',
    finding: "King's Birthday is Monday 14 June 2027.",
    informs: 'Day 43 of the simulated calendar trades on the Sunday pattern.',
    limitation: 'The government page refuses automated retrieval, so it was confirmed by viewing it in a browser on 5 Dec 2026. The date also matches the secondary listing and the second-Monday-in-June rule.',
  },
];

// Topics searched for but not supported by any opened source. Stated so that the
// corresponding parameters are read as assumptions, not evidence.
export const EVIDENCE_GAPS = [
  'Pedestrian-to-store capture rate for small-format retail (a UK study reporting about 4% was seen only as a search snippet).',
  'Australian convenience basket value and items per basket (industry reports are paywalled).',
  'Category-level gross margins and supplier costs.',
  'Shelf prices for packaged sandwiches, sushi and salad bowls.',
  'Australian food-waste rates as a percentage of sales for fresh and ready-to-eat lines.',
];
