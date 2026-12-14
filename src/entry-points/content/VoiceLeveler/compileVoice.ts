// SPDX-License-Identifier: AGPL-3.0-or-later
import voiceBytes from '../../../../rust/voice.wasm';

export default function compileVoice() {
  return WebAssembly.compile(voiceBytes);
}
