// My Personal Favorite: the hearts on cards.
import { el, pickSet, setPickSet, state, visitorView } from "./state.js?v=20261231-23";
import { cardLabel } from "./cards.js?v=20261231-23";
import { renderPickShelf } from "./home.js?v=20261231-23";
import { applyFilters } from "./gallery.js?v=20261231-23";
import { renderViewerPick, viewerIndex, viewerList } from "./viewer.js?v=20261231-23";

// The list lives in data/picks.json. It can only be changed through tools/serve.py, the owner's
// local server, which marks data/picks.json with an X-Malfoid-Edit header and accepts PUT /api/picks.
// Everywhere else (GitHub Pages, a plain static server) and in the visitor view, picks are read-only.

const HEART_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.6-4.6-9.5-9.3C1.1 7.8 3.2 4 6.9 4c2.1 0 3.5 1.1 5.1 3.1C13.6 5.1 15 4 17.1 4c3.7 0 5.8 3.8 4.4 7.2-1.9 4.7-9.5 9.3-9.5 9.3z"/></svg>';
export let picks = []; // filenames, newest pick first
export let picksEditable = false;
let pickSave = Promise.resolve();

export async function loadPicks() {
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
  setPickSet(new Set(picks));
}

// A heart button for the owner, or a small read-only heart on picked works for everyone else.
export function makePick() {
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

export function setPick(pickEl, it) {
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

export function togglePick(it) {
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
