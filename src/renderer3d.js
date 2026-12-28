// ============================================================================
// renderer3d.js — High-DPI 3D Origami Canvas Renderer, Topological Depth Sort,
//                 Washi Paper Lighting, 2D Crease Pattern & GIF HUD Overlay
// ============================================================================

import {
  v3, add, sub, scale, dot, cross, norm, dist, polyNormal, polyCentroid,
  buildCamera, worldToCamera, projectPoint, turnFlat,
} from './math3d.js';
import { getPaperMaterial } from './paperPhysics.js';
import { deskVisibility } from './handFold.js';

export function hexToRgb(hex) {
  const clean = (hex || '#cf4436').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map(c => c + c).join('')
    : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

const Z_AXIS = { x: 0, y: 0, z: 1 };

function clamp255(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

// ---------------------------------------------------------------------------
// Washi / kami paper fibre texture (procedural, tileable, neutral-gray so it
// modulates any paper colour through a soft-light blend).
// ---------------------------------------------------------------------------
const PAPER_TEX_SIZE = 256;
const PAPER_TEX_REPEAT = 3.2; // tiles across one paper edge
let paperTexCanvas = null;
const paperPatternCache = new WeakMap();

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createTexCanvas(size) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(size, size);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    return c;
  }
  return null;
}

function buildPaperTexture() {
  const N = PAPER_TEX_SIZE;
  const c = createTexCanvas(N);
  if (!c) return null;
  const g = c.getContext('2d');
  if (!g) return null;
  const rnd = mulberry32(0x5eed0f);

  // Low-frequency cloudy mottling (pulp density variation), wrapped for seamless tiling
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, N, N);
  for (let i = 0; i < 18; i++) {
    const x = rnd() * N, y = rnd() * N, rad = 50 + rnd() * 70;
    const light = rnd() > 0.5;
    const a = 0.018 + rnd() * 0.03;
    for (let ox = -N; ox <= N; ox += N) {
      for (let oy = -N; oy <= N; oy += N) {
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        gr.addColorStop(0, light ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`);
        gr.addColorStop(1, 'rgba(128,128,128,0)');
        g.fillStyle = gr;
        g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
      }
    }
  }

  // Fine per-pixel grain
  const img = g.getImageData(0, 0, N, N);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 16;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);

  // Long soft fibres (kozo-style), drawn with wrap-around so the tile is seamless
  g.lineCap = 'round';
  for (let i = 0; i < 120; i++) {
    const x = rnd() * N, y = rnd() * N;
    const ang = rnd() * Math.PI * 2;
    const L = 6 + rnd() * 26;
    const bendAmt = (rnd() - 0.5) * L * 0.22;
    const ex = x + Math.cos(ang) * L, ey = y + Math.sin(ang) * L;
    const cx = (x + ex) * 0.5 - Math.sin(ang) * bendAmt;
    const cy = (y + ey) * 0.5 + Math.cos(ang) * bendAmt;
    const light = rnd() > 0.38;
    g.strokeStyle = light ? `rgba(255,255,255,${0.07 + rnd() * 0.12})` : `rgba(40,30,20,${0.04 + rnd() * 0.06})`;
    g.lineWidth = 0.45 + rnd() * 0.7;
    for (let ox = -N; ox <= N; ox += N) {
      for (let oy = -N; oy <= N; oy += N) {
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(cx + ox, cy + oy, ex + ox, ey + oy);
        g.stroke();
      }
    }
  }
  return c;
}

function getPaperPattern(ctx) {
  if (paperPatternCache.has(ctx)) return paperPatternCache.get(ctx);
  let pattern = null;
  try {
    if (!paperTexCanvas) paperTexCanvas = buildPaperTexture();
    if (paperTexCanvas) {
      pattern = ctx.createPattern(paperTexCanvas, 'repeat');
      if (pattern && typeof pattern.setTransform !== 'function') pattern = null;
    }
  } catch {
    pattern = null;
  }
  paperPatternCache.set(ctx, pattern);
  return pattern;
}

// ---------------------------------------------------------------------------
// Decorative origami paper motifs (mapped in paper UV space so patterns bend
// and fold organically with the 3D sheet).
// ---------------------------------------------------------------------------
export const PAPER_PATTERNS = [
  { id: 'washi', nameEn: 'Washi', nameKo: '한지' },
  { id: 'asanoha', nameEn: 'Asanoha', nameKo: '아사노하' },
  { id: 'dots', nameEn: 'Dots', nameKo: '도트' },
  { id: 'stripes', nameEn: 'Stripes', nameKo: '줄무늬' },
  { id: 'grid', nameEn: 'Grid', nameKo: '모눈' },
  { id: 'gradient', nameEn: 'Ombré', nameKo: '그라데이션' },
];

const motifCanvasCache = new Map();
const motifPatternCache = new WeakMap();

function buildMotifCanvas(patternId) {
  if (motifCanvasCache.has(patternId)) return motifCanvasCache.get(patternId);
  const N = 256;
  const c = createTexCanvas(N);
  if (!c) return null;
  const g = c.getContext('2d');
  if (!g) return null;

  g.clearRect(0, 0, N, N);
  if (patternId === 'dots') {
    const step = 32;
    g.fillStyle = 'rgba(255, 252, 246, 0.34)';
    for (let row = 0; row < N / step; row++) {
      for (let col = 0; col < N / step; col++) {
        const x = col * step + (row % 2 ? step * 0.5 : 0) + step * 0.25;
        const y = row * step + step * 0.5;
        g.beginPath();
        g.arc(x % N, y % N, 4.4, 0, Math.PI * 2);
        g.fill();
      }
    }
  } else if (patternId === 'stripes') {
    g.strokeStyle = 'rgba(255, 252, 246, 0.24)';
    g.lineWidth = 7;
    const step = 28;
    for (let d = -N; d < N * 2; d += step) {
      g.beginPath();
      g.moveTo(d, 0);
      g.lineTo(d + N, N);
      g.stroke();
    }
    g.strokeStyle = 'rgba(20, 14, 10, 0.08)';
    g.lineWidth = 1.6;
    for (let d = -N + 14; d < N * 2; d += step) {
      g.beginPath();
      g.moveTo(d, 0);
      g.lineTo(d + N, N);
      g.stroke();
    }
  } else if (patternId === 'grid') {
    const step = 32;
    g.strokeStyle = 'rgba(255, 252, 246, 0.28)';
    g.lineWidth = 1.3;
    for (let p = 0; p <= N; p += step) {
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, N); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(N, p); g.stroke();
    }
    g.strokeStyle = 'rgba(255, 252, 246, 0.44)';
    g.lineWidth = 2.0;
    for (let p = 0; p <= N; p += 128) {
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, N); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(N, p); g.stroke();
    }
  } else if (patternId === 'asanoha') {
    // Traditional Japanese hemp-leaf star motif tiled cleanly across 256×256
    const cell = 64;
    const half = cell * 0.5;
    g.strokeStyle = 'rgba(255, 250, 240, 0.34)';
    g.lineWidth = 1.5;
    g.lineJoin = 'round';
    for (let y = 0; y < N; y += cell) {
      for (let x = 0; x < N; x += cell) {
        const cx = x + half, cy = y + half;
        // Outer diamond & cross
        g.beginPath();
        g.moveTo(cx, y); g.lineTo(x + cell, cy); g.lineTo(cx, y + cell); g.lineTo(x, cy); g.closePath();
        g.moveTo(x, y); g.lineTo(x + cell, y + cell);
        g.moveTo(x + cell, y); g.lineTo(x, y + cell);
        g.moveTo(cx, y); g.lineTo(cx, y + cell);
        g.moveTo(x, cy); g.lineTo(x + cell, cy);
        g.stroke();
        // Inner petal accents
        g.beginPath();
        const r = cell * 0.23;
        g.moveTo(cx - r, cy - r); g.lineTo(cx, y); g.lineTo(cx + r, cy - r);
        g.moveTo(cx + r, cy - r); g.lineTo(x + cell, cy); g.lineTo(cx + r, cy + r);
        g.moveTo(cx + r, cy + r); g.lineTo(cx, y + cell); g.lineTo(cx - r, cy + r);
        g.moveTo(cx - r, cy + r); g.lineTo(x, cy); g.lineTo(cx - r, cy - r);
        g.stroke();
      }
    }
  } else if (patternId === 'gradient') {
    const gr = g.createLinearGradient(0, 0, N, N);
    gr.addColorStop(0, 'rgba(255, 252, 242, 0.36)');
    gr.addColorStop(0.45, 'rgba(255, 252, 242, 0.04)');
    gr.addColorStop(1, 'rgba(25, 16, 20, 0.28)');
    g.fillStyle = gr;
    g.fillRect(0, 0, N, N);
  }

  motifCanvasCache.set(patternId, c);
  return c;
}

const motifPictures = new Map();
/** A piece of the pattern as a small picture (a data URL), to be laid over the color of the paper on a button; '' for plain paper. */
export function motifPicture(patternId) {
  if (!motifPictures.has(patternId)) {
    const tile = patternId !== 'washi' && buildMotifCanvas(patternId), piece = tile && document.createElement('canvas'), size = patternId === 'gradient' ? tile?.width : 128;
    if (piece) {
      piece.width = piece.height = 96;
      piece.getContext('2d').drawImage(tile, 0, 0, size, size, 0, 0, 96, 96);
    }
    motifPictures.set(patternId, piece ? piece.toDataURL() : '');
  }
  return motifPictures.get(patternId);
}

function getMotifPattern(ctx, patternId) {
  if (!patternId || patternId === 'washi') return null;
  let perCtx = motifPatternCache.get(ctx);
  if (!perCtx) { perCtx = new Map(); motifPatternCache.set(ctx, perCtx); }
  if (perCtx.has(patternId)) return perCtx.get(patternId);
  let pat = null;
  try {
    const canvas = buildMotifCanvas(patternId);
    if (canvas) {
      pat = ctx.createPattern(canvas, patternId === 'gradient' ? 'no-repeat' : 'repeat');
      if (pat && typeof pat.setTransform !== 'function') pat = null;
    }
  } catch {
    pat = null;
  }
  perCtx.set(patternId, pat);
  return pat;
}

const customTexPatternCache = new WeakMap();

function getCustomTexPattern(ctx, texCanvas) {
  if (!texCanvas) return null;
  let perCtx = customTexPatternCache.get(ctx);
  if (!perCtx) { perCtx = new WeakMap(); customTexPatternCache.set(ctx, perCtx); }
  if (perCtx.has(texCanvas)) return perCtx.get(texCanvas);
  let pat = null;
  try {
    pat = ctx.createPattern(texCanvas, 'no-repeat');
    if (pat && typeof pat.setTransform !== 'function') pat = null;
  } catch {
    pat = null;
  }
  perCtx.set(texCanvas, pat);
  return pat;
}

function faceImageMatrix(face, scrPts, imgW, imgH, mirrorU = false) {
  const uvs = face.uvs;
  if (!uvs || uvs.length !== scrPts.length || uvs.length < 3) return null;
  const X = (i) => (mirrorU ? (1 - uvs[i].u) : uvs[i].u) * imgW;
  const Y = (i) => (1 - uvs[i].v) * imgH;
  let i1 = 1, i2 = 2, best = 0;
  for (let a = 1; a < uvs.length; a++) {
    for (let b = a + 1; b < uvs.length; b++) {
      const ar = Math.abs((X(a) - X(0)) * (Y(b) - Y(0)) - (X(b) - X(0)) * (Y(a) - Y(0)));
      if (ar > best) { best = ar; i1 = a; i2 = b; }
    }
  }
  if (best < 1e-3) return null;
  const X0 = X(0), Y0 = Y(0);
  const dX1 = X(i1) - X0, dY1 = Y(i1) - Y0, dX2 = X(i2) - X0, dY2 = Y(i2) - Y0;
  const det = dX1 * dY2 - dX2 * dY1;
  const s0 = scrPts[0], s1 = scrPts[i1], s2 = scrPts[i2];
  const dx1 = s1.x - s0.x, dy1 = s1.y - s0.y, dx2 = s2.x - s0.x, dy2 = s2.y - s0.y;
  const a = (dx1 * dY2 - dx2 * dY1) / det;
  const c = (dX1 * dx2 - dX2 * dx1) / det;
  const b = (dy1 * dY2 - dy2 * dY1) / det;
  const d = (dX1 * dy2 - dX2 * dy1) / det;
  const e = s0.x - a * X0 - c * Y0;
  const f = s0.y - b * X0 - d * Y0;
  if (![a, b, c, d, e, f].every(Number.isFinite)) return null;
  if (Math.abs(a * d - b * c) < 1e-5) return null;
  return { a, b, c, d, e, f };
}

/** Round paper gets lighter and darker from corner to corner: the gradient that comes nearest to that, or where it is even one colour (`all`). */
function shadeAcross(pts, tones) {
  const n = pts.length, light = tones.map(([r, g, b]) => r + g + b), [mx, my, ml] = [pts.reduce((s, p) => s + p.x, 0) / n, pts.reduce((s, p) => s + p.y, 0) / n, light.reduce((s, v) => s + v, 0) / n];
  let xx = 0, xy = 0, yy = 0, xl = 0, yl = 0;
  pts.forEach((p, k) => { const x = p.x - mx, y = p.y - my, l = light[k] - ml; xx += x * x; xy += x * y; yy += y * y; xl += x * l; yl += y * l; });
  const det = xx * yy - xy * xy, gx = (xl * yy - yl * xy) / det, gy = (yl * xx - xl * xy) / det, steep = gx * gx + gy * gy;
  const [lo, hi] = [Math.min, Math.max].map(m => light.indexOf(m(...light)));
  if (det < 1e-3 || light[hi] - light[lo] < 3 || steep < 1e-6) return { all: `rgb(${[0, 1, 2].map(c => Math.round(tones.reduce((s, q) => s + q[c], 0) / n))})` };
  const at = (k) => { const d = (light[k] - ml) / steep; return [mx + gx * d, my + gy * d]; };
  return { from: at(lo), to: at(hi), dark: `rgb(${tones[lo]})`, bright: `rgb(${tones[hi]})` };
}

/** Where the corners of a bent sheet lie in the stack, in layers: on its way over, or round for good. */
const raisedOf = ({ pts, layer, raised, ups }) => (raised?.length === pts.length ? raised : ups?.length === pts.length ? ups.map(u => scale(u, layer || 0)) : null);

/**
 * Compute barycentric interpolation of UV point (u, v) on a planar face into 3D.
 */
function uvPointTo3DOnFace(face, u, v, layerThick = 0.0014) {
  const uvs = face?.uvs;
  const pts = face?.pts;
  if (!uvs || !pts || uvs.length < 3 || uvs.length !== pts.length) return null;
  // Find triangle inside fan (0, k, k+1) containing (u,v) with small tolerance
  const eps = 0.004;
  for (let k = 1; k < uvs.length - 1; k++) {
    const a = uvs[0], b = uvs[k], c = uvs[k + 1];
    const v0x = c.u - a.u, v0y = c.v - a.v;
    const v1x = b.u - a.u, v1y = b.v - a.v;
    const v2x = u - a.u, v2y = v - a.v;
    const denom = v0x * v1y - v1x * v0y;
    if (Math.abs(denom) < 1e-9) continue;
    const w2 = (v2x * v1y - v1x * v2y) / denom;
    const w1 = (v0x * v2y - v2x * v0y) / denom;
    const w0 = 1 - w1 - w2;
    if (w0 >= -eps && w1 >= -eps && w2 >= -eps) {
      const between = (a, b, c) => v3(
        a.x * w0 + b.x * w1 + c.x * w2, a.y * w0 + b.y * w1 + c.y * w2, (a.z || 0) * w0 + (b.z || 0) * w1 + (c.z || 0) * w2
      );
      const raised = raisedOf(face);
      const off = raised ? between(raised[0], raised[k], raised[k + 1]) : scale(face.up || Z_AXIS, face.layer || 0);
      return add(between(pts[0], pts[k], pts[k + 1]), scale(off, layerThick));
    }
  }
  return null;
}

/**
 * Project a UV crease segment (u1,v1)-(u2,v2) onto 3D faces, returning clipped 3D segments.
 */
function projectCreaseUVTo3DSegments(crease, faces, layerThick = 0.0014) {
  if (!crease || !Array.isArray(faces) || faces.length === 0) return [];
  const segs = [];
  const u1 = crease.u1, v1 = crease.v1, u2 = crease.u2, v2 = crease.v2;
  const du = u2 - u1, dv = v2 - v1;
  const len = Math.hypot(du, dv);
  if (len < 1e-5) return [];

  for (const f of faces) {
    const uvs = f?.uvs;
    const pts = f?.pts;
    if (!uvs || !pts || uvs.length < 3 || uvs.length !== pts.length) continue;
    // Clip line segment against polygon edges in UV space using Liang-Barsky-like edge clipping
    const ts = [0, 1];
    for (let i = 0; i < uvs.length; i++) {
      const a = uvs[i], b = uvs[(i + 1) % uvs.length];
      const ex = b.u - a.u, ey = b.v - a.v;
      const denom = du * ey - dv * ex;
      if (Math.abs(denom) < 1e-8) continue;
      const qx = a.u - u1, qy = a.v - v1;
      const t = (qx * ey - qy * ex) / denom;
      const s = (qx * dv - qy * du) / denom;
      if (t > 1e-4 && t < 1 - 1e-4 && s >= -1e-3 && s <= 1 + 1e-3) {
        ts.push(t);
      }
    }
    ts.sort((a, b) => a - b);
    for (let i = 0; i < ts.length - 1; i++) {
      const t0 = ts[i], t1 = ts[i + 1];
      if (t1 - t0 < 1e-3) continue;
      const tm = (t0 + t1) * 0.5;
      const pm = uvPointTo3DOnFace(f, u1 + du * tm, v1 + dv * tm, layerThick);
      if (!pm) continue;
      const p0 = uvPointTo3DOnFace(f, u1 + du * t0, v1 + dv * t0, layerThick);
      const p1 = uvPointTo3DOnFace(f, u1 + du * t1, v1 + dv * t1, layerThick);
      if (p0 && p1) segs.push({ p1: p0, p2: p1, from: t0, to: t1, layer: f.layer || 0, face: f });
    }
  }
  return segs;
}

/**
 * Hit-test a 3D viewport screen point (sx, sy) against projected crease segments.
 * When opts.onlyUnfolded is true, skips creases coinciding with active folded ridges/borders
 * or occluded by upper paper layers, returning { crease, index, distPx, seg3d, scrA, scrB }.
 */
export function pick3DCreaseAtPoint(sx, sy, frameData, cam, width, height, maxDistPx = 12, opts = {}) {
  if (!frameData || !cam || !Array.isArray(frameData.creases) || frameData.creases.length === 0) return null;
  const faces = frameData.faces || [];
  if (faces.length === 0) return null;
  const layerThick = computeLayerThick(faces);
  const creases = frameData.creases;
  const onlyUnfolded = !!opts.onlyUnfolded;
  const paperItems = Array.isArray(cam.paperItems) ? cam.paperItems : null;
  const viewSideZ = cam.eye && cam.eye.z < -1e-5 ? -1 : 1;

  let activeStructuralEdges = null;
  if (onlyUnfolded && paperItems && paperItems.length > 0) {
    activeStructuralEdges = [];
    for (let i = 0; i < paperItems.length; i++) {
      const it = paperItems[i];
      const pts = it.scrPts;
      const kinds = it.edgeKinds || [];
      for (let e = 0; e < pts.length; e++) {
        if (kinds[e] === 'fold' || kinds[e] === 'border') {
          activeStructuralEdges.push([pts[e], pts[(e + 1) % pts.length]]);
        }
      }
    }
  }

  let best = null;
  let bestDistSq = maxDistPx * maxDistPx;
  for (let i = 0; i < creases.length; i++) {
    const cr = creases[i];
    if (!cr) continue;
    const segs = projectCreaseUVTo3DSegments(cr, faces, layerThick);
    for (const seg of segs) {
      const c1 = worldToCamera(seg.p1, cam);
      const c2 = worldToCamera(seg.p2, cam);
      if (c1.z <= 0.1 || c2.z <= 0.1) continue;
      const a = projectPoint(c1, width, height);
      const b = projectPoint(c2, width, height);
      const segLenPx = Math.hypot(b.x - a.x, b.y - a.y);
      if (segLenPx < 10) continue;
      const d2 = distToSegmentSq2D(sx, sy, a.x, a.y, b.x, b.y);
      if (d2 > bestDistSq) continue;

      if (onlyUnfolded) {
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        if (paperItems && isScreenPointOccluded(mx, my, (seg.layer || 0) * viewSideZ, paperItems)) {
          continue;
        }
        if (activeStructuralEdges) {
          let onActiveEdge = false;
          for (let k = 0; k < activeStructuralEdges.length; k++) {
            const [ea, eb] = activeStructuralEdges[k];
            if (distToSegmentSq2D(a.x, a.y, ea.x, ea.y, eb.x, eb.y) < 22 &&
                distToSegmentSq2D(b.x, b.y, ea.x, ea.y, eb.x, eb.y) < 22) {
              onActiveEdge = true;
              break;
            }
          }
          if (onActiveEdge) continue;
        }
      }

      bestDistSq = d2;
      best = { crease: cr, index: i, distPx: Math.sqrt(d2), seg3d: seg, scrA: a, scrB: b };
    }
  }
  return best;
}

function faceTextureMatrixWithScale(face, scrPts, repeatScale = PAPER_TEX_REPEAT) {
  const uvs = face.uvs;
  if (!uvs || uvs.length !== scrPts.length || uvs.length < 3) return null;
  const K = PAPER_TEX_SIZE * repeatScale;
  const X = (i) => uvs[i].u * K;
  const Y = (i) => (1 - uvs[i].v) * K;
  let i1 = 1, i2 = 2, best = 0;
  for (let a = 1; a < uvs.length; a++) {
    for (let b = a + 1; b < uvs.length; b++) {
      const ar = Math.abs((X(a) - X(0)) * (Y(b) - Y(0)) - (X(b) - X(0)) * (Y(a) - Y(0)));
      if (ar > best) { best = ar; i1 = a; i2 = b; }
    }
  }
  if (best < 1e-3) return null;
  const X0 = X(0), Y0 = Y(0);
  const dX1 = X(i1) - X0, dY1 = Y(i1) - Y0, dX2 = X(i2) - X0, dY2 = Y(i2) - Y0;
  const det = dX1 * dY2 - dX2 * dY1;
  const s0 = scrPts[0], s1 = scrPts[i1], s2 = scrPts[i2];
  const dx1 = s1.x - s0.x, dy1 = s1.y - s0.y, dx2 = s2.x - s0.x, dy2 = s2.y - s0.y;
  const a = (dx1 * dY2 - dx2 * dY1) / det;
  const c = (dX1 * dx2 - dX2 * dx1) / det;
  const b = (dy1 * dY2 - dy2 * dY1) / det;
  const d = (dX1 * dy2 - dX2 * dy1) / det;
  const e = s0.x - a * X0 - c * Y0;
  const f = s0.y - b * X0 - d * Y0;
  if (![a, b, c, d, e, f].every(Number.isFinite)) return null;
  if (Math.abs(a * d - b * c) < 1e-5) return null;
  return { a, b, c, d, e, f };
}

/**
 * Affine map from paper UV-texture space to screen space for one face so the
 * fibre texture sticks to the paper (folds, flips and orbits carry it along).
 */
function faceTextureMatrix(face, scrPts) {
  const uvs = face.uvs;
  if (!uvs || uvs.length !== scrPts.length || uvs.length < 3) return null;
  const K = PAPER_TEX_SIZE * PAPER_TEX_REPEAT;
  const X = (i) => uvs[i].u * K;
  const Y = (i) => (1 - uvs[i].v) * K;
  // Pick the most stable triangle (largest UV area) anchored at vertex 0
  let i1 = 1, i2 = 2, best = 0;
  for (let a = 1; a < uvs.length; a++) {
    for (let b = a + 1; b < uvs.length; b++) {
      const ar = Math.abs((X(a) - X(0)) * (Y(b) - Y(0)) - (X(b) - X(0)) * (Y(a) - Y(0)));
      if (ar > best) { best = ar; i1 = a; i2 = b; }
    }
  }
  if (best < 1e-3) return null;
  const X0 = X(0), Y0 = Y(0);
  const dX1 = X(i1) - X0, dY1 = Y(i1) - Y0, dX2 = X(i2) - X0, dY2 = Y(i2) - Y0;
  const det = dX1 * dY2 - dX2 * dY1;
  const s0 = scrPts[0], s1 = scrPts[i1], s2 = scrPts[i2];
  const dx1 = s1.x - s0.x, dy1 = s1.y - s0.y, dx2 = s2.x - s0.x, dy2 = s2.y - s0.y;
  const a = (dx1 * dY2 - dx2 * dY1) / det;
  const c = (dX1 * dx2 - dX2 * dx1) / det;
  const b = (dy1 * dY2 - dy2 * dY1) / det;
  const d = (dX1 * dy2 - dX2 * dy1) / det;
  const e = s0.x - a * X0 - c * Y0;
  const f = s0.y - b * X0 - d * Y0;
  if (![a, b, c, d, e, f].every(Number.isFinite)) return null;
  // Reject near edge-on faces (texture would smear into streaks)
  if (Math.abs(a * d - b * c) < 1e-5) return null;
  return { a, b, c, d, e, f };
}

/**
 * What is held up to the eye is lit from beside it, wherever the eye goes, and a light room lifts its shade halfway
 * (`ROOM_GLOW`): white paper is white, not grey, when it is turned aside. A desk has its lamp above, on the side of
 * the chair: paper that lies flat is as bright from every side as it is from there (`LAMP_LEAN` off the upright),
 * and only what stands up gets its shade, which is a light one: a wall of paper has the desk before it shining on it
 * (`DESK_GLOW`). `overDesk`: 0..1, how much of a desk it is.
 */
const LAMP_LEAN = 0.4, DESK_GLOW = 0.3, ROOM_GLOW = 0.5;
function buildStudioLights(cam, overDesk = 0) {
  const seenBy = (right, up, toward) => (rx, uy, cz) => norm(add(add(scale(right, rx), scale(up, uy)), scale(toward, cz)));
  const beside = seenBy(cam.right, cam.up, scale(cam.forward, -1));
  const n = cam.forward.z > 0 ? -1 : 1, far = Math.hypot(cam.up.x, cam.up.y), c = Math.cos(LAMP_LEAN), q = Math.sin(LAMP_LEAN);
  const [ux, uy] = far > 1e-3 ? [cam.up.x / far, cam.up.y / far] : [0, 1]; // away from the viewer, on the desk
  const above = seenBy(v3(uy * n, -ux * n, 0), v3(ux * c, uy * c, n * q), v3(-ux * q, -uy * q, n * c));
  const from = (...at) => (overDesk > 0 ? norm(add(scale(beside(...at), 1 - overDesk), scale(above(...at), overDesk))) : beside(...at));
  return {
    keyLight: from(-0.42, 0.68, 0.65),
    fillLight: from(0.55, -0.28, 0.52),
    rimLight: from(0.15, 0.35, -0.92),
    sky: turnFlat(v3(0, 1, 0), -(cam.spin || 0)),
    glow: DESK_GLOW * overDesk,
    room: ROOM_GLOW * (1 - overDesk),
  };
}

function shadePaperColor(baseRgb, normal, viewDir, layer, isBack, isDark, lights = null, matte = false, specularBoost = 0) {
  // Orient normal toward viewer for lighting computation
  const n = dot(normal, viewDir) >= 0 ? normal : scale(normal, -1);

  const keyLight = lights ? lights.keyLight : norm(v3(-0.42, 0.68, 0.65));
  const fillLight = lights ? lights.fillLight : norm(v3(0.55, -0.28, 0.52));
  const rimLight = lights ? lights.rimLight : norm(v3(0.15, 0.35, -0.92));

  const nDotKey = Math.max(0, dot(n, keyLight));
  const nDotFill = Math.max(0, dot(n, fillLight));
  const nDotRim = Math.max(0, dot(n, rimLight));

  // Soft Blinn-Phong satin paper highlight (disabled for matte edges/spines/caps; boosted for foil)
  const halfVec = norm(add(keyLight, viewDir));
  const specBase = isBack ? 0.08 : 0.14;
  const specStrength = Math.max(0, specBase + (specularBoost || 0));
  const specPow = specularBoost > 0.1 ? 30 : 22;
  const spec = matte ? 0 : Math.pow(Math.max(0, dot(n, halfVec)), specPow) * specStrength;

  // Hemisphere ambient + directional diffuse
  const hemi = 0.5 + 0.5 * (lights?.sky ? n.x * lights.sky.x + n.y * lights.sky.y : n.y);
  const diffuse = nDotKey * 0.52 + nDotFill * 0.22 + nDotRim * 0.10, sky = (isDark ? 0.35 : 0.41) + hemi * 0.12;
  const ambient = sky + Math.max(0, 1 - sky - diffuse) * (lights?.room || 0);
  // Whisper-subtle layer cue (real depth comes from inter-flap contact shadows, not grey tinting)
  const layerCue = Math.max(-0.012, Math.min(0.014, layer * 0.0022));
  // (what the desk throws back shows in the shade; where the lamp shines it makes no difference)
  const glow = (lights?.glow || 0) * (1 - Math.abs(n.z)) * Math.max(0, 1 - diffuse * 2.2);
  const intensity = matte
    ? Math.max(0.30, Math.min(1.02, ambient + diffuse * 0.86 + layerCue))
    : Math.max(0.28, Math.min(1.22, ambient + diffuse + layerCue));

  const r = clamp255(baseRgb.r * (intensity + glow * 1.08) + spec * 255);
  const g = clamp255(baseRgb.g * (intensity + glow) + spec * 250);
  const b = clamp255(baseRgb.b * (intensity + glow * 0.94) + spec * 242);

  // Subtle directional satin-paper gradient stops (top-left lit -> bottom-right shaded)
  const lr = clamp255(r * 1.032 + 2);
  const lg = clamp255(g * 1.030 + 2);
  const lb = clamp255(b * 1.024 + 1);
  const dr = clamp255(r * 0.966);
  const dg = clamp255(g * 0.964);
  const db = clamp255(b * 0.962);

  // Distinct physical tones for outer paper cut edges, bent fold ridges, and flat embossed creases
  const borderFactor = isBack ? 0.89 : 0.85;
  const br = clamp255(r * borderFactor);
  const bg = clamp255(g * borderFactor);
  const bb = clamp255(b * borderFactor);

  const foldFactor = isBack ? 0.88 : 0.83;
  const fr = clamp255(r * foldFactor);
  const fg = clamp255(g * foldFactor);
  const fb = clamp255(b * foldFactor);

  const creaseFactor = isBack ? 0.66 : 0.60;
  const cr = clamp255(r * creaseFactor);
  const cg = clamp255(g * creaseFactor);
  const cb = clamp255(b * creaseFactor);

  return {
    rgb: [r, g, b],
    fill: `rgb(${r},${g},${b})`,
    fillLight: `rgb(${lr},${lg},${lb})`,
    fillDark: `rgb(${dr},${dg},${db})`,
    stroke: `rgb(${fr},${fg},${fb})`,
    borderStroke: `rgb(${br},${bg},${bb})`,
    foldStroke: `rgb(${fr},${fg},${fb})`,
    foldHighlight: isBack ? 'rgba(255,252,246,0.22)' : 'rgba(255,248,242,0.16)',
    creaseStroke: `rgba(${cr},${cg},${cb},${isBack ? 0.24 : 0.21})`,
    intensity,
  };
}

function pointInScrPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

export function distToSegmentSq2D(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  const dx = px - (ax + t * vx);
  const dy = py - (ay + t * vy);
  return dx * dx + dy * dy;
}

/**
 * Check if a projected 2D snap point at spLayerKey is strictly buried behind a
 * camera-facing front paper face (excluding points that lie on the covering face's edge). Where the
 * covering sheet goes on flat beyond the edge of a face, it does not end there: that covers, too.
 */
export function isScreenPointOccluded(px, py, spLayerKey, paperItems, edgeMarginPx = 3.5) {
  if (!paperItems || paperItems.length === 0) return false;
  const marginSq = edgeMarginPx * edgeMarginPx, rim = Math.min(1.5, edgeMarginPx);
  for (let i = paperItems.length - 1; i >= 0; i--) {
    const it = paperItems[i];
    if (it.isSpine || it.layerKey <= spLayerKey + 0.05) continue;
    const goesOn = (k) => it.edgeKinds?.[k] === 'crease' || !!it.flatEdges?.[k], slack = marginSq > 0 && it.scrPts.some((_, k) => goesOn(k)) ? -1.5 : rim;
    if (px <= it.minX + slack || px >= it.maxX - slack || py <= it.minY + slack || py >= it.maxY - slack) continue;
    const pts = it.scrPts;
    let nearEdge = false, covers = pointInScrPoly(px, py, pts);
    for (let k = 0; k < pts.length && marginSq > 0 && !nearEdge; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length], off = distToSegmentSq2D(px, py, a.x, a.y, b.x, b.y);
      if (goesOn(k)) covers ||= off <= 2.25;
      else nearEdge = off <= marginSq;
    }
    if (covers && !nearEdge) return true;
  }
  return false;
}

/** Is this spot in the room behind the paper, for the eye? (`cam.paperItems` as drawn last) */
export function isBehindPaper(p, cam, width, height) {
  const c = worldToCamera(p, cam);
  if (c.z <= 0.1) return false;
  const { x, y } = projectPoint(c, width, height), way = sub(p, cam.eye);
  return (cam.paperItems || []).some(({ isSpine, origFace, scrPts, minX, maxX, minY, maxY }) => {
    // (a hair beside it: along the crease between two faces it would be in neither)
    if (isSpine || !origFace || x + 0.37 <= minX || x >= maxX || y + 0.29 <= minY || y >= maxY || !pointInScrPoly(x + 0.37, y + 0.29, scrPts)) return false;
    const n = polyNormal(origFace.pts), along = dot(way, n);
    const k = Math.abs(along) > 1e-6 ? dot(sub(origFace.pts[0], cam.eye), n) / along : 1; // where the look meets the sheet: 0 at the eye, 1 at the spot
    return k > 0 && (1 - k) * c.z > 0.03;
  });
}

/** How much (0–1) of the piece s1–s2 of a guide line on the screen lies on the paper; the rest hangs in the air over or under it. */
function shareOnPaper(g, cp1, cp2, all, piece, faces) {
  const dx = all[1].x - all[0].x, dy = all[1].y - all[0].y, L2 = dx * dx + dy * dy || 1, count = 8, near = 0.06;
  const [k0, k1] = piece.map(q => ((q.x - all[0].x) * dx + (q.y - all[0].y) * dy) / L2);
  let hits = 0;
  for (let i = 0; i < count; i++) {
    const s = k0 + (k1 - k0) * (0.12 + (0.76 * i) / (count - 1)), u = (s * cp1.z) / ((1 - s) * cp2.z + s * cp1.z);
    const p = add(g.p1, scale(sub(g.p2, g.p1), u));
    const lies = faces.some(({ pts }) => {
      const n = polyNormal(pts);
      if (Math.abs(dot(sub(p, pts[0]), n)) > near) return false;
      return pts.every((a, j) => {
        const e = sub(pts[(j + 1) % pts.length], a), l = Math.hypot(e.x, e.y, e.z);
        return l < 1e-6 || dot(cross(e, sub(p, a)), n) / l > -near;
      });
    });
    if (lies) hits++;
  }
  return hits / count;
}

/**
 * Which stretches [from, to] (0..1) of the line from a to b on the screen can be seen: no sheet painted after the one at place `own` lies
 * over them, and not just touches them with its edge.
 */
function stretchesInSight(a, b, paperItems, own = -1) {
  const covered = [];
  for (let i = paperItems.length - 1; i > own; i--) {
    const { minX, maxX, minY, maxY, scrPts } = paperItems[i], n = scrPts.length;
    if (Math.max(a.x, b.x) <= minX + 1 || Math.min(a.x, b.x) >= maxX - 1 || Math.max(a.y, b.y) <= minY + 1 || Math.min(a.y, b.y) >= maxY - 1) continue;
    let around = 0;
    for (let k = 0; k < n; k++) { const p = scrPts[k], q = scrPts[(k + 1) % n]; around += p.x * q.y - q.x * p.y; }
    // (how far it runs inside of the outline, or of one that is so many pixels narrower)
    const inside = (rim) => {
      let from = 0, to = 1;
      for (let k = 0; k < n && from < to; k++) {
        const p = scrPts[k], q = scrPts[(k + 1) % n], ex = q.x - p.x, ey = q.y - p.y, len = Math.hypot(ex, ey) * (Math.sign(around) || 1);
        if (Math.abs(len) < 1e-3) continue;
        const da = (ex * (a.y - p.y) - ey * (a.x - p.x)) / len - rim, db = (ex * (b.y - p.y) - ey * (b.x - p.x)) / len - rim;
        if (da <= 0 && db <= 0) to = 0;
        else if (da < 0) from = Math.max(from, da / (da - db));
        else if (db < 0) to = Math.min(to, da / (da - db));
      }
      return from < to ? [from, to] : null;
    };
    if (inside(1)) covered.push(inside(0));
  }
  return leftOf([[0, 1]], covered);
}

/** The stretches of a crease on the pieces that a cut sheet comes in, those of one sheet joined: it runs along between two of them, and over many. */
function joinStretches(segs, paintedAt) {
  const out = [], way = ({ p1, p2 }) => norm(sub(p2, p1));
  for (const seg of segs.slice().sort((a, b) => a.layer - b.layer || a.from - b.from)) {
    // (what was cut off takes its part of the crease along)
    const last = out[out.length - 1], goesOn = last && last.layer === seg.layer && seg.from < last.to + 1e-3 && dot(way(last), way(seg)) > 0.9999;
    if (goesOn && dist(seg.p1, add(last.p1, scale(sub(last.p2, last.p1), (seg.from - last.from) / (last.to - last.from)))) < 4e-3) {
      if (seg.to > last.to) Object.assign(last, { to: seg.to, p2: seg.p2 });
      if (paintedAt.get(seg.face) > paintedAt.get(last.face)) last.face = seg.face;
    } else out.push({ ...seg });
  }
  return out;
}

/** What is left of the stretches [from, to] of a line without the `taken` ones. */
function leftOf(stretches, taken) {
  return taken.reduce((left, [s, t]) => left.flatMap(([from, to]) => (s >= to || t <= from ? [[from, to]] : [[from, s], [t, to]].filter(([p, q]) => q > p))), stretches);
}

export function isBoundaryUVEdge(u1, u2) {
  const eps = 3.5e-3;
  return (u1.u <= eps && u2.u <= eps) ||
         (u1.u >= 1 - eps && u2.u >= 1 - eps) ||
         (u1.v <= eps && u2.v <= eps) ||
         (u1.v >= 1 - eps && u2.v >= 1 - eps);
}

/** The light falls on a flat sheet as a whole, not on each of the pieces that it comes in once it is cut (`pairs` of them side by side). */
function lightAsOneSheet(pairs) {
  const lead = new Map(), leadOf = (it) => { while (lead.has(it)) it = lead.get(it); return it; }, sheets = new Map();
  for (const [a, b] of pairs) if (leadOf(a) !== leadOf(b)) lead.set(leadOf(a), leadOf(b));
  for (const it of new Set(pairs.flat())) {
    if (!sheets.has(leadOf(it))) sheets.set(leadOf(it), []);
    sheets.get(leadOf(it)).push(it);
  }
  for (const its of sheets.values()) {
    const sheetBox = { minX: Math.min(...its.map(q => q.minX)), minY: Math.min(...its.map(q => q.minY)), maxX: Math.max(...its.map(q => q.maxX)), maxY: Math.max(...its.map(q => q.maxY)) };
    const size = (q) => (q.maxX - q.minX) * (q.maxY - q.minY), { shaded } = its.reduce((a, b) => (size(b) > size(a) ? b : a));
    for (const it of its) Object.assign(it, { sheetBox, shaded });
  }
}

/** The outermost corners of the pieces of a sheet, on the paper and on the screen: they tell how its pattern lies there. */
function cornersOfPieces(its) {
  const spots = its.flatMap(q => q.origFace.uvs.map((uv, k) => ({ uv, p: q.scrPts[k] })));
  const out = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([x, y]) => spots.reduce((a, b) => (b.uv.u * x + b.uv.v * y > a.uv.u * x + a.uv.v * y ? b : a)));
  return { face: { uvs: out.map(q => q.uv) }, at: out.map(q => q.p) };
}

/** The way of the scissors, as spots on the screen. */
function traceCut(ctx, way, isDark) {
  ctx.beginPath();
  ctx.setLineDash([9, 4]);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = isDark ? 'rgba(245,242,235,0.85)' : 'rgba(41,37,36,0.8)';
  ctx.lineWidth = 2;
  way.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

/** The lines that are just being cut along; they go with what comes off. */
function drawCutLines(ctx, width, height, cam, frameData, paperItems, isDark) {
  ctx.save();
  ctx.globalAlpha *= frameData?.faces?.find(f => f.scrap !== undefined)?.scrap ?? 1;
  for (const { type, path, p1, p2 } of frameData?.guides || []) {
    const way = type === 'cut' ? (path || [p1, p2]).map(p => worldToCamera(p, cam)) : [];
    if (!way.length || way.some(c => c.z <= 0.1)) continue;
    const at = way.map(c => projectPoint(c, width, height));
    traceCut(ctx, path ? at : lineOverSheets(...at, paperItems, 12), isDark);
  }
  ctx.restore();
}

/** Does a UV edge lie on one of the scissor-cut segments (so it is a raw paper edge)? */
export function isOnCutUV(u1, u2, cuts) {
  if (!cuts || cuts.length === 0) return false;
  const eps = 3.5e-3;
  for (const c of cuts) {
    const dx = c.u2 - c.u1, dy = c.v2 - c.v1;
    const L = Math.hypot(dx, dy);
    if (L < 1e-6) continue;
    const nx = -dy / L, ny = dx / L;
    const d1 = Math.abs((u1.u - c.u1) * nx + (u1.v - c.v1) * ny);
    const d2 = Math.abs((u2.u - c.u1) * nx + (u2.v - c.v1) * ny);
    if (d1 > eps || d2 > eps) continue;
    const t1 = ((u1.u - c.u1) * dx + (u1.v - c.v1) * dy) / (L * L);
    const t2 = ((u2.u - c.u1) * dx + (u2.v - c.v1) * dy) / (L * L);
    const tol = eps / L;
    if (Math.min(t1, t2) >= -tol && Math.max(t1, t2) <= 1 + tol) return true;
  }
  return false;
}

/**
 * Compute adaptive physical layer spacing so even heavily stacked folds stay
 * realistically paper-thin without drifting apart into floating slices.
 */
export function computeLayerThick(faces, thicknessMul = 1.0) {
  const mul = Number.isFinite(thicknessMul) && thicknessMul > 0 ? thicknessMul : 1.0;
  if (!faces || faces.length <= 1) return 0.0014 * mul;
  let minL = Infinity, maxL = -Infinity;
  for (let i = 0; i < faces.length; i++) {
    const l = faces[i].layer || 0;
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
  }
  const span = Math.max(1, maxL - minL);
  const totalThick = Math.min(0.048, 0.0024 * Math.pow(span, 0.76) * mul);
  const minT = Math.min(0.0011, 0.0011 * mul);
  const maxT = Math.max(0.0026, 0.0026 * mul);
  return Math.max(Math.max(0.0009, minT), Math.min(Math.min(0.0036, maxT), totalThick / span));
}

/**
 * The directions across a convex polygon's sides, each with the stretch the polygon itself covers along
 * it. The longest sides come first: across them two narrow strips of a bend part company at once.
 */
function sidesAcross(pts) {
  const sides = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ex = b.x - a.x, ey = b.y - a.y, len = Math.hypot(ex, ey);
    if (len < 1e-4) continue;
    const side = { len, nx: -ey / len, ny: ex / len, min: Infinity, max: -Infinity };
    for (const p of pts) {
      const d = p.x * side.nx + p.y * side.ny;
      if (d < side.min) side.min = d;
      if (d > side.max) side.max = d;
    }
    sides.push(side);
  }
  return sides.sort((a, b) => b.len - a.len);
}

/**
 * How far every item reaches on screen, eight numbers each: from left to right, from top to bottom and along
 * both diagonals (those tell apart slanting sheets whose boxes overlap).
 */
function screenSpans(items) {
  const spans = new Float64Array(items.length * 8);
  items.forEach((it, i) => {
    let downMin = Infinity, downMax = -Infinity, upMin = Infinity, upMax = -Infinity;
    for (const p of it.scrPts) {
      const down = p.x + p.y, up = p.x - p.y;
      if (down < downMin) downMin = down;
      if (down > downMax) downMax = down;
      if (up < upMin) upMin = up;
      if (up > upMax) upMax = up;
    }
    const rim = it.shell ? 0.8 : 0; // (the seams of round paper are drawn that much wider)
    spans.set([it.minX + 0.3 - rim, it.maxX + rim, it.minY + 0.3 - rim, it.maxY + rim, downMin - rim, downMax + rim, upMin - rim, upMax + rim], i * 8);
  });
  return spans;
}

/**
 * Exact 2D interior overlap test of two sheets on screen (Separating Axis Theorem).
 * Uses a tiny negative epsilon (-0.35px) so polygons merely sharing a crease edge
 * do NOT create false DAG ordering cycles.
 */
export function sheetsOverlap2D(A, B) {
  if (A.scrPts.length < 3 || B.scrPts.length < 3) return false;
  const a = A.outline ||= outlineOf(A.scrPts), b = B.outline ||= outlineOf(B.scrPts);
  return !apartAcross(a.sides, b.corners) && !apartAcross(b.sides, a.corners);
}

/** A polygon as plain rows of numbers, which is what thousands of comparisons per picture ask for: x, y, … and nx, ny, min, max, … */
function outlineOf(pts) {
  const sides = sidesAcross(pts), corners = new Float64Array(pts.length * 2), across = new Float64Array(sides.length * 4);
  pts.forEach((p, i) => { corners[2 * i] = p.x; corners[2 * i + 1] = p.y; });
  sides.forEach((s, i) => { across[4 * i] = s.nx; across[4 * i + 1] = s.ny; across[4 * i + 2] = s.min; across[4 * i + 3] = s.max; });
  return { corners, sides: across };
}

function apartAcross(sides, corners) {
  const eps = 0.35;
  for (let s = 0; s < sides.length; s += 4) {
    const nx = sides[s], ny = sides[s + 1];
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < corners.length; k += 2) {
      const d = corners[k] * nx + corners[k + 1] * ny;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    if (sides[s + 3] <= lo + eps || hi <= sides[s + 2] + eps) return true;
  }
  return false;
}

/**
 * Which of the sheets, painted one after the other, end up hidden altogether behind a single later one? Those need
 * no more than their plain colour (`isHidden`): at most the very rim of it is seen. (The strips of a bend are sealed
 * with a wider line, so there it may be a little more.)
 */
export function markHiddenSheets(seq) {
  const sheets = seq.filter(it => !it.isSpine && !it.isShadowMarker);
  sheets.forEach((p, i) => {
    const slack = p.isBendStrip ? 0.6 : 0.3;
    p.isHidden = false;
    for (let j = sheets.length - 1; j > i && !p.isHidden; j--) {
      const q = sheets[j];
      if (q.minX > p.minX + slack || q.maxX < p.maxX - slack || q.minY > p.minY + slack || q.maxY < p.maxY - slack) continue;
      p.isHidden = liesWithin((p.outline ||= outlineOf(p.scrPts)).corners, (q.outline ||= outlineOf(q.scrPts)).sides, slack);
    }
  });
}

/** Do all these corners lie inside the polygon with these sides, or no more than `slack` beside it? */
function liesWithin(corners, sides, slack) {
  for (let s = 0; s < sides.length; s += 4) {
    const nx = sides[s], ny = sides[s + 1], min = sides[s + 2] - slack, max = sides[s + 3] + slack;
    for (let k = 0; k < corners.length; k += 2) {
      const d = corners[k] * nx + corners[k + 1] * ny;
      if (d < min || d > max) return false;
    }
  }
  return sides.length > 0;
}

/**
 * Where does a small box go that belongs to the paper but must not lie over a corner to be pinched? At `at` if
 * that is beside the paper, else below or above it; where it does not fit there, to the side of the tip in
 * its way. `gap`: so many px it keeps off the paper, fewer if there is no room for that. Returns { x, y },
 * and `isOver` if it cannot but lie on the paper.
 */
export function placeBesidePaper(sheets, { w, h }, at, { left, right, top, bottom, gap = 14 }) {
  const all = sheets.flatMap(it => it.scrPts), within = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const [x0, x1, y0, y1] = [[Math.min, 'x'], [Math.max, 'x'], [Math.min, 'y'], [Math.max, 'y']].map(([m, c]) => all.reduce((v, q) => m(v, q[c]), m === Math.min ? Infinity : -Infinity));
  const put = (x, y) => ({ x: within(x, left, right - w), y: within(y, top, bottom - h) });
  const roomTo = (q) => Math.max(x0 - q.x - w, q.x - x1, y0 - q.y - h, q.y - y1);
  const middle = (x0 + x1 - w) / 2, spots = [put(at.x, at.y), put(middle, y1 + gap), put(middle, y0 - gap - h)];
  const free = spots.find(q => roomTo(q) >= Math.min(12, gap - 10));
  if (free || !all.length) return free || spots[0];
  for (const off of [gap, gap * 0.75, gap * 0.5, gap * 0.25]) {
    for (const { y } of [spots[2], spots[1]]) {
      // How wide is the paper at that height?
      const [lo, hi] = [y - off, y + h + off];
      let from = Infinity, to = -Infinity;
      for (const { scrPts: P } of sheets) P.forEach((a, i) => {
        const b = P[(i + 1) % P.length], [k0, k1] = Math.abs(b.y - a.y) < 1e-6 ? (a.y > lo && a.y < hi ? [0, 1] : [1, 0])
          : [(lo - a.y) / (b.y - a.y), (hi - a.y) / (b.y - a.y)].sort((p, q) => p - q);
        if (Math.max(0, k0) > Math.min(1, k1)) return;
        for (const k of [Math.max(0, k0), Math.min(1, k1)]) [from, to] = [Math.min(from, a.x + (b.x - a.x) * k), Math.max(to, a.x + (b.x - a.x) * k)];
      });
      const x = [to + off, from - off - w].find(v => v >= left && v <= right - w);
      if (x !== undefined) return { x, y };
    }
  }
  return { ...spots.reduce((m, q) => (roomTo(q) > roomTo(m) ? q : m)), isOver: true };
}

/**
 * A crease is a line on paper: what of s1-s2 runs over the sheets drawn, and a little beyond. Or all along the `span`
 * that is folded, whatever part of it s1 and s2 stand for.
 */
export function lineOverSheets(s1, s2, sheets, beyond = 12, span = null) {
  const dx = s2.x - s1.x, dy = s2.y - s1.y, L = Math.hypot(dx, dy);
  let lo = 1, hi = 0;
  for (const q of span || []) {
    const k = ((q.x - s1.x) * dx + (q.y - s1.y) * dy) / (L * L || 1);
    lo = Math.min(lo, k);
    hi = Math.max(hi, k);
  }
  for (const { scrPts } of span ? [] : sheets) {
    scrPts.forEach((a, i) => {
      const b = scrPts[(i + 1) % scrPts.length], ex = b.x - a.x, ey = b.y - a.y, det = dx * ey - dy * ex;
      const across = ((a.x - s1.x) * dy - (a.y - s1.y) * dx) / det;
      if (Math.abs(det) < 1e-6 || across < 0 || across > 1) return;
      const k = ((a.x - s1.x) * ey - (a.y - s1.y) * ex) / det;
      lo = Math.min(lo, k);
      hi = Math.max(hi, k);
    });
  }
  if (hi <= lo) return [s1, s2];
  const at = (k) => ({ x: s1.x + dx * k, y: s1.y + dy * k });
  const [from, to] = [lo - beyond / L, hi + beyond / L];
  return span ? [at(from), at(to)] : [at(Math.max(0, from)), at(Math.min(1, to))];
}

// Corners of the overlap found last: x, y, x, y … (one picture asks for thousands of them, so nothing is made for each)
let clipped = new Float64Array(128), clipNext = new Float64Array(128);

/** Convex polygon clip (Sutherland–Hodgman) in screen space: leaves the overlap in `clipped` and returns how many corners it has. */
function clipCorners(subject, clip) {
  let n = subject.length;
  if (clipped.length < 4 * (n + clip.length)) [clipped, clipNext] = [new Float64Array(8 * (n + clip.length)), new Float64Array(8 * (n + clip.length))];
  for (let k = 0; k < n; k++) { clipped[2 * k] = subject[k].x; clipped[2 * k + 1] = subject[k].y; }
  // orientation of the clip polygon
  let area2 = 0;
  for (let k = 0; k < clip.length; k++) { const a = clip[k], b = clip[(k + 1) % clip.length]; area2 += a.x * b.y - b.x * a.y; }
  const sgn = area2 >= 0 ? 1 : -1;
  for (let k = 0; k < clip.length && n; k++) {
    const { x: ax, y: ay } = clip[k], b = clip[(k + 1) % clip.length], ex = b.x - ax, ey = b.y - ay;
    let m = 0, px = clipped[0], py = clipped[1], pin = sgn * (ex * (py - ay) - ey * (px - ax)) >= 0;
    const x0 = px, y0 = py, in0 = pin;
    for (let i = 1; i <= n; i++) {
      const qx = i < n ? clipped[2 * i] : x0, qy = i < n ? clipped[2 * i + 1] : y0;
      const qin = i < n ? sgn * (ex * (qy - ay) - ey * (qx - ax)) >= 0 : in0;
      if (pin) { clipNext[m++] = px; clipNext[m++] = py; }
      if (pin !== qin) {
        const dx = qx - px, dy = qy - py, den = dx * ey - dy * ex;
        if (Math.abs(den) > 1e-12) {
          const t = ((ax - px) * ey - (ay - py) * ex) / den;
          clipNext[m++] = px + dx * t; clipNext[m++] = py + dy * t;
        }
      }
      px = qx; py = qy; pin = qin;
    }
    n = m / 2;
    [clipped, clipNext] = [clipNext, clipped];
  }
  return n;
}

/** Middle of the overlap found last, `n` corners, and its size: [x, y, area]. */
function middleOfClipped(n) {
  let x = 0, y = 0, sum = 0;
  for (let k = 0; k < n; k++) {
    const i = 2 * k, j = 2 * ((k + 1) % n);
    x += clipped[i]; y += clipped[i + 1];
    sum = sum + clipped[i] * clipped[j + 1] - clipped[j] * clipped[i + 1];
  }
  return [x / n, y / n, Math.abs(sum) / 2];
}

/** The overlap of two convex polygons on screen. */
function clipConvex2D(subject, clip) {
  return Array.from({ length: clipCorners(subject, clip) }, (_, k) => ({ x: clipped[2 * k], y: clipped[2 * k + 1] }));
}

/** Sheets that wait for each other all the way round and for nobody else: one such ring among those not yet `done`. */
export function firstRing(nodes, next, done) {
  const seen = new Map(), low = new Map(), open = [], isOpen = new Set();
  let ring = [], count = 0;
  for (const start of nodes) {
    if (done[start] || seen.has(start)) continue;
    const path = [[start, 0]];
    while (path.length) {
      const top = path[path.length - 1], v = top[0];
      if (top[1] === 0) { seen.set(v, count); low.set(v, count++); open.push(v); isOpen.add(v); }
      const nb = next[v];
      let deeper = false;
      while (top[1] < nb.length) {
        const w = nb[top[1]++];
        if (done[w]) continue;
        if (!seen.has(w)) { path.push([w, 0]); deeper = true; break; }
        if (isOpen.has(w)) low.set(v, Math.min(low.get(v), seen.get(w)));
      }
      if (deeper) continue;
      path.pop();
      if (path.length) { const up = path[path.length - 1][0]; low.set(up, Math.min(low.get(up), low.get(v))); }
      if (low.get(v) === seen.get(v)) {
        // (the group closed last is the one nothing else comes before)
        ring = open.splice(open.indexOf(v));
        for (const w of ring) isOpen.delete(w);
      }
    }
  }
  return ring;
}

/** Two pieces of round paper that can be painted as one sheet, with one shadow. */
const isOneSheet = (a, b) => Math.round(a.layerKey * 10) === Math.round(b.layerKey * 10) && a.frontFacing === b.frontFacing && a.isInner === b.isInner;

/**
 * Topological plane-aware painter's sort (back-to-front).
 * Uses exact 2D SAT overlap filtering + parallel-layer priority + camera-space plane tests.
 */
function sortFacesBackToFront(items, view = null) {
  const n = items.length;
  if (n <= 1) return items;

  // Initial sort by average camera Z descending (farthest first), tie-breaking by layerKey
  items.sort((a, b) => {
    const dz = b.avgZ - a.avgZ;
    if (Math.abs(dz) > 0.008) return dz;
    return a.layerKey - b.layerKey;
  });

  // Beyond this, fall back to stacking order: for flat-folded paper the layer index alone
  // is the correct back-to-front order (far better than average depth, which flips stacked
  // layers as the view turns).
  if (n > 6000) {
    return items.slice().sort((a, b) => (a.layerKey - b.layerKey) || (b.avgZ - a.avgZ));
  }

  const adj = Array.from({ length: n }, () => []);
  const indeg = new Int32Array(n);

  // Ridges and paper edges must never decide the order of the sheets: they are slotted in afterwards
  const ridgeEdges = [];
  const before = (a, b) => {
    if (items[a].isSpine || items[b].isSpine) { ridgeEdges.push([a, b]); return; }
    adj[a].push(b);
    indeg[b]++;
  };

  const planeSide = (pts, o, n) => {
    let over = false, under = false;
    for (const p of pts) {
      const d = (p.x - o.x) * n.x + (p.y - o.y) * n.y + (p.z - o.z) * n.z;
      if (d > 3.5e-4) over = true;
      else if (d < -3.5e-4) under = true;
      if (over && under) return 2; // straddling
    }
    return over ? 1 : under ? -1 : 0; // strictly in front (camera side), strictly behind, coplanar
  };

  // Where a bend turns away from the eye the next strip lies before or behind the last, even if both are mere lines there
  items.forEach((it, i) => {
    const last = it.bendsFrom;
    if (!last || last.frontFacing === it.frontFacing || it.foldPts.filter(p => last.foldPts.some(q => dist(p, q) < 1e-6)).length < 2) return;
    const side = planeSide(it.foldPts, last.foldPts[0], last.foldNormal);
    if (side === 1) before(items.indexOf(last), i);
    if (side === -1) before(i, items.indexOf(last));
  });

  const stackTol = Math.max(0.022, view?.stackTol || 0.022);
  const mainSide = (pts, planeOrig, planeN) => {
    let over = 0, under = 0;
    for (const p of pts) {
      const d = dot(sub(p, planeOrig), planeN);
      over = Math.max(over, d);
      under = Math.max(under, -d);
    }
    return Math.min(over, under) < stackTol && Math.min(over, under) < 0.25 * Math.max(over, under) ? (over > under ? 1 : -1) : 0;
  };

  // Plane clusters: faces lying in (almost) the same plane — e.g. every layer of a flat-folded
  // model — are ordered purely by layer, exactly what the pairwise rule below would decide for
  // each overlapping pair. Chaining them by layer replaces O(n²) overlap tests with O(n).
  const clusterTol = Math.max(0.012, stackTol * 0.72);
  const clusterOf = new Int32Array(n).fill(-1);
  const clusters = [];
  for (let i = 0; i < n; i++) {
    const it = items[i];
    if (it.isSpine) continue;
    let nrm = it.worldNormal;
    if (nrm.z < -1e-9 || (Math.abs(nrm.z) <= 1e-9 && (nrm.y < 0 || (nrm.y === 0 && nrm.x < 0)))) nrm = scale(nrm, -1);
    // (what has been cut off comes off as a whole)
    const c = it.planeCenter || polyCentroid(it.worldPts), isScrap = it.origFace?.scrap !== undefined;
    let found = -1;
    for (let k = 0; k < clusters.length; k++) {
      const cl = clusters[k];
      if (dot(cl.n, nrm) > 0.996 && Math.abs(dot(cl.n, sub(c, cl.c))) < clusterTol && cl.isScrap === isScrap) { found = k; break; }
    }
    if (found === -1) { clusters.push({ n: nrm, c, members: [], isScrap }); found = clusters.length - 1; }
    clusterOf[i] = found;
    clusters[found].members.push(i);
  }

  // A chain also orders sheets that do not overlap, which can contradict what lies between them in a
  // model standing up in 3D: only very thick flat stacks are worth that
  const chained = (k) => clusters.length === 1 || clusters[k].members.length > 260;

  const softEdges = [], unmet = [];
  const processPair = (i, j) => {
    if (clusterOf[i] >= 0 && clusterOf[i] === clusterOf[j] && chained(clusterOf[i])) return; // handled by the layer chain
    const A = items[i];
    const B = items[j];
    // One half of blown-up paper: what is seen from inside lies behind the rest, and then it goes sheet by sheet
    if (A.shell && A.shell === B.shell && (A.isInner !== B.isInner || Math.abs(A.layerKey - B.layerKey) > 1e-3)) {
      if (A.isInner === B.isInner ? A.layerKey < B.layerKey : A.isInner) before(i, j); else before(j, i);
      return;
    }
    // Exact 2D convex polygon interior overlap test (eliminates diagonal & edge-sharing false cycles!)
    if (!sheetsOverlap2D(A, B)) {
      return;
    }

    // Same-plane / parallel-stack ordering for spines, edge slabs, and sheets:
    // use each item's host plane normal (never the curved strip's radial normal) and
    // order strictly by monotonic orderKey so cycles can NEVER form in a stack.
    if (A.isSpine || B.isSpine) {
      const nA = A.hostCamNormal || A.camNormal;
      const nB = B.hostCamNormal || B.camNormal;
      if (Math.abs(dot(nA, nB)) > 0.99999) {
        const planeDist = Math.abs(dot(sub(A.camCenter, B.camCenter), nB));
        if (planeDist < stackTol) {
          const kA = A.orderKey ?? A.layerKey;
          const kB = B.orderKey ?? B.layerKey;
          if (Math.abs(kA - kB) > 1e-4) {
            if (kA < kB) { before(i, j); }
            else { before(j, i); }
          }
          return;
        }
      }
      // Different tilted planes: fall through to standard plane/depth test below
    }

    // Two sheets: ordered by where the folded paper really is, without the spacing layers are drawn
    // apart with (it makes hinged sheets dip through each other). Sheets in contact go by layer.
    const sheets = !A.isSpine && !B.isSpine;
    let apart = false;
    if (sheets) {
      const gap = Math.abs(dot(sub(A.foldPts[0], B.foldPts[0]), B.foldNormal));
      const touching = Math.abs(dot(A.foldNormal, B.foldNormal)) > 0.99999 && gap < 1e-3;
      // +1: B lies in front of A (toward the camera), -1: behind it, 2: on both sides
      const byA = touching ? 0 : planeSide(B.foldPts, A.foldPts[0], A.foldNormal);
      const byB = touching ? 0 : -planeSide(A.foldPts, B.foldPts[0], B.foldNormal);
      if (byA === 0 && byB === 0) {
        if (A.layerKey < B.layerKey) before(i, j);
        else if (B.layerKey < A.layerKey) before(j, i);
        return;
      }
      // (+1 against -1: an open V whose two sides only overlap by the spacing at the ridge)
      apart = byA * byB === -1;
      if (!apart) {
        const order = Math.abs(byA) === 1 ? byA : Math.abs(byB) === 1 ? byB : 0;
        if (order > 0) { before(i, j); return; }
        if (order < 0) { before(j, i); return; }
      }
    }

    // Fast depth interval separation (cam Z: larger = farther)
    if (!apart && A.minZ > B.maxZ + 1e-4) {
      before(i, j); return;
    }
    if (!apart && B.minZ > A.maxZ + 1e-4) {
      before(j, i); return;
    }

    if (sheets) {
      // Sheets that nick each other a little: the side nearly all of a sheet is on decides
      const lean = mainSide(A.foldPts, B.foldPts[0], B.foldNormal) - mainSide(B.foldPts, A.foldPts[0], A.foldNormal);
      if (lean < 0) { before(i, j); return; }
      if (lean > 0) { before(j, i); return; }
    } else {
      // Plane test in camera space
      const aVsB = planeSide(A.camPts, B.camCenter, B.camNormal);
      if (aVsB === -1) { before(i, j); return; }
      if (aVsB === 1) { before(j, i); return; }

      const bVsA = planeSide(B.camPts, A.camCenter, A.camNormal);
      if (bVsA === 1) { before(i, j); return; }
      if (bVsA === -1) { before(j, i); return; }

      // Coplanar fallback -> sort by signed layerKey
      if (aVsB === 0 || bVsA === 0) {
        if (A.layerKey < B.layerKey) { before(i, j); }
        else if (B.layerKey < A.layerKey) { before(j, i); }
        return;
      }
    }

    // Both straddle each other's plane (they cross, or are skewed): decide by actual depth
    // along the view ray through the middle of their on-screen overlap.
    if (view) {
      const corners = clipCorners(A.scrPts, B.scrPts);
      if (corners >= 3) {
        const [cx, cy] = middleOfClipped(corners);
        const fpx = (Math.min(view.width, view.height) * 0.5) / Math.tan((38 * Math.PI) / 360);
        const d = { x: (cx - view.width * 0.5) / fpx, y: (view.height * 0.5 - cy) / fpx, z: 1 };
        const depthOn = (it) => {
          const den = dot(d, it.camNormal);
          if (Math.abs(den) < 1e-9) return null;
          return dot(it.camCenter, it.camNormal) / den; // camera-space z of the plane hit
        };
        const za = depthOn(A), zb = depthOn(B);
        if (za !== null && zb !== null && Math.abs(za - zb) > 1e-5) {
          // Soft: only applied later if it does not contradict the exact constraints
          if (za > zb) softEdges.push([i, j, apart]); // A farther -> draw A first
          else softEdges.push([j, i, apart]);
        }
      }
    }
  };

  for (let k = 0; k < clusters.length; k++) {
    const cl = clusters[k];
    if (cl.members.length < 2 || !chained(k)) continue;
    const m = cl.members.slice().sort((a, b) => (items[a].layerKey - items[b].layerKey) || (a - b));
    // One chain in layer order (faces within one layer never overlap, so any order among them is fine)
    for (let k = 1; k < m.length; k++) {
      adj[m[k - 1]].push(m[k]);
      indeg[m[k]]++;
    }
  }

  // Broad phase: uniform screen grid so only faces that can actually overlap are compared
  // (keeps the exact depth ordering affordable for many-step models with 1000+ faces).
  let gMinX = Infinity, gMinY = Infinity, areaSum = 0;
  for (const it of items) {
    if (it.minX < gMinX) gMinX = it.minX;
    if (it.minY < gMinY) gMinY = it.minY;
    areaSum += Math.max(1, (it.maxX - it.minX) * (it.maxY - it.minY));
  }
  const cell = Math.max(24, Math.min(320, Math.sqrt(areaSum / n) * 1.5));
  const spans = screenSpans(items);
  const farApart = (i, j) => {
    for (let a = i * 8, b = j * 8, end = a + 8; a < end; a += 2, b += 2) {
      if (spans[a + 1] <= spans[b] || spans[b + 1] <= spans[a]) return true;
    }
    return false;
  };
  const grid = new Map();
  const stamp = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const cx0 = Math.floor((it.minX - gMinX) / cell), cx1 = Math.floor((it.maxX - gMinX) / cell);
    const cy0 = Math.floor((it.minY - gMinY) / cell), cy1 = Math.floor((it.maxY - gMinY) / cell);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = cx * 100003 + cy;
        let bucket = grid.get(key);
        if (!bucket) { bucket = []; grid.set(key, bucket); }
        for (let b = 0; b < bucket.length; b++) {
          const j = bucket[b];
          if (stamp[j] === i) continue;
          stamp[j] = i;
          if (!farApart(j, i)) processPair(j, i);
        }
        bucket.push(i);
      }
    }
  }

  // Soft depth hints: add each one only if the reverse order is not already implied
  // (no path back), so they can never create a cycle with the exact constraints.
  if (softEdges.length) {
    const seen = new Int32Array(n).fill(-1);
    const stack = [];
    const reaches = (from, to, stampId) => {
      stack.length = 0;
      stack.push(from);
      seen[from] = stampId;
      while (stack.length) {
        const v = stack.pop();
        if (v === to) return true;
        const nb = adj[v];
        for (let k = 0; k < nb.length; k++) {
          const w = nb[k];
          if (seen[w] !== stampId) { seen[w] = stampId; stack.push(w); }
        }
      }
      return false;
    };
    const limit = Math.min(softEdges.length, 600);
    for (let e = 0; e < limit; e++) {
      const [a, b, onlySpacing] = softEdges[e];
      if (items[a].isSpine || items[b].isSpine || !reaches(b, a, e)) before(a, b);
      else if (!onlySpacing) unmet.push([a, b]);
    }
  }

  const overlaps = new Map();
  const overlapOf = (a, b) => {
    const key = a * n + b;
    let size = overlaps.get(key);
    if (size === undefined) {
      const corners = clipCorners(items[a].scrPts, items[b].scrPts);
      overlaps.set(key, size = corners < 3 ? 0 : middleOfClipped(corners)[2]);
    }
    return size;
  };

  // Kahn's topological sort: among ready nodes (indeg === 0), prefer lowest layerKey
  // so coplanar stacked paper layers stay contiguous for unified flap shadows,
  // while preserving avgZ descending order within the same layer. (Binary heap.)
  // (The pieces of a cut sheet come one after the other: only so are they filled as one.)
  const firstOf = new Map();
  items.forEach(({ sheetBox }, i) => { if (sheetBox && !firstOf.has(sheetBox)) firstOf.set(sheetBox, i); });
  const turnOf = items.map(({ sheetBox }, i) => (sheetBox ? firstOf.get(sheetBox) : i));
  const lower = (a, b) => {
    const la = items[a].layerKey, lb = items[b].layerKey;
    if (Math.abs(la - lb) > 0.05) return la < lb;
    return (turnOf[a] - turnOf[b] || a - b) < 0;
  };
  const topoSort = (nodes) => {
    const heap = [];
    const push = (v) => {
      heap.push(v);
      let k = heap.length - 1;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (!lower(heap[k], heap[p])) break;
        [heap[k], heap[p]] = [heap[p], heap[k]];
        k = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1, r = l + 1;
          let m = k;
          if (l < heap.length && lower(heap[l], heap[m])) m = l;
          if (r < heap.length && lower(heap[r], heap[m])) m = r;
          if (m === k) break;
          [heap[k], heap[m]] = [heap[m], heap[k]];
          k = m;
        }
      }
      return top;
    };
    const visited = new Uint8Array(n);
    for (const v of nodes) if (indeg[v] === 0) push(v);
    const order = [];
    while (order.length < nodes.length) {
      let pick = -1;
      while (heap.length > 0) {
        const c = pop();
        if (!visited[c]) { pick = c; break; }
      }
      if (pick === -1) {
        // A ring: go on with the one that has the least of itself under others still to come
        const ring = firstRing(nodes, adj, visited), under = new Map(ring.map(v => [v, 0]));
        for (const v of ring) for (const nb of adj[v]) if (under.has(nb)) under.set(nb, under.get(nb) + 0.01 + overlapOf(v, nb));
        let least = Infinity;
        for (const [v, size] of under) if (size < least) { least = size; pick = v; }
      }
      visited[pick] = 1;
      order.push(pick);
      for (const nb of adj[pick]) {
        indeg[nb]--;
        if (indeg[nb] === 0 && !visited[nb]) push(nb);
      }
    }
    return order;
  };

  /** With all the pieces of a cut sheet right after one another, though something lies beneath a few of them only. null: the sheets lie through each other. */
  const sheetBySheet = (nodes) => {
    const turn = turnOf.slice();
    for (let round = 0; round < 2; round++) {
      const its = new Map(), waits = new Map(), order = [], isDone = new Uint8Array(n);
      for (const v of nodes) its.set(turn[v], [...(its.get(turn[v]) || []), v]);
      const comesAfter = (v, meet) => { for (const b of adj[v]) if (turn[b] !== turn[v]) meet(turn[b]); };
      for (const v of nodes) comesAfter(v, t => waits.set(t, (waits.get(t) || 0) + 1));
      for (const ready = [...its.keys()].filter(t => !waits.get(t)); ready.length;) {
        const [next] = ready.splice(ready.reduce((best, t, k) => (lower(t, ready[best]) ? k : best), 0), 1);
        for (const v of its.get(next)) {
          order.push(v);
          isDone[v] = 1;
          comesAfter(v, (t) => { waits.set(t, waits.get(t) - 1); if (!waits.get(t)) ready.push(t); });
        }
      }
      if (order.length === nodes.length) return order;
      // (those that do lie through each other go piece by piece)
      for (const v of nodes) if (!isDone[v]) turn[v] = v;
    }
    return null;
  };

  const sheets = [], ridges = [];
  for (let i = 0; i < n; i++) (items[i].isSpine ? ridges : sheets).push(i);
  const sheetOrder = (firstOf.size && sheetBySheet(sheets)) || topoSort(sheets);
  const place = new Int32Array(n);
  sheetOrder.forEach((v, k) => { place[v] = k; });
  for (const a of sheets) for (const b of adj[a]) if (place[a] > place[b]) unmet.push([a, b]);
  const patches = view && unmet.length ? repaintPatches(items, sheetOrder, unmet, view) : [];
  if (ridges.length === 0) return Object.assign(sheetOrder.map(i => items[i]), { patches });

  // Every ridge goes right on top of the last sheet it lies on, but behind the first sheet that hides it
  const after = new Int32Array(n).fill(-1), until = new Int32Array(n).fill(sheets.length);
  for (const [a, b] of ridgeEdges) {
    if (items[a].isSpine && items[b].isSpine) { adj[a].push(b); indeg[b]++; }
    else if (items[a].isSpine) until[a] = Math.min(until[a], place[b]);
    else after[b] = Math.max(after[b], place[a]);
  }
  const slots = Array.from({ length: sheets.length + 1 }, () => []);
  const isBetweenPieces = (k) => {
    if (k < 0 || k + 1 >= sheets.length) return false;
    const a = items[sheetOrder[k]], b = items[sheetOrder[k + 1]];
    return a.origFace?.ups ? isOneSheet(a, b) : !!a.sheetBox && a.sheetBox === b.sheetBox;
  };
  for (const r of topoSort(ridges)) {
    const at = after[r] < 0 && until[r] < sheets.length ? until[r] - 1 : Math.min(after[r], until[r] - 1);
    // (where a sheet comes in pieces, no ridge comes between two of them: one would cast its shadow on the other)
    let k = at;
    while (k + 1 < until[r] && isBetweenPieces(k)) k++;
    if (isBetweenPieces(k)) for (k = at; k > after[r] && isBetweenPieces(k);) k--;
    slots[(isBetweenPieces(k) ? at : k) + 1].push(items[r]);
  }
  const result = [...slots[0]];
  sheetOrder.forEach((v, k) => { result.push(items[v], ...slots[k + 1]); });
  return Object.assign(result, { patches });
}

/**
 * Sheets can cover each other all the way round (the pleats of a twist): then no single order is right.
 * Each overlap painted the wrong way is returned as a small region with the sheets in it, back to front.
 */
function repaintPatches(items, sheets, unmet, view) {
  const area = (pts) => Math.abs(pts.reduce((sum, a, k) => { const b = pts[(k + 1) % pts.length]; return sum + a.x * b.y - b.x * a.y; }, 0)) / 2;
  const focal = (Math.min(view.width, view.height) * 0.5) / Math.tan((38 * Math.PI) / 360);
  const depth = (it, x, y) => {
    const den = it.foldNormal.x * ((x - view.width * 0.5) / focal) + it.foldNormal.y * ((view.height * 0.5 - y) / focal) + it.foldNormal.z;
    return Math.abs(den) < 1e-9 ? it.camCenter.z : dot(it.foldNormal, it.foldPts[0]) / den;
  };
  const covers = (pts, part) => {
    const turn = pts.reduce((sum, a, k) => { const b = pts[(k + 1) % pts.length]; return sum + a.x * b.y - b.x * a.y; }, 0) < 0 ? -1 : 1;
    return part.every(c => pts.every((a, k) => {
      const b = pts[(k + 1) % pts.length];
      return turn * ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) >= -0.4 * Math.hypot(b.x - a.x, b.y - a.y);
    }));
  };
  const showing = (list) => list.filter((p, k) => !list.slice(k + 1).some(q => covers(q.it.scrPts, p.part)));
  const patches = [], spots = [];
  for (const [a, b] of unmet) {
    const region = clipConvex2D(items[a].scrPts, items[b].scrPts), size = region.length < 3 ? 0 : area(region);
    if (size >= 4) spots.push({ region, size });
  }
  for (const { region } of spots.sort((a, b) => b.size - a.size).slice(0, 40)) {
    const left0 = Math.min(...region.map(c => c.x)), right0 = Math.max(...region.map(c => c.x));
    const top0 = Math.min(...region.map(c => c.y)), bottom0 = Math.max(...region.map(c => c.y));
    const inside = [];
    for (const k of sheets) {
      const it = items[k];
      if (it.maxX < left0 || it.minX > right0 || it.maxY < top0 || it.minY > bottom0) continue;
      const part = clipConvex2D(region, it.scrPts);
      if (part.length >= 3 && area(part) > 0.5) inside.push({ it, part, hides: [], hidden: 0 });
    }
    if (inside.length > 60) continue;
    // Nearest last, judged where the two sheets meet inside the region
    const nearer = (p, q) => {
      const corners = clipCorners(p.part, q.part);
      if (corners < 3) return 0;
      const [x, y, size] = middleOfClipped(corners);
      if (size < 0.5) return 0;
      const gap = depth(q.it, x, y) - depth(p.it, x, y);
      return Math.abs(gap) > 3.5e-4 ? gap : p.it.layerKey - q.it.layerKey;
    };
    inside.forEach((p, k) => {
      for (const q of inside.slice(k + 1)) {
        const by = nearer(p, q), [near, far] = by > 0 ? [p, q] : [q, p];
        if (by === 0) continue;
        far.hides.push(near); // (no longer hidden by this one: `near` can come next)
        near.hidden++;
      }
    });
    const order = [], left = inside.slice();
    while (left.length) {
      const [next] = left.splice(Math.max(0, left.findIndex(p => p.hidden === 0)), 1);
      for (const p of next.hides) p.hidden--;
      order.push(next);
    }
    // Only what shows gets repainted, and only if it did not show already
    const right = showing(order), painted = showing(inside);
    if (right.length === painted.length && right.every((p, k) => p === painted[k])) continue;
    patches.push({ region, items: right.map(p => p.it) });
  }
  return patches;
}

let softCanvas = null;

/**
 * Fills outlines (one shape where they overlap) with an edge blurred by `sigma` canvas pixels. The blur is
 * made small and enlarged, which takes a fraction of the time, and is a shadow's, which every browser has.
 */
function fillSoftly(ctx, outlines, sigma, color, alpha) {
  if (!softCanvas && typeof document === 'undefined') return;
  softCanvas ||= document.createElement('canvas');
  const { width: cw, height: ch } = ctx.canvas, m = ctx.getTransform(), edge = sigma * 3 + 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pts of outlines) {
    for (const p of pts) {
      x0 = Math.min(x0, p.x * m.a + m.e); x1 = Math.max(x1, p.x * m.a + m.e);
      y0 = Math.min(y0, p.y * m.d + m.f); y1 = Math.max(y1, p.y * m.d + m.f);
    }
  }
  const small = Math.max(1, Math.min(4, Math.floor(sigma / 1.5)));
  x0 = Math.floor(Math.max(0, x0 - edge) / small) * small; y0 = Math.floor(Math.max(0, y0 - edge) / small) * small;
  const w = Math.ceil((Math.min(cw, x1 + edge) - x0) / small), h = Math.ceil((Math.min(ch, y1 + edge) - y0) / small);
  if (!(w > 0 && h > 0)) return;
  if (softCanvas.width < w + 2) softCanvas.width = w + 2;
  if (softCanvas.height < h + 2) softCanvas.height = h + 2;
  const g = softCanvas.getContext('2d'), away = 4 * (w + cw);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w + 2, h + 2);
  g.shadowColor = color;
  g.shadowBlur = (2 * sigma) / small;
  g.shadowOffsetX = away; // the shapes themselves lie outside the picture
  g.setTransform(m.a / small, 0, 0, m.d / small, (m.e - x0) / small - away, (m.f - y0) / small);
  g.beginPath();
  for (const pts of outlines) { // (left open: filling closes them, and closing hundreds of them takes long)
    g.moveTo(pts[0].x, pts[0].y);
    for (let k = 1; k < pts.length; k++) g.lineTo(pts[k].x, pts[k].y);
  }
  g.fill('nonzero');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(softCanvas, 0, 0, w, h, x0, y0, w * small, h * small);
  ctx.restore();
}

/** Where the desk lies: just under the lowest point of the paper, as seen from the viewer's side. */
function deskLevel(cam, faces) {
  const side = cam.eye.z >= cam.target.z ? 1 : -1;
  let floor = Infinity;
  for (const f of faces) for (const p of f.pts) floor = Math.min(floor, (p.z || 0) * side);
  return { side, floor, deskZ: (floor - 0.012) * side };
}

/** Desk mat under the sheet. */
function drawDeskMat(ctx, width, height, cam, { deskZ }, { half = 1.6, at = null }, alpha, isDark) {
  const toScr = (x, y) => {
    const c = worldToCamera(v3(x, y, deskZ), cam);
    return c.z > 0.1 ? projectPoint(c, width, height) : null;
  };
  const roundedRect = (hx, hy, r) => {
    const pts = [];
    for (const [cx, cy, a0] of [[hx - r, hy - r, 0], [r - hx, hy - r, 1], [r - hx, r - hy, 2], [hx - r, r - hy, 3]]) {
      for (let i = 0; i <= 6; i++) {
        const a = (a0 + i / 6) * Math.PI * 0.5;
        // The mat stays put in front of the viewer while the sheet is turned on it
        const m = turnFlat({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }, -cam.spin);
        const q = toScr(m.x + (at?.x || 0), m.y + (at?.y || 0));
        if (!q) return null;
        pts.push(q);
      }
    }
    return pts;
  };
  const trace = (pts) => {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
    ctx.closePath();
  };

  ctx.save();
  ctx.globalAlpha = alpha;
  const mat = roundedRect(half * 1.12, half, 0.12);
  if (mat) {
    const down = 12 / (Math.abs(ctx.getTransform().d) || 1);
    fillSoftly(ctx, [mat.map(p => ({ x: p.x, y: p.y + down }))], 13, isDark ? '#000000' : '#5a4228', isDark ? 0.5 : 0.22);
    ctx.beginPath();
    trace(mat);
    ctx.fillStyle = isDark ? '#2f2c35' : '#e6dac7';
    ctx.fill();
    const seam = roundedRect(half * 1.12 - 0.05, half - 0.05, 0.085);
    if (seam) {
      ctx.beginPath();
      trace(seam);
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(120, 90, 55, 0.26)';
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

/** Contact shadow on the desk: tight where the paper touches it, wider and softer as it is lifted. */
function drawDeskShadow(ctx, width, height, cam, faces, { side, floor, deskZ }, alpha, isDark) {
  for (const [reach, blur, tone] of [[0.16, 3, isDark ? 0.42 : 0.2], [0.42, 13, isDark ? 0.34 : 0.15]]) {
    const cast = turnFlat({ x: reach * 0.7 * side, y: -reach }, -cam.spin), outlines = [];
    for (const f of faces) {
      const pts = [];
      for (const p of f.pts) {
        const d = 0.05 + Math.max(0, (p.z || 0) * side - floor), c = worldToCamera(v3(p.x + d * cast.x, p.y + d * cast.y, deskZ), cam);
        if (c.z <= 0.1) { pts.length = 0; break; }
        pts.push(projectPoint(c, width, height));
      }
      addOutline(outlines, pts);
    }
    fillSoftly(ctx, outlines, blur, isDark ? '#000000' : '#422c16', alpha * tone);
  }
}

/** Outlines all run the same way round, so that filling them together leaves no holes. */
function addOutline(outlines, pts) {
  if (pts.length < 3) return;
  let area2 = 0;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(area2) >= 1) outlines.push(area2 < 0 ? pts.reverse() : pts);
}

/**
 * A simple hand drawn with its index fingertip at (x, y). `pinch` brings the thumb up to
 * the fingertip as if holding paper; `press` (0..1) shows contact pressure.
 */
function drawHandGlyph(ctx, x, y, { alpha = 1, scale = 1, pinch = false, press = 0 } = {}) {
  if (alpha <= 0.01) return;
  const bones = [
    [0, 7, 1, 36, 6.2],
    [12.5, 27, 12.5, 40, 5.8],
    [23.5, 30, 23, 42, 5.5],
    [33, 34, 32, 44, 4.9],
    pinch ? [-7, 13, -6, 40, 5.4] : [-15, 31, -3, 46, 5.4],
  ];
  const strokeBones = (extra) => {
    for (const [x1, y1, x2, y2, r] of bones) {
      ctx.beginPath();
      ctx.lineWidth = r * 2 + extra;
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.lineWidth = 22 + extra;
    ctx.moveTo(6, 49);
    ctx.lineTo(25, 49);
    ctx.stroke();
  };
  ctx.save();
  ctx.globalAlpha *= alpha;
  if (press > 0.01) {
    ctx.beginPath();
    ctx.arc(x, y, 8 + press * 9, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.42 * press).toFixed(3)})`;
    ctx.fill();
  }
  ctx.translate(x, y - 2);
  ctx.rotate(-0.38);
  ctx.scale(scale * (1 - press * 0.05), scale * (1 - press * 0.05));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Outline first, fill on top: overlapping fingers merge into one clean silhouette
  ctx.shadowColor = 'rgba(30, 18, 8, 0.28)';
  ctx.shadowBlur = 9;
  ctx.shadowOffsetY = 4;
  ctx.strokeStyle = '#3b2f28';
  strokeBones(3.4);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#fffaf3';
  strokeBones(0);
  ctx.strokeStyle = 'rgba(59, 47, 40, 0.42)';
  ctx.lineWidth = 1.2;
  for (const lx of [6.4, 18, 28.4]) {
    ctx.beginPath();
    ctx.moveTo(lx, 31);
    ctx.lineTo(lx, 42);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHintPill(ctx, width, text, x, y, isDark) {
  ctx.font = '650 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const bw = ctx.measureText(text).width + 20, bh = 26;
  const bx = Math.min(width - bw - 10, Math.max(10, x - bw * 0.5));
  const by = Math.max(54, y);
  ctx.fillStyle = isDark ? 'rgba(250,250,249,0.94)' : 'rgba(28,25,23,0.9)';
  roundRect(ctx, bx, by, bw, bh, 13);
  ctx.fill();
  ctx.fillStyle = isDark ? '#1c1917' : '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 10, by + bh * 0.5 + 0.5);
}

/** First-use demo: a hand folds a corner over, then an edge, on the user's own sheet. */
function drawHandCoachOverlay(ctx, width, height, cam, coach, isDark) {
  const { phase = 0, labels = [], halfW = 1, halfH = 1, rotationDeg = 0, paperColor = '#f7f1e3' } = coach;
  const act = phase < 0.5 ? 0 : 1;
  const t = (phase % 0.5) * 2;
  const alpha = Math.min(1, t / 0.08) * Math.min(1, Math.max(0, (1 - t) / 0.12));
  if (alpha <= 0.02) return;
  const k = Math.max(0, Math.min(1, (t - 0.14) / 0.5));
  const ease = k * k * (3 - 2 * k);
  // Right-hand corner to the middle, then the right edge to the middle line
  const S = act === 0 ? [halfW, -halfH] : [halfW, 0];
  const T = act === 0 ? [halfW * 0.12, -halfH * 0.12] : [0, 0];
  const P = [S[0] + (T[0] - S[0]) * ease, S[1] + (T[1] - S[1]) * ease];
  const rad = (rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad), sinR = Math.sin(rad);
  const side = cam.eye.z >= cam.target.z ? 1 : -1;
  const scr = ([lx, ly], lift = 0) => projectPoint(
    worldToCamera(v3(lx * cosR - ly * sinR, lx * sinR + ly * cosR, (0.012 + lift) * side), cam), width, height);

  ctx.save();
  ctx.globalAlpha = alpha;
  const nx = P[0] - S[0], ny = P[1] - S[1];
  const n2 = nx * nx + ny * ny;
  if (n2 > 1e-4) {
    const c = ((P[0] + S[0]) * nx + (P[1] + S[1]) * ny) * 0.5;
    const rect = [[-halfW, -halfH], [halfW, -halfH], [halfW, halfH], [-halfW, halfH]];
    const flap = [];
    for (let i = 0; i < 4; i++) {
      const a = rect[i], b = rect[(i + 1) % 4];
      const da = a[0] * nx + a[1] * ny - c, db = b[0] * nx + b[1] * ny - c;
      if (da <= 0) flap.push(a);
      if (da * db < 0) {
        const m = da / (da - db);
        flap.push([a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m]);
      }
    }
    if (flap.length >= 3) {
      const fillPoly = (pts) => {
        ctx.beginPath();
        pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
        ctx.fill();
      };
      ctx.fillStyle = isDark ? 'rgba(47, 44, 53, 0.9)' : 'rgba(230, 218, 199, 0.9)';
      fillPoly(flap.map(q => scr(q)));
      ctx.save();
      ctx.shadowColor = 'rgba(40, 24, 10, 0.4)';
      ctx.shadowBlur = 16 * (1 - ease) + 5;
      ctx.shadowOffsetY = 8 * (1 - ease) + 2;
      ctx.fillStyle = paperColor;
      fillPoly(flap.map((q) => {
        const d = (q[0] * nx + q[1] * ny - c) / n2;
        return scr([q[0] - 2 * d * nx, q[1] - 2 * d * ny], 0.1 * (1 - ease));
      }));
      ctx.restore();
    }
  }
  const tip = scr(P, 0.1 * (1 - ease));
  const landed = Math.max(0, 1 - Math.abs(t - 0.74) / 0.1);
  drawHandGlyph(ctx, tip.x, tip.y, { pinch: true, press: landed });
  if (labels[act]) drawHintPill(ctx, width, labels[act], tip.x, tip.y - 54, isDark);
  ctx.restore();
}

/** Beside the sheet: a bent arrow around it says that it can be turned from here, or how far it is turned. */
function drawTurnHint(ctx, width, { x, y, mid, text = '', active = false }, isDark) {
  if (mid) {
    const r = Math.hypot(x - mid.x, y - mid.y), a = Math.atan2(y - mid.y, x - mid.x);
    const half = Math.min(0.5, 44 / r), tip = 9;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(mid.x, mid.y, r, a - half, a + half);
    for (const way of [-1, 1]) {
      const e = a + way * half, ex = mid.x + Math.cos(e) * r, ey = mid.y + Math.sin(e) * r;
      const back = e + Math.PI / 2 + (way > 0 ? Math.PI : 0) - way * (tip / r) * 0.5;
      for (const [k, turn] of [[0, -0.6], [1, 0.6]]) {
        const p = [ex + Math.cos(back + turn) * tip, ey + Math.sin(back + turn) * tip];
        if (k) { ctx.moveTo(ex, ey); ctx.lineTo(...p); } else { ctx.moveTo(...p); ctx.lineTo(ex, ey); }
      }
    }
    for (const [w, c] of [[6, isDark ? 'rgba(0, 0, 0, 0.4)' : 'rgba(255, 255, 255, 0.8)'], [2.4, isDark ? '#d6d3d1' : '#78716c']]) {
      ctx.globalAlpha = active ? 1 : 0.8;
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.stroke();
    }
    ctx.restore();
  }
  if (!text) return;
  const r = mid ? Math.hypot(x - mid.x, y - mid.y) || 1 : 1;
  drawDragBadge(ctx, width, text, mid ? x + ((x - mid.x) / r) * 36 : x, mid ? y + ((y - mid.y) / r) * 30 : y);
}

/** Handles spread out beside stacked corners or edges, one for every sheet that can be held there. */
function drawSheetFan(ctx, width, height, cam, fan, isDark, accent) {
  const at = projectPoint(worldToCamera(fan.pt, cam), width, height);
  const k = fan.k;
  ctx.save();
  // The sheet a handle stands for
  if (fan.sheet) {
    const scr = (p) => projectPoint(worldToCamera(p, cam), width, height);
    ctx.beginPath();
    for (const pts of fan.sheet.faces) {
      pts.forEach((p, i) => { const q = scr(p); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
      ctx.closePath();
    }
    ctx.fillStyle = 'rgba(37, 99, 235, 0.13)';
    ctx.fill('nonzero');
    ctx.beginPath();
    for (const [a, b] of fan.sheet.rim) {
      const p = scr(a), q = scr(b);
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [w, c] of [[5, isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(255, 255, 255, 0.85)'], [2.4, accent]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.stroke();
    }
  }
  for (const it of fan.items) {
    ctx.beginPath();
    ctx.moveTo(at.x, at.y);
    ctx.lineTo(at.x + it.dx * k, at.y + it.dy * k);
    ctx.lineWidth = it.on ? 2.4 : 1.3;
    ctx.strokeStyle = it.on ? accent : isDark ? 'rgba(255, 255, 255, 0.45)' : 'rgba(60, 42, 28, 0.38)';
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(at.x, at.y, 4, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const it of fan.items) {
    const x = at.x + it.dx * k, y = at.y + it.dy * k, r = fan.r * (0.5 + 0.5 * k) * (it.on ? 1.14 : 1);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.shadowColor = 'rgba(40, 26, 14, 0.36)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = it.fill;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = it.on ? 3 : 1.6;
    ctx.strokeStyle = it.on ? accent : isDark ? 'rgba(255, 255, 255, 0.85)' : 'rgba(70, 50, 34, 0.55)';
    ctx.stroke();
    const { r: cr, g: cg, b: cb } = hexToRgb(it.fill);
    ctx.fillStyle = cr * 0.299 + cg * 0.587 + cb * 0.114 > 150 ? '#2b211a' : '#ffffff';
    ctx.font = `700 ${Math.round(fan.r * (it.text.length > 1 ? 0.7 : 0.95))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.fillText(it.text, x, y + 0.5);
  }
  ctx.restore();
}

/** Idle and rubbing cues of the fold-by-hand mode. */
function drawHandModeCues(ctx, width, height, cam, cues, isDark, layerThick) {
  const { hoverEdge = null, rubHint = null, creaseRub = null, clock = 0, backColor = '#f7f1e3', accent = '#2563eb' } = cues;
  const side = cam.eye.z >= cam.target.z ? 1 : -1;
  const scr = (p, dz = 0) => projectPoint(worldToCamera(v3(p.x, p.y, (p.z || 0) + dz), cam), width, height);

  // The edge under the pointer lifts a little, ready to be pinched
  if (hoverEdge && hoverEdge.inwardDir) {
    const { a, b, pt, inwardDir } = hoverEdge;
    const L = Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0)) || 1;
    const u = v3((b.x - a.x) / L, (b.y - a.y) / L, ((b.z || 0) - (a.z || 0)) / L);
    const at = Math.hypot(pt.x - a.x, pt.y - a.y, (pt.z || 0) - (a.z || 0));
    const reach = Math.min(0.3, L * 0.42);
    const lo = Math.max(0, at - reach), hi = Math.min(L, at + reach);
    const on = (d, inward = 0) => v3(
      a.x + u.x * d + inwardDir.x * inward, a.y + u.y * d + inwardDir.y * inward, (a.z || 0) + u.z * d);
    const z0 = (hoverEdge.layer || 0) * layerThick;
    const e1 = scr(on(lo), z0), e2 = scr(on(hi), z0);
    const lip = scr(on(at, 0.15), z0 + 0.07 * side);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(e1.x, e1.y);
    ctx.quadraticCurveTo(lip.x, lip.y, e2.x, e2.y);
    ctx.closePath();
    ctx.shadowColor = 'rgba(40, 26, 14, 0.38)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = backColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.restore();
  }

  // Ridge that is still springy: a fingertip slides along it, from end to end, to show what to do
  if (rubHint && rubHint.length && !hoverEdge) {
    const cyc = (clock / 2.6) % 1;
    const go = Math.max(0, Math.min(1, (cyc - 0.12) / 0.6));
    const fade = Math.min(1, cyc / 0.1) * Math.min(1, Math.max(0, (0.92 - cyc) / 0.14));
    const along = ({ s1, s2 }, k) => {
      const off = Math.min(0.1, 12 / (Math.hypot(s2.x - s1.x, s2.y - s1.y) || 1)), q = off + (1 - 2 * off) * k;
      return { x: s1.x + (s2.x - s1.x) * q, y: s1.y + (s2.y - s1.y) * q };
    };
    ctx.save();
    ctx.lineCap = 'round';
    for (const ridge of rubHint) {
      const [from, tip, to] = [0, go, 1].map(k => along(ridge, k));
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.setLineDash([2, 7]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(207, 68, 54, 0.55)';
      ctx.stroke();
      ctx.setLineDash([]);
      if (fade > 0.02 && go > 0) {
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.lineWidth = 4;
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.75 * fade).toFixed(3)})`;
        ctx.stroke();
      }
    }
    const { x, y } = along(rubHint[0], go);
    drawHandGlyph(ctx, x, y, { alpha: Math.max(0, fade) * 0.95, scale: 0.86, press: 0.7 });
    ctx.restore();
  }

  // Pressed stretches of the ridge glow behind the fingertip
  if (creaseRub) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const sp of creaseRub.pressed || []) {
      const at = (k) => scr(v3(sp.p1.x + (sp.p2.x - sp.p1.x) * k, sp.p1.y + (sp.p2.y - sp.p1.y) * k, (sp.p1.z || 0) + ((sp.p2.z || 0) - (sp.p1.z || 0)) * k));
      const a = at(sp.k0), b = at(sp.k1);
      for (const [lw, col] of [[9, 'rgba(207, 68, 54, 0.22)'], [3, '#fffaf3']]) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineWidth = lw;
        ctx.strokeStyle = col;
        ctx.stroke();
      }
    }
    if (creaseRub.pointer) {
      ctx.beginPath();
      ctx.arc(creaseRub.pointer.x, creaseRub.pointer.y, 15, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(207, 68, 54, 0.14)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#cf4436';
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawBackdrop(ctx, width, height, isDark) {
  const bgGrad = ctx.createRadialGradient(
    width * 0.48, height * 0.42, Math.min(width, height) * 0.05,
    width * 0.5, height * 0.5, Math.max(width, height) * 0.72
  );
  if (isDark) {
    bgGrad.addColorStop(0, '#26242b');
    bgGrad.addColorStop(0.65, '#1b1a20');
    bgGrad.addColorStop(1, '#121116');
  } else {
    bgGrad.addColorStop(0, '#fbf8f3');
    bgGrad.addColorStop(0.65, '#f0e9df');
    bgGrad.addColorStop(1, '#e4dacb');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);
}

const roundedView = (view) => JSON.stringify(view, (_, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v));

/** Keeps a copy of the whole canvas in `at.picture`. */
function keepPicture(ctx, at) {
  const { width, height } = ctx.canvas;
  at.picture ||= document.createElement('canvas');
  Object.assign(at.picture, { width, height });
  at.picture.getContext('2d').drawImage(ctx.canvas, 0, 0);
}

function showPicture(ctx, { picture }) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(picture, 0, 0);
  ctx.restore();
}

/** Backdrop and desk stay as they are while the paper on them is folded: painted three times alike, they are kept. */
function drawGroundAtRest(ctx, looks, keep, draw) {
  const view = roundedView([ctx.canvas.width, ctx.canvas.height, looks]), ground = keep.ground ||= {};
  if (ground.view !== view || ground.times > 180) Object.assign(ground, { view, times: 0 });
  if (++ground.times > 3) showPicture(ctx, ground);
  else draw();
  if (ground.times === 3) keepPicture(ctx, ground);
}

const INK = 'rgba(68, 60, 54, 0.78)';

/**
 * The backdrop, the desk and the paper itself with its old creases. Returns what the marks drawn over
 * them need to know.
 */
function drawPaper(ctx, width, height, cam, frameData, options) {
  const {
    frontColor = '#cf4436',
    backColor = '#f7f1e3',
    paperPattern: paperPatternId = 'washi',
    paperMaterial: paperMaterialId = 'origami',
    isDark = false,
    showWireframe = false,
    showXRay = false,
    showShadow = true,
    desk = null, // { half, alpha } lays the sheet on a desk mat (fold-by-hand view)
    transparentBg = false,
    inked = false, // every rim as a clear line, as drawn in books: white paper on white
    paperTexture = true,
    flapShadows = true,
    customFrontTex = null,
    customBackTex = null,
    sheer = null, // { uvs, k }: sheets (by their sheet coordinates) the hand looks through, k = 0..1
    showGuides = true,
    keep = null, // see renderOrigami3D()
  } = options;

  const activeMaterial = getPaperMaterial(paperMaterialId);

  const faces = frameData?.faces || [];
  // Fold-by-hand view: the sheet lies on a desk mat, lifted parts cast shadows onto it
  const deskK = desk && faces.length > 0 ? deskVisibility(cam) * (desk.alpha ?? 1) : 0;
  const scraps = faces.filter(f => f.scrap !== undefined), kept = scraps.length ? faces.filter(f => f.scrap === undefined) : faces;
  const level = deskK > 0.01 && kept.length ? deskLevel(cam, kept) : null;

  // 1. Studio backdrop (or transparent clear for PNG snapshot exports) and the desk
  const drawGround = () => {
    if (transparentBg) ctx.clearRect(0, 0, width, height);
    else drawBackdrop(ctx, width, height, isDark);
    if (level) drawDeskMat(ctx, width, height, cam, level, desk, deskK, isDark);
  };
  if (keep && !transparentBg) drawGroundAtRest(ctx, [width, height, isDark, level && [cam, level.deskZ, desk, deskK]], keep, drawGround);
  else drawGround();

  const frameCuts = frameData?.cuts || [], isCutApart = frameCuts.length > 0 || !!frameData?.isInPieces;
  const frontRgb = hexToRgb(frontColor);
  const backRgb = hexToRgb(backColor);

  // 2a. What the paper casts onto the desk
  if (level) drawDeskShadow(ctx, width, height, cam, kept, level, deskK, isDark);
  if (level && scraps.length) drawDeskShadow(ctx, width, height, cam, scraps, level, deskK * scraps[0].scrap, isDark);

  // 2b. Soft unified studio desk shadow projected neatly below the paper's actual vertical span
  if (showShadow && kept.length > 0 && deskK < 0.99) {
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < kept.length; i++) {
      const pts = kept[i].pts;
      for (let k = 0; k < pts.length; k++) {
        const { y } = turnFlat(pts[k], cam.spin);
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const spanY = Math.max(0.4, maxY - minY);
    const floorY = minY - Math.max(0.24, Math.min(0.42, spanY * 0.18));
    const outlines = [];
    for (let i = 0; i < kept.length; i++) {
      const pts = kept[i].pts, shPts = [];
      for (let k = 0; k < pts.length; k++) {
        // Project softly along light vector onto floorY
        const p = turnFlat(pts[k], cam.spin);
        const drop = Math.max(0, p.y - floorY);
        const sp = v3(p.x + drop * 0.14, floorY, (p.z || 0) - drop * 0.16);
        const cp = worldToCamera(turnFlat(sp, -cam.spin), cam);
        if (cp.z <= 0.1) { shPts.length = 0; break; }
        shPts.push(projectPoint(cp, width, height));
      }
      addOutline(outlines, shPts);
    }
    fillSoftly(ctx, outlines, 7, isDark ? '#000000' : '#413020', (1 - deskK) * (isDark ? 0.34 : 0.135));
  }

  // 3. Transform & shade all paper faces
  const renderItems = [];
  const layerThick = computeLayerThick(faces, activeMaterial.thicknessMul);
  let minFaceLayer = Infinity, maxFaceLayer = -Infinity;
  for (let i = 0; i < faces.length; i++) {
    const fl = faces[i].layer || 0;
    if (fl < minFaceLayer) minFaceLayer = fl;
    if (fl > maxFaceLayer) maxFaceLayer = fl;
  }
  const stackSpan = (faces.length > 1 && Number.isFinite(minFaceLayer)) ? Math.max(0, maxFaceLayer - minFaceLayer) : 0;
  const viewSideZ = (cam.eye.z - cam.target.z) >= 0 ? 1 : -1;
  // Which side of the z = 0 table plane the eye is on (for lifted-flap shadow partitioning)
  const eyeSideZ = cam.eye.z >= 0 ? 1 : -1;
  const studioLights = buildStudioLights(cam, desk ? desk.alpha ?? 1 : 0);

  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    if (!f.pts || f.pts.length < 3) continue;

    const normal = polyNormal(f.pts);
    const center = polyCentroid(f.pts);
    const viewDir = norm(sub(cam.eye, center));
    const frontFacing = dot(normal, viewDir) >= 0;
    // (other sheets lie right over it all the way, seen from here)
    if (f.buried?.[dot(f.up, viewDir) > 0 ? 'above' : 'below'] && !showXRay && !showWireframe) continue;

    // Pure normal-axis paper thickness (no lateral creepShift or radial loft warp, so
    // stacked seams and curved fold spines stay flush without dark cracks or tilted gaps).
    // (a sheet on its way says itself where it is on its way through the stack: `raised`, in layers)
    const up = f.up || Z_AXIS;
    const off = (f.layer || 0) * layerThick;
    const raised = raisedOf(f), worldPts = raised
      ? f.pts.map((p, k) => add(p, scale(raised[k], layerThick)))
      : f.pts.map(p => v3(p.x + up.x * off, p.y + up.y * off, (p.z || 0) + up.z * off));
    const camPts = worldPts.map(p => worldToCamera(p, cam));
    const scrPts = camPts.map(p => projectPoint(p, width, height));

    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    let minZ = 1e9, maxZ = -1e9, sumZ = 0;
    for (let k = 0; k < scrPts.length; k++) {
      const s = scrPts[k];
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
      const cz = camPts[k].z;
      if (cz < minZ) minZ = cz;
      if (cz > maxZ) maxZ = cz;
      sumZ += cz;
    }

    const camCenter = polyCentroid(camPts);
    let camN = polyNormal(camPts);
    // Orient camNormal toward camera origin (0,0,0): dot(camN, -camCenter) >= 0
    if (dot(camN, scale(camCenter, -1)) < 0) {
      camN = scale(camN, -1);
    }

    // Where the paper really is, without the drawing offset (round paper is no thinner than it is drawn)
    const foldPts = !f.ups && (off || raised) ? f.pts.map(p => worldToCamera(v3(p.x, p.y, p.z || 0), cam)) : camPts;
    const foldN = polyNormal(foldPts);
    const foldNormal = dot(foldN, foldPts[0]) > 0 ? scale(foldN, -1) : foldN;

    // Stacking key = how far this layer is actually lifted TOWARD THE CAMERA by its
    // thickness offset (layer * up, projected on the face normal facing the camera).
    const nCam = frontFacing ? normal : scale(normal, -1);
    const layerKey = (f.layer || 0) * dot(up, nCam);
    const showFrontColor = frontFacing || !!f.bothColored;
    const shadeOf = (n) => shadePaperColor(
      showFrontColor ? frontRgb : backRgb,
      n,
      viewDir,
      layerKey,
      !showFrontColor,
      isDark,
      studioLights,
      false,
      activeMaterial.specularBoost
    );
    const shaded = shadeOf(normal);
    // (at the rim a corner may already be turned away a little)
    if (f.lit) shaded.across = shadeAcross(scrPts, f.lit.map((u) => { const n = dot(u, nCam) < 0 ? scale(u, -1) : u, away = dot(n, viewDir); return shadeOf(away < 0 ? norm(sub(n, scale(viewDir, away * 1.001))) : n).rgb; }));

    let wzMin = Infinity, wzMax = -Infinity;
    for (let k = 0; k < f.pts.length; k++) {
      const z = (f.pts[k].z || 0) * eyeSideZ;
      if (z < wzMin) wzMin = z;
      if (z > wzMax) wzMax = z;
    }

    const last = renderItems[renderItems.length - 1];
    renderItems.push({
      bendsFrom: f.bent && last?.origFace.bent ? last : null, // (the pieces of a bent sheet come one after the other)
      worldPts,
      worldNormal: normal,
      camFacingWorldNormal: nCam,
      scrPts,
      camPts,
      foldPts,
      foldNormal,
      camCenter,
      camNormal: camN,
      minX, maxX, minY, maxY,
      minZ, maxZ,
      avgZ: sumZ / camPts.length,
      layerKey,
      shaded,
      frontFacing: showFrontColor,
      isSpine: false,
      edgeKinds: new Array(f.pts.length).fill('fold'),
      origFace: f,
      shell: f.bulge || 0,
      isInner: dot(up, nCam) * (f.bulge || 0) < 0,
      isBendStrip: !!f.bendStrip,
      sideZMin: wzMin,
      sideZMax: wzMax,
      avgScale: scrPts.reduce((acc, sp) => acc + (sp.scale || 0), 0) / scrPts.length,
    });
  }

  // 3b. Classify every polygon edge ('border' | 'fold' | 'crease') using exact UV adjacency
  //     plus collinear T-junctions, emit smooth cylindrical 3D fold spines with closed
  //     paper-core end-caps for flat-folded edges, and emit flush inward 3D edge slabs.
  if (!showWireframe && renderItems.length >= 1) {
    const edgeBuckets = new Map();
    const allInteriorEdges = [];
    const matchedEdges = new Set();
    const qKey = (u, v) => `${Math.round(u * 120)},${Math.round(v * 120)}`;
    const uvMatch = (a, b) => Math.hypot(a.u - b.u, a.v - b.v) < 3.5e-3;
    const sheetThick = Math.min(0.0018, Math.max(0.0010, layerThick * 0.62));
    const emitSlabs = !showXRay && !inked && renderItems.length <= 240;
    const edgeCoreRgb = {
      r: Math.round((backRgb.r * 0.68 + frontRgb.r * 0.32) * 0.92),
      g: Math.round((backRgb.g * 0.68 + frontRgb.g * 0.32) * 0.92),
      b: Math.round((backRgb.b * 0.68 + frontRgb.b * 0.32) * 0.92),
    };

    for (let fi = 0; fi < renderItems.length; fi++) {
      const item = renderItems[fi];
      const f = item.origFace;
      if (!f.uvs || f.uvs.length !== f.pts.length) continue;
      const n = f.pts.length;
      for (let e = 0; e < n; e++) {
        const j = (e + 1) % n;
        const u1 = f.uvs[e], u2 = f.uvs[j];
        if (f.smoothEdges && f.smoothEdges[e]) {
          item.edgeKinds[e] = f.smoothEdges[e] === 'crease' ? 'crease' : 'smooth';
          continue;
        }
        if (isBoundaryUVEdge(u1, u2) || isOnCutUV(u1, u2, frameCuts)) {
          item.edgeKinds[e] = 'border';
          continue;
        }
        if (Math.hypot(u2.u - u1.u, u2.v - u1.v) < 4e-3) {
          item.edgeKinds[e] = 'smooth'; // (too short to be told by its neighbours, or to be seen)
          continue;
        }
        const rec = {
          fi, ei: e, u1, u2,
          w1: item.worldPts[e], w2: item.worldPts[j],
          s1: item.scrPts[e], s2: item.scrPts[j],
        };
        const key = qKey((u1.u + u2.u) * 0.5, (u1.v + u2.v) * 0.5);
        let bucket = edgeBuckets.get(key);
        if (!bucket) { bucket = []; edgeBuckets.set(key, bucket); }
        bucket.push(rec);
        allInteriorEdges.push(rec);
      }
    }

    const spineItems = [];
    const seenPairs = new Set();
    const seamPairs = [], showsScars = paperTexture && !showWireframe && !showXRay && renderItems.length <= 240 && frameData?.creases?.length <= 64 && !faces.some(f => f.ups);

    const pushSpineQuad = (
      qWorld, qNorm, avgLayerKey, spineMinLayerKey, spineMaxLayerKey,
      baseRgb, outerIsFront, outerOrigFace, hostCamNormal, hostOutNorm, stripFrac,
      isCap = false, customOrderKey = null, isEdgeSlab = false
    ) => {
      const qCenter = polyCentroid(qWorld);
      const qView = norm(sub(cam.eye, qCenter));
      // Back-face cull hidden underside strips and away-facing end-caps
      if (dot(qNorm, qView) < (isCap ? 0.03 : -0.02)) return;

      const qCam = qWorld.map(p => worldToCamera(p, cam));
      const qScr = qCam.map(p => projectPoint(p, width, height));
      const pCount = qWorld.length;
      if (isCap) {
        if (pCount < 3) return;
        let area2 = 0;
        for (let k = 0; k < pCount; k++) {
          const a = qScr[k], b = qScr[(k + 1) % pCount];
          area2 += a.x * b.y - b.x * a.y;
        }
        if (Math.abs(area2) * 0.5 < 0.35) return;
      }

      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      let minZ = 1e9, maxZ = -1e9, sumZ = 0;
      for (let k = 0; k < pCount; k++) {
        const sc = qScr[k];
        if (sc.x < minX) minX = sc.x; if (sc.x > maxX) maxX = sc.x;
        if (sc.y < minY) minY = sc.y; if (sc.y > maxY) maxY = sc.y;
        const cz = qCam[k].z;
        if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;
        sumZ += cz;
      }
      const qCamCenter = polyCentroid(qCam);
      let qCamN = polyNormal(qCam);
      if (dot(qCamN, scale(qCamCenter, -1)) < 0) qCamN = scale(qCamN, -1);

      const shadeN = hostOutNorm ? norm(add(scale(qNorm, 0.65), scale(hostOutNorm, 0.35))) : qNorm;
      const shaded = shadePaperColor(baseRgb, shadeN, qView, avgLayerKey, !outerIsFront, isDark, studioLights, true);
      let sqMin = Infinity, sqMax = -Infinity;
      for (let k = 0; k < pCount; k++) {
        const z = (qWorld[k].z || 0) * eyeSideZ;
        if (z < sqMin) sqMin = z;
        if (z > sqMax) sqMax = z;
      }
      const orderKey = customOrderKey !== null
        ? customOrderKey
        : (spineMaxLayerKey - 0.04 + (stripFrac - 0.5) * 0.004);
      spineItems.push({
        worldPts: qWorld,
        worldNormal: qNorm,
        scrPts: qScr,
        camPts: qCam,
        camCenter: qCamCenter,
        camNormal: qCamN,
        hostCamNormal,
        minX, maxX, minY, maxY,
        minZ, maxZ,
        avgZ: sumZ / pCount,
        layerKey: orderKey,
        orderKey,
        spineMinLayerKey,
        spineMaxLayerKey,
        shaded,
        frontFacing: outerIsFront,
        isSpine: true,
        isEdgeSlab,
        origFace: outerOrigFace,
        sideZMin: sqMin,
        sideZMax: sqMax,
      });
    };

    // Which stretches of an edge have another piece of the same flat sheet at their side (the pieces of cut paper do not meet end to end)
    const flatSides = new Map();
    const lieFlat = (item, e, span, isSeam) => {
      if (span[1] - span[0] > 0.98) {
        item.edgeKinds[e] = 'crease';
        if (isSeam) (item.seamEdges ||= [])[e] = true;
        return;
      }
      if (!flatSides.has(item)) flatSides.set(item, []);
      flatSides.get(item).push({ e, span, isSeam });
    };
    /** An edge beside several pieces of its sheet, one after the other, is no edge of the paper either. */
    const joinFlatSides = () => flatSides.forEach((sides, item) => new Set(sides.map(q => q.e)).forEach((e) => {
      const beside = sides.filter(q => q.e === e), bare = beside.reduce((left, { span: [s, t] }) => left.flatMap(([from, to]) => (s >= to || t <= from ? [[from, to]] : [[from, s], [t, to]].filter(([p, q]) => q > p))), [[0, 1]]);
      const { uvs } = item.origFace, p = uvs[e], q = uvs[(e + 1) % uvs.length], long = Math.hypot(q.u - p.u, q.v - p.v);
      if (bare.reduce((sum, [from, to]) => sum + to - from, 0) < Math.max(0.02, 0.004 / long)) lieFlat(item, e, [0, 1], beside.every(side => side.isSeam));
    }));

    const emitFoldSpine = (itemA, eiA, a1, a2, sa1, sa2, itemB, eiB, b1, b2, sb1, sb2, spanA = [0, 1], spanB = [0, 1], isShort = false) => {
      const [fullA, fullB] = [spanA, spanB].map(([from, to]) => to - from > 0.98);
      const layerDiff = Math.abs((itemA.origFace.layer || 0) - (itemB.origFace.layer || 0));
      const normDot = dot(itemA.worldNormal, itemB.worldNormal);

      // Coplanar same-layer split -> soft embossed crease (NOT a dark cut!). Where paper begins to roll over: a ridge
      const rolls = !itemA.origFace.bent !== !itemB.origFace.bent;
      const isFlat = !rolls && normDot > 0.985 && itemA.frontFacing === itemB.frontFacing;
      if (isFlat && layerDiff < 0.05) {
        // (cut paper comes in pieces: where none of its creases runs, there is nothing to see between two of them)
        // (and its creases are drawn as lines of their own, no matter how the pieces lie: `showsScars`)
        const { uvs } = itemA.origFace, isSeam = isCutApart && (showsScars || !isOnCutUV(uvs[eiA], uvs[(eiA + 1) % uvs.length], frameData.creases));
        lieFlat(itemA, eiA, spanA, isSeam);
        lieFlat(itemB, eiB, spanB, isSeam);
        if (isSeam) seamPairs.push([itemA, itemB]);
        return;
      }
      if (isShort) return;

      // Distinct layer or bent hinge -> true folded ridge
      if (fullA) itemA.edgeKinds[eiA] = 'fold';
      if (fullB) itemB.edgeKinds[eiB] = 'fold';
      // (one flat sheet that only climbs over what ends beneath it: there is a line to see, but no edge to take hold of)
      if (isFlat) for (const [item, e] of [[itemA, eiA], [itemB, eiB]]) (item.flatEdges ||= [])[e] = true;
      if (!rolls) {
        (itemA.ridgeEdges || (itemA.ridgeEdges = []))[eiA] = true;
        (itemB.ridgeEdges || (itemB.ridgeEdges = []))[eiB] = true;
      }

      // Open dihedral hinges (non-parallel sheets): emit a single flush outside bevel quad
      // only for convex outer corners of same-layer folds, never a 180° bulging U-tube.
      if (Math.abs(normDot) < 0.992) {
        const upA = norm(itemA.origFace.up || Z_AXIS);
        const upB = norm(itemB.origFace.up || Z_AXIS);
        const upDot = dot(upA, upB);
        const gapDistOpen = Math.max(dist(a1, b1), dist(a2, b2));
        if (layerDiff < 0.05 && Math.abs(itemA.origFace.layer || 0) > 0.05 &&
            upDot < 0.92 && upDot > -0.85 && gapDistOpen >= 0.0008 && gapDistOpen <= 0.04) {
          const edgeVec = norm(sub(a2, a1));
          const midA = scale(add(a1, a2), 0.5);
          const centA = polyCentroid(itemA.worldPts);
          const awayA = sub(midA, centA);
          const perpA = sub(awayA, scale(edgeVec, dot(awayA, edgeVec)));
          const outA = norm(sub(perpA, scale(itemA.worldNormal, dot(perpA, itemA.worldNormal))));
          // Verify convex outer corner: b1 pulled outward along outA relative to a1
          if (dot(sub(b1, a1), outA) > 0.0003) {
            const outerItem = itemA.layerKey >= itemB.layerKey ? itemA : itemB;
            const bevelN = norm(add(itemA.camFacingWorldNormal, itemB.camFacingWorldNormal));
            const bevelRgb = outerItem.frontFacing ? frontRgb : backRgb;
            const avgLK = (itemA.layerKey + itemB.layerKey) * 0.5;
            const minLK = Math.min(itemA.layerKey, itemB.layerKey);
            const maxLK = Math.max(itemA.layerKey, itemB.layerKey);
            pushSpineQuad(
              [a1, a2, b2, b1], bevelN, avgLK, minLK, maxLK,
              bevelRgb, outerItem.frontFacing, outerItem.origFace,
              null, null, 0.5, false, maxLK - 0.02, false
            );
          }
        }
        return;
      }

      // Canonicalize order so s=0 always starts at the farther sheet (loItem) and ends at hiItem
      let loItem = itemA, loEi = eiA, lo1 = a1, lo2 = a2, slo1 = sa1, slo2 = sa2;
      let hiItem = itemB, hiEi = eiB, hi1 = b1, hi2 = b2, shi1 = sb1, shi2 = sb2;
      if (loItem.layerKey > hiItem.layerKey) {
        loItem = itemB; loEi = eiB; lo1 = b1; lo2 = b2; slo1 = sb1; slo2 = sb2;
        hiItem = itemA; hiEi = eiA; hi1 = a1; hi2 = a2; shi1 = sa1; shi2 = sa2;
      }

      const gapDist = Math.max(dist(lo1, hi1), dist(lo2, hi2));
      if (gapDist < 0.0003 || gapDist > 0.08 || layerDiff > 64) return;

      // Compute outward curved bulge vector perpendicular to both the hinge edge and stack gap
      const edgeVec = norm(sub(lo2, lo1));
      const centLo = polyCentroid(loItem.worldPts);
      const centHi = polyCentroid(hiItem.worldPts);
      const mid1 = scale(add(lo1, hi1), 0.5);
      const mid2 = scale(add(lo2, hi2), 0.5);
      const avgMid = scale(add(mid1, mid2), 0.5);
      const awayVec = sub(avgMid, scale(add(centLo, centHi), 0.5));
      const rawOut = sub(awayVec, scale(edgeVec, dot(awayVec, edgeVec)));
      const gapDir = norm(sub(hi1, lo1));
      const orthoOut = sub(rawOut, scale(gapDir, dot(rawOut, gapDir)));
      const outLen = Math.hypot(orthoOut.x, orthoOut.y, orthoOut.z);
      const outDir = outLen > 1e-4 ? scale(orthoOut, 1 / outLen) : norm(cross(edgeVec, gapDir));
      const bulgeR = Math.min(0.0085, gapDist * 0.32);

      // Measure screen-space thickness OR outward bulge projection
      const ex = slo2.x - slo1.x, ey = slo2.y - slo1.y;
      const eLen = Math.hypot(ex, ey);
      const perpW = eLen > 1 ? Math.max(
        Math.abs((shi1.x - slo1.x) * (-ey) + (shi1.y - slo1.y) * ex) / eLen,
        Math.abs((shi2.x - slo1.x) * (-ey) + (shi2.y - slo1.y) * ex) / eLen
      ) : 0;
      const pBulge = projectPoint(worldToCamera(add(avgMid, scale(outDir, bulgeR)), cam), width, height);
      const pMidS = projectPoint(worldToCamera(avgMid, cam), width, height);
      const outProj = Math.hypot(pBulge.x - pMidS.x, pBulge.y - pMidS.y);
      if (perpW < 0.22 && outProj < 0.22 && layerDiff < 1.5) return;

      const numStrips = (layerDiff >= 2.5 || perpW >= 2.5 || outProj >= 2.5) ? 6 : 4;

      // Exact physical outer-surface color: at theta=0 on loItem, outward normal is -gapDir
      const outLo = scale(gapDir, -1);
      const outerIsFront = dot(outLo, loItem.worldNormal) >= 0;
      const baseRgb = outerIsFront ? frontRgb : backRgb;
      const avgLayerKey = (loItem.layerKey + hiItem.layerKey) * 0.5;
      const spineMinLayerKey = loItem.layerKey;
      const spineMaxLayerKey = hiItem.layerKey;

      if (fullA) (itemA.hasCurvedSpine || (itemA.hasCurvedSpine = []))[eiA] = true;
      if (fullB) (itemB.hasCurvedSpine || (itemB.hasCurvedSpine = []))[eiB] = true;

      // Build flush arc directly between lo and hi (no ±halfT overhang past sheets)
      const arcPts1 = [];
      const arcPts2 = [];
      const arcNorms = [];
      for (let s = 0; s <= numStrips; s++) {
        const frac = s / numStrips;
        const theta = frac * Math.PI;
        const bulge = Math.sin(theta) * bulgeR;
        const tArc = 0.5 - 0.5 * Math.cos(theta);
        const p1s = add(add(lo1, scale(sub(hi1, lo1), tArc)), scale(outDir, bulge));
        const p2s = add(add(lo2, scale(sub(hi2, lo2), tArc)), scale(outDir, bulge));
        arcPts1.push(p1s);
        arcPts2.push(p2s);
        arcNorms.push(norm(add(scale(gapDir, -Math.cos(theta)), scale(outDir, Math.sin(theta)))));
      }

      for (let s = 0; s < numStrips; s++) {
        const qWorld = [arcPts1[s], arcPts2[s], arcPts2[s + 1], arcPts1[s + 1]];
        const qNorm = norm(add(arcNorms[s], arcNorms[s + 1]));
        pushSpineQuad(
          qWorld, qNorm, avgLayerKey, spineMinLayerKey, spineMaxLayerKey,
          baseRgb, outerIsFront, hiItem.origFace, hiItem.camNormal,
          hiItem.camFacingWorldNormal, (s + 0.5) / numStrips, false, null, false
        );
      }

      // Close both ends of the curved fold tube with matte D-shaped paper-core end-caps (not where the sheet is only cut to bend)
      const seams = itemA.origFace.smoothEdges, sides = itemA.worldPts.length;
      if (gapDist >= 0.0009) {
        const capOrderKey = spineMaxLayerKey - 0.044;
        if (!seams?.[(eiA + sides - 1) % sides]) pushSpineQuad(
          arcPts1, scale(edgeVec, -1), avgLayerKey, spineMinLayerKey, spineMaxLayerKey,
          edgeCoreRgb, false, hiItem.origFace, hiItem.camNormal, null, 0.5, true, capOrderKey, true
        );
        if (!seams?.[(eiA + 1) % sides]) pushSpineQuad(
          arcPts2.slice().reverse(), edgeVec, avgLayerKey, spineMinLayerKey, spineMaxLayerKey,
          edgeCoreRgb, false, hiItem.origFace, hiItem.camNormal, null, 0.5, true, capOrderKey, true
        );
      }
    };

    // Pass 1: Fast exact UV bucket matching
    for (const bucket of edgeBuckets.values()) {
      if (bucket.length < 2) continue;
      for (let i = 0; i < bucket.length; i++) {
        const ea = bucket[i];
        for (let j = i + 1; j < bucket.length; j++) {
          const eb = bucket[j];
          if (ea.fi === eb.fi) continue;
          let b1 = null, b2 = null, sb1 = null, sb2 = null;
          if (uvMatch(ea.u1, eb.u2) && uvMatch(ea.u2, eb.u1)) {
            b1 = eb.w2; b2 = eb.w1; sb1 = eb.s2; sb2 = eb.s1;
          } else if (uvMatch(ea.u1, eb.u1) && uvMatch(ea.u2, eb.u2)) {
            b1 = eb.w1; b2 = eb.w2; sb1 = eb.s1; sb2 = eb.s2;
          }
          if (!b1) continue;
          const kA = `${ea.fi}:${ea.ei}`, kB = `${eb.fi}:${eb.ei}`;
          const pKey = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
          seenPairs.add(pKey);
          matchedEdges.add(kA);
          matchedEdges.add(kB);
          emitFoldSpine(renderItems[ea.fi], ea.ei, ea.w1, ea.w2, ea.s1, ea.s2, renderItems[eb.fi], eb.ei, b1, b2, sb1, sb2);
        }
      }
    }

    // Pass 2: Collinear UV T-junction matching for unmatched interior edges, each with those that run through the same small squares of the sheet
    const unmatched = allInteriorEdges.filter(r => !matchedEdges.has(`${r.fi}:${r.ei}`));
    if (unmatched.length >= 2 && unmatched.length <= 2400) {
      const side = 0.06, squares = new Map(), near = unmatched.map(() => new Set());
      unmatched.forEach(({ u1, u2 }, k) => {
        const parts = Math.ceil(Math.hypot(u2.u - u1.u, u2.v - u1.v) / (side * 0.5));
        for (let s = 0; s <= parts; s++) {
          const u = u1.u + ((u2.u - u1.u) * s) / parts, v = u1.v + ((u2.v - u1.v) * s) / parts;
          for (const du of [-0.004, 0.004]) for (const dv of [-0.004, 0.004]) {
            const key = Math.floor((u + du) / side) * 4096 + Math.floor((v + dv) / side);
            if (!squares.has(key)) squares.set(key, new Set());
            squares.get(key).add(k);
          }
        }
      });
      for (const all of squares.values()) for (const i of all) for (const j of all) if (j > i) near[i].add(j);
      const lerp3p = (p, q, t) => v3(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, (p.z || 0) + ((q.z || 0) - (p.z || 0)) * t);
      const lerp2p = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      for (let i = 0; i < unmatched.length; i++) {
        const ea = unmatched[i];
        const du = ea.u2.u - ea.u1.u, dv = ea.u2.v - ea.u1.v;
        const lenA = Math.hypot(du, dv);
        if (lenA < 0.008) continue;
        const nu = -dv / lenA, nv = du / lenA;
        const lenA2 = lenA * lenA;
        for (const j of [...near[i]].sort((a, b) => a - b)) {
          const eb = unmatched[j];
          if (ea.fi === eb.fi) continue;
          const kA = `${ea.fi}:${ea.ei}`, kB = `${eb.fi}:${eb.ei}`;
          const pKey = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
          if (seenPairs.has(pKey)) continue;
          const d1 = Math.abs((eb.u1.u - ea.u1.u) * nu + (eb.u1.v - ea.u1.v) * nv);
          const d2 = Math.abs((eb.u2.u - ea.u1.u) * nu + (eb.u2.v - ea.u1.v) * nv);
          if (d1 > 3.5e-3 || d2 > 3.5e-3) continue;
          const tb1 = ((eb.u1.u - ea.u1.u) * du + (eb.u1.v - ea.u1.v) * dv) / lenA2;
          const tb2 = ((eb.u2.u - ea.u1.u) * du + (eb.u2.v - ea.u1.v) * dv) / lenA2;
          const lo = Math.max(0, Math.min(tb1, tb2));
          const hi = Math.min(1, Math.max(tb1, tb2));
          const along = (hi - lo) * lenA;
          if (along <= 0.0015) continue;
          const dtb = tb2 - tb1;
          if (Math.abs(dtb) < 1e-6) continue;
          const sLo = Math.max(0, Math.min(1, (lo - tb1) / dtb));
          const sHi = Math.max(0, Math.min(1, (hi - tb1) / dtb));
          const a1 = lerp3p(ea.w1, ea.w2, lo), a2 = lerp3p(ea.w1, ea.w2, hi);
          const sa1 = lerp2p(ea.s1, ea.s2, lo), sa2 = lerp2p(ea.s1, ea.s2, hi);
          const b1 = lerp3p(eb.w1, eb.w2, sLo), b2 = lerp3p(eb.w1, eb.w2, sHi);
          const sb1 = lerp2p(eb.s1, eb.s2, sLo), sb2 = lerp2p(eb.s1, eb.s2, sHi);
          seenPairs.add(pKey);
          emitFoldSpine(
            renderItems[ea.fi], ea.ei, a1, a2, sa1, sa2,
            renderItems[eb.fi], eb.ei, b1, b2, sb1, sb2,
            [lo, hi], [Math.min(sLo, sHi), Math.max(sLo, sHi)], along <= 0.015 // (the two may well run opposite ways)
          );
        }
      }
      joinFlatSides();
    }

    if (seamPairs.length) lightAsOneSheet(seamPairs);

    // Pass 3: Flush inward 3D paper-core edge slabs on visible outer/cut borders
    if (emitSlabs) {
      const baseCount = renderItems.length;
      for (let fi = 0; fi < baseCount; fi++) {
        const item = renderItems[fi];
        const pts = item.worldPts;
        const n = pts.length;
        const kinds = item.edgeKinds;
        const nCam = item.camFacingWorldNormal;
        const cent = polyCentroid(pts);
        for (let e = 0; e < n; e++) {
          if (kinds[e] !== 'border') continue;
          const a1 = pts[e], a2 = pts[(e + 1) % n];
          const ev = sub(a2, a1);
          if (Math.hypot(ev.x, ev.y, ev.z) < 0.008) continue;
          const edgeVec = norm(ev);
          const mid = scale(add(a1, a2), 0.5);
          const rawSide = cross(edgeVec, nCam);
          const sideLen = Math.hypot(rawSide.x, rawSide.y, rawSide.z);
          if (sideLen < 1e-4) continue;
          let sideN = scale(rawSide, 1 / sideLen);
          if (dot(sideN, sub(mid, cent)) < 0) sideN = scale(sideN, -1);
          const qView = norm(sub(cam.eye, mid));
          if (dot(sideN, qView) <= 0.04) continue;

          const qWorld = [
            a1,
            a2,
            add(a2, scale(nCam, -sheetThick)),
            add(a1, scale(nCam, -sheetThick)),
          ];
          const qCam = qWorld.map(p => worldToCamera(p, cam));
          const qScr = qCam.map(p => projectPoint(p, width, height));
          const ex = qScr[1].x - qScr[0].x, ey = qScr[1].y - qScr[0].y;
          const eLen = Math.hypot(ex, ey);
          const slabPx = eLen > 1 ? Math.abs((qScr[3].x - qScr[0].x) * (-ey) + (qScr[3].y - qScr[0].y) * ex) / eLen : 0;
          if (slabPx < 0.45) continue;

          let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
          let minZ = 1e9, maxZ = -1e9, sumZ = 0;
          for (let k = 0; k < 4; k++) {
            const sc = qScr[k];
            if (sc.x < minX) minX = sc.x; if (sc.x > maxX) maxX = sc.x;
            if (sc.y < minY) minY = sc.y; if (sc.y > maxY) maxY = sc.y;
            const cz = qCam[k].z;
            if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;
            sumZ += cz;
          }
          const qCamCenter = polyCentroid(qCam);
          let qCamN = polyNormal(qCam);
          if (dot(qCamN, scale(qCamCenter, -1)) < 0) qCamN = scale(qCamN, -1);
          const shaded = shadePaperColor(edgeCoreRgb, sideN, qView, item.layerKey, true, isDark, studioLights, true);
          let sqMin = Infinity, sqMax = -Infinity;
          for (const qp of qWorld) {
            const z = (qp.z || 0) * eyeSideZ;
            if (z < sqMin) sqMin = z;
            if (z > sqMax) sqMax = z;
          }
          const orderKey = item.layerKey - 0.02;
          spineItems.push({
            worldPts: qWorld,
            worldNormal: sideN,
            scrPts: qScr,
            camPts: qCam,
            camCenter: qCamCenter,
            camNormal: qCamN,
            hostCamNormal: item.camNormal,
            minX, maxX, minY, maxY,
            minZ, maxZ,
            avgZ: sumZ * 0.25,
            layerKey: orderKey,
            orderKey,
            parentLayerKey: item.layerKey,
            shaded,
            frontFacing: false,
            isSpine: true,
            isEdgeSlab: true,
            origFace: item.origFace,
            sideZMin: sqMin,
            sideZMax: sqMax,
          });
        }
      }
    }

    for (let i = 0; i < spineItems.length; i++) renderItems.push(spineItems[i]);
  }

  const stackTol = Math.max(0.022, stackSpan * layerThick + 0.016);
  const sorted = sortFacesBackToFront(renderItems, { width, height, stackTol });
  const paperItems = sorted.filter(it => !it.isSpine);
  let minPaperLayerKey = Infinity;
  for (let i = 0; i < paperItems.length; i++) {
    if (paperItems[i].layerKey < minPaperLayerKey) minPaperLayerKey = paperItems[i].layerKey;
  }

  // 3c. Partition into "resting on the table plane" vs "lifted toward the viewer".
  //     A face lying wholly on the camera side of z = 0 can never be hidden by a face
  //     lying in z = 0, so drawing all resting paper first, then a physically projected
  //     soft shadow of the lifted flaps, then the lifted flaps keeps depth order exact.
  const ELEV_EPS = 0.004;
  const ELEV_MIN = 0.018;
  let drawSeq = sorted;
  let liftedItems = [];
  let liftedSet = null;
  let restingFlat = [], isCutDrawn = false;
  if (!showWireframe && flapShadows && Math.abs(cam.eye.z) > 0.2) {
    const lifted = [];
    const resting = [];
    for (let i = 0; i < sorted.length; i++) {
      const it = sorted[i];
      const isLifted = it.sideZMin > -ELEV_EPS && it.sideZMax > ELEV_MIN;
      if (isLifted) lifted.push(it); else resting.push(it);
    }
    restingFlat = resting.filter(it => !it.isSpine && it.sideZMax < ELEV_EPS && it.sideZMin > -ELEV_EPS);
    if (lifted.length > 0 && restingFlat.length > 0) {
      liftedItems = lifted;
      liftedSet = new Set(lifted);
      drawSeq = [...resting, { isShadowMarker: true }, ...lifted];
    }
  }

  // 4. Paint paper polygons back-to-front with unified inter-flap shadows,
  //    subtle satin paper sheen, washi fibre texture, and physically distinct edges.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Chromium's quick way to fill a convex shape loses the thread at a slim tip that is cut off by a few
  // pixels, and the sheet is missing from the picture. One more point makes it take the thorough way.
  const shortSide = 3 / (Math.abs(typeof ctx.getTransform === 'function' ? ctx.getTransform().a : 1) || 1);
  const tracePoly = (pts) => {
    let last = pts[pts.length - 1], isCut = false;
    pts.forEach((p, k) => {
      if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
      isCut ||= Math.abs(p.x - last.x) < shortSide && Math.abs(p.y - last.y) < shortSide;
      last = p;
    });
    ctx.closePath();
    if (isCut) { ctx.moveTo(last.x, last.y); ctx.closePath(); }
  };

  const paperPattern = (!showWireframe && !showXRay && paperTexture) ? getPaperPattern(ctx) : null;
  const motifPattern = (!showWireframe && !showXRay && paperPatternId && paperPatternId !== 'washi')
    ? getMotifPattern(ctx, paperPatternId)
    : null;
  const motifScale = paperPatternId === 'gradient' ? 1.0 : (paperPatternId === 'asanoha' ? 1.55 : 2.1);
  const customFrontPat = (!showWireframe && !showXRay && customFrontTex) ? getCustomTexPattern(ctx, customFrontTex) : null;
  const customBackPat = (!showWireframe && !showXRay && customBackTex) ? getCustomTexPattern(ctx, customBackTex) : null;
  // Heavily folded models (hundreds of faces) switch to a lighter material pass so orbiting
  // stays smooth: one texture pass over the whole silhouette, no per-face edge shading, and
  // a single, tighter contact shadow.
  const MatrixCtor = typeof DOMMatrix !== 'undefined' ? DOMMatrix : null;
  const heavyModel = paperItems.length > 240;
  const paperMaterial = !showWireframe && !showXRay && paperTexture && !heavyModel;

  // Screen-space direction toward the key light (for emboss lips & rim highlights)
  const keyCam = worldToCamera(add(cam.eye, studioLights.keyLight), { ...cam, shift: 0, zoom: 1 });
  const keyLen = Math.hypot(keyCam.x, keyCam.y) || 1;
  const lightDirX = keyCam.x / keyLen;
  const lightDirY = -keyCam.y / keyLen;
  const lightOffX = -lightDirX * 0.7;
  const lightOffY = -lightDirY * 0.7;

  const drawPaperEdgeShading = (it) => {
    if (it.isSpine || it.origFace.bent) return;
    const pts = it.scrPts;
    const n = pts.length;
    const ridges = it.ridgeEdges;
    if (!ridges) return;
    let any = false;
    for (let e = 0; e < n; e++) {
      if (ridges[e]) { any = true; break; }
    }
    if (!any) return;
    let cx = 0, cy = 0;
    for (let k = 0; k < n; k++) { cx += pts[k].x; cy += pts[k].y; }
    cx /= n; cy /= n;
    const pxPerUnit = it.avgScale || 200;
    // Faces seen nearly edge-on get no bands (they would smear)
    const facing = Math.abs(it.camNormal ? it.camNormal.z : 1);
    if (facing < 0.25) return;
    const ridgeW = Math.max(1.4, Math.min(3.8, pxPerUnit * 0.010)) * facing;

    ctx.save();
    ctx.beginPath();
    tracePoly(pts);
    ctx.clip();
    for (let e = 0; e < n; e++) {
      if (!ridges[e]) continue;
      const a = pts[e], b = pts[(e + 1) % n];
      const ex = b.x - a.x, ey = b.y - a.y;
      const el = Math.hypot(ex, ey);
      if (el < 4) continue;
      let nx = -ey / el, ny = ex / el;
      const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
      if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }
      const g = ctx.createLinearGradient(mx, my, mx + nx * ridgeW, my + ny * ridgeW);
      const lightDot = -(nx * lightDirX + ny * lightDirY);
      if (lightDot > 0) {
        const a0 = (isDark ? 0.06 : 0.13) * (0.35 + 0.65 * lightDot);
        g.addColorStop(0, `rgba(255,253,248,${a0.toFixed(3)})`);
        g.addColorStop(1, 'rgba(255,253,248,0)');
      } else {
        const a0 = (isDark ? 0.14 : 0.085) * (0.35 + 0.65 * (-lightDot));
        g.addColorStop(0, `rgba(42,28,16,${a0.toFixed(3)})`);
        g.addColorStop(1, 'rgba(42,28,16,0)');
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x + nx * ridgeW, b.y + ny * ridgeW);
      ctx.lineTo(a.x + nx * ridgeW, a.y + ny * ridgeW);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
    }
    ctx.restore();
  };

  const signedArea = (pts) => pts.reduce((sum, a, k) => sum + a.x * pts[(k + 1) % pts.length].y - pts[(k + 1) % pts.length].x * a.y, 0) / 2;

  const drawFlapShadow = () => {
    // Project every lifted face onto the table plane along the (softened) key light.
    // Mostly overhead soft-box light with a hint of the key direction: the shadow sits
    // under the flap and its penumbra widens with height, so it always reads on the sheet.
    const key = studioLights.keyLight;
    const L = norm(add(scale(key, 0.55), v3(0, 0, eyeSideZ)));
    if (Math.abs(L.z) < 0.15) return;
    const shadowPolys = [];
    for (const it of liftedItems) {
      if (it.isSpine) continue;
      const src = it.worldPts;
      const proj = [];
      let ok = true;
      let hSum = 0;
      for (let k = 0; k < src.length; k++) {
        const p = src[k];
        const tt = p.z / L.z;
        const sp = v3(p.x - L.x * tt, p.y - L.y * tt, 0);
        const cp = worldToCamera(sp, cam);
        if (cp.z <= 0.1) { ok = false; break; }
        proj.push(projectPoint(cp, width, height));
        hSum += Math.abs(p.z);
      }
      if (!ok) continue;
      const area = signedArea(proj);
      if (Math.abs(area) < 0.25) continue;
      if (area < 0) proj.reverse();
      shadowPolys.push({ pts: proj, h: hSum / src.length, pxPerUnit: it.avgScale || 200, share: it.origFace.scrap ?? 1 });
    }
    if (!shadowPolys.length) return;

    const tf = typeof ctx.getTransform === 'function' ? ctx.getTransform() : { a: 1 };
    const dpr = Math.abs(tf.a) || 1;
    const OFF = 20000;

    ctx.save();
    ctx.beginPath();
    // (all sheets the same way round: fronts and backs that lie on each other would leave holes)
    for (const { scrPts } of restingFlat) tracePoly(signedArea(scrPts) < 0 ? [...scrPts].reverse() : scrPts);
    ctx.clip('nonzero');
    ctx.fillStyle = '#000';
    ctx.shadowOffsetX = OFF * dpr;
    ctx.shadowOffsetY = 0;
    // Higher parts of the flap cast wider, fainter penumbrae (soft-box physics).
    // Bucket by height so stacked layers don't double-darken, one blur per bucket.
    const buckets = new Map();
    for (const sp of shadowPolys) {
      const hPx = sp.h * sp.pxPerUnit;
      const key = `${Math.min(7, Math.floor(hPx / 14))} ${sp.share}`;
      let bk = buckets.get(key);
      if (!bk) { bk = { polys: [], hPx: 0, n: 0, share: sp.share }; buckets.set(key, bk); }
      bk.polys.push(sp.pts);
      bk.hPx += hPx;
      bk.n++;
    }
    for (const bk of buckets.values()) {
      const hPx = bk.hPx / bk.n;
      const blurCss = Math.max(2, Math.min(44, 2 + hPx * 0.6));
      const alpha = Math.max(0.12, Math.min(0.34, 0.34 * Math.exp(-hPx / 190))) * bk.share;
      ctx.shadowColor = isDark ? `rgba(0,0,0,${Math.min(0.6, alpha * 1.9)})` : `rgba(48,30,16,${alpha})`;
      ctx.shadowBlur = blurCss * dpr;
      ctx.beginPath();
      for (const poly of bk.polys) {
        ctx.moveTo(poly[0].x - OFF, poly[0].y);
        for (let k = 1; k < poly.length; k++) ctx.lineTo(poly[k].x - OFF, poly[k].y);
        ctx.closePath();
      }
      ctx.fill('nonzero');
    }
    ctx.restore();
  };

  if (showWireframe) {
    for (let i = 0; i < sorted.length; i++) {
      const it = sorted[i];
      ctx.beginPath();
      tracePoly(it.scrPts);
      ctx.fillStyle = it.frontFacing
        ? 'rgba(207, 68, 54, 0.16)'
        : 'rgba(180, 170, 155, 0.14)';
      ctx.fill();
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.65)' : 'rgba(40,35,30,0.65)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
  } else if (showXRay) {
    // Translucent X-Ray pass: reveals inner tucked flaps, hidden pockets & multi-layer seams
    ctx.save();
    for (let i = 0; i < sorted.length; i++) {
      const it = sorted[i];
      if (it.isSpine) continue;
      ctx.beginPath();
      tracePoly(it.scrPts);
      ctx.globalAlpha = it.frontFacing ? 0.42 : 0.36;
      ctx.fillStyle = it.shaded.fill;
      ctx.fill();

      // Crisp layer outlines so overlapping sheets remain unmistakably distinct
      ctx.globalAlpha = 0.85;
      const pts = it.scrPts;
      const kinds = it.edgeKinds || [];
      for (let e = 0; e < pts.length; e++) {
        const k = kinds[e];
        if (it.seamEdges?.[e]) continue;
        const a = pts[e], b = pts[(e + 1) % pts.length];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        if (k === 'crease') {
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = isDark ? 'rgba(226,232,240,0.42)' : 'rgba(41,37,36,0.34)';
          ctx.lineWidth = 0.85;
        } else if (k === 'fold') {
          ctx.setLineDash([]);
          ctx.strokeStyle = isDark ? 'rgba(94,234,212,0.88)' : 'rgba(13,148,136,0.86)';
          ctx.lineWidth = 1.45;
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.72)' : 'rgba(41,37,36,0.62)';
          ctx.lineWidth = 1.05;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
  } else {
    /**
     * Round paper is one piece, however many it is drawn in: only its edges throw a shadow, and none on `beside`, what is painted
     * of the same sheet already. (What throws it is drawn far off.)
     */
    const drawRimShadow = (its, beside) => {
      const isRim = (kind) => kind === 'border' || kind === 'fold', seen = its.filter(it => !it.isHidden && it.edgeKinds.some(isRim));
      if (!seen.length) return;
      const dprS = Math.abs(typeof ctx.getTransform === 'function' ? ctx.getTransform().a : 1) || 1, far = 4 * width + 100;
      ctx.save();
      if (beside.length) {
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        for (const it of beside) tracePoly(it.scrPts);
        ctx.clip('evenodd');
      }
      ctx.beginPath();
      for (const { scrPts: pts, edgeKinds } of seen) pts.forEach((a, e) => {
        if (!isRim(edgeKinds[e])) return;
        const b = pts[(e + 1) % pts.length];
        ctx.moveTo(a.x - far, a.y);
        ctx.lineTo(b.x - far, b.y);
      });
      ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(42, 28, 16, 0.26)';
      ctx.shadowBlur = 5 * dprS;
      ctx.shadowOffsetX = (far + 1.3) * dprS;
      ctx.shadowOffsetY = 1.9 * dprS;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.restore();
    };
    /** Where round paper is only cut to bend, nothing of what lies below may shine through. */
    const sealSeams = ({ scrPts: pts, edgeKinds }, colour) => {
      const isSeam = (e) => edgeKinds[e] === 'smooth' || edgeKinds[e] === 'crease', n = pts.length;
      ctx.beginPath();
      pts.forEach((a, e) => {
        if (!isSeam(e)) return;
        // (up to the edge of the paper, whose line goes on past the seam)
        const b = pts[(e + 1) % n], short = 0.9 / Math.max(1.8, Math.hypot(b.x - a.x, b.y - a.y)), from = isSeam((e + n - 1) % n) ? 0 : short, to = isSeam((e + 1) % n) ? 1 : 1 - short;
        ctx.moveTo(a.x + (b.x - a.x) * from, a.y + (b.y - a.y) * from);
        ctx.lineTo(a.x + (b.x - a.x) * to, a.y + (b.y - a.y) * to);
      });
      ctx.strokeStyle = colour;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.beginPath();
      tracePoly(pts);
    };
    const paintSheets = (drawSeq) => {
      markHiddenSheets(drawSeq);
      const rounds = []; // the parts of round sheets painted so far
      let idx = 0;
      while (idx < drawSeq.length) {
        const first = drawSeq[idx];
        if (first.isShadowMarker) {
          if (showShadow) drawFlapShadow();
          idx++;
          continue;
        }
        if (first.isSpine) {
          ctx.beginPath();
          tracePoly(first.scrPts);
          ctx.fillStyle = first.shaded.fill;
          ctx.fill();
          ctx.strokeStyle = first.shaded.fill;
          ctx.lineWidth = 0.25;
          ctx.stroke();
          idx++;
          continue;
        }

        // Group contiguous coplanar faces on the same layer into ONE flap island (a round sheet is one, whichever way its pieces lean)
        const isRound = !!first.origFace.ups, firstLayerBin = Math.round(first.layerKey * 10);
        let end = idx + 1;
        while (end < drawSeq.length) {
          const nxt = drawSeq[end];
          if (nxt.isSpine || nxt.isShadowMarker) break;
          if (isRound ? !isOneSheet(nxt, first) : Math.round(nxt.layerKey * 10) !== firstLayerBin || nxt.frontFacing !== first.frontFacing || dot(nxt.worldNormal, first.worldNormal) < 0.985) break;
          end++;
        }

        // Pass 4a: Unified inter-flap contact shadow (zero shadow across internal flat creases!)
        //          Lifted flaps get a projected table shadow instead, and smoothly bent
        //          strips never cast one onto their own neighbouring strips.
        const isRaised = first.layerKey > minPaperLayerKey + 0.05;
        const tilt = 1 - Math.abs(first.worldNormal.z);
        const isTilted = tilt > 0.04;
        const isLiftedGroup = !!liftedSet && liftedSet.has(first);
        let groupArea = 0;
        if (heavyModel) {
          for (let r = idx; r < end; r++) groupArea += (drawSeq[r].maxX - drawSeq[r].minX) * (drawSeq[r].maxY - drawSeq[r].minY);
        }
        if (isRound) {
          const its = drawSeq.slice(idx, end);
          if (showShadow && (isRaised || its.some(it => Math.abs(it.worldNormal.z) < 0.96))) {
            const isNear = (a) => its.some(b => a.maxX > b.minX - 8 && a.minX < b.maxX + 8 && a.maxY > b.minY - 8 && a.minY < b.maxY + 8);
            drawRimShadow(its, rounds.filter(part => isOneSheet(part[0], first)).flat().filter(isNear));
          }
          rounds.push(its);
        } else if (showShadow && (isRaised || isTilted) && !first.isBendStrip && !isLiftedGroup && (!heavyModel || groupArea > 120)) {
          ctx.save();
          ctx.beginPath();
          for (let r = idx; r < end; r++) tracePoly(drawSeq[r].scrPts);
          // Stacked flaps never lie perfectly flat on real paper: a soft contact shadow
          // plus a tighter occlusion line under the free edges sells the layer thickness.
          const dprS = Math.abs(typeof ctx.getTransform === 'function' ? ctx.getTransform().a : 1) || 1;
          const stackLift = Math.min(2.2, Math.max(0, (first.layerKey - minPaperLayerKey) * 0.14));
          ctx.shadowColor = isDark
            ? (isTilted ? 'rgba(0, 0, 0, 0.45)' : 'rgba(0, 0, 0, 0.40)')
            : (isTilted ? 'rgba(42, 28, 16, 0.22)' : 'rgba(42, 28, 16, 0.22)');
          ctx.shadowBlur = heavyModel ? 0 : (isTilted ? (4.4 + tilt * 6.4) : (4.8 + stackLift * 1.4)) * dprS;
          if (heavyModel) ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.30)' : 'rgba(42, 28, 16, 0.13)';
          ctx.shadowOffsetX = (isTilted ? (1.3 + tilt * 2.6) : (1.1 + stackLift * 0.65)) * dprS;
          ctx.shadowOffsetY = (isTilted ? (1.9 + tilt * 3.6) : (1.7 + stackLift * 0.85)) * dprS;
          ctx.fillStyle = first.shaded.fill;
          ctx.fill();
          if (!isTilted && !heavyModel) {
            ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(42, 28, 16, 0.20)';
            ctx.shadowBlur = 1.4 * dprS;
            ctx.shadowOffsetX = 0.5 * dprS;
            ctx.shadowOffsetY = 0.8 * dprS;
          }
          ctx.fillStyle = first.shaded.fill;
          ctx.fill();
          ctx.restore();
        }

        // Pass 4b: Subtle satin key-light paper fill + decorative motif + washi fibre texture + seam seal
        const sheetsDone = new Set();
        for (let r = idx; r < end; r++) {
          const it = drawSeq[r];
          // (a hidden strip of a bend would only tinge the seams of those in front of it)
          if (it.isHidden && it.isBendStrip) continue;
          // The pieces that a cut sheet comes in are filled as one: no light line shows where they meet
          const isInPieces = !!it.sheetBox && !it.isHidden;
          if (isInPieces && sheetsDone.has(it.shaded)) continue;
          if (isInPieces) sheetsDone.add(it.shaded);
          const whole = isInPieces ? drawSeq.slice(r, end).filter(q => q.shaded === it.shaded && !q.isHidden) : [it];
          const { face: sheetFace, at: sheetPts } = whole.length > 1 ? cornersOfPieces(whole) : { face: it.origFace, at: it.scrPts };
          ctx.beginPath();
          for (const q of whole) tracePoly(q.scrPts);
          const { across } = it.shaded, { minX, minY, maxX, maxY } = isInPieces ? it.sheetBox : it;
          const spanW = maxX - minX;
          const spanH = maxY - minY;
          if (across?.all && !it.isHidden) {
            ctx.fillStyle = across.all;
          } else if (across && !it.isHidden) {
            const grad = ctx.createLinearGradient(...across.from, ...across.to);
            grad.addColorStop(0, across.dark);
            grad.addColorStop(1, across.bright);
            ctx.fillStyle = grad;
          } else if (!it.origFace.ups && !it.isBendStrip && !it.isHidden && (spanW > 10 || spanH > 10)) {
            const grad = ctx.createLinearGradient(minX, minY, maxX, maxY);
            grad.addColorStop(0, it.shaded.fillLight);
            grad.addColorStop(0.52, it.shaded.fill);
            grad.addColorStop(1, it.shaded.fillDark);
            ctx.fillStyle = grad;
          } else {
            ctx.fillStyle = it.shaded.fill;
          }
          ctx.fill();
          // Micro same-color seal eliminates Canvas 2D anti-aliasing seams between coplanar triangles
          ctx.strokeStyle = (across && !it.isHidden) || isInPieces ? ctx.fillStyle : it.shaded.fill;
          ctx.lineWidth = it.isBendStrip ? 0.9 : 0.55;
          ctx.stroke();
          if (it.isHidden) continue;
          if (it.origFace.ups) sealSeams(it, ctx.strokeStyle);

          const activeCustomTex = it.frontFacing ? customFrontTex : customBackTex;
          const activeCustomPat = it.frontFacing ? customFrontPat : customBackPat;
          if (activeCustomPat && activeCustomTex && MatrixCtor && (spanW > 3 || spanH > 3)) {
            const cw = activeCustomTex.width || activeCustomTex.naturalWidth || 512;
            const ch = activeCustomTex.height || activeCustomTex.naturalHeight || 512;
            const im = faceImageMatrix(sheetFace, sheetPts, cw, ch, !it.frontFacing);
            if (im) {
              try {
                activeCustomPat.setTransform(new MatrixCtor([im.a, im.b, im.c, im.d, im.e, im.f]));
                ctx.save();
                ctx.fillStyle = activeCustomPat;
                ctx.fill();
                // Subtle 3D diffuse lighting overlay so folds stay sculpted over photo paper
                const lit = it.shaded.intensity ?? 1;
                if (lit < 0.99) {
                  const shadeA = Math.min(0.46, Math.max(0, (1 - lit) * 0.62));
                  ctx.fillStyle = `rgba(28, 20, 16, ${shadeA.toFixed(3)})`;
                  ctx.fill();
                } else if (lit > 1.02) {
                  const hlA = Math.min(0.24, Math.max(0, (lit - 1) * 0.55));
                  ctx.fillStyle = `rgba(255, 252, 246, ${hlA.toFixed(3)})`;
                  ctx.fill();
                }
                ctx.restore();
              } catch { /* ignore */ }
            }
          } else if (motifPattern && it.frontFacing && MatrixCtor && (spanW > 3 || spanH > 3)) {
            // Decorative craft paper motif (applied to front colored side so back white side stays clean!)
            const mm = faceTextureMatrixWithScale(sheetFace, sheetPts, motifScale);
            if (mm) {
              try {
                motifPattern.setTransform(new MatrixCtor([mm.a, mm.b, mm.c, mm.d, mm.e, mm.f]));
                ctx.save();
                ctx.globalAlpha *= 0.92;
                ctx.fillStyle = motifPattern;
                ctx.fill();
                ctx.restore();
              } catch { /* ignore */ }
            }
          }

          if (paperPattern && MatrixCtor && !heavyModel && (spanW > 3 || spanH > 3)) {
            const m = faceTextureMatrix(sheetFace, sheetPts);
            if (m) {
              try {
                paperPattern.setTransform(new MatrixCtor([m.a, m.b, m.c, m.d, m.e, m.f]));
                ctx.save();
                ctx.globalCompositeOperation = 'soft-light';
                ctx.globalAlpha *= it.frontFacing ? 0.9 : 0.75;
                ctx.fillStyle = paperPattern;
                ctx.fill();
                ctx.restore();
              } catch {
                // Pattern transforms unsupported: plain satin paper is fine
              }
            }
          }
        }

        // Pass 4b': Subtle micro-radius light roll-off along folded ridges only
        if (paperMaterial) {
          for (let r = idx; r < end; r++) {
            if (!drawSeq[r].isHidden) drawPaperEdgeShading(drawSeq[r]);
          }
        }

        // Pass 4c: Physically distinct fine edge strokes (embossed crease vs natural cut edge vs open fold hinge)
        let hasCrease = false, hasBorder = false, hasFold = false;
        ctx.beginPath();
        for (let r = idx; r < end; r++) {
          const it = drawSeq[r];
          if (it.isHidden && it.isBendStrip) continue;
          const pts = it.scrPts;
          const kinds = it.edgeKinds;
          for (let e = 0; e < pts.length; e++) {
            const k = kinds[e];
            if (it.seamEdges?.[e]) continue;
            if (k === 'crease') {
              hasCrease = true;
              const a = pts[e], b = pts[(e + 1) % pts.length];
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
            } else if (k === 'border') {
              hasBorder = true;
            } else if (k === 'fold') {
              hasFold = true;
            }
          }
        }
        if (hasCrease) {
          // Pressed-in crease memory: soft dark groove + a light lip offset toward the light
          ctx.strokeStyle = first.shaded.creaseStroke;
          ctx.lineWidth = 0.85;
          ctx.stroke();
          if (paperMaterial) {
            ctx.save();
            ctx.translate(lightOffX, lightOffY);
            ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(255,252,245,0.30)';
            ctx.lineWidth = 0.65;
            ctx.stroke();
            ctx.restore();
          }
        }

        if (hasBorder) {
          const openLipEdges = [];
          const checkOpenLips = (paperMaterial || showShadow) && isRaised && !heavyModel && !inked;
          ctx.beginPath();
          for (let r = idx; r < end; r++) {
            const it = drawSeq[r];
            if (it.isHidden && it.isBendStrip) continue;
            const pts = it.scrPts;
            const kinds = it.edgeKinds;
            let cx = 0, cy = 0;
            if (checkOpenLips) {
              for (let k = 0; k < pts.length; k++) { cx += pts[k].x; cy += pts[k].y; }
              cx /= pts.length; cy /= pts.length;
            }
            for (let e = 0; e < pts.length; e++) {
              if (kinds[e] === 'border') {
                const a = pts[e], b = pts[(e + 1) % pts.length];
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                if (checkOpenLips) {
                  const ex = b.x - a.x, ey = b.y - a.y;
                  const el = Math.hypot(ex, ey);
                  if (el >= 6) {
                    let outX = -ey / el, outY = ex / el;
                    const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
                    if ((mx - cx) * outX + (my - cy) * outY < 0) { outX = -outX; outY = -outY; }
                    // Test if a lower paper layer lies immediately underneath this open cut edge
                    const probeInX = mx - outX * 1.4, probeInY = my - outY * 1.4;
                    const probeOutX = mx + outX * 1.8, probeOutY = my + outY * 1.8;
                    let hasLowerUnder = false;
                    for (let pi = 0; pi < paperItems.length; pi++) {
                      const low = paperItems[pi];
                      if (low.layerKey >= it.layerKey - 0.12) continue;
                      if (probeInX >= low.minX - 2 && probeInX <= low.maxX + 2 &&
                          probeInY >= low.minY - 2 && probeInY <= low.maxY + 2 &&
                          (pointInScrPoly(probeInX, probeInY, low.scrPts) || pointInScrPoly(probeOutX, probeOutY, low.scrPts))) {
                        hasLowerUnder = true;
                        break;
                      }
                    }
                    // (that of a sheet underneath another one ends where its edge ends: many of them would make a dot)
                    const alongX = it.isHidden ? ex / el : 0, alongY = it.isHidden ? ey / el : 0;
                    if (hasLowerUnder) openLipEdges.push({ a, b, outX, outY, alongX, alongY });
                  }
                }
              }
            }
          }
          ctx.strokeStyle = inked ? INK : first.shaded.borderStroke;
          ctx.lineWidth = inked ? 1 : 0.45;
          ctx.stroke();

          // Open stacked-sheet Contact AO + crisp paper-core cut rim (distinguishes open flaps from smooth folded spines!)
          if (openLipEdges.length > 0) {
            const thickMul = activeMaterial.thicknessMul || 1.0;
            ctx.save();
            ctx.lineCap = 'round';
            // 1. Warm dark inter-sheet separation shadow slightly outside/below the open cut lip
            ctx.beginPath();
            for (let k = 0; k < openLipEdges.length; k++) {
              const { a, b, outX, outY, alongX, alongY } = openLipEdges[k];
              const ox = outX * 1.05 * thickMul, oy = outY * 1.05 * thickMul;
              ctx.moveTo(a.x + ox + alongX, a.y + oy + alongY);
              ctx.lineTo(b.x + ox - alongX, b.y + oy - alongY);
            }
            ctx.strokeStyle = isDark ? 'rgba(0, 0, 0, 0.44)' : 'rgba(38, 22, 12, 0.23)';
            ctx.lineWidth = 1.65 * thickMul;
            ctx.stroke();

            // 2. Crisp paper-core cut-edge highlight right along the top sheet's open edge
            ctx.beginPath();
            for (let k = 0; k < openLipEdges.length; k++) {
              const { a, b, outX, outY } = openLipEdges[k];
              const ox = -outX * 0.35, oy = -outY * 0.35;
              ctx.moveTo(a.x + ox, a.y + oy);
              ctx.lineTo(b.x + ox, b.y + oy);
            }
            ctx.strokeStyle = isDark ? 'rgba(255, 250, 240, 0.20)' : 'rgba(255, 253, 247, 0.62)';
            ctx.lineWidth = 0.95;
            ctx.stroke();
            ctx.restore();
          }
        }

        if (hasFold) {
          ctx.save();
          ctx.beginPath();
          for (let r = idx; r < end; r++) {
            const it = drawSeq[r];
            if (it.isHidden && it.isBendStrip) continue;
            const pts = it.scrPts;
            const kinds = it.edgeKinds;
            for (let e = 0; e < pts.length; e++) {
              if (kinds[e] === 'fold') {
                if (it.hasCurvedSpine && it.hasCurvedSpine[e]) continue;
                const a = pts[e], b = pts[(e + 1) % pts.length];
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
              }
            }
          }
          ctx.globalAlpha *= inked ? 1 : 0.48;
          ctx.strokeStyle = inked ? INK : first.shaded.foldStroke;
          ctx.lineWidth = inked ? 1 : 0.6;
          ctx.stroke();
          ctx.restore();
        }

        idx = end;
      }
    };
    // Sheets in front of the one that was picked turn sheer, so it can be seen and followed
    const seen = new Map();
    const isSheer = !(sheer?.k > 0.02 && sheer.uvs?.length) ? null : (it) => {
      const f = it.origFace;
      if (!f?.uvs) return false;
      if (!seen.has(f)) {
        const c = { x: 0, y: 0 };
        f.uvs.forEach(q => { c.x += q.u / f.uvs.length; c.y += q.v / f.uvs.length; });
        seen.set(f, sheer.uvs.some(poly => pointInScrPoly(c.x, c.y, poly.map(q => ({ x: q.u, y: q.v })))));
      }
      return seen.get(f);
    };
    const solid = (seq) => (isSheer ? seq.filter(it => it.isShadowMarker || !isSheer(it)) : seq);
    /** Without those that lie wholly under others: they would shine through where paper fades. */
    const onTop = (its) => its.filter(({ isSpine, scrPts }, i) => {
      const x = scrPts.reduce((sum, p) => sum + p.x, 0) / scrPts.length, y = scrPts.reduce((sum, p) => sum + p.y, 0) / scrPts.length;
      const isCovered = (p) => its.slice(i + 1).some(q => !q.isSpine && pointInScrPoly(p.x, p.y, q.scrPts));
      return !isSpine && ![{ x, y }, ...scrPts.map(p => ({ x: p.x + (x - p.x) * 0.15, y: p.y + (y - p.y) * 0.15 }))].every(isCovered);
    });
    /** What was cut off goes over the line it was cut along and fades on its way. */
    const paint = (seq) => {
      const shareOf = (it) => it.origFace?.scrap;
      for (let from = 0, to; from < seq.length; from = to) {
        const share = shareOf(seq[from]);
        for (to = from + 1; to < seq.length && shareOf(seq[to]) === share;) to++;
        if (share !== undefined && liftedSet?.has(seq[from]) && showGuides && !isCutDrawn) {
          drawCutLines(ctx, width, height, cam, frameData, paperItems, isDark);
          isCutDrawn = true;
        }
        ctx.save();
        ctx.globalAlpha *= share ?? 1;
        paintSheets(share < 1 ? onTop(seq.slice(from, to)) : scraps.length ? seq.slice(from, to) : seq);
        ctx.restore();
      }
    };
    paint(solid(drawSeq));
    for (const { region, items } of sorted.patches || []) {
      ctx.save();
      ctx.beginPath();
      tracePoly(region);
      ctx.clip();
      paint(solid(items));
      ctx.restore();
    }
    if (isSheer) {
      ctx.save();
      for (const it of paperItems) {
        if (!isSheer(it)) continue;
        ctx.beginPath();
        tracePoly(it.scrPts);
        ctx.globalAlpha = 1 - 0.86 * sheer.k;
        ctx.fillStyle = it.shaded.fill;
        ctx.fill();
        ctx.globalAlpha = 1 - 0.5 * sheer.k;
        ctx.lineWidth = 1;
        ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.5)' : 'rgba(41, 37, 36, 0.42)';
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 4c'. Heavy models: a single fibre-texture pass over the whole visible paper silhouette
  if (heavyModel && paperPattern && !showWireframe && !showXRay) {
    try {
      paperPattern.setTransform(new (typeof DOMMatrix !== 'undefined' ? DOMMatrix : Object)([1.6, 0, 0, 1.6, 0, 0]));
    } catch { /* ignore */ }
    ctx.save();
    ctx.beginPath();
    for (const it of paperItems) {
      const pts = it.scrPts;
      let a2 = 0;
      for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; a2 += a.x * b.y - b.x * a.y; }
      const ordered = a2 < 0 ? pts.slice().reverse() : pts;
      ctx.moveTo(ordered[0].x, ordered[0].y);
      for (let k = 1; k < ordered.length; k++) ctx.lineTo(ordered[k].x, ordered[k].y);
      ctx.closePath();
    }
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = paperPattern;
    ctx.fill('nonzero');
    ctx.restore();
  }

  // 4d. Physical 3D surface crease scars (unfolded & pre-creased fiber embossing, plus imported .fold dashed patterns)
  if (Array.isArray(frameData?.creases) && frameData.creases.length > 0 && !showWireframe && !showXRay) {
    const hasImported = frameData.creases.some(c => c && c.imported);
    // (on round paper they are edges of the pieces it is drawn in)
    const showNaturalScars = paperMaterial && !faces.some(f => f.ups) && frameData.creases.some(c => c && !c.imported);

    if (hasImported) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const cr of frameData.creases) {
        if (!cr || !cr.imported) continue;
        const segs = projectCreaseUVTo3DSegments(cr, faces, layerThick);
        const isM = cr.type === 'mountain';
        ctx.setLineDash(cr.isFlat ? [] : isM ? [8, 4, 2, 4] : [6, 5]);
        ctx.strokeStyle = cr.isFlat ? 'rgba(120, 113, 108, 0.5)' : isM ? 'rgba(220, 38, 38, 0.72)' : 'rgba(37, 99, 235, 0.72)';
        ctx.lineWidth = cr.isFlat ? 1 : 1.6;
        for (const seg of segs) {
          const c1 = worldToCamera(seg.p1, cam);
          const c2 = worldToCamera(seg.p2, cam);
          if (c1.z <= 0.1 || c2.z <= 0.1) continue;
          const s1 = projectPoint(c1, width, height);
          const s2 = projectPoint(c2, width, height);
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(s2.x, s2.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    if (showNaturalScars && frameData.creases.length <= 64) {
      const activeStructSegs = [];
      for (let i = 0; i < paperItems.length; i++) {
        const it = paperItems[i];
        const pts = it.scrPts;
        const kinds = it.edgeKinds || [];
        for (let e = 0; e < pts.length; e++) {
          if (kinds[e] === 'fold' || kinds[e] === 'border') {
            activeStructSegs.push([pts[e], pts[(e + 1) % pts.length]]);
          }
        }
      }
      // (a ridge of cut paper comes in pieces: the crease is left out along each of them)
      const onEdges = (a, b) => {
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, near = 4.2;
        return activeStructSegs.flatMap((edge) => {
          if (edge.some(p => Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) > near * len)) return [];
          const [from, to] = edge.map(p => ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len)).sort((s, t) => s - t);
          return (to - from) * len < 6 ? [] : [[from - near / len, to + near / len]];
        });
      };
      // A crease shows where nothing that was painted after its own sheet lies over it
      const paintedAt = new Map(paperItems.map((it, i) => [it.origFace, i]));
      const memScale = Math.min(1.65, Math.max(0.55, (activeMaterial.creaseMemoryDeg || 5.5) / 5.5));
      ctx.save();
      ctx.lineCap = 'round';
      for (const cr of frameData.creases) {
        if (!cr || cr.imported) continue;
        const laid = projectCreaseUVTo3DSegments(cr, faces, layerThick), segs = (isCutApart ? joinStretches(laid, paintedAt) : laid).flatMap(seg => {
          const c1 = worldToCamera(seg.p1, cam), c2 = worldToCamera(seg.p2, cam);
          if (c1.z <= 0.1 || c2.z <= 0.1) return [];
          const a = projectPoint(c1, width, height), b = projectPoint(c2, width, height), at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
          const seen = stretchesInSight(a, b, paperItems, paintedAt.get(seg.face));
          return (isCutApart ? leftOf(seen, onEdges(a, b)) : seen).map(([from, to]) => ({ s1: at(from), s2: at(to), face: seg.face }));
        });
        for (const { s1, s2, face } of segs) {
          // (a groove on the front of a sheet is a ridge on its back)
          const item = paperItems[paintedAt.get(face)];
          const effMtn = cr.front && item ? (cr.front === 'mountain') === item.frontFacing : (cr.type === 'mountain') === (viewSideZ >= 0);
          const dx = s2.x - s1.x, dy = s2.y - s1.y;
          const sLen = Math.hypot(dx, dy);
          if (sLen < 8) continue;

          let onStruct = false;
          for (let k = 0; k < activeStructSegs.length; k++) {
            const [ea, eb] = activeStructSegs[k];
            if (distToSegmentSq2D(s1.x, s1.y, ea.x, ea.y, eb.x, eb.y) < 18 &&
                distToSegmentSq2D(s2.x, s2.y, ea.x, ea.y, eb.x, eb.y) < 18) {
              onStruct = true;
              break;
            }
          }
          if (onStruct) continue;

          // Orient normal (nx, ny) toward the studio key light
          let nx = -dy / sLen, ny = dx / sLen;
          if (nx * lightDirX + ny * lightDirY < 0) { nx = -nx; ny = -ny; }

          // Mountain = convex ridge poking toward viewer (lit side bright, shadow side dark)
          // Valley   = concave groove pressed away (near lip shaded, far inner lip catches light)
          const hlSign = effMtn ? 0.85 : -0.85;
          const shSign = effMtn ? -0.85 : 0.45;
          const share = face.scrap ?? 1, shAlpha = Math.min(0.42, (isDark ? 0.30 : 0.19) * memScale) * share;
          const hlAlpha = Math.min(0.55, (isDark ? 0.16 : 0.36) * memScale) * share;

          ctx.beginPath();
          ctx.moveTo(s1.x + nx * shSign, s1.y + ny * shSign);
          ctx.lineTo(s2.x + nx * shSign, s2.y + ny * shSign);
          ctx.strokeStyle = isDark ? `rgba(0, 0, 0, ${shAlpha.toFixed(3)})` : `rgba(52, 34, 20, ${shAlpha.toFixed(3)})`;
          ctx.lineWidth = effMtn ? 1.25 : 1.45;
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(s1.x + nx * hlSign, s1.y + ny * hlSign);
          ctx.lineTo(s2.x + nx * hlSign, s2.y + ny * hlSign);
          ctx.strokeStyle = `rgba(255, 252, 244, ${hlAlpha.toFixed(3)})`;
          ctx.lineWidth = 1.05;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  return { layerThick, viewSideZ, paperItems, isCutDrawn };
}

/** Everything about the sheets and their creases that shows, as one list of numbers. */
function paperNumbers({ faces = [], creases = [], cuts = [] }) {
  const out = [faces.length, creases.length, cuts.length];
  for (const f of faces) {
    const up = f.up || Z_AXIS, uv = f.uvs?.[0];
    out.push(f.pts.length, f.layer || 0, up.x, up.y, up.z, uv?.u ?? -1, uv?.v ?? -1, (f.bothColored ? 1 : 0) + (f.bendStrip ? 2 : 0) + (f.smoothEdges ? 4 : 0));
    for (const p of f.pts) out.push(p.x, p.y, p.z || 0);
  }
  for (const c of creases) out.push(c.u1, c.v1, c.u2, c.v2, (c.front || c.type) === 'mountain' ? 1 : 0, (c.imported ? 1 : 0) + (c.isFlat ? 2 : 0));
  for (const c of cuts) out.push(c.u1, c.v1, c.u2, c.v2);
  return out;
}

/**
 * A sheet at rest looks the same in every picture. Once neither paper nor view has changed for a moment, the
 * painted paper is kept in `keep` and shown again instead of being painted anew, until something moves.
 * (It is painted afresh every few seconds, in case the browser has lost the kept picture.)
 */
function drawPaperAtRest(ctx, width, height, cam, frameData, options, keep) {
  const { width: pw, height: ph } = ctx.canvas;
  const { camera, desk, frontColor, backColor, paperPattern, paperMaterial, isDark, showWireframe, showXRay, showShadow, customFrontTex, customBackTex, sheer, showGuides } = options;
  const view = roundedView([width, height, pw, ph, camera, desk, frontColor, backColor, paperPattern, paperMaterial, isDark, showWireframe, showXRay, showShadow, !!frameData?.isInPieces && showGuides]);
  const paper = paperNumbers(frameData || {});
  const same = !(sheer?.k > 0) && keep.view === view && keep.front === customFrontTex && keep.back === customBackTex && keep.times < 180
    && keep.paper.length === paper.length && keep.paper.every((v, i) => Math.abs(v - paper[i]) < 1e-5);
  if (!same) Object.assign(keep, { view, paper, front: customFrontTex, back: customBackTex, times: 0, marks: null });
  keep.times++;
  if (keep.marks) {
    showPicture(ctx, keep);
    return keep.marks;
  }
  const marks = drawPaper(ctx, width, height, cam, frameData, options);
  if (keep.times > 3) {
    keepPicture(ctx, keep);
    keep.marks = marks;
  }
  return marks;
}

/**
 * Render a 3D origami frame onto a CanvasRenderingContext2D.
 */
export function renderOrigami3D(ctx, width, height, frameData, options = {}) {
  const {
    camera = { yaw: 0.4, pitch: 0.38, distance: 4.6, target: v3(0, 0, 0) },
    isDark = false,
    showGuides = true,
    freeOverlay = null,
    practiceOverlay = null,
    coachMark = null,
    hudOverlay = null,
    creaseFlash = null,
    highlightedCrease = null,
    showKawasaki = false,
    kawasakiData = null,
    keep = null, // where the app's own stage keeps the picture of a sheet at rest
  } = options;

  const cam = buildCamera(camera.yaw, camera.pitch, camera.distance, camera.target || v3(0, 0, 0), camera.shift || 0, camera.spin || 0, camera.zoom || 1);
  const faces = frameData?.faces || [];
  const { layerThick, viewSideZ, paperItems, isCutDrawn } = keep
    ? drawPaperAtRest(ctx, width, height, cam, frameData, options, keep)
    : drawPaper(ctx, width, height, cam, frameData, options);

  // 4e. Fresh-crease "press" flash: a soft sheen that sweeps along a crease the
  //     moment a fold is pressed flat (like running a fingernail along it).
  if (creaseFlash && creaseFlash.segments && creaseFlash.segments.length) {
    const ft = Math.max(0, Math.min(1, creaseFlash.t || 0));
    ctx.save();
    ctx.lineCap = 'round';
    for (const seg of creaseFlash.segments) {
      const c1 = worldToCamera(seg.p1, cam);
      const c2 = worldToCamera(seg.p2, cam);
      if (c1.z <= 0.1 || c2.z <= 0.1) continue;
      const s1 = projectPoint(c1, width, height);
      const s2 = projectPoint(c2, width, height);
      if (Math.hypot(s2.x - s1.x, s2.y - s1.y) < 4) continue;
      // Pressed crease darkening that fades in and stays subtle
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.strokeStyle = isDark ? `rgba(0,0,0,${0.35 * (1 - ft)})` : `rgba(60,35,20,${0.22 * (1 - ft)})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Travelling sheen
      const grad = ctx.createLinearGradient(s1.x, s1.y, s2.x, s2.y);
      const head = ft * 1.3 - 0.15;
      const stops = [
        [head - 0.28, 0],
        [head - 0.08, 0.55],
        [head, 0.95],
        [head + 0.06, 0],
      ];
      for (const [pos, a] of stops) {
        if (pos < 0 || pos > 1) continue;
        grad.addColorStop(pos, `rgba(255,253,246,${a * (1 - ft * 0.5)})`);
      }
      grad.addColorStop(0, 'rgba(255,253,246,0)');
      grad.addColorStop(1, 'rgba(255,253,246,0)');
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Active Fold Guide Lines (Yoshizawa-Randlett: blue dashed = valley, red dash-dot = mountain)
  const spanOnScreen = ({ span }) => span?.map(p => projectPoint(worldToCamera(p, cam), width, height));
  if (showGuides && !isCutDrawn) drawCutLines(ctx, width, height, cam, frameData, paperItems, isDark);
  if (showGuides && frameData?.guides && frameData.guides.length > 0) {
    ctx.save();
    for (const g of frameData.guides) {
      if (g.type === 'cut') continue;
      const cp1 = worldToCamera(g.p1, cam);
      const cp2 = worldToCamera(g.p2, cam);
      if (cp1.z <= 0.1 || cp2.z <= 0.1) continue;
      const ends = [projectPoint(cp1, width, height), projectPoint(cp2, width, height)];
      const [s1, s2] = lineOverSheets(...ends, paperItems, 12, spanOnScreen(g));
      // Paper that is pushed together leaves the line behind that it was creased along: it fades
      ctx.globalAlpha = Math.max(0, Math.min(1, (shareOnPaper(g, cp1, cp2, ends, [s1, s2], faces) - 0.3) / 0.4));
      if (ctx.globalAlpha === 0) continue;
      drawGuideLine(ctx, s1, s2, viewSideZ >= 0 ? g.type === 'mountain' : g.type !== 'mountain', isDark);
    }
    ctx.restore();
  }

  // 5c. Bidirectional 2D CP <-> 3D crease highlight glow
  if (highlightedCrease) {
    const segs = projectCreaseUVTo3DSegments(highlightedCrease, faces, layerThick);
    if (segs.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const seg of segs) {
        const c1 = worldToCamera(seg.p1, cam);
        const c2 = worldToCamera(seg.p2, cam);
        if (c1.z <= 0.1 || c2.z <= 0.1) continue;
        const s1 = projectPoint(c1, width, height);
        const s2 = projectPoint(c2, width, height);
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
        ctx.lineWidth = 8.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 5d. Kawasaki's Theorem 180° flat-foldability vertex markers in 3D
  if (showKawasaki && kawasakiData && Array.isArray(kawasakiData.vertices) && kawasakiData.vertices.length > 0) {
    ctx.save();
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const kv of kawasakiData.vertices) {
      let wp = null;
      for (const f of faces) {
        const hit = uvPointTo3DOnFace(f, kv.u, kv.v, layerThick);
        if (hit) { wp = hit; break; }
      }
      if (!wp) continue;
      const cp = worldToCamera(wp, cam);
      if (cp.z <= 0.1) continue;
      const sp = projectPoint(cp, width, height);
      const r = kv.valid ? 7.5 : 8.5;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.fillStyle = kv.valid ? 'rgba(22, 163, 74, 0.90)' : 'rgba(220, 38, 38, 0.92)';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(kv.valid ? '✓' : '!', sp.x, sp.y + 0.5);
    }
    ctx.restore();
  }

  // Expose sorted screen-space paper faces for snap occlusion checks in app.js
  cam.paperItems = paperItems;

  // 6. Free Fold Studio interactive overlays (snap points, rubber-band line, side highlight)
  if (freeOverlay) {
    drawFreeStudioOverlay(ctx, width, height, cam, freeOverlay, isDark, layerThick, viewSideZ, paperItems);
  }

  // 6b. Library Interactive Follow-Along Practice overlay (target guide highlight + user trace stroke)
  if (practiceOverlay) {
    drawPracticeOverlay(ctx, width, height, cam, practiceOverlay, isDark, viewSideZ);
  }

  // 6c. First-visit 1-time animated onboarding coachmark on fresh Free Fold paper
  if (coachMark?.hand) {
    drawHandCoachOverlay(ctx, width, height, cam, coachMark, isDark);
  } else if (coachMark) {
    drawCoachMarkOverlay(ctx, width, height, cam, coachMark, isDark);
  }

  // 7. Optional HUD Overlay (used when baking captions into exported GIF frames!)
  if (hudOverlay) {
    drawGifHudOverlay(ctx, width, height, hudOverlay, isDark);
  }

  return cam;
}

/** A line to fold along: blue dashes to the front, red dashes and dots to the back, over a light halo that reads on any paper. */
function drawGuideLine(ctx, s1, s2, isMountain, isDark) {
  ctx.beginPath();
  ctx.setLineDash([]);
  ctx.strokeStyle = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.72)';
  ctx.lineWidth = 4.2;
  ctx.moveTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.stroke();

  ctx.beginPath();
  ctx.setLineDash(isMountain ? [10, 4, 2, 4] : [7, 5]);
  ctx.strokeStyle = isMountain ? '#dc2626' : '#2563eb';
  ctx.lineWidth = 2.2;
  ctx.moveTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** The way a spot of the paper goes: dashes, faint dots where it runs behind the paper, an arrowhead and a ring where it is put down. */
function drawCarryRoute(ctx, whole, isDark, alpha = 1, isAgain = false) {
  const sTo = whole[whole.length - 1], off = (q) => Math.hypot(q.x - sTo.x, q.y - sTo.y), HEAD = 14;
  // (the line goes as far as the arrowhead)
  let cut = whole.length - 1;
  while (cut > 0 && off(whole[cut]) < HEAD) cut--;
  const a = whole[cut], b = whole[cut + 1] || a, k = off(a) > off(b) ? Math.min(1, Math.max(0, (off(a) - HEAD) / (off(a) - off(b)))) : 0;
  const route = [...whole.slice(0, cut + 1), { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, behind: b.behind }], last = route.length - 1;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let i = 0; i < last;) {
    let j = i + 1;
    const behind = route[j].behind;
    while (j < last && route[j + 1].behind === behind) j++;
    const strokeRun = () => {
      ctx.beginPath();
      ctx.moveTo(route[i].x, route[i].y);
      for (let k = i + 1; k < j; k++) ctx.quadraticCurveTo(route[k].x, route[k].y, (route[k].x + route[k + 1].x) / 2, (route[k].y + route[k + 1].y) / 2);
      ctx.lineTo(route[j].x, route[j].y);
      ctx.stroke();
    };
    // Soft contrast halo so the way reads clearly even over red paper
    ctx.setLineDash([]);
    ctx.globalAlpha = alpha * (behind ? 0.42 : 1);
    ctx.strokeStyle = isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(255, 255, 255, 0.86)';
    ctx.lineWidth = behind ? 3.6 : 4.4;
    strokeRun();
    ctx.globalAlpha = alpha * (behind ? 0.7 : 1);
    ctx.setLineDash(behind ? [0.1, 5.5] : [6, 4]);
    ctx.strokeStyle = '#0d9488';
    ctx.lineWidth = behind ? 2.6 : 2.3;
    strokeRun();
    i = j;
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = alpha * (sTo.behind ? 0.6 : 1);

  // Directional arrowhead pointing into the landing ring (paper may swing a little too far and settle back)
  const drawHead = (way, gap) => {
    const to = way[way.length - 1];
    let from = way.length - 1;
    while (from > 0 && Math.hypot(way[from].x - to.x, way[from].y - to.y) < 20) from--;
    const tx = to.x - way[from].x, ty = to.y - way[from].y;
    const tLen = Math.hypot(tx, ty);
    if (tLen < 1) return;
    const tux = tx / tLen, tuy = ty / tLen;
    const tipX = to.x - tux * gap, tipY = to.y - tuy * gap;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - tux * 8 + tuy * 5, tipY - tuy * 8 - tux * 5);
    ctx.lineTo(tipX - tux * 8 - tuy * 5, tipY - tuy * 8 + tux * 5);
    ctx.closePath();
    ctx.fillStyle = '#0d9488';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  };
  drawHead(whole, 8);
  if (isAgain) drawHead([...whole].reverse(), -6); // (and back it goes)

  // Target landing ring
  ctx.beginPath();
  ctx.arc(sTo.x, sTo.y, 7.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(13, 148, 136, 0.16)';
  ctx.fill();
  if (sTo.behind) ctx.setLineDash([3.4, 2.6]);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.strokeStyle = '#0d9488';
  ctx.lineWidth = 1.9;
  ctx.stroke();
  ctx.restore();
}

function drawPracticeOverlay(ctx, width, height, cam, practice, isDark, viewSideZ = 1) {
  const { guides = [], cornerHint = null, strokeStart = null, strokeEnd = null, matched = false, pulsePhase = 0, label = '', called = Infinity, ahead = null, isAgain = false } = practice;
  ctx.save();
  const pulse = 0.5 + 0.5 * Math.sin(pulsePhase * 4.5);
  const onScreen = (p) => ({ ...projectPoint(worldToCamera(p, cam), width, height), behind: isBehindPaper(p, cam, width, height) });

  // In the hand: only what is left of the way, and where it ends
  if (ahead) {
    if (ahead.length > 1) drawCarryRoute(ctx, ahead.map(onScreen), isDark, 0.8, isAgain);
    ctx.restore();
    return;
  }

  // What to fold along. Only one spot glows, the one to take hold of; a line that is traced glows itself
  const isCarried = !!cornerHint?.path && !strokeStart && !matched;
  if (isCarried) {
    for (const g of guides) {
      if (g.type === 'action') continue; // (turned over or pulled open there is no line to fold)
      const [c1, c2] = [g.p1, g.p2].map(p => worldToCamera(p, cam));
      if (c1.z <= 0.1 || c2.z <= 0.1) continue;
      const [s1, s2] = lineOverSheets(projectPoint(c1, width, height), projectPoint(c2, width, height), cam.paperItems || [], 12, g.span?.map(p => projectPoint(worldToCamera(p, cam), width, height)));
      drawGuideLine(ctx, s1, s2, viewSideZ >= 0 ? g.type === 'mountain' : g.type !== 'mountain', isDark);
    }
  }

  // Corner-drag target cue (glowing movable corner + curved trajectory arrow to landing spot)
  if (cornerHint && cornerHint.fromPt && cornerHint.toPt && !strokeStart && !matched) {
    const cFrom = worldToCamera(cornerHint.fromPt, cam);
    const cTo = worldToCamera(cornerHint.toPt, cam);
    if (cFrom.z > 0.1 && cTo.z > 0.1) {
      const sFrom = projectPoint(cFrom, width, height);
      const sTo = projectPoint(cTo, width, height);
      const adx = sTo.x - sFrom.x, ady = sTo.y - sFrom.y;
      const aLen = Math.hypot(adx, ady);
      if (aLen > 24) {
        // The way the paper really goes when known, else a plain arc between the two spots
        const route = Array.isArray(cornerHint.path) && cornerHint.path.length > 2
          ? cornerHint.path.map(onScreen)
          : Array.from({ length: 25 }, (_, i) => {
              const k = i / 24, j = 1 - k;
              return {
                x: j * j * sFrom.x + 2 * j * k * ((sFrom.x + sTo.x) * 0.5 - ady * 0.18) + k * k * sTo.x,
                y: j * j * sFrom.y + 2 * j * k * ((sFrom.y + sTo.y) * 0.5 + adx * 0.18) + k * k * sTo.y,
                behind: false,
              };
            });
        drawCarryRoute(ctx, route, isDark);

        // A hand carries the corner along the arrow, over and over
        const cyc = (pulsePhase / 2.8) % 1;
        const go = Math.max(0, Math.min(1, (cyc - 0.16) / 0.56));
        const ez = go * go * (3 - 2 * go);
        const at = ez * (route.length - 1);
        const r0 = route[Math.floor(at)], r1 = route[Math.min(route.length - 1, Math.floor(at) + 1)];
        const hx = r0.x + (r1.x - r0.x) * (at % 1);
        const hy = r0.y + (r1.y - r0.y) * (at % 1);
        const handAlpha = Math.min(1, cyc / 0.1) * Math.min(1, Math.max(0, (0.94 - cyc) / 0.14)) * (r1.behind ? 0.45 : 1);

        // Pulsing corner grab halo
        ctx.save();
        ctx.beginPath();
        ctx.arc(sFrom.x, sFrom.y, 12 + pulse * 4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(13, 148, 136, ${(0.20 + pulse * 0.15).toFixed(3)})`;
        ctx.fill();
        // Another place was taken hold of: "here!"
        for (const late of [0, 0.32, 0.64]) {
          const k = (called - late) / 0.9;
          if (!(k > 0 && k < 1)) continue;
          ctx.beginPath();
          ctx.arc(sFrom.x, sFrom.y, 10 + 34 * k, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(13, 148, 136, ${(0.95 * (1 - k)).toFixed(3)})`;
          ctx.lineWidth = 4 - 2 * k;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(sFrom.x, sFrom.y, 6.8, 0, Math.PI * 2);
        ctx.fillStyle = '#0d9488';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        drawHandGlyph(ctx, hx, hy, { alpha: handAlpha, scale: 0.92, pinch: true, press: go >= 1 ? 0.6 : 0 });
        ctx.restore();
      }
    }
  }

  for (let i = 0; i < guides.length && !isCarried; i++) {
    const g = guides[i];
    const c1 = worldToCamera(g.p1, cam);
    const c2 = worldToCamera(g.p2, cam);
    if (c1.z <= 0.1 || c2.z <= 0.1) continue;
    const s1 = projectPoint(c1, width, height);
    const s2 = projectPoint(c2, width, height);
    const color = matched ? '#10b981' : (g.type === 'mountain' ? '#dc2626' : '#0d9488');

    // Soft pulsing target glow along the guide line
    ctx.beginPath();
    ctx.strokeStyle = matched ? 'rgba(16,185,129,0.34)' : `rgba(13,148,136,${0.18 + pulse * 0.18})`;
    ctx.lineWidth = 10 + pulse * 4;
    ctx.lineCap = 'round';
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();

    // Dashed core line
    ctx.beginPath();
    ctx.setLineDash(g.type === 'mountain' ? [10, 5, 2, 5] : [8, 6]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.6;
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Start & end pulsing anchor rings (show where to trace!)
    for (const pt of [s1, s2]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7 + pulse * 3, 0, Math.PI * 2);
      ctx.fillStyle = matched ? 'rgba(16,185,129,0.22)' : 'rgba(13,148,136,0.22)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // Animated gliding dot along primary guide to show tracing gesture
    if (i === 0 && !strokeStart && !matched) {
      const frac = (pulsePhase * 0.48) % 1;
      const gx = s1.x + (s2.x - s1.x) * frac;
      const gy = s1.y + (s2.y - s1.y) * frac;
      ctx.beginPath();
      ctx.arc(gx, gy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Live user-drawn trace stroke
  if (strokeStart && strokeEnd) {
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.moveTo(strokeStart.x, strokeStart.y);
    ctx.lineTo(strokeEnd.x, strokeEnd.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = matched ? '#10b981' : '#cf4436';
    ctx.lineWidth = 2.8;
    ctx.moveTo(strokeStart.x, strokeStart.y);
    ctx.lineTo(strokeEnd.x, strokeEnd.y);
    ctx.stroke();
  }

  if (label && guides.length > 0 && !strokeStart) {
    const g = guides[0];
    const midW = v3((g.p1.x + g.p2.x) * 0.5, (g.p1.y + g.p2.y) * 0.5, ((g.p1.z || 0) + (g.p2.z || 0)) * 0.5);
    const cm = worldToCamera(midW, cam);
    if (cm.z > 0.1) {
      const sm = projectPoint(cm, width, height);
      ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(label).width;
      const bw = tw + 18, bh = 24;
      const bx = Math.min(width - bw - 10, Math.max(10, sm.x - bw * 0.5));
      const by = Math.max(54, sm.y - 34);
      ctx.fillStyle = isDark ? 'rgba(20, 22, 28, 0.92)' : 'rgba(15, 118, 110, 0.92)';
      roundRect(ctx, bx, by, bw, bh, 12);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + 9, by + bh * 0.5 + 0.5);
    }
  }
  ctx.restore();
}

function drawCoachMarkOverlay(ctx, width, height, cam, coach, isDark) {
  const { phase = 0, labelDraw = '1. Draw a line', labelTap = '2. Tap to fold', halfW = 1, halfH = 1, rotationDeg = 0 } = coach;
  // 3.6s calm repeating cycle: 0..0.55 draw diagonal line -> 0.55..0.88 pulse tap on side -> 0.88..1.0 fade out
  const t = phase % 1;
  const rx = Math.max(0.32, halfW * 0.72);
  const ry = Math.max(0.32, halfH * 0.72);
  const rad = (rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad), sinR = Math.sin(rad);
  const rotZ = (lx, ly) => v3(lx * cosR - ly * sinR, lx * sinR + ly * cosR, 0.01);
  const pA = projectPoint(worldToCamera(rotZ(-rx, -ry), cam), width, height);
  const pB = projectPoint(worldToCamera(rotZ(rx, ry), cam), width, height);
  const pTap = projectPoint(worldToCamera(rotZ(rx * 0.52, -ry * 0.48), cam), width, height);

  const fade = t < 0.08 ? t / 0.08 : (t > 0.88 ? Math.max(0, (1 - t) / 0.12) : 1);
  if (fade <= 0.02) return;

  ctx.save();
  ctx.globalAlpha = fade * 0.92;
  const drawFrac = Math.min(1, t / 0.50);
  const curX = pA.x + (pB.x - pA.x) * drawFrac;
  const curY = pA.y + (pB.y - pA.y) * drawFrac;

  // Drawn dashed line
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.moveTo(pA.x, pA.y);
  ctx.lineTo(curX, curY);
  ctx.stroke();

  ctx.beginPath();
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 2.4;
  ctx.moveTo(pA.x, pA.y);
  ctx.lineTo(curX, curY);
  ctx.stroke();
  ctx.setLineDash([]);

  const isTapPhase = t >= 0.52;
  const dotX = isTapPhase ? pTap.x : curX;
  const dotY = isTapPhase ? pTap.y : curY;
  const tapPulse = isTapPhase ? Math.sin(Math.min(1, (t - 0.52) / 0.34) * Math.PI) : 0;

  if (isTapPhase) {
    ctx.beginPath();
    ctx.arc(dotX, dotY, 12 + tapPulse * 14, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(37, 99, 235, ${(1 - tapPulse * 0.7) * 0.7})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(dotX, dotY, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = '#2563eb';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Concise pill caption above pointer
  const lbl = isTapPhase ? labelTap : labelDraw;
  ctx.font = '650 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const tw = ctx.measureText(lbl).width;
  const bw = tw + 18, bh = 24;
  const bx = Math.min(width - bw - 10, Math.max(10, dotX - bw * 0.5));
  const by = Math.max(54, dotY - 36);
  ctx.fillStyle = isDark ? 'rgba(250,250,249,0.92)' : 'rgba(28,25,23,0.88)';
  roundRect(ctx, bx, by, bw, bh, 12);
  ctx.fill();
  ctx.fillStyle = isDark ? '#1c1917' : '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(lbl, bx + 9, by + bh * 0.5 + 0.5);
  ctx.restore();
}

const DRAG_BADGE_TONES = { cancel: 'rgba(180, 83, 9, 0.94)', blocked: 'rgba(185, 28, 28, 0.95)', open: 'rgba(13, 148, 136, 0.94)' };

/** A name on as few lines as fit into `most`, broken between its parts only. */
export function linesOfName(text, most, widthOf) {
  return text.split(' · ').reduce((lines, part) => {
    const last = lines[lines.length - 1], longer = last ? `${last} · ${part}` : part;
    return last && widthOf(longer) > most ? [...lines, part] : [...lines.slice(0, -1), longer];
  }, []);
}

/** The small pill that says what letting go does, centred on (x, y). On a narrow screen a long name takes two lines. */
const BADGE_FONT = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

/** How wide a badge with these words on one line is. */
function badgeWidth(ctx, text) {
  ctx.save();
  ctx.font = BADGE_FONT;
  const { width } = ctx.measureText(text);
  ctx.restore();
  return width + 16;
}

/** The middle of a place so wide and high that lies wholly on the `shapes` (outlines on the screen) and that `isGood`, as near as can be to theirs; or null. */
function placeOnShapes(shapes, wide, high, isGood) {
  const weighed = shapes.map((pts) => {
    let area = 0, x = 0, y = 0;
    pts.forEach((p, k) => { const q = pts[(k + 1) % pts.length], c = p.x * q.y - q.x * p.y; area += c / 2; x += ((p.x + q.x) * c) / 6; y += ((p.y + q.y) * c) / 6; });
    return Math.abs(area) < 1 ? null : { x: x / area, y: y / area, area: Math.abs(area) };
  }).filter(Boolean);
  const all = weighed.reduce((sum, q) => sum + q.area, 0), mid = { x: 0, y: 0 };
  for (const q of weighed) { mid.x += (q.x * q.area) / all; mid.y += (q.y * q.area) / all; }
  const holds = ({ x, y }) => [-0.5, -0.17, 0.17, 0.5].every(u => [-0.5, 0.5].every(v => shapes.some(pts => pointInScrPoly(x + u * (wide + 10), y + v * (high + 8), pts))));
  const away = (p) => Math.hypot(p.x - mid.x, p.y - mid.y);
  return [mid, ...weighed.slice().sort((a, b) => away(a) - away(b))].find(p => isGood(p) && holds(p)) || null;
}

export function drawDragBadge(ctx, width, text, x, y, tone = '') {
  ctx.save();
  ctx.font = BADGE_FONT;
  const widthOf = (s) => ctx.measureText(s).width, lines = linesOfName(text, Math.min(236, width - 36), widthOf), tw = Math.max(...lines.map(widthOf)), more = (lines.length - 1) * 15;
  const bx = Math.max(6, Math.min(width - tw - 22, Math.max(10, x - tw * 0.5 - 8)));
  const by = Math.max(12, y - 11 - more);
  ctx.fillStyle = DRAG_BADGE_TONES[tone] || 'rgba(24, 22, 20, 0.88)';
  roundRect(ctx, bx, by, tw + 16, 22 + more, 11);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, bx + 8 + (tw - widthOf(line)) / 2, by + 11.5 + i * 15));
  ctx.restore();
}

function snapWorldPos(sp, layerThick, viewSideZ) {
  const layer = viewSideZ >= 0 ? (sp.maxLayer ?? 0) : (sp.minLayer ?? 0);
  return v3(sp.x, sp.y, (sp.z || 0) + layer * layerThick);
}

function isExposedStructuralCorner(px, py, spLayerKey, paperItems) {
  if (!paperItems || paperItems.length === 0) return true;
  for (let i = 0; i < paperItems.length; i++) {
    const it = paperItems[i];
    if (it.layerKey < spLayerKey - 0.15) continue;
    const pts = it.scrPts;
    const kinds = it.edgeKinds;
    for (let k = 0; k < pts.length; k++) {
      if (Math.hypot(pts[k].x - px, pts[k].y - py) < 5.5) {
        const prevKind = kinds[(k + pts.length - 1) % pts.length];
        const nextKind = kinds[k];
        if (prevKind === 'border' || prevKind === 'fold' || nextKind === 'border' || nextKind === 'fold') {
          return true;
        }
      }
    }
  }
  return false;
}

function drawFreeStudioOverlay(ctx, width, height, cam, overlay, isDark, layerThick = 0.0014, viewSideZ = 1, paperItems = []) {
  const {
    interactMode = 'line',
    snapPoints, hoveredSnap, p1, p2, hoverWorld, foldType, hoverSide, previewFaces,
    dragStart, dragCurrent, dragSnapLabel, dragCrease, dragMirrorCrease = null,
    mirrorAxisX = null, dragIsUnfold = false, unfoldGhost = null, unfoldGhostLabel = 'Unfold',
    dragCancelZone = false, dragCancelLabel = 'Release to cancel', dragOpened = false, dragBlocked = false,
    dragPointer = null, dragTouch = false, dragSnapped = false, dragAngleSnap = 0,
    cut = null, cutLabel = '', room = null,
    lineBadge = '', lineReach = null, activeLineEdge = null, lineSideHints = null,
    activeBisector = null, pleatLine1 = null, angleScrub = null, unfoldHold = null,
    cmPerUnit = 7.5, hoverCorner = null, ghostFoldFaces = null,
    backColor = '#f7f1e3', hoveredFlatCrease = null, pullHandle = null,
    hoverEdge = null, alignLine = null, dragGripEdge = false, swingArc = null, sheetFan = null,
    creaseRub = null, rubHint = null, clock = 0, turnHint = null, ahead = null,
  } = overlay;
  cam.actionPillRects = [];
  cam.pullHandleRect = null;
  cam.dragBadge = null;
  ctx.save();

  const isMountain = foldType === 'mountain';
  const foldAccent = isMountain ? '#dc2626' : '#2563eb';
  const unfoldAccent = '#0d9488';
  const accent = dragIsUnfold ? unfoldAccent : foldAccent;

  const drawPull3DHandle = () => {
    if (!pullHandle || !pullHandle.worldPt || p1 || dragStart) return;
    const cp = worldToCamera(pullHandle.worldPt, cam);
    if (cp.z <= 0.1) return;
    const sp = projectPoint(cp, width, height);
    const isHot = !!(pullHandle.hovered || pullHandle.active);
    ctx.save();
    ctx.font = '700 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const { top = 54, bottom = height - 56 } = pullHandle.room || {}, bh = 28;
    const named = (lbl) => {
      const bw = ctx.measureText(lbl).width + 22;
      // (held it stays put while the paper opens)
      return { lbl, bw, ...(pullHandle.at || placeBesidePaper(paperItems, { w: bw, h: bh }, { x: sp.x - bw * 0.5, y: sp.y - bh * 0.5 }, { left: 10, right: width - 10, top, bottom, gap: pullHandle.gap })) };
    };
    // Where its name is too long to fit in beside the paper, a shorter one does as well
    const names = [pullHandle.label, pullHandle.short].filter(Boolean).map(named);
    const { lbl, bw, x: bx, y: by } = names.find(q => !q.isOver) || names[names.length - 1];

    ctx.fillStyle = isHot
      ? '#cf4436'
      : (isDark ? 'rgba(30, 27, 25, 0.93)' : 'rgba(255, 252, 248, 0.96)');
    ctx.shadowColor = 'rgba(0, 0, 0, 0.18)';
    ctx.shadowBlur = isHot ? 12 : 8;
    ctx.shadowOffsetY = 2;
    roundRect(ctx, bx, by, bw, bh, 14);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    ctx.lineWidth = isHot ? 1.8 : 1.4;
    ctx.strokeStyle = isHot ? '#ffffff' : '#cf4436';
    ctx.stroke();

    ctx.fillStyle = isHot ? '#ffffff' : (isDark ? '#fafaf9' : '#cf4436');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, bx + bw * 0.5, by + bh * 0.5 + 0.5);
    ctx.restore();

    cam.pullHandleRect = { x: bx, y: by, w: bw, h: bh };
  };

  const drawUnfoldHoldRing = () => {
    if (!unfoldHold || !unfoldHold.pointer || !(unfoldHold.progress > 0.01)) return;
    const ptr = unfoldHold.pointer;
    const prog = Math.max(0, Math.min(1, unfoldHold.progress));
    const ringColor = unfoldHold.color || unfoldAccent;
    const rad = 23;
    ctx.save();
    ctx.beginPath();
    ctx.arc(ptr.x, ptr.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = unfoldHold.fillColor || 'rgba(13, 148, 136, 0.12)';
    ctx.fill();
    ctx.lineWidth = 3.8;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ptr.x, ptr.y, rad, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * prog);
    ctx.lineWidth = 3.8;
    ctx.lineCap = 'round';
    ctx.strokeStyle = ringColor;
    ctx.stroke();

    const lbl = unfoldHold.label || unfoldGhostLabel || 'Unfold';
    ctx.font = '700 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const tw = ctx.measureText(lbl).width;
    const bw = tw + 18, bh = 23;
    const bx = Math.min(width - bw - 8, Math.max(8, ptr.x - bw * 0.5));
    const by = unfoldHold.isBelow ? ptr.y + rad + 8 : Math.max(10, ptr.y - rad - 30);
    ctx.fillStyle = ringColor;
    roundRect(ctx, bx, by, bw, bh, 11.5);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, bx + 9, by + bh * 0.5 + 0.5);
    ctx.restore();
  };

  // Subtle vertical symmetry axis guide when Mirror Fold mode is ON
  if (mirrorAxisX !== null && Number.isFinite(mirrorAxisX)) {
    const mTop = projectPoint(worldToCamera(v3(mirrorAxisX, 1.35, 0), cam), width, height);
    const mBot = projectPoint(worldToCamera(v3(mirrorAxisX, -1.35, 0), cam), width, height);
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = 'rgba(147, 51, 234, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.moveTo(mTop.x, mTop.y);
    ctx.lineTo(mBot.x, mBot.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Helper to draw a snap marker cleanly by kind
  const drawSnapDot = (pr, sp, isHighlight, showMinor) => {
    if (!showMinor && (sp.kind === 'quarter' || sp.kind === 'intersect')) return;
    if (sp.kind === 'intersect') {
      const r = isHighlight ? 7.5 : 4.2;
      ctx.beginPath();
      ctx.moveTo(pr.x, pr.y - r);
      ctx.lineTo(pr.x + r, pr.y);
      ctx.lineTo(pr.x, pr.y + r);
      ctx.lineTo(pr.x - r, pr.y);
      ctx.closePath();
      ctx.fillStyle = isHighlight ? '#9333ea' : 'rgba(255,255,255,0.9)';
      ctx.fill();
      ctx.lineWidth = isHighlight ? 2.2 : 1.4;
      ctx.strokeStyle = isHighlight ? '#ffffff' : '#9333ea';
      ctx.stroke();
      return;
    }
    if (sp.kind === 'quarter') {
      const r = isHighlight ? 7 : 3.1;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, r, 0, Math.PI * 2);
      ctx.fillStyle = isHighlight ? foldAccent : 'rgba(255,255,255,0.72)';
      ctx.fill();
      ctx.lineWidth = isHighlight ? 2.2 : 1.1;
      ctx.strokeStyle = isHighlight ? '#ffffff' : 'rgba(120,113,108,0.68)';
      ctx.stroke();
      return;
    }
    const r = isHighlight ? 9 : sp.kind === 'center' ? 5.5 : sp.kind === 'vertex' ? 5.0 : 3.8;
    ctx.beginPath();
    ctx.arc(pr.x, pr.y, r, 0, Math.PI * 2);
    ctx.fillStyle = isHighlight ? foldAccent : 'rgba(255,255,255,0.88)';
    ctx.fill();
    ctx.lineWidth = isHighlight ? 2.6 : 1.5;
    ctx.strokeStyle = isHighlight ? '#ffffff' : (sp.kind === 'center' ? '#cf4436' : foldAccent);
    ctx.stroke();
  };

  // ---- Mode C: Scissors ----
  if (interactMode === 'cut') {
    const on = ([x, y]) => projectPoint(worldToCamera(v3(x, y, 0), cam), width, height), { line = [], lines = [], gone = null, pointer = null, isStraight = true } = cut || {};
    // What will fall away fades into the desk, with stripes across it: on red paper red alone would not show
    const scraps = (pointer && gone || []).map(f => f.pts.map(p => projectPoint(worldToCamera(p, cam), width, height)));
    const spots = scraps.flat(), box = { x0: Math.min(...spots.map(p => p.x)), x1: Math.max(...spots.map(p => p.x)), y0: Math.min(...spots.map(p => p.y)), y1: Math.max(...spots.map(p => p.y)) };
    if (scraps.length) {
      ctx.save();
      ctx.beginPath();
      for (const scr of scraps) {
        // Folded layers are mirrored: normalise winding so stacked layers union instead of cancelling
        let area2 = 0;
        for (let k = 0; k < scr.length; k++) {
          const a = scr[k], b = scr[(k + 1) % scr.length];
          area2 += a.x * b.y - b.x * a.y;
        }
        const way = area2 < 0 ? scr.slice().reverse() : scr;
        way.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      }
      ctx.fillStyle = isDark ? 'rgba(47, 44, 53, 0.55)' : 'rgba(236, 227, 212, 0.60)';
      ctx.fill('nonzero');
      ctx.clip('nonzero');
      ctx.beginPath();
      for (let c = Math.ceil((box.x0 + box.y0) / 9) * 9; c < box.x1 + box.y1; c += 9) {
        ctx.moveTo(c - box.y1, box.y1);
        ctx.lineTo(c - box.y0, box.y0);
      }
      ctx.strokeStyle = isDark ? 'rgba(248, 113, 113, 0.60)' : 'rgba(200, 30, 30, 0.50)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }
    // Corners, middles and crossings, to cut from one to the other (a shape is drawn freely)
    if (snapPoints) {
      for (const sp of snapPoints) {
        if (!(cut && isStraight) && sp.kind !== 'vertex' && sp.kind !== 'midpoint' && sp.kind !== 'center') continue;
        const pr = projectPoint(worldToCamera(snapWorldPos(sp, layerThick, viewSideZ), cam), width, height);
        const isHov = (hoveredSnap && hoveredSnap === sp) || line.some(([x, y]) => Math.hypot(sp.x - x, sp.y - y) < 1e-3);
        if (pointer && !isHov && Math.hypot(pr.x - pointer.x, pr.y - pointer.y) > 90) continue; // (those near the hand are enough)
        drawSnapDot(pr, sp, isHov, !!cut && isStraight);
      }
    }
    if (pointer) {
      // The whole way of the scissors, and what of it the hand has drawn itself
      const trace = (way, wide, ink, dash = []) => {
        ctx.beginPath();
        ctx.setLineDash(dash);
        ctx.strokeStyle = ink;
        ctx.lineWidth = wide;
        way.forEach(({ x, y }, k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      };
      ctx.save();
      ctx.lineCap = ctx.lineJoin = 'round';
      for (const way of lines) trace(way.map(on), 1.2, isDark ? 'rgba(255,255,255,0.45)' : 'rgba(40,30,20,0.40)', [2, 5]);
      if (line.length > 1) {
        trace(line.map(on), 4.2, 'rgba(255,255,255,0.85)');
        trace(line.map(on), 2, isDark ? '#f5f2eb' : '#292524', [9, 4]);
      }
      ctx.restore();
      // Scissors riding the fingertip, turned the way they go
      const tail = cut.trail.slice(-12).map(({ x, y }) => on([x, y])), from = tail.find(p => Math.hypot(p.x - pointer.x, p.y - pointer.y) < 24) || tail[0];
      ctx.save();
      ctx.translate(pointer.x, pointer.y);
      ctx.rotate(Math.atan2(pointer.y - from.y, pointer.x - from.x) + Math.PI);
      ctx.font = '22px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✂', 0, 0);
      ctx.restore();
      if (cutLabel && scraps.length) {
        // (its name stands on it, away from the scissors; over or under it where there is no room)
        const from = (room?.top ?? 6) + 11, to = (room?.bottom ?? height - 6) - 11, across = (box.x0 + box.x1) / 2;
        const inside = placeOnShapes(scraps, badgeWidth(ctx, cutLabel), 22, ({ x, y }) => y >= from && y <= to && Math.hypot(x - pointer.x, y - pointer.y) > 56);
        const { x, y } = inside || { x: across, y: box.y0 - 21 >= from || box.y1 + 21 > to ? Math.max(from, box.y0 - 21) : box.y1 + 21 };
        drawDragBadge(ctx, width, cutLabel, x, y, 'blocked');
      }
    }
    ctx.restore();
    return;
  }

  // ---- Hand mode: pinchable edge, springy ridge and fingertip rubbing cues ----
  if (interactMode === 'hand') {
    drawHandModeCues(ctx, width, height, cam, { hoverEdge, rubHint, creaseRub, clock, backColor, accent }, isDark, layerThick);
    if (sheetFan) drawSheetFan(ctx, width, height, cam, sheetFan, isDark, accent);
    if (turnHint) drawTurnHint(ctx, width, turnHint, isDark);
  }

  // ---- Mode A: paper on its way, to fold or to unfold ----
  if (interactMode === 'drag') {
    if (dragStart && dragCurrent) {
      // Show snap targets (including intersections & quarter points) glued to the visible surface
      if (!dragIsUnfold && !dragCancelZone && snapPoints) {
        for (const sp of snapPoints) {
          const away = (p) => Math.hypot(sp.x - p.x, sp.y - p.y, (sp.z || 0) - (p.z || 0));
          if (away(dragStart) < 0.08 || away(dragCurrent) >= 0.03) continue; // minimal guides: only the target the corner snaps to
          drawSnapDot(projectPoint(worldToCamera(snapWorldPos(sp, layerThick, viewSideZ), cam), width, height), sp, true, true);
        }
      }

      // Where the hand may be headed for: a ring for a corner, the line for an edge
      for (const m of ahead || []) {
        ctx.save();
        ctx.globalAlpha = m.k * (m.isBack ? 0.95 : 0.62);
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (dragGripEdge && m.line) {
          const a = projectPoint(worldToCamera(m.line.a, cam), width, height);
          const b = projectPoint(worldToCamera(m.line.b, cam), width, height);
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        } else {
          const q = projectPoint(worldToCamera(m, cam), width, height);
          ctx.arc(q.x, q.y, 8, 0, Math.PI * 2);
        }
        for (const [lw, col] of [[m.isBack ? 7 : 5, isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(255, 255, 255, 0.9)'], [m.isBack ? 4 : 2, accent]]) {
          ctx.setLineDash(dragGripEdge && m.line ? (m.isBack ? [0.1, 9] : [1, 7]) : []);
          ctx.lineWidth = lw;
          ctx.strokeStyle = col;
          ctx.stroke();
        }
        ctx.restore();
      }

      // The line the held edge (or old crease) is lined up with lights up on contact
      if (alignLine && !dragCancelZone) {
        const a = projectPoint(worldToCamera(alignLine.a, cam), width, height);
        const b = projectPoint(worldToCamera(alignLine.b, cam), width, height);
        ctx.save();
        ctx.lineCap = 'round';
        for (const [lw, col] of [[9, 'rgba(13, 148, 136, 0.28)'], [3.2, '#14b8a6']]) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineWidth = lw;
          ctx.strokeStyle = col;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Arc the held flap swings along on its crease
      if (swingArc && swingArc.length > 2) {
        ctx.save();
        ctx.beginPath();
        swingArc.forEach((p, i) => {
          const q = projectPoint(worldToCamera(p, cam), width, height);
          if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
        });
        ctx.setLineDash([2, 6]);
        ctx.lineCap = 'round';
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = isDark ? 'rgba(94, 234, 212, 0.7)' : 'rgba(13, 148, 136, 0.62)';
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Dashed teal ghost target ring showing where this folded corner came from (pull here to unfold!)
      if (unfoldGhost) {
        const ug = projectPoint(worldToCamera(unfoldGhost, cam), width, height);
        ctx.save();
        ctx.beginPath();
        ctx.arc(ug.x, ug.y, dragIsUnfold ? 13 : 10.5, 0, Math.PI * 2);
        ctx.fillStyle = dragIsUnfold ? 'rgba(13, 148, 136, 0.22)' : 'rgba(13, 148, 136, 0.10)';
        ctx.fill();
        ctx.setLineDash(dragIsUnfold ? [] : [4, 3]);
        ctx.lineWidth = dragIsUnfold ? 2.5 : 1.8;
        ctx.strokeStyle = unfoldAccent;
        ctx.stroke();
        ctx.setLineDash([]);
        if (!dragIsUnfold) {
          ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          const lbl = unfoldGhostLabel;
          const tw = ctx.measureText(lbl).width;
          ctx.fillStyle = 'rgba(13, 148, 136, 0.90)';
          roundRect(ctx, ug.x - tw * 0.5 - 6, ug.y + 14, tw + 12, 18, 9);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, ug.x - tw * 0.5, ug.y + 23);
        }
        ctx.restore();
      }

      // Dashed fold crease line(s) along perpendicular bisector (+ optional mirror crease!)
      const drawCreasePair = (cr, alpha = 1) => {
        if (!cr) return;
        const [ends, span] = [[cr.p1, cr.p2], cr.span].map(line => line?.map(p => projectPoint(worldToCamera(p, cam), width, height)));
        const [c1, c2] = lineOverSheets(...ends, cam.paperItems || [], 18, span);
        ctx.save();
        ctx.globalAlpha = alpha * 0.75;
        ctx.beginPath();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 3.6;
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.stroke();

        ctx.beginPath();
        // Angle-snapped creases lock in as a firmer line so the 45° click is visible
        ctx.setLineDash(dragAngleSnap ? (isMountain ? [14, 3, 2, 3] : [14, 3]) : (isMountain ? [10, 4, 2, 4] : [8, 5]));
        ctx.strokeStyle = accent;
        ctx.lineWidth = dragAngleSnap ? 2.6 : 1.8;
        ctx.moveTo(c1.x, c1.y);
        ctx.lineTo(c2.x, c2.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      };
      if (!dragCancelZone) {
        drawCreasePair(dragCrease, 1.0);
        drawCreasePair(dragMirrorCrease, 0.72);
      }

      // Physical drag cues: the grabbed corner itself follows the finger in 3D, so
      // we only mark where it was lifted from and where it will land when released.
      const sA = projectPoint(worldToCamera(dragStart, cam), width, height);
      const sB = projectPoint(worldToCamera(dragCurrent, cam), width, height);
      const sP = dragPointer || sB;
      const dLen = Math.hypot(sB.x - sA.x, sB.y - sA.y);

      if (!dragCancelZone && !dragIsUnfold && dLen > 10 && !(dragGripEdge && alignLine)) {
        // Landing spot: soft "drop shadow" target where the corner will touch down
        ctx.save();
        const ringR = dragSnapped ? 11 : 8;
        ctx.beginPath();
        ctx.arc(sB.x, sB.y, ringR + 5, 0, Math.PI * 2);
        ctx.fillStyle = isMountain ? 'rgba(220, 38, 38, 0.10)' : 'rgba(37, 99, 235, 0.10)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sB.x, sB.y, ringR, 0, Math.PI * 2);
        ctx.setLineDash(dragSnapped ? [] : [3, 3]);
        ctx.lineWidth = dragSnapped ? 2.4 : 1.6;
        ctx.strokeStyle = accent;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(sB.x, sB.y, 2.4, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        // Faint dotted guide from the fingertip down to the landing spot
        if (Math.hypot(sP.x - sB.x, sP.y - sB.y) > 16) {
          ctx.beginPath();
          ctx.setLineDash([2, 4]);
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.45)' : 'rgba(60,50,40,0.38)';
          ctx.moveTo(sP.x, sP.y);
          ctx.lineTo(sB.x, sB.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // Start point: hollow "lifted from here" ghost (or amber cancel halo when dragged back)
      if (dragCancelZone) {
        ctx.beginPath();
        ctx.arc(sA.x, sA.y, 16, 0, Math.PI * 2);
        ctx.fillStyle = dragOpened ? 'rgba(13, 148, 136, 0.18)' : 'rgba(217, 119, 6, 0.18)';
        ctx.fill();
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = dragOpened ? unfoldAccent : '#d97706';
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(sA.x, sA.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = dragOpened ? unfoldAccent : '#d97706';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(sA.x, sA.y, 4.5, 0, Math.PI * 2);
        ctx.setLineDash([2, 2.5]);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = dragIsUnfold ? unfoldAccent : (isDark ? 'rgba(255,255,255,0.6)' : 'rgba(80,60,45,0.55)');
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Fingertip contact ring (pressure feel)
      if (dragPointer && !dragCancelZone) {
        ctx.beginPath();
        ctx.arc(sP.x, sP.y, 13, 0, Math.PI * 2);
        ctx.fillStyle = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(30,20,10,0.06)';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.35)' : 'rgba(30,20,10,0.22)';
        ctx.stroke();
      }

      // Badge near cursor (cancel badge OR magnetic snap label). Under a finger it would only cover
      // the paper: there it hangs on the magnifying glass instead (see drawTouchLoupe)
      const badgeText = dragCancelZone ? dragCancelLabel : dragSnapLabel;
      const tone = dragCancelZone && !dragOpened ? 'cancel' : dragBlocked ? 'blocked' : dragIsUnfold || dragCancelZone ? 'open' : '';
      const anchor = dragPointer || sB;
      if (badgeText && dragTouch) cam.dragBadge = { text: badgeText, tone };
      else if (badgeText) drawDragBadge(ctx, width, badgeText, anchor.x, anchor.y - 33, tone);
    }

    drawPull3DHandle();
    drawUnfoldHoldRing();
    ctx.restore();
    return;
  }

  // ---- Mode B: Intuitive Draw-Line & Tap-to-Fold overlays ----
  if (previewFaces && previewFaces.length > 0 && hoverSide !== 0) {
    ctx.save();
    ctx.beginPath();
    for (const f of previewFaces) {
      const scr = f.pts.map(p => projectPoint(worldToCamera(p, cam), width, height));
      let area2 = 0;
      for (let k = 0; k < scr.length; k++) {
        const a = scr[k], b = scr[(k + 1) % scr.length];
        area2 += a.x * b.y - b.x * a.y;
      }
      if (area2 < 0) scr.reverse();
      ctx.moveTo(scr[0].x, scr[0].y);
      for (let k = 1; k < scr.length; k++) ctx.lineTo(scr[k].x, scr[k].y);
      ctx.closePath();
    }
    ctx.fillStyle = isMountain ? 'rgba(220, 38, 38, 0.24)' : 'rgba(37, 99, 235, 0.24)';
    ctx.fill('nonzero');
    ctx.restore();
  }

  const lineEnd = p2 || hoverWorld;
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

  // If drawing the 2nd line of a 2-Line Pleat / Crimp, keep the 1st line visible on the paper!
  if (pleatLine1 && pleatLine1.p1 && pleatLine1.p2) {
    const q1 = projectPoint(worldToCamera(pleatLine1.p1, cam), width, height);
    const q2 = projectPoint(worldToCamera(pleatLine1.p2, cam), width, height);
    ctx.save();
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = 4.2;
    ctx.moveTo(q1.x, q1.y);
    ctx.lineTo(q2.x, q2.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.setLineDash(isMountain ? [10, 4, 2, 4] : [8, 5]);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.moveTo(q1.x, q1.y);
    ctx.lineTo(q2.x, q2.y);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const s of [q1, q2]) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.restore();
  }

  // The whole crease, extended across the paper in 3D: the fold happens along this line
  if (p1 && lineEnd && lineReach && dist3(lineEnd, p1) > 1e-3) {
    const L = dist3(lineEnd, p1);
    const ux = (lineEnd.x - p1.x) / L, uy = (lineEnd.y - p1.y) / L, uz = ((lineEnd.z || 0) - (p1.z || 0)) / L;
    const c = lineReach.center;
    const p1z = p1.z || 0;
    const tc = (c.x - p1.x) * ux + (c.y - p1.y) * uy + ((c.z || 0) - p1z) * uz;
    const R = lineReach.radius * 1.08;
    const e1 = projectPoint(worldToCamera(v3(p1.x + ux * (tc - R), p1.y + uy * (tc - R), p1z + uz * (tc - R)), cam), width, height);
    const e2 = projectPoint(worldToCamera(v3(p1.x + ux * (tc + R), p1.y + uy * (tc + R), p1z + uz * (tc + R)), cam), width, height);
    ctx.beginPath();
    ctx.setLineDash([3, 6]);
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.55)' : 'rgba(41,37,36,0.45)';
    ctx.lineWidth = 1.4;
    ctx.moveTo(e1.x, e1.y);
    ctx.lineTo(e2.x, e2.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Active angle-bisector guide ray when drawing from a corner along an angle bisector
  if (!p2 && activeBisector && activeBisector.origin && activeBisector.target) {
    const bA = projectPoint(worldToCamera(activeBisector.origin, cam), width, height);
    const bB = projectPoint(worldToCamera(activeBisector.target, cam), width, height);
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#0d9488';
    ctx.lineWidth = 2.0;
    ctx.moveTo(bA.x, bA.y);
    ctx.lineTo(bB.x, bB.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(bB.x, bB.y, 8.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(13, 148, 136, 0.20)';
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = '#0d9488';
    ctx.stroke();
    ctx.restore();
  }

  // Active edge scale ruler ticks: illuminate graduations (10% / 1/3 / 1/8) along the hovered edge
  if (!p2 && activeLineEdge && activeLineEdge.a && activeLineEdge.b) {
    const zOff = (activeLineEdge.layer ?? 0) * layerThick;
    const wA = v3(activeLineEdge.a.x, activeLineEdge.a.y, (activeLineEdge.a.z || 0) + zOff);
    const wB = v3(activeLineEdge.b.x, activeLineEdge.b.y, (activeLineEdge.b.z || 0) + zOff);
    const sA = projectPoint(worldToCamera(wA, cam), width, height);
    const sB = projectPoint(worldToCamera(wB, cam), width, height);
    const ex = sB.x - sA.x, ey = sB.y - sA.y;
    const eLen = Math.hypot(ex, ey);
    if (eLen > 28) {
      const nx = -ey / eLen, ny = ex / eLen;
      const ticks = activeLineEdge.ticks || [10, 20, 30, 40, 50, 60, 70, 80, 90].map(p => ({
        frac: p / 100,
        pct: p,
        major: p === 50,
      }));
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = isMountain ? 'rgba(220, 38, 38, 0.34)' : 'rgba(37, 99, 235, 0.34)';
      ctx.lineWidth = 2.0;
      ctx.moveTo(sA.x, sA.y);
      ctx.lineTo(sB.x, sB.y);
      ctx.stroke();

      for (const tk of ticks) {
        const wp = v3(
          wA.x + (wB.x - wA.x) * tk.frac,
          wA.y + (wB.y - wA.y) * tk.frac,
          wA.z + (wB.z - wA.z) * tk.frac
        );
        const sp = projectPoint(worldToCamera(wp, cam), width, height);
        const isHit = activeLineEdge.pct !== null && activeLineEdge.pct !== undefined && Math.abs(activeLineEdge.pct - tk.pct) < 0.05;
        const isMid = !!tk.major;
        const halfTick = isHit ? 6.6 : isMid ? 5.3 : 3.4;

        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = isHit ? 3.4 : isMid ? 2.6 : 2.0;
        ctx.moveTo(sp.x - nx * halfTick, sp.y - ny * halfTick);
        ctx.lineTo(sp.x + nx * halfTick, sp.y + ny * halfTick);
        ctx.stroke();

        ctx.beginPath();
        ctx.strokeStyle = isHit ? accent : isMid ? (isDark ? '#f5f5f4' : '#292524') : (isDark ? 'rgba(245,245,244,0.78)' : 'rgba(68,64,60,0.75)');
        ctx.lineWidth = isHit ? 2.1 : isMid ? 1.6 : 1.15;
        ctx.moveTo(sp.x - nx * halfTick, sp.y - ny * halfTick);
        ctx.lineTo(sp.x + nx * halfTick, sp.y + ny * halfTick);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  if (snapPoints && !p2) {
    // Calm ambient hints on visible corners, face centers & triangle incenters + bright ring on active snap
    for (const sp of snapPoints) {
      const isHov = hoveredSnap && hoveredSnap === sp;
      const isSelected = p1 && dist3(sp, p1) < 0.018;
      const isAmbientAnchor = !isHov && !isSelected && (sp.kind === 'vertex' || sp.kind === 'face' || sp.kind === 'center' || sp.kind === 'incenter');
      if (!isHov && !isSelected && !isAmbientAnchor) continue;

      const spLayer = viewSideZ >= 0 ? (sp.maxLayer ?? 0) : (sp.minLayer ?? 0);
      const spLayerKey = spLayer * viewSideZ;
      const pr = projectPoint(worldToCamera(snapWorldPos(sp, layerThick, viewSideZ), cam), width, height);
      if (isAmbientAnchor) {
        if (isScreenPointOccluded(pr.x, pr.y, spLayerKey, paperItems)) continue;
        if (sp.kind === 'vertex' && !isExposedStructuralCorner(pr.x, pr.y, spLayerKey, paperItems)) continue;
      }

      if (isAmbientAnchor) {
        ctx.save();
        ctx.globalAlpha = sp.kind === 'vertex' ? 0.62 : (sp.kind === 'incenter' ? 0.55 : 0.48);
        ctx.beginPath();
        if (sp.kind === 'face' || sp.kind === 'center' || sp.kind === 'incenter') {
          const r = sp.kind === 'incenter' ? 3.5 : 3.2;
          ctx.moveTo(pr.x, pr.y - r);
          ctx.lineTo(pr.x + r, pr.y);
          ctx.lineTo(pr.x, pr.y + r);
          ctx.lineTo(pr.x - r, pr.y);
          ctx.closePath();
          ctx.fillStyle = 'rgba(255,255,255,0.86)';
          ctx.fill();
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = sp.kind === 'incenter' ? '#d97706' : '#0d9488';
          ctx.stroke();
        } else {
          ctx.arc(pr.x, pr.y, 3.8, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.9)';
          ctx.fill();
          ctx.lineWidth = 1.35;
          ctx.strokeStyle = accent;
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }

      const rad = 7.6;
      ctx.beginPath();
      ctx.arc(pr.x, pr.y, rad + 3.4, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? 'rgba(207, 68, 54, 0.16)' : (isMountain ? 'rgba(220, 38, 38, 0.16)' : 'rgba(37, 99, 235, 0.16)');
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pr.x, pr.y, rad, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? '#cf4436' : accent;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    // Snap target badge before P1 is placed (shows Corner / Face Center / Edge 30% on hover)
    if (!p1 && hoveredSnap && lineBadge) {
      const pr = projectPoint(worldToCamera(snapWorldPos(hoveredSnap, layerThick, viewSideZ), cam), width, height);
      ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(lineBadge).width;
      const bw = tw + 16, bh = 22;
      const bx = Math.min(width - bw - 8, Math.max(8, pr.x - bw * 0.5));
      const by = pr.y - 34 < 8 ? pr.y + 14 : pr.y - 34;
      ctx.fillStyle = isDark ? 'rgba(250, 250, 249, 0.94)' : 'rgba(24, 22, 20, 0.88)';
      roundRect(ctx, bx, by, bw, bh, 11);
      ctx.fill();
      ctx.fillStyle = isDark ? '#1c1917' : '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(lineBadge, bx + 8, by + 11.5);
    }
  }

  if (p1 && lineEnd) {
    const s1 = projectPoint(worldToCamera(p1, cam), width, height);
    const s2 = projectPoint(worldToCamera(lineEnd, cam), width, height);
    // When drawing the 2nd line of a Pleat/Crimp, show it in the opposite fold color!
    const drawAsOpposite = !!pleatLine1;
    const lineDash = (isMountain !== drawAsOpposite) ? [10, 4, 2, 4] : [8, 5];
    const lineColor = drawAsOpposite ? (isMountain ? '#2563eb' : '#dc2626') : accent;

    ctx.beginPath();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = 4.6;
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.setLineDash(lineDash);
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.6;
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const s of [s1, s2]) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = lineColor;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // Live angle protractor arc at p1 + physical length readout when drawing a fold line
    const lineWorldLen = Math.hypot(lineEnd.x - p1.x, lineEnd.y - p1.y, (lineEnd.z || 0) - (p1.z || 0));
    if (!p2 && lineWorldLen > 0.08 && Math.hypot(s2.x - s1.x, s2.y - s1.y) > 26) {
      const angRad = Math.atan2(lineEnd.y - p1.y, lineEnd.x - p1.x);
      let angDeg = (angRad * 180) / Math.PI;
      if (angDeg < 0) angDeg += 180;
      const STD_ANGLES = [0, 22.5, 30, 45, 60, 67.5, 90, 112.5, 120, 135, 150, 157.5, 180];
      const nearStd = STD_ANGLES.find(a => Math.abs(angDeg - a) <= 1.8);
      const isStdHit = nearStd !== undefined;
      const pRef = projectPoint(worldToCamera(v3(p1.x + 0.35, p1.y, p1.z || 0), cam), width, height);
      const scrRefAng = Math.atan2(pRef.y - s1.y, pRef.x - s1.x);
      const scrLineAng = Math.atan2(s2.y - s1.y, s2.x - s1.x);
      let deltaScr = scrLineAng - scrRefAng;
      while (deltaScr > Math.PI) deltaScr -= Math.PI * 2;
      while (deltaScr < -Math.PI) deltaScr += Math.PI * 2;
      const arcR = 30;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s1.x + Math.cos(scrRefAng) * (arcR + 8), s1.y + Math.sin(scrRefAng) * (arcR + 8));
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(41,37,36,0.26)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(s1.x, s1.y, arcR, scrRefAng, scrRefAng + deltaScr, deltaScr < 0);
      ctx.strokeStyle = isStdHit ? '#0d9488' : (isDark ? 'rgba(245,158,11,0.85)' : 'rgba(217,119,6,0.85)');
      ctx.lineWidth = isStdHit ? 2.4 : 1.7;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.arc(s1.x, s1.y, arcR, scrRefAng, scrRefAng + deltaScr, deltaScr < 0);
      ctx.closePath();
      ctx.fillStyle = isStdHit ? 'rgba(13, 148, 136, 0.14)' : 'rgba(245, 158, 11, 0.10)';
      ctx.fill();
      const cmLen = (lineWorldLen * cmPerUnit).toFixed(1);
      const degTxt = isStdHit ? `${nearStd}°` : `${angDeg.toFixed(1)}°`;
      const rulerTxt = `${degTxt} · ${cmLen}cm`;
      ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const rtw = ctx.measureText(rulerTxt).width;
      const rbx = Math.min(width - rtw - 20, Math.max(8, (s1.x + s2.x) * 0.5 - rtw * 0.5 - 6));
      const rby = Math.min(height - 26, Math.max(8, (s1.y + s2.y) * 0.5 + 10));
      ctx.fillStyle = isStdHit ? 'rgba(13, 148, 136, 0.92)' : (isDark ? 'rgba(28,25,23,0.88)' : 'rgba(255,255,255,0.92)');
      roundRect(ctx, rbx, rby, rtw + 12, 19, 9.5);
      ctx.fill();
      ctx.strokeStyle = isStdHit ? '#ffffff' : (isDark ? 'rgba(255,255,255,0.22)' : 'rgba(41,37,36,0.18)');
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = isStdHit ? '#ffffff' : (isDark ? '#fafaf9' : '#1c1917');
      ctx.textBaseline = 'middle';
      ctx.fillText(rulerTxt, rbx + 6, rby + 9.8);
      ctx.restore();
    }

    // Angle / snap badge next to the moving end while drawing
    if (!p2 && lineBadge) {
      ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(lineBadge).width;
      const bw = tw + 16, bh = 22;
      let bx = s2.x + 14, by = s2.y - 32;
      if (bx + bw > width - 6) bx = s2.x - 14 - bw;
      if (by < 6) by = s2.y + 12;
      ctx.fillStyle = isDark ? 'rgba(250, 250, 249, 0.94)' : 'rgba(24, 22, 20, 0.88)';
      roundRect(ctx, bx, by, bw, bh, 11);
      ctx.fill();
      ctx.fillStyle = isDark ? '#1c1917' : '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(lineBadge, bx + 8, by + 11.5);
    }
  }

  // Live Hold-and-Slide 3D Partial Angle scrub pill (45°, 90°, 135°...)
  if (angleScrub && Number.isFinite(angleScrub.angleDeg)) {
    const ptr = angleScrub.pointer || { x: width * 0.5, y: height * 0.5 };
    const lbl = `${Math.round(angleScrub.angleDeg)}°`;
    ctx.save();
    ctx.font = '700 13.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(lbl).width;
    const bw = tw + 24, bh = 28;
    const bx = Math.min(width - bw - 10, Math.max(10, ptr.x - bw * 0.5));
    const by = Math.max(12, ptr.y - 52);
    ctx.fillStyle = accent;
    roundRect(ctx, bx, by, bw, bh, 14);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, bx + 12, by + bh * 0.5 + 0.5);
    ctx.restore();
    ctx.restore();
    return;
  }

  // Translucent 3D Ghost Fold target preview when a crease line is ready
  if (p1 && p2 && Array.isArray(ghostFoldFaces) && ghostFoldFaces.length > 0 && !angleScrub) {
    ctx.save();
    for (const gf of ghostFoldFaces) {
      if (!gf.pts || gf.pts.length < 3) continue;
      const sc = [];
      let ok = true;
      for (const wp of gf.pts) {
        const cp = worldToCamera(wp, cam);
        if (cp.z <= 0.1) { ok = false; break; }
        sc.push(projectPoint(cp, width, height));
      }
      if (!ok) continue;
      ctx.beginPath();
      ctx.moveTo(sc[0].x, sc[0].y);
      for (let k = 1; k < sc.length; k++) ctx.lineTo(sc[k].x, sc[k].y);
      ctx.closePath();
      ctx.fillStyle = isMountain ? 'rgba(220, 38, 38, 0.16)' : 'rgba(37, 99, 235, 0.16)';
      ctx.fill();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = isMountain ? 'rgba(220, 38, 38, 0.72)' : 'rgba(37, 99, 235, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Tactile Corner Curl Preview when hovering a grabbable corner in Smart Fold mode
  if (hoverCorner && hoverCorner.pt && hoverCorner.inwardDir && !p1 && !dragStart) {
    const cWorld = hoverCorner.pt;
    const cIn = hoverCorner.inwardDir;
    const pTip = projectPoint(worldToCamera(cWorld, cam), width, height);
    const pCurl = projectPoint(worldToCamera(v3(cWorld.x + cIn.x * 0.17, cWorld.y + cIn.y * 0.17, (cWorld.z || 0) + 0.055), cam), width, height);
    const perp = norm(v3(-cIn.y, cIn.x, 0));
    const pE1 = projectPoint(worldToCamera(v3(cWorld.x + cIn.x * 0.12 + perp.x * 0.12, cWorld.y + cIn.y * 0.12 + perp.y * 0.12, cWorld.z || 0), cam), width, height);
    const pE2 = projectPoint(worldToCamera(v3(cWorld.x + cIn.x * 0.12 - perp.x * 0.12, cWorld.y + cIn.y * 0.12 - perp.y * 0.12, cWorld.z || 0), cam), width, height);
    ctx.save();
    // Soft shadow under the curled corner
    ctx.beginPath();
    ctx.moveTo(pE1.x, pE1.y);
    ctx.lineTo(pTip.x, pTip.y);
    ctx.lineTo(pE2.x, pE2.y);
    ctx.closePath();
    ctx.fillStyle = isDark ? 'rgba(0,0,0,0.40)' : 'rgba(40,26,14,0.22)';
    ctx.fill();
    // Curled underside flap peeking inward
    ctx.beginPath();
    ctx.moveTo(pE1.x, pE1.y);
    ctx.lineTo(pCurl.x, pCurl.y);
    ctx.lineTo(pE2.x, pE2.y);
    ctx.closePath();
    ctx.fillStyle = backColor || '#f7f1e3';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = accent;
    ctx.stroke();
    // Grab halo on tip
    ctx.beginPath();
    ctx.arc(pTip.x, pTip.y, 11, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(pTip.x, pTip.y, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.restore();
  }

  // On-paper 1-tap action pills once the fold line (p1 -> p2) is ready
  if (p1 && p2 && lineSideHints && lineSideHints.length > 0) {
    ctx.save();
    ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const gapPx = 5;
    const items = lineSideHints.map(h => {
      const pr = projectPoint(worldToCamera(h.worldPt, cam), width, height);
      const btns = Array.isArray(h.buttons) && h.buttons.length > 0
        ? h.buttons
        : [{ id: 'default', label: h.label, forceAll: true, primary: true }];
      const measured = btns.map(b => {
        const tw = ctx.measureText(b.label).width;
        return { ...b, bw: Math.max(48, tw + (b.primary ? 24 : 18)), bh: 26 };
      });
      const totalW = measured.reduce((acc, b) => acc + b.bw, 0) + gapPx * (measured.length - 1);
      return { ...h, x: pr.x, y: pr.y, bw: totalW, bh: 26, btns: measured };
    });
    // Prevent pill cluster overlap when two narrow regions sit close together on screen
    if (items.length === 2) {
      const a = items[0], b = items[1];
      const overlapX = (a.bw + b.bw) * 0.5 + 10 - Math.abs(b.x - a.x);
      const overlapY = (a.bh + b.bh) * 0.5 + 8 - Math.abs(b.y - a.y);
      if (overlapX > 0 && overlapY > 0) {
        const dy = b.y >= a.y ? 1 : -1;
        a.y -= dy * (overlapY * 0.5 + 3);
        b.y += dy * (overlapY * 0.5 + 3);
      }
    }
    for (const it of items) {
      const sideActive = hoverSide === 0 || it.side === hoverSide;
      ctx.globalAlpha = sideActive ? 0.98 : 0.45;
      const startX = Math.min(width - it.bw - 8, Math.max(8, it.x - it.bw * 0.5));
      const by = Math.min(height - it.bh - 8, Math.max(8, it.y - it.bh * 0.5));
      let curX = startX;
      for (const b of it.btns) {
        const isPrimary = !!b.primary;
        const isHoverSide = hoverSide === it.side;
        ctx.fillStyle = isPrimary
          ? (isHoverSide ? accent : (isDark ? 'rgba(30, 27, 25, 0.94)' : 'rgba(255, 255, 255, 0.96)'))
          : (isDark ? 'rgba(42, 39, 46, 0.92)' : 'rgba(246, 241, 234, 0.96)');
        roundRect(ctx, curX, by, b.bw, b.bh, 13);
        ctx.fill();
        ctx.lineWidth = isPrimary ? 1.8 : 1.25;
        ctx.strokeStyle = isPrimary ? (isHoverSide ? '#ffffff' : accent) : (isDark ? 'rgba(255,255,255,0.28)' : 'rgba(41,37,36,0.28)');
        ctx.stroke();

        let textX = curX + b.bw * 0.5;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (isPrimary) {
          ctx.beginPath();
          ctx.arc(curX + 10.5, by + b.bh * 0.5, 3.0, 0, Math.PI * 2);
          ctx.fillStyle = isHoverSide ? '#ffffff' : accent;
          ctx.fill();
          ctx.textAlign = 'left';
          textX = curX + 18;
        }
        ctx.fillStyle = (isPrimary && isHoverSide) ? '#ffffff' : (isDark ? '#fafaf9' : '#1c1917');
        ctx.fillText(b.label, textX, by + b.bh * 0.5 + 0.5);

        cam.actionPillRects.push({
          x: curX,
          y: by,
          w: b.bw,
          h: b.bh,
          side: it.side,
          forceAllLayers: b.forceAll !== false,
          id: b.id,
        });
        curX += b.bw + gapPx;
      }
      ctx.textAlign = 'left';
    }
    ctx.restore();
  }

  // Direct 1-click refold cue when hovering an existing flat 3D pre-crease / unfolded scar
  if (hoveredFlatCrease && hoveredFlatCrease.seg3d && !p1 && !dragStart) {
    const { seg3d, label = '', isMountain: crMtn = false } = hoveredFlatCrease;
    const c1 = worldToCamera(seg3d.p1, cam);
    const c2 = worldToCamera(seg3d.p2, cam);
    if (c1.z > 0.1 && c2.z > 0.1) {
      const s1 = projectPoint(c1, width, height);
      const s2 = projectPoint(c2, width, height);
      const crColor = crMtn ? '#dc2626' : '#2563eb';
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.strokeStyle = crMtn ? 'rgba(220, 38, 38, 0.24)' : 'rgba(37, 99, 235, 0.24)';
      ctx.lineWidth = 9;
      ctx.stroke();

      ctx.beginPath();
      ctx.setLineDash(crMtn ? [9, 4, 2, 4] : [7, 5]);
      ctx.strokeStyle = crColor;
      ctx.lineWidth = 2.4;
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      if (label) {
        const mx = (s1.x + s2.x) * 0.5;
        const my = (s1.y + s2.y) * 0.5;
        ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        const tw = ctx.measureText(label).width;
        const bw = tw + 16, bh = 22;
        const bx = Math.min(width - bw - 8, Math.max(8, mx - bw * 0.5));
        const by = Math.max(52, my - 28);
        ctx.fillStyle = isDark ? 'rgba(24, 22, 20, 0.92)' : 'rgba(255, 255, 255, 0.95)';
        roundRect(ctx, bx, by, bw, bh, 11);
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = crColor;
        ctx.stroke();
        ctx.fillStyle = isDark ? '#fafaf9' : '#1c1917';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + 8, by + bh * 0.5 + 0.5);
      }
      ctx.restore();
    }
  }

  // Direct on-paper 3D Pull / Open Pocket / Boat Hull interactive handle
  drawPull3DHandle();

  drawUnfoldHoldRing();
  ctx.restore();
}

function drawGifHudOverlay(ctx, width, height, hud, isDark) {
  const { title, stepLabel, technique, stepNum, totalSteps, progress } = hud;
  ctx.save();

  // Top-left subtle watermark badge
  const pad = Math.round(width * 0.03);
  const titleFontSize = Math.max(12, Math.round(width * 0.025));
  ctx.font = `600 ${titleFontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const titleW = ctx.measureText(title).width;
  const pillH = Math.round(titleFontSize * 1.9);

  ctx.fillStyle = isDark ? 'rgba(20, 19, 24, 0.72)' : 'rgba(255, 252, 247, 0.84)';
  roundRect(ctx, pad, pad, titleW + 22, pillH, 8);
  ctx.fill();
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(120,100,80,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = isDark ? '#f5f2eb' : '#292524';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, pad + 11, pad + pillH * 0.52);

  // Bottom bar with step caption & smooth progress
  const barH = Math.max(40, Math.round(height * 0.115));
  const barY = height - barH;
  ctx.fillStyle = isDark ? 'rgba(18, 17, 22, 0.82)' : 'rgba(255, 252, 247, 0.88)';
  ctx.fillRect(0, barY, width, barH);

  // Progress line at top of bottom bar
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(120,100,80,0.16)';
  ctx.fillRect(0, barY, width, 3);
  ctx.fillStyle = '#cf4436';
  ctx.fillRect(0, barY, Math.round(width * Math.max(0, Math.min(1, progress))), 3);

  const captionSize = Math.max(11, Math.round(width * 0.022));
  const badgeSize = Math.max(10, Math.round(width * 0.018));

  // Step counter chip
  const stepText = totalSteps > 0 ? `${stepNum}/${totalSteps}` : '3D';
  ctx.font = `700 ${badgeSize}px monospace`;
  const chipW = ctx.measureText(stepText).width + 14;
  const chipH = Math.round(barH * 0.52);
  const chipY = barY + (barH - chipH) * 0.5 + 1;
  ctx.fillStyle = '#cf4436';
  roundRect(ctx, pad, chipY, chipW, chipH, 5);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(stepText, pad + 7, chipY + chipH * 0.52);

  // Step label
  ctx.font = `600 ${captionSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  ctx.fillStyle = isDark ? '#f5f2eb' : '#1c1917';
  const labelText = technique && !String(stepLabel).includes(technique) ? `[${technique}] ${stepLabel}` : stepLabel;
  ctx.fillText(labelText, pad + chipW + 10, barY + barH * 0.54);

  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Render the 2D Crease Pattern (전개도) mini-canvas showing all Valley (blue)
 * and Mountain (red) crease lines mapped onto the paper's true aspect ratio;
 * creases that lie open again (`isFlat`) are thin grey lines.
 */
export function renderCreasePattern2D(ctx, size, creases, isDark = false, paperAspect = 1, faces = null, cuts = null, options = {}) {
  const { highlightedCrease = null, kawasaki = null } = options || {};
  ctx.clearRect(0, 0, size, size);
  const pad = 10;
  const maxInner = size - pad * 2;
  const aspect = Math.max(0.25, Math.min(4.0, Number.isFinite(paperAspect) && paperAspect > 0 ? paperAspect : 1));
  const drawW = aspect >= 1 ? maxInner : maxInner * aspect;
  const drawH = aspect >= 1 ? maxInner / aspect : maxInner;
  const ox = (size - drawW) * 0.5;
  const oy = (size - drawH) * 0.5;
  const toX = (u) => ox + u * drawW;
  const toY = (v) => oy + (1 - v) * drawH;

  const paperFill = isDark ? '#25232a' : '#fbf8f2';
  const edgeStroke = isDark ? 'rgba(255,255,255,0.25)' : 'rgba(120,100,80,0.4)';
  const hasCuts = Array.isArray(cuts) && cuts.length > 0 && Array.isArray(faces) && faces.some(f => f.uvs && f.uvs.length >= 3);

  ctx.save();
  if (hasCuts) {
    // Ghost of the original sheet, then the paper that is actually left after cutting
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(120,100,80,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, drawW, drawH);
    ctx.setLineDash([]);
    ctx.beginPath();
    for (const f of faces) {
      if (!f.uvs || f.uvs.length < 3) continue;
      ctx.moveTo(toX(f.uvs[0].u), toY(f.uvs[0].v));
      for (let k = 1; k < f.uvs.length; k++) ctx.lineTo(toX(f.uvs[k].u), toY(f.uvs[k].v));
      ctx.closePath();
    }
    ctx.fillStyle = paperFill;
    ctx.fill('nonzero');
    ctx.strokeStyle = paperFill;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.clip('nonzero');
  } else {
    ctx.fillStyle = paperFill;
    ctx.strokeStyle = edgeStroke;
    ctx.lineWidth = 1.5;
    ctx.fillRect(ox, oy, drawW, drawH);
    ctx.strokeRect(ox, oy, drawW, drawH);
  }

  if (creases && creases.length > 0) {
    ctx.lineCap = 'round';
    const isSameCrease = (a, b) => a && b && (
      (Math.abs(a.u1 - b.u1) < 1e-4 && Math.abs(a.v1 - b.v1) < 1e-4 && Math.abs(a.u2 - b.u2) < 1e-4 && Math.abs(a.v2 - b.v2) < 1e-4) ||
      (Math.abs(a.u1 - b.u2) < 1e-4 && Math.abs(a.v1 - b.v2) < 1e-4 && Math.abs(a.u2 - b.u1) < 1e-4 && Math.abs(a.v2 - b.v1) < 1e-4)
    );
    for (const c of creases) {
      const isM = c.type === 'mountain';
      const isHL = highlightedCrease && isSameCrease(c, highlightedCrease);
      if (isHL) {
        ctx.beginPath();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
        ctx.lineWidth = Math.max(6, size * 0.028);
        ctx.moveTo(toX(c.u1), toY(c.v1));
        ctx.lineTo(toX(c.u2), toY(c.v2));
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.setLineDash(isHL || c.isFlat ? [] : (isM ? [5, 2.5, 1.5, 2.5] : [4, 3]));
      ctx.strokeStyle = isHL ? '#f59e0b' : c.isFlat ? (isDark ? 'rgba(255,255,255,0.28)' : 'rgba(120,100,80,0.38)') : (isM ? '#dc2626' : '#2563eb');
      ctx.lineWidth = isHL ? Math.max(2.6, size * 0.011) : c.isFlat ? 0.9 : 1.35;
      ctx.moveTo(toX(c.u1), toY(c.v1));
      ctx.lineTo(toX(c.u2), toY(c.v2));
      ctx.stroke();
    }
  }
  ctx.restore();

  if (hasCuts) {
    // Surviving outer paper perimeter + scissor-cut edges (avoids unclipped tails & missing uncut borders)
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.75)' : 'rgba(41,37,36,0.85)';
    ctx.lineWidth = 1.4;
    const seenEdges = new Set();
    const q = (n) => Math.round(n * 1000);
    ctx.beginPath();
    let drewEdge = false;
    for (const f of faces) {
      if (!f.uvs || f.uvs.length < 3) continue;
      const uvs = f.uvs;
      for (let i = 0; i < uvs.length; i++) {
        const a = uvs[i], b = uvs[(i + 1) % uvs.length];
        if (!isBoundaryUVEdge(a, b) && !isOnCutUV(a, b, cuts)) continue;
        const ka = `${q(a.u)},${q(a.v)}`, kb = `${q(b.u)},${q(b.v)}`;
        if (ka === kb) continue;
        const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        ctx.moveTo(toX(a.u), toY(a.v));
        ctx.lineTo(toX(b.u), toY(b.v));
        drewEdge = true;
      }
    }
    if (!drewEdge) {
      for (const c of cuts) {
        ctx.moveTo(toX(c.u1), toY(c.v1));
        ctx.lineTo(toX(c.u2), toY(c.v2));
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Kawasaki 180° flat-foldability vertex markers on 2D CP
  if (kawasaki && Array.isArray(kawasaki.vertices) && kawasaki.vertices.length > 0) {
    const showDetails = size >= 220;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const r = showDetails ? 8 : 5;
    for (const kv of kawasaki.vertices) {
      const px = toX(kv.u), py = toY(kv.v);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = kv.valid ? 'rgba(22, 163, 74, 0.90)' : 'rgba(220, 38, 38, 0.92)';
      ctx.fill();
      ctx.lineWidth = showDetails ? 1.6 : 1.0;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      if (showDetails) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(kv.valid ? '✓' : '!', px, py + 0.5);
        if (!kv.valid && Number.isFinite(kv.errorDeg)) {
          const dLabel = `Δ${Math.round(kv.errorDeg)}°`;
          ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
          const tw = ctx.measureText(dLabel).width;
          ctx.fillStyle = 'rgba(220, 38, 38, 0.92)';
          roundRect(ctx, px - tw * 0.5 - 4, py + r + 2, tw + 8, 13, 6.5);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(dLabel, px, py + r + 9);
        }
      }
    }
    ctx.restore();
  }
}
