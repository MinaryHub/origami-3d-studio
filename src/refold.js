// ============================================================================
// refold.js — A fold in the middle of a work was put right: the ones after it are
//             made again, each onto the corners and edges it was laid on before
// ============================================================================

import { materialPointAt, twinCreases } from './handFold.js';
import { compilePlanarTimeline, wanderingCreases } from './planarEngine.js';

const PLAIN_FOLDS = new Set(['valley', 'mountain', 'precrease']);
const flatGap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const sheetGap = (p, q) => Math.hypot(p.u - q.u, p.v - q.v);
const uvMiddle = (uvs) => ({ u: uvs.reduce((s, q) => s + q.u, 0) / uvs.length, v: uvs.reduce((s, q) => s + q.v, 0) / uvs.length });

/** How far along the segment from a to b is this spot of the open sheet? null if it is not on it. */
function shareAlong(p, a, b) {
  const du = b.u - a.u, dv = b.v - a.v, L2 = du * du + dv * dv;
  if (L2 < 1e-10) return null;
  const k = ((p.u - a.u) * du + (p.v - a.v) * dv) / L2;
  return k > -1e-4 && k < 1 + 1e-4 && Math.hypot(a.u + du * k - p.u, a.v + dv * k - p.v) < 1e-4 ? k : null;
}

const isOnPiece = (uvs, p) => {
  let isIn = false, isBy = false;
  for (let i = 0, j = uvs.length - 1; i < uvs.length; j = i++) {
    const a = uvs[j], b = uvs[i];
    if ((b.v > p.v) !== (a.v > p.v) && p.u < ((a.u - b.u) * (p.v - b.v)) / (a.v - b.v) + b.u) isIn = !isIn;
    const du = b.u - a.u, dv = b.v - a.v, k = Math.max(0, Math.min(1, ((p.u - a.u) * du + (p.v - a.v) * dv) / (du * du + dv * dv || 1)));
    isBy ||= Math.hypot(a.u + du * k - p.u, a.v + dv * k - p.v) < 1e-3;
  }
  return isIn || isBy;
};

/** From places on the table to spots of the sheet, were it one with this piece for ever on, and back. null: it stands upright. */
function pieceFrame({ pts, uvs }) {
  let most = 1e-9, at = null;
  for (let i = 1; i < uvs.length - 1; i++) {
    for (let k = i + 1; k < uvs.length; k++) {
      const det = (uvs[i].u - uvs[0].u) * (uvs[k].v - uvs[0].v) - (uvs[k].u - uvs[0].u) * (uvs[i].v - uvs[0].v);
      if (Math.abs(det) > most) { most = Math.abs(det); at = [i, k, det]; }
    }
  }
  if (!at) return null;
  const [i, k, det] = at, [O, P, Q] = [pts[0], pts[i], pts[k]], [o, p, q] = [uvs[0], uvs[i], uvs[k]];
  const perU = { x: ((P.x - O.x) * (q.v - o.v) - (Q.x - O.x) * (p.v - o.v)) / det, y: ((P.y - O.y) * (q.v - o.v) - (Q.y - O.y) * (p.v - o.v)) / det };
  const perV = { x: ((Q.x - O.x) * (p.u - o.u) - (P.x - O.x) * (q.u - o.u)) / det, y: ((Q.y - O.y) * (p.u - o.u) - (P.y - O.y) * (q.u - o.u)) / det };
  const size = perU.x * perV.y - perU.y * perV.x;
  if (Math.abs(size) < 1e-9) return null;
  return {
    up: Math.sign(size), turn: Math.atan2(perU.y, perU.x),
    place: ({ u, v }) => ({ x: O.x + perU.x * (u - o.u) + perV.x * (v - o.v), y: O.y + perU.y * (u - o.u) + perV.y * (v - o.v) }),
    spot: ({ x, y }) => ({ u: o.u + ((x - O.x) * perV.y - (y - O.y) * perV.x) / size, v: o.v + ((y - O.y) * perU.x - (x - O.x) * perU.y) / size }),
  };
}

/**
 * The pieces of a folded sheet, their corners and sides called after the lines they lie on – the sides of the sheet and the
 * folds: so they are known again on a sheet where one of those folds runs differently.
 */
function namedPieces({ faces, creases }, nameOf) {
  const at = (u, v) => ({ u, v }), lines = [
    { name: 'u0', a: at(0, 0), b: at(0, 1) }, { name: 'u1', a: at(1, 0), b: at(1, 1) },
    { name: 'v0', a: at(0, 0), b: at(1, 0) }, { name: 'v1', a: at(0, 1), b: at(1, 1) },
    ...creases.map(({ u1, v1, u2, v2, stepIdx }) => ({ name: nameOf(stepIdx), a: at(u1, v1), b: at(u2, v2) })),
  ];
  const through = (...spots) => new Set(lines.filter(({ a, b }) => spots.every(p => shareAlong(p, a, b) !== null)).map(({ name }) => name));
  return faces.map(({ pts, uvs, layer }) => {
    const sides = uvs.map((uv, i) => through(uv, uvs[(i + 1) % uvs.length]));
    return { pts, uvs, layer, frame: pieceFrame({ pts, uvs }), sides, corners: uvs.map(uv => through(uv)), around: new Set(sides.flatMap(s => [...s])) };
  });
}

/** How much two sets of names have in common, 0…1. */
function likeness(a, b) {
  let both = 0;
  for (const name of a) both += b.has(name);
  return both ? both / (a.size + b.size - both) : 0;
}

const bestOf = (list, worth) => list.reduce((top, item, i) => { const w = worth(item, i); return top && top.w >= w ? top : { w, item, i }; }, null);

/** What part each corner of a piece has in a spot on it. */
function cornerShares(p, ring) {
  const n = ring.length, gaps = ring.map(q => sheetGap(p, q)), at = gaps.findIndex(gap => gap < 1e-6);
  if (at >= 0) return ring.map((_, i) => +(i === at));
  for (let i = 0; i < n; i++) {
    const k = shareAlong(p, ring[i], ring[(i + 1) % n]);
    if (k !== null) return ring.map((_, j) => (j === i ? 1 - k : j === (i + 1) % n ? k : 0));
  }
  const half = ring.map((a, i) => {
    const b = ring[(i + 1) % n], [au, av, bu, bv] = [a.u - p.u, a.v - p.v, b.u - p.u, b.v - p.v];
    return Math.tan(Math.atan2(au * bv - bu * av, au * bu + av * bv) / 2);
  });
  const parts = ring.map((_, i) => (half[(i + n - 1) % n] + half[i]) / gaps[i]), sum = parts.reduce((s, x) => s + x, 0);
  return parts.map(x => x / sum);
}

/** Which piece of the paper now is which of those there were: → { piece, corner(i), side(i), spot(uv) }, the counterparts on it (−1: it is no more). */
function pieceFinder(now) {
  const known = new Map();
  return (was) => {
    if (known.has(was)) return known.get(was);
    const { uvs, corners, sides, around, frame } = was, isSame = (q) => q.uvs.length === uvs.length && q.uvs.every((uv, i) => sheetGap(uv, uvs[i]) < 1e-6);
    let piece = now.find(isSame), found;
    if (piece) found = { piece, corner: (i) => i, side: (i) => i, spot: (uv) => uv };
    else {
      const c = uvMiddle(uvs), probes = [c, ...uvs.map(q => uvMiddle([c, q]))];
      // (it lies with the same side up, and is hardly turned)
      const liesAlike = (q) => (frame && q.frame ? (frame.up === q.frame.up) + Math.cos(frame.turn - q.frame.turn) / 2 : 0);
      piece = bestOf(now, q => likeness(around, q.around) + liesAlike(q) + probes.filter(p => isOnPiece(q.uvs, p)).length / probes.length).item;
      const own = piece.uvs, mid = (ring, i) => uvMiddle([ring[i], ring[(i + 1) % ring.length]]);
      const to = uvs.map((uv, i) => bestOf(own, (q, k) => likeness(corners[i], piece.corners[k]) - sheetGap(uv, q) / 2).i);
      // (cut with scissors it is called after nothing: then only one at the same place is the same)
      const isIt = (names, others, gap) => (names.size ? likeness(names, others) > 0 : gap < 0.03);
      found = {
        piece, corner: (i) => (isIt(corners[i], piece.corners[to[i]], sheetGap(uvs[i], own[to[i]])) ? to[i] : -1),
        side: (i) => {
          const gap = (k) => sheetGap(mid(uvs, i), mid(own, k)), { i: k } = bestOf(own, (_, j) => 2 * likeness(sides[i], piece.sides[j]) - gap(j) / 2);
          return isIt(sides[i], piece.sides[k], gap(k)) ? k : -1;
        },
        spot: (uv) => cornerShares(uv, uvs).reduce((s, part, i) => ({ u: s.u + part * own[to[i]].u, v: s.v + part * own[to[i]].v }), { u: 0, v: 0 }),
      };
    }
    known.set(was, found);
    return found;
  };
}

// Lines on the table: a point, and the way it runs
const lineThrough = (a, b) => { const L = flatGap(a, b); return { x: a.x, y: a.y, dx: (b.x - a.x) / L, dy: (b.y - a.y) / L }; };
const besideLine = (p, { x, y, dx, dy }) => (p.y - y) * dx - (p.x - x) * dy;
const overLine = (p, ln) => { const off = 2 * besideLine(p, ln); return { x: p.x + off * ln.dy, y: p.y - off * ln.dx }; };
const creaseBetween = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dx: -(b.y - a.y) / flatGap(a, b), dy: (b.x - a.x) / flatGap(a, b) });

/** The line that lays the one line on the other: of the two there are the one that runs more like `way`. */
function betweenLines(p, q, way) {
  const turn = p.dx * q.dy - p.dy * q.dx, s = p.dx * q.dx + p.dy * q.dy < 0 ? -1 : 1;
  if (Math.abs(turn) < 2e-3) {
    const off = besideLine(q, p) / 2;
    return { x: p.x - p.dy * off, y: p.y + p.dx * off, dx: p.dx, dy: p.dy };
  }
  const k = ((q.x - p.x) * q.dy - (q.y - p.y) * q.dx) / turn, at = { x: p.x + p.dx * k, y: p.y + p.dy * k };
  const along = [{ x: p.dx + s * q.dx, y: p.dy + s * q.dy }, { x: p.dx - s * q.dx, y: p.dy - s * q.dy }].map(({ x, y }) => ({ dx: x / Math.hypot(x, y), dy: y / Math.hypot(x, y) }));
  const [a, b] = along.map(d => Math.abs(d.dx * way.dx + d.dy * way.dy));
  return { ...at, ...along[a >= b ? 0 : 1] };
}

/**
 * What a fold was laid on when it was made: corners that came to lie on corners or on edges, edges that came to lie along
 * edges, corners the crease runs through. `then`: the pieces before it, `after`: the faces after it.
 */
function whatItMet(crease, then, after, held) {
  const goes = { corners: [], sides: [] }, stays = { corners: [], sides: [] }, met = [];
  // What the fingers were on: a corner, or else a side
  const ring = held.of.uvs, inHand = bestOf(ring, q => -sheetGap(q, held.uv)), isCorner = inHand.w > -0.06;
  const sideInHand = isCorner ? -1 : ring.findIndex((q, i) => { const r = ring[(i + 1) % ring.length], k = [q, r].map(p => sheetGap(p, held.uv)); return k[0] + k[1] - sheetGap(q, r) < 0.01; });
  for (const { pts, uvs } of after) {
    const c = uvMiddle(uvs), of = then.find(q => q.frame && isOnPiece(q.uvs, c));
    if (!of) continue;
    const at = uvs.map(of.frame.place), isMoved = at.some((p, i) => flatGap(p, pts[i]) > 1e-3);
    if (isMoved && !at.every((p, i) => flatGap(overLine(p, crease), pts[i]) < 2e-3)) continue; // (another crease of the same fold)
    const { corners, sides } = isMoved ? goes : stays;
    uvs.forEach((uv, i) => {
      const next = (i + 1) % uvs.length, corner = of.uvs.findIndex(q => sheetGap(q, uv) < 1e-4);
      if (corner >= 0) corners.push({ of, i: corner, at: pts[i], weight: of === held.of && isCorner && corner === inHand.i ? 3 : 1 });
      if (corner >= 0 && isMoved && flatGap(at[i], pts[i]) < 6e-3) met.push({ kind: 'through', on: { of, i: corner }, weight: 1 });
      if (flatGap(pts[i], pts[next]) < 0.05) return;
      const side = of.uvs.findIndex((q, k) => [uv, uvs[next]].every(r => shareAlong(r, q, of.uvs[(k + 1) % of.uvs.length]) !== null));
      if (side >= 0) sides.push({ of, i: side, a: pts[i], b: pts[next], ln: lineThrough(pts[i], pts[next]), weight: of === held.of && (side === sideInHand || (isCorner && [uv, uvs[next]].some(q => sheetGap(q, inHand.item) < 1e-4))) ? 3 : 1 });
    });
  }
  const isAlong = (ln, ...them) => them.every(p => Math.abs(besideLine(p, ln)) < 6e-3), along = ({ a, ln }, p) => (p.x - a.x) * ln.dx + (p.y - a.y) * ln.dy;
  for (const m of goes.corners) {
    const on = stays.corners.filter(n => flatGap(m.at, n.at) < 0.01);
    for (const n of on) met.push({ kind: 'corner', from: m, on: n, weight: 2 * m.weight });
    if (on.length || isAlong(crease, m.at)) continue;
    for (const s of stays.sides) {
      const k = along(s, m.at) / flatGap(s.a, s.b);
      if (!(k > 0 && k < 1 && isAlong(s.ln, m.at))) continue;
      const ends = [s.i, (s.i + 1) % s.of.uvs.length].map(e => s.of.frame.place(s.of.uvs[e])), share = flatGap(ends[0], m.at) / flatGap(...ends);
      const isPart = [1 / 2, 1 / 3, 2 / 3, 1 / 4, 3 / 4].some(q => Math.abs(q - share) < 0.004);
      // (whatever is folded back along an edge touches that edge: this tells nothing, unless it is the middle, say)
      if (isPart || !isAlong(s.ln, overLine(m.at, crease))) met.push({ kind: 'touch', from: m, on: s, share, weight: m.weight * (isPart ? 1.5 : 1) });
    }
  }
  for (const m of goes.sides) {
    // (folded back along itself: the crease runs square to it)
    if (isAlong(m.ln, overLine(m.a, crease), overLine(m.b, crease))) { met.push({ kind: 'square', on: m, weight: m.weight }); continue; }
    for (const s of stays.sides) {
      const [p, q] = [along(m, s.a), along(m, s.b)];
      if (isAlong(m.ln, s.a, s.b) && Math.min(flatGap(m.a, m.b), Math.max(p, q)) - Math.max(0, Math.min(p, q)) > 0.03) met.push({ kind: 'edge', from: m, on: s, weight: 2 * m.weight });
    }
  }
  return met;
}

/**
 * The lines along which such a fold can be made on the paper there is now, those first that lay the most of it where it was laid.
 * `held`: { uv, of } the spot in the hand and its piece, as they were, `hand`: their counterparts, `twins`: creases like that of its counterpart.
 */
function creasesAnew(fold, then, after, held, hand, find, twins) {
  const [a0, b0] = [fold.p1, fold.p2].map(([x, y]) => ({ x, y })), crease = lineThrough(a0, b0);
  // Nothing to go by: it stays where it is on the piece in the hand
  const carry = (p) => hand.of.frame.place(held.of.frame.spot(p)), [a, b] = [a0, b0].map(carry), alone = lineThrough(a, b), S = hand.of.frame.place(hand.uv);
  const corner = ({ of, i }) => { const { piece, corner: to } = find(of), k = to(i); return k < 0 ? null : piece.frame && piece.frame.place(piece.uvs[k]); };
  const side = ({ of, i }) => { const { piece, side: to } = find(of), k = to(i); return k < 0 ? null : piece.frame && [piece.uvs[k], piece.uvs[(k + 1) % piece.uvs.length]].map(piece.frame.place); };
  const seen = new Set(), laid = [];
  for (const { kind, from, on, share, weight } of whatItMet(crease, then, after, held)) {
    let m = null;
    if (kind === 'through') m = { on: corner(on) };
    else if (kind === 'square') { const s = side(on); m = { on: s && lineThrough(...s) }; }
    else if (kind === 'corner') m = { from: corner(from), on: corner(on) };
    else if (kind === 'touch') {
      const s = side(on);
      m = { from: corner(from), on: s && { x: s[0].x + (s[1].x - s[0].x) * share, y: s[0].y + (s[1].y - s[0].y) * share } };
    } else { const [p, q] = [side(from), side(on)]; m = { from: p, on: q && lineThrough(...q) }; }
    if (!m.on || m.from === null) continue;
    const key = kind + JSON.stringify([m.from, m.on], (_, v) => (typeof v === 'number' ? Math.round(v * 500) : v));
    if (seen.has(key)) continue;
    seen.add(key);
    laid.push({ kind, weight, ...m });
  }
  const ways = [{ ln: alone }, ...twins.map(ln => ({ ln, extra: 10 }))] /* (a pair stays a pair) */, through = laid.filter(m => m.kind === 'through').map(m => m.on);
  for (const { kind, from, on } of laid) {
    if ((kind === 'corner' || kind === 'touch') && flatGap(from, on) > 0.03) ways.push({ ln: creaseBetween(from, on) });
    if (kind === 'edge') ways.push({ ln: betweenLines(lineThrough(...from), on, alone) });
    if (kind === 'square') for (const p of [S, ...through]) ways.push({ ln: { ...alone, ...(p === S ? {} : p), dx: -on.dy, dy: on.dx } });
  }
  through.forEach((p, i) => {
    ways.push({ ln: { ...alone, x: p.x, y: p.y } });
    for (const q of through.slice(i + 1)) if (flatGap(p, q) > 0.2) ways.push({ ln: lineThrough(p, q) });
  });
  const holds = ({ kind, from, on }, ln) => {
    if (kind === 'through') return Math.abs(besideLine(on, ln)) < 8e-3;
    if (kind === 'square') return Math.abs(on.dx * ln.dx + on.dy * ln.dy) < 8e-3;
    if (kind === 'edge') return from.every(p => Math.abs(besideLine(overLine(p, ln), on)) < 8e-3);
    return flatGap(overLine(from, ln), on) < 0.012;
  };
  const sign = Math.sign(besideLine(held.of.frame.place(held.uv), crease)) || 1, out = [];
  for (const { ln: way, extra = 0 } of ways) {
    const ln = way.dx * alone.dx + way.dy * alone.dy < 0 ? { ...way, dx: -way.dx, dy: -way.dy } : way;
    if (![ln.x, ln.y, ln.dx, ln.dy].every(Number.isFinite) || besideLine(S, ln) * sign < 0.02) continue;
    const turn = Math.abs(ln.dx * alone.dy - ln.dy * alone.dx), off = Math.abs(besideLine(S, ln) - besideLine(S, alone));
    if (turn < 0.5 && off < 0.5) out.push({ ln, astray: turn + off, worth: extra + laid.reduce((sum, m) => sum + (holds(m, ln) ? m.weight : 0), 0) });
  }
  out.sort((p, q) => q.worth - p.worth || p.astray - q.astray);
  const isLike = (p, q) => Math.abs(p.dx * q.dy - p.dy * q.dx) < 4e-3 && Math.abs(besideLine(S, p) - besideLine(S, q)) < 4e-3;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, half = flatGap(a, b) / 2;
  // (one that keeps far less than the first is no longer that fold)
  return out.filter(({ ln, worth }, i) => worth >= out[0].worth * 0.6 && !out.slice(0, i).some(q => isLike(q.ln, ln))).map(({ ln }) => {
    const at = (mid.x - ln.x) * ln.dx + (mid.y - ln.y) * ln.dy, put = (k) => [ln.x + ln.dx * (at + k), ln.y + ln.dy * (at + k)];
    return [put(-half), put(half)];
  });
}

/** One fold laid anew, the likeliest first, with what it says about the paper in the hand. `then`, `now`: { faces, pieces }. */
function foldAnew(fold, then, now, after, done) {
  const { p1, p2, heldUV, seedPoint, targetLayer, heldWith } = fold, crease = lineThrough({ x: p1[0], y: p1[1] }, { x: p2[0], y: p2[1] });
  const onLayer = (q) => !Number.isFinite(targetLayer) || Math.abs(q.layer - targetLayer) < 0.01, pieceAt = (list, uv, isIt = () => true) => list.find(q => q.frame && isIt(q) && isOnPiece(q.uvs, uv));
  const whereSeeded = seedPoint && then.pieces.find(q => q.frame && onLayer(q) && isOnPiece(q.uvs, q.frame.spot({ x: seedPoint[0], y: seedPoint[1] })));
  // What was in the hand: the spot itself, or the corner farthest beyond the crease
  let uv = heldUV && { u: heldUV[0], v: heldUV[1] }, of = uv && (pieceAt(then.pieces, uv, q => q === whereSeeded) || pieceAt(then.pieces, uv, onLayer) || pieceAt(then.pieces, uv));
  if (!uv) {
    let far = 0;
    for (const f of after) {
      const c = uvMiddle(f.uvs), q = pieceAt(then.pieces, c);
      if (!q) continue;
      f.uvs.forEach((spot, i) => {
        const at = q.frame.place(spot), off = Math.abs(besideLine(at, crease));
        if (flatGap(at, f.pts[i]) > 1e-3 && off > far) { far = off; uv = uvMiddle([spot, spot, spot, spot, spot, spot, spot, spot, spot, c]); of = q; }
      });
    }
  }
  if (!of) return null;
  const held = { uv, of }, own = now.find(of), hand = { uv: own.spot(uv), of: own.piece };
  if (!hand.of.frame) return null;
  // Was it the counterpart of an earlier one, a second ear like the first?
  const twins = [], S = of.frame.place(uv), SNow = hand.of.frame.place(hand.uv);
  for (const { was, is } of done) {
    const isIt = twinCreases(S, of, [was]).some(({ a, b }) => Math.abs(besideLine(a, crease)) + Math.abs(besideLine(b, crease)) < 0.012);
    if (isIt) twins.push(...twinCreases(SNow, hand.of, [is]).map(({ a, b }) => lineThrough(a, b)));
  }
  // (a spot that is still on the like piece stays where it was)
  const spotNow = (p, q) => { const { piece, spot } = now.find(q), to = isOnPiece(piece.uvs, p) ? p : spot(p); return [to.u, to.v]; };
  const like = { ...fold };
  if (heldUV) like.heldUV = spotNow(uv, of);
  if (heldWith) {
    like.heldWith = heldWith.map(([u, v]) => {
      const q = pieceAt(then.pieces, { u, v });
      return q ? spotNow({ u, v }, q) : [u, v];
    });
  }
  if (seedPoint || Number.isFinite(targetLayer)) {
    const from = whereSeeded || pieceAt(then.pieces, uv, onLayer) || of, { piece, spot } = now.find(from);
    if (Number.isFinite(targetLayer)) like.targetLayer = piece.layer;
    const seed = seedPoint && { x: seedPoint[0], y: seedPoint[1] }, isStill = seed && piece.frame && isOnPiece(piece.uvs, piece.frame.spot(seed));
    const at = isStill ? seed : seed && whereSeeded && piece.frame ? piece.frame.place(spot(from.frame.spot(seed))) : SNow;
    if (seedPoint) like.seedPoint = [at.x, at.y, ...seedPoint.slice(2)];
  }
  const isNear = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9;
  return creasesAnew(fold, then.pieces, after, held, hand, now.find, twins).map(([a, b]) => (isNear(a, p1) && isNear(b, p2) ? { ...like, p1, p2 } : { ...like, p1: a, p2: b }));
}

/** A flap that was turned to another place together with its crease: by as much, from where that crease runs now. */
function turnAnew(step, then, now) {
  const [q1, q2] = step.hinge.map(([x, y]) => ({ x, y })), uv = { u: step.heldUV[0], v: step.heldUV[1] }, of = then.pieces.find(q => q.frame && isOnPiece(q.uvs, uv));
  if (!of) return null;
  const { piece, spot } = now.find(of), mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), to = spot(uv);
  const near = piece.frame && piece.frame.place(spot(of.frame.spot(mid(q1, q2))));
  const found = near && bestOf(wanderingCreases(now.faces, now.pieces.indexOf(piece)), ({ ends }) => -flatGap(mid(...ends), near));
  if (!found || found.w < -0.5) return null;
  const old = lineThrough(q1, q2), way = lineThrough(...found.item.ends), s = old.dx * way.dx + old.dy * way.dy < 0 ? -1 : 1, [h1, h2] = s > 0 ? found.item.ends : [...found.item.ends].reverse();
  const c = s * (old.dx * way.dx + old.dy * way.dy), t = s * (old.dx * way.dy - old.dy * way.dx), from = mid(q1, q2), on = mid(h1, h2);
  const put = ([x, y]) => [on.x + (x - from.x) * c - (y - from.y) * t, on.y + (x - from.x) * t + (y - from.y) * c];
  return { hinge: [[h1.x, h1.y], [h2.x, h2.y]], p1: put(step.p1), p2: put(step.p2), heldUV: [to.u, to.v] };
}

const liesFlat = (faces) => faces.every(f => f.pts.every(p => Math.abs(p.z || 0) < 1e-3));

/** How much of the sheet changes its place in this step, in shares of the whole. */
function paperMoved(before, after) {
  let sum = 0;
  for (const { pts, uvs } of after) {
    const at = materialPointAt(before, uvMiddle(uvs)), to = ['x', 'y', 'z'].map(k => pts.reduce((s, p) => s + (p[k] || 0), 0) / pts.length);
    if (at && Math.hypot(at.x - to[0], at.y - to[1], (at.z || 0) - to[2]) < 1e-3) continue;
    sum += Math.abs(uvs.reduce((s, q, i) => { const r = uvs[(i + 1) % uvs.length]; return s + q.u * r.v - r.u * q.v; }, 0)) / 2;
  }
  return sum;
}

/**
 * The first `n` of these `steps` are folded differently now: `changed`. Folds the others again on top of them, each onto the
 * corners and edges it was laid on before, as far as that goes. Returns the steps there are then, and how many were `left` out.
 * Goes on step by step, for in a thick stack it takes a while.
 */
export function* seekRestAnew(paper, steps, n, changed) {
  const bare = ({ note, was, label, labelEn, labelKo, targetFoldId, ...step }) => JSON.stringify(step);
  // Which step is which: the ones that are alike, and the one that is left on both sides
  const isNow = new Map(), free = changed.map((_, i) => i);
  steps.slice(0, n).forEach((step, i) => {
    const k = free.findIndex(j => bare(changed[j]) === bare(step));
    if (k >= 0) isNow.set(i, free.splice(k, 1)[0]);
  });
  const lost = steps.slice(0, n).map((_, i) => i).filter(i => !isNow.has(i));
  if (lost.length === 1 && free.length === 1) isNow.set(lost[0], free[0]);
  const old = compilePlanarTimeline(paper, steps).compiledSteps, blank = compilePlanarTimeline(paper, []).finalState;
  const nameNow = (i) => `#${i}`, nameThen = (i) => (isNow.has(i) ? `#${isNow.get(i)}` : `then ${i}`), before = (list, i) => (i > 0 ? list[i - 1].endState : blank);
  let out = [...changed], made = compilePlanarTimeline(paper, out).compiledSteps;
  const plain = (list, i) => {
    const { p1, p2, side, heldUV, type, angleDeg = 180 } = list[i].step, { faces } = before(list, i);
    if (!PLAIN_FOLDS.has(type) || !p1 || !p2 || angleDeg < 170 || !liesFlat(faces)) return null;
    return { faces, p1: { x: p1[0], y: p1[1], z: 0 }, p2: { x: p2[0], y: p2[1], z: 0 }, side, from: heldUV && materialPointAt(faces, { u: heldUV[0], v: heldUV[1] }) };
  };
  /** The forms that this step can take on the paper there is now, the likeliest first. */
  const formsOf = (i, base, sheet) => {
    const { was, ...step } = steps[i], folds = step.folds || (step.p1 && step.p2 && step.type !== 'cut' ? [step] : []);
    let like = step;
    if (Number.isFinite(step.targetFoldId)) {
      const id = Math.floor(step.targetFoldId);
      if (!isNow.has(id)) return [];
      like = { ...step, targetFoldId: isNow.get(id) + (step.targetFoldId % 1) };
    }
    if (!folds.length || step.planeNormal || !liesFlat(base.faces) || !liesFlat(sheet.faces)) return [like];
    const then = { pieces: namedPieces(base, nameThen) }, pieces = namedPieces(sheet, nameNow), now = { faces: sheet.faces, pieces, find: pieceFinder(pieces) }, done = [];
    if (step.type === 'reangle') {
      const turned = turnAnew(step, then, now);
      return turned ? [{ ...like, ...turned }] : [];
    }
    for (let k = Math.max(0, i - 6); k < i; k++) {
      const had = isNow.has(k) && plain(old, k), is = had && plain(made, isNow.get(k));
      if (is) done.unshift({ was: had, is });
    }
    // (paper that was opened again at once, or left standing: where was it, or would it be, folded down?)
    const { angleDeg = 180 } = step, isDown = step.type !== 'precrease' && [step, ...folds].every(q => Math.abs(q.angleDeg ?? angleDeg) > 179);
    const down = !isDown && { ...step, type: step.type !== 'precrease' ? step.type : step.foldDir === 'mountain' ? 'mountain' : 'valley', angleDeg: 180, ...(step.folds ? { folds: folds.map(q => ({ ...q, angleDeg: 180 })) } : {}) };
    const after = (down ? compilePlanarTimeline(paper, [...steps.slice(0, i), down]).finalState : old[i].endState).faces;
    const anew = folds.map(fold => foldAnew(fold, then, now, after, done));
    if (anew.some(q => !q?.length)) return [];
    if (step.folds) return [{ ...like, folds: anew.map(q => q[0]) }];
    const { targetFoldId } = like;
    return anew[0].slice(0, 5).map(q => ({ ...like, ...q, ...(targetFoldId === undefined ? {} : { targetFoldId }) }));
  };
  for (let i = n; i < steps.length; i++) {
    const base = before(old, i), sheet = before(made, made.length), had = ['flip', 'rotate'].includes(steps[i].type) ? 0 : paperMoved(base.faces, old[i].endState.faces);
    let next = null;
    for (const form of formsOf(i, base, sheet)) {
      yield;
      const tried = compilePlanarTimeline(paper, [...out, form]).compiledSteps, own = tried[tried.length - 1], has = paperMoved(sheet.faces, own.endState.faces);
      if ((own.blocked && !old[i].blocked) || (had > 1e-4 && (has < had * 0.4 || has > had * 2.5 + 0.02))) continue;
      const { was, ...step } = steps[i];
      next = JSON.stringify(form) === JSON.stringify(step) ? steps[i] : form;
      made = tried;
      break;
    }
    if (!next) break;
    isNow.set(i, out.length);
    out = [...out, next];
    yield;
  }
  return { steps: out, left: steps.length - n - (out.length - changed.length) };
}

/** Is this the same fold once more, only made a little differently: with the same corner in the hand, along a crease that runs alike? */
export function isLikeFold(a, b) {
  const [p, q] = [a, b].map(step => step.folds?.[0] || step);
  if (!p.p1 || !q.p1) return a.type === b.type;
  if (p.heldUV && q.heldUV) return Math.hypot(p.heldUV[0] - q.heldUV[0], p.heldUV[1] - q.heldUV[1]) < 0.12;
  const [k, l] = [p, q].map(({ p1, p2 }) => lineThrough({ x: p1[0], y: p1[1] }, { x: p2[0], y: p2[1] })), mid = { x: (q.p1[0] + q.p2[0]) / 2, y: (q.p1[1] + q.p2[1]) / 2 };
  return Math.abs(k.dx * l.dy - k.dy * l.dx) < 0.35 && Math.abs(besideLine(mid, k)) < 0.3;
}

/** The same at one go. */
export function foldRestAnew(...work) {
  const seek = seekRestAnew(...work);
  let now = seek.next();
  while (!now.done) now = seek.next();
  return now.value;
}
