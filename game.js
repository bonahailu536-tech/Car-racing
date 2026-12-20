'use strict';
/* FOUR-CAR CHAMPIONSHIP - Three.js mobile racing game (single file: tracks, physics, AI, controls, audio, UI) */
const $=s=>document.querySelector(s);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const S=Object.assign({sens:1,mode:'tilt',inv:false,mute:false,diff:1,cam:0,car:0,track:0},JSON.parse(localStorage.getItem('fcc_set')||'{}'));
const REC=JSON.parse(localStorage.getItem('fcc_rec')||'{}');
const persist=()=>{localStorage.setItem('fcc_set',JSON.stringify(S));localStorage.setItem('fcc_rec',JSON.stringify(REC))};
const fmt=t=>{const m=Math.floor(t/60),s=t-m*60;return m+':'+(s<10?'0':'')+s.toFixed(2)};
const toast=m=>{const e=$('#toast');e.textContent=m;e.style.opacity=1;clearTimeout(toast.t);toast.t=setTimeout(()=>e.style.opacity=0,2500)};

/* ---------- TRACKS (closed Catmull-Rom splines, x/z in metres) ---------- */
const TRACKS=[
 {name:'Beginner Circuit',laps:3,w:18,sky:0x8cc8ff,grass:0x3f8f3a,pts:[[0,0],[150,-20],[260,60],[240,200],[110,260],[-40,230],[-110,120],[-70,20]]},
 {name:'City Racing Circuit',laps:3,w:15,sky:0x9fb4d0,grass:0x6b6f73,pts:[[0,0],[120,0],[180,-60],[260,-60],[300,20],[260,100],[180,120],[150,190],[60,210],[-20,160],[-30,80]]},
 {name:'Grand Prix Circuit',laps:2,w:16,sky:0x6fb0ee,grass:0x2f7d32,pts:[[0,0],[180,0],[300,-40],[380,40],[330,130],[220,110],[200,200],[290,280],[200,350],[60,320],[-40,250],[-120,260],[-180,170],[-100,90],[-40,40]]}
];
const CARS=[{n:'Sky Bull',c:0x35b8f0},{n:'Rosso',c:0xe01818},{n:'Toxic',c:0x6be020},{n:'Cobalt',c:0x1f3fd0}];
const GRIP=30, PMAX=64;

/* ---------- AUDIO ---------- */
const AU={c:null,on:false,
 init(){ if(this.c){ if(this.c.state==='suspended')this.c.resume(); return; }
  const C=window.AudioContext||window.webkitAudioContext; if(!C)return; const c=this.c=new C();
  this.m=c.createGain(); this.m.gain.value=S.mute?0:1; this.m.connect(c.destination);
  this.eo=c.createOscillator(); this.eo.type='sawtooth'; this.ef=c.createBiquadFilter(); this.ef.type='lowpass'; this.ef.frequency.value=700;
  this.eg=c.createGain(); this.eg.gain.value=0; this.eo.connect(this.ef); this.ef.connect(this.eg); this.eg.connect(this.m); this.eo.start();
  const b=c.createBuffer(1,c.sampleRate,c.sampleRate),d=b.getChannelData(0); for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1; this.nb=b;
  const sn=c.createBufferSource(); sn.buffer=b; sn.loop=true; const sf=c.createBiquadFilter(); sf.type='bandpass'; sf.frequency.value=2000;
  this.sg=c.createGain(); this.sg.gain.value=0; sn.connect(sf); sf.connect(this.sg); this.sg.connect(this.m); sn.start();
  let st=0; const bass=[55,55,82.4,55,65.4,65.4,98,73.4], lead=[220,0,277,330,0,293,247,0];
  setInterval(()=>{ if(!this.on||S.mute)return; const t=c.currentTime;
   [[bass[st%8],'triangle',.12],[lead[st%8],'square',.03]].forEach(([f,ty,v])=>{ if(!f)return; const o=c.createOscillator(),g=c.createGain(); o.type=ty; o.frequency.value=f;
    g.gain.setValueAtTime(v,t); g.gain.exponentialRampToValueAtTime(.001,t+.2); o.connect(g); g.connect(this.m); o.start(t); o.stop(t+.22); });
   st++; },230);
 },
 update(rpm,thr,slip){ if(!this.c)return; const t=this.c.currentTime;
  this.eo.frequency.setTargetAtTime(55+rpm*190,t,.05); this.ef.frequency.setTargetAtTime(400+rpm*1400,t,.05);
  this.eg.gain.setTargetAtTime(this.on?(.05+.07*thr):0,t,.08); this.sg.gain.setTargetAtTime(this.on?slip*.12:0,t,.05); },
 bump(){ if(!this.c||S.mute)return; const c=this.c,s=c.createBufferSource(),g=c.createGain(),f=c.createBiquadFilter(); s.buffer=this.nb; f.type='lowpass'; f.frequency.value=500;
  g.gain.setValueAtTime(.6,c.currentTime); g.gain.exponentialRampToValueAtTime(.001,c.currentTime+.25); s.connect(f); f.connect(g); g.connect(this.m); s.start(); s.stop(c.currentTime+.3); },
 mute(){ if(this.m)this.m.gain.value=S.mute?0:1; }
};

/* ---------- INPUT ---------- */
const IN={gas:0,brk:0,l:0,r:0,roll:0,cal:0,tiltOK:false,tiltOn:false};
function hold(el,k){ const on=e=>{e.preventDefault();IN[k]=1;AU.init()}, off=e=>{e.preventDefault();IN[k]=0};
 el.addEventListener('pointerdown',on); ['pointerup','pointercancel','pointerleave'].forEach(n=>el.addEventListener(n,off)); }
hold($('#bGas'),'gas'); hold($('#bBrake'),'brk'); hold($('#bL'),'l'); hold($('#bR'),'r');
const KEYS={ArrowUp:'gas',w:'gas',ArrowDown:'brk',s:'brk',' ':'brk',ArrowLeft:'l',a:'l',ArrowRight:'r',d:'r'};
addEventListener('keydown',e=>{const k=KEYS[e.key];if(k){IN[k]=1;AU.init();e.preventDefault()} if(e.key==='c')cycleCam(); if(e.key==='p')G.state==='race'?pause():resume();});
addEventListener('keyup',e=>{const k=KEYS[e.key];if(k)IN[k]=0});
function onMotion(e){ const g=e.accelerationIncludingGravity; if(!g||g.x==null||g.y==null)return;
 const a=((screen.orientation&&screen.orientation.angle)||window.orientation||0)%360; let r;
 if(a===90||a===-270)r=Math.atan2(g.y,g.x); else if(a===270||a===-90)r=Math.atan2(-g.y,-g.x); else if(a===180)r=Math.atan2(g.x,-g.y); else r=Math.atan2(-g.x,g.y);
 IN.roll=r*57.2958; IN.tiltOK=true; }
async function enableTilt(){ if(IN.tiltOn)return; try{
  if(window.DeviceMotionEvent&&typeof DeviceMotionEvent.requestPermission==='function'){ const r=await DeviceMotionEvent.requestPermission(); if(r!=='granted')throw 0; }
  if(window.DeviceOrientationEvent&&typeof DeviceOrientationEvent.requestPermission==='function'){ try{await DeviceOrientationEvent.requestPermission()}catch(e){} }
  addEventListener('devicemotion',onMotion); IN.tiltOn=true;
  await new Promise(r=>setTimeout(r,700)); if(!IN.tiltOK)throw 0; IN.cal=IN.roll;
 }catch(e){ S.mode='touch'; syncSettings(); persist(); toast('Motion sensors unavailable or denied - using touch steering'); } }
function calibrate(){ if(IN.tiltOK){IN.cal=IN.roll;toast('Tilt calibrated')} else toast('No tilt sensor data yet'); }
function getSteer(){ let v=IN.r-IN.l;
 if(S.mode==='tilt'&&IN.tiltOK){ let d=IN.roll-IN.cal; d=((d+540)%360)-180; const dz=2;
  if(Math.abs(d)>dz){ let t=clamp((Math.abs(d)-dz)/(30/S.sens),0,1)*Math.sign(d); v+=S.inv?-t:t; } }
 return clamp(v,-1,1); }

/* ---------- THREE.JS SETUP ---------- */
const renderer=new THREE.WebGLRenderer({canvas:$('#gl'),antialias:false,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5)); renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.BasicShadowMap;
const scene=new THREE.Scene(); const cam=new THREE.PerspectiveCamera(65,1,.5,900);
scene.add(new THREE.HemisphereLight(0xffffff,0x556655,.75));
const sun=new THREE.DirectionalLight(0xfff2d8,.85); sun.castShadow=true; sun.shadow.mapSize.set(1024,1024);
Object.assign(sun.shadow.camera,{left:-45,right:45,top:45,bottom:-45,near:1,far:260}); scene.add(sun,sun.target);
const ground=new THREE.Mesh(new THREE.PlaneGeometry(3000,3000),new THREE.MeshLambertMaterial({color:0x3f8f3a})); ground.rotation.x=-Math.PI/2; ground.position.y=-.05; ground.receiveShadow=true; scene.add(ground);
function resize(){ renderer.setSize(innerWidth,innerHeight,false); cam.aspect=innerWidth/innerHeight; cam.updateProjectionMatrix(); }
addEventListener('resize',resize); addEventListener('orientationchange',()=>setTimeout(resize,300)); resize();

/* ---------- TRACK BUILD ---------- */
let TG=null,N=0,L=0,DS=0,W=16,P=[],TN=[],TT=[],K=[],mapImg=null,mapB=null,gantry=null,TR=null;
const Q={x:0,z:0,tx:0,tz:0,nx:0,nz:0,k:0};
function at(s){ const u=(((s%L)+L)%L)/DS,i0=Math.floor(u),f=u-i0,i=i0%N,j=(i+1)%N;
 Q.x=P[i].x+(P[j].x-P[i].x)*f; Q.z=P[i].z+(P[j].z-P[i].z)*f;
 let tx=TT[i].x+(TT[j].x-TT[i].x)*f,tz=TT[i].z+(TT[j].z-TT[i].z)*f; const m=Math.hypot(tx,tz)||1; Q.tx=tx/m; Q.tz=tz/m; Q.nx=-Q.tz; Q.nz=Q.tx; Q.k=K[i]; return Q; }
function strip(f,col){ const pos=[],cl=[],idx=[],c=new THREE.Color(); let vi=0;
 for(let i=0;i<N;i++){ const h=col(i); if(h===null)continue; const A=f(i),B=f((i+1)%N); pos.push(...A,...B); c.setHex(h); for(let k=0;k<4;k++)cl.push(c.r,c.g,c.b);
  idx.push(vi,vi+1,vi+2,vi+1,vi+3,vi+2); vi+=4; }
 const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('color',new THREE.Float32BufferAttribute(cl,3)); g.setIndex(idx); g.computeVertexNormals();
 const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide})); m.receiveShadow=true; TG.add(m); return m; }
const flat=(a,b,y)=>i=>[P[i].x+TN[i].x*a,y,P[i].z+TN[i].z*a,P[i].x+TN[i].x*b,y,P[i].z+TN[i].z*b];
const wall=(o,h)=>i=>[P[i].x+TN[i].x*o,0,P[i].z+TN[i].z*o,P[i].x+TN[i].x*o,h,P[i].z+TN[i].z*o];
function canvasTex(w,h,fn){ const c=document.createElement('canvas'); c.width=w; c.height=h; fn(c.getContext('2d'),w,h); return new THREE.CanvasTexture(c); }
function buildTrack(t){
 if(TG){ scene.remove(TG); TG.traverse(o=>{if(o.geometry)o.geometry.dispose()}); }
 TG=new THREE.Group(); scene.add(TG); TR=t; W=t.w;
 const curve=new THREE.CatmullRomCurve3(t.pts.map(p=>new THREE.Vector3(p[0],0,p[1])),true,'catmullrom',.5);
 const len=curve.getLength(); N=Math.round(len/3); P=curve.getSpacedPoints(N).slice(0,N); DS=len/N; L=DS*N;
 TT=P.map((p,i)=>{const q=P[(i+1)%N],x=q.x-p.x,z=q.z-p.z,m=Math.hypot(x,z);return{x:x/m,z:z/m}});
 TN=TT.map(t=>({x:-t.z,z:t.x}));
 const raw=TT.map((t,i)=>{const u=TT[(i+1)%N];return(t.x*u.z-t.z*u.x)/DS});
 K=raw.map((_,i)=>{let s=0;for(let j=-4;j<=4;j++)s+=raw[(i+j+N)%N];return s/9});
 scene.background=new THREE.Color(t.sky); scene.fog=new THREE.Fog(t.sky,180,650); ground.material.color.setHex(t.grass);
 const h=W/2;
 strip(flat(-h,h,.02),()=>0x35353b);
 strip(flat(-h-1.3,-h,.05),i=>i%4<2?0xe02020:0xffffff); strip(flat(h,h+1.3,.05),i=>i%4<2?0xe02020:0xffffff);
 strip(flat(-h+.3,-h+.7,.08),()=>0xffffff); strip(flat(h-.7,h-.3,.08),()=>0xffffff);
 strip(flat(-.15,.15,.08),i=>i%6<3?0xffffff:null);
 strip(flat(-h,h,.09),i=>i===0?0xffffff:i===1?0x111111:null);
 strip(wall(-h-2.4,1.1),i=>i%8<4?0xb8b8c0:0x888894); strip(wall(h+2.4,1.1),i=>i%8<4?0xb8b8c0:0x888894);
 // roadside ads
 const names=['TURBO','NOVA OIL','VELOCITY','BONA RACING','APEX TIRES','HYPER'], cols=['#d81e1e','#1c64d8','#f0a000','#139a4a','#7b2fd0','#222'];
 const adM=names.map((n,k)=>new THREE.MeshBasicMaterial({map:canvasTex(256,48,(g,w,hh)=>{g.fillStyle=cols[k];g.fillRect(0,0,w,hh);g.fillStyle='#fff';g.font='bold 32px sans-serif';g.textAlign='center';g.fillText(n,w/2,36)})}));
 const adG=new THREE.PlaneGeometry(10,1.1); let ai=0;
 for(let i=6;i<N;i+=12,ai++){ const side=ai%2?1:-1,m=new THREE.Mesh(adG,adM[ai%adM.length]),o=side*(h+2.35);
  m.position.set(P[i].x+TN[i].x*o,.65,P[i].z+TN[i].z*o); m.rotation.y=Math.atan2(-side*TN[i].x,-side*TN[i].z); TG.add(m); }
 // stands
 const crowd=canvasTex(128,32,(g,w,hh)=>{g.fillStyle='#444';g.fillRect(0,0,w,hh);for(let i=0;i<500;i++){g.fillStyle='hsl('+(Math.random()*360|0)+',70%,55%)';g.fillRect(Math.random()*w,Math.random()*hh,3,3)}});
 const sd=at(30), sa=Math.atan2(-sd.tx,-sd.tz);
 [[-1],[1]].forEach(([sg],k)=>{ for(let r=0;r<3;r++){ const b=new THREE.Mesh(new THREE.BoxGeometry(46,2.5+r*2.5,5),new THREE.MeshLambertMaterial({map:crowd}));
  const o=sg*(h+14+r*5); b.position.set(sd.x+sd.nx*o,(2.5+r*2.5)/2,sd.z+sd.nz*o); b.rotation.y=sa; b.castShadow=true; TG.add(b); } });
 // start gantry + lights
 const s0=at(0); gantry=new THREE.Group(); gantry.position.set(s0.x,0,s0.z); gantry.rotation.y=Math.atan2(-s0.tx,-s0.tz);
 const mt=new THREE.MeshLambertMaterial({color:0x222233});
 [-1,1].forEach(sg=>{const p=new THREE.Mesh(new THREE.CylinderGeometry(.35,.4,8,8),mt);p.position.set(sg*(h+2.5),4,0);gantry.add(p)});
 const bar=new THREE.Mesh(new THREE.BoxGeometry(W+6,1.4,.8),mt); bar.position.y=8; gantry.add(bar);
 gantry.lights=[-2.5,0,2.5].map(x=>{const l=new THREE.Mesh(new THREE.SphereGeometry(.5,10,8),new THREE.MeshBasicMaterial({color:0x330000}));l.position.set(x,8,.6);gantry.add(l);return l});
 TG.add(gantry);
 // trees
 const cone=new THREE.InstancedMesh(new THREE.ConeGeometry(2.4,7,6),new THREE.MeshLambertMaterial({color:0x1f6b2a}),150);
 const trunk=new THREE.InstancedMesh(new THREE.CylinderGeometry(.4,.5,2.5,5),new THREE.MeshLambertMaterial({color:0x5b3a1e}),150);
 let minX=1e9,maxX=-1e9,minZ=1e9,maxZ=-1e9; P.forEach(p=>{minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minZ=Math.min(minZ,p.z);maxZ=Math.max(maxZ,p.z)});
 mapB={minX,maxX,minZ,maxZ}; const d=new THREE.Object3D(); let seed=7; const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
 for(let n=0;n<150;){ const x=minX-80+rnd()*(maxX-minX+160),z=minZ-80+rnd()*(maxZ-minZ+160); let ok=true;
  for(let i=0;i<N;i+=3){const dx=P[i].x-x,dz=P[i].z-z; if(dx*dx+dz*dz<(h+16)**2){ok=false;break}}
  if(!ok)continue; const sc=.8+rnd()*.8; d.position.set(x,5.5*sc*.5+1.2,z); d.scale.set(sc,sc,sc); d.updateMatrix(); cone.setMatrixAt(n,d.matrix);
  d.position.y=1.25*sc; d.updateMatrix(); trunk.setMatrixAt(n,d.matrix); n++; }
 TG.add(cone,trunk);
 // minimap
 const mc=document.createElement('canvas'); mc.width=mc.height=120; const g=mc.getContext('2d'); g.strokeStyle='#fff'; g.lineWidth=4; g.lineJoin='round'; g.beginPath();
 P.forEach((p,i)=>{const [x,y]=mm(p.x,p.z); i?g.lineTo(x,y):g.moveTo(x,y)}); g.closePath(); g.stroke(); mapImg=mc;
}
function mm(x,z){ const sc=100/Math.max(mapB.maxX-mapB.minX,mapB.maxZ-mapB.minZ); return [10+(x-mapB.minX)*sc,10+(z-mapB.minZ)*sc]; }

/* ---------- CARS ---------- */
let G={state:'menu',t:0,cars:[],cd:0,laps:3,endAt:0,bump:0,frame:0};
const gB=new THREE.BoxGeometry(1,1,1), gW=new THREE.CylinderGeometry(.42,.42,.35,10);
function box(w,h,d,x,y,z,mat,par){ const m=new THREE.Mesh(gB,mat); m.scale.set(w,h,d); m.position.set(x,y,z); m.castShadow=true; par.add(m); return m; }
function makeCar(col){ const g=new THREE.Group(), body=new THREE.MeshLambertMaterial({color:col}), dark=new THREE.MeshLambertMaterial({color:0x101418}),
  glass=new THREE.MeshLambertMaterial({color:0x223344}), lamp=new THREE.MeshBasicMaterial({color:0xfff6c0}), tail=new THREE.MeshBasicMaterial({color:0xff2020}), acc=new THREE.MeshLambertMaterial({color:0xff7a00});
 box(2,.5,4.4,0,.55,0,body,g); box(1.9,.28,1.6,0,.42,-2.3,body,g); box(1.5,.2,1.2,0,.75,-1.7,body,g);
 box(1.45,.5,1.7,0,1,.3,glass,g); box(1.3,.12,1.5,0,1.28,.3,body,g);
 box(2.1,.1,.4,0,.25,-2.9,acc,g); box(2.1,.1,.5,0,1.15,2.2,dark,g); box(.12,.4,.12,-.8,.95,2.2,dark,g); box(.12,.4,.12,.8,.95,2.2,dark,g);
 box(.4,.12,.15,-.7,.62,-2.35,lamp,g); box(.4,.12,.15,.7,.62,-2.35,lamp,g); box(.4,.1,.1,-.7,.7,2.22,tail,g); box(.4,.1,.1,.7,.7,2.22,tail,g);
 [[-1.05,-1.4],[1.05,-1.4],[-1.05,1.4],[1.05,1.4]].forEach(([x,z])=>{ const w=new THREE.Mesh(gW,dark); w.rotation.z=Math.PI/2; w.position.set(x,.42,z); w.castShadow=true; g.add(w); });
 return g; }
function setupScene(){
 G.cars.forEach(c=>scene.remove(c.mesh)); const t=TRACKS[S.track]; buildTrack(t); G.laps=t.laps; G.cars=[];
 const others=[0,1,2,3].filter(i=>i!==S.car), dm=[.9,.96,1][S.diff];
 const cfg=[{n:CARS[S.car].n+' (You)',c:CARS[S.car].c,p:true},
  {n:CARS[others[0]].n+' AI',c:CARS[others[0]].c,sk:1.0,pref:-3,agg:1.0},
  {n:CARS[others[1]].n+' AI',c:CARS[others[1]].c,sk:.97,pref:0,agg:.6},
  {n:CARS[others[2]].n+' AI',c:CARS[others[2]].c,sk:.94,pref:3,agg:.8}];
 const grid=[[-8,-3],[-8,3],[-16,-3],[-16,3]]; const order=[2,0,1,3]; // player starts 3rd
 cfg.forEach((o,i)=>{ const gi=order[i], c={name:o.n,isP:!!o.p,mesh:makeCar(o.c),s:grid[gi][0],d:grid[gi][1],v:0,yaw:0,steer:0,thr:0,brk:0,fin:null,
   vmax:o.p?PMAX:62*o.sk*dm,skill:o.p?1:(.88+.12*dm*o.sk),pref:o.pref||0,agg:o.agg||0,auto:false,slip:0};
  scene.add(c.mesh); G.cars.push(c); place(c); });
 G.player=G.cars[0]; G.t=0; G.endAt=0; $('#fx').style.opacity=0;
 gantry.lights.forEach(l=>l.material.color.setHex(0x330000));
}
function place(c){ const q=at(c.s); c.mesh.position.set(q.x+q.nx*c.d,0,q.z+q.nz*c.d); c.mesh.rotation.y=Math.atan2(-q.tx,-q.tz)-c.yaw; c.px=q.tx; c.pz=q.tz; }

/* ---------- PHYSICS + AI ---------- */
function physics(c,dt,thr,brk,steer){
 const q=at(c.s), off=Math.abs(c.d)>W/2+.3; let vm=c.vmax*(off?.45:1);
 let a=thr*26*(1-c.v/vm)-brk*34-.5-.0006*c.v*c.v; if(c.v>vm)a-=(c.v-vm)*1.5;
 c.v=Math.max(0,c.v+a*dt); const kk=Math.abs(q.k), lat=c.v*c.v*kk; let slip=0;
 if(c.isP&&!c.auto&&lat>GRIP){ const ex=lat-GRIP; c.d-=Math.sign(q.k)*ex*.25*dt; c.v*=1-Math.min(.5,ex*.004)*dt*10; slip=Math.min(1,ex/12); }
 c.d+=steer*9*Math.min(1,c.v/18)*dt;
 const lim=W/2+1.5; if(Math.abs(c.d)>lim){ if(c.v>15&&c.isP&&G.bump<=0){AU.bump();G.bump=.4} c.d=Math.sign(c.d)*lim; c.v*=1-2.2*dt; }
 c.s+=c.v*dt; c.slip=Math.max(slip,Math.abs(steer)>.7&&c.v>30?.5:0);
 const wy=steer*.3+(c.isP?0:0); c.yaw+=(wy-c.yaw)*Math.min(1,8*dt);
}
function ai(c,dt){
 let kmax=0; for(let i=0;i<5;i++){const k=Math.abs(at(c.s+8+i*14).k); if(k>kmax)kmax=k}
 let target=Math.min(c.vmax,Math.sqrt(GRIP*c.skill/Math.max(kmax,1e-4)));
 const kf=at(c.s+25).k; let lane=c.pref*.7+Math.sign(kf)*Math.min(1,Math.abs(kf)*70)*3;
 for(const o of G.cars){ if(o===c)continue; const ds=((o.s-c.s+L/2)%L+L)%L-L/2, dd=o.d-c.d;
  if(ds>0&&ds<24&&Math.abs(dd)<3){ lane=o.d+(c.d>=o.d?3.2:-3.2); if(ds<10*(1.4-c.agg*.5))target=Math.min(target,o.v*(1+.03*c.agg)); }
  else if(ds<0&&ds>-8&&Math.abs(dd)<2.6) lane+=Math.sign(c.d-o.d||1)*.6; }
 lane=clamp(lane,-W/2+1.8,W/2-1.8); const dl=lane-c.d, steer=clamp(dl*.6,-1,1);
 const thr=c.v<target?1:0, brk=c.v>target?clamp((c.v-target)*.25,0,1):0;
 physics(c,dt,thr,brk,steer*Math.min(1,.65)); c.yaw=clamp(dl*.07,-.3,.3)*.5+c.yaw*.5;
}
function collide(){
 const cs=G.cars; for(let i=0;i<4;i++)for(let j=i+1;j<4;j++){ const a=cs[i],b=cs[j], ds=((b.s-a.s+L/2)%L+L)%L-L/2, dd=b.d-a.d;
  if(Math.abs(ds)<4.6&&Math.abs(dd)<2.1){ const sg=Math.sign(dd)||1, ov=(2.1-Math.abs(dd))*.5; a.d-=sg*ov; b.d+=sg*ov;
   const fr=ds>0?b:a, re=ds>0?a:b; re.v=Math.min(re.v,fr.v*.97); const push=(4.6-Math.abs(ds))*.5; re.s-=push; fr.s+=push*.3;
   if((a.isP||b.isP)&&G.bump<=0){AU.bump();G.bump=.4} } } }
function ranking(){ return G.cars.slice().sort((a,b)=>(a.fin!==null&&b.fin!==null)?a.fin-b.fin:a.fin!==null?-1:b.fin!==null?1:b.s-a.s); }

/* ---------- RACE FLOW ---------- */
async function startRace(){
 AU.init(); if(S.mode==='tilt')await enableTilt();
 try{ const e=document.documentElement; if(e.requestFullscreen&&!document.fullscreenElement)await e.requestFullscreen(); if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('landscape').catch(()=>{}); }catch(e){}
 setupScene(); $('#ui').classList.add('hide'); $('#hud').classList.remove('hide'); $('#steerBtns').classList.toggle('hide',S.mode==='tilt'&&IN.tiltOK);
 $('#mx').textContent='MAX '+Math.round(G.player.vmax*3.6); G.state='count'; G.cd=3.99; AU.on=true; if(IN.tiltOK)IN.cal=IN.roll;
}
function pause(){ if(G.state!=='race')return; G.state='pause'; AU.on=false; show('pause'); }
function resume(){ if(G.state!=='pause')return; G.state='race'; AU.on=true; $('#ui').classList.add('hide'); }
function endRace(){
 G.state='end'; AU.on=false; const r=ranking(), me=r.indexOf(G.player)+1;
 $('#winner').textContent=me===1?'🏆 YOU WIN!':r[0].name+' wins'; const pt=G.player.fin;
 let rec=''; if(pt!=null){ const key=S.track; if(!REC[key]||pt<REC[key]){REC[key]=pt;rec=' — NEW RECORD!';persist()} }
 $('#endInfo').innerHTML='<div class="row"><span>Your position</span><b>'+me+'/4</b></div><div class="row"><span>Race time</span><b>'+(pt!=null?fmt(pt):'DNF')+rec+'</b></div>';
 const ld=r[0]; $('#rank').innerHTML=r.map((c,i)=>'<div class="row'+(c.isP?' me':'')+'"><span>'+(i+1)+'. '+c.name+'</span><span>'+(c.fin!=null?fmt(c.fin):'+'+Math.max(0,Math.round(G.laps*L-c.s))+' m')+'</span></div>').join('');
 $('#hud').classList.add('hide'); show('end'); IN.gas=IN.brk=0; }

/* ---------- CAMERA / HUD ---------- */
const camP=new THREE.Vector3(),camL=new THREE.Vector3(); const CAMN=['Chase','Far','Hood'];
function cycleCam(){ S.cam=(S.cam+1)%3; persist(); toast('Camera: '+CAMN[S.cam]); }
function updateCam(dt,snap){ const c=G.player, q=at(c.s), fx=q.tx, fz=q.tz, px=c.mesh.position.x, pz=c.mesh.position.z;
 const dist=[9,15,-.4][S.cam], hgt=[3.8,7,1.15][S.cam], look=[8,10,25][S.cam];
 camP.set(px-fx*dist,hgt,pz-fz*dist); camL.set(px+fx*look,1.2,pz+fz*look);
 const k=S.cam===2||snap?1:1-Math.exp(-7*dt); cam.position.lerp(camP,k); cam.lookAt(camL);
 cam.fov=62+(c.v/PMAX)*20; cam.updateProjectionMatrix();
 sun.position.set(px+50,90,pz+30); sun.target.position.set(px,0,pz); }
const mapC=$('#map').getContext('2d'), SUF=['1st','2nd','3rd','4th'];
function hud(r){ const c=G.player, kmh=c.v*3.6; $('#spd').textContent=Math.round(kmh); const gear=Math.min(5,Math.floor(c.v/(PMAX/6))), gs=gear*PMAX/6, rpm=clamp(.3+.7*(c.v-gs)/(PMAX/6),0,1);
 $('#rpm').style.width=(rpm*100)+'%'; $('#acc').style.width=(IN.gas*100)+'%';
 $('#pos').textContent=SUF[r.indexOf(c)]; $('#lap').textContent='LAP '+clamp(Math.floor(c.s/L)+1,1,G.laps)+'/'+G.laps; $('#time').textContent=fmt(Math.max(0,G.t));
 $('#fx').style.opacity=clamp((c.v/PMAX-.55)*2.2,0,.9); AU.update(rpm,G.state==='race'?c.thr:0,c.slip);
 mapC.clearRect(0,0,120,120); mapC.drawImage(mapImg,0,0); G.cars.forEach((o,i)=>{ const [x,y]=mm(o.mesh.position.x,o.mesh.position.z); mapC.fillStyle='#'+CARCOL(o).toString(16).padStart(6,'0'); mapC.beginPath(); mapC.arc(x,y,o.isP?5:3.5,0,7); mapC.fill(); if(o.isP){mapC.strokeStyle='#fff';mapC.lineWidth=2;mapC.stroke()} }); }
const CARCOL=o=>o.mesh.children[0].material.color.getHex();

/* ---------- MAIN LOOP ---------- */
let last=performance.now();
function loop(now){ requestAnimationFrame(loop); const dt=Math.min(.05,(now-last)/1000); last=now; if(!G.cars.length)return; G.bump-=dt;
 if(G.state==='menu'){ const a=now/6000,c=G.cars[0].mesh.position; cam.position.set(c.x+Math.cos(a)*22,6,c.z+Math.sin(a)*22); cam.lookAt(c.x,1,c.z-8); sun.position.set(c.x+50,90,c.z+30); sun.target.position.set(c.x,0,c.z); }
 else if(G.state==='count'||G.state==='race'||G.state==='pause'){
  if(G.state==='count'){ G.cd-=dt; const n=Math.ceil(G.cd);
   gantry.lights.forEach((l,i)=>l.material.color.setHex(n<=3-i?0xff1010:0x330000));
   if(G.cd<=0){ G.state='race'; $('#count').textContent='GO!'; gantry.lights.forEach(l=>l.material.color.setHex(0x10ff40)); setTimeout(()=>{if($('#count').textContent==='GO!')$('#count').textContent=''},900); } else $('#count').textContent=n; }
  if(G.state==='race'){ G.t+=dt; const p=G.player;
   for(const c of G.cars){ if(c.isP&&!c.auto){ c.thr=IN.gas; c.brk=IN.brk; c.steer=getSteer(); physics(c,dt,c.thr,c.brk,c.steer); } else ai(c,dt);
    if(c.fin===null&&c.s>=G.laps*L){ c.fin=G.t; if(c.isP){c.auto=true;G.endAt=G.t+3.5} } }
   collide(); if(G.endAt&&G.t>=G.endAt){ G.cars.forEach(c=>place(c)); endRace(); }
  }
  G.cars.forEach(place); updateCam(dt,G.frame++<2);
  if(G.frame%3===0)hud(ranking()); }
 renderer.render(scene,cam); }

/* ---------- UI ---------- */
const PANELS=['main','car','track','set','rec','help','pause','end'];
function show(id){ $('#ui').classList.remove('hide'); PANELS.forEach(p=>$('#p-'+p).classList.toggle('hide',p!==id)); if(id==='rec')renderRec(); if(id==='car'||id==='track')renderLists(); }
function renderLists(){ $('#carList').innerHTML=CARS.map((c,i)=>'<button class="btn'+(i===S.car?' sel':'')+'" data-car="'+i+'" style="border-left:12px solid #'+c.c.toString(16).padStart(6,'0')+'">'+c.n+'</button>').join('');
 $('#trackList').innerHTML=TRACKS.map((t,i)=>'<button class="btn'+(i===S.track?' sel':'')+'" data-trk="'+i+'">'+t.name+'<br><small>'+t.laps+' laps</small></button>').join(''); }
function renderRec(){ $('#recList').innerHTML=TRACKS.map((t,i)=>'<div class="row"><span>'+t.name+'</span><b>'+(REC[i]?fmt(REC[i]):'--')+'</b></div>').join(''); }
function syncSettings(){ $('#sMode').value=S.mode; $('#sSens').value=S.sens; $('#sInv').checked=S.inv; $('#sDiff').value=S.diff; $('#sMute').checked=S.mute; $('#bMute').style.opacity=S.mute?.4:1; }
document.addEventListener('click',e=>{ const b=e.target.closest('button'); if(!b)return;
 if(b.dataset.go)show(b.dataset.go);
 if(b.dataset.car!=null){S.car=+b.dataset.car;persist();renderLists();setupScene()}
 if(b.dataset.trk!=null){S.track=+b.dataset.trk;persist();renderLists();setupScene()} });
$('#start').onclick=startRace; $('#again').onclick=startRace; $('#restart').onclick=startRace;
$('#resume').onclick=resume; $('#bPause').onclick=pause;
const toMenu=()=>{G.state='menu';AU.on=false;$('#hud').classList.add('hide');setupScene();show('main')}; $('#toMenu').onclick=toMenu; $('#toMenu2').onclick=toMenu;
$('#calib').onclick=async()=>{ if(!IN.tiltOn)await enableTilt(); calibrate(); }; $('#calib2').onclick=calibrate;
$('#bCam').onclick=cycleCam; $('#bMute').onclick=()=>{S.mute=!S.mute;persist();AU.mute();syncSettings()};
$('#sMode').onchange=e=>{S.mode=e.target.value;persist()}; $('#sSens').oninput=e=>{S.sens=+e.target.value;persist()};
$('#sInv').onchange=e=>{S.inv=e.target.checked;persist()}; $('#sDiff').onchange=e=>{S.diff=+e.target.value;persist()};
$('#sMute').onchange=e=>{S.mute=e.target.checked;persist();AU.mute();syncSettings()};
$('#clearRec').onclick=()=>{Object.keys(REC).forEach(k=>delete REC[k]);persist();renderRec()};
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
document.addEventListener('contextmenu',e=>e.preventDefault());
syncSettings(); setupScene(); show('main'); requestAnimationFrame(loop);
