// Run on a disposable YouTube tab in a fresh Chrome test profile. Change the
// source of a playing video during silence, then check the next episode.
(async () => {
  document.querySelectorAll('video').forEach(el => el.pause());
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async predicate => {
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start > 10000) throw Error('Playback timed out');
      await wait(10);
    }
  };
  const makeEpisode = toneSeconds => {
    const pcm = new Uint8Array(44 + 6 * 8000);
    const view = new DataView(pcm.buffer);
    for (const [offset, tag] of [[0,'RIFF'], [8,'WAVEfmt '], [36,'data']]) {
      pcm.set(new TextEncoder().encode(tag), offset);
    }
    for (const [offset, value] of [[4,pcm.length-8],[16,16],[20,65537],[24,8000],[28,8000],[32,524289],[40,pcm.length-44]]) {
      view.setUint32(offset, value, true);
    }
    for (let i=0; i<pcm.length-44; i++) {
      pcm[44+i] = 128 + (i < toneSeconds * 8000 ? Math.round(12 * Math.sin(i * Math.PI / 10)) : 0);
    }
    return URL.createObjectURL(new Blob([pcm], {type:'audio/wav'}));
  };
  const v=document.createElement('video');
  const first=makeEpisode(0), second=makeEpisode(1.5);
  v.src=first;
  document.body.append(v);
  try {
    await wait(500);
    await v.play();
    await until(()=>v.currentTime>1.3);
    const initialSilence=v.playbackRate>1.1;
    v.pause();
    await wait(300);
    await v.play();
    const restartedAtNormalSpeed=v.playbackRate<1.1;
    await until(()=>v.currentTime>2.5);
    const resumedSilence=v.playbackRate>1.1;
    v.src=second;
    await v.play();
    await until(()=>v.currentTime>.25);
    const newSpeech=v.playbackRate<1.1;
    await until(()=>v.currentTime>2.5);
    const newSilence=v.playbackRate>1.1;
    return {initialSilence,restartedAtNormalSpeed,resumedSilence,newSpeech,newSilence};
  } finally { v.pause(); v.remove(); [first,second].forEach(url=>URL.revokeObjectURL(url)); }
})()
