import { describe, expect, test } from 'vitest';
import { patchData } from '../data.ts';
import { buildForward, buildStack } from '../balance.ts';
import { DATA } from '../../game/content/index.ts';
import { Game } from '../../game/engine.ts';

describe('patched content', () => {
  test('a patch changes a copy, never the content itself', () => {
    const before = JSON.stringify(DATA);
    const data = patchData({
      upgrades: { scissors: { costs: { iron: 3 } } },
      nodes: { dig_clay: { cycle: 2, makes: { clay: 1.5 } }, field: { parts: { wheat: { makes: { wheat: 1.2 } } } } },
      resources: { fire: { max: 220 } },
    });
    expect(JSON.stringify(DATA)).toBe(before);
    const g = new Game(data);
    expect(g.upgrade('scissors').costs[0].amount).toBe(3);
    expect(g.converter('dig_clay').cycleTicks).toBe(20);
    expect(g.converter('dig_clay').makes.find((r) => r.resource.id === 'clay')!.amount).toBe(1.5);
    expect(g.resource('fire').max).toBe(220);
    const field = g.converter('field');
    const wheat = field.parts.findIndex((p) => p.id === 'wheat');
    expect(field.makes.find((r) => r.part === wheat && r.resource.id === 'wheat')!.amount).toBe(1.2);
  });

  test('a typo is an error, not a silent no-op', () => {
    expect(() => patchData({ upgrades: { scisors: { costs: { iron: 3 } } } })).toThrow(/no upgrade "scisors"/);
    expect(() => patchData({ upgrades: { scissors: { costs: { wood: 3 } } } })).toThrow(/costs no "wood"/);
    expect(() => patchData({ nodes: { dig_clay: { makes: { iron: 1 } } } })).toThrow(/no line for "iron"/);
    expect(() => patchData({ nodes: { field: { parts: { rice: {} } } } })).toThrow(/no part "rice"/);
    expect(() => patchData({ resources: { fire: { max: 0 } } })).toThrow(/above 0/);
  });

  test('both balance runs play the patched content', () => {
    const data = patchData({ upgrades: { scissors: { costs: { iron: 10 } } } });
    const ticks = (order: { id: string; ticks: number }[]) => order.find((e) => e.id === 'scissors')!.ticks;
    expect(ticks(buildStack({ data }).order)).toBeGreaterThan(ticks(buildStack().order) * 5);
    expect(ticks(buildForward({ data }).order)).toBeGreaterThan(ticks(buildForward().order));
  }, 60_000);
});
