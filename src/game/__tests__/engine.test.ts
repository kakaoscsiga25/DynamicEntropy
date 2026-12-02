// Tests for the engine's rules, on a small made-up game (fixture.ts).
import { describe, expect, test } from 'vitest';
import { paceEfficiency, paceOutput, wearFactor } from '../engine.ts';
import { CYCLE, FIXTURE_HEALTH, FIXTURE_MIND, run, testGame } from './fixture.ts';

describe('cycles', () => {
  test('a cycle lasts 1 s (10 ticks): inputs when it starts, outputs when it ends', () => {
    expect(CYCLE).toBe(10);
    const g = testGame();
    const c = g.converter('chop');
    c.start();
    g.tick();
    expect(g.resource('stamina').amount).toBe(90);
    expect(g.resource('wood').amount).toBe(0);
    expect(c.cycle?.progress).toBeCloseTo(0.1);
    run(g, CYCLE - 1);
    expect(g.resource('wood').amount).toBe(1);
    expect(c.cycle).toBeNull();
    g.tick();
    expect(g.resource('stamina').amount).toBe(80);
  });

  test('rates spread a cycle evenly over its ticks, so the display does not jump', () => {
    const g = testGame();
    g.converter('chop').start();
    for (let i = 0; i < 2 * CYCLE; i++) {
      g.tick();
      expect(g.resource('wood').lastFlow).toBeCloseTo(1 / CYCLE);
      expect(g.resource('stamina').lastFlow).toBeCloseTo(-10 / CYCLE);
    }
  });

  test('a finished cycle waits (Output full) until its output fits; nothing is lost', () => {
    const g = testGame();
    const chop = g.converter('chop');
    const wood = g.resource('wood');
    wood.amount = 99.5;
    chop.start();
    run(g, CYCLE);
    expect(chop.state).toBe('full');
    expect(chop.blockedOutputs().map((r) => r.resource.id)).toEqual(['wood']);
    run(g, CYCLE);
    expect(g.resource('stamina').amount).toBe(90); // only one cycle was started
    wood.amount = 95;
    g.tick();
    expect(wood.amount).toBe(96);
    expect(chop.state).toBe('ok');
  });
});

describe('pace', () => {
  test('curve: output per second is 1.3p − 0.3p², inputs per second follow the pace', () => {
    expect(paceOutput(1)).toBe(1);
    expect(paceOutput(0.5)).toBeCloseTo(0.575);
    expect(paceEfficiency(0.5)).toBeCloseTo(1.15);
    expect(paceOutput(2)).toBeCloseTo(1.4);
  });

  test('locked until Steady pace, above 100% only with Overtime; not on fireplaces', () => {
    const g = testGame();
    expect(g.setPace('chop', 0.5)).toBe(false);
    g.buy('steady_pace');
    expect(g.setPace('chop', 0.5)).toBe(true);
    expect(g.setPace('chop', 1.7)).toBe(true);
    expect(g.converter('chop').pace).toBe(1);
    g.buy('overtime');
    g.setPace('chop', 1.7);
    expect(g.converter('chop').pace).toBe(1.7);
    expect(g.setPace('fireplace', 0.5)).toBe(false);
    expect(g.setPace('sleep', 0.5)).toBe(false);
  });

  test('slower: the cycle takes longer and gives more per input', () => {
    const g = testGame();
    g.buy('steady_pace');
    g.setPace('chop', 0.5);
    g.converter('chop').start();
    run(g, 2 * CYCLE);
    expect(g.resource('wood').amount).toBeCloseTo(1.15);
    expect(g.resource('stamina').amount).toBe(90);
  });
});

describe('sleep (Stamina only works while you are awake)', () => {
  test('a node that uses Stamina is interrupted while you dream and goes on after', () => {
    const g = testGame();
    const c = g.converter('chop');
    c.start();
    run(g, CYCLE / 2);
    g.resource('dreaming').amount = 5;
    run(g, CYCLE);
    expect(c.state).toBe('resting');
    expect(c.cycle?.progress).toBeCloseTo(0.5);
    g.resource('dreaming').amount = 0;
    run(g, CYCLE / 2);
    expect(g.resource('wood').amount).toBe(1);
  });

  test("while asleep a node that uses Stamina can't start", () => {
    const g = testGame();
    const c = g.converter('chop');
    c.start();
    g.resource('dreaming').amount = 5;
    g.tick();
    expect(c.state).toBe('resting');
    expect(c.blockingNeeds().map((r) => r.resource.id)).toEqual(['stamina']);
  });

  test("spent Stamina leaves Tiredness (work and upgrades); what an optional line drains doesn't", () => {
    const g = testGame();
    g.converter('chop').start();
    g.tick();
    expect(g.resource('tiredness').amount).toBe(10);
    g.resource('stamina').take(5, false);
    g.tick();
    expect(g.resource('tiredness').amount).toBe(10);
  });
});

describe('dreams', () => {
  test('a dream node is found with the first Slumber, rests while you are awake and works while you sleep', () => {
    const g = testGame();
    const d = g.converter('dream');
    expect(g.discovered.has('dream')).toBe(false);
    g.resource('slumber').amount = 10;
    g.tick();
    expect(g.discovered.has('dream')).toBe(true);
    expect(d.state).toBe('resting');
    expect(g.resource('slumber').amount).toBe(10);
    g.resource('dreaming').amount = 5;
    g.tick();
    expect(d.state).toBe('ok');
  });

  test('fuel: it takes the Slumber there is (up to its limit), and does that much more of everything', () => {
    const g = testGame();
    const d = g.converter('dream');
    g.resource('dreaming').amount = 5;
    g.resource('stress').amount = 50;
    g.resource('slumber').amount = 10; // 2× the 5 written
    g.tick();
    expect(d.cycle?.took).toEqual([10, 0, 4]);
    run(g, CYCLE - 1);
    expect(g.resource('memory').amount).toBeCloseTo(4);
    g.resource('slumber').amount = 100; // at most 4×
    g.tick();
    expect(d.cycle?.took[0]).toBe(20);
    expect(d.cycle?.out[0]).toBeCloseTo(8);
  });

  test("without enough fuel it can't start; the recipe is shown as written then", () => {
    const g = testGame();
    const d = g.converter('dream');
    g.resource('dreaming').amount = 5;
    g.resource('slumber').amount = 0.5;
    g.tick();
    expect(d.state).toBe('noInput');
    expect(d.fuelScale()).toBe(1);
  });

  test('a condition checked only at the start lets a started cycle finish', () => {
    const g = testGame();
    const d = g.converter('dream');
    g.resource('dreaming').amount = 50;
    g.resource('slumber').amount = 5;
    g.tick();
    expect(d.state).toBe('ok');
    g.resource('dreaming').amount = 60;
    run(g, CYCLE - 1);
    expect(g.resource('memory').amount).toBeCloseTo(2);
    g.resource('slumber').amount = 5;
    g.tick();
    expect(d.state).toBe('noInput');
  });

  test('a state of mind: depth scales the whole node (not its fuel), output only the outputs', () => {
    const g = testGame(FIXTURE_MIND);
    g.resource('stress').amount = 100; // ×0.5
    g.resource('dreaming').amount = 5;
    g.resource('slumber').amount = 5;
    g.tick();
    const d = g.converter('dream');
    expect(d.cycle?.took).toEqual([5, 0, 1]);
    expect(d.cycle?.out[0]).toBeCloseTo(1);
    g.resource('dreaming').amount = 0;
    g.resource('stress').amount = 100; // the dream unwound a little of it
    const gather = g.converter('gather');
    gather.start();
    run(g, 2);
    expect(gather.cycle?.took[0]).toBe(5);
    expect(gather.cycle?.out[0]).toBeCloseTo(1.5);
  });

  test('an upgrade can change what an optional input gives (yields), and shows it', () => {
    const g = testGame();
    const u = g.upgrade('rich_ash');
    const fx = u.effects()[0].recipes[0];
    expect([fx.before.yields, fx.after.yields, fx.yields?.id]).toEqual([4, 6, 'soil']);
    expect(g.converter('field').needs[0].yields?.amount).toBe(4); // not changed by looking
    u.apply();
    expect(g.converter('field').needs[0].yields?.amount).toBe(6);
  });

  test('a condition can be a share of the limit (eat only while Stamina ≤ 50%)', () => {
    const g = testGame();
    const eat = g.converter('eat');
    eat.start();
    g.resource('food').amount = 10;
    g.resource('stamina').amount = 60;
    g.tick();
    expect(eat.state).toBe('noInput');
    g.resource('stamina').amount = 40;
    run(g, CYCLE);
    expect(g.resource('stamina').amount).toBe(50);
  });
});

describe('fading (entropy)', () => {
  test('a fading stock loses its share every second, proportionally', () => {
    const g = testGame();
    g.resource('food').amount = 100;
    run(g, CYCLE);
    expect(g.resource('food').amount).toBeCloseTo(100 * Math.exp(-0.1), 3);
  });

  test('rotting turns into something else; a cellar makes it slower', () => {
    const g = testGame();
    g.resource('apple').amount = 100;
    run(g, CYCLE);
    const lost = 100 - 100 * Math.exp(-0.05);
    expect(g.resource('apple').amount).toBeCloseTo(100 - lost, 3);
    expect(g.resource('compost').amount).toBeCloseTo(lost * 0.5, 3);
    g.buy('cellar');
    expect(g.resource('apple').fadeRate).toBeCloseTo(0.025);
  });

  test('dream memories only fade while awake', () => {
    const g = testGame();
    g.resource('memory').amount = 50;
    g.resource('dreaming').amount = 10;
    run(g, CYCLE);
    expect(g.resource('memory').amount).toBe(50);
    g.resource('dreaming').amount = 0;
    run(g, CYCLE);
    expect(g.resource('memory').amount).toBeCloseTo(50 * Math.exp(-0.1), 3);
  });

  test('a regrowing stock recovers by itself up to its limit', () => {
    const g = testGame();
    g.resource('soil').amount = 50;
    run(g, CYCLE);
    expect(g.resource('soil').amount).toBeCloseTo(51);
    g.resource('soil').amount = 99.95;
    g.tick();
    expect(g.resource('soil').amount).toBe(100);
  });
});

describe('fires: temperature ranges, fuel, thermostat', () => {
  test('a node with a heat range works while ANY fire is in it', () => {
    const g = testGame();
    const bake = g.converter('bake');
    bake.start();
    g.resource('clay').amount = 10;
    g.resource('fire').amount = 50;
    g.tick();
    expect(bake.state).toBe('noInput');
    expect(bake.blockingNeeds().map((r) => r.kind)).toEqual(['heat']);
    g.resource('fire').amount = 95; // too hot
    g.tick();
    expect(bake.state).toBe('noInput');
    g.resource('kiln').amount = 75; // the other fire is right
    g.tick();
    expect(bake.state).toBe('ok');
  });

  test('more wood = hotter: the fire settles at heat per second / cooling', () => {
    const g = testGame();
    const fp = g.converter('fireplace');
    fp.start();
    g.resource('wood').amount = 100;
    g.resource('fire').amount = 10;
    run(g, CYCLE);
    expect(g.resource('wood').amount).toBeCloseTo(99.5); // 0.5 wood per cycle
    expect(g.resource('fire').amount).toBeCloseTo(10 * Math.exp(-0.01) + 1, 2);
    expect(g.resource('ash').amount).toBeCloseTo(0.1);
    expect(g.setThrottle('fireplace', 0.254)).toBe(true);
    expect(fp.throttle).toBe(0.25);
    for (let i = 0; i < 6000; i++) {
      g.resource('wood').amount = 100;
      g.resource('ash').amount = 0;
      g.tick();
    }
    expect(g.resource('fire').amount).toBeGreaterThan(48);
    expect(g.resource('fire').amount).toBeLessThan(51);
  });

  test('the thermostat sets the fuel to keep a temperature; setting fuel by hand turns it off', () => {
    const g = testGame();
    const fp = g.converter('fireplace');
    fp.start();
    g.resource('fire').amount = 10;
    expect(g.setTarget('fireplace', 70)).toBe(false);
    g.buy('thermostat');
    expect(g.setTarget('fireplace', 70)).toBe(true);
    for (let i = 0; i < 3000; i++) {
      g.resource('wood').amount = 100;
      g.resource('ash').amount = 0;
      g.tick();
    }
    expect(Math.abs(g.resource('fire').amount - 70)).toBeLessThan(2);
    g.setThrottle('fireplace', 0.1);
    expect(fp.target).toBeNull();
  });

  test("a node that needs an upgrade isn't there until it's bought", () => {
    const g = testGame();
    g.resource('wood').amount = 10;
    g.updateDiscovery();
    expect(g.discovered.has('kiln_fire')).toBe(false);
    g.converter('kiln_fire').start();
    g.tick();
    expect(g.resource('wood').amount).toBe(10);
    g.resource('brick').amount = 5;
    g.buy('build_kiln');
    g.tick();
    expect(g.discovered.has('kiln_fire')).toBe(true);
    expect(g.resource('wood').amount).toBe(9.5);
  });
});

describe('a node split between parts (Field)', () => {
  test('every part scales with its share; optional inputs take what is there and never block', () => {
    const g = testGame();
    const f = g.converter('field');
    f.start();
    g.resource('soil').amount = 50;
    g.tick();
    // Soil 50 → growth 0.5 + 0.005 × 50 = 0.75
    expect(f.cycle?.out).toEqual([1.5, 0, 0]);
    expect(f.cycle?.took).toEqual([0, 1]); // no ash, 1 soil
    run(g, CYCLE - 1);
    expect(g.resource('wheat').amount).toBeCloseTo(1.5);

    expect(g.setShares('field', [2, 2])).toBe(true);
    expect(f.shares).toEqual([0.5, 0.5]);
    expect(g.setShares('field', [0, 0])).toBe(false);
    g.resource('soil').amount = 0.3;
    g.resource('ash').amount = 10;
    g.tick();
    expect(f.state).toBe('ok');
    expect(f.cycle?.took).toEqual([0.5, 0.3]);
    expect(f.cycle?.extra).toEqual({ soil: 2 }); // 0.5 ash × 4
  });

  test("a part's byproduct never blocks (clover's soil into full storage)", () => {
    const g = testGame();
    const f = g.converter('field');
    g.setShares('field', [0, 1]);
    f.start();
    g.resource('soil').amount = 100;
    run(g, CYCLE);
    expect(g.resource('hay').amount).toBeCloseTo(2);
    expect(f.state).not.toBe('full');
  });

  test('upgrades change part lines too', () => {
    const g = testGame();
    g.buy('big_field');
    expect(g.converter('field').makes.find((m) => m.resource.id === 'wheat')?.amount).toBe(4);
  });
});

describe('growth', () => {
  test('a living stock grows fastest when half full (logistic), nature runs by itself', () => {
    const g = testGame();
    const spawn = g.converter('spawn');
    expect(g.discovered.has('spawn')).toBe(false);
    const fish = g.resource('fish');
    for (const [n, f] of [[20, 1], [10, 0.75], [40, 0]] as const) {
      fish.amount = n;
      expect(spawn.growthFactor()).toBeCloseTo(f);
    }
    fish.amount = 20;
    run(g, CYCLE);
    expect(fish.amount).toBeCloseTo(21);
    expect(g.discovered.has('spawn')).toBe(true);
    spawn.stop();
    expect(spawn.stopped).toBe(false);
    expect(spawn.growthFullAt()).toBe(20);
  });
});

describe('tool wear', () => {
  test('only after a tool upgrade; output drops as it wears, broken = 40%', () => {
    const g = testGame();
    const c = g.converter('chop');
    expect(c.wears).toBe(false);
    g.buy('axe');
    expect(c.wears).toBe(true);
    c.start();
    run(g, CYCLE);
    expect(g.resource('wood').amount).toBeCloseTo(2);
    expect(c.condition).toBe(90);
    expect(wearFactor(90)).toBeCloseTo(0.97);
    expect(wearFactor(0)).toBe(0.4);
  });

  test('sharpen before it breaks (cheap), repair after (a Tool); Maintenance does it by itself', () => {
    const g = testGame();
    const c = g.converter('chop');
    g.buy('axe');
    c.condition = 40;
    expect(g.sharpenCost(c).map((k) => k.resource.id)).toEqual(['stamina']);
    expect(g.sharpen('chop')).toBe(true);
    expect(c.condition).toBe(100);
    expect(g.resource('stamina').amount).toBe(95);
    c.condition = 0;
    expect(g.sharpen('chop')).toBe(false); // no tool
    g.resource('tool').amount = 1;
    expect(g.sharpen('chop')).toBe(true);
    expect(g.resource('tool').amount).toBe(0);

    g.buy('maintenance');
    c.condition = 31;
    g.tick();
    expect(c.condition).toBe(31);
    c.condition = 30;
    g.tick();
    expect(c.condition).toBe(100);
  });
});

describe('automatic rules (guards)', () => {
  test('a rule stops the node outside its range; the player can switch it off', () => {
    const g = testGame();
    const c = g.converter('fishing');
    c.start();
    g.resource('fish').amount = 10;
    g.tick();
    expect(c.state).toBe('ok');
    run(g, CYCLE);
    g.buy('warden');
    g.resource('fish').amount = 10; // below half of 40
    g.tick();
    expect(c.state).not.toBe('ok');
    expect(c.blockingNeeds()[0].guard?.label).toBe('half full');
    expect(g.setGuard('fishing', 0, false)).toBe(true);
    g.tick();
    expect(c.state).toBe('ok');
  });

  test("a rule's minimum counts after the node's own use (never takes the stock below it)", () => {
    const g = testGame();
    const c = g.converter('fishing'); // uses 1 fish a cycle
    g.buy('warden'); // at least half of 40 = 20
    c.start();
    g.resource('fish').amount = 20.5; // 19.5 would be left: too little
    g.tick();
    expect(c.state).toBe('noInput');
    g.resource('fish').amount = 21; // 20 left: fine
    g.tick();
    expect(c.state).toBe('ok');
    expect(g.resource('fish').amount).toBeGreaterThanOrEqual(20 - 1e-9);
  });
});

describe('health and productivity', () => {
  test('Health is the sum of its parts; Productivity follows it slowly and scales manual work only', () => {
    const g = testGame(FIXTURE_HEALTH);
    expect(g.productivity()).toBe(100); // starts full
    // Nothing to eat, no clothes: only "No sickness" is left.
    expect(g.healthParts().map((p) => [p.name, Math.round(p.points)])).toEqual([['Food', 0], ['Clothes', 0], ['No sickness', 40]]);
    expect(g.health()).toBe(40);
    g.tick();
    expect(g.resource('health').amount).toBe(40);
    expect(g.productivity()).toBeLessThan(100);
    expect(g.productivity()).toBeGreaterThan(90); // it follows slowly
    run(g, 200);
    expect(g.productivity()).toBeCloseTo(40, 0);
    expect(g.workFactor()).toBeCloseTo(0.4, 2);
    expect(g.resource('stamina').max).toBe(100); // the Stamina limit doesn't change
    const chop = g.converter('chop');
    expect(chop.workFactor()).toBeCloseTo(0.4, 2);
    expect(chop.output(chop.makes[0])).toBeCloseTo(0.4, 2);
    expect(g.converter('fishing').workFactor()).toBe(1); // no Stamina: not manual work

    // A part gives its points in proportion up to its `full` stock, never more.
    g.resource('food').amount = 25;
    expect(g.healthParts()[0].points).toBeCloseTo(20);
    g.resource('food').amount = 100;
    g.resource('clothes').amount = 5;
    expect(g.health()).toBe(100);
  });

  test('Sickness (an inverse part) takes its points away; Productivity never drops below the minimum', () => {
    const g = testGame(FIXTURE_HEALTH);
    g.resource('sickness').amount = 50;
    expect(g.healthParts().at(-1)).toMatchObject({ name: 'No sickness', points: 20, max: 40, inverse: true });
    g.resource('sickness').amount = 100;
    expect(g.health()).toBe(0);
    run(g, 400);
    expect(g.productivity()).toBeCloseTo(1, 3);
    expect(g.workFactor()).toBeCloseTo(0.01, 4);
  });
});

describe('injuries and clothes', () => {
  test('Injuries slow down manual work: not up to 10, 60% speed at 100, 10% at 200', () => {
    const g = testGame(FIXTURE_HEALTH);
    const injury = g.resource('injury');
    for (const [amount, speed] of [[0, 1], [10, 1], [55, 0.8], [100, 0.6], [150, 0.35], [200, 0.1]]) {
      injury.amount = amount;
      expect(g.injurySpeed(), `at ${amount}`).toBeCloseTo(speed);
    }
    injury.amount = 100;
    const chop = g.converter('chop');
    expect(chop.speed()).toBeCloseTo(0.6);
    expect(chop.cycleSeconds()).toBeCloseTo(1 / 0.6);
    expect(g.converter('fishing').speed()).toBe(1); // no Stamina: not manual work
    expect(testGame().injurySpeed()).toBe(1); // a game without Injuries
    chop.start();
    run(g, 16); // 16.7 ticks at 60% speed
    expect(g.resource('wood').amount).toBe(0);
    run(g, 1);
    expect(g.resource('wood').amount).toBeCloseTo(1);
  });

  test('hard work hurts less in clothes: it wears them out, and a part of them protects in part', () => {
    const g = testGame(FIXTURE_HEALTH);
    const dig = g.converter('dig');
    const clothes = g.resource('clothes');
    const injury = g.resource('injury');
    const hurt = dig.makes[1];
    expect(dig.hurtRange(hurt)).toEqual({ bare: 4, worn: 1 });
    expect(dig.protection()).toBe(0);
    dig.start();
    run(g, CYCLE); // no clothes: the full 4
    expect(injury.amount).toBeCloseTo(4);
    clothes.amount = 1.5;
    expect(dig.protection()).toBe(1);
    expect(dig.output(hurt)).toBeCloseTo(1);
    run(g, CYCLE); // wears 1 of them: only 1 Injury
    expect(clothes.amount).toBeCloseTo(0.5);
    expect(injury.amount).toBeCloseTo(5);
    expect(dig.protection()).toBeCloseTo(0.5); // only half of what it wears is left
    run(g, CYCLE);
    expect(clothes.amount).toBeCloseTo(0);
    expect(injury.amount).toBeCloseTo(7.5); // 4 − (4 − 1) × 0.5
  });

  test('gloves: more clothes worn out, much less hurt in them; sturdy clothes last longer', () => {
    const g = testGame(FIXTURE_HEALTH);
    const dig = g.converter('dig');
    const [gear, hurt] = [dig.needs[1], dig.makes[1]];
    const fx = g.upgrade('gloves').effects()[0].recipes;
    expect(fx.find((r) => r.kind === 'need')).toMatchObject({ before: { amount: 1 }, after: { amount: 2 } });
    expect(fx.find((r) => r.kind === 'make')).toMatchObject({ before: { amount: 4, worn: 1 }, after: { amount: 4, worn: 0.5 } });
    g.buy('gloves');
    expect(dig.inAmount(gear)).toBe(2);
    expect(dig.hurtRange(hurt)).toEqual({ bare: 4, worn: 0.5 });
    g.buy('sturdy');
    expect(dig.inAmount(gear)).toBe(1);
  });
});

describe('working by a fire (boost)', () => {
  test('faster and more while a fire is in its range; it works without one too', () => {
    const g = testGame();
    const dry = g.converter('dry');
    const fire = g.resource('fire');
    g.resource('clay').amount = 10;
    dry.start();
    expect(dry.boosted()).toBe(false);
    run(g, CYCLE);
    expect(g.resource('brick').amount).toBeCloseTo(1);
    fire.amount = 40;
    expect(dry.boosted()).toBe(true);
    expect(dry.speed()).toBe(2);
    expect(dry.cycleSeconds()).toBeCloseTo(0.5);
    run(g, CYCLE / 2); // half the time, 1.5 bricks
    expect(g.resource('brick').amount).toBeCloseTo(2.5);
    fire.amount = 80; // too hot: out of the range
    expect(dry.boosted()).toBe(false);
    expect(dry.speed()).toBe(1);
  });
});

describe('discovery', () => {
  test('a resource that only comes from rotting shows up with what rots', () => {
    const g = testGame();
    expect(g.isResourceVisible(g.resource('compost'))).toBe(true); // gather (stamina only) is discovered at once
    expect(g.isResourceVisible(g.resource('brick'))).toBe(false);
  });
});
