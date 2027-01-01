// What every page shares: the site's settings, the page's elements, the works and helpers that read them.

export const CONFIG = Object.assign(
  { useReleases: true, preferLocalMedia: true, mediaBase: "media/", lostFolder: "_LostTweets/" },
  window.MALFOID_CONFIG || {}
);
// Accounts that dub or translate Japanese comics: their likes and followers come from the dubbing, so they stay off Lost and Overlooked Gems.
export const COMIC_DUBBERS = new Set(["player1_please", "raymnd_x"]);
// A small link under the handle on every card by these artists (lowercase handle).
const ARTIST_LINKS = {
  yunayuispink: { text: "Thank You 🩷", label: "Thank you, @yunayuispink's livestream on YouTube", url: "https://www.youtube.com/watch?v=uXFL084iKvk" },
};
// The same link for a single work, by file name; it wins over its artist's.
const WORK_LINKS = {
  "Bramovan-2104764654840893744-01.jpg": { text: "#1 KYM 2026", label: "Know Your Meme's #1 meme of 2026", url: "https://knowyourmeme.com/editorials/meme-review/meme-of-the-year-the-top-20-memes-of-2026" },
};
export const linkFor = (it) => WORK_LINKS[it.f] || ARTIST_LINKS[it._al];
// The Posted filter's rolling ranges, as [newest, oldest] days ago with today as day 1.
// Last 30 days starts where Last 7 days ends, so the two never share a work (nor do their home shelves).
export const ROLLING_RANGES = { "7d": [1, 7], "30d": [8, 30] };
// The Posted filter's admin-only range: every tweet before REDTENERI's first post.
export const PRE_REDTENERI = "preredteneri";
const LONG_VIDEO = 30; // videos this many seconds or longer count as Videos (see isVideo)
const VIDEO_ARTISTS = new Set(["alessandro49472"]); // every work by these artists counts as Videos
const ANIMATION_ARTISTS = new Set(["asuzureincarnat", "kateofleninka", "coolboy1234510"]); // every video by these artists counts as Animations, however long
const VIDEO_WORKS = new Set([ // short works that still count as Videos
  "tenmeida-2108357386880606323-01.mp4",
  "Genshin_T1-2107730480061911364-01.mp4",
  "ThonasGareth-2106629595285831850-01.mp4",
  "skoomaaddict08-2115148786314195381-01.mp4",
  "yunayuispink-2113764723632332947-01.mp4",
]);
const ANIMATION_WORKS = new Set([ // long works that still count as Animations
  "felutiahime-2117929539955560644-01.mp4",
  "NakanouKouheiii-2117761397958275391-01.mp4",
  "Allamas_Llamas-2109004627169644734-01.mp4",
  "_Togl_-2108905395859357979-01.mp4",
  "atomika39-2117064065730437601-01.mp4",
  "PIKIOOOI-2108323804070162469-01.mp4",
  "Turb0_Time-2106228191119483068-01.mp4",
  "_Katzu3-2107199479220977978-01.mp4",
  "_Katzu3-2110326047371882844-01.mp4",
  "aurumrunar-2121286975881630074-02.mp4",
  "Biae_411-2124765370791903737-01.mp4",
  "SickMayo-2136172069264162844-01.mp4",
  "Sigma94405961-2109739812215194093-01.mp4",
]);
export const TIMELINE_START = "2026-09-01";
export const VIDEO_EXTS = new Set(["mp4", "mov", "webm"]);

export const $ = (sel) => document.querySelector(sel);
export const el = {
  heroMeta: $("#hero-meta"),
  lostNote: $("#lost-note"),
  q: $("#q"),
  qSuggest: $("#q-suggest"),
  likes: $("#likes"),
  followers: $("#followers"),
  rating: $("#rating"),
  kind: $("#kind"),
  sort: $("#sort"),
  date: $("#date"),
  perPage: $("#per-page"),
  shuffleGrid: $("#shuffle-grid"),
  shuffleWeek: $("#shuffle-week"),
  daySort: $("#day-sort"),
  dayJump: $("#day-jump"),
  dayMonths: $("#day-months"),
  dayPick: $("#day-pick"),
  dayPickBtn: $("#day-pick-btn"),
  dayPickMenu: $("#day-pick-menu"),
  dayPickDays: $("#day-pick-days"),
  dayEmpty: $("#day-empty"),
  pager: $("#pager"),
  count: $("#count"),
  activeArtist: $("#active-artist"),
  tagChips: $("#tag-chips"),
  tagsField: $("#tags-field"),
  tagsBtn: $("#tags-btn"),
  tagsBtnLabel: $("#tags-btn-label"),
  tagPop: $("#tag-pop"),
  tagQ: $("#tag-q"),
  tagHelpTip: $("#tag-help-tip"),
  tagGroups: $("#tag-groups"),
  tagList: $("#tag-list"),
  grid: $("#grid"),
  empty: $("#empty"),
  artistQ: $("#artist-q"),
  artistSuggest: $("#artist-q-suggest"),
  artistSort: $("#artist-sort"),
  artistFollowers: $("#artist-followers"),
  artistComics: $("#artist-comics"),
  artistAnims: $("#artist-anims"),
  artistCount: $("#artist-count"),
  artists: $("#artist-list"),
  artistPerPage: $("#artist-per-page"),
  artistPager: $("#artist-pager"),
  viewer: $("#viewer"),
  viewerMedia: $("#viewer-media"),
  viewerPages: $("#viewer-pages"),
  viewerArtist: $("#viewer-artist"),
  viewerImageNo: $("#viewer-image-no"),
  viewerLink: $("#viewer-link"),
  viewerTags: $("#viewer-tags"),
  viewerLost: $("#viewer-lost"),
  viewerPost: $("#viewer-post"),
  viewerText: $("#viewer-text"),
  viewerTextMore: $("#viewer-text-more"),
  viewerTranslation: $("#viewer-translation"),
  viewerTranslationText: $("#viewer-translation-text"),
  viewerMeta: $("#viewer-meta"),
  viewerTweet: $("#viewer-tweet"),
  viewerDownload: $("#viewer-download"),
  viewerDanbooru: $("#viewer-danbooru"),
  viewerExtra: $("#viewer-extra"),
  viewerMore: $("#viewer-more"),
  viewerTagToggle: $("#viewer-tag-toggle"),
  viewerTagGroups: $("#viewer-tag-groups"),
  viewerNote: $("#viewer-note"),
  viewerMetaToggle: $("#viewer-meta-toggle"),
  prev: $("#prev"),
  next: $("#next"),
};

export const VIEWS = ["home", "shuffle", "onthisday", "gallery", "timeline", "artists", "hall-of-fame", "emotes", "vocaloid", "heatmap", "malfoidverse", "about"];
export const DEFAULT_VIEW = VIEWS[0]; // shown at the bare address
export let hiddenViews = []; // set by loadLocalMedia; their addresses open Home
export const setHiddenViews = (v) => (hiddenViews = v);
export const state = { q: "", artist: "", likes: "", date: "", followers: "", rating: "", kind: "", tags: [], notTags: [], notArtists: [], sort: "shuffle", daySort: "liked", day: 0, seed: 0, week: "", page: 1, emotePages: {}, place: "", heatBy: "artists", heatTab: "map", view: DEFAULT_VIEW };
const PER_PAGE_OPTIONS = [50, 100, 150, 200];
const DEFAULT_PER_PAGE = 50;
// Gallery "Likes" filter: at least the first number and fewer than the second. Works without a count match none.
export const LIKE_RANGES = {
  "50k": [50000, Infinity],
  "20k": [20000, 50000],
  "10k": [10000, 20000],
  "5k": [5000, 10000],
  "2k": [2000, 5000],
  "200": [200, 2000],
  "0": [0, 200],
};
// The admin view's extra "Likes" choices: the works of the Lost Gems and Overlooked Gems shelves (see buildGems).
export const GEM_FILTERS = { lostgems: "Lost Gems", overlooked: "Overlooked Gems" };
export const gemTweets = { lostgems: new Set(), overlooked: new Set() }; // tweet IDs, filled in the admin view only
// "Followers" filter in Artists and Gallery, same rules: artists without a count match none.
export const FOLLOWER_RANGES = {
  "0": [0, 2000],
  "2k": [2000, 5000],
  "5k": [5000, 10000],
  "10k": [10000, 20000],
  "20k": [20000, 50000],
  "50k": [50000, 100000],
  "100k": [100000, Infinity],
};
// Danbooru ratings ("r"), for the viewer's rating row and the gallery's rating filter.
export const RATING_NAMES = { g: "General", s: "Sensitive", q: "Questionable", e: "Explicit" }; // the owner's server may add more
export let items = [];
// The manifest leaves out what a work's file name says, and a tweet's own ID its posting time (tools/manifest.py, which
// has the same rules): this fills it back in. What the manifest does give wins.
const FILE_NAME_RE = /^(.+)-(\d{15,20})-(\d{1,3})\.[^.]+$/;
const TWITTER_EPOCH_MS = 1288834974657n;
export function fullWork(it) {
  const [, a, t, i] = FILE_NAME_RE.exec(it.f) || [];
  const full = { x: it.f.slice(it.f.lastIndexOf(".") + 1).toLowerCase(), k: "art", ...(t && { a, t, i: Number(i) }), ...it };
  if (it.p == null) full.p = full.t ? Number((BigInt(full.t) >> 22n) + TWITTER_EPOCH_MS) : 0;
  if (it.u && !it.u.includes("/")) full.u = `${it.u}/${it.f}`;
  if (it.d < 1e11) full.d = it.d * 1000; // in seconds
  return full;
}
export const setItems = (v) => (items = v);
// The copy's totals ("totals"): the published manifest counts only the works visitors see, the owner's full copy
// (tools/serve.py) counts every work, hidden artists included; without it they are counted from the works here.
export let manifestTotals = null;
export const setManifestTotals = (v) => (manifestTotals = v);

// ---------- Admin toggle ----------
// tools/serve.py, the owner's local server, serves the full archive with the hidden artists' works and marks it with
// an X-Malfoid-Admin header; that shows a toggle next to the icon. Off, the page asks for the published copy
// (?view=visitor) and looks exactly as visitors see it. The choice is remembered for both sites.
export const VISITOR_VIEW_KEY = "malfoid-visitor-view";
export let visitorView = false;
export let adminView = false; // the owner's server with the eye on: shows the admin-only shelves
export const setAdminView = (v) => (adminView = v);
try {
  visitorView = localStorage.getItem(VISITOR_VIEW_KEY) === "1";
} catch {
  // Storage blocked: always the admin view.
}
export const dataUrl = (path) => (visitorView ? path + "?view=visitor" : path);
export const totalWorks = () => manifestTotals?.works ?? items.length;
export const totalArtists = () => manifestTotals?.artists ?? artistStats.size;
export const itemByFile = new Map();
export const tweetPages = new Map(); // post ("_post") -> its works in the archive, in byPage order
// Pictures split across a tweet's images (tools/split_pictures.py). A whole stands in for its first piece on cards and
// in the viewer, which goes on to the tweet's images; everything but the picture it takes from that piece.
export const wholes = new Map(); // first piece's file -> the whole
export const pieceOf = new Map(); // any other piece's file -> the first piece's
export const asCard = (it) => wholes.get(it.f) || it;
export let artistStats = new Map(); // lowercased handle -> {key, handle, count, latest, cover}
export const formerHandles = new Map(); // lowercased former handle -> lowercased current handle
export const resolveHandle = (h) => formerHandles.get(h) || h;
export let avatarKeys = new Set(); // lowercased handles with an X profile picture in avatars/
export const setAvatarKeys = (v) => (avatarKeys = v);
export const tweetLists = new WeakSet(); // home shelves holding one card per tweet, whose viewer steps through each tweet's images

export const numberFmt = new Intl.NumberFormat("en-US", { useGrouping: false }); // plain digits: 6165
const compactFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1, roundingMode: "trunc" }); // 1950 reads 1.9K, never "2K" for an under-2000 work
const dateFmt = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
export const fmtDate = (ms) => (ms ? dateFmt.format(new Date(ms)) : "Unknown");
export const fmtLikes = (n) => compactFmt.format(n);
// When a work was posted, in ms. "y" is a posting year for works with no exact date (no tweet id); it counts as Jan 1.
export const postedMs = (it) => it.p || (it.y ? Date.UTC(it.y, 0, 1) : 0);
// The gallery's Recently added and Newest posted orders, shared with their home shelves.
export const byFile = (a, b) => (a.f < b.f ? -1 : a.f > b.f ? 1 : 0);
// A post's images in reading order: a thread's tweets as they were posted, each tweet's images by number.
export const byPage = (a, b) => a.p - b.p || a.i - b.i || byFile(a, b);
export const byAdded = (a, b) => b.d - a.d || byFile(a, b);
const byNewest = (a, b) => postedMs(b) - postedMs(a) || byFile(a, b);
// Likes for sorting and filtering: the real count, else the hidden one of a lost tweet never fetched (0 unless set by hand).
const rankLikes = (it) => it.v ?? it.e;
// Most liked order: a young tweet's hidden ranking value ("g", see add_young_ranks in tools/build_malfoid_gallery.py)
// stands in for a count still climbing in its first week.
export const sortLikes = (it) => it.g ?? rankLikes(it);
// File-name order as macOS Finder shows it: case-insensitive, numbers by value, "_" before digits and letters.
export const nameCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export const plural = (n, one, many) => `${numberFmt.format(n)} ${n === 1 ? one : many}`;
// Long videos, everything by VIDEO_ARTISTS (under a current or former handle) and the works listed in
// VIDEO_WORKS form the Videos filter, except the works listed in ANIMATION_WORKS and those by ANIMATION_ARTISTS.
export const isVideo = (it) => VIDEO_WORKS.has(it.f) || (!ANIMATION_WORKS.has(it.f) &&
  !ANIMATION_ARTISTS.has(it._al) && !ANIMATION_ARTISTS.has(it._ao) &&
  (it.s >= LONG_VIDEO || VIDEO_ARTISTS.has(it._al) || VIDEO_ARTISTS.has(it._ao)));
export const kindLabel = (it) => (isVideo(it) ? "Video" : it.k === "anim" ? "Animation" : "Artwork");
// Whether a work belongs under a kind filter ("" for all works).
export const ofKind = (it, kind) =>
  kind === "lost" ? !!it.l
    : kind === "pick" ? pickSet.has(it.f)
      : kind === "comic" ? !!it.c
        : kind === "doodle" ? !!it.m
          : kind === "video" ? isVideo(it)
            : kind === "anim" ? it.k === "anim" && !isVideo(it)
              : !kind || it.k === kind;

export const thumbUrl = (it) => (it._whole ? "joined/" : "thumbs/") + encodeURIComponent(it.f) + ".webp";
// The owner's own server (tools/serve.py): loopback, or this machine over Tailscale by its bare name,
// its MagicDNS name or its 100.64.0.0/10 address. GitHub Pages is never any of these.
export const onLocalhost = /^(localhost|127\.0\.0\.1|\[::1\]|[^.]+|.+\.ts\.net|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)$/
  .test(location.hostname);
export let releaseBase = "";
export const setReleaseBase = (v) => (releaseBase = v);
// Set by loadLocalMedia: the server has a folder of full-size files on this machine, and the names of the files in it.
export let localMedia = false;
export const setLocalMedia = (v) => (localMedia = v);
export let localFiles = null;
export const setLocalFiles = (v) => (localFiles = v);
export const mediaUrl = (it) => {
  if (it._whole) return thumbUrl(it);
  const local = CONFIG.preferLocalMedia && localMedia;
  if (CONFIG.useReleases && releaseBase && it.u && !local) {
    return releaseBase + it.u.split("/").map(encodeURIComponent).join("/");
  }
  return CONFIG.mediaBase + (it.l ? CONFIG.lostFolder : "") + encodeURIComponent(it.f);
};
export const profileUrl = (it) => `https://x.com/${encodeURIComponent(it.a)}`;
// An artist's Danbooru tag; the viewer's @handle links there when their X account is gone.
export const booruArtistUrl = (tag) => `https://danbooru.donmai.us/posts?tags=${encodeURIComponent(tag)}`;
export const isSafeUrl = (u) => /^https?:\/\//i.test(u);

// ---------- Paging and seeded randomness ----------

// Per page is a per-viewer preference, one each for Gallery and Artists; storage can be missing or blocked, so it falls back to the default.
export function readPerPage(key) {
  try {
    const n = Number(localStorage.getItem(key));
    return PER_PAGE_OPTIONS.includes(n) ? n : DEFAULT_PER_PAGE;
  } catch {
    return DEFAULT_PER_PAGE;
  }
}

export function savePerPage(key, n) {
  try {
    localStorage.setItem(key, String(n));
  } catch { }
}

export const newSeed = () => 1 + Math.floor(Math.random() * (2 ** 32 - 1));

// Stable pseudo-random ranks: one set survives reloads, Shuffle picks a new seed.
function stringHash(s) {
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
function seededRank(hash, seed) {
  let h = (hash ^ seed) >>> 0; // murmur3 finalizer
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
function fileHash(it) {
  if (it._h === undefined) it._h = stringHash(it.f);
  return it._h;
}
export const randomRank = (it, seed) => seededRank(fileHash(it), seed);
export const artistRank = (key, seed) => seededRank(stringHash(key), seed);

// Full-width letters and digits fold to plain ones and case is ignored, so "ＭＡＬＦＯＹ" finds "Malfoy".
export function foldSearch(s) {
  return s.normalize("NFKC").toLowerCase();
}

// The Order select's comparators, shared by the Gallery and On This Day; Random deals by the seed.
export const WORK_ORDERS = {
  added: byAdded,
  newest: byNewest,
  liked: (a, b) => (sortLikes(b) ?? -1) - (sortLikes(a) ?? -1) || byFile(a, b),
  // Most liked within a rolling range, where every count is recent: by the likes shown on the works.
  likedRecent: (a, b) => (rankLikes(b) ?? -1) - (rankLikes(a) ?? -1) || byFile(a, b),
  oldest: (a, b) => (postedMs(a) || Infinity) - (postedMs(b) || Infinity) || byFile(a, b),
  artist: (a, b) => (a._al < b._al ? -1 : a._al > b._al ? 1 : postedMs(b) - postedMs(a) || byFile(a, b)),
  name: (a, b) => nameCollator.compare(a._fn, b._fn) || byFile(a, b),
};
// A tweet's images stay together in tweet order under every order: tweets are placed by their first image.
export const tweetLead = (it) => (it._post && tweetPages.get(it._post)?.[0]) || it;
export function workOrder(sort, seed) {
  const order = sort === "shuffle" ? (a, b) => randomRank(a, seed) - randomRank(b, seed) || byFile(a, b) : WORK_ORDERS[sort] || byAdded;
  return (a, b) => {
    const la = tweetLead(a);
    const lb = tweetLead(b);
    return la === lb ? byPage(a, b) : order(la, lb);
  };
}
export let pickSet = new Set();
export const setPickSet = (v) => (pickSet = v);
