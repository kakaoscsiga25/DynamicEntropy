// Offline balance tool:  npm run balance [-- options]
//
// How hard is every upgrade? Two runs, one from each end of the game.
//
// Backward: start from the final world (every upgrade bought) and take it apart:
//   1. For every upgrade still in the world, measure how many ticks its cost
//      takes in the world WITHOUT it (that's where the player saves up for it).
//   2. The one that takes the longest is the last one of the game: put it on a
//      stack with its tick count and take it out of the world.
//   3. Again, until the world is empty. Read backwards, the stack is an order to
//      play the game in, with a "difficulty" (ticks) for every upgrade: what it
//      costs if you need it right now, from nothing.
//
// Forward: start from nothing (no upgrade bought) and build it up:
//   1. Measure every upgrade that can be bought now (what it requires is there).
//   2. Buy the one that's ready first; a clock adds up its ticks.
//   3. Again, until the final upgrade. Savings: while you save up for one
//      upgrade, everything else trickles into storage in the background (every
//      cost resource at least at the same share of its best speed, as high as
//      the world allows them all at once; nodes that would stand idle make more
//      on top), up to the storage limit. An upgrade pays from the savings
//      first: only the rest has to be made.
// Where the two orders differ, that's a balance question (e.g. seeds: slow on
// demand, but they pile up during the game).
//
// The world is ideal and frozen (rules agreed with the designer, 2026-12-07):
//   - Only the waking world: you never fall asleep and Stamina never runs out.
//     Upgrades paid only from the sleep side (Insight, Moonstone) are left out
//     (not bought at all); sleep-made costs of other upgrades are shown but not counted.
//   - Stocks never change: they are full (so growth works at its best),
//     bad things (Injuries, Stress...) are 0, living stocks (fish, sheep) are half
//     full (they breed fastest then). Every condition (at least / at most) holds.
//   - Productivity and pace are 100%, tools are sharp, nothing fades.
//   - Everything is going already: the starters (Start a fire, Garden, Wild
//     fermentation, Tame a wild sheep, Catch fry) are switched off.
//   - A node may only use what the others make: each cost resource is made by
//     the chain of nodes behind it, every node at most at full speed. The
//     solver (lp.ts) finds the fastest way, with every maker of a resource
//     working together.
//   - The Field's harvest counts with full Soil (×3), but fallow gives Soil back
//     as if the Soil were worn out (empty). A split node (the Field) runs its
//     parts like separate ways of working: together at most all the time, the
//     solver sets the slider (all to wheat but the fallow the Soil needs...).
//   - Fires: the Fireplace keeps 80°, the Furnace 220° (two temperatures cover
//     every work, see the content test). Before the Furnace is built, the
//     Fireplace does the 220° work too (or as hot as it gets). Steady heat: a
//     fire gets its heat at the end of a cycle and cools till the next one; a
//     node only works if the whole swing stays in its range (so the Fireplace,
//     210° at most, can't smelt iron: that takes the Furnace).
//   - The stable fire is a state (◆), not an upgrade: its starter lights the
//     Fireplace, it warms up, then it burns at 80° all the time. Before it, no
//     heat at all. Its 80° wood is upkeep, a rate: from then on every plan
//     (in both runs, the background too) leaves at least that much wood per
//     tick for it; work at 80° costs no more wood, hotter only the extra.
//     It's placed like a milestone.
//   - Every cost resource is measured on its own (ticks per resource). Two
//     resources whose chains share a node can't be made at the same time:
//     they add up. The upgrade's time is the longest of the rest.
//   - An upgrade is only taken out when nothing left in the world needs it:
//     its `requires`, a node it builds (also the node an upgrade sits on), or
//     the storage room a cost needs.
//   - Milestones (the Furnace) aren't ranked by their own cost. One stays in the
//     world as long as something left still really needs it: requires it, sits
//     on its node, or its cost takes over 100× longer without it (or can't be
//     made). Then it goes on the stack, measured in that world: in game order it
//     comes right before the first upgrade that needs it. Forward: it's bought
//     right before the first pick that needs it (that one is measured with it,
//     and is ready only after the milestones it needs: their time counts).
//   - The final upgrade comes last in both runs.
//   - This is the waking balance only. Injuries and disease, Stamina, sleep,
//     the non-linear (growing) production and the starters get balances of
//     their own later.
//
// Options:
//   --explain ID[,ID...]   also show how the costs of these upgrades are made (nodes,
//                          share of time) and, forward, where their savings came from.
//                          ID: the number in the tables (its place in the content),
//                          or the content's id (bigger_field).
//   --patch FILE           play a patched copy of the content (see data.ts)
//   --json                 print both runs as JSON instead of the tables

import { Game, TICKS_PER_SECOND, type Converter, type Recipe, type Upgrade } from '../game/engine.ts';
import type { GameData, UpgradeDef } from '../game/defs.ts';
import { DATA } from '../game/content/index.ts';
import { maximize } from './lp.ts';
import { dataFromArgs } from './data.ts';

// ---------------------------------------------------------------- rules

/** The two fixed fire temperatures. */
export const LOW_HEAT = 80;
export const HIGH_HEAT = 220;
/** Bad things: kept at 0. What the nodes make of them isn't counted. */
export const NEGATIVE = new Set(['tiredness', 'stress', 'insomnia', 'gloom', 'injury', 'disease', 'mine_water']);
/** Free while awake. Costs paid in it take 0 ticks; how much a chain uses is shown. */
export const STAMINA = 'stamina';

/**
 * Starters (marked in the content): nodes only there to get something going
 * that then keeps itself alive (the fire, the Forest, the yeast Starter, the
 * flock, the pond). In the ideal world everything is going already: they're
 * switched off. (They get a balance of their own later.)
 */
export const STARTERS = new Set(DATA.converters.filter((c) => c.starter).map((c) => c.id));

/**
 * States: not upgrades, but something the game has to get to. The stable fire:
 * the Fireplace lit (by its starter), warmed up, and kept burning from then on
 * (its wood is upkeep). Before it, nothing that needs heat works.
 */
export const STABLE_FIRE = 'stable_fire';
export const STATES: UpgradeDef[] = [{ id: STABLE_FIRE, name: 'Stable fire', costs: [], changes: [] }];
const isState = (id: string) => STATES.some((s) => s.id === id);

/** Milestones (states first): placed where the game first really needs them, not by their own cost. */
export const MILESTONES = [STABLE_FIRE, 'build_furnace'];

/**
 * The pump works only while you're awake (it takes Stamina), the water seeps in
 * at night too: it pumps about half the time.
 */
export const PUMP_AWAKE = 0.5;

/** The milestones of a content: the ones above, and the pump steps that keep the mine dry. */
export function milestonesOf(data: GameData, pumpAwake = PUMP_AWAKE): string[] {
  return [...MILESTONES, ...(floodPlan(data, pumpAwake)?.steps ?? [])];
}

// ---------------------------------------------------------------- the mine floods

/**
 * A mine that floods: it digs deeper as it goes (more ore down there), and only
 * works while the water in it stays low; the water seeps in faster the deeper
 * it is, a pump takes it out, and the pump's upgrades (steps) pump more. The
 * ideal world doesn't see this (bad things like the water are 0 there), so the
 * pump steps are milestones placed by depth: a step is needed once the ore the
 * upgrades take (in all, so far) digs the mine deeper than the pump keeps dry.
 */
export interface FloodPlan {
  /** The pump's steps, in order. */
  steps: string[];
  /** How deep the mine stays dry, and the ore it has given by then, with 0, 1, 2... steps. */
  depthDry: number[];
  oreDry: number[];
  /** Ore in one of a resource (iron: 2, a tool: 4). */
  ore: Map<string, number>;
  /** How deep the mine is after giving this much ore. */
  depth(ore: number): number;
}

export function floodPlan(data: GameData, pumpAwake = PUMP_AWAKE): FloodPlan | null {
  const seconds = (c: { cycle?: number }) => c.cycle ?? 1;
  for (const mine of data.converters) {
    const g = mine.growth;
    if (!g || g.shape === 'logistic') continue;
    const dig = mine.makes.find((m) => m.res === g.res && m.byproduct && (m.amount ?? 0) > 0);
    const dry = mine.needs.find((n) => !n.amount && n.atMost !== undefined);
    const out = mine.makes.find((m) => !m.byproduct && (m.amount ?? 0) > 0);
    if (!dig || !dry || !out) continue;
    const water = dry.res;
    const seep = data.converters.find((c) => c.growth?.res === g.res && c !== mine && c.makes.some((m) => m.res === water));
    const pump = data.converters.find((c) => c.needs.some((n) => n.res === water && (n.amount ?? 0) > 0));
    if (!seep || !pump) continue;
    // Water per second for every meter; what the pump takes out per second, with each step.
    const perMeter = ((seep.makes.find((m) => m.res === water)!.amount ?? 0) * (seep.growth!.perUnit ?? 0)) / seconds(seep);
    const pumpLine = (list: { res: string; amount?: number }[] | undefined) => (list ?? []).find((n) => n.res === water)?.amount ?? 0;
    const steps = data.upgrades.filter((u) => u.changes.some((ch) => ch.converter === pump.id && pumpLine(ch.needs) > 0));
    let rate = pumpLine(pump.needs) / seconds(pump);
    const deepest = data.resources.find((r) => r.id === g.res)?.max ?? Infinity;
    const depthDry = [Math.min(deepest, (pumpAwake * rate) / perMeter)];
    for (const u of steps) {
      rate += pumpLine(u.changes.find((ch) => ch.converter === pump.id)!.needs) / seconds(pump);
      depthDry.push(Math.min(deepest, (pumpAwake * rate) / perMeter));
    }
    // Ore given by the time it's that deep: every cycle `a` ore × (1 + k·depth), `b` deeper.
    const a = out.amount!;
    const b = dig.amount!;
    const k = g.perUnit ?? 0;
    const oreAt = (d: number) => (a / b) * (d + (k * d * d) / 2);
    const depth = (o: number) => (k > 0 ? (-1 + Math.sqrt(1 + (2 * k * o * b) / a)) / k : (o * b) / a);
    // Ore in a unit of a resource: through the main makers (iron: the smelter's 2 ore).
    const ore = new Map<string, number>([[out.res, 1]]);
    const oreIn = (res: string, depthLeft = 4): number => {
      if (ore.has(res)) return ore.get(res)!;
      if (depthLeft === 0) return 0;
      const maker = data.converters.find((c) => !c.decay && c.makes.some((m) => m.res === res && !m.byproduct && (m.amount ?? 0) > 0));
      if (!maker) return 0;
      const made = maker.makes.find((m) => m.res === res)!.amount!;
      const total = maker.needs.reduce((s, n) => s + (n.amount ?? 0) * oreIn(n.res, depthLeft - 1), 0) / made;
      return total;
    };
    for (const r of new Set(data.upgrades.flatMap((u) => u.costs.map((c) => c.res)))) {
      const v = oreIn(r);
      if (v > 0) ore.set(r, v);
    }
    return { steps: steps.map((u) => u.id), depthDry, oreDry: depthDry.map(oreAt), ore, depth };
  }
  return null;
}

/** Ore an upgrade's costs take (through iron and tools). */
const oreOf = (flood: FloodPlan | null, u: UpgradeDef | undefined) => (flood && u ? u.costs.reduce((s, c) => s + c.amount * (flood.ore.get(c.res) ?? 0), 0) : 0);

/** The pump steps needed for this much ore (in all), on top of the ones bought; and why. */
function pumpNeeds(flood: FloodPlan | null, ore: number, level: number): { steps: string[]; why: string } {
  if (!flood) return { steps: [], why: '' };
  let need = level;
  while (need < flood.steps.length && flood.oreDry[need] < ore) need++;
  const why = `the mine would flood: ${Math.round(flood.depth(ore))} m deep, the pump keeps ${Math.round(flood.depthDry[level])} m dry`;
  return { steps: flood.steps.slice(level, need), why };
}
/** "Really needs" a milestone: without it, a cost takes more than this many times longer (or can't be made). */
export const MILESTONE_NEED = 100;

const TINY = 1e-9;

// ---------------------------------------------------------------- the world

/** One way a node can run (with or without a fire's boost, an optional input; a fire at a temperature). */
export interface Variant {
  node: string;
  label: string;
  /** Per tick at full speed: + made, − used. Only resources that count (no Stamina, no bad things, no heat). */
  flow: Map<string, number>;
  /** Stamina used per tick (free, only shown). */
  stamina: number;
  /** Temperature ranges a fire must be in while it runs. */
  heat: [number, number][];
  /**
   * Fires: the temperature it keeps (on average) and the wood per cycle that
   * takes; it swings between `low` (cooled down, just before the next load of
   * wood) and `high` (right after it, at most the fire's limit).
   */
  fire?: { temp: number; throttle: number; low: number; high: number };
}

export interface World {
  bought: ReadonlySet<string>;
  game: Game;
  variants: Variant[];
  /** Burnt all the time once the fire is stable (per tick): taken from the background. */
  upkeep: Map<string, number>;
}

/** Is it a fire (a node with a fuel slider that makes heat)? */
const isFire = (c: Converter) => !!c.def.throttle && c.makes.some((r) => r.resource.def.heat);
/** A fire that only burns on embers (the Fireplace): it has to be lit, by its starter. */
const needsEmbers = (c: Converter) => c.needs.some((r) => r.resource.def.heat && r.atLeast > 0);

/** The game with these upgrades bought (and states reached), frozen in its ideal state. */
export function buildWorld(bought: ReadonlySet<string>, data: GameData = DATA): World {
  const game = new Game(data);
  // In content order: a node's upgrades build on each other in the order they're listed.
  for (const u of game.upgrades) if (bought.has(u.id)) u.apply();
  freeze(game);
  // The Fireplace only burns once the fire is stable (lit, and kept going).
  const lit = bought.has(STABLE_FIRE);
  const fires = game.converters.filter((c) => !c.locked && isFire(c) && (lit || !needsEmbers(c)));
  const variants: Variant[] = [];
  const upkeep = new Map<string, number>();
  for (const c of game.converters) {
    if (!counts(c)) continue;
    const at = fires.indexOf(c);
    if (at >= 0) {
      // The first fire (Fireplace) keeps 80°, the second (Furnace) 220°; a lone one does both.
      const temps = fires.length > 1 ? [at === 0 ? LOW_HEAT : HIGH_HEAT] : [LOW_HEAT, HIGH_HEAT];
      // A stable fire burns all the time at 80°: that wood is upkeep, using it costs only the extra.
      variants.push(...fireVariants(c, temps, needsEmbers(c) ? upkeep : undefined));
    } else if (!isFire(c)) {
      variants.push(...nodeVariants(c));
    }
  }
  return { bought, game, variants, upkeep };
}

/** Every stock at its best: full, bad things 0, living stocks half full, awake, fires out (handled apart). */
function freeze(game: Game): void {
  const living = new Set(game.converters.filter((c) => c.growth?.shape === 'logistic').map((c) => c.growth!.resource.id));
  for (const r of game.resources) {
    if (NEGATIVE.has(r.id) || r.def.dream || r.def.asleep || r.def.heat) r.amount = 0;
    else if (living.has(r.id)) r.amount = r.max / 2;
    else r.amount = r.max;
  }
}

/** Does this node take part in the waking world? */
function counts(c: Converter): boolean {
  if (c.locked || c.dreams || c.needsAsleep || c.def.decay || c.def.starter) return false;
  // Nodes that use up something bad (medicine, dressing wounds, the pump): with none of it, they can't run.
  return !c.needs.some((r) => r.amount > 0 && !r.optional && NEGATIVE.has(r.resource.id));
}

/** What an output line makes per cycle: main outputs with growth (full stocks), Productivity and the boost. */
function made(c: Converter, r: Recipe, boost = 1): number {
  // Refill lines (fallow) as if the stock were empty: no refill factor here.
  const base = r.amount * c.lineScale(r) * r.perFactor();
  return r.byproduct ? base : base * c.outputFactor() * boost;
}

function makeVariant(c: Converter, label: string, opts: { boosted?: boolean; extra?: boolean } = {}): Variant {
  const boost = opts.boosted ? c.def.boost : undefined;
  const ticks = c.cycleTicks / (boost?.speed ?? 1);
  const v: Variant = { node: c.id, label, flow: new Map(), stamina: 0, heat: [] };
  // (A split node's other parts are off in this way of running: nothing to add.)
  const add = (res: string, perCycle: number) => perCycle !== 0 && v.flow.set(res, (v.flow.get(res) ?? 0) + perCycle / ticks);
  for (const r of c.needs) {
    if (r.heat) {
      v.heat.push([r.atLeast, r.atMost]);
      continue;
    }
    // Conditions hold, clothes aren't needed (no Injuries), fuel is a dream thing.
    if (r.amount <= 0 || r.protects || r.fuel !== null) continue;
    const id = r.resource.id;
    if (r.optional && r.yields) {
      if (!opts.extra) continue;
      const take = c.inAmount(r);
      add(id, -take);
      add(r.yields.resource.id, take * r.yields.amount);
    } else if (id === STAMINA) {
      v.stamina += c.inAmount(r) / ticks;
    } else {
      add(id, -c.inAmount(r)); // (also the Soil the crops use: it must be made)
    }
  }
  for (const r of c.makes) {
    if (r.amount <= 0 || r.resource.id === STAMINA || r.resource.def.heat || NEGATIVE.has(r.resource.id)) continue;
    add(r.resource.id, made(c, r, boost?.output ?? 1));
  }
  if (boost) v.heat.push(boost.heat);
  return v;
}

/**
 * A node, with or without its fire boost and its optional input (ash on the
 * compost...). A split node (the Field): one way per part, the whole node on
 * that part; they share the node's time, so the solver sets the slider.
 */
function nodeVariants(c: Converter): Variant[] {
  const withExtra = c.needs.some((r) => r.optional && r.yields && r.amount > 0);
  const out: Variant[] = [];
  const parts = c.parts.length ? c.parts.map((_, i) => i) : [null];
  for (const part of parts) {
    if (part !== null) c.shares = c.parts.map((_, j) => (j === part ? 1 : 0));
    for (const boosted of c.def.boost ? [false, true] : [false]) {
      for (const extra of withExtra ? [false, true] : [false]) {
        const label = c.name + (part !== null ? `: ${c.parts[part].name}` : '') + (boosted ? ' (by a fire)' : '') + (extra ? ' (+ optional)' : '');
        out.push(makeVariant(c, label, { boosted, extra }));
      }
    }
  }
  return out;
}

/**
 * A fire kept at each temperature: the wood per cycle that takes (or all it can
 * burn). Its heat comes when a cycle ends, then it cools till the next one: it
 * swings between `high` (at most its limit) and `low`. With `upkeep`, it's the
 * stable fire: it burns at the first temperature all the time (that wood goes
 * into `upkeep`), so running it costs only the wood above that.
 */
function fireVariants(c: Converter, temps: number[], upkeep?: Map<string, number>): Variant[] {
  const line = c.makes.find((r) => r.resource.def.heat)!;
  const fire = line.resource;
  const t = c.def.throttle!;
  const seconds = c.cycleTicks / TICKS_PER_SECOND;
  // It settles where the heat it gives = the heat it loses (a share of the temperature per second).
  c.throttle = 1;
  const perWood = made(c, line) / seconds / Math.max(TINY, fire.fadeRate);
  const left = Math.exp(-fire.fadeRate * seconds); // what's left of the heat after a cycle
  const variants = temps.map((want) => {
    let throttle = want / perWood;
    let temp = want;
    if (throttle > t.max) {
      throttle = t.max;
      temp = Math.min(fire.max, perWood * t.max);
    }
    c.throttle = throttle;
    const high = Math.min(fire.max, made(c, line) / (1 - left));
    const low = high * left;
    const v = makeVariant(c, `${c.name} at ${Math.round(low)}–${Math.round(high)}°`);
    v.fire = { temp, throttle, low, high };
    return v;
  });
  if (upkeep) {
    // The stable fire's own burning (at the first temperature) is paid all the time, not per use.
    const base = new Map([...variants[0].flow].filter(([, f]) => f < 0));
    for (const [res, f] of base) upkeep.set(res, (upkeep.get(res) ?? 0) - f);
    for (const v of variants) {
      for (const [res, f] of base) {
        const rest = (v.flow.get(res) ?? 0) - f;
        if (Math.abs(rest) > TINY) v.flow.set(res, rest);
        else v.flow.delete(res);
      }
    }
  }
  return variants;
}

/** A fire serves a range if its whole swing stays in it (steady heat). */
const serves = (fire: Variant, [lo, hi]: [number, number]) => !!fire.fire && fire.fire.low >= lo - TINY && fire.fire.high <= hi + TINY;

// ---------------------------------------------------------------- how fast a resource can be made

export interface Chain {
  /** Made per tick at most. 0: it can't be made in this world. */
  rate: number;
  /** The ways of running that take part, with their share of time (0..1). */
  running: { v: Variant; x: number }[];
  /** Stamina used per tick. */
  stamina: number;
}

const chainCache = new Map<string, Chain>();

/** The ways of running that can help make these resources: their makers, the makers of their inputs... and the fires they need. */
function upstream(world: World, targets: Iterable<string>): Variant[] {
  const want = new Set(targets);
  const picked: Variant[] = [];
  for (let grew = true; grew; ) {
    grew = false;
    for (const v of world.variants) {
      if (picked.includes(v)) continue;
      const helps = [...v.flow].some(([res, f]) => f > 0 && want.has(res)) || picked.some((p) => p.heat.some((h) => serves(v, h)));
      if (!helps) continue;
      picked.push(v);
      grew = true;
      for (const [res, f] of v.flow) if (f < 0) want.add(res);
    }
  }
  return picked;
}

/**
 * The rules every plan keeps (each row: row · x ≤ limit): a node runs at most
 * all the time (its ways of running share that), nothing is used faster than
 * it's made, and the stable fire's wood (upkeep) is left over too (except the
 * `open` resources: the caller has its own rows for them), and a node that
 * needs heat only runs while a fire in its range burns.
 */
function rules(picked: Variant[], open: ReadonlySet<string>, upkeep: ReadonlyMap<string, number>): { rows: number[][]; limits: number[] } {
  const rows: number[][] = [];
  const limits: number[] = [];
  for (const node of new Set(picked.map((v) => v.node))) {
    rows.push(picked.map((v) => (v.node === node ? 1 : 0)));
    limits.push(1);
  }
  for (const res of new Set(picked.flatMap((v) => [...v.flow.keys()]))) {
    if (open.has(res)) continue;
    // made − used ≥ upkeep (0 for most)
    rows.push(picked.map((v) => -(v.flow.get(res) ?? 0)));
    limits.push(-(upkeep.get(res) ?? 0));
  }
  picked.forEach((v, i) => {
    for (const h of v.heat) {
      rows.push(picked.map((f, j) => (j === i ? 1 : 0) - (serves(f, h) ? 1 : 0)));
      limits.push(0);
    }
  });
  return { rows, limits };
}

/** The fastest way to make a resource: every node at most at full speed, none uses more than the others make. */
export function bestRate(world: World, target: string): Chain {
  // Only the nodes behind the target matter.
  const picked = upstream(world, [target]);
  const fireKey = (v: Variant) => (v.fire ? `${v.fire.temp}/${v.fire.low}/${v.fire.high}` : '');
  const key =
    target + '|' + [...world.upkeep].join(',') + '|' +
    picked.map((v) => `${v.node}:${v.label}:${[...v.flow].map(([r, f]) => r + f.toPrecision(12)).join(',')}:${v.heat.join(';')}:${fireKey(v)}`).join('|');
  const cached = chainCache.get(key);
  if (cached) return cached;

  const n = picked.length;
  const { rows, limits } = rules(picked, new Set([target]), world.upkeep);
  // The most of the target; a tiny cost for every node, so nothing runs that isn't needed.
  const objective = picked.map((v) => (v.flow.get(target) ?? 0) - TINY);
  const result = maximize(objective, rows, limits);
  const x = result?.x ?? new Array<number>(n).fill(0);
  const chain: Chain = { rate: 0, running: [], stamina: 0 };
  picked.forEach((v, i) => {
    if (x[i] <= TINY) return;
    chain.rate += (v.flow.get(target) ?? 0) * x[i];
    chain.stamina += v.stamina * x[i];
    chain.running.push({ v, x: x[i] });
  });
  // The stable fire's wood comes first: only the rest is for the target.
  chain.rate -= world.upkeep.get(target) ?? 0;
  if (!result || chain.rate < TINY) chain.rate = 0;
  chainCache.set(key, chain);
  return chain;
}

/** Resources this world can make at all (each maker's inputs and fire can be had). */
export function producible(world: World): Set<string> {
  const have = new Set<string>();
  const ready = (v: Variant) => [...v.flow].every(([res, f]) => f >= 0 || have.has(res));
  for (let grew = true; grew; ) {
    grew = false;
    for (const v of world.variants) {
      if (!ready(v) || !v.heat.every((h) => world.variants.some((f) => serves(f, h) && ready(f)))) continue;
      for (const [res, f] of v.flow) {
        if (f > 0 && !have.has(res)) {
          have.add(res);
          grew = true;
        }
      }
    }
  }
  return have;
}

/** What trickles in while you work on something else. */
export interface Background {
  /** Every resource is made at least at this share (0..1) of its best speed, all at once. */
  share: number;
  /** Made per tick (only the resources that can be made in this world). */
  rate: Map<string, number>;
}

/**
 * The background: all the resources at once. First every one at the same share
 * of its best speed, that share as high as the world allows (the nodes they
 * share split their time); then the nodes that would stand idle make more on
 * top (seeds: Eat fruit has nothing else to do).
 */
export function background(world: World, resources: Iterable<string>): Background {
  const best = new Map<string, number>();
  for (const res of resources) {
    const rate = bestRate(world, res).rate;
    if (rate > 0) best.set(res, rate);
  }
  if (best.size === 0) return { share: 0, rate: new Map() };
  const res = [...best.keys()];
  const picked = upstream(world, res);
  const n = picked.length;
  const k = res.length;
  // Variables: how much each way runs (n), every resource's own share (k), the common share (the last one).
  const { rows, limits } = rules(picked, new Set(res), world.upkeep);
  for (const row of rows) row.push(...new Array<number>(k + 1).fill(0));
  const nodes = new Array<number>(n).fill(0);
  res.forEach((r, i) => {
    const shares = (set: [number, number][]) => {
      const line = new Array<number>(k + 1).fill(0);
      for (const [at, value] of set) line[at] = value;
      return line;
    };
    // Its share is what's really made (after the stable fire's wood): own · best − made ≤ −upkeep.
    rows.push([...picked.map((v) => -(v.flow.get(r) ?? 0)), ...shares([[i, best.get(r)!]])]);
    limits.push(-(world.upkeep.get(r) ?? 0));
    // None below the common share: common − own ≤ 0. And at most all: own ≤ 1.
    rows.push([...nodes, ...shares([[i, -1], [k, 1]])]);
    limits.push(0);
    rows.push([...nodes, ...shares([[i, 1]])]);
    limits.push(1);
  });
  // The common share counts far more than anything on top of it.
  const result = maximize([...picked.map(() => -TINY), ...res.map(() => 1), 1000 * k], rows, limits);
  const x = result?.x ?? new Array<number>(n + k + 1).fill(0);
  const rate = new Map<string, number>();
  for (const r of res) {
    const made = picked.reduce((s, v, i) => s + (v.flow.get(r) ?? 0) * x[i], 0);
    // What the stable fire burns all the time comes out of it.
    rate.set(r, Math.max(0, made - (world.upkeep.get(r) ?? 0)));
  }
  return { share: Math.min(1, x[n + k]), rate };
}

// ---------------------------------------------------------------- one upgrade

export type RowKind = 'made' | 'stamina' | 'sleep' | 'impossible' | 'noRoom';

export interface Row {
  res: string;
  amount: number;
  kind: RowKind;
  /** Ticks to make what's missing (Infinity: never; 0: free, saved up or not counted). */
  ticks: number;
  /** Ticks to make all of it from nothing. */
  full: number;
  /** Taken from the savings (forward run). */
  saved: number;
  chain: Chain | null;
}

export interface Entry {
  id: string;
  /** With the node it's listed on (there are several Work gloves). */
  name: string;
  rows: Row[];
  /** Rows that add up (their chains share a node); every group runs in parallel with the others. */
  groups: Row[][];
  /** The upgrade's time: the longest group (a group: the sum of its rows). */
  ticks: number;
  stamina: number;
  /** Upgrades that need this one (they come later in the game). */
  neededBy: Set<string>;
  /** Milestones: what needs it first, and the biggest slowdown without it before that. */
  milestone?: { by: string; why: string; before?: string };
  /** Forward run: the game time when it's bought (ticks). */
  clock?: number;
  /** Forward run: what trickled into the savings per tick while it was saved up for. */
  trickle?: ReadonlyMap<string, number>;
  /** States: how it's reached and kept. */
  notes?: string[];
  flags: string[];
}

/** How long an upgrade's cost takes in a world (the world without it), paying from the savings first. */
export function measure(world: World, def: UpgradeDef, sleepSide: ReadonlySet<string>, savings?: ReadonlyMap<string, number>): Entry {
  return def.id === STABLE_FIRE ? stableFire(world, def, sleepSide, savings) : measureCosts(world, def, sleepSide, savings);
}

/**
 * The stable fire: its starter lights the Fireplace, then it warms up at full
 * wood until it doesn't drop below its 80° swing any more. Its cost: the wood
 * for that; at least as long as lighting and warming up take.
 */
function stableFire(world: World, def: UpgradeDef, sleepSide: ReadonlySet<string>, savings?: ReadonlyMap<string, number>): Entry {
  const game = world.game;
  const fp = game.converters.find((c) => isFire(c) && needsEmbers(c))!;
  const heat = fp.makes.find((r) => r.resource.def.heat)!;
  const starter = game.converters.find((c) => c.def.starter && c.makes.some((r) => r.resource === heat.resource))!;
  const fuel = (c: Converter, cycles: number, into: Map<string, number>) => {
    for (const r of c.needs) {
      if (r.amount <= 0 || r.heat || r.optional || r.protects || r.resource.def.heat) continue;
      into.set(r.resource.id, (into.get(r.resource.id) ?? 0) + c.inAmount(r) * cycles);
    }
  };
  const costs = new Map<string, number>();
  // Lit: one cycle of the starter.
  fuel(starter, 1, costs);
  let temp = Math.min(heat.resource.max, starter.makes.find((r) => r.resource === heat.resource)!.amount);
  const seconds = fp.cycleTicks / TICKS_PER_SECOND;
  const left = Math.exp(-heat.resource.fadeRate * seconds);
  // Where it has to get: the low point of its 80° swing.
  fp.throttle = 1;
  const perWood = made(fp, heat) / seconds / Math.max(TINY, heat.resource.fadeRate);
  const at80 = Math.min(fp.def.throttle!.max, LOW_HEAT / perWood);
  fp.throttle = at80;
  const target = Math.min(heat.resource.max, made(fp, heat) / (1 - left)) * left;
  const woodAt80 = new Map<string, number>();
  fuel(fp, 1, woodAt80);
  // Warm up at full wood, a cycle at a time.
  fp.throttle = fp.def.throttle!.max;
  let cycles = 0;
  while (temp * left < target - TINY && cycles < 1000) {
    temp = Math.min(heat.resource.max, temp * left + made(fp, heat));
    cycles++;
  }
  fuel(fp, cycles, costs);
  const setup = starter.cycleTicks + cycles * fp.cycleTicks;
  const e = measureCosts(world, { ...def, costs: [...costs].map(([res, amount]) => ({ res, amount: Math.round(amount * 10) / 10 })) }, sleepSide, savings);
  e.ticks = Math.max(e.ticks, setup);
  const upkeep = [...woodAt80].map(([res, a]) => `${((a / seconds)).toFixed(2)} ${res}/s`).join(', ');
  e.notes = [
    `lit by ${starter.name} (${starter.cycleTicks} ticks), warmed up at full wood to ${Math.round(target)}°+ (${cycles * fp.cycleTicks} ticks): at least ${setup} ticks`,
    `from then on it burns ${upkeep} all the time: every plan leaves it that much; only hotter fires cost more wood`,
  ];
  return e;
}

function measureCosts(world: World, def: UpgradeDef, sleepSide: ReadonlySet<string>, savings?: ReadonlyMap<string, number>): Entry {
  const rows: Row[] = def.costs.map((c) => {
    const row: Row = { res: c.res, amount: c.amount, kind: 'made', ticks: 0, full: 0, saved: 0, chain: null };
    if (c.res === STAMINA) row.kind = 'stamina';
    else if (sleepSide.has(c.res)) row.kind = 'sleep';
    else if (c.amount > world.game.resource(c.res).max + TINY) {
      row.kind = 'noRoom';
      row.ticks = row.full = Infinity;
    } else {
      row.chain = bestRate(world, c.res);
      row.saved = Math.min(c.amount, savings?.get(c.res) ?? 0);
      const missing = c.amount - row.saved;
      if (row.chain.rate > 0) {
        row.full = c.amount / row.chain.rate;
        row.ticks = missing > TINY ? missing / row.chain.rate : 0;
      } else if (missing > TINY) {
        row.kind = 'impossible';
        row.ticks = row.full = Infinity;
      } else row.full = Infinity; // all saved up, though it can't be made here
    }
    return row;
  });
  // Rows whose chains share a node add up (union of overlapping node sets); what's saved up takes no time.
  const counted = rows.filter((r) => r.kind === 'made' && r.ticks > 0);
  const groups: Row[][] = [];
  for (const row of counted) {
    const nodes = new Set(row.chain!.running.map((e) => e.v.node));
    const overlapping = groups.filter((g) => g.some((o) => o.chain!.running.some((e) => nodes.has(e.v.node))));
    const merged = [row, ...overlapping.flat()];
    for (const g of overlapping) groups.splice(groups.indexOf(g), 1);
    groups.push(merged.sort((a, b) => rows.indexOf(a) - rows.indexOf(b)));
  }
  groups.sort((a, b) => rows.indexOf(a[0]) - rows.indexOf(b[0]));
  let ticks = Math.max(0, ...groups.map((g) => g.reduce((s, r) => s + r.ticks, 0)));
  if (rows.some((r) => r.ticks === Infinity)) ticks = Infinity;
  const host = world.game.hasUpgrade(def.id) ? world.game.upgrade(def.id).host : null;
  return {
    id: def.id,
    name: host ? `${def.name} (${host.def.name})` : def.name,
    rows,
    groups,
    ticks,
    stamina: counted.reduce((s, r) => s + r.chain!.stamina * r.ticks, 0),
    neededBy: new Set(),
    flags: [],
  };
}

// ---------------------------------------------------------------- the stack

export interface StackResult {
  /** In game order: the first upgrade to buy first. */
  order: Entry[];
  /** Left out (never bought): paid only from the sleep side. */
  sleepOnly: UpgradeDef[];
  /** Resources only the sleep side makes. */
  sleepSide: Set<string>;
}

/** Why upgrade x can't come before milestone m by the rules alone (null: it can). */
function structuralNeed(x: UpgradeDef, before: string[], m: string): string | null {
  if (x.requires?.includes(m)) return 'requires it';
  if (before.includes(m)) return 'sits on its node';
  return null;
}

/** "Really needs" by its cost: why, from its ticks with and without the milestone (null: it doesn't). */
function costNeed(withIt: number, without: number): string | null {
  if (withIt === Infinity) return null;
  if (without === Infinity) return "its cost can't be made without it";
  if (without > MILESTONE_NEED * withIt) return `${num(without)} ticks without it instead of ${num(withIt)}`;
  return null;
}

/** Storage limit of a resource with these upgrades bought. */
function maxWith(defs: readonly UpgradeDef[], bought: ReadonlySet<string>, res: string, base: number): number {
  return defs.reduce((max, u) => max + (bought.has(u.id) ? (u.capacity ?? []).filter((c) => c.res === res).reduce((s, c) => s + c.amount, 0) : 0), base);
}

/** What both runs need to know about the upgrades. */
interface Content {
  all: UpgradeDef[];
  byId: Map<string, UpgradeDef>;
  finalWorld: World;
  sleepSide: Set<string>;
  sleepOnly: UpgradeDef[];
  /** The upgrades of the waking world (all but the sleep-only ones), in content order. */
  ranked: string[];
  /** A cost that counts here (not Stamina, not the sleep side). */
  waking: (c: { res: string }) => boolean;
  /** What must be bought before an upgrade: what it requires, and what builds the node it sits on. */
  before: (x: string) => string[];
  finalId: string | undefined;
  /** The content these are from. */
  data: GameData;
}

function content(data: GameData): Content {
  // The upgrades, and the states the game has to get to (like upgrades without a price of their own).
  const all = [...new Game(data).upgrades.map((u: Upgrade) => u.def), ...STATES];
  const byId = new Map(all.map((u) => [u.id, u]));
  const finalWorld = buildWorld(new Set(all.map((u) => u.id)), data);
  const canMake = producible(finalWorld);
  const sleepSide = new Set(
    finalWorld.game.resources.map((r) => r.id).filter((id) => id !== STAMINA && !canMake.has(id) && all.some((u) => u.costs.some((c) => c.res === id))),
  );
  const waking = (c: { res: string }) => c.res !== STAMINA && !sleepSide.has(c.res);
  // Upgrades paid only from the sleep side (and maybe Stamina) aren't part of the waking world at all.
  const sleepOnly = all.filter((u) => u.costs.some((c) => sleepSide.has(c.res)) && !u.costs.some(waking));
  // The upgrade that builds the node an upgrade sits on (the Furnace's own upgrades need the Furnace).
  const hostNeeds = new Map(finalWorld.game.upgrades.map((u) => [u.id, u.host?.def.requires]));
  const before = (x: string) => [...(byId.get(x)!.requires ?? []), ...[hostNeeds.get(x)].filter((h): h is string => !!h)];
  return {
    all,
    byId,
    finalWorld,
    sleepSide,
    sleepOnly,
    ranked: all.filter((u) => !sleepOnly.includes(u)).map((u) => u.id),
    waking,
    before,
    finalId: all.find((u) => u.final)?.id,
    data,
  };
}

/**
 * An innovation: an upgrade that makes something new possible: it builds a
 * node, adds an output a node didn't have, or it's a state (the stable fire).
 */
export function isInnovation(data: GameData, u: UpgradeDef): boolean {
  const nodeMakes = (id: string) => {
    const d = data.converters.find((c) => c.id === id);
    return new Set([...(d?.makes ?? []), ...(d?.parts ?? []).flatMap((p) => p.makes ?? [])].map((r) => r.res));
  };
  return (
    isState(u.id) ||
    data.converters.some((c) => c.requires === u.id) ||
    u.changes.some((ch) => (ch.makes ?? []).some((r) => (r.amount ?? 0) > 0 && !nodeMakes(ch.converter).has(r.res)))
  );
}

/**
 * What every upgrade can't come before (in the final world): what it requires,
 * what builds the node it sits on, what makes a cost possible at all (a node
 * or a recipe line only an upgrade adds) or gives the storage room a cost
 * needs. In a chain only the last one: what an upgrade's other needs already
 * need is left out.
 */
export function dependencies(data: GameData = DATA): Map<string, string[]> {
  const { all, byId, finalWorld, waking, before, ranked } = content(data);
  const everything = new Set(all.map((u) => u.id));
  const baseMax = new Map(finalWorld.game.resources.map((r) => [r.id, r.def.max]));
  const direct = new Map(ranked.map((x) => [x, new Set(before(x))]));
  // Upgrades that make something possible (a node, a new output, a state) are checked without
  // themselves too: when you pay for the Furnace, it can't make its own bricks yet.
  const enablers = new Set(ranked.filter((x) => isInnovation(data, byId.get(x)!)));
  const without = (out: string[]) => {
    const bought = new Set(everything);
    for (const o of out) bought.delete(o);
    return { bought, reach: producible(buildWorld(bought, data)) };
  };
  for (const y of ranked) {
    const base = without([y]);
    for (const x of ranked) {
      if (x === y) continue;
      const w = enablers.has(x) ? without([x, y]) : base;
      const needsY = byId.get(x)!.costs.some(
        (c) => waking(c) && (!w.reach.has(c.res) || c.amount > maxWith(all, w.bought, c.res, baseMax.get(c.res)!) + TINY),
      );
      if (needsY) direct.get(x)!.add(y);
    }
  }
  // Everything an upgrade needs, all the way down.
  const deep = new Map<string, Set<string>>();
  const down = (x: string, seen = new Set<string>()): Set<string> => {
    if (deep.has(x)) return deep.get(x)!;
    const out = new Set<string>();
    if (seen.has(x)) return out;
    seen.add(x);
    for (const y of direct.get(x) ?? []) {
      out.add(y);
      for (const z of down(y, seen)) out.add(z);
    }
    deep.set(x, out);
    return out;
  };
  const result = new Map<string, string[]>();
  for (const x of ranked) {
    const mine = [...direct.get(x)!];
    result.set(x, mine.filter((y) => !mine.some((other) => other !== y && down(other).has(y))));
  }
  return result;
}

/** What a run is played on, and who's told how far it got. */
export interface RunOptions {
  /** The content (default: the game's own; see data.ts for patched copies). */
  data?: GameData;
  /** How much of the time the mine's pump works (see PUMP_AWAKE). */
  pumpAwake?: number;
  onStep?: (step: number, total: number) => void;
}

export function buildStack({ data = DATA, pumpAwake = PUMP_AWAKE, onStep }: RunOptions = {}): StackResult {
  const { all, byId, finalWorld, sleepSide, sleepOnly, waking, before, finalId, ranked: ids } = content(data);
  const ranked = new Set(ids);
  const world = new Set(ranked);
  const baseMax = new Map(finalWorld.game.resources.map((r) => [r.id, r.def.max]));
  /** Upgrade x can't be bought before y: it requires y, or it sits on the node y builds. */
  const requiresIt = (x: string, y: string) => before(x).includes(y);
  const neededBy = new Map<string, Set<string>>();
  const need = (y: string, x: string) => {
    if (!neededBy.has(y)) neededBy.set(y, new Set());
    neededBy.get(y)!.add(x);
  };
  for (const u of all) for (const y of before(u.id)) need(y, u.id);

  // Worlds asked for in this step (the same one is asked for again and again); cleared when the world changes.
  let worlds = new Map<string, World>();
  const worldWithout = (...out: string[]) => {
    const key = out.sort().join(',');
    let w = worlds.get(key);
    if (!w) {
      const bought = new Set(world);
      for (const o of out) bought.delete(o);
      w = buildWorld(bought, data);
      worlds.set(key, w);
    }
    return w;
  };

  const flood = floodPlan(data, pumpAwake);
  const milestones = milestonesOf(data, pumpAwake).filter((m) => ranked.has(m));
  /** Per milestone: what needed it at the last look (checked first next time). */
  /** (`flood`: needed for the mine's depth: by everything left, not by one of them.) */
  const needer = new Map<string, { by: string; why: string; flood?: boolean }>();
  /** Does anything left in the world still really need milestone m? And the biggest slowdown without it otherwise. */
  const stillNeeds = (m: string): { need: { by: string; why: string; flood?: boolean } | null; worst?: string } => {
    const others = [...ranked].filter((x) => x !== m);
    for (const x of others) {
      const why = structuralNeed(byId.get(x)!, before(x), m);
      if (why) return { need: { by: x, why } };
    }
    // A pump step: the ore of everything still left (it all comes before) digs too deep without it.
    const step = flood?.steps.indexOf(m) ?? -1;
    if (step >= 0) {
      const ore = others.reduce((s, x) => s + oreOf(flood, byId.get(x)), 0);
      const { steps, why } = pumpNeeds(flood, ore, step);
      const by = [...others].reverse().find((x) => oreOf(flood, byId.get(x)) > 0);
      if (steps.length && by) return { need: { by, why, flood: true } };
    }
    const last = needer.get(m)?.by;
    const check = last && ranked.has(last) ? [last, ...others.filter((x) => x !== last)] : others;
    let worst: { x: string; ratio: number } | undefined;
    for (const x of check) {
      const def = byId.get(x)!;
      if (!def.costs.some(waking)) continue;
      const withIt = measure(worldWithout(x), def, sleepSide).ticks;
      if (withIt === Infinity) continue;
      const without = measure(worldWithout(x, m), def, sleepSide).ticks;
      const why = costNeed(withIt, without);
      if (why) return { need: { by: x, why } };
      const ratio = without / Math.max(TINY, withIt);
      if (!worst || ratio > worst.ratio) worst = { x, ratio };
    }
    const slowest = worst && `the biggest slowdown without it before this: ${byId.get(worst.x)!.name} ×${worst.ratio.toFixed(1)}`;
    // The final upgrade comes after everything.
    if (finalId && ranked.has(finalId) && finalId !== m) return { need: { by: finalId, why: 'the final upgrade comes last' }, worst: slowest };
    return { need: null, worst: slowest };
  };

  const stack: Entry[] = [];
  const takeOut = (e: Entry) => {
    stack.push(e);
    ranked.delete(e.id);
    world.delete(e.id);
    worlds = new Map();
  };
  const total = ranked.size;
  while (ranked.size > 0) {
    onStep?.(stack.length, total);
    // A milestone nothing left needs goes now: in game order, right before what needed it first.
    // (Again after one goes: the one it needed may go right after it.)
    for (let placed = true; placed; ) {
      placed = false;
      for (const m of milestones) {
        if (!ranked.has(m)) continue;
        const { need: n, worst } = stillNeeds(m);
        if (n) {
          needer.set(m, n);
          need(m, n.by);
          continue;
        }
        const e = measure(worldWithout(m), byId.get(m)!, sleepSide);
        const { flood: deep, ...note } = needer.get(m) ?? { by: '', why: 'nothing needs it' };
        // Needed for the depth: first by the upgrade right after it in the game (the last one taken out).
        const after = deep ? [...stack].reverse().find((x) => !milestones.includes(x.id)) : undefined;
        e.milestone = { ...note, by: after?.id ?? note.by, before: worst };
        takeOut(e);
        placed = true;
      }
    }
    if (ranked.size === 0) break;
    // Only one that nothing left in the world requires (milestones go their own way).
    const leaves = [...ranked].filter((y) => !milestones.includes(y) && ![...ranked].some((x) => x !== y && requiresIt(x, y)));
    const measured: Entry[] = [];
    const tryLeaves = (checkImplicit: boolean) => {
      for (const y of leaves) {
        const w = worldWithout(y);
        if (checkImplicit) {
          // ...and that nothing left needs in another way: a node it builds, or storage room for a cost.
          const reach = producible(w);
          const blocked = [...ranked].filter((x) => {
            if (x === y) return false;
            return byId.get(x)!.costs.some((c) => {
              if (!waking(c)) return false;
              if (!reach.has(c.res)) return true;
              const base = baseMax.get(c.res)!;
              const withoutX = new Set(world);
              withoutX.delete(x);
              const room = maxWith(all, withoutX, c.res, base);
              withoutX.delete(y);
              return c.amount > maxWith(all, withoutX, c.res, base) + TINY && c.amount <= room + TINY;
            });
          });
          if (blocked.length) {
            for (const x of blocked) need(y, x);
            continue;
          }
        }
        measured.push(measure(w, byId.get(y)!, sleepSide));
      }
    };
    tryLeaves(true);
    if (measured.length === 0) {
      tryLeaves(false);
      for (const e of measured) e.flags.push('forced: everything left needs another one');
    }
    if (measured.length === 0) {
      // Only what a milestone requires is left: the milestone has to go.
      const m = milestones.find((x) => ranked.has(x))!;
      const e = measure(worldWithout(m), byId.get(m)!, sleepSide);
      e.milestone = { ...(needer.get(m) ?? { by: '', why: '' }) };
      e.flags.push('forced: everything left needs another one');
      takeOut(e);
      continue;
    }
    // The longest one is the last of the game (ties: the later one in the content).
    takeOut(measured.reduce((a, b) => (b.ticks >= a.ticks ? b : a)));
  }

  const order = stack.reverse();
  const at = new Map(order.map((e) => [e.id, e]));
  for (const e of order) {
    e.neededBy = new Set([...(neededBy.get(e.id) ?? [])].filter((x) => at.has(x)));
    // Harder than something that needs it (that one comes later in the game, but it's easier).
    const easier = [...e.neededBy].map((x) => at.get(x)!).filter((x) => x.ticks < e.ticks);
    if (easier.length) e.flags.push(`harder than what needs it: ${easier.map((x) => x.name).join(', ')}`);
    if (e.rows.some((r) => r.kind === 'impossible')) e.flags.push("a cost can't be made here");
    if (e.rows.some((r) => r.kind === 'noRoom')) e.flags.push("a cost doesn't fit in storage");
  }
  return { order, sleepOnly, sleepSide };
}

// ---------------------------------------------------------------- the forward run

export interface ForwardResult {
  /** In buying order; `clock` is when each is bought. */
  order: Entry[];
  /** The background share (0..1) at every step. */
  shares: number[];
  /** Left unbought: nothing that's left can be made (empty when all went well). */
  stuck: string[];
}

export function buildForward({ data = DATA, pumpAwake = PUMP_AWAKE, onStep }: RunOptions = {}): ForwardResult {
  const { byId, sleepSide, waking, before, finalId, ranked } = content(data);
  const costRes = [...new Set(ranked.flatMap((id) => byId.get(id)!.costs.filter(waking).map((c) => c.res)))];
  const flood = floodPlan(data, pumpAwake);
  const milestones = milestonesOf(data, pumpAwake).filter((m) => ranked.includes(m));
  /** Ore the upgrades bought so far took (how deep the mine is). */
  let ore = 0;
  const bought = new Set<string>();
  const savings = new Map<string, number>();
  const order: Entry[] = [];
  const shares: number[] = [];
  let clock = 0;

  /** Buys it: the clock moves on, everything else trickles into the savings meanwhile, the savings it used are spent. */
  const buy = (e: Entry, world: World, bg: Background) => {
    const focus = new Set(e.rows.filter((r) => r.kind === 'made' && r.ticks > 0).map((r) => r.res));
    if (e.ticks > 0) {
      for (const [res, rate] of bg.rate) {
        if (focus.has(res)) continue;
        savings.set(res, Math.min(world.game.resource(res).max, (savings.get(res) ?? 0) + rate * e.ticks));
      }
    }
    for (const r of e.rows) if (r.saved > 0) savings.set(r.res, (savings.get(r.res) ?? 0) - r.saved);
    clock += e.ticks;
    ore += oreOf(flood, byId.get(e.id));
    e.clock = clock;
    e.trickle = bg.rate;
    order.push(e);
    bought.add(e.id);
  };

  while (bought.size < ranked.length) {
    onStep?.(bought.size, ranked.length);
    let world = buildWorld(bought, data);
    let bg = background(world, costRes);
    shares.push(bg.share);
    const open = milestones.filter((m) => !bought.has(m));
    // The world with some of the open milestones bought too (each built once a step).
    const worlds = new Map<string, World>();
    const withSet = (ms: string[]): World => {
      const key = [...ms].sort().join(',');
      if (!key) return world;
      if (!worlds.has(key)) worlds.set(key, buildWorld(new Set([...bought, ...ms]), data));
      return worlds.get(key)!;
    };
    const left = ranked.filter((x) => !bought.has(x) && !open.includes(x));
    // Ready: what it needs first is bought (or is a milestone: bought right before it). The final upgrade comes last.
    const ready = left.filter((x) => (x !== finalId || left.length === 1) && before(x).every((y) => bought.has(y) || open.includes(y)));
    // Every set of open milestones, smallest first (in order: states first).
    const sets: string[][] = [[]];
    for (const m of open) for (const s of [...sets]) sets.push([...s, m]);
    sets.sort((a, b) => a.length - b.length);
    /** Can these milestones be bought one after the other (each one's cost made before it)? */
    const buildable = (list: string[]) => list.every((m, i) => measure(withSet(list.slice(0, i)), byId.get(m)!, sleepSide, savings).ticks < Infinity);
    const picks = ready.map((x) => {
      const def = byId.get(x)!;
      /** The milestones it needs no matter what, and why. */
      const must = new Map<string, string>();
      for (const m of open) {
        const why = structuralNeed(def, before(x), m) ?? (x === finalId ? 'the final upgrade comes last' : null);
        if (why) must.set(m, why);
      }
      // The pump steps its ore needs, so the mine doesn't flood.
      if (flood) {
        const level = flood.steps.filter((step) => bought.has(step)).length;
        const pumps = pumpNeeds(flood, ore + oreOf(flood, def), level);
        for (const step of pumps.steps) if (open.includes(step) && !must.has(step)) must.set(step, pumps.why);
      }
      // The fewest milestones that make its cost possible (not over 100× slower than with all of
      // them), and that can be bought first. (Two can do the same: bricks from either fire.)
      const withAll = measure(withSet(open), def, sleepSide, savings).ticks;
      const list = sets.find((s) => {
        if (![...must.keys()].every((m) => s.includes(m))) return false;
        const t = measure(withSet(s), def, sleepSide, savings).ticks;
        return t < Infinity && !costNeed(withAll, t) && buildable(s);
      });
      if (!list) {
        const e = measure(world, def, sleepSide, savings);
        e.ticks = Infinity;
        return { e, needs: new Map<string, string>(), ready: Infinity };
      }
      const e = measure(withSet(list), def, sleepSide, savings);
      // Ready when the milestones it needs are there too: their time counts.
      const setup = list.reduce((s, m, i) => s + measure(withSet(list.slice(0, i)), byId.get(m)!, sleepSide, savings).ticks, 0);
      const why = (m: string) => {
        const rest = list.filter((o) => o !== m);
        const after = list.slice(list.indexOf(m) + 1).find((o) => !buildable([...rest.filter((r) => list.indexOf(r) < list.indexOf(o)), o]));
        return (
          must.get(m) ??
          costNeed(e.ticks, measure(withSet(rest), def, sleepSide, savings).ticks) ??
          (after ? `${byId.get(after)!.name} can't be built without it` : 'its cost is made with it')
        );
      };
      const needs = new Map(list.map((m) => [m, why(m)]));
      return { e, needs, ready: setup + e.ticks };
    });
    const finite = picks.filter((p) => p.ready < Infinity);
    if (finite.length === 0) return { order, shares, stuck: ranked.filter((x) => !bought.has(x)) };
    // The one that's ready first, milestones it needs included (ties: the earlier one in the content).
    const pick = finite.reduce((a, b) => (b.ready < a.ready ? b : a));
    if (pick.needs.size === 0) {
      buy(pick.e, world, bg);
      continue;
    }
    // It needs a milestone: that comes first, then the pick in the world with it.
    for (const [m, why] of pick.needs) {
      const me = measure(world, byId.get(m)!, sleepSide, savings);
      me.milestone = { by: pick.e.id, why };
      buy(me, world, bg);
      world = buildWorld(bought, data);
      bg = background(world, costRes);
    }
    buy(measure(world, byId.get(pick.e.id)!, sleepSide, savings), world, bg);
  }
  return { order, shares, stuck: [] };
}

// ---------------------------------------------------------------- report

export function time(ticks: number): string {
  if (ticks === Infinity) return '∞';
  const s = Math.round(ticks / TICKS_PER_SECOND);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const num = (n: number) => (n === Infinity ? '∞' : Math.round(n).toString());

/** One cost: resource(amount):ticks; with savings: from nothing→what's left. */
function rowText(r: Row): string {
  const head = `${r.res}(${r.amount})`;
  switch (r.kind) {
    case 'stamina': return `${head}:free`;
    case 'sleep': return `${head}:sleep side`;
    case 'noRoom': return `${head}:no room`;
    case 'impossible': return `${head}:∞`;
    default: return r.saved > 0 ? `${head}:${num(r.full)}→${num(r.ticks)}` : `${head}:${num(r.ticks)}`;
  }
}

/** The costs: [a + b] add up (their chains share a node), " | " between the ones made at the same time. */
function costText(e: Entry): string {
  const parts = e.groups.map((g) => (g.length > 1 ? `[${g.map(rowText).join(' + ')}]` : rowText(g[0])));
  const grouped = new Set(e.groups.flat());
  for (const r of e.rows) if (!grouped.has(r)) parts.push(rowText(r));
  return parts.join(' | ');
}

/** ★ milestone, ◆ state. */
const mark = (e: Entry) => (isState(e.id) ? '◆' : e.milestone ? '★' : '');

/** The lines under a milestone or a state. */
function milestoneLines(e: Entry, name: (id: string) => string): string[] {
  const m = e.milestone;
  const k = mark(e);
  const out = (e.notes ?? []).map((n) => `     ${k} ${n}`);
  if (m?.by) out.push(`     ${k} needed first by ${name(m.by)}: ${m.why}`);
  if (m?.before) out.push(`     ${k} ${m.before}`);
  return out;
}

function explain(e: Entry, run: string): string[] {
  const out = [`=== ${run}: ${e.name}: how its costs are made (share of time each node runs)`];
  for (const r of e.rows) {
    out.push(`  ${rowText(r)}${r.chain ? `  (${(r.chain.rate * TICKS_PER_SECOND).toFixed(3)} / s)` : ''}`);
    for (const { v, x } of r.chain?.running ?? []) {
      const flows = [...v.flow].map(([res, f]) => `${f > 0 ? '+' : ''}${(f * x * TICKS_PER_SECOND).toFixed(3)} ${res}`).join(', ');
      out.push(`      ${v.label.padEnd(34)} ${`${Math.round(x * 100)}%`.padStart(4)}   ${flows} /s`);
    }
  }
  return out;
}

/** Forward: where the savings of its costs came from, and who spent the same resource before it. */
function savingsStory(e: Entry, order: Entry[]): string[] {
  const out: string[] = [];
  const earlier = order.slice(0, order.indexOf(e));
  for (const r of e.rows) {
    if (r.kind !== 'made' || !r.chain) continue;
    const per = (e.trickle?.get(r.res) ?? 0) * TICKS_PER_SECOND;
    const best = r.chain.rate * TICKS_PER_SECOND;
    const share = best > 0 ? ` = ${Math.round((per / best) * 100)}% of its best ${best.toFixed(3)}/s` : '';
    out.push(`  savings: ${r.res} ${r.saved.toFixed(1)} of ${r.amount} saved up; background ${per.toFixed(3)}/s${share}`);
    const spent = earlier.flatMap((x) => x.rows.filter((o) => o.res === r.res).map((o) => `${x.name} ${o.amount} (at ${time(x.clock ?? 0)})`));
    if (spent.length) out.push(`    spent before: ${spent.join(', ')}`);
  }
  return out;
}

/** Every upgrade's number (ID): its place in the content, 1, 2, 3... (changes if the content's order changes). */
export function upgradeNumbers(data: GameData = DATA): Map<string, number> {
  return new Map(new Game(data).upgrades.map((u, i) => [u.id, i + 1]));
}

/** Both runs as plain data (for scripts: --json). */
export function toJson(data: GameData, result: StackResult, forward: ForwardResult) {
  const ids = upgradeNumbers(data);
  const deps = dependencies(data);
  const entry = (e: Entry, i: number) => ({
    place: i + 1,
    id: e.id,
    number: ids.get(e.id) ?? null,
    name: e.name,
    kind: isState(e.id) ? 'state' : e.milestone ? 'milestone' : 'upgrade',
    needs: deps.get(e.id) ?? [],
    ticks: Number.isFinite(e.ticks) ? e.ticks : null,
    clock: e.clock ?? null,
    stamina: e.stamina,
    milestone: e.milestone ?? null,
    costs: e.rows.map((r) => ({
      res: r.res,
      amount: r.amount,
      kind: r.kind,
      ticks: Number.isFinite(r.ticks) ? r.ticks : null,
      fromNothing: Number.isFinite(r.full) ? r.full : null,
      saved: r.saved,
      addsUpWith: e.groups.find((g) => g.includes(r) && g.length > 1)?.filter((o) => o !== r).map((o) => o.res) ?? [],
    })),
    flags: e.flags,
  });
  return {
    ticksPerSecond: TICKS_PER_SECOND,
    backward: result.order.map(entry),
    forward: {
      order: forward.order.map(entry),
      backgroundShares: forward.shares,
      stuck: forward.stuck,
      end: forward.order[forward.order.length - 1]?.clock ?? null,
    },
    sleepSide: [...result.sleepSide],
    leftOut: result.sleepOnly.map((u) => u.id),
  };
}

function main() {
  const args = process.argv.slice(2);
  const explainArg = args.includes('--explain') ? (args[args.indexOf('--explain') + 1] ?? '') : undefined;
  const started = Date.now();
  const data = dataFromArgs(args);
  const ids = upgradeNumbers(data);
  const idOf = (id: string) => (isState(id) ? '◆' : String(ids.get(id) ?? '?'));
  const deps = dependencies(data);
  const needsOf = (id: string) => (deps.get(id) ?? []).map(idOf).sort((a, b) => (Number(a) || 0) - (Number(b) || 0)).join(',') || '-';
  const needsW = Math.max(5, ...[...deps.keys()].map((id) => needsOf(id).length));
  const tty = process.stderr.isTTY;
  const progress = (label: string) => (step: number, total: number) => tty && process.stderr.write(`\r  ${label}... ${step}/${total}   `);
  const result = buildStack({ data, onStep: progress('backward') });
  const forward = buildForward({ data, onStep: progress('forward') });
  if (tty) process.stderr.write('\r' + ' '.repeat(40) + '\r');
  if (args.includes('--json')) {
    console.log(JSON.stringify(toJson(data, result, forward), null, 2));
    return;
  }
  const { order, sleepOnly, sleepSide } = result;

  const out: string[] = [];
  const name = (id: string) => order.find((e) => e.id === id)?.name ?? id;
  out.push(`1 tick = ${1 / TICKS_PER_SECOND} s. Costs: resource(amount):ticks; [a + b]: their chains share a node, so they add up;`);
  out.push('Ticks = the longest of the costs made at the same time (an [a + b] counts as their sum). ★ = milestone,');
  out.push('◆ = a state the game has to get to (not an upgrade: the Stable fire).');
  out.push('ID = the upgrade\'s number (the same in both tables): npm run balance -- --explain ID[,ID...] shows how its costs are made.');
  out.push('Needs = the IDs it can\'t come before: what it requires, what builds its node or makes a cost possible, the storage');
  out.push('room a cost needs (in a chain only the last one).');
  out.push('See the top of src/sim/balance.ts for the rules.');
  out.push('');
  out.push('BACKWARD: the final world taken apart, the hardest upgrade last. Every cost made from nothing, when it\'s needed.');
  out.push('');
  out.push(`  #   ID  ${'Upgrade'.padEnd(46)}  ${'Needs'.padEnd(needsW)}  Stamina      Time    Ticks  Costs`);
  order.forEach((e, i) => {
    const title = (mark(e) ? `${mark(e)} ` : '') + e.name;
    out.push(
      `${String(i + 1).padStart(3)}  ${idOf(e.id).padStart(3)}  ${title.padEnd(46)}  ${needsOf(e.id).padEnd(needsW)}  ${num(e.stamina).padStart(7)}  ${time(e.ticks).padStart(8)}  ${num(e.ticks).padStart(7)}  ${costText(e)}`,
    );
    out.push(...milestoneLines(e, name));
    for (const f of e.flags) out.push(`     ⚠ ${f}`);
  });
  const sum = order.reduce((s, e) => s + e.ticks, 0);
  out.push('');
  out.push(`All of them one after the other: ${num(sum)} ticks = ${time(sum)}.`);

  // ---- forward
  const back = new Map(order.map((e, i) => [e.id, i + 1]));
  const pct = (s: number) => `${Math.round(s * 100)}%`;
  out.push('');
  out.push('FORWARD: from nothing, the upgrade that\'s ready first is bought. Meanwhile everything else trickles into');
  out.push('the savings (into storage, up to its limit); a cost is paid from them first: resource(amount):from nothing→what\'s left.');
  out.push('Clock = the game time when it\'s bought. Back = its place in the backward run (↑ / ↓: 10 or more places earlier / later here).');
  out.push('');
  out.push(`  #  Back   ID  ${'Upgrade'.padEnd(46)}  ${'Needs'.padEnd(needsW)}  Stamina     Clock      Time    Ticks  Costs`);
  forward.order.forEach((e, i) => {
    const b = back.get(e.id);
    const arrow = b === undefined ? ' ' : b - (i + 1) >= 10 ? '↑' : i + 1 - b >= 10 ? '↓' : ' ';
    const title = (mark(e) ? `${mark(e)} ` : '') + e.name;
    out.push(
      `${String(i + 1).padStart(3)}  ${`${b ?? '-'}${arrow}`.padStart(4)}  ${idOf(e.id).padStart(3)}  ${title.padEnd(46)}  ${needsOf(e.id).padEnd(needsW)}  ${num(e.stamina).padStart(7)}  ${time(e.clock ?? 0).padStart(8)}  ${time(e.ticks).padStart(8)}  ${num(e.ticks).padStart(7)}  ${costText(e)}`,
    );
    out.push(...milestoneLines(e, name));
  });
  out.push('');
  const end = forward.order[forward.order.length - 1]?.clock ?? 0;
  out.push(`The whole game: ${num(end)} ticks = ${time(end)}.`);
  const sh = forward.shares;
  if (sh.length) out.push(`Background: every cost resource at least at ${pct(sh[0])} of its best speed at the start, ${pct(sh[sh.length - 1])} at the end (lowest ${pct(Math.min(...sh))}); idle nodes make more on top.`);
  if (forward.stuck.length) out.push(`⚠ Stuck, never bought (nothing left could be made): ${forward.stuck.map(name).join(', ')}.`);

  out.push('');
  out.push(`Sleep side (not counted): ${[...sleepSide].join(', ')}.`);
  out.push(`Left out (paid from the sleep side only, never bought): ${sleepOnly.map((u) => `${u.name} (${idOf(u.id)})`).join(', ')}.`);
  if (explainArg !== undefined) {
    // IDs (numbers), or the content's ids (bigger_field), separated by commas.
    const byNumber = new Map([...ids].map(([id, n]) => [String(n), id]));
    for (const want of explainArg.split(',').map((s) => s.trim()).filter(Boolean)) {
      const id = byNumber.get(want) ?? want;
      const e = order.find((x) => x.id === id);
      const f = forward.order.find((x) => x.id === id);
      out.push('');
      if (e) out.push(...explain(e, `Backward #${order.indexOf(e) + 1}, ID ${idOf(id)}`));
      if (f) out.push(...explain(f, `Forward #${forward.order.indexOf(f) + 1}, ID ${idOf(id)}`), ...savingsStory(f, forward.order));
      if (!e && !f) out.push(`Unknown or left-out upgrade "${want}".`);
    }
    if (!explainArg) out.push('', '--explain needs an ID (or several: 81,45).');
  }
  out.push('', `(${((Date.now() - started) / 1000).toFixed(1)} s)`);
  console.log(out.join('\n'));
}

if (import.meta.main) main();
