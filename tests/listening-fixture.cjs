// Create a three-speaker track only from local synthetic speech test material.
const { readFileSync, writeFileSync, mkdirSync }=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const sampleRate=48000;
function speaker(folder,name,rms){
  const bytes=readFileSync(join(folder,name+'.pcm'));
  const samples=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  const a=samples.findIndex(v=>Math.abs(v)>.001);
  const b=samples.findLastIndex(v=>Math.abs(v)>.001);
  assert(a>=0&&b>a);
  const trim=samples.slice(Math.max(0,a-960),b+961);
  const power=Math.sqrt(trim.reduce((sum,x)=>sum+x*x,0)/trim.length);
  const max=trim.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
  return trim.map(x=>x*Math.min(rms/power,.9/max));
}
function wav(samples,rate){
  const buf=Buffer.alloc(44+samples.length*2);
  for(const [p,t] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])buf.write(t,p);
  for(const [p,v] of [[4,buf.length-8],[16,16],[20,65537],[24,rate],[28,rate*2],[32,1048578],[40,buf.length-44]])buf.writeUInt32LE(v,p);
  samples.forEach((v,i)=>buf.writeInt16LE(Math.round(Math.min(1,Math.max(-1,v))*32767),44+2*i));
  return buf;
}
function make(folder,dir){
  const host=speaker(folder,'host',.083),guest=speaker(folder,'guest',.010);
  const answer=speaker(folder,'reply',.083);
  const pad=.3*sampleRate, pause1=2.4*sampleRate,pause2=1.8*sampleRate;
  const second=pad+host.length+pause1, third=second+guest.length+pause2;
  const track=new Float32Array(third+answer.length+pad);
  track.set(host,pad);
  track.set(guest,second);
  track.set(answer,third);
  mkdirSync(dir,{recursive:true});
  const data=wav(track,sampleRate);
  writeFileSync(join(dir,'Original.wav'),data);
  return {data,details:{seconds:track.length/sampleRate,guestStart:second/sampleRate,replyStart:third/sampleRate}};
}
function save(payload,dir,rate){
  const samples=new Float32Array(payload.buffer,payload.byteOffset,payload.byteLength/4);
  assert(samples.length>rate);
  const peak=samples.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
  assert(peak>.15&&peak<=1);
  // Remove only the setup pad around the synthetic media element. Keep both
  // gaps, all speech and 300 ms of silence at both ends.
  const a=samples.findIndex(v=>Math.abs(v)>.0005);
  const b=samples.findLastIndex(v=>Math.abs(v)>.0005);
  const pad=Math.round(.3*rate);
  const clip=new Float32Array(b-a+1+2*pad);
  clip.set(samples.subarray(a,b+1),pad);
  writeFileSync(join(dir,'With-Jump-Cutter.wav'),wav(clip,rate));
  return {renderedSeconds:clip.length/rate,peak,rate};
}
module.exports={make,save};
