'use strict'
const meshVS=`#version 300 es
layout(location=0) in vec3 data;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 pigment;
layout(location=3) in float sun;
layout(location=4) in float area;
uniform mat3 cam;
uniform vec3 eye;
uniform vec2 halfSize;
uniform float focal;
out vec3 N,P,tint;
out float shadow;
flat out int group;
void main(){
 vec3 p=transpose(cam)*(data-eye);
 vec2 xy=p.xy*vec2(1.,-1.)*focal/halfSize;
 gl_Position=vec4(xy,1.01*p.z-.202,p.z);
 N=normal;P=data;tint=pigment;shadow=sun;group=int(area+.5);
}`
const meshFS=`#version 300 es
precision highp float;
uniform vec3 eye;
in vec3 N,P,tint;
in float shadow;
flat in int group;
out vec4 outColor;
float sat(float x){return clamp(x,0.,1.);}
float hash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
void main(){
 vec3 n=normalize(N),v=normalize(eye-P);
 if(dot(n,v)<0.)n=-n;
 vec3 sun=normalize(vec3(.69,1.,.80)),bounce=normalize(vec3(.79,.18,-.83)),cool=normalize(vec3(-.87,.61,-.31));
 float edge=1.-sat(dot(n,v)),light=shadow*sat(.12+.87*dot(n,sun)),back=sat(dot(n,cool));
 vec3 ambient=vec3(.435,.428,.465)+vec3(.281,.292,.345)*sat(.45+.5*n.y)
     +vec3(.314,.282,.207)*sat(dot(n,bounce))+vec3(.06,.08,.12)*back;
 float ao=(1.-.39*sat(1.-P.y*14.))*(.81+.19*shadow);
 vec3 col=tint*ambient*ao+(tint*vec3(.588,.508,.372)+vec3(.071,.058,.055))*light;
 col+=vec3(.073,.059,.038)*pow(sat(dot(n,normalize(sun+v))),23.)*shadow;
 col+=vec3(.135,.181,.23)*back*pow(edge,3.)+vec3(.44,.29,.15)*pow(edge,3.)*sat(.12+light*1.4);
 col+=vec3(.17,.135,.081)*pow(edge,5.)*sat(.45+.5*n.y);
 if(group==7)col+=vec3(.1,.14,.17)*smoothstep(-.1,.3,reflect(-v,n).y);
 outColor=vec4(col+vec3(.012,.014,.021),1.);
}`
const landVS=`#version 300 es
out vec2 coord;
void main(){
 vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
 coord=p*vec2(1.,-1.);
 gl_Position=vec4(p,1.,1.);
}`
const landFS=`#version 300 es
precision highp float;
in vec2 coord;
uniform sampler2D pano,ground,shade;
uniform mat3 cam;
uniform vec3 eye;
uniform vec2 halfSize;
uniform float focal,frame;
out vec4 outColor;
void main(){
 vec3 ray=cam*vec3(coord*halfSize/focal,1.);
 float vertical=ray.y/max(.0001,length(ray.xz));
 vec2 uv=vec2(atan(ray.x,ray.z)/6.2831853+.5,.5-vertical/1.46);
 vec3 col=texture(pano,uv).rgb;
 col=mix(col,vec3(.37,.58,.83),smoothstep(.625,1.2,vertical));
 if(ray.y<-.0001){
   vec3 p=eye-ray*(eye.y/ray.y);
   vec2 floorUV=vec2(p.x/1.35+frame/28.,.5+p.z/7.);
   vec3 path=texture(ground,floorUV).rgb;
   float coverage=1.-smoothstep(1.44,2.94,length(p.xz*vec2(.71,1.)));
   col=mix(col,path,coverage);
   vec2 sm=vec2(.5)+p.xz/3.;
   if(all(greaterThan(sm,vec2(.002)))&&all(lessThan(sm,vec2(.998)))){
     float dark=texture(shade,(vec2(mod(frame,7.),floor(frame/7.))+sm)/vec2(7.,4.)).r;
     col=mix(col,col*vec3(.35,.42,.50)+vec3(.034,.04,.06),dark);
   }
 }
 outColor=vec4(col,1.);
}`
function renderer(el,model,land){
 const gl=el.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:true})
 if(!gl)return software(el,model,land)
 const make=(vs,fs)=>{
    const p=gl.createProgram()
    for(const [src,stage] of [[vs,gl.VERTEX_SHADER],[fs,gl.FRAGMENT_SHADER]]){
      const s=gl.createShader(stage);gl.shaderSource(s,src);gl.compileShader(s)
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
      gl.attachShader(p,s)
    }
    gl.linkProgram(p)
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
    const u={}
    for(const k of ['cam','eye','halfSize','focal','frame','pano','ground','shade'])u[k]=gl.getUniformLocation(p,k)
    return {p,u}
 }
 const scene=make(meshVS,meshFS),world=make(landVS,landFS)
 const arrays=[]
 const attribute=(loc,a,size,type,norm)=>{
   const b=gl.createBuffer()
   gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,a,gl.STATIC_DRAW)
   gl.enableVertexAttribArray(loc)
   gl.vertexAttribPointer(loc,size,type,norm,0,0);arrays[loc]=b
 }
 const {v,norm,shade}=model.slices[0]
 attribute(0,v,3,gl.FLOAT,false);attribute(1,norm,3,gl.BYTE,true);attribute(2,model.rgb,3,gl.UNSIGNED_BYTE,true)
 attribute(3,shade,1,gl.UNSIGNED_BYTE,true);attribute(4,model.part,1,gl.UNSIGNED_BYTE,false)
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
 gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,model.idx,gl.STATIC_DRAW)
 gl.useProgram(world.p)
 for(const [i,k] of ['pano','ground','shade'].entries()){
   gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,land[i])
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,k==='shade'?gl.CLAMP_TO_EDGE:gl.REPEAT)
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
   gl.generateMipmap(gl.TEXTURE_2D);gl.uniform1i(world.u[k],i)
 }
 let previous=0
 return {name:'WebGL2',draw(k,c,X=0,Y=0){
   gl.viewport(X,Y,c.w,c.h);gl.enable(gl.SCISSOR_TEST);gl.scissor(X,Y,c.w,c.h)
   gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
   const bind=g=>{
     const r=c.R
     gl.useProgram(g.p)
     gl.uniformMatrix3fv(g.u.cam,false,[r[0],r[3],r[6],r[1],r[4],r[7],r[2],r[5],r[8]])
     gl.uniform3fv(g.u.eye,c.C);gl.uniform2f(g.u.halfSize,c.w*.5,c.h*.5)
     gl.uniform1f(g.u.focal,c.f)
   }
   bind(world);gl.uniform1f(world.u.frame,k);gl.disable(gl.DEPTH_TEST);gl.drawArrays(gl.TRIANGLES,0,3)
   bind(scene);gl.enable(gl.DEPTH_TEST)
   if(previous!==k){
     const s=model.slices[k]
     for(const [i,a] of [[0,s.v],[1,s.norm],[3,s.shade]]){
       gl.bindBuffer(gl.ARRAY_BUFFER,arrays[i])
       gl.bufferSubData(gl.ARRAY_BUFFER,0,a)
     }
     previous=k
   }
   gl.drawElements(gl.TRIANGLES,model.idx.length,gl.UNSIGNED_INT,0)
 }}
}
