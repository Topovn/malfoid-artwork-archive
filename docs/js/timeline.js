// The Timeline page.
import { $, byFile, dataUrl, fmtLikes, isSafeUrl, items, postedMs, state, thumbUrl } from "./state.js?v=20270102-04";
import { cardLabel, clipBadge, makeHit, setArtistLink, setClip, workHref } from "./cards.js?v=20270102-04";
import { badge, moreButton, reduceMotion, rowsToShow, scaled } from "./ui.js?v=20270102-04";
import { earlyAlt, openViewer } from "./viewer.js?v=20270102-04";
import { makePick, setPick } from "./favorites.js?v=20270102-04";
import { keyIso, keyMs } from "./dates.js?v=20270102-04";
import { updateVocaloidStrip } from "./vocaloid.js?v=20270102-04";

const TIMELINE_VIEW_END = "2026-10-01"; // the Timeline tab covers the early days, before the October wave
const TIMELINE_MORE_FROM = "2026-09-28"; // days from this on, when the works poured in, end in Show more; all others show whole
const TIMELINE_BIG_BEFORE = "2026-09-27"; // days before this show their works at the early years' larger size
const TIMELINE_MONTHS_FROM = "2025"; // earlier years show as one group each
const TIMELINE_DAYS_FROM = "2026"; // earlier years (from TIMELINE_MONTHS_FROM) show one group per month, later ones one per day

// One list down a rail; a red line follows the scroll and each date's dot turns red once the line reaches it.

export const tlView = { list: [], entries: [], strip: null, width: 0 }; // width: the one its entries were last trimmed at
let earlyItems = []; // from data/early.json: anonymized, Timeline only, never in the gallery or shelves
const tlDayFmt = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const tlMonthShort = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const tlMonthFmt = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

export async function loadEarly() {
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

export function buildTimelineView() {
  // Each work's day in UTC ("YYYY-MM-DD"), or "" when only its year is known.
  const order = new Map(earlyItems.map((it, i) => [it, i]));
  const info = new Map();
  const key = (it) => {
    let k = info.get(it);
    if (k) return k;
    if (it._early) {
      const day = it.p ? keyIso(it.p) : it.d;
      k = { year: day ? day.slice(0, 4) : String(it.e.year), day, ms: it.p || (it.d ? keyMs(it.d) : 0) };
    } else {
      const ms = postedMs(it) || it.d;
      k = it.p || !it.y ? { year: keyIso(ms).slice(0, 4), day: keyIso(ms), ms } : { year: String(it.y), day: "", ms };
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
export function buildJumpStrip(track, jumps, end) {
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
export function updateJumpStrip(view) {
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
export function updateRail() {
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
export const scheduleRail = () => {
  if (!railFrame) railFrame = requestAnimationFrame(() => ((railFrame = 0), updateRail(), updateVocaloidStrip()));
};
window.addEventListener("scroll", scheduleRail, { passive: true });
window.addEventListener("resize", scheduleRail);

// A work's card on the Timeline, its entry opened as far as that card: links and the viewer reach works that
// Show more still holds back.
export function timelineCard(index) {
  const card = $(`#tl-list .tl-card[data-index="${index}"]`);
  const entry = card && tlView.entries.find((x) => x.works.includes(index));
  while (card && (card.hidden || card.parentElement.hidden)) {
    entry.opened++;
    trimEntries([entry]);
  }
  return card;
}

// After the viewer closes on a Timeline work, bring that card into view and focus it.
export function focusTimelineCard(index) {
  const card = timelineCard(index);
  if (!card) return;
  const r = card.getBoundingClientRect();
  if (r.top < scaled(120) || r.bottom > window.innerHeight) card.scrollIntoView({ block: "center" });
  card.firstChild.focus({ preventScroll: true });
}
