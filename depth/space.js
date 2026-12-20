// One jointly estimated reference and generated frame per scene.
// Both clouds in a joint frame share the source manifest's world space and scale.
// We only change the common viewing basis. No registration or per-view centering.
(() => {
  'use strict';
  const canvas = document.getElementById('depth-canvas');
  if (!canvas) return;
  const dir = new URL('.', document.currentScript.src);
  const scenes = [
    {id:'scene-descent', title:'First Descent', scene:'scene-03', frame:43, paired:true},
    {id:'scene-panda', title:'Panda at Lunch', scene:'scene-05', frame:15, paired:true},
    {id:'scene-rider', title:'Twilight Rider', scene:'scene-11', frame:20, paired:true},
    {id:'scene-bear', title:'Bear', scene:'bear_cam02', frame:18, paired:true},
    {id:'scene-train', title:'Train', scene:'train_cam01', frame:42, paired:true}
  ];
  // Milliseconds of visible playback, independent of download and redraw time.
  const steps = [
    {mode:'view',  space:'both', ms:1000},
    {mode:'color', space:'both', ms:1000},
    {mode:'color', space:'ref',  ms:1000},
    {mode:'color', space:'gen',  ms:1000},
    {mode:'depth', space:'both', ms:1000}
  ];
  const fadeMs=250;
  const labels = {view:'By view', color:'RGB', depth:'Depth'};
  const panel = document.getElementById('input-depth');
  const stage = document.getElementById('depth-stage');
  const nameTag=document.getElementById('depth-name');
  const modeTag=document.getElementById('depth-color-label');
  const levels = document.createElement('div');
  levels.className='space-layers choice';
  levels.setAttribute('role','group');
  levels.setAttribute('aria-label','Point clouds at the same frame');
  for(const [key,title] of [['both','Both'],['ref','Reference'],['gen','Generated']]){
    const button=document.createElement('button');
    button.textContent=title;
    button.dataset.space=key;
    button.onclick=()=>setSpace(key);
    levels.append(button);
  }
  stage.append(levels);
  const clouds={both:'Reference and generated', ref:'Reference', gen:'Generated'};
  function configure(){
    const scene=scenes[active];
    const info=scene.title+' · Joint DA3 estimate · Frame '+scene.frame;
    panel.classList.add('joint-space');
    panel.classList.toggle('view-tint',mode==='view');
    for(const button of levels.children)button.setAttribute('aria-pressed',String(button.dataset.space===space));
    nameTag.title=info;
    if(modeTag){
      modeTag.textContent=labels[mode];
      modeTag.title=mode==='depth'?'Estimated depth along the reference camera axis':labels[mode];
    }
    canvas.setAttribute('aria-label',info+'. '+clouds[space]+' points. '+labels[mode]+'. Drag to rotate. Click and scroll or pinch to zoom.');
    canvas.title=info+' · Drag to rotate · Pinch or scroll to zoom';
  }
  function setSpace(next){
    if(!Object.hasOwn(clouds,next))return;
    if(space!==next)beginFade();
    if(mode==='color')step=steps.findIndex(item=>item.mode===mode && item.space===next);
    space=next;
    restartStep();
    configure();
    redraw();
    notify();
  }
  canvas.style.touchAction = "pan-y";
  canvas.style.cursor = "grab";
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const cache = new Map(), pending = new Set(), pointers = new Map();
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const ctx = canvas.getContext('2d', {alpha: true});
  let active = 0, current, mode = 'view', space = 'both', playing = !reduce.matches;
  let yaw = 0, pitch = 0, zoom = 1, time = 0, last = 0, frame = 0;
  let surface, pixels, depthBuffer, visible = false, dirty = true, dragging = false;
  let previous=null, priorPixels, mix=1;
  let quality = 1, slow = 0;
  let step = 0, elapsed = 0, clock = null, requested = null, warmed = false;
  let held = null;
  // Motion is continuous across the tour. Only an explicit reset starts it over.
  const autoYaw=()=>Math.sin(time)*.23;
  const autoPitch=()=>Math.sin(time*.72)*.036;
  function beginFade(){
    previous=current && playing && !reduce.matches ? {scene:current,mode,space,age:0} : null;
    mix=previous?0:1;
  }
  const state = () => ({
    playing, mode, space, index:active, scenes, frame:scenes[active].frame,
    phase:time, autoYaw:autoYaw(), autoPitch:autoPitch(), mix,
    viewYaw:yaw+autoYaw(), viewPitch:pitch+autoPitch(),
    zoom, yaw, pitch, step, elapsed, duration:steps[step].ms, dragging, visible,
    ready:current?.id === scenes[active].id
  });
  function notify(name = 'depthchange') {
    document.dispatchEvent(new CustomEvent(name, {detail:state()}));
  }
  const onScreen = () => visible && !panel.hidden && !document.hidden;
  function schedule(){
    if (!frame && current && onScreen()) frame = requestAnimationFrame(draw);
  }
  function redraw() {
    dirty = true;
    schedule();
  }
  function restartStep() {
    elapsed = 0;
    clock = null;
    // If a transition was waiting for data, keep the cloud being manipulated.
    if(current)requested=null;
  }
  function updateClock(now) {
    if (!playing || dragging || held!==null) {
      clock=null;
      return;
    }
    const dt=clock===null?0:Math.max(0,now-clock);
    clock=now;
    time+=Math.min(dt,65)*.00078;
    if(previous){
      previous.age+=dt;
      if(previous.age>=fadeMs)previous=null;
    }
    // Continue orbiting the displayed cloud while a slow next scene arrives.
    schedule();
    if(requested!==null)return;
    elapsed+=dt;
    if(!warmed && (step>0 || elapsed>=250)){
      warmed=true;
      fetchScene((active+1)%scenes.length);
    }
    if(elapsed>=steps[step].ms){
      const overrun=Math.min(50,elapsed-steps[step].ms);
      if(step+1<steps.length)showStep(step+1);
      else setScene((active+1)%scenes.length);
      if(requested===null){
        elapsed=overrun;
        if(previous)previous.age=overrun;
        clock=now;
      }
    }
  }

  // Joint data stores the exact int16 XYZ array followed by RGB triplets,
  // ordered as reference then generated. R columns are right, down, forward.
  function jointFrame(meta, raw) {
    const n=meta.condN+meta.tarN;
    if(raw.byteLength!==9*n)throw new Error('Wrong point count');
    const points=new Float32Array(n*3), color=new Uint32Array(n);
    const view=new Uint32Array(n), depth=new Uint32Array(n);
    const xyz=new DataView(raw.buffer), {R,pos}=meta.condCam;
    function rgba(r,g,b){return (255<<24)|(Math.round(b)<<16)|(Math.round(g)<<8)|Math.round(r)}
    for(let i=0;i<n;i++){
      const j=i*3, k=6*n+j;
      const x=xyz.getInt16(2*j,true)*meta.unit-pos[0];
      const y=xyz.getInt16(2*j+2,true)*meta.unit-pos[1];
      const z=xyz.getInt16(2*j+4,true)*meta.unit-pos[2];
      const d=R[2]*x+R[5]*y+R[8]*z;
      points[j]=R[0]*x+R[3]*y+R[6]*z;
      points[j+1]=R[1]*x+R[4]*y+R[7]*z;
      points[j+2]=d-meta.distance;
      const r=raw[k],g=raw[k+1],b=raw[k+2];
      const a=(.25*r+.65*g+.10*b)/255;
      color[i]=rgba(r,g,b);
      view[i]=i<meta.condN?rgba(13+67*a,54+165*a,102+153*a):rgba(117+138*a,40+146*a,18+64*a);
      const t=clamp((1/meta.near-1/d)/(1/meta.near-1/meta.far),0,.9999)*(stops.length-1);
      const q=Math.floor(t),s=t-q;
      const lo=stops[q],hi=stops[q+1];
      depth[i]=rgba(lo[0]*(1-s)+hi[0]*s,lo[1]*(1-s)+hi[1]*s,lo[2]*(1-s)+hi[2]*s);
    }
    return {...meta,points,color,view,depth};
  }

  // Ten bytes per point: 3 signed little-endian int16 coordinates, then RGBA.
  // The alpha channel fades the edges of this one-sided reconstruction.
  const stops = [[255,210,135], [118,255,227], [39,203,247], [95,131,255], [183,137,255]];
  function unpack(meta, encoded) {
    // Decode the next cloud without constructing a temporary JS array of bytes.
    let raw;
    if(Uint8Array.fromBase64){
      raw=Uint8Array.fromBase64(encoded);
    }else{
      const binary=atob(encoded);
      raw=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++)raw[i]=binary.charCodeAt(i);
    }
    if (meta.condN) return jointFrame(meta,raw);
    const view = new DataView(raw.buffer);
    const n = raw.length / 10;
    const points = new Float32Array(n * 3);
    const color = new Uint32Array(n), depth = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const j = 10 * i;
      for (let k = 0; k < 3; k++) points[3*i+k] = view.getInt16(j+k*2, true) * meta.scale[k];
      const d = points[3*i+2] + meta.distance;
      const t = clamp((1/meta.near - 1/d) / (1/meta.near - 1/meta.far), 0, .9999) * (stops.length-1);
      const p = Math.floor(t), s = t - p;
      let a = raw[j+9] << 24, b = a;
      for (let k = 0; k < 3; k++) {
        const c = Math.min(255, raw[j+6+k] * meta.gain);
        a |= Math.round(c + (255-c) * (.025+.023*k)) << (8*k);
        b |= Math.round(stops[p][k]*(1-s) + stops[p+1][k]*s) << (8*k);
      }
      color[i] = a;
      depth[i] = b;
    }
    return {...meta, points, color, depth};
  }

  // Depth-test the reprojected points in a capped, reusable software framebuffer.
  function draw(now) {
    frame = 0;
    if (!onScreen() || !current) return;
    updateClock(now);
    if (!dirty && now-last<28 && (previous || mix===1)) return;
    dirty = false;
    const start = performance.now();
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    last = now;
    const scale = Math.min(1.6, 1040/w, 780/h) * quality;
    const W = Math.max(2, Math.round(w * scale)), H = Math.max(2, Math.round(h * scale));
    if (canvas.width !== W || canvas.height !== H || !surface) {
      canvas.width = W;
      canvas.height = H;
      surface = ctx.createImageData(W,H);
      pixels = new Uint32Array(surface.data.buffer);
      depthBuffer = new Float32Array(W*H);
      priorPixels = new Uint32Array(W*H);
    }
    // Reproject both layers from the current orbit, never from a saved image.
    const dx=yaw-current.yaw+autoYaw(), dy=pitch-current.pitch+autoPitch();
    project(current,mode,space,dx,dy,W,H,pixels);
    mix=1;
    if(previous){
      const t=previous.age/fadeMs;
      mix=t*t*(3-2*t);
      project(previous.scene,previous.mode,previous.space,dx,dy,W,H,priorPixels);
      dissolve(pixels,priorPixels,mix);
    }
    ctx.putImageData(surface,0,0);
    if (canvas.style.backgroundImage !== "none") canvas.style.backgroundImage = "none";
    if (performance.now()-start > 30 && ++slow > 4 && quality > .63) {
      slow = 0;
      quality *= .8;
    }
  }
  // Joint-cloud samples are opaque; holes are transparent. Crossfade coverage
  // separately so identical points retain full opacity even halfway through.
  function dissolve(dst,src,t){
    const b=Math.round(t*256),a=256-b;
    const keepSrc=Math.round(255*(1-t))<<24,keepDst=Math.round(255*t)<<24;
    for(let i=0;i<dst.length;i++){
      const x=src[i],y=dst[i];
      if(x===y)continue;
      if(!x){dst[i]=(y&0xffffff)|keepDst;continue}
      if(!y){dst[i]=(x&0xffffff)|keepSrc;continue}
      const rb=(((x&0xff00ff)*a+(y&0xff00ff)*b)>>>8)&0xff00ff;
      const g=(((x&0xff00)*a+(y&0xff00)*b)>>>8)&0xff00;
      dst[i]=0xff000000|rb|g;
    }
  }
  function project(current,mode,space,dx,dy,W,H,pixels){
    const {points, distance, fxfy, fovy} = current;
    const angle = current.yaw+dx;
    const tilt = current.pitch+dy;
    const cy = Math.cos(angle), sy = Math.sin(angle), cp = Math.cos(tilt), sp = Math.sin(tilt);
    const fy = Math.min(H, W*.87) * fovy * zoom, fx = fy * fxfy;
    const palette = current[mode];
    const detail = W <= 530 ? .59 : W <= 740 ? .82 : 1;
    const joint=!!current.condN;
    const begin=joint && space==='gen'?current.condN:0;
    const count=joint?(space==='ref'?current.condN:palette.length):Math.floor(palette.length*detail);
    const size = joint?clamp(Math.ceil(H*.011*Math.sqrt(zoom)),2,9):clamp(Math.round(H * .0042 * Math.sqrt(zoom/detail)), 2, 5);
    // Frame both clouds together above the layer selector in screen space.
    const x0 = (W-size)*.5;
    const y0 = (H-size)*.5 - H*(current.id==='scene-bear' ? .06 : current.liftY || 0);
    pixels.fill(0);
    depthBuffer.fill(Infinity);
    for (let i = begin; i < count; i++) {
      const px = points[3*i], py = points[3*i+1], pz = points[3*i+2];
      const x = px*cy + pz*sy;
      const z = pz*cy - px*sy;
      const y = py*cp - z*sp;
      const depth = distance + z*cp + py*sp;
      if (depth < .05) continue;
      const u = Math.round(fx*x/depth + x0), v = Math.round(fy*y/depth + y0);
      if (u<0 || u+size>W || v<0 || v+size>H) continue;
      const ink = palette[i];
      for (let row=0, offset=v*W+u; row<size; row++, offset+=W) {
        const edge = size>3 && (!row || row===size-1) ? 1 : 0;
        for (let j=offset+edge; j<offset+size-edge; j++) {
          if (depth>=depthBuffer[j]) continue;
          depthBuffer[j] = depth;
          pixels[j] = ink;
        }
      }
    }
  }
  function reset() {
    previous=null;
    mix=1;
    yaw = current?.yaw || 0;
    pitch = current?.pitch || 0;
    time = last = 0;
    zoom = 1;
    restartStep();
    redraw();
    notify();
  }
  // Keep the displayed scene, its title and controls together until new data is ready.
  function fetchScene(index) {
    const id=scenes[index].id;
    if(cache.has(id) || pending.has(id) || !onScreen())return;
    pending.add(id);
    const node=document.createElement('script');
    node.src=new URL(id+'.js',dir);
    node.onerror=()=>{
      pending.delete(id);
      if(requested!==index)return;
      requested=null;
      playing=false;
      clock=null;
      notify('deptherror');
    };
    document.head.append(node);
  }
  function loadScene(){
    if(!onScreen() || requested===null)return;
    const data=cache.get(scenes[requested].id);
    if(!data){
      fetchScene(requested);
      return;
    }
    active=requested;
    requested=null;
    const dx=current?yaw-current.yaw:0, dy=current?pitch-current.pitch:0;
    beginFade();
    current=data;
    yaw=current.yaw+dx;
    pitch=current.pitch+dy;
    warmed=false;
    step=0;
    mode=steps[0].mode;
    space=steps[0].space;
    configure();
    restartStep();
    redraw();
    notify('depthready');
  }
  function setScene(index) {
    if (!Number.isInteger(index) || !scenes[index]) return;
    requested=index;
    clock=null;
    loadScene();
  }
  function showStep(index) {
    beginFade();
    step=index;
    mode=steps[index].mode;
    space=steps[index].space;
    restartStep();
    configure();
    redraw();
    notify();
  }
  function setMode(next) {
    const index=steps.findIndex(item=>item.mode===next);
    if(index>=0)showStep(index);
  }
  function toggleMotion() {
    playing = !playing;
    clock=null;
    if(!playing && current)requested=null;
    if(playing && !current)setScene(active);
    last = 0;
    redraw();
    notify();
    return playing;
  }
  function zoomBy(by) {
    if (!Number.isFinite(by) || by <= 0) return;
    restartStep();
    zoom = clamp(zoom*by,.68,2.5);
    redraw();
    notify();
  }
  function rotate(dx,dy) {
    restartStep();
    yaw = clamp(yaw+dx,-.85,.85);
    pitch = clamp(pitch+dy,-.48,.48);
    redraw();
  }

  configure();
  window.depthView = {
    scenes, setScene, setMode, setSpace, reset, zoomBy, toggleMotion,
    get ready() { return state().ready; },
    get index() { return active; },
    get mode() { return mode; },
    get playing() { return playing; },
    get state() { return state(); },
    // Same-origin scene scripts also work in a local file:// preview.
    receive(meta, encoded) {
      if (!pending.delete(meta.id)) return;
      cache.set(meta.id,unpack(meta,encoded));
      loadScene();
    }
  };
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || pointers.size >= 2) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
    dragging = true;
    restartStep();
    canvas.style.cursor = 'grabbing';
  });
  // Claim the horizontal gesture and pinch here. Otherwise a touch browser
  // can treat the next tap as a request to stop momentum scrolling.
  let touchX=0, touchY=0;
  canvas.addEventListener('touchstart',event=>{
    touchX=event.touches[0].clientX;
    touchY=event.touches[0].clientY;
  },{passive:true});
  canvas.addEventListener('touchmove',event=>{
    if(!event.cancelable)return;
    const dx=Math.abs(event.touches[0].clientX-touchX);
    const dy=Math.abs(event.touches[0].clientY-touchY);
    if(event.touches.length>1 || (dx>5 && dx>dy))event.preventDefault();
  },{passive:false});
  function pinch() {
    const [a,b] = pointers.values();
    return Math.hypot(a[0]-b[0],a[1]-b[1]);
  }
  canvas.addEventListener('pointermove', e => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dist = pointers.size === 2 ? pinch() : 0;
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
    if (dist) zoomBy(pinch()/dist);
    else rotate((e.clientX-prev[0])*1.75/canvas.clientWidth, (e.clientY-prev[1])*.96/canvas.clientHeight);
  });
  function release(e) {
    if (!pointers.delete(e.pointerId) || pointers.size) return;
    dragging = false;
    clock=null;
    canvas.style.cursor = 'grab';
    last = 0;
    redraw();
    notify();
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(event,release);
  canvas.addEventListener('dblclick',reset);
  canvas.addEventListener('keydown', e => {
    const actions = {
      ArrowLeft: () => rotate(-.087,0), ArrowRight: () => rotate(.087,0),
      ArrowUp: () => rotate(0,-.06), ArrowDown: () => rotate(0,.06),
      '+': () => zoomBy(1.2), '=': () => zoomBy(1.2), '-': () => zoomBy(1/1.2), Home: reset
    };
    if (e.ctrlKey || e.altKey || e.metaKey || !Object.hasOwn(actions,e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    actions[e.key]();
  });
  reduce.addEventListener('change', e => {
    if (e.matches && playing) toggleMotion();
  });
  // A long press on a control must not advance the tour underneath a finger.
  panel.addEventListener('pointerdown',event=>{
    if(event.button!==0 || !event.target.closest('button'))return;
    held=event.pointerId;
    clock=null;
  });
  function releaseControl(event){
    if(held!==event.pointerId)return;
    held=null;
    clock=null;
    schedule();
  }
  for(const event of ['pointerup','pointercancel'])document.addEventListener(event,releaseControl,true);
  function visibility(){
    clock=null;
    if(onScreen()){
      if(!current && requested===null)requested=active;
      loadScene();
      redraw();
    }else{
      if(frame)cancelAnimationFrame(frame);
      frame=0;
      held=null;
    }
  }
  document.addEventListener('visibilitychange',visibility);
  new MutationObserver(visibility).observe(panel,{attributes:true,attributeFilter:['hidden']});
  new ResizeObserver(redraw).observe(canvas);
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting && entry.intersectionRatio>0;
    visibility();
  },{threshold:[0,.01]}).observe(canvas);
})();
