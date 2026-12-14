// The watch page below is synthetic. The popup, audio engine and media transport use packaged code.
(async ({settings,area,wait,engines,errors,voiceNodes,voiceMessages,compiled})=>{
  const playback=[];
  const assert=(test,why)=>{if(!test)throw Error(why+' '+JSON.stringify(errors))};
  const until=async(test,why)=>{
    const start=performance.now();
    while(!test()){
      if(errors.length||performance.now()-start>5000)throw Error(why+' '+JSON.stringify({errors,engines,voiceMessages,playback,body:doc()?.body?.innerText?.slice(0,350)}));
      await wait(35);
    }
  };
  document.body.style.margin=0;
  history.replaceState(null,'','/watch?v=episode-one');
  const watch=document.createElement('ytd-watch-flexy');
  watch.setAttribute('video-id','episode-one');
  watch.innerHTML='<div id="movie_player"><video></video></div><ytd-watch-metadata><div id="owner"><div id="channel-name"><a href="/@openair">Open Air Radio</a></div></div></ytd-watch-metadata>';
  document.body.append(watch);
  const el=watch.querySelector('video');
  for(const name of ['playing','pause','ended','error','emptied','waiting','ratechange']){
    el.addEventListener(name,()=>playback.push([name,+el.currentTime.toFixed(3),el.playbackRate]));
  }
  const pause=el.pause.bind(el);
  el.pause=()=>{playback.push(['pause call',new Error().stack.split('\n').slice(1,4)]);return pause();};
  const rate=24000,n=rate*105,pcm=new Uint8Array(44+2*n),view=new DataView(pcm.buffer);
  for(const [p,t] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])pcm.set(new TextEncoder().encode(t),p);
  for(const [p,v] of [[4,pcm.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,pcm.length-44]])view.setUint32(p,v,true);
  for(let i=0;i<n;++i){
    const t=i/rate,signal=Math.sin(2*Math.PI*320*t);
    const gain=t<3.6||(t>=70&&t<91)?0:.018+.141*Math.pow(.5+.5*Math.cos(t*10),3)*(.5+.5*Math.cos(t*21));
    view.setInt16(44+2*i,Math.round(32767*gain*signal),true);
  }
  if(mode!=='panelIdle'){
    el.src=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
    await el.play();
  }
  let optionsOpened=0;
  window.popupApi.runtime.openOptionsPage=async()=>{optionsOpened++;};
  const frame=document.createElement('iframe');
  frame.width=376;frame.height=700;frame.style='border:0;position:fixed;top:0;left:0;z-index:10;';
  frame.src='/popup/popup.html';
  document.body.append(frame);
  const doc=()=>frame.contentDocument;
  const q=sel=>doc()?.querySelector(sel);
  const click=sel=>{assert(q(sel)&&!q(sel).disabled,'no interactive control '+sel);q(sel).click()};
  const size=()=>({width:q('main').offsetWidth,height:q('main').offsetHeight});
  const shot=async(name,theme='light')=>{
    if(!screenshots)return;
    const {width,height}=size();
    const params=new URLSearchParams({width,height,theme,name});
    const result=await fetch('/capture?'+params,{method:'POST'});
    assert(result.ok,'screenshot failed');
  };
  await until(()=>q('.podcasts'),'missing popup');
  const checks={};
  const timer=value=>{
    const timer=q('#sleep');
    timer.value=String(value);
    timer.dispatchEvent(new Event('change',{bubbles:true}));
  };
  if(mode==='panelTimer'){
    await until(()=>q('#sleep')&&!q('#sleep').disabled,'sleep timer disabled');
    el.loop=true;
    const began=performance.now(), date=Date.now();
    const recorded=[];
    const originalPause=el.pause.bind(el);
    el.pause=()=>{recorded.push(new Error().stack.split('\n').slice(0,4));return originalPause()};
    document.addEventListener('visibilitychange',()=>recorded.push([performance.now()-began,document.visibilityState]));
    timer(5);
    await until(()=>q('.sleep.counting'),'timer not armed');
    const armedInMs=Math.round(performance.now()-began);
    const label=q('.sleep').firstChild?.textContent || q('.sleep').innerText;
    frame.remove();
    const pausedAt=await new Promise(resolve=>el.addEventListener('pause',()=>resolve(performance.now()),{once:true}));
    const elapsedMs=Math.round(pausedAt-began);
    assert(el.paused&&elapsedMs>=300000&&elapsedMs<310000,'actual timer duration '+JSON.stringify({elapsedMs,position:el.currentTime,ended:el.ended,rate:el.playbackRate,label,ready:el.readyState,network:el.networkState,duration:el.duration,elapsedWall:Date.now()-date,recorded,hidden:document.hidden}));
    assert(!document.querySelector('iframe'),'test popup still open');
    return {durationMinutes:5,armedInMs,elapsedMs,paused:el.paused,popupClosed:true,errors};
  }
  if(mode==='panelIdle'){
    await until(()=>q('.notice').textContent.includes('Play a video'),'idle text');
    assert(q('.play').disabled&&!q('#remember')&&!compiled(),'idle activity');
    await shot('idle');
    click('#master');
    await until(()=>!settings.enabled,'disable while idle');
    await shot('off','dark');
    return {idle:true,disabled:true,compiles:compiled(),errors};
  }
  await until(()=>q('#remember')&&q('.audio-engine')?.textContent.trim()===(mode==='panelFallback'?'TypeScript':'Rust'),'engine and channel');
  assert(q('#remember').textContent.includes('Open Air Radio'),'wrong channel');
  assert(compiled()===1&&!voiceNodes.length,'leveler cost when off');
  checks.initial=size();
  assert(size().height<=600&&size().width===376&&!doc().documentElement.scrollLeft&&doc().body.scrollWidth===376,'popup overflow '+JSON.stringify(size()));
  await until(()=>el.playbackRate>2,'long pause did not compress');
  click('#shorten');
  await until(()=>!settings.shortenPauses&&el.playbackRate===1&&!q('#amount'),'return to exact 1x');
  await wait(155);
  assert(el.playbackRate===1,'old event after disable');
  click('#shorten');
  await until(()=>settings.shortenPauses&&q('#amount'),'enable shortening');
  const amount=q('#amount');
  amount.value='75';amount.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>settings.simpleSlider===75&&settings.marginAfter===.23,'adjust pause duration');
  amount.value='33';amount.dispatchEvent(new Event('input',{bubbles:true}));
  await until(()=>settings.simpleSlider===33&&settings.marginAfter===.38,'restore pause duration');
  checks.pauses=true;
  click('#level');
  if(mode==='panelFallback'||mode==='panelFault'){
    await until(()=>doc().body.innerText.includes('Unavailable'),'missing failure notice');
    await until(()=>el.currentTime>4,'failed to advance during unavailability');
    const t=el.currentTime;
    await wait(230);
    assert(el.currentTime>t+.1&&el.playbackRate<=1.01,'playback lost after processor failure');
    await shot('unavailable','dark');
    return {fallback:true,speechRate:el.playbackRate,voiceNodes:voiceNodes.length,engines,errors};
  }
  await until(()=>voiceMessages.includes('ready'),'voice did not initialize');
  await until(()=>el.currentTime>4,'start speech');
  click('#remember');
  await until(()=>settings.channelPresets['@openair']?.levelVoices,'save channel');
  click('.speeds button:nth-child(3)');
  await until(()=>el.playbackRate===1.25,'apply channel speed');
  assert(settings.soundedSpeed===1,'channel changed default speech speed');
  click('#rewind');
  await until(()=>settings.channelPresets['@openair']?.rewindOnResume,'remember rewind');
  await wait(2850);
  checks.leveling={compiles:compiled(),voiceNodes:voiceNodes.length,ready:voiceMessages.length};
  assert(compiled()===2&&voiceNodes.length===1,'unnecessary compilation');
  checks.playing=size();
  await shot('playing');await shot('playing-dark','dark');
  click('.stepper button:last-child');
  await until(()=>el.playbackRate===1.3,'speed step up');
  click('.stepper button:first-child');
  await until(()=>el.playbackRate===1.25,'speed step down');
  click('.play');
  await until(()=>el.paused&&q('.play').getAttribute('aria-label')==='Play','pause command');
  const pausedAt=el.currentTime;
  click('.jump:last-child');
  await until(()=>Math.abs(el.currentTime-pausedAt-30)<.2,'skip 30');
  click('.jump:first-child');
  await until(()=>Math.abs(el.currentTime-pausedAt-15)<.2&&!el.seeking,'back 15');
  const anchor=el.currentTime;
  const real=Date.now.bind(Date);let extra=0;
  Date.now=()=>real()+extra;
  extra+=40000;
  click('.play');
  await until(()=>!el.paused,'resume');
  await wait(160);
  assert(el.currentTime>=anchor&&el.currentTime<anchor+2,'scrub overridden');
  click('.play');
  await until(()=>el.paused&&q('.notice')?.innerText==='Paused','second pause');
  const rewindFrom=el.currentTime;
  extra+=31000;
  click('.play');
  await until(()=>!el.paused&&!el.seeking,'resume after break');
  await wait(130);
  const delta=rewindFrom-el.currentTime;
  assert(delta>4&&delta<=5.2,'wrong rewind '+delta);
  timer(15);
  await until(()=>q('.sleep.counting'),'start timer');
  timer(0);
  await until(()=>!q('.sleep.counting'),'cancel timer');
  timer(30);
  await until(()=>q('.sleep.counting'),'restart timer');
  extra+=30*60*1000+100;
  el.dispatchEvent(new Event('timeupdate'));
  await until(()=>el.paused&&!q('.sleep.counting'),'sleep deadline');
  assert(!('sleepEnd' in settings),'timer should not persist');
  await el.play();
  checks.timer={started:true,cancelled:true,rescheduled:true,paused:true,tabLocal:true};
  checks.transport={back:15,forward:30,scrubRespected:true,resumeDelta:+delta.toFixed(2)};
  const navigate=(id,key,name)=>{
    document.dispatchEvent(new Event('yt-navigate-start'));
    history.replaceState(null,'','/watch?v='+id);
    watch.setAttribute('video-id',id);
    const a=watch.querySelector('a');
    a.href='/@'+key;a.textContent=name;
    document.dispatchEvent(new Event('yt-navigate-finish'));
  };
  navigate('episode-two','greenroom','Green Room');
  await until(()=>q('#remember')?.textContent.includes('Green Room')&&!q('#rewind').checked&&el.playbackRate<1.01,'new channel default');
  await wait(700);
  assert(!q('#remember').matches('[aria-pressed=true]'),'another channel is pinned');
  await shot('defaults');
  // The new video ID and owner can appear after the navigation event.
  // Never apply a stale, missing, or foreign channel to this player.
  document.dispatchEvent(new Event('yt-navigate-start'));
  history.replaceState(null,'','/watch?v=episode-three');
  document.dispatchEvent(new Event('yt-navigate-finish'));
  await until(()=>!q('#remember'),'stale owner while video ID differs');
  const meta=watch.querySelector('ytd-watch-metadata');
  meta.replaceChildren();
  watch.setAttribute('video-id','episode-three');
  await wait(180);
  assert(!q('#remember')&&el.playbackRate<1.01,'missing owner reused prior settings');
  meta.innerHTML='<ytd-video-owner-renderer id="owner"><a href="https://invalid.example/@openair"></a><div id="channel-name"><a href="https://invalid.example/@openair">Open Air Radio</a></div></ytd-video-owner-renderer>';
  await wait(180);
  assert(!q('#remember'),'foreign channel link accepted');
  for(const a of meta.querySelectorAll('a')) a.href='/@OpenAir';
  await until(()=>el.playbackRate===1.25&&q('#rewind').checked&&q('#remember')?.innerText.includes('Open Air Radio'),'delayed channel settings did not return');
  checks.lateMetadata={staleIdIgnored:true,foreignLinkIgnored:true,lateOwnerRestored:true,avatarSkipped:true};
  el.playbackRate=1.5;
  await until(()=>settings.channelPresets['@openair'].soundedSpeed===1.5&&q('output').innerText==='1.5×','player speed not scoped');
  assert(settings.soundedSpeed===1,'native speed leak');
  click('#remember');
  await until(()=>!settings.channelPresets['@openair']&&el.playbackRate<1.01,'forget preset');
  checks.channels={remembered:true,isolated:true,playerSpeed:true,forgotten:true};
  click('#level');
  await until(()=>!settings.levelVoices,'disable leveler');
  await wait(100);
  click('#level');
  await until(()=>voiceNodes.length===2&&voiceMessages.length===2,'second leveler');
  assert(compiled()===2,'compiled twice after toggle');
  el.volume=.15;await wait(170);
  el.muted=true;await wait(120);
  el.muted=false;await wait(140);
  el.volume=1;await wait(160);
  assert(!errors.length&&el.playbackRate<1.01,'mute handling');
  assert(!doc().body.innerText.includes('Advanced'),'legacy popup entry still visible');
  click('button.settings');
  await until(()=>optionsOpened===1,'settings page did not open');
  assert(q('#remember')&&q('#level').checked&&settings.levelVoices,'opening settings changed listening controls');
  checks.settings=true;
  click('#master');
  await until(()=>!settings.enabled&&q('.play').disabled,'master off');
  await wait(150);
  assert(el.playbackRate===1,'did not release speed');
  click('#master');
  await until(()=>settings.enabled&&!q('.play').disabled&&q('.audio-engine').innerText.includes('Rust'),'master on');
  checks.reconnected=true;
  assert(errors.length===0,'popup exception');
  el.pause();
  URL.revokeObjectURL(el.src);
  frame.remove();watch.remove();
  return {checks,engines,errors};
})
