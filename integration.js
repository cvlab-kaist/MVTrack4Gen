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

  // The strip remains the source of truth for touch, focus and scene changes.
  const strip = document.getElementById("scene-strip");
  const bar = document.getElementById("scene-scroll");
  function syncBar() {
    if (bar.max <= 0) return;
    bar.value = strip.scrollLeft;
    bar.setAttribute("aria-valuetext", Math.round(100 * bar.valueAsNumber / bar.max) + "%");
  }
  new ResizeObserver(() => {
    const width = strip.clientWidth;
    const total = strip.scrollWidth;
    bar.max = total - width;
    bar.hidden = total <= width;
    if (bar.hidden) return;
    bar.style.setProperty("--handle-width", Math.max(44, bar.clientWidth * width / total) + "px");
    syncBar();
  }).observe(strip);
  strip.addEventListener("scroll", syncBar);

  // A range can jump on touch-down, before the browser recognizes a page swipe.
  // Defer that jump until a tap completes or a horizontal drag starts.
  let tap;
  bar.addEventListener("pointerdown", e => {
    if (e.pointerType === "touch" && e.isPrimary) tap = {x:e.clientX, y:e.clientY};
  });
  bar.addEventListener("pointermove", e => {
    if (tap && Math.abs(e.clientX - tap.x) > Math.max(6, Math.abs(e.clientY - tap.y))) tap = null;
  });
  bar.addEventListener("pointercancel", () => { tap = null; });
  bar.addEventListener("pointerup", () => {
    if (tap?.value != null) strip.scrollLeft = tap.value;
    tap = null;
  });
  bar.addEventListener("input", () => {
    if (tap) {
      tap.value = bar.valueAsNumber;
      syncBar();
    } else strip.scrollLeft = bar.valueAsNumber;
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
    if (strip.contains(target) || target === bar) {
      // Preserve native horizontal gestures. Translate vertical wheel motion
      // only while the strip can move, so the page scrolls at either end.
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (horizontal && target !== bar) return;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
      const before = strip.scrollLeft;
      strip.scrollLeft += (horizontal ? event.deltaX : event.deltaY) * unit;
      if (strip.scrollLeft !== before) event.preventDefault();
      return;
    }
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
