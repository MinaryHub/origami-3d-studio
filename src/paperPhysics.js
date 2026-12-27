// ============================================================================
// paperPhysics.js — Real Paper Physics Engine (Phase 1 + Phase 2)
//   Phase 1: Paper Material Presets, 2nd-Order Damped Spring Dynamics,
//            Elastic Springback, Watertight Crease Memory Relief
//   Phase 2: Lightweight XPBD Inextensible 3D Origami Mesh Solver
//            (edge-length conservation + dihedral crease/facet bending +
//             plasticity + inflate / pullApart / foldAll modes)
// ============================================================================

import { v3, add, sub, scale, dot, cross, norm, dist, polyNormal, polyCentroid } from './math3d.js';

export const PAPER_MATERIALS = {
  origami: {
    id: 'origami',
    stiffness: 1.0,
    springbackDeg: 4.5,
    creaseMemoryDeg: 5.5,
    thicknessMul: 1.0,
    damping: 0.72,
    springOmega: 15.5,
    bendRadiusMul: 1.0,
    unfoldSnap: 1.15,
    gravitySag: 0.018,
    plasticity: 0.45,
    specularBoost: 0.0,
  },
  washi: {
    id: 'washi',
    stiffness: 0.78,
    springbackDeg: 3.0,
    creaseMemoryDeg: 4.0,
    thicknessMul: 1.12,
    damping: 0.86,
    springOmega: 11.8,
    bendRadiusMul: 1.24,
    unfoldSnap: 0.92,
    gravitySag: 0.032,
    plasticity: 0.35,
    specularBoost: -0.05,
  },
  cardstock: {
    id: 'cardstock',
    stiffness: 1.48,
    springbackDeg: 9.5,
    creaseMemoryDeg: 8.5,
    thicknessMul: 1.42,
    damping: 0.58,
    springOmega: 19.2,
    bendRadiusMul: 1.42,
    unfoldSnap: 1.42,
    gravitySag: 0.008,
    plasticity: 0.30,
    specularBoost: 0.02,
  },
  foil: {
    id: 'foil',
    stiffness: 0.58,
    springbackDeg: 0.6,
    creaseMemoryDeg: 11.5,
    thicknessMul: 0.82,
    damping: 0.94,
    springOmega: 14.0,
    bendRadiusMul: 0.52,
    unfoldSnap: 0.78,
    gravitySag: 0.004,
    plasticity: 0.88,
    specularBoost: 0.22,
  },
};

export function getPaperMaterial(id) {
  return PAPER_MATERIALS[id] || PAPER_MATERIALS.origami;
}

function physClamp(x, lo, hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

// ---------------------------------------------------------------------------
// Phase 1A: Second-order damped spring dynamics
// ---------------------------------------------------------------------------
export function createSpringState(value, velocity = 0) {
  return { x: Number.isFinite(value) ? value : 0, v: Number.isFinite(velocity) ? velocity : 0 };
}

export function stepDampedSpring(spring, target, dt, materialId = 'origami', opts = {}) {
  const mat = getPaperMaterial(materialId);
  const clampedDt = physClamp(Number.isFinite(dt) ? dt : 1 / 60, 0, 0.15);
  const omega = (opts.omegaMul || 1) * mat.springOmega;
  const zeta = physClamp((opts.dampingMul || 1) * mat.damping, 0.35, 1.35);
  let x = spring ? spring.x : target;
  let v = spring ? spring.v : 0;

  if (clampedDt > 0) {
    const subSteps = Math.max(1, Math.ceil(clampedDt * 120 - 1e-9));
    const h = clampedDt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      const a = -omega * omega * (x - target) - 2 * zeta * omega * v;
      v += a * h;
      x += v * h;
    }
  }
  const settled = Math.abs(x - target) < 1e-3 && Math.abs(v) < 8e-3;
  if (settled) {
    x = target;
    v = 0;
  }
  return { x, v, settled };
}

/**
 * Has a flap on a spring come to where it goes? Lying open (0) or shut (1) the table stops it, so there it has
 * landed on arrival; anywhere between it swings to and fro until no eye can tell.
 */
export function hasLanded({ x, v, settled }, to) {
  if (settled) return true;
  if (to <= 0) return x < 0.004;
  if (to >= 1) return x > 0.996;
  return Math.abs(x - to) < 0.003 && Math.abs(v) < 0.06;
}

// ---------------------------------------------------------------------------
// Phase 1B: Elastic Springback Angle
// ---------------------------------------------------------------------------
export function computeSpringbackDeg(materialId = 'origami', stackDepth = 1, angleDeg = 180) {
  if (angleDeg < 150) return 0;
  const mat = getPaperMaterial(materialId);
  const depthFactor = 1 + 0.16 * Math.min(8, Math.max(0, (stackDepth || 1) - 1));
  return Math.min(18, mat.springbackDeg * depthFactor);
}

// ---------------------------------------------------------------------------
// Phase 1C: Watertight Crease Memory Relief
// ---------------------------------------------------------------------------
function physPointSegDist2D(u, v, u1, v1, u2, v2) {
  const dx = u2 - u1;
  const dy = v2 - v1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-10) return Math.hypot(u - u1, v - v1);
  const t = physClamp(((u - u1) * dx + (v - v1) * dy) / l2, 0, 1);
  return Math.hypot(u - (u1 + dx * t), v - (v1 + dy * t));
}

function physExtractCreaseUV(c) {
  if (!c) return null;
  if (Number.isFinite(c.u1) && Number.isFinite(c.v1) && Number.isFinite(c.u2) && Number.isFinite(c.v2)) {
    return { u1: c.u1, v1: c.v1, u2: c.u2, v2: c.v2, type: c.type || 'valley' };
  }
  return null;
}

export function applyCreaseMemoryRelief(faces, creases, materialId = 'origami', opts = {}) {
  if (!faces || !faces.length || !creases || !creases.length) return faces;
  if (opts.enabled === false) return faces;
  const mat = getPaperMaterial(materialId);
  if (mat.creaseMemoryDeg <= 0.05) return faces;

  const segs = [];
  for (let i = 0; i < creases.length; i++) {
    const s = physExtractCreaseUV(creases[i]);
    if (!s) continue;
    const L = Math.hypot(s.u2 - s.u1, s.v2 - s.v1);
    if (L > 1e-4) segs.push(s);
  }
  if (!segs.length) return faces;

  // Detect whether paper is mostly flat (skip actively bending strips & 3D shells unless forced)
  let minL = Infinity, maxL = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let hasBent = false;
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    if (f.bent) { hasBent = true; break; }
    const l = f.layer || 0;
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
    for (let k = 0; k < f.pts.length; k++) {
      const z = f.pts[k].z || 0;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  if (hasBent) return faces;
  if (!opts.force) {
    if ((maxZ - minZ) > 0.03) return faces;
    for (let i = 0; i < faces.length; i++) {
      const up = faces[i].up;
      if (up && Math.abs(up.z) < 0.96) return faces;
    }
  }

  const stackSpan = Math.max(1, Number.isFinite(maxL - minL) ? maxL - minL + 1 : 1);
  // Subtle tent relief scaled by material memory & damped across thicker stacks
  const amp = (mat.creaseMemoryDeg * Math.PI / 180) * 0.045 / Math.sqrt(stackSpan);
  const band = 0.22;
  const maxDisp = Math.min(0.022, amp * 1.35);

  const reliefAtUV = (u, v) => {
    let dz = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const d = physPointSegDist2D(u, v, s.u1, s.v1, s.u2, s.v2);
      if (d < band) {
        const sign = s.type === 'mountain' ? 1 : -1;
        dz += sign * amp * (1 - d / band);
      }
    }
    return physClamp(dz, -maxDisp, maxDisp);
  };

  // Use a single consistent displacement axis (Z) across flat sheets so overlapping
  // stacked layers keep identical spacing and zero depth-sort inversions!
  return faces.map(f => {
    if (!f.uvs || f.uvs.length !== f.pts.length) return f;
    const up = f.up || v3(0, 0, 1);
    const isFlatZ = Math.abs(up.z) > 0.92;
    const dispAxis = isFlatZ ? v3(0, 0, 1) : up;
    // Scale slightly down for tilted faces so relief stays gentle
    const tiltScale = isFlatZ ? 1.0 : 0.45;
    const pts = f.pts.map((p, k) => {
      const dz = reliefAtUV(f.uvs[k].u, f.uvs[k].v) * tiltScale;
      if (Math.abs(dz) < 1e-7) return p;
      return v3(p.x + dispAxis.x * dz, p.y + dispAxis.y * dz, (p.z || 0) + dispAxis.z * dz);
    });
    return { ...f, pts };
  });
}

// ---------------------------------------------------------------------------
// Phase 2: Lightweight XPBD Inextensible 3D Origami Mesh Solver
// ---------------------------------------------------------------------------
function xpbdSegMatchCrease(ua, va, ub, vb, creases, tol = 0.015) {
  let best = null;
  let bestDist = tol;
  for (let i = 0; i < creases.length; i++) {
    const s = physExtractCreaseUV(creases[i]);
    if (!s) continue;
    const da = physPointSegDist2D(ua, va, s.u1, s.v1, s.u2, s.v2);
    const db = physPointSegDist2D(ub, vb, s.u1, s.v1, s.u2, s.v2);
    const mx = Math.max(da, db);
    if (mx < bestDist) {
      bestDist = mx;
      best = s.type === 'mountain' ? 'mountain' : 'valley';
    }
  }
  return best;
}

function xpbdDihedralAngle(pa, pb, pc, pd) {
  const e = sub(pb, pa);
  const el = Math.hypot(e.x, e.y, e.z);
  if (el < 1e-9) return 0;
  const eDir = scale(e, 1 / el);
  const n1Raw = cross(e, sub(pc, pa));
  const n2Raw = cross(sub(pd, pa), e);
  const l1 = Math.hypot(n1Raw.x, n1Raw.y, n1Raw.z);
  const l2 = Math.hypot(n2Raw.x, n2Raw.y, n2Raw.z);
  if (l1 < 1e-9 || l2 < 1e-9) return 0;
  const n1 = scale(n1Raw, 1 / l1);
  const n2 = scale(n2Raw, 1 / l2);
  const cosA = physClamp(dot(n1, n2), -1, 1);
  const sinA = dot(cross(n1, n2), eDir);
  return Math.atan2(sinA, cosA);
}

/**
 * Compute exact dihedral angle gradients (Bridson/Müller formulation) with respect
 * to the 4 vertices (pa, pb, pc, pd) of two triangles (a,b,c) and (b,a,d).
 */
function xpbdDihedralGradients(pa, pb, pc, pd) {
  const e = sub(pb, pa);
  const eLen = Math.hypot(e.x, e.y, e.z);
  if (eLen < 1e-7) return null;
  const n1 = cross(e, sub(pc, pa));
  const n2 = cross(sub(pd, pa), e);
  const n1Sq = dot(n1, n1);
  const n2Sq = dot(n2, n2);
  if (n1Sq < 1e-12 || n2Sq < 1e-12) return null;

  const gc = scale(n1, eLen / n1Sq);
  const gd = scale(n2, eLen / n2Sq);
  const invE2 = 1 / (eLen * eLen);
  const uAC = dot(sub(pc, pa), e) * invE2;
  const uAD = dot(sub(pd, pa), e) * invE2;
  const ga = add(scale(gc, uAC - 1), scale(gd, uAD - 1));
  const gb = add(scale(gc, -uAC), scale(gd, -uAD));

  const n1U = scale(n1, 1 / Math.sqrt(n1Sq));
  const n2U = scale(n2, 1 / Math.sqrt(n2Sq));
  const eDir = scale(e, 1 / eLen);
  const cosA = physClamp(dot(n1U, n2U), -1, 1);
  const sinA = dot(cross(n1U, n2U), eDir);
  const theta = Math.atan2(sinA, cosA);

  return { theta, ga, gb, gc, gd };
}

function xpbdBuildMesh(faces, creases = [], paperW = 2, paperH = 2, materialId = 'origami') {
  const mat = getPaperMaterial(materialId);
  const verts = []; // { x, y, z, px, py, pz, vx, vy, vz, u, v, invM, layerRef, pinned }
  const tris = [];  // { a, b, c, layer, up, faceIdx }

  // Weld vertices sharing same quantized UV & belonging to the same connected layer/fold seam
  const uvBuckets = new Map();
  const findOrCreateVert = (p, uv, layer, up) => {
    const qx = Math.round(uv.u * 2000);
    const qy = Math.round(uv.v * 2000);
    const key = `${qx},${qy}`;
    let list = uvBuckets.get(key);
    if (!list) { list = []; uvBuckets.set(key, list); }
    for (let i = 0; i < list.length; i++) {
      const vi = list[i];
      const vt = verts[vi];
      const uvClose = Math.hypot(vt.u - uv.u, vt.v - uv.v) < 2e-4;
      if (!uvClose) continue;
      const sameLayer = Math.abs(vt.layerRef - layer) < 0.05;
      const sharedFoldSeam = Math.hypot(vt.x - p.x, vt.y - p.y, vt.z - p.z) < 0.03;
      if (sameLayer || sharedFoldSeam) {
        vt.layerMin = Math.min(vt.layerMin, layer);
        vt.layerMax = Math.max(vt.layerMax, layer);
        return vi;
      }
    }
    const idx = verts.length;
    verts.push({
      x: p.x, y: p.y, z: p.z || 0,
      ox: p.x, oy: p.y, oz: p.z || 0,
      vx: 0, vy: 0, vz: 0,
      u: uv.u, v: uv.v,
      invM: 1.0,
      layerRef: layer,
      layerMin: layer,
      layerMax: layer,
      upRef: up ? { x: up.x, y: up.y, z: up.z } : { x: 0, y: 0, z: 1 },
      pinned: false,
      target: null,
    });
    list.push(idx);
    return idx;
  };

  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    if (!f.pts || f.pts.length < 3) continue;
    const layer = f.layer || 0;
    const up = f.up || v3(0, 0, 1);
    const uvs = f.uvs && f.uvs.length === f.pts.length
      ? f.uvs
      : f.pts.map(p => ({ u: 0.5 + p.x / Math.max(0.5, paperW), v: 0.5 + p.y / Math.max(0.5, paperH) }));
    const idxs = f.pts.map((p, k) => findOrCreateVert(p, uvs[k], layer, up));
    for (let k = 1; k < idxs.length - 1; k++) {
      const a = idxs[0], b = idxs[k], c = idxs[k + 1];
      if (a === b || b === c || a === c) continue;
      const area2 = Math.hypot(
        cross(sub(verts[b], verts[a]), sub(verts[c], verts[a])).x,
        cross(sub(verts[b], verts[a]), sub(verts[c], verts[a])).y,
        cross(sub(verts[b], verts[a]), sub(verts[c], verts[a])).z
      );
      if (area2 < 1e-7) continue;
      tris.push({ a, b, c, layer, up, faceIdx: fi });
    }
  }

  // Build unique edges and adjacency for dihedral constraints
  const edgeMap = new Map();
  const edges = []; // { a, b, restLen, compliance }
  const addTriEdge = (u, v, opp, triIdx) => {
    const lo = Math.min(u, v), hi = Math.max(u, v);
    const key = `${lo}:${hi}`;
    let rec = edgeMap.get(key);
    if (!rec) {
      const va = verts[lo], vb = verts[hi];
      const uvLen = Math.hypot((vb.u - va.u) * paperW, (vb.v - va.v) * paperH);
      const wLen = Math.hypot(vb.x - va.x, vb.y - va.y, vb.z - va.z);
      const restLen = uvLen > 1e-5 ? uvLen : wLen;
      const ei = edges.length;
      edges.push({ a: lo, b: hi, restLen, compliance: 1e-6, lambda: 0 });
      rec = { ei, tris: [] };
      edgeMap.set(key, rec);
    }
    rec.tris.push({ u, v, opp, triIdx });
  };

  for (let ti = 0; ti < tris.length; ti++) {
    const t = tris[ti];
    addTriEdge(t.a, t.b, t.c, ti);
    addTriEdge(t.b, t.c, t.a, ti);
    addTriEdge(t.c, t.a, t.b, ti);
  }

  // Build shared-edge dihedral constraints (crease edges vs stiff internal facet edges)
  const hinges = [];
  for (const rec of edgeMap.values()) {
    if (rec.tris.length !== 2) continue;
    const t0 = rec.tris[0];
    const t1 = rec.tris[1];
    // Ensure consistent opposite orientation along shared edge
    const a = t0.u, b = t0.v, c = t0.opp, d = t1.opp;
    if (c === d) continue;
    const va = verts[a], vb = verts[b];
    const creaseType = xpbdSegMatchCrease(va.u, va.v, vb.u, vb.v, creases, 0.018);
    const initAng = xpbdDihedralAngle(verts[a], verts[b], verts[c], verts[d]);
    const isCrease = !!creaseType;
    hinges.push({
      a, b, c, d,
      isCrease,
      creaseType: creaseType || null,
      restAngle: initAng,
      targetAngle: initAng,
      compliance: (isCrease ? 0.008 : 0.0008) / Math.max(0.25, mat.stiffness),
      lambda: 0,
    });
  }

  return { verts, tris, edges, hinges, mat };
}

export class OrigamiXPBDSolver {
  constructor(faces, creases = [], options = {}) {
    this.paperW = options.paperWidth || 2;
    this.paperH = options.paperHeight || 2;
    this.materialId = options.materialId || 'origami';
    const mesh = xpbdBuildMesh(faces, creases, this.paperW, this.paperH, this.materialId);
    this.verts = mesh.verts;
    this.tris = mesh.tris;
    this.edges = mesh.edges;
    this.hinges = mesh.hinges;
    this.mat = mesh.mat;
    this.pressureForces = null;
    this.damping = physClamp(options.damping ?? 0.88, 0.5, 0.99);
    this.plasticity = options.plasticity ?? this.mat.plasticity;
  }

  pinVertex(idx, targetPt = null) {
    const vt = this.verts[idx];
    if (!vt) return;
    vt.pinned = true;
    vt.invM = 0;
    vt.vx = 0; vt.vy = 0; vt.vz = 0;
    if (targetPt) {
      vt.x = targetPt.x;
      vt.y = targetPt.y;
      vt.z = targetPt.z || 0;
      vt.target = { x: vt.x, y: vt.y, z: vt.z };
    }
  }

  setTargetAnchor(idx, targetPt) {
    const vt = this.verts[idx];
    if (!vt) return;
    vt.target = { x: targetPt.x, y: targetPt.y, z: targetPt.z || 0 };
  }

  setInflationPressure(forces) {
    this.pressureForces = forces;
  }

  setFoldTargets(foldAngleRad, signFlip = 1) {
    for (let i = 0; i < this.hinges.length; i++) {
      const h = this.hinges[i];
      if (!h.isCrease) continue;
      const sign = h.creaseType === 'mountain' ? -1 : 1;
      h.targetAngle = sign * signFlip * foldAngleRad;
    }
  }

  step(dt = 1 / 60, subSteps = 4, constraintIters = 10) {
    const hDt = physClamp(dt, 1 / 240, 0.05) / Math.max(1, subSteps);
    const verts = this.verts;
    const edges = this.edges;
    const hinges = this.hinges;
    const damp = Math.pow(this.damping, 1 / Math.max(1, subSteps));
    const maxDelta = 0.14;
    const yieldRad = 0.35 + (1 - this.plasticity) * 0.7;

    for (let sub = 0; sub < subSteps; sub++) {
      // Save prev positions & integrate external forces
      const prevX = new Float64Array(verts.length);
      const prevY = new Float64Array(verts.length);
      const prevZ = new Float64Array(verts.length);
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i];
        prevX[i] = v.x;
        prevY[i] = v.y;
        prevZ[i] = v.z;
        if (v.invM === 0) continue;
        let fx = 0, fy = 0, fz = 0;
        if (this.pressureForces && this.pressureForces[i]) {
          fx += this.pressureForces[i].x;
          fy += this.pressureForces[i].y;
          fz += this.pressureForces[i].z;
        }
        v.vx = (v.vx + fx * hDt) * damp;
        v.vy = (v.vy + fy * hDt) * damp;
        v.vz = (v.vz + fz * hDt) * damp;
        v.x += v.vx * hDt;
        v.y += v.vy * hDt;
        v.z += v.vz * hDt;
        // Soft pull toward target anchor when not hard-pinned
        if (v.target) {
          const pull = 0.24;
          v.x += (v.target.x - v.x) * pull;
          v.y += (v.target.y - v.y) * pull;
          v.z += (v.target.z - v.z) * pull;
        }
      }

      // Reset Lagrange multipliers for this sub-step
      for (let i = 0; i < edges.length; i++) edges[i].lambda = 0;
      for (let i = 0; i < hinges.length; i++) hinges[i].lambda = 0;

      const invDt2 = 1 / (hDt * hDt);
      for (let iter = 0; iter < constraintIters; iter++) {
        // 1. Shared-edge dihedral crease & facet bending XPBD constraints
        for (let i = 0; i < hinges.length; i++) {
          const h = hinges[i];
          const va = verts[h.a], vb = verts[h.b], vc = verts[h.c], vd = verts[h.d];
          const g = xpbdDihedralGradients(va, vb, vc, vd);
          if (!g) continue;
          const goal = h.isCrease ? h.targetAngle : h.restAngle;
          let C = g.theta - goal;
          while (C > Math.PI) C -= 2 * Math.PI;
          while (C < -Math.PI) C += 2 * Math.PI;
          if (Math.abs(C) < 1e-5) continue;

          const denom =
            va.invM * dot(g.ga, g.ga) +
            vb.invM * dot(g.gb, g.gb) +
            vc.invM * dot(g.gc, g.gc) +
            vd.invM * dot(g.gd, g.gd);
          if (denom < 1e-9) continue;

          const alpha = h.compliance * invDt2;
          const dLam = (-C - alpha * h.lambda) / (denom + alpha);
          h.lambda += dLam;
          const clampedLam = physClamp(dLam, -0.06, 0.06);
          const applyGrad = (vt, grad) => {
            if (vt.invM <= 0) return;
            const s = vt.invM * clampedLam;
            vt.x += physClamp(grad.x * s, -0.03, 0.03);
            vt.y += physClamp(grad.y * s, -0.03, 0.03);
            vt.z += physClamp(grad.z * s, -0.03, 0.03);
          };
          applyGrad(va, g.ga);
          applyGrad(vb, g.gb);
          applyGrad(vc, g.gc);
          applyGrad(vd, g.gd);
        }

        // 2. Inextensible edge-length XPBD constraints (after dihedral so edges stay rigid!)
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          const va = verts[e.a], vb = verts[e.b];
          const wSum = va.invM + vb.invM;
          if (wSum < 1e-9) continue;
          const dx = vb.x - va.x, dy = vb.y - va.y, dz = vb.z - va.z;
          const curLen = Math.hypot(dx, dy, dz);
          if (curLen < 1e-8) continue;
          const C = curLen - e.restLen;
          const dLam = -C / wSum;
          const mag = physClamp(dLam, -maxDelta, maxDelta) / curLen;
          const cx = dx * mag, cy = dy * mag, cz = dz * mag;
          if (va.invM > 0) { va.x -= va.invM * cx; va.y -= va.invM * cy; va.z -= va.invM * cz; }
          if (vb.invM > 0) { vb.x += vb.invM * cx; vb.y += vb.invM * cy; vb.z += vb.invM * cz; }
        }
      }

      // Update velocities & apply crease plasticity when exceeding yield angle
      const invDt = 1 / hDt;
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i];
        if (v.invM === 0) continue;
        v.vx = physClamp((v.x - prevX[i]) * invDt, -12, 12);
        v.vy = physClamp((v.y - prevY[i]) * invDt, -12, 12);
        v.vz = physClamp((v.z - prevZ[i]) * invDt, -12, 12);
        if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
          v.x = v.ox; v.y = v.oy; v.z = v.oz;
          v.vx = 0; v.vy = 0; v.vz = 0;
        }
      }
      if (this.plasticity > 0.01) {
        for (let i = 0; i < hinges.length; i++) {
          const h = hinges[i];
          if (!h.isCrease) continue;
          const cur = xpbdDihedralAngle(verts[h.a], verts[h.b], verts[h.c], verts[h.d]);
          const diff = cur - h.restAngle;
          if (Math.abs(diff) > yieldRad) {
            h.restAngle += (diff - Math.sign(diff) * yieldRad) * this.plasticity * 0.05;
          }
        }
      }
    }
  }

  enforceEdgeLengths(iters = 8, onClamp = null) {
    const verts = this.verts;
    const edges = this.edges;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const va = verts[e.a], vb = verts[e.b];
        const wSum = va.invM + vb.invM;
        if (wSum < 1e-9) continue;
        const dx = vb.x - va.x, dy = vb.y - va.y, dz = vb.z - va.z;
        const curLen = Math.hypot(dx, dy, dz);
        if (curLen < 1e-8) continue;
        const dLam = -(curLen - e.restLen) / wSum;
        const mag = dLam / curLen;
        const cx = dx * mag, cy = dy * mag, cz = dz * mag;
        if (va.invM > 0) { va.x -= va.invM * cx; va.y -= va.invM * cy; va.z -= va.invM * cz; }
        if (vb.invM > 0) { vb.x += vb.invM * cx; vb.y += vb.invM * cy; vb.z += vb.invM * cz; }
      }
      if (onClamp) onClamp();
    }
  }

  toFaces() {
    const out = [];
    for (let i = 0; i < this.tris.length; i++) {
      const t = this.tris[i];
      const va = this.verts[t.a], vb = this.verts[t.b], vc = this.verts[t.c];
      const pts = [v3(va.x, va.y, va.z), v3(vb.x, vb.y, vb.z), v3(vc.x, vc.y, vc.z)];
      const uvs = [{ u: va.u, v: va.v }, { u: vb.u, v: vb.v }, { u: vc.u, v: vc.v }];
      const fn = polyNormal(pts);
      const up = dot(fn, t.up) >= 0 ? fn : scale(fn, -1);
      out.push({ pts, uvs, layer: t.layer, up, moving: true });
    }
    return out;
  }
}

/**
 * Deterministic high-level XPBD deformer for planarEngine (`inflate`, `pullApart`, `foldAll`).
 */
export function solveInextensibleDeform(baseFaces, creases = [], options = {}) {
  const mode = options.mode || 'inflate';
  const progress = physClamp(Number.isFinite(options.progress) ? options.progress : 1, 0, 1);
  if (progress <= 1e-4 || !baseFaces || baseFaces.length === 0) {
    if (options.preserveTopology && baseFaces && baseFaces.length > 0) {
      if ((mode === 'inflate' || mode === 'pullApart') && baseFaces.length <= 4) {
        let minL0 = Infinity, maxL0 = -Infinity;
        for (let i = 0; i < baseFaces.length; i++) {
          const l = baseFaces[i].layer || 0;
          if (l < minL0) minL0 = l;
          if (l > maxL0) maxL0 = l;
        }
        if ((maxL0 - minL0) <= 1.05) {
          return baseFaces.map(f => ({
            pts: f.pts.map(p => v3(p.x, p.y, p.z || 0)),
            uvs: f.uvs.map(u => ({ ...u })),
            layer: f.layer,
            up: f.up || v3(0, 0, 1),
            moving: true,
          }));
        }
      }
      return new OrigamiXPBDSolver(baseFaces, creases, {
        paperWidth: options.paperWidth || 2,
        paperHeight: options.paperHeight || 2,
        materialId: options.materialId || 'origami',
      }).toFaces();
    }
    return baseFaces.map(f => ({
      pts: f.pts.map(p => v3(p.x, p.y, p.z || 0)),
      uvs: f.uvs.map(u => ({ ...u })),
      layer: f.layer,
      up: f.up || v3(0, 0, 1),
      moving: true,
    }));
  }

  const solver = new OrigamiXPBDSolver(baseFaces, creases, {
    paperWidth: options.paperWidth || 2,
    paperHeight: options.paperHeight || 2,
    materialId: options.materialId || 'origami',
    damping: 0.84,
  });

  const verts = solver.verts;
  // Compute paper bounding box & center
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let minL = Infinity, maxL = -Infinity;
  for (let i = 0; i < verts.length; i++) {
    const v = verts[i];
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    if (v.layerRef < minL) minL = v.layerRef;
    if (v.layerRef > maxL) maxL = v.layerRef;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const d = Math.max(0.35, 0.5 * Math.hypot(maxX - minX, maxY - minY));
  const midL = Number.isFinite(options.midLayer) ? options.midLayer : (minL + maxL) * 0.5;
  const halfLSpan = Math.max(0.5, (maxL - minL) * 0.5);

  if (mode === 'inflate' || mode === 'pullApart') {
    const pinnedTest = mode === 'inflate' && typeof options.pinnedTest === 'function' ? options.pinnedTest : null;
    const isCrossArr = new Uint8Array(verts.length);
    let crossCount = 0;
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i];
      if (v.layerMin < midL && v.layerMax >= midL) {
        isCrossArr[i] = 1;
        crossCount++;
      }
    }

    // 2-layer single-fold sheet (e.g., folded in half once): open cleanly like a real
    // card / tent around its cross-shell fold hinge without distorting XY or pinning a corner!
    if (crossCount >= 2 && (maxL - minL) <= 1.05 && baseFaces.length <= 4) {
      const openDeg = mode === 'pullApart' ? 42 : 34;
      const openAng = (openDeg * Math.PI / 180) * progress;
      const cosO = Math.cos(openAng);
      const sinO = Math.sin(openAng);
      // Fit hinge origin & unit axis from the cross-shell seam vertices
      let hx = 0, hy = 0, hz = 0;
      const seamPts = [];
      for (let i = 0; i < verts.length; i++) {
        if (!isCrossArr[i]) continue;
        hx += verts[i].ox; hy += verts[i].oy; hz += verts[i].oz;
        seamPts.push(verts[i]);
      }
      hx /= crossCount; hy /= crossCount; hz /= crossCount;
      let ax = 1, ay = 0, bestD2 = -1;
      for (let i = 0; i < seamPts.length; i++) {
        for (let j = i + 1; j < seamPts.length; j++) {
          const dx = seamPts[j].ox - seamPts[i].ox;
          const dy = seamPts[j].oy - seamPts[i].oy;
          const d2 = dx * dx + dy * dy;
          if (d2 > bestD2) { bestD2 = d2; ax = dx; ay = dy; }
        }
      }
      const aLen = Math.hypot(ax, ay) || 1;
      ax /= aLen; ay /= aLen;
      return baseFaces.map(f => {
        const sideZ = (f.layer || 0) >= midL ? 1 : -1;
        const pts = f.pts.map(p => {
          const rx = p.x - hx, ry = p.y - hy;
          const along = rx * ax + ry * ay;
          const px = rx - along * ax;
          const py = ry - along * ay;
          const pLen = Math.hypot(px, py);
          if (pLen < 1e-4) return v3(p.x, p.y, p.z || 0);
          return v3(
            hx + along * ax + px * cosO,
            hy + along * ay + py * cosO,
            (p.z || 0) + sideZ * pLen * sinO
          );
        });
        const fn = polyNormal(pts);
        const up = dot(fn, f.up || v3(0, 0, 1)) >= 0 ? fn : scale(fn, -1);
        return { pts, uvs: f.uvs.map(u => ({ ...u })), layer: f.layer, up, moving: true };
      });
    }

    const pressure = new Array(verts.length);
    const ampFrac = mode === 'inflate' ? 0.34 : 0.36;
    const zAmp = d * ampFrac * progress;
    const xyScale = Math.sqrt(Math.max(mode === 'inflate' ? 0.78 : 0.76, 1 - Math.pow(zAmp / Math.max(0.25, d * 1.15), 2)));

    let centerIdx = 0, bestDC = Infinity;
    for (let i = 0; i < verts.length; i++) {
      const dd = Math.hypot(verts[i].x - cx, verts[i].y - cy);
      if (dd < bestDC) { bestDC = dd; centerIdx = i; }
    }
    solver.pinVertex(centerIdx, v3(verts[centerIdx].ox, verts[centerIdx].oy, verts[centerIdx].oz));

    const isSeamArr = new Uint8Array(verts.length);
    const sideArr = new Int8Array(verts.length);
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i];
      if (v.invM === 0) continue;
      const isCrossSeam = isCrossArr[i] === 1;
      const isSeam = isCrossSeam || (pinnedTest ? pinnedTest({ u: v.u, v: v.v }) : false);
      const sideZ = v.layerMin >= midL ? 1 : -1;
      const layerNorm = physClamp(((v.layerMin + v.layerMax) * 0.5 - midL) / halfLSpan, -1, 1);
      const layerSigned = sideZ * Math.max(0.32, Math.abs(layerNorm));
      isSeamArr[i] = isSeam ? 1 : 0;
      sideArr[i] = isSeam ? 0 : sideZ;
      const rNorm = Math.min(1, Math.hypot((v.x - cx) / d, (v.y - cy) / d));
      const shapeFactor = mode === 'inflate'
        ? (0.35 + 0.65 * Math.cos(rNorm * Math.PI * 0.5))
        : (0.28 + 0.72 * Math.cos(rNorm * Math.PI * 0.48));
      v.x = cx + (v.ox - cx) * xyScale;
      v.y = cy + (v.oy - cy) * xyScale;
      if (isSeam) {
        v.z = v.oz;
      } else {
        const tz = v.oz + layerSigned * zAmp * shapeFactor;
        v.z = tz;
        solver.setTargetAnchor(i, v3(v.x, v.y, tz));
        pressure[i] = v3(0, 0, layerSigned * 0.35 * progress * shapeFactor);
      }
    }
    const clampHalfSpace = () => {
      for (let i = 0; i < verts.length; i++) {
        const v = verts[i];
        if (v.invM === 0) continue;
        if (isSeamArr[i]) v.z = v.oz;
        else if (sideArr[i] > 0 && v.z < v.oz) v.z = v.oz;
        else if (sideArr[i] < 0 && v.z > v.oz) v.z = v.oz;
      }
    };
    solver.setInflationPressure(pressure);
    for (let s = 0; s < 6; s++) {
      solver.step(1 / 60, 2, 12);
      clampHalfSpace();
    }
    solver.enforceEdgeLengths(20, clampHalfSpace);
  } else if (mode === 'foldAll') {
    // Drive all recorded valley (+target) and mountain (-target) creases simultaneously!
    const maxFoldRad = options.maxFoldRad ?? (115 * Math.PI / 180);
    const targetRad = maxFoldRad * progress;
    solver.setFoldTargets(targetRad, 1);

    // Pin the vertex closest to center so the folded form stays centered without drifting
    let centerIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < verts.length; i++) {
      const dd = Math.hypot(verts[i].x - cx, verts[i].y - cy);
      if (dd < bestD) { bestD = dd; centerIdx = i; }
    }
    solver.pinVertex(centerIdx, v3(verts[centerIdx].ox, verts[centerIdx].oy, verts[centerIdx].oz));

    // Apply gentle symmetry-breaking Z perturbation matching each crease's V/M sign
    // so flat crease patterns fold smoothly in the intended 3D direction.
    const epsZ = 0.012 * progress;
    for (let i = 0; i < verts.length; i++) {
      const v = verts[i];
      if (v.invM === 0) continue;
      let zBias = 0;
      for (let ci = 0; ci < creases.length; ci++) {
        const s = physExtractCreaseUV(creases[ci]);
        if (!s) continue;
        const dd = physPointSegDist2D(v.u, v.v, s.u1, s.v1, s.u2, s.v2);
        if (dd < 0.22) {
          zBias += (s.type === 'mountain' ? 1 : -1) * epsZ * (1 - dd / 0.22);
        }
      }
      // Subtle radial bowl lift so outer corners rise cleanly off the table
      const rNorm = Math.min(1, Math.hypot((v.x - cx) / d, (v.y - cy) / d));
      v.z = v.oz + zBias + rNorm * rNorm * 0.18 * progress;
    }

    const totalFrames = 14;
    for (let s = 0; s < totalFrames; s++) {
      solver.step(1 / 60, 2, 12);
    }
    solver.enforceEdgeLengths(20);
  }

  return solver.toFaces();
}
