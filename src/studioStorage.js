// ============================================================================
// studioStorage.js — Auto-save Draft, Multi-Work Gallery, URL/JSON Sharing,
//                    Theme & Coachmark Preferences
// ============================================================================

import { dist } from './math3d.js';
import { squeezeText, unsqueezeText } from './shortLink.js';

const DRAFT_KEY = 'origami3d_free_draft_v1';
const GALLERY_KEY = 'origami3d_gallery_v1';
const THEME_KEY = 'origami3d_theme_v1';
const COACH_KEY = 'origami3d_coach_seen_v2';
const TIPS_KEY = 'origami3d_tips';
const PLACE_KEY = 'origami3d_place_v1';
const ALONG_KEY = 'origami3d_along_v1';
const PAPER_KEY = 'origami3d_paper';
const OPENING_KEY = 'origami3d_opening';
const MAX_GALLERY_ITEMS = 60;
export const MAX_ASIDE_ITEMS = 8; // so many sheets that nobody has saved are kept

const MAX_TEX_DATA_URL_LEN = 260000;
// Letters left free beside the box of works: what lies on the desk is written down after every fold
const ROOM_FOR_DRAFT = 60000;

function sanitizeTexDataUrl(url) {
  if (typeof url !== 'string') return '';
  if (!url.startsWith('data:image/')) return '';
  return url.length <= MAX_TEX_DATA_URL_LEN ? url : '';
}

/** How often undoing takes something back from these steps. One that was shifted first goes back to where it lay. */
export function undoDepth(steps) {
  let times = 0;
  for (const step of steps) for (let s = step; s; s = s.was) times++;
  return times;
}

/** Are these ways that scissors can go: one, or two with its mirror image, of some points each (never as many as a hundred), all of them numbers? */
function areCutLines(lines) {
  const isWay = (line) => Array.isArray(line) && line.length > 1 && line.length <= 120 && line.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  return Array.isArray(lines) && lines.length > 0 && lines.length <= 2 && lines.every(isWay);
}

function sanitizeSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return steps
    .filter(s => s && typeof s === 'object' && typeof s.type === 'string' && (s.type !== 'cut' || !s.lines || areCutLines(s.lines)))
    .map(({ was, ...s }) => { // (`was`: where the fold lay before it was shifted, only good for Undo)
      if (typeof s.note === 'string') {
        const cleanNote = s.note.trim().slice(0, 240);
        return cleanNote ? { ...s, note: cleanNote } : (() => { const c = { ...s }; delete c.note; return c; })();
      }
      return s;
    });
}

// The box of works that could not make room the last time, and for how many letters: it need not be asked again after every fold
let noRoomBeside = null;

/** Writes down what lies on the desk, for the next time. False when it cannot be kept, as the storage is closed or full. */
export function saveDraftToStorage(payload) {
  try {
    if (!payload || !Array.isArray(payload.steps) || payload.steps.length === 0) {
      window.localStorage.removeItem(DRAFT_KEY);
      return true;
    }
    const obj = {
      v: 2,
      title: payload.title,
      paper: payload.paper,
      steps: sanitizeSteps(payload.steps),
      frontColor: payload.frontColor,
      backColor: payload.backColor,
      paperPattern: payload.paperPattern || 'washi',
      paperMaterial: sanitizeMaterial(payload.paperMaterial),
      mirror: !!payload.mirror,
      foldDir: payload.foldDir || 'valley',
      workId: payload.workId || null,
    };
    const bare = JSON.stringify(obj), ft = sanitizeTexDataUrl(payload.customFrontTexUrl), bt = sanitizeTexDataUrl(payload.customBackTexUrl);
    if (ft) obj.customFrontTexUrl = ft;
    if (bt) obj.customBackTexUrl = bt;
    const isWritten = (text) => {
      try {
        window.localStorage.setItem(DRAFT_KEY, text);
        return true;
      } catch {
        return false;
      }
    };
    // Where it is tight the folds matter more than the photos on the paper, and than what a full box kept without being asked
    if (((ft || bt) && isWritten(JSON.stringify(obj))) || isWritten(bare)) return true;
    const letters = lettersOf(GALLERY_KEY);
    if (noRoomBeside && noRoomBeside.letters === letters && noRoomBeside.asked <= bare.length) return false;
    const box = loadGalleryWorks(), isKept = box.length > 0 && !!persistGalleryWorks(box, null, Math.max(1, bare.length - lettersOf(DRAFT_KEY))) && isWritten(bare);
    noRoomBeside = isKept ? null : { letters, asked: bare.length };
    return isKept;
  } catch {
    return false;
  }
}

function lettersOf(key) {
  try { return (window.localStorage.getItem(key) || '').length; } catch { return 0; }
}

export function loadDraftFromStorage() {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.steps) || data.steps.length === 0) return null;
    return data;
  } catch {
    return null;
  }
}

export function clearDraftFromStorage() {
  try { window.localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}

/**
 * Called before the folds of last time are opened. Folds that are too much for this device would stop the page each time
 * that it is opened: how many times in a row did it not come so far as to show them?
 */
export function noteOpening() {
  try {
    const times = Number(window.localStorage.getItem(OPENING_KEY)) || 0;
    window.localStorage.setItem(OPENING_KEY, String(times + 1));
    return times;
  } catch {
    return 0;
  }
}

/** The page is there. */
export function noteOpened() {
  try { window.localStorage.removeItem(OPENING_KEY); } catch { /* ignore */ }
}

/** Where the studio was left: at the paper on the table ('free'), or looking at the models ('library'). */
export function savePlace(mode) {
  try { window.localStorage.setItem(PLACE_KEY, mode); } catch { /* ignore */ }
}

export function loadPlace() {
  try { return window.localStorage.getItem(PLACE_KEY) || ''; } catch { return ''; }
}

/** The models being folded along: how many steps of each are folded (`at`), and which of them is in hand (`on`). */
export function saveAlong(along) {
  try { window.localStorage.setItem(ALONG_KEY, JSON.stringify(along)); } catch { /* ignore */ }
}

export function loadAlong() {
  try {
    const { at, on } = JSON.parse(window.localStorage.getItem(ALONG_KEY));
    return { at: Object.fromEntries(Object.entries(at).filter(([, n]) => Number.isInteger(n) && n > 0)), on: typeof on === 'string' ? on : '' };
  } catch {
    return { at: {}, on: '' };
  }
}

/** The kind of sheet someone took last: the next ones are cut like it. */
export function saveOwnPaper(paper) {
  try { window.localStorage.setItem(PAPER_KEY, JSON.stringify(paper)); } catch { /* ignore */ }
}

export function loadOwnPaper() {
  try {
    return paperOf(JSON.parse(window.localStorage.getItem(PAPER_KEY)));
  } catch {
    return null;
  }
}

/** A sheet read from outside, with its sizes kept within reason; null if it has none. */
function paperOf(p) {
  if (!Number.isFinite(p?.width) || !Number.isFinite(p.height)) return null;
  return {
    presetId: typeof p.presetId === 'string' ? p.presetId : 'square',
    width: Math.max(0.4, Math.min(4.0, p.width)),
    height: Math.max(0.4, Math.min(4.0, p.height)),
    rotationDeg: Number.isFinite(p.rotationDeg) ? p.rotationDeg : 0,
    cmW: Number.isFinite(p.cmW) ? p.cmW : Number((p.width * 7.5).toFixed(1)),
    cmH: Number.isFinite(p.cmH) ? p.cmH : Number((p.height * 7.5).toFixed(1)),
  };
}

export function loadGalleryWorks() {
  try {
    const raw = window.localStorage.getItem(GALLERY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(w => w && w.id && Array.isArray(w.steps)) : [];
  } catch {
    return [];
  }
}

/**
 * Writes the box, the latest work first, and gives back what is in it then; null if there was no room.
 * Folds that something else took the place of, unsaved, make room for later ones: their photos go first, then they themselves,
 * the oldest before the others. After them the photo of the `newest` work has to go, and the little pictures of old ones.
 * The photo on the paper of a work that was saved is never touched. `room`: so many letters are to stay free beside the box.
 */
function persistGalleryWorks(list, newest = null, room = 0) {
  // (for a new work only what was kept unasked makes room for the folds on the desk, too)
  return (newest && writeGallery(list, newest, Math.max(room, ROOM_FOR_DRAFT - lettersOf(DRAFT_KEY)), true)) || writeGallery(list, newest, room);
}

function writeGallery(list, newest, room, isGentle = false) {
  let asides = 0, kept = list.filter(w => !w.aside || ++asides <= MAX_ASIDE_ITEMS);
  const isWritten = () => {
    const text = JSON.stringify(kept);
    try {
      if (room > 0) window.localStorage.setItem(GALLERY_KEY, text + ' '.repeat(room));
      window.localStorage.setItem(GALLERY_KEY, text);
      return true;
    } catch {
      return false;
    }
  };
  const lighten = (isMeant, change) => {
    kept = kept.map((w, i) => (isMeant(w, i) ? change(w) : w));
    return isWritten();
  };
  const isNew = (w) => !!newest && w.id === newest.id, withoutPhotos = ({ customFrontTexUrl, customBackTexUrl, ...work }) => work, withoutThumb = (w) => ({ ...w, thumb: '' });
  if (isWritten() || lighten(w => w.aside && isNew(w), withoutPhotos) || lighten(w => w.aside, withoutPhotos)) return kept;
  for (let old; (old = kept.map(w => !!w.aside && !isNew(w)).lastIndexOf(true)) >= 0;) {
    kept = kept.filter((w, i) => i !== old);
    if (isWritten()) return kept;
  }
  if (isGentle) return null;
  if (lighten(isNew, newest?.aside ? withoutThumb : withoutPhotos)) return kept;
  return !newest?.aside && lighten((w, i) => i > 4, withoutThumb) ? kept : null;
}

const VALID_PATTERNS = new Set(['washi', 'asanoha', 'dots', 'stripes', 'grid', 'gradient']);

function sanitizePattern(pat) {
  return (typeof pat === 'string' && VALID_PATTERNS.has(pat)) ? pat : 'washi';
}

const VALID_MATERIALS = new Set(['origami', 'washi', 'cardstock', 'foil']);
function sanitizeMaterial(mat) {
  return (typeof mat === 'string' && VALID_MATERIALS.has(mat)) ? mat : 'origami';
}

/** The name itself, or with a number if another work in the box is called that. */
export function nameInGallery(title, id = null) {
  const taken = new Set(loadGalleryWorks().filter(w => w.id !== id && !w.aside).map(w => w.title)), base = title.replace(/ \d+$/, '');
  let name = title;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  return name;
}

// (`asThen`: only how an old step is to be read, see asSavedThen())
const foldsOf = ({ steps, paper }) => JSON.stringify([sanitizeSteps(steps).map(({ asThen, ...s }) => s), paper?.width, paper?.height, paper?.rotationDeg || 0]);

export function foldsAreSame(a, b) {
  return foldsOf(a) === foldsOf(b);
}

const looksOf = (w) => JSON.stringify([
  w.frontColor || '#cf4436', w.backColor || '#f7f1e3', sanitizePattern(w.paperPattern), sanitizeMaterial(w.paperMaterial),
  sanitizeTexDataUrl(w.customFrontTexUrl), sanitizeTexDataUrl(w.customBackTexUrl),
]);

/** The same folds in the same paper: its colours, its pattern, what it is made of and the pictures on it. */
export function worksAreSame(a, b) {
  return foldsAreSame(a, b) && looksOf(a) === looksOf(b);
}

/** Is this very work in the box, as itself or saved as another one? */
export function isInGallery(work) {
  return loadGalleryWorks().some(w => (w.id === work.id || !w.aside) && worksAreSame(w, work));
}

/** What lies on the desk goes into the box; `aside`: only because something else takes its place. null: there is no room for it. */
export function saveWorkToGallery(work, { aside = false } = {}) {
  const all = loadGalleryWorks(), own = all.find(w => w.id === work.id);
  if (!aside && !(own && !own.aside) && all.filter(w => !w.aside).length >= MAX_GALLERY_ITEMS) return null;
  // (what was saved keeps the state it was saved in, and the same folds are put aside only once, not at all beside a saved work)
  const list = all.filter(w => !w.aside || (w.id !== work.id && !foldsAreSame(w, work)));
  const id = (!aside || own?.aside) && work.id ? work.id : `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const entry = {
    id,
    v: 2,
    title: (work.title || 'My 3D Origami').trim(),
    libraryModelId: typeof work.libraryModelId === 'string' ? work.libraryModelId : null,
    stepCount: Number.isFinite(work.stepCount) ? work.stepCount : (Array.isArray(work.steps) ? work.steps.length : 0),
    paper: work.paper || { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
    steps: sanitizeSteps(JSON.parse(JSON.stringify(work.steps || []))),
    frontColor: work.frontColor || '#cf4436',
    backColor: work.backColor || '#f7f1e3',
    paperPattern: sanitizePattern(work.paperPattern),
    paperMaterial: sanitizeMaterial(work.paperMaterial),
    thumb: work.thumb || '',
    updatedAt: Date.now(),
  };
  if (aside) entry.aside = true;
  const ft = sanitizeTexDataUrl(work.customFrontTexUrl);
  const bt = sanitizeTexDataUrl(work.customBackTexUrl);
  if (ft) entry.customFrontTexUrl = ft;
  if (bt) entry.customBackTexUrl = bt;
  const existingIdx = list.findIndex(w => w.id === id);
  if (existingIdx >= 0) {
    list.splice(existingIdx, 1);
  }
  list.unshift(entry);
  return persistGalleryWorks(list, entry)?.find(w => w.id === id) || null;
}

/** null if it could not be kept. A sheet that was only put aside stays for good once it has got a name. */
export function renameInGallery(id, title) {
  const list = loadGalleryWorks(), work = list.find(w => w.id === id);
  if (!work) return null;
  work.title = title;
  if (work.aside && list.filter(w => !w.aside).length < MAX_GALLERY_ITEMS) delete work.aside;
  return persistGalleryWorks(list) ? work : null;
}

export function deleteWorkFromGallery(id) {
  const list = loadGalleryWorks().filter(w => w.id !== id);
  persistGalleryWorks(list);
  return list;
}

// ---- Shareable URL Hash & JSON Serialization ----

function fromBase64Url(b64) {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function buildPortableWorkPayload(work, options = {}) {
  const includeTextures = options.includeTextures !== false;
  const payload = {
    app: 'origami-3d-studio',
    v: 2,
    title: work.title || 'My 3D Origami',
    paper: work.paper || { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
    frontColor: work.frontColor || '#cf4436',
    backColor: work.backColor || '#f7f1e3',
    paperPattern: sanitizePattern(work.paperPattern),
    paperMaterial: sanitizeMaterial(work.paperMaterial),
    steps: sanitizeSteps(work.steps || []),
  };
  if (typeof work.libraryModelId === 'string' && work.libraryModelId) {
    payload.libraryModelId = work.libraryModelId;
  }
  if (includeTextures) {
    const ft = sanitizeTexDataUrl(work.customFrontTexUrl);
    const bt = sanitizeTexDataUrl(work.customBackTexUrl);
    if (ft) payload.customFrontTexUrl = ft;
    if (bt) payload.customBackTexUrl = bt;
  }
  return payload;
}

/** Every number in it with so many digits after the point at most. */
const withDigits = (value, digits) => JSON.parse(JSON.stringify(value, (key, v) => (typeof v === 'number' ? +v.toFixed(digits) : v)));

/** Does the paper lie the same after two lots of steps (compiled), as far as anyone could see? */
export function liesTheSame(a, b) {
  const refused = [a, b].map(q => q.compiledSteps.map(s => s.blocked || '').join()), [some, others] = [a, b].map(q => q.finalState.faces);
  return refused[0] === refused[1] && some.length === others.length && some.every((face, i) => face.layer === others[i].layer
    && face.pts.length === others[i].pts.length && face.pts.every((p, k) => dist(p, others[i].pts[k]) < 1e-4));
}

/**
 * The end of a link that opens the work elsewhere (without photos: they would not fit into a link).
 * Its numbers are as short as they can be: `fold(work)` compiles its steps, and the paper has to lie the same after them.
 */
export function encodeWorkShareHash(work, fold = null) {
  const payload = buildPortableWorkPayload(work, { includeTextures: false }), whole = fold && payload.steps.length ? fold(payload) : null;
  const short = whole && [7, 9].map(digits => withDigits(payload, digits)).find(p => liesTheSame(whole, fold(p)));
  return `#w=${squeezeText(JSON.stringify(short || payload))}`;
}

/** Does this end of a link hold a work, or what is left of one? */
export const holdsWork = (hashStr) => /^#(?:w|work)=./.test(hashStr || '');

/** The work in the end of a link, or null. `#work=` with all the letters of its text is how links were made before. */
export function decodeWorkShareHash(hashStr) {
  const [, kind, letters] = /#(w|work)=([\w-]+)/.exec(hashStr || '') || [];
  try {
    return kind ? validateWorkPayload(JSON.parse(kind === 'w' ? unsqueezeText(letters) : fromBase64Url(letters))) : null;
  } catch {
    return null;
  }
}

export function validateWorkPayload(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.steps)) return null;
  const safeSteps = sanitizeSteps(data.steps);
  const paper = paperOf(data.paper) || { presetId: 'square', width: 2.0, height: 2.0, rotationDeg: 0, cmW: 15, cmH: 15 };

  const out = {
    title: typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 80) : 'Shared Origami',
    libraryModelId: typeof data.libraryModelId === 'string' && /^[a-z0-9-]+$/i.test(data.libraryModelId) ? data.libraryModelId : null,
    paper,
    frontColor: typeof data.frontColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(data.frontColor) ? data.frontColor : '#cf4436',
    backColor: typeof data.backColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(data.backColor) ? data.backColor : '#f7f1e3',
    paperPattern: sanitizePattern(data.paperPattern),
    paperMaterial: sanitizeMaterial(data.paperMaterial),
    steps: safeSteps,
  };
  const ft = sanitizeTexDataUrl(data.customFrontTexUrl);
  const bt = sanitizeTexDataUrl(data.customBackTexUrl);
  if (ft) out.customFrontTexUrl = ft;
  if (bt) out.customBackTexUrl = bt;
  return out;
}

export function parseWorkJsonText(text) {
  try {
    return validateWorkPayload(JSON.parse(text));
  } catch {
    return null;
  }
}

// ---- Theme & Coachmark Preferences ----

export function getSavedThemePref() {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return (v === 'light' || v === 'dark' || v === 'auto') ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveThemePref(pref) {
  try { window.localStorage.setItem(THEME_KEY, pref); } catch { /* ignore */ }
}

/** What the app has already explained, and how often: { rub: 2, … } */
export function loadTips() {
  try { return Object(JSON.parse(window.localStorage.getItem(TIPS_KEY) || '{}')); } catch { return {}; }
}

export function saveTips(tips) {
  try { window.localStorage.setItem(TIPS_KEY, JSON.stringify(tips)); } catch { /* ignore */ }
}

export function hasSeenCoachmark() {
  try { return window.localStorage.getItem(COACH_KEY) === '1'; } catch { return false; }
}

export function markCoachmarkSeen() {
  try { window.localStorage.setItem(COACH_KEY, '1'); } catch { /* ignore */ }
}
