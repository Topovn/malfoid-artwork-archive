// What only the owner's local server (tools/serve.py) turns on: the admin toggle, the images folder, tag corrections.
import {
  $, adminView, el, GEM_FILTERS, hiddenViews, items, localMedia, onLocalhost, PRE_REDTENERI, RATING_NAMES,
  setAdminView, setHiddenViews, setLocalFiles, setLocalMedia, state, VISITOR_VIEW_KEY, visitorView,
} from "./state.js?v=20261231-21";
import { badge } from "./ui.js?v=20261231-21";
import { applyFilters } from "./gallery.js?v=20261231-21";
import { homeNoteClosed, noteChoice, setHomeNoteClosed, showView } from "./views.js?v=20261231-21";
import { viewerIndex, viewerList } from "./viewer.js?v=20261231-21";
import { renderQuote, setUsualQuote } from "./quotes.js?v=20261231-21";

const H_HIDDEN_VIEWS = ["timeline", "hall-of-fame", "emotes", "vocaloid"]; // left out while a folder holding __H.txt is read

export function setupAdminToggle(res) {
  const btn = document.getElementById("admin-toggle");
  if (!btn || res.headers.get("X-Malfoid-Admin") !== "1") {
    if (noteChoice === null && homeNoteClosed) {
      setHomeNoteClosed(false); // a plain local server, not the admin view: the note starts open after all
      showView();
    }
    return;
  }
  setAdminView(!visitorView);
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

// ---------- Local full-size files ----------
// tools/serve.py says whether it serves full-size files from a folder on this machine, and if so which files are in
// it: the gallery then shows only those works. Without a folder, every work but the private H folder's shows, and
// full-size files come from the online copy. A folder holding __H.txt changes the speech bubble's line and
// hides My Contributions and the pages in H_HIDDEN_VIEWS. Archive
// Activity tracks the owner's whole collection, so a folder without ___A.txt (a cloner's own images) hides it; the
// section starts hidden and shows everywhere else.
const H_QUOTE = "Caught you gooning, Potter";
export async function loadLocalMedia() {
  let activity = true;
  try {
    if (!onLocalhost) return;
    const res = await fetch("api/media", { cache: "no-store" });
    const body = res.ok ? await res.json() : {};
    setLocalMedia(body.local === true);
    if (localMedia && Array.isArray(body.files)) setLocalFiles(new Set(body.files));
    if (localMedia && body.h === true) {
      setUsualQuote(H_QUOTE);
      renderQuote();
      $(".brand-tip").classList.add("is-h");
      setHiddenViews(H_HIDDEN_VIEWS);
      for (const a of document.querySelectorAll("a[data-view]")) if (hiddenViews.includes(a.dataset.view)) a.hidden = true;
      $("#my-ideas").hidden = true;
    }
    activity = !localMedia || body.a === true;
    if (res.ok) setupFolderChip(body);
  } catch {
    setLocalMedia(false);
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
export async function loadSettings() {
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

export const TAGS = [
  // In the viewer's tags in this order, after Artwork and before the file name.
  tagEditor({ api: "api/doodles", key: "m", list: "doodle", label: "Doodle", kind: "doodle" }),
  tagEditor({ api: "api/comics", key: "c", list: "comic", label: "Comic", kind: "comic" }),
];
