// Home's Archive Activity: the chart and numbers.
import {
  $, items, manifestTotals, numberFmt, postedMs, state, TIMELINE_START, totalArtists, totalWorks,
} from "./state.js?v=20270102-21";
import { reduceMotion, scaled } from "./ui.js?v=20270102-21";
import { ON_THIS_DAY_FROM, openDate } from "./onthisday.js?v=20270102-21";
import { DAY, fmtKey, keyIso, keyMs, mondayOf, shortDay, weekLabel } from "./dates.js?v=20270102-21";

const CHART_FROM = "2026-09-21"; // the per-day chart starts here; earlier days are all but empty
const WEEKS_FROM = "2026-09-28"; // the weekly table starts here, the first week works were saved to the folder

const timeline = { daily: [], weekly: [], mode: "posted", summary: null };
const longDay = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const dateDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const fmtKeyLong = (k) => longDay.format(new Date(keyMs(k)));
const round1 = (n) => Math.round(n * 10) / 10;

export function buildTimeline() {
  // Every work counts, videos included, so the totals match the site header.
  const works = items.map((it) => ({ artist: it._al, post: it.t || it.f, posted: keyIso(postedMs(it) || it.d), saved: keyIso(it.d) }));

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
    .filter((w) => w.start >= WEEKS_FROM)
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
export const svgEl = (name, attrs = {}) => {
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

export function drawChart(morph = false) {
  const box = $("#chart");
  const data = timeline.daily.filter((d) => d.date >= CHART_FROM);
  if (!data.length || !box.clientWidth) return;
  const mode = timeline.mode;
  const W = box.clientWidth;
  const H = box.clientHeight;
  const m = { top: scaled(28), right: scaled(8), bottom: scaled(26), left: scaled(36) };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const { step: tickStep, max } = niceScale(Math.max(...data.map((d) => Math.max(d[mode], d[mode + "_avg7"]))));
  const step = Math.max(iw / data.length, scaled(chartTouch.matches ? DAY_WIDTH_TOUCH : DAY_WIDTH));
  const plotW = step * data.length; // x runs from the left edge of the plot, inside the scroller
  const barW = Math.max(1, Math.min(scaled(18), step - 2)); // 2px surface gap between bars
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
    const label = svgEl("text", { x: m.left - scaled(8), y: y(v) + scaled(4), "text-anchor": "end" });
    label.textContent = numberFmt.format(Math.round(v));
    scaleText.append(label);
  }
  // Label Mondays, thinned so labels never collide.
  const every = Math.max(1, Math.ceil(scaled(64) / (step * 7)));
  let mondays = 0;
  data.forEach((d, i) => {
    if (new Date(keyMs(d.date)).getUTCDay() !== 1) return;
    if (mondays++ % every) return;
    const label = svgEl("text", { x: inPlot(cx(i), scaled(20)), y: H - scaled(6), "text-anchor": "middle" });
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
  const r = Math.min(scaled(4), barW / 2);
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
    const label = svgEl("text", { class: "peak-label", y: y(data[peakI][mode]) - scaled(8), "text-anchor": "middle" });
    label.textContent = `${fmtKey(data[peakI].date)} · ${numberFmt.format(data[peakI][mode])}`;
    label.setAttribute("x", inPlot(cx(peakI), scaled(44)));
    svg.append(label);
  }

  const avgLine = svg.appendChild(svgEl("path", { class: "avg" }));
  const paint = (shown) => {
    for (const [i, el] of barEls) el.setAttribute("d", barPath(i, shown.tops[i]));
    avgLine.setAttribute("d", shown.avgs.map((v, i) => `${i ? "L" : "M"}${cx(i).toFixed(1)},${v.toFixed(1)}`).join(""));
    chartShown = { ...shown, n: data.length, base };
  };

  const cross = svgEl("line", { class: "cross", y1: m.top, y2: m.top + ih, visibility: "hidden" });
  const dot = svgEl("circle", { class: "dot", r: scaled(4), visibility: "hidden" });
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
  const opensDay = (d) => mode === "posted" && d.posted > 0 && d.date >= ON_THIS_DAY_FROM;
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

const modeButtons = document.querySelectorAll("#per-day-chart .seg-small button"); // the Heatmap's toggles share the class
for (const b of modeButtons) {
  b.addEventListener("click", () => {
    timeline.mode = b.dataset.mode;
    for (const o of modeButtons) o.setAttribute("aria-pressed", String(o === b));
    $("#chart-hint").hidden = timeline.mode !== "posted"; // only those columns open a day
    $("#chart-title").textContent =
      timeline.mode === "posted" ? "Works per day, by date posted" : "Works per day, by date saved to the folder";
    drawChart(true);
  });
}
new ResizeObserver(() => state.view === "home" && drawChart()).observe($("#chart"));
