// A small linear program solver (simplex method) for the balance tool.
//
// It answers questions like "how fast can these nodes make wood, if no node may
// use more than the others make?": every node gets a number between 0 and 1
// (how much of the time it runs), and the solver picks the numbers that give
// the most of the target while every rule (written as `row · x ≤ limit`) holds.

/** Numbers closer to 0 than this count as 0. */
const EPS = 1e-12;

export interface LpResult {
  /** The best value of the objective. */
  value: number;
  /** The variables at that best value. */
  x: number[];
}

/** The price of breaking an "at least" row: far above anything the objective can win. */
const BIG = 1e6;

/**
 * Maximizes `objective · x` while `rows[i] · x ≤ limits[i]` for every row and
 * every x ≥ 0. A negative limit is an "at least" row (−row · x ≥ −limit: e.g.
 * at least this much wood left over); x = 0 doesn't keep it, so it starts with
 * a helper variable that costs BIG and is pushed out (null if it can't be:
 * no way to keep every row). Also null if the objective can grow without end.
 * Bland's rule (always the first usable column / row) keeps it from going
 * round in circles.
 */
export function maximize(objective: number[], rows: number[][], limits: number[]): LpResult | null {
  const n = objective.length;
  const m = rows.length;
  const atLeast = limits.map((b) => b < 0);
  const helpers = atLeast.filter(Boolean).length;
  const width = n + m + helpers + 1; // variables, one slack per row, helpers, limit
  // The table: one line per row, then the objective line (negated: we look for
  // negative numbers in it while the objective can still grow).
  const t: Float64Array[] = [];
  /** Which variable each row holds (at first: its own slack, or its helper). */
  const basis: number[] = [];
  for (let i = 0; i < m; i++) {
    const line = new Float64Array(width);
    const sign = atLeast[i] ? -1 : 1;
    for (let j = 0; j < n; j++) line[j] = sign * (rows[i][j] ?? 0);
    line[n + i] = atLeast[i] ? -1 : 1; // slack: what's left under the limit, or over the "at least"
    line[width - 1] = sign * limits[i];
    if (atLeast[i]) {
      const h = n + m + basis.filter((b) => b >= n + m).length;
      line[h] = 1;
      basis.push(h);
    } else basis.push(n + i);
    t.push(line);
  }
  const goal = new Float64Array(width);
  for (let j = 0; j < n; j++) goal[j] = -objective[j];
  for (let h = n + m; h < width - 1; h++) goal[h] = BIG;
  // The helpers start in the table: take them out of the objective line.
  for (let i = 0; i < m; i++) if (atLeast[i]) for (let j = 0; j < width; j++) goal[j] -= BIG * t[i][j];
  t.push(goal);

  for (let step = 0; step < 50000; step++) {
    // Entering column: the first one that still makes the objective grow.
    let enter = -1;
    for (let j = 0; j < width - 1; j++) {
      if (goal[j] < -1e-11) {
        enter = j;
        break;
      }
    }
    if (enter < 0) break;
    // Leaving row: the tightest limit (ties: the lowest variable index).
    let leave = -1;
    let best = Infinity;
    for (let i = 0; i < m; i++) {
      const a = t[i][enter];
      if (a <= EPS) continue;
      const ratio = t[i][width - 1] / a;
      if (ratio < best - 1e-14 || (Math.abs(ratio - best) <= 1e-14 && basis[i] < basis[leave])) {
        best = ratio;
        leave = i;
      }
    }
    if (leave < 0) return null; // unbounded
    // Pivot: make the entering column 1 in the leaving row and 0 everywhere else.
    const p = t[leave];
    const pv = p[enter];
    for (let j = 0; j < width; j++) p[j] /= pv;
    for (let i = 0; i <= m; i++) {
      if (i === leave) continue;
      const line = t[i];
      const f = line[enter];
      if (Math.abs(f) <= EPS) continue;
      for (let j = 0; j < width; j++) line[j] -= f * p[j];
    }
    basis[leave] = enter;
  }

  // A helper still in use: the "at least" rows can't all be kept.
  if (basis.some((v, i) => v >= n + m && t[i][width - 1] > 1e-9)) return null;
  const x = new Array<number>(n).fill(0);
  basis.forEach((v, i) => {
    if (v < n) x[v] = Math.max(0, t[i][width - 1]);
  });
  return { value: goal[width - 1], x };
}
