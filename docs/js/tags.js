// The Gallery's Tags menu and the tags it reads.
import {
  $, artistStats, dataUrl, el, items, numberFmt, plural, resolveHandle, state, totalWorks,
} from "./state.js?v=20270101-24";
import { activeFilterCount, applyFilters, clearFilters, filtered, lastFilterKey } from "./gallery.js?v=20270101-24";
import { writeUrl } from "./views.js?v=20270101-24";
import { renderViewerTags, viewerIndex, viewerList } from "./viewer.js?v=20270101-24";

// The Gallery's Tags menu and each work's tags, from data/tags.json (tools/tag_index.py): the WD EVA02 tags plus the
// Danbooru post's tags. It is large, so it loads once the Gallery or the viewer first needs it, after the manifest.
export let tagList = []; // { id, name, label, group, n }, most works first
export let tagGroups = []; // [key, label] of the groups that have tags
export const tagByName = new Map();
let tagGroup = "";
// The menu's order: sorted when a group, a search or the menu opens, then kept while tags are picked, so rows stay put.
const tagOrder = { view: "", ids: [] };
let tagsLoad = null;

export function needTags() {
  if (!tagsLoad && items.length) tagsLoad = loadTags();
  return tagsLoad;
}

async function loadTags() {
  let data;
  try {
    const res = await fetch(dataUrl("data/tags.json"));
    if (!res.ok) throw new Error(res.status);
    data = await res.json();
  } catch {
    el.tagsField.hidden = true;
    return;
  }
  tagList = data.list.map(([name, group, n], id) => ({ id, name, label: name.replace(/_/g, " "), group, n }));
  for (const t of tagList) tagByName.set(t.name, t);
  tagGroups = data.groups.filter(([key]) => tagList.some((t) => t.group === key));
  tagGroup = tagGroups[0]?.[0] || "";
  for (const it of items) if (data.works[it.f]) it._g = new Set(data.works[it.f]);
  // The owner's full copy also has each tag's WD confidence, in the order of the work's tag numbers.
  if (data.scores) {
    for (const it of items) {
      const sc = data.scores[it.f];
      if (sc) it._gs = new Map(data.works[it.f].map((id, i) => [id, sc[i]]));
    }
  }
  el.tagHelpTip.textContent = `Not listed since nearly every work has these tags: ${data.omitted.join(", ")}`;
  el.tagGroups.replaceChildren(
    ...tagGroups.map(([key, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "tab");
      b.dataset.group = key;
      b.textContent = label;
      b.addEventListener("click", () => {
        tagGroup = key;
        renderTagMenu();
      });
      return b;
    }),
  );
  dropUnknownTags();
  // A tag search linked or picked before the tags arrived; the first load waits for them instead (see boot).
  if (lastFilterKey !== null && (state.tags.length || state.notTags.length)) applyFilters();
  if (el.viewer.open && viewerList[viewerIndex]) renderViewerTags(viewerList[viewerIndex]);
}

// Old links may name a tag the menu no longer lists.
export function dropUnknownTags() {
  if (!tagList.length) return;
  state.tags = state.tags.filter((t) => tagByName.has(t));
  state.notTags = state.notTags.filter((t) => tagByName.has(t));
}

export function setTags(tags, notTags) {
  state.tags = tags;
  state.notTags = notTags;
  applyFilters();
  writeUrl(undefined, true);
}

// Picked tags as chips on their own line, the hidden ones struck through, and their number on the Tags button.
export function renderTagFilters() {
  const chip = (name, not) => {
    const label = tagByName.get(name)?.label || name.replace(/_/g, " ");
    const c = document.createElement("span");
    c.className = not ? "chip chip-not" : "chip";
    const text = document.createElement("span");
    text.className = "chip-text";
    text.textContent = label;
    const x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Remove " + label);
    x.textContent = "✕";
    x.addEventListener("click", () => setTags(state.tags.filter((t) => t !== name), state.notTags.filter((t) => t !== name)));
    c.append(text, x);
    return c;
  };
  // Hidden artists follow the hidden tags, struck through the same way.
  const artistChip = (key) => {
    const label = "@" + (artistStats.get(resolveHandle(key))?.handle || key);
    const c = document.createElement("span");
    c.className = "chip chip-not";
    const text = document.createElement("span");
    text.className = "chip-text";
    text.textContent = label;
    const x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Show " + label);
    x.textContent = "✕";
    x.addEventListener("click", () => {
      state.notArtists = state.notArtists.filter((h) => h !== key);
      applyFilters();
      writeUrl(undefined, true);
    });
    c.append(text, x);
    return c;
  };
  el.tagChips.replaceChildren(
    ...state.tags.map((t) => chip(t, false)),
    ...state.notTags.map((t) => chip(t, true)),
    ...state.notArtists.map(artistChip),
  );
  if (activeFilterCount() >= 2) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "clear-filters";
    clear.textContent = "Clear all";
    clear.addEventListener("click", clearFilters);
    el.tagChips.append(clear);
  }
  el.tagChips.hidden = !el.tagChips.children.length;
  const n = state.tags.length + state.notTags.length;
  el.tagsBtnLabel.textContent = n ? `Tags (${n})` : "Tags";
  el.tagsBtn.classList.toggle("has-tags", n > 0);
  if (!el.tagPop.hidden) renderTagMenu();
  const picked = n + [state.likes, state.date, state.followers, state.rating].filter(Boolean).length;
  $("#filters-btn-label").textContent = picked ? `Filters (${picked})` : "Filters";
  $("#filters-btn").classList.toggle("has-tags", picked > 0);
  $("#filters-clear").hidden = !picked;
  $("#filters-done").textContent = `Show ${plural(filtered.length === items.length ? totalWorks() : filtered.length, "work", "works")}`;
}

// Counts are within the current results, so the menu only offers tags that narrow them.
function renderTagMenu() {
  const counts = new Map();
  for (const it of filtered) if (it._g) for (const id of it._g) counts.set(id, (counts.get(id) || 0) + 1);
  const find = el.tagQ.value.trim().replace(/^-/, "").trim().toLowerCase().replace(/_/g, " "); // "-tag" finds tag too
  const view = find ? "find:" + find : "group:" + tagGroup;
  if (tagOrder.view !== view) {
    tagOrder.view = view;
    tagOrder.ids = tagList
      .filter((t) => (find ? t.label.includes(find) : t.group === tagGroup))
      .sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || a.id - b.id)
      .map((t) => t.id);
  }
  const picked = (t) => state.tags.includes(t.name) || state.notTags.includes(t.name);
  const shown = tagOrder.ids.map((id) => tagList[id]).filter((t) => picked(t) || (counts.get(t.id) && counts.get(t.id) < filtered.length));

  el.tagGroups.hidden = !!find;
  for (const b of el.tagGroups.children) b.setAttribute("aria-selected", String(b.dataset.group === tagGroup));
  const keep = el.tagList.dataset.view === view ? el.tagList.scrollTop : 0;
  el.tagList.dataset.view = view;
  el.tagList.replaceChildren(...shown.map((t) => tagRow(t, counts.get(t.id) || 0)));
  if (!shown.length) {
    const li = document.createElement("li");
    li.className = "tag-empty";
    li.textContent = find ? "No tags match" : "No more tags here";
    el.tagList.append(li);
  }
  el.tagList.scrollTop = keep;
}

function tagRow(t, n) {
  const on = state.tags.includes(t.name);
  const off = state.notTags.includes(t.name);
  const li = document.createElement("li");
  li.dataset.name = t.name;
  li.className = on ? "on" : off ? "off" : "";
  const add = document.createElement("button");
  add.type = "button";
  add.className = "tag-add";
  add.setAttribute("aria-pressed", String(on));
  add.innerHTML = '<svg class="tag-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg><span class="tag-name"></span><span class="tag-n"></span>';
  add.querySelector(".tag-name").textContent = t.label;
  add.querySelector(".tag-n").textContent = off ? "" : numberFmt.format(n);
  add.addEventListener("click", () => toggleTag(t.name, false));
  const not = document.createElement("button");
  not.type = "button";
  not.className = "tag-not";
  not.textContent = "−";
  not.title = "Hide works with this tag";
  not.setAttribute("aria-label", "Hide works tagged " + t.label);
  not.setAttribute("aria-pressed", String(off));
  not.addEventListener("click", () => toggleTag(t.name, true));
  li.append(add, not);
  return li;
}

// A tag is shown, hidden or neither; picking one side drops the other.
function toggleTag(name, not) {
  const mine = not ? state.notTags : state.tags;
  const has = mine.includes(name);
  const next = has ? mine.filter((t) => t !== name) : [...mine, name];
  const other = (not ? state.tags : state.notTags).filter((t) => t !== name);
  // Keeps the clicked row under the pointer while rows above it come and go.
  const at = () => el.tagList.querySelector(`li[data-name="${CSS.escape(name)}"]`);
  const offset = at() ? at().offsetTop - el.tagList.scrollTop : null;
  if (not) setTags(other, next);
  else setTags(next, other);
  if (offset != null && at()) el.tagList.scrollTop = at().offsetTop - offset;
}

export function openTagMenu(open) {
  if (open === !el.tagPop.hidden) return;
  el.tagPop.hidden = !open;
  el.tagsBtn.setAttribute("aria-expanded", String(open));
  el.tagQ.value = "";
  if (!open) return;
  tagOrder.view = "";
  renderTagMenu();
  // Under its button, moved left as far as it takes to end inside the page.
  const room = el.tagChips.parentElement.getBoundingClientRect().right - el.tagsField.getBoundingClientRect().left;
  el.tagPop.style.left = Math.min(0, room - el.tagPop.offsetWidth) + "px";
  if (!$("#filters").open) el.tagQ.focus(); // in the phone panel the keyboard would cover the tags
}
el.tagsBtn.addEventListener("click", () => openTagMenu(el.tagPop.hidden));
el.tagQ.addEventListener("input", renderTagMenu);
el.tagQ.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault(); // the toolbar is a form
  // The best match; "-tag" hides it, as on Danbooru.
  el.tagList.querySelector(el.tagQ.value.trim().startsWith("-") ? ".tag-not" : ".tag-add")?.click();
  el.tagQ.value = "";
  renderTagMenu();
});
document.addEventListener("pointerdown", (e) => e.target.closest("#tags-field") || openTagMenu(false));
el.tagsField.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || el.tagPop.hidden) return;
  e.stopPropagation();
  openTagMenu(false);
  el.tagsBtn.focus();
});
el.tagsField.addEventListener("focusout", (e) => {
  if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) openTagMenu(false);
});
