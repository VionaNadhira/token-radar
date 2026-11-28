// Token Radar's model: snapshot in, ranked board out.
//
// The score is one multiplication, on purpose. A protocol is worth what its TVL, its category and its chain
// imply, times four factors a reader can inspect: pressure (how crowded the category already is), viability
// (how much of the TVL looks defensible), traction (weekly change) and maturity (age). Every factor is a
// number in the board, so the page can show the arithmetic and a reader can argue with it.
//
// Nothing here reads the clock or the network: the snapshot is sealed and as_of is its only date.

import { type FarmPlan, buildPlan, planIssue, planSteps } from './plan.ts';

export interface Protocol {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
}

export interface Snapshot {
  as_of: string;
  source?: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Board {
  as_of: string;
  floor_usd: number;
  model: string;
  rows: BoardRow[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  rank_note: string;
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
  farm_steps: string[];
  plan: FarmPlan;
}

const DAY = 86_400_000;

/** The snapshot's own category labels, folded to the seven the model prices. First match wins. */
const CATEGORY_OF: Array<[RegExp, string]> = [
  [/restak/i, 'restaking'],
  [/stak/i, 'staking'],
  [/lend|cdp|collateral|credit|allocator|curator/i, 'lending'],
  [/dex|farm|yield|launchpad|derivative|option|synthet|basis|algo-?stable|index/i, 'dex'],
  [/bridge|chain|canonical|btc/i, 'bridge'],
  [/infra|oracle|privacy|payment|card|issuer|locker|wrapper|rwa|ai|agent|governance/i, 'infra']
];

const CATEGORY_BASE: Record<string, number> = {
  lending: 1.25,
  dex: 1.3,
  bridge: 1.1,
  restaking: 1.35,
  staking: 0.9,
  infra: 0.85,
  other: 0.6
};

const CHAIN_BASE: Record<string, number> = {
  ethereum: 1.2,
  solana: 1.15,
  base: 1.05,
  arbitrum: 0.95,
  other: 0.8
};

const round = (n: number, digits = 4): number => Number(n.toFixed(digits));

/** The model's category for the snapshot's own label. */
export function categoryOf(label: string): string {
  for (const [re, name] of CATEGORY_OF) if (re.test(label)) return name;
  return 'other';
}

/** Lower-cased first chain, or "other". */
export function chainOf(p: Protocol): string {
  const c = (p.chains[0] ?? 'other').toLowerCase();
  return c in CHAIN_BASE ? c : 'other';
}

/** Whole days since listing against as_of, or null when the snapshot has no listing date. */
export function ageDays(p: Protocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  const at = Date.parse(p.listed_at);
  const now = Date.parse(asOf);
  if (Number.isNaN(at) || Number.isNaN(now)) return null;
  return Math.max(0, Math.floor((now - at) / DAY));
}

/**
 * The four factors, each near 1, each with a written reason.
 * pressure: a crowded watchlist slot makes it pricier to reach; a lonely one is cheap.
 * viability: recent TVL under a floor reads as rented, over it as sticky.
 * traction: the week's change, damped; a protocol bleeding TVL is not worth the trip.
 * maturity: young protocols are cheap to farm and dear to trust.
 */
export function factorsOf(p: Protocol, age: number | null): Record<'pressure' | 'viability' | 'traction' | 'maturity', { value: number; why: string }> {
  const size = p.tvl_usd / 10e6;
  const pressure = round(1.35 - Math.min(0.5, size * 0.05));
  const viability = round(p.tvl_usd < 2e6 ? 0.85 : p.tvl_usd < 20e6 ? 1.05 : 1.15);
  const change = p.change_7d ?? 0;
  const traction = round(1 + Math.max(-0.4, Math.min(0.5, Math.max(-0.05, Math.min(0.05, change)) * 6)));
  const maturity = round(age === null ? 1 : age < 90 ? 1.35 : age < 260 ? 1.12 : age < 700 ? 0.95 : 0.85);
  return {
    pressure: { value: pressure, why: `${(p.tvl_usd / 1e6).toFixed(1)}M TVL on the slot` },
    viability: { value: viability, why: p.tvl_usd < 2e6 ? 'TVL under 2M reads as rented' : 'TVL holds a defensible base' },
    traction: { value: traction, why: `${((change ?? 0) * 100).toFixed(2)}% over 7d` },
    maturity: { value: maturity, why: age === null ? 'no listing date' : `${age} days listed` }
  };
}

/** What the base and the factors together imply, in whole dollars. */
export function impliedValue(p: Protocol, f: Record<string, { value: number }>): number {
  const base = p.tvl_usd * (CATEGORY_BASE[categoryOf(p.category)] ?? 0.6) * (CHAIN_BASE[chainOf(p)] ?? 0.8);
  const shaped = base * f.pressure.value * f.viability.value * f.traction.value * f.maturity.value;
  return Math.max(1, Math.round(shaped));
}

/**
 * The whole board: every row says what its token would be worth to launch, and the rows sort on that alone,
 * so the watchlist can sit anywhere on the board instead of all at once at its head.
 */
export function buildRadar(s: Snapshot): Board {
  const watched = new Set(s.watchlist);
  const rows: BoardRow[] = [];
  for (const p of s.protocols) {
    const age = ageDays(p, s.as_of);
    const f = factorsOf(p, age);
    const chain = chainOf(p);
    const category = categoryOf(p.category);
    const row: BoardRow = {
      slug: p.slug,
      name: p.name,
      rank: 0,
      rank_note: '',
      category,
      chain,
      tvl_usd: p.tvl_usd,
      age_days: age,
      change_7d: p.change_7d,
      pressure: f.pressure.value,
      viability: f.viability.value,
      traction: f.traction.value,
      maturity: f.maturity.value,
      implied_value_usd: impliedValue(p, f),
      pre_token: watched.has(p.slug),
      factors: {
        category: p.category,
        pressure: f.pressure.why,
        viability: f.viability.why,
        traction: f.traction.why,
        maturity: f.maturity.why
      },
      farm_steps: [],
      plan: { action: '', capital_usd: 0, hold_days: 0, gas_usd: 0, hours: 0, risk: 'low', cost_usd: 0, net_usd: 0, steps: [] }
    };
    row.plan = buildPlan(row);
    row.farm_steps = planSteps(row, row.plan);
    rows.push(row);
  }
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
  rows.forEach((r, i) => {
    r.rank = i + 1;
    r.rank_note = watched.has(r.slug) ? 'on the watchlist' : 'off the watchlist, ranked with the rest';
  });
  return { as_of: s.as_of, floor_usd: s.floor_usd, model: 'radar-v1', rows };
}

export function boardIssue(b: Board): string | null {
  if (!b.rows.length) return 'the board is empty';
  for (let i = 0; i < b.rows.length; i++) {
    const r = b.rows[i]!;
    if (r.rank !== i + 1) return `${r.slug} carries rank ${r.rank} at place ${i + 1}`;
    if (i > 0 && r.implied_value_usd > b.rows[i - 1]!.implied_value_usd) return `${r.slug} outranks the row above it`;
    if (!Number.isInteger(r.implied_value_usd)) return `${r.slug} has a fractional implied value`;
  }
  for (const r of b.rows) if (!(r.implied_value_usd >= 1)) return `${r.slug} has no implied value`;
  if (b.rows.length > 1 && new Set(b.rows.map((r) => r.implied_value_usd)).size === 1) return 'every row carries the same implied value';
  for (const r of b.rows) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} carries ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  for (const r of b.rows) {
    const bad = planIssue(r, r.plan);
    if (bad !== null) return `${r.slug}: ${bad}`;
  }
  return null;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!raw.as_of || !Array.isArray(raw.protocols)) throw new Error('snapshot needs as_of and protocols');
  if (!Array.isArray(raw.watchlist)) raw.watchlist = [];
  if (typeof raw.floor_usd !== 'number') raw.floor_usd = 50_000_000;
  return raw;
}

/** The page's dataset, as an assignment to window.RADAR. */
export function dataScript(b: Board): string {
  return `window.RADAR = ${JSON.stringify({ as_of: b.as_of, floor_usd: b.floor_usd, model: b.model, rows: b.rows })};\n`;
}
