const {execFileSync}=require("node:child_process");
const session=process.argv[2];
const host = new URL(execFileSync("agent-browser",["--session",session,"get","cdp-url"],{encoding:"utf8"})).host;
(async()=>{
const targets=await (await fetch("http://"+host+"/json/list")).json();
const page=targets.find(t=>t.type==='page' && t.url.startsWith('https://www.youtube.com/'));
const socket=new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r=>socket.onopen=r);
const contexts=[],requests=new Map();
socket.onmessage=({data})=>{
 const msg=JSON.parse(data);
 if(msg.method==='Runtime.executionContextCreated')contexts.push(msg.params.context);
 if(msg.id)requests.get(msg.id)(msg.result);
};
let id=0;
function send(method,params){return new Promise(r=>{requests.set(++id,r);socket.send(JSON.stringify({id,method,params}))})}
await send('Runtime.enable',{});
async function evaluate(contextId,expression){const r=await send('Runtime.evaluate',{contextId,expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value}
const ctx=contexts.find(c=>c.name.includes('Jump Cutter'));
if(!ctx){console.log(contexts.map(c=>[c.name,c.origin]));socket.close();return}
const result=await evaluate(ctx.id,`(async()=>{
const old=Element.prototype.getElementsByTagName;
let scans=0;
const root=document.createElement('div');root.hidden=true;
Element.prototype.getElementsByTagName=function(tag){if(root.contains(this)&&tag.toUpperCase()==='VIDEO')scans++;return old.call(this,tag)};
try{
 document.body.append(root);
 for(let i=0;i<2000;i++) root.appendChild(document.createElement('span'));
 await new Promise(r=>setTimeout(r,1500));
 return [scans,root.childElementCount];
}finally{Element.prototype.getElementsByTagName=old;root.remove()}
})()`);
console.log(ctx.name,result);socket.close();
})()
