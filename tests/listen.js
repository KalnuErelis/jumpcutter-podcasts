// Run in a disposable YouTube tab in a fresh Chrome test profile. The runner
// supplies the same 48 kHz mono TTS as speech.js. Output stays muted at the browser.
(async () => {
  document.querySelectorAll('video').forEach(v=>v.pause());
  const rate=48000;
  const bytes=Uint8Array.from(atob('AUDIO_BASE64'),c=>c.charCodeAt(0));
  const voice=new DataView(bytes.buffer);
  const end=1+bytes.length/2/rate;
  const resume=end+3;
  const length=Math.round((resume+1)*rate);
  const pcm=new Uint8Array(44+length*2), out=new DataView(pcm.buffer);
  for(const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']]) pcm.set(new TextEncoder().encode(tag),offset);
  for(const [offset,value] of [[4,pcm.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,pcm.length-44]])
    out.setUint32(offset,value,true);
  for(let i=0;i<length;i++){
    const t=i/rate;
    const value=t<1||t>=resume ? 2000*Math.sin(i/30) : t<end ? voice.getInt16(2*(i-rate),true)/4 : 0;
    out.setInt16(44+2*i,Math.round(value),true);
  }
  const v=document.createElement('video');
  const src=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
  v.src=src; document.body.append(v);
  try{
    await new Promise(resolve=>setTimeout(resolve,400));
    const log=[];
    v.addEventListener('ratechange',()=>log.push([+v.currentTime.toFixed(3),+v.playbackRate.toFixed(3)]));
    await v.play();
    const start=performance.now();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Playback stalled")),16000);
      v.onended=()=>{clearTimeout(timer);resolve()};
    });
    const elapsed=performance.now()-start;
    let speechFast=0,gapFast=0,overrun=0;
    for(let i=0;i<log.length;i++){
      const [a,speed]=log[i];
      if(speed<=1.1)continue;
      const b=log[i+1]?.[0]??v.duration;
      speechFast+=Math.max(0,Math.min(end-.25,b)-Math.max(1,a));
      gapFast+=Math.max(0,Math.min(resume,b)-Math.max(end,a));
      overrun+=Math.max(0,b-Math.max(resume,a));
    }
    return {elapsedMs:Math.round(elapsed),speechFastMs:Math.round(1000*speechFast),
      gapFastMs:Math.round(1000*gapFast),overrunMs:Math.round(1000*overrun),log};
  }finally{v.pause();v.remove();URL.revokeObjectURL(src)}
})()
