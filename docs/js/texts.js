// Tweets' texts, for the Gallery's search and the viewer.
import { dataUrl, el, foldSearch, items, state } from "./state.js?v=20270103-02";
import { applyFilters } from "./gallery.js?v=20270103-02";
import { viewerIndex, viewerList } from "./viewer.js?v=20270103-02";

// tools/fetch_texts.py caches each live tweet's text and the build writes data/texts.json, keyed by tweet ID.
// Only the gallery's search and the viewer use it, so it loads when one of them opens; an open viewer fills in once it
// arrives.

let postTexts = {};
// The same texts folded for search (see foldSearch), keyed by tweet ID.
export let searchTexts = new Map();

let textsLoad = null;
export function needTexts() {
  if (!textsLoad && items.length) textsLoad = loadTexts();
}

async function loadTexts() {
  try {
    const res = await fetch(dataUrl("data/texts.json"));
    if (!res.ok) return;
    postTexts = await res.json();
  } catch {
    return;
  }
  searchTexts = new Map(Object.entries(postTexts).map(([id, text]) => [id, foldSearch(text)]));
  if (el.viewer.open && viewerList[viewerIndex]) renderPostText(viewerList[viewerIndex]);
  // A search typed or linked before the texts arrived now also finds works by their post text.
  if (state.q.trim()) applyFilters();
}

// Links, @mentions and #hashtags, linked the way the tweet links them. A hashtag needs a letter, so "#1" stays text.
const POST_TOKEN_RE = /(https?:\/\/\S+)|(?<![\w@])@(\w{1,15})|(?<![\w&#])#(?=[\p{N}_]*\p{L})([\p{L}\p{M}\p{N}_]+)/gu;

function linkedText(text) {
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(POST_TOKEN_RE)) {
    let label = m[0];
    let href;
    if (m[1]) href = label = label.replace(/[.,;:!?'")\]}>]+$/, ""); // punctuation after a link is prose
    else if (m[2]) href = `https://x.com/${m[2]}`;
    else href = `https://x.com/hashtag/${encodeURIComponent(m[3])}`;
    frag.append(text.slice(last, m.index));
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = label;
    frag.append(a);
    last = m.index + label.length;
  }
  frag.append(text.slice(last));
  return frag;
}

// Long posts start clamped to a few lines; "Show more" appears only when the text overflows.
export function renderPostText(it) {
  const text = it.n || (!it._early && !it.l && it.t ? postTexts[it.t] : "");
  el.viewerPost.hidden = !text;
  el.viewerText.replaceChildren(text ? linkedText(text) : "");
  setPostExpanded(false);
  el.viewerTranslation.hidden = !it.tn;
  el.viewerTranslationText.textContent = it.tn || "";
}

function setPostExpanded(open) {
  el.viewerText.classList.toggle("clamped", !open);
  el.viewerTextMore.setAttribute("aria-expanded", String(open));
  el.viewerTextMore.textContent = open ? "Show less" : "Show more";
  fitPostText();
}

function fitPostText() {
  if (el.viewerPost.hidden || el.viewerTextMore.getAttribute("aria-expanded") === "true") return;
  el.viewerTextMore.hidden = el.viewerText.scrollHeight <= el.viewerText.clientHeight + 1;
}

// Also measures once the dialog opens, since a closed dialog has no layout.
new ResizeObserver(fitPostText).observe(el.viewerText);
el.viewerTextMore.addEventListener("click", () => setPostExpanded(el.viewerTextMore.getAttribute("aria-expanded") !== "true"));
