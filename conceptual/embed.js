/* Report the intrinsic content height. Static document embeds also work locally. */
'use strict'
let conceptVisible=false
{
  const main=document.querySelector('main')
  let lastHeight=0
  function fit(){
    const height=Math.ceil(main.getBoundingClientRect().height)
    if(height===lastHeight||parent===window)return
    lastHeight=height
    parent.postMessage({type:'mvtrack4gen:conceptual-height',height},location.protocol==='file:'||location.origin==='null'?'*':location.origin)
  }
  new ResizeObserver(fit).observe(main)
  // A deferred host may register its message listener after the first resize.
  window.addEventListener('load',()=>{lastHeight=0;fit()})
  if(parent!==window)document.documentElement.classList.add('embedded')
  function load(){
    main.setAttribute('data-loaded','true')
    lastHeight=0;fit()
    for(const src of ['model','engine','walker','alpine','pairs','tiny','software','tracks','sphere','viewer']){
      const node=document.createElement('script')
      node.async=false
      node.src=src+'.js'+(['viewer','sphere'].includes(src)?'?v=1220f':['model','engine','software'].includes(src)?'?v=1220c':'')
      node.onerror=()=>{document.getElementById('busy').textContent='The scene did not load. Reload to retry.'}
      document.head.appendChild(node)
    }
  }
  fit()
  let inside=false
  function check(){
    const visible=inside&&!document.hidden
    if(conceptVisible===visible)return
    conceptVisible=visible
    story.show(visible)
    if(visible&&!main.hasAttribute('data-loaded'))load()
    window.dispatchEvent(new Event('concept-visibility'))
  }
  new IntersectionObserver(entries=>{
    const r=entries[entries.length-1]
    inside=r.isIntersecting&&r.intersectionRatio>=.16
    check()
  },{threshold:[0,.001,.16]}).observe(document.querySelector('.stage'))
  document.addEventListener('visibilitychange',check)
}
