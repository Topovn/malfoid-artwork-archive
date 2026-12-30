// The Vocaloid page.
import { $, DEFAULT_VIEW, isSafeUrl, state } from "./state.js?v=20261231-23";
import { openOnClick } from "./ui.js?v=20261231-23";
import { buildJumpStrip, scheduleRail, updateJumpStrip } from "./timeline.js?v=20261231-23";
import { showView, writeUrl } from "./views.js?v=20261231-23";
import { openViewer } from "./viewer.js?v=20261231-23";

// The owner's 31 daily Vocaloid drawings (tools/build_vocaloid.py), one cell per day with its X post and songs.
// A drawing opens in the viewer, which steps through the days. For now the page shows only in the admin view;
// anywhere else it sends the visitor home.
let vocaloidRequest = null;
let vocaloidStrip = null;

export function updateVocaloidStrip() {
  if (state.view === "vocaloid" && vocaloidStrip?.track.offsetHeight) updateJumpStrip(vocaloidStrip);
}

// The songs of each drawing stay hidden, so visitors can guess them first: Reveal song shows one day's, and
// Show Spoiler shows them all until Hide Spoiler.
$("#vocaloid-spoilers").addEventListener("click", (e) => {
  const shown = e.currentTarget.getAttribute("aria-pressed") !== "true";
  e.currentTarget.setAttribute("aria-pressed", String(shown));
  e.currentTarget.textContent = shown ? "Hide Spoiler" : "Show Spoiler";
  $("#view-vocaloid").classList.toggle("spoilers-shown", shown);
  for (const b of document.querySelectorAll(".voc-reveal")) setSongs(b, false);
  scheduleRail();
});

function setSongs(reveal, shown) {
  reveal.setAttribute("aria-expanded", String(shown));
  reveal.textContent = shown ? "Hide song" : "Reveal song";
}

function leaveVocaloid() {
  if (state.view !== "vocaloid") return;
  state.view = DEFAULT_VIEW;
  showView();
  writeUrl();
}

function vocaloidLink(label, url, className) {
  const a = document.createElement("a");
  a.className = className;
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = label;
  return a;
}

// A song on one row: its thumbnail, then its label ("Original", "Ado Cover") over its title. Day 19's pixiv work
// has its picture as wide as the card instead, with the text below.
function vocaloidSong(link) {
  const li = document.createElement("li");
  if (/^https:\/\/www\.pixiv\.net\//.test(link.url)) li.className = "voc-wide";
  const a = vocaloidLink("", link.url, "voc-song");
  const thumb = document.createElement("span");
  thumb.className = "voc-song-thumb";
  if (link.thumb) {
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    img.loading = "lazy";
    img.src = link.thumb;
    thumb.append(img);
  }
  const label = document.createElement("span");
  label.className = "voc-song-label";
  label.textContent = link.label;
  const text = document.createElement("span");
  text.className = "voc-song-text";
  text.append(label);
  if (link.title) {
    const title = document.createElement("span");
    title.className = "voc-song-title";
    title.textContent = link.title;
    text.append(title);
  }
  a.append(thumb, text);
  li.append(a);
  return li;
}

// One card: a day of the challenge, or an extra drawn after it.
function vocaloidCell(entry, pictures) {
  const li = document.createElement("li");
  li.className = "voc-day";
  const picture = pictures.find((it) => it.entry === entry);
  let art;
  if (picture) {
    art = document.createElement("a");
    art.href = picture.e.full;
    openOnClick(art, () => openViewer(pictures.indexOf(picture), pictures, art));
    const img = document.createElement("img");
    img.alt = entry.name;
    img.width = picture.e.tw;
    img.height = picture.e.th;
    if (picture.e.tw / picture.e.th < 4 / 3) img.className = "voc-tall"; // fills the 4:3 frame's height
    img.decoding = "async";
    img.loading = "lazy";
    img.src = picture.e.thumb;
    art.append(img);
  } else {
    art = document.createElement("div");
    art.textContent = entry.mark;
  }
  art.classList.add("voc-art");
  const head = document.createElement("div");
  head.className = "voc-head";
  const no = document.createElement("span");
  no.className = "voc-no";
  no.textContent = entry.name;
  head.append(no);
  if (entry.title || entry.links.length) {
    const reveal = document.createElement("button");
    reveal.type = "button";
    reveal.className = "voc-reveal";
    setSongs(reveal, false);
    reveal.addEventListener("click", () => {
      setSongs(reveal, reveal.getAttribute("aria-expanded") !== "true");
      scheduleRail(); // the days below have moved
    });
    head.append(reveal);
  }
  if (entry.post) head.append(vocaloidLink("Post ↗", entry.post, "voc-post"));
  const title = document.createElement("h3");
  title.className = "voc-title";
  title.textContent = entry.title;
  title.hidden = !entry.title;
  const songs = document.createElement("ul");
  songs.className = "voc-songs";
  songs.append(...entry.links.map(vocaloidSong));
  const spoiler = document.createElement("div"); // left out until revealed
  spoiler.className = "voc-spoiler";
  spoiler.append(title, songs);
  li.append(art, head, spoiler);
  return li;
}

function renderVocaloid(days, extras) {
  // The viewer shows each drawing bare: the picture and the arrows, with none of a work's details. It steps
  // through the days; each extra opens on its own.
  const picturesOf = (entries) => entries.filter((d) => d.thumb).map((d) => ({
    _early: true, _bare: true, entry: d, label: d.name, links: [],
    e: { thumb: d.thumb, full: d.full, w: d.fw, h: d.fh, tw: d.w, th: d.h },
  }));
  const dayPictures = picturesOf(days);
  $("#vocaloid-grid").replaceChildren(...days.map((d) => vocaloidCell(d, dayPictures)));
  $("#vocaloid-extras").replaceChildren(...extras.map((d) => vocaloidCell(d, picturesOf([d]))));
  $("#vocaloid-extra").hidden = !extras.length;
  const jumps = days.map((d, i) => ({ group: d.name, name: d.mark, label: d.name, el: $("#vocaloid-grid").children[i] }));
  vocaloidStrip = jumps.length ? buildJumpStrip($("#vocaloid-jump"), jumps, $("#vocaloid-grid")) : null;
  updateVocaloidStrip();
}

export function loadVocaloid() {
  if ($("#vocaloid-grid").childElementCount) return;
  const safe = (l) => l && typeof l.label === "string" && l.label && typeof l.url === "string" && isSafeUrl(l.url);
  const clean = (d) => ({
    ...d,
    title: typeof d.title === "string" ? d.title : "",
    post: typeof d.post === "string" && isSafeUrl(d.post) ? d.post : "",
    links: (Array.isArray(d.links) ? d.links : []).filter(safe).map((l) => ({
      label: l.label,
      url: l.url,
      title: typeof l.title === "string" ? l.title : "",
      thumb: typeof l.thumb === "string" && /^vocaloid\/links\/[\w-]+\.webp$/.test(l.thumb) ? l.thumb : "",
    })),
  });
  const list = (v) => (Array.isArray(v) ? v : []);
  vocaloidRequest ||= fetch("data/vocaloid.json")
    .then((res) => {
      if (!res.ok) throw new Error(res.status + " " + res.statusText);
      return res.json();
    })
    .then((data) => renderVocaloid(
      list(data.days).filter((d) => Number.isInteger(d?.day))
        .map((d) => ({ ...clean(d), name: `Day ${d.day}`, mark: String(d.day) })),
      list(data.extras).filter((d) => Number.isInteger(d?.extra))
        .map((d) => ({ ...clean(d), name: `Extra ${d.extra}`, mark: `E${d.extra}` }))
    ))
    .catch((err) => {
      console.error(err);
      leaveVocaloid();
    })
    .finally(() => {
      vocaloidRequest = null;
    });
}
