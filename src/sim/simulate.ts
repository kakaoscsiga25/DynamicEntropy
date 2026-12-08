// Headless game simulator: lets a bot play the game as fast as possible and
// collects statistics (finish time, bottlenecks, idle nodes...) for balancing.

import { Game, TICKS_PER_SECOND, type ConverterState } from '../game/engine.ts';

export interface Bot {
  name: string;
  description: string;
  /** Called before every tick; may start/stop converters and buy upgrades. */
  act(game: Game): void;
  /** The stage of the game the bot is in (shown in the timeline when it changes). */
  stage?(game: Game): string;
  /** The upgrade it's saving up for now, if it has one (the log tells what it waited for). */
  goal?(game: Game): string | null;
}

/** One upgrade bought, and what led up to it (since the previous purchase). */
export interface Purchase {
  id: string;
  tick: number;
  /** Ticks since the previous purchase (or the start), and how many of them asleep. */
  since: number;
  asleep: number;
  /**
   * The cost that was ready last: what it waited for (null: all of it was there
   * at once, or the bot had no goal to watch).
   */
  waitedFor: string | null;
  /** Nodes switched on or off, and settings changed (fuel, field shares, rules), since the previous purchase. */
  switches: number;
  tweaks: number;
}

export interface SimOptions {
  /** Stop after this much game time. */
  maxHours: number;
  /** Give up when nothing was bought or discovered for this long. */
  stuckHours?: number;
  /** Start from a prepared game (default: a fresh one). */
  game?: Game;
  /** The goal: stop when it's reached (default: the final upgrade is bought). */
  done?: (game: Game) => boolean;
}

export interface NodeStats {
  name: string;
  /** Ticks spent in each state, counted from discovery on. */
  states: Record<ConverterState, number>;
  /** Ticks this node waited for each resource. */
  blockedBy: Map<string, number>;
}

export interface ResourceStats {
  name: string;
  ticksFull: number;
  ticksEmpty: number;
  sum: number;
}

export interface SimResult {
  bot: Bot;
  ticks: number;
  finishTick: number | null;
  stuck: boolean;
  events: { tick: number; text: string }[];
  /** Every upgrade bought, with the tick it was bought at and what led up to it. */
  purchases: Purchase[];
  /** Ticks asleep, in all. */
  asleepTicks: number;
  /** Nodes found during the play (not the ones there at the start), with the tick. */
  discoveries: { id: string; tick: number }[];
  nodes: Map<string, NodeStats>;
  resources: Map<string, ResourceStats>;
  sleeps: number;
  game: Game;
}

/** A node's settings as numbers: on/off, then fuel, thermostat, field shares, rules. */
function settings(game: Game): Float64Array {
  const out = new Float64Array(game.converters.length * 5);
  game.converters.forEach((c, i) => {
    out[i * 5] = c.stopped ? 1 : 0;
    out[i * 5 + 1] = c.throttle ?? -1;
    out[i * 5 + 2] = c.target ?? -1;
    out[i * 5 + 3] = c.shares.reduce((h, s, j) => h + s * (j + 1) * 7919, 0);
    out[i * 5 + 4] = c.guards.reduce((h, g, j) => h + (g.guard?.enabled ? 2 ** j : 0), 0);
  });
  return out;
}

export function simulate(bot: Bot, opts: SimOptions): SimResult {
  const game = opts.game ?? new Game();
  const hoursToTicks = (h: number) => Math.round(h * 3600 * TICKS_PER_SECOND);
  const maxTicks = hoursToTicks(opts.maxHours);
  const stuckTicks = hoursToTicks(opts.stuckHours ?? 2);
  const final = game.upgrades.find((u) => u.def.final);
  const done = opts.done ?? (() => !!final?.bought);
  const wakeUp = game.converters.find((c) => c.id === 'wake_up');

  const events: SimResult['events'] = [];
  const purchases: Purchase[] = [];
  const discoveries: SimResult['discoveries'] = [];
  // Since the previous purchase: ticks asleep, switches and other setting changes.
  let lastPurchase = 0;
  let asleep = 0;
  let asleepTicks = 0;
  let switches = 0;
  let tweaks = 0;
  // The goal being saved for, since when, and when each of its costs got there.
  let goal: string | null = null;
  let goalSince = 0;
  let readyAt = new Map<string, number>();
  const nodes = new Map<string, NodeStats>();
  const resources = new Map<string, ResourceStats>(
    game.resources.map((r) => [r.id, { name: r.name, ticksFull: 0, ticksEmpty: 0, sum: 0 }]),
  );
  for (const id of game.discovered) events.push({ tick: 0, text: `discovered ${game.converter(id).name}` });

  let lastProgress = 0;
  let finishTick: number | null = null;
  let stuck = false;
  let sleeps = 0;
  let wasWaking = false;
  let t = 0;
  let stage: string | undefined;

  for (; t < maxTicks; t++) {
    const bought = game.boughtOrder.length;
    const before = settings(game);
    bot.act(game);
    const after = settings(game);
    for (let i = 0; i < after.length; i++) {
      if (after[i] === before[i]) continue;
      if (i % 5 === 0) switches++;
      else tweaks++;
    }
    const now = bot.stage?.(game);
    if (now !== stage) {
      stage = now;
      events.push({ tick: t, text: `── stage: ${now}` });
    }
    for (const id of game.boughtOrder.slice(bought)) {
      events.push({ tick: t, text: `bought ${game.upgrade(id).name}` });
      // What it waited for: the cost that got there last (if not all at once). Stamina
      // goes up and down all the time: it counts only if nothing else was missing.
      let waitedFor: string | null = null;
      if (id === goal) {
        for (const awake of [false, true]) {
          let last = goalSince;
          for (const [res, at] of readyAt) {
            if (!!game.resource(res).def.awake !== awake || at <= last) continue;
            last = at;
            waitedFor = res;
          }
          if (waitedFor) break;
        }
      }
      purchases.push({ id, tick: t, since: t - lastPurchase, asleep, waitedFor, switches, tweaks });
      lastPurchase = t;
      asleep = switches = tweaks = 0;
      lastProgress = t;
    }
    const next = bot.goal?.(game) ?? null;
    if (next !== goal) {
      goal = next;
      goalSince = t;
      readyAt = new Map();
    }

    for (const id of game.tick()) {
      events.push({ tick: t, text: `discovered ${game.converter(id).name}` });
      discoveries.push({ id, tick: t });
      lastProgress = t;
    }

    if (game.asleep()) {
      asleep++;
      asleepTicks++;
    }
    // When each cost of the goal got there (and stayed: one that runs short again starts over).
    if (goal && game.hasUpgrade(goal)) {
      for (const c of game.upgrade(goal).costs) {
        const id = c.resource.id;
        if (c.resource.amount >= c.amount - 1e-9) {
          if (!readyAt.has(id)) readyAt.set(id, t);
        } else readyAt.delete(id);
      }
    }

    // A night ends when Wake up starts its cycle (it runs for a whole cycle).
    const waking = wakeUp?.state === 'ok';
    if (waking && !wasWaking) sleeps++;
    wasWaking = waking;
    for (const c of game.converters) {
      if (!game.discovered.has(c.id)) continue;
      let s = nodes.get(c.id);
      if (!s) {
        s = { name: c.name, states: { ok: 0, stopped: 0, noInput: 0, full: 0, interrupted: 0, resting: 0 }, blockedBy: new Map() };
        nodes.set(c.id, s);
      }
      s.name = c.name;
      s.states[c.state]++;
      if (c.state === 'noInput') {
        for (const r of c.blockingNeeds()) s.blockedBy.set(r.resource.name, (s.blockedBy.get(r.resource.name) ?? 0) + 1);
      }
    }
    for (const r of game.resources) {
      const s = resources.get(r.id)!;
      s.sum += r.amount;
      if (r.amount >= r.max - 1e-9) s.ticksFull++;
      if (r.amount <= 1e-9) s.ticksEmpty++;
    }

    if (done(game)) {
      finishTick = t + 1;
      break;
    }
    if (t - lastProgress > stuckTicks) {
      stuck = true;
      break;
    }
  }

  return { bot, ticks: Math.min(t + 1, maxTicks), finishTick, stuck, events, purchases, asleepTicks, discoveries, nodes, resources, sleeps, game };
}
