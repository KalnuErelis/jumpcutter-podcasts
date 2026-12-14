// Test the exact Wasm payload bundled with the extension. Never silently time the fallback.
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const readManifest = dir => JSON.parse(readFileSync(join(dir,'manifest.json')));
function moduleFor(dir,binary,{version,version_name}) {
  assert(['detector','voice'].includes(binary));
  if(/^1\.32\.2\.[0-3]$/.test(version) && !version_name?.includes('-rust')) return undefined;
  const bytes=readFileSync(join(__dirname,'../rust',binary+'.wasm'));
  const payload=bytes.toString('base64');
  const chunks=join(dir,'chunks');
  const matches=readdirSync(chunks).filter(name=>name.endsWith('.js')&&
    readFileSync(join(chunks,name),'utf8').includes(payload));
  assert.equal(matches.length,1,'expected a single copy of the exact Rust '+binary+' binary');
  const module=new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  return module;
}
exports.moduleFor = (dir,binary='detector') => moduleFor(dir,binary,readManifest(dir));

// Both benchmarks compare modern fused detectors with pre-v3 two-worklet builds.
exports.detectorInput = dir => {
  const manifest=readManifest(dir);
  const parts=manifest.version.split('.').map(Number);
  const fused=parts[0]>=2 || (parts[3]??0)>=3;
  let code='';
  if(!fused){
    const filter=join(dir,'content','VolumeFilterProcessor.js');
    assert(existsSync(filter),'missing pre-v3 volume filter: '+filter);
    code=readFileSync(filter,'utf8')+'\n';
  }
  code+=readFileSync(join(dir,'content','SilenceDetectorProcessor.js'),'utf8');
  return {code,fused,wasmModule:moduleFor(dir,'detector',manifest)};
};
exports.confirmRust = (module,port) => {
  if(!module)return;
  port.send('engine');
  assert.equal(port.events.pop(),'rust','worklet used the TypeScript fallback');
};
