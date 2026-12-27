// ============================================================================
// origamiAnalysis.js — Kawasaki Flat-Foldability Checker, Standard FOLD v1.1
//                      Import/Export, & 2D Crease Pattern Hit-Testing
// ============================================================================

import { dot, v3 } from './math3d.js';
import { creasePatternOf, frontOfSheet, netOfSheets } from './creasePattern.js';
import { sheetsOverlap } from './planarEngine.js';
import { isOnCutUV } from './renderer3d.js';

/**
 * Segment-segment intersection in 2D metric space.
 * Returns { t, u, x, y } if segments intersect strictly or near endpoints.
 */
function segIntersectParams2D(ax, ay, bx, by, cx, cy, dx, dy) {
  const rX = bx - ax, rY = by - ay;
  const sX = dx - cx, sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = cx - ax, qpy = cy - ay;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  const eps = 1e-5;
  if (t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps) {
    const tc = Math.max(0, Math.min(1, t));
    return {
      t: tc,
      u: Math.max(0, Math.min(1, u)),
      x: ax + rX * tc,
      y: ay + rY * tc,
    };
  }
  return null;
}

/**
 * Lines { x1, y1, x2, y2 } as a net: cut wherever two of them cross or touch, ends closer than `tol` are one point.
 * Returns { points: [{ x, y }], edges: [{ a, b, seg, angle }] }.
 */
function splitWhereLinesCross(segs, tol = 0.008) {
  const splits = segs.map(() => [0, 1]), points = [], edges = [];
  const split = (i, t) => { if (t > 1e-3 && t < 1 - 1e-3) splits[i].push(t); };
  segs.forEach((a, i) => segs.forEach((b, k) => {
    if (k === i) return;
    const hit = k > i && segIntersectParams2D(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1, b.x2, b.y2);
    if (hit) {
      split(i, hit.t);
      split(k, hit.u);
    }
    // (a line that ends on another one may stop a hair short of it)
    const x = a.x2 - a.x1, y = a.y2 - a.y1, L = x * x + y * y;
    for (const [px, py] of [[b.x1, b.y1], [b.x2, b.y2]]) {
      if (Math.abs((px - a.x1) * y - (py - a.y1) * x) < 2e-3 * Math.sqrt(L)) split(i, ((px - a.x1) * x + (py - a.y1) * y) / L);
    }
  }));
  const pointAt = (x, y) => {
    const known = points.findIndex(p => Math.hypot(p.x - x, p.y - y) < tol);
    return known >= 0 ? known : points.push({ x, y }) - 1;
  };
  segs.forEach((seg, i) => {
    const at = (t) => ({ x: seg.x1 + (seg.x2 - seg.x1) * t, y: seg.y1 + (seg.y2 - seg.y1) * t });
    const cuts = splits[i].sort((p, q) => p - q).filter((t, k, all) => !k || t - all[k - 1] > 1e-3);
    for (let k = 1; k < cuts.length; k++) {
      const p = at(cuts[k - 1]), q = at(cuts[k]);
      if (Math.hypot(q.x - p.x, q.y - p.y) < 1e-3) continue;
      const a = pointAt(p.x, p.y), b = pointAt(q.x, q.y);
      if (a !== b) edges.push({ a, b, seg, angle: Math.atan2(q.y - p.y, q.x - p.x) });
    }
  });
  return { points, edges };
}

/**
 * Analyze interior vertices of a 2D crease pattern using Kawasaki's Theorem
 * (sum of alternating sector angles == 180°) and Maekawa's Theorem (|M - V| == 2)
 * in true metric paper space (u scaled by paperAspect).
 */
export function analyzeCreasePatternKawasaki(creases, paperAspect = 1) {
  const aspect = Math.max(0.25, Math.min(4.0, Number.isFinite(paperAspect) && paperAspect > 0 ? paperAspect : 1));
  const safeCreases = Array.isArray(creases) ? creases : [];
  if (safeCreases.length === 0) {
    return { vertices: [], validCount: 0, invalidCount: 0, allValid: true, totalInterior: 0 };
  }

  // Convert creases into metric coordinates
  const segs = [];
  for (const c of safeCreases) {
    if (!c || ![c.u1, c.v1, c.u2, c.v2].every(Number.isFinite)) continue;
    const seg = { x1: c.u1 * aspect, y1: c.v1, x2: c.u2 * aspect, y2: c.v2, type: c.type === 'mountain' ? 'mountain' : 'valley' };
    if (Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1) >= 1e-4) segs.push(seg);
  }

  // Crossing creases meet in a corner as well
  const { points, edges } = splitWhereLinesCross(segs);
  const vList = points.map(({ x, y }) => ({ u: x / aspect, v: y, edges: [] }));
  for (const { a, b, seg, angle } of edges) {
    vList[a].edges.push({ angle, type: seg.type, to: b });
    vList[b].edges.push({ angle: angle > 0 ? angle - Math.PI : angle + Math.PI, type: seg.type, to: a });
  }

  const vertices = [];
  let validCount = 0;
  let invalidCount = 0;
  const edgeEps = 0.018;

  for (const vt of vList) {
    // Only test strictly interior vertices (away from outer paper boundary)
    if (vt.u <= edgeEps || vt.u >= 1 - edgeEps || vt.v <= edgeEps || vt.v >= 1 - edgeEps) continue;
    // Deduplicate collinear/overlapping incident rays
    vt.edges.sort((a, b) => a.angle - b.angle);
    const dedup = [];
    for (const e of vt.edges) {
      const prev = dedup[dedup.length - 1];
      if (!prev || Math.abs(e.angle - prev.angle) > 0.035) {
        dedup.push(e);
      }
    }
    if (dedup.length >= 2) {
      const first = dedup[0];
      const last = dedup[dedup.length - 1];
      if (Math.abs((first.angle + Math.PI * 2) - last.angle) <= 0.035) {
        dedup.pop();
      }
    }
    if (dedup.length < 3) continue;

    const sectorAngles = [];
    let oddSum = 0, evenSum = 0;
    let mCount = 0, vCount = 0;
    for (let i = 0; i < dedup.length; i++) {
      const cur = dedup[i];
      const nxt = dedup[(i + 1) % dedup.length];
      let d = nxt.angle - cur.angle;
      if (d <= 0) d += Math.PI * 2;
      const deg = (d * 180) / Math.PI;
      sectorAngles.push(deg);
      if (i % 2 === 0) evenSum += deg;
      else oddSum += deg;
      if (cur.type === 'mountain') mCount++;
      else vCount++;
    }

    const degree = dedup.length;
    const isEvenDegree = degree % 2 === 0;
    const kawasakiErrorDeg = isEvenDegree ? Math.abs(evenSum - 180) : 180;
    const kawasakiValid = isEvenDegree && kawasakiErrorDeg <= 2.5;
    const maekawaValid = Math.abs(mCount - vCount) === 2;
    const valid = kawasakiValid;

    if (valid) validCount++;
    else invalidCount++;

    vertices.push({
      u: Number(vt.u.toFixed(5)),
      v: Number(vt.v.toFixed(5)),
      degree,
      evenSumDeg: Number(evenSum.toFixed(1)),
      oddSumDeg: Number(oddSum.toFixed(1)),
      errorDeg: Number(kawasakiErrorDeg.toFixed(1)),
      mountainCount: mCount,
      valleyCount: vCount,
      kawasakiValid,
      maekawaValid,
      valid,
    });
  }

  return {
    vertices,
    validCount,
    invalidCount,
    allValid: invalidCount === 0,
    totalInterior: vertices.length,
  };
}

/** The same check on a pattern of creasePatternOf(): what lies open again does not count, unless nothing is folded at all. */
export function checkFlatFoldable(pattern, paperAspect = 1) {
  const folded = pattern.filter(c => !c.isFlat);
  return analyzeCreasePatternKawasaki(folded.length ? folded : pattern, paperAspect);
}

/**
 * Hit-test a 2D canvas coordinate (px, py) against rendered creases.
 * Returns { crease, index, distPx } or null.
 */
export function hitTestCrease2D(px, py, size, creases, paperAspect = 1, maxDistPx = 10) {
  if (!Array.isArray(creases) || creases.length === 0 || !size) return null;
  const pad = 10;
  const maxInner = size - pad * 2;
  const aspect = Math.max(0.25, Math.min(4.0, Number.isFinite(paperAspect) && paperAspect > 0 ? paperAspect : 1));
  const drawW = aspect >= 1 ? maxInner : maxInner * aspect;
  const drawH = aspect >= 1 ? maxInner / aspect : maxInner;
  const ox = (size - drawW) * 0.5;
  const oy = (size - drawH) * 0.5;
  const toX = (u) => ox + u * drawW;
  const toY = (v) => oy + (1 - v) * drawH;

  let best = null;
  let bestDist = maxDistPx;
  for (let i = 0; i < creases.length; i++) {
    const c = creases[i];
    if (!c) continue;
    const x1 = toX(c.u1), y1 = toY(c.v1);
    const x2 = toX(c.u2), y2 = toY(c.v2);
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let d;
    if (lenSq < 1e-4) {
      d = Math.hypot(px - x1, py - y1);
    } else {
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
      d = Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
    }
    if (d <= bestDist) {
      bestDist = d;
      best = { crease: c, index: i, distPx: d };
    }
  }
  return best;
}

const LETTER = { valley: 'V', mountain: 'M' };

/** Which of two sheets lies on the other, for each pair pressed together: [f, g, 1] = f lies on the front of g, -1 on its back. */
function ordersOfSheets(sheets) {
  const orders = [], upOf = (f) => f.up || v3(0, 0, 1);
  sheets.forEach((f, i) => sheets.slice(i + 1).forEach((g, k) => {
    if (!sheetsOverlap(f.pts, g.pts)) return;
    const up = upOf(g), over = (dot(upOf(f), up) < 0 ? -f.layer : f.layer) - g.layer;
    if (Math.abs(over) > 1e-4) orders.push([i, i + 1 + k, over * dot(frontOfSheet(g).n, up) > 0 ? 1 : -1]);
  }));
  return orders;
}

/**
 * Build a standard FOLD v1.1 JSON document: the folded paper and, as a second frame, its crease pattern seen from the
 * front of the paper, both with the same corners, edges and sheets (+ optional origami3d:work metadata).
 */
export function buildFoldFileObject(frameData, options = {}) {
  const {
    title = 'Origami 3D Model',
    paper = { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
    workPayload = null,
    appVersion = '2.1.0',
  } = options;

  const faces = Array.isArray(frameData?.faces) ? frameData.faces : [], cuts = Array.isArray(frameData?.cuts) ? frameData.cuts : [];
  const aspect = Math.max(0.25, Math.min(4.0, (paper?.width || 2) / (paper?.height || 2)));
  const round = (n) => Number((Number.isFinite(n) ? n : 0).toFixed(5)) || 0;

  const { corners, edges, rings, sheets } = netOfSheets(faces, cuts.length > 0);
  const flatSpot = ({ u, v }) => [round(u * aspect), round(v)];
  const net = {
    edges_vertices: edges.map(e => [e.a, e.b]),
    edges_assignment: edges.map(e => (e.faces.length < 2 ? 'B' : isOnCutUV(corners[e.a], corners[e.b], cuts) ? 'C' : LETTER[e.way] || 'F')),
    edges_foldAngle: edges.map(e => round(e.bend)),
    faces_vertices: rings,
  };
  const pattern = { frame_classes: ['creasePattern'], frame_attributes: ['2D'], vertices_coords: corners.map(flatSpot), ...net };

  // Lines that are only drawn on the paper so far: where they cross the net there are corners as well
  const drawn = creasePatternOf({ faces, creases: frameData?.creases || [] }).filter(c => c.imported);
  if (drawn.length) {
    const lines = [
      ...edges.map((e, i) => ({ a: corners[e.a], b: corners[e.b], letter: net.edges_assignment[i] })),
      ...drawn.map(c => ({ a: { u: c.u1, v: c.v1 }, b: { u: c.u2, v: c.v2 }, letter: c.isFlat ? 'F' : LETTER[c.type] })),
    ].map(({ a, b, letter }) => ({ x1: a.u * aspect, y1: a.v, x2: b.u * aspect, y2: b.v, letter }));
    const plan = splitWhereLinesCross(lines, 2e-3), letters = new Map(); // (what is folded or cut goes before what is drawn there)
    for (const { a, b, seg } of plan.edges) if (!letters.has(`${Math.min(a, b)} ${Math.max(a, b)}`)) letters.set(`${Math.min(a, b)} ${Math.max(a, b)}`, seg.letter);
    Object.assign(pattern, { vertices_coords: plan.points.map(({ x, y }) => [round(x), round(y)]), edges_vertices: [...letters.keys()].map(key => key.split(' ').map(Number)), edges_assignment: [...letters.values()] });
    delete pattern.edges_foldAngle;
    delete pattern.faces_vertices;
  }

  const out = {
    file_spec: 1.1,
    file_creator: `Origami 3D Studio v${appVersion}`,
    file_author: 'Origami 3D Studio User',
    file_title: String(title || 'Origami 3D Model'),
    file_classes: ['singleModel'],
    frame_classes: ['foldedForm'],
    frame_attributes: ['3D'],
    vertices_coords: corners.map(({ p }) => [round(p.x), round(p.y), round(p.z)]),
    ...net,
    faceOrders: ordersOfSheets(sheets),
    file_frames: [pattern],
  };

  if (workPayload && typeof workPayload === 'object') {
    out['origami3d:work'] = workPayload;
  }
  return out;
}

/**
 * Parse a standard FOLD v1.1 JSON text.
 * If it contains `origami3d:work`, restores the full animated work payload.
 * Otherwise extracts 2D crease lines into a `creasePattern` Free Fold step.
 */
export function parseFoldFileText(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object') return null;

  if (obj['origami3d:work'] && typeof obj['origami3d:work'] === 'object') {
    const w = obj['origami3d:work'];
    if (Array.isArray(w.steps)) return w;
  }

  const isFoldLike = obj.file_spec !== undefined ||
    (Array.isArray(obj.vertices_coords) && Array.isArray(obj.edges_vertices)) ||
    Array.isArray(obj.file_frames);
  if (!isFoldLike) return null;

  // Prefer a 2D creasePattern frame if available
  let cpFrame = null;
  if (Array.isArray(obj.file_frames)) {
    cpFrame = obj.file_frames.find(fr => fr && Array.isArray(fr.frame_classes) && fr.frame_classes.includes('creasePattern')) || null;
  }
  if (!cpFrame && Array.isArray(obj.vertices_coords) && Array.isArray(obj.edges_vertices)) {
    cpFrame = obj;
  }
  if (!cpFrame || !Array.isArray(cpFrame.vertices_coords) || !Array.isArray(cpFrame.edges_vertices)) {
    return null;
  }

  const verts = cpFrame.vertices_coords;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const pt of verts) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    if (pt[0] < minX) minX = pt[0];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] < minY) minY = pt[1];
    if (pt[1] > maxY) maxY = pt[1];
  }
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (!Number.isFinite(spanX) || !Number.isFinite(spanY) || spanX < 1e-6 || spanY < 1e-6) {
    return null;
  }

  const assigns = Array.isArray(cpFrame.edges_assignment) ? cpFrame.edges_assignment : [];
  const creases = [];
  for (let i = 0; i < cpFrame.edges_vertices.length; i++) {
    const pair = cpFrame.edges_vertices[i];
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const pA = verts[pair[0]], pB = verts[pair[1]];
    if (!pA || !pB) continue;
    const asn = String(assigns[i] || 'U').toUpperCase();
    if (asn === 'B' || asn === 'C' || asn === 'J') continue;
    const u1 = Math.max(0, Math.min(1, (pA[0] - minX) / spanX));
    const v1 = Math.max(0, Math.min(1, (pA[1] - minY) / spanY));
    const u2 = Math.max(0, Math.min(1, (pB[0] - minX) / spanX));
    const v2 = Math.max(0, Math.min(1, (pB[1] - minY) / spanY));
    if (Math.hypot(u2 - u1, v2 - v1) < 1e-4) continue;
    creases.push({
      u1: Number(u1.toFixed(5)),
      v1: Number(v1.toFixed(5)),
      u2: Number(u2.toFixed(5)),
      v2: Number(v2.toFixed(5)),
      type: asn === 'M' ? 'mountain' : 'valley',
      ...(asn === 'F' ? { isFlat: true } : {}),
    });
  }

  const ratio = Math.max(0.25, Math.min(4.0, spanX / spanY));
  const width = ratio >= 1 ? 2.0 : Number((2.0 * ratio).toFixed(4));
  const height = ratio >= 1 ? Number((2.0 / ratio).toFixed(4)) : 2.0;
  const cmW = Number((width * 7.5).toFixed(1));
  const cmH = Number((height * 7.5).toFixed(1));
  const title = typeof obj.file_title === 'string' && obj.file_title.trim()
    ? obj.file_title.trim().slice(0, 80)
    : 'Imported FOLD Pattern';

  return {
    title,
    paper: {
      presetId: Math.abs(ratio - 1) < 0.02 ? 'square' : 'custom',
      width,
      height,
      rotationDeg: 0,
      cmW,
      cmH,
    },
    frontColor: '#cf4436',
    backColor: '#f7f1e3',
    paperPattern: 'washi',
    steps: creases.length > 0 ? [{
      type: 'creasePattern',
      creases,
      label: 'FOLD Crease Pattern',
      labelEn: 'FOLD Crease Pattern',
      labelKo: 'FOLD 전개도 불러오기',
      technique: 'FOLD Import',
      techniqueEn: 'FOLD Import',
      techniqueKo: 'FOLD 가져오기',
      descEn: `Imported ${creases.length} crease lines from a standard FOLD v1.1 file.`,
      descKo: `표준 FOLD v1.1 파일에서 주름선 ${creases.length}개를 불러왔습니다.`,
    }] : [],
  };
}
