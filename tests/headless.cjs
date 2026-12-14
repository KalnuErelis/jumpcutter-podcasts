// Node 24, standalone chrome-headless-shell only. No desktop browser or signed-in profile.
// Usage: HEADLESS_SHELL=/path/to/chrome-headless-shell node tests/headless.cjs playback previous-build current-build
const {createServer}=require('node:http');
const {spawn}=require('node:child_process');
const {readFileSync, readdirSync, realpathSync, mkdtempSync, rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {basename,join}=require('node:path');
const assert=require('node:assert/strict');
const [mode,old,trial]=process.argv.slice(2);
assert(['options','playback','startup','graph','voiceGraph','listening','panel','panelTimer','panelFallback','panelFault','panelIdle','blocked','clone','strong','fault','popup','popupFallback','voice','voiceRestricted'].includes(mode));
const binary=realpathSync(process.env.HEADLESS_SHELL);
assert.equal(basename(binary),'chrome-headless-shell');
assert(!binary.includes('.app/'));
const files=new Map();
const add=(url,file,type='text/javascript')=>files.set(url,[type,readFileSync(file)]);
for(const [prefix,root] of [['v3',old],['v4',trial]]){
 add('/'+prefix+'/detector.js',join(root,'content/SilenceDetectorProcessor.js'));
}
for(const dir of ['chunks','content']){
 for(const file of readdirSync(join(trial,dir)).filter(p=>p.endsWith('.js'))){
   add('/'+dir+'/'+file,join(trial,dir,file));
 }
}
add('/detector.wasm',join(__dirname,'../rust/detector.wasm'),'application/wasm');
if(mode==='startup'){
  // Keep the first three event fields intact. Capture the worklet's real
  // start/reset frame, since currentTime on the main thread may already
  // have advanced by the time the AudioWorkletNode constructor returns.
  const key='/content/SilenceDetectorProcessor.js';
  const clockProbe=`const registerOriginal=globalThis.registerProcessor.bind(globalThis);
    globalThis.registerProcessor=(name,Processor)=>registerOriginal(name,class extends Processor{
      constructor(options){
        super(options);
        let start=currentFrame;
        this.port.addEventListener('message',({data})=>{if(typeof data==='number')start=currentFrame;});
        const send=this.port.postMessage.bind(this.port);
        this.port.postMessage=(data,...args)=>{
          if(Array.isArray(data))data.push(start/sampleRate);
          return send(data,...args);
        };
      }
    });
  `;
  files.set(key,['text/javascript',clockProbe+files.get(key)[1].toString()]);
}
if(mode==='voiceGraph'){
  add('/voice.wasm',join(__dirname,'../rust/voice.wasm'),'application/wasm');
  // Simulate an uncaught processor bug after the leveler starts working.
  const source=files.get('/content/VoiceLevelProcessor.js')[1].toString();
  const inject=`const register=globalThis.registerProcessor.bind(globalThis);
    globalThis.registerProcessor=(name,Processor)=>register(name,class extends Processor{
      process(...args){
        if(currentFrame>=sampleRate*1.75)throw Error('intentional voice processor failure');
        return super.process(...args);
      }
    });`;
  files.set('/failure.js',['text/javascript',inject+source]);
}
add('/popup/main.js',join(trial,'popup/main.js'));
add('/popup/popup.css',join(trial,'popup/popup.css'),'text/css');
add('/messages',join(trial,'_locales/en/messages.json'),'application/json');
const popup=readFileSync(join(trial,'popup/popup.html'),'utf8').replace('<head>',
  '<head><script>window.browser=parent.popupApi;window.onerror=m=>parent.popupError(m);window.onunhandledrejection=e=>parent.popupError(String(e.reason))</script>');
files.set('/popup/popup.html',['text/html',popup]);
const {execFileSync}=require('node:child_process');
// Use the packaged background worker's defaults, including hotkeys and speed steps.
const defaults=JSON.parse(execFileSync(process.execPath,[join(__dirname,'update.cjs'),'--defaults',trial]));
if(mode==='options'){
  add('/options/main.js',join(trial,'options/main.js'));
  add('/icons/podcast-64.png',join(trial,'icons/podcast-64.png'),'image/png');
  add('/agplv3-with-text-162x68.png',join(trial,'agplv3-with-text-162x68.png'),'image/png');
}
const isVoice=mode==='voice'||mode==='voiceRestricted';
const test=name=>{
  const code=readFileSync(join(__dirname,name+'.js'),'utf8').trim();
  if(name!=='noisySpeech')return code;
  const pcm=readFileSync(process.env.QUIET_B64,'utf8').trim();
  assert(/^[a-zA-Z0-9+/]+=*$/.test(pcm)&&pcm.length>0);
  return code.replace('AUDIO_BASE64',pcm);
};
const fixtures=mode==='startup'?['startup']:isVoice?['noisySpeech']:mode==='playback'?['podcast','remute','overlap','switch','lowVolume','unmute']:['overlap'];
const body="<meta charset=utf-8><title>Local offline audio test</title><body>";
const isPanel=mode.startsWith('panel');
let fixture;
if(mode==='listening'){
  const output=process.env.LISTEN_DIR;
  const {make,save}=require('./listening-fixture.cjs');
  const {data,details}=make(process.env.VOICE_FOLDER,output);
  fixture=(bytes,rate)=>({...details,...save(bytes,output,rate)});
  files.set('/test.wav',['audio/wav',data]);
  files.set('/record.js',['text/javascript',`
    class Tap extends AudioWorkletProcessor {
      process(inputs){
        const mono=inputs[0]?.[0];
        if(mono)this.port.postMessage(mono);
        return true;
      }
    }
    registerProcessor('FixtureOutput',Tap);
  `]);
}
const screenshots=process.env.SCREENSHOTS;
const script=`
const defaults=${JSON.stringify(defaults)};
const screenshots=${!!screenshots};
const panel=${isPanel?test('podcast-panel'):mode==='listening'?test('listening-output'):'null'};
const mode=${JSON.stringify(mode)};
const send=(path,payload)=>fetch(path,{method:"POST",body:JSON.stringify(payload)});
window.onerror=(m)=>send('/error',m);
window.onunhandledrejection=e=>send('/error',String(e.reason?.stack || e.reason));
const fixtures={${fixtures.map(k=>k+':async()=>('+test(k)+'\n)').join(',')}};
Promise.resolve(${test(mode==='options'?'options':mode==='graph'?'rust-graph':mode==='voiceGraph'?'voice-graph':'rust-playback')}).then(result=>send("/done",{agent:navigator.userAgent,mode,result})).catch(e=>send('/error',String(e.stack || e)));
`;
if(isVoice){
 // Exercise the real Wasm permission and denial paths without overriding compile results.
 files.set('/check.js',['text/javascript',script]);
 files.set('/', ['text/html',body+'<script src="/check.js"></script></body>']);
}else files.set('/', ['text/html',body+'<script>'+script+'</script></body>']);
const profile=mkdtempSync(join(tmpdir(),'podcast-audio-test-'));
let engine,done=false,capture;
const timeout=setTimeout(()=>end(1,'Timed out waiting for the offline audio test'),mode==='panelTimer'?480000:180000);
function end(code,message){
 if(done)return;
 done=true;
 if(message)console.error(message);
 clearTimeout(timeout);
 server.close();
 server.closeAllConnections();
 engine?.kill('SIGTERM');
 process.exitCode=code;
}
const server=createServer(async (req,res)=>{
 if(req.method==='POST'&&fixture&&req.url.startsWith('/audio?')){
   const rate=Number(new URL(req.url,'http://127.0.0.1').searchParams.get('rate'));
   const pieces=[];
   for await (const part of req)pieces.push(part);
   const result=fixture(Buffer.concat(pieces),rate);
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));
   return;
 }
 if(req.method==='POST' && req.url.startsWith('/capture?') && capture){
   const q=new URL(req.url,'http://127.0.0.1').searchParams;
   try{
     await capture(q.get('name'),Number(q.get('width')),Number(q.get('height')),q.get('theme'));
     res.writeHead(204);res.end();
   }catch(e){end(1,e.stack)}
   return;
 }
 if(req.method==='POST' && ['/done','/error'].includes(req.url)){
   let s='';req.on('data',d=>s+=d);req.on('end',()=>{
     res.writeHead(204);res.end();
     if(req.url==='/error')end(1,s);
     else{console.log(s);end(0)}
   });
   return;
 }
 const file=files.get(req.url);
 if(!file){res.writeHead(404);res.end();return}
 if(isVoice&&req.url==='/')res.setHeader('Content-Security-Policy',
   "script-src 'self'"+(mode==='voice'?" 'wasm-unsafe-eval'":"")+"; object-src 'none'");
 res.writeHead(200,{'Content-Type':file[0],'Cache-Control':'no-store'});
 res.end(file[1]);
});
server.listen(0,'127.0.0.1',()=>{
 engine=spawn(binary,[...(screenshots?['--remote-debugging-pipe']:[]),'--mute-audio','--no-first-run','--disable-gpu','--disable-background-networking',
   '--autoplay-policy=no-user-gesture-required','--user-data-dir='+profile,'http://127.0.0.1:'+server.address().port+'/'],
   {stdio:['ignore','ignore','pipe',...(screenshots?['pipe','pipe']:[])]});
 if(screenshots)capture=require('./capture.cjs')(engine,screenshots);
 engine.stderr.on('data',d=>{if(/CONSOLE|FATAL|error/i.test(String(d)))process.stderr.write(d)});
 engine.on('error',e=>end(1,e.message));
 engine.on('close',(c,s)=>{
   if(!done)end(1,'shell stopped '+[c,s]);
   rmSync(profile,{recursive:true,force:true,maxRetries:3});
 });
});
