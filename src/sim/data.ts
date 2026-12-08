// Modified content for the balance tools: a copy of the game's content with
// some values changed (a patch). The game's own content files stay as they are;
// the tools (npm run balance / npm run sim -- --patch FILE) play the copy.
//
// A patch is plain JSON, for example:
//   {
//     "upgrades":  { "scissors": { "costs": { "iron": 3 } } },
//     "nodes":     { "dig_clay": { "cycle": 2, "makes": { "clay": 1.5 } },
//                    "field": { "parts": { "wheat": { "makes": { "wheat": 1.2 } } } } },
//     "resources": { "fire": { "max": 220 } }
//   }
// Amounts are per cycle, as in the content. A line is found by its resource
// (the node's own lines, or a part's); an id or line that doesn't exist is an
// error, so a typo never goes unnoticed.

import { readFileSync } from 'node:fs';
import { DATA } from '../game/content/index.ts';
import type { GameData, RecipeDef } from '../game/defs.ts';

/** New amounts per cycle, by resource. */
export type Lines = Record<string, number>;

export interface NodePatch {
  /** Seconds per cycle. */
  cycle?: number;
  needs?: Lines;
  makes?: Lines;
  /** A split node's parts (the Field's crops), by part id. */
  parts?: Record<string, { needs?: Lines; makes?: Lines }>;
}

export interface Patch {
  /** Upgrade costs, by upgrade id, then resource. */
  upgrades?: Record<string, { costs?: Lines }>;
  /** Node recipes, by node id. */
  nodes?: Record<string, NodePatch>;
  /** Storage limits at the start, by resource id. */
  resources?: Record<string, { max?: number }>;
}

/** Sets the amount of the line making / using `res` (exactly one such line). */
function setLines(where: string, lines: RecipeDef[] | undefined, changes: Lines | undefined): void {
  for (const [res, amount] of Object.entries(changes ?? {})) {
    const found = (lines ?? []).filter((l) => l.res === res);
    if (found.length !== 1) throw new Error(`patch: ${where} has ${found.length ? 'more than one line' : 'no line'} for "${res}"`);
    if (!Number.isFinite(amount) || amount < 0) throw new Error(`patch: ${where} "${res}": ${amount} is not an amount`);
    found[0].amount = amount;
  }
}

/** A copy of the content with the patch applied (the content itself is never changed). */
export function patchData(patch: Patch, base: GameData = DATA): GameData {
  const data = structuredClone(base);
  for (const [id, p] of Object.entries(patch.upgrades ?? {})) {
    const u = data.upgrades.find((x) => x.id === id);
    if (!u) throw new Error(`patch: no upgrade "${id}"`);
    for (const [res, amount] of Object.entries(p.costs ?? {})) {
      const cost = u.costs.find((c) => c.res === res);
      if (!cost) throw new Error(`patch: upgrade "${id}" costs no "${res}"`);
      if (!Number.isFinite(amount) || amount < 0) throw new Error(`patch: upgrade "${id}" "${res}": ${amount} is not an amount`);
      cost.amount = amount;
    }
  }
  for (const [id, p] of Object.entries(patch.nodes ?? {})) {
    const c = data.converters.find((x) => x.id === id);
    if (!c) throw new Error(`patch: no node "${id}"`);
    if (p.cycle !== undefined) {
      if (!(p.cycle > 0)) throw new Error(`patch: node "${id}": cycle ${p.cycle} must be above 0`);
      c.cycle = p.cycle;
    }
    setLines(`node "${id}" needs`, c.needs, p.needs);
    setLines(`node "${id}" makes`, c.makes, p.makes);
    for (const [partId, pp] of Object.entries(p.parts ?? {})) {
      const part = c.parts?.find((x) => x.id === partId);
      if (!part) throw new Error(`patch: node "${id}" has no part "${partId}"`);
      setLines(`node "${id}" part "${partId}" needs`, part.needs, pp.needs);
      setLines(`node "${id}" part "${partId}" makes`, part.makes, pp.makes);
    }
  }
  for (const [id, p] of Object.entries(patch.resources ?? {})) {
    const r = data.resources.find((x) => x.id === id);
    if (!r) throw new Error(`patch: no resource "${id}"`);
    if (p.max !== undefined) {
      if (!(p.max > 0)) throw new Error(`patch: resource "${id}": max ${p.max} must be above 0`);
      r.max = p.max;
    }
  }
  return data;
}

/** Reads a patch file (JSON). */
export function loadPatch(path: string): Patch {
  return JSON.parse(readFileSync(path, 'utf8')) as Patch;
}

/** The content to use: patched by the file after `--patch` on the command line, if there is one. */
export function dataFromArgs(args: string[]): GameData {
  const i = args.indexOf('--patch');
  if (i < 0) return DATA;
  const path = args[i + 1];
  if (!path) throw new Error('--patch needs a file');
  return patchData(loadPatch(path));
}
