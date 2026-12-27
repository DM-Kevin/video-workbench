import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
process.chdir(import.meta.dirname)
const manifest={license:'CC0-1.0',bgm:[],sfx:[]}
// 按整小节生成，首拍从零开始；包络在循环接缝回零。
for(const dir of ['bgm','sfx']){
mkdirSync(dir,{recursive:true})
for(const [i,id] of (dir==='bgm'?['orbit','pulse','mist']:['whoosh','pop','click','chime','swoosh','tick']).entries()){
const assetPath=dir+'/'+id+'.wav',bpm=[96,120,80][i],beat=60/bpm,b=dir==='bgm'
const samples=new Int16Array(Math.round(44100*(b?beat*16:[.32,.16,.06,.7,.25,.09][i])))
for(let j=0;j<samples.length;j++){
const t=j/44100,k=t/beat,u=j/samples.length,s=f=>Math.sin(2*Math.PI*f*t)
const root=[110,130.81,98][i]*[1,.75,1.125,.89][Math.floor(k/4)]
samples[j]=b?3800*((s(root)+.55*s(root*1.5)+.4*s(root*2.5))*Math.sin(Math.PI*(k%4)/4)+1.4*s(55)*Math.exp(-10*(k%1))+.5*s(root*[4,6,5,8][Math.floor(k)%4])*Math.sin(Math.PI*(k%1))):9500*s([200+800*u,680-270*u,1400,880,900-400*u,2100][i])*Math.sin(Math.PI*u)*Math.exp(-2*u)}
execFileSync('ffmpeg',['-loglevel','error','-y','-f','s16le','-ar','44100','-ac','1','-i','-',assetPath],{input:Buffer.from(samples.buffer)})
manifest[dir].push({id,assetPath,...b?{bpm,firstBeatOffsetSec:0}:{}})}}
writeFileSync('manifest.json',JSON.stringify(manifest,null,2))
