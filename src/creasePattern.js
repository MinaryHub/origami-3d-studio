// ============================================================================
// creasePattern.js — The crease pattern of a folded sheet, read off the paper as it lies there
// ============================================================================

import { v3, add, sub, dot, scale, dist, polyNormal, polyCentroid } from './math3d.js';

/** How far beside a line a point of the sheet may be and still lies on it (in parts of the sheet). */
const BESIDE = 2e-3;

const turnsLeft = (uvs) => uvs.reduce((sum, p, i) => { const q = uvs[(i + 1) % uvs.length]; return sum + p.u * q.v - q.u * p.v; }, 0) > 0;

const FRONTS = new WeakMap(); // the sheets → { n, mid }

/** Does a spot of the paper lie within this outline? */
const isWithin = (ring, { u, v }) => ring.reduce((is, p, i) => {
  const q = ring[(i + 1) % ring.length];
  return (p.v > v) !== (q.v > v) && u < p.u + (q.u - p.u) * (v - p.v) / (q.v - p.v) ? !is : is;
}, false);

/** Where the front of a sheet looks, the side that was on top of the blank paper, and its middle: { n, mid }. */
export function frontOfSheet(f) {
  let front = FRONTS.get(f);
  if (!front) {
    const n = polyNormal(f.pts);
    FRONTS.set(f, front = { n: turnsLeft(f.uvs) ? n : scale(n, -1), mid: polyCentroid(f.pts) });
  }
  return front;
}

/**
 * How far two sheets that hang together are bent there, in degrees, seen from the front of the paper: 180 is a
 * valley pressed shut, -180 a mountain, 0 lies open.
 */
export function bendBetween(f, g) {
  const { n, mid } = frontOfSheet(f), other = frontOfSheet(g), turn = Math.acos(Math.max(-1, Math.min(1, dot(n, other.n)))) * 180 / Math.PI;
  // Shut, both lie in one plane: then it counts which one is on top
  const isValley = turn > 175 ? (g.layer > f.layer) === (dot(n, f.up || v3(0, 0, 1)) > 0) : dot(n, sub(other.mid, mid)) > 0;
  return isValley ? turn : -turn;
}

/** From how many degrees on a crease counts as folded: opened again it stays bent a little, and round paper is bent all over. */
const foldedFrom = (faces) => (faces.some(f => f.ups) ? 60 : 15);

/** What the crease between two sheets is: 'valley', 'mountain' or null while it lies open. (A flap on its way is drawn round it in strips.) */
function wayBetween(f, g, least) {
  const bend = bendBetween(f, g);
  return Math.abs(bend) > (f.bendStrip || g.bendStrip ? 1 : least) ? (bend > 0 ? 'valley' : 'mountain') : null;
}

/** The straight lines creases lie on, each with what lies along it: { at(q) beside it, along(q), runs: [{ from, to, crease }] }. */
function linesOfCreases(creases) {
  const lines = [], long = (c) => Math.hypot(c.u2 - c.u1, c.v2 - c.v1);
  creases.map((crease, idx) => ({ crease, idx, L: long(crease) })).filter(q => q.L > 1e-4).sort((a, b) => b.L - a.L).forEach(({ crease: c, idx, L }) => {
    const a = { u: c.u1, v: c.v1 }, b = { u: c.u2, v: c.v2 };
    let line = lines.find(l => Math.abs(l.at(a)) < BESIDE && Math.abs(l.at(b)) < BESIDE);
    if (!line) {
      const x = (b.u - a.u) / L, y = (b.v - a.v) / L;
      line = { x, y, off: a.v * x - a.u * y, at: (q) => (q.v - a.v) * x - (q.u - a.u) * y, along: (q) => (q.u - a.u) * x + (q.v - a.v) * y, spot: (t) => ({ u: a.u + x * t, v: a.v + y * t }), runs: [] };
      lines.push(line);
    }
    const [from, to] = [line.along(a), line.along(b)].sort((p, q) => p - q);
    line.runs.push({ from, to, crease: c, idx });
  });
  for (const line of lines) line.runs.sort((p, q) => p.idx - q.idx);
  return lines;
}

/**
 * Each crease piece by piece, cut where a sheet beside it ends: calls `found(line, from, to, crease, way)`, with the way
 * it is bent there, or null where it lies open or no two sheets meet (a line that is only drawn on the paper).
 */
function followCreases(faces, creases, found) {
  const edges = [], rings = [], least = foldedFrom(faces);
  for (const f of faces) {
    if (!f.uvs || f.uvs.length !== f.pts.length || f.uvs.length < 3) continue;
    rings.push(f.uvs);
    const mid = f.uvs.reduce((m, q) => ({ u: m.u + q.u / f.uvs.length, v: m.v + q.v / f.uvs.length }), { u: 0, v: 0 });
    f.uvs.forEach((p, i) => edges.push({ f, mid, p, q: f.uvs[(i + 1) % f.uvs.length] }));
  }
  for (const line of linesOfCreases(creases)) {
    const beside = [], { x, y, off } = line;
    for (const { f, mid, p, q } of edges) {
      const d = p.v * x - p.u * y - off, e = q.v * x - q.u * y - off;
      if (d > BESIDE || d < -BESIDE || e > BESIDE || e < -BESIDE) continue;
      const a = line.along(p), b = line.along(q);
      if (Math.abs(a - b) > 1e-4) beside.push({ f, from: Math.min(a, b), to: Math.max(a, b), isLeft: line.at(mid) > 0 });
    }
    const cuts = [...line.runs, ...beside].flatMap(r => [r.from, r.to]).sort((a, b) => a - b), over = (list, t) => list.filter(r => r.from < t && r.to > t);
    for (let i = 1; i < cuts.length; i++) {
      const from = cuts[i - 1], to = cuts[i], t = (from + to) / 2;
      if (to - from < 1e-3) continue;
      const run = over(line.runs, t).pop();
      if (!run) continue;
      const near = over(beside, t), left = near.find(r => r.isLeft), right = near.find(r => !r.isLeft);
      if (!left !== !right) continue; // (the paper was cut off there)
      if (!left && rings.length && !rings.some(ring => isWithin(ring, line.spot(t)))) continue; // (and there it was cut out)
      found(line, from, to, run.crease, left && right ? wayBetween(left.f, right.f, least) : null);
    }
  }
}

/** What these creases are as the paper lies: for each 'valley' or 'mountain' as the front sees it, or null where it lies open. */
export function creasesAsBent(faces, creases) {
  const sum = new Map();
  followCreases(faces, creases, (line, from, to, crease, way) => {
    if (way) sum.set(crease, (sum.get(crease) || 0) + (way === 'valley' ? to - from : from - to));
  });
  return creases.map(c => (sum.get(c) ? (sum.get(c) > 0 ? 'valley' : 'mountain') : null));
}

const PATTERNS = new WeakMap(); // the sheets of a frame → its pattern

/**
 * The crease pattern of a frame, seen from the front of the paper: [{ u1, v1, u2, v2, type, isFlat, stepIdx }].
 * A line is a valley or a mountain as it is folded now, whichever way it was looked at while it was folded: a sheet
 * that lies upside down makes one of what looks like the other from above. A line that lies open again is `isFlat`;
 * its type is the way it was folded once. Lines that are only drawn on the paper are what they are said to be.
 */
export function creasePatternOf({ faces = [], creases = [] } = {}) {
  const known = PATTERNS.get(faces);
  if (known?.creases === creases) return known.pattern;
  const pattern = [];
  let last = null;
  followCreases(faces, creases, (line, from, to, crease, way) => {
    const isPlan = crease.imported || crease.stepIdx === undefined, type = way || crease.front || crease.type, isFlat = !way && (isPlan ? !!crease.isFlat : true);
    if (last && last.line === line && from - last.to < 2e-3 && last.type === type && last.isFlat === isFlat && last.crease.stepIdx === crease.stepIdx) last.to = to;
    else pattern.push(last = { line, from, to, type, isFlat, crease });
  });
  const made = pattern.map(({ line, from, to, type, isFlat, crease: { stepIdx, imported } }) => {
    const a = line.spot(from), b = line.spot(to);
    return { u1: a.u, v1: a.v, u2: b.u, v2: b.v, type, ...(isFlat ? { isFlat } : {}), ...(stepIdx === undefined ? {} : { stepIdx }), ...(imported ? { imported } : {}) };
  });
  made.sort((a, b) => !!b.isFlat - !!a.isFlat); // (what is folded is drawn over what lies open)
  PATTERNS.set(faces, { creases, pattern: made });
  return made;
}

/** How many lines of a pattern are valleys, how many are mountains, and how many lie open again. */
export function countCreases(pattern) {
  const folded = pattern.filter(c => !c.isFlat), mountains = folded.filter(c => c.type === 'mountain').length;
  return { valleys: folded.length - mountains, mountains, flats: pattern.length - folded.length };
}

/**
 * The folded sheet as one net: its corners { u, v, p }, its edges { a, b, faces, bend, way } between them and each sheet
 * as a ring of corners, counterclockwise on the front of the paper. Where the paper was cut (`isCut`) and lies apart,
 * the two sides have corners of their own.
 */
export function netOfSheets(faces, isCut = false) {
  const corners = [], edges = new Map(), sheets = [], rings = [];
  const cornerAt = ({ u, v }, p) => {
    let i = corners.findIndex(c => Math.hypot(c.u - u, c.v - v) < BESIDE && (!isCut || dist(c.p, p) < 0.02));
    if (i < 0) i = corners.push({ u, v, p }) - 1;
    return i;
  };
  for (const f of faces) {
    if (f.uvs?.length !== f.pts.length) continue;
    const ring = f.uvs.map((q, i) => cornerAt(q, f.pts[i])).filter((c, i, list) => c !== list[(i + 1) % list.length]);
    if (new Set(ring).size < 3) continue; // (a sliver nobody can see)
    sheets.push(f);
    rings.push(turnsLeft(f.uvs) ? ring : ring.reverse());
  }
  // A corner of the neighbour in the middle of an edge is a corner of this sheet as well
  const whole = rings.map(ring => ring.flatMap((i, k) => {
    const a = corners[i], b = corners[ring[(k + 1) % ring.length]], L = Math.hypot(b.u - a.u, b.v - a.v), x = (b.u - a.u) / L, y = (b.v - a.v) / L;
    const between = corners.map((c, j) => ({ j, c, t: (c.u - a.u) * x + (c.v - a.v) * y })).filter(({ c, t }) => t > BESIDE && t < L - BESIDE
      && Math.abs((c.v - a.v) * x - (c.u - a.u) * y) < BESIDE && (!isCut || dist(c.p, add(a.p, scale(sub(b.p, a.p), t / L))) < 0.02));
    return [i, ...between.sort((p, q) => p.t - q.t).map(q => q.j)];
  }));
  whole.forEach((ring, n) => ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length], key = a < b ? `${a} ${b}` : `${b} ${a}`;
    if (!edges.has(key)) edges.set(key, { a: Math.min(a, b), b: Math.max(a, b), faces: [] });
    edges.get(key).faces.push(n);
  }));
  const least = foldedFrom(faces);
  for (const e of edges.values()) {
    const [f, g] = e.faces.map(i => sheets[i]);
    e.bend = g ? bendBetween(f, g) : null;
    e.way = g ? wayBetween(f, g, least) : null;
  }
  return { corners, edges: [...edges.values()], rings: whole, sheets };
}
