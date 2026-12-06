// Seed catalogue for the fictional store. This file is seed data only: at run start
// every product is copied into SQLite (run_products) and frozen with the run.
//
// Money is integer cents. `shelf` is the number of trading days a unit can be sold,
// counting the day it is received (see Model Declaration > Expiry). `casePack` is the
// supplier order multiple. `weight` is relative popularity inside its demand group.
// `basis` records how the shelf price was set. 'observed #n' is row n of the IGA Shop
// Online listing table in docs/research-record.md (IGA X-press Exhibition St, Melbourne
// 3000, retrieved 2026-11-29); 'assumed' has no accessible public listing. Supplier cost
// is always an assumption: shelf price x (1 - assumed gross margin), see ASSUMED_MARGINS.
const P = (id, name, pack, category, group, cost, price, shelf, dateMark, casePack, weight, basis) => ({
  id, name, pack, category, group, cost, price,
  perishable: shelf !== null, shelf, dateMark, casePack, weight, basis,
});

const RTE = 'Ready-to-eat';
const BAK = 'Bakery';
const DAI = 'Dairy & Chilled';
const PRO = 'Fresh Produce';
const DRK = 'Drinks';
const SNK = 'Snacks & Confectionery';
const PAN = 'Pantry';
const HOU = 'Household & Personal';

// Assumed gross margin used to derive unit purchase cost from shelf price. No public
// category-level margin data was found. The realised blend (about 38% in the Submitted
// Run) is well above the 27-29% reported by the major chains; that comparison is not
// like for like (see the chain-margins source), and convenience pricing is assumed higher.
export const ASSUMED_MARGINS = {
  byPrefix: { RTE: 0.45, BAK: 0.40, DAI: 0.25, PRO: 0.35, DRK: 0.40, SNK: 0.38, PAN: 0.28, HOU: 0.28, PER: 0.35 },
  exceptions: { 'DAI-04': 0.35, 'DAI-08': 0.35, 'DAI-09': 0.35, 'DAI-10': 0.35, 'DAI-11': 0.40, 'BAK-01': 0.30, 'BAK-02': 0.30, 'BAK-03': 0.35, 'DRK-01': 0.50, 'DRK-02': 0.50, 'PER-05': 0.60, 'PER-06': 0.55 },
};

export const CATEGORIES = [RTE, BAK, DAI, PRO, DRK, SNK, PAN, HOU];

export const CATALOGUE = [
  // Ready-to-eat: made fresh, short use-by dates, the lunch anchor range.
  P('RTE-01', 'Chicken & Salad Sandwich', '1 each', RTE, 'meal', 468, 850, 2, 'use_by', 2, 1.0, 'assumed'),
  P('RTE-02', 'Egg & Lettuce Sandwich', '1 each', RTE, 'meal', 413, 750, 2, 'use_by', 2, 0.7, 'assumed'),
  P('RTE-03', 'Chicken Caesar Wrap', '1 each', RTE, 'meal', 522, 950, 2, 'use_by', 2, 0.8, 'assumed'),
  P('RTE-04', 'Salmon & Avocado Sushi Pack', '8 piece', RTE, 'meal', 578, 1050, 1, 'use_by', 2, 0.9, 'assumed'),
  P('RTE-05', 'Chicken Katsu Sushi Pack', '8 piece', RTE, 'meal', 544, 990, 1, 'use_by', 2, 0.7, 'assumed'),
  P('RTE-06', 'Greek Salad Bowl', '300 g', RTE, 'meal', 544, 990, 3, 'use_by', 2, 0.5, 'assumed'),
  P('RTE-07', 'Chicken Pesto Pasta Salad', '350 g', RTE, 'meal', 578, 1050, 3, 'use_by', 2, 0.5, 'assumed'),
  P('RTE-08', 'Butter Chicken & Rice Chilled Meal', '350 g', RTE, 'meal', 657, 1195, 6, 'use_by', 4, 0.6, 'observed #14'),
  P('RTE-09', 'Beef Lasagne Chilled Meal', '400 g', RTE, 'meal', 604, 1099, 6, 'use_by', 4, 0.45, 'observed #14 alt'),
  P('RTE-10', 'Fruit Salad Cup', '250 g', RTE, 'fruit', 302, 550, 3, 'use_by', 4, 0.5, 'assumed'),

  // Bakery: baked-on dating, days not weeks.
  P('BAK-01', 'White Sandwich Loaf', '700 g', BAK, 'bread', 314, 449, 5, 'baked_on', 6, 1.0, 'observed #4'),
  P('BAK-02', 'Multigrain Sandwich Loaf', '700 g', BAK, 'bread', 336, 480, 5, 'baked_on', 6, 0.7, 'assumed (near #4 alt)'),
  P('BAK-03', 'Sourdough Loaf', '500 g', BAK, 'bread', 455, 700, 3, 'baked_on', 4, 0.35, 'assumed'),
  P('BAK-04', 'Butter Croissant', '1 each', BAK, 'breakfast', 210, 350, 2, 'baked_on', 6, 1.0, 'assumed'),
  P('BAK-05', 'Blueberry Muffin', '1 each', BAK, 'breakfast', 270, 450, 3, 'baked_on', 6, 0.8, 'assumed'),
  P('BAK-06', 'Banana Bread Slice', '1 slice', BAK, 'breakfast', 288, 480, 4, 'baked_on', 6, 0.6, 'assumed'),
  P('BAK-07', 'Ham & Cheese Croissant', '1 each', BAK, 'breakfast', 390, 650, 2, 'use_by', 4, 0.6, 'assumed'),

  // Dairy & chilled.
  P('DAI-01', 'Full Cream Milk', '2 L', DAI, 'dairy', 449, 599, 9, 'use_by', 6, 1.0, 'observed #1'),
  P('DAI-02', 'Full Cream Milk', '1 L', DAI, 'dairy', 262, 349, 9, 'use_by', 6, 0.7, 'observed #2'),
  P('DAI-03', 'Lite Milk', '2 L', DAI, 'dairy', 449, 599, 9, 'use_by', 6, 0.5, 'assumed (parity with #1)'),
  P('DAI-04', 'Oat Milk Long Life', '1 L', DAI, 'dairy', 260, 400, null, 'best_before_long', 6, 0.3, 'assumed'),
  P('DAI-05', 'Free Range Eggs', '12 pack 700 g', DAI, 'dairy', 449, 599, 21, 'best_before', 6, 0.5, 'observed #5 alt'),
  P('DAI-06', 'Salted Butter', '250 g', DAI, 'dairy', 469, 625, 45, 'best_before', 6, 0.35, 'observed #6'),
  P('DAI-07', 'Tasty Cheese Block', '250 g', DAI, 'dairy', 450, 600, 45, 'best_before', 6, 0.4, 'observed #7'),
  P('DAI-08', 'Greek Yoghurt Tub', '170 g', DAI, 'chilled_snack', 195, 300, 18, 'use_by', 6, 1.0, 'observed #8'),
  P('DAI-09', 'Iced Coffee Flavoured Milk', '500 mL', DAI, 'coffee_milk', 228, 350, 12, 'use_by', 6, 1.0, 'observed #18'),
  P('DAI-10', 'Chocolate Flavoured Milk', '600 mL', DAI, 'coffee_milk', 317, 487, 12, 'use_by', 6, 0.7, 'observed #3 alt'),
  P('DAI-11', 'Chilled Orange Juice', '400 mL', DAI, 'juice', 288, 480, 10, 'use_by', 6, 0.8, 'assumed'),

  // Fresh produce: sold by the each or the punnet so quantities stay integer units.
  P('PRO-01', 'Banana', '1 each (~180 g)', PRO, 'fruit', 76, 117, 5, 'none_fresh', 20, 1.0, 'observed #9'),
  P('PRO-02', 'Pink Lady Apple', '1 each (~200 g)', PRO, 'fruit', 91, 140, 12, 'none_fresh', 20, 0.8, 'observed #10'),
  P('PRO-03', 'Strawberries', '250 g punnet', PRO, 'fruit', 358, 550, 4, 'none_fresh', 6, 0.35, 'assumed'),
  P('PRO-04', 'Hass Avocado', '1 each', PRO, 'veg', 162, 250, 5, 'none_fresh', 10, 1.0, 'assumed'),
  P('PRO-05', 'Cherry Tomatoes', '250 g punnet', PRO, 'veg', 260, 400, 6, 'none_fresh', 6, 0.7, 'assumed'),
  P('PRO-06', 'Baby Spinach', '120 g bag', PRO, 'veg', 247, 380, 5, 'use_by', 6, 0.6, 'assumed'),

  // Drinks: ambient shelf life far beyond the 60-day horizon.
  P('DRK-01', 'Spring Water', '600 mL', DRK, 'water', 100, 199, null, 'best_before_long', 24, 1.0, 'observed #15'),
  P('DRK-02', 'Sparkling Mineral Water', '500 mL', DRK, 'water', 160, 320, null, 'best_before_long', 12, 0.4, 'assumed'),
  P('DRK-03', 'Cola', '600 mL', DRK, 'soft', 288, 480, null, 'best_before_long', 24, 1.0, 'observed #16'),
  P('DRK-04', 'Cola No Sugar', '600 mL', DRK, 'soft', 288, 480, null, 'best_before_long', 24, 0.9, 'assumed (parity with #16)'),
  P('DRK-05', 'Lemonade', '600 mL', DRK, 'soft', 264, 440, null, 'best_before_long', 12, 0.4, 'assumed'),
  P('DRK-06', 'Sports Drink Blue', '600 mL', DRK, 'soft', 276, 460, null, 'best_before_long', 12, 0.45, 'assumed'),
  P('DRK-07', 'Energy Drink', '250 mL', DRK, 'energy', 234, 390, null, 'best_before_long', 24, 1.0, 'observed #17 alt'),
  P('DRK-08', 'Energy Drink Sugarfree', '250 mL', DRK, 'energy', 234, 390, null, 'best_before_long', 24, 0.6, 'observed #17 alt'),
  P('DRK-09', 'Kombucha Ginger Lemon', '330 mL', DRK, 'juice', 270, 450, null, 'best_before_long', 12, 0.45, 'assumed'),

  // Snacks & confectionery.
  P('SNK-01', 'Milk Chocolate Bar', '50 g', SNK, 'confectionery', 214, 345, null, 'best_before_long', 24, 1.0, 'observed #19'),
  P('SNK-02', 'Milk Chocolate Block', '180 g', SNK, 'confectionery', 372, 600, null, 'best_before_long', 12, 0.35, 'assumed'),
  P('SNK-03', 'Chewing Gum Peppermint', '14 piece', SNK, 'confectionery', 198, 320, null, 'best_before_long', 24, 0.6, 'assumed'),
  P('SNK-04', 'Gummy Lollies', '180 g', SNK, 'confectionery', 279, 450, null, 'best_before_long', 12, 0.5, 'assumed'),
  P('SNK-05', 'Potato Chips Original', '45 g', SNK, 'salty', 174, 280, null, 'best_before_long', 18, 1.0, 'assumed'),
  P('SNK-06', 'Potato Chips Original', '170 g', SNK, 'salty', 356, 575, null, 'best_before_long', 12, 0.5, 'observed #20'),
  P('SNK-07', 'Salted Mixed Nuts', '150 g', SNK, 'salty', 403, 650, null, 'best_before_long', 8, 0.3, 'assumed'),
  P('SNK-08', 'Rice Crackers', '100 g', SNK, 'salty', 186, 300, null, 'best_before_long', 12, 0.35, 'assumed'),
  P('SNK-09', 'Oat & Nut Muesli Bar', '45 g', SNK, 'bar', 217, 350, null, 'best_before_long', 12, 1.0, 'assumed'),
  P('SNK-10', 'Protein Bar Choc Peanut', '60 g', SNK, 'bar', 298, 480, null, 'best_before_long', 12, 0.6, 'assumed'),

  // Pantry staples for the top-up mission.
  P('PAN-01', 'Spaghetti', '500 g', PAN, 'pantry', 180, 250, null, 'best_before_long', 12, 0.7, 'observed #21'),
  P('PAN-02', 'Tomato & Basil Pasta Sauce', '500 g', PAN, 'pantry', 281, 390, null, 'best_before_long', 6, 0.6, 'observed #22'),
  P('PAN-03', 'Jasmine Rice', '1 kg', PAN, 'pantry', 230, 320, null, 'best_before_long', 6, 0.4, 'observed #23 alt'),
  P('PAN-04', 'Instant Noodles Mi Goreng', '5 pack', PAN, 'pantry', 284, 395, null, 'best_before_long', 12, 0.9, 'observed #24 alt'),
  P('PAN-05', 'Tuna in Springwater', '95 g', PAN, 'pantry', 212, 295, null, 'best_before_long', 12, 0.6, 'observed #25'),
  P('PAN-06', 'Baked Beans', '420 g', PAN, 'pantry', 252, 350, null, 'best_before_long', 12, 0.4, 'observed #26'),
  P('PAN-07', 'Wheat Breakfast Biscuits', '575 g', PAN, 'pantry', 317, 440, null, 'best_before_long', 6, 0.35, 'observed #27'),
  P('PAN-08', 'Instant Coffee', '100 g', PAN, 'pantry', 684, 950, null, 'best_before_long', 6, 0.3, 'assumed'),
  P('PAN-09', 'Black Tea Bags', '50 pack', PAN, 'pantry', 360, 500, null, 'best_before_long', 6, 0.25, 'assumed'),
  P('PAN-10', 'Extra Virgin Olive Oil', '500 mL', PAN, 'pantry', 792, 1100, null, 'best_before_long', 6, 0.15, 'assumed'),
  P('PAN-11', 'Peanut Butter Smooth', '375 g', PAN, 'pantry', 374, 520, null, 'best_before_long', 6, 0.25, 'assumed'),
  P('PAN-12', 'Microwave Rice Cup', '250 g', PAN, 'pantry', 230, 320, null, 'best_before_long', 6, 0.5, 'assumed'),

  // Household, personal and distress-purchase convenience items.
  P('HOU-01', 'Toilet Tissue', '8 pack', HOU, 'household', 511, 710, null, 'not_dated', 6, 1.0, 'observed #28'),
  P('HOU-02', 'Paper Towel', '2 pack', HOU, 'household', 302, 420, null, 'not_dated', 6, 0.4, 'assumed'),
  P('HOU-03', 'Dishwashing Liquid', '450 mL', HOU, 'household', 287, 399, null, 'not_dated', 6, 0.4, 'observed #29'),
  P('HOU-04', 'Laundry Liquid', '1 L', HOU, 'household', 720, 1000, null, 'not_dated', 4, 0.25, 'assumed'),
  P('HOU-05', 'Kitchen Tidy Bags', '50 pack', HOU, 'household', 302, 420, null, 'not_dated', 6, 0.3, 'assumed'),
  P('PER-01', 'Toothpaste', '110 g', HOU, 'personal', 312, 480, null, 'not_dated', 6, 0.6, 'observed #30'),
  P('PER-02', 'Roll-on Deodorant', '50 mL', HOU, 'personal', 358, 550, null, 'not_dated', 6, 0.4, 'assumed'),
  P('PER-03', 'Paracetamol 500 mg', '16 tablets', HOU, 'personal', 224, 345, null, 'best_before_long', 12, 0.8, 'observed #31 alt'),
  P('PER-04', 'Pocket Tissues', '6 x 10 pack', HOU, 'personal', 162, 250, null, 'not_dated', 12, 0.7, 'assumed'),
  P('PER-05', 'USB-C Charging Cable', '1 m', HOU, 'personal', 560, 1400, null, 'not_dated', 6, 0.25, 'assumed'),
  P('PER-06', 'Compact Umbrella', '1 each', HOU, 'personal', 675, 1500, null, 'not_dated', 6, 0.15, 'assumed'),
];
