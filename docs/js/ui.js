// Small pieces of interface several pages use: badges, page numbers, size sliders, Show more.
import { $, avatarKeys, el, state } from "./state.js?v=20270101-70";

// Rows a long month of On This Day starts with, and rows each Show more adds; the Timeline's last days start with twice as many.
const MORE_ROWS = { first: 4, step: 10 };
const MORE_ROWS_PHONE = { first: 6, step: 15 };
const avatarUrl = (key) => "avatars/" + encodeURIComponent(key) + ".webp";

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

export function renderPager(pages, pager = el.pager, current = state.page) {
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

export function badge(text, play, extra) {
  const b = document.createElement("span");
  b.className = "badge" + (extra ? " " + extra : "");
  if (play) {
    b.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1l7 4-7 4z"/></svg>');
  }
  b.append(text);
  return b;
}

// Opens with `open` on a plain click; a click asking for a new tab or window follows the link.
export function openOnClick(a, open) {
  a.addEventListener("click", (ev) => {
    if (ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
    ev.preventDefault();
    open();
  });
}

export const phone = window.matchMedia("(max-width: 640px)");
// Design pixels as screen pixels, at the page's scale (the root font size in css/base.css).
export const scaled = (n) => (n * parseFloat(getComputedStyle(document.documentElement).fontSize)) / 16;
// How many of `total` rows show after `opened` presses of Show more, starting with `times` the usual rows; a single row
// is never held back.
export function rowsToShow(total, opened, times = 1) {
  const { first, step } = phone.matches ? MORE_ROWS_PHONE : MORE_ROWS;
  const rows = first * times + opened * step;
  return total <= rows + 1 ? total : rows;
}

export function moreButton(onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn place-more";
  b.textContent = "Show more";
  b.hidden = true;
  b.addEventListener("click", onClick);
  return b;
}

// The size sliders over Gallery, Shuffle, On This Day and Artists, each kept for the next visit.
export function sizeSlider(input, key, apply) {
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

export const onScreen = (r) => r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

// An artist's X profile picture, or a blank circle when none could be fetched.
export function profilePicture(key) {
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

// The top bar shrinks once the page scrolls off the top.
export const topbar = $(".topbar");
