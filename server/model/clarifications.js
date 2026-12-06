// Retrospective clarifications of source descriptions. Added 2026-12-05 after an
// independent audit.
//
// A run's configuration, including its source list and each product's price basis label,
// is frozen in SQLite when the run is created and is never edited. Some of those frozen
// descriptions were less precise than the evidence behind them. This file states more
// precisely what each label means. The API shows the clarification beside the stored
// text; it changes no stored record, no price, no cost and no simulated result.

export const CLARIFIED_ON = '2026-12-05';

// How closely each "observed" shelf price matches the listing row it cites
// (docs/research-record.md, IGA Shop Online listing table, retrieved 2026-11-29).
//   exact               same kind of product, same pack size, row's main price
//   alternative-listing same kind and pack, price taken from the row's alternative listing
//   different-variety   same pack and price level, but a different variety or flavour
//   different-pack      a comparable product in a different pack or recipe; price adapted
//   promotion           row's price was a temporary promotional price
//   per-kg-derived      a loose per-kg item priced at the listing's average-each figure
export const PRICE_MATCH = {
  exact: 'Exact match: same kind of product and pack size at the listed price.',
  'alternative-listing': "Alternative listing: same kind and pack, priced from the row's alternative listing.",
  'different-variety': 'Comparable product, different variety: same pack size and price level, not the same product.',
  'different-pack': 'Comparable product, different pack: price adapted from a similar product in another size or recipe.',
  promotion: 'Promotional price: the listed price was a temporary reduction, so the regular price is probably higher.',
  'per-kg-derived': "Derived from a per-kg price, using the listing's average price for one item.",
};

export const PRICE_PROVENANCE = {
  'BAK-01': { match: 'exact', source: '#4 Mighty Soft White Sandwich 700 g $4.49' },
  'DAI-01': { match: 'exact', source: '#1 Pura Full Cream Milk 2 L $5.99' },
  'DAI-02': { match: 'exact', source: '#2 Pura Full Cream Milk 1 L $3.49' },
  'DAI-06': { match: 'exact', source: '#6 Western Star Original Salted 250 g $6.25' },
  'DAI-07': { match: 'exact', source: '#7 Community Co Tasty Cheese Block 250 g $6.00' },
  'DAI-09': { match: 'exact', source: '#18 Dare Iced Coffee Espresso 500 mL $3.50' },
  'DRK-01': { match: 'exact', source: '#15 Frantelle Spring Water 600 mL $1.99' },
  'SNK-01': { match: 'exact', source: '#19 Cadbury Dairy Milk 50 g $3.45' },
  'PAN-01': { match: 'exact', source: '#21 San Remo No. 5 Spaghetti 500 g $2.50' },
  'PAN-05': { match: 'exact', source: '#25 Greenseas Tuna Chunks in Springwater 95 g $2.95' },
  'PAN-06': { match: 'exact', source: '#26 Heinz Baked Beans 420 g $3.50' },
  'PAN-07': { match: 'exact', source: '#27 Weet-Bix 575 g $4.40' },
  'HOU-03': { match: 'exact', source: '#29 Morning Fresh Lemon 450 mL $3.99' },
  'PER-01': { match: 'exact', source: '#30 Colgate Max Fresh 110 g $4.80' },
  'DAI-05': { match: 'alternative-listing', source: '#5 alternative: Keans Free Range XL 700 g $5.99' },
  'DAI-10': { match: 'alternative-listing', source: '#3 alternative: Big M Chocolate 600 mL $4.87' },
  'DRK-07': { match: 'alternative-listing', source: '#17 alternative: other Red Bull 250 mL editions $3.90 regular' },
  'DRK-08': { match: 'alternative-listing', source: '#17 alternative: other Red Bull 250 mL editions $3.90 regular (the sugar-free edition was not recorded separately)' },
  'PAN-03': { match: 'alternative-listing', source: '#23 alternative: Community Co Jasmine 1 kg $3.20' },
  'PAN-04': { match: 'alternative-listing', source: '#24 alternative: Indomie Mi Goreng 5 pack $3.95' },
  'PER-03': { match: 'alternative-listing', source: '#31 alternative: Nyal Paracetamol 16 pack $3.45' },
  'RTE-08': { match: 'different-variety', source: '#14 My Muscle Chef Chicken Vodka Penne 350 g $11.95 (modelled as butter chicken and rice)' },
  'DAI-08': { match: 'different-variety', source: '#8 Jalna Premium Vanilla Yoghurt 170 g $3.00 (modelled as Greek yoghurt)' },
  'SNK-06': { match: 'different-variety', source: "#20 Smith's Crinkle Cut Chicken 170 g $5.75 (modelled as original flavour)" },
  'PAN-02': { match: 'different-variety', source: '#22 Dolmio Classic Tomato 500 g $3.90 (modelled as tomato and basil)' },
  'RTE-09': { match: 'different-pack', source: '#14 alternative: Aston Lucas Chicken Tortellini 350 g $10.99 (modelled as a 400 g beef lasagne)' },
  'DRK-03': { match: 'promotion', source: '#16 Coca-Cola Classic 600 mL $4.80, promotional price' },
  'HOU-01': { match: 'promotion', source: '#28 Sorbent Extra Thick 8 pack $7.10, promotional price' },
  'PRO-01': { match: 'per-kg-derived', source: '#9 bananas $6.49/kg, listed as "$1.17 avg/ea"' },
  'PRO-02': { match: 'per-kg-derived', source: '#10 Pink Lady apples $6.99/kg, listed as "$1.40 avg/ea"' },
};

export function priceProvenance(productId, basis) {
  if (!basis || !basis.startsWith('observed')) return { match: 'assumption', note: 'Assumption: no accessible public listing; set at a comparable price level.' };
  const entry = PRICE_PROVENANCE[productId];
  if (!entry) return { match: 'unclassified', note: 'Observed listing; match not classified.' };
  return { match: entry.match, note: PRICE_MATCH[entry.match], source: entry.source };
}

export function provenanceSummary(products) {
  const counts = {};
  for (const p of products) {
    const { match } = priceProvenance(p.productId, p.priceBasis);
    counts[match] = (counts[match] ?? 0) + 1;
  }
  return counts;
}

// Corrections to source entries frozen with earlier runs (model version 1.0.0). Shown
// beside the stored entry. The current model (1.0.1 onwards) carries the corrected text.
export const SOURCE_CLARIFICATIONS = {
  'wur-waste': {
    correction: 'URL and figures corrected. The stored link pointed at a 2024 page. The 2025 monitor was published on 9 July 2026: supermarket food losses of 1.2% (0.9% waste), bread and pastries 5.3%, produce 2.0%, dairy, eggs and chilled ready meals 1.5%, meat and fish 1.6%. The article describes the base as food purchased by supermarkets, a chart caption describes it as sales volume, and the category shares are by weight. It is therefore not directly comparable with a write-off rate measured in dollars at cost.',
    url: 'https://www.wur.nl/en/news/food-waste-supermarkets-annual-Dutch-survey',
  },
  'chain-margins': {
    correction: 'Now based on the companies\' own ASX releases instead of press coverage. Coles FY25 (26 Aug 2025): Supermarkets gross margin 27.4% reported (27.5% underlying), stated after total loss and logistics costs. Woolworths F25 (27 Aug 2025): Australian Food gross margin 28.6%, down 25 basis points, not "flat" as the secondary source said. Both are full-line supermarket chains, so neither is a like-for-like benchmark for this store\'s 38% gross margin, which is before write-offs and carries no logistics cost.',
    url: 'https://announcements.asx.com.au/asxpdf/20250827/pdf/06ndg33dn1d2qr.pdf',
    urls: ['https://announcements.asx.com.au/asxpdf/20250826/pdf/06nb8z0vs5n4gj.pdf', 'https://announcements.asx.com.au/asxpdf/20250827/pdf/06ndg33dn1d2qr.pdf'],
  },
  'vic-holidays': {
    correction: 'Now confirmed on the official Business Victoria page (viewed in a browser on 5 Dec 2026, because the page refuses automated retrieval): King\'s Birthday is Monday 14 June 2027. The stored entry cites only a secondary listing; the date, and therefore the run, is unchanged.',
    url: 'https://business.vic.gov.au/business-information/public-holidays/victorian-public-holidays-2027',
  },
};

// Model rules that the declaration at the time stated incompletely. They describe what
// the code already did; no rule was changed.
export const RULE_CLARIFICATIONS = [
  { rule: 'Short-life cap', text: 'For a one-day product the shelf-life cap equals one day of forecast, which is always below the buffered target, so the 10% buffer never applies. The order is the forecast rounded to the nearest case.' },
  { rule: 'Case rounding', text: 'Perishable orders are rounded to the nearest case, so an order can sit up to half a case above the shelf-life cap. Ambient orders are rounded up.' },
  { rule: 'Minimum case', text: 'A sold-out or low product with any forecast demand gets one case even if rounding gives zero. In the Submitted Run this applied to the two croissant lines.' },
  { rule: 'Slow-mover eligibility', text: 'Ambient lines and perishables with a shelf life over seven days are assessed. The cover threshold is 21 days, or the shelf life if shorter.' },
  { rule: 'Random numbers', text: 'All random draws come from one seeded stream, so changing any draw changes everything after it. Hourly arrivals use a Poisson draw, approximated by a normal distribution when the mean is above 60.' },
  { rule: 'Expected values', text: 'Footfall shape, mission mix and substitution rates set expected values; daily results vary around them.' },
];
