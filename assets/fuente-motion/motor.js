// Motor de las animaciones: proyección axonométrica sobre canvas 2D.
// Mundo: x a la derecha, y hacia quien mira, z hacia arriba. Todo es función del tiempo.
const C={oz:'#3A33C0',ca:'#FBE37B',ti:'#16143A',pa:'#FFFFFF',li:'#D9D8E6',co:'#CF3417',cs:'#A82508'};
const W=1920,H=1080,cv=document.getElementById('c'),g=cv.getContext('2d');
let cam={a:-.5,e:.7,s:1,x:1200,y:640};
const TAU=Math.PI*2,mix=(a,b,k)=>a+(b-a)*k,lim=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const sal=k=>1-Math.pow(1-k,4), es=k=>k<.5?8*k**4:1-Math.pow(-2*k+2,4)/2, ent=k=>k*k*k;
const reb=k=>k<=0?0:k>=1?1:1+2.2*Math.pow(k-1,3)+1.2*Math.pow(k-1,2);
const lin=k=>k;
const K=(t,a,b,f=es)=>f(lim((t-a)/(b-a)));
// seq(t,[[t0,v0],[t1,v1,ease],...]): mantiene v entre claves iguales
function seq(t,s){let v=s[0][1];for(let i=1;i<s.length;i++){const[a,x]=s[i-1],[b,y,f]=s[i];if(t<=a)return v;
  if(t<b){const k=(f||es)((t-a)/(b-a));return Array.isArray(x)?x.map((q,j)=>mix(q,y[j],k)):mix(x,y,k)}v=y}return v}
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const mezcla=(a,b,k)=>{const A=hex(a),B=hex(b);return'#'+A.map((v,i)=>Math.round(mix(v,B[i],lim(k))).toString(16).padStart(2,'0')).join('')};

function P(x,y,z=0){const ca=Math.cos(cam.a),sa=Math.sin(cam.a),X=x*ca-y*sa,Y=x*sa+y*ca;
  return[cam.x+cam.s*X,cam.y+cam.s*(Y*Math.sin(cam.e)-z*Math.cos(cam.e))]}
const prof=(x,y,z=0)=>(x*Math.sin(cam.a)+y*Math.cos(cam.a))*Math.cos(cam.e)+z*Math.sin(cam.e);
const area=p=>{let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a[0]*b[1]-b[0]*a[1]}return s};
function poli(p,f,s,w=1.6){g.beginPath();p.forEach((q,i)=>i?g.lineTo(...q):g.moveTo(...q));g.closePath();if(f){g.fillStyle=f;g.fill()}if(s){g.strokeStyle=s;g.lineWidth=w;g.lineJoin='round';g.stroke()}}
function casco(p){p=[...p].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const c=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const m=q=>{const r=[];for(const x of q){while(r.length>1&&c(r.at(-2),r.at(-1),x)<=0)r.pop();r.push(x)}r.pop();return r};return m(p).concat(m(p.reverse()))}

// Cuerpo: placa centrada en (x,y,z) con giro gz, inclinación gx y vuelco gy
function ejes(o){const{gz=0,gx=0,gy=0}=o;const R=v=>{let[x,y,z]=v;
    [x,z]=[x*Math.cos(gy)+z*Math.sin(gy),-x*Math.sin(gy)+z*Math.cos(gy)];
    [y,z]=[y*Math.cos(gx)-z*Math.sin(gx),y*Math.sin(gx)+z*Math.cos(gx)];
    [x,y]=[x*Math.cos(gz)-y*Math.sin(gz),x*Math.sin(gz)+y*Math.cos(gz)];return[x,y,z]};
  return[R([1,0,0]),R([0,1,0]),R([0,0,1])]}
function punto(o,E,a,b,c){const s=o.k??1;return[0,1,2].map(i=>[o.x,o.y,o.z||0][i]+s*(a*E[0][i]+b*E[1][i]+c*E[2][i]))}
function esquinas(o){const E=ejes(o),w=o.w/2,h=o.h/2,t=o.t??5;return[0,t].flatMap(c=>[[-w,-h],[w,-h],[w,h],[-w,h]].map(([a,b])=>punto(o,E,a,b,c)))}
const LUZ=[-.55,.42];
function huella(o,zt=0){return casco(esquinas(o).map(([x,y,z])=>P(x+(z-zt)*LUZ[0],y+(z-zt)*LUZ[1],zt)))}
// Sombras de varios cuerpos en un solo trazo, para que no se sumen
function sombras(l,color,zt=0,recorte){g.save();if(recorte){g.beginPath();recorte.forEach((q,i)=>i?g.lineTo(...q):g.moveTo(...q));g.clip()}
  g.beginPath();for(const o of l){if((o.k??1)<.02)continue;let p=huella(o,zt);if(area(p)<0)p=p.reverse();p.forEach((q,i)=>i?g.lineTo(...q):g.moveTo(...q));g.closePath()}g.fillStyle=color;g.fill();g.restore()}
const tapa=o=>{const p=esquinas(o);return p.slice(4).map(q=>P(...q))};
function placa(o){if((o.k??1)<.02)return;const p=esquinas(o).map(q=>P(...q)),tr=o.tr??C.ti,cl=o.c??C.pa,la=o.lado??mezcla(cl,C.ti,.28),lb=o.lado2??mezcla(cl,C.ti,.14);
  g.save();if(o.al!=null)g.globalAlpha=o.al;
  const car=[[0,1,5,4,la],[1,2,6,5,la],[2,3,7,6,lb],[3,0,4,7,la],[3,2,1,0,o.dorso??lb]];
  for(const[a,b,c,d,f]of car){const q=[p[a],p[b],p[c],p[d]];if(area(q)>0)poli(q,f,tr,o.gr??1.6)}
  const q=p.slice(4);if(area(q)>0){poli(q,cl,tr,o.gr??1.6);if(o.pinta){sobre(o,o.pinta)}}
  g.restore()}
// Dibuja en la cara superior, en unidades de la placa, con origen en su esquina
function sobre(o,f){const E=ejes(o),t=o.t??5,A=P(...punto(o,E,-o.w/2,-o.h/2,t)),B=P(...punto(o,E,o.w/2,-o.h/2,t)),D=P(...punto(o,E,-o.w/2,o.h/2,t));
  g.save();g.transform((B[0]-A[0])/o.w,(B[1]-A[1])/o.w,(D[0]-A[0])/o.h,(D[1]-A[1])/o.h,A[0],A[1]);g.letterSpacing='0px';g.fontStretch='semi-expanded';f(g,o.w,o.h);g.restore()}
// Prisma de base poligonal (visor, carpetas)
function prisma(o,pts){const E=ejes(o),t=o.t??5,b=pts.map(([a,c])=>P(...punto(o,E,a,c,0))),u=pts.map(([a,c])=>P(...punto(o,E,a,c,t)));
  const cl=o.c,l=[];for(let i=0;i<pts.length;i++){const j=(i+1)%pts.length,q=[b[j],b[i],u[i],u[j]];if(area(q)<0)continue;l.push([q,(b[i][1]+b[j][1])/2])}
  if(t*Math.cos(cam.e)>.5){l.sort((a,b)=>a[1]-b[1]).forEach(([q])=>poli(q,o.lado??mezcla(cl,C.ti,.4),o.tr,o.gr??1.4))}poli(u,cl,o.tr,o.gr??1.4)}
const visorPts=(w,h,e)=>{const x=-w/2,y=-h/2;return[[[x,y],[-x,y],[-x,y+e],[x+e,y+e],[x+e,y+h*7/12],[x,y+h*7/12]],[[-x-e,y+h*5/12],[-x,y+h*5/12],[-x,-y],[x,-y],[x,-y-e],[-x-e,-y-e]]]};
function visor(o){for(const p of visorPts(o.w,o.h,o.e??12))prisma({t:8,...o},p)}
function sombraVisor(o,color,zt=0,recorte){const E=ejes(o);g.save();if(recorte){g.beginPath();recorte.forEach((q,i)=>i?g.lineTo(...q):g.moveTo(...q));g.clip()}g.fillStyle=color;for(const p of visorPts(o.w,o.h,o.e??12)){const q=p.map(([a,b])=>{const[x,y,z]=punto(o,E,a,b,0);return P(x+(z-zt)*LUZ[0],y+(z-zt)*LUZ[1],zt)});poli(q,color)}g.restore()}

// Texto
function letra(tam,peso=750,ancho='semi-expanded',esp=0){g.font=`${peso} ${tam}px Archivo`;g.fontStretch=ancho;g.letterSpacing=esp+'px';g.textBaseline='alphabetic';g.textAlign='left'}
function titulo(s,color,tam=400){letra(tam,800,'expanded',-tam*.035);g.fillStyle=color;const m=g.measureText(s);g.fillText(s,72-m.actualBoundingBoxLeft*-1-0,tam*.72+66)}
function lema(l1,l2,color){letra(48,650,'semi-expanded',-.5);g.fillStyle=color;g.fillText(l1,72,956);g.fillText(l2,72,1014)}
function linea(s,x,y,tam,color,peso=650,ancho='normal'){letra(tam,peso,ancho);g.fillStyle=color;g.fillText(s,x,y);return g.measureText(s).width}
// Aviso que entra desde abajo dentro de su renglón
function aviso(s,x,y,tam,color,t,a,b,peso=650,ancho='normal'){const k=K(t,a,a+.35,sal),q=K(t,b,b+.25,ent);if(t<a||t>b+.25)return;g.save();g.beginPath();g.rect(x-6,y-tam,1300,tam*1.32);g.clip();linea(s,x,y+(1-k)*tam*1.3-q*tam*1.3,tam,color,peso,ancho);g.restore()}
function fondo(c,reja,paso=80){g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;g.fillStyle=c;g.fillRect(0,0,W,H);if(reja){g.strokeStyle=reja;g.lineWidth=1.5;g.beginPath();
  for(let i=-30;i<=30;i++){let a=P(i*paso,-2400),b=P(i*paso,2400);g.moveTo(...a);g.lineTo(...b);a=P(-2400,i*paso);b=P(2400,i*paso);g.moveTo(...a);g.lineTo(...b)}g.stroke()}}

// Lámina: planta ficticia. tipo cambia lo que se dibuja encima
function plano(o={}){const{cod='E03',tipo='E03',lin=C.ti,ac=C.oz,pap=null,caj=C.ti,cajt=C.pa,puerta=0,tab=0,extra=1,muros=1,marco=1,etiqueta=1}=o;
 return(c,w,h)=>{c.save();c.scale(w/300,h/200);if(pap){c.fillStyle=pap;c.fillRect(0,0,300,200)}
  const R=(x,y,a,b,f)=>{c.fillStyle=f;c.fillRect(x,y,a,b)},L=(p,s,gr,d)=>{c.beginPath();p.forEach((q,i)=>i?c.lineTo(...q):c.moveTo(...q));c.strokeStyle=s;c.lineWidth=gr;c.setLineDash(d||[]);c.lineCap='butt';c.lineJoin='miter';c.stroke();c.setLineDash([])},
   O=(x,y,r,s,gr,f)=>{c.beginPath();c.arc(x,y,r,0,TAU);if(f){c.fillStyle=f;c.fill()}if(s){c.strokeStyle=s;c.lineWidth=gr;c.stroke()}};
  if(marco){c.strokeStyle=lin;c.lineWidth=1.4;c.strokeRect(8,8,284,184);
   L([[236,8],[236,192]],lin,1);for(let i=0;i<7;i++)L([[242,96+i*9],[242+[44,36,44,28,40,44,22][i],96+i*9]],lin,1.1)
   c.save();c.translate(243,17);c.scale(1.9,1.9);c.fillStyle=ac;c.beginPath();for(const p of['M0 0H12V2H2V7H0Z','M10 5H12V12H0V10H10Z','M3 4H9V8H3Z'])c.fill(new Path2D(p));c.restore()}
  if(tipo==='E00'){R(20,22,204,112,ac);R(34,40,120,14,C.pa);R(34,62,84,14,C.pa);R(34,112,58,5,C.ca);for(let i=0;i<4;i++)L([[20,148+i*9],[20+[190,160,204,120][i],148+i*9]],lin,1.6)}
  else if(tipo==='E01'){L([[40,26],[40,170]],lin,2.4);for(let i=0;i<6;i++){const y=40+i*22;L([[40,y],[96,y]],lin,1.6);R(62,y-5,12,10,pap||C.pa);c.strokeStyle=ac;c.lineWidth=1.8;c.strokeRect(62,y-5,12,10);O(100,y,4,ac,1.8)}
   for(let k=0;k<2;k++){const y=26+k*80;R(126,y,96,10,ac);for(let i=1;i<7;i++)L([[126,y+10+i*9],[222,y+10+i*9]],lin,.8);for(const x of[126,150,190,222])L([[x,y],[x,y+64]],lin,.8)}}
  else{ if(muros){const m=3.6;
    L([[22,24],[222,24],[222,176],[150,176]],lin,m);L([[126,176],[22,176],[22,22.2]],lin,m);
    L([[96,24],[96,64]],lin,m);L([[96,88],[96,112],[60,112]],lin,m);L([[36,112],[22,112]],lin,m);
    L([[160,24],[160,96],[178,96]],lin,m);L([[202,96],[222,96]],lin,m);
    // puertas: la del cuarto (puerta 0..1) puede girar de lado
    c.strokeStyle=lin;c.lineWidth=1.3;c.beginPath();c.moveTo(96,64);c.lineTo(120,64);c.arc(96,64,24,0,Math.PI/2);c.stroke();
    c.beginPath();c.moveTo(126,176);c.lineTo(126,152);c.arc(126,176,24,-Math.PI/2,0);c.stroke();
    const an=mix(-1,1,puerta);c.beginPath();c.moveTo(178,96);c.lineTo(178,96+24*an);c.save();c.translate(178,96);c.scale(1,an||.001);c.moveTo(0,24);c.arc(0,0,24,Math.PI/2,0,true);c.restore();c.stroke();
    L([[36,112],[36,136]],lin,1.3);c.beginPath();c.arc(36,112,24,0,Math.PI/2);c.stroke()}
   if(tipo==='E02'){const l=[[44,48],[74,48],[44,84],[74,84],[116,48],[140,48],[176,44],[204,44],[176,72],[204,72],[52,146],[88,146],[132,120],[176,130],[204,130],[176,156],[204,156]];
     L([[44,48],[74,48],[74,84],[44,84]],ac,1.2,[4,3]);L([[176,44],[204,44],[204,72],[176,72]],ac,1.2,[4,3]);L([[176,130],[204,130],[204,156],[176,156]],ac,1.2,[4,3]);
     for(const[x,y]of l){R(x-6,y-6,12,12,ac)}}
   else if(tipo==='E04'||tipo==='E05'){for(const[x,y]of[[46,60],[124,44],[190,60],[60,146],[124,130],[196,140]]){c.beginPath();c.moveTo(x,y-8);c.lineTo(x+8,y+6);c.lineTo(x-8,y+6);c.closePath();if(tipo==='E04'){c.fillStyle=ac;c.fill()}else{c.strokeStyle=ac;c.lineWidth=2;c.stroke();O(x,y+1,1.8,null,0,ac)}}L([[46,60],[124,44],[190,60],[196,140],[124,130],[60,146]],ac,1.1,[5,3])}
   else if(tipo==='E06'||tipo==='E07'){L([[34,38],[84,38],[84,76]],ac,7);L([[110,150],[206,150],[206,112]],ac,7);L([[174,38],[208,38],[208,84]],ac,7);for(const[x,y]of[[34,38],[110,150],[174,38]]){R(x-8,y-8,16,16,ac)}}
   else{const s=[[30,60,0],[56,32,1],[126,32,1],[88,100,2],[152,60,2],[190,32,1],[214,70,2],[30,150,0],[70,168,3],[214,140,2],[180,168,3]];if(extra)s.push([110,120,1]);
     L([[30,60],[56,32]],ac,1.2,[4,3]);L([[190,32],[214,70]],ac,1.2,[4,3]);L([[180,168],[214,140]],ac,1.2,[4,3]);L([[30,150],[70,168]],ac,1.2,[4,3]);
     for(const[x,y]of s){O(x,y,5,ac,1.9,pap);L([[x-2.2,y-8],[x-2.2,y+8]],ac,1.7);L([[x+2.2,y-8],[x+2.2,y+8]],ac,1.7)}
     const tx=mix(28,188,tab),ty=mix(94,106,tab);R(tx,ty,26,9,ac)}}
  if(etiqueta){R(222,164,78,36,caj);c.font='750 27px Archivo';c.fontStretch='semi-expanded';c.letterSpacing='0px';c.textAlign='center';c.textBaseline='middle';c.fillStyle=cajt;c.fillText(cod,261,183.5)}
  if(o.esq>0){const d=62*o.esq;R(300-d,-1,d+1,d+1,o.esqf||C.pa);c.beginPath();c.moveTo(300-d,0);c.lineTo(300,d);c.lineTo(300-d,d);c.closePath();c.fillStyle=C.co;c.fill()}
  c.restore();o.luego&&o.luego(c,w,h)}}
const PDF=(cod,o={})=>plano({cod,tipo:cod,pap:C.pa,...o});
const DWG=(cod,o={})=>plano({cod,tipo:cod,pap:C.ti,lin:'#FFFFFF',ac:'#B3AFFF',caj:C.pa,cajt:C.ti,...o});
const hoja=(x,y,o={})=>({x,y,z:0,w:300,h:200,t:5,c:C.pa,...o});
const dwg=(x,y,o={})=>({x,y,z:0,w:300,h:200,t:5,c:C.ti,tr:'#8B87E8',lado:C.ti,lado2:C.ti,...o});
const ESC={};
