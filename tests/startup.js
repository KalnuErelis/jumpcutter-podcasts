// Watch both clocks when replacing a previously active playback element.
// Compare real-time scheduling with the time actually delivered to the detector.
(async()=>{
 const wait=t=>new Promise(r=>setTimeout(r,t));
 const pcm=new Uint8Array(44+18*8000).fill(128),view=new DataView(pcm.buffer);
 for(const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])pcm.set(new TextEncoder().encode(tag),offset);
 for(const [offset,value] of [[4,pcm.length-8],[16,16],[20,65537],[24,8000],[28,8000],[32,524289],[40,pcm.length-44]])view.setUint32(offset,value,true);
 const url=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
 const results=[];
 let current;
 const Worklet=window.AudioWorkletNode;
 window.AudioWorkletNode=class extends Worklet{
   constructor(ctx,name,options){
     super(ctx,name,options);
     if(name!=='SilenceDetectorProcessor')return;
     const start=performance.now();
     const trace=current;
     const origin=ctx.currentTime;
     trace.state=ctx.state;
     trace.getAudio=()=>+(ctx.currentTime-origin).toFixed(3);
     trace.setupMs=Math.round(start-trace.start);
     this.port.addEventListener('message',e=>{
       if(Array.isArray(e.data)&&e.data[0]===1){
         trace.messageMs=Math.round(performance.now()-start);
         trace.observerDelta=+(e.data[3]-origin).toFixed(3);
         trace.audioToSignal=+(e.data[1]-e.data[3]).toFixed(5);
       }
     });
   }
 };
 for(let i=0;i<8;i++){
   const player=document.createElement('video');player.src=url;
   const start=performance.now();
   current={start};
   document.body.append(player);
   await player.play();
   const wall=performance.now();
   current.playMs=Math.round(wall-start);
   while(player.playbackRate<1.5&&performance.now()-wall<5000){
     if(!current.atOneSecond&&performance.now()-wall>=1000)current.atOneSecond=[+player.currentTime.toFixed(3),current.getAudio?.()];
     await wait(12);
   }
   current.wallMs=Math.round(performance.now()-wall);
   current.media=+player.currentTime.toFixed(3);
   current.audio=current.getAudio?.();
   delete current.start;
   if(player.playbackRate<1.5)throw Error('failed activation '+JSON.stringify(current));
   if(!Number.isFinite(current.audioToSignal) || Math.abs(current.audioToSignal-.38)>.02)
     throw Error('wrong audio clock '+JSON.stringify(current));
   results.push(current);
   player.pause();player.remove();
   await wait(130);
 }
 URL.revokeObjectURL(url);
 return {results};
})()
