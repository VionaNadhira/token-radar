export interface FarmStep {
  text: string;
  cost_usd: number;
  days: number;
}

export interface FarmPlan {
  action: string;
  capital_usd: number;
  hold_days: number;
  gas_usd: number;
  hours: number;
  risk: 'low' | 'medium' | 'high';
  cost_usd: number;
  net_usd: number;
  steps: FarmStep[];
}

export interface Row {
  slug: string;
  name: string;
  category: string;
  chain: string;
  tvl_usd: number;
  age_days: number | null;
  change_7d: number | null;
  pressure: number;
  viability: number;
  traction: number;
  maturity: number;
  implied_value_usd: number;
  pre_token: boolean;
  factors: Record<string, string>;
}

const CATEGORY_WEIGHT: Record<string, number> = {
  lending: 1.25,
  dex: 1.3,
  bridge: 1.1,
  restaking: 1.35,
  staking: 0.9,
  infra: 0.85,
  other: 0.6
};

const CHAIN_WEIGHT: Record<string, number> = {
  ethereum: 1.2,
  solana: 1.15,
  base: 1.05,
  arbitrum: 0.95,
  other: 0.8
};

export function actionFor(row: Row): string {
  switch (row.category) {
    case 'lending':
    case 'dex':
      return 'Supply a two-sided position, keep the pool balanced';
    case 'bridge':
    case 'infra':
      return 'Bridge a small amount and hold it, chase the volume quest';
    case 'restaking':
    case 'staking':
      return 'Stake from a cold address, never move the position mid-epoch';
    default:
      return 'Test the product on testnet, then a small mainnet position';
  }
}

export function buildPlan(row: Row): FarmPlan {
  let capital = row.category === 'lending' || row.category === 'dex' ? 2500 : 750;
  let hold = 21;
  let risk: FarmPlan['risk'] = 'medium';
  let hours = 1;
  if (row.category === 'bridge' || row.category === 'infra') {
    capital = 750;
    hold = 30;
    risk = 'low';
    hours = 0.5;
  } else if (row.category === 'restaking' || row.category === 'staking') {
    capital = 1500;
    hold = 45;
    risk = 'medium';
    hours = 0.4;
  } else if (row.category === 'other') {
    capital = 500;
    hold = 14;
    risk = 'high';
    hours = 4;
  }
  if (row.chain === 'solana') capital = Math.round(capital * 0.7);
  if (row.tvl_usd >= 50e6) capital = Math.round(capital * 1.4);
  if (row.age_days !== null && row.age_days < 120) risk = risk === 'low' ? 'medium' : 'high';
  const gas = row.chain === 'ethereum' ? 45 : row.chain === 'solana' ? 2 : 8;
  const steps: FarmStep[] = [
    { text: `${actionFor(row)} on ${row.chain}, from a fresh address`, cost_usd: 0, days: 0 },
    { text: `Fund it with $${capital} and keep $${gas} for gas`, cost_usd: gas, days: 1 },
    { text: `Hold ${hold} days and claim whatever the quest asks`, cost_usd: 0, days: hold },
    { text: 'Withdraw in one go and keep the address for the next snapshot', cost_usd: row.chain === 'ethereum' ? gas * 2 : gas, days: 2 }
  ];
  const cost = capital + gas;
  return {
    action: actionFor(row),
    capital_usd: capital,
    hold_days: hold,
    gas_usd: gas,
    hours,
    risk,
    cost_usd: cost,
    net_usd: row.implied_value_usd - cost,
    steps
  };
}

export function planIssue(row: Row, plan: FarmPlan): string | null {
  if (plan.steps.length < 3) return 'a plan needs at least three steps';
  if (plan.steps.some((s) => s.text.length < 20)) return 'every step says what to do in full';
  if (plan.cost_usd !== plan.capital_usd + plan.gas_usd) return 'cost must be capital plus gas';
  if (plan.net_usd !== row.implied_value_usd - plan.cost_usd) return 'net must follow the implied value';
  if (!(plan.gas_usd > 0) || !(plan.capital_usd > 0)) return 'a plan carries capital and gas';
  if (!(plan.hold_days >= 7)) return 'a farm position needs at least a week';
  return null;
}

/** How the plan compares with another, for the page's "cheapest first" order: cost over net. */
export function costRatio(plan: FarmPlan): number {
  return plan.cost_usd / Math.max(1, plan.net_usd);
}

export function weightOf(row: Row): number {
  return (CATEGORY_WEIGHT[row.category] ?? 0.6) * (CHAIN_WEIGHT[row.chain] ?? 0.8);
}
