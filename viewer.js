"use strict";
const one = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
const scenes = [...window.SCENES.filter(item=>item.id!=="scene-18"), ...window.SCENE_UPDATES];
// Keep Rock Face first among the remaining scenes. Links use stable scene IDs.
const featured = new Map([
  "scene-38","scene-25","scene-10","scene-40","scene-35",
  "scene-37","scene-26","scene-05","scene-12","scene-34","scene-06"
].map((id,i)=>[id,i]));
const sceneRank = item => featured.get(item.id) ?? featured.size;
scenes.sort((a,b)=>sceneRank(a)-sceneRank(b));
const anglesFor = item => [item,...(window.SCENE_ANGLES[item.id] || [])];
one("#gallery-count").textContent=scenes.length+" scenes · "+scenes.flatMap(anglesFor).length+" views";
const mainVideo = one("#result");
const refVideo = one("#reference");
const videos = [mainVideo,refVideo];
const library = one("#library");
const stage = one(".stage");
const sceneStrip = one(".filmstrip");
const timeline = one("#seek");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad = n => String(n).padStart(2,"0");
const elapsed = t => Math.floor(t/60)+":"+pad(Math.floor(t%60));
const defaultGalleryRate = 1.5;
let current = 0, angle = 0, rate = defaultGalleryRate, frame = -1;
let scene, pendingTime = 0, animation, playRequest = 0;
let wantsPlayback = !reduceMotion, visible = false, dragging = false;
let galleryStarted=false;

function paintFrame(number){
  const next=Math.max(0,Math.min(number,scene.frames-1));
  if(next===frame)return;
  frame=next;
  timeline.value=frame;
  timeline.style.setProperty("--progress",(100*frame/(scene.frames-1))+"%");
  timeline.setAttribute("aria-valuetext","Frame "+(frame+1)+" of "+scene.frames);
  one("#clock").textContent=elapsed(frame/scene.fps)+" / "+elapsed(scene.duration);
  window.cameraDiagram.draw(frame);
}

function sync(){
  const t=mainVideo.currentTime;
  if(!refVideo.seeking && Math.abs(t-refVideo.currentTime)>.7/scene.fps)refVideo.currentTime=t;
  paintFrame(Math.floor(t*scene.fps+.001));
  animation=requestAnimationFrame(sync);
}

function playState(active){
  one("#toggle use").setAttribute("href",active?"#pause":"#play");
  one("#toggle").setAttribute("aria-label",active?"Pause":"Play");
}

function suspend(){
  playRequest++;
  cancelAnimationFrame(animation);
  for(const v of videos)v.pause();
  playState(false);
}
function resume(){
  if(!wantsPlayback||dragging||document.hidden||!visible||library.open||pendingTime!==null)return;
  cancelAnimationFrame(animation);
  const thisRequest=++playRequest;
  for(const v of videos)v.playbackRate=rate;
  Promise.all(videos.map(v=>v.play())).then(()=>{
    if(thisRequest!==playRequest)return;
    playState(true);
    sync();
  }).catch(error=>{
    if(thisRequest!==playRequest||error.name==="AbortError")return;
    suspend();
    wantsPlayback=false;
  });
}
function toggle(){
  if(pendingTime!==null) wantsPlayback=!wantsPlayback;
  else wantsPlayback=mainVideo.paused;
  if(wantsPlayback)resume();
  else suspend();
}

function seek(number){
  const target=Math.max(0,Math.min(scene.frames-1,Math.round(number)));
  const t=(target+.015)/scene.fps;
  if(pendingTime!==null)pendingTime=t;
  for(const v of videos)if(v.readyState>=1)v.currentTime=t;
  paintFrame(target);
}

function ready(){
  if(pendingTime===null||videos.some(v=>v.readyState<1))return;
  for(const v of videos)if(Math.abs(v.currentTime-pendingTime)>.0005)v.currentTime=pendingTime;
  pendingTime=null;
  resume();
}
for(const video of videos){
  video.addEventListener("loadedmetadata",ready);
  video.addEventListener("error",()=>{
    suspend();
    const message=one("#video-error");
    message.textContent="This video could not load. Try selecting the scene again.";
    message.hidden=false;
  });
}

function sceneHash(){
  return "#"+(scene.shareId||scene.id)+(angle ? "-view-"+(angle+1) : "");
}
function displayFromHash(){
  const [,id,number]=location.hash.match(/^#(scene-\d+)(?:-latest|-view-(\d+))?$/)||[];
  const index=scenes.findIndex(s=>s.id===id);
  if(scene&&index<0)return;
  const i=Math.max(0,index);
  const options=anglesFor(scenes[i]);
  const view=index>=0 && number>0 && number<=options.length ? Number(number)-1 : 0;
  selectScene(i,view,false);
  if(index>=0)one("#gallery").scrollIntoView({block:"start",behavior:"instant"});
}

function selectScene(index,view,userAction=true){
  const next=(index+scenes.length)%scenes.length;
  const same=scene&&next===current;
  const options=anglesFor(scenes[next]);
  const target=view??(same?angle:0);
  const t=same?(pendingTime??mainVideo.currentTime):0;
  const keepReference=same&&scene.reference===options[target].reference;
  suspend();
  current=next;
  angle=target;
  scene=options[angle];
  frame=-1;
  pendingTime=t;
  timeline.max=scene.frames-1;
  stage.classList.toggle("portrait",scene.height>scene.width);
  stage.classList.toggle("square",scene.height===scene.width);
  stage.style.setProperty("--video-ratio",scene.width/scene.height);
  one(".position").textContent=pad(current+1)+" / "+scenes.length;
  one("#scene-name").textContent=scene.title;
  one("#motion").textContent=scene.camera;
  one("#video-error").hidden=true;
  all(".thumb").forEach(button=>button.setAttribute("aria-pressed",Number(button.dataset.index)===current));
  if(!same){
    const card=sceneStrip.children[current];
    sceneStrip.scrollTo({left:card.offsetLeft-sceneStrip.offsetLeft-(sceneStrip.clientWidth-card.clientWidth)/2,
      behavior:userAction&&!reduceMotion?"smooth":"instant"});
    const choices=one("#angles");
    choices.replaceChildren();
    if(options.length>1){
      const title=document.createElement("span");
      title.textContent="Target camera";
      choices.append(title);
      options.forEach((option,i)=>{
        const button=document.createElement("button");
        button.title=option.camera+" ("+(i+1)+")";
        button.setAttribute("aria-label","Switch target camera to "+option.camera);
        button.textContent=option.camera.split(" ")[0];
        button.addEventListener("click",()=>{if(angle!==i)selectScene(current,i);});
        choices.append(button);
      });
    }
  }
  all("#angles button").forEach((b,i)=>b.setAttribute("aria-pressed",i===angle));
  if(userAction)history.replaceState(null,"",sceneHash());
  mainVideo.poster=scene.poster;
  if(!keepReference)refVideo.poster=scene.referencePoster;
  if(galleryStarted||userAction)loadGalleryVideos(keepReference);
  window.cameraDiagram.setPath(scene.trajectoryData,Boolean(same));
  paintFrame(Math.floor(t*scene.fps+.001));
}
function loadGalleryVideos(same){
  // Posters alone are enough while only the first-screen teaser is visible.
  if(!same||!galleryStarted){
    refVideo.preload="auto";
    refVideo.muted=true;
    refVideo.src=scene.reference;
  }
  mainVideo.preload="auto";
  mainVideo.muted=true;
  mainVideo.src=scene.result;
  galleryStarted=true;
}

let previewTimer;
const preview=document.createElement("video");
preview.muted=true;
preview.playsInline=true;
preview.loop=true;
preview.setAttribute("aria-hidden","true");
function stopPreview(){
  clearTimeout(previewTimer);
  if(!preview.parentNode)return;
  preview.pause();
  preview.remove();
  preview.removeAttribute("src");
  preview.load();
}
function thumbnail(item,i){
  const button=document.createElement("button");
  button.className="thumb";
  button.dataset.index=i;
  const count=anglesFor(item).length;
  button.setAttribute("aria-label",item.title+", "+(count>1?count+" views":item.camera));
  const img=new Image();
  img.alt="";
  img.loading="lazy";
  img.src=item.poster;
  const label=document.createElement("span");
  label.textContent=item.title;
  button.append(img,label);
  if(count>1){
    const tag=document.createElement("b");
    tag.textContent=count+" views";
    button.append(tag);
  }
  button.addEventListener("pointerenter",event=>{
    if(event.pointerType!=="mouse"||reduceMotion||navigator.connection?.saveData)return;
    stopPreview();
    previewTimer=setTimeout(()=>{
      preview.poster=item.poster;
      preview.src=item.preview;
      button.insertBefore(preview,label);
      preview.play().catch(()=>{});
    },170);
  });
  button.addEventListener("pointerleave",stopPreview);
  button.addEventListener("click",()=>{
    stopPreview();
    if(library.open)library.close();
    selectScene(i);
    if(one("#player").getBoundingClientRect().top<0)one("#gallery").scrollIntoView({block:"start"});
  });
  return button;
}
scenes.forEach((item,i)=>sceneStrip.append(thumbnail(item,i)));
function stepScene(direction){
  selectScene(current+direction);
}
one("#shuffle").addEventListener("click",()=>{
  stepScene(1+Math.floor(Math.random()*(scenes.length-1)));
});
function filterTiles(category){
  all(".filters button").forEach(b=>b.setAttribute("aria-pressed",b.textContent===category));
  all(".tiles .thumb").forEach(button=>{
    button.hidden=category!=="All"&&scenes[button.dataset.index].category!==category;
  });
  library.scrollTop=0;
}
for(const category of ["All",...new Set(scenes.map(item=>item.category))]){
  const button=document.createElement("button");
  button.className="pill";
  button.textContent=category;
  button.addEventListener("click",()=>filterTiles(category));
  one(".filters").append(button);
}
one("#browse").addEventListener("click",()=>{
  suspend();
  if(!one(".tiles").childElementCount){
    scenes.forEach((item,i)=>{
      const button=thumbnail(item,i);
      button.setAttribute("aria-pressed",current===i);
      one(".tiles").append(button);
    });
  }
  library.showModal();
  filterTiles("All");
});
one("#dismiss").addEventListener("click",()=>library.close());
library.addEventListener("click",event=>{
  if(event.target!==library)return;
  const r=library.getBoundingClientRect();
  if(event.clientX<r.left||event.clientY<r.top||event.clientX>r.right||event.clientY>r.bottom)library.close();
});
library.addEventListener("close",()=>{stopPreview();resume();});
one("#following").addEventListener("click",()=>stepScene(1));
one("#previous").addEventListener("click",()=>stepScene(-1));
one("#toggle").addEventListener("click",toggle);
const nextSpeed=()=>rate===1?defaultGalleryRate:1;
function setSpeed(speed){
  rate=speed;
  // Loading a different scene or camera resets playbackRate to defaultPlaybackRate.
  for(const v of videos)v.defaultPlaybackRate=v.playbackRate=rate;
  const button=one("#speed");
  button.textContent=rate+"×";
  button.title="Switch to "+nextSpeed()+"×";
  button.setAttribute("aria-label","Playback speed "+rate+"×. "+button.title);
}
setSpeed(rate);
one("#speed").addEventListener("click",()=>setSpeed(nextSpeed()));
timeline.addEventListener("pointerdown",event=>{
  timeline.setPointerCapture(event.pointerId);
  dragging=true;
  suspend();
});
timeline.addEventListener("input",()=>seek(Number(timeline.value)));
timeline.addEventListener("lostpointercapture",()=>{dragging=false;resume();});
one("#orbit").addEventListener("cameraseek",event=>seek(event.detail));
one("#share").addEventListener("click",()=>{
  const url=new URL(location.href);
  url.hash=sceneHash();
  copyText(url.href,"Scene link copied");
});
one("#compare").addEventListener("click",event=>{
  const comparing=stage.classList.toggle("compare");
  event.currentTarget.setAttribute("aria-pressed",String(comparing));
});

for(const video of videos){
  let start,swiped=false;
  video.addEventListener("pointerdown",e=>{start=[e.clientX,e.clientY];swiped=false;});
  video.addEventListener("pointerup",e=>{
    if(!start)return;
    const dx=e.clientX-start[0],dy=e.clientY-start[1];
    start=null;
    if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.6){
      swiped=true;
      stepScene(dx<0?1:-1);
    }
  });
  video.addEventListener("click",()=>{if(!swiped)toggle();swiped=false;});
  one("#full-"+video.id).addEventListener("click",async()=>{
    if(video.requestFullscreen){
      try{await video.requestFullscreen();return;}catch{}
    }
    if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();
    else window.open(video.src,"_blank","noopener");
  });
}
document.addEventListener("visibilitychange",()=>document.hidden?suspend():resume());
const galleryObserver=new IntersectionObserver(([entry])=>{
  visible=entry.isIntersecting&&entry.intersectionRatio>=.1;
  if(visible){
    if(!galleryStarted)loadGalleryVideos(false);
    resume();
  }
  else suspend();
},{threshold:[0,.1]});
document.addEventListener("keydown",e=>{
  if(!visible||library.open||e.altKey||e.ctrlKey||e.metaKey||
    (e.target!==document.body&&!e.target.closest("#gallery"))||
    e.target.matches("input,textarea,select,[contenteditable]"))return;
  if(e.key===" "&&!e.target.closest("button,summary")){e.preventDefault();toggle();}
  if(e.key==="ArrowRight"||e.key==="ArrowLeft"){
    e.preventDefault();
    stepScene(e.key==="ArrowRight"?1:-1);
  }
  if(e.key==="."||e.key===","){
    wantsPlayback=false;
    suspend();
    seek(frame+(e.key==="."?1:-1));
  }
  if(/^[123]$/.test(e.key))all("#angles button")[Number(e.key)-1]?.click();
});
displayFromHash();
window.addEventListener("hashchange",displayFromHash);
// Measure after font layout. On a short phone a temporary fallback font can
// otherwise expose the gallery just long enough to start two downloads.
requestAnimationFrame(()=>document.fonts.ready.then(()=>{
  if(/^#scene-\d+/.test(location.hash)&&Math.abs(one("#gallery").getBoundingClientRect().top)<120){
    one("#gallery").scrollIntoView({block:"start",behavior:"instant"});
  }
  galleryObserver.observe(one("#player"));
}));
