// ============================================================================
// foldPictures.js — Small drawings of folded paper: what comes out if it is folded this way or that
// ============================================================================
import { v3, add, dot, scale, dist, polyNormal, polyArea3D, turnFlat } from './math3d.js';
import { materialPointAt } from './handFold.js';

const LINE = '#4a4038';
const TILT = 0.85; // paper that stands is looked at from the front
const rgbOf = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb) => `#${rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`;

/** The colour of the paper that was folded: light paper gets a warm touch, any other is made lighter. */
function tinted(color) {
  const rgb = rgbOf(color), isLight = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11 > 170;
  return hexOf(rgbOf(isLight ? '#e4572e' : '#ffffff').map((c, i) => rgb[i] + (c - rgb[i]) * (isLight ? 0.24 : 0.38)));
}

/** What a step has done to the paper: how it lies `after` it, and which pieces of it moved; `creases`: those it has left are drawn, too. */
export function outcomeOf(before, after, creases = []) {
  const moved = new Set(after.filter(({ pts, uvs }) => {
    const n = pts.length, was = materialPointAt(before, uvs.reduce((m, q) => ({ u: m.u + q.u / n, v: m.v + q.v / n }), { u: 0, v: 0 }));
    return was && dist(was, pts.reduce((m, q) => add(m, scale(q, 1 / n)), v3(0, 0, 0))) > 1e-3;
  }));
  const at = (u, v) => materialPointAt(after, { u, v }), marks = after.some(f => f.layer !== after[0].layer) ? [] : creases.map(c => [at(c.u1, c.v1), at(c.u2, c.v2)]).filter(([a, b]) => a && b);
  return { faces: after, moved, marks };
}

/** The paper as one sees it: each piece with its corners { x, y } in the picture (y down), the nearest last. */
function seenFrom(faces, { isBack, spin }) {
  const side = isBack ? -1 : 1, normals = faces.map(f => polyNormal(f.pts)), stands = normals.map(n => Math.abs(n.z) < 0.98), isFlat = !stands.includes(true);
  const [c, s] = isFlat ? [1, 0] : [Math.cos(TILT), Math.sin(TILT)];
  // Paper that stands is looked at from the front, or a little from the side where one would see but its edge
  const from = (turn) => {
    const right = turnFlat(v3(side, 0, 0), -spin - turn), up = turnFlat(v3(0, 1, 0), -spin - turn), toEye = normals.map(n => n.z * side * c - dot(n, up) * s);
    return { right, up, toEye, shown: stands.length && toEye.reduce((sum, e, i) => sum + (stands[i] ? Math.abs(e) * polyArea3D(faces[i].pts) : 0), 0) };
  };
  const views = isFlat ? [from(0)] : [from(0), from(0.55), from(-0.55)], most = Math.max(...views.map(v => v.shown)), { right, up, toEye } = views.find(v => v.shown >= most * 0.6);
  return faces.map((f, i) => ({
    f, stands: stands[i], isFront: toEye[i] >= 0, spots: f.pts.map(p => ({ x: dot(p, right), y: -(dot(p, up) * c + (p.z || 0) * side * s) })),
    depth: stands[i] ? 1e3 - f.pts.reduce((sum, p) => sum + dot(p, up), 0) / f.pts.length : f.layer * side,
  })).sort((a, b) => a.depth - b.depth);
}

/** Which edges of a piece are edges of its sheet: those along which the paper does not go on, flat, in another piece. */
function rimOf({ f }, pieces) {
  const beside = pieces.filter(q => q.f !== f && Math.abs(q.f.layer - f.layer) < 0.05 && !q.stands).map(q => q.f.uvs);
  return f.uvs.map((a, k) => {
    const b = f.uvs[(k + 1) % f.uvs.length], u = (a.u + b.u) / 2, v = (a.v + b.v) / 2;
    return !beside.some(other => other.some((c, n) => {
      const d = other[(n + 1) % other.length], x = d.u - c.u, y = d.v - c.v, L = Math.hypot(x, y), t = ((u - c.u) * x + (v - c.v) * y) / (L * L || 1);
      return L > 1e-6 && t > -1e-3 && t < 1.001 && Math.abs((u - c.u) * y - (v - c.v) * x) / L < 1e-3 && Math.abs((b.u - a.u) * y - (b.v - a.v) * x) < 1e-2 * L * Math.hypot(b.u - a.u, b.v - a.v);
    }));
  });
}

const frameOf = (spots) => ({ x0: Math.min(...spots.map(p => p.x)), x1: Math.max(...spots.map(p => p.x)), y0: Math.min(...spots.map(p => p.y)), y1: Math.max(...spots.map(p => p.y)) });

/**
 * Pictures of what comes out of several ways to fold: [svg], all on the same scale. `ways`: what each has done to the paper
 * (see outcomeOf). They show the place where something happens, as it is seen on the table: `isBack`, `spin` (see buildCamera).
 */
export function picturesOfWays(ways, { isBack = false, spin = 0, front = '#ffffff', back = '#ffffff', width = 46, height = 36 } = {}) {
  const seen = ways.map(({ faces, moved }) => { const pieces = seenFrom(faces, { isBack, spin }); return pieces.map(q => ({ ...q, isMoved: moved.has(q.f) })); });
  const pieces = seen.flat(), all = frameOf(pieces.flatMap(q => q.spots)), hot = pieces.filter(q => q.isMoved), near = hot.length ? frameOf(hot.flatMap(q => q.spots)) : all;
  // The flap with some paper around it, but never so near that one no longer knows where that is
  const whole = Math.max(all.x1 - all.x0, ((all.y1 - all.y0) * width) / height) * 1.14;
  let wide = Math.max((near.x1 - near.x0) * 1.35, ((near.y1 - near.y0) * 1.35 * width) / height, whole * 0.45);
  if (wide > whole * 0.8) wide = whole;
  const middle = (a, b, from, to, room) => (to - from < room ? (from + to) / 2 : Math.max(from + room / 2, Math.min(to - room / 2, (a + b) / 2)));
  const edge = wide * 0.06, x = middle(near.x0, near.x1, all.x0 - edge, all.x1 + edge, wide), y = middle(near.y0, near.y1, all.y0 - edge, all.y1 + edge, (wide * height) / width);
  const k = width / wide, at = (p) => `${((p.x - x) * k + width / 2).toFixed(1)} ${((p.y - y) * k + height / 2).toFixed(1)}`;
  const isIn = ({ spots }) => { const b = frameOf(spots); return (b.x1 - x) * k > -width / 2 - 1 && (b.x0 - x) * k < width / 2 + 1 && (b.y1 - y) * k > -height / 2 - 1 && (b.y0 - y) * k < height / 2 + 1; };
  const colors = { true: { true: tinted(front), false: tinted(back) }, false: { true: front, false: back } };
  const side = isBack ? -1 : 1, right = turnFlat(v3(side, 0, 0), -spin), up = turnFlat(v3(0, 1, 0), -spin);
  return seen.map((sheets, i) => {
    let hidden = ways[i].marks.map(ends => `M${ends.map(p => at({ x: dot(p, right), y: -dot(p, up) })).join('L')}`).join('');
    const drawn = sheets.filter(isIn).map((q) => {
      const { spots, isMoved, isFront } = q, rim = rimOf(q, sheets), isWhole = rim.every(Boolean), ring = `M${spots.map(at).join('L')}Z`;
      const lines = isWhole ? '' : rim.map((on, n) => (on ? `M${at(spots[n])}L${at(spots[(n + 1) % spots.length])}` : '')).join('');
      if (isMoved) hidden += isWhole ? ring : lines;
      const fill = colors[isMoved][isFront];
      return `<path d="${ring}" fill="${fill}" stroke="${isWhole ? LINE : fill}"${isWhole ? '' : ' stroke-width=".4"'}/>${lines && `<path d="${lines}" fill="none" stroke="${LINE}"/>`}`;
    });
    return `<svg class="way-pic" viewBox="0 0 ${width} ${height}" aria-hidden="true"><g stroke-width=".9" stroke-linejoin="round" stroke-linecap="round">${drawn.join('')}</g>${hidden && `<path d="${hidden}" fill="none" stroke="${LINE}" stroke-width=".7" stroke-dasharray="1.6 1.6" opacity=".55"/>`}</svg>`;
  });
}
