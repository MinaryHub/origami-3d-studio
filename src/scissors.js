// ============================================================================
// scissors.js — Cutting folded paper along a drawn line: a notch, a curve, a hole.
//               What is no longer joined to the rest falls off, in every layer.
// ============================================================================

import { v3, sub, scale, dot, cross, norm, dist, lerp3, polyArea3D, polyCentroid, polyNormal } from './math3d.js';

const HAIR = 1e-4; // nearer than this, two spots are one
const TOUCH = 5e-6; // … and a spot is on a line

/** The table parted by one piece of the cut after the other. Every knot of the tree is the whole line that a piece lies on, what is left and right of it is parted on in the same way. */
function partAlong(pieces) {
  if (!pieces.length) return null;
  const sides = ({ a, b }) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y), d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    return { d, aside: (p) => (p.y - a.y) * d.x - (p.x - a.x) * d.y };
  };
  // The line that runs through the fewest of the others comes first (of several the one in the middle)
  const crossed = (piece) => {
    const { aside } = sides(piece);
    return pieces.filter(({ a, b }) => Math.min(aside(a), aside(b)) < -TOUCH && Math.max(aside(a), aside(b)) > TOUCH).length;
  };
  const middle = (pieces.length - 1) / 2, costs = pieces.map((piece, i) => crossed(piece) + Math.abs(i - middle) / (pieces.length * 2));
  const own = pieces[costs.indexOf(Math.min(...costs))], { d, aside } = sides(own);
  const left = [], right = [];
  // (what all but touches the line ends on it, for all the pieces that end there)
  const drawnTo = (p) => { const off = aside(p); return off && Math.abs(off) <= TOUCH ? { x: p.x + d.y * off, y: p.y - d.x * off } : p; };
  for (const piece of pieces) {
    const a = drawnTo(piece.a), b = drawnTo(piece.b), da = a === piece.a ? aside(a) : 0, db = b === piece.b ? aside(b) : 0;
    if (!da && !db) continue;
    if (Math.min(da, db) >= 0) left.push({ a, b });
    else if (Math.max(da, db) <= 0) right.push({ a, b });
    else {
      const t = da / (da - db), m = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      (da > 0 ? left : right).push({ a, b: m });
      (da > 0 ? right : left).push({ a: m, b });
    }
  }
  return { at: v3(own.a.x, own.a.y, 0), across: v3(-d.y, d.x, 0), left: partAlong(left), right: partAlong(right) };
}

/** Spans [from, to] in order, those that touch or overlap made one. */
function spansJoined(spans, near = HAIR) {
  const out = [];
  for (const [from, to] of spans.slice().sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + near) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** The rim of a piece along the line of a knot, as two corners and how far along they are; null if it only touches it. */
function rimAlong(poly, { at, across }) {
  let from = null, to = null;
  for (let i = 0; i < poly.pts.length; i++) {
    const p = poly.pts[i];
    if (Math.abs(dot(sub(p, at), across)) > TOUCH * 1.01) continue;
    const spot = { p, uv: poly.uvs[i] };
    if (!from) from = to = spot;
    else {
      const far = dist(from.p, to.p);
      if (dist(p, from.p) > far) to = spot;
      else if (dist(p, to.p) > far) from = spot;
    }
  }
  return from && dist(from.p, to.p) > HAIR ? { from, to, len: dist(from.p, to.p) } : null;
}

/** Do two flat pieces of paper share a part of a rim? */
function shareRim(A, B) {
  for (let i = 0; i < A.length; i++) {
    const a = A[i], ab = sub(A[(i + 1) % A.length], a), len = Math.hypot(ab.x, ab.y, ab.z || 0);
    if (len < HAIR) continue;
    const way = scale(ab, 1 / len), off = (p) => { const d = sub(p, a), t = dot(d, way); return Math.hypot(d.x - way.x * t, d.y - way.y * t, (d.z || 0) - way.z * t) < 1e-3 ? t : null; };
    for (let k = 0; k < B.length; k++) {
      const s = off(B[k]), t = off(B[(k + 1) % B.length]);
      if (s !== null && t !== null && Math.min(len, Math.max(s, t)) - Math.max(0, Math.min(s, t)) > 2e-3) return true;
    }
  }
  return false;
}

/** Do two convex pieces lie over one another, seen from above? */
function lieOverlaid(A, B) {
  for (const [P, Q] of [[A, B], [B, A]]) {
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < HAIR) continue;
      const nx = (a.y - b.y) / len, ny = (b.x - a.x) / len, across = (pts) => {
        let lo = Infinity, hi = -Infinity;
        for (const p of pts) { const d = (p.x - a.x) * nx + (p.y - a.y) * ny; if (d < lo) lo = d; if (d > hi) hi = d; }
        return [lo, hi];
      };
      const [lo, hi] = across(P), [from, to] = across(Q);
      if (Math.min(hi, to) - Math.max(lo, from) < 1e-3) return false;
    }
  }
  return true;
}

/** Which way round a piece goes, seen from above: 1 against the clock, -1 with it, 0 for a wall. */
const turnOf = (pts) => {
  const area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0);
  return Math.abs(area) < 1e-9 ? 0 : Math.sign(area);
};

/** Does a convex piece reach over (or under) this spot? */
const reachesOver = (pts, { x, y }) => {
  const way = turnOf(pts);
  return !!way && pts.every((p, i) => { const q = pts[(i + 1) % pts.length]; return ((q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)) * way > -1e-9; });
};

/** A flat piece of paper in two along the line of a knot, however small a part may be: every part counts for what hangs together. */
function inTwo(poly, { at, across }) {
  const { pts, uvs } = poly, n = pts.length, d = pts.map(p => { const v = dot(sub(p, at), across); return Math.abs(v) < TOUCH ? 0 : v; });
  if (!d.some(v => v < 0)) return d.some(v => v > 0) ? { left: poly, right: null } : { left: null, right: poly };
  if (!d.some(v => v > 0)) return { left: null, right: poly };
  const half = (sign) => {
    const out = { pts: [], uvs: [] };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (d[i] * sign >= 0) { out.pts.push(pts[i]); out.uvs.push(uvs[i]); }
      if (d[i] * d[j] < 0) { const t = d[i] / (d[i] - d[j]); out.pts.push(lerp3(pts[i], pts[j], t)); out.uvs.push(lerpUV(uvs[i], uvs[j], t)); }
    }
    return out;
  };
  return { left: half(1), right: half(-1) };
}

const paperIn = (uvs) => {
  let s = 0;
  for (let i = 0; i < uvs.length; i++) { const p = uvs[i], q = uvs[(i + 1) % uvs.length]; s += p.u * q.v - q.u * p.v; }
  return Math.abs(s) / 2;
};

/** What a face keeps for each of its corners, beside where that is on the paper; `smoothEdges` is about the edge that begins there. */
const BY_CORNER = ['pts', 'raised', 'ups', 'lit'];
const lerpUV = (p, q, t) => ({ u: p.u + (q.u - p.u) * t, v: p.v + (q.v - p.v) * t });

/** Split a face by a line in UV space, interpolating what it keeps for its corners. left = cross > 0. */
export function splitFaceByUVLine(face, ax, ay, bx, by) {
  const n = face.uvs.length, ex = bx - ax, ey = by - ay;
  const d = face.uvs.map(uv => {
    const v = ex * (uv.v - ay) - ey * (uv.u - ax);
    return Math.abs(v) < 1e-9 ? 0 : v;
  });
  if (!d.some(v => v < 0)) return { left: face, right: null };
  if (!d.some(v => v > 0)) return { left: null, right: face };
  const own = BY_CORNER.filter(key => face[key]?.length === n), smooth = face.smoothEdges;
  const half = (sign) => {
    const out = { uvs: [], ...Object.fromEntries(own.map(key => [key, []])) }, edges = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, here = d[i] * sign, next = d[j] * sign;
      if (here >= 0) {
        out.uvs.push({ ...face.uvs[i] });
        for (const key of own) out[key].push({ ...face[key][i] });
        edges.push(here > 0 || next >= 0 ? smooth?.[i] : false); // (else it goes on along the cut)
      }
      if ((here > 0 && next < 0) || (here < 0 && next > 0)) {
        const t = d[i] / (d[i] - d[j]);
        out.uvs.push(lerpUV(face.uvs[i], face.uvs[j], t));
        for (const key of own) out[key].push(lerp3(face[key][i], face[key][j], t));
        edges.push(next > 0 ? smooth?.[i] : false);
      }
    }
    if (out.uvs.length < 3 || paperIn(out.uvs) <= 1e-8) return null;
    return { ...face, ...out, ...(smooth ? { smoothEdges: edges } : {}) };
  };
  return { left: half(1), right: half(-1) };
}

export function uvBounds(uvs) {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (const p of uvs) { if (p.u < a) a = p.u; if (p.u > b) b = p.u; if (p.v < c) c = p.v; if (p.v > d) d = p.v; }
  return { minU: a, maxU: b, minV: c, maxV: d };
}

/** Paper that was cut off, as a convex polygon on the blank sheet. */
export function makeCutMask(uvs) {
  let area = 0;
  for (let i = 0; i < uvs.length; i++) {
    const p = uvs[i], q = uvs[(i + 1) % uvs.length];
    area += p.u * q.v - q.u * p.v;
  }
  const poly = (area < 0 ? uvs.slice().reverse() : uvs.slice()).map(p => ({ u: p.u, v: p.v }));
  return { poly, bounds: uvBounds(poly) };
}

/** Remove every cut-mask region (convex UV polygons) from a list of faces. */
export function applyCutMasks(faces, masks) {
  if (!masks || masks.length === 0) return faces;
  let wasCut = false;
  const left = faces.flatMap(face => {
    let cur = [face], isCut = false;
    for (const { poly, bounds } of masks) {
      const next = [];
      for (const f of cur) {
        const fb = uvBounds(f.uvs);
        if (fb.maxU <= bounds.minU + 1e-6 || fb.minU >= bounds.maxU - 1e-6 || fb.maxV <= bounds.minV + 1e-6 || fb.minV >= bounds.maxV - 1e-6) {
          next.push(f);
          continue;
        }
        // Convex difference: peel off the part outside each mask edge, keep shrinking the rest
        const outside = [];
        let remaining = f;
        for (let k = 0; k < poly.length && remaining; k++) {
          const a = poly[k], b = poly[(k + 1) % poly.length];
          const { left, right } = splitFaceByUVLine(remaining, a.u, a.v, b.u, b.v);
          if (right) outside.push(right); // (mask is CCW, interior on the left)
          remaining = left;
        }
        // Whatever remains lies inside the mask: cut away. If nothing does, the sheet only lies beside it
        if (remaining) isCut = true;
        next.push(...(remaining ? outside : [f]));
      }
      cur = next;
    }
    wasCut ||= isCut;
    return isCut ? joinPieces(cur) : cur;
  });
  return wasCut ? knitPieces(left, masks.flatMap(({ poly }) => poly)) : left;
}

/**
 * Pieces of paper side by side, so that every edge of each of them borders on one thing only, on one other piece or on nothing: they get
 * a corner wherever another one has one, and at the `ends` of cuts (straight on, so no piece looks any different).
 */
function knitPieces(faces, ends = []) {
  const NEAR = 2e-5, spots = [...faces.flatMap(f => f.uvs), ...ends].sort((p, q) => p.u - q.u), first = (u) => {
    let lo = 0, hi = spots.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (spots[m].u < u) lo = m + 1; else hi = m; }
    return lo;
  };
  return faces.map(face => {
    const n = face.uvs.length, between = face.uvs.map((p, e) => {
      const q = face.uvs[(e + 1) % n], du = q.u - p.u, dv = q.v - p.v, len = Math.hypot(du, dv), at = [];
      if (len < 4 * NEAR) return at;
      const top = Math.max(p.u, q.u) + NEAR, low = Math.min(p.v, q.v) - NEAR, high = Math.max(p.v, q.v) + NEAR;
      for (let i = first(Math.min(p.u, q.u) - NEAR); i < spots.length && spots[i].u <= top; i++) {
        const r = spots[i];
        if (r.v < low || r.v > high || Math.abs((r.u - p.u) * dv - (r.v - p.v) * du) > NEAR * len) continue;
        const t = ((r.u - p.u) * du + (r.v - p.v) * dv) / (len * len);
        if (t * len > 2 * NEAR && (1 - t) * len > 2 * NEAR && !at.some(k => Math.abs(k - t) * len < 2 * NEAR)) at.push(t);
      }
      return at.sort((a, b) => a - b);
    });
    if (!between.some(at => at.length)) return face;
    const own = BY_CORNER.filter(key => face[key]?.length === n), out = { ...face, uvs: [], ...Object.fromEntries(own.map(key => [key, []])), ...(face.smoothEdges ? { smoothEdges: [] } : {}) };
    for (let e = 0; e < n; e++) {
      const next = (e + 1) % n;
      for (const t of [0, ...between[e]]) {
        out.uvs.push(t ? lerpUV(face.uvs[e], face.uvs[next], t) : face.uvs[e]);
        for (const key of own) out[key].push(t ? lerp3(face[key][e], face[key][next], t) : face[key][e]);
        if (out.smoothEdges) out.smoothEdges.push(face.smoothEdges[e]);
      }
    }
    return out;
  });
}

/** Does the stretch between two spots of the paper lie on one of the `segs`, { u1, v1, u2, v2 }? */
function liesOn(p, q, segs) {
  const NEAR = 1e-3;
  return segs.some(({ u1, v1, u2, v2 }) => {
    const du = u2 - u1, dv = v2 - v1, len = Math.hypot(du, dv);
    return len > 1e-6 && [p, q].every(({ u, v }) => {
      const t = ((u - u1) * du + (v - v1) * dv) / len;
      return Math.abs((u - u1) * dv - (v - v1) * du) < NEAR * len && t > -NEAR && t < len + NEAR;
    });
  });
}

/** The name of a spot on the paper, the same for all the pieces that meet there. (A little aside: then no round number lies just between two names) */
const spotName = ({ u, v }) => `${Math.round(u * 5e3 + 0.3137)},${Math.round(v * 5e3 + 0.3137)}`;

/**
 * Where paper was cut, a flat sheet comes in several pieces: of which of their edges are there no traces on the paper, no rim and no crease?
 * For each face its edges as true or false.
 */
export function seamsOf(faces, creases = []) {
  const sides = new Map(), flags = faces.map(f => f.uvs.map(() => false)), normals = faces.map(f => polyNormal(f.pts));
  faces.forEach(({ uvs }, i) => uvs.forEach((p, e) => {
    const key = [spotName(p), spotName(uvs[(e + 1) % uvs.length])].sort().join(' ');
    if (!sides.has(key)) sides.set(key, []);
    sides.get(key).push([i, e]);
  }));
  for (const pair of sides.values()) {
    if (pair.length !== 2) continue;
    const [[i, e], [j, k]] = pair, { uvs } = faces[i];
    if (Math.abs((faces[i].layer || 0) - (faces[j].layer || 0)) > 0.05 || dot(normals[i], normals[j]) < 0.9999 || liesOn(uvs[e], uvs[(e + 1) % uvs.length], creases)) continue;
    flags[i][e] = flags[j][k] = true;
  }
  return flags;
}

/** For faces that were looked at once (`noteSeams`): which of their edges are seams. */
const SEAMS = new WeakMap();

/** The hand is to find nothing at the seams of these sheets, neither a crease nor an edge: remember where they are. */
export function noteSeams(faces, creases = []) {
  if (!faces.every(f => SEAMS.has(f))) seamsOf(faces, creases).forEach((row, i) => SEAMS.set(faces[i], row));
}

/** Is there nothing to see or to feel at edge `e` of this face, as it only parts two pieces of one sheet? */
export function isMereSeam(face, e) {
  return !!SEAMS.get(face)?.[e];
}

const CUTS_BY_PLACE = new WeakMap(), CUT_CELL = 0.05;

/** Those of the cuts { u1, v1, u2, v2 } that may pass within a hair of this spot of the paper: an opened snowflake has hundreds of them. */
export function cutsNear(cuts, { u, v }) {
  if (cuts.length < 12) return cuts;
  let places = CUTS_BY_PLACE.get(cuts);
  if (!places) {
    places = new Map();
    const wide = [], cellOf = (q) => Math.floor(q / CUT_CELL);
    for (const c of cuts) {
      const [i0, i1] = [cellOf(Math.min(c.u1, c.u2) - 5e-3), cellOf(Math.max(c.u1, c.u2) + 5e-3)], [k0, k1] = [cellOf(Math.min(c.v1, c.v2) - 5e-3), cellOf(Math.max(c.v1, c.v2) + 5e-3)];
      if ((i1 - i0 + 1) * (k1 - k0 + 1) > 24) { wide.push(c); continue; } // (a long one is looked at everywhere)
      for (let i = i0; i <= i1; i++) {
        for (let k = k0; k <= k1; k++) {
          const key = i * 4096 + k;
          if (!places.has(key)) places.set(key, []);
          places.get(key).push(c);
        }
      }
    }
    for (const list of places.values()) list.push(...wide);
    places.wide = wide;
    CUTS_BY_PLACE.set(cuts, places);
  }
  return places.get(Math.floor(u / CUT_CELL) * 4096 + Math.floor(v / CUT_CELL)) || places.wide;
}

/** Does a piece of an edge lie on one of the cuts, so that it is a raw rim? */
export function isOnCutUV(u1, u2, cuts) {
  if (!cuts || cuts.length === 0) return false;
  const eps = 3.5e-3;
  for (const c of cutsNear(cuts, u1)) {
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

/** Edge `e` of this face, a rim or a crease, together with all of it that runs on straight over the next pieces of the same sheet: { a, b }. */
export function runOn(faces, face, e) {
  const { pts } = face, a = pts[e], b = pts[(e + 1) % pts.length], long = dist(a, b);
  if (!SEAMS.has(face) || long < 1e-6) return { a, b };
  const u = scale(sub(b, a), 1 / long), isAt = (p, q) => dist(p, q) < HAIR, along = (p, q, w) => { const d = sub(q, p), l = dist(p, q); return l > HAIR && Math.abs(dot(d, w)) > l * (1 - 1e-6); };
  // From piece to piece around the end of the edge, over the seams that end there, up to the edge that is no seam
  const next = (at, way) => {
    const P = at.f.pts[way > 0 ? (at.e + 1) % at.f.pts.length : at.e];
    for (let { f, e: k } = at, n = 0; n < 12; n++) {
      k = (k + way + f.pts.length) % f.pts.length;
      // (its own rim may have a corner that is none, where only a piece of the sheet beneath ends)
      if (!isMereSeam(f, k)) return along(f.pts[k], f.pts[(k + 1) % f.pts.length], u) ? { f, e: k } : null;
      const w = norm(sub(f.pts[k], f.pts[(k + 1) % f.pts.length])), own = f, on = (g, i) => g.pts[way > 0 ? (i + 1) % g.pts.length : i];
      f = faces.find(g => g !== own && Math.abs((g.layer || 0) - (own.layer || 0)) < 0.05 && g.pts.some((q, i) => isMereSeam(g, i) && isAt(on(g, i), P) && along(q, g.pts[(i + 1) % g.pts.length], w)));
      if (!f) return null;
      k = f.pts.findIndex((q, i) => isMereSeam(f, i) && isAt(on(f, i), P) && along(q, f.pts[(i + 1) % f.pts.length], w));
    }
    return null;
  };
  const end = (way) => { let at = { f: face, e }; for (let n = 0; n < faces.length; n++) { const to = next(at, way); if (!to) break; at = to; } return at.f.pts[way > 0 ? (at.e + 1) % at.f.pts.length : at.e]; };
  return { a: end(-1), b: end(1) };
}

/**
 * The sheets as one sees them, whatever pieces they come in: the outlines { pts, uvs, layer, bows, hollow }, no corner of which lies straight
 * between its neighbors. `bows`: at which of them there is no corner for the eye, only a rim that was cut in a bow; `hollow`: at which of
 * them the paper reaches round the corner, as at the tip of a notch and all around a hole.
 */
export function outlinesOf(faces, creases = []) {
  const flags = seamsOf(faces, creases), out = [];
  if (!flags.some(row => row.includes(true))) return faces;
  const from = new Map(), edges = faces.flatMap((f, i) => f.uvs.map((uv, e) => ({ f, e, uv, to: spotName(f.uvs[(e + 1) % f.uvs.length]), isSeam: flags[i][e] }))).filter(edge => !edge.isSeam);
  for (const edge of edges) {
    const key = `${edge.f.layer} ${spotName(edge.uv)}`;
    if (!from.has(key)) from.set(key, []);
    from.get(key).push(edge);
  }
  for (const start of edges) {
    if (start.isDone) continue;
    const ring = [];
    for (let edge = start; edge && !edge.isDone;) {
      edge.isDone = true;
      ring.push(edge);
      const ahead = (from.get(`${edge.f.layer} ${edge.to}`) || []).filter(q => !q.isDone);
      edge = ahead.find(q => q.f === edge.f) || ahead[0];
    }
    const spots = ring.map(({ f, e, uv }) => ({ p: f.pts[e], uv })), n = spots.length, kept = spots.filter(({ p }, k) => {
      const a = sub(p, spots[(k + n - 1) % n].p), b = sub(spots[(k + 1) % n].p, p), la = Math.hypot(a.x, a.y, a.z || 0), lb = Math.hypot(b.x, b.y, b.z || 0);
      return la < 1e-6 || lb < 1e-6 || dot(a, b) / (la * lb) < 0.99999;
    });
    const m = kept.length, bows = kept.map(({ p }, k) => {
      const a = sub(p, kept[(k + m - 1) % m].p), b = sub(kept[(k + 1) % m].p, p), la = dist(a, v3(0, 0, 0)), lb = dist(b, v3(0, 0, 0)), turn = Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb))));
      return turn < 0.35 || (turn < 0.82 && Math.min(la, lb) < 0.15);
    });
    const way = polyNormal(start.f.pts), hollow = kept.map(({ p }, k) => dot(cross(sub(p, kept[(k + m - 1) % m].p), sub(kept[(k + 1) % m].p, p)), way) < 0);
    if (m > 2) out.push({ pts: kept.map(q => q.p), uvs: kept.map(q => q.uv), layer: start.f.layer, up: start.f.up, bows, hollow });
  }
  return out;
}

/**
 * Pieces of one and the same sheet that make a convex one together are put together again (told by where they lie on the paper alone,
 * so that a moving sheet comes in the same pieces in every picture). `isAlike(a, b)`: may the two be joined at all?
 */
export function joinPieces(pieces, isAlike = () => true) {
  const out = pieces.slice(), same = (p, q) => Math.abs(p.u - q.u) < 1e-7 && Math.abs(p.v - q.v) < 1e-7;
  const turn = (p, q, r) => (q.u - p.u) * (r.v - q.v) - (q.v - p.v) * (r.u - q.u);
  const together = (A, B) => {
    const n = A.uvs.length, m = B.uvs.length;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < m; k++) {
        if (!same(A.uvs[i], B.uvs[(k + 1) % m]) || !same(A.uvs[(i + 1) % n], B.uvs[k])) continue;
        // Round A from the far end of the rim both share to its near end, then on round B
        const around = (key) => [...Array.from({ length: n }, (_, s) => A[key][(i + 1 + s) % n]), ...Array.from({ length: m - 2 }, (_, s) => B[key][(k + 2 + s) % m])];
        const uvs = around('uvs'), len = uvs.length, way = Math.sign(turn(A.uvs[0], A.uvs[1], A.uvs[2]) || 1), at = (s) => uvs[(s + len) % len];
        // (only at the two ends of that rim the outline can have become hollow, or straight)
        const bends = [0, n - 1].map(s => way * turn(at(s - 1), at(s), at(s + 1)));
        if (Math.min(...bends) < -1e-9) return null;
        const edges = A.smoothEdges && B.smoothEdges ? around('smoothEdges') : null;
        if (edges) edges[n - 1] = B.smoothEdges[(k + 1) % m];
        const goes = [0, n - 1].filter((s, e) => bends[e] < 1e-9 && (!edges || !edges[(s + len - 1) % len] === !edges[s])), stay = (list) => list.filter((_, s) => !goes.includes(s));
        const own = BY_CORNER.filter(key => A[key]?.length === n && B[key]?.length === m);
        return { ...A, uvs: stay(uvs), ...Object.fromEntries(own.map(key => [key, stay(around(key))])), ...(edges ? { smoothEdges: stay(edges) } : {}) };
      }
    }
    return null;
  };
  for (let i = 0; i < out.length; i++) {
    for (let k = i + 1; k < out.length; k++) {
      const whole = isAlike(out[i], out[k]) && together(out[i], out[k]);
      if (!whole) continue;
      out.splice(k, 1);
      out[i] = whole;
      k = i;
    }
  }
  return out;
}

/** Things that belong together, told pair by pair: join(a, b); of(a) names the group of a. */
function groupsOf(count) {
  const up = Array.from({ length: count }, (_, i) => i), of = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  return { of, join: (a, b) => { const p = of(a), q = of(b); if (p !== q) up[Math.max(p, q)] = Math.min(p, q); } };
}

/** Where sheet i goes on as sheet k, over a crease or a seam: [{ i, k, rim, edges }], `rim` as from rimAlong, `edges` that of each of the two. */
function creasesBetween(faces) {
  const NEAR = 1e-4, out = [], boxes = faces.map(f => uvBounds(f.uvs));
  faces.forEach(({ pts, uvs }, i) => {
    for (let k = i + 1; k < faces.length; k++) {
      const A = boxes[i], B = boxes[k], other = faces[k].uvs;
      if (A.minU > B.maxU + NEAR || B.minU > A.maxU + NEAR || A.minV > B.maxV + NEAR || B.minV > A.maxV + NEAR) continue;
      uvs.forEach((a, e) => {
        const next = (e + 1) % uvs.length, b = uvs[next], du = b.u - a.u, dv = b.v - a.v, len = Math.hypot(du, dv);
        if (len < NEAR) return;
        const isOn = (q) => Math.abs((q.u - a.u) * dv - (q.v - a.v) * du) < NEAR * len, along = (q) => ((q.u - a.u) * du + (q.v - a.v) * dv) / (len * len);
        other.forEach((p, m) => {
          const q = other[(m + 1) % other.length];
          if (!isOn(p) || !isOn(q)) return;
          const s = along(p), t = along(q), low = Math.max(0, Math.min(s, t)), high = Math.min(1, Math.max(s, t));
          if ((high - low) * len < 2 * NEAR) return;
          const [from, to] = [low, high].map(at => ({ p: lerp3(pts[e], pts[next], at), uv: lerpUV(a, b, at) }));
          out.push({ i, k, rim: { from, to, len: dist(from.p, to.p) }, edges: [[a, b], [p, q]] });
        });
      });
    }
  });
  return out;
}

/** From where to where a part of a sheet reaches along such a rim, on the edge [a, b] of that sheet; null if it does not. */
function reachOn({ uvs }, [a, b], { from, to, len }) {
  const du = b.u - a.u, dv = b.v - a.v, near = 1e-6 * Math.hypot(du, dv), eu = to.uv.u - from.uv.u, ev = to.uv.v - from.uv.v;
  let low = Infinity, high = -Infinity;
  for (const q of uvs) {
    if (Math.abs((q.u - a.u) * dv - (q.v - a.v) * du) > near) continue;
    const at = ((q.u - from.uv.u) * eu + (q.v - from.uv.v) * ev) / (eu * eu + ev * ev);
    low = Math.min(low, at);
    high = Math.max(high, at);
  }
  low = Math.max(0, low);
  high = Math.min(1, high);
  return (high - low) * len > HAIR ? [low * len, high * len] : null;
}

/** Did the scissors go along all of the way from p to q? (Up a wall that stands across the line they go all the way) */
function isCutAlong(strokes, p, q) {
  const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy), isWall = len < 1e-3 * dist(p, q), spans = [];
  const [x0, x1] = p.x < q.x ? [p.x - HAIR, q.x + HAIR] : [q.x - HAIR, p.x + HAIR], [y0, y1] = p.y < q.y ? [p.y - HAIR, q.y + HAIR] : [q.y - HAIR, p.y + HAIR];
  for (const { a, b } of strokes) {
    if ((a.x < x0 && b.x < x0) || (a.x > x1 && b.x > x1) || (a.y < y0 && b.y < y0) || (a.y > y1 && b.y > y1)) continue;
    const ex = b.x - a.x, ey = b.y - a.y;
    if (isWall) {
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (ex * ex + ey * ey)));
      if (Math.hypot(a.x + ex * t - p.x, a.y + ey * t - p.y) < HAIR) return true;
      continue;
    }
    // (lines that turn off one another by less than a hair are one: what counts is where the scissors went, not on which of them)
    const aside = ((a.y - p.y) * dx - (a.x - p.x) * dy) / len, turn = (ey * dx - ex * dy) / len, near = 2 * TOUCH;
    const [s, t] = Math.abs(turn) < 1e-12 ? (Math.abs(aside) <= near ? [0, 1] : [1, 0]) : [(near - aside) / turn, (-near - aside) / turn].sort((c, d) => c - d).map(c => Math.max(0, Math.min(1, c)));
    if (s < t) spans.push([s, t].map(c => ((a.x + ex * c - p.x) * dx + (a.y + ey * c - p.y) * dy) / len).sort((c, d) => c - d));
  }
  return !isWall && len - spansJoined(spans, 0).reduce((sum, [s, t]) => sum + Math.max(0, Math.min(len, t) - Math.max(0, s)), 0) <= 1e-3;
}

/** The axis x = … about which the second of two lines is the mirror image of the first; null if there is none. */
function axisOf([one, other, ...more]) {
  if (!other || more.length || one.length !== other.length) return null;
  const axis = (one[0][0] + other[0][0]) / 2;
  return one.every(([x, y], i) => Math.abs(x + other[i][0] - 2 * axis) < 1e-5 && Math.abs(y - other[i][1]) < 1e-5) ? axis : null;
}

/**
 * Cuts folded paper along drawn lines (each a row of [x, y]), through every layer. What still hangs together with most of the paper is
 * kept, whatever is cut off from it is gone; `isOther`: the other way round. Scraps that hang on nothing any more fall out from between
 * the layers that are kept (`isLoose`).
 * @returns {{ kept: object[], gone: object[], cuts: object[] } | null} null if nothing comes off
 */
export function snipAlong(faces, lines, isOther = false) {
  const strokes = lines.flatMap(line => line.slice(1).map(([x, y], i) => ({ a: { x: line[i][0], y: line[i][1] }, b: { x, y } }))).filter(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y) > HAIR);
  const root = partAlong(strokes), shares = [];
  if (!root) return null;
  // 1. Every sheet is parted by the lines. (cell: which side of each line it is on, | if it stands right on it as a wall)
  const partSheet = (poly, knot, cell, face) => {
    if (!knot) {
      const share = { poly, cell, face, id: shares.length };
      shares.push(share);
      return { share, poly };
    }
    if (poly.pts.every(p => Math.abs(dot(sub(p, knot.at), knot.across)) < TOUCH)) return partSheet(poly, null, `${cell}|`, face);
    const { left, right } = inTwo(poly, knot);
    if (left && right) return { poly, knot, left: partSheet(left, knot.left, `${cell}l`, face), right: partSheet(right, knot.right, `${cell}r`, face) };
    return left ? partSheet(poly, knot.left, `${cell}l`, face) : partSheet(poly, knot.right, `${cell}r`, face);
  };
  const sheets = faces.map((f, i) => partSheet({ pts: f.pts, uvs: f.uvs }, root, '', i));
  // 2. Which of the parts are still one piece of paper? Those of one sheet are where the scissors did not go along the line between them …
  const whole = groupsOf(shares.length), seams = []; // where two parts meet: { one, other, rim, from, to }
  const sharesOf = (node) => (node.share ? [node.share] : [...sharesOf(node.left), ...sharesOf(node.right)]);
  const meet = (one, other, rim, [s, t], [p, q], least, isBetween = true) => {
    const from = Math.max(s, p), to = Math.min(t, q);
    if (to - from <= least) return;
    seams.push({ one, other, rim, from, to });
    if (!isBetween || !isCutAlong(strokes, ...[from, to].map(at => lerp3(rim.from.p, rim.to.p, at / rim.len)))) whole.join(one.id, other.id);
  };
  const meetAt = (node) => {
    if (node.share) return;
    const { knot } = node, rim = rimAlong(node.left.poly, knot);
    if (rim) {
      const way = scale(sub(rim.to.p, rim.from.p), 1 / rim.len), [ones, others] = [node.left, node.right].map(half => sharesOf(half).flatMap((share) => {
        const own = rimAlong(share.poly, knot);
        return own ? [[share, [own.from, own.to].map(({ p }) => dot(sub(p, rim.from.p), way)).sort((p, q) => p - q)]] : [];
      }));
      for (const [one, span] of ones) for (const [other, reach] of others) meet(one, other, rim, span, reach, HAIR);
    }
    meetAt(node.left);
    meetAt(node.right);
  };
  sheets.forEach(meetAt);
  // … and those of two sheets where they did not go along the crease between these. (A closed fold has both on one side of every line)
  const creases = creasesBetween(faces);
  for (const { i, k, rim, edges } of creases) {
    const [ones, others] = [i, k].map((sheet, n) => sharesOf(sheets[sheet]).flatMap((share) => { const reach = reachOn(share.poly, edges[n], rim); return reach ? [[share, reach]] : []; }));
    for (const [one, span] of ones) for (const [other, reach] of others) meet(one, other, rim, span, reach, 1e-3, one.cell !== other.cell);
  }
  // 3. What lies in the same place, on one another or side by side, stays or goes together: the scissors go through all of it alike
  const heap = groupsOf(shares.length), cells = new Map();
  for (const share of shares) {
    heap.join(share.id, whole.of(share.id));
    if (!cells.has(share.cell)) cells.set(share.cell, []);
    cells.get(share.cell).push(share);
  }
  for (const here of cells.values()) {
    here.forEach((a, i) => {
      for (const b of here.slice(i + 1)) if (a.face !== b.face && heap.of(a.id) !== heap.of(b.id) && (lieOverlaid(a.poly.pts, b.poly.pts) || shareRim(a.poly.pts, b.poly.pts))) heap.join(a.id, b.id);
    });
  }
  // (and cut mirrored with its mirror image)
  const axis = axisOf(lines);
  if (axis !== null) {
    for (const { id, poly } of shares) {
      const { x, y } = polyCentroid(poly.pts), there = v3(2 * axis - x, y, 0);
      let cell = '';
      for (let knot = root; knot;) { const isLeft = dot(sub(there, knot.at), knot.across) >= 0; cell += isLeft ? 'l' : 'r'; knot = isLeft ? knot.left : knot.right; }
      for (const other of cells.get(cell) || []) if (heap.of(other.id) !== heap.of(id) && reachesOver(other.poly.pts, there)) heap.join(id, other.id);
    }
  }
  // 4. Most of the paper stays, or the rest of it; but no scrap that hangs on nothing any more
  const paper = shares.map(({ poly }) => paperIn(poly.uvs)), sums = (groups) => shares.reduce((sum, { id }) => sum.set(groups.of(id), (sum.get(groups.of(id)) || 0) + paper[id]), new Map());
  const heaps = sums(heap), pieces = sums(whole), [most, much] = [...heaps].reduce((a, b) => (b[1] > a[1] + 1e-9 ? b : a)), isMeant = ({ id }) => (heap.of(id) === most) !== isOther;
  // (a hair between two lines is not worth a cut)
  if (paper.reduce((sum, s) => sum + s, 0) - much < 1e-5) return null;
  const before = groupsOf(faces.length), largest = new Map(); // of each sheet of paper there was: its largest piece that is to stay
  for (const { i, k } of creases) before.join(i, k);
  for (const share of shares) if (isMeant(share)) largest.set(before.of(share.face), Math.max(largest.get(before.of(share.face)) || 0, pieces.get(whole.of(share.id))));
  const fates = shares.map(share => (!isMeant(share) ? 'goes' : pieces.get(whole.of(share.id)) > largest.get(before.of(share.face)) * 0.6 ? 'stays' : 'loose'));
  // 5. What need not have been parted is one piece again
  const gather = (node) => {
    if (node.share) return [{ ...node.poly, fate: fates[node.share.id] }];
    const parts = [node.left, node.right].map(gather), [[a, ...more], [b, ...others]] = parts;
    return !more.length && !others.length && a.fate === b.fate ? [{ ...node.poly, fate: a.fate }] : parts.flat();
  };
  const kept = [], gone = [];
  sheets.forEach((node, i) => {
    const { layer, up } = faces[i];
    // (what is too small to be folded falls off as dust)
    for (const { fate, pts, uvs } of joinPieces(gather(node), (a, b) => a.fate === b.fate)) (fate === 'stays' && polyArea3D(pts) >= 1e-5 ? kept : gone).push({ pts, uvs, layer, up, ...(fate === 'loose' ? { isLoose: true } : {}) });
  });
  // 6. The new rims, as they run over the paper
  const rims = new Map(), cuts = [], stays = ({ id }) => fates[id] === 'stays';
  for (const { one, other, rim, from, to } of seams) {
    if (stays(one) === stays(other)) continue;
    if (!rims.has(rim)) rims.set(rim, []);
    rims.get(rim).push([from, to]);
  }
  for (const [{ from, to, len }, spans] of rims) {
    const at = (t) => [from.uv.u + (to.uv.u - from.uv.u) * (t / len), from.uv.v + (to.uv.v - from.uv.v) * (t / len)];
    for (const [s, t] of spansJoined(spans)) {
      const [u1, v1] = at(s), [u2, v2] = at(t);
      cuts.push({ u1, v1, u2, v2 });
    }
  }
  const ends = cuts.flatMap(({ u1, v1, u2, v2 }) => [{ u: u1, v: v1 }, { u: u2, v: v2 }]);
  return { kept: knitPieces(kept, ends), gone: knitPieces(gone, ends), cuts };
}

/** What is to be seen of the scraps: loose ones can lie under paper that is kept. (viewSign: 1 from the front, -1 from the back) */
export function scrapsInSight({ kept, gone }, viewSign = 1) {
  return gone.flatMap((scrap) => {
    let left = [scrap];
    for (const { pts, layer } of scrap.isLoose ? kept : []) if (((layer || 0) - (scrap.layer || 0)) * viewSign > 0) left = left.flatMap(part => (lieOverlaid(part.pts, pts) ? besideCover(part, pts) : [part]));
    return left;
  });
}

/** What of a convex piece lies beside another one, seen from above, in convex parts. */
function besideCover(poly, cover) {
  const way = turnOf(cover), out = [];
  let rest = way ? poly : null;
  for (let i = 0; i < cover.length && rest; i++) {
    const p = cover[i], q = cover[(i + 1) % cover.length], len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < HAIR) continue;
    const { left, right } = inTwo(rest, { at: v3(p.x, p.y, 0), across: v3((p.y - q.y) * way / len, (q.x - p.x) * way / len, 0) });
    if (right) out.push(right);
    rest = left;
  }
  return way ? out : [poly];
}

/** How far does the paper reach from a spot in a direction (seen from above)? 0 where there is none. */
function paperAhead(faces, { x, y }, dx, dy) {
  const spans = [];
  for (const { pts } of faces) {
    let from = -Infinity, to = Infinity;
    const way = turnOf(pts);
    if (!way) continue; // (a wall is but a line from above)
    for (let i = 0; i < pts.length && from < to; i++) {
      // (inside is on the left of every edge)
      const p = pts[i], q = pts[(i + 1) % pts.length], ex = (q.x - p.x) * way, ey = (q.y - p.y) * way, inside = ex * (y - p.y) - ey * (x - p.x), turn = ex * dy - ey * dx;
      if (Math.abs(turn) < 1e-12) { if (inside < -1e-9) to = -Infinity; } else if (turn > 0) from = Math.max(from, -inside / turn);
      else to = Math.min(to, -inside / turn);
    }
    if (to - from > 1e-6 && to > 0) spans.push([from, to]);
  }
  const here = spansJoined(spans, 1e-3).find(([from]) => from < 1e-3);
  return here ? here[1] : 0;
}

/** The nearest rim, seen from a spot on the paper: [how far, and which way (x, y)]. How far is 0 beside the paper. */
function rimNear(faces, spot) {
  let best = [Infinity, 0, 0];
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * 2 * Math.PI, far = paperAhead(faces, spot, Math.cos(a), Math.sin(a));
    if (far < best[0]) best = [far, Math.cos(a), Math.sin(a)];
  }
  return best;
}

/**
 * A drawn line cuts something off only if it goes right through: an end that lies on the paper is led on. To the rim, or the axis of a
 * mirrored cut, if that is near (`reach`), else straight on, up to the rim or to where the line has been already.
 */
export function ledOut(faces, line, reach, axisX = null) {
  const BEYOND = 0.03, isClosed = line.length > 3 && Math.hypot(line[0][0] - line[line.length - 1][0], line[0][1] - line[line.length - 1][1]) < HAIR;
  if (isClosed) return line;
  let pts = line.map(([x, y]) => ({ x, y }));
  if (axisX !== null) {
    // (a little past the axis is as good as there)
    const side = Math.sign(pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y) * ((p.x + pts[i].x) / 2 - axisX), 0));
    const upToAxis = (list) => {
      let i = list.length - 1;
      while (i >= 0 && (list[i].x - axisX) * side <= 0 && Math.abs(list[i].x - axisX) <= reach) i--;
      if (i < 0 || i === list.length - 1) return list;
      const p = list[i], q = list[i + 1];
      return [...list.slice(0, i + 1), { x: axisX, y: p.y + ((q.y - p.y) * (axisX - p.x)) / (q.x - p.x) }];
    };
    if (side) pts = upToAxis(upToAxis(pts).reverse()).reverse();
  }
  const isStraight = pts.length < 3, endFrom = (list) => {
    // (list: the line, with the end in question last)
    const end = list[list.length - 1], before = list[list.length - 2], len = Math.hypot(end.x - before.x, end.y - before.y) || 1, dx = (end.x - before.x) / len, dy = (end.y - before.y) / len;
    const on = paperAhead(faces, end, dx, dy);
    if (!on) return [];
    const toAxis = axisX === null ? Infinity : Math.abs(end.x - axisX), [near, nx, ny] = rimNear(faces, end);
    if (toAxis <= reach && toAxis <= near) return toAxis > 1e-6 ? [{ x: axisX, y: end.y }] : [];
    if (!isStraight && near <= reach && on > near * 1.8) return [{ x: end.x + nx * (near + BEYOND), y: end.y + ny * (near + BEYOND) }];
    let far = on + BEYOND;
    for (let i = 0; i + 2 < list.length; i++) {
      const p = list[i], q = list[i + 1], ex = q.x - p.x, ey = q.y - p.y, turn = dx * ey - dy * ex;
      if (Math.abs(turn) < 1e-9) continue;
      const t = ((p.x - end.x) * ey - (p.y - end.y) * ex) / turn, s = ((p.x - end.x) * dy - (p.y - end.y) * dx) / turn;
      if (t > HAIR && t < far && s > -1e-6 && s < 1 + 1e-6) far = t;
    }
    if (axisX !== null && Math.abs(dx) > 1e-6 && (axisX - end.x) / dx > 0) far = Math.min(far, (axisX - end.x) / dx);
    return [{ x: end.x + dx * far, y: end.y + dy * far, isOnward: true }];
  };
  // (straight on, the last stretch only gets longer: a corner where there is none could leave a hair of paper beside the line)
  const [tail] = endFrom(pts), [head] = endFrom([...pts].reverse()), own = pts.slice(head?.isOnward ? 1 : 0, tail?.isOnward ? -1 : undefined);
  return [...(head ? [head] : []), ...own, ...(tail ? [tail] : [])].map(({ x, y }) => [x, y]);
}

/** The closed line that is meant by one whose ends meet or cross on the paper: a hole. Else null. */
function ringMeant(faces, line, closeBy) {
  const at = ([x, y]) => ({ x, y }), first = line[0], last = line[line.length - 1], long = [0];
  if (line.length < 4) return null;
  const edge = Math.min(rimNear(faces, at(first))[0], rimNear(faces, at(last))[0]);
  if (!edge) return null; // (an end beside the paper)
  line.slice(1).forEach(([x, y], i) => long.push(long[i] + Math.hypot(x - line[i][0], y - line[i][1])));
  const whole = long[long.length - 1], gap = Math.hypot(first[0] - last[0], first[1] - last[1]);
  for (let i = 0; i < line.length - 3; i++) {
    for (let k = line.length - 2; k > i + 1; k--) {
      const [px, py] = line[i], [rx, ry] = line[k], ax = line[i + 1][0] - px, ay = line[i + 1][1] - py, bx = line[k + 1][0] - rx, by = line[k + 1][1] - ry, turn = ax * by - ay * bx;
      if (Math.abs(turn) < 1e-12) continue;
      const t = ((rx - px) * by - (ry - py) * bx) / turn, s = ((rx - px) * ay - (ry - py) * ax) / turn;
      if (t < 0 || t > 1 || s < 0 || s > 1 || long[k] - long[i] < whole / 2) continue;
      const meet = [px + ax * t, py + ay * t];
      return [meet, ...line.slice(i + 1, k + 1), meet];
    }
  }
  if (gap > closeBy || whole < closeBy * 3 || edge < Math.max(gap * 0.6, closeBy / 3)) return null;
  const middle = [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2];
  return [middle, ...line.slice(1, -1), middle];
}

/** All but parallel or square to an edge of the paper is meant to be so: how far the way from a to b is to be turned (radians). */
function turnToEdges(faces, [ax, ay], [bx, by], within) {
  const way = Math.atan2(by - ay, bx - ax);
  let best = 0, off = within;
  for (const { pts } of faces) {
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      if (Math.hypot(q.x - p.x, q.y - p.y) < 0.25) return;
      const d = Math.atan2(q.y - p.y, q.x - p.x) - way, turn = d - Math.round(d / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(turn) < off) { off = Math.abs(turn); best = turn; }
    });
  }
  return best;
}

/**
 * What a hand means that goes over the table with the scissors: straight across, along a drawn shape, or all around a hole.
 * `trail`: where it went, { x, y } on the table; `px`: pixels to a unit; `spotNear(x, y, within)`: a corner or mark within so many pixels.
 * @returns {{ line: number[][], isStraight: boolean, isRing: boolean }}
 */
export function strokeMeant(faces, trail, px, { isFinger = false, spotNear = null } = {}) {
  const meant = lineMeant(trail.map(({ x, y }) => ({ x: x * px, y: y * px })), isFinger ? 4 : 2.5), on = ({ x, y }) => [x / px, y / px];
  const spot = (p, within) => spotNear?.(...on(p), within) || on(p);
  if (meant.length < 2) return { line: meant.map(on), isStraight: true, isRing: false };
  const a = meant[0], b = meant[meant.length - 1], chord = Math.hypot(b.x - a.x, b.y - a.y), corners = meant.slice(1, -1).filter(p => p.isCorner);
  const way = meant.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - meant[i].x, p.y - meant[i].y), 0), bulge = Math.max(...meant.map(p => Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / (chord || 1)));
  let isStraight = !corners.length && bulge <= chord * (isFinger ? 0.1 : 0.06) && way <= chord * 1.05;
  if (corners.length === 1 && meant.length === 3) {
    // (right across the paper already, and only looking for the spot where to come out)
    const c = corners[0], there = Math.hypot(c.x - a.x, c.y - a.y), back = Math.hypot(b.x - c.x, b.y - c.y), [cx, cy] = on(c);
    isStraight = back < Math.min(there * 0.4, isFinger ? 45 : 30) && rimNear(faces, { x: cx, y: cy })[0] * px < 8;
  }
  if (isStraight) {
    const near = isFinger ? 30 : 22, from = spotNear?.(...on(a), near), to = spotNear?.(...on(b), near), p = from || on(a), q = to || on(b);
    const turn = spotNear && !(from && to) ? turnToEdges(faces, p, q, isFinger ? 0.07 : 0.045) : 0, m = from || to || [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], c = Math.cos(turn), s = Math.sin(turn);
    const turned = ([x, y]) => [m[0] + (x - m[0]) * c - (y - m[1]) * s, m[1] + (x - m[0]) * s + (y - m[1]) * c];
    return { line: [turned(p), turned(q)], isStraight, isRing: false };
  }
  const line = meant.map((p, i) => (i === 0 || i === meant.length - 1 ? spot(p, isFinger ? 14 : 9) : p.isCorner ? spot(p, isFinger ? 12 : 8) : on(p))), ring = ringMeant(faces, line, (isFinger ? 24 : 16) / px);
  return { line: ring || line, isStraight, isRing: !!ring };
}

/**
 * The line a hand means that draws with a fingertip or a pointer (all in pixels): straight stretches straight, with true corners (marked
 * `isCorner`), bows as smooth bows, however much the hand trembled. `steady` ~ how far a hand strays from its line.
 */
function lineMeant(trail, steady = 3) {
  const pts = [];
  for (const p of trail) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) >= 1.5) pts.push({ x: p.x, y: p.y });
  if (pts.length < 2) return pts;
  // Evenly spaced
  const step = 2, dots = [pts[0]];
  for (let i = 1, left = step; i < pts.length; i++) {
    let a = pts[i - 1], gap = Math.hypot(pts[i].x - a.x, pts[i].y - a.y);
    while (gap >= left) {
      const t = left / gap;
      a = { x: a.x + (pts[i].x - a.x) * t, y: a.y + (pts[i].y - a.y) * t };
      dots.push(a);
      gap -= left;
      left = step;
    }
    left -= gap;
  }
  dots.push(pts[pts.length - 1]);
  // Corners: where the way ahead leads elsewhere than the way there
  const arm = Math.round((steady * 5) / step), corners = [0], bend = dots.map((p, i) => {
    const a = dots[i - arm], b = dots[i + arm];
    if (!a || !b) return 0;
    const before = Math.atan2(p.y - a.y, p.x - a.x), after = Math.atan2(b.y - p.y, b.x - p.x), d = Math.abs(after - before);
    return Math.min(d, 2 * Math.PI - d);
  });
  for (let i = 1; i < dots.length - 1; i++) {
    if (bend[i] < 0.85) continue;
    let isMost = true;
    for (let k = Math.max(0, i - arm); k <= Math.min(dots.length - 1, i + arm) && isMost; k++) isMost = bend[k] < bend[i] || (bend[k] === bend[i] && k >= i);
    if (isMost) corners.push(i);
  }
  corners.push(dots.length - 1);
  // Between two corners it runs straight, or in a bow
  const stray = (list, a, b) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
    let most = 0, at = -1;
    list.forEach((p, i) => {
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len))), d = Math.hypot(p.x - a.x - (b.x - a.x) * t, p.y - a.y - (b.y - a.y) * t);
      if (d > most) { most = d; at = i; }
    });
    return { most, at, len };
  };
  const thinned = (list, within) => {
    const { most, at } = stray(list, list[0], list[list.length - 1]);
    return most <= within || at <= 0 || at >= list.length - 1 ? [list[0], list[list.length - 1]] : [...thinned(list.slice(0, at + 1), within).slice(0, -1), ...thinned(list.slice(at), within)];
  };
  const smooth = (list) => {
    const reach = Math.round((steady * 3) / step);
    return list.map((p, i) => {
      const r = Math.min(reach, i, list.length - 1 - i);
      if (!r) return p;
      let x = 0, y = 0, sum = 0;
      for (let k = -r; k <= r; k++) { const g = Math.exp(-2 * (k / r) * (k / r)); x += list[i + k].x * g; y += list[i + k].y * g; sum += g; }
      return { x: x / sum, y: y / sum };
    });
  };
  const drawnAs = (fine) => {
    const out = [dots[0]];
    for (let c = 1; c < corners.length; c++) {
      const list = dots.slice(corners[c - 1], corners[c] + 1), { most, len } = stray(list, list[0], list[list.length - 1]);
      out.push(...(most <= Math.max(steady * 1.2, len * 0.05) ? [] : thinned(smooth(smooth(list)), fine).slice(1, -1)), { ...list[list.length - 1], isCorner: c < corners.length - 1 });
    }
    return out;
  };
  // Not more spots than can be cut in no time: bows get a little coarser then, and of a scribble only the large bends stay
  const enough = Math.max(48, Math.min(96, corners.length + 8));
  let line = drawnAs(0.7);
  for (let fine = 1; line.length > enough && fine < 40; fine *= 1.5) line = drawnAs(fine);
  for (let within = steady; line.length > enough; within *= 1.5) line = thinned(line, within);
  return line;
}
