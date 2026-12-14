// Test the audible sum in real Web Audio, including an unexpected processor failure.
(async () => {
  const wasm = await WebAssembly.compile(await (await fetch('/voice.wasm')).arrayBuffer());
  const rate = 48000;
  async function render(channels, volume, fail) {
    const length = rate * 5;
    const ctx = new OfflineAudioContext(channels, length, rate);
    const buffer = ctx.createBuffer(channels, length, rate);
    for(let c=0;c<channels;c++){
      const channel=buffer.getChannelData(c);
      for(let i=0;i<length;i++){
        const amp = i<rate ? .14 : i<rate*3 ? .014 : i<rate*4 ? 0 : .10;
        channel[i]=volume * (c ? -.7 : 1) * amp * Math.sin(2*Math.PI*320*i/rate);
      }
      channel[rate*4]=volume*(c ? -.9 : 1);
    }
    const source = ctx.createBufferSource();
    source.buffer=buffer;
    source.connect(ctx.destination);
    await ctx.audioWorklet.addModule(fail?'/failure.js':'/content/VoiceLevelProcessor.js');
    const node=new AudioWorkletNode(ctx,'VoiceLevelProcessor',{processorOptions:{module:wasm,volume}});
    let failed=false;
    node.onprocessorerror=()=>{failed=true};
    source.connect(node);
    node.connect(ctx.destination);
    source.start();
    const out=await ctx.startRendering();
    if(fail&&!failed) await new Promise(r=>setTimeout(r,50));
    if(failed!==fail)throw Error('wrong error state '+failed);
    const windows=[[.5,.95],[2.5,2.95],[3.25,3.8],[4.5,4.95]];
    const stats=[];
    let peak=0,dryError=0;
    for(let c=0;c<channels;++c){
      const a=buffer.getChannelData(c),b=out.getChannelData(c);
      for(let i=0;i<b.length;i++){
        if(!Number.isFinite(b[i]))throw Error('non-finite sample');
        peak=Math.max(peak,Math.abs(b[i]));
        if(fail&&i>=rate*2)dryError=Math.max(dryError,Math.abs(b[i]-a[i]));
      }
      const levels=windows.map(([start,end])=>{
        let before=0,after=0;
        for(let i=Math.round(start*rate);i<Math.round(end*rate);i++){
          before+=a[i]**2;after+=b[i]**2;
        }
        if(!before&&after)throw Error('silence changed');
        return before? +(10*Math.log10(after/before)).toFixed(3) : 0;
      });
      if(volume&&!fail&&(levels[1]<3||Math.abs(levels[0])>3))throw Error('bad gain '+levels);
      stats.push(levels);
    }
    if(fail&&dryError!==0)throw Error('lost original audio '+dryError);
    if(!fail&&peak>volume*.96001)throw Error('ceiling '+peak);
    if(channels===2&&stats[0][1]!==stats[1][1])throw Error('stereo mismatch');
    return {channels,volume,fail,failed,peak,dryError,dB:stats};
  }
  const tests=[];
  for(const [channels,volume,fail] of [[1,1,false],[2,1,false],[2,.15,false],[2,0,false],[2,1,true]]){
    tests.push(await render(channels,volume,fail));
  }
  if(Math.abs(tests[1].dB[0][1]-tests[2].dB[0][1])>.01)throw Error('level depends on player gain');
  return tests;
})()
