// ============================================================================
// bag.js — The room between two sheets of a flat model, and how it is blown up
// ============================================================================
import { v3, add, sub, cross, norm, scale, polyNormal, polyArea3D, splitPolygonByPlane, convexOutline } from './math3d.js';

const RASTER = 44; // the model is looked at in so many rows

const isInside = (x, y, pts) => {
  let side = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (Math.abs(c) < 1e-9) continue;
    if (side && Math.sign(c) !== side) return false;
    side = Math.sign(c);
  }
  return side !== 0;
};
const flatArea = (pts) => Math.abs(pts.reduce((sum, p, i) => { const q = pts[(i + 1) % pts.length]; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2;

/** How much of what a flat model covers falls on itself when it is mirrored: about the horizontal line through its middle, the vertical one, and at best about any. */
export function evenness(faces) {
  const all = faces.flatMap(f => f.pts), xs = all.map(p => p.x), ys = all.map(p => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys);
  const n = 40, h = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) / n, isOn = new Uint8Array(n * n), spots = [];
  for (const { pts } of faces) {
    const [ax, bx, ay, by] = [pts.map(p => (p.x - x0) / h), pts.map(p => (p.y - y0) / h)].flatMap(list => [Math.floor(Math.min(...list)), Math.min(n, Math.ceil(Math.max(...list)))]);
    for (let i = ax; i < bx; i++) for (let j = ay; j < by; j++) if (!isOn[i * n + j] && isInside(x0 + (i + 0.5) * h, y0 + (j + 0.5) * h, pts)) { isOn[i * n + j] = 1; spots.push([i, j]); }
  }
  const [cx, cy] = [0, 1].map(k => spots.reduce((sum, q) => sum + q[k], 0) / spots.length);
  const about = (c, s) => spots.filter(([i, j]) => {
    const u = Math.round(cx + c * (i - cx) + s * (j - cy)), v = Math.round(cy + s * (i - cx) - c * (j - cy));
    return u >= 0 && v >= 0 && u < n && v < n && isOn[u * n + v];
  }).length / spots.length;
  const level = about(1, 0), upright = about(-1, 0);
  return { level, upright, best: Math.max(level, upright, about(0, 1), about(0, -1)) };
}

/** The rooms between the sheets of a flat model that are closed at least along two sides: [{ cut, hull, isHeld, held, area, slits() }]. */
function* roomsIn(faces, joints) {
  const all = faces.flatMap(f => f.pts), xs = all.map(p => p.x), ys = all.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), size = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0), h = size / RASTER;
  const n = RASTER + 3, ox = x0 - 0.63 * h, oy = y0 - 0.59 * h, at = (i, j) => i * n + j; // (rows that run beside the lines paper likes)
  const lo = new Float64Array(n * n).fill(Infinity), hi = new Float64Array(n * n).fill(-Infinity), stacks = new Map();
  let paper = 0;
  for (const i of faces.map((_, i) => i).sort((i, j) => faces[i].layer - faces[j].layer)) {
    const f = faces[i];
    const [ax, bx] = [Math.min(...f.pts.map(p => p.x)), Math.max(...f.pts.map(p => p.x))], [ay, by] = [Math.min(...f.pts.map(p => p.y)), Math.max(...f.pts.map(p => p.y))];
    for (let u = Math.max(0, Math.ceil((ax - ox) / h)); u <= (bx - ox) / h; u++) for (let v = Math.max(0, Math.ceil((ay - oy) / h)); v <= (by - oy) / h; v++) {
      if (!isInside(ox + u * h, oy + v * h, f.pts)) continue;
      const c = at(u, v);
      lo[c] = Math.min(lo[c], f.layer);
      hi[c] = Math.max(hi[c], f.layer);
      if (!stacks.has(c)) stacks.set(c, []);
      stacks.get(c).push(i); // (from the lowest to the uppermost)
    }
  }
  for (let c = 0; c < n * n; c++) if (hi[c] > -Infinity) paper += h * h;
  const seams = [];
  faces.forEach((f, i) => joints[i].forEach((runs, j) => {
    if (j > i && Math.abs(faces[j].layer - f.layer) > 0.25) for (const { a, b } of runs) seams.push({ a, b, lo: Math.min(f.layer, faces[j].layer), hi: Math.max(f.layer, faces[j].layer) });
  }));
  const layers = [...new Set(faces.map(f => Math.round(f.layer * 100) / 100))].sort((a, b) => a - b), rooms = [];
  // Faces with nothing but an old crease between them are one sheet
  const sheet = faces.map((_, i) => i), sheetOf = (i) => (sheet[i] === i ? i : (sheet[i] = sheetOf(sheet[i])));
  faces.forEach((f, i) => joints[i].forEach((_, j) => { if (Math.abs(faces[j].layer - f.layer) < 0.25) sheet[sheetOf(i)] = sheetOf(j); }));
  const wallsAt = (c, cut) => { const all = stacks.get(c), k = all.findIndex(i => faces[i].layer > cut); return [all.slice(k), all.slice(0, k).reverse()]; };
  // Do two faces hang together along a line that runs by here?
  const turnsBack = ([i, j], x, y) => j !== undefined && (joints[i].get(j) || []).some(({ a, b }) => {
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, t = ((x - a.x) * dx + (y - a.y) * dy) / L;
    return Math.abs((x - a.x) * dy - (y - a.y) * dx) < 1.6 * h * L && t > -h && t < L + h;
  });
  for (let k = 0; k + 1 < layers.length; k++) {
    yield;
    const cut = (layers[k] + layers[k + 1]) / 2, pins = seams.filter(s => s.lo < cut && s.hi > cut);
    // Which steps from one spot to the next cross a seam: right and up
    const right = new Int16Array(n * n).fill(-1), up = new Int16Array(n * n).fill(-1);
    pins.forEach(({ a, b }, s) => {
      const [dx, dy] = [b.x - a.x, b.y - a.y], more = 0.05 * h / Math.max(1e-6, Math.hypot(dx, dy));
      const [px, py, qx, qy] = [a.x - dx * more, a.y - dy * more, b.x + dx * more, b.y + dy * more];
      if (Math.abs(dy) > 1e-9) for (let j = Math.ceil((Math.min(py, qy) - oy) / h); j <= (Math.max(py, qy) - oy) / h; j++) right[at(Math.floor((px + ((oy + j * h - py) / (qy - py)) * (qx - px) - ox) / h), j)] = s;
      if (Math.abs(dx) > 1e-9) for (let i = Math.ceil((Math.min(px, qx) - ox) / h); i <= (Math.max(px, qx) - ox) / h; i++) up[at(i, Math.floor((py + ((ox + i * h - px) / (qx - px)) * (qy - py) - oy) / h))] = s;
    });
    const room = new Int32Array(n * n), isDouble = (c) => lo[c] < cut && hi[c] > cut;
    let count = 0;
    for (let start = 0; start < n * n; start++) {
      if (room[start] || !isDouble(start)) continue;
      room[start] = ++count;
      const cells = [start], rim = new Set();
      let held = 0, open = 0;
      for (let q = 0; q < cells.length; q++) {
        const c = cells[q];
        for (const [d, by] of [[c + n, right[c]], [c - n, right[c - n]], [c + 1, up[c]], [c - 1, up[c - 1]]]) {
          if (by >= 0) { held++; rim.add(by); continue; }
          if (!isDouble(d)) { open++; continue; }
          if (!room[d]) { room[d] = count; cells.push(d); }
        }
      }
      const area = cells.length * h * h;
      if (area < paper * 0.12 || held < (held + open) * 0.5) continue;
      // Its corners: where the seams around it end or meet
      const near = (p) => { const i = Math.round((p.x - ox) / h), j = Math.round((p.y - oy) / h); for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) if (i + u >= 0 && j + v >= 0 && i + u < n && j + v < n && room[at(i + u, j + v)] === count) return true; return false; };
      const around = [...rim].map(s => pins[s]), corners = around.flatMap(s => [s.a, s.b]);
      around.forEach((s, i) => around.slice(i + 1).forEach((t) => {
        const [d, e] = [{ x: s.b.x - s.a.x, y: s.b.y - s.a.y }, { x: t.b.x - t.a.x, y: t.b.y - t.a.y }], w = d.x * e.y - d.y * e.x;
        if (Math.abs(w) < 1e-6) return;
        const m = ((t.a.x - s.a.x) * e.y - (t.a.y - s.a.y) * e.x) / w, o = ((t.a.x - s.a.x) * d.y - (t.a.y - s.a.y) * d.x) / w;
        if (m > -0.02 && m < 1.02 && o > -0.02 && o < 1.02) corners.push(v3(s.a.x + d.x * m, s.a.y + d.y * m, 0));
      }));
      const hull = convexOutline(corners.filter(near).map(p => v3(p.x, p.y, 0)), 1e-3);
      if (!hull || hull.length < 3) continue;
      const share = area / flatArea(hull);
      if (share < (open ? 0.85 : 0.94) || share > (open ? 1.4 : 1.06)) continue;
      const isHeld = hull.map((p, i) => {
        const q = hull[(i + 1) % hull.length], L = Math.hypot(q.x - p.x, q.y - p.y), d = { x: (q.x - p.x) / L, y: (q.y - p.y) / L };
        const runs = around.flatMap(({ a, b }) => {
          if ([a, b].some(r => Math.abs((r.x - p.x) * d.y - (r.y - p.y) * d.x) > 0.01)) return [];
          const [s, t] = [a, b].map(r => (r.x - p.x) * d.x + (r.y - p.y) * d.y).sort((m, o) => m - o);
          return t > 0 && s < L ? [[Math.max(0, s), Math.min(L, t)]] : [];
        }).sort((r, s) => r[0] - s[0]);
        let to = 0, sum = 0;
        for (const [s, t] of runs) { sum += Math.max(0, t - Math.max(s, to)); to = Math.max(to, t); }
        return sum > L * 0.8;
      });
      rooms.push({ cut, hull, isHeld, area, held: held / (held + open), slits: () => slitsIn(new Set(cells), n, (c) => wallsAt(c, cut), sheetOf, (wall, c, d) => turnsBack(wall, ox + (Math.floor(c / n) + (d > c + 1 ? 0.5 : 0)) * h, oy + (c % n + (d > c + 1 ? 0 : 0.5)) * h)) });
    }
  }
  return rooms;
}

/**
 * Where the two walls of a room have a slit, spots next to each other whose innermost sheets are not one: [{ slit, bare,
 * tucked }]. `bare` where nothing behind them runs on across it, `tucked` where both turn back there under a sheet that
 * does: paper folded in, to be drawn out like the sides of a bellows.
 */
function slitsIn(cells, n, wallsAt, sheetOf, turnsBack) {
  const slits = [0, 1].map(() => ({ slit: 0, bare: 0, tucked: 0 }));
  for (const c of cells) for (const d of [c + n, c + 1]) {
    if (!cells.has(d)) continue;
    const others = wallsAt(d);
    wallsAt(c).forEach((p, k) => {
      const q = others[k], on = slits[k];
      if (sheetOf(p[0]) === sheetOf(q[0])) return;
      on.slit++;
      if (!p.some(i => q.some(j => sheetOf(i) === sheetOf(j)))) on.bare++;
      else if (turnsBack(p, c, d) && turnsBack(q, c, d) && sheetOf(p[1]) !== sheetOf(q[1])) on.tucked++;
    });
  }
  return slits;
}

/**
 * Can a room really be opened? As a 'pouch', if it has one mouth and nothing leaks through its walls, or as a 'bellows',
 * closed all round, if there is paper folded in for it to grow by. Any other one only looks as if: its paper would have to stretch.
 */
function kindOfRoom({ isHeld, held, slits }) {
  const isPouch = held < 0.97, walls = slits();
  if (isPouch && isHeld.filter((is, i) => !is && isHeld[(i + 1) % isHeld.length]).length !== 1) return '';
  const isTucked = ({ slit, tucked }) => tucked >= slit * 0.6, leaks = ({ slit, bare }) => slit > 2 && bare > slit * 0.35;
  if (walls.some(leaks)) return '';
  if (isPouch) return walls.every(w => w.slit <= 2 || isTucked(w)) ? 'pouch' : '';
  return walls.some(w => w.slit > 2 && isTucked(w)) ? 'bellows' : '';
}

/** The ways a room may run between its closed sides: along its edges, across them, and along the lines that halve it. */
function waysThrough({ hull }) {
  const A = flatArea(hull), next = (i) => hull[(i + 1) % hull.length];
  let cx = 0, cy = 0, turn = 0;
  hull.forEach((p, i) => { const q = next(i), w = p.x * q.y - q.x * p.y; turn += w; cx += (p.x + q.x) * w; cy += (p.y + q.y) * w; });
  const c = v3(cx / (3 * turn), cy / (3 * turn), 0), ways = [];
  const add = (x, y) => {
    const L = Math.hypot(x, y);
    if (L < Math.sqrt(A) * 0.05) return;
    for (const w of [v3(x / L, y / L, 0), v3(-y / L, x / L, 0)]) if (!ways.some(d => Math.abs(d.x * w.x + d.y * w.y) > 0.9995)) ways.push(w);
  };
  hull.forEach((p, i) => { const q = next(i); add(p.x - c.x, p.y - c.y); add((p.x + q.x) / 2 - c.x, (p.y + q.y) / 2 - c.y); add(q.x - p.x, q.y - p.y); });
  // Of two that are as good, the upright one comes first, then the one that rises to the right
  const rank = ({ x, y }) => Math.round(Math.abs(y) * 1e4) + (x * y > 0 ? 0.5 : 0);
  return { ways: ways.sort((a, b) => rank(b) - rank(a)), c };
}

/** The lines through its middle about which a room is even, mouths and all: [{ x, y }]. (Folded by hand it is so but roughly.) */
function mirrorsOf({ hull, isHeld }, c) {
  const n = hull.length, spots = hull.map(p => ({ x: p.x - c.x, y: p.y - c.y })), size = Math.max(...spots.map(p => Math.hypot(p.x, p.y))), mirrors = [];
  for (let sum = 0; sum < n; sum++) {
    const other = (i) => (sum - i + n) % n;
    if (isHeld.some((held, i) => held !== isHeld[other(i + 1)])) continue; // (the side from this corner to the next one)
    // Corner i falls on corner `other(i)`: the line that suits all of them best
    let x = 0, y = 0;
    spots.forEach((p, i) => { const q = spots[other(i)]; x += p.x * q.x - p.y * q.y; y += p.x * q.y + p.y * q.x; });
    const turn = Math.atan2(y, x) / 2, d = { x: Math.cos(turn), y: Math.sin(turn) };
    if (spots.every((p, i) => { const q = spots[other(i)], k = 2 * (p.x * d.x + p.y * d.y); return Math.hypot(k * d.x - p.x - q.x, k * d.y - p.y - q.y) < size * 0.08; })) mirrors.push(d);
  }
  return mirrors;
}

const STRIPS = 6, UP = v3(0, 0, 1);

/** How high and how far apart an arc over `phi` stands, against half the width of the paper: { squeeze, crown }. */
const arcOf = (phi) => ({ squeeze: Math.sin(phi) / phi, crown: (1 - Math.cos(phi)) / phi });
const STEEPEST = 0.6; // how fast the wall comes up from an end that is closed

/**
 * The wall of a room in rows of narrow panels, from one end of the room to the other: { rows, ends, across, slim }.
 * `joined`: how far past a mouth at either end the sheets on both sides of the room hang together again.
 */
function wallOf({ hull, isHeld }, way, c, crown, joined = [Infinity, Infinity]) {
  const across = v3(way.y, -way.x, 0), k = hull.length;
  const flat = hull.map(p => ({ s: (p.x - c.x) * across.x + (p.y - c.y) * across.y, t: (p.x - c.x) * way.x + (p.y - c.y) * way.y }));
  const ts = flat.map(p => p.t), tMin = Math.min(...ts), tMax = Math.max(...ts), long = tMax - tMin, bit = long * 0.02;
  const spanAt = (t) => {
    let l = Infinity, r = -Infinity;
    for (let i = 0; i < k; i++) {
      const p = flat[i], q = flat[(i + 1) % k];
      if (t < Math.min(p.t, q.t) - 1e-9 || t > Math.max(p.t, q.t) + 1e-9) continue;
      for (const s of Math.abs(p.t - q.t) < 1e-6 ? [p.s, q.s] : [p.s + ((q.s - p.s) * (t - p.t)) / (q.t - p.t)]) [l, r] = [Math.min(l, s), Math.max(r, s)];
    }
    return [l, r];
  };
  const halfAt = (t) => { const [l, r] = spanAt(t); return (r - l) / 2; }, from = (end, d) => (end ? tMax - d : tMin + d);
  // At an end the sides meet in a point, or there is an edge between them: closed by a seam, or the mouth
  const ends = [0, 1].map((end) => {
    if (halfAt(from(end, bit)) < bit * 2.5) return 'point';
    const edges = flat.map((p, i) => ({ p, q: flat[(i + 1) % k], held: isHeld[i] })).filter(({ p, q }) => Math.abs((p.t + q.t) / 2 - from(end, 0)) < Math.abs(q.s - p.s) * 0.35 + 1e-3);
    return edges.some(e => !e.held) && joined[end] > bit * 3 ? 'open' : 'closed';
  });
  // (a mouth is seldom quite straight, a seam nearly: there the sides just run on)
  const isBlunt = (t, end) => ends[end] !== 'point' && Math.abs(t - from(end, 0)) < bit * (ends[end] === 'open' ? 1 : 0.15);
  const at = new Set(ts.filter(t => ![0, 1].some(end => isBlunt(t, end)))), rises = [0, 0];
  ends.forEach((kind, end) => {
    at.add(from(end, 0));
    if (kind === 'open') return;
    let d = long * 0.45;
    while (d > bit && halfAt(from(end, d - bit)) * crown <= STEEPEST * (d - bit)) d -= bit;
    if (d <= bit) return;
    rises[end] = d;
    for (const f of [0.4, 1]) at.add(from(end, d * f));
  });
  const rows = [...at].sort((a, b) => a - b).filter((t, i, list) => !i || i === list.length - 1 || Math.min(t - list[i - 1], tMax - t) > bit * 0.1).map((t) => {
    let [l, r] = spanAt(t);
    for (const end of [0, 1]) if (isBlunt(t, end)) { const [p, q] = [spanAt(from(end, bit)), spanAt(from(end, bit * 1.5))]; [l, r] = [3 * p[0] - 2 * q[0], 3 * p[1] - 2 * q[1]]; }
    const high = Math.min(1, ...ends.map((kind, end) => (kind === 'open' || !rises[end] ? 1 : Math.sin((Math.min(1, Math.abs(t - from(end, 0)) / rises[end]) * Math.PI) / 2))));
    return { t, mid: (l + r) / 2, w: Math.max(0, r - l) / 2, high };
  });
  // Paper that goes on past a mouth stays curved as it is there, or until it is joined
  ends.forEach((kind, end) => {
    if (kind !== 'open') return;
    const add = (more) => { const row = { ...rows[end ? rows.length - 1 : 0], ...more, isPast: true }; if (end) rows.push(row); else rows.unshift(row); };
    if (joined[end] < Infinity) add({ t: from(end, -joined[end] * 0.98), high: 0 });
    add({ t: from(end, -9) });
  });
  // How much of the mouth is taken for a side
  const open = flat.map((p, i) => ({ p, q: flat[(i + 1) % k] })).filter((e, i) => !isHeld[i]), wide = ({ p, q }) => Math.hypot(q.s - p.s, q.t - p.t);
  const shut = open.filter(({ p, q }) => !ends.some((kind, end) => kind === 'open' && Math.abs((p.t + q.t) / 2 - from(end, 0)) < Math.abs(q.s - p.s) * 0.35 + 1e-3)).reduce((sum, e) => sum + wide(e), 0) / Math.max(1e-9, open.reduce((sum, e) => sum + wide(e), 0));
  return { across, rows, ends, shut, slim: Math.max(0, 1 - (2 * Math.max(...rows.map(r => r.w))) / long), guide: [tMin, tMax] };
}

/** Where the bends of the wall stand when each half of it is an arc over `phi`: rows of { x, t, z } for sheets above the room. */
function standAt({ rows, ends }, phi) {
  const { squeeze } = arcOf(phi), bend = Array.from({ length: STRIPS + 1 }, (_, j) => { const u = -1 + (2 * j) / STRIPS; return { u, x: Math.sin(phi * u) / phi, z: (Math.cos(phi * u) - Math.cos(phi)) / phi }; });
  const bands = rows.slice(1).map((r, i) => {
    const q = rows[i], part = r.t - q.t, isPast = r.isPast || q.isPast;
    return { i, part, isPast, w: (r.w + q.w) / 2, slope: (r.w - q.w) / part, lean: (r.mid - q.mid) / part, isEven: r.high === 1 && q.high === 1 };
  });
  // Along a line from end to end the paper keeps its length: how far does one get on it, for each step on the flat paper?
  const paceAt = ({ slope, lean, isPast, isEven }, { u, x, z }) => (isPast || !isEven ? 1 : Math.sqrt(Math.max(0.3, 1 + (lean + slope * u) ** 2 - (lean * squeeze + slope * x) ** 2 - (slope * z) ** 2)));
  const inside = bands.filter(b => !b.isPast), isOpen = ends.includes('open'), rims = [bend[0], bend[STRIPS]], rimPace = (b) => (paceAt(b, rims[0]) + paceAt(b, rims[1])) / 2;
  let stretch = inside.reduce((sum, b) => sum + b.part * rimPace(b), 0) / inside.reduce((sum, b) => sum + b.part, 0);
  // Towards a mouth the lines in the middle fall behind those along the sides
  const leads = rows.map(() => bend.map(() => 0)), from = ends[1] !== 'open' ? rows.length - 1 : ends[0] !== 'open' ? 0 : rows.length >> 1;
  const step = (i, to) => {
    const band = bands[Math.min(i, to)], sign = Math.sign(to - i), [l, r] = rims.map(b => paceAt(band, b));
    leads[to] = bend.map((b, n) => leads[i][n] + sign * band.part * (paceAt(band, b) - (l + ((r - l) * n) / STRIPS)));
  };
  if (isOpen) {
    for (let i = from; i + 1 < rows.length; i++) step(i, i + 1);
    for (let i = from; i > 0; i--) step(i, i - 1);
  }
  const standing = () => rows.map(({ t, mid, w, high }, i) => bend.map((b, n) => ({
    x: mid * squeeze + w * (high * b.x + (1 - high) * squeeze * b.u), t: t * stretch + leads[i][n], z: w * high * b.z,
  })));
  // Closed all round it cannot be blown up without creasing somewhere: at least no paper is lost or won on the whole
  if (!isOpen) {
    const flatPart = inside.reduce((sum, { part, w }) => sum + part * w * 2, 0);
    for (let k = 0; k < 4; k++) {
      const stand = standing();
      let area = 0;
      for (const { i } of inside) for (let j = 0; j < STRIPS; j++) {
        const [a, b, p, q] = [stand[i][j], stand[i][j + 1], stand[i + 1][j], stand[i + 1][j + 1]], [d, e] = [{ x: q.x - a.x, t: q.t - a.t, z: q.z - a.z }, { x: p.x - b.x, t: p.t - b.t, z: p.z - b.z }];
        area += Math.hypot(d.t * e.z - d.z * e.t, d.z * e.x - d.x * e.z, d.x * e.t - d.t * e.x) / 2;
      }
      stretch *= (flatPart / area) ** 1.2;
    }
    stretch = Math.max(0.75, stretch);
  }
  return { squeeze, stretch, stand: standing() };
}

const triangle = (a, b, d) => Math.hypot((b.t - a.t) * (d.z - a.z) - (b.z - a.z) * (d.t - a.t), (b.z - a.z) * (d.x - a.x) - (b.x - a.x) * (d.z - a.z), (b.x - a.x) * (d.t - a.t) - (b.t - a.t) * (d.x - a.x)) / 2;

/** How badly the paper would have to give for a wall to stand like this: { mean, most } of the logarithm of its stretch. */
function strainOf({ rows }, { stand }) {
  let sum = 0, all = 0, most = 0;
  for (let i = 1; i < rows.length; i++) {
    const [p, q] = [rows[i - 1], rows[i]];
    if (p.isPast || q.isPast) continue;
    const flat = ((p.w + q.w) * (q.t - p.t)) / STRIPS;
    for (let j = 0; j < STRIPS; j++) {
      const [a, b, d, e] = [stand[i - 1][j], stand[i - 1][j + 1], stand[i][j], stand[i][j + 1]], off = Math.abs(Math.log((triangle(a, b, e) + triangle(a, e, d)) / Math.max(1e-9, flat)));
      sum += flat * off;
      all += flat;
      if (flat > 2e-3) most = Math.max(most, off);
    }
  }
  return { mean: sum / all, most };
}

const bags = new WeakMap(); // the faces of a flat model → how it is blown up, or null: worked out once

/**
 * Blows up a flat model: the widest room between its sheets that is closed along its sides fills, and the sheets
 * above it arch up all in one, those below it down, so that none gets past another. `findJoints` finds out where
 * the sheets hang together. Works piece by piece, every `yield` is a place to stop at; ends with { facesAt(e) } or null.
 */
export function* blowUpInPieces(faces, findJoints) {
  if (!bags.has(faces)) bags.set(faces, faces.length < 4 || faces.some(f => f.pts.some(p => Math.abs(p.z || 0) > 1e-3)) ? null : yield* fillWidestRoom(faces, findJoints(faces)));
  return bags.get(faces);
}

export function blowUp(faces, findJoints) {
  for (const work = blowUpInPieces(faces, findJoints); ;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

function* fillWidestRoom(faces, joints) {
  const middle = (Math.min(...faces.map(f => f.layer)) + Math.max(...faces.map(f => f.layer))) / 2;
  const rooms = (yield* roomsIn(faces, joints)).sort((p, q) => q.area * (1 + q.held) - p.area * (1 + p.held) || Math.abs(p.cut - middle) - Math.abs(q.cut - middle));
  const kinds = new Map();
  for (const room of rooms.slice(0, 12)) { yield; kinds.set(room, kindOfRoom(room)); }
  const real = rooms.filter(r => kinds.get(r)), widest = Math.max(0, ...real.filter(r => kinds.get(r) === 'bellows').map(r => r.area));
  // (the bellows of a crane cannot be drawn as such: a room around it that is not much wider stands in for it)
  for (const room of [...real, ...rooms.filter(r => !kinds.get(r) && r.held >= 0.97 && r.area < widest * 2)].slice(0, 5)) {
    const made = yield* blowUpRoom(faces, joints, room);
    if (made && (kinds.get(room) !== 'pouch' || made.give < 0.035)) return made;
  }
  return null;
}

/** Do sheets that hang together end up apart? The same corner of the paper must stay in one spot. */
function comesApart(flat, stood) {
  const spots = new Map();
  return stood.some(({ pts, uvs }, i) => pts.some((p, k) => {
    const { u, v } = uvs[k], q = flat[i].pts[k], key = `${Math.round(u * 2000)},${Math.round(v * 2000)}`, met = spots.get(key);
    if (!met) spots.set(key, { u, v, p, q });
    return met && Math.hypot(met.u - u, met.v - v, met.q.x - q.x, met.q.y - q.y) < 2e-4 && Math.hypot(met.p.x - p.x, met.p.y - p.y, met.p.z - p.z) > 6e-3;
  }));
}

/** By how much the lengths on the paper change on the average. */
function giveOf(flat, stood) {
  let sum = 0, all = 0;
  stood.forEach(({ pts }, i) => {
    const old = flat[i].pts, A = flatArea(old);
    let off = 0, round = 0;
    pts.forEach((p, k) => {
      const j = (k + 1) % pts.length, L = Math.hypot(old[k].x - old[j].x, old[k].y - old[j].y);
      off += Math.abs(Math.hypot(p.x - pts[j].x, p.y - pts[j].y, p.z - pts[j].z) - L);
      round += L;
    });
    sum += (A * off) / Math.max(1e-9, round);
    all += A;
  });
  return sum / Math.max(1e-9, all);
}

/** How far out a spot of the flat paper is taken by a wall, against its own width there. */
function reliefAt({ rows, across }, way, c, p) {
  const s = (p.x - c.x) * across.x + (p.y - c.y) * across.y, t = (p.x - c.x) * way.x + (p.y - c.y) * way.y, i = rows.findIndex(r => r.t >= t);
  if (i < 1) return { t, z: 0 };
  const [q, r] = [rows[i - 1], rows[i]], k = (t - q.t) / (r.t - q.t), w = q.w + (r.w - q.w) * k, u = (s - q.mid - (r.mid - q.mid) * k) / Math.max(1e-9, w);
  return { t, z: Math.abs(u) < 1 ? w * (q.high + (r.high - q.high) * k) * (1 - u * u) * 0.45 : 0 };
}

/** What is left of a convex piece where another one does not cover it, in convex pieces: [piece] itself if they do not meet. */
function cutAway(piece, over) {
  const middle = over.reduce((m, p) => ({ x: m.x + p.x / over.length, y: m.y + p.y / over.length }), { x: 0, y: 0 }), left = [];
  let rest = piece;
  for (let k = 0; k < over.length; k++) {
    const a = over[k], b = over[(k + 1) % over.length], n = v3(b.y - a.y, a.x - b.x, 0), out = (middle.x - a.x) * n.x + (middle.y - a.y) * n.y > 0 ? scale(n, -1) : n;
    if (Math.hypot(n.x, n.y) < 1e-6) continue;
    const { pos, neg } = splitPolygonByPlane(rest, rest.map(() => ({ u: 0, v: 0 })), v3(a.x, a.y, 0), norm(out));
    if (!neg || flatArea(neg.pts) < 1e-5) return [piece];
    if (pos && flatArea(pos.pts) > 1e-5) left.push(pos.pts);
    rest = neg.pts;
  }
  return left;
}

function* blowUpRoom(faces, joints, room) {
  const { ways, c } = waysThrough(room), crown = arcOf(0.9).crown, seams = [];
  faces.forEach((f, i) => { if (f.layer > room.cut) joints[i].forEach((runs, j) => { if (faces[j].layer < room.cut) for (const { a, b } of runs) for (let k = 0; k <= 8; k++) seams.push(v3(a.x + ((b.x - a.x) * k) / 8, a.y + ((b.y - a.y) * k) / 8, 0)); }); });
  const tornBy = (wall, way) => seams.map(p => reliefAt(wall, way, c, p)).filter(({ z }) => z > 4e-3);
  const tryWay = (way) => {
    let wall = wallOf(room, way, c, crown);
    const past = tornBy(wall, way), [low, high] = wall.guide;
    if (past.length) {
      const joined = [Math.min(...past.map(({ t }) => (t < low ? low - t : Infinity))), Math.min(...past.map(({ t }) => (t > high ? t - high : Infinity)))];
      wall = wallOf(room, way, c, crown, joined);
      if (tornBy(wall, way).length) return { bad: Infinity };
    }
    const { mean, most } = strainOf(wall, standAt(wall, 0.9));
    return { way, wall, bad: mean > 0.25 || most > 0.8 ? Infinity : mean + most * 0.05 + wall.shut * 0.5 + wall.rows.length * 0.004 };
  };
  // The best way through is the one on which the paper has to give least, and that does not press the mouth shut.
  // But what is even on both sides stays even: a room with a mouth on either side does not open at one of them alone
  const mirrors = mirrorsOf(room, c), isEven = (way) => mirrors.some(({ x, y }) => { const on = Math.abs(way.x * x + way.y * y); return on > 0.998 || on < 0.063; });
  let best = { bad: Infinity }, even = best;
  for (const way of ways) {
    yield;
    const tried = tryWay(way);
    if (tried.bad < best.bad - 1e-6) best = tried;
    if (tried.bad < even.bad - 1e-6 && isEven(way)) even = tried;
  }
  if (even.bad < Infinity) best = even;
  if (best.bad === Infinity) return null;
  const { way, wall } = best, { across, rows } = wall;
  const spot = (s, t) => v3(c.x + across.x * s + way.x * t, c.y + across.y * s + way.y * t, 0);
  const cornerOf = (i, j) => spot(rows[i].mid + rows[i].w * (-1 + (2 * j) / STRIPS), rows[i].t);
  const halve = (part, on, normal) => { const { pos, neg } = splitPolygonByPlane(part.pts, part.uvs, on, normal); return [pos, neg].map(q => (q && polyArea3D(q.pts) > 1e-7 ? q : null)); };
  // Every sheet is cut along the bends of the wall, so that they all bend alike
  const pieces = [], flat = [];
  for (const f of faces) {
    yield;
    const rest = (part) => { if (part) flat.push({ ...part, f }); };
    let above = { pts: f.pts, uvs: f.uvs };
    for (let i = 0; i < rows.length && above; i++) {
      const [up, band] = halve(above, spot(0, rows[i].t), way);
      above = up;
      if (!band) continue;
      if (!i) { rest(band); continue; }
      let right = band;
      for (let j = 0; j <= STRIPS && right; j++) {
        const p = cornerOf(i - 1, j), q = cornerOf(i, j), L = Math.hypot(q.x - p.x, q.y - p.y), [out, inn] = halve(right, p, v3((q.y - p.y) / L, (p.x - q.x) / L, 0));
        right = out;
        if (!inn) continue;
        if (j) pieces.push({ ...inn, f, i, j }); else rest(inn);
      }
      rest(right);
    }
    rest(above);
  }
  // A panel follows three of its corners; where the fourth would not lie in their plane it bends from corner to corner
  const isPanelFlat = (stand, i, j) => {
    const ids = [[i - 1, j - 1], [i - 1, j], [i, j - 1], [i, j]], [a, b, d, e] = ids.map(([r, n]) => cornerOf(r, n)), [A, B, D, E] = ids.map(([r, n]) => stand[r][n]);
    const det = (b.x - a.x) * (d.y - a.y) - (d.x - a.x) * (b.y - a.y), u = ((e.x - a.x) * (d.y - a.y) - (d.x - a.x) * (e.y - a.y)) / det, v = ((b.x - a.x) * (e.y - a.y) - (e.x - a.x) * (b.y - a.y)) / det;
    return ['x', 't', 'z'].every(k => Math.abs(A[k] + u * (B[k] - A[k]) + v * (D[k] - A[k]) - E[k]) < 1e-4);
  };
  const share = pieces.reduce((sum, p) => sum + polyArea3D(p.pts), 0) / faces.reduce((sum, f) => sum + polyArea3D(f.pts), 0);
  if (share < 0.55) return null; // (a pocket somewhere at the side does not make the model full)
  // (the more of the paper lies beside the room, the less its sides may come closer, for that paper is squeezed)
  const slim = Math.min(1, wall.slim / 0.65), phi = ((26 + 24 * share + 22 * slim * share) * Math.PI) / 180;
  const full = standAt(wall, phi), panels = [];
  // Every corner is seated on the three bends around it: { of, w }
  const seatOn = (r, of) => {
    const [a, b, d] = of.map(([i, j]) => cornerOf(i, j)), det = (b.x - a.x) * (d.y - a.y) - (d.x - a.x) * (b.y - a.y);
    const u = ((r.x - a.x) * (d.y - a.y) - (d.x - a.x) * (r.y - a.y)) / det, v = ((b.x - a.x) * (r.y - a.y) - (r.x - a.x) * (b.y - a.y)) / det;
    return { of, w: [1 - u - v, u, v] };
  };
  const seated = (piece, ofAt) => panels.push({ ...piece, seats: piece.pts.map(r => seatOn(r, ofAt(r))), side: piece.f.layer > room.cut ? 1 : -1 });
  for (const piece of pieces) {
    const { i, j } = piece, a = [i - 1, j - 1], b = [i - 1, j], d = [i, j - 1], e = [i, j], isPoint = (r) => rows[r].w < 1e-6;
    if (isPoint(i - 1) || isPoint(i)) { seated(piece, () => (isPoint(i) ? [a, b, e] : [b, d, e])); continue; }
    const p = cornerOf(...a), q = cornerOf(...e), L = Math.hypot(q.x - p.x, q.y - p.y), normal = v3((q.y - p.y) / L, (p.x - q.x) / L, 0);
    if (isPanelFlat(full.stand, i, j)) { seated(piece, (r) => ((r.x - p.x) * normal.x + (r.y - p.y) * normal.y > 0 ? [a, b, e] : [a, d, e])); continue; }
    const [out, inn] = halve(piece, p, normal);
    if (inn) seated({ ...piece, ...inn }, () => [a, d, e]);
    if (out) seated({ ...piece, ...out }, () => [a, b, e]);
  }
  // Where a sheet was only cut to bend there is nothing to see, and where an old crease lies flat hardly anything
  const lines = faces.map((f, i) => [...f.pts.map((a, k) => ({ a, b: f.pts[(k + 1) % f.pts.length], kind: false })), ...[...joints[i]].flatMap(([j, runs]) => (Math.abs(faces[j].layer - f.layer) < 0.05 ? runs.map(r => ({ ...r, kind: 'crease' })) : []))]);
  const linesOf = new Map(faces.map((f, i) => [f, lines[i]])), all = [...flat, ...panels];
  for (let n = 0; n < all.length; n++) {
    if (n % 100 === 0) yield;
    const p = all[n];
    p.smoothEdges = p.pts.map((q, k) => {
      const r = p.pts[(k + 1) % p.pts.length], x = (q.x + r.x) / 2, y = (q.y + r.y) / 2;
      const on = linesOf.get(p.f).filter(({ a, b }) => { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), t = ((x - a.x) * dx + (y - a.y) * dy) / (L * L); return L > 1e-9 && t > -1e-3 && t < 1.001 && Math.abs(dx * (y - a.y) - dy * (x - a.x)) / L < 1e-5; });
      return on.length ? on.some(l => l.kind) && 'crease' : true;
    });
  }
  // Paper with other sheets right over it need not be drawn when one looks at it from there, unless it ends where they do
  const stacks = new Map(), isOver = (g, f, from) => g !== f && (g.layer > room.cut) === (f.layer > room.cut) && (from === 'above' ? g.layer > f.layer + 0.25 : g.layer < f.layer - 0.25);
  const endsBare = ({ pts, f }, k, from) => {
    const q = pts[k], r = pts[(k + 1) % pts.length], L = Math.hypot(r.x - q.x, r.y - q.y) || 1, m = pts.reduce((sum, p) => add(sum, scale(p, 1 / pts.length)), v3(0, 0, 0));
    const [x, y] = [(q.x + r.x) / 2, (q.y + r.y) / 2], n = { x: (r.y - q.y) / L, y: (q.x - r.x) / L }, side = (x - m.x) * n.x + (y - m.y) * n.y > 0 ? 0.012 : -0.012;
    return !faces.some(g => isOver(g, f, from) && isInside(x + n.x * side, y + n.y * side, g.pts));
  };
  for (const p of panels) { const key = `${p.i},${p.j},${p.side}`; stacks.set(key, [...(stacks.get(key) || []), p]); p.buried = { above: false, below: false }; }
  for (const stack of stacks.values()) {
    yield;
    const [{ i, j }] = stack, whole = [cornerOf(i - 1, j - 1), cornerOf(i - 1, j), cornerOf(i, j), cornerOf(i, j - 1)].filter((q, k, list) => { const o = list[(k + 1) % list.length]; return Math.hypot(q.x - o.x, q.y - o.y) > 1e-6; });
    stack.sort((a, b) => b.f.layer - a.f.layer);
    for (const [from, list] of [['above', stack], ['below', [...stack].reverse()]]) {
      let bare = [whole];
      for (const p of list) {
        const left = bare.flatMap(part => cutAway(part, p.pts));
        p.buried[from] = left.length === bare.length && left.every((q, k) => q === bare[k]) && !p.pts.some((_, n) => endsBare(p, n, from));
        bare = left;
      }
    }
  }
  const facesAt = (e) => {
    const { squeeze, stretch, stand } = standAt(wall, Math.max(1e-3, phi * e)), last = rows.length - 1;
    const at = stand.map(row => row.map(({ x, t, z }) => add(spot(x, t), v3(0, 0, z))));
    // How the paper is turned at the bends (`lit`), and which way is up there: what lies on top of one another stays so,
    // without a gap between one panel and the next, and where it meets the flat paper it lies as that does
    const lit = at.map((row, i) => row.map((_, j) => {
      const [q, r] = [rows[i - 1], rows[i + 1]].map(o => o && !o.isPast === !rows[i].isPast), along = sub(at[r || !q ? Math.min(i + 1, last) : i][j], at[q || !r ? Math.max(i - 1, 0) : i][j]);
      const n = cross(along, sub(row[Math.min(j + 1, STRIPS)], row[Math.max(j - 1, 0)])), L = Math.hypot(n.x, n.y, n.z);
      return L < 1e-9 ? null : scale(n, (n.z < 0 ? -1 : 1) / L);
    }));
    lit.forEach((row, i) => row.forEach((n, j) => { row[j] = n || (lit[i + 1] || lit[i - 1])[j] || UP; }));
    const ups = lit.map((row, i) => row.map((n, j) => (!j || j === STRIPS || rows[i].high < 1e-6 || rows[i].w < 1e-6 ? UP : n)));
    const made = (pts, more, { uvs, f, smoothEdges, buried }) => { const n = polyNormal(pts); return { pts, uvs, layer: f.layer, up: n.z < 0 ? scale(n, -1) : n, smoothEdges, ...(buried ? { buried } : {}), moving: true, ...more }; };
    const mixed = (list, { of, w }) => of.reduce((sum, [i, j], k) => add(sum, scale(list[i][j], w[k])), v3(0, 0, 0));
    const turned = (list, p) => p.seats.map((q) => { const { x, y, z } = norm(mixed(list, q)); return v3(p.side * x, p.side * y, z); });
    return [
      ...flat.map(p => made(p.pts.map((r) => spot(((r.x - c.x) * across.x + (r.y - c.y) * across.y) * squeeze, ((r.x - c.x) * way.x + (r.y - c.y) * way.y) * stretch)), { ups: p.pts.map(() => UP) }, p)),
      ...panels.map(p => made(p.seats.map((q) => { const { x, y, z } = mixed(at, q); return v3(x, y, p.side * z); }), { ups: turned(ups, p), lit: turned(lit, p), bulge: p.side }, p)),
    ];
  };
  yield;
  const stood = facesAt(1);
  return comesApart(all, stood) ? null : { facesAt, room, wall, phi, share, give: giveOf(all, stood), pieces: all, stretch: full.stretch };
}
