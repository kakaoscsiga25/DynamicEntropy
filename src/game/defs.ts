// Plain data shapes used to describe the game content (see content/).
// The engine (engine.ts) turns these into live objects.

/** One line of a node's recipe. Amounts are per cycle (see ConverterDef.cycle). */
export interface RecipeDef {
  res: string;
  /** Used up (needs) or made (makes) per cycle. 0 = only a condition, nothing is used. */
  amount?: number;
  /** The node only runs while the stock is at least this much. */
  atLeast?: number;
  /** The node only runs while the stock (incl. this tick's incoming) is at most this much. */
  atMost?: number;
  /** atLeast / atMost are shares of the storage limit (0.8 = 80% full) instead of numbers. */
  ofMax?: boolean;
  /**
   * A side product: not changed by growth / pace / Productivity / wear, never waits for
   * room (fills up to the limit). No connection line is drawn from it by default.
   */
  byproduct?: boolean;
  /**
   * Needs only: "takes what's there, up to `amount`" (only what's above `atLeast`,
   * and with `yields`, only what its result has room for). Never blocks the node.
   * (Fertilizer on the Field, soil the crops use up.)
   */
  optional?: boolean;
  /** Optional needs only: every unit taken gives this much of another resource when the cycle ends. */
  yields?: { res: string; amount: number };
  /**
   * Fuel (Slumber for the dream phases): the node takes what's there, up to
   * `fuel` times `amount`, and every other line of the node grows or shrinks
   * with it (`amount` of fuel = the recipe as written). Needs some to start.
   */
  fuel?: number;
  /**
   * A condition that's only checked when a cycle starts (a started cycle
   * finishes even if it fails later): the dream phases, so a cycle that
   * started at the end of a phase isn't cut off by the next one.
   */
  atStart?: boolean;
  /**
   * Optional needs only: worn for protection (Clothes). The node takes it if there
   * is some; the share it could wear lowers its `worn` outputs (Injuries).
   */
  protects?: boolean;
  /**
   * Makes only: how much of this the node makes when it's fully protected (wears
   * all the Clothes it asks for). `amount` is what it makes without protection.
   */
  worn?: number;
  /**
   * Makes only: gives back what's missing. `amount` is what it makes into an
   * empty stock; the fuller the stock, the less (× 1 − stock / limit). Fallow
   * land restores worn-out Soil quickly, nearly full Soil slowly, so the Soil
   * settles where it gives back what the crops use (a bigger fallow share: higher).
   */
  refill?: boolean;
  /**
   * The amount is per unit of this stock (Flock: hay eaten and manure made
   * per sheep): a bigger flock eats and makes more.
   */
  per?: string;
}

/** A resource loses a share of its stock every second ("fades", the game's entropy). */
export interface FadeDef {
  /** Share lost per second: 0.01 = 1%/s. The stock settles where refilling = fading. */
  rate: number;
  /** What the lost part turns into (Fruit rots into Compost). */
  into?: string;
  /** How much of `into` one lost unit gives (default 1). */
  yield?: number;
  /** Only fades while you're awake (dream memories). */
  awakeOnly?: boolean;
}

export interface ResourceDef {
  id: string;
  name: string;
  /** A shorter name where room is tight (the resource panel), if the name doesn't fit. */
  short?: string;
  start?: number;
  max: number;
  icon: string;
  color: string;
  /** Resource panel group label. */
  group: string;
  /** Shown after the number ('°' for temperatures, '%' for Productivity). */
  unit?: string;
  /** Visual only: used by many nodes, so its connection lines are only drawn on demand. */
  hub?: boolean;
  /** Only usable while awake: nodes that use it up pause while you're asleep (Stamina). */
  awake?: boolean;
  /** Only there while you sleep: nodes that need it rest while you're awake (Slumber, the dream nodes). */
  asleep?: boolean;
  /** Using it up adds this much of other resources per unit (Stamina spent → Tiredness, Stress). */
  spent?: CostDef[];
  /** Something you want less of (Stress, Gloom...): upgrades that take more of it are better. */
  bad?: boolean;
  /** Visual only: colored ranges on its bar (the phases of the night on Dreaming). */
  bands?: BandDef[];
  /**
   * The dream resource: you're asleep while you have any of it, and while a node
   * that makes or uses it is working (Sleep, Wake up).
   */
  dream?: boolean;
  /** A fire's temperature: nodes with a `heat` range work when ANY fire is in it. */
  heat?: boolean;
  fade?: FadeDef;
  /** Recovers by itself: this much per second, up to the limit (Soil). */
  regen?: number;
}

export interface RegionDef {
  id: string;
  name: string;
  color: string;
  /** A dream island: on the left side of the map, its nodes work while you sleep. */
  dream?: boolean;
}

/** A colored range on a resource's bar. */
export interface BandDef {
  from: number;
  to: number;
  label: string;
  color: string;
}

/**
 * Output grows with the stock of a resource.
 * - linear: base + perUnit × (stock above this node's minimum), up to maxFactor.
 * - logistic: a living stock (fish, sheep) grows fastest when it's half full:
 *   output × 4·x·(1−x), where x = stock / storage limit.
 */
export interface GrowthDef {
  res: string;
  shape?: 'linear' | 'logistic';
  /** Linear: the factor at the minimum stock (default 1). Below 1 = a poor stock makes less. */
  base?: number;
  /** Linear: extra output per unit of stock above the minimum (0.1 = +10% of the base output). */
  perUnit?: number;
  /** Linear: the output is at most this many times the base ("size"). */
  maxFactor?: number;
}

/** A player-set amount on a node (wood per cycle on a fireplace): scales every line. */
export interface ThrottleDef {
  label: string;
  min: number;
  max: number;
  step: number;
  start: number;
}

/**
 * One part of a node that is split between several uses (the Field's crops).
 * The player sets the shares (they add up to 100%); every line of a part is
 * multiplied by its share.
 */
export interface PartDef {
  id: string;
  name: string;
  icon: string;
  color: string;
  /** Share at the start of the game (0..1). */
  start: number;
  needs?: RecipeDef[];
  makes?: RecipeDef[];
}

/** Texts for a node split between parts. */
export interface SplitDef {
  /** Section title in the details ("Crops"). */
  title: string;
  /** What the bar splits ("the field"), as in "40% of the field". */
  of: string;
  /** One or two sentences under the bar. */
  text: string;
}

/** A node that works better by a fire: faster, or makes more (any fire in the range will do). */
export interface BoostDef {
  heat: [number, number];
  /** Cycles run this many times faster while the fire is in range. */
  speed?: number;
  /** Main outputs are multiplied by this while the fire is in range. */
  output?: number;
  /** Shown on the card and in the details ("Dries faster by a fire"). */
  label: string;
}

/** Tools wear out with every cycle once the node uses one (after a `tool` upgrade). */
export interface WearDef {
  /** Condition lost per finished cycle, in % (100 = new). */
  perCycle: number;
  /** Sharpening (any time before it breaks): back to 100%. */
  sharpen: CostDef[];
  /** Repairing a broken tool (condition 0): back to 100%. */
  repair: CostDef[];
}

export interface ConverterDef {
  id: string;
  name: string;
  /** Visual only: which island it belongs to and where it sits (world px, top-left corner). */
  region: string;
  x: number;
  y: number;
  /** Can't be stopped, starts running on its own. Its pace can't be changed either. */
  unstoppable?: boolean;
  /**
   * Nature: runs by itself and can't be stopped (fish spawning, water seeping into
   * the mine). Shown once all of its resources have been seen.
   */
  nature?: boolean;
  /**
   * Shows a resource that turns into another one by itself (its `fade` with
   * `into`: fruit rotting into compost) as a node on the map. It doesn't do
   * anything itself (the fade does, slowed by upgrades like the Cellar): its
   * recipe is that resource (what rots per second) → what it turns into, so
   * there are no hidden converters. Leave needs / makes empty.
   */
  decay?: string;
  /**
   * A starter: only there to get something going that then keeps itself alive
   * (lighting the fire, the Garden for the Forest, the first sheep...). It has no
   * upgrades: an upgrade that makes the upkeep better goes on the node that keeps
   * the thing alive.
   */
  starter?: boolean;
  /** Not there until this upgrade is bought (e.g. the second fireplace). */
  requires?: string;
  /**
   * How long one cycle takes at 100% pace, in seconds (default 1 s = 10 ticks).
   * Inputs are taken when a cycle starts, outputs are given when it ends.
   */
  cycle?: number;
  /** Needs a fire whose temperature is in this range (any fireplace will do): [min, max]. */
  heat?: [number, number];
  growth?: GrowthDef;
  /** Works better while a fire is in a range (but it works without it too). */
  boost?: BoostDef;
  throttle?: ThrottleDef;
  parts?: PartDef[];
  /** How the parts are explained in the details panel (the Field's crops, the dream phases). */
  split?: SplitDef;
  wear?: WearDef;
  needs: RecipeDef[];
  makes: RecipeDef[];
}

/**
 * Modifies an existing node's recipe lines (matched by resource).
 * mode 'by' adds the numbers (delta), mode 'to' replaces the line.
 * A change can't add or remove recipe lines.
 */
export interface ChangeDef {
  converter: string;
  mode: 'by' | 'to';
  needs?: RecipeDef[];
  makes?: RecipeDef[];
  rename?: string;
  /** Changes the growth cap (size) of the node: added for 'by', set for 'to'. */
  growthMax?: number;
}

export interface CostDef {
  res: string;
  amount: number;
}

/**
 * An automatic rule a Mind upgrade adds to a node: it only runs while the
 * condition holds (the player can switch the rule off in the node's details).
 */
export interface GuardDef {
  converter: string;
  res: string;
  /**
   * Runs only while the stock stays at least this much after the node took
   * its own share (Forester: Plant never cut below 50)...
   */
  atLeast?: number;
  /** ...or at most this much. */
  atMost?: number;
  /** Measured as a share of the storage limit (0.5 = half full) instead of a number. */
  ofMax?: boolean;
  /** Shown in the node's details. */
  label: string;
}

export type Skill = 'pace' | 'overclock' | 'thermostat' | 'maintenance';

export interface UpgradeDef {
  id: string;
  name: string;
  /** Shown on the upgrade card (what it's for), optional. */
  text?: string;
  costs: CostDef[];
  requires?: string[];
  changes: ChangeDef[];
  /** Raises resource storage limits (max) by these amounts. */
  capacity?: CostDef[];
  /** Multiplies how fast these resources fade (0.5 = half as fast). */
  fade?: { res: string; factor: number }[];
  /** Protective gear lasts longer: nodes wear this share of what they wore before (0.5 = half). */
  lasts?: { res: string; factor: number }[];
  /** The node now uses a tool: it starts to wear out (see WearDef). */
  tool?: boolean;
  /** An automatic rule on a node (see GuardDef). */
  guard?: GuardDef;
  /**
   * Skills: 'pace' unlocks the pace slider on every node (10–100%), 'overclock'
   * lets it go above 100%, 'thermostat' lets fireplaces keep a set temperature,
   * 'maintenance' sharpens tools automatically.
   */
  unlocks?: Skill;
  /** Listed in the Build panel under this section instead of on a node. */
  section?: string;
  /** Buying it ends the game. Its effect is kept secret in the UI. */
  final?: boolean;
}

/** An upgrade listed on one node (content/node-upgrades.ts): its change applies to that node. */
export interface NodeUpgradeDef extends Omit<UpgradeDef, 'changes' | 'section'> {
  change?: Omit<ChangeDef, 'converter'>;
}

/** A group of upgrades in the Build panel. */
export interface SectionDef {
  id: string;
  name: string;
  /** One sentence under the section title. */
  intro?: string;
  /**
   * Which top-bar panel lists it: Build (default), Research (paid with Insight),
   * Storage (more room) or Dreams (paid with Moonstone, made in your dreams).
   */
  panel?: 'build' | 'research' | 'storage' | 'dream';
}

/**
 * One part of Health. Every part is worth up to `points` (they add up to 100).
 * - stock: full points while the stock is at least `full` (nutrition, clothes);
 *   the stocks fade, so a part slowly drops to 0 unless you refill it.
 * - inverse: full points with none of it, 0 at `full` or more (Disease).
 */
export interface HealthPartDef {
  kind: 'stock' | 'inverse';
  name: string;
  res: string;
  points: number;
  full: number;
}

/**
 * Health: the sum of its parts (0..100), shown as a resource. Productivity (how
 * much your manual work makes: nodes that use Stamina make output × Productivity
 * / 100) slowly follows it.
 */
export interface HealthDef {
  res: string;
  parts: HealthPartDef[];
  productivity: {
    res: string;
    /** Share of the gap to Health closed per second. */
    rate: number;
    /** It never goes below this (%). */
    min: number;
  };
}

/**
 * Injuries slow down manual work (nodes that use Stamina and make something):
 * cycle speed at a few Injury levels, straight lines in between
 * ([[10, 1], [100, 0.6]]: no slowdown up to 10, 60% speed at 100).
 */
export interface InjuryDef {
  res: string;
  speed: [number, number][];
}

/**
 * A state of mind that changes how some nodes work, by its level (on straight
 * lines between the points, like Injuries).
 * - depth: the whole node works at this share (inputs and outputs, not its fuel):
 *   Stress makes the deep sleep shallower.
 * - output: only its main outputs are multiplied (Insomnia: the journal makes
 *   less Insight from the same fragments).
 */
export interface EffectDef {
  res: string;
  nodes: string[];
  mode: 'depth' | 'output';
  curve: [number, number][];
  /** Shown in the node details ("Stress: shallower sleep"). */
  label: string;
}

export interface GameData {
  resources: ResourceDef[];
  regions: RegionDef[];
  /** Order matters: nodes run in this order every tick (earlier = priority on shared inputs). */
  converters: ConverterDef[];
  upgrades: UpgradeDef[];
  sections: SectionDef[];
  health?: HealthDef;
  injury?: InjuryDef;
  effects?: EffectDef[];
}
