"use strict";
// OpenCV coordinates in the first reference camera frame (+x right, +y down, +z forward).
window.cameraDiagram = (() => {
  const canvas = document.querySelector("#orbit");
  const ctx = canvas.getContext("2d");
  const hint = document.querySelector("#path-hint");
  let data, frame = 0, yaw, pitch, drag;
  let zoom=1;
  const projected={};
  const colors = {reference:"#de641d",target:"#3652e7"};
  const paths = ["reference","target"];
  function reset() {
    zoom = 1;
    yaw = -.32;
    pitch = .52;
    draw(frame);
  }
  function draw(t) {
    if (!data || !canvas.clientWidth) return;
    frame = t;
    const w = canvas.clientWidth, h = canvas.clientHeight, ratio = Math.min(2,devicePixelRatio);
    if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
      canvas.width = Math.round(w*ratio);
      canvas.height = Math.round(h*ratio);
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,w,h);
    const small = w < 265, icon = Math.min(w*.075,h*.12);
    const cos = Math.cos(yaw), sin = Math.sin(yaw), cp=Math.cos(pitch),sp=Math.sin(pitch);
    const project = ([x,y,z]) => [cos*x - sin*z, cp*y - sp*(sin*x+cos*z)];
    const points = [...data.reference,...data.target];
    const coords = points.map(project);
    const bounds = [0,1].map(i=>{
      const a=coords.map(p=>p[i]);
      return [Math.min(...a),Math.max(...a)];
    });
    const [[x0,x1],[y0,y1]]=bounds;
    const scale = zoom * Math.min((w-icon*3.6)/Math.max(1e-6,x1-x0),
      Math.max(h*.24, h-(small?52:67)-icon*2)/Math.max(1e-6,y1-y0));
    const screen = ([x,y]) => [w/2+(x-(x0+x1)/2)*scale,h/2+4+(y-(y0+y1)/2)*scale];
    const transform = point => screen(project(point));
    const line = (pairs,color,width,fill) => {
      ctx.beginPath();
      for(const [x,y] of pairs) ctx.lineTo(x,y);
      ctx.strokeStyle=color; ctx.lineWidth=width; ctx.lineJoin="round"; ctx.lineCap="round";
      if(fill){ctx.fillStyle=fill;ctx.fill();}
      ctx.stroke();
    };
    const circle = ([x,y],r,color,border) => {
      ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();
      if(border){ctx.strokeStyle=border;ctx.lineWidth=1.2;ctx.stroke();}
    };
    // Orientation grid only. No scene depth or inferred geometry enters this plot.
    const fade = ctx.createRadialGradient(w/2,h/2,0,w/2,h/2,w*.61);
    fade.addColorStop(0,"#7d93c966");fade.addColorStop(1,"#8aa0d000");
    const grid = (x,z) => {
      const [i,j] = project([x,0,z]);
      return [w/2+i*w/15,h*.57+j*w/15];
    };
    ctx.save();
    ctx.beginPath();ctx.rect(0,small?23:34,w,h-(small?43:62));ctx.clip();
    for(let i=-16;i<=16;i++){
      line([grid(i,-18),grid(i,18)],fade,.7);
      line([grid(-18,i),grid(18,i)],fade,.7);
    }
    ctx.restore();
    for (const key of paths) {
      const color=colors[key], path=data[key].map(transform);
      projected[key]=path;
      line(path,color+"80",small?1.4:2);
      line(path.slice(0,t+1),color,small?1.7:2.8);
      // Every fourth pose was sampled for camera conditioning.
      for(let i=0;i<path.length;i+=4)circle(path[i],small?1.4:2.4,i<=t?color:"#fff",color);
    }
    for(const key of paths){
      const color=colors[key];
      const [x,y] = transform(data[key][t]);
      const [a,b,c]=data[key+"Forward"][t];
      const right = [c,0,-a].map(n=>n/(Math.hypot(a,c)||1));
      const down = [b*right[2],c*right[0]-a*right[2],-b*right[0]];
      const corners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>{
        const [dx,dy]=project([a,b,c].map((v,k)=>1.22*v + .71*i*right[k]+.44*j*down[k]));
        return [x+icon*dx,y+icon*dy];
      });
      for(let i=0;i<4;i++) line([[x,y],corners[i],corners[(i+1)%4],[x,y]],color,1.1,color+"20");
      line([...corners,corners[0]],color,1.6,color+"30");
      circle([x,y],small?3.3:5.3,color,"#fff");
    }
  }
  function rotate(dx,dy){
    yaw+=dx;
    pitch=Math.max(-1.48,Math.min(1.48,pitch+dy));
    draw(frame);
  }
  window.bindWheelZoom?.(canvas, factor=>{
    const before=zoom;
    zoom=Math.max(.55,Math.min(3,zoom*factor));
    if(zoom!==before)draw(frame);
    return zoom!==before;
  });
  canvas.addEventListener("pointerdown",e=>{
    hint.hidden=true;
    canvas.setPointerCapture(e.pointerId);
    drag={x:e.clientX,y:e.clientY,moved:false};
  });
  function nearest(e){
    const bounds=canvas.getBoundingClientRect();
    const x=e.clientX-bounds.left,y=e.clientY-bounds.top;
    let r=e.pointerType==="touch"?24:15,nearestFrame=-1;
    for(const key of paths){
      projected[key]?.forEach(([u,v],i)=>{
        const d=Math.hypot(x-u,y-v);
        if(d<r){r=d;nearestFrame=i;}
      });
    }
    return nearestFrame;
  }
  canvas.addEventListener("pointermove",e=>{
    if(!drag||!canvas.hasPointerCapture(e.pointerId)){
      const index=nearest(e);
      canvas.style.cursor=index<0?"grab":"pointer";
      hint.hidden=index<0;
      if(!hint.hidden){
        hint.textContent="Frame "+(index+1);
        hint.style.left=Math.max(44,Math.min(canvas.clientWidth-44,e.offsetX))+"px";
        hint.style.top=(e.offsetY>50?e.offsetY-37:e.offsetY+10)+"px";
      }
      return;
    }
    if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4)return;
    drag.moved=true;
    canvas.style.cursor="grabbing";
    rotate((e.clientX-drag.x)*.012,(e.clientY-drag.y)*.012);
    drag.x=e.clientX;drag.y=e.clientY;
  });
  canvas.addEventListener("pointerup",e=>{
    if(drag&&!drag.moved){
      const index=nearest(e);
      if(index>=0)canvas.dispatchEvent(new CustomEvent("cameraseek",{detail:index}));
    }
    canvas.style.cursor="grab";
  });
  canvas.addEventListener("lostpointercapture",()=>drag=null);
  canvas.addEventListener("pointerleave",()=>hint.hidden=true);
  canvas.addEventListener("keydown",e=>{
    const offsets = {ArrowLeft:[-.15,0],ArrowRight:[.15,0],ArrowUp:[0,-.15],ArrowDown:[0,.15]};
    if(!offsets[e.key])return;
    e.stopPropagation();e.preventDefault();rotate(...offsets[e.key]);
  });
  document.querySelector("#reset-camera").addEventListener("click",reset);
  new ResizeObserver(()=>draw(frame)).observe(canvas);
  return {draw,setPath(path,keepOrientation){data=path;frame=0;if(!keepOrientation)reset();}};
})();
