"use strict";
// The eight columns and the specific camera for each clip follow the public DAVIS gallery.
// Horse jump uses camera 02 here and camera 01 in the 4D viewer.
(() => {
  const examples=[
    ["bear_cam02","Bear",81],
    ["bmx-bumps_cam05","BMX",81],
    ["breakdance-flare_cam08","Breakdance",71],
    ["car-roundabout_cam02","Roundabout",75],
    ["car-shadow_cam02","Car shadow",40],
    ["car-turn_cam10","Car turn",80],
    ["hike_cam02","Mountain hike",80],
    ["horsejump-high_cam02","Horse jump",50],
    ["kite-walk_cam09","Kite walk",80],
    ["mallard-fly_cam03","In flight",70],
    ["mallard-water_cam10","Mallards",80],
    ["motorbike_cam10","Motorbike",43],
    ["paragliding_cam02","Paragliding",70],
    ["parkour_cam09","Parkour",81],
    ["soccerball_cam08","Football",48],
    ["swing_cam02","Swing",60],
    ["train_cam01","Train",80]
  ].map(([id,name,frames])=>({id,name,frames}));
  const roles=[
    ["reference","Reference"],
    ["gen3c","GEN3C"],
    ["recammaster","ReCamMaster"],
    ["ours_recammaster","ReCamMaster + MVTrack4Gen"],
    ["neoverse","NeoVerse"],
    ["trajcrafter","TrajectoryCrafter"],
    ["redirector","ReDirector"],
    ["ours_redirector","ReDirector + MVTrack4Gen"]
  ];
  const stage=one("#lab-stage"),grid=one("#lab-videos"),strip=one("#lab-scenes");
  const retry=one("#lab-retry"),status=one("#lab-status");
  const modes=all("#lab-mode button");
  const linkedScene=()=>{
    const match=location.hash.match(/^#(?:compare-lab[?&/:]|lab-)(?:scene=)?([-a-z0-9_]+)$/i);
    const key=match?.[1] || (location.hash==="#compare-lab" && new URLSearchParams(location.search).get("scene"));
    return examples.find((item,i)=>item.id===key || Number(key)===i+1);
  };
  const root=entry=>entry===examples[8]?"davis/":projectSource+"videos/compare/";
  const src=(entry,role)=>root(entry)+entry.id+"/"+role+".mp4";
  let selected=linkedScene() || examples[0],mode="all",version=0;
  let inView=false, ahead=null, ended=false;
  const next=()=>examples[(examples.indexOf(selected)+1)%examples.length];
  // This player alone advances through scenes. Keep the 4D viewer's clock intact.
  class ComparisonClock extends SharedFrames {
    update(){
      this.stop();
      if(ended)status.textContent="";
      if(!this.ready || !inView || document.hidden || !this.visible || !this.running || this.dragging)return;
      if(ended){advance();return}
      // A first frame can arrive long before all 8 decoders can play.
      // Wait at one common time instead of repeatedly seeking slow videos.
      const token=this.run;
      const resume=()=>{if(token===this.run)this.update()};
      let waiting=false;
      for(const video of this.videos){
        video.loop=false;
        video.oncanplay=video.onseeked=null;
        if(video.readyState<3 || video.seeking){
          video.oncanplay=video.onseeked=resume;
          waiting=true;
        }
      }
      if(waiting)return;
      if(this.prime){
        this.prime=false;
        this.raf=requestAnimationFrame(()=>{this.raf=requestAnimationFrame(resume)});
        return;
      }
      const [reference,...outputs]=this.videos;
      const rate=this.slow?.5:1;
      const sync=()=>{
        if(token!==this.run)return;
        const time=reference.currentTime;
        const frame=Math.min(selected.frames-1,Math.floor(time*16+.001));
        if(frame!==this.frame)this.show(frame);
        for(const v of outputs){
          if(v.ended)continue;
          const delta=time-v.currentTime;
          // Avoid an endless string of expensive corrective seeks while the
          // eight decoders start. Small drift can be removed during playback.
          if(Math.abs(delta)>.070 || (v.readyState<3 && !v.seeking)){
            this.stop();
            this.seek(frame);
            this.update();
            return;
          }
          const target=rate*(Math.abs(delta)<.009?1:delta>0?1.06:.94);
          if(v.playbackRate!==target)v.playbackRate=target;
        }
        this.raf=requestAnimationFrame(sync);
      };
      for(const video of this.videos)video.playbackRate=rate;
      Promise.all(this.videos.map(v=>v.play())).then(()=>{
        if(token===this.run){this.icon(true);sync()}
      }).catch(()=>{
        if(token===this.run){this.running=false;this.stop()}
      });
    }
    seek(frame){
      ended=false;
      this.show(frame);
      const time=frame?(frame+.01)/16:0;
      for(const video of this.videos){
        if(video.readyState && Math.abs(video.currentTime-time)>.001)video.currentTime=time;
      }
    }
  }
  const clock=new ComparisonClock("#lab-stage","#lab-frame","#lab-play",frame=>{
    one("#lab-counter").textContent=pad(frame+1)+" / "+pad(selected.frames);
    if(clock.ready && clock.running && !clock.dragging && inView && !document.hidden &&
       frame>=selected.frames-20 && !navigator.connection?.saveData)prepare();
  });
  function makeVideo(name){
    const v=document.createElement("video");
    v.muted=true;v.playsInline=true;v.preload="none";
    v.setAttribute("aria-label",name);
    return v;
  }
  grid.setAttribute("role","group");
  clock.slider.oninput=()=>{
    clock.stop();
    clock.seek(clock.slider.valueAsNumber);
    if(!clock.dragging)clock.update();
  };
  const panels=roles.map(([role,name])=>{
    const panel=document.createElement("button"),picture=document.createElement("span");
    const video=makeVideo(name);
    picture.className="lab-picture";
    picture.append(video);
    const caption=document.createElement("span");
    caption.textContent=name;
    panel.dataset.role=role;
    panel.append(picture,caption);
    grid.append(panel);
    return {role,name,panel,video};
  });
  function release(video){
    video.onended=video.onloadeddata=video.onerror=video.oncanplay=video.onseeked=null;
    video.pause();
    if(video.hasAttribute("src")){
      video.removeAttribute("src");
      video.load();
    }
  }
  function discard(){
    if(!ahead)return;
    for(const video of ahead.videos.values())release(video);
    ahead=null;
  }
  // At most one upcoming scene, only for the visible roles and only near the end.
  function prepare(){
    if(ahead)return;
    const batch=ahead={entry:next(),videos:new Map(),failed:false};
    for(const item of panels){
      if(item.panel.hidden)continue;
      const v=makeVideo(item.name);
      batch.videos.set(item.role,v);
      const ready=()=>{
        if(ahead===batch && ended)advance();
      };
      v.onloadeddata=ready;
      v.onerror=()=>{batch.failed=true;ready()};
      v.preload="auto";
      v.src=src(batch.entry,item.role);
    }
  }
  function advance(){
    if(!inView || !clock.visible || document.hidden || !clock.running || clock.dragging)return;
    if(ahead && !ahead.failed && Array.from(ahead.videos.values()).some(v=>v.readyState<2)){
      clock.icon(true);
      status.textContent="Preparing the next scene…";
      return;
    }
    select(next(),mode,grid.dataset.layout==="2");
  }
  function finished(){
    if(!clock.ready || clock.videos[0]!==this || !this.ended)return;
    ended=true;
    clock.stop();
    clock.show(selected.frames-1);
    advance();
  }
  function reveal(){
    if(strip.classList.contains("all"))return;
    const card=strip.querySelector('[aria-pressed="true"]');
    if(!card)return;
    const box=strip.getBoundingClientRect(),r=card.getBoundingClientRect();
    const delta=r.right>box.right?r.right-box.right:r.left<box.left?r.left-box.left:0;
    if(delta)strip.scrollBy({left:delta,behavior:reduceMotion?"instant":"smooth"});
  }
  function busy(value,message=""){
    status.textContent=message;
    one("#lab-play").disabled=one("#lab-frame").disabled=value;
    grid.setAttribute("aria-busy",String(value));
  }
  async function select(entry,layout,focus=false){
    const previous=selected;
    ended=false;
    clock.stop();
    const token=++version;
    const frame=previous===entry?clock.frame:0;
    selected=entry;
    mode=layout;
    const group=!focus&&["recammaster","redirector"].includes(mode);
    const shown=mode==="all"?panels:panels.filter(({role})=>role==="reference"||role===mode||group&&role==="ours_"+mode);
    const urls=shown.map(({role})=>src(entry,role));
    const warmed=ahead?.entry===entry && !ahead.failed ? ahead.videos : null;
    for(const item of panels){
      const v=warmed?.get(item.role);
      if(v && shown.includes(item)){
        warmed.delete(item.role);
        release(item.video);
        item.video.replaceWith(v);
        item.video=v;
      }else if(!shown.includes(item))release(item.video);
    }
    clock.prime=!warmed && !frame;
    discard();
    grid.setAttribute("aria-label",entry.name+" · Camera "+entry.id.slice(-2));
    grid.dataset.layout=shown.length;
    modes.forEach(b=>b.setAttribute("aria-pressed",b.dataset.mode===mode&&(mode==="all"||group)));
    for(const card of strip.children)card.setAttribute("aria-pressed",card.dataset.id===entry.id);
    reveal();
    panels.forEach(item=>{
      item.panel.hidden=!shown.includes(item);
      const back=mode!=="all"&&(item.role==="reference"||item.role===mode&&!group);
      const action=item.role==="reference"&&mode==="all"?"Play or pause the comparison":back?"Show all eight videos":"Compare "+item.name+" with reference";
      item.panel.setAttribute("aria-label",action);
      item.panel.onclick=()=>{
        if(mode==="all"&&item.role==="reference")clock.button.click();
        else select(selected,back?"all":item.role,true);
      };
    });
    retry.hidden=true;
    busy(true,"Loading synchronized videos…");
    try{
      shown[0].video.onended=finished;
      const pending=clock.setSources(shown.map(item=>item.video),urls,entry.frames,frame);
      // Let the whole card handle activation, including its caption.
      shown.forEach(({video})=>{video.loop=false;video.onclick=null;});
      await pending;
      if(token===version)busy(false);
    }catch{
      if(token!==version)return;
      busy(true,"Could not load the selected videos. Check your connection or try another scene.");
      retry.hidden=false;
    }
  }
  retry.onclick=()=>select(selected,mode,grid.dataset.layout==="2");
  modes.forEach(button=>button.onclick=()=>select(selected,button.dataset.mode));
  one("#lab-slow").onclick=e=>{
    clock.slow=!clock.slow;
    e.currentTarget.textContent=clock.slow?"0.5×":"1×";
    e.currentTarget.setAttribute("aria-pressed",clock.slow);
    clock.update();
  };
  examples.forEach((entry,i)=>{
    const card=makeSceneCard(entry,i,false);
    card.onclick=()=>{
      select(entry,mode,grid.dataset.layout==="2");
      if(stage.getBoundingClientRect().top<0)stage.scrollIntoView({block:"start",behavior:reduceMotion?"instant":"smooth"});
    };
    card.setAttribute("aria-pressed",entry===selected);
    strip.append(card);
  });
  one("#lab-all").onclick=e=>{
    const open=strip.classList.toggle("all");
    e.currentTarget.setAttribute("aria-expanded",open);
    e.currentTarget.querySelector("span").textContent=open?"Filmstrip":"View all";
  };
  new IntersectionObserver(([entry])=>{
    const visible=entry.isIntersecting &&
      entry.intersectionRect.height>=Math.min(entry.boundingClientRect.height,innerHeight)*.45;
    if(visible===inView)return;
    inView=visible;
    if(inView && !version)select(selected,mode);
    else clock.update();
  },{threshold:Array.from({length:21},(_,i)=>i/20)}).observe(grid);
  if(linkedScene() && location.hash!=="#compare-lab")stage.scrollIntoView({block:"start",behavior:"instant"});
  window.addEventListener("hashchange",()=>{
    const entry=linkedScene();
    if(entry && entry!==selected){
      select(entry,mode);
      stage.scrollIntoView({block:"start",behavior:"instant"});
    }
  });
})();
