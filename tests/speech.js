// Replace AUDIO_BASE64 with little-endian 16-bit mono PCM, 48 kHz, before evaluating.
(async () => {
  document.querySelectorAll('video').forEach(el => el.pause());
  const data = atob('AUDIO_BASE64');
  const rate = 48000;
  const pcm = new Uint8Array(44 + data.length + 4*rate*2);
  const view = new DataView(pcm.buffer);
  for (const [offset, tag] of [[0,'RIFF'], [8,'WAVEfmt '], [36,'data']]) {
    pcm.set(new TextEncoder().encode(tag), offset);
  }
  for (const [offset, value] of [[4,pcm.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,pcm.length-44]]) {
    view.setUint32(offset, value, true);
  }
  for(let i=0;i<rate;i++) view.setInt16(44+2*i,3000*Math.sin(i/20),true);
  for(let i=0;i<data.length;i++) pcm[44+2*rate+i]=data.charCodeAt(i);
  const v=document.createElement('video');
  const url=URL.createObjectURL(new Blob([pcm], {type:'audio/wav'}));
  v.src=url;
  document.body.append(v);
  const log=[];
  v.addEventListener('ratechange',()=>log.push([+v.currentTime.toFixed(3),+v.playbackRate.toFixed(3)]));
  try {
    await new Promise(resolve=>setTimeout(resolve,500));
    await v.play();
    await new Promise((resolve,reject)=>{
      v.onended=resolve;
      setTimeout(()=>reject(Error("Playback stalled")),15000);
    });
    const tail=1+data.length/(2*rate);
    return {log, speechEnd:tail, fastDuringQuietSpeech:log.some(([t,r])=>t>1 && t<tail-.25 && r>1.1), fastDuringTrailingGap:log.some(([t,r])=>t>tail-.25 && r>1.1)};
  } finally { v.pause(); v.remove(); URL.revokeObjectURL(url); }
})()
