// Node 24, standalone chrome-headless-shell only. No desktop browser or signed-in profile.
// Usage: HEADLESS_SHELL=/path/to/chrome-headless-shell node tests/headless.cjs playback|graph v3-dir v4-dir
const {createServer}=require('node:http');
const {spawn}=require('node:child_process');
const {readFileSync, readdirSync, realpathSync, mkdtempSync, rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {basename,join}=require('node:path');
const assert=require('node:assert/strict');
const [mode,old,trial]=process.argv.slice(2);
assert(['playback','graph','blocked','clone','strong','fault','popup','popupFallback','voice','voiceRestricted'].includes(mode));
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
add('/popup/main.js',join(trial,'popup/main.js'));
add('/popup/popup.css',join(trial,'popup/popup.css'),'text/css');
add('/messages',join(trial,'_locales/en/messages.json'),'application/json');
const popup=readFileSync(join(trial,'popup/popup.html'),'utf8').replace('<head>',
  '<head><script>window.browser=parent.popupApi;window.onerror=m=>parent.popupError(m);window.onunhandledrejection=e=>parent.popupError(String(e.reason))</script>');
files.set('/popup/popup.html',['text/html',popup]);
const isVoice=mode==='voice'||mode==='voiceRestricted';
const test=name=>{
  const code=readFileSync(join(__dirname,name+'.js'),'utf8').trim();
  if(name!=='noisySpeech')return code;
  const pcm=readFileSync(process.env.QUIET_B64,'utf8').trim();
  assert(/^[a-zA-Z0-9+/]+=*$/.test(pcm)&&pcm.length>0);
  return code.replace('AUDIO_BASE64',pcm);
};
const fixtures=isVoice?['noisySpeech']:mode==='playback'?['podcast','remute','overlap','switch','lowVolume','unmute']:['overlap'];
const body="<meta charset=utf-8><title>Local offline audio test</title><body>";
const script=`
const mode=${JSON.stringify(mode)};
const send=(path,payload)=>fetch(path,{method:"POST",body:JSON.stringify(payload)});
window.onerror=(m)=>send('/error',m);
window.onunhandledrejection=e=>send('/error',String(e.reason?.stack || e.reason));
const fixtures={${fixtures.map(k=>k+':async()=>('+test(k)+'\n)').join(',')}};
Promise.resolve(${test(mode==='graph'?'rust-graph':'rust-playback')}).then(result=>send("/done",{agent:navigator.userAgent,mode,result})).catch(e=>send('/error',String(e.stack || e)));
`;
if(isVoice){
 // Exercise the real Wasm permission and denial paths without overriding compile results.
 files.set('/check.js',['text/javascript',script]);
 files.set('/', ['text/html',body+'<script src="/check.js"></script></body>']);
}else files.set('/', ['text/html',body+'<script>'+script+'</script></body>']);
const profile=mkdtempSync(join(tmpdir(),'podcast-audio-test-'));
let engine,done=false;
const timeout=setTimeout(()=>end(1,'Timed out waiting for the offline audio test'),180000);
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
const server=createServer((req,res)=>{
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
 engine=spawn(binary,['--mute-audio','--no-first-run','--disable-gpu','--disable-background-networking',
   '--autoplay-policy=no-user-gesture-required','--user-data-dir='+profile,'http://127.0.0.1:'+server.address().port+'/'],
   {stdio:['ignore','ignore','pipe']});
 engine.stderr.on('data',d=>{if(/CONSOLE|FATAL|error/i.test(String(d)))process.stderr.write(d)});
 engine.on('error',e=>end(1,e.message));
 engine.on('close',(c,s)=>{
   if(!done)end(1,'shell stopped '+[c,s]);
   rmSync(profile,{recursive:true,force:true,maxRetries:3});
 });
});
