// Run only in a disposable Chrome extension profile opened by agent-browser on
// www.youtube.com/robots.txt. Exercise the real isolated content script and storage events.
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const session=process.argv[2];
const fault=process.argv[3]==='--fail-first';
assert(session?.startsWith('jc-h-'));
const host=new URL(execFileSync('agent-browser',['--session',session,'get','cdp-url'],{encoding:'utf8'})).host;
(async()=>{
  const targets=await (await fetch('http://'+host+'/json/list')).json();
  const page=targets.find(t=>t.type==='page' && t.url==='https://www.youtube.com/robots.txt');
  assert(page);
  const socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r=>socket.onopen=r);
  try{
    let id=0;
    const contexts=[],exceptions=[],requests=new Map();
    socket.onmessage=({data})=>{
      const msg=JSON.parse(data);
      if(msg.method==='Runtime.executionContextCreated')contexts.push(msg.params.context);
      if(msg.method==='Runtime.exceptionThrown'){
        const d=msg.params.exceptionDetails;
        exceptions.push(d.exception?.description??d.text);
      }
      if(msg.id){
        requests.get(msg.id)(msg.result);
        requests.delete(msg.id);
      }
    };
    function send(method,params){return new Promise(r=>{requests.set(++id,r);socket.send(JSON.stringify({id,method,params}))})}
    await send('Runtime.enable',{});
    const ctx=contexts.find(c=>c.name.includes('Jump Cutter'));assert(ctx);
    const r=await send('Runtime.evaluate',{contextId:ctx.id,expression:'('+exercise.toString()+')('+fault+')',awaitPromise:true,returnByValue:true,userGesture:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    console.log(JSON.stringify({...r.result.value,exceptions},null,2));
  }finally{socket.close()}
})();

async function exercise(fault){
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const until=async(p,label)=>{
    const start=performance.now();
    while(!p()){
      if(performance.now()-start>6000)throw Error('timed out '+label);
      await wait(15);
    }
  };
  if(document.querySelector('video'))throw Error('Use an empty test page');
  const storage=chrome.storage.local;
  const initial=await storage.get(['soundedSpeed','enabled','popupChartWidthPx','advancedMode']);
  const rate=48000;
  const pcm=new Uint8Array(44+rate*16*2),view=new DataView(pcm.buffer);
  for(const [offset,tag] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])pcm.set(new TextEncoder().encode(tag),offset);
  for(const [offset,value] of [[4,pcm.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,pcm.length-44]])
    view.setUint32(offset,value,true);
  for(let i=0;i<rate*16;i++)if(i<rate*7)
    view.setInt16(44+2*i,Math.round(3800*Math.sin(i/30)),true);
  const url=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
  const players=Array.from({length:3},()=>{const v=document.createElement('video');v.src=url;document.body.append(v);return v});
  const [a,b,c]=players;
  const proto=HTMLMediaElement.prototype;
  const previous={};
  let writes=0,loads=0;
  const module=Worklet.prototype.addModule;
  Worklet.prototype.addModule=function(...args){
    if(String(args[0]).includes('Processor.js'))loads++;
    if (fault && loads===1) return Promise.reject(Error('Simulated worklet load failure'));
    return module.apply(this,args);
  };
  for(const k of ['playbackRate','defaultPlaybackRate']){
    const orig=previous[k]=Object.getOwnPropertyDescriptor(proto,k);
    Object.defineProperty(proto,k,{...orig,set(value){writes++;orig.set.call(this,value)}});
  }
  try{
    await a.play();
    if (fault) {
      await until(()=>loads>0,'failed load');
      await wait(300);
      const nativeContinued=!a.paused && a.currentTime>0 && a.playbackRate===1;
      a.pause();await wait(100);
      await a.play();
      await until(()=>a.playbackRate>1,'retry on play');
      a.currentTime=9;
      await until(()=>a.playbackRate>2,'recovered detector');
      return {nativeContinued,recovered:a.playbackRate>2,loads};
    }
    await until(()=>a.playbackRate>1,'initial');
    await wait(180);writes=0;
    for(let i=1;i<=12;i++)await storage.set({popupChartWidthPx:400+i});
    await wait(350);
    const cosmeticWrites=writes;
    await storage.set({soundedSpeed:1.25});
    await until(()=>a.playbackRate===1.25,'setting');
    a.currentTime=8;
    await until(()=>a.playbackRate>2,'pause');
    const customFast=a.playbackRate;
    a.pause();await wait(100);
    const pauseAtSelected=a.playbackRate===1.25;
    a.currentTime=1;
    await b.play();await until(()=>b.playbackRate===1.25,'b');
    b.pause();
    for(let i=0;i<8;i++){
      const v=players[i%3];
      await v.play();await wait(18);v.pause();
    }
    await c.play();await wait(400);
    const handoffRates=players.map(v=>v.playbackRate);
    await storage.set({enabled:false});
    await wait(400);
    const offRates=players.map(v=>v.playbackRate);
    await storage.set({enabled:true});
    await until(()=>c.playbackRate===1.25,'restart');
    c.currentTime=9;
    await until(()=>c.playbackRate>2,'gap after restart');
    await storage.set({enabled:false});await wait(400);
    const finalRates=players.map(v=>v.playbackRate);
    return {cosmeticWrites,customFast,pauseAtSelected,handoffRates,offRates,finalRates,loads};
  }finally{
    for(const v of players){v.pause();v.remove()}
    for(const [k,d] of Object.entries(previous))Object.defineProperty(proto,k,d);
    Worklet.prototype.addModule=module;
    URL.revokeObjectURL(url);
    await storage.set(initial);
  }
}
