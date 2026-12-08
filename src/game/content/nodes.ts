import type { ConverterDef } from '../defs.ts';

// Every node (converter) of the game: what it uses (needs) and makes per cycle.
// - amount: used up / made per cycle (default cycle: 1 s, `cycle` changes it)
// - atLeast / atMost: only runs while the stock is at least / at most this
//   (amount 0 = only a condition, nothing is used). ofMax: as a share of the limit.
// - optional: takes what's there, up to the amount (never blocks).
// - byproduct: not changed by growth / pace / Productivity / wear, never waits for room.
// - protects (Clothes): worn if there are some; then the node makes the `worn`
//   amount of Injuries instead of the full amount.
// - Nodes that use Stamina (manual work) make output × Productivity / 100, and
//   Injuries slow them down.
// - boost: works faster (speed) or makes more (output) while a fire is in the range.
// - heat: [min, max] temperature a fire (any of them) must be in.
// - starter: only gets something going that then keeps itself alive; no upgrades.
// - x / y: where the card sits on the map (world px), region: its island.
// The order is the priority: earlier nodes get shared inputs first.

/** The Forest regrows while it has at least this much Plant (the Forester rule keeps it). */
export const FOREST_MIN = 50;

/**
 * The phases of the night, by Dreaming (Sleep adds 5 a second: a night is 20 s).
 * A dream phase node starts its cycles only in its range (a started one finishes).
 */
export const PHASES = {
  light: [0, 25],
  deep: [30, 65],
  rem: [70, 100],
} as const;

/** Slumber a dream phase uses per cycle as written; it takes up to 8× that (all the houses: 40 a second). */
const SLUMBER = { res: 'slumber', amount: 5, fuel: 8 };

/** Hard work hurts: Clothes per cycle it wears out, Injuries per cycle without / with them. */
const hurts = (clothes: number, bare: number, worn: number) => ({
  need: { res: 'clothes', amount: clothes, optional: true, protects: true },
  make: { res: 'injury', amount: bare, worn, byproduct: true },
});
/** A worn-out tool is repaired with iron. */
const IRON_REPAIR = [{ res: 'iron', amount: 1 }, { res: 'stamina', amount: 10 }];
const WOOD_CUTTING = hurts(0.2, 3, 1);
const QUARRY = hurts(0.2, 2.5, 0.8);
const DIG_CLAY = hurts(0.15, 1.2, 0.4);
const IRON_MINE = hurts(0.2, 2, 0.6);
const TOOL_MAKER = hurts(0.15, 2.5, 0.8);
const GATHER_FRUIT = hurts(0.1, 0.4, 0.1);
const GATHER_HERBS = hurts(0.1, 0.3, 0.1);
const START_FIRE = hurts(0.1, 0.8, 0.2);
const BAKING = hurts(0.1, 0.5, 0.1);
const SHEARING = hurts(0.1, 0.5, 0.1);
const TAME_SHEEP = hurts(0.5, 3, 1);
const FISHING = hurts(0.1, 0.3, 0.1);

export const NODES: ConverterDef[] = [
  // ======================================================== Home: sleeping, eating
  {
    id: 'wake_up', name: 'Wake up', region: 'home', x: -940, y: 740, unstoppable: true,
    // You remember your Visions as Dream fragments (and a bit more): write them
    // down before they fade.
    needs: [
      { res: 'dreaming', amount: 100, atLeast: 100 },
      { res: 'visions', amount: 50, optional: true, yields: { res: 'fragment', amount: 1 } },
    ],
    makes: [{ res: 'stamina', amount: 100 }, { res: 'fragment', amount: 1, byproduct: true }],
  },
  {
    id: 'sleep', name: 'Sleep', region: 'home', x: -940, y: 560, unstoppable: true,
    // You fall asleep when you have at most 1 Stamina left. A night (20 s) pays
    // back a day's Tiredness; better houses make the sleep deeper (more Slumber).
    needs: [
      { res: 'stamina', amount: 0, atMost: 1 },
      { res: 'dreaming', amount: 0 },
      { res: 'tiredness', amount: 5, optional: true },
    ],
    makes: [{ res: 'dreaming', amount: 5 }, { res: 'slumber', amount: 5 }],
  },

  // ======================================================== Dreams: while you sleep
  // The night goes light sleep → deep sleep → REM (see PHASES). Each phase splits
  // its Slumber between its parts (the player sets the shares); more Slumber
  // (better houses) does more of everything. Stress makes the deep sleep and the
  // dreams shallower, Gloom greys the dreams (see EFFECTS in resources.ts).
  {
    id: 'light_sleep', name: 'Light sleep', region: 'dream_light', x: -1320, y: 540, unstoppable: true,
    split: {
      title: 'Light sleep',
      of: 'the Slumber',
      text: "Unwinding takes the day's Stress away (stressed, your deep sleep and dreams are shallower, and you may get Insomnia). Replaying the day makes Memories for the deep sleep.",
    },
    needs: [SLUMBER, { res: 'dreaming', amount: 0, atMost: PHASES.light[1], atStart: true }],
    makes: [],
    parts: [
      { id: 'unwind', name: 'Unwind', icon: '🫧', color: '#9fd8ff', start: 0.5, needs: [{ res: 'stress', amount: 2, optional: true }] },
      { id: 'replay', name: 'Replay the day', icon: '🧩', color: '#d4a5ff', start: 0.5, makes: [{ res: 'memories', amount: 2 }] },
    ],
  },
  {
    // Falling asleep stressed keeps you awake at night.
    id: 'restless', name: 'Restless', region: 'dream_light', x: -1320, y: 740, nature: true,
    needs: [
      { res: 'slumber', amount: 0 },
      { res: 'dreaming', amount: 0, atMost: PHASES.light[1] },
      { res: 'stress', amount: 0, atLeast: 40 },
    ],
    makes: [{ res: 'insomnia', amount: 1, byproduct: true }],
  },
  {
    id: 'deep_sleep', name: 'Deep sleep', region: 'dream_deep', x: -1640, y: 540, unstoppable: true,
    split: {
      title: 'Deep sleep',
      of: 'the Slumber',
      text: 'Rest pays back Tiredness (your sleep debt) and Insomnia. Consolidating turns Memories into Symbols for your dreams; diving brings up Stardust.',
    },
    needs: [SLUMBER, { res: 'dreaming', amount: 0, atLeast: PHASES.deep[0], atMost: PHASES.deep[1], atStart: true }],
    makes: [],
    parts: [
      {
        id: 'rest', name: 'Rest', icon: '🛌', color: '#c7b8a0', start: 0.4,
        needs: [{ res: 'tiredness', amount: 4, optional: true }, { res: 'insomnia', amount: 1, optional: true }],
      },
      {
        id: 'consolidate', name: 'Consolidate', icon: '🔣', color: '#8ec5ff', start: 0.3,
        needs: [{ res: 'memories', amount: 2, optional: true, yields: { res: 'symbols', amount: 0.5 } }],
      },
      { id: 'dive', name: 'Dive', icon: '⭐', color: '#ffe9a3', start: 0.3, makes: [{ res: 'stardust', amount: 1 }] },
    ],
  },
  {
    id: 'rem_sleep', name: 'REM sleep', region: 'dream_rem', x: -1960, y: 540, unstoppable: true,
    split: {
      title: 'REM sleep',
      of: 'the Slumber',
      text: 'Vivid dreams turn Symbols into Visions: you remember them as Dream fragments when you wake up. Building turns Stardust into Moonstone (the Dreams panel). Bright dreams chase the Gloom away.',
    },
    needs: [SLUMBER, { res: 'dreaming', amount: 0, atLeast: PHASES.rem[0] }],
    makes: [],
    parts: [
      {
        id: 'vivid', name: 'Vivid dreams', icon: '🔮', color: '#e08cff', start: 0.5,
        needs: [{ res: 'symbols', amount: 2, optional: true, yields: { res: 'visions', amount: 1 } }],
      },
      {
        id: 'build', name: 'Build', icon: '💎', color: '#b8f0ff', start: 0.4,
        needs: [{ res: 'stardust', amount: 2, optional: true, yields: { res: 'moonstone', amount: 0.25 } }],
      },
      { id: 'bright', name: 'Bright dreams', icon: '🌈', color: '#ffd27f', start: 0.1, needs: [{ res: 'gloom', amount: 2, optional: true }] },
    ],
  },
  {
    // A stressed mind dreams badly: nightmares eat your Visions and leave Gloom.
    id: 'nightmare', name: 'Nightmare', region: 'dream_rem', x: -1960, y: 765, nature: true,
    needs: [
      { res: 'slumber', amount: 0 },
      { res: 'dreaming', amount: 0, atLeast: PHASES.rem[0] },
      { res: 'stress', amount: 0, atLeast: 50 },
      { res: 'visions', amount: 1, optional: true },
    ],
    makes: [{ res: 'gloom', amount: 0.5, byproduct: true }],
  },
  {
    // Built in the Dreams panel: Stardust straight into Visions, no Symbols needed.
    id: 'flying', name: 'Flying', region: 'dream_rem', x: -1960, y: 920, requires: 'learn_flying',
    needs: [
      { res: 'slumber', amount: 0 },
      { res: 'dreaming', amount: 0, atLeast: PHASES.rem[0] },
      { res: 'stardust', amount: 1 },
    ],
    makes: [{ res: 'visions', amount: 1.5 }],
  },

  // ======================================================== Nature: runs by itself
  {
    // Fish multiply fastest when the pond is half full.
    id: 'spawning', name: 'Spawning', region: 'pond', x: -640, y: 1530, nature: true, cycle: 2,
    growth: { res: 'fish', shape: 'logistic' },
    needs: [{ res: 'fish', amount: 0, atLeast: 1 }],
    makes: [{ res: 'fish', amount: 0.6 }],
  },
  {
    // Sheep eat hay; a flock grows fastest when the pasture is half full.
    id: 'flock', name: 'Flock', region: 'pasture', x: 660, y: 1210, nature: true, cycle: 4,
    growth: { res: 'sheep', shape: 'logistic' },
    // Every sheep eats hay and leaves manure: a bigger flock, more of both (20 sheep: 0.5 a cycle).
    needs: [
      { res: 'hay', amount: 0.025, per: 'sheep' },
      { res: 'sheep', amount: 0, atLeast: 2 },
    ],
    makes: [{ res: 'sheep', amount: 0.3 }, { res: 'manure', amount: 0.025, per: 'sheep', byproduct: true }],
  },
  {
    // Dirt makes you sick: wash before your Hygiene drops to 20.
    id: 'germs', name: 'Germs', region: 'care', x: -940, y: -60, nature: true,
    needs: [{ res: 'hygiene', amount: 0, atMost: 20 }],
    makes: [{ res: 'disease', amount: 0.06 }],
  },
  {
    // Sleep debt: more than a day's work since you slept (you ate to stay awake) stresses you.
    id: 'overtired', name: 'Overtired', region: 'care', x: -940, y: -400, nature: true,
    needs: [
      { res: 'tiredness', amount: 0, atLeast: 100 },
      { res: 'dreaming', amount: 0, atMost: 0 },
    ],
    makes: [{ res: 'stress', amount: 0.4, byproduct: true }],
  },
  {
    // Bad injuries hurt your mind too.
    id: 'pain', name: 'Pain', region: 'care', x: -940, y: -230, nature: true,
    needs: [{ res: 'injury', amount: 0, atLeast: 50 }],
    makes: [{ res: 'stress', amount: 0.15, byproduct: true }],
  },
  {
    id: 'fever', name: 'Fever', region: 'care', x: -940, y: 280, nature: true,
    needs: [{ res: 'disease', amount: 0, atLeast: 30 }],
    makes: [{ res: 'stress', amount: 0.15, byproduct: true }],
  },
  {
    // So do cold nights: keep a fire (any of them) above 20° while you sleep.
    id: 'cold', name: 'Cold night', region: 'care', x: -940, y: 110, nature: true,
    needs: [
      { res: 'dreaming', amount: 0, atLeast: 1 },
      { res: 'fire', amount: 0, atMost: 20 },
      { res: 'furnace', amount: 0, atMost: 20 },
    ],
    makes: [{ res: 'disease', amount: 0.06 }],
  },
  {
    // The deeper the mine, the more water seeps in: 0.05 a second for every
    // meter (0.5 at 10 m, 2 at 40 m, 5 at 100 m), at night too. Every two times
    // as deep needs a pump twice as big.
    id: 'seepage', name: 'Seepage', region: 'forge', x: 1990, y: 990, nature: true,
    growth: { res: 'depth', perUnit: 1, maxFactor: 100 },
    needs: [{ res: 'depth', amount: 0, atLeast: 1 }],
    makes: [{ res: 'mine_water', amount: 0.05 }],
  },

  // ======================================================== Fire & Clay: fires first
  {
    // Lights the fire when it's out (or almost). Mind your fingers.
    id: 'start_fire', name: 'Start a fire', starter: true, region: 'fire_clay', x: 1390, y: 0,
    needs: [
      { res: 'wood', amount: 2 },
      { res: 'stamina', amount: 5 },
      { res: 'fire', amount: 0, atMost: 20 },
      START_FIRE.need,
    ],
    makes: [{ res: 'fire', amount: 30 }, START_FIRE.make],
  },
  {
    // More wood = hotter. The fire cools by 1.5% a second, so it settles at
    // about 133° × wood per cycle (0.6 → 80°: cooking and baking). Needs embers
    // (10°) to burn. Bricks (160°+) take a lot of wood, 200° all it can burn; it
    // gets to 210° at most, never steadily above 200°: iron takes the Furnace.
    id: 'fireplace', name: 'Fireplace', region: 'fire_clay', x: 1390, y: 200, cycle: 5,
    throttle: { label: 'Wood per cycle', min: 0, max: 1.5, step: 0.01, start: 0.6 },
    needs: [
      { res: 'wood', amount: 1 },
      { res: 'fire', amount: 0, atLeast: 10 },
    ],
    makes: [{ res: 'fire', amount: 10 }, { res: 'ash', amount: 0.5 }],
  },
  {
    // A second fire (built in the Build panel), made for heat: the same wood
    // makes it three times as hot (about 400° × wood per cycle), so it's the
    // forge's fire: 220° at 0.55 wood. With every upgrade and all the wood: 300°.
    id: 'furnace', name: 'Furnace', region: 'fire_clay', x: 1390, y: 375, cycle: 5, requires: 'build_furnace',
    throttle: { label: 'Wood per cycle', min: 0, max: 0.6, step: 0.01, start: 0.55 },
    needs: [{ res: 'wood', amount: 1 }],
    makes: [{ res: 'furnace', amount: 30 }, { res: 'ash', amount: 0.5 }],
  },

  // ======================================================== Home: eating, washing, writing
  {
    // Any time you're awake. Leftover seeds are worth keeping.
    id: 'eat_fruit', name: 'Eat fruit', region: 'home', x: -340, y: 720,
    needs: [
      { res: 'fruit', amount: 1 },
      { res: 'dreaming', amount: 0, atMost: 0 },
    ],
    makes: [{ res: 'vitamins', amount: 8, byproduct: true }, { res: 'seed', amount: 0.2, byproduct: true }],
  },
  {
    // Only while awake, and only when the Stamina isn't wasted (at most 80% of the limit).
    id: 'eat_bread', name: 'Eat bread', region: 'home', x: -340, y: 890,
    needs: [
      { res: 'bread', amount: 1 },
      { res: 'dreaming', amount: 0, atMost: 0 },
      { res: 'stamina', amount: 0, atMost: 0.8, ofMax: true },
    ],
    makes: [{ res: 'stamina', amount: 15, byproduct: true }, { res: 'grains', amount: 25, byproduct: true }],
  },
  {
    id: 'eat_fish', name: 'Eat fish', region: 'home', x: -640, y: 850,
    needs: [
      { res: 'catch', amount: 1 },
      { res: 'dreaming', amount: 0, atMost: 0 },
      { res: 'protein', amount: 0, atMost: 80 },
    ],
    makes: [{ res: 'protein', amount: 25, byproduct: true }, { res: 'stamina', amount: 8, byproduct: true }],
  },
  {
    id: 'drink_milk', name: 'Drink milk', region: 'home', x: -640, y: 1060,
    needs: [
      { res: 'milk', amount: 1 },
      { res: 'dreaming', amount: 0, atMost: 0 },
      { res: 'calcium', amount: 0, atMost: 80 },
    ],
    makes: [{ res: 'calcium', amount: 15, byproduct: true }],
  },
  {
    // Keeps longer than milk (and than bread).
    id: 'eat_cheese', name: 'Eat cheese', region: 'home', x: -340, y: 1060,
    needs: [
      { res: 'cheese', amount: 1 },
      { res: 'dreaming', amount: 0, atMost: 0 },
      { res: 'calcium', amount: 0, atMost: 80 },
    ],
    makes: [{ res: 'calcium', amount: 30, byproduct: true }, { res: 'stamina', amount: 5, byproduct: true }],
  },
  {
    // Water alone helps a little; with soap (when there is some) much more.
    id: 'wash', name: 'Wash', region: 'home', x: -640, y: 640, cycle: 2,
    needs: [
      { res: 'water', amount: 3 },
      { res: 'soap', amount: 0.25, optional: true, yields: { res: 'hygiene', amount: 40 } },
      { res: 'stamina', amount: 1 },
      { res: 'hygiene', amount: 0, atMost: 90 },
    ],
    makes: [{ res: 'hygiene', amount: 8, byproduct: true }],
  },
  {
    // Dream fragments fade fast while you're awake: write them down right after waking.
    // Writing goes better by firelight.
    id: 'journal', name: 'Journal', region: 'home', x: -340, y: 540,
    boost: { heat: [20, 300], output: 1.5, label: 'Writes better by firelight' },
    needs: [
      { res: 'fragment', amount: 1 },
      { res: 'paper', amount: 0.5 },
      { res: 'ink', amount: 0.25 },
      { res: 'stamina', amount: 0.5 },
    ],
    makes: [{ res: 'insight', amount: 0.4 }],
  },

  // ======================================================== Care: getting well
  {
    // One dose cures only a little Disease (upgrades make it stronger).
    id: 'take_medicine', name: 'Take medicine', region: 'care', x: -640, y: 70, cycle: 2,
    needs: [
      { res: 'medicine', amount: 1 },
      { res: 'disease', amount: 0.5, atLeast: 0.5 },
    ],
    makes: [],
  },
  {
    id: 'gather_herbs', name: 'Gather herbs', region: 'care', x: -340, y: -330, cycle: 2,
    needs: [{ res: 'stamina', amount: 3 }, GATHER_HERBS.need],
    makes: [{ res: 'herbs', amount: 1 }, GATHER_HERBS.make],
  },
  {
    // Grows herbs without you (built in the Build panel).
    id: 'herb_garden', name: 'Herb garden', region: 'care', x: -340, y: -170, cycle: 4, requires: 'build_herb_garden',
    needs: [{ res: 'water', amount: 0.5 }],
    makes: [{ res: 'herbs', amount: 1 }],
  },
  {
    // Herbs as they are: it works, but it takes a lot of them.
    id: 'crush_herbs', name: 'Crush herbs', region: 'care', x: -640, y: -330, cycle: 3,
    needs: [
      { res: 'herbs', amount: 3 },
      { res: 'stamina', amount: 2 },
    ],
    makes: [{ res: 'medicine', amount: 0.3 }],
  },
  {
    // Simmered on a gentle fire: much more medicine from the same herbs.
    id: 'brew_remedy', name: 'Brew remedy', region: 'care', x: -640, y: -170, cycle: 5, heat: [50, 110],
    needs: [
      { res: 'herbs', amount: 1 },
      { res: 'water', amount: 1 },
    ],
    makes: [{ res: 'medicine', amount: 1 }],
  },
  {
    // One bandage helps only a little (upgrades make it better).
    id: 'dress_wounds', name: 'Dress wounds', region: 'care', x: -640, y: 260, cycle: 2,
    needs: [
      { res: 'bandage', amount: 1 },
      { res: 'injury', amount: 0.5, atLeast: 0.5 },
    ],
    makes: [],
  },

  // ======================================================== Wilds
  {
    id: 'gather_fruit', name: 'Gather fruit', region: 'wilds', x: 60, y: 290,
    needs: [{ res: 'stamina', amount: 4 }, GATHER_FRUIT.need],
    makes: [{ res: 'fruit', amount: 3 }, GATHER_FRUIT.make],
  },
  {
    id: 'water_source', name: 'Water source', region: 'wilds', x: 60, y: 140,
    needs: [{ res: 'stamina', amount: 5 }],
    makes: [{ res: 'water', amount: 1 }],
  },
  {
    // Only to get the Forest going: a living Forest regrows by itself.
    // It uses seeds whenever it can: switch it off when the Forest is alive.
    id: 'garden', name: 'Garden', starter: true, region: 'wilds', x: 360, y: 85,
    needs: [
      { res: 'seed', amount: 5 },
      { res: 'water', amount: 3 },
    ],
    makes: [{ res: 'plant', amount: 5 }],
  },
  {
    // Regrows while Plant ≥ 50: ×1 at 50, ×2 at 75 (cap). Don't cut it below 50!
    // A dead Forest can only be started again with the Garden.
    id: 'forest', name: 'Forest', region: 'wilds', x: 660, y: 0, cycle: 3,
    growth: { res: 'plant', perUnit: 0.04, maxFactor: 2 },
    needs: [
      { res: 'water', amount: 0.1 },
      { res: 'plant', amount: 1, atLeast: FOREST_MIN },
    ],
    makes: [{ res: 'plant', amount: 2 }],
  },
  {
    // Hard work: it hurts a lot without clothes.
    id: 'wood_cutting', name: 'Wood cutting', region: 'wilds', x: 960, y: 85,
    wear: { perCycle: 0.4, sharpen: [{ res: 'stamina', amount: 10 }], repair: IRON_REPAIR },
    needs: [
      { res: 'plant', amount: 5 },
      { res: 'stamina', amount: 6 },
      WOOD_CUTTING.need,
    ],
    makes: [{ res: 'wood', amount: 1 }, WOOD_CUTTING.make],
  },
  {
    // Dead branches from the forest floor: hard work for a little wood (20
    // Stamina a piece, no Plant). Enough for an upgrade now and then, never for
    // a fire: even nonstop it gathers 0.1 a second, a fireplace burns 0.12.
    id: 'gather_wood', name: 'Gather wood', region: 'wilds', x: 960, y: -90, cycle: 3,
    needs: [{ res: 'stamina', amount: 6 }],
    makes: [{ res: 'wood', amount: 0.3 }],
  },
  {
    // Plants soaked in water fall apart into pulp (slow, but it needs nobody).
    id: 'soak_pulp', name: 'Soak pulp', region: 'wilds', x: 360, y: 240, cycle: 6,
    needs: [
      { res: 'plant', amount: 2 },
      { res: 'water', amount: 1 },
    ],
    makes: [{ res: 'pulp', amount: 2 }],
  },
  {
    // Sheets of pulp, pressed and dried: they dry twice as fast by a warm fire.
    id: 'paper_maker', name: 'Paper maker', region: 'wilds', x: 660, y: 210, cycle: 4,
    boost: { heat: [40, 140], speed: 2, label: 'Dries twice as fast by a warm fire' },
    needs: [
      { res: 'pulp', amount: 1 },
      { res: 'stamina', amount: 1 },
    ],
    makes: [{ res: 'paper', amount: 1 }],
  },
  {
    // Ink from crushed berries: a lot of fruit for a little ink.
    id: 'berry_ink', name: 'Berry ink', region: 'wilds', x: 960, y: 290, cycle: 2,
    needs: [
      { res: 'fruit', amount: 2 },
      { res: 'stamina', amount: 1 },
    ],
    makes: [{ res: 'ink', amount: 0.5 }],
  },

  // ======================================================== Fire & Clay
  {
    // There's a stone in the clay now and then.
    id: 'dig_clay', name: 'Dig clay', region: 'fire_clay', x: 1690, y: 40,
    wear: { perCycle: 0.4, sharpen: [{ res: 'stamina', amount: 10 }], repair: IRON_REPAIR },
    needs: [
      { res: 'stamina', amount: 5 },
      { res: 'water', amount: 0.1, atLeast: 50 },
      DIG_CLAY.need,
    ],
    makes: [{ res: 'clay', amount: 1 }, { res: 'stone', amount: 0.15, byproduct: true }, DIG_CLAY.make],
  },
  {
    // Breaking stone: heavy work.
    id: 'quarry', name: 'Quarry', region: 'fire_clay', x: 1990, y: 40, cycle: 2,
    wear: { perCycle: 0.4, sharpen: [{ res: 'stamina', amount: 10 }], repair: IRON_REPAIR },
    needs: [{ res: 'stamina', amount: 6 }, QUARRY.need],
    makes: [{ res: 'stone', amount: 1 }, QUARRY.make],
  },
  {
    // Soot from the ash heap, mixed with water: plenty of ink, no work.
    id: 'soot_ink', name: 'Soot ink', region: 'fire_clay', x: 1990, y: 230, cycle: 4,
    needs: [
      { res: 'ash', amount: 1 },
      { res: 'water', amount: 0.5 },
    ],
    makes: [{ res: 'ink', amount: 1 }],
  },
  {
    id: 'brick_kiln', name: 'Brick kiln', region: 'fire_clay', x: 1690, y: 230, cycle: 2, heat: [160, 260],
    needs: [{ res: 'clay', amount: 2 }],
    makes: [{ res: 'brick', amount: 1.46 }],
  },
  {
    id: 'soap_maker', name: 'Soap maker', region: 'fire_clay', x: 1690, y: 400, cycle: 4, heat: [40, 120],
    needs: [
      { res: 'ash', amount: 2 },
      { res: 'water', amount: 1 },
    ],
    makes: [{ res: 'soap', amount: 1 }],
  },

  // ======================================================== Fields
  {
    // One big field split between crops (the player sets the shares; a fifth
    // each at first). Wheat, cotton and fruit use up the Soil, clover makes Hay,
    // and land left fallow (crop rotation) gives Soil back. The harvest grows
    // with the Soil: ×1 on worn-out soil, up to ×3 on soil at 100. More Soil:
    // compost spread by Fertilize, and a little by itself.
    id: 'field', name: 'Field', region: 'fields', x: 960, y: 570, cycle: 3,
    split: {
      title: 'Crops',
      of: 'the field',
      text: "Wheat, cotton and fruit use up the Soil, clover makes Hay, and land left fallow gives Soil back, the faster the more worn out it is: a third fallow keeps it at about 50. The more Soil, the bigger the harvest (up to ×3 at 100): spread compost on it (Fertilize) to sow more. A full crop doesn't stop the others: its surplus is lost.",
    },
    growth: { res: 'soil', base: 1, perUnit: 0.02, maxFactor: 3 },
    needs: [
      { res: 'water', amount: 0.3 },
      { res: 'seed', amount: 0, atLeast: 10 },
    ],
    makes: [{ res: 'seed', amount: 0.1, byproduct: true }],
    parts: [
      {
        id: 'wheat', name: 'Wheat', icon: '🌾', color: '#e8c547', start: 0.2,
        needs: [{ res: 'soil', amount: 1.2, optional: true }],
        makes: [{ res: 'wheat', amount: 1 }],
      },
      {
        id: 'cotton', name: 'Cotton', icon: '☁️', color: '#e9ecf5', start: 0.2,
        needs: [{ res: 'soil', amount: 1.2, optional: true }],
        makes: [{ res: 'cotton', amount: 1 }],
      },
      {
        id: 'clover', name: 'Clover', icon: '🍀', color: '#8fd16a', start: 0.2,
        makes: [{ res: 'hay', amount: 1 }],
      },
      {
        // Fruit without picking it by hand (it rots if nobody eats it).
        id: 'orchard', name: 'Fruit', icon: '🍎', color: '#ff6b81', start: 0.2,
        needs: [{ res: 'soil', amount: 0.6, optional: true }],
        makes: [{ res: 'fruit', amount: 1 }],
      },
      {
        // Crop rotation: a share of the field rests and its Soil comes back: the
        // more worn out, the faster (refill; a side product, the harvest's ×Soil
        // doesn't multiply it). Into empty Soil it gives 4× what the same share of
        // wheat uses, so the Soil settles where both are even: a third fallow, two
        // thirds wheat at 50 (×2 harvest), half fallow at 75. Higher: more fallow,
        // or compost spread on it (Fertilize).
        id: 'fallow', name: 'Fallow', icon: '🌱', color: '#9b6b43', start: 0.2,
        makes: [{ res: 'soil', amount: 4.8, byproduct: true, refill: true }],
      },
    ],
  },
  {
    // Spreading compost on the field: more Soil, a bigger harvest. Waits when
    // the Soil is full. Same cycle as the Field: it makes a bit less Soil than
    // the Field uses at most (all wheat); its upgrades double it.
    id: 'fertilize', name: 'Fertilize', region: 'fields', x: 960, y: 890, cycle: 3,
    needs: [
      { res: 'compost', amount: 0.5 },
      { res: 'stamina', amount: 1 },
    ],
    makes: [{ res: 'soil', amount: 1 }],
  },
  {
    // Storage: what rots by itself and turns into something else (the resource's
    // fade, see resources.ts), shown as a node so no conversion is hidden.
    id: 'fruit_rots', name: 'Fruit rots', region: 'storage', x: 1390, y: 1220, decay: 'fruit',
    needs: [],
    makes: [],
  },
  {
    // Manure rots into compost by itself; ash thrown on the heap helps (what's above 3).
    id: 'compost_heap', name: 'Compost heap', region: 'fields', x: 660, y: 990, nature: true, cycle: 5,
    needs: [
      { res: 'manure', amount: 1 },
      { res: 'ash', amount: 0.5, atLeast: 3, optional: true, yields: { res: 'compost', amount: 1.2 } },
    ],
    makes: [{ res: 'compost', amount: 0.6 }],
  },
  {
    id: 'mill', name: 'Mill', region: 'fields', x: 660, y: 630,
    needs: [
      { res: 'wheat', amount: 2 },
      { res: 'stamina', amount: 1 },
    ],
    makes: [{ res: 'flour', amount: 1 }],
  },
  {
    // Only to get a Starter going (slow): a fed Starter keeps itself alive.
    id: 'wild_fermentation', name: 'Wild fermentation', starter: true, region: 'fields', x: 360, y: 760, cycle: 20,
    needs: [
      { res: 'fruit', amount: 3 },
      { res: 'flour', amount: 1 },
    ],
    makes: [{ res: 'starter', amount: 6 }],
  },
  {
    // Doubles itself while there's at least 5. Unfed Starter dies (fades 1%/s).
    id: 'feed_starter', name: 'Feed starter', region: 'fields', x: 360, y: 535, cycle: 2,
    needs: [
      { res: 'flour', amount: 0.5 },
      { res: 'water', amount: 0.5 },
      { res: 'starter', amount: 1, atLeast: 5 },
    ],
    makes: [{ res: 'starter', amount: 2 }],
  },
  {
    id: 'baking', name: 'Baking', region: 'fields', x: 60, y: 660, cycle: 2, heat: [60, 140],
    needs: [
      { res: 'flour', amount: 1 },
      { res: 'water', amount: 0.3 },
      { res: 'starter', amount: 0.3 },
      { res: 'stamina', amount: 0.5 },
      BAKING.need,
    ],
    makes: [{ res: 'bread', amount: 1 }, BAKING.make],
  },
  {
    id: 'loom', name: 'Loom', region: 'fields', x: 660, y: 830, cycle: 2,
    needs: [
      { res: 'cotton', amount: 3 },
      { res: 'stamina', amount: 2 },
    ],
    makes: [{ res: 'fabric', amount: 1 }],
  },
  {
    // Clothes protect you at work and count for your Health.
    id: 'sew_clothes', name: 'Sew clothes', region: 'fields', x: 360, y: 930, cycle: 4,
    needs: [
      { res: 'fabric', amount: 2 },
      { res: 'stamina', amount: 2 },
    ],
    makes: [{ res: 'clothes', amount: 10 }],
  },
  {
    // (Listed after Sew clothes: clothes get the fabric first, they prevent far more than bandages heal.)
    id: 'make_bandages', name: 'Make bandages', region: 'care', x: -340, y: 210, cycle: 3,
    needs: [{ res: 'fabric', amount: 1 }],
    makes: [{ res: 'bandage', amount: 3 }],
  },

  // ======================================================== Pasture
  {
    // Only to get a flock going: two sheep breed by themselves.
    id: 'tame_sheep', name: 'Tame a wild sheep', starter: true, region: 'pasture', x: 960, y: 1290, cycle: 15,
    needs: [
      { res: 'hay', amount: 5 },
      { res: 'stamina', amount: 8 },
      TAME_SHEEP.need,
    ],
    makes: [{ res: 'sheep', amount: 1 }, TAME_SHEEP.make],
  },
  {
    // More sheep, more wool (×1 at 4 sheep, up to ×2.6 at 20).
    id: 'shearing', name: 'Shearing', region: 'pasture', x: 660, y: 1370, cycle: 3,
    growth: { res: 'sheep', perUnit: 0.1, maxFactor: 2.6 },
    needs: [
      { res: 'sheep', amount: 0, atLeast: 4 },
      { res: 'stamina', amount: 2 },
      SHEARING.need,
    ],
    makes: [{ res: 'wool', amount: 1.29 }, SHEARING.make],
  },
  {
    // More sheep, more milk (×1 at 4 sheep, up to ×2.6 at 20). It goes off fast.
    id: 'milking', name: 'Milking', region: 'pasture', x: 960, y: 1460, cycle: 2,
    growth: { res: 'sheep', perUnit: 0.1, maxFactor: 2.6 },
    needs: [
      { res: 'sheep', amount: 0, atLeast: 4 },
      { res: 'stamina', amount: 2 },
    ],
    makes: [{ res: 'milk', amount: 1 }],
  },
  {
    // Milk that keeps: cheese.
    id: 'make_cheese', name: 'Make cheese', region: 'pasture', x: 360, y: 1450, cycle: 10,
    needs: [
      { res: 'milk', amount: 4 },
      { res: 'stamina', amount: 2 },
    ],
    makes: [{ res: 'cheese', amount: 1 }],
  },
  {
    id: 'spinning', name: 'Spinning', region: 'pasture', x: 360, y: 1290, cycle: 2,
    needs: [
      { res: 'wool', amount: 2 },
      { res: 'stamina', amount: 1 },
    ],
    makes: [{ res: 'fabric', amount: 1 }],
  },

  // ======================================================== Pond
  {
    // Only to get the pond going (slow, needs a net).
    id: 'catch_fry', name: 'Catch fry', starter: true, region: 'pond', x: -340, y: 1440, cycle: 8,
    needs: [
      { res: 'stamina', amount: 4 },
      { res: 'fabric', amount: 0.05 },
    ],
    makes: [{ res: 'fish', amount: 1 }],
  },
  {
    // Takes fish out of the pond: keep it about half full and it refills fastest.
    id: 'fishing', name: 'Fishing', region: 'pond', x: -640, y: 1360,
    needs: [
      { res: 'fish', amount: 1 },
      { res: 'stamina', amount: 2 },
      FISHING.need,
    ],
    makes: [{ res: 'catch', amount: 1 }, FISHING.make],
  },

  // ======================================================== Forge
  {
    // Pumped-out mine water is good water.
    // (It never waits for room in the water storage: the mine must stay dry.)
    id: 'pump', name: 'Pump', region: 'forge', x: 1690, y: 900,
    needs: [
      { res: 'mine_water', amount: 1 },
      { res: 'stamina', amount: 1 },
    ],
    makes: [{ res: 'water', amount: 1, byproduct: true }],
  },
  {
    // Digs deeper as it goes: more ore down there (×3 at 100 m), but more water
    // seeps in, and the mine floods above 20.
    id: 'iron_mine', name: 'Iron mine', region: 'forge', x: 1990, y: 760,
    growth: { res: 'depth', perUnit: 0.02, maxFactor: 3 },
    wear: { perCycle: 0.3, sharpen: [{ res: 'stamina', amount: 10 }], repair: IRON_REPAIR },
    needs: [
      { res: 'stamina', amount: 5 },
      { res: 'wood', amount: 0.2 },
      { res: 'mine_water', amount: 0, atMost: 20 },
      IRON_MINE.need,
    ],
    makes: [
      { res: 'iron_ore', amount: 0.3 },
      { res: 'depth', amount: 0.1, byproduct: true },
      IRON_MINE.make,
    ],
  },
  {
    id: 'iron_smelter', name: 'Iron smelter', region: 'forge', x: 1690, y: 700, cycle: 3, heat: [200, 300],
    needs: [{ res: 'iron_ore', amount: 2 }],
    makes: [{ res: 'iron', amount: 1 }],
  },
  {
    id: 'tool_maker', name: 'Tool maker', region: 'forge', x: 1390, y: 760, cycle: 5, heat: [150, 250],
    needs: [
      { res: 'iron', amount: 2 },
      { res: 'wood', amount: 5 },
      { res: 'stamina', amount: 3 },
      TOOL_MAKER.need,
    ],
    makes: [{ res: 'tool', amount: 1 }, TOOL_MAKER.make],
  },

  // Last: only uses Stamina nothing else wants (to fall asleep when nothing works).
  {
    id: 'twiddling_thumbs', name: 'Twiddling thumbs', region: 'home', x: -940, y: 900,
    needs: [{ res: 'stamina', amount: 1 }],
    makes: [],
  },
];
