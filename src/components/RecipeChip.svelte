<script lang="ts" module>
  import type { Recipe } from '../game/engine';
  import { num } from '../ui/format';

  /** A stock limit as text: "80%" of the storage limit, or a number. */
  export function limitText(r: Recipe, value: number): string {
    return r.ofMax ? `${Math.round(value * 100)}%` : num(value);
  }

  /**
   * A condition on Dreaming that only says whether you're awake (it's 0) or
   * asleep (above 0): shown as a word, not as "=0" (which reads like a value).
   */
  export function sleepState(r: Recipe): 'awake' | 'asleep' | null {
    if (!r.resource.def.dream || r.heat || r.amount > 0 || r.optional) return null;
    if (r.atMost === 0 && r.atLeast === 0) return 'awake';
    if (r.atMost === Infinity && r.atLeast > 0 && r.atLeast <= 1) return 'asleep';
    return null;
  }

  /** Human readable explanation of a recipe line (used for tooltips and the details panel). */
  export function recipeText(r: Recipe, side: 'in' | 'out', amount = r.amount): string {
    const name = r.resource.name;
    const per = r.per ? ` (${num(r.amount)} per ${r.per.name.toLowerCase()})` : '';
    if (side === 'out') {
      const refill = r.refill ? ', the less the fuller it is' : '';
      return `${name}: makes ${num(amount)} per cycle${per}${refill}${r.byproduct ? ' (side product, never waits for room)' : ''}`;
    }
    const sleep = sleepState(r);
    if (sleep === 'awake') return `Only while you're awake (${name} is 0)`;
    if (sleep === 'asleep') return `Only while you sleep (${name} above 0)`;
    switch (r.kind) {
      case 'consume':
        return r.atLeast > r.amount
          ? `${name}: uses ${num(amount)} per cycle${per}, only while stock is at least ${num(r.atLeast)}`
          : `${name}: uses ${num(amount)} per cycle${per}`;
      case 'optional': {
        const extra = r.atLeast > 0 ? ` above ${num(r.atLeast)}` : '';
        const gives = r.yields ? `, each gives ${num(r.yields.amount)} ${r.yields.resource.name}` : '';
        return `${name}: takes what's there${extra}, up to ${num(amount)} per cycle${gives}. Never waits for it.`;
      }
      case 'catalyst':
        return `${name}: needs at least ${limitText(r, r.atLeast)} in stock (not used up)`;
      case 'condition': {
        const when = r.atStart ? ' (when a cycle starts: a started one finishes)' : '';
        if (r.atMost === 0) return `Only while ${name} is 0${when}`;
        if (r.atLeast > 0) return `Only while ${name} is ${limitText(r, r.atLeast)}–${limitText(r, r.atMost)}${when}`;
        return `Only while ${name} is at most ${limitText(r, r.atMost)}${when}`;
      }
      case 'heat':
        return `Needs a fire at ${num(r.atLeast)}–${num(r.atMost)}° (any fire will do)`;
      default:
        return name;
    }
  }
</script>

<script lang="ts">
  import { ui, selectResource } from '../ui/session.svelte';

  let {
    recipe,
    side,
    bad = false,
    full = false,
    value,
    avail,
    note,
  }: {
    recipe: Recipe;
    side: 'in' | 'out';
    bad?: boolean;
    full?: boolean;
    /** Current amount when it differs from the recipe (growth, pace). One decimal (two below 1). */
    value?: number;
    /**
     * Is it there now? Optional inputs: is some taken now (green) or not (grey).
     * Stock needs (catalyst, condition, fire): met (green) or not (red). Undefined: not shown.
     */
    avail?: boolean;
    /** A tooltip instead of the recipe's own text (decay nodes). */
    note?: string;
  } = $props();

  const kind = $derived(side === 'out' ? 'out' : recipe.kind);
  /** Must be in stock / in range, but isn't used up: shown in the strip at the bottom of the card. */
  const gate = $derived(kind === 'catalyst' || kind === 'condition' || kind === 'heat');
  const sleep = $derived(side === 'in' ? sleepState(recipe) : null);
  const id = $derived(recipe.resource.id);
  /** Heat lines: the fire in range (or the first one). */
  const heatRes = $derived.by(() => {
    ui.frame;
    return recipe.heat?.find((r) => r.amount >= recipe.atLeast && r.amount <= recipe.atMost) ?? recipe.resource;
  });

  function availText(a: boolean | undefined): string {
    if (a === undefined) return '';
    if (kind === 'optional') return a ? ' · some is taken now' : ' · none taken now (there is none, or no room for what it gives)';
    return a ? ' · OK now' : ' · not now';
  }

  function onClick(e: MouseEvent) {
    e.stopPropagation(); // don't also select the node
    selectResource(kind === 'heat' ? heatRes.id : id);
  }
</script>

{#if kind !== 'none'}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <span
    class="chip {kind}"
    class:gate
    class:bad
    class:full
    class:have={avail === true}
    class:lack={avail === false}
    style="--c: {recipe.resource.def.color}"
    title="{note ?? recipeText(recipe, side, value ?? recipe.amount)}{availText(avail)} · click for details"
    role="button"
    tabindex="-1"
    onclick={onClick}
    onpointerenter={() => (ui.hoverResource = kind === 'heat' ? heatRes.id : id)}
    onpointerleave={() => ui.hoverResource === (kind === 'heat' ? heatRes.id : id) && (ui.hoverResource = null)}
  >
    <span class="icon">{kind === 'heat' ? heatRes.def.icon : sleep === 'awake' ? '☀️' : recipe.resource.def.icon}</span>
    <span class="val">
      {#if sleep}
        <span class="word">{sleep}</span>
      {:else if kind === 'catalyst'}
        <span class="op">≥</span>{limitText(recipe, recipe.atLeast)}
      {:else if kind === 'condition' && recipe.atLeast > 0}
        <span class="range">{limitText(recipe, recipe.atLeast)}–{limitText(recipe, recipe.atMost)}</span>
      {:else if kind === 'condition'}
        <span class="op">{recipe.atMost === 0 ? '=' : '≤'}</span>{limitText(recipe, recipe.atMost)}
      {:else if kind === 'heat'}
        <!-- (No ° here: "200–300" only just fits; the fire icon and the tooltip say it's a temperature.) -->
        <span class="range">{num(recipe.atLeast)}–{num(recipe.atMost)}</span>
      {:else if kind === 'optional'}
        <span class="op">≤</span>{num(value ?? recipe.amount)}
      {:else if value !== undefined}
        <span class="grown">{value.toFixed(value < 1 ? 2 : 1)}</span>
      {:else}
        {#if side === 'in' && recipe.atLeast > recipe.amount}
          <span class="min">≥{num(recipe.atLeast)}</span>
        {/if}
        {num(recipe.amount)}
      {/if}
    </span>
  </span>
{/if}

<style>
  /* One row of a node's input or output table: icon left, number right. */
  .chip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    box-sizing: border-box;
    width: 100%;
    height: 19px;
    padding: 0 6px 0 4px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--text);
    background: color-mix(in srgb, var(--c) 18%, transparent);
    border: 1px solid color-mix(in srgb, var(--c) 45%, transparent);
    cursor: pointer;
    transition: background 0.12s;
  }
  .chip:hover {
    background: color-mix(in srgb, var(--c) 38%, transparent);
  }
  .icon {
    font-size: 13px;
    line-height: 1;
  }
  .grown {
    color: #c8f7d4;
  }
  .op,
  .min {
    color: var(--muted);
    font-weight: 500;
  }
  .val {
    white-space: nowrap;
  }
  .min {
    font-size: 10px;
    margin-right: 3px;
  }
  .catalyst {
    background: transparent;
    border-style: dashed;
  }
  .condition {
    background: transparent;
    border-style: dotted;
    color: var(--muted);
  }
  .optional {
    background: color-mix(in srgb, var(--c) 8%, transparent);
    border-style: dotted;
  }
  .heat {
    background: transparent;
    border-style: dashed;
  }
  .range {
    font-size: 11px;
    letter-spacing: -0.02em;
  }
  .word {
    font-size: 11px;
    font-weight: 600;
  }
  /* Stock needs (bottom strip of the card): only as wide as their text. */
  .gate {
    width: auto;
    flex: 0 1 auto;
    min-width: 0;
    gap: 5px;
  }
  /* Is it there now? Green: yes. Optional inputs: grey when there's none to take
     (they never hold the node up). Stock needs: red when not met (the node can't start). */
  .have {
    color: var(--text);
    border-color: color-mix(in srgb, var(--ok) 75%, transparent);
    background: color-mix(in srgb, var(--ok) 16%, transparent);
  }
  .optional.lack {
    color: var(--muted);
    border-color: color-mix(in srgb, var(--st-off) 70%, transparent);
    background: transparent;
  }
  .optional.lack .icon {
    filter: grayscale(1);
    opacity: 0.6;
  }
  .gate.lack {
    color: var(--text);
    border-color: color-mix(in srgb, var(--bad) 80%, transparent);
    background: color-mix(in srgb, var(--bad) 13%, transparent);
  }
  .bad {
    border-color: var(--bad);
    background: color-mix(in srgb, var(--bad) 22%, transparent);
    box-shadow: 0 0 0 1px var(--bad);
  }
  .full {
    border-color: var(--st-full);
    background: color-mix(in srgb, var(--st-full) 22%, transparent);
    box-shadow: 0 0 0 1px var(--st-full);
  }
</style>
