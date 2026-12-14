// Mute a player that has already attached, then unmute inside speech.
(async () => {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async predicate => {
    const start = performance.now();
    while (!predicate()) {
      if (performance.now() - start > 10000) throw Error('Playback timed out');
      await wait(10);
    }
  };
  const rate=48000;
  const pcm=new Uint8Array(44+10*rate*2),view=new DataView(pcm.buffer);
  for(const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])pcm.set(new TextEncoder().encode(tag),offset);
  for(const [offset,value] of [[4,pcm.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,pcm.length-44]])
    view.setUint32(offset,value,true);
  for(let i=0;i<rate*10;i++)if(i<rate*3||i>rate*6)
    view.setInt16(44+2*i,Math.round(3800*Math.sin(i/30)),true);
  const v=document.createElement('video');
  const url=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
  const log=[];
  v.src=url;document.body.append(v);
  v.addEventListener('ratechange',()=>log.push([+v.currentTime.toFixed(3),v.playbackRate,v.muted,v.volume]));
  try{
    await v.play();
    await until(()=>v.currentTime>.45);
    v.muted=true;
    await wait(750);
    const mutedSpeechNormal=v.playbackRate<1.1;
    v.muted=false;
    await wait(30);
    const speechOnUnmuteNormal=v.playbackRate<1.1;
    await until(()=>v.currentTime>3.9);
    const gapAccelerated=v.playbackRate>1.1;
    v.muted=true;
    await wait(150);
    const restoredOnMute=v.playbackRate<1.1;
    v.muted=false;
    await wait(60);
    const noStaleRate=v.playbackRate<1.1;
    await until(()=>v.currentTime>5.6);
    const detectedAgain=v.playbackRate>1.1;
    await until(()=>v.currentTime>6.5);
    v.volume=0;
    await wait(740);
    const zeroVolumeNormal=v.playbackRate<1.1;
    return {mutedSpeechNormal,speechOnUnmuteNormal,gapAccelerated,restoredOnMute,noStaleRate,detectedAgain,zeroVolumeNormal,log};
  }finally{v.pause();v.remove();URL.revokeObjectURL(url)}
})()
