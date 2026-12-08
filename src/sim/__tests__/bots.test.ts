import { describe, expect, test } from 'vitest';
import { Game } from '../../game/engine.ts';
import { nextInOrder, ordered, startAt } from '../bots.ts';
import { buildForward } from '../balance.ts';
import { simulate } from '../simulate.ts';

describe('the ordered bot', () => {
  test('buys exactly the given upgrades, in order, and logs every purchase', () => {
    const order = buildForward().order.map((e) => e.id).slice(0, 14);
    const game = new Game();
    startAt(game, 0);
    const r = simulate(ordered(order), { maxHours: 3, stuckHours: 1, game, done: (g) => nextInOrder(g, order) === null });
    expect(r.finishTick).not.toBeNull();
    expect(r.purchases.map((p) => p.id)).toEqual(order.filter((id) => game.hasUpgrade(id)));
    for (const p of r.purchases) {
      expect(p.since).toBeGreaterThanOrEqual(p.asleep);
      expect(p.asleep).toBeGreaterThanOrEqual(0);
      if (p.waitedFor) expect(game.upgrade(p.id).costs.map((c) => c.resource.id), p.id).toContain(p.waitedFor);
    }
    expect(r.asleepTicks).toBeLessThanOrEqual(r.ticks);
  }, 60_000);

  test('a starter is off once what it starts is alive (the Garden, once the Forest has its 50 Plant)', () => {
    const order = buildForward().order.map((e) => e.id);
    const game = new Game();
    startAt(game, 0);
    const bot = ordered(order);
    let alive = 0;
    for (let t = 0; t < 20 * 60 * 10; t++) {
      bot.act(game);
      if (game.discovered.has('garden') && game.resource('plant').amount >= 50) {
        alive++;
        expect(game.converter('garden').stopped, `tick ${t}`).toBe(true);
      }
      game.tick();
    }
    expect(alive).toBeGreaterThan(0);
  }, 60_000);
});
