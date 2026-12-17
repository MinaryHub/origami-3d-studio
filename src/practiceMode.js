// ============================================================================
// practiceMode.js — Interactive Library Follow-Along ("따라 접기") Engine
// Matches user-drawn fold lines against the current step's 3D guide lines
// across all 25 planar and kinematic origami models.
// ============================================================================

import { v3, worldToCamera, projectPoint } from './math3d.js';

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
    } else if (st && st.type === 'multiFold' && Array.isArray(st.folds)) {
      for (const f of st.folds) {
        if (Array.isArray(f.p1) && Array.isArray(f.p2)) {
          guides.push({
            p1: v3(f.p1[0], f.p1[1], 0),
            p2: v3(f.p2[0], f.p2[1], 0),
            type: f.foldType === 'mountain' ? 'mountain' : 'valley',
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
