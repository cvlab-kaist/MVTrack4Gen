/* CPU triangle rasterizer for isolated browsers and small moving film planes.
   Color and normal values are attached to the same animated world vertices. */
'use strict'
const b64u=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer
let maps
function software(el,model,land,tiny=false){
 const ctx=el.getContext('2d',{alpha:false,willReadFrequently:false})
 if(!maps)maps=land.map(image=>{
   const x=document.createElement('canvas');x.width=image.width;x.height=image.height
   const g=x.getContext('2d',{willReadFrequently:true})
   g.drawImage(image,0,0)
   return {w:x.width,h:x.height,p:g.getImageData(0,0,x.width,x.height).data}
 })
 const [sky,ground,shadows]=maps
 const vv=tiny?new Uint32Array(b64u(MV_TINY[0])):null
 const tri=tiny?new Uint16Array(b64u(MV_TINY[1])):model.idx
 const n=tiny?vv.length:model.n
 const x=new Float32Array(n), y=new Float32Array(n), inv=new Float32Array(n)
 const red=new Float32Array(n),green=new Float32Array(n),blue=new Float32Array(n)
 let buf,zbuf
 const lit=model.rgb
 function paint(k,c,x0=0,y0=0){
   const {w,h,f,R,C}=c
   if(!buf||buf.width!==w||buf.height!==h){buf=ctx.createImageData(w,h);zbuf=new Float32Array(w*h)}
   const raster=buf.data
   const step=2
   for(let j=0;j<h;j+=step){
      const py=(j-h*.5+step*.5)/f
      const ax=R[1]*py+R[2],ay=R[4]*py+R[5],az=R[7]*py+R[8]
      for(let i=0;i<w;i+=step){
         const px=(i-w*.5+step*.5)/f
         const rx=R[0]*px+ax,ry=R[3]*px+ay,rz=R[6]*px+az
         const t=-C[1]/Math.min(-.0001,ry)
         const qx=C[0]+rx*t,qz=C[2]+rz*t
         const range=qx*qx*.5+qz*qz
         const skyX=(((Math.atan2(rx,rz)/6.283185307+.5)*sky.w)|0)%sky.w
         const skyY=Math.min(sky.h-1,Math.max(0,(.5-ry/Math.sqrt(rx*rx+rz*rz)/1.46)*sky.h))|0
         const base=(skyX+skyY*sky.w)*4
         let r=sky.p[base],g=sky.p[base+1],b=sky.p[base+2]
         if(range<8.64&&ry<0){
            const u=qx/1.35+k/28
            const ix=((u-Math.floor(u))*ground.w)|0
            const iy=((qz/7+.5)*ground.h)|0,q=(ix+iy*ground.w)*4
            let blend=Math.min(1,(8.64-range)*.1667)
            r+=(ground.p[q]-r)*blend;g+=(ground.p[q+1]-g)*blend;b+=(ground.p[q+2]-b)*blend
            if(Math.abs(qx)<1.496&&Math.abs(qz)<1.496){
               const mx=((qx/3+.5+k%7)*256)|0,my=((qz/3+.5+(k/7|0))*256)|0
               const sh=shadows.p[(mx+my*shadows.w)*4]/255
               r+=(7-.65*r)*sh;g+=(9-.58*g)*sh;b+=(15-.5*b)*sh
            }
         }
         const p=(j*w+i)*4
         raster[p]=r;raster[p+1]=g;raster[p+2]=b;raster[p+3]=255
         if(step===2&&i+1<w){
             raster[p+4]=r;raster[p+5]=g;raster[p+6]=b;raster[p+7]=255
         }
      }
      if(step===2&&j+1<h)raster.copyWithin((j+1)*w*4,j*w*4,(j+1)*w*4)
   }
   const {v,norm,shade}=model.slices[k]
   for(let j=0;j<n;j++){
      const i=tiny?vv[j]:j,p=i*3
      const X=v[p]-C[0],Y=v[p+1]-C[1],Z=v[p+2]-C[2]
      const s=inv[j]=1/(R[2]*X+R[5]*Y+R[8]*Z)
      x[j]=w*.5-.5+(R[0]*X+R[3]*Y+R[6]*Z)*f*s
      y[j]=h*.5-.5+(R[1]*X+R[4]*Y+R[7]*Z)*f*s
      let a=norm[p]/126,b=norm[p+1]/126,d=norm[p+2]/126
      if(a*X+b*Y+d*Z>0){a=-a;b=-b;d=-d}
      const sh=shade[i]/255
      const sun=Math.max(0,.12+.6*(.69*a+b+.80*d))*sh
      const amb=.45+.5*b,fill=Math.max(0,.68*a+.155*b-.72*d)
      const ao=(.81+.19*sh)*(1-.37*Math.max(0,1-v[p+1]*14))
      red[j]=s*(lit[p]*((.46+.28*amb+.32*fill)*ao+.59*sun)+18*sun+4)
      green[j]=s*(lit[p+1]*((.46+.29*amb+.28*fill)*ao+.51*sun)+15*sun+4)
      blue[j]=s*(lit[p+2]*((.50+.34*amb+.21*fill)*ao+.37*sun)+14*sun+5)
   }
   zbuf.fill(0)
   for(let i=0;i<tri.length;i+=3){
      const a=tri[i],b=tri[i+1],d=tri[i+2]
      const ax=x[a],ay=y[a],bx=x[b],by=y[b],dx=x[d],dy=y[d]
      const l=Math.max(0,Math.ceil(Math.min(ax,bx,dx))),r=Math.min(w-1,Math.floor(Math.max(ax,bx,dx)))
      if(l>r)continue
      const t=Math.max(0,Math.ceil(Math.min(ay,by,dy))),u=Math.min(h-1,Math.floor(Math.max(ay,by,dy)))
      if(t>u)continue
      const den=(bx-ax)*(dy-ay)-(by-ay)*(dx-ax)
      if(Math.abs(den)<1e-10)continue
      const db=(dy-ay)/den,dh=(ax-dx)/den,dd=(ay-by)/den,dv=(bx-ax)/den
      for(let yy=t;yy<=u;yy++){
         let B=db*(l-ax)+dh*(yy-ay),D=dd*(l-ax)+dv*(yy-ay)
         for(let xx=l;xx<=r;xx++,B+=db,D+=dd){
           const A=1-B-D
           if(A<-.00001||B<-.00001||D<-.00001)continue
           const z=A*inv[a]+B*inv[b]+D*inv[d],q=xx+yy*w
           if(z<=zbuf[q])continue
           zbuf[q]=z
           raster[q*4]=(A*red[a]+B*red[b]+D*red[d])/z
           raster[q*4+1]=(A*green[a]+B*green[b]+D*green[d])/z
           raster[q*4+2]=(A*blue[a]+B*blue[b]+D*blue[d])/z
         }
      }
   }
   ctx.putImageData(buf,x0,y0)
 }
 return {name:'CPU',draw:paint}
}
function hardware(){
 const gl=document.createElement('canvas').getContext('webgl2')
 if(!gl)return false
 const dbg=gl.getExtension('WEBGL_debug_renderer_info')
 const name=dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):''
 gl.getExtension('WEBGL_lose_context')?.loseContext()
 const q=new URLSearchParams(location.search)
 return q.has('webgl')||(!q.has('cpu')&&!/swiftshader|llvmpipe|software/i.test(name))
}
