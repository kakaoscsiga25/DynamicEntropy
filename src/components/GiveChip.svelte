<script lang="ts">
  // What an optional input gives (on the right of its row in a card's extras):
  // soap → +Hygiene. Green with what a cycle gives now; grey with what it could
  // give when there's none of the input (or no room for what it gives).
  import type { Resource } from '../game/engine';
  import { ui, selectResource } from '../ui/session.svelte';
  import { fine } from '../ui/format';

  let {
    resource,
    from,
    each,
    now,
    max,
  }: {
    resource: Resource;
    /** The optional input it comes from. */
    from: Resource;
    /** What one unit of the input gives. */
    each: number;
    now: number;
    max: number;
  } = $props();

  const on = $derived(now > 1e-9);
  const title = $derived(
    `${resource.name}: each ${from.name} taken gives ${fine(each)}. ` +
      (on ? `Now +${fine(now)} per cycle${now < max - 1e-9 ? ` (at most +${fine(max)})` : ''}.` : `Nothing now: up to +${fine(max)} per cycle when there's ${from.name}.`) +
      ' · click for details',
  );

  function onClick(e: MouseEvent) {
    e.stopPropagation(); // don't also select the node
    selectResource(resource.id);
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<span
  class="chip"
  class:on
  style="--c: {resource.def.color}"
  {title}
  role="button"
  tabindex="-1"
  onclick={onClick}
  onpointerenter={() => (ui.hoverResource = resource.id)}
  onpointerleave={() => ui.hoverResource === resource.id && (ui.hoverResource = null)}
>
  <span class="icon">{resource.def.icon}</span>
  <span class="val">+{#if !on}<span class="op">≤</span>{/if}{fine(on ? now : max)}</span>
</span>

<style>
  /* Same size as a recipe chip; dotted like the optional input it comes from. */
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
    color: var(--muted);
    background: transparent;
    border: 1px dotted color-mix(in srgb, var(--st-off) 70%, transparent);
    cursor: pointer;
    transition: background 0.12s;
  }
  .chip.on {
    color: #c8f7d4;
    border-color: color-mix(in srgb, var(--ok) 75%, transparent);
    background: color-mix(in srgb, var(--ok) 16%, transparent);
  }
  .chip:hover {
    background: color-mix(in srgb, var(--c) 30%, transparent);
  }
  .icon {
    font-size: 13px;
    line-height: 1;
  }
  .chip:not(.on) .icon {
    filter: grayscale(1);
    opacity: 0.6;
  }
  .op {
    font-weight: 500;
  }
</style>
