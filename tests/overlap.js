// A moving YouTube preview at zero volume must not displace a playing episode.
// If another audible player takes over, pausing it should return to the episode.
(async()=>{
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const pcm=new Uint8Array(44+18*8000).fill(128),view=new DataView(pcm.buffer);
  for(const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])pcm.set(new TextEncoder().encode(tag),offset);
  for(const [offset,value] of [[4,pcm.length-8],[16,16],[20,65537],[24,8000],[28,8000],[32,524289],[40,pcm.length-44]])
    view.setUint32(offset,value,true);
  const url=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
  const make=()=>{const v=document.createElement('video');v.src=url;document.body.append(v);return v};
  const a=make(),b=make();
  try{
    b.volume=0;
    await a.play();
    const started=performance.now();
    // A cold device may still be starting after one second of wall time.
    // Keep the original one-second requirement on the media clock.
    while(a.playbackRate<=1.1 && a.currentTime<1 && performance.now()-started<5000)await wait(10);
    const activation={wallMs:Math.round(performance.now()-started),mediaMs:Math.round(a.currentTime*1000)};
    const active=a.playbackRate>1.1&&a.currentTime<=1;
    await b.play();await wait(850);
    const zeroPreviewIgnored=a.playbackRate>1.1&&b.playbackRate===1;
    b.volume=.6;await wait(850);
    const audibleTakesOver=a.playbackRate===1&&b.playbackRate>1.1;
    b.pause();await wait(850);
    const mainRestored=a.playbackRate>1.1&&!a.paused;
    return {active,activation,zeroPreviewIgnored,audibleTakesOver,mainRestored,rates:[a.playbackRate,b.playbackRate]};
  } finally {for(const v of [a,b]){v.pause();v.remove()} URL.revokeObjectURL(url)}
})()
