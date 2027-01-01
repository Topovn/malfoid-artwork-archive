// The Heatmap's admin view: where each artist is based, a place's works, and the films' pop-ups and speeds.
// heatmap.js loads it with the artists' places, which only tools/serve.py has: they are never published.
import * as S from "./state.js?v=20270101-70";
import { makeVirtualGrid } from "./cards.js?v=20270101-70";
import { profilePicture, reduceMotion } from "./ui.js?v=20270101-70";
import { showGallery } from "./gallery.js?v=20270101-70";
import { writeUrl } from "./views.js?v=20270101-70";
import { openViewer } from "./viewer.js?v=20270101-70";

const { $, artistStats, COMIC_DUBBERS, nameCollator, state, thumbUrl, tweetLead, tweetLists, WORK_ORDERS } = S;
let kit = null; // what heatmap.js lends

// Artist like totals: three significant digits, so 1.06M and 1.03M don't both read "1M".
const totalFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3, roundingMode: "trunc" });
const PLACE_WORKS = 60; // shown at first, and added by Show more
const PLACE_ARTISTS = 10; // the most liked artists of a place, shown above its works
const FILM_FIRST = 38; // the hour Malfoid began: works before it count, but don't pop up
const FILM_NO_POPS = new Set(["kusarikaketeru"]); // artists from outside the Malfoid wave, whose works count but never pop up
let filmTopHours = 4; // the speed's data-top
let placeWorks = []; // the open place's works, one per tweet (see rankPlaceWorks)
let placeList = []; // those on the page

$("#heat-world-tab").insertAdjacentHTML("beforeend", `
        <section class="place" id="place" aria-labelledby="place-title" hidden>
          <div class="shelf-head">
            <h2 id="place-title"></h2>
          </div>
          <div class="place-artists" id="place-artists" role="group" aria-label="Top artists"></div>
          <div id="place-grid" class="grid"></div>
          <button type="button" class="btn place-more" id="place-more">Show more</button>
        </section>
`);
$("#film-list").insertAdjacentHTML("beforebegin", `
                <div class="select"><select id="film-speed" aria-label="Playback speed">
                  <option value="0.15" data-top="1">0.15x</option>
                  <option value="0.25" data-top="1">0.25x</option>
                  <option value="0.5" data-top="2">0.5x</option>
                  <option value="0.75" data-top="3">0.75x</option>
                  <option value="1" data-top="4" selected>1x</option>
                  <option value="1.25" data-top="5">1.25x</option>
                  <option value="1.5" data-top="6">1.5x</option>
                </select></div>
                <span class="film-top" id="film-top">Top every 4 hours</span>
`);
const placeGrid = makeVirtualGrid({
  container: $("#place-grid"),
  isActive: () => state.view === "heatmap" && state.heatTab === "map",
  onOpen: (i, list, btn) => openViewer(i, list, btn),
});

// Every place with its works and artists, from where each artist is based.
function placesOf(world, locations) {
  const names = new Map(); // every name X may use, lowercased -> the country's name here
  for (const c of world.countries) for (const n of [c.n, ...(c.x || [])]) names.set(n.toLowerCase(), c);
  const places = new Map();
  for (const it of S.items) {
    const based = locations[it._al];
    if (typeof based !== "string" || COMIC_DUBBERS.has(it._al)) continue;
    const country = names.get(based.toLowerCase());
    const name = country?.n || based;
    if (!places.has(name)) places.set(name, { name, country: !!country, flag: country?.f, works: [], artists: new Set() });
    places.get(name).works.push(it);
    places.get(name).artists.add(it._al);
  }
  for (const p of places.values()) p.counts = { artists: p.artists.size, works: p.works.length };
  return places;
}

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
  const place = kit.places().get(state.place);
  for (const b of document.querySelectorAll("#view-heatmap button[data-place]")) {
    b.setAttribute("aria-pressed", String(b.dataset.place === place?.name));
  }
  kit.outlinePlace("picked", place?.name);
  $("#place").hidden = !place;
  const shown = $("#place-title").textContent;
  if (!place) {
    placeWorks = placeList = [];
    return placeGrid.setData(placeList);
  }
  if (shown === place.name && placeList.length) return placeGrid.relayout(); // back on the page: as it was left
  $("#place-title").textContent = place.name;
  // A region zooms the map to it; a country out of sight brings the world back.
  if (!place.country) kit.zoomMap(place.name);
  else if (!onMap && kit.mapZoomed() && !kit.inSight(place)) kit.zoomMap();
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
  if (!kit.places().get(name).country) return kit.zoomMap(name); // stays at the map, to pick a country
  $("#place").scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" });
});

// A country's works by each hour of the films.
function hourlyTotals(place) {
  const totals = new Array(kit.FILMS_LAST + 1).fill(0);
  for (const it of place.works) {
    const hour = Math.max(0, Math.floor(((it.p || it.d) - kit.FILM_FROM) / 36e5));
    if (hour <= kit.FILMS_LAST) totals[hour]++;
  }
  for (let h = 1; h <= kit.FILMS_LAST; h++) totals[h] += totals[h - 1];
  return totals;
}

// The most liked work of each hour stands on its country while the film is still. Playing, the
// most liked one of every filmTopHours pops up as its hour passes.
const FILM_POP_MS = 1400; // how long it stays
const FILM_POP_AHEAD = 72; // hours ahead that its picture loads
const filmTops = new Map(); // hour -> {it, place, pops: whether it pops up while the film plays}

function rankFilmTops() {
  for (const place of kit.places().values()) {
    for (const it of new Set(place.works.map(tweetLead))) {
      const hour = Math.floor(((it.p || it.d) - kit.FILM_FROM) / 36e5);
      if (hour < FILM_FIRST || hour >= kit.FILMS_LAST || it.v == null || FILM_NO_POPS.has(it._al)) continue;
      if (!filmTops.has(hour) || WORK_ORDERS.liked(it, filmTops.get(hour).it) < 0) filmTops.set(hour, { it, place });
    }
  }
  const sorted = [...filmTops].sort(([a], [b]) => a - b);
  for (const f of Object.values(kit.FILMS)) {
    f.list = sorted.filter(([hour]) => hour < f.last).map(([, top]) => top.it);
    tweetLists.add(f.list);
  }
  pickFilmPops();
}

// Marks the works that pop up: the most liked of every filmTopHours.
function pickFilmPops() {
  const best = new Map(); // a stretch of hours -> its most liked
  for (const [hour, top] of filmTops) {
    top.pops = false;
    const stretch = Math.floor(hour / filmTopHours);
    if (!best.has(stretch) || WORK_ORDERS.liked(top.it, best.get(stretch).it) < 0) best.set(stretch, top);
  }
  for (const top of best.values()) top.pops = true;
}

// Puts a work on its country, in place of one already there; it opens in the viewer.
function popFilmWork({ it, place }) {
  const [x, y] = kit.placeMiddle(place);
  const pop = document.createElement("button");
  pop.type = "button";
  pop.className = "film-pop";
  pop.dataset.at = place.name;
  pop.style.setProperty("--x", x / kit.world().w);
  pop.style.setProperty("--y", y / kit.world().h);
  const img = new Image();
  img.alt = "";
  img.src = thumbUrl(it);
  const artist = document.createElement("span");
  artist.className = "film-pop-artist";
  artist.textContent = "@" + it.a;
  pop.append(img, artist);
  pop.addEventListener("click", () => {
    kit.stopFilm(false);
    openViewer(kit.film().list.indexOf(it), kit.film().list, pop);
  });
  const old = [...$("#film-map").querySelectorAll(".film-pop")].filter((n) => n.dataset.at === place.name);
  $("#film-map").append(pop);
  if (reduceMotion.matches) for (const n of old) n.remove();
  else {
    setTimeout(() => old.forEach((n) => n.remove()), 220); // once it is covered, so the map doesn't flicker through
    pop.animate({ opacity: [0, 1], transform: ["scale(0.6)", "none"] }, { duration: 220, easing: "cubic-bezier(0.2, 0.9, 0.3, 1.2)" });
  }
  return pop;
}

function clearFilmPops() {
  for (const pop of $("#film-map").querySelectorAll(".film-pop")) pop.remove();
}

// The hour's most liked work, while the film is still. A film ends on a clear map.
function showFilmTop() {
  clearFilmPops();
  if (kit.film().hour < kit.film().last && filmTops.has(kit.film().hour)) popFilmWork(filmTops.get(kit.film().hour));
}

// Loads the pictures that pop up after one hour, up to another.
function loadFilmPops(after, upTo) {
  for (let hour = after + 1; hour <= upTo; hour++) if (filmTops.get(hour)?.pops) new Image().src = thumbUrl(filmTops.get(hour).it);
}

function popFilmWorks(after, upTo) {
  for (let hour = after + 1; hour <= upTo && hour < kit.film().last; hour++) {
    if (!filmTops.get(hour)?.pops) continue;
    const pop = popFilmWork(filmTops.get(hour));
    const stays = () => !kit.playing() && kit.film().hour !== kit.film().last; // paused on it
    setTimeout(() => {
      if (stays()) return;
      if (reduceMotion.matches) return pop.remove();
      pop.animate({ opacity: [1, 0] }, { duration: 200, fill: "forwards" }).finished.then(() => pop.remove(), () => {});
    }, FILM_POP_MS);
  }
}

// As the film starts, and as it passes the hours after one, up to another.
function startFilm() {
  clearFilmPops();
  loadFilmPops(kit.film().hour, kit.film().hour + FILM_POP_AHEAD);
}

function passHours(after, upTo) {
  popFilmWorks(after, upTo);
  loadFilmPops(after + FILM_POP_AHEAD, upTo + FILM_POP_AHEAD);
}

// Each speed has its own stretch of hours, so the works pop up at about the same pace at any speed.
$("#film-speed").addEventListener("change", (e) => {
  kit.setSpeed(+e.target.value);
  filmTopHours = +e.target.selectedOptions[0].dataset.top;
  $("#film-top").textContent = filmTopHours === 1 ? "Top every hour" : `Top every ${filmTopHours} hours`;
  pickFilmPops();
  if (kit.playing()) loadFilmPops(kit.film().hour, kit.film().hour + FILM_POP_AHEAD);
});

export default (lent) => {
  kit = lent;
  kit.setSpeed(1);
  return {
    places: { get list() { return placeList; }, grid: placeGrid },
    drawFilm: rankFilmTops,
    placesOf, renderPlace, hourlyTotals, showFilmTop, startFilm, passHours,
  };
};
