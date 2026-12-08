import { describe, expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRules, mismatches, patchFor, tunables, writeSource } from '../auto.ts';
import { patchData, type Patch } from '../data.ts';
import { DATA } from '../../game/content/index.ts';

describe('automatic balance', () => {
  test('locked values are never tuned: temperatures, starters, the pump, loops, Stamina, bad things', () => {
    const t = tunables(DATA, loadRules());
    const lines = [...t.makers.values()].flat();
    for (const node of ['fireplace', 'furnace', 'pump', 'fertilize', 'gather_wood', 'flock', 'garden', 'start_fire']) {
      expect(lines.some((l) => l.node === node), node).toBe(false);
    }
    expect(lines.some((l) => l.node === 'forest' && l.res === 'plant')).toBe(false); // the Forest's own loop
    expect(lines.some((l) => l.node === 'field' && l.res === 'soil')).toBe(false);
    for (const res of ['stamina', 'injury', 'fire', 'furnace']) expect(t.makers.has(res), res).toBe(false);
    for (const id of ['clay_pipes', 'bigger_pump', 'double_pump', 'pump_house']) expect(t.prices.has(id), id).toBe(false);
    // The final upgrade stays at 120-150% of the first storage, whatever its factor.
    const final = DATA.upgrades.find((u) => u.final)!;
    const patch = patchFor({ price: new Map([[final.id, 100]]), output: new Map() }, t);
    const data = patchData(patch);
    for (const c of data.upgrades.find((u) => u.final)!.costs) {
      const max = DATA.resources.find((r) => r.id === c.res)!.max;
      if (t.prices.get(final.id)!.some((l) => l.res === c.res)) expect(c.amount / max, c.res).toBeLessThanOrEqual(1.5 + 1e-9);
    }
  });

  test('a proposal is written into the content files at the right places (a copy here)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'balance-'));
    try {
      cpSync(join(import.meta.dirname, '../../game'), join(tmp, 'game'), { recursive: true });
      const patch: Patch = {
        upgrades: { scissors: { costs: { iron: 3 } }, work_gloves_clay: { costs: { fabric: 7 } }, granary: { costs: { wood: 33 } } },
        nodes: { dig_clay: { makes: { clay: 1.25 } }, field: { parts: { wheat: { makes: { wheat: 1.5 } } } } },
      };
      const { written, failed } = writeSource(patch, join(tmp, 'game/content/'));
      expect(failed).toEqual([]);
      expect(written.length).toBe(5);
      // Load the written copy in a fresh process: it holds exactly these values.
      const index = join(tmp, 'game/content/index.ts');
      const out = execFileSync(process.execPath, ['--input-type=module', '-e', `const { DATA } = await import(${JSON.stringify(index)}); console.log(JSON.stringify(DATA));`]);
      const copy = JSON.parse(out.toString());
      expect(mismatches(patch, copy)).toEqual([]);
      // ...and nothing else changed: the same as the patch applied in memory.
      expect(copy).toEqual(JSON.parse(JSON.stringify(patchData(patch))));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
