// ============================================================================
// studioStorage.js — Auto-save Draft, Multi-Work Gallery, URL/JSON Sharing,
//                    Theme & Coachmark Preferences
// ============================================================================

const DRAFT_KEY = 'origami3d_free_draft_v1';
const GALLERY_KEY = 'origami3d_gallery_v1';
const THEME_KEY = 'origami3d_theme_v1';
const COACH_KEY = 'origami3d_coach_seen_v1';
const MAX_GALLERY_ITEMS = 24;

export function saveDraftToStorage(payload) {
  try {
    if (!payload || !Array.isArray(payload.steps) || payload.steps.length === 0) {
      window.localStorage.removeItem(DRAFT_KEY);
      return;
    }
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({
      v: 2,
      title: payload.title,
      paper: payload.paper,
      steps: payload.steps,
      frontColor: payload.frontColor,
      backColor: payload.backColor,
      paperPattern: payload.paperPattern || 'washi',
      mirror: !!payload.mirror,
      foldDir: payload.foldDir || 'valley',
    }));
  } catch {
    // Ignore storage quota or restricted environments
  }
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

function persistGalleryWorks(list) {
  try {
    window.localStorage.setItem(GALLERY_KEY, JSON.stringify(list.slice(0, MAX_GALLERY_ITEMS)));
    return true;
  } catch {
    // If thumbnail quota overflows, strip oldest thumbnails and retry once
    try {
      const trimmed = list.slice(0, MAX_GALLERY_ITEMS).map((item, i) => (i > 4 ? { ...item, thumb: '' } : item));
      window.localStorage.setItem(GALLERY_KEY, JSON.stringify(trimmed));
      return true;
    } catch {
      return false;
    }
  }
}

const VALID_PATTERNS = new Set(['washi', 'asanoha', 'dots', 'stripes', 'grid', 'gradient']);

function sanitizePattern(pat) {
  return (typeof pat === 'string' && VALID_PATTERNS.has(pat)) ? pat : 'washi';
}

export function saveWorkToGallery(work) {
  const list = loadGalleryWorks();
  const id = work.id || `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const entry = {
    id,
    v: 2,
    title: (work.title || 'My 3D Origami').trim(),
    libraryModelId: typeof work.libraryModelId === 'string' ? work.libraryModelId : null,
    stepCount: Number.isFinite(work.stepCount) ? work.stepCount : (Array.isArray(work.steps) ? work.steps.length : 0),
    paper: work.paper || { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
    steps: JSON.parse(JSON.stringify(work.steps || [])),
    frontColor: work.frontColor || '#cf4436',
    backColor: work.backColor || '#f7f1e3',
    paperPattern: sanitizePattern(work.paperPattern),
    thumb: work.thumb || '',
    updatedAt: Date.now(),
  };
  const existingIdx = list.findIndex(w => w.id === id);
  if (existingIdx >= 0) {
    list.splice(existingIdx, 1);
  }
  list.unshift(entry);
  persistGalleryWorks(list);
  return entry;
}

export function deleteWorkFromGallery(id) {
  const list = loadGalleryWorks().filter(w => w.id !== id);
  persistGalleryWorks(list);
  return list;
}

// ---- Shareable URL Hash & JSON Serialization ----

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64) {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function buildPortableWorkPayload(work) {
  const payload = {
    app: 'origami-3d-studio',
    v: 2,
    title: work.title || 'My 3D Origami',
    paper: work.paper || { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
    frontColor: work.frontColor || '#cf4436',
    backColor: work.backColor || '#f7f1e3',
    paperPattern: sanitizePattern(work.paperPattern),
    steps: work.steps || [],
  };
  if (typeof work.libraryModelId === 'string' && work.libraryModelId) {
    payload.libraryModelId = work.libraryModelId;
  }
  return payload;
}

export function encodeWorkShareHash(work) {
  const payload = buildPortableWorkPayload(work);
  const encoded = toBase64Url(JSON.stringify(payload));
  return `#work=${encoded}`;
}

export function decodeWorkShareHash(hashStr) {
  if (!hashStr || !hashStr.includes('work=')) return null;
  try {
    const m = hashStr.match(/work=([A-Za-z0-9\-_]+)/);
    if (!m) return null;
    const data = JSON.parse(fromBase64Url(m[1]));
    return validateWorkPayload(data);
  } catch {
    return null;
  }
}

export function validateWorkPayload(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.steps)) return null;
  const safeSteps = data.steps.filter(s => s && typeof s === 'object' && typeof s.type === 'string');
  const paper = data.paper && typeof data.paper.width === 'number' && typeof data.paper.height === 'number'
    ? {
        presetId: data.paper.presetId || 'square',
        width: Math.max(0.4, Math.min(4.0, data.paper.width)),
        height: Math.max(0.4, Math.min(4.0, data.paper.height)),
        rotationDeg: Number.isFinite(data.paper.rotationDeg) ? data.paper.rotationDeg : 0,
        cmW: Number.isFinite(data.paper.cmW) ? data.paper.cmW : Number((data.paper.width * 7.5).toFixed(1)),
        cmH: Number.isFinite(data.paper.cmH) ? data.paper.cmH : Number((data.paper.height * 7.5).toFixed(1)),
      }
    : { presetId: 'square', width: 2.0, height: 2.0, rotationDeg: 0, cmW: 15, cmH: 15 };

  return {
    title: typeof data.title === 'string' && data.title.trim() ? data.title.trim().slice(0, 80) : 'Shared Origami',
    libraryModelId: typeof data.libraryModelId === 'string' && /^[a-z0-9-]+$/i.test(data.libraryModelId) ? data.libraryModelId : null,
    paper,
    frontColor: typeof data.frontColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(data.frontColor) ? data.frontColor : '#cf4436',
    backColor: typeof data.backColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(data.backColor) ? data.backColor : '#f7f1e3',
    paperPattern: sanitizePattern(data.paperPattern),
    steps: safeSteps,
  };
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

export function hasSeenCoachmark() {
  try { return window.localStorage.getItem(COACH_KEY) === '1'; } catch { return false; }
}

export function markCoachmarkSeen() {
  try { window.localStorage.setItem(COACH_KEY, '1'); } catch { /* ignore */ }
}
