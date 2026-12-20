'use strict'
const el=id=>document.getElementById(id),holder=el('viewer'),orbit=el('orbit'),result=el('result'),labels=el('labels')
const stage=document.querySelector('.stage'),pairA=el('pick-a'),rays=el('rays')
const calm=matchMedia('(prefers-reduced-motion: reduce)')
const {points,ids,visible:known}=MV_TRACKS
const names=['Hand','Sleeve','Boot'],colors=['#ff5e12','#00d0ad','#7560ff']
const trailColors=['#19bfff','#19e7cc','#8b72ff','#ffd538','#35b2ff']
const AColor='#058c80',BColor='#215ce2'
const startTip='Follow the same point as the camera moves.'
let showHint=true,suggestCamera=false,opened=0,wantsPanel=false
const root=document.querySelector('main'),panel=document.querySelector('.last'),center=document.querySelector('.center')
function dock(v){
 opened=v
 center.style.width=(100-43.4*v)+'%'
 panel.inert=v<.92
 root.classList.toggle('open',v>.26)
 drawing(orbit,Math.max(1.5,clamp(devicePixelRatio,1,2)))
 dirty=true
}
function reveal(){
 wantsPanel=true
 if(calm.matches||!playing)dock(1)
}
const views=[]
const [A,B]=MV_PAIRS.map(({C,R,f,w,h})=>({C,R,f,w,h}))
let model,render,films,refs,cam,frame=24,az=39,elev=6,zoom=1,playing=false,auto=!calm.matches,selected=0
let markerState=[],targets=[],pressIndex=0,dirty=true
let clock=0,previous=0,motion=0
const holds=new Set()
let wheelTarget=null
const tip=()=>wheelTarget?'Scroll to zoom · Esc to release':matchMedia('(pointer: coarse)').matches?'Pinch to zoom':'Click a view, then scroll to zoom'
function wheelFocus(c=null){
 if(c===wheelTarget)return
 wheelTarget=c
 label('hint',tip())
}
const drawing=(canvas,mult=1)=>{
 const w=Math.round(canvas.clientWidth*mult),h=Math.round(canvas.clientHeight*mult)
 if(w>0&&h>0&&(canvas.width!==w||canvas.height!==h)){canvas.width=w;canvas.height=h}
 return canvas.getContext('2d')
}
function resize(){
  const dpr=clamp(devicePixelRatio,1,2)
  const w=result.clientWidth,h=result.clientHeight
  const scale=clamp(520/h,1,Math.max(dpr,1.5))
  const W=Math.round(w*scale),H=Math.round(h*scale)
  if(W!==result.width||H!==result.height){result.width=labels.width=W;result.height=labels.height=H}
  drawing(orbit,Math.max(1.5,dpr));drawing(rays,dpr)
  dirty=true
}
function line(ctx,a,b,col,w=1){
 ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.lineWidth=w;ctx.strokeStyle=col;ctx.stroke()
}
function dot2(g,p,r,c){
 g.beginPath();g.arc(p[0],p[1],r,0,PI*2);g.fillStyle=c;g.fill()
}
function badge(g,p,r,col){
 dot2(g,p,r+2.8,'#16253f8a');dot2(g,p,r+2,'#fff');dot2(g,p,r,col);dot2(g,p,r*.39,'#fff')
}
function path(g,list,color,width){
 if(list.length<2)return
 for(let i=list.length-1;i>0;i--){
   const q=1-i/list.length
   g.globalAlpha=.14+.86*q
   line(g,list[i-1],list[i],'#1b2a45b3',width*(.85+.9*q))
   line(g,list[i-1],list[i],'#fff',width*(.71+.89*q))
   line(g,list[i-1],list[i],color,width*(.27+.72*q))
 }
 g.globalAlpha=1
}
function visible(c,k,i){
 if(c===A)return !!known[k][0][i]
 if(c===B)return !!known[k][12][i]
 return model.visible(points[k][i],ids[i],c.C,k)
}
function marks(g,c,fixed,mask){
 const s=Math.max(.78,c.h/424)*(c===A?1.33:1)
 g.lineCap='round';g.lineJoin='round'
 const lookup=c===A?0:c===B?12:-1
 const current=mask||new Uint8Array(ids.length)
 if(!mask)for(let i=0;i<ids.length;i++)current[i]=visible(c,frame,i)
 for(let i=3;i<ids.length;i++){
   if(!current[i])continue
   const col=trailColors[i%5],p=project(c,points[frame][i])
   let prev=p
   for(let j=1;j<=6;j++){
     const k=(frame+COUNT-j)%COUNT
     if(fixed&&!known[k][lookup][i])break
     const u=project(c,points[k][i])
     g.globalAlpha=.75*(1-.138*j)
     line(g,prev,u,'#10203cb8',s*2.7);line(g,prev,u,col,s*1.35)
     prev=u
   }
   g.globalAlpha=1
   dot2(g,p,2.45*s,'#152848');dot2(g,p,1.75*s,col)
 }
 for(let i=2;i>=0;i--){
   if(!current[i])continue
   const p=project(c,points[frame][i]),main=i===selected
   const past=[p]
   for(let j=1;j<=(main?12:8);j++){
      const k=(frame+COUNT-j)%COUNT
      if(!visible(c,k,i))break
      past.push(project(c,points[k][i]))
   }
   path(g,past,colors[i],s*(main?4:2.8))
   const radius=main?7.2:4.3
   badge(g,p,radius*s,colors[i])
 }
 return current
}
function videoFrame(ctx,img,k,w,h,x=0,y=0,W=w,H=h){
 ctx.drawImage(img,w*(k%7),h*Math.floor(k/7),w,h,x,y,W,H)
}
function drawPair(canvas,c,img){
 const g=canvas.getContext('2d')
 videoFrame(g,img,frame,c.w,c.h)
 marks(g,c,true)
}
const shadowCloud=document.createElement('canvas')
let ghostBuffer
function drawGhost(g,projector,ppm){
 const {v}=model.slices[frame]
 const {C,R,f,w,h}=observer,ratio=1.5
 const r=Math.ceil(125*ppm*ratio)
 if(shadowCloud.width!==r*2)shadowCloud.width=shadowCloud.height=r*2
 const ctx=shadowCloud.getContext('2d')
 if(!ghostBuffer||ghostBuffer.width!==r*2)ghostBuffer=ctx.createImageData(r*2,r*2)
 else ghostBuffer.data.fill(0)
 const raster=ghostBuffer,data=raster.data
 const width=clamp(Math.ceil(ppm*.905),1,3)
 for(let i=0;i<v.length;i+=9){
   const a=v[i]-C[0],b=v[i+1]-C[1],c=v[i+2]-C[2]
   const s=f*ratio/(a*R[2]+b*R[5]+c*R[8])
   const x=(r+(a*R[0]+b*R[3]+c*R[6])*s)|0,y=(r+(a*R[1]+b*R[4]+c*R[7])*s)|0
   const ix=(x+y*(2*r))*4,size=v[i+1]<1?Math.min(3,width+1):width
   for(let m=0;m<size;m++)for(let n=0;n<size;n++){
     const j=ix+4*(m*2*r+n)
     data[j]=63;data[j+1]=99;data[j+2]=164;data[j+3]=Math.min(183,data[j+3]+(i%27===0?69:47))
   }
 }
 ctx.putImageData(raster,0,0)
 g.drawImage(shadowCloud,w*.5-r/ratio,h*.5-r/ratio,2*r/ratio,2*r/ratio)
 const q=projector(points[frame][selected])
 g.lineCap='round'
 const scale=clamp(.35+ppm*.58,.52,1.22)
 const pastPoint=(i,j)=>{
   const p=points[(frame+COUNT-j)%COUNT][i]
   return projector(p)
 }
 for(let i=3;i<ids.length;i++){
    if(!visible(observer,frame,i))continue
    const col=trailColors[i%5],p=pastPoint(i,0)
    let prev=p
    const below=points[frame][i][1]<.7
    for(let j=1;j<=(below?7:3);j++){
       const u=pastPoint(i,j)
       g.globalAlpha=below?.9*(1-.127*j):.65*(1-.29*j)
       line(g,prev,u,'#10203cb8',scale*2.5);line(g,prev,u,col,scale*1.35)
       prev=u
    }
    g.globalAlpha=1
    dot2(g,p,scale*(below?2.1:1.74),'#162a45');dot2(g,p,scale*(below?1.5:1.13),col)
 }
 for(const k of [2,1,0].filter(i=>i!==selected).concat(selected)){
    const past=Array.from({length:k===1?5:k===selected?12:10},(_,j)=>pastPoint(k,j))
    path(g,past,colors[k],scale*(k===selected?3.65:k===1?1.9:3.1))
    badge(g,past[0],(k===selected?5.3:3.6)*scale,colors[k])
 }
 return q
}
function label(id,text){if(el(id).textContent!==text)el(id).textContent=text}
let lastDraw='',pairKey='',resultKey='',overlayKey=''
function draw(){
 if(!conceptVisible||!story.live||!model||!render||!refs)return
 dirty=false
 updateCameras(motion)
 // Keep cached pixels only while all their inputs (including dimensions)
 // are unchanged. The gesture overlay and camera geometry update separately.
 const key=[frame,selected,active,zoom,motion,opened,playing,showHint,suggestCamera,
   manual?.elapsed,...gaze(motion),...views.flatMap(v=>[v.az,v.el]),
   orbit.width,orbit.height,rays.width,rays.height,result.width,result.height,
   orbit.clientWidth,orbit.clientHeight,stage.clientWidth,devicePixelRatio].join(',')
 if(key===lastDraw)return
 lastDraw=key
 cam=cameraAt(az,elev,result.width,result.height,zoom)
 const pair=[frame,selected].join(',')
 if(pairKey!==pair){
   drawPair(pairA,A,refs[0])
   pairKey=pair
 }
 drawPreviews()
 // Visibility depends on the camera centre, not its focal length or
 // display resolution. The active film plane and the result share a centre.
 let vis=filmSamples[active]
 if(opened>.01){
   const image=[frame,az,elev,cam.f,cam.w,cam.h].join(',')
   if(resultKey!==image){
     render.draw(frame,cam)
     resultKey=image
   }
   const overlay=image+','+selected
   if(overlayKey!==overlay){
     const ctx=labels.getContext('2d')
     ctx.clearRect(0,0,cam.w,cam.h)
     marks(ctx,cam,false,vis)
     overlayKey=overlay
   }
 }
 markerState=points[frame].slice(0,3).map((p,i)=>({id:ids[i],point:p,uv:project(cam,p),visible:!!vis[i],a:project(A,p),b:project(B,p)}))
 sphere()
 label('angles',Math.round(canonical(az))+'° az  ·  '+Math.round(elev)+'° el')
 label('scale',zoom.toFixed(1)+'×')
 label('status',vis[selected]?names[selected]+' tracked':'Occluded')
 el('status').style.setProperty('--marker',vis[selected]?colors[selected]:'#8593a7')
}
function update(){
 el('play').setAttribute('aria-label',playing?'Pause':'Play')
 el('play').querySelector('use').setAttribute('href',playing?'#pausepath':'#playpath')
 el('auto').setAttribute('aria-pressed',auto)
 el('feature').value=ids[selected]
 document.querySelector('.last .key').textContent=String(active+1)
 label('hint',tip())
 if(!story.live)story.refresh()
 dirty=true
}
// The timeline can finish while the user is still exploring. Only idle time
// controls replay. Neither clock uses the walking pose index.
let animation,interactionClock=0,idle=0,liveTime=0
const pressed=new Set(),clearPointers=[]
function restartClock(){
 idle=0;interactionClock=performance.now()
 showHint=suggestCamera=false
 dirty=true
}
function cancelGestures(){
   pressed.clear();holds.clear()
   for(const clear of clearPointers)clear()
   wheelFocus()
}
function step(now){
 if(!conceptVisible||!story.live){previous=0;return}
 const seconds=previous?Math.min(.25,(now-previous)/1000):0;previous=now
 const wall=performance.now()
 const elapsed=interactionClock?Math.max(0,(wall-interactionClock)/1000):0
 interactionClock=wall
 if(wantsPanel&&opened<1)dock(Math.min(1,opened+seconds/.58))
 if(playing){
    const held=holds.size||pressed.size
    if(!held){
       idle+=elapsed
       // Reuse the live clock. A hint never selects a camera or delays replay.
       if(showHint&&!suggestCamera&&idle>=5){suggestCamera=true;dirty=true}
       if(idle>=story.liveLength){story.go(0);return}
    }
    if(liveTime<story.liveLength){
       liveTime=Math.min(story.liveLength,liveTime+seconds)
       story.tick(liveTime)
    }
    clock+=seconds*24
    if(clock>=1){frame=(frame+Math.floor(clock))%COUNT;clock%=1;dirty=true}
    if(auto&&!held){
       if(manual)manual.elapsed+=elapsed
       else motion=Math.min(story.liveLength,motion+seconds)
       dirty=true
    }
 }
 if(dirty)draw()
 animation=requestAnimationFrame(step)
}
function scrub(offset){
 playing=false;clock=0;liveTime=offset
 restartClock()
 frame=(24+Math.floor(offset*24))%COUNT
 if(!manual)motion=offset
 story.tick(liveTime);update();draw()
}
function leave(){
 cancelAnimationFrame(animation);cancelGestures()
 active=selected=0;showHint=suggestCamera=false;frame=24;motion=liveTime=idle=clock=0
 el('drag-tip').classList.remove('suggest-camera')
 el('drag-tip').hidden=true
 manual=null;zoom=1;playing=false;auto=!calm.matches
 wantsPanel=false;dock(0);updateCameras(0)
 cam=cameraAt(az,elev,result.width,result.height,zoom)
 label('instruct',startTip);update()
}
function choose(i){
 restartClock()
 takeControl();reveal();if(i!==active)zoom=1
 active=clamp(i,0,5)
 if(manual)manual.zoom=zoom
 update();draw()
}
function select(i){
 restartClock();selected=i;update();draw()
}
function seek(k){frame=clamp(Math.round(+k),0,27);clock=0;draw()}
function aim(a,e,z=zoom,queue=false){
 takeControl();reveal();restartClock()
 manual.angles[active]=[canonical(a),clamp(e,-12,72)]
 manual.zoom=clamp(z,.76,2.4)
 if(queue){dirty=true;return}
 update();draw()
}
function resetView(){
 restartClock()
 wantsPanel=false;dock(0);clock=0;pressIndex=0;manual=null;holds.clear();motion=0;zoom=1
 active=selected=0;auto=!calm.matches
 wheelFocus()
 label('instruct',startTip)
}
function pos(e,canvas){const b=canvas.getBoundingClientRect();return[e.clientX-b.left,e.clientY-b.top]}
function closeMarker(c,pt,canvas){
 const r=canvas.getBoundingClientRect()
 const dist=markerState.map((p,i)=>{
   const [x,y]=c===A?p.a:c===B?p.b:p.uv
   return c!==A&&c!==B&&!p.visible?Infinity:Math.hypot(pt[0]-x*r.width/c.w,pt[1]-y*r.height/c.h)
 })
 const v=Math.min(...dist)
 return v<Math.max(19,r.width*.057)?dist.indexOf(v):-1
}
function controls(){
 el('play').onclick=()=>{if(!story.live){story.toggle();return}playing=!playing;clock=0;restartClock();update()}
 el('repeat').onclick=()=>story.go(0)
 el('reset').onclick=()=>{
    resetView();update();seek(24)
 }
 el('auto').onclick=()=>{auto=!auto;restartClock();update()}
 el('feature').onchange=e=>select(ids.indexOf(+e.target.value))
 for(const [id,z] of [['in',1.17],['out',1/1.17],['scale',0]])el(id).onclick=()=>aim(az,elev,z?zoom*z:1)
 pairA.onclick=e=>{
    let i=-1,mind=30
    for(let k=0;k<3;k++){
      const q=markerState[k].a
      const dist=Math.hypot(e.offsetX-q[0],e.offsetY-q[1])
      if(dist<mind){mind=dist;i=k}
    }
    if(i!==-1)select(i)
 }
 pairA.onkeydown=e=>{
    if(e.key==='Enter'||e.key===' '){select(pressIndex);e.preventDefault()}
    else if(e.key.startsWith('Arrow')){
      pressIndex=(pressIndex+(['ArrowRight','ArrowDown'].includes(e.key)?1:2))%3
      label('instruct',names[pressIndex]+' in A selected. Press Enter to confirm.');e.preventDefault()
    }
 }
 // Mobile tap adjustment may redirect a swipe in the page margin to the
 // closest canvas. Keep narrow edge strips for vertical page navigation.
 for(const canvas of [orbit,result]){
   for(const side of ['left','right']){
     const edge=document.createElement('span')
     edge.className='scroll-edge';edge.style[side]='0';edge.setAttribute('aria-hidden','true')
     edge.onclick=()=>wheelFocus()
     canvas.parentNode.appendChild(edge)
   }
   const pointers=new Map()
   clearPointers.push(()=>pointers.clear())
   let pinch=0,init,travel,movingObserver=false,gestureWidth=1
   const length=()=>Math.hypot(...sub(...Array.from(pointers.values())))
   canvas.onpointerdown=e=>{
      canvas.focus({preventScroll:true})
      wheelFocus(canvas)
      canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,pos(e,canvas));holds.add(e.pointerId);gestureWidth=canvas.clientWidth
      takeControl()
      if(pointers.size===1){
        travel=0;init=pos(e,canvas)
        if(canvas===orbit){
          let best=Infinity,chosen=-1
          for(const t of targets){
             if(t.i<0)continue
             const d=Math.min(Math.hypot(t.x-init[0],t.y-init[1]),Math.hypot(t.center[0]-init[0],t.center[1]-init[1]))
             if(d<best){chosen=t.i;best=d}
          }
          movingObserver=e.shiftKey||best>Math.max(33,orbit.clientHeight*.145)
          if(!movingObserver)choose(chosen)
        }
      }
      else if(pointers.size===2){travel=20;pinch=length()}
   }
   canvas.onpointermove=e=>{
      const old=pointers.get(e.pointerId);if(!old)return
      const p=pos(e,canvas);pointers.set(e.pointerId,p)
      if(pointers.size===2){
         const d=length()
         if(pinch>3&&d>3)aim(...manual.angles[active],manual.zoom*d/pinch,true)
         pinch=d
      }else if(pointers.size===1){
         travel=Math.max(travel,Math.hypot(...sub(p,init)))
         if(travel>3)showHint=false
         if(travel>3&&movingObserver){
            takeControl()
            const [a0,e0]=manual.look
            manual.look=[canonical(a0-(p[0]-old[0])*165/canvas.clientWidth),clamp(e0+(p[1]-old[1])*94/canvas.clientHeight,-70,74)]
            dirty=true
         }else if(travel>3){
            // Accumulate every input delta, then repaint once on the next
            // animation frame together with the current walking pose.
            const [a,e]=manual.angles[active]
            aim(a+(p[0]-old[0])*225/gestureWidth,e-(p[1]-old[1])*114/canvas.clientHeight,manual.zoom,true)
         }
      }
   }
   canvas.onpointerup=e=>{
      holds.delete(e.pointerId);restartClock()
      if(pointers.delete(e.pointerId)&&travel<5){
        const p=pos(e,canvas)
        if(canvas===result){
          const i=closeMarker(cam,p,canvas)
          if(i!==-1)select(i)
        }
      }
   }
   canvas.onpointercancel=canvas.onlostpointercapture=e=>{holds.delete(e.pointerId);restartClock();pointers.delete(e.pointerId)}
   canvas.onblur=()=>wheelFocus()
   canvas.onpointerleave=()=>{if(!holds.size&&wheelTarget===canvas)wheelFocus()}
   canvas.addEventListener('wheel',e=>{
      if(wheelTarget!==canvas||e.ctrlKey||e.metaKey||!e.deltaY)return
      const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1)
      const z=clamp(zoom*Math.exp(-dy*.0019),.76,2.4)
      if(z===zoom){wheelFocus();return}
      e.preventDefault();aim(az,elev,z)
   },{passive:false})
   canvas.onkeydown=e=>{
     const k=e.key,step=e.shiftKey?15:5
     if(k==='Escape'){wheelFocus();canvas.blur();return}
     wheelFocus(canvas)
     if(k==='Home')aim(39,6,1)
     else if(k==='+'||k==='=')aim(az,elev,zoom*1.15)
     else if(k==='-')aim(az,elev,zoom/1.15)
     else if(k===' ')el('play').click()
     else if(k.startsWith('Arrow'))aim(az+(k==='ArrowRight'?step:k==='ArrowLeft'?-step:0),elev+(k==='ArrowUp'?step:k==='ArrowDown'?-step:0))
     else return
     e.preventDefault()
   }
 }
 views.forEach((v,i)=>{
   const b=document.createElement('button');b.textContent=String(i+1)
   b.onclick=()=>choose(i);b.setAttribute('aria-label','Select camera '+(i+1))
   document.querySelector('.camera-list').appendChild(b)
 })
}
async function init(){
 const {mesh,land,pair,pixels,opening}=await loadScene()
 openingFrames=opening
 if(pixels)maps=pixels
 model=withVisibility(mesh);refs=pair;updateCameras(0)
 resize();render=hardware()?renderer(result,model,land):software(result,model,land);buildDynamic(land)
 controls();el('busy').hidden=true;holder.setAttribute('aria-busy','false')
 update();draw()
 window.freeView={
   enter:(offset=0,run=!calm.matches)=>{
     frame=24;liveTime=offset;resetView();showHint=true
     playing=run
     if(offset)scrub(offset)
     else update()
     window.dispatchEvent(new Event('concept-visibility'))
   },leave,scrub,
   time:t=>{motion=Math.max(0,t)%12;manual=null;draw()},
   inspect:()=>({frame,motion,idle,progress:story.progress,live:story.live,opened,videoTime:story.current,visible:conceptVisible,held:holds.size,manual:manual?.elapsed??null,wheel:wheelTarget?.id??null,hint:!el('drag-tip').hidden,playing,auto,zoom,az:canonical(az),el:elev,camera:cam,cameras:views,active,observer,planes,targets,markers:markerState,selected:ids[selected],phase:'orbit',A,B,renderer:render.name}),
   seek,aim,pause:()=>{playing=auto=false;update();draw()},choose
 }
 new ResizeObserver(resize).observe(stage)
 function onVisibility(){
    cancelAnimationFrame(animation)
    previous=0;interactionClock=0
    if(!conceptVisible||!story.live){cancelGestures();story.refresh();return}
    dirty=true
    animation=requestAnimationFrame(step)
 }
 window.addEventListener('concept-visibility',onVisibility)
 window.addEventListener('blur',cancelGestures)
 document.addEventListener('pointerdown',e=>{
    if(![result,orbit].includes(e.target))wheelFocus()
    if(!story.live||e.button!==0||!e.target.closest('button,canvas,input,select'))return
    pressed.add(e.pointerId);restartClock()
 },true)
 for(const type of ['pointerup','pointercancel']){
    window.addEventListener(type,e=>{if(pressed.delete(e.pointerId))restartClock()},true)
 }
 for(const type of ['click','input','change','keydown']){
    document.addEventListener(type,e=>{
      if(story.live&&(type==='keydown'||e.target.closest('button,canvas,input,select')))restartClock()
    },true)
 }
 calm.addEventListener('change',()=>{if(calm.matches){playing=auto=false;update()}})
 if(story.waiting)story.handoff()
 onVisibility()
}
init().catch(error=>{el('busy').textContent='The scene could not load. '+error.message;console.error(error)})
