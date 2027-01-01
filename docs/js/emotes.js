// The Emotes page.
import { $, CONFIG, isSafeUrl, localMedia, numberFmt, state } from "./state.js?v=20270102-04";
import { renderPager } from "./ui.js?v=20270102-04";
import { writeUrl } from "./views.js?v=20270102-04";

// One block per artist, all on the page, each with its own credit line, download button and pages, and a button per
// artist at the top that scrolls to their block, for visitors who never scroll. An artist with a link shares their
// emotes from a page of their own, so their download buttons open it; every other artist's download from Releases.

const EMOTES_PER_PAGE = 60;
const DOWNLOAD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>';
export let emoteSets = [];
let emoteReleaseBase = "";
let emoteFolder = "";
let emotesRequest = null;
let emoteViewSet = null; // the set the viewer steps through
let emoteIndex = 0;

const emoteAsset = (set, it, kind) =>
  `emotes/${encodeURIComponent(set.handle)}/${kind}/${it.f.split("/").map(encodeURIComponent).join("/")}.webp`;
const emoteThumb = (set, it) => emoteAsset(set, it, "still");
const emotePreview = (set, it) => emoteAsset(set, it, "anim"); // what plays; the original is the download
function emoteUrl(set, it) {
  const local = CONFIG.preferLocalMedia && localMedia;
  // The zip comes from Releases even locally: its copy in the folder may be gone.
  if (CONFIG.useReleases && emoteReleaseBase && it.u && (!local || it === set.zip)) {
    return emoteReleaseBase + it.u.split("/").map(encodeURIComponent).join("/");
  }
  return CONFIG.mediaBase + [emoteFolder, set.handle, ...it.f.split("/")].map(encodeURIComponent).join("/");
}

// Points a download link at the original, or at the artist's own page for a linked set.
function setEmoteLink(a, set, it) {
  if (set.link) {
    a.href = set.link;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.removeAttribute("download");
    a.textContent = "Download on VGen";
  } else {
    a.href = emoteUrl(set, it);
    a.removeAttribute("target");
    a.removeAttribute("rel");
    a.download = it.f.split("/").pop();
    a.textContent = "Download";
  }
}

function emoteImage(src, alt) {
  const img = document.createElement("img");
  img.alt = alt;
  img.decoding = "async";
  img.src = src;
  return img;
}

// Lays the animation over the still, which hides once the animation has loaded (they are transparent).
function playEmote(box, src) {
  const img = emoteImage(src, "");
  img.className = "emote-anim";
  // An animation can finish loading after the pointer has left and it was taken out; the still must stay then.
  img.addEventListener("load", () => img.parentNode === box && box.classList.add("is-playing"));
  box.append(img);
}

function stopEmote(box) {
  box.classList.remove("is-playing");
  box.querySelector(".emote-anim")?.remove();
}

// The artist's download button: their own page for a linked set, else Download all once the zip can be fetched
// (from Releases, or locally from the folder), which asks first since the zip is large.
function emoteDownloadButton(set) {
  if (set.link) {
    const a = document.createElement("a");
    a.className = "toggle-btn emote-zip";
    a.href = set.link;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.innerHTML = DOWNLOAD_ICON + "Download on VGen";
    return a;
  }
  const ready = set.zip && ((CONFIG.preferLocalMedia && localMedia) || (CONFIG.useReleases && emoteReleaseBase && set.zip.u));
  if (!ready) return null;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "toggle-btn emote-zip";
  b.innerHTML = DOWNLOAD_ICON + "Download all";
  b.addEventListener("click", () => {
    setEmoteLink($("#zip-go"), set, set.zip);
    $("#zip-confirm-title").textContent = `Download all ${numberFmt.format(set.items.length)} emotes?`;
    $("#zip-confirm").showModal();
  });
  return b;
}

// Gives every set its block: the one written in the page for its credit line, else a new one.
function buildEmoteSets() {
  const view = $("#view-emotes");
  for (const set of emoteSets) {
    let box = view.querySelector(`.emote-set[data-handle="${CSS.escape(set.handle)}"]`);
    if (!box) {
      box = document.createElement("div");
      box.className = "emote-set";
      box.dataset.handle = set.handle;
    }
    const list = document.createElement("ul");
    list.className = "emotes";
    list.setAttribute("aria-label", `Emotes by ${set.handle}`);
    const pager = document.createElement("nav");
    pager.className = "pager";
    pager.setAttribute("aria-label", `Pages of emotes by ${set.handle}`);
    pager.hidden = true;
    pager.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-page]");
      if (!b || b.disabled) return;
      state.emotePages[set.handle] = Number(b.dataset.page);
      renderEmoteSet(set);
      writeUrl(undefined, true);
      box.scrollIntoView({ block: "start" });
    });
    const head = document.createElement("div");
    head.className = "emote-set-head";
    const name = document.createElement("h2");
    name.textContent = set.handle;
    const credit = box.querySelector(".emote-credit");
    const button = emoteDownloadButton(set);
    head.append(...[name, button, credit].filter(Boolean));
    box.append(head, list, pager);
    set.box = box;
    set.list = list;
    set.pager = pager;
    view.append(box);
  }
  // Blocks written for artists with no emotes yet stay out of sight.
  for (const box of view.querySelectorAll(".emote-set")) box.hidden = !emoteSets.some((s) => s.box === box);
}

function renderEmoteSet(set) {
  const pages = Math.max(1, Math.ceil(set.items.length / EMOTES_PER_PAGE));
  const page = Math.min(Math.max(1, state.emotePages[set.handle] || 1), pages);
  state.emotePages[set.handle] = page;
  const start = (page - 1) * EMOTES_PER_PAGE;
  set.list.replaceChildren(
    ...set.items.slice(start, start + EMOTES_PER_PAGE).map((it, i) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "emote";
      b.setAttribute("aria-label", `Emote ${start + i + 1} by ${set.handle}`);
      const still = emoteImage(emoteThumb(set, it), "");
      still.loading = "lazy";
      b.append(still);
      b.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && playEmote(b, emotePreview(set, it)));
      b.addEventListener("pointerleave", () => stopEmote(b));
      b.addEventListener("click", () => openEmote(set, start + i));
      li.append(b);
      return li;
    })
  );
  renderPager(pages, set.pager, page);
}

export function renderEmotes() {
  for (const set of emoteSets) renderEmoteSet(set);
}

export function loadEmotes() {
  emotesRequest ||= fetch("data/emotes.json")
    .then((res) => {
      if (!res.ok) throw new Error(res.status + " " + res.statusText);
      return res.json();
    })
    .then((data) => {
      emoteSets = data.sets.filter((s) => s.items.length && (!s.link || isSafeUrl(s.link)));
      emoteFolder = data.folder;
      if (data.releaseBase && isSafeUrl(data.releaseBase)) emoteReleaseBase = data.releaseBase;
      buildEmoteSets();
      renderEmotes();
      writeUrl();
    })
    .catch((err) => {
      emotesRequest = null; // the next visit to the page tries again
      console.error(err);
    });
}

function showEmote(index) {
  const set = emoteViewSet;
  const count = set.items.length;
  emoteIndex = (index + count) % count;
  const it = set.items[emoteIndex];
  const stage = $("#emote-stage");
  stage.classList.remove("is-playing");
  stage.replaceChildren(emoteImage(emoteThumb(set, it), `Emote ${emoteIndex + 1} by ${set.handle}`));
  playEmote(stage, emotePreview(set, it));
  for (const step of [1, -1]) new Image().src = emotePreview(set, set.items[(emoteIndex + step + count) % count]);
  setEmoteLink($("#emote-download"), set, it);
}

// The viewer takes a history entry of its own, so a phone's Back closes it and stays on the page.
function openEmote(set, index) {
  emoteViewSet = set;
  showEmote(index);
  history.pushState({ emote: true }, "");
  $("#emote-viewer").showModal();
  $("#emote-viewer").focus();
}

const emoteViewer = $("#emote-viewer");
$("#emote-close").addEventListener("click", () => emoteViewer.close());
$("#emote-prev").addEventListener("click", () => showEmote(emoteIndex - 1));
$("#emote-next").addEventListener("click", () => showEmote(emoteIndex + 1));
// A click on the backdrop lands on the dialog itself.
emoteViewer.addEventListener("click", (e) => e.target === emoteViewer && emoteViewer.close());
emoteViewer.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") showEmote(emoteIndex - 1);
  if (e.key === "ArrowRight") showEmote(emoteIndex + 1);
});
let emoteSwipeX = null;
$("#emote-stage").addEventListener("pointerdown", (e) => (emoteSwipeX = e.clientX));
$("#emote-stage").addEventListener("pointerup", (e) => {
  const dx = emoteSwipeX === null ? 0 : e.clientX - emoteSwipeX;
  emoteSwipeX = null;
  if (Math.abs(dx) > 50) showEmote(emoteIndex + (dx < 0 ? 1 : -1));
});
emoteViewer.addEventListener("close", () => {
  stopEmote($("#emote-stage"));
  if (history.state?.emote) history.back();
});
window.addEventListener("popstate", () => emoteViewer.open && emoteViewer.close());
const zipConfirm = $("#zip-confirm");
$("#zip-cancel").addEventListener("click", () => zipConfirm.close());
$("#zip-go").addEventListener("click", () => zipConfirm.close()); // the link still starts the download
zipConfirm.addEventListener("click", (e) => e.target === zipConfirm && zipConfirm.close());
