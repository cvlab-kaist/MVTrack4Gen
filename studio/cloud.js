"use strict";
// A CPU point renderer keeps the paired reconstruction usable without WebGL.
// Positions are the original int16 world samples, with shared track IDs across cameras.
class TrackedCloud {
  constructor(canvas) {
    this.canvas=canvas;
    this.ctx=canvas.getContext("2d");
    this.options={ref:true,gen:true,tint:false,cam:false,trk:true,follow:true};
    this.trail=5;
    this.frame=0;
    this.splats=Array.from({length:12},(_,size)=>{
      const radius=size/2;
      return Array.from({length:size},(_,row)=>{
        const dy=row+.5-radius;
        return Math.round(radius-Math.sqrt(radius*radius-dy*dy));
      });
    });
    this.reset();
    this.bindInputs();
    new ResizeObserver(()=>this.invalidate()).observe(canvas);
  }
  setData(data,keepView) {
    this.data=data;
    const {manifest,pos,col,tracks}=data;
    this.unit=(manifest.posQuant||1)/32767;
    this.count=manifest.trackK;
    this.colors=Array.from({length:this.count},(_,i)=>"hsl("+360*i/this.count+" 100% 54%)");
    let start=0;
    this.offsets=manifest.frames.map(({condN,tarN})=>{
      const offsets=[start,start+3*condN,start+3*(condN+tarN)];
      start=offsets[2];
      return offsets;
    });
    if(start!==pos.length||start!==col.length||tracks.length!==manifest.numFrames*6*this.count)throw Error("Incomplete frame data");
    this.home=this.frameTracks(tracks);
    if(!keepView)this.reset();
    this.invalidate();
  }
  frameTracks(tracks){
    // The fixed view uses a robust center for the sequence. Follow mode adds only
    // a smoothed lateral offset so depth noise cannot cause abrupt zoom changes.
    const axes=[[],[],[]];
    for(let i=0;i<tracks.length;i+=3){
      if(!Number.isFinite(tracks[i]))continue;
      for(let j=0;j<3;j++)axes[j].push(tracks[i+j]);
    }
    if(!axes[0].length)return null;
    const center=axes.map(axis=>axis.sort((a,b)=>a-b)[axis.length>>1]);
    const stride=6*this.count;
    const offsets=[];
    for(let begin=0;begin<tracks.length;begin+=stride){
      const xs=[];
      for(let i=begin;i<begin+stride;i+=3)if(Number.isFinite(tracks[i]))xs.push(tracks[i]);
      const x=xs.length?xs.sort((a,b)=>a-b)[xs.length>>1]:center[0];
      offsets.push(x-center[0]);
    }
    const pan=offsets.map((_,i)=>{
      const window=offsets.slice(Math.max(0,i-4),i+5).sort((a,b)=>a-b);
      return .79*window[window.length>>1];
    });
    const distances=[];
    const s=Math.sin(.24),c=Math.cos(.24),t=Math.sin(.15),u=Math.cos(.15);
    for(let i=0;i<tracks.length;i+=3){
      if(!Number.isFinite(tracks[i]))continue;
      const x=tracks[i]-center[0],y=tracks[i+1]-center[1],z=tracks[i+2]-center[2];
      const k=s*x+c*z;
      distances.push(u*k+t*y+Math.max(Math.abs(c*x-s*z)*1.68,Math.abs(u*y-t*k)*2.5));
    }
    distances.sort((a,b)=>a-b);
    return {center,pan,distance:distances[Math.floor(.97*distances.length)]};
  }
  invalidate(){
    if(!this.redraw)this.redraw=requestAnimationFrame(()=>{
      this.redraw=0;
      this.render();
    });
  }
  reset(){
    const frame=this.data?.manifest.frames[0];
    const cam=frame?.condCam;
    const scale=Math.max(.28,cam?.pos[2]||1);
    this.radius=scale;
    this.yaw=.24;this.pitch=.15;
    this.focus=this.home?[...this.home.center]:[0,0,0];
    this.distance=Math.max(scale*.69,this.home?.distance||0);
    if(this.options.cam){
      this.yaw=1;this.pitch=.32;
      this.focus=this.focus.map((v,i)=>(v+(cam?.pos[i]||0))*.5);
      this.distance=scale*1.56;
    }
    this.invalidate();
  }
  zoom(factor){
    this.distance=Math.max(this.radius*.045,Math.min(this.radius*16,this.distance*factor));
    this.invalidate();
  }
  pan(x,y,z){
    const s=Math.sin(this.yaw),c=Math.cos(this.yaw),t=Math.sin(this.pitch),u=Math.cos(this.pitch);
    this.focus[0]+=this.distance*(x*c+s*(u*z-t*y));
    this.focus[1]+=this.distance*(y*u+t*z);
    this.focus[2]+=this.distance*(-x*s+c*(u*z-t*y));
    this.invalidate();
  }
  bindInputs(){
    const c=this.canvas,points=new Map();
    const gap=()=>{const [a,b]=[...points.values()];return Math.hypot(a.x-b.x,a.y-b.y)||1;};
    c.onpointerdown=e=>{
      c.focus({preventScroll:true});
      c.setPointerCapture(e.pointerId);
      points.set(e.pointerId,e);
    };
    c.onlostpointercapture=e=>points.delete(e.pointerId);
    c.onpointermove=e=>{
      const prior=points.get(e.pointerId);
      if(!prior)return;
      const d=points.size===2?gap():0;
      points.set(e.pointerId,e);
      const x=(e.x-prior.x)/c.clientHeight,y=(e.y-prior.y)/c.clientHeight;
      if(d)this.zoom(d/gap());
      if(e.shiftKey||d||e.buttons===2)this.pan(-x*(d?.5:1),y*(d?.5:1),0);
      else{
        this.yaw-=x*3.5;
        this.pitch=Math.max(-1.55,Math.min(1.55,this.pitch+y*3));
        this.invalidate();
      }
    };
    c.oncontextmenu=e=>e.preventDefault();
    c.addEventListener("wheel",e=>{
      if(document.activeElement!==c || e.ctrlKey || e.metaKey || !e.deltaY || !e.cancelable)return;
      const before=this.distance;
      this.zoom(Math.exp(Math.sign(e.deltaY)*Math.min(.25,Math.abs(e.deltaY)*(e.deltaMode ? .06 : .002))));
      if(this.distance!==before)e.preventDefault();
    },{passive:false});
    const keys=new Set();
    function keyName(e){return e.key.toLowerCase();}
    let moving=0,prior=0;
    const move=now=>{
      const step=Math.min(45,now-prior)*.00068;
      prior=now;
      const delta=(a,b)=>(Number(keys.has(a))-Number(keys.has(b)))*step;
      this.pan(delta("d","a"),delta("e","q"),delta("s","w"));
      moving=keys.size?requestAnimationFrame(move):0;
    };
    c.onkeydown=e=>{
      if(e.metaKey||e.ctrlKey||e.altKey||!["w","a","s","d","q","e"].includes(keyName(e)))return;
      e.preventDefault();keys.add(keyName(e));
      if(!moving)move(performance.now());
    };
    c.onkeyup=e=>keys.delete(keyName(e));
    c.onblur=()=>keys.clear();
  }
  render(){
    const {canvas,ctx,options:opt,data}=this;
    if(!data||!canvas.clientWidth||!canvas.clientHeight)return;
    const {manifest,pos,col,tracks}=data;
    const dpr=Math.min(1.65,Math.max(1.4,devicePixelRatio),1230/canvas.clientWidth,800/canvas.clientHeight);
    const w=Math.round(canvas.clientWidth*dpr),h=Math.round(canvas.clientHeight*dpr);
    if(w!==canvas.width||h!==canvas.height||!this.image){
      canvas.width=w;canvas.height=h;
      this.image=ctx.createImageData(w,h);
      this.pixels=new Uint32Array(this.image.data.buffer);
      this.depth=new Float32Array(w*h);
    }
    const frame=Math.min(this.frame,manifest.numFrames-1);
    const [center,fy,fz]=this.focus,s=Math.sin(this.yaw),c=Math.cos(this.yaw);
    const fx=center+(opt.follow&&this.home?this.home.pan[frame]:0);
    const t=Math.sin(this.pitch),u=Math.cos(this.pitch),length=h*1.08;
    const {distance,unit,depth,pixels}=this;
    const toScreen=(x,y,z)=>{
      x-=fx;y-=fy;z-=fz;
      const k=s*x+c*z;
      const d=distance-(u*k+t*y);
      if(d<=.001||!isFinite(d))return null;
      // The exported world is Y-up. A browser canvas is Y-down.
      return [w*.5+(c*x-s*z)*length/d,h*.5-(u*y-t*k)*length/d];
    };
    depth.fill(Infinity);pixels.fill(0);
    const offsets=this.offsets[frame];
    const dot=Math.max(2,Math.min(11,Math.round(h*.89/Math.sqrt((offsets[2]-offsets[0])/6))));
    const inset=this.splats[dot];
    for(let view=0;view<2;view++){
      if(!(view?opt.gen:opt.ref))continue;
      for(let i=offsets[view];i<offsets[view+1];i+=3){
        const x=pos[i]*unit-fx,y=pos[i+1]*unit-fy,z=pos[i+2]*unit-fz;
        const k=s*x+c*z,d=distance-u*k-t*y;
        if(d<=.001)continue;
        const a=Math.floor(w*.5+(c*x-s*z)*length/d-dot*.5);
        const b=Math.floor(h*.5-(u*y-t*k)*length/d-dot*.5);
        if(a<0||a+dot>w||b<0||b+dot>h)continue;
        const r=col[i],g=col[i+1],blue=col[i+2],v=(r+2*g+blue)>>2;
        let color=r|(g<<8)|(blue<<16)|0xff000000;
        if(opt.tint)color=view?((100+.6*v)|((v*.28)<<8)|((v*.45)<<16)|0xff000000):
          ((v*.15)|((100+v*.6)<<8)|((v*.77)<<16)|0xff000000);
        for(let yy=b;yy<b+dot;yy++){
          const edge=inset[yy-b],stop=yy*w+a+dot;
          for(let p=stop-dot+edge;p<stop-edge;p++){
            if(d<depth[p]){depth[p]=d;pixels[p]=color;}
          }
        }
      }
    }
    ctx.putImageData(this.image,0,0);
    ctx.lineJoin=ctx.lineCap="round";
    const K=this.count;
    for(let view=0;view<2;view++){
      if(!(view?opt.gen:opt.ref))continue;
      if(opt.trk)for(let id=0;id<K;id++){
        const pointAt=f=>{
          const i=((f*2+view)*K+id)*3;
          return toScreen(tracks[i],tracks[i+1],tracks[i+2]);
        };
        const p=pointAt(frame);
        if(!p)continue;
        ctx.fillStyle=ctx.strokeStyle=this.colors[id];
        if(this.trail&&frame&&id%Math.max(1,Math.floor(K/36))===0){
          ctx.beginPath();ctx.moveTo(...p);
          let last=p;
          for(let f=frame-1;f>=Math.max(0,frame-this.trail);f--){
            const q=pointAt(f);
            // A depth discontinuity can reproject a track across the image.
            // Keep the actual samples, but don't bridge large gaps with a line.
            if(!q||Math.hypot(q[0]-last[0],q[1]-last[1])>.15*h)break;
            ctx.lineTo(...q);
            last=q;
          }
          ctx.lineWidth=dpr*1.4;ctx.stroke();
        }
        ctx.beginPath();ctx.arc(...p,2.15*dpr,0,Math.PI*2);
        ctx.fill();ctx.strokeStyle="#0613299c";ctx.lineWidth=.6*dpr;ctx.stroke();
      }
      if(opt.cam){
        const {pos:p,R,aspect,fov}=manifest.frames[frame][view?"tarCam":"condCam"];
        const center=toScreen(...p);
        const z=this.radius*.21,y=Math.tan(fov/2)*z,x=y*aspect;
        const corners=[[x,y],[-x,y],[-x,-y],[x,-y]].map(([a,b])=>
          toScreen(...p.map((v,i)=>v+R[i*3]*a+R[i*3+1]*b+R[i*3+2]*z)));
        if(center&&corners.every(Boolean)){
          ctx.beginPath();
          corners.forEach((p,i)=>{ctx.moveTo(...center);ctx.lineTo(...p);ctx.lineTo(...corners[(i+1)%4]);});
          ctx.strokeStyle="#06132e";ctx.lineWidth=3.8*dpr;ctx.stroke();
          ctx.strokeStyle=view?"#ff7777":"#4bffc0";ctx.lineWidth=2*dpr;ctx.stroke();
        }
      }
    }
  }
}
