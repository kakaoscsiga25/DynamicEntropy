// A small made-up game for testing the engine's rules, independent of the real
// content (so balancing the real numbers never breaks these tests).
import type { ConverterDef, GameData, ResourceDef, UpgradeDef } from '../defs.ts';
import { DEFAULT_CYCLE_SECONDS, Game, TICKS_PER_SECOND } from '../engine.ts';

const res = (id: string, max: number, extra: Partial<ResourceDef> = {}): ResourceDef => ({
  id, name: id[0].toUpperCase() + id.slice(1), max, icon: '•', color: '#888', group: 'Test', ...extra,
});

const node = (id: string, def: Partial<ConverterDef>): ConverterDef => ({
  id, name: id, region: 'test', x: 0, y: 0, needs: [], makes: [], ...def,
});

export const FIXTURE: GameData = {
  resources: [
    res('stamina', 100, { start: 100, awake: true, spent: [{ res: 'tiredness', amount: 1 }] }),
    res('tiredness', 200),
    res('stress', 100),
    res('slumber', 100, { asleep: true }),
    res('dreaming', 100, { dream: true }),
    res('health', 100, { start: 100 }),
    res('productivity', 100, { start: 100 }),
    res('sickness', 100),
    res('injury', 200),
    res('clothes', 20),
    res('food', 100, { fade: { rate: 0.1 } }),
    res('apple', 100, { fade: { rate: 0.05, into: 'compost', yield: 0.5 } }),
    res('compost', 100),
    res('memory', 100, { fade: { rate: 0.1, awakeOnly: true } }),
    res('soil', 100, { regen: 1 }),
    res('wood', 100),
    res('fire', 100, { heat: true, fade: { rate: 0.01 } }),
    res('kiln', 100, { heat: true, fade: { rate: 0.01 } }),
    res('clay', 100),
    res('brick', 100),
    res('wheat', 100),
    res('hay', 100),
    res('ash', 100),
    res('fish', 40),
    res('tool', 10),
  ],
  regions: [{ id: 'test', name: 'Test', color: '#888' }],
  converters: [
    node('wake_up', {
      unstoppable: true,
      needs: [{ res: 'dreaming', amount: 100, atLeast: 100 }],
      makes: [{ res: 'stamina', amount: 100 }, { res: 'memory', amount: 5, byproduct: true }],
    }),
    node('sleep', {
      unstoppable: true,
      needs: [{ res: 'stamina', amount: 0, atMost: 0.99 }, { res: 'dreaming', amount: 0 }],
      makes: [{ res: 'dreaming', amount: 50 }],
    }),
    node('spawn', {
      nature: true,
      growth: { res: 'fish', shape: 'logistic' },
      needs: [{ res: 'fish', amount: 0, atLeast: 1 }],
      makes: [{ res: 'fish', amount: 1 }],
    }),
    node('fireplace', {
      throttle: { label: 'Wood', min: 0, max: 1, step: 0.01, start: 0.5 },
      needs: [{ res: 'wood', amount: 1 }, { res: 'fire', amount: 0, atLeast: 5 }],
      makes: [{ res: 'fire', amount: 2 }, { res: 'ash', amount: 0.2 }],
    }),
    node('kiln_fire', {
      requires: 'build_kiln',
      throttle: { label: 'Wood', min: 0, max: 1, step: 0.01, start: 0.5 },
      needs: [{ res: 'wood', amount: 1 }],
      makes: [{ res: 'kiln', amount: 2 }],
    }),
    node('chop', {
      wear: { perCycle: 10, sharpen: [{ res: 'stamina', amount: 5 }], repair: [{ res: 'tool', amount: 1 }] },
      needs: [{ res: 'stamina', amount: 10 }],
      makes: [{ res: 'wood', amount: 1 }],
    }),
    node('gather', {
      needs: [{ res: 'stamina', amount: 5 }],
      makes: [{ res: 'apple', amount: 3 }],
    }),
    node('bake', {
      heat: [60, 90],
      needs: [{ res: 'clay', amount: 2 }],
      makes: [{ res: 'brick', amount: 1 }],
    }),
    node('field', {
      growth: { res: 'soil', base: 0.5, perUnit: 0.005, maxFactor: 1 },
      needs: [{ res: 'ash', amount: 0.5, optional: true, yields: { res: 'soil', amount: 4 } }],
      makes: [],
      parts: [
        { id: 'wheat', name: 'Wheat', icon: '•', color: '#888', start: 1, needs: [{ res: 'soil', amount: 1, optional: true }], makes: [{ res: 'wheat', amount: 2 }] },
        { id: 'clover', name: 'Clover', icon: '•', color: '#888', start: 0, makes: [{ res: 'hay', amount: 2 }, { res: 'soil', amount: 1, byproduct: true }] },
      ],
    }),
    node('fishing', {
      needs: [{ res: 'fish', amount: 1 }],
      makes: [{ res: 'food', amount: 1 }],
    }),
    node('eat', {
      needs: [{ res: 'food', amount: 1 }, { res: 'stamina', amount: 0, atMost: 0.5, ofMax: true }],
      makes: [{ res: 'stamina', amount: 10 }],
    }),
    // Hard work: 4 Injuries a cycle, only 1 when it can wear 1 Clothes.
    node('dig', {
      needs: [{ res: 'stamina', amount: 10 }, { res: 'clothes', amount: 1, optional: true, protects: true }],
      makes: [{ res: 'clay', amount: 1 }, { res: 'injury', amount: 4, worn: 1, byproduct: true }],
    }),
    // A dream: works on Slumber (up to 4× its 5) while you sleep, starts only while Dreaming ≤ 50.
    node('dream', {
      unstoppable: true,
      needs: [
        { res: 'slumber', amount: 5, fuel: 4 },
        { res: 'dreaming', amount: 0, atMost: 50, atStart: true },
        { res: 'stress', amount: 2, optional: true },
      ],
      makes: [{ res: 'memory', amount: 2 }],
    }),
    // Twice as fast and ×1.5 output by a fire at 20–60°.
    node('dry', {
      boost: { heat: [20, 60], speed: 2, output: 1.5, label: 'By the fire' },
      needs: [{ res: 'clay', amount: 1 }],
      makes: [{ res: 'brick', amount: 1 }],
    }),
  ],
  upgrades: [
    { id: 'steady_pace', name: 'Steady pace', unlocks: 'pace', section: 'mind', costs: [], changes: [] },
    { id: 'overtime', name: 'Overtime', unlocks: 'overclock', requires: ['steady_pace'], section: 'mind', costs: [], changes: [] },
    { id: 'thermostat', name: 'Thermostat', unlocks: 'thermostat', section: 'mind', costs: [], changes: [] },
    { id: 'maintenance', name: 'Maintenance', unlocks: 'maintenance', section: 'mind', costs: [], changes: [] },
    {
      id: 'warden', name: 'Warden', section: 'mind', costs: [], changes: [],
      guard: { converter: 'fishing', res: 'fish', atLeast: 0.5, ofMax: true, label: 'half full' },
    },
    { id: 'build_kiln', name: 'Kiln', section: 'home', costs: [{ res: 'brick', amount: 5 }], changes: [] },
    { id: 'cellar', name: 'Cellar', section: 'home', costs: [], changes: [], fade: [{ res: 'apple', factor: 0.5 }] },
    { id: 'sturdy', name: 'Sturdy clothes', section: 'home', costs: [], changes: [], lasts: [{ res: 'clothes', factor: 0.5 }] },
    {
      id: 'gloves', name: 'Gloves', costs: [],
      changes: [{ converter: 'dig', mode: 'by', needs: [{ res: 'clothes', amount: 1 }], makes: [{ res: 'injury', worn: -0.5 }] }],
    },
    { id: 'axe', name: 'Axe', tool: true, costs: [], changes: [{ converter: 'chop', mode: 'by', makes: [{ res: 'wood', amount: 1 }] }] },
    { id: 'big_field', name: 'Big field', costs: [], changes: [{ converter: 'field', mode: 'by', makes: [{ res: 'wheat', amount: 2 }] }] },
    { id: 'rich_ash', name: 'Rich ash', costs: [], changes: [{ converter: 'field', mode: 'by', needs: [{ res: 'ash', yields: { res: 'soil', amount: 2 } }] }] },
  ] satisfies UpgradeDef[],
  sections: [{ id: 'home', name: 'Home' }, { id: 'mind', name: 'Mind', panel: 'research' }],
};

/**
 * The same game with Health (Food 40 points while ≥ 50, Clothes 20 while ≥ 5,
 * No sickness 40; Productivity follows it fast: 0.5 a second) and Injuries that
 * slow manual work (none up to 10, 60% speed at 100, 10% at 200).
 */
export const FIXTURE_HEALTH: GameData = {
  ...FIXTURE,
  health: {
    res: 'health',
    parts: [
      { kind: 'stock', name: 'Food', res: 'food', points: 40, full: 50 },
      { kind: 'stock', name: 'Clothes', res: 'clothes', points: 20, full: 5 },
      { kind: 'inverse', name: 'No sickness', res: 'sickness', points: 40, full: 100 },
    ],
    productivity: { res: 'productivity', rate: 0.5, min: 1 },
  },
  injury: { res: 'injury', speed: [[10, 1], [100, 0.6], [200, 0.1]] },
};

/** The same game where Stress makes the dream shallower (×0.5 at 100) and gathering make less (×0.5 at 100). */
export const FIXTURE_MIND: GameData = {
  ...FIXTURE,
  effects: [
    { res: 'stress', nodes: ['dream'], mode: 'depth', curve: [[0, 1], [100, 0.5]], label: 'Stress' },
    { res: 'stress', nodes: ['gather'], mode: 'output', curve: [[0, 1], [100, 0.5]], label: 'Stress' },
  ],
};

/** Ticks in one cycle at 100% pace (10). */
export const CYCLE = DEFAULT_CYCLE_SECONDS * TICKS_PER_SECOND;

export function run(g: Game, ticks: number) {
  for (let i = 0; i < ticks; i++) g.tick();
}

export const testGame = (data: GameData = FIXTURE) => new Game(data);
