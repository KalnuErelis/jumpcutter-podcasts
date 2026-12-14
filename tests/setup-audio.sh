set -eu
say -v Samantha -o quiet.aiff "That's the part I wanted to ask you about. What happens when the guest gets quiet?"
ffmpeg -v error -y -i quiet.aiff -af 'silenceremove=start_periods=1:start_threshold=-55dB,aresample=48000' -f f32le quiet.pcm
node - <<'JS'
const fs=require('fs');
const samples=new Float32Array(fs.readFileSync('quiet.pcm').buffer);
const rate=48000;
const rms=Math.sqrt(samples.reduce((a,b)=>a+b*b,0)/samples.length);
const voice=Buffer.alloc(samples.length*2);
samples.forEach((s,i)=>voice.writeInt16LE(Math.round(s*.004/rms*32767),i*2));
fs.writeFileSync('quiet.b64',voice.toString('base64'));
console.log([samples.length/rate,rms]);
JS
