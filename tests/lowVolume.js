// Run in a disposable YouTube test tab, with fresh settings and autoplay allowed.
// The same quiet tone should stay protected with the YouTube volume set to 5%.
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
    const level = t < 1 ? .09 : t < 4 ? .003 : t < 6 ? 0 : .003;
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
    await until(()=>v.currentTime>.3);
    v.volume=.05;
    await until(()=>v.currentTime>3.7);
    const firstProtected=!log.some(([t,r])=>t<3.7&&r>1.1);
    await until(()=>v.currentTime>5);
    const pauseCompressed=v.playbackRate>1.1;
    await until(()=>v.currentTime>7.5);
    const nextProtected=v.playbackRate<1.1;
    return {firstProtected,pauseCompressed,nextProtected,log};
  } finally { v.pause(); v.remove(); URL.revokeObjectURL(url); }
})()
