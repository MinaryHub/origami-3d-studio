// ============================================================================
// pleats.js — Paper folded to and fro in parallel pleats, and how it is pulled open:
//             lying on the table in ridges, standing like a folding screen, or spread as a fan
// ============================================================================
import { v3, add, sub, scale, dot, cross, norm, lerp3, rotateAroundAxis, splitPolygonByPlane } from './math3d.js';
import { frontOfSheet } from './creasePattern.js';
import { levelOf } from './pockets.js';

/** How far a hand-made crease may be off the straight line it should be. */
const PLEAT_OFF = 0.012;
/** What remains at the end of the paper makes a strip of its own if it is wider than this part of one. */
const PLEAT_REST = 0.25;

/** The strips of a flat paper from the bottom of the stack up, if all its folds across `d` are pleats: { d, q, strips: [{ sheets, from, to }] } or null. */
function stripsAcross(d, sheets, seams) {
  const q = v3(-d.y, d.x, 0), off = (p) => dot(p, q), id = sheets.map((_, i) => i), root = (i) => (id[i] === i ? i : (id[i] = root(id[i])));
  const isPleat = ({ isFold, a, b, len }) => isFold && Math.abs(off(a) - off(b)) < Math.min(PLEAT_OFF, len * 0.03 + 1e-4);
  // What hangs together otherwise, or lies open again, moves as one
  for (const s of seams) if (!isPleat(s)) id[root(s.i)] = root(s.j);
  const bodies = new Map(), links = new Map();
  sheets.forEach((_, i) => { const r = root(i); if (!bodies.has(r)) { bodies.set(r, []); links.set(r, new Map()); } bodies.get(r).push(i); });
  for (const s of seams) {
    if (!isPleat(s)) continue;
    const [m, n] = [root(s.i), root(s.j)];
    if (m === n) return null;
    for (const [here, there] of [[m, n], [n, m]]) links.get(here).set(there, [...(links.get(here).get(there) || []), off(s.a), off(s.b)]);
  }
  // One after the other they have to make a chain …
  const ends = [...bodies.keys()].filter(r => links.get(r).size === 1), chain = [], lines = [];
  if (bodies.size < 2 || ends.length !== 2) return null;
  for (let at = ends[0], last = null; at !== undefined;) {
    chain.push({ sheets: bodies.get(at) });
    const next = [...links.get(at).keys()].filter(r => r !== last);
    if (next.length > 1 || chain.length > bodies.size) return null;
    if (next.length) lines.push(links.get(at).get(next[0]));
    [last, at] = [at, next[0]];
  }
  if (chain.length < bodies.size || lines.some(line => Math.max(...line) - Math.min(...line) > 2 * PLEAT_OFF)) return null;
  // … each over the one before. A hem along the first or the last one stays pressed on it
  const levels = ({ sheets: own }) => own.map(i => levelOf(sheets[i])), isOver = (upper, lower) => Math.min(...levels(upper)) > Math.max(...levels(lower)) + 0.25;
  const creases = lines.map(line => line.reduce((sum, v) => sum + v, 0) / line.length), turnRound = () => { chain.reverse(); creases.reverse(); };
  for (let end = 0; end < 2; end++) {
    if (chain.length > 3 && !isOver(chain[1], chain[0]) !== !isOver(chain[2], chain[1])) {
      chain[1].sheets.push(...chain.shift().sheets);
      creases.shift();
    }
    turnRound();
  }
  if (!isOver(chain[1], chain[0])) turnRound();
  if (chain.some((s, k) => k > 0 && !isOver(s, chain[k - 1]))) return null;
  const strips = chain.map(({ sheets: own }, k) => {
    const offs = own.flatMap(i => sheets[i].pts.map(off)), least = Math.min(...offs), most = Math.max(...offs);
    let from = creases[k - 1], to = creases[k];
    if (k === 0) from = Math.abs(most - to) < Math.abs(least - to) ? least : most;
    if (k === chain.length - 1) to = Math.abs(most - from) < Math.abs(least - from) ? least : most;
    const isWithin = least > Math.min(from, to) - 2 * PLEAT_OFF && most < Math.max(from, to) + 2 * PLEAT_OFF;
    return isWithin && Math.abs(to - from) > 0.02 ? { sheets: own, from, to } : null;
  });
  return strips.every(Boolean) ? { d, q, strips } : null;
}

/** Where flat sheets hang together, and whether they are folded there: `joints` tells for each its neighbours (see jointsOf). */
function seamsAmong(sheets, joints) {
  const isOver = sheets.map(f => frontOfSheet(f).n.z < 0), seams = [];
  joints.forEach((runs, i) => runs.forEach((list, j) => {
    if (j > i) for (const s of list) if (s.len > 1e-3) seams.push({ i, j, ...s, isFold: isOver[i] !== isOver[j] });
  }));
  return seams;
}

/**
 * Of all the sheets of a paper some lie together there (`ids`, their numbers): how many strips hang on the end of the
 * one that goes on (`on`, likewise), folded to and fro along `d`? None (0) if they lie there in any other way.
 */
export function stripsHanging(sheets, joints, ids, on, d) {
  const at = new Map(ids.map((i, k) => [i, k])), own = ids.map(i => sheets[i]);
  const found = stripsAcross(d, own, seamsAmong(own, ids.map(i => new Map([...joints[i]].flatMap(([j, list]) => (at.has(j) ? [[at.get(j), list]] : []))))));
  if (!found) return 0;
  const { strips } = found, isOn = (s) => on.every(i => s.sheets.includes(at.get(i)));
  return isOn(strips[0]) || isOn(strips[strips.length - 1]) ? strips.length - 1 : 0;
}

/** The strips of a flat paper folded to and fro (see stripsAcross), whichever way its pleats run, or null. */
function pleatedIn(sheets, findJoints) {
  if (sheets.length < 3 || sheets.some(f => f.pts.some(p => Math.abs(p.z || 0) > 1e-3))) return null;
  const seams = seamsAmong(sheets, findJoints(sheets)), tried = [];
  for (const { a, b } of seams.filter(s => s.isFold).sort((s, t) => t.len - s.len)) {
    let d = norm(sub(b, a));
    if (d.y < -0.02 || (d.y <= 0.02 && d.x < 0)) d = scale(d, -1); // (away from who sits there, or to the right)
    if (tried.some(t => Math.abs(cross(t, d).z) < 0.02)) continue;
    tried.push(d);
    const found = stripsAcross(d, sheets, seams);
    if (found?.strips.length > 2) return found;
  }
  return null;
}

/**
 * Paper that has been pleated from one end, twice or more and always as wide: the folds that go on like that until
 * nothing is left of it, [{ type, p1, p2, side }], to the back and to the front by turns. The last strip is as wide
 * as what remains; a mere sliver stays on the one before. Null if there is nothing to go on with.
 */
export function pleatsToCome(sheets, findJoints) {
  const found = pleatedIn(sheets, findJoints);
  if (!found) return null;
  const { d, q, strips } = found, N = strips.length, widths = strips.map(s => Math.abs(s.to - s.from));
  // What is not pleated yet lies at the bottom of the stack or on top of it, and is much wider than the strips
  const isLow = widths[0] > widths[N - 1], rest = strips[isLow ? 0 : N - 1], pile = isLow ? widths.slice(1) : widths.slice(0, -1).reverse(), width = Math.max(...pile);
  // (the very first of them may have become narrower)
  if (Math.min(...pile.slice(0, Math.max(2, pile.length - 1))) < width * 0.92) return null;
  const [from, to] = isLow ? [rest.to, rest.from] : [rest.from, rest.to], way = Math.sign(to - from), count = Math.ceil(Math.abs(to - from) / width - 1 - PLEAT_REST);
  if (count < 1 || count > 40) return null;
  const us = rest.sheets.flatMap(i => sheets[i].pts.map(p => dot(p, d))), ends = [Math.min(...us) - 0.1, Math.max(...us) + 0.1];
  return Array.from({ length: count }, (_, k) => {
    const [p1, p2] = ends.map(u => add(scale(d, u), scale(q, from + way * width * (k + 1)))).map(p => [p.x, p.y]);
    return { type: isLow === (k % 2 === 0) ? 'mountain' : 'valley', p1, p2, side: -way, angleDeg: 180, layerScope: 'all' };
  });
}

/** How far each way of opening goes, as the sine of half the angle between two strips: [shut, as a rule, at most]. */
export const PLEAT_WAYS = { ridges: [0.12, 0.77, 0.97], screen: [0.12, 0.72, 0.95], fan: [0.14, 0.84, 0.84] };

/**
 * Is this flat paper folded to and fro, strip over strip? Returns null if not, else { isEven, strips, shapeOf, between,
 * at, shut }: `shapeOf({ as, open })` is a way to lie or stand open, `between(shape, other, k)` one on the way from
 * one to the other, `shut` the flat paper, and `at(shape)` its sheets. No strip is stretched or bent; only a fan,
 * held together at one end, twists its strips a little, as it does in the hand. (`isOver`: all of it is turned over
 * afterwards, by a flip, and is to rest on the table then, a screen on its feet.)
 */
export function pleatsOf(sheets, findJoints) {
  const found = pleatedIn(sheets, findJoints);
  if (!found) return null;
  const { d, q, strips } = found, N = strips.length, widths = strips.map(s => Math.abs(s.to - s.from)), upTo = [0];
  for (const w of widths) upTo.push(upTo[upTo.length - 1] + w);
  const all = sheets.flatMap(f => f.pts), us = all.map(p => dot(p, d)), offs = all.map(p => dot(p, q));
  const near = Math.min(...us), long = Math.max(...us) - near, mid = (Math.min(...offs) + Math.max(...offs)) / 2, wide = upTo[N];
  const box = (pts) => ['x', 'y', 'z'].map(k => pts.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity])), middle = ([[a, b], [c, e]]) => v3((a + b) / 2, (c + e) / 2, 0);
  const O = middle(box(all)), stripAt = new Map(strips.flatMap((s, k) => s.sheets.map(i => [i, k])));

  // How the stack is turned while it opens: it rolls over on its pleats, the bottom strip staying as it lies, is turned
  // on the table until they run away from who sits there, and is raised on their near end
  const X = v3(1, 0, 0), Z = v3(0, 0, 1), roll = -Math.sign(strips[0].to - strips[0].from) * Math.PI / 2, round = Math.atan2(d.x, d.y);
  const shut = { turn: [0, 0, 0], near: 0, far: 0 };
  const shapeOf = ({ as = 'ridges', open, isOver = false }) => {
    const [least, rule, most] = PLEAT_WAYS[as], sin = Math.max(least, Math.min(most, open ?? rule));
    return { turn: [roll, as === 'ridges' ? 0 : round, as === 'screen' ? Math.PI / (isOver ? -2 : 2) : 0], near: as === 'fan' ? 0.1 : sin, far: sin, isOver };
  };
  const between = (a, b, k) => {
    const part = (p, r) => Math.sin(Math.asin(p) + (Math.asin(r) - Math.asin(p)) * k), rise = Math.abs(b.turn[2]) - Math.abs(a.turn[2]);
    // (it is turned before it is raised, and laid down again before it is turned back)
    const ease = (t) => { const q = Math.max(0, Math.min(1, t)); return q * q * (3 - 2 * q); }, soon = ease(k / 0.6), late = ease((k - 0.4) / 0.6);
    const parts = [k, rise ? (rise > 0 ? soon : late) : k, rise > 0 ? late : soon];
    return { turn: a.turn.map((v, i) => v + (b.turn[i] - v) * parts[i]), near: part(a.near, b.near), far: part(a.far, b.far), isOver: a.isOver || b.isOver };
  };

  /** Where a spot of the paper is: `u` along the pleats, `k` the strip and `s` how far across it. Along, across the stack and up through it. */
  const placing = (shape) => {
    if (Math.abs(shape.far - shape.near) < 1e-3) {
      const sin = shape.far, cos = Math.sqrt(1 - sin * sin);
      return (u, k, s) => { const { from, to } = strips[k]; return v3(u - near, (from + Math.sign(to - from) * s - mid) * cos, (upTo[k] + s - wide / 2) * sin); };
    }
    // Spread, the creases run apart from where they would meet; each is as long as before though it rises or falls
    const bend = (shape.far - shape.near) / long, half = Math.max(...widths) / 2, steps = 24, out = [shape.near / bend];
    for (let i = 0; i < steps; i++) {
      const sin = Math.min(0.99, bend * out[i]), tan2 = sin * sin / (1 - sin * sin);
      out.push(out[i] + long / steps / Math.sqrt(1 + (half * bend) ** 2 * tan2));
    }
    const farOut = (u) => { const t = Math.max(0, Math.min(1, (u - near) / long)) * steps, i = Math.min(steps - 1, Math.floor(t)); return out[i] + (out[i + 1] - out[i]) * (t - i); };
    const angles = [0];
    for (const w of widths) angles.push(angles[angles.length - 1] + 2 * Math.asin(Math.max(-1, Math.min(1, bend * w / 2))));
    const crease = (u, j) => {
      const r = farOut(u), sin = bend * r, a = angles[j] - angles[N] / 2, off = j < N ? strips[j].from : strips[N - 1].to;
      return v3(r * Math.cos(a), (off - mid) * Math.sqrt(Math.max(0, 1 - sin * sin)), r * Math.sin(a));
    };
    return (u, k, s) => lerp3(crease(u, k), crease(u, k + 1), s / widths[k]);
  };

  const at = (shape) => {
    const place = placing(shape), isSpread = Math.abs(shape.far - shape.near) >= 1e-3, cuts = isSpread ? 10 : 1;
    const [along, over, up] = [d, q, Z].map(axis => [d, Z, X].reduce((p, by, i) => rotateAroundAxis(p, v3(0, 0, 0), by, shape.turn[i]), axis));
    const put = (p) => add(add(scale(along, p.x), scale(over, p.y)), scale(up, p.z)), faces = [];
    sheets.forEach((f, i) => {
      const k = stripAt.get(i), { from, to } = strips[k], side = Math.sign(to - from);
      const spot = (p) => [dot(p, d), Math.max(0, Math.min(widths[k], (dot(p, q) - from) * side))];
      // Which way the stack goes up from here, square to the strip
      const upAt = (u, s) => {
        const h = long * 0.01, on = sub(place(Math.min(near + long, u + h), k, s), place(Math.max(near, u - h), k, s));
        return put(scale(norm(cross(on, sub(place(u, k, widths[k]), place(u, k, 0)))), side));
      };
      let pieces = [{ pts: f.pts, uvs: f.uvs }];
      for (let c = 1; c < cuts; c++) {
        const spotOnCut = scale(d, near + long * c / cuts);
        pieces = pieces.flatMap(p => { const { pos, neg } = splitPolygonByPlane(p.pts, p.uvs, spotOnCut, d); return [pos, neg].filter(g => g && g.pts.length > 2); });
      }
      for (const { pts, uvs } of pieces) {
        const spots = pts.map(spot), placed = spots.map(([u, s]) => put(place(u, k, s)));
        const [cu, cs] = spots.reduce(([a, b], [u, s]) => [a + u / spots.length, b + s / spots.length], [0, 0]);
        const onCut = ([u]) => { const t = (u - near) / long * cuts; return Math.abs(t - Math.round(t)) < 1e-4 && t > 0.5 && t < cuts - 0.5 ? Math.round(t) : -1; };
        const ups = isSpread && spots.map(([u, s]) => upAt(u, s));
        faces.push({
          pts: placed, uvs, layer: levelOf(f), up: upAt(cu, cs), moving: true,
          ...(ups ? { ups, lit: ups, smoothEdges: spots.map((p, n) => onCut(p) > 0 && onCut(p) === onCut(spots[(n + 1) % spots.length])) } : {}),
        });
      }
    });
    // It rests on the table, where the stack was – hanging from it, if it is going to be turned over
    const size = box(faces.flatMap(f => f.pts)), shift = add(sub(O, middle(size)), v3(0, 0, -size[2][shape.isOver ? 1 : 0]));
    for (const f of faces) f.pts = f.pts.map(p => add(p, shift));
    return faces;
  };

  const inner = widths.slice(1, -1), typical = inner.reduce((sum, w) => sum + w, 0) / inner.length;
  const isEven = N > 3 && inner.every(w => Math.abs(w / typical - 1) < 0.2) && [widths[0], widths[N - 1]].every(w => w < typical * (1.02 + PLEAT_REST) && w > typical * (PLEAT_REST - 0.02));
  return { isEven, strips: N, shut, shapeOf, between, at };
}
