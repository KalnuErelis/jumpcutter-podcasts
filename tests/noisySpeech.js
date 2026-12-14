// Use the setup-audio.sh sentence as an exceptionally quiet guest over stationary room noise.
// The speech and noise tracks are separate before mixing, so the clean voice gives a reference.
(async () => {
  const rate=48000;
  const bytes=Uint8Array.from(atob('AUDIO_BASE64'),c=>c.charCodeAt(0));
  const voice=new DataView(bytes.buffer);
  const start=3.1, end=start+bytes.length/2/rate;
  const length=Math.round((end+1.6)*rate);
  const pcm=new Uint8Array(44+length*2), out=new DataView(pcm.buffer);
  for(const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])pcm.set(new TextEncoder().encode(tag),offset);
  for(const [offset,value] of [[4,pcm.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,pcm.length-44]])
    out.setUint32(offset,value,true);
  const energy=new Float64Array(Math.ceil(bytes.length/2/480));
  let seed=127;
  for(let i=0;i<length;i++){
    const t=i/rate,k=i-Math.round(start*rate);
    const speech=k>=0&&2*k<bytes.length?voice.getInt16(2*k,true)/4/32767:0;
    if(speech)energy[Math.floor(k/480)]+=speech*speech;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const value=(t<1.5?.06*Math.sin(i*.04):speech)+.0009*(seed/2**32-.5)*Math.sqrt(12);
    out.setInt16(44+2*i,Math.round(value*32767),true);
  }
  const v=document.createElement('video');
  const src=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
  const log=[],requests=[];
  // ratechange fires asynchronously. Also record when the controller
  // requested each transition to separate event timing from decisions.
  const rateAccess=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'playbackRate');
  Object.defineProperty(v,'playbackRate',{
    get(){return rateAccess.get.call(this)},
    set(value){
      requests.push([+this.currentTime.toFixed(4),value]);
      rateAccess.set.call(this,value);
    }
  });
  v.src=src; document.body.append(v);
  v.addEventListener('ratechange',()=>log.push([+v.currentTime.toFixed(4),v.playbackRate]));
  try{
    await new Promise(resolve=>setTimeout(resolve,300));
    await v.play();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Playback stalled")),18000);
      v.onended=()=>{clearTimeout(timer);resolve()};
    });
    let activeMs=0, fastActiveMs=0, requestedFastMs=0, gapFastMs=0;
    for(let i=0;i<energy.length;i++)if(energy[i]>480*.0001**2){
      const time=start+(i+.5)/100;
      activeMs+=10;
      if(requests.findLast(([t])=>t<=time)?.[1]>1.1)requestedFastMs+=10;
      if(log.findLast(([t])=>t<=time)?.[1]>1.1)fastActiveMs+=10;
    }
    for(let i=0;i<log.length;i++){
      const [a,r]=log[i];
      if(r<=1.1)continue;
      const b=log[i+1]?.[0]??v.duration;
      gapFastMs+=1000*(Math.max(0,Math.min(start,b)-Math.max(1.5,a))+Math.max(0,b-Math.max(end,a)));
    }
    if(!activeMs||gapFastMs<1)throw Error('Missing fixture or inactive detector');
    return {activeMs,fastActiveMs,requestedFastMs,gapFastMs:Math.round(gapFastMs),log,requests};
  }finally{v.pause();v.remove();URL.revokeObjectURL(src)}
})()
