// Run the built options page with fresh-install values and distinct local/sync stores.
(async()=>{
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const assert=(ok,why)=>{if(!ok)throw Error(why);};
  const get=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
  async function until(f,why){
    const t=performance.now();
    while(!f()){if(performance.now()-t>3600)throw Error(why);await wait(25);}
  }
  const channels={
    '@openair':{soundedSpeed:1.25,levelVoices:true,rewindOnResume:true,shortenPauses:true,simpleSlider:33},
    '@greenroom':{soundedSpeed:1,levelVoices:false,rewindOnResume:false,shortenPauses:false,simpleSlider:50},
  };
  const handlers=new Set(),messages=await(await fetch('/messages')).json();
  const local={...defaults,channelPresets:structuredClone(channels)};
  let sync={channelPresets:{'@synced':channels['@openair']},__lastHandledUpdateToVersion:'0.0.0',simpleSlider:29,
    advancedMode:true,experimentalControllerType:2,marginBefore:.05,popupChartHeightPx:60};
  const writes=[];
  const set=async values=>{
    const changes={};
    for(const [k,v] of Object.entries(structuredClone(values))) {
      if(JSON.stringify(local[k])!==JSON.stringify(v)){changes[k]={oldValue:local[k],newValue:v};local[k]=v;}
    }
    writes.push(Object.keys(changes));
    for(const handler of handlers)handler(changes,'local');
  };
  window.browser={
    commands:{getAll:async()=>[]},i18n:{getMessage:s=>messages[s]?.message||s,getUILanguage:()=> 'en'},
    runtime:{getURL:name=>location.origin+'/'+name.replace(/^\//,''),getManifest:()=>({version:defaults.__lastHandledUpdateToVersion})},
    storage:{
      onChanged:{addListener:cb=>handlers.add(cb),removeListener:cb=>handlers.delete(cb)},
      local:{get:async k=>structuredClone(typeof k==='string'?{[k]:local[k]}:local),set},
      sync:{get:async()=>structuredClone(sync),clear:async()=>{sync={}},set:async values=>Object.assign(sync,structuredClone(values))}
    }
  };
  document.body.style.margin=0;
  const script=document.createElement('script');
  script.src='/options/main.js';document.head.append(script);
  await until(()=>all('#channels li').length===2,'no list');
  assert(get('#channels').innerText.includes('1.25×')&&get('#channels').innerText.includes('380 ms'),'preset summary');
  assert(!get('a[href^="mailto:"]')&&!get('a[href*="matrix.to"]'),'inaccurate support link');
  assert(get('a[href$="/local-file-player/index.html"]'),'local file player is unreachable');
  assert(!document.body.innerText.includes(messages.chartWidthPx.message),'obsolete chart controls');
  if(screenshots){
    const rect=get('#channels').getBoundingClientRect();
    const res=await fetch('/capture?name=channels&theme=light&width=820&height='+Math.ceil(rect.bottom+12),{method:'POST'});
    assert(res.ok,'capture failed');
  }
  const forget=name=>get('[aria-label="Forget '+name+'"]').click();
  forget('@openair');
  await until(()=>!local.channelPresets['@openair']&&get('.undo button'),'forget');
  await set({channelPresets:{...local.channelPresets,'@third':channels['@greenroom']}});
  get('.undo button').click();
  await until(()=>Object.keys(local.channelPresets).length===3,'undo');
  assert(local.channelPresets['@openair'].soundedSpeed===1.25,'missing speed after undo');
  forget('@third');await until(()=>all('#channels li').length===2,'second forget');
  const button=label=>all('form button').find(b=>b.textContent.includes(messages[label].message));
  assert(button('downloadFromSync')&&button('uploadToSync'),'sync actions');
  button('downloadFromSync').click();
  await wait(150);
  assert(local.__lastHandledUpdateToVersion===defaults.__lastHandledUpdateToVersion
    &&!local.channelPresets['@synced']&&Object.keys(local.channelPresets).length===2,'sync import');
  assert(!('advancedMode' in local)&&!('popupChartHeightPx' in local)&&local.marginBefore===0&&local.marginAfter===.4
    &&local.simpleSlider===29&&local.experimentalControllerType===defaults.experimentalControllerType,'legacy sync import');
  assert(!button('uploadToSync').disabled,'form validation');
  button('uploadToSync').click();await wait(50);
  assert(!('channelPresets' in sync)&&!('__lastHandledUpdateToVersion' in sync)&&'soundedSpeed' in sync,'sync export');
  assert(!('advancedMode' in sync)&&!('popupChartHeightPx' in sync),'legacy sync export');
  button('resetToDefaults').click();await wait(120);
  assert(Object.keys(local.channelPresets).length===2,'reset lost presets');
  forget('@greenroom');await until(()=>all('#channels li').length===1,'forget a different channel');
  forget('@openair');await until(()=>!get('#channels li')&&get('#channels').innerText.includes('Remember for'),'no empty state');
  assert(Object.keys(local.channelPresets).length===0,'forget all');
  get('.undo button').click();await until(()=>all('#channels li').length===1,'undo last');
  return {forget:true,undo:true,preservesConcurrentEdits:true,syncExcludesPresets:true,resetPreservesPresets:true,removedSupportLinks:true};
})()
