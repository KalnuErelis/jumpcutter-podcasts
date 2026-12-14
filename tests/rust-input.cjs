// Test the exact Wasm payload bundled with the extension. Never silently time the fallback.
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
exports.moduleFor = dir => {
  const {version_name} = JSON.parse(readFileSync(join(dir,'manifest.json')));
  if(!version_name?.includes('-rust')) return undefined;
  const bytes=readFileSync(join(__dirname,'../rust/detector.wasm'));
  const chunks=join(dir,'chunks');
  const matches=readdirSync(chunks).filter(name=>name.endsWith('.js')&&
    readFileSync(join(chunks,name),'utf8').includes(bytes.toString('base64')));
  assert.equal(matches.length,1,'expected a single copy of the exact Rust detector binary');
  const module=new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  return module;
};
exports.confirmRust = (module,port) => {
  if(!module)return;
  port.send('engine');
  assert.equal(port.events.pop(),'rust','worklet used the TypeScript fallback');
};
