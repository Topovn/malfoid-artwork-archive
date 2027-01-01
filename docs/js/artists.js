// The Artists page.
import {
  $, artistRank, artistStats, byFile, el, FOLLOWER_RANGES, items, newSeed, numberFmt, ofKind, plural, readPerPage,
  savePerPage, sortLikes, thumbUrl, totalArtists,
} from "./state.js?v=20270101-51";
import { phone, profilePicture, renderPager, sizeSlider } from "./ui.js?v=20270101-51";
import { scrollToResults, showGallery } from "./gallery.js?v=20270101-51";
import { artistSuggestions, attachSuggest, SUGGEST_MAX } from "./suggest.js?v=20270101-51";

// Artist Lookup leaves out every artist with a work in Videos except these; their works stay everywhere else.
const LOOKUP_VIDEO_ARTISTS = new Set(["xrail_gun", "bagwalking31478", "yunayuispink", "darktrusts"]);
// Works of the kind an artist needs to show in the Artists view with Cartoonists or Animators on;
// a lone comic page isn't much of a comic to read.
const MIN_ARTIST_WORKS = { comic: 2, anim: 1 };
export let artistPerPage = readPerPage("artistPerPage");
// Whether Artist Lookup lists the artist, given their artistStats entry.
const inLookup = (s) => !s.hasVideo || LOOKUP_VIDEO_ARTISTS.has(s.key);
// The covers, and the order Random opens in, hold for DRAW_HOURS and change at the same moment for everyone, so the
// browser and GitHub's cache still have the pictures. Picking Random, or coming back to the page, deals a new order.
const DRAW_HOURS = 6;
const draw = 1 + Math.floor(Date.now() / (DRAW_HOURS * 3_600_000));
let artistSeed = draw;
export const setArtistSeed = (v) => (artistSeed = v);
const sizeArtists = () => el.artists.style.setProperty("--artist-w", ((phone.matches ? 115 : 165) * artistSize.value) / 1600 + "rem");
const artistSize = sizeSlider($("#artist-size"), "artistSize", sizeArtists);
phone.addEventListener("change", sizeArtists);
sizeArtists();

// Each artist's card shows one of their most liked works: from the top 10 with more than 20 works, else the top 5. A
// tweet counts once, by its first still image; animations stand in only without stills.
export function pickCovers() {
  const works = new Map();
  for (const it of items) {
    if (!works.has(it._al)) works.set(it._al, []);
    works.get(it._al).push(it);
  }
  for (const [key, all] of works) {
    const stills = all.filter((it) => it.k === "art");
    const seen = new Set();
    const top = (stills.length ? stills : all)
      .sort((a, b) => (sortLikes(b) ?? -1) - (sortLikes(a) ?? -1) || a.i - b.i || byFile(a, b))
      .filter((it) => !it._post || (!seen.has(it._post) && seen.add(it._post)))
      .slice(0, all.length > 20 ? 10 : 5);
    artistStats.get(key).cover = top[artistRank(key, draw) % top.length];
  }
}

let artistList = [];
let artistPage = 1;
// The kind the Cartoonists or Animators toggle narrows the artists to, or "" with both off.
const artistRole = () =>
  el.artistComics.getAttribute("aria-pressed") === "true" ? "comic"
    : el.artistAnims.getAttribute("aria-pressed") === "true" ? "anim" : "";
// Filters and orders the artists, then shows the first page.
export function renderArtists() {
  const q = el.artistQ.value.trim().toLowerCase().replace(/^@/, "");
  const listed = [...artistStats.values()].filter(inLookup);
  let list = listed;
  if (q) list = list.filter((a) => a.key.includes(q) || a.formers.some((old) => old.includes(q)));
  const range = FOLLOWER_RANGES[el.artistFollowers.value];
  if (range) list = list.filter((a) => a.followers != null && a.followers >= range[0] && a.followers < range[1]);
  const role = artistRole();
  if (role) {
    const counts = new Map();
    for (const it of items) if (ofKind(it, role)) counts.set(it._al, (counts.get(it._al) || 0) + 1);
    list = list.filter((a) => counts.get(a.key) >= MIN_ARTIST_WORKS[role]);
  }
  const by = el.artistSort.value;
  list.sort((a, b) =>
    by === "name"
      ? a.key < b.key ? -1 : a.key > b.key ? 1 : 0
      : by === "recent"
        ? b.latest - a.latest
        : by === "followers"
          ? (b.followers ?? -1) - (a.followers ?? -1) || (a.key < b.key ? -1 : 1)
          : by === "likes"
            ? b.likes - a.likes || (a.key < b.key ? -1 : 1)
            : by === "random"
              ? artistRank(a.key, artistSeed) - artistRank(b.key, artistSeed) || (a.key < b.key ? -1 : 1)
              : b.count - a.count || (a.key < b.key ? -1 : 1)
  );
  el.artistCount.textContent = plural(list.length === listed.length ? totalArtists() - (artistStats.size - listed.length) : list.length, "artist", "artists");
  artistList = list;
  artistPage = 1;
  renderArtistPage();
}

// Shows the current page of `artistList`, after clamping the page number to what exists.
function renderArtistPage() {
  const pages = Math.max(1, Math.ceil(artistList.length / artistPerPage));
  artistPage = Math.min(Math.max(1, artistPage), pages);
  const start = (artistPage - 1) * artistPerPage;
  el.artists.replaceChildren(...artistList.slice(start, start + artistPerPage).map(artistRow));
  renderPager(pages, el.artistPager, artistPage);
}

const shortFmt = new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 2 }); // 9.1K, 420K
const STAT_ICONS = {
  followers: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  works: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  likes: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"/>',
};
function artistRow(a) {
  const li = document.createElement("li");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "artist";
  const img = document.createElement("img");
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";
  img.className = "artist-cover";
  img.src = thumbUrl(a.cover);
  const name = document.createElement("span");
  name.className = "artist-name";
  name.textContent = name.title = "@" + a.handle;
  const who = document.createElement("span");
  who.className = "artist-who";
  who.append(profilePicture(a.key), name);
  const stats = document.createElement("span");
  stats.className = "artist-stats";
  const stat = (icon, text, label) => {
    const s = document.createElement("span");
    s.title = label;
    s.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
    s.append(text);
    stats.append(s);
  };
  if (a.followers != null) stat(STAT_ICONS.followers, shortFmt.format(a.followers), "Followers");
  stat(STAT_ICONS.works, numberFmt.format(a.count), "Works");
  if (a.likes > 0) stat(STAT_ICONS.likes, shortFmt.format(a.likes), "Likes");
  btn.setAttribute("aria-label", [`@${a.handle}`, a.followers != null && plural(a.followers, "follower", "followers"),
    plural(a.count, "work", "works"), a.likes > 0 && plural(a.likes, "like", "likes")].filter(Boolean).join(", "));
  btn.append(img, who, stats);
  btn.addEventListener("click", () => openArtist(a));
  li.append(btn);
  return li;
}

// Opens the artist's works, keeping the Artists view's follower range, so its chip carries over; the likes and date
// ranges are cleared. With Cartoonists or Animators on, the artist opens on that kind; comics in file-name order, so
// their pages read in sequence.
function openArtist(a) {
  const role = artistRole();
  showGallery({
    artist: a.handle, q: "", likes: "", date: "", followers: el.artistFollowers.value,
    ...(role && { kind: role, page: 1 }),
    ...(role === "comic" && { sort: "name" }),
  });
}
attachSuggest(el.artistQ, el.artistSuggest, (text) =>
  artistSuggestions(text, Infinity).filter(inLookup).slice(0, SUGGEST_MAX), openArtist);
el.artistQ.addEventListener("input", renderArtists);
el.artistSort.addEventListener("change", () => {
  if (el.artistSort.value === "random") artistSeed = newSeed();
  renderArtists();
});
el.artistFollowers.addEventListener("change", renderArtists);
// Cartoonists and Animators are exclusive: each opens an artist on its own kind of work.
for (const [btn, other] of [[el.artistComics, el.artistAnims], [el.artistAnims, el.artistComics]]) {
  btn.addEventListener("click", () => {
    btn.setAttribute("aria-pressed", String(btn.getAttribute("aria-pressed") !== "true"));
    other.setAttribute("aria-pressed", "false");
    renderArtists();
  });
}
el.artistPerPage.addEventListener("change", () => {
  // Keep the first artist of the current page in view under the new page size.
  const first = (artistPage - 1) * artistPerPage;
  artistPerPage = Number(el.artistPerPage.value);
  savePerPage("artistPerPage", artistPerPage);
  artistPage = Math.floor(first / artistPerPage) + 1;
  renderArtistPage();
});
el.artistPager.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-page]");
  if (!b || b.disabled) return;
  artistPage = Number(b.dataset.page);
  renderArtistPage();
  scrollToResults(el.artistCount);
});
