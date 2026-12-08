// Automatic balance loop:  npm run auto [-- options]
//
// One iteration:
//   1. the upgrade order: the balance tool's forward run, set once at the start (with --reorder:
//      again in every iteration, on the content as tuned so far);
//   2. the ordered bot (micro, buying exactly that order) plays the whole game and logs every purchase;
//   3. the log is judged against the targets (auto-rules.json): every upgrade's awake wait has a
//      band (small 20-40 s, big up to 3 min, a pause after an innovation, the final 5-15 min),
//      the whole game 1.5-2 h, the Furnace at 2/3-3/4 of it;
//   4. one correction, from that log: when several upgrades waited for the same resource, its
//      makers make more (or less) of it; what's left of an upgrade's miss goes to its own price.
// After a few iterations without a 5% better result it goes back to before them and tries
// other (random) step sizes. At the end it shows the best values it found (what → to what),
// saves them in .balance/ and offers to write them into the content files.
//
// Options:
//   --iterations N   how many iterations (default 10)
//   --seed S         the random step sizes after a stall (default 1)
//   --patch FILE     start from a patched content (see data.ts) instead of the content itself
//   --reorder        a new order in every iteration (the forward run on the tuned content); by
//                    default the order is set once: prices reorder the forward run a lot
//   --yes / --no     write the values into the content files without asking / don't ask
//   --apply FILE     write a saved proposal (.balance/*.json) into the content files
//   --verify FILE    check that the content files hold a proposal's values (used after writing)
//
// Not tuned (see auto-rules.json "locked", and the rules below): Stamina, temperatures, bad
// things (Injuries...), clothes, conditions, a self-sustaining node's own loop, starters.
// Node inputs aren't tuned yet, only outputs; upgrade effects aren't either.

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { Game, TICKS_PER_SECOND } from '../game/engine.ts';
import { DATA } from '../game/content/index.ts';
import type { GameData } from '../game/defs.ts';
import { bestRate, buildForward, buildWorld, floodPlan, isInnovation, NEGATIVE, producible, STAMINA, STATES } from './balance.ts';
import { ordered, startAt } from './bots.ts';
import { loadPatch, patchData, type Patch } from './data.ts';
import { simulate, type SimResult } from './simulate.ts';

// ---------------------------------------------------------------- rules

type Band = [number, number];

export interface Rules {
  targets: {
    small: { wait: Band };
    big: { wait: Band };
    pause: { wait: Band };
    final: { wait: Band };
    game: { time: Band };
    furnace: { at: Band };
    bigShare: { share: number };
  };
  tuning: {
    step: { value: number };
    stepLimit: { value: number };
    price: { range: Band };
    output: { range: Band };
    systematic: { count: number };
    stall: { iterations: number; improve: number };
    run: { hours: number; stuckHours: number };
  };
  mine: { pumpAwake: number };
  finalStorage: { range: Band };
  locked: { node?: string; res?: string; upgrade?: string; why: string }[];
}

export function loadRules(): Rules {
  return JSON.parse(readFileSync(new URL('./auto-rules.json', import.meta.url), 'utf8')) as Rules;
}

const FURNACE = 'build_furnace';

// ---------------------------------------------------------------- what may change

/** A maker line of a resource that may be tuned: the node (and part) and the amount in the content. */
interface MakerLine {
  node: string;
  part?: string;
  res: string;
  base: number;
}

/** A cost that may be tuned. */
interface CostLine {
  res: string;
  base: number;
  /** The factor of the upgrade's price may not take it out of this range. */
  min: number;
  max: number;
}

export interface Tunables {
  /** Upgrade id → its tunable costs. */
  prices: Map<string, CostLine[]>;
  /** Resource → the lines that make it (tuned together). */
  makers: Map<string, MakerLine[]>;
}

/** Resources only sleep makes (Insight, Moonstone): not tuned here. */
function sleepSide(data: GameData): Set<string> {
  const all = new Set([...data.upgrades.map((u) => u.id), ...STATES.map((s) => s.id)]);
  const can = producible(buildWorld(all, data));
  return new Set(data.upgrades.flatMap((u) => u.costs.map((c) => c.res)).filter((r) => r !== STAMINA && !can.has(r)));
}

/**
 * What may be tuned. With an order, a price never grows past what fits in
 * storage at that point of the order (90% of it: a stock is never quite full),
 * otherwise past the storage with everything built.
 */
export function tunables(data: GameData, rules: Rules, order?: string[]): Tunables {
  const lockedNode = new Set(rules.locked.filter((l) => l.node && !l.res).map((l) => l.node!));
  const lockedLine = new Set(rules.locked.filter((l) => l.node && l.res).map((l) => `${l.node}:${l.res}`));
  const lockedUpgrade = new Set(rules.locked.filter((l) => l.upgrade).map((l) => l.upgrade!));
  const sleep = sleepSide(data);
  const firstMax = new Map(data.resources.map((r) => [r.id, r.max]));
  const allMax = new Map(firstMax);
  for (const u of data.upgrades) for (const c of u.capacity ?? []) allMax.set(c.res, (allMax.get(c.res) ?? 0) + c.amount);

  // Storage at each point of the order: the first storage, and what the upgrades before it added.
  const roomAt = new Map<string, Map<string, number>>();
  if (order) {
    const room = new Map(firstMax);
    for (const id of order) {
      const u = data.upgrades.find((x) => x.id === id);
      if (!u) continue;
      roomAt.set(id, new Map(room));
      for (const c of u.capacity ?? []) room.set(c.res, (room.get(c.res) ?? 0) + c.amount);
    }
  }
  const prices = new Map<string, CostLine[]>();
  for (const u of data.upgrades) {
    if (lockedUpgrade.has(u.id)) continue;
    const room = roomAt.get(u.id);
    const lines = u.costs
      .filter((c) => c.res !== STAMINA && !sleep.has(c.res) && c.amount > 0)
      .map((c) => {
        // Every cost fits in storage with all storage built; the final one is 120-150% of the first storage.
        const [lo, hi] = u.final ? rules.finalStorage.range : [0, 1];
        const fits = room ? 0.9 * room.get(c.res)! : allMax.get(c.res)!;
        const max = Math.max(c.amount, Math.min(fits, u.final ? hi * firstMax.get(c.res)! : allMax.get(c.res)!));
        const min = u.final ? lo * firstMax.get(c.res)! : 1;
        return { res: c.res, base: c.amount, min, max };
      });
    if (lines.length) prices.set(u.id, lines);
  }

  // The lines that make a resource: the main outputs (or, if none, the side products), not on a
  // locked node, not a node's own loop, not Stamina / heat / bad things / dreams.
  const skip = (res: string) => {
    const r = data.resources.find((x) => x.id === res);
    return res === STAMINA || NEGATIVE.has(res) || !!r?.heat || !!r?.dream || !!r?.asleep || !!r?.awake;
  };
  const makers = new Map<string, MakerLine[]>();
  const all: (MakerLine & { byproduct: boolean })[] = [];
  for (const c of data.converters) {
    if (lockedNode.has(c.id) || c.decay || c.starter) continue;
    const lines = [
      ...(c.makes ?? []).map((m) => ({ m, part: undefined as string | undefined, needs: c.needs ?? [] })),
      ...(c.parts ?? []).flatMap((p) => (p.makes ?? []).map((m) => ({ m, part: p.id as string | undefined, needs: [...(c.needs ?? []), ...(p.needs ?? [])] }))),
    ];
    for (const { m, part, needs } of lines) {
      const amount = m.amount ?? 0;
      if (amount <= 0 || skip(m.res) || lockedLine.has(`${c.id}:${m.res}`)) continue;
      if (needs.some((n) => n.res === m.res)) continue; // its own loop (Forest: Plant makes Plant)
      if (needs.some((n) => skip(n.res) && n.res !== STAMINA && (n.amount ?? 0) > 0 && !n.optional && !n.protects)) continue; // a dream / bad-thing node
      all.push({ node: c.id, part, res: m.res, base: amount, byproduct: !!m.byproduct });
    }
  }
  for (const res of new Set(all.map((l) => l.res))) {
    const lines = all.filter((l) => l.res === res);
    const main = lines.filter((l) => !l.byproduct);
    makers.set(res, (main.length ? main : lines).map(({ byproduct: _, ...l }) => l));
  }
  return { prices, makers };
}

// ---------------------------------------------------------------- the state: factors

export interface State {
  /** Upgrade id → price factor (1 = as in the content). */
  price: Map<string, number>;
  /** Resource → output factor of its makers. */
  output: Map<string, number>;
}

const fresh = (): State => ({ price: new Map(), output: new Map() });
const copy = (s: State): State => ({ price: new Map(s.price), output: new Map(s.output) });
const round3 = (v: number) => Number(v.toPrecision(3));

/** The patch for a state (on top of the starting content). */
export function patchFor(state: State, t: Tunables): Patch {
  const patch: Patch = { upgrades: {}, nodes: {} };
  for (const [id, f] of state.price) {
    if (Math.abs(f - 1) < 1e-9) continue;
    const costs: Record<string, number> = {};
    for (const c of t.prices.get(id) ?? []) costs[c.res] = round3(Math.min(c.max, Math.max(c.min, c.base * f)));
    patch.upgrades![id] = { costs };
  }
  for (const [res, f] of state.output) {
    if (Math.abs(f - 1) < 1e-9) continue;
    for (const l of t.makers.get(res) ?? []) {
      const node = (patch.nodes![l.node] ??= {});
      const value = round3(l.base * f);
      if (l.part) {
        const parts = (node.parts ??= {});
        const part = (parts[l.part] ??= {});
        part.makes = { ...part.makes, [res]: value };
      } else node.makes = { ...node.makes, [res]: value };
    }
  }
  return patch;
}

/** The price factor range that keeps every cost of an upgrade in its range. */
function priceRange(lines: CostLine[], [lo, hi]: Band): Band {
  return [Math.max(lo, ...lines.map((c) => c.min / c.base)), Math.min(hi, ...lines.map((c) => c.max / c.base))];
}

// ---------------------------------------------------------------- one play, judged

export type Kind = 'small' | 'big' | 'pause' | 'final' | 'free';

export interface Judged {
  id: string;
  name: string;
  kind: Kind;
  /** Awake seconds waited for it, and the awake clock when it was bought. */
  wait: number;
  clock: number;
  band: Band;
  /** The wait aimed for (the bands' common position, the Furnace's place). */
  target: number;
  /** How far out of its band (0: in it; ln of the ratio). */
  miss: number;
  waitedFor: string | null;
  switches: number;
  /** Nodes found while it was waited for (a pause: time to understand them). */
  found: string[];
}

export interface Verdict {
  judged: Judged[];
  /** Awake seconds in all; the Furnace's place (share of the game); upgrades of the order not bought. */
  game: number;
  furnaceAt: number | null;
  missing: number;
  /** A play that didn't finish: the upgrade it was saving for, and its costs (have / need / room). */
  stuckAt: string | null;
  error: number;
}

/** ln-distance from a band (0 inside). */
const outOf = (v: number, [lo, hi]: Band) => (v > hi ? Math.log(v / hi) : v < lo ? Math.log(lo / Math.max(v, 1)) : 0);

/** Which upgrades count as big: every innovation, and the top share by impact. */
export function bigOnes(data: GameData, ids: string[], share: number): Set<string> {
  const defs = new Map(data.upgrades.map((u) => [u.id, u]));
  const real = ids.filter((id) => defs.has(id) && !defs.get(id)!.final);
  const impact = impacts(data, real);
  const ranked = [...real].sort((a, b) => impact.get(b)! - impact.get(a)!);
  const big = new Set(ranked.slice(0, Math.round(real.length * share)).filter((id) => impact.get(id)! > 0));
  for (const id of real) if (isInnovation(data, defs.get(id)!)) big.add(id);
  return big;
}

/**
 * How much an upgrade matters: in the final world, without it, how much slower
 * the costs of all the upgrades get (weighted by how long they take).
 */
export function impacts(data: GameData, ids: string[]): Map<string, number> {
  const all = new Set([...data.upgrades.map((u) => u.id), ...STATES.map((s) => s.id)]);
  const full = buildWorld(all, data);
  const demand = new Map<string, number>();
  for (const u of data.upgrades) {
    for (const c of u.costs) {
      if (c.res === STAMINA) continue;
      const rate = bestRate(full, c.res).rate;
      if (rate > 0) demand.set(c.res, (demand.get(c.res) ?? 0) + c.amount / rate);
    }
  }
  const total = [...demand.values()].reduce((a, b) => a + b, 0);
  const out = new Map<string, number>();
  for (const id of ids) {
    const without = new Set(all);
    without.delete(id);
    const w = buildWorld(without, data);
    let loss = 0;
    for (const [res, d] of demand) {
      const before = bestRate(full, res).rate;
      const after = bestRate(w, res).rate;
      loss += d * (1 - Math.min(1, after / before));
    }
    out.set(id, total > 0 ? loss / total : 0);
  }
  return out;
}

export function judge(run: SimResult, order: string[], data: GameData, rules: Rules, big: Set<string>, stuck = 0): Verdict {
  const T = rules.targets;
  const defs = new Map(data.upgrades.map((u) => [u.id, u]));
  const innovations = new Set(data.upgrades.filter((u) => isInnovation(data, u)).map((u) => u.id));
  const judged: Judged[] = [];
  let clock = 0;
  let previous: string | null = null;
  for (const p of run.purchases) {
    const def = defs.get(p.id)!;
    const wait = (p.since - p.asleep) / TICKS_PER_SECOND;
    clock += wait;
    // A pause: right after an innovation, or a new node turned up while it was waited for.
    const found = run.discoveries.filter((d) => d.tick > 0 && d.tick > p.tick - p.since && d.tick <= p.tick).map((d) => d.id);
    const pause = (previous !== null && innovations.has(previous)) || found.length > 0;
    const free = !def.costs.some((c) => c.res !== STAMINA && c.amount > 0);
    const kind: Kind = free ? 'free' : def.final ? 'final' : big.has(p.id) ? 'big' : pause ? 'pause' : 'small';
    const band: Band = kind === 'free' ? [0, Infinity] : T[kind].wait;
    judged.push({ id: p.id, name: def.name, kind, wait, clock, band, target: wait, miss: kind === 'free' ? 0 : outOf(wait, band), waitedFor: p.waitedFor, switches: p.switches, found });
    previous = p.id;
  }
  // The waits aimed for: the same position in every band, so that they add up to the middle of the game's time...
  const counted = judged.filter((j) => j.kind !== 'free');
  const [gLo, gHi] = T.game.time;
  const lo = counted.reduce((s, j) => s + j.band[0], 0);
  const hi = counted.reduce((s, j) => s + j.band[1], 0);
  const at = hi > lo ? Math.min(1, Math.max(0, ((gLo + gHi) / 2 - lo) / (hi - lo))) : 0.5;
  for (const j of counted) j.target = j.band[0] + at * (j.band[1] - j.band[0]);
  // ...and the Furnace where it belongs: the waits before it and after it scaled to put it there.
  const f = counted.findIndex((j) => j.id === FURNACE);
  if (f >= 0) {
    const want = (T.furnace.at[0] + T.furnace.at[1]) / 2;
    const sum = counted.reduce((s, j) => s + j.target, 0);
    const pre = counted.slice(0, f + 1).reduce((s, j) => s + j.target, 0);
    if (pre > 0 && sum > pre) counted.forEach((j, i) => (j.target *= i <= f ? (want * sum) / pre : ((1 - want) * sum) / (sum - pre)));
  }
  // The bands come first: the Furnace's place is as near as they allow.
  for (const j of counted) j.target = Math.min(j.band[1], Math.max(j.band[0], j.target));
  const game = (run.ticks - run.asleepTicks) / TICKS_PER_SECOND;
  const furnace = judged.find((j) => j.id === FURNACE);
  const furnaceAt = furnace && run.finishTick !== null ? furnace.clock / game : null;
  const toBuy = order.filter((id) => defs.has(id));
  // Not bought: from the order, and what the balance tool's forward run couldn't place at all.
  const missing = toBuy.length - run.purchases.filter((p) => toBuy.includes(p.id)).length + stuck;
  const mean = counted.reduce((s, j) => s + j.miss ** 2, 0) / Math.max(1, counted.length);
  const error = mean + 5 * outOf(game, T.game.time) ** 2 + 5 * (furnaceAt === null ? 1 : outOf(furnaceAt, T.furnace.at) ** 2) + 10 * missing;
  let stuckAt: string | null = null;
  if (run.finishTick === null) {
    const next = toBuy.find((id) => !run.game.upgrade(id).bought);
    const u = next ? run.game.upgrade(next) : null;
    if (u) stuckAt = `${u.name}: ${u.costs.map((c) => `${c.resource.id} ${Math.floor(c.resource.amount)}/${c.amount} (room ${c.resource.max})`).join(', ')}`;
  }
  return { judged, game, furnaceAt, missing, stuckAt, error };
}

// ---------------------------------------------------------------- one correction

/** One correction from a judged play: makers of a resource many waited for, then prices. */
export function correct(state: State, v: Verdict, t: Tunables, rules: Rules, scale: Map<string, number>): State {
  const next = copy(state);
  const R = rules.tuning;
  const limit = Math.log(R.stepLimit.value);
  const step = (key: string, g: number) => Math.max(-limit, Math.min(limit, R.step.value * (scale.get(key) ?? 1) * g));
  const counted = v.judged.filter((j) => j.kind !== 'free');
  // How far each wait is from its target (ln; + = should take longer).
  const g = new Map(counted.map((j) => [j.id, Math.log(j.target / Math.max(j.wait, 1))]));
  // Resources many upgrades waited for: their makers.
  const systematic = new Map<string, number>();
  for (const res of new Set(counted.map((j) => j.waitedFor).filter((r): r is string => !!r && t.makers.has(r)))) {
    const group = counted.filter((j) => j.waitedFor === res);
    if (group.length < R.systematic.count) continue;
    const mean = group.reduce((s, j) => s + g.get(j.id)!, 0) / group.length;
    systematic.set(res, mean);
    const [lo, hi] = R.output.range;
    // Longer waits wanted → less of it made (and the other way round).
    const f = Math.min(hi, Math.max(lo, (next.output.get(res) ?? 1) * Math.exp(-step(`output:${res}`, mean))));
    next.output.set(res, f);
  }
  // The rest of every upgrade's miss: its own price.
  for (const j of counted) {
    const lines = t.prices.get(j.id);
    if (!lines) continue;
    const rest = g.get(j.id)! - (j.waitedFor ? (systematic.get(j.waitedFor) ?? 0) : 0);
    const [lo, hi] = priceRange(lines, R.price.range);
    const f = Math.min(hi, Math.max(lo, (next.price.get(j.id) ?? 1) * Math.exp(step(`price:${j.id}`, rest))));
    next.price.set(j.id, f);
  }
  return next;
}

// ---------------------------------------------------------------- the loop

export interface Iteration {
  n: number;
  error: number;
  game: number;
  furnaceAt: number | null;
  inBand: number;
  counted: number;
  missing: number;
  /** How many upgrades are at another place in the order than in the previous iteration. */
  moved: number;
  note: string;
}

export interface Result {
  best: { n: number; state: State; verdict: Verdict; order: string[] };
  history: Iteration[];
  start: GameData;
  tunables: Tunables;
}

/** A small seeded random generator (the same seed, the same run). */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The pump steps put where the prices of now need them: right before the
 * upgrade whose ore (with everything before it) would dig the mine deeper than
 * the pump keeps dry (the rest of the order stays as it is). Prices change the
 * ore the upgrades take, so a fixed order would leave the pump behind.
 */
export function placePumps(order: string[], data: GameData, pumpAwake: number): string[] {
  const flood = floodPlan(data, pumpAwake);
  if (!flood) return order;
  const defs = new Map(data.upgrades.map((u) => [u.id, u]));
  const out: string[] = [];
  let ore = 0;
  let level = 0;
  for (const id of order.filter((x) => !flood.steps.includes(x))) {
    const u = defs.get(id);
    const add = u ? u.costs.reduce((sum, c) => sum + c.amount * (flood.ore.get(c.res) ?? 0), 0) : 0;
    while (level < flood.steps.length && (ore + add > flood.oreDry[level] || u?.final)) out.push(flood.steps[level++]);
    out.push(id);
    ore += add;
  }
  return [...out, ...flood.steps.slice(level)];
}

/** Plays the order on the content. */
export function play(data: GameData, order: string[], rules: Rules): SimResult {
  const game = new Game(data);
  startAt(game, 0);
  return simulate(ordered(order), { maxHours: rules.tuning.run.hours, stuckHours: rules.tuning.run.stuckHours, game });
}

export function autoBalance(opts: {
  iterations: number;
  seed?: number;
  start?: GameData;
  rules?: Rules;
  /** A new order in every iteration (default: the one of the start). */
  reorder?: boolean;
  onIteration?: (it: Iteration) => void;
}): Result {
  const rules = opts.rules ?? loadRules();
  const start = opts.start ?? DATA;
  const rand = random(opts.seed ?? 1);
  const pumpAwake = rules.mine.pumpAwake;
  const first = buildForward({ data: start, pumpAwake });
  const firstOrder = first.order.map((e) => e.id);
  const t = tunables(start, rules, firstOrder);
  const big = bigOnes(start, firstOrder, rules.targets.bigShare.share);

  let state = fresh();
  let scale = new Map<string, number>();
  const verdicts: Verdict[] = [];
  const orders: string[][] = [];
  const history: Iteration[] = [];
  let best: Result['best'] | null = null;
  let lastRollback = 0; // the iteration of the last rollback: no stall check right after it
  const { iterations: stallN, improve } = rules.tuning.stall;

  for (let n = 1; n <= opts.iterations; n++) {
    const data = patchData(patchFor(state, t), start);
    const forward = opts.reorder && n > 1 ? buildForward({ data, pumpAwake }) : first;
    const order = placePumps(forward.order.map((e) => e.id), data, pumpAwake);
    const run = play(data, order, rules);
    const verdict = judge(run, order, data, rules, big, forward.stuck.length);
    verdicts.push(verdict);
    orders.push(order);
    const counted = verdict.judged.filter((j) => j.kind !== 'free');
    const it: Iteration = {
      n,
      error: verdict.error,
      game: verdict.game,
      furnaceAt: verdict.furnaceAt,
      inBand: counted.filter((j) => j.miss === 0).length,
      counted: counted.length,
      missing: verdict.missing,
      moved: n > 1 ? order.filter((id, i) => orders[n - 2][i] !== id).length : 0,
      note: verdict.stuckAt ? `stuck at ${verdict.stuckAt}` : '',
    };
    const before = best;
    if (!best || verdict.error < best.verdict.error) best = { n, state, verdict, order };

    // Back to the best so far, with new (random) step sizes: when this one went wild (more than
    // twice as bad as the best), or when the last iterations brought no real improvement on it.
    const errors = verdicts.map((x) => x.error);
    const window = Math.min(...errors.slice(-stallN));
    const earlier = errors.slice(0, -stallN);
    const wild = !!before && verdict.error > 2 * before.verdict.error;
    const stalled = n - stallN > lastRollback && earlier.length > 0 && window > (1 - improve) * Math.min(...earlier);
    if (wild || stalled) {
      const keys = [...[...t.prices.keys()].map((id) => `price:${id}`), ...[...t.makers.keys()].map((r) => `output:${r}`)];
      scale = new Map(keys.map((k) => [k, 0.5 + rand()]));
      state = correct(best.state, best.verdict, t, rules, scale);
      lastRollback = n;
      it.note = [it.note, `${wild ? 'more than twice as bad as the best' : `no ${Math.round(improve * 100)}% better in ${stallN} iterations`}: back to iteration ${best.n}, new step sizes`].filter(Boolean).join('; ');
    } else {
      state = correct(state, verdict, t, rules, scale);
    }
    history.push(it);
    opts.onIteration?.(it);
  }
  return { best: best!, history, start, tunables: t };
}

// ---------------------------------------------------------------- the proposal

export interface Change {
  kind: 'price' | 'output';
  /** Upgrade or node (part), and the resource. */
  where: string;
  res: string;
  from: number;
  to: number;
  why: string;
}

export interface Proposal {
  createdAt: string;
  iterations: number;
  seed: number;
  best: { iteration: number; error: number; game: number; furnaceAt: number | null };
  patch: Patch;
  changes: Change[];
  history: Iteration[];
}

export function proposal(r: Result, iterations: number, seed: number): Proposal {
  const patch = patchFor(r.best.state, r.tunables);
  const changes: Change[] = [];
  // Why: how it went with these values, in the best play.
  const judged = r.best.verdict.judged;
  const priceWhy = (id: string) => {
    const j = judged.find((x) => x.id === id);
    return j ? `with it: waited ${clock(j.wait)} (${j.kind}: ${clock(j.band[0])}-${clock(j.band[1])})` : 'not bought in the best play';
  };
  const outputWhy = (res: string) => {
    const group = judged.filter((j) => j.kind !== 'free' && j.waitedFor === res);
    if (!group.length) return 'with it: nothing waited for it';
    const ratio = Math.exp(group.reduce((sum, j) => sum + Math.log(Math.max(j.wait, 1) / j.target), 0) / group.length);
    return `with it: ${group.length} upgrades waited for it, ×${ratio.toFixed(2)} their aim on average`;
  };
  for (const [id, p] of Object.entries(patch.upgrades ?? {})) {
    for (const [res, to] of Object.entries(p.costs ?? {})) {
      const from = r.tunables.prices.get(id)!.find((c) => c.res === res)!.base;
      if (to !== from) changes.push({ kind: 'price', where: id, res, from, to, why: priceWhy(id) });
    }
  }
  for (const [res, lines] of r.tunables.makers) {
    const f = r.best.state.output.get(res);
    if (f === undefined || Math.abs(f - 1) < 1e-9) continue;
    for (const l of lines) {
      changes.push({ kind: 'output', where: l.part ? `${l.node}/${l.part}` : l.node, res, from: l.base, to: round3(l.base * f), why: outputWhy(res) });
    }
  }
  const v = r.best.verdict;
  return {
    createdAt: new Date().toISOString(),
    iterations,
    seed,
    best: { iteration: r.best.n, error: v.error, game: v.game, furnaceAt: v.furnaceAt },
    patch,
    changes,
    history: r.history,
  };
}

// ---------------------------------------------------------------- writing it into the content files

const CONTENT = fileURLToPath(new URL('../game/content/', import.meta.url));

/** Every bracket pair of a source text, outside strings and comments: open index → close index. */
function brackets(text: string): Map<number, number> {
  const pairs = new Map<number, number>();
  const stack: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      i = text.indexOf('\n', i);
      if (i < 0) break;
    } else if (ch === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      for (i++; i < text.length && text[i] !== ch; i++) if (text[i] === '\\') i++;
    } else if ('{[('.includes(ch)) stack.push(i);
    else if ('}])'.includes(ch)) pairs.set(stack.pop()!, i);
  }
  return pairs;
}

/** The innermost `{...}` or `(...)` around a position. */
function around(pairs: Map<number, number>, text: string, at: number): [number, number] | null {
  let best: [number, number] | null = null;
  for (const [open, close] of pairs) {
    if (open <= at && at < close && (text[open] === '{' || text[open] === '(') && (!best || open > best[0])) best = [open, close];
  }
  return best;
}

/** The object (or helper call) of an id: `{ id: 'x', ... }` or `helper('x', ...)`. */
function holder(pairs: Map<number, number>, text: string, id: string, within: [number, number] = [0, text.length]): [number, number] | null {
  for (const probe of [`id: '${id}'`, `('${id}'`]) {
    let at = text.indexOf(probe, within[0]);
    while (at >= 0 && at < within[1]) {
      const span = probe.startsWith('(') ? ([at, pairs.get(at)!] as [number, number]) : around(pairs, text, at);
      if (span && span[0] >= within[0] && span[1] <= within[1]) return span;
      at = text.indexOf(probe, at + 1);
    }
  }
  return null;
}

/** Sets the amount of `{ res: 'x', amount: N }` inside the holder's `key: [...]` (or anywhere in it, for a helper call). */
function setIn(text: string, pairs: Map<number, number>, span: [number, number], key: string, res: string, value: number): string | null {
  let area: [number, number] = span;
  const keyAt = [...text.slice(span[0], span[1]).matchAll(new RegExp(`\\b${key}:\\s*\\[`, 'g'))]
    .map((m) => span[0] + m.index! + m[0].length - 1)
    .find((open) => {
      const own = around(pairs, text, open);
      return own && own[0] === span[0];
    });
  if (keyAt !== undefined) area = [keyAt, pairs.get(keyAt)!];
  else if (text[span[0]] !== '(') return null;
  const re = new RegExp(`\\{\\s*res:\\s*'${res}',\\s*amount:\\s*(-?[0-9.]+)`, 'g');
  const found = [...text.slice(area[0], area[1]).matchAll(re)];
  if (found.length !== 1) return null;
  const m = found[0];
  const numAt = area[0] + m.index! + m[0].length - m[1].length;
  return text.slice(0, numAt) + String(value) + text.slice(numAt + m[1].length);
}

/** Writes a patch into the content files (in `dir`); what it can't place (values made by code) is listed. */
export function writeSource(patch: Patch, dir: string = CONTENT): { written: string[]; failed: string[] } {
  const written: string[] = [];
  const failed: string[] = [];
  const files = new Map<string, string>();
  const read = (name: string) => files.get(name) ?? files.set(name, readFileSync(dir + name, 'utf8')).get(name)!;
  const tryFiles = (names: string[], label: string, edit: (text: string) => string | null) => {
    for (const name of names) {
      const out = edit(read(name));
      if (out !== null) {
        files.set(name, out);
        written.push(label);
        return;
      }
    }
    failed.push(label);
  };
  for (const [id, p] of Object.entries(patch.upgrades ?? {})) {
    for (const [res, value] of Object.entries(p.costs ?? {})) {
      tryFiles(['node-upgrades.ts', 'upgrades.ts'], `${id} costs ${res} = ${value}`, (text) => {
        const pairs = brackets(text);
        const span = holder(pairs, text, id);
        return span ? setIn(text, pairs, span, 'costs', res, value) : null;
      });
    }
  }
  for (const [id, p] of Object.entries(patch.nodes ?? {})) {
    for (const side of ['needs', 'makes'] as const) {
      for (const [res, value] of Object.entries(p[side] ?? {})) {
        tryFiles(['nodes.ts'], `${id} ${side} ${res} = ${value}`, (text) => {
          const pairs = brackets(text);
          const span = holder(pairs, text, id);
          return span ? setIn(text, pairs, span, side, res, value) : null;
        });
      }
    }
    for (const [part, pp] of Object.entries(p.parts ?? {})) {
      for (const side of ['needs', 'makes'] as const) {
        for (const [res, value] of Object.entries(pp[side] ?? {})) {
          tryFiles(['nodes.ts'], `${id}/${part} ${side} ${res} = ${value}`, (text) => {
            const pairs = brackets(text);
            const node = holder(pairs, text, id);
            const span = node && holder(pairs, text, part, node);
            return span ? setIn(text, pairs, span, side, res, value) : null;
          });
        }
      }
    }
  }
  for (const [name, text] of files) writeFileSync(dir + name, text);
  return { written, failed };
}

/** The values of a patch that the content (as loaded now) doesn't hold. */
export function mismatches(patch: Patch, data: GameData = DATA): string[] {
  const out: string[] = [];
  for (const [id, p] of Object.entries(patch.upgrades ?? {})) {
    for (const [res, value] of Object.entries(p.costs ?? {})) {
      const got = data.upgrades.find((u) => u.id === id)?.costs.find((c) => c.res === res)?.amount;
      if (got !== value) out.push(`${id} costs ${res}: ${got} instead of ${value}`);
    }
  }
  for (const [id, p] of Object.entries(patch.nodes ?? {})) {
    const c = data.converters.find((x) => x.id === id);
    for (const [res, value] of Object.entries(p.makes ?? {})) {
      const got = c?.makes.find((m) => m.res === res)?.amount;
      if (got !== value) out.push(`${id} makes ${res}: ${got} instead of ${value}`);
    }
    for (const [part, pp] of Object.entries(p.parts ?? {})) {
      for (const [res, value] of Object.entries(pp.makes ?? {})) {
        const got = c?.parts?.find((x) => x.id === part)?.makes?.find((m) => m.res === res)?.amount;
        if (got !== value) out.push(`${id}/${part} makes ${res}: ${got} instead of ${value}`);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- command line

function clock(seconds: number): string {
  if (!Number.isFinite(seconds)) return '∞';
  const s = Math.round(seconds);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
const pct = (v: number | null) => (v === null ? '-' : `${Math.round(v * 100)}%`);

/** Writes a proposal's values into the content files, then checks them in a fresh process. */
function apply(file: string) {
  const p = JSON.parse(readFileSync(file, 'utf8')) as Proposal;
  const { written, failed } = writeSource(p.patch);
  console.log(`Written into the content files: ${written.length} values.`);
  if (failed.length) console.log(`Not written (made by code, or not found): ${failed.join('; ')}`);
  try {
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--verify', file], { stdio: 'inherit' });
  } catch {
    console.log('⚠ The check found values that differ (see above).');
  }
  console.log('Run npm test: the content tests check the rules.');
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
  if (arg('verify')) {
    const bad = mismatches((JSON.parse(readFileSync(arg('verify')!, 'utf8')) as Proposal).patch);
    console.log(bad.length ? `Differ: ${bad.join('; ')}` : 'Checked: the content holds every value of the proposal.');
    process.exit(bad.length ? 1 : 0);
  }
  if (arg('apply')) {
    apply(arg('apply')!);
    return;
  }
  const iterations = Number(arg('iterations') ?? 10);
  const seed = Number(arg('seed') ?? 1);
  const start = arg('patch') ? patchData(loadPatch(arg('patch')!)) : DATA;
  const started = Date.now();
  console.log(`Automatic balance: ${iterations} iterations. Error: how far the waits are from their bands, plus the game's length and the Furnace's place (0 = all on target).`);
  console.log('');
  console.log('   #     Error       Game   Furnace   In band   Not bought   Order moved');
  const result = autoBalance({
    iterations,
    seed,
    start,
    reorder: args.includes('--reorder'),
    onIteration: (it) =>
      console.log(
        `${String(it.n).padStart(4)}  ${it.error.toFixed(3).padStart(8)}  ${clock(it.game).padStart(9)}  ${pct(it.furnaceAt).padStart(8)}  ${`${it.inBand}/${it.counted}`.padStart(8)}  ${String(it.missing).padStart(11)}  ${String(it.moved).padStart(12)}${it.note ? `   ${it.note}` : ''}`,
      ),
  });
  const p = proposal(result, iterations, seed);
  const v = result.best.verdict;
  console.log('');
  console.log(`Best: iteration ${p.best.iteration} (error ${p.best.error.toFixed(3)}): ${clock(v.game)} awake, the Furnace at ${pct(v.furnaceAt)}, ${v.judged.filter((j) => j.kind !== 'free' && j.miss === 0).length} waits in their bands.`);
  const counted = v.judged.filter((j) => j.kind !== 'free');
  const kinds = (['small', 'big', 'pause', 'final'] as const).map((k) => `${counted.filter((j) => j.kind === k).length} ${k}`).join(', ');
  console.log(`Its upgrades: ${kinds}; their bands add up to ${clock(counted.reduce((s, j) => s + j.band[0], 0))}-${clock(counted.reduce((s, j) => s + j.band[1], 0))} (the game: ${clock(loadRules().targets.game.time[0])}-${clock(loadRules().targets.game.time[1])}).`);
  console.log('');
  console.log('Its waits (awake): upgrade, kind, wait, aimed for, band, waited for:');
  for (const j of v.judged) {
    if (j.kind === 'free') continue;
    const mark = j.miss === 0 ? ' ' : j.wait > j.band[1] ? '↑' : '↓';
    const found = j.found.length ? `  (found ${j.found.join(', ')})` : '';
    console.log(`  ${mark} ${j.name.slice(0, 32).padEnd(32)} ${j.kind.padEnd(5)} ${clock(j.wait).padStart(8)}  ${clock(j.target).padStart(8)}  ${clock(j.band[0])}-${clock(j.band[1])}  ${(j.waitedFor ?? '-').padEnd(10)}${found}`);
  }
  console.log('  (↑: waits longer than its band, ↓: shorter)');
  console.log('');
  console.log(`Changes (${p.changes.length}): what → to what, and why:`);
  for (const c of p.changes) {
    console.log(`  ${c.kind === 'price' ? 'price ' : 'output'} ${c.where.padEnd(24)} ${c.res.padEnd(8)} ${String(c.from).padStart(7)} → ${String(c.to).padEnd(7)} ${c.why}`);
  }
  mkdirSync('.balance', { recursive: true });
  const file = `.balance/auto-${p.createdAt.replace(/[:.]/g, '-')}.json`;
  writeFileSync(file, JSON.stringify(p, null, 2));
  copyFileSync(file, '.balance/last.json');
  console.log('');
  console.log(`Saved: ${file} (and .balance/last.json). (${((Date.now() - started) / 1000).toFixed(0)} s)`);
  if (!p.changes.length) return;
  let yes = args.includes('--yes');
  if (!yes && !args.includes('--no') && process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    yes = /^(y|i|igen|yes)$/i.test((await rl.question('Write these values into the content files? [y/N] ')).trim());
    rl.close();
  }
  if (yes) apply(file);
  else console.log(`Not written. Later: npm run auto -- --apply ${file}`);
}

if (import.meta.main) await main();

