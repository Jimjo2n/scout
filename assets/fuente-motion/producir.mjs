// Uso: node producir.mjs [escena...]   Necesita playwright, Chrome y ffmpeg.
// Con PRUEBA=ruta solo guarda una hoja de contactos por escena.
import{createRequire}from'module';import{spawn,execFileSync}from'child_process';import{once}from'events';import fs from'fs';import path from'path';
const req=createRequire((process.env.NODE_TOOLS||process.cwd())+'/');const{chromium}=req('playwright');
const aqui=import.meta.dirname,sal=path.join(aqui,'../motion'),FPS=25;fs.mkdirSync(sal,{recursive:true});
const b=await chromium.launch({channel:'chrome',args:['--allow-file-access-from-files']}),p=await b.newPage();p.on('pageerror',e=>console.error(e));
await p.goto('file://'+path.join(aqui,'index.html'));const dur=await p.evaluate(()=>listo());
const png=async(n,t)=>Buffer.from((await p.evaluate(([n,t])=>{cuadro(n,t);return cv.toDataURL('image/png')},[n,t])).split(',')[1],'base64');
for(const n of process.argv.slice(2).length?process.argv.slice(2):Object.keys(dur)){
  if(process.env.PRUEBA){const N=+(process.env.N||12),ts=process.env.T?process.env.T.split(',').map(Number):[...Array(N)].map((_,i)=>i*dur[n]/N);
    const f=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-c:v','png','-i','-','-vf',`scale=${process.env.ANCHO||640}:-1,tile=3x${Math.ceil(ts.length/3)}`,'-frames:v','1',path.join(process.env.PRUEBA,n+'.png')],{stdio:['pipe','inherit','inherit']});for(const t of ts)f.stdin.write(await png(n,t));f.stdin.end();await once(f,'close');console.log(n);continue}
  const f=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate',''+FPS,'-c:v','png','-i','-','-c:v','libwebp_anim','-lossless',process.env.LOSSY?'0':'1','-quality',process.env.LOSSY||'75','-compression_level','4','-loop','0',path.join(sal,n+'.webp')],{stdio:['pipe','inherit','inherit']});
  for(let i=0;i<Math.round(dur[n]*FPS);i++){if(!f.stdin.write(await png(n,i/FPS)))await once(f.stdin,'drain')}f.stdin.end();await once(f,'close');
  const c=await p.evaluate(n=>ESC[n].cartel,n);fs.writeFileSync(path.join(sal,n+'.png'),await png(n,c));console.log(n,(fs.statSync(path.join(sal,n+'.webp')).size/1e6).toFixed(2)+' MB')}
await b.close();
