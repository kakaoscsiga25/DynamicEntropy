// Command line entry point:  npm run sim [-- options]
//
// By default the micro bot plays the real game, goal after goal (see
// segments.ts), and a table shows each segment's game time. At every goal its
// game is saved: another bot (--bot idle) can play the next segment from that
// same save, to compare (×: how much slower).
//   --bot NAME     also this bot (idle), from the micro bot's saves
//   --segment ID   only this segment (clothes, forge, final)
//   --game         every bot plays the whole game in one go instead (with its timeline)
//   --hours N      maximum game time of one run (default 500)
//   --stuck N      give up after N hours without any purchase / discovery (default 24)
//   --full         also print every run's timeline, node and resource statistics
//   --order WHAT   instead: the ordered bot plays the whole game, buying exactly
//                  these upgrades in this order (forward / backward: the balance
//                  tool's order; or a JSON file with a list of upgrade ids), and
//                  logs every purchase (awake wait, what it waited for, switches)
//   --patch FILE   play a patched copy of the content (see data.ts)
//   --json         print the results as JSON (for scripts) instead of the table

import { readFileSync } from 'node:fs';
import { Game, TICKS_PER_SECOND } from '../game/engine.ts';
import { restore, serialize, type SaveData } from '../game/save.ts';
import { BOTS, knownResources, nextInOrder, ordered, startAt } from './bots.ts';
import { buildForward, buildStack, upgradeNumbers } from './balance.ts';
import { SEGMENTS } from './segments.ts';
import { simulate, type Bot, type SimResult } from './simulate.ts';
import { dataFromArgs } from './data.ts';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const hours = Number(arg('hours') ?? 500);
const stuckHours = Number(arg('stuck') ?? 24);
const full = args.includes('--full');
const json = args.includes('--json');
const data = dataFromArgs(args);
const wholeGame = args.includes('--game');
const orderArg = arg('order');
const REFERENCE = 'micro';
const botNames = arg('bot') ? [arg('bot')!] : Object.keys(BOTS).filter((n) => n !== 'idle' && (wholeGame || n !== REFERENCE));
const segmentIds = arg('segment') ? [arg('segment')!] : SEGMENTS.map((s) => s.id);

for (const name of botNames) {
  if (!BOTS[name]) {
    console.error(`Unknown bot "${name}". Available: ${Object.keys(BOTS).join(', ')}`);
    process.exit(1);
  }
}
for (const id of segmentIds) {
  if (!SEGMENTS.some((s) => s.id === id)) {
    console.error(`Unknown segment "${id}". Available: ${SEGMENTS.map((s) => s.id).join(', ')}`);
    process.exit(1);
  }
}

function time(ticks: number): string {
  const s = Math.floor(ticks / TICKS_PER_SECOND);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const pct = (part: number, total: number) => `${total ? Math.round((part / total) * 100) : 0}%`.padStart(4);

function report(r: SimResult, title: string) {
  const out: string[] = [];
  out.push(`=== ${title}`);
  if (r.finishTick !== null) out.push(`FINISHED in ${time(r.finishTick)} game time.`);
  else if (r.stuck) out.push(`STUCK: no progress for a long time, gave up at ${time(r.ticks)}.`);
  else out.push(`NOT FINISHED after ${time(r.ticks)}.`);
  out.push(`Slept ${r.sleeps} times (one sleep per ${time(r.ticks / Math.max(1, r.sleeps))} on average).`);
  const bought = r.game.upgrades.filter((u) => u.bought).length;
  out.push(`Upgrades bought: ${bought} / ${r.game.upgrades.length}`);
  const final = r.game.upgrades.find((u) => u.def.final);
  if (final && !final.bought) {
    const costs = final.costs.map((c) => `${c.resource.name} ${Math.floor(c.resource.amount)}/${c.amount}`);
    out.push(`Final upgrade at the end: ${costs.join(', ')}`);
  }

  out.push('', 'Timeline:');
  for (const e of r.events) out.push(`  ${time(e.tick).padStart(8)}  ${e.text}`);

  out.push('', 'Nodes (share of time since discovered):   run  wait  full   off   int  rest   mostly waiting for');
  for (const n of r.nodes.values()) {
    const s = n.states;
    const total = s.ok + s.stopped + s.noInput + s.full + s.interrupted + s.resting;
    const top = [...n.blockedBy.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push(
      `  ${n.name.padEnd(38)} ${pct(s.ok, total)}  ${pct(s.noInput, total)}  ${pct(s.full, total)}  ${pct(s.stopped, total)}  ${pct(s.interrupted, total)}  ${pct(s.resting, total)}   ${top ? `${top[0]} (${pct(top[1], total).trim()})` : ''}`,
    );
  }
  out.push('', 'Resources:                 avg   full  empty');
  for (const s of r.resources.values()) {
    out.push(`  ${s.name.padEnd(22)} ${(s.sum / r.ticks).toFixed(1).padStart(6)}  ${pct(s.ticksFull, r.ticks)}  ${pct(s.ticksEmpty, r.ticks)}`);
  }
  console.log(out.join('\n') + '\n');
}

/** Where a segment starts: the micro bot's game when it got there (null: a new game). */
interface Start {
  save: SaveData;
  known: string[];
}

/** One bot plays one segment, from where the micro bot started it. */
function playSegment(bot: Bot, index: number, start: Start | null): SimResult {
  const game = new Game(data);
  if (start) restore(game, start.save);
  startAt(game, index, start?.known ?? []);
  return simulate(bot, { maxHours: hours, stuckHours, game, done: SEGMENTS[index].done });
}

const started = performance.now();
/** A side message: stdout normally, stderr with --json (stdout is only the JSON then). */
const note = (text: string) => (json ? console.error(text) : console.log(text));
/** One run as plain data. */
const runJson = (r: SimResult) => ({
  finishTick: r.finishTick,
  ticks: r.ticks,
  asleepTicks: r.asleepTicks,
  stuck: r.stuck,
  sleeps: r.sleeps,
  purchases: r.purchases,
});

/** The upgrades to buy, in order: the balance tool's run, or a JSON list of ids. */
function loadOrder(what: string): string[] {
  if (what === 'forward') return buildForward({ data }).order.map((e) => e.id);
  if (what === 'backward') return buildStack({ data }).order.map((e) => e.id);
  const list = JSON.parse(readFileSync(what, 'utf8'));
  if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) throw new Error(`--order ${what}: not a list of upgrade ids`);
  return list;
}

/** The ordered bot's log: every purchase with its awake wait. */
function orderReport(r: SimResult, what: string, order: string[]) {
  const ids = upgradeNumbers(data);
  const out: string[] = [];
  const awake = r.ticks - r.asleepTicks;
  out.push(`Ordered run (${what}): ${r.purchases.length} upgrades bought. Times are awake time: sleep is left out.`);
  out.push('Wait = awake time since the previous purchase (asleep meanwhile); waited for = the cost that was ready last;');
  out.push('switches = nodes turned on or off meanwhile, tweaks = other settings (fuel, field shares, rules).');
  out.push('');
  out.push(`  #   ID  ${'Upgrade'.padEnd(36)}     Clock      Wait   (asleep)  ${'Waited for'.padEnd(12)} Switches  Tweaks`);
  let clock = 0;
  r.purchases.forEach((p, i) => {
    const wait = p.since - p.asleep;
    clock += wait;
    const u = r.game.upgrade(p.id);
    out.push(
      `${String(i + 1).padStart(3)}  ${String(ids.get(p.id) ?? '?').padStart(3)}  ${u.name.slice(0, 36).padEnd(36)}  ${time(clock).padStart(8)}  ${time(wait).padStart(8)}  ${`(${time(p.asleep)})`.padStart(9)}  ${(p.waitedFor ?? '-').padEnd(12)} ${String(p.switches).padStart(8)}  ${String(p.tweaks).padStart(6)}`,
    );
  });
  out.push('');
  if (r.finishTick !== null) out.push(`FINISHED: ${time(awake)} awake (${time(r.ticks)} with ${r.sleeps} nights).`);
  else {
    const next = nextInOrder(r.game, order);
    out.push(`${r.stuck ? 'STUCK' : 'NOT FINISHED'} at ${time(awake)} awake (${time(r.ticks)} with ${r.sleeps} nights).`);
    if (next) out.push(`Saving for: ${next.name}: ${next.costs.map((c) => `${c.resource.id} ${Math.floor(c.resource.amount)}/${c.amount}`).join(', ')}`);
  }
  console.log(out.join('\n'));
}

if (orderArg) {
  const order = loadOrder(orderArg);
  const game = new Game(data);
  startAt(game, 0);
  const r = simulate(ordered(order), { maxHours: hours, stuckHours, game });
  if (json) console.log(JSON.stringify({ mode: 'order', ticksPerSecond: TICKS_PER_SECOND, order, run: runJson(r) }, null, 2));
  else {
    orderReport(r, orderArg, order);
    if (full) report(r, `Ordered bot (${orderArg})`);
  }
} else if (wholeGame) {
  const runs: Record<string, ReturnType<typeof runJson>> = {};
  for (const name of botNames) {
    const game = new Game(data);
    startAt(game, 0);
    const r = simulate(BOTS[name], { maxHours: hours, stuckHours, game });
    if (json) runs[name] = runJson(r);
    else report(r, `Bot "${name}", whole game: ${BOTS[name].description}`);
  }
  if (json) console.log(JSON.stringify({ mode: 'game', ticksPerSecond: TICKS_PER_SECOND, bots: runs }, null, 2));
} else {
  const indexes = segmentIds.map((id) => SEGMENTS.findIndex((s) => s.id === id));
  const last = Math.max(...indexes);

  // The micro bot plays the real game up to the last segment asked for.
  const micro = BOTS[REFERENCE];
  const game = new Game(data);
  startAt(game, 0);
  const starts: (Start | null)[] = [];
  const microTimes: (number | null)[] = [];
  const microRuns: ReturnType<typeof runJson>[] = [];
  for (let i = 0; i <= last; i++) {
    starts.push(i === 0 ? null : { save: serialize(game, 0, 'sim'), known: knownResources(game) });
    const r = simulate(micro, { maxHours: hours, stuckHours, game, done: SEGMENTS[i].done });
    microTimes.push(r.finishTick);
    microRuns.push(runJson(r));
    if (full && !json && indexes.includes(i)) report(r, `Bot "${REFERENCE}" (the real game), segment ${i + 1}: ${SEGMENTS[i].name} (${SEGMENTS[i].goal})`);
    if (r.finishTick === null) {
      note(`${REFERENCE} / ${SEGMENTS[i].name}: ${r.stuck ? 'stuck' : 'not finished'} at ${time(r.ticks)}: the later segments can't start.`);
      break;
    }
  }

  /** Ticks to the goal per segment and bot (null: didn't get there, undefined: not played). */
  const results = new Map<string, (number | null | undefined)[]>([[REFERENCE, indexes.map((i) => microTimes[i])]]);
  for (const name of botNames) {
    results.set(
      name,
      indexes.map((index) => {
        if (index >= starts.length) return undefined;
        const r = playSegment(BOTS[name], index, starts[index]);
        const s = SEGMENTS[index];
        if (full && !json) report(r, `Bot "${name}", segment ${index + 1}: ${s.name} (${s.goal}), from the micro bot's game`);
        else if (r.finishTick === null) note(`${name} / ${s.name}: ${r.stuck ? 'stuck' : 'not finished'} at ${time(r.ticks)}`);
        return r.finishTick;
      }),
    );
  }

  if (json) {
    const segments = indexes.map((i) => ({ id: SEGMENTS[i].id, name: SEGMENTS[i].name, goal: SEGMENTS[i].goal }));
    const bots = Object.fromEntries([...results].map(([n, list]) => [n, list.map((t) => t ?? null)]));
    const micro = indexes.map((i) => microRuns[i] ?? null);
    console.log(JSON.stringify({ mode: 'segments', ticksPerSecond: TICKS_PER_SECOND, segments, micro, bots }, null, 2));
  }

  const names = [REFERENCE, ...botNames];
  const W = 17;
  const label = (i: number) => `${i + 1} ${SEGMENTS[i].name} (${SEGMENTS[i].goal})`;
  const first = Math.max(28, ...indexes.map((i) => label(i).length)) + 2;
  const cell = (t: number | null | undefined, ref: number | null | undefined, isRef: boolean) => {
    if (t === undefined) return '–'.padStart(W);
    if (t === null) return 'stuck'.padStart(W);
    const ratio = !isRef && ref ? ` ×${(t / ref).toFixed(1)}`.padStart(7) : ''.padStart(7);
    return `${time(t)}${ratio}`.padStart(W);
  };
  const lines = [''.padEnd(first) + names.map((n, i) => (i === 0 ? `${n} (real game)` : n).padStart(W)).join('')];
  indexes.forEach((index, row) => {
    const ref = results.get(REFERENCE)![row];
    lines.push(label(index).padEnd(first) + names.map((n) => cell(results.get(n)![row], ref, n === REFERENCE)).join(''));
  });
  if (indexes.length > 1) {
    const sum = (n: string) => {
      const list = results.get(n)!;
      return list.some((t) => t === null || t === undefined) ? null : list.reduce<number>((a, t) => a + (t ?? 0), 0);
    };
    const ref = sum(REFERENCE);
    lines.push('Total'.padEnd(first) + names.map((n) => cell(sum(n), ref, n === REFERENCE)).join(''));
  }
  if (!json) {
    console.log(`\nGame time to each goal; every bot starts a segment from the ${REFERENCE} bot's game:\n`);
    console.log(lines.join('\n'));
  }
}

note(`\n(simulated in ${((performance.now() - started) / 1000).toFixed(1)}s)`);
