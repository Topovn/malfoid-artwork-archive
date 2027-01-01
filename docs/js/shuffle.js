// The Shuffle page.
import {
  $, artistRank, asCard, el, itemByFile, items, newSeed, plural, randomRank, state, tweetLists, tweetPages,
} from "./state.js?v=20270102-09";
import { dealGrid, dealing, makeVirtualGrid, picturesReady } from "./cards.js?v=20270102-09";
import { phone, reduceMotion, sizeSlider } from "./ui.js?v=20270102-09";
import { writeUrl } from "./views.js?v=20270102-09";
import { openViewer } from "./viewer.js?v=20270102-09";
import { mondayOf, postedDay, weekLabel } from "./dates.js?v=20270102-09";

const SHUFFLE_SIZE = 60; // works shown in the Shuffle view, one per artist; fills the last row of 3, 4, 5 or 6
const SHUFFLE_PHONE_SIZE = 20; // and on a phone, where they take many screens
const SHUFFLE_WEEKS_FROM = "2026-09-28"; // Shuffle's week picker starts here; earlier weeks hold too few works
export let shuffleList = [];
const shuffleSize = sizeSlider($("#shuffle-size"), "shuffleSize", () => shuffleGrid.relayout());
export const shuffleGrid = makeVirtualGrid({
  container: el.shuffleGrid,
  isActive: () => state.view === "shuffle",
  onOpen: (i, list, btn) => openViewer(i, list, btn),
  sizeSlider: shuffleSize,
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
  if (el.shuffleWeek.options.length < 2) buildShuffleWeeks();
  if (![...el.shuffleWeek.options].some((o) => o.value === state.week)) state.week = "";
  el.shuffleWeek.value = state.week;
  const byArtist = new Map();
  for (const it of items) {
    if (state.week && postedWeek(it) !== state.week) continue;
    if (it._post && tweetPages.get(it._post)[0] !== it) continue; // a tweet takes one card, its first image; the viewer shows the rest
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
  const inRest = linked && picks.slice(SHUFFLE_PHONE_SIZE).some((it) => it === linked || (it._post && it._post === linked._post));
  shuffleList = picks
    .slice(0, phone.matches && !inRest ? SHUFFLE_PHONE_SIZE : SHUFFLE_SIZE)
    .sort((a, b) => randomRank(a, seed) - randomRank(b, seed) || (a.f < b.f ? -1 : 1))
    .map(asCard);
  tweetLists.add(shuffleList);
  const n = shuffleList.length;
  $("#shuffle-count").textContent = `Showing ${plural(n, "shuffled artwork", "shuffled artworks")} from ${plural(n, "unique artist", "unique artists")}`;
}

export function renderShuffle() {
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
// The week a work was posted, by its Monday; "" when unknown.
const postedWeek = (it) => (it._pw ??= postedDay(it) ? mondayOf(postedDay(it)) : "");
$("#shuffle-btn").addEventListener("click", reshuffle);
// The one under the works goes back up first; the cards up there are drawn a frame later, for the deal to gather.
$("#shuffle-again").addEventListener("click", () => {
  window.scrollTo({ top: 0 });
  requestAnimationFrame(() => requestAnimationFrame(reshuffle));
});
el.shuffleWeek.addEventListener("change", () => {
  state.week = el.shuffleWeek.value;
  renderShuffle();
  writeUrl(undefined, true);
});
