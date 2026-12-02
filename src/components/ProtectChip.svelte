<script lang="ts">
  // One chip of a node card's protection row (hard work that hurts), placed by
  // the card in its recipe table: the Clothes it wears ('gear', left: green when
  // fully dressed, amber when only partly, grey with none) or the Injuries it
  // makes per cycle ('hurt', right). In clothes the Injuries are lower: then the
  // full amount is shown struck through, next to the real one.
  import type { Converter } from '../game/engine';
  import { ui, selectResource } from '../ui/session.svelte';
  import { protectLines } from '../ui/layout';
  import { fine, num } from '../ui/format';

  let { conv, part }: { conv: Converter; part: 'gear' | 'hurt' } = $props();

  const view = $derived.by(() => {
    ui.frame;
    const p = protectLines(conv)!;
    const cover = conv.protection();
    const { bare, worn } = conv.hurtRange(p.hurt);
    return {
      gear: p.gear.resource,
      hurt: p.hurt.resource,
      wears: conv.inAmount(p.gear),
      cover,
      bare,
      worn,
      now: conv.output(p.hurt),
    };
  });

  const title = $derived(
    `Hard work hurts. In ${view.gear.name} (${fine(view.wears)} worn out per cycle) it makes ${num(view.worn)} ${view.hurt.name} per cycle, ` +
      `without them ${num(view.bare)}. ` +
      (view.cover >= 0.999 ? 'Now: protected.' : view.cover <= 0.001 ? `Now: no ${view.gear.name}!` : `Now: only partly protected (${Math.round(view.cover * 100)}%).`),
  );

  function open(e: MouseEvent, id: string) {
    e.stopPropagation(); // don't also select the node
    selectResource(id);
  }
</script>

{#if part === 'gear'}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <span
    role="button"
    tabindex="-1"
    {title}
    class="chip gear"
    class:have={view.cover >= 0.999}
    class:missing={view.cover < 0.999 && view.cover > 0.001}
    class:lack={view.cover <= 0.001}
    style="--c: {view.gear.def.color}"
    onclick={(e) => open(e, view.gear.id)}
    onpointerenter={() => (ui.hoverResource = view.gear.id)}
    onpointerleave={() => ui.hoverResource === view.gear.id && (ui.hoverResource = null)}
  >
    <span class="icon">{view.gear.def.icon}</span>
    <span class="val"><span class="op">≤</span>{fine(view.wears)}</span>
  </span>
{:else}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <span
    role="button"
    tabindex="-1"
    {title}
    class="chip hurt"
    class:unprotected={view.cover <= 0.001}
    style="--c: {view.hurt.def.color}"
    onclick={(e) => open(e, view.hurt.id)}
    onpointerenter={() => (ui.hoverResource = view.hurt.id)}
    onpointerleave={() => ui.hoverResource === view.hurt.id && (ui.hoverResource = null)}
  >
    <span class="icon">{view.hurt.def.icon}</span>
    <span class="val">
      {#if view.cover > 0.001 && view.bare > view.worn + 1e-9}<s>{num(view.bare)}</s>{/if}
      {num(view.now)}
    </span>
  </span>
{/if}

<style>
  .chip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    box-sizing: border-box;
    height: 19px;
    padding: 0 6px 0 4px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--text);
    background: color-mix(in srgb, var(--c) 8%, transparent);
    border: 1px dotted color-mix(in srgb, var(--c) 55%, transparent);
    cursor: pointer;
  }
  .chip:hover {
    background: color-mix(in srgb, var(--c) 30%, transparent);
  }
  .icon {
    font-size: 13px;
    line-height: 1;
  }
  .op,
  s {
    color: var(--muted);
    font-weight: 500;
  }
  s {
    margin-right: 3px;
  }
  .gear.have {
    border-color: color-mix(in srgb, var(--ok) 75%, transparent);
    background: color-mix(in srgb, var(--ok) 16%, transparent);
  }
  .gear.missing {
    border: 1px solid var(--warn);
    background: color-mix(in srgb, var(--warn) 18%, transparent);
  }
  .gear.lack {
    color: var(--muted);
    border-color: color-mix(in srgb, var(--st-off) 70%, transparent);
    background: transparent;
  }
  .gear.lack .icon {
    filter: grayscale(1);
    opacity: 0.6;
  }
  .hurt.unprotected {
    border: 1px solid var(--bad);
    background: color-mix(in srgb, var(--bad) 22%, transparent);
  }
</style>
