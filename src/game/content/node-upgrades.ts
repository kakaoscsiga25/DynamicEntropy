import type { NodeUpgradeDef } from '../defs.ts';

// Upgrades shown on a node, grouped by the node's id. `change` says how the
// node's recipe changes (matched by resource):
//   mode 'by': adds the numbers (stamina: -2 → uses 2 less)
//   mode 'to': replaces the lines
//   worn: changes the Injuries made when wearing Clothes (see nodes.ts `hurts`)
// tool: true → the node now uses a tool, which wears out (sharpen it in time).
// fade: makes a resource fade slower (factor 0.5 = half as fast), e.g. a fire.
// requires: other upgrades that must be bought first.
//
// What things cost follows what they're made of, and when you can have it:
//   early: Stamina (work), Plant (twigs, fibre), Hay (straw), Clay, Stone, Seed, a little Wood
//   later: Brick, Fabric, Wool, Bread, Paper
//   late:  Iron (only for things made of iron), Tools (only the last upgrades)

/**
 * Work gloves: the node wears out twice the Clothes, but hurts much less in them.
 * (`clothes`: how much more it wears, `worn`: how much less it hurts with clothes.)
 */
const gloves = (id: string, name: string, costs: NodeUpgradeDef['costs'], clothes: number, worn: number): NodeUpgradeDef => ({
  id, name, text: 'Wears out the clothes faster, but you get hurt much less in them.',
  costs,
  change: { mode: 'by', needs: [{ res: 'clothes', amount: clothes }], makes: [{ res: 'injury', worn: -worn }] },
});

/**
 * Pump upgrades, one after the other: each doubles how much the pump takes out
 * per cycle (1 → 2 → 4 → 8 → 16). [id, name, wood, clay]
 */
function pumpSteps(steps: [string, string, number, number][]): NodeUpgradeDef[] {
  return steps.map(([id, name, wood, clay], i) => ({
    id, name, text: `Pumps twice as much: ${2 ** (i + 1)} mine water per cycle.`,
    costs: [{ res: 'wood', amount: wood }, { res: 'clay', amount: clay }],
    requires: i > 0 ? [steps[i - 1][0]] : undefined,
    change: { mode: 'by', needs: [{ res: 'mine_water', amount: 2 ** i }], makes: [{ res: 'water', amount: 2 ** i }] },
  }));
}

export const NODE_UPGRADES: Record<string, NodeUpgradeDef[]> = {
  wake_up: [
    {
      // More than the storage holds at the start (120–150%): you need the Storage upgrades.
      id: 'wake_up_for_real', name: 'Literally wake up...', final: true,
      costs: [
        { res: 'wood', amount: 150 },
        { res: 'brick', amount: 150 },
        { res: 'fabric', amount: 75 },
        { res: 'bread', amount: 60 },
        { res: 'tool', amount: 15 },
        { res: 'insight', amount: 60 },
      ],
    },
  ],

  // ------------------------------------------------ Home
  journal: [
    {
      id: 'bound_journal', name: 'Bound journal', text: 'Small handwriting.',
      costs: [{ res: 'paper', amount: 10 }, { res: 'fabric', amount: 5 }],
      change: { mode: 'by', needs: [{ res: 'paper', amount: -0.25 }] },
    },
  ],
  wash: [
    {
      id: 'tub', name: 'Wooden tub',
      costs: [{ res: 'wood', amount: 15 }],
      change: { mode: 'by', makes: [{ res: 'hygiene', amount: 10 }] },
    },
  ],

  // ------------------------------------------------ Care
  take_medicine: [
    {
      id: 'sickbed', name: 'Sickbed', text: 'Rest helps the medicine work: one dose cures more.',
      costs: [{ res: 'hay', amount: 15 }, { res: 'fabric', amount: 5 }],
      change: { mode: 'by', needs: [{ res: 'disease', amount: 0.5, atLeast: 0.5 }] },
    },
  ],
  crush_herbs: [
    {
      id: 'mortar', name: 'Mortar and pestle',
      costs: [{ res: 'stone', amount: 10 }],
      change: { mode: 'by', makes: [{ res: 'medicine', amount: 0.15 }] },
    },
  ],
  brew_remedy: [
    {
      id: 'clay_pot', name: 'Clay pot', text: 'A proper pot: more medicine from the same herbs.',
      costs: [{ res: 'clay', amount: 10 }],
      change: { mode: 'by', makes: [{ res: 'medicine', amount: 1 }] },
    },
  ],
  make_bandages: [
    {
      id: 'scissors', name: 'Scissors',
      costs: [{ res: 'iron', amount: 1 }],
      change: { mode: 'by', makes: [{ res: 'bandage', amount: 1 }] },
    },
  ],
  dress_wounds: [
    {
      id: 'splints', name: 'Splints', text: 'One bandage helps more.',
      costs: [{ res: 'wood', amount: 5 }, { res: 'fabric', amount: 5 }],
      change: { mode: 'by', needs: [{ res: 'injury', amount: 0.5, atLeast: 0.5 }] },
    },
  ],

  // ------------------------------------------------ Wilds
  gather_fruit: [
    {
      id: 'basket', name: 'Wicker basket',
      costs: [{ res: 'plant', amount: 15 }],
      change: { mode: 'by', makes: [{ res: 'fruit', amount: 2 }] },
    },
  ],
  water_source: [
    {
      id: 'built_road', name: 'Gravel path',
      costs: [{ res: 'stone', amount: 20 }, { res: 'stamina', amount: 20 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -2 }] },
    },
    {
      id: 'dig_groundwater', name: 'Dig down to ground-water',
      costs: [{ res: 'stamina', amount: 40 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: 1 }], makes: [{ res: 'water', amount: 1 }] },
    },
    {
      id: 'build_well', name: 'Build well',
      costs: [{ res: 'stone', amount: 30 }, { res: 'stamina', amount: 40 }],
      requires: ['built_road', 'dig_groundwater'],
      change: { mode: 'to', rename: 'Well', needs: [{ res: 'stamina', amount: 1 }], makes: [{ res: 'water', amount: 2 }] },
    },
    {
      id: 'use_bucket', name: 'Bucket on a rope',
      costs: [{ res: 'wood', amount: 10 }, { res: 'fabric', amount: 3 }],
      requires: ['build_well'],
      change: { mode: 'by', makes: [{ res: 'water', amount: 1 }] },
    },
  ],
  forest: [
    {
      id: 'dig_channel', name: 'Dig a channel',
      costs: [{ res: 'stamina', amount: 40 }],
      change: { mode: 'by', needs: [{ res: 'water', amount: 0.4 }], makes: [{ res: 'plant', amount: 1 }] },
    },
    {
      id: 'plant_more_trees', name: 'Plant more trees',
      costs: [{ res: 'seed', amount: 15 }, { res: 'stamina', amount: 40 }],
      change: { mode: 'by', growthMax: 1 },
    },
  ],
  wood_cutting: [
    gloves('work_gloves', 'Work gloves', [{ res: 'fabric', amount: 6 }], 0.2, 0.6),
    {
      id: 'advanced_handle', name: 'Long handle', text: 'Less effort, and the axe slips less.',
      costs: [{ res: 'wood', amount: 10 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -4 }], makes: [{ res: 'injury', amount: -1, worn: -0.3 }] },
    },
    {
      id: 'iron_axe_head', name: 'Iron axe head', tool: true,
      costs: [{ res: 'iron', amount: 3 }],
      change: { mode: 'by', makes: [{ res: 'wood', amount: 2 }] },
    },
    {
      id: 'advanced_axe', name: 'Advanced axe', tool: true,
      costs: [{ res: 'tool', amount: 1 }],
      requires: ['advanced_handle', 'iron_axe_head'],
      change: { mode: 'to', needs: [{ res: 'stamina', amount: 3 }, { res: 'plant', amount: 10 }], makes: [{ res: 'wood', amount: 8 }] },
    },
  ],
  soak_pulp: [
    {
      id: 'bigger_vat', name: 'Bigger vat',
      costs: [{ res: 'wood', amount: 15 }],
      change: { mode: 'by', needs: [{ res: 'plant', amount: 2 }, { res: 'water', amount: 1 }], makes: [{ res: 'pulp', amount: 2 }] },
    },
  ],
  paper_maker: [
    {
      id: 'paper_mould', name: 'Paper mould', text: 'A frame with a mesh: two sheets at a time.',
      costs: [{ res: 'wood', amount: 5 }, { res: 'fabric', amount: 3 }],
      change: { mode: 'by', needs: [{ res: 'pulp', amount: 1 }], makes: [{ res: 'paper', amount: 1 }] },
    },
  ],

  // ------------------------------------------------ Fire & Clay
  start_fire: [
    {
      id: 'tinderbox', name: 'Tinderbox', text: 'Flint and steel: quick, and no burnt fingers.',
      costs: [{ res: 'iron', amount: 1 }, { res: 'stone', amount: 3 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -4 }], makes: [{ res: 'injury', amount: -0.6, worn: -0.15 }] },
    },
  ],
  fireplace: [
    {
      id: 'stone_hearth', name: 'Stone hearth', text: 'Warm stones keep the heat: the fire cools down slower.',
      costs: [{ res: 'stone', amount: 20 }, { res: 'clay', amount: 5 }],
      fade: [{ res: 'fire', factor: 0.85 }],
    },
    {
      id: 'chimney', name: 'Chimney', text: 'Hotter fire from the same wood.',
      costs: [{ res: 'brick', amount: 20 }, { res: 'clay', amount: 10 }],
      change: { mode: 'by', makes: [{ res: 'fire', amount: 1 }] },
    },
  ],
  furnace: [
    {
      id: 'insulation', name: 'Insulated walls', text: 'The furnace cools down slower: hotter from the same wood.',
      costs: [{ res: 'brick', amount: 25 }, { res: 'clay', amount: 25 }],
      fade: [{ res: 'furnace', factor: 0.92 }],
    },
    {
      id: 'bellows', name: 'Bellows', text: 'Hotter fire from the same wood.',
      costs: [{ res: 'fabric', amount: 8 }, { res: 'wood', amount: 8 }],
      change: { mode: 'by', makes: [{ res: 'furnace', amount: 2.5 }] },
    },
  ],
  dig_clay: [
    gloves('work_gloves_clay', 'Work gloves', [{ res: 'fabric', amount: 5 }], 0.15, 0.25),
    {
      id: 'wooden_spade', name: 'Wooden spade',
      costs: [{ res: 'wood', amount: 8 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -2 }] },
    },
    {
      id: 'use_digger', name: 'Use digger', tool: true,
      costs: [{ res: 'tool', amount: 1 }],
      requires: ['wooden_spade'],
      change: { mode: 'to', needs: [{ res: 'stamina', amount: 1 }], makes: [{ res: 'clay', amount: 3 }] },
    },
  ],
  quarry: [
    gloves('work_gloves_quarry', 'Work gloves', [{ res: 'fabric', amount: 6 }], 0.2, 0.55),
    {
      id: 'wedges', name: 'Wooden wedges', text: 'Split the rock along its cracks.',
      costs: [{ res: 'wood', amount: 10 }],
      change: { mode: 'by', makes: [{ res: 'stone', amount: 0.5 }] },
    },
    {
      id: 'iron_chisel', name: 'Iron chisel', tool: true,
      costs: [{ res: 'tool', amount: 1 }],
      requires: ['wedges'],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -2 }], makes: [{ res: 'stone', amount: 1.5 }] },
    },
  ],
  soot_ink: [
    {
      id: 'ink_stone', name: 'Ink stone', text: 'Ground finer: more ink from the same soot.',
      costs: [{ res: 'stone', amount: 10 }],
      change: { mode: 'by', makes: [{ res: 'ink', amount: 0.5 }] },
    },
  ],
  brick_kiln: [
    {
      id: 'bigger_kiln', name: 'Bigger kiln',
      costs: [{ res: 'brick', amount: 20 }],
      change: { mode: 'by', needs: [{ res: 'clay', amount: 2 }], makes: [{ res: 'brick', amount: 1 }] },
    },
  ],
  soap_maker: [
    {
      id: 'soap_moulds', name: 'Soap moulds',
      costs: [{ res: 'clay', amount: 10 }],
      change: { mode: 'by', makes: [{ res: 'soap', amount: 1 }] },
    },
  ],

  // ------------------------------------------------ Fields
  field: [
    {
      id: 'bigger_field', name: 'Bigger field', text: 'Clear more land and sow it.',
      costs: [{ res: 'stamina', amount: 50 }, { res: 'seed', amount: 15 }],
      change: {
        mode: 'by',
        needs: [{ res: 'water', amount: 0.5 }, { res: 'soil', amount: 0.6 }],
        makes: [{ res: 'wheat', amount: 0.5 }, { res: 'cotton', amount: 0.5 }, { res: 'hay', amount: 0.5 }, { res: 'fruit', amount: 0.5 }, { res: 'soil', amount: 2.4 }],
      },
    },
    {
      id: 'huge_field', name: 'Even bigger field', text: 'A plough, and stone walls around it.',
      costs: [{ res: 'tool', amount: 2 }, { res: 'wood', amount: 30 }, { res: 'stone', amount: 15 }],
      requires: ['bigger_field'],
      change: {
        mode: 'by',
        needs: [{ res: 'water', amount: 0.5 }, { res: 'soil', amount: 0.6 }],
        makes: [{ res: 'wheat', amount: 0.5 }, { res: 'cotton', amount: 0.5 }, { res: 'hay', amount: 0.5 }, { res: 'fruit', amount: 0.5 }, { res: 'soil', amount: 2.4 }],
      },
    },
  ],
  // Each step spreads twice as much compost (and makes twice the Soil) with the same work.
  fertilize: [
    {
      id: 'pitchfork', name: 'Pitchfork', text: 'Spreads twice as much with the same work: 1 compost → 2 Soil per cycle.',
      costs: [{ res: 'wood', amount: 1 }, { res: 'plant', amount: 15 }],
      change: { mode: 'by', needs: [{ res: 'compost', amount: 0.5 }], makes: [{ res: 'soil', amount: 1 }] },
    },
    {
      id: 'wheelbarrow', name: 'Wheelbarrow', text: 'Spreads twice as much with the same work: 2 compost → 4 Soil per cycle.',
      costs: [{ res: 'wood', amount: 15 }, { res: 'brick', amount: 10 }],
      requires: ['pitchfork'],
      change: { mode: 'by', needs: [{ res: 'compost', amount: 1 }], makes: [{ res: 'soil', amount: 2 }] },
    },
  ],
  // The compost heap: three bays, turned in turn, rot three times the manure.
  compost_heap: [
    {
      id: 'compost_bays', name: 'Compost bays', text: 'Three stone bays, turned in turn: three times the manure becomes compost.',
      costs: [{ res: 'stone', amount: 15 }, { res: 'plant', amount: 10 }],
      change: { mode: 'by', needs: [{ res: 'manure', amount: 2 }], makes: [{ res: 'compost', amount: 1.2 }] },
    },
  ],
  // Rotting fruit (a decay node): more of what rots becomes compost.
  fruit_rots: [
    {
      id: 'compost_bin', name: 'Compost bin', text: 'Rotting fruit goes into a wicker bin: twice as much of it becomes compost.',
      costs: [{ res: 'plant', amount: 15 }, { res: 'clay', amount: 10 }],
      change: { mode: 'by', makes: [{ res: 'compost', amount: 0.15 }] },
    },
  ],
  mill: [
    {
      id: 'millstone', name: 'Millstone',
      costs: [{ res: 'stone', amount: 25 }],
      change: { mode: 'by', makes: [{ res: 'flour', amount: 0.5 }] },
    },
  ],
  baking: [
    gloves('oven_mitts', 'Oven mitts', [{ res: 'fabric', amount: 4 }], 0.1, 0.08),
    {
      id: 'bread_oven', name: 'Bread oven',
      costs: [{ res: 'clay', amount: 15 }, { res: 'brick', amount: 10 }],
      change: { mode: 'by', needs: [{ res: 'flour', amount: 0.5 }], makes: [{ res: 'bread', amount: 1 }] },
    },
  ],
  loom: [
    {
      id: 'flying_shuttle', name: 'Flying shuttle',
      costs: [{ res: 'wood', amount: 12 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -1.5 }] },
    },
  ],
  sew_clothes: [
    {
      id: 'iron_needle', name: 'Iron needle',
      costs: [{ res: 'iron', amount: 1 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -1 }] },
    },
  ],

  // ------------------------------------------------ Pasture
  tame_sheep: [
    {
      id: 'rope_halter', name: 'Rope halter', text: 'The sheep kicks less when you can hold it.',
      costs: [{ res: 'fabric', amount: 4 }],
      change: { mode: 'by', makes: [{ res: 'injury', amount: -1.5, worn: -0.6 }] },
    },
  ],
  shearing: [
    {
      id: 'shears', name: 'Iron shears',
      costs: [{ res: 'iron', amount: 2 }],
      change: { mode: 'by', makes: [{ res: 'wool', amount: 1 }, { res: 'injury', amount: -0.3, worn: -0.05 }] },
    },
  ],
  spinning: [
    {
      id: 'spinning_wheel', name: 'Spinning wheel',
      costs: [{ res: 'wood', amount: 20 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -0.8 }] },
    },
  ],
  milking: [
    {
      id: 'milk_pail', name: 'Milk pail',
      costs: [{ res: 'wood', amount: 8 }],
      change: { mode: 'by', makes: [{ res: 'milk', amount: 0.5 }] },
    },
  ],
  make_cheese: [
    {
      id: 'cheese_press', name: 'Cheese press',
      costs: [{ res: 'wood', amount: 10 }, { res: 'stone', amount: 5 }],
      change: { mode: 'by', makes: [{ res: 'cheese', amount: 0.5 }] },
    },
  ],

  // ------------------------------------------------ Pond
  fishing: [
    {
      id: 'fishing_net', name: 'Fishing net', text: 'No more hooks in your fingers.',
      costs: [{ res: 'fabric', amount: 10 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -1 }], makes: [{ res: 'injury', amount: -0.2, worn: -0.07 }] },
    },
  ],

  // ------------------------------------------------ Forge
  iron_mine: [
    gloves('work_gloves_mine', 'Work gloves', [{ res: 'fabric', amount: 6 }], 0.2, 0.4),
    {
      id: 'use_pickaxe', name: 'Use pickaxe', tool: true,
      costs: [{ res: 'tool', amount: 1 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -3 }] },
    },
    {
      id: 'build_minecart', name: 'Build minecart',
      costs: [{ res: 'wood', amount: 20 }, { res: 'iron', amount: 3 }],
      change: { mode: 'by', makes: [{ res: 'iron_ore', amount: 0.2 }] },
    },
    {
      id: 'well_fed', name: 'Well fed',
      costs: [{ res: 'bread', amount: 20 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: 1 }], makes: [{ res: 'iron_ore', amount: 0.1 }] },
    },
  ],
  pump: [
    {
      id: 'water_wheel', name: 'Water wheel', text: 'Pumps without you (at night too).',
      costs: [{ res: 'wood', amount: 30 }, { res: 'iron', amount: 2 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -1 }] },
    },
    // The deeper the mine, the more water: every step pumps twice as much, for about 2.5 times the cost.
    // (Wood and clay, not iron: a flooded mine can't give the iron for its own pump.)
    ...pumpSteps([
      ['clay_pipes', 'Clay pipes', 12, 10],
      ['bigger_pump', 'Bigger pump', 30, 25],
      ['double_pump', 'Double pump', 75, 60],
      ['pump_house', 'Pump house', 180, 150],
    ]),
  ],
  iron_smelter: [
    {
      id: 'crucible', name: 'Clay crucible',
      costs: [{ res: 'clay', amount: 25 }],
      change: { mode: 'by', needs: [{ res: 'iron_ore', amount: 2 }], makes: [{ res: 'iron', amount: 1 }] },
    },
  ],
  tool_maker: [
    gloves('smiths_gloves', "Smith's gloves", [{ res: 'wool', amount: 6 }, { res: 'fabric', amount: 4 }], 0.15, 0.6),
    {
      id: 'anvil', name: 'Anvil',
      costs: [{ res: 'iron', amount: 5 }],
      change: { mode: 'by', needs: [{ res: 'stamina', amount: -2 }] },
    },
  ],
};
