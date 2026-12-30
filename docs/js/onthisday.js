// The On This Day page.
import { $, asCard, el, items, newSeed, state, tweetLists, tweetPages, workOrder } from "./state.js?v=20261231-23";
import { artRowHeight, makeVirtualGrid } from "./cards.js?v=20261231-23";
import { moreButton, reduceMotion, rowsToShow, sizeSlider } from "./ui.js?v=20261231-23";
import { enterView, viewTitle, writeUrl } from "./views.js?v=20261231-23";
import { openViewer } from "./viewer.js?v=20261231-23";

export const ON_THIS_DAY_FROM = new Date("2026-09-23T00:00+10:00"); // On This Day leaves out works posted before this moment, midnight in Sydney
export let dayList = [];
let daySeed = newSeed();
export const setDaySeed = (v) => (daySeed = v);
const daySize = sizeSlider($("#day-size"), "daySize", () => dayShown.forEach((m) => m.grid.relayout()));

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

// Works posted on today's day of the month (or the day picked by the calendar button) since ON_THIS_DAY_FROM, by the
// visitor's own clock, one shelf per month, newest first. One card per tweet, as in Shuffle; the Order applies inside every month, and the viewer steps through them all.
el.daySort.append(...[...el.sort.options].map((o) => o.cloneNode(true)));
const dayMonthName = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" }); // "Sept 2026"
const dayHeadName = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }); // "24 Sept 2026"
const localMonth = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const dayMonths = new Map(); // "YYYY-MM" -> {section, name, title, grid, start, size, opened}, kept so each month's grid is made once
export let dayShown = []; // the months on the page, top to bottom
export let dayDate = new Date(); // the latest date, up to today, with the day of the month the page shows; named in its title
export const dayTitleFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }); // "20 Dec"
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
export function daySlot(index) {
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
export function setDayPick(open) {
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
export function openDate(key) {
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

export function renderOnThisDay() {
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
el.daySort.addEventListener("change", () => {
  state.daySort = el.daySort.value;
  if (state.daySort === "shuffle") daySeed = newSeed();
  renderOnThisDay();
  writeUrl(undefined, true);
});
el.dayPickBtn.addEventListener("click", () => setDayPick(el.dayPickMenu.hidden));
el.dayPickDays.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-day]");
  if (b) pickDay(Number(b.dataset.day));
});
$("#day-pick-today").addEventListener("click", () => pickDay(new Date().getDate()));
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
