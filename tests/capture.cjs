// Capture the fixture in our standalone headless shell over its private stdio pipe.
const { mkdirSync, writeFileSync }=require('node:fs');
const {join}=require('node:path');
module.exports=function captureFor(child,directory){
  const pending=new Map();
  let index=0,raw='',sessionId;
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data',data=>{
    const messages=(raw+data).split('\0');
    raw=messages.pop();
    for(const text of messages){
      const response=JSON.parse(text);
      if(!pending.has(response.id))continue;
      const {resolve,reject}=pending.get(response.id);
      pending.delete(response.id);
      if(response.error)reject(Error(response.error.message));
      else resolve(response.result);
    }
  });
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++index;
    pending.set(id,{resolve,reject});
    child.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
  });
  return async function capture(name,width,height,theme){
    if(!/^[a-z0-9-]+$/.test(name))throw Error('invalid capture name');
    if(!sessionId){
      const {targetInfos}=await call('Target.getTargets');
      const target=targetInfos.find(t=>t.type==='page' && t.url.startsWith('http://127.0.0.1:'));
      sessionId=(await call('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
      await call('Emulation.setDeviceMetricsOverride',{width:820,height:850,deviceScaleFactor:2,mobile:false});
    }
    await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
    await call('Runtime.evaluate',{expression:'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))',awaitPromise:true});
    await new Promise(resolve=>setTimeout(resolve,240));
    const {data}=await call('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width,height,scale:1}});
    mkdirSync(directory,{recursive:true});
    writeFileSync(join(directory,name+'.png'),Buffer.from(data,'base64'));
  };
};
