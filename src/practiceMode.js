// ============================================================================
// practiceMode.js — Interactive Library Follow-Along ("따라 접기") Engine
// Finds what to fold in the current step of any planar or kinematic model, and reads
// whether the hand carries the paper that moves, traces its line, or holds another place.
// ============================================================================

import { v3, sub, buildCamera, worldToCamera, projectPoint } from './math3d.js';

/**
 * Extract the target 3D guide segment(s) for a given Library step.
 * Works uniformly for both planar steps and kinematic models!
 */
export function extractStepPracticeGuides(model, stepIdx, compiledPlanar) {
  if (!model || !Array.isArray(model.steps) || stepIdx < 0 || stepIdx >= model.steps.length) {
    return [];
  }
  // 1. Sample frame slightly into the step (t = 0.08) so active guides are populated
  let frame = null;
  try {
    if (typeof model.evaluate === 'function') {
      frame = model.evaluate(stepIdx, 0.08);
    } else if (compiledPlanar && typeof compiledPlanar.evaluate === 'function') {
      frame = compiledPlanar.evaluate(stepIdx, 0.08);
    }
  } catch {
    frame = null;
  }

  const guides = [];
  if (frame && Array.isArray(frame.guides) && frame.guides.length > 0) {
    for (const g of frame.guides) {
      if (!g || !g.p1 || !g.p2) continue;
      const len = Math.hypot(g.p2.x - g.p1.x, g.p2.y - g.p1.y, (g.p2.z || 0) - (g.p1.z || 0));
      if (len < 0.04) continue;
      guides.push({
        p1: v3(g.p1.x, g.p1.y, g.p1.z || 0),
        p2: v3(g.p2.x, g.p2.y, g.p2.z || 0),
        type: g.type || 'valley',
        ...(g.span ? { span: g.span } : {}),
      });
    }
  }

  // Fallback for planar/kinematic steps that don't emit explicit crease guides (e.g., flip, rotate, compact stow)
  if (guides.length === 0) {
    const st = model.steps[stepIdx];
    if (st && Array.isArray(st.p1) && Array.isArray(st.p2)) {
      guides.push({
        p1: v3(st.p1[0], st.p1[1], 0),
        p2: v3(st.p2[0], st.p2[1], 0),
        type: st.type === 'mountain' ? 'mountain' : 'valley',
      });
    } else if (st && Array.isArray(st.folds)) {
      for (const f of st.folds) {
        if (Array.isArray(f.p1) && Array.isArray(f.p2)) {
          guides.push({
            p1: v3(f.p1[0], f.p1[1], 0),
            p2: v3(f.p2[0], f.p2[1], 0),
            type: (f.foldType || f.foldDir) === 'mountain' ? 'mountain' : 'valley',
          });
        }
      }
    } else if (frame && Array.isArray(frame.faces) && frame.faces.length > 0) {
      // Compute live 3D bounds of the current sheet and emit an intuitive swipe-across action guide
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, sumZ = 0, cnt = 0;
      for (const f of frame.faces) {
        for (const p of (f.pts || [])) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
          sumZ += (p.z || 0);
          cnt++;
        }
      }
      if (Number.isFinite(minX) && cnt > 0) {
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const cz = sumZ / cnt;
        const spanX = Math.max(0.45, (maxX - minX) * 0.36);
        guides.push({
          p1: v3(cx - spanX, cy, cz),
          p2: v3(cx + spanX, cy, cz),
          type: 'action',
        });
      }
    }
  }

  return guides;
}

/**
 * Evaluate how closely a user's 2D screen stroke (a -> b) matches any active
 * 3D target guide line projected onto screen space.
 * Returns { matched, score, guideIndex } — forgiving enough for touch fingers
 * while still ensuring the user actually traced along the target fold line!
 */
export function matchStrokeToPracticeGuides(strokeA, strokeB, guides, cam, width, height) {
  if (!strokeA || !strokeB || !cam || !Array.isArray(guides) || guides.length === 0) {
    return { matched: false, score: 0, guideIndex: -1 };
  }
  const sdx = strokeB.x - strokeA.x;
  const sdy = strokeB.y - strokeA.y;
  const sLen = Math.hypot(sdx, sdy);
  if (sLen < 24) return { matched: false, score: 0, guideIndex: -1 };

  const sux = sdx / sLen;
  const suy = sdy / sLen;
  let bestScore = 0;
  let bestIdx = -1;

  for (let i = 0; i < guides.length; i++) {
    const g = guides[i];
    const c1 = worldToCamera(g.p1, cam);
    const c2 = worldToCamera(g.p2, cam);
    if (c1.z <= 0.1 || c2.z <= 0.1) continue;
    const p1 = projectPoint(c1, width, height);
    const p2 = projectPoint(c2, width, height);
    const gdx = p2.x - p1.x;
    const gdy = p2.y - p1.y;
    const gLen = Math.hypot(gdx, gdy);
    if (gLen < 14) continue;

    const gux = gdx / gLen;
    const guy = gdy / gLen;
    // Direction alignment (either direction along the crease line counts!)
    const cosAng = Math.abs(sux * gux + suy * guy);
    if (cosAng < 0.88) continue; // within ~28 degrees

    // Perpendicular distance from stroke midpoint and endpoints to the infinite guide line
    const perpDist = (pt) => Math.abs((pt.x - p1.x) * (-guy) + (pt.y - p1.y) * gux);
    const mid = { x: (strokeA.x + strokeB.x) * 0.5, y: (strokeA.y + strokeB.y) * 0.5 };
    const maxTolPx = Math.max(32, Math.min(64, gLen * 0.24));
    const dMid = perpDist(mid);
    const dMax = Math.max(perpDist(strokeA), perpDist(strokeB));
    if (dMid > maxTolPx || dMax > maxTolPx * 1.45) continue;

    // Overlap along the guide segment
    const projA = (strokeA.x - p1.x) * gux + (strokeA.y - p1.y) * guy;
    const projB = (strokeB.x - p1.x) * gux + (strokeB.y - p1.y) * guy;
    const minP = Math.min(projA, projB);
    const maxP = Math.max(projA, projB);
    const overlap = Math.max(0, Math.min(gLen, maxP) - Math.max(0, minP));
    const coverage = overlap / gLen;
    if (coverage < 0.25) continue;

    const score = cosAng * 0.45 + Math.max(0, 1 - dMid / maxTolPx) * 0.35 + Math.min(1, coverage) * 0.2;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return {
    matched: bestIdx >= 0 && bestScore >= 0.48,
    score: bestScore,
    guideIndex: bestIdx,
  };
}

/**
 * Identify a primary movable corner vertex and its reflected landing target
 * across the first active fold guide so Practice Mode can show an intuitive
 * drag-corner target alongside the dashed crease line.
 */
export function extractPracticeCornerHint(frame, guides) {
  if (!frame || !Array.isArray(frame.faces) || !Array.isArray(guides) || guides.length === 0) {
    return null;
  }
  const g = guides[0];
  if (!g || g.type === 'action' || !g.p1 || !g.p2) return null;
  const ax = g.p2.x - g.p1.x;
  const ay = g.p2.y - g.p1.y;
  const az = (g.p2.z || 0) - (g.p1.z || 0);
  const aLen = Math.hypot(ax, ay, az);
  if (aLen < 0.05) return null;
  const ux = ax / aLen, uy = ay / aLen, uz = az / aLen;
  // In-plane perpendicular (XY dominant for origami sheets)
  const rawNx = -uy, rawNy = ux;
  const nLen = Math.hypot(rawNx, rawNy);
  if (nLen < 1e-4) return null;
  const nx = rawNx / nLen, ny = rawNy / nLen;

  let posCount = 0, negCount = 0;
  let bestPos = null, bestPosDist = 0;
  let bestNeg = null, bestNegDist = 0;

  for (const f of frame.faces) {
    for (const p of (f.pts || [])) {
      const dx = p.x - g.p1.x;
      const dy = p.y - g.p1.y;
      const sd = dx * nx + dy * ny;
      if (sd > 0.06) {
        posCount++;
        if (sd > bestPosDist) { bestPosDist = sd; bestPos = p; }
      } else if (sd < -0.06) {
        negCount++;
        if (-sd > bestNegDist) { bestNegDist = -sd; bestNeg = p; }
      }
    }
  }
  if (!bestPos && !bestNeg) return null;
  // Prefer the smaller-vertex-count side (or shorter overhang flap) as the movable corner
  let src = null;
  if (bestPos && !bestNeg) src = bestPos;
  else if (bestNeg && !bestPos) src = bestNeg;
  else if (posCount !== negCount) src = posCount < negCount ? bestPos : bestNeg;
  else src = bestPosDist <= bestNegDist ? bestPos : bestNeg;

  const dx = src.x - g.p1.x, dy = src.y - g.p1.y, dz = (src.z || 0) - (g.p1.z || 0);
  const tProj = dx * ux + dy * uy + dz * uz;
  const foot = v3(g.p1.x + ux * tProj, g.p1.y + uy * tProj, (g.p1.z || 0) + uz * tProj);
  const target = v3(2 * foot.x - src.x, 2 * foot.y - src.y, 2 * foot.z - (src.z || 0));
  return {
    fromPt: v3(src.x, src.y, src.z || 0),
    toPt: target,
    footPt: foot,
  };
}

/**
 * What a hand is up to once it has set out by (dx, dy) on the screen: it carries the paper it holds ('carry'), runs along
 * the dashed line it began beside ('trace'), or holds a place that stays where it is in this step ('astray').
 * `line`: the way the dashed line runs that it began beside, or null; `offWay`: how far (deg) it sets out from the way the
 * paper in the hand goes, or null when that does not move.
 */
export function practiceIntent(dx, dy, line, offWay) {
  const long = Math.hypot(dx, dy) * (line ? Math.hypot(line.x, line.y) : 0);
  const offLine = long > 1e-9 ? (Math.asin(Math.min(1, Math.abs(dx * line.y - dy * line.x) / long)) * 180) / Math.PI : 90;
  if (offWay !== null && (offLine > 28 || offWay < 45)) return 'carry';
  return offLine <= 40 ? 'trace' : 'astray';
}

/**
 * The view a step is folded in, out of `views` = [{ yaw, pitch, … }]: the first one, unless from there hardly anything is
 * seen to move along `path` (a wing that is raised towards the eye) or paper lies over the spot to be taken, see `isHidden(p, view)`.
 */
export function bestPracticeView(path, views, isHidden = () => false) {
  if (!path || path.length < 2) return views[0];
  const a = path[0], b = path[path.length - 1], way = sub(b, a), far = Math.hypot(way.x, way.y, way.z) || 1;
  const rated = views.map((view) => {
    const { right, up } = buildCamera(view.yaw, view.pitch, 1), [across, along] = [right, up].map(d => way.x * d.x + way.y * d.y + way.z * d.z);
    return { view, k: (Math.hypot(across, along) / far) * (isHidden(a, view) ? 0.4 : 1) };
  });
  return rated[0].k >= 0.5 ? views[0] : rated.reduce((m, r) => (r.k > m.k + 0.08 ? r : m)).view;
}

/** Does this way through space lead around behind the sheet, for an eye in the direction `toEye`? (What hung down and is raised comes to the front.) */
export function leadsBehind(path, toEye) {
  if (!path || path.length < 3) return false;
  const near = path.map(p => p.x * toEye.x + p.y * toEye.y + (p.z || 0) * toEye.z), a = path[0], b = path[path.length - 1], first = near[0], last = near[path.length - 1];
  const across = Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0));
  const bulge = near.map((d, i) => d - first - ((last - first) * i) / (path.length - 1)).reduce((m, d) => (Math.abs(d) > Math.abs(m) ? d : m), 0);
  return bulge < -0.12 * across && last - first < 0.55 * across; // (what goes down the sheet comes nearer to an eye before the desk, too)
}
