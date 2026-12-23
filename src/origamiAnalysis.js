// ============================================================================
// origamiAnalysis.js — Kawasaki Flat-Foldability Checker, Standard FOLD v1.1
//                      Import/Export, & 2D Crease Pattern Hit-Testing
// ============================================================================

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
  for (let i = 0; i < safeCreases.length; i++) {
    const c = safeCreases[i];
    if (!c || ![c.u1, c.v1, c.u2, c.v2].every(Number.isFinite)) continue;
    const x1 = c.u1 * aspect, y1 = c.v1;
    const x2 = c.u2 * aspect, y2 = c.v2;
    if (Math.hypot(x2 - x1, y2 - y1) < 1e-4) continue;
    segs.push({
      x1, y1, x2, y2,
      type: c.type === 'mountain' ? 'mountain' : 'valley',
      splits: [0, 1],
    });
  }

  // Find all pairwise intersections so crossing creases produce interior vertices
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i];
    for (let j = i + 1; j < segs.length; j++) {
      const b = segs[j];
      const hit = segIntersectParams2D(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1, b.x2, b.y2);
      if (!hit) continue;
      if (hit.t > 1e-3 && hit.t < 1 - 1e-3) a.splits.push(hit.t);
      if (hit.u > 1e-3 && hit.u < 1 - 1e-3) b.splits.push(hit.u);
    }
  }

  // Cluster vertices within tolerance
  const tol = 0.008;
  const vList = [];
  const getVertId = (mx, my) => {
    for (let i = 0; i < vList.length; i++) {
      if (Math.hypot(vList[i].mx - mx, vList[i].my - my) < tol) return i;
    }
    vList.push({ mx, my, u: mx / aspect, v: my, edges: [] });
    return vList.length - 1;
  };

  for (const s of segs) {
    s.splits.sort((a, b) => a - b);
    const uniq = [s.splits[0]];
    for (let k = 1; k < s.splits.length; k++) {
      if (s.splits[k] - uniq[uniq.length - 1] > 1e-3) uniq.push(s.splits[k]);
    }
    for (let k = 0; k < uniq.length - 1; k++) {
      const t0 = uniq[k], t1 = uniq[k + 1];
      const ax = s.x1 + (s.x2 - s.x1) * t0;
      const ay = s.y1 + (s.y2 - s.y1) * t0;
      const bx = s.x1 + (s.x2 - s.x1) * t1;
      const by = s.y1 + (s.y2 - s.y1) * t1;
      if (Math.hypot(bx - ax, by - ay) < 1e-3) continue;
      const idA = getVertId(ax, ay);
      const idB = getVertId(bx, by);
      if (idA === idB) continue;
      const angAB = Math.atan2(by - ay, bx - ax);
      const angBA = Math.atan2(ay - by, ax - bx);
      vList[idA].edges.push({ angle: angAB, type: s.type, to: idB });
      vList[idB].edges.push({ angle: angBA, type: s.type, to: idA });
    }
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

/**
 * Build a standard FOLD v1.1 JSON document with both the folded 3D mesh
 * and an unfolded 2D crease-pattern frame (+ optional origami3d:work metadata).
 */
export function buildFoldFileObject(frameData, options = {}) {
  const {
    title = 'Origami 3D Model',
    paper = { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
    workPayload = null,
    appVersion = '2.1.0',
  } = options;

  const faces = Array.isArray(frameData?.faces) ? frameData.faces : [];
  const creases = Array.isArray(frameData?.creases) ? frameData.creases : [];
  const aspect = Math.max(0.25, Math.min(4.0, (paper?.width || 2) / (paper?.height || 2)));

  // 1. Folded 3D mesh
  const vMap3 = new Map();
  const verticesCoords3 = [];
  const facesVertices3 = [];
  const q3 = (n) => Math.round((Number.isFinite(n) ? n : 0) * 10000);
  const addV3 = (p) => {
    const key = `${q3(p.x)},${q3(p.y)},${q3(p.z)}`;
    if (vMap3.has(key)) return vMap3.get(key);
    const id = verticesCoords3.length;
    verticesCoords3.push([
      Number((p.x || 0).toFixed(5)),
      Number((p.y || 0).toFixed(5)),
      Number((p.z || 0).toFixed(5)),
    ]);
    vMap3.set(key, id);
    return id;
  };
  const edgeMap3 = new Map();
  const edgesVertices3 = [];
  const edgesAssignment3 = [];
  const addE3 = (a, b, assign = 'U') => {
    if (a === b) return;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (edgeMap3.has(key)) return;
    edgeMap3.set(key, edgesVertices3.length);
    edgesVertices3.push(a < b ? [a, b] : [b, a]);
    edgesAssignment3.push(assign);
  };
  for (const f of faces) {
    if (!f?.pts || f.pts.length < 3) continue;
    const fv = f.pts.map(addV3);
    facesVertices3.push(fv);
    for (let i = 0; i < fv.length; i++) {
      addE3(fv[i], fv[(i + 1) % fv.length], 'U');
    }
  }

  // 2. Unfolded 2D Crease Pattern frame
  const cpVerts = [];
  const cpVMap = new Map();
  const addV2 = (u, v) => {
    const cu = Math.max(0, Math.min(1, Number.isFinite(u) ? u : 0));
    const cv = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
    const key = `${Math.round(cu * 10000)},${Math.round(cv * 10000)}`;
    if (cpVMap.has(key)) return cpVMap.get(key);
    const id = cpVerts.length;
    cpVerts.push([Number((cu * aspect).toFixed(5)), Number(cv.toFixed(5))]);
    cpVMap.set(key, id);
    return id;
  };
  const cpEdges = [];
  const cpAssign = [];
  const cpEdgeMap = new Map();
  const addE2 = (a, b, assign) => {
    if (a === b) return;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (cpEdgeMap.has(key)) return;
    cpEdgeMap.set(key, cpEdges.length);
    cpEdges.push(a < b ? [a, b] : [b, a]);
    cpAssign.push(assign);
  };
  // Outer sheet boundary
  const c0 = addV2(0, 0), c1 = addV2(1, 0), c2 = addV2(1, 1), c3 = addV2(0, 1);
  addE2(c0, c1, 'B');
  addE2(c1, c2, 'B');
  addE2(c2, c3, 'B');
  addE2(c3, c0, 'B');
  for (const cr of creases) {
    if (!cr || ![cr.u1, cr.v1, cr.u2, cr.v2].every(Number.isFinite)) continue;
    const a = addV2(cr.u1, cr.v1);
    const b = addV2(cr.u2, cr.v2);
    addE2(a, b, cr.type === 'mountain' ? 'M' : 'V');
  }

  const out = {
    file_spec: 1.1,
    file_creator: `Origami 3D Studio v${appVersion}`,
    file_author: 'Origami 3D Studio User',
    file_title: String(title || 'Origami 3D Model'),
    file_classes: ['singleModel'],
    frame_classes: ['foldedForm'],
    frame_attributes: ['3D'],
    vertices_coords: verticesCoords3,
    edges_vertices: edgesVertices3,
    edges_assignment: edgesAssignment3,
    faces_vertices: facesVertices3,
    file_frames: [
      {
        frame_classes: ['creasePattern'],
        frame_attributes: ['2D'],
        vertices_coords: cpVerts,
        edges_vertices: cpEdges,
        edges_assignment: cpAssign,
      },
    ],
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
    if (asn === 'B' || asn === 'C') continue;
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
