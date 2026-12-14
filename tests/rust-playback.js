// The extension APIs are local stubs. The compiled content script, audio graph,
// detector, media elements and WebAssembly runtime are real.
(async()=>{
 const wait=t=>new Promise(r=>setTimeout(r,t));
 const settings=structuredClone(defaults);
 // Even a stale profile, before its background worker has migrated, must open the listening panel.
 if(mode==='panel')settings.advancedMode=true;
 if(mode==='strong')Object.assign(settings,{silenceSpeedRaw:3.4,volumeThreshold:.01,marginAfter:.14,simpleSlider:100});
 function signal(){
   const listeners=new Set();
   return {addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn),
      hasListener:fn=>listeners.has(fn),emit:(...args)=>{for(const fn of listeners)fn(...args)}};
 }
 const event=signal(),_connect=signal(),fromContent=signal(),toContent=signal();
 const tab={id:1,status:'complete'};
 const messages=await (await fetch('/messages')).json();
 function connect(id,{name}){
   const fwd=signal(),rev=signal(),disconnect=signal();
   const make=(a,b)=>({name,onMessage:b,onDisconnect:disconnect,
     postMessage:value=>queueMicrotask(()=>a.emit(structuredClone(value))),disconnect:()=>disconnect.emit()});
   _connect.emit(make(rev,fwd));
   return make(fwd,rev);
 }
 const get=async keys=>keys==null?{...settings}:typeof keys==='string'?{[keys]:settings[keys]}:
   Array.isArray(keys)?Object.fromEntries(keys.map(k=>[k,settings[k]])):{...keys,...settings};
 const area={get:async keys=>structuredClone(await get(keys)),set:async values=>{
   const changed={};
   for(const [key,value] of Object.entries(structuredClone(values))){
     if(JSON.stringify(settings[key])===JSON.stringify(value))continue;
     changed[key]={oldValue:settings[key],newValue:value};
     settings[key]=value;
   }
   if(Object.keys(changed).length)queueMicrotask(()=>event.emit(structuredClone(changed),'local'));
 },onChanged:event};
 window.browser={storage:{local:area,sync:area,onChanged:event},runtime:{
    getURL:name=>new URL(name,location.origin).href,onConnect:_connect,onMessage:toContent,sendMessage:async msg=>fromContent.emit(msg,{tab,frameId:0}),
    getManifest:()=>({version:settings.__lastHandledUpdateToVersion})
 },i18n:{getMessage:s=>messages[s]?.message||s,getUILanguage:()=> 'en'}};
 window.popupApi={...window.browser,runtime:{...window.browser.runtime,onMessage:fromContent},
    tabs:{query:async()=>[tab],onUpdated:signal(),connect,sendMessage:async(id,msg)=>toContent.emit(msg)}};
 window.popupError=m=>errors.push(String(m));
 let compiles=0,clones=0,created=0;
 const engines=[],errors=[],timing=[];
 const realCompile=WebAssembly.compile.bind(WebAssembly);
 WebAssembly.compile=(bytes)=>{
   compiles++;
   if(mode==='blocked'||mode==='popupFallback'||mode==='panelFallback')return Promise.reject(new Error('Simulated disabled Wasm'));
   if(mode==='fault'||(mode==='panelFault'&&compiles>1))return realCompile(Uint8Array.of(0,97,115,109,1,0,0,0));
   return realCompile(bytes);
 };
 const voiceNodes=[],voiceMessages=[];
 const Base=window.AudioWorkletNode;
 window.AudioWorkletNode=class extends Base{
   constructor(ctx,name,options){
     if(options.processorOptions?.wasmModule){
       clones++;
       if(mode==='clone')throw new DOMException('Simulated clone rejection','DataCloneError');
     }
     super(ctx,name,options);
     if(name==='VoiceLevelProcessor'){
       voiceNodes.push(this);
       this.port.addEventListener('message',e=>voiceMessages.push(e.data));
     }
     if(name!=='SilenceDetectorProcessor')return;
     created++;
     this.onprocessorerror=()=>errors.push('processorerror');
     this.port.addEventListener('message',e=>{
       if(typeof e.data==='string'){engines.push(e.data)}
       if((mode==='voice'||mode==='voiceRestricted') && Array.isArray(e.data)){
          timing.push({fast:e.data[0],rate:ctx.sampleRate,baseMs:+(ctx.baseLatency*1000).toFixed(2),
            outputMs:+(ctx.outputLatency*1000).toFixed(2),deliveryMs:+((ctx.currentTime-e.data[1])*1000).toFixed(2)});
       }
     });
     this.port.postMessage('engine');
   }
 };
 await import('/content/main.js');
 await wait(100);
 const checks={};
 if(panel)return panel({settings,area,wait,engines,errors,voiceNodes,voiceMessages,compiled:()=>compiles});
 if(mode.startsWith('popup')){
   const bytes=new Uint8Array(44+8000*30).fill(128);
   const v=new DataView(bytes.buffer);
   for(const [n,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])bytes.set(new TextEncoder().encode(str),n);
   for(const [n,val] of [[4,bytes.length-8],[16,16],[20,65537],[24,8000],[28,8000],[32,524289],[40,bytes.length-44]])
     v.setUint32(n,val,true);
   const player=document.createElement('video');
   player.src=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
   document.body.append(player);
   await player.play();
   const start=performance.now();
   while(player.playbackRate<1.5&&performance.now()-start<5000)await wait(30);
   const frame=document.createElement('iframe');
   frame.width=420;frame.height=500;frame.src='/popup/popup.html';
   document.body.append(frame);
   const doc=()=>frame.contentDocument;
   const label=()=>doc()?.querySelector('.audio-engine');
   while((!label()||!doc()?.querySelector('canvas'))&&!errors.length&&performance.now()-start<8500)await wait(35);
   await wait(180);
   const text=label()?.textContent.trim();
   const expected=mode==='popupFallback'?'TypeScript':'Rust';
   const canvases=doc()?.querySelectorAll('canvas').length;
   const rect=label()?.getBoundingClientRect();
   const enabled=doc()?.querySelector('input[type=checkbox]')?.getBoundingClientRect();
   const aligned=rect?.width>0&&rect.left>=0&&enabled?.width>0&&rect.right<=frame.clientWidth;
   if(text!==expected||canvases!==1||!aligned||player.playbackRate<1.5||errors.length)
      throw Error('popup '+JSON.stringify({expected,text,canvases,rect,enabled,rate:player.playbackRate,errors,engines,body:doc()?.body.innerText.slice(0,200)}));
   checks.popup={text,canvases,aligned,rate:player.playbackRate,visibleWidth:rect.width};
   player.pause();frame.remove();URL.revokeObjectURL(player.src);player.remove();
 }else for(const [name,run] of Object.entries(fixtures)){
   const result=await run();
   checks[name]=result;
   if(Object.entries(result).some(([,v])=>v===false))throw Error(name+' failed '+JSON.stringify({result,engines,compiles,clones,errors}));
   await wait(100);
 }
 const desired=['blocked','clone','fault','popupFallback','voiceRestricted'].includes(mode)?'typescript':'rust';
 if(!created||!engines.length||engines.some(e=>e!==desired)||errors.length||compiles!==1)
    throw Error('Wrong backend '+JSON.stringify({engines,errors,created,compiles,clones}));
 if(mode==='strong'&&checks.overlap.rates[0]!==3.4)throw Error('Incorrect gap speed');
 return {compiles,clones,created,engines,errors,checks,...(timing.length?{timing}:{})};
})()
