// Run in an empty test page with the extension enabled, omitMutedElements on,
// default stretching settings and autoplay allowed. The page plays a quiet tone.
(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const once = (target, type) => new Promise(resolve => target.addEventListener(type, resolve, {once:true}));
  // A 12-second mono 8 kHz 8-bit PCM WAV. Alternate one second of tone and one second of silence.
  const pcm = new Uint8Array(44 + 12 * 8000);
  const view = new DataView(pcm.buffer);
  for (const [offset, tag] of [[0,'RIFF'], [8,'WAVEfmt '], [36,'data']]) {
    pcm.set(new TextEncoder().encode(tag), offset);
  }
  view.setUint32(4, pcm.length-8, true);
  view.setUint32(16, 16, true); // Format chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Channels
  view.setUint32(24, 8000, true); // Samples per second
  view.setUint32(28, 8000, true); // Bytes per second
  view.setUint16(32, 1, true); // Block alignment
  view.setUint16(34, 8, true); // Bits per sample
  view.setUint32(40, pcm.length-44, true);
  for (let i=0; i<pcm.length-44; i++) {
    pcm[44+i] = 128 + (i % 16000 < 8000 ? Math.round(12 * Math.sin(i * Math.PI / 10)) : 0);
  }
  const url = URL.createObjectURL(new Blob([pcm], {type:'audio/wav'}));
  async function check(variant) {
    const video = document.createElement('video');
    video.src = url;
    video.muted = variant !== 'lateMute';
    document.body.append(video);
    await wait(400);
    video.muted = true;
    await video.play();
    await wait(250);
    if (variant === 'volumeWhileMuted') {
      const changed = once(video, 'volumechange');
      video.volume = 0.7;
      await changed;
    }
    const before = video.playbackRate;
    let accelerated = false;
    video.addEventListener('ratechange', () => {
      if (video.playbackRate > video.defaultPlaybackRate) accelerated = true;
    });
    video.muted = false;
    await wait(2300);
    const passed = before === 1 && accelerated && !video.paused;
    video.pause();
    video.remove();
    return [variant, passed];
  }
  try {
    const results = [];
    for (const variant of ['plain', 'volumeWhileMuted', 'lateMute']) results.push(await check(variant));
    return Object.fromEntries(results);
  } finally { URL.revokeObjectURL(url); }
})()
