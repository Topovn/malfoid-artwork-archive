// The picture viewer: opening, closing, stepping and the details beside the picture.
import {
  $, artistStats, booruArtistUrl, CONFIG, el, fmtDate, fmtLikes, itemByFile, kindLabel, linkFor, localMedia,
  mediaUrl, numberFmt, pickSet, pieceOf, plural, profileUrl, RATING_NAMES, releaseBase, resolveHandle, state,
  thumbUrl, tweetLists, tweetPages, VIDEO_EXTS, wholes,
} from "./state.js?v=20270102-21";
import { workHref } from "./cards.js?v=20270102-21";
import { badge, onScreen, reduceMotion } from "./ui.js?v=20270102-21";
import {
  applyFilters, galleryCards, grid, pageStart, perPage, renderPage, showGallery,
} from "./gallery.js?v=20270102-21";
import { homeWall } from "./home.js?v=20270102-21";
import { shuffleGrid, shuffleList } from "./shuffle.js?v=20270102-21";
import { dayList, daySlot } from "./onthisday.js?v=20270102-21";
import { focusTimelineCard, tlView } from "./timeline.js?v=20270102-21";
import { TAGS } from "./owner.js?v=20270102-21";
import { syncControls, writeUrl } from "./views.js?v=20270102-21";
import { ownerPlaces } from "./heatmap.js?v=20270102-21";
import { needTags, tagGroups, tagList } from "./tags.js?v=20270102-21";
import { picksEditable, togglePick } from "./favorites.js?v=20270102-21";
import { needTexts, renderPostText } from "./texts.js?v=20270102-21";
import { resetGestures, setSuppressClick, slideStep, suppressClick, tapTimer } from "./viewer-touch.js?v=20270102-21";
import { museum, museumList, placeMuseumSpot } from "./museum.js?v=20270102-21";

const danbooruUrl = (it) => (Number.isInteger(it.b) && it.b > 0 ? `https://danbooru.donmai.us/posts/${it.b}` : "");
export let viewerList = [];
export let viewerIndex = -1;
export let viewerBase = []; // the list the viewer was opened on; viewerList is a copy of it while it shows a tweet's later image
let viewerReturnFocus = null;
export let leavingViewer = false; // the closed viewer is stepping back off its own history entry
const fmtPosted = (it) => (it.p ? fmtDate(it.p) : it.y ? String(it.y) : "Unknown");
// A full-size file to save exists when this machine serves the originals or GitHub Releases holds the work.
// Releases assets carry the work's file name, so GitHub saves them under it; `download` names the local ones.
const canDownload = (it) => localMedia || Boolean(CONFIG.useReleases && releaseBase && it.u);
const tweetUrl = (it) => (it.t ? `https://x.com/${encodeURIComponent(it.a)}/status/${it.t}` : "");
const artistUrl = (it) => {
  const s = artistStats.get(it._al);
  return s?.gone && s.booru ? booruArtistUrl(s.booru) : profileUrl(it);
};
let viewerTagsOpen = false; // folded each time the viewer opens; kept while stepping through works

// The work's tags under the viewer's buttons, grouped as in the menu; each one searches the Gallery for it.
export function renderViewerTags(it) {
  const ids = it._g ? [...it._g] : [];
  const parts = [];
  for (const [key, label] of tagGroups) {
    const tags = ids.map((id) => tagList[id]).filter((t) => t.group === key).sort((a, b) => b.n - a.n);
    if (!tags.length) continue;
    const ul = document.createElement("ul");
    ul.append(
      ...tags.map((t) => {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = t.label;
        // The tag's WD confidence, in the owner's view; a tag from Danbooru that WD scored under 0.2 has none.
        if (it._gs) {
          const score = document.createElement("span");
          score.className = "tag-score";
          const v = it._gs.get(t.id);
          score.textContent = v == null ? "<0.2" : v.toFixed(2);
          b.append(score);
        }
        b.addEventListener("click", () => galleryFromViewer(it, { tags: [t.name] }));
        li.append(b);
        return li;
      }),
    );
    const h = document.createElement("h3");
    h.textContent = label;
    parts.push(h, ul);
  }
  el.viewerTagGroups.replaceChildren(...parts);
  el.viewerTagToggle.hidden = !ids.length;
  el.viewerTagToggle.setAttribute("aria-expanded", String(viewerTagsOpen));
  el.viewerTagToggle.firstElementChild.textContent = `${viewerTagsOpen ? "Hide" : "Show"} ${plural(ids.length, "tag", "tags")}`;
  el.viewerTagGroups.hidden = !ids.length || !viewerTagsOpen;
}

export function openViewer(index, list = viewerList, from = null, push = true) {
  if (index < 0 || index >= list.length) return;
  if (list !== viewerList) viewerBase = list;
  viewerList = list;
  viewerIndex = index;
  if (from) viewerReturnFocus = from;
  const it = list[index];
  resetGestures();
  el.viewer.classList.toggle("bare", Boolean(it._bare));
  if (!el.viewer.open) viewerTagsOpen = false;
  needTags();
  needTexts();
  renderViewer(it);
  const opening = !el.viewer.open;
  if (opening) {
    fitToBars();
    el.viewer.showModal();
    el.viewer.focus(); // rather than the first arrow, which would open with a focus ring
    document.documentElement.style.overflow = "hidden";
    flyOpen(from, it);
  }
  // The viewer takes one history entry however many works it steps through, so a single Back closes it.
  // Coming back, the page scrolls to the last work shown, so the browser must not put its old place back.
  if (opening && push) {
    history.scrollRestoration = "manual";
    writeUrl(it.f, true, { viewer: true });
  } else writeUrl(it.f);
  preloadNeighbours();
}

// iPhone browsers fold their bars away as the page scrolls and bring them back when the viewer opens, which shortens
// the page just as the picture lands. The viewer opens at that shorter height, so the picture lands where it stays.
const foldingBars = CSS.supports("-webkit-touch-callout", "none"); // iPhone and iPad only
let barsWidth = window.innerWidth;
let barsHeight = window.innerHeight; // the page's height with the bars out: the least seen at this width
let barsTimer = 0;

function fitToBars() {
  if (!foldingBars || window.innerHeight <= barsHeight) return;
  el.viewer.style.height = barsHeight + "px";
  barsTimer = setTimeout(freeHeight, 600); // the bars stayed folded
}

function freeHeight() {
  clearTimeout(barsTimer);
  el.viewer.style.height = "";
}

window.addEventListener("resize", () => {
  if (window.innerWidth !== barsWidth) barsHeight = Infinity; // turned
  barsWidth = window.innerWidth;
  barsHeight = Math.min(barsHeight, window.innerHeight);
  if (window.innerHeight === barsHeight) freeHeight();
});

export function closeViewer() {
  if (!el.viewer.open) return;
  noteClosingPicture();
  el.viewer.close();
}

// Closing steps back off the viewer's own entry, so the next Back leaves the page instead of reopening the work.
// A viewer opened by a link has no entry of its own: its address just drops the work.
function leaveViewerEntry() {
  if (history.state?.viewer) {
    leavingViewer = true;
    history.back(); // restoreFromUrl finishes on arrival
  } else finishLeaving();
}

// On the entry the viewer was opened from: records the page now shown, and lets the browser keep its place again.
export function finishLeaving() {
  leavingViewer = false;
  writeUrl();
  requestAnimationFrame(() => (history.scrollRestoration = "auto"));
}

// ---------- Viewer open and close motion ----------
// Opening, the clicked card's picture grows into place; closing, the picture shrinks back into the
// card that shows it once the page has scrolled there. With no such card on screen it just fades.
const FLY_MS = 200;
export const FLY_EASE = "cubic-bezier(0.2, 0, 0, 1)";
let flight = null; // the open flight, cut short if the viewer closes first
let closingPicture = null; // where the picture was as the viewer closed

// The part of a box that a picture fitted with object-fit: contain fills.
function containRect(r, [nw, nh]) {
  if (!nw || !nh) return r;
  const s = Math.min(r.width / nw, r.height / nh);
  return new DOMRect(r.left + (r.width - nw * s) / 2, r.top + (r.height - nh * s) / 2, nw * s, nh * s);
}

const onWall = (from) => homeWall.contains(from);

// A card picture on screen showing this work, ready to fly to or from.
function cardPicture(it, img = null, from = null) {
  const srcs = it.e ? [it.e.thumb, it.e.full] : [thumbUrl(it)];
  const fits = (n) => (n._item === it || srcs.includes(n.getAttribute("src"))) && n.complete && n.naturalWidth && onScreen(n.getBoundingClientRect());
  if (img) return fits(img) ? img : null;
  // Back to Home's wall from a work opened there, else to the page's own cards; the Museum's stand-in names its work itself.
  const cards = (onWall(from) ? homeWall : $("#main")).querySelectorAll("img");
  return [...cards].find(fits) || null;
}

// The card's rounded corners, which clip its picture from a parent.
function cardRadius(img) {
  for (let n = img, i = 0; n && i < 4; n = n.parentElement, i++) {
    const r = getComputedStyle(n).borderTopLeftRadius;
    if (parseFloat(r)) return r;
  }
  return "0px";
}

const rectFrame = (r, radius) => ({
  left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", borderRadius: radius,
});

// A stand-in picture that travels between two rects, cropped like its card along the way.
function flyer(src, objectPosition = "") {
  const img = document.createElement("img");
  img.className = "viewer-flyer";
  img.alt = "";
  img.src = src;
  img.style.objectPosition = objectPosition;
  return img;
}

function flyOpen(from, it) {
  const media = el.viewerMedia.firstElementChild;
  const card = from && media && !reduceMotion.matches && cardPicture(it, from.querySelector("img"));
  if (!card) return;
  const start = card.getBoundingClientRect();
  const end = containRect(media.getBoundingClientRect(), pictureSize(media));
  const f = flyer(card.currentSrc, getComputedStyle(card).objectPosition);
  el.viewer.append(f);
  media.style.visibility = card.style.visibility = "hidden";
  const timing = { duration: FLY_MS, easing: FLY_EASE };
  flight = f.animate([rectFrame(start, cardRadius(card)), rectFrame(end, "0px")], timing);
  flight.onfinish = flight.oncancel = () => {
    f.remove();
    media.style.visibility = card.style.visibility = "";
    flight = null;
  };
  el.viewer.animate({ backgroundColor: ["transparent", getComputedStyle(el.viewer).backgroundColor] }, timing);
  el.viewer.animate({ opacity: [0, 1] }, { ...timing, pseudoElement: "::backdrop" });
  for (const n of [...el.viewer.querySelectorAll(".viewer-head, .viewer-info"), el.prev, el.next, el.viewerPages]) {
    n.animate({ opacity: [0, 1] }, timing);
  }
}

// Runs while the viewer is still open, since a closed dialog has no layout to measure.
function noteClosingPicture() {
  flight?.cancel();
  const media = el.viewerMedia.firstElementChild;
  const it = viewerList[viewerIndex];
  if (!media || !it || reduceMotion.matches) return;
  const shown = media instanceof HTMLImageElement && media.complete && media.naturalWidth;
  closingPicture = {
    it,
    rect: containRect(media.getBoundingClientRect(), pictureSize(media)),
    src: shown ? media.currentSrc : it.e ? it.e.thumb : thumbUrl(it),
    bg: getComputedStyle(el.viewer).backgroundColor,
  };
}
el.viewer.addEventListener("cancel", noteClosingPicture); // Esc closes the dialog without closeViewer

function flyClose() {
  const c = closingPicture;
  const from = viewerReturnFocus; // cleared before the picture lands
  closingPicture = null;
  if (!c || !onScreen(c.rect)) return;
  const veil = document.createElement("div");
  veil.className = "viewer-flyer-veil";
  veil.style.background = c.bg;
  const f = flyer(c.src);
  Object.assign(f.style, rectFrame(c.rect, "0px"));
  document.body.append(veil, f);
  // Two frames on, the page has scrolled to the work and drawn its card.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const card = cardPicture(c.it, null, from);
    const timing = { duration: FLY_MS, easing: FLY_EASE };
    veil.animate({ opacity: [1, 0] }, { ...timing, fill: "forwards" });
    let move;
    if (card) {
      f.style.objectPosition = getComputedStyle(card).objectPosition;
      card.style.visibility = "hidden";
      move = f.animate([rectFrame(c.rect, "0px"), rectFrame(card.getBoundingClientRect(), cardRadius(card))], { ...timing, fill: "forwards" });
    } else {
      move = f.animate({ opacity: [1, 0], scale: [1, 0.96] }, { ...timing, fill: "forwards" });
    }
    move.onfinish = () => {
      veil.remove();
      f.remove();
      if (card) card.style.visibility = "";
    };
  }));
}

el.viewer.addEventListener("close", () => {
  flyClose();
  freeHeight();
  el.viewerMedia.replaceChildren(); // stops any playing video
  resetGestures();
  clearTimeout(tapTimer);
  el.viewer.classList.remove("immersive", "bare");
  document.documentElement.style.overflow = "";
  if (state.view === "timeline" && viewerBase === tlView.list) {
    leaveViewerEntry();
    requestAnimationFrame(() => focusTimelineCard(viewerIndex));
    viewerReturnFocus = null;
    return;
  }
  if (state.view === "hall-of-fame" && viewerBase === museumList && museum) {
    leaveViewerEntry();
    museum.goTo(viewerIndex); // opened by a link: the visitor arrives at the work
    placeMuseumSpot(viewerIndex);
    viewerReturnFocus = null;
    return;
  }
  const day = state.view === "onthisday" && viewerBase === dayList ? daySlot(viewerIndex) : null;
  const g =
    state.view === "gallery" && viewerBase === galleryCards ? grid
      : state.view === "shuffle" && viewerBase === shuffleList ? shuffleGrid
        : state.view === "heatmap" && viewerBase === ownerPlaces()?.list ? ownerPlaces().grid
          : day ? day.grid
            : null;
  // The viewer may have stepped onto another page; show that page so the work is visible.
  if (g === grid && viewerIndex >= 0) {
    const page = Math.floor(viewerIndex / perPage) + 1;
    if (page !== state.page) {
      state.page = page;
      renderPage();
    }
  }
  leaveViewerEntry();
  if (g) {
    const local = g === grid ? viewerIndex - pageStart : day ? day.local : viewerIndex;
    g.scrollToIndex(local);
    g.schedule();
    requestAnimationFrame(() => g.focusIndex(local));
  } else if (viewerReturnFocus?.isConnected && !onWall(viewerReturnFocus)) {
    viewerReturnFocus.focus({ preventScroll: true });
  }
  viewerReturnFocus = null;
});

// Names the site a source link opens, from its host.
const SOURCE_SITES = [
  [/(^|\.)pixiv\.net$/, "Pixiv"],
  [/(^|\.)tumblr\.com$/, "Tumblr"],
  [/(^|\.)deviantart\.com$/, "DeviantArt"],
  [/(^|\.)livejournal\.com$/, "LiveJournal"],
  [/(^|\.)novelpia\.com$/, "Novelpia"],
  [/(^|\.)gamer\.com\.tw$/, "Bahamut"],
  [/(^|\.)(x|twitter)\.com$/, "Twitter"],
  [/(^|\.)animexx\.de$/, "Animexx"],
  [/(^|\.)zerochan\.net$/, "Zerochan"],
  [/(^|\.)fanart-central\.net$/, "Fanart Central"],
  [/(^|\.)archiveofourown\.org$/, "AO3"],
  [/(^|\.)instagram\.com$/, "Instagram"],
];
// The source link's label, in full and in the short form the phone layout's single row of buttons uses.
// A site missing from SOURCE_SITES is named by its domain, so the label always says where the link goes.
// A Wayback Machine copy of a deleted post is named after the site it archived.
function sourceLabel(url) {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
    const archived = host === "web.archive.org" && url.match(/\/web\/[^/]+\/(https?:\/\/.+)$/);
    if (archived) host = new URL(archived[1]).hostname.toLowerCase();
  } catch { }
  const site = SOURCE_SITES.find(([re]) => re.test(host));
  const name = site ? site[1] : host.replace(/^www\./, "");
  return [`View on ${name} ↗`, `${name} ↗`];
}

// Viewer buttons carry a full label and a short one; the stylesheet shows the one that fits the layout.
function setLabel(btn, full, short = full) {
  const long = document.createElement("span");
  long.className = "lbl-full";
  long.textContent = full;
  const brief = document.createElement("span");
  brief.className = "lbl-short";
  brief.textContent = short;
  btn.replaceChildren(long, brief);
}

// On narrow screens the details list shows only the rows most visitors look for; the rest wait
// behind a toggle, which stays as set while stepping through works.
let metaExpanded = false;
function renderMeta(rows) {
  el.viewerMeta.replaceChildren();
  for (const [k, v, extra] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    if (extra) dt.className = dd.className = "meta-extra";
    el.viewerMeta.append(dt, dd);
  }
  el.viewerMetaToggle.hidden = !rows.some((r) => r[2]);
  setMetaExpanded(metaExpanded);
}
function setMetaExpanded(on) {
  metaExpanded = on;
  el.viewerMeta.classList.toggle("expanded", on);
  el.viewerMetaToggle.setAttribute("aria-expanded", String(on));
  el.viewerMetaToggle.textContent = on ? "Fewer details" : "More details";
}
el.viewerMetaToggle.addEventListener("click", () => setMetaExpanded(!metaExpanded));

// The viewer's <img> points at the full file from the start, so right-click > Save Image As always saves
// the original in its own format. The preview is painted behind it until the full file has loaded,
// and takes its place if the full file is missing. w and h (the preview's size) give the picture's shape
// before the full file has any, for telling the picture from the bars beside it.
function viewerImage(alt, previewUrl, fullUrl, w, h, onMissing) {
  const img = document.createElement("img");
  img.alt = alt;
  img.decoding = "async";
  img.dataset.w = w || "";
  img.dataset.h = h || "";
  img.style.backgroundImage = `url("${previewUrl}")`;
  img.addEventListener("load", () => img.style.removeProperty("background-image"), { once: true });
  img.addEventListener("error", () => {
    img.style.removeProperty("background-image");
    img.src = previewUrl;
    onMissing?.();
  }, { once: true });
  img.src = fullUrl;
  return img;
}

export function earlyAlt(it) {
  const page = it.pages ? `, page ${it.pages.indexOf(it) + 1} of ${it.pages.length}` : "";
  const name = it.credit ? `Work by ${it.credit.name}` : it.title || "Early Malfoid art";
  return `${name}${page}, ${it.label}`;
}

// Early art carries no tweet or file details: only the image, its year or posting date, and any credit or source.
function renderEarlyViewer(it) {
  el.viewerNote.hidden = true;
  el.viewerMedia.replaceChildren(viewerImage(earlyAlt(it), it.e.thumb, it.e.full, it.e.w, it.e.h));
  renderPages(it, it._bare ? viewerList : it.pages || []);
  const comic = !it._bare && it.pages && it.pages.length > 1;
  // The heading names a titled comic, else the artist, else the work's title (linked to its source).
  const titled = it.title && it.source ? { text: it.title, url: it.source } : null;
  const heading = comic && titled ? titled : it.credit ? { text: it.credit.name, url: it.credit.url } : titled;
  el.viewerArtist.hidden = !heading;
  if (heading) {
    el.viewerArtist.textContent = heading.text;
    el.viewerArtist.href = heading.url;
  }
  el.viewerLink.hidden = true;
  el.viewerTags.replaceChildren(badge("Early art", false));
  if (it.z) el.viewerTags.append(badge("X", false, "badge-hidden"));
  el.viewerLost.hidden = true;
  renderPostText(it);
  renderMeta([it.p ? ["Posted", fmtDate(it.p)] : it.d ? ["Posted", fmtDate(Date.parse(`${it.d}T12:00:00Z`))] : ["Year", it.label]]);
  el.viewerTweet.hidden = !it.source;
  if (it.source) {
    el.viewerTweet.href = it.source;
    setLabel(el.viewerTweet, ...sourceLabel(it.source));
  }
  el.viewerDownload.hidden = true;
  resetShare(false); // an early work has no address of its own
  el.viewerDanbooru.hidden = true;
  const extra = it.links[0];
  el.viewerExtra.hidden = !extra;
  if (extra) {
    el.viewerExtra.href = extra.url;
    setLabel(el.viewerExtra, extra.label + " ↗");
  }
  el.viewerMore.hidden = true;
  el.prev.disabled = !stepTarget(-1);
  el.next.disabled = !stepTarget(1);
  renderViewerPick(null);
}

function renderViewer(it) {
  renderViewerTags(it);
  if (it._early) return renderEarlyViewer(it);
  el.viewerArtist.hidden = false;
  el.viewerExtra.hidden = true;
  const isClip = VIDEO_EXTS.has(it.x);
  el.viewerNote.hidden = true;
  const current = () => viewerList[viewerIndex] === it;
  const showMissing = () => {
    el.viewerNote.textContent = CONFIG.preferLocalMedia && localMedia
      ? "The full-size file isn't in your images folder, so this is a preview."
      : "The full-size file isn't uploaded yet, so this is a preview.";
    el.viewerNote.hidden = false;
  };

  let media;
  if (isClip) {
    media = document.createElement("video");
    media.poster = thumbUrl(it);
    media.controls = true;
    media.autoplay = true;
    media.loop = true;
    media.muted = true;
    media.playsInline = true;
    media.preload = "auto";
    media.dataset.w = it.w || ""; // its shape, for the open and close motion
    media.dataset.h = it.h || "";
    media.addEventListener("error", showMissing, { once: true });
    media.src = mediaUrl(it);
  } else {
    media = viewerImage(`Work by @${it.a}`, thumbUrl(it), mediaUrl(it), it.w, it.h, () => {
      if (current()) showMissing();
    });
  }
  el.viewerMedia.replaceChildren(media);
  renderPages(it);

  el.viewerArtist.textContent = "@" + it.a;
  el.viewerArtist.href = artistUrl(it);
  const link = linkFor(it);
  el.viewerLink.hidden = !link;
  if (link) {
    el.viewerLink.href = link.url;
    el.viewerLink.textContent = link.text;
    el.viewerLink.setAttribute("aria-label", link.label);
  }

  el.viewerTags.replaceChildren();
  el.viewerTags.append(badge(kindLabel(it), false));
  if (it.k === "art") for (const tag of TAGS) {
    const b = tag.badge(it);
    if (b) el.viewerTags.append(b);
  }
  if (!it._whole) el.viewerTags.append(badge(it.x.toUpperCase(), false));
  if (it.l) el.viewerTags.append(badge("Lost tweet", false, "badge-lost"));
  if (it.z) el.viewerTags.append(badge("X", false, "badge-hidden"));

  el.viewerLost.hidden = !it.l;
  if (it.l) el.viewerLost.textContent = it.l;
  renderPostText(it);

  const followers = artistStats.get(it._al)?.followers;
  // A work with no tweet skips the rows it has nothing to show for; rows marked true fold away on phones.
  renderMeta([
    (it.t || it.v != null) && ["Likes", it.v != null ? `About ${fmtLikes(it.v)}` : "Unknown"],
    ["Artist followers", followers != null ? `About ${fmtLikes(followers)}` : "Unknown", true],
    (it.t || it.y) && ["Posted", fmtPosted(it)],
    ["Added", fmtDate(it.d), true],
    it.t && ["Tweet ID", it.t, true],
    it.t && !it._whole && ["Image", `#${it.i} in tweet`, true],
    !it._whole && ["File", it._fn, true],
    RATING_NAMES[it.r] && ["Danbooru rating", RATING_NAMES[it.r]],
  ].filter(Boolean));

  // A lost tweet links to the artist's profile instead, and to nothing when that account is gone too.
  const tUrl = tweetUrl(it);
  const showTweet = it.l ? !artistStats.get(it._al)?.gone : !!tUrl;
  el.viewerTweet.hidden = !showTweet;
  if (showTweet) {
    el.viewerTweet.href = it.l ? profileUrl(it) : tUrl;
    if (it.l) setLabel(el.viewerTweet, "View Artist Profile on Twitter ↗", "Profile ↗");
    else setLabel(el.viewerTweet, "View post on Twitter ↗", "Tweet ↗");
  }
  el.viewerDownload.hidden = Boolean(it._whole) || !canDownload(it); // the pieces are the artist's files
  if (!el.viewerDownload.hidden) {
    el.viewerDownload.href = mediaUrl(it);
    el.viewerDownload.download = it.f;
  }
  resetShare(!it.z); // a work only the owner sees has no public address
  const bUrl = danbooruUrl(it);
  el.viewerDanbooru.hidden = !bUrl;
  if (bUrl) el.viewerDanbooru.href = bUrl;

  const stats = artistStats.get(it._al);
  const n = stats ? stats.count : 1;
  // Inside this artist's own view the shortcut would lead nowhere new, so it hides.
  el.viewerMore.hidden = state.view === "gallery" && resolveHandle(state.artist.toLowerCase()) === it._al;
  setLabel(el.viewerMore, `All ${plural(n, "work", "works")} by @${it.a}`, `All ${plural(n, "work", "works")}`);

  el.prev.disabled = !stepTarget(-1);
  el.next.disabled = !stepTarget(1);
  renderViewerPick(it);
}

// A dot under the picture for each image of a tweet with more than one, or each page of a bare or early comic, the shown one lit.
function renderPages(it, pages = viewerPages(it)) {
  const many = pages.length > 1;
  const images = pages.filter((p) => !p._whole);
  el.viewerPages.hidden = !many;
  el.viewerPages.parentElement.classList.toggle("paged", many);
  if (many) el.viewerPages.setAttribute("aria-label", `Page ${pages.indexOf(it) + 1} of ${pages.length}`);
  // Under the heading, which image of the work this is.
  el.viewerImageNo.hidden = !many || Boolean(it._whole);
  if (many) el.viewerImageNo.textContent = `Image ${numberFmt.format(images.indexOf(it) + 1)} of ${numberFmt.format(images.length)}`;
  const hadFocus = el.viewerPages.contains(document.activeElement);
  shownPages = many ? pages : [];
  el.viewerPages.replaceChildren(
    ...shownPages.map((p, k) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "viewer-page";
      dot.dataset.k = k;
      dot.setAttribute("aria-label", `Page ${k + 1}`);
      if (p === it) {
        dot.classList.add("current");
        dot.setAttribute("aria-current", "true");
      }
      return dot;
    })
  );
  // A clicked dot is replaced by the new set; focus moves to the new current one so the arrow keys still work.
  if (hadFocus) el.viewerPages.querySelector(".current")?.focus({ preventScroll: true });
}

// On a mouse, each dot jumps straight to its page, sliding the way a step would.
let shownPages = [];
el.viewerPages.addEventListener("click", (e) => {
  const page = shownPages[e.target.closest(".viewer-page")?.dataset.k];
  const it = viewerList[viewerIndex];
  if (!page || page === it) return;
  const own = viewerBase.indexOf(page);
  let slot = own >= 0 ? own : page._post ? tweetSlot(page._post) : -1;
  if (slot < 0) slot = viewerIndex;
  slideStep(Math.sign(shownPages.indexOf(page) - shownPages.indexOf(it)), 0, [slot, page]);
});

// A tweet of several images most of which are comic pages, so the viewer reads them in order.
function isComicTweet(pages) {
  return pages.length > 1 && pages.filter((p) => p.c).length * 2 > pages.length;
}

// A tweet's images, when the viewer steps through them as one: on a list holding one card per tweet, or for
// a comic anywhere. None otherwise.
function bundledPages(it) {
  const pages = viewerPages(it);
  return tweetLists.has(viewerBase) || pages[0]?._whole || isComicTweet(pages) ? pages : [];
}

// A tweet's images as the viewer pages through them, after the whole picture where the list shows one.
function viewerPages(it) {
  const pages = (it?._post && tweetPages.get(it._post)) || [];
  const whole = pages.length > 0 && pages.map((p) => wholes.get(p.f)).find((w) => w && viewerBase.includes(w));
  return whole ? [whole, ...pages] : pages;
}

// A bundled tweet's slot: where its first card sits in the list.
const tweetSlot = (post) => viewerBase.findIndex((it) => it._post === post);

// Where a step lands, as [slot, work], or null past either end. A bundled tweet stands at its first card's slot:
// a step goes through its images before leaving that slot, stepping back onto it lands on its last image, and
// its other cards further down the list are passed over. An image keeps its own slot when the list has it.
export function stepTarget(dir) {
  const it = viewerList[viewerIndex];
  const pages = bundledPages(it);
  const k = pages.indexOf(it) + dir;
  let from = pages.length ? tweetSlot(it._post) : -1;
  if (from < 0) from = viewerIndex;
  if (pages.length && k >= 0 && k < pages.length) {
    const own = viewerBase.indexOf(pages[k]);
    return [own >= 0 ? own : from, pages[k]];
  }
  for (let j = from + dir; j >= 0 && j < viewerBase.length; j += dir) {
    const into = bundledPages(viewerBase[j]);
    if (!into.length) return [j, viewerBase[j]];
    if (tweetSlot(viewerBase[j]._post) !== j) continue;
    const page = dir < 0 ? into[into.length - 1] : into[0];
    const own = viewerBase.indexOf(page);
    return [own >= 0 ? own : j, page];
  }
  return null;
}

// Opens the viewer on a work in a slot of a list. A tweet's later image takes the tweet's slot in a copy,
// so the list itself stays as it is.
export function openInSlot(base, j, it, push = true) {
  let list = base;
  if (base[j] !== it) {
    list = base.slice();
    list[j] = it;
  }
  openViewer(j, list, null, push);
  viewerBase = base;
}

// Where a work's file sits in a list: its own slot, or on a list of tweets its tweet's slot. -1 when absent.
export function slotOf(list, file) {
  const i = list.findIndex((it) => it.f === file);
  if (i >= 0 || !(tweetLists.has(list) || pieceOf.has(file))) return i;
  const post = itemByFile.get(file)?._post;
  return post ? list.findIndex((it) => it._post === post) : -1;
}

// The first idea's artwork opens in the viewer like any card; that pair hides if the work leaves the archive.
export function renderViewerPick(it) {
  const b = $("#viewer-pick");
  b.hidden = !picksEditable || !it;
  if (b.hidden) return;
  const on = pickSet.has(it.f);
  b.setAttribute("aria-pressed", String(on));
  b.querySelector("span").textContent = on ? "Remove from Favorite" : "Add to Favorite";
}

// ---------- Share ----------
// A phone opens its own share menu; elsewhere the button copies the link. Either way it is the work's address on
// the public site, so a link shared from a local copy works for everyone.
const shareBtn = $("#viewer-share");
const shareLabel = shareBtn.querySelector("span");
let shareTimer = 0;

function resetShare(shown) {
  clearTimeout(shareTimer);
  shareBtn.hidden = !shown;
  shareBtn.classList.remove("copied");
  shareLabel.textContent = "Share";
}

async function copyText(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  // A local copy opened from another device is plain http, where browsers offer only the old way.
  const box = document.createElement("textarea");
  box.value = text;
  box.readOnly = true;
  box.style.cssText = "position: fixed; opacity: 0";
  el.viewer.append(box); // the open dialog keeps focus out of the rest of the page
  box.select();
  const copied = document.execCommand("copy");
  box.remove();
  shareBtn.focus({ preventScroll: true });
  if (!copied) throw new Error("copy refused");
}

shareBtn.addEventListener("click", async () => {
  const it = viewerList[viewerIndex];
  const url = $('meta[property="og:url"]').content + workHref(it);
  if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
    try {
      return await navigator.share({ url });
    } catch (err) {
      if (err.name === "AbortError") return; // closed without sharing
    }
  }
  let label = "Link copied";
  try {
    await copyText(url);
  } catch {
    label = "Couldn't copy";
  }
  if (viewerList[viewerIndex] !== it) return;
  clearTimeout(shareTimer);
  shareBtn.classList.add("copied");
  shareLabel.textContent = label;
  shareTimer = setTimeout(() => resetShare(true), 2000);
});

function preloadNeighbours() {
  for (const dir of [1, -1]) {
    const it = stepTarget(dir)?.[1];
    if (it && it._early) new Image().src = it.e.thumb;
    else if (it && it.k !== "anim") new Image().src = thumbUrl(it);
  }
}

$("#viewer-pick").addEventListener("click", () => {
  const it = viewerList[viewerIndex];
  if (it) togglePick(it);
});
el.prev.addEventListener("click", () => slideStep(-1));
el.next.addEventListener("click", () => slideStep(1));
$("#close").addEventListener("click", closeViewer);
// Leaves the viewer for the Gallery with `changes` and no other filter, so nothing hides the work; the sort order stays.
function galleryFromViewer(it, changes) {
  viewerReturnFocus = null;
  const all = { artist: "", q: "", likes: "", date: "", followers: "", rating: "", kind: "", tags: [], notTags: [], notArtists: [], ...changes };
  if (state.view === "gallery") {
    Object.assign(state, all);
    syncControls();
    applyFilters();
    writeUrl(undefined, true);
  } else {
    showGallery(all);
  }
  // The close handler scrolls back to this work in the new list.
  viewerList = viewerBase = galleryCards;
  viewerIndex = slotOf(galleryCards, it.f);
  closeViewer(); // the new view has its own entry, so closing keeps it
}
// "All N works" means all of them.
el.viewerMore.addEventListener("click", () => galleryFromViewer(viewerList[viewerIndex], { artist: viewerList[viewerIndex].a }));
el.viewerTagToggle.addEventListener("click", () => {
  viewerTagsOpen = !viewerTagsOpen;
  renderViewerTags(viewerList[viewerIndex]);
});
el.viewer.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLVideoElement && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
  if (e.key === "ArrowLeft") slideStep(-1);
  else if (e.key === "ArrowRight") slideStep(1);
});
// Whether a point falls on the picture itself. Images fill the stage with object-fit: contain,
// so the bars beside a tall image (or above a wide one) belong to the <img> without being picture.
// The picture's pixel size, or its shape from the manifest while the full file is still loading.
export function pictureSize(img) {
  if (img.naturalWidth && img.naturalHeight) return [img.naturalWidth, img.naturalHeight];
  return [Number(img.dataset.w) || 0, Number(img.dataset.h) || 0];
}
export function onPicture(img, x, y) {
  const size = pictureSize(img);
  if (!size[0] || !size[1]) return true;
  const r = containRect(img.getBoundingClientRect(), size);
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}
el.viewerMedia.addEventListener("click", (e) => {
  if (suppressClick || el.viewer.classList.contains("immersive")) {
    setSuppressClick(false);
    return;
  }
  const t = e.target;
  if (t === el.viewerMedia || (t instanceof HTMLImageElement && !onPicture(t, e.clientX, e.clientY))) closeViewer();
});
