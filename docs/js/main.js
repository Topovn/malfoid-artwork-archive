// Starts the site: loads the works, builds the pages and opens the one the address names.
import {
  adminView, artistStats, byPage, dataUrl, DEFAULT_VIEW, el, formerHandles, fullWork, GEM_FILTERS, hiddenViews, isSafeUrl,
  isVideo, itemByFile, items, localFiles, pieceOf, PRE_REDTENERI, setAvatarKeys, setHiddenViews, setItems,
  setManifestTotals, setReleaseBase, state, tweetLead, tweetPages, wholes,
} from "./state.js?v=20270101-50";
import "./cards.js?v=20270101-50";
import "./home.js?v=20270101-50";
import "./ui.js?v=20270101-50";
import { pickCovers } from "./artists.js?v=20270101-50";
import {
  buildDateOptions, galleryCards, grid, pageStart, perPage, renderPage,
} from "./gallery.js?v=20270101-50";
import { shuffleGrid, shuffleList } from "./shuffle.js?v=20270101-50";
import "./home-activity.js?v=20270101-50";
import { dayList, daySlot } from "./onthisday.js?v=20270101-50";
import { loadEarly, timelineCard, tlView } from "./timeline.js?v=20270101-50";
import { loadLocalMedia, loadSettings, setupAdminToggle, TAGS } from "./owner.js?v=20270101-50";
import { buildPage, readUrl, renderHero, setWorksReady, showView, syncControls, writeUrl } from "./views.js?v=20270101-50";
import { openInSlot, slotOf } from "./viewer.js?v=20270101-50";
import { openHeatmap } from "./heatmap.js?v=20270101-50";
import { openQuote } from "./quotes.js?v=20270101-50";
import { needTags } from "./tags.js?v=20270101-50";
import { loadPicks } from "./favorites.js?v=20270101-50";
import { needTexts } from "./texts.js?v=20270101-50";
import "./viewer-touch.js?v=20270101-50";
import "./dates.js?v=20270101-50";
import { loadMuseum } from "./museum.js?v=20270101-50";
import "./emotes.js?v=20270101-50";
import "./vocaloid.js?v=20270101-50";
import "./suggest.js?v=20270101-50";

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
    openQuote(); // the line is settled by now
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
  setItems(data.items.map(fullWork).filter((it) => (localFiles ? localFiles.has(it.f) : !it.j)));
  const t = data.totals;
  // The site's numbers count the main folder's works only: when all of them are shown, the manifest's totals stand
  // (an H folder work that is also in the main folder doesn't change them); otherwise count the works shown.
  const mainCount = data.items.reduce((n, it) => n + (it.j ? 0 : 1), 0);
  const allHere = items.reduce((n, it) => n + (it.j ? 0 : 1), 0) === mainCount;
  if (allHere && t && Number.isInteger(t.works) && Number.isInteger(t.artists)) setManifestTotals(t);
  for (const it of items) {
    itemByFile.set(it.f, it);
    it._post = it.th || it.t; // the tweet, or the first one of a comic posted over several (tools/comic_threads.py)
    if (!it._post) continue;
    if (!tweetPages.has(it._post)) tweetPages.set(it._post, []);
    tweetPages.get(it._post).push(it);
  }
  for (const pages of tweetPages.values()) pages.sort(byPage);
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
    // Total likes: images from one post share its count, a thread's being its first tweet's, so each post is counted once.
    const { v } = tweetLead(it);
    if (v != null && it._post && !stats.likedTweets.has(it._post)) {
      stats.likedTweets.add(it._post);
      stats.likes += v;
    }
  }
  pickCovers();

  renderHero(data);
  if (state.view === "gallery") {
    needTexts();
    const tagsReady = needTags();
    if (state.tags.length || state.notTags.length) await tagsReady; // a linked tag search, rather than every work first
  }

  setWorksReady();
  showView();
  // Rewrite the address with the settled state: a clamped page, a generated Shuffle seed, dropped junk params.
  writeUrl();

  if (workParam) {
    // A link to a work with no list of its own page behind it steps through the Gallery's.
    if (!["shuffle", "onthisday", "timeline", "hall-of-fame", "heatmap"].includes(state.view)) buildPage("gallery");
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
