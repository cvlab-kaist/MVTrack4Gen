"use strict";
(() => {
  // The stage stays fixed. Fit each video inside its own cell and keep labels
  // and controls on the image, even when a portrait leaves wide side margins.
  const stage = document.querySelector("#gallery .stage");
  if (!stage) return;
  const views = [...stage.querySelectorAll(".view")];
  const angles = stage.querySelector("#angles");

  function fit() {
    const ratio = Number(stage.style.getPropertyValue("--video-ratio"));
    if (!(ratio > 0)) return;
    const bounds = stage.getBoundingClientRect();
    for (const view of views) {
      const box = view.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const width = Math.min(box.width, box.height * ratio);
      const height = Math.min(box.height, box.width / ratio);
      const x = (box.width - width) / 2;
      const y = (box.height - height) / 2;
      view.style.setProperty("--inset-x", x + "px");
      view.style.setProperty("--inset-y", y + "px");
      view.classList.toggle("compact-label", width < 220);
      if (angles && view.classList.contains("generated")) {
        angles.style.setProperty("--from-left", box.left - bounds.left + x + "px");
        angles.style.setProperty("--from-right", bounds.right - box.right + x + "px");
        angles.style.setProperty("--from-bottom", bounds.bottom - box.bottom + y + "px");
        angles.classList.toggle("compact-label", width < 345);
      }
    }
  }

  const resize = new ResizeObserver(fit);
  for (const view of views) resize.observe(view);
  new MutationObserver(fit).observe(stage, {attributes:true, attributeFilter:["class","style"]});
  fit();
})();
