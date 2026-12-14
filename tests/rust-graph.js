// Test the production AudioWorklet processors, with a direct stereo connection
// and an independent analysis branch. Each production run renders 120 seconds.
(async()=>{
 const rate=48000,loops=30,results=[];
 const bytes=await (await fetch('/detector.wasm')).arrayBuffer();
 const beforeCompile=performance.now();
 const module=await WebAssembly.compile(bytes);
 const firstCompileMs=performance.now()-beforeCompile;
 const buf=new AudioBuffer({numberOfChannels:2,length:rate*4,sampleRate:rate});
 for(let c=0;c<2;++c){
   const samples=buf.getChannelData(c);
   for(let j=0;j<samples.length;j++){
     const t=j/rate, gain=t<1.6?.06:t<2.55?0:t<3.35?.006:0;
     samples[j]=gain*Math.sin(2*Math.PI*(c?220:320)*t);
   }
 }
 let reference;
 async function render(i,n){
   const ctx=new OfflineAudioContext(2,buf.length*loops,rate),src=ctx.createBufferSource(),events=[];
   src.buffer=buf;src.loop=true;src.connect(ctx.destination);
   let node,failed=false,backend;
   const prepare=performance.now();
   if(i){
     const path=i===1?'v3':'v4';
     await ctx.audioWorklet.addModule('/'+path+'/detector.js');
     const processorOptions={volumeThreshold:.002,durationThreshold:.38,adaptive:true,smoothingWindowLength:.03};
     if(i===2)processorOptions.wasmModule=module;
     node=new AudioWorkletNode(ctx,'SilenceDetectorProcessor',{numberOfOutputs:0,processorOptions});
     node.onprocessorerror=()=>{failed=true};
     let ready;
     const handshake=new Promise(resolve=>ready=resolve);
     node.port.onmessage=e=>{
       if(Array.isArray(e.data))events.push(e.data);
       else {
         if(typeof e.data==='string')backend=e.data;
         ready();
       }
     };
     // Wait for one response outside timing on every detector, including v3.
     node.port.postMessage(i===1?'level':'engine');
     let timer;
     await Promise.race([handshake,new Promise((_,reject)=>{
       timer=setTimeout(()=>reject(Error('Worklet failed to initialize')),3000);
     })]);
     clearTimeout(timer);
     src.connect(node);
   }
   const setupMs=performance.now()-prepare;
   src.start();
   const t=performance.now();
   const audio=await ctx.startRendering();
   const elapsed=performance.now()-t;
   const count=i?loops*4-1:0;
   for(let q=0;q<100&&events.length<count&&!failed;q++)await new Promise(r=>setTimeout(r,5));
   if(failed||events.length!==count||events.some(([event,time],k)=>
     event!==1-k%2||Math.abs(time-4*Math.floor(k/4)-[2.01,2.55,3.76,4][k%4])>.015))
      throw Error('detector failure '+JSON.stringify({n,i,failed,count:events.length}));
   if(i>1&&backend!==(i===2?'rust':'typescript'))throw Error('wrong backend '+JSON.stringify({i,n,backend,setupMs,elapsed,events:events.length}));
   if(i){
     const log=JSON.stringify(events);
     if(reference&&log!==reference)throw Error('timing mismatch');
     reference=log;
   }
   for(let c=0;c<2;++c){
     const a=audio.getChannelData(c),s=buf.getChannelData(c);
     if(a.length!==s.length*loops)throw Error('length mismatch');
     const stride=n<=0?1:257;
     for(let j=0;j<a.length;j+=stride)if(a[j]!==s[j%s.length])throw Error('audio mismatch');
   }
   if(n>=0)results.push({i,n,ms:+elapsed.toFixed(3),setupMs:+setupMs.toFixed(3),events:events.length,backend});
   node?.port.close();
   node?.disconnect();
   src.disconnect();
 }
 // Counterbalance the order of the v3 and Rust pair on every round.
 // Place the direct connection and the fallback before and after the pair in turn.
 for(let n=-1;n<16;n++){
   const schedule=[[0,1,2,3],[3,2,1,0],[1,2,0,3],[2,1,3,0]][(n+4)%4];
   for(const i of schedule)await render(i,n);
 }
 return {firstCompileMs,versions:['direct','v3','v4 Rust','v4 fallback'],runs:results};
})()
