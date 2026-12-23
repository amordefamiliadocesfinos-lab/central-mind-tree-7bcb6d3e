// Existing manual simulator contract; extracted unchanged to allow isolated regression.
// All amounts are manual assumptions per calculated sale unit, not realized evidence.
export interface PricingV2Input {
  pack_qty: number;
  pack_cost: number;
  unit_price: number;
}

export interface PricingV2Calculation {
  unit_cost: number;
  net_received: number;
  margin_pct: number;
  ideal_price: number;
  scenarios: { increase_pct: number; new_price: number; new_margin: number }[];
}

export function calculatePricingV2(
  item: PricingV2Input,
  totalFeesPct: number,
  fixedCosts: number,
  targetMarginPct: number
): PricingV2Calculation {
  const unit_cost = item.pack_qty > 0 ? item.pack_cost / item.pack_qty : 0;
  
  // Net received = price - (price * fees%) - fixed costs
  const net_received = item.unit_price * (1 - totalFeesPct) - fixedCosts;
  
  // Simulated contribution over gross unit sale price (not over net received).
  const totalCosts = unit_cost + fixedCosts + (item.unit_price * totalFeesPct);
  const margin_pct = item.unit_price > 0 ? (item.unit_price - totalCosts) / item.unit_price : 0;
  
  // Ideal price based on target margin
  const divisor = 1 - (totalFeesPct + targetMarginPct);
  const ideal_price = divisor > 0 ? (unit_cost + fixedCosts) / divisor : 0;

  // Scenarios: +10%, +20%, +30%
  const scenarios = [10, 20, 30].map(increase_pct => {
    const new_price = item.unit_price * (1 + increase_pct / 100);
    const new_costs = unit_cost + fixedCosts + (new_price * totalFeesPct);
    const new_margin = new_price > 0 ? (new_price - new_costs) / new_price : 0;
    return { increase_pct, new_price, new_margin };
  });

  return {
    unit_cost,
    net_received,
    margin_pct,
    ideal_price,
    scenarios
  };
}

