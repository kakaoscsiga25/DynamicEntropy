import { beforeAll, describe, expect, test } from 'vitest';
import { maximize } from '../lp.ts';
import {
  bestRate,
  buildForward,
  buildStack,
  buildWorld,
  dependencies,
  floodPlan,
  milestonesOf,
  STABLE_FIRE,
  STARTERS,
  STATES,
  type Entry,
  type ForwardResult,
  type StackResult,
} from '../balance.ts';
import { DATA } from '../../game/content/index.ts';
import { Game } from '../../game/engine.ts';

describe('lp solver', () => {
  test('finds the best corner', () => {
    // x ≤ 2, y ≤ 3, x + y ≤ 4: x + 2y is best at x = 1, y = 3.
    const r = maximize([1, 2], [[1, 0], [0, 1], [1, 1]], [2, 3, 4])!;
    expect(r.value).toBeCloseTo(7);
    expect(r.x[0]).toBeCloseTo(1);
    expect(r.x[1]).toBeCloseTo(3);
  });

  test('"at least" rows (a negative limit): kept, or null if they can\'t be', () => {
    // Most of y with x + y ≤ 4, but at least 1 of x left: −x ≤ −1. Best: x = 1, y = 3.
    const r = maximize([0, 1], [[1, 1], [-1, 0]], [4, -1])!;
    expect(r.value).toBeCloseTo(3);
    expect(r.x[0]).toBeCloseTo(1);
    // At least 5 of x, but x ≤ 4: no way.
    expect(maximize([1], [[1], [-1]], [4, -5])).toBeNull();
  });

  test('a chain: the maker of an input limits the user', () => {
    // Node A makes 1 wood per tick; node B turns 2 wood into 1 brick. Most brick: A full, B half.
    // wood balance: 2·b − 1·a ≤ 0; a ≤ 1; b ≤ 1.
    const r = maximize([0, 1], [[-1, 2], [1, 0], [0, 1]], [0, 1, 1])!;
    expect(r.value).toBeCloseTo(0.5);
  });
});

/** Every upgrade comes after what it requires and after what builds the node it sits on. */
function expectValidOrder(order: Entry[]) {
  const at = new Map(order.map((e, i) => [e.id, i]));
  for (const u of new Game().upgrades) {
    if (!at.has(u.id)) continue;
    const first = [...(u.def.requires ?? []), u.host?.def.requires].filter((r): r is string => !!r && at.has(r));
    for (const r of first) expect(at.get(r)!, `${r} before ${u.id}`).toBeLessThan(at.get(u.id)!);
  }
  expect(order[order.length - 1].id).toBe(DATA.upgrades.find((u) => u.final)!.id);
  for (const e of order) expect(e.ticks, e.id).toBeLessThan(Infinity);
}

/** A milestone comes right before the first upgrade that needs it (other milestones it needs may come in between). */
function expectMilestones(order: Entry[]) {
  const milestones = milestonesOf(DATA);
  for (const m of milestones) {
    const i = order.findIndex((e) => e.id === m);
    expect(i, m).toBeGreaterThanOrEqual(0);
    const e = order[i];
    expect(e.milestone, m).toBeDefined();
    if (!e.milestone!.by) continue;
    const by = order.findIndex((x) => x.id === e.milestone!.by);
    expect(by, m).toBeGreaterThan(i);
    for (const between of order.slice(i + 1, by)) expect(milestones, `${m} … ${e.milestone!.by}`).toContain(between.id);
  }
}

describe('balance runs', () => {
  let backward: StackResult;
  let forward: ForwardResult;
  beforeAll(() => {
    backward = buildStack();
    forward = buildForward();
  }, 60_000);

  test('the ideal world: everything is going, the starters are off', () => {
    const world = buildWorld(new Set(DATA.upgrades.map((u) => u.id)));
    for (const s of STARTERS) {
      expect(DATA.converters.some((c) => c.id === s), s).toBe(true);
      expect(world.variants.some((v) => v.node === s), s).toBe(false);
    }
  });

  test("a split node's parts share its time (the Field: at most 100% together)", () => {
    const world = buildWorld(new Set(DATA.upgrades.map((u) => u.id)));
    for (const res of ['hay', 'wheat', 'fabric', 'bread']) {
      const chain = bestRate(world, res);
      expect(chain.rate, res).toBeGreaterThan(0);
      const field = chain.running.filter((e) => e.v.node === 'field').reduce((s, e) => s + e.x, 0);
      expect(field, res).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  test('needs: what it requires is listed or comes through a listed one; the final upgrade needs storage', () => {
    const deps = dependencies();
    const down = (x: string): Set<string> => new Set((deps.get(x) ?? []).flatMap((y) => [y, ...down(y)]));
    for (const [x, list] of deps) {
      for (const r of DATA.upgrades.find((u) => u.id === x)?.requires ?? []) {
        if (!deps.has(r)) continue;
        expect(down(x).has(r), `${x} needs ${r}`).toBe(true);
      }
      // Only the last of a chain.
      for (const y of list) expect(list.some((z) => z !== y && down(z).has(y)), `${x}: ${y}`).toBe(false);
    }
    const final = DATA.upgrades.find((u) => u.final)!;
    const storage = deps.get(final.id)!.filter((y) => DATA.upgrades.find((u) => u.id === y)?.capacity?.length);
    expect(storage.length).toBeGreaterThan(0);
  });

  test('backward: a valid game order, every upgrade (and state) ranked or left out', () => {
    expectValidOrder(backward.order);
    expect(backward.order.length + backward.sleepOnly.length).toBe(DATA.upgrades.length + STATES.length);
  });

  test('the mine never floods: before an upgrade, the pump steps for the ore of everything up to it (both runs)', () => {
    const flood = floodPlan(DATA)!;
    expect(flood.steps).toEqual(['clay_pipes', 'bigger_pump', 'double_pump', 'pump_house']);
    for (const order of [backward.order, forward.order]) {
      let ore = 0;
      let steps = 0;
      for (const e of order) {
        if (flood.steps.includes(e.id)) steps++;
        const u = DATA.upgrades.find((x) => x.id === e.id);
        ore += u ? u.costs.reduce((s, c) => s + c.amount * (flood.ore.get(c.res) ?? 0), 0) : 0;
        expect(ore, `${e.id}: ${Math.round(flood.depth(ore))} m with ${steps} pump steps`).toBeLessThanOrEqual(flood.oreDry[steps] + 1e-9);
      }
    }
  });

  test('iron only after the Furnace, anything that needs heat only after the stable fire (both runs)', () => {
    const costs = (id: string) => DATA.upgrades.find((u) => u.id === id)?.costs.map((c) => c.res) ?? [];
    for (const order of [backward.order, forward.order]) {
      const at = (id: string) => order.findIndex((e) => e.id === id);
      for (const e of order) {
        const res = costs(e.id);
        if (res.some((r) => r === 'iron' || r === 'tool')) expect(at(e.id), `${e.id} after the Furnace`).toBeGreaterThan(at('build_furnace'));
        if (res.some((r) => ['iron', 'tool', 'brick', 'bread'].includes(r))) expect(at(e.id), `${e.id} after the stable fire`).toBeGreaterThan(at(STABLE_FIRE));
      }
    }
  });

  test('backward: milestones placed by what needs them', () => {
    expectMilestones(backward.order);
  });

  test('forward: buys the same upgrades in a valid order, the clock only goes on', () => {
    expect(forward.stuck).toEqual([]);
    expectValidOrder(forward.order);
    expect(new Set(forward.order.map((e) => e.id))).toEqual(new Set(backward.order.map((e) => e.id)));
    forward.order.forEach((e, i) => {
      expect(e.clock, e.id).toBeGreaterThanOrEqual(i ? forward.order[i - 1].clock! : 0);
    });
    expectMilestones(forward.order);
  });

  test('forward: the savings only ever shorten a cost', () => {
    for (const e of forward.order) {
      for (const r of e.rows) {
        expect(r.saved, `${e.id} ${r.res}`).toBeGreaterThanOrEqual(0);
        expect(r.ticks, `${e.id} ${r.res}`).toBeLessThanOrEqual(r.full + 1e-9);
      }
    }
    for (const s of forward.shares) {
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThanOrEqual(1);
    }
  });
});
