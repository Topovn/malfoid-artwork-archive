// The viewer's touch gestures: zoom, swipe between pictures, pull to close.
import { el, thumbUrl } from "./state.js?v=20261231-21";
import { reduceMotion } from "./ui.js?v=20261231-21";
import { closeViewer, onPicture, openInSlot, pictureSize, stepTarget, viewerBase } from "./viewer.js?v=20261231-21";

// Clicking the dark area around the media closes the viewer. A touch gesture that moved, and any tap
// in the full-screen view, is handled by the gestures below instead.
export let suppressClick = false;
export const setSuppressClick = (v) => (suppressClick = v);

// Touch only; the mouse keeps the arrows and clicks. One finger swipes sideways to step through works
// and drags down to close. A tap on the picture opens the full-screen view (the picture alone, on black),
// where a tap brings the details back and a double tap zooms in on that spot, or back out.
// Two fingers pinch to zoom, which opens the full-screen view too; zoomed in, one finger pans.
const ZOOM_MAX = 5;
const DOUBLE_TAP_ZOOM = 2.5;
const TAP_MS = 300;
const TAP_SLOP = 10; // px a finger may wander and still tap
const DOUBLE_TAP_MS = 260;
const SWIPE_STEP = 60; // px sideways that step to the next work
const SWIPE_FLICK = 0.4; // px/ms: a quick flick steps sooner
const SLIDE_GAP = 16; // px between the picture and its neighbour sliding in beside it
const SLIDE_MS = 240; // a released swipe, which carries on at the finger's pace and eases off
const SLIDE_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const STEP_MS = 315; // a step from rest by the arrows or keys, which picks up and eases off
const STEP_EASE = "cubic-bezier(0.65, 0, 0.35, 1)";
const DISMISS_DIST = 110; // px down that close the viewer
const DISMISS_SPEED = 0.6; // px/ms: a quick flick closes it sooner
const touches = new Map(); // pointerId -> { x, y }
let zoom = { s: 1, x: 0, y: 0 };
let gesture = null;
let lastTap = null;
export let tapTimer = 0;

const viewerImg = () => el.viewerMedia.querySelector("img");
const viewerClip = () => el.viewerMedia.querySelector("img, video");
const isImmersive = () => el.viewer.classList.contains("immersive");
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function setImmersive(on) {
  clearTimeout(tapTimer);
  lastTap = null;
  el.viewer.classList.toggle("immersive", on);
  resetZoom(false);
}

// The picture at normal size: the centre of its box (the whole stage, as images use object-fit: contain),
// the box size and the fitted picture size. Offsets ignore the zoom transform, unlike getBoundingClientRect.
function fit(img) {
  const r = el.viewerMedia.getBoundingClientRect();
  const W = img.offsetWidth;
  const H = img.offsetHeight;
  const [nw, nh] = img instanceof HTMLImageElement ? pictureSize(img) : [img.videoWidth, img.videoHeight];
  const k = nw && nh ? Math.min(W / nw, H / nh) : 1;
  return { cx: r.left + img.offsetLeft + W / 2, cy: r.top + img.offsetTop + H / 2, W, H, w: (nw || W) * k, h: (nh || H) * k };
}

function applyZoom(media, animate) {
  media.classList.toggle("settle", !!animate);
  media.style.transform = zoom.s === 1 ? "" : `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`;
}

// Zoom to scale s keeping the point of the picture that sits under (px, py) at the given zoom under it,
// without letting the picture's edges come away from the stage's.
function zoomAt(f, s, px, py, from) {
  s = clamp(s, 1, ZOOM_MAX);
  const qx = (px - f.cx - from.x) / from.s;
  const qy = (py - f.cy - from.y) / from.s;
  const mx = Math.max(0, (s * f.w - f.W) / 2);
  const my = Math.max(0, (s * f.h - f.H) / 2);
  zoom = { s, x: clamp(px - f.cx - s * qx, -mx, mx), y: clamp(py - f.cy - s * qy, -my, my) };
}

function resetZoom(animate) {
  zoom = { s: 1, x: 0, y: 0 };
  const media = viewerClip();
  if (media) applyZoom(media, animate);
}

// Back to rest after a drag that didn't step or close.
function settle() {
  const media = viewerClip();
  if (media) applyZoom(media, true);
  el.viewer.style.removeProperty("--dismiss");
  dropPeek(true);
}

// ---------- Swipe carousel ----------
// While a finger swipes, the work a step would land on rides in beside the picture as its preview. On letting
// go the two slide on together: the picture out, the new work in from where its preview was.
let peek = null; // { dir, it, node, w } the neighbour beside the picture

const slideWidth = () => el.viewerMedia.clientWidth + SLIDE_GAP;
// A picture leaving the stage holds its last frame until it is removed.
const slide = (node, from, to, { duration = SLIDE_MS, easing = SLIDE_EASE, fill = "none" } = {}) =>
  node.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration, easing, fill });

// Lays a passing picture over the stage in the box the shown work has, unmoved by its transform.
function ghost(node, box) {
  node.classList.add("viewer-ghost");
  for (const k of ["left", "top", "width", "height"]) node.style[k] = box[k] + "px";
  el.viewerMedia.append(node);
  return node;
}
const boxOf = (media) => ({ left: media.offsetLeft, top: media.offsetTop, width: media.offsetWidth, height: media.offsetHeight });

function showPeek(dir, it, media, dx) {
  if (!it || reduceMotion.matches) return dropPeek(false);
  if (peek?.dir !== dir || peek.it !== it) {
    dropPeek(false);
    const img = document.createElement("img");
    img.alt = "";
    img.src = it._early ? it.e.thumb : thumbUrl(it);
    peek = { dir, it, node: ghost(img, boxOf(media)), w: slideWidth() };
  }
  peek.node.style.transform = `translateX(${dx + dir * peek.w}px)`;
}

// Sends the neighbour back off the stage, or away at once.
function dropPeek(animate) {
  if (!peek) return;
  const { node, dir, w } = peek;
  peek = null;
  if (!animate) return node.remove();
  const from = new DOMMatrix(getComputedStyle(node).transform).m41;
  slide(node, from, dir * w, { duration: 220, fill: "forwards" }).onfinish = () => node.remove();
}

// Steps with the picture and its neighbour sliding on together, from where a finger let go or from rest for the
// arrows and keys. A step taken mid-slide first lands the one running.
export function slideStep(dir, dx = 0, target = stepTarget(dir)) {
  if (!target) return;
  finishSlides();
  const old = viewerClip();
  const box = old && boxOf(old);
  const w = peek?.w || slideWidth();
  peek = null; // the step clears the stage, preview and all
  openInSlot(viewerBase, ...target);
  if (!old || reduceMotion.matches) return;
  if (old instanceof HTMLVideoElement) old.pause();
  const pace = dx ? {} : { duration: STEP_MS, easing: STEP_EASE };
  slide(ghost(old, box), dx, -dir * w, { ...pace, fill: "forwards" }).onfinish = () => old.remove();
  const media = viewerClip();
  if (media) slide(media, dx + dir * w, 0, pace);
}

// A new touch catches up with any slide still running.
function finishSlides() {
  for (const a of el.viewerMedia.getAnimations({ subtree: true })) a.finish();
}

function pinchStart() {
  const [a, b] = [...touches.values()];
  return { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, from: null };
}

el.viewerMedia.addEventListener("pointerdown", (e) => {
  if (touches.size === 0) suppressClick = false; // a moved gesture leaves no click behind to clear it
  if (e.pointerType === "mouse") return;
  if (touches.size === 0) finishSlides();
  el.viewerMedia.setPointerCapture(e.pointerId);
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 1) {
    // The target is kept from here: once captured, later events name the stage instead.
    gesture = { kind: "pending", target: e.target, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, from: { ...zoom }, vy: 0, ty: e.timeStamp, y: e.clientY };
  } else if (touches.size === 2 && viewerImg()) {
    suppressClick = true;
    el.viewer.style.removeProperty("--dismiss");
    if (!isImmersive()) setImmersive(true);
    else applyZoom(viewerImg()); // drop any half-done swipe offset
    dropPeek(false);
    gesture = pinchStart();
  }
});

el.viewerMedia.addEventListener("pointermove", (e) => {
  if (!touches.has(e.pointerId) || !gesture) return;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const media = viewerClip();
  if (!media) return;
  if (gesture.kind === "pinch") {
    if (touches.size < 2) return;
    const [a, b] = [...touches.values()];
    const f = fit(media);
    // The layout may just have changed to the full-screen view, so the starting zoom is taken on the first move.
    gesture.from ||= { ...zoom };
    const s = gesture.from.s * (Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0);
    // Anchor the point that was under the fingers' midpoint at the start, wherever the midpoint has moved.
    zoomAt(f, s, gesture.mx, gesture.my, gesture.from);
    const mx = (a.x + b.x) / 2 - gesture.mx;
    const my = (a.y + b.y) / 2 - gesture.my;
    const lx = Math.max(0, (zoom.s * f.w - f.W) / 2);
    const ly = Math.max(0, (zoom.s * f.h - f.H) / 2);
    zoom.x = clamp(zoom.x + mx, -lx, lx);
    zoom.y = clamp(zoom.y + my, -ly, ly);
    applyZoom(media);
    return;
  }
  const dx = e.clientX - gesture.x0;
  const dy = e.clientY - gesture.y0;
  if (e.timeStamp > gesture.ty) {
    gesture.vy = (e.clientY - gesture.y) / (e.timeStamp - gesture.ty);
    gesture.y = e.clientY;
    gesture.ty = e.timeStamp;
  }
  if (gesture.kind === "pending") {
    if (Math.hypot(dx, dy) < TAP_SLOP) return;
    suppressClick = true;
    gesture.kind =
      zoom.s > 1 ? "pan"
        : Math.abs(dx) > Math.abs(dy) ? "swipe"
          : dy > 0 ? "dismiss"
            : "none";
  }
  if (gesture.kind === "pan") {
    const f = fit(media);
    const lx = Math.max(0, (zoom.s * f.w - f.W) / 2);
    const ly = Math.max(0, (zoom.s * f.h - f.H) / 2);
    zoom = { s: zoom.s, x: clamp(gesture.from.x + dx, -lx, lx), y: clamp(gesture.from.y + dy, -ly, ly) };
    applyZoom(media);
  } else if (gesture.kind === "swipe") {
    const dir = dx > 0 ? -1 : 1;
    const target = stepTarget(dir);
    media.classList.remove("settle");
    media.style.transform = `translateX(${target ? dx : dx / 4}px)`; // the first and last works resist
    showPeek(dir, target?.[1], media, dx);
  } else if (gesture.kind === "dismiss") {
    const y = Math.max(0, dy);
    const p = Math.min(1, y / (window.innerHeight * 0.5));
    media.classList.remove("settle");
    media.style.transform = `translateY(${y}px) scale(${1 - p * 0.2})`;
    el.viewer.style.setProperty("--dismiss", String(p));
  }
});

function endTouch(e) {
  if (!touches.delete(e.pointerId) || !gesture) return;
  if (gesture.kind === "pinch") {
    if (touches.size === 1) {
      // One finger stays down: carry on as a pan from where it is.
      const [p] = [...touches.values()];
      gesture = { kind: zoom.s > 1 ? "pan" : "none", x0: p.x, y0: p.y, t0: e.timeStamp, from: { ...zoom }, vy: 0, ty: e.timeStamp, y: p.y };
    } else if (touches.size === 0) {
      gesture = null;
      if (zoom.s < 1.05) resetZoom(true);
    }
    return;
  }
  if (touches.size) return;
  const g = gesture;
  gesture = null;
  const dx = e.clientX - g.x0;
  const dy = e.clientY - g.y0;
  if (e.type === "pointercancel") return settle();
  if (g.kind === "pending") {
    if (e.timeStamp - g.t0 < TAP_MS) onTap(e, g.target);
  } else if (g.kind === "swipe") {
    const dir = dx < 0 ? 1 : -1;
    const flick = Math.abs(dx) > TAP_SLOP * 2 && Math.abs(dx) / (e.timeStamp - g.t0) > SWIPE_FLICK;
    if ((Math.abs(dx) > SWIPE_STEP || flick) && stepTarget(dir)) slideStep(dir, dx);
    else settle();
  } else if (g.kind === "dismiss") {
    if (dy > DISMISS_DIST || (g.vy > DISMISS_SPEED && dy > 30)) closeViewer();
    else settle();
  }
}
el.viewerMedia.addEventListener("pointerup", endTouch);
el.viewerMedia.addEventListener("pointercancel", endTouch);

function onTap(e, target) {
  const img = viewerImg();
  if (!img) return; // videos keep their own controls
  if (!isImmersive()) {
    // On the picture: full screen. Beside it: the click handler closes the viewer, as with the mouse.
    if (target === img && onPicture(img, e.clientX, e.clientY)) {
      suppressClick = true;
      setImmersive(true);
    }
    return;
  }
  if (lastTap && e.timeStamp - lastTap.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
    clearTimeout(tapTimer);
    lastTap = null;
    if (zoom.s > 1) resetZoom(true);
    else {
      zoomAt(fit(img), DOUBLE_TAP_ZOOM, e.clientX, e.clientY, zoom);
      applyZoom(img, true);
    }
    return;
  }
  lastTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
  tapTimer = setTimeout(() => setImmersive(false), DOUBLE_TAP_MS);
}

// Each work starts at normal size; the close resets the rest.
export function resetGestures() {
  touches.clear();
  gesture = null;
  peek = null; // the new work's render clears the stage
  zoom = { s: 1, x: 0, y: 0 };
  el.viewer.style.removeProperty("--dismiss");
}
