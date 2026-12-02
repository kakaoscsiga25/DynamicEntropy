<script lang="ts">
  import type { Converter, Recipe } from '../game/engine';
  import { game, ui, select, toggleConverter, setPace, setThrottle, sharpen } from '../ui/session.svelte';
  import { PACE_MIN, PACE_STEP, TICK_MS } from '../game/engine';
  import { NODE_W, NODE_H, displayLines, extraLines, isGate, protectLines, type DisplayLine } from '../ui/layout';
  import { num } from '../ui/format';
  import RecipeChip from './RecipeChip.svelte';
  import PartsBar from './PartsBar.svelte';
  import ProtectChip from './ProtectChip.svelte';
  import GiveChip from './GiveChip.svelte';
  import { STATE_LABEL } from './states';
  import { settleTemp } from './fire';

  let {
    conv,
    accent,
    focus = '',
  }: {
    conv: Converter;
    accent: string;
    /** '', 'dim', 'faint', 'producer', 'consumer' or 'both' (set by the graph when something is focused). */
    focus?: string;
  } = $props();

  // Engine objects aren't reactive: re-read them whenever ui.frame changes.
  const view = $derived.by(() => {
    ui.frame;
    // Inputs that keep the cycle from starting / going on, outputs that don't fit.
    const blocking = conv.state === 'noInput' ? conv.blockingNeeds() : conv.state === 'interrupted' ? conv.interruptingNeeds() : [];
    const blockedOut = conv.state === 'full' ? conv.blockedOutputs() : [];
    const matches = (list: Recipe[], d: DisplayLine) => list.some((r) => r === d.recipe || (r.resource === d.recipe.resource && r.kind === d.recipe.kind));
    const fire = game.fireOf(conv);
    return {
      name: conv.name,
      state: conv.state,
      ...splitNeeds(displayLines(conv, 'in').map((d) => ({ ...d, bad: matches(blocking, d) }))),
      makes: displayLines(conv, 'out').map((d) => ({ ...d, full: matches(blockedOut, d) })),
      /** Rows of the main recipe (what's used → what comes out). */
      mainRows: Math.max(1, displayLines(conv, 'in').filter((d) => d.kind === 'consume').length, displayLines(conv, 'out').length),
      /** A rule (from the Mind) is holding it back. */
      ruled: blocking.some((r) => r.guard),
      rules: conv.guards.filter((g) => g.guard?.enabled).map((g) => g.guard!.label),
      factor: conv.growthFactor(),
      /** Injuries slow down manual work (1 = not slowed). */
      slow: conv.slowedByInjury ? game.injurySpeed() : 1,
      /** Productivity (follows Health) multiplies what manual work makes (1 = all of it). */
      prod: conv.needsAwake && game.healthDef ? game.workFactor() : 1,
      /** Fuel (Slumber): how much of the recipe a cycle does now. */
      fuel: conv.fuelLine ? { icon: conv.fuelLine.resource.def.icon, scale: conv.fuelScale(), name: conv.fuelLine.resource.name } : null,
      /** Decay nodes: what rots, the share per second, and what a unit turns into. */
      decay: conv.decaying
        ? { res: conv.decaying, rate: conv.decayRate(), full: conv.decaying.def.fade!.rate, into: conv.makes[0].resource, each: conv.makes[0].amount }
        : null,
      /** States of mind that hold it back now (Stress, Gloom...). */
      moods: conv.effectFactors().filter((e) => e.value < 0.995).map((e) => ({ icon: e.resource.def.icon, value: e.value, label: e.def.label })),
      boost: conv.def.boost
        ? {
            on: conv.boosted(),
            text: conv.def.boost.speed ? `×${num(conv.def.boost.speed)}` : `×${num(conv.def.boost.output ?? 1)}`,
            title: `${conv.def.boost.label} (a fire at ${conv.def.boost.heat[0]}–${conv.def.boost.heat[1]}°): ${conv.boosted() ? 'on now' : 'no fire in range now'}`,
          }
        : null,
      protect: !!protectLines(conv),
      buyable: conv.upgrades.filter((u) => u.isBuyable()).length,
      open: conv.upgrades.filter((u) => !u.bought).length,
      pace: conv.pace,
      pending: conv.pacePending,
      paceMax: game.paceMax(),
      /** The pace slider (after the Steady pace skill). */
      slider: conv.pacable && game.paceMax() > 0,
      /** Pace shown in the start / stop button in the zoomed-out overview, where there's no slider. */
      showPace: conv.pacable && game.paceMax() > 0 && (conv.pace !== 1 || conv.pacePending),
      throttle: conv.throttle,
      target: conv.target,
      settle: fire ? settleTemp(game, conv) : null,
      wears: conv.wears,
      condition: conv.condition,
      canSharpen: conv.wears && conv.condition < 100 && game.sharpenCost(conv).every((k) => k.resource.canTake(k.amount)),
      sharpenText: game.sharpenCost(conv).map((k) => `${num(k.amount)} ${k.resource.name}`).join(', '),
    };
  });

  type Need = DisplayLine & { bad: boolean };

  /**
   * The card's three kinds of inputs: what a cycle uses (left, next to what comes
   * out), optional extras (under a dotted line, each with what it gives on its
   * right: green if some is taken now, grey if not) and what must be in stock but
   * isn't used up (the strip at the bottom: green if met, red if not).
   */
  function splitNeeds(needs: Need[]) {
    return {
      uses: needs.filter((d) => d.kind === 'consume'),
      extras: extraLines(conv),
      gates: needs.filter((d) => isGate(d.kind)).map((d) => ({ ...d, avail: conv.lineOk(d.recipe) })),
    };
  }

  // Progress of the current cycle (bottom edge of the card).
  let lastProgress = 0;
  const bar = $derived.by(() => {
    ui.frame;
    // No cycle but running: one just ended this tick.
    const progress = conv.cycle ? conv.cycle.progress : conv.state === 'ok' ? 1 : 0;
    const restarted = progress < lastProgress; // jump back without animating
    lastProgress = progress;
    return { progress, restarted };
  });

  const pct = $derived(`${Math.round(view.pace * 100)}%`);

  /** Tooltip of the manual-work badge. */
  function workTitle(prod: number, speed: number): string {
    const lines: string[] = [];
    if (prod < 0.995) lines.push(`💪 Productivity ${Math.round(prod * 100)}%: everything made by hand is ×${prod.toFixed(2)}. It follows Health: eat varied food, wear clothes, stay clean.`);
    if (speed < 0.995) lines.push(`🐢 Injuries slow down manual work: cycles take longer (${Math.round(speed * 100)}% speed).`);
    return lines.join('\n');
  }

  /** 0.02 → "2%", 0.005 → "0.5%". */
  const fmtPct = (x: number) => `${Number((x * 100).toFixed(1))}%`;

  /** Decay nodes: tooltips for their two chips (amounts are per second). */
  const decayNote = (side: 'in' | 'out', amount: number) => {
    const d = view.decay!;
    return side === 'in'
      ? `${d.res.name}: ${num(amount)} rots per second now (${fmtPct(d.rate)} of the stock). The more there is, the more rots.`
      : `${d.into.name}: ${num(amount)} per second now (each ${d.res.name} that rots gives ${num(d.each)})`;
  };

  const running = $derived(view.state !== 'stopped');

  function onContextMenu(e: MouseEvent) {
    e.preventDefault();
    toggleConverter(conv.id);
  }

  function onPower(e: MouseEvent) {
    e.stopPropagation();
    toggleConverter(conv.id);
  }

  function onSharpen(e: MouseEvent) {
    e.stopPropagation();
    sharpen(conv.id);
  }

  /** Keeps clicks on sliders from selecting the node. */
  const stop = (e: Event) => e.stopPropagation();

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      select(conv.id);
    } else if (e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      toggleConverter(conv.id);
    }
  }
</script>

<div
  class="node state-{view.state} {focus}"
  class:selected={ui.selected === conv.id}
  style="left: {conv.def.x}px; top: {conv.def.y}px; width: {NODE_W}px; min-height: {NODE_H}px; --accent: {accent}"
  role="button"
  tabindex="0"
  aria-label="{view.name}, {STATE_LABEL[view.state]}. Enter: details, Space: start or stop."
  onclick={() => select(conv.id)}
  onkeydown={onKey}
  oncontextmenu={onContextMenu}
  onpointerenter={() => (ui.hoverNode = conv.id)}
  onpointerleave={() => ui.hoverNode === conv.id && (ui.hoverNode = null)}
>
  <div class="body">
    <div class="head">
      <!-- Start / stop (top left corner). Its color is the node's state, like the edge on the left. -->
      {#if conv.decaying}
        <span class="power fixed decay" title="Rots by itself while there's some: can't be stopped">⌛</span>
      {:else if conv.nature}
        <span class="power fixed nature" title="Nature: runs by itself, can't be stopped">🌿</span>
      {:else if conv.unstoppable}
        <span class="power fixed" title="Always on, can't be stopped">∞</span>
      {:else}
        <button
          class="power"
          class:on={running}
          tabindex="-1"
          title={running ? 'Click to stop' : 'Click to start'}
          aria-label={running ? 'Stop' : 'Start'}
          onclick={onPower}
        >
          <span class="icon">{running ? '❚❚' : '▶'}</span>
          {#if view.showPace}
            <span class="pace" class:over={view.pace > 1} class:pending={view.pending}>{Math.round(view.pace * 100)}%</span>
          {/if}
        </button>
      {/if}
      <span class="name">{view.name}</span>
      {#if conv.growth}
        <span
          class="growth"
          class:max={view.factor >= conv.growth.maxFactor - 1e-9}
          title="Output grows with {conv.growth.resource.name} above {conv.growthThreshold()}, up to ×{conv.growth.maxFactor}"
          >×{view.factor.toFixed(1)}</span
        >
      {/if}
      {#if view.boost}
        <span class="boost" class:on={view.boost.on} title={view.boost.title}>🔥{view.boost.text}</span>
      {/if}
      {#if view.decay}
        <span
          class="slow"
          title="{view.decay.res.name} loses {fmtPct(view.decay.rate)} of its stock every second{view.decay.rate < view.decay.full - 1e-9
            ? ` (slowed down: ${fmtPct(view.decay.full)} without)`
            : ''}"
          >{fmtPct(view.decay.rate)}/s</span
        >
      {/if}
      {#if view.fuel}
        <span class="growth" title="{view.fuel.name}: a cycle does ×{view.fuel.scale.toFixed(1)} of its recipe (more {view.fuel.name}, more of everything)"
          >{view.fuel.icon}×{view.fuel.scale.toFixed(1)}</span
        >
      {/if}
      {#each view.moods as m (m.icon)}
        <span class="slow" title="{m.label}: works at {Math.round(m.value * 100)}%">{m.icon}{Math.round(m.value * 100)}%</span>
      {/each}
      <!-- Manual work held back: Productivity (makes less) and Injuries (slower); both: one above the other. -->
      {#if view.prod < 0.995 || view.slow < 0.995}
        <span class="work" class:two={view.prod < 0.995 && view.slow < 0.995} title={workTitle(view.prod, view.slow)}>
          {#if view.prod < 0.995}<span>💪{Math.round(view.prod * 100)}%</span>{/if}
          {#if view.slow < 0.995}<span>🐢{Math.round(view.slow * 100)}%</span>{/if}
        </span>
      {/if}
      {#if view.rules.length}
        <span class="rule" class:holding={view.ruled} title="Automatic rule: {view.rules.join('; ')}">🤖</span>
      {/if}
      {#if view.buyable > 0}
        <span class="badge ready" title="{view.buyable} upgrade(s) can be bought">⬆ {view.buyable}</span>
      {:else if view.open > 0}
        <span class="badge" title="{view.open} upgrade(s) available later">⬆ {view.open}</span>
      {/if}
    </div>
    <!--
      One table, so its columns line up and are only as wide as their chips:
      what a cycle uses → what comes out, then (under a dotted line) the extras:
      optional inputs, each with what it gives or changes on its right.
    -->
    <div class="recipe">
      {#each view.uses as d, i (d.recipe)}
        <div class="cell" style="grid-area: {i + 1} / 1">
          <RecipeChip
            recipe={d.recipe}
            side="in"
            bad={d.bad}
            value={view.decay || Math.abs(d.amount - d.base) > 1e-9 ? d.amount : undefined}
            note={view.decay ? decayNote('in', d.amount) : undefined}
          />
        </div>
      {:else}
        <span class="nothing" style="grid-area: 1 / 1" title="Uses nothing">–</span>
      {/each}
      <span class="arrow" style="grid-area: 1 / 2 / {view.mainRows + 1} / 3">→</span>
      {#each view.makes as d, i (d.recipe)}
        <div class="cell" style="grid-area: {i + 1} / 3">
          <RecipeChip
            recipe={d.recipe}
            side="out"
            full={d.full}
            value={view.decay || Math.abs(d.amount - d.base) > 1e-9 ? d.amount : undefined}
            note={view.decay ? decayNote('out', d.amount) : undefined}
          />
        </div>
      {:else}
        <span class="nothing" style="grid-area: 1 / 3" title="Makes nothing">–</span>
      {/each}
      {#if view.extras.length || view.protect}
        <div class="sep" style="grid-row: {view.mainRows + 1}"></div>
        {#each view.extras as x, i (x.need.recipe)}
          {@const row = view.mainRows + 2 + i}
          <div class="cell" style="grid-area: {row} / 1">
            <RecipeChip
              recipe={x.need.recipe}
              side="in"
              avail={x.taken > 1e-9}
              value={Math.abs(x.need.amount - x.need.base) > 1e-9 ? x.need.amount : undefined}
            />
          </div>
          {#if x.gives}
            <span class="arrow" style="grid-area: {row} / 2">⇢</span>
            <div class="cell" style="grid-area: {row} / 3">
              <GiveChip resource={x.gives.resource} from={x.need.recipe.resource} each={x.need.recipe.yields?.amount ?? 0} now={x.gives.now} max={x.gives.max} />
            </div>
          {/if}
        {/each}
        {#if view.protect}
          <!-- Clothes ⇢ the Injuries they prevent. -->
          {@const row = view.mainRows + 2 + view.extras.length}
          <div class="cell" style="grid-area: {row} / 1"><ProtectChip {conv} part="gear" /></div>
          <span class="arrow" style="grid-area: {row} / 2">⇢</span>
          <div class="cell" style="grid-area: {row} / 3"><ProtectChip {conv} part="hurt" /></div>
        {/if}
      {/if}
    </div>
    {#if view.throttle !== null}
      <div class="slider-row" title="Wood per cycle: more wood, hotter fire. It settles at the temperature on the right.">
        <span class="lbl">🪵</span>
        <input
          type="range"
          min={conv.def.throttle!.min}
          max={conv.def.throttle!.max}
          step={conv.def.throttle!.step}
          value={view.throttle}
          aria-label="{view.name} wood per cycle"
          onclick={stop}
          onkeydown={stop}
          oninput={(e) => setThrottle(conv.id, Number(e.currentTarget.value))}
        />
        <span class="pv">{view.throttle.toFixed(2)}</span>
        <span class="pv temp" title={view.target !== null ? 'Thermostat: keeps this temperature' : 'Settles at'}
          >{view.target !== null ? '🌡' : '→'}{Math.round(view.target ?? view.settle ?? 0)}°</span
        >
      </div>
    {/if}
    {#if conv.parts.length}
      <PartsBar {conv} />
    {/if}
    {#if view.wears}
      <div class="tool" class:low={view.condition <= 30} class:broken={view.condition <= 0} title="Tool condition: worn tools make less (broken: 40%)">
        <span class="lbl">🔧</span>
        <span class="tbar"><span style="width: {view.condition}%"></span></span>
        <span class="pv">{view.condition <= 0 ? 'broken' : `${Math.ceil(view.condition)}%`}</span>
        <button class="sharpen" disabled={!view.canSharpen} onclick={onSharpen} title="{view.condition <= 0 ? 'Repair' : 'Sharpen'}: {view.sharpenText}"
          >{view.condition <= 0 ? 'Repair' : 'Sharpen'}</button
        >
      </div>
    {/if}
    {#if view.slider}
      <div class="pace-row">
        <input
          type="range"
          min={PACE_MIN}
          max={view.paceMax}
          step={PACE_STEP}
          value={view.pace}
          aria-label="{view.name} pace"
          title="Pace: slower gets more out of each input{view.paceMax > 1 ? ', faster makes more per second' : ''}"
          onclick={stop}
          onkeydown={stop}
          oninput={(e) => setPace(conv.id, Number(e.currentTarget.value))}
        />
        <span
          class="pv"
          class:pending={view.pending}
          class:over={view.pace > 1}
          title={view.pending ? "This cycle keeps the faster pace's output; from the next cycle it's this one" : ''}>{view.pending ? '⏳' : ''}{pct}</span
        >
      </div>
    {/if}
    {#if view.gates.length}
      <!-- Must be in stock (or in range) for a cycle, but isn't used up: green if met now, red if not. -->
      <div class="gates">
        {#each view.gates as d (d.recipe)}
          <RecipeChip recipe={d.recipe} side="in" bad={d.bad} avail={d.avail} />
        {/each}
      </div>
    {/if}
  </div>
  {#if !conv.decaying}
  <span class="cycle" aria-hidden="true">
    <span class:restarted={bar.restarted} style="width: {bar.progress * 100}%; transition-duration: {TICK_MS}ms"></span>
  </span>
  {/if}
</div>

<style>
  .node {
    position: absolute;
    box-sizing: border-box;
    display: flex;
    border-radius: 12px;
    background: var(--node-bg);
    border: 1px solid var(--border);
    box-shadow: 0 6px 18px rgb(0 0 0 / 0.35);
    cursor: pointer;
    user-select: none;
    transition: opacity 0.15s, border-color 0.15s, box-shadow 0.15s, filter 0.8s;
    overflow: hidden;
  }
  .node:hover,
  .node:focus-visible {
    border-color: var(--accent);
    outline: none;
  }
  .node.selected {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--accent), 0 6px 18px rgb(0 0 0 / 0.35);
  }
  .node.dim {
    opacity: 0.28;
  }
  .node.faint {
    opacity: 0.55;
  }
  .node.producer {
    box-shadow: 0 0 0 2px var(--ok), 0 0 18px color-mix(in srgb, var(--ok) 45%, transparent);
  }
  .node.consumer {
    box-shadow: 0 0 0 2px var(--bad), 0 0 18px color-mix(in srgb, var(--bad) 45%, transparent);
  }
  .node.both {
    box-shadow: 0 0 0 2px var(--warn), 0 0 18px color-mix(in srgb, var(--warn) 45%, transparent);
  }


  /* ---- state edge: the node's state color, down its left side */
  .node::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 4px;
    background: var(--state);
    opacity: 0.85;
  }
  .state-stopped::before {
    opacity: 0.4;
  }

  /* ---- start / stop button (top left corner) */
  .power {
    flex: none;
    min-width: 22px;
    height: 22px;
    padding: 0 4px;
    box-sizing: border-box;
    border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--state) 55%, transparent);
    background: color-mix(in srgb, var(--state) 22%, transparent);
    color: var(--state);
    font-size: 10px;
    line-height: 1;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    transition: background 0.15s, color 0.15s;
  }
  .power:hover {
    background: color-mix(in srgb, var(--state) 45%, transparent);
    color: var(--text);
  }
  .power.on .icon {
    animation: pulse 1.6s ease-in-out infinite;
  }
  .state-stopped .power {
    color: var(--muted);
  }
  .state-stopped .power:hover {
    background: color-mix(in srgb, var(--ok) 35%, transparent);
    border-color: var(--ok);
    color: var(--text);
  }
  .power.fixed {
    cursor: default;
    font-size: 14px;
    color: var(--dream);
  }
  .power.decay {
    font-size: 12px;
    color: #c9a36b;
    background: color-mix(in srgb, #c9a36b 14%, transparent);
  }
  .power.nature {
    font-size: 12px;
    background: color-mix(in srgb, var(--ok) 12%, transparent);
  }
  .rule {
    flex: none;
    font-size: 12px;
    opacity: 0.55;
  }
  .rule.holding {
    opacity: 1;
    filter: drop-shadow(0 0 4px var(--warn));
  }
  .slider-row,
  .tool {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
  }
  .slider-row input {
    flex: 1;
    min-width: 0;
    height: 14px;
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .lbl {
    flex: none;
    font-size: 12px;
  }
  .slider-row .temp {
    width: 5ch;
    color: #ffcf9e;
  }
  .tbar {
    flex: 1;
    height: 5px;
    border-radius: 3px;
    background: var(--bg);
    overflow: hidden;
  }
  .tbar span {
    display: block;
    height: 100%;
    background: var(--ok);
  }
  .tool.low .tbar span {
    background: var(--warn);
  }
  .tool.broken .pv {
    color: var(--bad);
  }
  .sharpen {
    flex: none;
    padding: 0 6px;
    height: 17px;
    border-radius: 5px;
    border: 1px solid var(--border);
    background: var(--panel-2);
    color: var(--text);
    font-size: 10.5px;
    cursor: pointer;
  }
  .sharpen:disabled {
    opacity: 0.4;
    cursor: default;
  }
  :global(.far) .slider-row,
  :global(.far) .tool,
  :global(.far) .rule {
    display: none;
  }

  /* ---- content */
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 6px;
    padding: 8px 8px 9px 11px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 3px;
    min-width: 0;
  }
  .name {
    flex: 1;
    min-width: 0;
    font-weight: 650;
    font-size: 14px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .state-stopped .name {
    color: var(--muted);
  }
  .growth {
    flex: none;
    min-width: 3.2ch;
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: #a8f0bc;
  }
  .growth.max {
    color: var(--ok);
  }
  :global(.far) .growth,
  :global(.far) .boost,
  :global(.far) .slow,
  :global(.far) .work {
    display: none; /* overview: the name matters more */
  }
  .boost,
  .slow {
    flex: none;
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .boost {
    color: var(--muted);
    opacity: 0.6;
  }
  .boost.on {
    color: #ffcf9e;
    opacity: 1;
  }
  .work {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    white-space: nowrap;
    color: #f2a3a3;
  }
  .work.two {
    font-size: 9.5px;
    line-height: 1.05;
    letter-spacing: -0.02em;
  }
  .slow {
    min-width: 4.5ch;
    text-align: right;
    color: #f2a3a3;
  }
  /* pace in the button: only in the zoomed-out overview (no slider there) */
  .power .pace {
    display: none;
  }
  :global(.far) .power .pace {
    display: block;
  }
  .pace {
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: -0.03em;
    font-variant-numeric: tabular-nums;
    color: #bfe3ff;
  }
  .pace.over {
    color: #ffd2b0;
  }
  .pace.pending {
    color: var(--muted);
  }
  :global(.far) .pace {
    font-size: 13px;
  }
  .cycle {
    position: absolute;
    left: 4px;
    right: 0;
    bottom: 0;
    height: 3px;
    background: color-mix(in srgb, var(--state) 15%, transparent);
  }
  .cycle span {
    display: block;
    height: 100%;
    background: var(--state);
    transition-property: width;
    transition-timing-function: linear;
  }
  .cycle span.restarted {
    transition: none;
  }
  /* Stopped: the whole card is pale. */
  .state-stopped .body,
  .state-stopped .cycle {
    opacity: 0.5;
  }
  /* Resting (not its time: manual work at night, dreams by day): faded, so the world that's awake stands out. */
  .node.state-resting {
    filter: saturate(0.45) brightness(0.8);
  }
  .state-resting .body {
    opacity: 0.6;
  }
  :global(.far) .cycle {
    height: 5px;
  }
  .badge {
    flex: none;
    font-size: 10.5px;
    font-weight: 700;
    padding: 1px 4px;
    border-radius: 8px;
    color: var(--muted);
    border: 1px solid var(--border);
  }
  .badge.ready {
    color: #10131f;
    background: var(--upgrade);
    border-color: var(--upgrade);
    box-shadow: 0 0 10px color-mix(in srgb, var(--upgrade) 60%, transparent);
  }
  /*
   * The recipe table: inputs on the left edge, outputs on the right edge, the
   * arrows in the space between. Chips are 80px wide (wider if their text needs it).
   */
  .recipe {
    display: grid;
    grid-template-columns: minmax(80px, max-content) minmax(12px, 1fr) minmax(80px, max-content);
    column-gap: 4px;
    row-gap: 3px;
    align-items: center;
  }
  /* Between the recipe and its extras. */
  .sep {
    grid-column: 1 / -1;
    margin: 1px 0;
    border-top: 1px dotted color-mix(in srgb, var(--muted) 45%, transparent);
  }
  .arrow {
    align-self: center;
    color: var(--muted);
    font-size: 12px;
    text-align: center;
  }
  /* Stock needs: a strip at the bottom of the card. */
  .gates {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0 -8px -9px -11px;
    padding: 5px 8px 7px 11px;
    border-top: 1px solid var(--border);
    background: color-mix(in srgb, var(--bg) 45%, transparent);
  }
  :global(.far) .gates {
    display: none;
  }
  .nothing {
    color: var(--muted);
    font-size: 12px;
    padding-left: 6px;
  }

  /* ---- Overview ("far") zoom: no chips, big names, state shown as card color. */
  :global(.far) .node {
    background: color-mix(in srgb, var(--state) 16%, var(--node-bg));
    border-color: color-mix(in srgb, var(--state) 45%, var(--border));
  }
  :global(.far) .power {
    min-width: 40px;
    height: 40px;
    border-radius: 10px;
    font-size: 16px;
    flex-direction: column;
    gap: 2px;
  }
  :global(.far) .power.fixed {
    font-size: 24px;
  }
  :global(.far) .body {
    justify-content: center;
  }
  :global(.far) .recipe,
  :global(.far) .pace-row {
    display: none;
  }
  .pace-row {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: -2px;
  }
  .pace-row input {
    flex: 1;
    min-width: 0;
    height: 14px;
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .pv {
    flex: none;
    width: 6.5ch;
    text-align: right;
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: #bfe3ff;
  }
  .pv.over {
    color: #ffd2b0;
  }
  .pv.pending {
    color: var(--muted);
  }
  :global(.far) .name {
    font-size: 22px;
    line-height: 1.15;
    white-space: normal;
    text-align: center;
  }
  :global(.far) .badge {
    font-size: 16px;
    padding: 2px 8px;
  }

  @keyframes pulse {
    50% {
      opacity: 0.45;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .power.on .icon {
      animation: none;
    }
  }
</style>
