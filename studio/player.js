"use strict";
const projectSource=document.currentScript.dataset.projectRoot || "";
// Fetch full point clouds from the original revision, outside the Pages build.
const pointSource="https://raw.githubusercontent.com/cvlab-kaist/MVTrack4Gen/bb3ca905c320fe62a1446a94108427857f3f084c/assets/pointcloud/";

// Reuse the original site's point buffers only when a visitor asks for full detail.
let previewPromise;
function previewScript(file){
  return new Promise((resolve,reject)=>{
    const tag=document.createElement("script");
    tag.onload=resolve;
    tag.onerror=()=>reject(Error("Preview unavailable"));
    tag.src="studio/"+file+".js";
    document.head.append(tag);
  });
}
function localWorld(){
  // Two disjoint samples from each original 30,000-point view. Keep the first
  // sample useful if the visitor has data saver enabled or the second fails.
  if(!previewPromise)previewPromise=Promise.all([
    previewScript("car-shadow"),
    navigator.connection?.saveData?null:previewScript("car-samples").catch(()=>null)
  ]).then(()=>{
    const {manifest,xyz,rgb,tracks}=window.preview4D;
    function bytes(s){
      const raw=atob(s),data=new Uint8Array(raw.length);
      for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
      return data;
    }
    const primary={manifest,pos:new Int16Array(bytes(xyz).buffer),col:bytes(rgb),tracks:new Float32Array(bytes(tracks).buffer)};
    if(!window.extraSamples)return primary;
    const extra={pos:new Int16Array(bytes(window.extraSamples.xyz).buffer),col:bytes(window.extraSamples.rgb)};
    const result={manifest:structuredClone(manifest),tracks:primary.tracks};
    const views=manifest.frames.length*2;
    for(const key of ["pos","col"]){
      const a=primary[key],b=extra[key],na=a.length/views,nb=b.length/views;
      const merged=new a.constructor(a.length+b.length);
      for(let i=0;i<views;i++){
        merged.set(a.subarray(i*na,(i+1)*na),i*(na+nb));
        merged.set(b.subarray(i*nb,(i+1)*nb),i*(na+nb)+na);
      }
      result[key]=merged;
    }
    for(const f of result.manifest.frames)f.condN=f.tarN=result.pos.length/(views*3);
    return result;
  }).catch(error=>{previewPromise=null;throw error;});
  return previewPromise;
}
async function fullWorld(scene,model,signal,progress){
  const base=pointSource+scene.id+"_"+model+"_4d/pc_";
  const expected=scene.size[Number(model==="redirector")];
  let loaded=0;
  async function fetchPart(name){
    const res=await fetch(base+name,{signal});
    if(!res.ok)throw Error("Missing reconstruction data");
    if(!res.body)return res.arrayBuffer();
    const reader=res.body.getReader(),parts=[];
    let length=0;
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      parts.push(value);
      length+=value.length;
      loaded+=value.length;
      progress(Math.min(99,Math.floor(loaded/expected*100)));
    }
    const bytes=new Uint8Array(length);
    let offset=0;
    parts.forEach(part=>{bytes.set(part,offset);offset+=part.length;});
    return bytes.buffer;
  }
  const [json,xyz,rgb,trk]=await Promise.all(["manifest.json","pos.bin","col.bin","trk.bin"].map(fetchPart));
  return {manifest:JSON.parse(new TextDecoder().decode(json)),pos:new Int16Array(xyz),col:new Uint8Array(rgb),tracks:new Float32Array(trk)};
}

// One frame clock for all the panels in each synchronized comparison.
class SharedFrames {
  constructor(stage,slider,button,paint){
    this.slider=one(slider);this.button=one(button);this.paint=paint;
    this.videos=[];
    this.running=!reduceMotion;this.visible=false;this.frame=0;
    this.ready=false;this.slow=false;this.run=0;this.load=0;
    this.button.onclick=()=>{this.running=!this.running;this.update();};
    this.slider.onpointerdown=e=>{
      this.slider.setPointerCapture(e.pointerId);
      this.dragging=true;this.update();
    };
    this.slider.onlostpointercapture=()=>{this.dragging=false;this.update();};
    this.slider.oninput=()=>this.seek(this.slider.valueAsNumber);
    new IntersectionObserver(([entry])=>{
      this.visible=entry.isIntersecting;
      this.update();
    }).observe(one(stage));
    document.addEventListener("visibilitychange",()=>this.update());
  }
  icon(playing){
    this.button.querySelector("use").setAttribute("href",playing?"#pause":"#play");
    this.button.setAttribute("aria-label",playing?"Pause synchronized views":"Play synchronized views");
  }
  show(frame){
    this.frame=frame;this.slider.value=frame;
    this.paint(frame);
  }
  seek(frame){
    this.show(frame);
    for(const video of this.videos)if(video.readyState)video.currentTime=(frame+.01)/16;
  }
  stop(){
    this.run++;
    this.videos.forEach(v=>v.pause());
    cancelAnimationFrame(this.raf);
    this.icon(false);
  }
  update(){
    this.stop();
    if(!this.ready||!this.running||this.dragging||document.hidden||!this.visible)return;
    const token=this.run;
    const sync=()=>{
      if(token!==this.run)return;
      const t=this.videos[0].currentTime;
      const f=Math.min(Number(this.slider.max),Math.floor(t*16+.001));
      if(f!==this.frame)this.show(f);
      for(const video of this.videos.slice(1)){
        if(!video.seeking&&Math.abs(video.currentTime-t)>.045)video.currentTime=t;
      }
      this.raf=requestAnimationFrame(sync);
    };
    this.videos.forEach(v=>v.playbackRate=this.slow?.5:1);
    Promise.all(this.videos.map(v=>v.play())).then(()=>{
      if(token===this.run){this.icon(true);sync();}
    }).catch(()=>{
      if(token===this.run){this.running=false;this.stop();}
    });
  }
  async setSources(videos,urls,frames,frame){
    const token=++this.load;
    this.stop();this.ready=false;this.videos=videos;
    this.slider.max=frames-1;
    this.show(frame);
    await Promise.all(videos.map((v,i)=>new Promise((resolve,reject)=>{
      v.onloadeddata=resolve;v.onerror=()=>reject(Error("Video unavailable"));
      v.preload="auto";v.muted=true;v.loop=true;v.playsInline=true;
      v.onclick=()=>this.button.click();
      if(v.getAttribute("src")===urls[i]&&v.readyState>=2)return resolve();
      v.src=urls[i];
    })));
    if(token!==this.load)return;
    this.seek(this.frame);this.ready=true;
    this.update();
  }
}

function makeSceneCard(entry,i,previews){
  const card=document.createElement("button");
  card.dataset.id=entry.id;card.className="scene-card";
  const img=document.createElement("img");
  img.src="studio/"+entry.id+".webp";img.loading="lazy";img.alt="";
  const label=document.createElement("span");label.textContent=entry.name;
  const badge=document.createElement("i");badge.textContent=pad(i+1);
  card.append(img,label,badge);
  if(previews){
    let video,timer;
    const stop=()=>{clearTimeout(timer);if(video){video.pause();video.hidden=true;}};
    const start=()=>{
      if(reduceMotion)return;
      stop();
      timer=setTimeout(()=>{
        if(!video){
          video=document.createElement("video");
          video.muted=true;video.loop=true;video.playsInline=true;
          video.src="studio/"+entry.id+".mp4";
          card.insertBefore(video,label);
        }
        video.hidden=false;video.play().catch(stop);
      },140);
    };
    card.onpointerenter=start;card.onpointerleave=stop;
    card.onfocus=start;card.onblur=stop;
    document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});
  }
  return card;
}

(()=>{
  const stage=one("#world-stage"),msg=one("#world-loading");
  const retry=one("#world-retry"),detail=one("#world-detail");
  const cloud=new TrackedCloud(one("#world-canvas"));
  const ref=one("#world-ref"),gen=one("#world-gen");
  const films=new SharedFrames("#world-stage","#world-frame","#world-play",frame=>{
    cloud.frame=frame;cloud.invalidate();
    one("#world-position").textContent=pad(frame+1)+" / "+pad(selected.frames);
  });
  let selected=catalog4D[0],model="recam",light=true,started=false;
  let controller,fetching,version=0,loaded=false,auto=false,visible=false,turn;
  const isDemo=()=>selected===catalog4D[0]&&model==="recam";
  function show(message){
    msg.hidden=!message;
    msg.textContent=message;
  }
  function report(error){
    if(error.name==="AbortError")return;
    show(error.message==="Video unavailable"?"Video unavailable. Check your connection.":"Couldn’t load this reconstruction.");
    retry.hidden=false;
  }
  function loadFilms(){
    const path=isDemo()?"studio/":projectSource+"videos/compare/"+selected.id+"/";
    const suffix=cloud.options.trk?"_track.mp4":".mp4";
    const file=model==="recam"?"ours_recammaster":"ours_redirector";
    const token=++version;
    films.setSources([ref,gen],[path+"reference"+suffix,path+file+suffix],selected.frames,films.frame)
      .then(()=>{if(token===version&&loaded){show("");retry.hidden=true;}})
      .catch(error=>{if(token===version)report(error);});
  }
  async function choose(scene,base,low,initialFrame){
    const same=scene===selected;
    const frame=initialFrame??(same?films.frame:0);
    const keepView=same&&!!cloud.data;
    selected=scene;model=base;light=low&&isDemo();
    started=true;loaded=false;
    controller?.abort();controller=new AbortController();
    const {signal}=controller;
    stage.classList.toggle("preview",light);
    for(const el of all("#world-scenes button"))el.setAttribute("aria-pressed",el.dataset.id===scene.id);
    for(const el of all("#world-models button"))el.setAttribute("aria-pressed",el.dataset.id===base);
    one("#world-name").textContent=scene.name;
    one("#world-cam").textContent="Camera "+scene.id.slice(-2);
    one("#world-base").textContent=model==="recam"?"ReCamMaster":"ReDirector";
    const mb=Math.round(scene.size[Number(model==="redirector")]/1e6);
    detail.hidden=false;
    detail.disabled=!isDemo();
    detail.textContent=light?"Full detail · "+mb+" MB":isDemo()?"Light preview":"Full detail · "+mb+" MB";
    retry.hidden=true;
    show("Preparing point cloud…");
    cloud.canvas.style.opacity="0";
    cloud.data=null;
    films.frame=frame;
    if(!isDemo()){ref.poster=gen.poster="studio/"+scene.id+".webp";}
    else{ref.poster="studio/tracking.jpg";gen.poster="studio/rendered.jpg";}
    loadFilms();
    try{
      fetching=light?localWorld():fullWorld(scene,base,signal,percent=>{
        if(!signal.aborted&&retry.hidden)show("Reconstructing · "+percent+"%");
      });
      const buffers=await fetching;
      if(signal.aborted)return;
      cloud.setData(buffers,keepView);
      cloud.canvas.style.opacity="1";
      loaded=true;
      if(retry.hidden)show(films.ready?"":"Preparing videos…");
    }catch(error){if(!signal.aborted)report(error);}
  }
  one("#open-track").onclick=e=>{
    const scene=catalog4D.find(s=>s.id===e.currentTarget.dataset.id);
    if(!cloud.options.trk){
      cloud.options.trk=true;
      one("[data-tog=trk]").setAttribute("aria-pressed",true);
    }
    choose(scene,"recam",scene===catalog4D[0],one("#hero-tracks input").valueAsNumber);
  };
  detail.onclick=()=>choose(selected,model,!light);
  retry.onclick=()=>choose(selected,model,light);
  one("#world-restart").onclick=()=>films.seek(0);
  one("#world-slow").onclick=e=>{
    films.slow=!films.slow;
    e.currentTarget.setAttribute("aria-pressed",films.slow);
    e.currentTarget.textContent=films.slow?"0.5×":"1×";
    films.update();
  };
  for(const b of all("#world-models button"))b.onclick=()=>{
    if(model!==b.dataset.id)choose(selected,b.dataset.id,false);
  };
  let resumeFollow=false;
  for(const b of all(".world-toggle"))b.onclick=()=>{
    const name=b.dataset.tog,o=cloud.options;
    o[name]=!o[name];
    if(name==="cam"){
      if(o.cam){resumeFollow=o.follow;o.follow=false;}
      else o.follow=resumeFollow;
    }
    if(name==="follow"&&o.follow&&o.cam){o.cam=false;cloud.reset();}
    if(!o.ref&&!o.gen)o[name==="gen"?"ref":"gen"]=true;
    for(const el of all(".world-toggle"))el.setAttribute("aria-pressed",o[el.dataset.tog]);
    stage.classList.toggle("tinted",o.tint);
    if(name==="cam")cloud.reset();
    if(name==="trk")loadFilms();
    cloud.invalidate();
  };
  one("#world-trail").oninput=e=>{
    cloud.trail=e.target.valueAsNumber;
    one("#trail-count").textContent=cloud.trail;
    if(!cloud.options.trk)one("[data-tog=trk]").click();
    cloud.invalidate();
  };
  function updateOrbit(){
    cancelAnimationFrame(turn);
    one("#world-auto").setAttribute("aria-pressed",auto);
    one("#world-auto").setAttribute("aria-label",auto?"Stop automatic orbit":"Start automatic orbit");
    if(!auto||!visible||document.hidden)return;
    let last=performance.now();
    function spin(t){
      cloud.yaw+=Math.min(t-last,90)*.00032;
      cloud.invalidate();last=t;
      turn=requestAnimationFrame(spin);
    }
    turn=requestAnimationFrame(spin);
  }
  one("#world-auto").onclick=()=>{auto=!auto;updateOrbit();};
  one("#world-canvas").addEventListener("pointerdown",()=>{auto=false;updateOrbit();});
  one("#world-in").onclick=()=>cloud.zoom(.82);
  one("#world-out").onclick=()=>cloud.zoom(1/.82);
  one("#world-reset").onclick=()=>{auto=false;updateOrbit();cloud.reset();};
  maximize(stage,one("#world-full"));
  document.addEventListener("visibilitychange",updateOrbit);
  const strip=one("#world-scenes");
  catalog4D.forEach((entry,i)=>{
    const b=makeSceneCard(entry,i,true);
    b.title=entry.name+" · "+Math.round(entry.size[0]/1e6)+" MB";
    b.onclick=()=>{
      if(entry!==selected||!loaded||light)choose(entry,model,false);
      if(stage.getBoundingClientRect().top<0)stage.scrollIntoView({block:"start",behavior:reduceMotion?"instant":"smooth"});
    };
    strip.append(b);
  });
  one("#world-all").onclick=e=>{
    const open=strip.classList.toggle("all");
    e.currentTarget.setAttribute("aria-expanded",open);
    e.currentTarget.querySelector("span").textContent=open?"Filmstrip":"View all";
  };
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(visible&&!started)choose(selected,model,light);
    updateOrbit();
  },{rootMargin:"120px"}).observe(stage);
})();
