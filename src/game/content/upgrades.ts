import type { SectionDef, UpgradeDef } from '../defs.ts';
import { FOREST_MIN } from './nodes.ts';

// Upgrades in the Build, Research and Storage panels (not tied to one node), in sections.
// A section with panel: 'research' is listed in the Research panel, panel:
// 'storage' in the Storage panel (more room for resources), panel: 'dream' in the
// Dreams panel (paid with Moonstone, which only your dreams make).
// - changes: how nodes change (same as node upgrades, but name the node)
// - capacity: raises storage limits
// - fade: makes resources fade slower (factor 0.5 = half as fast)
// - lasts: protective gear lasts longer (factor 0.5 = nodes wear half as much)
// - guard: an automatic rule on a node (the player can switch it off)
// - unlocks: a skill (pace, overclock, thermostat, maintenance)

type SectionUpgrade = Omit<UpgradeDef, 'section'>;

export const SECTIONS: (SectionDef & { upgrades: SectionUpgrade[] })[] = [
  {
    id: 'home', name: 'Home',
    intro: 'A better place to sleep: deeper sleep (more 🌌 Slumber), so your dreams do more every night.',
    upgrades: [
      {
        id: 'shack', name: 'Shack', text: 'Poles and a roof of branches.',
        costs: [{ res: 'wood', amount: 15 }, { res: 'plant', amount: 20 }, { res: 'stamina', amount: 30 }],
        changes: [{ converter: 'sleep', mode: 'by', makes: [{ res: 'slumber', amount: 5 }] }],
      },
      {
        id: 'bed', name: 'Straw bed', text: 'Sweeter dreams.',
        costs: [{ res: 'hay', amount: 20 }, { res: 'fabric', amount: 8 }],
        changes: [{ converter: 'sleep', mode: 'by', makes: [{ res: 'slumber', amount: 5 }] }],
      },
      {
        id: 'small_house', name: 'Small house', text: 'Wattle and daub on a stone base.',
        costs: [{ res: 'clay', amount: 30 }, { res: 'wood', amount: 30 }, { res: 'stone', amount: 20 }, { res: 'stamina', amount: 50 }],
        requires: ['shack', 'bed'],
        changes: [{ converter: 'sleep', mode: 'by', makes: [{ res: 'slumber', amount: 10 }] }],
      },
      {
        id: 'house', name: 'House',
        costs: [{ res: 'brick', amount: 50 }, { res: 'wood', amount: 50 }, { res: 'stone', amount: 30 }, { res: 'stamina', amount: 55 }],
        requires: ['small_house'],
        changes: [{ converter: 'sleep', mode: 'by', makes: [{ res: 'slumber', amount: 15 }] }],
      },
    ],
  },
  {
    id: 'workshops', name: 'Workshops',
    intro: 'New places to work.',
    upgrades: [
      {
        id: 'build_furnace', name: 'Furnace', text: 'A second fire, built for heat: keep the Fireplace for baking and the Furnace hot for the forge.',
        costs: [{ res: 'stone', amount: 20 }, { res: 'clay', amount: 20 }, { res: 'brick', amount: 15 }, { res: 'stamina', amount: 40 }],
        changes: [],
      },
      {
        id: 'build_herb_garden', name: 'Herb garden', text: 'Herbs grow by themselves: no more picking them by hand.',
        costs: [{ res: 'seed', amount: 10 }, { res: 'herbs', amount: 5 }, { res: 'stamina', amount: 30 }],
        changes: [],
      },
    ],
  },
  {
    id: 'gear', name: 'Gear',
    intro: 'Clothes protect you at hard work, and wear out while they do.',
    upgrades: [
      {
        id: 'sturdy_clothes', name: 'Sturdy clothes', text: 'Woollen work clothes: they last twice as long.',
        costs: [{ res: 'fabric', amount: 12 }, { res: 'wool', amount: 10 }],
        changes: [],
        lasts: [{ res: 'clothes', factor: 0.5 }],
      },
    ],
  },
  {
    id: 'storage_materials', name: 'Materials', panel: 'storage',
    intro: 'Wood, stone, clay and bricks: the final upgrade needs more than they hold at first.',
    upgrades: [
      { id: 'woodshed', name: 'Woodshed', costs: [{ res: 'wood', amount: 30 }, { res: 'stamina', amount: 20 }], changes: [], capacity: [{ res: 'wood', amount: 100 }] },
      { id: 'brick_yard', name: 'Brick yard', costs: [{ res: 'brick', amount: 20 }, { res: 'wood', amount: 15 }], changes: [], capacity: [{ res: 'brick', amount: 100 }, { res: 'clay', amount: 100 }, { res: 'stone', amount: 100 }] },
      { id: 'cistern', name: 'Cistern', costs: [{ res: 'stone', amount: 20 }, { res: 'clay', amount: 10 }, { res: 'stamina', amount: 30 }], changes: [], capacity: [{ res: 'water', amount: 100 }] },
      { id: 'ash_pit', name: 'Ash pit', costs: [{ res: 'stone', amount: 10 }], changes: [], capacity: [{ res: 'ash', amount: 30 }] },
      { id: 'manure_pit', name: 'Manure pit', costs: [{ res: 'stamina', amount: 30 }], changes: [], capacity: [{ res: 'manure', amount: 30 }, { res: 'compost', amount: 50 }] },
    ],
  },
  {
    id: 'storage_food', name: 'Food', panel: 'storage',
    intro: 'Grain, fruit, bread, fish and cheese.',
    upgrades: [
      { id: 'granary', name: 'Granary', costs: [{ res: 'wood', amount: 25 }, { res: 'stone', amount: 15 }], changes: [], capacity: [{ res: 'seed', amount: 100 }, { res: 'wheat', amount: 100 }, { res: 'flour', amount: 50 }, { res: 'hay', amount: 100 }] },
      { id: 'pantry', name: 'Pantry', text: 'Clay pots and shelves.', costs: [{ res: 'clay', amount: 20 }, { res: 'wood', amount: 10 }], changes: [], capacity: [{ res: 'fruit', amount: 100 }, { res: 'bread', amount: 50 }, { res: 'catch', amount: 30 }, { res: 'cheese', amount: 30 }] },
    ],
  },
  {
    id: 'storage_crafts', name: 'Crafts', panel: 'storage',
    intro: 'Fabric, tools, paper and medicine.',
    upgrades: [
      { id: 'weaving_room', name: 'Weaving room', costs: [{ res: 'wood', amount: 30 }, { res: 'fabric', amount: 10 }], changes: [], capacity: [{ res: 'cotton', amount: 100 }, { res: 'fabric', amount: 50 }, { res: 'wool', amount: 50 }] },
      { id: 'toolshed', name: 'Toolshed', costs: [{ res: 'wood', amount: 40 }, { res: 'iron', amount: 5 }], changes: [], capacity: [{ res: 'tool', amount: 10 }, { res: 'iron', amount: 50 }, { res: 'iron_ore', amount: 100 }] },
      { id: 'bookshelf', name: 'Bookshelf', costs: [{ res: 'wood', amount: 30 }, { res: 'paper', amount: 10 }], changes: [], capacity: [{ res: 'paper', amount: 50 }, { res: 'ink', amount: 30 }, { res: 'insight', amount: 50 }] },
      { id: 'medicine_chest', name: 'Medicine chest', costs: [{ res: 'wood', amount: 10 }, { res: 'clay', amount: 5 }], changes: [], capacity: [{ res: 'medicine', amount: 20 }, { res: 'bandage', amount: 30 }, { res: 'herbs', amount: 50 }] },
    ],
  },
  {
    id: 'storage_animals', name: 'Animals', panel: 'storage',
    intro: 'Room for more fish and sheep.',
    upgrades: [
      { id: 'bigger_pond', name: 'Bigger pond', text: 'Dig it out: a bigger pond holds more fish (and refills faster).', costs: [{ res: 'stamina', amount: 60 }], changes: [], capacity: [{ res: 'fish', amount: 40 }] },
      { id: 'fenced_pasture', name: 'Fenced pasture', text: 'A hedge around a bigger pasture: room for a bigger flock.', costs: [{ res: 'wood', amount: 5 }, { res: 'plant', amount: 20 }], changes: [], capacity: [{ res: 'sheep', amount: 20 }] },
    ],
  },
  {
    id: 'preservation', name: 'Preservation',
    intro: 'Food keeps longer. Not a must: making just what you need works too.',
    upgrades: [
      {
        id: 'cellar', name: 'Cellar', text: 'Fruit, bread, fish, milk and cheese keep twice as long.',
        costs: [{ res: 'stone', amount: 30 }, { res: 'wood', amount: 10 }],
        changes: [],
        fade: [{ res: 'fruit', factor: 0.5 }, { res: 'bread', factor: 0.5 }, { res: 'catch', factor: 0.5 }, { res: 'milk', factor: 0.5 }, { res: 'cheese', factor: 0.5 }],
      },
      {
        id: 'starter_crock', name: 'Starter crock', text: 'The Starter dies twice as slowly.',
        costs: [{ res: 'clay', amount: 12 }],
        changes: [],
        fade: [{ res: 'starter', factor: 0.5 }],
      },
    ],
  },
  {
    id: 'mind', name: 'Mind', panel: 'research',
    intro: 'Paid with Insight from your dream journal: better ways to work, and things that run themselves.',
    upgrades: [
      { id: 'steady_pace', name: 'Steady pace', unlocks: 'pace', costs: [{ res: 'insight', amount: 2 }], changes: [] },
      {
        id: 'lucid_dreams', name: 'Lucid dreams', text: 'Two more Dream fragments every morning.',
        costs: [{ res: 'insight', amount: 10 }],
        changes: [{ converter: 'wake_up', mode: 'by', makes: [{ res: 'fragment', amount: 2 }] }],
      },
      { id: 'overtime', name: 'Overtime', unlocks: 'overclock', requires: ['steady_pace'], costs: [{ res: 'insight', amount: 25 }], changes: [] },
      { id: 'thermostat', name: 'Thermostat', text: 'Fires keep a temperature you set: the wood is added by itself.', unlocks: 'thermostat', costs: [{ res: 'insight', amount: 20 }], changes: [] },
      { id: 'maintenance', name: 'Maintenance', text: 'Tools are sharpened by themselves when they are worn down to 30%.', unlocks: 'maintenance', costs: [{ res: 'insight', amount: 20 }], changes: [] },
    ],
  },
  {
    id: 'rules', name: 'Habits', panel: 'research',
    intro: 'Rules a node follows by itself (you can switch them off in its details).',
    upgrades: [
      {
        id: 'forester', name: 'Forester', text: 'Wood cutting leaves the Forest enough to regrow.',
        costs: [{ res: 'insight', amount: 12 }], changes: [],
        guard: {
          converter: 'wood_cutting', res: 'plant', atLeast: FOREST_MIN,
          label: `Never cuts the Plant below ${FOREST_MIN} (the Forest keeps regrowing)`,
        },
      },
      {
        id: 'tailor', name: 'Tailor', text: 'Clothes are only sewn when they run low.',
        costs: [{ res: 'insight', amount: 6 }], changes: [],
        guard: { converter: 'sew_clothes', res: 'clothes', atMost: 80, label: 'Only while Clothes ≤ 80' },
      },
      {
        id: 'rationing', name: 'Rationing', text: 'Bread is only eaten when you need the grains: more is left for building.',
        costs: [{ res: 'insight', amount: 6 }], changes: [],
        guard: { converter: 'eat_bread', res: 'grains', atMost: 45, label: 'Only while Grains ≤ 45' },
      },
      {
        id: 'starter_keeper', name: 'Starter keeper', text: 'The Starter is only fed when it runs low.',
        costs: [{ res: 'insight', amount: 8 }], changes: [],
        guard: { converter: 'feed_starter', res: 'starter', atMost: 12, label: 'Only while Starter ≤ 12' },
      },
      {
        id: 'fish_warden', name: 'Fish warden', text: 'Fishing stops before the pond gets too empty.',
        costs: [{ res: 'insight', amount: 12 }], changes: [],
        guard: { converter: 'fishing', res: 'fish', atLeast: 0.5, ofMax: true, label: 'Never fishes the pond below half full' },
      },
    ],
  },
  {
    id: 'lore', name: 'Lore', panel: 'research',
    intro: 'Knowing how things work: less waste, less decay.',
    upgrades: [
      {
        id: 'fire_keeping', name: 'Fire keeping', text: 'Both fires cool down slower.',
        costs: [{ res: 'insight', amount: 12 }], changes: [],
        fade: [{ res: 'fire', factor: 0.94 }, { res: 'furnace', factor: 0.94 }],
      },
      {
        id: 'herbal_lore', name: 'Herbal lore', text: 'The right herb for the right illness: one dose cures more.',
        costs: [{ res: 'insight', amount: 10 }],
        changes: [{ converter: 'take_medicine', mode: 'by', needs: [{ res: 'disease', amount: 0.5, atLeast: 0.5 }] }],
      },
      {
        id: 'healers_lore', name: "Healer's lore", text: 'One dose cures even more.',
        costs: [{ res: 'insight', amount: 15 }],
        requires: ['herbal_lore'],
        changes: [{ converter: 'take_medicine', mode: 'by', needs: [{ res: 'disease', amount: 0.5, atLeast: 0.5 }] }],
      },
      {
        id: 'first_aid', name: 'First aid', text: 'One bandage helps more.',
        costs: [{ res: 'insight', amount: 8 }],
        changes: [{ converter: 'dress_wounds', mode: 'by', needs: [{ res: 'injury', amount: 0.5, atLeast: 0.5 }] }],
      },
    ],
  },

  // ---------------------------------------------------------------- Dreams (Moonstone)
  {
    id: 'sleep_rest', name: 'Rest', panel: 'dream',
    intro: 'A well rested body: more Stamina every morning (a longer day; the night pays back 100 Tiredness, rest pays back the rest).',
    upgrades: [
      {
        id: 'restful_sleep', name: 'Restful sleep', text: 'You wake up with more Stamina.',
        costs: [{ res: 'moonstone', amount: 8 }],
        capacity: [{ res: 'stamina', amount: 20 }],
        changes: [{ converter: 'wake_up', mode: 'by', makes: [{ res: 'stamina', amount: 20 }] }],
      },
      {
        id: 'well_rested', name: 'Well rested', text: 'Even more Stamina every morning.',
        costs: [{ res: 'moonstone', amount: 24 }],
        requires: ['restful_sleep'],
        capacity: [{ res: 'stamina', amount: 20 }],
        changes: [{ converter: 'wake_up', mode: 'by', makes: [{ res: 'stamina', amount: 20 }] }],
      },
    ],
  },
  {
    id: 'sleep_light', name: 'Light sleep', panel: 'dream',
    intro: 'Letting the day go.',
    upgrades: [
      {
        id: 'calm_waters', name: 'Calm waters', text: 'Unwinding takes twice as much Stress away.',
        costs: [{ res: 'moonstone', amount: 3 }],
        changes: [{ converter: 'light_sleep', mode: 'by', needs: [{ res: 'stress', amount: 2 }] }],
      },
      {
        id: 'vivid_memories', name: 'Vivid memories', text: 'Replaying the day makes more Memories.',
        costs: [{ res: 'moonstone', amount: 5 }],
        changes: [{ converter: 'light_sleep', mode: 'by', makes: [{ res: 'memories', amount: 1 }] }],
      },
    ],
  },
  {
    id: 'sleep_deep', name: 'Deep sleep', panel: 'dream',
    intro: 'Where the body rests and the memories settle.',
    upgrades: [
      {
        id: 'sound_sleep', name: 'Sound sleep', text: 'Rest pays back twice as much.',
        costs: [{ res: 'moonstone', amount: 4 }],
        changes: [{ converter: 'deep_sleep', mode: 'by', needs: [{ res: 'tiredness', amount: 4 }, { res: 'insomnia', amount: 1 }] }],
      },
      {
        id: 'deep_dive', name: 'Deep dive', text: 'Diving brings up more Stardust.',
        costs: [{ res: 'moonstone', amount: 6 }],
        changes: [{ converter: 'deep_sleep', mode: 'by', makes: [{ res: 'stardust', amount: 0.5 }] }],
      },
      {
        id: 'memory_palace', name: 'Memory palace', text: 'Memories and Symbols are forgotten slower while you are awake.',
        costs: [{ res: 'moonstone', amount: 8 }],
        changes: [],
        fade: [{ res: 'memories', factor: 0.4 }, { res: 'symbols', factor: 0.4 }],
      },
    ],
  },
  {
    id: 'sleep_rem', name: 'REM', panel: 'dream',
    intro: 'The dreams you remember.',
    upgrades: [
      {
        id: 'dreamcatcher', name: 'Dreamcatcher', text: 'Nightmares only come when you are really stressed.',
        costs: [{ res: 'moonstone', amount: 5 }],
        changes: [{ converter: 'nightmare', mode: 'by', needs: [{ res: 'stress', atLeast: 20 }] }],
      },
      {
        id: 'clear_recall', name: 'Clear recall', text: 'More Dream fragments from the same Visions when you wake up.',
        costs: [{ res: 'moonstone', amount: 10 }],
        changes: [{ converter: 'wake_up', mode: 'by', needs: [{ res: 'visions', yields: { res: 'fragment', amount: 0.5 } }] }],
      },
      {
        id: 'moon_forge', name: 'Moon forge', text: 'Building makes more Moonstone from the same Stardust.',
        costs: [{ res: 'moonstone', amount: 12 }],
        changes: [{ converter: 'rem_sleep', mode: 'by', needs: [{ res: 'stardust', yields: { res: 'moonstone', amount: 0.15 } }] }],
      },
      {
        id: 'learn_flying', name: 'Flying', text: 'A dream of your own: Stardust straight into Visions.',
        costs: [{ res: 'moonstone', amount: 15 }],
        changes: [],
      },
    ],
  },
];
