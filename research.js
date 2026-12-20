"use strict";
// The film carries one set of English captions in the picture. The separate
// WebVTT download is also available to readers using a transcript.
const film = one("#film");
if (film) {
  const chapters = [
    [0,"One walk, two views"],[5,"The same step"],[16.5,"A simulated walk"],
    [20,"Matching points"],[35,"Attention across views"],[42,"Joint training"],
    [55,"A new camera path"],[63,"A closer look"],[73,"Measuring motion"],[83,"The landing"]
  ];
  const timelineFilm = one("#film-position");
  const filmPlay = one("#film-play");
  function playFilm(){
    film.play().catch(error=>{
      if(error.name!=="AbortError")film.controls=true;
    });
  }
  function updateChapters(){
    const t=film.currentTime;
    const current=chapters.filter(([start])=>t>=start).length-1;
    all(".chapters button").forEach((b,i)=>{
      if(i===current)b.setAttribute("aria-current","true");
      else b.removeAttribute("aria-current");
    });
    if(timelineFilm){
      timelineFilm.value=t;
      timelineFilm.setAttribute("aria-valuetext",elapsed(t));
      one("#film-clock").textContent=elapsed(t)+" / 1:30";
      filmPlay.setAttribute("aria-label",film.paused?"Play film":"Pause film");
      one("#film-play use").setAttribute("href",film.paused?"#play":"#pause");
    }
  }
  for(const [time,title] of chapters){
    const button=document.createElement("button"), stamp=document.createElement("span");
    stamp.textContent=elapsed(time);
    button.dataset.time=time;
    button.append(stamp,title);
    button.addEventListener("click",()=>{film.currentTime=time;playFilm();});
    one(".chapters").append(button);
  }
  if(timelineFilm){
    film.controls=false;
    film.tabIndex=0;
    one(".film-transport").hidden=false;
    const toggleFilm=()=>film.paused?playFilm():film.pause();
    filmPlay.addEventListener("click",toggleFilm);
    film.addEventListener("click",()=>{if(!film.controls)toggleFilm();});
    film.addEventListener("keydown",e=>{
      if(film.controls)return;
      if(e.key===" "||e.key==="Enter"){e.preventDefault();toggleFilm();}
      if(e.key==="ArrowRight"||e.key==="ArrowLeft"){
        e.preventDefault();
        film.currentTime=Math.min(90,Math.max(0,film.currentTime+(e.key==="ArrowRight"?5:-5)));
      }
    });
    timelineFilm.addEventListener("input",()=>{
      if(!film.readyState){film.preload="auto";film.load();}
      film.currentTime=timelineFilm.valueAsNumber;
    });
    one("#film-full").addEventListener("click",()=>{
      if(film.requestFullscreen)film.requestFullscreen().catch(()=>{film.controls=true;});
      else if(film.webkitEnterFullscreen)film.webkitEnterFullscreen();
    });
    document.addEventListener("fullscreenchange",()=>{film.controls=document.fullscreenElement===film;});
  }
  for(const name of ["play","pause","timeupdate","seeked","loadedmetadata"])film.addEventListener(name,updateChapters);
  updateChapters();
  document.addEventListener("visibilitychange",()=>{if(document.hidden)film.pause();});
  new IntersectionObserver(([entry])=>{if(!entry.isIntersecting) film.pause();}).observe(film);
}

// Cross-view correspondence PCK (%), Table 6 of the revised manuscript.
const pck = [[0,12.3,12.5],[3,11.7,15.3],[6,13.3,14.7],[9,11.4,13.1],[12,7.5,9.6],
  [15,36.0,47.3],[18,55.1,64.4],[21,21.2,24.1],[24,51.4,56.2],[27,1.5,2.5],[29,20.8,22.2]];
for(const [layer,base,ours] of pck){
  const button=document.createElement("button");
  const values=[base,ours].map(v=>v.toFixed(1)+"%").join(" → ");
  button.setAttribute("aria-label","Layer "+layer+" · "+values);
  const bars=document.createElement("span");
  bars.className="bars";
  for(const score of [base,ours]){
    const bar=document.createElement("i");
    bar.style.height=score/70*100+"%";
    bars.append(bar);
  }
  button.append(bars,String(layer));
  function show(){
    all("#chart button").forEach(b=>b.setAttribute("aria-pressed",b===button));
    one("#metric").textContent="Layer "+layer+" · "+values+" (+"+(ours-base).toFixed(1)+" pp)";
  }
  button.addEventListener("click",show);
  button.addEventListener("pointerenter",show);
  one("#chart").append(button);
}
one("#chart").children[6].click();
let noticeTimer;
async function copyText(value,message) {
  let copied=false;
  try {
    await navigator.clipboard.writeText(value);
    copied=true;
  } catch {
    const input=document.createElement("textarea");
    input.value=value;
    input.style.cssText="position:fixed;left:-10000px;top:0";
    document.body.append(input);
    input.select();
    copied=document.execCommand("copy");
    input.remove();
  }
  if(!copied){window.prompt("Copy this text",value);return;}
  clearTimeout(noticeTimer);
  one("#notice").textContent=message;
  noticeTimer=setTimeout(()=>one("#notice").textContent="",2200);
}
one("#copy").addEventListener("click",()=>copyText(one("#bibtex").textContent,"BibTeX copied"));

// Load only the selected DAVIS triplet, and only when the results approach the viewport.
// Each source is 16 fps. Published clips end at different lengths across examples.
(() => {
  const samples=[
    {dir:"kite-walk_cam09",model:"ReDirector",frames:80,key:78,
      note:"Camera 09 · Late in the shot, the baseline shows an empty beach. The rider stays visible with MVTrack4Gen."},
    {dir:"paragliding_cam02",model:"ReDirector",frames:70,key:46,
      note:"Camera 02 · Follow the red and white canopy as the camera moves. It disappears from the baseline view."},
    {dir:"swing_cam02",model:"ReCamMaster",frames:60,key:30,
      note:"Camera 02 · Watch the rider’s upper body as the swing passes the wooden frame. The background shows through in the baseline."}
  ];
  const container=one("#davis");
  const tabs=all("#davis-scenes button");
  const lanes=all(".triplet video");
  const slider=one("#davis-time");
  const control=one("#davis-play");
  let sample, animation, loading=false, run=0, resumeOnRelease=false;
  function stamp(index){
    slider.value=index;
    one("#davis-stamp").textContent=(index/16).toFixed(2)+" s";
  }
  function pause(){
    run++;
    cancelAnimationFrame(animation);
    lanes.forEach(v=>v.pause());
    one("#davis-play use").setAttribute("href","#play");
    control.setAttribute("aria-label","Play comparison");
  }
  function step(index){
    const position=(index+.01)/16;
    lanes.forEach(v=>{v.currentTime=position;});
    stamp(index);
  }
  function align(){
    const t=lanes[0].currentTime;
    for(const v of lanes.slice(1)){
      if(Math.abs(v.currentTime-t)>.04&&!v.seeking)v.currentTime=t;
    }
    stamp(Math.min(sample.frames-1,Math.floor(t*16)));
    animation=requestAnimationFrame(align);
  }
  function play(){
    if(loading)return;
    if(slider.valueAsNumber>=sample.frames-2)step(0);
    const token=++run;
    Promise.all(lanes.map(v=>v.play())).then(()=>{
      if(run!==token)return;
      one("#davis-play use").setAttribute("href","#pause");
      control.setAttribute("aria-label","Pause comparison");
      align();
    }).catch(()=>{if(run===token)pause();});
  }
  function select(i){
    pause();
    sample=samples[i];
    loading=true;
    control.disabled=slider.disabled=one("#davis-moment").disabled=true;
    slider.max=sample.frames-1;
    stamp(sample.key);
    const model=sample.model.toLowerCase();
    tabs.forEach((b,j)=>b.setAttribute("aria-pressed",j===i));
    one("#baseline-name").textContent=sample.model;
    one("#davis-note").textContent=sample.note;
    lanes.forEach((v,j)=>{
      v.preload="auto";
      v.src="davis/"+sample.dir+"/"+["reference",model,"ours_"+model][j]+".mp4";
    });
  }
  for(const video of lanes){
    video.addEventListener("loadedmetadata",()=>{
      if(loading&&lanes.every(v=>v.readyState>=1)){
        loading=false;
        control.disabled=slider.disabled=one("#davis-moment").disabled=false;
        step(sample.key);
      }
    });
    video.addEventListener("click",()=>control.click());
    video.addEventListener("error",()=>{
      pause();
      one("#davis-note").textContent="This comparison could not load. Select the scene to try again.";
    });
  }
  tabs.forEach((b,i)=>b.addEventListener("click",()=>select(i)));
  control.addEventListener("click",()=>lanes[0].paused?play():pause());
  one("#davis-moment").addEventListener("click",()=>{pause();step(sample.key);});
  slider.addEventListener("pointerdown",e=>{
    slider.setPointerCapture(e.pointerId);
    resumeOnRelease=!lanes[0].paused;
    pause();
  });
  slider.addEventListener("input",()=>step(slider.valueAsNumber));
  slider.addEventListener("lostpointercapture",()=>{
    if(resumeOnRelease)play();
    resumeOnRelease=false;
  });
  new IntersectionObserver(([entry])=>{
    if(!entry.isIntersecting)pause();
    else if(!sample)select(0);
  },{rootMargin:"100px 0px"}).observe(container);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)pause();});
})();
