"use strict";
// Each panel has a primary video clock. The other views follow its frame and stop off screen.
function makeReel(root,selector,slider,control,number,startingSources,advance){
  const lane=all(root+" "+selector);
  const scrub=one(slider);
  const button=one(control);
  let initialized=startingSources,visible=false,planned=!reduceMotion,grab=false,tick,epoch=0;
  const still=startingSources?14:18;
  if(reduceMotion){
    scrub.value=still;
    for(const video of lane){
      const showPosterFrame=()=>{
        if(!planned&&!grab&&scrub.valueAsNumber===still)video.currentTime=(still+.01)/16;
      };
      video.addEventListener("loadedmetadata",showPosterFrame);
      if(video.readyState)showPosterFrame();
    }
  }
  function draw(){
    const t=lane[0].currentTime;
    scrub.value=Math.min(number-1,Math.floor(t*16+.001));
    lane.slice(1).forEach(video=>{
      if(video.readyState>0&&!video.seeking&&Math.abs(video.currentTime-t)>.047)video.currentTime=t;
    });
    tick=requestAnimationFrame(draw);
  }
  function icon(state){
    button.querySelector("use").setAttribute("href",state?"#pause":"#play");
    button.setAttribute("aria-label",(state?"Pause":"Play")+" synchronized videos");
  }
  function pause(){
    epoch++;
    cancelAnimationFrame(tick);
    lane.forEach(video=>video.pause());
    icon(false);
  }
  function update(){
    pause();
    if(!visible||document.hidden||one(root).hidden)return;
    if(!initialized){
      lane.forEach((video,i)=>{
        video.preload="auto";
        video.src="studio/cam0"+(i+1)+".mp4";
      });
      initialized=true;
    }
    if(!planned||grab)return;
    if(advance && lane[0].ended){advance();return;}
    const run=epoch;
    Promise.all(lane.map(v=>v.play())).then(()=>{
      if(run===epoch){icon(true);draw();}
    }).catch(error=>{
      if(run===epoch&&error.name!=="AbortError"){planned=false;pause();}
    });
  }
  if(advance){
    // Use the primary video clock, so pausing or leaving this tab also stops the sequence.
    lane.forEach(video=>video.loop=false);
    lane[0].addEventListener("ended",update);
  }
  button.addEventListener("click",()=>{planned=lane[0].paused;update();});
  scrub.addEventListener("pointerdown",e=>{scrub.setPointerCapture(e.pointerId);grab=true;pause();});
  scrub.addEventListener("input",()=>{
    lane.forEach(video=>video.currentTime=(scrub.valueAsNumber+.01)/16);
  });
  scrub.addEventListener("lostpointercapture",()=>{grab=false;update();});
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;update();}).observe(one(root));
  document.addEventListener("visibilitychange",update);
  return function swap(files,posters,frames){
    pause();
    number=frames;
    scrub.max=number-1; scrub.value=reduceMotion&&!planned?still:0;
    lane.forEach((v,i)=>{
      v.poster="studio/"+posters[i]+".jpg";
      v.src="studio/"+files[i]+".mp4";
    });
    update();
  };
}
const trackSequence=[
  ["jump-reference","jump-ours_recammaster"],
  ["jump-rgb-reference","jump-rgb-generated"],
  ["reference_track","ours_recammaster_track"],
  ["reference","ours_recammaster"]
];
let trackStep=0;
const swapTracks=makeReel("#hero-tracks","video","#hero-tracks input","#hero-tracks .teaser-play",50,true,()=>{
  trackStep=(trackStep+1)%trackSequence.length;
  const jump=trackStep<2;
  const link=one("#open-track");
  link.dataset.id=jump?"horsejump-high_cam01":"car-shadow_cam02";
  link.querySelector("small").hidden=!jump;
  const files=trackSequence[trackStep];
  swapTracks(files,jump?files:["tracking","rendered"],jump?50:40);
});
makeReel("#hero-skate","video","#hero-skate input","#hero-skate button",35,false);
all(".track-teaser video,.teaser-views video").forEach(video=>video.addEventListener("click",()=>{
  video.closest("#hero-tracks,#hero-skate").querySelector("button").click();
}));

function selectDemo(name){
  all("[data-teaser]").forEach(button=>{
    const active=button.dataset.teaser===name;
    one("#"+button.dataset.teaser).hidden=!active;
    button.setAttribute("aria-pressed",active);
  });
}
all("[data-teaser]").forEach(b=>b.addEventListener("click",()=>selectDemo(b.dataset.teaser)));

function maximize(element,button){
  const active=()=>document.fullscreenElement===element||element.classList.contains("expanded");
  function mark(){
    button.querySelector("use").setAttribute("href",active()?"#x":"#expand");
    button.setAttribute("aria-expanded",active());
  }
  button.addEventListener("click",async()=>{
    if(document.fullscreenElement===element){await document.exitFullscreen();return;}
    if(element.requestFullscreen&&!element.classList.contains("expanded")){
      try {await element.requestFullscreen();return;}catch{}
    }
    element.classList.toggle("expanded");
    mark();
  });
  document.addEventListener("fullscreenchange",mark);
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&element.classList.contains("expanded")){element.classList.remove("expanded");mark();}
  });
}
maximize(one("#input-depth"),one("#depth-full"));
let pointExample=0,examples=[];
function depthState({detail}){
  const {index,playing,scenes}=detail;
  if(detail.ready)one("#depth-status").textContent="Drag to rotate · Pinch or scroll to zoom";
  if(scenes)examples=scenes;
  if(Number.isInteger(index))pointExample=index;
  if(examples.length){
    one("#depth-name").textContent=examples[pointExample].title;
    one("#depth-counter").textContent=pad(pointExample+1)+" / "+pad(examples.length);
  }
  one("#depth-pause use").setAttribute("href",playing?"#pause":"#play");
  one("#depth-pause").setAttribute("aria-label",playing?"Pause automatic playback":"Resume automatic playback");
}
document.addEventListener("depthready",depthState);
document.addEventListener("depthchange",depthState);
document.addEventListener("deptherror",e=>{
  depthState(e);
  one("#depth-status").textContent="Depth could not load. Try another scene.";
});
for(const b of all("[data-zoom]"))b.onclick=()=>window.depthView?.zoomBy(Number(b.dataset.zoom));
one("#depth-reset").onclick=()=>window.depthView?.reset();
one("#depth-pause").onclick=()=>window.depthView?.toggleMotion();
function moveDepth(step){
  const view=window.depthView;
  if(!view)return;
  const count=view.scenes.length;
  view.setScene((view.index+step+count)%count);
}
one("#depth-prev").onclick=()=>moveDepth(-1);
one("#depth-next").onclick=()=>moveDepth(1);

// Abstract light ribbons in the backdrop respond to the pointer. They are separate
// from the tracked correspondences embedded in the two authored example videos.
(() => {
  if(!one("#ribbons").getClientRects().length)return;
  const canvas=one("#ribbons"),ctx=canvas.getContext("2d");
  let dy=0,scheduled=false;
  function render(){
    scheduled=false;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const dpr=Math.min(devicePixelRatio,1.5);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    ctx.setTransform(w*dpr/1400,0,0,h*dpr/760,0,0);
    ctx.clearRect(0,0,1400,760);
    const ribbon=ctx.createLinearGradient(0,0,1400,0);
    for(const [pos,c] of [[0,"#538afd"],[.28,"#416af3"],[.56,"#7565f2"],[.84,"#55eddd"],[1,"#2998e0"]])ribbon.addColorStop(pos,c);
    ctx.strokeStyle=ctx.fillStyle=ribbon;
    for(let i=0;i<85;i++){
      const z=i/84;
      ctx.globalAlpha=.16*(1-z*.72);
      ctx.lineWidth=z<.04?1.6:.7;
      ctx.beginPath();
      ctx.moveTo(-50,410+z*155);
      ctx.bezierCurveTo(525,460-z*410,625,672+z*175+dy,970,357+z*260);
      ctx.bezierCurveTo(1100,210+z*430+dy,1300,324-z*510,1520,80+z*170);
      ctx.stroke();
    }
    for(let i=0;i<620;i++){
      const x=(Math.sin(i*72.61)*.5+.5)*1400;
      const y=(Math.cos(i*31.93)*.5+.55)*460+dy*Math.cos(i)*.25;
      ctx.globalAlpha=.08+.42*((i%11)/11);
      ctx.beginPath();ctx.arc(x,y,.55+(i%9)*.09,0,Math.PI*2);ctx.fill();
    }
  }
  new ResizeObserver(render).observe(canvas);
  if(!reduceMotion)one("#intro").addEventListener("pointermove",e=>{
    dy=(e.clientY/innerHeight-.5)*60;
    if(!scheduled){scheduled=true;requestAnimationFrame(render);}
  });
})();
