// Serve v2 and v3 worklet files from /2 and /3 on a loopback origin.
// Each graph passes identical stereo to the destination. The detector is a side chain.
(async () => {
  const rate=48000, loops=30, results=[];
  const data=new AudioBuffer({numberOfChannels:2,length:rate*4,sampleRate:rate});
  for(let c=0;c<2;c++){
    const a=data.getChannelData(c);
    for(let i=0;i<a.length;i++){
      const t=i/rate, gain=t<1.6?.06:t<2.55?0:t<3.35?.006:0;
      a[i]=gain*Math.sin(2*Math.PI*(c?220:320)*t);
    }
  }
  for(let n=-1;n<9;n++)for(const ver of (n%2===0?[2,3,0]:[3,2,0])){
    const ctx=new OfflineAudioContext(2,loops*data.length,rate);
    const src=ctx.createBufferSource();
    src.buffer=data; src.loop=true;
    src.connect(ctx.destination);
    const events=[];
    let detect, meter, analyzer;
    if(ver){
      const params={volumeThreshold:.002,durationThreshold:.38,adaptive:true};
      const module=name=>ctx.audioWorklet.addModule('/'+ver+'/'+name+'.js');
      await module('SilenceDetectorProcessor');
      if(ver===2){
        await module('VolumeFilterProcessor');
        meter=new AudioWorkletNode(ctx,'VolumeFilter',{outputChannelCount:[1],parameterData:{smoothingWindowLength:.03}});
        detect=new AudioWorkletNode(ctx,'SilenceDetectorProcessor',{numberOfOutputs:0,parameterData:{...params,adaptive:1}});
        analyzer=ctx.createAnalyser();
        analyzer.fftSize=32;
        src.connect(meter);meter.connect(detect);meter.connect(analyzer);
      }else{
        detect=new AudioWorkletNode(ctx,'SilenceDetectorProcessor',{numberOfOutputs:0,
          processorOptions:{...params,smoothingWindowLength:.03}});
        src.connect(detect);
      }
      detect.port.onmessage=e=>events.push(e.data);
    }
    src.start();
    const start=performance.now();
    const out=await ctx.startRendering();
    const elapsed=performance.now()-start;
    const count=ver?loops*4-1:0;
    for(let tries=0;events.length<count && tries<50;++tries)await new Promise(r=>setTimeout(r,10));
    for(let c=0;c<2;c++){
      const a=out.getChannelData(c),source=data.getChannelData(c);
      if(a.length!==source.length*loops)throw Error('wrong length');
      for(let i=0;i<a.length;i+=257)if(a[i]!==source[i%source.length])throw Error('altered output at '+i);
    }
    if(events.length!==count||events.some(([event,time],i)=>
       event!==1-i%2||Math.abs(time-4*Math.floor(i/4)-[2.01,2.55,3.76,4][i%4])>.015))
      throw Error('failed v'+ver+' cycles '+n+' events '+events.length+' '+JSON.stringify(events.slice(0,6)));
    if(n>=0)results.push({ver,n,ms:+elapsed.toFixed(2),events:events.length});
    detect?.port.close(); meter?.port.close();
  }
  return results;
})()
