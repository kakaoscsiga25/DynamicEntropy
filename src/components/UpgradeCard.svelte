<script lang="ts">
  import type { RecipeEffect, Upgrade } from '../game/engine';
  import { game, ui, buyUpgrade } from '../ui/session.svelte';
  import { num, stock } from '../ui/format';

  let { upgrade }: { upgrade: Upgrade } = $props();

  const view = $derived.by(() => {
    ui.frame;
    const u = upgrade;
    const unlocked = u.requirementsMet();
    return {
      unlocked,
      buyable: u.isBuyable(),
      costs: u.costs.map((c) => ({
        icon: c.resource.def.icon,
        name: c.resource.name,
        need: c.amount,
        have: c.resource.amount,
        ok: c.resource.canTake(c.amount),
      })),
      requires: u.requires.map((r) => ({ name: r.name, ok: r.bought })),
      effects: (u.def.final ? [] : u.effects()).map((fx) => ({ ...fx, rows: mergeRows(fx.recipes) })),
      capacity: u.capacityEffects(),
      fade: (u.def.fade ?? []).map((f) => {
        const r = game.resource(f.res);
        return { resource: r, before: r.fadeRate, after: r.fadeRate * f.factor };
      }),
      lasts: (u.def.lasts ?? []).map((l) => ({ resource: game.resource(l.res), factor: l.factor })),
      builds: game.converters.filter((c) => c.def.requires === u.id),
      guard: u.def.guard ? { node: game.converter(u.def.guard.converter).name, label: u.def.guard.label } : null,
    };
  });

  const SKILL_TEXT: Record<string, string> = {
    pace: 'Unlocks the <b>pace</b> slider on every node (10–100%): slower makes less per second, but gets up to 30% more out of each input.',
    overclock: 'Pace can go up to <b>200%</b>: more per second, but each input gives less (down to 70%).',
    thermostat: 'Fires keep a <b>temperature</b> you set: the wood is added by itself.',
    maintenance: 'Tools are <b>sharpened by themselves</b> when they are worn down to 30% (if you can pay).',
  };

  /** A row of the effects list: one recipe line, or several lines of one resource whose amount changes (the Field's crops all use Soil). */
  type Row = { r: RecipeEffect; groups: { before: number; after: number; parts: string[] }[] | null };

  /** Shows the amount changes of one resource once (grouped by amount, with the crops they belong to), not once per crop. */
  function mergeRows(list: RecipeEffect[]): Row[] {
    const rows: Row[] = [];
    for (const r of list) {
      const plain = r.before.worn === r.after.worn && r.before.yields === r.after.yields && r.before.atLeast === r.after.atLeast;
      const row = plain ? rows.find((x) => x.groups && x.r.kind === r.kind && x.r.resource === r.resource) : undefined;
      if (!row) {
        rows.push({ r, groups: plain ? [{ before: r.before.amount, after: r.after.amount, parts: r.part ? [r.part] : [] }] : null });
        continue;
      }
      const g = row.groups!.find((x) => x.before === r.before.amount && x.after === r.after.amount);
      if (g) g.parts.push(r.part ?? '');
      else row.groups!.push({ before: r.before.amount, after: r.after.amount, parts: r.part ? [r.part] : [] });
    }
    return rows;
  }

  /** Several lines in one row (see mergeRows). */
  const merged = (row: Row) => !!row.groups && (row.groups.length > 1 || row.groups[0].parts.length > 1);

  /** Things you want less of (Injuries, Disease, Stress...): making less of them, or curing more, is better. */
  const harmful = (id: string) =>
    id === game.injuryDef?.res || !!game.resource(id).def.bad || !!game.healthDef?.parts.some((p) => p.kind === 'inverse' && p.res === id);

  const verb = (kind: 'need' | 'make', id: string) => (kind === 'need' ? (harmful(id) ? 'cures' : 'uses') : 'makes');

  function line(kind: 'need' | 'make', id: string, amountBefore: number, amountAfter: number) {
    return `${verb(kind, id)} ${num(amountBefore)} → ${num(amountAfter)}`;
  }

  /** Is the change of a recipe line an improvement? */
  function improves(kind: 'need' | 'make', id: string, before: number, after: number) {
    const more = after > before;
    if (harmful(id)) return kind === 'need' ? more : !more;
    return kind === 'need' ? !more : more;
  }
</script>

<article class="card" class:locked={!view.unlocked} class:ready={view.buyable}>
  <header>
    <h4>{upgrade.name}</h4>
    <button class="buy" disabled={!view.buyable} onclick={() => buyUpgrade(upgrade.id)}>
      {view.buyable ? 'Buy' : view.unlocked ? 'Not enough' : 'Locked'}
    </button>
  </header>

  {#if !view.unlocked}
    <p class="requires">
      Requires:
      {#each view.requires as r, i}
        <span class:ok={r.ok}>{r.ok ? '✓' : '✗'} {r.name}</span>{i < view.requires.length - 1 ? ', ' : ''}
      {/each}
    </p>
  {/if}

  <ul class="effects">
    {#if upgrade.def.final}
      <li class="secret">Effect: ???</li>
    {/if}
    {#if upgrade.def.text}
      <li class="text">{upgrade.def.text}</li>
    {/if}
    {#if upgrade.def.unlocks}
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      <li>{@html SKILL_TEXT[upgrade.def.unlocks]}</li>
    {/if}
    {#each view.builds as c}
      <li>Builds a new node: <b>{c.name}</b></li>
    {/each}
    {#if view.guard}
      <li>🤖 <b>{view.guard.node}:</b> {view.guard.label} <span class="sub">(can be switched off)</span></li>
    {/if}
    {#each view.lasts as l}
      <li>
        <span class="icon">{l.resource.def.icon}</span>
        {l.resource.name} wear out ×{num(l.factor)} as fast at work
        <span class="tag good">▲</span>
      </li>
    {/each}
    {#if upgrade.def.tool}
      <li>🔧 Uses a tool: it wears out and needs sharpening</li>
    {/if}
    {#each view.fade as f}
      <li>
        <span class="icon">{f.resource.def.icon}</span>
        {f.resource.name} fades {num(f.before * 100)}%/s → {num(f.after * 100)}%/s
        <span class="tag good">▲</span>
      </li>
    {/each}
    {#each view.capacity as c}
      <li>
        <span class="icon">{c.resource.def.icon}</span>
        {c.resource.name} storage {num(c.before)} → {num(c.after)}
        <span class="tag good">▲</span>
      </li>
    {/each}
    {#each view.effects as fx}
      {#if fx.rename}
        <li>Renames <b>{fx.converter.name}</b> to <b>{fx.rename}</b></li>
      {/if}
      {#if fx.growthMax}
        <li>
          {#if !upgrade.host}<b>{fx.converter.name}:</b>{/if}
          Size (max growth) ×{num(fx.growthMax.before)} → ×{num(fx.growthMax.after)}
          <span class="tag good">▲</span>
        </li>
      {/if}
      {#each fx.rows as row}
        {#if merged(row)}
          {@const r = row.r}
          {@const better = improves(r.kind, r.resource.id, row.groups![0].before, row.groups![0].after)}
          <li>
            <span class="icon">{r.resource.def.icon}</span>
            {#if !upgrade.host}<b>{fx.converter.name}:</b>{/if}
            {r.resource.name}
            {verb(r.kind, r.resource.id)}
            {row.groups!.map((g) => `${num(g.before)} → ${num(g.after)}${g.parts.filter(Boolean).length ? ` (${g.parts.filter(Boolean).join(', ')})` : ''}`).join(', ')}
            <span class="tag" class:good={better} class:worse={!better}>{better ? '▲' : '▼'}</span>
          </li>
        {:else}
        {@const r = row.r}
        {@const better = improves(r.kind, r.resource.id, r.before.amount, r.after.amount)}
        {@const protectedLine = r.before.worn !== null}
        {#if r.yields && r.after.yields !== r.before.yields}
          <li>
            <span class="icon">{r.yields.def.icon}</span>
            {#if !upgrade.host}<b>{fx.converter.name}:</b>{/if}
            each {r.resource.name} gives {num(r.before.yields ?? 0)} → {num(r.after.yields ?? 0)} {r.yields.name}
            <span class="tag" class:good={(r.after.yields ?? 0) > (r.before.yields ?? 0)} class:worse={(r.after.yields ?? 0) < (r.before.yields ?? 0)}
              >{(r.after.yields ?? 0) > (r.before.yields ?? 0) ? '▲' : '▼'}</span
            >
          </li>
        {/if}
        {#if r.after.amount === r.before.amount && r.after.atLeast !== r.before.atLeast && r.before.amount === 0}
          <li>
            <span class="icon">{r.resource.def.icon}</span>
            {#if !upgrade.host}<b>{fx.converter.name}:</b>{/if}
            only from {r.resource.name} {num(r.before.atLeast)} → {num(r.after.atLeast)}
          </li>
        {:else if r.after.amount !== r.before.amount || r.after.atLeast !== r.before.atLeast}
          <li>
            <span class="icon">{r.resource.def.icon}</span>
            {#if !upgrade.host}<b>{fx.converter.name}:</b>{/if}
            {r.resource.name} {line(r.kind, r.resource.id, r.before.amount, r.after.amount)}{protectedLine ? ' without clothes' : ''}
            {#if r.after.amount !== r.before.amount}
              <span class="tag" class:good={better} class:worse={!better}>{better ? '▲' : '▼'}</span>
            {/if}
            {#if r.after.atLeast !== r.before.atLeast && !harmful(r.resource.id)}
              <span class="sub">(min. stock {num(r.before.atLeast)} → {num(r.after.atLeast)})</span>
            {/if}
          </li>
        {/if}
        {#if r.before.worn !== null && r.after.worn !== null && r.after.worn !== r.before.worn}
          {@const wornBetter = r.after.worn < r.before.worn}
          <li>
            <span class="icon">{r.resource.def.icon}</span>
            {#if !upgrade.host}<b>{fx.converter.name}:</b>{/if}
            {r.resource.name} in clothes {num(r.before.worn)} → {num(r.after.worn)}
            <span class="tag" class:good={wornBetter} class:worse={!wornBetter}>{wornBetter ? '▲' : '▼'}</span>
          </li>
        {/if}
        {/if}
      {/each}
    {/each}
  </ul>

  <div class="costs">
    {#each view.costs as c}
      <span class="cost" class:ok={c.ok} title="{c.name}: needs {num(c.need)}">
        {c.icon} <b>{num(c.need)}</b>
        {#if !c.ok}<small>({stock(c.have)})</small>{/if}
      </span>
    {/each}
  </div>
</article>

<style>
  .card {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--panel-2);
    border: 1px solid var(--border);
  }
  .card.ready {
    border-color: color-mix(in srgb, var(--upgrade) 60%, transparent);
  }
  .card.locked {
    opacity: 0.6;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h4 {
    flex: 1;
    margin: 0;
    font-size: 14px;
  }
  .buy {
    padding: 4px 12px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
  }
  .buy:not(:disabled) {
    cursor: pointer;
    color: #0f1220;
    background: var(--upgrade);
    border-color: var(--upgrade);
  }
  .buy:not(:disabled):hover {
    filter: brightness(1.1);
  }
  .requires {
    margin: 6px 0 0;
    font-size: 12px;
    color: var(--muted);
  }
  .requires span {
    color: var(--bad);
  }
  .requires span.ok {
    color: var(--ok);
  }
  .effects {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
    font-size: 12.5px;
    display: grid;
    gap: 3px;
  }
  .effects .icon {
    margin-right: 2px;
  }
  .secret {
    color: var(--dream);
    font-style: italic;
  }
  .text {
    color: var(--muted);
  }
  .tag {
    font-size: 10px;
    margin-left: 3px;
  }
  .tag.good {
    color: var(--ok);
  }
  .tag.worse {
    color: var(--bad);
  }
  .sub {
    color: var(--muted);
  }
  .costs {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 8px;
  }
  .cost {
    font-size: 12px;
    padding: 2px 7px;
    border-radius: 7px;
    border: 1px solid color-mix(in srgb, var(--bad) 50%, transparent);
    color: var(--muted);
  }
  .cost b {
    color: var(--text);
  }
  .cost.ok {
    border-color: color-mix(in srgb, var(--ok) 50%, transparent);
  }
  .cost small {
    color: var(--bad);
  }
</style>
