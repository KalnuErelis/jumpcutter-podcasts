// Alternate nine quiet gaps with speech-like voiced onsets of different amplitudes.
// Rate-change times are media element readings, not acoustic latency measurements.
(async()=>{
  const rate=48000, gaps=[];
  let end=.91;
  for(let n=0;n<9;n++){
    const resume=end+1.05+n*.017;
    gaps.push([end,resume,[.08,.005,.0015][n%3]]);
    end=resume+.57+(n%4)*.045;
  }
  const pcm=new Uint8Array(44+Math.round(end*rate)*2),view=new DataView(pcm.buffer);
  for(const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])pcm.set(new TextEncoder().encode(tag),offset);
  for(const [offset,value] of [[4,pcm.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,pcm.length-44]])
    view.setUint32(offset,value,true);
  let k=0;
  for(let i=0;i<(pcm.length-44)/2;i++){
    const t=i/rate;
    if(k<gaps.length&&t>=gaps[k][1])k++;
    const gain=k===0?.08:gaps[k-1][2];
    if(k<gaps.length&&t>=gaps[k][0])continue;
    const envelope=.75+.25*Math.sin(t*31);
    view.setInt16(44+2*i,Math.round(32767*gain*envelope*Math.sin(t*2*Math.PI*181)),true);
  }
  const v=document.createElement('video'),log=[];
  const url=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
  v.src=url;document.body.append(v);
  v.addEventListener('ratechange',()=>log.push([v.currentTime,v.playbackRate]));
  try{
    await new Promise(resolve=>setTimeout(resolve,300));
    await v.play();const started=performance.now();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Timed out")),24000);
      v.onended=()=>{clearTimeout(timer);resolve()};
    });
    const elapsedMs=Math.round(performance.now()-started);
    const fast=log.filter(([,r])=>r>1.1);
    const starts=[],tails=[];
    for(const [a,b] of gaps){
      const idx=log.findIndex(([t,r])=>t>=a && t<b && r>1.1);
      if(idx<0 || !log[idx+1] || log[idx+1][1]>1.1)throw Error('Missing transition '+JSON.stringify(log));
      starts.push(Math.round(1000*(log[idx][0]-a)));
      tails.push(Math.round(1000*(log[idx+1][0]-b)));
    }
    if(fast.length!==gaps.length)throw Error('Spurious transitions '+JSON.stringify(log));
    return {elapsedMs, starts,tails};
  }finally{v.pause();v.remove();URL.revokeObjectURL(url)}
})()
