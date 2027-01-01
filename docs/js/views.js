// Moving between pages: the address, the top bar, each page's heading, and the theme.
import {
  $, DEFAULT_VIEW, el, fmtDate, FOLLOWER_RANGES, GEM_FILTERS, hiddenViews, itemByFile, items, LIKE_RANGES,
  newSeed, numberFmt, onLocalhost, plural, PRE_REDTENERI, RATING_NAMES, ROLLING_RANGES, state, totalArtists,
  totalWorks, VIEWS, visitorView,
} from "./state.js?v=20270102-18";
import { buildHome, homeWall } from "./home.js?v=20270102-18";
import { clamp, reduceMotion, topbar } from "./ui.js?v=20270102-18";
import { artistPerPage, renderArtists, setArtistSeed } from "./artists.js?v=20270102-18";
import {
  applyFilters, galleryCards, grid, pageStart, perPage, renderPage, setComicArtistBefore, setGallerySeed,
  setSortBeforeComicArtist, showKind,
} from "./gallery.js?v=20270102-18";
import { renderShuffle, shuffleGrid, shuffleList } from "./shuffle.js?v=20270102-18";
import { buildTimeline, drawChart } from "./home-activity.js?v=20270102-18";
import {
  dayDate, dayList, dayShown, daySlot, dayTitleFmt, renderOnThisDay, setDayPick, setDaySeed,
} from "./onthisday.js?v=20270102-18";
import { buildTimelineView, scheduleRail, timelineCard, tlView, updateRail } from "./timeline.js?v=20270102-18";
import { closeViewer, finishLeaving, leavingViewer, openInSlot, slotOf } from "./viewer.js?v=20270102-18";
import { openHeatmap, HEAT_TABS, heatList, ownerPlaces } from "./heatmap.js?v=20270102-18";
import { renderQuote } from "./quotes.js?v=20270102-18";
import { dropUnknownTags, needTags } from "./tags.js?v=20270102-18";
import { needTexts } from "./texts.js?v=20270102-18";
import { postedMonths, shiftMonth, thisMonth } from "./dates.js?v=20270102-18";
import {
  museum, museumAt, museumGrid, museumList, openMuseum, returnToMuseum, setMuseumAt,
} from "./museum.js?v=20270102-18";
import { emoteSets, loadEmotes, renderEmotes } from "./emotes.js?v=20270102-18";
import { loadVocaloid } from "./vocaloid.js?v=20270102-18";

const VIEW_TITLES = {
  home: "The Malfoid Artwork Archive",
  gallery: "Gallery View",
  artists: "Artist Lookup",
  timeline: "Malfoid History",
  shuffle: "Shuffle View",
  onthisday: "On This Day",
  "hall-of-fame": "Hall of Fame",
  emotes: "Malfoid Emotes",
  vocaloid: "Malfoid doing Vocaloid",
  heatmap: "Malfoid Heatmap",
  malfoidverse: "Other Malfoid fan-made websites",
  about: "About",
};

// ---------- URL state ----------

let lastUrl = location.pathname + location.search + location.hash;

export function readUrl() {
  const p = new URLSearchParams(location.search);
  state.q = p.get("q") || "";
  state.artist = p.get("artist") || "";
  state.likes = p.get("likes") || "";
  state.date = p.get("date") || "";
  state.followers = p.get("followers") || "";
  state.rating = p.get("rating") || "";
  state.kind = p.get("type") || "";
  // Tag names as in the menu's list, Danbooru-style: "apple -coat" shows works with an apple and without a coat.
  const tagWords = [...new Set((p.get("tags") || "").split(/\s+/).filter(Boolean))];
  state.tags = tagWords.filter((t) => !t.startsWith("-"));
  state.notTags = tagWords.filter((t) => t.startsWith("-")).map((t) => t.slice(1)).filter((t) => t && !state.tags.includes(t));
  dropUnknownTags();
  // Artists hidden with "-@handle", as lowercased handles, current or former.
  state.notArtists = [...new Set((p.get("hide") || "").toLowerCase().split(/\s+/).filter(Boolean))];
  const legacyRandom = p.get("sort") === "random";
  state.sort = p.get("sort") || "shuffle";
  setComicArtistBefore(p.has("sort") ? null : false); // a link that names its order keeps it
  setSortBeforeComicArtist(null);
  // Old links may name an order or range that no longer exists.
  if (![...el.sort.options].some((o) => o.value === state.sort)) state.sort = "shuffle";
  if (state.likes === "30k") state.likes = "20k"; // 30K-50K folded into 20K-50K
  if (!Object.hasOwn(LIKE_RANGES, state.likes) && !Object.hasOwn(GEM_FILTERS, state.likes)) state.likes = "";
  // Old links named a month relative to the day they were opened.
  if (state.date === "month") state.date = thisMonth();
  if (state.date === "lastmonth") state.date = shiftMonth(thisMonth(), -1);
  if (!Object.hasOwn(ROLLING_RANGES, state.date) && state.date !== PRE_REDTENERI && !postedMonths().includes(state.date)) state.date = "";
  if (!Object.hasOwn(FOLLOWER_RANGES, state.followers)) state.followers = "";
  if (state.rating !== "none" && !Object.hasOwn(RATING_NAMES, state.rating)) state.rating = "";
  const seed = Number(p.get("seed"));
  state.seed = Number.isInteger(seed) && seed > 0 && seed < 2 ** 32 ? seed : 0;
  state.week = p.get("week") || ""; // checked against the picker's weeks in renderShuffle
  const page = Number(p.get("page"));
  state.page = Number.isInteger(page) && page >= 1 ? page : 1; // clamped to the last page once results are known
  const hash = location.hash.slice(1).replace(/^websites$/, "malfoidverse").replace(/^random$/, "shuffle"); // old addresses
  const hasFilters = ["q", "artist", "likes", "date", "followers", "rating", "type", "tags", "hide", "sort", "page"].some((k) => p.has(k));
  state.view = legacyRandom ? "shuffle" : VIEWS.includes(hash) && !hiddenViews.includes(hash) ? hash : hasFilters ? "gallery" : DEFAULT_VIEW;
  if (state.view === "shuffle" && !state.seed) state.seed = newSeed();
  // On This Day's address names its own order, Most liked when it names none; the Gallery's goes back to Random.
  state.daySort = "liked";
  if (state.view === "onthisday") {
    if (state.sort === p.get("sort")) state.daySort = state.sort;
    state.sort = "shuffle";
  }
  // A picked day of the month; none means today's.
  const day = Number(p.get("day"));
  state.day = state.view === "onthisday" && Number.isInteger(day) && day >= 1 && day <= 31 ? day : 0;
  state.heatTab = state.view === "heatmap" && HEAT_TABS.includes(p.get("tab")) ? p.get("tab") : "map";
  if (state.heatTab === "map") { // a film's address leaves the map as it was
    state.place = state.view === "heatmap" ? p.get("place") || "" : "";
    state.heatBy = state.view === "heatmap" && p.get("by") === "works" ? "works" : "artists";
  }
  // The address's page number belongs to the gallery. Each artist's emotes page their own way, as page-<handle>;
  // numbers past the last page clamp when drawn.
  if (state.view === "emotes") state.page = 1;
  state.emotePages = {};
  for (const [key, value] of p) {
    const n = Number(value);
    if (key.startsWith("page-") && Number.isInteger(n) && n > 1) state.emotePages[key.slice(5)] = n;
  }
  return p.get("work");
}

// `push` adds a history entry for a user action, marked with `mark` when given; the default replaces the current one,
// which keeps its mark.
export function writeUrl(work, push = false, mark = null) {
  const p = new URLSearchParams();
  if (state.view === "gallery") {
    if (state.q) p.set("q", state.q);
    if (state.artist) p.set("artist", state.artist);
    if (state.likes) p.set("likes", state.likes);
    if (state.date) p.set("date", state.date);
    if (state.followers) p.set("followers", state.followers);
    if (state.rating) p.set("rating", state.rating);
    if (state.kind) p.set("type", state.kind);
    if (state.tags.length || state.notTags.length) p.set("tags", [...state.tags, ...state.notTags.map((t) => "-" + t)].join(" "));
    if (state.notArtists.length) p.set("hide", state.notArtists.join(" "));
    if (state.sort !== "shuffle") p.set("sort", state.sort);
    if (state.page > 1) p.set("page", state.page);
  }
  if (state.view === "shuffle") {
    if (state.week) p.set("week", state.week);
    p.set("seed", state.seed);
  }
  if (state.view === "onthisday" && state.daySort !== "liked") p.set("sort", state.daySort);
  if (state.view === "onthisday" && state.day) p.set("day", state.day);
  if (state.view === "heatmap" && state.heatTab !== "map") p.set("tab", state.heatTab);
  else if (state.view === "heatmap") {
    if (state.place) p.set("place", state.place);
    if (state.heatBy !== "artists") p.set("by", state.heatBy);
  }
  if (state.view === "emotes") {
    for (const [handle, n] of Object.entries(state.emotePages)) if (n > 1) p.set(`page-${handle}`, n);
  }
  if (work) p.set("work", work);
  const qs = p.toString();
  const hash = state.view === "home" ? "" : "#" + state.view;
  const url = location.pathname + (qs ? "?" + qs : "") + hash;
  const current = location.pathname + location.search + location.hash;
  lastUrl = url;
  if (url === current && !mark) return;
  if (push) history.pushState(mark, "", url);
  else history.replaceState(history.state, "", url);
}

export function syncControls() {
  el.q.value = state.q;
  el.likes.value = state.likes;
  el.followers.value = state.followers;
  el.rating.value = state.rating;
  el.sort.value = state.sort;
  el.daySort.value = state.daySort;
  el.date.value = state.date;
  el.perPage.value = String(perPage);
  el.artistPerPage.value = String(artistPerPage);
  for (const b of el.kind.querySelectorAll("button[role=radio]")) {
    b.setAttribute("aria-checked", String(b.dataset.kind === state.kind));
  }
}
export const viewTitle = (view) => (view === "onthisday" ? `On This Day (${dayTitleFmt.format(dayDate)})` : VIEW_TITLES[view]);

export function setMoreMenu(open) {
  $("#more-btn").setAttribute("aria-expanded", String(open));
  $("#more-menu").hidden = !open;
}

// The highlight sits on the current tab in the bar, or on More when the current page is in its menu
// (including Shuffle, On This Day and Timeline on narrow screens, where their bar tabs are hidden).
// It glides only between two tabs; on load and resize it just appears in place.
const navPill = $(".nav-pill");
function placeNavPill(glide) {
  const moreBtn = $("#more-btn");
  const tab = [...document.querySelectorAll(".nav > a[aria-current]")].find((a) => a.offsetParent);
  const inMenu = !tab && Boolean($("#more-menu a[aria-current]"));
  moreBtn.classList.toggle("current", inMenu);
  const target = tab || (inMenu ? moreBtn : null);
  navPill.classList.toggle("glide", glide && navPill.classList.contains("on"));
  navPill.classList.toggle("on", Boolean(target));
  if (!target) return;
  const nav = navPill.parentElement.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  navPill.style.transform = `translate(${r.left - nav.left}px, ${r.top - nav.top}px)`;
  navPill.style.width = r.width + "px";
  navPill.style.height = r.height + "px";
}
new ResizeObserver(() => placeNavPill(false)).observe(navPill.parentElement);
const compactBar = () => topbar.classList.toggle("compact", window.scrollY > 8);
window.addEventListener("scroll", compactBar, { passive: true });
compactBar();

// Back to top shows from the second screen on; its ring fills as the page goes by.
const toTop = $("#to-top");
function markProgress() {
  const room = document.documentElement.scrollHeight - window.innerHeight;
  toTop.style.setProperty("--progress", room > 0 ? clamp(window.scrollY / room, 0, 1).toFixed(3) : 0);
  toTop.classList.toggle("on", window.scrollY > window.innerHeight);
}
window.addEventListener("scroll", markProgress, { passive: true });
new ResizeObserver(markProgress).observe(document.body); // works loading in or filtered out change the page's length
toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: reduceMotion.matches ? "instant" : "smooth" }));

// Home carries the stats line, whose "i" opens and closes its coverage note; the choice lasts for the browser tab's visit.
// Every other page drops the line and shows its note outright. The main site's Gallery, Artists, Shuffle and On This Day have none.
// The note starts open, except in the admin view (tools/serve.py with the eye on), which starts with it closed.
const hasNote = (view) => !["gallery", "artists", "shuffle", "onthisday", "hall-of-fame", "heatmap", "about"].includes(view);
const NOTE_CLOSED_KEY = "malfoid-note-closed-home";
export let noteChoice = null; // "1" closed, "0" opened during this visit
try {
  noteChoice = sessionStorage.getItem(NOTE_CLOSED_KEY);
} catch {
  // Storage blocked: the choice lasts until the page is left.
}
// Decided before the manifest says whether this is the admin view, so the note doesn't flash; corrected after.
export let homeNoteClosed = noteChoice === null ? onLocalhost && !visitorView : noteChoice === "1";
export const setHomeNoteClosed = (v) => (homeNoteClosed = v);

function setNotes(open) {
  $("#info-toggle").setAttribute("aria-expanded", String(open));
  $("#hero-notes").classList.toggle("open", open);
}

// ---------- Building the pages ----------
// Each of these is built when it first opens, so a visit only pays for the pages it sees. The others (the Hall of
// Fame, Emotes, Vocaloid and the Heatmap) load their own data the same way.
const BUILDERS = {
  home: () => (buildHome(), buildTimeline()),
  gallery: applyFilters,
  artists: renderArtists,
  shuffle: renderShuffle,
  onthisday: renderOnThisDay,
  timeline: buildTimelineView,
};
const built = new Set();
let worksReady = false;
// Called once the works are loaded and counted; until then there is nothing to build from.
export const setWorksReady = () => (worksReady = true);

// Builds the page unless it already is; returns whether it did.
export function buildPage(view) {
  if (!worksReady || built.has(view) || !Object.hasOwn(BUILDERS, view)) return false;
  built.add(view);
  BUILDERS[view]();
  return true;
}

// Shows the page `state` names; returns whether that built it, fresh from `state`.
export function showView() {
  if (state.view === "gallery") {
    needTags();
    needTexts();
  }
  renderQuote();
  $("#hero-title").textContent = viewTitle(state.view);
  el.dayPick.hidden = state.view !== "onthisday";
  setDayPick(false);
  el.heroMeta.hidden = state.view !== "home";
  $("#hero-notes").hidden = !hasNote(state.view);
  homeWall.hidden = state.view !== "home";
  setNotes(hasNote(state.view) && !(state.view === "home" && homeNoteClosed));
  for (const v of VIEWS) $(`#view-${v}`).hidden = state.view !== v;
  const fresh = buildPage(state.view); // once it is on screen, for its grid to measure
  delete document.documentElement.dataset.opening; // set by theme.js
  // The Timeline gathers early works from every platform, so it has its own coverage note.
  $("#tl-coverage").hidden = state.view !== "timeline";
  $("#x-coverage").hidden = ["timeline", "emotes", "vocaloid", "malfoidverse"].includes(state.view);
  $("#vocaloid-coverage").hidden = state.view !== "vocaloid";
  $("#sites-coverage").hidden = state.view !== "malfoidverse";
  // The Malfoidverse page already lists these sites, so the footer drops its line pointing to them.
  $("#footer-sites").hidden = state.view === "malfoidverse";
  for (const a of document.querySelectorAll(".nav a[data-view]")) {
    if (a.dataset.view === state.view) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  placeNavPill(true);
  setMoreMenu(false);
  if (state.view === "emotes") {
    if (emoteSets.length) renderEmotes();
    else loadEmotes();
  }
  if (state.view === "vocaloid") {
    loadVocaloid();
    scheduleRail();
  }
  if (state.view === "hall-of-fame") openMuseum();
  if (state.view === "heatmap") openHeatmap();
  else ownerPlaces()?.grid.schedule();
  museumGrid.schedule();
  if (state.view === "gallery") {
    grid.relayout();
    showKind();
  } else grid.schedule(); // drops grid nodes while hidden
  if (state.view === "shuffle") shuffleGrid.relayout();
  else shuffleGrid.schedule();
  for (const m of dayShown) {
    if (state.view === "onthisday") m.grid.relayout();
    else m.grid.schedule();
  }
  if (state.view === "timeline") requestAnimationFrame(updateRail);
  if (state.view === "home") requestAnimationFrame(drawChart);
  return fresh;
}

// Entering Shuffle, or Gallery, Artists and On This Day while ordered randomly, deals a fresh shuffle.
export function enterView(view) {
  if (view === "shuffle") state.seed = newSeed();
  if (view === "onthisday") setDaySeed(newSeed());
  const shuffleGallery = view === "gallery" && state.sort === "shuffle";
  const shuffleArtists = view === "artists" && el.artistSort.value === "random";
  if (shuffleGallery) setGallerySeed(newSeed());
  if (shuffleArtists && built.has("artists")) setArtistSeed(newSeed()); // it opens in the order that holds for hours
  state.view = view;
  if (showView()) return; // the grid must be visible before it measures itself
  if (view === "shuffle") renderShuffle();
  if (view === "onthisday") renderOnThisDay(); // also picks up a new day
  if (shuffleGallery) applyFilters();
  if (shuffleArtists) renderArtists();
}

// An address without its work and page number: which view it shows, with which filters.
function viewUrl(url) {
  const u = new URL(url, location.href);
  u.searchParams.delete("work");
  u.searchParams.delete("page");
  return u.href;
}

// Back/forward and hand-edited links rebuild the whole state from the address bar.
function restoreFromUrl() {
  if (leavingViewer) return finishLeaving(); // the page already shows the closed work
  const url = location.pathname + location.search + location.hash;
  // Back from the viewer to the view under it, which is still in place: only the viewer closes.
  if (el.viewer.open && !history.state?.viewer && !new URLSearchParams(location.search).has("work") && viewUrl(url) === viewUrl(lastUrl)) return closeViewer();
  if (url === lastUrl) return; // popstate and hashchange can both fire for one traversal
  lastUrl = url;

  const viewBefore = state.view;
  const work = readUrl();
  setComicArtistBefore(null); // a history entry keeps its order
  const page = state.page;
  syncControls();
  if (built.has("gallery")) {
    applyFilters(); // may reset the page when the filter key changed
    state.page = page; // the URL's page wins on history navigation
    renderPage();
  }
  // Pages not built yet are built by showView.
  if (state.view === "shuffle" && built.has("shuffle")) renderShuffle();
  if (state.view === "onthisday" && built.has("onthisday")) renderOnThisDay();
  showView();
  if (state.view === "hall-of-fame" && viewBefore !== "hall-of-fame") {
    const at = museumAt;
    returnToMuseum();
    requestAnimationFrame(() => { // the browser's own idea of the place comes in between
      setMuseumAt(at);
      returnToMuseum();
    });
  }

  const list =
    state.view === "shuffle" ? shuffleList
      : state.view === "onthisday" ? dayList
        : state.view === "timeline" ? tlView.list
          : state.view === "hall-of-fame" ? museumList
            : state.view === "heatmap" ? heatList()
              : state.view === "gallery" ? galleryCards
                : null;
  const idx = work && list ? slotOf(list, work) : -1;
  if (idx >= 0) {
    if (state.view === "gallery") {
      state.page = Math.floor(idx / perPage) + 1;
      renderPage();
      grid.scrollToIndex(idx - pageStart);
    } else if (state.view === "shuffle") {
      shuffleGrid.scrollToIndex(idx);
    } else if (state.view === "onthisday") {
      const { grid: g, local } = daySlot(idx);
      g.scrollToIndex(local);
    } else if (state.view === "timeline") {
      timelineCard(idx)?.scrollIntoView({ block: "center" });
    }
    openInSlot(list, idx, list[idx].f === work ? list[idx] : itemByFile.get(work), false);
  } else if (el.viewer.open) {
    el.viewer.close();
  }

  // A Shuffle link without a seed gets one, and an old #random link its new name, recorded without adding another entry.
  if (state.view === "shuffle" && (!new URLSearchParams(location.search).has("seed") || location.hash !== "#shuffle"))
    writeUrl(idx >= 0 ? work : undefined);
}

window.addEventListener("popstate", restoreFromUrl);
window.addEventListener("hashchange", restoreFromUrl);

// A link to another page of the site opens it in place.
export function linkView(a) {
  a.addEventListener("click", (e) => {
    e.preventDefault();
    const returning = a.dataset.view === "hall-of-fame" && state.view !== "hall-of-fame";
    enterView(a.dataset.view || DEFAULT_VIEW);
    writeUrl(undefined, true);
    if (returning) returnToMuseum();
    else window.scrollTo({ top: 0 });
  });
}
for (const a of document.querySelectorAll(".nav a[data-view], .footer a[data-view], .ideas-note a[data-view], .shelf-visit")) linkView(a);

// ---------- Theme switch sparks (off) ----------
// To turn on, uncomment this block and the sparkle(x, y) call in the theme switch.
// const sparkCanvas = document.createElement("canvas");
// sparkCanvas.setAttribute("aria-hidden", "true");
// sparkCanvas.style.cssText = "position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none";
// $("#main").before(sparkCanvas); // behind the page
// const sparkCtx = sparkCanvas.getContext("2d");
// const sparkGlow = (stops) => {
//   const c = document.createElement("canvas");
//   c.width = c.height = 64;
//   const g = c.getContext("2d");
//   const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
//   for (const [at, colour] of stops) fill.addColorStop(at, colour);
//   g.fillStyle = fill;
//   g.fillRect(0, 0, 64, 64);
//   return c;
// };
// const EMBER = sparkGlow([[0, "rgb(214 96 14)"], [0.16, "rgb(222 128 24 / 90%)"], [0.34, "rgb(226 150 40 / 26%)"], [1, "rgb(226 150 40 / 0%)"]]);
// const SPARK = sparkGlow([[0, "rgb(214 255 236)"], [0.14, "rgb(110 226 180 / 85%)"], [0.34, "rgb(63 174 143 / 24%)"], [1, "rgb(63 174 143 / 0%)"]]);
// const between = (a, b) => a + Math.random() * (b - a);
// let sparks = [];
// let sparkLast = 0;
// let sparkFrame = 0;
//
// function sparkle(x, y) {
//   if (state.view === "hall-of-fame") return;
//   sparkCanvas.width = innerWidth;
//   sparkCanvas.height = innerHeight;
//   for (let i = 0; i < 36; i++) {
//     const a = between(0, Math.PI * 2);
//     const v = between(60, 460);
//     sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: between(8, 18), life: between(0.7, 1.5) });
//   }
//   cancelAnimationFrame(sparkFrame);
//   sparkLast = performance.now();
//   sparkFrame = requestAnimationFrame(drawSparks);
// }
//
// // Runs only while sparks fly.
// function drawSparks(now) {
//   const dt = Math.min(0.05, Math.max(0, now - sparkLast) / 1000);
//   sparkLast = now;
//   const sprite = currentTheme() === "dark" ? SPARK : EMBER;
//   sparkCtx.clearRect(0, 0, sparkCanvas.width, sparkCanvas.height);
//   sparks = sparks.filter((b) => (b.life -= dt) > 0);
//   for (const b of sparks) {
//     b.vx *= 1 - 1.7 * dt;
//     b.vy = b.vy * (1 - 1.7 * dt) - 26 * dt;
//     b.x += b.vx * dt;
//     b.y += b.vy * dt;
//     sparkCtx.globalAlpha = 0.6 * Math.min(1, b.life / 0.8);
//     sparkCtx.drawImage(sprite, b.x - b.s / 2, b.y - b.s / 2, b.s, b.s);
//   }
//   if (sparks.length) sparkFrame = requestAnimationFrame(drawSparks);
// }

// ---------- Theme ----------

// The switch at the bottom of the More menu: on is dark.
const themeBtn = $("#theme-toggle");
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
export const currentTheme = () => document.documentElement.dataset.theme || (systemDark.matches ? "dark" : "light");
const labelTheme = () => themeBtn.setAttribute("aria-checked", String(currentTheme() === "dark"));
function setTheme(next) {
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("theme", next);
  } catch (e) {
    // Private mode or blocked storage: the choice just won't persist.
  }
  labelTheme();
  museum?.setTheme(next === "dark");
}
// The new theme spreads out in a circle from the switch, where the browser can animate the change.
themeBtn.addEventListener("click", () => {
  const next = currentTheme() === "dark" ? "light" : "dark";
  if (!document.startViewTransition || reduceMotion.matches) return setTheme(next);
  const r = themeBtn.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  // sparkle(x, y);
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(() => setTheme(next)).ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 500, easing: "cubic-bezier(0.2, 0, 0, 1)", pseudoElement: "::view-transition-new(root)" },
    );
  }).catch(() => { }); // a second quick click skips this transition; the theme still changes
});
systemDark.addEventListener("change", labelTheme);
labelTheme();
$("#more-btn").addEventListener("click", () => setMoreMenu($("#more-menu").hidden));
document.addEventListener("pointerdown", (e) => e.target.closest(".nav-more") || setMoreMenu(false));
$(".nav-more").addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || $("#more-menu").hidden) return;
  setMoreMenu(false);
  $("#more-btn").focus();
});
$(".nav-more").addEventListener("focusout", (e) => {
  if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMoreMenu(false);
});
$("#info-toggle").addEventListener("click", (e) => {
  const open = e.currentTarget.getAttribute("aria-expanded") !== "true";
  homeNoteClosed = !open;
  try {
    sessionStorage.setItem(NOTE_CLOSED_KEY, open ? "0" : "1");
  } catch {
    // Storage blocked: the choice lasts until the page is left.
  }
  setNotes(open);
});

window.addEventListener("keydown", (e) => {
  if (e.key === "/" && !el.viewer.open && document.activeElement.tagName !== "INPUT" && (state.view === "gallery" || state.view === "artists")) {
    e.preventDefault();
    (state.view === "artists" ? el.artistQ : el.q).focus();
  }
  // A stray press would throw the visitor to an end of the walk.
  const jump = ["Home", "End"].includes(e.key) || (e.metaKey && ["ArrowUp", "ArrowDown"].includes(e.key)); // ⌘↑ and ⌘↓ on a Mac
  if (jump && state.view === "hall-of-fame") e.preventDefault();
});

export function renderHero(data) {
  const lostItems = items.filter((it) => it.l);
  // The info button rides along with the date, so it never wraps onto a line by itself.
  const date = document.createElement("span");
  date.className = "nowrap";
  date.append(fmtDate(data.generated), $("#info-toggle"));
  el.heroMeta.replaceChildren(
    `${numberFmt.format(totalWorks())} works · ${plural(totalArtists(), "artist", "artists")} · Updated `,
    date,
  );

  // Explain lost tweets; the note stays empty (and hidden) when the site has none.
  el.lostNote.replaceChildren();
  if (lostItems.length) {
    const strong = document.createElement("strong");
    strong.textContent = "Lost tweets";
    el.lostNote.append(
      strong,
      " are works whose original post on Twitter is either: deleted by the artist themselves, protected accounts, or account no longer exists / suspended",
      document.createElement("br"),
      "The art was saved before it was gone, so it stays here with an orange tag, but its link to Twitter no longer opens"
    );
  }
}
