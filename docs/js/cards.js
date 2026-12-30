// The cards works are shown on: the grid that draws only those near the screen, clips, and the shuffle animation.
import { fmtLikes, kindLabel, linkFor, mediaUrl, pickSet, thumbUrl, VIDEO_EXTS } from "./state.js?v=20261231-23";
import { badge, onScreen, openOnClick, phone, reduceMotion, topbar } from "./ui.js?v=20261231-23";
import { makePick, setPick } from "./favorites.js?v=20261231-23";

const CELL_RATIO = 1.25; // height / width of a grid cell
const OVERSCAN = 2; // rows rendered above and below the viewport

// A card's open area: a link to the work, which opens in the viewer on a plain click.
export function makeHit(open) {
  const a = document.createElement("a");
  a.className = "card-hit";
  openOnClick(a, open);
  return a;
}

// The work's address in the whole Gallery; an early work has none and links to its picture.
export const workHref = (it) => (it._early ? it.e.full : `?work=${encodeURIComponent(it.f)}#gallery`);

// Puts the work's or artist's link (linkFor) after the card's open button, or takes it off a recycled card.
export function setArtistLink(card, it) {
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

export function cardLabel(it) {
  return (
    `Work by @${it.a}` +
    (it.v != null ? `, about ${fmtLikes(it.v)} likes` : "") +
    (it.k === "anim" ? ", " + kindLabel(it).toLowerCase() : "") +
    (it.l ? ", lost tweet" : "") +
    (pickSet.has(it.f) ? ", in My Personal Favorite" : "")
    // + (hmarksEditable && inH(it) ? ", in H" : "") // H marks are turned off, see below
  );
}

// ---------- Clips on cards ----------
// Short clips play, muted and looping, on every card in sight. The video lies over the card's picture, which stays for
// the viewer to fly from, and shows once it runs; where the browser won't play it, the picture remains.
export const LOOP_UNDER = 16; // seconds, so clips of up to 15 play; longer clips show as pictures, also in Home's wall and the Museum
const loopsOnCard = (it) => it.k === "anim" && VIDEO_EXTS.has(it.x) && it.s < LOOP_UNDER;
// The badge of a clip that waits to be opened; one that plays on its card needs none.
export const clipBadge = (it) => (it.k !== "anim" || (loopsOnCard(it) && !reduceMotion.matches) ? null : badge(it.x === "gif" ? "GIF" : "Video", true));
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
export function setClip(img, it) {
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

// `rowLimit` turns the rows a list fills into the rows shown; `onMeasure` hears how many works that leaves out.
// With `rowHeight` the cards keep their pictures' shapes, in rows near that height that fill the width; without it they
// are all alike.
// ---------- Virtualized grid ----------
// Renders only the cards near the viewport, so thousands of works stay fast.
export function makeVirtualGrid({ container, isActive, onOpen, rowLimit = (total) => total, onMeasure, rowHeight }) {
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
export const artRowHeight = (slider) => ((phone.matches ? 170 : 220) * slider.value) / 100;

// ---------- Card shuffles ----------
// Shuffle's grid gathers, riffles and deals; Home's rows sweep into a stack at their middle and burst out to both
// sides. Either takes about 1.1 s. A card turns over by its back, laid over its face, showing or going as it is edge-on.
export const DEAL_EASE = "cubic-bezier(0.2, 0, 0, 1)";
export const dealing = new Set(); // the grids and rows being shuffled
const finished = (anims) => Promise.all(anims.map((a) => a.finished)).catch(() => { });
// Resolves once the works' thumbnails can be drawn, or after a moment on a slow connection.
export const picturesReady = (works) => Promise.race([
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

export async function dealGrid(box, ready, swap) {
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
export async function burstRow(track, ready, swap) {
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
