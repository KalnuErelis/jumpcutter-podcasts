<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { onMount } from 'svelte';
  import type { TelemetryMessage } from '../content/AllMediaElementsController';

  export let record: TelemetryMessage | undefined;
  let canvas: HTMLCanvasElement;
  const history = new Float32Array(43);
  let context: CanvasRenderingContext2D | null;
  let seen = 0;
  let changed = false;

  function draw() {
    if (!context) return;
    context.clearRect(0, 0, 172, 52);
    for (let i = 0; i < history.length; ++i) {
      const amplitude = history[i];
      const half = .98 + 24 * amplitude;
      context.fillStyle = amplitude > 0 ? '#ff9468' : '#706662';
      context.globalAlpha = Math.min(1, .14 + i * .046);
      context.beginPath();
      context.roundRect(4 * i, 26 - half, 2.35, 2 * half, 1.15);
      context.fill();
    }
  }

  onMount(() => {
    context = canvas.getContext('2d');
    context?.scale(2, 2);
    draw();
  });

  // Real levels while the popup is open. Freeze on pause, with no background timer.
  function sample(data: TelemetryMessage | undefined) {
    if (!data || !('detectorEngine' in data)) {
      if (changed) {
        changed = false;
        history.fill(0);
        draw();
      }
      return;
    }
    if (!data.elementPlaybackActive || seen === data.contextTime) return;
    seen = data.contextTime;
    changed = true;
    const amplitude = data.inputVolume / (data.elementVolume || 1);
    history.copyWithin(0, 1);
    history[history.length - 1] = Math.min(1, Math.log1p(Math.max(0, amplitude) * 55) / 3.2);
    draw();
  }
  $: sample(record);
</script>
<canvas aria-hidden="true" bind:this={canvas} width="344" height="104"></canvas>
<style>
  canvas { display: block; width: 100%; height: auto; }
</style>
