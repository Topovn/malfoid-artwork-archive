// Starts the site: loads the works, builds the pages and opens the one the address names.
import {
  adminView, artistStats, byFile, dataUrl, DEFAULT_VIEW, el, formerHandles, GEM_FILTERS, hiddenViews, isSafeUrl,
  isVideo, itemByFile, items, localFiles, pieceOf, PRE_REDTENERI, setAvatarKeys, setHiddenViews, setItems,
  setManifestTotals, setReleaseBase, state, tweetPages, wholes,
} from "./state.js?v=20261231-21";
import "./cards.js?v=20261231-21";
import {
  buildGems, buildHomeWall, buildShelves, easeShelvesIn, homeTweets, renderPickShelf,
} from "./home.js?v=20261231-21";
import "./ui.js?v=20261231-21";
import { pickCovers } from "./artists.js?v=20261231-21";
import {
  applyFilters, buildDateOptions, galleryCards, grid, pageStart, perPage, renderPage,
} from "./gallery.js?v=20261231-21";
import { buildShuffleWeeks, renderShuffle, shuffleGrid, shuffleList } from "./shuffle.js?v=20261231-21";
import { buildTimeline } from "./home-activity.js?v=20261231-21";
import { dayList, daySlot, renderOnThisDay } from "./onthisday.js?v=20261231-21";
import { buildTimelineView, loadEarly, timelineCard, tlView } from "./timeline.js?v=20261231-21";
import { loadLocalMedia, loadSettings, setupAdminToggle, TAGS } from "./owner.js?v=20261231-21";
import { holdHall, readUrl, renderHero, showView, syncControls, writeUrl } from "./views.js?v=20261231-21";
import { openInSlot, slotOf } from "./viewer.js?v=20261231-21";
import { openHeatmap } from "./heatmap.js?v=20261231-21";
import "./quotes.js?v=20261231-21";
import { needTags } from "./tags.js?v=20261231-21";
import { loadPicks } from "./favorites.js?v=20261231-21";
import { needTexts } from "./texts.js?v=20261231-21";
import "./viewer-touch.js?v=20261231-21";
import "./dates.js?v=20261231-21";
import { loadMuseum } from "./museum.js?v=20261231-21";
import "./emotes.js?v=20261231-21";
import "./vocaloid.js?v=20261231-21";
import "./suggest.js?v=20261231-21";

async function boot() {
  buildDateOptions();
  const workParam = readUrl();
  syncControls();
  showView();

  let data;
  try {
    const [res] = await Promise.all([fetch(dataUrl("data/manifest.json")), loadPicks(), loadEarly(), ...TAGS.map((t) => t.load()), /* H marks: loadHMarks(), */ loadSettings(), loadLocalMedia()]);
    setupAdminToggle(res);
    if (!adminView) setHiddenViews([...hiddenViews, "heatmap"]); // in the admin view only for now
    if (hiddenViews.includes(state.view)) {
      state.view = DEFAULT_VIEW;
      showView();
    }
    if (holdHall()) showView();
    if (!adminView && Object.hasOwn(GEM_FILTERS, state.likes)) el.likes.value = state.likes = ""; // admin-only filters
    if (!adminView && state.date === PRE_REDTENERI) el.date.value = state.date = "";
    if (!res.ok) throw new Error(res.status + " " + res.statusText);
    data = await res.json();
  } catch (err) {
    el.heroMeta.textContent = "Couldn't load the archive index. Try reloading the page.";
    el.heroMeta.hidden = false; // the error shows on every page
    console.error(err);
    return;
  }

  // With a folder, the works found in it show, the private H folder's ("j") included; without one, all but those.
  setItems(data.items.filter((it) => (localFiles ? localFiles.has(it.f) : !it.j)));
  const t = data.totals;
  // The site's numbers count the main folder's works only: when all of them are shown, the manifest's totals stand
  // (an H folder work that is also in the main folder doesn't change them); otherwise count the works shown.
  const mainCount = data.items.reduce((n, it) => n + (it.j ? 0 : 1), 0);
  const allHere = items.reduce((n, it) => n + (it.j ? 0 : 1), 0) === mainCount;
  if (allHere && t && Number.isInteger(t.works) && Number.isInteger(t.artists)) setManifestTotals(t);
  for (const it of items) {
    itemByFile.set(it.f, it);
    if (!it.t) continue;
    if (!tweetPages.has(it.t)) tweetPages.set(it.t, []);
    tweetPages.get(it.t).push(it);
  }
  for (const pages of tweetPages.values()) pages.sort((a, b) => a.i - b.i || byFile(a, b));
  for (const it of items) {
    if (!it.ps?.every((f) => itemByFile.has(f))) continue;
    wholes.set(it.f, Object.assign(Object.create(it), { _whole: true, w: it.jw, h: it.jh }));
    for (const f of it.ps.slice(1)) pieceOf.set(f, it.f);
  }
  for (const tag of TAGS) tag.apply();
  if (data.releaseBase && isSafeUrl(data.releaseBase)) setReleaseBase(data.releaseBase);
  const followers = data.followers || {};
  const gone = new Set(Array.isArray(data.gone) ? data.gone : []);
  setAvatarKeys(new Set(Array.isArray(data.avatars) ? data.avatars : []));
  const booruTags = data.danbooru && typeof data.danbooru === "object" ? data.danbooru : {};
  for (const it of items) {
    it._al = it.a.toLowerCase();
    it._an = it._al.replace(/[_.]/g, ""); // lets "kuyou" find "__k_u_y_o_u__"
    it._ao = it.o ? it.o.toLowerCase() : ""; // the handle the file was saved under, if the artist renamed
    it._aon = it._ao.replace(/[_.]/g, "");
    // The file keeps the handle it was saved under; the site names it after the artist's current handle.
    it._fn = it.o && it.f.startsWith(it.o + "-") ? it.a + it.f.slice(it.o.length) : it.f;
    if (it._ao) formerHandles.set(it._ao, it._al);
    const s = artistStats.get(it._al);
    if (!s) {
      const fo = followers[it._al] ?? null;
      artistStats.set(it._al, { key: it._al, handle: it.a, count: 1, latest: it.d, cover: null, followers: fo, gone: gone.has(it._al), booru: booruTags[it._al] || "", formers: [], likes: 0, likedTweets: new Set(), hasVideo: false });
    }
    else {
      s.count++;
      if (it.d > s.latest) s.latest = it.d;
    }
    const stats = artistStats.get(it._al);
    if (isVideo(it)) stats.hasVideo = true;
    if (it._ao && !stats.formers.includes(it._ao)) stats.formers.push(it._ao);
    // Total likes: images from one tweet share its count, so each tweet is counted once.
    if (it.v != null && it.t && !stats.likedTweets.has(it.t)) {
      stats.likedTweets.add(it.t);
      stats.likes += it.v;
    }
  }
  pickCovers();

  renderHero(data);
  if (state.view === "gallery") {
    needTexts();
    const tagsReady = needTags();
    if (state.tags.length || state.notTags.length) await tagsReady; // a linked tag search, rather than every work first
  }

  const tweets = homeTweets();
  buildGems(tweets); // before the gallery filters: a link may open the Lost Gems or Overlooked Gems filter
  buildHomeWall();
  renderPickShelf();
  buildShelves(tweets);
  easeShelvesIn();
  // Home paints, and its pictures start loading, before the other pages are built.
  if (state.view === "home") await new Promise((done) => setTimeout(done));
  applyFilters();
  buildShuffleWeeks();
  renderShuffle();
  renderOnThisDay();
  buildTimeline();
  buildTimelineView();
  showView();
  // Rewrite the address with the settled state: a clamped page, a generated Shuffle seed, dropped junk params.
  writeUrl();

  if (workParam) {
    const list =
      state.view === "shuffle" ? shuffleList
        : state.view === "onthisday" ? dayList
          : state.view === "timeline" ? tlView.list
            : state.view === "hall-of-fame" ? await loadMuseum()
              : state.view === "heatmap" ? await openHeatmap()
                : galleryCards;
    const idx = slotOf(list, workParam);
    if (idx >= 0) {
      if (state.view === "gallery") {
        // Open on the page that holds the work.
        state.page = Math.floor(idx / perPage) + 1;
        renderPage();
        grid.scrollToIndex(idx - pageStart);
      }
      if (state.view === "shuffle") shuffleGrid.scrollToIndex(idx);
      if (state.view === "onthisday") {
        const { grid: g, local } = daySlot(idx);
        g.scrollToIndex(local);
      }
      if (state.view === "timeline") timelineCard(idx)?.scrollIntoView({ block: "center" });
      openInSlot(list, idx, list[idx].f === workParam ? list[idx] : itemByFile.get(workParam), false); // the work URL is already the current entry
    }
  }
}

boot();
