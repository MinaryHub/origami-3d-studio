// ============================================================================
// scissors.js — Cutting folded paper along a drawn line: a notch, a curve, a hole.
//               What is no longer joined to the rest falls off, in every layer.
// ============================================================================

import { v3, sub, scale, dot, cross, norm, dist, lerp3, polyArea3D, polyNormal } from './math3d.js';

const HAIR = 1e-4; // nearer than this, two spots are one
const TOUCH = 5e-6; // … and a spot is on a line

/**
 * The table parted by one piece of the cut after the other. Every knot of the tree is the whole line that a piece lies on
 * (`on`: from where to where the scissors really go along it), what is left and right of it is parted on in the same way.
 */
function partAlong(pieces) {
  if (!pieces.length) return null;
  const sides = ({ a, b }) => {
    const len = Math.hypot(b.x - a.x, b.y - a.y), d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    return { d, along: (p) => (p.x - a.x) * d.x + (p.y - a.y) * d.y, aside: (p) => (p.y - a.y) * d.x - (p.x - a.x) * d.y };
  };
  // The line that runs through the fewest of the others comes first (of several the one in the middle)
  const crossed = (piece) => {
    const { aside } = sides(piece);
    return pieces.filter(({ a, b }) => Math.min(aside(a), aside(b)) < -TOUCH && Math.max(aside(a), aside(b)) > TOUCH).length;
  };
  const middle = (pieces.length - 1) / 2, costs = pieces.map((piece, i) => crossed(piece) + Math.abs(i - middle) / (pieces.length * 2));
  const own = pieces[costs.indexOf(Math.min(...costs))], { d, along, aside } = sides(own);
  const on = [], left = [], right = [];
  // (what all but touches the line ends on it, for all the pieces that end there: no gap is left to hang together by)
  const drawnTo = (p) => { const off = aside(p); return off && Math.abs(off) <= TOUCH ? { x: p.x + d.y * off, y: p.y - d.x * off } : p; };
  for (const piece of pieces) {
    const a = drawnTo(piece.a), b = drawnTo(piece.b), da = a === piece.a ? aside(a) : 0, db = b === piece.b ? aside(b) : 0;
    if (!da && !db) on.push([along(a), along(b)].sort((p, q) => p - q));
    else if (Math.min(da, db) >= 0) left.push({ a, b });
    else if (Math.max(da, db) <= 0) right.push({ a, b });
    else {
      const t = da / (da - db), m = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      (da > 0 ? left : right).push({ a, b: m });
      (da > 0 ? right : left).push({ a: m, b });
    }
  }
  return { at: v3(own.a.x, own.a.y, 0), way: v3(d.x, d.y, 0), across: v3(-d.y, d.x, 0), on: spansJoined(on), left: partAlong(left), right: partAlong(right) };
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

/**
 * Cuts folded paper along drawn lines (each a row of [x, y]), through every layer. What still hangs together with most of the paper is
 * kept, whatever is cut off from it is gone; `isOther`: the other way round.
 * @returns {{ kept: object[], gone: object[], cuts: object[] } | null} null if nothing comes off
 */
export function snipAlong(faces, lines, isOther = false) {
  const pieces = lines.flatMap(line => line.slice(1).map(([x, y], i) => ({ a: { x: line[i][0], y: line[i][1] }, b: { x, y } }))).filter(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y) > HAIR);
  const root = partAlong(pieces), shares = [];
  if (!root) return null;
  // 1. Every sheet is parted by the lines. (cell: which side of each line it is on)
  const partSheet = (poly, knot, cell, face) => {
    if (!knot) {
      const share = { poly, cell, face, group: shares.length };
      shares.push(share);
      return { share, poly };
    }
    const { left, right } = inTwo(poly, knot);
    if (left && right) return { poly, knot, left: partSheet(left, knot.left, `${cell}l`, face), right: partSheet(right, knot.right, `${cell}r`, face) };
    return left ? partSheet(poly, knot.left, `${cell}l`, face) : partSheet(poly, knot.right, `${cell}r`, face);
  };
  const sheets = faces.map((f, i) => partSheet({ pts: f.pts, uvs: f.uvs }, root, '', i));
  // 2. Which of the parts still hang together? Those of one sheet do where the scissors did not go along the line between them
  const groupOf = (i) => { while (shares[i].group !== i) i = shares[i].group = shares[shares[i].group].group; return i; };
  const join = (a, b) => { const p = groupOf(a.group), q = groupOf(b.group); if (p !== q) shares[Math.max(p, q)].group = Math.min(p, q); };
  const sharesOf = (node) => (node.share ? [node.share] : [...sharesOf(node.left), ...sharesOf(node.right)]);
  const seams = []; // where two parts of one sheet meet: { one, other, rim, from, to }
  const meetAt = (node) => {
    if (node.share) return;
    const { knot } = node, rim = rimAlong(node.left.poly, knot);
    if (rim) {
      const way = scale(sub(rim.to.p, rim.from.p), 1 / rim.len), begins = dot(sub(rim.from.p, knot.at), knot.way), speed = dot(way, knot.way);
      const spanOf = (share) => {
        const own = rimAlong(share.poly, knot);
        return own && [dot(sub(own.from.p, rim.from.p), way), dot(sub(own.to.p, rim.from.p), way)].sort((p, q) => p - q);
      };
      const rights = sharesOf(node.right).map(share => [share, spanOf(share)]).filter(([, span]) => span);
      for (const one of sharesOf(node.left)) {
        const span = spanOf(one);
        if (!span) continue;
        for (const [other, [s, t]] of rights) {
          const from = Math.max(span[0], s), to = Math.min(span[1], t);
          if (to - from <= HAIR) continue;
          seams.push({ one, other, rim, from, to });
          // (a wall stands across the line: it is cut or not, all the way up)
          const ends = [begins + from * speed, begins + to * speed].sort((p, q) => p - q), isUpright = Math.abs(speed) < 1e-3;
          const cut = knot.on.reduce((sum, [p, q]) => sum + (isUpright ? (ends[0] > p - HAIR && ends[0] < q + HAIR ? 1 : 0) : Math.max(0, Math.min(ends[1], q) - Math.max(ends[0], p))), 0);
          if (isUpright ? !cut : ends[1] - ends[0] - cut > 1e-3) join(one, other);
        }
      }
    }
    meetAt(node.left);
    meetAt(node.right);
  };
  sheets.forEach(meetAt);
  // … and those of different sheets that lie in the same place, on one another or side by side: the scissors go through all of them alike
  const cells = new Map();
  for (const share of shares) {
    if (!cells.has(share.cell)) cells.set(share.cell, []);
    cells.get(share.cell).push(share);
  }
  for (const here of cells.values()) {
    here.forEach((a, i) => {
      for (const b of here.slice(i + 1)) if (a.face !== b.face && groupOf(a.group) !== groupOf(b.group) && (lieOverlaid(a.poly.pts, b.poly.pts) || shareRim(a.poly.pts, b.poly.pts))) join(a, b);
    });
  }
  // 3. Most of the paper stays
  const paper = new Map();
  for (const share of shares) paper.set(groupOf(share.group), (paper.get(groupOf(share.group)) || 0) + paperIn(share.poly.uvs));
  if (paper.size < 2) return null;
  const most = [...paper].reduce((a, b) => (b[1] > a[1] + 1e-9 ? b : a))[0], stays = (share) => (groupOf(share.group) === most) !== isOther;
  // 4. What need not have been parted is one piece again
  const gather = (node) => {
    if (node.share) return [{ ...node.poly, stays: stays(node.share) }];
    const parts = [node.left, node.right].map(gather), [[a, ...more], [b, ...others]] = parts;
    return !more.length && !others.length && a.stays === b.stays ? [{ ...node.poly, stays: a.stays }] : parts.flat();
  };
  const kept = [], gone = [];
  sheets.forEach((node, i) => {
    const { layer, up } = faces[i];
    // (what is too small to be folded falls off as dust)
    for (const { stays: isKept, pts, uvs } of joinPieces(gather(node), (a, b) => a.stays === b.stays)) (isKept && polyArea3D(pts) >= 1e-5 ? kept : gone).push({ pts, uvs, layer, up });
  });
  // 5. The new rims, as they run over the paper
  const rims = new Map(), cuts = [];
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

/** How far does the paper reach from a spot in a direction (seen from above)? 0 where there is none. */
function paperAhead(faces, { x, y }, dx, dy) {
  const spans = [];
  for (const { pts } of faces) {
    let from = -Infinity, to = Infinity;
    const way = Math.sign(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0));
    if (!way) continue;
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
    return [{ x: end.x + dx * far, y: end.y + dy * far }];
  };
  const tail = endFrom(pts), head = endFrom([...pts].reverse());
  return [...head, ...pts, ...tail].map(({ x, y }) => [x, y]);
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
