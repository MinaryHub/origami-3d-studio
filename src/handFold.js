// ============================================================================
// handFold.js — "Fold by hand" gesture geometry (pure, DOM-free, unit-testable)
//
// Real hands do five things to a sheet of paper, and each has a helper here:
//   1. pinch ANY edge or corner            -> findPaperEdgeGrab
//   2. line one edge up with another       -> computeHandAlignTargets
//   3. swing a flap around its crease      -> sampleMaterialPath / closestOnHandPath
//   4. let go (falls, stands or lies flat) -> resolveHingeRelease
//   5. run a fingertip along the ridge     -> createCreaseRub / advanceCreaseRub
// plus turning the whole sheet over        -> resolveTurnRelease
// ============================================================================

import { v3, add, sub, scale, dot, cross, norm, turnFlat, worldToCamera, projectPoint, splitPolygonByPlane, polyArea3D, polyCentroid, polyNormal, convexOutline } from './math3d.js';
import { isMereSeam, isOnCutUV, runOn } from './scissors.js';
import { sheetsOverlap, findHeldFace, pleatsHangingOn } from './planarEngine.js';

const HF_DEG = 180 / Math.PI;
const hfEase = (v) => { const c = Math.max(0, Math.min(1, v)); return c * c * (3 - 2 * c); };

// ---------------------------------------------------------------------------
// Material points: follow one spot of the sheet while the paper moves
// ---------------------------------------------------------------------------

/** Largest-area triangle (by UV) of a face, used as an affine frame. */
function hfFaceTriangle(face) {
  const { uvs, pts } = face;
  if (!uvs || !pts || uvs.length < 3 || uvs.length !== pts.length) return null;
  let best = 0, i1 = 1, i2 = 2;
  for (let a = 1; a < uvs.length - 1; a++) {
    for (let b = a + 1; b < uvs.length; b++) {
      const ar = Math.abs(
        (uvs[a].u - uvs[0].u) * (uvs[b].v - uvs[0].v) - (uvs[b].u - uvs[0].u) * (uvs[a].v - uvs[0].v)
      );
      if (ar > best) { best = ar; i1 = a; i2 = b; }
    }
  }
  return best > 1e-9 ? [0, i1, i2] : null;
}

/** How far (UV units) a point lies outside a face polygon; 0 when inside. */
function hfUvDistance(uv, uvs) {
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = uvs.length - 1; i < uvs.length; j = i++) {
    const a = uvs[j], b = uvs[i];
    if (((b.v > uv.v) !== (a.v > uv.v)) && (uv.u < ((a.u - b.u) * (uv.v - b.v)) / (a.v - b.v + 1e-15) + b.u)) {
      inside = !inside;
    }
    const ex = b.u - a.u, ey = b.v - a.v;
    const L2 = ex * ex + ey * ey;
    const t = L2 > 1e-14 ? Math.max(0, Math.min(1, ((uv.u - a.u) * ex + (uv.v - a.v) * ey) / L2)) : 0;
    best = Math.min(best, Math.hypot(uv.u - (a.u + ex * t), uv.v - (a.v + ey * t)));
  }
  return inside ? 0 : best;
}

/** 3D position of the sheet spot `uv` in the given faces, or null if it was cut away. */
export function materialPointAt(faces, uv, tol = 0.02) {
  if (!Array.isArray(faces) || !uv) return null;
  let best = null, bestD = tol;
  for (const f of faces) {
    if (!f?.uvs || f.uvs.length < 3) continue;
    const d = hfUvDistance(uv, f.uvs);
    if (d < bestD || (d === 0 && !best)) {
      best = f;
      bestD = d;
      if (d === 0) break;
    }
  }
  if (!best) return null;
  const tri = hfFaceTriangle(best);
  if (!tri) return null;
  const [A, B, C] = tri.map(i => best.uvs[i]);
  const [P, Q, R] = tri.map(i => best.pts[i]);
  const det = (B.u - A.u) * (C.v - A.v) - (C.u - A.u) * (B.v - A.v);
  const s = ((uv.u - A.u) * (C.v - A.v) - (C.u - A.u) * (uv.v - A.v)) / det;
  const t = ((B.u - A.u) * (uv.v - A.v) - (uv.u - A.u) * (B.v - A.v)) / det;
  return v3(
    P.x + (Q.x - P.x) * s + (R.x - P.x) * t,
    P.y + (Q.y - P.y) * s + (R.y - P.y) * t,
    (P.z || 0) + ((Q.z || 0) - (P.z || 0)) * s + ((R.z || 0) - (P.z || 0)) * t
  );
}

/**
 * Paper on its way from one shape to another: the faces `to`, with every corner `k` (0..1) of the way there from
 * where that spot of the sheet lay in the faces `from`.
 */
export function shapeBetween(from, to, k) {
  const tol = 1e-3, boxes = from.map(({ uvs }) => uvs.reduce((b, { u, v }) => [Math.min(b[0], u), Math.max(b[1], u), Math.min(b[2], v), Math.max(b[3], v)], [Infinity, -Infinity, Infinity, -Infinity]));
  const lay = (uv) => materialPointAt(from.filter((_, i) => {
    const [u0, u1, v0, v1] = boxes[i];
    return uv.u > u0 - tol && uv.u < u1 + tol && uv.v > v0 - tol && uv.v < v1 + tol;
  }), uv, tol);
  return to.map(f => ({ ...f, pts: f.pts.map((p, i) => {
    const was = lay(f.uvs[i]);
    return was ? add(was, scale(sub(p, was), k)) : p;
  }) }));
}

/** Which spot of the sheet is at 3D point `p`, were it one with this face for ever on? */
function hfUVInPlane(face, p) {
  const tri = face ? hfFaceTriangle(face) : null;
  if (!tri || !p) return null;
  const [A, B, C] = tri.map(i => face.pts[i]);
  const [ua, ub, uc] = tri.map(i => face.uvs[i]);
  const ab = [B.x - A.x, B.y - A.y, (B.z || 0) - (A.z || 0)];
  const ac = [C.x - A.x, C.y - A.y, (C.z || 0) - (A.z || 0)];
  const ap = [p.x - A.x, p.y - A.y, (p.z || 0) - (A.z || 0)];
  const d3 = (m, n) => m[0] * n[0] + m[1] * n[1] + m[2] * n[2];
  const bb = d3(ab, ab), cc = d3(ac, ac), bc = d3(ab, ac);
  const det = bb * cc - bc * bc;
  if (Math.abs(det) < 1e-12) return null;
  const pb = d3(ap, ab), pc = d3(ap, ac);
  const s = (pb * cc - pc * bc) / det;
  const t = (pc * bb - pb * bc) / det;
  return { u: ua.u + (ub.u - ua.u) * s + (uc.u - ua.u) * t, v: ua.v + (ub.v - ua.v) * s + (uc.v - ua.v) * t };
}

/** Inverse of materialPointAt: which spot of the sheet is at 3D point `p` on `face`? */
export function materialUVOnFace(face, p) {
  const q = hfUVInPlane(face, p), clamp01 = (x) => Math.max(0, Math.min(1, x));
  return q && { u: clamp01(q.u), v: clamp01(q.v) };
}

/**
 * The spot on the other half of a symmetric model that answers to `uv` on this one: on the sheet that is the mirror
 * image of the one `uv` lies on, or else as many sheets down, counted from above (or from `below`). Null if there is none.
 */
export function mirroredSpot(faces, [u, v], axisX, below = false) {
  const own = findHeldFace(faces, [u, v]), P = own < 0 ? null : materialPointAt([faces[own]], { u, v });
  if (!P) return null;
  const across = (p) => v3(2 * axisX - p.x, p.y, p.z), Q = across(P);
  const holds = ({ pts }, p) => hfUvDistance({ u: p.x, v: p.y }, pts.map(q => ({ u: q.x, v: q.y }))) < 2e-3;
  const under = (p) => faces.map((_, i) => i).filter(i => holds(faces[i], p)).sort((a, b) => (faces[b].layer - faces[a].layer) * (below ? -1 : 1));
  const there = under(Q), nth = under(P).indexOf(own), size = polyArea3D(faces[own].pts), middle = across(polyCentroid(faces[own].pts));
  const twins = there.filter((i) => {
    const c = polyCentroid(faces[i].pts);
    return Math.hypot(c.x - middle.x, c.y - middle.y) < 0.02 && Math.abs(polyArea3D(faces[i].pts) - size) < size * 0.04;
  });
  const at = twins.sort((a, b) => Math.abs(there.indexOf(a) - nth) - Math.abs(there.indexOf(b) - nth))[0] ?? there[nth];
  const spot = at === undefined ? null : materialUVOnFace(faces[at], Q);
  return spot && [spot.u, spot.v];
}

/**
 * Trajectory of one sheet spot over t = 0..1 of any animation (planar, kinematic or
 * hinge). Returns { samples: [{ t, p }], travel } where travel is the largest 3D
 * displacement from the start, or null if the spot cannot be followed.
 */
export function sampleMaterialPath(facesAt, uv, count = 24) {
  const samples = [];
  let travel = 0;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = materialPointAt(facesAt(t), uv);
    if (!p) return null;
    samples.push({ t, p });
    travel = Math.max(travel, Math.hypot(p.x - samples[0].p.x, p.y - samples[0].p.y, p.z - samples[0].p.z));
  }
  return { samples, travel };
}

/** Snapshots of the sheet through one step, shared by every spot we want to follow. */
export function sampleHandFrames(facesAt, count = 96) {
  return Array.from({ length: count + 1 }, (_, i) => facesAt(i / count));
}

/** Remember a spot by the face corners around it. */
function hfAnchorSpot(face, faceIdx, p) {
  const vert = face.pts.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y, (q.z || 0) - (p.z || 0)) < 1e-4);
  if (vert >= 0) return { faceIdx, tri: [vert, vert, vert], s: 0, t: 0 };
  let best = 0, tri = null;
  const [A] = face.pts;
  for (let a = 1; a < face.pts.length - 1; a++) {
    const ar = hfLen(cross(sub(face.pts[a], A), sub(face.pts[a + 1], A)));
    if (ar > best) { best = ar; tri = [0, a, a + 1]; }
  }
  if (!tri || best < 1e-9) return null;
  const ab = sub(face.pts[tri[1]], A), ac = sub(face.pts[tri[2]], A), ap = sub(v3(p.x, p.y, p.z || 0), A);
  const bb = dot(ab, ab), cc = dot(ac, ac), bc = dot(ab, ac), pb = dot(ap, ab), pc = dot(ap, ac);
  const det = bb * cc - bc * bc;
  if (Math.abs(det) < 1e-12) return null;
  return { faceIdx, tri, s: (pb * cc - pc * bc) / det, t: (pc * bb - pb * bc) / det };
}

function hfLen(a) {
  return Math.hypot(a.x, a.y, a.z);
}

function hfSpotFromAnchor(faces, an) {
  const f = faces[an.faceIdx];
  if (!f || an.tri.some(i => i >= f.pts.length)) return null;
  const [A, B, C] = an.tri.map(i => f.pts[i]);
  return v3(
    A.x + (B.x - A.x) * an.s + (C.x - A.x) * an.t,
    A.y + (B.y - A.y) * an.s + (C.y - A.y) * an.t,
    (A.z || 0) + ((B.z || 0) - (A.z || 0)) * an.s + ((C.z || 0) - (A.z || 0)) * an.t
  );
}

/** The face corner closest to p, if any lies within maxD. */
function hfNearestVertexAnchor(faces, p, maxD) {
  let best = null, bestD = maxD;
  faces.forEach((f, faceIdx) => f.pts.forEach((q, i) => {
    const d = Math.hypot(q.x - p.x, q.y - p.y, (q.z || 0) - (p.z || 0));
    if (d < bestD) { bestD = d; best = { faceIdx, tri: [i, i, i], s: 0, t: 0 }; }
  }));
  return best;
}

/**
 * Follow a spot of face `faceIdx` through the frames by the face corners around it. Used for
 * the hand-modelled 3D techniques, whose texture coordinates do not mark sheet positions.
 * Where the model re-cuts its faces the spot is picked up again at the place it had reached.
 */
export function trackSpotPath(frames, faceIdx, p) {
  if (!frames?.[0]?.[faceIdx]) return null;
  let anchor = hfAnchorSpot(frames[0][faceIdx], faceIdx, p);
  if (!anchor) return null;
  const n = frames.length - 1;
  const samples = [];
  let travel = 0;
  for (let i = 0; i <= n; i++) {
    let q = hfSpotFromAnchor(frames[i], anchor);
    const prev = samples.length ? samples[samples.length - 1].p : null;
    if (prev && (!q || hfLen(sub(q, prev)) > 0.7)) {
      const again = hfNearestVertexAnchor(frames[i], prev, 0.35);
      if (!again) break; // tucked away for good: the hand has carried it as far as it goes
      anchor = again;
      q = hfSpotFromAnchor(frames[i], anchor);
    }
    samples.push({ t: i / n, p: q });
    travel = Math.max(travel, hfLen(sub(q, samples[0].p)));
  }
  return samples.length > 2 ? { samples, travel } : null;
}

/**
 * The corner a hand should take hold of in this step: the suggested one if it really gets
 * carried along, otherwise the corner that travels furthest. Returns { p, path, edge } with the
 * outward part of its path, or null when nothing moves. `edge`: the middle of the edge that
 * goes along with it all the way, if it is not a single corner that is folded over.
 */
export function pickCarryCorner(frames, suggested, pathOf) {
  const seen = [];
  (frames?.[0] || []).forEach((f, faceIdx) => f.pts.forEach((p, i) => {
    const path = pathOf(f, faceIdx, i);
    if (!path) return;
    // Stacked sheets share corners: remember the sheet that moves
    const same = seen.find(s => hfLen(sub(s.p, p)) < 0.02);
    if (!same) seen.push({ p: v3(p.x, p.y, p.z || 0), path });
    else if (path.travel > same.path.travel) same.path = path;
  }));
  const most = Math.max(0, ...seen.map(s => s.path.travel));
  if (most < 0.12) return null;
  const near = suggested && seen.find(s => hfLen(sub(s.p, suggested)) < 0.03);
  const pick = near && near.path.travel > most * 0.55
    ? near
    // Ties go to the corner nearest the person sitting at the table
    : seen.reduce((m, s) => (s.path.travel - s.p.y * 0.02 > m.path.travel - m.p.y * 0.02 ? s : m));
  const path = outwardPath(pick.path), way = norm(sub(path.samples[path.samples.length - 1].p, pick.p)), isAt = (a, b) => hfLen(sub(v3(a.x, a.y, a.z || 0), b)) < 0.02;
  const row = seen.filter(s => s !== pick && s.path.travel > pick.path.travel * 0.97 && Math.abs(dot(norm(sub(s.p, pick.p)), way)) < 0.1);
  const isJoined = frames[0].some(({ pts }) => pts.some((a, i) => isAt(a, pick.p) && [1, pts.length - 1].some(n => row.some(s => isAt(pts[(i + n) % pts.length], s.p)))));
  return { p: pick.p, path, edge: isJoined ? scale([pick, ...row].reduce((sum, s) => add(sum, s.p), v3(0, 0)), 1 / (row.length + 1)) : null };
}

/**
 * What a hand does in such a step, to be put into words: the place on the paper of the corner or edge it takes
 * ({ x, y }: -1 left or below, 1 right or above, 0 in between), and which way that goes, as the sheet lies in the picture:
 * turned by `spin`. `side` -1: seen from behind.
 */
export function carryInWords(faces, carry, side = 1, spin = 0) {
  const lies = (q) => turnFlat(q, spin), all = faces.flatMap(f => f.pts.map(lies)), { samples } = carry.path, p = lies(carry.p), edge = carry.edge && lies(carry.edge);
  const end = lies(samples[samples.length - 1].p), mid = lies(samples[samples.length >> 1].p), way = sub(end, p), L = Math.hypot(way.x, way.y) || 1;
  const on = (q, c) => { const lo = Math.min(...all.map(a => a[c])), hi = Math.max(...all.map(a => a[c])); return ((q[c] - lo) / (hi - lo || 1)) * 2 - 1; };
  const sign = (v, least) => (Math.abs(v) > least ? Math.sign(v) : 0), at = edge || p;
  return {
    from: { x: sign(on(at, 'x'), 0.4) * side || 0, y: sign(on(at, 'y'), 0.4) },
    way: { x: sign(way.x / L, 0.38) * side || 0, y: sign(way.y / L, 0.38) },
    isEdge: !!edge,
    toMiddle: Math.hypot(on(end, 'x'), on(end, 'y')) < 0.15,
    isBack: (mid.z - p.z) * side < -0.05,
  };
}

/**
 * The part of a path the hand really carries: up to the point furthest from the start. Many
 * steps fold and open again; the way back is the paper's own business. Pauses, while other
 * parts of the model move, are skipped so the paper never seems stuck to the finger.
 */
export function outwardPath({ samples, travel }) {
  let far = 0;
  samples.forEach((s, i) => {
    if (hfLen(sub(s.p, samples[0].p)) > hfLen(sub(samples[far].p, samples[0].p)) + 1e-3) far = i;
  });
  const out = samples.slice(0, Math.max(2, far + 1));
  const moving = out.filter((s, i) => i === out.length - 1 || hfLen(sub(out[i + 1].p, s.p)) > 0.003);
  return { samples: moving.length > 1 ? moving : out, travel };
}

/** How much of the way (0..1, as the crow flies) the spot has been carried at time t. */
export function carriedFraction({ samples, travel }, t) {
  const at = samples.reduce((m, s) => (Math.abs(s.t - t) < Math.abs(m.t - t) ? s : m));
  return travel > 1e-6 ? Math.min(1, hfLen(sub(at.p, samples[0].p)) / travel) : 0;
}

export function projectHandPath(path, cam, w, h) {
  return path.samples.map(({ t, p }) => {
    const s = projectPoint(worldToCamera(p, cam), w, h);
    return { t, x: s.x, y: s.y };
  });
}

/**
 * Position along a projected path closest to the finger. The search stays within
 * `window` of the previous position so a path that doubles back (fold & unfold)
 * never teleports, and going forward wins ties.
 */
export function closestOnHandPath(scr, x, y, prevT = 0, window = 0.3) {
  let best = { t: prevT, distPx: Infinity, score: Infinity };
  for (let i = 0; i + 1 < scr.length; i++) {
    const a = scr[i], b = scr[i + 1];
    if (b.t < prevT - window || a.t > prevT + window) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    const k = L2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L2)) : 0;
    const t = a.t + (b.t - a.t) * k;
    if (t < prevT - window || t > prevT + window) continue;
    const distPx = Math.hypot(x - (a.x + dx * k), y - (a.y + dy * k));
    const score = distPx + Math.abs(t - prevT) * 6;
    if (score < best.score) best = { t, distPx, score };
  }
  return best;
}

/**
 * Where the hand holds the swinging flap. A quick hand (or a slow screen) can cover most of
 * the arc between two samples, so when nothing nearby fits, the whole arc is searched.
 * `off` is how far the pull points away from the route, in degrees; `held` the spot on the arc.
 */
export function trackHandSwing(scr, x, y, startX, startY, prevT, homeT, reach) {
  let hit = closestOnHandPath(scr, x, y, prevT, 0.36);
  if (hit.distPx > reach) {
    const far = closestOnHandPath(scr, x, y, prevT, 1);
    // (across the table it stays well below the arc all the way)
    if (far.distPx < hit.distPx * 0.7 && (far.distPx < Math.min(reach, hit.distPx * 0.5) || swingRouteGap(scr, x, y) < reach)) hit = far;
  }
  const at = (t) => {
    const f = Math.max(0, Math.min(1, t)) * (scr.length - 1), i = Math.min(scr.length - 2, Math.floor(f));
    return { x: scr[i].x + (scr[i + 1].x - scr[i].x) * (f - i), y: scr[i].y + (scr[i + 1].y - scr[i].y) * (f - i) };
  };
  const home = at(homeT), held = at(hit.t);
  let off = 180;
  const aims = [scr[0], scr[scr.length - 1]];
  // Well along the arc, the arc itself is the direction to compare with
  if (hit.distPx < reach) aims.push(held);
  for (const aim of aims) {
    const ex = aim.x - home.x, ey = aim.y - home.y;
    if (Math.hypot(ex, ey) > 18) off = Math.min(off, handAngleBetween(x - startX, y - startY, ex, ey));
  }
  return { t: hit.t, distPx: hit.distPx, off, held };
}

/**
 * How far round is a flap that swings half a turn (1 shut, 0 open), its tip pulled along by a
 * finger at (x, y)? A finger that goes along with the tip through the air has it right there
 * (`arcT`, see trackHandSwing). Mostly it goes straight across the table: then midway the tip is
 * held above that place. Near both ends the tip goes almost straight up, and following it there
 * makes the flap lag behind or jump, so the flap rises with the first bit of the pull and comes
 * down with the last. A flap that stood already (`homeT`) was taken up in the air: see swingInTheAir.
 */
export function swingUnderHand(scr, x, y, arcT, homeT = 1) {
  if (homeT > 0.07 && homeT < 0.93) return swingInTheAir(scr, x, y, arcT, homeT);
  const shut = scr[scr.length - 1], open = scr[0];
  const dx = open.x - shut.x, dy = open.y - shut.y, L = Math.hypot(dx, dy);
  if (L < 30) return arcT;
  const ease = hfEase;
  // (a flap brought all but home lies open)
  const part = (p) => ((p.x - shut.x) * dx + (p.y - shut.y) * dy) / L / (L - Math.min(18, L * 0.1));
  const gone = Math.max(0, Math.min(1, part({ x, y })));
  const ends = Math.acos(2 * gone - 1) / Math.PI;
  let above = open.t;
  for (let i = scr.length - 2, was = part(shut); i >= 0; i--) {
    const now = part(scr[i]);
    if (now >= gone) {
      above = scr[i + 1].t + (scr[i].t - scr[i + 1].t) * Math.max(0, (gone - was) / (now - was || 1));
      break;
    }
    was = now;
  }
  const midway = ease(gone / 0.35) * ease((1 - gone) / 0.35);
  const onTable = Math.abs((x - shut.x) * dy - (y - shut.y) * dx) / L;
  const inAir = closestOnHandPath(scr, x, y, arcT, 1).distPx;
  const flies = ease((1.6 * (onTable - inAir)) / (onTable + inAir + 10));
  return arcT * flies + (above * midway + ends * (1 - midway)) * (1 - flies);
}

/**
 * The same for a flap that stood at `homeT` when it was taken. While the finger keeps to the way its
 * tip can go, the tip is right there. Where the finger cuts across, the flap points at it, and brought
 * to the spot where it lies open or shut it does lie there.
 */
function swingInTheAir(scr, x, y, arcT, homeT) {
  const n = scr.length - 1, open = scr[0], shut = scr[n], home = scr[Math.round(homeT * n)];
  const foot = { x: (open.x + shut.x) / 2, y: (open.y + shut.y) / 2 }, px = x - foot.x, py = y - foot.y;
  const R2 = Math.max(...[open, scr[n >> 1]].map(p => (p.x - foot.x) ** 2 + (p.y - foot.y) ** 2)), soft = 0.12 * R2;
  const miss = scr.map((p) => {
    const ex = p.x - foot.x, ey = p.y - foot.y, k = Math.max(0, (px * ex + py * ey + soft) / (ex * ex + ey * ey + soft));
    return (px - k * ex) ** 2 + (py - k * ey) ** 2 + soft * (k - 1) ** 2 + 0.02 * R2 * Math.abs(p.t - arcT);
  });
  const i = miss.indexOf(Math.min(...miss)), bow = i > 0 && i < n ? miss[i - 1] + miss[i + 1] - 2 * miss[i] : 0;
  const points = scr[i].t + (bow > 1e-9 ? Math.max(-0.5, Math.min(0.5, (miss[i - 1] - miss[i + 1]) / (2 * bow))) / n : 0);
  const off = closestOnHandPath(scr, x, y, arcT, 0.02).distPx;
  let t = arcT + (points - arcT) * hfEase((off - 10) / 35);
  for (const [end, p] of [[0, open], [1, shut]]) {
    const way = Math.hypot(p.x - home.x, p.y - home.y);
    // (on the way to the other end the hand may pass by this one)
    if (way < 24 || (off < 20 && (arcT - homeT) * (end - homeT) < 0 && Math.abs(arcT - homeT) > 0.02)) continue;
    t += (end - t) * (1 - hfEase((Math.hypot(x - p.x, y - p.y) - 4) / Math.min(14, way * 0.4)));
  }
  return t;
}

/**
 * A hand that comes to rest where a standing flap would lie open or shut, or hardly beside it, means to
 * lay it down there, even if on the screen the flap just passes that place up in the air: returns that
 * end (0 or 1), or null.
 */
export function endUnderHand(scr, x, y, arcT, homeT, nearPx) {
  const n = scr.length - 1, home = scr[Math.round(homeT * n)];
  const off = (p) => Math.hypot(x - p.x, y - p.y), limit = (p) => Math.min(nearPx, Math.hypot(p.x - home.x, p.y - home.y) * 0.4);
  const [end] = [0, 1].filter(t => Math.abs(arcT - t) > 0.02 && off(scr[t * n]) < limit(scr[t * n])).sort((a, b) => off(scr[a * n]) - off(scr[b * n]));
  return end ?? null;
}

/** The spot of the crease a flap turns about: the middle of the arc its tip describes. */
export function hingeOfArc(a, b, c) {
  const u = sub(b, a), v = sub(c, a), n = cross(u, v), N = 2 * dot(n, n);
  if (N < 1e-12) return scale(add(a, c), 0.5);
  return add(a, scale(add(scale(cross(n, u), dot(v, v)), scale(cross(v, n), dot(u, u))), 1 / N));
}

/**
 * How far (px) the finger is off the way a flap can swing. The hand may follow the arc in the
 * air or the straight line on the table below it: anywhere between the two counts as 0.
 */
export function swingRouteGap(scr, x, y) {
  return nearestOnSwingRoute(scr, x, y).gap;
}

function nearestOnSwingRoute(scr, x, y) {
  let inside = false, best = { gap: Infinity };
  for (let i = 0, j = scr.length - 1; i < scr.length; j = i++) {
    const a = scr[j], b = scr[i];
    if (((a.y > y) !== (b.y > y)) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const k = L2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L2)) : 0, qx = a.x + dx * k, qy = a.y + dy * k;
    const gap = Math.hypot(x - qx, y - qy);
    if (gap < best.gap) best = { gap, x: qx, y: qy };
  }
  return inside ? { gap: 0, x, y } : best;
}

/**
 * Held by an edge the paper may drift along under the hand. Where would the hand be on the way of
 * the flap if it had not? `u`: which way that edge runs on the screen, `most`: how far it may drift (px).
 */
export function withoutDrift(scr, x, y, u, most) {
  const q = nearestOnSwingRoute(scr, x, y), d = Math.max(-most, Math.min(most, (x - q.x) * u.x + (y - q.y) * u.y));
  return { x: x - d * u.x, y: y - d * u.y };
}

/**
 * The finger mostly comes down a little `beside` the corner it takes and stays on that very spot of the
 * paper. It has gone `way`; how far has the corner gone then, whose flap swings over by `over` (all px on
 * the screen)? Paper closer to the crease does not go as far. Null right at the crease, where hardly
 * anything moves.
 */
export function wayOfCorner(beside, way, over) {
  const L = Math.hypot(over.x, over.y);
  if (L < 1) return way;
  const n = { x: over.x / L, y: over.y / L }, ahead = beside.x * n.x + beside.y * n.y, own = L - 2 * ahead;
  if (own < 24) return null;
  const gone = Math.max(0, Math.min(1, (way.x * n.x + way.y * n.y) / own));
  return { x: way.x + 2 * ahead * gone * n.x, y: way.y + 2 * ahead * gone * n.y };
}

/** Pulling a flap within this many degrees of the way it opens means opening it. */
const HAND_OPEN_CONE = 28;

/**
 * A pull that starts on a flap may open it again or carry the paper off to a new fold. The
 * direction tells: `opens` is the better reading right now, `sure` says the hand has gone far
 * enough to believe it. A short pull says little about its direction, so close to the limit
 * the question stays open for longer. `home` is where the flap lies on screen, `ends` where its
 * crease can lay it. `folds`: the way it is most likely folded, if it is not to open. Unless the two
 * are much alike, the nearer one counts.
 */
export function readFlapPull({ home, ends, startX, startY, x, y, was = false, folds = null }) {
  const dx = x - startX, dy = y - startY;
  const pulled = Math.hypot(dx, dy);
  let off = 180, cone = HAND_OPEN_CONE;
  for (const e of ends) {
    if (Math.hypot(e.x - home.x, e.y - home.y) <= 18) continue;
    off = Math.min(off, handAngleBetween(dx, dy, e.x - home.x, e.y - home.y));
    const apart = folds ? handAngleBetween(folds.x, folds.y, e.x - home.x, e.y - home.y) : 0;
    if (apart > 36) cone = Math.min(cone, apart / 2);
  }
  const doubt = Math.max(4, Math.min(16, 560 / Math.max(1, pulled)));
  const isClearOf = (limit) => pulled >= 110 || (pulled >= 40 && Math.abs(off - limit) > doubt);
  return { off, opens: off < cone + (was ? 5 : 0), sure: isClearOf(cone), isClearOf };
}

/**
 * A fold just made is still soft. Within this many px its flap only shifts, crease and all; pulled
 * back further it opens. `way`: how far on screen it is to where the flap would lie open. `isLoose`: laid
 * down where it lines up with nothing it is still looking for its place, until the hand comes near its old crease.
 */
export function slideReach(way, isLoose = false) {
  return isLoose ? way * 0.42 : Math.min(36, way * 0.3);
}

/**
 * On its way back to where it took the flap it has opened the hand folds that flap again, rather than opening
 * the one under it: so it is as far as that place, and `room` px beyond, unless it goes far aside. All in px.
 */
export function headsHome(from, home, at, room) {
  const way = { x: home.x - from.x, y: home.y - from.y }, L = Math.hypot(way.x, way.y) || 1, gone = { x: at.x - from.x, y: at.y - from.y };
  const along = (gone.x * way.x + gone.y * way.y) / L;
  return along > 0 && along < L + room && Math.abs(gone.x * way.y - gone.y * way.x) / L < Math.max(room, along * 0.4);
}

export const HAND_OPEN_REST_MS = 150;

/**
 * Opening a flap and folding it somewhere else is one movement for a real hand. Watches a flap
 * that is being swung (`scr`: its way on screen, the open end first; `deg`: 0 lies open) and
 * tells when the hand is done with the old crease:
 * 'open' - it lies open and the hand rested there (`track.rested`), pulled past it or left it to
 *          the side: the corner is held anew where it lies now;
 * 'away' - halfway the hand clearly went somewhere the old crease cannot take the paper;
 * 'aside' - it never led the flap far along its way (only asked with `from`, where the pull
 *          began), and pulling straight to where it is now would not have opened anything:
 *          nothing was meant to open, the paper is folded as it lies;
 * ''     - still swinging. `track` is kept by the caller for the length of one swing.
 * While the view itself moves (`drift`) the paper slides away under a hand that means nothing by
 * it: what the way alone has moved does not count, then or later, and nothing lies open yet.
 */
export function trackFlapOpening(track, { scr, x, y, deg, now, reach, drift = false, from = null, width = 0 }) {
  const route = swingRouteGap(scr, x, y);
  if (drift) track.slack = track.scr?.length === scr.length ? Math.max(0, (track.slack || 0) + route - swingRouteGap(track.scr, x, y)) : route;
  track.scr = scr;
  track.slack = Math.min(track.slack || 0, route);
  const gap = route - track.slack;
  const open = scr[0], shut = scr[scr.length - 1], askew = from ? handAngleBetween(x - from.x, y - from.y, open.x - shut.x, open.y - shut.y) : 180;
  // A small flap leaves the hand less room before it is clearly somewhere else
  reach = Math.min(reach, Math.max(14, (width || Math.hypot(shut.x - open.x, shut.y - open.y)) * 0.15));
  const d = Math.hypot(x - open.x, y - open.y);
  if (from) {
    const cx = open.x - shut.x, cy = open.y - shut.y;
    track.way = Math.max(track.way || 0, ((x - from.x) * cx + (y - from.y) * cy) / (cx * cx + cy * cy || 1));
    if (gap < reach * 0.5) track.led = Math.max(track.led || 0, track.way);
    // (a finger that has left the flap far behind means it, even if it does not go that much aside)
    const limit = gap > reach * 2.2 ? HAND_OPEN_CONE - 8 : HAND_OPEN_CONE + 5;
    if ((track.led || 0) < 0.4 && gap > reach * 0.6 && askew > limit) return 'aside';
  }
  if (drift) track.open = false;
  else if (deg <= 12) {
    // (a hand first seen well past that spot went there in one go)
    if (!track.open) Object.assign(track, { open: true, near: Math.min(d, reach * 2.5), restX: x, restY: y, restAt: now });
    if (Math.hypot(x - track.restX, y - track.restY) > 5) Object.assign(track, { restX: x, restY: y, restAt: now });
    track.near = Math.min(track.near, d);
    if ((track.rested = now - track.restAt >= HAND_OPEN_REST_MS)) return 'open';
  } else if (deg > 60) track.open = false; // swung well back up: it has to be opened again first
  if (track.open) {
    // Arriving a little beside the spot is not leaving it
    const limit = reach * (0.8 + 0.7 * Math.min(1, deg / 60));
    return gap > limit && d > track.near + reach * 0.8 ? 'open' : '';
  }
  // (a hand that has been off the way from early on shows a little later what it is after; a flap
  // that is all but open already has nowhere else to go, the view only has to come to rest)
  // (nor has the hand left a small flap that it still pulls roughly the way it opens)
  return gap > reach * 1.5 && (gap > 40 || askew > HAND_OPEN_CONE + 4) && !(drift && deg <= 12) && !(from && (track.led || 0) < 0.4 && track.way < 0.8) ? 'away' : '';
}

// ---------------------------------------------------------------------------
// Pulling a flap back opens it, or folds its end back upon it: where the hand rests tells
// ---------------------------------------------------------------------------

/**
 * Resting this long where the end of the flap lines up the hand means to fold it there. Straight on the way the
 * flap opens it may still go on: there it has to stay for longer. To let go it is enough to come to a stop first.
 */
export const HAND_BACK_REST_MS = 100;
export const HAND_BACK_STAY_MS = 220;
export const HAND_BACK_STOP_MS = 40;
/** So much later the end need not lie there quite as closely, */
export const HAND_BACK_SURE_MS = 80;
/** and only a hand that stays on and on wants the flap to stand: one that takes aim may well need a second or more. */
export const HAND_BACK_STAND_MS = 2200;

/** A flap held still on its crease stays up there after this long. */
export const HAND_STAND_MS = 320;

const HF_TRAIL_MS = 1200;

/**
 * Since when has the hand been still, and where? It never is, quite: `slack` px do not count. If it goes further
 * than that, it may still have been resting since a little later, when it had slowed down or drifted on.
 */
export function trackStillness(still, x, y, now, slack = 4) {
  const trail = still?.trail || [], on = { x, y, at: now };
  const isNear = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) <= slack;
  trail.push(on);
  if (now - trail[0].at > HF_TRAIL_MS) trail.shift();
  if (still && isNear(still, on)) return still;
  const first = trail.findIndex((p, i) => !trail.some((q, k) => k > i && !isNear(p, q)));
  return { ...trail[first], asked: still?.asked || null, trail: trail.slice(first) };
}

/**
 * Is it time to see what the flap lines up with where the hand is still? That takes a while, so not all the time:
 * once it has rested there, again when it has moved on a little, once more when it means to stay, and when it
 * lets go. `aside`: it is off the way the flap opens; `isPast`: past its old crease, where hardly any end is folded
 * back but many a flap falls open. Returns how close it has to be (1: about a fingertip), or 0.
 * The caller notes what it `asked`: { x, y, now, near }.
 */
export function asksWhereStill(still, x, y, now, { aside = false, letGo = false, isPast = true } = {}) {
  if (!still) return 0;
  const least = letGo ? HAND_BACK_STOP_MS : aside ? HAND_BACK_REST_MS : HAND_BACK_STAY_MS, isHalfway = letGo && !aside;
  const { asked } = still, rested = now - still.at - least, near = rested >= (isHalfway && isPast ? HAND_BACK_STAY_MS : HAND_BACK_SURE_MS) ? 1 : isHalfway ? 0.7 : 0.5;
  const isNew = !asked || (Math.hypot(x - asked.x, y - asked.y) > 1.5 && now - asked.now >= HAND_BACK_REST_MS);
  return rested >= 0 && (letGo || isNew || asked.near < near) ? near : 0;
}

/** The hand has rested for this long: so it is where it wants to be. */
export const HAND_AGAIN_MS = 250;

/**
 * Second thoughts: the paper has clicked into a place, the hand has rested there, went off a little way and rests again.
 * So that is not the place it wants, but one beside it, as for a narrow hem or a gap. `rest`: how close to that place it was
 * at rest before (px), if it was; `off`: how far off it is now; `rested`: for how long it rests now (ms); `least`: a way that
 * is meant (px). Returns the new `rest`, and how `near` the hand has to come for the paper to click in there again: 0 if
 * there is nothing against that place.
 */
export function thinkAgain(rest, off, rested, least = 8) {
  if (rested < HAND_AGAIN_MS) return { rest, near: 0 };
  return rest >= 0 && off - rest > least ? { rest, near: (off - rest) * 0.6 } : { rest: Math.min(rest ?? off, off), near: 0 };
}

/** At what angle (180 shut, 0 open) does a flap that turns about `foot`, and shut lies at `shut`, hold its end above `at`? */
export function standsAbove(foot, shut, at) {
  const way = sub(shut, foot), k = dot(sub(at, foot), way) / dot(way, way);
  return 180 - (Math.acos(Math.max(-1, Math.min(1, k))) * 180) / Math.PI;
}

/** Do two sets of faces show the same folded paper: every spot in the same place, stacked alike? */
export function liesAlike(a, b, tol = 0.012) {
  if (!a?.length || !b?.length) return false;
  const spots = [...a, ...b].map((f) => {
    const m = { u: 0, v: 0 };
    f.uvs.forEach(q => { m.u += q.u / f.uvs.length; m.v += q.v / f.uvs.length; });
    return m;
  });
  const on = (faces, uv) => {
    const f = faces.find(g => hfUvDistance(uv, g.uvs) < 1e-9); // (a spot on a crease belongs to both sides)
    return f && { p: materialPointAt([f], uv), layer: f.layer || 0, up: f.up || v3(0, 0, 1), pts: f.pts };
  };
  const seen = [];
  for (const uv of spots) {
    const p = on(a, uv), q = on(b, uv);
    if (!p || !q || !p.p || !q.p) return false;
    if (Math.hypot(p.p.x - q.p.x, p.p.y - q.p.y, p.p.z - q.p.z) > tol) return false;
    seen.push([p, q, dot(p.up, q.up) < 0 ? -1 : 1]);
  }
  // Only sheets lying on one another have an order
  const above = (p, q) => p.layer - (dot(p.up, q.up) < 0 ? -q.layer : q.layer);
  return seen.every(([p, q, way], i) => {
    for (let j = i + 1; j < seen.length; j++) {
      const [r, t] = seen[j], d1 = above(p, r), d2 = way * above(q, t);
      if (Math.abs(d1) > 0.05 && Math.abs(d2) > 0.05 && d1 * d2 < 0 && sheetsOverlap(p.pts, r.pts) && sheetsOverlap(q.pts, t.pts)) return false;
    }
    return true;
  });
}

/** How far a projected path bows away from the straight line between its ends (px). */
export function handPathSag(scr) {
  if (!scr || scr.length < 3) return 0;
  const a = scr[0], b = scr[scr.length - 1];
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 1) return Math.max(...scr.map(s => Math.hypot(s.x - a.x, s.y - a.y)));
  return Math.max(...scr.map(s => Math.abs((s.x - a.x) * (b.y - a.y) - (s.y - a.y) * (b.x - a.x)) / L));
}

// ---------------------------------------------------------------------------
// 1. Pinching an edge
// ---------------------------------------------------------------------------

/**
 * Nearest graspable paper edge (raw border or folded ridge) to the finger.
 * `isHidden(px, py, layerKey, marginPx)` lets the caller reject edges covered by other layers;
 * the margin says how far inside a cover a spot has to be to count as covered. With a fifth argument
 * true only the flat of the sheets covers, not the round back a fresh fold has at its ridge.
 */
export function findPaperEdgeGrab(paperItems, sx, sy, radiusPx, cam, isHidden = null) {
  if (!Array.isArray(paperItems)) return null;
  let best = null;
  const isOn = ({ scrPts }, x, y) => scrPts.reduce((odd, a, i, pts) => {
    const b = pts[(i + 1) % pts.length];
    return (a.y > y) !== (b.y > y) && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y) ? !odd : odd;
  }, false);
  const isUnder = ({ item }) => isOn(item, sx, sy);
  // A sheet that lies all under others and only just reaches their edge does not show there: look right beside the
  // spot. (Under paper folded over it this edge is the rim of both, with nothing but its own round back beyond it.)
  const showsBeside = (it, a, ux, uy, at, L) => {
    const inward = it.scrPts.reduce((sum, p) => sum + (p.y - a.y) * ux - (p.x - a.x) * uy, 0) > 0 ? 3 : -3;
    const beside = (d) => [-4, 4].map(k => Math.max(2, Math.min(L - 2, at + k))).map(s => ({ x: a.x + ux * s - uy * d, y: a.y + uy * s + ux * d }));
    const inside = beside(inward).filter(q => isOn(it, q.x, q.y));
    return !inside.length || inside.some(q => !isHidden(q.x, q.y, it.layerKey, 0)) || beside(-inward).some(q => !isHidden(q.x, q.y, it.layerKey, 0, true));
  };
  for (let i = paperItems.length - 1; i >= 0; i--) {
    const it = paperItems[i];
    if (it.isSpine || !it.origFace || it.isBendStrip) continue;
    if (sx < it.minX - radiusPx || sx > it.maxX + radiusPx || sy < it.minY - radiusPx || sy > it.maxY + radiusPx) continue;
    const scr = it.scrPts;
    const kinds = it.edgeKinds || [];
    for (let e = 0; e < scr.length; e++) {
      if ((kinds[e] !== 'border' && kinds[e] !== 'fold') || it.flatEdges?.[e]) continue;
      const j = (e + 1) % scr.length;
      const a = scr[e], b = scr[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const L2 = dx * dx + dy * dy;
      if (L2 < 64) continue;
      let k = Math.max(0, Math.min(1, ((sx - a.x) * dx + (sy - a.y) * dy) / L2));
      const L = Math.sqrt(L2);
      const A = it.origFace.pts[e], B = it.origFace.pts[j];
      // Along an edge running away from the eye, equal screen steps are not equal paper steps
      const za = worldToCamera(v3(A.x, A.y, A.z || 0), cam).z, zb = worldToCamera(v3(B.x, B.y, B.z || 0), cam).z;
      const paperK = () => (k * za) / (zb * (1 - k) + k * za);
      // Pinching near the middle of an edge means the middle: both halves then match up
      const midK = zb / (za + zb);
      if (Math.abs(k - midK) * L < Math.min(12, L * 0.12)) k = midK;
      const px = a.x + dx * k, py = a.y + dy * k;
      const distPx = Math.hypot(sx - px, sy - py);
      if (distPx > radiusPx) continue;
      // Nearest edge wins; for coincident edges in a stack the front-most sheet wins, and where two
      // flaps meet edge to edge the one under the finger
      const meets = best && Math.abs(distPx - best.distPx) <= 0.75 && best.item !== it && !isUnder(best) && isUnder({ item: it });
      if (best && !meets && distPx > best.distPx - 0.75) continue;
      if (isHidden && (isHidden(px, py, it.layerKey) || !showsBeside(it, a, dx / L, dy / L, k * L, L))) continue;
      const s = paperK();
      best = {
        item: it,
        distPx,
        kind: kinds[e],
        face: it.origFace,
        layer: it.origFace.layer ?? 0,
        a: v3(A.x, A.y, A.z || 0),
        b: v3(B.x, B.y, B.z || 0),
        pt: v3(A.x + (B.x - A.x) * s, A.y + (B.y - A.y) * s, (A.z || 0) + ((B.z || 0) - (A.z || 0)) * s),
        scr: { x: px, y: py },
        scrDir: { x: dx / L, y: dy / L },
      };
    }
  }
  if (best) delete best.item;
  return best;
}

/**
 * A fresh fold still springs up a little, so the flap is drawn just off the place where it
 * belongs. Move a pinched edge to its pressed-flat position, and where two sheets meet there
 * take the upper one, as fingers would. `shown` is the same edge as currently drawn.
 */
export function restingEdgeGrab(grab, drawnFaces, restFaces, viewSign = 1) {
  const spot = (p) => {
    const uv = materialUVOnFace(grab.face, p);
    return uv && materialPointAt(restFaces, uv);
  };
  const P = spot(grab.pt), A = spot(grab.a), B = spot(grab.b);
  if (!P || !A || !B) return grab;
  const len = (m, n) => Math.hypot(n.x - m.x, n.y - m.y, (n.z || 0) - (m.z || 0));
  const AB = len(A, B);
  if (AB < 1e-6) return grab;
  // The flap on the other side of the edge, met there edge to edge, is not under the finger
  const { uvs } = grab.face, mid = materialPointAt(restFaces, uvs.reduce((m, q) => ({ u: m.u + q.u / uvs.length, v: m.v + q.v / uvs.length }), { u: 0, v: 0 }));
  const inward = (c) => {
    const k = ((c.x - A.x) * (B.x - A.x) + (c.y - A.y) * (B.y - A.y) + ((c.z || 0) - (A.z || 0)) * ((B.z || 0) - (A.z || 0))) / (AB * AB);
    return norm(v3(c.x - A.x - (B.x - A.x) * k, c.y - A.y - (B.y - A.y) * k, (c.z || 0) - (A.z || 0) - ((B.z || 0) - (A.z || 0)) * k));
  };
  const own = mid && inward(mid);
  let best = null;
  for (const f of restFaces) {
    if (!f?.uvs || f.uvs.length !== f.pts.length) continue;
    for (let i = 0; i < f.pts.length; i++) {
      const a = f.pts[i], b = f.pts[(i + 1) % f.pts.length];
      const L = len(a, b);
      if (L < 1e-6 || len(a, P) + len(P, b) - L > 1e-4) continue;
      const along = Math.abs(((b.x - a.x) * (B.x - A.x) + (b.y - a.y) * (B.y - A.y) + ((b.z || 0) - (a.z || 0)) * ((B.z || 0) - (A.z || 0))) / (L * AB));
      if (along < 0.9999 || (own && dot(inward(polyCentroid(f.pts)), own) < -0.5)) continue;
      if (!best || (f.layer || 0) * viewSign > (best.face.layer || 0) * viewSign) best = { face: f, a, b };
    }
  }
  if (!best) return grab;
  const drawn = (p) => {
    const uv = materialUVOnFace(best.face, p);
    return (uv && materialPointAt(drawnFaces, uv)) || p;
  };
  return {
    ...grab,
    face: best.face,
    layer: best.face.layer ?? 0,
    a: v3(best.a.x, best.a.y, best.a.z || 0),
    b: v3(best.b.x, best.b.y, best.b.z || 0),
    pt: P,
    shown: { a: drawn(best.a), b: drawn(best.b), pt: drawn(P), face: { pts: best.face.pts.map(drawn) } },
  };
}

// ---------------------------------------------------------------------------
// 2. Lining edges up
// ---------------------------------------------------------------------------

function hfPointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (((a.y > y) !== (b.y > y)) && (x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y + 1e-15) + a.x)) inside = !inside;
  }
  return inside;
}

/** For flat paper seen from one side (+1 front, -1 back): is a spot in some layer hidden under another sheet? */
export function coverTest(faces, viewSign) {
  const sheets = (faces || []).map(({ pts, layer }) => ({
    pts, layer: layer || 0,
    x0: Math.min(...pts.map(p => p.x)), x1: Math.max(...pts.map(p => p.x)),
    y0: Math.min(...pts.map(p => p.y)), y1: Math.max(...pts.map(p => p.y)),
  }));
  return (x, y, layer) => sheets.some(q => (q.layer - layer) * viewSign > 0.05
    && x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1 && hfPointInPoly(x, y, q.pts));
}

/** Is there something to see of this sheet right beside its corner (or edge) at `pt`, from where its paper lies towards `into`? */
export function showsBeside({ pts, layer }, pt, into, isCovered) {
  const L = Math.hypot(into.x, into.y) || 1, [x, y] = [into.x / L, into.y / L];
  return [-0.015, 0.015].map(d => [pt.x + x * 0.025 - y * d, pt.y + y * 0.025 + x * d])
    .some(([u, v]) => hfPointInPoly(u, v, pts) && !isCovered(u, v, layer || 0)); // (beside the paper there is nothing to see)
}

/** How far (deg) does paper lie around this corner of a flat model? */
export function paperAngleAt(faces, { x, y }, r = 0.02) {
  const n = 120, turn = (k) => ((k + 0.5) * 2 * Math.PI) / n;
  return Array.from({ length: n }, (_, k) => faces.some(({ pts }) => hfPointInPoly(x + r * Math.cos(turn(k)), y + r * Math.sin(turn(k)), pts))).filter(Boolean).length * (360 / n);
}

/** Does paper lie all around this spot, seen from above? Fingers get hold of a whole pile only at its rim. */
export function isWithinPile(faces, { x, y }, r = 0.06) {
  return Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8)
    .every(a => faces.some(({ pts }) => hfPointInPoly(x + r * Math.cos(a), y + r * Math.sin(a), pts)));
}

/** Does the paper go on behind this spot, seen the way (dx, dy) it is pulled? Nobody folds all of it over from there. */
export function goesOnBehind(faces, { x, y }, dx, dy, r = 0.06) {
  const back = Math.atan2(-dy, -dx);
  return [back, back - 0.26, back + 0.26].some(a => faces.some(({ pts }) => hfPointInPoly(x + r * Math.cos(a), y + r * Math.sin(a), pts)));
}

/**
 * Does the paper end at this spot of the edge ab, and does the `sheet` held there (some of its faces) end with it all the way
 * from one side to the other? The end of a strip does, the end of one of two doors does not.
 */
export function isWholeEnd(faces, sheet, { x, y }, { a, b }, { x: dx, y: dy }) {
  if (goesOnBehind(faces, { x, y }, dx, dy)) return false;
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
  const along = (p) => (p.x - x) * ux + (p.y - y) * uy, off = (p) => Math.abs((p.x - x) * uy - (p.y - y) * ux);
  const widthOf = (list) => {
    const rims = list.flatMap(({ pts }) => pts.map((p, i) => [p, pts[(i + 1) % pts.length]])).filter(q => q.every(p => off(p) < 0.02)).map(q => q.map(along).sort((s, t) => s - t));
    let from = 0, to = 0, had = -1;
    while (to - from > had) {
      had = to - from;
      for (const [s, t] of rims) if (s < to + 0.02 && t > from - 0.02) [from, to] = [Math.min(from, s), Math.max(to, t)];
    }
    return to - from;
  };
  return widthOf(sheet) > 0.85 * widthOf(faces);
}

/**
 * Unique straight lines (edges and old creases) lying flat on the table, collinear pieces merged.
 * With a `viewSign` (+1 from the front, -1 from the back) only those that show on that side:
 * nobody lines paper up with an edge hidden under other sheets.
 */
export function collectFlatPaperLines(faces, { limit = 64, viewSign = 0 } = {}) {
  const lines = [];
  const isCovered = viewSign ? coverTest(faces, viewSign) : null;
  for (const f of faces || []) {
    const n = f.pts.length;
    for (let i = 0; i < n; i++) {
      const a = f.pts[i], b = f.pts[(i + 1) % n];
      if (Math.abs(a.z || 0) > 0.02 || Math.abs(b.z || 0) > 0.02) continue;
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 0.06 || isMereSeam(f, i)) continue;
      if (isCovered && [0.12, 0.38, 0.62, 0.88].every((k) => {
        // Looked at a hair to either side, as sheets often end exactly on one another
        const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, ox = (-(b.y - a.y) / L) * 0.004, oy = ((b.x - a.x) / L) * 0.004;
        return isCovered(x + ox, y + oy, f.layer || 0) && isCovered(x - ox, y - oy, f.layer || 0);
      })) continue;
      const dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
      let host = null;
      for (const ln of lines) {
        if (Math.abs(ln.dx * dy - ln.dy * dx) > 0.004) continue;
        if (Math.abs((a.x - ln.x) * -ln.dy + (a.y - ln.y) * ln.dx) > 0.006) continue;
        const ta = (a.x - ln.x) * ln.dx + (a.y - ln.y) * ln.dy;
        const tb = (b.x - ln.x) * ln.dx + (b.y - ln.y) * ln.dy;
        if (Math.max(ta, tb) < ln.t0 - 0.01 || Math.min(ta, tb) > ln.t1 + 0.01) continue;
        ln.t0 = Math.min(ln.t0, ta, tb);
        ln.t1 = Math.max(ln.t1, ta, tb);
        host = ln;
        break;
      }
      if (!host) lines.push({ x: a.x, y: a.y, dx, dy, t0: 0, t1: L });
    }
  }
  lines.sort((p, q) => (q.t1 - q.t0) - (p.t1 - p.t0));
  return lines.slice(0, limit).map((ln) => {
    const a = v3(ln.x + ln.dx * ln.t0, ln.y + ln.dy * ln.t0, 0);
    const b = v3(ln.x + ln.dx * ln.t1, ln.y + ln.dy * ln.t1, 0);
    // Paper on both sides near the middle => an old crease (or a layer edge) to fold along
    const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
    const onPaper = (s) => (faces || []).some(f => hfPointInPoly(mx - ln.dy * s, my + ln.dx * s, f.pts));
    return { a, b, interior: onPaper(0.012) && onPaper(-0.012) };
  });
}

/**
 * Lines alongside a pinched edge where sheets end, on top of one that goes on or hidden behind it: `off`, how far away
 * they are, and `strips`, how many of them are folded to and fro between there and the edge, hanging on the sheet that
 * goes on (0: they begin there).
 */
function endsAlong(faces, edge) {
  const L = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y), ux = (edge.b.x - edge.a.x) / L, uy = (edge.b.y - edge.a.y) / L;
  return collectFlatPaperLines(faces).flatMap((T) => {
    const long = Math.hypot(T.b.x - T.a.x, T.b.y - T.a.y), off = ((T.a.x + T.b.x) / 2 - edge.a.x) * -uy + ((T.a.y + T.b.y) / 2 - edge.a.y) * ux, out = Math.sign(off) * 0.012;
    if (Math.abs(off) < 0.04 || long < L * 0.4 || Math.abs((T.b.x - T.a.x) * uy - (T.b.y - T.a.y) * ux) > 0.026 * long) return [];
    // What lies on the near side of it, and on the far side
    const sides = [0.2, 0.5, 0.8].map((k) => {
      const x = T.a.x + (T.b.x - T.a.x) * k, y = T.a.y + (T.b.y - T.a.y) * k;
      return [-out, out].map(d => faces.filter(f => hfPointInPoly(x - uy * d, y + ux * d, f.pts)));
    });
    const steps = sides.map(([near, far]) => (far.length ? Math.sign(near.length - far.length) : 0));
    if (!steps[0] || steps.some(q => q !== steps[0])) return [];
    const [near, far] = [0, 1].map(side => [...new Set(sides.flatMap(q => q[side]))].map(f => faces.indexOf(f)));
    const strips = steps[0] > 0 ? pleatsHangingOn(faces, [...new Set([...near, ...far])], far, v3(ux, uy, 0)) : 0;
    return steps[0] < 0 || strips ? [{ a: T.a, b: T.b, off, strips, sides }] : [];
  });
}

/**
 * Lines alongside a pinched edge where the `sheet` in the hand (a list of faces) runs on over the end of others hidden
 * behind it: that step is felt through the paper, and one folds along it. A 'pleat' has been folded under before, up to
 * there, and the next one becomes just as wide; otherwise the sheets behind begin there, to be wrapped ('wrap').
 */
export function endsBehind(faces, sheet, edge, viewSign) {
  const L = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y), ends = endsAlong(faces, edge).filter(({ sides }) => sides.every(q => q.every(list => list.some(f => sheet.includes(f)))));
  if (!ends.length) return [];
  const seen = collectFlatPaperLines(faces, { viewSign }).filter(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y) > L * 0.4);
  return ends.filter(T => !seen.some(o => isSameLine(o, T))).map(({ a, b, off, strips }) => ({ a, b, interior: true, off, strips, kind: strips ? 'pleat' : 'wrap' }));
}

/** Do two lines (nearly) lie on each other? */
const isSameLine = (o, T) => {
  const l = Math.hypot(T.b.x - T.a.x, T.b.y - T.a.y);
  return [o.a, o.b].every(p => Math.abs((p.x - T.a.x) * (T.b.y - T.a.y) - (p.y - T.a.y) * (T.b.x - T.a.x)) < 0.02 * l);
};

/** Tells whether a line is the end of a pleat that reaches up from one of these edges: to fold there makes the next one as wide. */
export function pleatEnds(faces, edges) {
  const ends = edges.flatMap(edge => endsAlong(faces, edge)).filter(T => T.strips);
  return (line) => ends.some(T => isSameLine(line, T));
}

/**
 * Has the paper been pleated along this edge? Then two strips or more hang there on the `sheet` in the hand, nothing
 * else ends there, and who folds the next strip has every layer of them between the fingers.
 */
export function isPleatedAlong(faces, sheet, edge, viewSign) {
  const width = Math.max(0, ...endsBehind(faces, sheet, edge, viewSign).filter(T => T.strips > 1).map(T => Math.abs(T.off)));
  if (!width) return false;
  const L = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y), offOf = (p) => ((p.x - edge.a.x) * (edge.a.y - edge.b.y) + (p.y - edge.a.y) * (edge.b.x - edge.a.x)) / L;
  const side = sheet.some(f => f.pts.some(p => offOf(p) > 0.02)) ? 1 : -1, reach = faces.filter(f => !sheet.includes(f)).map(f => f.pts.map(p => offOf(p) * side));
  const ending = reach.filter(list => Math.abs(Math.min(...list)) < 0.02);
  return ending.length > 1 && ending.every(list => Math.max(...list) < width + 0.02);
}

/** The middle line of the sheet running alongside a pinched edge (for gate folds judged by eye). */
export function middleLineAlong(edge, center, reach) {
  const L = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y) || 1;
  const dx = ((edge.b.x - edge.a.x) / L) * reach, dy = ((edge.b.y - edge.a.y) / L) * reach;
  return { a: v3(center.x - dx, center.y - dy, 0), b: v3(center.x + dx, center.y + dy, 0), interior: false, center: true };
}

/** The same a third of the way beyond the middle: the crease then cuts off a third of the sheet, as for a letter. */
export function thirdLineAlong(edge, center, reach) {
  const L = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y) || 1;
  const nx = -(edge.b.y - edge.a.y) / L, ny = (edge.b.x - edge.a.x) / L;
  const d = ((center.x - edge.a.x) * nx + (center.y - edge.a.y) * ny) / 3;
  return { ...middleLineAlong(edge, v3(center.x + nx * d, center.y + ny * d, 0), reach), center: false, kind: 'third' };
}

/** From the square corners next to S, the lines halving them: an edge laid there by eye makes a kite. */
export function cornerHalves(sheet, S, held) {
  const out = [];
  for (const e of held) {
    const V = Math.hypot(e.a.x - S.x, e.a.y - S.y) < 0.01 ? e.b : e.a;
    const r = Math.hypot(V.x - S.x, V.y - S.y);
    const [dx, dy] = [(S.x - V.x) / r, (S.y - V.y) / r];
    for (const o of edgesMeetingAt(sheet, V)) {
      const W = Math.hypot(o.a.x - V.x, o.a.y - V.y) < 0.01 ? o.b : o.a, q = Math.hypot(W.x - V.x, W.y - V.y);
      const [ox, oy] = [(W.x - V.x) / q, (W.y - V.y) / q];
      if (Math.abs(dx * ox + dy * oy) > 0.02) continue;
      const k = (r * 1.03) / Math.SQRT2;
      out.push({ a: v3(V.x, V.y, 0), b: v3(V.x + (dx + ox) * k, V.y + (dy + oy) * k, 0), interior: false, kind: 'half' });
    }
  }
  return out;
}

/** The edges of a sheet that meet in its corner S; creases lying flat inside the sheet are none. */
export function edgesMeetingAt(sheet, S) {
  const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.01;
  const all = (sheet || []).flatMap(f => f.pts.map((a, i) => ({ a, b: f.pts[(i + 1) % f.pts.length], f, i })))
    .filter(e => !isMereSeam(e.f, e.i) && (near(e.a, S) || near(e.b, S)));
  return all.filter(e => !all.some(o => o !== e && near(o.a, e.b) && near(o.b, e.a))).map(({ f, i }) => runOn(sheet, f, i));
}

/**
 * Two marks (corners, ends of creases) equally far from the corner S: folding along the line
 * through them is how the tip of a kite, a boat or a petal goes down. Scissors leave many corners
 * around notches and holes that say nothing: where there are `cuts`, the ends of creases and the
 * corners of the outline around all of the sheet count.
 */
export function marksAcross(sheet, S, cuts = []) {
  const marks = [], near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.01;
  const pairs = () => marks.flatMap((m, i) => marks.slice(i + 1).flatMap(o => (Math.abs(m.r - o.r) < 0.006
    && Math.hypot(m.p.x - o.p.x, m.p.y - o.p.y) > 0.15 ? [{ a: m.p, b: o.p }] : [])));
  if (cuts.length) {
    const spots = [], ways = sheet.flatMap(f => f.pts.map((a, i) => ({ f, i, a, b: f.pts[(i + 1) % f.pts.length] })).filter(e => !isMereSeam(e.f, e.i)));
    const isPaperRim = ({ f, i }) => { const p = f.uvs[i], q = f.uvs[(i + 1) % f.uvs.length]; return ['u', 'v'].some(k => [0, 1].some(at => Math.abs(p[k] - at) < 3.5e-3 && Math.abs(q[k] - at) < 3.5e-3)) || isOnCutUV(p, q, cuts); };
    const meets = (p, u) => ways.some(({ a, b }) => { if (!near(a, p) && !near(b, p)) return false; const w = norm(sub(b, a)); return Math.abs(u.x * w.y - u.y * w.x) > 0.05; });
    for (const e of ways) if (!isPaperRim(e)) for (const p of [e.a, e.b]) if (!spots.some(q => near(p, q)) && meets(p, norm(sub(e.b, e.a)))) spots.push(p);
    const hull = convexOutline(sheet.flatMap(f => f.pts), 1e-6);
    hull.forEach((p, i) => {
      const [u, w] = [sub(p, hull[(i + hull.length - 1) % hull.length]), sub(hull[(i + 1) % hull.length], p)].map(norm);
      if (dot(u, w) < 0.82 && !spots.some(q => near(p, q))) spots.push(p); // (a rim cut in a bow has no corners)
    });
    for (const p of spots) { const r = Math.hypot(p.x - S.x, p.y - S.y); if (r > 0.08) marks.push({ p, r }); }
    return pairs();
  }
  // (a mere seam of cut paper that ends at a rim makes no mark there: only where two lines to see meet at an angle there is one)
  const isMark = (p) => {
    const ways = sheet.flatMap(f => f.pts.flatMap((a, i) => { const b = f.pts[(i + 1) % f.pts.length]; return isMereSeam(f, i) || !(near(a, p) || near(b, p)) ? [] : [norm(sub(b, a))]; }));
    return ways.some((u, i) => ways.slice(i + 1).some(w => Math.abs(u.x * w.y - u.y * w.x) > 0.05));
  };
  for (const f of sheet || []) {
    for (const [i, p] of f.pts.entries()) {
      const r = Math.hypot(p.x - S.x, p.y - S.y);
      if (r > 0.08 && !marks.some(m => near(m.p, p)) && (!(isMereSeam(f, i) || isMereSeam(f, (i + f.pts.length - 1) % f.pts.length)) || isMark(p))) marks.push({ p, r });
    }
  }
  return pairs();
}

/**
 * Where should the pinched spot S land so the paper lines up exactly?
 *  - 'edge': the pinched edge lands on another edge / crease (crease = their bisector)
 *  - 'scar': the paper folds along a crease that is already there
 *  - 'pleat', 'wrap': it folds along the end of the sheets behind it (see endsBehind)
 *  - 'center': the pinched edge lands on the invisible middle line of the sheet
 *  - 'third': it lands so that a third of the sheet is folded over
 *  - 'half': it lands on the invisible line halving a square corner
 *  - 'marks': the paper folds along the line through two marks (see marksAcross)
 * `whole`: the edge held comes to lie along the other one all the way from the corner where both begin.
 * `grabEdges` are the edge(s) held by the hand: one for an edge pinch, two for a corner.
 */
export function computeHandAlignTargets(S, grabEdges, lines, marks = []) {
  const out = [];
  const push = (kind, x, y, line, whole = false) => {
    if (Math.hypot(x - S.x, y - S.y) < 0.08) return;
    const dup = out.find(o => Math.hypot(o.x - x, o.y - y) < 0.012);
    if (dup) {
      if (kind === 'scar') { dup.kind = 'scar'; dup.line = line; }
      // (the middle of the paper is only imagined: where it is nearly the same, one goes by what one feels)
      if (kind === 'pleat' && dup.kind === 'center') Object.assign(dup, { kind, x, y, line });
      dup.whole ||= whole;
      return;
    }
    out.push({ kind, x, y, line, whole });
  };
  for (const T of lines || []) {
    const tx = T.b.x - T.a.x, ty = T.b.y - T.a.y;
    const tl = Math.hypot(tx, ty);
    if (tl < 1e-6) continue;
    const ux = tx / tl, uy = ty / tl;
    const onSegment = (x, y) => {
      const k = (x - T.a.x) * ux + (y - T.a.y) * uy;
      return k > -0.02 && k < tl + 0.02;
    };
    const along = (S.x - T.a.x) * ux + (S.y - T.a.y) * uy;
    const foot = { x: T.a.x + ux * along, y: T.a.y + uy * along };
    if (T.interior) push(T.kind || 'scar', 2 * foot.x - S.x, 2 * foot.y - S.y, T);
    if (T.kind === 'pleat' || T.kind === 'wrap') continue; // (nobody lines paper up with what is hidden)

    for (const L of grabEdges || []) {
      const lx = L.b.x - L.a.x, ly = L.b.y - L.a.y;
      const ll = Math.hypot(lx, ly);
      if (ll < 1e-6) continue;
      const vx = lx / ll, vy = ly / ll;
      const cr = vx * uy - vy * ux;
      if (Math.abs(cr) < 0.026) {
        // Parallel lines meet edge-to-edge straight across
        if (onSegment(foot.x, foot.y)) push(T.kind || (T.center ? 'center' : 'edge'), foot.x, foot.y, T);
        continue;
      }
      // Lines that cross at O swing around O, so S keeps its distance from O
      const k = ((T.a.x - S.x) * uy - (T.a.y - S.y) * ux) / cr;
      const ox = S.x + vx * k, oy = S.y + vy * k;
      const r = Math.abs(k);
      if (r < 0.05 || r > 8) continue;
      // The two may start in the same corner, like the wing of a plane and its keel. Then the edge comes to lie along
      // the `whole` line, and if that one is shorter the held end of it lies beyond
      const isAt = (p) => Math.hypot(p.x - ox, p.y - oy) < 0.02, starts = !T.kind && !T.center && tl > r * 0.5 && (isAt(L.a) || isAt(L.b)) && (isAt(T.a) ? 1 : isAt(T.b) ? -1 : 0);
      for (const sgn of [1, -1]) {
        const x = ox + ux * r * sgn, y = oy + uy * r * sgn;
        if (onSegment(x, y) || starts === sgn) push(T.kind || 'edge', x, y, T, starts === sgn);
      }
    }
  }
  for (const M of marks) {
    const x = M.a.x + M.b.x - S.x, y = M.a.y + M.b.y - S.y;
    push('marks', x, y, M);
  }
  return out;
}

/**
 * A long edge of the sheet in the hand is laid along a line that starts in the same corner (see `whole` above).
 * Where does the spot S land then, taken not at the very end of that edge but within `reach` of it?
 */
export function wholeEdgeLandings(S, sheet, lines, reach) {
  const out = [], far = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), isAt = (p, q) => far(p, q) < 0.02;
  const all = sheet.flatMap(({ pts }) => pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length] })));
  for (const e of all) {
    for (const [O, F] of [[e.a, e.b], [e.b, e.a]]) {
      const L = far(O, F), off = far(F, S);
      if (off < 0.02 || off > reach || L < 3 * off) continue;
      // (a crease that lies open in the sheet is no edge of it)
      if (all.some(o => o !== e && isAt(o.a, e.b) && isAt(o.b, e.a))) continue;
      for (const T of lines) {
        const W = isAt(T.a, O) ? T.b : isAt(T.b, O) ? T.a : null, tl = W && far(W, O);
        if (!W || T.kind || T.center || tl < L * 0.5) continue;
        const bx = (F.x - O.x) / L + (W.x - O.x) / tl, by = (F.y - O.y) / L + (W.y - O.y) / tl, B = Math.hypot(bx, by);
        if (B < 0.2 || B > 1.99) continue;
        const k = (2 * ((S.x - O.x) * bx + (S.y - O.y) * by)) / (B * B), x = O.x + bx * k - (S.x - O.x), y = O.y + by * k - (S.y - O.y);
        if (Math.hypot(x - S.x, y - S.y) >= 0.08 && !out.some(o => Math.hypot(o.x - x, o.y - y) < 0.012)) out.push({ kind: 'edge', x, y, line: T, whole: true, beside: true });
      }
    }
  }
  return out;
}

/** A corner touching an edge just where its own edges come to lie along a slant of 45°, as on a paper cup. */
export function slantLandings(S, refAngle, lines) {
  const out = [];
  for (let k = 0; k < 4; k++) {
    const a = refAngle + ((k + 0.5) * Math.PI) / 4, dx = Math.cos(a), dy = Math.sin(a);
    for (const T of lines) {
      const tx = T.b.x - T.a.x, ty = T.b.y - T.a.y, det = dx * ty - dy * tx;
      if (T.interior || T.center || T.kind || Math.abs(det) < 0.2 * Math.hypot(tx, ty)) continue;
      const t = ((T.a.x - S.x) * ty - (T.a.y - S.y) * tx) / det, u = ((T.a.x - S.x) * dy - (T.a.y - S.y) * dx) / det;
      if (Math.abs(t) > 0.3 && u > 0.02 && u < 0.98) out.push({ kind: 'slant', x: S.x + dx * t, y: S.y + dy * t, line: T });
    }
  }
  return out;
}

/** The lines about which a flat outline is its own mirror image: { x, y, dx, dy }, a point and a direction. */
export function mirrorLines(points) {
  const hull = convexOutline(points, 1e-3), n = hull.length;
  if (n < 3) return [];
  let area = 0, cx = 0, cy = 0;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % n], w = a.x * b.y - b.x * a.y;
    area += w; cx += (a.x + b.x) * w; cy += (a.y + b.y) * w;
  });
  cx /= 3 * area; cy /= 3 * area;
  const out = [];
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % n];
    for (const q of [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }]) {
      const L = Math.hypot(q.x - cx, q.y - cy);
      if (L < 1e-3) continue;
      const ln = { x: cx, y: cy, dx: (q.x - cx) / L, dy: (q.y - cy) / L };
      if (out.some(o => Math.abs(o.dx * ln.dy - o.dy * ln.dx) < 0.01)) continue;
      if (hull.every((p) => { const m = mirrorOver(p, ln); return hull.some(h => Math.hypot(h.x - m.x, h.y - m.y) < 0.02); })) out.push(ln);
    }
  });
  return out;
}

function mirrorOver(p, { x, y, dx, dy }) {
  const k = 2 * ((p.x - x) * dx + (p.y - y) * dy);
  return { x: 2 * x + k * dx - p.x, y: 2 * y + k * dy - p.y };
}

/** The middle lines of these pieces, each a list of faces, that run alongside a pinched edge: there two shutters would meet. */
export function middlesAlong(edge, pieces, reach) {
  const L = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y) || 1, ux = (edge.b.x - edge.a.x) / L, uy = (edge.b.y - edge.a.y) / L;
  return pieces.flatMap(faces => mirrorLines(faces.flatMap(f => f.pts)))
    .filter(ln => Math.abs(ln.dx * uy - ln.dy * ux) < 0.01 && Math.abs((ln.x - edge.a.x) * uy - (ln.y - edge.a.y) * ux) > 0.1)
    .map(ln => middleLineAlong(edge, ln, reach));
}

/** Where does the spot S land when one of these pieces, each a list of faces, is folded exactly in half? */
export function halvingSpots(S, pieces) {
  return pieces.flatMap(faces => mirrorLines(faces.flatMap(f => f.pts)).map(ln => mirrorOver(S, ln)));
}

/**
 * Where does the spot S land when half of an outer edge is stood up along the middle line that crosses it, as
 * the ears of a rabbit are? `pieces` as above. Returns { x, y, line }: that line, as far as the edge reaches up it.
 */
export function landingsOnMiddle(S, pieces) {
  const out = [];
  for (const faces of pieces) {
    const hull = convexOutline(faces.flatMap(f => f.pts), 1e-3);
    for (const { x, y, dx, dy } of mirrorLines(hull)) {
      hull.forEach((p, i) => {
        const q = hull[(i + 1) % hull.length], half = Math.hypot(q.x - p.x, q.y - p.y) / 2, foot = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: 0 };
        const along = { x: (q.x - p.x) / (2 * half), y: (q.y - p.y) / (2 * half) };
        if (half < 0.1 || Math.abs(along.x * dx + along.y * dy) > 0.01 || Math.abs((foot.x - x) * dy - (foot.y - y) * dx) > 0.01) return;
        const into = (x - foot.x) * dx + (y - foot.y) * dy > 0 ? { x: dx, y: dy } : { x: -dx, y: -dy };
        const a = (S.x - foot.x) * along.x + (S.y - foot.y) * along.y, up = (S.x - foot.x) * into.x + (S.y - foot.y) * into.y, side = Math.sign(a);
        // (the crease rises at 45° from the middle of the edge: S has to lie on the part that comes up)
        if (up < -0.01 || Math.abs(a) - up < 0.1) return;
        const at = (over, high) => ({ x: foot.x + along.x * over * side + into.x * high, y: foot.y + along.y * over * side + into.y * high, z: 0 });
        out.push({ ...at(up, Math.abs(a)), line: { a: foot, b: at(0, half) } });
      });
    }
  }
  return out;
}

/**
 * A fold hardly askew beside one that halves the paper is meant to halve it: with paper in the hand
 * the edges would show that at once. The one of `places` marked `isHalf` that lies so close to `aim`.
 */
export function halfBeside(S, aim, places) {
  return (places || []).find((p) => {
    const turn = p.isHalf ? handAngleBetween(aim.x - S.x, aim.y - S.y, p.x - S.x, p.y - S.y) : 0;
    return turn > 0.3 && turn < 6;
  }) || null;
}

/**
 * The same fold once more: a second ear like the first one, the back like the front. `S` is the spot
 * held on the face `held`; `done` are the folds made so far, the latest first, as { faces, p1, p2,
 * side, from }: the paper before the fold, its crease and, if known, the spot that was held then.
 * Whoever holds an `edge` may take it anywhere along its length.
 * Returns the creases { a, b } that make S go the way its counterpart went.
 */
export function twinCreases(S, held, done, edge = null) {
  const out = [];
  const [i0, i1, i2] = hfFaceTriangle(held) || [];
  if (i2 === undefined) return out;
  const [Q0, Q1, Q2] = [i0, i1, i2].map(i => held.pts[i]);
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
  const inFrame = (p, A, B, C) => {
    const det = (B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y);
    return [((p.x - A.x) * (C.y - A.y) - (C.x - A.x) * (p.y - A.y)) / det, ((B.x - A.x) * (p.y - A.y) - (p.x - A.x) * (B.y - A.y)) / det];
  };
  const put = ([s, t], A, B, C) => ({ x: A.x + (B.x - A.x) * s + (C.x - A.x) * t, y: A.y + (B.y - A.y) * s + (C.y - A.y) * t });
  for (const { faces, p1, p2, side, from } of done) {
    const [P0, P1, P2] = [i0, i1, i2].map(i => materialPointAt(faces, held.uvs[i]));
    if (!P0 || !P1 || !P2 || [P0, P1, P2, Q0, Q1, Q2].some(p => Math.abs(p.z || 0) > 0.02)) continue;
    // (the piece held has to be the same flat piece as then)
    if (Math.abs(gap(P0, P1) - gap(Q0, Q1)) + Math.abs(gap(P0, P2) - gap(Q0, Q2)) + Math.abs(gap(P1, P2) - gap(Q1, Q2)) > 0.01) continue;
    const L = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (L < 0.05) continue;
    const crease = { x: p1.x, y: p1.y, dx: (p2.x - p1.x) / L, dy: (p2.y - p1.y) / L };
    const beyond = (p) => ((p.y - p1.y) * crease.dx - (p.x - p1.x) * crease.dy) * (side >= 0 ? 1 : -1);
    const was = put(inFrame(S, Q0, Q1, Q2), P0, P1, P2);
    if (beyond(was) > 0.02 && gap(mirrorOver(was, crease), S) < 0.03) continue; // this very fold took it here
    const all = faces.flatMap(f => f.pts);
    const tip = from || all.reduce((m, p) => (beyond(p) > beyond(m) ? p : m));
    const isAlong = (p, axis) => {
      const [a, b] = [edge.a, edge.b].map(q => put(inFrame(q, Q0, Q1, Q2), P0, P1, P2)).map(q => (axis ? mirrorOver(q, axis) : q));
      const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y) < 0.03;
    };
    for (const axis of [null, ...mirrorLines(all)]) {
      const like = axis ? mirrorOver(was, axis) : was;
      const same = edge ? (Math.abs(beyond(like) - beyond(tip)) < 0.03 && gap(like, tip) < 1.6) || isAlong(tip, axis)
        : gap({ ...like, z: 0 }, { x: tip.x, y: tip.y, z: 0 }) < 0.2; // (a finger's breadth: the same end, taken a little further in)
      if (!same || beyond(like) < 0.05) continue;
      const [a, b] = [p1, p2].map(p => put(inFrame(axis ? mirrorOver(p, axis) : p, P0, P1, P2), Q0, Q1, Q2));
      const n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L }, off = (p) => (p.x - a.x) * n.x + (p.y - a.y) * n.y;
      if (!out.some(o => Math.abs(off(o.a)) + Math.abs(off(o.b)) < 0.012)) out.push({ a: v3(a.x, a.y, 0), b: v3(b.x, b.y, 0) });
    }
  }
  return out;
}

/**
 * The same for flaps that stand or lean, each in a plane of its own: two pieces are counterparts there
 * if they match on the sheet itself, laid open. `held` is the face S is on, `done` the folds made so far
 * as { faces, p1, p2, heldUV }, and a `square` sheet matches itself over its diagonals, too.
 */
export function twinsOnSheet(S, held, done, { edge = null, square = false } = {}) {
  const at = hfUVInPlane(held, S), ends = edge && [edge.a, edge.b].map(p => hfUVInPlane(held, p)), out = [];
  const offLine = (p, { a, b }) => { const d = norm(sub(b, a)), way = sub(p, a), x = sub(way, scale(d, dot(way, d))); return Math.hypot(x.x, x.y, x.z); };
  const turns = [false, ...(square ? [true] : [])].flatMap(swap => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([fu, fv]) => ({ u, v }) => {
    const [a, b] = swap ? [v, u] : [u, v];
    return { u: fu ? 1 - a : a, v: fv ? 1 - b : b };
  })).slice(1);
  const isAlike = (uvs) => uvs.length === held.uvs.length && uvs.every(p => held.uvs.some(q => Math.hypot(p.u - q.u, p.v - q.v) < 0.02));
  const isThere = (q) => {
    if (!ends) return Math.hypot(q.u - at.u, q.v - at.v) < 0.03;
    const [a, b] = ends, du = b.u - a.u, dv = b.v - a.v, k = Math.max(0, Math.min(1, ((q.u - a.u) * du + (q.v - a.v) * dv) / (du * du + dv * dv || 1)));
    return Math.hypot(a.u + du * k - q.u, a.v + dv * k - q.v) < 0.02;
  };
  for (const { faces, p1, p2, heldUV } of at ? done : []) {
    const from = heldUV && { u: heldUV[0], v: heldUV[1] }, was = from && faces.find(f => hfUvDistance(from, f.uvs) < 1e-3);
    if (!was) continue;
    const [q1, q2] = [p1, p2].map(p => hfUVInPlane(was, p));
    for (const turn of turns) {
      if (!isThere(turn(from)) || !isAlike(was.uvs.map(turn))) continue;
      const [a, b] = [q1, q2].map(q => materialPointAt([held], turn(q), Infinity));
      if (!out.some(o => offLine(a, o) + offLine(b, o) < 0.012)) out.push({ a, b });
    }
  }
  return out;
}

/**
 * How the paper lies about the spot `S` held, seen along `u`, the way back from the hand to it. The nearest
 * there is to that way (`out`) and to the way the hand goes (`over`), as cosines; how far the paper
 * reaches back behind the spot, and at all.
 */
function paperAbout(sheet, S, u) {
  let out = 0, over = 0, back = 0, size = 0;
  for (const { pts } of sheet) {
    pts.forEach((p, i) => {
      // (straight across a strip there is no corner of it, only its other side)
      const d = sub(p, S), side = sub(pts[(i + 1) % pts.length], p), off = cross(side, u);
      const k = Math.max(0, Math.min(1, -dot(cross(d, u), off) / (dot(off, off) || 1)));
      for (const q of [d, add(d, scale(side, k))]) {
        const L = Math.hypot(q.x, q.y, q.z), on = dot(q, u);
        if (L <= 0.02) continue;
        out = Math.max(out, on / L);
        over = Math.max(over, -on / L);
        back = Math.max(back, on);
        size = Math.max(size, L);
      }
    });
  }
  return { out, over, back, size };
}

/**
 * A flap turns over like the page of a book, on a ridge that runs along `d`: the spot in the hand then lies `way` from where it was.
 * How far is a hand beyond that place which has gone `out`? One that holds an edge (along `e`) is so on the other side of the edge as
 * it lies then. Returns null for a hand that goes elsewhere: more than `room` beside the straight way there.
 */
export function beyondPage(out, way, { d, e = null, room }) {
  const len = hfLen(way), on = dot(out, way) / len, there = e && sub(scale(d, 2 * dot(d, e)), e), n = there && v3(-there.y, there.x, 0), lean = there ? dot(way, n) / len : 0;
  // (an edge square to the ridge comes down on its own line: then what counts is the spot in the hand, as with a corner)
  if (Math.abs(lean) > 0.26) return on * 2 < len ? Math.min(on - len, 0) : dot(sub(out, way), n) * Math.sign(lean);
  return Math.sqrt(Math.max(0, dot(out, out) - on * on)) > Math.max(on - len, room) ? null : on - len;
}

/**
 * Does the hand pull the paper away from itself? A corner folds inwards, over the sheet it belongs
 * to; pulled outwards the whole sheet would only come along, so nothing is folded then.
 * `sheet`: the faces in the hand, `S`: the spot held, `foot` / `u`: the crease halfway to the finger
 * with its normal towards the hand, `inside`: the sheet is held by its face, not by a corner or edge.
 * What counts is how much of the sheet lies behind the hand where it sets out this way: a fold that
 * begins with the smaller part may go on to take most of it. `most`: only this share may come along.
 */
export function pullsOffPaper(sheet, S, { foot, u }, inside = false, most = null) {
  const { out } = paperAbout(sheet, S, u);
  if (!inside && out <= 0.5) return false;
  const all = sheet.reduce((sum, { pts }) => sum + polyArea3D(pts), 0);
  const behind = (at) => sheet.reduce((sum, { pts, uvs }) => {
    const part = splitPolygonByPlane(pts, uvs, at, u).pos;
    return sum + (part ? polyArea3D(part.pts) : 0);
  }, 0) / all;
  if (most !== null) return behind(foot) > most;
  return behind(S) > (inside || out > Math.sin(45 / HF_DEG) ? 0.52 : 0.6) || behind(foot) > 0.8;
}

/**
 * The corner `S` of a loose sheet is drawn off to the side, where there is no paper, `u` being the way
 * back from the hand. The end of a strip folds aslant like that. A broad sheet does not: its far end
 * would have to fly over while the hand hardly moves.
 */
export function isDrawnAside(sheet, S, u) {
  const { over, back, size } = paperAbout(sheet, S, u);
  return over < Math.cos(20 / HF_DEG) && back > 0.4 * size * Math.sqrt(1 - over * over);
}

/**
 * A slender tip pulled aside is not folded lengthwise, it is to point another way. `sheet`: the faces
 * in the hand, `S`: the tip held, `u`: the way back from the hand to it, `slack`: how many degrees off
 * a right angle the pull may lean towards the paper.
 */
export function pullsTipAside(sheet, S, u, slack = 24) {
  let axis = v3(0, 0, 0);
  const ways = [];
  for (const { pts } of sheet) {
    axis = add(axis, scale(sub(polyCentroid(pts), S), polyArea3D(pts)));
    for (const p of pts) if (Math.hypot(p.x - S.x, p.y - S.y, p.z - S.z) > 0.02) ways.push(norm(sub(p, S)));
  }
  axis = norm(axis);
  return ways.length > 0 && ways.every(d => dot(d, axis) > Math.cos(25 / HF_DEG)) && -dot(axis, u) < Math.sin(slack / HF_DEG);
}

/**
 * A flap folded over lies at `at` with its tip, open it would lie at `open`; `sheet`: its faces. Would a new crease
 * (`foot`, `u` as above) take part of its hinge along? Then it is not the flap that is folded there but
 * everything it hangs on, and that is hardly meant by who takes just its tip.
 */
export function takesHingeAlong(sheet, at, open, { foot, u }) {
  const mid = scale(add(at, open), 0.5), n = norm(sub(open, at));
  return sheet.some(({ pts }) => pts.some(p => Math.abs(dot(sub(p, mid), n)) < 0.01 && dot(sub(p, foot), u) > 0.06));
}

/**
 * A flap that stands or leans, laid out as if it were lying on the table: aiming with it is then no
 * different from aiming with a flat sheet. `idx`: the sheet in the hand, `at`: the spot held, which
 * comes to lie in the middle. `put` takes a spot there, `lift` takes it back to where it really is,
 * `see` is how a camera looks at it then. `faces`: the sheets in that very plane, counted from the
 * table up.
 */
export function layOnTable(faces, idx, at) {
  const held = faces[idx], n = polyNormal(held.pts), upwards = (f) => dot(f.up || v3(0, 0, 1), n);
  const up = upwards(held) < 0 ? scale(n, -1) : n, ex = norm(sub(held.pts[1], held.pts[0])), ey = cross(up, ex);
  const turn = (d) => v3(dot(d, ex), dot(d, ey), dot(d, up));
  const put = (p) => turn(sub(p, at));
  return {
    put,
    lift: ({ x, y, z = 0 }) => add(at, add(add(scale(ex, x), scale(ey, y)), scale(up, z))),
    see: (cam) => ({ ...cam, eye: put(cam.eye), right: turn(cam.right), up: turn(cam.up), forward: turn(cam.forward), target: { ...put(cam.target), z: 0 } }),
    faces: faces.filter(f => f.pts.every(p => Math.abs(put(p).z) < 5e-3)).map(f => ({
      ...f, pts: f.pts.map(p => ({ ...put(p), z: 0 })), up: v3(0, 0, 1), layer: (upwards(f) * upwards(held) < 0 ? -1 : 1) * (f.layer || 0),
    })),
  };
}

/** What a hand is likely to aim at: a corner or an edge at once, a quarter mark nobody sees hardly ever. */
const HAND_SNAP_DOUBT = { even: -0.3, vertex: 0, scar: 0.1, twin: 0.15, edge: 0.2, pleat: 0.3, center: 0.35, half: 0.35, tip: 0.5, wrap: 0.6, marks: 0.7, intersect: 0.9, midpoint: 1.1, third: 1.2, slant: 1.8, clean: 2.2, faint: 2.2, quarter: 3.2, tenth: 3.5, face: 3.7 };

/**
 * The places a hand on its way is likely to be headed for, the likeliest first. `S`: the spot held,
 * `X`: where it is now, `places`: { kind, x, y } it could land on. Only what lies ahead counts, and
 * no quarter marks and the like: a few places the eye would pick, too.
 */
export function landingsAhead(S, X, places, most = 2) {
  const px = X.x - S.x, py = X.y - S.y, gone = Math.hypot(px, py);
  if (gone < 1e-3) return [];
  const ahead = [];
  for (const p of places) {
    const doubt = HAND_SNAP_DOUBT[p.kind] ?? 9;
    const dx = p.x - S.x, dy = p.y - S.y, far = Math.hypot(dx, dy);
    if (doubt > 1.2 || far < gone * 0.7) continue;
    const off = handAngleBetween(px, py, dx, dy);
    if (off < 20) ahead.push({ place: p, score: doubt + off / 12 });
  }
  ahead.sort((a, b) => a.score - b.score);
  const out = [];
  for (const { place } of ahead) {
    if (out.length < most && !out.some(o => Math.hypot(o.x - place.x, o.y - place.y) < 0.09)) out.push(place);
  }
  return out;
}

/**
 * How little a landing spot looks like the one that is meant (0 = surely this one). The distance
 * counts in trembles of the hand, so a mark that needs a sharp eye only wins right under the finger.
 */
export function snapDoubt(kind, px, tremor) {
  return (px * px) / (2 * tremor * tremor) + (HAND_SNAP_DOUBT[kind] ?? 2);
}

/**
 * How far off a clean direction (45° steps) a pull may be and still mean it, in degrees. A hand is
 * out by the same few pixels on any way, which turns a short pull much more than a long one.
 */
export function cleanPullTolerance(px, { edge = false, kept = false } = {}) {
  const slip = Math.atan2(24, Math.max(1, px)) * HF_DEG, deg = Math.max(7, Math.min(14, slip));
  return (edge ? Math.max(deg * 1.45, Math.min(38, slip)) : deg) + (kept ? 3 : 0); // (a narrow hem is hardly ever meant to be askew)
}

// ---------------------------------------------------------------------------
// 4. Letting go of a swinging flap
// ---------------------------------------------------------------------------

/**
 * Angle a flap is set down at: common angles are easy to hit, others keep 5° steps. Upright is what is meant
 * most of all, and the shorter the flap (`px` on screen), the more a slip of the hand turns it.
 */
export function snapStandingAngle(deg, px = Infinity) {
  if (Math.abs(deg - 90) <= Math.max(8, Math.min(18, Math.atan2(18, px) * HF_DEG))) return 90;
  for (const a of [30, 45, 60, 120, 135, 150]) if (Math.abs(deg - a) <= 5) return a;
  return Math.max(15, Math.min(165, Math.round(deg / 5) * 5));
}

/** Held still, does a flap stay up there? One that lay flat has to be well off the table for that. */
export function staysUp(deg, hasStood) {
  const least = hasStood ? 12 : 22;
  return deg > least && deg < 180 - least;
}

/** Which part of its way has a flap gone over by now (0..1), opening from `startDeg` or going down (to `maxDeg`)? */
export function shareOfSwing(deg, startDeg, maxDeg = 180) {
  const span = deg <= startDeg ? startDeg : maxDeg - startDeg;
  return span > 1 ? Math.abs(deg - startDeg) / span : 0;
}

/** Remembers how `far` over a flap has been before the hand began to bring it back. */
export function trackCarry(carry, share) {
  if (!(share <= carry.far) || share > carry.low + 0.15) carry.far = carry.low = share;
  carry.low = Math.min(carry.low, share);
  return carry;
}

/** Let go there, does a flap go over all the way? A half-hearted pull falls back, and so does a flap on its way back. */
export function carriesOver(share, far = share) {
  return share >= 0.42 && far - share < far * 0.42;
}

/**
 * Final fold angle after the hand lets go (0 = open, 180 = flat folded).
 * Pausing before letting go leaves the flap standing there; a moving hand carries it the rest of
 * the way it was going. `far`: which part of its way it had been over already (see trackCarry).
 * `maxDeg`: how far it can go, if other paper stands in its way: then it comes to lean on that.
 * `px`: how long it is on screen.
 */
export function resolveHingeRelease({ deg, startDeg, held, far, maxDeg = 180, px }) {
  if (deg <= 12) return 0;
  if (deg >= 168) return 180;
  if (held) return Math.min(maxDeg, snapStandingAngle(deg, px));
  if (!carriesOver(shareOfSwing(deg, startDeg, maxDeg), far)) return startDeg;
  return deg <= startDeg ? 0 : maxDeg;
}

// ---------------------------------------------------------------------------
// 5. Running a fingertip along the ridge
// ---------------------------------------------------------------------------

const HF_RUB_BINS = 28;

export function createCreaseRub(segs) {
  return { segs: segs.map(s => ({ ...s, bins: new Uint8Array(HF_RUB_BINS), last: null })), coverage: 0 };
}

/** Mark the stretch of ridge the fingertip just passed over; returns true if it touched. */
export function advanceCreaseRub(rub, x, y, tolPx = 26) {
  let touched = false;
  let marked = 0, total = 0;
  for (const s of rub.segs) {
    const dx = s.s2.x - s.s1.x, dy = s.s2.y - s.s1.y;
    const L = Math.hypot(dx, dy) || 1;
    const k = ((x - s.s1.x) * dx + (y - s.s1.y) * dy) / (L * L);
    const perp = Math.abs((x - s.s1.x) * dy - (y - s.s1.y) * dx) / L;
    if (perp <= tolPx && k > -0.12 && k < 1.12) {
      const b = Math.max(0, Math.min(HF_RUB_BINS - 1, Math.floor(k * HF_RUB_BINS)));
      const from = s.last === null ? b : s.last;
      for (let i = Math.min(from, b); i <= Math.max(from, b); i++) s.bins[i] = 1;
      s.last = b;
      touched = true;
    } else {
      s.last = null;
    }
    for (const m of s.bins) marked += m * L;
    total += HF_RUB_BINS * L;
  }
  rub.coverage = total > 0 ? marked / total : 0;
  return touched;
}

/** Contiguous pressed stretches of a ridge as [from, to] fractions (for drawing). */
export function rubbedSpans(seg) {
  const spans = [];
  for (let i = 0; i < seg.bins.length; i++) {
    if (!seg.bins[i]) continue;
    const start = i;
    while (i + 1 < seg.bins.length && seg.bins[i + 1]) i++;
    spans.push([start / seg.bins.length, (i + 1) / seg.bins.length]);
  }
  return spans;
}

/**
 * The part of a crease line that really is a ridge: as far as the paper that was folded over hangs on it (where no
 * paper is marked as folded, from the first to the last vertex of the sheets that lies on it).
 */
export function ridgeOnPaper(line, faces, tol = 2e-3) {
  const dx = line.p2.x - line.p1.x, dy = line.p2.y - line.p1.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  const on = (p) => Math.abs((p.x - line.p1.x) * dy - (p.y - line.p1.y) * dx) / L <= tol;
  const along = (p) => ((p.x - line.p1.x) * dx + (p.y - line.p1.y) * dy) / L;
  const endsOf = (pts) => {
    let lo = null, hi = null;
    for (const p of pts) {
      const k = along(p);
      if (!lo || k < lo.k) lo = { k, p };
      if (!hi || k > hi.k) hi = { k, p };
    }
    return lo && hi.k - lo.k >= 1e-3 ? { lo, hi } : null;
  };
  const hangs = (faces || []).filter(f => f.moving).flatMap(({ pts }) => pts.filter((p, i) => on(p) && (on(pts[(i + 1) % pts.length]) || on(pts[(i || pts.length) - 1]))));
  const { lo, hi } = endsOf(hangs) || endsOf((faces || []).flatMap(f => f.pts.filter(on))) || {};
  if (!lo) return null;
  return { p1: v3(lo.p.x, lo.p.y, lo.p.z || 0), p2: v3(hi.p.x, hi.p.y, hi.p.z || 0) };
}

/** Is the finger moving along the ridge (rub) rather than away from it (lift the paper)? `along`: cosine of the angle allowed. */
export function isRubMotion(segs, dx, dy, along = 0.8) {
  const L = Math.hypot(dx, dy);
  if (L < 1) return false;
  return (segs || []).some((s) => {
    const sx = s.s2.x - s.s1.x, sy = s.s2.y - s.s1.y;
    const sl = Math.hypot(sx, sy) || 1;
    return Math.abs(dx * sx + dy * sy) / (L * sl) > along;
  });
}

// ---------------------------------------------------------------------------
// 6. Turning the sheet in the hands
// ---------------------------------------------------------------------------

/** Desk view: the sheet lies on the table and you lean over its near edge. */
export const HAND_HOME_PITCH = -0.4;

/**
 * Where the sheet comes to rest after it was turned. A sideways flick turns it over. A flat
 * sheet cannot balance on its edge: it drops back, or over once it was turned far enough.
 * A model with standing parts stays exactly as held, unless it was only nudged.
 * vx is in px/ms. Returns { yaw, pitch, flipped } or null.
 */
export function resolveTurnRelease({ yaw, pitch, startYaw, vx, vy, dx, flat = false }) {
  const face = Math.round(startYaw / Math.PI);
  if (Math.abs(vx) > 0.75 && Math.abs(vx) > Math.abs(vy) * 1.4 && Math.abs(dx) > 40) {
    return { yaw: (face + (vx > 0 ? -1 : 1)) * Math.PI, pitch: HAND_HOME_PITCH, flipped: true };
  }
  if (flat) {
    const turned = yaw - face * Math.PI;
    const over = Math.abs(turned) > 0.9 ? Math.max(1, Math.round(Math.abs(turned) / Math.PI)) * Math.sign(turned) : 0;
    return { yaw: (face + over) * Math.PI, pitch: HAND_HOME_PITCH, flipped: over % 2 !== 0 };
  }
  const near = Math.round(yaw / Math.PI);
  if (Math.abs(yaw - near * Math.PI) < 0.24 && Math.abs(pitch - HAND_HOME_PITCH) < 0.24) {
    return { yaw: near * Math.PI, pitch: HAND_HOME_PITCH, flipped: near !== face };
  }
  return null;
}

/**
 * Did the hand flick sideways over the paper? It lets go at full speed soon after it came down; who folds
 * takes aim and slows down. `trail`: the places { x, y, t } of the hand since it came down, `now`: when it
 * let go. Returns its speed in px/ms, to the right if positive, or 0.
 */
export function flickOver(trail, now) {
  const from = trail[0], to = trail[trail.length - 1];
  if (!from || now - from.t > 260 || Math.abs(to.x - from.x) <= 40) return 0;
  // (it left its last place up to a moment before the screen could tell)
  const p = [...trail].reverse().find(q => now - q.t >= 50) || from, ms = Math.max(8, now - 16 - p.t, to.t - p.t);
  const vx = (to.x - p.x) / ms, vy = (to.y - p.y) / ms;
  return Math.abs(vx) > 0.75 && Math.abs(vx) > Math.abs(vy) * 1.4 && vx * (to.x - from.x) > 0 ? vx : 0;
}

/** No fold is made in less time than that: who takes aim is under way for longer. */
export const HAND_AIM_MS = 260;

/** From when to when did the hand really move, without the time it lay still before and after? */
function underWay(trail) {
  const from = trail[0], to = trail[trail.length - 1], away = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) > 4;
  return { start: trail[Math.max(0, trail.findIndex(q => away(q, from)) - 1)].t, end: trail.find(q => !away(q, to)).t };
}

/** Did the hand take its time on the way? */
export function tookAim(trail) {
  const { start, end } = underWay(trail);
  return end - start > HAND_AIM_MS;
}

/**
 * A flick that came to a stop before the hand let go, as most do with a mouse: one short push, far and
 * to the side, the straighter the longer it took. Somebody may also fold in such a hurry: only ask when the
 * paper found no place to go. `calm`: or a sweep that takes its time, up to so many ms; it does not turn
 * round in between, nor halt at the end. Returns 1 if it went to the right, -1 to the left, or 0.
 */
export function pushOver(trail, now, calm = 0) {
  const from = trail[0], to = trail[trail.length - 1];
  if (!from || now - from.t > (calm || 380) || now - to.t > 120) return 0;
  const dx = to.x - from.x, way = Math.sign(dx), { start, end } = underWay(trail);
  if (Math.abs(dx) < (calm ? 90 : 80) || Math.abs(to.y - from.y) > Math.abs(dx) * (end - start > HAND_AIM_MS ? 0.36 : 0.7)) return 0;
  return (calm || Math.abs(dx) / Math.max(16, end - start) > 0.42) && trail.every((q, i) => !i || (q.x - trail[i - 1].x) * way > -3) ? way : 0;
}

/** Did the hand let go while it was still on its way? Who lays paper down has come to rest before; a sweep goes on into the air. */
export function letGoOnTheWay(trail, now, least = 0.25) {
  const to = trail[trail.length - 1];
  let i = trail.length - 1;
  while (i > 0 && to.t - trail[i].t < 40) i--;
  return !!to && Math.hypot(to.x - trail[i].x, to.y - trail[i].y) / Math.max(16, now - trail[i].t) > least;
}

/**
 * A finger slips a few pixels while it is lifted, a mouse jolts when its button springs up. Once the
 * hand has come to rest, the paper follows small moves a moment later; if the hand lets go in the
 * meantime, the paper stays as it was shown. When the hand sets out again, the paper goes with it.
 * `rest`: { shown, held } the places { x, y, t } the paper was taken to, and those it still waits for,
 * { creptAt } when the hand last went on by a little. `at`: where the hand is now (null: only time went
 * by). `slack`: px that count as resting, `room`: how far a hand may slip, `wait`: for how long (ms).
 * Returns the place to take the paper to now, or null.
 */
export function trackHandRest(rest, at, now, { slack = 2.5, room = 13, wait = 90 } = {}) {
  const { shown, held } = rest;
  if (at) held.push(at);
  let show = null;
  while (held.length) {
    const lies = shown[shown.length - 1], hand = held[held.length - 1];
    const off = (q) => Math.hypot(q.x - lies.x, q.y - lies.y);
    let k = shown.length - 1;
    while (k > 0 && off(shown[k - 1]) <= slack) k--;
    const left = held.find(q => off(q) > slack);
    const still = (left ? left.t : now) - shown[k].t;
    // A hand feeling its way bit by bit is not kept waiting at every step
    const calm = now - (rest.creptAt ?? -Infinity) < 700 ? 300 : 100;
    if (still < calm || off(hand) >= room || (left && now - left.t >= wait)) {
      if (left && still >= 100 && off(hand) < room) rest.creptAt = now;
      held.length = 0;
      shown.push(show = hand);
    } else if (now - held[0].t >= wait) shown.push(show = held.shift());
    else break;
  }
  if (shown.length > 60) shown.splice(0, shown.length - 60);
  return show;
}

/** The directions (radians) of the long straight sides the paper shows around it. */
export function paperOutlineAngles(faces) {
  const hull = convexOutline((faces || []).flatMap(f => f.pts));
  if (hull.length < 3) return [];
  const sides = hull.map((a, i) => {
    const b = hull[(i + 1) % hull.length];
    return { len: Math.hypot(b.x - a.x, b.y - a.y), a: Math.atan2(b.y - a.y, b.x - a.x) };
  });
  const longest = Math.max(...sides.map(q => q.len));
  return sides.filter(q => q.len > longest * 0.45).map(q => q.a);
}

/**
 * A sheet turned by hand comes to rest: its sides or its diagonals square to the desk when it is
 * nearly there, else just as the hand left it. Angles in radians.
 */
export function settleSpin(spin, sides = []) {
  const square = Math.PI / 2;
  let best = null;
  const offer = (to, roomDeg) => {
    const off = Math.abs(to - spin) * HF_DEG / roomDeg;
    if (off <= 1 && (!best || off < best.off - 1e-9)) best = { to, off };
  };
  offer(Math.round(spin / (square / 2)) * (square / 2), 12);
  offer(Math.round(spin / (square / 4)) * (square / 4), 6);
  for (const a of sides) offer(Math.round((spin + a) / square) * square - a, 9);
  return best ? best.to : spin;
}

/** How far (radians) a drag of one px turns what is being looked at. */
export const LOOK_TURN = 0.0085;
const DESK_LOWEST = 0.15; // (the head stays above the table)

/**
 * A piece on the desk is looked at from all sides: `round`: how far it has been turned there, `up`: how high the eye is over the
 * desk (a right angle: straight above it), `lean`: how far the head is put to one side. `half` is odd where it is seen from its back.
 */
export function deskLookOf({ yaw, pitch, spin = 0 }) {
  const half = Math.round(yaw / Math.PI), side = half % 2 ? -1 : 1, lean = yaw - half * Math.PI, cp = Math.cos(pitch);
  return { half, side, lean, up: Math.asin(Math.max(-1, Math.min(1, cp * Math.cos(lean)))), round: spin - side * Math.atan2(cp * Math.sin(lean), Math.max(1e-6, -Math.sin(pitch))) };
}

/** The view that belongs to such a look: { yaw, pitch, spin }. */
export function viewOfLook({ half, side, lean, up, round }) {
  const pitch = -Math.acos(Math.min(1, Math.sin(up) / Math.cos(lean)));
  return { yaw: half * Math.PI + lean, pitch, spin: round + side * Math.atan2(Math.cos(pitch) * Math.sin(lean), Math.max(1e-6, -Math.sin(pitch))) };
}

/** The hand goes on by (dx, dy) px: what is near the eye follows it sideways, up and down the head goes; and soon it is held straight. */
export function lookOn(look, dx, dy) {
  return {
    ...look, lean: Math.abs(look.lean) < 1e-3 ? 0 : look.lean * Math.exp(-Math.hypot(dx, dy) / 60),
    round: look.round + look.side * dx * LOOK_TURN, up: Math.max(DESK_LOWEST, Math.min(Math.PI / 2, look.up + dy * LOOK_TURN)),
  };
}

/** 1 when looking straight at the sheet on the desk, fading to 0 as it is lifted edge-on. */
export function deskVisibility(cam) {
  const to = turnFlat(sub(cam.eye, cam.target), cam.spin), far = Math.hypot(to.x, to.y, to.z) || 1;
  // (from the chair, however low the head goes there; but not from the sides of a sheet held up)
  const c = Math.abs(to.z) / far + Math.max(0, -to.y / far) * Math.max(0, 0.7 - Math.abs(to.x) / far);
  const t = Math.max(0, Math.min(1, (c - 0.6) / 0.22));
  return t * t * (3 - 2 * t);
}

/**
 * Does the paper lie on the desk, flat or with a bottom like a box, `tall` telling how high it stands there? A boat or a
 * crane does not: such things are drawn standing upright before the eye, whatever is below them.
 */
export function restsOnDesk(faces) {
  const heights = faces.flatMap(f => f.pts.map(p => p.z || 0)), low = Math.min(...heights), high = Math.max(...heights);
  const lying = (at) => faces.reduce((sum, f) => (f.pts.every(p => Math.abs((p.z || 0) - at) < 0.06) ? sum + polyArea3D(f.pts) : sum), 0);
  const all = faces.reduce((sum, f) => sum + polyArea3D(f.pts), 0);
  return { rests: Math.max(lying(low), lying(high)) > 0.12 * all, tall: high - low };
}

export function handAngleBetween(ax, ay, bx, by) {
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (la < 1e-6 || lb < 1e-6) return 180;
  return Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)))) * HF_DEG;
}

/** How wide (deg) the pieces of a sheet are together at this point: 0 if they do not reach it, 180 along an edge. */
export function widthAt(sheet, pt) {
  return sheet.reduce((sum, { pts }) => {
    const i = pts.findIndex(p => Math.hypot(p.x - pt.x, p.y - pt.y, (p.z || 0) - (pt.z || 0)) < 0.01);
    if (i < 0) return sum;
    const [a, b] = [pts[(i + pts.length - 1) % pts.length], pts[(i + 1) % pts.length]].map(q => sub(q, pts[i]));
    return sum + Math.atan2(hfLen(cross(a, b)), dot(a, b)) * HF_DEG;
  }, 0);
}

/**
 * How far (deg) a pull is off the way from `home` to `end`. Paper that turns over rises on its way: any
 * direction between the one to `end` and the one to where it is half-way over is just as good.
 */
export function askewOfSwing(home, half, end, dx, dy) {
  const [a, b] = [half, end].map(q => ({ x: q.x - home.x, y: q.y - home.y })), off = [a, b].map(q => handAngleBetween(dx, dy, q.x, q.y));
  return off[0] + off[1] < handAngleBetween(a.x, a.y, b.x, b.y) + 1e-3 ? 0 : Math.min(...off);
}
