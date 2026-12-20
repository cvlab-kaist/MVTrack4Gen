(() => {
  const drawer = document.querySelector("#paper-contents details");
  const links = Array.from(document.querySelectorAll("#content-links a"));
  if (!drawer || !links.length) return;
  const items = links.map(link => ({link, target:document.getElementById(link.hash.slice(1))}))
    .filter(item => item.target)
    .sort((a,b) => a.target.compareDocumentPosition(b.target) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  const wide = matchMedia("(min-width:1200px)");
  function resize() { drawer.open = wide.matches; }
  wide.addEventListener("change",resize);
  resize();
  for (const {link} of items) link.addEventListener("click", event => {
    if (!wide.matches && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) drawer.open = false;
  });
  let pending = false, current;
  function refresh() {
    pending = false;
    const line = Math.min(120, innerHeight * .22);
    const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    let active;
    for (const {target,link} of items) {
      if (!atEnd && target.getBoundingClientRect().top > line) break;
      active = link;
    }
    if (active?.hash === "#resources" && document.getElementById("resources").getBoundingClientRect().bottom <= 0) {
      active = links[0];
    }
    if (current === active) return;
    current?.removeAttribute("aria-current");
    active?.setAttribute("aria-current","location");
    current = active;
  }
  function queue() {
    if (!pending) {
      requestAnimationFrame(refresh);
      pending = true;
    }
  }
  addEventListener("scroll",queue,{passive:true});
  addEventListener("resize",queue);
  addEventListener("pageshow",queue);
  if ("ResizeObserver" in window) new ResizeObserver(queue).observe(document.querySelector("article"));
  refresh();
})();
