// Serve v1 and v2 production worklet bundles from /1 and /2 on a loopback server.
// Run this script in the page. Timing includes Web Audio rendering, excluding setup.
(async()=>{
  const rate=48000, loops=30, results=[];
  const data=new AudioBuffer({numberOfChannels:2,length:rate*4,sampleRate:rate});
  for(let c=0;c<2;c++){
    const a=data.getChannelData(c);
    for(let i=0;i<a.length;i++){
      const t=i/rate, gain=t<1.6?.06:t<2.55?0:t<3.35?.006:0;
      a[i]=gain*Math.sin(2*Math.PI*(c?220:320)*t);
    }
  }
  for(let n=-1;n<7;n++)for(const ver of [1,2]){
    const ctx=new OfflineAudioContext(1,loops*data.length,rate);
    for(const name of ['VolumeFilterProcessor','SilenceDetectorProcessor'])
      await ctx.audioWorklet.addModule('/'+ver+'/'+name+'.js');
    const src=ctx.createBufferSource();
    src.buffer=data; src.loop=true;
    const volume=new AudioWorkletNode(ctx,'VolumeFilter',{outputChannelCount:[1],parameterData:{smoothingWindowLength:.03}});
    const detect=new AudioWorkletNode(ctx,'SilenceDetectorProcessor',{numberOfOutputs:0,
      parameterData:{volumeThreshold:.002,durationThreshold:.38,...ver===2?{adaptive:1}:{}}});
    const events=[];
    detect.port.onmessage=e=>events.push(e.data);
    src.connect(volume);volume.connect(detect);volume.connect(ctx.destination);
    src.start();
    const start=performance.now();
    const out=await ctx.startRendering();
    const elapsed=performance.now()-start;
    await new Promise(resolve=>setTimeout(resolve,30));
    const a=out.getChannelData(0);
    if(events.length!==loops*4-1||a[rate]<.04||a[2.2*rate]>.001||
       events.some(([event,time],i)=>event!==1-i%2||Math.abs(time-4*Math.floor(i/4)-[2.01,2.55,3.76,4][i%4])>.015))
      throw Error('failed v'+ver+' cycles '+n+' events '+events.length+' sample '+a[rate]);
    if(n>=0)results.push({ver,n,ms:+elapsed.toFixed(2),events:events.length});
    detect.port.close();
  }
  return results;
})()
