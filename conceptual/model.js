/* Mesh decoder and camera geometry. All vectors use Y up and metre units. */
'use strict'
const PI=Math.PI, RAD=PI/180, clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i])
const scale=(a,s)=>a.map(v=>v*s), dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit=v=>scale(v,1/Math.hypot(...v))
const FOCUS=[0,.897,0], RADIUS=3.4, COUNT=28
const dataImage=async url=>{const i=new Image();i.src=url;await i.decode();return i}
const canonical=az=>((az+180)%360+360)%360-180
const screenRay=(c,p)=>{
  const x=(p[0]-c.w/2)/c.f,y=(p[1]-c.h/2)/c.f,R=c.R
  return unit([0,3,6].map(i=>R[i]*x+R[i+1]*y+R[i+2]))
}
function cameraAt(az,el,w,h,zoom=1){
  const a=az*RAD,e=el*RAD,sa=Math.sin(a),ca=Math.cos(a),se=Math.sin(e),ce=Math.cos(e)
  const C=add(FOCUS,scale([sa*ce,se,-ca*ce],RADIUS))
  return {az,el,C,R:[ca,sa*se,-sa*ce,0,-ce,-se,sa,-ca*se,ca*ce],w,h,f:h*RADIUS/2.31*zoom}
}
function project(c,p) {
  const x=p[0]-c.C[0],y=p[1]-c.C[1],z=p[2]-c.C[2],R=c.R
  const k=c.f/(x*R[2]+y*R[5]+z*R[8])
  return [c.w/2+(x*R[0]+y*R[3]+z*R[6])*k,c.h/2+(x*R[1]+y*R[4]+z*R[7])*k]
}
function intersect(a,b,uv,xy) {
  const left=screenRay(a,uv),right=screenRay(b,xy),between=sub(b.C,a.C)
  const cos=dot(left,right),den=1-cos*cos
  if(den<=1e-9)return null
  const t=(dot(left,between)-cos*dot(right,between))/den
  const u=(cos*dot(left,between)-dot(right,between))/den
  if(t<=0||u<=0)return null
  const P=add(a.C,scale(left,t)),Q=add(b.C,scale(right,u))
  return {point:scale(add(P,Q),.5),residual:Math.hypot(...sub(P,Q)),angle:Math.acos(cos)/RAD}
}
async function decodeMesh(model){
  const raw=atob(model.data),data=new Uint8Array(raw.length)
  for(let i=0;i<data.length;i++)data[i]=raw.charCodeAt(i)
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
  const buffer=await new Response(stream).arrayBuffer()
  const {n,nt,frames,scale}=model,N=n*frames
  let off=0
  const take=(T,size)=>{const a=new T(buffer,off,size);off+=a.byteLength;return a}
  const idx=take(Uint32Array,nt*3),rgb=take(Uint8Array,n*3),part=take(Uint8Array,n)
  const P=take(Int16Array,N*3),norm=take(Int8Array,N*3),shade=take(Uint8Array,N)
  if(off!==buffer.byteLength)throw Error('Mesh data is incomplete')
  for(let i=1;i<idx.length;i++)idx[i]+=idx[i-1]
  for(let i=3;i<P.length;i++)if(i%(n*3)>2)P[i]+=P[i-3]
  for(const [a,stride] of [[P,3*n],[norm,3*n],[shade,n]])
    for(let i=stride;i<a.length;i++)a[i]+=a[i-stride]
  const position=new Float32Array(P.length)
  for(let i=0;i<P.length;i++)position[i]=P[i]/scale
  // Flat, four-way tree per pose. Consecutive triangles are local patches
  // of the same garment. A missed node skips its complete subtree; leaves
  // keep original triangle IDs and use the original exact intersection.
  const patch=16*3
  const leaves=Math.ceil(idx.length/patch)
  function treeSize(count){
    if(count===1)return 1
    let size=1
    for(let i=0;i<4&&i<count;i++)size+=treeSize(Math.floor((count+3-i)/4))
    return size
  }
  const capacity=treeSize(leaves)*8
  const slices=Array.from({length:frames},(_,k)=>{
    const v=position.subarray(k*n*3,(k+1)*n*3)
    const boxes=new Float32Array(capacity)
    let tail=0
    function build(start,count){
      const node=tail;tail+=8
      let x=Infinity,y=x,z=x,X=-x,Y=-x,Z=-x
      if(count===1){
        const end=Math.min(idx.length,(start+1)*patch)
        for(let q=start*patch;q<end;q++){
          const a=idx[q]*3,b=v[a],c=v[a+1],d=v[a+2]
          x=Math.min(x,b);y=Math.min(y,c);z=Math.min(z,d)
          X=Math.max(X,b);Y=Math.max(Y,c);Z=Math.max(Z,d)
        }
        boxes[node+7]=start*patch
      }else{
        for(let i=0;i<4&&i<count;i++){
          const size=Math.floor((count+3-i)/4)
          const j=build(start,size)
          x=Math.min(x,boxes[j]);y=Math.min(y,boxes[j+1]);z=Math.min(z,boxes[j+2])
          X=Math.max(X,boxes[j+3]);Y=Math.max(Y,boxes[j+4]);Z=Math.max(Z,boxes[j+5])
          start+=size
        }
        boxes[node+7]=-1
      }
      boxes[node]=x;boxes[node+1]=y;boxes[node+2]=z
      boxes[node+3]=X;boxes[node+4]=Y;boxes[node+5]=Z;boxes[node+6]=tail
      return node
    }
    build(0,leaves)
    return {v,boxes,norm:norm.subarray(k*n*3,(k+1)*n*3),shade:shade.subarray(k*n,(k+1)*n)}
  })
  return {n,nt,idx,rgb,part,slices,patch}
}
function withVisibility(mesh){
  const {slices,idx,patch}=mesh
  function visible(p,id,C,k){
    const {boxes:B,v}=slices[k]
    const vx=C[0],vy=C[1],vz=C[2],dx=p[0]-vx,dy=p[1]-vy,dz=p[2]-vz
    const ix=1/(dx||1e-14),iy=1/(dy||1e-14),iz=1/(dz||1e-14)
    for(let j=0;j<B.length;){
      const xa=(B[j]-vx)*ix,xb=(B[j+3]-vx)*ix
      const ya=(B[j+1]-vy)*iy,yb=(B[j+4]-vy)*iy
      const za=(B[j+2]-vz)*iz,zb=(B[j+5]-vz)*iz
      const low=Math.max(0,Math.min(xa,xb),Math.min(ya,yb),Math.min(za,zb))
      const high=Math.min(1,Math.max(xa,xb),Math.max(ya,yb),Math.max(za,zb))
      if(low>high){j=B[j+6];continue}
      const i=B[j+7];j+=8
      if(i<0)continue
      const end=Math.min(i+patch,idx.length)
      for(let t=i;t<end;t+=3){
        if(t===id*3)continue
        const a=idx[t]*3,b=idx[t+1]*3,c=idx[t+2]*3
        const ex=v[b]-v[a],ey=v[b+1]-v[a+1],ez=v[b+2]-v[a+2]
        const fx=v[c]-v[a],fy=v[c+1]-v[a+1],fz=v[c+2]-v[a+2]
        const px=dy*fz-dz*fy,py=dz*fx-dx*fz,pz=dx*fy-dy*fx
        const den=ex*px+ey*py+ez*pz
        if(Math.abs(den)<1e-14)continue
        const tx=vx-v[a],ty=vy-v[a+1],tz=vz-v[a+2]
        const u=(tx*px+ty*py+tz*pz)/den
        if(u<0||u>1)continue
        const qx=ty*ez-tz*ey,qy=tz*ex-tx*ez,qz=tx*ey-ty*ex
        const w=(dx*qx+dy*qy+dz*qz)/den
        if(w<0||u+w>1)continue
        const d=(fx*qx+fy*qy+fz*qz)/den
        if(d>0&&d<.999990)return false
      }
    }
    return true
  }
  return {...mesh,visible}
}

// Prepare the geometry and landscape pixels off the playback thread. Transfer
// the original buffers once, without loading another copy of the scene.
async function prepareScene({walker,terrain,images,initial,tiny,tracks}){
  const decode=async src=>createImageBitmap(await (await fetch(src)).blob())
  const [mesh,land,pair]=await Promise.all([
    decodeMesh(walker),Promise.all(terrain.map(decode)),Promise.all(images.map(decode))
  ])
  const pixels=land.map(image=>{
    const {width:w,height:h}=image
    const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true})
    ctx.drawImage(image,0,0)
    return {w,h,p:ctx.getImageData(0,0,w,h).data}
  })
  const buffers=new Set([mesh.idx.buffer,mesh.slices[0].v.buffer])
  for(const pose of mesh.slices)buffers.add(pose.boxes.buffer)
  for(const {p} of pixels)buffers.add(p.buffer)
  // Resolve the first third of a second at the known six starting angles
  // once. These exact frames cover the transition from the end of the film.
  maps=pixels
  MV_TINY=tiny
  const {w,h}=initial[0],surface=new OffscreenCanvas(w*initial.length,h)
  const draw=software(surface,mesh,land,true)
  const {visible}=withVisibility(mesh)
  const opening={}
  for(const k of [24,25,26,27,0,1,2,3]){
    const masks=initial.map((c,i)=>{
      draw.draw(k,c,i*w)
      return Uint8Array.from(tracks.ids,(id,j)=>visible(tracks.points[k][j],id,c.C,k))
    })
    const image=surface.transferToImageBitmap()
    opening[k]={masks,image}
    buffers.add(image)
  }
  self.postMessage({mesh,land,pair,pixels,opening},[...buffers,...land,...pair])
}
async function loadScene(){
  const terrain=[MV_TERRAIN.pano,MV_TERRAIN.ground,MV_TERRAIN.shadows]
  const images=MV_PAIRS.map(c=>c.src)
  if(window.Worker&&window.OffscreenCanvas&&window.createImageBitmap){
    const body=['let maps,MV_TINY;const b64u='+b64u.toString()+';',
      software.toString(),decodeMesh.toString(),withVisibility.toString(),prepareScene.toString(),
      'self.onmessage=e=>prepareScene(e.data).catch(()=>self.postMessage(null))'].join('\n')
    const url=URL.createObjectURL(new Blob([body],{type:'text/javascript'}))
    let worker
    try{
      worker=new Worker(url)
      const reply=await new Promise(resolve=>{
        worker.onmessage=e=>resolve(e.data)
        worker.onerror=worker.onmessageerror=()=>resolve(null)
        worker.postMessage({walker:MV_WALKER,terrain,images,initial:initialViews,tiny:MV_TINY,
          tracks:{ids:MV_TRACKS.ids,points:MV_TRACKS.points}})
      })
      if(reply)return reply
    }catch{ /* Embedded browsers may restrict workers. Use the same decoder below. */ }
    finally{
      worker?.terminate()
      URL.revokeObjectURL(url)
    }
  }
  const [mesh,land,pair]=await Promise.all([
    decodeMesh(MV_WALKER),Promise.all(terrain.map(dataImage)),Promise.all(images.map(dataImage))
  ])
  return {mesh,land,pair}
}
