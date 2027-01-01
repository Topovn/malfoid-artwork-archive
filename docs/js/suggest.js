// The suggestions under the Gallery's and Artists' search boxes.
import { artistStats, foldSearch, numberFmt, resolveHandle, state } from "./state.js?v=20270102-09";
import { profilePicture } from "./ui.js?v=20270102-09";
import { searchTimer } from "./gallery.js?v=20270102-09";
import { syncControls } from "./views.js?v=20270102-09";
import { setTags, tagByName, tagList } from "./tags.js?v=20270102-09";

// Artist suggestions under the Gallery and Artist Lookup searches: handles (current or former) that are, then start
// with, then contain the typed text, ignoring case, "_" and "."; artists with more works first.
export const SUGGEST_MAX = 8;
const GALLERY_SUGGEST_MAX = 10; // the Gallery's, artists and tags together

export function artistSuggestions(text, max = SUGGEST_MAX) {
  const q = foldSearch(text.trim()).replace(/^@/, "").replace(/[_.\s]/g, "");
  if (!q) return [];
  const ranked = [];
  for (const s of artistStats.values()) {
    const names = [s.key, ...s.formers].map((h) => h.replace(/[_.]/g, ""));
    const rank = names.includes(q) ? 0 : names.some((n) => n.startsWith(q)) ? 1 : names.some((n) => n.includes(q)) ? 2 : -1;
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
export function gallerySuggestions(text) {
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
export function typedFilters(text) {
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
export function addSearchTags(pairs, hides = [], artist = "") {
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
// and `onPick` gets the chosen one after the list closes. Enter with none chosen picks the first, unless `onTyped`
// takes the text as it stands and returns true.
export function attachSuggest(input, list, source, onPick, onTyped = () => false) {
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
    } else if (e.key === "Enter") {
      if (active < 0 && onTyped(input.value)) return e.preventDefault();
      if (!suggestions.length) return;
      e.preventDefault();
      pick(Math.max(active, 0));
    } else if (e.key === "Escape" && !list.hidden) {
      e.preventDefault(); // closes the list without clearing the box
      close();
    }
  });
}
