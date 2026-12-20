/* The film and the live camera stage share one timeline. The hiker's short
   walk cycle is local to the renderer and never seeks this control. */
'use strict'
const story=(()=>{
 const byId=id=>document.getElementById(id)
 const main=document.querySelector('main')
 const video=byId('lead'),play=byId('play'),timeline=byId('timeline'),stamp=byId('film-time')
 const chapters=[...document.querySelectorAll('#chapters button')]
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 const steps=[0,4.45,7.1,12.41],introLength=15,liveLength=10
 let wantsPlay=!reduced.matches,visible=false,live=false,waiting=null,started=false
 let progress=0,shown=''
 function caption(t){
   main.classList.toggle('point-step',t>=4.39&&t<steps[3])
   main.classList.toggle('target-step',t>=steps[3])
 }
 // Follow the presented image, including the last captioned frame (297 of 360).
 function onFrame(now,frame){
   if(!live&&!waiting)caption(frame.mediaTime)
   video.requestVideoFrameCallback(onFrame)
 }
 video.requestVideoFrameCallback?.(onFrame)
 function display(t,extended=false){
   if(live||video.paused||!video.requestVideoFrameCallback)caption(t)
   progress=t
   timeline.value=t
   const seconds='0:'+String(Math.floor(t)).padStart(2,'0')
   const text=extended?'Live':seconds+' / 0:25'
   if(shown!==text){
     stamp.textContent=shown=text
     timeline.setAttribute('aria-valuetext',extended?'Live · Any free target view':seconds+' of 0:25')
   }
 }
 function status(){
   if(live||waiting)return
   play.setAttribute('aria-label',wantsPlay?'Pause':'Play')
   play.querySelector('use').setAttribute('href',wantsPlay?'#pausepath':'#playpath')
   const t=video.currentTime
   display(t)
   const current=steps.reduce((k,start,i)=>t>=start?i:k,0)
   chapters.forEach((b,i)=>b.setAttribute('aria-current',i===current?'step':'false'))
   main.classList.toggle('early',t<3.52)
 }
 function sync(){
   if(live||!visible||!wantsPlay||waiting){video.pause();status();return}
   if(video.paused){
     video.play().catch(error=>{
       if(error.name!=='AbortError'&&!live&&!waiting){wantsPlay=false;status()}
     })
   }
   status()
 }
 function begin(){
   if(started)return
   started=true
   video.defaultMuted=video.muted=true
   video.poster='lead-in-start.webp'
   video.src='lead-in.mp4?v=1220d'
   video.preload='auto'
 }
 function handoff(offset=0,run=wantsPlay){
   video.pause()
   if(!window.freeView){
     waiting={offset,run}
     main.classList.add('preparing')
     return
   }
   waiting=null;live=true
   document.querySelector('.center').inert=false
   main.classList.remove('early','preparing');main.classList.add('live')
   chapters.forEach((b,i)=>b.setAttribute('aria-current',i===3?'step':'false'))
   display(introLength+offset)
   window.freeView.enter(offset,run)
 }
 function filmAt(t,run){
   if(live){
     live=false
     window.freeView.leave()
     window.dispatchEvent(new Event('concept-visibility'))
   }
   waiting=null
   main.classList.remove('live','preparing','open')
   play.disabled=timeline.disabled=false
   document.querySelector('.last').inert=true
   document.querySelector('.center').inert=true
   begin()
   video.currentTime=t
   wantsPlay=run
   sync()
 }
 function go(i){
   if(i===3){if(!live)handoff();return}
   filmAt(steps[i],true)
 }
 function toggle(){if(!live){wantsPlay=!wantsPlay;sync()}}
 chapters.forEach((b,i)=>b.onclick=()=>go(i))
 video.onended=()=>{if(!live&&!waiting&&wantsPlay&&video.ended)handoff()}
 video.onclick=toggle
 video.ontimeupdate=video.onseeked=status
 video.onerror=()=>{wantsPlay=false;status();byId('skip').textContent='Open target view'}
 byId('skip').onclick=()=>go(3)
 byId('repeat').onclick=()=>go(0)
 play.onclick=toggle
 timeline.oninput=()=>{
   const t=timeline.valueAsNumber
   if(t<introLength)filmAt(t,false)
   else if(live)window.freeView.scrub(t-introLength)
   else handoff(t-introLength,false)
 }
 reduced.addEventListener('change',()=>{if(reduced.matches&&!live){wantsPlay=false;sync()}})
 document.querySelector('.center').inert=true
 document.querySelector('.last').inert=true
 status()
 return {refresh:status,get live(){return live},get waiting(){return !!waiting},get playing(){return !video.paused},
  get current(){return video.currentTime},get progress(){return progress},go,toggle,liveLength,
  tick(t){if(live)display(introLength+t,t>=liveLength)},
  handoff(){if(waiting)handoff(waiting.offset,waiting.run)},
  show(v){visible=v;if(v)begin();sync()}}
})()
