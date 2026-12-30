// The lines beside the site's name.
import { $, resolveHandle, state } from "./state.js?v=20261231-21";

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
export const setUsualQuote = (v) => (usualQuote = v);
let quoteTimer = 0;
export function renderQuote() {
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
