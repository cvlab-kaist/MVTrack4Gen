/* A true image plane P = C + R (u, v, 1) d on each camera. Project camera
   vertices and the film plane through a single external observer lens.
   CSS matrix3d preserves perspective across every pixel of the moving image. */
'use strict'
const depths=[1.11,1.31,1.14,1.2,1.14,1.28]
const smooth=(a,b,t)=>{const x=clamp((t-a)/(b-a),0,1);return x*x*(3-2*x)}
function pathAngles(t){
 const b=smooth(2.98,5.45,t)*(1-smooth(10,12,t)),u=t-3
 const dA=[5+16*Math.sin(1.1*u),-4+14*Math.cos(.93*u),5+13*Math.sin(.77*u),14*Math.sin(.71*u),-7+11*Math.cos(1.08*u),16+8*Math.sin(.83*u)]
 const dE=[-10+7*Math.sin(.98*u),3+10*Math.cos(1.26*u),10+12*Math.sin(.87*u),3+10*Math.cos(.94*u),12+10*Math.sin(1.32*u),12+12*Math.cos(1.2*u)]
 return dA.map((d,i)=>[canonical(-39+(i+1)*360/7+b*d),6+b*dE[i]])
}
function glance(t){
 const stop=1-smooth(10,12,t),sweep=smooth(0,3.45,t)*stop
 return [-6.64+2.64*sweep+2*smooth(3.31,6.43,t)*stop,35.54+5.46*sweep-5*smooth(3.31,6.43,t)*stop]
}
const phi=(p,w,h)=>[[0,0],[w,0],[w,h],[0,h]].map(([u,v])=>p(u,v))
function imagePlane(c,depth,observer,canvas) {
  const R=c.R,f=c.f
  const lift=(u,v)=>add(c.C,[0,3,6].map(i=>depth*(R[i]*(u-c.w*.5)/f+R[i+1]*(v-c.h*.5)/f+R[i+2])))
  const plane=phi(lift,c.w,c.h)
  const screen=plane.map(p=>project(observer,p))
  const apex=project(observer,c.C)
  const p=sub(plane[0],observer.C),U=scale(sub(plane[1],plane[0]),1/c.w),V=scale(sub(plane[3],plane[0]),1/c.h)
  function transform(q){
    const M=observer.R
    const [x,y,z]=[0,1,2].map(i=>M[i]*q[0]+M[i+3]*q[1]+M[i+6]*q[2])
    return [observer.f*x+observer.w*.5*z,observer.f*y+observer.h*.5*z,0,z]
  }
  const z=transform(p)[3]
  const matrix=[...transform(U),...transform(V),0,0,z,0,...transform(p)].map(x=>x/z)
  canvas.style.transform='matrix3d('+matrix.join(',')+')'
  return {...c,depth,plane,screen,apex,matrix}
}
function planePixel(c,u,v){
 const M=c.matrix,z=M[3]*u+M[7]*v+M[15]
 return [(M[0]*u+M[4]*v+M[12])/z,(M[1]*u+M[5]*v+M[13])/z]
}
let active=0,observer=null,planes=[],atlas,miniRender,miniFrames
const previewW=112,previewH=140
const initialViews=pathAngles(0).map(([a,e])=>cameraAt(a,e,previewW,previewH))
let openingFrames
const filmSamples=Array.from({length:6},()=>new Uint8Array(120))
function buildDynamic(land){
  atlas=document.createElement('canvas')
  atlas.width=previewW*6;atlas.height=previewH
  miniRender=software(atlas,model,land,true)
  miniFrames=Array.from({length:6},(_,i)=>{
    const canvas=document.createElement('canvas')
    canvas.width=previewW;canvas.height=previewH;canvas.id='plane'+i
    el('projected').appendChild(canvas);return canvas
  })
}
// Keep the precise camera poses at the moment of a user gesture. While held,
// the elapsed clock is frozen. After release the cameras drift until
// the film restarts. No second timer drives the cameras back to the equator.
let manual=null
function takeControl(){
 if(!manual||manual.elapsed>0){
    manual={angles:views.map(c=>[c.az,c.el]),look:[observer.az,observer.el],zoom,elapsed:0}
 }
}
function gaze(t){
 return manual?manual.look:glance(t)
}
function updateCameras(t){
 const angles=pathAngles(manual?0:t)
 if(manual){
   const u=manual.elapsed
   const drift=smooth(.85,2.9,u)
   zoom=manual.zoom
   for(const [i,[a,e]] of manual.angles.entries()){
      const offset=a+drift*(i===active?12:4)*Math.sin((.82+.06*i)*u+i)
      const elev=e+drift*(i===active?5:3)*Math.sin((.9+.08*i)*u+.74*i)
      angles[i]=[canonical(offset),clamp(elev,-12,72)]
   }
 }
 for(let i=0;i<6;i++){
   const [a,e]=angles[i]
   views[i]=cameraAt(a,e,previewW,previewH,i===active?zoom:1)
 }
 az=views[active].az;elev=views[active].el
}
// The external observer may move without changing a camera image. Retain
// only the last pose for each plane, never a growing cache of pixels.
const lastPreview=Array(6)
function drawPreviews(){
 for(const [i,c] of views.entries()){
   const prev=lastPreview[i]
   if(prev&&prev.frame===frame&&prev.az===c.az&&prev.el===c.el&&prev.f===c.f)continue
   const home=initialViews[i]
   const exact=home.az===c.az&&home.el===c.el&&home.f===c.f&&openingFrames?.[frame]
   if(!exact)miniRender.draw(frame,c,i*previewW,0)
   const g=miniFrames[i].getContext('2d')
   g.drawImage(exact?exact.image:atlas,previewW*i,0,previewW,previewH,0,0,previewW,previewH)
   if(exact)filmSamples[i].set(exact.masks[i])
   else if(!prev||prev.frame!==frame||prev.az!==c.az||prev.el!==c.el){
     for(let j=0;j<ids.length;j++)filmSamples[i][j]=visible(c,frame,j)
   }
   lastPreview[i]={frame,az:c.az,el:c.el,f:c.f}
 }
}
function sphere(){
 const g=orbit.getContext('2d'),w=orbit.clientWidth,h=orbit.clientHeight,d=orbit.width/w
 g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h)
 const ring=1-smooth(1.6,3.5,motion)*(1-smooth(10,12,motion))
 const full=clamp((1-opened)*ring,0,1)
 const ppm=Math.min(w/7.47,h/6.32)*(1-full)+full*stage.clientWidth*164/1920
 const [a,e]=gaze(motion),D=115,projection=cameraAt(a,e,w,h)
 projection.C=add(FOCUS,scale(sub(projection.C,FOCUS),D/RADIUS));projection.f=D*ppm
 observer=projection
 const view=p=>project(observer,p)
 const grid=(fun,color,weight)=>{
    g.beginPath()
    for(let k=0;k<=96;k++){
       const p=view(fun(k*PI/48))
       if(k)g.lineTo(...p);else g.moveTo(...p)
    }
    g.strokeStyle=color;g.lineWidth=weight;g.stroke()
 }
 const polar=(a,e)=>[3.4*Math.cos(e)*Math.sin(a),.897+3.4*Math.sin(e),-3.4*Math.cos(e)*Math.cos(a)]
 g.globalAlpha=1-full
 if(g.globalAlpha>0)for(const e of [-.90,-.48,0,.48,.9])grid(t=>polar(t,e),e?'#bfd0ed64':'#a3bce0',e?.85:1.1)
 if(g.globalAlpha>0)for(let j=0;j<6;j++)grid(t=>polar(j*PI/6,t),'#bdd0eb69',.86)
 g.globalAlpha=1
 grid(t=>polar(t,6*RAD),'#91afe5',Math.max(.9,w/960))
 for(const radius of [.75,1.1])grid(t=>[radius*Math.cos(t),0,radius*Math.sin(t)],'#cfdcf0',.8)
 const base=view([0,0,0])
 g.save();g.translate(...base);g.scale(1,.24)
 const shade=g.createRadialGradient(0,0,0,0,0,ppm*.91)
 shade.addColorStop(0,'#2664af36');shade.addColorStop(1,'#5087c800')
 g.fillStyle=shade;g.fillRect(-ppm,-ppm,2*ppm,2*ppm);g.restore()
 const hand=drawGhost(g,view,ppm/74)
 planes=[imagePlane(A,1.465+.231*full,observer,pairA)]
 for(let i=0;i<6;i++)planes.push(imagePlane(views[i],depths[i]-(i===0?.07*full:0),observer,miniFrames[i]))
 targets=[]
 for(const [j,c] of planes.entries()){
    const input=j===0,current=!input&&j===active+1
    const col=input?AColor:current?BColor:'#496ee0'
    const p=c.apex,cp=planePixel(c,c.w/2,c.h/2)
    targets.push({i:j-1,x:p[0],y:p[1],center:cp})
    for(let i=0;i<4;i++){
       const a=c.screen[i],b=c.screen[(i+1)%4]
       g.beginPath();g.moveTo(...a);g.lineTo(...p);g.lineTo(...b);g.closePath();g.fillStyle=col+(input||current?'0e':'06');g.fill()
       line(g,p,a,col+(input||current?'dd':'88'),input||current?1.5:.98)
       line(g,a,b,col,input||current?4:2.1)
    }
    const t0=manual?1:smooth(.4,1.55,motion)*(1-smooth(10.7,12,motion))
    const rad=clamp(w/58,6.4,13.3)*(.40+.60*t0)
    if(current&&suggestCamera){
       dot2(g,p,rad*2.3,'#215ce228')
       g.beginPath();g.arc(...p,rad*1.65,0,2*PI)
       g.strokeStyle=BColor;g.lineWidth=2;g.stroke()
    }
    dot2(g,p,rad+2,'white');dot2(g,p,rad,col)
    g.fillStyle='#fff';g.textAlign='center';g.textBaseline='middle';g.font='bold '+Math.round(rad*1.08)+'px Arial'
    if(t0>.34)g.fillText(input?'A':String(j),p[0],p[1]+.5)
    else dot2(g,p,rad*.43,'white')
    if(input){
       const l=el('input-state')
       l.style.transform='translate('+clamp(p[0]-l.offsetWidth*.93,1,w-l.offsetWidth)+'px,'+clamp(p[1]+Math.max(9,w*.0145),0,h*.86)+'px)'
    }
    if(opened>.1&&(input||current)){
      if(visible(input?A:views[active],frame,selected)){
        const through=planePixel(c,...project(c,points[frame][selected]))
        const direction=sub(through,p)
        const start=add(p,scale(direction,Math.min(1,(rad+1)/Math.max(.01,Math.hypot(...direction)))))
        g.setLineDash([3,4]);line(g,start,through,col+'cd',1.3);line(g,through,hand,col+'c8',1.6);g.setLineDash([])
      }
    }
 }
 miniFrames.forEach((n,i)=>n.style.zIndex=i===active?'2':'0')
 const prompt=el('drag-tip')
 prompt.classList.toggle('suggest-camera',suggestCamera)
 prompt.hidden=!showHint||(!calm.matches&&playing&&motion<.65&&!manual)
 if(!prompt.hidden){
   // On narrow phones use the empty left half of the second control row.
   const narrow=matchMedia('(max-width:450px)').matches
   const slot=narrow?document.querySelector('.view-tools'):orbit.parentNode
   if(prompt.parentNode!==slot)slot.append(prompt)
   if(narrow)prompt.style.transform='translateY(-50%)'
   else{
     const t=targets[active+1]
     const x=clamp(t.x+(suggestCamera?19:12),1,w-prompt.offsetWidth-1)
     // The model clips its bottom 8.4% to leave the chapter buttons clear.
     const bottom=h*.916-prompt.offsetHeight-3
     prompt.style.transform='translate('+x+'px,'+clamp(t.y+11,0,bottom)+'px)'
   }
 }
 const r=rays.getBoundingClientRect(),o=orbit.getBoundingClientRect()
 const global=p=>[o.left-r.left+p[0],o.top-r.top+p[1]]
 const ray=rays.getContext('2d'),ss=rays.width/r.width
 ray.setTransform(ss,0,0,ss,0,0);ray.clearRect(0,0,r.width,r.height)
 // Draw screen-space dots at the exact film-plane projections. The outline
 // remains legible even where the observed film has a grazing angle.
 const unit=clamp(stage.clientWidth/1280,.40,1.2)
 for(const [j,c] of planes.entries()){
    const mask=j===0?known[frame][0]:filmSamples[j-1]
    const filmPoint=i=>global(planePixel(c,...project(c,points[frame][i])))
    for(let i=3;i<ids.length;i++){
       if(!mask[i])continue
       const q=project(c,points[frame][i])
       if(q[0]<0||q[0]>c.w||q[1]<0||q[1]>c.h)continue
       const pt=global(planePixel(c,...q))
       dot2(ray,pt,(j?2:2.65)*unit,'#122141df')
       dot2(ray,pt,(j?1.47:2.04)*unit,trailColors[i%5])
    }
    if(!mask[selected])continue
    const q=project(c,points[frame][selected])
    if(q[0]<0||q[0]>c.w||q[1]<0||q[1]>c.h)continue
    const p=filmPoint(selected),r=(j?5.9:7.3)*unit
    dot2(ray,p,r+1.45*unit,'#fff');dot2(ray,p,r,colors[selected]);dot2(ray,p,r*.39,'#fff')
 }
}
