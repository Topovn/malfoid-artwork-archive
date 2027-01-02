// Home: its shelves and the drifting wall.
import {
  $, adminView, artistRank, artistStats, byAdded, byPage, COMIC_DUBBERS, fmtLikes, GEM_FILTERS, gemTweets, isVideo,
  itemByFile, items, newSeed, randomRank, thumbUrl, tweetLists, WORK_ORDERS,
} from "./state.js?v=20270102-21";
import {
  burstRow, cardLabel, clipBadge, DEAL_EASE, dealing, makeHit, picturesReady, setArtistLink, setClip,
  workHref,
} from "./cards.js?v=20270102-21";
import { openOnClick, reduceMotion } from "./ui.js?v=20270102-21";
import { dateRange, setGallerySeed, showGallery } from "./gallery.js?v=20270102-21";
import { openViewer } from "./viewer.js?v=20270102-21";
import { makePick, picks, picksEditable, setPick } from "./favorites.js?v=20270102-21";
import { postedDay } from "./dates.js?v=20270102-21";

const FAME_SIZE = 50; // Hall of Fame: 50 works
// Like-range shelves, one work per artist: at least the first number of likes and fewer than the second.
const SHELF_LIKE_RANGES = {
  famous: [20000, 50000],
  popular: [10000, 20000],
  big: [5000, 10000],
  gems: [2000, 5000],
  hidden: [200, 2000],
};
const BURIED_MAX = 200; // Buried Malfoid: every original post (replies left out) under this many likes
const SMALL_FOLLOWERS = 2000; // Small Artists: fewer followers than this (and not in Buried Malfoid)
// Lost Gems and Overlooked Gems show in the admin view only.
// Lost Gems: works under LOST_RATIO of their artist's usual likes (the median of the artist's other works),
// from artists whose usual likes reach LOST_MIN_USUAL. Replies stay out, as in Buried Gems.
const LOST_RATIO = 0.2;
const LOST_MIN_USUAL = 1000;
// Overlooked Gems: works whose likes fall under this share of the artist's followers,
// from artists with at least OVERLOOKED_MIN_FOLLOWERS (below that the ratio is just noise).
const OVERLOOKED_RATIO = 0.01;
const OVERLOOKED_MIN_FOLLOWERS = 1500;
// Both leave out works younger than this: their like counts are still climbing (SETTLE_DAYS in tools/fetch_likes.py).
const SETTLE_MS = 7 * 86400 * 1000;
const SHELF_SIZE = 30; // works shown at once in the shuffled shelves
const RANDOM_SHELF_SIZE = 20; // works shown at once in the like-range shelves, Buried Malfoid and My Personal Favorite
const LATEST_SHELF_SIZE = 20; // works shown in Recently Added Works and Newest Posted Works
const POPULAR_SHELF_SIZE = 20; // works shown in Popular in the last 7 Days and Popular in the last 30 Days

const shelves = { pick: [], fame: [], famous: [], popular: [], big: [], gems: [], hidden: [], small: [], buried: [], lostgems: [], overlooked: [], added: [], newest: [] };
const shelfPools = { famous: [], popular: [], big: [], gems: [], hidden: [], small: [], buried: [], lostgems: [], overlooked: [] };
// Shelves that draw a fresh set on every load (Shuffle picks another), one artist at a time, and how many they show.
const RANDOM_SHELVES = Object.fromEntries(
  [...Object.keys(SHELF_LIKE_RANGES), "buried", ...Object.keys(GEM_FILTERS)].map((k) => [k, RANDOM_SHELF_SIZE])
);
const shelfSeeds = Object.fromEntries(Object.keys(RANDOM_SHELVES).map((k) => [k, newSeed()]));
// My Personal Favorite draws a fresh set on every load too, kept until Shuffle so the shelf doesn't jump
// while picks are edited.
let pickSeed = newSeed();

// A small seeded shuffle for Small Artists, which draws a fresh set on every load.
function seededShuffle(list, seed) {
  const out = list.slice();
  let s = seed >>> 0 || 1;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// One entry per tweet: its first image, carrying the tweet's like count.
function homeTweets() {
  const byTweet = new Map();
  for (const it of items) {
    if (it.v == null || !it.t || isVideo(it)) continue; // Videos stay off the home shelves (My Personal Favorite excepted)
    const cur = byTweet.get(it._post);
    if (!cur || byPage(it, cur) < 0) byTweet.set(it._post, it);
  }
  return [...byTweet.values()];
}

// Lost Gems and Overlooked Gems (admin view only): one shelf pool each, and the tweets behind their gallery filter.
// Home and that filter both need them, whichever opens first.
let gemsBuilt = false;
export function needGems(tweets = null) {
  if (!adminView || gemsBuilt) return;
  gemsBuilt = true;
  tweets ||= homeTweets();
  const settled = tweets.filter((it) => (!it.p || Date.now() - it.p >= SETTLE_MS) && !COMIC_DUBBERS.has(it._al));
  shelfPools.lostgems = lostGems(settled.filter((it) => !it.q));
  shelfPools.overlooked = settled.filter((it) => {
    const fo = artistStats.get(it._al).followers;
    return fo >= OVERLOOKED_MIN_FOLLOWERS && it.v < fo * OVERLOOKED_RATIO;
  });
  for (const k of Object.keys(GEM_FILTERS)) gemTweets[k] = new Set(shelfPools[k].map((it) => it._post));
}

// Builds the page, the first time it opens.
let homeBuilt = false;
export function buildHome() {
  homeBuilt = true;
  const tweets = homeTweets();
  needGems(tweets);
  buildHomeWall();
  renderPickShelf();
  buildShelves(tweets);
  easeShelvesIn();
}

function buildShelves(tweets) {
  shelves.fame = tweets
    .filter((it) => it.v != null)
    .sort((a, b) => b.v - a.v)
    .slice(0, FAME_SIZE);

  // The most liked works posted in the past 7 days, and 8 to 30 days ago, in the order the gallery gives those ranges.
  for (const [name, range] of [["week", "7d"], ["month", "30d"]]) {
    const [from, to] = dateRange(range);
    shelves[name] = tweets
      .filter((it) => postedDay(it) >= from && postedDay(it) < to)
      .sort(WORK_ORDERS.likedRecent)
      .slice(0, POPULAR_SHELF_SIZE);
    $(`#popular-${name}`).hidden = !shelves[name].length;
    renderShelf(name);
  }

  const bestByArtist = new Map(); // artist -> most-liked tweet
  for (const it of tweets) {
    const best = bestByArtist.get(it._al);
    if (!best || it.v > best.v) bestByArtist.set(it._al, it);
  }
  // Small Artists shows an artist's best work, so those artists stay off the like-range shelves.
  // The like-range shelves, Buried Gems, Lost Gems and Overlooked Gems draw from every work in their like range, one artist at a time.
  const bests = [...bestByArtist.values()];
  shelfPools.buried = tweets.filter((it) => it.v < BURIED_MAX && !it.q);
  shelfPools.small = bests.filter(
    (it) => it.v >= BURIED_MAX && (artistStats.get(it._al).followers ?? Infinity) < SMALL_FOLLOWERS
  );
  const small = new Set(shelfPools.small.map((it) => it._al));
  for (const [k, [min, max]] of Object.entries(SHELF_LIKE_RANGES)) {
    shelfPools[k] = tweets.filter((it) => it.v >= min && it.v < max && !small.has(it._al));
  }

  for (const name of Object.keys(RANDOM_SHELVES)) {
    if (adminView || !Object.hasOwn(GEM_FILTERS, name)) shuffleShelf(name, shelfSeeds[name]);
  }
  shuffleShelf("small");
  // The gallery's first works when ordered by Recently added and by Newest posted, videos included.
  // Newest Posted Works is switched off for now, with its section in index.html: it mostly repeated Recently Added.
  shelves.added = items.slice().sort(byAdded).slice(0, LATEST_SHELF_SIZE);
  // shelves.newest = items.slice().sort(byNewest).slice(0, LATEST_SHELF_SIZE);

  renderShelf("fame");
  renderShelf("added");
  // renderShelf("newest");
}

// Lost Gems: each artist's works far under the median of that artist's other works (two works at least).
function lostGems(tweets) {
  const byArtist = new Map();
  for (const it of tweets) {
    let group = byArtist.get(it._al);
    if (!group) byArtist.set(it._al, (group = []));
    group.push(it);
  }
  const median = (vals) => {
    const mid = vals.length >> 1;
    return vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
  };
  const out = [];
  for (const group of byArtist.values()) {
    if (group.length < 2) continue;
    const vals = group.map((it) => it.v).sort((a, b) => a - b);
    for (const it of group) {
      const others = vals.slice();
      others.splice(others.indexOf(it.v), 1);
      const usual = median(others);
      if (usual >= LOST_MIN_USUAL && it.v < usual * LOST_RATIO) out.push(it);
    }
  }
  return out;
}

// One artist max: pick artists with the seed, then one of that artist's works in the pool, in shuffled order.
function drawOnePerArtist(name, seed) {
  shelfSeeds[name] = seed;
  const byArtist = new Map();
  for (const it of shelfPools[name]) {
    let group = byArtist.get(it._al);
    if (!group) byArtist.set(it._al, (group = []));
    group.push(it);
  }
  shelves[name] = [...byArtist.entries()]
    .map(([key, group]) => ({ key, rank: artistRank(key, seed), group }))
    .sort((a, b) => a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .slice(0, RANDOM_SHELVES[name])
    .map(({ group }) => group.reduce((best, it) => (!best || randomRank(it, seed) < randomRank(best, seed) ? it : best), null))
    .sort((a, b) => randomRank(a, seed) - randomRank(b, seed) || (a.f < b.f ? -1 : 1));
}

function drawShelf(name, seed = newSeed()) {
  if (name === "pick") {
    pickSeed = seed;
    drawPicks();
  } else if (Object.hasOwn(RANDOM_SHELVES, name)) drawOnePerArtist(name, seed);
  else shelves[name] = seededShuffle(shelfPools[name], seed).slice(0, SHELF_SIZE);
}

function shuffleShelf(name, seed) {
  drawShelf(name, seed);
  renderShelf(name);
}

// A shelf's Shuffle button.
function dealShelf(name) {
  const track = $(`#${name}-track`);
  if (dealing.has(track)) return;
  if (reduceMotion.matches) return shuffleShelf(name);
  drawShelf(name);
  burstRow(track, picturesReady(shelves[name].slice(0, 10)), () => renderShelf(name));
}

function drawPicks() {
  shelves.pick = picks
    .map((f) => itemByFile.get(f))
    .filter(Boolean)
    .sort((a, b) => randomRank(a, pickSeed) - randomRank(b, pickSeed) || (a.f < b.f ? -1 : 1))
    .slice(0, RANDOM_SHELF_SIZE);
}

export function renderPickShelf(keepScroll) {
  if (!homeBuilt) return; // a heart changed on another page: Home reads the picks when it opens
  drawPicks();
  $("#my-pick").hidden = !shelves.pick.length && !picksEditable;
  renderShelf("pick", keepScroll);
}

function renderShelf(name, keepScroll) {
  const track = $(`#${name}-track`);
  const list = shelves[name];
  let scroll = 0;
  if (track.childElementCount) { // a first fill has nothing to scroll back, and skips the layouts this costs
    scroll = track.scrollLeft;
    track.replaceChildren();
    // A glide still running would carry the new cards off the start; only dropping the track's box ends it.
    track.style.display = "none";
    void track.offsetWidth;
    track.style.display = "";
    track.scrollTo({ left: 0, behavior: "instant" });
  }
  if (!list.length) {
    const p = document.createElement("p");
    p.className = "shelf-empty";
    p.textContent =
      name === "pick"
        ? "Tap ♥ on any work to pick it"
        : name === "small"
          ? "Follower counts haven't been fetched yet. Run tools/fetch_followers.py and rebuild."
          : "Like counts haven't been fetched yet. Run tools/fetch_likes.py and rebuild.";
    track.append(p);
  }
  list.forEach((it, i) => {
    const card = document.createElement("div");
    card.className = "shelf-card";
    const hit = makeHit(() => openViewer(i, list, hit));
    hit.href = workHref(it);
    hit._item = it;
    hit.setAttribute("aria-label", cardLabel(it));
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.src = thumbUrl(it);
    hit.append(img);
    setClip(img, it);
    if (name === "fame" || name === "month" || name === "week") {
      const rank = document.createElement("span");
      rank.className = name === "fame" || i < 3 ? "rank rank-top" : "rank";
      rank.textContent = "#" + (i + 1);
      hit.append(rank);
    } else if (clipBadge(it)) {
      const badges = document.createElement("span");
      badges.className = "badges";
      badges.append(clipBadge(it));
      hit.append(badges);
    }
    const meta = document.createElement("span");
    meta.className = "card-meta";
    const handle = document.createElement("span");
    handle.className = "card-handle";
    handle.textContent = "@" + it.a;
    const likes = document.createElement("span");
    likes.className = "card-likes";
    likes.textContent = it.v != null ? "♥ " + fmtLikes(it.v) : "";
    meta.append(handle, likes);
    hit.append(meta);
    if (name !== "pick" && name !== "added") tweetLists.add(list); // the others hold one card per tweet
    const pickEl = makePick();
    // const hmark = makeHMark(); // H marks
    card.append(hit, pickEl); // H marks: , hmark
    setPick(pickEl, it);
    // setHMark(hmark, it); // H marks
    setArtistLink(card, it);
    track.append(card);
  });
  if (keepScroll) track.scrollLeft = scroll;
  updateShelfButtons(track);
}

// The arrows of every shelf that changed update together before the next paint: all are measured first, since a
// change between two measurements would lay the page out again.
const shelvesToUpdate = new Set();
function updateShelfButtons(track) {
  if (!shelvesToUpdate.size) {
    requestAnimationFrame(() => {
      const ends = [...shelvesToUpdate].map((t) => [t, t.scrollLeft <= 2, t.scrollLeft + t.clientWidth >= t.scrollWidth - 2]);
      shelvesToUpdate.clear();
      for (const [t, atStart, atEnd] of ends) {
        const [prev, next] = t.closest(".shelf").querySelectorAll(".shelf-btn");
        prev.disabled = atStart;
        next.disabled = atEnd;
      }
    });
  }
  shelvesToUpdate.add(track);
}

$("#fame-link").addEventListener("click", (e) => {
  e.preventDefault();
  showGallery({ sort: "liked", q: "", artist: "", likes: "", date: "", followers: "", kind: "" });
});
for (const [id, sort] of [
  ["#added-link", "added"],
  // ["#newest-link", "newest"],
]) {
  $(id).addEventListener("click", (e) => {
    e.preventDefault();
    showGallery({ sort, q: "", artist: "", likes: "", date: "", followers: "", kind: "", page: 1 });
  });
}
for (const [id, date] of [
  ["#week-link", "7d"],
  ["#month-link", "30d"],
]) {
  $(id).addEventListener("click", (e) => {
    e.preventDefault();
    showGallery({ date, sort: "liked", q: "", artist: "", likes: "", followers: "", kind: "", page: 1 });
  });
}
$("#pick-link").addEventListener("click", (e) => {
  e.preventDefault();
  showGallery({ kind: "pick", q: "", artist: "", likes: "", date: "", followers: "" });
});
for (const [id, likes] of [
  ["#famous-link", "20k"],
  ["#popular-link", "10k"],
  ["#big-link", "5k"],
  ["#gems-link", "2k"],
  ["#hidden-link", "200"],
  ["#buried-link", "0"],
  ["#lostgems-link", "lostgems"],
  ["#overlooked-link", "overlooked"],
]) {
  $(id).addEventListener("click", (e) => {
    e.preventDefault();
    setGallerySeed(newSeed());
    showGallery({ likes, date: "", q: "", artist: "", followers: "", kind: "", sort: "shuffle", page: 1 });
  });
}
// Every work by the Small Artists shelf's artists (under 2K followers), strongest first.
$("#small-link").addEventListener("click", (e) => {
  e.preventDefault();
  showGallery({ followers: "0", likes: "", date: "", sort: "liked", q: "", artist: "", kind: "", page: 1 });
});

for (const shelf of document.querySelectorAll(".shelf")) {
  const track = shelf.querySelector(".shelf-track");
  track.addEventListener("scroll", () => updateShelfButtons(track), { passive: true });
  for (const btn of shelf.querySelectorAll(".shelf-btn")) {
    btn.addEventListener("click", () => track.scrollBy({ left: Number(btn.dataset.scroll) * track.clientWidth * 0.85 }));
  }
  const shuffle = shelf.querySelector(".shelf-shuffle");
  if (shuffle) shuffle.addEventListener("click", () => dealShelf(shuffle.dataset.shuffle));
  new ResizeObserver(() => updateShelfButtons(track)).observe(track);
}

// Each shelf's cards ease in the first time it scrolls into view.
function easeShelvesIn() {
  if (reduceMotion.matches) return;
  const seen = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target: track } of entries) {
      if (!isIntersecting) continue;
      seen.unobserve(track);
      track.classList.remove("waiting");
      [...track.children].slice(0, 10).forEach((card, i) => card.animate(
        { opacity: [0, 1], transform: ["translateY(36px) scale(0.96)", "none"] },
        { duration: 620, delay: i * 65, easing: DEAL_EASE, fill: "backwards" },
      ));
    }
  }, { threshold: 0.25 });
  for (const track of document.querySelectorAll("#view-home .shelf-track")) {
    track.classList.add("waiting");
    seen.observe(track);
  }
}

// ---------- Home: the drifting wall ----------
// Two rows of the owner's favorites behind the title, one per artist in each, drawn afresh on every load: only works posted
// from WALL_FROM on or listed in WALL_OLDER, and never one kept from visitors, so the owner's own view hangs nothing they
// can't see.
const WALL_FROM = "2026-09-22";
const WALL_OLDER = new Set([ // the older favorites the owner chose for the wall
  "grizz056-1766771258178613565-01.png",
  "Cruxlake-2021158609170678128-01.jpg",
  "danbingkelp-1745818185381879951-01.jpg",
  "pottah__harry-1746054957164564858-01.jpg",
  "chii_foo-1495283273706409989-02.jpg",
  "chii_foo-1515528556146991104-01.jpg",
  "UnderTheSea_5-1915375235601490240-01.jpg",
  "flameeekernel-1587732973331382274-01.jpg",
  "QiQi_Miau-1627515696073650176-01.jpg",
  "forgetmenot_hd-1533156649451819009-01.jpg",
]);
const WALL_ROW_MAX = 40;
const WALL_ROW_MIN = 12; // a short row repeats its works to stay wider than the screen
export const homeWall = $("#home-wall");

// The wall repeats works that the Gallery's My Favorite lists, so it takes clicks but no focus, which would scroll its rows.
homeWall.addEventListener("mousedown", (e) => e.preventDefault());

function buildHomeWall() {
  const byArtist = [new Map(), new Map()]; // one per row
  for (const it of seededShuffle(picks.map((f) => itemByFile.get(f)).filter(Boolean), newSeed())) {
    if (it.z || it.j || (postedDay(it) < WALL_FROM && !WALL_OLDER.has(it.f))) continue;
    const open = byArtist.filter((row) => row.size < WALL_ROW_MAX && !row.has(it._al));
    open.sort((a, b) => a.size - b.size)[0]?.set(it._al, it); // the shorter row first
  }
  const rows = byArtist.map((row) => [...row.values()]);
  homeWall.classList.toggle("empty", !rows[1].length);
  if (!rows[1].length) return;
  const list = rows.flat(); // the viewer steps along the top row, then the bottom one
  tweetLists.add(list);
  homeWall.replaceChildren(...rows.map((own) => {
    const row = document.createElement("div");
    row.className = "home-wall-row";
    const set = Array.from({ length: Math.ceil(WALL_ROW_MIN / own.length) }, () => own).flat();
    row.style.setProperty("--works", set.length); // the drift keeps its pace however many works hang
    // Three copies: the row drifts by one of them and starts over unseen.
    row.append(...[...set, ...set, ...set].map((it) => {
      const a = document.createElement("a");
      a.className = "home-wall-work";
      a.href = workHref(it);
      a.tabIndex = -1;
      a._item = it;
      openOnClick(a, () => openViewer(list.indexOf(it), list, a));
      const img = document.createElement("img");
      img.alt = "";
      img.width = it.w;
      img.height = it.h;
      img.decoding = "async";
      img.style.aspectRatio = `${it.w} / ${it.h}`; // holds its place in the row before it loads
      img.dataset.src = thumbUrl(it);
      a.append(img);
      return a;
    }));
    return row;
  }));
  // A picture loads shortly before it drifts into view. The wall fades in as one, once those on screen are ready to
  // paint; a picture that fails holds nothing up.
  const near = new IntersectionObserver((entries) => {
    const onScreen = [];
    for (const { target: img, isIntersecting, boundingClientRect: box } of entries) {
      if (!isIntersecting) continue;
      near.unobserve(img);
      const shown = box.right > 0 && box.left < innerWidth;
      if (shown) onScreen.push(img);
      img.fetchPriority = shown ? "high" : "low";
      img.src = img.dataset.src;
    }
    if (!onScreen.length || homeWall.classList.contains("ready")) return;
    Promise.allSettled(onScreen.map((img) => img.decode())).then(() => {
      homeWall.classList.add("ready");
      for (const a of homeWall.querySelectorAll(".home-wall-work")) setClip(a.firstChild, a._item);
    });
  }, { root: homeWall, rootMargin: "0px 300px" });
  for (const img of homeWall.querySelectorAll("img")) near.observe(img);
}
new IntersectionObserver(([e]) => homeWall.classList.toggle("still", !e.isIntersecting)).observe(homeWall);
