// The Gallery: filtering, ordering and paging the works.
import {
  $, artistStats, asCard, booruArtistUrl, el, foldSearch, FOLLOWER_RANGES, formerHandles, GEM_FILTERS, gemTweets,
  items, LIKE_RANGES, newSeed, numberFmt, ofKind, pieceOf, plural, PRE_REDTENERI, profileUrl, readPerPage,
  resolveHandle, ROLLING_RANGES, savePerPage, state, totalArtists, totalWorks, workOrder,
} from "./state.js?v=20270102-09";
import { makeVirtualGrid } from "./cards.js?v=20270102-09";
import { reduceMotion, renderPager, scaled, sizeSlider } from "./ui.js?v=20270102-09";
import { needGems } from "./home.js?v=20270102-09";
import { linkView, showView, syncControls, writeUrl } from "./views.js?v=20270102-09";
import { FLY_EASE, openViewer } from "./viewer.js?v=20270102-09";
import { renderQuote } from "./quotes.js?v=20270102-09";
import { openTagMenu, renderTagFilters, tagByName } from "./tags.js?v=20270102-09";
import { searchTexts } from "./texts.js?v=20270102-09";
import { DAY, keyIso, keyMs, postedDay, postedMonths, shiftMonth } from "./dates.js?v=20270102-09";
import { addSearchTags, attachSuggest, gallerySuggestions, typedFilters } from "./suggest.js?v=20270102-09";

const VOCALOID_ARTIST = "topovn"; // whose covers the Vocaloid page shows
const MIC_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path transform="rotate(45 12 12)" d="M7.2 9.2a5.6 5.6 0 1 1 9.6 0zM7.4 10.8h9.2l-.5 2.4H7.9zM8.4 14.8h7.2L14.2 25a1 1 0 0 1-1 .9h-2.4a1 1 0 0 1-1-.9z"/></svg>';

const REDTENERI_FIRST = Date.parse("2026-09-22T14:03:30Z"); // the moment of REDTENERI's first post
export let filtered = [];
export let galleryCards = []; // `filtered` as the grid shows it, the pieces of a split picture on one card
export let pageStart = 0; // index in `galleryCards` of the first work on the current gallery page
export let lastFilterKey = null;
export let perPage = readPerPage("perPage");
// Whether the last filtering showed one artist's comics; null takes the next state as it is (see applyFilters).
let comicArtistBefore = null;
export const setComicArtistBefore = (v) => (comicArtistBefore = v);
let sortBeforeComicArtist = null; // the order the switch to file-name order replaced, put back when it ends
export const setSortBeforeComicArtist = (v) => (sortBeforeComicArtist = v);
// Random orders: fresh on each load and each time Random is picked, steady while paging or filtering.
let gallerySeed = newSeed();
export const setGallerySeed = (v) => (gallerySeed = v);

function textHasWords(text, words) {
  return !!text && words.length > 0 && words.every((w) => text.includes(w));
}

export function applyFilters() {
  // "@handle" words name the artist, and the rest is searched within their works: "daily @someone".
  const typedWords = foldSearch(state.q).split(/\s+/).filter(Boolean);
  const handles = typedWords.filter((w) => w.startsWith("@")).map((w) => w.slice(1)).filter(Boolean);
  const q = typedWords.filter((w) => !w.startsWith("@")).join(" ");
  const qLoose = q.replace(/[_.\s]/g, "");
  // Post text matches when it holds every word of the search, in any order.
  const words = q.split(/\s+/).filter(Boolean);
  // "@handle" matches that artist exactly when it exists, otherwise any handle starting with it. An exact former
  // handle finds the whole artist, including works saved under the new handle.
  const knownHandle = (h) => artistStats.has(h) || formerHandles.has(h);
  const byHandle = (it) =>
    handles.some((h) => (knownHandle(h) ? it._al === resolveHandle(h) : it._al.startsWith(h) || it._ao.startsWith(h)));
  // Old links may name an artist by a handle they have since changed.
  const artist = resolveHandle(state.artist.toLowerCase());
  const artistNamed = !!artist || handles.length > 0; // the other words then skip handles, which would match every work
  const [minLikes, maxLikes] = LIKE_RANGES[state.likes] || [];
  const [minFollowers, maxFollowers] = FOLLOWER_RANGES[state.followers] || [];
  const [fromDay, toDay] = dateRange(state.date) || [];
  // Until data/tags.json arrives no tag is known; loadTags filters again once it does.
  const withTags = state.tags.map((t) => tagByName.get(t)?.id).filter((id) => id != null);
  const withoutTags = state.notTags.map((t) => tagByName.get(t)?.id).filter((id) => id != null);
  const hiddenArtists = new Set(state.notArtists.map(resolveHandle));
  if (Object.hasOwn(GEM_FILTERS, state.likes)) needGems();

  const out = items.filter((it) => {
    if (artist && it._al !== artist) return false;
    if (hiddenArtists.has(it._al)) return false;
    const likes = it.v ?? (it.e || undefined); // a lost tweet's hidden 0 means unknown, so it fits no range
    if (Object.hasOwn(GEM_FILTERS, state.likes)) {
      if (!gemTweets[state.likes].has(it._post)) return false;
    } else if (state.likes && (likes == null || likes < minLikes || likes >= maxLikes)) return false;
    if (state.date === PRE_REDTENERI && !(it.p < REDTENERI_FIRST)) return false;
    if (fromDay) {
      const day = postedDay(it);
      if (!day || day < fromDay || day >= toDay) return false;
    }
    if (state.followers) {
      const f = artistStats.get(it._al)?.followers;
      if (f == null || f < minFollowers || f >= maxFollowers) return false;
    }
    if (state.rating && (state.rating === "none" ? !!it.r : it.r !== state.rating)) return false;
    if (!ofKind(it, state.kind)) return false;
    if (withTags.length && !(it._g && withTags.every((id) => it._g.has(id)))) return false;
    if (it._g && withoutTags.some((id) => it._g.has(id))) return false;
    if (handles.length && !byHandle(it)) return false;
    if (q) {
      return (
        (!artistNamed &&
          (it._al.includes(q) ||
            it._ao.includes(q) ||
            (qLoose && (it._an.includes(qLoose) || it._aon.includes(qLoose))))) ||
        (it.t && it.t.includes(q)) ||
        (it.n && it.n.toLowerCase().includes(q)) ||
        textHasWords(searchTexts.get(it.t), words)
      );
    }
    return true;
  });

  // One artist's comics switch to file-name order when they come up, so the pages read in sequence,
  // and the previous order comes back when they go. An order the visitor picks in between stays.
  const comicArtist = state.kind === "comic" && (!!artist || (handles.length === 1 && knownHandle(handles[0])));
  if (comicArtist && comicArtistBefore === false && state.sort !== "name") {
    sortBeforeComicArtist = state.sort;
    state.sort = el.sort.value = "name";
  } else if (!comicArtist && comicArtistBefore && sortBeforeComicArtist) {
    if (state.sort === "name") state.sort = el.sort.value = sortBeforeComicArtist;
    sortBeforeComicArtist = null;
  } else if (comicArtist && state.sort !== "name") {
    sortBeforeComicArtist = null;
  }
  comicArtistBefore = comicArtist;

  const recent = state.sort === "liked" && Object.hasOwn(ROLLING_RANGES, state.date);
  out.sort(workOrder(recent ? "likedRecent" : state.sort, gallerySeed));
  filtered = out;
  const matched = new Set(out.map((it) => it.f));
  galleryCards = out.filter((it) => !matched.has(pieceOf.get(it.f))).map(asCard);

  // Any change to what is shown, or its order, starts again from page 1.
  const key = [state.q, state.artist, state.likes, state.date, state.followers, state.rating, state.kind, state.tags.join(" "), state.notTags.join(" "), state.notArtists.join(" "), state.sort, state.sort === "shuffle" ? gallerySeed : 0].join("\u0000");
  if (lastFilterKey !== null && key !== lastFilterKey) state.page = 1;
  lastFilterKey = key;

  const total = numberFmt.format(totalWorks());
  const artistsShown = new Set(out.map((it) => it._al)).size;
  el.count.textContent =
    out.length === items.length
      ? `${total} works · ${numberFmt.format(totalArtists())} artists`
      : state.artist
        ? `${numberFmt.format(out.length)} of ${total} works` // the artist chip already names the one artist
        : `${numberFmt.format(out.length)} of ${total} works · ${plural(artistsShown, "artist", "artists")}`;
  el.empty.hidden = out.length > 0;

  renderChips();
  renderTagFilters();
  renderPage();
}

// Shows the current page of `galleryCards` in the grid, after clamping the page number to what exists.
export function renderPage() {
  const pages = Math.max(1, Math.ceil(galleryCards.length / perPage));
  state.page = Math.min(Math.max(1, state.page), pages);
  pageStart = (state.page - 1) * perPage;
  grid.setData(galleryCards.slice(pageStart, pageStart + perPage));
  renderPager(pages);
}

function goToPage(page) {
  state.page = page;
  renderPage();
  writeUrl(undefined, true);
  scrollToResults(el.count);
}

// Back to the top of the results, just below the sticky top bar.
export function scrollToResults(countLine) {
  // Measured as the shrunk bar, which is what will sit over the results once scrolled.
  const topbar = document.querySelector(".topbar");
  const border = topbar.offsetHeight - topbar.firstElementChild.offsetHeight;
  const bar = scaled(parseFloat(getComputedStyle(topbar).getPropertyValue("--bar-h")) * 16) + border;
  window.scrollTo({ top: countLine.getBoundingClientRect().top + window.scrollY - bar - scaled(16) });
}

// Danbooru's cardboard-box logo, drawn in one color.
const DANBOORU_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" stroke="currentColor" stroke-width="1.4"'
  + ' stroke-linejoin="round"><path fill="none" d="M1.5 14.5V4.25L4.25 1.5H14.5v10.25l-2.75 2.75z"/>'
  + '<path fill="none" d="M1.5 4.5h10v10M14.5 1.5l-3 3"/></svg>';

// The follower range shows as a plain label (changed from the Followers select); the artist chip can be cleared.
function renderChips() {
  el.activeArtist.replaceChildren();
  if (state.followers) {
    const chip = document.createElement("span");
    chip.className = "chip chip-label";
    chip.textContent = `${el.followers.selectedOptions[0].textContent} followers`;
    el.activeArtist.append(chip);
  }
  if (state.artist) {
    const stats = artistStats.get(resolveHandle(state.artist.toLowerCase()));
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = "@" + (stats ? stats.handle : state.artist);
    const x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Show all artists");
    x.textContent = "✕";
    x.addEventListener("click", () => setArtist(""));
    chip.append(x);
    el.activeArtist.append(chip);
    // The X profile while the account exists, and the artist's Danbooru tag when they have one.
    const link = (href, label, html) => {
      const a = document.createElement("a");
      a.className = "chip-profile";
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.setAttribute("aria-label", label);
      a.innerHTML = html;
      el.activeArtist.append(a);
    };
    if (!stats?.gone) link(profileUrl({ a: stats ? stats.handle : state.artist }), "Twitter profile", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.953 4.57a10 10 0 01-2.825.775 4.958 4.958 0 002.163-2.723c-.951.555-2.005.959-3.127 1.184a4.92 4.92 0 00-8.384 4.482C7.69 8.095 4.067 6.13 1.64 3.162a4.822 4.822 0 00-.666 2.475c0 1.71.87 3.213 2.188 4.096a4.904 4.904 0 01-2.228-.616v.06a4.923 4.923 0 003.946 4.827 4.996 4.996 0 01-2.212.085 4.936 4.936 0 004.604 3.417 9.867 9.867 0 01-6.102 2.105c-.39 0-.779-.023-1.17-.067a13.995 13.995 0 007.557 2.209c9.053 0 13.998-7.496 13.998-13.985 0-.21 0-.42-.015-.63A9.935 9.935 0 0024 4.59z"/></svg>Profile ↗');
    if (stats?.handle.toLowerCase() === VOCALOID_ARTIST) {
      const a = document.createElement("a");
      a.className = "chip-profile";
      a.href = "#vocaloid";
      a.dataset.view = "vocaloid";
      a.innerHTML = MIC_ICON + "Vocaloid ↗";
      linkView(a);
      el.activeArtist.append(a);
    }
    if (stats?.booru) link(booruArtistUrl(stats.booru), "Danbooru artist tag", DANBOORU_ICON + "Danbooru ↗");
  }
  el.activeArtist.hidden = !el.activeArtist.children.length;
  renderQuote();
}

// Picking an artist clears the search box, except for the words in `q`.
function setArtist(handle, q = "") {
  state.artist = handle;
  if (handle) state.notArtists = state.notArtists.filter((h) => resolveHandle(h) !== resolveHandle(handle.toLowerCase()));
  if (handle) state.q = q;
  syncControls();
  applyFilters();
  writeUrl(undefined, true);
}

// Filters "Clear all" removes: all but the category tabs, the order and the page size. It shows once there are two.
export function activeFilterCount() {
  const set = [state.q.trim(), state.artist, state.likes, state.date, state.followers, state.rating].filter(Boolean);
  return set.length + state.tags.length + state.notTags.length + state.notArtists.length;
}

// On phones the type buttons scroll sideways; this brings the chosen one into view.
export function showKind() {
  const b = el.kind.querySelector('[aria-checked="true"]');
  el.kind.scrollTo({ left: b.offsetLeft - (el.kind.clientWidth - b.offsetWidth) / 2 });
}

export function clearFilters() {
  clearTimeout(searchTimer);
  Object.assign(state, { q: "", artist: "", likes: "", date: "", followers: "", rating: "", tags: [], notTags: [], notArtists: [] });
  syncControls();
  applyFilters();
  writeUrl(undefined, true); // one history step, so Back brings them all back
  el.q.focus();
}

export function showGallery(changes) {
  Object.assign(state, changes);
  state.view = "gallery";
  syncControls();
  if (!showView()) applyFilters(); // a gallery opening for the first time is already filtered
  writeUrl(undefined, true);
  window.scrollTo({ top: 0 });
}

// Whether a click on an open dialog landed on the page behind it.
function isOutside(dialog, { clientX: x, clientY: y }) {
  const r = dialog.getBoundingClientRect();
  return x < r.left || x > r.right || y < r.top || y > r.bottom;
}
const gallerySize = sizeSlider($("#gallery-size"), "gallerySize", () => grid.relayout());

// The gallery grid holds one page; the viewer steps through every filtered work, across pages.
export const grid = makeVirtualGrid({
  container: el.grid,
  isActive: () => state.view === "gallery",
  onOpen: (i, list, btn) => openViewer(pageStart + i, galleryCards, btn),
  sizeSlider: gallerySize,
});
const monthName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
// Phones show "Nov 2026", so a picked month fits the Posted select in its one-row filters (the 640px breakpoint in css/base.css).
const monthShort = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const phoneFilters = window.matchMedia("(max-width: 640px)");
// A "Posted" range as [first day, day after]: a rolling range from ROLLING_RANGES, or "YYYY-MM" a calendar month.
export function dateRange(name) {
  if (Object.hasOwn(ROLLING_RANGES, name)) {
    const [newest, oldest] = ROLLING_RANGES[name];
    const today = keyMs(keyIso(Date.now()));
    return [keyIso(today - (oldest - 1) * DAY), keyIso(today - (newest - 2) * DAY)];
  }
  if (/^\d{4}-\d{2}$/.test(name)) return [`${name}-01`, `${shiftMonth(name, 1)}-01`];
  return null;
}
export function buildDateOptions() {
  // After All time, Last 7 days and Last 30 days, the months newest first.
  el.date.append(...postedMonths().reverse().map((m) => new Option("", m)));
  nameDateMonths();
  phoneFilters.addEventListener("change", nameDateMonths);
}
function nameDateMonths() {
  const format = phoneFilters.matches ? monthShort : monthName;
  for (const o of el.date.options) {
    if (/^\d{4}-\d{2}$/.test(o.value)) o.text = format.format(new Date(keyMs(`${o.value}-01`)));
  }
}

export let searchTimer = 0;
el.q.addEventListener("input", () => {
  clearTimeout(searchTimer);
  // The picked artist stays while other words are typed; typing an "@handle" replaces them, chip included.
  if (state.artist && /(^|\s)@\S/.test(foldSearch(el.q.value))) {
    state.artist = "";
    applyFilters();
    writeUrl(undefined, true); // same history step as dismissing the chip with ✕
  }
  searchTimer = setTimeout(() => {
    state.q = el.q.value.trim().startsWith("-") ? "" : el.q.value; // "-tag" is only ever a tag to hide
    applyFilters();
    writeUrl();
  }, 120);
});

attachSuggest(el.q, el.qSuggest, gallerySuggestions, (s) => {
  clearTimeout(searchTimer);
  if (s.tag) addSearchTags([[s.tag.name, s.not]]);
  else if (s.hideArtist) addSearchTags([], [s.hideArtist.key]);
  else setArtist(s.handle, s.rest);
}, (text) => {
  // Enter on whole tag names, "@handle" or "-@handle" moves them into the filters.
  const typed = typedFilters(text);
  if (!typed) return false;
  addSearchTags(typed.tags, typed.hides, typed.artist);
  el.q.blur(); // closes the suggestions, and the box stays ready for the next search
  el.q.focus();
  return true;
});

el.likes.addEventListener("change", () => {
  state.likes = el.likes.value;
  applyFilters();
  writeUrl(undefined, true);
});
el.followers.addEventListener("change", () => {
  state.followers = el.followers.value;
  applyFilters();
  writeUrl(undefined, true);
});
el.rating.addEventListener("change", () => {
  state.rating = el.rating.value;
  applyFilters();
  writeUrl(undefined, true);
});
el.date.addEventListener("change", () => {
  state.date = el.date.value;
  applyFilters();
  writeUrl(undefined, true);
});
el.sort.addEventListener("change", () => {
  state.sort = el.sort.value;
  if (state.sort === "shuffle") gallerySeed = newSeed();
  syncControls();
  applyFilters();
  writeUrl(undefined, true);
});
el.perPage.addEventListener("change", () => {
  // Keep the first work of the current page in view under the new page size.
  const first = pageStart;
  perPage = Number(el.perPage.value);
  savePerPage("perPage", perPage);
  state.page = Math.floor(first / perPage) + 1;
  renderPage();
  writeUrl(undefined, true);
});
el.pager.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-page]");
  if (b && !b.disabled) goToPage(Number(b.dataset.page));
});
// The search form never submits anywhere; Enter just keeps the live filter.
$("#toolbar").addEventListener("submit", (e) => e.preventDefault());
// On phones the filters open as a panel over the page; wider screens show them in the toolbar.
const filters = $("#filters");
const closeFilters = () => filters.open && filters.close();
$("#filters-btn").addEventListener("click", () => {
  // It takes focus in its final place and slides in after: iOS scrolls the page to reach a focused panel still off screen.
  filters.showModal();
  filters.focus({ preventScroll: true }); // rather than the first dropdown
  if (!reduceMotion.matches) filters.animate({ transform: ["translateY(100%)", "none"] }, { duration: 220, easing: FLY_EASE });
});
$("#filters-done").addEventListener("click", closeFilters);
$("#filters-clear").addEventListener("click", clearFilters);
filters.addEventListener("click", (e) => e.target === filters && isOutside(filters, e) && closeFilters());
filters.addEventListener("close", () => openTagMenu(false));
window.addEventListener("popstate", closeFilters);
window.matchMedia("(min-width: 641px)").addEventListener("change", closeFilters);
el.kind.addEventListener("click", (e) => {
  const b = e.target.closest("button[role=radio]");
  if (!b) return;
  state.kind = b.dataset.kind;
  syncControls();
  showKind();
  applyFilters();
  writeUrl(undefined, true);
});
el.kind.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const btns = [...el.kind.querySelectorAll("button[role=radio]")];
  const i = btns.indexOf(document.activeElement);
  if (i < 0) return;
  const next = btns[(i + (e.key === "ArrowRight" ? 1 : btns.length - 1)) % btns.length];
  next.focus();
  next.click();
  e.preventDefault();
});
