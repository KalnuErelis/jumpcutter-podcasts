# SPDX-License-Identifier: AGPL-3.0-or-later
# Compare two locally generated mono WAV files in ten-millisecond blocks.
from pathlib import Path
import math, wave, json, statistics, sys, array
def measure(path):
 with wave.open(str(path),'rb') as f:
  assert (f.getnchannels(),f.getsampwidth())==(1,2)
  rate=f.getframerate()
  pcm=array.array('h',f.readframes(f.getnframes()))
  width=round(rate*.01)
  frames=[math.sqrt(sum(x*x for x in pcm[i:i+width])/width)/32768 for i in range(0,len(pcm),width)]
  active = [i for i,energy in enumerate(frames) if energy>.00016]
  between=sorted([(j-i,i,j) for i,j in zip(active,active[1:]) if j-i>30],reverse=True)[:2]
  assert len(between)==2
  split=sorted(between,key=lambda e:e[1])
  ranges=[(active[0],split[0][1]),(split[0][2],split[1][1]),(split[1][2],active[-1])]
  levels=[round(10*math.log10(statistics.mean(x*x for x in frames[a:b+1])),2) for a,b in ranges]
  return dict(seconds=round(len(pcm)/rate,3),peak=round(max(abs(x) for x in pcm)/32768,5),ranges=ranges,pauses=[round(k*.01,2)for k,_,_ in split],dBFS=levels,volumeGapDb=round(levels[0]-levels[1],2))
folder=Path(sys.argv[1])
result=[measure(folder/(name+'.wav')) for name in ['Original','With-Jump-Cutter']]
a,b=result
print(json.dumps(result,indent=None))
assert b['volumeGapDb']<a['volumeGapDb'] and b['dBFS'][1]>a['dBFS'][1] and b['peak']<1 and max(b['pauses'])<min(a['pauses'])
