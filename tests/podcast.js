// Run in a disposable YouTube test tab, with fresh settings and autoplay allowed.
// Feed the installed extension a deterministic 48 kHz mono track in a video element.
(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async predicate => {
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start > 10000) throw Error('Playback timed out');
      await wait(10);
    }
  };
  document.querySelectorAll('video').forEach(el => el.pause());
  const rate = 48000;
  const pcm = new Uint8Array(44 + 10 * rate * 2);
  const view = new DataView(pcm.buffer);
  for (const [offset, tag] of [[0,'RIFF'], [8,'WAVEfmt '], [36,'data']]) {
    pcm.set(new TextEncoder().encode(tag), offset);
  }
  for (const [offset, value] of [[4,pcm.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,pcm.length-44]]) {
    view.setUint32(offset, value, true);
  }
  for (let i=0; i<10*rate; i++) {
    const t=i/rate;
    // 240 ms breath, 1s quiet voice surrogate, extended pause, speech, another pause.
    const level = t < 1.5 ? .12 : t < 1.74 ? 0 : t < 2.5 ? .12 : t < 3.5 ? .006 : t < 5.5 ? 0 : t < 7 ? .12 : 0;
    view.setInt16(44 + i*2, Math.round(32767 * level * Math.sin(t*440*2*Math.PI)),true);
  }
  const v=document.createElement('video');
  const url=URL.createObjectURL(new Blob([pcm], {type:'audio/wav'}));
  v.src=url;
  document.body.append(v);
  const log=[];
  v.addEventListener('ratechange',()=>log.push([+v.currentTime.toFixed(3),+v.playbackRate.toFixed(3)]));
  try {
    await wait(500);
    await v.play();
    await until(()=>v.currentTime>4.5);
    const spedInside=(a,b)=>log.some(([t,r])=>t>=a && t<b && r>1.1);
    const shortGapPreserved=!spedInside(1.5,2);
    const quietPreserved=!spedInside(2.5,3.5);
    const longGapFaster=v.playbackRate>1.1;
    v.currentTime=5.8;
    await until(()=>!v.seeking);
    const seekAtRegularSpeed=v.playbackRate<1.1;
    await until(()=>v.currentTime>6.7);
    const speechRestored=v.playbackRate<1.1;
    await until(()=>v.currentTime>7.7);
    const nextGapFaster=v.playbackRate>1.1;
    v.pause();
    await wait(150);
    const pauseAtRegularSpeed=v.playbackRate<1.1;
    return {shortGapPreserved,quietPreserved,longGapFaster,seekAtRegularSpeed,speechRestored,nextGapFaster,pauseAtRegularSpeed,log};
  } finally { v.pause(); v.remove(); URL.revokeObjectURL(url); }
})()
