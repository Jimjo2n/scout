// ---------- Cover: many sheets, the viewfinder finds the one that matters and the logo peeks out ----------
SCENES.cover={dur:10.2,poster:6.9,f(T0){
  const t=T0<5.9?T0:Math.max(5.9,T0-1.2); // the logo holds for 1.2 s
  const v=K(t,4.1,5)-K(t,6.5,7.5); // 0 table, 1 symbol
  cam={a:mix(-.52,0,v),e:mix(.72,Math.PI/2,v),s:mix(1.06,.86,v),x:mix(1330,1556,v),y:mix(690,704,v)};
  backdrop(C.ca);title('Scout',C.ti,420);tagline('Find what is missing','before you deliver',C.ti);
  const cols=[-2,-1,0,1,2],rows=[-1,0,1,2],T=[0,0],pos=(c,f)=>[c*362,f*262];
  const rec=[[-1,1],[1,1],[1,-1],[0,0]],start=[0,1.05,2.05,3.05];
  let l=[],i=0;const tp=[['E02','E02'],['E01','E01'],['A04','E02'],['E05','E05'],['A02','E03'],['M01','E06'],['A01','E00'],['E03','E03'],['E04','E04'],['M03','E01'],['A03','E03'],['E06','E06'],['E07','E07'],['M02','E07'],['A05','E05'],['A06','E02'],['M04','E04'],['A07','E03'],['M05','E06'],['E08','E01']];
  for(const f of rows)for(const c of cols){if(c===-2&&f>=0||f===2&&c<1){i++;continue}const[x,y]=pos(c,f),obj=c===0&&f===0,n=i++;
    const d=.045*(Math.abs(c)+Math.abs(f)),q=K(t,3.95+d,4.75+d)-K(t,6.6+d,7.5+d,easeOut);
    let z=0;rec.forEach(([a,b],j)=>{if(a===c&&b===f){const e=start[j]+(j?.42:-9),s=j===3?7.6:start[j+1]-.05;z+=K(t,e,e+.3,bounce)*(1-K(t,s,s+.3))*46;if(j===0)z+=K(t,8.4,8.7,bounce)*46}});
    l.push({...sheet(x*(1-q),y*(1-q)),z:obj?Math.max(z,0)+q*60:z+q*(8+n*.8),gz:q*0,obj,code:tp[n][0],kind:tp[n][1]})}
  const o=l.find(a=>a.obj),az=K(t,3.75,4.15)-K(t,6.9,7.4);
  o.c=blend(C.pa,C.oz,az);o.tr=blend(C.ti,C.oz,az);const red=K(t,2.2,2.5)*0+ (t<3.6?1:t>7.5?K(t,7.6,7.9):1-K(t,3.55,3.8));
  o.paint=(c,w,h)=>{if(az<1){PDF('E03',{esq:red,esqf:C.ca})(c,w,h);if(az>0){c.globalAlpha=az;c.fillStyle=C.oz;c.fillRect(0,0,w,h)}}};
  l.filter(a=>!a.obj).forEach(a=>a.paint=PDF(a.code,{kind:a.kind}));
  l.sort((a,b)=>v>.02||a.obj||b.obj?(a.obj-b.obj)||(a.z-b.z)||depth(a.x,a.y)-depth(b.x,b.y):depth(a.x,a.y)-depth(b.x,b.y));
  if(v<.02)l.sort((a,b)=>depth(a.x,a.y)-depth(b.x,b.y));
  const som=blend(C.ca,C.ti,.3*(1-v)+.0);if(v<.98)shadows(l,som);
  // viewfinder
  const pv=t<7.7?seq(t,[[0,pos(-1,1)],[.75,pos(-1,1)],[1.35,pos(1,1)],[1.75,pos(1,1)],[2.35,pos(1,-1)],[2.75,pos(1,-1)],[3.4,pos(0,0)]]):seq(t,[[7.7,pos(0,0)],[8.45,pos(-1,1)]]);
  const sal_=[[.75,1.35],[1.75,2.35],[2.75,3.4],[7.7,8.45]].reduce((s,[a,b])=>s+(t>a&&t<b?Math.sin(Math.PI*(t-a)/(b-a)):0),0);
  const V={x:pv[0],y:pv[1],z:56+sal_*70+v*20,w:362,h:262,e:15,t:9,c:C.oz};
  l.forEach(slab);
  // the framed sheet grows into the logo: square, sheet, then the eyes
  const sq=K(t,4.75,5.2,bounce)-K(t,6.45,6.85),off=K(t,4.4,4.75)-K(t,6.75,7.15);
  if(off<.98)finder({...V,w:V.w*(1+off*.12),h:V.h*(1+off*.12),e:15*(1-off)});
  if(v>.97){const[cx,cy]=P(0,0),w=mix(300*cam.s,560,sq),h=mix(200*cam.s,560,sq),r=mix(0,105,clamp(sq));
    g.save();g.beginPath();g.roundRect(cx-w/2,cy-h/2,w,h,r);g.fillStyle=C.oz;g.fill();g.clip();
    const sh=K(t,5.0,5.35,easeOut)-K(t,6.3,6.6),up=K(t,5.3,5.65,bounce)-K(t,6.1,6.3,easeIn);
const look=seq(T0,[[5.75,[4.4,-4]],[5.9,[-4.6,-3]],[6.5,[-4.6,-3]],[6.65,[4.4,-4]]]),lid=clamp(1-Math.abs(T0-6.2)/.1);
    if(sq>.9){g.translate(cx-w/2,cy-h/2);g.scale(w/64,h/64);logo(g,{sheet:sh,up,look,lid})}g.restore()}}};

// ---------- Check: PDF and DWG of every sheet, what fell behind and what is missing ----------
SCENES.check={dur:10,poster:8.3,f(t){
  cam={a:-.5,e:.74,s:.84,x:1262,y:690};const F=C.oz;backdrop(F,'#ffffff16',90);title('Check',C.pa,360);tagline('What is missing and','what fell behind',C.pa);
  const P0=(c,f)=>[-560+c*372,-165+f*330];
  const step=[[0,0,.5],[1,0,1],[2,0,1.5],[3,0,2],[3,1,4.2]];
  const view=seq(t,[[0,P0(0,0)],[.55,P0(0,0)],[.95,P0(1,0)],[1.1,P0(1,0)],[1.5,P0(2,0)],[1.65,P0(2,0)],[2.1,P0(3,0)],[3.9,P0(3,0)],[4.4,P0(3,1)],[9.3,P0(3,1)],[9.95,P0(0,0)]]);
  const fix3=K(t,6.15,6.75,bounce)-0,fin=K(t,9.15,9.7),fix7=K(t,6.6,7.2,bounce);
  const l=[];let n=0;const after=[];
  for(let f=0;f<2;f++)for(let c=0;c<4;c++){const code='E0'+n,[x,y]=P0(c,f);n++;
    const near=clamp(1-Math.hypot(view[0]-x,view[1]-y)/200),al=near*26;
    if(code==='E07'){const p=[[-150,-100],[150,-100],[150,100],[-150,100]].map(([a,b])=>P(x+a,y+b));g.save();g.setLineDash([16,11]);g.lineDashOffset=-t*30;poly(p,'#ffffff12',t>4.3?C.ca:C.pa,3);g.restore();
      const s=1-fix7+fin*1.0; if(s<.999){l.push({...dwg(x-26,y+34,{z:s*760}),paint:DWG(code),d:0});l.push({...sheet(x,y,{z:12+s*840}),paint:PDF(code),d:1})}continue}
    if(code==='E03'){const at=K(t,2.2,2.6,bounce),v=(at)*(1-fix3)+0;
      
      // the old DWG leaves, the new one comes in
      const sa=K(t,5.6,6.15,easeIn),low=v*62;
      if(t>=9.15)l.push({...dwg(x-26,y+34),paint:DWG(code,{esq:fin,esqf:F}),d:0});
      else{if(sa<1)l.push({...dwg(x-26+sa*900,y+34+(t<6.15?at*62:0)),paint:DWG(code,{esq:1,esqf:F}),d:0});
        if(t>6.1)l.push({...dwg(x-26+(1-K(t,6.15,6.7,easeOut))*900,y+34+low),paint:DWG(code),d:0})}
      l.push({...sheet(x,y,{z:12+al*.6+v*64}),paint:PDF(code),d:1});continue}
    l.push({...dwg(x-26,y+34,{z:0}),paint:DWG(code),d:0});l.push({...sheet(x,y,{z:12+al}),paint:PDF(code),d:1})}
  l.forEach(a=>a.p=depth(a.x,a.y)+a.d*70+Math.min(a.z,200)*.05);l.sort((a,b)=>a.p-b.p);
  shadows(l.filter(a=>a.z<700),blend(F,C.ti,.55));l.forEach(slab);
  const mv=[[.55,.95],[1.1,1.5],[1.65,2.1],[3.9,4.4],[9.3,9.95]].reduce((s,[a,b])=>s+(t>a&&t<b?Math.sin(Math.PI*(t-a)/(b-a)):0),0);
  const V={x:view[0]-10,y:view[1]+16,z:46+mv*50,w:408,h:312,e:15,t:8,c:C.ca};finder(V);
  // counter
  const nn=t<6.5?6:t<7.05?7:t<9.3?8:6;const gol=clamp(1-Math.abs(t-(t<6.8?6.5:t<8?7.05:9.3))/.18)*(t>6.4?1:0);
  g.save();type(190,800,'expanded',-6);g.fillStyle=C.ca;g.fillText(nn,66,620-gol*22);const w=g.measureText(''+nn).width;g.restore();textLine('of 8 up to date',78+w,620,44,C.pa,650,'semi-expanded');
  notice('E03: DWG is 2 days behind',72,694,38,C.ca,t,2.35,3.95);notice('E07: not exported yet',72,694,38,C.ca,t,4.5,6.2);notice('Set complete',72,694,38,C.ca,t,7.2,9.1)}};

// ---------- Gather: any format, from several folders, in one set. The originals stay put ----------
function building(x,y,z,floors,k=1,col=C.pa){const l=[];const n=Math.ceil(floors);for(let i=0;i<n;i++){const q=i<n-1?1:floors-(n-1);l.push({x,y,z:z+i*34*k+(1-q)*60,w:104*k,h:104*k,t:9*k,c:col,al:clamp(q*2)});if(q>=1)l.push({x,y,z:z+(i*34+9)*k,w:72*k,h:72*k,t:25*k,c:C.oz,side:C.oz,side2:blend(C.oz,C.pa,.25)})}
  l.push({x,y,z:z+floors*34*k,w:104*k,h:104*k,t:9*k,c:col,paint:(c,w,h)=>{c.fillStyle=C.ti;c.font='750 34px Archivo';c.textAlign='center';c.textBaseline='middle';c.fillText('RVT',w/2,h/2+2)}});return l}
function box(x,y,z,o={}){return[{x,y,z,w:140,h:104,t:62,c:C.oz,side:blend(C.oz,C.ti,.45),side2:blend(C.oz,C.ti,.2),paint:(c,w,h)=>{c.fillStyle=C.ca;c.fillRect(w/2-13,0,26,h);c.fillStyle=C.pa;c.font='750 22px Archivo';c.textAlign='center';c.textBaseline='middle';c.fillStyle=C.pa;c.fillText(o.txt||'',w/4-4,h/2+2)},...o}]}
function folder(x,y,w,h,c,name,o={}){const a=w/2,b=h/2;prism({x,y,z:0,t:16,c,tr:o.tr??C.ti,side:o.side},[[-a,-b],[-a+150,-b],[-a+172,-b+26],[a,-b+26],[a,b],[-a,b]]);
  onTop({x,y,z:0,w,h,t:16},(k,W2,H2)=>{k.font='700 34px Archivo';k.fontStretch='semi-expanded';k.fillStyle=o.txt||C.pa;k.textBaseline='alphabetic';k.fillText(name,20,H2-20)})}
SCENES.gather={dur:9.5,poster:7.4,f(t){
  cam={a:-.5,e:.7,s:.9,x:1200,y:668};backdrop(C.ca,'#16143a12',90);title('Gather',C.ti,360);tagline('Any file,','in a single set',C.ti);
  const A=[-420,-200],B=[-420,240],S=[430,10],sm=blend(C.ca,C.ti,.3);
  const it=[{n:'pdf',o:[A[0]-105,A[1]],d:[S[0]-135,S[1]-120]},{n:'rvt',o:[A[0]+130,A[1]],d:[S[0]+130,S[1]-110]},{n:'dwg',o:[B[0]-105,B[1]],d:[S[0]-135,S[1]+90]},{n:'zip',o:[B[0]+125,B[1]],d:[S[0]+130,S[1]+90]}];
  const start=[.7,1.75,2.8,3.85],clears=K(t,8.7,9.3);
  shadows([{x:A[0],y:A[1],z:0,w:520,h:330,t:16},{x:B[0],y:B[1],z:0,w:520,h:330,t:16},{x:S[0],y:S[1],z:0,w:600,h:520,t:10}],sm);
  folder(A[0],A[1],520,330,C.oz,'Synced folder');folder(B[0],B[1],520,330,C.oz,'ACC');
  slab({x:S[0],y:S[1],z:0,w:600,h:520,t:10,c:C.pa,paint:(c,w,h)=>{c.strokeStyle=C.li;c.lineWidth=3;c.setLineDash([12,9]);it.forEach(q=>c.strokeRect(q.d[0]-S[0]+w/2-112,q.d[1]-S[1]+h/2-82,224,164));c.setLineDash([]);c.font='750 38px Archivo';c.fontStretch='semi-expanded';c.fillStyle=C.ti;c.fillText('Electrical set',28,h-24)}});
  const rises=K(t,5.75,6.25,bounce)*(1-clears),floors=2+rises;
  // thread between original and set
  it.forEach((q,i)=>{const k=K(t,start[i]+.35,start[i]+.95)*(1-clears);if(k<=0)return;const a=P(q.o[0],q.o[1],20),b=P(q.d[0],q.d[1],14);g.save();g.strokeStyle=C.oz;g.lineWidth=4;g.setLineDash([3,12]);g.lineCap='round';g.lineDashOffset=-t*40;g.beginPath();g.moveTo(...a);g.lineTo(mix(a[0],b[0],k),mix(a[1],b[1],k));g.stroke();g.restore()});
  const make=(q,x,y,z,esPar)=>{if(q.n==='pdf')return[sheet(x,y,{z,w:210,h:140,paint:PDF('PDF',{kind:'E03'})})];if(q.n==='dwg')return[dwg(x,y,{z,w:210,h:140,paint:DWG('DWG',{kind:'E02'})})];if(q.n==='zip')return box(x,y,z,{txt:'ZIP'});return building(x,y,z,floors)};
  let cu=[];it.forEach((q,i)=>{const a=start[i]+.35,k=K(t,a,a+.65),z0=16;
    cu.push({p:depth(...q.o),l:make(q,q.o[0],q.o[1],z0),zt:16});
    if(k>0&&clears<1){const x=mix(q.o[0],q.d[0],k),y=mix(q.o[1],q.d[1],k),z=mix(z0,10,k)+Math.sin(Math.PI*k)*210+clears*0;cu.push({p:depth(x,y)+(k<1?900:0),l:make(q,x,y,z).map(o=>({...o,k:1-clears})),zt:k<1?0:10})}});
  cu.sort((a,b)=>a.p-b.p);cu.forEach(c=>{shadows(c.l,c.zt===16?blend(C.oz,C.ti,.55):c.zt===10?blend(C.pa,C.ti,.3):sm,c.zt)});cu.forEach(c=>c.l.forEach(slab));
  // viewfinder: picks in the folder, then frames what changed inside the set
  const pv=seq(t,[[0,it[0].o],[1.25,it[0].o],[1.65,it[1].o],[2.3,it[1].o],[2.7,it[2].o],[3.35,it[2].o],[3.75,it[3].o],[4.75,it[3].o],[5.35,it[1].d],[8.75,it[1].d],[9.4,it[0].o]]);
  const mv=[[1.25,1.65],[2.3,2.7],[3.35,3.75],[4.75,5.35],[8.75,9.4]].reduce((s,[a,b])=>s+(t>a&&t<b?Math.sin(Math.PI*(t-a)/(b-a)):0),0);
  const pulse=[...start,5.75].reduce((s,a)=>s+Math.max(0,1-Math.abs(t-a-.12)/.16),0);
  const height=10+floors*34+14,zv=seq(t,[[0,30],[1.25,30],[1.65,height],[2.3,height],[2.7,30],[3.35,30],[3.75,100],[4.75,100],[5.35,height],[8.75,height],[9.4,30]]);
  finder({x:pv[0],y:pv[1],z:zv+mv*110,w:262-pulse*26,h:192-pulse*26,e:14,t:8,c:C.co===0?C.co:C.ti});
  const cnt=start.filter(a=>t>a+.95).length;
  if(t<5.4)notice(cnt===0?'Pick the files':cnt===1?'1 file in the set':cnt+' files in the set',72,470,40,C.ti,t,.05,5.1);
  notice('The model changed 5 minutes ago',72,470,40,C.cs,t,5.95,8.6)}};

// ---------- Compare: save a version with a note, overlay two and see the difference ----------
SCENES.compare={dur:10.5,poster:7.3,f(t){
  const z=K(t,3.7,4.7)-K(t,8.5,9.4);cam={a:mix(-.5,0,z),e:mix(.7,Math.PI/2,z),s:mix(1.4,2.62,z),x:mix(1160,1395,z),y:mix(735,735,z)};
  backdrop(C.pa,'#3a33c012',90);title('Compare',C.ti,330);
  const sm=blend(C.pa,C.ti,mix(.24,0,clamp(z*3))),sep=36;
  const v2={tab:0,extra:0},v3={tab:1,extra:1};
  const drops=K(t,.9,1.6,bounce),off=(1-K(t,9.6,10.2));
  // stack of versions
  const stack=[];for(let i=0;i<3;i++)stack.push(sheet(0,0,{z:i*sep,paint:PDF('E03',{tab:0,extra:0})}));
  const copy=sheet(0,0,{z:3*sep+(1-drops)*330+(1-off)*(-0),paint:PDF('E03',v3)});
  // current sheet, floating in front
  const current=sheet(340,60,{z:40,paint:PDF('E03',v3)});
  const n=K(t,3.6,4.5),q=z;
  const base=[...stack];if(q<.98){shadows([...base,...(t>.6&&off>0?[copy]:[]),current].filter(a=>a.z<360),sm);
    g.save();g.globalAlpha=1-K(t,3.8,4.4)+K(t,8.7,9.3);
    base.forEach(slab);if(t>.6&&off>0){copy.k=1;g.globalAlpha*=t<9.6?1:off;if(drops<1)shadows([copy],blend(C.pa,C.ti,.3*drops),2*sep+5,topFace(stack[2]));slab(copy)}
    g.globalAlpha=1-K(t,3.8,4.4)+K(t,8.7,9.3);
    slab(current);
    for(let i=0;i<(drops>.9&&off>.5?4:3);i++){const a=P(-150,-100,i*sep+4);type(34,700,'semi-expanded');g.textAlign='right';g.fillStyle=i===3?C.oz:'#55536f';g.fillText('V'+(i+1),a[0]-20,a[1]+12)}
    g.restore()}
  // overlay: old in red, new in ozalid; what they share turns dark
  if(q>0){const en=K(t,3.7,4.7)-K(t,8.5,9.3),r=1-K(t,4.7,5.7);g.save();g.globalAlpha=clamp(en*1.6-.3);const o=sheet(0,0,{z:3*sep,t:0});const Z=cam.s;
    const dib=(dx,dy,p)=>{onTop({...o,x:dx,y:dy},p)};
    onTop(o,(c)=>{c.fillStyle=C.pa;c.fillRect(-4,-4,308,208);c.strokeStyle=C.ti;c.lineWidth=.8;c.strokeRect(-4,-4,308,208)});
    g.globalCompositeOperation='multiply';
    dib(-r*46,r*20,plan({lin:C.co,ac:C.co,mono:1,tab:0,extra:0,label:0,door:0}));dib(r*46,-r*20,plan({lin:C.oz,ac:C.oz,mono:1,tab:1,extra:1,label:0}));g.restore();
    g.save();g.globalAlpha=clamp(en*1.6-.3);const a=(x,y)=>[x-150,y-100];
    const pv=t<8.4?seq(t,[[5.7,a(41,98.5)],[6.5,a(41,98.5)],[7,a(201,110.5)],[7.5,a(201,110.5)],[8,a(110,120)]]):a(110,120);const ab=K(t,5.6,5.95,bounce)*(1-K(t,8.45,8.6));
    if(ab>.02)finder({x:pv[0],y:pv[1],z:3*sep+2,w:seq(t,[[7.5,58],[8,40]])*ab,h:seq(t,[[7.5,42],[8,40]])*ab,e:4.2*ab,t:.1,c:C.ti});g.restore()}
  // text on the left
  notice('Save version',72,560,44,C.oz,t,.25,3.5,750,'semi-expanded');notice('“Moved the panel”',72,618,38,C.ti,t,1.35,3.5,500);
  const p=(s,c,a,y,i)=>{notice(s,120,y,38,C.ti,t,a,8.4);const k=K(t,a,a+.3,bounce)*(1-K(t,8.4,8.6));g.fillStyle=c;g.fillRect(72,y-28*k,30*k,30*k)};
  p('Removed',C.co,5.75,560);p('Added',C.oz,6.95,618);
  tagline('See what changed','between two versions',C.ti)}};

// ---------- Redline: marks on the PDF that become tasks ----------
SCENES.redline={dur:10.5,poster:8.2,f(t){
  cam={a:-.42,e:.86,s:.95,x:1310,y:722};backdrop(C.oz,'#ffffff16',90);title('Redline',C.pa,330);
  const flips=K(t,6.3,6.95),fin=K(t,9.7,10.3),na=K(t,.7,1.7,k=>k)*(1-K(t,7.1,7.4)),me=K(t,2.9,3.6)*(1-fin),re=K(t,4.5,5.2)*(1-fin);
  const o=sheet(0,0,{w:1050,h:700,t:9,z:26,paint:PDF('E03',{door:flips-fin,tab:.0,after:(c,w,h)=>{c.save();c.scale(w/300,h/200);
    // highlight
    if(re>0){c.globalCompositeOperation='multiply';c.fillStyle=C.ca;c.fillRect(24,114.5,66*re,59.5);c.globalCompositeOperation='source-over'}
    // cloud
    if(na>0){const x=168,y=62,W=48,HH=66,n=[6,8,6,8],pt=[];for(let i=0;i<6;i++)pt.push([x+i*W/6,y,0]);for(let i=0;i<8;i++)pt.push([x+W,y+i*HH/8,1]);for(let i=0;i<6;i++)pt.push([x+W-i*W/6,y+HH,2]);for(let i=0;i<8;i++)pt.push([x,y+HH-i*HH/8,3]);
      c.strokeStyle=C.co;c.lineWidth=2.2;c.lineCap='round';const v=t<7?na*pt.length:pt.length;c.globalAlpha=t<7?1:na;c.beginPath();for(let i=0;i<Math.floor(v);i++){const[a,b]=pt[i],[d,e]=pt[(i+1)%pt.length],r=Math.hypot(d-a,e-b)/2,an=Math.atan2(e-b,d-a);if(!i)c.moveTo(a,b);c.arc((a+d)/2,(b+e)/2,r,an+Math.PI,an+TAU)}c.stroke();c.globalAlpha=1}
    // dimension
    if(me>0){const a=100,b=mix(100,156,me),y=100;c.strokeStyle=C.co;c.fillStyle=C.co;c.lineWidth=1.8;c.beginPath();c.moveTo(a,y);c.lineTo(b,y);c.moveTo(a,y-5);c.lineTo(a,y+5);c.moveTo(b,y-5);c.lineTo(b,y+5);c.stroke();c.fillRect(110,y-17,36*clamp(me*2-1),13);if(me>.85){c.font='750 10px Archivo';c.fontStretch='normal';c.fillStyle=C.pa;c.textAlign='center';c.textBaseline='middle';c.fillText('3.20 m',128,y-10)}}
    c.restore()}})});
  shadows([o],blend(C.oz,C.ti,.55));slab(o);
  const L=(x,y)=>[(x-150)*3.5,(y-100)*3.5];
  const pv=seq(t,[[0,L(192,95)],[1.95,L(192,95)],[2.6,L(128,97)],[3.75,L(128,97)],[4.35,L(57,144)],[5.4,L(57,144)],[6.05,L(192,95)],[9.7,L(192,95)]]);
  const wv=seq(t,[[1.95,[286,350]],[2.6,[290,176]],[3.75,[290,176]],[4.35,[318,300]],[5.4,[318,300]],[6.05,[286,350]]]);
  const mv=[[1.95,2.6],[3.75,4.35],[5.4,6.05]].reduce((s,[a,b])=>s+(t>a&&t<b?Math.sin(Math.PI*(t-a)/(b-a)):0),0);
  {const V={x:pv[0],y:pv[1]+27,z:66+mv*60,w:wv[0],h:wv[1],e:20,t:14,c:C.ca,tr:C.ti,gr:2.4};finder(V)}
  // tasks
  const cards=[['Flip the door','Ana',1.8,7.15],['Confirm 3.20 m','Luis',3.65,99],['Define room use','Ana',5.25,99]];
  cards.forEach(([s,q,a,ok],i)=>{const k=K(t,a,a+.45,bounce),f=K(t,9.75+i*.06,10.15+i*.06,easeIn);if(k<=0||f>=1)return;const x=72-(1-k)*620-f*620,y=478+i*122,h=K(t,ok,ok+.3);
    g.fillStyle=C.ti;g.fillRect(x+9,y+9,500,104);g.fillStyle=h>.5?C.ca:C.pa;g.fillRect(x,y,500,104);g.strokeStyle=C.ti;g.lineWidth=4;g.strokeRect(x+24,y+31,42,42);
    if(h>0){g.strokeStyle=C.oz;g.lineWidth=8;g.beginPath();const p=[[32,52],[43,64],[72,26]];g.moveTo(x+p[0][0],y+p[0][1]);const u=clamp(h*2),v=clamp(h*2-1);g.lineTo(x+mix(32,43,u),y+mix(52,64,u));if(v>0)g.lineTo(x+mix(43,72,v),y+mix(64,26,v));g.stroke()}
    textLine(s,x+90,y+46,35,C.ti,700);textLine(h>.5?'Resolved by '+q:q,x+90,y+84,30,'#55536f',500)});
  tagline('Mark up the PDF,','never lose a task',C.pa)}};

// ---------- Deliver: the set is frozen with a date and kept on record ----------
SCENES.deliver={dur:10,poster:7.8,f(t){
  cam={a:-.5,e:.62,s:1.02,x:1235,y:735};backdrop(C.ca,'#16143a12',90);title('Deliver',C.ti,360);
  const sm=blend(C.ca,C.ti,.3),lis=K(t,8.9,9.8),mv=K(t,6.2,7.1)-0;
  // destination folder with earlier deliveries
  const D=[250,-130],Bx=[-270,262];
  shadows([{x:D[0],y:D[1],z:0,w:900,h:320,t:16}],sm);folder(D[0],D[1],900,320,C.oz,'Deliveries in ACC');
  const parcel=(x,y,z,date,o={})=>[{x,y,z,w:210,h:150,t:84,c:C.pa,side:blend(C.pa,C.ti,.3),side2:blend(C.pa,C.ti,.12),paint:(c,w,h)=>{c.fillStyle=C.ca;c.fillRect(0,h/2-26,w,52);c.fillStyle=C.ti;c.font='750 40px Archivo';c.fontStretch='semi-expanded';c.textAlign='center';c.textBaseline='middle';c.fillText(date,w/2,h/2+2)},...o}];
  const d1=parcel(D[0]-270,D[1]-10,16,'Dec 9'),d2=parcel(D[0]-10,D[1]-10,16,'Dec 16');
  const so=blend(C.oz,C.ti,.55);
  // free slot for the new delivery
  const slot=[D[0]+255,D[1]-10];
  shadows([...d1,...d2],so,16);
  [...d1,...d2].forEach(slab);
  // sheets going into the box
  const x=mix(Bx[0],slot[0],mv),y=mix(Bx[1],slot[1],mv),z=Math.sin(Math.PI*mv)*190+16*mv+lis*0,k=1-lis;
  const open=t<3.9;const n=8;
  if(t<6.3||k>0){const ap=K(t,8.9,9.8);
   if(open){ // open box: back, falling sheets, front
     const cr=K(t,0,.45,bounce),h=84*cr;shadows([{x,y,z:0,w:230*cr,h:170*cr,t:84*cr}],sm);const e=[x-115*cr,x+115*cr,y-85*cr,y+85*cr],bc=blend(C.pa,C.ti,.18);
     const hs=[];for(let i=0;i<n;i++){const a=.85+i*.3,q=K(t,a,a+.6,easeIn),en=K(t,.05+i*.04,.45+i*.04,bounce);if(q>=1&&i<n-1&&t>.85+(i+1)*.3+.6)continue;
       const ax=(i-3.5)*30,ay=430-(i-3.5)*0;const fx=20+i*52,fy=290+i*6;hs.push(sheet(mix(fx,x,easeOut(clamp(q*1.15))),mix(fy,y,easeOut(clamp(q*1.15))),{w:mix(270,205,q),h:mix(180,137,q),z:mix(i*3,6+i*8,q)+Math.sin(Math.PI*Math.pow(q,.8))*250,k:en,gz:mix(-.08+i*.02,0,q),code:'E0'+i,q,paint:(i%3===2?DWG:PDF)('E0'+i),...(i%3===2?{c:C.ti,tr:'#8B87E8',side:C.ti,side2:C.ti}:{})}))}
     shadows(hs.filter(a=>a.q<=.72||a.z>130),sm);
     poly([P(e[0],e[2],0),P(e[1],e[2],0),P(e[1],e[3],0),P(e[0],e[3],0)],blend(C.pa,C.ti,.42),C.ti);
     poly([P(e[0],e[2],0),P(e[1],e[2],0),P(e[1],e[2],h),P(e[0],e[2],h)],bc,C.ti);poly([P(e[1],e[2],0),P(e[1],e[3],0),P(e[1],e[3],h),P(e[1],e[2],h)],blend(C.pa,C.ti,.1),C.ti)
     const den=hs.filter(a=>a.q>.72),fue=hs.filter(a=>a.q<=.72);den.forEach(slab);
     poly([P(e[0],e[3],0),P(e[1],e[3],0),P(e[1],e[3],h),P(e[0],e[3],h)],blend(C.pa,C.ti,.12),C.ti);poly([P(e[0],e[2],0),P(e[0],e[3],0),P(e[0],e[3],h),P(e[0],e[2],h)],null,null);
     fue.sort((a,b)=>(a.q>0)-(b.q>0)||depth(a.x,a.y)-depth(b.x,b.y)).forEach(slab);
     // lid
     const tp=K(t,3.5,3.9,easeIn);if(tp>0)slab({x,y,z:h+(1-tp)*520,w:236,h:176,t:12,c:C.pa,side:blend(C.pa,C.ti,.3),side2:blend(C.pa,C.ti,.12)})}
   else{const b=parcel(x,y,z,'',{w:mix(230,210,mv),h:mix(170,150,mv),k:1,z:z+lis*0});const s=K(t,4.15,4.45,easeIn),apl=t>3.9&&t<4.2?Math.sin(Math.PI*(t-3.9)/.3)*8:0;b[0].t=96-apl-mv*12;b[0].al=k<1?k:null;
     b[0].paint=(c,w,h)=>{const u=K(t,3.95,4.3);c.fillStyle=C.ca;c.fillRect(0,h/2-29,w*u,58);if(s>0){const e=mix(1.9,1,s);c.save();c.translate(w/2,h/2+2);c.scale(e,e);c.globalAlpha=s;c.fillStyle=C.ti;c.font='750 44px Archivo';c.fontStretch='semi-expanded';c.textAlign='center';c.textBaseline='middle';c.fillText('Dec 23',0,0);c.restore()}};
     if(k>.99)shadows(b,mv>.6?so:sm,mv>.6?16:0);b.forEach(slab)}}
  // final focus on the delivery just recorded
  const vk=K(t,7.1,7.5,bounce)*(1-K(t,8.75,8.95));if(vk>.02)finder({x:slot[0],y:slot[1],z:112,w:300*vk,h:236*vk,e:15*vk,t:8,c:C.ti});
  notice('Electrical set, 8 files',72,560,38,C.ti,t,.1,3.6);notice('Frozen on December 23',72,560,38,C.ti,t,4.1,8.7);
  // confirmation before uploading
  const ck=K(t,4.75,5.1,bounce)*(1-K(t,6.25,6.45,easeIn)),pr=clamp(1-Math.abs(t-5.95)/.12);if(ck>0){g.save();g.globalAlpha=clamp(ck*1.5);const y0=600+(1-ck)*30;g.fillStyle=C.oz;g.fillRect(72+pr*5,y0+pr*5,390-pr*10,84-pr*10);textLine('Upload to ACC',132,y0+54,38,C.pa,700);g.restore();
    const cx=mix(560,400,K(t,5.2,5.8)),cy=mix(860,672,K(t,5.2,5.8));poly([[0,0],[0,46],[11,36],[19,54],[28,50],[20,33],[35,33]].map(([a,b])=>[cx+a,cy+b]),C.ti,C.pa,3)}
  notice('Kept on record',72,618,38,C.oz,t,7.1,8.7,700);
  tagline('A dated set,','ready to send',C.ti)}};

// ---------- Resume: history since the last visit and project card ----------
SCENES.resume={dur:10.5,poster:7.6,f(t){
  cam={a:-.46,e:.66,s:1,x:1210,y:745};backdrop(C.ti,'#ffffff12',90);title('Resume',C.pa,360);
  const days=['MON','TUE','WED','THU','FRI'],X=i=>-560+i*262,Y=90,sm='#0a0920';
  const ir=seq(t,[[0,0],[.7,0],[1.3,1],[1.9,1],[2.6,3],[3.2,3],[3.8,4],[9.5,4],[10.3,0]]);
  const dim=blend(C.ti,C.oz,.55);const T=days.map((d,i)=>{const view=t<9.5?clamp(ir-i+1):clamp(ir-i+1),current=clamp(1-Math.abs(ir-i)*1.4);return{x:X(i),y:Y,z:0,w:236,h:250,t:18+current*14,c:blend(dim,C.oz,i===0?1:view),tr:'#8B87E8',side:blend(C.oz,C.ti,.6),side2:blend(C.oz,C.ti,.35),paint:(c,w,h)=>{c.fillStyle=C.pa;c.font='750 40px Archivo';c.fontStretch='semi-expanded';c.textAlign='left';c.textBaseline='alphabetic';c.fillText(d,18,h-20)}}});
  shadows(T,sm);T.forEach(slab);
  const re=K(t,9.45,9.95,easeIn);const ap=a=>K(t,a,a+.5,bounce)*(1-re);
  const ob=[[1,ap(1.35)],[3,ap(2.65)],[4,ap(3.85)]];
  // new sheet
  {const[i,k]=ob[0];if(k>0){const o=sheet(X(i),Y-28,{w:210,h:140,z:32+70*k+Math.sin(t*2.2)*4,k,paint:PDF('E03')});shadows([o],blend(C.oz,C.ti,.5),T[i].t,topFace(T[i]));slab(o)}}
  // closed task
  {const[i,k]=ob[1];if(k>0){const o=sheet(X(i),Y-28,{w:170,h:130,t:8,c:C.ca,z:32+70*k+Math.sin(t*2.2+1)*4,k,paint:(c,w,h)=>{c.strokeStyle=C.ti;c.lineWidth=6;c.strokeRect(26,34,60,60);c.strokeStyle=C.oz;c.lineWidth=13;c.beginPath();c.moveTo(38,62);c.lineTo(56,80);c.lineTo(98,26);c.stroke();c.fillStyle=C.ti;c.fillRect(112,42,42,8);c.fillRect(112,62,34,8);c.fillRect(112,82,42,8)}});shadows([o],blend(C.oz,C.ti,.5),T[i].t,topFace(T[i]));slab(o)}}
  // delivery
  {const[i,k]=ob[2];if(k>0){const o={x:X(i),y:Y-28,z:32+44*k+Math.sin(t*2.2+2)*4,k,w:160,h:116,t:64,c:C.pa,side:blend(C.pa,C.ti,.35),side2:blend(C.pa,C.ti,.15),paint:(c,w,h)=>{c.fillStyle=C.ca;c.fillRect(0,h/2-20,w,40);c.fillStyle=C.ti;c.font='750 30px Archivo';c.textAlign='center';c.textBaseline='middle';c.fillText('Dec 23',w/2,h/2+2)}};shadows([o],blend(C.oz,C.ti,.5),T[i].t,topFace(T[i]));slab(o)}}
  const mv=[[.7,1.3],[1.9,2.6],[3.2,3.8],[9.5,10.3]].reduce((s,[a,b])=>s+(t>a&&t<b?Math.sin(Math.PI*(t-a)/(b-a)):0),0);
  const fi=K(t,5,5.8,bounce)*(1-K(t,8.9,9.4,easeIn));
  {const q=1-K(t,4.9,5.3)+K(t,9,9.4,bounce);if(q>.02){const zz=seq(t,[[0,40],[.7,40],[1.3,108],[3.2,108],[3.8,146],[9.5,146],[10.3,40]]),cc=K(t,.7,1.3)-K(t,9.5,10.3);finder({x:X(0)+ir*262,y:Y-28*cc,z:zz+mv*50,w:mix(276,258,cc)*q,h:mix(290,190,cc)*q,e:15*q,t:8,c:C.ca})}}
  // project card, facing the viewer
  if(fi>0){const x=1130,y=mix(1140,330,fi),w=718,h=560;g.fillStyle='#0a0920';g.fillRect(x+14,y+14,w,h);g.fillStyle=C.pa;g.fillRect(x,y,w,h);g.fillStyle=C.oz;g.fillRect(x,y,w,118);
    textLine('Level 8 Offices',x+36,y+78,54,C.pa,750,'semi-expanded');
    [['Status','In review'],['Next step','Confirm light fixtures'],['Tasks','2 open'],['Contact','Ana, electrical design']].forEach(([a,b],i)=>{const k=K(t,5.6+i*.18,6+i*.18,easeOut);g.save();g.globalAlpha=k;textLine(a,x+36,y+182+i*104,30,'#55536f',500);textLine(b,x+36+(1-k)*40,y+222+i*104,40,C.ti,700);g.restore();if(i)poly([[x+36,y+140+i*104],[x+w-36,y+140+i*104]],null,C.li,2)})}
  const nt=t<1.5?0:t<2.8?1:t<4?2:3;const y=590;
  notice('Your last visit: Monday',72,y,38,C.ca,t,.05,1.05);
  if(t>=1.35)notice(nt===1?'1 change since Monday':nt+' changes since Monday',72,y,38,C.ca,t,1.35,9.4);
  [['E03 exported again',1.6],['Task resolved',2.9],['Set delivered',4.1]].forEach(([s,a],i)=>notice(s,72,y+58+i*50,36,C.pa,t,a,9.4,500));
  tagline('Pick up where','you left off',C.pa)}};
