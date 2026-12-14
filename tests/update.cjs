// SPDX-License-Identifier: AGPL-3.0-or-later
// Verify the bundled v4 -> v5 update with a local WebExtension storage mock.
// No profile, browsing data or extension account is accessed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {join} = require('node:path');
const [before, current] = process.argv.slice(2);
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
  };
  const chrome = {
    runtime:{getManifest: () => manifest, onInstalled: signal(), onConnect: signal()},
    storage:{local, onChanged:signal()},
    action:{
      setBadgeText:noop, setBadgeBackgroundColor:noop,
      setIcon:({path}) => {
        for(const [size,name] of Object.entries(path)) {
          const image=fs.readFileSync(join(folder,name));
          assert.equal(image.readUInt32BE(16), +size);
          assert.equal(image.readUInt32BE(20), +size);
        }
        icons.push(path['64']);
      },
    },
    scripting:{getRegisteredContentScripts:async()=>[]},
    tabs:{query: async()=>[]}, commands:{onCommand: signal()}, i18n:{getMessage: name=>name},
  };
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
  assert.equal(old.__lastHandledUpdateToVersion,'1.32.2.4');
  old.soundedSpeed=1.35;
  old.lifetimeTimeSavedComparedToSoundedSpeed=392.375;
  const {stored,icons,change} = await boot(current,old);
  assert.equal(stored.__lastHandledUpdateToVersion,'1.32.2.5');
  for(const [name,value] of Object.entries(old)) {
    if(name!=='__lastHandledUpdateToVersion') assert.deepEqual(stored[name],value,name);
  }
  const added=Object.keys(stored).filter(k=>!(k in old)).sort();
  assert.deepEqual(added,['channelPresets','levelVoices','rewindOnResume','shortenPauses']);
  assert.deepEqual(stored.channelPresets,{});
  assert.equal(stored.levelVoices,false);
  assert.equal(stored.rewindOnResume,false);
  assert.equal(stored.shortenPauses,true);
  const preset={soundedSpeed:1.75,shortenPauses:true,rewindOnResume:true,levelVoices:true,simpleSlider:78};
  await change('channelPresets',{'@sample':preset});
  const restart = await boot(current,stored);
  assert.deepEqual(restart.stored,stored);
  assert.equal(restart.writes.length,0);
  await change('shortenPauses',false);
  await change('advancedMode',true);
  await change('enabled',false);
  await change('enabled',true);
  assert.deepEqual(icons, ['','steady-','','off-',''].map(style=>'/icons/podcast-'+style+'64.png'));
  const fresh = await boot(current);
  assert.equal(fresh.stored.soundedSpeed,1);
  assert.equal(fresh.stored.simpleSlider,33);
  for(const key of added) assert.deepEqual(fresh.stored[key],key==='channelPresets'?{}:key==='shortenPauses');
  console.log(JSON.stringify({retained:Object.keys(old).length-1,added,restart:true,fresh:true,icons}));
})().catch(err=>{console.error(err.stack.split('\n').slice(-6).join('\n'));process.exitCode=1;});
