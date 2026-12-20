"use strict";
(() => {
  const frame = document.getElementById("concept-view");
  // Keep the embed in the document's single scroll flow, even for file previews.
  window.addEventListener("message", event => {
    if (event.source !== frame.contentWindow) return;
    if (event.origin !== location.origin && !(location.protocol === "file:" && event.origin === "null")) return;
    if (event.data?.type !== "mvtrack4gen:conceptual-height") return;
    const h = event.data.height;
    if (!Number.isFinite(h) || h < 160 || h > 2800) return;
    const before = frame.getBoundingClientRect();
    frame.style.height = Math.ceil(h) + "px";
    // Preserve a deep link below the frame when the lazy document loads.
    if (before.bottom < 0) {
      const y = frame.getBoundingClientRect().bottom;
      window.scrollBy({top:y - before.bottom, behavior:"instant"});
    }
  });

  const zoomable = new WeakMap();
  window.bindWheelZoom = (element, update) => zoomable.set(element, update);
  window.bindWheelZoom(document.getElementById("depth-canvas"), factor => {
    const view = window.depthView;
    if (!view?.ready) return false;
    const before = view.state.zoom;
    view.zoomBy(factor);
    return before !== view.state.zoom;
  });

  const groups = [
    ".teasers", ".choice", "#film-cards", ".chapters", "#angles", ".filmstrip", ".filters",
    "#world-scenes", "#lab-mode",
    "#lab-scenes", "#davis-scenes", "#chart"
  ].join(",");
  const slider = 'input[type="range"]';
  const canvas = 'canvas[tabindex="0"]';
  const focus = el => el.focus({preventScroll:true});
  document.addEventListener("pointerdown", event => {
    const control = event.target.closest(canvas + "," + slider + ",button");
    if (control && event.button === 0 && event.pointerType === "mouse" &&
        (control.tagName !== "BUTTON" || control.closest(groups))) focus(control);
  }, {capture:true, passive:true});
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const el = document.activeElement;
    if (el.matches(slider + "," + canvas) || el.closest(groups)) el.blur();
  });

  function stepRange(el, step) {
    const before = el.valueAsNumber;
    if (step > 0) el.stepUp();
    else el.stepDown();
    if (el.valueAsNumber === before) return false;
    el.dispatchEvent(new Event("input", {bubbles:true}));
    el.dispatchEvent(new Event("change", {bubbles:true}));
    return true;
  }
  function nextChoice(group, el, step) {
    const choices = [...group.querySelectorAll("button:not(:disabled)")].filter(b => b.getClientRects().length);
    const index = choices.indexOf(el);
    const next = choices[index+step];
    if (index < 0 || !next) return false;
    focus(next);
    next.click();
    next.scrollIntoView({block:"nearest", inline:"nearest", behavior:"instant"});
    return true;
  }
  // One wheel step changes the focused control. Leave browser zoom and page
  // scrolling alone over inactive controls and at either end of a range.
  document.addEventListener("wheel", event => {
    if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const el = document.activeElement, target = event.target;
    if (target.closest("video[controls],audio,iframe")) return;
    const d = event.deltaY || event.deltaX;
    if (!d) return;
    const direction = Math.sign(d);
    let changed = false;
    if (target === el && zoomable.has(el)) {
      const rate = event.deltaMode ? .06 : .002;
      changed = zoomable.get(el)(Math.exp(-direction*Math.min(.25,Math.abs(d)*rate)));
    } else if (target === el && el.matches(slider) && !el.disabled) {
      changed = stepRange(el, direction);
    } else if (el.matches("button")) {
      const group = el.closest(groups);
      if (group?.contains(target)) changed = nextChoice(group, el, direction);
    }
    if (changed) event.preventDefault();
  }, {passive:false});
})();
