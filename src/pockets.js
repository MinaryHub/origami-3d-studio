// ============================================================================
// pockets.js — A flat square with a pocket in each of its corners, and how it opens:
//              the paper fortune teller, or the salt cellar if it lies the other way up
// ============================================================================
import { v3, add, sub, scale, dot, cross, norm, dist, polyCentroid, polyArea3D, convexOutline, splitPolygonByPlane } from './math3d.js';

const areaOf = (pts) => (pts.length < 3 ? 0 : polyArea3D(pts));
/** Where a sheet of flat paper lies in the stack, whichever way it counts itself. */
export const levelOf = (f) => ((f.up?.z ?? 1) < 0 ? -f.layer : f.layer);

/** The four corners of what flat sheets fill, null if it has other than four. */
function fourCorners(faces) {
  let rim = convexOutline(faces.flatMap(f => f.pts.map(p => v3(p.x, p.y, 0))), 1e-9);
  const whole = areaOf(rim);
  while (rim.length > 4) { // (a corner that was not hit to a hair leaves a tiny edge of its own)
    const least = rim.map((p, i) => areaOf([rim[(i + rim.length - 1) % rim.length], p, rim[(i + 1) % rim.length]]));
    rim = rim.filter((_, i) => i !== least.indexOf(Math.min(...least)));
  }
  return rim.length === 4 && areaOf(rim) > whole * 0.985 ? rim : null;
}

/** The square a flat model fills: { O, half, X, Y } with its middle and the ways to two of its sides, X the one that points to the right. Null if it is none. */
function squareOf(faces) {
  const rim = fourCorners(faces);
  if (!rim) return null;
  const O = polyCentroid(rim), half = Math.sqrt(areaOf(rim)) / 2;
  if (half < 0.05 || rim.some(p => Math.abs(dist(p, O) - half * Math.SQRT2) > half * 0.03)) return null;
  if (rim.some((p, i) => Math.abs(dist(p, rim[(i + 1) % 4]) - half * 2) > half * 0.05)) return null;
  const ways = rim.map((p, i) => norm(sub(scale(add(p, rim[(i + 1) % 4]), 0.5), O)));
  const right = ways.reduce((a, q) => (q.x > a.x + 1e-3 ? q : a));
  return { O, half, X: right, Y: v3(-right.y, right.x, 0) };
}

/**
 * What was folded in half last, as it would lie opened again: { faces, along, into } with the way its middle line runs
 * and the way from there into the folded paper. Null if this is no rectangle twice as long as it is wide, made like that.
 */
function halfOpened(faces, findJoints) {
  const rim = fourCorners(faces);
  if (!rim) return null;
  const long = [0, 1, 2, 3].filter(i => dist(rim[i], rim[(i + 1) % 4]) > 1.9 * dist(rim[(i + 1) % 4], rim[(i + 2) % 4]));
  if (long.length !== 2) return null;
  // The sheets of the one half all lie over those of the other …
  const stack = [...faces].sort((f, g) => levelOf(f) - levelOf(g)), sizes = stack.map(f => areaOf(f.pts)), whole = sizes.reduce((a, q) => a + q, 0);
  let n = 0, below = 0;
  while (below < whole * 0.495) below += sizes[n++];
  const level = n < stack.length ? (levelOf(stack[n - 1]) + levelOf(stack[n])) / 2 : 0, isOver = (f) => levelOf(f) > level;
  if (Math.abs(below - whole / 2) > whole * 0.01 || !isOver(stack[n])) return null;
  // … and they hang together along the middle line only
  const between = [];
  findJoints(faces).forEach((runs, i) => runs.forEach((list, j) => { if (isOver(faces[i]) && !isOver(faces[j])) between.push(...list); }));
  for (const i of between.length ? long : []) {
    const p = rim[i], along = norm(sub(rim[(i + 1) % 4], p)), side = v3(-along.y, along.x, 0), off = (q) => dot(sub(q, p), side);
    if (between.some(({ a, b }) => Math.abs(off(a)) > 0.02 || Math.abs(off(b)) > 0.02)) continue;
    const into = scale(side, Math.sign(off(polyCentroid(rim)))), over = (q) => sub(q, scale(side, 2 * off(q)));
    return { along, into, faces: faces.map(f => (isOver(f) ? { pts: f.pts.map(over), uvs: f.uvs, layer: 2 * level - levelOf(f) } : { pts: f.pts, uvs: f.uvs, layer: levelOf(f) })) };
  }
  return null;
}

/**
 * Where the corner of the first quarter and the middles of the two sides beside it are (in half sides, the middle of
 * the square at 0), if opposite corners are brought `a` and `b` close: 1 as on the table, 0 so that they touch.
 */
function quarterAt(a, b) {
  const c = Math.sqrt(Math.max(0, 2 - a * a - b * b));
  const lift = (k) => Math.atan2(c, k) - Math.acos(Math.min(1, 1 / Math.hypot(k, c)));
  const [p, q] = [lift(a), lift(b)];
  return { corner: v3(a, b, c), side: v3(Math.cos(p), 0, Math.sin(p)), next: v3(0, Math.cos(q), Math.sin(q)) };
}

// ---- How it is played with: `s` is 0 as it is at `rest`, 1 with its mouth wide open along X, -1 along Y ----
const WIDE = 0.74, SHUT = 0.06, within1 = (s) => Math.max(-1, Math.min(1, s));

/** How close the corners are as a rule: held from below they all but touch; the other way up it stands on them, with the rims of its bowls level. */
export const pocketsAtRest = (isMouthUp) => (isMouthUp ? 0.1 : 0.44);

export function mouthOpen(s, rest) {
  const k = Math.min(1, Math.abs(s)), wide = rest + (WIDE - rest) * k, shut = rest + (SHUT - rest) * k;
  return s < 0 ? [shut, wide] : [wide, shut];
}

/** The other way round: the `s` of a model with its corners [a, b] apart. */
export function mouthOf([a, b], rest) {
  return within1(Math.sign(a - b) * Math.max(0, (Math.max(a, b) - rest) / (WIDE - rest)));
}

/** On its way (`k`) from one opening [a, b] to another: over to the other side it shuts in between. */
export function mouthBetween(from, to, rest, k) {
  const [s, q] = [from, to].map(open => mouthOf(open, rest)), [first, last] = [mouthOpen(s, rest), mouthOpen(q, rest)];
  return mouthOpen(s + (q - s) * k, rest).map((v, i) => v + (from[i] - first[i]) * (1 - k) + (to[i] - last[i]) * k);
}

/**
 * Where a pull by (u, v) along X and Y takes it that began at `from` with the hand at (x, y), seen from the middle.
 * Shut, it opens the way it is pulled. Open, the side in the hand goes along, out or back in; a pull across shuts it
 * and then opens it the other way.
 */
export function mouthPulled(from, [u, v], [x, y]) {
  if (Math.abs(from) < 0.05) return within1(Math.abs(u) - Math.abs(v));
  const isX = from > 0, out = isX ? (x < 0 ? -u : u) : (y < 0 ? -v : v), across = Math.abs(isX ? v : u);
  return within1((Math.max(0, Math.abs(from) + out) - across) * (isX ? 1 : -1));
}

/**
 * Can this flat model be opened like that? Returns { isMouthUp, corners, creases, poseAt, halfway } or null. The corners
 * are brought together on the side where there are no pockets: `poseAt(a, b)` are the sheets as they lie on the table
 * then, `halfway(open, e)` as they are on the way there. `findJoints` tells where sheets hang together.
 * No sheet is stretched or bent: each turns as a stiff panel, a pocket as the mirror image of what lies under it.
 */
export function fourPockets(sheets, findJoints) {
  if (sheets.length < 9 || sheets.some(f => f.pts.some(p => Math.abs(p.z || 0) > 1e-3))) return null;
  const folded = halfOpened(sheets, findJoints), faces = folded?.faces || sheets, square = squareOf(faces);
  if (!square) return null;
  const { O, half, X, Y } = square, spot = (p) => { const d = sub(p, O); return { x: dot(d, X) / half, y: dot(d, Y) / half }; };

  // The sheets, cut where they are going to bend: along the diagonals and from the middle to the sides
  const bends = [X, Y, add(X, Y), sub(X, Y)].map(d => norm(v3(-d.y, d.x, 0))), creases = [];
  let pieces = faces.map(f => ({ pts: f.pts, uvs: f.uvs, layer: levelOf(f) }));
  bends.forEach((n, k) => {
    pieces = pieces.flatMap((f) => {
      const { pos, neg } = splitPolygonByPlane(f.pts, f.uvs, O, n), parts = [pos, neg].filter(q => q && polyArea3D(q.pts) > 1e-6);
      if (parts.length < 2) return [f];
      const on = pos.uvs.filter((_, i) => Math.abs(dot(sub(pos.pts[i], O), n)) < 1e-3);
      if (on.length > 1) creases.push({ u1: on[0].u, v1: on[0].v, u2: on[on.length - 1].u, v2: on[on.length - 1].v, type: k < 2 ? 'mountain' : 'valley' });
      return parts.map(q => ({ ...f, pts: q.pts, uvs: q.uvs }));
    });
  });
  const places = pieces.map((f) => {
    const { x, y } = spot(polyCentroid(f.pts));
    return { quarter: (x < 0 ? 1 : 0) + (y < 0 ? 2 : 0), isSide: Math.abs(x) > Math.abs(y) }; // (nearer to the middle of a side along X, or along Y)
  });

  // What hangs together other than along the rim of the square moves as one
  const joints = findJoints(pieces), id = pieces.map((_, i) => i), root = (i) => (id[i] === i ? i : (id[i] = root(id[i]))), rims = [];
  const rimOf = ({ x, y }) => [Math.abs(x) > 0.97, Math.abs(y) > 0.97];
  joints.forEach((runs, i) => runs.forEach((list, j) => {
    if (j < i) return;
    for (const { a, b, len } of list) {
      if (len < half * 0.01) continue;
      const [p, q] = [a, b].map(s => rimOf(spot(s))), along = [0, 1].find(k => p[k] && q[k]);
      if (along === undefined) id[root(i)] = root(j);
      else for (const k of [i, j]) rims.push({ k, along, len });
    }
  }));
  const bodies = new Map();
  pieces.forEach((_, i) => { const r = root(i); if (!bodies.has(r)) bodies.set(r, []); bodies.get(r).push(i); });
  const inOne = [...bodies.values()].filter(body => body.every(i => places[i].quarter === places[body[0]].quarter)), base = pieces.map(() => true);
  for (const body of inOne) for (const i of body) base[i] = false;
  const isOver = (body, i, way) => body.some(k => places[k].quarter === places[i].quarter && places[k].isSide === places[i].isSide && way * (pieces[k].layer - pieces[i].layer) > 0.25);
  if ([0, 1, 2, 3].some(quarter => [true, false].some(isSide => !pieces.some((_, i) => base[i] && places[i].quarter === quarter && places[i].isSide === isSide)))) return null;

  for (const way of folded ? [-1] : [1, -1]) { // (folded in half it only opens to the outside)
    // A pocket lies over everything that goes through from one quarter to the next, and is shut along both its sides
    const isPocket = (body) => pieces.every((_, i) => !base[i] || !isOver(body, i, -way))
      && [0, 1].every(along => rims.reduce((sum, r) => sum + (r.along === along && body.includes(r.k) ? r.len : 0), 0) > half * 0.6);
    const pockets = [0, 1, 2, 3].map(quarter => inOne.filter(body => places[body[0]].quarter === quarter && isPocket(body)));
    if (!pockets.every(list => list.length)) continue;
    const opens = new Set(pockets.flat(2));
    // (what lies on a pocket goes along with it)
    for (const body of inOne) if (!opens.has(body[0]) && [...opens].some(i => isOver(body, i, way))) for (const i of body) opens.add(i);
    const layers = pieces.map(f => f.layer), inner = way > 0 ? Math.min(...layers) - 0.5 : Math.max(...layers) + 0.5;
    // (`lean`: how far it still lies on its side, as it does if it was folded in half)
    const poseAt = (a, b = a, lean = 0) => {
      const { corner, side, next } = quarterAt(a, b), quarters = [0, 1, 2, 3].map((k) => {
        const put = (p) => add(scale(X, p.x * (k & 1 ? -1 : 1)), add(scale(Y, p.y * (k & 2 ? -1 : 1)), v3(0, 0, -way * p.z)));
        const [C, S, N] = [corner, side, next].map(put), n = norm(cross(sub(S, C), sub(N, C))), d = dot(n, C), isLeft = k === 1 || k === 2;
        return { C, S, N, mirror: (p) => sub(p, scale(n, 2 * (dot(p, n) - d))), turned: (u) => sub(scale(n, 2 * dot(u, n)), u), ups: [[S, C], [C, N]].map(([p, q]) => norm(isLeft ? cross(q, p) : cross(p, q))) };
      });
      const placed = pieces.map((f, i) => {
        const { quarter, isSide } = places[i], { C, S, N, mirror, turned, ups } = quarters[quarter], isOpen = opens.has(i);
        const pts = f.pts.map((p) => {
          const q = spot(p), x = Math.abs(q.x) * (Math.sign(q.x) === (quarter & 1 ? -1 : 1) || Math.abs(q.x) < 1e-6 ? 1 : -1), y = Math.abs(q.y) * (Math.sign(q.y) === (quarter & 2 ? -1 : 1) || Math.abs(q.y) < 1e-6 ? 1 : -1);
          const at = isSide ? add(scale(S, x - y), scale(C, y)) : add(scale(N, y - x), scale(C, x));
          return isOpen ? mirror(at) : at;
        });
        const up = ups[isSide ? 0 : 1];
        return { pts, uvs: f.uvs, layer: f.layer - inner, up: isOpen ? turned(up) : up, moving: true };
      });
      if (lean) {
        const [c, s] = [Math.cos(lean), Math.sin(lean)], tilt = (p) => { const q = dot(p, folded.into); return add(p, add(scale(folded.into, p.z * s + q * (c - 1)), v3(0, 0, p.z * (c - 1) - q * s))); };
        for (const f of placed) Object.assign(f, { pts: f.pts.map(tilt), up: tilt(f.up) });
      }
      const floor = Math.min(...placed.flatMap(f => f.pts.map(p => p.z)));
      for (const f of placed) f.pts = f.pts.map(p => v3(O.x + p.x * half, O.y + p.y * half, (p.z - floor) * half));
      return placed;
    };
    const halfway = ([a, b], e) => {
      const least = Math.min(a, b, 0.999), part = (1 - Math.cos(e * Math.acos(least))) / (1 - least); // (the corners rise at an even pace)
      if (!folded) return poseAt(1 - (1 - a) * part, 1 - (1 - b) * part);
      const isX = Math.abs(dot(folded.along, X)) > 0.5, [from, to] = [[1, a], [0, b]].map(([p, q]) => (isX ? p : 1 - p) + (q - (isX ? p : 1 - p)) * part);
      return poseAt(from, to, Math.PI / 2 * (1 - e));
    };
    return { isMouthUp: way < 0, corners: [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => add(O, add(scale(X, x * half), scale(Y, y * half)))), creases, poseAt, halfway };
  }
  return null;
}
