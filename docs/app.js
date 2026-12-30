(() => {
  "use strict";

  const CONFIG = Object.assign(
    { useReleases: true, preferLocalMedia: true, mediaBase: "media/", lostFolder: "_LostTweets/" },
    window.MALFOID_CONFIG || {}
  );
  const CELL_RATIO = 1.25; // height / width of a grid cell
  const OVERSCAN = 2; // rows rendered above and below the viewport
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
  // Accounts that dub or translate Japanese comics: their likes and followers come from the dubbing, so they stay off Lost and Overlooked Gems.
  const COMIC_DUBBERS = new Set(["player1_please", "raymnd_x"]);
  // Artist Lookup leaves out every artist with a work in Videos except these; their works stay everywhere else.
  const LOOKUP_VIDEO_ARTISTS = new Set(["xrail_gun", "bagwalking31478", "yunayuispink", "darktrusts"]);
  // A small link under the handle on every card by these artists (lowercase handle).
  const ARTIST_LINKS = {
    yunayuispink: { text: "Thank You 🩷", label: "Thank you, @yunayuispink's livestream on YouTube", url: "https://www.youtube.com/watch?v=uXFL084iKvk" },
  };
  // The same link for a single work, by file name; it wins over its artist's.
  const WORK_LINKS = {
    "Bramovan-2104764654840893744-01.jpg": { text: "#1 KYM 2026", label: "Know Your Meme's #1 meme of 2026", url: "https://knowyourmeme.com/editorials/meme-review/meme-of-the-year-the-top-20-memes-of-2026" },
  };
  const linkFor = (it) => WORK_LINKS[it.f] || ARTIST_LINKS[it._al];
  const SHELF_SIZE = 30; // works shown at once in the shuffled shelves
  const RANDOM_SHELF_SIZE = 20; // works shown at once in the like-range shelves, Buried Malfoid and My Personal Favorite
  const LATEST_SHELF_SIZE = 20; // works shown in Recently Added Works and Newest Posted Works
  // Works of the kind an artist needs to show in the Artists view with Cartoonists or Animators on;
  // a lone comic page isn't much of a comic to read.
  const MIN_ARTIST_WORKS = { comic: 2, anim: 1 };
  const POPULAR_SHELF_SIZE = 20; // works shown in Popular in the last 7 Days and Popular in the last 30 Days
  // The Posted filter's rolling ranges, as [newest, oldest] days ago with today as day 1.
  // Last 30 days starts where Last 7 days ends, so the two never share a work (nor do their home shelves).
  const ROLLING_RANGES = { "7d": [1, 7], "30d": [8, 30] };
  // The Posted filter's admin-only range: every tweet before the day (on the site's clock) of REDTENERI's first post.
  const PRE_REDTENERI = "preredteneri";
  const REDTENERI_DAY = "2026-09-23";
  const SHUFFLE_SIZE = 60; // works shown in the Shuffle view, one per artist; fills the last row of 3, 4, 5 or 6
  // Rows a long month of On This Day starts with, and rows each Show more adds; the Timeline's last days start with twice as many.
  const MORE_ROWS = { first: 4, step: 10 };
  const MORE_ROWS_PHONE = { first: 6, step: 15 };
  const SHUFFLE_PHONE_SIZE = 20; // and on a phone, where they take many screens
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
  const TIMEZONE = "Australia/Sydney"; // days on the timeline, as in the original dashboard
  const TIMELINE_START = "2026-09-01";
  const CHART_FROM = "2026-09-21"; // the per-day chart starts here; earlier days are all but empty
  const ON_THIS_DAY_FROM = new Date("2026-09-23T00:00+10:00"); // On This Day leaves out works posted before this moment, midnight in Sydney
  const SHUFFLE_WEEKS_FROM = "2026-09-28"; // Shuffle's week picker starts here; earlier weeks hold too few works
  const TIMELINE_VIEW_END = "2026-10-01"; // the Timeline tab covers the early days, before the October wave
  const TIMELINE_MORE_FROM = "2026-09-28"; // days from this on, when the works poured in, end in Show more; all others show whole
  const TIMELINE_BIG_BEFORE = "2026-09-27"; // days before this show their works at the early years' larger size
  const TIMELINE_MONTHS_FROM = "2025"; // earlier years show as one group each
  const TIMELINE_DAYS_FROM = "2026"; // earlier years (from TIMELINE_MONTHS_FROM) show one group per month, later ones one per day
  const VIDEO_EXTS = new Set(["mp4", "mov", "webm"]);

  const $ = (sel) => document.querySelector(sel);
  const el = {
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

  const VIEWS = ["home", "shuffle", "onthisday", "gallery", "timeline", "artists", "hall-of-fame", "emotes", "vocaloid", "heatmap", "malfoidverse", "about"];
  const DEFAULT_VIEW = VIEWS[0]; // shown at the bare address
  const H_HIDDEN_VIEWS = ["timeline", "hall-of-fame", "emotes", "vocaloid"]; // left out while a folder holding __H.txt is read
  let hiddenViews = []; // set by loadLocalMedia; their addresses open Home
  const VIEW_TITLES = {
    home: "The Malfoid Artwork Archive",
    gallery: "Gallery View",
    artists: "Artist Lookup",
    timeline: "Malfoid History",
    shuffle: "Shuffle View",
    onthisday: "On This Day",
    "hall-of-fame": "Hall of Fame",
    emotes: "Malfoid Emotes",
    vocaloid: "Malfoid doing Vocaloid",
    heatmap: "Malfoid Heatmap",
    malfoidverse: "Other Malfoid fan-made websites",
    about: "About",
  };
  const state = { q: "", artist: "", likes: "", date: "", followers: "", rating: "", kind: "", tags: [], notTags: [], notArtists: [], sort: "shuffle", daySort: "liked", day: 0, seed: 0, week: "", page: 1, emotePages: {}, place: "", heatBy: "artists", view: DEFAULT_VIEW };
  const PER_PAGE_OPTIONS = [50, 100, 150, 200];
  const DEFAULT_PER_PAGE = 50;
  // Gallery "Likes" filter: at least the first number and fewer than the second. Works without a count match none.
  const LIKE_RANGES = {
    "50k": [50000, Infinity],
    "20k": [20000, 50000],
    "10k": [10000, 20000],
    "5k": [5000, 10000],
    "2k": [2000, 5000],
    "200": [200, 2000],
    "0": [0, 200],
  };
  // The admin view's extra "Likes" choices: the works of the Lost Gems and Overlooked Gems shelves (see buildGems).
  const GEM_FILTERS = { lostgems: "Lost Gems", overlooked: "Overlooked Gems" };
  const gemTweets = { lostgems: new Set(), overlooked: new Set() }; // tweet IDs, filled in the admin view only
  // "Followers" filter in Artists and Gallery, same rules: artists without a count match none.
  const FOLLOWER_RANGES = {
    "0": [0, 2000],
    "2k": [2000, 5000],
    "5k": [5000, 10000],
    "10k": [10000, 20000],
    "20k": [20000, 50000],
    "50k": [50000, 100000],
    "100k": [100000, Infinity],
  };
  // Danbooru ratings ("r"), for the viewer's rating row and the gallery's rating filter.
  const RATING_NAMES = { g: "General", s: "Sensitive", q: "Questionable", e: "Explicit" }; // the owner's server may add more
  const danbooruUrl = (it) => (Number.isInteger(it.b) && it.b > 0 ? `https://danbooru.donmai.us/posts/${it.b}` : "");
  let items = [];
  // The copy's totals ("totals"): the published manifest counts only the works visitors see, the owner's full copy
  // (tools/serve.py) counts every work, hidden artists included; without it they are counted from the works here.
  let manifestTotals = null;

  // ---------- Admin toggle ----------
  // tools/serve.py, the owner's local server, serves the full archive with the hidden artists' works and marks it with
  // an X-Malfoid-Admin header; that shows a toggle next to the icon. Off, the page asks for the published copy
  // (?view=visitor) and looks exactly as visitors see it. The choice is remembered for both sites.
  const VISITOR_VIEW_KEY = "malfoid-visitor-view";
  let visitorView = false;
  let adminView = false; // the owner's server with the eye on: shows the admin-only shelves
  try {
    visitorView = localStorage.getItem(VISITOR_VIEW_KEY) === "1";
  } catch {
    // Storage blocked: always the admin view.
  }
  const dataUrl = (path) => (visitorView ? path + "?view=visitor" : path);

  function setupAdminToggle(res) {
    const btn = document.getElementById("admin-toggle");
    if (!btn || res.headers.get("X-Malfoid-Admin") !== "1") {
      if (noteChoice === null && homeNoteClosed) {
        homeNoteClosed = false; // a plain local server, not the admin view: the note starts open after all
        showView();
      }
      return;
    }
    adminView = !visitorView;
    for (const id of ["#lost-gems", "#overlooked-gems", "#heatmap-link"]) $(id).hidden = visitorView;
    if (adminView) {
      for (const [value, label] of Object.entries(GEM_FILTERS)) el.likes.add(new Option(label, value));
      el.likes.value = state.likes;
      el.date.add(new Option("Pre-Redteneri", PRE_REDTENERI));
      el.date.value = state.date;
    }
    btn.setAttribute("aria-pressed", String(!visitorView));
    btn.setAttribute("aria-label", "Admin view");
    btn.title = visitorView ? "Visitor view" : "Admin view";
    btn.hidden = false;
    btn.addEventListener("click", () => {
      try {
        if (visitorView) localStorage.removeItem(VISITOR_VIEW_KEY);
        else localStorage.setItem(VISITOR_VIEW_KEY, "1");
      } catch {
        return;
      }
      location.reload();
    });
  }
  const totalWorks = () => manifestTotals?.works ?? items.length;
  const totalArtists = () => manifestTotals?.artists ?? artistStats.size;
  const itemByFile = new Map();
  const tweetPages = new Map(); // tweet ID -> the tweet's works in the archive, in tweet order
  // Pictures split across a tweet's images (tools/split_pictures.py). A whole stands in for its first piece on cards and
  // in the viewer, which goes on to the tweet's images; everything but the picture it takes from that piece.
  const wholes = new Map(); // first piece's file -> the whole
  const pieceOf = new Map(); // any other piece's file -> the first piece's
  const asCard = (it) => wholes.get(it.f) || it;
  let artistStats = new Map(); // lowercased handle -> {key, handle, count, latest, cover}
  const formerHandles = new Map(); // lowercased former handle -> lowercased current handle
  const resolveHandle = (h) => formerHandles.get(h) || h;
  let avatarKeys = new Set(); // lowercased handles with an X profile picture in avatars/
  const avatarUrl = (key) => "avatars/" + encodeURIComponent(key) + ".webp";
  let filtered = [];
  let galleryCards = []; // `filtered` as the grid shows it, the pieces of a split picture on one card
  let shuffleList = [];
  let dayList = [];
  let pageStart = 0; // index in `galleryCards` of the first work on the current gallery page
  let lastFilterKey = null;
  let perPage = readPerPage("perPage");
  let artistPerPage = readPerPage("artistPerPage");
  let viewerList = [];
  let viewerIndex = -1;
  let viewerBase = []; // the list the viewer was opened on; viewerList is a copy of it while it shows a tweet's later image
  const tweetLists = new WeakSet(); // home shelves holding one card per tweet, whose viewer steps through each tweet's images
  let viewerReturnFocus = null;
  let leavingViewer = false; // the closed viewer is stepping back off its own history entry
  // Whether the last filtering showed one artist's comics; null takes the next state as it is (see applyFilters).
  let comicArtistBefore = null;
  let sortBeforeComicArtist = null; // the order the switch to file-name order replaced, put back when it ends

  const numberFmt = new Intl.NumberFormat("en-US", { useGrouping: false }); // plain digits: 6165
  const compactFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1, roundingMode: "trunc" }); // 1950 reads 1.9K, never "2K" for an under-2000 work
  // Artist like totals: three significant digits, so 1.06M and 1.03M don't both read "1M".
  const totalFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3, roundingMode: "trunc" });
  const dateFmt = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric" });
  const fmtDate = (ms) => (ms ? dateFmt.format(new Date(ms)) : "Unknown");
  const fmtLikes = (n) => compactFmt.format(n);
  // When a work was posted, in ms. "y" is a posting year for works with no exact date (no tweet id); it counts as Jan 1.
  const postedMs = (it) => it.p || (it.y ? Date.UTC(it.y, 0, 1) : 0);
  // The gallery's Recently added and Newest posted orders, shared with their home shelves.
  const byFile = (a, b) => (a.f < b.f ? -1 : a.f > b.f ? 1 : 0);
  const byAdded = (a, b) => b.d - a.d || byFile(a, b);
  const byNewest = (a, b) => postedMs(b) - postedMs(a) || byFile(a, b);
  // Likes for sorting and filtering: the real count, else the hidden one of a lost tweet never fetched (0 unless set by hand).
  const rankLikes = (it) => it.v ?? it.e;
  // Most liked order: a young tweet's hidden ranking value ("g", see add_young_ranks in tools/build_malfoid_gallery.py)
  // stands in for a count still climbing in its first week.
  const sortLikes = (it) => it.g ?? rankLikes(it);
  const fmtPosted = (it) => (it.p ? fmtDate(it.p) : it.y ? String(it.y) : "Unknown");
  // File-name order as macOS Finder shows it: case-insensitive, numbers by value, "_" before digits and letters.
  const nameCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const plural = (n, one, many) => `${numberFmt.format(n)} ${n === 1 ? one : many}`;
  // Long videos, everything by VIDEO_ARTISTS (under a current or former handle) and the works listed in
  // VIDEO_WORKS form the Videos filter, except the works listed in ANIMATION_WORKS and those by ANIMATION_ARTISTS.
  const isVideo = (it) => VIDEO_WORKS.has(it.f) || (!ANIMATION_WORKS.has(it.f) &&
    !ANIMATION_ARTISTS.has(it._al) && !ANIMATION_ARTISTS.has(it._ao) &&
    (it.s >= LONG_VIDEO || VIDEO_ARTISTS.has(it._al) || VIDEO_ARTISTS.has(it._ao)));
  // Whether Artist Lookup lists the artist, given their artistStats entry.
  const inLookup = (s) => !s.hasVideo || LOOKUP_VIDEO_ARTISTS.has(s.key);
  const kindLabel = (it) => (isVideo(it) ? "Video" : it.k === "anim" ? "Animation" : "Artwork");
  // Whether a work belongs under a kind filter ("" for all works).
  const ofKind = (it, kind) =>
    kind === "lost" ? !!it.l
      : kind === "pick" ? pickSet.has(it.f)
        : kind === "comic" ? !!it.c
          : kind === "doodle" ? !!it.m
            : kind === "video" ? isVideo(it)
              : kind === "anim" ? it.k === "anim" && !isVideo(it)
                : !kind || it.k === kind;

  const thumbUrl = (it) => (it._whole ? "joined/" : "thumbs/") + encodeURIComponent(it.f) + ".webp";
  // The owner's own server (tools/serve.py): loopback, or this machine over Tailscale by its bare name,
  // its MagicDNS name or its 100.64.0.0/10 address. GitHub Pages is never any of these.
  const onLocalhost = /^(localhost|127\.0\.0\.1|\[::1\]|[^.]+|.+\.ts\.net|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)$/
    .test(location.hostname);
  let releaseBase = "";
  // Set by loadLocalMedia: the server has a folder of full-size files on this machine, and the names of the files in it.
  let localMedia = false;
  let localFiles = null;
  const mediaUrl = (it) => {
    if (it._whole) return thumbUrl(it);
    const local = CONFIG.preferLocalMedia && localMedia;
    if (CONFIG.useReleases && releaseBase && it.u && !local) {
      return releaseBase + it.u.split("/").map(encodeURIComponent).join("/");
    }
    return CONFIG.mediaBase + (it.l ? CONFIG.lostFolder : "") + encodeURIComponent(it.f);
  };
  // A full-size file to save exists when this machine serves the originals or GitHub Releases holds the work.
  // Releases assets carry the work's file name, so GitHub saves them under it; `download` names the local ones.
  const canDownload = (it) => localMedia || Boolean(CONFIG.useReleases && releaseBase && it.u);
  const tweetUrl = (it) => (it.t ? `https://x.com/${encodeURIComponent(it.a)}/status/${it.t}` : "");
  const profileUrl = (it) => `https://x.com/${encodeURIComponent(it.a)}`;
  // An artist's Danbooru tag; the viewer's @handle links there when their X account is gone.
  const booruArtistUrl = (tag) => `https://danbooru.donmai.us/posts?tags=${encodeURIComponent(tag)}`;
  const artistUrl = (it) => {
    const s = artistStats.get(it._al);
    return s?.gone && s.booru ? booruArtistUrl(s.booru) : profileUrl(it);
  };
  const isSafeUrl = (u) => /^https?:\/\//i.test(u);

  // ---------- Paging and seeded randomness ----------

  // Per page is a per-viewer preference, one each for Gallery and Artists; storage can be missing or blocked, so it falls back to the default.
  function readPerPage(key) {
    try {
      const n = Number(localStorage.getItem(key));
      return PER_PAGE_OPTIONS.includes(n) ? n : DEFAULT_PER_PAGE;
    } catch {
      return DEFAULT_PER_PAGE;
    }
  }

  function savePerPage(key, n) {
    try {
      localStorage.setItem(key, String(n));
    } catch { }
  }

  const newSeed = () => 1 + Math.floor(Math.random() * (2 ** 32 - 1));
  // Random orders: fresh on each load and each time Random is picked, steady while paging or filtering.
  let gallerySeed = newSeed();
  let artistSeed = newSeed();
  let daySeed = newSeed();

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
  const randomRank = (it, seed) => seededRank(fileHash(it), seed);
  const artistRank = (key, seed) => seededRank(stringHash(key), seed);

  // ---------- URL state ----------

  let lastUrl = location.pathname + location.search + location.hash;

  function readUrl() {
    const p = new URLSearchParams(location.search);
    state.q = p.get("q") || "";
    state.artist = p.get("artist") || "";
    state.likes = p.get("likes") || "";
    state.date = p.get("date") || "";
    state.followers = p.get("followers") || "";
    state.rating = p.get("rating") || "";
    state.kind = p.get("type") || "";
    // Tag names as in the menu's list, Danbooru-style: "apple -coat" shows works with an apple and without a coat.
    const tagWords = [...new Set((p.get("tags") || "").split(/\s+/).filter(Boolean))];
    state.tags = tagWords.filter((t) => !t.startsWith("-"));
    state.notTags = tagWords.filter((t) => t.startsWith("-")).map((t) => t.slice(1)).filter((t) => t && !state.tags.includes(t));
    dropUnknownTags();
    // Artists hidden with "-@handle", as lowercased handles, current or former.
    state.notArtists = [...new Set((p.get("hide") || "").toLowerCase().split(/\s+/).filter(Boolean))];
    const legacyRandom = p.get("sort") === "random";
    state.sort = p.get("sort") || "shuffle";
    comicArtistBefore = p.has("sort") ? null : false; // a link that names its order keeps it
    sortBeforeComicArtist = null;
    // Old links may name an order or range that no longer exists.
    if (![...el.sort.options].some((o) => o.value === state.sort)) state.sort = "shuffle";
    if (state.likes === "30k") state.likes = "20k"; // 30K-50K folded into 20K-50K
    if (!Object.hasOwn(LIKE_RANGES, state.likes) && !Object.hasOwn(GEM_FILTERS, state.likes)) state.likes = "";
    // Old links named a month relative to the day they were opened.
    if (state.date === "month") state.date = thisMonth();
    if (state.date === "lastmonth") state.date = shiftMonth(thisMonth(), -1);
    if (!Object.hasOwn(ROLLING_RANGES, state.date) && state.date !== PRE_REDTENERI && !postedMonths().includes(state.date)) state.date = "";
    if (!Object.hasOwn(FOLLOWER_RANGES, state.followers)) state.followers = "";
    if (state.rating !== "none" && !Object.hasOwn(RATING_NAMES, state.rating)) state.rating = "";
    const seed = Number(p.get("seed"));
    state.seed = Number.isInteger(seed) && seed > 0 && seed < 2 ** 32 ? seed : 0;
    state.week = p.get("week") || ""; // checked against the picker's weeks in renderShuffle
    const page = Number(p.get("page"));
    state.page = Number.isInteger(page) && page >= 1 ? page : 1; // clamped to the last page once results are known
    const hash = location.hash.slice(1).replace(/^websites$/, "malfoidverse").replace(/^random$/, "shuffle"); // old addresses
    const hasFilters = ["q", "artist", "likes", "date", "followers", "rating", "type", "tags", "hide", "sort", "page"].some((k) => p.has(k));
    state.view = legacyRandom ? "shuffle" : VIEWS.includes(hash) && !hiddenViews.includes(hash) ? hash : hasFilters ? "gallery" : DEFAULT_VIEW;
    if (state.view === "shuffle" && !state.seed) state.seed = newSeed();
    // On This Day's address names its own order, Most liked when it names none; the Gallery's goes back to Random.
    state.daySort = "liked";
    if (state.view === "onthisday") {
      if (state.sort === p.get("sort")) state.daySort = state.sort;
      state.sort = "shuffle";
    }
    // A picked day of the month; none means today's.
    const day = Number(p.get("day"));
    state.day = state.view === "onthisday" && Number.isInteger(day) && day >= 1 && day <= 31 ? day : 0;
    state.place = state.view === "heatmap" ? p.get("place") || "" : "";
    state.heatBy = state.view === "heatmap" && p.get("by") === "works" ? "works" : "artists";
    // The address's page number belongs to the gallery. Each artist's emotes page their own way, as page-<handle>;
    // numbers past the last page clamp when drawn.
    if (state.view === "emotes") state.page = 1;
    state.emotePages = {};
    for (const [key, value] of p) {
      const n = Number(value);
      if (key.startsWith("page-") && Number.isInteger(n) && n > 1) state.emotePages[key.slice(5)] = n;
    }
    return p.get("work");
  }

  // `push` adds a history entry for a user action, marked with `mark` when given; the default replaces the current one,
  // which keeps its mark.
  function writeUrl(work, push = false, mark = null) {
    const p = new URLSearchParams();
    if (state.view === "gallery") {
      if (state.q) p.set("q", state.q);
      if (state.artist) p.set("artist", state.artist);
      if (state.likes) p.set("likes", state.likes);
      if (state.date) p.set("date", state.date);
      if (state.followers) p.set("followers", state.followers);
      if (state.rating) p.set("rating", state.rating);
      if (state.kind) p.set("type", state.kind);
      if (state.tags.length || state.notTags.length) p.set("tags", [...state.tags, ...state.notTags.map((t) => "-" + t)].join(" "));
      if (state.notArtists.length) p.set("hide", state.notArtists.join(" "));
      if (state.sort !== "shuffle") p.set("sort", state.sort);
      if (state.page > 1) p.set("page", state.page);
    }
    if (state.view === "shuffle") {
      if (state.week) p.set("week", state.week);
      p.set("seed", state.seed);
    }
    if (state.view === "onthisday" && state.daySort !== "liked") p.set("sort", state.daySort);
    if (state.view === "onthisday" && state.day) p.set("day", state.day);
    if (state.view === "heatmap" && state.place) p.set("place", state.place);
    if (state.view === "heatmap" && state.heatBy !== "artists") p.set("by", state.heatBy);
    if (state.view === "emotes") {
      for (const [handle, n] of Object.entries(state.emotePages)) if (n > 1) p.set(`page-${handle}`, n);
    }
    if (work) p.set("work", work);
    const qs = p.toString();
    const hash = state.view === "home" ? "" : "#" + state.view;
    const url = location.pathname + (qs ? "?" + qs : "") + hash;
    const current = location.pathname + location.search + location.hash;
    lastUrl = url;
    if (url === current && !mark) return;
    if (push) history.pushState(mark, "", url);
    else history.replaceState(history.state, "", url);
  }

  function syncControls() {
    el.q.value = state.q;
    el.likes.value = state.likes;
    el.followers.value = state.followers;
    el.rating.value = state.rating;
    el.sort.value = state.sort;
    el.daySort.value = state.daySort;
    el.date.value = state.date;
    el.perPage.value = String(perPage);
    el.artistPerPage.value = String(artistPerPage);
    for (const b of el.kind.querySelectorAll("button[role=radio]")) {
      b.setAttribute("aria-checked", String(b.dataset.kind === state.kind));
    }
  }

  // ---------- Filtering ----------

  // Full-width letters and digits fold to plain ones and case is ignored, so "ＭＡＬＦＯＹ" finds "Malfoy".
  function foldSearch(s) {
    return s.normalize("NFKC").toLowerCase();
  }

  function textHasWords(text, words) {
    return !!text && words.length > 0 && words.every((w) => text.includes(w));
  }

  // The Order select's comparators, shared by the Gallery and On This Day; Random deals by the seed.
  const WORK_ORDERS = {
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
  const tweetLead = (it) => (it.t && tweetPages.get(it.t)?.[0]) || it;
  function workOrder(sort, seed) {
    const order = sort === "shuffle" ? (a, b) => randomRank(a, seed) - randomRank(b, seed) || byFile(a, b) : WORK_ORDERS[sort] || byAdded;
    return (a, b) => {
      const la = tweetLead(a);
      const lb = tweetLead(b);
      return la === lb ? a.i - b.i || byFile(a, b) : order(la, lb);
    };
  }

  function applyFilters() {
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

    const out = items.filter((it) => {
      if (artist && it._al !== artist) return false;
      if (hiddenArtists.has(it._al)) return false;
      const likes = it.v ?? (it.e || undefined); // a lost tweet's hidden 0 means unknown, so it fits no range
      if (Object.hasOwn(GEM_FILTERS, state.likes)) {
        if (!gemTweets[state.likes].has(it.t)) return false;
      } else if (state.likes && (likes == null || likes < minLikes || likes >= maxLikes)) return false;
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
  function renderPage() {
    const pages = Math.max(1, Math.ceil(galleryCards.length / perPage));
    state.page = Math.min(Math.max(1, state.page), pages);
    pageStart = (state.page - 1) * perPage;
    grid.setData(galleryCards.slice(pageStart, pageStart + perPage));
    renderPager(pages);
  }

  // Page numbers to show: the first, the last, and a window around the current one, with gaps as null.
  function pageNumbers(current, pages) {
    const keep = new Set([1, pages, current - 1, current, current + 1]);
    if (current <= 3) [2, 3, 4].forEach((n) => keep.add(n));
    if (current >= pages - 2) [pages - 1, pages - 2, pages - 3].forEach((n) => keep.add(n));
    const nums = [...keep].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
    const out = [];
    nums.forEach((n, i) => {
      if (i && n - nums[i - 1] > 1) out.push(n - nums[i - 1] === 2 ? n - 1 : null);
      out.push(n);
    });
    return out;
  }

  function renderPager(pages, pager = el.pager, current = state.page) {
    const hadFocus = pager.contains(document.activeElement);
    pager.replaceChildren();
    pager.hidden = pages <= 1;
    if (pages <= 1) return;
    const button = (label, page, aria) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.dataset.page = page;
      if (aria) b.setAttribute("aria-label", aria);
      return b;
    };
    const prev = button("‹ Previous", current - 1, "Previous page");
    prev.className = "pager-step";
    prev.disabled = current === 1;
    const list = document.createElement("span");
    list.className = "pager-pages";
    for (const n of pageNumbers(current, pages)) {
      if (n === null) {
        const gap = document.createElement("span");
        gap.className = "pager-gap";
        gap.textContent = "…";
        list.append(gap);
        continue;
      }
      const b = button(String(n), n, `Page ${n}`);
      if (n === current) b.setAttribute("aria-current", "page");
      list.append(b);
    }
    const next = button("Next ›", current + 1, "Next page");
    next.className = "pager-step";
    next.disabled = current === pages;
    pager.append(prev, list, next);
    if (hadFocus) pager.querySelector('[aria-current="page"]').focus({ preventScroll: true });
  }

  function goToPage(page) {
    state.page = page;
    renderPage();
    writeUrl(undefined, true);
    scrollToResults(el.count);
  }

  // Back to the top of the results, just below the sticky top bar.
  function scrollToResults(countLine) {
    // Measured as the shrunk bar, which is what will sit over the results once scrolled.
    const topbar = document.querySelector(".topbar");
    const border = topbar.offsetHeight - topbar.firstElementChild.offsetHeight;
    const bar = parseFloat(getComputedStyle(topbar).getPropertyValue("--bar-h")) + border;
    window.scrollTo({ top: countLine.getBoundingClientRect().top + window.scrollY - bar - 16 });
  }

  // Danbooru's cardboard-box logo, drawn in one color.
  const DANBOORU_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" stroke="currentColor" stroke-width="1.4"'
    + ' stroke-linejoin="round"><path fill="none" d="M1.5 14.5V4.25L4.25 1.5H14.5v10.25l-2.75 2.75z"/>'
    + '<path fill="none" d="M1.5 4.5h10v10M14.5 1.5l-3 3"/></svg>';

  // The site icon's speech bubble. These artists' gallery pages and the Museum have their own line; everywhere else shows the usual one.
  const ARTIST_QUOTES = {
    topovn: "You are viewing the artworks from the creator of this site himself, Potter",
    yunayuispink: "Thank you Yunayu 🩷",
    redteneri: "The one who started it all",
  };
  const MUSEUM_QUOTE = "It belongs in a museum, Potter";
  const QUOTE_MS = 4000; // the bubble's own fade-out waits 2s more
  // Greetings that stand in for the usual line, by the visitor's own date.
  function holidayQuote(now = new Date()) {
    const day = (now.getMonth() + 1) * 100 + now.getDate(); // Dec 23 is 1223
    if (day >= 1223 && day <= 1226) return "Merry Christmas, Potter";
    if (day >= 1231 || day <= 107) return "Happy New Year, Potter";
    return "";
  }
  let quote = $("#brand-quote").textContent; // the line in the bubble
  let usualQuote = holidayQuote() || quote;
  let quoteTimer = 0;
  function renderQuote() {
    const handle = state.view === "gallery" ? resolveHandle(state.artist.toLowerCase()) : "";
    const artist = Object.hasOwn(ARTIST_QUOTES, handle) ? handle : "";
    const line = artist ? ARTIST_QUOTES[artist] : state.view === "hall-of-fame" ? MUSEUM_QUOTE : usualQuote;
    if (line === quote) return;
    quote = line;
    $("#brand-quote").textContent = line;
    const tip = $(".brand-tip");
    clearTimeout(quoteTimer);
    if (tip.classList.contains("is-open")) {
      // Closes at once, so the fade-out never shows the next line.
      tip.style.transition = "none";
      tip.classList.remove("is-open");
      void tip.offsetWidth;
      tip.style.transition = "";
    }
    if (artist && firstQuote(artist)) {
      tip.classList.add("is-open");
      quoteTimer = setTimeout(() => tip.classList.remove("is-open"), QUOTE_MS);
    }
  }

  // A click or tap on the icon opens the bubble the same way; it leads nowhere.
  $(".brand").addEventListener("click", () => {
    clearTimeout(quoteTimer);
    const tip = $(".brand-tip");
    tip.classList.add("is-open");
    quoteTimer = setTimeout(() => tip.classList.remove("is-open"), QUOTE_MS);
  });

  // An artist's line opens by itself the first time their page shows in the browser tab's visit; after that, on hover.
  const quotesShown = new Set();
  function firstQuote(artist) {
    const key = `quote-shown-${artist}`;
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, "1");
    } catch (e) {
      // Blocked storage: remembered until the page reloads.
    }
    if (quotesShown.has(artist)) return false;
    quotesShown.add(artist);
    return true;
  }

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

  // ---------- Tags ----------

  // The Gallery's Tags menu and each work's tags, from data/tags.json (tools/tag_index.py): the WD EVA02 tags plus the
  // Danbooru post's tags. It is large, so it loads once the Gallery or the viewer first needs it, after the manifest.
  let tagList = []; // { id, name, label, group, n }, most works first
  let tagGroups = []; // [key, label] of the groups that have tags
  const tagByName = new Map();
  let tagGroup = "";
  // The menu's order: sorted when a group, a search or the menu opens, then kept while tags are picked, so rows stay put.
  const tagOrder = { view: "", ids: [] };
  let viewerTagsOpen = false; // folded each time the viewer opens; kept while stepping through works
  let tagsLoad = null;

  function needTags() {
    if (!tagsLoad && items.length) tagsLoad = loadTags();
    return tagsLoad;
  }

  async function loadTags() {
    let data;
    try {
      const res = await fetch(dataUrl("data/tags.json"));
      if (!res.ok) throw new Error(res.status);
      data = await res.json();
    } catch {
      el.tagsField.hidden = true;
      return;
    }
    tagList = data.list.map(([name, group, n], id) => ({ id, name, label: name.replace(/_/g, " "), group, n }));
    for (const t of tagList) tagByName.set(t.name, t);
    tagGroups = data.groups.filter(([key]) => tagList.some((t) => t.group === key));
    tagGroup = tagGroups[0]?.[0] || "";
    for (const it of items) if (data.works[it.f]) it._g = new Set(data.works[it.f]);
    // The owner's full copy also has each tag's WD confidence, in the order of the work's tag numbers.
    if (data.scores) {
      for (const it of items) {
        const sc = data.scores[it.f];
        if (sc) it._gs = new Map(data.works[it.f].map((id, i) => [id, sc[i]]));
      }
    }
    el.tagHelpTip.textContent = `Not listed since nearly every work has these tags: ${data.omitted.join(", ")}`;
    el.tagGroups.replaceChildren(
      ...tagGroups.map(([key, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "tab");
        b.dataset.group = key;
        b.textContent = label;
        b.addEventListener("click", () => {
          tagGroup = key;
          renderTagMenu();
        });
        return b;
      }),
    );
    dropUnknownTags();
    // A tag search linked or picked before the tags arrived; the first load waits for them instead (see boot).
    if (lastFilterKey !== null && (state.tags.length || state.notTags.length)) applyFilters();
    if (el.viewer.open && viewerList[viewerIndex]) renderViewerTags(viewerList[viewerIndex]);
  }

  // Old links may name a tag the menu no longer lists.
  function dropUnknownTags() {
    if (!tagList.length) return;
    state.tags = state.tags.filter((t) => tagByName.has(t));
    state.notTags = state.notTags.filter((t) => tagByName.has(t));
  }

  // Filters "Clear all" removes: all but the category tabs, the order and the page size. It shows once there are two.
  function activeFilterCount() {
    const set = [state.q.trim(), state.artist, state.likes, state.date, state.followers, state.rating].filter(Boolean);
    return set.length + state.tags.length + state.notTags.length + state.notArtists.length;
  }

  // On phones the type buttons scroll sideways; this brings the chosen one into view.
  function showKind() {
    const b = el.kind.querySelector('[aria-checked="true"]');
    el.kind.scrollTo({ left: b.offsetLeft - (el.kind.clientWidth - b.offsetWidth) / 2 });
  }

  function clearFilters() {
    clearTimeout(searchTimer);
    Object.assign(state, { q: "", artist: "", likes: "", date: "", followers: "", rating: "", tags: [], notTags: [], notArtists: [] });
    syncControls();
    applyFilters();
    writeUrl(undefined, true); // one history step, so Back brings them all back
    el.q.focus();
  }

  function setTags(tags, notTags) {
    state.tags = tags;
    state.notTags = notTags;
    applyFilters();
    writeUrl(undefined, true);
  }

  // Picked tags as chips on their own line, the hidden ones struck through, and their number on the Tags button.
  function renderTagFilters() {
    const chip = (name, not) => {
      const label = tagByName.get(name)?.label || name.replace(/_/g, " ");
      const c = document.createElement("span");
      c.className = not ? "chip chip-not" : "chip";
      const text = document.createElement("span");
      text.className = "chip-text";
      text.textContent = label;
      const x = document.createElement("button");
      x.type = "button";
      x.setAttribute("aria-label", "Remove " + label);
      x.textContent = "✕";
      x.addEventListener("click", () => setTags(state.tags.filter((t) => t !== name), state.notTags.filter((t) => t !== name)));
      c.append(text, x);
      return c;
    };
    // Hidden artists follow the hidden tags, struck through the same way.
    const artistChip = (key) => {
      const label = "@" + (artistStats.get(resolveHandle(key))?.handle || key);
      const c = document.createElement("span");
      c.className = "chip chip-not";
      const text = document.createElement("span");
      text.className = "chip-text";
      text.textContent = label;
      const x = document.createElement("button");
      x.type = "button";
      x.setAttribute("aria-label", "Show " + label);
      x.textContent = "✕";
      x.addEventListener("click", () => {
        state.notArtists = state.notArtists.filter((h) => h !== key);
        applyFilters();
        writeUrl(undefined, true);
      });
      c.append(text, x);
      return c;
    };
    el.tagChips.replaceChildren(
      ...state.tags.map((t) => chip(t, false)),
      ...state.notTags.map((t) => chip(t, true)),
      ...state.notArtists.map(artistChip),
    );
    if (activeFilterCount() >= 2) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "clear-filters";
      clear.textContent = "Clear all";
      clear.addEventListener("click", clearFilters);
      el.tagChips.append(clear);
    }
    el.tagChips.hidden = !el.tagChips.children.length;
    const n = state.tags.length + state.notTags.length;
    el.tagsBtnLabel.textContent = n ? `Tags (${n})` : "Tags";
    el.tagsBtn.classList.toggle("has-tags", n > 0);
    if (!el.tagPop.hidden) renderTagMenu();
    const picked = n + [state.likes, state.date, state.followers, state.rating].filter(Boolean).length;
    $("#filters-btn-label").textContent = picked ? `Filters (${picked})` : "Filters";
    $("#filters-btn").classList.toggle("has-tags", picked > 0);
    $("#filters-clear").hidden = !picked;
    $("#filters-done").textContent = `Show ${plural(filtered.length === items.length ? totalWorks() : filtered.length, "work", "works")}`;
  }

  // Counts are within the current results, so the menu only offers tags that narrow them.
  function renderTagMenu() {
    const counts = new Map();
    for (const it of filtered) if (it._g) for (const id of it._g) counts.set(id, (counts.get(id) || 0) + 1);
    const find = el.tagQ.value.trim().replace(/^-/, "").trim().toLowerCase().replace(/_/g, " "); // "-tag" finds tag too
    const view = find ? "find:" + find : "group:" + tagGroup;
    if (tagOrder.view !== view) {
      tagOrder.view = view;
      tagOrder.ids = tagList
        .filter((t) => (find ? t.label.includes(find) : t.group === tagGroup))
        .sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || a.id - b.id)
        .map((t) => t.id);
    }
    const picked = (t) => state.tags.includes(t.name) || state.notTags.includes(t.name);
    const shown = tagOrder.ids.map((id) => tagList[id]).filter((t) => picked(t) || (counts.get(t.id) && counts.get(t.id) < filtered.length));

    el.tagGroups.hidden = !!find;
    for (const b of el.tagGroups.children) b.setAttribute("aria-selected", String(b.dataset.group === tagGroup));
    const keep = el.tagList.dataset.view === view ? el.tagList.scrollTop : 0;
    el.tagList.dataset.view = view;
    el.tagList.replaceChildren(...shown.map((t) => tagRow(t, counts.get(t.id) || 0)));
    if (!shown.length) {
      const li = document.createElement("li");
      li.className = "tag-empty";
      li.textContent = find ? "No tags match" : "No more tags here";
      el.tagList.append(li);
    }
    el.tagList.scrollTop = keep;
  }

  function tagRow(t, n) {
    const on = state.tags.includes(t.name);
    const off = state.notTags.includes(t.name);
    const li = document.createElement("li");
    li.dataset.name = t.name;
    li.className = on ? "on" : off ? "off" : "";
    const add = document.createElement("button");
    add.type = "button";
    add.className = "tag-add";
    add.setAttribute("aria-pressed", String(on));
    add.innerHTML = '<svg class="tag-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg><span class="tag-name"></span><span class="tag-n"></span>';
    add.querySelector(".tag-name").textContent = t.label;
    add.querySelector(".tag-n").textContent = off ? "" : numberFmt.format(n);
    add.addEventListener("click", () => toggleTag(t.name, false));
    const not = document.createElement("button");
    not.type = "button";
    not.className = "tag-not";
    not.textContent = "−";
    not.title = "Hide works with this tag";
    not.setAttribute("aria-label", "Hide works tagged " + t.label);
    not.setAttribute("aria-pressed", String(off));
    not.addEventListener("click", () => toggleTag(t.name, true));
    li.append(add, not);
    return li;
  }

  // A tag is shown, hidden or neither; picking one side drops the other.
  function toggleTag(name, not) {
    const mine = not ? state.notTags : state.tags;
    const has = mine.includes(name);
    const next = has ? mine.filter((t) => t !== name) : [...mine, name];
    const other = (not ? state.tags : state.notTags).filter((t) => t !== name);
    // Keeps the clicked row under the pointer while rows above it come and go.
    const at = () => el.tagList.querySelector(`li[data-name="${CSS.escape(name)}"]`);
    const offset = at() ? at().offsetTop - el.tagList.scrollTop : null;
    if (not) setTags(other, next);
    else setTags(next, other);
    if (offset != null && at()) el.tagList.scrollTop = at().offsetTop - offset;
  }

  function openTagMenu(open) {
    if (open === !el.tagPop.hidden) return;
    el.tagPop.hidden = !open;
    el.tagsBtn.setAttribute("aria-expanded", String(open));
    el.tagQ.value = "";
    if (!open) return;
    tagOrder.view = "";
    renderTagMenu();
    // Under its button, moved left as far as it takes to end inside the page.
    const room = el.tagChips.parentElement.getBoundingClientRect().right - el.tagsField.getBoundingClientRect().left;
    el.tagPop.style.left = Math.min(0, room - el.tagPop.offsetWidth) + "px";
    if (!$("#filters").open) el.tagQ.focus(); // in the phone panel the keyboard would cover the tags
  }

  // The work's tags under the viewer's buttons, grouped as in the menu; each one searches the Gallery for it.
  function renderViewerTags(it) {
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

  function showGallery(changes) {
    Object.assign(state, changes);
    state.view = "gallery";
    syncControls();
    showView();
    applyFilters();
    writeUrl(undefined, true);
    window.scrollTo({ top: 0 });
  }

  // ---------- Shared card pieces ----------

  function badge(text, play, extra) {
    const b = document.createElement("span");
    b.className = "badge" + (extra ? " " + extra : "");
    if (play) {
      b.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1l7 4-7 4z"/></svg>');
    }
    b.append(text);
    return b;
  }

  // Whether a click on an open dialog landed on the page behind it.
  function isOutside(dialog, { clientX: x, clientY: y }) {
    const r = dialog.getBoundingClientRect();
    return x < r.left || x > r.right || y < r.top || y > r.bottom;
  }

  // Opens with `open` on a plain click; a click asking for a new tab or window follows the link.
  function openOnClick(a, open) {
    a.addEventListener("click", (ev) => {
      if (ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
      ev.preventDefault();
      open();
    });
  }

  // A card's open area: a link to the work, which opens in the viewer on a plain click.
  function makeHit(open) {
    const a = document.createElement("a");
    a.className = "card-hit";
    openOnClick(a, open);
    return a;
  }

  // The work's address in the whole Gallery; an early work has none and links to its picture.
  const workHref = (it) => (it._early ? it.e.full : `?work=${encodeURIComponent(it.f)}#gallery`);

  // Puts the work's or artist's link (linkFor) after the card's open button, or takes it off a recycled card.
  function setArtistLink(card, it) {
    const link = linkFor(it);
    let a = card.querySelector(".card-link");
    card.classList.toggle("has-link", !!link);
    if (!link) return a?.remove();
    if (!a) {
      a = document.createElement("a");
      a.className = "card-link";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      card.querySelector(".card-hit").after(a);
    }
    a.href = link.url;
    a.textContent = link.text;
    a.setAttribute("aria-label", link.label);
  }

  function cardLabel(it) {
    return (
      `Work by @${it.a}` +
      (it.v != null ? `, about ${fmtLikes(it.v)} likes` : "") +
      (it.k === "anim" ? ", " + kindLabel(it).toLowerCase() : "") +
      (it.l ? ", lost tweet" : "") +
      (pickSet.has(it.f) ? ", in My Personal Favorite" : "")
      // + (hmarksEditable && inH(it) ? ", in H" : "") // H marks are turned off, see below
    );
  }

  // ---------- My Personal Favorite ----------
  // The list lives in data/picks.json. It can only be changed through tools/serve.py, the owner's
  // local server, which marks data/picks.json with an X-Malfoid-Edit header and accepts PUT /api/picks.
  // Everywhere else (GitHub Pages, a plain static server) and in the visitor view, picks are read-only.

  const HEART_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.6-4.6-9.5-9.3C1.1 7.8 3.2 4 6.9 4c2.1 0 3.5 1.1 5.1 3.1C13.6 5.1 15 4 17.1 4c3.7 0 5.8 3.8 4.4 7.2-1.9 4.7-9.5 9.3-9.5 9.3z"/></svg>';
  let picks = []; // filenames, newest pick first
  let pickSet = new Set();
  let picksEditable = false;
  let pickSave = Promise.resolve();

  async function loadPicks() {
    try {
      const res = await fetch("data/picks.json", { cache: "no-store" });
      if (!res.ok) return;
      picksEditable = !visitorView && res.headers.get("X-Malfoid-Edit") === "1"; // the visitor view looks read-only
      const data = await res.json();
      setPicks(data.picks);
    } catch (err) {
      // No picks file: the list is simply empty.
    }
  }

  function setPicks(list) {
    picks = Array.isArray(list) ? list.filter((f) => typeof f === "string") : [];
    pickSet = new Set(picks);
  }

  // A heart button for the owner, or a small read-only heart on picked works for everyone else.
  function makePick() {
    if (picksEditable) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pick-btn";
      b.innerHTML = HEART_SVG;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (b._item) togglePick(b._item);
      });
      return b;
    }
    const s = document.createElement("span");
    s.className = "pick-badge";
    s.innerHTML = HEART_SVG;
    return s;
  }

  function setPick(pickEl, it) {
    pickEl._item = it;
    const on = pickSet.has(it.f);
    if (pickEl.tagName === "BUTTON") {
      pickEl.setAttribute("aria-pressed", String(on));
      pickEl.setAttribute("aria-label", on ? "Remove from My Personal Favorite" : "Add to My Personal Favorite");
    } else {
      pickEl.hidden = !on;
    }
    pickEl.parentElement?.classList.toggle("has-pick", picksEditable || on);
  }

  function refreshPicks() {
    for (const pickEl of document.querySelectorAll(".pick-btn, .pick-badge")) if (pickEl._item) setPick(pickEl, pickEl._item);
    for (const hit of document.querySelectorAll(".card-hit")) if (hit._item) hit.setAttribute("aria-label", cardLabel(hit._item));
    renderPickShelf(true);
    if (state.kind === "pick") applyFilters();
    if (el.viewer.open) renderViewerPick(viewerList[viewerIndex]);
  }

  function togglePick(it) {
    const before = picks.slice();
    setPicks(pickSet.has(it.f) ? picks.filter((f) => f !== it.f) : [it.f, ...picks]);
    refreshPicks();
    const body = JSON.stringify({ picks });
    pickSave = pickSave
      .then(async () => {
        const res = await fetch("api/picks", { method: "PUT", headers: { "Content-Type": "application/json" }, body });
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      })
      .catch(async (err) => {
        console.error("Couldn't save My Personal Favorite:", err);
        // Fall back to whatever the server holds, or to the list before this change.
        try {
          const res = await fetch("api/picks", { cache: "no-store" });
          setPicks(res.ok ? (await res.json()).picks : before);
        } catch {
          setPicks(before);
        }
        refreshPicks();
      });
  }

  // ---------- Local full-size files ----------
  // tools/serve.py says whether it serves full-size files from a folder on this machine, and if so which files are in
  // it: the gallery then shows only those works. Without a folder, every work but the private H folder's shows, and
  // full-size files come from the online copy. A folder holding __H.txt changes the speech bubble's line and
  // hides My Contributions and the pages in H_HIDDEN_VIEWS. Archive
  // Activity tracks the owner's whole collection, so a folder without ___A.txt (a cloner's own images) hides it; the
  // section starts hidden and shows everywhere else.
  const H_QUOTE = "Caught you gooning, Potter";
  async function loadLocalMedia() {
    let activity = true;
    try {
      if (!onLocalhost) return;
      const res = await fetch("api/media", { cache: "no-store" });
      const body = res.ok ? await res.json() : {};
      localMedia = body.local === true;
      if (localMedia && Array.isArray(body.files)) localFiles = new Set(body.files);
      if (localMedia && body.h === true) {
        usualQuote = H_QUOTE;
        renderQuote();
        $(".brand-tip").classList.add("is-h");
        hiddenViews = H_HIDDEN_VIEWS;
        for (const a of document.querySelectorAll("a[data-view]")) if (hiddenViews.includes(a.dataset.view)) a.hidden = true;
        $("#my-ideas").hidden = true;
      }
      activity = !localMedia || body.a === true;
      if (res.ok) setupFolderChip(body);
    } catch {
      localMedia = false;
    } finally {
      $("#timeline").hidden = !activity;
    }
  }

  // The chip beside the admin toggle names the folder; clicking it opens the computer's own folder window.
  function setupFolderChip(body) {
    const btn = document.getElementById("folder-chip");
    if (!btn || visitorView) return;
    const name = body.local && body.name ? body.name : "Choose folder";
    btn.querySelector(".folder-chip-name").textContent = name;
    btn.setAttribute("aria-label", body.local ? `Images folder: ${name}` : name);
    btn.title = body.pick ? "Change images folder" : "Change the folder on the computer running the server";
    btn.disabled = !body.pick;
    btn.hidden = false;
    btn.addEventListener("click", async () => {
      btn.setAttribute("aria-busy", "true");
      try {
        const res = await fetch("api/media/choose", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        const out = await res.json().catch(() => ({}));
        if (res.ok && out.name) {
          location.reload();
          return;
        }
        if (out.error) btn.title = out.error;
      } catch {
        // The server stopped: leave the chip as it was.
      }
      btn.removeAttribute("aria-busy");
    });
  }

  // ---------- Owner's settings (local only) ----------
  // The owner's server names any extra ratings. GitHub Pages is never asked.
  async function loadSettings() {
    if (visitorView || !onLocalhost) return;
    try {
      const res = await fetch("api/settings", { cache: "no-store" });
      if (!res.ok) return;
      const { ratings } = await res.json();
      for (const [key, name] of Object.entries(ratings || {})) {
        if (Object.hasOwn(RATING_NAMES, key)) continue; // already offered to everyone
        RATING_NAMES[key] = name;
        el.rating.add(new Option(name, key), el.rating.querySelector('option[value="none"]'));
      }
    } catch {
      // A plain static server: no extra ratings.
    }
  }

  // ---------- H marks ----------
  // Turned off now that the H sorting is done; uncomment this block and its call sites (search "H marks") to bring it back.
  // // On the owner's local server (tools/serve.py), an H button under each heart works like the heart: it is on for works
  // // in the private H folder, or marked to go there, and a click turns it off or on. Main-folder works turned on are
  // // listed under "marks", H-folder works turned off under "unmarks", in data/private/h_marks.json through
  // // PUT /api/hmarks; tools/private/move_h_marked.py then moves them across and rebuilds. Visitors never see it.

  // let hmarkSet = new Set(); // main-folder works to move into H
  // let unmarkSet = new Set(); // H-folder works to move back to the main folder
  // let hmarksEditable = false;
  // let hmarkSave = Promise.resolve();

  // async function loadHMarks() {
  //   if (visitorView || !onLocalhost) return;
  //   try {
  //     const res = await fetch("api/hmarks", { cache: "no-store" });
  //     if (!res.ok || res.headers.get("X-Malfoid-Edit") !== "1") return;
  //     setHMarks(await res.json());
  //     hmarksEditable = true;
  //   } catch {
  //     // A plain static server: no marks.
  //   }
  // }

  // function setHMarks(data) {
  //   const strings = (list) => new Set(Array.isArray(list) ? list.filter((f) => typeof f === "string") : []);
  //   hmarkSet = strings(data?.marks);
  //   unmarkSet = strings(data?.unmarks);
  // }

  // // Whether the work is in H once the marks are moved.
  // function inH(it) {
  //   return it.j === 1 ? !unmarkSet.has(it.f) : hmarkSet.has(it.f);
  // }

  // function makeHMark() {
  //   const b = document.createElement("button");
  //   b.type = "button";
  //   b.className = "hmark-btn";
  //   b.textContent = "H";
  //   b.hidden = !hmarksEditable;
  //   b.addEventListener("click", (e) => {
  //     e.stopPropagation();
  //     if (b._item) toggleHMark(b._item);
  //   });
  //   return b;
  // }

  // function setHMark(b, it) {
  //   if (!b) return;
  //   b._item = it;
  //   b.hidden = !hmarksEditable;
  //   const on = inH(it);
  //   b.setAttribute("aria-pressed", String(on));
  //   b.setAttribute("aria-label", on ? "Remove from H" : "Add to H");
  //   b.title = on ? "Remove from H" : "Add to H";
  // }

  // function refreshHMarks() {
  //   for (const b of document.querySelectorAll(".hmark-btn")) if (b._item) setHMark(b, b._item);
  //   for (const hit of document.querySelectorAll(".card-hit")) if (hit._item) hit.setAttribute("aria-label", cardLabel(hit._item));
  // }

  // function toggleHMark(it) {
  //   const before = { marks: [...hmarkSet], unmarks: [...unmarkSet] };
  //   const set = it.j === 1 ? unmarkSet : hmarkSet;
  //   if (set.has(it.f)) set.delete(it.f);
  //   else set.add(it.f);
  //   refreshHMarks();
  //   const body = JSON.stringify({ marks: [...hmarkSet], unmarks: [...unmarkSet] });
  //   hmarkSave = hmarkSave
  //     .then(async () => {
  //       const res = await fetch("api/hmarks", { method: "PUT", headers: { "Content-Type": "application/json" }, body });
  //       if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  //     })
  //     .catch(async (err) => {
  //       console.error("Couldn't save the H mark:", err);
  //       try {
  //         const res = await fetch("api/hmarks", { cache: "no-store" });
  //         setHMarks(res.ok ? await res.json() : before);
  //       } catch {
  //         setHMarks(before);
  //       }
  //       refreshHMarks();
  //     });
  // }

  // ---------- Comic and Doodle tags ----------
  // The build marks comics ("c") from tools/detect_comics.py and doodles ("m") from tools/detect_doodles.py.
  // On the owner's local server (tools/serve.py) the viewer's tags are toggles; corrections go to data/comics.json
  // and data/doodles.json through PUT /api/comics and /api/doodles and reach the published manifests at the next
  // build. Everywhere else the tags are read-only.

  function tagEditor({ api, key, list, label, kind }) {
    const tag = { key, label, editable: false, fix: { [list]: new Set(), art: new Set() } };
    let saving = Promise.resolve();

    tag.load = async () => {
      if (visitorView || !onLocalhost) return; // the API only exists on the owner's server; the visitor view shows the published tags
      try {
        const res = await fetch(api, { cache: "no-store" });
        if (!res.ok || res.headers.get("X-Malfoid-Edit") !== "1") return;
        const data = await res.json();
        for (const k of [list, "art"]) tag.fix[k] = new Set(Array.isArray(data?.[k]) ? data[k].filter((f) => typeof f === "string") : []);
        tag.editable = true;
      } catch {
        // A plain static server: no corrections to apply.
      }
    };

    // Corrections not yet built into the manifest win over it.
    tag.apply = () => {
      for (const it of items) {
        if (tag.fix[list].has(it.f)) it[key] = 1;
        else if (tag.fix.art.has(it.f)) delete it[key];
      }
    };

    function refresh(it) {
      if (state.kind === kind) applyFilters();
      if (el.viewer.open && viewerList[viewerIndex] === it) {
        const b = el.viewerTags.querySelector(`.badge-toggle[data-tag="${key}"]`);
        if (b) b.setAttribute("aria-pressed", String(!!it[key]));
      }
    }

    function toggle(it) {
      const before = { on: new Set(tag.fix[list]), art: new Set(tag.fix.art), value: it[key] };
      const on = !it[key];
      if (on) it[key] = 1;
      else delete it[key];
      tag.fix[on ? list : "art"].add(it.f);
      tag.fix[on ? "art" : list].delete(it.f);
      refresh(it);
      const body = JSON.stringify({ [list]: [...tag.fix[list]], art: [...tag.fix.art] });
      saving = saving
        .then(async () => {
          const res = await fetch(api, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
          if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        })
        .catch((err) => {
          console.error(`Couldn't save the ${label} tag:`, err);
          tag.fix[list] = before.on;
          tag.fix.art = before.art;
          if (before.value) it[key] = before.value;
          else delete it[key];
          refresh(it);
        });
    }

    // The viewer's badge: a toggle on the owner's server, else shown only on tagged works.
    tag.badge = (it) => {
      if (!tag.editable) return it[key] ? badge(label, false) : null;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "badge badge-toggle";
      b.dataset.tag = key;
      b.textContent = label;
      b.setAttribute("aria-pressed", String(!!it[key]));
      b.addEventListener("click", () => toggle(it));
      return b;
    };
    return tag;
  }

  const TAGS = [
    // In the viewer's tags in this order, after Artwork and before the file name.
    tagEditor({ api: "api/doodles", key: "m", list: "doodle", label: "Doodle", kind: "doodle" }),
    tagEditor({ api: "api/comics", key: "c", list: "comic", label: "Comic", kind: "comic" }),
  ];

  // ---------- Virtualized grid ----------
  // Renders only the cards near the viewport, so thousands of works stay fast.

  // ---------- Clips on cards ----------
  // Short clips play, muted and looping, on every card in sight. The video lies over the card's picture, which stays for
  // the viewer to fly from, and shows once it runs; where the browser won't play it, the picture remains.
  const LOOP_UNDER = 16; // seconds, so clips of up to 15 play; longer clips show as pictures, also in Home's wall and the Museum
  const loopsOnCard = (it) => it.k === "anim" && VIDEO_EXTS.has(it.x) && it.s < LOOP_UNDER;
  // The badge of a clip that waits to be opened; one that plays on its card needs none.
  const clipBadge = (it) => (it.k !== "anim" || (loopsOnCard(it) && !reduceMotion.matches) ? null : badge(it.x === "gif" ? "GIF" : "Video", true));
  const cardClips = new IntersectionObserver((entries) => {
    for (const { target: img, isIntersecting } of entries) {
      if (!isIntersecting) img._video?.pause();
      else if (!reduceMotion.matches) {
        img._video ||= addClip(img);
        img._video.play().catch(() => { });
      }
    }
  });

  function addClip(img) {
    const video = document.createElement("video");
    video.className = "card-clip";
    video.muted = video.loop = video.playsInline = true;
    video.tabIndex = -1;
    video.setAttribute("aria-hidden", "true");
    video.addEventListener("playing", () => video.classList.add("ready"), { once: true });
    video.src = img._clip;
    img.after(video);
    return video;
  }

  // Gives a card's picture the clip of the work it shows, or none; grid cards are reused for other works.
  function setClip(img, it) {
    const clip = loopsOnCard(it) ? mediaUrl(it) : "";
    if (clip === (img._clip || "")) return;
    img._clip = clip;
    cardClips.unobserve(img);
    if (img._video) {
      img._video.pause();
      img._video.removeAttribute("src"); // lets go of the file
      img._video.load();
      img._video.remove();
      img._video = null;
    }
    if (clip) cardClips.observe(img);
  }

  const phone = window.matchMedia("(max-width: 640px)");
  // How many of `total` rows show after `opened` presses of Show more, starting with `times` the usual rows; a single row
  // is never held back.
  function rowsToShow(total, opened, times = 1) {
    const { first, step } = phone.matches ? MORE_ROWS_PHONE : MORE_ROWS;
    const rows = first * times + opened * step;
    return total <= rows + 1 ? total : rows;
  }

  function moreButton(onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn place-more";
    b.textContent = "Show more";
    b.hidden = true;
    b.addEventListener("click", onClick);
    return b;
  }

  // `rowLimit` turns the rows a list fills into the rows shown; `onMeasure` hears how many works that leaves out.
  // With `rowHeight` the cards keep their pictures' shapes, in rows near that height that fill the width; without it they
  // are all alike.
  function makeVirtualGrid({ container, isActive, onOpen, rowLimit = (total) => total, onMeasure, rowHeight }) {
    const cards = new Map(); // item index -> element
    const cardPool = [];
    let list = [];
    let rows = []; // [{y, h, start, end, cells: [{x, w}]}]
    let cols = 1;
    let cellW = 0;
    let cellH = 0;
    let gap = 12;
    let frame = 0;
    // Where the grid starts on the page, read when needed: what sits above it (On This Day's other months) can change height.
    const pageTop = () => container.getBoundingClientRect().top + window.scrollY;

    function measure() {
      const width = container.clientWidth;
      gap = width < 640 ? 8 : 12;
      if (rowHeight) return measureShapes(width);
      const minCell = width < 640 ? 150 : 210;
      cols = Math.max(2, Math.floor((width + gap) / (minCell + gap)));
      cellW = (width - gap * (cols - 1)) / cols;
      cellH = Math.round(cellW * CELL_RATIO);
      rows = [];
      let y = 0;
      const shown = Math.min(list.length, rowLimit(Math.ceil(list.length / cols)) * cols);
      for (let i = 0; i < shown; i += cols) {
        const end = Math.min(list.length, i + cols);
        rows.push({ y, h: cellH, start: i, end, cells: Array.from({ length: end - i }, (_, k) => ({ x: k * (cellW + gap), w: cellW })) });
        y += cellH + gap;
      }
      container.style.height = Math.max(0, y - gap) + "px";
      onMeasure?.(list.length - shown);
    }

    function measureShapes(width) {
      cellH = rowHeight();
      const widest = Math.max(1, width / (cellH * 0.6)); // only shapes beyond this and half as wide as tall are cropped
      const heightOf = (shapes) => (width - gap * (shapes.length - 1)) / shapes.reduce((sum, s) => sum + s, 0);
      const filled = []; // [{h, shapes}]
      let shapes = [];
      const close = (h) => {
        filled.push({ h, shapes });
        shapes = [];
      };
      for (const it of list) {
        const shape = Math.min(Math.max(it.w / it.h || 1, 0.5), widest);
        // A row ends before this work when that leaves it nearer the height asked for than taking the work in would.
        if (shapes.length && heightOf(shapes) * heightOf([...shapes, shape]) < cellH * cellH) close(heightOf(shapes));
        shapes.push(shape);
        if (heightOf(shapes) <= cellH) close(heightOf(shapes));
      }
      if (shapes.length) close(cellH); // the last row keeps its height and may end early
      rows = [];
      let y = 0;
      let start = 0;
      for (const { h, shapes } of filled.slice(0, rowLimit(filled.length))) {
        let x = 0;
        const cells = shapes.map((shape) => {
          const cell = { x, w: shape * h };
          x += cell.w + gap;
          return cell;
        });
        rows.push({ y, h, start, end: (start += shapes.length), cells });
        y += h + gap;
      }
      container.style.height = Math.max(0, y - gap) + "px";
      onMeasure?.(list.length - start);
    }

    function makeCard() {
      const node = document.createElement("div");
      node.className = "card";
      const hit = makeHit(() => onOpen(Number(node.dataset.index), list, hit));
      const img = document.createElement("img");
      img.alt = "";
      img.decoding = "async";
      img.addEventListener("load", () => img.classList.add("ready"));
      const badges = document.createElement("span");
      badges.className = "badges";
      const meta = document.createElement("span");
      meta.className = "card-meta";
      const handle = document.createElement("span");
      handle.className = "card-handle";
      const likes = document.createElement("span");
      likes.className = "card-likes";
      meta.append(handle, likes);
      hit.append(img, badges, meta);
      node.append(hit, makePick()); // H marks: , makeHMark()
      return node;
    }

    function fillCard(node, index, { x, w }, { y, h }) {
      const it = list[index];
      node.dataset.index = index;
      const hit = node.firstChild;
      const img = hit.firstChild;
      const src = thumbUrl(it);
      if (img.getAttribute("src") !== src) {
        img.classList.remove("ready");
        img.src = src;
      }
      setClip(img, it);
      hit._item = it;
      hit.href = workHref(it);
      hit.setAttribute("aria-label", cardLabel(it));
      setPick(node.querySelector(".pick-btn, .pick-badge"), it);
      // setHMark(node.querySelector(".hmark-btn"), it); // H marks
      setArtistLink(node, it);
      node.querySelector(".card-handle").textContent = "@" + it.a;
      node.querySelector(".card-likes").textContent = it.v != null ? "♥ " + fmtLikes(it.v) : "";
      const badges = node.querySelector(".badges");
      badges.replaceChildren();
      const waiting = clipBadge(it);
      if (waiting) badges.append(waiting);
      if (it.l) badges.append(badge("Lost tweet", false, "badge-lost"));
      if (it.z) badges.append(badge("X", false, "badge-hidden")); // owner's local view only (tools/serve.py)
      node.style.width = w + "px";
      node.style.height = h + "px";
      node.style.transform = `translate(${x}px, ${y}px)`;
    }

    function recycleAll() {
      for (const [k, n] of cards) (n.remove(), cardPool.push(n), cards.delete(k));
    }

    function firstRowAt(y) {
      let lo = 0;
      let hi = rows.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (rows[mid].y + rows[mid].h < y) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }

    function render() {
      frame = 0;
      if (!isActive() || !rows.length) {
        recycleAll();
        return;
      }
      const pad = (cellH + gap) * OVERSCAN;
      const top = pageTop();
      const from = window.scrollY - top - pad;
      const to = window.scrollY - top + window.innerHeight + pad;
      const wantCards = new Map();
      for (let r = firstRowAt(from); r < rows.length && rows[r].y <= to; r++) {
        const row = rows[r];
        for (let i = row.start; i < row.end; i++) wantCards.set(i, [row.cells[i - row.start], row]);
      }
      for (const [k, n] of cards) if (!wantCards.has(k)) (n.remove(), cardPool.push(n), cards.delete(k));
      const frag = document.createDocumentFragment();
      for (const [i, [cell, row]] of wantCards) {
        let n = cards.get(i);
        if (!n) {
          n = cardPool.pop() || makeCard();
          cards.set(i, n);
          frag.append(n);
        }
        fillCard(n, i, cell, row);
      }
      container.append(frag);
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(render);
    }

    function setData(newList) {
      list = newList;
      measure();
      recycleAll();
      render();
    }

    function relayout() {
      if (!isActive()) return;
      measure();
      render();
    }

    function scrollToIndex(index) {
      const row = rows.find((r) => index >= r.start && index < r.end) || { y: 0, h: 0 };
      const y = pageTop() + row.y;
      if (y < window.scrollY + 70 || y + row.h > window.scrollY + window.innerHeight) window.scrollTo({ top: y - 90 });
    }

    function focusIndex(index) {
      const n = cards.get(index);
      if (n) n.firstChild.focus({ preventScroll: true });
    }

    window.addEventListener("scroll", schedule, { passive: true });
    new ResizeObserver(relayout).observe(container);
    const shows = (index) => rows.some((r) => index >= r.start && index < r.end);
    return { setData, schedule, relayout, scrollToIndex, focusIndex, shows };
  }

  // The size sliders over Gallery, Shuffle, On This Day and Artists, each kept for the next visit.
  function sizeSlider(input, key, apply) {
    try {
      input.value = localStorage.getItem(key) || 100;
    } catch { }
    input.addEventListener("input", () => {
      try {
        localStorage.setItem(key, input.value);
      } catch { }
      apply();
    });
    return input;
  }
  const gallerySize = sizeSlider($("#gallery-size"), "gallerySize", () => grid.relayout());
  const shuffleSize = sizeSlider($("#shuffle-size"), "shuffleSize", () => shuffleGrid.relayout());
  const daySize = sizeSlider($("#day-size"), "daySize", () => dayShown.forEach((m) => m.grid.relayout()));
  const artRowHeight = (slider) => ((phone.matches ? 170 : 220) * slider.value) / 100;
  const sizeArtists = () => el.artists.style.setProperty("--artist-w", ((phone.matches ? 115 : 165) * artistSize.value) / 100 + "px");
  const artistSize = sizeSlider($("#artist-size"), "artistSize", sizeArtists);
  phone.addEventListener("change", sizeArtists);
  sizeArtists();

  // The gallery grid holds one page; the viewer steps through every filtered work, across pages.
  const grid = makeVirtualGrid({
    container: el.grid,
    isActive: () => state.view === "gallery",
    onOpen: (i, list, btn) => openViewer(pageStart + i, galleryCards, btn),
    rowHeight: () => artRowHeight(gallerySize),
  });
  const shuffleGrid = makeVirtualGrid({
    container: el.shuffleGrid,
    isActive: () => state.view === "shuffle",
    onOpen: (i, list, btn) => openViewer(i, list, btn),
    rowHeight: () => artRowHeight(shuffleSize),
  });

  // The week picker: Monday-to-Sunday weeks of the date posted on Twitter, newest first.
  function buildShuffleWeeks() {
    const options = [...new Set(items.map(postedWeek))]
      .filter((w) => w >= SHUFFLE_WEEKS_FROM)
      .sort()
      .reverse()
      .map((w) => new Option(weekLabel(w), w));
    el.shuffleWeek.replaceChildren(el.shuffleWeek.options[0], ...options);
  }

  // Pick artists first so every work in the set has a different creator.
  function drawShuffle() {
    const seed = state.seed;
    if (![...el.shuffleWeek.options].some((o) => o.value === state.week)) state.week = "";
    el.shuffleWeek.value = state.week;
    const byArtist = new Map();
    for (const it of items) {
      if (state.week && postedWeek(it) !== state.week) continue;
      if (it.t && tweetPages.get(it.t)[0] !== it) continue; // a tweet takes one card, its first image; the viewer shows the rest
      let group = byArtist.get(it._al);
      if (!group) byArtist.set(it._al, (group = []));
      group.push(it);
    }
    const picks = [...byArtist.entries()]
      .map(([key, group]) => ({ key, rank: artistRank(key, seed), group }))
      .sort((a, b) => a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .slice(0, SHUFFLE_SIZE)
      .map(({ group }) => group.reduce((best, it) => (!best || randomRank(it, seed) < randomRank(best, seed) ? it : best), null));
    // A phone shows the first of them, unless its address opens one of the others: a link made on a wider screen.
    const linked = itemByFile.get(new URLSearchParams(location.search).get("work"));
    const inRest = linked && picks.slice(SHUFFLE_PHONE_SIZE).some((it) => it === linked || (it.t && it.t === linked.t));
    shuffleList = picks
      .slice(0, phone.matches && !inRest ? SHUFFLE_PHONE_SIZE : SHUFFLE_SIZE)
      .sort((a, b) => randomRank(a, seed) - randomRank(b, seed) || (a.f < b.f ? -1 : 1))
      .map(asCard);
    tweetLists.add(shuffleList);
    const n = shuffleList.length;
    $("#shuffle-count").textContent = `Showing ${plural(n, "shuffled artwork", "shuffled artworks")} from ${plural(n, "unique artist", "unique artists")}`;
  }

  function renderShuffle() {
    drawShuffle();
    shuffleGrid.setData(shuffleList);
  }

  // The Shuffle button: the cards on screen gather into a deck, the deck riffles, and the new set is dealt from it.
  function reshuffle() {
    if (dealing.has(el.shuffleGrid)) return;
    state.seed = newSeed();
    writeUrl(undefined, true);
    if (reduceMotion.matches) return renderShuffle();
    drawShuffle();
    dealGrid(el.shuffleGrid, picturesReady(shuffleList.slice(0, 24)), () => shuffleGrid.setData(shuffleList));
  }

  // ---------- Card shuffles ----------
  // Shuffle's grid gathers, riffles and deals; Home's rows sweep into a stack at their middle and burst out to both
  // sides. Either takes about 1.1 s. A card turns over by its back, laid over its face, showing or going as it is edge-on.
  const DEAL_EASE = "cubic-bezier(0.2, 0, 0, 1)";
  const dealing = new Set(); // the grids and rows being shuffled
  const finished = (anims) => Promise.all(anims.map((a) => a.finished)).catch(() => { });
  // Resolves once the works' thumbnails can be drawn, or after a moment on a slow connection.
  const picturesReady = (works) => Promise.race([
    Promise.allSettled(works.map((it) => {
      const img = new Image();
      img.src = thumbUrl(it);
      return img.decode();
    })),
    new Promise((done) => setTimeout(done, 800)),
  ]);

  function addBacks(cards) {
    return cards.map((card) => {
      const back = document.createElement("span");
      back.className = "card-back";
      card.append(back);
      return back;
    });
  }
  function endDeal(cards, backs, anims) {
    for (const a of anims) a.cancel();
    for (const b of backs) b.remove();
    for (const c of cards) c.style.zIndex = "";
  }
  // Turns a card over between two transforms; `edge` is the part of the way at which it is edge-on.
  function turnCard(card, back, frames, edge, toBack, timing) {
    const o = { ...timing, fill: "both" };
    return [
      card.animate(frames, o),
      back.animate([{ opacity: +!toBack }, { opacity: +!toBack, offset: edge }, { opacity: +toBack, offset: edge }, { opacity: +toBack }], o),
    ];
  }

  async function dealGrid(box, ready, swap) {
    dealing.add(box);
    box.classList.add("dealing");
    const onView = () => [...box.children].filter((c) => onScreen(c.getBoundingClientRect()));
    const step = (cards, total) => total / Math.max(1, cards.length - 1);
    // The deck lies at the middle of the grid's part on screen; the cards are seen from straight above it.
    const deckOf = (cards) => {
      const r = box.getBoundingClientRect();
      const y = (Math.max(r.top, topbar.offsetHeight) + Math.min(r.bottom, innerHeight)) / 2;
      box.style.perspectiveOrigin = `50% ${y - r.top}px`;
      return cards.map((c, i) => {
        const b = c.getBoundingClientRect();
        const lift = i * Math.min(1.5, 12 / cards.length);
        c.style.zIndex = i + 1;
        return { base: c.style.transform, x: r.left + r.width / 2 - b.left - b.width / 2 + lift, y: y - b.top - b.height / 2 - lift };
      });
    };
    // Grid cards sit in place by their transform, so every move is added to it.
    const at = ({ base }, x, y, z, turn, flip) => ({ transform: `${base} translate3d(${x}px, ${y}px, ${z}px) rotateZ(${turn}deg) rotateY(${flip}deg)` });

    const old = onView();
    let deck = deckOf(old);
    const oldBacks = addBacks(old);
    const gather = old.flatMap((c, i) => turnCard(c, oldBacks[i], [at(deck[i], 0, 0, 0, 0, 0), at(deck[i], deck[i].x, deck[i].y, 0, 0, 180)],
      0.5, true, { duration: 240, delay: i * step(old, 56), easing: "cubic-bezier(0.5, 0, 0.2, 1)" }));
    await finished(gather);
    await ready;
    endDeal(old, oldBacks, gather);

    swap();
    const cards = onView();
    deck = deckOf(cards);
    const backs = addBacks(cards);
    const riffle = cards.flatMap((c, i) => {
      const { x, y } = deck[i];
      const side = i % 2 ? 1 : -1;
      const home = at(deck[i], x, y, 0, 0, 180);
      const o = { duration: 230, delay: i * step(cards, 35), fill: "both" };
      return [
        c.animate([home, at(deck[i], x + side * c.offsetWidth * 0.56, y, 0, side * 7, 180), home], { ...o, easing: "ease-in-out" }),
        backs[i].animate({ opacity: [1, 1] }, o),
      ];
    });
    await finished(riffle);
    // The top card of the deck leaves first.
    const out = cards.flatMap((c, i) => {
      const { x, y } = deck[i];
      return turnCard(c, backs[i], [
        at(deck[i], x, y, 0, 0, 180),
        { ...at(deck[i], x * 0.42, y * 0.42 - 30, 190, x > 0 ? -9 : 9, 100), offset: 0.5 },
        at(deck[i], 0, 0, 0, 0, 0),
      ], 0.55, false, { duration: 320, delay: (cards.length - 1 - i) * step(cards, 160), easing: DEAL_EASE });
    });
    await finished(out);
    endDeal(cards, backs, [...riffle, ...out]);
    box.classList.remove("dealing");
    dealing.delete(box);
  }

  // Everything moves sideways only: without perspective a turning card just narrows, and never changes height.
  async function burstRow(track, ready, swap) {
    dealing.add(track);
    track.classList.add("dealing");
    const slide = (x, flip) => ({ transform: `translateX(${x}px) rotateY(${flip}deg)` });
    const onView = () => {
      const r = track.getBoundingClientRect();
      return [...track.querySelectorAll(".shelf-card")].filter((c) => {
        const b = c.getBoundingClientRect();
        return b.right > r.left && b.left < r.right;
      });
    };
    // Each card's way to the stack (x), and how near the row's edge it sits (far: 0 in the middle, 1 at either edge
    // or past it), which times both sides alike. The further a card flies, the higher it lies.
    const stackOf = (cards) => {
      const r = track.getBoundingClientRect();
      const spots = cards.map((c) => {
        const b = c.getBoundingClientRect();
        const x = r.left + r.width / 2 - b.left - b.width / 2;
        return { c, x, far: Math.min(1, Math.abs(x) / Math.max(1, (r.width - b.width) / 2)) };
      });
      [...spots].sort((a, b) => Math.abs(a.x) - Math.abs(b.x)).forEach((s, n) => {
        s.c.style.zIndex = n + 1;
        s.x += (n - (cards.length - 1) / 2) * 2;
      });
      return spots;
    };

    const old = onView();
    let stack = stackOf(old);
    const oldBacks = addBacks(old);
    const gather = old.flatMap((c, i) => turnCard(c, oldBacks[i], [slide(0, 0), slide(stack[i].x, 180)], 0.5, true,
      { duration: 310, delay: stack[i].far * 45, easing: "cubic-bezier(0.6, 0, 0.3, 1)" }));
    await finished(gather);
    await ready;
    endDeal(old, oldBacks, gather);

    swap();
    const cards = onView();
    stack = stackOf(cards);
    const backs = addBacks(cards);
    // The top of the stack flies furthest and leaves first.
    const out = cards.flatMap((c, i) => turnCard(c, backs[i], [slide(stack[i].x, 180), slide(0, 0)], 0.5, false,
      { duration: 520, delay: 40 + (1 - stack[i].far) * 117, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }));
    await finished(out);
    endDeal(cards, backs, out);
    track.classList.remove("dealing");
    dealing.delete(track);
  }

  // A row of buttons that scroll to blocks further down the page, given as [name, block]; hidden when there is only one.
  function fillJumpTabs(nav, targets) {
    nav.hidden = targets.length < 2;
    nav.replaceChildren(
      ...targets.map(([name, target]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "toggle-btn";
        b.textContent = name;
        b.addEventListener("click", () => target.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" }));
        return b;
      }),
    );
  }

  // ---------- On This Day ----------
  // Works posted on today's day of the month (or the day picked by the calendar button) since ON_THIS_DAY_FROM, by the
  // visitor's own clock, one shelf per month, newest first. One card per tweet, as in Shuffle; the Order applies inside every month, and the viewer steps through them all.
  el.daySort.append(...[...el.sort.options].map((o) => o.cloneNode(true)));
  const dayMonthName = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }); // "Sept 2026"
  const dayHeadName = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }); // "24 Sept 2026"
  const localMonth = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const dayMonths = new Map(); // "YYYY-MM" -> {section, name, title, grid, start, size, opened}, kept so each month's grid is made once
  let dayShown = []; // the months on the page, top to bottom
  let dayDate = new Date(); // the latest date, up to today, with the day of the month the page shows; named in its title
  const dayTitleFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }); // "20 Dec"
  const viewTitle = (view) => (view === "onthisday" ? `On This Day (${dayTitleFmt.format(dayDate)})` : VIEW_TITLES[view]);
  let dayTimer = 0;
  let dayDealt = ""; // the day and order on the page; its months stay as far open as they were until these change

  function dayMonth(key) {
    if (dayMonths.has(key)) return dayMonths.get(key);
    const section = document.createElement("section");
    section.className = "shelf";
    const head = document.createElement("div");
    head.className = "shelf-head";
    const title = document.createElement("h2");
    const name = dayMonthName.format(new Date(+key.slice(0, 4), +key.slice(5) - 1, 1));
    head.append(title);
    const box = document.createElement("div");
    box.className = "grid";
    const m = { section, name, title, start: 0, size: 0, opened: 0 }; // opened: presses of Show more; title names the shown day, set on each render
    m.grid = makeVirtualGrid({
      container: box,
      isActive: () => state.view === "onthisday" && section.isConnected,
      onOpen: (i, list, btn) => openViewer(m.start + i, dayList, btn),
      rowLimit: (total) => rowsToShow(total, m.opened),
      onMeasure: (left) => (more.hidden = !left),
      rowHeight: () => artRowHeight(daySize),
    });
    const more = moreButton(() => {
      m.opened++;
      m.grid.relayout();
    });
    section.append(head, box, more);
    dayMonths.set(key, m);
    return m;
  }

  // The month grid holding a slot of dayList, opened as far as that slot, and the slot's place in it.
  function daySlot(index) {
    const m = dayShown.find((m) => index >= m.start && index < m.start + m.size);
    if (!m) return { grid: null, local: -1 };
    const local = index - m.start;
    // The viewer steps through every work, so it can close on one Show more still held back.
    for (let tries = m.size; tries > 0 && !m.grid.shows(local); tries--) {
      m.opened++;
      m.grid.relayout();
    }
    return { grid: m.grid, local };
  }

  // The day picker: the days 1 to 31, seven to a row, and Today to go back to today's.
  el.dayPickDays.append(
    ...Array.from({ length: 31 }, (_, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.day = b.textContent = String(i + 1);
      return b;
    }),
  );

  // The picker opens to the right of its button, shifted left just enough to keep the page margin on screen.
  function setDayPick(open) {
    el.dayPickBtn.setAttribute("aria-expanded", String(open));
    el.dayPickMenu.hidden = !open;
    if (!open) return;
    // Layout sizes, since the menu is still scaled by its opening animation; never past the left margin either.
    const margin = el.dayPick.closest(".hero").getBoundingClientRect().left;
    const left = el.dayPick.getBoundingClientRect().left;
    const over = left + el.dayPickMenu.offsetWidth - (document.documentElement.clientWidth - margin);
    el.dayPickMenu.style.left = over > 0 ? `${-Math.min(over, left - margin)}px` : "";
  }

  // Today's day is kept as 0, so the page moves on with the calendar.
  const setDay = (day) => (state.day = day === new Date().getDate() ? 0 : day);

  // The page at one date ("YYYY-MM-DD"): its day of the month, scrolled to its month.
  function openDate(key) {
    setDay(Number(key.slice(8)));
    enterView("onthisday");
    writeUrl(undefined, true);
    const month = dayMonths.get(key.slice(0, 7));
    if (dayShown.includes(month)) month.section.scrollIntoView();
    else window.scrollTo({ top: 0 });
  }

  function pickDay(day) {
    setDay(day);
    setDayPick(false);
    el.dayPickBtn.focus();
    renderOnThisDay();
    writeUrl(undefined, true);
  }

  function renderOnThisDay() {
    const now = new Date();
    const day = state.day || now.getDate();
    // Step back from this month to the latest one that has had this day already.
    dayDate = new Date(now.getFullYear(), now.getMonth(), day);
    for (let back = 1; dayDate > now || dayDate.getDate() !== day; back++) dayDate = new Date(now.getFullYear(), now.getMonth() - back, day);
    if (state.view === "onthisday") $("#hero-title").textContent = viewTitle("onthisday");
    for (const b of el.dayPickDays.children) {
      b.setAttribute("aria-pressed", String(Number(b.dataset.day) === day));
      b.classList.toggle("today", Number(b.dataset.day) === now.getDate());
    }
    el.dayPickBtn.classList.toggle("picked", state.day > 0);
    const byMonth = new Map();
    for (const it of items.slice().sort(workOrder(state.daySort, daySeed))) {
      if (!it.p || (it.t && tweetPages.get(it.t)[0] !== it)) continue;
      const posted = new Date(it.p);
      if (posted.getDate() !== day || posted < ON_THIS_DAY_FROM) continue;
      const month = localMonth(posted);
      if (!byMonth.has(month)) byMonth.set(month, []);
      byMonth.get(month).push(asCard(it));
    }
    const months = [...byMonth.keys()].sort().reverse();
    dayShown = months.map(dayMonth);
    const dealt = [day, state.daySort, state.daySort === "shuffle" && daySeed].join();
    if (dealt !== dayDealt) for (const m of dayMonths.values()) m.opened = 0;
    dayDealt = dealt;
    el.dayMonths.replaceChildren(...dayShown.map((m) => m.section));
    fillJumpTabs(el.dayJump, dayShown.map((m) => [m.name, m.section]));
    dayList = [];
    months.forEach((month, i) => {
      const list = byMonth.get(month);
      Object.assign(dayShown[i], { start: dayList.length, size: list.length });
      dayShown[i].title.textContent = dayHeadName.format(new Date(+month.slice(0, 4), +month.slice(5) - 1, day));
      dayList.push(...list);
      dayShown[i].grid.setData(list);
    });
    tweetLists.add(dayList);
    el.dayEmpty.hidden = dayList.length > 0;
    // Deal the next day's works at local midnight.
    clearTimeout(dayTimer);
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    dayTimer = setTimeout(renderOnThisDay, midnight - Date.now());
  }

  // ---------- Post text ----------
  // tools/fetch_texts.py caches each live tweet's text and the build writes data/texts.json, keyed by tweet ID.
  // Only the gallery's search and the viewer use it, so it loads when one of them opens; an open viewer fills in once it
  // arrives.

  let postTexts = {};
  // The same texts folded for search (see foldSearch), keyed by tweet ID.
  let searchTexts = new Map();

  let textsLoad = null;
  function needTexts() {
    if (!textsLoad && items.length) textsLoad = loadTexts();
  }

  async function loadTexts() {
    try {
      const res = await fetch(dataUrl("data/texts.json"));
      if (!res.ok) return;
      postTexts = await res.json();
    } catch {
      return;
    }
    searchTexts = new Map(Object.entries(postTexts).map(([id, text]) => [id, foldSearch(text)]));
    if (el.viewer.open && viewerList[viewerIndex]) renderPostText(viewerList[viewerIndex]);
    // A search typed or linked before the texts arrived now also finds works by their post text.
    if (state.q.trim()) applyFilters();
  }

  // Links, @mentions and #hashtags, linked the way the tweet links them. A hashtag needs a letter, so "#1" stays text.
  const POST_TOKEN_RE = /(https?:\/\/\S+)|(?<![\w@])@(\w{1,15})|(?<![\w&#])#(?=[\p{N}_]*\p{L})([\p{L}\p{M}\p{N}_]+)/gu;

  function linkedText(text) {
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of text.matchAll(POST_TOKEN_RE)) {
      let label = m[0];
      let href;
      if (m[1]) href = label = label.replace(/[.,;:!?'")\]}>]+$/, ""); // punctuation after a link is prose
      else if (m[2]) href = `https://x.com/${m[2]}`;
      else href = `https://x.com/hashtag/${encodeURIComponent(m[3])}`;
      frag.append(text.slice(last, m.index));
      const a = document.createElement("a");
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = label;
      frag.append(a);
      last = m.index + label.length;
    }
    frag.append(text.slice(last));
    return frag;
  }

  // Long posts start clamped to a few lines; "Show more" appears only when the text overflows.
  function renderPostText(it) {
    const text = it.n || (!it._early && !it.l && it.t ? postTexts[it.t] : "");
    el.viewerPost.hidden = !text;
    el.viewerText.replaceChildren(text ? linkedText(text) : "");
    setPostExpanded(false);
    el.viewerTranslation.hidden = !it.tn;
    el.viewerTranslationText.textContent = it.tn || "";
  }

  function setPostExpanded(open) {
    el.viewerText.classList.toggle("clamped", !open);
    el.viewerTextMore.setAttribute("aria-expanded", String(open));
    el.viewerTextMore.textContent = open ? "Show less" : "Show more";
    fitPostText();
  }

  function fitPostText() {
    if (el.viewerPost.hidden || el.viewerTextMore.getAttribute("aria-expanded") === "true") return;
    el.viewerTextMore.hidden = el.viewerText.scrollHeight <= el.viewerText.clientHeight + 1;
  }

  // Also measures once the dialog opens, since a closed dialog has no layout.
  new ResizeObserver(fitPostText).observe(el.viewerText);
  el.viewerTextMore.addEventListener("click", () => setPostExpanded(el.viewerTextMore.getAttribute("aria-expanded") !== "true"));

  // ---------- Viewer ----------

  function openViewer(index, list = viewerList, from = null, push = true) {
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

  function closeViewer() {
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
  function finishLeaving() {
    leavingViewer = false;
    writeUrl();
    requestAnimationFrame(() => (history.scrollRestoration = "auto"));
  }

  // ---------- Viewer open and close motion ----------
  // Opening, the clicked card's picture grows into place; closing, the picture shrinks back into the
  // card that shows it once the page has scrolled there. With no such card on screen it just fades.
  const FLY_MS = 200;
  const FLY_EASE = "cubic-bezier(0.2, 0, 0, 1)";
  let flight = null; // the open flight, cut short if the viewer closes first
  let closingPicture = null; // where the picture was as the viewer closed

  // The part of a box that a picture fitted with object-fit: contain fills.
  function containRect(r, [nw, nh]) {
    if (!nw || !nh) return r;
    const s = Math.min(r.width / nw, r.height / nh);
    return new DOMRect(r.left + (r.width - nw * s) / 2, r.top + (r.height - nh * s) / 2, nw * s, nh * s);
  }

  const onScreen = (r) => r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;

  // A card picture on screen showing this work, ready to fly to or from.
  function cardPicture(it, img = null) {
    const srcs = it.e ? [it.e.thumb, it.e.full] : [thumbUrl(it)];
    const fits = (n) => (n._item === it || srcs.includes(n.getAttribute("src"))) && n.complete && n.naturalWidth && onScreen(n.getBoundingClientRect());
    if (img) return fits(img) ? img : null;
    return [...document.querySelectorAll("main img")].find(fits) || null; // the Museum's stand-in names its work itself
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
      const card = cardPicture(c.it);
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
          : state.view === "heatmap" && viewerBase === placeList ? placeGrid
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
    } else if (viewerReturnFocus && viewerReturnFocus.isConnected) {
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

  function earlyAlt(it) {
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
    let slot = own >= 0 ? own : page.t ? tweetSlot(page.t) : -1;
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
    const pages = (it?.t && tweetPages.get(it.t)) || [];
    const whole = pages.length > 0 && pages.map((p) => wholes.get(p.f)).find((w) => w && viewerBase.includes(w));
    return whole ? [whole, ...pages] : pages;
  }

  // A bundled tweet's slot: where its first card sits in the list.
  const tweetSlot = (t) => viewerBase.findIndex((it) => it.t === t);

  // Where a step lands, as [slot, work], or null past either end. A bundled tweet stands at its first card's slot:
  // a step goes through its images before leaving that slot, stepping back onto it lands on its last image, and
  // its other cards further down the list are passed over. An image keeps its own slot when the list has it.
  function stepTarget(dir) {
    const it = viewerList[viewerIndex];
    const pages = bundledPages(it);
    const k = pages.indexOf(it) + dir;
    let from = pages.length ? tweetSlot(it.t) : -1;
    if (from < 0) from = viewerIndex;
    if (pages.length && k >= 0 && k < pages.length) {
      const own = viewerBase.indexOf(pages[k]);
      return [own >= 0 ? own : from, pages[k]];
    }
    for (let j = from + dir; j >= 0 && j < viewerBase.length; j += dir) {
      const into = bundledPages(viewerBase[j]);
      if (!into.length) return [j, viewerBase[j]];
      if (tweetSlot(viewerBase[j].t) !== j) continue;
      const page = dir < 0 ? into[into.length - 1] : into[0];
      const own = viewerBase.indexOf(page);
      return [own >= 0 ? own : j, page];
    }
    return null;
  }

  // Opens the viewer on a work in a slot of a list. A tweet's later image takes the tweet's slot in a copy,
  // so the list itself stays as it is.
  function openInSlot(base, j, it, push = true) {
    let list = base;
    if (base[j] !== it) {
      list = base.slice();
      list[j] = it;
    }
    openViewer(j, list, null, push);
    viewerBase = base;
  }

  // Where a work's file sits in a list: its own slot, or on a list of tweets its tweet's slot. -1 when absent.
  function slotOf(list, file) {
    const i = list.findIndex((it) => it.f === file);
    if (i >= 0 || !(tweetLists.has(list) || pieceOf.has(file))) return i;
    const t = itemByFile.get(file)?.t;
    return t ? list.findIndex((it) => it.t === t) : -1;
  }

  // The first idea's artwork opens in the viewer like any card; that pair hides if the work leaves the archive.
  function renderViewerPick(it) {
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
  function pictureSize(img) {
    if (img.naturalWidth && img.naturalHeight) return [img.naturalWidth, img.naturalHeight];
    return [Number(img.dataset.w) || 0, Number(img.dataset.h) || 0];
  }
  function onPicture(img, x, y) {
    const size = pictureSize(img);
    if (!size[0] || !size[1]) return true;
    const r = containRect(img.getBoundingClientRect(), size);
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  // Clicking the dark area around the media closes the viewer. A touch gesture that moved, and any tap
  // in the full-screen view, is handled by the gestures below instead.
  let suppressClick = false;
  el.viewerMedia.addEventListener("click", (e) => {
    if (suppressClick || el.viewer.classList.contains("immersive")) {
      suppressClick = false;
      return;
    }
    const t = e.target;
    if (t === el.viewerMedia || (t instanceof HTMLImageElement && !onPicture(t, e.clientX, e.clientY))) closeViewer();
  });

  // ---------- Viewer touch gestures ----------
  // Touch only; the mouse keeps the arrows and clicks. One finger swipes sideways to step through works
  // and drags down to close. A tap on the picture opens the full-screen view (the picture alone, on black),
  // where a tap brings the details back and a double tap zooms in on that spot, or back out.
  // Two fingers pinch to zoom, which opens the full-screen view too; zoomed in, one finger pans.
  const ZOOM_MAX = 5;
  const DOUBLE_TAP_ZOOM = 2.5;
  const TAP_MS = 300;
  const TAP_SLOP = 10; // px a finger may wander and still tap
  const DOUBLE_TAP_MS = 260;
  const SWIPE_STEP = 60; // px sideways that step to the next work
  const SWIPE_FLICK = 0.4; // px/ms: a quick flick steps sooner
  const SLIDE_GAP = 16; // px between the picture and its neighbour sliding in beside it
  const SLIDE_MS = 240; // a released swipe, which carries on at the finger's pace and eases off
  const SLIDE_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
  const STEP_MS = 315; // a step from rest by the arrows or keys, which picks up and eases off
  const STEP_EASE = "cubic-bezier(0.65, 0, 0.35, 1)";
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const DISMISS_DIST = 110; // px down that close the viewer
  const DISMISS_SPEED = 0.6; // px/ms: a quick flick closes it sooner
  const touches = new Map(); // pointerId -> { x, y }
  let zoom = { s: 1, x: 0, y: 0 };
  let gesture = null;
  let lastTap = null;
  let tapTimer = 0;

  const viewerImg = () => el.viewerMedia.querySelector("img");
  const viewerClip = () => el.viewerMedia.querySelector("img, video");
  const isImmersive = () => el.viewer.classList.contains("immersive");
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function setImmersive(on) {
    clearTimeout(tapTimer);
    lastTap = null;
    el.viewer.classList.toggle("immersive", on);
    resetZoom(false);
  }

  // The picture at normal size: the centre of its box (the whole stage, as images use object-fit: contain),
  // the box size and the fitted picture size. Offsets ignore the zoom transform, unlike getBoundingClientRect.
  function fit(img) {
    const r = el.viewerMedia.getBoundingClientRect();
    const W = img.offsetWidth;
    const H = img.offsetHeight;
    const [nw, nh] = img instanceof HTMLImageElement ? pictureSize(img) : [img.videoWidth, img.videoHeight];
    const k = nw && nh ? Math.min(W / nw, H / nh) : 1;
    return { cx: r.left + img.offsetLeft + W / 2, cy: r.top + img.offsetTop + H / 2, W, H, w: (nw || W) * k, h: (nh || H) * k };
  }

  function applyZoom(media, animate) {
    media.classList.toggle("settle", !!animate);
    media.style.transform = zoom.s === 1 ? "" : `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`;
  }

  // Zoom to scale s keeping the point of the picture that sits under (px, py) at the given zoom under it,
  // without letting the picture's edges come away from the stage's.
  function zoomAt(f, s, px, py, from) {
    s = clamp(s, 1, ZOOM_MAX);
    const qx = (px - f.cx - from.x) / from.s;
    const qy = (py - f.cy - from.y) / from.s;
    const mx = Math.max(0, (s * f.w - f.W) / 2);
    const my = Math.max(0, (s * f.h - f.H) / 2);
    zoom = { s, x: clamp(px - f.cx - s * qx, -mx, mx), y: clamp(py - f.cy - s * qy, -my, my) };
  }

  function resetZoom(animate) {
    zoom = { s: 1, x: 0, y: 0 };
    const media = viewerClip();
    if (media) applyZoom(media, animate);
  }

  // Back to rest after a drag that didn't step or close.
  function settle() {
    const media = viewerClip();
    if (media) applyZoom(media, true);
    el.viewer.style.removeProperty("--dismiss");
    dropPeek(true);
  }

  // ---------- Swipe carousel ----------
  // While a finger swipes, the work a step would land on rides in beside the picture as its preview. On letting
  // go the two slide on together: the picture out, the new work in from where its preview was.
  let peek = null; // { dir, it, node, w } the neighbour beside the picture

  const slideWidth = () => el.viewerMedia.clientWidth + SLIDE_GAP;
  // A picture leaving the stage holds its last frame until it is removed.
  const slide = (node, from, to, { duration = SLIDE_MS, easing = SLIDE_EASE, fill = "none" } = {}) =>
    node.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration, easing, fill });

  // Lays a passing picture over the stage in the box the shown work has, unmoved by its transform.
  function ghost(node, box) {
    node.classList.add("viewer-ghost");
    for (const k of ["left", "top", "width", "height"]) node.style[k] = box[k] + "px";
    el.viewerMedia.append(node);
    return node;
  }
  const boxOf = (media) => ({ left: media.offsetLeft, top: media.offsetTop, width: media.offsetWidth, height: media.offsetHeight });

  function showPeek(dir, it, media, dx) {
    if (!it || reduceMotion.matches) return dropPeek(false);
    if (peek?.dir !== dir || peek.it !== it) {
      dropPeek(false);
      const img = document.createElement("img");
      img.alt = "";
      img.src = it._early ? it.e.thumb : thumbUrl(it);
      peek = { dir, it, node: ghost(img, boxOf(media)), w: slideWidth() };
    }
    peek.node.style.transform = `translateX(${dx + dir * peek.w}px)`;
  }

  // Sends the neighbour back off the stage, or away at once.
  function dropPeek(animate) {
    if (!peek) return;
    const { node, dir, w } = peek;
    peek = null;
    if (!animate) return node.remove();
    const from = new DOMMatrix(getComputedStyle(node).transform).m41;
    slide(node, from, dir * w, { duration: 220, fill: "forwards" }).onfinish = () => node.remove();
  }

  // Steps with the picture and its neighbour sliding on together, from where a finger let go or from rest for the
  // arrows and keys. A step taken mid-slide first lands the one running.
  function slideStep(dir, dx = 0, target = stepTarget(dir)) {
    if (!target) return;
    finishSlides();
    const old = viewerClip();
    const box = old && boxOf(old);
    const w = peek?.w || slideWidth();
    peek = null; // the step clears the stage, preview and all
    openInSlot(viewerBase, ...target);
    if (!old || reduceMotion.matches) return;
    if (old instanceof HTMLVideoElement) old.pause();
    const pace = dx ? {} : { duration: STEP_MS, easing: STEP_EASE };
    slide(ghost(old, box), dx, -dir * w, { ...pace, fill: "forwards" }).onfinish = () => old.remove();
    const media = viewerClip();
    if (media) slide(media, dx + dir * w, 0, pace);
  }

  // A new touch catches up with any slide still running.
  function finishSlides() {
    for (const a of el.viewerMedia.getAnimations({ subtree: true })) a.finish();
  }

  function pinchStart() {
    const [a, b] = [...touches.values()];
    return { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, from: null };
  }

  el.viewerMedia.addEventListener("pointerdown", (e) => {
    if (touches.size === 0) suppressClick = false; // a moved gesture leaves no click behind to clear it
    if (e.pointerType === "mouse") return;
    if (touches.size === 0) finishSlides();
    el.viewerMedia.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) {
      // The target is kept from here: once captured, later events name the stage instead.
      gesture = { kind: "pending", target: e.target, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, from: { ...zoom }, vy: 0, ty: e.timeStamp, y: e.clientY };
    } else if (touches.size === 2 && viewerImg()) {
      suppressClick = true;
      el.viewer.style.removeProperty("--dismiss");
      if (!isImmersive()) setImmersive(true);
      else applyZoom(viewerImg()); // drop any half-done swipe offset
      dropPeek(false);
      gesture = pinchStart();
    }
  });

  el.viewerMedia.addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId) || !gesture) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const media = viewerClip();
    if (!media) return;
    if (gesture.kind === "pinch") {
      if (touches.size < 2) return;
      const [a, b] = [...touches.values()];
      const f = fit(media);
      // The layout may just have changed to the full-screen view, so the starting zoom is taken on the first move.
      gesture.from ||= { ...zoom };
      const s = gesture.from.s * (Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0);
      // Anchor the point that was under the fingers' midpoint at the start, wherever the midpoint has moved.
      zoomAt(f, s, gesture.mx, gesture.my, gesture.from);
      const mx = (a.x + b.x) / 2 - gesture.mx;
      const my = (a.y + b.y) / 2 - gesture.my;
      const lx = Math.max(0, (zoom.s * f.w - f.W) / 2);
      const ly = Math.max(0, (zoom.s * f.h - f.H) / 2);
      zoom.x = clamp(zoom.x + mx, -lx, lx);
      zoom.y = clamp(zoom.y + my, -ly, ly);
      applyZoom(media);
      return;
    }
    const dx = e.clientX - gesture.x0;
    const dy = e.clientY - gesture.y0;
    if (e.timeStamp > gesture.ty) {
      gesture.vy = (e.clientY - gesture.y) / (e.timeStamp - gesture.ty);
      gesture.y = e.clientY;
      gesture.ty = e.timeStamp;
    }
    if (gesture.kind === "pending") {
      if (Math.hypot(dx, dy) < TAP_SLOP) return;
      suppressClick = true;
      gesture.kind =
        zoom.s > 1 ? "pan"
          : Math.abs(dx) > Math.abs(dy) ? "swipe"
            : dy > 0 ? "dismiss"
              : "none";
    }
    if (gesture.kind === "pan") {
      const f = fit(media);
      const lx = Math.max(0, (zoom.s * f.w - f.W) / 2);
      const ly = Math.max(0, (zoom.s * f.h - f.H) / 2);
      zoom = { s: zoom.s, x: clamp(gesture.from.x + dx, -lx, lx), y: clamp(gesture.from.y + dy, -ly, ly) };
      applyZoom(media);
    } else if (gesture.kind === "swipe") {
      const dir = dx > 0 ? -1 : 1;
      const target = stepTarget(dir);
      media.classList.remove("settle");
      media.style.transform = `translateX(${target ? dx : dx / 4}px)`; // the first and last works resist
      showPeek(dir, target?.[1], media, dx);
    } else if (gesture.kind === "dismiss") {
      const y = Math.max(0, dy);
      const p = Math.min(1, y / (window.innerHeight * 0.5));
      media.classList.remove("settle");
      media.style.transform = `translateY(${y}px) scale(${1 - p * 0.2})`;
      el.viewer.style.setProperty("--dismiss", String(p));
    }
  });

  function endTouch(e) {
    if (!touches.delete(e.pointerId) || !gesture) return;
    if (gesture.kind === "pinch") {
      if (touches.size === 1) {
        // One finger stays down: carry on as a pan from where it is.
        const [p] = [...touches.values()];
        gesture = { kind: zoom.s > 1 ? "pan" : "none", x0: p.x, y0: p.y, t0: e.timeStamp, from: { ...zoom }, vy: 0, ty: e.timeStamp, y: p.y };
      } else if (touches.size === 0) {
        gesture = null;
        if (zoom.s < 1.05) resetZoom(true);
      }
      return;
    }
    if (touches.size) return;
    const g = gesture;
    gesture = null;
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (e.type === "pointercancel") return settle();
    if (g.kind === "pending") {
      if (e.timeStamp - g.t0 < TAP_MS) onTap(e, g.target);
    } else if (g.kind === "swipe") {
      const dir = dx < 0 ? 1 : -1;
      const flick = Math.abs(dx) > TAP_SLOP * 2 && Math.abs(dx) / (e.timeStamp - g.t0) > SWIPE_FLICK;
      if ((Math.abs(dx) > SWIPE_STEP || flick) && stepTarget(dir)) slideStep(dir, dx);
      else settle();
    } else if (g.kind === "dismiss") {
      if (dy > DISMISS_DIST || (g.vy > DISMISS_SPEED && dy > 30)) closeViewer();
      else settle();
    }
  }
  el.viewerMedia.addEventListener("pointerup", endTouch);
  el.viewerMedia.addEventListener("pointercancel", endTouch);

  function onTap(e, target) {
    const img = viewerImg();
    if (!img) return; // videos keep their own controls
    if (!isImmersive()) {
      // On the picture: full screen. Beside it: the click handler closes the viewer, as with the mouse.
      if (target === img && onPicture(img, e.clientX, e.clientY)) {
        suppressClick = true;
        setImmersive(true);
      }
      return;
    }
    if (lastTap && e.timeStamp - lastTap.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
      clearTimeout(tapTimer);
      lastTap = null;
      if (zoom.s > 1) resetZoom(true);
      else {
        zoomAt(fit(img), DOUBLE_TAP_ZOOM, e.clientX, e.clientY, zoom);
        applyZoom(img, true);
      }
      return;
    }
    lastTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    tapTimer = setTimeout(() => setImmersive(false), DOUBLE_TAP_MS);
  }

  // Each work starts at normal size; the close resets the rest.
  function resetGestures() {
    touches.clear();
    gesture = null;
    peek = null; // the new work's render clears the stage
    zoom = { s: 1, x: 0, y: 0 };
    el.viewer.style.removeProperty("--dismiss");
  }

  // ---------- Home: shelves ----------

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
      const cur = byTweet.get(it.t);
      if (!cur || it.i < cur.i) byTweet.set(it.t, it);
    }
    return [...byTweet.values()];
  }

  // Lost Gems and Overlooked Gems (admin view only): one shelf pool each, and the tweets behind their gallery filter.
  function buildGems(tweets) {
    if (!adminView) return;
    const settled = tweets.filter((it) => (!it.p || Date.now() - it.p >= SETTLE_MS) && !COMIC_DUBBERS.has(it._al));
    shelfPools.lostgems = lostGems(settled.filter((it) => !it.q));
    shelfPools.overlooked = settled.filter((it) => {
      const fo = artistStats.get(it._al).followers;
      return fo >= OVERLOOKED_MIN_FOLLOWERS && it.v < fo * OVERLOOKED_RATIO;
    });
    for (const k of Object.keys(GEM_FILTERS)) gemTweets[k] = new Set(shelfPools[k].map((it) => it.t));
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

  function renderPickShelf(keepScroll) {
    drawPicks();
    $("#my-pick").hidden = !shelves.pick.length && !picksEditable;
    renderShelf("pick", keepScroll);
  }

  function renderShelf(name, keepScroll) {
    const track = $(`#${name}-track`);
    const list = shelves[name];
    const scroll = track.scrollLeft;
    track.replaceChildren();
    // A glide still running would carry the new cards off the start; only dropping the track's box ends it.
    track.style.display = "none";
    void track.offsetWidth;
    track.style.display = "";
    track.scrollTo({ left: 0, behavior: "instant" });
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

  function updateShelfButtons(track) {
    const shelf = track.closest(".shelf");
    const [prev, next] = shelf.querySelectorAll(".shelf-btn");
    prev.disabled = track.scrollLeft <= 2;
    next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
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
      gallerySeed = newSeed();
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
    let frame = 0;
    track.addEventListener(
      "scroll",
      () => {
        if (!frame) frame = requestAnimationFrame(() => ((frame = 0), updateShelfButtons(track)));
      },
      { passive: true }
    );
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
  // Two rows of the owner's favorites behind the title, one per artist, drawn afresh on every load: only works posted
  // from WALL_FROM on, and never one kept from visitors, so the owner's own view hangs nothing they can't see.
  const WALL_FROM = "2026-09-22";
  const WALL_SIZE = 36;
  const WALL_ROW_MIN = 12; // a short row repeats its works to stay wider than the screen
  const homeWall = $("#home-wall");

  // A clip starts as its picture. The playing video takes that place once it runs, so nothing blinks, and it stops
  // while out of sight. Where the browser won't play it, the picture stays.
  const wallClips = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (target.tagName === "VIDEO") {
        if (isIntersecting) target.play().catch(() => { });
        else target.pause();
      } else if (isIntersecting && !reduceMotion.matches) {
        wallClips.unobserve(target);
        startWallClip(target);
      }
    }
  });

  function startWallClip(img) {
    const video = document.createElement("video");
    video.muted = video.loop = video.playsInline = true;
    video.poster = img.dataset.src;
    video.style.aspectRatio = `${img.getAttribute("width")} / ${img.getAttribute("height")}`; // the picture's, so the row keeps its length
    video.addEventListener("playing", () => {
      img.replaceWith(video);
      wallClips.observe(video);
    }, { once: true });
    video.src = img.dataset.clip;
    video.play().catch(() => { });
  }

  function buildHomeWall() {
    const byArtist = new Map();
    for (const it of seededShuffle(picks.map((f) => itemByFile.get(f)).filter(Boolean), newSeed())) {
      if (it.z || it.j || postedDay(it) < WALL_FROM || byArtist.has(it._al)) continue;
      byArtist.set(it._al, it);
    }
    const works = [...byArtist.values()].slice(0, WALL_SIZE);
    homeWall.classList.toggle("empty", works.length < 2);
    if (works.length < 2) return;
    homeWall.replaceChildren(...[0, 1].map((r) => {
      const own = works.filter((_, i) => i % 2 === r);
      const row = document.createElement("div");
      row.className = "home-wall-row";
      const set = Array.from({ length: Math.ceil(WALL_ROW_MIN / own.length) }, () => own).flat();
      // Three copies: the row drifts by one of them and starts over unseen.
      row.append(...[...set, ...set, ...set].map((it) => {
        const img = document.createElement("img");
        img.alt = "";
        img.width = it.w;
        img.height = it.h;
        img.decoding = "async";
        img.style.aspectRatio = `${it.w} / ${it.h}`; // holds its place in the row before it loads
        img.dataset.src = thumbUrl(it);
        if (it.k === "anim" && it.s < LOOP_UNDER) img.dataset.clip = mediaUrl(it);
        return img;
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
        for (const img of homeWall.querySelectorAll("img[data-clip]")) wallClips.observe(img);
      });
    }, { root: homeWall, rootMargin: "0px 300px" });
    for (const img of homeWall.querySelectorAll("img")) near.observe(img);
  }
  new IntersectionObserver(([e]) => homeWall.classList.toggle("still", !e.isIntersecting)).observe(homeWall);

  // ---------- Home: Archive Activity ----------

  const timeline = { daily: [], weekly: [], mode: "posted", summary: null };
  const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayKey = (ms) => dayKeyFmt.format(new Date(ms));
  const DAY = 864e5;
  const keyMs = (k) => Date.parse(k + "T00:00:00Z");
  const keyIso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const longDay = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const dateDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const fmtKey = (k) => shortDay.format(new Date(keyMs(k)));
  const fmtKeyLong = (k) => longDay.format(new Date(keyMs(k)));
  const round1 = (n) => Math.round(n * 10) / 10;
  // The day a work was posted, on the site's clock; "" when unknown.
  const postedDay = (it) => (it._pd ??= it.p ? dayKey(it.p) : "");
  // The Monday that starts a day's Monday-to-Sunday week.
  const mondayOf = (k) => keyIso(keyMs(k) - ((new Date(keyMs(k)).getUTCDay() + 6) % 7) * DAY);
  // The week a work was posted, by its Monday; "" when unknown.
  const postedWeek = (it) => (it._pw ??= postedDay(it) ? mondayOf(postedDay(it)) : "");
  // "Nov 16 – 22", or "Oct 26 – Nov 1" across a month.
  const weekLabel = (start) => {
    const end = keyIso(keyMs(start) + 6 * DAY);
    return `${fmtKey(start)} – ${start.slice(0, 7) === end.slice(0, 7) ? end.slice(8).replace(/^0/, "") : fmtKey(end)}`;
  };
  // Calendar months as "YYYY-MM", on the site's clock.
  const thisMonth = () => dayKey(Date.now()).slice(0, 7);
  const shiftMonth = (m, n) => keyIso(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).slice(0, 7);
  const monthName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  // Phones show "Nov 2026", so a picked month fits the Posted select in its one-row filters (the 640px breakpoint in styles.css).
  const monthShort = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const phoneFilters = window.matchMedia("(max-width: 640px)");
  // The Gallery "Posted" filter's months: each one from the timeline's start to this one, oldest first.
  function postedMonths() {
    const out = [];
    for (let m = TIMELINE_START.slice(0, 7); m <= thisMonth(); m = shiftMonth(m, 1)) out.push(m);
    return out;
  }
  // A "Posted" range as [first day, day after]: a rolling range from ROLLING_RANGES, PRE_REDTENERI, or "YYYY-MM" a calendar month.
  function dateRange(name) {
    if (name === PRE_REDTENERI) return ["0000-01-01", REDTENERI_DAY];
    if (Object.hasOwn(ROLLING_RANGES, name)) {
      const [newest, oldest] = ROLLING_RANGES[name];
      const today = keyMs(dayKey(Date.now()));
      return [keyIso(today - (oldest - 1) * DAY), keyIso(today - (newest - 2) * DAY)];
    }
    if (/^\d{4}-\d{2}$/.test(name)) return [`${name}-01`, `${shiftMonth(name, 1)}-01`];
    return null;
  }
  function buildDateOptions() {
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

  function buildTimeline() {
    // Every work counts, videos included, so the totals match the site header.
    const works = items.map((it) => ({ artist: it._al, post: it.t || it.f, posted: dayKey(postedMs(it) || it.d), saved: dayKey(it.d) }));

    const firstSeen = new Map();
    for (const work of works) {
      const f = firstSeen.get(work.artist);
      if (!f || work.posted < f) firstSeen.set(work.artist, work.posted);
    }

    const days = new Map();
    const day = (k) => {
      if (!days.has(k)) days.set(k, { date: k, posted: 0, saved: 0, posts: new Set(), artists: new Set() });
      return days.get(k);
    };
    for (const work of works) {
      const d = day(work.posted);
      d.posted++;
      d.posts.add(work.post);
      d.artists.add(work.artist);
      day(work.saved).saved++;
    }
    const keys = [...days.keys()].sort();
    const last = keys[keys.length - 1];
    // The chart starts at the first day with art on or after the start date.
    const from = keys.find((k) => k >= TIMELINE_START) || TIMELINE_START;
    for (let t = keyMs(from); t <= keyMs(last); t += DAY) day(keyIso(t));
    const count = (k, f) => (days.has(k) ? days.get(k)[f] : 0);
    const avg7 = (k, f) => {
      let sum = 0;
      for (let i = 0; i < 7; i++) sum += count(keyIso(keyMs(k) - i * DAY), f);
      return round1(sum / 7);
    };
    timeline.daily = [...days.values()]
      .filter((d) => d.date >= from)
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((d) => ({
        date: d.date,
        posted: d.posted,
        saved: d.saved,
        posted_avg7: avg7(d.date, "posted"),
        saved_avg7: avg7(d.date, "saved"),
        posts: d.posts.size,
        artists: d.artists.size,
        new_artists: [...d.artists].filter((a) => firstSeen.get(a) === d.date).length,
      }));

    // Monday-to-Sunday weeks, newest first.
    const weeks = new Map();
    const week = (k) => {
      if (!weeks.has(k)) weeks.set(k, { start: k, posted: 0, saved: 0, posts: new Set(), artists: new Set(), fresh: new Set() });
      return weeks.get(k);
    };
    for (const work of works) {
      if (work.posted >= TIMELINE_START) {
        const w = week(mondayOf(work.posted));
        w.posted++;
        w.posts.add(work.post);
        w.artists.add(work.artist);
        if (firstSeen.get(work.artist) === work.posted) w.fresh.add(work.artist);
      }
      if (work.saved >= TIMELINE_START) week(mondayOf(work.saved)).saved++;
    }
    timeline.weekly = [...weeks.values()]
      .sort((a, b) => (a.start < b.start ? 1 : -1))
      .map((w) => {
        const span = Math.min(7, Math.round((keyMs(last) - keyMs(w.start)) / DAY) + 1);
        return {
          start: w.start,
          end: keyIso(keyMs(w.start) + 6 * DAY),
          posted: w.posted,
          perDay: round1(w.posted / span),
          posts: w.posts.size,
          artists: w.artists.size,
          fresh: w.fresh.size,
          saved: w.saved,
        };
      });

    // Headline numbers, by date posted.
    // A folder with none of the archive's works has no days at all.
    const lastPosted = [...timeline.daily].reverse().find((d) => d.posted > 0) || timeline.daily[timeline.daily.length - 1]
      || { date: keyIso(Date.now()), posted_avg7: 0 };
    const bestWeek = Math.max(0, ...timeline.daily.map((d) => d.posted_avg7));
    const before = works.filter((work) => work.posted < TIMELINE_START).length;
    const weekFrom = keyIso(keyMs(lastPosted.date) - 6 * DAY);
    const newLast7 = timeline.daily.filter((d) => d.date >= weekFrom && d.date <= lastPosted.date).reduce((n, d) => n + d.new_artists, 0);
    timeline.summary = {
      // This copy's totals, the same as the site header's.
      works: totalWorks(),
      posts: manifestTotals?.posts ?? new Set(works.map((work) => work.post)).size,
      artists: totalArtists(),
      newLast7: manifestTotals?.newArtists7 ?? newLast7,
      lastDate: manifestTotals?.weekEnding ?? lastPosted.date,
      last7: manifestTotals?.perDay7 ?? lastPosted.posted_avg7,
      change: bestWeek ? lastPosted.posted_avg7 / bestWeek - 1 : 0,
      before,
    };
    renderTimelineText();
    renderWeekly();
    drawChart();
  }

  function renderTimelineText() {
    const s = timeline.summary;

    $("#t-works").textContent = numberFmt.format(s.works);
    $("#t-posts").textContent = numberFmt.format(s.posts);
    $("#t-artists").textContent = numberFmt.format(s.artists);
    $("#t-new").textContent = numberFmt.format(s.newLast7);
    $("#t-last7").textContent = String(s.last7);
    // A rolling window ending on the latest day with a posted work, so it can end on any weekday.
    $("#t-last7-range").textContent = `${shortDay.format(new Date(keyMs(s.lastDate) - 6 * DAY))} – ${dateDay.format(new Date(keyMs(s.lastDate)))}`;
  }

  function renderWeekly() {
    const tbody = $("#weekly tbody");
    tbody.replaceChildren();
    for (const w of timeline.weekly) {
      const tr = document.createElement("tr");
      const cells = [
        weekLabel(w.start),
        numberFmt.format(w.posted),
        String(w.perDay),
        numberFmt.format(w.posts),
        numberFmt.format(w.artists),
        numberFmt.format(w.fresh),
        numberFmt.format(w.saved),
      ];
      for (const c of cells) {
        const td = document.createElement("td");
        td.textContent = c;
        tr.append(td);
      }
      tbody.append(tr);
    }
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  const svgEl = (name, attrs = {}) => {
    const n = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };

  // A round tick step (1, 2 or 5 times a power of ten) giving about four gridlines.
  function niceScale(v) {
    const raw = Math.max(v, 1) / 4;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    return { step, max: Math.ceil(Math.max(v, 1) / step) * step };
  }

  // The bars grow up from the baseline once, the first time the chart is on screen,
  // and glide to their new heights when posted/saved switches. Resizes redraw at once.
  let chartSeen = false;
  let chartGrown = false;
  let chartShown = null; // the bar tops and line as last painted, so a switch starts where the eye is
  let chartFrame = 0;
  let chartLeft = 0; // how far the columns are scrolled, kept across redraws; they open on the October 2026 surge
  // A day never gets narrower than this; once the days no longer fit, the columns scroll sideways.
  // At full width on a desktop that happens around February 2027.
  const DAY_WIDTH = 8.5;
  const DAY_WIDTH_TOUCH = 14;
  let hideChartTip = () => {};
  document.addEventListener("pointerdown", (e) => e.target.closest(".chart-scroll") || hideChartTip());
  const chartTouch = window.matchMedia("(max-width: 640px), (pointer: coarse)");
  new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting || chartSeen) return;
      chartSeen = true;
      if (state.view === "home") drawChart();
    },
    { threshold: 0.4 },
  ).observe($("#chart"));

  function drawChart(morph = false) {
    const box = $("#chart");
    const data = timeline.daily.filter((d) => d.date >= CHART_FROM);
    if (!data.length || !box.clientWidth) return;
    const mode = timeline.mode;
    const W = box.clientWidth;
    const H = box.clientHeight;
    const m = { top: 28, right: 8, bottom: 26, left: 36 };
    const iw = W - m.left - m.right;
    const ih = H - m.top - m.bottom;
    const { step: tickStep, max } = niceScale(Math.max(...data.map((d) => Math.max(d[mode], d[mode + "_avg7"]))));
    const step = Math.max(iw / data.length, chartTouch.matches ? DAY_WIDTH_TOUCH : DAY_WIDTH);
    const plotW = step * data.length; // x runs from the left edge of the plot, inside the scroller
    const barW = Math.max(1, Math.min(18, step - 2)); // 2px surface gap between bars
    const x = (i) => i * step + (step - barW) / 2;
    const cx = (i) => i * step + step / 2;
    const y = (v) => m.top + ih - (v / max) * ih;

    // The scale stays put behind the scroller that holds the columns and their dates.
    const scale = svgEl("svg", { class: "scale", width: W, height: H, "aria-hidden": "true" });
    const scaleText = svgEl("g", { class: "axis" });
    const gridG = svgEl("g", { class: "grid" });
    scale.append(gridG, scaleText);
    const svg = svgEl("svg", { width: plotW, height: H, role: "img", "aria-label": $("#chart-title").textContent });
    const axis = svgEl("g", { class: "axis" });
    const inPlot = (at, half) => Math.min(plotW - half, Math.max(half, at)); // keeps a centered label off the clipped edges
    for (let v = 0; v <= max; v += tickStep) {
      gridG.append(svgEl("line", { x1: m.left, x2: W - m.right, y1: y(v), y2: y(v) }));
      const label = svgEl("text", { x: m.left - 8, y: y(v) + 4, "text-anchor": "end" });
      label.textContent = numberFmt.format(Math.round(v));
      scaleText.append(label);
    }
    // Label Mondays, thinned so labels never collide.
    const every = Math.max(1, Math.ceil(64 / (step * 7)));
    let mondays = 0;
    data.forEach((d, i) => {
      if (new Date(keyMs(d.date)).getUTCDay() !== 1) return;
      if (mondays++ % every) return;
      const label = svgEl("text", { x: inPlot(cx(i), 20), y: H - 6, "text-anchor": "middle" });
      label.textContent = fmtKey(d.date);
      axis.append(label);
    });
    svg.append(axis);

    // Where everything ends up, and where it starts from when it moves.
    const base = m.top + ih;
    const tops = data.map((d) => y(d[mode]));
    const avgs = data.map((d) => y(d[mode + "_avg7"]));
    const flat = data.map(() => base);
    cancelAnimationFrame(chartFrame);
    let from = null;
    let lag = 0; // share of the run spent fanning the start out from left to right
    if (reduceMotion.matches) chartGrown = true;
    if (!chartGrown && chartSeen) {
      chartGrown = true;
      from = { tops: flat, avgs: flat };
      lag = 0.35;
    } else if (!chartGrown) {
      from = { tops: flat, avgs: flat }; // waits flat until it scrolls into view
    } else if (morph && !reduceMotion.matches && chartShown?.n === data.length && chartShown.base === base) {
      from = chartShown;
    }

    // Bars with 4px rounded tops anchored to the baseline; a day stays empty when it has none either side of a move.
    const bars = svgEl("g");
    const r = Math.min(4, barW / 2);
    const barPath = (i, top) => {
      const rr = Math.min(r, base - top);
      const x0 = x(i);
      return `M${x0},${base}V${top + rr}Q${x0},${top} ${x0 + rr},${top}H${x0 + barW - rr}Q${x0 + barW},${top} ${x0 + barW},${top + rr}V${base}Z`;
    };
    const barEls = [];
    data.forEach((d, i) => {
      if (!d[mode] && !(from && from.tops[i] < base)) return;
      barEls.push([i, bars.appendChild(svgEl("path", { class: "bar", "data-i": i }))]);
    });
    svg.append(bars);

    // Label the busiest day, the one direct label on the chart.
    const peakI = data.reduce((best, d, i) => (d[mode] > data[best][mode] ? i : best), 0);
    if (data[peakI][mode]) {
      const label = svgEl("text", { class: "peak-label", y: y(data[peakI][mode]) - 8, "text-anchor": "middle" });
      label.textContent = `${fmtKey(data[peakI].date)} · ${numberFmt.format(data[peakI][mode])}`;
      label.setAttribute("x", inPlot(cx(peakI), 44));
      svg.append(label);
    }

    const avgLine = svg.appendChild(svgEl("path", { class: "avg" }));
    const paint = (shown) => {
      for (const [i, el] of barEls) el.setAttribute("d", barPath(i, shown.tops[i]));
      avgLine.setAttribute("d", shown.avgs.map((v, i) => `${i ? "L" : "M"}${cx(i).toFixed(1)},${v.toFixed(1)}`).join(""));
      chartShown = { ...shown, n: data.length, base };
    };

    const cross = svgEl("line", { class: "cross", y1: m.top, y2: m.top + ih, visibility: "hidden" });
    const dot = svgEl("circle", { class: "dot", r: 4, visibility: "hidden" });
    svg.append(cross, dot);

    const tip = document.createElement("div");
    tip.className = "tooltip";
    tip.hidden = true;
    const scroller = document.createElement("div");
    scroller.className = "chart-scroll";
    scroller.style.left = m.left + "px";
    scroller.style.right = m.right + "px";
    scroller.append(svg);
    box.replaceChildren(scale, scroller, tip);
    scroller.scrollLeft = chartLeft;

    const peak = svg.querySelector(".peak-label");
    if (!from) paint({ tops, avgs });
    else if (from.tops === flat && !chartGrown) {
      paint(from);
      peak?.setAttribute("opacity", 0);
    } else {
      const ms = lag ? 700 : 420;
      const ease = (t) => 1 - (1 - t) ** 3;
      const mix = (a, b, t) => a.map((v, i) => {
        const k = ease(Math.min(1, Math.max(0, (t - (lag * i) / a.length) / (1 - lag))));
        return v + (b[i] - v) * k;
      });
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / ms);
        paint({ tops: mix(from.tops, tops, t), avgs: mix(from.avgs, avgs, t) });
        if (t < 1) chartFrame = requestAnimationFrame(step);
      };
      step(start);
      peak?.animate({ opacity: [0, 1] }, { duration: 200, delay: ms - 100, fill: "backwards" });
    }

    let shownDay = -1; // the column the tooltip is on
    const hide = () => {
      tip.hidden = true;
      shownDay = -1;
      cross.setAttribute("visibility", "hidden");
      dot.setAttribute("visibility", "hidden");
      for (const b of bars.children) b.classList.remove("dim");
    };
    hideChartTip = hide;
    const columnAt = (clientX) => {
      const rect = svg.getBoundingClientRect();
      return Math.max(0, Math.min(data.length - 1, Math.floor((clientX - rect.left) / step)));
    };
    // By date posted, a column opens its date on On This Day, which starts later than the chart does.
    const opensDay = (d) => mode === "posted" && d.posted > 0 && d.date >= dayKey(ON_THIS_DAY_FROM);
    const show = (clientX) => {
      const i = columnAt(clientX);
      shownDay = i;
      const d = data[i];
      svg.classList.toggle("opens-day", opensDay(d));
      cross.setAttribute("x1", cx(i));
      cross.setAttribute("x2", cx(i));
      cross.setAttribute("visibility", "visible");
      dot.setAttribute("cx", cx(i));
      dot.setAttribute("cy", y(d[mode + "_avg7"]));
      dot.setAttribute("visibility", "visible");
      for (const b of bars.children) b.classList.toggle("dim", Number(b.dataset.i) !== i);

      tip.replaceChildren();
      const title = document.createElement("strong");
      title.textContent = fmtKeyLong(d.date);
      tip.append(title);
      const row = (swatch, label, value) => {
        const div = document.createElement("div");
        const l = document.createElement("span");
        if (swatch) {
          const sw = document.createElement("i");
          sw.className = swatch;
          l.append(sw);
        }
        l.append(label);
        const v = document.createElement("span");
        v.textContent = value;
        div.append(l, v);
        tip.append(div);
      };
      row("sw-bar", mode === "posted" ? "Works posted" : "Works saved", numberFmt.format(d[mode]));
      row("sw-line", "7-day average", String(d[mode + "_avg7"]));
      if (mode === "posted") {
        row("", "Posts", numberFmt.format(d.posts));
        row("", "Artists", numberFmt.format(d.artists));
        row("", "New artists", numberFmt.format(d.new_artists));
      }
      tip.hidden = false;
      const tw = tip.offsetWidth;
      const at = m.left + cx(i) - scroller.scrollLeft;
      const left = at + 12 + tw > W ? at - 12 - tw : at + 12;
      tip.style.left = Math.max(0, left) + "px";
      tip.style.top = m.top + "px";
    };
    // A mouse reads a column by hovering and opens its day with a click. A finger's first tap reads it, the second opens it.
    let touch = false;
    svg.addEventListener("pointermove", (e) => e.pointerType !== "touch" && show(e.clientX));
    svg.addEventListener("pointerdown", (e) => {
      touch = e.pointerType === "touch";
      if (!touch) show(e.clientX);
    });
    svg.addEventListener("pointerleave", (e) => e.pointerType !== "touch" && hide());
    scroller.addEventListener("scroll", () => {
      if (!scroller.clientWidth) return; // hidden with its view
      chartLeft = scroller.scrollLeft;
      hide();
    });
    svg.addEventListener("click", (e) => {
      const i = columnAt(e.clientX);
      if (touch && shownDay !== i) return show(e.clientX);
      if (!opensDay(data[i])) return;
      hide();
      openDate(data[i].date);
    });
  }

  for (const b of document.querySelectorAll(".seg-small button")) {
    b.addEventListener("click", () => {
      timeline.mode = b.dataset.mode;
      for (const o of document.querySelectorAll(".seg-small button")) o.setAttribute("aria-pressed", String(o === b));
      $("#chart-hint").hidden = timeline.mode !== "posted"; // only those columns open a day
      $("#chart-title").textContent =
        timeline.mode === "posted" ? "Works per day, by date posted" : "Works per day, by date saved to the folder";
      drawChart(true);
    });
  }
  new ResizeObserver(() => state.view === "home" && drawChart()).observe($("#chart"));

  // ---------- Timeline view: early art by year, then every work by date posted, oldest first ----------
  // One list down a rail; a red line follows the scroll and each date's dot turns red once the line reaches it.

  const tlView = { list: [], entries: [], strip: null, width: 0 }; // width: the one its entries were last trimmed at
  let earlyItems = []; // from data/early.json: anonymized, Timeline only, never in the gallery or shelves
  const tlDayFmt = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const tlMonthShort = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
  const tlMonthFmt = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

  async function loadEarly() {
    try {
      const res = await fetch(dataUrl("data/early.json"));
      if (!res.ok) return;
      const data = await res.json();
      earlyItems = (Array.isArray(data.early) ? data.early : [])
        .filter((e) => e && typeof e.thumb === "string" && typeof e.full === "string")
        .map((e) => {
          // Credited works (e.g. from Pixiv) name the artist; the anonymous ones carry no credit or source.
          const c = e.credit;
          const credit = c && typeof c.name === "string" && c.name && isSafeUrl(String(c.url)) ? { name: c.name, url: c.url } : null;
          const source = typeof e.source === "string" && isSafeUrl(e.source) ? e.source : "";
          const title = typeof e.title === "string" ? e.title : "";
          const n = typeof e.n === "string" ? e.n : ""; // the source post's text, shown like a tweet's
          const tn = typeof e.tn === "string" ? e.tn : ""; // a translator's note on that text
          const d = typeof e.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.d) ? e.d : ""; // posting day, viewer only
          const links = (Array.isArray(e.links) ? e.links : []).filter(
            (l) => l && typeof l.label === "string" && l.label && typeof l.url === "string" && isSafeUrl(l.url)
          );
          // "p" (posted, ms) puts the work on its day; without it the work sits under its year label.
          const p = Number.isFinite(e.p) && e.p > 0 ? e.p : 0;
          return { _early: true, e, p, z: e.z, label: String(e.label || e.year), credit, source, title, n, tn, d, links, pages: null };
        });
      // A comic's pages share "g" and arrive in reading order; each page knows them all for the viewer's page dots.
      const comics = new Map();
      for (const it of earlyItems) {
        if (typeof it.e.g !== "string" || !it.e.g) continue;
        if (!comics.has(it.e.g)) comics.set(it.e.g, []);
        comics.get(it.e.g).push(it);
      }
      for (const pages of comics.values()) for (const it of pages) it.pages = pages;
    } catch {
      // No early art: the Timeline simply starts in 2026.
    }
  }

  function tlCard(it, index) {
    const card = document.createElement("div");
    card.className = "card tl-card";
    card.dataset.index = index;
    const hit = makeHit(() => openViewer(index, tlView.list, hit));
    hit.href = workHref(it);
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("load", () => img.classList.add("ready"));
    hit.append(img);
    card.append(hit);
    if (it._early) {
      // Early screenshots keep their own shape, uncropped.
      card.classList.add("tl-card-early");
      if (it.e.w > 0 && it.e.h > 0) card.style.aspectRatio = `${it.e.w} / ${it.e.h}`;
      img.src = it.e.thumb;
      hit.setAttribute("aria-label", earlyAlt(it));
      // A comic page's caption names only its artist; the viewer names the comic.
      const caption = it.pages ? it.credit?.name : it.credit?.name || it.title;
      if (caption) {
        const meta = document.createElement("span");
        meta.className = "card-meta";
        const name = document.createElement("span");
        name.className = "card-handle";
        name.textContent = caption;
        meta.append(name);
        hit.append(meta);
      }
      if (it.z) { // owner's local view only (tools/serve.py)
        const badges = document.createElement("span");
        badges.className = "badges";
        badges.append(badge("X", false, "badge-hidden"));
        hit.append(badges);
      }
      return card;
    }
    img.src = thumbUrl(it);
    setClip(img, it);
    hit._item = it;
    hit.setAttribute("aria-label", cardLabel(it));
    const badges = document.createElement("span");
    badges.className = "badges";
    const waiting = clipBadge(it);
    if (waiting) badges.append(waiting);
    if (it.l) badges.append(badge("Lost tweet", false, "badge-lost"));
    const meta = document.createElement("span");
    meta.className = "card-meta";
    const handle = document.createElement("span");
    handle.className = "card-handle";
    handle.textContent = "@" + it.a;
    const likes = document.createElement("span");
    likes.className = "card-likes";
    likes.textContent = it.v != null ? "♥ " + fmtLikes(it.v) : "";
    meta.append(handle, likes);
    hit.append(badges, meta);
    const pick = makePick();
    // const hmark = makeHMark(); // H marks
    card.append(pick); // H marks: , hmark
    setPick(pick, it);
    // setHMark(hmark, it); // H marks
    setArtistLink(card, it);
    return card;
  }

  function buildTimelineView() {
    // Each work's day ("YYYY-MM-DD"), or "" when only its year is known.
    const order = new Map(earlyItems.map((it, i) => [it, i]));
    const info = new Map();
    const key = (it) => {
      let k = info.get(it);
      if (k) return k;
      if (it._early) {
        const day = it.p ? dayKey(it.p) : it.d;
        k = { year: day ? day.slice(0, 4) : String(it.e.year), day, ms: it.p || (it.d ? keyMs(it.d) : 0) };
      } else {
        const ms = postedMs(it) || it.d;
        k = it.p || !it.y ? { year: dayKey(ms).slice(0, 4), day: dayKey(ms), ms } : { year: String(it.y), day: "", ms };
      }
      info.set(it, k);
      return k;
    };
    // Oldest first: by year, year-only works before dated ones, then by day.
    // Within a day, Twitter works go by file name, early works by posting time, then their own order (comic pages stay in reading order).
    tlView.list = [...items.filter((it) => !it.nt && (key(it).day || key(it).year) < TIMELINE_VIEW_END), ...earlyItems].sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      if (ka.year !== kb.year) return ka.year < kb.year ? -1 : 1;
      if (ka.day !== kb.day) return ka.day < kb.day ? -1 : 1;
      if (!a._early && !b._early) return byFile(a, b);
      if (a._early && b._early) return ka.ms - kb.ms || order.get(a) - order.get(b);
      return ka.ms - kb.ms || (a._early ? -1 : 1);
    });

    // Entries: years before TIMELINE_MONTHS_FROM are one group each; later years get a year marker
    // (holding works known only by year) and then one entry per month (before TIMELINE_DAYS_FROM) or per day.
    const entries = [];
    tlView.list.forEach((it, i) => {
      const { year, day } = key(it);
      const grouped = year < TIMELINE_MONTHS_FROM;
      const monthly = year < TIMELINE_DAYS_FROM;
      const k = grouped || !day ? "year:" + year : monthly ? day.slice(0, 7) : day;
      let cur = entries[entries.length - 1];
      if (!cur || cur.key !== k) {
        if (!grouped && day && cur?.key !== "year:" + year && cur?.year !== year) {
          entries.push({ key: "year:" + year, year, label: year, marker: true, works: [] });
        }
        cur = grouped || !day
          ? { key: k, year, label: year, marker: !grouped, early: grouped, big: true, works: [] }
          : { key: k, year, label: (monthly ? tlMonthFmt : tlDayFmt).format(new Date(keyMs(day))), big: day < TIMELINE_BIG_BEFORE, works: [] };
        entries.push(cur);
      }
      cur.works.push(i);
    });
    tlView.entries = entries;

    const list = $("#tl-list");
    list.replaceChildren();
    for (const entry of entries) {
      const li = document.createElement("li");
      li.className = "tl-entry" + (entry.marker ? " tl-marker" : "") + (entry.early ? " tl-year" : "") + (entry.big ? " tl-big" : "");
      const dot = document.createElement("span");
      dot.className = "tl-dot";
      dot.setAttribute("aria-hidden", "true");
      const h = document.createElement("h3");
      h.className = "tl-date";
      h.textContent = entry.label;
      li.append(dot, h);
      // A comic's pages get their own full-width row of small cards, in reading order; other works share a grid.
      let works = null;
      let comic = null;
      for (const i of entry.works) {
        const it = tlView.list[i];
        if (it.pages) {
          if (!comic || it.pages[0] === it) li.append((comic = Object.assign(document.createElement("div"), { className: "tl-comic" })));
          comic.append(tlCard(it, i));
          works = null;
        } else {
          if (!works) li.append((works = Object.assign(document.createElement("div"), { className: "tl-works" })));
          works.append(tlCard(it, i));
          comic = null;
        }
      }
      entry.el = li;
      if (!entry.key.startsWith("year:") && entry.key >= TIMELINE_MORE_FROM) {
        entry.opened = 0;
        entry.more = moreButton(() => {
          entry.opened++;
          trimEntries([entry]);
          scheduleRail();
        });
        li.append(entry.more);
      }
      list.append(li);
    }
    tlView.width = 0;
    buildTimelineJump();
    updateRail();
  }

  // Shows the first rows of entries that have a Show more, and the button when that holds any back. The page must be on screen, for the
  // number of columns to be known.
  function trimEntries(entries) {
    const blocksOf = (entry) => [...entry.el.querySelectorAll(".tl-works, .tl-comic")];
    for (const entry of entries) for (const block of blocksOf(entry)) block.hidden = false;
    const cols = entries.map((entry) => blocksOf(entry).map((block) => getComputedStyle(block).gridTemplateColumns.split(" ").length));
    entries.forEach((entry, e) => {
      const blocks = blocksOf(entry);
      const rows = blocks.map((block, b) => Math.ceil(block.childElementCount / cols[e][b]));
      const total = rows.reduce((sum, n) => sum + n, 0);
      let left = rowsToShow(total, entry.opened, 2);
      entry.more.hidden = left === total;
      blocks.forEach((block, b) => {
        block.hidden = left <= 0;
        [...block.children].forEach((card, i) => (card.hidden = i >= left * cols[e][b]));
        left -= rows[b];
      });
    });
  }

  // The Timeline's strip: the rail laid on its side, with a stop per year. The year being read also opens its
  // months, when its entries go by month or day.
  function buildTimelineJump() {
    const jumps = [];
    let year = "";
    for (const entry of tlView.entries) {
      const month = entry.key.startsWith("year:") ? "" : entry.key.slice(0, 7);
      if (entry.year !== year) jumps.push({ group: (year = entry.year), month: "", name: year, el: entry.el });
      if (month && jumps[jumps.length - 1].month !== month) {
        jumps.push({ group: year, month, name: tlMonthShort.format(new Date(month + "-01")), el: entry.el });
      }
    }
    tlView.strip = buildJumpStrip($("#tl-jump"), jumps, $("#tl"));
  }

  // A strip under the top bar with a stop per heading to jump to, shared by the Timeline (years) and Vocaloid (days).
  // Stops of one group are read together: its months show only while the group is being read. `end` is the element
  // whose bottom ends the last stop.
  function buildJumpStrip(track, jumps, end) {
    const fill = document.createElement("span");
    fill.className = "tl-jump-fill";
    for (const j of jumps) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tl-stop" + (j.month ? " tl-stop-month" : "");
      b.textContent = j.name;
      if (j.label) b.setAttribute("aria-label", j.label);
      b.addEventListener("click", () => j.el.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" }));
      j.btn = b;
    }
    track.replaceChildren(fill, ...jumps.map((j) => j.btn));
    return { track, jumps, fill, end, group: "" };
  }

  let stopsMoving = 0; // until when the stops are still sliding to make room for a year's months
  function updateJumpStrip(view) {
    const { track, jumps, fill, end } = view;
    const scroller = track.parentElement;
    const strip = scroller.parentElement.getBoundingClientRect();
    scroller.parentElement.classList.toggle("stuck", strip.top <= parseFloat(getComputedStyle(scroller.parentElement).top) + 1);
    // A stop counts as reached once its heading meets the strip; the page's end always reads as the last one.
    const line = strip.bottom + 24;
    const atEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    const tops = jumps.map((j) => j.el.getBoundingClientRect().top);
    let at = atEnd ? tops.length - 1 : Math.max(tops.findLastIndex((top) => top <= line), 0);
    // A year and its first month can share a heading; the year is the stop then.
    if (tops[at - 1] === tops[at] && jumps[at - 1].group === jumps[at].group) at--;
    const now = jumps[at];
    const beside = (i) => i <= at && tops[i] === tops[at]; // Vocaloid's days in one row are read together
    if (view.group !== now.group) {
      view.group = now.group;
      for (const j of jumps) if (j.month) j.btn.classList.toggle("open", j.group === now.group);
      stopsMoving = performance.now() + 300;
    }
    jumps.forEach((j, i) => {
      j.btn.classList.toggle("reached", i <= at);
      j.btn.classList.toggle("now", beside(i));
      if (beside(i)) j.btn.setAttribute("aria-current", "true");
      else j.btn.removeAttribute("aria-current");
      j.btn.classList.toggle("reading", beside(i) || (!j.month && j.group === now.group));
    });
    // The red line runs on from this stop towards the next one shown, as far as its works are scrolled.
    const mid = (j) => j.btn.offsetLeft + j.btn.offsetWidth / 2;
    const shown = jumps.findIndex((j, i) => i > at && (!j.month || j.group === now.group));
    const from = tops[at];
    const to = shown < 0 ? end.getBoundingClientRect().bottom : tops[shown];
    const part = atEnd ? 1 : Math.min(Math.max((line - from) / (to - from || 1), 0), 1);
    const x = mid(now) + part * ((shown < 0 ? track.offsetWidth : mid(jumps[shown])) - mid(now));
    fill.style.width = x + "px";
    scroller.scrollLeft = x - scroller.clientWidth / 2;
    for (const j of jumps) {
      j.btn.classList.toggle("pinned", !j.month && j !== now && j.group === now.group && j.btn.offsetLeft - scroller.scrollLeft < 1);
    }
    if (performance.now() < stopsMoving) scheduleRail();
  }

  // The red line ends where the middle of the screen crosses the rail.
  function updateRail() {
    if (state.view !== "timeline" || !tlView.entries.length) return;
    const width = $("#tl").clientWidth;
    if (width !== tlView.width) {
      tlView.width = width;
      trimEntries(tlView.entries.filter((entry) => entry.more));
    }
    const rail = $("#tl").getBoundingClientRect();
    const reach = Math.min(Math.max(window.innerHeight * 0.5 - rail.top, 0), rail.height);
    $("#tl-progress").style.height = reach + "px";
    for (const entry of tlView.entries) {
      const dot = entry.el.firstChild.getBoundingClientRect();
      entry.el.classList.toggle("reached", dot.top + dot.height / 2 - rail.top <= reach);
    }
    updateJumpStrip(tlView.strip);
  }
  let railFrame = 0;
  const scheduleRail = () => {
    if (!railFrame) railFrame = requestAnimationFrame(() => ((railFrame = 0), updateRail(), updateVocaloidStrip()));
  };
  window.addEventListener("scroll", scheduleRail, { passive: true });
  window.addEventListener("resize", scheduleRail);

  // A work's card on the Timeline, its entry opened as far as that card: links and the viewer reach works that
  // Show more still holds back.
  function timelineCard(index) {
    const card = $(`#tl-list .tl-card[data-index="${index}"]`);
    const entry = card && tlView.entries.find((x) => x.works.includes(index));
    while (card && (card.hidden || card.parentElement.hidden)) {
      entry.opened++;
      trimEntries([entry]);
    }
    return card;
  }

  // After the viewer closes on a Timeline work, bring that card into view and focus it.
  function focusTimelineCard(index) {
    const card = timelineCard(index);
    if (!card) return;
    const r = card.getBoundingClientRect();
    if (r.top < 120 || r.bottom > window.innerHeight) card.scrollIntoView({ block: "center" });
    card.firstChild.focus({ preventScroll: true });
  }

  // ---------- Artists view ----------

  // Each artist's card shows one of their most liked works, drawn afresh on every load: from the top 10 with more than
  // 20 works, else the top 5. A tweet counts once, by its first still image; animations stand in only without stills.
  function pickCovers() {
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
        .filter((it) => !it.t || (!seen.has(it.t) && seen.add(it.t)))
        .slice(0, all.length > 20 ? 10 : 5);
      artistStats.get(key).cover = top[Math.floor(Math.random() * top.length)];
    }
  }

  let artistList = [];
  let artistPage = 1;
  // The kind the Cartoonists or Animators toggle narrows the artists to, or "" with both off.
  const artistRole = () =>
    el.artistComics.getAttribute("aria-pressed") === "true" ? "comic"
      : el.artistAnims.getAttribute("aria-pressed") === "true" ? "anim" : "";
  // Filters and orders the artists, then shows the first page.
  function renderArtists() {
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

  // An artist's X profile picture, or a blank circle when none could be fetched.
  function profilePicture(key) {
    const pic = document.createElement(avatarKeys.has(key) ? "img" : "span");
    pic.className = "suggest-pic";
    if (pic.tagName === "IMG") {
      pic.alt = "";
      pic.loading = "lazy";
      pic.decoding = "async";
      pic.src = avatarUrl(key);
    }
    return pic;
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

  // ---------- Views ----------

  function setMoreMenu(open) {
    $("#more-btn").setAttribute("aria-expanded", String(open));
    $("#more-menu").hidden = !open;
  }

  // The highlight sits on the current tab in the bar, or on More when the current page is in its menu
  // (including Shuffle, On This Day and Timeline on narrow screens, where their bar tabs are hidden).
  // It glides only between two tabs; on load and resize it just appears in place.
  const navPill = $(".nav-pill");
  function placeNavPill(glide) {
    const moreBtn = $("#more-btn");
    const tab = [...document.querySelectorAll(".nav > a[aria-current]")].find((a) => a.offsetParent);
    const inMenu = !tab && Boolean($("#more-menu a[aria-current]"));
    moreBtn.classList.toggle("current", inMenu);
    const target = tab || (inMenu ? moreBtn : null);
    navPill.classList.toggle("glide", glide && navPill.classList.contains("on"));
    navPill.classList.toggle("on", Boolean(target));
    if (!target) return;
    const nav = navPill.parentElement.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    navPill.style.transform = `translate(${r.left - nav.left}px, ${r.top - nav.top}px)`;
    navPill.style.width = r.width + "px";
    navPill.style.height = r.height + "px";
  }
  new ResizeObserver(() => placeNavPill(false)).observe(navPill.parentElement);

  // The top bar shrinks once the page scrolls off the top.
  const topbar = $(".topbar");
  const compactBar = () => topbar.classList.toggle("compact", window.scrollY > 8);
  window.addEventListener("scroll", compactBar, { passive: true });
  compactBar();

  // ---------- Theme switch sparks (off) ----------
  // To turn on, uncomment this block and the sparkle(x, y) call in the theme switch.
  // const sparkCanvas = document.createElement("canvas");
  // sparkCanvas.setAttribute("aria-hidden", "true");
  // sparkCanvas.style.cssText = "position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none";
  // $("#main").before(sparkCanvas); // behind the page
  // const sparkCtx = sparkCanvas.getContext("2d");
  // const sparkGlow = (stops) => {
  //   const c = document.createElement("canvas");
  //   c.width = c.height = 64;
  //   const g = c.getContext("2d");
  //   const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  //   for (const [at, colour] of stops) fill.addColorStop(at, colour);
  //   g.fillStyle = fill;
  //   g.fillRect(0, 0, 64, 64);
  //   return c;
  // };
  // const EMBER = sparkGlow([[0, "rgb(214 96 14)"], [0.16, "rgb(222 128 24 / 90%)"], [0.34, "rgb(226 150 40 / 26%)"], [1, "rgb(226 150 40 / 0%)"]]);
  // const SPARK = sparkGlow([[0, "rgb(214 255 236)"], [0.14, "rgb(110 226 180 / 85%)"], [0.34, "rgb(63 174 143 / 24%)"], [1, "rgb(63 174 143 / 0%)"]]);
  // const between = (a, b) => a + Math.random() * (b - a);
  // let sparks = [];
  // let sparkLast = 0;
  // let sparkFrame = 0;
  //
  // function sparkle(x, y) {
  //   if (state.view === "hall-of-fame") return;
  //   sparkCanvas.width = innerWidth;
  //   sparkCanvas.height = innerHeight;
  //   for (let i = 0; i < 36; i++) {
  //     const a = between(0, Math.PI * 2);
  //     const v = between(60, 460);
  //     sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: between(8, 18), life: between(0.7, 1.5) });
  //   }
  //   cancelAnimationFrame(sparkFrame);
  //   sparkLast = performance.now();
  //   sparkFrame = requestAnimationFrame(drawSparks);
  // }
  //
  // // Runs only while sparks fly.
  // function drawSparks(now) {
  //   const dt = Math.min(0.05, Math.max(0, now - sparkLast) / 1000);
  //   sparkLast = now;
  //   const sprite = currentTheme() === "dark" ? SPARK : EMBER;
  //   sparkCtx.clearRect(0, 0, sparkCanvas.width, sparkCanvas.height);
  //   sparks = sparks.filter((b) => (b.life -= dt) > 0);
  //   for (const b of sparks) {
  //     b.vx *= 1 - 1.7 * dt;
  //     b.vy = b.vy * (1 - 1.7 * dt) - 26 * dt;
  //     b.x += b.vx * dt;
  //     b.y += b.vy * dt;
  //     sparkCtx.globalAlpha = 0.6 * Math.min(1, b.life / 0.8);
  //     sparkCtx.drawImage(sprite, b.x - b.s / 2, b.y - b.s / 2, b.s, b.s);
  //   }
  //   if (sparks.length) sparkFrame = requestAnimationFrame(drawSparks);
  // }

  // ---------- Museum ----------
  // The works of data/museum.json (tools/build_museum.py), each artist's most liked and a few more, hung in a 3D corridor. The walk
  // starts at the last of them and ends before the most liked. museum.js and three.js load when the page first opens.
  let museum = null;
  let museumList = []; // in walking order
  let museumLoops = new Set(); // files of the videos, which play in their frames
  let museumCuts = new Set(); // those with a short moment of their own for the wall
  let museumPages = {}; // file -> the files of its post's other pictures
  let museumRequest = null;
  let museumAt = 0; // how far along its scroll the walk was last left, 0 to 1
  const scrollRoom = () => document.documentElement.scrollHeight - document.documentElement.clientHeight; // innerHeight is off while a phone turns
  window.addEventListener("scroll", () => {
    if (state.view === "hall-of-fame" && scrollRoom() > 0) museumAt = window.scrollY / scrollRoom();
  }, { passive: true });
  // Upright, a phone cuts the side walls off, so the hall waits behind a request to turn it (.museum-turn has the same query).
  const uprightPhone = matchMedia("(orientation: portrait) and (pointer: coarse)");
  const returnToMuseum = () => {
    barTurn = null;
    topbar.classList.remove("recalled");
    window.scrollTo({ top: museumAt * scrollRoom(), behavior: "instant" });
  };
  // On the walk the top bar is away; a clear scroll back recalls it, and scrolling on sends it off again.
  let barTurn = null; // the scroll position the visitor last turned round at; null after a jump
  let lastWalkY = 0;
  window.addEventListener("scroll", () => {
    if (state.view !== "hall-of-fame") return;
    const y = window.scrollY, recalled = topbar.classList.contains("recalled");
    const jumped = barTurn === null || Math.abs(y - lastWalkY) > window.innerHeight / 2; // to another work
    lastWalkY = y;
    if (jumped) barTurn = y;
    else barTurn = recalled ? Math.min(barTurn, y) : Math.max(barTurn, y);
    if (!jumped && Math.abs(y - barTurn) <= (recalled ? 8 : 120)) return;
    topbar.classList.toggle("recalled", !jumped && !recalled);
    barTurn = y;
  }, { passive: true });
  // A mouse at the top of the walk brings the bar down, until it leaves the bar and its open menu.
  const pointAtBar = (on) => {
    if (on === topbar.classList.contains("pointed")) return;
    topbar.classList.toggle("pointed", on);
    if (!on) setMoreMenu(false);
  };
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    pointAtBar(state.view === "hall-of-fame" && (e.clientY < topbar.offsetHeight || topbar.contains(e.target)));
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => pointAtBar(false));
  uprightPhone.addEventListener("change", () => { // turned, the walk is another length on the page
    if (state.view === "hall-of-fame") returnToMuseum();
  });
  let museumStarted = false;
  const museumPicture = (it) => "museum/" + encodeURIComponent(it.f) + ".webp";
  const museumGrid = makeVirtualGrid({
    container: $("#museum-grid"),
    isActive: () => state.view === "hall-of-fame" && !$("#museum-grid").hidden,
    onOpen: (i, list, btn) => openViewer(i, list, btn),
  });

  function loadMuseum() {
    museumRequest ||= fetch(dataUrl("data/museum.json"))
      .then((res) => {
        if (!res.ok) throw new Error(res.status + " " + res.statusText);
        return res.json();
      })
      .then(({ works, loops = [], cuts = [], pages = {} }) => {
        museumPages = pages;
        museumLoops = new Set(loops);
        museumCuts = new Set(cuts);
        museumList = works.map((f) => itemByFile.get(f)).filter(Boolean).reverse();
        tweetLists.add(museumList);
        return museumList;
      })
      .catch((err) => {
        console.error(err);
        museumRequest = null;
        return [];
      });
    return museumRequest;
  }

  // Lays the work's picture, unseen, over its frame, for a viewer opened by a link to fly it back to.
  function placeMuseumSpot(index) {
    const box = $("#museum-spot");
    const { img, left, top, width, height } = museum.spot(index);
    box.replaceChildren();
    if (!img) return box;
    img._item = museumList[index];
    Object.assign(box.style, { left: left + "px", top: top + "px", width: width + "px", height: height + "px" });
    box.append(img);
    return box;
  }

  async function openMuseum() {
    if (museumStarted || !items.length) return;
    museumStarted = true;
    const loading = $("#museum-loading");
    const bar = loading.querySelector(".museum-bar");
    const progress = (share) => {
      bar.firstElementChild.style.transform = `scaleX(${share})`;
      bar.setAttribute("aria-valuenow", Math.round(share * 100));
    };
    loading.hidden = false;
    progress(0.05);
    const list = await loadMuseum();
    if (!list.length) {
      museumStarted = false;
      loading.hidden = true;
      return;
    }
    const section = $("#museum-walk"); // an element named as the address's #hall-of-fame would draw the browser to its top
    section.style.setProperty("--works", list.length);
    try {
      const { startMuseum } = await import("./museum.js?v=20261229-06");
      progress(0.15);
      museum = await startMuseum({
        canvas: $("#museum-canvas"),
        inSight: loading,
        section,
        works: list.map((it) => ({
          w: it.w,
          h: it.h,
          label: "@" + it.a,
          urls: [museumPicture(it), thumbUrl(it)],
          loop: museumLoops.has(it.f) ? "museum/" + encodeURIComponent(it.f) + ".mp4" : "",
          wallLoop: museumCuts.has(it.f) ? "museum/" + encodeURIComponent(it.f) + ".wall.mp4" : "",
          inHand: it.s >= LOOP_UNDER && !museumCuts.has(it.f), // a longer video waits to be held
          pages: (museumPages[it.f] || []).map((f) => itemByFile.get(f)).filter(Boolean)
            .map((p) => ({ w: p.w, h: p.h, urls: [museumPicture(p), thumbUrl(p)] })),
        })),
        calm: reduceMotion,
        dark: currentTheme() === "dark",
        isPaused: () => el.viewer.open || uprightPhone.matches,
        onHold: (held) => {
          document.documentElement.classList.toggle("museum-holding", held);
        },
        onPage: (page, count) => {
          $("#museum-page").hidden = count < 2;
          $("#museum-page").textContent = `${page} / ${count}`;
        },
        onEnd: (ended) => section.classList.toggle("ended", ended),
        onProgress: (share) => progress(0.15 + share * 0.85),
      });
      museum.setTheme(currentTheme() === "dark"); // it may have changed meanwhile
    } catch (err) {
      console.error(err);
      section.hidden = true;
      $("#museum-grid").hidden = false;
      museumGrid.setData(list);
      return;
    }
    // The works as buttons, out of sight, so the Tab key walks from one to the next and Enter takes it off the wall.
    $("#museum-names").replaceChildren(...list.map((it, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = cardLabel(it);
      b.addEventListener("focus", () => museum.goTo(i));
      b.addEventListener("click", () => museum.toggle(i));
      return b;
    }));
    $("#museum-canvas").classList.add("ready");
  }

  // Back to the start of the walk, through a moment of dark.
  $("#museum-restart").addEventListener("click", async () => {
    const canvas = $("#museum-canvas");
    const fade = (from, to) => canvas.animate({ opacity: [from, to] }, { duration: reduceMotion.matches ? 0 : 350, fill: "forwards" });
    const out = fade(1, 0);
    await out.finished;
    if (state.view === "hall-of-fame") museum.goTo(-1);
    await fade(0, 1).finished;
    canvas.getAnimations().forEach((a) => a.cancel());
  });

  // ---------- Emotes ----------
  // One block per artist, all on the page, each with its own credit line, download button and pages, and a button per
  // artist at the top that scrolls to their block, for visitors who never scroll. An artist with a link shares their
  // emotes from a page of their own, so their download buttons open it; every other artist's download from Releases.

  const EMOTES_PER_PAGE = 60;
  const DOWNLOAD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>';
  let emoteSets = [];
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

  function renderEmotes() {
    for (const set of emoteSets) renderEmoteSet(set);
  }

  function loadEmotes() {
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

  // ---------- Vocaloid ----------
  // The owner's 31 daily Vocaloid drawings (tools/build_vocaloid.py), one cell per day with its X post and songs.
  // A drawing opens in the viewer, which steps through the days. For now the page shows only in the admin view;
  // anywhere else it sends the visitor home.
  let vocaloidRequest = null;
  let vocaloidStrip = null;

  function updateVocaloidStrip() {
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

  function loadVocaloid() {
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

  // ---------- Heatmap ----------
  // Artists, or their works, by where X says their artists' accounts are based (tools/fetch_locations.py), on the country shapes of
  // tools/build_world.py. X gives some accounts only a region ("East Asia"): any place without a shape is one, and
  // stands under the map. A place opens its most liked works, one card per tweet. Comic dubbers are left out.
  // Admin view only for now.
  const HEAT_STEPS = { artists: [1, 5, 20, 100, 300], works: [1, 10, 50, 200, 1000] }; // where each shade starts
  const PLACE_WORKS = 20; // shown at first, and added by Show more
  let heatRequest = null;
  let heatPlaces = null; // name -> {name, country, works, artists}
  const placeAreas = new Map(); // country or region -> its shapes on the map
  let placeWorks = []; // the open place's works, one per tweet (see rankPlaceWorks)
  let placeList = []; // those on the page
  const DOT_SIZE = 3.5; // the radius of a small country's dot, on the whole map
  const PLACE_ARTISTS = 10; // the most liked artists of a place, shown above its works
  let heatWorld = null; // the shapes' file: its size and the regions' zooms
  let heatZoom = ""; // the region the map is zoomed to
  let heatZoomFrame = 0;
  const heatCount = (place) => (state.heatBy === "works" ? place.works.length : place.artists.size);
  const placeGrid = makeVirtualGrid({
    container: $("#place-grid"),
    isActive: () => state.view === "heatmap",
    onOpen: (i, list, btn) => openViewer(i, list, btn),
  });

  // Resolves to the open place's works on the page, once the map is drawn.
  function openHeatmap() {
    if (!items.length) return Promise.resolve(placeList); // boot shows the view again once the works are in
    const load = async (path) => {
      const res = await fetch(path);
      if (!res.ok) throw new Error(`${path}: ${res.status} ${res.statusText}`);
      return res.json();
    };
    heatRequest ||= Promise.all([load("data/world.json"), load("data/locations.json")])
      .then(([world, locations]) => drawHeatmap(world, locations))
      .catch((err) => {
        console.error(err);
        heatRequest = null; // the next visit tries again
        $("#heat-empty").hidden = false;
      });
    return heatRequest.then(() => {
      if (heatPlaces) {
        shadeHeatmap();
        renderPlace();
      }
      return placeList;
    });
  }

  // A country's flag and name, or a region's name; a few countries have no flag.
  function flagName(place) {
    if (!place.flag) return [place.name];
    const flag = new Image(20, 15);
    flag.className = "heat-flag";
    flag.alt = "";
    flag.loading = "lazy";
    flag.src = `flags/${place.flag}.webp`;
    return [flag, place.name];
  }

  // The place, then what is counted.
  function placeLabel(place, count) {
    const n = document.createElement("span");
    n.className = "heat-count";
    n.textContent = numberFmt.format(count);
    return [...flagName(place), n];
  }

  function placeButton(place, className) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = className;
    b.dataset.place = place.name;
    b.append(...placeLabel(place, heatCount(place)));
    return b;
  }

  // A map of the world whose countries with works can be shaded, noting each country's and region's shapes in areas.
  function worldMap(world, places, areas) {
    const svg = svgEl("svg", { viewBox: `0 0 ${world.w} ${world.h}`, "aria-hidden": "true" });
    const dots = [];
    for (const c of world.countries) {
      const place = places.get(c.n);
      const land = place ? { "data-place": c.n } : { class: "heat-0" };
      const shapes = [svgEl("path", { ...land, d: c.d })];
      svg.append(shapes[0]);
      if (place && c.c) {
        shapes.push(svgEl("circle", { ...land, cx: c.c[0], cy: c.c[1], r: DOT_SIZE }));
        dots.push(shapes[1]);
      }
      for (const area of [c.n, ...c.r]) areas.set(area, [...(areas.get(area) || []), ...shapes]);
    }
    svg.append(...dots); // above every country
    return svg;
  }

  const heatShade = (steps, count) => `heat-${steps.findLastIndex((min) => count >= min) + 1}`;

  function heatLegend(steps) {
    return steps.map((min, i) => {
      const li = document.createElement("li");
      li.className = `heat-${i + 1}`;
      li.textContent = i + 1 < steps.length ? min : `${min}+`; // under the start of its shade
      return li;
    });
  }

  function drawHeatmap(world, locations) {
    const names = new Map(); // every name X may use, lowercased -> the country's name here
    for (const c of world.countries) for (const n of [c.n, ...(c.x || [])]) names.set(n.toLowerCase(), c);
    const places = new Map();
    for (const it of items) {
      const based = locations[it._al];
      if (typeof based !== "string" || COMIC_DUBBERS.has(it._al)) continue;
      const country = names.get(based.toLowerCase());
      const name = country?.n || based;
      if (!places.has(name)) places.set(name, { name, country: !!country, flag: country?.f, works: [], artists: new Set() });
      places.get(name).works.push(it);
      places.get(name).artists.add(it._al);
    }
    $("#heat-map").prepend(worldMap(world, places, placeAreas));
    heatWorld = world;
    heatPlaces = places;
    drawFilm();
  }

  // Shades the map and orders the places by what the page counts, unless they already are.
  function shadeHeatmap() {
    const box = $("#view-heatmap");
    if (box.dataset.by === state.heatBy) return;
    box.dataset.by = state.heatBy;
    for (const b of $("#heat-by").children) b.setAttribute("aria-pressed", String(b.value === state.heatBy));
    const steps = HEAT_STEPS[state.heatBy];
    for (const n of document.querySelectorAll("#heat-map svg [data-place]")) {
      n.setAttribute("class", heatShade(steps, heatCount(heatPlaces.get(n.dataset.place))));
    }
    $("#heat-legend").replaceChildren(...heatLegend(steps));
    const ranked = [...heatPlaces.values()].sort((a, b) => heatCount(b) - heatCount(a) || nameCollator.compare(a.name, b.name));
    const countries = ranked.filter((p) => p.country);
    $("#heat-countries").replaceChildren(...countries.map((p) => {
      const li = document.createElement("li");
      li.style.setProperty("--share", heatCount(p) / heatCount(countries[0]));
      li.append(placeButton(p, "heat-row"));
      return li;
    }));
    $("#heat-regions").replaceChildren(...ranked.filter((p) => !p.country).map((p) => placeButton(p, "heat-region")));
  }

  // Outlines a country, or every country of a region, on the map; without a name, none.
  function outlinePlace(className, name) {
    for (const n of document.querySelectorAll(`#heat-map .${className}`)) n.classList.remove(className);
    for (const n of placeAreas.get(name) || []) n.classList.add(className);
  }

  // Moves the map to a region, or back to the world without one. The picture keeps its shape, so the page doesn't move.
  function zoomMap(region = "") {
    const { w, h, zoom } = heatWorld;
    heatZoom = zoom[region] ? region : "";
    $("#heat-world").hidden = !heatZoom;
    let to = [0, 0, w, h];
    if (heatZoom) {
      const [x, y, rw, rh] = zoom[heatZoom];
      const k = Math.max(rw / w, rh / h);
      to = [x + (rw - w * k) / 2, y + (rh - h * k) / 2, w * k, h * k];
    }
    const svg = $("#heat-map svg");
    const from = svg.getAttribute("viewBox").split(" ").map(Number);
    const start = performance.now();
    const step = (now) => {
      const t = reduceMotion.matches ? 1 : Math.min(1, Math.max(0, now - start) / 350);
      const k = 1 - (1 - t) ** 3;
      const box = from.map((v, i) => v + (to[i] - v) * k);
      svg.setAttribute("viewBox", box.join(" "));
      // The dots grow slower than the map, so they stay easy to tap without covering their neighbors.
      for (const dot of svg.querySelectorAll("circle")) dot.setAttribute("r", DOT_SIZE * Math.sqrt(box[2] / w));
      if (t < 1) heatZoomFrame = requestAnimationFrame(step);
    };
    cancelAnimationFrame(heatZoomFrame);
    step(start);
  }
  $("#heat-world").addEventListener("click", () => zoomMap());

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

  // Shows the place the address names, or none.
  function renderPlace() {
    const place = heatPlaces.get(state.place);
    for (const b of document.querySelectorAll("#view-heatmap button[data-place]")) {
      b.setAttribute("aria-pressed", String(b.dataset.place === place?.name));
    }
    outlinePlace("picked", place?.name);
    $("#place").hidden = !place;
    const shown = $("#place-title").textContent;
    if (!place) {
      placeWorks = placeList = [];
      return placeGrid.setData(placeList);
    }
    if (shown === place.name && placeList.length) return placeGrid.relayout(); // back on the page: as it was left
    $("#place-title").textContent = place.name;
    // A region zooms the map to it; a country keeps the zoom it is in.
    if (!place.country) zoomMap(place.name);
    else if (heatZoom && !placeAreas.get(heatZoom).includes(placeAreas.get(place.name)[0])) zoomMap();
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
    renderPlace();
    writeUrl(undefined, true);
    if (!heatPlaces.get(name).country) return zoomMap(name); // stays at the map, to pick a country
    $("#place").scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" });
  });

  $("#heat-by").addEventListener("click", (e) => {
    if (!e.target.value || e.target.value === state.heatBy) return;
    state.heatBy = e.target.value;
    if (heatPlaces) {
      shadeHeatmap();
      renderPlace();
    }
    writeUrl();
  });

  // Pointing at a region or a listed country outlines it like pointing at the map does.
  $("#view-heatmap").addEventListener("pointerover", (e) => {
    outlinePlace("lit", e.target.closest("button[data-place]")?.dataset.place);
  });
  $("#view-heatmap").addEventListener("pointerleave", () => outlinePlace("lit"));

  $("#heat-map").addEventListener("pointermove", (e) => {
    const tip = $("#heat-tip");
    const place = e.pointerType === "touch" ? null : heatPlaces?.get(e.target.closest("[data-place]")?.dataset.place);
    tip.hidden = !place;
    if (!place) return;
    const name = tip.querySelector("strong");
    if (name.textContent !== place.name) name.replaceChildren(...flagName(place));
    tip.querySelector(".heat-tip-works").textContent = numberFmt.format(place.works.length);
    tip.querySelector(".heat-tip-artists").textContent = numberFmt.format(place.artists.size);
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    const left = x + 16 + tip.offsetWidth > box.width ? x - 16 - tip.offsetWidth : x + 16;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${Math.max(0, Math.min(e.clientY - box.top + 16, box.height - tip.offsetHeight))}px`;
  });
  $("#heat-map").addEventListener("pointerleave", () => ($("#heat-tip").hidden = true));

  // The film under the heatmap: a second map that plays Malfoid's first weeks by the hour, on the site's clock. It counts the
  // works posted up to the hour it shows, earlier ones from its first hour on.
  const FILM_FROM = Date.parse("2026-09-21T00:00+10:00");
  const FILM_LAST = (Date.parse("2026-11-01T00:00+11:00") - FILM_FROM) / 36e5 - 1;
  const FILM_HOUR_MS = 22; // how long an hour lasts
  const FILM_GLOW_MS = 900; // a country's glow, which ends before the next one starts, so none flickers
  const FILM_RANK_MS = 150; // how often the list is put in order while it plays
  const filmHourFmt = new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, month: "short", day: "numeric", hour: "numeric" });
  let filmCountries = []; // {name, totals: works by each hour, shapes, row, glowed}
  let filmHour = 0;
  let filmFrame = 0; // the animation frame while it plays
  let filmRanked = 0; // when the list was last put in order

  function drawFilm() {
    const areas = new Map();
    $("#film-map").append(worldMap(heatWorld, heatPlaces, areas));
    filmCountries = [...heatPlaces.values()].filter((p) => p.country).map((place) => {
      const totals = new Array(FILM_LAST + 1).fill(0);
      for (const it of place.works) {
        const hour = Math.max(0, Math.floor(((it.p || it.d) - FILM_FROM) / 36e5));
        if (hour <= FILM_LAST) totals[hour]++;
      }
      for (let h = 1; h <= FILM_LAST; h++) totals[h] += totals[h - 1];
      const row = document.createElement("li");
      row.className = "heat-row";
      row.append(...placeLabel(place, 0));
      return { name: place.name, totals, shapes: areas.get(place.name), row, glowed: 0 };
    });
    $("#film-legend").append(...heatLegend(HEAT_STEPS.works));
    $("#film-hour").max = FILM_LAST;
    showFilmHour(0);
  }

  function showFilmHour(hour) {
    filmHour = hour;
    for (const c of filmCountries) {
      const shade = heatShade(HEAT_STEPS.works, c.totals[hour]);
      if (!c.shapes[0].classList.contains(shade)) for (const n of c.shapes) n.setAttribute("class", shade);
    }
    const label = filmHourFmt.format(FILM_FROM + hour * 36e5);
    const slider = $("#film-hour");
    slider.value = hour;
    slider.setAttribute("aria-valuetext", label);
    slider.style.setProperty("--at", hour / FILM_LAST);
    $("#film-date").textContent = label;
    if (!filmFrame || performance.now() - filmRanked > FILM_RANK_MS) rankFilm();
  }

  // Counts the countries and puts their list in order; while the film plays, the rows slide to their new ranks.
  function rankFilm() {
    filmRanked = performance.now();
    const count = (c) => c.totals[filmHour];
    const ranked = [...filmCountries].sort((a, b) => count(b) - count(a) || nameCollator.compare(a.name, b.name));
    const moving = filmFrame && !reduceMotion.matches ? ranked.filter((c) => !c.row.hidden) : [];
    const before = moving.map((c) => c.row.getBoundingClientRect().top);
    for (const c of ranked) {
      c.row.style.setProperty("--share", count(c) / count(ranked[0]));
      c.row.lastChild.textContent = numberFmt.format(count(c));
      c.row.hidden = !count(c);
    }
    const list = $("#film-countries");
    if (ranked.some((c, i) => list.children[i] !== c.row)) list.append(...ranked.map((c) => c.row));
    for (const c of moving) for (const a of c.row.getAnimations()) a.cancel();
    const slides = moving.map((c, i) => before[i] - c.row.getBoundingClientRect().top);
    moving.forEach((c, i) => {
      if (slides[i]) c.row.animate({ transform: [`translateY(${slides[i]}px)`, "none"] }, { duration: 300, easing: "ease-out" });
    });
  }

  // Lights up the countries with works posted after one hour, up to another.
  function glowFilm(after, upTo) {
    if (reduceMotion.matches) return;
    const now = performance.now();
    for (const c of filmCountries) {
      if (c.totals[after] === c.totals[upTo] || now - c.glowed < FILM_GLOW_MS) continue;
      c.glowed = now;
      for (const n of c.shapes) n.animate({ fill: ["var(--text)", getComputedStyle(n).fill] }, { duration: FILM_GLOW_MS, easing: "ease-out" });
    }
  }

  function stopFilm() {
    if (!filmFrame) return;
    cancelAnimationFrame(filmFrame);
    filmFrame = 0;
    $("#film-play").setAttribute("aria-label", "Play");
    rankFilm();
  }

  // Plays from the hour it shows, or from the start once it has ended.
  function playFilm() {
    const from = filmHour === FILM_LAST ? 0 : filmHour;
    showFilmHour(from);
    const start = performance.now();
    const step = (now) => {
      if (state.view !== "heatmap") return stopFilm();
      const before = filmHour;
      const hour = Math.min(FILM_LAST, from + Math.max(0, Math.floor((now - start) / FILM_HOUR_MS)));
      if (hour !== before) {
        showFilmHour(hour);
        glowFilm(before, hour);
      }
      if (hour === FILM_LAST) return stopFilm();
      filmFrame = requestAnimationFrame(step);
    };
    filmFrame = requestAnimationFrame(step);
    $("#film-play").setAttribute("aria-label", "Pause");
  }

  $("#film-play").addEventListener("click", () => {
    if (filmFrame) stopFilm();
    else if (filmCountries.length) playFilm();
  });
  $("#film-hour").addEventListener("input", (e) => {
    const hour = +e.target.value; // read first: stopping leaves the film where it was
    stopFilm();
    if (filmCountries.length) showFilmHour(hour);
  });

  // Home carries the stats line, whose "i" opens and closes its coverage note; the choice lasts for the browser tab's visit.
  // Every other page drops the line and shows its note outright. The main site's Gallery, Artists, Shuffle and On This Day have none.
  // The note starts open, except in the admin view (tools/serve.py with the eye on), which starts with it closed.
  const hasNote = (view) => !["gallery", "artists", "shuffle", "onthisday", "hall-of-fame", "heatmap", "about"].includes(view);
  const NOTE_CLOSED_KEY = "malfoid-note-closed-home";
  let noteChoice = null; // "1" closed, "0" opened during this visit
  try {
    noteChoice = sessionStorage.getItem(NOTE_CLOSED_KEY);
  } catch {
    // Storage blocked: the choice lasts until the page is left.
  }
  // Decided before the manifest says whether this is the admin view, so the note doesn't flash; corrected after.
  let homeNoteClosed = noteChoice === null ? onLocalhost && !visitorView : noteChoice === "1";

  function setNotes(open) {
    $("#info-toggle").setAttribute("aria-expanded", String(open));
    $("#hero-notes").classList.toggle("open", open);
  }

  function showView() {
    if (state.view === "gallery") {
      needTags();
      needTexts();
    }
    renderQuote();
    $("#hero-title").textContent = viewTitle(state.view);
    el.dayPick.hidden = state.view !== "onthisday";
    setDayPick(false);
    el.heroMeta.hidden = state.view !== "home";
    $("#hero-notes").hidden = !hasNote(state.view);
    homeWall.hidden = state.view !== "home";
    setNotes(hasNote(state.view) && !(state.view === "home" && homeNoteClosed));
    for (const v of VIEWS) $(`#view-${v}`).hidden = state.view !== v;
    // The Timeline gathers early works from every platform, so it has its own coverage note.
    $("#tl-coverage").hidden = state.view !== "timeline";
    $("#x-coverage").hidden = ["timeline", "emotes", "vocaloid", "malfoidverse"].includes(state.view);
    $("#vocaloid-coverage").hidden = state.view !== "vocaloid";
    $("#sites-coverage").hidden = state.view !== "malfoidverse";
    // The Malfoidverse page already lists these sites, so the footer drops its line pointing to them.
    $("#footer-sites").hidden = state.view === "malfoidverse";
    for (const a of document.querySelectorAll(".nav a[data-view]")) {
      if (a.dataset.view === state.view) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    placeNavPill(true);
    setMoreMenu(false);
    if (state.view === "emotes") {
      if (emoteSets.length) renderEmotes();
      else loadEmotes();
    }
    if (state.view === "vocaloid") {
      loadVocaloid();
      scheduleRail();
    }
    if (state.view === "hall-of-fame") openMuseum();
    if (state.view === "heatmap") openHeatmap();
    else placeGrid.schedule();
    museumGrid.schedule();
    if (state.view === "gallery") {
      grid.relayout();
      showKind();
    } else grid.schedule(); // drops grid nodes while hidden
    if (state.view === "shuffle") shuffleGrid.relayout();
    else shuffleGrid.schedule();
    for (const m of dayShown) {
      if (state.view === "onthisday") m.grid.relayout();
      else m.grid.schedule();
    }
    if (state.view === "timeline") requestAnimationFrame(updateRail);
    if (state.view === "artists" && !el.artists.childElementCount && items.length) renderArtists();
    if (state.view === "home") requestAnimationFrame(drawChart);
  }

  // Entering Shuffle, or Gallery, Artists and On This Day while ordered randomly, deals a fresh shuffle.
  function enterView(view) {
    if (view === "shuffle") state.seed = newSeed();
    if (view === "onthisday") daySeed = newSeed();
    const shuffleGallery = view === "gallery" && state.sort === "shuffle";
    const shuffleArtists = view === "artists" && el.artistSort.value === "random";
    const artistsShown = el.artists.childElementCount > 0; // otherwise showView renders them
    if (shuffleGallery) gallerySeed = newSeed();
    if (shuffleArtists) artistSeed = newSeed();
    state.view = view;
    showView(); // the grid must be visible before it measures itself
    if (view === "shuffle") renderShuffle();
    if (view === "onthisday") renderOnThisDay(); // also picks up a new day
    if (shuffleGallery) applyFilters();
    if (shuffleArtists && artistsShown) renderArtists();
  }

  // Back/forward and hand-edited links rebuild the whole state from the address bar.
  // Visitors can't enter the Hall of Fame before it opens; its links, and its address, tell them when.
  const hallSoon = $("#hall-soon");
  $("#hall-soon-close").addEventListener("click", () => hallSoon.close());
  hallSoon.addEventListener("cancel", (e) => e.preventDefault()); // Escape leaves it open
  hallSoon.addEventListener("click", (e) => {
    const r = hallSoon.getBoundingClientRect(); // its own padding is the dialog too, so go by the place clicked
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (e.target === hallSoon && !inside) hallSoon.close();
  });
  function holdHall() {
    if (adminView || state.view !== "hall-of-fame") return false;
    state.view = DEFAULT_VIEW;
    writeUrl();
    hallSoon.showModal();
    return true;
  }

  // An address without its work and page number: which view it shows, with which filters.
  function viewUrl(url) {
    const u = new URL(url, location.href);
    u.searchParams.delete("work");
    u.searchParams.delete("page");
    return u.href;
  }

  function restoreFromUrl() {
    if (leavingViewer) return finishLeaving(); // the page already shows the closed work
    const url = location.pathname + location.search + location.hash;
    // Back from the viewer to the view under it, which is still in place: only the viewer closes.
    if (el.viewer.open && !history.state?.viewer && !new URLSearchParams(location.search).has("work") && viewUrl(url) === viewUrl(lastUrl)) return closeViewer();
    if (url === lastUrl) return; // popstate and hashchange can both fire for one traversal
    lastUrl = url;

    const viewBefore = state.view;
    const work = readUrl();
    holdHall();
    comicArtistBefore = null; // a history entry keeps its order
    const page = state.page;
    syncControls();
    applyFilters(); // may reset the page when the filter key changed
    state.page = page; // the URL's page wins on history navigation
    renderPage();
    if (state.view === "shuffle") renderShuffle();
    if (state.view === "onthisday") renderOnThisDay();
    showView();
    if (state.view === "hall-of-fame" && viewBefore !== "hall-of-fame") {
      const at = museumAt;
      returnToMuseum();
      requestAnimationFrame(() => { // the browser's own idea of the place comes in between
        museumAt = at;
        returnToMuseum();
      });
    }

    const list =
      state.view === "shuffle" ? shuffleList
        : state.view === "onthisday" ? dayList
          : state.view === "timeline" ? tlView.list
            : state.view === "hall-of-fame" ? museumList
              : state.view === "heatmap" ? placeList
                : state.view === "gallery" ? galleryCards
                  : null;
    const idx = work && list ? slotOf(list, work) : -1;
    if (idx >= 0) {
      if (state.view === "gallery") {
        state.page = Math.floor(idx / perPage) + 1;
        renderPage();
        grid.scrollToIndex(idx - pageStart);
      } else if (state.view === "shuffle") {
        shuffleGrid.scrollToIndex(idx);
      } else if (state.view === "onthisday") {
        const { grid: g, local } = daySlot(idx);
        g.scrollToIndex(local);
      } else if (state.view === "timeline") {
        timelineCard(idx)?.scrollIntoView({ block: "center" });
      }
      openInSlot(list, idx, list[idx].f === work ? list[idx] : itemByFile.get(work), false);
    } else if (el.viewer.open) {
      el.viewer.close();
    }

    // A Shuffle link without a seed gets one, and an old #random link its new name, recorded without adding another entry.
    if (state.view === "shuffle" && (!new URLSearchParams(location.search).has("seed") || location.hash !== "#shuffle"))
      writeUrl(idx >= 0 ? work : undefined);
  }

  window.addEventListener("popstate", restoreFromUrl);
  window.addEventListener("hashchange", restoreFromUrl);

  for (const a of document.querySelectorAll(".nav a[data-view], .footer a[data-view], .ideas-note a[data-view], .shelf-visit")) {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (a.dataset.view === "hall-of-fame" && !adminView) return hallSoon.showModal();
      const returning = a.dataset.view === "hall-of-fame" && state.view !== "hall-of-fame";
      enterView(a.dataset.view || DEFAULT_VIEW);
      writeUrl(undefined, true);
      if (returning) returnToMuseum();
      else window.scrollTo({ top: 0 });
    });
  }

  // ---------- Theme ----------

  // The switch at the bottom of the More menu: on is dark.
  const themeBtn = $("#theme-toggle");
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  const currentTheme = () => document.documentElement.dataset.theme || (systemDark.matches ? "dark" : "light");
  const labelTheme = () => themeBtn.setAttribute("aria-checked", String(currentTheme() === "dark"));
  function setTheme(next) {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch (e) {
      // Private mode or blocked storage: the choice just won't persist.
    }
    labelTheme();
    museum?.setTheme(next === "dark");
  }
  // The new theme spreads out in a circle from the switch, where the browser can animate the change.
  themeBtn.addEventListener("click", () => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    if (!document.startViewTransition || reduceMotion.matches) return setTheme(next);
    const r = themeBtn.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    // sparkle(x, y);
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(() => setTheme(next)).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 500, easing: "cubic-bezier(0.2, 0, 0, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    }).catch(() => { }); // a second quick click skips this transition; the theme still changes
  });
  systemDark.addEventListener("change", labelTheme);
  labelTheme();

  // ---------- Controls ----------

  let searchTimer = 0;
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

  // Artist suggestions under the Gallery and Artist Lookup searches: handles (current or former) that start with, then
  // contain, the typed text, ignoring case, "_" and "."; artists with more works first.
  const SUGGEST_MAX = 8;
  const GALLERY_SUGGEST_MAX = 10; // the Gallery's, artists and tags together

  function artistSuggestions(text, max = SUGGEST_MAX) {
    const q = foldSearch(text.trim()).replace(/^@/, "").replace(/[_.\s]/g, "");
    if (!q) return [];
    const ranked = [];
    for (const s of artistStats.values()) {
      const names = [s.key, ...s.formers].map((h) => h.replace(/[_.]/g, ""));
      const rank = names.some((n) => n.startsWith(q)) ? 0 : names.some((n) => n.includes(q)) ? 1 : -1;
      if (rank >= 0) ranked.push([rank, s]);
    }
    return ranked
      .sort((a, b) => a[0] - b[0] || b[1].count - a[1].count || a[1].key.localeCompare(b[1].key))
      .slice(0, max)
      .map(([, s]) => s);
  }

  // Tags whose name starts with, then has a word starting with, then holds the typed text; most works first.
  // "-tag" offers to hide the tag, Danbooru-style. Tags already picked that way are left out.
  function tagSuggestions(text, max) {
    const raw = foldSearch(text.trim());
    const not = raw.startsWith("-");
    const q = raw.replace(/^-/, "").trim().replace(/_/g, " ");
    if (!q || raw.startsWith("@")) return [];
    const picked = not ? state.notTags : state.tags;
    const ranked = [];
    for (const t of tagList) {
      if (picked.includes(t.name)) continue;
      const rank = t.label.startsWith(q) ? 0 : t.label.includes(" " + q) ? 1 : t.label.includes(q) ? 2 : -1;
      if (rank >= 0) ranked.push([rank, t]);
    }
    return ranked
      .sort((a, b) => a[0] - b[0] || b[1].n - a[1].n)
      .slice(0, max)
      .map(([rank, tag]) => ({ tag, not, rank }));
  }

  // Artists and tags: half the rows each, and either takes the rows the other leaves. Handles and tag words that start
  // with the text come first, artists before tags.
  function gallerySuggestions(text) {
    // "-@handle" offers artists to hide, leaving out those hidden already.
    if (text.trim().startsWith("-@")) {
      return artistSuggestions(text.trim().slice(1), GALLERY_SUGGEST_MAX + state.notArtists.length)
        .filter((s) => !state.notArtists.some((h) => resolveHandle(h) === s.key))
        .slice(0, GALLERY_SUGGEST_MAX)
        .map((s) => ({ hideArtist: s }));
    }
    // "daily @some" completes the handle being typed and keeps the words before it.
    const [, rest, mention] = text.match(/^(.*\S)\s+([@＠]\S+)$/) || [];
    if (mention) return artistSuggestions(mention, GALLERY_SUGGEST_MAX).map((s) => ({ ...s, rest }));
    const artists = text.trim().startsWith("-") ? [] : artistSuggestions(text, GALLERY_SUGGEST_MAX);
    const tags = tagSuggestions(text, GALLERY_SUGGEST_MAX);
    const nArtists = Math.min(artists.length, Math.max(GALLERY_SUGGEST_MAX / 2, GALLERY_SUGGEST_MAX - tags.length));
    const shown = [...artists.slice(0, nArtists), ...tags.slice(0, GALLERY_SUGGEST_MAX - nArtists)];
    const q = foldSearch(text.trim()).replace(/^@/, "").replace(/[_.\s]/g, "");
    const strong = (s) => (s.tag ? s.rank < 2 : [s.key, ...s.formers].some((h) => h.replace(/[_.]/g, "").startsWith(q)));
    return [...shown.filter(strong), ...shown.filter((s) => !strong(s))];
  }

  // The typed text as filters, when every word names one: one tag ("black coat", "-black_coat") or several words,
  // Danbooru-style, each a tag, "-tag", "@handle" or "-@handle" ("apple -black_coat -@someone"). Tags are [name, hide]
  // pairs, artists lowercased handles; there is one `artist` at most.
  function typedFilters(text) {
    const raw = foldSearch(text.trim());
    const one = raw.replace(/^-/, "").trim().replace(/\s+/g, "_");
    if (tagByName.has(one)) return { tags: [[one, raw.startsWith("-")]], hides: [], artist: "" };
    const tags = [];
    const hides = [];
    let artist = "";
    for (const w of raw.split(/\s+/).filter(Boolean)) {
      if (w.startsWith("-@") && artistStats.has(resolveHandle(w.slice(2)))) hides.push(w.slice(2));
      else if (!artist && w.startsWith("@") && artistStats.has(resolveHandle(w.slice(1)))) artist = resolveHandle(w.slice(1));
      else if (tagByName.has(w.replace(/^-/, ""))) tags.push([w.replace(/^-/, ""), w.startsWith("-")]);
      else return null;
    }
    return tags.length || hides.length || artist ? { tags, hides, artist } : null;
  }

  // Moves tags, hidden artists and an artist from the search box into the filters; without one the picked artist stays.
  function addSearchTags(pairs, hides = [], artist = "") {
    clearTimeout(searchTimer);
    let tags = state.tags;
    let notTags = state.notTags;
    for (const [name, hide] of pairs) {
      tags = tags.filter((t) => t !== name);
      notTags = notTags.filter((t) => t !== name);
      if (hide) notTags = [...notTags, name];
      else tags = [...tags, name];
    }
    state.q = "";
    if (artist) {
      state.artist = artistStats.get(artist).handle;
      state.notArtists = state.notArtists.filter((h) => resolveHandle(h) !== artist);
    }
    state.notArtists = [...new Set([...state.notArtists, ...hides])];
    // Hiding the picked artist would show nothing, so it drops the pick instead.
    if (state.artist && hides.some((h) => resolveHandle(h) === resolveHandle(state.artist.toLowerCase()))) state.artist = "";
    syncControls();
    setTags(tags, notTags);
  }

  // Wires a suggestion list to a search box; `source` gives the suggestions for its text, artists or { tag, not },
  // and `onPick` gets the chosen one after the list closes.
  function attachSuggest(input, list, source, onPick) {
    let suggestions = [];
    let active = -1;

    function setActive(i) {
      active = i;
      for (const [n, li] of [...list.children].entries()) li.setAttribute("aria-selected", String(n === i));
      if (i >= 0) input.setAttribute("aria-activedescendant", `${list.id}-${i}`);
      else input.removeAttribute("aria-activedescendant");
    }

    function close() {
      suggestions = [];
      list.hidden = true;
      list.replaceChildren();
      input.setAttribute("aria-expanded", "false");
      setActive(-1);
    }

    function open() {
      suggestions = source(input.value);
      if (!suggestions.length) return close();
      list.replaceChildren(...suggestions.map((s, i) => {
        const li = document.createElement("li");
        li.id = `${list.id}-${i}`;
        li.setAttribute("role", "option");
        const artist = s.hideArtist || (!s.tag && s);
        if (s.tag) {
          li.className = s.not ? "suggest-tag suggest-not" : "suggest-tag";
          li.innerHTML = '<span class="suggest-pic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg></span><span class="suggest-name"></span><span class="suggest-n"></span>';
          li.querySelector(".suggest-name").textContent = s.tag.label;
          li.querySelector(".suggest-n").textContent = numberFmt.format(s.tag.n);
          if (s.not) li.setAttribute("aria-label", "Hide " + s.tag.label);
        } else {
          const name = document.createElement("span");
          name.className = "suggest-name";
          name.textContent = "@" + artist.handle;
          li.append(profilePicture(artist.key), name);
          if (s.hideArtist) {
            li.className = "suggest-not";
            li.setAttribute("aria-label", "Hide @" + artist.handle);
          }
        }
        li.addEventListener("pointerdown", (e) => e.preventDefault()); // keeps focus in the box
        li.addEventListener("pointermove", () => active !== i && setActive(i));
        li.addEventListener("click", () => pick(i));
        return li;
      }));
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      setActive(-1);
    }

    function pick(i) {
      const s = suggestions[i];
      if (!s) return;
      close();
      onPick(s);
    }

    input.addEventListener("input", open);
    input.addEventListener("focus", open);
    input.addEventListener("blur", close);
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (list.hidden) open();
        if (!suggestions.length) return;
        e.preventDefault();
        const n = suggestions.length;
        setActive(e.key === "ArrowDown" ? (active + 1) % n : (active - 1 + n + (active < 0)) % n);
      } else if (e.key === "Enter" && active >= 0) {
        e.preventDefault();
        pick(active);
      } else if (e.key === "Escape" && !list.hidden) {
        e.preventDefault(); // closes the list without clearing the box
        close();
      }
    });
  }

  attachSuggest(el.q, el.qSuggest, gallerySuggestions, (s) => {
    clearTimeout(searchTimer);
    if (s.tag) addSearchTags([[s.tag.name, s.not]]);
    else if (s.hideArtist) addSearchTags([], [s.hideArtist.key]);
    else setArtist(s.handle, s.rest);
  });
  // Enter on tag names, "@handle" or "-@handle", with no suggestion chosen, moves them into the filters.
  el.q.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || e.defaultPrevented) return;
    const typed = typedFilters(el.q.value);
    if (!typed) return;
    e.preventDefault();
    addSearchTags(typed.tags, typed.hides, typed.artist);
    el.q.blur(); // closes the suggestions, and the box stays ready for the next search
    el.q.focus();
  });
  attachSuggest(el.artistQ, el.artistSuggest, (text) =>
    artistSuggestions(text, Infinity).filter(inLookup).slice(0, SUGGEST_MAX), openArtist);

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
  $("#shuffle-btn").addEventListener("click", reshuffle);
  // The one under the works goes back up first; the cards up there are drawn a frame later, for the deal to gather.
  $("#shuffle-again").addEventListener("click", () => {
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => requestAnimationFrame(reshuffle));
  });
  el.daySort.addEventListener("change", () => {
    state.daySort = el.daySort.value;
    if (state.daySort === "shuffle") daySeed = newSeed();
    renderOnThisDay();
    writeUrl(undefined, true);
  });
  el.shuffleWeek.addEventListener("change", () => {
    state.week = el.shuffleWeek.value;
    renderShuffle();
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
  $("#more-btn").addEventListener("click", () => setMoreMenu($("#more-menu").hidden));
  el.dayPickBtn.addEventListener("click", () => setDayPick(el.dayPickMenu.hidden));
  el.dayPickDays.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-day]");
    if (b) pickDay(Number(b.dataset.day));
  });
  $("#day-pick-today").addEventListener("click", () => pickDay(new Date().getDate()));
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
  el.tagsBtn.addEventListener("click", () => openTagMenu(el.tagPop.hidden));
  el.tagQ.addEventListener("input", renderTagMenu);
  el.tagQ.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault(); // the toolbar is a form
    // The best match; "-tag" hides it, as on Danbooru.
    el.tagList.querySelector(el.tagQ.value.trim().startsWith("-") ? ".tag-not" : ".tag-add")?.click();
    el.tagQ.value = "";
    renderTagMenu();
  });
  document.addEventListener("pointerdown", (e) => e.target.closest("#tags-field") || openTagMenu(false));
  el.tagsField.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || el.tagPop.hidden) return;
    e.stopPropagation();
    openTagMenu(false);
    el.tagsBtn.focus();
  });
  el.tagsField.addEventListener("focusout", (e) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) openTagMenu(false);
  });
  document.addEventListener("pointerdown", (e) => e.target.closest(".day-pick") || setDayPick(false));
  el.dayPick.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || el.dayPickMenu.hidden) return;
    e.stopPropagation();
    setDayPick(false);
    el.dayPickBtn.focus();
  });
  el.dayPick.addEventListener("focusout", (e) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setDayPick(false);
  });
  document.addEventListener("pointerdown", (e) => e.target.closest(".nav-more") || setMoreMenu(false));
  $(".nav-more").addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || $("#more-menu").hidden) return;
    setMoreMenu(false);
    $("#more-btn").focus();
  });
  $(".nav-more").addEventListener("focusout", (e) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setMoreMenu(false);
  });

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
  $("#info-toggle").addEventListener("click", (e) => {
    const open = e.currentTarget.getAttribute("aria-expanded") !== "true";
    homeNoteClosed = !open;
    try {
      sessionStorage.setItem(NOTE_CLOSED_KEY, open ? "0" : "1");
    } catch {
      // Storage blocked: the choice lasts until the page is left.
    }
    setNotes(open);
  });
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

  window.addEventListener("keydown", (e) => {
    if (e.key === "/" && !el.viewer.open && document.activeElement.tagName !== "INPUT" && (state.view === "gallery" || state.view === "artists")) {
      e.preventDefault();
      (state.view === "artists" ? el.artistQ : el.q).focus();
    }
    // A stray press would throw the visitor to an end of the walk.
    if ((e.key === "Home" || e.key === "End") && state.view === "hall-of-fame") e.preventDefault();
  });

  // ---------- Boot ----------

  function renderHero(data) {
    const lostItems = items.filter((it) => it.l);
    // The info button rides along with the date, so it never wraps onto a line by itself.
    const date = document.createElement("span");
    date.className = "nowrap";
    date.append(fmtDate(data.generated), $("#info-toggle"));
    el.heroMeta.replaceChildren(
      `${numberFmt.format(totalWorks())} works · ${plural(totalArtists(), "artist", "artists")} · Updated `,
      date,
    );

    // Explain lost tweets; the note stays empty (and hidden) when the site has none.
    el.lostNote.replaceChildren();
    if (lostItems.length) {
      const strong = document.createElement("strong");
      strong.textContent = "Lost tweets";
      el.lostNote.append(
        strong,
        " are works whose original post on Twitter is either: deleted by the artist themselves, protected accounts, or account no longer exists / suspended",
        document.createElement("br"),
        "The art was saved before it was gone, so it stays here with an orange tag, but its link to Twitter no longer opens"
      );
    }
  }

  async function boot() {
    buildDateOptions();
    const workParam = readUrl();
    syncControls();
    showView();

    let data;
    try {
      const [res] = await Promise.all([fetch(dataUrl("data/manifest.json")), loadPicks(), loadEarly(), ...TAGS.map((t) => t.load()), /* H marks: loadHMarks(), */ loadSettings(), loadLocalMedia()]);
      setupAdminToggle(res);
      if (!adminView) hiddenViews = [...hiddenViews, "heatmap"]; // in the admin view only for now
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
    items = data.items.filter((it) => (localFiles ? localFiles.has(it.f) : !it.j));
    const t = data.totals;
    // The site's numbers count the main folder's works only: when all of them are shown, the manifest's totals stand
    // (an H folder work that is also in the main folder doesn't change them); otherwise count the works shown.
    const mainCount = data.items.reduce((n, it) => n + (it.j ? 0 : 1), 0);
    const allHere = items.reduce((n, it) => n + (it.j ? 0 : 1), 0) === mainCount;
    if (allHere && t && Number.isInteger(t.works) && Number.isInteger(t.artists)) manifestTotals = t;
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
    if (data.releaseBase && isSafeUrl(data.releaseBase)) releaseBase = data.releaseBase;
    const followers = data.followers || {};
    const gone = new Set(Array.isArray(data.gone) ? data.gone : []);
    avatarKeys = new Set(Array.isArray(data.avatars) ? data.avatars : []);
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
})();
