// Offscreen, synthetic media only. Record the graph sum from the packaged controller.
// Audio never goes to a microphone, a system recording device or a remote host.
(async ({settings,wait,engines,errors,voiceMessages,compiled})=>{
  settings.levelVoices=true;
  const original=AudioNode.prototype.connect;
  let bus;
  AudioNode.prototype.connect=function(destination,...args){
    if(destination instanceof AudioDestinationNode){
      if(!bus){
        bus=this.context.createGain();
        original.call(bus,destination);
      }
      return original.call(this,bus,...args);
    }
    return original.call(this,destination,...args);
  };
  const waitFor=async(f,why)=>{
    const start=performance.now();
    while(!f()){
      if(performance.now()-start>6000)throw Error(why+' '+JSON.stringify({engines,errors,voiceMessages}));
      await wait(25);
    }
  };
  const player=document.createElement('video');
  player.src='/test.wav';
  player.preload='auto';
  document.body.append(player);
  await waitFor(()=>player.readyState>=3,'no audio');
  player.currentTime=.05;
  await player.play();
  await waitFor(()=>bus&&voiceMessages.length,'no leveler');
  player.pause();
  const context=bus.context;
  const rate=context.sampleRate;
  await context.audioWorklet.addModule('/record.js');
  const capture=new AudioWorkletNode(context,'FixtureOutput',{numberOfOutputs:0});
  bus.connect(capture);
  const frames=[];
  capture.port.onmessage=e=>frames.push(e.data);
  player.currentTime=0;
  await waitFor(()=>!player.seeking&&player.readyState>=3,'seek failure');
  const log=[];
  player.onratechange=()=>log.push([+player.currentTime.toFixed(3),player.playbackRate]);
  const ended=new Promise(resolve=>player.onended=resolve);
  await player.play();
  await ended;
  await wait(250);
  const samples=new Float32Array(frames.reduce((sum,frame)=>sum+frame.length,0));
  let i=0;
  for(const frame of frames){samples.set(frame,i);i+=frame.length}
  if(!engines.includes('rust')||compiled()!==2||errors.length||!log.some(([,s])=>s>2))
    throw Error('audio not processed '+JSON.stringify({engines,errors,log,voiceMessages}));
  const res=await fetch('/audio?rate='+rate,{method:'POST',body:samples});
  if(!res.ok)throw Error('audio not saved');
  const recording=await res.json();
  if(!(recording.renderedSeconds < recording.seconds && recording.renderedSeconds > recording.seconds-6))
    throw Error('unexpected output duration '+JSON.stringify(recording));
  return {recording,log,engines,voiceMessages,errors};
})
