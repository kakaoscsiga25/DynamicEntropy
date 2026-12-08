import type { EffectDef, HealthDef, InjuryDef, RegionDef, ResourceDef } from '../defs.ts';
import { PHASES } from './nodes.ts';

// Every resource of the game, grouped like the resource panel on the left.
// max = storage limit at the start (buildings raise it). fade = loses that share
// of its stock every second (0.01 = 1%/s): it settles where refilling = fading.
// regen = recovers by itself, this much per second.
// asleep = only there while you sleep (dream nodes rest by day); spent = using it
// up adds this much of something else (Stamina spent tires you).

export const RESOURCES: ResourceDef[] = [
  // ---- Body: you, the dreamer
  // Every Stamina you spend (work, building, twiddling your thumbs) leaves 1 Tiredness and a little Stress.
  {
    id: 'stamina', name: 'Stamina', start: 100, max: 100, icon: '⚡', color: '#f5c542', group: 'Body', hub: true, awake: true,
    spent: [{ res: 'tiredness', amount: 1 }, { res: 'stress', amount: 0.04 }],
  },
  // The night's clock: you wake up at 100. Its phases (light sleep, deep sleep, REM) are the dream islands.
  {
    id: 'dreaming', name: 'Dreaming', max: 100, icon: '💤', color: '#b48cff', group: 'Body', dream: true,
    bands: [
      { from: PHASES.light[0], to: PHASES.light[1], label: 'Light sleep', color: '#8fa8ff' },
      { from: PHASES.deep[0], to: PHASES.deep[1], label: 'Deep sleep', color: '#6f6bd8' },
      { from: PHASES.rem[0], to: PHASES.rem[1], label: 'REM', color: '#e08cff' },
    ],
  },
  // Sleep debt: a night pays back about a day's work (100). More than that (you ate
  // to stay awake) carries over to the next day, and above 100 it stresses you.
  { id: 'tiredness', name: 'Tiredness', max: 200, icon: '🥱', color: '#c7b8a0', group: 'Body', bad: true },
  // Health = food, clothes and no disease (see HEALTH below); Productivity follows it.
  { id: 'health', name: 'Health', start: 100, max: 100, unit: '%', icon: '❤️', color: '#ff5c7a', group: 'Body' },
  // How much your manual work makes.
  { id: 'productivity', name: 'Productivity', start: 100, max: 100, unit: '%', icon: '💪', color: '#ffa94d', group: 'Body' },
  // Nutrition: you start well fed, and it runs out slowly.
  { id: 'grains', name: 'Grains', start: 60, max: 100, icon: '🥖', color: '#e0a458', group: 'Body', fade: { rate: 0.002 } },
  { id: 'vitamins', name: 'Vitamins', start: 60, max: 100, icon: '🍊', color: '#ff9f43', group: 'Body', fade: { rate: 0.002 } },
  { id: 'protein', name: 'Protein', start: 60, max: 100, icon: '🍗', color: '#d98c6a', group: 'Body', fade: { rate: 0.002 } },
  { id: 'calcium', name: 'Calcium', start: 60, max: 100, icon: '🦴', color: '#efe6cf', group: 'Body', fade: { rate: 0.002 } },
  // Clothes don't wear out by themselves: hard work wears them (they protect you from Injuries).
  { id: 'clothes', name: 'Clothes', start: 60, max: 200, icon: '👕', color: '#7fa7e8', group: 'Body', hub: true },
  // Low Hygiene and cold nights make you sick (see the Care island).
  { id: 'hygiene', name: 'Hygiene', start: 60, max: 100, icon: '✨', color: '#9fe7ff', group: 'Body', fade: { rate: 0.006 } },
  // Disease goes away only slowly by itself: medicine cures it fast.
  { id: 'disease', name: 'Disease', max: 100, unit: '%', icon: '🤒', color: '#9ccf5a', group: 'Body', fade: { rate: 0.004 } },
  // Hard work hurts (less in clothes); Injuries slow down your manual work (see INJURY
  // below) and heal slowly by themselves. Bandages help a little.
  { id: 'injury', name: 'Injuries', max: 200, icon: '🤕', color: '#e07a7a', group: 'Body', fade: { rate: 0.002 } },

  // ---- Mood: the day leaves Stress; unwind it in your light sleep, or it spoils your dreams.
  { id: 'stress', name: 'Stress', max: 100, icon: '😣', color: '#ff9f7a', group: 'Mood', bad: true, fade: { rate: 0.002 } },
  // Insomnia: falling asleep stressed. The fragments are harder to make sense of (the journal makes less Insight).
  { id: 'insomnia', name: 'Insomnia', max: 100, icon: '🦉', color: '#8f7fd1', group: 'Mood', bad: true, fade: { rate: 0.004 } },
  // Gloom (a kind of depression): nightmares leave it; your REM dreams make less while you have it.
  { id: 'gloom', name: 'Gloom', max: 100, icon: '🌧️', color: '#7a86a8', group: 'Mood', bad: true, fade: { rate: 0.003 } },

  // ---- Dream: made while you sleep, and fading while you're awake (dreams are forgotten).
  // Slumber: how deep you sleep (better houses give more). The dream phases run on it.
  { id: 'slumber', name: 'Slumber', max: 100, icon: '🌌', color: '#6f6bd8', group: 'Dream', asleep: true, fade: { rate: 1, awakeOnly: true } },
  { id: 'memories', name: 'Memories', max: 50, icon: '🧩', color: '#d4a5ff', group: 'Dream', fade: { rate: 0.05, awakeOnly: true } },
  { id: 'symbols', name: 'Symbols', max: 50, icon: '🔣', color: '#8ec5ff', group: 'Dream', fade: { rate: 0.05, awakeOnly: true } },
  { id: 'stardust', name: 'Stardust', max: 50, icon: '⭐', color: '#ffe9a3', group: 'Dream', fade: { rate: 0.05, awakeOnly: true } },
  // Visions: what you remember when you wake up (Wake up turns them into Dream fragments).
  { id: 'visions', name: 'Visions', max: 50, icon: '🔮', color: '#e08cff', group: 'Dream', fade: { rate: 0.2, awakeOnly: true } },
  // Moonstone: dreams that keep. It pays for the Dreams panel.
  { id: 'moonstone', name: 'Moonstone', max: 50, icon: '💎', color: '#b8f0ff', group: 'Dream' },

  // ---- Care: herbs, medicine and bandages
  { id: 'herbs', name: 'Herbs', max: 50, icon: '🍃', color: '#7bd389', group: 'Care', fade: { rate: 0.005 } },
  { id: 'medicine', name: 'Medicine', max: 20, icon: '💊', color: '#7ee0b5', group: 'Care' },
  { id: 'bandage', name: 'Bandage', max: 30, icon: '🩹', color: '#f3d7c4', group: 'Care' },

  // ---- Mind: what you take with you from your dreams
  { id: 'fragment', name: 'Dream fragment', short: 'Fragment', max: 20, icon: '🌙', color: '#c9a6ff', group: 'Mind', fade: { rate: 0.06, awakeOnly: true } },
  { id: 'pulp', name: 'Pulp', max: 30, icon: '🧽', color: '#d8cfb0', group: 'Mind' },
  { id: 'paper', name: 'Paper', max: 50, icon: '📜', color: '#f1e3c2', group: 'Mind' },
  { id: 'ink', name: 'Ink', max: 30, icon: '🖋️', color: '#6f7fb8', group: 'Mind' },
  { id: 'insight', name: 'Insight', max: 50, icon: '💡', color: '#ffe066', group: 'Mind' },

  // ---- Wilds
  { id: 'water', name: 'Water', max: 100, icon: '💧', color: '#4aa8ff', group: 'Wilds', hub: true },
  { id: 'fruit', name: 'Fruit', max: 100, icon: '🍎', color: '#ff6b81', group: 'Wilds', fade: { rate: 0.02, into: 'compost', yield: 0.15 } },
  { id: 'seed', name: 'Seed', max: 100, icon: '🌰', color: '#d2a66a', group: 'Wilds' },
  { id: 'plant', name: 'Plant', max: 100, icon: '🌿', color: '#4cd06d', group: 'Wilds' },
  { id: 'wood', name: 'Wood', max: 100, icon: '🪵', color: '#c08552', group: 'Wilds' },
  { id: 'compost', name: 'Compost', max: 50, icon: '🪱', color: '#a0785a', group: 'Wilds' },

  // ---- Fire & Clay: fires are temperatures (°), they cool down by 1.5% a second.
  // Two fires cover all the work: one at about 80° (cooking, baking, soap, drying)
  // and one at about 220° (bricks, iron, tools). The Furnace gets up to 300°. The
  // Fireplace at most to 210°: bricks yes, but between two loads of wood it drops
  // below the smelter's 200°: steady heat for iron takes the Furnace.
  { id: 'fire', name: 'Fire', max: 210, unit: '°', icon: '🔥', color: '#ff8a3d', group: 'Fire & Clay', hub: true, heat: true, fade: { rate: 0.015 } },
  { id: 'furnace', name: 'Furnace', max: 300, unit: '°', icon: '♨️', color: '#ff5d3d', group: 'Fire & Clay', hub: true, heat: true, fade: { rate: 0.015 } },
  // Ash blows away slowly; a hot fire makes more than that, and a full ash heap stops the fire.
  { id: 'ash', name: 'Ash', max: 30, icon: '🌫️', color: '#a9a9b8', group: 'Fire & Clay', fade: { rate: 0.006 } },
  { id: 'clay', name: 'Clay', max: 100, icon: '🏺', color: '#c99a6e', group: 'Fire & Clay' },
  { id: 'stone', name: 'Stone', max: 100, icon: '⛰️', color: '#a7a9ac', group: 'Fire & Clay' },
  { id: 'brick', name: 'Brick', max: 100, icon: '🧱', color: '#e0604a', group: 'Fire & Clay' },
  { id: 'soap', name: 'Soap', max: 20, icon: '🧼', color: '#c6f0e0', group: 'Fire & Clay' },

  // ---- Fields
  // Comes back only from fallow land and compost (Fertilize), not by itself.
  { id: 'soil', name: 'Soil', start: 70, max: 100, icon: '🟫', color: '#9b6b43', group: 'Fields' },
  { id: 'wheat', name: 'Wheat', max: 100, icon: '🌾', color: '#e8c547', group: 'Fields' },
  { id: 'cotton', name: 'Cotton', max: 100, icon: '☁️', color: '#e9ecf5', group: 'Fields' },
  { id: 'hay', name: 'Hay', max: 100, icon: '🍀', color: '#8fd16a', group: 'Fields' },
  { id: 'flour', name: 'Flour', max: 100, icon: '🥣', color: '#efe3c8', group: 'Fields' },
  { id: 'starter', name: 'Starter', max: 30, icon: '🫙', color: '#f3d9a4', group: 'Fields', fade: { rate: 0.02 } },
  { id: 'bread', name: 'Bread', max: 50, icon: '🍞', color: '#e0a458', group: 'Fields', fade: { rate: 0.006 } },
  { id: 'fabric', name: 'Fabric', max: 50, icon: '🧵', color: '#e58fd8', group: 'Fields' },

  // ---- Pasture
  { id: 'sheep', name: 'Sheep', max: 20, icon: '🐑', color: '#eef0f7', group: 'Pasture' },
  { id: 'wool', name: 'Wool', max: 50, icon: '🧶', color: '#d9b8f0', group: 'Pasture' },
  { id: 'manure', name: 'Manure', max: 30, icon: '💩', color: '#8a5a3c', group: 'Pasture' },
  // Fresh milk goes off fast; cheese keeps longer than bread.
  { id: 'milk', name: 'Milk', max: 30, icon: '🥛', color: '#f5f7ff', group: 'Pasture', fade: { rate: 0.03 } },
  { id: 'cheese', name: 'Cheese', max: 30, icon: '🧀', color: '#ffd166', group: 'Pasture', fade: { rate: 0.002 } },

  // ---- Pond
  { id: 'fish', name: 'Fish', max: 40, icon: '🐟', color: '#5fb8e8', group: 'Pond' },
  { id: 'catch', name: 'Fresh fish', max: 30, icon: '🐠', color: '#7fd0f0', group: 'Pond', fade: { rate: 0.04 } },

  // ---- Forge
  { id: 'depth', name: 'Mine depth', max: 100, unit: 'm', icon: '⛏️', color: '#8b8fa3', group: 'Forge' },
  { id: 'mine_water', name: 'Mine water', max: 50, icon: '🫧', color: '#3f7fbf', group: 'Forge' },
  { id: 'iron_ore', name: 'Iron ore', max: 100, icon: '🪨', color: '#9aa1ad', group: 'Forge' },
  { id: 'iron', name: 'Iron', max: 50, icon: '🔩', color: '#bcc8dc', group: 'Forge' },
  { id: 'tool', name: 'Tool', max: 10, icon: '🔨', color: '#8fd3f0', group: 'Forge' },
];

export const REGIONS: RegionDef[] = [
  // The dream islands (left of Home), in the order of the night.
  { id: 'dream_light', name: 'Light sleep', color: '#8fa8ff', dream: true },
  { id: 'dream_deep', name: 'Deep sleep', color: '#7d78f0', dream: true },
  { id: 'dream_rem', name: 'REM', color: '#e08cff', dream: true },
  { id: 'home', name: 'Home', color: '#b48cff' },
  { id: 'care', name: 'Care', color: '#7ee0b5' },
  { id: 'wilds', name: 'Wilds', color: '#4cd06d' },
  { id: 'fire_clay', name: 'Fire & Clay', color: '#ff8a3d' },
  { id: 'fields', name: 'Fields', color: '#e8c547' },
  { id: 'pasture', name: 'Pasture', color: '#c9d6a0' },
  { id: 'pond', name: 'Pond', color: '#5fb8e8' },
  { id: 'forge', name: 'Forge', color: '#8fb3d9' },
  // What happens to stored goods by themselves (fruit rotting into compost).
  { id: 'storage', name: 'Storage', color: '#c9a36b' },
];

/**
 * Health: 100 points split between its parts. Each part gives its points while
 * its stock is full enough; the food stocks fade, so Health slowly drops unless
 * you keep eating a bit of everything. Disease takes the "No disease" part away.
 * Productivity (everything you make by hand is × Productivity / 100) slowly
 * follows Health: it takes about a quarter of an hour to catch up most of the way.
 */
export const HEALTH: HealthDef = {
  res: 'health',
  parts: [
    { kind: 'stock', name: 'Grains', res: 'grains', points: 15, full: 50 },
    { kind: 'stock', name: 'Vitamins', res: 'vitamins', points: 15, full: 50 },
    { kind: 'stock', name: 'Protein', res: 'protein', points: 15, full: 50 },
    { kind: 'stock', name: 'Calcium', res: 'calcium', points: 15, full: 50 },
    { kind: 'stock', name: 'Clothes', res: 'clothes', points: 15, full: 50 },
    { kind: 'inverse', name: 'No disease', res: 'disease', points: 25, full: 100 },
  ],
  productivity: { res: 'productivity', rate: 0.001, min: 1 },
};

/** Injuries slow down manual work: not at all up to 10, 60% speed at 100, 10% at 200. */
export const INJURY: InjuryDef = {
  res: 'injury',
  speed: [[10, 1], [100, 0.6], [200, 0.1]],
};

/**
 * States of mind: how they change the nodes they touch, by their level.
 * Stress makes the deep sleep and the dreams shallower (everything there works
 * at that share); Gloom greys the REM dreams; Insomnia makes the journal write
 * less Insight from the same fragments.
 */
export const EFFECTS: EffectDef[] = [
  { res: 'stress', nodes: ['deep_sleep', 'rem_sleep'], mode: 'depth', curve: [[10, 1], [100, 0.3]], label: 'Stress: shallower sleep' },
  { res: 'gloom', nodes: ['rem_sleep', 'flying'], mode: 'depth', curve: [[10, 1], [100, 0.4]], label: 'Gloom: grey dreams' },
  { res: 'insomnia', nodes: ['journal'], mode: 'output', curve: [[10, 1], [100, 0.4]], label: 'Insomnia: the fragments make less sense' },
];
