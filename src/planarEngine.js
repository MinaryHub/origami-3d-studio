// ============================================================================
// planarEngine.js — Exact 3D Planar Origami Folding Kernel
// Supports: Valley Fold, Mountain Fold, Pre-crease, Pleat Fold, Flip, Rotate,
//           Symmetric Multi-Fold, Top/Bottom/All Layer Scope, 2D Crease Pattern
// ============================================================================

import {
  v3, add, sub, scale, dot, cross, norm, dist, lerp3,
  rotateAroundAxis, rotationAbout, splitPolygonByPlane, polyCentroid, polyNormal, polyArea3D,
  convexOutline, easeInOutCubic,
} from './math3d.js';
import { getPaperMaterial, applyCreaseMemoryRelief, solveInextensibleDeform } from './paperPhysics.js';
import { blowUp, blowUpInPieces } from './bag.js';
import { fourPockets, pocketsAtRest, mouthBetween } from './pockets.js';
import { creasesAsBent } from './creasePattern.js';
import { pleatsOf, pleatsToCome, stripsHanging } from './pleats.js';
import { applyCutMasks, isMereSeam, makeCutMask, noteSeams, outlinesOf, snipAlong, splitFaceByUVLine, uvBounds } from './scissors.js';

// Each face may carry `up`: the unit direction in which higher layer indices stack for
// that face. It is +z for paper lying in the table plane and is rotated together with
// flaps that are folded to a partial angle (e.g. a 90° fin), so the renderer can separate
// and order stacked layers inside ANY plane, not just the table plane.
const Z_UP = { x: 0, y: 0, z: 1 };
const ORIGIN = { x: 0, y: 0, z: 0 };
function upOf(f) { return f.up || Z_UP; }
function rotUp(f, axis, ang) {
  const r = rotateAroundAxis(upOf(f), ORIGIN, axis, ang);
  const l = Math.hypot(r.x, r.y, r.z) || 1;
  return { x: r.x / l, y: r.y / l, z: r.z / l };
}
function negUp(u) { return { x: -u.x, y: -u.y, z: -u.z }; }
/** Paper that is blown up goes on being round when it is turned: `ups` is which way is up at each corner, `lit` how it is turned to the light. */
const roundAs = (f, turn, isOver = false) => (!f.ups ? {} : {
  ups: f.ups.map(turn), smoothEdges: f.smoothEdges, ...(f.lit ? { lit: f.lit.map(turn) } : {}), ...(f.bulge ? { bulge: isOver ? -f.bulge : f.bulge } : {}),
  ...(f.buried ? { buried: isOver ? { above: f.buried.below, below: f.buried.above } : f.buried } : {}),
});

/** How far a step has come at the time `t`, unless it is told. */
const progressOf = (t, opts) => (Number.isFinite(opts?.progress) ? Math.max(0, Math.min(1, opts.progress)) : easeInOutCubic(t));

/** The normal of a plane, pointing the same way for every sheet in it */
const planeUp = (n) => (n.z < -1e-9 || (n.z <= 1e-9 && (n.y < -1e-9 || (n.y <= 1e-9 && n.x < 0))) ? scale(n, -1) : n);

/**
 * Two sheets folded up from either side stand back to back, or face to face: each counts its layers
 * its own way. Tells which ones count the other way round than their plane does; null if no such
 * sheets meet.
 */
function countedBackwards(faces) {
  if (faces.every(f => upOf(f).z > 0.999)) return null;
  const n = faces.map(f => planeUp(polyNormal(f.pts))), c = faces.map(f => polyCentroid(f.pts));
  const back = faces.map((f, i) => dot(upOf(f), n[i]) < 0);
  const meets = (i, j) => back[i] !== back[j] && dot(n[i], n[j]) > 0.996 && Math.abs(dot(n[i], sub(c[j], c[i]))) < 0.015;
  const both = faces.map((_, i) => faces.some((_q, j) => meets(i, j)));
  return both.includes(true) ? back.map((b, i) => b && both[i]) : null;
}

/**
 * Create an initial flat sheet of origami paper.
 * Default: 2x2 square centered at origin on z = 0.
 */
export function createInitialPaper(width = 2.0, height = 2.0, rotationDeg = 0) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const rad = (rotationDeg * Math.PI) / 180;
  const rot = (x, y) => ({
    x: x * Math.cos(rad) - y * Math.sin(rad),
    y: x * Math.sin(rad) + y * Math.cos(rad),
    z: 0,
  });

  const faces = [
    {
      pts: [rot(-hw, -hh), rot(hw, -hh), rot(hw, hh), rot(-hw, hh)],
      uvs: [
        { u: 0, v: 0 },
        { u: 1, v: 0 },
        { u: 1, v: 1 },
        { u: 0, v: 1 },
      ],
      layer: 0,
    },
  ];

  return {
    faces,
    creases: [], // 2D crease lines in UV space: { u1, v1, u2, v2, type: 'valley'|'mountain' }
    cuts: [], // 2D scissor-cut segments in UV space: { u1, v1, u2, v2 }
    cutMasks: [], // UV polygons removed by scissors (applied when older folds are replayed)
    width,
    height,
    rotationDeg,
  };
}

export function clonePaperState(state) {
  return {
    faces: state.faces.map(f => ({
      pts: f.pts.map(p => ({ x: p.x, y: p.y, z: p.z })),
      uvs: f.uvs.map(u => ({ u: u.u, v: u.v })),
      layer: f.layer,
      ...(f.up ? { up: { ...f.up } } : {}),
      ...(f.creepShift ? { creepShift: { ...f.creepShift } } : {}),
      ...roundAs(f, u => ({ ...u })),
    })),
    creases: state.creases.map(c => ({ ...c })),
    cuts: (state.cuts || []).map(c => ({ ...c })),
    cutMasks: state.cutMasks || [],
    width: state.width,
    height: state.height,
    rotationDeg: state.rotationDeg,
  };
}

function rotCreep(f, axis, ang) {
  if (!f || !f.creepShift) return undefined;
  return rotateAroundAxis(f.creepShift, v3(0, 0, 0), axis, ang);
}

function addCreep(base, dx, dy, dz) {
  const bx = base?.x || 0, by = base?.y || 0, bz = base?.z || 0;
  let nx = bx + dx, ny = by + dy, nz = bz + dz;
  const mag = Math.hypot(nx, ny, nz);
  if (mag > 0.022) {
    const s = 0.022 / mag;
    nx *= s; ny *= s; nz *= s;
  }
  return mag > 1e-5 ? { x: nx, y: ny, z: nz } : undefined;
}

/**
 * A flat polygon ready to be compared with many others: its corners (x, y, …) and the directions across its
 * sides, each with the stretch it covers itself (ux, uy, min, max, …).
 */
function silhouette(poly, tiny = 1e-7) {
  const n = poly.length, corners = new Float64Array(2 * n), sides = [];
  for (let i = 0; i < n; i++) { corners[2 * i] = poly[i].x; corners[2 * i + 1] = poly[i].y; }
  for (let i = 0; i < n; i++) {
    const p1 = poly[i], p2 = poly[(i + 1) % n];
    const nx = -(p2.y - p1.y), ny = p2.x - p1.x;
    const len = Math.hypot(nx, ny);
    if (len < tiny) continue;
    const ux = nx / len, uy = ny / len;
    let min = Infinity, max = -Infinity;
    for (let k = 0; k < corners.length; k += 2) { const v = corners[k] * ux + corners[k + 1] * uy; if (v < min) min = v; if (v > max) max = v; }
    sides.push(ux, uy, min, max);
  }
  return { corners, sides };
}
/** Do two of them overlap by more than `eps`? */
function silhouettesOverlap(a, b, eps = 1e-3) {
  for (const [{ sides }, { corners }] of [[a, b], [b, a]]) {
    for (let i = 0; i < sides.length; i += 4) {
      const ux = sides[i], uy = sides[i + 1];
      let min = Infinity, max = -Infinity;
      for (let k = 0; k < corners.length; k += 2) { const v = corners[k] * ux + corners[k + 1] * uy; if (v < min) min = v; if (v > max) max = v; }
      if (sides[i + 3] <= min + eps || max <= sides[i + 2] + eps) return false;
    }
  }
  return true;
}

/**
 * Local Stack Graph layer compression:
 * Groups faces sharing the exact same (plane-cluster, layer) and connected by UV/3D edges
 * (or sharing a flat crease with identical layer) into super-nodes, then adds directed edges
 * only between actually overlapping super-nodes. Independent non-overlapping flaps collapse
 * cleanly so global stack height reflects true physical overlap rather than fold count.
 */
export function compactLayers(faces) {
  // (round paper is drawn in many pieces: those of one sheet must stay on one level)
  if (!Array.isArray(faces) || faces.length === 0 || faces.some(f => f.ups)) return faces;
  const backwards = countedBackwards(faces);
  const turn = () => faces.forEach((f, i) => { if (backwards?.[i]) f.layer = 0 - f.layer; });
  turn();
  compactStacks(faces, !!backwards);
  turn();
  return faces;
}

function compactStacks(faces, leaning) {
  if (faces.length <= 2 && !leaning) {
    const unique = Array.from(new Set(faces.map(f => f.layer))).sort((a, b) => a - b);
    const map = new Map();
    const mid = (unique.length - 1) * 0.5;
    unique.forEach((val, idx) => map.set(val, idx - mid));
    for (const f of faces) f.layer = map.get(f.layer);
    return;
  }

  // Partition faces into parallel plane clusters (keeps tilted partial-angle stacks independent!)
  const planes = [];
  faces.forEach((f, idx) => {
    const n = planeUp(polyNormal(f.pts)), c = polyCentroid(f.pts);
    let cl = planes.find(q => dot(q.n, n) > 0.9999 && Math.abs(dot(q.n, sub(c, q.c))) < 2e-3);
    if (!cl) {
      const axX = norm(cross(n, Math.abs(n.x) < 0.9 ? v3(1, 0, 0) : v3(0, 1, 0)));
      planes.push(cl = { n, c, axX, axY: norm(cross(n, axX)), members: [] });
    }
    cl.members.push(idx);
  });
  // Sheets that lie on one another without being quite parallel make one stack as well. Two wings
  // spread to either side, at nearly the same tilt, do not.
  const lieTogether = (a, b) => a.members.some(i => b.members.some((j) => {
    const A = faces[i].pts, B = faces[j].pts;
    if (Math.abs(dot(a.n, sub(polyCentroid(B), polyCentroid(A)))) > 0.015) return false;
    const flat = (pts) => silhouette(pts.map(p => ({ x: dot(p, a.axX), y: dot(p, a.axY) })));
    return silhouettesOverlap(flat(A), flat(B));
  }));
  const clusters = [];
  for (const q of planes) {
    const own = clusters.filter(cl => cl.planes.some(o => dot(o.n, q.n) > 0.996 && lieTogether(o, q)));
    const into = own[0] || q;
    if (into === q) clusters.push(Object.assign(q, { planes: [{ ...q }] }));
    else {
      for (const o of [...own.slice(1), { planes: [q], members: q.members }]) {
        into.planes.push(...o.planes);
        into.members = into.members.concat(o.members);
      }
      for (const o of own.slice(1)) clusters.splice(clusters.indexOf(o), 1);
    }
  }

  // For each plane cluster, compress layers locally via overlap DAG longest-path ranking
  const qPt = (p) => `${Math.round(p.x * 200)},${Math.round(p.y * 200)},${Math.round((p.z || 0) * 200)}`;
  for (const cl of clusters) {
    const idxs = cl.members;
    if (idxs.length === 0) continue;
    const origLayers = Array.from(new Set(idxs.map(i => faces[i].layer))).sort((a, b) => a - b);
    if (origLayers.length <= 1) {
      for (const i of idxs) faces[i].layer = 0;
      continue;
    }
    // Union-Find faces sharing the same layer AND touching at an edge/vertex (connected sheet island)
    const m = idxs.length;
    const parent = new Int32Array(m);
    for (let a = 0; a < m; a++) parent[a] = a;
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };

    const vertBuckets = new Map();
    for (let a = 0; a < m; a++) {
      const f = faces[idxs[a]];
      const lk = Math.round(f.layer * 1000);
      for (const p of f.pts) {
        const key = `${lk}|${qPt(p)}`;
        const prev = vertBuckets.get(key);
        if (prev !== undefined) union(a, prev);
        else vertBuckets.set(key, a);
      }
    }

    const groups = new Map();
    for (let a = 0; a < m; a++) {
      const r = find(a);
      let g = groups.get(r);
      if (!g) { g = { layer: faces[idxs[a]].layer, members: [] }; groups.set(r, g); }
      g.members.push(idxs[a]);
    }
    const nodes = Array.from(groups.values()).sort((a, b) => a.layer - b.layer);
    const ng = nodes.length;

    // Each face once laid into the cluster's plane, with its box, for fast overlap checks
    const faceBox = new Map();
    for (const fi of idxs) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      const flat = faces[fi].pts.map((p) => {
        const d = sub(p, cl.c);
        const px = dot(d, cl.axX), py = dot(d, cl.axY);
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (py < minY) minY = py; if (py > maxY) maxY = py;
        return { x: px, y: py };
      });
      faceBox.set(fi, { minX, maxX, minY, maxY, flat, shape: null });
    }

    // Build DAG edges strictly for overlapping super-nodes
    const rank = new Int32Array(ng);
    for (let i = 0; i < ng; i++) {
      for (let j = i + 1; j < ng; j++) {
        if (rank[j] > rank[i] || nodes[j].layer <= nodes[i].layer + 1e-6) continue;
        let overlaps = false;
        for (const fa of nodes[i].members) {
          const ba = faceBox.get(fa);
          for (const fb of nodes[j].members) {
            const bb = faceBox.get(fb);
            if (ba.maxX <= bb.minX + 1e-3 || bb.maxX <= ba.minX + 1e-3 ||
                ba.maxY <= bb.minY + 1e-3 || bb.maxY <= ba.minY + 1e-3) continue;
            if (silhouettesOverlap(ba.shape ||= silhouette(ba.flat), bb.shape ||= silhouette(bb.flat))) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) break;
        }
        if (overlaps) rank[j] = rank[i] + 1;
      }
    }

    let maxRank = 0;
    for (let i = 0; i < ng; i++) if (rank[i] > maxRank) maxRank = rank[i];
    const mid = maxRank * 0.5;
    for (let i = 0; i < ng; i++) {
      const targetLayer = rank[i] - mid;
      for (const fi of nodes[i].members) faces[fi].layer = targetLayer;
    }
  }
}

/**
 * Sheets that have just come to stand against others go to the side they came from. `evaluate` is the
 * fold that brought them there, `faces` its end; their layers are changed. (A flap that opens finds its
 * old place among the sheets that count the way it does, it need not be `raised` to them.)
 */
function leanAgainst(faces, evaluate, raised = true) {
  if (faces.every(f => upOf(f).z > 0.999)) return;
  const [near, end] = [0.97, 1].map(k => evaluate(k, { progress: k, bend: false }).faces);
  if (near.length !== faces.length || end.length !== faces.length) return;
  const flap = end.map(f => (f.moving ? f.subFoldIdx ?? 0 : -1));
  for (const k of [...new Set(flap)].filter(q => q >= 0).sort((a, b) => a - b)) {
    const own = faces.map((_, i) => i).filter(i => flap[i] === k);
    for (const i of own) {
      for (let j = 0; j < faces.length; j++) {
        const m = faces[i], st = faces[j], alike = dot(upOf(m), upOf(st));
        if (flap[j] >= k || Math.abs(alike) < 0.9) continue;
        // (one pressed flat on the other has its place already)
        if (alike > 0 && (!raised || dot(upOf(near[i]), upOf(m)) > 1 - 1e-7)) continue;
        if (!sheetsOverlap(m.pts, st.pts)) continue;
        const h = dot(sub(polyCentroid(near[i].pts), polyCentroid(near[j].pts)), upOf(st));
        if (Math.abs(h) < 1e-4) continue;
        const way = Math.sign(alike), at = way * m.layer;
        const by = way * (h > 0 ? Math.max(0, st.layer + 1 - at) : Math.min(0, st.layer - 1 - at));
        const n = polyNormal(m.pts), c = polyCentroid(m.pts), up = upOf(m);
        for (const q of by ? own : []) {
          const f = faces[q];
          if (Math.abs(dot(n, polyNormal(f.pts))) > 0.996 && Math.abs(dot(n, sub(polyCentroid(f.pts), c))) < 0.015) f.layer += dot(up, upOf(f)) > 0 ? by : -by;
        }
      }
    }
  }
}

function pointDistToPolyXY(px, py, pts) {
  let inside = false;
  let minSq = Infinity;
  const n = pts.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi)) {
      inside = !inside;
    }
    const vx = xi - xj, vy = yi - yj;
    const lenSq = vx * vx + vy * vy;
    const t = lenSq > 1e-8 ? Math.max(0, Math.min(1, ((px - xj) * vx + (py - yj) * vy) / lenSq)) : 0;
    const dx = px - (xj + t * vx), dy = py - (yj + t * vy);
    const dSq = dx * dx + dy * dy;
    if (dSq < minSq) minSq = dSq;
  }
  return inside ? 0 : Math.sqrt(minSq);
}

function pointDistToPolySeed(seedPoint, pts) {
  if (!seedPoint || pts.length < 3) return Infinity;
  if (seedPoint.length < 3 || !Number.isFinite(seedPoint[2])) {
    return pointDistToPolyXY(seedPoint[0], seedPoint[1], pts);
  }
  const P = v3(seedPoint[0], seedPoint[1], seedPoint[2]);
  const N = polyNormal(pts);
  const planeDist = Math.abs(dot(sub(P, pts[0]), N));
  const Q = sub(P, scale(N, dot(sub(P, pts[0]), N)));
  // Check if projected point Q lies inside convex/planar polygon pts
  let inside = true;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (dot(cross(sub(b, a), sub(Q, a)), N) < -1e-5) {
      inside = false;
      break;
    }
  }
  if (inside) return planeDist;
  let minEdgeSq = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ab = sub(b, a);
    const lenSq = dot(ab, ab);
    const t = lenSq > 1e-8 ? Math.max(0, Math.min(1, dot(sub(P, a), ab) / lenSq)) : 0;
    const cl = add(a, scale(ab, t));
    const dSq = dot(sub(P, cl), sub(P, cl));
    if (dSq < minEdgeSq) minEdgeSq = dSq;
  }
  return Math.sqrt(minEdgeSq);
}

/**
 * Shared paper boundary ("seam") between two faces: parts of their UV boundaries that lie on
 * the same line and overlap. Unlike exact edge matching this also finds T-junction seams,
 * where one side of a seam was split into several edges by an earlier crease.
 * Calls visit(edgeIndexOfA, t0, t1) with the overlapping parameter range on A's edge.
 */
function forEachUVSeam(fA, fB, visit) {
  if (!fA.uvs || !fB.uvs) return;
  const tol = 1e-4;
  const nA = fA.uvs.length, nB = fB.uvs.length;
  for (let i = 0; i < nA; i++) {
    const a1 = fA.uvs[i], a2 = fA.uvs[(i + 1) % nA];
    const dx = a2.u - a1.u, dy = a2.v - a1.v;
    const L2 = dx * dx + dy * dy;
    if (L2 < 1e-10) continue;
    const L = Math.sqrt(L2);
    const nx = -dy / L, ny = dx / L;
    for (let j = 0; j < nB; j++) {
      const b1 = fB.uvs[j], b2 = fB.uvs[(j + 1) % nB];
      if (Math.abs((b1.u - a1.u) * nx + (b1.v - a1.v) * ny) > tol) continue;
      if (Math.abs((b2.u - a1.u) * nx + (b2.v - a1.v) * ny) > tol) continue;
      const t1 = ((b1.u - a1.u) * dx + (b1.v - a1.v) * dy) / L2;
      const t2 = ((b2.u - a1.u) * dx + (b2.v - a1.v) * dy) / L2;
      const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(1, Math.max(t1, t2));
      if ((hi - lo) * L > 2e-4) visit(i, lo, hi);
    }
  }
}

// What the fold checks ask about the sheets of one state over and over again while a corner is
// being pulled, worked out once. (A state's sheets never change shape; its list might be reused.)
const SHEET_FACTS = new WeakMap();
function factsOf(faces) {
  let facts = SHEET_FACTS.get(faces);
  if (!facts || facts.pts.length !== faces.length || faces.some((f, i) => f.pts !== facts.pts[i] || f.uvs !== facts.uvs[i])) {
    facts = { pts: faces.map(f => f.pts), uvs: faces.map(f => f.uvs), n: faces.map(f => polyNormal(f.pts)), c: faces.map(f => polyCentroid(f.pts)), joints: null, area: null, sheets: null, spots: new Map() };
    SHEET_FACTS.set(faces, facts);
  }
  return facts;
}

/** Area of every sheet. */
function sheetAreas(faces) {
  const facts = factsOf(faces);
  return facts.area || (facts.area = faces.map(f => polyArea3D(f.pts)));
}

/** For every sheet the ones it is joined to: Map(neighbour -> stretches { a, b, len } of its own rim). */
function jointsOf(faces) {
  const facts = factsOf(faces);
  if (facts.joints) return facts.joints;
  const box = faces.map(f => f.uvs && uvBox(f));
  facts.joints = faces.map((f, i) => {
    const out = new Map();
    faces.forEach((g, j) => {
      if (i === j || !uvBoxesMeet(box[i], box[j])) return;
      forEachUVSeam(f, g, (e, t0, t1) => {
        const a = lerp3(f.pts[e], f.pts[(e + 1) % f.pts.length], t0), b = lerp3(f.pts[e], f.pts[(e + 1) % f.pts.length], t1);
        if (!out.has(j)) out.set(j, []);
        out.get(j).push({ a, b, len: dist(a, b) });
      });
    });
    return out;
  });
  return facts.joints;
}

function facesShareUVSeam(fA, fB) {
  let found = false;
  forEachUVSeam(fA, fB, () => { found = true; });
  return found;
}

function facesShareUVEdge(fA, fB) {
  if (!fA.uvs || !fB.uvs) return false;
  const eps = 3.5e-3;
  const uvEq = (a, b) => Math.hypot(a.u - b.u, a.v - b.v) < eps;
  const nA = fA.uvs.length, nB = fB.uvs.length;
  for (let i = 0; i < nA; i++) {
    const a1 = fA.uvs[i], a2 = fA.uvs[(i + 1) % nA];
    if (Math.hypot(a2.u - a1.u, a2.v - a1.v) < 4e-3) continue;
    for (let j = 0; j < nB; j++) {
      const b1 = fB.uvs[j], b2 = fB.uvs[(j + 1) % nB];
      if ((uvEq(a1, b2) && uvEq(a2, b1)) || (uvEq(a1, b1) && uvEq(a2, b2))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns true if two faces share a UV crease edge whose 3D segment extends
 * strictly onto movingSide — meaning they are physically hinged together as a
 * multi-layer folded tab (e.g. a 3-layer paper airplane nose lock-tab).
 */
function facesShareMovingUVEdge(fA, fB, planeOrigin, planeNormal, movingSide) {
  if (!fA.uvs || !fB.uvs) return false;
  const eps = 3.5e-3;
  const uvEq = (a, b) => Math.hypot(a.u - b.u, a.v - b.v) < eps;
  const nA = fA.uvs.length, nB = fB.uvs.length;
  for (let i = 0; i < nA; i++) {
    const a1 = fA.uvs[i], a2 = fA.uvs[(i + 1) % nA];
    if (Math.hypot(a2.u - a1.u, a2.v - a1.v) < 4e-3) continue;
    const p1 = fA.pts[i], p2 = fA.pts[(i + 1) % nA];
    const d1 = dot(sub(p1, planeOrigin), planeNormal) * movingSide;
    const d2 = dot(sub(p2, planeOrigin), planeNormal) * movingSide;
    if (d1 <= 0.025 && d2 <= 0.025) continue;
    for (let j = 0; j < nB; j++) {
      const b1 = fB.uvs[j], b2 = fB.uvs[(j + 1) % nB];
      if ((uvEq(a1, b2) && uvEq(a2, b1)) || (uvEq(a1, b1) && uvEq(a2, b2))) {
        return true;
      }
    }
  }
  return false;
}

/** Index of the face that contains the pinched spot of the sheet, or -1. */
export function findHeldFace(faces, heldUV) {
  if (!Array.isArray(heldUV) || !heldUV.every(Number.isFinite)) return -1;
  const { spots } = factsOf(faces), key = `${heldUV[0]},${heldUV[1]}`;
  let idx = spots.get(key);
  if (idx === undefined) {
    const spot = { u: heldUV[0], v: heldUV[1] };
    idx = faces.findIndex(f => f.uvs && pointInUVPoly(spot, f.uvs));
    spots.set(key, idx);
  }
  return idx;
}

/**
 * The ridges on which the sheet held at `heldUV` hangs on others, longest first: the line of each as
 * { a, d }, and as `ends` the places on it where it ends or an old crease meets it.
 */
export function ridgesOfSheet(faces, heldUV) {
  const held = findHeldFace(faces, heldUV), sheet = held < 0 ? [] : flatSheets(faces), joints = jointsOf(faces), lines = [];
  const runs = sheet.flatMap((id, i) => (id !== sheet[held] ? [] : [...joints[i]].flatMap(([j, list]) => (sheet[j] === id ? [] : list))));
  const isOn = (line, p) => { const w = sub(p, line.a); return dist(w, scale(line.d, dot(w, line.d))) < 4e-3; };
  for (const { a, b, len } of runs.sort((p, q) => q.len - p.len)) {
    let line = lines.find(q => isOn(q, a) && isOn(q, b));
    if (!line && len > 0.03) lines.push(line = { a, d: scale(sub(b, a), 1 / len), ends: [] });
    if (line) line.ends.push(...[a, b].filter((p, k) => line.ends.every(q => dist(p, q) > 4e-3) && (!k || dist(a, b) > 4e-3)));
  }
  return lines;
}

/**
 * The sheets in the fingers that take the one held at `heldUV` by its rim at `pt`: where that rim is a ridge, the paper
 * on the other side of it is in the hand as well. A list of faces for each, the held one first.
 */
export function sheetsOverRidge(faces, heldUV, pt) {
  const held = findHeldFace(faces, heldUV);
  if (held < 0) return [];
  const sheets = flatSheets(faces), joints = jointsOf(faces), ids = [sheets[held]];
  const isAt = ({ a, b, len }) => dist(pt, lerp3(a, b, Math.max(0, Math.min(1, dot(sub(pt, a), sub(b, a)) / (len * len || 1))))) < 0.02;
  for (const id of ids) {
    faces.forEach((_, i) => {
      if (sheets[i] !== id) return;
      for (const [j, list] of joints[i]) if (!ids.includes(sheets[j]) && list.some(isAt)) ids.push(sheets[j]);
    });
  }
  return ids.map(id => faces.filter((_, i) => sheets[i] === id));
}

/** The sheets a step was pinched by: the held one, and those that were lifted along with it; or the whole pile there. */
function pinchOf(step) {
  return step.heldUV ? { uv: step.heldUV, also: step.heldWith || [], isPile: takesAllThere(step), of: null, sheets: [], kin: [] } : null;
}

/** Was all the paper at the spot folded? (In the middle of the paper a pile is just the sheets that end there: `heldWith` names them.) */
const takesAllThere = (step) => !!step.pile && step.layerScope === 'all';

/** The faces a pinch holds, the one between the fingers first; none if that one is not to be found. */
function pinchedFaces(faces, pinch) {
  if (pinch && pinch.of !== faces) {
    const held = findHeldFace(faces, pinch.uv);
    pinch.of = faces;
    pinch.kin = [];
    pinch.sheets = held < 0 ? [] : withMates(faces, [held, ...pinch.also.map(uv => findHeldFace(faces, uv)).filter(i => i >= 0)]);
  }
  return pinch ? pinch.sheets : [];
}

/** Which sheets have paper beyond a crease? Asked for the same crease again and again. */
function beyondCrease(faces, movingSide, planeOrigin, planeNormal) {
  const known = [], { x, y, z } = planeOrigin, { x: nx, y: ny, z: nz } = planeNormal;
  const reaches = (p) => ((p.x - x) * nx + (p.y - y) * ny + (p.z - z) * nz) * movingSide > 5e-3;
  return (i) => known[i] ?? (known[i] = faces[i].pts.some(reaches));
}

/**
 * The pinched sheet itself, across old creases that lie flat. Scope 'all' takes every sheet
 * stacked in the same plane. What else has to come along is decided by closePhysicalFoldSet.
 * (`kin`: which sheets come into question. That is the same for every crease.)
 */
function selectHeldPaper(faces, heldIdx, movingSide, planeOrigin, planeNormal, layerScope, reaches = beyondCrease(faces, movingSide, planeOrigin, planeNormal), kin = kinOf(faces, heldIdx, layerScope)) {
  if (!reaches(heldIdx)) return new Set();
  if (layerScope === 'all') return new Set(kin.filter(reaches));
  const out = new Set([heldIdx]);
  for (const cur of out) {
    for (const [i, joint] of kin(cur)) {
      if (!out.has(i) && reaches(i) && movingHingeLength(joint, planeOrigin, planeNormal, movingSide) > 4e-3) out.add(i);
    }
  }
  return out;
}

/**
 * The whole pile between the fingers: of all the paper beyond the crease what lies on the held sheet or hangs on it,
 * and so on. An ear that the same line happens to cross somewhere else is not in the hand and stays where it is.
 */
function pileInHand(faces, held, movingSide, planeOrigin, planeNormal) {
  const reaches = beyondCrease(faces, movingSide, planeOrigin, planeNormal), part = partsBeyond(faces, movingSide, planeOrigin, planeNormal);
  const out = new Set(held.filter(reaches)), joints = jointsOf(faces);
  const hangTogether = (i, j) => (joints[i].has(j) && movingHingeLength(joints[i].get(j), planeOrigin, planeNormal, movingSide) > 4e-3)
    || (part(i) && part(j) && boxesMeet(part(i).box, part(j).box, 0.02) && piecesOverlap(part(i), part(j)));
  for (const i of out) faces.forEach((_, j) => { if (!out.has(j) && reaches(j) && hangTogether(i, j)) out.add(j); });
  return out;
}

/** For every piece of cut paper all the others of its sheet (see `noteSeams`); null where every sheet is in one piece. */
function matesOf(faces) {
  const facts = factsOf(faces);
  if (facts.mates === undefined) {
    const inPieces = faces.map(f => f.pts.some((_, e) => isMereSeam(f, e))), box = faces.map(f => f.uvs && uvBox(f));
    const next = !inPieces.some(Boolean) ? null : faces.map((f, i) => (!inPieces[i] ? [] : faces.map((_, j) => j).filter((j) => {
      let isOne = false;
      if (j !== i && inPieces[j] && uvBoxesMeet(box[i], box[j])) forEachUVSeam(f, faces[j], (e) => { isOne ||= isMereSeam(f, e); });
      return isOne;
    })));
    facts.mates = next && next.map((_, i) => {
      const all = new Set([i]);
      for (const k of all) next[k].forEach(j => all.add(j));
      all.delete(i);
      return [...all];
    });
  }
  return facts.mates;
}

/** These pieces (indices), and then all the others of their sheets. */
function withMates(faces, list) {
  const mates = matesOf(faces), own = [...list];
  return mates ? [...new Set([...own, ...own.flatMap(i => mates[i])])] : own;
}

/** Paper that was cut comes in pieces: this one and the others of its sheet, up to the creases and rims around them. */
export function piecesOf(faces, face) {
  const i = matesOf(faces) ? faces.indexOf(face) : -1;
  return i < 0 ? [face] : withMates(faces, [i]).map(j => faces[j]);
}

/** All of the ridge between the sheets of i and j that this stretch of it belongs to, though a cut may have left them in pieces: { a, b }. */
function wholeRidge(faces, i, j, { a, b }) {
  if (!matesOf(faces)) return { a, b };
  const joints = jointsOf(faces), others = withMates(faces, [j]), d = sub(b, a), far = (p) => dot(sub(p, a), d);
  const ends = withMates(faces, [i]).flatMap(p => others.flatMap(q => (joints[p].get(q) || []).flatMap(run => [run.a, run.b])));
  return { a: ends.reduce((m, p) => (far(p) < far(m) ? p : m), a), b: ends.reduce((m, p) => (far(p) > far(m) ? p : m), b) };
}

/** The sheet at this spot of the paper: the index of its face, of a sheet in pieces always the same one. -1 beside the paper. */
export function findHeldSheet(faces, uv) {
  const i = findHeldFace(faces, uv);
  return i < 0 ? i : Math.min(...withMates(faces, [i]));
}

/** One piece for every sheet that these belong to, the one that comes first. */
export function onePerSheet(faces, list) {
  const known = new Set();
  return [...list].filter(i => !known.has(i) && withMates(faces, [i]).forEach(j => known.add(j)) === undefined);
}

/** What `area` gives for a piece, taken together for all of its sheet. */
const inAllPieces = (faces, i, area) => withMates(faces, [i]).reduce((sum, j) => sum + area(j), 0);

/** Where one piece of a cut sheet goes over a crease the others go along with all they have beyond it, however little that is. */
function wholeSheets(faces, moving, movingSide, planeOrigin, planeNormal) {
  const mates = matesOf(faces);
  if (mates) for (const i of moving) for (const j of mates[i]) if (!moving.has(j) && faces[j].pts.some(p => dot(sub(p, planeOrigin), planeNormal) * movingSide > 1e-4)) moving.add(j);
  return moving;
}

/** The sheets in one plane with the held one; unless all are taken, for each of them those joined to it in the same layer. */
function kinOf(faces, heldIdx, layerScope) {
  const facts = factsOf(faces), n = facts.n[heldIdx], c = facts.c[heldIdx], { layer } = faces[heldIdx];
  const near = (i) => Math.abs(dot(facts.n[i], n)) > 0.9995 && Math.abs(dot(n, sub(facts.c[i], c))) < 0.015;
  if (layerScope === 'all') return faces.map((_, i) => i).filter(near);
  const joints = jointsOf(faces), known = [];
  return (cur) => known[cur] ||= [...joints[cur]].filter(([i]) => Math.abs(faces[i].layer - layer) <= 0.05 && near(i));
}

/**
 * Determine which faces are eligible to move given layerScope ('all'|'top'|'bottom'),
 * optional explicit targetLayerOverride (picked flap layer), and optional seedPoint
 * (isolates ONLY the UV-connected continuous flap — including any physically joined
 * layers of a multi-layer folded tab — without dragging the untouched base sheet).
 */
function selectLayerEligible(faces, movingSide, planeOrigin, planeNormal, ...how) {
  return wholeSheets(faces, pickLayerEligible(faces, movingSide, planeOrigin, planeNormal, ...how), movingSide, planeOrigin, planeNormal);
}
function pickLayerEligible(faces, movingSide, planeOrigin, planeNormal, layerScope, targetLayerOverride = null, seedPoint = null, pinch = null) {
  // The sheet between the fingers is known exactly: never guess it again from screen positions
  const pinched = pinchedFaces(faces, pinch);
  if (pinched.length && pinch.isPile) return pileInHand(faces, pinched, movingSide, planeOrigin, planeNormal);
  if (pinched.length) {
    const reaches = beyondCrease(faces, movingSide, planeOrigin, planeNormal), { kin } = pinch;
    const pick = (idx) => selectHeldPaper(faces, idx, movingSide, planeOrigin, planeNormal, layerScope, reaches, kin[idx] ||= kinOf(faces, idx, layerScope));
    const out = pick(withMates(faces, [pinched[0]]).find(reaches) ?? pinched[0]);
    if (!out.size) return out;
    for (const idx of pinched.slice(1)) if (reaches(idx)) for (const i of pick(idx)) out.add(i);
    return out;
  }
  if (!layerScope || layerScope === 'all') {
    return new Set(faces.map((_, i) => i));
  }
  // Find faces that have at least one vertex strictly on movingSide
  const candidateIdx = [];
  let gMinLayer = Infinity, gMaxLayer = -Infinity;
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    if (f.layer < gMinLayer) gMinLayer = f.layer;
    if (f.layer > gMaxLayer) gMaxLayer = f.layer;
    let hasMoving = false;
    for (const p of f.pts) {
      const d = dot(sub(p, planeOrigin), planeNormal) * movingSide;
      if (d > 0.025) {
        hasMoving = true;
        break;
      }
    }
    if (hasMoving) candidateIdx.push(i);
  }
  if (candidateIdx.length === 0) return new Set();

  if (layerScope === 'frontHalf' || layerScope === 'backHalf') {
    const cLayers = candidateIdx.map(idx => faces[idx].layer);
    const cMin = Math.min(...cLayers);
    const cMax = Math.max(...cLayers);
    const mid = (cMin + cMax) * 0.5;
    const out = new Set();
    for (const idx of candidateIdx) {
      if (layerScope === 'frontHalf' ? faces[idx].layer > mid : faces[idx].layer <= mid) {
        out.add(idx);
      }
    }
    return out;
  }

  let targetLayer;
  if (Number.isFinite(targetLayerOverride) &&
      candidateIdx.some(idx => Math.abs(faces[idx].layer - targetLayerOverride) < 0.55)) {
    targetLayer = targetLayerOverride;
  } else {
    targetLayer = faces[candidateIdx[0]].layer;
    for (const idx of candidateIdx) {
      if (layerScope === 'top') {
        if (faces[idx].layer > targetLayer) targetLayer = faces[idx].layer;
      } else if (layerScope === 'bottom') {
        if (faces[idx].layer < targetLayer) targetLayer = faces[idx].layer;
      }
    }
  }

  const eligible = new Set();
  for (const idx of candidateIdx) {
    if (Math.abs(faces[idx].layer - targetLayer) < 0.55) {
      eligible.add(idx);
    }
  }

  // If a grab seedPoint is provided, isolate ONLY the UV-connected flap island containing
  // that seedPoint (plus any sub-layers physically hinged to it on movingSide, excluding the base sheet).
  if (seedPoint && eligible.size > 0) {
    const sx = seedPoint[0], sy = seedPoint[1];
    const layerIndices = [];
    for (let i = 0; i < faces.length; i++) {
      if (Math.abs(faces[i].layer - targetLayer) < 0.55) layerIndices.push(i);
    }
    const straddlesCrease = (idx) => {
      let hasStay = false;
      for (const p of faces[idx].pts) {
        if (dot(sub(p, planeOrigin), planeNormal) * movingSide < -0.02) {
          hasStay = true;
          break;
        }
      }
      return hasStay;
    };
    const eligibleArr = Array.from(eligible);
    const straddling = eligibleArr.filter(straddlesCrease);
    const pool = straddling.length > 0 ? straddling : eligibleArr;

    let bestDist = Infinity;
    const scored = pool.map(idx => {
      const d = pointDistToPolySeed(seedPoint, faces[idx].pts);
      if (d < bestDist) bestDist = d;
      return { idx, d };
    });
    let seeds = bestDist < 0.35
      ? scored.filter(s => s.d <= bestDist + 2e-3).map(s => s.idx)
      : [];
    // If multiple distinct flaps meet at the exact grabbed vertex (e.g. Blintz center (0,0)),
    // pick the flap whose body lies in the fold's drag/stay direction (-planeNormal * movingSide)!
    if (seeds.length > 1) {
      const stayDirX = -planeNormal.x * movingSide;
      const stayDirY = -planeNormal.y * movingSide;
      let bestAlign = -Infinity;
      let bestSeed = seeds[0];
      for (const idx of seeds) {
        const c = polyCentroid(faces[idx].pts);
        const align = (c.x - sx) * stayDirX + (c.y - sy) * stayDirY;
        if (align > bestAlign) { bestAlign = align; bestSeed = idx; }
      }
      seeds = [bestSeed];
    }
    if (seeds.length > 0) {
      const candidateSet = new Set(candidateIdx);
      const excludeBottomBase = layerScope === 'top' && targetLayer > gMinLayer + 0.05;
      const excludeTopBase = layerScope === 'bottom' && targetLayer < gMaxLayer - 0.05;
      const visited = new Set(seeds);
      const queue = [...seeds];
      while (queue.length > 0) {
        const cur = queue.shift();
        // 1. Same-layer UV neighbors (keeps creased single-layer flaps intact)
        for (const nxt of layerIndices) {
          if (visited.has(nxt)) continue;
          if (facesShareUVSeam(faces[cur], faces[nxt])) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
        // 2. Cross-layer UV neighbors hinged strictly on movingSide (keeps multi-layer folded tabs together!)
        for (const nxt of candidateIdx) {
          if (visited.has(nxt)) continue;
          if (excludeBottomBase && faces[nxt].layer <= gMinLayer + 0.05) continue;
          if (excludeTopBase && faces[nxt].layer >= gMaxLayer - 0.05) continue;
          if (facesShareMovingUVEdge(faces[cur], faces[nxt], planeOrigin, planeNormal, movingSide)) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
      }
      const isolated = new Set();
      for (const idx of visited) {
        if (candidateSet.has(idx)) isolated.add(idx);
      }
      if (isolated.size > 0) return isolated;
    }
  }

  return eligible;
}

// ---------------------------------------------------------------------------
// Physical validity of partial (single-flap) folds.
//
// Folding the whole stack along a line is always possible. Folding only some
// layers is possible only if the moving set:
//   1. is not hinged (joined along an existing fold edge) to paper that stays
//      behind on the moving side — otherwise that fold edge would have to TEAR;
//   2. is not covered, on the side it swings toward, by paper that stays —
//      otherwise the flap would have to pass THROUGH that paper.
// We grow the requested set to the smallest set satisfying both, so the result
// is always something real paper can do without scissors. Inward "tuck" folds
// (top flap mountain-folded into its own pocket, bottom flap valley-folded) end
// up in the gap next to themselves, so only rule 1 applies to them.
// ---------------------------------------------------------------------------

/** Mark which sheets of a flap turn about lines of their own, for the collision check. */
function markAxles(flap, p1, axis) {
  const lines = [], line = (f) => {
    const o = f.hingeOrigin || p1, a = f.hingeAxis || axis;
    const k = lines.findIndex((q) => { const c = cross(sub(o, q.o), q.a); return Math.hypot(c.x, c.y, c.z) < 1e-3 && Math.abs(dot(a, q.a)) > 1 - 1e-6; });
    return k < 0 ? lines.push({ o, a }) - 1 : k;
  };
  const axles = flap.map(line);
  if (lines.length > 1) flap.forEach((f, i) => { f.axle = axles[i]; });
}

/** A sheet cut along the crease. One that stands upright right on the crease stays whole and where it is. */
function cutSheet(f, origin, normal, movingSide = 1) {
  const cut = splitPolygonByPlane(f.pts, f.uvs, origin, normal);
  if (!cut.pos && !cut.neg) cut[movingSide > 0 ? 'neg' : 'pos'] = { pts: f.pts, uvs: f.uvs };
  return cut;
}

/** Part of a convex face lying strictly on the moving side of the crease plane (XY). */
function movingSidePart(face, planeOrigin, planeNormal, movingSide) {
  const { pts } = face, n = scale(planeNormal, movingSide);
  const o = add(planeOrigin, scale(n, 0.012));
  const ahead = (p) => (p.x - o.x) * n.x + (p.y - o.y) * n.y + (p.z - o.z) * n.z;
  let beyond = false, before = false;
  for (const p of pts) {
    const d = ahead(p);
    if (d >= 1e-5) beyond = true;
    else if (d <= -1e-5) before = true;
  }
  if (!beyond) return null;
  if (!before) return pts;
  // (cut the way splitPolygonByPlane does it, without the other half and the places on the paper)
  const out = [], height = (p) => { const d = ahead(p); return Math.abs(d) < 1e-5 ? 0 : d; };
  const put = (p) => { if (!out.length || !(dist(out[out.length - 1], p) <= 1e-5)) out.push(p); };
  for (let i = 0, d1 = height(pts[0]); i < pts.length; i++) {
    const p1 = pts[i], p2 = pts[(i + 1) % pts.length], d2 = height(p2);
    if (d1 >= 0) put(p1);
    if ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) put(lerp3(p1, p2, d1 / (d1 - d2)));
    d1 = d2;
  }
  if (out.length > 1 && dist(out[0], out[out.length - 1]) <= 1e-5) out.pop();
  return out.length < 3 || polyArea3D(out) < 1e-5 ? null : out;
}

/**
 * How much of the joint between a sheet that moves and one that stays lies beyond the crease on the
 * moving side: that much paper would have to TEAR. Paper bends a little, so slivers shorter than a
 * few % of the sheet are not a real tear (they come from rounding in hand-authored creases).
 */
function movingHingeLength(joint, planeOrigin, planeNormal, movingSide) {
  const margin = 1e-3, { x, y, z } = planeOrigin, { x: nx, y: ny, z: nz } = planeNormal;
  let total = 0;
  if (joint) for (const { a, b, len } of joint) {
    const dA = ((a.x - x) * nx + (a.y - y) * ny + (a.z - z) * nz) * movingSide;
    const dB = ((b.x - x) * nx + (b.y - y) * ny + (b.z - z) * nz) * movingSide;
    if (dA <= margin && dB <= margin) continue;
    let frac;
    if (dA > margin && dB > margin) frac = 1;
    else {
      const hiD = Math.max(dA, dB), loD = Math.min(dA, dB);
      frac = hiD - loD > 1e-12 ? (hiD - margin) / (hiD - loD) : 0;
    }
    total += len * frac;
  }
  return total;
}

/** Positive-area overlap of two convex polygons in XY (separating axis, with inset tolerance). */
function convexOverlapXY(A, B, eps = 0.01) {
  if (!A || !B || A.length < 3 || B.length < 3) return false;
  for (const poly of [A, B]) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const ex = b.x - a.x, ey = b.y - a.y;
      const L = Math.hypot(ex, ey);
      if (L < 1e-6) continue;
      const nx = -ey / L, ny = ex / L;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const p of A) { const d = p.x * nx + p.y * ny; if (d < minA) minA = d; if (d > maxA) maxA = d; }
      for (const p of B) { const d = p.x * nx + p.y * ny; if (d < minB) minB = d; if (d > maxB) maxB = d; }
      if (maxA <= minB + eps || maxB <= minA + eps) return false;
    }
  }
  return true;
}

/**
 * Do two sheets lie on one another? Compared inside their common plane, so it also holds for
 * a stack standing upright, whose footprint on the table is only a line.
 */
export function sheetsOverlap(A, B) {
  if (!A || !B || A.length < 3 || B.length < 3) return false;
  return sheetsOverlapIn(A, B, polyNormal(A), polyNormal(B));
}
function sheetsOverlapIn(A, B, n, nB) {
  if (Math.abs(n.z) > 0.9999 && Math.abs(nB.z) > 0.9999 && Math.abs((A[0].z || 0) - (B[0].z || 0)) < 0.015) return convexOverlapXY(A, B);
  if (Math.abs(dot(n, nB)) < 0.9995 || Math.abs(dot(n, sub(polyCentroid(B), polyCentroid(A)))) > 0.015) return false;
  const ax = norm(cross(n, Math.abs(n.x) < 0.9 ? v3(1, 0, 0) : v3(0, 1, 0)));
  const ay = cross(n, ax);
  const flat = (pts) => pts.map(p => ({ x: dot(p, ax), y: dot(p, ay) }));
  return convexOverlapXY(flat(A), flat(B));
}

/**
 * Which other sheets could a moving sheet take along at all? Row by row: 1 for those joined to it, 2 for those
 * it would swing against. That stays the same wherever the crease runs.
 */
function tiesOf(faces, motion) {
  const rows = [], joints = jointsOf(faces);
  return (i) => {
    if (rows[i]) return rows[i];
    const row = rows[i] = new Uint8Array(faces.length), up = upOf(faces[i]), { layer } = faces[i];
    for (const j of joints[i].keys()) row[j] = 1;
    if (!motion.inward) faces.forEach((f, j) => {
      const at = dot(up, upOf(f)) < 0 ? -f.layer : f.layer;
      if (motion.upward ? at > layer + 0.05 : at < layer - 0.05) row[j] |= 2;
    });
    return row;
  };
}

/** What of every sheet lies beyond a crease, as a piece of paper; null where there is nothing. Only few are ever asked for. */
function partsBeyond(faces, movingSide, planeOrigin, planeNormal) {
  const known = [];
  return (i) => {
    if (known[i] === undefined) {
      const pts = movingSidePart(faces[i], planeOrigin, planeNormal, movingSide);
      known[i] = pts && pieceOf(pts);
    }
    return known[i];
  };
}

/** Do two pieces of paper lie on one another (see sheetsOverlap)? */
function piecesOverlap(A, B) {
  const n = facing(A), nB = facing(B);
  if (!(Math.abs(n.z) > 0.9999 && Math.abs(nB.z) > 0.9999 && Math.abs((A.pts[0].z || 0) - (B.pts[0].z || 0)) < 0.015)) return sheetsOverlapIn(A.pts, B.pts, n, nB);
  return silhouettesOverlap(A.shape ||= silhouette(A.pts, 1e-6), B.shape ||= silhouette(B.pts, 1e-6), 0.01);
}

/**
 * Grow `selected` (indices of faces asked to move) until the fold is physically
 * realisable without tearing or interpenetration. motion.upward: the flap swings
 * toward +z (valley-type); motion.inward: tuck into the adjacent pocket.
 * Returns { set, note } where note is '' | 'tear' | 'collide'. `ties` and `part` are given where
 * the same is asked for many creases (see pulledCrease).
 */
function closePhysicalFoldSet(faces, selected, movingSide, planeOrigin, planeNormal, motion, {
  ties = tiesOf(faces, motion), part = partsBeyond(faces, movingSide, planeOrigin, planeNormal),
} = {}) {
  const set = new Set(selected);
  const minTear = 4e-3; // numerical noise only: any real shared seam beyond the crease tears
  if (set.size === 0) return { set, note: '' };
  const joints = jointsOf(faces), isInPieces = !!matesOf(faces);
  // Does moving sheet i take sheet j along, seen how they are tied? The answer does not depend on the other sheets
  const pulls = (i, j, tie) => {
    // 1. Hinged to a moving face along an edge that reaches the moving side -> must come along
    if (tie & 1 && movingHingeLength(joints[i].get(j), planeOrigin, planeNormal, movingSide) > minTear) return part(j) ? 'tear' : '';
    // 2. Stationary paper covering the moving flap on the side it swings toward -> would be pierced
    return tie & 2 && part(i) && part(j) && boxesMeet(part(i).box, part(j).box, 0.02) && piecesOverlap(part(i), part(j)) ? 'collide' : '';
  };
  const moving = [...set], rows = moving.map(ties), asked = new Uint16Array(faces.length); // (so many of those moving have been asked about each sheet)
  let note = '';
  for (let changed = true, guard = 0; changed && guard < 64; guard++) {
    changed = false;
    for (let j = 0; j < faces.length; j++) {
      if (set.has(j)) continue;
      let pull = '', k = asked[j];
      for (; !pull && k < moving.length; k++) if (rows[k][j]) pull = pulls(moving[k], j, rows[k][j]);
      asked[j] = k;
      if (!pull) continue;
      for (const k of isInPieces ? wholeSheets(faces, new Set([j]), movingSide, planeOrigin, planeNormal) : [j]) {
        if (set.has(k)) continue;
        set.add(k);
        moving.push(k);
        rows.push(ties(k));
      }
      changed = true;
      if (!note || pull === 'tear') note = pull;
    }
  }
  return { set, note };
}

/** (`crease`: what is known about this crease already, for one who only wants the sheets and no note, see pulledCrease) */
function filterLayerEligible(faces, movingSide, planeOrigin, planeNormal, layerScope, targetLayerOverride = null, seedPoint = null, motion = null, preFilter = null, pinch = null, crease = undefined) {
  let base = selectLayerEligible(faces, movingSide, planeOrigin, planeNormal, layerScope, targetLayerOverride, seedPoint, pinch);
  if (preFilter) base = new Set([...base].filter(preFilter));
  const pinched = pinchedFaces(faces, pinch).length > 0;
  if (((!layerScope || layerScope === 'all') && !pinched) || !motion) {
    base.physicsNote = '';
    return base;
  }
  const { set, note } = closePhysicalFoldSet(faces, base, movingSide, planeOrigin, planeNormal, motion, crease);
  wholeSheets(faces, set, movingSide, planeOrigin, planeNormal).physicsNote = note;
  if (!note && !crease && pinched && pinch.also.length) {
    const alone = selectLayerEligible(faces, movingSide, planeOrigin, planeNormal, layerScope, null, null, pinchOf({ heldUV: pinch.uv }));
    set.physicsNote = closePhysicalFoldSet(faces, alone, movingSide, planeOrigin, planeNormal, motion).note;
  }
  return set;
}

/** The layer of sheet `at` of a flap (layers lo..hi) once that is slipped in between itself and the `next` sheet above or below. */
function slippedInto(at, lo, hi, next, isAbove) {
  const span = Math.max(1, hi - lo + 1), frac = ((isAbove ? hi - at : at - lo) + 1) / (span + 1);
  return isAbove ? hi + (next - hi) * frac : lo - (lo - next) * frac;
}

/** How the flap of a plain fold turns: toward higher layers, and into its own pocket or not. */
function foldMotion(layerScope, foldType) {
  return {
    upward: foldType !== 'mountain',
    inward: (layerScope === 'top' && foldType === 'mountain') || (layerScope === 'bottom' && foldType !== 'mountain'),
  };
}

/**
 * The parallel creases a corner at `tip` runs through while it is pulled against `n` (unit
 * vector from the crease back to the corner): which sheets lift with the crease at distance q?
 */
function pulledCrease(baseState, step, tip, n) {
  const foldType = (step.type === 'mountain' || step.foldDir === 'mountain') ? 'mountain' : 'valley';
  const scope = step.layerScope || 'all';
  const pinch = pinchOf(step), motion = foldMotion(scope, foldType), { faces } = baseState;
  const originAt = (q) => sub(tip, scale(n, q));
  const ties = tiesOf(faces, motion);
  let last = { q: NaN };
  const creaseAt = (q) => (last.q === q ? last : (last = { q, ties, part: partsBeyond(faces, 1, originAt(q), n) }));
  const pick = (q, way) => filterLayerEligible(faces, 1, originAt(q), n, scope, step.targetLayer ?? null,
    step.seedPoint ?? null, way, null, pinch, creaseAt(q));
  return {
    originAt,
    movers: (q) => pick(q, motion),
    held: (q) => pick(q, null), // only the pinched sheets, without what they drag along
    partAt: (i, q) => creaseAt(q).part(i), // what of a sheet lies beyond the crease
  };
}

/** The sheets that a fold by hand takes over its crease. */
function sheetsOfFold(faces, step, side, origin, normal) {
  const scope = step.layerScope || 'all', isBack = step.type === 'mountain' || step.foldDir === 'mountain';
  return filterLayerEligible(faces, side, origin, normal, scope, step.targetLayer ?? null, step.seedPoint ?? null,
    foldMotion(scope, isBack ? 'mountain' : 'valley'), null, pinchOf(step));
}

/** Can these sheets be folded over a little (by up to `q`), with the hand going this way or `turn` beside it? */
function foldsOverTogether(baseState, step, tip, n, q) {
  const P1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0), P2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
  const axis = norm(cross(n, sub(P2, P1)));
  return (list, turn = 0) => [q, q / 4].some((at) => {
    const spin = (v) => { const r = rotateAroundAxis(v, ORIGIN, axis, turn); return step.p1.length > 2 ? [r.x, r.y, r.z] : [r.x, r.y]; };
    const put = (P) => { const r = add(sub(P, tip), scale(n, dot(sub(tip, P), n) - at)); return spin(r).map((v, i) => v + [tip.x, tip.y, tip.z || 0][i]); };
    const c = compilePlanarStep(baseState, {
      ...step, p1: put(P1), p2: put(P2), heldWith: list,
      ...(step.planeNormal ? { planeNormal: spin(v3(...step.planeNormal)) } : {}),
    });
    return !c.blocked && c.movingBase?.length > 0;
  });
}

/**
 * Can these sheets be folded over together at all, if not this way then some other? The other ways
 * are the same ones wherever the hand goes, so that takes some work only once for every grip.
 */
function goOverSomeWay(baseState, step, tip, n, q, list, goesOver) {
  const { faces } = baseState, known = (factsOf(faces).goOver ||= new Map());
  const { heldUV, heldWith, type, foldDir, layerScope, targetLayer, planeNormal } = step;
  const key = JSON.stringify([heldUV, heldWith, type, foldDir, layerScope, targetLayer, planeNormal, list,
    [tip.x, tip.y, tip.z || 0, q].map(v => Math.round(v * 1e4)), faces.map(f => f.layer)]);
  if (known.get(key) || goesOver(list)) return true;
  if (!known.has(key)) {
    const axis = norm(cross(n, sub(v3(step.p2[0], step.p2[1], step.p2[2] || 0), v3(step.p1[0], step.p1[1], step.p1[2] || 0))));
    const e = Math.abs(axis.x) < 0.9 ? v3(1, 0, 0) : v3(0, 1, 0), ref = norm(sub(e, scale(axis, dot(e, axis))));
    const first = Math.atan2(dot(cross(n, ref), axis), dot(n, ref)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const turns = Array.from({ length: 16 }, (_, i) => wrap(first + (i * Math.PI) / 8)).sort((a, b) => Math.abs(a) - Math.abs(b));
    known.set(key, turns.some(turn => goesOver(list, turn)));
  }
  return known.get(key);
}

const middleOfFace = ({ uvs }) => [uvs.reduce((a, c) => a + c.u, 0) / uvs.length, uvs.reduce((a, c) => a + c.v, 0) / uvs.length];

/**
 * The bodies of paper that end in the spot `pt`, from one side to the other: the sheets of each
 * (indices) and the angles between which it lies there, measured from the direction `mid`.
 */
function bodiesAt(faces, pt) {
  const isAt = (p) => Math.hypot(p.x - pt.x, p.y - pt.y, (p.z || 0) - (pt.z || 0)) < 0.012;
  const arms = [];
  faces.forEach((f, i) => {
    const n = f.pts.length, k = f.pts.findIndex(isAt);
    if (k < 0) return;
    const arm = (way) => {
      for (let s = 1; s < n; s++) { const p = f.pts[(k + way * s + n) % n]; if (!isAt(p)) return Math.atan2(p.y - pt.y, p.x - pt.x); }
      return null;
    };
    const a = arm(1), b = arm(-1);
    if (a !== null) arms.push({ i, a, b });
  });
  const sum = (fn) => arms.reduce((s, { a, b }) => s + fn(a) + fn(b), 0);
  const mid = Math.atan2(sum(Math.sin), sum(Math.cos));
  const off = (a) => Math.atan2(Math.sin(a - mid), Math.cos(a - mid));
  const joints = jointsOf(faces);
  const isJoined = (i, j) => (joints[i].get(j) || []).some(({ a, b }) => {
    const d = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(pt, a), d) / (dot(d, d) || 1)));
    return isAt(add(a, scale(d, t)));
  });
  const bodies = [];
  const left = new Set(arms);
  for (const first of arms) {
    if (!left.delete(first)) continue;
    const body = [first];
    for (const x of body) for (const y of [...left]) if (isJoined(x.i, y.i)) { left.delete(y); body.push(y); }
    const at = body.flatMap(({ a, b }) => [off(a), off(b)]);
    bodies.push({ sheets: body.map(x => x.i), from: Math.min(...at), to: Math.max(...at) });
  }
  bodies.sort((x, y) => x.from + x.to - y.from - y.to);
  return { mid, bodies };
}

/** Separate bodies of paper that end side by side in the tip `pt`, like the two legs of a bird base; null if all of it is one body. */
export function bodiesAtTip(faces, pt) {
  const ends = bodiesAt(faces, pt);
  return ends.bodies.length > 1 && ends.bodies.every(b => b.from > -1.8 && b.to < 1.8) ? ends : null;
}

/** The angle at which the tip `pt` of the flap with the sheets `held` runs back along its own middle; null where it is too blunt to have one. */
export function tipAxis(faces, held, pt) {
  const { mid, bodies } = bodiesAt(faces, pt), own = bodies.filter(b => b.sheets.some(i => held.includes(i)));
  const from = Math.min(...own.map(b => b.from)), to = Math.max(...own.map(b => b.to));
  return own.length && to - from > 0.05 && to - from < 2 ? mid + (from + to) / 2 : null;
}

/** Those of the bodies at a tip that lie beside the one `sheet` belongs to, with the angle at which the two part. */
export function bodiesBeside({ bodies }, sheet) {
  const own = bodies.find(b => b.sheets.includes(sheet)), hair = 0.06;
  return own ? bodies.flatMap(b => (b === own ? [] : b.from > own.to - hair ? [{ ...b, parts: (own.to + b.from) / 2, side: 1 }]
    : b.to < own.from + hair ? [{ ...b, parts: (own.from + b.to) / 2, side: -1 }] : [])) : [];
}

/**
 * Sheets (as spots of the paper) that come up with the pinched corner. At the end of a ridge the
 * paper on both sides of the ridge is between the fingers, with all that lies in the bend: that
 * comes along whichever way the hand sets out. Sheets joined close by come up within the first
 * stretch of the pull; one that would have to jump up as a whole does not count. Nor do sheets that
 * cannot be folded over together, because others are caught between them: the held one gives way.
 * An edge taken by its middle (`byEdge`) may run out far from the fingers: what is joined there is
 * not in the hand, it comes along only where the crease gets past that place. (What a narrow hem of it
 * takes along does not depend on how near the eye is.) Nor is a body that
 * ends in the same tip beside the held one, unless the hand has taken it as well (`also`: its sheets).
 * `close`: only what is joined near the fingers. Of what hangs together at the far end of the crease alone
 * (the front and the back flap of a bird base) it depends on a hair's breadth whether the crease gets there.
 * (The same is asked several times while the hand is in one place, so the last answers are kept.)
 */
export function sheetsLiftedWith(baseState, step, tip, n, q, { byEdge = false, also = [], close = false } = {}) {
  const { faces } = baseState, known = (factsOf(faces).lifted ||= new Map());
  const key = JSON.stringify([step, tip, n, q, byEdge, also, faces.map(f => f.layer)]);
  if (known.size > 60) known.clear();
  if (!known.has(key)) known.set(key, liftedWith(baseState, step, tip, n, q, byEdge, also));
  const { all, near } = known.get(key);
  return [...(close && !byEdge ? near : all)];
}
function liftedWith(baseState, step, tip, n, q, byEdge, also) {
  const faces = baseState.faces;
  const heldIdx = findHeldFace(faces, step.heldUV);
  if (heldIdx < 0) return { all: [], near: [] };
  const spots = faces.map(f => spotOnFace(f, tip)?.spot);
  const spot = spots[heldIdx];
  const around = spot ? faces.flatMap((f, i) => (spots[i] && Math.hypot(spots[i].u - spot.u, spots[i].v - spot.v) < 6e-3 ? [i] : [])) : [heldIdx];
  const from = Math.min(...around.map(i => faces[i].layer || 0)), to = Math.max(...around.map(i => faces[i].layer || 0));
  const ends = byEdge || step.planeNormal ? null : bodiesAtTip(faces, tip);
  const apart = new Set(ends ? bodiesBeside(ends, heldIdx).flatMap(b => b.sheets) : []);
  const inBend = faces.flatMap((f, i) => (also.includes(i) || (spots[i] && !apart.has(i) && (f.layer || 0) > from && (f.layer || 0) < to) ? [i] : []));
  const middle = (i) => middleOfFace(faces[i]);
  const first = new Set(withMates(faces, [heldIdx, ...around, ...inBend])), mates = (list) => onePerSheet(faces, [heldIdx, ...list]).slice(1).map(middle);
  const grip = first.size > 1 ? { ...step, heldWith: [...(step.heldWith || []), ...mates(first)] } : step;
  const { movers, originAt } = pulledCrease(baseState, grip, tip, n), known = new Map();
  const moversAt = (at) => known.get(at) || known.set(at, movers(at)).get(at);
  const small = faces.reduce((a, f) => a + polyArea3D(f.pts), 0) * 0.03;
  // A bend in the fingers leaves no choice: what hangs on it right away has to come as well
  // (a crease that lies open again is no bend, nor is another body taken along)
  const sheetOf = first.size > 1 ? flatSheets(faces) : null, isBent = !!sheetOf && [...first].some(i => sheetOf[i] !== sheetOf[heldIdx] && !also.includes(i));
  /** What the first stretch of the pull brings up, `add` telling which of the sheets the crease gets to belong to those in the hand. */
  const broughtUp = (add) => {
    const start = byEdge ? 0.03 : q / 8;
    let set = isBent ? new Set(withMates(faces, add(first, moversAt(start), start))) : first;
    for (let k = 1; k <= (byEdge ? 1 : 8); k++) {
      const at = start * k, next = moversAt(at);
      const beyond = (i) => polyArea3D(movingSidePart(faces[i], originAt(at), n, 1) || []);
      if ([...next].some(i => !set.has(i) && inAllPieces(faces, i, beyond) > small)) break;
      set = new Set(withMates(faces, add(set, next, at)));
    }
    return set;
  };
  // Of the paper that would have to come along (`next`), that which is joined to `own` near the fingers
  const joints = jointsOf(faces);
  const hangsOn = (own, next, at) => {
    const got = new Set(own), rest = new Set([...next].filter(i => !own.has(i))), over = (p) => dot(sub(p, originAt(at)), n);
    const isNear = ({ a, b }) => {
      const ha = over(a), hb = over(b), end = () => lerp3(a, b, ha / (ha - hb));
      if (Math.max(ha, hb) < 1e-6) return false;
      const from = ha < 0 ? end() : a, d = sub(hb < 0 ? end() : b, from);
      return dist(tip, add(from, scale(d, Math.max(0, Math.min(1, dot(sub(tip, from), d) / (dot(d, d) || 1)))))) < q * 1.75;
    };
    for (let more = true; more;) {
      more = false;
      for (const i of rest) {
        if (![...joints[i]].some(([j, runs]) => got.has(j) && runs.some(isNear))) continue;
        for (const j of withMates(faces, [i])) {
          got.add(j);
          rest.delete(j);
        }
        more = true;
      }
    }
    return got;
  };
  const goesOver = step.p1 && step.p2 ? foldsOverTogether(baseState, step, tip, n, q) : () => true;
  const settled = (list) => {
    if (!list.length || goesOver(list)) return list;
    // Both halves of a ridge stay between the fingers as long as they can go over in some direction
    const ridge = mates([...around, ...inBend]);
    return ridge.length && goOverSomeWay(baseState, step, tip, n, q, ridge, goesOver) ? ridge : [];
  };
  const whole = broughtUp((own, next) => new Set([...own, ...next])), close = byEdge ? whole : broughtUp(hangsOn);
  const all = settled(mates(whole));
  return { all, near: close.size === whole.size ? all : settled(mates(close)) };
}

/**
 * Where the held sheet ends on top of paper that goes on behind it, only this sheet is between the fingers, with what
 * is joined to it right there: the paper behind, and all that hangs together with it, stays on the table. Returns the
 * faces that stay (`body`: indices) and the spots seen right behind (`behind`: { face, p }), or null if nothing goes on
 * there. `back`: away from the pull, `also`: other sheets in the hand.
 */
export function bodyBehind(faces, heldUV, tip, back, also = []) {
  const heldIdx = findHeldFace(faces, heldUV), sheetOf = flatSheets(faces);
  const turned = (t) => add(tip, scale(v3(back.x * Math.cos(t) - back.y * Math.sin(t), back.x * Math.sin(t) + back.y * Math.cos(t), 0), 0.06));
  const beyond = [-0.26, 0, 0.26].map(turned), behind = faces.flatMap((f, face) => beyond.filter(p => pointInPolyXY(p.x, p.y, f.pts)).map(p => ({ face, p })));
  const goesOn = new Set(behind.map(({ face }) => sheetOf[face]));
  if (heldIdx < 0 || !goesOn.size || goesOn.has(sheetOf[heldIdx])) return null;
  const spots = faces.map(f => spotOnFace(f, tip)?.spot), spot = spots[heldIdx], ends = (i) => !!spots[i] && !goesOn.has(sheetOf[i]);
  const around = faces.flatMap((_, i) => (i === heldIdx || (ends(i) && spot && Math.hypot(spots[i].u - spot.u, spots[i].v - spot.v) < 6e-3) ? [i] : []));
  const layers = around.map(i => faces[i].layer || 0), [from, to] = [Math.min(...layers), Math.max(...layers)];
  const own = new Set([...around, ...also, ...faces.flatMap((f, i) => (ends(i) && (f.layer || 0) > from && (f.layer || 0) < to ? [i] : []))].map(i => sheetOf[i]));
  const joints = jointsOf(faces), body = new Set(faces.flatMap((_, i) => (goesOn.has(sheetOf[i]) && !own.has(sheetOf[i]) ? [i] : [])));
  for (const i of body) for (const j of joints[i].keys()) if (!own.has(sheetOf[j])) body.add(j);
  return { body, behind };
}

/**
 * All the sheets a hand can have between its fingers where the held one ends on top of paper that goes on behind it:
 * those that end in this spot as well, with nothing that goes on in between. An edge that is pulled over straight comes
 * along from end to end, with all that end along it. One that cannot come without the paper behind stays there with it.
 * Returns them (without the held one and those in `also`) as spots of the paper, or null if nothing goes on there: then
 * it is all the paper.
 */
export function sheetsEndingAt(faces, heldUV, tip, back, { also = [], type = 'valley' } = {}) {
  if (!bodyBehind(faces, heldUV, tip, back, also)) return null;
  const heldIdx = findHeldFace(faces, heldUV), sheetOf = flatSheets(faces), layerOf = (i) => faces[i].layer || 0;
  const turned = [-0.26, 0, 0.26].map(t => scale(v3(back.x * Math.cos(t) - back.y * Math.sin(t), back.x * Math.sin(t) + back.y * Math.cos(t), 0), 0.06));
  const lieAt = (spots) => faces.flatMap(({ pts }, i) => (spots.some(p => pointInPolyXY(p.x, p.y, pts)) ? [i] : []));
  const along = faces.filter((_, i) => sheetOf[i] === sheetOf[heldIdx]).flatMap(({ pts }) => pts.flatMap((a, k) => {
    const way = sub(pts[(k + 1) % pts.length], a), long = Math.hypot(way.x, way.y), d = long > 0.02 && scale(way, 1 / long), w = sub(tip, a);
    return d && Math.abs(d.x * w.y - d.y * w.x) < 0.012 && Math.abs(dot(d, back)) < 0.42 ? [0.1, 0.3, 0.5, 0.7, 0.9].map(q => add(a, scale(way, q))) : [];
  }));
  const spots = [tip, ...along].map(at => ({ at, behind: lieAt(turned.map(d => add(at, d))), ahead: new Set(lieAt(turned.map(d => sub(at, d)))) }))
    .filter(({ behind }, k) => !k || !behind.some(i => sheetOf[i] === sheetOf[heldIdx]));
  const goesOn = new Set(spots.flatMap(({ behind }) => behind.map(i => sheetOf[i]))), known = new Set([heldIdx, ...also].map(i => sheetOf[i])), ending = [];
  const sliver = sheetAreas(faces).reduce((sum, area) => sum + area, 0) * 0.004, inHand = also.map(i => middleOfFace(faces[i]));
  const isStuck = (uv) => {
    const { movers, partAt } = pulledCrease({ faces }, { type, layerScope: type === 'mountain' ? 'bottom' : 'top', heldUV, heldWith: [...inHand, uv] }, tip, back);
    return [...movers(0.04)].some((i) => {
      const part = goesOn.has(sheetOf[i]) && partAt(i, 0.04);
      return !!part && polyArea3D(part.pts) > sliver;
    });
  };
  for (const { at, behind, ahead } of spots) {
    const isParted = (i) => behind.some(b => (layerOf(b) - layerOf(i)) * (layerOf(b) - layerOf(heldIdx)) < 0);
    faces.forEach((f, i) => {
      // (the tip of a flap that lies beside it points here, too: that one has no paper where this goes to)
      if (known.has(sheetOf[i]) || goesOn.has(sheetOf[i]) || !ahead.has(i) || isParted(i) || !spotOnFace(f, at)) return;
      known.add(sheetOf[i]);
      if (!isStuck(middleOfFace(f))) ending.push(middleOfFace(f));
    });
  }
  return ending;
}

/** Where on the rim of its sheet a hand took hold: a step names that by a spot 3 % of the way to the middle of the face. */
export function tipOfGrip(faces, heldUV) {
  const f = faces[findHeldFace(faces, heldUV)], p = f && spotInSpace(f, heldUV[0], heldUV[1]);
  return p ? scale(sub(p, scale(polyCentroid(f.pts), 0.03)), 1 / 0.97) : null;
}

/**
 * Paper the pinched sheet cannot do without when it is pulled this way, because it hangs on it
 * right where the crease sets out. Such a pull is only possible with all of it in the hand: returns
 * those sheets (as spots of the paper) if every one lies between the fingers too and they fold over
 * together, otherwise null. (A flap taken by its face lies between them with all that is under that spot.)
 * `q`: with the crease so far from the tip, for paper it hangs on only farther on.
 */
export function sheetsBoundTo(baseState, step, tip, n, q = 0.04) {
  const faces = baseState.faces, heldIdx = findHeldFace(faces, step.heldUV);
  if (heldIdx < 0) return null;
  const { movers, held, originAt } = pulledCrease(baseState, step, tip, n);
  const own = held(q), sliver = faces.reduce((a, f) => a + polyArea3D(f.pts), 0) * 0.004;
  const beyond = (i) => polyArea3D(movingSidePart(faces[i], originAt(q), n, 1) || []);
  const bound = onePerSheet(faces, [...movers(q)].filter(i => !own.has(i))).filter(i => inAllPieces(faces, i, beyond) > sliver);
  if (!bound.length) return null;
  const isByFace = !spotOnFace(faces[heldIdx], tip), isPinched = (f) => (isByFace ? pointDistToPolySeed([tip.x, tip.y], f.pts) < 1e-6 : !!spotOnFace(f, tip));
  const pinched = new Set(faces.flatMap((f, i) => (isPinched(f) ? sheetAndCovers(faces, i).sheet : [])));
  if (!bound.every(i => pinched.has(i))) return null;
  const mates = bound.map(i => middleOfFace(faces[i]));
  return foldsOverTogether(baseState, step, tip, n, q)([...(step.heldWith || []), ...mates]) ? mates : null;
}

/**
 * Does this fold turn a flap over like the page of a book? It lay closed on the ridge it hangs on, and is folded over
 * along that very ridge, which opens: the flap only goes to the other side. `movingBase`: the sheets that go over.
 */
export function turnsPage(baseState, step, movingBase = null) {
  const { faces } = baseState;
  if (!step.p1 || !step.p2 || Math.abs((step.angleDeg ?? 180) - 180) > 1 || !isFlatPaper(faces)) return false;
  const [o, q] = [step.p1, step.p2].map(([x, y]) => v3(x, y, 0)), d = norm(sub(q, o)), over = scale(v3(-d.y, d.x, 0), step.side < 0 ? -1 : 1);
  const moving = new Set(movingBase || compilePlanarStep(baseState, step).movingBase), along = (p) => dot(sub(p, o), d), off = (p) => dot(sub(p, o), over), joints = jointsOf(faces);
  let from = Infinity, to = -Infinity, opens = 0;
  for (const i of moving) {
    const { pts } = faces[i];
    pts.forEach((p, k) => {
      const r = pts[(k + 1) % pts.length], [a, b] = [off(p), off(r)], at = Math.abs(a) < 0.01 ? along(p) : a * b < 0 && Math.abs(b) > 0.01 ? along(lerp3(p, r, a / (a - b))) : null;
      if (at !== null) [from, to] = [Math.min(from, at), Math.max(to, at)];
    });
    for (const [j, runs] of joints[i]) {
      if (moving.has(j) || off(polyCentroid(faces[j].pts)) < 0) continue; // (an old crease that lay open there is folded again)
      for (const { a, b, len } of runs) if (Math.abs(off(a)) < 0.01 && Math.abs(off(b)) < 0.01) opens += len;
    }
  }
  return opens > (to - from) * 0.6;
}

/** Is the sheet of piece i, or any other piece of it, among these? */
function isAmong(faces) {
  const mates = matesOf(faces);
  return (set, i) => set.has(i) || !!mates?.[i].some(j => set.has(j));
}

/** What a fold lifts that takes the pinched corner to `landing`, besides the sheets in the hand: spots of the paper. */
export function sheetsGoneAlong(baseState, step, tip, landing) {
  const { faces } = baseState, way = sub(tip, landing), far = Math.hypot(way.x, way.y, way.z), sliver = sheetAreas(faces).reduce((a, b) => a + b, 0) * 0.004;
  if (far < 1e-6) return [];
  const { movers, held, partAt } = pulledCrease(baseState, step, tip, scale(way, 1 / far)), own = held(far / 2), beyond = (i) => polyArea3D(partAt(i, far / 2)?.pts || []);
  return onePerSheet(faces, [...movers(far / 2)].filter(i => !own.has(i))).filter(i => inAllPieces(faces, i, beyond) > sliver).map(i => middleOfFace(faces[i]));
}

/**
 * How far can the pinched corner be pulled in one direction? At some point the crease may
 * reach the end of an older fold: from there on other sheets, already lying beyond the crease,
 * would all of a sudden have to jump up as well. Real paper goes taut there. Returns the
 * largest crease distance <= `reach` at which the same paper is still being folded.
 */
export function limitFoldReach(baseState, step, tip, n, reach) {
  const faces = baseState.faces, facts = factsOf(faces), areas = sheetAreas(faces);
  const { originAt, movers, held, partAt } = pulledCrease(baseState, step, tip, n);
  const areaAt = (i, q) => {
    const part = partAt(i, q);
    return !part ? 0 : part.area ??= part.pts === faces[i].pts ? areas[i] : polyArea3D(part.pts);
  };
  const total = areas.reduce((a, b) => a + b, 0);
  const sliver = total * 0.004, rest = total * 0.02;
  let far = 0;
  for (const f of faces) for (const p of f.pts) far = Math.max(far, dot(sub(tip, p), n));
  const end = Math.min(reach, far);
  const q0 = Math.min(end, 0.04);
  let lo = q0;
  let set = movers(lo);
  // Sheets nobody took hold of, yet dragged along from the very start in this direction
  const own = step.heldUV ? held(lo) : null;
  const strangers = own ? withMates(faces, [...set].filter(i => !own.has(i))) : [];
  const isMuchAt = (i, q) => inAllPieces(faces, i, j => areaAt(j, q)) > sliver, isIn = isAmong(faces);
  const changed = (A, B, q) => {
    if (takesAllThere(step)) return false; // (all the paper there is in the hand: what the crease comes to goes along)
    for (const i of B) if (!isIn(A, i) && isMuchAt(i, q)) return true;
    for (const i of A) if (!isIn(B, i) && isMuchAt(i, q)) return true;
    return false;
  };
  // A crease is one straight line. A joined sheet leaning another way cannot bend along it, so
  // as soon as the crease would run into such a sheet, that sheet holds the paper back.
  const heldIdx = step.heldUV ? findHeldFace(faces, step.heldUV) : -1;
  const axis = norm(cross(facts.n[heldIdx] || Z_UP, n));
  const leaning = facts.n.map(m => Math.abs(dot(m, axis)) > 0.02);
  const ridges = [];
  if (leaning.includes(true)) jointsOf(faces).forEach((joint, i) => joint.forEach((runs, j) => {
    if (leaning[j]) for (const { a, b } of runs) ridges.push({ i, a, b });
  }));
  const overdone = (B, q) => {
    let moving = 0, along = 0, isMuch = false;
    for (const i of strangers) if (B.has(i)) { along += areaAt(i, q); isMuch ||= isMuchAt(i, q); }
    for (const i of B) {
      const area = areaAt(i, q);
      if (leaning[i] && area > 1e-5 && areas[i] - area > 1e-5) return true;
      moving += area;
    }
    if (isMuch && along > moving * 0.1) return true; // (a little tip that hangs on a large flap goes over with it)
    const height = (p) => dot(sub(p, originAt(q)), n);
    for (const r of ridges) {
      if (!B.has(r.i)) continue;
      const a = height(r.a), b = height(r.b);
      if (Math.min(a, b) < -2e-3 && Math.max(a, b) > 2e-3) return true;
    }
    return total - moving < rest; // nothing left lying to fold against
  };
  if (overdone(set, lo)) return 0;
  const N = Math.max(2, Math.min(24, Math.ceil((end - q0) / 0.06)));
  for (let k = 1; k <= N && end > q0; k++) {
    let hi = q0 + ((end - q0) * k) / N;
    let next = movers(hi);
    // Paper the crease has only just reached joins with nothing in the air yet: that is fine.
    // So find the very moment a sheet joins, and see how much of it would have to jump up.
    while (changed(set, next, hi) || overdone(next, hi)) {
      const over = overdone(next, hi);
      let a = lo, b = hi, atB = next;
      for (let it = 0; it < 7; it++) {
        const mid = (a + b) / 2, m = movers(mid);
        if (over ? overdone(m, mid) || changed(set, m, mid) : changed(set, m, mid)) { b = mid; atB = m; }
        else a = mid;
      }
      if (over || changed(set, atB, a)) return a;
      lo = b;
      set = atB;
    }
    lo = hi;
    set = next;
  }
  return lo;
}

/**
 * Can the crease get as far as `reach` with the same paper in the air? A hair's breadth beyond the
 * limit is forgiven (an exact fold often ends right there), but not if other sheets jump up in it.
 */
export function foldsAsFarAs(baseState, step, tip, n, reach, limit = limitFoldReach(baseState, step, tip, n, reach)) {
  if (limit >= reach - 1e-9) return true;
  if (limit < reach - 0.004) return false;
  const faces = baseState.faces;
  const { originAt, movers } = pulledCrease(baseState, step, tip, n);
  const before = movers(limit), after = movers(reach);
  const sliver = faces.reduce((a, f) => a + polyArea3D(f.pts), 0) * 0.004, isIn = isAmong(faces), beyond = (i) => polyArea3D(movingSidePart(faces[i], originAt(reach), n, 1) || []);
  return faces.every((_, i) => isIn(before, i) === isIn(after, i) || inAllPieces(faces, i, beyond) <= sliver);
}

/**
 * Where does the pinched corner end up when the finger goes to `target`? Usually right there.
 * When the paper goes taut first, the corner slides to the nearest spot it can still reach,
 * swinging around the point where the paper is held. `from` is the landing shown before.
 */
export function reachPinchedPaper(baseState, step, tip, target, sheetNormal = Z_UP, from = null) {
  const d0 = sub(target, tip);
  const D = Math.hypot(d0.x, d0.y, d0.z);
  if (D < 1e-6) return { landing: target, limited: false };
  const ex = scale(d0, 1 / D), ey = cross(sheetNormal, ex);
  const at = (phi) => {
    const dir = add(scale(ex, Math.cos(phi)), scale(ey, Math.sin(phi)));
    const want = (D * Math.cos(phi)) / 2; // nearest point to the finger along this direction
    const got = limitFoldReach(baseState, step, tip, scale(dir, -1), want);
    const landing = add(tip, scale(dir, 2 * got));
    return { phi, landing, off: dist(landing, target), free: phi === 0 && foldsAsFarAs(baseState, step, tip, scale(dir, -1), want, got) };
  };
  let best = at(0);
  if (best.free) return { landing: target, limited: false };
  const tryAt = (phi) => {
    // (however far it goes this way, it comes no nearer to the finger than the line itself does)
    if (Math.abs(phi) > 1.45 || D * Math.abs(Math.sin(phi)) > best.off) return;
    const c = at(phi);
    if (c.off < best.off - 1e-4) best = c;
  };
  const f = from ? sub(from, tip) : null;
  const hint = f && Math.hypot(f.x, f.y, f.z) > 0.05 ? Math.atan2(dot(f, ey), dot(f, ex)) : null;
  if (hint !== null) tryAt(hint);
  else for (const a of [0.35, 0.75, 1.15]) { tryAt(a); tryAt(-a); }
  for (let step_ = 0.18; step_ > 0.01; step_ /= 2) {
    const c = best.phi;
    tryAt(c + step_);
    if (best.phi === c) tryAt(c - step_);
  }
  return { landing: best.landing, limited: true };
}

// ---------------------------------------------------------------------------
// What does a pinch at point P actually grab?
// A finger pinching a corner takes the layers whose paper has a real CORNER there.
// A layer whose paper merely continues through P (P on a straight edge — even if a
// crease split that edge into two faces — or inside the sheet) is not picked up.
// ---------------------------------------------------------------------------

function pointInPolyXY(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

/**
 * Per-layer description of the paper at a point: is the layer present there, and does
 * it form a real corner (connected paper around the point spans < ~175°)?
 * viewSign = +1 when looking at the front (+z), -1 from the back; result is sorted
 * nearest-to-viewer first.
 */
export function analyzeGrabPoint(faces, pt, viewSign = 1) {
  const eps = 1.5e-3;
  const byLayer = new Map();
  const getL = (layer) => {
    let L = byLayer.get(layer);
    if (!L) { L = { layer, present: false, covers: false, cornerFaces: [] }; byLayer.set(layer, L); }
    return L;
  };
  faces.forEach((f, idx) => {
    const n = f.pts.length;
    let vIdx = -1;
    for (let k = 0; k < n; k++) {
      if (Math.hypot(f.pts[k].x - pt.x, f.pts[k].y - pt.y) < eps) { vIdx = k; break; }
    }
    if (vIdx >= 0) {
      const P = f.pts[vIdx], A = f.pts[(vIdx + n - 1) % n], B = f.pts[(vIdx + 1) % n];
      const ax = A.x - P.x, ay = A.y - P.y, bx = B.x - P.x, by = B.y - P.y;
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la < 1e-9 || lb < 1e-9) return;
      const ang = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))));
      const L = getL(f.layer);
      L.present = true;
      L.cornerFaces.push({ idx, ang });
      return;
    }
    // On an edge interior or strictly inside: this layer continues straight through the point
    let onEdge = false;
    for (let k = 0; k < n && !onEdge; k++) {
      const a = f.pts[k], b = f.pts[(k + 1) % n];
      const ex = b.x - a.x, ey = b.y - a.y;
      const len2 = ex * ex + ey * ey;
      if (len2 < 1e-12) continue;
      const tt = ((pt.x - a.x) * ex + (pt.y - a.y) * ey) / len2;
      if (tt <= 0 || tt >= 1) continue;
      if (Math.hypot(pt.x - (a.x + ex * tt), pt.y - (a.y + ey * tt)) < eps) onEdge = true;
    }
    if (onEdge || pointInPolyXY(pt.x, pt.y, f.pts)) {
      const L = getL(f.layer);
      L.present = true;
      L.covers = true;
    }
  });
  const out = [];
  for (const L of byLayer.values()) {
    // Join same-layer faces that are physically the same paper around the point (shared UV
    // edge) and add up their angles: two 90° pieces split by a crease = a straight edge.
    const groups = [];
    const used = new Set();
    for (const cf of L.cornerFaces) {
      if (used.has(cf.idx)) continue;
      const group = [cf];
      used.add(cf.idx);
      for (let qi = 0; qi < group.length; qi++) {
        for (const other of L.cornerFaces) {
          if (used.has(other.idx)) continue;
          if (facesShareUVEdge(faces[group[qi].idx], faces[other.idx])) { used.add(other.idx); group.push(other); }
        }
      }
      groups.push(group.reduce((acc, g) => acc + g.ang, 0));
    }
    const cornerCount = groups.filter(sum => sum < (175 * Math.PI) / 180).length;
    const sharpCorner = cornerCount > 0;
    const straightOrFlat = L.covers || groups.some(sum => sum >= (175 * Math.PI) / 180);
    out.push({ layer: L.layer, present: L.present, corner: sharpCorner, cornerCount, continuous: straightOrFlat });
  }
  out.sort((a, b) => (b.layer - a.layer) * viewSign);
  return out;
}

/**
 * Layer to fold on its own when the user pinches `pt`, or null for the whole stack:
 * - If 2+ independent corners meet side-by-side on the nearest layer (e.g. Blintz center
 *   or two tips folded together), isolate that top layer so one flap can be grabbed alone.
 * - Otherwise, if the nearest layer has a real corner while some layer beneath it does not
 *   (it just continues under the flap), only the flap was picked up.
 */
export function suggestGrabLayer(faces, pt, viewSign = 1) {
  const info = analyzeGrabPoint(faces, pt, viewSign).filter(l => l.present);
  if (info.length === 0) return null;
  const top = info[0];
  if (!top.corner || top.continuous) return null;
  if (top.cornerCount >= 2) return top.layer;
  if (info.length < 2) return null;
  const someBelowNotCorner = info.slice(1).some(l => !l.corner || l.continuous);
  return someBelowNotCorner ? top.layer : null;
}

/** The spot of the sheet that a face has at `pt` on its rim, with the angle of paper around it there; else null. */
function spotOnFace(f, pt) {
  const n = f.pts.length;
  for (let k = 0; k < n; k++) {
    const P = f.pts[k];
    if (Math.hypot(P.x - pt.x, P.y - pt.y, (P.z || 0) - (pt.z || 0)) > 0.012) continue;
    const a = norm(sub(f.pts[(k + n - 1) % n], P)), b = norm(sub(f.pts[(k + 1) % n], P));
    return { spot: f.uvs[k], angle: Math.acos(Math.max(-1, Math.min(1, dot(a, b)))), corner: true, edge: null };
  }
  for (let k = 0; k < n; k++) {
    const a = f.pts[k], b = f.pts[(k + 1) % n], d = sub(b, a), len2 = dot(d, d);
    if (len2 < 1e-10) continue;
    const t = dot(sub(v3(pt.x, pt.y, pt.z || 0), a), d) / len2;
    const q = sub(add(a, scale(d, t)), pt);
    if (t <= 0 || t >= 1 || Math.hypot(q.x, q.y, q.z || 0) > 0.012) continue;
    const u = f.uvs[k], w = f.uvs[(k + 1) % n];
    return { spot: { u: u.u + (w.u - u.u) * t, v: u.v + (w.v - u.v) * t }, angle: Math.PI, corner: false, edge: { a, b } };
  }
  return null;
}

/**
 * The sheets whose corner or edge a hand can take hold of at `pt`, nearest to the viewer first.
 * Paper joined right there (a ridge ends in the spot) comes up as one and is listed once; paper
 * that simply continues through the spot cannot be pinched and is left out. Each entry names
 * the face to hold, the spot on the sheet and, away from corners, the edge it lies on; `layers`
 * is how far the piece reaches through the pile.
 */
export function listSheetsAt(faces, pt, viewSign = 1) {
  const units = [];
  faces.forEach((f, idx) => {
    const hit = spotOnFace(f, pt);
    if (!hit) return;
    let unit = units.find(q => Math.hypot(q.spot.u - hit.spot.u, q.spot.v - hit.spot.v) < 6e-3);
    if (!unit) units.push(unit = { spot: hit.spot, parts: [] });
    unit.parts.push({ idx, layer: f.layer || 0, area: polyArea3D(f.pts), ...hit });
  });
  const flat = (f) => Math.abs(polyNormal(f.pts).z) > 0.9995;
  return units.flatMap(({ spot, parts }) => {
    const front = Math.max(...parts.map(q => q.layer * viewSign));
    const top = parts.filter(q => q.layer * viewSign > front - 0.05);
    if (top.reduce((sum, q) => sum + q.angle, 0) > (355 * Math.PI) / 180) return [];
    const held = top.reduce((m, q) => (q.area > m.area ? q : m));
    const turned = top.reduce((sum, q) => sum + q.angle, 0);
    return flat(faces[held.idx])
      ? [{
          face: held.idx, layer: held.layer, spot, corner: top.some(q => q.corner) && turned < (175 * Math.PI) / 180, edge: held.edge,
          layers: [Math.min(...parts.map(q => q.layer)), Math.max(...parts.map(q => q.layer))],
        }]
      : [];
  }).sort((a, b) => (b.layer - a.layer) * viewSign);
}

/** The whole sheet a face belongs to, across creases lying flat, and what lies in front of it. */
export function sheetAndCovers(faces, idx, viewSign = 1) {
  const joints = jointsOf(faces), { n } = factsOf(faces), sheet = [idx], known = new Set(sheet);
  for (let k = 0; k < sheet.length; k++) {
    for (const j of joints[sheet[k]].keys()) {
      if (known.has(j) || Math.abs((faces[j].layer || 0) - (faces[idx].layer || 0)) > 0.05 || Math.abs(dot(n[j], n[idx])) <= 0.9995) continue;
      known.add(j);
      sheet.push(j);
    }
  }
  const covers = faces.flatMap((f, j) => (((f.layer || 0) - (faces[idx].layer || 0)) * viewSign > 0.05
    && sheet.some(i => sheetsOverlap(f.pts, faces[i].pts)) ? [j] : []));
  return { sheet, covers };
}

/**
 * A folded water bomb blows up into a cube. The flat balloon is a hexagon: its middle band becomes
 * the four walls (the two hidden gussets push out to be the side walls) and its two points become
 * lid and base. Every sheet turns as a stiff panel; only the lid and base gussets buckle a little on
 * the way, as they do in the hand. Returns null when the folded shape is not such a balloon.
 */
function balloonCube(state) {
  if (Math.abs(state.width - state.height) > 1e-3 || state.faces.length < 24) return null;
  if (state.faces.some(f => f.pts.some(p => Math.abs(p.z || 0) > 1e-3))) return null;
  const spotOf = (u, v) => {
    const f = state.faces.find(q => pointInUVPoly({ u, v }, q.uvs));
    if (!f) return null;
    const [a, b, c] = largestUVTriangle(f.uvs);
    const A = f.uvs[a], B = f.uvs[b], C = f.uvs[c];
    const det = (B.u - A.u) * (C.v - A.v) - (C.u - A.u) * (B.v - A.v);
    const s = ((u - A.u) * (C.v - A.v) - (C.u - A.u) * (v - A.v)) / det;
    const t = ((B.u - A.u) * (v - A.v) - (u - A.u) * (B.v - A.v)) / det;
    return {
      layer: f.layer,
      x: f.pts[a].x + (f.pts[b].x - f.pts[a].x) * s + (f.pts[c].x - f.pts[a].x) * t,
      y: f.pts[a].y + (f.pts[b].y - f.pts[a].y) * s + (f.pts[c].y - f.pts[a].y) * t,
    };
  };
  // Lid at the middle of the sheet, base where the middles of its four edges meet
  const near = 1e-4;
  const lid = spotOf(0.5, 0.5);
  const feet = [spotOf(0.5, near), spotOf(1 - near, 0.5), spotOf(0.5, 1 - near), spotOf(near, 0.5)];
  if (!lid || feet.some(q => !q)) return null;
  const H = state.width / 8;
  const tol = 0.02 * state.width;
  if (feet.some(q => Math.hypot(q.x - feet[0].x, q.y - feet[0].y) > tol)) return null;
  if (Math.abs(Math.hypot(lid.x - feet[0].x, lid.y - feet[0].y) - 4 * H) > tol) return null;
  const vy = norm(v3(lid.x - feet[0].x, lid.y - feet[0].y, 0));
  const vx = v3(vy.y, -vy.x, 0);
  const mid = v3((lid.x + feet[0].x) / 2, (lid.y + feet[0].y) / 2, 0);
  const local = (p) => { const d = v3(p.x - mid.x, p.y - mid.y, 0); return { x: dot(d, vx), y: dot(d, vy) }; };
  for (const f of state.faces) {
    for (const p of f.pts) {
      const q = local(p);
      if (Math.abs(q.x) > H * 1.02 || Math.abs(q.x) + Math.abs(q.y) > H * 2.03) return null;
    }
  }

  // Around the lid lie eight bare sheets, four on each side: two walls with a gusset between them
  const stack = { '-1': [], 1: [] };
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) * Math.PI / 4;
    const q = spotOf(0.5 + 0.02 * Math.cos(a), 0.5 + 0.02 * Math.sin(a));
    if (!q) return null;
    stack[local(q).x > 0 ? 1 : -1].push(q.layer);
  }
  for (const k of [-1, 1]) {
    if (stack[k].length !== 4) return null;
    stack[k].sort((a, b) => a - b);
  }

  // Cut the panels where the cube gets its edges
  const pieces = [];
  const creases = [];
  const cut = (list, origin, normal, type) => list.flatMap((f) => {
    const { pos, neg } = splitPolygonByPlane(f.pts, f.uvs, origin, normal);
    const parts = [pos, neg].filter(q => q && polyArea3D(q.pts) > 1e-7);
    if (parts.length < 2) return [f];
    const seg = extractCreaseSegmentUV(pos, neg, origin, normal);
    if (seg) creases.push({ ...seg, type });
    return parts.map(q => ({ ...f, ...q }));
  });
  const at = (x, y) => add(mid, add(scale(vx, x), scale(vy, y)));
  for (const f of state.faces) {
    const c = local(polyCentroid(f.pts));
    const side = c.x > 0 ? 1 : -1;
    const [b0, g0, g1, b1] = stack[side];
    const gusset = f.layer > g0 - 0.25 && f.layer < g1 + 0.25;
    if (gusset && Math.abs(f.layer - g0) > 0.25 && Math.abs(f.layer - g1) > 0.25) return null; // something is stuck inside
    const wall = f.layer > (gusset ? (g0 + g1) / 2 : (b0 + b1) / 2) ? 1 : -1;
    let parts = [{ pts: f.pts, uvs: f.uvs, layer: f.layer, side, wall, gusset }];
    for (const end of [1, -1]) parts = cut(parts, at(0, end * H), vy, 'mountain');
    if (gusset) {
      for (const end of [1, -1]) {
        parts = parts.flatMap((q) => {
          if (local(polyCentroid(q.pts)).y * end < H) return [q];
          return cut([q], at(0, end * 1.5 * H), norm(add(scale(vy, 2), scale(vx, side * end))), 'valley');
        });
      }
    }
    pieces.push(...parts);
  }

  const facesAt = (e) => {
    const c = Math.cos(e * Math.PI / 2), s = Math.sin(e * Math.PI / 2);
    // The fold line of a lid gusset, from the lid point (0, 1 + c) to the wall gusset (1 - c, 1), is too
    // long for the gap while the balloon opens. Its middle (nx, ny) buckles outward, never farther
    // than the paper reaches from the lid point or from the corner of the cube.
    let nx = 0.5, ny = 1 + c;
    if (c > 0.5) {
      const L = Math.sqrt(1 - 2 * c + 2 * c * c), k = c * c / L;
      const most = Math.sqrt(c * (1 - c) / 2), least = k - Math.sqrt(Math.max(0, k * k - c * (1 - c) / 2));
      const out = (most + least) / 2;
      nx = (1 - c) / 2 + (c / L) * out;
      ny = 1 + c / 2 + ((1 - c) / L) * out;
    }
    const place = (piece, q) => {
      const x = Math.abs(q.x) / H, y = Math.abs(q.y) / H, end = piece.end;
      let X, Y, Z;
      if (!piece.gusset) {
        const t = Math.max(0, y - 1);
        X = q.x / H; Y = end ? end * (1 + t * c) : q.y / H; Z = piece.wall * s * (end ? 1 - t : 1);
        return [X, Y, Z];
      }
      if (!end) { X = 1 - c + x * c; Y = q.y / H; Z = piece.wall * s * x; }
      else {
        // Corners of the flat gusset half: lid point (0,2), buckle (0,1.5), foot (0,1), wall corner (1,1)
        const t = y - 1;
        const up = piece.upper;
        const wC = x, wA = up ? 2 * (t + x / 2 - 0.5) : 0;
        const wN = up ? 1 - wC - wA : 2 * t, wG = up ? 0 : 1 - wC - wN;
        X = wC + wN * nx + wG * (1 - c);
        Y = end * (wC + wA * (1 + c) + wN * ny + wG);
        Z = piece.wall * s * wC;
      }
      return [X * piece.side, Y, Z];
    };
    return pieces.map((piece) => {
      const pts = piece.pts.map((p) => {
        const [X, Y, Z] = place(piece, local(p));
        const q = at(X * H, Y * H);
        return v3(q.x, q.y, Z * H);
      });
      // Which way "up the stack" points once the panel has turned
      const flatN = polyNormal(piece.pts), n = polyNormal(pts);
      const up = e < 1e-6 ? Z_UP : (flatN.z > 0 ? n : negUp(n));
      return { pts, uvs: piece.uvs, layer: piece.layer, up, moving: true };
    });
  };
  for (const piece of pieces) {
    const c = local(polyCentroid(piece.pts));
    piece.end = c.y > H ? 1 : c.y < -H ? -1 : 0;
    piece.upper = piece.end !== 0 && Math.abs(c.y) / H - 1 + Math.abs(c.x) / H / 2 > 0.5;
  }
  const guides = [1, -1].map(end => ({ p1: at(-H, end * H), p2: at(H, end * H), type: 'mountain' }));
  return { facesAt, creases, guides };
}

/** Is there room inside a folded model to blow it up? Worked out piece by piece: every `yield` is a place to stop at. */
export function* blowsUp(state) {
  return !!balloonCube(state) || (!isPacket(state) && !!(yield* blowUpInPieces(state.faces, jointsOf)));
}

/**
 * Joins panels that lie flat side by side on one sheet (an old crease runs between them) into one
 * outline, as long as that outline is convex. Corners on a straight edge are dropped. `filled`: what
 * scissors have taken out of a sheet counts as paper.
 */
function joinFlatPanels(faces, filled = false) {
  const groups = [];
  const left = new Set(faces.keys());
  while (left.size) {
    const [first] = left;
    left.delete(first);
    const group = [first], queue = [first];
    while (queue.length) {
      const f = faces[queue.pop()];
      for (const j of [...left]) {
        if (Math.abs(faces[j].layer - f.layer) > 0.25 || Math.abs(dot(polyNormal(faces[j].pts), polyNormal(f.pts))) < 0.9995) continue;
        let joined = false;
        forEachUVSeam(f, faces[j], () => { joined = true; });
        if (!joined) continue;
        left.delete(j);
        group.push(j);
        queue.push(j);
      }
    }
    groups.push(group.map(i => faces[i]));
  }
  const cross2 = (o, a, b) => (a.uv.u - o.uv.u) * (b.uv.v - o.uv.v) - (a.uv.v - o.uv.v) * (b.uv.u - o.uv.u);
  const area2 = (poly) => Math.abs(poly.reduce((sum, a, i) => {
    const b = poly[(i + 1) % poly.length];
    return sum + a.uv.u * b.uv.v - b.uv.u * a.uv.v;
  }, 0)) / 2;
  return groups.flatMap((group) => {
    const corners = group.flatMap(f => f.pts.map((p, i) => ({ p, uv: f.uvs[i] })))
      .sort((a, b) => a.uv.u - b.uv.u || a.uv.v - b.uv.v);
    const chain = (list) => {
      const out = [];
      for (const c of list) {
        while (out.length > 1 && cross2(out[out.length - 2], out[out.length - 1], c) < 1e-6) out.pop();
        const prev = out[out.length - 1];
        if (!prev || Math.hypot(prev.uv.u - c.uv.u, prev.uv.v - c.uv.v) > 1e-6) out.push(c);
      }
      return out.slice(0, -1);
    };
    const hull = [...chain(corners), ...chain([...corners].reverse())];
    const paper = group.reduce((sum, f) => sum + area2(f.pts.map((p, i) => ({ p, uv: f.uvs[i] }))), 0);
    if (hull.length < 3 || (!filled && Math.abs(area2(hull) - paper) > 1e-4)) return group;
    return [{ ...group[0], pts: hull.map(c => c.p), uvs: hull.map(c => c.uv) }];
  });
}

/** Where the spot (u, v) of the sheet is in space, going by one of its panels; null if that is too narrow to tell */
function spotInSpace(f, u, v) {
  const [a, b, c] = largestUVTriangle(f.uvs);
  const A = f.uvs[a], B = f.uvs[b], C = f.uvs[c];
  const det = (B.u - A.u) * (C.v - A.v) - (C.u - A.u) * (B.v - A.v);
  if (Math.abs(det) < 1e-9) return null;
  const s = ((u - A.u) * (C.v - A.v) - (C.u - A.u) * (v - A.v)) / det;
  const t = ((B.u - A.u) * (v - A.v) - (u - A.u) * (B.v - A.v)) / det;
  return add(f.pts[a], add(scale(sub(f.pts[b], f.pts[a]), s), scale(sub(f.pts[c], f.pts[a]), t)));
}

/** How a flat, unfolded sheet lies on the table: its middle, its turn, and whether its back is up */
function sheetPlacement(state) {
  const spot = (u, v) => {
    for (const f of state.faces) {
      const at = spotInSpace(f, u, v);
      if (at) return at;
    }
    return ORIGIN;
  };
  const mid = spot(0.5, 0.5), along = sub(spot(1, 0.5), mid), up = sub(spot(0.5, 1), mid);
  const backUp = along.x * up.y - along.y * up.x < 0;
  const dir = backUp ? scale(along, -1) : along;
  return { mid, turn: Math.atan2(dir.y, dir.x), backUp };
}

// Pulling a paper boat open, for a mast one unit tall. Its front and its back sheet hang together along the two ridges that
// run from the mast top over the waist to the tips. Around the sail runs the crease on which the tips were folded up;
// between the waist and the keel the paper bends at one more spot of it. That is all it takes to move without stretching
// anything: the sail shuts like a book while the tips are still at the mast top, then they swing out and down (each the
// mirror image of the mast top across the plane its crease lies in) and the sail opens again a little.
const BOAT_BEND = 0.5; // where the crease bends, on the way from the waist (0) to the keel (1)
const BOAT_SHUT = 0.3, BOAT_OPEN = 0.58; // when the tips come free; how far they come down in the end (1: the hat it was before)

/** One quarter of the boat, the others mirror it: the waist, the bend, the keel and the tip, measured from the mast top. */
function boatShapeAt(e) {
  const q = BOAT_BEND, r = Math.SQRT1_2, toBend = Math.atan(q), toKeel = Math.PI / 4 - toBend, far = Math.sqrt((1 + q * q) / 2);
  if (e < BOAT_SHUT) {
    // Half the width of the sail, and the way from the waist to the keel (at least what the bend allows), as angles
    const wide = Math.cos((Math.max(0, e) / BOAT_SHUT) * (Math.PI / 2)), a = (Math.PI / 4) * wide, apart = a + (toBend - toKeel) * (1 - wide);
    const b = Math.acos(Math.min(1, Math.cos(apart) / Math.cos(a))), c = v3(Math.sin(a), -Math.cos(a), 0), f = v3(0, -Math.cos(b), Math.sin(b));
    const k = dot(c, f), S = 1 - k * k, x = (Math.cos(toBend) - Math.cos(toKeel) * k) / S, y = (Math.cos(toKeel) - Math.cos(toBend) * k) / S;
    const out = Math.sqrt(Math.max(0, 1 - x * x - y * y - 2 * x * y * k) / S);
    return { waist: scale(c, r), bend: scale(sub(add(scale(c, x), scale(f, y)), scale(cross(c, f), out)), far), keel: f, tip: v3(0, 0, 0) };
  }
  const lean = (Math.PI / 2) * (1 - ((Math.min(1, e) - BOAT_SHUT) / (1 - BOAT_SHUT)) * BOAT_OPEN), sn = Math.sin(lean), cs = Math.cos(lean);
  const turn = Math.atan2(q, sn), last = 2 * turn - Math.atan2(1, sn), kc = cs * r, ks = Math.sqrt(1 - kc * kc);
  const psi = Math.atan2(ks * Math.cos(last), kc), n = v3(Math.sin(psi), -Math.cos(psi), 0), inward = v3(-Math.cos(psi), -Math.sin(psi), 0);
  const spot = (c, phi, d) => { const s = Math.sqrt(1 - c * c); return add(scale(n, c * d), add(scale(inward, s * Math.cos(phi) * d), v3(0, 0, s * Math.sin(phi) * d))); };
  return { waist: spot(cs, 0, r), bend: spot(cs / Math.sqrt(1 + q * q), turn, far), keel: spot(kc, last, 1), tip: scale(n, 2 * kc) };
}

/** Indices of the widest triangle among the corners of a panel (safe to measure with) */
function largestUVTriangle(uvs) {
  let best = [0, 1, 2], area = -1;
  for (let i = 0; i < uvs.length; i++) {
    for (let j = i + 1; j < uvs.length; j++) {
      for (let k = j + 1; k < uvs.length; k++) {
        const a = Math.abs((uvs[j].u - uvs[i].u) * (uvs[k].v - uvs[i].v) - (uvs[k].u - uvs[i].u) * (uvs[j].v - uvs[i].v));
        if (a > area) { area = a; best = [i, j, k]; }
      }
    }
  }
  return best;
}


/**
 * Extract 2D UV crease segment generated when a polygon is split by a plane.
 */
function extractCreaseSegmentUV(posPoly, negPoly, planeOrigin, planeNormal) {
  if (!posPoly || !negPoly) return null;
  const onPlaneUVs = [];
  for (let i = 0; i < posPoly.pts.length; i++) {
    const d = Math.abs(dot(sub(posPoly.pts[i], planeOrigin), planeNormal));
    if (d < 1e-3) {
      onPlaneUVs.push(posPoly.uvs[i]);
    }
  }
  if (onPlaneUVs.length < 2) return null;
  // Find furthest pair
  let bestD = -1, a = onPlaneUVs[0], b = onPlaneUVs[1];
  for (let i = 0; i < onPlaneUVs.length; i++) {
    for (let j = i + 1; j < onPlaneUVs.length; j++) {
      const dd = Math.hypot(onPlaneUVs[i].u - onPlaneUVs[j].u, onPlaneUVs[i].v - onPlaneUVs[j].v);
      if (dd > bestD) {
        bestD = dd;
        a = onPlaneUVs[i];
        b = onPlaneUVs[j];
      }
    }
  }
  if (bestD < 1e-4) return null;
  return { u1: a.u, v1: a.v, u2: b.u, v2: b.v };
}

/**
 * Compute exact 3D crease hinge (origin + unit axis) for a moving polygon piece so
 * faces sitting at z != 0 (e.g. after a pleat or partial-angle fold) stay 100% welded
 * along their cut edge with zero Z-discontinuity.
 */
function computeFaceHinge(pos, neg, movingPoly, p1, planeNormal, axis) {
  if (pos && neg) {
    const onPlane = [];
    for (let i = 0; i < pos.pts.length; i++) {
      const p = pos.pts[i];
      if (Math.abs(dot(sub(p, p1), planeNormal)) < 1e-3) {
        onPlane.push(p);
      }
    }
    if (onPlane.length >= 2) {
      let bestD = -1, a = onPlane[0], b = onPlane[1];
      for (let i = 0; i < onPlane.length; i++) {
        for (let j = i + 1; j < onPlane.length; j++) {
          const dd = dist(onPlane[i], onPlane[j]);
          if (dd > bestD) { bestD = dd; a = onPlane[i]; b = onPlane[j]; }
        }
      }
      if (bestD > 1e-5) {
        let hAxis = norm(sub(b, a));
        if (dot(hAxis, axis) < 0) hAxis = scale(hAxis, -1);
        return { origin: a, axis: hAxis };
      }
    }
  }
  if (movingPoly && movingPoly.pts.length > 0) {
    let minZ = Infinity, maxZ = -Infinity, sumZ = 0;
    for (const p of movingPoly.pts) {
      const z = p.z || 0;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      sumZ += z;
    }
    if (maxZ - minZ < 1e-3) {
      const avgZ = sumZ / movingPoly.pts.length;
      if (Math.abs(avgZ) > 1e-4) {
        return { origin: v3(p1.x, p1.y, avgZ), axis };
      }
    }
  }
  return { origin: p1, axis };
}

// ---------------------------------------------------------------------------
// Physical paper bending: while a flap is mid-fold, real paper does not hinge
// like sheet metal — it rolls over a soft cylindrical bend next to the crease
// line which tightens into a sharp crease as the fold is pressed flat.
// ---------------------------------------------------------------------------

/** Peak bend radius as a fraction of the paper's half-size. */
const BEND_RADIUS_FRAC = 0.075;
/** Max faces the renderer should receive once bend strips are added. */
export const BEND_FACE_BUDGET = 340;

/**
 * Precompute the per-face bend frame (radial direction away from the hinge) for
 * moving faces. Faces that are not lying flat (|n.z| < 0.995) stay rigid.
 */
function prepareBendFrames(moveFaces, defaultOrigin, defaultAxis, radialDir, planeN = Z_UP) {
  let maxS = 0;
  const frames = moveFaces.map(f => {
    const origin = f.hingeOrigin || defaultOrigin;
    const axis = f.hingeAxis || defaultAxis;
    const n = polyNormal(f.pts);
    if (Math.abs(dot(n, planeN)) < 0.995) return null;
    // Radial direction: in the creased plane, perpendicular to the hinge, into the moving side
    let u = sub(radialDir, scale(axis, dot(radialDir, axis)));
    u = sub(u, scale(planeN, dot(u, planeN)));
    const ul = Math.hypot(u.x, u.y, u.z);
    if (ul < 1e-6) return null;
    u = scale(u, 1 / ul);
    let fMax = 0;
    for (const p of f.pts) {
      const s = dot(sub(p, origin), u);
      if (s > fMax) fMax = s;
    }
    if (fMax > maxS) maxS = fMax;
    return { origin, axis, u, maxS: fMax };
  });
  return { frames, maxS };
}

/**
 * Where a moving sheet is drawn, seen from where it would lie if paper had no thickness, in layers: its own
 * place in the stack, turned along with it, and by and by the height at which it comes to rest on the other
 * side (`rise`). So paper that rolls over the crease is joined to the sheet that stays, whatever lies on it.
 */
function raisedBy(face, axis, rise) {
  const up = upOf(face), own = face.layer || 0;
  return (turn) => add(scale(rotateAroundAxis(up, ORIGIN, axis, turn), own), scale(up, rise * (1 - Math.cos(turn)) / 2));
}

/**
 * Wrap a flat moving face around a cylinder of radius `r` tangent to the hinge.
 * Arc length is preserved (isometric up to chord subdivision), so the flap's far
 * region continues straight at the full rotation angle `ang` beyond the bend.
 * Returns the replacement face list (bend strips + straight remainder), stacked by `layer` along `up`:
 * strips that have not been turned over yet still lie in the order they had. (`raised`: see raisedBy)
 */
function bendFaceAroundHinge(face, frame, ang, r, segs, layer, up, raised) {
  const absAng = Math.abs(ang);
  const sgn = ang >= 0 ? 1 : -1;
  const { origin: H, axis, u } = frame;
  // w = direction the flap lifts toward at the hinge (u rotated +/-90deg about axis)
  const w = scale(cross(axis, u), sgn);
  const L = r * absAng;
  const cosA = Math.cos(absAng), sinA = Math.sin(absAng);
  const arcEnd = add(scale(u, r * sinA), scale(w, r * (1 - cosA)));
  const tailDir = add(scale(u, cosA), scale(w, sinA));

  // Where the point `a` along the hinge and `s` away from it goes, `rest` above the sheet that is turned
  const placeAt = (a, s, rest) => {
    let local, base;
    if (s <= 0) {
      local = 0;
      base = scale(u, s);
    } else if (s < L) {
      local = s / r;
      base = add(scale(u, r * Math.sin(local)), scale(w, r * (1 - Math.cos(local))));
    } else {
      local = absAng;
      base = add(arcEnd, scale(tailDir, s - L));
    }
    const restRot = (Math.abs(rest.x) + Math.abs(rest.y) + Math.abs(rest.z)) > 1e-9
      ? rotateAroundAxis(rest, v3(0, 0, 0), axis, sgn * local)
      : rest;
    return add(add(add(H, scale(axis, a)), base), restRot);
  };
  // Strips are flat: a corner in the middle of one lies on it like all others, so that sheets on top of
  // each other stay parallel all the way round. `of(s)` = what is wanted at the two edges of the strip.
  const step = L / segs;
  const onStrip = (s, of) => {
    if (s <= 0 || s >= L) return of(s);
    const k = Math.min(segs - 1, Math.floor(s / step)), t = s / step - k;
    if (t < 1e-6 || t > 1 - 1e-6) return of(s);
    return add(scale(of(k * step), 1 - t), scale(of((k + 1) * step), t));
  };
  const mapPoint = (p) => {
    const d = sub(p, H);
    const a = dot(d, axis);
    const s = dot(d, u);
    const rest = sub(sub(d, scale(axis, a)), scale(u, s));
    return onStrip(s, (at) => placeAt(a, at, rest));
  };

  // Slice the face into strips at s = L*k/segs (k = 1..segs) parallel to the hinge
  const cuts = [];
  for (let k = 1; k <= segs; k++) cuts.push((L * k) / segs);
  const pieces = [];
  let remaining = { pts: face.pts, uvs: face.uvs };
  for (let k = 0; k < cuts.length && remaining; k++) {
    const { pos, neg } = splitPolygonByPlane(remaining.pts, remaining.uvs, add(H, scale(u, cuts[k])), u);
    if (neg) pieces.push({ ...neg, strip: true, turn: (ang * (k + 0.5)) / segs });
    remaining = pos;
  }
  if (remaining) pieces.push({ ...remaining, strip: false });

  const onCut = (p) => {
    const s = dot(sub(p, H), u);
    for (let k = 0; k < cuts.length; k++) {
      if (Math.abs(s - cuts[k]) < 2e-5) return true;
    }
    return false;
  };

  const raisedAt = (p) => onStrip(dot(sub(p, H), u), (at) => raised(sgn * Math.max(0, Math.min(absAng, at / r))));
  return pieces.map(pc => {
    const n = pc.pts.length;
    const smoothEdges = new Array(n);
    for (let i = 0; i < n; i++) {
      smoothEdges[i] = onCut(pc.pts[i]) && onCut(pc.pts[(i + 1) % n]);
    }
    return {
      pts: pc.pts.map(mapPoint),
      uvs: pc.uvs,
      ...(pc.strip && Math.abs(pc.turn) < Math.PI / 2 ? { layer: face.layer, up: rotateAroundAxis(upOf(face), ORIGIN, axis, pc.turn) } : { layer, up }),
      raised: pc.pts.map(raisedAt),
      smoothEdges,
      bendStrip: pc.strip,
      bent: true,
    };
  });
}

/**
 * Bend radius used for a flap at a given fold progress (exported so direct-drag
 * interaction can compensate for the bend and keep the grabbed corner under the finger).
 */
export function estimateBendRadius(foldProgress, absTargetAng, maxS, paperHalf = 1, physicsOpts = null) {
  const p = Math.max(0, Math.min(1, foldProgress));
  const ang = absTargetAng * p;
  if (ang < 0.05 || p >= 0.998) return 0;
  if (!physicsOpts) {
    const r = paperHalf * BEND_RADIUS_FRAC * Math.sin(Math.PI * p);
    // Keep the bent zone a modest fraction of the flap so small flaps stay believable
    return Math.max(0, Math.min(r, (maxS * 0.42) / ang));
  }
  const mat = getPaperMaterial(physicsOpts.materialId);
  const pCurve = physicsOpts.isUnfolding ? Math.pow(p, 0.72) : p;
  const stackMul = 1 + 0.08 * Math.min(8, Math.max(0, (physicsOpts.stackDepth || 1) - 1));
  const effMul = Math.min(1.65, mat.bendRadiusMul * stackMul);
  const r = paperHalf * BEND_RADIUS_FRAC * effMul * Math.sin(Math.PI * pCurve);
  return Math.max(0, Math.min(r, (maxS * 0.46) / ang));
}

/**
 * Offset of a bent flap's far region relative to the rigid hinge rotation, in the
 * hinge frame: returns { du, dw } (u = away from hinge in-plane, w = lift direction).
 */
export function bendTipOffset(ang, r) {
  const a = Math.abs(ang);
  return {
    du: r * (Math.sin(a) - a * Math.cos(a)),
    dw: r * (1 - Math.cos(a) - a * Math.sin(a)),
  };
}

/**
 * Decide the bend radius / strip count for the current fold progress.
 * Returns null when the fold should be rendered rigidly (crisp crease).
 */
function resolveBend(opts, foldProgress, absTargetAng, bendInfo, totalFaces, moveCount, paperHalf, stackDepth = 1) {
  if (opts && opts.bend === false) return null;
  if (!bendInfo || bendInfo.maxS <= 1e-4 || moveCount === 0) return null;
  if (foldProgress <= 0.002 || foldProgress >= 0.998) return null;
  const ang = absTargetAng * foldProgress;
  if (ang < 0.05) return null;
  const amount = opts && Number.isFinite(opts.bendAmount) ? opts.bendAmount : 1;
  const physicsOpts = opts && opts.physics
    ? { materialId: opts.materialId || 'origami', stackDepth, isUnfolding: !!opts.isUnfolding }
    : null;
  const r = estimateBendRadius(foldProgress, absTargetAng, bendInfo.maxS, paperHalf, physicsOpts) * amount;
  if (r * ang < 0.006) return null;
  const share = (sheets) => Math.floor((sheets - totalFaces) / Math.max(1, moveCount));
  // A device that is slow at drawing asks for fewer strips (opts.bendSheets), three keep the bend round
  const wished = Math.max(3, share(opts?.bendSheets ?? BEND_FACE_BUDGET));
  const segs = Math.min(Math.max(2, Math.ceil(ang / (Math.PI / 11))), 9, wished, share(BEND_FACE_BUDGET));
  if (segs < 2) return null;
  return { r, segs };
}

// ---------------------------------------------------------------------------
// One physical hinge per fold.
//
// The UI defines a crease as a line on the table, i.e. a vertical cutting plane.
// When the paper is no longer flat, that plane may cross faces lying in different
// planes. Real paper can only be creased (rigidly folded) along a straight line inside
// ONE flat region, and everything that moves turns about that same line. So we pick the
// paper plane the crease really runs through (the face under the grabbed point, else
// the largest crossed area), crease only faces parallel to it (each about its own
// parallel line, so stacked layers stay stacked), and carry every other moving face
// rigidly around the main crease line. Valley/mountain sign follows that plane's
// stacking direction, so folding a standing flap goes toward its own front/back.
// ---------------------------------------------------------------------------

/** Point on the intersection line of planes n1·X = d1 and n2·X = d2. */
function planesLinePoint(n1, d1, n2, d2) {
  const a = dot(n1, n1), b = dot(n1, n2), c = dot(n2, n2);
  const det = a * c - b * b;
  if (Math.abs(det) < 1e-12) return null;
  const k1 = (d1 * c - d2 * b) / det;
  const k2 = (d2 * a - d1 * b) / det;
  return add(scale(n1, k1), scale(n2, k2));
}

// A face reaching across a cutting plane by more than a hair on BOTH sides: a rigid crease
// would have to run through it, so (when it is not in the creased plane) the paper would tear.
function straddlesPlane(f, point, normal) {
  let lo = 0, hi = 0;
  for (const p of f.pts) {
    const d = dot(sub(p, point), normal);
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  return hi > 2e-3 && -lo > 2e-3;
}

function resolveFoldHinge(faces, eligible, p1, planeNormal, axis, side, seedPoint, heldIdx = -1) {
  const EPS = 1e-4;
  const split = [];
  for (const i of eligible) {
    let mn = Infinity, mx = -Infinity;
    for (const p of faces[i].pts) {
      const d = dot(sub(p, p1), planeNormal);
      if (d < mn) mn = d;
      if (d > mx) mx = d;
    }
    if (mx > EPS && mn < -EPS) split.push(i);
  }
  if (split.length === 0) return null; // nothing creased: classic behaviour

  const normals = new Map(split.map(i => [i, polyNormal(faces[i].pts)]));
  let refIdx = split.includes(heldIdx) ? heldIdx : -1;
  if (refIdx < 0 && seedPoint) {
    let best = Infinity;
    for (const i of split) {
      const d = pointDistToPolySeed(seedPoint, faces[i].pts);
      if (d < best - 1e-6) { best = d; refIdx = i; }
    }
    if (best > 0.35) refIdx = -1;
  }
  if (refIdx < 0) {
    // Plane family (parallel faces) with the most creased area
    const fams = [];
    for (const i of split) {
      const n = normals.get(i);
      const a = polyArea3D(faces[i].pts);
      let fam = fams.find(F => Math.abs(dot(F.n, n)) > 0.999);
      if (!fam) { fam = { n, area: 0, best: i, bestArea: -1 }; fams.push(fam); }
      fam.area += a;
      if (a > fam.bestArea) { fam.bestArea = a; fam.best = i; }
    }
    fams.sort((x, y) => y.area - x.area);
    refIdx = fams[0].best;
  }
  const ref = faces[refIdx];
  const Nf = normals.get(refIdx);
  let dL = cross(planeNormal, Nf);
  const dLen = Math.hypot(dL.x, dL.y, dL.z);
  if (dLen < 1e-6) return null;
  dL = scale(dL, 1 / dLen);
  if (dot(dL, axis) < 0) dL = scale(dL, -1);
  const lineAt = (face) => planesLinePoint(planeNormal, dot(planeNormal, p1), Nf, dot(Nf, polyCentroid(face.pts)));
  const origin = lineAt(ref);
  if (!origin) return null;
  let rdir = norm(cross(Nf, dL));
  if (dot(rdir, planeNormal) * side < 0) rdir = scale(rdir, -1);
  const refUp = ref.up || Z_UP;
  const ud = dot(refUp, Nf);
  const upN = Math.abs(ud) > 0.5 ? (ud > 0 ? Nf : scale(Nf, -1)) : (Nf.z >= 0 ? Nf : scale(Nf, -1));
  const sgn = dot(cross(dL, rdir), upN) >= 0 ? 1 : -1;
  // "Creasable" = lying in the very plane the crease runs through (all layers of a flat
  // stack share it). Parallel paper at another height is NOT: one rigid crease cannot run
  // through two separated sheets.
  const refOffset = dot(Nf, polyCentroid(ref.pts));
  const isFamily = (f) => Math.abs(dot(polyNormal(f.pts), Nf)) > 0.999
    && Math.abs(dot(Nf, polyCentroid(f.pts)) - refOffset) < 2e-3;
  // Paper the crease would have to run through although it is not in the creased plane:
  // a standing/tilted face with real area on both sides cannot be folded rigidly here.
  const crossTilted = split.filter(i => !isFamily(faces[i]) && straddlesPlane(faces[i], p1, planeNormal));
  return {
    crossTilted,
    origin,
    axis: dL,
    rdir,
    planeN: Nf,
    up: upN,
    sign: sgn,
    isFamily,
    // Everything that moves turns rigidly about the one crease line
    hingeFor() {
      return { origin, axis: dL };
    },
  };
}

/**
 * Sheets folded up from either side lie back to back, and each counts its layers its own way. While a
 * fold turns a stack over, all of it counts like the creased sheet does: 1 for a sheet that does so
 * anyway, -1 for one that counts the other way, 0 for one that is not in the creased plane at all.
 */
function countLike(hinge) {
  const up = hinge?.up || Z_UP;
  return (f) => (!(hinge ? hinge.isFamily(f) : Math.abs(polyNormal(f.pts).z) > 0.999) ? 0 : dot(upOf(f), up) < 0 ? -1 : 1);
}

// ---------------------------------------------------------------------------
// Collision check for folds of non-flat paper: does any moving face pass through
// paper that stays put, during the swing or at the end?
// ---------------------------------------------------------------------------
/** A flat piece of paper as the collision checks see it; what takes some work is found when first asked for. */
function pieceOf(pts) {
  return { pts, box: boxOf(pts), n: null, at: 0, rims: null, shape: null, area: undefined };
}
function facing(piece) {
  if (!piece.n) {
    piece.n = polyNormal(piece.pts);
    piece.at = dot(piece.n, piece.pts[0]);
  }
  return piece.n;
}

/** The rims of a piece: a corner and the direction into the piece for each, six numbers in a row. */
function rimsOf(piece) {
  const { pts } = piece, n = facing(piece), c = polyCentroid(pts), rims = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], m = cross(n, sub(pts[(i + 1) % pts.length], a));
    const L = Math.hypot(m.x, m.y, m.z);
    if (L < 1e-7) continue;
    const { x, y, z } = scale(m, (dot(sub(c, a), m) < 0 ? -1 : 1) / L);
    rims.push(a.x, a.y, a.z, x, y, z);
  }
  return rims;
}

let runFrom = 0, runTo = 0;
/** Does the line o + t·d run inside a convex piece, `inset` away from its rim? It does from `runFrom` to `runTo` then. */
function runsInside(o, d, piece, inset) {
  const rims = piece.rims ||= rimsOf(piece);
  let lo = -Infinity, hi = Infinity;
  for (let k = 0; k < rims.length; k += 6) {
    const mx = rims[k + 3], my = rims[k + 4], mz = rims[k + 5];
    const f = (o.x - rims[k]) * mx + (o.y - rims[k + 1]) * my + (o.z - rims[k + 2]) * mz - inset, g = d.x * mx + d.y * my + d.z * mz;
    if (Math.abs(g) < 1e-9) {
      if (f < 0) return false;
      continue;
    }
    if (g > 0) lo = Math.max(lo, -f / g);
    else hi = Math.min(hi, -f / g);
    if (lo >= hi) return false;
  }
  runFrom = lo;
  runTo = hi;
  return true;
}

/** Stretch [lo, hi] of the line o + t·d that runs inside a convex piece, `inset` away from its rim. */
const lineInsidePiece = (o, d, piece, inset) => (runsInside(o, d, piece, inset) ? [runFrom, runTo] : null);

function boxOf(pts) {
  const b = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  for (const p of pts) {
    if (p.x < b.x0) b.x0 = p.x; if (p.x > b.x1) b.x1 = p.x;
    if (p.y < b.y0) b.y0 = p.y; if (p.y > b.y1) b.y1 = p.y;
    const z = p.z || 0;
    if (z < b.z0) b.z0 = z; if (z > b.z1) b.z1 = z;
  }
  return b;
}
const boxesMeet = (a, b, e = 0) => !(a.x1 < b.x0 - e || b.x1 < a.x0 - e || a.y1 < b.y0 - e || b.y1 < a.y0 - e || a.z1 < b.z0 - e || b.z1 < a.z0 - e);
/** The box around several boxes. */
function boxAround(boxes) {
  const b = { ...boxes[0] };
  for (const q of boxes) {
    if (q.x0 < b.x0) b.x0 = q.x0; if (q.y0 < b.y0) b.y0 = q.y0; if (q.z0 < b.z0) b.z0 = q.z0;
    if (q.x1 > b.x1) b.x1 = q.x1; if (q.y1 > b.y1) b.y1 = q.y1; if (q.z1 > b.z1) b.z1 = q.z1;
  }
  return b;
}

/** Does piece A lie on one side of the plane of piece B? */
function besidePlane(A, B) {
  const n = facing(B);
  let over = false, under = false;
  for (const p of A.pts) {
    const h = p.x * n.x + p.y * n.y + p.z * n.z - B.at;
    if (h > 1e-6) over = true;
    else if (h < -1e-6) under = true;
    if (over && under) return false;
  }
  return true;
}

/**
 * Two sheets really run through each other when their planes cross along a stretch lying
 * well inside BOTH of them. Sheets touching along a hinge or an edge only meet at a rim.
 */
function piecesCross(A, B) {
  if (!boxesMeet(A.box, B.box, 1e-4)) return false;
  const nA = facing(A), nB = facing(B);
  if (Math.abs(dot(nA, nB)) > 0.9995) return false; // parallel sheets only stack
  if (besidePlane(A, B) || besidePlane(B, A)) return false;
  const o = planesLinePoint(nA, A.at, nB, B.at);
  if (!o) return false;
  const d = norm(cross(nA, nB));
  const ia = lineInsidePiece(o, d, A, 0.01);
  const ib = ia && lineInsidePiece(o, d, B, 0.01);
  return !!ib && Math.min(ia[1], ib[1]) - Math.max(ia[0], ib[0]) > 0.015;
}

/** Does any sheet of this state run through another one? */
export function paperPassesThroughItself(faces) {
  const pieces = faces.map(f => pieceOf(f.pts));
  return pieces.some((a, i) => pieces.some((b, j) => j > i && piecesCross(a, b)));
}

/** How far sheet A sticks out on both sides of sheet B, measured where the two cross. */
function reachThrough(A, B) {
  const n = polyNormal(B), c = polyCentroid(B);
  let part = { pts: A, uvs: A.map(() => ({ u: 0, v: 0 })) };
  for (let i = 0; i < B.length && part; i++) {
    const m = cross(n, sub(B[(i + 1) % B.length], B[i]));
    if (Math.hypot(m.x, m.y, m.z) < 1e-6) continue;
    const inside = dot(sub(c, B[i]), m) >= 0 ? norm(m) : scale(norm(m), -1);
    part = splitPolygonByPlane(part.pts, part.uvs, B[i], inside).pos;
  }
  if (!part) return 0;
  const d = part.pts.map(p => dot(sub(p, B[0]), n));
  return Math.min(Math.max(0, ...d), Math.max(0, ...d.map(x => -x)));
}

/** Like paperPassesThroughItself, but lets softly bent sheets touch: only a deep crossing counts. */
function paperCrossesDeeply(faces, limit = 0.03) {
  const pieces = faces.map(f => pieceOf(f.pts));
  return pieces.some((a, i) => pieces.some((b, j) => j > i && piecesCross(a, b)
    && Math.min(reachThrough(a.pts, b.pts), reachThrough(b.pts, a.pts)) > limit));
}

/**
 * How far does a sheet that lay under another one, in the flat model `flat`, come out above it in `faces`? Sheets that
 * part along a ridge they share do not cross there, and yet only one of them can be in front.
 */
export function comesOutOver(flat, faces) {
  const was = faces.map(f => flat[findHeldFace(flat, middleOfFace(f))]), known = new Map();
  const layOn = (a, b) => {
    const key = `${flat.indexOf(a)},${flat.indexOf(b)}`;
    if (!known.has(key)) known.set(key, b.layer - a.layer > 0.25 && sheetsOverlap(a.pts, b.pts));
    return known.get(key);
  };
  const lies = faces.map(({ pts }) => { const n = polyNormal(pts), c = polyCentroid(pts); return Math.abs(n.z) > 0.05 && ((p) => c.z - ((p.x - c.x) * n.x + (p.y - c.y) * n.y) / n.z); });
  let most = 0;
  faces.forEach((f, i) => faces.forEach((g, j) => {
    if (i === j || !was[i] || !was[j] || !lies[i] || !lies[j] || !layOn(was[i], was[j])) return;
    // (where the two are seen over one another)
    let part = { pts: f.pts.map(p => v3(p.x, p.y, 0)), uvs: f.pts.map(() => ({ u: 0, v: 0 })) };
    const way = Math.sign(polyNormal(g.pts).z);
    g.pts.forEach((a, k) => {
      const b = g.pts[(k + 1) % g.pts.length], n = v3((a.y - b.y) * way, (b.x - a.x) * way, 0);
      if (part && Math.hypot(n.x, n.y) > 1e-6) part = splitPolygonByPlane(part.pts, part.uvs, v3(a.x, a.y, 0), norm(n)).pos;
    });
    if (part && polyArea3D(part.pts) > 0.002) for (const p of part.pts) most = Math.max(most, lies[i](p) - lies[j](p));
  }));
  return most;
}

/** How far (squared) the point `s` along one edge is from the point `t` along another. */
function apartAlong({ a, d }, s, { a: b, d: e }, t) {
  const x = a.x + d.x * s - (b.x + e.x * t), y = a.y + d.y * s - (b.y + e.y * t), z = a.z + d.z * s - (b.z + e.z * t);
  return x * x + y * y + z * z;
}

/** The seams along which two sheets lie flat in one plane, folded over or side by side (`flat`: the pairs that lie side by side). */
function seamsLyingFlat(faces) {
  const pieces = faces.map(f => pieceOf(f.pts)), uvs = faces.map(f => f.uvs && uvBox(f));
  const meta = faces.map((f, i) => ({ n: facing(pieces[i]), c: polyCentroid(f.pts) }));
  // (asked for every pair of sheets and of edges, so the answer is worked out from a plain row of numbers)
  const lies = new Float64Array(6 * faces.length);
  meta.forEach(({ n, c }, i) => lies.set([n.x, n.y, n.z, c.x, c.y, c.z], 6 * i));
  const coplanar = (i, j) => {
    const a = 6 * i, b = 6 * j, x = lies[a], y = lies[a + 1], z = lies[a + 2];
    return Math.abs(x * lies[b] + y * lies[b + 1] + z * lies[b + 2]) > 0.9995
      && Math.abs(x * (lies[b + 3] - lies[a + 3]) + y * (lies[b + 4] - lies[a + 4]) + z * (lies[b + 5] - lies[a + 5])) < 4e-3;
  };
  const edges = [], flat = [];
  for (let i = 0; i < faces.length; i++) {
    for (let j = i + 1; j < faces.length; j++) {
      if (!uvBoxesMeet(uvs[i], uvs[j]) || !coplanar(i, j)) continue;
      forEachUVSeam(faces[i], faces[j], (e, t0, t1) => {
        const P = faces[i].pts[e], Q = faces[i].pts[(e + 1) % faces[i].pts.length];
        const a = lerp3(P, Q, t0), b = lerp3(P, Q, t1);
        const len = dist(a, b);
        if (len < 0.012) return;
        const d = scale(sub(b, a), 1 / len);
        const m = cross(meta[i].n, d);
        const si = Math.sign(dot(sub(meta[i].c, a), m));
        const sj = Math.sign(dot(sub(meta[j].c, a), m));
        edges.push({ i, j, a, d, m, n: meta[i].n, si, sj, len, box: boxOf([a, b]) });
        if (si !== sj) flat.push([i, j]);
      });
    }
  }
  return { edges, flat, pieces, coplanar };
}

/**
 * What flat-folded paper forbids, found once from where the sheets lie and checked against any
 * stacking order. Every shared edge is either a ridge (its two halves lie on one side of it) or
 * a flat seam (one sheet carrying on across the line):
 *  - no sheet may lie between the two sides of an edge while continuing past it,
 *  - two ridges on one line must nest instead of interleaving,
 *  - two flat seams on one line must not swap places when they cross it.
 */
function stackRules(faces) {
  const { edges, flat, pieces, coplanar } = seamsLyingFlat(faces);
  const through = [], nests = [], swaps = [];
  let narrow = false;
  for (const r of edges) {
    for (let k = 0; k < faces.length; k++) {
      if (k === r.i || k === r.j || !boxesMeet(r.box, pieces[k].box, 5e-3) || !coplanar(r.i, k)) continue;
      if (runsInside(r.a, r.d, pieces[k], 0.004) && Math.min(r.len, runTo) - Math.max(0, runFrom) > 0.008) through.push([k, r.i, r.j]);
    }
  }
  for (let u = 0; u < edges.length; u++) {
    for (let v = u + 1; v < edges.length; v++) {
      const r = edges[u], q = edges[v];
      if (r.i === q.i || r.i === q.j || r.j === q.i || r.j === q.j || !boxesMeet(r.box, q.box, 4e-3) || !coplanar(r.i, q.i)) continue;
      const t0 = (q.a.x - r.a.x) * r.d.x + (q.a.y - r.a.y) * r.d.y + (q.a.z - r.a.z) * r.d.z, t1 = t0 + q.len * dot(q.d, r.d);
      const from = Math.max(0, Math.min(t0, t1)), to = Math.min(r.len, Math.max(t0, t1));
      if (to - from < 0.012) continue;
      // On one line where they run side by side? (Further out, two long edges may drift apart.)
      const on = (t) => (t - t0) / (t1 - t0) * q.len;
      if (apartAlong(q, on(from), r, from) > 1e-5 || apartAlong(q, on(to), r, to) > 1e-5) continue;
      const away = Math.max(...[from, to].map(t => dist(add(q.a, scale(q.d, on(t))), add(r.a, scale(r.d, t)))));
      if (away > 3e-3) continue;
      const same = Math.sign(dot(q.m, r.m)), qi = q.si * same, qj = q.sj * same;
      // A sliver that ends between the two lines does not meet the paper beyond the other one
      const beyond = (k, side, { a, m }) => faces[k].pts.some(p => side * dot(sub(p, a), m) > 1e-4);
      if (away > 1e-4 && !(beyond(r.i, r.si * same, q) && beyond(r.j, r.sj * same, q) && beyond(q.i, qi, r) && beyond(q.j, qj, r))) {
        narrow = true;
        continue;
      }
      if (r.si === r.sj && qi === qj) {
        if (qi === r.si) nests.push([r.i, r.j, q.i, q.j]);
      } else if (r.si === r.sj) through.push([qi === r.si ? q.i : q.j, r.i, r.j]);
      else if (qi === qj) through.push([r.si === qi ? r.i : r.j, q.i, q.j]);
      else swaps.push(qi === r.si ? [r.i, r.j, q.i, q.j] : [r.i, r.j, q.j, q.i]);
    }
  }
  return { through, nests, swaps, flat, edges, pieces, coplanar, narrow };
}

/**
 * stackRules, and what ridges hardly apart ask of each other. The sliver of paper between two such
 * ridges is too narrow to count as a sheet there, and could hide that the sheets beyond it cross. So
 * every sheet is followed along a short cut across both ridges, from fold to fold, until it leaves
 * the cut: how it is joined there is what must be possible.
 */
export function closeStackRules(faces, rules = stackRules(faces)) {
  const { edges, pieces, coplanar } = rules, HALF = 0.025;
  const folds = edges.filter(r => r.si === r.sj && r.len > 0.05);
  const cuts = new Set();
  const cutAt = (r, X) => {
    // (in a rolled up sheet many ridges lie side by side, and meet the others at the same spots)
    const at = [X, r.m, r.n].flatMap(p => [p.x, p.y, p.z]).map(v => Math.round(v * 1e6)).join();
    if (cuts.has(at)) return;
    cuts.add(at);
    const sideOf = [0, 1], meet = [];
    for (const q of edges) {
      const turn = dot(cross(q.d, r.m), r.n);
      if (Math.abs(turn) < 1e-3 || !coplanar(r.i, q.i)) continue;
      const w = sub(X, q.a), s = -dot(cross(q.d, w), r.n) / turn, t = dot(add(w, scale(r.m, s)), q.d);
      if (Math.abs(s) <= HALF && t > -1e-6 && t < q.len + 1e-6) meet.push({ s, i: q.i, j: q.j });
    }
    const stretch = pieces.map((p, k) => {
      if (!coplanar(r.i, k) || !boxesMeet(boxOf([X]), p.box, HALF)) return null;
      const run = lineInsidePiece(X, r.m, p, 0);
      return run && Math.min(run[1], HALF) - Math.max(run[0], -HALF) > 1e-6 ? run : null;
    });
    const leaves = (k, side) => (side ? stretch[k][1] >= HALF : stretch[k][0] <= -HALF);
    const threads = [], done = new Set();
    for (let k = 0; k < faces.length; k++) for (const side of sideOf) {
      if (!stretch[k] || !leaves(k, side) || done.has(k * 2 + side)) continue;
      let at = k, from = side;
      for (let guard = 0; guard < 40; guard++) {
        const to = 1 - from;
        if (leaves(at, to)) {
          done.add(at * 2 + to);
          threads.push([[k, side], [at, to]]);
          break;
        }
        const s = stretch[at][to], next = meet.filter(q => Math.abs(q.s - s) < 1e-4 && (q.i === at || q.j === at)).map(q => (q.i === at ? q.j : q.i));
        // The rim of the paper, or a corner where it is not clear how it goes on
        if (new Set(next).size !== 1 || !stretch[next[0]]) break;
        at = next[0];
        from = Math.abs(stretch[at][0] - s) < 1e-4 ? 0 : 1;
      }
    }
    const back = threads.filter(([a, b]) => a[1] === b[1]);
    const across = threads.filter(([a, b]) => a[1] !== b[1]).map(([a, b]) => (a[1] ? [b[0], a[0]] : [a[0], b[0]]));
    back.forEach(([a, b], u) => {
      for (const go of across) if (go[a[1]] !== a[0] && go[a[1]] !== b[0]) rules.through.push([go[a[1]], a[0], b[0]]);
      for (const [c, d] of back.slice(u + 1)) if (c[1] === a[1]) rules.nests.push([a[0], b[0], c[0], d[0]]);
    });
    across.forEach((go, u) => { for (const on of across.slice(u + 1)) rules.swaps.push([go[0], go[1], on[0], on[1]]); });
  };
  for (let u = 0; u < folds.length; u++) {
    for (let v = u + 1; v < folds.length; v++) {
      const r = folds[u], q = folds[v], along = dot(q.d, r.d);
      if (Math.abs(along) < 0.9 || !boxesMeet(r.box, q.box, HALF) || !coplanar(r.i, q.i)) continue;
      const w = sub(q.a, r.a), t0 = dot(w, r.d), t1 = t0 + q.len * along;
      const from = Math.max(0, Math.min(t0, t1)), to = Math.min(r.len, Math.max(t0, t1));
      if (to - from < 0.05) continue;
      for (const k of [0.27, 0.5, 0.77]) {
        const t = from + (to - from) * k, gap = Math.abs(dot(add(w, scale(q.d, (t - t0) / along)), r.m));
        if (gap > 5e-4 && gap < HALF * 0.8) cutAt(r, add(r.a, scale(r.d, t)));
      }
    }
  }
  for (const kind of ['through', 'nests', 'swaps']) {
    const known = new Set();
    rules[kind] = rules[kind].filter((r) => {
      const rule = r.join();
      return !known.has(rule) && known.add(rule);
    });
  }
  return rules;
}

const LAYER_EPS = 1e-3;
const liesBetween = (L, [k, i, j]) => (L[k] > L[i] + LAYER_EPS && L[k] < L[j] - LAYER_EPS)
  || (L[k] > L[j] + LAYER_EPS && L[k] < L[i] - LAYER_EPS);
const interleaves = (L, [i, j, p, q]) => {
  const a = Math.min(L[i], L[j]), b = Math.max(L[i], L[j]), c = Math.min(L[p], L[q]), d = Math.max(L[p], L[q]);
  return (a + LAYER_EPS < c && c + LAYER_EPS < b && b + LAYER_EPS < d)
    || (c + LAYER_EPS < a && a + LAYER_EPS < d && d + LAYER_EPS < b);
};
const swapsSides = (L, [i, j, p, q]) => (L[i] - L[p] > LAYER_EPS && L[j] - L[q] < -LAYER_EPS)
  || (L[i] - L[p] < -LAYER_EPS && L[j] - L[q] > LAYER_EPS);

/** stackRules, with a closer look where slivers leave something open. */
function orderRules(faces) {
  const rules = stackRules(faces);
  return rules.narrow ? closeStackRules(faces, rules) : rules;
}

/** Is the stacking order impossible for real paper? */
export function stackOrderBroken(faces, rules = orderRules(faces)) {
  const backwards = countedBackwards(faces);
  const L = faces.map((f, i) => (backwards?.[i] ? -f.layer : f.layer));
  return rules.through.some(r => liesBetween(L, r))
    || rules.nests.some(r => interleaves(L, r))
    || rules.swaps.some(r => swapsSides(L, r));
}

/**
 * Find a place in the stack for the sheets a technique has just laid flat, so that no paper runs
 * through a ridge. `faces[i].layer` holds the wished-for height; sheets with `loose[i]` may move
 * away from it, the others keep their order. `above` lists [upper, lower] face pairs the
 * technique insists on. Returns the new heights, or null when real paper has no such order.
 */
function settleSheets(faces, loose, above = [], accept = null, rules = orderRules(faces)) {
  // One unfolded sheet moves as one unit
  const unit = faces.map((_, i) => i);
  const root = (i) => (unit[i] === i ? i : (unit[i] = root(unit[i])));
  for (const [i, j] of rules.flat) {
    if (loose[i] && loose[j] && Math.abs(faces[i].layer - faces[j].layer) < 1e-6) unit[root(i)] = root(j);
  }
  const units = new Map();
  faces.forEach((f, i) => {
    if (!loose[i]) return;
    const r = root(i);
    if (!units.has(r)) units.set(r, []);
    units.get(r).push(i);
  });
  const fixed = Array.from(new Set(faces.filter((_, i) => !loose[i]).map(f => f.layer))).sort((a, b) => a - b);
  const slots = fixed.map(v => ({ at: v, members: faces.map((_, i) => i).filter(i => !loose[i] && faces[i].layer === v), rests: true }));
  const checks = [];
  const note = (list, broken) => list.forEach(r => checks.push({ r, broken }));
  note(rules.through, liesBetween);
  note(rules.nests, interleaves);
  note(rules.swaps, swapsSides);
  note(above, (L, [hi, lo]) => L[hi] <= L[lo]);
  const waiting = [...units.values()].sort((a, b) => faces[a[0]].layer - faces[b[0]].layer)
    .map(members => ({ members, own: [], tied: new Set(), ties: 0, gaps: null, room: 0 }));
  const unitOf = faces.map(() => null);
  for (const u of waiting) for (const i of u.members) unitOf[i] = u;
  for (const check of checks) {
    const involved = [];
    for (const i of check.r) if (unitOf[i] && !involved.includes(unitOf[i])) involved.push(unitOf[i]);
    if (involved.length === 1) involved[0].own.push(check);
    else for (const u of involved) for (const v of involved) if (u !== v) u.tied.add(v);
  }
  // Which gaps of the resting stack can take each unit, seen on its own
  const at = faces.map((f, i) => (loose[i] ? 0 : fixed.indexOf(f.layer)));
  for (const u of waiting) {
    u.gaps = [];
    for (let k = 0; k <= fixed.length; k++) {
      for (const i of u.members) at[i] = k - 0.5;
      u.gaps.push(!u.own.some(({ r, broken }) => broken(at, r)));
    }
    u.room = u.gaps.filter(Boolean).length;
  }
  // Place the sheets with the least room and the most ties to those already placed first
  const order = [];
  while (waiting.length) {
    let best = 0;
    for (let q = 1; q < waiting.length; q++) {
      if (waiting[q].room - waiting[q].ties < waiting[best].room - waiting[best].ties) best = q;
    }
    const [next] = waiting.splice(best, 1);
    order.push(next);
    for (const v of next.tied) v.ties++;
  }
  const queue = order.map(u => u.members);
  // Each rule is checked as soon as the last sheet it mentions has been placed
  const turn = faces.map(() => -1);
  queue.forEach((members, q) => members.forEach(i => { turn[i] = q; }));
  const due = queue.map(() => []);
  for (const check of checks) {
    const q = Math.max(...check.r.map(i => turn[i]));
    if (q >= 0) due[q].push(check);
  }
  // Which faces is a unit joined to, and which ones does it cover (1, or -1; 0: not looked at yet)?
  const joins = queue.map(() => new Uint8Array(faces.length)), covers = queue.map(() => new Int8Array(faces.length));
  for (const [i, j] of rules.flat) {
    if (turn[i] >= 0) joins[turn[i]][j] = 1;
    if (turn[j] >= 0) joins[turn[j]][i] = 1;
  }
  const isCovering = (q, i) => (covers[q][i] ||= queue[q].some(j => sheetsOverlap(faces[i].pts, faces[j].pts)) ? 1 : -1) > 0;
  const rank = faces.map(() => 0);
  let stale = 0; // (from this slot on the ranks have to be written anew)
  const rankSheets = () => {
    for (; stale < slots.length; stale++) for (const i of slots[stale].members) rank[i] = stale;
  };
  let budget = 6000;
  // Returns true, or which of the earlier sheets are to blame: the search goes straight back to
  // the last of those instead of reshuffling sheets that have nothing to do with the problem
  const place = (q) => {
    const blame = new Uint8Array(queue.length);
    if (q === queue.length) return !accept || accept(rank) || blame.fill(1);
    const members = queue[q], wish = faces[members[0]].layer;
    const blameSheets = (list) => { for (const i of list) if (turn[i] >= 0) blame[turn[i]] = 1; };
    const tries = [];
    for (let k = 0, gap = 0; k <= slots.length; k++) {
      const lo = k > 0 ? slots[k - 1].at : -Infinity, hi = k < slots.length ? slots[k].at : Infinity;
      if (k > 0 && slots[k - 1].rests) gap++;
      if (order[q].gaps[gap]) tries.push({ k, off: wish < lo ? lo - wish + 0.01 : (wish > hi ? wish - hi + 0.01 : 0) });
      // Carrying on from a sheet that is already there keeps both at one height
      if (k < slots.length && slots[k].members.some(i => joins[q][i])) {
        const inWay = slots[k].members.filter(i => isCovering(q, i));
        if (!inWay.length) tries.push({ k, join: true, off: -1 });
        else blameSheets(inWay);
      }
    }
    tries.sort((a, b) => a.off - b.off);
    for (const { k, join } of tries) {
      if (budget-- <= 0) return blame.fill(0);
      if (join) slots[k].members.push(...members);
      else {
        const lo = k > 0 ? slots[k - 1].at : null, hi = k < slots.length ? slots[k].at : null;
        const at = lo === null && hi === null ? wish : (lo === null ? Math.min(wish, hi - 1) : (hi === null ? Math.max(wish, lo + 1)
          : (wish > lo + 1e-6 && wish < hi - 1e-6 ? wish : (lo + hi) / 2)));
        slots.splice(k, 0, { at, members: [...members] });
      }
      stale = Math.min(stale, k);
      rankSheets();
      const hit = due[q].find(({ r, broken }) => broken(rank, r));
      const rest = hit || place(q + 1);
      if (rest === true) return true;
      if (join) slots[k].members.length -= members.length;
      else slots.splice(k, 1);
      stale = Math.min(stale, k);
      if (hit) blameSheets(hit.r);
      else if (!rest[q]) return rest;
      else rest.forEach((b, i) => { if (b) blame[i] = 1; });
    }
    blame[q] = 0;
    return blame;
  };
  if (place(0) !== true) return null;
  // Evenly spaced heights, so that many sheets slid into one gap stay apart
  const isFixed = slots.map(s => s.members.some(i => !loose[i]));
  for (let k = 0; k < slots.length; k++) {
    if (isFixed[k]) continue;
    let end = k;
    while (end < slots.length && !isFixed[end]) end++;
    const lo = k > 0 ? slots[k - 1].at : null, hi = end < slots.length ? slots[end].at : null;
    const n = end - k;
    for (let q = 0; q < n; q++) {
      slots[k + q].at = lo === null ? (hi === null ? q - (n - 1) / 2 : hi - n + q)
        : (hi === null ? lo + 1 + q : lo + (hi - lo) * (q + 1) / (n + 1));
    }
    k = end - 1;
  }
  const out = faces.map(f => f.layer);
  for (const s of slots) for (const i of s.members) out[i] = s.at;
  return out;
}

export function isFlatPaper(faces) {
  return faces.every(f => Math.abs(polyNormal(f.pts).z) > 0.999 && f.pts.every(p => Math.abs(p.z || 0) < 1e-3));
}

/** Evaluate a fold at a few angles and report whether moving paper hits stationary paper. */
// Paper that is one piece in UV space must stay one piece in 3D: a moving face and a still
// face sharing a seam anywhere off the hinge line would be ripped apart by the fold.
function uvBox(f) {
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const q of f.uvs) { u0 = Math.min(u0, q.u); v0 = Math.min(v0, q.v); u1 = Math.max(u1, q.u); v1 = Math.max(v1, q.v); }
  return { u0, v0, u1, v1 };
}
const uvBoxesMeet = (a, b, e = 1e-3) => !!a && !!b && a.u0 <= b.u1 + e && b.u0 <= a.u1 + e && a.v0 <= b.v1 + e && b.v0 <= a.v1 + e;
function seamGap(fA, fB) {
  let worst = 0;
  const nA = fA.uvs.length, nB = fB.uvs.length;
  for (let i = 0; i < nA; i++) {
    const a1 = fA.uvs[i], a2 = fA.uvs[(i + 1) % nA];
    const dx = a2.u - a1.u, dy = a2.v - a1.v;
    const L = Math.hypot(dx, dy);
    if (L < 1e-5) continue;
    const nx = -dy / L, ny = dx / L;
    for (let j = 0; j < nB; j++) {
      const b1 = fB.uvs[j], b2 = fB.uvs[(j + 1) % nB];
      if (Math.abs((b1.u - a1.u) * nx + (b1.v - a1.v) * ny) > 1e-4) continue;
      if (Math.abs((b2.u - a1.u) * nx + (b2.v - a1.v) * ny) > 1e-4) continue;
      const t1 = ((b1.u - a1.u) * dx + (b1.v - a1.v) * dy) / (L * L);
      const t2 = ((b2.u - a1.u) * dx + (b2.v - a1.v) * dy) / (L * L);
      if (Math.abs(t2 - t1) < 1e-9) continue;
      const lo = Math.max(0, Math.min(t1, t2)), hi = Math.min(1, Math.max(t1, t2));
      if ((hi - lo) * L < 0.01) continue; // hairline slivers at a vertex don't count
      const PA = fA.pts[i], PA2 = fA.pts[(i + 1) % nA], PB = fB.pts[j], PB2 = fB.pts[(j + 1) % nB];
      for (const q of [lo, (lo + hi) / 2, hi]) {
        const qb = (q - t1) / (t2 - t1);
        const gx = PA.x + (PA2.x - PA.x) * q - (PB.x + (PB2.x - PB.x) * qb);
        const gy = PA.y + (PA2.y - PA.y) * q - (PB.y + (PB2.y - PB.y) * qb);
        const gz = PA.z + (PA2.z - PA.z) * q - (PB.z + (PB2.z - PB.z) * qb);
        worst = Math.max(worst, Math.hypot(gx, gy, gz));
      }
    }
  }
  return worst;
}
/** The bare sheets { pts, uvs, moving } with a fold carried out this far (0..1), however it is animated. */
const poseOf = (evaluate, progress) => (evaluate.pose ? evaluate.pose(progress) : evaluate(progress, { progress, bend: false }).faces);

function foldTears(evaluate) {
  for (const prog of [0.5, 1]) {
    const faces = poseOf(evaluate, prog);
    const sheets = faces.filter(f => f.uvs).map(f => ({ f, b: uvBox(f) }));
    for (let i = 0; i < sheets.length; i++) {
      const m = sheets[i];
      for (let j = i + 1; j < sheets.length; j++) {
        const st = sheets[j];
        if (!m.f.moving && !st.f.moving) continue;
        if (m.b.u0 > st.b.u1 + 1e-4 || st.b.u0 > m.b.u1 + 1e-4 || m.b.v0 > st.b.v1 + 1e-4 || st.b.v0 > m.b.v1 + 1e-4) continue;
        if (seamGap(m.f, st.f) > 5e-3) return true;
      }
    }
  }
  return false;
}

/**
 * Does a sheet lie across the foot of a flap, on the side to which that flap stands up? The flap
 * would have to come out through it, although the two only meet where the flap begins.
 */
export function coversStandingFlap(faces) {
  const pieces = faces.map(f => pieceOf(f.pts)), uvs = faces.map(f => f.uvs && uvBox(f));
  const n = pieces.map(facing), c = faces.map(f => polyCentroid(f.pts));
  let covered = false;
  for (let i = 0; i < faces.length && !covered; i++) {
    for (let j = 0; j < faces.length && !covered; j++) {
      if (i === j || !uvBoxesMeet(uvs[i], uvs[j]) || Math.abs(dot(n[i], n[j])) > 0.9995) continue;
      forEachUVSeam(faces[i], faces[j], (e, t0, t1) => {
        const P = faces[i].pts[e], Q = faces[i].pts[(e + 1) % faces[i].pts.length];
        const a = lerp3(P, Q, t0), b = lerp3(P, Q, t1), len = dist(a, b);
        const rise = dot(sub(c[j], a), upOf(faces[i]));
        if (covered || len < 0.012 || Math.abs(rise) < 1e-4) return;
        const d = scale(sub(b, a), 1 / len);
        covered = faces.some((f, k) => {
          if (k === i || k === j || (f.layer - faces[i].layer) * Math.sign(rise) < 1e-3) return false;
          if (Math.abs(dot(n[i], n[k])) < 0.9995 || Math.abs(dot(n[i], sub(c[k], a))) > 4e-3 || dot(upOf(f), upOf(faces[i])) < 0.9) return false;
          const run = lineInsidePiece(a, d, pieces[k], 0.01);
          return !!run && Math.min(len, run[1]) - Math.max(0, run[0]) > 0.015;
        });
      });
    }
  }
  return covered;
}

// Coarse angles first: most collisions show up at once, the in-between ones need the fine steps
const SWING_STEPS = 64;
const SWING_SAMPLES = [SWING_STEPS];
for (let n = 2; n <= SWING_STEPS; n *= 2) for (let k = 1; k < n; k += 2) SWING_SAMPLES.push(k * SWING_STEPS / n);

/** `meet`: flaps that swing at once must not get into each other's way either. */
function foldCollides(evaluate, { meet = false } = {}) {
  // Sheets that lie still are the same piece of paper at every angle
  const swing = [], lying = new Map();
  const lay = (pts) => lying.get(pts) || lying.set(pts, pieceOf(pts)).get(pts);
  const at = (k) => swing[k] || (swing[k] = poseOf(evaluate, k / SWING_STEPS)
    .map(f => ({ moving: !!f.moving, piece: f.moving ? pieceOf(f.pts) : lay(f.pts), flap: f.subFoldIdx, axle: f.axle })));
  // Sheets that already ran through each other before this fold are not its fault
  const crossedBefore = (m, st) => {
    const a = at(0)[m], b = at(0)[st];
    return !!(a && b && piecesCross(a.piece, b.piece));
  };
  for (const k of SWING_SAMPLES) {
    const sheets = at(k), ofKind = (moving) => sheets.map((_, i) => i).filter(i => sheets[i].moving === moving);
    const near = (list, others) => {
      const around = others.length && boxAround(others.map(i => sheets[i].piece.box));
      return list.filter(i => around && boxesMeet(sheets[i].piece.box, around, 1e-4));
    };
    const moving = near(ofKind(true), ofKind(false)), still = near(ofKind(false), moving);
    for (const m of moving) {
      for (const st of still) {
        if (piecesCross(sheets[m].piece, sheets[st].piece) && !crossedBefore(m, st)) return true;
      }
    }
    // Sheets of one flap that turn about lines at different heights can also get into each other's way
    const swung = ofKind(true).filter(i => sheets[i].axle !== undefined);
    for (const m of swung) {
      for (const q of swung) {
        if (q > m && sheets[q].axle !== sheets[m].axle && sheets[q].flap === sheets[m].flap
          && boxesMeet(sheets[m].piece.box, sheets[q].piece.box) && piecesCross(sheets[m].piece, sheets[q].piece) && !crossedBefore(m, q)) return true;
      }
    }
    if (meet) {
      const all = ofKind(true), isInWay = (m, q) => sheets[q].flap !== sheets[m].flap && boxesMeet(sheets[m].piece.box, sheets[q].piece.box) && piecesCross(sheets[m].piece, sheets[q].piece);
      if (all.some((m, i) => all.some((q, j) => j > i && isInWay(m, q) && !crossedBefore(m, q)))) return true;
    }
  }
  // A corner can clip a standing flap between two of those angles. The steps are small enough to
  // go straight from one to the next, so only sheets that come close need another look.
  const end = at(SWING_STEPS);
  // Which side of a standing sheet is one that leans on it? Only their layers tell
  let first = null;
  const leansOn = (m, i, n) => {
    if (Math.abs(n.z) > 0.999) return 0;
    first ||= evaluate(0, { progress: 0, bend: false }).faces;
    if (first.length !== end.length || !sheetsOverlap(first[m].pts, first[i].pts)) return 0;
    const height = (f) => f.layer * Math.sign(dot(upOf(f), n));
    return Math.sign(height(first[m]) - height(first[i]));
  };
  // (a wall that gives way for a moment is not where it stands in the end)
  const rests = end.map(() => []);
  const isAtRest = (i, k) => (rests[i][k] ??= at(k)[i].piece === end[i].piece || at(k)[i].piece.pts.every((p, v) => dist(p, end[i].piece.pts[v]) < 1e-6));
  for (let m = 0; m < end.length; m++) {
    if (!end[m].moving) continue;
    const path = Array.from({ length: SWING_STEPS + 1 }, (_, k) => at(k)[m]?.piece);
    if (path.some(q => !q || q.pts.length !== path[0].pts.length)) continue; // reshaped on the way: nothing to go between
    const around = boxAround(path.map(q => q.box));
    const between = path.slice(1).map((q, k) => boxAround([path[k].box, q.box]));
    for (let i = 0; i < end.length; i++) {
      const st = end[i].piece;
      if (end[i].moving || !boxesMeet(around, st.box)) continue;
      const n = facing(st), heights = [];
      const heightsAt = (k) => {
        if (heights[k]) return heights[k];
        let lo = Infinity, hi = -Infinity;
        for (const p of path[k].pts) { const h = dot(n, p) - st.at; if (h < lo) lo = h; if (h > hi) hi = h; }
        return (heights[k] = [lo, hi]);
      };
      let known = false, side = 0; // (the side of this sheet the moving one is on: 1, -1, or 2 for both)
      const sideOf = ([lo, hi]) => (hi > 2e-3 ? (lo < -2e-3 ? 2 : 1) : lo < -2e-3 ? -1 : 0);
      for (let k = 0; k < SWING_STEPS && !known; k++) {
        if (!boxesMeet(between[k], st.box) || !isAtRest(i, k) || !isAtRest(i, k + 1)) { side = 0; continue; }
        const a = heightsAt(k), b = heightsAt(k + 1), was = sideOf(a), now = sideOf(b);
        side = was || (k ? side : sideOf(heightsAt(SWING_STEPS)) && leansOn(m, i, n));
        // Joined along one line the two never cross. For a moment they lie flat on each other, and there it ends
        if (now && side + now === 0) {
          const ha = Math.max(a[1], -a[0]), hb = Math.max(b[1], -b[0]);
          const flat = was ? path[k].pts.map((p, v) => lerp3(p, path[k + 1].pts[v], ha / (ha + hb))) : path[k].pts;
          if (sheetsOverlap(flat, st.pts)) return true;
        }
        if (Math.min(a[0], b[0]) > -2e-3 || Math.max(a[1], b[1]) < 2e-3) continue;
        for (const q of [0.5, 0.25, 0.75]) {
          if (!piecesCross(pieceOf(path[k].pts.map((p, v) => lerp3(p, path[k + 1].pts[v], q))), st)) continue;
          known = crossedBefore(m, i);
          if (known) break;
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Round off a technique (pleat, reverse, squash, petal ...): slide its sheets into the stack where
 * real paper would lie, build the end state, and say why when real paper could not get there.
 *
 * `move(t, opts)` returns { faces, guides, landed } — `landed` once the sheets lie in the stack (a piece of a sheet
 * that is not there at the end says which one it goes with: `seat`, its place in the list).
 * `plans` are the ways to stack them, best first: { layers?, above?, accept? } as in settleSheets;
 * one with `onlyWay` counts only if none of those after it is possible.
 */
function finishTechnique(baseState, move, addedCreases, { plans = [{}], settle = true, reason = 'collide', checkSwing = true } = {}) {
  let landing = null, chosen = plans[0];
  const newCreases = () => (typeof addedCreases === 'function' ? addedCreases(chosen) : addedCreases);
  let creases = null;
  const evaluate = (t, opts) => {
    const r = move(t, opts);
    if (r.landed) {
      const at = landing || chosen.layers;
      if (at) r.faces.forEach((f, i) => { if (f.moving) f.layer = at[f.seat ?? i]; });
    }
    return { faces: r.faces, creases, guides: r.guides };
  };
  const end = move(1, { progress: 1, bend: false });
  const torn = foldTears(evaluate);
  const rules = closeStackRules(end.faces);
  let stacked = !settle;
  const settled = (plan) => {
    const wished = end.faces.map((f, i) => (plan.layers ? { ...f, layer: plan.layers[i] } : f));
    return settleSheets(wished, wished.map(f => !!f.moving), plan.above, plan.accept, rules);
  };
  for (const [k, plan] of settle && !torn ? plans.entries() : []) {
    const found = settled(plan);
    if (!found) continue;
    if (plan.onlyWay && plans.slice(k + 1).some(settled)) break;
    landing = found;
    chosen = plan;
    stacked = true;
    break;
  }
  creases = [...baseState.creases, ...newCreases()];
  const last = evaluate(1, { progress: 1, bend: false });
  const endState = {
    faces: last.faces.map(f => ({
      pts: f.pts.map(p => ({ x: p.x, y: p.y, z: Math.abs(p.z || 0) < 1e-4 ? 0 : p.z })),
      uvs: f.uvs.map(u => ({ ...u })),
      layer: f.layer,
      ...(f.up ? { up: f.up } : {}),
    })),
    creases,
    width: baseState.width,
    height: baseState.height,
    rotationDeg: baseState.rotationDeg,
  };
  compactLayers(endState.faces);

  let blocked = '';
  if (torn) blocked = 'tear';
  else if ((!stacked || stackOrderBroken(endState.faces, rules)) && !stackOrderBroken(baseState.faces, closeStackRules(baseState.faces))) blocked = reason;
  else if (!isFlatPaper(baseState.faces) && foldCollides(evaluate)) blocked = 'collide';
  else if ((checkSwing ? [1, 0.5, 0.15, 0.3, 0.7, 0.88] : [1]).some(p => paperPassesThroughItself(evaluate(p, { progress: p, bend: false }).faces))
    && !paperPassesThroughItself(baseState.faces)) blocked = 'collide';
  else if (!isFlatPaper(endState.faces) && coversStandingFlap(endState.faces) && !coversStandingFlap(baseState.faces)) blocked = 'collide';
  return { evaluate, endState, physicsNote: '', blocked };
}

/**
 * The tip of a flap (`moveFaces`, on the side `beyond` of the crease) goes into a pocket that opens there: in front of
 * its flap (`way` 1), or behind it (-1), over the rim of the pocket the flap lies on. It goes in as a hand tucks it in:
 * the end bends over and slips in first, so that no paper has to pass through another.
 */
function slipIntoPocket(baseState, { p1, p2, axis, beyond, stayFaces: around, moveFaces, addedCreases, way, progressOf }) {
  const far = (p) => dot(sub(p, p1), beyond), most = Math.max(...moveFaces.flatMap(f => f.pts.map(far)));
  const guides = [{ p1, p2, type: way > 0 ? 'valley' : 'mountain' }], n = around.length;
  const cut = (f, at) => splitPolygonByPlane(f.pts, f.uvs, add(p1, scale(beyond, at)), beyond);
  // Paper other than its own flap that the tip gets under. The nearest such sheet is tried first
  const ends = moveFaces.map(f => f.pts.map(p => sub(p, scale(beyond, 2 * far(p)))));
  const meets = ends.map(pts => around.map((_, k) => k).filter(k => !around[k].isOwn && sheetsOverlap(around[k].pts, pts)));
  const own = around.filter(f => f.isOwn).map(f => f.layer), rim = way > 0 ? Math.max(...own) : Math.min(...own);
  // (one that lies beside its own flap, on one level with it, is lifted over the tip)
  const sheet = flatSheets(around), ownSheets = new Set(sheet.filter((_, k) => around[k].isOwn));
  const beside = new Set(meets.flat().filter(k => Math.abs(around[k].layer - rim) < 0.25 && !ownSheets.has(sheet[k])).map(k => sheet[k]));
  const stayFaces = around.map((f, k) => (beside.has(sheet[k]) ? { ...f, layer: f.layer + way * 0.4 } : f));
  const next = meets.flat().map(k => stayFaces[k].layer).filter(l => (l - rim) * way > 0).sort((a, b) => (a - b) * way)[0];
  const bed = next === undefined ? rim + way * 0.5 : way > 0 ? (rim + next) / 2 : next - 0.5;

  const move = (t, opts) => {
    const e = progressOf(t, opts), at = most * (1 - e), lean = opts?.bend === false ? 0 : Math.sin(Math.PI * e) * 0.75;
    const along = add(scale(beyond, Math.cos(lean)), scale(Z_UP, Math.sin(lean))), up = add(scale(beyond, -Math.sin(lean)), scale(Z_UP, Math.cos(lean)));
    const lift = (part) => part.pts.map((p) => { const d = far(p); return d > 0 ? add(sub(p, scale(beyond, d)), scale(along, d)) : p; });
    const faces = stayFaces.map(({ pts, uvs, layer, up: u }) => ({ pts, uvs, layer, up: u })), last = [];
    moveFaces.forEach((f, m) => {
      const { pos, neg } = e <= 0 ? { pos: null, neg: f } : e >= 1 ? { pos: f, neg: null } : cut(f, at);
      if (neg) last.push({ pts: lift(neg), uvs: neg.uvs, layer: f.layer, up: lean ? up : upOf(f) });
      if (!pos) return;
      const over = { ...pos, pts: pos.pts.map(p => sub(p, scale(beyond, 2 * (far(p) - at)))) };
      const { pos: out, neg: inside } = e >= 1 ? { pos: null, neg: over } : cut(over, 0);
      if (inside) faces.push({ pts: inside.pts, uvs: inside.uvs, layer: bed, up: upOf(f), moving: true, seat: n + m });
      if (out) last.push({ pts: lift(out), uvs: out.uvs, layer: bed, up: lean ? up : upOf(f), moving: true, seat: n + m });
    });
    return { faces: [...faces, ...last], guides, landed: true };
  };
  const seams = moveFaces.map(f => stayFaces.map((_, k) => k).filter(k => stayFaces[k].isOwn && facesShareUVSeam(stayFaces[k], f)));
  // In the pocket: between two sheets that are not its own, or between its own flap and the cover in front of that. (What was
  // folded down along with the end, beside it, only has to turn the same way.)
  const accept = (rank) => moveFaces.every((f, m) => {
    const mine = rank[n + m];
    return seams[m].every(k => (mine - rank[k]) * way > 0)
      && (Math.max(...f.pts.map(far)) < most - 1e-3 || (meets[m].some(k => rank[k] > mine) && (way > 0 || meets[m].some(k => rank[k] < mine))));
  });
  const done = finishTechnique(baseState, move, addedCreases, { plans: [{ accept }], reason: 'noPocket' });
  // It has to get there, too: on its way in it must not catch on the sides of the pocket
  if (!done.blocked && [0.3, 0.5, 0.7, 0.85].some((e) => { const { faces } = done.evaluate(e, { progress: e, bend: false }); return stackOrderBroken(faces) && !stackOrderBroken(baseState.faces); })) done.blocked = 'noPocket';
  return done;
}

/** Do sheets of a flat model that is pulled or blown open change places on the way? */
const turnsOver = (flat, evaluate) => isFlatPaper(flat) && [0.5, 1].some(p => comesOutOver(flat, evaluate(p, { progress: p, bend: false }).faces) > 0.03);

/** Rigid motion about O that carries the directions (a0, b0) onto (a1, b1). */
function turnFrame(O, a0, b0, a1, b1) {
  const basis = (a, b) => {
    const u = norm(a), w = norm(cross(a, b));
    return [u, cross(w, u), w];
  };
  const F = basis(a0, b0), G = basis(a1, b1);
  const turn = (d) => add(add(scale(G[0], dot(d, F[0])), scale(G[1], dot(d, F[1]))), scale(G[2], dot(d, F[2])));
  return { point: (p) => add(O, turn(sub(p, O))), turn };
}

/** Which faces are one unfolded sheet: joined along seams that are still flat. */
function flatSheets(faces) {
  const facts = factsOf(faces);
  if (!facts.sheets) {
    const id = faces.map((_, i) => i);
    const root = (i) => (id[i] === i ? i : (id[i] = root(id[i])));
    for (const [i, j] of seamsLyingFlat(faces).flat) id[root(i)] = root(j);
    facts.sheets = faces.map((_, i) => root(i));
  }
  return facts.sheets;
}

/**
 * The corners of a flat sheet made up of these faces (not where a crease in it merely ends, nor those of
 * a hole or a notch), as { p, uv }. With `key` 'uvs' it is the unfolded paper that is looked at: its own corners are found.
 */
function cornersOfSheet(parts, key = 'pts') {
  const spots = [], apart = (a, b) => (key === 'uvs' ? Math.hypot(a.u - b.u, a.v - b.v) : dist(a, b));
  for (const f of parts) {
    const at = key === 'uvs' ? f.uvs.map(q => v3(q.u, q.v, 0)) : f.pts, n = at.length;
    at.forEach((p, k) => {
      const [a, b] = [at[(k + n - 1) % n], at[(k + 1) % n]].map(q => norm(sub(q, p)));
      const angle = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))), known = spots.find(q => apart(q[key === 'uvs' ? 'uv' : 'p'], f[key][k]) < 2e-3);
      if (known) known.angle += angle; else spots.push({ p: f.pts[k], uv: f.uvs[k], angle });
    });
  }
  // (only scissors leave corners that are not on the outline around all of it)
  const outline = convexOutline(spots.map(spot => ({ x: spot.uv.u, y: spot.uv.v, spot })), 1e-7).map(({ spot }) => spot);
  return spots.filter((spot) => Math.abs(spot.angle - Math.PI) > 0.02 && spot.angle < 2 * Math.PI - 0.02 && outline.includes(spot));
}

const bare = new WeakMap();

/** The corners of a piece of paper, without those lying straight between their neighbours, where only a cut of the next sheet ends: { pts, uvs }. */
function trueCorners(face) {
  if (!bare.has(face)) {
    const { pts, uvs } = face, n = pts.length, bends = pts.map((p, k) => {
      const a = sub(p, pts[(k + n - 1) % n]), b = sub(pts[(k + 1) % n], p);
      return dot(a, b) < (1 - 1e-7) * Math.sqrt(dot(a, a) * dot(b, b));
    });
    bare.set(face, bends.every(Boolean) ? face : { pts: pts.filter((_, k) => bends[k]), uvs: uvs.filter((_, k) => bends[k]) });
  }
  return bare.get(face);
}

/** What carries the paper of face `f` onto that of `g`, which has the same outline and lies on it, or null. */
function paperOnto(...both) {
  const [f, g] = both.map(trueCorners);
  if (f.pts.length !== g.pts.length) return null;
  const nearest = (p) => g.pts.reduce((best, q, k) => (dist(p, q) < (best < 0 ? 2e-3 : dist(p, g.pts[best])) ? k : best), -1), on = f.pts.map(nearest), n = on.length;
  if (on.includes(-1) || new Set(on).size < n) return null;
  const turn = (q, [a, b, c]) => (q[b].u - q[a].u) * (q[c].v - q[a].v) - (q[c].u - q[a].u) * (q[b].v - q[a].v);
  let best = null;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) {
    const area = turn(f.uvs, [a, b, c]);
    if (!best || Math.abs(area) > Math.abs(best.area)) best = { area, k: [a, b, c] };
  }
  const [a, b, c] = best.k.map(k => f.uvs[k]), [A, B, C] = best.k.map(k => g.uvs[on[k]]);
  // Face to face or back to back, never one after the other
  if (Math.abs(best.area) < 1e-6 || turn([A, B, C], [0, 1, 2]) * best.area > 0) return null;
  return ({ u, v }) => {
    const s = turn([a, { u, v }, c], [0, 1, 2]) / best.area, t = turn([a, b, { u, v }], [0, 1, 2]) / best.area;
    return { u: A.u + s * (B.u - A.u) + t * (C.u - A.u), v: A.v + s * (B.v - A.v) + t * (C.v - A.v) };
  };
}

const pliesKnown = new WeakMap();

/**
 * Paper folded double before the rest was made of it lies ply on ply, and the hand takes both as one. Returns
 * the paper with one of them only, that of face `held`: { state, twinOf, image }, `twinOf` the face left out
 * for each one kept, `image` from its paper to that one's. The most likely one comes first.
 */
function singlePlies(whole, held) {
  const { faces } = whole;
  if (held < 0) return [];
  if (!pliesKnown.has(faces)) pliesKnown.set(faces, new Map());
  const known = pliesKnown.get(faces);
  if (known.has(held)) return known.get(held);
  const isSame = (p, q) => Math.hypot(p.u - q.u, p.v - q.v) < 2e-3, found = [], outlines = faces.map(trueCorners);
  faces.forEach((mate, m) => {
    const image = m === held ? null : paperOnto(faces[held], mate);
    if (!image || found.some(o => o.twinOf.get(faces[held]) === mate)) return;
    const to = outlines.map((f, i) => {
      const uvs = f.uvs.map(image);
      return outlines.findIndex((g, j) => j !== i && g.uvs.length === uvs.length && uvs.every((q, k) => g.uvs.some((r, l) => isSame(q, r) && dist(f.pts[k], g.pts[l]) < 2e-3)));
    });
    // (of a sheet in pieces all lie on those of one and the same other sheet)
    const mates = matesOf(faces), isTwin = (i) => to[i] >= 0 && to[to[i]] === i;
    const twin = (i) => (isTwin(i) && (!mates || (mates[i].length === mates[to[i]].length && mates[i].every(j => isTwin(j) && mates[to[i]].includes(to[j])))) ? to[i] : -1);
    if (twin(held) !== m) return;
    const keeps = new Map([[held, true], [m, false]]);
    for (const queue = [held]; queue.length;) {
      for (const j of jointsOf(faces)[queue.shift()].keys()) {
        if (keeps.has(j)) continue;
        keeps.set(j, true);
        if (twin(j) >= 0) keeps.set(twin(j), false);
        queue.push(j);
      }
    }
    const kept = faces.map((_, i) => i).filter(i => keeps.get(i) !== false), double = kept.filter(i => twin(i) >= 0);
    found.push({ state: { ...whole, faces: kept.map(i => faces[i]) }, whole, image, twinOf: new Map(double.map(i => [faces[i], faces[twin(i)]])), sheets: onePerSheet(faces, double).length });
  });
  found.sort((a, b) => b.sheets - a.sheets);
  known.set(held, found);
  return found;
}

/** The other ply of each of these sheets, where the paper lies double: indices of faces, [] if one of them lies alone. */
export function otherPlies(state, held) {
  const ply = held.length ? singlePlies(state, held[0])[0] : null, mates = held.map(i => ply?.twinOf.get(state.faces[i]));
  return mates.every(Boolean) ? mates.map(g => state.faces.indexOf(g)) : [];
}

/** Split a face along a line through O; `ahead` is the part on the side `n` points to. */
function cutAlong(f, O, n) {
  const { pos, neg } = cutSheet(f, O, n);
  const keep = (part) => (part && polyArea3D(part.pts) >= 1e-5 ? { ...part, layer: f.layer, up: f.up } : null);
  return { ahead: keep(pos), behind: keep(neg), crease: extractCreaseSegmentUV(pos, neg, O, n) };
}

/**
 * SQUASH FOLD of a flap whose top sheet T is joined to the sheet U below it along a ridge.
 * The line L leaves the ridge at O. U folds over L and takes the ridge along; T opens like a
 * pocket: it swings about a fixed line h and creases once more at c, so that the ridge spreads
 * out flat. With b = angle(L, ridge), c lies exactly b away from h; that is what lets the four
 * creases around O close at every moment, so nothing stretches or tears on the way.
 * With `onHinge`, T folds over L itself and the ridge comes to lie on L, open to both sides (the roof
 * of a house): U then folds half way between them.
 */
function openSquash(baseState, { p1, axis, inward, lift, angleDeg, seed, progressOf, guides, among = null, onHinge = false }) {
  const faces = baseState.faces;
  if (!isFlatPaper(faces)) return null;
  const sheet = flatSheets(faces);
  const reach = faces.map(f => Math.max(...f.pts.map(p => dot(sub(p, p1), inward))));
  const isAhead = (i) => reach[i] > 0.03 && (!among || among.has(i));
  // The top sheet under the finger, or the topmost one of the whole flap
  const byHeight = faces.map((_, i) => i).filter(isAhead).sort((a, b) => (faces[b].layer - faces[a].layer) * lift);
  const under = seed ? byHeight.filter(i => pointDistToPolySeed(seed, faces[i].pts) < 0.03) : [];
  const topFace = under.length ? under[0] : byHeight[0];
  if (topFace === undefined) return null;
  const inT = (i) => sheet[i] === sheet[topFace];

  // Ridges of T that run across L (or start on it) into the tapped side
  const ridges = new Map();
  faces.forEach((f, i) => {
    if (!inT(i)) return;
    faces.forEach((g, j) => {
      if (sheet[j] === sheet[i]) return;
      forEachUVSeam(f, g, (e, t0, t1) => {
        const P = f.pts[e], Q = f.pts[(e + 1) % f.pts.length];
        const { a, b } = wholeRidge(faces, i, j, { a: lerp3(P, Q, t0), b: lerp3(P, Q, t1) });
        const da = dot(sub(a, p1), inward), db = dot(sub(b, p1), inward);
        if (Math.max(da, db) < 0.03 || Math.min(da, db) > 0.03 || Math.abs(da - db) < 0.02) return;
        const [far, near, dn, df] = da > db ? [a, b, db, da] : [b, a, da, db];
        const O = dn > -0.03 ? near : lerp3(near, far, -dn / (df - dn));
        const key = `${sheet[j]}|${Math.round(O.x * 100)}|${Math.round(O.y * 100)}`;
        if (!ridges.has(key)) ridges.set(key, { O, R: norm(sub(far, O)), under: sheet[j], c: polyCentroid(f.pts) });
      });
    });
  });

  const N = v3(0, 0, lift);
  const maxL = Math.max(...faces.map(f => f.layer * lift));
  let fallback = null;
  for (const { O, R, under: underId, c: insideT } of ridges.values()) {
    // Measure angles from the ridge towards T
    const sweep = dot(cross(R, sub(insideT, O)), Z_UP) >= 0 ? 1 : -1;
    const at = (ang) => rotateAroundAxis(R, ORIGIN, Z_UP, sweep * ang);
    const angleOf = (d) => {
      const a = Math.atan2(dot(cross(R, d), Z_UP) * sweep, dot(R, d));
      return a < -1e-3 ? a + Math.PI * 2 : a;
    };
    let l = angleOf(axis) < Math.PI ? axis : scale(axis, -1), b = angleOf(l);
    let room = 0;
    faces.forEach((f, i) => {
      if (!inT(i)) return;
      f.pts.forEach((p, k) => {
        const q = f.pts[(k + 1) % f.pts.length];
        const pq = sub(q, p), len = Math.hypot(pq.x, pq.y);
        if (len < 1e-4) return;
        const s = dot(sub(O, p), pq) / (len * len);
        if (s < -5e-3 / len || s > 1 + 5e-3 / len || dist(O, add(p, scale(pq, s))) > 5e-3) return;
        if (len * (1 - s) > 0.02) room = Math.max(room, angleOf(pq));
        if (len * s > 0.02) room = Math.max(room, angleOf(scale(pq, -1)));
      });
    });
    room = Math.min(Math.PI, room);
    if (b < 0.09 || room - b < 0.09) continue;
    const opens = onHinge ? [b] : [2 * b, room < Math.PI - 0.02 ? room : 0, b + (room - b) * 0.75, b + (room - b) * 0.5]
      .filter(A => A > b + 0.05 && A < Math.PI - 0.2 && A < room + 1e-3)
      .map(A => (Math.abs(A - room) < 0.02 ? room : A));
    if (onHinge) l = at(b /= 2);
    for (const A of opens) {
      const h = at(A), c0 = at(A - b);
      const pieces = [], creases = [], above = [];
      const outOf = (n, toward) => (dot(n, toward) >= 0 ? n : scale(n, -1));
      const nh = outOf(cross(Z_UP, h), R), nc = outOf(cross(Z_UP, c0), R), nl = outOf(cross(Z_UP, l), R);
      const put = (part, f, role) => {
        if (!part) return -1;
        pieces.push({ ...part, layer: f.layer, up: upOf(f), role });
        return pieces.length - 1;
      };
      const over = (hi, lo) => { if (hi >= 0 && lo >= 0) above.push(lift > 0 ? [hi, lo] : [lo, hi]); };
      const mark = (seg, type) => { if (seg) creases.push({ ...seg, type }); };
      const valley = lift > 0 ? 'valley' : 'mountain', mountain = lift > 0 ? 'mountain' : 'valley';
      faces.forEach((f, i) => {
        if (inT(i)) {
          const atH = cutAlong(f, O, nh);
          const still = put(atH.behind, f, 'still');
          if (!atH.ahead) return;
          mark(atH.crease, valley);
          const atC = cutAlong(atH.ahead, O, nc);
          mark(atC.crease, mountain);
          const mid = put(atC.behind, f, 'mid');
          const tip = put(atC.ahead, f, 'tip');
          over(mid, still);
          over(tip, mid);
        } else if (sheet[i] === underId) {
          const atL = cutAlong(f, O, nl);
          mark(atL.crease, valley);
          over(put(atL.ahead, f, 'carry'), put(atL.behind, f, 'still'));
        } else put(f, f, 'still');
      });
      if (!pieces.some(q => q.role === 'mid') || !pieces.some(q => q.role === 'carry')) continue;

      const spin = dot(cross(l, R), N) >= 0 ? 1 : -1;
      const bulge = dot(cross(h, R), N) >= 0 ? 1 : -1;
      const cb = Math.cos(b), ct = Math.cos(A - b);
      const move = (t, opts) => {
        const e = progressOf(t, opts);
        const phi = (angleDeg * Math.PI / 180) * e;
        const landed = e > 0.51 && angleDeg >= 179;
        const Rt = rotateAroundAxis(R, ORIGIN, l, spin * phi);
        // c keeps its angles to h and to the ridge: the meeting point of two circles on a sphere
        const g = dot(h, Rt), den = 1 - g * g;
        // (where the ridge comes to lie on h, c goes on to the side to which it was swinging)
        const isOnH = den < 1e-8, off = isOnH ? cross(scale(cross(l, Rt), spin), h) : cross(h, Rt);
        const flatPart = isOnH ? scale(h, cb) : add(scale(h, (cb - ct * g) / den), scale(Rt, (ct - cb * g) / den));
        const rise = Math.sqrt(Math.max(0, 1 - dot(flatPart, flatPart)));
        const ct1 = norm(add(flatPart, scale(norm(off), bulge * rise)));
        const mid = turnFrame(O, h, c0, h, ct1);
        const tip = turnFrame(O, c0, R, ct1, Rt);
        const outFaces = pieces.map(pc => {
          if (pc.role === 'still') return { pts: pc.pts, uvs: pc.uvs, layer: pc.layer, up: pc.up };
          const place = pc.role === 'mid' ? mid.point : (pc.role === 'tip' ? tip.point
            : (p) => rotateAroundAxis(p, O, l, spin * phi));
          const turned = pc.role === 'mid' ? mid.turn(pc.up) : (pc.role === 'tip' ? tip.turn(pc.up)
            : rotateAroundAxis(pc.up, ORIGIN, l, spin * phi));
          return {
            pts: pc.pts.map(place),
            uvs: pc.uvs,
            layer: landed ? lift * (maxL + (pc.role === 'mid' ? 1 : 2)) : pc.layer,
            up: landed ? pc.up : turned,
            moving: true,
          };
        });
        return { faces: outFaces, guides, landed };
      };
      const done = finishTechnique(baseState, move, creases, { plans: [{ above }], settle: angleDeg >= 179 });
      // Opened alike to both sides of the ridge, or as far as the paper reaches there; or else creased just somewhere. (A flap
      // whose ridge is at right angles to the line stands up straight before it opens: that one goes `onHinge`)
      if (!done.blocked) return Object.assign(done, { isAskew: Math.abs(A - 2 * b) > 1e-6 && (A !== room || b > 1.4) });
      fallback = fallback || done;
    }
  }
  return fallback;
}

/**
 * SPREAD SQUASH of a tip with flaps lying on its sides, each of which hangs on another ridge as well (a small
 * square of a cushion folded three times). The tip folds over its hinge, which ends in those ridges, and the
 * flaps do not double over below it: they open and are pressed flat to the outside, like the sleeves of the
 * Yakko-san. With b = angle(ridge of the tip, hinge) a flap creases b away from its other ridge.
 */
function openSleeve(baseState, { p1, axis, inward, lift, among, progressOf, guides }) {
  const { faces } = baseState;
  if (!isFlatPaper(faces)) return null;
  const sheet = flatSheets(faces), joints = jointsOf(faces), N = v3(0, 0, lift);
  const height = (i) => heightOf(faces[i]) * lift, ahead = (p) => dot(sub(p, p1), inward);
  const taken = [...new Set([...among].filter(i => faces[i].pts.some(p => ahead(p) > 0.03)).map(i => sheet[i]))];
  const partsOf = (id) => faces.map((_, i) => i).filter(i => sheet[i] === id);

  /** How a flap lies on the tip: where the hinge ends (K), its two ridges from there, and its new crease. */
  const flapOn = (tip, id) => {
    const own = partsOf(id), runs = tip.flatMap(i => own.flatMap(j => (height(j) > height(i) && joints[i].get(j)) || []));
    const ends = runs.flatMap(r => [r.a, r.b]).sort((a, b) => ahead(a) - ahead(b)), [K, far] = [ends[0], ends[ends.length - 1]];
    if (!K || Math.abs(ahead(K)) > 4e-3 || ahead(far) < 0.03) return null;
    const e = norm(sub(far, K)), side = Math.sign(cross(e, sub(polyCentroid(faces[own[0]].pts), K)).z);
    if (ends.some(p => Math.abs(cross(e, sub(p, K)).z) > 4e-3)) return null;
    const angleOf = (d) => { const a = Math.atan2(cross(e, d).z * side, dot(e, d)); return a < -1e-3 ? a + Math.PI * 2 : a; };
    let room = 0, rim = null;
    for (const { pts } of own.map(i => faces[i])) {
      pts.forEach((p, k) => {
        if (dist(p, K) > 4e-3) return;
        for (const q of [pts[(k + 1) % pts.length], pts[(k + pts.length - 1) % pts.length]]) {
          const d = norm(sub(q, p)), a = angleOf(d);
          if (dist(p, q) > 4e-3 && a > room) [room, rim] = [a, d];
        }
      });
    }
    const h = angleOf(axis) < Math.PI ? axis : scale(axis, -1), b = angleOf(h);
    if (b < 0.09 || room - b < 0.09 || room > Math.PI - 0.05) return null;
    // What it hangs on there lies still
    const base = own.flatMap(j => [...joints[j]].filter(([i, list]) => !taken.includes(sheet[i]) && list.some(r => [r.a, r.b].every(p => Math.abs(cross(rim, sub(p, K)).z) < 4e-3))).map(([i]) => i))[0];
    if (base === undefined) return null;
    const c = rotateAroundAxis(e, ORIGIN, Z_UP, side * (room - b)), n = scale(cross(Z_UP, c), -side);
    return { K, e, rim, c, n, h, b, room, base, bulge: Math.sign(dot(cross(rim, e), N)) };
  };
  let tip = null, flaps = null;
  for (const id of taken) {
    const own = partsOf(id), found = new Map(taken.filter(q => q !== id).map(q => [q, flapOn(own, q)])), at = [...found.values()];
    if (!at.length || at.length > 2 || at.some(q => !q) || (at[1] && dot(sub(at[1].K, at[0].K), at[0].h) < 0.03)) continue;
    [tip, flaps] = [id, found];
    break;
  }
  if (tip === null) return null;

  const pieces = [], creases = [], above = [], maxL = Math.max(...faces.map((_, i) => height(i)));
  const put = (part, f, role, flap = null) => (part ? pieces.push({ ...part, layer: f.layer, up: upOf(f), role, flap }) - 1 : -1);
  const over = (hi, lo) => { if (hi >= 0 && lo >= 0) above.push(lift > 0 ? [hi, lo] : [lo, hi]); };
  faces.forEach((f, i) => {
    const flap = flaps.get(sheet[i]);
    if (!flap && sheet[i] !== tip) return put(f, f, 'still');
    const cut = flap ? cutAlong(f, flap.K, flap.n) : cutAlong(f, p1, inward);
    if (cut.crease) creases.push({ ...cut.crease, type: (lift > 0) === !flap ? 'valley' : 'mountain' });
    const low = put(cut.behind, f, flap ? 'under' : 'still', flap);
    return over(put(cut.ahead, f, flap ? 'over' : 'tip', flap), low);
  });

  const swing = dot(cross(axis, inward), N) >= 0 ? 1 : -1;
  const move = (t, opts) => {
    const e = progressOf(t, opts), landed = e > 0.51, raise = (d) => rotateAroundAxis(d, ORIGIN, axis, swing * Math.PI * e), frames = new Map();
    for (const flap of flaps.values()) {
      // The crease keeps its angles to both ridges, and rises from the side that is seen
      const { K, e: ridge, rim, c, b, room, bulge } = flap, up = raise(ridge), g = dot(rim, up), gap = 1 - g * g, isShut = gap < 1e-8;
      const [cb, ct] = [Math.cos(b), Math.cos(room - b)], off = isShut ? cross(scale(cross(axis, up), swing), rim) : cross(rim, up);
      const flat = isShut ? scale(rim, cb) : add(scale(rim, (cb - ct * g) / gap), scale(up, (ct - cb * g) / gap));
      const now = norm(add(flat, scale(norm(off), bulge * Math.sqrt(Math.max(0, 1 - dot(flat, flat))))));
      frames.set(flap, { under: turnFrame(K, rim, c, rim, now), over: turnFrame(K, c, ridge, now, up) });
    }
    const outFaces = pieces.map(({ pts, uvs, layer, up, role, flap }) => {
      if (role === 'still') return { pts, uvs, layer, up };
      const frame = flap && frames.get(flap)[role], place = frame ? frame.point : (p) => rotateAroundAxis(p, p1, axis, swing * Math.PI * e);
      const lies = role === 'under' ? height(flap.base) : maxL + 1;
      return { pts: pts.map(place), uvs, layer: landed ? lies * lift * (up.z < 0 ? -1 : 1) : layer, up: landed ? up : frame ? frame.turn(up) : raise(up), moving: true };
    });
    return { faces: outFaces, guides, landed };
  };
  return finishTechnique(baseState, move, creases, { plans: [{ above }] });
}

/** A wall that leans no more than this comes upright by itself when the end between them goes up. */
const WALL_LEANS = 46 * Math.PI / 180;

/**
 * Do walls stand along both sides (or one) of the flat sheet `held` where it is pulled at `spot` towards -u?
 * Then its end can go up between them. Returns which way the end points (`out`), how high the walls are, how
 * far from the spot old creases run across it (`marks`), and whether its rim there is straight across; or null.
 */
export function endOfBox({ faces, creases }, held, spot, u, lift = 1) {
  const f = faces[held];
  if (!f || Math.abs(polyNormal(f.pts).z) < 0.999) return null;
  const sides = faces.map((q) => {
    const n = polyNormal(q.pts), flat = Math.hypot(n.x, n.y);
    return { n: v3(n.x / flat, n.y / flat, 0), long: Math.max(...q.pts.map(p => p.z * lift)) / flat, isWall: Math.abs(n.z) < Math.sin(WALL_LEANS) && q.pts.every(p => p.z * lift > -2.5e-3) };
  }).filter(q => q.isWall && Math.abs(dot(q.n, u)) < 0.45);
  if (!sides.length) return null;
  const axis = sides.reduce((a, b) => (Math.abs(dot(b.n, u)) < Math.abs(dot(a.n, u)) - 1e-6 ? b : a)).n, along = v3(axis.y, -axis.x, 0), out = dot(along, u) < 0 ? scale(along, -1) : along;
  const high = Math.max(...sides.filter(q => Math.abs(dot(q.n, out)) < 5e-3).map(q => q.long));
  const depth = (p) => dot(sub(spot, p), out), sheet = joinedFlat(faces, held);
  // Old creases of this sheet, as they lie on it
  const onSheet = paperPlane(f), marks = [];
  for (const c of creases || []) {
    const [a, b] = [onSheet(c.u1, c.v1), onSheet(c.u2, c.v2)], w = sub(b, a), len = Math.hypot(w.x, w.y);
    if (len < 0.1 || Math.abs(dot(w, out)) > len * 0.01) continue;
    const from = depth(a);
    if (from < 0.03 || !sheet.some(i => { const run = lineInsidePiece(a, scale(w, 1 / len), pieceOf(faces[i].pts), -1e-4); return run && Math.min(run[1], len) - Math.max(run[0], 0) > 0.05; })) continue;
    if (!marks.some(m => Math.abs(m - from) < 4e-3)) marks.push(from);
  }
  const isStraight = sheet.some(i => faces[i].pts.some((p, k) => { const q = faces[i].pts[(k + 1) % faces[i].pts.length]; return dist(p, q) > 0.05 && Math.abs(depth(p)) < 4e-3 && Math.abs(depth(q)) < 4e-3; }));
  return { out, high, marks: marks.sort((a, b) => a - b), isStraight };
}

/** The faces that are one flat sheet with this one. */
function joinedFlat(faces, i) {
  const n = polyNormal(faces[i].pts), own = [i], joints = jointsOf(faces);
  const isSame = (j) => faces[j].layer === faces[i].layer && Math.abs(dot(polyNormal(faces[j].pts), n)) > 0.9999;
  for (let k = 0; k < own.length; k++) for (const j of joints[own[k]].keys()) if (!own.includes(j) && isSame(j)) own.push(j);
  return own;
}

/** Where any spot of the paper would lie if all of it were flat in the plane of this face: (u, v) => point. */
function paperPlane(f) {
  const [a, b, c] = largestUVTriangle(f.uvs).map(k => ({ p: f.pts[k], q: f.uvs[k] }));
  const [bu, bv, cu, cv] = [b.q.u - a.q.u, b.q.v - a.q.v, c.q.u - a.q.u, c.q.v - a.q.v], area = bu * cv - cu * bv;
  return (u, v) => {
    const [du, dv] = [u - a.q.u, v - a.q.v], s = (du * cv - cu * dv) / area, t = (bu * dv - du * bv) / area;
    return add(a.p, add(scale(sub(b.p, a.p), s), scale(sub(c.p, a.p), t)));
  };
}

/**
 * THE END OF A BOX. Where the paper runs up walls standing square to the line L, its end cannot simply be
 * folded up: the corners fold in behind it. Halfway between the foot of the end and the edge of the wall
 * the corner creases, so one half goes flat against the end and the other one follows, hanging on the wall.
 * With `over` the end goes on over the rim, down inside and along the bottom. If it stands on L already it is
 * taken from there. Walls that lean come upright on the way: only there can the corners close. Corners longer
 * than half the way across meet in the middle: both walls sway to one side for a moment then, so that one
 * corner goes ahead and the other one comes to lie on it. The sheets themselves keep their shape.
 */
function raiseWall(baseState, { o, axis, outward, lift, over, progressOf, guides }) {
  const joints = jointsOf(baseState.faces), up = scale(Z_UP, lift), inward = scale(outward, -1), EPS = 2.5e-3, UPRIGHT = Math.PI / 2;
  const at = (p) => { const w = sub(p, o); return { s: dot(w, outward), t: dot(w, axis), z: dot(w, up) }; };
  const refused = (blocked) => ({ evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }), endState: clonePaperState(baseState), physicsNote: '', blocked });
  const isLow = (f) => f.pts.every(p => Math.abs(p.z) < EPS);

  // Walls that lean, if they reach beyond the line: all that hangs on one turns about its foot on the table
  const hangsOn = new Map();
  for (const [i, f] of baseState.faces.entries()) {
    const m = polyNormal(f.pts);
    if (hangsOn.has(i) || Math.abs(dot(m, outward)) > 5e-3 || Math.abs(m.z) < 1e-6 || Math.abs(m.z) > Math.sin(WALL_LEANS)) continue;
    const own = [i];
    for (const k of own) for (const j of joints[k].keys()) if (!own.includes(j) && !isLow(baseState.faces[j])) own.push(j);
    const spots = own.flatMap(j => baseState.faces[j].pts.map(at)), feet = spots.filter(q => Math.abs(q.z) < EPS).map(q => q.t), high = f.pts.map(at).reduce((a, b) => (b.z > a.z ? b : a));
    if (!spots.some(q => q.s > EPS)) continue;
    if (!feet.length || Math.max(...feet) - Math.min(...feet) > EPS) {
      if (Math.abs(m.z) < 2e-3) continue; // (as good as upright, and held there)
      return refused('cross');
    }
    const across = norm(add(scale(axis, high.t - feet[0]), scale(up, high.z)));
    const wall = { foot: add(o, scale(axis, feet[0])), by: Math.acos(Math.max(-1, Math.min(1, dot(across, up)))) * (dot(cross(across, up), outward) < 0 ? -1 : 1), far: -Infinity };
    for (const j of own) hangsOn.set(j, wall);
  }
  /** This sheet when what it hangs on is turned; where a wall is held at its `far` end it gives way less and less. */
  const turned = (f, { foot, far }, by) => {
    const share = (p) => by * (1 - at(p).s / far);
    return { ...f, pts: f.pts.map(p => rotateAroundAxis(p, foot, outward, share(p))), up: rotateAroundAxis(upOf(f), ORIGIN, outward, share(polyCentroid(f.pts))) };
  };
  const faces = baseState.faces.map((f, i) => (hangsOn.has(i) ? turned(f, hangsOn.get(i), hangsOn.get(i).by) : f));
  const spots = faces.map(f => f.pts.map(at)), n = faces.map(f => polyNormal(f.pts)), most = (i, k) => Math.max(...spots[i].map(q => q[k])), least = (i, k) => Math.min(...spots[i].map(q => q[k]));
  const isFlat = faces.map((_, i) => Math.abs(n[i].z) > 0.999 && Math.max(most(i, 'z'), -least(i, 'z')) < EPS);
  const isSide = faces.map((_, i) => Math.abs(dot(n[i], axis)) > 0.999), isBeyond = faces.map((_, i) => most(i, 's') > EPS);
  const stands = faces.map((_, i) => Math.abs(dot(n[i], outward)) > 0.999 && Math.max(most(i, 's'), -least(i, 's')) < EPS);
  const isUp = !isBeyond.includes(true);
  if (faces.some((_, i) => isBeyond[i] && !isFlat[i] && !isSide[i])) return refused('cross');

  // The walls, and on which side of each the end is
  const walls = [];
  faces.forEach((_, i) => {
    if (!isSide[i] || (!isBeyond[i] && !isUp)) return;
    const t = spots[i][0].t, wall = walls.find(w => Math.abs(w.t - t) < EPS) || walls[walls.push({ t, inside: 0, own: [], high: 0 }) - 1];
    wall.own.push(i);
    if (least(i, 's') < EPS) wall.high = Math.max(wall.high, most(i, 'z'));
    for (const j of joints[i].keys()) {
      const side = (isFlat[j] && isBeyond[j]) || stands[j] ? Math.sign(polyCentroid(faces[j].pts.map(p => v3(at(p).t, 0, 0))).x - t) : 0;
      if (side) wall.inside = wall.inside && wall.inside !== side ? NaN : side;
    }
  });
  const held = walls.filter(w => w.inside).sort((a, b) => a.t - b.t);
  if (!held.length || held.some(w => Number.isNaN(w.inside) || w.own.some(i => least(i, 'z') < -EPS))) return refused('cross');
  const rim = Math.max(...held.map(w => w.high)), wide = held.length > 1 ? held[held.length - 1].t - held[0].t : Infinity;
  if (over && (rim < 0.02 || held.some(w => Math.abs(w.high - rim) > 5e-3))) return refused('cross');

  // Do the corners meet? Then what hangs on the walls gives way with them
  const [one, two] = held, meet = !isUp && held.length === 2 && one.inside > 0 && two.inside < 0 && one.high + two.high > wide + EPS;
  for (const { own: sheets, t } of meet ? held : []) {
    if (hangsOn.has(sheets[0])) continue;
    const own = [...sheets], end = Math.min(...own.map(i => least(i, 's'))), wall = { foot: add(o, scale(axis, t)), by: 0, far: -Infinity };
    for (const i of own) for (const j of joints[i].keys()) {
      if (own.includes(j) || isLow(faces[j])) continue;
      if (most(j, 's') > end + EPS) own.push(j);
      else wall.far = end; // (the other end of the box stands there)
    }
    if (own.some(i => hangsOn.has(i))) return refused('collide');
    for (const i of own) hangsOn.set(i, wall);
  }
  for (const wall of held) {
    wall.foot = add(o, scale(axis, wall.t));
    wall.towards = scale(axis, wall.inside);
    wall.sense = Math.sign(dot(cross(outward, up), wall.towards));
    wall.hangs = hangsOn.get(wall.own[0]);
  }

  // Cut the paper: `s` and `t` say where it lies once the end stands, as if that were spread out flat
  const pieces = [], creases = [], RIM = add(o, scale(up, rim));
  const cut = (f, O, normal, type) => {
    const got = cutAlong(f, O, normal);
    if (got.crease && got.ahead && got.behind) creases.push({ ...got.crease, type });
    return [got.behind, got.ahead];
  };
  const put = (part, role, wall = null, floor = 0) => part && pieces.push({ ...part, up: upOf(part), role, wall, floor, spots: part.pts.map(at), hangs: hangsOn.get(now) });
  const [valley, mountain] = lift > 0 ? ['valley', 'mountain'] : ['mountain', 'valley'];
  /** What reaches over the rim goes down inside, and lies along the bottom beyond that. */
  const putEnd = (part, role, wall, along) => {
    if (!part || !over) return put(part, role, wall);
    const [low, rest] = cut(part, add(o, scale(along, rim)), along, valley), [lining, floor] = rest ? cut(rest, add(o, scale(along, rim * 2)), along, mountain) : [];
    put(low, role, wall);
    put(lining, role, wall, 1);
    return put(floor, role, wall, 2);
  };
  const diagonal = norm(sub(up, outward));
  let now = 0;
  faces.forEach((f, i) => {
    const wall = held.find(w => w.own.includes(i));
    now = i;
    if (stands[i] && isUp && most(i, 'z') > EPS) return putEnd(f, 'stands', null, up);
    if (!isBeyond[i] || (isSide[i] && !wall)) return put(f, 'still');
    const [still, beyond] = cut(f, o, outward, valley);
    put(still, 'still');
    if (!wall) return putEnd(beyond, 'end', null, outward);
    const [below, above] = beyond ? cut(beyond, o, diagonal, mountain) : [];
    put(above, 'corner', wall);
    return putEnd(below, 'side', wall, outward);
  });
  const goesOver = pieces.some(q => q.floor);
  if (isUp && !goesOver) return refused('cross');
  const tall = Math.max(...pieces.filter(q => q.role !== 'still').flatMap(q => q.spots.map(c => (q.role === 'stands' ? c.z : c.s))));

  const first = isUp ? 0 : goesOver ? 0.45 : 1; // (when the end has come up)
  const room = Math.min(...faces.flatMap((_, i) => (Math.abs(dot(n[i], outward)) > 0.5 && most(i, 's') < -EPS ? [-most(i, 's') * 0.98] : [])), Infinity);
  const swing = (e) => {
    const lie = Math.min(1, first ? e / first : 1) * UPRIGHT, tip = Math.PI * Math.max(0, Math.min(1, (e - first) / (1 - first || 1))), left = Math.max(1e-6, tall - rim * 2);
    // The paper beyond the lining bends so that it stays clear of the bottom, and of the other end of the box
    const bend = Math.acos(Math.max(Math.cos(tip), Math.min(1, tip > UPRIGHT ? -0.6 * rim * (1 + Math.cos(tip)) / left : 1)));
    return { lie, tip, bend: tip >= Math.PI - 1e-9 ? UPRIGHT : Math.min(tip, bend, Math.asin(Math.max(0, Math.min(1, (room - rim * Math.sin(tip)) / left)))) };
  };
  /** How far a corner has come round (0: in line with its wall, 90°: flat against the end) if that leans out by `lean`. */
  const roundAt = (lie, lean) => {
    const a = Math.cos(lean) * Math.cos(lie), b = Math.sin(lean);
    return Math.acos(Math.max(-1, Math.min(1, (1 - Math.cos(lean) * Math.sin(lie)) / Math.hypot(a, b)))) - Math.atan2(b, a);
  };
  /** The corners when the end has come up to `lie`; `left`: how much of their lean the walls still have. */
  const cornersAt = (lie, left, mayLean) => {
    if (UPRIGHT - lie < 1e-6) return held.map(() => ({ lean: 0, round: UPRIGHT }));
    const swaying = (by) => held.map((wall, k) => {
      const lean = (left && wall.hangs ? wall.hangs.by * wall.sense * left : 0) + (k ? by : -by);
      return { lean, round: roundAt(lie, lean) };
    });
    // The second corner has to come down on the inner side of the first one's tip
    const isClear = ([a, b]) => b.round <= Math.atan2(wide * 0.99 - one.high * Math.sin(a.round), one.high * Math.cos(a.round));
    if (!meet || !mayLean || isClear(swaying(0))) return swaying(0);
    let little = 0, enough = 0.7;
    for (let k = 0; k < 24; k++) {
      const by = (little + enough) / 2;
      if (isClear(swaying(by))) enough = by;
      else little = by;
    }
    return swaying(enough);
  };
  // (held at its other end a wall twists, and too short a one would have to stretch)
  const sway = meet ? Math.max(...Array.from({ length: 15 }, (_, k) => cornersAt(UPRIGHT * (k + 1) / 16, 0, true)[1].lean)) : 0;
  if (sway && held.some(w => Math.hypot(1, 2 * w.high * Math.sin(sway / 2) / w.hangs.far) > 1.1)) return refused('collide');
  const move = (t, opts) => {
    // (opened by itself later on, it leaves the walls as they stand then)
    const e = progressOf(t, opts), landed = e > 0.999, { lie, tip, bend } = swing(landed ? 1 : e), mayLean = opts?.apart === undefined;
    const drawn = Math.min(1, e / (first || 1) / 0.55), left = mayLean ? 1 - drawn * drawn * (3 - 2 * drawn) : 0, corners = cornersAt(lie, left, mayLean);
    const ahead = (a) => add(scale(inward, Math.sin(a)), scale(up, Math.cos(a))), across = (a) => sub(scale(inward, Math.cos(a)), scale(up, Math.sin(a)));
    const rise = add(scale(outward, Math.cos(lie)), scale(up, Math.sin(lie))), face = sub(scale(up, Math.cos(lie)), scale(outward, Math.sin(lie)));
    const outFaces = pieces.map((q) => {
      const { pts, uvs, layer, role, wall, floor, hangs } = q;
      if (role === 'still') {
        const k = hangs ? held.findIndex(w => w.hangs === hangs) : -1, by = !hangs ? 0 : k < 0 ? -hangs.by * left : -held[k].sense * corners[k].lean;
        const { pts: now, up: looks } = by ? turned(q, hangs, by) : q;
        return { pts: now, uvs, layer, up: looks };
      }
      // Along the edges of the corner: up the wall, up the end, and out from both where the paper lay in line before
      const { lean, round } = wall ? corners[held.indexOf(wall)] : {}, inside = wall?.towards;
      const edge = wall && sub(scale(up, Math.cos(lean)), scale(inside, Math.sin(lean))), off = wall && add(scale(face, Math.cos(round)), scale(inside, Math.sin(round))), out = wall && sub(add(rise, off), edge);
      const place = ({ s, t: aside, z }) => {
        if (role === 'corner') return add(add(wall.foot, scale(edge, z)), scale(out, s));
        const [high, along] = role === 'stands' ? [z, aside] : [s, wall ? wall.t + wall.inside * z : aside];
        if (floor && tip > 0) {
          const v = high - rim, root = add(RIM, scale(axis, along));
          return v <= rim ? add(root, scale(ahead(tip), v)) : add(add(root, scale(ahead(tip), rim)), scale(ahead(bend), v - rim));
        }
        if (role === 'side') return add(add(wall.foot, scale(rise, s)), scale(off, z));
        return add(add(o, scale(axis, along)), scale(rise, high));
      };
      // Which way the paper faces: `side` 1 if its upper side looks up (into the box, for what stands)
      const side = Math.sign(role === 'stands' ? dot(q.up, inward) : wall ? dot(q.up, inside) : dot(q.up, up)) || 1;
      const looks = role === 'corner' ? scale(cross(out, edge), wall.sense)
        : floor && tip > 0 ? across(floor > 1 ? bend : tip) : role === 'side' ? sub(scale(inside, Math.cos(round)), scale(face, Math.sin(round))) : role === 'stands' ? inward : face;
      return { pts: q.spots.map(place), uvs, layer, up: scale(looks, side), moving: true };
    });
    if (landed) pieces.forEach((q, i) => {
      if (q.role === 'still') return;
      const plane = q.floor > 1 ? up : inward;
      Object.assign(outFaces[i], { up: scale(plane, lift), layer: q.rests * lift });
    });
    return { faces: outFaces, guides, landed };
  };

  // How far inside each sheet ends up: the end, on it the sides of the corners and their other halves, then the lining
  const depth = (q) => q.layer * (Math.sign(q.role === 'stands' ? dot(q.up, inward) : q.wall ? dot(q.up, q.wall.towards) : dot(q.up, up)) || 1);
  const ends = pieces.filter(q => q.role === 'end' || q.role === 'stands'), bottom = pieces.filter(q => q.role === 'still' && Math.abs(polyNormal(q.pts).z) > 0.999).map(q => q.layer * lift);
  for (const q of ends) q.rests = depth(q);
  let top = Math.max(...ends.map(q => q.rests), 0);
  const all = pieces.filter(q => q.wall), reach = Math.max(0, ...all.map(q => Math.max(...q.spots.map(c => c.z)))), from = top;
  for (const wall of held) {
    const own = all.filter(q => q.wall === wall), d = own.map(depth), [lo, hi] = [Math.min(...d), Math.max(...d)], start = reach * 2 > wide + EPS ? top : from;
    own.forEach((q, k) => { q.rests = q.role === 'side' ? start + 1 + (hi - d[k]) : start + 2 + (hi - lo) + (d[k] - lo); });
    top = Math.max(top, start + 2 + (hi - lo) * 2);
  }
  const bent = pieces.filter(q => q.floor), base = Math.max(0, ...bottom);
  if (bent.length) {
    const hi = Math.max(...bent.map(q => q.rests)), lo = Math.min(...bent.map(q => q.rests));
    for (const q of bent) q.rests = (q.floor > 1 ? base : top) + 1 + (hi - q.rests);
    top += hi - lo + 1;
  }
  return finishTechnique(baseState, move, creases, { checkSwing: true });
}

/**
 * PETAL FOLD of the top sheet T of a pocket flap (e.g. one side of a preliminary base): the tip
 * swings up about the hinge while both sides fold in. At each end K of the hinge the crease c
 * halves the angle between the hinge and the flap's side edge. That edge stays equally far from
 * c on T and from c on the sheet below, which fixes its place at every moment.
 *
 * `pulled` ({ held, also, spot }): the hand pulls the sheet `held` further than it can be folded alone.
 * Only a side that is joined to other paper folds in then; with one such side the pocket opens and
 * is pressed flat. A hinge that comes to lie along a ridge of the sheet opens that ridge, and a sheet
 * drawn out from among others may come round below its own hinge. The result says how far the hinge
 * had to give way (`gaveWay`) and how many `sides` came in; null if the paper does not go that way.
 */
function petalPocket(baseState, { p1, axis, inward, lift, angleDeg, eligible, progressOf, pulled = null, ply = null }) {
  const faces = baseState.faces;
  const lead = pulled ? pulled.held : [...eligible].sort((a, b) => (faces[b].layer - faces[a].layer) * lift)[0];
  if (lead === undefined) return null;
  const sheet = flatSheets(faces);
  // (two flaps that end in one corner side by side may be pulled together)
  const held = new Set([lead, ...(pulled?.also || [])].map(i => sheet[i])), isPair = held.size > 1;
  const top = [...eligible].filter(i => held.has(sheet[i]));
  if (!top.length || (isPair && top.some(i => Math.abs(faces[i].layer - faces[lead].layer) > 0.05))) return null;
  const N = scale(upOf(faces[top[0]]), lift);
  const inPlane = (i) => Math.abs(dot(polyNormal(faces[i].pts), N)) > 0.9995;
  if (!top.every(inPlane)) return null;
  const tipReach = Math.max(...top.flatMap(i => faces[i].pts.map(p => dot(sub(p, p1), inward))));
  if (tipReach < 0.12) return null;
  // Where the pulled sheet is joined to others: those ridges have to fold in, or it would tear
  const height = (i) => faces[i].layer * dot(upOf(faces[i]), N);
  const ridges = !pulled ? [] : top.flatMap(i => [...jointsOf(faces)[i]].flatMap(([j, runs]) => (held.has(sheet[j]) ? []
    : runs.map(r => ({ ...r, isOver: height(i) > height(j), beyond: j })))));
  /** How much of a ridge lies ahead of all these lines ({ at, n })? */
  const lengthAhead = ({ a, b, len }, lines) => {
    let lo = 0, hi = 1;
    for (const { at, n } of lines) {
      const da = dot(sub(a, at), n), db = dot(sub(b, at), n);
      if (da <= 1e-5 && db <= 1e-5) return 0;
      if (da < 0) lo = Math.max(lo, da / (da - db));
      if (db < 0) hi = Math.min(hi, da / (da - db));
    }
    return Math.max(0, hi - lo) * len;
  };

  // The corner in the hand, and those of the unfolded paper
  const tip = pulled && cornersOfSheet(top.filter(i => sheet[i] === sheet[lead]).map(i => faces[i])).map(({ p }) => p)
    .reduce((m, p) => (dist(p, pulled.spot) < Math.min(0.06, dist(m, pulled.spot) || 0.06) ? p : m), pulled.spot);
  const ofPaper = pulled ? cornersOfSheet(faces, 'uvs') : [];

  // Hinge at `shift` from the drawn line, with the crease direction at both of its ends
  const layOut = (shift) => {
    const o = add(p1, scale(inward, shift));
    const ahead = [];
    for (const i of top) {
      const { ahead: part } = cutAlong(faces[i], o, inward);
      if (part) ahead.push(part);
    }
    const rim = ahead.flatMap(f => f.pts.filter(p => Math.abs(dot(sub(p, o), inward)) < 2e-3));
    if (rim.length < 2) return null;
    const along = (p) => dot(sub(p, o), axis);
    const KL = rim.reduce((m, p) => (along(p) < along(m) ? p : m)), KR = rim.reduce((m, p) => (along(p) > along(m) ? p : m));
    if (dist(KL, KR) < 0.06) return null;
    const end = (K, h) => {
      let edge = null, widest = 0;
      for (const f of ahead) {
        f.pts.forEach((p, k) => {
          if (dist(p, K) > 2e-3) return;
          for (const q of [f.pts[(k + 1) % f.pts.length], f.pts[(k + f.pts.length - 1) % f.pts.length]]) {
            if (dist(p, q) < 2.5e-3) continue; // (an old crease may end right beside the hinge)
            const d = norm(sub(q, p)), a = Math.acos(Math.max(-1, Math.min(1, dot(d, h))));
            if (a > widest) { widest = a; edge = d; }
          }
        });
      }
      // (a side that hangs on nothing just comes along)
      let hangs = null, reach = 4e-3;
      const runs = !pulled || !edge ? [] : ridges.map(r => ({ r, on: [r.a, r.b].map(p => dot(sub(p, K), edge)) }))
        .filter(({ r, on }) => on.every((at, k) => dist(k ? r.b : r.a, add(K, scale(edge, at))) < 4e-3)).sort((a, b) => Math.min(...a.on) - Math.min(...b.on));
      for (const { r, on } of runs) {
        // (one ridge may consist of several pieces, where an old crease crosses it)
        if (Math.max(...on) < 1e-4 || Math.min(...on) > reach) continue;
        hangs ||= r;
        reach = Math.max(reach, Math.max(...on) + 4e-3);
      }
      if (reach < 0.016) hangs = null;
      if (pulled && !hangs) return { K, h, free: true };
      if (!edge || widest < 0.18 || widest > Math.PI - 0.02) return null;
      const spin = dot(cross(h, edge), N) >= 0 ? 1 : -1;
      /** A crease this far (as an angle) from the side edge, and across it the way to that edge. */
      const creaseAt = (angle) => {
        const c = rotateAroundAxis(h, ORIGIN, N, spin * (widest - angle)), n = cross(N, c);
        return { c, n: dot(n, edge) >= 0 ? n : scale(n, -1), half: Math.acos(Math.max(-1, Math.min(1, dot(c, edge)))) };
      };
      const both = creaseAt(widest / 2);
      return { K, h, edge, widest, creaseAt, ...both, mate: both, hangs, isOver: !hangs || hangs.isOver };
    };
    /**
     * A pocket that hangs on one side only, or a flap of a pair: its two creases need not halve the way from
     * the hinge to the ridge. No more paper follows the hand than has to: the crease in the sheet behind
     * goes no further than the first corner of that sheet, unless the corner in the hand is so far out
     * that it must. A corner of the paper itself stays where it is: there the paper goes taut (null).
     */
    const spare = (side) => {
      const { K, h, edge, widest, creaseAt } = side, across = norm(sub(h, scale(edge, dot(h, edge))));
      const angleTo = (p) => Math.atan2(dot(sub(p, K), across), dot(sub(p, K), edge));
      const behind = cornersOfSheet(faces.filter((_, j) => sheet[j] === sheet[side.hangs.beyond])).map(({ p, uv }) => ({ uv, at: angleTo(p) })).filter(({ at }) => at > 0.02 && at < widest - 0.02);
      const first = (list) => Math.min(widest, ...list.map(({ at }) => at)), needed = widest - angleTo(tip);
      if (needed > first(behind.filter(({ uv }) => ofPaper.some(c => Math.hypot(c.uv.u - uv.u, c.uv.v - uv.v) < 2e-3))) + 1e-7) return null;
      const angle = Math.max(needed, Math.min(widest / 2, first(behind)));
      return angle < 0.09 || widest - angle < 0.09 ? null : { ...side, ...creaseAt(widest - angle), mate: creaseAt(angle), tip };
    };
    let left = end(KL, axis), right = end(KR, scale(axis, -1));
    if (!left || !right) return null;
    if (pulled && (isPair || left.free !== right.free)) {
      [left, right] = [left, right].map(side => (side.free ? side : spare(side)));
      if (!left || !right) return { clear: false };
    }
    if (pulled) {
      const sides = [left, right].filter(s => !s.free);
      const inHand = sides.every(s => dot(sub(s.tip || pulled.spot, s.K), s.n) < 4e-3);
      const torn = ridges.some(r => lengthAhead(r, [{ at: o, n: inward }, ...sides.map(s => ({ at: s.K, n: scale(s.n, -1) }))]) > 0.012);
      if (!sides.length || !inHand || torn) return { clear: false };
      if (sides.length < 2) return { o, KL, KR, left, right, clear: true };
    }
    // The two creases must not meet before they leave the flap
    const w = sub(KR, KL), cr = dot(cross(left.c, right.c), N);
    let clear = true;
    if (Math.abs(cr) > 1e-6) {
      const s = dot(cross(w, right.c), N) / cr;
      const X = add(add(KL, scale(left.c, s)), scale(inward, 2e-4));
      clear = s <= 0 || !ahead.some(f => pointDistToPolySeed([X.x, X.y, X.z], f.pts) < 5e-5);
    }
    return { o, KL, KR, left, right, clear };
  };
  let plan = layOut(0), gaveWay = 0;
  if (!plan && !pulled) return null;
  if (!plan || !plan.clear) {
    // Drawn too far from the tip: slide the hinge to the nearest place where the sides fit
    let lo = 0, hi = null;
    for (let k = 1; k <= 12 && hi === null; k++) {
      const s = tipReach * 0.07 * k, q = layOut(s);
      if (!q) continue;
      if (q.clear) hi = s; else lo = s;
    }
    if (hi === null) return null;
    for (let k = 0; k < 30; k++) {
      const s = (lo + hi) / 2, q = layOut(s);
      if (q && q.clear) hi = s; else lo = s;
    }
    plan = layOut(hi);
    if (!plan) return null;
    gaveWay = hi;
  }
  if (pulled && (isPair || plan.left.free !== plan.right.free)) {
    // Hardly beside a corner of the paper the hinge runs right through it
    const slips = [plan.left, plan.right].filter(side => !side.free).map(side => dot(sub(side.K, plan.o), inward)), slip = slips[0];
    const through = Math.abs(slip) > 1e-9 && slips.every(q => Math.abs(q - slip) < 1e-6) && layOut(gaveWay + slip);
    if (through?.clear) { plan = through; gaveWay += slip; }
  }

  if (pulled && !pulled.alongRidge) {
    // As well as a hand can tell the hinge lies along a ridge of the sheet: then it is that ridge
    const offLine = (r, p) => Math.abs(dot(cross(norm(sub(r.b, r.a)), sub(p, r.a)), N));
    const covers = (r) => ridges.reduce((sum, q) => {
      if (offLine(r, q.a) > 4e-3 || offLine(r, q.b) > 4e-3) return sum;
      const [s, e] = [q.a, q.b].map(p => dot(sub(p, plan.KL), axis)).sort((m, n) => m - n);
      return sum + Math.max(0, Math.min(e, dist(plan.KL, plan.KR)) - Math.max(s, 0));
    }, 0);
    const ridge = ridges.filter(r => r.len > 0.05 && offLine(r, plan.KL) < 0.03 && offLine(r, plan.KR) < 0.03 && covers(r) > dist(plan.KL, plan.KR) / 2)
      .sort((q, r) => r.len - q.len)[0];
    if (ridge) {
      const d = norm(sub(ridge.b, ridge.a)), line = dot(d, axis) < 0 ? scale(d, -1) : d, across = cross(N, line);
      const opened = petalPocket(baseState, {
        p1: ridge.a, axis: line, inward: dot(across, inward) < 0 ? scale(across, -1) : across, lift, angleDeg, eligible, progressOf, ply,
        pulled: { ...pulled, alongRidge: true },
      });
      if (opened?.sides) return { ...opened, gaveWay };
    }
  }

  const { o, KL, KR, left, right } = plan;
  const folding = [left, right].filter(end => !end.free);
  const valley = lift > 0 ? 'valley' : 'mountain', mountain = lift > 0 ? 'mountain' : 'valley';
  const maxL = Math.max(...faces.map(f => f.layer * lift));
  const isTop = new Set(top);
  const joined = (a, b) => {
    let len = 0;
    forEachUVSeam(a, b, (e, lo, hi) => { len += dist(a.pts[e], a.pts[(e + 1) % a.pts.length]) * (hi - lo); });
    return len > 1e-2;
  };
  const swing = dot(cross(axis, inward), N) >= 0 ? 1 : -1;

  /**
   * Laid down over its hinge (`way` 1), or round below it (-1). If the two creases of a side do not lie
   * on each other, the paper behind can run ahead of the sheet in the hand on its way over (`pace` 1)
   * or come after it (-1).
   */
  const laid = (way, pace = 1) => {
    const pieces = [], creases = [], above = [];
    const put = (part, f, role, end = null) => {
      if (!part) return -1;
      pieces.push({ ...part, of: f, layer: f.layer, up: upOf(f), role, end });
      return pieces.length - 1;
    };
    const over = (hi, lo) => { if (hi >= 0 && lo >= 0) above.push(lift > 0 ? [hi, lo] : [lo, hi]); };
    const mark = (seg, type) => { if (seg) creases.push({ ...seg, type }); };
    faces.forEach((f, i) => {
      if (!isTop.has(i)) return;
      const atHinge = cutAlong(f, o, inward);
      mark(atHinge.crease, way > 0 ? valley : mountain);
      const still = put(atHinge.behind, f, 'still');
      if (!atHinge.ahead) return;
      const cutOff = (part, end) => (!part || end.free ? { behind: part, ahead: null } : cutAlong(part, end.K, end.n));
      const atLeft = cutOff(atHinge.ahead, left);
      mark(atLeft.crease, way > 0 ? mountain : valley);
      const inner = atLeft.behind && cutOff(atLeft.behind, right);
      if (inner) mark(inner.crease, way > 0 ? mountain : valley);
      const core = inner ? put(inner.behind, f, 'core') : -1;
      if (way > 0) over(core, still); else over(still, core);
      for (const [part, end] of [[atLeft.ahead, left], [inner && inner.ahead, right]]) {
        const w = put(part, f, 'wing', end);
        if (way > 0) over(w, core); else over(core, w);
      }
    });
    if (!pieces.some(q => q.role === 'core')) return null;

    // Paper joined to a wing along the flap's folded edge has to fold in with it
    const rest = [];
    faces.forEach((f, i) => { if (!isTop.has(i)) rest.push({ f, left: f, cuts: [] }); });
    for (const end of folding) {
      let grown = pieces.filter(q => q.role === 'wing' && q.end === end);
      while (grown.length) {
        const next = [];
        for (const r of rest) {
          if (!r.left || !grown.some(g => joined(g, r.left))) continue;
          const cut = cutAlong(r.left, end.K, end.mate.n);
          if (!cut.ahead || !grown.some(g => joined(g, cut.ahead))) continue;
          r.cuts.push({ ...cut, end });
          r.left = cut.behind;
          next.push(cut.ahead);
        }
        grown = next;
      }
    }
    for (const { f, left: remains, cuts } of rest) {
      const mates = cuts.map(({ ahead, crease, end }) => {
        mark(crease, end.isOver ? valley : mountain);
        return [put(ahead, f, 'mate', end), end];
      });
      const rests = put(remains, f, 'still');
      for (const [mate, end] of mates) if (end.isOver) over(mate, rests); else over(rests, mate);
    }

    // Where the paper lies double the other ply does the same, on the same side of this one (but it shows its other face:
    // so its corners go round the other way)
    const goesRound = (q) => q.reduce((sum, a, i) => { const b = q[(i + 1) % q.length]; return sum + a.u * b.v - b.u * a.v; }, 0);
    const twins = pieces.flatMap((pc, k) => {
      const twin = ply?.twinOf.get(pc.of), uvs = twin && pc.uvs.map(ply.image);
      if (!twin) return [];
      const isBack = goesRound(uvs) * goesRound(pc.uvs) < 0;
      return [{ k, isBack, uvs: isBack ? uvs.reverse() : uvs, layer: twin.layer, isOver: twin.layer > pc.layer }];
    });
    const twinAt = new Map(twins.map(({ k }, i) => [k, pieces.length + i])), both = (k) => (twinAt.has(k) ? [k, twinAt.get(k)] : [k]);
    if (ply) {
      above.push(...above.flatMap(([hi, lo]) => both(hi).flatMap(a => both(lo).map(b => [a, b]))));
      creases.push(...creases.map(({ u1, v1, u2, v2, ...c }) => {
        const [a, b] = [{ u: u1, v: v1 }, { u: u2, v: v2 }].map(ply.image);
        return { ...c, u1: a.u, v1: a.v, u2: b.u, v2: b.v };
      }));
    }

    const guides = [{ p1: KL, p2: KR, type: valley }];
    const move = (t, opts) => {
      const e = progressOf(t, opts);
      const phi = (angleDeg * Math.PI / 180) * e * way;
      const landed = e > 0.51 && angleDeg >= 179;
      const raise = (d) => rotateAroundAxis(d, ORIGIN, axis, swing * phi);
      const frames = new Map();
      for (const end of folding) {
        // The side edge stays as far from the crease that rises as from the one that lies still
        const c1 = raise(end.c), c2 = end.mate.c, even = end.half === end.mate.half;
        const mid = add(c2, c1), len = Math.hypot(mid.x, mid.y, mid.z);
        let n = cross(c1, c2), e1 = end.edge;
        if (len > 1e-6 && Math.hypot(n.x, n.y, n.z) > 1e-6) {
          const a = Math.cos(end.half), b = Math.cos(end.mate.half), g = dot(c1, c2), gap = 1 - g * g;
          const flat = even ? scale(mid, Math.min(1, 2 * a / len) / len) : add(scale(c1, (a - b * g) / gap), scale(c2, (b - a * g) / gap));
          n = norm(n);
          if (dot(n, end.edge) * (even ? 1 : pace) < 0) n = scale(n, -1);
          e1 = add(flat, scale(n, Math.sqrt(Math.max(0, 1 - (even ? Math.min(1, 2 * a / len) ** 2 : dot(flat, flat))))));
        }
        frames.set(end, {
          wing: turnFrame(end.K, end.c, end.edge, c1, e1),
          mate: turnFrame(end.K, c2, end.edge, c2, e1),
        });
      }
      const outFaces = pieces.map(pc => {
        if (pc.role === 'still') return { pts: pc.pts, uvs: pc.uvs, layer: pc.layer, up: pc.up };
        const fr = pc.end && frames.get(pc.end)[pc.role];
        const place = fr ? fr.point : (p) => rotateAroundAxis(p, KL, axis, swing * phi);
        return {
          pts: pc.pts.map(place),
          uvs: pc.uvs,
          layer: !landed ? pc.layer : (pc.role === 'mate' ? pc.layer + lift * (pc.end.isOver ? 0.1 : -0.1)
            : (way > 0 ? lift * (maxL + (pc.role === 'core' ? 1 : 2)) : pc.layer - lift * (pc.role === 'core' ? 0.2 : 0.3))),
          up: landed ? pc.up : (fr ? fr.turn(pc.up) : raise(pc.up)),
          moving: true,
        };
      });
      for (const { k, isBack, uvs, layer, isOver } of twins) {
        const own = outFaces[k], isTurned = landed && dot(polyNormal(own.pts), polyNormal(pieces[k].pts)) < 0;
        outFaces.push({ ...own, pts: isBack ? [...own.pts].reverse() : own.pts, uvs, layer: landed && own.moving ? own.layer + (isOver !== isTurned ? 0.04 : -0.04) : layer });
      }
      return { faces: outFaces, guides, landed };
    };
    return finishTechnique(ply?.whole || baseState, move, creases, { plans: [{ above }], settle: angleDeg >= 179, checkSwing: way > 0 });
  };

  if (!pulled) return laid(1);
  const isCovered = () => faces.some((f, j) => !held.has(sheet[j]) && top.some(i => height(j) > height(i) && sheetsOverlap(f.pts, faces[i].pts)));
  const paces = folding.some(end => Math.abs(end.half - end.mate.half) > 1e-6) ? [1, -1] : [1];
  let done = null;
  for (const way of [1, -1]) {
    if (way < 0 && !isCovered()) break;
    for (const pace of paces) {
      const now = laid(way, pace);
      if (!done || !now.blocked) done = now;
      if (!done.blocked) return { ...done, gaveWay, sides: folding.length };
    }
  }
  return { ...done, gaveWay, sides: folding.length };
}

/** The ridges of flat paper by the line they lie on, longest first: { a, d, ridges: [{ i, j, a, b, m }] }, `m` pointing to where both sheets lie. */
function ridgeLines(faces) {
  const { c } = factsOf(faces), ridges = [], lines = [];
  jointsOf(faces).forEach((list, i) => {
    for (const [j, runs] of list) {
      for (const { a, b, len } of j > i ? runs : []) {
        if (len < 0.012) continue;
        const d = scale(sub(b, a), 1 / len), m = cross(Z_UP, d), [si, sj] = [i, j].map(k => Math.sign(dot(sub(c[k], a), m)));
        if (si === sj) ridges.push({ i, j, a, b, d, len, m: scale(m, si) });
      }
    }
  });
  for (const r of ridges.sort((p, q) => q.len - p.len)) {
    const line = lines.find(q => liesAlong(q, r));
    if (line) line.ridges.push(r); else lines.push({ a: r.a, d: r.d, ridges: [r] });
  }
  return lines;
}
const liesAlong = ({ a, d }, r) => [r.a, r.b].every(p => Math.abs(dot(sub(p, a), cross(Z_UP, d))) < 4e-3);

/** How high a sheet of flat paper lies, counted from below. */
const heightOf = (f) => (upOf(f).z < 0 ? -f.layer : f.layer);

/**
 * The creases that can still wander although other folds were made since: where a flap leaves the body
 * across one line, some of its sheets over the body and some under it, like the neck of a swan once the
 * body was folded in half. It cannot be folded back, but it can be drawn up: strips of paper on both sides
 * of the crease change over. For the sheet `held`, the smallest flap first, each as { at, dir, inward,
 * ends, pivot, bent, moving, pairs }: the crease with its ends, the side of it where all the paper lies,
 * the place where the ridge of the flap meets it, the angle there between flap and body (null if there is
 * no such place), the sheets of the flap and how they hang on the body.
 */
export function wanderingCreases(faces, held) {
  if (held < 0 || !isFlatPaper(faces)) return [];
  const joints = jointsOf(faces), lines = ridgeLines(faces), out = [];
  const sheets = flatSheets(faces); // (a strip that has changed over is still one with the sheet beside it)
  for (const line of lines) {
    const moving = new Set([held]);
    for (const k of moving) for (const [j, runs] of joints[k]) if (!runs.every(r => liesAlong(line, r))) moving.add(j);
    if (moving.size === faces.length) continue;
    const pairs = line.ridges.filter(r => moving.has(r.i) !== moving.has(r.j))
      .map(({ i, j, a, b, m }) => (moving.has(i) ? { own: i, body: j, a, b, m } : { own: j, body: i, a, b, m }));
    const isOver = pairs.map(q => heightOf(faces[q.own]) > heightOf(faces[q.body]));
    if (new Set(isOver).size < 2 || pairs.some(q => dot(q.m, pairs[0].m) < 0.99)) continue;
    // (a sheet that runs on flat across the line is held by it)
    if ([...moving].some(k => [...joints[k]].some(([j, runs]) => !moving.has(j) && runs.some(r => r.len >= 0.012 && !pairs.some(q => q.own === k && q.body === j))))) continue;
    const along = pairs.flatMap(q => [q.a, q.b]).map(p => dot(sub(p, line.a), line.d)), spot = (k) => add(line.a, scale(line.d, k));
    const ends = [spot(Math.min(...along)), spot(Math.max(...along))];
    // The ridges that join a sheet over the body to one under it, on the flap and on the body
    const backOf = (side) => {
      const [over, under] = [true, false].map(want => new Set(pairs.filter((_, k) => isOver[k] === want).map(q => sheets[q[side]])));
      return lines.flatMap(q => (q === line ? [] : q.ridges)).filter(({ i, j }) => [[i, j], [j, i]].some(([p, q]) => over.has(sheets[p]) && under.has(sheets[q]) && moving.has(p) === (side === 'own') && moving.has(q) === (side === 'own')))
        .map(({ a, b }) => (Math.abs(dot(sub(a, line.a), pairs[0].m)) < 4e-3 ? [a, b] : [b, a])).find(([a]) => Math.abs(dot(sub(a, line.a), pairs[0].m)) < 4e-3);
    };
    const [pivot, back] = backOf('own') || [], [root, rest] = backOf('body') || [];
    // (the angle between the backs of the two: how far the flap stands off the body)
    const bent = pivot && root && dist(pivot, root) < 0.012 ? Math.atan2(cross(sub(rest, root), sub(back, pivot)).z, dot(sub(rest, root), sub(back, pivot))) : null;
    out.push({ at: line.a, dir: line.d, inward: pairs[0].m, ends, pivot: pivot || null, bent, moving, pairs });
  }
  return out.sort((p, q) => p.moving.size - q.moving.size);
}

/**
 * That flap with its crease along another line: `o` lies on it, `n` points to the body. Every sheet is
 * still one piece: what lay between the two lines goes over to the other side, the flap turns along.
 * `ridge`: spots all along the crease in its new place.
 */
function creaseMoved(faces, { at, inward, moving, pairs }, o, n) {
  const mirror = (q, m) => (p) => sub(p, scale(m, 2 * dot(sub(p, q), m)));
  const across = mirror(at, inward), anew = mirror(o, n), turned = (p) => anew(across(p));
  // (on the flap, where it lies now, the new line runs like this)
  const seen = { o: across(o), n: sub(n, scale(inward, 2 * dot(n, inward))) };
  const cuts = faces.map((f, i) => {
    const cut = moving.has(i) ? cutAlong(f, seen.o, seen.n) : cutAlong(f, o, n);
    return moving.has(i) ? { goes: cut.ahead, stays: cut.behind, crease: cut.crease } : { goes: cut.behind, stays: cut.ahead, crease: cut.crease };
  });
  const joined = (a, b) => {
    let len = 0;
    forEachUVSeam(a, b, (e, lo, hi) => { len += dist(a.pts[e], a.pts[(e + 1) % a.pts.length]) * (hi - lo); });
    return len > 2e-3;
  };
  const gone = new Map();
  for (const { own, body } of pairs) {
    for (const [i, j] of [[own, body], [body, own]]) {
      if (cuts[i].goes && !gone.has(i) && joined(cuts[i].goes, faces[j])) gone.set(i, { height: heightOf(faces[j]), up: upOf(faces[j]) });
    }
  }
  const { n: facing } = factsOf(faces);
  for (const [i, { height, up }] of gone) {
    for (const j of jointsOf(faces)[i].keys()) {
      if (gone.has(j) || moving.has(j) !== moving.has(i) || !cuts[j].goes || !joined(cuts[i].goes, cuts[j].goes)) continue;
      // Behind a ridge the stack is counted the other way round over there
      const isRidge = uvTurn(faces[i]) * facing[i].z * uvTurn(faces[j]) * facing[j].z < 0;
      gone.set(j, { height: isRidge ? height - (heightOf(faces[j]) - heightOf(faces[i])) : height, up });
    }
  }
  const pieces = [], creases = [], ridge = [];
  const put = (part, place, height, up, isMoving) => pieces.push({ pts: place ? part.pts.map(place) : part.pts, uvs: part.uvs, layer: up.z < 0 ? -height : height, up, ...(isMoving ? { moving: true } : {}) });
  faces.forEach((f, i) => {
    const go = gone.get(i), isOwn = moving.has(i), height = heightOf(f), rest = go ? cuts[i].stays : f;
    if (rest) put(rest, isOwn ? turned : null, height, upOf(f), isOwn);
    if (!go) return;
    put(cuts[i].goes, isOwn ? across : anew, go.height, go.up, true);
    ridge.push(...pieces[pieces.length - 1].pts.filter(p => Math.abs(dot(sub(p, o), n)) < 1e-6));
    if (rest && cuts[i].crease) creases.push({ ...cuts[i].crease, type: (isOwn ? height > go.height : go.height > height) ? 'valley' : 'mountain' });
  });
  return { pieces, creases, ridge };
}

/** Which way round a sheet's outline runs on the unfolded paper. */
const uvTurn = ({ uvs }) => Math.sign(uvs.reduce((sum, p, i) => { const q = uvs[(i + 1) % uvs.length]; return sum + p.u * q.v - q.u * p.v; }, 0));

/**
 * A fold of a tip in which several sheets end, made with all of them instead of only those in front, or the other
 * way round, along the same crease. Null where that comes to the same. In the middle of the paper all of them are
 * those that end there; the first `lead` sheets in `heldWith` come along with the one in front as well.
 */
export function foldWithPile(baseState, step) {
  if (step.type === 'multiFold') {
    const others = (step.folds || []).map(({ foldType, ...own }) => foldWithPile(baseState, { ...own, type: foldType }));
    if (!others.length || !others.every(Boolean)) return null;
    const { was: _, ...pair } = step, both = { ...pair, folds: others.map(({ type, ...own }) => ({ ...own, foldType: type })) };
    return compilePlanarStep(baseState, both).blocked ? null : both;
  }
  const { targetLayer, seedPoint, was, pile, lead, ...fold } = step, { faces } = baseState;
  if (!step.heldUV || step.planeNormal || (step.type !== 'valley' && step.type !== 'mountain') || !isFlatPaper(faces)) return null;
  const mates = fold.heldWith || [], front = { ...fold, layerScope: step.type === 'mountain' ? 'bottom' : 'top' };
  let stays = [];
  const allThere = () => {
    const p1 = v3(step.p1[0], step.p1[1], 0), out = scale(cross(Z_UP, norm(sub(v3(step.p2[0], step.p2[1], 0), p1))), step.side >= 0 ? 1 : -1), tip = tipOfGrip(faces, step.heldUV);
    const also = mates.map(uv => findHeldFace(faces, uv)).filter(i => i >= 0), ending = tip && sheetsEndingAt(faces, step.heldUV, tip, out, { also, type: step.type });
    if (!ending) return { ...fold, layerScope: 'all', pile: true };
    stays = bodyBehind(faces, step.heldUV, tip, out, also).behind.map(({ face }) => face);
    return { ...front, pile: true, lead: mates.length, heldWith: [...mates, ...ending] };
  };
  const other = !pile ? allThere() : lead === undefined ? front : { ...front, heldWith: mates.slice(0, lead) };
  const lifted = (made) => {
    const { blocked, evaluate, movingBase } = compilePlanarStep(baseState, made);
    return { area: blocked ? 0 : poseOf(evaluate, 1).reduce((sum, f) => (f.moving ? sum + polyArea3D(f.pts) : sum), 0), moves: new Set(movingBase) };
  };
  const [mine, its] = [step, other].map(lifted), isSame = Math.abs(mine.area - its.area) <= Math.max(mine.area, its.area) * 0.08; // (a mere sliver more makes no difference)
  return its.area && !isSame && !stays.some(i => its.moves.has(i) && !mine.moves.has(i)) ? other : null;
}

/** The spot of the sheet that lies at `p` in the plane of this face. */
function spotAt(f, p) {
  const [a, b, c] = largestUVTriangle(f.uvs), A = f.pts[a], ab = sub(f.pts[b], A), ac = sub(f.pts[c], A), ap = sub(p, A);
  const bb = dot(ab, ab), cc = dot(ac, ac), bc = dot(ab, ac), det = bb * cc - bc * bc;
  if (det < 1e-12) return null;
  const s = (dot(ap, ab) * cc - dot(ap, ac) * bc) / det, t = (dot(ap, ac) * bb - dot(ap, ab) * bc) / det;
  return ['u', 'v'].map(k => f.uvs[a][k] + (f.uvs[b][k] - f.uvs[a][k]) * s + (f.uvs[c][k] - f.uvs[a][k]) * t);
}

const OTHER_SIDE = { valley: 'mountain', mountain: 'valley', top: 'bottom', bottom: 'top', front: 'behind', behind: 'front' };

/**
 * "Repeat behind", as folding books say: the fold just made with sheets at the front of a flat model, made with the like
 * sheets at its back as well, along the same crease and the other way round. Plain folds go at once (`multiFold`), others
 * one after the other (`inTurn`). Returns { step, compiled }, or null where nothing at the back is the same.
 */
export function repeatBehind(baseState, step) {
  const { faces } = baseState, { was: _, ...own } = step, isPair = step.type === 'multiFold' || step.type === 'inTurn';
  const isPlain = step.type === 'multiFold' || (!step.way && !step.pull && (step.type === 'valley' || step.type === 'mountain'));
  if (step.behind || step.isPrecrease || !isFlatPaper(faces)) return null;
  const middles = faces.map(f => polyCentroid(f.pts)), areas = faces.map(f => polyArea3D(f.pts));
  // The sheet of the same shape that lies as deep there from the back as this one from the front, or whatever lies so deep
  const likeAt = (uv) => {
    const i = findHeldFace(faces, uv), p = i >= 0 && spotInSpace(faces[i], ...uv);
    const pile = p ? faces.flatMap((f, j) => (pointInPolyXY(p.x, p.y, f.pts) ? [j] : [])).sort((a, b) => faces[b].layer - faces[a].layer) : [];
    const from = pile.length - 1 - pile.indexOf(i), alike = pile.filter(j => j !== i && dist(middles[i], middles[j]) < 0.02 && Math.abs(areas[i] - areas[j]) < areas[i] * 0.04);
    const j = alike.sort((a, b) => Math.abs(pile.indexOf(a) - from) - Math.abs(pile.indexOf(b) - from))[0] ?? pile[from];
    return j === undefined || j === i ? null : { uv: spotAt(faces[j], p), layer: faces[j].layer };
  };
  const twinOf = ({ label, labelEn, labelKo, technique, techniqueEn, techniqueKo, ...fold }) => {
    const at = fold.heldUV && !fold.planeNormal ? likeAt(fold.heldUV) : null, also = (fold.heldWith || []).map(likeAt);
    if (!at?.uv || !also.every(q => q?.uv)) return null;
    const twin = { ...fold, heldUV: at.uv, ...(fold.heldWith ? { heldWith: also.map(q => q.uv) } : {}), ...(Number.isFinite(fold.targetLayer) ? { targetLayer: at.layer } : {}) };
    for (const key of ['type', 'foldType', 'foldDir', 'layerScope', 'slip']) twin[key] &&= OTHER_SIDE[twin[key]] || twin[key];
    return twin;
  };
  const front = isPair ? step.folds || [] : [own], back = front.map(twinOf), n = front.length;
  if (!n || !back.every(Boolean)) return null;
  const { type, folds, foldDir, way, pull } = step, name = isPair ? Object.fromEntries(Object.entries(own).filter(([key]) => !/^(type|folds)$/.test(key))) : {};
  const both = isPlain
    ? { ...name, type: 'multiFold', behind: true, folds: [...front, ...back].map(({ type: kind, ...fold }) => ({ foldType: kind, ...fold })) }
    : { ...name, type: 'inTurn', behind: true, ...(foldDir ? { foldDir } : {}), ...(way ? { way } : {}), ...(pull ? { pull } : {}), folds: [...front, ...back] };
  const compiled = compilePlanarStep(baseState, both);
  if (compiled.blocked) return null;
  // It is the same only if it looks the same from behind, before and after, and no paper went along with both
  const moved = (k, at) => (isPlain ? poseOf(compiled.evaluate, at).filter(f => f.subFoldIdx === k) : poseOf(compiled.parts[k].compiled.evaluate, at)).filter(f => f.moving);
  const isSame = front.every((_, k) => [0, 1].every((at) => {
    const [mine, its] = [moved(k, at), moved(k + n, at)];
    return mine.length && its.length && twinGap(mine, its, null) <= (mine.length === its.length ? 0.08 : 0.02) && (isPlain || !uvPolySetsOverlap(mine.map(f => f.uvs), its.map(f => f.uvs)));
  }));
  return isSame ? { step: both, compiled } : null;
}

/**
 * Of the flaps that can be opened by themselves (`hints`), the one at the other side of the model that is just like
 * `mine`, like the wing behind a wing: whatever that one does, this one can do as well. Null without one.
 */
export function flapBehind(hints, mine) {
  const lookOf = ({ swing, evaluateUnfold }) => {
    const { deg = 0, maxDeg = 1, evaluate = evaluateUnfold } = swing || {};
    return { deg, at: (k) => {
      const progress = swing ? (60 + 60 * k) / maxDeg : 0.3 + 0.4 * k;
      let area = 0, sum = v3(0, 0, 0);
      if (progress > 1) return null;
      for (const f of evaluate(progress, { progress, bend: false }).faces) {
        const a = f.moving ? polyArea3D(f.pts) : 0;
        if (a) [area, sum] = [area + a, add(sum, scale(polyCentroid(f.pts), a))];
      }
      return area ? { area, mid: scale(sum, 1 / area) } : null;
    } };
  };
  const own = lookOf(mine), looks = [0, 1].map(own.at);
  if (!looks.every(Boolean)) return null;
  return hints.find((hint) => {
    if (hint.foldId === mine.foldId && hint.subFoldIdx === mine.subFoldIdx) return false;
    if (!hint.swing !== !mine.swing) return false;
    const its = lookOf(hint);
    return looks.every(({ area, mid }, k) => {
      const q = its.at(k);
      return q && Math.abs(q.area - area) < area * 0.08 && Math.hypot(q.mid.x - mid.x, q.mid.y - mid.y, q.mid.z + mid.z) < 0.05 && Math.abs(mid.z) > 0.02;
    });
  }) || null;
}

/**
 * The crease of a fold just made, folded another way: the tip pushed in between the sheets of its flap
 * ('inside'), wrapped around them ('outside'), its pocket or pockets opened and pressed flat ('squash'), the tip
 * slipped into a pocket that opens there ('slip'), or the flap turned in between the sheets where it lands ('tuck').
 * Only ways that take the same sheets and that real paper can go. Returns [{ way, step, compiled }].
 */
export const foldVariants = (baseState, step) => [...seekFoldVariants(baseState, step)].filter(Boolean);

/**
 * foldVariants, one attempt after the other: in a thick stack each may take a while. Yields null for a way that does
 * not go. `only`: just this way, a squash just the way `how` it is opened: {}, over its own hinge ({ onHinge: true }),
 * its flaps to the outside ({ spread: true }), or by the front sheet that goes there alone ({ front: true }); 'slip'
 * just into the pocket in 'front' of its flap or 'behind' it ({ slip }).
 */
export function* seekFoldVariants(baseState, step, only = '', how = null) {
  const { faces } = baseState;
  if ((step.type !== 'valley' && step.type !== 'mountain') || step.planeNormal || Math.abs(step.angleDeg ?? 180) < 179 || !isFlatPaper(faces)) return;
  const sheet = flatSheets(faces);
  const taken = (compiled) => new Set(poseOf(compiled.evaluate, 1).filter(f => f.moving).map(f => sheet[findHeldFace(faces, middleOfFace(f))]));
  const plain = compilePlanarStep(baseState, step);
  if (plain.blocked) return;
  const own = taken(plain), same = (compiled) => { const s = taken(compiled); return s.size === own.size && [...s].every(i => own.has(i)); };
  const found = new Set();
  const attempt = (way, type, isRight = () => true, opened = {}) => {
    if (only && way !== only) return null;
    const made = { ...step, type, foldDir: step.type, ...opened }, compiled = compilePlanarStep(baseState, made);
    if (compiled.blocked || !(opened.front || same(compiled)) || !isRight(compiled)) return null;
    found.add(way);
    return { way, step: made, compiled, how: opened };
  };
  // The corner in the hand, and whether it lies there where the hand has laid it
  const [hu, hv] = step.heldUV || [], inHand = faces[findHeldFace(faces, step.heldUV)], far = (q) => Math.hypot(q.u - hu, q.v - hv);
  const nearest = inHand?.uvs.reduce((m, q) => (far(q) < far(m) ? q : m)), corner = nearest && far(nearest) < 0.12 ? nearest : { u: hu, v: hv };
  const placeIn = ({ endState: { faces: now } }) => { const f = now[findHeldFace(now, step.heldUV)]; return f ? spotInSpace(f, corner.u, corner.v) : null; };
  const staysThere = (compiled) => { const [p, q] = [plain, compiled].map(placeIn); return !!p && !!q && dist(p, q) < 0.02; };
  if (own.size > 1) {
    // Where its sheets hang together all around the crease the tip is closed: pushing that in is a sink
    const p1 = v3(step.p1[0], step.p1[1], 0), n = cross(Z_UP, norm(sub(v3(step.p2[0], step.p2[1], 0), p1)));
    const id = faces.map((_, i) => i), root = (i) => (id[i] === i ? i : (id[i] = root(id[i])));
    let isClosed = false;
    jointsOf(faces).forEach((joint, i) => joint.forEach((runs, j) => {
      if (j < i || sheet[i] === sheet[j] || !own.has(sheet[i]) || !own.has(sheet[j])) return;
      for (const { a, b } of runs) {
        const da = dot(sub(a, p1), n), db = dot(sub(b, p1), n);
        if (da * db > 0 || Math.min(Math.abs(da), Math.abs(db)) < 2e-3) continue;
        if (root(sheet[i]) === root(sheet[j])) isClosed = true;
        id[root(sheet[i])] = root(sheet[j]);
      }
    }));
    yield attempt('inside', isClosed ? 'sink' : 'insideReverse');
    yield attempt('outside', 'outsideReverse');
    // (of two flaps that end side by side in the hand the front sheet of one is not meant)
    const at = inHand && spotInSpace(inHand, corner.u, corner.v), id0 = inHand && sheet[faces.indexOf(inHand)];
    const isPair = !!at && faces.some((f, i) => own.has(sheet[i]) && sheet[i] !== id0 && Math.abs(f.layer - inHand.layer) < 0.05 && f.pts.some(p => dist(p, at) < 0.012));
    const isDouble = own.size === 2, goes = ({ front, spread }) => (front ? !!at && !isPair : isDouble || (spread && own.size < 4));
    if (how) yield goes(how) && attempt('squash', 'squash', how.front ? staysThere : undefined, how);
    else {
      // Best of all the corner stays where the hand has laid it: there the tip opens alike to both sides, or it goes over its
      // own hinge, or the front sheet goes there alone and opens the pocket behind it. Failing that it opens as far as it can
      const known = {}, open = (opened, isRight) => {
        const got = goes(opened) && (known[Object.keys(opened)[0] || 'alike'] ??= attempt('squash', 'squash', undefined, opened) || false);
        return got && (!isRight || isRight(got.compiled)) ? got : null;
      };
      const isEven = (c) => !c.isAskew, tries = [
        [{}, c => isEven(c) && staysThere(c)], [{ onHinge: true }, staysThere], ...(isDouble ? [] : [[{ spread: true }]]), [{ front: true }, staysThere],
        [{}, isEven], [{ onHinge: true }], [{}], [{ spread: true }],
      ];
      let got = null;
      for (const [opened, isRight] of tries) if ((got = open(opened, isRight))) break;
      if (!got) found.delete('squash');
      yield got;
    }
  }
  // Slid into a pocket in one piece: every sheet turns the same way, and paper that lay still is under
  // the flap and hides some of it
  const isTuckedIn = ({ evaluate, endState }) => {
    const lies = poseOf(evaluate, 1), at = endState.faces, turns = new Set();
    lies.forEach((f, i) => lies.forEach((g, j) => {
      if (f.moving && !g.moving && facesShareUVSeam(f, g)) turns.add(Math.sign(at[i].layer - at[j].layer));
    }));
    return turns.size === 1 && lies.some((f, i) => f.moving && [1, -1].every(way => lies.some((g, j) => !g.moving
      && (at[j].layer - at[i].layer) * way > 0 && convexOverlapXY(f.pts, g.pts, 0.06))));
  };
  for (const slip of how?.slip ? [how.slip] : step.type === 'valley' ? ['front', 'behind'] : ['behind', 'front']) {
    if (!found.has('slip')) yield attempt('slip', 'tuck', isTuckedIn, { slip });
  }
  // ... or at least turned in between the sheets of the model
  if (step.type === 'valley' && !found.has('inside') && !found.has('slip')) yield attempt('tuck', 'tuck', isTuckedIn);
}

/**
 * seekFoldVariants for a fold made on both halves of a symmetric model at once (`multiFold`): the same way
 * for one half after the other.
 */
export function* seekPairVariants(baseState, step) {
  const { faces } = baseState, plain = compilePlanarStep(baseState, step);
  if (step.folds?.length !== 2 || plain.blocked || !isFlatPaper(faces)) return;
  const sheet = flatSheets(faces), lies = poseOf(plain.evaluate, 1);
  const halves = step.folds.map(({ foldType: type = 'valley', ...fold }, k) => {
    const p1 = v3(fold.p1[0], fold.p1[1], 0), beyond = scale(cross(Z_UP, norm(sub(v3(fold.p2[0], fold.p2[1], 0), p1))), fold.side >= 0 ? 1 : -1);
    const mine = [...new Set(lies.filter(f => f.moving && f.subFoldIdx === k).map(f => findHeldFace(faces, middleOfFace(f))))].filter(i => i >= 0);
    // It is held at its tip, by the sheet that shows there; the others it took along go along again
    const tips = mine.flatMap(i => faces[i].pts.map((p, n) => ({ i, n, far: dot(sub(p, p1), beyond) })));
    const most = Math.max(...tips.map(q => q.far)), over = (q) => faces[q.i].layer * (type === 'mountain' ? -1 : 1);
    const held = tips.filter(q => q.far > most - 0.02).sort((a, b) => over(b) - over(a))[0];
    if (!held) return null;
    const { uvs } = faces[held.i], c = uvPolyCentroid(uvs), at = uvs[held.n];
    const also = [...new Map(mine.filter(i => sheet[i] !== sheet[held.i]).map(i => [sheet[i], uvPolyCentroid(faces[i].uvs)])).values()];
    return { ...fold, type, foldDir: type, heldUV: [at.u + (c.u - at.u) * 0.03, at.v + (c.v - at.v) * 0.03], heldWith: also.map(q => [q.u, q.v]) };
  });
  if (!halves.every(Boolean)) return;
  const middle = (step.folds[0].p1[0] + step.folds[1].p1[0]) / 2, gap = (...both) => twinGap(...both.map(q => q.filter(f => f.moving)), middle);
  const most = gap(...[0, 1].map(k => lies.filter(f => f.subFoldIdx === k))) + 0.006; // (a model folded by hand is never quite even)
  const go = (base, half, way, how) => [...seekFoldVariants(base, half, way, way === 'squash' || way === 'slip' ? how : null)].find(Boolean);
  for (const one of seekFoldVariants(baseState, halves[0])) {
    yield null;
    if (!one) continue;
    // Both halves go the very same way. Where the other one cannot open like this one any more, both open another way
    const others = one.way === 'squash' ? [{ onHinge: true }, {}, { front: true }, { spread: true }].filter(q => Object.keys(q)[0] !== Object.keys(one.how)[0]) : [];
    for (const how of [one.how, ...others]) {
      const first = how === one.how ? one : go(baseState, halves[0], one.way, how), other = first && go(first.compiled.endState, halves[1], one.way, how);
      yield null;
      if (!other || gap(...[first, other].map(q => poseOf(q.compiled.evaluate, 1))) > most) continue;
      const both = { type: 'inTurn', foldDir: first.step.foldDir, folds: [first.step, other.step] };
      yield { way: one.way, step: both, compiled: compilePlanarStep(baseState, both) };
      break;
    }
  }
}

/**
 * How far is the flat paper `mine` from being the mirror image of `its` on the other side of the line x = `middle`, or
 * from lying right over it (`middle` null)? 0: it is.
 */
export function twinGap(mine, its, middle) {
  const [p, q] = [mine, its].map((faces) => {
    let a = 0, x = 0, y = 0; // area and centre of all of it
    for (const { pts } of faces) {
      const way = Math.sign(polyNormal(pts).z) || 1;
      pts.forEach((b, i) => {
        const c = pts[(i + 1) % pts.length], k = (b.x * c.y - c.x * b.y) * way * 0.5;
        a += k; x += ((b.x + c.x) / 3) * k; y += ((b.y + c.y) / 3) * k;
      });
    }
    return { a, x: x / (a || 1), y: y / (a || 1) };
  });
  return Math.max(Math.abs(p.a - q.a) / (Math.max(p.a, q.a) || 1), Math.hypot(middle === null ? p.x - q.x : p.x + q.x - 2 * middle, p.y - q.y));
}

/**
 * Prepare a single planar step on a base PaperState, returning a fast evaluator
 * function(t in [0,1], opts?) -> { faces, guides, creases } and the final end state.
 *
 * opts.progress — explicit fold progress in [0,1] (linear in angle, no easing);
 *                 used by direct-manipulation dragging so the flap tracks the finger.
 * opts.bend     — false disables the soft cylindrical paper bend near the hinge.
 */
function compilePlanarStepRaw(baseState, step) {
  const type = step.type;
  const paperHalf = Math.max(0.2, Math.max(baseState.width || 2, baseState.height || 2) * 0.5);
  // 0. IMPORTED CREASE PATTERN (.fold 2D crease lines without cutting/folding)
  if (type === 'creasePattern') {
    const imported = Array.isArray(step.creases)
      ? step.creases
          .filter(c => c && [c.u1, c.v1, c.u2, c.v2].every(Number.isFinite))
          .map(c => ({
            u1: Math.max(0, Math.min(1, c.u1)),
            v1: Math.max(0, Math.min(1, c.v1)),
            u2: Math.max(0, Math.min(1, c.u2)),
            v2: Math.max(0, Math.min(1, c.v2)),
            type: c.type === 'mountain' ? 'mountain' : 'valley',
            ...(c.isFlat ? { isFlat: true } : {}),
            imported: true,
          }))
      : [];
    const endState = clonePaperState(baseState);
    endState.creases = [...endState.creases, ...imported];
    const frozenFaces = baseState.faces;
    const frozenCreases = endState.creases;
    const frozenCuts = baseState.cuts || [];
    return {
      evaluate: () => ({ faces: frozenFaces, creases: frozenCreases, cuts: frozenCuts, guides: [] }),
      endState,
    };
  }

  // 1. FLIP (Turn paper over 180 deg around Y or X axis)
  if (type === 'flip') {
    const axis = step.axis === 'x' ? v3(1, 0, 0) : v3(0, 1, 0);
    const origin = v3(0, 0, 0);
    const evaluate = (t) => {
      const e = easeInOutCubic(t);
      const ang = Math.PI * e;
      const faces = baseState.faces.map(f => {
        const ru = rotUp(f, axis, ang);
        const rc = rotCreep(f, axis, ang);
        return {
          pts: f.pts.map(p => rotateAroundAxis(p, origin, axis, ang)),
          uvs: f.uvs,
          // Layer order is mirrored at the half-way point; negate `up` with it so the
          // physical stacking offset (layer * up) stays continuous.
          layer: e > 0.5 ? -f.layer : f.layer,
          up: e > 0.5 ? negUp(ru) : ru,
          ...(rc ? { creepShift: rc } : {}),
          ...roundAs(f, u => rotateAroundAxis(e > 0.5 ? negUp(u) : u, origin, axis, ang), e > 0.5),
        };
      });
      return {
        faces,
        creases: baseState.creases,
        guides: [],
      };
    };
    const endState = clonePaperState(baseState);
    endState.faces = endState.faces.map(f => {
      const rc = rotCreep(f, axis, Math.PI);
      return {
        pts: f.pts.map(p => {
          const rp = rotateAroundAxis(p, origin, axis, Math.PI);
          if (Math.abs(rp.z) < 1e-4) rp.z = 0;
          return rp;
        }),
        uvs: f.uvs,
        layer: -f.layer,
        up: negUp(rotUp(f, axis, Math.PI)),
        ...(rc ? { creepShift: rc } : {}),
        ...roundAs(f, u => rotateAroundAxis(negUp(u), origin, axis, Math.PI), true),
      };
    });
    compactLayers(endState.faces);
    return { evaluate, endState };
  }

  // 2. ROTATE (Rotate paper around Z axis)
  if (type === 'rotate') {
    const axis = v3(0, 0, 1);
    const origin = v3(0, 0, 0);
    const totalRad = ((step.angleDeg ?? 90) * Math.PI) / 180;
    const evaluate = (t) => {
      const ang = totalRad * easeInOutCubic(t);
      const faces = baseState.faces.map(f => {
        const rc = rotCreep(f, axis, ang);
        return {
          pts: f.pts.map(p => rotateAroundAxis(p, origin, axis, ang)),
          uvs: f.uvs,
          layer: f.layer,
          up: rotUp(f, axis, ang),
          ...(rc ? { creepShift: rc } : {}),
          ...roundAs(f, u => rotateAroundAxis(u, origin, axis, ang)),
        };
      });
      return { faces, creases: baseState.creases, guides: [] };
    };
    const endState = clonePaperState(baseState);
    endState.faces = endState.faces.map(f => {
      const rc = rotCreep(f, axis, totalRad);
      return {
        pts: f.pts.map(p => rotateAroundAxis(p, origin, axis, totalRad)),
        uvs: f.uvs,
        layer: f.layer,
        up: rotUp(f, axis, totalRad),
        ...(rc ? { creepShift: rc } : {}),
        ...roundAs(f, u => rotateAroundAxis(u, origin, axis, totalRad)),
      };
    });
    return { evaluate, endState };
  }

  // 3a. SEVERAL FOLDS IN ONE GO, but one after the other: what is done to one half of a symmetric model follows on the other
  if (type === 'inTurn') {
    const parts = [];
    let state = baseState;
    for (const own of step.folds || []) {
      const compiled = compilePlanarStep(state, own);
      if (compiled.blocked) return { ...standsStill(baseState), blocked: compiled.blocked };
      parts.push({ step: own, base: state, compiled });
      state = compiled.endState;
    }
    if (!parts.length) return standsStill(baseState);
    // (the creases of all the pleats to come are shown from the beginning)
    const lines = step.pleats ? step.folds.map(({ type: kind, p1: a, p2: b }) => ({ p1: v3(...a, 0), p2: v3(...b, 0), type: kind })) : null;
    return { evaluate: playInTurn(parts.map(q => q.compiled), lines), endState: state, parts, physicsNote: parts[0].compiled.physicsNote || '' };
  }

  // 3. MULTI-FOLD (Simultaneous independent folds, e.g. symmetric wings or corners)
  if (type === 'multiFold') {
    const isPrecrease = !!step.isPrecrease;
    const subFolds = step.folds || [];
    // Apply splits sequentially on a working list, tagging each face with its fold group index (-1 = stationary)
    let workFaces = baseState.faces.map((f, i) => ({
      pts: f.pts.map(p => ({ ...p })),
      uvs: f.uvs.map(u => ({ ...u })),
      layer: f.layer,
      up: upOf(f),
      ...(f.creepShift ? { creepShift: { ...f.creepShift } } : {}),
      foldIdx: -1,
      origIdx: i,
    }));
    const addedCreases = [];
    const guides = [];
    const foldInfos = [];
    let mfNote = '';
    let mfBlocked = '';

    subFolds.forEach((sf, fi) => {
      const p1 = v3(sf.p1[0], sf.p1[1], sf.p1[2] || 0);
      const p2 = v3(sf.p2[0], sf.p2[1], sf.p2[2] || 0);
      const axis = norm(sub(p2, p1));
      const planeNormal = sf.planeNormal
        ? norm(v3(sf.planeNormal[0], sf.planeNormal[1], sf.planeNormal[2]))
        : norm(cross(v3(0, 0, 1), axis)); // (-dy, dx, 0)
      const side = sf.side >= 0 ? 1 : -1;
      const fType = sf.foldType || 'valley';
      const angleDeg = Math.abs(sf.angleDeg ?? 180);
      const targetAngle = sf.rawAngleDeg !== undefined
        ? (sf.rawAngleDeg * Math.PI) / 180
        : ((fType === 'mountain' ? -1 : 1) * side) * (angleDeg * Math.PI) / 180;
      const sfScope = sf.layerScope || 'all';
      // xFilter picks one half of a symmetric model BEFORE the physical closure, so the
      // closure only grows from that half (and may still pull hinged paper across).
      const xPre = sf.xFilter ? (i) => {
        const c = polyCentroid(workFaces[i].pts);
        return !((sf.xFilter === 'pos' && c.x < -1e-4) || (sf.xFilter === 'neg' && c.x > 1e-4));
      } : null;
      const pinch = pinchOf(sf), motion = foldMotion(sfScope, fType);
      if (baseState.cutMasks?.length) noteSeams(workFaces, [...baseState.creases, ...addedCreases]);
      const eligible = filterLayerEligible(workFaces, side, p1, planeNormal, sfScope, sf.targetLayer ?? null, sf.seedPoint ?? null, motion, xPre, pinch);
      if (eligible.physicsNote && !mfNote) mfNote = eligible.physicsNote;
      // Paper that hangs on the flap in the hand and on its like on the other half cannot go both ways
      if (pinch && [...eligible].some(i => workFaces[i].foldIdx !== -1)) mfBlocked = 'cross';

      const free = new Set([...eligible].filter(i => workFaces[i].foldIdx === -1));
      const hingeInfo = (sf.rawAngleDeg !== undefined || sf.planeNormal)
        ? null
        : resolveFoldHinge(workFaces, free, p1, planeNormal, axis, side, sf.seedPoint ?? null, pinch ? findHeldFace(workFaces, pinch.uv) : -1);
      if (hingeInfo && hingeInfo.crossTilted.length) mfBlocked = 'cross';
      const sfTarget = sf.rawAngleDeg !== undefined
        ? targetAngle
        : ((fType === 'mountain' ? -1 : 1) * (hingeInfo ? hingeInfo.sign : side)) * (angleDeg * Math.PI) / 180;

      guides.push({ p1, p2, type: fType });
      foldInfos.push({
        origin: hingeInfo ? hingeInfo.origin : p1,
        axis: hingeInfo ? hingeInfo.axis : axis,
        targetAngle: sfTarget,
        raw: sf.rawAngleDeg !== undefined,
        isCreased: !!hingeInfo,
        fType,
        angleDeg,
        radialDir: hingeInfo ? hingeInfo.rdir : scale(planeNormal, side),
        planeN: hingeInfo ? hingeInfo.planeN : Z_UP,
        wayOf: countLike(hingeInfo),
        inward: !!pinch && motion.inward,
      });

      const nextWork = [];
      for (let i = 0; i < workFaces.length; i++) {
        const f = workFaces[i];
        if (f.foldIdx !== -1 || !eligible.has(i)) {
          nextWork.push(f);
          continue;
        }
        if (hingeInfo && !hingeInfo.isFamily(f)) {
          // Not in the creased plane: goes along whole (or stays) instead of being creased
          const c = polyCentroid(f.pts);
          if (dot(sub(c, p1), planeNormal) * side > 1e-5) {
            const h = hingeInfo.hingeFor(f);
            nextWork.push({ ...f, foldIdx: fi, hingeOrigin: h.origin, hingeAxis: h.axis });
          } else {
            nextWork.push(f);
          }
          continue;
        }
        const { pos, neg } = cutSheet(f, p1, planeNormal, side);
        const seg = extractCreaseSegmentUV(pos, neg, p1, planeNormal);
        if (seg) addedCreases.push({ ...seg, type: fType });

        const movingPoly = side > 0 ? pos : neg;
        const stayPoly = side > 0 ? neg : pos;
        if (stayPoly) {
          nextWork.push({ ...stayPoly, layer: f.layer, up: f.up, foldIdx: -1, origIdx: f.origIdx, ...(f.creepShift ? { creepShift: f.creepShift } : {}) });
        }
        if (movingPoly) {
          const hinge = hingeInfo ? hingeInfo.hingeFor(f) : computeFaceHinge(pos, neg, movingPoly, p1, planeNormal, axis);
          nextWork.push({ ...movingPoly, layer: f.layer, up: f.up, foldIdx: fi, origIdx: f.origIdx, hingeOrigin: hinge.origin, hingeAxis: hinge.axis, ...(f.creepShift ? { creepShift: f.creepShift } : {}) });
        }
      }
      workFaces = nextWork;
      const lifted = workFaces.filter(f => f.foldIdx === fi), span = spanOnCrease(lifted, p1, axis, planeNormal);
      if (!hingeInfo) markAxles(lifted, p1, axis);
      if (pinch && !lifted.length) mfBlocked = 'cross';
      if (span) guides[fi].span = span;
    });

    const isUneven = !baseState.faces.every(f => upOf(f).z > 0.999), ways = new Map();
    for (const info of foldInfos) {
      const own = workFaces.map(f => [f, isUneven ? info.wayOf(f) : 1]), at = own.map(([f, way]) => (way || 1) * f.layer);
      Object.assign(info, { max: Math.max(...at, 0), min: Math.min(...at, 0) });
      for (const [f, way] of own) if (foldInfos[f.foldIdx] === info) ways.set(f, way);
      if (!info.inward) continue;
      const layers = (isOwn) => at.filter((_, i) => isOwn(own[i][0].foldIdx)), mine = layers(k => foldInfos[k] === info), still = layers(k => k === -1);
      const [lo, hi] = [Math.min(...mine), Math.max(...mine)], next = info.fType === 'valley' ? Math.min(...still.filter(q => q > hi + 0.05)) : Math.max(...still.filter(q => q < lo - 0.05));
      if (Number.isFinite(next)) info.pocket = [lo, hi, next, info.fType === 'valley'];
    }

    // Per-face bend frames (each sub-fold bends around its own hinge)
    const mfMoving = workFaces.filter(f => f.foldIdx !== -1);
    // (`turned`: one flap goes its own way later on, what it meets there is seen then)
    const turns = step.turned ? foldInfos.map(() => ({ rank: 0, before: [] })) : takeTurns(mfMoving, foldInfos);
    const mfBendFrames = new Map(), mfReach = [];
    foldInfos.forEach((info, fi) => {
      const group = mfMoving.filter(f => f.foldIdx === fi);
      const prep = prepareBendFrames(group, info.origin, info.axis, info.radialDir, info.planeN || Z_UP);
      group.forEach((f, k) => mfBendFrames.set(f, prep.frames[k]));
      mfReach.push(prep.maxS);
    });
    const mfMaxS = Math.max(0, ...mfReach);
    const mfAbsTarget = Math.max(0, ...foldInfos.map(info => Math.abs(info.targetAngle)));

    const evaluate = (t, opts) => {
      let e;
      if (opts && Number.isFinite(opts.progress)) {
        e = Math.max(0, Math.min(1, opts.progress));
      } else if (isPrecrease) {
        if (t < 0.48) e = easeInOutCubic(t / 0.48);
        else if (t < 0.58) e = 1.0;
        else e = 1.0 - easeInOutCubic((t - 0.58) / 0.42);
      } else {
        e = easeInOutCubic(t);
      }
      // (shown by itself, what is repeated behind comes after what is folded in front)
      const inTurn = step.behind && !isPrecrease && !Number.isFinite(opts?.progress), first = foldInfos.length / 2;
      const goes = foldInfos.map((_, k) => (inTurn ? easeInOutCubic(Math.max(0, Math.min(1, t * 2 - (k < first ? 0 : 1)))) : e));
      // How far each flap has come: one that has to lie below another one goes ahead
      const parts = [], half = foldInfos.map(q => Math.max(1e-6, Math.abs(q.targetAngle) / Math.PI));
      turns.forEach(({ before }, k) => parts.push(opts?.apart ? goes[k] : before.reduce((m, b) => Math.max(m, Math.min(1, aheadOf(parts[b.other] * half[b.other], b) / half[k])), goes[k])));
      const bends = parts.map(k => resolveBend(opts, k, mfAbsTarget, { maxS: mfMaxS }, workFaces.length, mfMoving.length, paperHalf));
      const faces = [];
      for (const f of workFaces) {
        if (f.foldIdx === -1) {
          faces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up, ...(f.creepShift ? { creepShift: f.creepShift } : {}) });
          continue;
        }
        const info = foldInfos[f.foldIdx], part = parts[f.foldIdx], bend = bends[f.foldIdx];
        const { max, min } = info, under = turns[f.foldIdx].rank * (max - min + 1), way = ways.get(f), at = (way || 1) * f.layer;
        const ang = info.targetAngle * part;
        // (where it lies once it is over; from halfway on it counts as being there)
        const rests = info.angleDeg >= 165 && way !== 0, restacked = rests && part > 0.51;
        const lies = !rests ? 0 : way * (info.pocket ? slippedInto(at, ...info.pocket) : info.fType === 'valley' ? max + 1 + (max - at) + under : min - 1 - (at - min) - under);
        const layer = restacked ? lies : f.layer;
        const hOrigin = f.hingeOrigin || info.origin;
        const hAxis = f.hingeAxis || info.axis;
        const innerRank = under + (info.fType === 'valley' ? Math.max(0, max - at) : Math.max(0, at - min));
        let creepShift = rotCreep(f, hAxis, ang);
        if (restacked && innerRank > 0) {
          const pullMag = Math.min(0.012, innerRank * 0.0022);
          // After 180° fold, moving radial direction points toward the hinge opposite its final outward normal
          const rd = info.radialDir || scale(info.axis, 0);
          creepShift = addCreep(creepShift, rd.x * pullMag, rd.y * pullMag, (rd.z || 0) * pullMag);
        }
        // Flaps pressed flat (180°) re-stack on top/bottom of the same stack, keeping its direction;
        // partial folds carry their stacking direction along with the rotation
        const up = restacked ? upOf(f) : rotUp(f, hAxis, ang), raised = raisedBy(f, hAxis, rests ? lies + f.layer : 0);
        const frame = bend ? mfBendFrames.get(f) : null;
        if (frame) {
          // (all sheets of a flap roll as one: joined where they are joined, apart by no more than their thickness)
          const r = Math.min(bend.r, (mfReach[f.foldIdx] * 0.42) / Math.max(0.05, Math.abs(ang)));
          if (r * Math.abs(ang) >= 0.006) {
            for (const bf of bendFaceAroundHinge(f, frame, ang, r, bend.segs, layer, up, raised)) {
              bf.moving = true;
              bf.subFoldIdx = f.foldIdx;
              if (creepShift) bf.creepShift = creepShift;
              faces.push(bf);
            }
            continue;
          }
        }
        faces.push({
          pts: f.pts.map(p => rotateAroundAxis(p, hOrigin, hAxis, ang)),
          uvs: f.uvs,
          layer,
          up,
          raised: f.pts.map(() => raised(ang)),
          moving: true,
          subFoldIdx: f.foldIdx,
          ...(f.axle === undefined ? {} : { axle: f.axle }),
          ...(creepShift ? { creepShift } : {}),
        });
      }
      return {
        faces,
        creases: [...baseState.creases, ...addedCreases],
        guides: step.behind ? guides.slice(0, guides.length / 2) : guides, // (behind, the crease runs along the same line)
      };
    };

    let endState;
    if (isPrecrease) {
      endState = {
        faces: workFaces.map(f => ({
          pts: f.pts.map(p => ({ ...p })),
          uvs: f.uvs.map(u => ({ ...u })),
          layer: f.layer,
          ...(f.up ? { up: f.up } : {}),
          ...(f.creepShift ? { creepShift: { ...f.creepShift } } : {}),
        })),
        creases: [...baseState.creases, ...addedCreases],
        width: baseState.width,
        height: baseState.height,
        rotationDeg: baseState.rotationDeg,
      };
    } else {
      const finalEval = evaluate(1.0, { progress: 1, bend: false });
      endState = {
        faces: finalEval.faces.map(f => ({
          pts: f.pts.map(p => ({
            x: p.x,
            y: p.y,
            z: Math.abs(p.z) < 1e-4 ? 0 : p.z,
          })),
          uvs: f.uvs.map(u => ({ ...u })),
          layer: f.layer,
          ...(f.up ? { up: f.up } : {}),
          ...(f.creepShift ? { creepShift: { ...f.creepShift } } : {}),
        })),
        creases: [...baseState.creases, ...addedCreases],
        width: baseState.width,
        height: baseState.height,
        rotationDeg: baseState.rotationDeg,
      };
      leanAgainst(endState.faces, evaluate);
      compactLayers(endState.faces);
    }
    if (!mfBlocked && !step.turned && foldInfos.some(({ isCreased, origin, axis }, k) => isCreased && isTooThick(workFaces.filter(f => f.foldIdx === k), workFaces.filter(f => f.foldIdx < 0), origin, axis, cross(Z_UP, axis)))) mfBlocked = 'thick';
    if (!isPrecrease && !step.turned) {
      if (!mfBlocked && foldTears(evaluate)) mfBlocked = 'cross';
      if (!mfBlocked && !isFlatPaper(baseState.faces) && foldCollides(evaluate)) mfBlocked = 'collide';
      if (!mfBlocked && stackOrderBroken(endState.faces) && !stackOrderBroken(baseState.faces)) mfBlocked = 'collide';
      if (!mfBlocked && !isFlatPaper(endState.faces) && coversStandingFlap(endState.faces) && !coversStandingFlap(baseState.faces)) mfBlocked = 'collide';
      if (!mfBlocked && foldInfos.length > 1) {
        // Flaps that end up flat get past each other on the way. With standing paper that is not certain
        const pushed = foldInfos.some(q => q.pushed), looks = pushed || !isFlatPaper(baseState.faces) ? (pushed ? 48 : 10) : 1;
        for (let k = looks; k > looks * 0.15 && !mfBlocked; k--) {
          if (flapsCross(evaluate(k / looks, { progress: k / looks, bend: false }).faces)) mfBlocked = 'collide';
        }
      }
    }
    return { evaluate, endState, physicsNote: mfNote, blocked: mfBlocked, turns, angles: foldInfos.map(q => q.angleDeg), spans: guides.map(q => q.span || null) };
  }

  // 4. PLEAT / CRIMP FOLD (1-line parallel pleat OR 2-line custom width / angled crimp via step.q1, step.q2)
  if (type === 'pleat') {
    const p1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0);
    const p2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
    const axis = norm(sub(p2, p1));
    const planeNormal = step.planeNormal
      ? norm(v3(step.planeNormal[0], step.planeNormal[1], step.planeNormal[2]))
      : norm(cross(v3(0, 0, 1), axis));
    const hasCustomQ = Array.isArray(step.q1) && Array.isArray(step.q2);
    let q1, q2, side;
    if (hasCustomQ) {
      q1 = v3(step.q1[0], step.q1[1], step.q1[2] || 0);
      q2 = v3(step.q2[0], step.q2[1], step.q2[2] || 0);
      if (dot(sub(q2, q1), axis) < 0) {
        const tmp = q1; q1 = q2; q2 = tmp;
      }
      const qMid = scale(add(q1, q2), 0.5);
      const dQ = dot(sub(qMid, p1), planeNormal);
      side = Math.abs(dQ) > 1e-4 ? (dQ > 0 ? 1 : -1) : (step.side >= 0 ? 1 : -1);
    } else {
      side = step.side >= 0 ? 1 : -1;
      const offset = Math.max(0.08, Math.abs(step.offset ?? 0.25));
      const shiftVec = scale(planeNormal, side * offset);
      q1 = add(p1, shiftVec);
      q2 = add(p2, shiftVec);
    }
    const qAxisRaw = norm(sub(q2, q1));
    const refUpN = norm(cross(axis, planeNormal));
    let planeNormal2 = step.planeNormal2
      ? norm(v3(step.planeNormal2[0], step.planeNormal2[1], step.planeNormal2[2]))
      : (hasCustomQ ? norm(cross(Math.hypot(refUpN.x, refUpN.y, refUpN.z) > 0.5 ? refUpN : v3(0, 0, 1), qAxisRaw)) : planeNormal);
    if (dot(planeNormal2, planeNormal) < 0) planeNormal2 = scale(planeNormal2, -1);

    const angleDeg = Math.abs(step.angleDeg ?? 180);
    const isBackPleat = step.foldDir === 'mountain' || step.creaseType === 'mountain';
    const firstType = isBackPleat ? 'mountain' : 'valley';
    const secondType = isBackPleat ? 'valley' : 'mountain';
    const plScope = step.layerScope || 'all';
    const eligible = filterLayerEligible(baseState.faces, side, p1, planeNormal, plScope, step.targetLayer ?? null, step.seedPoint ?? null, {
      upward: !isBackPleat,
      inward: (plScope === 'top' && isBackPleat) || (plScope === 'bottom' && !isBackPleat),
    });

    const plHinge = resolveFoldHinge(baseState.faces, eligible, p1, planeNormal, axis, side, step.seedPoint ?? null);
    const h1o = plHinge ? plHinge.origin : p1;
    const hAx = plHinge ? plHinge.axis : axis;
    const offsetFallback = Math.max(0.08, Math.abs(step.offset ?? 0.25));
    let h2o = q1;
    let hAx2 = qAxisRaw;
    if (plHinge && !hasCustomQ) {
      h2o = add(plHinge.origin, scale(plHinge.rdir, offsetFallback));
      hAx2 = hAx;
    } else if (plHinge && hasCustomQ) {
      const pOnPlane = planesLinePoint(planeNormal2, dot(planeNormal2, q1), plHinge.planeN, dot(plHinge.planeN, h1o));
      let dL2 = cross(planeNormal2, plHinge.planeN);
      const dL2Len = Math.hypot(dL2.x, dL2.y, dL2.z);
      if (pOnPlane && dL2Len > 1e-6) {
        dL2 = scale(dL2, 1 / dL2Len);
        if (dot(dL2, qAxisRaw) < 0) dL2 = scale(dL2, -1);
        h2o = pOnPlane;
        hAx2 = dL2;
      }
    }
    const cut2 = h2o;
    const firstSign = (isBackPleat ? -1 : 1) * (plHinge ? plHinge.sign : side);
    const targetAng1 = firstSign * (angleDeg * Math.PI) / 180;
    const targetAng2 = -targetAng1;
    let plBlocked = plHinge && plHinge.crossTilted.length ? 'cross' : '';

    const pieces = []; // group: 0 = stationary, 1 = middle strip, 2 = far region
    const addedCreases = [];

    for (let i = 0; i < baseState.faces.length; i++) {
      const f = baseState.faces[i];
      if (!eligible.has(i)) {
        pieces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up, group: 0 });
        continue;
      }
      if (plHinge && !plHinge.isFamily(f)) {
        if (straddlesPlane(f, cut2, planeNormal2)) plBlocked = 'cross';
        const c = polyCentroid(f.pts);
        const g = dot(sub(c, p1), planeNormal) * side <= 1e-5 ? 0 : (dot(sub(c, cut2), planeNormal2) * side <= 0 ? 1 : 2);
        pieces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up, group: g, home: i });
        continue;
      }
      const s1 = cutSheet(f, p1, planeNormal, side);
      const seg1 = extractCreaseSegmentUV(s1.pos, s1.neg, p1, planeNormal);
      if (seg1) addedCreases.push({ ...seg1, type: firstType });

      const stay1 = side > 0 ? s1.neg : s1.pos;
      const move1 = side > 0 ? s1.pos : s1.neg;
      if (stay1) pieces.push({ ...stay1, layer: f.layer, up: f.up, group: 0, home: i });
      if (move1) {
        const s2 = cutSheet(move1, cut2, planeNormal2, side);
        const seg2 = extractCreaseSegmentUV(s2.pos, s2.neg, cut2, planeNormal2);
        if (seg2) addedCreases.push({ ...seg2, type: secondType });

        const midStrip = side > 0 ? s2.neg : s2.pos;
        const farRegion = side > 0 ? s2.pos : s2.neg;
        if (midStrip) pieces.push({ ...midStrip, layer: f.layer, up: f.up, group: 1, home: i });
        if (farRegion) pieces.push({ ...farRegion, layer: f.layer, up: f.up, group: 2, home: i });
      }
    }

    const maxAll = Math.max(...pieces.map(p => p.layer), 0);
    const minAll = Math.min(...pieces.map(p => p.layer), 0);
    // Both lines lie on the sheet, however high it is, and the second one goes along with the strip
    const onLine = (p, origin, along) => add(origin, scale(along, dot(sub(p, origin), along)));
    const first = [p1, p2].map(p => onLine(p, h1o, hAx)), second = [q1, q2].map(p => onLine(p, h2o, hAx2));

    const span = maxAll - minAll;
    // The strip lies upside down on the stack (or under it), the far part right side up beyond it
    const flatLanding = (pc) => (pc.group === 1
      ? (isBackPleat ? minAll - 1 - (pc.layer - minAll) : maxAll + 1 + (maxAll - pc.layer))
      : (isBackPleat ? minAll - 2 - span - (maxAll - pc.layer) : maxAll + 2 + span + (pc.layer - minAll)));
    const move = (t, opts) => {
      const e = progressOf(t, opts);
      const a1 = targetAng1 * e;
      const a2 = targetAng2 * e;
      const q1Moved = rotateAroundAxis(h2o, h1o, hAx, a1);
      const q2Moved = rotateAroundAxis(add(h2o, hAx2), h1o, hAx, a1);
      const hAx2Moved = norm(sub(q2Moved, q1Moved));
      const landed = e > 0.51 && angleDeg >= 165;

      const faces = pieces.map(pc => {
        if (pc.group === 0) {
          return { pts: pc.pts, uvs: pc.uvs, layer: pc.layer, up: pc.up };
        }
        const layer = landed ? flatLanding(pc) : pc.layer;
        if (pc.group === 1) {
          return {
            pts: pc.pts.map(p => rotateAroundAxis(p, h1o, hAx, a1)),
            uvs: pc.uvs,
            layer,
            up: landed ? upOf(pc) : rotUp(pc, hAx, a1),
            moving: true,
          };
        }
        const u1 = rotUp(pc, hAx, a1);
        const u2 = rotateAroundAxis(u1, ORIGIN, hAx2Moved, a2);
        const u2Len = Math.hypot(u2.x, u2.y, u2.z) || 1;
        return {
          pts: pc.pts.map(p => {
            const pMid = rotateAroundAxis(p, h1o, hAx, a1);
            return rotateAroundAxis(pMid, q1Moved, hAx2Moved, a2);
          }),
          uvs: pc.uvs,
          layer,
          up: (landed && !hasCustomQ) ? upOf(pc) : { x: u2.x / u2Len, y: u2.y / u2Len, z: u2.z / u2Len },
          moving: true,
        };
      });
      const [g1, g2] = second.map(p => rotateAroundAxis(p, h1o, hAx, a1));
      return { faces, guides: [{ p1: first[0], p2: first[1], type: firstType }, { p1: g1, p2: g2, type: secondType }], landed };
    };
    const zigzag = [];
    for (const [i, a] of pieces.entries()) {
      for (const [j, b] of pieces.entries()) {
        if (a.home !== b.home || a.group !== b.group + 1) continue;
        zigzag.push(isBackPleat ? [j, i] : [i, j]);
      }
    }
    const done = finishTechnique(baseState, move, addedCreases, { plans: [{ above: zigzag }], settle: angleDeg >= 179 });
    return { ...done, physicsNote: eligible.physicsNote || '', blocked: plBlocked || done.blocked };
  }

  // 4b. RABBIT-EAR FOLD (Exact closed-form Kawasaki 4-crease incenter fold on a corner / triangular flap)
  if (type === 'rabbitEar') {
    const p1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0);
    const p2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
    const axis = norm(sub(p2, p1));
    const planeNormal = step.planeNormal
      ? norm(v3(step.planeNormal[0], step.planeNormal[1], step.planeNormal[2]))
      : norm(cross(v3(0, 0, 1), axis));
    const side = step.side >= 0 ? 1 : -1;
    const isBack = step.foldDir === 'mountain';
    const reScope = step.layerScope || 'top';
    const eligible = selectLayerEligible(baseState.faces, side, p1, planeNormal, reScope, step.targetLayer ?? null, step.seedPoint ?? null);

    const stayFaces = [];
    const earUnits = [];
    const addedCreases = [];

    const moving = [];
    for (let i = 0; i < baseState.faces.length; i++) {
      const f = baseState.faces[i];
      if (!eligible.has(i)) {
        stayFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up });
        continue;
      }
      const { pos, neg } = cutSheet(f, p1, planeNormal, side);
      const movingPoly = side > 0 ? pos : neg;
      const stayPoly = side > 0 ? neg : pos;
      if (stayPoly) stayFaces.push({ ...stayPoly, layer: f.layer, up: f.up });
      if (movingPoly) moving.push({ ...movingPoly, layer: f.layer, up: f.up });
    }
    // Panels parted only by an old, flat crease are one corner of paper (a hole in it is made again when it is folded)
    const masks = baseState.cutMasks;
    for (const f of joinFlatPanels(moving, !!masks?.length)) {
      if (f.pts.length !== 3 || polyArea3D(f.pts) < 1e-3) {
        // Not a triangular corner/flap
        return {
          evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
          endState: clonePaperState(baseState),
          physicsNote: '',
          blocked: 'notTriangle',
        };
      }
      const P = f.pts;
      const U = f.uvs;
      let cIdx = 0, bestD = -1;
      for (let k = 0; k < 3; k++) {
        const d = Math.abs(dot(sub(P[k], p1), planeNormal));
        if (d > bestD) { bestD = d; cIdx = k; }
      }
      let A = P[(cIdx + 1) % 3], uvA = U[(cIdx + 1) % 3];
      let B = P[(cIdx + 2) % 3], uvB = U[(cIdx + 2) % 3];
      const C = P[cIdx], uvC = U[cIdx];

      const Nf = polyNormal([A, B, C]);
      const baseUp = f.up || Z_UP;
      const alignedN = dot(Nf, baseUp) >= 0 ? Nf : scale(Nf, -1);
      const upVec = isBack ? scale(alignedN, -1) : alignedN;
      if (dot(cross(sub(B, A), sub(C, A)), upVec) < 0) {
        const tP = A; A = B; B = tP;
        const tU = uvA; uvA = uvB; uvB = tU;
      }

      const a = dist(B, C), b = dist(C, A), c = dist(A, B);
      const perim = a + b + c;
      if (a < 1e-4 || b < 1e-4 || c < 1e-4) continue;
      const I = v3(
        (a * A.x + b * B.x + c * C.x) / perim,
        (a * A.y + b * B.y + c * C.y) / perim,
        (a * (A.z || 0) + b * (B.z || 0) + c * (C.z || 0)) / perim
      );
      const uvI = {
        u: (a * uvA.u + b * uvB.u + c * uvC.u) / perim,
        v: (a * uvA.v + b * uvB.v + c * uvC.v) / perim,
      };
      const tD = Math.max(0.02, Math.min(0.98, dot(sub(I, B), sub(C, B)) / (a * a)));
      const D = add(B, scale(sub(C, B), tD));
      const uvD = { u: uvB.u + tD * (uvC.u - uvB.u), v: uvB.v + tD * (uvC.v - uvB.v) };

      const valleyType = isBack ? 'mountain' : 'valley';
      const mtnType = isBack ? 'valley' : 'mountain';
      addedCreases.push(
        { u1: uvA.u, v1: uvA.v, u2: uvI.u, v2: uvI.v, type: valleyType },
        { u1: uvB.u, v1: uvB.v, u2: uvI.u, v2: uvI.v, type: valleyType },
        { u1: uvC.u, v1: uvC.v, u2: uvI.u, v2: uvI.v, type: valleyType },
        { u1: uvD.u, v1: uvD.v, u2: uvI.u, v2: uvI.v, type: mtnType }
      );
      earUnits.push({ A, B, C, D, I, uvA, uvB, uvC, uvD, uvI, layer: f.layer, up: f.up, upVec });
    }

    if (earUnits.length === 0) {
      return {
        evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
        endState: clonePaperState(baseState),
        physicsNote: '',
        blocked: 'notTriangle',
      };
    }

    const allL = baseState.faces.map(f => f.layer);
    const maxAll = allL.length ? Math.max(...allL) : 0;
    const minAll = allL.length ? Math.min(...allL) : 0;
    const maxPhi = (Math.min(180, Math.max(15, Math.abs(step.angleDeg ?? 180))) * Math.PI) / 180;
    const guides = earUnits.flatMap(u => [
      { p1: u.A, p2: u.I, type: isBack ? 'mountain' : 'valley' },
      { p1: u.B, p2: u.I, type: isBack ? 'mountain' : 'valley' },
      { p1: u.C, p2: u.I, type: isBack ? 'mountain' : 'valley' },
      { p1: u.D, p2: u.I, type: isBack ? 'valley' : 'mountain' },
    ]);

    const move = (t, opts) => {
      const e = progressOf(t, opts);
      const phiA = maxPhi * e;
      const restacked = e > 0.5 && maxPhi > 2.8;
      const outFaces = stayFaces.map(sf => ({ pts: sf.pts, uvs: sf.uvs, layer: sf.layer, up: sf.up }));

      earUnits.forEach((u, idx) => {
        const rA = norm(sub(u.A, u.I));
        const rB = norm(sub(u.B, u.I));
        const rC = norm(sub(u.C, u.I));
        const rD = norm(sub(u.D, u.I));
        const lenC = dist(u.C, u.I);
        const lenD = dist(u.D, u.I);
        const cosDIC = dot(rD, rC);

        const rCp = rotateAroundAxis(rC, ORIGIN, rA, -phiA);
        const P0 = scale(rB, dot(rB, rD));
        const P1 = sub(rD, P0);
        const P2 = cross(rB, rD);
        const K = cosDIC - dot(rCp, P0);
        const U0 = dot(rCp, P1);
        const V0 = dot(rCp, P2);
        const R = Math.hypot(U0, V0);
        let phiB = phiA;
        if (R > 1e-9) {
          const alpha = Math.atan2(V0, U0);
          const delta = Math.acos(Math.max(-1, Math.min(1, K / R)));
          const cand1 = ((alpha - delta) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          const cand2 = ((alpha + delta) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          // The four creases can move in two ways: in an ear the one at C goes the same way as those at A and B
          const upC = rotateAroundAxis(u.upVec, ORIGIN, rA, -phiA);
          const fit = (phi) => (phi > Math.PI + 1e-3 ? -Infinity : dot(rotateAroundAxis(rD, ORIGIN, rB, phi), upC) - 0.01 * Math.abs(phi - phiA));
          phiB = Math.min(Math.PI, fit(cand1) >= fit(cand2) ? cand1 : cand2);
        }
        const rDp = rotateAroundAxis(rD, ORIGIN, rB, phiB);
        const Cp = add(u.I, scale(rCp, lenC));
        const Dp = add(u.I, scale(rDp, lenD));

        const baseOff = idx * 4;
        const l1 = restacked ? (isBack ? minAll - 1 - baseOff : maxAll + 1 + baseOff) : u.layer;
        const l2 = restacked ? (isBack ? minAll - 2 - baseOff : maxAll + 2 + baseOff) : u.layer;
        const l3 = restacked ? (isBack ? minAll - 3 - baseOff : maxAll + 3 + baseOff) : u.layer;

        outFaces.push(
          { pts: [u.A, u.B, u.I], uvs: [u.uvA, u.uvB, u.uvI], layer: u.layer, up: u.up },
          { pts: [u.A, u.I, Cp], uvs: [u.uvA, u.uvI, u.uvC], layer: l1, up: u.up, moving: true },
          { pts: [u.B, Dp, u.I], uvs: [u.uvB, u.uvD, u.uvI], layer: l3, up: u.up, moving: true },
          { pts: [u.I, Dp, Cp], uvs: [u.uvI, u.uvD, u.uvC], layer: l2, up: u.up, moving: true }
        );
      });

      return { faces: applyCutMasks(outFaces, masks), guides, landed: restacked };
    };

    return finishTechnique(baseState, move, addedCreases, { settle: maxPhi > 3.12 });
  }

  // 4c. INSIDE REVERSE FOLD, OUTSIDE REVERSE FOLD & SINK FOLD (Branch-isolated multi-layer pocket tuck & wrap-over)
  if (type === 'insideReverse' || type === 'outsideReverse' || type === 'sink') {
    const p1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0);
    const p2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
    const axis = norm(sub(p2, p1));
    const planeNormal = step.planeNormal
      ? norm(v3(step.planeNormal[0], step.planeNormal[1], step.planeNormal[2]))
      : norm(cross(v3(0, 0, 1), axis));
    const side = step.side >= 0 ? 1 : -1;
    const angleDeg = Math.abs(step.angleDeg ?? 180);

    const selectBranchFacesForReverse = (faces, movingSide, origin, pNorm, seedPt) => {
      if (!seedPt) return new Set(faces.map((_, i) => i));
      const movingIdx = [];
      for (let i = 0; i < faces.length; i++) {
        const f = faces[i];
        let hasMov = false;
        for (const p of f.pts) {
          if (dot(sub(p, origin), pNorm) * movingSide > 2e-3) { hasMov = true; break; }
        }
        if (hasMov) movingIdx.push(i);
      }
      if (movingIdx.length === 0) return new Set();
      // Start from the sheet under the finger only: a neighbouring leg that merely touches this
      // one (the legs of a bird base) is a branch of its own
      let first = movingIdx[0], bestD = Infinity;
      for (const i of movingIdx) {
        const d = pointDistToPolySeed(seedPt, faces[i].pts);
        if (d < bestD - 1e-3 || (d < bestD + 1e-3 && faces[i].layer > faces[first].layer)) first = i;
        bestD = Math.min(bestD, d);
      }
      const branch = new Set([first]);
      const queue = [first];
      const movPartOf = (idx) => {
        const f = faces[idx];
        const nrm = scale(pNorm, movingSide);
        const o = add(origin, scale(nrm, 0.015));
        const { pos } = splitPolygonByPlane(f.pts, f.uvs, o, nrm);
        return pos ? pos.pts : null;
      };
      const movParts = new Map();
      for (const idx of movingIdx) movParts.set(idx, movPartOf(idx));
      const hasSharedUVOnMoving = (fa, fb) => {
        let len = 0;
        forEachUVSeam(fa, fb, (ei, lo, hi) => {
          const P = fa.pts[ei], Q = fa.pts[(ei + 1) % fa.pts.length];
          const at = (tt) => v3(P.x + (Q.x - P.x) * tt, P.y + (Q.y - P.y) * tt, (P.z || 0) + ((Q.z || 0) - (P.z || 0)) * tt);
          const A = at(lo), B = at(hi);
          if (dot(sub(A, origin), pNorm) * movingSide > 1e-3 || dot(sub(B, origin), pNorm) * movingSide > 1e-3) {
            len += dist(A, B);
          }
        });
        return len > 1e-3;
      };
      while (queue.length > 0) {
        const cur = queue.shift();
        const mpCur = movParts.get(cur);
        for (const cand of movingIdx) {
          if (branch.has(cand)) continue;
          const mpCand = movParts.get(cand);
          const overlapXY = mpCur && mpCand && convexOverlapXY(mpCur, mpCand, 0.008);
          if (overlapXY || hasSharedUVOnMoving(faces[cur], faces[cand])) {
            branch.add(cand);
            queue.push(cand);
          }
        }
      }
      return branch;
    };

    // Made from a fold by hand it takes the very sheets of that fold
    const inHand = step.heldUV ? sheetsOfFold(baseState.faces, step, side, p1, planeNormal) : null;
    const branchSet = inHand || selectBranchFacesForReverse(baseState.faces, side, p1, planeNormal, step.seedPoint ?? null);
    const hingeInfo = resolveFoldHinge(baseState.faces, branchSet, p1, planeNormal, axis, side, step.seedPoint ?? null);

    const stayFaces = [];
    const branchStayFaces = [];
    const moveFaces = [];
    const rawSegs = [];

    for (let i = 0; i < baseState.faces.length; i++) {
      const f = baseState.faces[i];
      if (!branchSet.has(i)) {
        stayFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up });
        continue;
      }
      if (hingeInfo && !hingeInfo.isFamily(f)) {
        const c = polyCentroid(f.pts);
        if (dot(sub(c, p1), planeNormal) * side > 1e-5) {
          const h = hingeInfo.hingeFor(f);
          moveFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up, hingeOrigin: h.origin, hingeAxis: h.axis, homeIdx: -1 });
        } else {
          const sf = { pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up };
          stayFaces.push(sf);
          branchStayFaces.push(sf);
        }
        continue;
      }
      const { pos, neg } = cutSheet(f, p1, planeNormal, side);
      const seg = extractCreaseSegmentUV(pos, neg, p1, planeNormal);
      if (seg) rawSegs.push({ seg, layer: f.layer });
      const movingPoly = side > 0 ? pos : neg;
      const stayPoly = side > 0 ? neg : pos;
      if (stayPoly) {
        const sf = { ...stayPoly, layer: f.layer, up: f.up };
        stayFaces.push(sf);
        branchStayFaces.push(sf);
      }
      if (movingPoly) {
        const hinge = hingeInfo ? hingeInfo.hingeFor(f) : computeFaceHinge(pos, neg, movingPoly, p1, planeNormal, axis);
        moveFaces.push({ ...movingPoly, layer: f.layer, up: f.up, hingeOrigin: hinge.origin, hingeAxis: hinge.axis, homeIdx: stayPoly ? stayFaces.length - 1 : -1 });
      }
    }

    // Count distinct layers in moveFaces; if >= 2 layers overlap, perform true pocket reverse / sink!
    const sortedMoveL = moveFaces.map(f => f.layer).sort((a, b) => a - b);
    let distinctCount = sortedMoveL.length ? 1 : 0;
    for (let i = 1, rep = sortedMoveL[0]; i < sortedMoveL.length; i++) {
      if (sortedMoveL[i] - rep > 0.55) { distinctCount++; rep = sortedMoveL[i]; }
    }

    if (distinctCount >= 2) {
      const isOutside = type === 'outsideReverse';
      const isFlatFold = angleDeg >= 179;
      const levels = [];
      for (const l of sortedMoveL) if (!levels.length || l - levels[levels.length - 1] > 0.55) levels.push(l);
      const levelOf = (f) => {
        let k = levels.length - 1;
        while (k > 0 && f.layer < levels[k] - 1e-6) k--;
        return k;
      };
      const baseSign = ((step.foldDir === 'mountain') ? -1 : 1) * (hingeInfo ? hingeInfo.sign : side);
      const targetAngle = baseSign * (angleDeg * Math.PI) / 180;
      const span = spanOnCrease(moveFaces, p1, axis, planeNormal), guides = [{ p1, p2, type: isOutside ? 'valley' : 'mountain', ...(span ? { span } : {}) }];
      const allLayers = baseState.faces.map(f => f.layer);
      const allMin = Math.min(...allLayers), allMax = Math.max(...allLayers);
      const ownLayers = moveFaces.map(f => f.layer), ownMin = Math.min(...ownLayers), ownMax = Math.max(...ownLayers);
      const nestPool = branchStayFaces.length > 0 ? branchStayFaces : stayFaces;
      // The body sheet each piece of the tip hangs on; where the line was creased before, the tip is
      // a panel of its own and its neighbour across the crease is that sheet
      const homes = moveFaces.map(f => (f.homeIdx >= 0 ? [f.homeIdx]
        : stayFaces.flatMap((sf, i) => (facesShareUVSeam(f, sf) ? [i] : []))));

      // The tip parts into a lower and an upper half. Every sheet folds onto its own other half,
      // so each half ends up in reversed order: outermost sheets meet in the middle of the nest
      // (inside reverse, sink) or wrap farthest around the body (outside reverse).
      const splitAt = (cut) => {
        const mid = (levels[cut - 1] + levels[cut]) / 2;
        const isUpper = (f) => levelOf(f) >= cut;
        let lo = -Infinity, hi = Infinity;
        for (const sf of nestPool) {
          if (sf.layer <= mid && sf.layer > lo) lo = sf.layer;
          if (sf.layer > mid && sf.layer < hi) hi = sf.layer;
        }
        if (!Number.isFinite(lo)) lo = levels[cut - 1] - 0.6;
        if (!Number.isFinite(hi)) hi = levels[cut] + 0.6;
        const n = levels.length;
        const layers = stayFaces.map(sf => sf.layer).concat(moveFaces.map(f => {
          const k = levelOf(f), up = isUpper(f);
          // (a flap in the hand wraps closely around itself, not around all that lies above and below)
          if (isOutside && inHand) return up ? ownMax + 0.9 * (n - k) / (n + 1) : ownMin - 0.9 * (k + 1) / (n + 1);
          if (isOutside) return up ? allMax + 1 + (n - 1 - k) : allMin - 1 - k;
          return lo + (hi - lo) * ((up ? cut + (n - 1 - k) : cut - 1 - k) + 1) / (n + 1);
        }));
        const above = [];
        moveFaces.forEach((f, m) => {
          const tip = stayFaces.length + m;
          for (const home of homes[m]) above.push(isUpper(f) === isOutside ? [tip, home] : [home, tip]);
        });
        return { cut, mid, isUpper, layers, above };
      };
      const offMiddle = ({ cut }) => Math.abs(cut - levels.length / 2);
      const plans = levels.slice(1).map((_, k) => splitAt(k + 1)).sort((a, b) => offMiddle(a) - offMiddle(b));
      // The hand opens the tip in its middle, or else at the only place where it gives way
      if (inHand) for (const plan of plans) plan.onlyWay = offMiddle(plan) > 0.5;
      const parts = plans[0];
      // Cheeks that share a ridge cannot be spread apart on the way
      const isJoined = moveFaces.some(a => !parts.isUpper(a) && moveFaces.some(b => parts.isUpper(b) && facesShareUVSeam(a, b)));

      const move = (t, opts) => {
        const e = progressOf(t, opts);
        const landed = isFlatFold && e > 0.5;
        const allowFlare = !isJoined && (!opts || opts.bend !== false);
        const outFaces = stayFaces.map(sf => ({ pts: sf.pts, uvs: sf.uvs, layer: sf.layer, up: sf.up }));

        for (const f of moveFaces) {
          const hOrigin = f.hingeOrigin || p1;
          const hAxis = f.hingeAxis || axis;
          const flare = (isOutside && allowFlare)
            ? (parts.isUpper(f) ? 1 : -1) * 0.25 * Math.sin(Math.PI * e) * baseSign
            : 0;
          const ang = targetAngle * e + flare;
          outFaces.push({
            pts: f.pts.map(p => rotateAroundAxis(p, hOrigin, hAxis, ang)),
            uvs: f.uvs,
            layer: f.layer,
            up: landed ? upOf(f) : rotUp(f, hAxis, ang),
            moving: true,
          });
        }
        return { faces: outFaces, guides, landed };
      };

      const creasesFor = (plan) => rawSegs.map(({ seg, layer }) => ({
        ...seg,
        type: ((layer > plan.mid) === isOutside) ? 'valley' : 'mountain',
      }));
      const done = finishTechnique(baseState, move, creasesFor, { plans, settle: isFlatFold, reason: 'pocketSmall' });
      if (hingeInfo && hingeInfo.crossTilted.length) done.blocked = 'cross';
      return done;
    }
    // If only 1 layer exists on `side`, fall through gracefully to standard Valley/Mountain fold
  }

  // A flap drawn to another place together with its crease, though that was folded long ago
  if (type === 'reangle') {
    const { faces } = baseState, [q1, q2] = (step.hinge || []).map(q => v3(q[0], q[1], 0));
    const o = v3(step.p1[0], step.p1[1], 0), axis = norm(sub(v3(step.p2[0], step.p2[1], 0), o));
    const farOff = ({ ends: [a, b] }) => (q1 && q2 ? Math.min(Math.max(dist(a, q1), dist(b, q2)), Math.max(dist(a, q2), dist(b, q1))) : 0);
    const crease = wanderingCreases(faces, findHeldFace(faces, step.heldUV)).filter(c => farOff(c) < 0.05).sort((a, b) => farOff(a) - farOff(b))[0];
    const { at, inward } = crease || {}, across = cross(Z_UP, axis), n = crease && (dot(across, inward) < 0 ? scale(across, -1) : across);
    const turn = crease ? Math.atan2(cross(inward, n).z, dot(inward, n)) : 0, aside = crease ? dot(sub(o, at), inward) : 0;
    if (!crease || (Math.abs(turn) < 2e-3 && Math.abs(aside) < 2e-3)) {
      return { evaluate: () => ({ faces, creases: baseState.creases, guides: [] }), endState: clonePaperState(baseState), physicsNote: '', blocked: 'notFlap' };
    }
    // The crease wanders about the place where the two lines meet, or straight across
    const hub = Math.abs(turn) > 1e-3 ? add(o, scale(axis, -dot(sub(o, at), inward) / dot(axis, inward))) : null;
    const lineAt = (e) => (hub ? [hub, rotateAroundAxis(inward, ORIGIN, Z_UP, turn * e)] : [add(at, scale(inward, aside * e)), inward]);
    const { creases, ridge } = creaseMoved(faces, crease, ...lineAt(1)), along = ridge.map(p => dot(sub(p, o), axis));
    const guides = ridge.length ? [{ p1: add(o, scale(axis, Math.min(...along) - 0.04)), p2: add(o, scale(axis, Math.max(...along) + 0.04)), type: 'valley' }] : [];
    const move = (t, opts) => {
      const e = progressOf(t, opts);
      if (e < 1e-3) return { faces: faces.map((f, i) => ({ ...f, ...(crease.moving.has(i) ? { moving: true } : {}) })), guides, landed: false };
      return { faces: creaseMoved(faces, crease, ...lineAt(e)).pieces, guides, landed: e > 0.999 };
    };
    // It keeps its place in the stack: what lies over it, under it or between its sheets stays there …
    const done = finishTechnique(baseState, move, creases, { settle: false, checkSwing: false });
    // … and may not be in the way before it gets there, either (the first hair's breadth tells nothing)
    const far = hub ? Math.abs(turn) : Math.abs(aside) * 2, n0 = Math.max(4, Math.ceil(far / 0.13));
    const onTheWay = Array.from({ length: n0 }, (_, i) => i / n0).concat(0.1).filter(p => far * p > 0.012);
    if (!done.blocked && !stackOrderBroken(faces) && onTheWay.some(p => stackOrderBroken(move(p, { progress: p, bend: false }).faces))) done.blocked = 'collide';
    return done;
  }

  // The end of a box goes up between its walls, and over them if it is long enough
  if (type === 'wall') {
    const p1 = v3(step.p1[0], step.p1[1], 0), p2 = v3(step.p2[0], step.p2[1], 0), axis = norm(sub(p2, p1));
    return raiseWall(baseState, {
      o: p1, axis, outward: scale(cross(Z_UP, axis), step.side >= 0 ? 1 : -1), lift: step.foldDir === 'mountain' ? -1 : 1, over: !!step.over, progressOf,
      guides: [{ p1, p2, type: step.foldDir === 'mountain' ? 'mountain' : 'valley' }],
    });
  }

  // A single sheet pulled further than it folds alone: the paper joined to its sides folds in with it
  // (`front`: of the sheets a fold took along only the one in the hand goes there)
  if ((type === 'petal' || type === 'squash') && (step.pull || step.front)) {
    const p1 = v3(step.p1[0], step.p1[1], 0), axis = norm(sub(v3(step.p2[0], step.p2[1], 0), p1));
    const planeNormal = cross(Z_UP, axis), side = step.side >= 0 ? 1 : -1;
    const open = (ply) => {
      const state = ply?.state || baseState, { faces } = state, held = findHeldFace(faces, step.heldUV);
      if (held < 0 || !isFlatPaper(faces)) return null;
      const also = step.front ? [] : (step.heldWith || []).map(uv => findHeldFace(faces, uv)).filter(i => i >= 0);
      return petalPocket(state, {
        p1, axis, inward: scale(planeNormal, side), lift: step.foldDir === 'mountain' ? -1 : 1, angleDeg: Math.abs(step.angleDeg ?? 180),
        eligible: new Set([held, ...also].flatMap(i => [...selectHeldPaper(faces, i, side, p1, planeNormal, 'top')])), progressOf, ply,
        pulled: { held, also, spot: spotInSpace(faces[held], step.heldUV[0], step.heldUV[1]) || p1 },
      });
    };
    let opened = null;
    if (step.plies !== 2) opened = open(null);
    else for (const ply of singlePlies(baseState, findHeldFace(baseState.faces, step.heldUV)).slice(0, 2)) {
      const now = open(ply);
      if (now && (!opened || !now.blocked)) opened = now;
      if (opened && !opened.blocked) break;
    }
    return opened || {
      evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
      endState: clonePaperState(baseState), physicsNote: '', blocked: type === 'petal' ? 'notPetal' : 'notSquash',
    };
  }

  // 4d. SQUASH FOLD (Open & flatten top layer of a 2+ layer pocket while keeping lower layers flat)
  if (type === 'squash') {
    const p1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0);
    const p2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
    const axis = norm(sub(p2, p1));
    const planeNormal = step.planeNormal
      ? norm(v3(step.planeNormal[0], step.planeNormal[1], step.planeNormal[2]))
      : norm(cross(v3(0, 0, 1), axis));
    const side = step.side >= 0 ? 1 : -1;
    const angleDeg = Math.abs(step.angleDeg ?? 180);
    if (step.heldUV) {
      return (step.spread ? openSleeve : openSquash)(baseState, {
        p1, axis, inward: scale(planeNormal, side), lift: step.foldDir === 'mountain' ? -1 : 1, angleDeg, seed: null, progressOf,
        guides: [{ p1, p2, type: 'valley' }], among: sheetsOfFold(baseState.faces, step, side, p1, planeNormal), onHinge: !!step.onHinge,
      }) || {
        evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
        endState: clonePaperState(baseState), physicsNote: '', blocked: 'notSquash',
      };
    }
    const allIdx = new Set(baseState.faces.map((_, i) => i));
    const hingeInfo = resolveFoldHinge(baseState.faces, allIdx, p1, planeNormal, axis, side, step.seedPoint ?? null);

    const stayFaces = [];
    const moveFaces = [];
    const addedCreases = [];
    for (let i = 0; i < baseState.faces.length; i++) {
      const f = baseState.faces[i];
      if (hingeInfo && !hingeInfo.isFamily(f)) {
        const c = polyCentroid(f.pts);
        if (dot(sub(c, p1), planeNormal) * side > 1e-5) {
          const h = hingeInfo.hingeFor(f);
          moveFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up, hingeOrigin: h.origin, hingeAxis: h.axis });
        } else {
          stayFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up });
        }
        continue;
      }
      const { pos, neg } = cutSheet(f, p1, planeNormal, side);
      const seg = extractCreaseSegmentUV(pos, neg, p1, planeNormal);
      if (seg) addedCreases.push({ ...seg, type: 'valley' });
      const movingPoly = side > 0 ? pos : neg;
      const stayPoly = side > 0 ? neg : pos;
      if (stayPoly) stayFaces.push({ ...stayPoly, layer: f.layer, up: f.up });
      if (movingPoly) {
        const hinge = hingeInfo ? hingeInfo.hingeFor(f) : computeFaceHinge(pos, neg, movingPoly, p1, planeNormal, axis);
        moveFaces.push({ ...movingPoly, layer: f.layer, up: f.up, hingeOrigin: hinge.origin, hingeAxis: hinge.axis });
      }
    }

    const sortedMoveL = moveFaces.map(f => f.layer).sort((a, b) => a - b);
    let distinctCount = sortedMoveL.length ? 1 : 0;
    for (let i = 1, rep = sortedMoveL[0]; i < sortedMoveL.length; i++) {
      if (sortedMoveL[i] - rep > 0.55) { distinctCount++; rep = sortedMoveL[i]; }
    }

    if (distinctCount >= 2) {
      const moveMin = sortedMoveL[0];
      const moveMax = sortedMoveL[sortedMoveL.length - 1];
      const topMove = moveFaces.filter(f => f.layer >= moveMax - 0.55);
      const lowMove = moveFaces.filter(f => f.layer < moveMax - 0.55);
      const maxAll = Math.max(...baseState.faces.map(f => f.layer), moveMax);
      const baseSign = ((step.foldDir === 'mountain') ? -1 : 1) * (hingeInfo ? hingeInfo.sign : side);
      const targetAngle = baseSign * (angleDeg * Math.PI) / 180;
      const guides = [{ p1, p2, type: 'valley' }];

      const move = (t, opts) => {
        const e = progressOf(t, opts);
        const landed = e > 0.51 && angleDeg >= 165;
        const outFaces = stayFaces.concat(lowMove).map(sf => ({ pts: sf.pts, uvs: sf.uvs, layer: sf.layer, up: sf.up }));
        for (const f of topMove) {
          const hOrigin = f.hingeOrigin || p1;
          const hAxis = f.hingeAxis || axis;
          const ang = targetAngle * e;
          outFaces.push({
            pts: f.pts.map(p => rotateAroundAxis(p, hOrigin, hAxis, ang)),
            uvs: f.uvs,
            layer: landed ? maxAll + 1 + (f.layer - moveMin) : f.layer,
            up: landed ? upOf(f) : rotUp(f, hAxis, ang),
            moving: true,
          });
        }
        return { faces: outFaces, guides, landed };
      };
      // A top sheet whose tip is free simply folds over; a tip that is joined to the sheet below
      // has to open like a pocket
      const plain = finishTechnique(baseState, move, addedCreases, { settle: angleDeg >= 179 });
      if (hingeInfo && hingeInfo.crossTilted.length) plain.blocked = 'cross';
      if (!plain.blocked) return plain;
      const opened = openSquash(baseState, {
        p1, axis, inward: scale(planeNormal, side), lift: step.foldDir === 'mountain' ? -1 : 1,
        angleDeg, seed: step.seedPoint ?? null, progressOf, guides,
      });
      if (opened && !opened.blocked) return opened;
      if (plain.blocked === 'tear') plain.blocked = 'notSquash';
      return plain;
    }
    // If only 1 layer exists on `side`, fall through gracefully to standard Valley/Mountain fold
  }

  // 4e. PETAL FOLD (Single-triangle rigid petal OR multi-triangle Bird-Base diamond petal fold)
  if (type === 'petal') {
    const p1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0);
    const p2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
    const axis = norm(sub(p2, p1));
    const planeNormal = step.planeNormal
      ? norm(v3(step.planeNormal[0], step.planeNormal[1], step.planeNormal[2]))
      : norm(cross(v3(0, 0, 1), axis));
    const side = step.side >= 0 ? 1 : -1;
    const isBack = step.foldDir === 'mountain';
    const angleDeg = Math.abs(step.angleDeg ?? 180);
    const ptScope = step.layerScope || 'top';
    const eligible = selectLayerEligible(baseState.faces, side, p1, planeNormal, ptScope, step.targetLayer ?? null, step.seedPoint ?? null);

    const stayFaces = [];
    const petalUnits = [];
    const addedCreases = [];
    const splitMoving = [];

    for (let i = 0; i < baseState.faces.length; i++) {
      const f = baseState.faces[i];
      if (!eligible.has(i)) {
        stayFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up });
        continue;
      }
      const { pos, neg } = cutSheet(f, p1, planeNormal, side);
      const movingPoly = side > 0 ? pos : neg;
      const stayPoly = side > 0 ? neg : pos;
      if (stayPoly) stayFaces.push({ ...stayPoly, layer: f.layer, up: f.up });
      if (movingPoly && polyArea3D(movingPoly.pts) >= 1e-4) {
        splitMoving.push({ ...movingPoly, layer: f.layer, up: upOf(f) });
      }
    }

    const petal = petalPocket(baseState, {
      p1, axis, inward: scale(planeNormal, side), lift: isBack ? -1 : 1, angleDeg, eligible, progressOf,
    });
    if (petal) return petal;

    // A single loose corner has no folded sides to bring in. Works saved with the old approximation
    // of it still show it, but it can no longer be added.
    for (const movingPoly of splitMoving) {
      if (movingPoly.pts.length !== 3 || polyArea3D(movingPoly.pts) < 1e-3) {
        return {
          evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
          endState: clonePaperState(baseState),
          physicsNote: '',
          blocked: 'notPetal',
        };
      }
      const P = movingPoly.pts;
      const U = movingPoly.uvs;
      let cIdx = 0, bestD = -1;
      for (let k = 0; k < 3; k++) {
        const d = Math.abs(dot(sub(P[k], p1), planeNormal));
        if (d > bestD) { bestD = d; cIdx = k; }
      }
      const A = P[(cIdx + 1) % 3], uvA = U[(cIdx + 1) % 3];
      const B = P[(cIdx + 2) % 3], uvB = U[(cIdx + 2) % 3];
      const C = P[cIdx], uvC = U[cIdx];

      const P1 = lerp3(A, B, 0.28);
      const P2 = lerp3(A, B, 0.72);
      const uvP1 = { u: uvA.u + (uvB.u - uvA.u) * 0.28, v: uvA.v + (uvB.v - uvA.v) * 0.28 };
      const uvP2 = { u: uvA.u + (uvB.u - uvA.u) * 0.72, v: uvA.v + (uvB.v - uvA.v) * 0.72 };

      const baseUp = movingPoly.up || Z_UP;
      const Nf = polyNormal([A, B, C]);
      const upVec = isBack ? scale(dot(Nf, baseUp) >= 0 ? Nf : scale(Nf, -1), -1) : (dot(Nf, baseUp) >= 0 ? Nf : scale(Nf, -1));

      const leftAxis = norm(sub(P1, C));
      const rightAxis = norm(sub(P2, C));
      const baseAxis = norm(sub(B, A));

      const testL = rotateAroundAxis(A, C, leftAxis, 0.1);
      const sL = dot(sub(testL, A), upVec) >= 0 ? 1 : -1;
      const testR = rotateAroundAxis(B, C, rightAxis, 0.1);
      const sR = dot(sub(testR, B), upVec) >= 0 ? 1 : -1;
      const testC = rotateAroundAxis(C, A, baseAxis, 0.1);
      const sBase = dot(sub(testC, C), upVec) >= 0 ? 1 : -1;

      addedCreases.push(
        { u1: uvA.u, v1: uvA.v, u2: uvB.u, v2: uvB.v, type: isBack ? 'mountain' : 'valley' },
        { u1: uvC.u, v1: uvC.v, u2: uvP1.u, v2: uvP1.v, type: isBack ? 'mountain' : 'valley' },
        { u1: uvC.u, v1: uvC.v, u2: uvP2.u, v2: uvP2.v, type: isBack ? 'mountain' : 'valley' }
      );
      petalUnits.push({ A, B, C, P1, P2, uvA, uvB, uvC, uvP1, uvP2, leftAxis, rightAxis, baseAxis, sL, sR, sBase, layer: movingPoly.layer, up: upOf(movingPoly) });
    }

    if (petalUnits.length > 0) {
      const maxAll = Math.max(...baseState.faces.map(f => f.layer), 0);
      const minAll = Math.min(...baseState.faces.map(f => f.layer), 0);
      const guides = [{ p1, p2, type: isBack ? 'mountain' : 'valley' }];
      const evaluate = (t, opts) => {
        const e = progressOf(t, opts);
        const wingAng = Math.PI * Math.min(1, e * 1.25);
        const liftAng = (angleDeg * Math.PI / 180) * e;
        const restacked = e > 0.51;
        const outFaces = stayFaces.map(sf => ({ pts: sf.pts, uvs: sf.uvs, layer: sf.layer, up: sf.up }));

        petalUnits.forEach((u, idx) => {
          const rotBase = (pt) => rotateAroundAxis(pt, u.A, u.baseAxis, u.sBase * liftAng);
          const Aw = rotateAroundAxis(u.A, u.C, u.leftAxis, u.sL * wingAng);
          const Bw = rotateAroundAxis(u.B, u.C, u.rightAxis, u.sR * wingAng);

          const baseOff = idx * 4;
          const lCore = restacked ? (isBack ? minAll - 1 - baseOff : maxAll + 1 + baseOff) : u.layer;
          const lLeft = restacked ? (isBack ? minAll - 2 - baseOff : maxAll + 2 + baseOff) : u.layer + 0.1;
          const lRight = restacked ? (isBack ? minAll - 3 - baseOff : maxAll + 3 + baseOff) : u.layer + 0.2;

          outFaces.push(
            { pts: [u.P1, u.P2, u.C].map(rotBase), uvs: [u.uvP1, u.uvP2, u.uvC], layer: lCore, up: u.up, moving: true },
            { pts: [Aw, u.P1, u.C].map(rotBase), uvs: [u.uvA, u.uvP1, u.uvC], layer: lLeft, up: u.up, moving: true },
            { pts: [u.P2, Bw, u.C].map(rotBase), uvs: [u.uvP2, u.uvB, u.uvC], layer: lRight, up: u.up, moving: true }
          );
        });
        return { faces: outFaces, creases: [...baseState.creases, ...addedCreases], guides };
      };

      const endEval = evaluate(1.0, { progress: 1, bend: false });
      const endState = {
        faces: endEval.faces.map(f => ({
          pts: f.pts.map(p => ({ x: p.x, y: p.y, z: Math.abs(p.z) < 1e-4 ? 0 : p.z })),
          uvs: f.uvs.map(u => ({ ...u })),
          layer: f.layer,
          ...(f.up ? { up: f.up } : {}),
        })),
        creases: [...baseState.creases, ...addedCreases],
        width: baseState.width,
        height: baseState.height,
        rotationDeg: baseState.rotationDeg,
      };
      compactLayers(endState.faces);
      return { evaluate, endState, physicsNote: '', blocked: 'notPetal' };
    }
    return {
      evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
      endState: clonePaperState(baseState),
      physicsNote: '',
      blocked: 'notPetal',
    };
  }

  // 4f. POCKET TUCK / LOCK FOLD (Slide a moving flap strictly inside an overlapping 2+ layer pocket)
  if (type === 'tuck') {
    const p1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0);
    const p2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
    const axis = norm(sub(p2, p1));
    const planeNormal = step.planeNormal
      ? norm(v3(step.planeNormal[0], step.planeNormal[1], step.planeNormal[2]))
      : norm(cross(v3(0, 0, 1), axis));
    const side = step.side >= 0 ? 1 : -1;
    const angleDeg = Math.abs(step.angleDeg ?? 180);
    const tuckScope = step.layerScope || 'top';
    const eligible = step.heldUV ? sheetsOfFold(baseState.faces, step, side, p1, planeNormal)
      : filterLayerEligible(baseState.faces, side, p1, planeNormal, tuckScope, step.targetLayer ?? null, step.seedPoint ?? null, { upward: true, inward: false });
    const hingeInfo = resolveFoldHinge(baseState.faces, eligible, p1, planeNormal, axis, side, step.seedPoint ?? null);

    const stayFaces = [];
    const moveFaces = [];
    const addedCreases = [];
    for (let i = 0; i < baseState.faces.length; i++) {
      const f = baseState.faces[i];
      if (!eligible.has(i)) {
        stayFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up });
        continue;
      }
      const { pos, neg } = cutSheet(f, p1, planeNormal, side);
      const seg = extractCreaseSegmentUV(pos, neg, p1, planeNormal);
      if (seg) addedCreases.push({ ...seg, type: 'valley' });
      const movingPoly = side > 0 ? pos : neg;
      const stayPoly = side > 0 ? neg : pos;
      if (stayPoly) stayFaces.push({ ...stayPoly, layer: f.layer, up: f.up, ...(step.slip ? { isOwn: true } : {}) });
      if (movingPoly) {
        const hinge = hingeInfo ? hingeInfo.hingeFor(f) : computeFaceHinge(pos, neg, movingPoly, p1, planeNormal, axis);
        moveFaces.push({ ...movingPoly, layer: f.layer, up: f.up, hingeOrigin: hinge.origin, hingeAxis: hinge.axis, sheet: Math.min(...withMates(baseState.faces, [i])) });
      }
    }

    if (step.slip && moveFaces.length > 0 && stayFaces.length > 0) {
      const done = slipIntoPocket(baseState, { p1, p2, axis, beyond: scale(planeNormal, side), stayFaces, moveFaces, addedCreases, way: step.slip === 'behind' ? -1 : 1, progressOf });
      if (hingeInfo && hingeInfo.crossTilted.length) done.blocked = 'cross';
      return done;
    }

    if (moveFaces.length > 0 && stayFaces.length > 0) {
      const sortedStay = stayFaces.map(sf => sf.layer).sort((a, b) => a - b);
      const stayLayers = [sortedStay[0]];
      for (let i = 1; i < sortedStay.length; i++) {
        if (sortedStay[i] - stayLayers[stayLayers.length - 1] > 0.55) stayLayers.push(sortedStay[i]);
      }
      const hasPocket = stayLayers.length >= 2;
      const topStayLayer = stayLayers[stayLayers.length - 1];
      const pocketLayer = hasPocket
        ? (stayLayers[stayLayers.length - 1] + stayLayers[stayLayers.length - 2]) * 0.5
        : (stayLayers[0] - 1);
      const sign = (hasPocket ? 1 : -1) * (hingeInfo ? hingeInfo.sign : side);
      const targetAngle = sign * (angleDeg * Math.PI) / 180;
      const guides = [{ p1, p2, type: hasPocket ? 'valley' : 'mountain' }];

      const move = (t, opts) => {
        const e = progressOf(t, opts);
        const allowLift = !opts || opts.bend !== false;
        const lipLift = (hasPocket && allowLift) ? 0.03 * Math.sin(Math.PI * e) : 0;
        const landed = e > 0.52 && angleDeg >= 165;
        const outFaces = stayFaces.map(sf => {
          const isTopCover = hasPocket && sf.layer >= topStayLayer - 0.55 && lipLift > 0;
          const up0 = upOf(sf);
          return {
            pts: isTopCover ? sf.pts.map(p => add(p, scale(up0, lipLift))) : sf.pts,
            uvs: sf.uvs,
            layer: sf.layer,
            up: sf.up,
          };
        });
        for (const f of moveFaces) {
          const hOrigin = f.hingeOrigin || p1;
          const hAxis = f.hingeAxis || axis;
          const ang = targetAngle * e;
          outFaces.push({
            pts: f.pts.map(p => rotateAroundAxis(p, hOrigin, hAxis, ang)),
            uvs: f.uvs,
            layer: landed ? pocketLayer : f.layer,
            up: landed ? upOf(f) : rotUp(f, hAxis, ang),
            moving: true,
          });
        }
        return { faces: outFaces, guides, landed };
      };
      // Tucked in means hidden: some sheet the flap can really reach under has to cover it
      const laid = move(1, { progress: 1, bend: false }).faces;
      const covers = moveFaces.map((_, m) => stayFaces.map((_, k) => k)
        .filter(k => sheetsOverlap(laid[k].pts, laid[stayFaces.length + m].pts)));
      const accept = (rank) => moveFaces.every(({ sheet }, m) => !covers[m].length
        || moveFaces.some((f, i) => f.sheet === sheet && covers[i].some(k => rank[k] > rank[stayFaces.length + i])));
      const done = finishTechnique(baseState, move, addedCreases, {
        plans: [{ accept }], settle: angleDeg >= 179, reason: 'noPocket',
      });
      if (hingeInfo && hingeInfo.crossTilted.length) done.blocked = 'cross';
      return done;
    }
  }

  // 4g. SWIVEL FOLD (Exact rigid-isometric 2-crease pivot wedge + counter-rotating outer flap)
  if (type === 'swivel') {
    let p1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0);
    const p2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
    const axis1 = norm(sub(p2, p1));
    const planeNormal = step.planeNormal
      ? norm(v3(step.planeNormal[0], step.planeNormal[1], step.planeNormal[2]))
      : norm(cross(v3(0, 0, 1), axis1));
    const side = step.side >= 0 ? 1 : -1;
    const angleDeg = Math.abs(step.angleDeg ?? 180);
    const sideNormal = scale(planeNormal, side);
    const rad = (22.5 * Math.PI) / 180;
    const cos22 = Math.cos(rad), sin22 = Math.sin(rad);
    const axis2 = norm(add(scale(axis1, cos22), scale(sideNormal, sin22)));
    const planeNormal2 = norm(add(scale(axis1, -sin22), scale(sideNormal, cos22)));

    // Paper can only turn about a point on its rim: from inside the sheet the crease would have to
    // stop in the middle of the paper. Start the line where it enters the sheet.
    let rim = 0;
    for (const f of baseState.faces) {
      f.pts.forEach((p, k) => {
        const q = f.pts[(k + 1) % f.pts.length];
        const da = dot(sub(p, p1), planeNormal), db = dot(sub(q, p1), planeNormal);
        if (da * db > 0 || Math.abs(da - db) < 1e-9) return;
        rim = Math.min(rim, dot(sub(lerp3(p, q, da / (da - db)), p1), axis1));
      });
    }
    p1 = add(p1, scale(axis1, rim));

    const stayFaces = [];
    const wedgeFaces = [];
    const outerFaces = [];
    const addedCreases = [];
    for (const f of baseState.faces) {
      const { pos, neg } = cutSheet(f, p1, planeNormal, side);
      const seg1 = extractCreaseSegmentUV(pos, neg, p1, planeNormal);
      if (seg1) addedCreases.push({ ...seg1, type: step.foldDir === 'mountain' ? 'mountain' : 'valley' });
      const movingSide = side > 0 ? pos : neg;
      const stayPoly = side > 0 ? neg : pos;
      if (stayPoly) stayFaces.push({ ...stayPoly, layer: f.layer, up: f.up });
      if (!movingSide) continue;
      const sp2 = cutSheet(movingSide, p1, planeNormal2);
      const seg2 = extractCreaseSegmentUV(sp2.pos, sp2.neg, p1, planeNormal2);
      if (seg2) addedCreases.push({ ...seg2, type: step.foldDir === 'mountain' ? 'valley' : 'mountain' });
      if (sp2.neg) wedgeFaces.push({ ...sp2.neg, layer: f.layer, up: f.up });
      if (sp2.pos) outerFaces.push({ ...sp2.pos, layer: f.layer, up: f.up });
    }

    if (wedgeFaces.length > 0 && outerFaces.length > 0) {
      const allIdx = new Set(baseState.faces.map((_, i) => i));
      const hingeInfo = resolveFoldHinge(baseState.faces, allIdx, p1, planeNormal, axis1, side, step.seedPoint ?? null);
      const sign1 = ((step.foldDir === 'mountain') ? -1 : 1) * (hingeInfo ? hingeInfo.sign : side);
      const maxAll = Math.max(...baseState.faces.map(f => f.layer), 0);
      const minAll = Math.min(...baseState.faces.map(f => f.layer), 0);
      const guides = [
        { p1, p2, type: step.foldDir === 'mountain' ? 'mountain' : 'valley' },
        { p1, p2: add(p1, scale(axis2, dist(p1, p2))), type: step.foldDir === 'mountain' ? 'valley' : 'mountain' },
      ];

      const isBack = step.foldDir === 'mountain', span = maxAll - minAll;
      const move = (t, opts) => {
        const e = progressOf(t, opts);
        const ang1 = sign1 * (angleDeg * Math.PI / 180) * e;
        const ang2 = -ang1;
        const rotAxis2 = rotateAroundAxis(axis2, ORIGIN, axis1, ang1);
        const landed = e > 0.51 && angleDeg >= 165;
        const outFaces = stayFaces.map(sf => ({ pts: sf.pts, uvs: sf.uvs, layer: sf.layer, up: sf.up }));

        for (const f of wedgeFaces) {
          outFaces.push({
            pts: f.pts.map(p => rotateAroundAxis(p, p1, axis1, ang1)),
            uvs: f.uvs,
            layer: !landed ? f.layer : (isBack ? minAll - 1 - (f.layer - minAll) : maxAll + 1 + (maxAll - f.layer)),
            up: landed ? upOf(f) : rotUp(f, axis1, ang1),
            moving: true,
          });
        }
        for (const f of outerFaces) {
          outFaces.push({
            pts: f.pts.map(p => {
              const pA = rotateAroundAxis(p, p1, axis1, ang1);
              return rotateAroundAxis(pA, p1, rotAxis2, ang2);
            }),
            uvs: f.uvs,
            layer: !landed ? f.layer : (isBack ? minAll - 2 - span - (maxAll - f.layer) : maxAll + 2 + span + (f.layer - minAll)),
            up: landed ? upOf(f) : rotateAroundAxis(rotUp(f, axis1, ang1), ORIGIN, rotAxis2, ang2),
            moving: true,
          });
        }
        return { faces: outFaces, guides, landed };
      };
      return finishTechnique(baseState, move, addedCreases, { settle: angleDeg >= 179 });
    }
    // Fall through cleanly if the line misses creating an outer swivel sector
  }

  // 4g. 3D BASE COLLAPSES: Preliminary / Square Base & Waterbomb / Triangle Base (exact rigid spherical collapse)
  if (type === 'preliminaryBase' || type === 'waterbombBase') {
    const w = baseState.width || 2.0;
    const hgt = baseState.height || 2.0;
    if (Math.abs(w - hgt) > 0.08) {
      return {
        evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
        endState: clonePaperState(baseState),
        physicsNote: '',
        blocked: 'notSquare',
      };
    }
    let minL = Infinity, maxL = -Infinity;
    for (const f of baseState.faces) {
      if (f.layer < minL) minL = f.layer;
      if (f.layer > maxL) maxL = f.layer;
    }
    if (baseState.faces.length > 1 && maxL - minL >= 0.5) {
      return {
        evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
        endState: clonePaperState(baseState),
        physicsNote: '',
        blocked: 'alreadyFolded',
      };
    }
    const h = w * 0.5;
    const S2 = Math.SQRT2;
    const R = h * S2 * 0.5;
    const isPrelim = type === 'preliminaryBase';
    const O_uv = { u: 0.5, v: 0.5 };
    const C_uv = [{ u: 1, v: 1 }, { u: 0, v: 1 }, { u: 0, v: 0 }, { u: 1, v: 0 }];
    const M_uv = [{ u: 1, v: 0.5 }, { u: 0.5, v: 1 }, { u: 0, v: 0.5 }, { u: 0.5, v: 0 }];
    const sheetUVs = [
      [O_uv, M_uv[0], C_uv[0]],
      [O_uv, C_uv[0], M_uv[1]],
      [O_uv, M_uv[1], C_uv[1]],
      [O_uv, C_uv[1], M_uv[2]],
      [O_uv, M_uv[2], C_uv[2]],
      [O_uv, C_uv[2], M_uv[3]],
      [O_uv, M_uv[3], C_uv[3]],
      [O_uv, C_uv[3], M_uv[0]],
    ];
    // Start from the sheet as it lies and turn it the shortest way into the folding position
    const lies = sheetPlacement(baseState);
    const foldTurn = isPrelim ? 0 : -Math.PI / 4;
    const quarter = Math.round((lies.turn - foldTurn) / (Math.PI / 2) - 1e-6);
    const startTurn = lies.turn - foldTurn - quarter * (Math.PI / 2);
    const baseUVs = sheetUVs.map((_, i) => sheetUVs[(((i - 2 * quarter) % 8) + 8) % 8]
      .map(q => (lies.backUp ? { u: 1 - q.u, v: q.v } : q)));
    const addedCreases = isPrelim
      ? [
          { u1: 0, v1: 0, u2: 1, v2: 1, type: 'valley' },
          { u1: 1, v1: 0, u2: 0, v2: 1, type: 'valley' },
          { u1: 0.5, v1: 0, u2: 0.5, v2: 1, type: 'mountain' },
          { u1: 0, v1: 0.5, u2: 1, v2: 0.5, type: 'mountain' },
        ]
      : [
          { u1: 0.5, v1: 0, u2: 0.5, v2: 1, type: 'valley' },
          { u1: 0, v1: 0.5, u2: 1, v2: 0.5, type: 'valley' },
          { u1: 0, v1: 0, u2: 1, v2: 1, type: 'mountain' },
          { u1: 1, v1: 0, u2: 0, v2: 1, type: 'mountain' },
        ];
    const guides = isPrelim
      ? [
          { p1: v3(-h * 0.7, 0, 0), p2: v3(h * 0.7, 0, 0), type: 'valley' },
          { p1: v3(0, -h * 0.7, 0), p2: v3(0, h * 0.7, 0), type: 'mountain' },
        ]
      : [
          { p1: v3(-h * 0.7, 0, 0), p2: v3(h * 0.7, 0, 0), type: 'mountain' },
          { p1: v3(0, -h * 0.7, 0), p2: v3(0, h * 0.7, 0), type: 'valley' },
        ];

    const zAxis = v3(0, 0, 1);
    const xAxis = v3(1, 0, 0);

    const evaluate = (t, opts) => {
      const e = progressOf(t, opts);
      const param = (Math.PI * 0.5) * Math.min(1, e / 0.62);
      const flatten = e > 0.52 ? easeInOutCubic((e - 0.52) / 0.48) : 0;
      const orient = e > 0.62 ? easeInOutCubic((e - 0.62) / 0.38) : 0;
      const flatAng = flatten * (Math.PI * 0.5);

      let tris;
      let layers;
      let shiftY;
      if (isPrelim) {
        const cb = Math.cos(param), sb = Math.sin(param);
        const denom = 1 + sb * sb;
        const mx = (cb + S2 * sb * sb) / denom;
        const mz = (-S2 * sb + sb * cb) / denom;
        const C = [];
        const M = [];
        for (let k = 0; k < 4; k++) {
          const ac = (k * Math.PI) / 2 + Math.PI / 4;
          const am = (k * Math.PI) / 2;
          C.push(v3(h * S2 * cb * Math.cos(ac), h * S2 * cb * Math.sin(ac), -h * S2 * sb));
          M.push(v3(h * mx * Math.cos(am), h * mx * Math.sin(am), h * mz));
        }
        const M0 = M[0];
        const M1 = flatten > 0 ? rotateAroundAxis(M[1], ORIGIN, zAxis, -flatAng) : M[1];
        const M2 = M[2];
        const M3 = flatten > 0 ? rotateAroundAxis(M[3], ORIGIN, zAxis, -flatAng) : M[3];
        tris = [
          [ORIGIN, M0, C[0]],
          [ORIGIN, C[0], M1],
          [ORIGIN, M1, C[1]],
          [ORIGIN, C[1], M2],
          [ORIGIN, M2, C[2]],
          [ORIGIN, C[2], M3],
          [ORIGIN, M3, C[3]],
          [ORIGIN, C[3], M0],
        ];
        // Clean non-intersecting flat diamond layers (front colored +Z on T6/T7, back colored -Z on T2/T3)
        layers = [0.5, -0.5, -1.5, -1.5, -0.5, 0.5, 1.5, 1.5];
        shiftY = orient * R;
      } else {
        const ca = Math.cos(param), sa = Math.sin(param);
        const tt = (sa * (S2 - ca)) / (1 + sa * sa);
        const cr = ca + tt * sa;
        const cz = -sa + tt * ca;
        const M_r = [];
        const C_r = [];
        for (let k = 0; k < 4; k++) {
          const am = (k * Math.PI) / 2;
          const ac = am + Math.PI / 4;
          M_r.push(rotateAroundAxis(v3(h * ca * Math.cos(am), h * ca * Math.sin(am), -h * sa), ORIGIN, zAxis, -Math.PI / 4));
          C_r.push(rotateAroundAxis(v3(h * S2 * cr * Math.cos(ac), h * S2 * cr * Math.sin(ac), h * cz), ORIGIN, zAxis, -Math.PI / 4));
        }
        const C0 = C_r[0];
        const C1 = flatten > 0 ? rotateAroundAxis(C_r[1], ORIGIN, zAxis, -flatAng) : C_r[1];
        const C2 = C_r[2];
        const C3 = flatten > 0 ? rotateAroundAxis(C_r[3], ORIGIN, zAxis, -flatAng) : C_r[3];
        tris = [
          [ORIGIN, M_r[0], C0],
          [ORIGIN, C0, M_r[1]],
          [ORIGIN, M_r[1], C1],
          [ORIGIN, C1, M_r[2]],
          [ORIGIN, M_r[2], C2],
          [ORIGIN, C2, M_r[3]],
          [ORIGIN, M_r[3], C3],
          [ORIGIN, C3, M_r[0]],
        ];
        // T0/T7 on front-right/front-left outer (+Z) & T3/T4 on back outer (-Z)
        layers = [1.5, 0.5, -0.5, -1.5, -1.5, -0.5, 0.5, 1.5];
        shiftY = orient * (h * 0.5);
      }

      const settled = easeInOutCubic(Math.min(1, e / 0.5));
      if (settled < 1) {
        const back = startTurn * (1 - settled), off = scale(lies.mid, 1 - settled);
        tris = tris.map(pts => pts.map(p => add(rotateAroundAxis(p, ORIGIN, zAxis, back), off)));
      }

      const tilt = -orient * (Math.PI * 0.5);
      const outFaces = tris.map((pts, idx) => {
        const mapped = orient > 0
          ? pts.map(p => {
              const rp = rotateAroundAxis(p, ORIGIN, xAxis, tilt);
              return v3(rp.x, rp.y + shiftY, rp.z);
            })
          : pts.map(p => v3(p.x, p.y, p.z));
        return {
          pts: mapped,
          uvs: baseUVs[idx].map(u => ({ ...u })),
          layer: layers[idx],
          up: Z_UP,
          moving: true,
        };
      });
      return { faces: applyCutMasks(outFaces, baseState.cutMasks), creases: [...baseState.creases, ...addedCreases], guides };
    };

    const endEval = evaluate(1.0, { progress: 1, bend: false });
    const endState = {
      faces: endEval.faces.map(f => ({
        pts: f.pts.map(p => ({ x: p.x, y: p.y, z: Math.abs(p.z) < 1e-4 ? 0 : p.z })),
        uvs: f.uvs.map(u => ({ ...u })),
        layer: f.layer,
        up: Z_UP,
      })),
      creases: [...baseState.creases, ...addedCreases],
      width: baseState.width,
      height: baseState.height,
      rotationDeg: baseState.rotationDeg,
    };
    compactLayers(endState.faces);
    return { evaluate, endState, physicsNote: '', blocked: '' };
  }

  // 4h. POCKET OPEN & FLATTEN (True 3D Hat -> Diamond orthogonal pocket collapse for Paper Boat & square fallback)
  if (type === 'pocketOpen') {
    let minL = Infinity, maxL = -Infinity;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const f of baseState.faces) {
      if (f.layer < minL) minL = f.layer;
      if (f.layer > maxL) maxL = f.layer;
      for (const p of f.pts) {
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      }
    }
    if (baseState.faces.length < 2 || maxL - minL < 0.45) {
      return {
        evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
        endState: clonePaperState(baseState),
        physicsNote: '',
        blocked: 'needsMulti',
      };
    }

    const cx = (minX + maxX) * 0.5;
    const sX = (maxX - minX) * 0.5;
    const sY = maxY - minY;
    const spanAtY = (yq) => {
      let lo = Infinity, hi = -Infinity;
      for (const f of baseState.faces) {
        const pts = f.pts;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          if ((a.y - yq) * (b.y - yq) <= 0 && Math.abs(b.y - a.y) > 1e-6) {
            const tt = (yq - a.y) / (b.y - a.y);
            const xx = a.x + (b.x - a.x) * tt;
            if (xx < lo) lo = xx; if (xx > hi) hi = xx;
          }
        }
      }
      return hi > lo ? hi - lo : 0;
    };
    const topSpan = spanAtY(maxY - 0.14 * sY);
    const botSpan = spanAtY(minY + 0.14 * sY);
    const isTriHat = Math.min(topSpan, botSpan) < Math.max(topSpan, botSpan) * 0.58 && sX > 0.1 && sY > 0.1;

    if (isTriHat) {
      const apexAtTop = topSpan < botSpan;
      const yApex = apexAtTop ? maxY : minY;
      const ySign = apexAtTop ? -1 : 1;
      const s = (sX + sY) * 0.5;
      const O = v3(cx, yApex, 0);
      const midLayer = (minL + maxL) * 0.5;
      const centerOrigin = v3(cx, yApex, 0);
      const centerN = v3(1, 0, 0);
      const walls = []; // { pts, uvs, layer, up, sideX, isFront, wallId }
      const addedCreases = [];
      const splitFaces = [];

      const sheetIds = []; // (which of the split faces are pieces of one sheet)
      for (const [i, f] of baseState.faces.entries()) {
        const { pos, neg } = cutSheet(f, centerOrigin, centerN), id = Math.min(...withMates(baseState.faces, [i]));
        const cSeg = extractCreaseSegmentUV(pos, neg, centerOrigin, centerN);
        if (cSeg) addedCreases.push({ ...cSeg, type: 'valley' });
        if (neg && polyArea3D(neg.pts) >= 1e-4) {
          splitFaces.push({ ...neg, layer: f.layer, up: upOf(f), sideX: 'L' });
          sheetIds.push(`${id}L`);
        }
        if (pos && polyArea3D(pos.pts) >= 1e-4) {
          splitFaces.push({ ...pos, layer: f.layer, up: upOf(f), sideX: 'R' });
          sheetIds.push(`${id}R`);
        }
      }

      // Build UV-seam union-find ignoring seams along the hat's slanted edges so multi-layer brims stay welded to their wall
      const segs = [];
      splitFaces.forEach((f, fi) => {
        const n = f.uvs.length;
        for (let k = 0; k < n; k++) {
          const a = f.uvs[k], b = f.uvs[(k + 1) % n];
          const L = Math.hypot(b.u - a.u, b.v - a.v);
          if (L > 1e-5) segs.push({ fi, a, b, pa: f.pts[k], pb: f.pts[(k + 1) % n], L });
        }
      });
      const parent = splitFaces.map((_, i) => i);
      const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const unite = (i, j) => {
        const a = find(i), b = find(j);
        if (a !== b) parent[a] = b;
      };
      sheetIds.forEach((id, i) => unite(i, sheetIds.indexOf(id))); // (however near that edge two pieces of a sheet meet)
      for (let i = 0; i < segs.length; i++) {
        const s1 = segs[i];
        const dx = s1.b.u - s1.a.u, dy = s1.b.v - s1.a.v;
        const nx = -dy / s1.L, ny = dx / s1.L;
        for (let j = i + 1; j < segs.length; j++) {
          const s2 = segs[j];
          if (s1.fi === s2.fi) continue;
          if (Math.abs((s2.a.u - s1.a.u) * nx + (s2.a.v - s1.a.v) * ny) > 1e-4) continue;
          if (Math.abs((s2.b.u - s1.a.u) * nx + (s2.b.v - s1.a.v) * ny) > 1e-4) continue;
          const q1 = ((s2.a.u - s1.a.u) * dx + (s2.a.v - s1.a.v) * dy) / (s1.L * s1.L);
          const q2 = ((s2.b.u - s1.a.u) * dx + (s2.b.v - s1.a.v) * dy) / (s1.L * s1.L);
          const lo = Math.max(0, Math.min(q1, q2)), hi = Math.min(1, Math.max(q1, q2));
          if ((hi - lo) * s1.L < 1e-3) continue;
          const qm = (lo + hi) * 0.5;
          const mx = s1.pa.x + (s1.pb.x - s1.pa.x) * qm;
          const my = s1.pa.y + (s1.pb.y - s1.pa.y) * qm;
          const onSlant = Math.abs(Math.abs(mx - cx) - ySign * (my - yApex)) < 2e-2;
          if (!onSlant) unite(s1.fi, s2.fi);
        }
      }
      const comps = new Map();
      splitFaces.forEach((_, i) => {
        const r = find(i);
        if (!comps.has(r)) comps.set(r, []);
        comps.get(r).push(i);
      });
      const compAvg = new Map();
      let minCompAvg = Infinity, maxCompAvg = -Infinity;
      for (const [r, pieces] of comps) {
        const arr = pieces.filter((idx, k) => pieces.findIndex(other => sheetIds[other] === sheetIds[idx]) === k);
        const avg = arr.reduce((sum, idx) => sum + splitFaces[idx].layer, 0) / arr.length;
        compAvg.set(r, avg);
        if (avg < minCompAvg) minCompAvg = avg;
        if (avg > maxCompAvg) maxCompAvg = avg;
      }
      const thr = (minCompAvg + maxCompAvg) * 0.5;
      const useFallback = (maxCompAvg - minCompAvg) < 1e-6;
      let minFrontL = Infinity, maxBackL = -Infinity;
      for (let i = 0; i < splitFaces.length; i++) {
        const wf = splitFaces[i];
        const isFront = useFallback ? (wf.layer > midLayer) : (compAvg.get(find(i)) > thr);
        wf.isFront = isFront;
        if (isFront) {
          if (wf.layer < minFrontL) minFrontL = wf.layer;
        } else {
          if (wf.layer > maxBackL) maxBackL = wf.layer;
        }
        wf.wallId = (isFront ? 'F' : 'B') + wf.sideX;
        walls.push(wf);
      }

      const makeBasis = (corner, mid) => {
        const e1 = norm(sub(corner, O));
        const tmp = sub(mid, O);
        const u2 = norm(sub(tmp, scale(e1, dot(tmp, e1))));
        const e3 = cross(e1, u2);
        return { e1, u2, e3 };
      };
      const wallTargets = (u) => {
        const yL = s * u;
        const xL = s * Math.sqrt(Math.max(0, 2 - u * u));
        const yM = s / u;
        const zM = s * Math.sqrt(Math.max(0, 1 - 1 / (u * u)));
        const L = v3(cx - xL, yApex + ySign * yL, 0);
        const R = v3(cx + xL, yApex + ySign * yL, 0);
        const Mf = v3(cx, yApex + ySign * yM, zM);
        const Mb = v3(cx, yApex + ySign * yM, -zM);
        return {
          FL: { corner: L, mid: Mf },
          FR: { corner: R, mid: Mf },
          BL: { corner: L, mid: Mb },
          BR: { corner: R, mid: Mb },
        };
      };
      const t0 = wallTargets(1.0);
      const b0 = {
        FL: makeBasis(t0.FL.corner, t0.FL.mid),
        FR: makeBasis(t0.FR.corner, t0.FR.mid),
        BL: makeBasis(t0.BL.corner, t0.BL.mid),
        BR: makeBasis(t0.BR.corner, t0.BR.mid),
      };
      const yAxis = v3(0, 1, 0);
      const guides = [
        { p1: v3(cx - sX * 0.72, yApex + ySign * sY * 0.65, 0), p2: v3(cx + sX * 0.72, yApex + ySign * sY * 0.65, 0), type: 'valley' },
      ];

      const move = (t, opts) => {
        const e = progressOf(t, opts);
        const openT = Math.min(1, e / 0.72);
        const u = 1 + (Math.SQRT2 - 1) * easeInOutCubic(openT);
        const rotT = e > 0.55 ? easeInOutCubic((e - 0.55) / 0.45) : 0;
        const rotY = (Math.PI * 0.5) * rotT;
        const regrouped = openT > 0.5;
        const tu = wallTargets(u);
        const bCur = {};
        for (const id of ['FL', 'FR', 'BL', 'BR']) {
          const cRot = rotY > 0 ? rotateAroundAxis(tu[id].corner, O, yAxis, rotY) : tu[id].corner;
          const mRot = rotY > 0 ? rotateAroundAxis(tu[id].mid, O, yAxis, rotY) : tu[id].mid;
          bCur[id] = makeBasis(cRot, mRot);
        }
        const outFaces = walls.map(wf => {
          const B0 = b0[wf.wallId];
          const BC = bCur[wf.wallId];
          const mapP = (p) => {
            const d = sub(p, O);
            const c1 = dot(d, B0.e1);
            const c2 = dot(d, B0.u2);
            const c3 = dot(d, B0.e3);
            return add(O, add(scale(BC.e1, c1), add(scale(BC.u2, c2), scale(BC.e3, c3))));
          };
          const pts = wf.pts.map(mapP);
          let layer = wf.layer;
          let up = add(
            scale(BC.e1, dot(Z_UP, B0.e1)),
            add(scale(BC.u2, dot(Z_UP, B0.u2)), scale(BC.e3, dot(Z_UP, B0.e3)))
          );
          if (regrouped) {
            // From here on the two left walls lie together, and so do the two right ones
            const distOut = wf.isFront ? (wf.layer - minFrontL + 0.5) : (maxBackL - wf.layer + 0.5);
            layer = (wf.sideX === 'L') ? (0.5 + distOut) : (-0.5 - distOut);
            if (rotT >= 1) up = Z_UP;
            else if (wf.isFront !== (wf.sideX === 'L')) up = scale(up, -1);
          }
          return {
            pts,
            uvs: wf.uvs,
            layer,
            up,
            moving: true,
          };
        });
        return { faces: outFaces, guides, landed: regrouped };
      };

      // Each of the four walls turns as a whole: what lay farther out on it still does
      const above = [];
      walls.forEach((f, i) => walls.forEach((g, k) => {
        if (f.wallId !== g.wallId || (f.layer - g.layer) * (f.isFront ? 1 : -1) < 1e-6 || !sheetsOverlap(f.pts, g.pts)) return;
        above.push(f.sideX === 'L' ? [i, k] : [k, i]);
      }));
      // The brim corners of a real hat give way while it opens; only the flat result is exact
      return finishTechnique(baseState, move, addedCreases, { plans: [{ above }, {}], reason: 'notPocket', checkSwing: !isFlatPaper(baseState.faces) });
    }

    // Fallback for non-triangular multi-layer stacks (e.g., Half+Half square): squash open top flap diagonally
    const opened = compilePlanarStepRaw(baseState, {
      type: 'squash',
      foldDir: 'valley',
      p1: [cx, (minY + maxY) * 0.5],
      p2: [maxX, minY],
      side: 1,
      angleDeg: 180,
    });
    return opened.blocked === 'notSquash' ? { ...opened, blocked: 'notPocket' } : opened;
  }

  // 4i. 3D VOLUMETRIC SHAPING (Boat Hull Pull-Out & 3D Balloon Inflate)
  if (type === 'shape3d') {
    let minL = Infinity, maxL = -Infinity;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const f of baseState.faces) {
      if (f.layer < minL) minL = f.layer;
      if (f.layer > maxL) maxL = f.layer;
      for (const p of f.pts) {
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      }
    }
    if (baseState.faces.length < 2 || maxL - minL < 0.45) {
      return {
        evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
        endState: clonePaperState(baseState),
        physicsNote: '',
        blocked: 'needsMulti',
      };
    }

    if (step.mode === 'pockets') {
      // (flat again it is the sheet it was, not one cut into the panels it opens in)
      const opened = fourPockets(baseState.faces, jointsOf), whole = { faces: baseState.faces, creases: baseState.creases, guides: [] };
      if (!opened) return { evaluate: () => whole, endState: clonePaperState(baseState), physicsNote: '', blocked: 'notPockets' };
      const { poseAt, halfway, isMouthUp } = opened, open = step.open || Array(2).fill(pocketsAtRest(isMouthUp)), endState = clonePaperState(baseState);
      endState.faces = poseAt(...open).map(({ moving, ...f }) => f);
      endState.creases = [...baseState.creases, ...opened.creases];
      const evaluate = (t, opts) => {
        const e = progressOf(t, opts);
        return e > 1e-4 ? { ...whole, faces: halfway(open, e) } : whole;
      };
      return { evaluate, endState, physicsNote: '', blocked: '', pockets: { ...opened, open } };
    }
    if (step.mode === 'pleats') return pullPleatsOpen(baseState, step) || { ...standsStill(baseState), physicsNote: '', blocked: 'notPleats' };
    const mode = step.mode === 'inflate' ? 'inflate' : 'boatHull';
    // The water bomb becomes a cube; what else has room inside gets round (`bag`: older folds did not know that yet)
    const balloon = mode === 'inflate' ? balloonCube(baseState) || (step.bag && !isPacket(baseState) && blowUp(baseState.faces, jointsOf)) : null;
    if (step.bag && !balloon) return { ...standsStill(baseState), physicsNote: '', blocked: 'noRoom' };
    if (balloon) {
      const evaluate = (t, opts) => {
        const e = progressOf(t, opts); // (flat again it is the sheet it was, not one cut into the pieces it bends in)
        return { faces: e > 1e-4 ? balloon.facesAt(e) : baseState.faces, creases: baseState.creases, guides: balloon.guides || [] };
      };
      const endState = clonePaperState(baseState);
      endState.faces = balloon.facesAt(1).map(({ moving, ...f }) => f);
      endState.creases = [...baseState.creases, ...(balloon.creases || [])];
      return { evaluate, endState, physicsNote: '', blocked: '' };
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const halfW = (maxX - minX) * 0.5;
    const halfH = (maxY - minY) * 0.5;
    const d = Math.max(0.25, (halfW + halfH) * 0.5);
    const midL = (minL + maxL) * 0.5;
    const spanL = Math.max(1e-3, maxL - minL);

    // Split every face into clean quadrants along x=cx and y=cy so hull/dome curves smoothly
    const splitPieces = [];
    for (const f of baseState.faces) {
      const sX = cutSheet(f, v3(cx, cy, 0), v3(1, 0, 0));
      for (const px of [sX.neg, sX.pos]) {
        if (!px || polyArea3D(px.pts) < 1e-4) continue;
        const sY = cutSheet(px, v3(cx, cy, 0), v3(0, 1, 0));
        for (const py of [sY.neg, sY.pos]) {
          if (!py || polyArea3D(py.pts) < 1e-4) continue;
          splitPieces.push({ pts: py.pts, uvs: py.uvs, layer: f.layer, up: upOf(f) });
        }
      }
    }
    const guides = [
      { p1: v3(minX, cy, 0), p2: v3(maxX, cy, 0), type: 'valley' },
    ];

    // A paper boat, ready to be pulled open? Then every sheet of the diamond has its place in one quarter of the boat:
    // (0,0) is the tip, (1,0) the keel, (1,1) the mast top; the corners tucked away in the hat lie on it mirrored.
    const vF = Math.max(0, 0.5 - (baseState.width * 0.5) / Math.max(1e-4, baseState.height)), vB = 1 - vF;
    const boatPanels = [], coreV = (v) => (v < vF ? 2 * vF - v : (v > vB ? 2 * vB - v : v));
    const cornerAt = (u, v) => { for (const f of baseState.faces) { const k = f.uvs.findIndex(q => Math.hypot(q.u - u, q.v - v) < 1e-3); if (k >= 0) return f.pts[k]; } return null; };
    const mastTop = mode === 'boatHull' && vB - vF > 0.2 && cornerAt(0.5, 0.5), keel = mastTop && cornerAt(0.5, vF), tall = keel ? dist(mastTop, keel) : 0;
    const placeOf = (f) => {
      const u = f.uvs.reduce((sum, q) => sum + q.u, 0) / f.uvs.length, v = f.uvs.reduce((sum, q) => sum + coreV(q.v), 0) / f.uvs.length;
      const isLeft = u > 0.5, isFar = v > 0.5, at = (q) => [(isLeft ? 1 - q.u : q.u) * 2, (isFar ? vB - coreV(q.v) : coreV(q.v) - vF) / (0.5 - vF)];
      const [s, r] = at({ u, v });
      return { at, x: isLeft ? -1 : 1, isFar, isCorner: r > s, isSail: s + r > 1, isBrim: f.uvs.some(q => q.v < vF - 1e-4 || q.v > vB + 1e-4) };
    };
    const onBoat = (shape, place, z, uvs, mirror) => uvs.map(q => {
      const [s, r] = place.at(q), rest = 1 - (place.isSail ? s + r - 1 : 1 - s - r), off = place.isCorner ? r - s : s - r, isBent = off <= BOAT_BEND * rest;
      const k = isBent ? off / BOAT_BEND : (off - BOAT_BEND * rest) / (1 - BOAT_BEND), p = add(scale(isBent ? shape.waist : shape.keel, isBent ? rest - k : k), scale(shape.bend, isBent ? k : rest - k));
      const { x, y, z: d } = place.isSail ? p : add(p, scale(shape.tip, 1 - rest)), up = scale(sub(mastTop, keel), 1 / tall), side = place.x * mirror * x * tall;
      return v3(mastTop.x + up.x * y * tall + up.y * side, mastTop.y + up.y * y * tall - up.x * side, z * d * tall);
    });
    if (tall > 0.05 && baseState.faces.length >= 12) {
      const flat = boatShapeAt(0), places = baseState.faces.map(placeOf);
      const mirror = [1, -1].find(m => baseState.faces.every((f, i) => onBoat(flat, places[i], 0, f.uvs, m).every((p, k) => dist(p, f.pts[k]) < 0.025 * tall)));
      // The hat opened between its front and its back sheet: what lies on either side of that goes with it, the corners tucked away together
      const meanLayer = (isFar) => { const own = baseState.faces.filter((f, i) => places[i].isSail && !places[i].isCorner && !places[i].isBrim && places[i].isFar === isFar); return own.reduce((sum, f) => sum + f.layer, 0) / own.length; };
      const between = (meanLayer(false) + meanLayer(true)) / 2;
      const isTucked = (i) => places[i].isCorner && !places[i].isBrim;
      const tuckedAt = (x) => (baseState.faces.reduce((sum, f, i) => sum + (isTucked(i) && places[i].x === x ? Math.sign(f.layer - between) : 0), 0) >= 0 ? 1 : -1);
      if (mirror) baseState.faces.forEach((f, i) => {
        const z = isTucked(i) ? tuckedAt(places[i].x) : f.layer > between ? 1 : -1, { at, isSail, isCorner } = places[i];
        const offBend = (q) => { const [s, r] = at(q); return (isCorner ? r - s : s - r) - BOAT_BEND * (1 - (isSail ? s + r - 1 : 1 - s - r)); };
        const { pos, neg } = splitPolygonByPlane(f.uvs.map(q => v3(q.u, q.v, offBend(q))), f.uvs, v3(0, 0, 0), v3(0, 0, 1));
        // (the side that faced up on the flat diamond keeps carrying the upper sheets)
        for (const q of [pos, neg]) if (q) boatPanels.push({ uvs: q.uvs, layer: f.layer, at: (shape) => onBoat(shape, places[i], z, q.uvs, mirror), faceUp: polyNormal(onBoat(flat, places[i], z, q.uvs, mirror)).z >= 0 });
      });
    }
    const isRealBoatDiamond = boatPanels.length > 0;

    // For inflate mode or generic boatHull fallback, pin UV segments shared across opposite sides of midL
    const pinnedSegs = [];
    if (!isRealBoatDiamond) {
      const segs = [];
      splitPieces.forEach((f, fi) => {
        const sideZ = f.layer >= midL ? 1 : -1;
        const n = f.uvs.length;
        for (let k = 0; k < n; k++) {
          const a = f.uvs[k], b = f.uvs[(k + 1) % n];
          const L = Math.hypot(b.u - a.u, b.v - a.v);
          if (L > 1e-5) segs.push({ fi, a, b, L, sideZ });
        }
      });
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const dx = s.b.u - s.a.u, dy = s.b.v - s.a.v;
        const nx = -dy / s.L, ny = dx / s.L;
        for (let j = i + 1; j < segs.length; j++) {
          const t = segs[j];
          if (s.sideZ === t.sideZ) continue;
          if (Math.abs((t.a.u - s.a.u) * nx + (t.a.v - s.a.v) * ny) > 1e-4) continue;
          if (Math.abs((t.b.u - s.a.u) * nx + (t.b.v - s.a.v) * ny) > 1e-4) continue;
          const q1 = ((t.a.u - s.a.u) * dx + (t.a.v - s.a.v) * dy) / (s.L * s.L);
          const q2 = ((t.b.u - s.a.u) * dx + (t.b.v - s.a.v) * dy) / (s.L * s.L);
          const lo = Math.max(0, Math.min(q1, q2)), hi = Math.min(1, Math.max(q1, q2));
          if ((hi - lo) * s.L < 1e-4) continue;
          pinnedSegs.push(s, t);
        }
      }
    }
    const onPinned = (uv) => {
      for (let i = 0; i < pinnedSegs.length; i++) {
        const s = pinnedSegs[i];
        const dx = s.b.u - s.a.u, dy = s.b.v - s.a.v;
        const tt = Math.max(0, Math.min(1, ((uv.u - s.a.u) * dx + (uv.v - s.a.v) * dy) / (s.L * s.L)));
        const px = s.a.u + dx * tt, py = s.a.v + dy * tt;
        if (Math.hypot(uv.u - px, uv.v - py) < 1e-3) return true;
      }
      return false;
    };

    const evaluate = (t, opts) => {
      const e = progressOf(t, opts);
      if (isRealBoatDiamond) {
        const shape = boatShapeAt(e);
        const outFaces = boatPanels.map((f) => {
          const pts = f.at(shape), n = polyNormal(pts);
          return { pts, uvs: f.uvs, layer: f.layer, up: f.faceUp ? n : scale(n, -1), moving: true };
        });
        return { faces: outFaces, creases: baseState.creases, guides };
      }

      // Phase 2 XPBD inextensible solver for inflate mode (keeps boatHull fallback untouched)
      let outFaces;
      if (mode === 'inflate') {
        outFaces = solveInextensibleDeform(baseState.faces, baseState.creases, {
          mode: 'inflate',
          progress: e,
          paperWidth: baseState.width,
          paperHeight: baseState.height,
          materialId: (opts && opts.materialId) || step.materialId || 'origami',
          midLayer: midL,
        });
      } else {
        const zAmp = d * 0.44 * e;
        outFaces = splitPieces.map(f => {
          const sideZ = f.layer >= midL ? 1 : -1;
          const pts = f.pts.map((p, k) => {
            const nx = (p.x - cx) / d;
            const ny = (p.y - cy) / d;
            const rNorm = Math.min(1, Math.hypot(nx, ny));
            const dome = Math.cos(rNorm * Math.PI * 0.5);
            const bx = cx + (p.x - cx) * (1 + 0.18 * e);
            const by = cy + (p.y - cy) * (1 - 0.10 * e);
            const zPuff = onPinned(f.uvs[k]) ? 0 : sideZ * zAmp * (0.35 + 0.65 * dome);
            return v3(bx, by, (p.z || 0) + zPuff);
          });
          const fn = polyNormal(pts);
          const up = dot(fn, Z_UP) >= 0 ? fn : scale(fn, -1);
          return {
            pts,
            uvs: f.uvs,
            layer: f.layer,
            up: e > 0.02 ? up : f.up,
            moving: true,
          };
        });
      }
      return { faces: outFaces, creases: baseState.creases, guides };
    };

    const endEval = evaluate(1.0, { progress: 1, bend: false });
    const endState = {
      faces: endEval.faces.map(f => ({
        pts: f.pts.map(p => ({ x: p.x, y: p.y, z: p.z })),
        uvs: f.uvs.map(u => ({ ...u })),
        layer: f.layer,
        up: f.up,
      })),
      creases: [...baseState.creases],
      width: baseState.width,
      height: baseState.height,
      rotationDeg: baseState.rotationDeg,
    };
    if (!isRealBoatDiamond) compactLayers(endState.faces);
    // The hull only exists for the diamond of a paper boat; blown-up sheets may touch, not cross
    let blocked = '';
    if (mode === 'boatHull' && !isRealBoatDiamond) blocked = 'notBoat';
    else if (mode === 'inflate' && ((paperCrossesDeeply(endState.faces) && !paperCrossesDeeply(baseState.faces)) || (!balloon && turnsOver(baseState.faces, evaluate)))) blocked = 'collide';
    return { evaluate, endState, physicsNote: '', blocked };
  }

  // 4c. PHYSICS DEFORM (Phase 2 XPBD: 'pullApart' | 'foldAll')
  if (type === 'physicsDeform') {
    const mode = step.mode === 'foldAll' ? 'foldAll' : 'pullApart';
    if (mode === 'pullApart' && baseState.faces.length < 2) {
      return {
        evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
        endState: baseState,
        physicsNote: '',
        blocked: 'needsMulti',
      };
    }
    if (mode === 'foldAll' && (!baseState.creases || baseState.creases.length < 1)) {
      return {
        evaluate: () => ({ faces: baseState.faces, creases: baseState.creases, guides: [] }),
        endState: baseState,
        physicsNote: '',
        blocked: 'needsCreases',
      };
    }
    // Paper folded to and fro opens along its creases, every strip as stiff as it is
    const opened = mode === 'pullApart' && !step.asThen && pullPleatsOpen(baseState, step);
    if (opened) return opened;

    const baseCache = new Map();
    const getSolved = (matId, eKey) => {
      const key = `${matId}:${eKey}`;
      if (baseCache.has(key)) return baseCache.get(key);
      const solved = solveInextensibleDeform(baseState.faces, baseState.creases, {
        mode,
        progress: eKey,
        paperWidth: baseState.width,
        paperHeight: baseState.height,
        materialId: matId,
      });
      baseCache.set(key, solved);
      return solved;
    };

    const evaluate = (t, opts) => {
      const e = progressOf(t, opts);
      const matId = (opts && opts.materialId) || step.materialId || 'origami';
      if (e <= 1e-4) {
        return { faces: baseState.faces, creases: baseState.creases, guides: [] };
      }
      // Quantize intermediate XPBD keyframes (20 steps) & linearly blend for silky 60fps scrubbing
      if (e >= 0.999) {
        return { faces: getSolved(matId, 1), creases: baseState.creases, guides: [] };
      }
      const nSeg = 10;
      const pos = e * nSeg;
      const i0 = Math.floor(pos);
      const i1 = Math.min(nSeg, i0 + 1);
      const f = pos - i0;
      const aFaces = i0 === 0 ? solveInextensibleDeform(baseState.faces, baseState.creases, { mode, progress: 0, preserveTopology: true, paperWidth: baseState.width, paperHeight: baseState.height, materialId: matId }) : getSolved(matId, i0 / nSeg);
      const bFaces = getSolved(matId, i1 / nSeg);
      const outFaces = bFaces.map((bf, idx) => {
        const af = aFaces[idx];
        if (!af || af.pts.length !== bf.pts.length) return bf;
        const pts = bf.pts.map((bp, k) => v3(
          af.pts[k].x + (bp.x - af.pts[k].x) * f,
          af.pts[k].y + (bp.y - af.pts[k].y) * f,
          (af.pts[k].z || 0) + ((bp.z || 0) - (af.pts[k].z || 0)) * f
        ));
        const fn = polyNormal(pts);
        const up = dot(fn, bf.up || Z_UP) >= 0 ? fn : scale(fn, -1);
        return { pts, uvs: bf.uvs, layer: bf.layer, up, moving: true };
      });
      return { faces: outFaces, creases: baseState.creases, guides: [] };
    };

    const endEval = evaluate(1.0, { progress: 1, bend: false });
    const endState = {
      faces: endEval.faces.map(f => ({
        pts: f.pts.map(p => ({ x: p.x, y: p.y, z: p.z })),
        uvs: f.uvs.map(u => ({ ...u })),
        layer: f.layer,
        up: f.up,
      })),
      creases: [...baseState.creases],
      width: baseState.width,
      height: baseState.height,
      rotationDeg: baseState.rotationDeg,
    };
    compactLayers(endState.faces);
    // The solver only keeps the sheet from stretching; it does not know that paper is solid
    const spoiled = !paperPassesThroughItself(baseState.faces)
      && ([0.5, 1].some(p => paperPassesThroughItself(evaluate(p, { progress: p, bend: false }).faces)) || foldTears(evaluate)
        || turnsOver(baseState.faces, evaluate)
        || [stackOrderBroken, coversStandingFlap].some(isWrong => isWrong(endState.faces) && !isWrong(baseState.faces)));
    return { evaluate, endState, physicsNote: '', blocked: spoiled ? 'collide' : '' };
  }

  // 5. VALLEY, MOUNTAIN, or PRECREASE (supports both front/valley and back/mountain directions)
  const isPrecrease = type === 'precrease';
  const foldType = (type === 'mountain' || step.foldDir === 'mountain' || step.creaseType === 'mountain') ? 'mountain' : 'valley';
  const p1 = v3(step.p1[0], step.p1[1], step.p1[2] || 0);
  const p2 = v3(step.p2[0], step.p2[1], step.p2[2] || 0);
  const axis = norm(sub(p2, p1));
  const planeNormal = step.planeNormal
    ? norm(v3(step.planeNormal[0], step.planeNormal[1], step.planeNormal[2]))
    : norm(cross(v3(0, 0, 1), axis)); // (-dy, dx, 0) on flat paper, or true 3D surface cut normal
  const side = step.side >= 0 ? 1 : -1;
  const angleDeg = Math.abs(step.angleDeg ?? 180);
  const layerScope = step.layerScope || 'all';
  const eligible = filterLayerEligible(baseState.faces, side, p1, planeNormal, layerScope, step.targetLayer ?? null, step.seedPoint ?? null, foldMotion(layerScope, foldType), null, pinchOf(step));

  // One physical hinge for the whole fold (see resolveFoldHinge)
  const hingeInfo = resolveFoldHinge(baseState.faces, eligible, p1, planeNormal, axis, side, step.seedPoint ?? null, findHeldFace(baseState.faces, step.heldUV));
  const sign = (foldType === 'mountain' ? -1 : 1) * (hingeInfo ? hingeInfo.sign : side);
  const targetAngle = sign * (angleDeg * Math.PI) / 180;

  const stayFaces = [];
  const moveFaces = [];
  const movingBase = []; // which faces of the base state this fold lifts (whole or in part)
  const addedCreases = [];

  for (let i = 0; i < baseState.faces.length; i++) {
    const f = baseState.faces[i];
    if (!eligible.has(i)) {
      stayFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up, ...(f.creepShift ? { creepShift: f.creepShift } : {}) });
      continue;
    }
    if (hingeInfo && !hingeInfo.isFamily(f)) {
      // Not in the creased plane: real paper cannot crease here, the face goes along whole
      const c = polyCentroid(f.pts);
      if (dot(sub(c, p1), planeNormal) * side > 1e-5) {
        movingBase.push(i);
        const h = hingeInfo.hingeFor(f);
        moveFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up, ...(f.creepShift ? { creepShift: f.creepShift } : {}), hingeOrigin: h.origin, hingeAxis: h.axis });
      } else {
        stayFaces.push({ pts: f.pts, uvs: f.uvs, layer: f.layer, up: f.up, ...(f.creepShift ? { creepShift: f.creepShift } : {}) });
      }
      continue;
    }
    const { pos, neg } = cutSheet(f, p1, planeNormal, side);
    const seg = extractCreaseSegmentUV(pos, neg, p1, planeNormal);
    if (seg) addedCreases.push({ ...seg, type: step.creaseType || foldType });

    const movingPoly = side > 0 ? pos : neg;
    const stayPoly = side > 0 ? neg : pos;
    if (stayPoly) stayFaces.push({ ...stayPoly, layer: f.layer, up: f.up, ...(f.creepShift ? { creepShift: f.creepShift } : {}) });
    if (movingPoly) {
      movingBase.push(i);
      const hinge = hingeInfo ? hingeInfo.hingeFor(f) : computeFaceHinge(pos, neg, movingPoly, p1, planeNormal, axis);
      moveFaces.push({ ...movingPoly, layer: f.layer, up: f.up, ...(f.creepShift ? { creepShift: f.creepShift } : {}), hingeOrigin: hinge.origin, hingeAxis: hinge.axis });
    }
  }

  if (!hingeInfo) markAxles(moveFaces, p1, axis);
  const isUneven = moveFaces.length > 0 && !baseState.faces.every(f => upOf(f).z > 0.999), wayOf = countLike(hingeInfo);
  const ways = moveFaces.map(f => (isUneven ? wayOf(f) : 1));
  const stayLayers = stayFaces.map(f => (isUneven ? wayOf(f) || 1 : 1) * f.layer), moveLayers = moveFaces.map((f, i) => (ways[i] || 1) * f.layer);
  const allLayers = [...stayLayers, ...moveLayers];
  const maxAll = allLayers.length ? Math.max(...allLayers) : 0;
  const minAll = allLayers.length ? Math.min(...allLayers) : 0;
  const moveMax = moveLayers.length ? Math.max(...moveLayers) : 0;
  const moveMin = moveLayers.length ? Math.min(...moveLayers) : 0;

  // For single-layer folds ('top'|'bottom'), detect any untouched stationary sheet directly
  // behind/above the moving flap so tucking a flap backward lands inside the pocket between
  // the flap and the base sheet instead of phasing through solid paper!
  let belowMax = -Infinity;
  let aboveMin = Infinity;
  if (layerScope !== 'all' && moveFaces.length > 0) {
    for (const at of stayLayers) {
      if (at < moveMin - 0.05 && at > belowMax) belowMax = at;
      if (at > moveMax + 0.05 && at < aboveMin) aboveMin = at;
    }
  }

  const span = spanOnCrease(moveFaces, p1, axis, planeNormal);
  const guides = [{ p1, p2, type: step.creaseType || foldType, ...(span ? { span } : {}) }];
  const bendPrep = hingeInfo
    ? prepareBendFrames(moveFaces, hingeInfo.origin, hingeInfo.axis, hingeInfo.rdir, hingeInfo.planeN)
    : prepareBendFrames(moveFaces, p1, axis, scale(planeNormal, side));
  const absTargetAngle = Math.abs(targetAngle);
  const foldRadDir = hingeInfo ? hingeInfo.rdir : scale(planeNormal, side);

  const evaluate = (t, opts) => {
    let foldProgress;
    if (opts && Number.isFinite(opts.progress)) {
      foldProgress = Math.max(0, Math.min(1, opts.progress));
    } else if (isPrecrease) {
      // Fold smoothly to peak at t = 0.52, hold briefly, then unfold back to 0
      if (t < 0.48) foldProgress = easeInOutCubic(t / 0.48);
      else if (t < 0.58) foldProgress = 1.0;
      else foldProgress = 1.0 - easeInOutCubic((t - 0.58) / 0.42);
    } else {
      foldProgress = easeInOutCubic(t);
    }

    const ang = targetAngle * foldProgress;
    const outFaces = stayFaces.map(f => ({
      pts: f.pts,
      uvs: f.uvs,
      layer: f.layer,
      up: f.up,
      ...(f.creepShift ? { creepShift: f.creepShift } : {}),
    }));

    const isInwardSingle = (layerScope === 'top' && foldType === 'mountain')
      || (layerScope === 'bottom' && foldType === 'valley');
    const stackDepth = Math.max(1, moveFaces.length);
    const bend = resolveBend(opts, foldProgress, absTargetAngle, bendPrep, stayFaces.length + moveFaces.length, moveFaces.length, paperHalf, stackDepth);
    const thicknessMul = (opts && opts.physics) ? getPaperMaterial(opts.materialId).thicknessMul : 1;
    for (let mi = 0; mi < moveFaces.length; mi++) {
      const f = moveFaces[mi], at = moveLayers[mi];
      // Where it lies once it is over; from halfway on it counts as being there
      // (paper standing on the flap just goes along with it)
      const rests = angleDeg >= 165 && ways[mi] !== 0, restacked = rests && foldProgress > 0.51;
      let lies = 0;
      if (rests) {
        if (foldType === 'valley') {
          if (isInwardSingle && Number.isFinite(aboveMin)) {
            lies = slippedInto(at, moveMin, moveMax, aboveMin, true);
          } else {
            lies = maxAll + 1 + (moveMax - at);
          }
        } else {
          if (isInwardSingle && Number.isFinite(belowMax)) {
            lies = slippedInto(at, moveMin, moveMax, belowMax, false);
          } else {
            lies = minAll - 1 - (at - moveMin);
          }
        }
        lies *= ways[mi];
      }
      const layer = restacked ? lies : f.layer;
      const hOrigin = f.hingeOrigin || p1;
      const hAxis = f.hingeAxis || axis;
      const innerRank = foldType === 'valley' ? Math.max(0, maxAll - at) : Math.max(0, at - minAll);
      let creepShift = rotCreep(f, hAxis, ang);
      if (restacked && innerRank > 0 && moveFaces.length >= 2) {
        const pullMag = Math.min(0.012, innerRank * 0.0022 * thicknessMul);
        creepShift = addCreep(creepShift, foldRadDir.x * pullMag, foldRadDir.y * pullMag, (foldRadDir.z || 0) * pullMag);
      }
      // Flaps pressed flat (180°) re-stack on top/bottom of the same stack, keeping its
      // direction; partial folds (e.g. 90°) carry their stacking direction with the rotation.
      const up = restacked ? upOf(f) : rotUp(f, hAxis, ang), raised = raisedBy(f, hAxis, rests ? lies + f.layer : 0);
      const frame = bend ? bendPrep.frames[mi] : null;
      if (frame) {
        // (all sheets of the flap roll as one: joined where they are joined, apart by no more than their thickness)
        const { r } = bend;
        if (r * Math.abs(ang) >= 0.006) {
          const bentFaces = bendFaceAroundHinge(f, frame, ang, r, bend.segs, layer, up, raised);
          for (const bf of bentFaces) {
            bf.moving = true;
            if (creepShift) bf.creepShift = creepShift;
            outFaces.push(bf);
          }
          continue;
        }
      }
      outFaces.push({
        pts: f.pts.map(p => rotateAroundAxis(p, hOrigin, hAxis, ang)),
        uvs: f.uvs,
        layer,
        up,
        raised: f.pts.map(() => raised(ang)),
        moving: true,
        ...(creepShift ? { creepShift } : {}),
      });
    }

    return {
      faces: outFaces,
      creases: [...baseState.creases, ...addedCreases],
      guides,
    };
  };

  // The checks below look at many angles: for them only where the sheets are matters
  evaluate.pose = (progress) => {
    const ang = targetAngle * progress;
    return [...stayFaces, ...moveFaces.map(f => ({
      pts: f.pts.map(rotationAbout(f.hingeOrigin || p1, f.hingeAxis || axis, ang)), uvs: f.uvs, moving: true, axle: f.axle,
    }))];
  };

  let endState;
  if (isPrecrease) {
    // Keep split faces (so crease line is visible on 3D paper!) in unfolded positions
    endState = {
      faces: [...stayFaces, ...moveFaces].map(f => ({
        pts: f.pts.map(p => ({ ...p })),
        uvs: f.uvs.map(u => ({ ...u })),
        layer: f.layer,
        ...(f.up ? { up: f.up } : {}),
        ...(f.creepShift ? { creepShift: { ...f.creepShift } } : {}),
      })),
      creases: [...baseState.creases, ...addedCreases],
      width: baseState.width,
      height: baseState.height,
      rotationDeg: baseState.rotationDeg,
    };
  } else {
    const endEval = evaluate(1.0, { progress: 1, bend: false });
    endState = {
      faces: endEval.faces.map(f => ({
        pts: f.pts.map(p => ({
          x: p.x,
          y: p.y,
          z: Math.abs(p.z) < 1e-4 ? 0 : p.z,
        })),
        uvs: f.uvs.map(u => ({ ...u })),
        layer: f.layer,
        ...(f.up ? { up: f.up } : {}),
        ...(f.creepShift ? { creepShift: { ...f.creepShift } } : {}),
      })),
      creases: [...baseState.creases, ...addedCreases],
      width: baseState.width,
      height: baseState.height,
      rotationDeg: baseState.rotationDeg,
    };
    leanAgainst(endState.faces, evaluate);
    compactLayers(endState.faces);
  }

  // Physically impossible requests are still compiled (saved works keep rendering), but
  // flagged so the studio can refuse to add them as new folds.
  let blocked = '';
  if (hingeInfo && hingeInfo.crossTilted.length) blocked = 'cross';
  else if (hingeInfo && isTooThick(moveFaces, stayFaces, p1, axis, planeNormal)) blocked = 'thick';
  else if (!isPrecrease && moveFaces.length && foldTears(evaluate)) blocked = 'cross';
  else if (!isPrecrease && moveFaces.length) {
    const flatBase = isFlatPaper(baseState.faces);
    if (!flatBase && foldCollides(evaluate)) blocked = 'collide';
    // A sheet from inside the stack cannot come out through the ridges that cover it
    else if (stackOrderBroken(endState.faces) && !stackOrderBroken(baseState.faces)) blocked = 'collide';
    else if (!isFlatPaper(endState.faces) && coversStandingFlap(endState.faces) && !coversStandingFlap(baseState.faces)) blocked = 'collide';
  }

  return { evaluate, endState, physicsNote: eligible.physicsNote || '', blocked, movingBase, staying: stayFaces.length, span };
}

const SHEET = 0.0013; // how thick a sheet is: a tenth of a millimetre, on paper 15 cm wide

/** Do so many sheets lie over one another at a crease that nobody could bend them over? (In half that is so after six times or seven.) */
function isTooThick(moving, staying, origin, axis, normal) {
  if (moving.length < 24) return false;
  const off = (p) => Math.abs(dot(sub(p, origin), normal)), depth = (faces) => faces.reduce((far, f) => Math.max(far, ...f.pts.map(off)), 0), ends = [];
  for (const { pts } of moving) {
    const on = pts.filter(p => off(p) < 1e-4).map(p => dot(sub(p, origin), axis));
    if (on.length > 1 && Math.max(...on) - Math.min(...on) > 1e-3) ends.push([Math.min(...on) + 1e-4, 1], [Math.max(...on) - 1e-4, -1]);
  }
  let now = 0, most = 0;
  for (const [, more] of ends.sort((p, q) => p[0] - q[0])) { now += more; most = Math.max(most, now); }
  return most * SHEET > Math.min(depth(moving), depth(staying)) * 0.35;
}

/** From where to where a crease runs over the paper that turns about it; other paper on the same line is not folded. */
function spanOnCrease(moving, origin, axis, normal) {
  let from = Infinity, to = -Infinity;
  for (const { pts } of moving) {
    for (const p of pts) {
      const d = sub(p, origin);
      if (Math.abs(dot(d, normal)) > 1e-4) continue;
      from = Math.min(from, dot(d, axis));
      to = Math.max(to, dot(d, axis));
    }
  }
  return to - from > 1e-3 ? [from, to].map(at => add(origin, scale(axis, at))) : null;
}

// ---------------------------------------------------------------------------
// Scissors: cut straight through every layer along a line and drop one side.
// The removed paper is remembered as UV polygons ("cut masks") so that when an
// earlier fold is replayed during unfolding, the cut-away paper stays gone —
// fold, snip, unfold reveals the cut pattern (kirigami / paper snowflakes).
// ---------------------------------------------------------------------------

function withCutState(frame, state) {
  return { ...frame, cuts: state.cuts || [] };
}

/** What a straight cut right across everything leaves and takes away: { kept, gone, cuts }. */
function cutAcross({ faces }, { p1: [x1, y1], p2: [x2, y2], side }) {
  const origin = v3(x1, y1, 0), planeNormal = norm(cross(v3(0, 0, 1), norm(sub(v3(x2, y2, 0), origin)))), discard = side >= 0 ? 1 : -1;
  const kept = [], gone = [], cuts = [];
  for (const f of faces) {
    const { pos, neg } = cutSheet(f, origin, planeNormal, discard);
    const seg = extractCreaseSegmentUV(pos, neg, origin, planeNormal);
    if (seg) cuts.push(seg);
    const drop = discard > 0 ? pos : neg, keep = discard > 0 ? neg : pos;
    if (keep) kept.push({ pts: keep.pts, uvs: keep.uvs, layer: f.layer, up: f.up });
    if (drop) gone.push({ pts: drop.pts, uvs: drop.uvs, layer: f.layer, up: f.up });
  }
  return { kept, gone, cuts };
}

/**
 * Scissors: straight across everything (`p1`, `p2`, the scrap on that `side`), or along drawn `lines`, each a row of [x, y], where what is
 * no longer joined to most of the paper comes off (`isOther`: where that is what is kept).
 */
function compileCutStep(baseState, step) {
  const lines = step.lines || null;
  const { kept: keepFaces, gone: dropFaces, cuts: newCuts } = (lines ? snipAlong(baseState.faces, lines, !!step.isOther) : cutAcross(baseState, step)) || { kept: baseState.faces, gone: [], cuts: [] };
  const cuts = [...(baseState.cuts || []), ...newCuts];
  const cutMasks = [...(baseState.cutMasks || []), ...dropFaces.map(f => makeCutMask(f.uvs))];
  const [first, last] = lines ? [lines[0][0], lines[0][lines[0].length - 1]] : [step.p1, step.p2], p1 = v3(first[0], first[1], 0), p2 = v3(last[0], last[1], 0);
  const away = lines ? scrapGoes(keepFaces, dropFaces) : scale(norm(cross(v3(0, 0, 1), norm(sub(p2, p1)))), step.side >= 0 ? 1 : -1);
  const guides = lines ? lines.map(line => ({ p1, p2, type: 'cut', path: line.map(([x, y]) => v3(x, y, 0)) })) : [{ p1, p2, type: 'cut' }];
  // (a loose scrap with kept paper over it cannot be lifted off through that)
  const isUnder = dropFaces.map(f => !!f.isLoose && keepFaces.some(k => (k.layer || 0) > (f.layer || 0) + 0.05 && sheetsOverlap(k.pts, f.pts)));
  const evaluate = (t) => {
    const e = easeInOutCubic(t);
    if (e >= 0.999) return { faces: keepFaces, creases: baseState.creases, cuts, guides: [] };
    // The snipped piece is lifted off, goes aside over the paper and fades (`scrap`: so much of it is still to be seen)
    const slide = e * 1.1, lift = 0.3 * (1 - (1 - t) ** 3), scrap = 1 - easeInOutCubic(Math.max(0, t * 2 - 1));
    const moved = dropFaces.map((f, i) => ({
      ...f,
      scrap,
      pts: isUnder[i] ? f.pts : f.pts.map(p => ({ x: p.x + away.x * slide, y: p.y + away.y * slide, z: (p.z || 0) + lift })),
    }));
    return {
      faces: [...keepFaces, ...moved],
      creases: baseState.creases,
      cuts: t > 0 ? cuts : (baseState.cuts || []),
      isInPieces: true,
      guides,
    };
  };
  const endState = {
    faces: keepFaces.map(f => ({ pts: f.pts.map(p => ({ ...p })), uvs: f.uvs.map(u => ({ ...u })), layer: f.layer, ...(f.up ? { up: f.up } : {}) })),
    creases: baseState.creases.map(c => ({ ...c })),
    cuts,
    cutMasks,
    width: baseState.width,
    height: baseState.height,
    rotationDeg: baseState.rotationDeg,
  };
  if (endState.faces.length) compactLayers(endState.faces);
  return {
    evaluate,
    endState,
    physicsNote: '',
    cutInfo: { removedFaces: dropFaces.length, keptFaces: keepFaces.length },
  };
}

/** Which way a scrap leaves: away from the middle of what is kept, towards the hands if it lies there itself. */
function scrapGoes(kept, gone) {
  const middle = (faces) => scale(faces.reduce((s, f) => add(s, scale(polyCentroid(f.pts), polyArea3D(f.pts))), v3(0, 0, 0)), 1 / Math.max(1e-9, faces.reduce((s, f) => s + polyArea3D(f.pts), 0)));
  const way = sub(middle(gone), middle(kept)), len = Math.hypot(way.x, way.y);
  return len > 0.12 ? v3(way.x / len, way.y / len, 0) : v3(0, -1, 0);
}

/** Total paper area (UV units, all layers) on each side of a world-space line — for picking the scrap. */
export function paperAreaBySide(faces, p1, p2) {
  const a = v3(p1[0], p1[1], 0), b = v3(p2[0], p2[1], 0);
  const axis = norm(sub(b, a));
  const planeNormal = norm(cross(v3(0, 0, 1), axis));
  let pos = 0, neg = 0;
  const uvArea = (uvs) => {
    let s = 0;
    for (let i = 0; i < uvs.length; i++) { const p = uvs[i], q = uvs[(i + 1) % uvs.length]; s += p.u * q.v - q.u * p.v; }
    return Math.abs(s) * 0.5;
  };
  for (const f of faces) {
    const sp = splitPolygonByPlane(f.pts, f.uvs, a, planeNormal);
    if (sp.pos) pos += uvArea(sp.pos.uvs);
    if (sp.neg) neg += uvArea(sp.neg.uvs);
  }
  return { pos, neg };
}

/**
 * Compile one planar step. Wraps the folding kernel so every frame and end state
 * carries the scissor-cut bookkeeping (cut edges + removed-paper masks).
 */
/**
 * Flaps folded at the same time may come to lie on one another. Paper cannot do that at once: the
 * one below has to go first. The first fold of the list is the one in the hand, it lies on top.
 * Returns for each fold how many flaps lie below it there, and whom it has to go before.
 */
function takeTurns(moving, infos) {
  const flaps = infos.map((_, k) => moving.filter(f => f.foldIdx === k));
  const at = infos.map((info, k) => flaps[k].map(f => f.pts.map(p => rotateAroundAxis(p, f.hingeOrigin || info.origin, f.hingeAxis || info.axis, info.targetAngle))));
  const isFlat = (k) => infos[k].angleDeg >= 165;
  // Two that stay standing are only in each other's way if they would stand through one another
  const meet = (i, j) => (isFlat(i) && isFlat(j)
    ? at[i].some(a => at[j].some(b => sheetsOverlap(a, b)))
    : !infos[i].raw && !infos[j].raw && flapsCross([i, j].flatMap(k => at[k].map(pts => ({ pts, moving: true, subFoldIdx: k })))));
  const turns = infos.map(() => ({ rank: 0, before: [] }));
  for (let i = infos.length - 2; i >= 0; i--) {
    for (let j = i + 1; j < infos.length; j++) {
      if (infos[i].fType !== infos[j].fType || !meet(i, j)) continue;
      turns[i].rank = Math.max(turns[i].rank, turns[j].rank + 1);
      turns[j].before.push({ other: i, ...flapClearance([flaps[i], flaps[j]], [infos[i], infos[j]]) });
    }
  }
  // Below a flap that stays standing the other one is pushed down as far as that one needs
  turns.forEach(({ before }, k) => {
    const info = infos[k], own = Math.abs(info.targetAngle);
    if (info.raw || own < 1e-6) return;
    const pushed = Math.PI * before.reduce((m, b) => Math.max(m, aheadOf(Math.abs(infos[b.other].targetAngle) / Math.PI, b)), 0);
    if (pushed < own + 1e-3) return;
    const down = pushed > Math.PI * 165 / 180 ? Math.PI : pushed;
    info.targetAngle = Math.sign(info.targetAngle) * down;
    info.angleDeg = down * 180 / Math.PI;
    info.pushed = true;
  });
  return turns;
}

/** Do two flaps folded at the same time stand through one another? */
function flapsCross(faces) {
  const flaps = faces.filter(f => f.moving).map(f => ({ of: f.subFoldIdx, piece: pieceOf(f.pts) }));
  return flaps.some((a, i) => flaps.some((b, j) => j > i && a.of !== b.of && piecesCross(a.piece, b.piece)));
}

/**
 * How two flaps turning about their own creases get past each other. Seen from the point where the
 * creases meet, both are sectors: `c` is the angle between the creases, `rho` how far a flap
 * reaches from its own. (Parallel creases meet far away, there the distances do instead.)
 */
function flapClearance(flaps, infos) {
  const [A, B] = infos.map(q => q.axis), w = sub(infos[1].origin, infos[0].origin), n = cross(A, B), nn = dot(n, n);
  let room, along;
  if (nn < 1e-6) {
    const off = (q, info) => { const d = sub(q, info.origin); return dist(d, scale(info.axis, dot(d, info.axis))); };
    const wide = Math.max(...flaps.flatMap((fs, k) => fs.flatMap(f => f.pts.map(p => off(p, infos[k])))));
    [room, along] = [off(infos[1].origin, infos[0]) / Math.max(1e-6, wide), 1];
  } else {
    const O = add(infos[0].origin, scale(A, dot(cross(w, B), n) / nn));
    const [a, b] = flaps.map((fs, k) => {
      const mid = fs.reduce((m, f) => add(m, sub(polyCentroid(f.pts), O)), v3(0, 0, 0));
      return dot(mid, infos[k].axis) < 0 ? scale(infos[k].axis, -1) : infos[k].axis;
    });
    const turn = (p, ax) => { const d = sub(p, O); return Math.hypot(d.x, d.y, d.z) < 0.02 ? 0 : Math.acos(Math.max(-1, Math.min(1, dot(norm(d), ax)))); };
    const rho = Math.max(...flaps.flatMap((fs, k) => fs.flatMap(f => f.pts.map(p => turn(p, k ? b : a)))));
    along = Math.max(-1, Math.min(1, dot(a, b)));
    room = Math.sqrt(1 - along * along) / Math.max(1e-6, Math.tan(Math.min(rho, 1.55)));
  }
  // A little more than bare geometry asks for, the further they reach over one another the more
  return { room: Math.max(0, room - 0.25 * Math.max(0, 1 + along - room)), along };
}

/** How far a flap (0..1) must have come to be clear of another one that lands on it and is at `part`. */
function aheadOf(part, { room, along }) {
  const b = Math.PI * (1 - part); // still to go for the other one; both together as long as that works
  if (b < 1e-6) return 1;
  const free = room > Math.abs(along) ? Math.atan2(1, Math.sqrt(room * room - along * along)) : Math.PI / 2;
  const tilt = (x) => Math.atan2(1 / Math.tan(x), along);
  const first = Math.max(0, room > Math.abs(along) ? tilt(free) : 0);
  const a = b >= free ? first + (Math.PI - first) * (b - free) / (Math.PI - free)
    : tilt(b) - Math.acos(Math.min(1, room / Math.max(1e-9, Math.hypot(1 / Math.tan(b), along))));
  return 1 - Math.max(0, Math.min(a, b)) / Math.PI;
}

/** Paper that was only ever folded over whole is a packet: there are pockets between its sheets, but nobody would blow into them. */
const isPacket = ({ packet, faces }) => !!packet || faces.every(f => Math.abs(f.layer - faces[0].layer) < 0.01);

/** Is a packet still one after this step? Then all there was beyond the crease has come over. */
function staysPacket(baseState, step, { endState: { faces }, blocked }) {
  if (blocked || !isPacket(baseState)) return false;
  if (['flip', 'rotate', 'cut', 'precrease'].includes(step.type) || step.isPrecrease) return true;
  const folds = step.type === 'multiFold' ? step.folds : step.type === 'valley' || step.type === 'mountain' ? [step] : [];
  return folds.length > 0 && !step.behind && isFlatPaper(faces) && folds.every(({ p1: [x, y], p2: [X, Y], side }) => {
    const L = Math.hypot(X - x, Y - y) * (side >= 0 ? 1 : -1);
    return faces.every(f => f.pts.every(p => ((p.y - y) * (X - x) - (p.x - x) * (Y - y)) / L < 1e-3));
  });
}

export function compilePlanarStep(baseState, step) {
  // What is blown up can only be turned to be looked at: flat again, it can be folded on
  if (step.type !== 'flip' && step.type !== 'rotate' && baseState.faces.some(f => f.ups)) return { ...standsStill(baseState), physicsNote: '', blocked: 'round' };
  const { cuts = [], cutMasks = [] } = baseState, isCut = step.type === 'cut';
  if (cutMasks.length) noteSeams(baseState.faces, baseState.creases);
  const raw = isCut ? compileCutStep(baseState, step) : compilePlanarStepRaw(baseState, step), more = staysPacket(baseState, step, raw) ? { packet: true } : {};
  if (isCut) return { ...raw, endState: { ...raw.endState, ...more } };
  return {
    ...raw,
    evaluate: (t, opts) => ({ ...raw.evaluate(t, opts), cuts }),
    endState: { ...raw.endState, cuts, cutMasks, ...more },
  };
}

/**
 * Apply a list of rigid whole-paper transforms (flip / rotate) that occurred
 * after a fold step so unfolding always animates in the paper's current frame.
 */
function applyRigidOpsToPoint(p, ops, isWay = false) {
  let out = { x: p.x, y: p.y, z: p.z || 0 };
  const origin = v3(0, 0, 0);
  for (const op of ops) {
    if (op.type === 'turn') {
      out = isWay ? op.move.way(out) : op.move.spot(out);
    } else if (op.type === 'flip') {
      const axis = op.axis === 'x' ? v3(1, 0, 0) : v3(0, 1, 0);
      out = rotateAroundAxis(out, origin, axis, Math.PI);
    } else if (op.type === 'rotate') {
      const rad = ((op.angleDeg ?? 90) * Math.PI) / 180;
      out = rotateAroundAxis(out, origin, v3(0, 0, 1), rad);
    }
  }
  return out;
}

/**
 * `ops`: { type: 'flip' | 'rotate', … } turns all the paper; { type: 'turn', move, over, uvs, subs } only the flap
 * with these pieces, see turnWithFolds() (`over`: it has been laid over, or up from there; `subs`: which of the
 * folds of this step lie in it).
 */
function applyRigidOpsToFrame(frame, ops) {
  if (!ops || ops.length === 0) return frame;
  const isPart = ops.some(op => op.type === 'turn');
  return {
    faces: frame.faces.map(f => {
      const c = isPart && uvPolyCentroid(f.uvs), own = isPart ? ops.filter(op => op.type !== 'turn' || op.uvs.some(poly => pointInUVPoly(c, poly))) : ops;
      const flipSign = own.reduce((n, op) => (op.type === 'flip' || op.over ? -n : n), 1);
      // Rotated stacking direction; flips also negate the layer index, so negate it back
      const turned = (q) => { const u = applyRigidOpsToPoint(q, own, true); return flipSign < 0 ? negUp(u) : u; };
      return {
        ...f,
        pts: f.pts.map(p => applyRigidOpsToPoint(p, own)),
        uvs: f.uvs,
        layer: f.layer * flipSign,
        up: turned(upOf(f)),
        ...roundAs(f, turned, flipSign < 0),
      };
    }),
    creases: frame.creases,
    guides: (frame.guides || []).map((g, i) => {
      const own = isPart ? ops.filter(op => op.type !== 'turn' || !op.subs || op.subs.includes(i)) : ops;
      const there = (p) => applyRigidOpsToPoint(p, own);
      return { ...g, p1: there(g.p1), p2: there(g.p2), ...(g.span ? { span: g.span.map(there) } : {}) };
    }),
  };
}

/** The rigid motion that takes a piece of paper from one place to another: for spots, and for directions. */
function motionOf(from, to) {
  const e = from.reduce((m, p, i) => (dist(p, from[(i + 1) % from.length]) > dist(from[m], from[(m + 1) % from.length]) ? i : m), 0);
  const frameOf = (P) => { const x = norm(sub(P[(e + 1) % P.length], P[e])), z = polyNormal(P); return [x, cross(z, x), z]; };
  const a = frameOf(from), b = frameOf(to);
  const way = (q) => a.reduce((m, axis, i) => add(m, scale(b[i], dot(q, axis))), v3(0, 0, 0));
  return { way, spot: (p) => add(to[e], way(sub(p, from[e]))) };
}

function buildEndStateFromFaces(faces, baseState, evaluate = null, raised = false) {
  const endState = {
    faces: faces.map(f => ({
      pts: f.pts.map(p => ({
        x: p.x,
        y: p.y,
        z: Math.abs(p.z) < 1e-4 ? 0 : p.z,
      })),
      uvs: f.uvs.map(u => ({ ...u })),
      layer: f.layer,
      ...(f.up ? { up: f.up } : {}),
    })),
    creases: baseState.creases.map(c => ({ ...c })),
    cuts: baseState.cuts || [],
    cutMasks: baseState.cutMasks || [],
    width: baseState.width,
    height: baseState.height,
    rotationDeg: baseState.rotationDeg,
  };
  if (evaluate) leanAgainst(endState.faces, evaluate, raised);
  compactLayers(endState.faces);
  return endState;
}

function uvPolyArea(uvs) {
  let s = 0;
  for (let i = 0; i < uvs.length; i++) {
    const a = uvs[i], b = uvs[(i + 1) % uvs.length];
    s += a.u * b.v - b.u * a.v;
  }
  return Math.abs(s) * 0.5;
}

export function uvPolyCentroid(uvs) {
  let u = 0, v = 0;
  const n = uvs.length || 1;
  for (let i = 0; i < uvs.length; i++) {
    u += uvs[i].u;
    v += uvs[i].v;
  }
  return { u: u / n, v: v / n };
}

function pointInUVPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].u, yi = poly[i].v, xj = poly[j].u, yj = poly[j].v;
    if (((yi > pt.v) !== (yj > pt.v)) && (pt.u < ((xj - xi) * (pt.v - yi)) / (yj - yi + 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function makeCCWUVPoly(uvs) {
  let s = 0;
  for (let i = 0; i < uvs.length; i++) {
    const a = uvs[i], b = uvs[(i + 1) % uvs.length];
    s += a.u * b.v - b.u * a.v;
  }
  return s < 0 ? uvs.slice().reverse() : uvs.slice();
}

function uvSharedArea(polyA, polyB) {
  const bA = uvBounds(polyA), bB = uvBounds(polyB);
  if (bA.maxU <= bB.minU + 1e-5 || bA.minU >= bB.maxU - 1e-5 || bA.maxV <= bB.minV + 1e-5 || bA.minV >= bB.maxV - 1e-5) {
    return 0;
  }
  const clip = makeCCWUVPoly(polyB);
  let rem = { pts: polyA.map(q => ({ x: q.u, y: q.v, z: 0 })), uvs: makeCCWUVPoly(polyA) };
  for (let k = 0; k < clip.length && rem; k++) {
    const a = clip[k], b = clip[(k + 1) % clip.length];
    rem = splitFaceByUVLine(rem, a.u, a.v, b.u, b.v).left;
  }
  return rem ? uvPolyArea(rem.uvs) : 0;
}

const uvPolySetsOverlap = (setA, setB) => setA.some(a => setB.some(b => uvSharedArea(a, b) > 1e-5));

/**
 * The folds made after number `k` of the stack that lie in its flap `movingUVs` with all they move: they go along
 * when it turns, [{ entry, subs }]. null: one of them reaches beyond the flap, or holds paper that lies on it.
 */
function foldsWithin(activeFoldStack, k, movingUVs) {
  const within = [];
  for (const entry of activeFoldStack.slice(k + 1)) {
    const flaps = getActiveSubFlaps(entry).filter(q => q.movingUVs?.length), subs = [];
    if (!flaps.length) return null;
    for (const { subFoldIdx, movingUVs: own } of flaps) {
      const shared = own.reduce((sum, a) => sum + movingUVs.reduce((n, b) => n + uvSharedArea(a, b), 0), 0), all = own.reduce((sum, a) => sum + uvPolyArea(a), 0);
      if (shared < 1e-5) continue;
      if (shared < all - 3e-5) return null; // (a tiny corner of the other paper is folded along with it)
      subs.push(subFoldIdx);
    }
    if (subs.length) within.push({ entry, subs: subs.includes(null) ? null : subs });
  }
  return within.length && !turnsOnCrease(activeFoldStack[k]) ? null : within;
}

function extractEntryMovingUVs(compiled) {
  const f1 = compiled.evaluate(1.0, { progress: 1, bend: false }).faces;
  return f1.filter(f => f.moving && f.uvs && f.uvs.length >= 3 && uvPolyArea(f.uvs) > 1e-6).map(f => f.uvs);
}

function extractEntrySubFlaps(compiled) {
  const f1 = compiled.evaluate(1.0, { progress: 1, bend: false }).faces;
  const groups = new Map();
  let hasSubIdx = false;
  for (const f of f1) {
    if (!f.moving || !f.uvs || f.uvs.length < 3 || uvPolyArea(f.uvs) <= 1e-6) continue;
    if (Number.isInteger(f.subFoldIdx) && f.subFoldIdx >= 0) {
      hasSubIdx = true;
      let arr = groups.get(f.subFoldIdx);
      if (!arr) { arr = []; groups.set(f.subFoldIdx, arr); }
      arr.push(f.uvs);
    }
  }
  if (!hasSubIdx || groups.size <= 1) {
    return [{ subFoldIdx: null, movingUVs: extractEntryMovingUVs(compiled) }];
  }
  return Array.from(groups.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([subFoldIdx, movingUVs]) => ({ subFoldIdx, movingUVs }));
}

function getActiveSubFlaps(entry) {
  const subs = entry.subFlaps || [{ subFoldIdx: null, movingUVs: entry.movingUVs || [] }];
  if (!entry.unfoldedSubFolds || entry.unfoldedSubFolds.size === 0) return subs;
  return subs.filter(sf => sf.subFoldIdx === null || !entry.unfoldedSubFolds.has(sf.subFoldIdx));
}

/** Does another flap of the very same fold still lie on this one? Then that has to open first. */
function liesUnderPartner(entry, subFlap) {
  const turn = entry.compiled.turns?.[subFlap.subFoldIdx];
  return !!turn && turn.before.some(b => getActiveSubFlaps(entry).some(o => o.subFoldIdx === b.other));
}

function getActiveMovingUVs(entry) {
  const subs = getActiveSubFlaps(entry);
  const out = [];
  for (const sf of subs) {
    for (const poly of (sf.movingUVs || [])) out.push(poly);
  }
  return out;
}

/**
 * A flap folded earlier turned about its crease again: raised and left standing, or laid down.
 * `swing` shows it at any angle between open (0) and as far as it can go (1 = `maxDeg`).
 */
function flapSwing(curState, entry, subFoldIdx, isWhole = false) {
  if (!turnsOnCrease(entry)) return null;
  const sub = turningFlap(entry, subFoldIdx), angles = sub === null && entry.compiled.angles ? getActiveSubFlaps(entry).map(q => flapAngle(entry, q.subFoldIdx)) : [flapAngle(entry, sub)], deg = Math.min(...angles);
  // (flaps that were folded at once swing together as long as they stand as they would then)
  if (angles.length > 1 && deg < 180) {
    const { angles: alike } = turnedTo(entry, null, deg).compiled;
    if (getActiveSubFlaps(entry).some((q, i) => Math.abs(alike[q.subFoldIdx] - angles[i]) > 0.5)) return null;
  }
  const frameAt = isolateFlap(curState, entry, subFoldIdx, isWhole, (deg === 180 ? entry : turnedTo(entry, sub, 180)).compiled, 180);
  if (!frameAt) return null;
  let maxDeg = 180;
  const hits = (how) => foldCollides(how, { meet: isWhole && angles.length > 1 });
  const evaluate = (t, opts) => {
    const k = Math.max(0, Math.min(1, opts && Number.isFinite(opts.progress) ? opts.progress : easeInOutCubic(t)));
    return frameAt((k * maxDeg) / 180, opts);
  };
  if (deg < 165) {
    // Is there anything in the way of laying it down? Then it goes as far as that, and leans on it
    const to = (d) => (t, opts) => frameAt((deg + (d - deg) * (opts?.progress ?? t)) / 180, opts);
    const cannotEndAt = (d) => cannotLieLike(to(d)(1, { progress: 1, bend: false }).faces, curState.faces);
    if (hits(to(180))) {
      let past = 160;
      for (maxDeg = hits(to(past)) ? deg : past; past - maxDeg > 1;) {
        const mid = Math.round((maxDeg + past) / 2);
        if (hits(to(mid))) past = mid;
        else maxDeg = mid;
      }
      if (cannotEndAt(maxDeg)) maxDeg = deg;
    } else if (cannotEndAt(180)) maxDeg = deg;
  }
  return { evaluate, deg, maxDeg, hits };
}

/** Would sheets lie or stand where they cannot, unless they do so already? */
function cannotLieLike(faces, before) {
  if (stackOrderBroken(faces) && !stackOrderBroken(before)) return true;
  return !isFlatPaper(faces) && coversStandingFlap(faces) && !coversStandingFlap(before);
}

function compileStand(curState, entry, subFoldIdx, toDeg, isWhole = false) {
  const swing = flapSwing(curState, entry, subFoldIdx, isWhole);
  if (!swing) return null;
  const { deg } = swing, { turned, compiled } = turnedTo(entry, turningFlap(entry, subFoldIdx), toDeg);
  const evaluate = (t, opts) => {
    const k = Math.max(0, Math.min(1, opts && Number.isFinite(opts.progress) ? opts.progress : easeInOutCubic(t)));
    return swing.evaluate(t, { ...opts, progress: (deg + (toDeg - deg) * k) / swing.maxDeg });
  };
  const frameAt = isolateFlap(curState, entry, subFoldIdx, isWhole, compiled, toDeg), frame = frameAt?.(1, { bend: false });
  if (!frame) return null;
  const endState = buildEndStateFromFaces(frame.faces, curState, evaluate, toDeg < 165);
  const blocked = toDeg > swing.maxDeg + 0.5 || swing.hits(evaluate) || cannotLieLike(endState.faces, curState.faces) ? 'collide' : '';
  return { evaluate, endState, blocked, turned, entryCompiled: compiled, turns: isWhole ? frameAt.turns(1) : null };
}

/** Flaps of one fold that stand at different angles open one after the other, as they get free. */
function compileUnfoldInTurn(curState, entry) {
  const parts = [], opened = new Set(entry.unfoldedSubFolds);
  let state = curState;
  for (let left = getActiveSubFlaps(entry); left.length; left = left.filter(f => !opened.has(f.subFoldIdx))) {
    const open = (f) => compileIsolatedUnfoldEntry(state, { ...entry, unfoldedSubFolds: opened }, f.subFoldIdx);
    const next = left.find(f => !foldCollides(open(f).evaluate)) || left[0];
    parts.push(open(next));
    opened.add(next.subFoldIdx);
    state = parts[parts.length - 1].endState;
  }
  return { evaluate: playInTurn(parts), endState: state, inTurn: parts };
}

/** Several motions, one after the other. */
function playInTurn(parts, lines = null) {
  return (t, opts) => {
    const isLed = opts && Number.isFinite(opts.progress), at = Math.max(0, Math.min(1, isLed ? opts.progress : t)) * parts.length;
    const k = Math.min(parts.length - 1, Math.floor(at)), frame = parts[k].evaluate(at - k, isLed ? { ...opts, progress: at - k } : opts);
    return lines ? { ...frame, guides: [...(frame.guides || []), ...lines.slice(k + 1)] } : frame;
  };
}

/** How many folds a step makes one after the other: strip after strip, or first in front and then behind. */
export const foldsInTurn = (step) => (step?.type === 'inTurn' ? step.folds?.length || 1 : step?.behind ? 2 : 1);

function compileUnfoldEntry(curState, entry) {
  if (entry.turned && getActiveSubFlaps(entry).length > 1) return compileUnfoldInTurn(curState, entry);
  if (entry.belowUnfolded || (entry.unfoldedSubFolds && entry.unfoldedSubFolds.size > 0)) {
    return compileIsolatedUnfoldEntry(curState, entry, null);
  }
  // opts.progress here is the UNFOLD progress (0 = still folded, 1 = fully opened)
  const evaluate = (t, opts) => {
    const u = Math.max(0, Math.min(1, 1 - t));
    const innerOpts = opts && Number.isFinite(opts.progress)
      ? { ...opts, progress: 1 - Math.max(0, Math.min(1, opts.progress)) }
      : opts;
    const raw = applyRigidOpsToFrame(entry.compiled.evaluate(u, innerOpts), entry.postRigids);
    return {
      faces: applyCutMasks(raw.faces, curState.cutMasks),
      creases: curState.creases,
      cuts: curState.cuts || [],
      guides: raw.guides,
    };
  };
  const endEval = evaluate(1.0, { progress: 1, bend: false });
  const endState = buildEndStateFromFaces(endEval.faces, curState);
  return { evaluate, endState };
}

/** The folds a hand can turn about their crease at any time: plain ones, alone or several at once. */
function turnsOnCrease({ step }) {
  const folds = step.type === 'multiFold' ? step.folds || [] : step.type === 'valley' || step.type === 'mountain' ? [step] : [];
  return folds.length > 0 && !step.isPrecrease && !folds.some(f => f.rawAngleDeg !== undefined || f.planeNormal);
}

/** Which of the flaps folded at once is meant, if any: the only one left needs no number. */
function flapOf(entry, subFoldIdx) {
  return entry.compiled.angles ? subFoldIdx ?? getActiveSubFlaps(entry)[0]?.subFoldIdx ?? 0 : null;
}

/** Which one turns: that flap, or null for all that were folded at once. */
const turningFlap = (entry, subFoldIdx) => (subFoldIdx === null && getActiveSubFlaps(entry).length > 1 ? null : flapOf(entry, subFoldIdx));

/** How far a flap has been turned about its crease: 0 open, 180 shut. */
function flapAngle(entry, subFoldIdx = null) {
  const { angles } = entry.compiled;
  return angles ? angles[flapOf(entry, subFoldIdx)] : Math.abs((entry.turned || entry.step).angleDeg ?? 180);
}

/** The fold as if this flap had been turned by `deg` right away. The other ones folded with it stay as they are. */
function turnedTo(entry, subFoldIdx, deg) {
  const { step, base, compiled: { angles } } = entry;
  const turned = step.type === 'multiFold'
    ? { ...step, folds: step.folds.map((f, k) => ({ ...f, angleDeg: subFoldIdx === null || k === subFoldIdx ? deg : angles[k] })) }
    : { ...step, angleDeg: deg };
  const isOne = !angles || subFoldIdx !== null; // (all of them at once wait for each other as they did when they were folded)
  return { turned, compiled: foldOnce(base, { ...turned, ...(isOne ? { turned: true } : {}) }, (own) => compilePlanarStep(base, own)) };
}

/**
 * The layers of a flap's `sheets`, which lie in `pieces` now: a crease made later and opened again
 * leaves each sheet in parts, with numbers of their own.
 */
function layersOfPieces(sheets, pieces, others) {
  const parts = sheets.map(s => pieces.filter(p => pointInUVPoly(uvPolyCentroid(p.uvs), s.uvs)));
  if (parts.every(own => own.length < 2)) return pieces;
  const over = []; // [sheet, sheet or null, layer of the other paper, does the first one lie above?]
  parts.forEach((own, i) => own.forEach((p) => {
    parts.forEach((theirs, j) => { if (j > i) theirs.forEach(q => { if (sheetsOverlap(p.pts, q.pts)) over.push([i, j, 0, p.layer > q.layer]); }); });
    others.forEach(q => { if (sheetsOverlap(p.pts, q.pts)) over.push([i, null, q.layer, p.layer > q.layer]); });
  }));
  let best = null;
  for (const pick of [Math.max, Math.min, (...all) => all.reduce((m, l) => m + l / all.length, 0)]) {
    const layers = parts.map((own, i) => (own.length ? pick(...own.map(p => p.layer)) : sheets[i].layer));
    const wrong = over.filter(([i, j, l, above]) => (above ? layers[i] <= (j === null ? l : layers[j]) : layers[i] >= (j === null ? l : layers[j]))).length;
    if (!best || wrong < best.wrong) best = { wrong, layers };
  }
  return sheets.map((s, i) => ({ uvs: s.uvs, layer: best.layers[i] }));
}

/**
 * Sheets that come to lie on others (`down`, their corners there; `ways`: where each of them comes from):
 * next to which layer of the paper that stays, and on which side of it. Counted along `up`.
 */
function landingPlace(down, up, stay, ways) {
  const under = stay.filter(q => down.some(pts => sheetsOverlap(pts, q.pts))).map(q => (dot(upOf(q), up) < 0 ? -q.layer : q.layer));
  const side = ways.reduce((sum, w) => sum + dot(w, up), 0) >= 0 ? 1 : -1;
  return { side, from: under.length ? (side > 0 ? Math.max(...under) : Math.min(...under)) : 0 };
}

/**
 * Flaps that were folded at once come down together: the one nearer to the paper lands first, the next one may lie on
 * it. `flaps`: [{ sheets, down, up, ways, put }], `sheets` as the fold alone would leave them, `down`, `up` and `ways`
 * as above; `put(side, from)` gives them their layers and returns them as they lie then.
 */
function layInTurn(flaps, stay) {
  const depthOf = ({ sheets, up, ways }) => {
    const { side } = landingPlace([], up, [], ways);
    return Math.min(...sheets.map(f => side * (dot(upOf(f), up) < 0 ? -f.layer : f.layer)));
  };
  let on = stay;
  for (const { down, up, ways, put } of flaps.length > 1 ? [...flaps].sort((a, b) => depthOf(a) - depthOf(b)) : flaps) {
    const { side, from } = landingPlace(down, up, on, ways);
    on = [...on, ...put(side, from)];
  }
}

/**
 * A flap in which more folds were made later on turns on its crease as one body, all its paper the way it lies now
 * (`own`; `stay`: the other paper). `flapAt(k)` is the bare flap as it was folded, at `k` of its way up to `toDeg`,
 * `now` the same at the angle it has now, `layerNow` where its sheets lie when it is open.
 * null if it has left its crease since then, or if it has hold of a sheet that stays.
 */
function turnWithFolds({ stay, own, flapAt, now, layerNow, standsAt, toDeg }) {
  const at = (faces, c) => faces.findIndex(f => pointInUVPoly(c, f.uvs)), mids = own.map(f => uvPolyCentroid(f.uvs));
  const n = own.map(f => polyNormal(f.pts)), c = own.map(f => polyCentroid(f.pts)), stands = standsAt < 165;
  const bodies = new Map(); // (several flaps folded at once turn each on a crease of its own)
  now.forEach((f, i) => {
    const body = bodies.get(f.subFoldIdx) || { sub: f.subFoldIdx, ref: i, uvs: [], own: [], placed: [] };
    if (polyArea3D(f.pts) > polyArea3D(now[body.ref].pts)) body.ref = i;
    body.uvs.push(f.uvs);
    bodies.set(f.subFoldIdx, body);
  });
  const open = flapAt(0).faces, openLayer = [], shutLayer = [], way = [];
  for (let i = 0; i < own.length; i++) {
    const was = now[at(now, mids[i])], body = was && bodies.get(was.subFoldIdx), spot = was && spotInSpace(was, mids[i].u, mids[i].v);
    if (!body) return null;
    body.own.push(i);
    if (spot && dist(spot, c[i]) < 0.01 && dot(polyNormal(was.pts), n[i]) > 0.999) {
      body.placed.push(i);
      openLayer[i] = layerNow(open[at(open, mids[i])]);
      continue;
    }
    let isJoined = false;
    for (const q of stay) forEachUVSeam(own[i], q, () => { isJoined = true; });
    if (isJoined) return null;
  }
  for (const body of bodies.values()) {
    if (!body.placed.length) return null;
    const lead = body.placed.reduce((m, i) => (polyArea3D(own[i].pts) > polyArea3D(own[m].pts) ? i : m)), up = upOf(own[lead]);
    // What was folded over on it lies in its plane. The order of the sheets, seen from where it is open
    const inPlane = body.own.filter(i => Math.abs(dot(n[i], n[lead])) > 0.9995 && Math.abs(dot(n[lead], sub(c[i], c[lead]))) < 0.015);
    for (const i of inPlane) way[i] = dot(upOf(own[i]), up) < 0 ? -1 : 1;
    const order = (i) => (stands ? 1 : -1) * way[i] * own[i].layer;
    const later = inPlane.filter(i => openLayer[i] === undefined), ranks = [...new Set(later.map(order))].sort((p, q) => p - q);
    const beside = new Map(later.map(i => [i, inPlane.filter(j => j !== i && sheetsOverlap(own[i].pts, own[j].pts))])), below = new Map();
    // (what lies above a sheet has to stay below all that lies above that one)
    for (const i of [...later].sort((i, j) => order(j) - order(i))) {
      const on = beside.get(i).filter(j => order(j) > order(i));
      below.set(i, Math.min(...on.map(j => openLayer[j] ?? below.get(j))));
    }
    ranks.forEach((rank, r) => {
      // (sheets with one number go on having one number: they lie side by side)
      const same = later.filter(i => order(i) === rank), share = (r + 1) / (ranks.length + 1);
      const room = same.map((i) => {
        const under = beside.get(i).filter(j => order(j) < rank).map(j => openLayer[j]), near = body.placed.filter(j => order(j) !== rank);
        const lo = under.length ? Math.max(...under) : Math.max(...near.filter(j => order(j) < rank).map(j => openLayer[j]).filter(l => l < below.get(i)));
        return { lo, hi: Math.min(below.get(i), ...(below.get(i) < Infinity ? [] : near.filter(j => order(j) > rank).map(j => openLayer[j]).filter(l => l > lo))) };
      });
      const all = { lo: Math.max(...room.map(q => q.lo)), hi: Math.min(...room.map(q => q.hi)) };
      same.forEach((i, q) => {
        const { lo, hi } = all.hi > all.lo ? all : room[q], level = body.placed.map(j => (order(j) === rank ? openLayer[j] : NaN)).find(l => l > lo && l < hi);
        openLayer[i] = level ?? (lo > -Infinity ? lo + Math.min(0.4, hi > lo ? (hi - lo) * 0.5 : 0.4) * share : hi < Infinity ? hi - 0.4 * (1 - share) : openLayer[body.placed[0]]);
      });
    });
    // An end that is folded around a sheet that stays has hold of it
    if (!stands && stay.some((q) => {
      if (Math.abs(dot(polyNormal(q.pts), n[lead])) < 0.9995 || Math.abs(dot(n[lead], sub(polyCentroid(q.pts), c[lead]))) > 0.015) return false;
      const on = inPlane.filter(i => sheetsOverlap(own[i].pts, q.pts)), isOver = (i) => way[i] * own[i].layer > q.layer * (dot(upOf(q), up) < 0 ? -1 : 1);
      return later.some(i => on.includes(i) && on.some(j => isOver(j) !== isOver(i)));
    })) return null;
    Object.assign(body, { lead, inPlane, order });
  }
  const bodyOf = own.map((_, i) => [...bodies.values()].find(q => q.own.includes(i)));
  const moves = (faces) => new Map([...bodies.values()].map((body) => {
    const to = faces[at(faces, uvPolyCentroid(now[body.ref].uvs))], from = open[at(open, uvPolyCentroid(now[body.ref].uvs))];
    const up0 = upOf(from), tilted = motionOf(from.pts, to.pts).way(up0);
    return [body, { ...motionOf(now[body.ref].pts, to.pts), up: upOf(to), up0, tilted, over: (1 - dot(tilted, up0)) / 2 }];
  }));
  // Open, the sheets need an order that real paper can have
  const opened = moves(open), all = [...stay, ...own.map((f, i) => ({ ...f, pts: f.pts.map(opened.get(bodyOf[i]).spot), up: opened.get(bodyOf[i]).up, layer: openLayer[i] ?? f.layer }))];
  const first = stay.length, flat = own.map((_, i) => i).filter(i => openLayer[i] !== undefined), above = [], onto = [];
  for (const i of flat) {
    const { order, inPlane, placed } = bodyOf[i];
    for (const j of inPlane) if (order(i) > order(j) && sheetsOverlap(own[i].pts, own[j].pts)) above.push([first + i, first + j]);
    for (let j = 0; j < first; j++) {
      if (dot(upOf(all[first + i]), upOf(stay[j])) > 0 && sheetsOverlap(all[first + i].pts, stay[j].pts)) (placed.includes(i) ? above : onto).push(openLayer[i] > stay[j].layer ? [first + i, j] : [j, first + i]);
    }
  }
  if (stackOrderBroken(all) || above.some(([i, j]) => all[i].layer <= all[j].layer)) {
    const loose = all.map((_, k) => k >= first && flat.includes(k - first)), settled = settleSheets(all, loose, [...above, ...onto]) || settleSheets(all, loose, above);
    if (settled) for (const i of flat) openLayer[i] = settled[first + i];
  }
  // Shut, it has its place in the stack. If it stands now it comes down on what lies there by now
  const lying = stands && toDeg >= 165 ? [bodies.size > 1 ? 0.25 : 0.9, 1].map(k => flapAt(k).faces) : null, landing = lying?.map(moves);
  if (!lying) for (const { inPlane } of bodies.values()) for (const i of inPlane) shutLayer[i] = way[i] * own[i].layer;
  else layInTurn([...bodies.values()].map((body) => {
    const { inPlane, order } = body, [near, there] = landing.map(q => q.get(body)), down = inPlane.map(i => own[i].pts.map(there.spot));
    return {
      sheets: lying[1].filter(f => f.subFoldIdx === body.sub), down, up: there.up,
      // (it comes down from the side of its own sheets: an end folded back over the crease is on the other side of it)
      ways: body.placed.map(i => sub(near.spot(c[i]), there.spot(c[i]))),
      put: (side, from) => {
        const ranks = [...new Set(inPlane.map(i => -order(i)))].sort((p, q) => side * (p - q));
        return inPlane.map((i, k) => ({ pts: down[k], up: there.up, layer: shutLayer[i] = from + side * (1 + ranks.indexOf(-order(i))) }));
      },
    };
  }), stay);
  const isThere = (k) => (stands ? Math.abs(k * toDeg - standsAt) < 0.5 : k * toDeg > 179.5);
  const frameAt = (k, opts, t = null) => {
    const { faces, guides } = flapAt(k, opts && { ...opts, bend: false }, t), to = moves(faces), isOver = k > 0.51 && toDeg >= 165;
    return {
      guides,
      faces: own.map((f, i) => {
        const body = bodyOf[i], m = to.get(body), isFlat = way[i] !== undefined, isBack = way[i] < 0, asNow = isThere(k);
        const rises = (q) => (toDeg >= 165 ? (shutLayer[q] + openLayer[q]) * m.over : 0), up = isFlat && !asNow ? (isBack ? negUp(m.up) : m.up) : asNow ? upOf(f) : m.way(upOf(f));
        const raised = add(isFlat ? scale(m.tilted, openLayer[i]) : scale(up, f.layer), scale(m.up0, rises(isFlat ? i : body.lead)));
        return {
          pts: f.pts.map(m.spot), uvs: f.uvs, up, raised: f.pts.map(() => raised), moving: true,
          layer: !isFlat || asNow ? f.layer : way[i] * (isOver ? shutLayer[i] : openLayer[i]),
          ...(body.sub === undefined ? {} : { subFoldIdx: body.sub }), ...(f.creepShift ? { creepShift: m.way(f.creepShift) } : {}),
        };
      }),
    };
  };
  /** What becomes of the folds in it once it has got to `k`: see applyRigidOpsToFrame() */
  const turns = (k) => [...moves(flapAt(k).faces)].map(([body, { way: turn, spot }]) => ({ type: 'turn', move: { way: turn, spot }, over: stands === (k * toDeg >= 165), uvs: body.uvs }));
  return { frameAt, turns };
}

/** The folds that lie in a flap have gone along with it: from now on they are where it is, and may lie on `others`. */
function goAlong(within, turns, others) {
  for (const e of others) Object.assign(e, { belowUnfolded: true, stirred: true });
  for (const { entry } of within || []) {
    const own = getActiveSubFlaps(entry).filter(q => q.movingUVs?.length);
    for (const turn of turns || []) {
      const isIn = (uvs) => turn.uvs.some(poly => pointInUVPoly(uvPolyCentroid(uvs), poly));
      if (!own.some(q => q.movingUVs.some(isIn))) continue;
      // (one made through two flaps goes along with both, its line with the first)
      const subs = own.filter(q => isIn(q.movingUVs[0])).map(q => q.subFoldIdx);
      entry.postRigids.push({ ...turn, subs: subs.includes(null) ? null : subs });
    }
  }
}

/**
 * One flap of a fold made earlier, all the other paper as it lies now. The result shows it anywhere
 * on its way: 0 open … 1 as far as `compiled` folds it (`toDeg`). `isWhole`: with the folds made in it
 * later on, see turnWithFolds(); null if it cannot turn like that.
 */
function isolateFlap(curState, entry, targetSubFoldIdx, isWhole = false, compiled = entry.compiled, toDeg = flapAngle(entry, targetSubFoldIdx)) {
  entry = { ...entry, postRigids: [...(entry.postRigids || [])] }; // as it is now: the paper may be turned over later on
  let movingUVs;
  if (targetSubFoldIdx !== null && entry.subFlaps) {
    const sf = entry.subFlaps.find(s => s.subFoldIdx === targetSubFoldIdx);
    movingUVs = sf ? sf.movingUVs : [];
  } else {
    movingUVs = getActiveMovingUVs(entry);
  }
  const inMoving = (uvPt) => movingUVs.some(poly => pointInUVPoly(uvPt, poly));

  const stayCurFaces = [];
  const foldedCurFaces = [];
  for (const f of curState.faces) {
    const c = uvPolyCentroid(f.uvs);
    if (inMoving(c)) foldedCurFaces.push(f);
    else stayCurFaces.push(f);
  }

  const fZero = applyRigidOpsToFrame(compiled.evaluate(0, { progress: 0, bend: false }), entry.postRigids).faces;
  const fZeroStay = fZero.filter(f => !f.moving);
  // How the numbers of the layers have changed since then
  const sheetAt = (c) => entry.base?.faces.findIndex(f => pointInUVPoly(c, f.uvs)) ?? -1;
  const shifts = [];
  for (const sc of stayCurFaces) {
    const c = uvPolyCentroid(sc.uvs);
    const match = fZeroStay.find(fo => pointInUVPoly(c, fo.uvs));
    if (!match || dot(polyNormal(sc.pts), polyNormal(match.pts)) <= 0.98) continue;
    const then = spotInSpace(match, c.u, c.v);
    shifts.push({ from: match.layer, by: sc.layer - match.layer, c, sc, stayed: !!then && dist(then, polyCentroid(sc.pts)) < 0.01 });
  }
  let layerNow = ({ layer }) => layer + (shifts[0]?.by ?? 0);

  const apart = targetSubFoldIdx !== null || getActiveSubFlaps(entry).length === 1; // no other flap to wait for
  const flapAt = (k, opts, t = null, fold = compiled) => {
    const raw = applyRigidOpsToFrame(t === null ? fold.evaluate(k, { ...opts, progress: k, apart }) : fold.evaluate(t, { ...opts, apart }), entry.postRigids);
    const filteredMoving = raw.faces.filter(f => {
      if (!f.moving) return false;
      if (targetSubFoldIdx !== null) return f.subFoldIdx === targetSubFoldIdx;
      if (entry.unfoldedSubFolds && entry.unfoldedSubFolds.size > 0 && Number.isInteger(f.subFoldIdx)) {
        return !entry.unfoldedSubFolds.has(f.subFoldIdx);
      }
      return true;
    });
    return { faces: applyCutMasks(filteredMoving, curState.cutMasks), guides: raw.guides };
  };

  // Other flaps may have moved: every sheet has to find its way back between them
  const open = flapAt(0, { bend: false }).faces, coming = flapAt(0.04, { bend: false }).faces, was = new Map(shifts.map(q => [q.sc, q]));
  // Above or below this sheet? As before, if that one has not moved since. One that lies across the
  // flap still does so when it is open, and on any other the flap comes down from its own side.
  const comesOver = (f, i, q) => {
    const on = foldedCurFaces.find(p => pointInUVPoly(uvPolyCentroid(p.uvs), f.uvs) && sheetsOverlap(p.pts, q.pts)), then = was.get(q);
    if (on) return on.layer > q.layer;
    if (then?.stayed) return f.layer > then.from;
    const n = polyNormal(q.pts);
    return dot(sub(polyCentroid(coming[i].pts), polyCentroid(q.pts)), n) * dot(n, upOf(q)) > 0;
  };
  const met = open.map((f, i) => stayCurFaces.filter(q => dot(upOf(f), upOf(q)) > 0 && sheetsOverlap(f.pts, q.pts))
    .map(q => ({ sheet: q, from: was.get(q)?.from, layer: q.layer, over: comesOver(f, i, q) })));
  const beside = open.map((f, i) => open.map((q, j) => j).filter(j => j !== i && sheetsOverlap(f.pts, open[j].pts)));
  const wrong = (now) => open.reduce((n, f, i) => n
    + met[i].filter(q => Math.abs(now[i] - q.layer) < 1e-3 || (now[i] > q.layer) !== q.over).length
    + beside[i].filter(j => j > i && (Math.abs(now[i] - now[j]) < 1e-3 || (now[i] > now[j]) !== (f.layer > open[j].layer))).length, 0);
  const shifted = open.map(layerNow);
  if ((shifts.length && entry.belowUnfolded) || shifts.some(q => Math.abs(q.by - shifts[0].by) > 1e-6) || wrong(shifted)) {
    // It goes by the paper it is joined to, by another part of the same sheet, or by the one that was next to it …
    const level = []; // (flat again it is one sheet with the paper it is joined to)
    const parts = !shifts.length ? shifted : open.map((f, i) => {
      const { uvs, layer } = f, own = sheetAt(uvPolyCentroid(uvs));
      let part = null, longest = 0;
      for (const q of shifts) {
        let len = 0;
        if (Math.abs(q.from - layer) < 1e-3) forEachUVSeam(f, q.sc, (e, t0, t1) => { len += (t1 - t0) * dist(f.pts[e], f.pts[(e + 1) % f.pts.length]); });
        if (len > longest + 1e-6) { part = q; longest = len; }
      }
      level[i] = part?.sc.layer;
      part ||= shifts.find(q => own >= 0 && (q.sheet ??= sheetAt(q.c)) === own)
        || shifts.reduce((m, q) => (Math.abs(q.from - layer) < Math.abs(m.from - layer) ? q : m));
      return part.sc.layer + 0.2 * (layer - part.from) + 0.01 * layer + 0.003;
    });
    // … or it is put between those that lay above and below it, one after the other
    const between = [];
    open.map((f, i) => i).sort((i, j) => open[i].layer - open[j].layer).forEach((i) => {
      const { layer } = open[i], sheets = met[i].filter(q => q.from !== undefined);
      const lo = Math.max(...sheets.filter(q => q.from < layer).map(q => q.layer), ...beside[i].filter(j => between[j] !== undefined).map(j => between[j]));
      const hi = Math.min(...sheets.filter(q => q.from > layer).map(q => q.layer));
      const free = (l) => l > lo && l < hi && !met[i].some(q => Math.abs(q.layer - l) < 1e-3);
      between[i] = [parts[i], hi === Infinity ? lo + 0.53 : lo === -Infinity ? hi - 0.53 : (lo + hi) / 2].find(free) ?? parts[i];
    });
    const amiss = (now) => wrong(now) + (stackOrderBroken([...stayCurFaces, ...open.map((f, i) => ({ ...f, layer: now[i] }))]) ? 0.5 : 0);
    let best = null, least = Infinity;
    for (const now of [parts.map((l, i) => level[i] ?? l), parts, between, shifted]) {
      const much = least && amiss(now);
      if (much < least) { best = now; least = much; }
    }
    if (least) {
      const all = [...stayCurFaces, ...open.map((f, i) => ({ ...f, layer: best[i] }))], first = stayCurFaces.length;
      const above = open.flatMap((f, i) => [
        ...met[i].map(q => (q.over ? [first + i, stayCurFaces.indexOf(q.sheet)] : [stayCurFaces.indexOf(q.sheet), first + i])),
        ...beside[i].filter(j => f.layer > open[j].layer).map(j => [first + i, first + j]),
      ]);
      best = settleSheets(all, all.map((_, k) => k >= first), above)?.slice(first) ?? best;
    }
    layerNow = (mf) => {
      const c = uvPolyCentroid(mf.uvs), i = open.findIndex(f => Math.abs(f.layer - mf.layer) < 1e-6 && pointInUVPoly(c, f.uvs));
      return best[i < 0 ? open.findIndex(f => pointInUVPoly(c, f.uvs)) : i] ?? mf.layer;
    };
  }

  const standsAt = flapAngle(entry, targetSubFoldIdx), stands = standsAt < 165;
  if (isWhole) {
    const bare = { bend: false }, whole = turnWithFolds({
      stay: stayCurFaces, own: foldedCurFaces, flapAt: (k, opts = bare, t) => flapAt(k, opts, t), now: flapAt(1, bare, null, entry.compiled).faces, layerNow, standsAt, toDeg,
    });
    return whole && Object.assign((k, opts, t = null) => {
      const { faces, guides } = whole.frameAt(k, opts, t);
      return { faces: [...stayCurFaces, ...faces], creases: curState.creases, cuts: curState.cuts || [], guides };
    }, { turns: whole.turns });
  }

  // Shut, a flap has its place in the stack. One that stands comes down on what lies there by now
  let places = null;
  const placeInStack = () => {
    if (!stands) return layersOfPieces(flapAt(1, { bend: false }).faces, foldedCurFaces, stayCurFaces);
    const [near, lying] = [apart ? 0.9 : 0.25, 1].map(k => flapAt(k, { bend: false }).faces), laid = []; // (one of several flaps may be there early)
    layInTurn([...new Set(lying.map(f => f.subFoldIdx))].map((flap) => {
      const sheets = lying.filter(f => f.subFoldIdx === flap), lead = sheets.find(f => stayCurFaces.some(q => facesShareUVSeam(f, q))) || sheets[0];
      const up = upOf(lead), n = polyNormal(lead.pts), along = (f) => (dot(upOf(f), up) < 0 ? -1 : 1);
      // (what stands on the flap goes on standing)
      const down = lying.map((_, i) => i).filter(i => lying[i].subFoldIdx === flap && Math.abs(dot(polyNormal(lying[i].pts), n)) > 0.9995 && Math.abs(dot(n, sub(polyCentroid(lying[i].pts), polyCentroid(lead.pts)))) < 0.015);
      return {
        sheets, down: down.map(i => lying[i].pts), up, ways: down.map(i => sub(polyCentroid(near[i].pts), polyCentroid(lying[i].pts))),
        put: (side, from) => {
          const own = [...new Set(down.map(i => along(lying[i]) * lying[i].layer))].sort((p, q) => side * (p - q));
          const put = down.map(i => ({ ...lying[i], layer: along(lying[i]) * (from + side * (1 + own.indexOf(along(lying[i]) * lying[i].layer))) }));
          laid.push(...put);
          return put;
        },
      };
    }), stayCurFaces);
    return laid;
  };

  // (`t`: played by itself, some folds then move in stages)
  return (k, opts, t = null) => {
    const { faces, guides } = flapAt(k, opts, t);
    return {
      faces: [...stayCurFaces, ...faces.map(mf => {
        let layer = layerNow(mf);
        const asNow = stands && Math.abs(k * toDeg - standsAt) < 0.5;
        if (asNow || (k > 0.51 && toDeg >= 165)) {
          const c = uvPolyCentroid(mf.uvs);
          const place = (asNow ? foldedCurFaces : places ||= placeInStack()).find(fc => pointInUVPoly(c, fc.uvs));
          if (place) layer = place.layer;
        }
        return { ...mf, layer, moving: true };
      })],
      creases: curState.creases,
      cuts: curState.cuts || [],
      guides,
    };
  };
}

/** `isWhole`: with the folds in it that were made later on (null if it cannot turn like that). */
function compileIsolatedUnfoldEntry(curState, entry, targetSubFoldIdx = null, isWhole = false) {
  const frameAt = isolateFlap(curState, entry, targetSubFoldIdx, isWhole);
  if (!frameAt) return null;
  const evaluate = (t, opts) => {
    if (opts && Number.isFinite(opts.progress)) return frameAt(1 - Math.max(0, Math.min(1, opts.progress)), opts);
    const u = Math.max(0, Math.min(1, 1 - t));
    return frameAt(easeInOutCubic(u), opts, u);
  };
  const endEval = evaluate(1.0, { progress: 1, bend: false });
  const endState = buildEndStateFromFaces(endEval.faces, curState, evaluate);
  return { evaluate, endState, turns: isWhole ? frameAt.turns(0) : null };
}

function canUnfoldSubFlapAlone(curState, activeFoldStack, k, subFlap) {
  const m = activeFoldStack.length;
  if (k < 0 || k >= m || !subFlap || !subFlap.movingUVs || subFlap.movingUVs.length === 0) return false;
  if (!activeFoldStack[k].turned && liesUnderPartner(activeFoldStack[k], subFlap)) return false;
  const within = foldsWithin(activeFoldStack, k, subFlap.movingUVs);
  const iso = within && compileIsolatedUnfoldEntry(curState, activeFoldStack[k], subFlap.subFoldIdx, within.length > 0);
  if (!iso) return false;
  const curArea = curState.faces.reduce((acc, f) => acc + uvPolyArea(f.uvs), 0);
  const endArea = iso.endState.faces.reduce((acc, f) => acc + uvPolyArea(f.uvs), 0);
  if (Math.abs(curArea - endArea) > 1e-4) return false;
  if (foldTears(iso.evaluate)) return false;
  if (foldCollides(iso.evaluate)) return false;
  return !cannotLieLike(iso.endState.faces, curState.faces);
}

function canUnfoldEntryAlone(curState, activeFoldStack, k) {
  const m = activeFoldStack.length;
  if (k < 0 || k >= m) return false;
  const entry = activeFoldStack[k];
  if (k === m - 1 && !entry.stirred) return true; // it opens the way it came
  const myUVs = getActiveMovingUVs(entry);
  if (myUVs.length === 0) return false;
  const within = foldsWithin(activeFoldStack, k, myUVs);
  const iso = within && compileIsolatedUnfoldEntry(curState, entry, null, within.length > 0);
  if (!iso) return false;
  const curArea = curState.faces.reduce((acc, f) => acc + uvPolyArea(f.uvs), 0);
  const endArea = iso.endState.faces.reduce((acc, f) => acc + uvPolyArea(f.uvs), 0);
  if (Math.abs(curArea - endArea) > 1e-4) return false;
  if (foldTears(iso.evaluate)) return false;
  if (foldCollides(iso.evaluate, { meet: within.length > 0 })) return false;
  return !cannotLieLike(iso.endState.faces, curState.faces);
}

function compileUnfoldAllEntries(curState, stackEntries) {
  if (!stackEntries.length) {
    const endState = clonePaperState(curState);
    return {
      evaluate: () => ({ faces: curState.faces, creases: curState.creases, cuts: curState.cuts || [], guides: [] }),
      endState,
    };
  }
  const ordered = stackEntries.slice().reverse();
  const k = ordered.length;
  if (ordered.some(e => e.belowUnfolded || (e.unfoldedSubFolds && e.unfoldedSubFolds.size > 0))) {
    const seq = [], left = stackEntries.map(e => ({ ...e, postRigids: [...(e.postRigids || [])] }));
    let sim = curState;
    while (left.length) {
      // The last fold opens first, unless a flap was raised that stands in its way
      let next = left.length - 1;
      while (next >= 0 && !canUnfoldEntryAlone(sim, left, next)) next--;
      const within = next < 0 ? null : foldsWithin(left, next, getActiveMovingUVs(left[next])), [entry] = left.splice(next, 1); // (-1: the last one)
      const comp = within?.length ? compileIsolatedUnfoldEntry(sim, entry, null, true) : compileUnfoldEntry(sim, entry);
      if (within?.length) goAlong(within, comp.turns, left);
      seq.push(comp);
      sim = comp.endState;
    }
    const evaluate = (t, opts) => {
      const clamped = Math.max(0, Math.min(1, t));
      if (clamped >= 1) return { faces: sim.faces, creases: curState.creases, cuts: curState.cuts || [], guides: [] };
      const scaled = clamped * k;
      const idx = Math.min(k - 1, Math.floor(scaled));
      return seq[idx].evaluate(scaled - idx, opts && { ...opts, progress: undefined });
    };
    return { evaluate, endState: sim };
  }
  const evaluate = (t, opts) => {
    const clamped = Math.max(0, Math.min(1, t));
    if (clamped >= 1) {
      const last = ordered[k - 1];
      const raw = applyRigidOpsToFrame(last.compiled.evaluate(0), last.postRigids);
      return { faces: applyCutMasks(raw.faces, curState.cutMasks), creases: curState.creases, cuts: curState.cuts || [], guides: [] };
    }
    const scaled = clamped * k;
    const idx = Math.min(k - 1, Math.floor(scaled));
    const localT = scaled - idx;
    const entry = ordered[idx];
    const raw = applyRigidOpsToFrame(entry.compiled.evaluate(1 - localT, opts && { ...opts, progress: undefined }), entry.postRigids);
    return {
      faces: applyCutMasks(raw.faces, curState.cutMasks),
      creases: curState.creases,
      cuts: curState.cuts || [],
      guides: raw.guides,
    };
  };
  const endEval = evaluate(1.0);
  const endState = buildEndStateFromFaces(endEval.faces, curState);
  return { evaluate, endState };
}

/**
 * Extract folded -> unfolded handle pairs for an active fold (or a single sub-flap of a multiFold)
 * so users can pull a folded corner/edge back outward to unfold it intuitively in 3D.
 */
function computeUnfoldHint(curState, entry, targetSubFoldIdx = null, isTop = true, isWhole = false) {
  const rigid = { bend: false }, unfoldCompiled = (targetSubFoldIdx !== null || !isTop)
    ? compileIsolatedUnfoldEntry(curState, entry, targetSubFoldIdx, isWhole)
    : compileUnfoldEntry(curState, entry);
  const masks = curState.cutMasks;
  const keepFace = (f) => {
    if (!f.moving) return false;
    if (targetSubFoldIdx !== null) return f.subFoldIdx === targetSubFoldIdx;
    if (entry.unfoldedSubFolds && entry.unfoldedSubFolds.size > 0 && Number.isInteger(f.subFoldIdx)) {
      return !entry.unfoldedSubFolds.has(f.subFoldIdx);
    }
    return true;
  };
  const [f0, fMid, f1] = [0, 0.5, 1].map(k => (isWhole ? unfoldCompiled.evaluate(1 - k, { ...rigid, progress: 1 - k }).faces.filter(f => f.moving)
    : applyCutMasks(applyRigidOpsToFrame(entry.compiled.evaluate(k, { ...rigid, progress: k }), entry.postRigids).faces.filter(keepFace), masks)));
  const candidates = [];
  let maxDist = 0;

  // (a flap that was turned is turned back, not pulled open)
  const count = entry.step.type === 'reangle' ? 0 : Math.min(f0.length, f1.length, fMid.length);
  for (let i = 0; i < count; i++) {
    const pts0 = f0[i].pts;
    const pts1 = f1[i].pts;
    const ptsM = fMid[i].pts;
    const n = Math.min(pts0.length, pts1.length, ptsM.length);
    for (let j = 0; j < n; j++) {
      const a0 = pts0[j];
      const a1 = pts1[j];
      const aM = ptsM[j];
      const d = Math.hypot(a1.x - a0.x, a1.y - a0.y, (a1.z || 0) - (a0.z || 0));
      if (d > 0.16) {
        if (d > maxDist) maxDist = d;
        candidates.push({
          folded: v3(a1.x, a1.y, a1.z || 0),
          unfolded: v3(a0.x, a0.y, a0.z || 0),
          mid: v3(aM.x, aM.y, aM.z || 0),
          dist: d,
        });
      }
      // Also include edge midpoints so dragging the middle of a folded edge works too
      const k = (j + 1) % n;
      const b0 = pts0[k];
      const b1 = pts1[k];
      const bM = ptsM[k];
      const m0 = v3((a0.x + b0.x) * 0.5, (a0.y + b0.y) * 0.5, ((a0.z || 0) + (b0.z || 0)) * 0.5);
      const m1 = v3((a1.x + b1.x) * 0.5, (a1.y + b1.y) * 0.5, ((a1.z || 0) + (b1.z || 0)) * 0.5);
      const mM = v3((aM.x + bM.x) * 0.5, (aM.y + bM.y) * 0.5, ((aM.z || 0) + (bM.z || 0)) * 0.5);
      const dm = Math.hypot(m1.x - m0.x, m1.y - m0.y, m1.z - m0.z);
      if (dm > 0.16) {
        if (dm > maxDist) maxDist = dm;
        candidates.push({ folded: m1, unfolded: m0, mid: mM, dist: dm });
      }
    }
  }

  const pairs = [];
  const threshold = Math.max(0.18, maxDist * 0.62);
  candidates.sort((a, b) => b.dist - a.dist);
  for (const c of candidates) {
    if (c.dist < threshold) continue;
    const dup = pairs.some(p =>
      Math.hypot(p.folded.x - c.folded.x, p.folded.y - c.folded.y) < 0.08
      && Math.hypot(p.unfolded.x - c.unfolded.x, p.unfolded.y - c.unfolded.y) < 0.08
    );
    if (!dup) pairs.push(c);
  }

  let swing;
  let movingUVs;
  if (targetSubFoldIdx !== null && entry.subFlaps) {
    const sf = entry.subFlaps.find(s => s.subFoldIdx === targetSubFoldIdx);
    movingUVs = sf ? sf.movingUVs : [];
  } else {
    movingUVs = getActiveMovingUVs(entry);
  }
  return {
    foldId: entry.foldId,
    subFoldIdx: targetSubFoldIdx,
    isTop,
    movingUVs,
    step: entry.step,
    label: entry.step.label || entry.step.technique || '접기',
    pairs,
    evaluateUnfold: unfoldCompiled.evaluate,
    /** The same flap between open and shut, to leave it standing anywhere on the way (or null). */
    get swing() { return (swing ??= flapSwing(curState, entry, targetSubFoldIdx, isWhole) || false) || null; },
  };
}

/**
 * Given a compiled planar timeline and an optional UV point `{ u, v }` on the clicked/touched
 * visible face, determine the best active fold (or individual multiFold sub-flap) to unfold:
 *  - If `uvPt` hits an active folded flap whose fold is either top-of-stack OR geometrically
 *    independent (`canUnfoldAlone`), unfolds that exact flap (`unfoldLast` or `unfoldTarget`).
 *  - If a multiFold entry has 2+ remaining sub-flaps, returns `unfoldTarget` with `targetSubFoldIdx`.
 *  - Otherwise falls back to `unfoldLast` (the most recent active fold).
 */
export function findUnfoldTargetForUV(compiledTimeline, uvPt = null) {
  const list = compiledTimeline?.activeFolds;
  if (!list || list.length === 0) return null;
  const top = list[list.length - 1];
  if (uvPt && Number.isFinite(uvPt.u) && Number.isFinite(uvPt.v)) {
    for (let k = list.length - 1; k >= 0; k--) {
      const item = list[k];
      if (item.subFlaps && item.subFlaps.length >= 2) {
        const hitSf = item.subFlaps.find(sf => sf.movingUVs && sf.movingUVs.some(poly => pointInUVPoly(uvPt, poly)));
        if (hitSf && (item.isTop || item.canUnfoldAlone)) {
          return { type: 'unfoldTarget', targetFoldId: item.foldId, targetSubFoldIdx: hitSf.subFoldIdx, step: item.step, isTargeted: true };
        }
        if (hitSf) break;
      }
      if (item.movingUVs && item.movingUVs.some(poly => pointInUVPoly(uvPt, poly))) {
        if (item.isTop) {
          return { type: 'unfoldLast', targetFoldId: item.foldId, step: item.step, isTargeted: true };
        }
        if (item.canUnfoldAlone) {
          return { type: 'unfoldTarget', targetFoldId: item.foldId, step: item.step, isTargeted: true };
        }
        break;
      }
    }
  }
  return { type: 'unfoldLast', targetFoldId: top.foldId, step: top.step, isTargeted: false };
}

/**
 * Compile an entire sequence of planar steps into a timeline evaluator.
 */
/**
 * Steps already worked out are kept with the paper state they start from, so adding, undoing or
 * reopening a step does not work out all the earlier ones again. A state object stands for one exact
 * history (every step ends in a state of its own), so state + step says all there is to know.
 */
const foldedBefore = new WeakMap();
const opensAloneFrom = new WeakMap();
const startingSheets = new Map();
const MAX_KEPT_SHEETS = 4, MAX_KEPT_STEPS = 6;
const PART_ID = 1 / 16; // a step that makes several folds in turn: the second one is known as 3.0625, if the step is number 3

function foldOnce(state, step, fold) {
  let known = foldedBefore.get(state);
  if (!known) foldedBefore.set(state, known = new Map());
  const key = JSON.stringify(step);
  let compiled = known.get(key);
  if (!compiled) {
    compiled = fold(JSON.parse(key)); // (its own copy: the caller may change the step later)
    if (compiled.endState === state) compiled = { ...compiled, endState: { ...state } };
    if (known.size >= MAX_KEPT_STEPS) known.delete(known.keys().next().value);
  } else {
    known.delete(key);
  }
  known.set(key, compiled); // most recently used last
  return compiled;
}

function startingSheet(width, height, rotationDeg) {
  const key = `${width}|${height}|${rotationDeg}`;
  const sheet = startingSheets.get(key) || createInitialPaper(width, height, rotationDeg);
  startingSheets.delete(key);
  startingSheets.set(key, sheet);
  if (startingSheets.size > MAX_KEPT_SHEETS) startingSheets.delete(startingSheets.keys().next().value);
  return sheet;
}

/** A finished sheet with what its creases do to it. It is asked for in every picture, and worked out once. */
const CREASED_SHEETS = new WeakMap();
function creasedSheet({ faces, creases }, materialId) {
  let known = CREASED_SHEETS.get(faces);
  if (known?.creases !== creases || known.materialId !== materialId) {
    known = { creases, materialId, faces: applyCreaseMemoryRelief(faces, creases, materialId) };
    CREASED_SHEETS.set(faces, known);
  }
  return known.faces;
}

/** Which way a step bends the creases it makes, as the front of the paper sees it; folded and opened again, half-way through. */
function waysCreased({ evaluate, endState }, from, step) {
  if (step.type === 'creasePattern') return [];
  const made = endState.creases.slice(from), ways = creasesAsBent(endState.faces, made);
  for (const t of [0.5, 0.3, 0.7]) {
    if (!ways.includes(null)) break;
    creasesAsBent(evaluate(t, { bend: false }).faces, made).forEach((way, i) => { ways[i] ||= way; });
  }
  return ways;
}

/** What stands open to be played with: 'pockets' (the paper fortune teller), 'pleats' (an accordion, a screen or a fan) or nothing. */
const playedWith = (entry) => entry && ((entry.compiled.pockets && 'pockets') || (entry.compiled.pleats && 'pleats'));

/** A step with nothing to do. */
function standsStill(state) {
  return {
    evaluate: () => ({ faces: state.faces, creases: state.creases, cuts: state.cuts || [], guides: [] }),
    endState: clonePaperState(state),
  };
}

/**
 * The paper fortune teller as it lies there after all turns: `stepIdx` the step that opened it last, how far `open`,
 * whether its mouth looks up, where its `corners` were flat on the table, and its sheets if they were opened otherwise.
 */
function mouthLying({ foldId, playedAt = foldId, compiled: { pockets }, postRigids }, { creases }) {
  const { open, corners, poseAt } = pockets, turns = [...postRigids];
  const asItLies = (faces) => applyRigidOpsToFrame({ faces, creases, guides: [] }, turns);
  return {
    stepIdx: playedAt, open,
    isMouthUp: pockets.isMouthUp === (turns.filter(op => op.type === 'flip').length % 2 === 0),
    corners: asItLies([{ pts: corners, uvs: [], layer: 0 }]).faces[0].pts,
    at: (a, b) => asItLies(poseAt(a, b).map(({ moving, ...f }) => f)),
  };
}

/** Pleated paper is pulled open: the step for it, or null if there are no pleats. */
function pullPleatsOpen(baseState, step) {
  const pleats = pleatsOf(baseState.faces, jointsOf), whole = { faces: baseState.faces, creases: baseState.creases, guides: [] };
  if (!pleats) return null;
  const { shapeOf, between, at, shut } = pleats, form = { as: step.as || 'ridges', open: step.open, isOver: !!step.isOver }, open = shapeOf(form);
  const evaluate = (t, opts) => {
    const e = progressOf(t, opts);
    return e > 1e-4 ? { ...whole, faces: at(between(shut, open, e)) } : whole;
  };
  return { evaluate, endState: { ...clonePaperState(baseState), faces: at(open).map(({ moving, ...f }) => f) }, physicsNote: '', blocked: '', pleats: { ...pleats, form } };
}

/** The step that goes on pleating paper just as it has been pleated so far, up to its end; null if there is nothing to go on with. */
export function pleatOn(baseState) {
  const folds = pleatsToCome(baseState.faces, jointsOf);
  if (!folds) return null;
  const step = { type: 'inTurn', pleats: true, foldDir: folds[0].type, folds };
  return compilePlanarStep(baseState, step).blocked ? null : step;
}

/** How many strips folded to and fro along `d` hang on the sheets `on`, among those that lie there (all by their numbers). */
export const pleatsHangingOn = (faces, ids, on, d) => stripsHanging(faces, jointsOf(faces), ids, on, d);

/** Pleated paper as it lies there open after all turns: `stepIdx` the step that opened it last, its `form`, and its sheets if it were opened otherwise. */
function pleatsLying({ foldId, playedAt = foldId, compiled: { pleats }, postRigids }, { creases }) {
  const turns = [...postRigids], { isOver } = pleats.form;
  return { ...pleats, stepIdx: playedAt, shapeOf: (form) => pleats.shapeOf({ ...form, isOver }), at: (shape) => applyRigidOpsToFrame({ faces: pleats.at(shape).map(({ moving, ...f }) => f), creases, guides: [] }, turns) };
}

/** Opened already, it is opened another way. */
function playPleatsOf(cur, entry, { as = 'ridges', open }, stepIdx) {
  const { form, shapeOf, between, at } = pleatsLying(entry, cur), { isOver } = form, [from, to] = [form, { as, open }].map(shapeOf);
  Object.assign(entry, { compiled: compilePlanarStep(entry.base, { ...entry.step, as, open, isOver }), playedAt: stepIdx });
  return {
    evaluate: (t, opts) => at(between(from, to, progressOf(t, opts))),
    endState: { ...clonePaperState(cur), faces: at(to).faces }, physicsNote: '', blocked: '',
  };
}

/** Open pleats are turned over (`entry` knows of it already): on the table they roll over, a screen is turned round and shows its back. */
function turnPleatsOver(cur, entry, step) {
  const { as, open, isOver } = entry.compiled.pleats.form;
  entry.compiled = compilePlanarStep(entry.base, { ...entry.step, as, open, isOver: !isOver });
  const { form, shapeOf, at } = pleatsLying(entry, cur), { faces } = at(shapeOf(form)), rolled = compilePlanarStep(cur, step);
  const mids = [cur.faces, faces].map(list => { const [x, y] = ['x', 'y'].map(k => { const at = list.flatMap(f => f.pts.map(p => p[k])); return (Math.min(...at) + Math.max(...at)) / 2; }); return v3(x, y, 0); });
  const ways = [cur.faces, faces].map((list, i) => { const d = sub(list[0].pts[0], mids[i]); return Math.atan2(d.y, d.x); }), turn = (ways[1] - ways[0] + 4 * Math.PI) % (2 * Math.PI);
  const evaluate = (t, opts) => {
    if (as === 'screen') {
      const e = progressOf(t, opts), shift = scale(sub(mids[1], mids[0]), e);
      return { faces: cur.faces.map(f => ({ ...f, pts: f.pts.map(p => add(rotateAroundAxis(p, mids[0], Z_UP, turn * e), shift)), up: rotUp(f, Z_UP, turn * e) })), creases: cur.creases, guides: [] };
    }
    const res = rolled.evaluate(t, opts), low = res.faces.reduce((least, f) => f.pts.reduce((m, p) => Math.min(m, p.z), least), Infinity);
    return { ...res, faces: res.faces.map(f => ({ ...f, pts: f.pts.map(p => v3(p.x, p.y, p.z - low)) })) };
  };
  return { evaluate, endState: { ...clonePaperState(cur), faces }, physicsNote: '', blocked: '' };
}

/** Its mouth is opened or shut in a step of its own; laid flat again it shuts from there. */
function playMouthOf(cur, entry, to, stepIdx) {
  const { open: from, isMouthUp, at } = mouthLying(entry, cur), rest = pocketsAtRest(isMouthUp), open = to || [rest, rest];
  Object.assign(entry, { compiled: compilePlanarStep(entry.base, { ...entry.step, open }), playedAt: stepIdx });
  return {
    evaluate: (t, opts) => at(...mouthBetween(from, open, rest, progressOf(t, opts))),
    endState: { ...clonePaperState(cur), faces: at(...open).faces }, physicsNote: '', blocked: '',
  };
}

export function compilePlanarTimeline(initialConfig, steps) {
  const initState = startingSheet(
    initialConfig?.width ?? 2.0,
    initialConfig?.height ?? 2.0,
    initialConfig?.rotationDeg ?? 0
  );
  const compiledSteps = [];
  const activeFoldStack = [];
  let cur = initState;

  for (let sIdx = 0; sIdx < steps.length; sIdx++) {
    const step = steps[sIdx];
    let compiled;
    // Flaps raised since then may be in the way of one that opens
    const getsOut = (entry, open) => (entry.stirred && ((open.inTurn || [open]).some(q => foldCollides(q.evaluate)) || cannotLieLike(open.endState.faces, cur.faces)) ? { ...open, blocked: 'collide' } : open);
    // … and what was folded over a flap later on holds it down
    const held = (made, isFree) => (made && !made.blocked && !isFree ? { ...made, blocked: 'collide' } : made);
    if (step.type === 'unfoldLast') {
      if (activeFoldStack.length > 0) {
        const target = activeFoldStack.pop();
        compiled = foldOnce(cur, step, () => getsOut(target, compileUnfoldEntry(cur, target)));
      } else {
        compiled = standsStill(cur);
      }
    } else if (step.type === 'unfoldTarget') {
      const idx = activeFoldStack.findIndex(e => e.foldId === step.targetFoldId);
      if (idx >= 0) {
        const target = activeFoldStack[idx];
        const isTop = idx === activeFoldStack.length - 1;
        const reqSub = Number.isInteger(step.targetSubFoldIdx) ? step.targetSubFoldIdx : null;
        const remainingSubs = getActiveSubFlaps(target);
        const one = reqSub !== null && remainingSubs.length > 1 && remainingSubs.find(s => s.subFoldIdx === reqSub);
        const isFree = one ? canUnfoldSubFlapAlone(cur, activeFoldStack, idx, one) : canUnfoldEntryAlone(cur, activeFoldStack, idx);
        const within = isFree && foldsWithin(activeFoldStack, idx, one ? one.movingUVs : getActiveMovingUVs(target)), isWhole = within?.length > 0;
        if (one) {
          compiled = foldOnce(cur, step, () => getsOut(target, compileIsolatedUnfoldEntry(cur, target, reqSub, isWhole)));
          if (!target.unfoldedSubFolds) target.unfoldedSubFolds = new Set();
          target.unfoldedSubFolds.add(reqSub);
          target.belowUnfolded = true;
          for (let j = idx + 1; j < activeFoldStack.length; j++) {
            activeFoldStack[j].belowUnfolded = true;
          }
          if (getActiveSubFlaps(target).length === 0) {
            activeFoldStack.splice(idx, 1);
          }
        } else {
          activeFoldStack.splice(idx, 1);
          if (!isTop) {
            for (let j = idx; j < activeFoldStack.length; j++) {
              activeFoldStack[j].belowUnfolded = true;
            }
            compiled = foldOnce(cur, step, () => getsOut(target, compileIsolatedUnfoldEntry(cur, target, null, isWhole)));
          } else {
            compiled = foldOnce(cur, step, () => getsOut(target, compileUnfoldEntry(cur, target)));
          }
        }
        if (isWhole) goAlong(within, compiled.turns, activeFoldStack);
        compiled = held(compiled, isFree);
      } else {
        compiled = standsStill(cur);
      }
    } else if (step.type === 'stand') {
      const entry = activeFoldStack.find(e => e.foldId === step.targetFoldId);
      const subs = entry ? getActiveSubFlaps(entry) : [];
      const sub = subs.length > 1 ? step.targetSubFoldIdx ?? null : null;
      const deg = Math.max(1, Math.abs(step.angleDeg ?? 90)), at = activeFoldStack.indexOf(entry);
      const isFree = entry && (sub === null ? canUnfoldEntryAlone(cur, activeFoldStack, at)
        : canUnfoldSubFlapAlone(cur, activeFoldStack, at, subs.find(q => q.subFoldIdx === sub)));
      const within = isFree && foldsWithin(activeFoldStack, at, sub === null ? getActiveMovingUVs(entry) : subs.find(q => q.subFoldIdx === sub).movingUVs), isWhole = within?.length > 0;
      compiled = entry && foldOnce(cur, step, () => compileStand(cur, entry, sub, deg < 165 ? deg : 180, isWhole) || standsStill(cur));
      if (isWhole) goAlong(within, compiled.turns, []);
      if (compiled?.turned) {
        Object.assign(entry, { compiled: compiled.entryCompiled, turned: compiled.turned });
        for (const e of activeFoldStack) Object.assign(e, { belowUnfolded: true, stirred: e.stirred || e !== entry || subs.length > 1 });
        compiled = held(compiled, isFree);
      }
      compiled ||= standsStill(cur);
    } else if (step.type === 'unfoldAll') {
      compiled = foldOnce(cur, step, () => compileUnfoldAllEntries(cur, activeFoldStack));
      activeFoldStack.length = 0;
    } else if (playedWith(activeFoldStack[activeFoldStack.length - 1]) && step.type !== 'flip' && step.type !== 'rotate') {
      // A model that is open like that is only played with
      const entry = activeFoldStack[activeFoldStack.length - 1], isPlay = step.type === 'shape3d' && step.mode === playedWith(entry);
      compiled = !isPlay ? { ...standsStill(cur), physicsNote: '', blocked: 'round' } : step.mode === 'pockets' ? playMouthOf(cur, entry, step.open, sIdx) : playPleatsOf(cur, entry, step, sIdx);
    } else {
      compiled = foldOnce(cur, step, (own) => {
        let compiled = compilePlanarStep(cur, own);
        const prevCreaseLen = cur.creases.length;
        if (compiled.endState && Array.isArray(compiled.endState.creases) && compiled.endState.creases.length > prevCreaseLen) {
          const origEval = compiled.evaluate, fronts = waysCreased(compiled, prevCreaseLen, step);
          const tag = (c, idx) => {
            const front = fronts[idx - prevCreaseLen];
            return idx >= prevCreaseLen && c.stepIdx === undefined ? { ...c, stepIdx: sIdx, ...(front ? { front } : {}) } : c;
          };
          compiled.endState.creases = compiled.endState.creases.map(tag);
          compiled = {
            ...compiled,
            evaluate: (t, opts) => {
              const res = origEval(t, opts);
              if (!res || !Array.isArray(res.creases) || res.creases.length <= prevCreaseLen) return res;
              const hasUntagged = res.creases.some((c, idx) => idx >= prevCreaseLen && c.stepIdx === undefined);
              if (!hasUntagged) return res;
              return { ...res, creases: res.creases.map(tag) };
            },
          };
        }
        return compiled;
      });
      if (step.type === 'flip' || step.type === 'rotate') {
        const op = { type: step.type, axis: step.axis, angleDeg: step.angleDeg };
        for (const entry of activeFoldStack) {
          entry.postRigids.push(op);
        }
        const top = activeFoldStack[activeFoldStack.length - 1];
        if (step.type === 'flip' && playedWith(top) === 'pleats') compiled = turnPleatsOver(cur, top, step);
      } else if (step.type !== 'precrease' && !step.isPrecrease && step.type !== 'cut' && step.type !== 'creasePattern') {
        (compiled.parts || [{ step, base: cur, compiled }]).forEach((part, n) => activeFoldStack.push({
          foldId: sIdx + n * PART_ID,
          ...part,
          postRigids: [],
          movingUVs: extractEntryMovingUVs(part.compiled),
          subFlaps: extractEntrySubFlaps(part.compiled),
          unfoldedSubFolds: new Set(),
          belowUnfolded: false,
        }));
      }
    }
    compiledSteps.push({ step, ...compiled });
    cur = compiled.endState;
    if (cur.cutMasks?.length) noteSeams(cur.faces, cur.creases);
  }

  // Which folds can be opened on their own only depends on the state reached: worked out once
  let known = opensAloneFrom.get(cur);
  if (!known) opensAloneFrom.set(cur, known = new Map());
  const opensAlone = (k, flap = null) => {
    const key = `${k}|${flap ? flap.subFoldIdx : ''}`;
    if (!known.has(key)) {
      known.set(key, flap ? canUnfoldSubFlapAlone(cur, activeFoldStack, k, flap) : canUnfoldEntryAlone(cur, activeFoldStack, k));
    }
    return known.get(key);
  };
  const topUnfoldHint = activeFoldStack.length > 0
    ? computeUnfoldHint(cur, activeFoldStack[activeFoldStack.length - 1], null, true)
    : null;

  // Worked out when first asked for (playing a library work never needs them), or piece by piece beforehand:
  // every `yield` is a place to stop at
  const hints = { unfoldHints: [], wholeUnfoldHints: [] };
  const isWhole = (k, uvs = getActiveMovingUVs(activeFoldStack[k])) => foldsWithin(activeFoldStack, k, uvs)?.length > 0;
  const hintWork = (function* () {
    const { unfoldHints, wholeUnfoldHints } = hints;
    const asWhole = (hint, isAlike = true) => Object.create(hint, { isWholeStack: { value: true, enumerable: true }, isAlike: { value: isAlike, enumerable: true } });
    for (let k = activeFoldStack.length - 1; k >= 0; k--) {
      const entry = activeFoldStack[k];
      const isTop = k === activeFoldStack.length - 1;
      const remSubs = getActiveSubFlaps(entry);
      if (remSubs.length >= 2) {
        for (const sf of remSubs) {
          if (isTop && !entry.turned && isFlatPaper(cur.faces) ? !liesUnderPartner(entry, sf) : opensAlone(k, sf)) {
            yield;
            unfoldHints.push(computeUnfoldHint(cur, entry, sf.subFoldIdx, isTop, isWhole(k, sf.movingUVs)));
          }
          yield;
        }
        if (opensAlone(k)) {
          yield;
          const degs = remSubs.map(sf => flapAngle(entry, sf.subFoldIdx));
          wholeUnfoldHints.push(asWhole(computeUnfoldHint(cur, entry, null, isTop, isWhole(k)), degs.every(deg => Math.abs(deg - degs[0]) < 0.5)));
        }
      } else if (opensAlone(k)) {
        yield;
        const subIdx = remSubs.length === 1 ? remSubs[0].subFoldIdx : null;
        const hint = computeUnfoldHint(cur, entry, subIdx, isTop, isWhole(k));
        unfoldHints.push(hint);
        if (subIdx === null) wholeUnfoldHints.push(asWhole(hint));
      }
      yield;
    }
  })();
  const allHints = () => {
    while (!hintWork.next().done);
    return hints;
  };

  const activeFolds = activeFoldStack.map((entry, k) => ({
    foldId: entry.foldId,
    step: entry.step,
    movingUVs: getActiveMovingUVs(entry),
    subFlaps: getActiveSubFlaps(entry),
    isTop: k === activeFoldStack.length - 1,
    get canUnfoldAlone() { return opensAlone(k); },
  }));

  const last = activeFoldStack[activeFoldStack.length - 1], pocketsAt = last?.compiled.pockets && mouthLying(last, cur), pleatsAt = last?.compiled.pleats && pleatsLying(last, cur);

  return {
    initState,
    compiledSteps,
    finalState: cur,
    stepCount: compiledSteps.length,
    /** A model that lies there with its four pockets open can be played with: what it is like and where it would lie, see mouthLying(). */
    pockets: pocketsAt ? { ...pocketsAt, reach: { faces: [[1, 0], [0, 1], [0, 0]].flatMap(([a, b]) => pocketsAt.at(a, b).faces) } } : null,
    /** Pleated paper that lies there open, see pleatsLying(). `reach` is all the room it takes as it is held now, shut or wide open. */
    pleats: pleatsAt ? { ...pleatsAt, reach: { faces: [0, 1].flatMap(open => pleatsAt.at(pleatsAt.shapeOf({ as: pleatsAt.form.as, open })).faces) } } : null,
    activeFoldCount: activeFoldStack.length,
    activeFolds,
    topUnfoldHint,
    get unfoldHints() { return allHints().unfoldHints; },
    get wholeUnfoldHints() { return allHints().wholeUnfoldHints; },
    /** Does one more piece of the work behind the hints, for a moment when nothing moves. Returns whether there is more. */
    prepareHints: () => !hintWork.next().done,
    evaluate(stepIdx, t, opts) {
      if (compiledSteps.length === 0) {
        return { faces: initState.faces, creases: initState.creases, cuts: [], guides: [] };
      }
      const clampedIdx = Math.max(0, Math.min(compiledSteps.length - 1, stepIdx));
      const clampedT = Math.max(0, Math.min(1, t));
      if (clampedT >= 0.9999) {
        const end = compiledSteps[clampedIdx].endState;
        const outFaces = (opts && opts.physics && opts.creaseMemory !== false)
          ? creasedSheet(end, opts.materialId || 'origami')
          : end.faces;
        return { faces: outFaces, creases: end.creases, cuts: end.cuts || [], guides: [] };
      }
      return compiledSteps[clampedIdx].evaluate(clampedT, opts);
    },
  };
}

/**
 * 2D segment-segment strict interior intersection (in XY plane).
 */
function segIntersect2D(a, b, c, d) {
  const rx = b.x - a.x, ry = b.y - a.y;
  const sx = d.x - c.x, sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-5) return null;
  const qpx = c.x - a.x, qpy = c.y - a.y;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t > 0.04 && t < 0.96 && u > 0.04 && u < 0.96) {
    return {
      x: a.x + t * rx,
      y: a.y + t * ry,
      z: (a.z + t * (b.z - a.z) + c.z + u * (d.z - c.z)) * 0.5,
    };
  }
  return null;
}

/** Does this step leave the paper just as it was? */
function leavesPaperAlone(before, after) {
  return after.faces.length === before.faces.length && after.creases.length === before.creases.length
    && (after.cutMasks?.length || 0) === (before.cutMasks?.length || 0)
    && after.faces.every((f, i) => f.pts.length === before.faces[i].pts.length && f.pts.every((p, k) => dist(p, before.faces[i].pts[k]) < 1e-6));
}

/**
 * Take one step out of a work. What was folded on top of it may hang in the air without it: a later
 * step the paper cannot do any more goes as well. Returns the steps that stay and how many went along.
 */
export function withoutStep(paper, steps, idx) {
  // What is wrong with each step: impossible, or it does nothing at all
  const flawsOf = (list) => {
    let before = compilePlanarTimeline(paper, []).finalState;
    return compilePlanarTimeline(paper, list).compiledSteps.map((c) => {
      const flaw = c.blocked ? 'blocked' : leavesPaperAlone(before, c.endState) ? 'idle' : '';
      before = c.endState;
      return flaw;
    });
  };
  const always = flawsOf(steps);
  let left = steps.map((step, id) => ({ step, id }));
  const listOf = () => left.map(({ step }) => (Number.isFinite(step.targetFoldId)
    ? { ...step, targetFoldId: left.findIndex(q => q.id === Math.floor(step.targetFoldId)) + (step.targetFoldId % 1) } : step));
  for (let gone = idx, list = steps; ;) {
    const { id } = left[gone];
    left = left.filter(q => q.id !== id && Math.floor(q.step.targetFoldId) !== id);
    list = listOf();
    gone = flawsOf(list).findIndex((flaw, i) => flaw && flaw !== always[left[i].id]);
    if (gone < 0) return { steps: list, dropped: steps.length - 1 - list.length };
  }
}

/** This fold as it is made on the paper as it lies after these `turns` (steps); null if the other side is up now. */
function foldTurnedAlong(step, turns) {
  if (turns.filter(t => t.type === 'flip').length % 2) return null;
  const put = ([x, y]) => { const p = applyRigidOpsToPoint({ x, y }, turns); return [p.x, p.y]; };
  const [x, y] = put([1, 0]);
  if (Math.hypot(x - 1, y) < 1e-9) return step;
  const turned = (s) => ({ ...s, ...Object.fromEntries(['p1', 'p2', 'seedPoint'].filter(k => s[k]).map(k => [k, put(s[k])])) });
  return { ...turned(step), ...(step.folds ? { folds: step.folds.map(turned) } : {}) };
}

/**
 * The same steps with this one done last: where no flap lies on another, the paper does not show in which
 * order they were folded. `now` is the paper as it lies, turned on the table meanwhile perhaps. Returns
 * { step, others, sheet }, or null if the flap has been opened, raised or folded again since.
 */
export function foldedLast(paper, steps, idx, now) {
  const folds = now.activeFolds, k = folds.findIndex(f => f.foldId === idx);
  // (a flap of a pair folded in turn is no step of its own)
  if (k < 0 || !steps[idx] || steps[idx].type === 'inTurn' || steps.some(s => s.targetFoldId === idx)) return null;
  if (folds.slice(k + 1).some(f => uvPolySetsOverlap(f.movingUVs, folds[k].movingUVs))) return null;
  const step = foldTurnedAlong(steps[idx], steps.slice(idx + 1).filter(s => s.type === 'flip' || s.type === 'rotate'));
  if (!step) return null;
  const others = stepsWithout(steps, idx), sheet = compilePlanarTimeline(paper, [...others, step]);
  return sheet.compiledSteps.some(c => c.blocked) ? null : { step, others, sheet };
}

/**
 * The steps of a saved work. There was a time when pleats pulled apart got a rather different shape: what was done to
 * them after that (a cut, say) only fits the paper as it was then.
 */
export function asSavedThen(steps) {
  const isMore = (rest) => { const s = rest.find(({ type, mode }) => type !== 'flip' && type !== 'rotate' && mode !== 'pleats'); return !!s && !/^(unfold|stand)/.test(s.type); };
  return steps.map((s, i) => (s.type === 'physicsDeform' && s.mode === 'pullApart' && isMore(steps.slice(i + 1)) ? { ...s, asThen: true } : s));
}

/** The steps without this one. Those that refer to another one still mean the same. */
export function stepsWithout(steps, idx) {
  return steps.filter((_, i) => i !== idx).map(s => (Math.floor(s.targetFoldId) > idx ? { ...s, targetFoldId: s.targetFoldId - 1 } : s));
}

/** The steps with one put in at this place. */
export function stepsWith(steps, idx, step) {
  const moved = steps.map(s => (s.targetFoldId >= idx ? { ...s, targetFoldId: s.targetFoldId + 1 } : s));
  return [...moved.slice(0, idx), step, ...moved.slice(idx)];
}

/**
 * Collect magnetic snap points from the current paper state (vertices, edge
 * midpoints, crease/edge intersections, quarter divisions, and paper center)
 * for intuitive Free Fold Studio interaction.
 */
const SCALE_TICKS = {
  tenth: [10, 20, 30, 40, 50, 60, 70, 80, 90].map(pct => ({
    frac: pct / 100,
    pct,
    tickLabel: `${pct}%`,
    major: pct === 50,
  })),
  third: [
    { frac: 1 / 6, pct: 17, tickLabel: '1/6', major: false },
    { frac: 1 / 3, pct: 33, tickLabel: '1/3', major: true },
    { frac: 1 / 2, pct: 50, tickLabel: '1/2', major: true },
    { frac: 2 / 3, pct: 67, tickLabel: '2/3', major: true },
    { frac: 5 / 6, pct: 83, tickLabel: '5/6', major: false },
  ],
  eighth: [
    { frac: 1 / 8, pct: 12.5, tickLabel: '1/8', major: false },
    { frac: 1 / 4, pct: 25, tickLabel: '1/4', major: true },
    { frac: 3 / 8, pct: 37.5, tickLabel: '3/8', major: false },
    { frac: 1 / 2, pct: 50, tickLabel: '1/2', major: true },
    { frac: 5 / 8, pct: 62.5, tickLabel: '5/8', major: false },
    { frac: 3 / 4, pct: 75, tickLabel: '3/4', major: true },
    { frac: 7 / 8, pct: 87.5, tickLabel: '7/8', major: false },
  ],
};

export function getScaleTicks(scaleMode = 'tenth') {
  return SCALE_TICKS[scaleMode] || SCALE_TICKS.tenth;
}

/**
 * Magnetic targets on the paper. `dense` (Line Fold) adds divisions along every edge & crease
 * according to `scaleMode` ('tenth' = 10%..90%, 'third' = 1/6..5/6, 'eighth' = 1/8..7/8),
 * plus the 3D centre of every visible face and the incenter of every triangle, on top of
 * corners, paper centre, and crease crossings.
 */
export function computeSnapPoints(paperState, { dense = false, scaleMode = 'tenth' } = {}) {
  const raw = [];
  const dedupEps = dense ? 0.014 : 0.03;
  const priority = { vertex: 5, center: 4, intersect: 3, midpoint: 2, incenter: 1.7, face: 1.5, tenth: 1, quarter: 0.5 };
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
  const ticks = getScaleTicks(scaleMode);

  const addUnique = (p, kind, layer = 0, edgeLen = 1, extra = null) => {
    for (const q of raw) {
      if (dist3(q, p) < dedupEps) {
        if ((priority[kind] || 0) > (priority[q.kind] || 0)) q.kind = kind;
        if (layer < q.minLayer) q.minLayer = layer;
        if (layer > q.maxLayer) q.maxLayer = layer;
        if (edgeLen > q.edgeLen) q.edgeLen = edgeLen;
        if (extra) {
          if (extra.pct !== undefined && (q.pct === undefined || q.kind === 'midpoint' || q.kind === 'tenth')) {
            q.pct = extra.pct;
          }
          if (extra.tickLabel && (!q.tickLabel || q.kind === 'midpoint' || q.kind === 'tenth')) {
            q.tickLabel = extra.tickLabel;
          }
          if (extra.edgeA && !q.edgeA) {
            q.edgeA = extra.edgeA;
            q.edgeB = extra.edgeB;
            q.ticks = extra.ticks;
          }
        }
        return q;
      }
    }
    const item = {
      x: p.x,
      y: p.y,
      z: p.z || 0,
      kind,
      minLayer: layer,
      maxLayer: layer,
      edgeLen,
      ...(extra || {}),
    };
    raw.push(item);
    return item;
  };

  // Deduplicate unique 3D edges with canonical endpoint ordering
  const uniqueEdges = [];
  const addEdge = (pA, pB, layer) => {
    const len = dist3(pA, pB);
    if (len < 0.06) return null;
    const swap = pA.x > pB.x + 1e-4
      || (Math.abs(pA.x - pB.x) <= 1e-4 && pA.y > pB.y + 1e-4)
      || (Math.abs(pA.x - pB.x) <= 1e-4 && Math.abs(pA.y - pB.y) <= 1e-4 && (pA.z || 0) > (pB.z || 0));
    const a = swap ? pB : pA;
    const b = swap ? pA : pB;
    for (const e of uniqueEdges) {
      const sameDir = dist3(e.a, a) < 0.025 && dist3(e.b, b) < 0.025;
      const revDir = dist3(e.a, b) < 0.025 && dist3(e.b, a) < 0.025;
      if (sameDir || revDir) {
        if (layer < e.minLayer) e.minLayer = layer;
        if (layer > e.maxLayer) e.maxLayer = layer;
        return e;
      }
    }
    const edge = { a, b, len, minLayer: layer, maxLayer: layer };
    uniqueEdges.push(edge);
    return edge;
  };

  let gMinLayer = Infinity, gMaxLayer = -Infinity;
  const midLabel = scaleMode === 'tenth' ? '50%' : '1/2', sheets = paperState.cutMasks?.length ? outlinesOf(paperState.faces, paperState.creases) : paperState.faces;
  for (const f of sheets) {
    const fl = f.layer || 0;
    if (fl < gMinLayer) gMinLayer = fl;
    if (fl > gMaxLayer) gMaxLayer = fl;
    const n = f.pts.length;
    for (let i = 0; i < n; i++) {
      const a = f.pts[i];
      const b = f.pts[(i + 1) % n];
      const eLen = dist3(a, b);
      if (!f.bows?.[i]) addUnique(a, 'vertex', fl, eLen);
      if (f.bows?.[i] || f.bows?.[(i + 1) % n]) continue; // (a stretch of a bow has no middle)
      const e = addEdge(a, b, fl);
      addUnique(
        { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, z: ((a.z || 0) + (b.z || 0)) * 0.5 },
        'midpoint',
        fl,
        eLen,
        e ? { pct: 50, tickLabel: midLabel, edgeA: e.a, edgeB: e.b, ticks } : { pct: 50, tickLabel: midLabel }
      );
    }
  }
  if (!Number.isFinite(gMinLayer)) { gMinLayer = 0; gMaxLayer = 0; }

  // Add centroid of bounding box
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of raw) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if ((p.z || 0) < minZ) minZ = p.z || 0;
    if ((p.z || 0) > maxZ) maxZ = p.z || 0;
  }
  // (the eye finds a middle only in paper that looks the same from either side of it)
  const midX = (minX + maxX) * 0.5, midY = (minY + maxY) * 0.5;
  const hasMiddle = () => {
    const outline = convexOutline(raw, 1e-3);
    return outline.every(p => outline.some(q => Math.hypot(2 * midX - p.x - q.x, 2 * midY - p.y - q.y) < 0.02));
  };
  if (raw.length > 0 && Math.abs(maxZ - minZ) < 0.05 && (dense || hasMiddle())) {
    addUnique({ x: midX, y: midY, z: (minZ + maxZ) * 0.5 }, 'center', gMaxLayer, 1);
    const cPt = raw.find(q => q.kind === 'center');
    if (cPt) { cPt.minLayer = gMinLayer; cPt.maxLayer = gMaxLayer; }
  }

  // Crease / edge interior intersections (capped for complex folded meshes)
  const edgeLimit = Math.min(uniqueEdges.length, 48);
  for (let i = 0; i < edgeLimit; i++) {
    for (let j = i + 1; j < edgeLimit; j++) {
      const hit = segIntersect2D(uniqueEdges[i].a, uniqueEdges[i].b, uniqueEdges[j].a, uniqueEdges[j].b);
      if (hit) {
        const q = addUnique(hit, 'intersect', Math.max(uniqueEdges[i].maxLayer, uniqueEdges[j].maxLayer), 1);
        if (q) q.minLayer = Math.min(q.minLayer, uniqueEdges[i].minLayer, uniqueEdges[j].minLayer);
      }
    }
  }

  // Face centres (including tilted / 90° standing 3D faces!) + Triangle Incenters + Scale Ticks
  if (dense) {
    for (const f of sheets) {
      const area = polyArea3D(f.pts);
      if (area < 0.015) continue;
      // (where something was cut out of its rim: the middle of the whole sheet)
      const fl = f.layer || 0, isHollow = f.hollow?.some(Boolean), whole = isHollow ? convexOutline(f.pts, 1e-4) : f.pts;
      addUnique(polyCentroid(whole.length > 2 ? whole : f.pts), 'face', fl, 1);
      if (f.pts.length === 3 && area >= 0.025 && !isHollow) {
        const [A, B, C] = f.pts;
        const a = dist3(B, C), b = dist3(C, A), c = dist3(A, B);
        const perim = a + b + c;
        if (perim > 1e-4) {
          const inc = {
            x: (a * A.x + b * B.x + c * C.x) / perim,
            y: (a * A.y + b * B.y + c * C.y) / perim,
            z: (a * (A.z || 0) + b * (B.z || 0) + c * (C.z || 0)) / perim,
          };
          addUnique(inc, 'incenter', fl, 1);
        }
      }
    }

    const divLimit = Math.min(uniqueEdges.length, 240);
    for (let i = 0; i < divLimit; i++) {
      const { a, b, len, minLayer, maxLayer } = uniqueEdges[i];
      if (len < 0.14) continue;
      for (const tk of ticks) {
        const pt = {
          x: a.x + (b.x - a.x) * tk.frac,
          y: a.y + (b.y - a.y) * tk.frac,
          z: (a.z || 0) + ((b.z || 0) - (a.z || 0)) * tk.frac,
        };
        const kind = Math.abs(tk.frac - 0.5) < 1e-4 ? 'midpoint' : 'tenth';
        const q = addUnique(pt, kind, maxLayer, len, {
          pct: tk.pct,
          tickLabel: tk.tickLabel,
          edgeA: a,
          edgeB: b,
          ticks,
        });
        if (q && minLayer < q.minLayer) q.minLayer = minLayer;
      }
    }
    return raw;
  }

  // Drag Fold keeps sparser quarter divisions (25% / 75%) on sufficiently long edges
  const paperSpan = Math.max(0.4, Math.hypot(maxX - minX, maxY - minY));
  const minQuarterLen = Math.max(0.55, paperSpan * 0.34);
  for (let i = 0; i < edgeLimit; i++) {
    const { a, b, len, minLayer, maxLayer } = uniqueEdges[i];
    if (len < minQuarterLen) continue;
    const p25 = { x: a.x + (b.x - a.x) * 0.25, y: a.y + (b.y - a.y) * 0.25, z: (a.z || 0) + ((b.z || 0) - (a.z || 0)) * 0.25 };
    const p75 = { x: a.x + (b.x - a.x) * 0.75, y: a.y + (b.y - a.y) * 0.75, z: (a.z || 0) + ((b.z || 0) - (a.z || 0)) * 0.75 };
    const q1 = addUnique(p25, 'quarter', maxLayer, len);
    const q2 = addUnique(p75, 'quarter', maxLayer, len);
    if (q1) q1.minLayer = Math.min(q1.minLayer, minLayer);
    if (q2) q2.minLayer = Math.min(q2.minLayer, minLayer);
  }

  return raw;
}

/**
 * Given a Line-Fold start point `anchorPt` near a vertex of one or more faces,
 * compute exact angle-bisector landing points on the opposite edges of those faces
 * (e.g. 45° corner bisectors, 22.5° kite/petal/crane bisectors, 30° bisectors).
 */
export function computeAngleBisectorTargets(paperState, anchorPt) {
  if (!paperState || !paperState.faces || !anchorPt) return [];
  const targets = [];
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
  const rims = paperState.cutMasks?.length ? outlinesOf(paperState.faces, paperState.creases) : null;

  for (const f of rims || paperState.faces) {
    const pts = f.pts;
    const n = pts.length;
    if (n < 3) continue;
    let vIdx = -1, bestV = 0.035;
    for (let k = 0; k < n; k++) {
      const d = dist3(pts[k], anchorPt);
      if (d < bestV) { bestV = d; vIdx = k; }
    }
    if (vIdx < 0) continue;

    const V = pts[vIdx];
    const prev = pts[(vIdx + n - 1) % n];
    const next = pts[(vIdx + 1) % n];
    const l1 = dist3(prev, V), l2 = dist3(next, V);
    if (l1 < 0.08 || l2 < 0.08) continue;
    const u1 = scale(sub(prev, V), 1 / l1);
    const u2 = scale(sub(next, V), 1 / l2);
    const cosA = Math.max(-1, Math.min(1, dot(u1, u2)));
    const theta = Math.acos(cosA);
    if (theta < 0.14 || theta > Math.PI - 0.08) continue;

    const bSum = add(u1, u2);
    const bLen = Math.hypot(bSum.x, bSum.y, bSum.z);
    if (bLen < 1e-5) continue;
    // (from the tip of a notch and from the corners of a hole the paper lies the other way)
    const bDir = scale(bSum, (f.hollow?.[vIdx] ? -1 : 1) / bLen);
    const Nf = polyNormal(pts);
    const perpDir = norm(cross(Nf, bDir));
    if (Math.hypot(perpDir.x, perpDir.y, perpDir.z) < 0.5) continue;

    let bestT = Infinity;
    let bestHit = null;
    // (on cut paper the way may end at a hole, too)
    const others = (rims || []).filter(g => g !== f && Math.abs((g.layer || 0) - (f.layer || 0)) < 0.05 && g.pts.every(p => Math.abs(dot(sub(p, V), Nf)) < 1e-3)).flatMap(g => g.pts.map((p, i) => [p, g.pts[(i + 1) % g.pts.length]]));
    for (const [A, B] of [...pts.map((p, i) => [p, pts[(i + 1) % n]]).filter((_, i) => i !== vIdx && (i + 1) % n !== vIdx), ...others]) {
      const yA = dot(sub(A, V), perpDir);
      const yB = dot(sub(B, V), perpDir);
      if (!((yA <= 1e-5 && yB >= -1e-5) || (yA >= -1e-5 && yB <= 1e-5))) continue;
      const denom = yA - yB;
      const s = Math.abs(denom) > 1e-8 ? Math.max(0, Math.min(1, yA / denom)) : 0.5;
      const hit = add(A, scale(sub(B, A), s));
      const tRay = dot(sub(hit, V), bDir);
      if (tRay > 0.08 && tRay < bestT) {
        bestT = tRay;
        bestHit = hit;
      }
    }
    if (!bestHit) continue;
    const halfAngleDeg = Math.round(((theta * 90) / Math.PI) * 10) / 10;
    const fl = f.layer || 0;
    let existing = null;
    for (const q of targets) {
      if (dist3(q, bestHit) < 0.02) { existing = q; break; }
    }
    if (existing) {
      if (fl < existing.minLayer) existing.minLayer = fl;
      if (fl > existing.maxLayer) existing.maxLayer = fl;
    } else {
      targets.push({
        x: bestHit.x,
        y: bestHit.y,
        z: bestHit.z || 0,
        kind: 'bisector',
        halfAngleDeg,
        bisectorOrigin: { x: V.x, y: V.y, z: V.z || 0 },
        bisectorDir: bDir,
        minLayer: fl,
        maxLayer: fl,
      });
    }
  }
  return targets;
}

/**
 * Analyze both sides (+1 and -1) of a drawn crease line (p1 -> p2) across `faces`.
 * Supports both flat XY paper and 3D tilted / 90° vertical faces via `customPlaneNormal`.
 */
export function analyzeLineFoldSides(faces, p1, p2, viewSideZ = 1, foldDir = 'valley', customPlaneNormal = null) {
  const emptySide = (side) => ({ side, area: 0, layerCount: 0, canSingle: false, center: null, topLayer: 0 });
  if (!faces || !faces.length || !p1 || !p2) return { pos: emptySide(1), neg: emptySide(-1) };
  const origin = v3(p1.x, p1.y, p1.z || 0);
  const end = v3(p2.x, p2.y, p2.z || 0);
  const axisVec = sub(end, origin);
  const L = Math.hypot(axisVec.x, axisVec.y, axisVec.z);
  if (L < 1e-5) return { pos: emptySide(1), neg: emptySide(-1) };
  const axis = scale(axisVec, 1 / L);
  let nrm = customPlaneNormal
    ? norm(v3(customPlaneNormal.x ?? customPlaneNormal[0], customPlaneNormal.y ?? customPlaneNormal[1], customPlaneNormal.z ?? customPlaneNormal[2]))
    : norm(cross(v3(0, 0, 1), axis));
  if (Math.hypot(nrm.x, nrm.y, nrm.z) < 0.5) {
    // Vertical crease on a vertical 90° wall: derive cutting plane normal from crossed face normal
    for (const f of faces) {
      const fn = polyNormal(f.pts);
      const cand = norm(cross(fn, axis));
      if (Math.hypot(cand.x, cand.y, cand.z) > 0.5) { nrm = cand; break; }
    }
  }
  const singleScope = viewSideZ >= 0 ? 'top' : 'bottom';

  const buildSide = (side) => {
    const sideN = scale(nrm, side);
    let area = 0, cx = 0, cy = 0, cz = 0;
    let minLayer = Infinity, maxLayer = -Infinity;
    let movingFaceCount = 0;
    const layers = [];
    for (const f of faces) {
      if (!f.pts.some(p => dot(sub(p, origin), sideN) > 0.025)) continue;
      const parts = splitPolygonByPlane(f.pts, f.uvs, origin, sideN);
      if (!parts.pos) continue;
      const a = polyArea3D(parts.pos.pts);
      if (a <= 2e-4) continue;
      const c = polyCentroid(parts.pos.pts);
      area += a;
      cx += c.x * a;
      cy += c.y * a;
      cz += (c.z || 0) * a;
      const fl = f.layer || 0;
      layers.push(fl);
      if (fl < minLayer) minLayer = fl;
      if (fl > maxLayer) maxLayer = fl;
      movingFaceCount++;
    }
    if (area <= 2e-4) return emptySide(side);

    layers.sort((a, b) => a - b);
    let layerCount = 1;
    let rep = layers[0];
    for (let i = 1; i < layers.length; i++) {
      if (layers[i] - rep > 0.55) {
        layerCount++;
        rep = layers[i];
      }
    }

    let canSingle = false;
    if (layerCount >= 2) {
      const motion = {
        upward: foldDir !== 'mountain',
        inward: (singleScope === 'top' && foldDir === 'mountain') || (singleScope === 'bottom' && foldDir !== 'mountain'),
      };
      const targetL = viewSideZ >= 0 ? maxLayer : minLayer;
      const singleSet = filterLayerEligible(faces, side, origin, nrm, singleScope, null, null, motion);
      canSingle = singleSet.size > 0 && singleSet.size < movingFaceCount;
      if (!canSingle) {
        for (const f of faces) {
          if (Math.abs((f.layer || 0) - targetL) > 0.55) continue;
          if (!f.pts.some(p => dot(sub(p, origin), sideN) > 0.025)) continue;
          const c = polyCentroid(f.pts);
          const seeded = filterLayerEligible(faces, side, origin, nrm, singleScope, targetL, [c.x, c.y, c.z || 0], motion);
          if (seeded.size > 0 && seeded.size < movingFaceCount) {
            canSingle = true;
            break;
          }
        }
      }
    }

    return {
      side,
      area,
      layerCount,
      canSingle,
      center: v3(cx / area, cy / area, cz / area),
      topLayer: viewSideZ >= 0 ? maxLayer : minLayer,
      planeNormal: nrm,
    };
  };

  return { pos: buildSide(1), neg: buildSide(-1), planeNormal: nrm };
}


