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

  test('the Storage panel has every upgrade that gives more room (and nothing else)', () => {
    expect(game.storage.length).toBeGreaterThan(0);
    for (const u of game.upgrades) expect(game.storage.includes(u), u.id).toBe(u.capacity.length > 0);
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
