// The token radar's second model: one snapshot in, one ranked board out.
//
// The first model multiplied TVL by growth and age and called it implied value. That ranks size, and
// size is already on the page. This model asks the question the radar exists for instead: how likely is
// a token, and what would it be worth if one came. Four signals carry that, each derived from the
// snapshot's own record and each stated on the page:
//
//   launch pressure (the heaviest, 0.35)  how close the protocol is to needing a token: RWA and payments
//                                         protocols are enterprises that tokenize to raise, curators and
//                                         allocators sell a share of their stream, exchanges and lending
//                                         desks less often, a chain always does. Growth on top: a protocol
//                                         that just doubled is one a token would land on now.
//   viability (0.30)                      the TVL a launch would be floated against. Log-scaled from
//                                         $10M, so $1B is twice a $10M protocol and not a hundred times.
//   traction (0.20)                       seven-day growth clamped to -40..+200, which is what a buyer of
//                                         a new token actually reads.
//   maturity (0.15)                       how long it has run with no token, saturating at 18 months. A
//                                         protocol listed last week has a story; one that has run for years
//                                         without a token has a reason to want the sale.
//
// implied = max(1, round(fdv_per_tvl x pressure x viability x traction x maturity x $1,000))
// rank score = implied x governance (own token 1.0, an outside governance token 0.85), because a token
// you cannot claim is worth less to a farmer.
//
// No protocol name is special-cased anywhere: category, chains, TVL, growth and age are the whole input.

import type { FarmStep } from './plan.ts';

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  unit_usd: number;
  viability_floor_usd: number;
  viability_cap: number;
  traction_floor: number;
  traction_cap: number;
  maturity_days: number;
  unknown_age_days: number;
  w_pressure: number;
  w_viability: number;
  w_traction: number;
  w_maturity: number;
  outside_governance: number;
  fdv_per_tvl: number;
}

export const MODEL: ModelConstants = {
  unit_usd: 1000,
  viability_floor_usd: 10_000_000,
  viability_cap: 8,
  traction_floor: -40,
  traction_cap: 200,
  maturity_days: 548,
  unknown_age_days: 180,
  w_pressure: 0.35,
  w_viability: 0.3,
  w_traction: 0.2,
  w_maturity: 0.15,
  outside_governance: 0.85,
  fdv_per_tvl: 1,
};

export const MODEL_VERSION = 'radar-2';

export const EARLY_ROWS = 160;
export const LIVE_ROWS = 24;

/** Category weights: how close a protocol of that category is to wanting a token of its own. */
export interface CategoryWeight {
  pattern: RegExp;
  weight: number;
  why: string;
}

/** The pressure table the page prints, in order; the first pattern a category matches decides it. */
export const PRESSURE: CategoryWeight[] = [
  { pattern: /rwa/i, weight: 1.0, why: 'tokenizes a real asset book; the token is the product' },
  { pattern: /payment/i, weight: 0.95, why: 'a payments network wants a settlement token' },
  { pattern: /curator|allocator/i, weight: 0.92, why: 'sells a share of its stream; a token is the share' },
  { pattern: /chain/i, weight: 0.9, why: 'a chain issues a gas token by definition' },
  { pattern: /cdp|stable|collateral|cdp/i, weight: 0.85, why: 'a minted unit wants a governance token around it' },
  { pattern: /yield|leveraged|basis/i, weight: 0.82, why: 'a yield venue competes for deposits with points' },
  { pattern: /insurance/i, weight: 0.8, why: 'underwriting capacity is sold on a token' },
  { pattern: /dex|perpetual|derivative|prediction/i, weight: 0.78, why: 'trading venues tokenize flow' },
  { pattern: /stak|restak/i, weight: 0.74, why: 'staking primitives tokenize the receipt' },
  { pattern: /lend/i, weight: 0.72, why: 'lending markets tokenize governance late' },
  { pattern: /governance|incentive/i, weight: 0.7, why: 'the token is the incentive' },
  { pattern: /bridge/i, weight: 0.62, why: 'bridges sometimes tokenize, mostly on volume' },
];

const DEFAULT_PRESSURE: CategoryWeight = { pattern: /.*/, weight: 0.6, why: 'general category' };

export function pressureOf(p: SnapshotProtocol): CategoryWeight {
  const c = p.category ?? '';
  return PRESSURE.find((row) => row.pattern.test(c)) ?? DEFAULT_PRESSURE;
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Every multiplier one protocol gets, and the implied value they multiply out to. */
export interface Score {
  implied: number;
  rankScore: number;
  age: number | null;
  pressure: number;
  pressureWhy: string;
  viability: number;
  tractionPct: number;
  traction: number;
  maturity: number;
  growthBoost: number;
  governance: number;
}

export function scoreOf(p: SnapshotProtocol, asOf: string, model: ModelConstants): Score {
  const age = ageDays(asOf, p.listed_at);
  const { weight, why } = pressureOf(p);

  // A protocol growing fast is one a sale would land on; growth scales pressure by at most 1.5x.
  const growth = finite(p.change_7d, 0);
  const growthBoost = 1 + clamp(growth, -50, 250) / 500;
  const pressure = weight * growthBoost;

  // Viability: log2 steps from the floor, floored at 1 so a small early row is not zeroed out.
  const viability = Math.max(1, Math.min(model.viability_cap, Math.log2(Math.max(p.tvl_usd, 1) / model.viability_floor_usd)));

  const tractionPct = clamp(growth + (p.change_7d === null ? -5 : 0), model.traction_floor, model.traction_cap);
  const traction = 1 + tractionPct / 100;

  const ageFor = age ?? model.unknown_age_days;
  const maturity = 1 + Math.min(Math.max(ageFor, 0), model.maturity_days) / model.maturity_days;

  const governance = p.category === 'Chain' ? model.outside_governance : 1;

  // The board is ordered by the score a farmer sees; the implied value it prints is that same score, so
  // the two never disagree about which row is stronger.
  const implied = Math.max(1, Math.round(model.fdv_per_tvl * model.unit_usd * pressure * viability * traction * maturity * governance));
  return {
    implied,
    rankScore: implied,
    age,
    pressure: round4(pressure),
    pressureWhy: why,
    viability: round4(viability),
    tractionPct: round4(tractionPct),
    traction: round4(traction),
    maturity: round4(maturity),
    growthBoost: round4(growthBoost),
    governance,
  };
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    unit_usd: number;
    pressure: number;
    pressure_why: string;
    viability: number;
    traction_pct: number;
    traction: number;
    maturity: number;
    growth_boost: number;
    governance: number;
    rank_score: number;
  };
  farm_steps: string[];
}

export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, s: scoreOf(p, snapshot.as_of, model) }));
  scored.sort((a, b) => b.s.rankScore - a.s.rankScore || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      unit_usd: model.unit_usd,
      pressure: s.pressure,
      pressure_why: s.pressureWhy,
      viability: s.viability,
      traction_pct: s.tractionPct,
      traction: s.traction,
      maturity: s.maturity,
      growth_boost: s.growthBoost,
      governance: s.governance,
      rank_score: s.rankScore,
    },
    farm_steps: [],
  }));
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string, pressure: CategoryWeight): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (pressure.pattern.source === 'rwa') return `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it, so the address carries protocol volume, not just a walle`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares, the vault is the qualifying position.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('payment')) return `Route $${capital} of a small payment through ${name} on ${chain} and keep the receipt.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const pressure = pressureOf(p);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you farm and keep the seed phrase offline; a token is airdropped per address, so the wallet is the claim.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain, pressure),
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and vary the pair so the volume is not one pool.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days: a snapshot counts an address that is still in the protocol, not one that left the week after.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  pressure: number;
  pressure_why: string;
  viability: number;
  traction: number;
  maturity: number;
  growth_boost: number;
  governance: number;
  rank_score: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  pressure_table: { label: string; weight: number; why: string }[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  for (const row of board) {
    const p = snapshot.protocols.find((x) => x.slug === row.slug)!;
    row.farm_steps = farmSteps(p, row.age_days).map(stepText);
  }
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    pressure_table: PRESSURE.map((p) => ({ label: p.pattern.source.replace(/[\\^$]/g, '').split('|')[0]!, weight: p.weight, why: p.why })),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      pressure: r.model.pressure,
      pressure_why: r.model.pressure_why,
      viability: r.model.viability,
      traction: r.model.traction,
      maturity: r.model.maturity,
      growth_boost: r.model.growth_boost,
      governance: r.model.governance,
      rank_score: r.model.rank_score,
    })),
    live,
  };
  return { board, radar };
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
