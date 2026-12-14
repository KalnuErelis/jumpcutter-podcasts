// SPDX-License-Identifier: AGPL-3.0-or-later
import { browserOrChrome } from '@/webextensions-api-browser-or-chrome';
import { destroyAudioWorkletNode } from '../helpers';

export type VoiceStatus = 'off' | 'loading' | 'active' | 'unavailable';

// One context per content script. A failed initialization can be retried on the next toggle.
let loading: Promise<WebAssembly.Module> | undefined;
function load(context: BaseAudioContext) {
  return loading ??= Promise.all([
    import('./compileVoice').then(({ default: compile }) => compile()),
    context.audioWorklet.addModule(browserOrChrome.runtime.getURL('content/VoiceLevelProcessor.js')),
  ]).then(([module]) => module).catch(error => {
    loading = undefined;
    throw error;
  });
}

export default class VoiceLeveler {
  status: VoiceStatus = 'off';
  private node?: AudioWorkletNode;
  private release?: number;
  constructor(private readonly source: MediaElementAudioSourceNode) {}

  private get volume() {
    const el = this.source.mediaElement;
    return el.muted ? 0 : el.volume;
  }

  reset() {
    this.node?.port.postMessage('reset');
  }

  updateVolume() {
    this.node?.port.postMessage(this.volume);
  }

  setEnabled(enabled: boolean) {
    if (enabled === (this.status !== 'off')) return;
    if (!enabled) {
      this.status = 'off';
      if (this.node) {
        this.node.port.postMessage('bypass');
        // Allow the 12 ms release to finish. A paused context needs no ramp.
        if (this.source.context.state === 'running') {
          this.release = window.setTimeout(() => this.disconnect(), 45);
        } else this.disconnect();
      }
      return;
    }
    if (this.node) {
      clearTimeout(this.release);
      this.node.port.postMessage('enable');
      this.status = 'active';
      return;
    }
    this.status = 'loading';
    void this.start();
  }

  private async start() {
    try {
      const context = this.source.context;
      const module = await load(context);
      if (this.status !== 'loading' || this.node) return;
      const node = this.node = new AudioWorkletNode(context, 'VoiceLevelProcessor', {
        processorOptions: { module, volume: this.volume },
      });
      node.onprocessorerror = () => this.failed();
      node.port.onmessage = ({ data }) => {
        if (data === 'ready' && this.status === 'loading') this.status = 'active';
      };
      this.source.connect(node);
      node.connect(context.destination);
    } catch {
      this.failed();
    }
  }

  private failed() {
    if (this.status !== 'off') this.status = 'unavailable';
    this.disconnect();
  }

  private disconnect() {
    clearTimeout(this.release);
    const node = this.node;
    if (!node) return;
    this.node = undefined;
    node.onprocessorerror = node.port.onmessage = null;
    node.disconnect();
    // The controller can already have removed the input when a player is replaced.
    try { this.source.disconnect(node); } catch { /* Already detached. */ }
    destroyAudioWorkletNode(node);
  }

  destroy() {
    this.status = 'off';
    this.disconnect();
  }
}
