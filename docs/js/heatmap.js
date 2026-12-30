// The Heatmap page and its film.
import {
  $, artistStats, COMIC_DUBBERS, items, nameCollator, numberFmt, state, TIMEZONE, tweetLead, tweetLists, WORK_ORDERS,
} from "./state.js?v=20261231-23";
import { makeVirtualGrid } from "./cards.js?v=20261231-23";
import { clamp, profilePicture, reduceMotion } from "./ui.js?v=20261231-23";
import { showGallery } from "./gallery.js?v=20261231-23";
import { svgEl } from "./home-activity.js?v=20261231-23";
import { writeUrl } from "./views.js?v=20261231-23";
import { openViewer } from "./viewer.js?v=20261231-23";

// Artist like totals: three significant digits, so 1.06M and 1.03M don't both read "1M".
const totalFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3, roundingMode: "trunc" });

// Artists, or their works, by where X says their artists' accounts are based (tools/fetch_locations.py), on the country shapes of
// tools/build_world.py. X gives some accounts only a region ("East Asia"): any place without a shape is one, and
// stands under the map. A place opens its most liked works, one card per tweet. Comic dubbers are left out.
// Admin view only for now.
const HEAT_STEPS = { artists: [1, 5, 20, 100, 300], works: [1, 10, 50, 200, 1000] }; // where each shade starts
const PLACE_WORKS = 20; // shown at first, and added by Show more
let heatRequest = null;
let heatPlaces = null; // name -> {name, country, works, artists}
const placeAreas = new Map(); // country or region -> its shapes on the map
let placeWorks = []; // the open place's works, one per tweet (see rankPlaceWorks)
export let placeList = []; // those on the page
const DOT_SIZE = 3.5; // the radius of a small country's dot, on the whole map
const PLACE_ARTISTS = 10; // the most liked artists of a place, shown above its works
let heatWorld = null; // the shapes' file: its size and the regions' zooms
let mapBox = null; // the part of the map in sight, [x, y, width, height] in its own units
let mapTo = null; // where it is moving to, or is
let mapFrame = 0;
const MAP_ZOOM_MAX = 12;
const MAP_DRAG_SLOP = 4; // pixels a press may move and still open the country under it
const heatCount = (place) => (state.heatBy === "works" ? place.works.length : place.artists.size);
export const placeGrid = makeVirtualGrid({
  container: $("#place-grid"),
  isActive: () => state.view === "heatmap",
  onOpen: (i, list, btn) => openViewer(i, list, btn),
});

// Resolves to the open place's works on the page, once the map is drawn.
export function openHeatmap() {
  if (!items.length) return Promise.resolve(placeList); // boot shows the view again once the works are in
  const load = async (path) => {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`${path}: ${res.status} ${res.statusText}`);
    return res.json();
  };
  heatRequest ||= Promise.all([load("data/world.json"), load("data/locations.json")])
    .then(([world, locations]) => drawHeatmap(world, locations))
    .catch((err) => {
      console.error(err);
      heatRequest = null; // the next visit tries again
      $("#heat-empty").hidden = false;
    });
  return heatRequest.then(() => {
    if (heatPlaces) {
      shadeHeatmap();
      renderPlace();
    }
    return placeList;
  });
}

// A country's flag and name, or a region's name; a few countries have no flag.
function flagName(place) {
  if (!place.flag) return [place.name];
  const flag = new Image(20, 15);
  flag.className = "heat-flag";
  flag.alt = "";
  flag.loading = "lazy";
  flag.src = `flags/${place.flag}.webp`;
  return [flag, place.name];
}

// The place, then what is counted.
function placeLabel(place, count) {
  const n = document.createElement("span");
  n.className = "heat-count";
  n.textContent = numberFmt.format(count);
  return [...flagName(place), n];
}

function placeButton(place, className) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = className;
  b.dataset.place = place.name;
  b.append(...placeLabel(place, heatCount(place)));
  return b;
}

// A map of the world whose countries with works can be shaded, noting each country's and region's shapes in areas.
function worldMap(world, places, areas) {
  const svg = svgEl("svg", { viewBox: `0 0 ${world.w} ${world.h}`, "aria-hidden": "true" });
  const dots = [];
  for (const c of world.countries) {
    const place = places.get(c.n);
    const land = place ? { "data-place": c.n } : { class: "heat-0" };
    const shapes = [svgEl("path", { ...land, d: c.d })];
    svg.append(shapes[0]);
    if (place && c.c) {
      shapes.push(svgEl("circle", { ...land, cx: c.c[0], cy: c.c[1], r: DOT_SIZE }));
      dots.push(shapes[1]);
    }
    for (const area of [c.n, ...c.r]) areas.set(area, [...(areas.get(area) || []), ...shapes]);
  }
  svg.append(...dots); // above every country
  return svg;
}

const heatShade = (steps, count) => `heat-${steps.findLastIndex((min) => count >= min) + 1}`;

function heatLegend(steps) {
  return steps.map((min, i) => {
    const li = document.createElement("li");
    li.className = `heat-${i + 1}`;
    li.textContent = i + 1 < steps.length ? min : `${min}+`; // under the start of its shade
    return li;
  });
}

function drawHeatmap(world, locations) {
  const names = new Map(); // every name X may use, lowercased -> the country's name here
  for (const c of world.countries) for (const n of [c.n, ...(c.x || [])]) names.set(n.toLowerCase(), c);
  const places = new Map();
  for (const it of items) {
    const based = locations[it._al];
    if (typeof based !== "string" || COMIC_DUBBERS.has(it._al)) continue;
    const country = names.get(based.toLowerCase());
    const name = country?.n || based;
    if (!places.has(name)) places.set(name, { name, country: !!country, flag: country?.f, works: [], artists: new Set() });
    places.get(name).works.push(it);
    places.get(name).artists.add(it._al);
  }
  $("#heat-map").prepend(worldMap(world, places, placeAreas));
  heatWorld = world;
  moveMap([0, 0, world.w]);
  heatPlaces = places;
  drawFilm();
}

// Shades the map and orders the places by what the page counts, unless they already are.
function shadeHeatmap() {
  const box = $("#view-heatmap");
  if (box.dataset.by === state.heatBy) return;
  box.dataset.by = state.heatBy;
  for (const b of $("#heat-by").children) b.setAttribute("aria-pressed", String(b.value === state.heatBy));
  const steps = HEAT_STEPS[state.heatBy];
  for (const n of document.querySelectorAll("#heat-map svg [data-place]")) {
    n.setAttribute("class", heatShade(steps, heatCount(heatPlaces.get(n.dataset.place))));
  }
  $("#heat-legend").replaceChildren(...heatLegend(steps));
  const ranked = [...heatPlaces.values()].sort((a, b) => heatCount(b) - heatCount(a) || nameCollator.compare(a.name, b.name));
  const countries = ranked.filter((p) => p.country);
  $("#heat-countries").replaceChildren(...countries.map((p) => {
    const li = document.createElement("li");
    li.style.setProperty("--share", heatCount(p) / heatCount(countries[0]));
    li.append(placeButton(p, "heat-row"));
    return li;
  }));
  $("#heat-regions").replaceChildren(...ranked.filter((p) => !p.country).map((p) => placeButton(p, "heat-region")));
}

// Outlines a country, or every country of a region, on the map; without a name, none.
function outlinePlace(className, name) {
  for (const n of document.querySelectorAll(`#heat-map .${className}`)) n.classList.remove(className);
  for (const n of placeAreas.get(name) || []) n.classList.add(className);
}

// Moves the map to a part of the world in its own shape, so the page doesn't move, in that many milliseconds.
function moveMap([x, y, width], ms = 0) {
  const { w, h } = heatWorld;
  const k = clamp(width / w, 1 / MAP_ZOOM_MAX, 1);
  mapTo = [clamp(x, 0, w - w * k), clamp(y, 0, h - h * k), w * k, h * k];
  $("#heat-world").hidden = k === 1;
  $("#heat-map").classList.toggle("zoomed", k < 1);
  const svg = $("#heat-map svg");
  const from = mapBox || mapTo;
  const to = mapTo;
  const start = performance.now();
  const step = (now) => {
    const t = !ms || reduceMotion.matches ? 1 : clamp((now - start) / ms, 0, 1);
    mapBox = t === 1 ? to : from.map((v, i) => v + (to[i] - v) * (1 - (1 - t) ** 3));
    svg.setAttribute("viewBox", mapBox.join(" "));
    // The dots grow slower than the map, so they stay easy to tap without covering their neighbors.
    for (const dot of svg.querySelectorAll("circle")) dot.setAttribute("r", DOT_SIZE * Math.sqrt(mapBox[2] / w));
    if (t < 1) mapFrame = requestAnimationFrame(step);
  };
  cancelAnimationFrame(mapFrame);
  step(start);
}

// Zooms the map to a region, or back to the world without one.
function zoomMap(region = "") {
  const { w, h, zoom } = heatWorld;
  const [x, y, rw, rh] = zoom[region] || [0, 0, w, h];
  const k = Math.max(rw / w, rh / h);
  moveMap([x + (rw - w * k) / 2, y + (rh - h * k) / 2, w * k], 350);
}

// Brings what is under one point of the screen under another, with the map that many times closer.
function gripMap(from, to, closer, ms) {
  const box = $("#heat-map svg").getBoundingClientRect();
  const [x, y, width] = mapTo;
  const now = width / box.width; // map units to a pixel
  const width2 = clamp(width / closer, heatWorld.w / MAP_ZOOM_MAX, heatWorld.w);
  const then = width2 / box.width;
  moveMap([x + (from.x - box.left) * now - (to.x - box.left) * then, y + (from.y - box.top) * now - (to.y - box.top) * then, width2], ms);
}

const mapZoomed = () => mapTo[2] < heatWorld.w;

// Whether the middle of a country is on the zoomed map.
function inSight(place) {
  const b = placeAreas.get(place.name)[0].getBBox();
  const [x, y, w, h] = mapTo;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return cx > x && cx < x + w && cy > y && cy < y + h;
}

// The wheel zooms the map where it points. A scroll of the page that runs over the map carries on, as does scrolling down on
// the whole world; one that zoomed out to it ends there.
let pageScrolled = 0;
let mapWheeled = 0;
window.addEventListener("scroll", () => (pageScrolled = performance.now()), { passive: true });
$("#heat-map").addEventListener("wheel", (e) => {
  if (!heatWorld) return;
  const now = performance.now();
  if (!e.ctrlKey && now - pageScrolled < 200 && now - mapWheeled > 200) return void (pageScrolled = now);
  if (!e.ctrlKey && e.deltaY >= 0 && !mapZoomed() && now - mapWheeled > 200) return;
  e.preventDefault();
  mapWheeled = now;
  $("#heat-tip").hidden = true;
  const pixels = e.deltaY * [1, 16, 100][e.deltaMode];
  const at = { x: e.clientX, y: e.clientY };
  gripMap(at, at, Math.exp(clamp(-pixels, -120, 120) * (e.ctrlKey ? 0.01 : 0.0025)), 120); // ctrl: a trackpad's pinch, in small steps
}, { passive: false });

// A mouse or a finger drags the zoomed map, and two fingers pinch it.
const grips = new Map(); // pointers on the map -> where they are
let mapDragged = false; // since the last press, which then opens no country
let gripStart = null;
const gripShape = () => {
  const [a, b = a] = grips.values();
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) };
};
$("#heat-map").addEventListener("pointerdown", (e) => {
  if (!grips.size) mapDragged = false;
  if (!e.target.closest("svg") || (e.pointerType === "mouse" && e.button) || grips.size === 2) return;
  grips.set(e.pointerId, { x: e.clientX, y: e.clientY });
  gripStart = gripShape();
});
$("#heat-map").addEventListener("pointermove", (e) => {
  if (!grips.has(e.pointerId)) return;
  const from = gripShape();
  grips.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const to = gripShape();
  if (grips.size === 1 && !mapZoomed()) return;
  if (!mapDragged) {
    if (grips.size === 1 && Math.hypot(to.x - gripStart.x, to.y - gripStart.y) < MAP_DRAG_SLOP) return;
    mapDragged = true;
    $("#heat-map").classList.add("dragging");
  }
  gripMap(from, to, from.spread && to.spread ? to.spread / from.spread : 1);
});
for (const type of ["pointerup", "pointercancel"]) {
  window.addEventListener(type, (e) => {
    if (grips.delete(e.pointerId) && !grips.size) $("#heat-map").classList.remove("dragging");
  });
}
// Two fingers never scroll the page, which the browser may otherwise begin while they pinch.
$("#heat-map").addEventListener("touchmove", (e) => e.touches.length > 1 && e.cancelable && e.preventDefault(), { passive: false });
$("#heat-map").addEventListener("click", (e) => mapDragged && e.target.closest("svg") && e.stopPropagation(), true);
$("#heat-world").addEventListener("click", () => zoomMap());

// The place's artists with the most likes in all; each opens their works in the Gallery.
function renderPlaceArtists(place) {
  const top = [...place.artists].map((key) => artistStats.get(key))
    .sort((a, b) => b.likes - a.likes || nameCollator.compare(a.handle, b.handle)).slice(0, PLACE_ARTISTS);
  $("#place-artists").replaceChildren(...top.map((artist) => {
    const a = document.createElement("a");
    a.className = "place-artist";
    a.href = `?artist=${encodeURIComponent(artist.handle)}#gallery`;
    const likes = document.createElement("span");
    likes.className = "place-artist-likes";
    likes.textContent = "♥ " + totalFmt.format(artist.likes);
    a.append(profilePicture(artist.key), "@" + artist.handle, likes);
    a.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab or window
      e.preventDefault();
      showGallery({ artist: artist.handle, q: "", likes: "", date: "", followers: "", kind: "", page: 1 });
    });
    return a;
  }));
  $("#place-artists").scrollLeft = 0;
}

// Each artist's most liked work first, so the top shows as many artists as it can, then all their others.
function rankPlaceWorks(works) {
  const seen = new Set();
  const best = [];
  const rest = [];
  for (const it of [...new Set(works.map(tweetLead))].sort(WORK_ORDERS.liked)) {
    (seen.has(it._al) ? rest : best).push(it);
    seen.add(it._al);
  }
  return [...best, ...rest];
}

// Shows the place the address names, or none. One picked on the map leaves the map as it is.
function renderPlace(onMap = false) {
  const place = heatPlaces.get(state.place);
  for (const b of document.querySelectorAll("#view-heatmap button[data-place]")) {
    b.setAttribute("aria-pressed", String(b.dataset.place === place?.name));
  }
  outlinePlace("picked", place?.name);
  $("#place").hidden = !place;
  const shown = $("#place-title").textContent;
  if (!place) {
    placeWorks = placeList = [];
    return placeGrid.setData(placeList);
  }
  if (shown === place.name && placeList.length) return placeGrid.relayout(); // back on the page: as it was left
  $("#place-title").textContent = place.name;
  // A region zooms the map to it; a country out of sight brings the world back.
  if (!place.country) zoomMap(place.name);
  else if (!onMap && mapZoomed() && !inSight(place)) zoomMap();
  renderPlaceArtists(place);
  placeWorks = rankPlaceWorks(place.works);
  placeList = [];
  morePlaceWorks();
}

function morePlaceWorks() {
  placeList = placeWorks.slice(0, placeList.length + PLACE_WORKS);
  tweetLists.add(placeList);
  placeGrid.setData(placeList);
  $("#place-more").hidden = placeList.length === placeWorks.length;
}
$("#place-more").addEventListener("click", morePlaceWorks);

$("#view-heatmap").addEventListener("click", (e) => {
  const name = e.target.closest("[data-place]")?.dataset.place;
  if (!name) return;
  state.place = name;
  renderPlace(!!e.target.closest("#heat-map"));
  writeUrl(undefined, true);
  if (!heatPlaces.get(name).country) return zoomMap(name); // stays at the map, to pick a country
  $("#place").scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" });
});

$("#heat-by").addEventListener("click", (e) => {
  if (!e.target.value || e.target.value === state.heatBy) return;
  state.heatBy = e.target.value;
  if (heatPlaces) {
    shadeHeatmap();
    renderPlace();
  }
  writeUrl();
});

// Pointing at a region or a listed country outlines it like pointing at the map does.
$("#view-heatmap").addEventListener("pointerover", (e) => {
  outlinePlace("lit", e.target.closest("button[data-place]")?.dataset.place);
});
$("#view-heatmap").addEventListener("pointerleave", () => outlinePlace("lit"));

$("#heat-map").addEventListener("pointermove", (e) => {
  const tip = $("#heat-tip");
  const place = e.pointerType === "touch" || grips.size ? null : heatPlaces?.get(e.target.closest("[data-place]")?.dataset.place);
  tip.hidden = !place;
  if (!place) return;
  const name = tip.querySelector("strong");
  if (name.textContent !== place.name) name.replaceChildren(...flagName(place));
  tip.querySelector(".heat-tip-works").textContent = numberFmt.format(place.works.length);
  tip.querySelector(".heat-tip-artists").textContent = numberFmt.format(place.artists.size);
  const box = e.currentTarget.getBoundingClientRect();
  const x = e.clientX - box.left;
  const left = x + 16 + tip.offsetWidth > box.width ? x - 16 - tip.offsetWidth : x + 16;
  tip.style.left = `${Math.max(0, left)}px`;
  tip.style.top = `${Math.max(0, Math.min(e.clientY - box.top + 16, box.height - tip.offsetHeight))}px`;
});
$("#heat-map").addEventListener("pointerleave", () => ($("#heat-tip").hidden = true));

// The film under the heatmap: a second map that plays Malfoid's first weeks by the hour, on the site's clock. It counts the
// works posted up to the hour it shows, earlier ones from its first hour on.
const FILM_FROM = Date.parse("2026-09-21T00:00+10:00");
const FILM_LAST = (Date.parse("2026-11-01T00:00+11:00") - FILM_FROM) / 36e5 - 1;
const FILM_HOUR_MS = 22; // how long an hour lasts
const FILM_GLOW_MS = 900; // a country's glow, which ends before the next one starts, so none flickers
const FILM_RANK_MS = 150; // how often the list is put in order while it plays
const filmHourFmt = new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, month: "short", day: "numeric", hour: "numeric" });
let filmCountries = []; // {name, totals: works by each hour, shapes, row, glowed}
let filmHour = 0;
let filmFrame = 0; // the animation frame while it plays
let filmRanked = 0; // when the list was last put in order

function drawFilm() {
  const areas = new Map();
  $("#film-map").append(worldMap(heatWorld, heatPlaces, areas));
  filmCountries = [...heatPlaces.values()].filter((p) => p.country).map((place) => {
    const totals = new Array(FILM_LAST + 1).fill(0);
    for (const it of place.works) {
      const hour = Math.max(0, Math.floor(((it.p || it.d) - FILM_FROM) / 36e5));
      if (hour <= FILM_LAST) totals[hour]++;
    }
    for (let h = 1; h <= FILM_LAST; h++) totals[h] += totals[h - 1];
    const row = document.createElement("li");
    row.className = "heat-row";
    row.append(...placeLabel(place, 0));
    return { name: place.name, totals, shapes: areas.get(place.name), row, glowed: 0 };
  });
  $("#film-legend").append(...heatLegend(HEAT_STEPS.works));
  $("#film-hour").max = FILM_LAST;
  showFilmHour(0);
}

function showFilmHour(hour) {
  filmHour = hour;
  for (const c of filmCountries) {
    const shade = heatShade(HEAT_STEPS.works, c.totals[hour]);
    if (!c.shapes[0].classList.contains(shade)) for (const n of c.shapes) n.setAttribute("class", shade);
  }
  const label = filmHourFmt.format(FILM_FROM + hour * 36e5);
  const slider = $("#film-hour");
  slider.value = hour;
  slider.setAttribute("aria-valuetext", label);
  slider.style.setProperty("--at", hour / FILM_LAST);
  $("#film-date").textContent = label;
  if (!filmFrame || performance.now() - filmRanked > FILM_RANK_MS) rankFilm();
}

// Counts the countries and puts their list in order; while the film plays, the rows slide to their new ranks.
function rankFilm() {
  filmRanked = performance.now();
  const count = (c) => c.totals[filmHour];
  const ranked = [...filmCountries].sort((a, b) => count(b) - count(a) || nameCollator.compare(a.name, b.name));
  const moving = filmFrame && !reduceMotion.matches ? ranked.filter((c) => !c.row.hidden) : [];
  const before = moving.map((c) => c.row.getBoundingClientRect().top);
  for (const c of ranked) {
    c.row.style.setProperty("--share", count(c) / count(ranked[0]));
    c.row.lastChild.textContent = numberFmt.format(count(c));
    c.row.hidden = !count(c);
  }
  const list = $("#film-countries");
  if (ranked.some((c, i) => list.children[i] !== c.row)) list.append(...ranked.map((c) => c.row));
  for (const c of moving) for (const a of c.row.getAnimations()) a.cancel();
  const slides = moving.map((c, i) => before[i] - c.row.getBoundingClientRect().top);
  moving.forEach((c, i) => {
    if (slides[i]) c.row.animate({ transform: [`translateY(${slides[i]}px)`, "none"] }, { duration: 300, easing: "ease-out" });
  });
}

// Lights up the countries with works posted after one hour, up to another.
function glowFilm(after, upTo) {
  if (reduceMotion.matches) return;
  const now = performance.now();
  for (const c of filmCountries) {
    if (c.totals[after] === c.totals[upTo] || now - c.glowed < FILM_GLOW_MS) continue;
    c.glowed = now;
    for (const n of c.shapes) n.animate({ fill: ["var(--text)", getComputedStyle(n).fill] }, { duration: FILM_GLOW_MS, easing: "ease-out" });
  }
}

function stopFilm() {
  if (!filmFrame) return;
  cancelAnimationFrame(filmFrame);
  filmFrame = 0;
  $("#film-play").setAttribute("aria-label", "Play");
  rankFilm();
}

// Plays from the hour it shows, or from the start once it has ended.
function playFilm() {
  const from = filmHour === FILM_LAST ? 0 : filmHour;
  showFilmHour(from);
  const start = performance.now();
  const step = (now) => {
    if (state.view !== "heatmap") return stopFilm();
    const before = filmHour;
    const hour = Math.min(FILM_LAST, from + Math.max(0, Math.floor((now - start) / FILM_HOUR_MS)));
    if (hour !== before) {
      showFilmHour(hour);
      glowFilm(before, hour);
    }
    if (hour === FILM_LAST) return stopFilm();
    filmFrame = requestAnimationFrame(step);
  };
  filmFrame = requestAnimationFrame(step);
  $("#film-play").setAttribute("aria-label", "Pause");
}

$("#film-play").addEventListener("click", () => {
  if (filmFrame) stopFilm();
  else if (filmCountries.length) playFilm();
});
$("#film-hour").addEventListener("input", (e) => {
  const hour = +e.target.value; // read first: stopping leaves the film where it was
  stopFilm();
  if (filmCountries.length) showFilmHour(hour);
});
