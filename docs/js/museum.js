// The Hall of Fame page; the walk itself is in museum-scene.js, loaded when the page opens.
import { $, dataUrl, el, itemByFile, items, state, thumbUrl, tweetLists } from "./state.js?v=20270103-02";
import { cardLabel, LOOP_UNDER, makeVirtualGrid } from "./cards.js?v=20270103-02";
import { reduceMotion, topbar } from "./ui.js?v=20270103-02";
import { currentTheme, setMoreMenu } from "./views.js?v=20270103-02";
import { openViewer } from "./viewer.js?v=20270103-02";

// The works of data/museum.json (tools/build_museum.py), ranked by views, likes and bookmarks, hung in a 3D corridor. The walk
// starts at the last of them and ends before the first. museum-scene.js and three.js load when the page first opens.
export let museum = null;
export let museumList = []; // in walking order
let museumLoops = new Set(); // files of the videos, pages included, which play in their frames
let museumCuts = new Set(); // those with a short moment of their own for the wall
let museumSpoilers = new Set(); // those blurred until a visitor takes them off the wall
let museumPages = {}; // file -> the files of its post's other pictures
let museumRequest = null;
export let museumAt = 0; // how far along its scroll the walk was last left, 0 to 1
export const setMuseumAt = (v) => (museumAt = v);
const scrollRoom = () => document.documentElement.scrollHeight - document.documentElement.clientHeight; // innerHeight is off while a phone turns
window.addEventListener("scroll", () => {
  if (state.view === "hall-of-fame" && scrollRoom() > 0) museumAt = window.scrollY / scrollRoom();
}, { passive: true });
// Upright, a phone cuts the side walls off, so the hall waits behind a request to turn it (.museum-turn has the same query).
const uprightPhone = matchMedia("(orientation: portrait) and (pointer: coarse)");
// Only iPhones and iPads ask before telling their tilt, which the scene leaves alone under reduced motion.
$("#museum-motion").hidden = !window.DeviceOrientationEvent?.requestPermission || reduceMotion.matches;
export const returnToMuseum = () => {
  barTurn = null;
  topbar.classList.remove("recalled");
  window.scrollTo({ top: museumAt * scrollRoom(), behavior: "instant" });
};
// On the walk the top bar is away; a clear scroll back recalls it, and scrolling on sends it off again.
let barTurn = null; // the scroll position the visitor last turned round at; null after a jump
let lastWalkY = 0;
window.addEventListener("scroll", () => {
  if (state.view !== "hall-of-fame") return;
  const y = window.scrollY, recalled = topbar.classList.contains("recalled");
  const jumped = barTurn === null || Math.abs(y - lastWalkY) > window.innerHeight / 2; // to another work
  lastWalkY = y;
  if (jumped) barTurn = y;
  else barTurn = recalled ? Math.min(barTurn, y) : Math.max(barTurn, y);
  if (!jumped && Math.abs(y - barTurn) <= (recalled ? 8 : 120)) return;
  topbar.classList.toggle("recalled", !jumped && !recalled);
  barTurn = y;
}, { passive: true });
// A mouse at the top of the walk brings the bar down, until it leaves the bar and its open menu.
const pointAtBar = (on) => {
  if (on === topbar.classList.contains("pointed")) return;
  topbar.classList.toggle("pointed", on);
  if (!on) setMoreMenu(false);
};
window.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  pointAtBar(state.view === "hall-of-fame" && (e.clientY < topbar.offsetHeight || topbar.contains(e.target)));
}, { passive: true });
document.documentElement.addEventListener("pointerleave", () => pointAtBar(false));
uprightPhone.addEventListener("change", () => { // turned, the walk is another length on the page
  if (state.view === "hall-of-fame") returnToMuseum();
});
let museumStarted = false;
const museumPicture = (it) => "museum/" + encodeURIComponent(it.f) + ".webp";
const museumLoop = (it) => (museumLoops.has(it.f) ? "museum/" + encodeURIComponent(it.f) + ".mp4" : "");
export const museumGrid = makeVirtualGrid({
  container: $("#museum-grid"),
  isActive: () => state.view === "hall-of-fame" && !$("#museum-grid").hidden,
  onOpen: (i, list, btn) => openViewer(i, list, btn),
});

export function loadMuseum() {
  museumRequest ||= fetch(dataUrl("data/museum.json"))
    .then((res) => {
      if (!res.ok) throw new Error(res.status + " " + res.statusText);
      return res.json();
    })
    .then(({ works, loops = [], cuts = [], spoilers = [], pages = {} }) => {
      museumPages = pages;
      museumLoops = new Set(loops);
      museumCuts = new Set(cuts);
      museumSpoilers = new Set(spoilers);
      museumList = works.map((f) => itemByFile.get(f)).filter(Boolean).reverse();
      tweetLists.add(museumList);
      return museumList;
    })
    .catch((err) => {
      console.error(err);
      museumRequest = null;
      return [];
    });
  return museumRequest;
}

// Lays the work's picture, unseen, over its frame, for a viewer opened by a link to fly it back to.
export function placeMuseumSpot(index) {
  const box = $("#museum-spot");
  const { img, left, top, width, height } = museum.spot(index);
  box.replaceChildren();
  if (!img) return box;
  img._item = museumList[index];
  Object.assign(box.style, { left: left + "px", top: top + "px", width: width + "px", height: height + "px" });
  box.append(img);
  return box;
}

// One of these shows while the hall loads.
const LOADING_TIPS = [
  "Did you know the paintings are clickable?",
  "Did you know this works on both themes?",
  "Ranking is based on Views + Likes + Bookmarks in a formula",
];

export async function openMuseum() {
  if (museumStarted || !items.length) return;
  museumStarted = true;
  const loading = $("#museum-loading");
  const bar = loading.querySelector(".museum-bar");
  const progress = (share) => {
    bar.firstElementChild.style.transform = `scaleX(${share})`;
    bar.setAttribute("aria-valuenow", Math.round(share * 100));
  };
  loading.querySelector(".museum-tip").textContent = LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)];
  loading.hidden = false;
  progress(0.05);
  const list = await loadMuseum();
  if (!list.length) {
    museumStarted = false;
    loading.hidden = true;
    return;
  }
  const section = $("#museum-walk"); // an element named as the address's #hall-of-fame would draw the browser to its top
  section.style.setProperty("--works", list.length);
  try {
    const { startMuseum } = await import("./museum-scene.js?v=20270103-02");
    progress(0.15);
    museum = await startMuseum({
      canvas: $("#museum-canvas"),
      inSight: loading,
      section,
      works: list.map((it) => ({
        w: it.w,
        h: it.h,
        label: "@" + it.a,
        urls: [museumPicture(it), thumbUrl(it)],
        loop: museumLoop(it),
        spoiler: museumSpoilers.has(it.f),
        wallLoop: museumCuts.has(it.f) ? "museum/" + encodeURIComponent(it.f) + ".wall.mp4" : "",
        inHand: it.s >= LOOP_UNDER && !museumCuts.has(it.f), // a longer video waits to be held
        pages: (museumPages[it.f] || []).map((f) => itemByFile.get(f)).filter(Boolean)
          .map((p) => ({ w: p.w, h: p.h, urls: [museumPicture(p), thumbUrl(p)], loop: museumLoop(p) })),
      })),
      calm: reduceMotion,
      dark: currentTheme() === "dark",
      isPaused: () => el.viewer.open || uprightPhone.matches,
      onHold: (held) => {
        document.documentElement.classList.toggle("museum-holding", held);
      },
      onPage: (page, count) => {
        $("#museum-page").hidden = count < 2;
        $("#museum-page").textContent = `${page} / ${count}`;
      },
      onNumber: (number) => {
        $("#museum-number").textContent = `#${number}`;
      },
      onEnd: (ended) => section.classList.toggle("ended", ended),
      onProgress: (share) => progress(0.15 + share * 0.85),
    });
    museum.setTheme(currentTheme() === "dark"); // it may have changed meanwhile
  } catch (err) {
    console.error(err);
    section.hidden = true;
    $("#museum-grid").hidden = false;
    museumGrid.setData(list);
    return;
  }
  // The works as buttons, out of sight, so the Tab key walks from one to the next and Enter takes it off the wall.
  $("#museum-names").replaceChildren(...list.map((it, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = cardLabel(it);
    b.addEventListener("focus", () => museum.goTo(i));
    b.addEventListener("click", () => museum.toggle(i));
    return b;
  }));
  $("#museum-canvas").classList.add("ready");
}

// Back to the start of the walk, through a moment of dark.
$("#museum-restart").addEventListener("click", async () => {
  const canvas = $("#museum-canvas");
  const fade = (from, to) => canvas.animate({ opacity: [from, to] }, { duration: reduceMotion.matches ? 0 : 350, fill: "forwards" });
  const out = fade(1, 0);
  await out.finished;
  if (state.view === "hall-of-fame") museum.goTo(-1);
  await fade(0, 1).finished;
  canvas.getAnimations().forEach((a) => a.cancel());
});
