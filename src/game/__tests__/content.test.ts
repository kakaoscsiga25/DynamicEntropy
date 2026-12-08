// Sanity checks on the real game content (content/*.ts): typos, unreachable
// resources, costs that can never be paid, overlapping cards.
import { describe, expect, test } from 'vitest';
import { Game } from '../engine.ts';
import { DATA } from '../content/index.ts';
import { NODE_W, nodeHeight, regionBoxes } from '../../ui/layout.ts';

const game = new Game();

/** Everything that can be made, starting from what you have at the start. */
function reachable() {
  const have = new Set(game.resources.filter((r) => r.amount > 0).map((r) => r.id));
  const nodes = new Set<string>();
  const bought = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    const add = (id: string) => {
      if (!have.has(id)) {
        have.add(id);
        changed = true;
      }
    };
    for (const u of game.upgrades) {
      if (!bought.has(u.id) && u.costs.every((c) => have.has(c.resource.id)) && (u.def.requires ?? []).every((r) => bought.has(r))) {
        bought.add(u.id);
        changed = true;
      }
    }
    for (const c of game.converters) {
      if (nodes.has(c.id) || (c.def.requires && !bought.has(c.def.requires))) continue;
      const ok = c.needs.every((n) => {
        if (n.heat) return n.heat.some((r) => have.has(r.id));
        if (n.optional || n.kind === 'condition' || n.kind === 'none') return true;
        return have.has(n.resource.id);
      });
      if (!ok) continue;
      nodes.add(c.id);
      changed = true;
      for (const m of c.makes) add(m.resource.id);
      for (const n of c.needs) if (n.yields) add(n.yields.resource.id);
    }
    for (const r of game.resources) if (have.has(r.id) && r.def.fade?.into) add(r.def.fade.into);
    for (const r of game.resources) if (have.has(r.id)) for (const sp of r.def.spent ?? []) add(sp.res);
  }
  return { have, nodes, bought };
}

describe('content', () => {
  test('loads (every id it refers to exists) and has exactly one final upgrade, on Wake up', () => {
    const finals = game.upgrades.filter((u) => u.def.final);
    expect(finals.map((u) => u.host?.id)).toEqual(['wake_up']);
    for (const u of [...game.buildings, ...game.research, ...game.storage]) expect(DATA.sections.map((s) => s.id)).toContain(u.def.section);
    // Research is paid with Insight only (and every Insight upgrade is in Research).
    expect(game.research.length).toBeGreaterThan(0);
    for (const u of [...game.buildings, ...game.storage]) expect(u.costs.map((c) => c.resource.id), u.id).not.toContain('insight');
    for (const u of game.research) expect(u.costs.map((c) => c.resource.id), u.id).toEqual(['insight']);
  });

  test('every resource, node and upgrade can be reached from the start', () => {
    const { have, nodes, bought } = reachable();
    expect(game.resources.map((r) => r.id).filter((id) => !have.has(id))).toEqual([]);
    expect(game.converters.map((c) => c.id).filter((id) => !nodes.has(id))).toEqual([]);
    expect(game.upgrades.map((u) => u.id).filter((id) => !bought.has(id))).toEqual([]);
  });

  test('the Storage panel has every upgrade that gives more room (and nothing else), except what dreams pay for', () => {
    expect(game.storage.length).toBeGreaterThan(0);
    for (const u of game.upgrades) {
      if (game.dream.includes(u)) continue;
      expect(game.storage.includes(u), u.id).toBe(u.capacity.length > 0);
    }
  });

  test('the Dreams panel is paid with Moonstone only, and nothing else costs Moonstone', () => {
    expect(game.dream.length).toBeGreaterThan(0);
    for (const u of game.upgrades) {
      const ids = u.costs.map((c) => c.resource.id);
      if (game.dream.includes(u)) expect(ids, u.id).toEqual(['moonstone']);
      else expect(ids, u.id).not.toContain('moonstone');
    }
  });

  test('dream nodes only work while you sleep: each needs Slumber, and only dream islands have them', () => {
    const dreamRegions = new Set(DATA.regions.filter((r) => r.dream).map((r) => r.id));
    for (const c of game.converters) {
      expect(dreamRegions.has(c.def.region), c.id).toBe(c.needsAsleep);
    }
  });

  test('no hidden converters: whatever turns into something else by itself (fruit → compost) has a node on the map showing it', () => {
    for (const r of game.resources) {
      if (!r.def.fade?.into) continue;
      expect(game.converters.some((c) => c.decaying === r && c.makes[0].resource.id === r.def.fade!.into), r.id).toBe(true);
    }
  });

  test('starters (only to get something going) have no upgrades: the upkeep ones sit on the node that keeps it alive', () => {
    const starters = game.converters.filter((c) => c.def.starter);
    expect(starters.map((c) => c.id).sort()).toEqual(['catch_fry', 'garden', 'start_fire', 'tame_sheep', 'wild_fermentation']);
    for (const c of starters) {
      expect(c.upgrades.map((u) => u.id), c.id).toEqual([]);
      expect(game.upgrades.filter((u) => u.def.changes.some((ch) => ch.converter === c.id)).map((u) => u.id), c.id).toEqual([]);
    }
    // The Starter crock (the yeast dies slower) is on Feed starter, the node that keeps the Starter alive.
    expect(game.upgrade('starter_crock').host?.id).toBe('feed_starter');
  });

  test('a decay node only shows the rotting: per second what fades and what it turns into, and it changes nothing itself', () => {
    const g = new Game();
    const node = g.converters.find((c) => c.decaying)!;
    const res = node.decaying!;
    const into = node.makes[0].resource;
    res.amount = 50;
    into.amount = 0;
    expect(node.inAmount(node.needs[0])).toBeCloseTo(50 * res.fadeRate, 9);
    expect(node.output(node.makes[0])).toBeCloseTo(50 * res.fadeRate * res.def.fade!.yield!, 9);
    node.update();
    expect(node.state).toBe('ok');
    expect(res.amount).toBe(50); // the fade does the rotting (Game.tick), not the node
    res.amount = 0;
    node.update();
    expect(node.state).toBe('noInput');
    // Its upgrades raise what a rotten one gives, and the rotting itself follows.
    for (const u of node.upgrades) u.apply();
    expect(node.makes[0].amount).toBeGreaterThan(res.def.fade!.yield!);
    for (const r of g.resources) r.amount = 0;
    res.amount = 50;
    g.tick();
    expect(into.amount).toBeCloseTo((50 - res.amount) * node.makes[0].amount, 9);
  });

  test("the night's phases don't overlap, and every dream phase node starts only in its phase", () => {
    const bands = game.resource('dreaming').def.bands!;
    for (let i = 1; i < bands.length; i++) expect(bands[i].from).toBeGreaterThan(bands[i - 1].to);
    for (const c of game.converters.filter((x) => x.fuelLine)) {
      const phase = c.needs.find((n) => n.resource.id === 'dreaming')!;
      expect(bands.some((b) => phase.atLeast === b.from && Math.min(phase.atMost, 100) === b.to), c.id).toBe(true);
    }
  });

  test('waking up needs more than the storage holds at first (120–150%): Storage upgrades are a must', () => {
    const final = game.upgrades.find((u) => u.def.final)!;
    for (const c of final.costs) {
      expect(c.amount / c.resource.max, c.resource.id).toBeGreaterThanOrEqual(1.2);
      expect(c.amount / c.resource.max, c.resource.id).toBeLessThanOrEqual(1.5);
    }
  });

  test('two fires, at 80° and 220°, cover every work that needs heat (and every fire bonus)', () => {
    for (const c of game.converters) {
      for (const range of [c.def.heat, c.def.boost?.heat]) {
        if (!range) continue;
        const [lo, hi] = range;
        expect([80, 220].some((t) => t >= lo && t <= hi), `${c.id}: ${lo}–${hi}°`).toBe(true);
      }
    }
  });

  test('the Furnace gets to 300° with every upgrade and all the wood it can burn (not more)', () => {
    const g = new Game();
    for (let i = 0; i < 5; i++) for (const u of g.upgrades) if (!u.def.final && !u.bought && u.requirementsMet()) u.apply();
    const furnace = g.converter('furnace');
    const heat = g.fireOf(furnace)!;
    const settle = (heat.amount * furnace.def.throttle!.max) / furnace.cycleSeconds(1) / heat.resource.fadeRate;
    expect(settle).toBeGreaterThan(290);
    expect(settle).toBeLessThan(310);
    expect(heat.resource.max).toBe(300);
  });

  test('iron takes the Furnace: the Fireplace touches the smelter\'s 200° at most, never steadily; the Furnace stays above it', () => {
    // A fire gets its heat when a cycle ends and cools until the next one: it swings
    // between its highest point (right after a load of wood, at most the limit) and
    // that × what's left after a cycle of cooling.
    const swing = (g: Game, id: string) => {
      const c = g.converter(id);
      const heat = g.fireOf(c)!;
      const left = Math.exp(-heat.resource.fadeRate * c.cycleSeconds(1));
      const high = Math.min(heat.resource.max, (heat.amount * c.def.throttle!.max) / (1 - left));
      return { high, low: high * left };
    };
    const smelter = game.converter('iron_smelter').def.heat![0];
    expect(smelter).toBe(200);
    const bare = new Game();
    const every = new Game();
    for (let i = 0; i < 5; i++) for (const u of every.upgrades) if (!u.def.final && !u.bought && u.requirementsMet()) u.apply();
    for (const g of [bare, every]) {
      const fire = swing(g, 'fireplace');
      expect(fire.high).toBeGreaterThanOrEqual(smelter); // it can be done...
      expect(fire.low).toBeLessThan(smelter); // ...but not steadily
    }
    expect(every.resource('fire').max).toBe(210);
    // Bricks are fine on the Fireplace, steadily (that's why the Furnace costs bricks).
    expect(swing(bare, 'fireplace').low).toBeGreaterThanOrEqual(game.converter('brick_kiln').def.heat![0]);
    bare.upgrade('build_furnace').apply();
    expect(swing(bare, 'furnace').low).toBeGreaterThanOrEqual(smelter);
  });

  test('the Field: a third fallow settles the Soil at 50 (×2 harvest) for two thirds wheat or cotton, half fallow at 75, before and after every field upgrade', () => {
    const g = new Game();
    const field = g.converter('field');
    const part = (id: string) => field.parts.findIndex((p) => p.id === id);
    const soilUse = (crop: string) => field.needs.find((n) => n.part === part(crop) && n.resource.id === 'soil')!.amount;
    const fallow = field.makes.find((m) => m.part === part('fallow') && m.resource.id === 'soil')!;
    expect(fallow.refill).toBe(true); // the fuller the Soil, the less it gives back
    expect(g.resource('soil').def.regen ?? 0).toBe(0); // only fallow and compost bring it back
    // Where fallow (into Soil at `level`) gives back what the crops use.
    const even = (share: number, level: number, crop: string) => share * fallow.amount * (1 - level / 100) - (1 - share) * soilUse(crop);
    for (const up of [null, 'bigger_field', 'huge_field']) {
      if (up) g.upgrade(up).apply();
      for (const crop of ['wheat', 'cotton']) {
        expect(even(1 / 3, 50, crop), `${crop} after ${up}`).toBeCloseTo(0, 9);
        expect(even(1 / 2, 75, crop), `${crop} after ${up}`).toBeCloseTo(0, 9);
      }
    }
    g.resource('soil').amount = 50;
    expect(field.growthFactor()).toBeCloseTo(2, 9);
  });

  test('every Fertilize upgrade spreads twice the compost into twice the Soil, with the same Stamina', () => {
    const g = new Game();
    const node = g.converter('fertilize');
    const line = (list: typeof node.needs, id: string) => list.find((r) => r.resource.id === id)!.amount;
    expect(node.upgrades.map((u) => u.id)).toEqual(['pitchfork', 'wheelbarrow']);
    for (const u of node.upgrades) {
      const [compost, soil, stamina] = [line(node.needs, 'compost'), line(node.makes, 'soil'), line(node.needs, 'stamina')];
      u.apply();
      expect(line(node.needs, 'compost'), u.id).toBe(compost * 2);
      expect(line(node.makes, 'soil'), u.id).toBe(soil * 2);
      expect(line(node.needs, 'stamina'), u.id).toBe(stamina);
    }
  });

  test('Fertilize makes 1 Soil a cycle, a bit less than the Field uses at most (all wheat); its upgrades make it more', () => {
    const g = new Game();
    const fert = g.converter('fertilize');
    const field = g.converter('field');
    expect(fert.cycleTicks).toBe(field.cycleTicks); // per cycle = per the Field's cycle
    const soil = () => fert.makes.find((m) => m.resource.id === 'soil')!.amount;
    const wheat = field.needs.find((n) => n.part === field.parts.findIndex((p) => p.id === 'wheat') && n.resource.id === 'soil')!.amount;
    expect(soil()).toBe(1);
    expect(soil() / wheat).toBeGreaterThan(0.75);
    expect(soil() / wheat).toBeLessThan(1);
    g.upgrade('pitchfork').apply();
    expect(soil()).toBeGreaterThan(wheat);
  });

  test('gathering wood never keeps a fire going: even nonstop it gathers less than a fireplace burns', () => {
    const g = new Game();
    const gather = g.converter('gather_wood');
    const fireplace = g.converter('fireplace');
    const perSecond = (c: typeof gather, id: string, side: 'needs' | 'makes') =>
      c[side].find((r) => r.resource.id === id)!.amount * (c.throttle ?? 1) / c.cycleSeconds(1);
    expect(perSecond(gather, 'wood', 'makes')).toBeLessThan(perSecond(fireplace, 'wood', 'needs'));
    expect(gather.needs.some((n) => n.resource.id === 'plant')).toBe(false); // no Plant: it doesn't hurt the forest
  });

  test('the Flock eats hay and leaves manure per sheep: twice the sheep, twice of both (20 sheep: 0.5 a cycle)', () => {
    const g = new Game();
    const flock = g.converter('flock');
    const hay = flock.needs.find((n) => n.resource.id === 'hay')!;
    const manure = flock.makes.find((m) => m.resource.id === 'manure')!;
    for (const [sheep, each] of [[20, 0.5], [40, 1], [4, 0.1]]) {
      g.resource('sheep').amount = sheep;
      expect(flock.inAmount(hay), `${sheep} sheep`).toBeCloseTo(each, 9);
      expect(flock.output(manure), `${sheep} sheep`).toBeCloseTo(each, 9);
    }
  });

  test('the Compost bays upgrade makes the heap take three times the manure and give three times the compost', () => {
    const g = new Game();
    const heap = g.converter('compost_heap');
    const line = (list: typeof heap.needs, id: string) => list.find((r) => r.resource.id === id)!.amount;
    const [manure, compost] = [line(heap.needs, 'manure'), line(heap.makes, 'compost')];
    g.upgrade('compost_bays').apply();
    expect(line(heap.needs, 'manure')).toBeCloseTo(manure * 3, 9);
    expect(line(heap.makes, 'compost')).toBeCloseTo(compost * 3, 9);
  });

  test('every pump step pumps twice as much as the one before, for 2–4 times the cost', () => {
    const g = new Game();
    const water = g.converter('pump').needs.find((n) => n.resource.id === 'mine_water')!;
    const steps = g.converter('pump').upgrades.filter((u) => u.def.text?.startsWith('Pumps twice'));
    expect(steps.length).toBeGreaterThanOrEqual(3);
    let prev = steps[0];
    for (const [i, u] of steps.entries()) {
      const before = water.amount;
      expect(u.requires.map((r) => r.id), u.id).toEqual(i ? [prev.id] : []);
      u.apply();
      expect(water.amount, u.id).toBe(before * 2);
      if (i) {
        for (const c of u.costs) {
          const ratio = c.amount / prev.costs.find((p) => p.resource === c.resource)!.amount;
          expect(ratio, `${u.id} ${c.resource.id}`).toBeGreaterThanOrEqual(2);
          expect(ratio, `${u.id} ${c.resource.id}`).toBeLessThanOrEqual(4);
        }
      }
      prev = u;
    }
  });

  test('every cost fits in storage (with all storage built)', () => {
    const max = new Map(game.resources.map((r) => [r.id, r.max]));
    for (const u of game.upgrades) for (const c of u.capacity) max.set(c.resource.id, max.get(c.resource.id)! + c.amount);
    for (const u of game.upgrades) {
      for (const c of u.costs) {
        expect(c.amount, `${u.id}: ${c.resource.id}`).toBeLessThanOrEqual(max.get(c.resource.id)!);
      }
    }
  });

  test('Health: its parts add up to 100, and you start healthy', () => {
    const h = DATA.health!;
    expect(h.parts.reduce((sum, p) => sum + p.points, 0)).toBe(100);
    expect(new Game().health()).toBe(100);
  });

  test('every node that hurts can be done in clothes, and hurts less in them', () => {
    for (const c of game.converters) {
      const hurt = c.makes.find((m) => m.resource.id === 'injury');
      if (!hurt) continue;
      expect(c.needs.some((n) => n.protects && n.resource.id === 'clothes'), c.id).toBe(true);
      expect(hurt.worn, c.id).toBeLessThan(hurt.amount);
    }
  });

  test('Tools are only for late upgrades: nothing that costs a Tool is needed for an upgrade that costs none', () => {
    const costsTool = (id: string) => game.upgrade(id).costs.some((c) => c.resource.id === 'tool');
    for (const u of game.upgrades) {
      if (costsTool(u.id)) continue;
      for (const r of u.def.requires ?? []) expect(costsTool(r), `${u.id} needs ${r}`).toBe(false);
    }
  });

  test("cards on the map don't overlap at their biggest (every upgrade, pace slider), with room for lines", () => {
    const g = new Game();
    for (let i = 0; i < 5; i++) for (const u of g.upgrades) if (!u.def.final && !u.bought && u.requirementsMet()) u.apply();
    expect(g.paceMax()).toBeGreaterThan(0); // the slider makes cards taller
    const GAP_X = 50; // between columns: room for arrows and their icons
    const GAP_Y = 30; // between a card's bottom and the next card's top
    const nodes = g.converters;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const [a, b] = [nodes[i], nodes[j]];
        const sideBySide = Math.abs(a.def.x - b.def.x) < NODE_W + GAP_X;
        const [top, below] = a.def.y <= b.def.y ? [a, b] : [b, a];
        const apart = below.def.y >= top.def.y + nodeHeight(top, g) + GAP_Y;
        expect(!sideBySide || apart, `${a.id} / ${b.id}`).toBe(true);
      }
    }
  });

  test("islands don't overlap, even with every node shown and every upgrade bought", () => {
    const g = new Game();
    for (const u of g.upgrades) if (!u.def.final) u.apply();
    const boxes = regionBoxes(g, g.converters);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${a.id} / ${b.id}`).toBe(false);
      }
    }
  });
});
