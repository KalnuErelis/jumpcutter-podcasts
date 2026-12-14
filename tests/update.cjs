// SPDX-License-Identifier: AGPL-3.0-or-later
// Verify updates from the v4, v5 and v6 builds with a local WebExtension storage mock.
// No profile, browsing data or extension account is accessed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {join} = require('node:path');
const [before, current] = process.argv.slice(2);
const retired = ['advancedMode','experimentalControllerType','oppositeDayMode'];
function assertRetiredRemoved(stored) {
  for (const key of retired) assert(!(key in stored),`retired key still stored: ${key}`);
}
const noop = () => {};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function signal() {
  const handlers = [];
  return {
    addListener: fn => handlers.push(fn),
    emit: (...args) => Promise.all(handlers.map(fn => fn(...args))),
  };
}
async function boot(folder, previous) {
  const manifest = JSON.parse(fs.readFileSync(join(folder, 'manifest.json')));
  const historical = manifest.version.startsWith('1.');
  const stored = structuredClone(previous || {});
  const icons = [], writes = [];
  const local = {
    async get(keys) {
      if (keys == null) return structuredClone(stored);
      const names = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const values = typeof keys === 'object' && !Array.isArray(keys) ? {...keys} : {};
      for (const k of names) if (k in stored) values[k] = stored[k];
      return structuredClone(values);
    },
    async set(changes) {
      writes.push(Object.keys(changes));
      Object.assign(stored,structuredClone(changes));
    },
    async remove(keys) {
      const names = Array.isArray(keys) ? keys : [keys];
      writes.push(names);
      for (const key of names) delete stored[key];
    },
  };
  const chrome = {
    runtime:{getManifest: () => manifest, onInstalled: signal(), onConnect: signal()},
    storage:{local, onChanged:signal()},
    action:{
      setBadgeText:noop, setBadgeBackgroundColor:noop,
      setIcon:({path}) => {
        if(!historical)assert.deepEqual(Object.keys(path),['16','32','48','64','128']);
        for(const [size,name] of Object.entries(path)) {
          if(!historical)assert.equal(name,path[64].replace(/64\.png$/,size+'.png'));
          const image=fs.readFileSync(join(folder,name));
          assert.equal(image.toString('hex',0,8),'89504e470d0a1a0a',name);
          assert.equal(image.readUInt32BE(16), +size);
          assert.equal(image.readUInt32BE(20), +size);
        }
        icons.push(path['64']);
      },
    },
    tabs:{query: async()=>[]}, commands:{onCommand: signal()}, i18n:{getMessage: name=>name},
  };
  if(historical)chrome.scripting={getRegisteredContentScripts:async()=>[]};
  const ctx=vm.createContext({console,chrome,navigator:{userAgent:'Chrome/159.0.0.0'},clearTimeout,setTimeout,URL});
  ctx.self=ctx;
  vm.runInContext(fs.readFileSync(join(folder,manifest.background.service_worker),'utf8'),ctx);
  if (!previous || previous.__lastHandledUpdateToVersion!==manifest.version) {
    await chrome.runtime.onInstalled.emit(previous ?
      {reason:'update',previousVersion:previous.__lastHandledUpdateToVersion} : {reason:'install'});
  }
  await wait(25);
  assert.equal(stored.__lastHandledUpdateToVersion, manifest.version);
  assert.equal(icons.length,1);
  async function change(key,newValue) {
    const oldValue=stored[key];
    stored[key]=newValue;
    await chrome.storage.onChanged.emit({[key]:{oldValue,newValue}},'local');
    await wait(5);
  }
  return {stored,icons,change,writes};
}
if (before === '--defaults') {
  boot(current).then(({stored})=>console.log(JSON.stringify(stored)));
} else (async()=>{
  const {stored:old} = await boot(before);
  const previous=old.__lastHandledUpdateToVersion;
  assert(['1.32.2.4','1.32.2.5','1.32.2.6'].includes(previous));
  old.soundedSpeed=1.35;
  old.lifetimeTimeSavedComparedToSoundedSpeed=392.375;
  const {stored,icons,change} = await boot(current,old);
  assertRetiredRemoved(stored);
  for(const [name,value] of Object.entries(old)) {
    if(name!=='__lastHandledUpdateToVersion'&&!retired.includes(name)) assert.deepEqual(stored[name],value,name);
  }
  const added=Object.keys(stored).filter(k=>!(k in old)).sort();
  const podcastKeys=['channelPresets','levelVoices','rewindOnResume','shortenPauses'];
  assert.deepEqual(added,previous==='1.32.2.4'?podcastKeys:[]);
  assert.deepEqual(stored.channelPresets,{});
  assert.equal(stored.levelVoices,false);
  assert.equal(stored.rewindOnResume,false);
  assert.equal(stored.shortenPauses,true);
  const preset={soundedSpeed:1.75,shortenPauses:true,rewindOnResume:true,levelVoices:true,simpleSlider:78};
  const legacy={...old,enabled:false,oppositeDayMode:1,
    silenceSpeedSpecificationMethod:'absolute',silenceSpeedRaw:4,marginBefore:.05,marginAfter:.03,volumeThreshold:.01};
  if(previous!=='1.32.2.4')Object.assign(legacy,{
    channelPresets:{'@sample':preset},shortenPauses:false,levelVoices:true,rewindOnResume:true,
  });
  for(const [advancedMode,experimentalControllerType,simpleSlider,marginAfter,threshold,speed] of [
    [true,1,50,.32,.0033,2.65],
    [false,2,25,.41,.0016,2.3],
    [true,2,50,.32,.0033,2.65],
  ]){
    const {stored:upgraded}=await boot(current,{...legacy,advancedMode,experimentalControllerType,simpleSlider});
    assertRetiredRemoved(upgraded);
    assert.equal(upgraded.silenceSpeedSpecificationMethod,'relativeToSoundedSpeed');
    assert.equal(upgraded.simpleSlider,simpleSlider);
    assert.equal(upgraded.marginBefore,0);
    assert.equal(upgraded.marginAfter,marginAfter);
    assert.equal(upgraded.volumeThreshold,threshold);
    assert.equal(upgraded.silenceSpeedRaw,speed);
    for(const key of ['enabled','soundedSpeed','lifetimeTimeSavedComparedToSoundedSpeed',...podcastKeys]){
      assert.deepEqual(upgraded[key],legacy[key]??stored[key],key);
    }
  }
  await change('channelPresets',{'@sample':preset});
  const restart = await boot(current,stored);
  assert.deepEqual(restart.stored,stored);
  assert.equal(restart.writes.length,0);
  await change('shortenPauses',false);
  await change('shortenPauses',true);
  await change('enabled',false);
  await change('enabled',true);
  assert.deepEqual(icons, ['','steady-','','off-',''].map(style=>'/icons/podcast-'+style+'64.png'));
  const fresh = await boot(current);
  assert.equal(fresh.stored.soundedSpeed,1);
  assert.equal(fresh.stored.simpleSlider,33);
  for(const key of podcastKeys)assert.deepEqual(fresh.stored[key],key==='channelPresets'?{}:key==='shortenPauses');
  assertRetiredRemoved(fresh.stored);
  console.log(JSON.stringify({previous,added,legacyUpgraded:true,restart:true,fresh:true,icons}));
})().catch(err=>{console.error(err.stack.split('\n').slice(-6).join('\n'));process.exitCode=1;});
