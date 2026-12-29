// Scoring for eBay dropshipping. null means "unknown" and is never guessed.
export const DEFAULTS = {
  feeRate: 0.136,      // eBay final value fee, most categories, no Store
  feeSmall: 0.30,      // per-order fee, orders of $10 or less
  feeLarge: 0.40,      // per-order fee, larger orders
  salesTaxRate: 0.08,  // assumed average; eBay charges its fee on tax too
  returnsRate: 0.03,   // allowance for refunds, as a share of price
  minProfit: 4,
  minMargin: 0.12,
  maxShipDays: 10,
};
const WEIGHTS = { demand: 35, profit: 30, competition: 20, delivery: 15 };
const clamp = (n) => Math.max(0, Math.min(1, n));
const round = (n) => Math.round(n * 100) / 100;

export function profit(p, s = DEFAULTS) {
  if (p.price == null || p.cost == null || p.shipping == null) return null;
  const total = p.price * (1 + s.salesTaxRate);
  const fees = total * s.feeRate + (total <= 10 ? s.feeSmall : s.feeLarge);
  const returns = p.price * s.returnsRate;
  const net = p.price - p.cost - p.shipping - fees - returns;
  return { fees: round(fees), returns: round(returns), net: round(net), margin: p.price ? net / p.price : 0 };
}

export function score(p, s = DEFAULTS) {
  const money = profit(p, s);
  const parts = {
    // 300+ sold in 90 days is full marks; log scale so 30 still counts.
    demand: p.sold90 == null ? null : clamp(Math.log10(p.sold90 + 1) / Math.log10(301)),
    // 30% net margin is full marks.
    profit: money ? clamp(money.margin / 0.3) : null,
    // One sale per active listing in 90 days is full marks.
    competition: p.sold90 == null || p.active == null ? null : clamp(p.sold90 / Math.max(p.active, 1)),
    // 3 days or less is full marks, 15 or more is zero.
    delivery: p.shipDays == null ? null : clamp((15 - p.shipDays) / 12),
  };

  let sum = 0, known = 0;
  for (const [k, w] of Object.entries(WEIGHTS)) {
    if (parts[k] != null) { sum += parts[k] * w; known += w; }
  }
  const value = known ? Math.round((sum / known) * 100) : null;

  const rejects = [];
  if (p.supplierType === 'retail') rejects.push('Supplier is a retailer or marketplace, which eBay does not allow for dropshipping');
  if (p.branded === true) rejects.push('Brand-name or trademarked item');
  if (p.risky === true) rejects.push('Safety or legal risk');
  if (p.fragile === true) rejects.push('Fragile or bulky');
  if (money && (money.net < s.minProfit || money.margin < s.minMargin)) rejects.push(`Profit too thin ($${money.net.toFixed(2)} per sale)`);
  if (p.shipDays != null && p.shipDays > s.maxShipDays) rejects.push(`Delivery too slow (${p.shipDays} days)`);

  const unknowns = [];
  if (p.sold90 == null) unknowns.push('units sold in 90 days');
  if (p.active == null) unknowns.push('active listings');
  for (const [k, label] of [['price', 'selling price'], ['cost', 'product cost'], ['shipping', 'shipping cost'], ['shipDays', 'delivery time']])
    if (p[k] == null) unknowns.push(label);
  if (p.supplierType == null) unknowns.push('whether the supplier is wholesale');
  if (p.branded == null) unknowns.push('whether it is a brand-name item');
  if (p.risky == null) unknowns.push('safety or legal risk');
  if (p.fragile == null) unknowns.push('whether it is fragile or bulky');

  const verdict = rejects.length ? 'skip'
    : unknowns.length ? 'watch'
    : value >= 65 ? 'test' : value >= 45 ? 'watch' : 'skip';
  return { score: value, verdict, parts, money, rejects, unknowns };
}

const ORDER = { test: 0, watch: 1, skip: 2 };
export function rank(products, s = DEFAULTS) {
  return products.map((p) => ({ ...p, result: score(p, s) })).sort((a, b) =>
    ORDER[a.result.verdict] - ORDER[b.result.verdict]
    || a.result.unknowns.length - b.result.unknowns.length
    || (b.result.score ?? -1) - (a.result.score ?? -1));
}
