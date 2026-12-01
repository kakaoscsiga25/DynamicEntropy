// The game cut into segments: each one ends with a goal.
//
// The micro bot plays the real game, one goal after the other. When it reaches
// a goal, the game is saved: every other bot plays the next segment from that
// same save, and only the time to the segment's goal is measured. So the micro
// bot gives the reference, and the table shows where the others are slower.
//
// While in a segment, every bot works only for its goal (see `focus`): the
// goal's resources and their supply chain. Staying healthy and research
// (dreams → journal → Insight) go on all the time.

import type { Converter, Game } from '../game/engine.ts';

export interface Segment {
  id: string;
  name: string;
  /** The goal, as text. */
  goal: string;
  /** Is the goal reached? */
  done(game: Game): boolean;
  /** The resources this segment works for (their supply chains, and the upgrades on them). */
  focus(game: Game): string[];
}

/** The second fire: part of getting to the first Tool. */
export const FURNACE = 'build_furnace';

/** Clothes are full when not even one more batch fits (sewing waits for room, work keeps wearing them). */
const wardrobeFull = (g: Game) => {
  const sewn = g.converter('sew_clothes').makes.find((m) => m.resource.id === 'clothes')?.amount ?? 1;
  return g.resource('clothes').amount >= g.resource('clothes').max - sewn;
};

export const SEGMENTS: Segment[] = [
  {
    id: 'clothes',
    name: 'Full wardrobe',
    goal: 'Clothes 190+/200',
    done: wardrobeFull,
    focus: () => ['clothes'],
  },
  {
    // Bricks, the Furnace (a second fire, for the forge's 220°), iron, a Tool.
    id: 'forge',
    name: 'First tool',
    goal: '1 Tool made',
    done: (g) => g.resource('tool').amount >= 1,
    focus: (g) => ['tool', ...(g.upgrade(FURNACE).bought ? [] : g.upgrade(FURNACE).costs.map((c) => c.resource.id))],
  },
  {
    id: 'final',
    name: 'Wake up',
    goal: 'Literally wake up...',
    done: (g) => g.upgrades.some((u) => u.def.final && u.bought),
    focus: (g) => g.upgrades.find((u) => u.def.final)?.costs.map((c) => c.resource.id) ?? [],
  },
];

/**
 * The nodes that make these resources, and the nodes that make what those use,
 * and so on: every node that makes a resource as its main output (or, if none
 * does, as a side product), every fire for a temperature, and what keeps a
 * "no more than" condition (the pump that keeps the mine dry). Stamina and dreams
 * come from sleeping: not followed. Optional inputs (fertilizer, clothes) aren't
 * needed: not followed either. Nodes not built yet are left out.
 */
export function supplyChain(game: Game, ids: string[]): Converter[] {
  const todo = [...ids];
  const done = new Set<string>();
  const nodes = new Set<Converter>();
  while (todo.length) {
    const id = todo.pop()!;
    if (done.has(id)) continue;
    done.add(id);
    const res = game.resource(id);
    if (res.def.awake || res.def.dream) continue;
    const makers = game.converters.filter((c) => !c.locked && !c.def.unstoppable && c.makes.some((m) => m.resource === res && m.amount > 0));
    const main = makers.filter((c) => c.makes.some((m) => m.resource === res && m.amount > 0 && !m.byproduct));
    for (const c of res.def.heat || main.length === 0 ? makers : main) {
      if (nodes.has(c)) continue;
      nodes.add(c);
      for (const n of c.needs) {
        if (n.heat) todo.push(...n.heat.map((f) => f.id));
        else if (!n.optional && (n.kind === 'consume' || n.kind === 'catalyst')) todo.push(n.resource.id);
        else if (n.kind === 'condition' && !n.resource.def.awake && !n.resource.def.dream) {
          // "Only while there's at most this much" (the mine floods): the nodes that take it away (the pump).
          for (const d of game.converters) {
            if (d.locked || nodes.has(d) || !d.needs.some((m) => m.resource === n.resource && m.kind === 'consume')) continue;
            nodes.add(d);
            for (const m of d.needs) if (!m.optional && m.kind === 'consume') todo.push(m.resource.id);
          }
        }
      }
    }
  }
  return [...nodes];
}
