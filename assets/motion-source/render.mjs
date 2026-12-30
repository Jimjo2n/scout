// Usage: node render.mjs [scene...]   Needs playwright, Chrome and ffmpeg.
// With PREVIEW=path it only saves one contact sheet per scene.
import{createRequire}from'module';import{spawn,execFileSync}from'child_process';import{once}from'events';import fs from'fs';import path from'path';
const req=createRequire((process.env.NODE_TOOLS||process.cwd())+'/');const{chromium}=req('playwright');
const here=import.meta.dirname,out=path.join(here,'../motion'),FPS=25;fs.mkdirSync(out,{recursive:true});
const b=await chromium.launch({channel:'chrome',args:['--allow-file-access-from-files']}),p=await b.newPage();p.on('pageerror',e=>console.error(e));
await p.goto('file://'+path.join(here,'index.html'));const dur=await p.evaluate(()=>ready());
const png=async(n,t)=>Buffer.from((await p.evaluate(([n,t])=>{frame(n,t);return cv.toDataURL('image/png')},[n,t])).split(',')[1],'base64');
for(const n of process.argv.slice(2).length?process.argv.slice(2):Object.keys(dur)){
  if(process.env.PREVIEW){const N=+(process.env.N||12),ts=process.env.T?process.env.T.split(',').map(Number):[...Array(N)].map((_,i)=>i*dur[n]/N);
    const f=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-c:v','png','-i','-','-vf',`scale=${process.env.WIDTH||640}:-1,tile=3x${Math.ceil(ts.length/3)}`,'-frames:v','1',path.join(process.env.PREVIEW,n+'.png')],{stdio:['pipe','inherit','inherit']});for(const t of ts)f.stdin.write(await png(n,t));f.stdin.end();await once(f,'close');console.log(n);continue}
  const f=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate',''+FPS,'-c:v','png','-i','-','-c:v','libwebp_anim','-lossless',process.env.LOSSY?'0':'1','-quality',process.env.LOSSY||'75','-compression_level','4','-loop','0',path.join(out,n+'.webp')],{stdio:['pipe','inherit','inherit']});
  for(let i=0;i<Math.round(dur[n]*FPS);i++){if(!f.stdin.write(await png(n,i/FPS)))await once(f.stdin,'drain')}f.stdin.end();await once(f,'close');
  const c=await p.evaluate(n=>SCENES[n].poster,n);fs.writeFileSync(path.join(out,n+'.png'),await png(n,c));console.log(n,(fs.statSync(path.join(out,n+'.webp')).size/1e6).toFixed(2)+' MB')}
await b.close();
