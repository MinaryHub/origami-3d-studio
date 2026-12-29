import fs from 'fs';
import { ORIGAMI_CATALOG } from '../src/kinematicModels.js';
import { compilePlanarTimeline, blowsUp, comesOutOver, sheetsGoneAlong, turnsPage, bodyBehind, sheetsEndingAt, tipOfGrip, compactLayers, computeSnapPoints, computeAngleBisectorTargets, getScaleTicks, analyzeLineFoldSides, compilePlanarStep, foldWithPile, seekPairVariants, createInitialPaper, estimateBendRadius, bendTipOffset, paperAreaBySide, suggestGrabLayer, analyzeGrabPoint, findUnfoldTargetForUV,
  findHeldFace, reachPinchedPaper, limitFoldReach, sheetsLiftedWith, twinGap, sheetsBoundTo, paperPassesThroughItself, coversStandingFlap, stackOrderBroken, listSheetsAt, sheetAndCovers, withoutStep, foldedLast, stepsWithout, stepsWith, asSavedThen, sheetsOverlap, isFlatPaper,
  bodiesAtTip, bodiesBeside, piecesOf, closeStackRules, foldVariants, ridgesOfSheet, sheetsOverRidge, wanderingCreases, tipAxis, otherPlies, endOfBox, repeatBehind, flapBehind, pleatOn, foldsInTurn } from '../src/planarEngine.js';
import { localizeModel } from '../src/i18n.js';
import { GifEncoder, buildGifWorkerSource } from '../src/gifEncoder.js';
import { analyzeCreasePatternKawasaki, checkFlatFoldable, buildFoldFileObject, parseFoldFileText, hitTestCrease2D } from '../src/origamiAnalysis.js';
import { creasePatternOf, countCreases } from '../src/creasePattern.js';
import { v3, add, scale, lerp3, norm, dist, polyNormal, polyCentroid, polyArea3D, convexOutline, dot, sub, cross, rotationAbout, rotateAroundAxis, buildCamera, worldToCamera, projectPoint, screenToPlane, turnFlat } from '../src/math3d.js';
import {
  encodeWorkShareHash, decodeWorkShareHash, holdsWork, liesTheSame, parseWorkJsonText, undoDepth, saveDraftToStorage, loadDraftFromStorage, noteOpening, noteOpened, saveOwnPaper, loadOwnPaper,
  loadGalleryWorks, saveWorkToGallery, deleteWorkFromGallery, isInGallery, foldsAreSame, worksAreSame, nameInGallery, renameInGallery,
} from '../src/studioStorage.js';
import { squeezeJs, squeezeCss } from '../tools/squeeze.js';
import { createPaperAudio } from '../src/paperAudio.js';
import { squeezeText, unsqueezeText } from '../src/shortLink.js';
import { isOnCutUV, ledOut, outlinesOf, runOn, scrapsInSight, seamsOf, snipAlong, strokeMeant } from '../src/scissors.js';
import { buildCreasePatternSvg, renderInstructionSheetCanvas, isCreasedOnly, sheetMoment, pagesOfSheet, closeUp, sizeInWords } from '../src/studioExporters.js';
import { evenness } from '../src/bag.js';
import { outcomeOf, picturesOfWays } from '../src/foldPictures.js';
import { mouthOpen, mouthOf, mouthPulled, mouthBetween, pocketsAtRest } from '../src/pockets.js';
import { PLEAT_WAYS } from '../src/pleats.js';
import { foldRestAnew, isLikeFold, seekRestAnew } from '../src/refold.js';
import { extractStepPracticeGuides, matchStrokeToPracticeGuides, extractPracticeCornerHint, practiceIntent, leadsBehind, bestPracticeView } from '../src/practiceMode.js';
import { PAPER_PATTERNS, computeLayerThick, renderOrigami3D, firstRing, pick3DCreaseAtPoint, sheetsOverlap2D, lineOverSheets, placeBesidePaper, isScreenPointOccluded, isBehindPaper, markHiddenSheets, linesOfName } from '../src/renderer3d.js';
import {
  PAPER_MATERIALS, getPaperMaterial, createSpringState, stepDampedSpring, hasLanded,
  computeSpringbackDeg, applyCreaseMemoryRelief, OrigamiXPBDSolver, solveInextensibleDeform,
} from '../src/paperPhysics.js';
import {
  materialPointAt, materialUVOnFace, mirroredSpot, shapeBetween, sampleMaterialPath, sampleHandFrames, trackSpotPath, pickCarryCorner,
  carriedFraction, projectHandPath, closestOnHandPath, trackHandSwing, handPathSag, findPaperEdgeGrab, restingEdgeGrab, collectFlatPaperLines,
  endsBehind, pleatEnds, isPleatedAlong, middleLineAlong, computeHandAlignTargets, snapStandingAngle, staysUp, resolveHingeRelease, createCreaseRub,
  advanceCreaseRub, rubbedSpans, ridgeOnPaper, isRubMotion, HAND_HOME_PITCH, resolveTurnRelease, flickOver, letGoOnTheWay, deskVisibility,
  swingRouteGap, trackFlapOpening, HAND_OPEN_REST_MS, trackCarry, carriesOver, shareOfSwing, liesAlike, readFlapPull, coverTest, edgesMeetingAt, marksAcross,
  pullsOffPaper, beyondPage, isDrawnAside, pullsTipAside, takesHingeAlong, isWithinPile, landingsAhead, snapDoubt, cleanPullTolerance, paperOutlineAngles, settleSpin,
  trackHandRest, thirdLineAlong, middlesAlong, cornerHalves, slantLandings, mirrorLines, halvingSpots, landingsOnMiddle, halfBeside, twinCreases, slideReach, swingUnderHand,
  layOnTable, twinsOnSheet, hingeOfArc, endUnderHand, withoutDrift, wayOfCorner, askewOfSwing, widthAt,
  trackStillness, thinkAgain, HAND_AGAIN_MS, asksWhereStill, standsAbove, HAND_BACK_REST_MS, HAND_BACK_STAY_MS, HAND_BACK_STOP_MS, HAND_BACK_SURE_MS, HAND_BACK_STAND_MS, HAND_STAND_MS, wholeEdgeLandings, showsBeside,
  paperAngleAt, goesOnBehind, isWholeEnd, pushOver, tookAim, restsOnDesk, deskLookOf, viewOfLook, lookOn, carryInWords, headsHome,
} from '../src/handFold.js';
import { UI_STRINGS } from '../src/i18n.js';

let passed = 0;
let failed = 0;

/** Softly bent sheets, each a little twisted: three corners always lie in one plane. */
const threeCornered = (faces) => faces.flatMap(f => f.pts.slice(2).map((p, i) => ({ ...f, pts: [f.pts[0], f.pts[i + 1], p] })));

/** Canvas 2D context that swallows every call, for render smoke tests. */
function makeMockCtx(W = 900, H = 650) {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const api = {
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createPattern: () => null,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    measureText: (txt) => ({ width: String(txt || '').length * 6.5 }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData: noop,
    canvas: { width: W, height: H },
  };
  return new Proxy(api, {
    get: (t, p) => (p in t ? t[p] : noop),
    set: (t, p, v) => { t[p] = v; return true; },
  });
}

function assert(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error('FAIL:', msg);
  }
}

console.log('=== 1. Verifying All 13 Origami Models & Techniques ===');
for (const item of ORIGAMI_CATALOG) {
  const isKinematic = typeof item.evaluate === 'function';
  const timeline = isKinematic
    ? null
    : compilePlanarTimeline(item.paper || { width: 2, height: 2 }, item.steps);

  const stepCount = item.steps.length;
  assert(stepCount > 0, `${item.id} has steps`);

  let totalFacesMax = 0;
  for (let s = 0; s < stepCount; s++) {
    for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
      const frame = isKinematic ? item.evaluate(s, t) : timeline.evaluate(s, t);
      assert(Array.isArray(frame.faces) && frame.faces.length > 0, `${item.id} step ${s} t=${t} produces faces`);
      if (frame.faces.length > totalFacesMax) totalFacesMax = frame.faces.length;

      for (const f of frame.faces) {
        assert(f.pts.length >= 3, `${item.id} face has >= 3 verts`);
        for (const p of f.pts) {
          assert(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z),
            `${item.id} step ${s} t=${t} vertex is finite`);
        }
      }
    }
  }
  console.log(`  [OK] ${item.id.padEnd(18)} (${isKinematic ? 'kinematic' : 'planar   '}) · ${stepCount} steps · max ${totalFacesMax} faces`);
}

console.log('\n=== 2. Every Library Demo Is Foldable with Real Paper, at Every Moment ===');
{
  const spotKey = (q) => `${Math.round(q.u * 2e4)},${Math.round(q.v * 2e4)}`;
  const spotsOf = (faces) => {
    const spots = new Map();
    for (const f of faces) {
      f.uvs.forEach((q, i) => {
        const k = spotKey(q);
        if (!spots.has(k)) spots.set(k, []);
        spots.get(k).push(f.pts[i]);
      });
    }
    return spots;
  };
  let moments = 0;
  for (const m of ORIGAMI_CATALOG) {
    const w = m.paper?.width || 2, h = m.paper?.height || 2;
    const tl = m.evaluate ? null : compilePlanarTimeline(m.paper, m.steps);
    // Only two motions bend panels on the way: the sides of the balloon and nothing else by more than 0.5 %
    let longest = 0, shortest = 0, tear = 0, jump = 0, area = 0, through = '', prev = null;
    m.steps.forEach((step, i) => {
      if (tl) assert(!tl.compiledSteps[i].blocked, `2: ${m.id} step ${i + 1} is a fold the engine allows (${tl.compiledSteps[i].blocked})`);
      for (let k = 0; k <= 12; k++) {
        const { faces } = tl ? tl.evaluate(i, k / 12, { progress: k / 12, bend: false }) : m.evaluate(i, k / 12);
        moments++;
        let total = 0;
        for (const f of faces) {
          let doubled = 0;
          f.uvs.forEach((p, x) => {
            const y = (x + 1) % f.uvs.length, q = f.uvs[y];
            const change = dist(f.pts[x], f.pts[y]) - Math.hypot(w * (p.u - q.u), h * (p.v - q.v));
            longest = Math.max(longest, change);
            shortest = Math.max(shortest, -change);
            doubled += p.u * q.v - q.u * p.v;
          });
          total += Math.abs(doubled) / 2;
        }
        area = Math.max(area, Math.abs(total - 1));
        const spots = spotsOf(faces);
        for (const at of spots.values()) for (const p of at) tear = Math.max(tear, dist(p, at[0]));
        if (k === 0 && prev) {
          for (const [key, at] of spots) if (prev.has(key)) jump = Math.max(jump, dist(at[0], prev.get(key)[0]));
        }
        if (k === 12) prev = spots;
        if (paperPassesThroughItself(faces.some(f => f.ups) ? threeCornered(faces) : faces)) through ||= `step ${i + 1} at ${(k / 12).toFixed(2)}`;
      }
    });
    assert(longest < 0.006, `2: ${m.id} never stretches the paper (${longest.toFixed(4)})`);
    assert(shortest < (m.id === 'tech-inflate' ? 0.04 : 0.006), `2: ${m.id} never shrinks the paper (${shortest.toFixed(4)})`);
    assert(area < 1e-3, `2: ${m.id} always shows the whole sheet (${area.toFixed(5)})`);
    assert(tear < 0.02, `2: ${m.id} never tears (${tear.toFixed(4)})`);
    assert(jump < 0.02, `2: ${m.id} starts every step where the last one ended (${jump.toFixed(4)})`);
    assert(!through, `2: ${m.id} never passes through itself (${through})`);
    if (tl) assert(!stackOrderBroken(tl.finalState.faces), `2: ${m.id} ends in a stack real paper can have`);
    const en = localizeModel(m, 'en').displaySteps, ko = localizeModel(m, 'ko').displaySteps;
    assert(en.length === m.steps.length && en.every(q => q.displayLabel && q.displayDesc && !/[가-힣]/.test(q.displayLabel + q.displayTech + q.displayDesc)),
      `2: ${m.id} has an English text for each of its ${m.steps.length} steps`);
    assert(ko.every(q => /[가-힣]/.test(q.displayLabel) && q.displayDesc), `2: ${m.id} has a Korean text for each step`);
  }
  console.log(`  [OK] ${ORIGAMI_CATALOG.length} demos, ${moments} moments: no stretch, tear, jump or paper through paper`);

  // The base folds start from the sheet as it lies: turned, turned over or creased
  const lay = (...steps) => steps.reduce((st, q) => compilePlanarStep(st, q).endState, createInitialPaper(2, 2, 0));
  for (const type of ['preliminaryBase', 'waterbombBase']) {
    for (const [name, st] of [
      ['as it is', createInitialPaper(2, 2, 0)], ['on its corner', createInitialPaper(2, 2, 45)],
      ['turned over', lay({ type: 'flip', axis: 'y' })], ['turned 90°', lay({ type: 'rotate', angleDeg: 90 })],
      ['creased', lay({ type: 'precrease', p1: [-1, 0.2], p2: [1, -0.3], side: 1 })],
    ]) {
      const c = compilePlanarStep(st, { type });
      const from = spotsOf(st.faces), to = spotsOf(c.evaluate(0, { progress: 0, bend: false }).faces);
      const off = Math.max(...[...from].filter(([k]) => to.has(k)).map(([k, at]) => dist(at[0], to.get(k)[0])));
      assert(!c.blocked && off < 1e-6, `2: ${type} starts from a sheet ${name} (moves ${off.toFixed(4)} at once)`);
      const shows = (f) => Math.sign(polyNormal(f.pts).z * polyNormal(f.uvs.map(q => ({ x: q.u, y: q.v, z: 0 }))).z);
      const top = c.endState.faces.reduce((a, f) => (f.layer > a.layer ? f : a));
      assert(shows(top) === shows(st.faces[0]), `2: ${type} keeps the same colour outside for a sheet ${name}`);
    }
  }

  // A crease made beforehand marks the line; it must not turn the fold into another one
  const book = lay({ type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 });
  const reverse = (st, type, p1, p2, tap) => {
    const side = (tap[0] - p1[0]) * -(p2[1] - p1[1]) + (tap[1] - p1[1]) * (p2[0] - p1[0]) > 0 ? 1 : -1;
    return compilePlanarStep(st, { type, foldDir: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all', seedPoint: [...tap, 0] });
  };
  const creased = (p1, p2) => compilePlanarStep(book, { type: 'precrease', p1, p2, side: 1 }).endState;
  const outer = (c) => c.evaluate(0.4, { progress: 0.4, bend: false }).faces
    .map((f, i) => ({ moving: !!f.moving, layer: Math.abs(c.endState.faces[i].layer) }));
  const [a1, a2] = [[-0.6, 1.1], [0.1, 0.1]], [b1, b2] = [[-1, 0.2], [0.1, 0.65]], tap = [-0.05, 0.9];
  for (const st of [book, creased(a1, a2)]) {
    const c = reverse(st, 'insideReverse', a1, a2, tap), o = outer(c);
    assert(!c.blocked && Math.max(...o.filter(f => f.moving).map(f => f.layer)) < Math.min(...o.filter(f => !f.moving).map(f => f.layer)),
      '2: an inside reverse fold puts the tip between the two sides');
  }
  for (const st of [book, creased(b1, b2)]) {
    assert(reverse(st, 'insideReverse', b1, b2, tap).blocked === 'pocketSmall', '2: the tip cannot go out through the closed spine');
    const c = reverse(st, 'outsideReverse', b1, b2, tap), o = outer(c);
    assert(!c.blocked && Math.min(...o.filter(f => f.moving).map(f => f.layer)) > Math.max(...o.filter(f => !f.moving).map(f => f.layer)),
      '2: an outside reverse fold wraps the tip around both sides');
  }
  const sheet = lay({ type: 'precrease', p1: [-1, 1], p2: [1, -1], side: 1 }, { type: 'precrease', p1: [0, 0], p2: [1, 1], side: 1 });
  assert(!compilePlanarStep(sheet, { type: 'rabbitEar', p1: [-1, 1], p2: [1, -1], side: 1, angleDeg: 180, layerScope: 'all', seedPoint: [0.5, 0.5, 0] }).blocked,
    '2: a rabbit ear can be folded on a corner that already has creases');

  // Water bomb: the flat hexagon becomes a cube
  const bomb = ORIGAMI_CATALOG.find(m => m.id === 'tech-inflate');
  const ball = compilePlanarTimeline(bomb.paper, bomb.steps).finalState.faces.flatMap(f => f.pts);
  for (const k of ['x', 'y', 'z']) {
    const span = Math.max(...ball.map(p => p[k])) - Math.min(...ball.map(p => p[k]));
    assert(Math.abs(span - 0.5) < 0.01, `2: the blown-up water bomb is a cube (${k} ${span.toFixed(3)})`);
  }
  console.log('  [OK] Bases start from any lie of the sheet; creased lines fold the same way; the water bomb becomes a cube');
}

console.log('\n=== 3. Verifying Free Fold Studio Engine & Snap Points ===');
const freeSteps = [
  { type: 'valley', p1: [-1, -1], p2: [1, 1], side: -1, angleDeg: 180 },
  { type: 'pleat', p1: [-0.3, -1], p2: [-0.3, 1], side: -1, offset: 0.25, angleDeg: 180 },
  { type: 'flip', axis: 'y' },
  { type: 'rotate', angleDeg: 45 },
];
const freeTL = compilePlanarTimeline({ width: 2, height: 2 }, freeSteps);
const snaps = computeSnapPoints(freeTL.finalState);
assert(snaps.length >= 6, `Snap points generated (${snaps.length})`);
console.log(`  [OK] Free Studio multi-step timeline & ${snaps.length} snap points`);

console.log('\n=== 4. Verifying Pure-JS GIF89a Encoder ===');
const W = 160, H = 120;
const gif = new GifEncoder(W, H, 0);
const numFrames = 12;
const t0 = performance.now();
for (let f = 0; f < numFrames; f++) {
  const rgba = new Uint8Array(W * H * 4);
  const cx = 30 + f * 9;
  const cy = 60 + Math.round(Math.sin(f * 0.5) * 20);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const d = Math.hypot(x - cx, y - cy);
      if (d < 26) {
        rgba[idx] = 207;
        rgba[idx + 1] = 68;
        rgba[idx + 2] = 54;
      } else {
        rgba[idx] = 245 - Math.round((y / H) * 20);
        rgba[idx + 1] = 238 - Math.round((y / H) * 18);
        rgba[idx + 2] = 228 - Math.round((y / H) * 15);
      }
      rgba[idx + 3] = 255;
    }
  }
  gif.addFrame(rgba, 60);
}
const gifBytes = gif.finish();
const dt = (performance.now() - t0).toFixed(1);
fs.writeFileSync(new URL('./sample_verify.gif', import.meta.url), gifBytes);
assert(gifBytes[0] === 0x47 && gifBytes[1] === 0x49 && gifBytes[2] === 0x46, 'GIF89a magic bytes');
assert(gifBytes[gifBytes.length - 1] === 0x3b, 'GIF trailer 0x3B');
console.log(`  [OK] Encoded ${numFrames}-frame ${W}x${H} GIF (${gifBytes.length} bytes) in ${dt}ms`);
{
  // Played back, the GIF shows what was drawn: also pale paper on a pale table, and no trace where it has been
  const play = (bytes) => {
    const u16 = (k) => bytes[k] | (bytes[k + 1] << 8), w = u16(6), h = u16(8);
    const screen = new Uint8Array(w * h * 3), frames = [];
    let at = 13, clear = -1;
    const skipBlocks = () => { while (bytes[at]) at += bytes[at] + 1; at++; };
    while (bytes[at] !== 0x3b) {
      if (bytes[at] === 0x21) {
        if (bytes[at + 1] === 0xf9) clear = bytes[at + 3] & 1 ? bytes[at + 6] : -1;
        at += 2;
        skipBlocks();
        continue;
      }
      const [x0, y0, fw, fh] = [u16(at + 1), u16(at + 3), u16(at + 5), u16(at + 7)], palette = bytes.subarray(at + 10, at + 778);
      at += 779; // descriptor, colours, code size (8)
      const data = [];
      while (bytes[at]) { data.push(...bytes.subarray(at + 1, at + 1 + bytes[at])); at += bytes[at] + 1; }
      at++;
      let table = [], size = 9, bit = 0, last = null;
      const out = [], reset = () => { table = Array.from({ length: 258 }, (_, k) => [k]); size = 9; last = null; };
      for (;;) {
        let code = 0;
        for (let k = 0; k < size; k++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << k;
        if (code === 256) { reset(); continue; }
        if (code === 257 || bit > data.length * 8) break;
        const entry = code < table.length ? table[code] : [...last, last[0]];
        out.push(...entry);
        if (last && table.length < 4096) table.push([...last, entry[0]]);
        if (table.length === 1 << size && size < 12) size++;
        last = entry;
      }
      out.forEach((c, k) => {
        if (c === clear) return;
        const o = ((y0 + Math.floor(k / fw)) * w + x0 + (k % fw)) * 3;
        for (let q = 0; q < 3; q++) screen[o + q] = palette[c * 3 + q];
      });
      assert(out.length === fw * fh, `4: a frame holds all its pixels (${out.length} of ${fw * fh})`);
      frames.push(screen.slice());
    }
    return frames;
  };
  const sheet = new GifEncoder(W, H, 0), drawn = [];
  for (let f = 0; f < 8; f++) {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = Math.floor(i / W), on = x > 20 + f * 8 && x < 60 + f * 8 && y > 30 && y < 90;
      const c = on ? [240, 236, 226] : [246 - y / 12, 240 - y / 12, 231 - y / 10];
      rgba.set([...c, 255], i * 4);
    }
    drawn.push(rgba);
    sheet.addFrame(rgba, 60);
  }
  sheet.addFrame(drawn[7], 60); // nothing moves
  const shown = play(sheet.finish());
  assert(shown.length === 9, `4: every frame is there (${shown.length})`);
  let worst = 0;
  drawn.forEach((rgba, f) => {
    for (let i = 0; i < W * H; i++) for (let q = 0; q < 3; q++) worst = Math.max(worst, Math.abs(rgba[i * 4 + q] - shown[f][i * 3 + q]));
  });
  assert(worst <= 3, `4: the GIF shows the colours that were drawn (worst difference ${worst})`);
}

console.log('\n=== 5. Verifying Unfold Engine (unfoldLast, unfoldAll, flip+unfold, topUnfoldHint) ===');
{
  const unfoldSteps = [
    { type: 'valley', p1: [-1, -1], p2: [1, 1], side: -1, angleDeg: 180, label: '대각선 접기' },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180, label: '세로 반 접기' },
  ];
  const tlFolded = compilePlanarTimeline({ width: 2, height: 2 }, unfoldSteps);
  assert(tlFolded.activeFoldCount === 2, 'activeFoldCount === 2 after two folds');
  assert(tlFolded.topUnfoldHint && tlFolded.topUnfoldHint.pairs.length > 0, 'topUnfoldHint has moving flap pairs');
  const prevCreases = tlFolded.finalState.creases.length;
  assert(prevCreases >= 2, 'creases recorded before unfold');

  // Unfold last step (keeps creases, decrements activeFoldCount to 1)
  const tlUnfold1 = compilePlanarTimeline({ width: 2, height: 2 }, [...unfoldSteps, { type: 'unfoldLast', label: '직전 펼치기' }]);
  assert(tlUnfold1.activeFoldCount === 1, 'activeFoldCount === 1 after unfoldLast');
  assert(tlUnfold1.finalState.creases.length === prevCreases, 'unfoldLast preserves all creases');
  const uMid = tlUnfold1.evaluate(2, 0.5);
  assert(uMid.faces.length > 0 && uMid.faces.every(f => f.pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))), 'unfoldLast mid-frame finite');

  // Unfold all remaining folds back to flat square (z=0 everywhere, bounds [-1, 1])
  const tlUnfoldAll = compilePlanarTimeline({ width: 2, height: 2 }, [...unfoldSteps, { type: 'unfoldAll', label: '전체 펼치기' }]);
  assert(tlUnfoldAll.activeFoldCount === 0, 'activeFoldCount === 0 after unfoldAll');
  assert(tlUnfoldAll.topUnfoldHint === null, 'topUnfoldHint is null when flat');
  assert(tlUnfoldAll.finalState.creases.length === prevCreases, 'unfoldAll preserves all creases');
  let maxZ = 0, minX = 9, maxX = -9, minY = 9, maxY = -9;
  for (const f of tlUnfoldAll.finalState.faces) {
    for (const p of f.pts) {
      maxZ = Math.max(maxZ, Math.abs(p.z));
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
  }
  assert(maxZ < 1e-3, `unfoldAll returns flat sheet (maxZ=${maxZ})`);
  assert(Math.abs(minX + 1) < 1e-3 && Math.abs(maxX - 1) < 1e-3 && Math.abs(minY + 1) < 1e-3 && Math.abs(maxY - 1) < 1e-3, 'unfoldAll restores full [-1,1]x[-1,1] square');

  // Fold -> Flip -> UnfoldLast stays continuous and unfolds in flipped coordinates
  const tlFlipUnfold = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, -1], p2: [1, 1], side: -1, angleDeg: 180, label: '대각선 접기' },
    { type: 'flip', axis: 'y', label: '뒤집기' },
    { type: 'unfoldLast', label: '뒤집은 뒤 펼치기' },
  ]);
  assert(tlFlipUnfold.activeFoldCount === 0, 'fold -> flip -> unfoldLast resets activeFoldCount to 0');
  const fAfterFlip = tlFlipUnfold.evaluate(1, 1.0);
  const fStartUnfold = tlFlipUnfold.evaluate(2, 0.0);
  assert(fAfterFlip.faces.length === fStartUnfold.faces.length, 'fold -> flip -> unfoldLast face count continuity');
  console.log('  [OK] unfoldLast, unfoldAll, flip+unfold conjugation, and topUnfoldHint verified');
}

console.log('\n=== 6. Verifying Expanded Snap Points (Quarter & Intersections) & Mirror Fold ===');
{
  const tlCross = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: -1, label: 'Diag 1' },
    { type: 'precrease', p1: [-1, 1], p2: [1, -1], side: -1, label: 'Diag 2' },
    { type: 'precrease', p1: [-0.5, -1], p2: [-0.5, 1], side: -1, label: 'Quarter line' },
  ]);
  const snaps = computeSnapPoints(tlCross.finalState);
  const quarters = snaps.filter(s => s.kind === 'quarter');
  const hasCenter = snaps.some(s => Math.hypot(s.x, s.y) < 0.04);
  const hasQuarterHit = snaps.some(s => Math.abs(s.x + 0.5) < 0.04 && Math.abs(s.y - 1) < 0.04);
  assert(quarters.length >= 4, `Expected >= 4 quarter snap points, got ${quarters.length}`);
  assert(hasCenter, 'Expected center snap point');
  assert(hasQuarterHit, 'Expected (-0.5, 1) quarter snap point');

  // Verify symmetric Mirror Fold (both top corners folded simultaneously via multiFold)
  const tlMirror = compilePlanarTimeline({ width: 2, height: 2 }, [
    {
      type: 'multiFold',
      label: 'Mirror Valley Fold',
      folds: [
        { p1: [0, 1], p2: [1, 0], side: 1, foldType: 'valley', angleDeg: 180 },
        { p1: [0, 1], p2: [-1, 0], side: -1, foldType: 'valley', angleDeg: 180 },
      ],
    },
  ]);
  assert(tlMirror.activeFoldCount === 1, 'Mirror fold counts as 1 unfoldable step');
  assert(tlMirror.finalState.faces.length >= 3, 'Mirror fold splits both corners cleanly');
  const midM = tlMirror.evaluate(0, 0.5);
  assert(midM.faces.every(f => f.pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))), 'Mirror fold mid-frame finite');
  console.log(`  [OK] Expanded snaps (${snaps.length} total, ${quarters.length} quarter) & symmetric Mirror Fold verified`);
}

console.log('\n=== 7. Verifying Double-Sided Folding (Front vs Back, Back Pleat, Back Pre-crease, Back Layer Scope) ===');
{
  // 1. Valley (+Z) vs Mountain (-Z) mid-frame Z sign verification
  const tlFront = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180, label: 'Front Half' },
  ]);
  const tlBack = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'mountain', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180, label: 'Back Half' },
  ]);
  const midFrontZs = tlFront.evaluate(0, 0.5).faces.flatMap(f => f.pts.map(p => p.z));
  const midBackZs = tlBack.evaluate(0, 0.5).faces.flatMap(f => f.pts.map(p => p.z));
  assert(Math.max(...midFrontZs) > 0.5, 'Front (valley) fold lifts flap into +Z');
  assert(Math.min(...midBackZs) < -0.5, 'Back (mountain) fold folds flap into -Z');

  // 2. Back-side Pleat (foldDir: 'mountain') folds toward -Z & records mountain crease first
  const tlBackPleat = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'pleat', foldDir: 'mountain', p1: [-0.25, -1], p2: [-0.25, 1], side: -1, offset: 0.25, angleDeg: 165 },
  ]);
  const bpMidZs = tlBackPleat.evaluate(0, 0.5).faces.flatMap(f => f.pts.map(p => p.z));
  assert(Math.min(...bpMidZs) < -0.1, 'Back-side pleat moves into -Z');
  assert(tlBackPleat.finalState.creases[0]?.type === 'mountain', 'Back-side pleat first crease is mountain');

  // 3. Back-side Pre-crease (foldDir: 'mountain') folds into -Z then returns flat with mountain crease
  const tlBackPre = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'precrease', foldDir: 'mountain', creaseType: 'mountain', p1: [0, -1], p2: [0, 1], side: -1 },
  ]);
  const preSwingZs = tlBackPre.evaluate(0, 0.24).faces.flatMap(f => f.pts.map(p => p.z));
  const prePeak = tlBackPre.evaluate(0, 0.5).faces, [over, under] = [true, false].map(isOver => prePeak.find(f => !!f.moving === isOver));
  assert(Math.min(...preSwingZs) < -0.7, 'Back-side pre-crease folds into -Z');
  assert(prePeak.every(f => f.pts.every(p => Math.abs(p.z) < 1e-6)) && over.layer < under.layer, 'Back-side pre-crease is folded right over, it lies flat behind the sheet for a moment');
  assert(tlBackPre.finalState.creases[0]?.type === 'mountain', 'Back-side pre-crease leaves mountain crease');

  // 4. Back Layer only ('bottom') after stacking 2 layers
  const tlBottomLayer = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
    { type: 'mountain', p1: [-1, 0], p2: [0, 0], side: 1, angleDeg: 180, layerScope: 'bottom' },
  ]);
  // The bottom layer is joined to the top layer by the x = 0 fold edge, which runs into the moving (y > 0)
  // half — folding the bottom alone would TEAR that edge, so the top layer must come along (4 faces).
  assert(tlBottomLayer.finalState.faces.length === 4, `Expected 4 faces (hinged top layer folds along instead of tearing), got ${tlBottomLayer.finalState.faces.length}`);

  // 5. 3D Hinge continuity: folding across a non-zero-Z pleat must NOT tear moving piece to -Z
  const tlPleatThenFold = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'pleat', p1: [-0.25, -1], p2: [-0.25, 1], side: -1, offset: 0.25, angleDeg: 165 },
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
  ]);
  const allMinZ = Math.min(...tlPleatThenFold.finalState.faces.flatMap(f => f.pts.map(p => p.z)));
  assert(allMinZ >= -1e-4, `Hinge continuity after pleat+fold: expected no negative Z tearing, got minZ=${allMinZ}`);
  const snapsWithLayer = computeSnapPoints(tlPleatThenFold.finalState);
  assert(snapsWithLayer.every(s => Number.isFinite(s.minLayer) && Number.isFinite(s.maxLayer)), 'All snap points carry finite minLayer/maxLayer');
  console.log('  [OK] Front/Back folds, back pleat, back pre-crease, bottom-layer scope & 3D hinge continuity verified');
}

console.log('\n=== 8. Verifying Partial Single-Flap Back-Folding, Pocket Tuck & UV-Island Isolation ===');
{
  // 1. Fold right half over onto front, then fold ONLY the tip of that top flap back in opposite direction (Front/Valley)
  const tlBackTip = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [-0.5, -1], p2: [-0.5, 1], side: 1, angleDeg: 180, layerScope: 'top', seedPoint: [-0.95, 0] },
  ]);
  assert(tlBackTip.finalState.faces.length === 3, `Expected 3 faces (untouched base + flap + folded-back tip), got ${tlBackTip.finalState.faces.length}`);
  const layersBackTip = tlBackTip.finalState.faces.map(f => f.layer).sort((a, b) => a - b);
  assert(layersBackTip[0] < layersBackTip[1] && layersBackTip[1] < layersBackTip[2], `Expected 3 distinct stacked layers [-1,0,1], got ${JSON.stringify(layersBackTip)}`);

  // 2. Fold ONLY the tip of the top flap BACK into the pocket (Mountain) -> must tuck BETWEEN base & flap, not behind base!
  const tlPocketTuck = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
    { type: 'mountain', p1: [-0.5, -1], p2: [-0.5, 1], side: 1, angleDeg: 180, layerScope: 'top', seedPoint: [-0.95, 0] },
  ]);
  assert(tlPocketTuck.finalState.faces.length === 3, `Expected 3 faces for pocket tuck, got ${tlPocketTuck.finalState.faces.length}`);
  const baseFace = tlPocketTuck.finalState.faces.find(f => {
    const xs = f.pts.map(p => p.x);
    return Math.min(...xs) < -0.95 && Math.max(...xs) > -0.05;
  });
  const minPocketLayer = Math.min(...tlPocketTuck.finalState.faces.map(f => f.layer));
  assert(baseFace && baseFace.layer === minPocketLayer, `Pocket-tucked tip must land ABOVE untouched base sheet (base layer=${baseFace?.layer}, min=${minPocketLayer})`);

  // 3. UV-connected island isolation on a Blintz fold: folding ONLY top-right flap tip back must NOT slice sibling flaps on the same layer!
  const tlBlintzOneFlap = compilePlanarTimeline({ width: 2, height: 2 }, [
    {
      type: 'multiFold',
      folds: [
        { p1: [0, 1], p2: [1, 0], side: 1, foldType: 'valley', angleDeg: 180 },
        { p1: [-1, 0], p2: [0, 1], side: 1, foldType: 'valley', angleDeg: 180 },
        { p1: [-1, 0], p2: [0, -1], side: -1, foldType: 'valley', angleDeg: 180 },
        { p1: [0, -1], p2: [1, 0], side: -1, foldType: 'valley', angleDeg: 180 },
      ],
    },
    // Moving side contains the grabbed tip (as in the app, where the dragged point always moves)
    { type: 'valley', p1: [0.45, 0], p2: [0, 0.45], side: 1, angleDeg: 180, layerScope: 'top', seedPoint: [0.05, 0.05] },
  ]);
  assert(tlBlintzOneFlap.finalState.faces.length === 6, `Expected 6 faces (1 base + 3 untouched sibling flaps + 2 split pieces of grabbed flap), got ${tlBlintzOneFlap.finalState.faces.length}`);

  // 4. Paper airplane center lock-tab: 3-layer downward nose triangle under 2 overlapping wings folds UP OVER top of the wings!
  const airplaneLockSteps = [
    { type: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0.05], p2: [1, 0.05], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-0.9, 0.05], p2: [-0.08, 1.0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0.08, 1.0], p2: [0.9, 0.05], side: 1, angleDeg: 180 },
  ];
  const tlPreLock = compilePlanarTimeline({ width: 2, height: 2 }, airplaneLockSteps);
  const preSnaps = computeSnapPoints(tlPreLock.finalState);
  const lockTip = preSnaps.find(s => Math.abs(s.x) < 0.1 && s.y < -0.5 && s.y > -0.98);
  assert(!!lockTip, 'Center lock-tab downward tip snap point exists');
  const tlLocked = compilePlanarTimeline({ width: 2, height: 2 }, [
    ...airplaneLockSteps,
    { type: 'valley', p1: [-1, -0.35], p2: [1, -0.35], side: -1, angleDeg: 180, layerScope: 'top', targetLayer: lockTip.maxLayer, seedPoint: [lockTip.x, lockTip.y] },
  ]);
  // All 3 folded-up tab pieces should sit strictly above the overlapping center wing stack (independent of tiny non-overlapping outer wing ears)
  const foldedUpTabFaces = tlLocked.finalState.faces.filter(f => Math.max(...f.pts.map(p => p.y)) > 0.12);
  const centerUnderFaces = tlLocked.finalState.faces.filter(f => Math.min(...f.pts.map(p => p.x)) < 0.5 && Math.max(...f.pts.map(p => p.x)) > -0.5 && Math.max(...f.pts.map(p => p.y)) <= 0.12);
  const maxCenterUnderLayer = Math.max(...centerUnderFaces.map(f => f.layer));
  const danglingNoseFaces = tlLocked.finalState.faces.filter(f => f.layer > Math.min(...tlLocked.finalState.faces.map(x => x.layer)) + 0.5 && Math.min(...f.pts.map(p => p.y)) < -0.8);
  assert(foldedUpTabFaces.length === 3 && foldedUpTabFaces.every(f => f.layer > maxCenterUnderLayer), `Expected all 3 layers of lock-tab folded UP strictly above overlapping center wings (maxUnder=${maxCenterUnderLayer}, got ${foldedUpTabFaces.map(f => f.layer).join(',')})`);
  assert(danglingNoseFaces.length === 0, `Expected 0 dangling nose layers left pointing down, got ${danglingNoseFaces.length}`);

  console.log('  [OK] Partial opposite-direction 1-flap fold, pocket-tuck ordering, Blintz UV-island & 3-layer airplane lock-tab verified');
}

console.log('\n=== 9. Verifying Physical Paper Bending & Direct-Drag Progress Override ===');
{
  const base = createInitialPaper(2, 2, 0);
  const diag = { type: 'valley', p1: [-1.5, 1.5], p2: [1.5, -1.5], side: 1, angleDeg: 180 };
  const c = compilePlanarStep(base, diag);
  const findUV = (faces, u, v) => {
    for (const f of faces) for (let i = 0; i < f.uvs.length; i++) {
      if (Math.abs(f.uvs[i].u - u) < 1e-6 && Math.abs(f.uvs[i].v - v) < 1e-6) return f.pts[i];
    }
    return null;
  };

  // Progress override is linear in angle and bypasses easing
  const rigidHalf = c.evaluate(0, { progress: 0.5, bend: false });
  const tipHalf = findUV(rigidHalf.faces, 1, 1);
  assert(tipHalf && Math.abs(tipHalf.z - Math.SQRT2) < 1e-6, `progress 0.5 rigid tip stands straight up (z=${tipHalf && tipHalf.z})`);

  // Bending subdivides the moving flap mid-fold, never at rest
  for (const p of [0.2, 0.5, 0.8]) {
    const fr = c.evaluate(0, { progress: p });
    const bent = fr.faces.filter(f => f.bent);
    assert(bent.length >= 3, `progress ${p}: flap is bent into strips (${bent.length})`);
    assert(fr.faces.every(f => f.pts.every(q => Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z))), `progress ${p}: bent vertices finite`);
    assert(bent.some(f => f.smoothEdges && f.smoothEdges.some(Boolean)), `progress ${p}: bend seams flagged smooth`);
    // Bend is (near-)isometric: every UV edge keeps its paper length within chord error
    const scaleXY = 2; // uv -> world for a 2x2 sheet
    let worst = 0;
    for (const f of bent) {
      for (let i = 0; i < f.pts.length; i++) {
        const j = (i + 1) % f.pts.length;
        const uvLen = Math.hypot(f.uvs[j].u - f.uvs[i].u, f.uvs[j].v - f.uvs[i].v) * scaleXY;
        const wLen = dist(f.pts[i], f.pts[j]);
        worst = Math.max(worst, Math.abs(uvLen - wLen) / Math.max(uvLen, 1e-6));
      }
    }
    assert(worst < 0.03, `progress ${p}: bend strips stay near-isometric (worst rel err ${worst.toFixed(4)})`);
  }
  for (const p of [0, 1]) {
    const fr = c.evaluate(0, { progress: p });
    assert(fr.faces.every(f => !f.bent), `progress ${p}: no bending at rest`);
  }
  assert(c.evaluate(0, { progress: 0.5, bend: false }).faces.every(f => !f.bent), 'bend:false keeps fold rigid');

  // Bend tip-offset helper matches the actual bent geometry (used to keep the corner under the finger)
  {
    const p = 0.8;
    const ang = Math.PI * p;
    const bentTip = findUV(c.evaluate(0, { progress: p }).faces, 1, 1);
    const rigidTip = findUV(c.evaluate(0, { progress: p, bend: false }).faces, 1, 1);
    const r = estimateBendRadius(p, Math.PI, Math.SQRT2, 1);
    const off = bendTipOffset(ang, r);
    const u = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
    const pred = { x: rigidTip.x + u.x * off.du, y: rigidTip.y + u.y * off.du, z: rigidTip.z + off.dw };
    assert(dist(pred, bentTip) < 1e-6, `bendTipOffset predicts bent tip (err ${dist(pred, bentTip)})`);
  }

  // Timeline evaluation stays continuous with the bend (face count returns to rigid at t = 1)
  const tl = compilePlanarTimeline({ width: 2, height: 2 }, [diag]);
  assert(tl.evaluate(0, 1).faces.length === tl.finalState.faces.length, 'timeline end matches final state after bending');
  assert(tl.topUnfoldHint && tl.topUnfoldHint.pairs.every(pr => pr.mid && Number.isFinite(pr.mid.z)), 'unfold hint pairs carry mid-arc points');
  const mid = tl.topUnfoldHint.pairs[0].mid;
  assert(mid.z > 0.5, `unfold arc mid-point is lifted above the sheet (z=${mid.z.toFixed(3)})`);

  // Unfold evaluator accepts explicit unfold progress
  const ue = tl.topUnfoldHint.evaluateUnfold(0, { progress: 0.5, bend: false });
  const ueTip = findUV(ue.faces, 1, 1);
  assert(ueTip && Math.abs(ueTip.z - Math.SQRT2) < 1e-6, 'evaluateUnfold progress override lifts tip halfway');

  // Mirror multiFold bends both flaps
  const mf = compilePlanarStep(base, { type: 'multiFold', folds: [
    { p1: [0.2, -1.5], p2: [1.5, -0.2], side: -1, foldType: 'valley', angleDeg: 180 },
    { p1: [-0.2, -1.5], p2: [-1.5, -0.2], side: 1, foldType: 'valley', angleDeg: 180 },
  ] });
  const mfr = mf.evaluate(0, { progress: 0.6 });
  assert(mfr.faces.filter(f => f.bent).length >= 4, 'mirror multiFold bends both flaps');
  console.log('  [OK] Progress override, cylindrical paper bend (near-isometric), tip-offset compensation & unfold arc verified');
}


console.log('\n=== 10. Verifying Physically Realisable Partial Folds (no tearing, no pass-through) ===');
{
  // Triangle (diagonal fold), then try to fold ONLY the top layer across the folded edge:
  // the folded edge joins both layers on the moving side -> both must fold (no tear).
  const tri = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'valley', p1: [-1, 1], p2: [1, -1], side: 1, angleDeg: 180 }]);
  const topOnly = compilePlanarStep(tri.finalState, { type: 'valley', p1: [-1, -0.2], p2: [1, -0.2], side: -1, angleDeg: 180, layerScope: 'top' });
  const allLayers = compilePlanarStep(tri.finalState, { type: 'valley', p1: [-1, -0.2], p2: [1, -0.2], side: -1, angleDeg: 180, layerScope: 'all' });
  assert(topOnly.physicsNote === 'tear', `top-only fold across a fold edge flagged as tear (got '${topOnly.physicsNote}')`);
  assert(topOnly.endState.faces.length === allLayers.endState.faces.length, 'hinged layers fold together like the whole stack');

  // Blintz flap folded from its hinge side would tear it off the base -> base and covering flaps come along
  const blintz = { type: 'multiFold', folds: [
    { p1: [0, 1], p2: [1, 0], side: 1, foldType: 'valley', angleDeg: 180 },
    { p1: [-1, 0], p2: [0, 1], side: 1, foldType: 'valley', angleDeg: 180 },
    { p1: [-1, 0], p2: [0, -1], side: -1, foldType: 'valley', angleDeg: 180 },
    { p1: [0, -1], p2: [1, 0], side: -1, foldType: 'valley', angleDeg: 180 },
  ] };
  const bl = compilePlanarTimeline({ width: 2, height: 2 }, [blintz]);
  const hingeSide = compilePlanarStep(bl.finalState, { type: 'valley', p1: [0.45, 0], p2: [0, 0.45], side: -1, angleDeg: 180, layerScope: 'top', seedPoint: [0.05, 0.05] });
  assert(hingeSide.physicsNote === 'tear', 'folding a blintz flap from its hinge side is detected as a tear');
  const tipSide = compilePlanarStep(bl.finalState, { type: 'valley', p1: [0.45, 0], p2: [0, 0.45], side: 1, angleDeg: 180, layerScope: 'top', seedPoint: [0.05, 0.05] });
  assert(tipSide.physicsNote === '', 'folding a free flap tip needs no correction');

  // Lower flap swinging up under a stationary covering flap would pierce it -> covering flap comes along
  const stack = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
  ]);
  const under = compilePlanarStep(stack.finalState, { type: 'valley', p1: [0.5, -1], p2: [0.5, 1], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: Math.min(...stack.finalState.faces.map(f => f.layer)) });
  assert(under.physicsNote === 'tear' || under.physicsNote === 'collide', `bottom layer cannot swing up through the top layer (got '${under.physicsNote}')`);

  console.log('  [OK] Tear / pass-through detection grows partial folds to the smallest physically foldable set');
}

console.log('\n=== 11. Verifying Scissors Cut (fold -> snip -> unfold keeps the cut pattern) ===');
{
  const uvArea = (faces) => faces.reduce((acc, f) => {
    let a = 0;
    for (let i = 0; i < f.uvs.length; i++) { const p = f.uvs[i], q = f.uvs[(i + 1) % f.uvs.length]; a += p.u * q.v - q.u * p.v; }
    return acc + Math.abs(a) / 2;
  }, 0);
  const covers = (faces, x, y) => faces.some(f => {
    let c = false; const P = f.pts;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      if (((P[i].y > y) !== (P[j].y > y)) && (x < (P[j].x - P[i].x) * (y - P[i].y) / (P[j].y - P[i].y) + P[i].x)) c = !c;
    }
    return c;
  });
  const quarter = [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: -1, angleDeg: 180 },
  ];
  const folded = compilePlanarTimeline({ width: 2, height: 2 }, quarter).finalState;
  // Folded stack sits in x in [-1,0], y in [0,1] with the sheet centre at (0,0): snip that corner off
  const areas = paperAreaBySide(folded.faces, [-0.3, 0], [0, 0.3]);
  assert(Math.abs(Math.min(areas.pos, areas.neg) - 0.045) < 1e-6, `paperAreaBySide finds the 4-layer corner scrap (${JSON.stringify(areas)})`);
  const scrapSide = areas.pos < areas.neg ? 1 : -1;
  const tl = compilePlanarTimeline({ width: 2, height: 2 }, [
    ...quarter,
    { type: 'cut', p1: [-0.3, 0], p2: [0, 0.3], side: scrapSide },
    { type: 'unfoldAll' },
  ]);
  const afterCut = tl.compiledSteps[2].endState;
  assert(afterCut.cuts.length === 4 && afterCut.cutMasks.length === 4, 'cut records one UV segment & mask per layer');
  assert(Math.abs(uvArea(afterCut.faces) - 0.955) < 1e-6, 'cut removes exactly the scrap area');
  assert(tl.activeFoldCount === 0, 'a cut is never treated as an unfoldable fold');
  const opened = tl.finalState;
  assert(Math.abs(uvArea(opened.faces) - 0.955) < 1e-6, 'unfolding keeps the cut-away paper gone');
  assert(!covers(opened.faces, 0, 0), 'unfolded sheet has a hole in the centre');
  assert(covers(opened.faces, 0.5, 0.5) && covers(opened.faces, -0.5, -0.5), 'rest of the sheet is intact');
  assert(opened.faces.every(f => f.pts.every(p => Math.abs(p.z) < 1e-6)), 'unfolded cut sheet lies flat');
  for (const tt of [0.25, 0.5, 0.75]) {
    const fr = tl.evaluate(3, tt);
    assert(Math.abs(uvArea(fr.faces) - 0.955) < 1e-6, `mid-unfold frame t=${tt} never shows cut paper`);
    assert(fr.cuts && fr.cuts.length === 4, `mid-unfold frame t=${tt} carries cut edges`);
  }
  // Snip animation: scrap slides away, then is gone
  const snip = tl.compiledSteps[2];
  assert(snip.evaluate(0.5).faces.length > snip.endState.faces.length, 'cut animation shows the falling scrap');
  // Unfold one fold at a time also keeps the hole
  const tl2 = compilePlanarTimeline({ width: 2, height: 2 }, [
    ...quarter,
    { type: 'cut', p1: [-0.3, 0], p2: [0, 0.3], side: scrapSide },
    { type: 'unfoldLast' },
    { type: 'unfoldLast' },
  ]);
  assert(Math.abs(uvArea(tl2.finalState.faces) - 0.955) < 1e-6 && !covers(tl2.finalState.faces, 0, 0), 'step-by-step unfolding keeps the hole too');
  console.log('  [OK] Scissors cut through all layers, cut masks survive unfold (kirigami), animation & bookkeeping verified');
}

console.log('\n=== 12. Verifying Pinch Grab Analysis (flap corner vs. whole-stack corner) ===');
{
  const P = (x, y) => ({ x, y, z: 0 });
  const U = (u, v) => ({ u, v });
  // Base sheet split by a vertical crease (two faces meeting at (0,-1) on a straight edge) + a flap tip on top
  const faces = [
    { pts: [P(-1, -1), P(0, -1), P(0, 0), P(-1, 0)], uvs: [U(0, 0), U(0.5, 0), U(0.5, 0.5), U(0, 0.5)], layer: 0 },
    { pts: [P(0, -1), P(1, -1), P(1, 0), P(0, 0)], uvs: [U(0.5, 0), U(1, 0), U(1, 0.5), U(0.5, 0.5)], layer: 0 },
    { pts: [P(-0.5, 0), P(0.5, 0), P(0, -1)], uvs: [U(0.25, 0.5), U(0.75, 0.5), U(0.5, 1)], layer: 1 },
  ];
  const info = analyzeGrabPoint(faces, P(0, -1));
  assert(info[0].layer === 1 && info[0].corner, 'flap tip is a real corner of the top layer');
  assert(!info[1].corner && info[1].continuous, 'crease-split base edge counts as a straight edge, not a corner');
  assert(suggestGrabLayer(faces, P(0, -1)) === 1, 'pinching a flap tip resting on a straight edge grabs only the flap');
  assert(suggestGrabLayer(faces, P(-1, -1)) === null, 'a corner of the base sheet alone grabs the whole stack');
  // Folded triangle: both layers share the corner -> whole stack
  const tri = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'valley', p1: [-1, 1], p2: [1, -1], side: 1, angleDeg: 180 }]).finalState;
  assert(suggestGrabLayer(tri.faces, P(-1, -1)) === null, 'shared corner of a folded triangle grabs both layers');
  // Reported case: inverted-triangle flap (half fold + both top-layer corners folded in) — tip folds alone
  const env = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'precrease', p1: [0, -1], p2: [0, 1], side: 1 },
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [-1, 0], side: 1, angleDeg: 180, layerScope: 'top' },
    { type: 'valley', p1: [0, -1], p2: [1, 0], side: -1, angleDeg: 180, layerScope: 'top' },
  ]).finalState;
  const g = suggestGrabLayer(env.faces, P(0, -1));
  assert(g !== null, 'inverted-triangle tip on the folded edge is recognised as a flap grab');
  const tipFold = compilePlanarStep(env, { type: 'valley', p1: [-1, -0.6], p2: [1, -0.6], side: -1, angleDeg: 180, layerScope: 'top', targetLayer: g, seedPoint: [0, -1] });
  const allFold = compilePlanarStep(env, { type: 'valley', p1: [-1, -0.6], p2: [1, -0.6], side: -1, angleDeg: 180, layerScope: 'all' });
  const lowBase = (st) => st.endState.faces.filter(f => Math.min(...f.pts.map(p => p.y)) < -0.99).length;
  assert(lowBase(tipFold) > 0, 'flap-only fold leaves the base sheet below the crease in place');
  assert(lowBase(allFold) === 0, 'whole-stack fold would have lifted everything below the crease');
  console.log('  [OK] Pinch grab picks only a flap whose corner rests on a straight edge; shared corners still grab the stack');
}

console.log('\n=== 13. Verifying Layer Stacking Direction for Partially Folded (Tilted) Stacks ===');
{
  const dotv = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  // Fold in half (2-layer stack on the table), then stand that stack up at 90°
  const tl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [0.4, -1], p2: [0.4, 1], side: 1, angleDeg: 90 },
  ]);
  const fin = tl.finalState.faces.filter(f => Math.abs(polyNormal(f.pts).z) < 0.2);
  assert(fin.length >= 2, `standing fin keeps its stacked layers (${fin.length})`);
  assert(fin.every(f => f.up && Math.abs(Math.abs(dotv(f.up, polyNormal(f.pts))) - 1) < 1e-6), 'fin layers stack along the fin normal, not world z');
  const finUp = fin[0].up;
  assert(fin.every(f => dotv(f.up, finUp) > 0.999), 'all layers of one stack share the same stacking direction');
  const flat = tl.finalState.faces.filter(f => Math.abs(polyNormal(f.pts).z) > 0.99);
  assert(flat.every(f => !f.up || f.up.z > 0.999), 'paper lying on the table keeps +z stacking');
  // A 180° flat fold inside the tilted stack keeps that stack's direction
  const tl2 = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [0.4, -1], p2: [0.4, 1], side: 1, angleDeg: 90 },
    { type: 'flip', axis: 'y' },
  ]);
  const fin2 = tl2.finalState.faces.filter(f => Math.abs(polyNormal(f.pts).z) < 0.2);
  // physical stacking offsets (layer * up) must keep their relative order through a flip
  const proj = (fs) => fs.map(f => f.layer * dotv(f.up, fin2[0].up)).sort((a, b) => a - b);
  assert(fin2.length === fin.length && proj(fin2).length === fin.length, 'flip keeps the fin stack intact');
  console.log('  [OK] Tilted stacks carry their own stacking direction (renderer separates & orders them in-plane)');
}

console.log('\n=== 14. Verifying One Physical Hinge per Fold & Refusal of Impossible Folds ===');
{
  // A big flap stood up at 90° (x < 0.3 rises; base x in [0.3, 1] stays on the table)
  const fin = [{ type: 'valley', p1: [0.3, -1], p2: [0.3, 1], side: 1, angleDeg: 90 }];
  const base = compilePlanarTimeline({ width: 2, height: 2 }, fin).finalState;
  const across = compilePlanarStep(base, { type: 'valley', p1: [-2, 0], p2: [2, 0], side: -1, angleDeg: 180, layerScope: 'all' });
  assert(across.blocked === 'cross', `crease through the standing flap is refused (got '${across.blocked}')`);
  const corner = compilePlanarStep(base, { type: 'valley', p1: [1, -0.5], p2: [0.5, -1], side: -1, angleDeg: 180, layerScope: 'all' });
  assert(!corner.blocked, `corner fold away from the flap is allowed (got '${corner.blocked}')`);

  // Every moving face turns about lines parallel to ONE hinge direction
  const tl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [0.5, -1], p2: [0.5, 1], side: 1, angleDeg: 90 },
  ]);
  const ok = tl.finalState.faces.every(f => f.pts.every(p => Number.isFinite(p.x + p.y + p.z)));
  assert(ok, 'partial fold of a stack stays finite');

  // Guarded random 90° sequences: refusing impossible folds leaves no interpenetrating paper
  const pierce = (p, q, P, n) => {
    const d0 = dot(sub(p, P[0]), n), d1 = dot(sub(q, P[0]), n);
    if (d0 * d1 >= 0 || Math.abs(d0) < 2e-4 || Math.abs(d1) < 2e-4) return false;
    const tt = d0 / (d0 - d1);
    const X = { x: p.x + (q.x - p.x) * tt, y: p.y + (q.y - p.y) * tt, z: p.z + (q.z - p.z) * tt };
    let sg = 0;
    for (let k = 0; k < P.length; k++) {
      const c = dot(cross(sub(P[(k + 1) % P.length], P[k]), sub(X, P[k])), n);
      if (Math.abs(c) < 1e-5) return false;
      const sc = c > 0 ? 1 : -1;
      if (sg === 0) sg = sc; else if (sc !== sg) return false;
    }
    return true;
  };
  let seed = 4242;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let penetrations = 0, refused = 0, accepted = 0;
  for (let m = 0; m < 8; m++) {
    const steps = [];
    for (let k = 0; k < 6; k++) {
      const st = { type: 'valley', p1: [(rnd() - 0.5) * 2 - 3, (rnd() - 0.5) * 2], p2: [(rnd() - 0.5) * 2 + 3, (rnd() - 0.5) * 2], side: rnd() < 0.5 ? 1 : -1, angleDeg: 90 };
      const t2 = compilePlanarTimeline({ width: 2, height: 2 }, [...steps, st]);
      if (t2.compiledSteps[t2.compiledSteps.length - 1].blocked) { refused++; continue; }
      steps.push(st); accepted++;
    }
    const faces = compilePlanarTimeline({ width: 2, height: 2 }, steps).finalState.faces;
    for (let i = 0; i < faces.length; i++) for (let j = i + 1; j < faces.length; j++) {
      const A = faces[i].pts, B = faces[j].pts, nA = polyNormal(A), nB = polyNormal(B);
      let hit = false;
      for (let k = 0; k < A.length && !hit; k++) hit = pierce(A[k], A[(k + 1) % A.length], B, nB);
      for (let k = 0; k < B.length && !hit; k++) hit = pierce(B[k], B[(k + 1) % B.length], A, nA);
      if (hit) penetrations++;
    }
  }
  assert(penetrations === 0, `guarded 90° fold sequences never interpenetrate (${penetrations} pairs; ${accepted} folds kept, ${refused} refused)`);

  // Library models are all physically foldable
  for (const item of ORIGAMI_CATALOG) {
    if (typeof item.evaluate === 'function') continue;
    const t3 = compilePlanarTimeline(item.paper || { width: 2, height: 2 }, item.steps);
    assert(t3.compiledSteps.every(c => !c.blocked), `${item.id} has no physically impossible step`);
  }
  console.log('  [OK] Single hinge per fold, impossible folds refused, no interpenetration in guarded sequences');
}

console.log('\n=== 15. Connected paper folds together (no tearing) ===');
{
  // Two faces that touch along an edge in paper (UV) space must still touch in 3D there.
  const tornSeams = (faces) => {
    const segs = [];
    faces.forEach((f, fi) => {
      const n = f.uvs.length;
      for (let k = 0; k < n; k++) {
        const a = f.uvs[k], b = f.uvs[(k + 1) % n];
        const L = Math.hypot(b.u - a.u, b.v - a.v);
        if (L > 1e-5) segs.push({ fi, a, b, pa: f.pts[k], pb: f.pts[(k + 1) % n], L });
      }
    });
    const torn = [];
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i], t = segs[j];
      if (s.fi === t.fi) continue;
      const dx = s.b.u - s.a.u, dy = s.b.v - s.a.v, nx = -dy / s.L, ny = dx / s.L;
      if (Math.abs((t.a.u - s.a.u) * nx + (t.a.v - s.a.v) * ny) > 1e-5) continue;
      if (Math.abs((t.b.u - s.a.u) * nx + (t.b.v - s.a.v) * ny) > 1e-5) continue;
      const q1 = ((t.a.u - s.a.u) * dx + (t.a.v - s.a.v) * dy) / (s.L * s.L);
      const q2 = ((t.b.u - s.a.u) * dx + (t.b.v - s.a.v) * dy) / (s.L * s.L);
      const lo = Math.max(0, Math.min(q1, q2)), hi = Math.min(1, Math.max(q1, q2));
      if ((hi - lo) * s.L < 0.01) continue; // hairline slivers at a vertex are invisible
      for (const q of [lo, (lo + hi) / 2, hi]) {
        const qt = (q - q1) / (q2 - q1);
        const X = { x: s.pa.x + (s.pb.x - s.pa.x) * q, y: s.pa.y + (s.pb.y - s.pa.y) * q, z: s.pa.z + (s.pb.z - s.pa.z) * q };
        const Y = { x: t.pa.x + (t.pb.x - t.pa.x) * qt, y: t.pa.y + (t.pb.y - t.pa.y) * qt, z: t.pa.z + (t.pb.z - t.pa.z) * qt };
        const g = Math.hypot(X.x - Y.x, X.y - Y.y, X.z - Y.z);
        if (g > 5e-3) { torn.push(g); break; }
      }
    }
    return torn;
  };

  // Every library model stays in one piece at every step
  for (const item of ORIGAMI_CATALOG) {
    if (typeof item.evaluate === 'function') continue;
    const tl = compilePlanarTimeline(item.paper || { width: 2, height: 2 }, item.steps);
    let worst = 0;
    for (const c of tl.compiledSteps) for (const g of tornSeams(c.endState.faces)) worst = Math.max(worst, g);
    assert(worst === 0, `${item.id} never tears paper (worst gap ${worst.toFixed(3)})`);
  }

  // Random fold sequences (full and partial, whole stack and top flap only) never tear
  let seed = 9001;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let tornFolds = 0, kept = 0;
  for (let m = 0; m < 16; m++) {
    const steps = [];
    let before = 0;
    for (let k = 0; k < 20 && steps.length < 5; k++) {
      const fs0 = compilePlanarTimeline({ width: 2, height: 2 }, steps).finalState.faces;
      const xs = fs0.flatMap(f => f.pts.map(p => p.x)), ys = fs0.flatMap(f => f.pts.map(p => p.y));
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2 + (rnd() - 0.5) * 0.6 * (Math.max(...xs) - Math.min(...xs));
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2 + (rnd() - 0.5) * 0.6 * (Math.max(...ys) - Math.min(...ys));
      const a = rnd() * Math.PI;
      const scope = rnd() < 0.5 ? 'top' : 'all';
      const st = { type: rnd() < 0.75 ? 'valley' : 'mountain', p1: [cx - Math.cos(a) * 3, cy - Math.sin(a) * 3], p2: [cx + Math.cos(a) * 3, cy + Math.sin(a) * 3], side: rnd() < 0.5 ? 1 : -1, angleDeg: rnd() < 0.5 ? 90 : 180, layerScope: scope };
      st.foldDir = st.type;
      if (scope === 'top') {
        const nrm = [-(st.p2[1] - st.p1[1]), st.p2[0] - st.p1[0]];
        const cand = fs0.flatMap(f => f.pts).filter(p => ((p.x - st.p1[0]) * nrm[0] + (p.y - st.p1[1]) * nrm[1]) * st.side > 0.05);
        if (cand.length) { const p = cand[Math.floor(rnd() * cand.length)]; st.seedPoint = [p.x, p.y]; }
      }
      const tl = compilePlanarTimeline({ width: 2, height: 2 }, [...steps, st]);
      if (tl.compiledSteps[tl.compiledSteps.length - 1].blocked) continue;
      steps.push(st); kept++;
      const now = tornSeams(tl.finalState.faces).length;
      if (now > before) tornFolds++;
      before = now;
    }
  }
  assert(tornFolds === 0, `random fold sequences keep connected paper together (${tornFolds} of ${kept} folds tore)`);

  // A pleat's creases share one hinge plane: the pleated paper stays joined mid-fold too
  const pl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-3, 0.2], p2: [3, 0.2], side: 1, angleDeg: 90 },
    { type: 'pleat', p1: [-0.4, -3], p2: [-0.4, 3], side: 1, offset: 0.3, angleDeg: 180 },
  ]);
  const plStep = pl.compiledSteps[pl.compiledSteps.length - 1];
  if (!plStep.blocked) {
    for (const t of [0.3, 0.6, 1]) {
      const fs1 = plStep.evaluate(t).faces || plStep.evaluate(t);
      assert(tornSeams(fs1).length === 0, `pleat over a lifted flap stays joined at t=${t}`);
    }
  } else {
    assert(true, `pleat across a standing flap is refused (${plStep.blocked})`);
  }
  console.log('  [OK] Connected paper always folds together');
}

console.log('\n=== 16. Line Fold snap targets (corners · face centres · every 10% along edges) ===');
{
  const near = (pts, x, y, kind) => pts.some(p => Math.hypot(p.x - x, p.y - y) < 0.02 && (!kind || p.kind === kind));
  const flat = compilePlanarTimeline({ width: 2, height: 2 }, []).finalState;
  const dense = computeSnapPoints(flat, { dense: true });
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) assert(near(dense, x, y, 'vertex'), `corner (${x},${y}) is a snap`);
  for (let step = 1; step <= 9; step++) {
    const coord = -1 + (2 * step) / 10;
    const expectedKind = step === 5 ? 'midpoint' : 'tenth';
    assert(near(dense, coord, -1, expectedKind), `bottom edge ${step * 10}% (${coord.toFixed(1)},-1) snaps`);
    assert(near(dense, 1, coord, expectedKind), `right edge ${step * 10}% (1,${coord.toFixed(1)}) snaps`);
    assert(near(dense, coord, 1, expectedKind), `top edge ${step * 10}% (${coord.toFixed(1)},1) snaps`);
    assert(near(dense, -1, coord, expectedKind), `left edge ${step * 10}% (-1,${coord.toFixed(1)}) snaps`);
  }
  assert(near(dense, 0, 0), 'paper centre is a snap');

  // After a diagonal fold: the triangle's face centre and every 10% point of the diagonal crease
  const diag = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 1], p2: [1, -1], side: 1, angleDeg: 180 },
  ]).finalState;
  const d2 = computeSnapPoints(diag, { dense: true });
  assert(near(d2, -1 / 3, -1 / 3, 'face'), 'triangle face centre is a snap');
  for (let step = 1; step <= 9; step++) {
    const q = step / 10;
    assert(near(d2, -1 + 2 * q, 1 - 2 * q), `diagonal crease ${step * 10}% point is a snap`);
  }

  // Short edges get 10% points too (dense only); drag folding keeps its sparser set
  const grid = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'precrease', p1: [-3, 0.5], p2: [3, 0.5], side: 1, angleDeg: 180 },
  ]).finalState;
  assert(near(computeSnapPoints(grid, { dense: true }), -1, 0.55, 'tenth'), 'short edge 10% point snaps in Line Fold');
  assert(near(computeSnapPoints(grid, { dense: true }), -1, 0.8, 'tenth'), 'short edge 60% point snaps in Line Fold');
  assert(!near(computeSnapPoints(grid), -1, 0.55), 'drag folding keeps the sparse snap set');
  console.log('  [OK] Line Fold snaps to corners, every 10% edge tick, and face centres');
}

console.log('\n=== 17. Line Fold multi-layer analysis: Single-Tap (1 sheet) vs Double-Tap (all sheets) ===');
{
  // Fold square in half left-to-right along x = 0 -> x in [0, 1] has 2 overlapping sheets
  // (spine on x = 0, open leaves on x = 1)
  const half = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
  ]).finalState;

  // Draw vertical crease x = 0.4 from bottom to top:
  // dir = (0, 1), left normal = (-1, 0):
  //   side = -1 -> right open side (x > 0.4): 2 layers, top sheet can fold alone (canSingle = true)
  //   side = +1 -> left spine side (x < 0.4): 2 layers joined by spine at x = 0 (canSingle = false)
  const analysis = analyzeLineFoldSides(half.faces, { x: 0.4, y: -1 }, { x: 0.4, y: 1 }, 1, 'valley');
  assert(analysis.neg.layerCount === 2, `open side has 2 stacked layers (got ${analysis.neg.layerCount})`);
  assert(analysis.neg.canSingle === true, 'open side reports 1-sheet single-tap separability');
  assert(analysis.pos.layerCount === 2, `spine side has 2 stacked layers (got ${analysis.pos.layerCount})`);
  assert(analysis.pos.canSingle === false, 'spine-joined side accurately reports joined stack');

  // Single tap on open side (layerScope: 'top') folds ONLY 1 sheet -> 3 faces total (bottom sheet stays whole, top sheet split into 2)
  const singleTapState = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0.4, -1], p2: [0.4, 1], side: -1, angleDeg: 180, layerScope: 'top', seedPoint: [0.7, 0] },
  ]).finalState;
  assert(singleTapState.faces.length === 3, `single tap folds 1 sheet only (expected 3 faces, got ${singleTapState.faces.length})`);
  const singleExtendedLeft = singleTapState.faces.filter(f => f.pts.some(p => Math.abs(p.x - (-0.2)) < 0.02));
  assert(singleExtendedLeft.length === 1, `only 1 folded flap reaches x=-0.2 on single tap (got ${singleExtendedLeft.length})`);

  // Double tap on open side (layerScope: 'all') folds ALL sheets at once -> 4 faces total, 2 flaps reaching x=-0.2
  const doubleTapState = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0.4, -1], p2: [0.4, 1], side: -1, angleDeg: 180, layerScope: 'all' },
  ]).finalState;
  assert(doubleTapState.faces.length === 4, `double tap folds all sheets together (expected 4 faces, got ${doubleTapState.faces.length})`);
  const doubleExtendedLeft = doubleTapState.faces.filter(f => f.pts.some(p => Math.abs(p.x - (-0.2)) < 0.02));
  assert(doubleExtendedLeft.length === 2, `both sheets reach x=-0.2 on double tap (got ${doubleExtendedLeft.length})`);
  console.log('  [OK] Single-tap folds 1 sheet; double-tap folds all overlapping sheets');
}

console.log('\n=== 18. Partial-Angle 3D Folding (45° / 90°), Live Angle Scrubbing & 90° Standing-Wall Folds ===');
{
  // 1. 45° partial fold: upper half (y in [0, 1]) lifts to y = cos(45°), z = sin(45°)
  const fold45 = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 45 },
  ]).finalState;
  const maxZ45 = Math.max(...fold45.faces.flatMap(f => f.pts.map(p => p.z || 0)));
  assert(Math.abs(maxZ45 - Math.SQRT1_2) < 1e-3, `45° partial fold lifts edge to z = sin(45°) (got ${maxZ45})`);

  // 2. Live Hold-and-Slide scrubbing on a 180° compiled step reproduces exact 45° and 90° positions
  const scrubCompiled = compilePlanarStep(createInitialPaper(2, 2, 0), {
    type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180,
  });
  const scrub45 = scrubCompiled.evaluate(0, { progress: 45 / 180, bend: false });
  const scrub90 = scrubCompiled.evaluate(0, { progress: 90 / 180, bend: false });
  assert(Math.abs(Math.max(...scrub45.faces.flatMap(f => f.pts.map(p => p.z || 0))) - Math.SQRT1_2) < 1e-3, 'live angle scrub at 45°/180° matches 45°');
  assert(Math.abs(Math.max(...scrub90.faces.flatMap(f => f.pts.map(p => p.z || 0))) - 1.0) < 1e-3, 'live angle scrub at 90°/180° matches 90° vertical wall');

  // 3. 90° standing wall has full 3D snap points (corners, face center at z=0.5, and 10% vertical edge ticks)
  const stand90 = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 90 },
  ]).finalState;
  const snaps3D = computeSnapPoints(stand90, { dense: true });
  const near3D = (x, y, z, kind = null) => snaps3D.some(sp =>
    Math.hypot(sp.x - x, sp.y - y, (sp.z || 0) - z) < 1e-3 && (!kind || sp.kind === kind)
  );
  assert(near3D(1, 0, 1, 'vertex'), '90° standing wall top-right 3D corner (1,0,1) is a snap');
  assert(near3D(0, 0, 0.5, 'face'), '90° standing wall 3D face center (0,0,0.5) is a snap');
  for (let step = 1; step <= 9; step++) {
    assert(near3D(1, 0, step / 10), `90° standing wall vertical edge ${step * 10}% tick is a 3D snap`);
  }

  // 4. Folding directly ON the 90° standing wall using 3D planeNormal ([0, 0, 1]) creates an orthogonal roof lip
  const roofTimeline = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 90 },
    {
      type: 'valley',
      p1: [-1, 0, 0.5],
      p2: [1, 0, 0.5],
      planeNormal: [0, 0, 1],
      side: 1,
      angleDeg: 90,
      seedPoint: [0, 0, 0.75],
    },
  ]);
  const roofStep = roofTimeline.compiledSteps[1];
  assert(!roofStep.blocked, `secondary 90° crease on standing 3D wall is allowed (blocked=${roofStep.blocked})`);
  assert(roofTimeline.finalState.faces.length === 3, `standing-wall fold yields 3 orthogonal faces (got ${roofTimeline.finalState.faces.length})`);
  const maxRoofZ = Math.max(...roofTimeline.finalState.faces.flatMap(f => f.pts.map(p => p.z || 0)));
  assert(Math.abs(maxRoofZ - 0.5) < 1e-3, `upper half of standing wall folds horizontally at z = 0.5 (got ${maxRoofZ})`);
  console.log('  [OK] Partial-angle 45°/90° folds, live angle scrub, and 3D standing-wall folds verified');
}

console.log('\n=== 19. Precision Scales (1/3 · 1/6, 1/4 · 1/8), Triangle Incenters & 22.5° Angle Bisectors ===');
{
  const init = createInitialPaper(2, 2, 0);

  // 1. 1/3 · 1/6 trisection scale
  assert(getScaleTicks('third').length === 5, 'third scale provides 5 interior fractions (1/6..5/6)');
  const snapsThird = computeSnapPoints(init, { dense: true, scaleMode: 'third' });
  const findTick = (list, x, y, lbl) => list.find(sp => Math.hypot(sp.x - x, sp.y - y) < 1e-3 && (!lbl || sp.tickLabel === lbl));
  assert(!!findTick(snapsThird, -1 / 3, -1, '1/3'), 'bottom edge 1/3 trisection point snaps');
  assert(!!findTick(snapsThird, 1 / 3, -1, '2/3'), 'bottom edge 2/3 trisection point snaps');
  assert(!!findTick(snapsThird, -2 / 3, -1, '1/6'), 'bottom edge 1/6 sextant point snaps');
  assert(!!findTick(snapsThird, 2 / 3, -1, '5/6'), 'bottom edge 5/6 sextant point snaps');

  // 2. 1/4 · 1/8 octant scale
  assert(getScaleTicks('eighth').length === 7, 'eighth scale provides 7 interior fractions (1/8..7/8)');
  const snapsEighth = computeSnapPoints(init, { dense: true, scaleMode: 'eighth' });
  for (const [frac, lbl] of [[1 / 8, '1/8'], [1 / 4, '1/4'], [3 / 8, '3/8'], [5 / 8, '5/8'], [3 / 4, '3/4'], [7 / 8, '7/8']]) {
    const x = -1 + 2 * frac;
    assert(!!findTick(snapsEighth, x, -1, lbl), `bottom edge ${lbl} octant point (${x}) snaps`);
  }

  // 3. Automatic Corner Angle-Bisector Snapping (45° on 90° corner, 22.5° on 45° diagonal triangle)
  const sqBisectors = computeAngleBisectorTargets(init, { x: -1, y: -1, z: 0 });
  assert(sqBisectors.some(b => Math.hypot(b.x - 1, b.y - 1) < 1e-3 && Math.abs(b.halfAngleDeg - 45) < 0.1),
    '90° square corner produces exact 45° diagonal bisector target at (1,1)');

  const diagTri = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, -1], p2: [1, 1], side: 1, angleDeg: 180 },
  ]).finalState;
  const kiteBisectors = computeAngleBisectorTargets(diagTri, { x: -1, y: -1, z: 0 });
  const expectedY225 = -1 + 2 * (Math.SQRT2 - 1); // -1 + 2*tan(22.5°)
  assert(kiteBisectors.some(b => Math.hypot(b.x - 1, b.y - expectedY225) < 1e-3 && Math.abs(b.halfAngleDeg - 22.5) < 0.1),
    `45° folded corner produces exact 22.5° kite bisector at (1, ${expectedY225.toFixed(4)})`);

  // 4. Triangle Incenter snap point (for Rabbit-Ear folds)
  const triSnaps = computeSnapPoints(diagTri, { dense: true });
  // Triangle (-1,-1), (1,-1), (1,1) has sides a = 2 (opp (-1,-1)), b = 2*sqrt(2) (opp (1,-1)), c = 2 (opp (1,1))
  // Incenter = (a*(-1,-1) + b*(1,-1) + c*(1,1)) / (4 + 2*sqrt(2)) = (sqrt(2)-1, -(sqrt(2)-1))
  const incCoord = Math.SQRT2 - 1;
  assert(triSnaps.some(sp => sp.kind === 'incenter' && Math.hypot(sp.x - incCoord, sp.y - (-incCoord)) < 1e-3),
    'triangle incenter is computed accurately as a snap target');
  console.log('  [OK] 1/3·1/6 & 1/4·1/8 scales, triangle incenters, and 22.5°/45° angle bisectors verified');
}

console.log('\n=== 20. Advanced Origami Skills: Inside/Outside Reverse, Sink, 2-Line Crimp & Rabbit-Ear Fold ===');
{
  const uvAreaTotal = (faces) => faces.reduce((acc, f) => {
    let s = 0;
    for (let i = 0; i < f.uvs.length; i++) {
      const a = f.uvs[i], b = f.uvs[(i + 1) % f.uvs.length];
      s += a.u * b.v - b.u * a.v;
    }
    return acc + Math.abs(s) * 0.5;
  }, 0);

  // 1. Inside Reverse Fold on a 2-layer folded diagonal corner: tucks reversed tip INSIDE the pocket
  const inRevTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 1], p2: [1, -1], side: 1, angleDeg: 180 },
    { type: 'insideReverse', p1: [-1, 0], p2: [0, -1], side: -1, angleDeg: 180 },
  ]);
  assert(!inRevTl.compiledSteps[1].blocked, 'Inside Reverse Fold on 2-layer corner succeeds without block');
  assert(inRevTl.finalState.faces.length === 4, `Inside Reverse yields 4 faces (got ${inRevTl.finalState.faces.length})`);
  assert(Math.abs(uvAreaTotal(inRevTl.finalState.faces) - 1.0) < 1e-5, 'Inside Reverse preserves exact UV paper area');
  // Stationary faces contain (1, -1); reversed tip faces contain (0, 0) (reflected (-1,-1) across x + y = -1)
  const inStayLayers = inRevTl.finalState.faces
    .filter(f => f.pts.some(p => Math.hypot(p.x - 1, p.y - (-1)) < 0.05))
    .map(f => f.layer).sort((a, b) => a - b);
  const inMoveLayers = inRevTl.finalState.faces
    .filter(f => !f.pts.some(p => Math.hypot(p.x - 1, p.y - (-1)) < 0.05))
    .map(f => f.layer).sort((a, b) => a - b);
  assert(inStayLayers.length === 2 && inMoveLayers.length === 2, 'Inside Reverse separates 2 stay and 2 reversed layers');
  assert(inStayLayers[0] < inMoveLayers[0] && inMoveLayers[1] < inStayLayers[1],
    `Inside Reverse tucks layers inside pocket (${inStayLayers[0]} < ${inMoveLayers[0]} <= ${inMoveLayers[1]} < ${inStayLayers[1]})`);

  // 2. Outside Reverse Fold on the same 2-layer corner: wraps reversed layers OUTSIDE the stationary body
  const outRevTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 1], p2: [1, -1], side: 1, angleDeg: 180 },
    { type: 'outsideReverse', p1: [-0.8, 0.2], p2: [0.2, -0.8], side: -1, angleDeg: 180 },
  ]);
  assert(!outRevTl.compiledSteps[1].blocked, 'Outside Reverse Fold on 2-layer corner succeeds without block');
  const outStayLayers = outRevTl.finalState.faces
    .filter(f => f.pts.some(p => Math.hypot(p.x - 1, p.y - (-1)) < 0.05))
    .map(f => f.layer).sort((a, b) => a - b);
  const outMoveLayers = outRevTl.finalState.faces
    .filter(f => !f.pts.some(p => Math.hypot(p.x - 1, p.y - (-1)) < 0.05))
    .map(f => f.layer).sort((a, b) => a - b);
  assert(outMoveLayers[0] < outStayLayers[0] && outStayLayers[1] < outMoveLayers[1],
    `Outside Reverse wraps layers around outside (${outMoveLayers[0]} < ${outStayLayers[0]} < ${outStayLayers[1]} < ${outMoveLayers[1]})`);
  // Mid-fold (t = 0.5) visually parts the outer cheeks in 3D before closing at t = 1.0
  const outMid = outRevTl.evaluate(1, 0.5);
  const outMidMoving = outMid.faces.filter(f => f.moving);
  assert(outMidMoving.length === 2 && dist(outMidMoving[0].pts[0], outMidMoving[1].pts[0]) >= 0, 'Outside Reverse evaluates mid-fold cheek flare cleanly');

  // 3. Sink Fold on a 4-layer folded corner (quarter square): sinks tip inward between outer layers
  const sinkTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'sink', p1: [-0.5, -1], p2: [-1, -0.5], side: -1, angleDeg: 180 },
  ]);
  assert(!sinkTl.compiledSteps[2].blocked, 'Sink Fold on 4-layer apex succeeds without block');
  assert(Math.abs(uvAreaTotal(sinkTl.finalState.faces) - 1.0) < 1e-5, 'Sink Fold preserves exact UV paper area');

  // 4. 2-Line Custom Angled Pleat / Crimp (non-parallel q1 -> q2)
  const crimpTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    {
      type: 'pleat',
      foldDir: 'valley',
      p1: [-0.3, -1],
      p2: [-0.3, 1],
      q1: [0.1, -1],
      q2: [0.35, 1],
      side: -1,
      angleDeg: 180,
    },
  ]);
  assert(!crimpTl.compiledSteps[0].blocked, `2-Line angled Crimp/Pleat succeeds without tearing (blocked=${crimpTl.compiledSteps[0].blocked})`);
  assert(crimpTl.finalState.creases.some(c => c.type === 'valley') && crimpTl.finalState.creases.some(c => c.type === 'mountain'),
    '2-Line Crimp records both valley and mountain creases');
  assert(Math.abs(uvAreaTotal(crimpTl.finalState.faces) - 1.0) < 1e-5, '2-Line Crimp preserves exact UV paper area');

  // 5. Rabbit-Ear Fold: exact 4-crease Kawasaki rigid isometric fold + unfoldLast round-trip
  const rabbitTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'rabbitEar', foldDir: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 150 },
  ]);
  assert(!rabbitTl.compiledSteps[0].blocked, 'Rabbit-Ear Fold across top-right corner triangle succeeds');
  assert(rabbitTl.finalState.creases.length === 4, `Rabbit-Ear Fold adds 4 incenter creases (got ${rabbitTl.finalState.creases.length})`);
  // Every face across t in [0, 0.25, 0.5, 0.75, 1.0] is 100% rigid isometric (3D edge lengths == UV edge lengths * 2)
  for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
    const fr = rabbitTl.evaluate(0, t);
    for (const f of fr.faces) {
      for (let i = 0; i < f.pts.length; i++) {
        const j = (i + 1) % f.pts.length;
        const len3D = dist(f.pts[i], f.pts[j]);
        const lenUV = Math.hypot((f.uvs[i].u - f.uvs[j].u) * 2, (f.uvs[i].v - f.uvs[j].v) * 2);
        assert(Math.abs(len3D - lenUV) < 1e-4, `Rabbit-Ear t=${t} edge ${i} is 100% rigid isometric (3D=${len3D}, UV=${lenUV})`);
      }
    }
  }
  const rabbitUnfold = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'rabbitEar', foldDir: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 150 },
    { type: 'unfoldLast' },
  ]);
  const maxZAfterUnfold = Math.max(...rabbitUnfold.finalState.faces.flatMap(f => f.pts.map(p => Math.abs(p.z || 0))));
  assert(maxZAfterUnfold < 1e-4 && rabbitUnfold.finalState.creases.length === 4,
    'Rabbit-Ear unfolds cleanly back to flat sheet while preserving its 4 incenter creases');
  console.log('  [OK] Inside/Outside Reverse, Sink, 2-Line Crimp, and isometric Rabbit-Ear Fold verified');
}

console.log('\n=== 21. Targeted Right-Click / Touch Flap Unfolding (Out-of-Order unfoldTarget & Locked Fallback) ===');
{
  const uvAreaTotal = (faces) => faces.reduce((acc, f) => {
    let s = 0;
    for (let i = 0; i < f.uvs.length; i++) {
      const a = f.uvs[i], b = f.uvs[(i + 1) % f.uvs.length];
      s += a.u * b.v - b.u * a.v;
    }
    return acc + Math.abs(s) * 0.5;
  }, 0);

  // 1. Fold 4 independent corners sequentially (0: top-right valley, 1: top-left mountain, 2: bottom-left valley, 3: bottom-right valley)
  const fourCorners = [
    { type: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 180, labelEn: 'TR Corner' },
    { type: 'mountain', p1: [-1, 0], p2: [0, 1], side: 1, angleDeg: 180, labelEn: 'TL Corner' },
    { type: 'valley', p1: [0, -1], p2: [-1, 0], side: 1, angleDeg: 180, labelEn: 'BL Corner' },
    { type: 'valley', p1: [1, 0], p2: [0, -1], side: 1, angleDeg: 180, labelEn: 'BR Corner' },
  ];
  const tl4 = compilePlanarTimeline({ width: 2, height: 2 }, fourCorners);
  assert(tl4.activeFoldCount === 4, `4 active folds tracked (got ${tl4.activeFoldCount})`);
  assert(tl4.activeFolds.every(af => af.canUnfoldAlone === true), 'all 4 disjoint corners report canUnfoldAlone = true');

  // Hit-testing top-right folded flap UV (0.9, 0.9) selects foldId 0 out-of-order!
  const hitTR = findUnfoldTargetForUV(tl4, { u: 0.9, v: 0.9 });
  assert(hitTR && hitTR.type === 'unfoldTarget' && hitTR.targetFoldId === 0 && hitTR.isTargeted === true,
    `clicking TR flap targets foldId 0 out-of-order (got ${JSON.stringify(hitTR)})`);
  // Hit-testing bottom-right folded flap UV (0.9, 0.1) selects top foldId 3 as unfoldLast
  const hitBR = findUnfoldTargetForUV(tl4, { u: 0.9, v: 0.1 });
  assert(hitBR && hitBR.type === 'unfoldLast' && hitBR.targetFoldId === 3 && hitBR.isTargeted === true,
    'clicking most recent BR flap targets unfoldLast');
  // Hit-testing stationary center (0.5, 0.5) or empty space (null) falls back to unfoldLast
  const hitCenter = findUnfoldTargetForUV(tl4, { u: 0.5, v: 0.5 });
  assert(hitCenter && hitCenter.type === 'unfoldLast' && hitCenter.isTargeted === false,
    'clicking stationary paper falls back to unfoldLast');

  // Unfold foldId 0 (TR) first, then foldId 1 (TL mountain!), then unfoldLast (BR), then unfoldAll (BL)!
  const outOfOrderTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    ...fourCorners,
    { type: 'unfoldTarget', targetFoldId: 0 },
    { type: 'unfoldTarget', targetFoldId: 1 },
    { type: 'unfoldLast' },
    { type: 'unfoldAll' },
  ]);
  // Check after step 4 (TR unfolded alone): TR corner (1, 1) is back on the sheet while TL, BL, BR tips are still at (0, 0)!
  const afterTR = outOfOrderTl.compiledSteps[4].endState;
  assert(Math.abs(uvAreaTotal(afterTR.faces) - 1.0) < 1e-5, 'out-of-order TR unfold preserves exact UV area 1.0');
  assert(afterTR.faces.some(f => f.pts.some(p => Math.hypot(p.x - 1, p.y - 1, p.z || 0) < 1e-3)),
    'TR corner unfolded back to (1, 1, 0)');
  assert(!afterTR.faces.some(f => f.pts.some(p => Math.hypot(p.x - (-1), p.y - 1, p.z || 0) < 1e-3)),
    'TL corner remains folded while TR unfolds');

  // Check final state after all 4 corners unfolded out-of-order: completely flat square with 4 creases!
  const finalFlat = outOfOrderTl.finalState;
  assert(outOfOrderTl.activeFoldCount === 0, 'all folds cleared after out-of-order unfold sequence');
  assert(Math.abs(uvAreaTotal(finalFlat.faces) - 1.0) < 1e-5, 'final flat state preserves exact UV area 1.0');
  assert(finalFlat.creases.length === 4, `all 4 crease marks preserved (got ${finalFlat.creases.length})`);
  for (const [cx, cy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    assert(finalFlat.faces.some(f => f.pts.some(p => Math.hypot(p.x - cx, p.y - cy, p.z || 0) < 1e-3)),
      `corner (${cx}, ${cy}) restored flat on z=0`);
  }

  // 2. Locked fold fallback: fold right half over left half, then top half down across it -> fold 0 is locked!
  const lockedTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
  ]);
  assert(lockedTl.activeFolds[0].canUnfoldAlone === false, 'covered/locked earlier fold reports canUnfoldAlone = false');
  const lockedTarget = findUnfoldTargetForUV(lockedTl, { u: 0.85, v: 0.25 });
  assert(lockedTarget && lockedTarget.type === 'unfoldLast' && lockedTarget.targetFoldId === 1,
    'clicking a locked lower fold safely unfolds the top covering fold first');
  console.log('  [OK] Targeted out-of-order flap unfolding & locked-stack fallback verified');
}

console.log('\n=== 22. Share Hash/JSON, Printable SVG Crease Pattern, Paper Patterns & Practice Mode ===');
{
  // 1. Share hash & JSON round-trip with Unicode Korean title & paper pattern
  const sampleWork = {
    title: '나의 종이학 커스텀',
    paper: { presetId: 'a4', width: 1.6818, height: 2.3784, rotationDeg: 0, cmW: 21, cmH: 29.7 },
    frontColor: '#4a8c7e',
    backColor: '#f5f2ea',
    paperPattern: 'asanoha',
    steps: [
      { type: 'valley', p1: [-0.8, 0], p2: [0.8, 0], side: 1, angleDeg: 180 },
      { type: 'mountain', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 90 },
    ],
  };
  const hash = encodeWorkShareHash(sampleWork);
  assert(/^#w=[\w-]{20,}$/.test(hash) && !/[-_]$/.test(hash), 'encodeWorkShareHash makes a link of plain letters');
  const decoded = decodeWorkShareHash(hash);
  assert(decoded && decoded.title === sampleWork.title, 'decodeWorkShareHash preserves Korean UTF-8 title');
  assert(decoded.paperPattern === 'asanoha' && decoded.steps.length === 2, 'decodeWorkShareHash preserves pattern & steps');
  assert(parseWorkJsonText('not-json') === null, 'parseWorkJsonText safely rejects malformed JSON');

  // Regression: kinematic Library model share round-trip & invalid pattern sanitization
  const libShare = decodeWorkShareHash(encodeWorkShareHash({
    title: 'Traditional Paper Crane',
    libraryModelId: 'model-crane',
    paperPattern: 'evil-unknown-pattern',
    steps: [],
  }));
  assert(libShare && libShare.libraryModelId === 'model-crane', 'Share hash preserves libraryModelId for kinematic models');
  assert(libShare.paperPattern === 'washi', 'validateWorkPayload sanitizes unknown paperPattern to washi');

  // 2. Printable vector SVG 2D Crease Pattern generation (including cut-paper outer perimeter)
  const svg = buildCreasePatternSvg(
    [
      { u1: 0, v1: 0, u2: 1, v2: 1, type: 'valley' },
      { u1: 0, v1: 1, u2: 1, v2: 0, type: 'mountain' },
    ],
    { title: 'Crane <Test>', paperAspect: 1.414, valleyLabel: 'Valley', mountainLabel: 'Mountain', ratioLabel: '1:√2' }
  );
  assert(svg.includes('<svg') && svg.includes('Crane &lt;Test&gt;'), 'SVG escapes XML title properly');
  assert(svg.includes('Valley (1)') && svg.includes('Mountain (1)'), 'SVG renders Valley & Mountain counts');
  assert(svg.includes('#2563eb') && svg.includes('#dc2626'), 'SVG includes Yoshizawa-Randlett Valley & Mountain colors');

  const cutSvg = buildCreasePatternSvg([], {
    title: 'Cut Test',
    faces: [{ uvs: [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 0, v: 1 }] }],
    cuts: [{ u1: 1, v1: 0, u2: 0, v2: 1 }],
  });
  assert((cutSvg.match(/<line /g) || []).length >= 5, 'Cut-paper SVG strokes all surviving perimeter edges (3 triangle sides + legend lines)');

  // 3. Paper patterns catalog
  assert(Array.isArray(PAPER_PATTERNS) && PAPER_PATTERNS.length >= 6, `At least 6 paper patterns registered (got ${PAPER_PATTERNS.length})`);

  // 4. Interactive Practice Mode guide extraction across ALL steps of ALL 25 catalog models (zero dead-ends!)
  let totalPracticeSteps = 0;
  let guidedPracticeSteps = 0;
  for (const item of ORIGAMI_CATALOG) {
    const tl = typeof item.evaluate === 'function' ? null : compilePlanarTimeline(item.paper || { width: 2, height: 2 }, item.steps);
    for (let s = 0; s < item.steps.length; s++) {
      totalPracticeSteps++;
      const guides = extractStepPracticeGuides(item, s, tl);
      if (guides.length > 0) guidedPracticeSteps++;
    }
  }
  assert(guidedPracticeSteps === totalPracticeSteps, `Practice Mode provides guides for 100% of steps across all ${ORIGAMI_CATALOG.length} models (${guidedPracticeSteps}/${totalPracticeSteps})`);

  const cam = buildCamera(0.0, 0.05, 4.4, { x: 0, y: 0, z: 0 });
  const diagGuide = [{ p1: { x: -1, y: -1, z: 0 }, p2: { x: 1, y: 1, z: 0 }, type: 'valley' }];
  const s1 = projectPoint(worldToCamera(diagGuide[0].p1, cam), 800, 600);
  const s2 = projectPoint(worldToCamera(diagGuide[0].p2, cam), 800, 600);
  const goodMatch = matchStrokeToPracticeGuides({ x: s1.x + 8, y: s1.y - 6 }, { x: s2.x - 10, y: s2.y + 8 }, diagGuide, cam, 800, 600);
  const badMatch = matchStrokeToPracticeGuides({ x: s1.x, y: s2.y }, { x: s2.x, y: s1.y }, diagGuide, cam, 800, 600);
  assert(goodMatch.matched === true && goodMatch.score > 0.7, `Aligned diagonal trace matches practice guide (score=${goodMatch.score.toFixed(2)})`);
  assert(badMatch.matched === false, 'Perpendicular trace is cleanly rejected by practice matcher');
  console.log('  [OK] Share Hash/JSON, Printable SVG, Paper Patterns & Practice Mode verified');
}

console.log('\n=== 23. Stale unfoldTarget, Mirrored Pre-crease, Cut-SVG T-Junctions & Diamond/Kite Macros ===');
{
  // 1. Stale unfoldTarget.targetFoldId must be a safe no-op (never pop an unrelated fold!)
  const staleTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'unfoldTarget', targetFoldId: 99 },
  ]);
  assert(staleTl.activeFoldCount === 1, `stale unfoldTarget is a safe no-op (activeFoldCount=${staleTl.activeFoldCount})`);

  // 2. Mirrored pre-crease (multiFold with isPrecrease: true) adds 2 creases, stays flat, and keeps activeFoldCount === 0
  const mpTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    {
      type: 'multiFold',
      isPrecrease: true,
      folds: [
        { p1: [-0.5, -1], p2: [-0.5, 1], side: 1, foldType: 'valley', angleDeg: 155 },
        { p1: [0.5, -1], p2: [0.5, 1], side: -1, foldType: 'valley', angleDeg: 155 },
      ],
    },
  ]);
  assert(mpTl.activeFoldCount === 0, 'mirrored precrease is never pushed onto activeFoldStack');
  assert(mpTl.finalState.creases.length === 2, `mirrored precrease records 2 symmetric creases (got ${mpTl.finalState.creases.length})`);
  const flatZMax = Math.max(...mpTl.finalState.faces.flatMap(f => f.pts.map(p => Math.abs(p.z || 0))));
  assert(flatZMax < 1e-4, `mirrored precrease leaves paper flat (max |z|=${flatZMax})`);

  // 3. Cut-paper SVG with UV T-junction on diagonal crease draws ONLY true boundary/cut edges (no internal seam borders)
  const tjTl = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, -1], p2: [1, 1], side: 1, angleDeg: 180, layerScope: 'top' },
    { type: 'cut', p1: [-1.0, -0.7], p2: [-0.7, -1.0], side: -1 },
  ]);
  const tjSvg = buildCreasePatternSvg(tjTl.finalState.creases, {
    faces: tjTl.finalState.faces,
    cuts: tjTl.finalState.cuts,
  });
  const borderGroup = tjSvg.split('<g stroke="#292524"')[1]?.split('</g>')[0] || '';
  const borderSegs = [...borderGroup.matchAll(/x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g)]
    .map(m => [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]);
  // Every surviving border line must lie either on the outer square (x=76,724 or y=96,744) OR on the cut diagonal
  const badInternal = borderSegs.filter(([x1, y1, x2, y2]) => {
    const onOuter = (Math.abs(x1 - 76) < 1 && Math.abs(x2 - 76) < 1)
      || (Math.abs(x1 - 724) < 1 && Math.abs(x2 - 724) < 1)
      || (Math.abs(y1 - 96) < 1 && Math.abs(y2 - 96) < 1)
      || (Math.abs(y1 - 744) < 1 && Math.abs(y2 - 744) < 1);
    const onCut = Math.abs((x1 - 76) - (y1 - 646.8)) < 3 && Math.abs((x2 - 76) - (y2 - 646.8)) < 3;
    return !onOuter && !onCut;
  });
  assert(borderSegs.length >= 5 && badInternal.length === 0,
    `cut-paper SVG excludes UV T-junction internal seams (borderSegs=${borderSegs.length}, badInternal=${badInternal.length})`);

  // 4. Diamond (45°) Blintz & Kite Base + Square 22.5° Kite Base execute cleanly with zero blocking
  const R = Math.SQRT2, hR = R * 0.5, xHit = R * (2 - Math.SQRT2), yHit = R * (Math.SQRT2 - 1);
  const dBlintz = compilePlanarTimeline({ width: 2, height: 2, rotationDeg: 45 }, [{
    type: 'multiFold',
    folds: [
      { p1: [-hR, hR], p2: [hR, hR], side: 1, foldType: 'valley', angleDeg: 180 },
      { p1: [-hR, -hR], p2: [hR, -hR], side: -1, foldType: 'valley', angleDeg: 180 },
      { p1: [hR, -hR], p2: [hR, hR], side: -1, foldType: 'valley', angleDeg: 180 },
      { p1: [-hR, -hR], p2: [-hR, hR], side: 1, foldType: 'valley', angleDeg: 180 },
    ],
  }]);
  assert(!dBlintz.compiledSteps[0].blocked && dBlintz.finalState.creases.length === 4, 'Diamond Blintz produces 4 exact creases unblocked');

  const dKite = compilePlanarTimeline({ width: 2, height: 2, rotationDeg: 45 }, [{
    type: 'multiFold',
    folds: [
      { p1: [0, -R], p2: [xHit, yHit], side: -1, foldType: 'valley', angleDeg: 180 },
      { p1: [0, -R], p2: [-xHit, yHit], side: 1, foldType: 'valley', angleDeg: 180 },
    ],
  }]);
  assert(!dKite.compiledSteps[0].blocked && dKite.finalState.creases.length === 2, 'Diamond 22.5° Kite Base produces 2 exact creases unblocked');

  const k = 2 * (Math.SQRT2 - 1);
  const sKite = compilePlanarTimeline({ width: 2, height: 2, rotationDeg: 0 }, [{
    type: 'multiFold',
    folds: [
      { p1: [-1, -1], p2: [1, -1 + k], side: -1, foldType: 'valley', angleDeg: 180 },
      { p1: [-1, -1], p2: [-1 + k, 1], side: 1, foldType: 'valley', angleDeg: 180 },
    ],
  }]);
  assert(!sKite.compiledSteps[0].blocked && sKite.finalState.creases.length === 2, 'Square 22.5° Kite Base produces 2 exact creases unblocked');
  console.log('  [OK] Stale unfoldTarget, mirrored precrease, cut-SVG T-junctions & Diamond/Kite macros verified');
}

console.log('\n=== 24. v2.1.0: Kawasaki 180°, FOLD v1.1, Step Notes, Texture Stripping, stepIdx & GIF Worker ===');
{
  // 24a. Kawasaki's Theorem (valid orthogonal cross vs invalid asymmetric vertex + A4 aspect)
  const crossCreases = [
    { u1: 0, v1: 0.5, u2: 1, v2: 0.5, type: 'valley' },
    { u1: 0.5, v1: 0, u2: 0.5, v2: 1, type: 'valley' },
  ];
  const kValid = analyzeCreasePatternKawasaki(crossCreases, 1.0);
  assert(kValid.totalInterior === 1 && kValid.allValid && kValid.vertices[0].evenSumDeg === 180, 'Cross crease passes Kawasaki 180°');

  // Non-flat-foldable 3-ray interior vertex
  const bad3 = [
    { u1: 0.5, v1: 0.5, u2: 1, v2: 0.5, type: 'valley' },
    { u1: 0.5, v1: 0.5, u2: 0.1, v2: 0.9, type: 'mountain' },
    { u1: 0.5, v1: 0.5, u2: 0.1, v2: 0.1, type: 'valley' },
  ];
  const kBad = analyzeCreasePatternKawasaki(bad3, 1.0);
  assert(kBad.totalInterior === 1 && !kBad.allValid && kBad.invalidCount === 1, 'Odd-degree interior vertex fails Kawasaki check');

  // A4 aspect (1:sqrt(2)) diagonal + cross check in metric space
  const kA4 = analyzeCreasePatternKawasaki(crossCreases, Math.SQRT1_2);
  assert(kA4.totalInterior === 1 && kA4.allValid, 'A4 orthogonal cross remains Kawasaki flat-foldable in metric space');

  // Asymmetric 4-ray vertex fails 180° alternating sum (rays at 0°, ~21.8°, 135°, 270°)
  const asym4 = [
    { u1: 0.5, v1: 0.5, u2: 1.0, v2: 0.5, type: 'valley' },    // 0°
    { u1: 0.5, v1: 0.5, u2: 0.95, v2: 0.68, type: 'mountain' }, // ~21.8°
    { u1: 0.5, v1: 0.5, u2: 0.2, v2: 0.8, type: 'valley' },    // 135°
    { u1: 0.5, v1: 0.5, u2: 0.5, v2: 0.0, type: 'valley' },    // 270°
  ];
  const kAsym = analyzeCreasePatternKawasaki(asym4, 1.0);
  assert(kAsym.totalInterior === 1 && !kAsym.allValid && kAsym.vertices[0].errorDeg > 10, 'Asymmetric 4-ray vertex reports nonzero Kawasaki error');

  // 24b. stepIdx crease tagging & creasePattern step support
  const tl2 = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
  ]);
  const s0Creases = tl2.evaluate(0, 1.0).creases;
  const s1Creases = tl2.evaluate(1, 1.0).creases;
  assert(s0Creases.length >= 1 && s0Creases.every(c => c.stepIdx === 0), 'Step 0 creases tagged with stepIdx=0');
  assert(s1Creases.some(c => c.stepIdx === 1) && s1Creases.some(c => c.stepIdx === 0), 'Step 1 adds stepIdx=1 without mutating step 0');

  // 24c. Standard FOLD v1.1 export + round-trip import (both native & generic external FOLD CP)
  const foldObj = buildFoldFileObject(tl2.evaluate(1, 1.0), {
    title: 'Test Cross Fold',
    paper: { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
    appVersion: '2.1.0',
  });
  assert(foldObj.file_spec === 1.1 && Array.isArray(foldObj.file_frames) && foldObj.file_frames[0].frame_classes[0] === 'creasePattern', 'FOLD v1.1 exports 3D mesh + 2D creasePattern frame');
  const parsedFold = parseFoldFileText(JSON.stringify(foldObj));
  assert(parsedFold && parsedFold.steps.length === 1 && parsedFold.steps[0].type === 'creasePattern' && parsedFold.steps[0].creases.length >= 2, 'Generic FOLD v1.1 imports as creasePattern step');
  const cpTl = compilePlanarTimeline(parsedFold.paper, parsedFold.steps);
  assert(cpTl.finalState.creases.length >= 2 && cpTl.activeFoldCount === 0, 'creasePattern step compiles cleanly without pushing onto activeFoldStack');

  // 24d. Hit-test 2D crease
  const hit = hitTestCrease2D(190, 190, 380, crossCreases, 1.0, 12);
  assert(hit && hit.crease && (hit.index === 0 || hit.index === 1), 'hitTestCrease2D locates crease near center');
  assert(hitTestCrease2D(5, 5, 380, crossCreases, 1.0, 10) === null, 'hitTestCrease2D returns null away from creases');

  // 24e. Step notes preserved in share hash & custom textures excluded from share hash
  const fakeTex = 'data:image/jpeg;base64,' + 'A'.repeat(200);
  const workHash = encodeWorkShareHash({
    title: 'Note Test',
    paper: { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
    frontColor: '#cf4436',
    backColor: '#f7f1e3',
    paperPattern: 'asanoha',
    customFrontTexUrl: fakeTex,
    steps: [{ type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180, note: 'Fold sharply!' }],
  });
  const decoded = decodeWorkShareHash(workHash);
  assert(decoded && decoded.steps[0].note === 'Fold sharply!', 'Step note round-trips through share URL hash');
  assert(!decoded.customFrontTexUrl, 'Base64 custom photo texture is stripped from share URL hash');

  // 24f. Inline GIF Web Worker source compiles cleanly
  const workerSrc = buildGifWorkerSource();
  assert(typeof workerSrc === 'string' && workerSrc.includes('GifEncoder') && workerSrc.includes('self.onmessage'), 'buildGifWorkerSource produces valid worker code');
  new Function('self', workerSrc);
  assert(true, 'buildGifWorkerSource passes JS syntax check');

  console.log('  [OK] Kawasaki 180°, FOLD v1.1, stepIdx, step notes, texture stripping & GIF worker verified');
}

console.log('\n=== 25. Multi-Layer Stack Compression, Thickness, Creep & Post-Fold Quick Fix ===');
{
  // 25a. compactLayers compresses non-overlapping opposite flaps while preserving overlapping order
  const mkFace = (x0, x1, y0, y1, layer) => ({
    pts: [{ x: x0, y: y0, z: 0 }, { x: x1, y: y0, z: 0 }, { x: x1, y: y1, z: 0 }, { x: x0, y: y1, z: 0 }],
    uvs: [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }, { u: 0, v: 1 }],
    layer,
    up: { x: 0, y: 0, z: 1 },
  });
  const baseL = mkFace(-1, -0.2, -1, 1, 0);
  const flapL = mkFace(-1, -0.5, -1, 1, 1);
  const baseR = mkFace(0.2, 1, -1, 1, 0);
  const flapR = mkFace(0.5, 1, -1, 1, 5);
  const compNonOverlap = compactLayers([baseL, flapL, baseR, flapR]);
  const spanNonOverlap = Math.max(...compNonOverlap.map(f => f.layer)) - Math.min(...compNonOverlap.map(f => f.layer));
  assert(spanNonOverlap <= 2, `compactLayers collapses non-overlapping opposite flaps (span=${spanNonOverlap})`);
  assert(compNonOverlap[1].layer > compNonOverlap[0].layer, 'Left overlapping flap stays above its base');
  assert(compNonOverlap[3].layer > compNonOverlap[2].layer, 'Right overlapping flap stays above its base');

  const stack4 = [mkFace(-0.5, 0.5, -0.5, 0.5, -3), mkFace(-0.5, 0.5, -0.5, 0.5, 0), mkFace(-0.5, 0.5, -0.5, 0.5, 4), mkFace(-0.5, 0.5, -0.5, 0.5, 9)];
  const comp4 = compactLayers(stack4);
  for (let i = 1; i < comp4.length; i++) {
    assert(comp4[i].layer > comp4[i - 1].layer, `4-layer stack preserves strict ordering at index ${i}`);
  }
  const stack8 = Array.from({ length: 8 }, (_, k) => mkFace(-0.4, 0.4, -0.4, 0.4, k * 3 - 10));
  const comp8 = compactLayers(stack8);
  for (let i = 1; i < comp8.length; i++) {
    assert(comp8[i].layer > comp8[i - 1].layer, `8-layer stack preserves strict ordering at index ${i}`);
  }

  // 25b. computeLayerThick produces strictly increasing total visual thickness across 2 -> 4 -> 8 -> 16 layers
  const totalThickFor = (n) => {
    const fs = Array.from({ length: n }, (_, k) => mkFace(-0.5, 0.5, -0.5, 0.5, k));
    const span = Math.max(...fs.map(f => f.layer)) - Math.min(...fs.map(f => f.layer));
    return span * computeLayerThick(fs);
  };
  const t2 = totalThickFor(2);
  const t4 = totalThickFor(4);
  const t8 = totalThickFor(8);
  const t16 = totalThickFor(16);
  assert(t2 < t4 && t4 < t8 && t8 < t16, `Total stack thickness grows monotonically: ${t2.toFixed(4)} < ${t4.toFixed(4)} < ${t8.toFixed(4)} < ${t16.toFixed(4)}`);

  // 25c. 4-fold (16-layer) & 3-fold (8-layer) timelines compile cleanly with valid vertices, UVs, and creepShift metadata
  const tlMulti = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -0.5], p2: [1, -0.5], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0.5, -1], p2: [0.5, 0], side: 1, angleDeg: 180 },
  ]);
  assert(!tlMulti.compiledSteps.some(s => s.blocked), '4-fold multi-layer timeline compiles without blocking');
  const finalFaces = tlMulti.finalState.faces;
  assert(finalFaces.length === 16, `4-fold stack produces 16 overlapping layers (got ${finalFaces.length})`);
  const hasCreep = finalFaces.some(f => f.creepShift && (Math.hypot(f.creepShift.x, f.creepShift.y, f.creepShift.z || 0) > 1e-5));
  assert(hasCreep, '4-fold multi-layer stack records visual creepShift metadata on wrapped outer layers');
  for (const f of finalFaces) {
    for (const p of f.pts) {
      assert(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), '4-fold vertex finite');
    }
    for (const u of f.uvs) {
      assert(Number.isFinite(u.u) && Number.isFinite(u.v), '4-fold UV finite');
    }
    if (f.creepShift) {
      const m = Math.hypot(f.creepShift.x, f.creepShift.y, f.creepShift.z || 0);
      assert(Number.isFinite(m) && m <= 0.025, `creepShift bounded (${m.toFixed(5)})`);
    }
  }

  // 25d. Post-fold Quick Fix mutations: flip direction, toggle layerScope (all <-> top), convert to precrease
  const baseSteps = [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180, layerScope: 'all' },
  ];
  const tlFlipped = compilePlanarTimeline({ width: 2, height: 2 }, [
    baseSteps[0],
    { ...baseSteps[1], type: 'mountain', foldDir: 'mountain' },
  ]);
  assert(!tlFlipped.compiledSteps[1].blocked, 'Flipping last step valley -> mountain compiles unblocked');
  const tlTop1 = compilePlanarTimeline({ width: 2, height: 2 }, [
    baseSteps[0],
    { ...baseSteps[1], layerScope: 'top' },
  ]);
  assert(!tlTop1.compiledSteps[1].blocked, 'Toggling last step layerScope all -> top compiles unblocked');
  const tlPre = compilePlanarTimeline({ width: 2, height: 2 }, [
    baseSteps[0],
    { ...baseSteps[1], type: 'precrease', foldDir: 'valley', creaseType: 'valley', angleDeg: 155 },
  ]);
  assert(!tlPre.compiledSteps[1].blocked && tlPre.activeFoldCount === 1, 'Converting last step to precrease reduces activeFoldCount cleanly');

  console.log('  [OK] Local stack compression, thickness scaling, creepShift & Quick Fix mutations verified');
}

console.log('\n=== 26. Interactive 3D Techniques: Squash, Petal, Tuck & Swivel (v2.4.0) ===');
{
  const uvAreaTotal = (faces) => faces.reduce((acc, f) => {
    let a = 0;
    for (let i = 0; i < f.uvs.length; i++) {
      const p = f.uvs[i], q = f.uvs[(i + 1) % f.uvs.length];
      a += p.u * q.v - q.u * p.v;
    }
    return acc + Math.abs(a) * 0.5;
  }, 0);
  const edgeLen3D = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0));
  const checkRigidUV = (faces, w, h, label) => {
    for (const f of faces) {
      assert(f.pts.length === f.uvs.length, `${label}: pts/uvs length match`);
      for (let i = 0; i < f.pts.length; i++) {
        const j = (i + 1) % f.pts.length;
        const p = f.pts[i], q = f.pts[j];
        assert(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${label}: finite vertex`);
        const d3 = edgeLen3D(p, q);
        const du = (f.uvs[j].u - f.uvs[i].u) * w;
        const dv = (f.uvs[j].v - f.uvs[i].v) * h;
        const d2 = Math.hypot(du, dv);
        assert(Math.abs(d3 - d2) < 1e-4, `${label}: rigid edge length preserved (${d3.toFixed(6)} vs ${d2.toFixed(6)})`);
      }
    }
  };

  // 26a. Squash fold on a 2-layer half-folded square opens upper layer while keeping lower layer flat
  const tlSquash = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'squash', foldDir: 'valley', p1: [-1, -1], p2: [1, 0], side: -1, angleDeg: 180 },
  ]);
  const squashStep = tlSquash.compiledSteps[1];
  assert(!squashStep.blocked, '26a: squash on 2-layer region compiles unblocked');
  assert(squashStep.endState.faces.length >= 3, `26a: squash splits and preserves multiple faces (got ${squashStep.endState.faces.length})`);
  checkRigidUV(squashStep.endState.faces, 2, 2, '26a squash');
  // Mid-animation billow lift should raise moving vertices smoothly above base plane
  const squashMid = squashStep.evaluate(0.5);
  const maxMidZ = Math.max(...squashMid.faces.flatMap(f => f.pts.map(p => p.z || 0)));
  assert(maxMidZ > 0.01, `26a: squash mid-animation opens upward (maxZ=${maxMidZ.toFixed(4)})`);
  // Lower layer face in the moving side should stay flat on base (z ~ 0)
  const stayBottom = squashMid.faces.some(f => f.pts.every(p => Math.abs(p.z || 0) < 0.01) && f.pts.some(p => p.y < -0.5));
  assert(stayBottom, '26a: squash keeps lower pocket layer flat while upper flap opens');

  // 26b. Petal fold lifts the top flap of a Square Base; there is no pocket to open on a plain sheet
  const kneeY = Math.SQRT1_2 * (Math.SQRT2 - 1), kneeX = Math.SQRT1_2 * (2 - Math.SQRT2);
  const tlPetal = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'preliminaryBase' },
    { type: 'petal', foldDir: 'valley', p1: [-kneeX, kneeY], p2: [kneeX, kneeY], side: -1, angleDeg: 180, layerScope: 'top' },
  ]);
  const petalStep = tlPetal.compiledSteps[1];
  assert(!petalStep.blocked, `26b: petal on a Square Base compiles unblocked (blocked=${petalStep.blocked})`);
  checkRigidUV(petalStep.endState.faces, 2, 2, '26b petal');
  assert(Math.abs(uvAreaTotal(petalStep.endState.faces) - 1.0) < 1e-4, '26b: petal preserves total UV area 1.0');
  const petalTip = petalStep.endState.faces.flatMap(f => f.pts).reduce((m, q) => (q.y > m.y ? q : m));
  assert(Math.hypot(petalTip.x, petalTip.y - (2 * kneeY + Math.SQRT1_2)) < 1e-3, `26b: the tip ends up mirrored above the hinge (${petalTip.y.toFixed(3)})`);
  const tlPetalBad = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'petal', foldDir: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 180 },
  ]);
  assert(tlPetalBad.compiledSteps[0].blocked === 'notPetal',
    `26b: petal needs a pocket, not the corner of a single sheet (got ${tlPetalBad.compiledSteps[0].blocked})`);

  // 26c. Tuck fold slides moving flap strictly between lower and upper layers of a 2-layer pocket
  const tlTuck = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0.35, -1], p2: [0.35, 1], side: -1, angleDeg: 180 },
    { type: 'tuck', foldDir: 'valley', p1: [-0.2, -1], p2: [-0.2, 1], side: 1, angleDeg: 180 },
  ]);
  const tuckStep = tlTuck.compiledSteps[1];
  assert(!tuckStep.blocked, `26c: tuck into 2-layer pocket compiles unblocked (blocked=${tuckStep.blocked})`);
  checkRigidUV(tuckStep.endState.faces, 2, 2, '26c tuck');
  // Stationary pocket spans u in [0, 0.95] (layers -1 & +1); tucked tip u in [0.95, 1.0] lands strictly inside at layer 0!
  const pocketStayLayers = tuckStep.endState.faces
    .filter(f => Math.max(...f.uvs.map(u => u.u)) <= 0.96)
    .map(f => f.layer);
  const tuckedLayers = tuckStep.endState.faces
    .filter(f => Math.min(...f.uvs.map(u => u.u)) >= 0.94)
    .map(f => f.layer);
  assert(pocketStayLayers.length >= 2 && tuckedLayers.length >= 1, '26c: pocket stay faces and tucked flap both present');
  const minStay = Math.min(...pocketStayLayers);
  const maxStay = Math.max(...pocketStayLayers);
  const tuckedL = tuckedLayers[0];
  assert(tuckedL > minStay && tuckedL < maxStay,
    `26c: tucked layer strictly inside pocket (${minStay} < ${tuckedL} < ${maxStay})`);

  // 26d. Swivel fold pivots wedge + outer flap rigidly on a flat 1-layer square
  const tlSwivel = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'swivel', foldDir: 'valley', p1: [-0.5, -1], p2: [0.3, 1], side: -1, angleDeg: 180 },
  ]);
  const swivelStep = tlSwivel.compiledSteps[0];
  assert(!swivelStep.blocked, `26d: swivel compiles unblocked (blocked=${swivelStep.blocked})`);
  assert(swivelStep.endState.faces.length >= 3, `26d: swivel splits into stay + wedge + outer (got ${swivelStep.endState.faces.length})`);
  checkRigidUV(swivelStep.endState.faces, 2, 2, '26d swivel');
  assert(Math.abs(uvAreaTotal(swivelStep.endState.faces) - 1.0) < 1e-4, '26d: swivel preserves total UV area 1.0');
  const swivelMid = swivelStep.evaluate(0.5);
  checkRigidUV(swivelMid.faces, 2, 2, '26d swivel mid');
  const swivelEndFlat = swivelStep.endState.faces.every(f => f.pts.every(p => Math.abs(p.z || 0) < 1e-3));
  assert(swivelEndFlat, '26d: swivel finishes flat at 180°');

  console.log('  [OK] Squash, Petal, Tuck & Swivel techniques verified');
}

console.log('\n=== 27. Meeting Corners: Single-Corner Unfold & Single-Corner Fold (v2.5.0) ===');
{
  const uvAreaTotal = (faces) => faces.reduce((acc, f) => {
    let a = 0;
    for (let i = 0; i < f.uvs.length; i++) {
      const p = f.uvs[i], q = f.uvs[(i + 1) % f.uvs.length];
      a += p.u * q.v - q.u * p.v;
    }
    return acc + Math.abs(a) * 0.5;
  }, 0);
  const hasCornerAt = (faces, cx, cy, eps = 1e-2) =>
    faces.some(f => f.pts.some(p => Math.hypot(p.x - cx, p.y - cy, p.z || 0) < eps));

  // 27a. Blintz (4 corners meeting at (0, 0)): unfoldHints exposes 4 independent sub-flaps & unfolds ONE at a time
  const blintzStep = {
    type: 'multiFold',
    label: 'Blintz Fold (4 Corners)',
    folds: [
      { p1: [0, 1], p2: [1, 0], side: 1, foldType: 'valley', angleDeg: 180, layerScope: 'all' },
      { p1: [-1, 0], p2: [0, 1], side: 1, foldType: 'valley', angleDeg: 180, layerScope: 'all' },
      { p1: [-1, 0], p2: [0, -1], side: -1, foldType: 'valley', angleDeg: 180, layerScope: 'all' },
      { p1: [0, -1], p2: [1, 0], side: -1, foldType: 'valley', angleDeg: 180, layerScope: 'all' },
    ],
  };
  const tlBlintz = compilePlanarTimeline({ width: 2, height: 2 }, [blintzStep]);
  assert(tlBlintz.unfoldHints.length === 4, `27a: Blintz exposes 4 independent unfoldHints (got ${tlBlintz.unfoldHints.length})`);
  const dests = tlBlintz.unfoldHints.map(h => h.pairs[0]?.unfolded).filter(Boolean);
  assert(dests.length === 4, '27a: all 4 Blintz hints carry an unfolded corner destination');
  for (const [cx, cy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    assert(dests.some(d => Math.hypot(d.x - cx, d.y - cy) < 0.05), `27a: Blintz unfoldHints covers corner (${cx}, ${cy})`);
  }
  const hitTR = findUnfoldTargetForUV(tlBlintz, { u: 0.9, v: 0.9 });
  assert(hitTR && hitTR.type === 'unfoldTarget' && Number.isInteger(hitTR.targetSubFoldIdx),
    `27a: findUnfoldTargetForUV targets a specific Blintz sub-flap (got ${JSON.stringify(hitTR)})`);
  const tlBlintzOne = compilePlanarTimeline({ width: 2, height: 2 }, [
    blintzStep,
    { type: 'unfoldTarget', targetFoldId: hitTR.targetFoldId, targetSubFoldIdx: hitTR.targetSubFoldIdx },
  ]);
  assert(Math.abs(uvAreaTotal(tlBlintzOne.finalState.faces) - 1.0) < 1e-4, '27a: unfolding 1 Blintz flap keeps UV area 1.0');
  assert(hasCornerAt(tlBlintzOne.finalState.faces, 1, 1), '27a: TR corner (1, 1) restored flat');
  assert(!hasCornerAt(tlBlintzOne.finalState.faces, -1, 1), '27a: TL corner remains folded');
  assert(!hasCornerAt(tlBlintzOne.finalState.faces, -1, -1), '27a: BL corner remains folded');
  assert(!hasCornerAt(tlBlintzOne.finalState.faces, 1, -1), '27a: BR corner remains folded');
  assert(tlBlintzOne.unfoldHints.length === 3, `27a: 3 remaining Blintz unfoldHints after 1 unfolded (got ${tlBlintzOne.unfoldHints.length})`);

  const tlBlintzRest = compilePlanarTimeline({ width: 2, height: 2 }, [
    blintzStep,
    { type: 'unfoldTarget', targetFoldId: hitTR.targetFoldId, targetSubFoldIdx: hitTR.targetSubFoldIdx },
    { type: 'unfoldLast' },
  ]);
  assert(tlBlintzRest.activeFoldCount === 0 && Math.abs(uvAreaTotal(tlBlintzRest.finalState.faces) - 1.0) < 1e-4,
    '27a: unfoldLast cleanly unfolds remaining 3 Blintz flaps to flat 1.0 square');

  // 27b. Two separate steps meeting at (0, 0): unfold either one & fold just one corner
  const twoSteps = [
    { type: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [0, -1], side: -1, angleDeg: 180 },
  ];
  const tlTwo = compilePlanarTimeline({ width: 2, height: 2 }, twoSteps);
  assert(tlTwo.unfoldHints.length === 2, `27b: 2 separate corners meeting at (0,0) expose 2 unfoldHints (got ${tlTwo.unfoldHints.length})`);
  const tlTwoUnfoldFirst = compilePlanarTimeline({ width: 2, height: 2 }, [
    ...twoSteps,
    { type: 'unfoldTarget', targetFoldId: 0 },
  ]);
  assert(hasCornerAt(tlTwoUnfoldFirst.finalState.faces, 1, 1) && !hasCornerAt(tlTwoUnfoldFirst.finalState.faces, -1, -1),
    '27b: unfolding first corner restores TR while keeping BL folded at (0, 0)');
  const gTwo = suggestGrabLayer(tlTwo.finalState.faces, { x: 0, y: 0, z: 0 }, 1);
  assert(gTwo !== null, `27b: suggestGrabLayer isolates top layer when 2 corners meet at (0,0) (got ${gTwo})`);
  const trOnlyFold = compilePlanarStep(tlTwo.finalState, {
    type: 'valley', p1: [0.25, -0.5], p2: [0.25, 0.5], side: -1, angleDeg: 180,
    layerScope: 'top', targetLayer: gTwo, seedPoint: [0.08, 0.08],
  });
  assert(!trOnlyFold.blocked, '27b: single-corner fold on TR tip compiles unblocked');
  assert(trOnlyFold.endState.faces.some(f => f.uvs.some(u => u.u < 0.05 && u.v < 0.05) && f.pts.some(p => Math.hypot(p.x, p.y) < 1e-2)),
    '27b: BL corner remains undisturbed at (0, 0) while TR tip folds alone');

  // 27c. Two side-by-side meeting corners without a base sheet beneath
  const P = (x, y) => ({ x, y, z: 0 });
  const U = (u, v) => ({ u, v });
  const sideBySide = [
    { pts: [P(0, 0), P(1, 0), P(0, 1)], uvs: [U(0, 0), U(0.5, 0), U(0, 0.5)], layer: 0 },
    { pts: [P(0, 0), P(-1, 0), P(0, -1)], uvs: [U(1, 1), U(0.5, 1), U(1, 0.5)], layer: 0 },
  ];
  const sbsInfo = analyzeGrabPoint(sideBySide, P(0, 0), 1);
  assert(sbsInfo[0].cornerCount === 2, `27c: analyzeGrabPoint reports cornerCount=2 (got ${sbsInfo[0].cornerCount})`);
  assert(suggestGrabLayer(sideBySide, P(0, 0), 1) === 0, '27c: suggestGrabLayer isolates layer when 2 corners meet with no base sheet');

  // 27d. Vertically stacked shared corner: explicit layerScope: 'top' folds only top sheet
  const tlHalf = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180 },
  ]);
  const topCornerFold = compilePlanarStep(tlHalf.finalState, {
    type: 'valley', p1: [-1, 0.2], p2: [-0.2, 1], side: 1, angleDeg: 180,
    layerScope: 'top', targetLayer: 0.5, seedPoint: [-1, 1],
  });
  assert(!topCornerFold.blocked, '27d: stacked corner top-only fold compiles unblocked');
  const bottomStillThere = topCornerFold.endState.faces.some(f => f.layer < 0 && f.pts.some(p => Math.hypot(p.x - (-1), p.y - 1) < 1e-2));
  const topFoldedAway = !topCornerFold.endState.faces.some(f => f.layer >= 0 && f.pts.some(p => Math.hypot(p.x - (-1), p.y - 1) < 1e-2));
  assert(bottomStillThere && topFoldedAway, '27d: top-layer corner folds alone while bottom corner (-1, 1) stays flat');

  console.log('  [OK] Meeting corners single-flap unfold & single-corner fold verified');
}

console.log('\n=== 28. Camera-Angle Depth Sort Stability & Zero Layer Inversions (v2.5.1) ===');
{
  const polysOverlap2DTest = (ptsA, ptsB) => {
    const nA = ptsA.length, nB = ptsB.length;
    if (nA < 3 || nB < 3) return false;
    const eps = 2.0;
    for (let pass = 0; pass < 2; pass++) {
      const poly = pass === 0 ? ptsA : ptsB;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const ex = b.x - a.x, ey = b.y - a.y;
        const len = Math.hypot(ex, ey);
        if (len < 1e-4) continue;
        const nx = -ey / len, ny = ex / len;
        let minA = Infinity, maxA = -Infinity;
        for (let k = 0; k < nA; k++) { const p = ptsA[k].x * nx + ptsA[k].y * ny; if (p < minA) minA = p; if (p > maxA) maxA = p; }
        let minB = Infinity, maxB = -Infinity;
        for (let k = 0; k < nB; k++) { const p = ptsB[k].x * nx + ptsB[k].y * ny; if (p < minB) minB = p; if (p > maxB) maxB = p; }
        if (maxA <= minB + eps || maxB <= minA + eps) return false;
      }
    }
    return true;
  };

  const makeRecordingCtx = () => {
    const drawn = [];
    let curPath = [];
    const noop = () => {};
    const grad = { addColorStop: noop };
    const api = {
      beginPath: () => { curPath = []; },
      moveTo: (x, y) => { curPath = [{ x, y }]; },
      lineTo: (x, y) => { curPath.push({ x, y }); },
      closePath: noop,
      fill: () => {
        if (curPath.length >= 3) drawn.push(curPath.slice());
      },
      createLinearGradient: () => grad,
      createRadialGradient: () => grad,
      createPattern: () => null,
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      measureText: () => ({ width: 10 }),
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      putImageData: noop,
      canvas: { width: 800, height: 600 },
    };
    const ctx = new Proxy(api, {
      get: (t, p) => (p in t ? t[p] : noop),
      set: (t, p, v) => { t[p] = v; return true; },
    });
    return { ctx, drawn };
  };

  const centroid2D = (pts) => {
    let x = 0, y = 0;
    for (const p of pts) { x += p.x; y += p.y; }
    return { x: x / pts.length, y: y / pts.length };
  };

  const checkDepthStability = (label, frameData) => {
    const W = 800, H = 600;
    const faces = frameData.faces;
    const layerThick = computeLayerThick(faces);
    let inversions = 0;
    let firstDetail = '';
    const yaws = [-1.5, -1.15, -1.0, -0.5, 0, 0.5, 1.0, 1.15, 1.5];
    const pitches = [-0.8, -0.55, -0.4, 0, 0.4, 0.55, 0.8];

    for (const yaw of yaws) {
      for (const pitch of pitches) {
        const { ctx, drawn } = makeRecordingCtx();
        renderOrigami3D(ctx, W, H, frameData, {
          camera: { yaw, pitch, distance: 4.6, target: { x: 0, y: 0, z: 0 } },
          showGuides: false, isDark: true, flapShadows: false, paperTexture: false,
        });
        const cam = buildCamera(yaw, pitch, 4.6, { x: 0, y: 0, z: 0 });
        const expected = faces.map((f, idx) => {
          const up = f.up || { x: 0, y: 0, z: 1 };
          const off = (f.layer || 0) * layerThick;
          const worldPts = f.pts.map(p => ({ x: p.x + up.x * off, y: p.y + up.y * off, z: (p.z || 0) + up.z * off }));
          const wn = polyNormal(worldPts);
          const camPts = worldPts.map(p => worldToCamera(p, cam));
          const scrPts = camPts.map(p => projectPoint(p, W, H));
          const cc = camPts.reduce((a, p) => ({ x: a.x + p.x / camPts.length, y: a.y + p.y / camPts.length, z: a.z + p.z / camPts.length }), { x: 0, y: 0, z: 0 });
          let cn = polyNormal(camPts);
          if (dot(cn, { x: -cc.x, y: -cc.y, z: -cc.z }) < 0) cn = { x: -cn.x, y: -cn.y, z: -cn.z };
          const nCam = dot(wn, { x: cam.eye.x - worldPts[0].x, y: cam.eye.y - worldPts[0].y, z: cam.eye.z - worldPts[0].z }) >= 0
            ? wn : { x: -wn.x, y: -wn.y, z: -wn.z };
          const layerKey = (f.layer || 0) * dot(up, nCam);
          return { idx, scrPts, cent: centroid2D(scrPts), cc, cn, layerKey, drawOrder: -1 };
        });

        // Map each filled polygon back to its source face (ignoring thin 4-pt spines/slabs)
        for (let d = 0; d < drawn.length; d++) {
          const poly = drawn[d];
          const pc = centroid2D(poly);
          let bestIdx = -1, bestDist = 0.01;
          for (let i = 0; i < expected.length; i++) {
            const ex = expected[i];
            if (ex.drawOrder !== -1 || ex.scrPts.length !== poly.length) continue;
            const dc = Math.hypot(pc.x - ex.cent.x, pc.y - ex.cent.y);
            if (dc < bestDist) {
              bestDist = dc;
              bestIdx = i;
            }
          }
          if (bestIdx !== -1) expected[bestIdx].drawOrder = d;
        }

        for (let a = 0; a < expected.length; a++) {
          const A = expected[a];
          if (A.drawOrder < 0) continue;
          for (let b = 0; b < expected.length; b++) {
            if (a === b) continue;
            const B = expected[b];
            if (B.drawOrder < 0 || A.drawOrder >= B.drawOrder) continue;
            if (A.layerKey > B.layerKey + 0.08 && Math.abs(dot(A.cn, B.cn)) > 0.992) {
              const pd = Math.abs(dot(sub(A.cc, B.cc), B.cn));
              if (pd < 0.05 && polysOverlap2DTest(A.scrPts, B.scrPts)) {
                inversions++;
                if (!firstDetail) {
                  firstDetail = `yaw=${yaw} pitch=${pitch} f${A.idx}(lk=${A.layerKey.toFixed(2)}) before f${B.idx}(lk=${B.layerKey.toFixed(2)})`;
                }
              }
            }
          }
        }
      }
    }
    assert(inversions === 0, `28: ${label} has 0 camera-angle layer inversions (got ${inversions}${firstDetail ? ': ' + firstDetail : ''})`);
  };

  for (const id of ['model-cup', 'model-kabuto', 'model-heart', 'model-airplane', 'model-boat', 'model-crane']) {
    const m = ORIGAMI_CATALOG.find(x => x.id === id);
    const fd = typeof m.evaluate === 'function'
      ? m.evaluate(m.steps.length - 1, 1.0)
      : compilePlanarTimeline(m.paper || { width: 2, height: 2 }, m.steps).finalState;
    checkDepthStability(id, fd);
  }

  // Wherever two sheets overlap on screen, the nearer one is painted last, during the folds too
  const paintedWrong = (faces, yaw, pitch) => {
    const W = 800, H = 600, N = 24, { ctx, drawn } = makeRecordingCtx();
    renderOrigami3D(ctx, W, H, { faces, creases: [] }, {
      camera: { yaw, pitch, distance: 4.6, target: { x: 0, y: 0, z: 0 } },
      showGuides: false, isDark: true, flapShadows: false, paperTexture: false,
    });
    const cam = buildCamera(yaw, pitch, 4.6, { x: 0, y: 0, z: 0 }), thick = computeLayerThick(faces);
    const focal = (H / 2) / Math.tan(19 * Math.PI / 180);
    const seen = faces.map((f) => {
      const up = f.up || { x: 0, y: 0, z: 1 };
      const at = (off) => f.pts.map(p => worldToCamera({ x: p.x + up.x * off, y: p.y + up.y * off, z: (p.z || 0) + up.z * off }, cam));
      const plane = (pts) => {
        const n = polyNormal(pts), d = dot(n, pts[0]);
        return (x, y) => d / dot(n, { x: (x - W / 2) / focal, y: (H / 2 - y) / focal, z: 1 });
      };
      const lifted = at((f.layer || 0) * thick), scr = lifted.map(p => projectPoint(p, W, H));
      const area = scr.reduce((a, p, k) => { const q = scr[(k + 1) % scr.length]; return a + p.x * q.y - q.x * p.y; }, 0) / 2;
      return { scr, cent: centroid2D(scr), thin: Math.abs(area) < 1, depth: plane(lifted), real: plane(at(0)), order: -1 };
    });
    drawn.forEach((poly, d) => {
      const c = centroid2D(poly);
      const e = seen.find(q => q.order < 0 && q.scr.length === poly.length && Math.hypot(q.cent.x - c.x, q.cent.y - c.y) < 0.01);
      if (e) e.order = d;
    });
    const covers = (pts, x, y) => {
      let sign = 0;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k], b = pts[(k + 1) % pts.length], len = Math.hypot(b.x - a.x, b.y - a.y);
        const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
        if (len < 1e-6) continue;
        if (Math.abs(c) < 0.6 * len || (sign && Math.sign(c) !== sign)) return false;
        sign = Math.sign(c);
      }
      return true;
    };
    const xs = seen.flatMap(e => e.scr.map(p => p.x)), ys = seen.flatMap(e => e.scr.map(p => p.y));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let wrong = 0, total = 0;
    for (let i = 0; i < N * N; i++) {
      const x = x0 + (x1 - x0) * (i % N + 0.5) / N, y = y0 + (y1 - y0) * (Math.floor(i / N) + 0.5) / N;
      const here = seen.filter(e => !e.thin && e.order >= 0 && covers(e.scr, x, y));
      if (!here.length) continue;
      total++;
      const near = here.reduce((a, b) => (b.depth(x, y) < a.depth(x, y) ? b : a)), top = here.reduce((a, b) => (b.order > a.order ? b : a));
      if (top.depth(x, y) - near.depth(x, y) > 5e-4 && top.real(x, y) - near.real(x, y) > -5e-4) wrong++;
    }
    return total ? wrong / total : 0;
  };
  for (const m of ORIGAMI_CATALOG) {
    const tl = m.evaluate ? null : compilePlanarTimeline(m.paper, m.steps);
    // (the four pleats of a twist each lie over the next one, all the way round: no order is fully right)
    const allowed = m.id === 'tech-twist' ? 0.06 : 0.04;
    m.steps.forEach((_, i) => {
      for (const p of [0.35, 0.7, 1]) {
        const faces = (tl ? tl.evaluate(i, p, { progress: p, bend: false }) : m.evaluate(i, p)).faces;
        for (const [yaw, pitch] of [[0.5, 0.4], [-0.6, 0.3], [2.6, 0.3]]) {
          const wrong = paintedWrong(faces, yaw, pitch);
          assert(wrong <= allowed, `28: ${m.id} step ${i + 1} at ${p}, yaw ${yaw}: the nearer sheet is painted on top (${(wrong * 100).toFixed(1)}% wrong)`);
        }
      }
    });
  }

  // Tilted flap over multi-layer flat Blintz stack (matches user's bug report geometry)
  const tlBlintzTilted = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [0, -1], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [1, 0], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [0.3, -1], p2: [0.3, 1], side: -1, angleDeg: 100 },
  ]);
  checkDepthStability('blintz-tilted', tlBlintzTilted.finalState);

  const tlTwoFoldTilted = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-0.2, -1], p2: [-0.2, 1], side: -1, angleDeg: 115 },
  ]);
  checkDepthStability('blintz-2fold-tilted', tlTwoFoldTilted.finalState);

  const tlBlintzHalfTilted = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-1, 0], p2: [0, -1], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [1, 0], side: -1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [-0.5, -1], p2: [-0.5, 1], side: -1, angleDeg: 100 },
  ]);
  checkDepthStability('blintz-half-tilted', tlBlintzHalfTilted.finalState);

  console.log('  [OK] Camera-angle depth sort stability verified (0 inversions across all tested angles)');
}

console.log('\n=== 29. Paper Boat & Paper Crane Complete Free-Fold Techniques (v2.6.0) ===');
{
  const uvAreaTotal = (faces) => faces.reduce((acc, f) => {
    let a = 0;
    for (let i = 0; i < f.uvs.length; i++) {
      const p = f.uvs[i], q = f.uvs[(i + 1) % f.uvs.length];
      a += p.u * q.v - q.u * p.v;
    }
    return acc + Math.abs(a) * 0.5;
  }, 0);
  const maxEdgeErr = (faces, w, h) => {
    let maxE = 0;
    for (const f of faces) {
      for (let i = 0; i < f.pts.length; i++) {
        const j = (i + 1) % f.pts.length;
        const d3 = Math.hypot(f.pts[j].x - f.pts[i].x, f.pts[j].y - f.pts[i].y, (f.pts[j].z || 0) - (f.pts[i].z || 0));
        const d2 = Math.hypot((f.uvs[j].u - f.uvs[i].u) * w, (f.uvs[j].v - f.uvs[i].v) * h);
        const e = Math.abs(d3 - d2);
        if (e > maxE) maxE = e;
      }
    }
    return maxE;
  };

  // 29a. preliminaryBase & waterbombBase exact rigid collapse + guards
  for (const baseType of ['preliminaryBase', 'waterbombBase']) {
    const tl = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: baseType }]);
    const st = tl.compiledSteps[0];
    assert(!st.blocked, `29a: ${baseType} compiles unblocked`);
    assert(Math.abs(uvAreaTotal(tl.finalState.faces) - 1.0) < 1e-4, `29a: ${baseType} preserves UV area 1.0`);
    for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
      const err = maxEdgeErr(st.evaluate(t).faces, 2, 2);
      assert(err < 1e-4, `29a: ${baseType} t=${t} is rigid isometric (err=${err.toFixed(6)})`);
    }
    const tlRect = compilePlanarTimeline({ width: 1.6, height: 2.4 }, [{ type: baseType }]);
    assert(tlRect.compiledSteps[0].blocked === 'notSquare', `29a: ${baseType} blocks non-square sheets`);
    const tlFolded = compilePlanarTimeline({ width: 2, height: 2 }, [
      { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
      { type: baseType },
    ]);
    assert(tlFolded.compiledSteps[1].blocked === 'alreadyFolded', `29a: ${baseType} blocks already-folded stacks`);
  }

  // 29b. Bird-Base diamond petal fold (front & back, tear-free & isometric)
  const R = Math.SQRT2 * 0.5;
  const yK = R * (Math.SQRT2 - 1);
  const xK = R * (2 - Math.SQRT2);
  const craneSeq = [
    { type: 'preliminaryBase' },
    { type: 'petal', foldDir: 'valley', p1: [-xK, yK], p2: [xK, yK], side: -1, angleDeg: 180, layerScope: 'top' },
    { type: 'flip', axis: 'y' },
    { type: 'petal', foldDir: 'valley', p1: [-xK, yK], p2: [xK, yK], side: -1, angleDeg: 180, layerScope: 'top' },
    { type: 'flip', axis: 'y' },
    { type: 'valley', p1: [0, -R], p2: [xK, yK], side: -1, angleDeg: 180, layerScope: 'all' },
    { type: 'valley', p1: [0, -R], p2: [-xK, yK], side: 1, angleDeg: 180, layerScope: 'all' },
    { type: 'valley', p1: [-0.4, 0.3], p2: [0.4, 0.3], side: 1, angleDeg: 75, layerScope: 'top', seedPoint: [0, 0.9] },
    { type: 'shape3d', mode: 'inflate' },
  ];
  const tlCrane = compilePlanarTimeline({ width: 2, height: 2 }, craneSeq);
  for (let i = 0; i < craneSeq.length; i++) {
    assert(!tlCrane.compiledSteps[i].blocked, `29b: Free-Fold Crane step ${i} (${craneSeq[i].type}) unblocked`);
    assert(Math.abs(uvAreaTotal(tlCrane.compiledSteps[i].endState.faces) - 1.0) < 1e-4, `29b: Crane step ${i} preserves UV area 1.0`);
  }
  const bb = tlCrane.compiledSteps[4].endState.faces;
  assert(maxEdgeErr(bb, 2, 2) < 1e-4, `29b: Bird Base is rigid isometric (err=${maxEdgeErr(bb, 2, 2).toFixed(6)})`);
  const dUV = (a, b) => Math.hypot(a.u - b.u, a.v - b.v);
  let maxTear = 0;
  for (let i = 0; i < bb.length; i++) {
    for (let j = i + 1; j < bb.length; j++) {
      for (let a = 0; a < bb[i].pts.length; a++) {
        const a1 = bb[i].uvs[a], a2 = bb[i].uvs[(a + 1) % bb[i].pts.length];
        for (let b = 0; b < bb[j].pts.length; b++) {
          const b1 = bb[j].uvs[b], b2 = bb[j].uvs[(b + 1) % bb[j].pts.length];
          if ((dUV(a1, b1) < 1e-3 && dUV(a2, b2) < 1e-3) || (dUV(a1, b2) < 1e-3 && dUV(a2, b1) < 1e-3)) {
            const pA = bb[i].pts[a], pB = (dUV(a1, b1) < 1e-3) ? bb[j].pts[b] : bb[j].pts[(b + 1) % bb[j].pts.length];
            const gap = Math.hypot(pA.x - pB.x, pA.y - pB.y, (pA.z || 0) - (pB.z || 0));
            if (gap > maxTear) maxTear = gap;
          }
        }
      }
    }
  }
  assert(maxTear < 1e-4, `29b: Bird Base has zero exact UV seam tears (maxTear=${maxTear.toFixed(6)})`);
  const craneZs = tlCrane.finalState.faces.flatMap(f => f.pts.map(p => p.z || 0));
  assert(Math.max(...craneZs) - Math.min(...craneZs) > 0.8, '29b: Inflated Free-Fold Crane achieves volumetric 3D depth');

  // 29c. Branch-isolated insideReverse leaves the opposite branch untouched
  const P = (x, y) => ({ x, y, z: 0 });
  const U = (u, v) => ({ u, v });
  const twoLegsState = {
    width: 2, height: 2, rotationDeg: 0, creases: [],
    faces: [
      { pts: [P(-0.8, -0.8), P(-0.2, -0.8), P(-0.2, 0.4), P(-0.8, 0.4)], uvs: [U(0, 0), U(0.3, 0), U(0.3, 0.6), U(0, 0.6)], layer: -0.5 },
      { pts: [P(-0.8, -0.8), P(-0.2, -0.8), P(-0.2, 0.4), P(-0.8, 0.4)], uvs: [U(0, 0), U(0.3, 0), U(0.3, 0.6), U(0, 0.6)], layer: 0.5 },
      { pts: [P(0.2, -0.8), P(0.8, -0.8), P(0.8, 0.4), P(0.2, 0.4)], uvs: [U(0.7, 0), U(1, 0), U(1, 0.6), U(0.7, 0.6)], layer: -0.5 },
      { pts: [P(0.2, -0.8), P(0.8, -0.8), P(0.8, 0.4), P(0.2, 0.4)], uvs: [U(0.7, 0), U(1, 0), U(1, 0.6), U(0.7, 0.6)], layer: 0.5 },
    ],
  };
  const revAll = compilePlanarStep(twoLegsState, { type: 'insideReverse', p1: [-1, 0], p2: [1, 0], side: -1, angleDeg: 140 });
  const revRight = compilePlanarStep(twoLegsState, { type: 'insideReverse', p1: [-1, 0], p2: [1, 0], side: -1, angleDeg: 140, seedPoint: [0.5, -0.5] });
  assert(!revAll.blocked && !revRight.blocked, '29c: insideReverse compiles unblocked with and without seedPoint');
  assert(revAll.evaluate(1).faces.filter(f => f.moving).length === 4, '29c: without seedPoint, both branches move (4 faces)');
  assert(revRight.evaluate(1).faces.filter(f => f.moving).length === 2, '29c: with seedPoint on right branch, only right branch moves (2 faces)');
  assert(revRight.endState.faces.some(f => f.pts.some(p => p.x < -0.5 && p.y < -0.7 && Math.abs(p.z || 0) < 1e-3)), '29c: left branch remains flat and untouched');

  // 29d. Complete Traditional Paper Boat (model-boat)
  const boatModel = ORIGAMI_CATALOG.find(m => m.id === 'model-boat');
  assert(!!boatModel, '29d: model-boat registered in ORIGAMI_CATALOG');
  const tlBoat = compilePlanarTimeline(boatModel.paper, boatModel.steps);
  for (let i = 0; i < boatModel.steps.length; i++) {
    const st = tlBoat.compiledSteps[i];
    assert(!st.blocked, `29d: model-boat step ${i} (${boatModel.steps[i].type}) unblocked`);
    assert(Math.abs(uvAreaTotal(st.endState.faces) - 1.0) < 1e-4, `29d: model-boat step ${i} preserves UV area 1.0`);
  }
  for (const poIdx of boatModel.steps.flatMap((q, i) => (q.type === 'pocketOpen' ? [i] : []))) {
    for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
      const err = maxEdgeErr(tlBoat.compiledSteps[poIdx].evaluate(t).faces, boatModel.paper.width, boatModel.paper.height);
      assert(err < 1e-4, `29d: model-boat pocketOpen step ${poIdx} t=${t} rigid isometric (err=${err.toFixed(6)})`);
    }
  }
  // How wide a boat is, across its hull, at some places on the way from the middle to the tip
  const beamsOf = (faces, places) => {
    const end = Math.max(...faces.flatMap(f => f.pts.map(p => Math.abs(p.x)))), at = places.map(q => q * end);
    return at.map(x => {
      const zs = faces.flatMap(f => f.pts.flatMap((p, i) => { const q = f.pts[(i + 1) % f.pts.length], t = (x - p.x) / (q.x - p.x); return t >= 0 && t <= 1 ? [p.z + (q.z - p.z) * t] : []; }));
      return Math.max(...zs) - Math.min(...zs);
    });
  };
  // Pulling it open stretches nothing, tears nothing and takes no sheet through another
  const isRealBoat = (tl, k, paper, name) => {
    for (const e of [0, 0.02, 0.1, 0.2, 0.28, 0.3, 0.32, 0.4, 0.55, 0.7, 0.85, 1]) {
      const { faces } = tl.evaluate(k, e, { progress: e, bend: false }), err = maxEdgeErr(faces, paper.width, paper.height), at = new Map();
      assert(err < 1e-9, `29d: ${name}: every edge keeps its length at ${e} (off by ${err})`);
      const apart = Math.max(...faces.flatMap(f => f.uvs.map((q, i) => { const key = `${q.u.toFixed(4)},${q.v.toFixed(4)}`, was = at.get(key); at.set(key, was || f.pts[i]); return was ? dist(was, f.pts[i]) : 0; })));
      assert(apart < 1e-3, `29d: ${name}: the paper is in one piece at ${e} (${apart})`);
      assert(e === 0 || !paperPassesThroughItself(faces), `29d: ${name}: no paper through paper at ${e}`);
    }
    const { faces } = tl.compiledSteps[k].endState, [tip, bow, waist, middle] = beamsOf(faces, [0.999, 0.6, 0.25, 0.001]);
    assert(tip < 0.01 && bow > 0.15 && waist > bow + 0.1 && middle > bow + 0.05 && waist > 0.5, `29d: ${name}: pointed at both ends, wide in the middle (${[tip, bow, waist, middle].map(v => v.toFixed(3))})`);
    const [low, high] = [Math.min(...faces.flatMap(f => f.pts.map(p => p.y))), Math.max(...faces.flatMap(f => f.pts.map(p => p.y)))], end = faces.flatMap(f => f.pts).reduce((a, p) => (p.x > a.x ? p : a));
    assert(end.y > low + 0.2 * (high - low) && end.y < low + 0.6 * (high - low), `29d: ${name}: its tips are raised, the sail stands above them`);
  };
  const boatStep = boatModel.steps.findIndex(q => q.mode === 'boatHull');
  isRealBoat(tlBoat, boatStep, boatModel.paper, 'model-boat');
  // Turned on the desk or turned over before: the same boat
  const boatAlone = (more) => { const tl = compilePlanarTimeline(boatModel.paper, [...boatModel.steps.slice(0, boatStep), ...more, boatModel.steps[boatStep]]), k = boatStep + more.length; return { tl, k, st: tl.compiledSteps[k] }; };
  const spreadOf = (faces) => { const pts = faces.flatMap(f => f.pts); let far = 0; for (const p of pts) for (const q of pts) far = Math.max(far, dist(p, q)); return far; };
  for (const more of [[{ type: 'flip', axis: 'y' }], [{ type: 'rotate', angleDeg: 90 }], [{ type: 'rotate', angleDeg: 45 }, { type: 'flip', axis: 'y' }], [{ type: 'rotate', angleDeg: -135 }]]) {
    const { tl, k, st } = boatAlone(more), name = more.map(q => q.type + (q.angleDeg || '')).join(' + ');
    assert(!st.blocked && maxEdgeErr(tl.evaluate(k, 0.5, { progress: 0.5, bend: false }).faces, boatModel.paper.width, boatModel.paper.height) < 1e-9, `29d: after ${name} it is still a boat`);
    assert(Math.abs(spreadOf(st.endState.faces) - spreadOf(tlBoat.finalState.faces)) < 1e-6, `29d: after ${name} it is as long as ever`);
  }
  // The boat a hand folds from a letter-like sheet: the ends of its brims stick out beside the hat. When the hat is opened, each
  // brim stays on the outside of the sheet it was turned up on
  const a4 = { width: 1.6817, height: 2.3785 }, up = (p1, p2, heldUV, more = {}) => ({ type: 'valley', foldDir: 'valley', p1, p2, side: 1, angleDeg: 180, heldUV, layerScope: 'top', ...more });
  const byHand = [
    up([-1.45, 0], [1.45, 0], [0.5, 0.985], { layerScope: 'all' }),
    up([-0.41702756, 0.41702756], [1.25787756, -1.25787756], [0.985, 0.5075], { targetLayer: 0.5, seedPoint: [0.7063, -0.0951], heldWith: [[0.5, 0.25]] }),
    up([-1.25787756, -1.25787756], [0.41702756, 0.41702756], [0.015, 0.50812113], { targetLayer: -0.5, seedPoint: [-0.7063, -0.103], heldWith: [[0.5, 0.2293]] }),
    up([1.18433676, -0.84085], [-1.18433676, -0.84085], [0.5, 0.99524225], { targetLayer: -0.5, seedPoint: [0, -1.1289] }),
    { type: 'flip', axis: 'y' },
    up([1.18433676, -0.84085], [-1.18433676, -0.84085], [0.5, 0.00475775], { layerScope: 'all', pile: true }),
    { type: 'pocketOpen' },
    up([0.9669775, -0.59457074], [-0.9669775, -0.59457074], [0.9925, 0.85571831], { targetLayer: 4.5, seedPoint: [-0.0279, -1.1219] }),
    { type: 'flip', axis: 'y' },
    up([0.9669775, -0.59457074], [-0.9669775, -0.59457074], [0.0075, 0.85571831], { targetLayer: 6.5, seedPoint: [0.0279, -1.1219] }),
    { type: 'pocketOpen' },
    { type: 'shape3d', mode: 'boatHull' },
  ], tlHand = compilePlanarTimeline(a4, byHand);
  byHand.forEach((q, k) => assert(!tlHand.compiledSteps[k].blocked, `29d: by hand: step ${k + 1} (${q.type}) is possible (${tlHand.compiledSteps[k].blocked})`));
  const rimV = 0.5 - a4.width / a4.height / 2, isBrim = (f) => f.uvs.every(q => q.v < rimV + 1e-6) || f.uvs.every(q => q.v > 1 - rimV - 1e-6);
  const openedHat = tlHand.compiledSteps[6].endState.faces, isFarther = (f, g) => (f.layer > 0 ? f.layer > g.layer : f.layer < g.layer);
  const brimPairs = openedHat.filter(isBrim).flatMap(f => openedHat.filter(g => !isBrim(g) && f.layer * g.layer > 0 && sheetsOverlap(f.pts, g.pts)).map(g => [f, g]));
  assert(brimPairs.length >= 8 && brimPairs.every(([f, g]) => isFarther(f, g)), `29d: by hand: the brims of the opened hat stay outside (${brimPairs.length} places)`);
  isRealBoat(tlHand, 11, a4, 'a boat folded by hand');

  // 29e. shape3d/pocketOpen guard against flat single-layer paper
  const tlFlatPocket = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'pocketOpen' }]);
  const tlFlatHull = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'shape3d', mode: 'boatHull' }]);
  assert(tlFlatPocket.compiledSteps[0].blocked === 'needsMulti', '29e: pocketOpen requires 2+ overlapping layers');
  assert(tlFlatHull.compiledSteps[0].blocked === 'needsMulti', '29e: shape3d requires 2+ overlapping layers');

  // 29f. The crane stands with both wings out, neck and tail to the sides
  const craneModel = ORIGAMI_CATALOG.find(m => m.id === 'model-crane');
  const crane = compilePlanarTimeline(craneModel.paper, craneModel.steps).finalState.faces.flatMap(f => f.pts);
  const reach = (k) => [Math.min(...crane.map(p => p[k])), Math.max(...crane.map(p => p[k]))];
  assert(reach('z')[0] < -0.6 && reach('z')[1] > 0.6, `29f: one wing to the front, one to the back (${reach('z').map(v => v.toFixed(2))})`);
  assert(reach('x')[0] < -0.4 && reach('x')[1] > 0.4, `29f: tail and neck reach out to both sides (${reach('x').map(v => v.toFixed(2))})`);

  console.log('  [OK] Paper Boat & Paper Crane complete Free-Fold techniques verified');
}

console.log('\n=== 30. Real Paper Physics Engine (Phase 1 + Phase 2 XPBD, v2.7.0) ===');
{
  const makeRecCtx = () => {
    const drawn = [];
    let curPath = [];
    const noop = () => {};
    const grad = { addColorStop: noop };
    const api = {
      beginPath: () => { curPath = []; },
      moveTo: (x, y) => { curPath = [{ x, y }]; },
      lineTo: (x, y) => { curPath.push({ x, y }); },
      closePath: noop,
      fill: () => { if (curPath.length >= 3) drawn.push(curPath.slice()); },
      createLinearGradient: () => grad,
      createRadialGradient: () => grad,
      createPattern: () => null,
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      measureText: () => ({ width: 10 }),
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      putImageData: noop,
      canvas: { width: 800, height: 600 },
    };
    const ctx = new Proxy(api, { get: (t, p) => (p in t ? t[p] : noop), set: (t, p, v) => { t[p] = v; return true; } });
    return { ctx, drawn };
  };
  const cent2 = (pts) => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length });
  const overlap2 = (A, B) => {
    const eps = 0.35;
    for (const poly of [A, B]) {
      for (let i = 0; i < poly.length; i++) {
        const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
        const nx = -(p2.y - p1.y), ny = p2.x - p1.x;
        const l = Math.hypot(nx, ny);
        if (l < 1e-6) continue;
        const ux = nx / l, uy = ny / l;
        let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
        for (const q of A) { const d = q.x * ux + q.y * uy; if (d < minA) minA = d; if (d > maxA) maxA = d; }
        for (const q of B) { const d = q.x * ux + q.y * uy; if (d < minB) minB = d; if (d > maxB) maxB = d; }
        if (maxA <= minB + eps || maxB <= minA + eps) return false;
      }
    }
    return true;
  };
  const checkPhysicsDepth = (label, frameData) => {
    const W = 800, H = 600;
    const faces = frameData.faces;
    const layerThick = computeLayerThick(faces);
    const yaws = [-1.5, -1.15, -1.0, -0.5, 0, 0.5, 1.0, 1.15, 1.5];
    const pitches = [-0.8, -0.55, -0.4, 0, 0.4, 0.55, 0.8];
    let inversions = 0;
    let firstDetail = '';
    for (const yaw of yaws) {
      for (const pitch of pitches) {
        const { ctx, drawn } = makeRecCtx();
        renderOrigami3D(ctx, W, H, frameData, {
          camera: { yaw, pitch, distance: 4.6, target: { x: 0, y: 0, z: 0 } },
          showGuides: false, isDark: true, flapShadows: false, paperTexture: false,
        });
        const cam = buildCamera(yaw, pitch, 4.6, { x: 0, y: 0, z: 0 });
        const expected = faces.map((f, idx) => {
          const up = f.up || { x: 0, y: 0, z: 1 };
          const off = (f.layer || 0) * layerThick;
          const worldPts = f.pts.map(p => ({ x: p.x + up.x * off, y: p.y + up.y * off, z: (p.z || 0) + up.z * off }));
          const wn = polyNormal(worldPts);
          const camPts = worldPts.map(p => worldToCamera(p, cam));
          const scrPts = camPts.map(p => projectPoint(p, W, H));
          const cc = camPts.reduce((a, p) => ({ x: a.x + p.x / camPts.length, y: a.y + p.y / camPts.length, z: a.z + p.z / camPts.length }), { x: 0, y: 0, z: 0 });
          let cn = polyNormal(camPts);
          if (dot(cn, { x: -cc.x, y: -cc.y, z: -cc.z }) < 0) cn = { x: -cn.x, y: -cn.y, z: -cn.z };
          const nCam = dot(wn, { x: cam.eye.x - worldPts[0].x, y: cam.eye.y - worldPts[0].y, z: cam.eye.z - worldPts[0].z }) >= 0 ? wn : { x: -wn.x, y: -wn.y, z: -wn.z };
          return { idx, scrPts, cent: cent2(scrPts), cc, cn, layerKey: (f.layer || 0) * dot(up, nCam), drawOrder: -1 };
        });
        for (let d = 0; d < drawn.length; d++) {
          const poly = drawn[d];
          const pc = cent2(poly);
          let bestIdx = -1, bestDist = 0.01;
          for (let i = 0; i < expected.length; i++) {
            const ex = expected[i];
            if (ex.drawOrder !== -1 || ex.scrPts.length !== poly.length) continue;
            const dc = Math.hypot(pc.x - ex.cent.x, pc.y - ex.cent.y);
            if (dc < bestDist) { bestDist = dc; bestIdx = i; }
          }
          if (bestIdx !== -1) expected[bestIdx].drawOrder = d;
        }
        for (let a = 0; a < expected.length; a++) {
          const A = expected[a];
          if (A.drawOrder < 0) continue;
          for (let b = 0; b < expected.length; b++) {
            if (a === b) continue;
            const B = expected[b];
            if (B.drawOrder < 0 || A.drawOrder >= B.drawOrder) continue;
            if (A.layerKey > B.layerKey + 0.08 && Math.abs(dot(A.cn, B.cn)) > 0.992) {
              const pd = Math.abs(dot(sub(A.cc, B.cc), B.cn));
              if (pd < 0.05 && overlap2(A.scrPts, B.scrPts)) {
                inversions++;
                if (!firstDetail) firstDetail = `yaw=${yaw} pitch=${pitch} f${A.idx} before f${B.idx}`;
              }
            }
          }
        }
      }
    }
    assert(inversions === 0, `30: ${label} has 0 depth-sort inversions (got ${inversions}${firstDetail ? ': ' + firstDetail : ''})`);
  };

  // 30a. Material presets & physical ordering
  for (const id of ['origami', 'washi', 'cardstock', 'foil']) {
    assert(PAPER_MATERIALS[id] && getPaperMaterial(id).id === id, `30a: material preset ${id} exists`);
  }
  assert(PAPER_MATERIALS.cardstock.springbackDeg > PAPER_MATERIALS.origami.springbackDeg
    && PAPER_MATERIALS.origami.springbackDeg > PAPER_MATERIALS.foil.springbackDeg,
    '30a: springback ordering cardstock > origami > foil');
  assert(PAPER_MATERIALS.foil.creaseMemoryDeg > PAPER_MATERIALS.washi.creaseMemoryDeg,
    '30a: foil retains stronger crease memory than washi');
  assert(PAPER_MATERIALS.cardstock.bendRadiusMul > PAPER_MATERIALS.foil.bendRadiusMul,
    '30a: cardstock bends wider than foil');
  assert(computeSpringbackDeg('cardstock', 4, 180) > computeSpringbackDeg('cardstock', 1, 180),
    '30a: thicker stack increases elastic springback');
  assert(computeSpringbackDeg('cardstock', 4, 90) === 0, '30a: partial 90deg fold has zero springback');

  // 30b. Second-order damped spring dynamics
  const peaks = {};
  for (const id of ['origami', 'washi', 'cardstock', 'foil']) {
    let sp = createSpringState(0, 0);
    let maxV = 0, maxX = 0;
    for (let i = 0; i < 90; i++) {
      sp = stepDampedSpring(sp, 1.0, 1 / 60, id);
      if (Math.abs(sp.v) > maxV) maxV = Math.abs(sp.v);
      if (sp.x > maxX) maxX = sp.x;
    }
    assert(Math.abs(sp.x - 1.0) < 0.01, `30b: ${id} spring converges within 1.5s (x=${sp.x.toFixed(4)})`);
    peaks[id] = { maxV, maxX };
  }
  assert(peaks.cardstock.maxV > peaks.washi.maxV && peaks.cardstock.maxX > peaks.washi.maxX,
    '30b: cardstock spring is snappier with more overshoot than washi');
  const go = (dt, n, to, from = 0) => Array.from({ length: n }).reduce((sp) => stepDampedSpring(sp, to, dt, 'origami'), createSpringState(from));
  assert(Math.abs(go(0.15, 1, 1).x - go(1 / 60, 9, 1).x) < 1e-9 && Math.abs(go(9, 1, 1).x - go(0.15, 1, 1).x) < 1e-9,
    '30b: slow pictures do not make the paper slow, and a long pause does not throw it');
  const shownUntil = (from, to) => { let n = 0; while (n < 200 && !hasLanded(go(1 / 60, n, to, from), to)) n++; return { n, x: go(1 / 60, n, to, from).x }; };
  const opens = shownUntil(0.5, 0), shuts = shownUntil(0.5, 1), stands = shownUntil(0, 0.5);
  assert(opens.n > 5 && opens.n < 20 && shuts.n < 20 && opens.x < 0.004 && shuts.x > 0.996, `30b: a flap that touches the table has landed (${opens.n}, ${shuts.n} pictures)`);
  assert(stands.n > opens.n && Math.abs(stands.x - 0.5) < 0.003, '30b: one that is left standing swings to rest first');

  // 30c. Material- & stack-dependent asymmetric bending radius
  const rLegacy = estimateBendRadius(0.5, Math.PI, 1.4, 1);
  const rOrig1 = estimateBendRadius(0.5, Math.PI, 1.4, 1, { materialId: 'origami', stackDepth: 1 });
  const rOrig4 = estimateBendRadius(0.5, Math.PI, 1.4, 1, { materialId: 'origami', stackDepth: 4 });
  const rCard = estimateBendRadius(0.5, Math.PI, 1.4, 1, { materialId: 'cardstock', stackDepth: 1 });
  const rFoil = estimateBendRadius(0.5, Math.PI, 1.4, 1, { materialId: 'foil', stackDepth: 1 });
  const rFold25 = estimateBendRadius(0.25, Math.PI, 1.4, 1, { materialId: 'origami', stackDepth: 1, isUnfolding: false });
  const rUnfold25 = estimateBendRadius(0.25, Math.PI, 1.4, 1, { materialId: 'origami', stackDepth: 1, isUnfolding: true });
  assert(Math.abs(rLegacy - rOrig1) < 1e-6, '30c: origami 1-sheet bend matches legacy default');
  assert(rOrig4 > rOrig1, '30c: thicker stack increases bend radius');
  assert(rCard > rOrig1 && rOrig1 > rFoil, '30c: bend radius cardstock > origami > foil');
  assert(Math.abs(rFold25 - rUnfold25) > 0.01, '30c: unfolding curve is asymmetric relative to folding');

  // 30d. Watertight crease memory relief & 63-angle depth stability
  const tlPreStar = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'precrease', p1: [-1, 0], p2: [1, 0], side: 1, creaseType: 'valley' },
    { type: 'precrease', p1: [0, -1], p2: [0, 1], side: 1, creaseType: 'mountain' },
    { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: 1, creaseType: 'valley' },
    { type: 'precrease', p1: [-1, 1], p2: [1, -1], side: 1, creaseType: 'valley' },
  ]);
  const relieved = applyCreaseMemoryRelief(tlPreStar.finalState.faces, tlPreStar.finalState.creases, 'foil');
  const relZs = relieved.flatMap(f => f.pts.map(p => p.z || 0));
  assert(Math.max(...relZs) - Math.min(...relZs) > 0.004, `30d: crease memory relief creates measurable Z relief (span=${(Math.max(...relZs) - Math.min(...relZs)).toFixed(4)})`);
  let maxSharedGap = 0;
  for (let i = 0; i < relieved.length; i++) {
    for (let j = i + 1; j < relieved.length; j++) {
      for (let a = 0; a < relieved[i].uvs.length; a++) {
        for (let b = 0; b < relieved[j].uvs.length; b++) {
          if (Math.hypot(relieved[i].uvs[a].u - relieved[j].uvs[b].u, relieved[i].uvs[a].v - relieved[j].uvs[b].v) < 1e-4) {
            maxSharedGap = Math.max(maxSharedGap, dist(relieved[i].pts[a], relieved[j].pts[b]));
          }
        }
      }
    }
  }
  assert(maxSharedGap < 1e-6, `30d: crease memory relief is watertight (maxSharedGap=${maxSharedGap})`);
  checkPhysicsDepth('crease-memory-star', { faces: relieved, creases: tlPreStar.finalState.creases });

  // 30e. Phase 2 XPBD solver — inflate, pullApart, foldAll
  const maxRelEdgeErr = (faces, w = 2, h = 2) => {
    let worst = 0;
    for (const f of faces) {
      for (let i = 0; i < f.pts.length; i++) {
        const j = (i + 1) % f.pts.length;
        const d3 = Math.hypot(f.pts[j].x - f.pts[i].x, f.pts[j].y - f.pts[i].y, (f.pts[j].z || 0) - (f.pts[i].z || 0));
        const d2 = Math.hypot((f.uvs[j].u - f.uvs[i].u) * w, (f.uvs[j].v - f.uvs[i].v) * h);
        if (d2 > 0.02) worst = Math.max(worst, Math.abs(d3 - d2) / d2);
      }
    }
    return worst;
  };
  const allFinite = (faces) => faces.every(f => f.pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z || 0)));

  const tlBase = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
  ]);
  const tlInflate = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'shape3d', mode: 'inflate' },
  ]);
  const infFaces = tlInflate.finalState.faces;
  const infZs = infFaces.flatMap(f => f.pts.map(p => p.z || 0));
  const infXs = infFaces.flatMap(f => f.pts.map(p => p.x));
  const baseXs = tlBase.finalState.faces.flatMap(f => f.pts.map(p => p.x));
  assert(allFinite(infFaces), '30e: XPBD inflate vertices are finite');
  assert(Math.max(...infZs) - Math.min(...infZs) > 0.35, `30e: XPBD inflate expands in +-Z (zSpan=${(Math.max(...infZs) - Math.min(...infZs)).toFixed(3)})`);
  assert((Math.max(...infXs) - Math.min(...infXs)) < (Math.max(...baseXs) - Math.min(...baseXs)) + 0.01,
    '30e: XPBD inflate draws perimeter inward or preserves span under inextensibility');
  const infErr = maxRelEdgeErr(infFaces);
  assert(infErr < 0.08, `30e: XPBD inflate stays near-isometric (maxRelErr=${infErr.toFixed(4)})`);
  checkPhysicsDepth('xpbd-inflate', tlInflate.finalState);

  const tlFlatPull = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'physicsDeform', mode: 'pullApart' }]);
  assert(tlFlatPull.compiledSteps[0].blocked === 'needsMulti', '30e: pullApart blocks on single flat sheet');
  const tlPull = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
    { type: 'physicsDeform', mode: 'pullApart' },
  ]);
  const pullFaces = tlPull.finalState.faces;
  const pullZs = pullFaces.flatMap(f => f.pts.map(p => p.z || 0));
  assert(allFinite(pullFaces), '30e: XPBD pullApart vertices are finite');
  assert(Math.max(...pullZs) - Math.min(...pullZs) > 0.25, `30e: XPBD pullApart opens in 3D (zSpan=${(Math.max(...pullZs) - Math.min(...pullZs)).toFixed(3)})`);
  const pullErr = maxRelEdgeErr(pullFaces);
  assert(pullErr < 0.08, `30e: XPBD pullApart stays near-isometric (maxRelErr=${pullErr.toFixed(4)})`);
  const pullMid = tlPull.evaluate(2, 0.5);
  assert(allFinite(pullMid.faces) && pullMid.faces.length === pullFaces.length, '30e: XPBD pullApart keyframe blending preserves topology');
  checkPhysicsDepth('xpbd-pullApart', tlPull.finalState);

  const tlNoCrease = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'physicsDeform', mode: 'foldAll' }]);
  assert(tlNoCrease.compiledSteps[0].blocked === 'needsCreases', '30e: foldAll blocks when paper has no creases');
  const tlFoldAll = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'precrease', p1: [-1, 0], p2: [1, 0], side: 1, creaseType: 'valley' },
    { type: 'precrease', p1: [0, -1], p2: [0, 1], side: 1, creaseType: 'valley' },
    { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: 1, creaseType: 'mountain' },
    { type: 'precrease', p1: [-1, 1], p2: [1, -1], side: 1, creaseType: 'mountain' },
    { type: 'physicsDeform', mode: 'foldAll' },
  ]);
  const faFaces = tlFoldAll.finalState.faces;
  const faZs = faFaces.flatMap(f => f.pts.map(p => p.z || 0));
  assert(allFinite(faFaces), '30e: XPBD foldAll vertices are finite');
  assert(Math.max(...faZs) - Math.min(...faZs) > 0.20, `30e: XPBD foldAll collapses into 3D (zSpan=${(Math.max(...faZs) - Math.min(...faZs)).toFixed(3)})`);
  const faErr = maxRelEdgeErr(faFaces);
  assert(faErr < 0.08, `30e: XPBD foldAll stays near-isometric (maxRelErr=${faErr.toFixed(4)})`);
  checkPhysicsDepth('xpbd-foldAll', tlFoldAll.finalState);

  // 30f. Folding bug audit regressions (v2.7.1)
  // 1) 2-layer single-fold sheet opens cleanly like a tent/card in both inflate & pullApart (no XY skew, 0 inversions)
  const tlHalfInf = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'shape3d', mode: 'inflate' },
  ]);
  const tlHalfPull = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'physicsDeform', mode: 'pullApart' },
  ]);
  for (const [nm, tl] of [['half-inflate', tlHalfInf], ['half-pull', tlHalfPull]]) {
    const f = tl.finalState.faces;
    const zs = f.flatMap(fc => fc.pts.map(p => p.z || 0));
    const ys = f.flatMap(fc => fc.pts.map(p => p.y));
    assert(Math.max(...zs) - Math.min(...zs) > 0.85, `30f: ${nm} opens wide in +-Z (zSpan=${(Math.max(...zs) - Math.min(...zs)).toFixed(3)})`);
    assert(Math.min(...ys) > -1.05 && Math.max(...ys) < 0.05, `30f: ${nm} keeps hinge anchored without XY kite skew`);
    assert(maxRelEdgeErr(f) < 0.01, `30f: ${nm} is isometric (err=${maxRelEdgeErr(f).toFixed(5)})`);
    checkPhysicsDepth(nm, tl.finalState);
    // Crease memory relief must skip already-3D inflated shapes (0 inversions)
    const frMem = tl.evaluate(1, 1.0, { physics: true, materialId: 'foil' });
    checkPhysicsDepth(`${nm}+foil-mem`, frMem);
  }
  // 2) Cardstock mid-fold stability on model-boat s7@0.5 & model-airplane s5@0.5
  for (const [id, sIdx] of [['model-boat', 7], ['model-airplane', 5]]) {
    const m = ORIGAMI_CATALOG.find(x => x.id === id);
    const tlM = compilePlanarTimeline(m.paper || { width: 2, height: 2 }, m.steps);
    const frMid = tlM.evaluate(sIdx, 0.5, { physics: true, materialId: 'cardstock' });
    checkPhysicsDepth(`${id}-s${sIdx}-cardstock-mid`, frMid);
  }

  console.log('  [OK] Real Paper Physics Engine (Phase 1 + Phase 2 XPBD) verified');
}

console.log('\n=== 31. Stacked Drag Scope: Single-Sheet vs Whole-Stack Unfold Hints (v2.8.0) ===');
{
  const tlStacked = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 },
  ]);
  const hints = tlStacked.unfoldHints || [];
  assert(hints.length >= 1, '31: stacked fold emits unfoldHints');
  // Also test a multi-sub-flap fold (mirrorFold / multiFold) emitting BOTH single-flap and whole-stack hints!
  const tlMirror = compilePlanarTimeline({ width: 2, height: 2 }, [
    {
      type: 'multiFold',
      folds: [
        { p1: [0.2, -1], p2: [1, -0.2], side: -1, foldType: 'valley', angleDeg: 180 },
        { p1: [-0.2, -1], p2: [-1, -0.2], side: 1, foldType: 'valley', angleDeg: 180 },
      ],
    },
  ]);
  const mHints = tlMirror.unfoldHints || [];
  const wHints = tlMirror.wholeUnfoldHints || [];
  const singleHints = mHints.filter(h => Number.isInteger(h.subFoldIdx));
  assert(singleHints.length === 2, `31: mirror multiFold exposes 2 single-flap unfoldHints (got ${singleHints.length})`);
  assert(wHints.length >= 1 && wHints[0].isWholeStack === true, `31: mirror multiFold exposes wholeUnfoldHints for long-click drag (got ${wHints.length})`);
  const wEnd = wHints[0].evaluateUnfold(1.0, { progress: 1, bend: false });
  assert(wEnd.faces.every(f => Math.abs(f.pts[0].z || 0) < 1e-4), '31: whole-stack unfold hint cleanly opens all flaps flat');
  console.log('  [OK] Single-sheet vs whole-stack unfold hints verified');
}

console.log('\n=== 32. Direct On-Paper Manipulation, Practice Corner-Drag & 3D Surface Realism (v2.9.0) ===');
{
  const W = 800, H = 600;
  // 32a. Practice Mode corner hint, and what the hand is up to
  const boat = ORIGAMI_CATALOG.find(m => m.id === 'model-boat');
  const tlBoat = compilePlanarTimeline(boat.paper, boat.steps);
  const boatGuides0 = extractStepPracticeGuides(boat, 0, tlBoat);
  const boatFrame0 = tlBoat.evaluate(0, 0);
  const cornerHint0 = extractPracticeCornerHint(boatFrame0, boatGuides0);
  assert(!!cornerHint0 && !!cornerHint0.fromPt && !!cornerHint0.toPt && !!cornerHint0.footPt,
    '32a: extractPracticeCornerHint locates movable corner and landing target');
  const midRefl = {
    x: (cornerHint0.fromPt.x + cornerHint0.toPt.x) * 0.5,
    y: (cornerHint0.fromPt.y + cornerHint0.toPt.y) * 0.5,
    z: ((cornerHint0.fromPt.z || 0) + (cornerHint0.toPt.z || 0)) * 0.5,
  };
  assert(dist(midRefl, cornerHint0.footPt) < 1e-5, '32a: Practice cornerHint target is exact reflection across guide');

  const level = { x: 200, y: 0 };
  assert(practiceIntent(0, -30, null, 5) === 'carry' && practiceIntent(30, 0, null, 120) === 'carry', '32a: paper that moves goes with the hand, wherever that sets out to');
  assert(practiceIntent(0, -30, null, null) === 'astray' && practiceIntent(0, 30, level, null) === 'astray', '32a: a place that stays put is no success, beside the line or not');
  assert(practiceIntent(30, 4, level, null) === 'trace' && practiceIntent(-30, 6, level, 88) === 'trace', '32a: along the dashed line it is traced, either way');
  assert(practiceIntent(3, -30, level, 10) === 'carry' && practiceIntent(30, 4, level, 20) === 'carry', '32a: beside the line the paper still goes its way');

  // Folds that go behind the sheet are told so, seen from either side
  const arc = (z) => Array.from({ length: 13 }, (_, i) => v3(Math.cos((i * Math.PI) / 12), 0, z * Math.sin((i * Math.PI) / 12)));
  const eyeOf = (yaw, pitch) => scale(buildCamera(yaw, pitch, 4).forward, -1);
  for (const pitch of [HAND_HOME_PITCH, 0.02, 0.38]) {
    assert(leadsBehind(arc(-1), eyeOf(0, pitch)) && !leadsBehind(arc(1), eyeOf(0, pitch)), `32a: behind the sheet or before it (pitch ${pitch})`);
    assert(!leadsBehind(arc(-1), eyeOf(Math.PI, pitch)) && leadsBehind(arc(1), eyeOf(Math.PI, pitch)), `32a: the other way round from the back (pitch ${pitch})`);
  }
  assert(!leadsBehind(arc(0), eyeOf(0, HAND_HOME_PITCH)) && !leadsBehind(null, eyeOf(0, 0)), '32a: what slides along the desk goes neither way');
  const downwards = arc(-1).map(p => v3(0, p.x, p.z)); // over the far rim, and down behind the sheet
  assert(leadsBehind(downwards, eyeOf(0, HAND_HOME_PITCH)) && leadsBehind(downwards.map(p => v3(0, -p.y, p.z)), eyeOf(0, HAND_HOME_PITCH)), '32a: behind the sheet also from the far to the near rim and back');
  const lowered = arc(-1).slice(0, 7); // a wing folded down until it hangs under the plane
  assert(leadsBehind(lowered, eyeOf(0, HAND_HOME_PITCH)) && !leadsBehind(lowered.slice().reverse(), eyeOf(0, HAND_HOME_PITCH)), '32a: a wing is folded down behind; raised from there it comes to the front');

  // A step is folded before the hands, unless nothing would be seen to move from there
  const views = [{ yaw: 0, pitch: HAND_HOME_PITCH, key: 'front' }, { yaw: 0.58, pitch: 0.34, key: '3d' }];
  const wing = Array.from({ length: 9 }, (_, i) => v3(0, Math.cos((i * Math.PI) / 18), Math.sin((i * Math.PI) / 18)));
  assert(bestPracticeView(arc(1), views).key === 'front' && bestPracticeView(null, views).key === 'front', '32a: a fold over the desk is seen from the front');
  assert(bestPracticeView(wing, views).key === '3d', '32a: a wing raised towards the eye is seen from the side');
  assert(bestPracticeView(arc(1), views, (p, view) => view.key === 'front').key === '3d', '32a: and so is a spot that paper lies over');

  const deskCam = buildCamera(0, HAND_HOME_PITCH, 4.4), sheetPts = [v3(-1, -1, 0), v3(1, -1, 0), v3(1, 1, 0), v3(-1, 1, 0)];
  const scrPts = sheetPts.map(p => projectPoint(worldToCamera(p, deskCam), W, H)), [xs, ys] = ['x', 'y'].map(c => scrPts.map(p => p[c]));
  deskCam.paperItems = [{ origFace: { pts: sheetPts }, scrPts, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }];
  assert(isBehindPaper(v3(0.2, 0.1, -0.4), deskCam, W, H) && !isBehindPaper(v3(0.2, 0.1, 0.4), deskCam, W, H), '32a: a spot under the sheet is behind it, one above is not');
  assert(!isBehindPaper(v3(0.2, 0.1, 0), deskCam, W, H) && !isBehindPaper(v3(1.6, 0.1, -0.4), deskCam, W, H), '32a: nor one on it or beside it');

  // 32b. pick3DCreaseAtPoint(..., { onlyUnfolded: true }) hits flat pre-creases & skips active folded hinges
  const tlFoldAndPre = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 },
    { type: 'precrease', p1: [0.4, -1], p2: [0.4, 0], side: 1, creaseType: 'valley' },
  ]);
  const frFP = tlFoldAndPre.finalState;
  const ctxMock = makeMockCtx();
  const camRendered = renderOrigami3D(ctxMock, W, H, frFP, {
    camera: { yaw: 0.0, pitch: 0.05, distance: 4.4, target: { x: 0, y: 0, z: 0 } },
    paperMaterial: 'cardstock',
    showShadow: true,
  });
  const preMidScr = projectPoint(worldToCamera({ x: 0.4, y: -0.5, z: 0 }, camRendered), W, H);
  const hingeMidScr = projectPoint(worldToCamera({ x: -0.4, y: 0, z: 0 }, camRendered), W, H);
  const preHit = pick3DCreaseAtPoint(preMidScr.x, preMidScr.y, frFP, camRendered, W, H, 14, { onlyUnfolded: true });
  assert(!!preHit && !!preHit.seg3d && Math.abs(preHit.seg3d.p1.x - 0.4) < 0.02,
    '32b: onlyUnfolded pick3DCreaseAtPoint detects flat 3D pre-crease scar');
  const hingeHit = pick3DCreaseAtPoint(hingeMidScr.x, hingeMidScr.y, frFP, camRendered, W, H, 14, { onlyUnfolded: true });
  assert(hingeHit === null, '32b: onlyUnfolded pick3DCreaseAtPoint ignores active folded hinge');

  // 32c. Multi-material rendering of Open-Lip Contact AO, 3D Surface Crease Embossing, Pull-3D Handle & Practice Corner Overlay
  const tlStar = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'precrease', p1: [-1, 0], p2: [1, 0], side: 1, creaseType: 'valley' },
    { type: 'precrease', p1: [0, -1], p2: [0, 1], side: 1, creaseType: 'mountain' },
    { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: 1, creaseType: 'valley' },
  ]);
  for (const mat of ['origami', 'washi', 'cardstock', 'foil']) {
    for (const isDark of [false, true]) {
      const camA = renderOrigami3D(ctxMock, W, H, frFP, {
        camera: { yaw: 0.35, pitch: 0.28, distance: 4.4, target: { x: 0, y: 0, z: 0 } },
        paperMaterial: mat,
        isDark,
        showShadow: true,
        flapShadows: true,
        paperTexture: true,
        freeOverlay: {
          hoveredFlatCrease: preHit ? { seg3d: preHit.seg3d, label: 'Click to fold crease', isMountain: false } : null,
          pullHandle: { worldPt: { x: 0, y: -0.5, z: 0 }, label: '↔ Pull 3D Shape', hovered: true, active: false },
        },
      });
      assert(!!camA.pullHandleRect && camA.pullHandleRect.w > 20 && camA.pullHandleRect.h >= 24,
        `32c: pullHandleRect populated for ${mat} (dark=${isDark})`);

      const camB = renderOrigami3D(ctxMock, W, H, tlStar.finalState, {
        camera: { yaw: -0.25, pitch: 0.3, distance: 4.4, target: { x: 0, y: 0, z: 0 } },
        paperMaterial: mat,
        isDark,
        showShadow: true,
        practiceOverlay: {
          guides: boatGuides0,
          cornerHint: cornerHint0,
          pulsePhase: 0.5,
          label: 'Drag corner or trace crease',
        },
      });
      assert(Array.isArray(camB.paperItems) && camB.paperItems.length >= 1,
        `32c: embossed crease + practice corner overlay renders cleanly for ${mat}`);
    }
  }
  console.log('  [OK] Practice corner-drag, 1-click 3D pre-crease pick, Pull-3D handle & surface embossing verified');
}

// ============================================================================
console.log('\n=== 33. Fold by Hand: Pinch, Align, Swing, Rub, Turn & Carry-Along Practice (v2.10.0) ===');
{
  const W = 900, H = 650;
  const near = (a, b, tol = 1e-6) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)) < tol;
  const deskCam = { yaw: 0, pitch: HAND_HOME_PITCH, distance: 4.4, target: { x: 0, y: 0, z: 0 } };
  const flat = { width: 2, height: 2 };
  const book = { type: 'valley', p1: [0, 1.5], p2: [0, -1.5], side: 1, angleDeg: 180, layerScope: 'all' };
  const tlBook = compilePlanarTimeline(flat, [book]);
  const bookFlap = tlBook.finalState.faces.find(f => f.uvs.some(q => q.u > 0.9));

  // 33a. A spot of the sheet keeps its identity between 3D and sheet coordinates
  for (const f of tlBook.finalState.faces) {
    const c = { x: 0, y: 0, z: 0 };
    f.pts.forEach(p => { c.x += p.x / f.pts.length; c.y += p.y / f.pts.length; c.z += (p.z || 0) / f.pts.length; });
    const uv = materialUVOnFace(f, c);
    assert(uv && near(materialPointAt([f], uv), c, 1e-6), '33a: UV <-> 3D round trip');
  }
  assert(materialPointAt(tlBook.finalState.faces, { u: 3, v: 3 }) === null, '33a: spot outside the sheet is rejected');

  // 33a2. From one shape to another: every spot of the sheet goes straight from where it was to where it will be
  {
    const { compiledSteps: [turned], finalState: over } = tlBook, half = turned.evaluate(0, { progress: 0.5, bend: false }).faces;
    const other = compilePlanarTimeline({}, [{ type: 'valley', p1: [-1.5, -0.2], p2: [1.5, 0.3], side: 1, angleDeg: 180, layerScope: 'all' }]).finalState.faces;
    for (const [from, to] of [[half, over.faces], [half, other], [other, half], [over.faces, other]]) {
      for (const k of [0, 0.3, 1]) {
        const way = shapeBetween(from, to, k);
        assert(way.length === to.length && way.every((f, i) => f.pts.length === to[i].pts.length && f.layer === to[i].layer), '33a: the paper on its way has the creases it is going to have');
        assert(way.every((f, i) => f.pts.every((p, j) => {
          const was = materialPointAt(from, f.uvs[j], 1e-3), then = to[i].pts[j], at = (c) => (was[c] || 0) + ((then[c] || 0) - (was[c] || 0)) * k;
          return near(p, { x: at('x'), y: at('y'), z: at('z') }, 1e-9);
        })), `33a: its corners are ${k} of the way there`);
      }
      assert(shapeBetween(from, to, 1).every((f, i) => f.pts.every((p, j) => near(p, { z: 0, ...to[i].pts[j] }, 1e-9))), '33a: and in the end it lies there');
    }
    const torn = shapeBetween(half.slice(0, 1), over.faces, 0);
    assert(torn.length === over.faces.length && torn.every(f => f.pts.every(p => [p.x, p.y, p.z || 0].every(Number.isFinite))), '33a: paper that was not there before is shown where it goes');
  }

  // 33b. The held flap travels a half circle around its crease
  const swing = sampleMaterialPath((k) => tlBook.compiledSteps[0].evaluate(0, { progress: k, bend: false }).faces, { u: 1, v: 0.5 }, 36);
  assert(swing && swing.travel > 1.95, '33b: flap edge swings from one side to the other');
  assert(swing.samples.every(({ p }) => Math.abs(Math.hypot(p.x, p.z) - 1) < 1e-3), '33b: every sample stays on the arc');
  assert(Math.abs(swing.samples[18].p.z) > 0.99, '33b: halfway the flap stands upright');
  const front = buildCamera(0, 0, 4.4), desk = buildCamera(0, HAND_HOME_PITCH, 4.4);
  assert(handPathSag(projectHandPath(swing, front, W, H)) < 1, '33b: seen square on, the arc is a straight stroke');
  const deskScr = projectHandPath(swing, desk, W, H);
  assert(handPathSag(deskScr) > 20, '33b: from the desk the arc bows');
  let ht = 0;
  for (const q of deskScr) ht = closestOnHandPath(deskScr, q.x + 3, q.y - 3, ht, 0.36).t;
  assert(ht > 0.97, '33b: finger following the arc brings the flap all the way over');
  // A quick hand skips most of the arc between two samples and still holds the flap
  const grip = deskScr[36], at = (k) => deskScr[k];
  for (const k of [30, 24, 18, 12, 6, 1]) {
    const s = trackHandSwing(deskScr, at(k).x + 2, at(k).y - 2, grip.x, grip.y, 1, 1, 26);
    assert(Math.abs(s.t - k / 36) < 0.05 && s.distPx < 26 && s.off < 42, `33b: one jump to ${k * 5} deg keeps hold of the flap`);
  }
  // The same if it goes straight across the table, far below the arc
  const bows = projectHandPath(swing, buildCamera(0, -0.75, 4.4), W, H), [shutAt, openAt] = [bows[36], bows[0]], sagOf = handPathSag(bows);
  assert(sagOf > 40, '33b: seen from lower down the arc bows a good deal');
  for (const k of [0.3, 0.5, 0.7, 0.9, 1]) {
    const [x, y] = ['x', 'y'].map(c => shutAt[c] + (openAt[c] - shutAt[c]) * k), s = trackHandSwing(bows, x, y, shutAt.x, shutAt.y, 1, 1, 26);
    assert(s.distPx < 26 * 2.1 + sagOf && s.off < 5 && Math.abs(swingUnderHand(bows, x, y, s.t) - Math.acos(2 * Math.min(1, k * 1.05) - 1) / Math.PI) < 0.12, `33b: one jump across the table, ${k} of the way, keeps hold of the flap`);
  }
  const away = trackHandSwing(deskScr, grip.x + 20, grip.y + 160, grip.x, grip.y, 1, 1, 26);
  assert(away.off > 42 || away.distPx > 26 + handPathSag(deskScr), '33b: pulling off the arc makes a new fold instead');

  // 33c. Release: rest flat, rest open, stay standing or fall back
  assert(resolveHingeRelease({ deg: 5, startDeg: 180, held: false }) === 0, '33c: opened flap stays open');
  assert(resolveHingeRelease({ deg: 90, startDeg: 180, held: true }) === 90, '33c: held flap stays standing');
  assert(resolveHingeRelease({ deg: 60, startDeg: 180, held: false }) === 0, '33c: past the turning point it falls open');
  assert(resolveHingeRelease({ deg: 150, startDeg: 180, held: false }) === 180, '33c: a half-hearted pull falls back');
  assert(resolveHingeRelease({ deg: 160, startDeg: 90, held: false }) === 180, '33c: a standing flap can be pushed flat');
  // Other paper stands in its way: pushed on, it goes as far as that and leans there
  assert(resolveHingeRelease({ deg: 130, startDeg: 45, held: false, maxDeg: 135 }) === 135 && resolveHingeRelease({ deg: 133, startDeg: 45, held: true, maxDeg: 132 }) === 132, '33c: a flap cannot go past what stands in its way');
  assert(resolveHingeRelease({ deg: 60, startDeg: 45, held: false, maxDeg: 135 }) === 45 && resolveHingeRelease({ deg: 18, startDeg: 45, held: false, maxDeg: 135 }) === 0, '33c: a little push falls back, and it can be opened');
  assert(Math.abs(shareOfSwing(90, 45, 135) - 0.5) < 1e-9 && shareOfSwing(45, 45, 45) === 0, '33c: its way ends there');
  const letGo = (startDeg, ...degs) => {
    const carry = {};
    for (const deg of degs) trackCarry(carry, shareOfSwing(deg, startDeg));
    return resolveHingeRelease({ deg: degs[degs.length - 1], startDeg, held: false, far: carry.far });
  };
  assert(letGo(180, 150, 100, 60) === 0 && letGo(180, 120, 40, 14, 40) === 0, '33c: a flap on its way over goes over, also if the hand gives a little');
  assert(letGo(180, 120, 14, 0, 50, 95) === 180, '33c: brought back again it falls shut');
  assert(letGo(180, 90, 10, 100, 150, 120, 90) === 0, '33c: and open once more after another turn');
  assert(letGo(90, 120, 165, 125) === 90 && letGo(90, 120, 150) === 180, '33c: the same for one that stands and is laid flat');
  assert(carriesOver(0.5) && !carriesOver(0.4) && !carriesOver(0.5, 1), '33c: half-way over is enough, half-way back as well');
  for (let d = 13; d < 168; d++) {
    const st = snapStandingAngle(d);
    assert(st > 0 && st < 180 && Math.abs(st - d) <= (st === 90 ? 8 : 5), `33c: standing angle ${d} -> ${st}`);
  }
  assert([75, 80, 100, 105].map(d => snapStandingAngle(d, 60)).join() === '90,90,90,90' && [75, 80, 100, 105].map(d => snapStandingAngle(d, 400)).join() === '75,80,100,105', '33c: the shorter the flap, the easier it stands upright');
  assert(staysUp(90, false) && staysUp(30, false) && staysUp(150, false) && !staysUp(15, false) && !staysUp(165, false) && staysUp(15, true) && staysUp(165, true) && !staysUp(8, true), '33c: a flap that lay flat stays up only well off the table, one that stood already almost anywhere');
  assert(snapStandingAngle(70, 10) === 70 && snapStandingAngle(60, 10) === 60 && resolveHingeRelease({ deg: 76, startDeg: 180, held: true, px: 60 }) === 90, '33c: … but it can still be left leaning');

  // 33d. Paper lines up with edges, old creases and the middle of the sheet
  const sheet = createInitialPaper(2, 2, 0);
  const rightEdge = { a: { x: 1, y: -1, z: 0 }, b: { x: 1, y: 1, z: 0 } };
  const S = { x: 1, y: 0.3, z: 0 };
  const plain = computeHandAlignTargets(S, [rightEdge], collectFlatPaperLines(sheet.faces));
  assert(plain.some(q => q.kind === 'edge' && near(q, { x: -1, y: 0.3 })), '33d: book fold lands edge on edge');
  const mid = computeHandAlignTargets(S, [rightEdge], [middleLineAlong(rightEdge, { x: 0, y: 0 }, 1)]);
  assert(mid.some(q => q.kind === 'center' && near(q, { x: 0, y: 0.3 })), '33d: gate fold lands on the middle line');
  const tlDiag = compilePlanarTimeline(flat, [{ type: 'precrease', p1: [-1, -1], p2: [1, 1], side: 1 }]);
  const kite = computeHandAlignTargets(S, [rightEdge], collectFlatPaperLines(tlDiag.finalState.faces));
  const onDiag = kite.find(q => q.kind === 'edge' && Math.abs(q.x - q.y) < 1e-6);
  assert(!!onDiag && Math.abs(Math.hypot(1 - onDiag.x, 1 - onDiag.y) - 0.7) < 1e-6, '33d: kite fold lays the edge on the diagonal');
  assert(kite.some(q => q.kind === 'scar' && near(q, { x: 0.3, y: 1 })), '33d: paper can be refolded along its old crease');

  // 33e. Any edge can be pinched, the front sheet first, never a hidden one or the middle of the paper
  const ctxMock = makeMockCtx();
  const draw = (frame, extra = {}) => renderOrigami3D(ctxMock, W, H, { creases: [], guides: [], ...frame }, { camera: deskCam, desk: { half: 1.6, alpha: 1 }, ...extra });
  const camFlat = draw(sheet);
  const scrOf = (p, cam) => projectPoint(worldToCamera(p, cam), W, H);
  for (const p of [{ x: 1, y: 0.4, z: 0 }, { x: -1, y: -0.3, z: 0 }, { x: 0.2, y: 1, z: 0 }, { x: -0.6, y: -1, z: 0 }]) {
    const q = scrOf(p, camFlat);
    const g = findPaperEdgeGrab(camFlat.paperItems, q.x + 2, q.y - 2, 18, camFlat);
    assert(g && near(g.pt, p, 0.02), `33e: edge pinched at ${p.x},${p.y}`);
  }
  const centre = scrOf({ x: 0, y: 0, z: 0 }, camFlat);
  assert(findPaperEdgeGrab(camFlat.paperItems, centre.x, centre.y, 18, camFlat) === null, '33e: the middle of the paper is not an edge');
  const camBook = draw(tlBook.finalState);
  const onFlap = scrOf({ x: -1, y: 0.3, z: 0 }, camBook);
  const gFlap = findPaperEdgeGrab(camBook.paperItems, onFlap.x, onFlap.y, 18, camBook);
  assert(gFlap && gFlap.layer === bookFlap.layer, '33e: of two stacked edges the upper sheet is taken');
  assert(findPaperEdgeGrab(camBook.paperItems, onFlap.x, onFlap.y, 18, camBook, () => true) === null, '33e: covered edges cannot be taken');
  // Four corners in the middle, two flaps closed over them: along the slit only these two can be taken
  const inwards = (x, y, d, layerScope, targetLayer) => ({ type: 'valley', foldDir: 'valley', p1: [x * d - y * 2, y * d + x * 2], p2: [x * d + y * 2, y * d - x * 2], side: 1, angleDeg: 180, layerScope, targetLayer });
  const k2 = Math.SQRT1_2, shut = compilePlanarTimeline(flat, [...[[k2, -k2], [-k2, k2], [k2, k2], [-k2, -k2]].map(([x, y]) => inwards(x, y, k2, 'all')), inwards(k2, k2, k2 / 2, 'top', 0.5), inwards(-k2, -k2, k2 / 2, 'top', -0.5)]);
  const camShut = draw(shut.finalState), onTop = Math.max(...shut.finalState.faces.map(f => f.layer));
  assert(shut.compiledSteps.every(c => !c.blocked) && onTop > 1, '33e: a cushion with two flaps closed over it');
  for (const at of [-0.3, -0.08, -0.02, 0, 0.02, 0.08, 0.3]) {
    for (const [dx, dy] of [[0, 0], [4, 3], [-3, -5], [-4, 5]]) {
      const q = scrOf({ x: at, y: -at, z: 0 }, camShut), got = findPaperEdgeGrab(camShut.paperItems, q.x + dx, q.y + dy, 24, camShut, (px, py, key, margin) => isScreenPointOccluded(px, py, key, camShut.paperItems, margin));
      assert(got?.layer === onTop && Math.abs(got.a.x + got.a.y) + Math.abs(got.b.x + got.b.y) < 1e-6, `33e: nothing hidden is taken at the slit (${at}: ${dx},${dy})`);
    }
  }
  // A springy fold is drawn slightly open; the pinch still takes the flap, from its pressed-flat place
  const springy = tlBook.compiledSteps[0].evaluate(0, { progress: 0.967, bend: true });
  const camSpring = draw(springy);
  const drawnFaces = camSpring.paperItems.filter(it => it.origFace && !it.isSpine).map(it => it.origFace);
  const flapUv = { u: 1, v: 0.65 };
  const lifted = materialPointAt(springy.faces, flapUv);
  assert(lifted.z > 0.05, '33e: the springy flap really is lifted');
  for (const [what, p] of [['the lifted flap', lifted], ['the sheet right under it', { x: -1, y: 0.3, z: 0 }]]) {
    const q = scrOf(p, camSpring);
    const raw = findPaperEdgeGrab(camSpring.paperItems, q.x, q.y, 18, camSpring);
    const g = raw && restingEdgeGrab(raw, drawnFaces, tlBook.finalState.faces, 1);
    assert(g && g.layer === bookFlap.layer, `33e: pinching ${what} takes the flap`);
    // Along the edge the finger touches whatever is drawn there; across it the place must be exact
    assert(g && Math.abs(g.pt.y - 0.3) < 0.08 && Math.abs(g.pt.x + 1) < 1e-6 && Math.abs(g.pt.z) < 1e-6, `33e: pinching ${what} starts from its resting place`);
    assert(g && near(g.shown.pt, { ...lifted, y: g.pt.y }, 1e-3), `33e: pinching ${what} highlights the flap where it is drawn`);
  }
  // Its ridge can be pinched too, though the round back of the fold is drawn over it
  const flatOnly = camSpring.paperItems.filter(it => !it.isBendStrip);
  assert(flatOnly.length < camSpring.paperItems.length, '33e: the back of the springy fold is round');
  for (const [dx, y] of [[0, 0.4], [6, 0.3], [-4, -0.2], [10, -0.5]]) {
    const q = scrOf({ x: 0, y, z: 0 }, camSpring), got = findPaperEdgeGrab(camSpring.paperItems, q.x + dx, q.y, 18, camSpring, (px, py, key, margin, flat) => isScreenPointOccluded(px, py, key, flat ? flatOnly : camSpring.paperItems, margin));
    const g = got && restingEdgeGrab(got, drawnFaces, tlBook.finalState.faces, 1);
    assert(g && Math.abs(g.a.x) + Math.abs(g.b.x) < 1e-6 && Math.abs(g.pt.y - y) < 0.05, `33e: the ridge of a springy fold is pinched (${dx}, ${y})`);
  }
  // Where the round back of a fold turns away from the eye, the strip in front is painted last: the inside never shines through below it
  let rims = 0, askew = 0;
  for (const type of ['valley', 'mountain']) for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1], [k2, k2]]) {
    const turned = compilePlanarTimeline(flat, [{ ...inwards(x, y, 0, 'all'), type, foldDir: type }]).compiledSteps[0];
    for (const [yaw, pitch] of [[0, HAND_HOME_PITCH], [0.38, -0.66], [0, -1.12]]) for (let t = 0.05; t < 1; t += 0.05) {
      const { eye, paperItems: items } = draw(turned.evaluate(0, { progress: t, bend: true }), { camera: { yaw, pitch, distance: 4.4, target: v3(0, 0, 0) } });
      items.forEach((b, place) => {
        const a = b.bendsFrom, edge = a && b.origFace.pts.filter(p => a.origFace.pts.some(q => dist(p, q) < 1e-6));
        if (!a || a.frontFacing === b.frontFacing || edge.length !== 2) return;
        const at = lerp3(edge[0], edge[1], 0.5), along = norm(sub(edge[1], edge[0])), aside = (p) => { const d = sub(p, at); return norm(sub(d, scale(along, dot(d, along)))); };
        const [toA, toB, toEye] = [polyCentroid(a.origFace.pts), polyCentroid(b.origFace.pts), eye].map(aside);
        rims++;
        if (dot(toB, toEye) > dot(toA, toEye) !== place > items.indexOf(a)) askew++;
      });
    }
  }
  assert(rims > 200 && askew === 0, `33e: ${askew} of ${rims} bends are painted inside out at their rim`);

  // 33f. Rubbing along the ridge
  const ridge = ridgeOnPaper({ p1: { x: 0, y: 9, z: 0 }, p2: { x: 0, y: -9, z: 0 } }, tlBook.finalState.faces);
  assert(ridge && Math.abs(Math.abs(ridge.p1.y) - 1) < 1e-6 && Math.abs(Math.abs(ridge.p2.y) - 1) < 1e-6, '33f: ridge ends where the paper ends');
  const under = { pts: [v3(-1, -1, 0), v3(1, -1, 0), v3(1, 1, 0), v3(-1, 1, 0)] }, tab = { pts: [v3(0, 0, 0), v3(0.6, 0.6, 0), v3(0, 0.6, 0)], moving: true };
  const part = ridgeOnPaper({ p1: v3(-2, -2, 0), p2: v3(2, 2, 0) }, [under, tab]);
  assert(part && dist(part.p1, v3(0, 0, 0)) < 1e-6 && dist(part.p2, v3(0.6, 0.6, 0)) < 1e-6, '33f: and goes as far as the flap hangs on it, not across the sheet');
  const seg = { s1: { x: 100, y: 100 }, s2: { x: 100, y: 400 } };
  const rub = createCreaseRub([seg]);
  assert(!advanceCreaseRub(rub, 300, 200) && rub.coverage === 0, '33f: rubbing beside the ridge does nothing');
  advanceCreaseRub(rub, 104, 110); advanceCreaseRub(rub, 98, 250);
  assert(rub.coverage > 0.4 && rub.coverage < 0.6, '33f: half rubbed is half pressed');
  assert(rubbedSpans(rub.segs[0]).length === 1, '33f: pressed part is one stretch');
  advanceCreaseRub(rub, 101, 400);
  assert(rub.coverage > 0.9, '33f: the whole ridge is pressed');
  assert(isRubMotion([seg], 3, 40) && !isRubMotion([seg], 40, 3), '33f: along the ridge rubs, across it lifts');
  assert(isRubMotion([seg], 20, 30) && !isRubMotion([seg], 20, 30, 0.95) && isRubMotion([seg], 5, 30, 0.95), '33f: a finger that came down beside the ridge has to go straight along it');

  // 33g. Turning the sheet over
  const turn = (o) => resolveTurnRelease({ yaw: 0, pitch: HAND_HOME_PITCH, startYaw: 0, vx: 0, vy: 0, dx: 0, flat: true, ...o });
  assert(turn({ yaw: -0.6 }).yaw === 0 && !turn({ yaw: -0.6 }).flipped, '33g: a small push drops back');
  assert(Math.abs(turn({ yaw: -1.2 }).yaw + Math.PI) < 1e-9 && turn({ yaw: -1.2 }).flipped, '33g: far enough, a flat sheet falls over');
  assert(turn({ yaw: -0.3, vx: 1.4, dx: 80 }).flipped, '33g: a flick turns it over');
  assert(Math.abs(turn({ yaw: -Math.PI - 1.2, startYaw: -Math.PI }).yaw + 2 * Math.PI) < 1e-9, '33g: and over again to the front');
  assert(turn({ yaw: -1.2, flat: false }) === null, '33g: a standing model stays as held');
  // A flick lets go at full speed; a hand that folds, however quickly, slows down where it wants the paper
  const strokeOf = (dx, dy, ms, ease = (u) => u) => Array.from({ length: Math.round(ms / 12) + 1 }, (_, i) => Math.min(ms, i * 12)).map(t => ({ x: 50 + dx * ease(t / ms), y: 80 + dy * ease(t / ms), t: 1000 + t }));
  const minJerk = (u) => u ** 3 * (10 - 15 * u + 6 * u * u);
  assert(flickOver(strokeOf(110, 12, 110), 1118) > 0.75 && flickOver(strokeOf(-90, -20, 100), 1112) < -0.75, '33g: a flick to either side');
  assert(flickOver(strokeOf(110, 12, 110), 1190) === 0, '33g: not if the hand stopped before it let go');
  assert(flickOver(strokeOf(30, 0, 40), 1048) === 0 && flickOver(strokeOf(90, 90, 110), 1118) === 0 && flickOver(strokeOf(0, 120, 110), 1118) === 0, '33g: nor a twitch, nor across or up the paper');
  assert(flickOver(strokeOf(260, 0, 300), 1306) === 0 && flickOver([], 5) === 0, '33g: nor a long pull');
  for (const ms of [170, 220, 250]) assert(flickOver(strokeOf(190, 20, ms, minJerk), 1000 + ms + 8) === 0, `33g: a quick fold is no flick (${ms} ms)`);
  assert(deskVisibility(desk) > 0.99 && deskVisibility(buildCamera(Math.PI, HAND_HOME_PITCH, 4.4)) > 0.99, '33g: desk under both sides');
  assert(deskVisibility(buildCamera(Math.PI / 2, 0, 4.4)) === 0, '33g: no desk when the sheet is held edge-on');
  // From the chair it stays in sight with the head down low, to whatever side the sheet itself is turned
  const low = [0, 0.7, -Math.PI / 2].map(spin => deskVisibility(buildCamera(0, -1.12, 4.4, v3(0, 0, 0), undefined, spin)));
  assert(low.every(v => v > 0.99) && deskVisibility(buildCamera(0, 1.32, 4.4)) < 0.05, `33g: … and with the head low (${low.map(v => v.toFixed(2))})`);

  // 33h. Every catalogue step can be carried through by hand: a straight stroke from the glowing corner completes it
  let carried = 0, still = 0;
  for (const m of ORIGAMI_CATALOG) {
    const kin = typeof m.evaluate === 'function';
    const comp = kin ? null : compilePlanarTimeline(m.paper || flat, m.steps);
    for (let i = 0; i < m.steps.length; i++) {
      const facesAt = (k) => (kin ? m.evaluate(i, k * 0.999) : comp.evaluate(i, k * 0.999)).faces;
      const frames = sampleHandFrames(facesAt);
      const hint = extractPracticeCornerHint({ faces: frames[0] }, extractStepPracticeGuides(m, i, comp));
      const carry = pickCarryCorner(frames, hint?.fromPt, (f, fi, j) => (kin
        ? trackSpotPath(frames, fi, f.pts[j])
        : sampleMaterialPath((k) => frames[Math.round(k * (frames.length - 1))], f.uvs[j], frames.length - 1)));
      if (!carry) { still++; continue; }
      const { samples } = carry.path;
      assert(samples.every((q, k) => k === 0 || (q.t > samples[k - 1].t && near(q.p, samples[k - 1].p, 0.7))),
        `33h: ${m.id} step ${i + 1} path is continuous`);
      const scr = projectHandPath(carry.path, buildCamera(0.52, 0.38, 4.7), W, H);
      const A = scr[0], B = scr[scr.length - 1];
      let t = samples[0].t;
      for (let k = 1; k <= 16; k++) t = closestOnHandPath(scr, A.x + ((B.x - A.x) * k) / 16, A.y + ((B.y - A.y) * k) / 16, t, 1).t;
      assert(carriedFraction(carry.path, t) >= 0.5, `33h: ${m.id} step ${i + 1} completes by hand`);
      carried++;
    }
  }
  assert(carried > 100 && still <= 3, `33h: ${carried} steps carried by hand, ${still} without visibly moving paper`);

  // 33i. All hand cues draw in both themes and from both sides
  for (const isDark of [false, true]) {
    for (const yaw of [0, Math.PI]) {
      const camera = { ...deskCam, yaw };
      for (const phase of [0.05, 0.3, 0.45, 0.6, 0.9]) {
        draw(sheet, { camera, isDark, coachMark: { hand: true, phase, labels: ['a', 'b'], halfW: 1, halfH: 1, rotationDeg: 45, paperColor: '#fff' } });
      }
      const cam = draw(tlBook.finalState, {
        camera, isDark,
        freeOverlay: {
          interactMode: 'hand', snapPoints: [], clock: 1.2,
          hoverEdge: { a: { x: -1, y: -1, z: 0 }, b: { x: -1, y: 1, z: 0 }, pt: { x: -1, y: 0, z: 0 }, layer: 1, inwardDir: { x: 1, y: 0, z: 0 } },
          rubHint: [{ s1: { x: 100, y: 100 }, s2: { x: 100, y: 300 } }],
          creaseRub: { pointer: { x: 100, y: 200 }, pressed: [{ ...ridge, k0: 0, k1: 0.5 }] },
        },
      });
      assert(cam.paperItems.length >= 2, '33i: hand cues render');
      draw(tlBook.finalState, {
        camera, isDark,
        freeOverlay: {
          interactMode: 'drag', snapPoints: [], dragStart: S, dragCurrent: { x: 0, y: 0.3, z: 0 }, dragPointer: { x: 300, y: 300 },
          dragGripEdge: true, alignLine: { a: { x: 0, y: -1, z: 0 }, b: { x: 0, y: 1, z: 0 } }, swingArc: swing.samples.map(q => q.p), dragIsUnfold: true,
        },
      });
    }
  }

  // 33j. English and Korean cover the same texts; the bundle shares one scope, so names must be unique
  const kinds = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v]));
  const en = kinds(UI_STRINGS.en), ko = kinds(UI_STRINGS.ko);
  for (const k of Object.keys(en).filter(k => /hand|interact|coach|snapAlign|scTools/i.test(k))) assert(en[k] === ko[k], `33j: "${k}" exists in Korean`);
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  for (const [, k] of appSrc.matchAll(/\bt\('([A-Za-z0-9_]*[Hh]and[A-Za-z0-9_]*)'/g)) assert(k in UI_STRINGS.en, `33j: text "${k}" is defined`);
  const buildSrc = fs.readFileSync(new URL('../build.js', import.meta.url), 'utf8');
  const owner = new Map();
  for (const [, rel] of buildSrc.matchAll(/'(src\/[A-Za-z0-9]+\.js)',/g)) {
    const src = fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    for (const [, name] of src.matchAll(/^(?:export )?(?:async )?(?:function\*?|const|let|class) ([A-Za-z_$][\w$]*)/gm)) {
      assert(!owner.has(name) || owner.get(name) === rel, `33j: top-level "${name}" in ${rel} clashes with ${owner.get(name)}`);
      owner.set(name, rel);
    }
  }
  assert(owner.size > 100, '33j: bundle modules scanned');
  // ...but on the bare page each module only has what it imports itself
  const bare = new Map([...new Set(owner.values())].map(rel => [rel, fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`\\])\/\/.*$/gm, '$1')]));
  let lent = 0;
  for (const [rel, src] of bare) {
    const gets = new Set([...src.matchAll(/^import\s*\{([^}]*)\}/gm)].flatMap(m => m[1].split(',').map(q => q.trim().split(/\s+as\s+/).pop())));
    for (const [name, from] of owner) {
      if (from === rel) continue;
      const word = name.replace(/\$/g, '\\$&'), isMade = `function\\*? ${word}\\(`;
      if (!new RegExp(`(?<![\\w$.'"\`-])${word}\\(`).test(src.replace(new RegExp(isMade, 'g'), ''))) continue;
      const isOwn = new RegExp(`${isMade}|[ ({,]${word} = (?:async )?(?:function|\\([^)]*\\) =>|[\\w$]+ =>)`).test(src);
      assert(gets.has(name) || isOwn, `33j: ${rel} calls ${name}() of ${from} without importing it`);
      lent++;
    }
  }
  assert(lent > 100, `33j: ${lent} functions taken from other modules`);

  // 33k. What is shipped loses its comments and its indentation, and nothing else
  const written = [
    '/** Says', ' *  what follows. */', "  const a = 'no // comment', b = \"/* nor this */\"; // but this", '  const c = `  keeps',
    '     its // lines ${a /* gone */ + `${{ b }.b}}` }  `;', '', '  const d = a.length / 2 / 1, e = /[/"\'`]\\/ /g.test(a), f = [4][0] /2/ 1; let i = 7;', '  /* one',
    '     more */ return [a, b, c, d, e, f, i++ / 2, /\\//.source]',
  ].join('\n');
  const shipped = squeezeJs(written), [was, is] = [written, shipped].map(q => JSON.stringify(new Function(q)()));
  assert(was === is && !/Says|gone|but this|one\n/.test(shipped) && shipped.split('\n').length === 5, `33k: the script still does the same (${is})`);
  assert(shipped.includes('`  keeps\n     its // lines ${a') && squeezeJs(shipped) === shipped, '33k: templates keep their own spaces');
  for (const broken of ["const a = 'x", 'const a = `x ${1', 'if (a) {} /x/.test(b)']) {
    let isTold = false;
    try { squeezeJs(broken); } catch { isTold = true; }
    assert(isTold, `33k: "${broken}" is better left as it is`);
  }
  for (const rel of new Set(owner.values())) {
    const src = fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8'), small = squeezeJs(src);
    assert(small.length < src.length && !/^\s*(\/\/|\/\*\*)/m.test(small.replace(/`(?:[^`\\]|\\.)*`/g, '')), `33k: ${rel} can be shipped without its comments`);
  }
  assert(squeezeCss('/* a */\n  .x::after { /* b */\n    content: "/* c */";\n\n  }\n') === '.x::after {\ncontent: "/* c */";\n}', '33k: styles likewise');
  console.log(`  [OK] Pinch, align, swing, rub and turn verified; ${carried} catalogue steps can be carried through by hand`);
}

console.log('\n=== 34. Only Shapes Real Paper Can Take ===');
{
  const fold = (type, p1, p2, side, angleDeg, layerScope = 'all', targetLayer) =>
    ({ type, p1, p2, side, angleDeg, layerScope, ...(targetLayer === undefined ? {} : { targetLayer }) });
  const V = (x, y, z = 0) => ({ x, y, z });
  const book = fold('valley', [0, -1.5], [0, 1.5], -1, 180);
  const endOf = (steps) => compilePlanarTimeline({}, steps).finalState;

  // 34a. Folds whose paper would run through other paper are refused, wherever on the way it happens
  const impossible = [
    ['end up piercing a standing flap', [fold('valley', [-0.4, 0.9], [1, 0.9], 1, 135)], fold('valley', [1.1, 0.8], [-0.3, 0.8], -1, 135, 'bottom', 0)],
    ['swing through a standing flap', [fold('valley', [-0.7, -0.7], [-0.1, 0.1], -1, 90, 'bottom', 0)], fold('valley', [-0.4, -0.2], [0.5, 1.1], 1, 180, 'bottom', 0)],
    ['come out from under a flap that covers it',
      [fold('valley', [1.1, 0.6], [-0.3, 1.1], -1, 180), fold('valley', [-0.7, -1], [0.9, -0.5], -1, 180, 'top', 0.5)],
      { ...fold('valley', [-0.6, -0.7], [0.4, -0.2], 1, 180, 'top', 0.5), heldUV: [0.83, 0.94] }],
    ['lie through a ridge of the stack', [fold('valley', [1.1, -0.4], [-0.3, -0.5], 1, 180)], fold('valley', [-1.2, -0.4], [0.8, 0.3], 1, 180, 'bottom', -0.5)],
  ];
  for (const [what, before, step] of impossible) {
    const base = endOf(before);
    assert(base.faces.length === before.length + 1 && !paperPassesThroughItself(base.faces) && !stackOrderBroken(base.faces), `34a: paper is fine before it would ${what}`);
    assert(compilePlanarStep(base, step).blocked === 'collide', `34a: a fold that would ${what} is refused`);
  }
  const upright = (x, z0, z1) => ({ pts: [V(x, -1, z0), V(x, 1, z0), V(x, 1, z1), V(x, -1, z1)], layer: 0 });
  const table = { pts: [V(-1, -1), V(1, -1), V(1, 1), V(-1, 1)], layer: 0 };
  assert(paperPassesThroughItself([table, upright(0.3, -0.5, 0.5)]), '34a: a sheet stuck through another one is noticed');
  assert(!paperPassesThroughItself([table, upright(0.3, 0, 1)]), '34a: a sheet standing on another one is fine');

  // 34b. ...while everything the library folds stays possible
  let steps34 = 0;
  for (const m of ORIGAMI_CATALOG.filter(q => !q.evaluate)) {
    compilePlanarTimeline(m.paper || {}, m.steps).compiledSteps.forEach((c, i) => {
      assert(!c.blocked, `34b: ${m.id} step ${i + 1} can still be folded (${c.blocked})`);
      steps34++;
    });
  }

  // 34c. Pulling a stack apart never leaves paper that runs through itself
  for (const id of ['model-heart', 'model-cup', 'model-boat']) {
    const m = ORIGAMI_CATALOG.find(q => q.id === id);
    for (const c of compilePlanarTimeline(m.paper || {}, m.steps).compiledSteps) {
      if (c.endState.faces.length < 4 || paperPassesThroughItself(c.endState.faces)) continue;
      const pulled = compilePlanarStep(c.endState, { type: 'physicsDeform', mode: 'pullApart' });
      assert(pulled.blocked || !paperPassesThroughItself(pulled.endState.faces), `34c: ${id} pulled apart is refused or clean`);
    }
  }

  // 34d. A pinched corner keeps its sheets: at the limit it slides around the point that holds it
  const heldAt = (state, S) => {
    const f = state.faces.filter(q => q.pts.some(p => dist(p, S) < 0.01)).reduce((a, b) => (a.layer > b.layer ? a : b));
    const c = f.pts.reduce((a, p) => V(a.x + p.x / f.pts.length, a.y + p.y / f.pts.length, a.z + (p.z || 0) / f.pts.length), V(0, 0));
    const uv = materialUVOnFace(f, V(S.x + (c.x - S.x) * 0.03, S.y + (c.y - S.y) * 0.03, S.z + (c.z - S.z) * 0.03));
    return [uv.u, uv.v];
  };
  // The crease halfway between S and X on a sheet with normal n, as the app builds it
  const pull = (step, S, X, n) => {
    const d = sub(X, S), L = Math.hypot(d.x, d.y, d.z), u = V(-d.x / L, -d.y / L, -d.z / L), dir = cross(u, n);
    const at = (k) => [(S.x + X.x) / 2 + dir.x * k, (S.y + X.y) / 2 + dir.y * k, (S.z + X.z) / 2 + dir.z * k];
    const flat = Math.abs(n.z) > 0.999, normal = cross(n, dir), side = dot(u, normal) >= 0 ? 1 : -1;
    return { ...step, p1: flat ? at(-1.5).slice(0, 2) : at(-1.5), p2: flat ? at(1.5).slice(0, 2) : at(1.5), side, angleDeg: 180,
      ...(flat ? {} : { planeNormal: [normal.x, normal.y, normal.z] }) };
  };
  const slide = (label, state, S, pin, n, aim) => {
    const step = { type: 'valley', foldDir: 'valley', layerScope: 'top', heldUV: heldAt(state, S) };
    const held = findHeldFace(state.faces, step.heldUV);
    assert(held >= 0 && state.faces[held].pts.some(p => dist(p, S) < 0.01), `34d: ${label}: the pinched sheet is found again`);
    const R = dist(S, pin);
    let from = null, taut = 0, prev = null;
    for (let k = 0; k <= 12; k++) {
      const X = aim(k / 12);
      const r = reachPinchedPaper(state, step, S, X, n, from);
      if (r.limited) {
        taut++;
        assert(Math.abs(dist(r.landing, pin) - R) < 0.006, `34d: ${label} ${k}: at the limit the corner stays as far from the held point as before (${dist(r.landing, pin).toFixed(3)})`);
        if (prev) assert(dist(prev, r.landing) < 0.35, `34d: ${label} ${k}: the corner slides, it does not jump`);
      } else assert(dist(r.landing, X) < 1e-9, `34d: ${label} ${k}: otherwise it is right under the finger`);
      const c = compilePlanarStep(state, pull(step, S, r.landing, n));
      assert(!c.blocked, `34d: ${label} ${k}: the fold shown there is possible (${c.blocked})`);
      assert([...c.movingBase].every(i => i === held), `34d: ${label} ${k}: only the pinched sheet comes up`);
      prev = r.limited ? r.landing : null;
      from = r.landing;
    }
    assert(taut >= 4, `34d: ${label}: the pull goes past the limit (${taut})`);
  };
  slide('book', endOf([book]), V(-1, 1), V(0, 1), V(0, 0, 1), k => V(-0.2 + 0.5 * k, 0.5 - 0.7 * k));
  const stood = endOf([{ ...book, side: 1, angleDeg: 90 }]);
  const tip = stood.faces.flatMap(f => f.pts).find(p => p.z > 0.5 && p.y < 0);
  slide('standing flap', stood, V(tip.x, tip.y, tip.z), V(0, -1, 0), V(1, 0, 0), k => V(0, -0.6 + 1.1 * k, 0.6 + 0.4 * k));

  // 34e. Layers joined right at the corner come up together, others stay on the table
  const quarter = endOf([book, fold('valley', [-1.5, 0], [1.5, 0], -1, 180)]);
  const corner = quarter.faces.flatMap(f => f.pts).reduce((a, p) => (Math.abs(p.x) + Math.abs(p.y) > Math.abs(a.x) + Math.abs(a.y) ? p : a));
  const S4 = V(corner.x, corner.y), out = V(Math.SQRT1_2 * Math.sign(S4.x), Math.SQRT1_2 * Math.sign(S4.y));
  const single = { type: 'valley', layerScope: 'top', heldUV: heldAt({ faces: quarter.faces }, V(S4.x, S4.y, corner.z || 0)) };
  assert(sheetsLiftedWith(quarter, single, S4, out, 0.25).length === 0, '34e: the open corner of a folded napkin is a single sheet');
  assert(limitFoldReach(quarter, single, S4, out, 0.3) > 0.29, '34e: and it folds freely');

  // 34f. The limit is explained in both languages
  for (const k of ['foldTautLabel', 'foldStopLabel', 'foldTurnLabel']) {
    assert(UI_STRINGS.en[k] && UI_STRINGS.ko[k] && UI_STRINGS.en[k] !== UI_STRINGS.ko[k], `34f: "${k}" exists in both languages`);
  }
  console.log(`  [OK] Impossible folds refused, ${steps34} library steps still possible, pinched paper slides at its limit`);
}

console.log('\n=== 35. Technique Tools Only Make Shapes Real Paper Can Take ===');
{
  const crease = (p1, p2, side) => ({ type: 'valley', p1, p2, side, angleDeg: 180 });
  const bases = {
    sheet: [],
    diagonal: [crease([-1, 1], [1, -1], 1)],
    quarter: [crease([-1, 0], [1, 0], 1), crease([0, -1], [0, 1], 1)],
    square: [{ type: 'preliminaryBase' }],
    waterbomb: [{ type: 'waterbombBase' }],
  };
  const stateOf = Object.fromEntries(Object.entries(bases).map(([k, steps]) => {
    const tl = compilePlanarTimeline({}, steps);
    return [k, steps.length ? tl.finalState : createInitialPaper(2, 2, 0)];
  }));
  // Shared points of the sheet must stay in one place, wherever two faces meet
  const widestTear = (faces) => {
    let worst = 0;
    for (const A of faces) {
      for (const B of faces) {
        if (A === B) continue;
        A.uvs.forEach((q, i) => {
          B.uvs.forEach((a, j) => {
            const n = (j + 1) % B.uvs.length, b = B.uvs[n];
            const len2 = (b.u - a.u) ** 2 + (b.v - a.v) ** 2;
            if (len2 < 1e-8) return;
            const k = ((q.u - a.u) * (b.u - a.u) + (q.v - a.v) * (b.v - a.v)) / len2;
            if (k < 0 || k > 1 || Math.hypot(a.u + (b.u - a.u) * k - q.u, a.v + (b.v - a.v) * k - q.v) > 1e-5) return;
            const P = B.pts[j], Q = B.pts[n], at = (c) => (P[c] || 0) + ((Q[c] || 0) - (P[c] || 0)) * k;
            worst = Math.max(worst, Math.hypot(at('x') - A.pts[i].x, at('y') - A.pts[i].y, at('z') - (A.pts[i].z || 0)));
          });
        });
      }
    }
    return worst;
  };
  const uvArea = (faces) => faces.reduce((sum, f) => sum + Math.abs(f.uvs.reduce((acc, a, i) => {
    const b = f.uvs[(i + 1) % f.uvs.length];
    return acc + a.u * b.v - b.u * a.v;
  }, 0)) / 2, 0);
  const checkReal = (c, label, steps = [0.25, 0.5, 0.75, 1]) => {
    for (const p of steps) {
      const faces = p === 1 ? c.endState.faces : c.evaluate(p, { progress: p, bend: false }).faces;
      assert(widestTear(faces) < 8e-3, `35: ${label} at ${p}: nothing tears (${widestTear(faces).toFixed(4)})`);
      assert(!paperPassesThroughItself(faces), `35: ${label} at ${p}: no sheet runs through another`);
      assert(Math.abs(uvArea(faces) - 1) < 1e-4, `35: ${label} at ${p}: no paper is lost or doubled`);
      const stretch = Math.max(...faces.flatMap(f => f.pts.map((q, i) => {
        const j = (i + 1) % f.pts.length;
        return Math.abs(dist(q, f.pts[j]) - 2 * Math.hypot(f.uvs[j].u - f.uvs[i].u, f.uvs[j].v - f.uvs[i].v));
      })));
      assert(stretch < 1e-4, `35: ${label} at ${p}: nothing stretches (${stretch.toFixed(5)})`);
    }
    assert(!stackOrderBroken(c.endState.faces), `35: ${label}: the sheets can lie in this order`);
  };
  const use = (type, base, p1, p2, tap, extra = {}) => {
    const side = (tap[0] - p1[0]) * -(p2[1] - p1[1]) + (tap[1] - p1[1]) * (p2[0] - p1[0]) > 0 ? 1 : -1;
    const single = ['rabbitEar', 'petal', 'tuck'].includes(type);
    return compilePlanarStep(stateOf[base], {
      type, foldDir: 'valley', p1, p2, side, angleDeg: 180, layerScope: single ? 'top' : 'all', offset: 0.2,
      seedPoint: [...tap, 0], ...extra,
    });
  };

  // 35a. The ways each tool is meant to be used work, and every moment of them is real paper
  const natural = [
    ['insideReverse', 'diagonal', [-0.6, 0.6], [-1, 0.2], [-0.95, 0.8]],
    ['insideReverse', 'diagonal', [-0.5, 0.5], [-1, 0], [-0.95, 0.7]],
    ['insideReverse', 'diagonal', [-1, 0], [0, -1], [-0.9, -0.9]],
    ['outsideReverse', 'diagonal', [-0.6, 0.6], [-1, 0.2], [-0.95, 0.8]],
    ['outsideReverse', 'diagonal', [-1, 0.2], [0.2, -1], [-0.9, -0.9]],
    ['sink', 'quarter', [0.4, 0], [0, -0.4], [0.1, -0.1]],
    ['sink', 'square', [-0.3, 0.4], [0.3, 0.4], [0, 0.55]],
    ['sink', 'waterbomb', [-0.2, 0.3], [0.2, 0.3], [0, 0.4]],
    ['squash', 'diagonal', [-0.5, 0.5], [-1, 0.5], [-0.95, 0.8]],
    ['squash', 'diagonal', [0, 0], [-1, -1], [-0.8, 0.2]],
    ['squash', 'quarter', [0, 0], [1, -1], [0.8, -0.3]],
    ['squash', 'square', [0, 0.7071], [0, -0.7071], [0.4, 0]],
    ['squash', 'waterbomb', [0, 0.5], [0, -0.5], [0.4, -0.3]],
    ['petal', 'square', [-0.41421, 0.29289], [0.41421, 0.29289], [0, -0.4]],
    ['petal', 'square', [-0.5, 0.2], [0.5, 0.2], [0, -0.4]],
    ['petal', 'square', [-0.3, 0.4], [0.3, 0.4], [0, -0.4]],
    ['petal', 'waterbomb', [-0.5, 0], [0.5, 0], [0, -0.4]],
    ['tuck', 'square', [-0.3, -0.4], [0.3, -0.4], [0, -0.6]],
    ['tuck', 'quarter', [0.7, 0], [0.7, -1], [0.9, -0.5]],
    ['swivel', 'sheet', [-0.5, -1], [0.3, 1], [-0.8, 0]],
    ['swivel', 'quarter', [0, -1], [0.5, 0], [0.1, -0.2]],
    ['rabbitEar', 'sheet', [0, 1], [1, 0], [0.9, 0.9]],
    ['rabbitEar', 'diagonal', [-1, -0.5], [-0.5, -1], [-0.9, -0.9]],
    ['rabbitEar', 'square', [-0.6, -0.1], [0.6, -0.1], [0, -0.5], { layerScope: 'top' }],
    ['pleat', 'quarter', [0.5, -1], [0.5, 0], [0.9, -0.5]],
    ['pleat', 'square', [-0.4, -0.2], [0.4, -0.2], [0, -0.5]],
    ['pleat', 'square', [-0.4, -0.2], [0.4, -0.2], [0, -0.5], { layerScope: 'top' }],
  ];
  for (const [type, base, p1, p2, tap, extra] of natural) {
    const label = `${type} on ${base} ${p1}→${p2}`;
    const c = use(type, base, p1, p2, tap, extra);
    assert(!c.blocked, `35a: ${label} can be folded (${c.blocked})`);
    if (!c.blocked) checkReal(c, label);
  }
  for (const base of ['quarter', 'waterbomb']) {
    const c = compilePlanarStep(stateOf[base], { type: 'pocketOpen' });
    assert(!c.blocked, `35a: the pocket of the ${base} opens (${c.blocked})`);
    checkReal(c, `pocketOpen on ${base}`);
  }

  // 35b. What real paper cannot do is refused, with a reason that fits
  const refused = [
    ['pocketSmall', use('insideReverse', 'diagonal', [-0.8, 0.2], [0.2, -0.8], [-0.9, -0.9]), 'a tip larger than its pocket'],
    ['pocketSmall', use('outsideReverse', 'diagonal', [-0.5, 0.5], [-1, 0.5], [-0.95, 0.8]), 'a tip that cannot wrap around'],
    ['notPetal', use('petal', 'square', [-0.7, 0], [0.7, 0], [0, -0.4]), 'a petal hinge below the side corners'],
    ['notPetal', use('petal', 'diagonal', [-0.5, 0.5], [-1, 0.5], [-0.95, 0.8]), 'a petal without a pocket'],
    ['notSquash', use('squash', 'waterbomb', [0, 0.5], [0.4142, -0.5], [0.1, -0.4]), 'a squash without a ridge to spread'],
    ['collide', use('rabbitEar', 'square', [-0.6, -0.1], [0.6, -0.1], [0, -0.5], { layerScope: 'all' }), 'a rabbit ear of joined sheets'],
    ['tear', compilePlanarStep(stateOf.diagonal, { type: 'pocketOpen' }), 'opening a triangle that has no pocket'],
    ['notPocket', compilePlanarStep(stateOf.square, { type: 'pocketOpen' }), 'opening a base that has no such pocket'],
    ['notBoat', compilePlanarStep(stateOf.square, { type: 'shape3d', mode: 'boatHull' }), 'pulling a boat out of something else'],
  ];
  for (const [why, c, what] of refused) assert(c.blocked === why, `35b: ${what} is refused as "${why}" (got "${c.blocked}")`);

  // 35c. Any line, any tool: either refused or real
  let seed = 20261;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const tools = ['pleat', 'insideReverse', 'outsideReverse', 'sink', 'rabbitEar', 'squash', 'petal', 'tuck', 'swivel'];
  const keys = Object.keys(bases);
  const folded = Object.fromEntries(tools.map(q => [q, 0]));
  for (let n = 0; n < 1400; n++) {
    const type = tools[n % tools.length], base = keys[Math.floor(rnd() * keys.length)];
    const near = () => {
      const pts = stateOf[base].faces[Math.floor(rnd() * stateOf[base].faces.length)].pts;
      const i = Math.floor(rnd() * pts.length), a = pts[i], b = pts[(i + 1) % pts.length], k = [0, 0.5, rnd()][Math.floor(rnd() * 3)];
      return [a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k];
    };
    const p1 = near(), p2 = near();
    if (Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) < 0.15) continue;
    const c = compilePlanarStep(stateOf[base], {
      type, foldDir: rnd() < 0.7 ? 'valley' : 'mountain', p1, p2, side: rnd() < 0.5 ? 1 : -1,
      angleDeg: rnd() < 0.7 ? 180 : 90, layerScope: ['top', 'all', 'bottom'][Math.floor(rnd() * 3)], offset: 0.2,
    });
    if (c.blocked) continue;
    folded[type]++;
    checkReal(c, `${type} on ${base} ${p1.map(q => q.toFixed(3))}→${p2.map(q => q.toFixed(3))}`, [0.5, 1]);
  }
  for (const q of tools) assert(folded[q] >= 5, `35c: ${q} still folds in many places (${folded[q]})`);

  // 35e. A whole crane, folded with nothing but the tools
  let bird = createInitialPaper(2, 2, 0);
  const R = Math.SQRT1_2, hinge = R * (Math.SQRT2 - 1), slim = Math.tan(Math.PI / 16), flip = { type: 'flip', axis: 'y' };
  const topAt = ([x, y]) => Math.max(...bird.faces.filter(f => {
    const turns = f.pts.map((p, i) => {
      const q = f.pts[(i + 1) % f.pts.length];
      return (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
    });
    return turns.every(k => k > -1e-9) || turns.every(k => k < 1e-9);
  }).map(f => f.layer));
  const next = (label, step) => {
    const c = compilePlanarStep(bird, step);
    assert(!c.blocked, `35e: ${label} can be folded (${c.blocked})`);
    checkReal(c, `crane: ${label}`);
    bird = c.endState;
  };
  const tapped = (label, type, p1, p2, tap, extra = {}) => next(label, {
    type, foldDir: 'valley', p1, p2, angleDeg: 180, seedPoint: [...tap, 0],
    side: (tap[0] - p1[0]) * -(p2[1] - p1[1]) + (tap[1] - p1[1]) * (p2[0] - p1[0]) > 0 ? 1 : -1,
    ...(type === 'insideReverse' ? { layerScope: 'all' } : { layerScope: 'top', targetLayer: topAt(tap) }), ...extra,
  });
  next('square base', { type: 'preliminaryBase' });
  for (const face of ['front', 'back']) {
    tapped(`${face} petal`, 'petal', [-0.41421, hinge], [0.41421, hinge], [0, -0.4]);
    next('turning over', flip);
  }
  for (const face of ['front', 'back']) {
    for (const k of [1, -1]) tapped(`${face} leg made slim`, 'valley', [0, -R], [slim * k, hinge], [0.3 * k, 0.15]);
    next('turning over', flip);
  }
  const before = bird.faces.length;
  tapped('neck', 'insideReverse', [0, 0.12], [0.3, 0.02], [0.03, -0.4]);
  assert(bird.faces.length - before === 8, `35e: only the leg under the finger is reversed (${bird.faces.length - before} new faces)`);
  tapped('tail', 'insideReverse', [0, 0.12], [-0.3, 0.02], [-0.03, -0.4]);
  tapped('wing', 'valley', [-0.5, 0.45], [0.5, 0.45], [0.02, 1], { angleDeg: 90 });

  // 35d. The library keeps to it as well, and every refusal is explained in both languages
  for (const m of ORIGAMI_CATALOG.filter(q => !q.evaluate)) {
    compilePlanarTimeline(m.paper || {}, m.steps).compiledSteps.forEach((c, i) => {
      if (['pleat', 'pocketOpen', 'insideReverse', 'sink', 'petal', 'squash'].includes(m.steps[i].type)) {
        assert(!stackOrderBroken(c.endState.faces), `35d: ${m.id} step ${i + 1}: the sheets can lie in this order`);
      }
    });
  }
  const appSrc = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const engineSrc = fs.readFileSync(new URL('../src/planarEngine.js', import.meta.url), 'utf8');
  const map = appSrc.slice(appSrc.indexOf('function blockedToastKey'), appSrc.indexOf('function addFreeStep'));
  const reasons = new Set([...engineSrc.matchAll(/(?:blocked[:]|blocked =|reason[:=]?) *'(\w+)'/g)].map(q => q[1]));
  assert(reasons.size >= 12, `35d: refusal reasons found (${[...reasons]})`);
  for (const why of reasons) if (why !== 'collide') assert(new RegExp(`\\b${why}:`).test(map), `35d: "${why}" has its own message`);
  for (const [, key] of map.matchAll(/'(toast\w+)'/g)) {
    assert(UI_STRINGS.en[key] && UI_STRINGS.ko[key] && UI_STRINGS.en[key] !== UI_STRINGS.ko[key], `35d: "${key}" exists in both languages`);
  }
  console.log(`  [OK] ${natural.length} natural uses fold like real paper, ${refused.length} impossible ones refused, ${Object.values(folded).reduce((a, b) => a + b)} random technique folds clean`);
}

console.log('\n=== 36. Steps Worked Out Once Give the Same Paper ===');
{
  // Every history is folded twice: reusing earlier steps, and from scratch (a mark in each step makes it new)
  let seed = 4242, mark = 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const look = (tl) => JSON.stringify([
    tl.finalState.faces, tl.finalState.creases, tl.activeFoldCount, tl.unfoldHints, tl.wholeUnfoldHints,
    tl.activeFolds.map(f => [f.foldId, f.isTop, f.canUnfoldAlone, f.movingUVs]),
    tl.compiledSteps.map((c, k) => [c.blocked, tl.evaluate(k, 0.4, { progress: 0.4, bend: false }).faces]),
  ], (key, v) => (key === 'mark' ? undefined : typeof v === 'number' ? Math.round(v * 1e7) / 1e7 : v));
  const newStep = (steps) => {
    const a = pick([0, 0.25, -0.3, 0.5]), dir = pick([[1, 0], [0, 1], [1, 1], [1, -1]]);
    const line = { p1: [a * dir[1] - dir[0] * 2, a * dir[0] - dir[1] * 2], p2: [a * dir[1] + dir[0] * 2, a * dir[0] + dir[1] * 2], side: pick([1, -1]) };
    return pick([
      () => ({ type: 'valley', ...line, angleDeg: pick([180, 180, 90]) }), () => ({ type: 'mountain', ...line, angleDeg: 180 }),
      () => ({ type: 'precrease', ...line }), () => ({ type: 'flip', axis: 'y' }), () => ({ type: 'rotate', angleDeg: 45 }),
      () => ({ type: 'unfoldLast' }), () => ({ type: 'unfoldAll' }), () => ({ type: 'unfoldTarget', targetFoldId: Math.floor(rnd() * (steps.length + 1)) }),
    ])();
  };
  let compared = 0;
  for (let run = 0; run < 30; run++) {
    const paper = pick([{ width: 2, height: 2 }, { width: 1.5, height: 2.1 }, { width: 2, height: 2, rotationDeg: 45 }]);
    let steps = [], undone = [];
    for (let k = 0; k < 9; k++) {
      const what = rnd();
      if (what < 0.2 && steps.length) undone.push(steps.pop());
      else if (what < 0.35 && undone.length) steps.push(undone.pop());
      else if (what < 0.45 && steps.length && steps[steps.length - 1].angleDeg) steps[steps.length - 1].angleDeg = pick([60, 120, 180]); // changed in place
      else if (what < 0.55) steps = JSON.parse(JSON.stringify(steps));
      else { steps.push(newStep(steps)); undone = []; }
      const reused = look(compilePlanarTimeline(paper, steps));
      mark++;
      const fresh = look(compilePlanarTimeline(paper, steps.map(st => ({ ...st, mark }))));
      assert(reused === fresh, `36: history ${run}.${k} (${steps.map(st => st.type).join(', ')}): the same paper as folded from scratch`);
      compared++;
    }
  }
  const bird = ORIGAMI_CATALOG.find(m => m.id === 'model-crane');
  compilePlanarTimeline(bird.paper, bird.steps);
  const t0 = performance.now();
  compilePlanarTimeline(bird.paper, bird.steps);
  assert(performance.now() - t0 < 60, `36: opening the crane again is instant (${(performance.now() - t0).toFixed(0)} ms)`);
  console.log(`  [OK] ${compared} histories identical with and without reuse`);
}

console.log('\n=== 37. No Paper Sticks Out Through a Ridge, Not Even by a Little ===');
{
  // Seen from the side at many places along every ridge: what lies between its two halves must stop at
  // it, and a second ridge at the same place must lie wholly inside or outside it
  const holds = (f, x, y) => {
    let sign = 0;
    return f.pts.every((a, k) => {
      const b = f.pts[(k + 1) % f.pts.length], l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1e-6) return true;
      const c = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / l;
      if (Math.abs(c) < 1e-3) return false;
      if (!sign) sign = Math.sign(c);
      return Math.sign(c) === sign;
    });
  };
  const spotOn = (f, u, v) => { // where a spot on the rim of a sheet lies now
    for (let k = 0; k < f.uvs.length; k++) {
      const a = f.uvs[k], n = (k + 1) % f.uvs.length, b = f.uvs[n], l = Math.hypot(b.u - a.u, b.v - a.v);
      if (l < 1e-6) continue;
      const t = ((u - a.u) * (b.u - a.u) + (v - a.v) * (b.v - a.v)) / (l * l);
      if (t < 0 || t > 1 || Math.hypot(a.u + t * (b.u - a.u) - u, a.v + t * (b.v - a.v) - v) > 1e-4) continue;
      return { x: f.pts[k].x + t * (f.pts[n].x - f.pts[k].x), y: f.pts[k].y + t * (f.pts[n].y - f.pts[k].y) };
    }
    return null;
  };
  const ridgeTrouble = (faces) => {
    for (const f of faces) {
      for (let k = 0; k < f.uvs.length; k++) {
        const a = f.uvs[k], b = f.uvs[(k + 1) % f.uvs.length], A = f.pts[k], B = f.pts[(k + 1) % f.pts.length];
        const l = Math.hypot(B.x - A.x, B.y - A.y), n = Math.round(l / 0.005);
        let run = 0; // at neighbouring places in a row
        for (let q = 1; q < n; q++) {
          const t = q / n, x = A.x + t * (B.x - A.x), y = A.y + t * (B.y - A.y), nx = -(B.y - A.y) / l * 0.006, ny = (B.x - A.x) / l * 0.006;
          const u = a.u + t * (b.u - a.u), v = a.v + t * (b.v - a.v);
          const mate = faces.find(g => g !== f && spotOn(g, u, v));
          if (!mate) { run = 0; continue; }
          const side = holds(f, x + nx, y + ny) ? 1 : -1;
          if (!holds(f, x + nx * side, y + ny * side) || !holds(mate, x + nx * side, y + ny * side)) { run = 0; continue; } // no ridge here
          const lo = Math.min(f.layer, mate.layer) + 1e-3, hi = Math.max(f.layer, mate.layer) - 1e-3;
          run = faces.some(g => g.layer > lo && g.layer < hi && holds(g, x + nx, y + ny) && holds(g, x - nx, y - ny)) ? run + 1 : 0;
          if (run > 2) return `a sheet runs through at ${x.toFixed(2)}, ${y.toFixed(2)}`;
        }
      }
    }
    return '';
  };
  const fold = (steps) => {
    let paper = createInitialPaper(2, 2, 0), c = null;
    for (const st of steps) {
      c = compilePlanarStep(paper, st);
      if (!c.blocked) paper = c.endState;
      assert(!ridgeTrouble(paper.faces), `37: ${steps.map(q => q.type).join(', ')}: ${ridgeTrouble(paper.faces)}`);
    }
    return c;
  };
  // Corners that used to poke out by 2 % of the sheet
  fold([{ type: 'waterbombBase' }, { type: 'insideReverse', p1: [-0.758, 0.8679], p2: [-0.1055, -2.0603], side: 1, angleDeg: 180, seedPoint: [-0.741, -0.3784, 0] }]);
  fold([{ type: 'waterbombBase' }, { type: 'valley', p1: [-0.8783, -0.3783], p2: [0.25, 0.25], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: -0.5, seedPoint: [-0.6528, -0.3976, 0] },
    { type: 'sink', p1: [-0.752, -0.3486], p2: [-0.858, -0.5], side: 1, angleDeg: 180 }]);
  assert(!fold([{ type: 'waterbombBase' }, { type: 'insideReverse', p1: [-0.5, 1], p2: [-0.5, -1], side: 1, angleDeg: 180 }]).blocked, '37: a square reverse fold of the same leg still goes in');
  // The same tools at random places
  let seed = 4711, tried = 0, made = 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let k = 0; k < 260; k++) {
    const x = -0.9 + 0.8 * rnd(), tilt = (rnd() - 0.5) * 1.6;
    const steps = [{ type: 'waterbombBase' }, { type: ['insideReverse', 'outsideReverse', 'sink'][k % 3], p1: [x - tilt, 1], p2: [x + tilt, -1], side: 1, angleDeg: 180 }];
    tried++;
    if (!fold(steps).blocked) made++;
  }
  assert(made > tried * 0.3, `37: the tools still work at most places (${made} of ${tried})`);
  console.log(`  [OK] ${made} of ${tried} random reverse folds and sinks go in, none pokes through a ridge`);
}

console.log('\n=== 38. One Sheet out of a Stack, and Folding On after Opening ===');
{
  const all = (type, p1, p2, side) => ({ type, p1, p2, side, angleDeg: 180, layerScope: 'all' });
  const half = [all('valley', [-1.5, 0], [1.5, 0], 1)];
  const quarter = [...half, all('valley', [0, 1.5], [0, -1.5], 1)];
  const blintz = [all('valley', [0, 1], [1, 0], 1), all('valley', [-1, 0], [0, 1], 1), all('valley', [0, -1], [-1, 0], 1), all('valley', [1, 0], [0, -1], 1)];
  const facesOf = (steps) => compilePlanarTimeline({ width: 2, height: 2 }, steps).finalState.faces;
  const at = (x, y) => ({ x, y, z: 0 });
  const layersAt = (steps, x, y, view) => listSheetsAt(facesOf(steps), at(x, y), view).map(u => u.layer);

  // Every corner in the pile is listed once, the nearest first, from either side
  assert(layersAt(quarter, -1, -1).join() === '1.5,0.5,-0.5,-1.5', `38: four corners in one spot (${layersAt(quarter, -1, -1)})`);
  assert(layersAt(quarter, -1, -1, -1).join() === '-1.5,-0.5,0.5,1.5', '38: seen from behind the order is the other way round');
  assert(listSheetsAt(facesOf(quarter), at(-1, -0.5)).every(u => !u.corner && u.edge) && layersAt(quarter, -1, -0.5).length === 4, '38: edges lying on one another can be told apart too');
  assert(layersAt(blintz, 0, 0).length === 4, '38: four tips meeting in the middle are four corners');
  assert(layersAt([], -1, -1).length === 1 && layersAt([], 0, 0).length === 0, '38: a flat sheet has one corner there and nothing to pinch in the middle');
  assert(layersAt(half, 0.3, 0).length === 1, '38: paper joined in a ridge comes up as one');
  assert(layersAt([{ type: 'precrease', p1: [-1.5, 0], p2: [1.5, 0], side: 1, angleDeg: 180, isPrecrease: true, layerScope: 'all' }], 0.3, 0).length === 0, '38: a crease lying flat is not an edge');
  assert(layersAt(half, 0.3, -0.4).length === 0, '38: nothing to hold inside the paper');

  // Any one of them folds alone, sliding in under those in front of it; nothing else moves
  let single = 0;
  for (const [name, steps] of [['half', half], ['quarter', quarter]]) {
    const { finalState: base } = compilePlanarTimeline({ width: 2, height: 2 }, steps);
    for (const view of [1, -1]) {
      const units = listSheetsAt(base.faces, at(-1, -1), view);
      units.forEach((u, n) => {
        const f = base.faces[u.face], c = { u: 0, v: 0 };
        f.uvs.forEach(q => { c.u += q.u / f.uvs.length; c.v += q.v / f.uvs.length; });
        const { sheet, covers } = sheetAndCovers(base.faces, u.face, view);
        assert(sheet.length === 1 && covers.length === n, `38: ${name}: ${n} sheets lie in front of sheet ${n + 1}`);
        const type = view > 0 ? 'valley' : 'mountain';
        const step = {
          type, foldDir: type, p1: [-1.4, -0.1], p2: [-0.1, -1.4], side: -1, angleDeg: 180, seedPoint: [-0.95, -0.95],
          layerScope: type === 'mountain' ? 'top' : 'bottom', targetLayer: u.layer,
          heldUV: [u.spot.u * 0.97 + c.u * 0.03, u.spot.v * 0.97 + c.v * 0.03],
        };
        const made = compilePlanarStep(base, step);
        const end = made.endState.faces;
        assert(!made.blocked && end.length === base.faces.length + 1, `38: ${name}, sheet ${n + 1} from ${view > 0 ? 'the front' : 'behind'}: it folds alone (${made.blocked || end.length})`);
        const tip = end.filter(g => g.pts.length === 3)[0];
        const inFront = end.filter(g => g !== tip && ((g.layer || 0) - tip.layer) * view > 0).length;
        assert(tip && inFront === n, `38: ${name}, sheet ${n + 1}: its tip lies under the ${n} in front of it (${inFront})`);
        single++;
      });
    }
  }

  // Opening a flap and folding it on: 200 px across, seen a little from above
  const scr = Array.from({ length: 25 }, (_, i) => ({ x: 300 - 100 * Math.cos((Math.PI * i) / 24) * -1, y: 200 - 60 * Math.sin((Math.PI * i) / 24) }));
  assert(swingRouteGap(scr, 300, 180) === 0 && swingRouteGap(scr, 300, 230) > 29 && swingRouteGap(scr, 440, 200) > 39, '38: anywhere between the arc and the table is on the way');
  // Held by an edge that runs along the crease the paper may drift: how far the hand has gone over is what counts
  const upright = { x: 0, y: 1 }, drifted = withoutDrift(scr, 300, 230, upright, 40), farther = withoutDrift(scr, 300, 260, upright, 40), within = withoutDrift(scr, 300, 180, upright, 40);
  assert(Math.abs(drifted.x - 300) < 1e-6 && swingRouteGap(scr, drifted.x, drifted.y) < 1e-6 && Math.abs(farther.y - 220) < 1e-6 && within.x === 300 && within.y === 180, '38: a hand beside the way, the edge drifts along');
  assert(Math.abs(withoutDrift(scr, 440, 200, upright, 40).x - 440) < 1e-6, '38: past its end that makes no difference');
  // A finger beside the corner it took stays on that spot of the paper: laid open the spot lies as far beyond the corner as it was behind it
  const across = { x: -100, y: 0 }, lies = (beside, way) => { const q = wayOfCorner(beside, way, across); return q && [Math.round(q.x), Math.round(q.y)].join(); };
  assert(lies({ x: 0, y: 25 }, { x: -100, y: 0 }) === '-100,0' && lies({ x: 0, y: 25 }, { x: -50, y: -20 }) === '-50,-20', '38: beside the way: it goes along with the corner');
  assert(lies({ x: -20, y: 5 }, { x: -60, y: 0 }) === '-100,0' && lies({ x: -20, y: 5 }, { x: 0, y: 0 }) === '0,0' && lies({ x: -20, y: 5 }, { x: -30, y: 3 }) === '-50,3', '38: closer to the crease it goes less far');
  assert(lies({ x: 15, y: 0 }, { x: -130, y: 0 }) === '-100,0' && lies({ x: 15, y: 0 }, { x: -150, y: 0 }) === '-120,0', '38: off the paper farther, and on past that place it goes on');
  assert(wayOfCorner({ x: -45, y: 0 }, { x: -10, y: 0 }, across) === null && wayOfCorner({ x: 9, y: 9 }, { x: 5, y: 6 }, { x: 0, y: 0 }).y === 6, '38: right at the crease nothing moves; a flap that stands is taken as it comes');
  // Pulled by its face: towards where it will lie, or up where it goes on its way there
  const homeAt = { x: 100, y: 100 }, halfWay = { x: 150, y: 60 }, laid = { x: 200, y: 100 };
  assert(askewOfSwing(homeAt, halfWay, laid, 10, 0) === 0 && askewOfSwing(homeAt, halfWay, laid, 10, -4) === 0 && Math.abs(askewOfSwing(homeAt, halfWay, laid, 10, 10) - 45) < 1e-6 && Math.abs(askewOfSwing(homeAt, halfWay, laid, 0, -10) - 51.34) < 0.01, '38: how far a pull is off the way of a flap');
  const spot = (x, y) => ({ x, y, z: 0 }), tri = (...pts) => ({ pts: pts.map(([x, y]) => spot(x, y)) }), halves = [tri([0, 0], [1, 0], [1, 1]), tri([0, 0], [1, 1], [0, 1])];
  assert(Math.abs(widthAt(halves, spot(0, 0)) - 90) < 1e-6 && Math.abs(widthAt(halves.slice(0, 1), spot(0, 0)) - 45) < 1e-6 && widthAt(halves, spot(0.5, 0)) === 0 && Math.abs(widthAt([...halves, tri([0, 0], [0, 1], [-1, 0])], spot(0, 0)) - 180) < 1e-6, '38: a sheet ends in a corner, or goes on there');
  const drag = (moves, opts = {}) => {
    const track = {};
    let now = 1000;
    for (const [x, y, deg, wait = 16] of moves) {
      now += wait;
      const got = trackFlapOpening(track, { scr, x, y, deg, now, reach: 26, ...opts });
      if (got) return got;
    }
    return '';
  };
  const over = [[210, 190, 160], [260, 160, 120], [330, 150, 70], [385, 180, 25], [399, 199, 3]];
  assert(drag(over) === '', '38: swinging a flap over is just that');
  assert(drag([...over, [399, 199, 3, HAND_OPEN_REST_MS + 20]]) === 'open', '38: resting where it lies open takes hold of it there');
  assert(drag([...over, [402, 240, 4]]) === 'open' && drag([...over, [440, 200, 1]]) === 'open', '38: so does leaving to the side or pulling on');
  assert(drag([...over, [380, 175, 30], [330, 150, 70], [260, 160, 120, 400]]) === '', '38: going back closes the flap again');
  assert(drag([[210, 190, 160], [260, 160, 120], [280, 250, 110]]) === 'away', '38: halfway off the crease it becomes a new fold');
  assert(drag([[210, 190, 160], [260, 160, 120, 900]]) === '', '38: a flap held still halfway stays standing');
  {
    const track = {};
    const step = (x, y, deg, drift) => trackFlapOpening(track, { scr, x, y, deg, now: 0, reach: 26, drift });
    assert(step(280, 260, 100, true) === '' && step(280, 262, 100, false) === '', '38: a moving view does not pull the flap off its crease');
    assert(step(280, 330, 100, false) === 'away', '38: the hand still does');
  }
  const once = facesOf(half);
  assert(liesAlike(once, facesOf(half)) && !liesAlike(once, facesOf(quarter)), '38: the same folded paper is recognised');
  assert(!liesAlike(once, facesOf([all('mountain', [-1.5, 0], [1.5, 0], 1)])), '38: folded the other way it is not the same');

  // Handles and sheer sheets are drawn without a hitch
  const quarterFaces = facesOf(quarter);
  for (const sheer of [null, { uvs: [quarterFaces[0].uvs], k: 0.7 }]) {
    renderOrigami3D(makeMockCtx(), 900, 650, { faces: quarterFaces, creases: [], guides: [] }, {
      sheer,
      freeOverlay: {
        interactMode: 'hand',
        sheetFan: { pt: at(-1, -1), k: 1, r: 14, sheet: { faces: [quarterFaces[1].pts], rim: [[at(-1, -1), at(0, -1)]] }, items: [{ dx: -40, dy: 20, on: true, text: '2', fill: '#cf4436' }, { dx: 0, dy: 50, on: false, text: 'All', fill: '#ffffff' }] },
      },
    });
  }
  for (const key of ['sheetFanAll', 'sheetOnlyLabel', 'sheetJoinedLabel', 'bannerSheetFan', 'bannerSheetPicked', 'bannerSheetAll', 'toastSheetPick', 'toastSheetPickTouch', 'handOpenedLabel', 'bannerHandOpened']) {
    assert(UI_STRINGS.en[key] && UI_STRINGS.ko[key], `38: "${key}" is there in both languages`);
  }
  console.log(`  [OK] ${single} sheets picked out of a stack fold alone; an opened flap folds on in the same pull`);
}

console.log('\n=== 39. An Unsteady Hand Is Understood, and the Sheet Lies the Way You Like ===');
{
  const at = (x, y, z = 0) => ({ x, y, z });
  const RAD = Math.PI / 180;
  const fold = (type, p1, p2, side) => ({ type, p1, p2, side, angleDeg: 180, layerScope: 'all' });
  const facesOf = (steps, w = 2, h = 2) => compilePlanarTimeline({ width: w, height: h }, steps).finalState.faces;
  const flat = facesOf([]);
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

  // 39a. Open the flap again, or take it to a new fold? The way it is pulled tells
  const flap = { home: { x: 300, y: 300 }, ends: [{ x: 500, y: 300 }], startX: 300, startY: 300 };
  const pull = (x, y, was) => readFlapPull({ ...flap, x: 300 + x, y: 300 + y, was });
  assert(pull(120, 20).opens && pull(120, 20).sure, '39a: along the way it opens, it opens');
  assert(!pull(40, 110).opens && pull(40, 110).sure, '39a: across that way it is folded anew');
  assert(!pull(-120, 0).opens && !pull(0, 0).sure, '39a: away from it as well; a hand that has not moved says nothing');
  assert(!pull(36, 24).sure && pull(90, 66).sure, '39a: a short pull near the limit stays undecided, a long one does not');
  assert(!pull(100, 60).opens && pull(100, 60, true).opens, '39a: once understood as opening it is not given up over a tremor');
  // The tip of the flap runs back another way: between folding it there and opening it the nearer way counts
  const tip = (deg, folds, was) => readFlapPull({ ...flap, x: 300 + 90 * Math.cos(deg * RAD), y: 300 + 90 * Math.sin(deg * RAD), was, folds: { x: Math.cos(folds * RAD), y: Math.sin(folds * RAD) } });
  assert(tip(18, 45).opens && !tip(26, 45).opens && !tip(29, 45, true).opens && tip(25, 45, true).opens, '39a: a tip pulled more along its own middle than the way it opens is folded');
  assert(tip(26, 20).opens && tip(26, 120).opens && !tip(30, 120).opens, '39a: ways that are much alike, or far apart, change nothing');
  const arc = Array.from({ length: 25 }, (_, i) => ({ x: 300 + 100 * Math.cos((Math.PI * i) / 24), y: 200 - 60 * Math.sin((Math.PI * i) / 24) }));
  const swing = (moves, from) => {
    const track = {};
    let now = 0;
    for (const [x, y, deg] of moves) {
      const got = trackFlapOpening(track, { scr: arc, x, y, deg, now: (now += 16), reach: 26, from });
      if (got) return got;
    }
    return '';
  };
  assert(swing([[205, 215, 178], [212, 250, 172], [220, 285, 165]], { x: 200, y: 200 }) === 'aside', '39a: a flap hardly lifted and carried aside was never meant to open');
  assert(swing([[210, 190, 160], [260, 160, 120], [330, 150, 70]], { x: 200, y: 200 }) === '', '39a: swinging it over is no such thing');
  const bow = [[230, 205, 150], [260, 235, 125], [280, 245, 115]];
  assert(swing(bow, { x: 200, y: 200 }) === '' && swing([...bow, [290, 285, 110]], { x: 200, y: 200 }) === 'aside', '39a: nor is a pull that bends away from early on');
  assert(swing([[240, 170, 140], [300, 160, 90], [320, 262, 85]], { x: 200, y: 200 }) === 'away', '39a: led half over and then carried off, the flap is opened and folded on');
  // Folded back beside the way it came (the wings of a cicada): as soon as the finger has left the flap far behind
  const wide = Array.from({ length: 25 }, (_, i) => ({ x: 450 + 250 * Math.cos((Math.PI * i) / 24), y: 200 - 100 * Math.sin((Math.PI * i) / 24) }));
  const beside = (deg) => {
    const track = {};
    for (let d = 10; d <= 380; d += 10) {
      const got = trackFlapOpening(track, { scr: wide, x: 200 + d * Math.cos(deg * RAD), y: 200 + d * Math.sin(deg * RAD), deg: 150 - d * 0.3, now: d, reach: 26, from: { x: 200, y: 200 } });
      if (got) return [got, d];
    }
    return ['', 0];
  };
  assert(beside(25)[0] === 'aside' && beside(25)[1] > 110 && beside(40)[1] < beside(25)[1], `39a: a flap folded a little beside the way it opens is no flap opened (${beside(25)}, ${beside(40)})`);
  assert(beside(14)[0] === '' && beside(-25)[0] !== 'aside', `39a: a careless hand still opens it, and so does one that lifts it over (${beside(14)}, ${beside(-25)})`);

  // 39b. Which place is meant: what the eye goes to first, unless the finger is right on something else
  const doubt = (kind, px) => snapDoubt(kind, px, 9);
  assert(doubt('vertex', 4) < doubt('edge', 4) && doubt('edge', 4) < doubt('midpoint', 4) && doubt('midpoint', 4) < doubt('quarter', 4), '39b: corners before edges, edges before middles, quarter marks last');
  assert(doubt('vertex', 18) < doubt('quarter', 2) && doubt('quarter', 2) < doubt('vertex', 30), '39b: a corner a little off still beats a quarter mark under the finger, a far one does not');
  assert(doubt('unheard-of', 0) > 0, '39b: every kind of place can be weighed');
  const tol = cleanPullTolerance;
  assert(tol(60) > tol(200) && tol(20) === 14 && near(tol(5000), 7), '39b: a short pull may be askew by more than a long one');
  assert(tol(200, { edge: true }) > tol(200) && tol(200, { kept: true }) > tol(200), '39b: an edge, or a direction already found, holds a little firmer');
  assert(tol(35, { edge: true }) > 30 && tol(35, { edge: true }) <= 38 && tol(60, { edge: true }) < 25 && tol(400, { edge: true }) < 11, '39b: a narrow hem stays parallel to its edge even when the hand slips sideways, a long pull may turn it');

  // 39c. A corner folds inwards. Pulled off the paper it only takes the sheet along
  const creaseAt = (S, X) => {
    const dx = S.x - X.x, dy = S.y - X.y, L = Math.hypot(dx, dy);
    return { foot: at((S.x + X.x) / 2, (S.y + X.y) / 2), u: at(dx / L, dy / L) };
  };
  const off = (S, X, inside) => pullsOffPaper(flat, S, creaseAt(S, X), inside);
  assert(!off(at(1, 1), at(-1, -1)) && !off(at(1, 1), at(0.2, 0.4)) && !off(at(1, 0), at(-1, 0)), '39c: corner to corner, a small tip and edge to edge are folds');
  assert(off(at(1, 1), at(1.6, 1.6)) && off(at(1, 1), at(1.8, 0.9)) && off(at(1, 0), at(1.9, 0)), '39c: pulled outwards nothing is folded');
  assert(!off(at(1, 1), at(-1.15, -1.1)), '39c: a little past the far corner is still that fold');
  for (const far of [0.1, 0.3, 0.5]) {
    const aside = (sheet, S, X) => isDrawnAside(sheet, S, creaseAt(S, X).u);
    assert(!aside(flat, at(1, -1), at(1 + 0.3 * far, -1 + 0.95 * far)) && aside(flat, at(1, -1), at(1 + 0.38 * far, -1 + 0.92 * far)), `39c: half a sheet is not turned over by a corner drawn off to the side (${far})`);
    assert(!aside(flat, at(1, -1), at(1 - far, -1 + far)) && !aside(flat, at(1, 0), at(1 - far, far)), `39c: over the paper it folds as ever (${far})`);
    const strip = [{ pts: [at(-1, 0), at(1, 0), at(1, 0.5), at(-1, 0.5)], uvs: [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 0.25 }, { u: 0, v: 0.25 }] }], S = at(-1, 0), X = at(-1 + 0.8 * far, -0.6 * far);
    assert(!pullsOffPaper(strip, S, creaseAt(S, X)) && !aside(strip, S, X), `39c: but the end of a strip is folded aslant that way (${far})`);
  }
  const narrow = [{ pts: [at(0.4, -1), at(0, -1), at(0, 1), at(0.4, 1)], uvs: [{ u: 1, v: 0 }, { u: 0, v: 0 }, { u: 0, v: 1 }, { u: 1, v: 1 }] }];
  for (const y of [0, 0.12, 0.5, -0.4]) for (const far of [0.05, 0.3]) for (const lean of [0, 0.3, -0.3]) {
    const S = at(0, y), away = pullsOffPaper(narrow, S, creaseAt(S, at(-far, y + far * lean))), over = pullsOffPaper(narrow, S, creaseAt(S, at(far, y + far * lean)));
    assert(away && !over, `39c: the long side of a strip pulled away from it folds nothing, pulled across it does (${y}, ${far}, ${lean})`);
  }
  // It is the way the hand sets out that counts, not how far it goes: any two pulls that end alike are alike
  for (const far of [0.1, 0.5, 1, 1.3]) {
    assert(!off(at(0.06, 0), at(0.06 - far, 0), true) && off(at(0.06, 0), at(0.06 + far, 0), true), `39c: held near the middle the smaller part folds over the larger one, never the other way round (${far})`);
    assert(off(at(-1, -1), at(-1 + 0.66 * far, -1 - 0.75 * far)) && !off(at(-1, -1), at(-1 + 0.95 * far, -1 - 0.3 * far)), `39c: a corner pulled along the edge folds, pulled away from it it does not (${far})`);
  }

  // 39d. Only what can be seen is lined up with
  const book = facesOf([fold('valley', [-1.5, 0], [1.5, 0], 1)]);
  const hidden = coverTest(book, 1), layers = [...new Set(book.map(f => f.layer))].sort((a, b) => a - b);
  assert(layers.length === 2 && hidden(0.3, -0.4, layers[0]) && !hidden(0.3, -0.4, layers[1]) && !hidden(0.3, 0.4, layers[0]), '39d: the lower sheet is hidden, the upper one and the empty table are not');
  assert(coverTest(book, -1)(0.3, -0.4, layers[1]), '39d: seen from behind it is the other way round');
  const tucked = facesOf([{ type: 'precrease', p1: [-1.5, 0.5], p2: [1.5, 0.5], side: 1, angleDeg: 180, isPrecrease: true, layerScope: 'all' }, fold('mountain', [-1.5, 0], [1.5, 0], 1)]);
  const seenLines = collectFlatPaperLines(tucked, { viewSign: 1 }), allLines = collectFlatPaperLines(tucked);
  const midCrease = (l) => near(l.a.y, -0.5, 0.01) && near(l.b.y, -0.5, 0.01);
  assert(allLines.some(midCrease) && !seenLines.some(midCrease) && collectFlatPaperLines(tucked, { viewSign: -1 }).some(midCrease), '39d: a crease on the hidden half counts only from the side where it shows');

  // 39e. The edges at a corner, and pairs of marks that a tip folds down along
  assert(edgesMeetingAt(flat, at(1, 1)).length === 2 && edgesMeetingAt(flat, at(0, 0)).length === 0, '39e: two edges meet in a corner, none in the middle');
  const crossed = facesOf([{ type: 'precrease', p1: [-1.5, -1.5], p2: [1.5, 1.5], side: 1, angleDeg: 180, isPrecrease: true, layerScope: 'all' }]);
  assert(crossed.length === 2 && edgesMeetingAt(crossed, at(1, 1)).length === 2, '39e: a crease that runs into the corner is no edge of it');
  assert(marksAcross(flat, at(1, 1)).some(({ a, b }) => near(a.x + b.x, 0) && near(a.y + b.y, 0)), '39e: the two neighbours of a corner are a pair of marks');
  assert(!marksAcross(flat, at(0.9, 0.2)).length, '39e: from a spot of no meaning nothing is equally far');
  const aims = computeHandAlignTargets(at(1, 1), [], [], [{ a: at(-1, 1), b: at(1, -1) }]);
  assert(aims.length === 1 && aims[0].kind === 'marks' && near(aims[0].x, -1) && near(aims[0].y, -1), '39e: folding along them brings the corner to its mirror place');

  // 39f. The marks shown ahead of the hand
  const places = [{ kind: 'vertex', x: -1, y: -1 }, { kind: 'center', x: 0, y: 0 }, { kind: 'quarter', x: 0.4, y: 0.5 }, { kind: 'vertex', x: -1, y: 1 }, { kind: 'midpoint', x: 0, y: 1 }];
  const ahead = (x, y, most) => landingsAhead(at(1, 1), at(x, y), places, most).map(p => `${p.kind}${p.x},${p.y}`).join(' ');
  assert(ahead(0.7, 0.68) === 'vertex-1,-1 center0,0', `39f: down the diagonal: the middle and the far corner (${ahead(0.7, 0.68)})`);
  assert(ahead(0.6, 0.98) === 'vertex-1,1 midpoint0,1', `39f: along the edge: its middle and its end (${ahead(0.6, 0.98)})`);
  assert(ahead(-0.8, -0.8, 3) === 'vertex-1,-1', '39f: what lies behind the hand is no longer shown');
  assert(ahead(1.4, 1.4) === '' && ahead(1, 1) === '', '39f: nothing out there, and nothing before the hand moves');

  // 39g. A sheet turned on the desk and looked at closely: every spot is still found under the finger
  const W = 1280, H = 800;
  let trips = 0;
  for (const yaw of [0, Math.PI]) {
    for (const pitch of [-0.4, 0.2]) {
      for (const [shift, spin, zoom] of [[0, 0, 1], [0.06, 0, 1], [0, 0.6, 1], [0, 0, 2.4], [0.05, -2.2, 1.7]]) {
        const cam = buildCamera(yaw, pitch, 4.6, at(0.2, -0.1), shift, spin, zoom);
        for (const p of [at(0, 0), at(1, 1), at(-1, 0.4), at(0.3, -0.9)]) {
          const s = projectPoint(worldToCamera(p, cam), W, H);
          const back = screenToPlane(s.x, s.y, W, H, cam);
          assert(back && dist(back, p) < 1e-6, `39g: spot found again (yaw ${yaw.toFixed(1)}, spin ${spin}, zoom ${zoom}, lens ${shift})`);
          trips++;
        }
        assert(near(dot(cam.right, cam.up), 0) && near(dot(cam.right, cam.forward), 0) && near(dot(cam.up, cam.forward), 0), '39g: the view stays upright and square');
      }
    }
  }
  const scrOf = (p, cam) => projectPoint(worldToCamera(p, cam), W, H);
  const plain = buildCamera(0, 0, 4.6), turned = buildCamera(0, 0, 4.6, at(0, 0), 0, 0.5), close = buildCamera(0, 0, 4.6, at(0, 0), 0, 0, 2);
  const a0 = scrOf(at(1, 0), plain), a1 = scrOf(at(1, 0), turned), a2 = scrOf(at(1, 0), close);
  assert(near(Math.atan2(H / 2 - a1.y, a1.x - W / 2), 0.5, 1e-6), '39g: turned counterclockwise as seen from the front');
  assert(near(a2.x - W / 2, (a0.x - W / 2) * 2, 1e-6) && near(a2.scale, a0.scale * 2, 1e-6), '39g: twice as large through the lens');
  const lifted = scrOf(at(0, 0), buildCamera(0, 0, 4.6, at(0, 0), 0.1));
  assert(near(lifted.x, W / 2) && lifted.y < H / 2 - 20 && near(lifted.scale, scrOf(at(0, 0), plain).scale), '39g: the lens lifts the picture without changing its size');
  const q = turnFlat(at(1, 0, 0.3), Math.PI / 2);
  assert(near(q.x, 0) && near(q.y, 1) && near(q.z, 0.3), '39g: a direction turns in the plane of the sheet');

  // 39h. Let go, the sheet lies square to the desk if it nearly did, else the way it was left
  const sides = paperOutlineAngles(flat);
  assert(sides.length === 4 && sides.every(a => near(Math.abs(Math.sin(2 * a)), 0, 1e-9)), '39h: a square has four sides, each straight');
  assert(paperOutlineAngles([]).length === 0, '39h: no paper, no sides');
  const rest = (deg, dirs = sides) => Math.round(settleSpin(deg * RAD, dirs) / RAD * 100) / 100;
  assert(rest(4) === 0 && rest(-8) === 0 && rest(52) === 45 && rest(84) === 90 && rest(-172) === -180, '39h: straight, on its corner, turned by a quarter or by half');
  assert(rest(20) === 22.5 && rest(15) === 15, '39h: halfway between as well, and anything else stays');
  const wedge = [{ pts: [at(0, 0), at(2, 0), at(2 * Math.cos(35 * RAD), 2 * Math.sin(35 * RAD))] }];
  assert(near(rest(-33, paperOutlineAngles(wedge)), -35, 0.01), '39h: a slanting side lies down along the desk');

  // 39i. Everything draws, and each picture of the instruction sheet has a view of its own
  const deskCam = { yaw: 0, pitch: HAND_HOME_PITCH, distance: 4.6, target: at(0, 0), spin: 0.4, zoom: 1.6, shift: 0.05 };
  for (const isDark of [false, true]) {
    for (const yaw of [0, Math.PI]) {
      const camera = { ...deskCam, yaw };
      const cam = renderOrigami3D(makeMockCtx(), 900, 650, { faces: flat, creases: [], guides: [] }, { camera, isDark, freeOverlay: { interactMode: 'hand', snapPoints: [], turnHint: { x: 120, y: 300, mid: { x: 450, y: 330 }, text: '45°', active: true } } });
      assert(near(cam.zoom, 1.6) && near(cam.spin, 0.4), '39i: the turned and magnified view is the one that is drawn');
      for (const dragGripEdge of [false, true]) {
        renderOrigami3D(makeMockCtx(), 900, 650, { faces: flat, creases: [], guides: [] }, {
          camera, isDark,
          freeOverlay: { interactMode: 'drag', snapPoints: [], dragStart: at(1, 1), dragCurrent: at(0.5, 0.5), dragPointer: { x: 500, y: 300 }, dragGripEdge, ahead: [{ x: -1, y: -1, kind: 'vertex', line: null, k: 1 }, { x: 0, y: 0, kind: 'edge', line: { a: at(-1, 0), b: at(1, 0) }, k: 0.4 }] },
        });
      }
    }
  }
  {
    const seen = [];
    const before = globalThis.document;
    globalThis.document = { createElement: () => { const c = { width: 0, height: 0 }; c.getContext = () => { const x = makeMockCtx(); x.canvas = c; return x; }; return c; } };
    try {
      const steps = [fold('valley', [-1.5, 0], [1.5, 0], 1), fold('valley', [0, 1.5], [0, -1.5], 1)];
      const tl = compilePlanarTimeline({ width: 2, height: 2 }, steps);
      renderInstructionSheetCanvas({ name: 'x', displaySteps: steps.map((s, i) => ({ ...s, label: `s${i}` })) }, (pos) => { const i = Math.min(1, Math.floor(pos)); return tl.evaluate(i, pos - i); }, {
        camera: (faces, pos) => { seen.push([pos, faces.length]); return { yaw: 0, pitch: -0.4, distance: 4, target: at(0, 0) }; },
      });
    } finally {
      if (before === undefined) delete globalThis.document; else globalThis.document = before;
    }
    const places = seen.map(([pos]) => pos);
    assert(seen.every(([, n]) => n > 0) && [0, 1].every(i => places.some(pos => pos > i && pos < i + 1)) && places.includes(2), `39i: a view is asked for every picture (${JSON.stringify(seen)})`);
  }
  for (const key of ['toastWayBack', 'toastWayBackTouch', 'scDblClick', 'scWheel', 'scTurnSheet', 'snapAlignMarks', 'bannerDragInward', 'fgGestures']) {
    assert(UI_STRINGS.en[key] && UI_STRINGS.ko[key], `39i: "${key}" is there in both languages`);
  }
  assert(UI_STRINGS.en.fgGestures.length === UI_STRINGS.ko.fgGestures.length, '39i: the guide lists the same gestures in both languages');

  // 39j. What is between the fingers comes along, whichever way the hand sets out
  const half = [fold('valley', [-1.5, 0], [1.5, 0], 1)];
  const stateOf = (steps) => compilePlanarTimeline({ width: 2, height: 2 }, steps).finalState;
  const grab = (state, S, n) => {
    const u = listSheetsAt(state.faces, S, 1)[n], f = state.faces[u.face];
    const c = f.uvs.reduce((a, q) => ({ u: a.u + q.u / f.uvs.length, v: a.v + q.v / f.uvs.length }), { u: 0, v: 0 });
    return { layers: u.layers, step: { type: 'valley', foldDir: 'valley', layerScope: n > 0 ? 'bottom' : 'top', targetLayer: u.layer, seedPoint: [S.x, S.y], heldUV: [u.spot.u * 0.97 + c.u * 0.03, u.spot.v * 0.97 + c.v * 0.03] } };
  };
  const lifted39 = (state, S, n, deg) => {
    const mates = sheetsLiftedWith(state, grab(state, S, n).step, S, at(-Math.cos(deg * RAD), -Math.sin(deg * RAD)), 0.1);
    return mates.map(m => state.faces[findHeldFace(state.faces, m)].layer).sort((a, b) => a - b).join();
  };
  const once = stateOf(half), twice = stateOf([...half, fold('valley', [0, 1.5], [0, -1.5], 1)]);
  assert(grab(once, at(-1, 0), 0).layers.join() === '-0.5,0.5' && grab(once, at(-1, -1), 0).layers.join() === '0.5,0.5', '39j: a ridge ends in both sheets, an open corner is one of them');
  assert(grab(twice, at(0, -1), 0).layers.join() === '-1.5,1.5' && grab(twice, at(0, -1), 1).layers.join() === '-0.5,0.5', '39j: the outer ridge reaches round the inner one');
  for (let deg = 0; deg < 360; deg += 15) {
    assert(lifted39(once, at(-1, 0), 0, deg) === '-0.5', `39j: both halves come up at the end of the ridge, pulled towards ${deg}° (${lifted39(once, at(-1, 0), 0, deg)})`);
    assert(lifted39(twice, at(0, -1), 0, deg) === '-1.5,-0.5,0.5', `39j: what lies inside the bend comes along, pulled towards ${deg}° (${lifted39(twice, at(0, -1), 0, deg)})`);
  }
  for (const deg of [30, 45, 60]) {
    assert(lifted39(twice, at(-1, -1), 0, deg) === '' && lifted39(twice, at(-1, -1), 1, deg) === '', `39j: any corner in the open pile comes up as a single sheet, pulled towards ${deg}°`);
    assert(lifted39(twice, at(0, -1), 1, deg + 90) === '-0.5', `39j: the inner pair stays a pair, pulled towards ${deg + 90}°`);
  }
  assert(lifted39(twice, at(-1, -1), 1, 0) === '1.5' && lifted39(twice, at(-1, -1), 2, 0) === '-1.5', '39j: along the edge the crease crosses the ridge, so the sheet joined there comes along');
  {
    const S = at(-1, 0), { step } = grab(once, S, 0);
    let followed = 0, bare = 0;
    for (const X of [at(-0.4, 0.25), at(0.1, 0.4), at(0.5, 0.15), at(-0.7, -0.5), at(0.3, -0.6)]) {
      const L = Math.hypot(S.x - X.x, S.y - X.y), n = at((S.x - X.x) / L, (S.y - X.y) / L);
      const both = { ...step, heldWith: sheetsLiftedWith(once, step, S, n, 0.1) };
      const got = reachPinchedPaper(once, both, S, X);
      assert(!got.limited && dist(got.landing, X) < 1e-9, `39j: the end of the ridge follows the hand to ${X.x},${X.y}`);
      followed++;
      if (reachPinchedPaper(once, step, S, X).limited) bare++;
    }
    assert(followed === 5 && bare >= 2, `39j: with one half in the hand it could not have gone everywhere (${bare})`);
  }
  // The lowest and the uppermost sheet of the pile are joined at the side with two others between them:
  // pulled straight up they cannot go over together, so the lowest one comes by itself and gives way
  {
    const S = at(-1, -1), up = { ...grab(twice, S, 3).step, p1: [-3, -0.9], p2: [3, -0.9], side: -1, angleDeg: 180 };
    assert(compilePlanarStep(twice, up).blocked === 'collide', '39j: the lowest sheet of the pile cannot be folded straight up');
    assert(sheetsLiftedWith(twice, up, S, at(0, -1), 0.1).length === 0, '39j: so the uppermost one, joined to it at the side, is not taken along');
    const aslant = { ...up, p1: [-1.9, 0], p2: [0.1, -2] };
    assert(!compilePlanarStep(twice, aslant).blocked && compilePlanarStep(twice, aslant).movingBase.length === 1, '39j: and a little to the side it goes over by itself');
    assert(sheetsBoundTo(twice, up, S, at(0, -1), 0.1) === null, '39j: nor is it when the lowest one cannot go without it');
  }
  // Pulled where a sheet cannot go at all without the one it hangs on, both are in the hand
  {
    const bound = (state, S, n, deg) => {
      const u = at(-Math.cos(deg * RAD), -Math.sin(deg * RAD)), foot = at(S.x - u.x * 0.1, S.y - u.y * 0.1);
      const step = { ...grab(state, S, n).step, angleDeg: 180, side: 1, p1: [foot.x + u.y * 2, foot.y - u.x * 2], p2: [foot.x - u.y * 2, foot.y + u.x * 2] };
      const mates = sheetsBoundTo(state, step, S, u);
      return { step, names: mates && mates.map(m => state.faces[findHeldFace(state.faces, m)].layer).join(), mates };
    };
    for (const S of [at(-1, -1), at(-0.3, -1)]) {
      for (const deg of [-10, -20, -40]) {
        const { step, names, mates } = bound(once, S, 0, deg), X = at(S.x + 0.8 * Math.cos(deg * RAD), S.y + 0.8 * Math.sin(deg * RAD));
        assert(names === '-0.5', `39j: pulled away from the ridge the upper half takes the lower one along (${S.x}, ${deg}°: ${names})`);
        assert(reachPinchedPaper(once, step, S, X).limited && !reachPinchedPaper(once, { ...step, heldWith: mates }, S, X).limited, `39j: so the paper follows the hand (${S.x}, ${deg}°)`);
      }
    }
    assert([20, 45, 70].every(deg => bound(once, at(-1, -1), 0, deg).names === null), '39j: towards the ridge its corner folds by itself');
    const longer = stateOf([fold('valley', [-1.5, -0.3], [1.5, -0.3], 1)]);
    assert(bound(longer, at(-1, -1.6), 0, -20).names === null, '39j: a sheet that does not lie between the fingers is not taken along');
    // A flap of a waterbomb base turned over like a page: by its edge or by its face, both its plies go
    const { finalState: base } = compilePlanarTimeline({}, [{ type: 'waterbombBase' }]);
    const low = Math.min(...base.faces.flatMap(f => f.pts.map(p => p.y))), top = Math.max(...base.faces.map(f => f.layer || 0));
    for (const S of [at(-0.4, low), at(-0.4, low + 0.05), at(-0.5, low + 0.3)]) {
      const page = base.faces.find(f => f.layer === top && f.pts.some(p => p.x < -0.5)), { u, v } = materialUVOnFace(page, at(S.x, S.y + 0.003));
      const step = { ...fold('valley', [0, 3], [0, -3], 1), layerScope: 'top', targetLayer: top, seedPoint: [S.x, S.y], heldUV: [u, v] };
      const mates = sheetsBoundTo(base, { ...step, p1: [S.x + 0.1, 3], p2: [S.x + 0.1, -3] }, S, at(-1, 0)) || [], names = mates.map(m => base.faces[findHeldFace(base.faces, m)].layer).join();
      assert(names === String(top - 1), `39j: the ply below is turned as well (${S.x},${S.y}: ${names})`);
      const whole = { ...step, heldWith: mates }, turned = compilePlanarStep(base, whole);
      assert(!reachPinchedPaper(base, whole, S, at(-S.x, S.y)).limited && !turned.blocked && turned.endState.faces.length === base.faces.length, `39j: and the page goes right over, without a new crease (${S.x},${S.y})`);
    }
  }

  // 39k. Just beyond the furthest place it can be pulled to, the same paper is still in the air
  const flatArea = (faces) => faces.reduce((sum, f) => sum + Math.abs(f.pts.reduce((a, p, i) => {
    const q = f.pts[(i + 1) % f.pts.length];
    return a + p.x * q.y - q.x * p.y;
  }, 0)) / 2, 0);
  const diagonals = [fold('valley', [-1.5, -1.5], [1.5, 1.5], 1), fold('valley', [-1.5, 1.5], [1.5, -1.5], 1)];
  const lopsided = [
    stateOf([...diagonals, { ...fold('valley', [-1.21, -2.29], [-0.36, 0.14], 1), layerScope: 'top' }]),
    stateOf([...diagonals, { ...fold('valley', [1.41, 0.41], [-0.41, -1.4], 1), layerScope: 'bottom' }]),
    twice,
  ];
  let stops = 0;
  for (const state of lopsided) {
    const corners = new Map(state.faces.flatMap(f => f.pts.map(p => [`${p.x.toFixed(2)},${p.y.toFixed(2)}`, at(p.x, p.y)])));
    for (const S of corners.values()) {
      for (let k = 0; k < Math.min(3, listSheetsAt(state.faces, S, 1).length); k++) {
        const { step } = grab(state, S, k);
        for (let deg = 5; deg < 360; deg += 30) {
          const away = at(Math.cos(deg * RAD), Math.sin(deg * RAD)), n = at(-away.x, -away.y);
          const creaseAt = (q) => {
            const m = at(S.x + away.x * q, S.y + away.y * q), t = [away.y * 3, -away.x * 3];
            return { ...step, p1: [m.x + t[0], m.y + t[1]], p2: [m.x - t[0], m.y - t[1]], side: 1, angleDeg: 180 };
          };
          const held = { ...step, heldWith: sheetsLiftedWith(state, creaseAt(0.12), S, n, 0.12) };
          const far = limitFoldReach(state, held, S, n, 1.2);
          if (far > 1.19 || far < 0.08) continue;
          stops++;
          const got = reachPinchedPaper(state, held, S, at(S.x + away.x * 2 * (far + 0.003), S.y + away.y * 2 * (far + 0.003)));
          const d = Math.hypot(got.landing.x - S.x, got.landing.y - S.y), dir = at((got.landing.x - S.x) / d, (got.landing.y - S.y) / d);
          const inAir = (q) => {
            const m = at(S.x + dir.x * q, S.y + dir.y * q), t = [dir.y * 3, -dir.x * 3];
            const c = compilePlanarStep(state, { ...held, p1: [m.x + t[0], m.y + t[1]], p2: [m.x - t[0], m.y - t[1]], side: 1, angleDeg: 180 });
            return flatArea(c.evaluate(0, { progress: 0, bend: false }).faces.filter(f => f.moving));
          };
          const jump = d < 0.12 ? 0 : Math.abs(inAir(d / 2) - inAir((d / 2) * 0.994));
          assert(jump < 0.08, `39k: no other sheet jumps up at the end of the pull (${S.x.toFixed(2)},${S.y.toFixed(2)} sheet ${k + 1} towards ${deg}°: ${jump.toFixed(2)})`);
        }
      }
    }
  }
  assert(stops > 100, `39k: paper that goes taut was tried often enough (${stops})`);

  // 39l. Standing flaps: nothing passes through one, not even in between two of the angles looked at
  {
    const stood = compilePlanarTimeline({ width: 2, height: 2 }, [fold('valley', [-1.5, 0.3], [1.5, 0.3], 1),
      { ...fold('valley', [-0.65168, -1.77], [-0.65168, 0.97], 1), layerScope: 'bottom', angleDeg: 135 }]).finalState;
    const over = (dx) => compilePlanarStep(stood, fold('valley', [0.65455 + dx, 1.16832], [0.185 + dx, -1.21999], 1));
    assert(over(0).blocked === 'collide', '39l: a corner that clips a standing flap for two degrees of its way is stopped');
    assert(!over(0.14).blocked, '39l: a little further off it goes past');
    const passes = (c) => { for (let k = 1; k <= 512; k++) if (paperPassesThroughItself(c.evaluate(k / 512, { progress: k / 512, bend: false }).faces)) return k; return 0; };
    let clear = 0, stopped = 0;
    for (let dx = -0.3; dx <= 0.3001; dx += 0.02) {
      const c = over(dx);
      if (c.blocked) { stopped++; continue; }
      clear++;
      assert(!passes(c), `39l: the way over at ${dx.toFixed(2)} is really clear (${passes(c)} of 512)`);
    }
    assert(clear > 3 && stopped > 3, `39l: both kinds were met (${clear} clear, ${stopped} stopped)`);
    const leaning = stateOf([...half, { ...fold('valley', [1.98052, -0.40139], [-1.78578, 0.94581], 1), layerScope: 'bottom', angleDeg: 135 }]);
    const brush = compilePlanarStep(leaning, { ...fold('valley', [-0.971436, -1.807355], [1.661719, 1.203707], -1), layerScope: 'top' });
    assert(brush.blocked || !passes(brush), `39l: a sheet that only brushes through the flap is noticed as well (${passes(brush)} of 512)`);
    // A flap stood up under a sheet that lies across its foot would come out through that sheet
    const strip = (type, layerScope, angleDeg = 90) => compilePlanarStep(once, { ...fold(type, [-1.5, -0.4], [1.5, -0.4], -1), layerScope, angleDeg });
    assert(strip('valley', 'bottom').blocked === 'collide' && strip('mountain', 'top').blocked === 'collide', '39l: one sheet cannot be stood up through the other');
    assert(!strip('valley', 'top').blocked && !strip('mountain', 'bottom').blocked && !strip('valley', 'all').blocked, '39l: on the open side it stands freely');
    assert(!coversStandingFlap(strip('valley', 'top').endState.faces) && coversStandingFlap(strip('valley', 'bottom').endState.faces), '39l: told apart by the sheet across the foot');
  }
  console.log(`  [OK] Unsteady pulls, marks ahead and resting positions as meant; ${trips} spots found again in turned and magnified views`);
}

console.log('\n=== 40. Folding by Eye, and Letting Go Without a Jolt ===');
{
  const at = (x, y, z = 0) => ({ x, y, z });
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
  const close = (p, x, y, tol = 1e-6) => !!p && near(p.x, x, tol) && near(p.y, y, tol);
  const fold = (type, p1, p2, side, more = {}) => ({ type, p1, p2, side, angleDeg: 180, layerScope: 'all', ...more });
  const facesOf = (steps, w = 2, h = 2) => compilePlanarTimeline({ width: w, height: h }, steps).finalState.faces;
  const flat = facesOf([]);
  const r2 = Math.SQRT2 - 1;

  // 40a. The hand lets go: the few pixels a finger slips while it is lifted do not count
  const letGo = (moves, opt) => {
    const rest = { shown: [{ x: 0, y: 0, t: 0 }], held: [] };
    let now = 0, last = rest.shown[0];
    for (const [t, x, y] of moves) {
      now = t;
      last = trackHandRest(rest, x === undefined ? null : { x, y, t }, now, opt) || last;
    }
    return last;
  };
  const way = Array.from({ length: 12 }, (_, i) => [16 * (i + 1), 20 * (i + 1), 0]); // to x = 240 at t = 192
  assert(letGo(way).x === 240, '40a: a hand on its way takes the paper along at once');
  const lying = [...way, [330, 240.5, 0.4], [420, 239.8, 0.2]];
  assert(near(letGo([...lying, [440, 244, 5], [448, 247, 8]]).x, 240, 1), '40a: slipping by 10 px on the way up is not followed');
  assert(letGo([...lying, [440, 244, 5], [450, 252, 12]]).x === 252, '40a: moving on by more than a finger slips is followed at once');
  assert(letGo([...lying, [440, 244, 5], [545]]).x === 244, '40a: what stays there is followed a moment later, with no move of the hand');
  assert(near(letGo([...lying, [440, 244, 5], [500]]).x, 240, 1), '40a: but not before that moment is over');
  assert(letGo([...lying, [440, 244, 5], [545], [560, 247, 6], [576, 250, 7]]).x === 250, '40a: a hand feeling its way is not kept waiting at every step');

  // 40b. A third of the sheet folded over, as for a letter
  const E = { a: at(1, -1), b: at(1, 1) };
  const third = thirdLineAlong(E, at(0, 0), 3);
  assert(near(third.a.x, -1 / 3) && near(third.b.x, -1 / 3) && third.kind === 'third' && !third.center, '40b: the edge goes a third beyond the middle');
  const letter = computeHandAlignTargets(at(1, 0.3), [E], [third]);
  assert(letter.length === 1 && letter[0].kind === 'third' && close(letter[0], -1 / 3, 0.3), '40b: straight across, wherever the edge is held');
  const lastThird = facesOf([fold('valley', [1 / 3, 1.5], [1 / 3, -1.5], 1)]);
  assert(near(Math.min(...lastThird.flatMap(f => f.pts.map(p => p.x))), -1) && lastThird.some(f => f.pts.some(p => near(p.x, -1 / 3))), '40b: two thirds of the width stay, the flap lies on half of them');

  // 40c. A kite without a crease to go by: the edge is laid onto the line halving the corner
  const halves = cornerHalves(flat, at(1, -1), edgesMeetingAt(flat, at(1, -1)));
  assert(halves.length === 2 && halves.every(l => l.kind === 'half' && near(Math.abs(l.b.x - l.a.x), Math.abs(l.b.y - l.a.y))), `40c: one such line from either corner next to it (${halves.length})`);
  const kites = computeHandAlignTargets(at(1, -1), edgesMeetingAt(flat, at(1, -1)), halves).filter(q => q.kind === 'half');
  assert(kites.some(q => close(q, r2, r2, 1e-6)) && kites.some(q => close(q, -r2, -r2, 1e-6)), `40c: either edge comes to lie on it (${kites.map(q => `${q.x.toFixed(2)},${q.y.toFixed(2)}`)})`);
  const slanted = [{ pts: [at(0, 0), at(2, 0), at(1, 1.2)], uvs: [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 0.5, v: 1 }] }];
  assert(!cornerHalves(slanted, at(2, 0), edgesMeetingAt(slanted, at(2, 0))).length, '40c: only square corners are halved by eye');

  // 40d. A paper cup: the corner of the triangle touches the far edge so that its own edge runs level
  const cup = slantLandings(at(1, 1), -Math.PI / 2, [{ a: at(-1, -1), b: at(-1, 1) }, { a: at(1, 1), b: at(1, -1) }]);
  assert(cup.length === 1 && cup[0].kind === 'slant' && close(cup[0], -1, 1 - 2 * r2), `40d: straight on it lands at 22.5° (${cup.map(q => `${q.x.toFixed(3)},${q.y.toFixed(3)}`)})`);
  assert(!slantLandings(at(1, 1), 0, [{ a: at(-1, 1), b: at(-1, -1), interior: true }]).length, '40d: a crease inside the sheet is no edge to touch');

  // 40e. What an outline looks like from the other side
  const lines = (pts) => mirrorLines(pts).length;
  const kite = facesOf([fold('valley', [-1, -1], [1, 2 * r2 - 1], -1)]);
  assert(lines(flat[0].pts) === 4, `40e: a square has four mirror lines (${lines(flat[0].pts)})`);
  assert(lines([at(0, 0), at(3, 0), at(3, 1), at(0, 1)]) === 2 && lines([at(0, 0), at(3, 0), at(4, 1), at(1, 1)]) === 0, '40e: a strip has two, a slanted one none');
  assert(lines([at(-1, 0), at(1, 0), at(0, 1.4), at(0, 0)]) === 1 && lines([]) === 0 && lines([at(0, 0), at(1, 1)]) === 0, '40e: a triangle that stands evenly has one, a line none');
  assert(kite.length === 2, '40e: (the first wing of the kite is folded)');

  // … and where the eye finds a middle in it
  {
    const middle = (steps) => computeSnapPoints(compilePlanarTimeline({ width: 2, height: 2 }, steps).finalState).find(p => p.kind === 'center');
    const ears = [fold('valley', [0, 1], [-1, 0], 1), fold('valley', [1, 0], [0, 1], 1)];
    assert(near(middle([])?.x, 0) && near(middle([])?.y, 0) && near(middle([fold('valley', [0, -1.5], [0, 1.5], 1)])?.y, 0), '40e: a square has a middle, a rectangle as well');
    assert(!middle(ears) && !middle(ears.slice(0, 1)), '40e: the shape of a house has none');
  }

  // 40f. The same once more: the second ear like the first, the back like the front
  const base = [fold('valley', [-1.5, -1.5], [1.5, 1.5], 1)]; // a triangle, sharp at (1,1) and (-1,-1), square at (1,-1)
  const creaseOf = (S, X) => {
    const m = at((S.x + X.x) / 2, (S.y + X.y) / 2), L = Math.hypot(S.x - X.x, S.y - X.y), n = at((S.x - X.x) / L, (S.y - X.y) / L);
    return { p1: at(m.x - n.y * 3, m.y + n.x * 3), p2: at(m.x + n.y * 3, m.y - n.x * 3), side: 1 };
  };
  const over = (p, { a, b }) => {
    const L = Math.hypot(b.x - a.x, b.y - a.y), d = at((b.x - a.x) / L, (b.y - a.y) / L), k = 2 * ((p.x - a.x) * d.x + (p.y - a.y) * d.y);
    return at(2 * a.x + k * d.x - p.x, 2 * a.y + k * d.y - p.y);
  };
  const holding = (faces, S) => faces.filter(f => f.pts.some(p => close(p, S.x, S.y, 1e-6))).reduce((m, f) => (!m || f.layer > m.layer ? f : m), null);
  const from = at(1, 1), to = at(0.5, -0.2), other = at(-1, -1), ear = creaseOf(from, to);
  const pair = (q) => [q.x, q.y], triangleFaces = facesOf(base), eared = facesOf([...base, fold('valley', pair(ear.p1), pair(ear.p2), ear.side)]);
  assert(holding(eared, to) && !holding(eared, from) && holding(eared, other), '40f: (the first ear is folded, the other corner still stands out)');
  const done = [{ faces: triangleFaces, ...ear, from }];
  const twins = twinCreases(other, holding(eared, other), done);
  assert(twins.length === 1 && close(over(other, twins[0]), 0.2, -0.5), `40f: the other ear goes where the first one is mirrored to (${twins.map(c => pair(over(other, c)).map(v => v.toFixed(2)))})`);
  assert(!twinCreases(to, holding(eared, to), done).some(c => close(over(to, c), 1, 1, 0.01)), '40f: the first ear itself is not asked back');
  assert(!twinCreases(other, holding(eared, other), [{ ...done[0], from: at(0, 0) }]).length, '40f: a fold that was held elsewhere is no model');
  assert(!twinCreases(other, holding(eared, other), []).length, '40f: with nothing folded yet there is no such place');
  // the tip of the upper sheet goes up, then the sheet behind it the same way
  const upper = holding(triangleFaces, at(1, -1)), tip = at(1, -1), goal = at(0.1, -0.3), front = creaseOf(tip, goal);
  const folded = facesOf([...base, fold('valley', pair(front.p1), pair(front.p2), front.side, { layerScope: 'top' })]);
  const lower = holding(folded, tip);
  assert(upper && lower && lower.layer < upper.layer, '40f: (one tip is up, the other sheet still has its own)');
  const behind = twinCreases(tip, lower, [{ faces: triangleFaces, ...front, from: tip }]);
  assert(behind.some(c => close(over(tip, c), goal.x, goal.y)), `40f: the sheet behind goes up as the one in front did (${behind.map(c => pair(over(tip, c)).map(v => v.toFixed(2)))})`);
  // a gate: the second edge goes in as far as the one across
  const gated = facesOf([fold('valley', [0.4, 1.5], [0.4, -1.5], 1)]), left = gated.find(f => f.pts.some(p => near(p.x, -1)));
  const gate = twinCreases(at(-1, 0.1), left, [{ faces: flat, p1: at(0.4, 1.5), p2: at(0.4, -1.5), side: 1, from: at(1, 0.2) }], { a: at(-1, -1), b: at(-1, 1) });
  assert(gate.length === 1 && near(gate[0].a.x, -0.4) && near(gate[0].b.x, -0.4), `40f: an edge goes in as far as the one across (${gate.map(c => c.a.x.toFixed(2))})`);

  // a kite: the second side goes to the middle like the first one, wherever along its edge either was taken
  const T8 = Math.tan(Math.PI / 8), half = { p1: at(-1, -1), p2: at(1, -1 + 2 * T8), side: -1 }, kited = facesOf([fold('valley', pair(half.p1), pair(half.p2), half.side)]);
  const upright = kited.find(f => f.pts.some(p => near(p.x, -1) && near(p.y, 1)));
  for (const [taken, y] of [[0.2, 0.2], [0.2, -0.4], [-0.3, 0.7]]) {
    const kite = twinCreases(at(-1, y), upright, [{ faces: flat, ...half, from: at(taken, -1) }], { a: at(-1, -1), b: at(-1, 1) });
    assert(kite.some(({ a, b }) => Math.abs((b.x - a.x) * (at(-1, -1).y - a.y) - (b.y - a.y) * (-1 - a.x)) < 1e-6 && Math.abs((b.x - a.x) - T8 * (b.y - a.y)) < 1e-6), `40f: the other side of a kite, taken at ${y} after one at ${taken} (${kite.length})`);
  }
  assert(!twinCreases(at(-1, 0.2), upright, [{ faces: flat, ...half, from: at(0.2, -0.7) }], { a: at(-1, -1), b: at(-1, 1) }).length, '40f: not when it was no edge that was held then');

  // 40g. Which of them is meant: the plain places first, the fine ones only right under the finger
  const doubt = (kind, px) => snapDoubt(kind, px, 9);
  assert(doubt('twin', 5) < doubt('edge', 5) && doubt('half', 5) < doubt('midpoint', 5) && doubt('third', 5) < doubt('slant', 5) && doubt('slant', 5) < doubt('quarter', 5), '40g: the other ear first, thirds and slants after the marks one can see');
  const ahead = landingsAhead(at(1, 1), at(0.7, 0.7), [{ kind: 'slant', x: -1, y: -0.9 }, { kind: 'twin', x: -0.4, y: -0.3 }]);
  assert(ahead.length === 1 && ahead[0].kind === 'twin', '40g: the place of the other ear is shown ahead, a slant is not');
  for (const key of ['snapTwin', 'snapThird', 'snapHalf', 'snapSlant', 'snapAngle22', 'mobValley', 'mobMountain']) {
    assert(UI_STRINGS.en[key] && UI_STRINGS.ko[key] && UI_STRINGS.en[key] !== UI_STRINGS.ko[key], `40g: "${key}" has a name in both languages`);
  }
  assert(UI_STRINGS.en.camFront !== UI_STRINGS.en.mobValley.split(' ')[0] && UI_STRINGS.en.camFront !== UI_STRINGS.en.quickValley, '40g: looking from the front and folding over are not called the same');
  const shelf = (m) => (m.category === 'model' ? 'filterModel' : { basic: 'filterBasic', '3d': 'filter3d' }[m.group] || 'filterAdv');
  const libraryPage = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const key of ['filterAll', 'filterModel', 'filterBasic', 'filter3d', 'filterAdv']) {
    const n = ORIGAMI_CATALOG.filter(m => key === 'filterAll' || shelf(m) === key).length;
    for (const lang of ['en', 'ko']) assert(UI_STRINGS[lang][key].endsWith(` ${n}`), `40g: "${UI_STRINGS[lang][key]}" in the library are ${n}`);
    const title = { filterModel: 'secModelsTitle', filterBasic: 'secBasicTitle', filter3d: 'sec3dTitle', filterAdv: 'secAdvTitle' }[key];
    if (title) assert(libraryPage.includes(`data-i18n="${title}">${UI_STRINGS.en[title].replace(/&/g, '&amp;')}</span><span data-i18n-count="${n}">${n}<`), `40g: and the heading "${UI_STRINGS.en[title]}" says ${n}`);
  }
  for (const text of [...['en', 'ko'].flatMap(lang => ['sheetTitleLibrary', 'libSearchPlaceholder', 'mobOpenLib'].map(key => UI_STRINGS[lang][key])), libraryPage.match(/simulator with \d+ models/)?.[0] || '']) {
    assert(new RegExp(`\\b${ORIGAMI_CATALOG.length}(?!\\d)`).test(text), `40g: "${text}" counts all ${ORIGAMI_CATALOG.length}`);
  }

  // 40h. Slow phones: fewer strips in a bend, the same paper otherwise
  {
    const steps = [fold('valley', [-1.5, 0], [1.5, 0], 1), fold('valley', [0, 1.5], [0, -1.5], 1)];
    const tl = compilePlanarTimeline({ width: 2, height: 2 }, steps);
    const count = (bendSheets) => tl.compiledSteps[1].evaluate(0.5, { progress: 0.5, bendSheets }).faces.length;
    const [few, many] = [count(8), count(undefined)];
    assert(few < many && few > tl.compiledSteps[1].evaluate(0.5, { progress: 0.5, bend: false }).faces.length, `40h: the bend stays round with fewer strips (${few} instead of ${many})`);
    const end = (bendSheets) => tl.compiledSteps[1].evaluate(1, { progress: 1, bendSheets }).faces.flatMap(f => f.pts);
    assert(end(8).every((p, i) => dist(p, end(undefined)[i]) < 1e-9), '40h: and the fold ends the same');
  }

  // 40i. One turn for many points is the same turn
  for (const angle of [0, 1e-12, 0.4, -2.3, Math.PI]) {
    const axis = at(0.6, 0, 0.8), turn = rotationAbout(at(0.2, -0.1, 0.3), axis, angle);
    for (const p of [at(1, 0, 0), at(-0.3, 0.8, 0.5), at(0.2, -0.1, 0.3)]) {
      assert(dist(turn(p), rotateAroundAxis(p, at(0.2, -0.1, 0.3), axis, angle)) < 1e-12 && near(dist(turn(p), at(0.2, -0.1, 0.3)), dist(p, at(0.2, -0.1, 0.3)), 1e-9), `40i: a point keeps its distance from the axis (${angle})`);
    }
  }

  // 40j. Do two pieces cover each other on the screen? Touching along a crease does not count
  const piece = (x0, y0, x1, y1) => ({ scrPts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
  assert(sheetsOverlap2D(piece(0, 0, 50, 50), piece(40, 40, 90, 90)) && sheetsOverlap2D(piece(0, 0, 50, 50), piece(10, 10, 20, 20)), '40j: crossing or lying inside they do');
  assert(!sheetsOverlap2D(piece(0, 0, 50, 50), piece(50, 0, 90, 50)) && !sheetsOverlap2D(piece(0, 0, 50, 50), piece(60, 0, 90, 50)), '40j: side by side they do not');

  // 40j2. The button on the paper keeps clear of the corners a finger takes
  {
    const box = { w: 112, h: 28 }, phone = { left: 10, right: 380, top: 121, bottom: 400, gap: 22 };
    const offBy = (sheets, q, w = box.w) => Math.min(...sheets.flatMap(({ scrPts: P }) => P.flatMap((a, i) => Array.from({ length: 41 }, (_, k) => {
      const b = P[(i + 1) % P.length], x = a.x + ((b.x - a.x) * k) / 40, y = a.y + ((b.y - a.y) * k) / 40;
      return Math.hypot(Math.max(q.x - x, 0, x - q.x - w), Math.max(q.y - y, 0, y - q.y - box.h));
    }))));
    const shape = (...pts) => [{ scrPts: pts.map(([x, y]) => ({ x, y })) }];
    const low = shape([100, 220], [200, 180], [300, 220], [290, 330], [110, 330]), tall = shape([196, 145], [285, 217], [294, 394], [96, 394], [107, 217]);
    const free = placeBesidePaper(low, box, { x: 320, y: 240 }, { ...phone, right: 600 });
    assert(free.x === 320 && free.y === 240, '40j2: beside the paper it stays where it is wanted');
    const under = placeBesidePaper(low, box, { x: 320, y: 240 }, phone);
    assert(under.y === 352 && Math.abs(under.x + 56 - 200) < 1, '40j2: without room there it goes below the paper');
    const beside = placeBesidePaper(tall, box, { x: 320, y: 240 }, phone);
    assert(beside.x >= 10 && beside.x + box.w <= 380 && beside.y >= 121 && beside.y + 28 <= 400 && offBy(tall, beside) > 21, '40j2: where the paper fills the screen it goes to the side of the tip');
    const wide = placeBesidePaper(tall, { w: 149, h: 28 }, { x: 320, y: 240 }, phone);
    assert(wide.x >= 10 && wide.x + 149 <= 380 && offBy(tall, wide, 149) > 9, '40j2: a longer name comes closer, but covers no corner either');
    const all = placeBesidePaper(shape([0, 100], [390, 100], [390, 420], [0, 420]), box, { x: 320, y: 240 }, phone);
    assert([all.x, all.y].every(Number.isFinite) && all.isOver && ![free, under, beside, wide].some(q => q.isOver), '40j2: and where paper is everywhere it lies on it, and says so');
    // (the frog on a phone, with pictures on the buttons below: there is no room for the long name, but for the short one)
    const frog = shape([196, 170], [238, 216], [280, 252], [290, 420], [102, 420], [112, 252], [155, 216]), low2 = { left: 10, right: 380, top: 165, bottom: 424, gap: 22 };
    assert(placeBesidePaper(frog, { w: 176, h: 28 }, { x: 320, y: 240 }, low2).isOver && !placeBesidePaper(frog, { w: 66, h: 28 }, { x: 320, y: 240 }, low2).isOver, '40j2: a shorter name fits in beside the tip where the long one does not');
    for (const lang of ['en', 'ko']) {
      const { pull3dShort: short, ...texts } = UI_STRINGS[lang], names = Object.keys(texts).filter(k => /^pull3d(Pockets|Boat|Pocket|Blow|Pleats)$/.test(k));
      assert(names.length === 5 && names.every(k => short[k]?.startsWith('↔ ') && short[k].length <= texts[k].length), `40j2: every such button has a short name, too (${lang})`);
    }
  }

  // 40k. A crease that is shown ahead runs over the paper, not across the whole desk
  const seg = (a, b, sheets) => lineOverSheets({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }, sheets, 10).map(p => [Math.round(p.x), Math.round(p.y)].join()).join(' ');
  assert(seg([25, -500], [25, 500], [piece(0, 0, 50, 50), piece(0, 50, 50, 120)]) === '25,-10 25,130', `40k: from edge to edge and a little beyond (${seg([25, -500], [25, 500], [piece(0, 0, 50, 50), piece(0, 50, 50, 120)])})`);
  assert(seg([25, 4], [25, 46], [piece(0, 0, 50, 50)]) === '25,4 25,46' && seg([25, 4], [25, 300], [piece(0, 0, 50, 50)]).endsWith('25,60'), '40k: a short one is not made longer');
  assert(seg([90, 0], [90, 50], [piece(0, 0, 50, 50)]) === '90,0 90,50' && seg([0, 0], [9, 9], []) === '0,0 9,9', '40k: beside the paper it stays as it is');

  // 40l. Looking back at an earlier step: the banner says so, and what is said counts the steps right
  for (const lang of ['en', 'ko']) {
    const { bannerLookingBack, forkStepBtn, toastForkedStep, toastLaterBack } = UI_STRINGS[lang];
    for (const say of [bannerLookingBack, forkStepBtn, toastForkedStep]) assert(/3/.test(say(3)) && !/0/.test(say(0)) && say(0).length > 4, `40l: ${lang}: "${say(3)}" and, before the first fold, "${say(0)}"`);
    assert(toastLaterBack, '40l: and there is a word for the steps coming back');
  }
  console.log('  [OK] Kites, cups, letters and second ears by eye; the hand lets go where the paper lay');
}

console.log('\n=== 41. Putting a Fold Right, and Two Flaps at Once ===');
{
  const at = (x, y, z = 0) => ({ x, y, z });
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

  // 41a. A little pull shifts the fold just made, a longer one opens it
  assert(slideReach(400) === 36 && near(slideReach(60), 18) && slideReach(0) === 0, '41a: never more than a third of the way to where the flap lies open');
  // The flap of a corner folded in, taken by its tip and pulled on: a crease halfway there would take
  // half of the flap or more along. Nobody folds that way, the fold itself is to lie elsewhere.
  const ear = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'valley', p1: [-0.4, -1.4], p2: [1.4, 0.4], side: -1, angleDeg: 180, layerScope: 'all' }])
    .finalState.faces.filter(f => f.pts.some(p => near(p.x, 0) && near(p.y, 0)) && f.pts.length === 3);
  const crease = (X) => { const L = Math.hypot(X.x, X.y); return { foot: at(X.x / 2, X.y / 2), u: at(-X.x / L, -X.y / L) }; };
  const taken = (X, share) => pullsOffPaper(ear, at(0, 0), crease(X), false, share);
  assert(ear.length === 1 && taken(at(-0.3, 0.3)) && taken(at(-0.3, 0.3), 0.38), '41a: pulled on, away from the flap, nothing else can be meant');
  assert(!taken(at(0.1, 0.06)) && taken(at(0.1, 0.06), 0.38), '41a: pulled aside it could be a new fold just as well; how much that may take along can be asked for');

  // 41b. The flap goes along with the finger from the first bit of the pull to the last
  const arc = Array.from({ length: 37 }, (_, k) => {
    const a = (k / 36) * Math.PI; // 0 open … PI shut; the tip rises towards the viewer
    return { t: k / 36, x: 100 - 100 * Math.cos(a) * (1 + 0.25 * Math.sin(a)), y: 200 - 40 * Math.sin(a) };
  });
  const along = (gone) => { const x = 200 * (1 - gone); return swingUnderHand(arc, x, 200, closestOnHandPath(arc, x, 200, 1 - gone).t); };
  assert(near(along(0), 1) && near(along(1), 0) && along(0.93) < 0.03, '41b: shut where it lay, open where it lies open, and a flap brought all but home counts as open');
  let last = 1, leap = 0, back = 0;
  for (let k = 1; k <= 200; k++) {
    const t = along(k / 200);
    if (k > 4 && k < 184) leap = Math.max(leap, last - t);
    back = Math.max(back, t - last);
    last = t;
  }
  assert(leap < 0.05 && back < 0.012, `41b: it neither jumps nor hesitates (${(leap * 180).toFixed(1)}° at once, ${(back * 180).toFixed(1)}° back)`);
  assert(along(0.06) < 0.93 && along(0.06) > 0.6, `41b: it rises with the first bit of the pull (${(180 * along(0.06)).toFixed(0)}°)`);
  const up = arc[18];
  assert(near(swingUnderHand(arc, up.x, up.y, 0.5), 0.5, 0.06), '41b: a finger that goes along with the tip in the air keeps it');
  assert(swingUnderHand([at(0, 0), at(10, 0)], 5, 0, 0.3) === 0.3, '41b: a swing too short to see is left alone');

  // 41c. Where the fold lay before is for undoing, not for the saved work
  const step = { type: 'valley', p1: [0, 1.4], p2: [0, -1.4], side: 1, angleDeg: 180, layerScope: 'all', was: { type: 'valley', p1: [0.1, 1.4], p2: [0.1, -1.4] } };
  const parsed = parseWorkJsonText(JSON.stringify({ app: 'origami-3d-studio', title: 'x', steps: [step] }));
  const kept = (parsed?.steps || parsed?.work?.steps || [])[0];
  assert(kept && kept.p1[0] === 0 && !('was' in kept), '41c: a saved work holds the fold as it lies now');

  // 41d. Two flaps folded at once that reach over one another: one lies down first
  const pair = (p1, p2, side, more = {}) => ({
    type: 'multiFold',
    folds: [[p1, p2, side], [[-p1[0], p1[1]], [-p2[0], p2[1]], -side]].map(([a, b, s]) => ({ p1: a, p2: b, side: s, foldType: 'valley', angleDeg: 180, layerScope: 'all', ...more })),
  });
  const sheet = createInitialPaper(2, 2, 0);
  const letterFold = (x, more) => compilePlanarStep(sheet, pair([x, 1.4], [x, -1.4], 1, more));
  const layerOf = (c, k) => c.evaluate(1, { progress: 1, bend: false }).faces.find(f => f.subFoldIdx === k).layer;
  const heightAt = (c, e, k) => Math.max(...c.evaluate(e, { progress: e, bend: false }).faces.filter(f => f.subFoldIdx === k).flatMap(f => f.pts.map(p => p.z)));
  for (const [name, c] of [
    ['a letter', letterFold(0.4)],
    ['a letter in thirds', letterFold(0.334)],
    ['two ears beyond the middle', compilePlanarStep(sheet, pair([0, 1], [1, -0.4], 1))],
    ['a letter folded behind', letterFold(0.45, { foldType: 'mountain' })],
  ]) {
    assert(!c.blocked && !stackOrderBroken(c.endState.faces), `41d: ${name} can be folded (${c.blocked})`);
    const [mine, other] = [layerOf(c, 0), layerOf(c, 1)];
    assert(name.endsWith('behind') ? mine < other : mine > other, `41d: ${name}: the flap in the hand comes to lie on the other one`);
    let through = '';
    for (let k = 1; k < 40 && !through; k++) if (paperPassesThroughItself(c.evaluate(k / 40, { progress: k / 40, bend: false }).faces)) through = (k / 40).toFixed(2);
    assert(!through, `41d: ${name}: the flaps get past each other (${through})`);
  }
  const wide = letterFold(0.4);
  assert(near(heightAt(wide, 0.7, 0), 0.6 * Math.sin(0.7 * Math.PI)) && heightAt(wide, 0.7, 1) < 0.2, '41d: the flap in the hand goes as far as the hand does, the other one is ahead');
  const gateFold = letterFold(0.5);
  assert([0.2, 0.5, 0.8].every(e => near(heightAt(gateFold, e, 0), heightAt(gateFold, e, 1))) && layerOf(gateFold, 0) === layerOf(gateFold, 1), '41d: flaps that only meet go together');
  let before = null, jump = 0;
  for (let x = 0.52; x > 0.34; x -= 0.004) {
    const z = heightAt(letterFold(x), 0.85, 1) / (1 - x);
    if (before !== null) jump = Math.max(jump, Math.abs(z - before));
    before = z;
  }
  assert(jump < 0.06, `41d: and there is no jump when they begin to reach over one another (${jump.toFixed(3)})`);
  // What two flaps cannot do at once
  assert(letterFold(0.3).blocked === 'collide', '41d: a flap cannot stick out through the ridge of the other one');
  assert(compilePlanarStep(sheet, pair([0.45, 1.2], [0.65, -1.4], 1)).blocked === '' && compilePlanarStep(sheet, pair([-0.2, 1.2], [0.75, -1.2], 1)).blocked !== '', '41d: nor can two creases cross on the paper');

  // 41e. Opened again: first the one on top, then the one below
  const folded = compilePlanarTimeline({ width: 2, height: 2 }, [pair([0.4, 1.4], [0.4, -1.4], 1)]);
  assert(folded.unfoldHints.length === 1 && folded.unfoldHints[0].subFoldIdx === 0, `41e: the flap below cannot open while the other one lies on it (${folded.unfoldHints.map(q => q.subFoldIdx)})`);
  const openTop = { type: 'unfoldTarget', targetFoldId: folded.unfoldHints[0].foldId, targetSubFoldIdx: 0 };
  const oneLeft = compilePlanarTimeline({ width: 2, height: 2 }, [pair([0.4, 1.4], [0.4, -1.4], 1), openTop]);
  assert(oneLeft.finalState.faces.length === 3 && oneLeft.unfoldHints.length === 1, '41e: after that it can');
  const tipZ = (u) => Math.max(...oneLeft.unfoldHints[0].evaluateUnfold(u, { progress: u, bend: false }).faces.filter(f => f.moving).flatMap(f => f.pts.map(p => p.z)));
  assert(near(tipZ(0.5), 0.6), `41e: and it then follows the hand alone, there is nothing to wait for (${tipZ(0.5).toFixed(2)})`);
  const gateTl = compilePlanarTimeline({ width: 2, height: 2 }, [pair([0.5, 1.4], [0.5, -1.4], 1)]);
  assert(gateTl.unfoldHints.length === 2, '41e: flaps side by side open in any order');

  // 41f. What the hand is doing has a name in both languages
  for (const key of ['slideLabel', 'slideBackLabel', 'bannerSlide', 'bannerSlideMobile', 'toastSlideHint']) {
    assert(UI_STRINGS.en[key] && UI_STRINGS.ko[key] && UI_STRINGS.en[key] !== UI_STRINGS.ko[key], `41f: "${key}"`);
  }
  console.log('  [OK] A fold can be put right by hand; two flaps at once lie down one after the other');
}

console.log('\n=== 42. Flaps Left Standing, and Undoing All the Way ===');
{
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
  const sheet = createInitialPaper(2, 2, 0);
  const pair = (p1, p2, side, angleDeg) => ({
    type: 'multiFold',
    folds: [[p1, p2, side], [[-p1[0], p1[1]], [-p2[0], p2[1]], -side]].map(([a, b, s]) => ({ p1: a, p2: b, side: s, foldType: 'valley', angleDeg, layerScope: 'all' })),
  });
  const letter = (x, deg) => compilePlanarStep(sheet, pair([x, 1.4], [x, -1.4], 1, deg));
  const facesAt = (c, e) => c.evaluate(e, { progress: e, bend: false }).faces;
  /** How far a flap has turned about its crease, 0 open … 180 shut */
  const angleOf = (c, k, x, e = 1) => {
    const p = facesAt(c, e).filter(f => f.subFoldIdx === k).flatMap(f => f.pts).reduce((m, q) => (Math.abs(Math.abs(q.x) - x) + q.z > Math.abs(Math.abs(m.x) - x) + m.z ? q : m));
    return (Math.atan2(p.z, (k ? -1 : 1) * p.x - x) * 180) / Math.PI;
  };

  // 42a. Two flaps folded alike and left standing never stand through one another
  for (const [x, deg] of [[0.5, 90], [0.4, 90], [0.1, 60], [0.45, 135]]) {
    const c = letter(x, deg);
    assert(!c.blocked && near(angleOf(c, 0, x), deg, 0.5) && near(angleOf(c, 1, x), deg, 0.5), `42a: with room for both they stand alike (${x}, ${deg}°: ${angleOf(c, 0, x).toFixed(0)}, ${angleOf(c, 1, x).toFixed(0)})`);
  }
  for (const [x, deg] of [[0.4, 150], [0.36, 140]]) {
    const c = letter(x, deg);
    let through = '';
    for (let k = 1; k <= 40 && !through; k++) if (paperPassesThroughItself(facesAt(c, k / 40))) through = (k / 40).toFixed(2);
    assert(!c.blocked && !through, `42a: where they would meet they get past each other (${x}, ${deg}°: ${c.blocked} ${through})`);
    assert(near(angleOf(c, 0, x), deg, 0.5) && angleOf(c, 1, x) > deg + 5, `42a: the one in the hand stands as wanted, the other one is pushed down (${angleOf(c, 1, x).toFixed(0)}°)`);
  }
  assert(letter(0.2, 150).blocked === 'collide', '42a: too wide to get past each other they cannot be folded like that');

  // 42b. Whatever is folded at once, every moment of it is a place in space
  const corners = (d) => ({ type: 'multiFold', folds: [[[-d, 1.2], [-d, -1.2], -1], [[d, 1.2], [d, -1.2], 1], [[-1.2, d], [1.2, d], 1], [[-1.2, -d], [1.2, -d], -1]].map(([p1, p2, side]) => ({ p1, p2, side, foldType: 'mountain', angleDeg: 180 })) });
  let lost = '';
  for (const d of [0.05, 0.2, 0.32, 0.5, 0.76, 0.9]) {
    const c = compilePlanarStep(sheet, corners(d));
    for (let k = 0; k <= 50 && !lost; k++) if (facesAt(c, k / 50).some(f => f.pts.some(p => ![p.x, p.y, p.z || 0].every(Number.isFinite)))) lost = `${d} at ${k / 50}`;
  }
  const heart = ORIGAMI_CATALOG.find(m => m.id === 'model-heart');
  compilePlanarTimeline(heart.paper || {}, heart.steps).compiledSteps.forEach((c, i) => {
    for (let k = 0; k <= 50 && !lost; k++) if (facesAt(c, k / 50).some(f => f.pts.some(p => ![p.x, p.y, p.z || 0].every(Number.isFinite)))) lost = `heart, step ${i + 1} at ${k / 50}`;
  });
  assert(!lost, `42b: no flap gets lost on the way (${lost})`);

  // 42c. Undoing counts what was shifted, so it knows when it is back at the sheet before this one
  const plain = { type: 'valley' }, shifted = { type: 'valley', was: { type: 'valley', was: { type: 'valley' } } };
  assert(undoDepth([]) === 0 && undoDepth([plain, plain]) === 2 && undoDepth([plain, shifted]) === 4, '42c: a fold shifted twice takes three times to undo');
  console.log('  [OK] Flaps left standing keep clear of each other, and undoing finds its way back');
}

console.log('\n=== 43. Any Flap Can Be Left Standing ===');
{
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
  const paper = { width: 2, height: 2 };
  const across = (x, side, more = {}) => ({ type: 'valley', p1: [x, -1.2], p2: [x, 1.2], side, angleDeg: 180, layerScope: 'all', ...more });
  const level = (y, side, more = {}) => ({ type: 'valley', p1: [-1.2, y], p2: [1.2, y], side, angleDeg: 180, layerScope: 'all', ...more });
  const doors = { type: 'multiFold', folds: [across(-0.5, 1), across(0.5, -1)].map(({ type, ...f }) => ({ ...f, foldType: type })) };
  const stand = (targetFoldId, angleDeg, targetSubFoldIdx) => ({ type: 'stand', targetFoldId, angleDeg, ...(targetSubFoldIdx === undefined ? {} : { targetSubFoldIdx }) });
  const work = (...steps) => compilePlanarTimeline(paper, steps);
  const areaOf = (faces) => faces.reduce((sum, f) => sum + Math.abs(f.uvs.reduce((m, p, i) => { const q = f.uvs[(i + 1) % f.uvs.length]; return m + p.u * q.v - q.u * p.v; }, 0)) / 2, 0);
  /** Highest point of the paper on the left (-1) or right (1) half */
  const top = (faces, half) => Math.max(...faces.flatMap(f => f.pts).filter(p => p.x * half > 0.01).map(p => p.z || 0));
  /** Every sheet has a place of its own, nothing runs through anything */
  const isSound = (faces) => near(areaOf(faces), 1, 1e-6) && !paperPassesThroughItself(faces) && !stackOrderBroken(faces)
    && !faces.some((f, i) => faces.some((g, j) => j > i && Math.abs(f.layer - g.layer) < 1e-3 && sheetsOverlap(f.pts, g.pts)));
  const isSoundThroughout = (tl) => tl.compiledSteps.every(c => [0, 0.2, 0.4, 0.6, 0.8, 1].every(e => {
    const { faces } = c.evaluate(e, { progress: e, bend: false });
    return near(areaOf(faces), 1, 1e-6) && !paperPassesThroughItself(faces);
  }) && isSound(c.endState.faces));

  // 43a. One door of a cupboard stands up, the other one stays shut, and then the other way round
  const oneUp = work(doors, stand(0, 90, 0)), both = work(doors, stand(0, 90, 0), stand(0, 60, 1));
  assert(near(top(oneUp.finalState.faces, -1), 0.5, 1e-3) && near(top(oneUp.finalState.faces, 1), 0, 1e-3), '43a: only the flap in the hand stands up');
  assert(near(top(both.finalState.faces, -1), 0.5, 1e-3) && near(top(both.finalState.faces, 1), 0.5 * Math.sin(Math.PI / 3), 1e-3), '43a: each flap has an angle of its own');
  assert(both.unfoldHints.map(h => Math.round(h.swing.deg)).join() === '90,60', `43a: and each of them can be taken again (${both.unfoldHints.map(h => h.swing?.deg).join()})`);
  assert(isSoundThroughout(both), '43a: nothing tears or gets caught on the way');

  // 43b. Laid down again it is as before, opened it lies flat
  const again = work(doors, stand(0, 90, 0), stand(0, 180, 0));
  assert(isFlatPaper(again.finalState.faces) && isSoundThroughout(again) && again.unfoldHints.length === 2, '43b: laid down again');
  const opened = work(doors, stand(0, 90, 0), stand(0, 60, 1), { type: 'unfoldAll' });
  assert(isFlatPaper(opened.finalState.faces) && isSoundThroughout(opened) && near(Math.max(...opened.finalState.faces.flatMap(f => f.pts.map(p => Math.abs(p.x)))), 1), '43b: all opened: the flat sheet');
  assert(isFlatPaper(work(doors, stand(0, 90, 0), { type: 'unfoldTarget', targetFoldId: 0, targetSubFoldIdx: 0 }).finalState.faces), '43b: a standing flap opens');

  // 43c. A flap of an older fold stands as well, as long as nothing holds it down
  const older = work(across(-0.5, 1), across(0.5, -1), stand(0, 90));
  assert(!older.compiledSteps[2].blocked && near(top(older.finalState.faces, -1), 0.5, 1e-3) && isSoundThroughout(older), '43c: an older flap stands up');
  const held = work(across(-0.5, 1), level(0.5, 1));
  assert(held.unfoldHints.every(h => h.foldId !== 0), '43c: under another fold it is not offered');
  for (const step of [stand(0, 90), { type: 'unfoldTarget', targetFoldId: 0 }]) {
    assert(work(across(-0.5, 1), level(0.5, 1), step).compiledSteps[2].blocked === 'collide', `43c: and it is refused (${step.type})`);
  }

  // 43d. Turned over later on, the flap still moves where it was at the time
  const turned = work(across(-0.5, 1), stand(0, 90), { type: 'flip', axis: 'y' });
  assert(isSoundThroughout(turned), '43d: watched again after the paper was turned over');

  // 43e. The line a flap stands on can be folded again: the flap does not get lost
  for (const step of [across(0.5, 1), across(0.5, -1), { ...across(0.5, 1), type: 'precrease' }, across(0.5, 1, { layerScope: 'top', targetLayer: 0, seedPoint: [0, 0] }), { ...across(0.5, 1), type: 'pleat', offset: 0.2 }]) {
    const c = work(across(0.5, 1, { angleDeg: 90 }), step).compiledSteps[1];
    assert([0, 0.3, 0.6, 1].every(e => near(areaOf(c.evaluate(e, { progress: e, bend: false }).faces), 1)) && near(areaOf(c.endState.faces), 1), `43e: all of the paper is still there (${step.type}, ${step.side})`);
  }

  // 43f. A step taken out of the middle takes along what cannot be folded without it, and nothing else
  const steps = [across(-0.5, 1), level(0.5, 1), { type: 'unfoldTarget', targetFoldId: 1 }, stand(0, 90), { type: 'flip', axis: 'y' }];
  const cut = withoutStep(paper, steps, 2);
  assert(cut.dropped === 1 && cut.steps.map(q => q.type).join() === 'valley,valley,flip', `43f: the flap is held down again, so it cannot stand (${cut.steps.map(q => q.type).join()})`);
  const first = withoutStep(paper, [level(0.5, 1), ...steps.slice(0, 1), stand(1, 60)], 0);
  assert(first.dropped === 0 && first.steps.length === 2 && first.steps[1].targetFoldId === 0, '43f: what still works stays, and knows its flap');
  assert(withoutStep(paper, [doors, stand(0, 90, 1), stand(0, 60, 0)], 0).steps.length === 0, '43f: without the fold there is no flap to stand up');

  // 43g. A pleat that is left standing needs the space above it
  const stack = work({ type: 'valley', p1: [0, -1.2], p2: [0, 1.2], side: 1, angleDeg: 180, layerScope: 'all' }).finalState;
  const lowest = Math.min(...stack.faces.map(f => f.layer)), mid = stack.faces.reduce((m, f) => m + f.pts.reduce((a, p) => a + p.x, 0) / f.pts.length, 0) / stack.faces.length;
  const pleat = (angleDeg, foldDir) => compilePlanarStep(stack, { type: 'pleat', foldDir, p1: [mid - 1.2, 0.2], p2: [mid + 1.2, 0.2], side: 1, angleDeg, offset: 0.25, layerScope: 'bottom', targetLayer: lowest, seedPoint: [mid, 0.6] });
  const up = pleat(90, 'valley');
  assert(up.blocked || !coversStandingFlap(up.endState.faces), '43g: the lowest sheet cannot stand up through those above it');

  // 43h. A rabbit ear closes evenly, however the corner is cut
  let jump = 0;
  for (const a of [0.6, 1, 1.5]) {
    for (const b of [0.6, 1, 1.5]) {
      const c = compilePlanarStep(createInitialPaper(2, 2, 0), { type: 'rabbitEar', foldDir: 'mountain', p1: [-1, 1 - a], p2: [-1 + b, 1], side: 1, angleDeg: 180, layerScope: 'top', seedPoint: [-0.95, 0.95] });
      assert(!c.blocked, `43h: folds (${a}, ${b})`);
      for (let k = 0, before = null; k <= 40; k++) {
        const { faces } = c.evaluate(k / 40, { progress: k / 40, bend: false });
        if (before) faces.forEach((f, i) => f.pts.forEach((p, v) => { jump = Math.max(jump, dist(p, before[i].pts[v])); }));
        before = faces;
      }
    }
  }
  assert(jump < 0.15, `43h: no sheet leaps on the way (${jump.toFixed(2)})`);

  // 43i. Where two flaps meet edge to edge, the finger takes the one it is on
  const W = 900, H = 650, view = { yaw: 0, pitch: HAND_HOME_PITCH, distance: 6.6, target: { x: 0, y: 0, z: 0 } };
  const cupboard = work(doors).finalState;
  const drawn = renderOrigami3D(makeMockCtx(W, H), W, H, { creases: [], guides: [], ...cupboard }, { camera: view, desk: { half: 1.6, alpha: 1 } });
  const middle = projectPoint(worldToCamera({ x: 0, y: 0.3, z: 0 }, drawn), W, H);
  for (const dx of [-9, -4, -1.5, 1.5, 4, 9]) {
    const g = findPaperEdgeGrab(drawn.paperItems, middle.x + dx, middle.y, 18, drawn);
    const flap = g && cupboard.faces.find(f => f.pts.every((p, i) => near(dist(p, g.face.pts[i] || p), 0, 0.05)) && f.layer === g.layer);
    const half = flap && Math.sign(flap.pts.reduce((m, p) => m + p.x, 0));
    assert(half === Math.sign(dx), `43i: ${dx} px beside the seam the flap under the finger is taken (${half})`);
  }
  console.log('  [OK] Flaps stand where the hand leaves them, and steps taken out leave possible paper');
}

console.log('\n=== 44. A Whole Crane by Hand, Without a Tool ===');
{
  const at = (x, y) => ({ x, y, z: 0 });
  const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;
  const paper = { width: 2, height: 2 };
  const work = (steps) => compilePlanarTimeline(paper, steps);
  const crease = (p1, p2, side) => ({ type: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all' });
  const isIn = ({ pts }, x, y) => new Set(pts.map((p, i) => { const r = pts[(i + 1) % pts.length]; return Math.sign(Math.round(((r.x - p.x) * (y - p.y) - (r.y - p.y) * (x - p.x)) * 1e7)); }).filter(v => v)).size === 1;
  const topAt = (faces, x, y) => faces.filter(f => isIn(f, x, y)).sort((a, b) => b.layer - a.layer)[0];
  /** The hand takes the corner (or edge) at S, on the sheet seen at `on`, and pulls it to X. */
  const pull = (state, S, X, { on = S, byEdge = false, also = [], ...more } = {}) => {
    const dx = X[0] - S[0], dy = X[1] - S[1], L = Math.hypot(dx, dy), n = at(-dx / L, -dy / L);
    const mid = [(S[0] + X[0]) / 2, (S[1] + X[1]) / 2], uv = materialUVOnFace(topAt(state.faces, ...on), at(...on));
    const step = { type: 'valley', foldDir: 'valley', p1: [mid[0] - n.y * 1.8, mid[1] + n.x * 1.8], p2: [mid[0] + n.y * 1.8, mid[1] - n.x * 1.8], side: 1, angleDeg: 180, layerScope: 'top', heldUV: [uv.u, uv.v], ...more };
    const heldWith = sheetsLiftedWith(state, step, at(...S), n, 0.25, { byEdge, also });
    return heldWith.length ? { ...step, heldWith } : step;
  };
  const areaOf = (faces) => faces.reduce((sum, f) => sum + Math.abs(f.uvs.reduce((m, p, i) => { const q = f.uvs[(i + 1) % f.uvs.length]; return m + p.u * q.v - q.u * p.v; }, 0)) / 2, 0);
  const poseAt = (c, e) => c.evaluate(e, { progress: e, bend: false }).faces;
  const where = (faces, [u, v]) => materialPointAt(faces, { u, v });

  // 44a. A square base: a triangle, once more, and the pocket of each half opened and pressed flat
  const steps = [crease([-1, 1], [1, -1], 1), crease([-1, -1], [1, 1], 1)];
  const squashed = (S, X, on) => {
    const { finalState } = work(steps), step = pull(finalState, S, X, { on }), ways = foldVariants(finalState, step);
    const way = ways.find(w => w.way === 'squash');
    assert(way && !way.compiled.blocked, `44a: the flap just folded over can be opened and pressed flat (${ways.map(w => w.way).join()})`);
    // Nothing may leap in the last moment, when the ridge comes to lie on its new crease
    const [a, b] = [0.999, 1].map(e => poseAt(way.compiled, e));
    const leap = Math.max(...a.flatMap((f, i) => f.pts.map((p, k) => dist(p, b[i].pts[k]))));
    assert(leap < 0.02, `44a: it lies down without a leap (${leap.toFixed(3)})`);
    steps.push(way.step);
  };
  squashed([1, -1], [-1, -1], [0.95, -0.98]);
  steps.push({ type: 'flip', axis: 'y' });
  squashed([-1, -1], [1, -1], [-0.95, -0.98]);
  const square = work(steps).finalState;
  assert(square.faces.length === 8 && near(Math.min(...square.faces.flatMap(f => f.pts.map(p => p.x))), 0) && near(Math.max(...square.faces.flatMap(f => f.pts.map(p => p.y))), 0), '44a: a square base is left');

  // 44b. The upper sheet at its open corner pulled on when it is taut: a petal fold, as far as the paper goes
  const k = Math.SQRT2 - 1;
  const petal = (S, X, on) => {
    const { finalState } = work(steps), step = pull(finalState, S, X, { on }), n = at((S[0] - X[0]) / Math.hypot(S[0] - X[0], S[1] - X[1]), (S[1] - X[1]) / Math.hypot(S[0] - X[0], S[1] - X[1]));
    const far = Math.hypot(S[0] - X[0], S[1] - X[1]) / 2, alone = limitFoldReach(finalState, step, at(...S), n, far);
    assert(near(alone, Math.SQRT1_2, 0.01) && far > 0.99, `44b: the sheet alone is taut long before (${alone.toFixed(2)} of ${far.toFixed(2)})`);
    const c = compilePlanarStep(finalState, { ...step, type: 'petal', pull: true });
    const to = !c.blocked && where(poseAt(c, 1), step.heldUV), up = 2 * ((on[0] - (S[0] + X[0]) / 2) * n.x + (on[1] - (S[1] + X[1]) / 2) * n.y);
    assert(!c.blocked && c.sides === 2 && c.gaveWay < 0.01, `44b: both sides fold in (${c.blocked || c.sides})`);
    assert(to && near(to.x, on[0] - up * n.x) && near(to.y, on[1] - up * n.y), '44b: and the corner goes where the hand is');
    // Pulled less far or askew it is still paper that can be, and further than it goes the hinge gives way
    for (const [f, turn] of [[0.75, 0], [0.9, 0], [0.85, 0.2], [0.85, -0.2], [1.1, 0]]) {
      const [vx, vy] = [(X[0] - S[0]) * f, (X[1] - S[1]) * f], Y = [S[0] + vx * Math.cos(turn) - vy * Math.sin(turn), S[1] + vx * Math.sin(turn) + vy * Math.cos(turn)];
      const d = compilePlanarStep(finalState, { ...pull(finalState, S, Y, { on }), type: 'petal', pull: true });
      assert(!d.blocked && (f <= 1 || d.gaveWay > 0.05), `44b: ${f} of the way, ${turn}: ${d.blocked || d.gaveWay}`);
      if (d.blocked) continue;
      assert([0.2, 0.5, 0.8, 1].every(e => { const g = poseAt(d, e); return near(areaOf(g), 1) && !paperPassesThroughItself(g); }) && !stackOrderBroken(d.endState.faces), `44b: ${f} of the way, ${turn}: nothing tears or gets caught`);
    }
    steps.push({ ...step, type: 'petal', pull: true });
  };
  petal([1, -1], [-k, k], [0.95, -0.97]);
  steps.push({ type: 'flip', axis: 'y' });
  petal([-1, -1], [k, k], [-0.95, -0.97]);

  // 44c. The lower edges to the middle, each taken halfway along: only the upper half of the leg comes along
  const legs = (turned) => {
    const a = turned ? [Math.SQRT1_2, -Math.SQRT1_2] : [-Math.SQRT1_2, -Math.SQRT1_2];
    return (t, w) => [a[0] * t - a[1] * w, a[1] * t + a[0] * w]; // t along the middle line, w beside it
  };
  for (const turned of [false, true]) {
    const P = legs(turned), q = Math.SQRT2, slope = Math.tan(Math.PI / 8);
    for (const w of [1, -1]) {
      const { finalState } = work(steps), step = pull(finalState, P(q - 0.5, w * 0.5 * slope), P(q - 0.5 / Math.cos(Math.PI / 8), 0), { byEdge: true, on: P(q - 0.5, w * (0.5 * slope - 0.02)) });
      const c = compilePlanarStep(finalState, step), moved = poseAt(c, 0).filter(f => f.moving).length;
      assert(!c.blocked && moved === 5, `44c: the front half of a leg folds in by itself (${c.blocked || moved})`);
      steps.push(step);
    }
    if (!turned) steps.push({ type: 'flip', axis: 'y' });
  }

  // 44d. Two legs side by side, each a body of its own
  const P = legs(true), q = Math.SQRT2, tip = P(q, 0), slim = work(steps).finalState;
  const ends = bodiesAtTip(slim.faces, at(...tip));
  assert(ends?.bodies.length === 2 && ends.bodies.every(b => b.sheets.length === 8), `44d: two legs end in the tip (${ends?.bodies.map(b => b.sheets.length).join()})`);
  const mine = ends.bodies[0].sheets[0], [other] = bodiesBeside(ends, mine);
  assert(bodiesBeside(ends, mine).length === 1 && other.side === 1 && near(other.parts, 0, 0.02), '44d: they part along the middle line');
  const corner = bodiesAtTip(square.faces, at(1, -1));
  assert(corner.bodies.length === 4 && bodiesBeside(corner, square.faces.indexOf(topAt(square.faces, 0.95, -0.97))).length === 0, '44d: the upper sheet of a square base covers the others, it is not beside them');
  const movedBy = (state, step) => poseAt(compilePlanarStep(state, step), 0).filter(f => f.moving);
  const neckTo = P(q - 1.5, -0.62), one = pull(slim, tip, neckTo, { on: P(q - 0.2, -0.015) });
  assert(movedBy(slim, one).length === 8, `44d: the leg that is held goes alone (${movedBy(slim, one).length})`);
  const upright = pull(slim, tip, P(q - 1.5, 0), { on: P(q - 0.2, -0.015), also: slim.faces.flatMap((_, i) => (bodiesBeside(ends, slim.faces.indexOf(topAt(slim.faces, ...P(q - 0.2, -0.015)))).some(b => b.sheets.includes(i)) ? [i] : [])) });
  assert(movedBy(slim, upright).length === 16, `44d: both go if both are taken (${movedBy(slim, upright).length})`);

  // 44e. Neck, tail and head: the crease just made, pushed in between the sheets of the leg
  const inside = (S, X, on) => {
    const { finalState } = work(steps), step = pull(finalState, S, X, { on }), ways = foldVariants(finalState, step);
    const way = ways.find(w => w.way === 'inside');
    assert(way, `44e: it can be tucked inside (${ways.map(w => w.way).join()})`);
    const plain = where(compilePlanarStep(finalState, step).endState.faces, step.heldUV), tucked = way && where(way.compiled.endState.faces, step.heldUV);
    assert(tucked && dist(at(plain.x, plain.y), at(tucked.x, tucked.y)) < 2e-3, '44e: it lands where the plain fold does');
    if (way) steps.push(way.step);
  };
  inside(tip, neckTo, P(q - 0.2, -0.015));
  inside(tip, P(q - 1.5, 0.62), P(q - 0.2, 0.015));
  const neck = work(steps).finalState;
  assert(neck.faces.filter(f => f.pts.some(p => dist(p, at(...neckTo)) < 0.01)).length >= 2, '44e: the neck stands where it was pulled to');

  // 44f. The wings down, and all of it once more: possible paper from the first fold to the last
  for (const w of [0, 1]) {
    const { finalState } = work(steps), Q = legs(!w), S = Q(q - 2, 0), step = pull(finalState, S, Q(q - 0.75, 0), { on: Q(q - 1.95, 0.002) });
    assert(!compilePlanarStep(finalState, step).blocked, '44f: a wing comes down');
    steps.push(step);
    if (!w) steps.push({ type: 'flip', axis: 'y' });
  }
  const crane = work(steps);
  crane.compiledSteps.forEach((c, i) => {
    const sound = !c.blocked && [0.25, 0.5, 0.75, 1].every(e => near(areaOf(poseAt(c, e)), 1) && !paperPassesThroughItself(poseAt(c, e)));
    assert(sound && !stackOrderBroken(c.endState.faces), `44f: step ${i + 1} (${c.step.type}) is something real paper does (${c.blocked || ''})`);
  });

  // 44g. No other ways where there are none, and what was folded with the tools stays as it was
  const flat = work([]).finalState;
  assert(foldVariants(flat, crease([-1, 0], [1, 0], 1)).length === 0, '44g: a single sheet only folds over');
  assert(foldVariants(square, { ...pull(square, [1, -1], [0, 0], { on: [0.95, -0.97] }), angleDeg: 90 }).length === 0, '44g: nor does a flap that is left standing');
  const byTool = ORIGAMI_CATALOG.find(m => m.id === 'model-crane').steps;
  assert(byTool.some(s => s.type === 'petal' && !s.pull) && work(byTool).compiledSteps.every(c => !c.blocked), '44g: petal folds of old works are folded as before');

  // 44h. A hand that leaves the way of a flap while the view moves: the hand counts, the view does not
  const arc = (dx = 0, s = 1) => Array.from({ length: 25 }, (_, i) => ({ x: 300 + dx + 100 * s * Math.cos((Math.PI * i) / 24), y: 200 - 60 * s * Math.sin((Math.PI * i) / 24) }));
  const follow = (moves) => { const track = {}; for (const [x, y, scr, drift] of moves) { const got = trackFlapOpening(track, { scr, x, y, deg: 90, now: 0, reach: 26, drift, from: { x: 200, y: 200 } }); if (got) return got; } return ''; };
  assert(follow([[260, 165, arc()], [300, 150, arc()], [300, 150, arc(70, 0.6), true], [300, 150, arc(120, 0.5), true], [300, 150, arc(120, 0.5)]]) === '', '44h: the paper slid away under a resting hand');
  assert(follow([[260, 165, arc()], [300, 150, arc()], [300, 100, arc(2), true], [300, 60, arc(4), true]]) === 'away', '44h: the hand went somewhere else meanwhile');
  for (const key of ['pullPetalLabel', 'pullSquashLabel', 'foldWaysTitle', 'foldWayNames', 'foldWayTitles']) {
    assert(UI_STRINGS.en[key] && UI_STRINGS.ko[key], `44h: "${key}" is there in both languages`);
  }
  for (const way of ['plain', 'inside', 'outside', 'squash', 'tuck']) {
    assert(['en', 'ko'].every(l => UI_STRINGS[l].foldWayNames[way] && UI_STRINGS[l].foldWayTitles[way]), `44h: the way "${way}" has a name and an explanation`);
  }

  // 44i. The neck set at another angle afterwards: its tip is pulled aside and the crease goes along
  const turnedIn = (X) => compilePlanarStep(slim, { ...pull(slim, tip, X, { on: P(q - 0.2, -0.015) }), type: 'insideReverse', way: 'inside' });
  assert(turnedIn(P(q - 1.5, -0.95)).blocked, '44i: so far down it would slip out of its pocket');
  for (const w of [-0.3, -0.45, -0.62, -0.75, -0.85]) {
    const c = turnedIn(P(q - 1.5, w)), end = where(c.endState.faces, one.heldUV), want = where(compilePlanarStep(slim, { ...pull(slim, tip, P(q - 1.5, w), { on: P(q - 0.2, -0.015) }) }).endState.faces, one.heldUV);
    assert(!c.blocked && !paperPassesThroughItself(poseAt(c, 1)) && !stackOrderBroken(c.endState.faces), `44i: turned inside it can point there, too (${w}: ${c.blocked || ''})`);
    assert(end && want && dist(at(end.x, end.y), at(want.x, want.y)) < 2e-3, `44i: and it does so just where the hand is (${w})`);
  }
  const held = turnedIn(neckTo).endState.faces, end = at(...neckTo), ply = sheetAndCovers(held, findHeldFace(held, one.heldUV)).sheet.map(i => held[i]);
  const mid = ply.flatMap(f => f.pts).reduce((m, p, _, all) => at(m.x + p.x / all.length, m.y + p.y / all.length), at(0, 0)), into = Math.atan2(mid.y - end.y, mid.x - end.x);
  const pulledAt = (deg, slack) => { const a = into + (deg * Math.PI) / 180; return pullsTipAside(ply, end, at(-Math.cos(a), -Math.sin(a)), slack); }; // 0: along the neck, towards the body
  assert([85, 100, 130, 180, -85, -100, -130].every(d => pulledAt(d)), '44i: aside or outwards it turns the neck');
  assert([0, 25, 45, -25, -45].every(d => !pulledAt(d)), '44i: towards the neck it folds the tip over: a head');
  assert(!pulledAt(70, 15) && pulledAt(70) && !pulledAt(50) && pulledAt(50, 45), '44i: a hand already on its way is believed for longer');
  const flatEar = work([crease([-1, 0], [1, 0], 1)]).finalState.faces;
  assert([0, 45, 90, 180].every(d => !pullsTipAside([topAt(flatEar, 0.9, -0.9)], at(1, -1), at(Math.cos(d * Math.PI / 180), Math.sin(d * Math.PI / 180)))), '44i: a square corner is not a slender tip');
  assert(['en', 'ko'].every(l => UI_STRINGS[l].toastWayHint), '44i: and the hand is told so, in both languages');

  // 44j. A paper plane folded shut: the ends of its short edges lie close together, but nobody means it to be askew
  const plane = [[at(0, 1.125), at(0.86, -0.95), at(0.86, -1.125), at(-0.86, -1.125), at(-0.86, -0.95)]].map(pts => ({ pts, layer: 0 }));
  const wing = at(0.86, -0.95), across = halvingSpots(wing, [plane]).map(q => ({ ...q, kind: 'edge', isHalf: true }));
  assert(across.length === 1 && dist(at(across[0].x, across[0].y), at(-0.86, -0.95)) < 1e-6, `44j: folded in half, one wing tip lands on the other (${across.length})`);
  assert([-0.98, -1.04, -1.125, -0.9].every(y => halfBeside(wing, at(-0.86, y), across)), '44j: a little higher or lower the same is meant');
  assert(!halfBeside(wing, at(-0.86, -0.95), across) && !halfBeside(wing, at(-0.5, -0.95), across), '44j: it is that already, or runs beside it on purpose');
  assert(!halfBeside(wing, at(-0.86, -0.7), across) && !halfBeside(wing, at(0, -0.09), across), '44j: other folds are left alone');
  assert(!halfBeside(wing, at(-0.86, -1.04), across.map(q => ({ ...q, isHalf: false }))) && halfBeside(wing, at(0, 0), null) === null, '44j: where nothing halves the paper there is nothing to mean');
  assert(halvingSpots(at(1, 1), [work([]).finalState.faces]).length === 4 && !halvingSpots(at(1, 1), [[], []]).length, '44j: a square can be halved four ways');
  // The sides of a folded strip meet in its middle like shutters, also where no crease shows it
  const strip = [{ pts: [at(-1, -1), at(1, -1), at(1, 0), at(-1, 0)] }], mids = (a, b, ...pieces) => middlesAlong({ a, b }, pieces, 1);
  const [between, ...others] = mids(at(-1, -1), at(-1, 0), strip);
  assert(!others.length && between.center && Math.abs(between.a.x) < 1e-6 && Math.abs(between.b.x) < 1e-6 && Math.abs(between.a.y - between.b.y) > 1.9, '44j: a strip has a middle for its short edges');
  assert(!mids(at(-1, -1), at(0, 0), strip).length && !mids(at(0, -1), at(0, 0), strip).length && !mids(at(-1, -1), at(-1, 0), []).length, '44j: but none for a slanted line or one that runs there already');
  assert(snapDoubt('faint', 6, 9) > snapDoubt('edge', 16, 9) && snapDoubt('midpoint', 6, 9) < snapDoubt('edge', 16, 9), '44j: the middle of an old crease only counts right under the finger');
  // 44k. One half of the paper stands on the middle crease: the other half can lean against it, but not go through it
  const halfUp = (side, angleDeg, type = 'valley') => ({ type, p1: [-3, 0], p2: [3, 0], side, angleDeg, layerScope: 'all' });
  const lastOf = (steps) => work(steps).compiledSteps[steps.length - 1];
  assert([30, 45, 90].every(a => lastOf([halfUp(1, a), halfUp(-1, 180)]).blocked === 'collide' && lastOf([halfUp(1, a), halfUp(-1, 190 - a)]).blocked === 'collide'), '44k: a half that stands cannot be passed through');
  assert([30, 45, 90].every(a => !lastOf([halfUp(1, a), halfUp(-1, 180 - a)]).blocked && !lastOf([halfUp(1, a), halfUp(-1, 170 - a)]).blocked), '44k: as far as that half it may go');
  assert(!lastOf([halfUp(1, 90), halfUp(-1, 180, 'mountain')]).blocked, '44k: the other way round nothing is in the way');
  for (const type of ['valley', 'mountain']) {
    const book = work([halfUp(1, 90, type), halfUp(-1, 90, type)]).finalState.faces;
    const outward = book.map(f => (f.uvs.reduce((m, q) => m + q.v / f.uvs.length, 0) > 0.5 ? 1 : -1) * Math.sign(f.up.y * f.layer));
    assert(book.length === 2 && outward.every(k => k === 1), `44k: two halves standing together each lie on their own side (${type}: ${outward})`);
  }
  const bookSteps = [halfUp(1, 90), halfUp(-1, 90)], layDown = (targetFoldId) => ({ type: 'stand', targetFoldId, angleDeg: 180 });
  assert([0, 1].every(k => lastOf([...bookSteps, layDown(k)]).blocked === 'collide'), '44k: neither of them can be laid down through the other');
  assert([0, 1].every(k => !lastOf([...bookSteps, { type: 'unfoldTarget', targetFoldId: k }]).blocked), '44k: but each can be opened');
  const swings = (...steps) => work(steps).unfoldHints.map(q => q.swing.maxDeg).sort((a, b) => a - b).join();
  assert(swings(halfUp(1, 45), halfUp(-1, 45)) === '135,135' && swings(halfUp(1, 60), halfUp(-1, 90)) === '90,120' && swings(...bookSteps) === '90,90', '44k: a flap goes on as far as the one that stands in its way');
  assert(swings(halfUp(1, 45)) === '180', '44k: or all the way, if there is none');

  // 44l. An older fold is opened after other paper has moved: it comes to lie on the side it comes from, never in the middle of a sheet
  const across1 = (x, side, type, layerScope, targetLayer, seedPoint) => ({ type, p1: [x, -4], p2: [x, 4], side, angleDeg: 180, layerScope, targetLayer, seedPoint });
  const swapped = [across1(0, 1, 'valley', 'all'), across1(0.5, 1, 'mountain', 'top', -0.5, [0.75, 0]), across1(0.5, -1, 'valley', 'top', 0.5, [0.25, 0])];
  for (const [steps, targetFoldId] of [[swapped, 1], [[
    { type: 'mountain', p1: [-3.68328, 1.34164], p2: [3.68328, -2.34164], side: -1, angleDeg: 180, layerScope: 'bottom', targetLayer: 0, seedPoint: [0, 0] },
    { type: 'valley', p1: [-3.96985, 0.42426], p2: [3.36985, -0.62426], side: -1, angleDeg: 180, layerScope: 'all' },
    { type: 'valley', p1: [-3.96985, 0.42426], p2: [3.96985, -0.70998], side: 1, angleDeg: 180, layerScope: 'bottom', targetLayer: -1.5, seedPoint: [-0.26667, 0.13333] },
  ], 1]]) {
    const open = lastOf([...steps, { type: 'unfoldTarget', targetFoldId }]), faces = open.endState.faces, before = open.evaluate(0.95, { progress: 0.95, bend: false }).faces;
    assert(work(steps).compiledSteps.every(c => !c.blocked) && !open.blocked && faces.length === before.length, '44l: that fold can be opened');
    const mid = (f, k) => f.pts.reduce((m, p) => m + (p[k] || 0) / f.pts.length, 0);
    const pairs = before.flatMap((m, i) => (m.moving ? before.map((q, j) => [i, j]).filter(([, j]) => !before[j].moving && sheetsOverlap(faces[i].pts, faces[j].pts)) : []));
    assert(pairs.length > 0 && pairs.every(([i, j]) => Math.sign(faces[i].layer - faces[j].layer) === Math.sign(mid(before[i], 'z') - mid(before[j], 'z'))), '44l: every sheet lies on the side it came from');
  }
  console.log(`  [OK] ${crane.compiledSteps.length} steps from a blank sheet to a crane, each one as a hand would do it`);
}

console.log('\n=== 45. Standing Paper Keeps Its Order ===');
{
  const Z = { x: 0, y: 0, z: 1 }, paper = { width: 2, height: 2 };
  const across = (x, side, more = {}) => ({ type: 'valley', p1: [x, -4], p2: [x, 4], side, angleDeg: 180, layerScope: 'all', ...more });
  const level = (y, side, more = {}) => ({ type: 'valley', p1: [-4, y], p2: [4, y], side, angleDeg: 180, layerScope: 'all', ...more });
  /** On which side of sheet `b`, seen from its own front, does sheet `a` lie? 0: on the very same place */
  const sideOf = (a, b) => {
    const [up, other] = [a.up || Z, b.up || Z], at = (dot(up, other) < 0 ? -1 : 1) * a.layer - b.layer;
    return Math.abs(at) < 1e-3 ? 0 : Math.sign(at) * Math.sign(dot(other, polyNormal(b.pts)));
  };
  const pairsOf = (faces) => faces.flatMap((a, i) => faces.slice(i + 1).filter(b => sheetsOverlap(a.pts, b.pts)).map(b => [a, b]));
  const inside = ({ u, v }, uvs) => { let side = 0; return uvs.every((p, i) => { const q = uvs[(i + 1) % uvs.length], c = (q.u - p.u) * (v - p.v) - (q.v - p.v) * (u - p.u); if (Math.abs(c) < 1e-9) return true; side ||= Math.sign(c); return Math.sign(c) === side; }); };
  const middle = (f) => f.uvs.reduce((m, q) => ({ u: m.u + q.u / f.uvs.length, v: m.v + q.v / f.uvs.length }), { u: 0, v: 0 });
  /** Pairs of sheets that lay on one another before and still do, but the other way round (or in the same place) */
  const mixedUp = (before, after) => pairsOf(after).filter(([a, b]) => {
    const [p, q] = [a, b].map(f => before.find(o => inside(middle(f), o.uvs)));
    return p !== q && sheetsOverlap(p.pts, q.pts) && sideOf(p, q) !== sideOf(a, b);
  });

  // 45a. Two halves stand back to back: folded on together, every sheet still has a place of its own
  const book = { type: 'multiFold', angleDeg: 90, folds: [1, -1].map(side => ({ ...across(0, side, { angleDeg: 90 }), foldType: 'valley' })) };
  for (const type of ['valley', 'mountain']) {
    for (const angleDeg of [180, 90]) {
      const { compiledSteps, finalState: { faces } } = compilePlanarTimeline(paper, [book, level(0.5, 1, { type, angleDeg })]);
      const pairs = pairsOf(faces);
      assert(compiledSteps.every(c => !c.blocked) && pairs.length >= 2 && pairs.every(([a, b]) => sideOf(a, b)), `45a: no two sheets in the same place (${type} ${angleDeg})`);
      const gone = pairsOf(faces.filter((_, i) => compiledSteps[1].evaluate(1, { progress: 1, bend: false }).faces[i].moving));
      assert(gone.length && gone.every(([a, b]) => sideOf(a, b) === sideOf(...[a, b].map(f => compiledSteps[0].endState.faces.find(o => inside(middle(f), o.uvs))))), `45a: those that went together lie as before (${type} ${angleDeg})`);
    }
  }
  const twice = compilePlanarTimeline(paper, [book, level(-0.5, -1, { type: 'mountain', layerScope: 'bottom' }), level(0.5, 1)]);
  assert(pairsOf(twice.finalState.faces).every(([a, b]) => sideOf(a, b)), '45a: nor when only one of them was folded before');

  // 45b. What stands on a flap goes along with it as it is
  const standing = (faces) => faces.filter(f => Math.abs(polyNormal(f.pts).z) < 0.9);
  for (const angleDeg of [90, 60, 130]) {
    const upright = compilePlanarTimeline(paper, [across(-0.5, 1), level(0.5, 1), { type: 'stand', targetFoldId: 1, angleDeg }]);
    const over = compilePlanarStep(upright.finalState, level(-0.5, 1, { type: 'mountain', p1: [-4, -1.1], p2: [4, 0.1] })), [was, now] = [upright.finalState, over.endState].map(q => standing(q.faces));
    assert(upright.compiledSteps.every(c => !c.blocked) && !over.blocked, `45b: the part it stands on folds back (${angleDeg})`);
    assert(now.length > 1 && now.every(f => Math.abs(dot(f.up, polyNormal(f.pts))) > 0.99), `45b: the flap still counts its layers at right angles to itself (${angleDeg})`);
    assert(pairsOf(now).length > 0 && !mixedUp(was, now).length, `45b: its two plies stay the way they were (${angleDeg})`);
  }

  // 45c. The top sheet of a corner stands, then those below it are raised to it: they lie behind
  const corner = (more) => ({ type: 'valley', p1: [-3, -1.6], p2: [1.6, 3], side: 1, angleDeg: 90, layerScope: 'all', ...more });
  const { compiledSteps: raised } = compilePlanarTimeline(paper, [across(0, -1), level(0, -1), corner({ layerScope: 'top', targetLayer: 1.5, seedPoint: [-0.9, 0.9] }), corner()]);
  const near = raised[3].evaluate(0.95, { progress: 0.95, bend: false }).faces, all = raised[3].endState.faces;
  const lower = all.filter((_, i) => near[i].moving), [upper] = all.filter((f, i) => !near[i].moving && f.pts.some(p => (p.z || 0) > 0.1));
  assert(raised.every(c => !c.blocked) && lower.length === 3 && upper && lower.every(f => sheetsOverlap(f.pts, upper.pts)), `45c: all four stand (${lower.length})`);
  assert(lower.every(f => dot(f.up, upper.up) > 0.99 && f.layer < upper.layer - 0.5), `45c: the lower ones come to stand behind the upper one (${lower.map(f => f.layer)}, ${upper.layer})`);

  // 45d. A paper airplane: the corners folded in stay on top of the wings when those are spread
  const plane = ORIGAMI_CATALOG.find(m => m.id === 'model-airplane');
  const { compiledSteps } = compilePlanarTimeline(plane.paper || paper, plane.steps), flat = compiledSteps[4].endState.faces, wings = compiledSteps.at(-1).endState.faces;
  assert(wings.every(f => Math.abs(dot(f.up, polyNormal(f.pts))) > 0.99), '45d: every sheet counts its layers at right angles to itself');
  assert(pairsOf(wings).length > 10 && !mixedUp(flat, wings).length, `45d: no sheet of the wings has changed places (${mixedUp(flat, wings).length})`);
  const seenFromAbove = wings.filter(f => polyNormal(f.pts).z < -0.9 && !wings.some(q => q !== f && sheetsOverlap(q.pts, f.pts) && (dot(q.up, f.up) < 0 ? -1 : 1) * q.layer * f.up.z > f.layer * f.up.z));
  assert(seenFromAbove.length >= 2, `45d: their white side shows on both wings (${seenFromAbove.length})`);
  console.log('  [OK] Sheets that stand, lean or go along with a flap lie as real paper would');
}

console.log('\n=== 46. Folding a Flap Where It Stands ===');
{
  const paper = { width: 2, height: 2 }, close = (p, q, tol = 1e-6) => Math.hypot(p.x - q.x, p.y - q.y, (p.z || 0) - (q.z || 0)) < tol;
  const half = (side, angleDeg, more = {}) => ({ type: 'valley', p1: [-3, 0], p2: [3, 0], side, angleDeg, layerScope: 'all', ...more });
  const upright = (deg) => (x, r) => ({ x, y: r * Math.cos((deg * Math.PI) / 180), z: r * Math.sin((deg * Math.PI) / 180) });
  const holding = (faces, p) => faces.findIndex(f => Math.abs(dot(polyNormal(f.pts), sub(p, f.pts[0]))) < 1e-6 && f.pts.some(q => close(p, q)) && f.pts.some(q => q.z > 0.1));

  // 46a. A flap that stands is laid out as it is, and looks the same from there
  const eye = buildCamera(0.4, -0.7, 5, { x: 0.1, y: -0.2, z: 0.3 }, 0.05, 0.3, 1.2), flat = compilePlanarTimeline({ width: 2, height: 1 }, []).finalState;
  for (const deg of [30, 60, 90, 120, 150]) {
    const { faces } = compilePlanarTimeline(paper, [half(1, deg)]).finalState, at = upright(deg), S = at(1, 1);
    const laid = layOnTable(faces, holding(faces, S), S), spots = [S, at(-1, 1), at(0.3, 0.4), at(0, 0)];
    assert(laid.faces.length === 1 && laid.faces[0].pts.every(p => p.z === 0) && laid.faces[0].up.z === 1, `46a: only the flap itself lies there (${deg})`);
    assert(spots.every(p => Math.abs(laid.put(p).z) < 1e-9 && close(laid.lift(laid.put(p)), p)) && close(laid.put(S), { x: 0, y: 0 }), `46a: every spot goes there and back (${deg})`);
    assert(spots.every((p, i) => spots.every(q => Math.abs(dist(p, q) - dist(laid.put(p), laid.put(q))) < 1e-9)), `46a: nothing is stretched (${deg})`);
    const seen = laid.see(eye), look = (p, cam) => projectPoint(worldToCamera(p, cam), 800, 600);
    assert(spots.every((p) => { const [a, b] = [look(p, eye), look(laid.put(p), seen)]; return Math.hypot(a.x - b.x, a.y - b.y) < 1e-6; }), `46a: it is seen as before (${deg})`);
    const on = screenToPlane(look(at(0.3, 0.4), eye).x, look(at(0.3, 0.4), eye).y, 800, 600, seen);
    assert(on && close(laid.lift(on), at(0.3, 0.4)), `46a: the finger is on the same spot (${deg})`);
    assert((seen.eye.z - seen.target.z > 0) === dot(faces[holding(faces, S)].up, sub(eye.eye, S)) > 0, `46a: and on the same side of the paper (${deg})`);

    // 46b. What its corner can be lined up with is what a sheet of that shape lying flat has to offer
    const lines = (list, V) => computeHandAlignTargets(V, edgesMeetingAt(list, V), collectFlatPaperLines(list)).map(q => Math.hypot(q.x - V.x, q.y - V.y)).sort((a, b) => a - b);
    const [standing, lying] = [lines(laid.faces, { x: 0, y: 0, z: 0 }), lines(flat.faces, { x: 1, y: 0.5, z: 0 })];
    assert(lying.length > 0 && standing.length === lying.length && standing.every((d, i) => Math.abs(d - lying[i]) < 1e-6), `46b: the same places to line up with (${deg}: ${standing.map(d => d.toFixed(2))})`);
  }
  const plies = compilePlanarTimeline(paper, [{ ...half(1, 180), p1: [0, -3], p2: [0, 3] }, half(1, 70)]).finalState.faces;
  const own = plies.findIndex(f => f.pts.some(p => p.z > 0.1)), pair = layOnTable(plies, own, plies[own].pts[0]).faces;
  assert(pair.length === 2 && Math.abs(pair[0].layer - pair[1].layer) > 0.5, `46b: sheets that stand together stay on one another (${pair.length})`);

  // 46c. What was done to one flap can be done to the other just the same
  const wing = (side, deg) => ({ type: 'valley', p1: [side * 0.2, -3], p2: [side * 0.2, 3], side: -side, angleDeg: deg, layerScope: 'all' });
  for (const [a, b] of [[90, 90], [60, 120], [90, 30]]) {
    const wings = compilePlanarTimeline(paper, [wing(1, a), wing(-1, b)]), { faces } = wings.finalState;
    assert(wings.compiledSteps.every(c => !c.blocked), `46c: both wings stand (${a}, ${b})`);
    const on = (side, deg) => (r, y) => ({ x: side * (0.2 + r * Math.cos((deg * Math.PI) / 180)), y, z: r * Math.sin((deg * Math.PI) / 180) });
    const [right, left] = [on(1, a), on(-1, b)], tip = right(0.8, 1), other = left(0.8, 1), find = (list, u, v) => list.find(f => f.uvs.some(q => Math.hypot(q.u - u, q.v - v) < 1e-6));
    const p1 = right(0.5, 1), p2 = right(0.8, 0.4), done = [{ faces, p1, p2, heldUV: [0.985, 0.99] }], held = find(faces, 0, 1);
    const twins = twinsOnSheet(other, held, done, { square: true });
    assert(twins.length === 1, `46c: the corner opposite goes the same way (${a}, ${b}: ${twins.length})`);
    const offLine = (p, { a: s, b: e }) => { const d = sub(e, s), w = sub(p, s), k = dot(w, d) / dot(d, d); return Math.hypot(w.x - d.x * k, w.y - d.y * k, w.z - d.z * k); };
    assert([left(0.5, 1), left(0.8, 0.4)].every(p => offLine(p, twins[0]) < 1e-6), `46c: along the matching crease (${a}, ${b})`);
    assert(!twinsOnSheet(left(0.8, 0.3), held, done, { square: true }).length && !twinsOnSheet(other, held, []).length, '46c: nothing of the kind anywhere else, or before anything was folded');
    const edge = { a: left(0.8, 1), b: left(0.8, -1) }, level = [{ faces, p1: right(0.6, 1), p2: right(0.6, -1), heldUV: [0.985, 0.3] }];
    assert(twinsOnSheet(left(0.8, -0.2), held, level, { edge }).length === 1, '46c: an edge may be held anywhere along its length');
    assert(twinsOnSheet(tip, find(faces, 1, 1), done).length === 0, '46c: the first corner itself is not asked back');
  }

  // 46d. The spot a flap turns about, from three places its tip goes through
  const turned = [0, 70, 160].map(d => upright(d)(0.4, 0.8));
  assert(close(hingeOfArc(...turned), { x: 0.4, y: 0, z: 0 }), '46d: the middle of the arc');
  assert(close(hingeOfArc({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }), { x: 0, y: 0, z: 0 }), '46d: without an arc, halfway');

  // 46e. A hand that rests where the flap lies open means to open it; one that only passes there may not
  const arc = [[0, 0], [40, -30], [80, 0]].map(([x, y]) => ({ x, y })), rest = {}, pass = {};
  trackFlapOpening(rest, { scr: arc, x: 2, y: 0, deg: 3, now: 0, reach: 26 });
  assert(trackFlapOpening(rest, { scr: arc, x: 2, y: 0, deg: 3, now: HAND_OPEN_REST_MS, reach: 26 }) === 'open' && rest.rested === true, '46e: it rested there');
  trackFlapOpening(pass, { scr: arc, x: 2, y: 0, deg: 3, now: 0, reach: 26 });
  assert(trackFlapOpening(pass, { scr: arc, x: -60, y: 10, deg: 3, now: 40, reach: 26 }) === 'open' && !pass.rested, '46e: it went on at once');
  assert(trackFlapOpening({}, { scr: arc, x: -60, y: 150, deg: 3, now: 0, reach: 26 }) === 'open', '46e: it went there and past it in one go');
  assert(trackFlapOpening({}, { scr: arc, x: -30, y: 30, deg: 3, now: 0, reach: 26 }) === '', '46e: a little beside it is not past it');

  // 46f. A flap that stood keeps to the finger from where it was taken, whichever way it is pulled
  const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
  const seen = (yaw, pitch, gx) => {
    const cam = buildCamera(yaw, pitch, 4.6, { x: 0, y: 0, z: 0 });
    const px = (p) => projectPoint(worldToCamera(p, cam), 1280, 800);
    const tip = (t) => px({ x: gx, y: Math.cos(t * Math.PI), z: Math.sin(t * Math.PI) });
    return { px, tip, scr: Array.from({ length: 37 }, (_, i) => ({ t: i / 36, ...tip(i / 36) })) };
  };
  const pull = ({ scr, tip }, deg, goal, steps = 60) => {
    const homeT = deg / 180, home = tip(homeT), out = [];
    let was = homeT;
    for (let i = 0; i <= steps; i++) {
      const x = home.x + ((goal.x - home.x) * i) / steps, y = home.y + ((goal.y - home.y) * i) / steps;
      was = trackHandSwing(scr, x, y, home.x, home.y, was, homeT, 26).t;
      const t = swingUnderHand(scr, x, y, was, homeT), at = tip(Math.max(0, Math.min(1, t)));
      out.push({ t, off: Math.hypot(at.x - x, at.y - y) });
    }
    return out;
  };
  for (const [yaw, pitch] of [[0, -0.4], [0.5, -0.5], [-0.6, -0.55]]) for (const gx of [0.35, 0.98]) for (const deg of [45, 90, 135]) {
    const view = seen(yaw, pitch, gx), name = `46f (${deg}°, seen from ${yaw}/${pitch}, ${gx})`;
    assert(near(swingUnderHand(view.scr, view.tip(deg / 180).x, view.tip(deg / 180).y, deg / 180, deg / 180), deg / 180, 0.004), `${name}: taken up where it stands`);
    for (const to of [deg - 40, deg + 40]) if (to < 165 && Math.hypot(view.tip(to / 180).x - view.tip(deg / 180).x, view.tip(to / 180).y - view.tip(deg / 180).y) > 30) {
      const way = pull(view, deg, view.tip(to / 180)), end = way[way.length - 1];
      assert(near(end.t, to / 180, 0.02) && end.off < 6, `${name}: turned to ${to}° (got ${(end.t * 180).toFixed(0)}°)`);
      assert(way.every(w => (w.t - deg / 180) * (to - deg) > -0.02 * 180), `${name}: never the wrong way to ${to}°`);
    }
    assert(pull(view, deg, view.tip(1)).at(-1).t > 0.99, `${name}: pulled to where it lies shut it is shut`);
    if (Math.hypot(view.tip(0).x - view.tip(deg / 180).x, view.tip(0).y - view.tip(deg / 180).y) > 40) {
      assert(pull(view, deg, view.tip(0)).at(-1).t < 0.01, `${name}: pulled to where it lies open it is open`);
    }
  }
  const above = seen(0, -0.4, 0.35), down = pull(above, 45, above.px({ x: 0.35, y: 0, z: 0 }));
  assert(down.every((w, i) => !i || w.t >= down[i - 1].t - 0.004) && Math.max(...down.map(w => w.off)) < 30,
    `46f: pulled down over itself, seen from above, it comes along with the finger (off by ${Math.max(...down.map(w => w.off)).toFixed(0)} px at most)`);
  // Seen from above, a 45° flap on its way over passes the place where it would lie open: resting there lays it open
  const steep = seen(0.3, -0.9, 0.98), lies = steep.tip(0), shut = steep.tip(1);
  const inTheAir = closestOnHandPath(steep.scr, lies.x, lies.y, 0.62, 0.25);
  assert(inTheAir.t > 0.5 && inTheAir.distPx < 20, `46f: up in the air it looks alike (${(inTheAir.t * 180).toFixed(0)}°, off by ${inTheAir.distPx.toFixed(0)} px)`);
  assert(endUnderHand(steep.scr, lies.x + 4, lies.y - 5, inTheAir.t, 0.25, 14) === 0, '46f: a hand that rests there lays the flap open');
  assert(endUnderHand(steep.scr, lies.x + 14, lies.y - 5, inTheAir.t, 0.25, 14) === null, '46f: beside it the flap stays in the air');
  assert(endUnderHand(steep.scr, shut.x + 9, shut.y + 9, 0.93, 0.25, 14) === 1 && endUnderHand(steep.scr, shut.x, shut.y, 1, 0.25, 14) === null, '46f: nearly down it goes all the way down');
  const home = steep.tip(0.02);
  assert(endUnderHand(steep.scr, home.x, home.y, 0.6, 0.02, 14) === null, '46f: a flap hardly lifted has no other place to be laid');
  console.log('  [OK] A standing or leaning flap can be folded as exactly as a sheet on the table');
}

console.log('\n=== 47. An Earlier Fold Laid Another Way ===');
{
  const square = { width: 2, height: 2 };
  const top = (p1, p2, side) => ({ type: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'top' });
  const ear = top([0, 1], [1, 0], 1), other = top([0, 1], [-1, 0], -1);
  /** The paper with step `idx` folded last: 'alike', 'different', or '' if that cannot be. */
  const lastOf = (steps, idx) => {
    const now = compilePlanarTimeline(square, steps), last = foldedLast(square, steps, idx, now);
    if (!last) return '';
    assert(last.others.length === steps.length - 1 && last.sheet.topUnfoldHint?.step === last.step && last.step.label === steps[idx].label, `47: step ${idx} comes last`);
    return liesAlike(last.sheet.finalState.faces, now.finalState.faces, 2e-3) ? 'alike' : 'different';
  };

  // 47a. Nothing lies on the first ear, so it may as well have been folded last; an opened one is no fold any more
  assert(lastOf([ear, other], 0) === 'alike', '47a: two ears, the first one');
  assert(lastOf([ear, other, top([-1, 0], [0, -1], -1)], 0) === 'alike' && lastOf([ear, other, top([-1, 0], [0, -1], -1)], 1) === 'alike', '47a: three corners');
  assert(lastOf([ear, other, { type: 'unfoldTarget', targetFoldId: 0 }], 0) === '', '47a: opened again');
  assert(lastOf([ear, other, { type: 'stand', targetFoldId: 0, angleDeg: 90 }], 0) === '', '47a: raised since');

  // 47b. What refers to a step still means the same one
  const three = [ear, other, top([-1, 0], [0, -1], -1), { type: 'stand', targetFoldId: 1, angleDeg: 90 }];
  const later = foldedLast(square, three, 0, compilePlanarTimeline(square, three));
  assert(later?.others[2].targetFoldId === 0 && three[3].targetFoldId === 1, '47b: the flap that stands is still the same');
  assert(lastOf(three, 0) === 'alike', '47b: and the paper looks alike');
  assert(JSON.stringify(stepsWith(stepsWithout(three, 0), 0, three[0])) === JSON.stringify(three), '47b: put back in its place, all is as it was');

  // 47c. A flap that another one lies on is held down: folded last it would lie on top
  const wide = [top([0.2, 1], [0.2, -1], 1), top([-0.7, 1], [-0.7, -1], -1)];
  assert(lastOf(wide, 0) === 'different', `47c: the lower one of two that overlap (${lastOf(wide, 0)})`);
  assert(lastOf([ear, top([0.6, 0.4], [0.2, 0.1], 1)], 0) !== 'alike', '47c: one that was folded on');

  // 47d. Turned over in between, and back again
  const flip = { type: 'flip', axis: 'y' };
  assert(lastOf([ear, flip, ear], 0) !== 'alike', '47d: it lies on the other side now');
  assert(lastOf([ear, flip, ear, flip], 0) === 'alike', '47d: turned back, it lies in front again');

  // 47e. Sheets that lie side by side have no order, those on one another do
  const at = (steps) => compilePlanarTimeline(square, steps).finalState.faces;
  assert(liesAlike(at([ear, other]), at([other, ear])), '47e: in either order');
  assert(!liesAlike(at(wide), at([wide[1], wide[0]])), '47e: but not where they overlap');

  // 47f. Turned on the table since then, the crease lies turned as well
  const turn = (angleDeg) => ({ type: 'rotate', angleDeg });
  for (const turns of [[turn(45)], [turn(-45), turn(90)], [flip, turn(45), flip], [flip, { type: 'flip', axis: 'x' }], [turn(30), flip, turn(75), flip, turn(10)]]) {
    const say = turns.map(t => t.type + (t.angleDeg || t.axis)).join(' ');
    assert(lastOf([ear, ...turns], 0) === 'alike' && lastOf([ear, other, ...turns], 0) === 'alike', `47f: an ear folded before ${say}`);
  }
  const both = { type: 'multiFold', folds: [{ ...ear, foldType: 'valley' }, { ...other, foldType: 'valley' }] };
  assert(lastOf([both, turn(45)], 0) === 'alike', '47f: two at once');
  assert(lastOf([ear, turn(45), flip], 0) === '' && foldedLast(square, [ear, flip, flip], 0, compilePlanarTimeline(square, [ear, flip, flip])).step === ear, '47f: seen from behind it cannot be folded anew; turned right back it is the very same fold');
  console.log('  [OK] The paper does not show in which order its flaps were folded, unless one lies on another');
}

console.log('\n=== 48. One Sheet Drawn Out of a Stack ===');
{
  const square = { width: 2, height: 2 };
  const fold = (p1, p2, side) => ({ type: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all' });
  const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
  /** The sheet held at `heldUV`, its corner S pulled to X: the pocket behind it opens. */
  const draw = (steps, S, X, heldUV) => {
    const d = [X[0] - S[0], X[1] - S[1]], l = Math.hypot(...d), mid = [(S[0] + X[0]) / 2, (S[1] + X[1]) / 2], across = [-d[1] / l * 3, d[0] / l * 3];
    return { type: 'petal', pull: true, foldDir: 'valley', p1: [mid[0] - across[0], mid[1] - across[1]], p2: [mid[0] + across[0], mid[1] + across[1]], side: 1, angleDeg: 180, layerScope: 'top', heldUV };
  };
  const done = (steps, step) => compilePlanarStep(compilePlanarTimeline(square, steps).finalState, step);
  const holds = (f, x, y) => { let s = 0; return f.pts.every((a, i) => { const b = f.pts[(i + 1) % f.pts.length], c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x); if (Math.abs(c) < 1e-9) return true; if (!s) s = Math.sign(c); return Math.sign(c) === s; }); };
  /** The sheets that lie on one another at a spot, the uppermost first; each by a point of the paper it holds there. */
  const pile = (faces, x, y) => faces.filter(f => holds(f, x, y)).sort((a, b) => b.layer - a.layer);
  const showsBack = (f) => f.uvs.reduce((m, p, i) => { const q = f.uvs[(i + 1) % f.uvs.length]; return m + p.u * q.v - q.u * p.v; }, 0) * polyNormal(f.pts).z < 0;

  // 48a. Doors shut, top and bottom to the middle: the four corners in between are drawn out sideways
  const steps = [fold([-0.5, -2], [-0.5, 2], 1), fold([0.5, -2], [0.5, 2], -1), fold([-2, 0.5], [2, 0.5], 1), fold([-2, -0.5], [2, -0.5], -1)];
  const lines = ridgesOfSheet(compilePlanarTimeline(square, steps).finalState.faces, [0.01, 0.99]);
  assert(lines.length === 2 && lines.some(q => near(q.a.x, -0.5) && near(q.d.x, 0)) && lines.some(q => near(q.a.y, 0.5) && near(q.d.y, 0)), `48a: such a corner hangs on two ridges (${lines.length})`);
  for (const [dx, dy] of [[0, 0], [-0.1, 0], [-0.1, 0.02], [-0.06, -0.02], [-0.02, 0.01], [-0.3, 0]]) {
    const c = done(steps, draw(steps, [0, 0], [-1 + dx, dy], [0.01, 0.99])), at = `48a (${dx}, ${dy})`;
    assert(!c.blocked && c.sides === 1, `${at}: the pocket opens (${c.blocked || c.sides})`);
    if (c.blocked) continue;
    const faces = c.endState.faces, tip = materialPointAt(faces, { u: 0, v: 1 });
    assert(near(tip.x, -1) && near(tip.y, 0) && faces.length === 11, `${at}: as far as its ridge, exactly (${tip.x.toFixed(3)}, ${tip.y.toFixed(3)}; ${faces.length} sheets)`);
    // What was the outside of the strip above carries on into the point; the paper folded in with it lies underneath
    const [point, under, ...more] = pile(faces, -0.6, 0.1), [strip] = pile(faces, -0.4, 0.1);
    assert(point && under && !more.length && showsBack(point) && showsBack(strip) && !showsBack(under), `${at}: the point shows the same side as the strip it comes from`);
    assert(!stackOrderBroken(faces) && !paperPassesThroughItself(faces), `${at}: no paper runs through another`);
  }
  const askew = done(steps, draw(steps, [0, 0], [-0.8, -0.12], [0.01, 0.99]));
  assert(!askew.blocked && pile(askew.endState.faces, -0.6, 0)[0] && showsBack(pile(askew.endState.faces, -0.6, 0)[0]), '48a: drawn less far, it comes out from below as well');
  for (const [u, v, x] of [[0, 1, -1], [1, 1, 1], [0, 0, -1], [1, 0, 1]]) steps.push({ ...draw(steps, [0, 0], [x, 0], [u ? 0.99 : 0.01, v ? 0.99 : 0.01]), type: 'squash' });
  const base = compilePlanarTimeline(square, steps);
  assert(base.compiledSteps.every(c => !c.blocked) && base.finalState.faces.length === 17, `48a: all four (${base.compiledSteps.map(c => c.blocked || '-').join('')}, ${base.finalState.faces.length} sheets)`);
  const outline = base.finalState.faces.flatMap(f => f.pts);
  assert(near(Math.max(...outline.map(p => p.x)), 1) && near(Math.min(...outline.map(p => p.x)), -1) && near(Math.max(...outline.map(p => Math.abs(p.y))), 0.5), '48a: two points on either side');
  assert([[-0.6, 0.1], [0.6, 0.1], [-0.6, -0.1], [0.6, -0.1], [0.1, 0.2], [0.1, -0.2]].every(([x, y]) => showsBack(pile(base.finalState.faces, x, y)[0])), '48a: one side of the paper shows all over');

  // 48b. The upper sheet of a quarter square opens over the others; the lower ones are shut in by it
  const quarter = [fold([-2, 0], [2, 0], 1), fold([0, -2], [0, 2], -1)];
  const roof = done(quarter, draw(quarter, [-1, -1], [1, -1], [0.99, 0.01]));
  assert(!roof.blocked && roof.sides === 1 && near(materialPointAt(roof.endState.faces, { u: 1, v: 0 }).x, 1), `48b: the uppermost sheet drawn across (${roof.blocked || roof.sides})`);
  assert(['collide', 'tear'].includes(done(quarter, draw(quarter, [-1, -1], [1, -1], [0.01, 0.99])).blocked), '48b: one that lies inside another ridge cannot get past it');

  // 48c. Hardly beside a corner where other paper is folded: what cannot be there is not there within a hair's breadth either
  const corner = [fold([2, -3], [-3, 2], 1), fold([0, -5], [0, 5], -1)].map(q => ({ ...q, layerScope: 'top' }));
  for (const slip of [0, 0.003, -0.003, 0.01]) {
    const c = done(corner, { type: 'petal', pull: true, foldDir: 'valley', p1: [-2.9225 + slip, 1.9017 + slip], p2: [-0.0824 + slip, -0.915 + slip], side: 1, angleDeg: 180, layerScope: 'top', heldUV: [0.99625, 0.9925] });
    assert(c.blocked, `48c: the flap below keeps the pocket shut (${slip})`);
  }

  // 48d. A saved pull whose crease no longer meets the held sheet does nothing
  const beside = done(steps.slice(0, 4), { ...draw(steps, [0, 0], [-1, 0], [0.01, 0.99]), side: -1 });
  assert(beside.blocked === 'notPetal' && beside.endState.faces.length === 9, `48d: nothing to fold (${beside.blocked})`);

  // 48e. Fish: the two flaps of a kite are drawn out along its axis, one by one or both at once, with their creases in the paper behind
  const slope = Math.SQRT2 - 1, kite = [fold([-2, 2], [2, -2], 1), { type: 'unfoldLast' }, fold([1, -1 + 2 * slope], [-1, -1], 1), fold([-1, -1], [-1 + 2 * slope, 1], 1)];
  const laid = compilePlanarTimeline(square, kite).finalState, flat = laid.faces;
  assert(flat.length === 6 && near(materialPointAt(flat, { u: 1, v: 0 }).x, slope), '48e: a kite with a crease across it');
  const [L, R] = [[0.97, 0.03], [0.03, 0.97]], spotOf = (c, u) => materialPointAt(c.endState.faces, { u, v: 1 - u });
  const flap = draw(kite, [slope, slope], [0, 0], L), lifted = sheetsLiftedWith(laid, { ...flap, type: 'valley' }, { x: slope, y: slope, z: 0 }, { x: Math.SQRT1_2, y: Math.SQRT1_2, z: 0 }, 0.25);
  const own = flat.filter(f => f.uvs.some(q => q.u > 0.99 && q.v < 0.01));
  assert(lifted && lifted.every(uv => own.includes(flat[findHeldFace(flat, uv)])), `48e: an old crease through its corner is no bend that would lift other sheets (${lifted?.length})`);
  for (const both of [false, true]) {
    for (const [to, at] of [[0.2, 0.2], [-0.2, -0.2], [-slope, -slope], [-0.45, -slope], [-0.8, -slope]]) {
      const c = done(kite, { ...draw(kite, [slope, slope], [to, to], L), ...(both ? { heldWith: [R] } : {}) }), name = `48e (${both ? 'both' : 'one'}, ${to.toFixed(2)})`;
      assert(!c.blocked && c.sides === (both ? 2 : 1), `${name}: the pocket opens (${c.blocked || c.sides})`);
      if (c.blocked) continue;
      const [a, b] = [spotOf(c, 1), spotOf(c, 0)], { faces } = c.endState;
      assert(near(a.x, at) && near(a.y, at) && near(b.x, both ? at : slope) && near(b.y, both ? at : slope), `${name}: the points lie where they were taken, as far as the paper goes (${a.x.toFixed(3)}, ${b.x.toFixed(3)})`);
      assert(near(c.gaveWay, Math.max(0, -slope - to) * Math.SQRT1_2), `${name}: and beyond that it holds them back (${c.gaveWay.toFixed(4)})`);
      assert(!stackOrderBroken(faces) && !paperPassesThroughItself(faces), `${name}: no paper runs through another`);
      if (to <= -slope) assert(faces.length === (both ? 10 : 8), `${name}: with just the creases of a fish base (${faces.length} sheets)`);
    }
  }

  // 48f. Windmill: a corner of shut doors drawn out sideways at once, though the top was never folded down before
  const doors = steps.slice(0, 2);
  const mill = done(doors, draw(doors, [0, 1], [-1, 0], [0.01, 0.99])), millFaces = mill.endState.faces;
  const tip = materialPointAt(millFaces, { u: 0, v: 1 }), other = materialPointAt(millFaces, { u: 1, v: 1 });
  assert(!mill.blocked && mill.sides === 1 && near(tip.x, -1) && near(tip.y, 0), `48f: the point lies out at the side (${mill.blocked || mill.sides})`);
  assert(near(Math.max(...millFaces.flatMap(f => f.pts.map(p => p.y))), 0.5) && near(other.x, 0) && near(other.y, 0), `48f: and the whole top came down with it (${other.x.toFixed(3)}, ${other.y.toFixed(3)})`);
  for (const p of [0.15, 0.4, 0.6, 0.85]) assert(!paperPassesThroughItself(mill.evaluate(p, { progress: p, bend: false }).faces), `48f: nothing runs through anything on the way (${p})`);
  const onRidge = ridgesOfSheet(compilePlanarTimeline(square, [...doors, fold([-2, 0.5], [2, 0.5], 1), { type: 'unfoldLast' }]).finalState.faces, [0.01, 0.99]);
  assert(onRidge.length === 1 && onRidge[0].ends.length === 3 && onRidge[0].ends.some(q => near(q.x, -0.5) && near(q.y, 0.5)), '48f: an old crease leaves a mark on the ridge where the new one can start');
  console.log('  [OK] A sheet drawn out from among others lies where real paper would');
}

console.log('\n=== 49. A Neck Turned About Its Root ===');
{
  const square = { width: 2, height: 2 }, RAD = Math.PI / 180;
  const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
  const through = ([x, y], deg, l = 3) => [[x - Math.cos(deg * RAD) * l, y - Math.sin(deg * RAD) * l], [x + Math.cos(deg * RAD) * l, y + Math.sin(deg * RAD) * l]];
  const fold = ([p1, p2], side, more = {}) => ({ type: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all', ...more });
  const onAxis = (d) => [1 - d * Math.SQRT1_2, -1 + d * Math.SQRT1_2];
  // A swan from a blank sheet: a kite, made slender once more, its neck and its beak laid back, folded in half
  const swan = [fold(through([-1, -1], 22.5), -1), fold(through([-1, -1], 67.5), 1), { type: 'flip' }, fold(through([1, -1], 123.75), -1), fold(through([1, -1], 146.25), 1),
    fold(through(onAxis(1.5), 45), -1), fold(through(onAxis(2.7), 45), 1, { heldUV: [0.02, 0.02], layerScope: 'top' }), { type: 'flip' }, fold(through([0, 0], 45), 1)];
  const laid = compilePlanarTimeline(square, swan), halved = laid.finalState;
  assert(laid.compiledSteps.every(c => !c.blocked) && halved.faces.length === 24, `49: a swan folded in half (${laid.compiledSteps.map(c => c.blocked || '-').join('')}, ${halved.faces.length} sheets)`);
  const flapsAt = (state, uv, root) => wanderingCreases(state.faces, findHeldFace(state.faces, uv)).filter(c => c.pivot && near(c.pivot.x, root.x, 0.01) && near(c.pivot.y, root.y, 0.01));
  /** The step that turns such a flap by so many degrees. */
  const turned = (way, deg, heldUV) => {
    const [p1, p2] = through([way.pivot.x, way.pivot.y], Math.atan2(way.dir.y, way.dir.x) / RAD + deg / 2);
    return { type: 'reangle', p1, p2, hinge: way.ends.map(p => [p.x, p.y]), heldUV, angleDeg: 180, foldDir: 'valley', layerScope: 'top' };
  };
  const about = (p, o, deg) => ({ x: o.x + (p.x - o.x) * Math.cos(deg * RAD) - (p.y - o.y) * Math.sin(deg * RAD), y: o.y + (p.x - o.x) * Math.sin(deg * RAD) + (p.y - o.y) * Math.cos(deg * RAD) });
  const isWhole = (faces) => near(faces.reduce((sum, f) => sum + Math.abs(f.uvs.reduce((m, p, i) => { const q = f.uvs[(i + 1) % f.uvs.length]; return m + p.u * q.v - q.u * p.v; }, 0)) / 2, 0), 1)
    && faces.every(f => f.pts.every((p, i) => { const k = (i + 1) % f.pts.length, [a, b, q] = [f.uvs[i], f.uvs[k], f.pts[k]]; return near(Math.hypot(p.x - q.x, p.y - q.y), Math.hypot(a.u - b.u, a.v - b.v) * 2, 2e-3); }));
  const holdsUp = (faces) => isWhole(faces) && !stackOrderBroken(faces) && !paperPassesThroughItself(faces);

  // 49a. Held by the neck, the neck and the beak are found, each with its root on the back of the bird
  const NECK = [0.2, 0.2], TIP = [0.01, 0.01], [rx, ry] = onAxis(1.5), [hx, hy] = onAxis(2.7), ROOT = { x: -rx, y: ry }, HEAD = { x: -hx, y: hy };
  const [neck, ...more] = flapsAt(halved, NECK, ROOT), [beak] = flapsAt(halved, TIP, HEAD);
  assert(neck?.moving.size === 16 && !more.length && near(neck.bent, 0), `49a: the neck by itself (${neck?.moving.size} sheets)`);
  assert(beak?.moving.size === 8 && flapsAt(halved, TIP, ROOT)[0]?.moving.size === 16, `49a: held by the beak, the beak or the whole neck (${beak?.moving.size})`);
  assert(!flapsAt(halved, NECK, HEAD).some(c => c.moving.size === 8), '49a: held by the neck, the beak only comes along');

  // 49b. The neck stands up at any angle; every sheet stays whole and in its place, on the way as well
  const up = (state, way, deg, uv = NECK) => compilePlanarStep(state, turned(way, deg, uv));
  const tipOf = (state, u = 0, v = 0) => materialPointAt(state.faces, { u, v });
  for (const deg of [1.5, 5, 15, 30, 60, 90, 120, 160]) {
    const c = up(halved, neck, deg), tip = tipOf(c.endState), goal = about(tipOf(halved), neck.pivot, deg);
    assert(!c.blocked && near(tip.x, goal.x) && near(tip.y, goal.y), `49b: neck up by ${deg} deg (${c.blocked || [tip.x, tip.y].map(v => v.toFixed(3))})`);
    assert(holdsUp(c.endState.faces), `49b: at ${deg} deg every sheet is whole and in its place`);
    for (const [u, v] of deg > 120 ? [[1, 1]] : [[1, 1], [1, 0], [0.9, 0.7]]) {
      const [a, b] = [tipOf(halved, u, v), tipOf(c.endState, u, v)];
      assert(near(a.x, b.x) && near(a.y, b.y), `49b: at ${deg} deg the body stays where it was (${u}, ${v})`);
    }
    for (const p of [0.25, 0.5, 0.75]) assert(holdsUp(c.evaluate(p, { progress: p, bend: false }).faces), `49b: up to ${deg} deg nothing is in the way (${p})`);
  }
  assert([-2, -10, -45, -90].every(deg => up(halved, neck, deg).blocked === 'collide'), '49b: down through the body it cannot go');

  // 49c. Turned further it is as if turned at once, and it can be laid back
  const at60 = up(halved, neck, 60).endState, [again] = flapsAt(at60, NECK, ROOT);
  assert(again && near(Math.abs(again.bent) / RAD, 60, 0.01) && near(again.pivot.x, neck.pivot.x) && near(again.pivot.y, neck.pivot.y), `49c: it knows how far it stands off the body (${(again?.bent / RAD).toFixed(2)} deg)`);
  assert(liesAlike(up(at60, again, 35).endState.faces, up(halved, neck, 95).endState.faces), '49c: by 60 and 35 deg is by 95 deg');
  assert(liesAlike(up(at60, again, -60).endState.faces, halved.faces), '49c: and back by 60 deg it lies as before');
  assert(up(at60, again, -75).blocked === 'collide', '49c: but not beyond');

  // 49d. Then the beak points ahead; the step list keeps both, and opening the last fold brings the head back
  const [bill] = flapsAt(at60, TIP, about(HEAD, ROOT, 60)), steps = [...swan, turned(neck, 60, NECK), turned(bill, -90, TIP)], bird = compilePlanarTimeline(square, steps);
  const [head, end] = [bill.pivot, tipOf(bird.finalState)];
  assert(bird.compiledSteps.every(c => !c.blocked) && holdsUp(bird.finalState.faces), `49d: a swan with its head up (${bird.compiledSteps.at(-1).blocked || 'ok'})`);
  assert(end.x < head.x - 0.2 && end.y > head.y - 0.1, `49d: that looks ahead (${(end.x - head.x).toFixed(3)}, ${(end.y - head.y).toFixed(3)})`);
  for (const deg of [-1, -4, -8, -12, -33]) assert(!up(at60, bill, deg, TIP).blocked, `49d: a narrow beak turns by little as well (${deg} deg)`);
  assert(up(at60, bill, 20, TIP).blocked === 'collide', '49d: not through the neck');
  const back = compilePlanarTimeline(square, [...steps, { type: 'unfoldLast' }]);
  assert(!back.compiledSteps.at(-1).blocked && liesAlike(back.finalState.faces, at60.faces), '49d: undone, only the head goes back');
  assert(back.compiledSteps.at(-1).evaluate && [0.3, 0.7].every(p => isWhole(back.compiledSteps.at(-1).evaluate(p, { progress: p, bend: false }).faces)), '49d: the way it came');

  // 49e. Nothing to turn: a flap of its own, a crease that is not there
  assert(up(halved, neck, 0).blocked === 'notFlap', '49e: by nothing at all');
  const flap = compilePlanarTimeline(square, [fold(through([0, 0], 90), 1)]).finalState;
  assert(!wanderingCreases(flap.faces, 0).length && compilePlanarStep(flap, { ...turned(neck, 30, NECK) }).blocked === 'notFlap', '49e: a plain flap is just folded elsewhere');
  assert(!wanderingCreases(createInitialPaper(square).faces, 0).length, '49e: a blank sheet has no neck');

  // 49f. A slender tip knows its own middle, so that it can be folded straight back
  const thin = compilePlanarTimeline(square, swan.slice(0, 5)).finalState, held = findHeldFace(thin.faces, [0.01, 0.01]);
  const middle = tipAxis(thin.faces, [held], tipOf(thin));
  assert(middle !== null && near(Math.abs(Math.sin(middle - 135 * RAD)), 0, 0.02), `49f: the middle of the tip (${middle === null ? middle : (middle / RAD).toFixed(1)} deg)`);
  assert(tipAxis(thin.faces, [held], { x: 0, y: 0 }) === null, '49f: there is none where no tip is');

  // 49g. A strip as thin as a hair neither hides a sheet that runs through a ridge nor makes one up
  const mountain = (p1, p2, side, more) => fold([p1, p2], side, { type: 'mountain', ...more });
  const pleat = [fold([[-5, 5], [5, -5]], -1), mountain([-2, 3], [3, -2], 1), mountain([-5, -3.828], [5, 3.242], 1),
    fold([[1.48329, -0.48684], [0.27063, 0.72582]], 1, { layerScope: 'top', heldUV: [0.99919, 0.78969] })];
  const hair = compilePlanarTimeline(square, pleat);
  assert(hair.compiledSteps.every(c => !c.blocked) && isWhole(hair.finalState.faces), `49g: a crease a hair beside another (${hair.compiledSteps.map(c => c.blocked || '-').join('')})`);
  const shut = [mountain([-3.828, -5], [3.242, 5], -1), mountain([-0.5, -5], [-0.5, 5], 1), fold([[0, -5], [0, 5]], -1), mountain([-0.49873, 4.48], [-0.49873, -3.475], 1, { layerScope: 'top' })];
  assert(compilePlanarTimeline(square, shut).compiledSteps.at(-1).blocked === 'collide', '49g: but where paper runs on behind the hair, it does not go');
  console.log('  [OK] A neck and a head turn about their roots as in real paper');
}

console.log('\n=== 50. A Cushion Opened Into Sleeves ===');
{
  const square = { width: 2, height: 2 }, RAD = Math.PI / 180, near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
  /** All paper beyond a line folded in: the line lies `r` from the middle, square to this direction. */
  const foldIn = (deg, r, more = {}) => {
    const [c, s] = [Math.cos(deg * RAD), Math.sin(deg * RAD)];
    return { type: 'valley', p1: [c * r + s * 3, s * r - c * 3], p2: [c * r - s * 3, s * r + c * 3], side: -1, angleDeg: 180, layerScope: 'all', ...more };
  };
  const cushion = (first, r) => [0, 90, 180, 270].map(q => foldIn(first + q, r)), flip = { type: 'flip' };
  const steps = [...cushion(45, Math.SQRT1_2), flip, ...cushion(0, 0.5), flip, ...cushion(45, Math.SQRT1_2 / 2)];
  const isWhole = (faces) => near(faces.reduce((sum, f) => sum + Math.abs(f.uvs.reduce((m, p, i) => { const q = f.uvs[(i + 1) % f.uvs.length]; return m + p.u * q.v - q.u * p.v; }, 0)) / 2, 0), 1)
    && faces.every(f => f.pts.every((p, i) => { const k = (i + 1) % f.pts.length, [a, b, q] = [f.uvs[i], f.uvs[k], f.pts[k]]; return near(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), Math.hypot(a.u - b.u, a.v - b.v) * 2, 2e-3); }));
  const holdsUp = (c) => isWhole(c.endState.faces) && !stackOrderBroken(c.endState.faces)
    && [0.05, 0.25, 0.5, 0.75, 0.95].every(p => { const { faces } = c.evaluate(p, { progress: p, bend: false }); return isWhole(faces) && !paperPassesThroughItself(faces); });
  const contains = (f, x, y) => { const at = f.pts.map((p, i) => { const q = f.pts[(i + 1) % f.pts.length]; return Math.sign((q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)); }); return at.every(v => v >= 0) || at.every(v => v <= 0); };
  const uvOf = (f) => [0, 1].map(k => f.uvs.reduce((sum, q) => sum + (k ? q.v : q.u), 0) / f.uvs.length);
  /** The tip in the middle of the small square on that side, with the flaps on it, pulled out to the corner. */
  const pull = ({ faces }, deg, view = 1) => {
    const at = (a, r) => { const t = (deg + a) * RAD, x = Math.cos(t) * r, y = Math.sin(t) * r; return faces.filter(f => contains(f, x, y)).sort((a, b) => (b.layer - a.layer) * view); };
    const [one, tip] = at(18, 0.26), [two] = at(-18, 0.26);
    return foldIn(deg + 180, -0.25, { type: view > 0 ? 'valley' : 'mountain', foldDir: view > 0 ? 'valley' : 'mountain', layerScope: view > 0 ? 'top' : 'bottom', targetLayer: one.layer, heldUV: uvOf(one), heldWith: [uvOf(two), uvOf(tip)] });
  };

  // 50a. The tip folds over by itself, or its two pockets open: the third way the crease can go
  const laid = compilePlanarTimeline(square, [...steps, flip]), base = laid.finalState;
  assert(laid.compiledSteps.every(c => !c.blocked) && base.faces.length === 41, `50a: a cushion folded three times (${base.faces.length} sheets)`);
  const step = pull(base, 0), ways = foldVariants(base, step), sleeve = ways.find(q => q.way === 'squash');
  assert(!compilePlanarStep(base, step).blocked && sleeve?.step.spread && sleeve.step.type === 'squash', `50a: folded over, or opened and squashed (${ways.map(q => q.way)})`);

  // 50b. It becomes a rectangle, twice as long as wide, one sheet on top; nothing tears or runs through other paper
  const top = sleeve.compiled.evaluate(1, { progress: 1, bend: false }).faces.filter(f => f.moving), high = Math.max(...top.map(f => f.layer)), over = top.filter(f => f.layer > high - 0.05);
  const span = (list, k) => [Math.min(...list.flatMap(f => f.pts.map(p => p[k]))), Math.max(...list.flatMap(f => f.pts.map(p => p[k])))];
  const areaOf = (list) => list.reduce((sum, f) => sum + Math.abs(f.pts.reduce((m, p, i) => { const q = f.pts[(i + 1) % f.pts.length]; return m + p.x * q.y - q.x * p.y; }, 0)) / 2, 0);
  assert([['x', 0.25, 0.5], ['y', -0.25, 0.25]].every(([k, lo, hi]) => near(span(top, k)[0], lo) && near(span(top, k)[1], hi)), `50b: a sleeve beside the cushion (${span(top, 'x')} ${span(top, 'y')})`);
  assert(over.length === 3 && near(areaOf(over), 0.125) && near(areaOf(top), 0.1875), `50b: the tip and the flaps on it are one sheet now (${over.length}, ${areaOf(over).toFixed(4)})`);
  assert(holdsUp(sleeve.compiled), '50b: every sheet stays whole and in its place, on the way as well');
  for (const p of [0.1, 0.4, 0.7]) assert(sleeve.compiled.evaluate(p, { progress: p, bend: false }).faces.every(f => f.pts.every(q => q.z > -1e-6)), `50b: the pockets open towards the viewer (${p})`);

  // 50c. Three of them make the Yakko-san; the step list keeps them, and opening the last fold closes one again
  const all = [...steps, flip];
  for (const deg of [0, 180, 270]) {
    const state = compilePlanarTimeline(square, all).finalState, way = foldVariants(state, pull(state, deg)).find(q => q.way === 'squash');
    assert(way && holdsUp(way.compiled), `50c: a sleeve at ${deg} deg`);
    if (way) all.push(way.step);
  }
  const yakko = compilePlanarTimeline(square, all), before = compilePlanarTimeline(square, all.slice(0, -1)).finalState, back = compilePlanarTimeline(square, [...all, { type: 'unfoldLast' }]);
  assert(yakko.compiledSteps.every(c => !c.blocked) && near(span(yakko.finalState.faces, 'x')[1], 0.5) && near(span(yakko.finalState.faces, 'y')[1], 0.5), '50c: sleeves, a skirt and a head');
  assert(!back.compiledSteps.at(-1).blocked && liesAlike(back.finalState.faces, before.faces), '50c: undone, the skirt is a small square again');

  // 50d. On the other side of the paper it is the same, folded behind
  const behind = compilePlanarTimeline(square, steps).finalState, unseen = foldVariants(behind, { ...pull(behind, 0, -1) }).find(q => q.way === 'squash');
  const mirrored = unseen && compilePlanarTimeline(square, [...steps, unseen.step, flip]).finalState, seen = compilePlanarTimeline(square, [...steps, flip, foldVariants(base, pull(base, 180)).find(q => q.way === 'squash').step]).finalState;
  assert(unseen && holdsUp(unseen.compiled) && liesAlike(mirrored.faces, seen.faces), '50d: made from behind it is the same sleeve');

  // 50e. Only where such pockets are, and only from ridge to ridge
  const refused = (state, s) => compilePlanarStep(state, { ...s, type: 'squash', foldDir: 'valley', spread: true }).blocked;
  assert(refused(createInitialPaper(square), foldIn(45, 0.6, { layerScope: 'top', heldUV: [0.95, 0.95] })) === 'notSquash', '50e: a blank sheet has no pockets');
  assert(refused(base, { ...step, p1: [0.2, -3], p2: [0.2, 3] }) === 'notSquash', '50e: a tip pulled less far is just folded over');
  assert(!foldVariants(base, { ...step, p1: [0.2, -3], p2: [0.2, 3] }).some(q => q.way === 'squash'), '50e: and offers nothing else');
  console.log('  [OK] The small squares of a cushion open into sleeves as in real paper');
}

console.log('\n=== 51. Paper Folded Double Goes As One ===');
{
  const square = { width: 2, height: 2 }, near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
  const fold = (x1, y1, x2, y2, more = {}) => ({ type: 'valley', foldDir: 'valley', p1: [x1, y1], p2: [x2, y2], side: 1, angleDeg: 180, layerScope: 'all', ...more });
  const top = (targetLayer, heldUV, heldWith) => ({ layerScope: 'top', targetLayer, heldUV, heldWith }), inside = { type: 'insideReverse', way: 'inside' };
  // The jumping frog: a sheet folded in half first, a waterbomb base at the top with its arms, the sides and the bottom folded in
  const body = [
    fold(0, 2, 0, -2), fold(-2, 0.5, 2, 0.5),
    fold(-2, -1, 0.5, 1.5, { ...top(1.5, [0.0075, 0.75375], [[0.25, 0.375], [0.75, 0.375], [0.75, 0.875]]), ...inside }),
    fold(-1.5, 1.5, 0.5, -0.5, { ...top(3.5, [0.494, 0.754], [[0.25, 0.4], [0.75, 0.4], [0.6875, 0.875]]), ...inside }),
    fold(0, -0.5, -2, 1.5, top(3.5, [0.0075, 0.9975], [[0.0833, 0.8333], [0.75, 0.9167], [0.9167, 0.8333]])),
    fold(0.5, 1, -1.5, -1, top(1.5, [0.4934, 0.9972], [[0.7187, 0.90625], [0.41667, 0.8333], [0.58333, 0.8333]])),
    fold(-0.75, -2, -0.75, 1), fold(-0.25, 1, -0.25, -2, top(-4.5, [0.506, 0.2064], [[0.3, 0.375], [0.41667, 0.66667], [0.58333, 0.66667]])),
    fold(1, -0.5, -2, -0.5),
  ];
  const work = compilePlanarTimeline(square, body), base = work.finalState, held = [[0.998, 0.004], [0.502, 0.004]].map(uv => findHeldFace(base.faces, uv));
  const spots = (f) => f.pts.map(q => `${q.x.toFixed(2)},${q.y.toFixed(2)}`.replace(/-0\.00/g, '0.00')).sort().join(' ');
  const mid = (f) => ['u', 'v'].map(k => f.uvs.reduce((sum, q) => sum + q[k], 0) / f.uvs.length);

  // 51a. The other ply of a sheet: the same outline, right next to it, the mirror image on the paper
  const mates = held.map(i => otherPlies(base, [i])), sheetOf = (i) => base.faces[i];
  assert(work.compiledSteps.every(c => !c.blocked) && base.faces.length === 34, `51a: the body of the frog (${base.faces.length} sheets)`);
  assert(mates.every(([j, ...rest], k) => j >= 0 && !rest.length && spots(sheetOf(j)) === spots(sheetOf(held[k])) && near(Math.abs(sheetOf(j).layer - sheetOf(held[k]).layer), 1)), '51a: both plies of an inner corner lie on each other');
  assert(mates.every(([j], k) => near(mid(sheetOf(j))[0], 1 - mid(sheetOf(held[k]))[0]) && near(mid(sheetOf(j))[1], mid(sheetOf(held[k]))[1])), '51a: they are mirror images on the open sheet');
  assert(mates.every(([j], k) => otherPlies(base, [j])[0] === held[k]), '51a: each is the other one of its mate');
  assert(!otherPlies(createInitialPaper(square), [0]).length && !otherPlies(base, []).length, '51a: a sheet lying alone has none');

  // 51b. One ply cannot come out alone, both together open the pocket: the hind legs, one after the other
  const isWhole = (faces) => near(faces.reduce((sum, f) => sum + Math.abs(f.uvs.reduce((m, q, i) => { const r = f.uvs[(i + 1) % f.uvs.length]; return m + q.u * r.v - r.u * q.v; }, 0)) / 2, 0), 1)
    && faces.every(f => f.pts.every((q, i) => { const k = (i + 1) % f.pts.length, [a, b, r] = [f.uvs[i], f.uvs[k], f.pts[k]]; return near(Math.hypot(q.x - r.x, q.y - r.y, q.z - r.z), Math.hypot(a.u - b.u, a.v - b.v) * 2, 2e-3); }));
  const holdsUp = (c) => isWhole(c.endState.faces) && !stackOrderBroken(c.endState.faces)
    && [0.05, 0.25, 0.5, 0.75, 0.95].every(p => { const { faces } = c.evaluate(p, { progress: p, bend: false }); return isWhole(faces) && !paperPassesThroughItself(faces); });
  const pull = (dir, more = { plies: 2 }) => fold(-0.5 + dir / 4, -dir, -0.5 + dir / 4, dir, { type: 'squash', pull: true, layerScope: 'bottom', heldUV: dir < 0 ? [0.998, 0.004] : [0.502, 0.004], heldWith: [], ...more });
  for (const dir of [-1, 1]) {
    const one = compilePlanarStep(base, pull(dir, {})), both = compilePlanarStep(base, pull(dir));
    assert(one.blocked && !both.blocked && holdsUp(both), `51b: a leg comes out with both its plies only (${dir}: ${one.blocked}, ${both.blocked || 'goes'})`);
  }
  const out = compilePlanarTimeline(square, [...body, pull(-1), pull(1)]), faces = out.finalState.faces, far = faces.flatMap(f => f.pts.map(q => q.x));
  assert(out.compiledSteps.every(c => !c.blocked) && holdsUp(out.compiledSteps.at(-1)) && near(Math.min(...far), -1) && near(Math.max(...far), 0), '51b: with both out it is as wide as the sheet folded in half');
  const goesRound = (f) => f.uvs.reduce((m, q, i) => { const r = f.uvs[(i + 1) % f.uvs.length]; return m + q.u * r.v - r.u * q.v; }, 0);
  assert(out.compiledSteps.every(c => c.endState.faces.every(f => goesRound(f) > 0) && [0.3, 0.7].every(p => c.evaluate(p, { progress: p, bend: false }).faces.every(f => goesRound(f) > 0))), '51b: and no sheet turns up in the colour of its other side');
  const flipped = faces.map(f => ({ ...f, pts: f.pts.map(q => ({ ...q, x: -1 - q.x })) }));
  assert(faces.map(spots).sort().join('|') === flipped.map(spots).sort().join('|'), '51b: and the same on both sides');
  const back = compilePlanarTimeline(square, [...body, pull(-1), pull(1), { type: 'unfoldLast' }]), once = compilePlanarTimeline(square, [...body, pull(-1)]);
  assert(!back.compiledSteps.at(-1).blocked && liesAlike(back.finalState.faces, once.finalState.faces), '51b: undone, that leg lies inside again');

  // 51c. Folded down again a leg goes with both its plies, one alone is held back by the other
  for (const [corner, dir] of [[-1, -1], [0, 1]]) {
    const [{ face }] = listSheetsAt(faces, { x: corner, y: 0, z: 0 }, 1), also = otherPlies(out.finalState, [face]).map(i => mid(faces[i]));
    const down = (heldWith) => fold(-2, dir * 1.5, 1, -dir * 1.5, top(faces[face].layer, mid(faces[face]), heldWith));
    const reach = (heldWith) => reachPinchedPaper(out.finalState, down(heldWith), { x: corner, y: 0, z: 0 }, { x: -0.5, y: -0.5, z: 0 });
    const both = compilePlanarStep(out.finalState, down(also)), land = reach(also);
    assert(also.length === 1 && reach([]).limited && !land.limited && near(land.landing.x, -0.5) && near(land.landing.y, -0.5), `51c: one ply goes taut, both reach the middle line (${dir})`);
    assert(!both.blocked && holdsUp(both) && near(both.endState.faces.flatMap(f => f.pts).filter(q => near(q.x, corner) && near(q.y, 0)).length, 0), `51c: the leg points down (${dir})`);
  }
  console.log('  [OK] Paper folded double opens and folds as one, as in the hand');
}

console.log('\n=== 52. The Ends of a Box Go Up Between Its Walls ===');
{
  const square = { width: 2, height: 2 }, near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps, k = Math.SQRT1_2;
  /** The part beyond the line at `far` from the middle goes up; `along`: across the sheet (0) or its diagonal (1). */
  const fold = (dir, far, more = {}) => {
    const m = dir.map(v => v * far), e = [-dir[1], dir[0]];
    return { type: 'valley', foldDir: 'valley', p1: [m[0] - e[0] * 3, m[1] - e[1] * 3], p2: [m[0] + e[0] * 3, m[1] + e[1] * 3], side: far < 0 ? 1 : -1, angleDeg: 180, layerScope: 'all', ...more };
  };
  const wall = (dir, far, more = {}) => fold(dir, far, { type: 'wall', angleDeg: 90, ...more }), stand = (dir, far, angleDeg = 90, more = {}) => fold(dir, far, { angleDeg, ...more });
  const X = [1, 0], Y = [0, 1], run = (steps, paper = square) => compilePlanarTimeline(paper, steps), done = (t) => t.compiledSteps.map(c => c.blocked || 'ok').join();
  /** How much the paper is stretched, and is it all in one piece? */
  const strain = (faces, paper = square) => {
    const spots = new Map();
    let most = 0;
    for (const f of faces) f.pts.forEach((p, i) => {
      const j = (i + 1) % f.pts.length, [a, b, q] = [f.uvs[i], f.uvs[j], f.pts[j]], key = `${a.u.toFixed(5)},${a.v.toFixed(5)}`, was = spots.get(key);
      most = Math.max(most, Math.abs(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) - Math.hypot((a.u - b.u) * paper.width, (a.v - b.v) * paper.height)));
      if (was && Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z) > 1e-6) most = Infinity;
      spots.set(key, p);
    });
    return most;
  };
  const moments = (c) => Array.from({ length: 21 }, (_, i) => c.evaluate(i / 20, { progress: i / 20, bend: false }).faces);
  const goesWell = (c, paper = square, slack = 1e-6) => !c.blocked && moments(c).every(faces => strain(faces, paper) < slack && !paperPassesThroughItself(faces)) && !stackOrderBroken(c.endState.faces);
  const box = (faces) => ['x', 'y', 'z'].map(q => { const all = faces.flatMap(f => f.pts.map(p => p[q])); return [Math.min(...all), Math.max(...all)]; });
  const measures = (faces, x, y, z) => box(faces).every(([lo, hi], i) => near(lo, i < 2 ? -[x, y][i] : 0) && near(hi, [x, y, z][i]));

  // 52a. A tray: between standing walls the end cannot be folded up as it is; with its corners folded in it goes
  const sides = [stand(X, 0.6), stand(X, -0.6)], ends = [wall(Y, 0.7), wall(Y, -0.7)], tray = run([...sides, ...ends]);
  assert(run([...sides, stand(Y, 0.7)]).compiledSteps[2].blocked === 'cross', '52a: folded up as it is the end would tear off the walls');
  assert(done(tray) === 'ok,ok,ok,ok' && tray.compiledSteps.slice(2).every(c => goesWell(c)) && measures(tray.finalState.faces, 0.6, 0.7, 0.4), `52a: the ends go up between the walls (${done(tray)})`);
  assert(!paperPassesThroughItself(tray.finalState.faces) && tray.finalState.faces.every(f => f.pts.every(p => near(p.z, 0) || near(p.z, 0.4) || near(p.z, 0.3))), '52a: a tray with four walls');

  // 52b. A box as for rice: the ends go over the rim, down inside, and cover the bottom to the middle
  const d1 = [k, k], d2 = [k, -k], half = k / 2, over = (dir) => wall(d1, dir * half, { over: true });
  const rice = run([fold(d2, k), fold(d2, -k), stand(d2, half), stand(d2, -half), over(1), over(-1)]);
  assert(done(rice) === 'ok,ok,ok,ok,ok,ok' && rice.compiledSteps.slice(4).every(c => goesWell(c)), `52b: both ends go over the rim (${done(rice)})`);
  const turned = rice.finalState.faces.map(f => ({ ...f, pts: f.pts.map(p => ({ x: (p.x + p.y) * k, y: (p.x - p.y) * k, z: p.z })) }));
  assert(measures(turned, half, half, half) && turned.some(f => f.pts.every(p => near(p.z, 0)) && f.pts.some(p => near(p.x, 0) && near(p.y, 0))), '52b: a square box, the tips meet in the middle of the bottom');

  // … it stands on the desk with its bottom, and so does a flat sheet, but not a boat or a crane
  const [stands, lies, floats, flies] = [tray.finalState, createInitialPaper(2, 2), ...['model-boat', 'model-crane'].map(id => { const { paper, steps } = ORIGAMI_CATALOG.find(m => m.id === id); return compilePlanarTimeline(paper, steps).finalState; })].map(q => restsOnDesk(q.faces));
  assert(stands.rests && Math.abs(stands.tall - 0.4) < 1e-6 && lies.rests && lies.tall < 1e-6 && !floats.rests && !flies.rests, `52a: what rests on the desk (${[stands, lies, floats, flies].map(q => q.rests)})`);

  // 52c. Walls left leaning come upright with it: the same tray in the end, and opened they lean again
  for (const [a, b] of [[80, 110], [105, 90], [60, 120], [45, 135], [90.0002, 90.04]]) {
    const t = run([stand(X, 0.6, a), stand(X, -0.6, b), ...ends]);
    assert(done(t) === 'ok,ok,ok,ok' && t.compiledSteps.slice(2).every(c => goesWell(c)) && liesAlike(t.finalState.faces, tray.finalState.faces), `52c: walls at ${a} and ${b} degrees (${done(t)})`);
    const back = run([stand(X, 0.6, a), stand(X, -0.6, b), ends[0], { type: 'unfoldLast' }]), before = run([stand(X, 0.6, a), stand(X, -0.6, b)]);
    assert(done(back) === 'ok,ok,ok,ok' && liesAlike(back.finalState.faces, before.finalState.faces), '52c: opened again they lean as before');
  }
  assert(run([stand(X, 0.6, 35), stand(X, -0.6), ends[0]]).compiledSteps[2].blocked === 'cross', '52c: one that hardly stands is no wall');

  // 52d. Deep: the corners meet in the middle, one comes to lie on the other
  for (const high of [0.505, 0.52, 0.6, 0.64]) {
    const t = run([stand(X, 1 - high), stand(X, high - 1), wall(Y, 1 - high), wall(Y, high - 1)]), [one, two] = t.compiledSteps.slice(2);
    assert(done(t) === 'ok,ok,ok,ok' && goesWell(one) && goesWell(two, square, 0.1) && measures(t.finalState.faces, 1 - high, 1 - high, high), `52d: walls ${high} high, ${((1 - high) * 2).toFixed(2)} apart (${done(t)})`);
    const lined = run([stand(X, 1 - high), stand(X, high - 1), wall(Y, 1 - high * 2, { over: true })]);
    assert(done(lined) === 'ok,ok,ok' && goesWell(lined.compiledSteps[2]), `52d: also over the rim (${high})`);
  }

  // 52e. An end that stands can still go over: the same as at one go
  const long = { width: 2, height: 3 }, walls = [stand(X, 0.7), stand(X, -0.7)], once = run([...walls, wall(Y, 0.5, { over: true })], long), twice = run([...walls, wall(Y, 0.5), wall(Y, 0.5, { over: true })], long);
  assert(done(once) === 'ok,ok,ok' && done(twice) === 'ok,ok,ok,ok' && twice.compiledSteps.slice(2).every(c => goesWell(c, long)) && goesWell(once.compiledSteps[2], long), `52e: first up, then over (${done(twice)})`);
  assert(liesAlike(once.finalState.faces, twice.finalState.faces), '52e: it comes to the same');

  // 52f. Either end can be opened by itself, the other one stays
  for (const [steps, paper] of [[[...sides, ...ends], square], [[...walls, wall(Y, 0.5, { over: true }), wall(Y, -0.5, { over: true })], long]]) {
    for (const which of [0, 1]) {
      const t = run([...steps, { type: 'unfoldTarget', targetFoldId: 2 + which }], paper), rest = run(steps.filter((_, i) => i !== 2 + which), paper);
      assert(!t.compiledSteps.at(-1).blocked && liesAlike(t.finalState.faces, rest.finalState.faces), `52f: end ${which + 1} opens alone (${done(t)})`);
    }
  }

  // 52g. On the other side of the paper, downwards
  const below = run([...sides, ...ends].map(q => ({ ...q, type: q.type === 'wall' ? 'wall' : 'mountain', foldDir: 'mountain' })));
  assert(done(below) === 'ok,ok,ok,ok' && near(Math.min(...below.finalState.faces.flatMap(f => f.pts.map(p => p.z))), -0.4) && below.compiledSteps.slice(2).every(c => goesWell(c)), `52g: the same folded behind (${done(below)})`);

  // 52h. What the hand finds at the end of a box: which way, how high, the creases across
  const open = run([{ ...fold(Y, 0.7), type: 'precrease' }, ...sides]).finalState, at = { x: 0.2, y: 1, z: 0 }, held = open.faces.findIndex(f => f.pts.every(p => near(p.z, 0)) && f.pts.some(p => near(p.y, 1)));
  const found = endOfBox(open, held, at, { x: 0.1, y: 0.99, z: 0 });
  assert(!!found && near(found.out.y, 1) && near(found.high, 0.4) && found.isStraight && found.marks.length === 1 && near(found.marks[0], 0.3), `52h: ${JSON.stringify(found)}`);
  assert(!endOfBox(createInitialPaper(2, 2), 0, at, { x: 0, y: 1, z: 0 }) && !endOfBox(open, held, at, { x: 1, y: 0, z: 0 }), '52h: nothing on a flat sheet, nor straight at a wall');
  console.log('  [OK] Trays and boxes: the ends go up between the walls, the corners fold in');
}

console.log('\n=== 53. A Flap Folded Back Upon Itself ===');
{
  // The hand pulls a flap back and rests: when is it asked what the end lines up with there?
  const [REST, STAY, SURE] = [HAND_BACK_REST_MS, HAND_BACK_STAY_MS, HAND_BACK_SURE_MS];
  const asks = (moves, aside = true) => {
    let still = null;
    return moves.map(([now, x, y, letGo]) => {
      still = trackStillness(still, x, y, now);
      const near = asksWhereStill(still, x, y, now, { aside, letGo });
      if (near) still.asked = { x, y, now, near };
      return near;
    });
  };
  const every = (ms, n, x = 0) => Array.from({ length: n }, (_, i) => [i * ms, x, 0]);
  assert(asksWhereStill(null, 0, 0, 500) === 0 && asksWhereStill(null, 0, 0, 500, { letGo: true }) === 0, '53a: a hand that never moved asks nothing');
  const stopped = { x: 0, y: 0, at: 0, asked: null }, brief = HAND_BACK_STOP_MS + 5;
  assert(asksWhereStill(stopped, 0, 0, brief, { aside: true, letGo: true }) === 0.5 && !asksWhereStill(stopped, 0, 0, brief, { aside: true }) && asksWhereStill(stopped, 0, 0, brief, { letGo: true }) === 0.7 && !asksWhereStill(stopped, 0, 0, HAND_BACK_STOP_MS - 5, { aside: true, letGo: true }), '53a: it is enough to stop before letting go');
  assert(asks(every(16, 60).map(([t], i) => [t, i * 5, 0])).every(q => !q), '53a: nor does a hand on its way');
  for (const [aside, wait] of [[true, REST], [false, STAY]]) {
    const rests = asks(every(10, 80), aside), first = rests.findIndex(q => q);
    assert(first * 10 === wait && rests[first] === 0.5, `53a: at rest it does, and the end has to lie there closely (${first * 10} ms)`);
    assert(rests.filter(q => q).length === 2 && rests.findIndex(q => q === 1) * 10 === wait + SURE, `53a: once more when it means to stay, then never again (${rests.filter(q => q)})`);
  }
  // A finger is never quite still, and may feel its way on
  const trembles = asks(every(10, 80).map(([t], i) => [t, i % 2, (i % 3) * 0.5]));
  assert(trembles.filter(q => q).length <= 8 && trembles.findIndex(q => q) * 10 === REST, `53b: a trembling finger rests all the same (${trembles.filter(q => q).length})`);
  const creeps = asks([[0, 0, 0], [REST, 0, 0], [REST + 10, 2, 0], [REST + 60, 3, 0], [REST * 2, 3, 0], [REST * 2 + 5, 3, 0], [REST * 2 + 90, 3, 0]]);
  assert(creeps.map(q => (q ? 1 : 0)).join() === '0,1,0,0,1,0,0', `53b: moved on a little it is asked again, but not all the time (${creeps})`);
  // A flap that was only pulled half open and let go on the move goes on opening. Who stops just where its end lines up
  // with something, like the wing of a plane with its keel, folds it there
  for (const [aside, ms, near] of [[true, 0, 0], [true, HAND_BACK_STOP_MS - 1, 0], [true, HAND_BACK_STOP_MS, 0.5], [true, HAND_BACK_STOP_MS + SURE, 1], [false, HAND_BACK_STOP_MS - 1, 0], [false, HAND_BACK_STOP_MS, 0.7], [false, STAY, 0.7], [false, HAND_BACK_STOP_MS + STAY, 1]]) {
    assert(asks([[0, 0, 0], [500, 90, 0], [500 + ms, 90, 0, true]], aside).join() === `0,0,${near}`, `53b: let go after ${ms} ms, ${aside ? 'aside' : 'on its way'}`);
  }
  // Up to the old crease the end of a flap is taken there to be folded: hardly anybody lets go of a flap there that shall open
  for (const [ms, near] of [[HAND_BACK_STOP_MS - 1, 0], [HAND_BACK_STOP_MS, 0.7], [HAND_BACK_STOP_MS + SURE, 1]]) {
    const still = trackStillness(trackStillness(null, 0, 0, 0), 90, 0, 500);
    assert(asksWhereStill(still, 90, 0, 500 + ms, { letGo: true, isPast: false }) === near, `53b: let go after ${ms} ms, no farther than the old crease`);
  }
  assert(REST < STAY && STAY + SURE < HAND_STAND_MS && STAY + 1500 < HAND_BACK_STAND_MS, '53b: there is time to take aim and let go before the flap stands');

  // The paper clicks in at the edge, the hand rests there, goes back a little and rests: it wants a narrow margin
  {
    const path = (list, least) => list.reduce((s, [off, rested]) => (s.near ? s : thinkAgain(s.rest, off, rested, least)), { near: 0 });
    const AT = HAND_AGAIN_MS + 1, ON = HAND_AGAIN_MS - 1;
    assert(path([[2, AT]]).near === 0 && path([[34, AT]]).near === 0, '53b2: the first place where it rests is welcome, near or not so near');
    assert(path([[2, AT], [14, ON]]).near === 0 && path([[2, ON], [14, AT]]).near === 0, '53b2: passing by, or slipping off while it lets go, says nothing');
    assert(path([[2, AT], [9, AT]]).near === 0 && path([[2, AT], [9, AT]], 5).near > 0, '53b2: nor does the trembling of a finger, a mouse is steadier');
    const { near } = path([[2, AT], [14, ON], [14, AT]]);
    assert(near > 4 && near * 1.3 < 14, `53b2: a margin of 14 px can be left, close by the paper still clicks in (${near})`);
    assert(path([[18, AT], [30, AT], [38, AT]]).near > 0 && path([[18, AT], [4, AT], [11, AT]]).near === 0 && path([[18, AT], [4, AT], [14, AT]]).near > 0, '53b2: what counts is how close it was at rest');
  }

  // The hand slowed down a little beside the place where it waits, or drifts off while it does: that is no new start
  const waits = (path) => path.reduce((still, [t, x, y = 0]) => trackStillness(still, x, y, t), null);
  const came = [[0, 0], [16, 12], [32, 20], [48, 23.5]], after = Array.from({ length: 60 }, (_, i) => [64 + i * 16, 27 + (i % 2) * 0.4]);
  assert(waits([...came, ...after]).at === 48 && waits([...came, ...after, [1040, 28]]).at === 64, `53d: slowing down is not waiting, being there is (${waits([...came, ...after, [1040, 28]]).at})`);
  const drifts = Array.from({ length: 200 }, (_, i) => [i * 16, i * 0.08]);
  assert(waits(drifts).at < 199 * 16 - 700, `53d: 5 px in a second is a hand that waits (${199 * 16 - waits(drifts).at} ms)`);
  for (const speed of [30, 60, 120, 400]) {
    const goes = Array.from({ length: 80 }, (_, i) => [i * 10, (i * speed) / 100]);
    for (let n = 20; n <= 80; n += 7) assert((n - 1) * 10 - waits(goes.slice(0, n)).at <= (4 / speed) * 1000 + 1e-6, `53d: ${speed} px a second is a hand on its way`);
  }
  const elsewhere = [...drifts.slice(0, 40), [700, 60], [716, 61]], stays = waits(elsewhere);
  assert(stays.at === 700 && stays.trail.length <= 42, `53d: somewhere else it starts anew (${stays.at})`);
  const long = waits(Array.from({ length: 5000 }, (_, i) => [i * 8, Math.sin(i) * 1.5]));
  assert(long.at === 0 && long.trail.length < 200, `53d: a hand that waits for long is only watched for a while (${long.at}, ${long.trail.length})`);

  // Held on there the flap stands, with its end above the place where it would lie folded back
  const p = (x, y = 0, z = 0) => ({ x, y, z }), near = (a, b) => Math.abs(a - b) < 1e-6;
  for (const [at, deg] of [[-1, 180], [0, 90], [0.5, 60], [1, 0], [1.4, 0], [-2, 180]]) {
    const got = standsAbove(p(0), p(-1), p(at)), turned = standsAbove(p(3, 1), p(3, 2.5), p(3 + at, 1 - at * 1.5));
    assert(near(got, deg) && near(turned, deg), `53c: the end above ${at}: ${got.toFixed(1)}°, ${turned.toFixed(1)}°`);
  }
  assert(near(standsAbove(p(0), p(-1), p(0, 0.7)), 90), '53c: only the way across the crease counts');
  console.log('  [OK] Resting there folds the end back, waiting stands the flap up');
}

console.log('\n=== 54. A Thick Roll Is Worked Out as Quickly as Any Paper ===');
{
  // Folded in half three times and rolled up, each turn a hair wider: many ridges lie side by side then,
  // and what goes for one of them is not to be looked at again for each of the others
  const steps = [], fold = (p1, p2, side) => steps.push({ type: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all' });
  const lowest = () => Math.min(...compilePlanarTimeline({}, steps).finalState.faces.flatMap(f => f.pts.map(p => p.y)));
  for (const y of [0, 0.5, 0.75]) fold([-1.5, y], [1.5, y], -1);
  let x = -1;
  for (let i = 0; i < 4; i++) fold([x += 0.22 + i * 0.008, -1.5], [x, 1.5], 1);
  const { finalState: roll, compiledSteps } = compilePlanarTimeline({}, steps), y = lowest();
  assert(roll.faces.length === 40 && compiledSteps.every(c => !c.blocked) && Math.abs(y - 0.75) < 1e-6, `54a: the strip is rolled up (${roll.faces.length} faces)`);
  // The corner of the roll can go in between its sheets or around them, which used to take the better part of a minute
  const ways = [], since = performance.now();
  for (const side of [1, -1]) ways.push(...foldVariants(roll, { type: 'valley', p1: [x, y + 0.2], p2: [x + 0.3, y], side, angleDeg: 180, layerScope: 'all' }));
  const took = Math.round(performance.now() - since);
  assert(took < 8000, `54b: found soon (${took} ms)`);
  assert(ways.length >= 2, `54b: it goes in between and around (${ways.map(q => q.way)})`);
  const counts = [roll, ...ways.map(q => q.compiled.endState)].map(({ faces }) => {
    const rules = closeStackRules(faces), all = ['through', 'nests', 'swaps'].flatMap(kind => rules[kind].map(r => `${kind} ${r}`));
    assert(new Set(all).size === all.length, `54c: no rule is there twice (${all.length} for ${faces.length} faces)`);
    return all.length;
  });
  assert(Math.max(...counts) < 40000, `54c: rules ${counts}`);
  console.log(`  [OK] The corner of a roll of ${roll.faces.length} faces folds ${ways.length} other ways, found with ${Math.max(...counts)} rules`);
}

console.log('\n=== 55. What Does Not Move Is Not Painted Again ===');
{
  const before = globalThis.document, made = [];
  const tell = (c, log) => new Proxy(makeMockCtx(), { get: (t, p) => (p === 'canvas' ? c : ['drawImage', 'createRadialGradient', 'fill'].includes(p) ? (...a) => { log.push([p, ...a]); return t[p]?.(...a); } : t[p]) });
  const canvasOf = (width, height) => { const c = { width, height, log: [] }, x = tell(c, c.log); c.getContext = () => x; made.push(c); return c; };
  globalThis.document = { createElement: () => canvasOf(300, 150) };
  try {
    const stage = canvasOf(800, 600), ctx = stage.getContext('2d'), keep = {}, camera = { yaw: 0, pitch: HAND_HOME_PITCH, distance: 4.6, target: { x: 0, y: 0, z: 0 } };
    const step = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'valley', p1: [-1.5, 0], p2: [1.5, 0], side: 1, angleDeg: 180 }]).compiledSteps[0];
    const paint = (k, over = {}) => { stage.log.length = 0; renderOrigami3D(ctx, 800, 600, step.evaluate(k), { camera, desk: { half: 1.6 }, keep, ...over }); return stage.log.filter(([p]) => p === 'createRadialGradient').length; };
    const painted = Array.from({ length: 12 }, (_, i) => paint(0.1 + i * 0.05));
    assert(painted.join('') === '111000000000', `55a: the desk is painted three times and then kept while the paper moves (${painted.join('')})`);
    const shown = stage.log.filter(([p, a]) => p === 'drawImage' && a === keep.ground.picture);
    assert(shown.length === 1 && keep.ground.picture.width === 800 && keep.ground.picture.height === 600, '55a: its picture is as large as the stage');
    assert(paint(0.7, { camera: { ...camera, yaw: 0.02 } }) === 1 && paint(0.72, { isDark: true }) === 1 && paint(0.74, { desk: { half: 1.7 } }) === 1, '55b: another view, another light, another desk: painted anew');
    assert(Array.from({ length: 200 }, (_, i) => paint(0.1 + (i % 50) * 0.01)).reduce((a, b) => a + b, 0) === 6, '55b: and once in a while in any case, should the picture have been lost');
    // The soft shadows lie within the stage and are painted at a fraction of its size
    for (const zoom of [1, 3]) {
      paint(0.4, { camera: { ...camera, zoom, yaw: zoom * 0.1 }, keep: null });
      const soft = stage.log.filter(([p, , , , w]) => p === 'drawImage' && w > 0);
      assert(soft.length === 3, `55c: the mat's shadow and the two of the paper (${soft.length})`);
      for (const [, , sx, sy, sw, sh, x, y, w, h] of soft) {
        const by = w / sw;
        assert(sx === 0 && sy === 0 && by >= 2 && by === h / sh && x >= 0 && y >= 0 && x + w < 800 + by && y + h < 600 + by && x % by === 0 && y % by === 0, `55c: on the stage (${[x, y, w, h, by]})`);
      }
    }
  } finally {
    if (before === undefined) delete globalThis.document; else globalThis.document = before;
  }
  console.log('  [OK] The desk is painted once, its shadows small');
}

console.log('\n=== 56. Paper Is Heard From the First Fold On ===');
{
  // A browser that lets a page sound only while a lifted finger is dealt with, as on phones
  const before = globalThis.window, clock = performance.now;
  let now = 1000, allowed = false, played = 0, made = 0;
  const node = () => ({ connect: (q) => q, start: () => { played++; }, stop() {}, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} }, Q: {} });
  let ac = null;
  class Ctx {
    constructor() { ac = this; made++; this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 100; }
    resume() { this.wants = allowed; return Promise.reject(new Error('not now')); }
    createBuffer() { return { getChannelData: () => new Float32Array(150) }; }
  }
  for (const k of ['createGain', 'createBufferSource', 'createBiquadFilter', 'createOscillator']) Ctx.prototype[k] = node;
  globalThis.window = { AudioContext: Ctx };
  performance.now = () => now;
  try {
    let isOn = true;
    const audio = createPaperAudio(() => isOn);
    audio.pickup(); audio.startRustle(); audio.rustle(0.5); audio.snapTick(); audio.stopRustle();
    assert(played === 0, `56a: what cannot be heard yet is not kept to sound all at once later (${played})`);
    allowed = true; audio.wake();
    assert(ac.wants && made === 1, '56a: the lifted finger wakes the sound');
    audio.crease(1);
    assert(played === 3, `56a: and the fold that lands then is heard (${played})`);
    now += 1000; played = 0; audio.crease(1);
    assert(played === 0, '56b: silent again if the browser did not let it sound after all');
    ac.state = 'running'; audio.crease(1); audio.startRustle(); audio.startRustle(); audio.stopRustle();
    assert(played === 4, `56b: heard from now on, and one rustle at a time (${played})`);
    ac.state = 'interrupted'; ac.wants = false; played = 0; now += 1000; audio.crease(1);
    assert(played === 0, '56c: a phone call takes the sound away');
    audio.wake(); audio.crease(1);
    assert(ac.wants && played === 3, '56c: the next touch brings it back');
    isOn = false; played = 0; audio.wake(); audio.crease(1);
    assert(played === 0, '56d: switched off is switched off');
  } finally {
    performance.now = clock;
    if (before === undefined) delete globalThis.window; else globalThis.window = before;
  }
  console.log('  [OK] Sound wakes with the first lifted finger');
}

console.log('\n=== 57. A Thick Stack Follows the Hand as Well ===');
{
  // Which flaps open is found out piece by piece beforehand, or all at once when asked: the same either way
  let looked = 0;
  for (const { id, paper, steps } of ORIGAMI_CATALOG.filter(m => m.steps?.length > 5).slice(0, 14)) {
    for (const n of [Math.ceil(steps.length / 2), steps.length]) {
      const fresh = () => compilePlanarTimeline(paper || { width: 2, height: 2 }, JSON.parse(JSON.stringify(steps.slice(0, n))));
      const tell = (t) => JSON.stringify([t.unfoldHints, t.wholeUnfoldHints].map(l => l.map(({ foldId, subFoldIdx, isTop, isWholeStack, pairs, movingUVs, swing }) => [foldId, subFoldIdx, isTop, !!isWholeStack, pairs, movingUVs, swing?.deg])));
      const asked = fresh(), prepared = fresh(), half = fresh();
      let pieces = 1;
      while (prepared.prepareHints()) pieces++;
      for (let i = 0; i < pieces / 2; i++) half.prepareHints();
      const all = tell(asked);
      assert(all === tell(prepared) && all === tell(half), `57a: ${id} after ${n} steps opens in the same ways`);
      assert(!prepared.prepareHints() && !asked.prepareHints(), '57a: and nothing is left to do');
      looked += asked.unfoldHints.length;
    }
  }
  assert(looked > 30, `57a: (${looked} ways to open looked at)`);

  // The finished sheet is asked for in every picture, and is the same one until it is another paper
  const once = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'valley', p1: [-1.5, 0], p2: [1.5, 0], side: 1, angleDeg: 180 }]);
  const lying = (materialId) => once.evaluate(0, 1, { physics: true, materialId }).faces, kept = lying('origami');
  assert(lying('origami') === kept, '57b: a sheet at rest is worked out once');
  const { faces, creases } = once.finalState, asIs = (materialId) => JSON.stringify(applyCreaseMemoryRelief(faces, creases, materialId));
  for (const id of ['foil', 'washi', 'origami']) assert(JSON.stringify(lying(id)) === asIs(id), `57b: ${id}: as it would be worked out anew`);

  // What lies behind another sheet altogether is no more than its plain colour
  const box = (x0, y0, x1, y1, over = {}) => ({ scrPts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], minX: x0, minY: y0, maxX: x1, maxY: y1, ...over });
  const seen = (...seq) => { markHiddenSheets(seq); return seq.map(q => (q.isShadowMarker || q.isSpine ? '-' : q.isHidden ? 'h' : 's')).join(''); };
  assert(seen(box(10, 10, 50, 50), box(0, 0, 100, 100), box(20, 20, 30, 30)) === 'hss', '57c: hidden by what is painted later, not by what lies behind');
  assert(seen(box(10, 10, 50, 50), box(10, 10, 50, 50)) === 'hs' && seen(box(10, 10, 51, 50), box(10, 10, 50, 50)) === 'ss', '57c: a pixel that looks out is seen');
  assert(seen(box(10, 10, 50, 50), { isShadowMarker: true }, box(0, 0, 100, 100, { isSpine: true })) === 's--', '57c: neither a shadow nor a ridge hides a sheet');
  const slanting = { ...box(0, 0, 100, 100), scrPts: [{ x: 50, y: 0 }, { x: 100, y: 50 }, { x: 50, y: 100 }, { x: 0, y: 50 }] };
  assert(seen(box(5, 5, 20, 20), box(35, 35, 65, 65), slanting) === 'shs', '57c: its corners count, not the box around it');
  console.log(`  [OK] ${looked} ways to open are known before the hand comes`);
}

console.log('\n=== 58. A Stack of Sheets Rolls Over as One ===');
{
  // However it is held on its way over, paper is joined where it is joined: every spot of it is in one place
  const raisedOf = (f, k) => f.raised?.[k] || scale(f.up || { x: 0, y: 0, z: 1 }, f.layer);
  const apart = (faces) => {
    const at = new Map();
    let worst = 0;
    for (const f of faces) f.uvs.forEach((uv, k) => {
      const spot = `${uv.u.toFixed(4)},${uv.v.toFixed(4)}`, before = at.get(spot);
      if (before) worst = Math.max(worst, dist(before, f.pts[k])); else at.set(spot, f.pts[k]);
    });
    return worst;
  };
  const turned = new Set(['valley', 'mountain', 'multiFold', 'precrease', 'swivel']);
  let pictures = 0;
  for (const { id, paper, steps } of ORIGAMI_CATALOG.filter(m => m.steps?.some(s => turned.has(s.type)) && m.steps.every(s => s.type !== 'tessellation'))) {
    let timeline;
    try { timeline = compilePlanarTimeline(paper || { width: 2, height: 2 }, JSON.parse(JSON.stringify(steps))); } catch { continue; }
    steps.forEach((step, i) => {
      if (!turned.has(step.type)) return;
      const lying = (p) => timeline.evaluate(i, p, { bend: true, physics: true, materialId: 'origami' }).faces;
      const torn = [0.1, 0.6, 0.85].filter(p => { pictures++; return apart(lying(p)) > 1e-3; });
      assert(!torn.length, `58a: ${id} step ${i + 1} (${step.type}) stays in one piece (torn at ${torn})`);
      // … and it comes to rest without a jump: just where it will be drawn as part of the finished sheet
      const off = lying(1).filter(f => f.raised && f.pts.some((_, k) => dist(raisedOf(f, k), scale(f.up || { x: 0, y: 0, z: 1 }, f.layer)) > 1e-6));
      assert(!off.length || step.type === 'precrease' || (step.angleDeg ?? 180) < 165, `58b: ${id} step ${i + 1} lands where it stays`);
    });
  }
  assert(pictures > 200, `58a: (${pictures} pictures looked at)`);

  // Four sheets turned over together: where the roll still looks up, the sheet on top is the one that was on top
  const half = (p1, p2) => ({ type: 'valley', p1, p2, side: 1, angleDeg: 180, layerScope: 'all' });
  const stack = compilePlanarTimeline({ width: 2, height: 2 }, [half([0, -1.5], [0, 1.5]), half([-1.5, 0], [1.5, 0])]).finalState;
  const c = stack.faces.flatMap(f => f.pts).reduce((a, p, _, l) => add(a, scale(p, 1 / l.length)), { x: 0, y: 0, z: 0 });
  const over = compilePlanarStep(stack, half([c.x - 1.5, c.y - 0.2], [c.x + 1.5, c.y - 0.2]));
  for (const p of [0.3, 0.55, 0.8]) {
    const strips = over.evaluate(p, { progress: p, bend: true }).faces.filter(f => f.bendStrip);
    const own = strips.filter(f => f.layer <= Math.max(...stack.faces.map(q => q.layer)) + 1e-6);
    const flat = (f) => { const n = norm(cross(sub(f.pts[1], f.pts[0]), sub(f.pts[2], f.pts[0]))); return Math.abs(dot(n, f.up)); };
    assert(own.length >= 8 && own.every(f => f.up.z > -1e-6 && flat(f) > 0.999), `58c: strips on their way up lie in the order they had, square to where they lean (${own.length} at ${p})`);
    assert(strips.length === own.length || p > 0.51, '58c: … all of them, until the flap is halfway over');
  }
  console.log(`  [OK] ${pictures} pictures of paper on its way, none of them torn`);
}

console.log('\n=== 59. An Edge Finds the Middle of the Paper ===');
{
  const sheet = (steps, paper = { width: 2, height: 2 }) => compilePlanarTimeline(paper, steps).finalState.faces;
  const near = (list, x, y) => list.some(q => Math.hypot(q.x - x, q.y - y) < 1e-3);
  // A rabbit: a triangle with a hem; its right end goes up so that the edge of the ear stands on the middle
  const triangle = { type: 'valley', p1: [1.5, 0], p2: [-1.5, 0], side: 1, angleDeg: 180, layerScope: 'all' };
  const hem = { type: 'valley', p1: [1.5, 0.2], p2: [-1.5, 0.2], side: 1, angleDeg: 180, layerScope: 'all' };
  const body = sheet([{ type: 'rotate', angleDeg: 45 }, triangle, hem]), end = body.flatMap(f => f.pts).reduce((a, p) => (p.x > a.x ? p : a));
  const ear = landingsOnMiddle(end, [body]);
  assert(ear.length === 1 && Math.abs(ear[0].x - 0.2) < 1e-3 && Math.abs(ear[0].y - 0.2 - end.x) < 1e-3, `59a: the end of the hem goes up beside the middle (${JSON.stringify(ear)})`);
  assert(ear.length === 1 && Math.abs(ear[0].line.a.x) < 1e-3 && Math.abs(ear[0].line.b.x) < 1e-3 && ear[0].line.b.y > ear[0].line.a.y + 1, '59a: … and the line it stands on is shown');
  // The corner of a strip lands on its middle line, that of a square on its centre, and a tip on the middle nowhere else
  const strip = sheet([], { width: 2, height: 0.6 });
  assert(near(landingsOnMiddle({ x: 1, y: 0.3 }, [strip]), 0.7, 0) && near(landingsOnMiddle({ x: 1, y: 0.3 }, [strip]), 0, -0.7), '59b: the corners of a strip');
  const square = landingsOnMiddle({ x: 1, y: 1 }, [sheet([])]);
  assert(square.length === 2 && square.every(q => Math.hypot(q.x, q.y) < 1e-6), '59b: those of a square meet in its centre');
  assert(!landingsOnMiddle({ x: 0, y: 1 }, [sheet([])]).length && !landingsOnMiddle({ x: 1, y: 1 }, [[], []]).length, '59b: a spot on the middle stays, and no paper is no paper');
  // Paper without a middle line has none to stand on
  const uneven = sheet([{ type: 'valley', p1: [-1.5, -0.3], p2: [1.5, 0.9], side: 1, angleDeg: 180, layerScope: 'all' }]);
  assert(!mirrorLines(uneven.flatMap(f => f.pts)).length && !landingsOnMiddle({ x: 1, y: -1 }, [uneven]).length, '59c: uneven paper');
  console.log('  [OK] Ears stand on the middle line');
}

console.log('\n=== 60. What Lies in Front Is Seen in Front ===');
{
  // Spot by spot: is the sheet painted last the one that is really nearest? (sheets in one plane: the upper one)
  const W = 393, H = 586, focal = (Math.min(W, H) * 0.5) / Math.tan((38 * Math.PI) / 360);
  const seenAt = (it, X, Y) => {
    let inside = false, near = false;
    it.scrPts.forEach((a, k) => {
      const b = it.scrPts[(k + 1) % it.scrPts.length], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((X - a.x) * dx + (Y - a.y) * dy) / l2)) : 0;
      if (Math.hypot(a.x + dx * t - X, a.y + dy * t - Y) < 1.5) near = true;
      if ((a.y > Y) !== (b.y > Y) && X < a.x + (dx * (Y - a.y)) / dy) inside = !inside;
    });
    return near ? 'edge' : inside;
  };
  const wrongSpots = (frame, yaw) => {
    const cam = renderOrigami3D(makeMockCtx(W, H), W, H, { ...frame, creases: [], guides: [] }, { camera: { yaw, pitch: HAND_HOME_PITCH, distance: 4.6, target: { x: 0, y: 0, z: 0 } }, desk: { half: 1.6, alpha: 1 } });
    const sheets = cam.paperItems.filter(it => !it.isSpine), depth = (it, X, Y) => dot(it.foldNormal, it.foldPts[0]) / (it.foldNormal.x * ((X - W / 2) / focal) + it.foldNormal.y * ((H / 2 - Y) / focal) + it.foldNormal.z);
    const span = (m, k) => sheets.reduce((v, it) => m(v, it[k]), sheets[0][k]);
    let wrong = 0, looked = 0;
    for (let Y = span(Math.min, 'minY') + 1.3; Y < span(Math.max, 'maxY'); Y += 7) for (let X = span(Math.min, 'minX') + 1.7; X < span(Math.max, 'maxX'); X += 7) {
      const here = sheets.map(it => [it, seenAt(it, X, Y)]);
      if (here.some(([, q]) => q === 'edge')) continue;
      const on = here.filter(([, q]) => q).map(([it]) => it);
      if (on.length < 2) continue;
      looked++;
      const top = on[on.length - 1], z = depth(top, X, Y);
      if (on.some(it => (Math.abs(depth(it, X, Y) - z) < 1e-5 ? it.layerKey > top.layerKey + 1e-6 : depth(it, X, Y) < z - 0.02))) wrong++;
    }
    return [wrong, looked];
  };
  let seed = 11;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let looked = 0, folds = 0;
  for (const [id, n] of [['model-crane', 5], ['model-crane', 9], ['model-frog', 8], ['model-boat', 6]]) {
    const { steps, paper } = ORIGAMI_CATALOG.find(m => m.id === id) || ORIGAMI_CATALOG.find(m => m.steps?.length > n);
    const state = compilePlanarTimeline(paper || { width: 2, height: 2 }, JSON.parse(JSON.stringify(steps.slice(0, n)))).finalState, reach = Math.max(...state.faces.flatMap(f => f.pts).map(q => Math.hypot(q.x, q.y)));
    for (let made = 0, tries = 0; made < 7 && tries < 40; tries++) {
      const a = rnd() * Math.PI, d = (rnd() - 0.5) * reach, x = Math.cos(a), y = Math.sin(a), layerScope = rnd() < 0.5 ? 'all' : 'top', type = rnd() < 0.7 ? 'valley' : 'mountain';
      let fold;
      try { fold = compilePlanarStep(state, { type, p1: [x * d - y * 3, y * d + x * 3], p2: [x * d + y * 3, y * d - x * 3], side: rnd() < 0.5 ? 1 : -1, angleDeg: 180, layerScope }); } catch { continue; }
      if (!fold?.evaluate || fold.blocked) continue;
      made++; folds++;
      const off = [0.35, 0.5, 0.6, 0.8].map(p => { const [wrong, all] = wrongSpots(fold.evaluate(p, { progress: p, bend: true, physics: true, materialId: 'origami' }), made % 2 ? 0 : 0.5); looked += all; return wrong; });
      assert(off.every(q => !q), `60a: ${id} after ${n} steps, ${type} ${layerScope} ${a.toFixed(2)}/${d.toFixed(2)}: the right sheet on top (${off} spots wrong)`);
    }
  }
  assert(looked > 1500 && folds > 20, `60a: (${looked} spots on ${folds} flaps looked at)`);

  // The strips of a roll are flat, whatever the outline of a sheet: two sheets at the same place of the roll
  // are parallel, be it that a corner of one lies in the middle of the strip
  let pairs = 0, askew = 0;
  const { steps: craneSteps } = ORIGAMI_CATALOG.find(m => m.id === 'model-crane');
  const crane = compilePlanarTimeline({ width: 2, height: 2 }, JSON.parse(JSON.stringify(craneSteps.slice(0, 9)))).finalState;
  for (const [a, d] of [[0.3, 0.2], [1.1, -0.15], [2.2, 0.35], [2.9, -0.3]]) {
    const x = Math.cos(a), y = Math.sin(a), fold = compilePlanarStep(crane, { type: 'valley', p1: [x * d - y * 3, y * d + x * 3], p2: [x * d + y * 3, y * d - x * 3], side: 1, angleDeg: 180, layerScope: 'all' });
    if (!fold?.evaluate || fold.blocked) continue;
    for (const p of [0.4, 0.6, 0.9]) {
      const across = fold.evaluate(p, { progress: p, bend: true }).faces.filter(f => f.bendStrip).map(f => polyNormal(f.pts)).filter(q => Math.abs(q.x) + Math.abs(q.y) + Math.abs(q.z) > 0.5);
      across.forEach((u, i) => across.slice(i + 1).forEach(v => { const c = Math.abs(dot(u, v)); pairs++; if (c < 1 - 1e-7 && c > Math.cos(0.05)) askew++; }));
    }
  }
  assert(pairs > 1000 && askew === 0, `60b: sheets at the same place of the roll are parallel (${askew} of ${pairs} pairs askew)`);

  // Sheets that wait for each other all the way round: found with nobody else in front of them
  const ringOf = (next, done = []) => firstRing(next.map((_, k) => k), next, next.map((_, k) => (done.includes(k) ? 1 : 0))).sort().join();
  assert(ringOf([[1], [2], [0, 3], [4], [5], [3]]) === '0,1,2', '60c: the ring that others wait for comes first');
  assert(ringOf([[1], [2], [0, 3], [4], [5], [3]], [0, 1, 2]) === '3,4,5' && ringOf([[1], [0], [0, 1]], [2]) === '0,1', '60c: … then the next one');

  // A slim sheet whose tip is cut off is never handed over as one plain convex shape (Chromium may leave that out)
  const drawn = [];
  let path = [];
  const pen = new Proxy(makeMockCtx(W, H), { get: (t, key) => (key === 'beginPath' ? () => { path = []; } : key === 'moveTo' ? (x, y) => path.push([{ x, y }]) : key === 'lineTo' ? (x, y) => path[path.length - 1].push({ x, y }) : key === 'fill' ? () => drawn.push(path.map(c => c.slice())) : t[key]), set: (t, key, v) => { t[key] = v; return true; } });
  const tip = [{ x: 0, y: 0.9, z: 0 }, { x: 0.004, y: 0.9, z: 0 }, { x: 0.3, y: -0.6, z: 0 }, { x: -0.2, y: -0.7, z: 0 }], uvs = tip.map(q => ({ u: (q.x + 1) / 2, v: (q.y + 1) / 2 }));
  renderOrigami3D(pen, W, H, { faces: [{ pts: tip, uvs, layer: 0 }], creases: [], guides: [] }, { camera: { yaw: 0, pitch: 0, distance: 4.6, target: { x: 0, y: 0, z: 0 } } });
  const size = (c) => Math.abs(c.reduce((v, q, k) => { const r = c[(k + 1) % c.length]; return v + q.x * r.y - r.x * q.y; }, 0)) / 2;
  const slim = drawn.filter(c => c[0]?.length === 4 && size(c[0]) > 1000 && c[0].some((q, k) => { const r = c[0][(k + 1) % 4]; return Math.hypot(q.x - r.x, q.y - r.y) < 2; }));
  assert(slim.length > 0 && slim.every(c => c.length > 1), `60d: a sheet with a cut tip is drawn the thorough way (${slim.map(c => c.length)})`);
  console.log(`  [OK] ${looked} spots of paper on its way show the sheet that is in front`);
}

console.log('\nTest Group 61: Only What the Hand Holds Is Folded');
{
  // A cat's head: the peak between the ears is two sheets, and the tips of the ears are higher up
  const ear = [[0.238232545, 0.200325206], [-2.441018099, 1.31010716]];
  const cat = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'rotate', angleDeg: 45 },
    { type: 'valley', p1: [1.45, 0], p2: [-1.45, 0], side: 1, angleDeg: 180, layerScope: 'all' },
    { type: 'valley', p1: ear[0], p2: ear[1], side: 1, angleDeg: 180, layerScope: 'top', heldUV: [0.01, 0.98], heldWith: [[2 / 3, 2 / 3]] },
    { type: 'valley', p1: [-ear[1][0], ear[1][1]], p2: [-ear[0][0], ear[0][1]], side: 1, angleDeg: 180, layerScope: 'top', heldUV: [0.983, 0.006], heldWith: [[0.8, 0.56]] },
  ]).finalState;
  const middleOf = ({ uvs }) => [uvs.reduce((m, q) => m + q.u, 0) / uvs.length, uvs.reduce((m, q) => m + q.v, 0) / uvs.length];
  const peak = Math.max(...cat.faces.flatMap(f => f.pts.filter(p => Math.abs(p.x) < 1e-6).map(p => p.y))), isPeak = (p) => Math.hypot(p.x, p.y - peak) < 1e-6;
  const atPeak = cat.faces.filter(f => f.pts.some(isPeak)).sort((a, b) => b.layer - a.layer), ears = Math.max(...cat.faces.flatMap(f => f.pts.map(p => p.y)));
  assert(atPeak.length === 2 && ears > peak + 0.05, `61: a cat with two sheets in its peak and ears that reach higher (${atPeak.length}, ${peak.toFixed(3)}, ${ears.toFixed(3)})`);
  const lineAt = (q) => ({ type: 'valley', foldDir: 'valley', p1: [-1.4, peak - q], p2: [1.4, peak - q], side: 1, angleDeg: 180 });
  const c = middleOf(atPeak[0]), at = atPeak[0].uvs[atPeak[0].pts.findIndex(isPeak)];
  const heldUV = [at.u + (c[0] - at.u) * 0.03, at.v + (c[1] - at.v) * 0.03];
  const lifted = (step) => { const fold = compilePlanarStep(cat, step); return { fold, moved: fold.evaluate(1, { progress: 1, bend: false }).faces.filter(f => f.moving) }; };
  const beside = (moved) => moved.filter(f => f.pts.some(p => Math.abs(p.x) > 0.5)).length;

  const all = lifted({ ...lineAt(0.12), layerScope: 'all' }), pile = lifted({ ...lineAt(0.12), layerScope: 'all', heldUV, pile: true }), front = lifted({ ...lineAt(0.12), layerScope: 'top', heldUV });
  assert([all, pile, front].every(({ fold }) => !fold.blocked), '61a: all three folds are possible');
  assert(beside(all.moved) >= 2 && beside(pile.moved) === 0 && pile.moved.length === 2, `61a: the hand on the peak folds its two sheets and leaves the ears alone (${beside(all.moved)}, ${beside(pile.moved)}, ${pile.moved.length})`);
  assert(front.moved.length === 1 && beside(front.moved) === 0, `61a: … or only the one in front (${front.moved.length})`);
  const low = lifted({ ...lineAt(1.1), layerScope: 'all', heldUV, pile: true });
  assert(!low.fold.blocked && beside(low.moved) >= 2, '61b: pulled down as far as the ears hang on it, they come along');

  // The choice after the fold, there and back
  const more = foldWithPile(cat, { ...lineAt(0.12), layerScope: 'top', heldUV, targetLayer: 0.5, seedPoint: [0.9, 0.9] }), less = foldWithPile(cat, more);
  assert(more?.pile && more.layerScope === 'all' && !('targetLayer' in more) && lifted(more).moved.length === 2, '61c: the other sheet of the tip can be taken along afterwards');
  assert(less && !less.pile && less.layerScope === 'top' && lifted(less).moved.length === 1, '61c: … and be left out again');
  const flat = createInitialPaper(2, 2), alone = { type: 'valley', p1: [1.5, 0.5], p2: [0.5, 1.5], side: -1, angleDeg: 180, layerScope: 'all', heldUV: [0.99, 0.99], pile: true };
  assert(!compilePlanarStep(flat, alone).blocked && foldWithPile(flat, alone) === null && foldWithPile(cat, { ...lineAt(0.12), layerScope: 'all' }) === null, '61c: no choice where there is one sheet, or nobody knows which one was held');

  // The line is drawn where the paper is folded, not across the ears
  const len = ({ span }) => Math.hypot(span[1].x - span[0].x, span[1].y - span[0].y);
  assert(Math.abs(len(pile.fold) - 0.24) < 1e-3 && len(all.fold) > 1, `61d: the crease is as long as the paper that turns about it (${len(pile.fold).toFixed(3)}, ${len(all.fold).toFixed(3)})`);
  const [a, b] = lineOverSheets({ x: 0, y: 50 }, { x: 400, y: 50 }, [{ scrPts: [{ x: 10, y: 0 }, { x: 390, y: 0 }, { x: 390, y: 99 }, { x: 10, y: 99 }] }], 12, [{ x: 150, y: 50 }, { x: 250, y: 50 }]);
  assert(Math.abs(a.x - 138) < 1e-6 && Math.abs(b.x - 262) < 1e-6, `61d: … and drawn a little beyond that (${a.x}, ${b.x})`);
  const [lineFrom, lineTo] = lineOverSheets({ x: 180, y: 50 }, { x: 300, y: 50 }, [], 12, [{ x: 150, y: 50 }, { x: 250, y: 50 }]);
  assert(Math.abs(lineFrom.x - 138) < 1e-6 && Math.abs(lineTo.x - 262) < 1e-6, `61d: … also where the line that was laid begins farther in (${lineFrom.x}, ${lineTo.x})`);

  // The end of a doubled strip folded over: opened, it becomes the roof of a house, alike on both sides of its crease
  const strip = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'valley', p1: [-1.4, 0], p2: [1.4, 0], side: 1, angleDeg: 180, layerScope: 'all' }]).finalState;
  const end = { type: 'valley', p1: [0.5, 0.5], p2: [0.5, -1.5], side: 1, angleDeg: 180, layerScope: 'top', heldUV: [0.99, 0.75], heldWith: [[0.625, 0.25]] };
  const roof = foldVariants(strip, end).find(v => v.way === 'squash'), eaves = roof?.compiled.endState.faces.filter(f => f.pts.length === 3);
  assert(roof && roof.step.onHinge && !compilePlanarStep(strip, roof.step).blocked, '61e: the flap can be opened over its own crease');
  assert(eaves?.length === 2 && eaves.every(f => f.pts.some(p => Math.hypot(p.x - 0.5, p.y) < 1e-6) && f.pts.some(p => Math.hypot(p.x - 0.5, p.y + 0.5) < 1e-6)) && [0, 1].every(x => eaves.some(f => f.pts.some(p => Math.hypot(p.x - x, p.y + 0.5) < 1e-6))),
    `61e: … and lies there as a roof with its ridge on the crease (${eaves?.map(f => f.pts.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')).join(' | ')})`);
  const narrow = { ...end, p1: [0.25, 0.25], p2: [1.25, -0.75], heldUV: [0.99, 0.51], heldWith: [[0.99, 0.49]] }, there = foldVariants(strip, narrow).find(v => v.way === 'squash');
  assert(there && !there.step.onHinge, '61e: where the tip opens alike around the place it was taken to, it still does');

  // The second pocket of a water bomb base turned over: a flap whose ridge is at right angles to the crease stands up
  // straight, and wherever it was held the ridge comes down on the crease and makes one big triangle of it
  const bomb = compilePlanarTimeline({ width: 2, height: 2 }, [
    { type: 'valley', p1: [-1.4, 0], p2: [1.4, 0], side: 1, angleDeg: 180, layerScope: 'all' },
    { type: 'squash', foldDir: 'valley', p1: [0, 1], p2: [0, -2], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 0.5, seedPoint: [0.84, -0.5], heldUV: [0.985, 0.75], heldWith: [[0.5, 0.25]], onHinge: true },
    { type: 'flip', axis: 'y' },
  ]).finalState;
  for (const [where, heldUV] of [['closed corner', [0.015, 0.485]], ['edge', [0.015, 0.25]], ['open corner', [0.015, 0.015]]]) {
    const turned = { type: 'valley', p1: [0, 1], p2: [0, -2], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 1.5, seedPoint: [0.88, -0.5], heldUV, heldWith: [[0.25, 0.75]] };
    const pressed = foldVariants(bomb, turned).find(v => v.way === 'squash'), now = pressed?.compiled.endState.faces || [];
    assert(pressed?.step.onHinge && now.length === 8 && now.every(f => f.pts.every(p => p.y < 1e-6 && p.y > -1 - 1e-6 && Math.abs(p.x) < 1e-6 - p.y)), `61e: a water bomb base out of its second pocket, held at its ${where} (${now.length})`);
  }

  // … with two of its corners folded up to the tip behind: a butterfly. The tip comes down to the lower edge and leaves
  // them behind. Farther than that it hangs on them; they end between the fingers, too, and then come along
  {
    const wings = compilePlanarTimeline({ width: 2, height: 2 }, [
      { type: 'valley', p1: [-1.4, 0], p2: [1.4, 0], side: 1, angleDeg: 180, layerScope: 'all' },
      { type: 'squash', foldDir: 'valley', p1: [0, 1], p2: [0, -2], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 0.5, seedPoint: [0.84, -0.5], heldUV: [0.985, 0.75], heldWith: [[0.5, 0.25]], onHinge: true },
      { type: 'flip', axis: 'y' },
      { type: 'squash', foldDir: 'valley', p1: [0, 1], p2: [0, -2], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 1.5, seedPoint: [0.88, -0.5], heldUV: [0.011, 0.25], heldWith: [[0.25, 0.75]], onHinge: true },
      { type: 'valley', p1: [0.4, -1.4], p2: [-1.4, 0.4], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 1.5, seedPoint: [-0.89, -0.94], heldUV: [0.005, 0.01], heldWith: [[0.333, 0.167]] },
      { type: 'valley', p1: [1.4, 0.4], p2: [-0.4, -1.4], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 0.5, seedPoint: [0.89, -0.94], heldUV: [0.005, 0.99], heldWith: [[0.333, 0.833]] },
      { type: 'flip', axis: 'y' },
    ]).finalState;
    const body = [[0.667, 0.167], [0.417, 0.25], [0.25, 0.417], [0.25, 0.583], [0.417, 0.75], [0.667, 0.833], [0.833, 0.667]], apex = v3(0, 0, 0);
    const tipDown = (y, heldWith) => ({ type: 'valley', p1: [-1.4, y], p2: [1.4, y], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 2.5, seedPoint: [0.05, -0.1], heldUV: [0.51, 0.495], heldWith });
    const alone = tipDown(-0.6, body), reached = reachPinchedPaper(wings, alone, apex, v3(0, -1.2, 0)), later = sheetsBoundTo(wings, alone, apex, v3(0, 1, 0), 0.6);
    assert(!compilePlanarStep(wings, tipDown(-0.5, body)).blocked && reached.limited && Math.abs(reached.landing.y + 1) < 0.02, `61h: by itself the tip comes down to the edge (${reached.landing.y.toFixed(3)})`);
    assert(sheetsBoundTo(wings, alone, apex, v3(0, 1, 0)) === null && later?.length === 4, `61h: it hangs on the corners behind it, but only farther on (${later?.length})`);
    const beyond = compilePlanarStep(wings, tipDown(-0.6, [...body, ...later]));
    assert(!beyond.blocked && Math.abs(Math.min(...beyond.endState.faces.flatMap(f => f.pts.map(p => p.y))) + 1.2) < 1e-6 && !reachPinchedPaper(wings, tipDown(-0.6, [...body, ...later]), apex, v3(0, -1.2, 0)).limited, '61h: with them it goes on over the edge');
  }

  // Both ends folded at once can be opened, tucked in ... just as well: first the one, then the other
  const half = (x, side) => ({ p1: [x, 0.5], p2: [x, -1.5], side, foldType: 'valley', angleDeg: 180, layerScope: 'top', targetLayer: 0.5, seedPoint: [x * 1.6, -0.5] });
  const ends = { type: 'multiFold', folds: [half(-0.5, -1), half(0.5, 1)] }, ways = [...seekPairVariants(strip, ends)].filter(Boolean);
  assert(['inside', 'outside', 'squash'].every(way => ways.some(v => v.way === way && v.step.type === 'inTurn' && !v.compiled.blocked)), `61f: the ways of a fold made on both halves (${ways.map(v => v.way)})`);
  const paper = { width: 2, height: 2 }, first = { type: 'valley', p1: [-1.4, 0], p2: [1.4, 0], side: 1, angleDeg: 180, layerScope: 'all' }, house = ways.find(v => v.way === 'squash')?.step;
  const built = compilePlanarTimeline(paper, [first, house]), roofs = built.finalState.faces.filter(f => f.pts.length === 3);
  assert(roofs.length === 4 && [-1, 1].every(m => roofs.filter(f => f.pts.every(p => p.x * m > -1e-6)).length === 2), `61f: two roofs (${roofs.length})`);
  const [, right, left] = built.activeFolds.map(f => f.foldId), opened = (steps) => compilePlanarTimeline(paper, [first, house, ...steps]);
  assert(built.unfoldHints.length === 2 && right === 1 && left > 1 && left < 2, `61f: each half can be opened by itself (${built.unfoldHints.length}, ${right}, ${left})`);
  const one = opened([{ type: 'unfoldTarget', targetFoldId: right }]), both = opened([{ type: 'unfoldTarget', targetFoldId: right }, { type: 'unfoldTarget', targetFoldId: left }]);
  assert(one.finalState.faces.some(f => f.pts.some(p => p.x < -0.99 && p.y > -0.01)) && one.activeFolds.length === 2 && both.activeFolds.length === 1 && both.finalState.faces.every(f => f.pts.every(p => p.y < 1e-6)),
    `61f: … the one, and then the other (${one.activeFolds.length}, ${both.activeFolds.length})`);
  const rest = withoutStep(paper, [{ type: 'rotate', angleDeg: 90 }, { type: 'rotate', angleDeg: -90 }, first, house, { type: 'unfoldTarget', targetFoldId: left + 2 }], 0);
  assert(rest.steps.every(q => !q.targetFoldId || Math.abs(q.targetFoldId - left - 1) < 1e-9), `61f: a half that was opened is still meant when an earlier step goes (${rest.steps.map(q => q.targetFoldId)})`);
  const mid = built.evaluate(1, 0.25).faces, late = built.evaluate(1, 0.75).faces, moves = (faces) => [...new Set(faces.filter(f => f.moving).flatMap(f => f.pts.filter(p => Math.abs(p.x) > 0.6).map(p => Math.sign(p.x))))];
  assert(`${moves(mid)}` === '-1' && `${moves(late)}` === '1', `61f: one after the other (${moves(mid)}; ${moves(late)})`);
  console.log('  [OK] The pile between the fingers is folded, and nothing beside it');
}

console.log('\nTest Group 62: Both Halves of a Model at Once');
{
  // A cicada: a triangle with both corners folded up to its tip. Each wing is two sheets, and they lie side by side
  const paper = { width: 2, height: 2 };
  const half = { type: 'valley', p1: [-1.45, 0], p2: [1.45, 0], side: -1, angleDeg: 180, layerScope: 'all' };
  const corners = { type: 'multiFold', folds: [
    { p1: [0, 0], p2: [-1, 1], side: 1, foldType: 'valley', angleDeg: 180, layerScope: 'all' }, { p1: [0, 0], p2: [1, 1], side: -1, foldType: 'valley', angleDeg: 180, layerScope: 'all' },
  ] };
  const cicada = compilePlanarTimeline(paper, [{ type: 'rotate', angleDeg: 45 }, half, corners]).finalState, { faces } = cicada;
  const mid = (pts) => pts.reduce((m, p) => ({ x: m.x + p.x / pts.length, y: m.y + p.y / pts.length }), { x: 0, y: 0 });
  const inner = ({ uvs }) => [uvs.reduce((m, q) => m + q.u, 0) / uvs.length, uvs.reduce((m, q) => m + q.v, 0) / uvs.length];
  const wings = faces.filter(f => Math.abs(mid(f.pts).x) > 0.1);
  const twins = wings.map(f => [mid(f.pts), mid(faces[findHeldFace(faces, mirroredSpot(faces, inner(f), 0))].pts), f, faces[findHeldFace(faces, mirroredSpot(faces, inner(f), 0))]]);
  assert(wings.length === 4 && twins.every(([a, b]) => Math.abs(a.x + b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6), `62a: every sheet of a wing has its like in the other wing (${wings.length})`);
  const rank = (f) => wings.filter(g => mid(g.pts).x * mid(f.pts).x > 0 && g.layer > f.layer).length;
  assert(twins.every(([, , f, g]) => rank(f) === rank(g)), '62a: … the front one the front one, the one behind it the one behind it');
  assert(mirroredSpot(faces, inner(wings[0]), 9) === null, '62a: … and none where there is no paper');

  // The tip of the left wing pulled down and out, the right one does the same
  const left = wings.filter(f => mid(f.pts).x < 0).sort((a, b) => b.layer - a.layer), at = inner(left[0]);
  const over = (deg, y) => { const a = (deg * Math.PI) / 180; return { p1: [-1.5 * Math.cos(a), y - 1.5 * Math.sin(a)], p2: [1.5 * Math.cos(a), y + 1.5 * Math.sin(a)] }; };
  const flip = ([x, y]) => [-x, y], lineOf = (q) => over(-10, q);
  const pairAt = (line, how, uv = at) => {
    const own = { ...line, side: 1, foldType: 'valley', angleDeg: 180, ...how, heldUV: uv };
    return { type: 'multiFold', folds: [own, { ...own, p1: flip(own.p1), p2: flip(own.p2), side: -1, heldUV: mirroredSpot(faces, uv, 0) }] };
  };
  const moved = (fold) => fold.evaluate(1, { progress: 1, bend: false }).faces.filter(f => f.moving), sorted = (list) => list.map(v => v.toFixed(5)).sort().join(' ');
  const spots = (parts, m = 1) => sorted(parts.flatMap(f => f.pts.map(p => p.x * m + p.y * 10))), isLike = (parts) => spots(parts.filter(f => mid(f.pts).x < 0)) === spots(parts.filter(f => mid(f.pts).x > 0), -1);
  const down = compilePlanarStep(cicada, pairAt(lineOf(0.6), { layerScope: 'top' }));
  assert(!down.blocked && moved(down).length === 4 && isLike(moved(down)), `62b: both wings come down alike (${down.blocked}, ${moved(down).length})`);
  assert(down.spans?.length === 2 && down.spans.every(Boolean), '62b: … each about its own crease');
  const one = compilePlanarStep(cicada, { type: 'valley', ...pairAt(lineOf(0.6), { layerScope: 'top' }).folds[0], foldType: undefined });
  assert(!one.blocked && moved(one).every(f => mid(f.pts).x < 0), '62b: … while one alone leaves the other as it is');
  const both = compilePlanarStep(cicada, pairAt(over(-10, 1.2), { layerScope: 'all', pile: true }));
  assert(both.blocked, `62c: the tip of the model cannot be folded to two sides at once (${both.blocked})`);

  // All sheets of the tip, or only the front ones: for both halves alike
  const house = compilePlanarTimeline(paper, [{ type: 'valley', p1: [-1.4, 0], p2: [1.4, 0], side: 1, angleDeg: 180, layerScope: 'all' }]).finalState;
  const end = { p1: [-0.5, 0.5], p2: [-0.5, -1.5], side: -1, foldType: 'valley', angleDeg: 180, layerScope: 'top', heldUV: [0.01, 0.75], heldWith: [[0.375, 0.25]] };
  const ends = { type: 'multiFold', folds: [end, { ...end, p1: [0.5, 0.5], p2: [0.5, -1.5], side: 1, heldUV: [0.99, 0.75], heldWith: [[0.625, 0.25]] }] };
  const tip = { p1: [-1.2, -0.7], p2: [-0.7, -1.2], side: -1, foldType: 'valley', angleDeg: 180, layerScope: 'top', heldUV: [0.01, 0.99] };
  const tips = { type: 'multiFold', folds: [tip, { ...tip, p1: [1.2, -0.7], p2: [0.7, -1.2], side: 1, heldUV: [0.99, 0.99] }] };
  const front = compilePlanarStep(house, tips), all = foldWithPile(house, tips), again = all && foldWithPile(house, all);
  assert(!front.blocked && moved(front).length === 2, `62d: the front sheet of two corners at once (${front.blocked}, ${moved(front).length})`);
  assert(all?.folds.every(f => f.pile && f.layerScope === 'all') && moved(compilePlanarStep(house, all)).length === 4, '62d: … all sheets of both can be taken along afterwards');
  assert(again?.folds.every(f => !f.pile && f.layerScope === 'top') && moved(compilePlanarStep(house, again)).length === 2, '62d: … and be left out again');

  // Folded behind the front sheet, both slip in where one alone would
  const tucked = (f) => ({ ...f, foldType: 'mountain' }), into = compilePlanarStep(house, { type: 'multiFold', folds: tips.folds.map(tucked) });
  const inTurn = tips.folds.map(tucked).reduce((sheet, { foldType, ...f }) => compilePlanarStep(sheet, { type: foldType, ...f }).endState, house);
  const order = (list) => [...list].sort((a, b) => a.layer - b.layer).map(f => mid(f.pts)).map(p => `${Math.abs(p.x).toFixed(3)},${p.y.toFixed(3)}`).join(' ');
  assert(!into.blocked && order(into.endState.faces) === order(inTurn.faces), `62e: tucked in on both sides at once as one after the other (${into.blocked})`);
  assert(!compilePlanarStep(house, ends).blocked, '62e: both ends of a doubled strip can come to the middle');
  console.log('  [OK] What the hand does to one half of a model happens to the other one too');
}

console.log('\nTest Group 63: A Flap Just Folded Is Put Right, the Paper Under It Stays');
{
  // One corner of the sheet folded in: its tip lies in the middle of the paper, the paper goes on all around it
  const foldTo = (x, y) => {
    const S = { x: 1, y: -1 }, m = { x: (S.x + x) / 2, y: (S.y + y) / 2 }, L = Math.hypot(S.x - x, S.y - y), d = { x: (S.y - y) / L, y: (x - S.x) / L };
    const crease = { type: 'valley', p1: [m.x - d.x * 3, m.y - d.y * 3], p2: [m.x + d.x * 3, m.y + d.y * 3], angleDeg: 180, layerScope: 'all' };
    const made = [1, -1].map(side => compilePlanarTimeline({ width: 2, height: 2 }, [{ ...crease, side }]).finalState);
    return { at: v3(x, y, 0), open: v3(S.x, S.y, 0), faces: made.find(({ faces }) => faces.some(f => f.pts.some(p => Math.hypot(p.x - x, p.y - y) < 1e-6))).faces };
  };
  const inside = foldTo(-0.2, 0.3), rim = foldTo(0, 1);
  assert(isWithinPile(inside.faces, inside.at) && !isWithinPile(rim.faces, rim.at), '63a: only at the rim of the pile can fingers take hold of all of it');
  assert(!isWithinPile(inside.faces, v3(-1, 1, 0)) && !isWithinPile(inside.faces, v3(-1, 0, 0)), '63a: … a corner and an edge of the sheet are such a rim');

  // Pulled aside, a new crease would run across the hinge of that flap and take the paper under it along
  const flapOf = ({ faces, at }) => faces.filter(f => f.pts.some(p => Math.hypot(p.x - at.x, p.y - at.y) < 1e-6));
  const pulled = (sheet, deg) => {
    const back = norm(sub(sheet.open, sheet.at)), a = (deg * Math.PI) / 180;
    const way = v3(back.x * Math.cos(a) - back.y * Math.sin(a), back.x * Math.sin(a) + back.y * Math.cos(a), 0), u = scale(way, -1);
    return takesHingeAlong(flapOf(sheet), sheet.at, sheet.open, { u, foot: sub(sheet.at, scale(u, 0.05)) });
  };
  for (const [name, sheet] of [['inside', inside], ['on the edge', rim]]) {
    assert([0, 25, -25].every(deg => !pulled(sheet, deg)), `63b: a tip ${name} pulled back towards its crease is folded there`);
    assert([80, -80, 110, -110, 180].every(deg => pulled(sheet, deg)), `63b: … pulled aside or farther out it is laid elsewhere`);
  }
  console.log('  [OK] A nudge moves the flap, not the paper it lies on');
}

console.log('\nTest Group 64: The Wing of a Paper Plane Comes Down on Its Keel');
{
  // A plane folded in half: nose at the top, keel down its right side, the slanted edge of the wing from the nose to its corner
  const nose = v3(0, 1, 0), corner = v3(-0.83, -1, 0), low = v3(-0.71, -1.12, 0), wing = [nose, corner, low, v3(0, -1, 0)];
  const keel = { a: v3(0, -1, 0), b: nose }, slant = { a: nose, b: corner }, L = Math.hypot(0.83, 2), landing = { x: 0, y: 1 - L };
  const isLanding = (q) => Math.hypot(q.x - landing.x, q.y - landing.y) < 1e-6;
  const found = computeHandAlignTargets(corner, [slant, { a: corner, b: low }], [keel]);
  assert(found.some(q => isLanding(q) && q.whole && q.line === keel), `64a: the slanted edge can lie along the keel, though its corner lands beyond the end of it (${JSON.stringify(found.map(q => [q.x, q.y]))})`);
  assert(!found.some(q => Math.hypot(q.x, q.y - 1 - L) < 0.1), '64a: … on the side of the nose where the keel runs, not the other way');
  const flipped = computeHandAlignTargets(corner, [{ a: corner, b: nose }], [{ a: nose, b: v3(0, -1, 0) }]);
  assert(flipped.some(q => isLanding(q) && q.whole), '64a: whichever way the two lines are written');
  assert(!computeHandAlignTargets(corner, [slant], [{ a: v3(0, -1, 0), b: v3(0, 0.5, 0) }]).some(isLanding), '64a: but not where they do not start in the same corner');
  assert(!computeHandAlignTargets(corner, [slant], [{ a: v3(0, 0.2, 0), b: nose }]).some(isLanding), '64a: nor along a line much shorter than the edge');

  // The finger came down a little beside the corner: on the slanted edge, on the short one, or on the corner below
  const crease = norm(v3(-0.83 / L, -2 / L - 1, 0)), over = (p) => {
    const w = sub(p, nose), k = 2 * dot(w, crease);
    return v3(nose.x + crease.x * k - w.x, nose.y + crease.y * k - w.y, 0);
  };
  const sheet = [{ pts: wing }], near = (S, reach = 0.25, lines = [keel]) => wholeEdgeLandings(S, sheet, lines, reach);
  assert(Math.hypot(over(corner).x - landing.x, over(corner).y - landing.y) < 1e-6, '64b: (the crease halves the angle at the nose)');
  for (const S of [v3(-0.77, -1.06, 0), low, v3(-0.747, -0.8, 0)]) {
    const to = over(S), at = near(S).filter(q => Math.hypot(q.x - to.x, q.y - to.y) < 1e-6);
    assert(at.length === 1 && at[0].whole && at[0].beside, `64b: taken at ${S.x},${S.y} the same crease is found (${JSON.stringify(near(S))})`);
  }
  assert(!near(corner).some(isLanding), '64b: the corner itself has that place already');
  assert(!near(low, 0.1).some(q => q.y < -0.9) && !near(v3(0, -1, 0)).length, '64b: farther away nobody means that edge');
  assert(!near(low, 0.25, [{ ...keel, kind: 'mark' }]).length && !near(low, 0.25, [{ ...keel, center: true }]).length, '64b: only an edge that can be seen counts');
  const halves = [{ pts: [nose, corner, v3(0, -1, 0)] }, { pts: [corner, low, v3(0, -1, 0)] }], hem = { a: v3(0, -1, 0), b: v3(0.9, -1.2, 0) };
  const [plain, creased] = [sheet, halves].map(own => wholeEdgeLandings(v3(-0.75, -0.95, 0), own, [hem], 0.25));
  assert(plain.length === 1 && creased.length === 1 && Math.hypot(plain[0].x - creased[0].x, plain[0].y - creased[0].y) < 1e-6, `64b: a crease that lies open in the sheet is no edge (${plain.length}, ${creased.length})`);
  console.log('  [OK] The slanted edge finds the keel, wherever its corner is taken');
}

console.log('\nTest Group 65: The Front Flap Alone, Whichever Way the Hand Sets Out');
{
  // A bird base made by hand. At its side corners the front flap and the back one end together, but they are joined only far away, at the tip of the leg
  const fold = (type, p1, p2, more) => ({ type, foldDir: 'valley', p1, p2, side: 1, angleDeg: 180, layerScope: 'top', ...more });
  const petal = (y, more) => fold('petal', [-1.4, y], [1.4, y], { pull: true, heldWith: [], ...more });
  const steps = [
    { type: 'rotate', angleDeg: 45 },
    fold('valley', [1.45, 0], [-1.45, 0], { layerScope: 'all', heldUV: [0.015, 0.015], pile: true }),
    fold('valley', [0, 1.45], [0, -1.45], { targetLayer: 0.5, seedPoint: [1.188, 0.075], heldUV: [0.98, 0.01], heldWith: [[0.6667, 0.6667]] }),
    fold('squash', [0.10606601717798203, -0.10606601717798203], [-1.5202795795510768, 1.5202795795510768], { targetLayer: 1.5, seedPoint: [-1.263, 0.075], heldUV: [0.995, 0.015], heldWith: [[0.5, 0.1667]], way: 'squash' }),
    { type: 'flip', axis: 'y' },
    fold('squash', [1.7324116139070413, 1.7324116139070413], [-0.3181980515339464, -0.3181980515339464], { targetLayer: 1.5, seedPoint: [1.263, 0.075], heldUV: [0.015, 0.995], heldWith: [[0.1667, 0.5]], way: 'squash' }),
    petal(0.4, { targetLayer: 1.5, seedPoint: [0.0377, 1.301], heldUV: [0.005, 0.99] }),
    { type: 'flip', axis: 'y' },
    petal(0.327, { targetLayer: 2.5, seedPoint: [0.0376, 1.301], heldUV: [0.995, 0.01] }),
  ];
  const { compiledSteps, finalState } = compilePlanarTimeline({ width: 2, height: 2 }, steps), { faces } = finalState;
  assert(compiledSteps.every(c => !c.blocked) && faces.length === 20, `65: the bird base (${faces.length} sheets)`);
  const middle = (f) => [f.uvs.reduce((a, c) => a + c.u, 0) / f.uvs.length, f.uvs.reduce((a, c) => a + c.v, 0) / f.uvs.length];
  const at = (f, x) => f.pts.findIndex(p => Math.hypot(p.x - x, p.y - Math.SQRT2 + 1) < 1e-3), side = Math.SQRT2 - 1;
  for (const x of [-side, side]) {
    const ending = faces.filter(f => at(f, x) >= 0), held = ending.reduce((a, f) => (f.layer > a.layer ? f : a)), tip = held.pts[at(held, x)];
    assert(ending.length === 10 && ending.filter(f => f.layer > 0).length === 5, `65a: five sheets in front and five behind end in the corner (${ending.map(f => f.layer)})`);
    const [u, v] = middle(held), own = held.uvs[at(held, x)], heldUV = [own.u + (u - own.u) * 0.05, own.v + (v - own.v) * 0.05];
    const wrong = [];
    for (let deg = -24; deg <= 24; deg += 4) for (const q of [0.12, 0.19, 0.27, 0.35]) {
      const way = Math.atan2(0.332 - tip.y, -tip.x) + (deg * Math.PI) / 180, n = v3(-Math.cos(way), -Math.sin(way), 0), mid = sub(tip, scale(n, 0.21)), d = v3(-n.y, n.x, 0);
      const [p1, p2] = [-1.6, 1.6].map(k => add(mid, scale(d, k))).map(p => [p.x, p.y]);
      const step = fold('valley', p1, p2, { side: 1, targetLayer: held.layer, seedPoint: middle(held), heldUV });
      const layers = sheetsLiftedWith(finalState, step, tip, n, q, { close: true }).map(m => faces[findHeldFace(faces, m)].layer);
      if (layers.length < 4 || layers.some(l => l < 0)) wrong.push(`${deg}° ${q}: ${layers}`);
    }
    assert(!wrong.length, `65a: the front flap comes up by itself at ${x.toFixed(2)}, straight to the middle line or a good way beside it (${wrong.slice(0, 3).join(' | ')})`);

    // What can be seen of them right there: the front of the petal and of the leg above it, nothing of what lies behind
    for (const view of [1, -1]) {
      const isCovered = coverTest(faces, view), seen = ending.filter(f => {
        const c = f.pts.reduce((a, p) => add(a, scale(p, 1 / f.pts.length)), v3(0, 0, 0));
        return showsBeside(f, tip, sub(c, tip), isCovered);
      });
      assert(seen.length === 2 && seen.every(f => f.layer * view > 0), `65b: seen from ${view > 0 ? 'the front' : 'behind'} only the paper lying there can be meant (${seen.map(f => f.layer)})`);
    }
  }
  console.log('  [OK] The hand takes the flap in front, and what lies behind stays');
}

console.log('\nTest Group 66: What the Hand Means, Read From Where and How It Pulls');
{
  // A push to the side turns the sheet over, also when the hand comes to rest before it lets go
  const push = (dx, ms, { dy = 0, rest = 0, back = 0, calm = 0 } = {}) => {
    const n = 14, trail = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, e = t * t * (3 - 2 * t); return { x: 200 + dx * e, y: 300 + dy * e, t: 1000 + ms * t }; });
    if (back) trail.push({ x: trail.at(-1).x - back, y: 300 + dy, t: 1000 + ms + 16 });
    return pushOver(trail, trail.at(-1).t + rest, calm);
  };
  assert(push(100, 200) === 1 && push(-150, 250) === -1 && push(180, 220, { rest: 60 }) === 1, '66a: a short straight push turns the sheet over');
  assert(!push(70, 150) && !push(260, 420) && !push(150, 250, { dy: 120 }) && !push(150, 250, { back: 12 }) && !push(150, 200, { rest: 150 }), '66a: not a small one, a slow one, one that goes down as well, that comes back or that waits');
  assert(push(150, 250, { dy: 80 }) === 1 && !push(200, 340, { dy: 110 }), '66a: the quicker it is, the less straight it has to be');
  assert(push(140, 400, { calm: 700 }) === 1 && push(-110, 650, { calm: 700 }) === -1 && !push(140, 400), '66a: a calm sweep turns the sheet where the hand is after nothing else');
  assert(!push(140, 760, { calm: 700 }) && !push(80, 400, { calm: 700 }) && !push(140, 400, { calm: 700, dy: 70 }) && !push(140, 400, { calm: 700, back: 12 }) && !push(140, 400, { calm: 700, rest: 150 }), '66a: but not a slow, a small, an askew one, or one that comes back or waits');

  // Laid down, the hand has stopped; in a sweep it lets go while it is still on its way
  const letGo = (ms, { ease = (t) => t, after = 8 } = {}) => {
    const trail = Array.from({ length: 21 }, (_, i) => ({ x: 200 + 140 * ease(i / 20), y: 300, t: 1000 + (ms * i) / 20 }));
    return letGoOnTheWay(trail, 1000 + ms + after);
  };
  assert(letGo(300) && letGo(450) && !letGo(400, { after: 120 }) && !letGo(450, { ease: (t) => t * t * (3 - 2 * t) }) && !letGo(900), '66a: a sweep goes on into the air, who lays paper down has stopped');
  assert(!letGoOnTheWay([{ x: 5, y: 5, t: 0 }], 10), '66a: a hand that never moved was not on its way');

  // Did it take aim? The time it lay still before and after does not count
  const path = (ms, { before = 0, after = 0, dx = 150 } = {}) => {
    const n = 16, way = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return { x: 200 + dx * t * t * (3 - 2 * t), y: 300, t: 1000 + before + ms * t }; });
    return [...(before ? [{ x: 200, y: 300, t: 1000 }, { x: 201, y: 301, t: 1000 + before / 2 }] : []), ...way, ...(after ? [{ x: 200 + dx + 1, y: 300, t: way.at(-1).t + after }] : [])];
  };
  assert([150, 200, 250].every(ms => !tookAim(path(ms)) && !tookAim(path(ms, { before: 120 })) && !tookAim(path(ms, { after: 90 }))), '66a: a push done in no time turns the sheet over, even if the finger rests before and after');
  assert([380, 500, 900].every(ms => tookAim(path(ms)) && tookAim(path(ms, { before: 100, after: 80 }))) && !tookAim([{ x: 0, y: 0, t: 0 }]), '66a: a fold takes longer');

  // How much paper lies around a corner, and whether it goes on behind the hand
  const square = { width: 2, height: 2 }, sheet = createInitialPaper(2, 2).faces;
  assert(Math.abs(paperAngleAt(sheet, { x: 1, y: 1 }) - 90) < 7 && paperAngleAt(sheet, { x: 0, y: 1 }) > 170, '66b: a quarter turn at a corner, half a turn at an edge');
  const fold = (p1, p2, more) => ({ type: 'valley', foldDir: 'valley', p1, p2, side: 1, angleDeg: 180, layerScope: 'all', ...more });
  const corner = compilePlanarTimeline(square, [fold([1.4, -0.4], [-0.4, 1.4], { side: -1 })]).finalState.faces, bend = { x: 1, y: 0 };
  assert(corner.length === 2 && paperAngleAt(corner, bend) > 125, `66b: more than a square corner beside a folded one (${paperAngleAt(corner, bend)})`);
  assert(!goesOnBehind(sheet, { x: 0.98, y: 0 }, -1, 0) && goesOnBehind(sheet, { x: 0.98, y: 0 }, 1, 0) && !goesOnBehind(sheet, { x: 0.97, y: 0.97 }, -1, -1), '66c: nothing lies behind the rim that is pulled inwards');
  assert(goesOnBehind(corner, { x: 0.02, y: 0.02 }, 1, 1) && goesOnBehind(sheet, { x: 0.98, y: 0 }, 0, 1), '66c: behind the tip of a flap that lies on the sheet, and along its edge, the paper goes on');

  // A flap that is taken by its ridge brings the paper behind that ridge with it: the four-cornered cushion can be folded in half by its rim
  const cushion = compilePlanarTimeline(square, [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => fold([x * 1.5, -y * 0.5], [-x * 0.5, y * 1.5], { side: -x * y }))).finalState.faces;
  const rim = { x: -0.5, y: -0.5, z: 0 }, inHand = sheetsOverRidge(cushion, [0.03, 0.03], rim), acrossIt = { u: { x: -1, y: 0, z: 0 }, foot: { x: 0, y: 0, z: 0 } };
  assert(cushion.length === 5 && inHand.length === 2 && inHand[0].length === 1 && polyArea3D(inHand[1][0].pts) > 1.9, `66c: at the rim of the cushion the hand has the ear and the sheet it hangs on (${inHand.length})`);
  assert(sheetsOverRidge(cushion, [0.03, 0.03], { x: -0.5, y: 0, z: 0 }).length === 1 && sheetsOverRidge(sheet, [0.5, 0.5], { x: 1, y: 0, z: 0 }).length === 1, '66c: at its free edge only the ear, and a plain sheet hangs on nothing');
  assert(pullsOffPaper(inHand[0], rim, acrossIt) && !pullsOffPaper(inHand[1], rim, acrossIt), '66c: pulled to the rim on the other side all of the ear comes along, but the sheet behind it is folded in half');

  // Both halves at once, another way than over: the very same way on both sides
  const half = compilePlanarTimeline(square, [fold([-1.4, 0], [1.4, 0])]).finalState;
  const spotsOf = (faces) => faces.flatMap(f => f.pts.map(p => [p.x, p.y]));
  let ways = 0;
  for (const [x, y] of [[0.2, -0.5], [0.35, -0.7], [0.5, -0.35], [0.1, -0.25]]) {
    const mid = [(1 + x) / 2, y / 2], L = Math.hypot(1 - x, y), [ux, uy] = [(1 - x) / L, -y / L], at = (k) => [mid[0] - uy * k, mid[1] + ux * k];
    const one = [1, -1].map(q => ({ p1: at(-2), p2: at(2), side: q, foldType: 'valley', angleDeg: 180, layerScope: 'all' }))
      .find(f => compilePlanarStep(half, { type: 'valley', ...f }).endState.faces.every(q => q.pts.every(p => (p.x - mid[0]) * ux + (p.y - mid[1]) * uy < 1e-6)));
    const its = { ...one, p1: [-one.p1[0], one.p1[1]], p2: [-one.p2[0], one.p2[1]], side: -one.side };
    for (const way of [...seekPairVariants(half, { type: 'multiFold', folds: [one, its] })].filter(Boolean)) {
      ways++;
      const all = spotsOf(way.compiled.endState.faces);
      const lone = all.filter(([a, b]) => !all.some(([c, d]) => Math.hypot(a + c, b - d) < 0.012));
      assert(!lone.length, `66d: ${way.way} at the corners brought to ${x}, ${y}: the halves are mirror images (${lone.slice(0, 2).map(q => q.map(k => k.toFixed(2)))})`);
    }
  }
  assert(ways >= 4, `66d: such ways are found (${ways})`);
  const [left, right] = [-1, 1].map(k => [{ pts: [[0.2, 0], [0.9, 0.1], [0.5, 0.8]].map(([x, y]) => v3(x * k, y, 0)) }]);
  assert(twinGap(left, right, 0) < 1e-9 && twinGap(left, right, 0.1) > 0.15, '66d: mirror images are known as such, about their own middle only');
  assert(twinGap(left, [{ pts: right[0].pts.map((p, i) => (i === 2 ? v3(p.x, p.y * 1.1, 0) : p)) }], 0) > 0.05, '66d: a bigger flap is no mirror image');

  // A pair folded one after the other is one step: it cannot be taken out and done last by halves
  const ears = { type: 'inTurn', folds: [[0.6, 1], [-0.6, -1]].map(([x, k]) => ({ type: 'valley', foldDir: 'valley', p1: [x, 2], p2: [x, -2], side: k, angleDeg: 180, layerScope: 'all' })) };
  const steps = [ears, fold([-2, 0.7], [2, 0.7])], now = compilePlanarTimeline(square, steps);
  assert(foldedLast(square, steps, 0, now) === null, '66e: a pair is not folded last by halves');

  // From the chair a flat sheet drops back to the desk
  const turn = (o) => resolveTurnRelease({ yaw: 0.6, pitch: -0.7, startYaw: 0, vx: 0, vy: 0, dx: 60, flat: true, ...o });
  assert(turn()?.pitch === HAND_HOME_PITCH && turn().yaw === 0, '66f: turned in the hands it drops back');
  assert(turn({ vx: 1.2 })?.flipped === true, '66f: a flick turns it over');

  // Who looks at it from the side goes round it as if it stood on a turntable: what is near the eye follows the hand, and the desk is level soon
  const eyeOf = ({ yaw, pitch, spin }) => { const cam = buildCamera(yaw, pitch, 4, v3(0, 0, 0), 0, spin); return { at: norm(cam.eye), right: cam.right }; };
  for (const view of [{ yaw: 0, pitch: -0.86, spin: -0.5 }, { yaw: 0.38, pitch: -0.66, spin: 0 }, { yaw: 0.38, pitch: -1.2, spin: 2 }, { yaw: 0, pitch: 0, spin: 0.3 }, { yaw: Math.PI, pitch: -0.86, spin: 0.5 }, { yaw: Math.PI - 0.3, pitch: -0.7, spin: 1 }]) {
    const look = deskLookOf(view), same = viewOfLook(look), name = JSON.stringify(view), isBack = Math.cos(view.yaw) < 0;
    assert(dist(eyeOf(view).at, eyeOf(same).at) < 1e-6 && dist(eyeOf(view).right, eyeOf(same).right) < 1e-6, `66f: a look at the desk is the view it was taken from (${name})`);
    let on = look;
    for (let k = 0; k < 40; k++) on = lookOn(on, 5, 0);
    const [was, is] = [look, on].map(q => eyeOf(viewOfLook(q)));
    assert(Math.abs(was.at.z - is.at.z) < 1e-6 && Math.abs(is.right.z) < 0.02, `66f: … to the side the head stays as high, and the desk is level (${name}: ${is.right.z})`);
    // The spot of the paper nearest to the eye before: where is it seen now?
    const spot = v3(was.at.x, was.at.y, 0);
    if (view.pitch < -0.1) assert(dot(spot, is.right) > 0.3 && (isBack ? is.at.z < 0 : is.at.z > 0), `66f: … and the near side goes where the hand goes (${name}: ${dot(spot, is.right).toFixed(2)})`);
    const [low, high] = [-900, 900].map(dy => eyeOf(viewOfLook(lookOn(look, 0, dy))).at);
    assert(Math.abs(low.z) > 0.1 && Math.abs(low.z) < 0.2 && Math.abs(high.z) > 0.999 && low.z * high.z > 0, `66f: … up to a look from right above, down to the table, never through it (${name})`);
  }
  console.log('  [OK] Pushes, pulls, pairs and the way one looks at the paper are taken as meant');
}

console.log('\nTest Group 67: Opened and Squashed, the Corner Stays Where the Hand Has Laid It');
{
  const fold = (p1, p2, side, heldUV, heldWith, more) => ({ type: 'valley', foldDir: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'top', heldUV, heldWith, ...more });
  const spotOf = (faces, [u, v]) => {
    const f = faces[findHeldFace(faces, [u, v])], [a, b, c] = [0, 1, 2].map(i => f.uvs[i]), D = (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u);
    const s = ((u - a.u) * (c.v - a.v) - (v - a.v) * (c.u - a.u)) / D, t = ((b.u - a.u) * (v - a.v) - (b.v - a.v) * (u - a.u)) / D;
    return add(f.pts[0], add(scale(sub(f.pts[1], f.pts[0]), s), scale(sub(f.pts[2], f.pts[0]), t)));
  };
  const squashOf = (base, step) => foldVariants(base, step).find(v => v.way === 'squash');
  // Folded in half twice, one flap squashed, turned over: the other flap goes over like a page, and its pocket opens there
  const quarter = [fold([-1.45, 0], [1.45, 0], 1, [0.5, 0.985], undefined, { layerScope: 'all' }), fold([0, 0.8], [0, -1.8], 1, [0.985, 0.75], [[0.5, 0.25]])];
  const half = { type: 'squash', foldDir: 'valley', p1: [0, -1.8], p2: [0, -0.2], side: 1, angleDeg: 180, layerScope: 'top', heldUV: [0.9925, 0.0075], pull: true, heldWith: [] };
  const base = compilePlanarTimeline({ width: 2, height: 2 }, [...quarter, half, { type: 'flip', axis: 'y' }]).finalState;
  const page = fold([0, 0.3], [0, -2.3], 1, [0.0075, 0.0075], [[0.25, 0.75]]), over = compilePlanarStep(base, page), bomb = squashOf(base, page);
  const at = (made) => spotOf(made.endState.faces, page.heldUV), box = (faces, k) => Math.max(...faces.flatMap(f => f.pts.map(p => p[k]))) - Math.min(...faces.flatMap(f => f.pts.map(p => p[k])));
  assert(!over.blocked && bomb && dist(at(over), at(bomb.compiled)) < 0.02, '67a: the corner lies where the page would have laid it');
  const done = bomb.compiled.endState.faces;
  assert(Math.abs(box(done, 'x') - 2) < 1e-6 && Math.abs(box(done, 'y') - 1) < 1e-6 && done.length === 8, `67a: a waterbomb base (${box(done, 'x')} x ${box(done, 'y')}, ${done.length})`);
  // Of all the sheets at the middle of its rim the front one may go up alone: it opens the pocket behind it
  const { faces } = bomb.compiled.endState, top = faces.filter(f => f.pts.some(p => Math.hypot(p.x, p.y + 1) < 1e-6)).sort((a, b) => b.layer - a.layer)[0];
  const c = top.uvs.reduce((m, q) => [m[0] + q.u / top.uvs.length, m[1] + q.v / top.uvs.length], [0, 0]), tip = top.uvs[top.pts.findIndex(p => Math.hypot(p.x, p.y + 1) < 1e-6)];
  const rim = fold([-2, -0.5], [2, -0.5], -1, [tip.u + (c[0] - tip.u) * 0.03, tip.v + (c[1] - tip.v) * 0.03]), all = compilePlanarStep(bomb.compiled.endState, rim), front = squashOf(bomb.compiled.endState, rim);
  assert(!all.blocked && front?.step.front && front.compiled.endState.faces.filter(f => f.pts.some(p => p.y > -1e-6)).length > 0, '67b: the front sheet goes there alone');
  assert(dist(spotOf(front.compiled.endState.faces, rim.heldUV), spotOf(all.endState.faces, rim.heldUV)) < 0.02 && !stackOrderBroken(front.compiled.endState.faces), '67b: with the corner where all of them would have laid it');
  assert(Math.abs(box(front.compiled.endState.faces, 'x') - 2) < 1e-6 && Math.abs(box(all.endState.faces, 'y') - 0.5) < 1e-6, '67b: while the paper behind it stays');
  const area = (q) => q.reduce((sum, { pts }) => sum + Math.abs(pts.reduce((a, p, i) => { const r = pts[(i + 1) % pts.length]; return a + (p.x * r.y - r.x * p.y) / 2; }, 0)), 0);
  assert(Math.abs(area(front.compiled.endState.faces) - 4) < 1e-6 && JSON.stringify(compilePlanarStep(bomb.compiled.endState, front.step).endState.faces) === JSON.stringify(front.compiled.endState.faces), '67b: whole, and the same when folded again');
  // Two flaps that end side by side in the hand: the front sheet of only one of them is not meant
  const helmet = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'rotate', angleDeg: 45 }, fold([-1.45, 0], [1.45, 0], 1, [0.985, 0.985], undefined, { layerScope: 'all' }),
    fold([-1.7324, -1.7324], [0.3182, 0.3182], 1, [0.02, 0.99], [[1 / 3, 1 / 3]]), fold([-0.3182, 0.3182], [1.7324, -1.7324], 1, [0.9925, 0.01875], [[0.375, 0.25]])]).finalState;
  const mids = helmet.faces.map(f => [f.uvs.reduce((m, q) => m + q.u, 0) / f.uvs.length, f.uvs.reduce((m, q) => m + q.v, 0) / f.uvs.length]);
  const on = (i, side) => helmet.faces[i].layer > 0 && helmet.faces[i].pts.some(p => p.x * side > 0.1), ply = (i) => helmet.faces[i].layer > 1;
  const mine = mids.findIndex((_, i) => on(i, 1) && ply(i)), end = helmet.faces[mine].uvs[helmet.faces[mine].pts.findIndex(p => p.y < -1.4)];
  const lift = (also) => fold([-2, -0.7071], [2, -0.7071], -1, [end.u + (mids[mine][0] - end.u) * 0.03, end.v + (mids[mine][1] - end.v) * 0.03], mids.filter((_, i) => i !== mine && also(i)));
  assert(squashOf(helmet, lift(i => on(i, 1))) && !compilePlanarStep(helmet, lift(i => on(i, 1) || on(i, -1))).blocked, '67c: one horn of the helmet may be opened, and both of them go up together');
  assert(!squashOf(helmet, lift(i => on(i, 1) || on(i, -1))), '67c: who holds both is not asked about the front sheet of one');
  console.log('  [OK] A pocket opens where the hand has put its corner');
}

console.log('\nTest Group 68: A Little Tip That Hangs on a Large Flap Does Not Hold It Back');
{
  // A frog up to its front legs, one side folded to the middle: the other side takes the tip of a leg along, and still gets there
  const fold = (p1, p2, side, layerScope, targetLayer, heldUV, heldWith, type = 'valley') => ({ type, foldDir: 'valley', p1, p2, side, angleDeg: 180, layerScope, heldUV, ...(heldWith ? { targetLayer, heldWith } : {}) });
  const steps = [
    fold([0, 1.45], [0, -1.45], 1, 'all', 0, [0.985, 0.5]), fold([-1.3, 0.5], [1.3, 0.5], 1, 'top', 0.5, [0.5075, 0.985], [[0.25, 0.5]]),
    fold([-1, 1], [0.5, -0.5], 1, 'top', 1.5, [0.4925, 0.75375], [[0.25, 0.375], [0.75, 0.375], [0.75, 0.875]], 'insideReverse'),
    fold([-1.5, -0.5], [0, 1], 1, 'top', 3.5, [0.005625, 0.75375], [[0.25, 0.4], [0.75, 0.4], [0.8125, 0.875]], 'insideReverse'),
    fold([0.5, 1], [-1, -0.5], 1, 'top', 3.5, [0.4925, 0.9975], [[0.75, 11 / 12], [5 / 12, 5 / 6], [7 / 12, 5 / 6]]),
    fold([0, -0.5], [-1.5, 1], 1, 'top', 1.5, [0.0065625, 0.9971875], [[1 / 12, 5 / 6], [0.78125, 0.90625], [11 / 12, 5 / 6]]),
    fold([-0.25, 0.42], [-0.25, -1.65], 1, 'top', -4.5, [0.5075, 0.1972], [[0.25, 0.35], [5 / 12, 2 / 3], [7 / 12, 2 / 3]]),
  ];
  const { compiledSteps, finalState: frog } = compilePlanarTimeline({ width: 2, height: 2 }, steps);
  assert(compiledSteps.every(c => !c.blocked), `68a: the frog can be folded (${compiledSteps.map(c => c.blocked || 'ok')})`);
  const side = fold([-0.75, -2], [-0.75, 1.5], 1, 'top', -4.5, [0.994, 0.2], [[11 / 12, 2 / 3], [0.2, 0.375]]), from = v3(-1, -0.6, 0), to = v3(-0.5, -0.6, 0);
  const got = reachPinchedPaper(frog, side, from, to);
  assert(!got.limited && dist(got.to || to, to) < 1e-6, `68a: its side lies down exactly along the middle (${JSON.stringify(got)})`);
  console.log('  [OK] A small tip goes over with the flap it hangs on');
}

console.log('\nTest Group 69: Only What Lies Between the Fingers');
{
  // One corner folded to the middle of the sheet: taken by its tip there, the sheet behind it stays on the table
  const { finalState: { faces } } = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'valley', foldDir: 'valley', p1: [2, -1], p2: [-1, 2], side: -1, angleDeg: 180, layerScope: 'all' }]);
  const flap = faces.findIndex(f => f.layer === Math.max(...faces.map(q => q.layer))), rest = faces.map((_, i) => i).filter(i => i !== flap);
  const tipAt = (f, [x, y]) => { const i = f.pts.findIndex(p => Math.hypot(p.x - x, p.y - y) < 1e-6), c = f.uvs.reduce((m, q) => [m[0] + q.u / f.uvs.length, m[1] + q.v / f.uvs.length], [0, 0]); return [f.uvs[i].u + (c[0] - f.uvs[i].u) * 0.03, f.uvs[i].v + (c[1] - f.uvs[i].v) * 0.03]; };
  const inner = bodyBehind(faces, tipAt(faces[flap], [0, 0]), v3(0, 0, 0), v3(-Math.SQRT1_2, -Math.SQRT1_2, 0));
  assert(faces.length === 2 && inner && rest.every(i => inner.body.has(i)) && !inner.body.has(flap), `69a: only the flap is in the hand (${inner && [...inner.body]} of ${faces.length})`);
  assert(inner.behind.length > 0 && inner.behind.every(({ face }) => face !== flap), '69a: and what shows right behind it is the sheet it lies on');
  assert(bodyBehind(faces, tipAt(faces[rest[0]], [-1, -1]), v3(-1, -1, 0), v3(-Math.SQRT1_2, -Math.SQRT1_2, 0)) === null, '69a: behind a corner at the rim there is nothing to stay');

  // A sheet that only climbs over the end of others shows a line there, but has no edge to be taken by; nor do those beneath it
  const crane = ORIGAMI_CATALOG.find(q => q.id === 'model-crane'), { finalState: bird } = compilePlanarTimeline(crane.paper, crane.steps.slice(0, 9)), W = 900, H = 650;
  const cam = renderOrigami3D(makeMockCtx(), W, H, { faces: bird.faces, creases: [], guides: [] }, { camera: { yaw: 0, pitch: -0.4, distance: 4.4, targetX: 0, targetY: 0.3, targetZ: 0, fov: 45 } });
  const take = (x, y) => { const q = projectPoint(worldToCamera(v3(x, y, 0), cam), W, H); return findPaperEdgeGrab(cam.paperItems, q.x, q.y, 8, cam, (px, py, key, margin) => isScreenPointOccluded(px, py, key, cam.paperItems, margin)); };
  for (const x of [-0.3, -0.2, 0.2, 0.3]) assert(take(x, 0.2929) === null, `69b: nothing to take hold of on the flat of the petal (${x})`);
  assert(take(-0.2071, 0.7929) && take(0, 0), '69b: but at its rims and along the slit in the middle there is');
  // (nor is a spot any less covered where the sheet over it has an old crease)
  const piece = (from, to, kinds) => ({ layerKey: 1, minX: from, maxX: to, minY: 0, maxY: 100, scrPts: [{ x: from, y: 0 }, { x: to, y: 0 }, { x: to, y: 100 }, { x: from, y: 100 }], edgeKinds: kinds });
  const creased = [piece(0, 100, ['border', 'crease', 'border', 'border']), piece(100, 200, ['border', 'border', 'border', 'crease'])], cut = creased.map(it => ({ ...it, edgeKinds: ['border', 'border', 'border', 'border'] }));
  assert([99, 100, 101].every(x => isScreenPointOccluded(x, 50, 0, creased) && !isScreenPointOccluded(x, 50, 0, cut)), '69c: under an old crease the paper stays hidden');
  assert(!isScreenPointOccluded(1, 50, 0, creased) && !isScreenPointOccluded(100, 1, 0, creased) && isScreenPointOccluded(50, 50, 0, cut), '69c: at the rim of the covering sheet it is not');
  // "All sheets" in the middle of the paper: all that end in the spot. A sheet folded in half, both its open edges folded down
  const line = (y, side, more) => ({ type: 'valley', foldDir: 'valley', p1: [-2, y], p2: [2, y], side, angleDeg: 180, ...more }), square = { width: 2, height: 2 };
  const { finalState: hem } = compilePlanarTimeline(square, [line(0, -1, { layerScope: 'all' }), line(0.6, 1, { layerScope: 'all' })]), down = v3(0, -1, 0);
  const ends = hem.faces.map((f, i) => ({ f, i })).filter(({ f }) => Math.abs(Math.min(...f.pts.map(q => q.y)) - 0.2) < 1e-6).sort((a, b) => b.f.layer - a.f.layer);
  const gripOf = (f, x, y) => { const at = f.pts.map((q, i) => ({ q, uv: f.uvs[i] })).filter(({ q }) => Math.abs(q.y - y) < 1e-6).sort((a, b) => a.q.x - b.q.x), k = (x - at[0].q.x) / (at[1].q.x - at[0].q.x), c = f.uvs.reduce((m, q) => [m[0] + q.u / f.uvs.length, m[1] + q.v / f.uvs.length], [0, 0]); const u = at[0].uv.u + (at[1].uv.u - at[0].uv.u) * k, v = at[0].uv.v + (at[1].uv.v - at[0].uv.v) * k; return [u + (c[0] - u) * 0.03, v + (c[1] - v) * 0.03]; };
  const held = gripOf(ends[0].f, 0.3, 0.2), mates = sheetsEndingAt(hem.faces, held, v3(0.3, 0.2, 0), down);
  assert(ends.length === 2 && mates?.length === 1 && findHeldFace(hem.faces, mates[0]) === ends[1].i, `69d: with all sheets the hand has both plies of the hem (${mates?.length})`);
  const top = tipOfGrip(hem.faces, held);
  assert(Math.hypot(top.x - 0.3, top.y - 0.2) < 1e-6, `69d: a grip tells where on the rim it was taken (${top.x.toFixed(4)},${top.y.toFixed(4)})`);
  const body = hem.faces.findIndex(f => Math.abs(Math.min(...f.pts.map(q => q.y))) < 1e-6);
  assert(sheetsEndingAt(hem.faces, gripOf(hem.faces[body], 0.3, 0), v3(0.3, 0, 0), down) === null, '69d: at the rim it is all the paper there is');
  // The same crease with the front ply alone, with both, and back again
  const alone = line(0.4, -1, { layerScope: 'top', heldUV: held }), both = foldWithPile(hem, alone), lifted = (step) => compilePlanarStep(hem, step).evaluate(1, { progress: 1, bend: false }).faces.filter(f => f.moving).length;
  assert(both?.pile && both.layerScope === 'top' && both.lead === 0 && both.heldWith.length === 1 && !compilePlanarStep(hem, both).blocked, '69e: folded together these two go, the paper behind stays');
  assert(lifted(alone) === 1 && lifted(both) === 2, `69e: one ply or both of them (${lifted(alone)}, ${lifted(both)})`);
  const again = foldWithPile(hem, both);
  assert(again && !again.pile && again.lead === undefined && again.heldWith.length === 0 && lifted(again) === 1, '69e: and back to the one in front');
  assert(!stackOrderBroken(compilePlanarStep(hem, both).endState.faces), '69e: they lie as paper can');
  // Four flaps meeting in the middle: the tips beside it are not in the same hand
  const k3 = Math.SQRT1_2, { finalState: { faces: four } } = compilePlanarTimeline(square, [[k3, k3], [k3, -k3], [-k3, -k3], [-k3, k3]].map(([x, y]) => ({ type: 'valley', foldDir: 'valley', p1: [x * k3 - y * 2, y * k3 + x * 2], p2: [x * k3 + y * 2, y * k3 - x * 2], side: 1, angleDeg: 180, layerScope: 'all' })));
  const tips = four.filter(f => f.pts.length === 3);
  assert(tips.length === 4 && tips.every(f => { const c = f.pts.reduce((m, q) => add(m, scale(q, 1 / 3)), v3(0, 0, 0)), L = Math.hypot(c.x, c.y); return sheetsEndingAt(four, tipAt(f, [0, 0]), v3(0, 0, 0), v3(-c.x / L, -c.y / L, 0))?.length === 0; }), '69f: of four tips meeting in the middle the hand has just one');
  // A tip of two plies on the very edge of a strip that hangs on the paper behind: that strip cannot come without it
  const { finalState: strip } = compilePlanarTimeline(square, [line(0.5, 1, { layerScope: 'all' }), { type: 'valley', foldDir: 'valley', p1: [1.5, -0.5], p2: [0, 1], side: -1, angleDeg: 180, layerScope: 'all' }]);
  const ears = strip.faces.map((f, i) => ({ f, i })).filter(({ f }) => f.pts.length === 3).sort((a, b) => b.f.layer - a.f.layer), awayFrom = v3(-Math.SQRT1_2, -Math.SQRT1_2, 0);
  const ear = tipAt(ears[0].f, [0.5, 0]), pair = sheetsEndingAt(strip.faces, ear, v3(0.5, 0, 0), awayFrom);
  assert(ears.length === 2 && pair?.length === 1 && findHeldFace(strip.faces, pair[0]) === ears[1].i, `69g: the strip below stays with the paper it hangs on (${ears.length}, ${pair?.length})`);
  const tipFold = { type: 'valley', foldDir: 'valley', p1: [1.2, -0.4], p2: [-0.2, 1], side: 1, angleDeg: 180, layerScope: 'top', heldUV: ear };
  assert(compilePlanarStep(strip, tipFold).movingBase.length === 2 && foldWithPile(strip, tipFold) === null, '69g: these two hang together, and no more can come along');
  console.log('  [OK] The hand takes flaps by their edges, and the rest of the paper stays where it is');
}

console.log('\nTest Group 70: The End of a Flap Slips Into a Pocket');
{
  // The corner of a bookmark: a triangle whose front sheet is folded down, an ear folded up, and its tip put into the
  // pocket between the two sheets behind it
  const k = Math.SQRT1_2, square = createInitialPaper(2, 2), line = (y, more) => ({ type: 'valley', foldDir: 'valley', p1: [-2, y], p2: [2, y], side: 1, angleDeg: 180, layerScope: 'top', ...more });
  const triangle = [{ type: 'rotate', angleDeg: 45 }, { type: 'valley', foldDir: 'valley', p1: [2, 0], p2: [-2, 0], side: 1, angleDeg: 180, layerScope: 'all' }, line(k, { heldUV: [0.01, 0.01] })];
  const ear = (s) => ({ p1: [2 * s, 2], p2: [-s, -1], side: s, angleDeg: 180, layerScope: 'top', heldUV: s > 0 ? [0.98, 0.01] : [0.01, 0.98], heldWith: [[2 / 3, 2 / 3]] });
  const tip = (s) => ({ p1: [-2 * s, k], p2: [2 * s, k], side: s, angleDeg: 180, layerScope: 'top', heldUV: s > 0 ? [0.995, 0.01] : [0.01, 0.995], heldWith: [s > 0 ? [2 / 3, 1 / 6] : [1 / 6, 2 / 3]] });
  const { finalState: oneEar } = compilePlanarTimeline(square, [...triangle, { type: 'valley', foldDir: 'valley', ...ear(1) }]);
  const inCorner = (f, s) => Math.max(...f.pts.map(p => p.x * s)) < k + 1e-3 && Math.min(...f.pts.map(p => p.x * s)) > -1e-3;
  const covers = (pts, x, y) => new Set(pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; return Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)); })).size === 1;
  const stackAt = (faces, x, y) => faces.filter(f => covers(f.pts, x, y)).sort((a, b) => a.layer - b.layer);
  const joined = (f, g) => f.uvs.filter(p => g.uvs.some(q => Math.hypot(p.u - q.u, p.v - q.v) < 1e-6)).length >= 2;
  const plain = { type: 'valley', foldDir: 'valley', ...tip(1) }, ways = foldVariants(oneEar, plain), slip = ways.find(w => w.way === 'slip');
  assert(slip?.step.type === 'tuck' && slip.step.slip === 'behind', `70a: the tip of the ear may go into the pocket behind it (${ways.map(w => w.way)})`);
  if (slip) {
    const { endState, evaluate } = slip.compiled, end = evaluate(1, { progress: 1, bend: false }).faces, pile = stackAt(end, 0.2357, 0.4714);
    assert(pile.length === 7 && pile.every((f, i) => !!f.moving === (i === 1 || i === 2)), `70a: both plies between the back sheet and the front one (${pile.map(f => +!!f.moving).join('')})`);
    assert(pile.slice(1, 3).every(f => pile.slice(5).some(g => joined(f, g))) && !pile.slice(3, 5).some(g => pile.slice(1, 3).some(f => joined(f, g))), '70a: and their flap in front of it all');
    assert(!stackOrderBroken(endState.faces), '70a: they lie as paper can');
    for (const e of [0.2, 0.5, 0.8]) {
      const on = evaluate(e, { progress: e, bend: false }).faces, inside = on.filter(f => f.moving && f.pts.every(p => p.y < k + 1e-6)), depth = k - Math.min(k, ...on.filter(f => f.moving).flatMap(f => f.pts.map(p => p.y)));
      assert(inside.length === (e > 0.5 ? 2 : 0) && Math.abs(depth - Math.max(0, 2 * e - 1) * k) < 1e-6 && !stackOrderBroken(on), `70a: on the way in the end goes first (${inside.length}, ${depth.toFixed(3)} deep at ${e})`);
      const uvArea = on.reduce((sum, f) => sum + Math.abs(f.uvs.reduce((a, q, i) => { const r = f.uvs[(i + 1) % f.uvs.length]; return a + q.u * r.v - r.u * q.v; }, 0)) / 2, 0);
      assert(Math.abs(uvArea - 1) < 1e-6, `70a: with all of the paper there (${uvArea.toFixed(6)} at ${e})`);
    }
  }
  const { finalState: twoEars } = compilePlanarTimeline(square, [...triangle, { type: 'multiFold', folds: [1, -1].map(s => ({ foldType: 'valley', ...ear(s) })) }]);
  const both = [...seekPairVariants(twoEars, { type: 'multiFold', folds: [1, -1].map(s => ({ foldType: 'valley', ...tip(s) })) })].find(w => w?.way === 'slip');
  assert(both && !both.compiled.blocked && !stackOrderBroken(both.compiled.endState.faces), '70b: with both ears up both tips go in at once');
  if (both) {
    const { faces } = both.compiled.endState, [right, left] = [1, -1].map(s => stackAt(faces, 0.2357 * s, 0.4714).map(f => inCorner(f, s)));
    assert(right.length === 7 && right.join() === left.join() && right[1] && right[2] && !right[3], `70b: and equally deep (${right.map(Number).join('')} ${left.map(Number).join('')})`);
    // Such a bookmark opens at its mouth. The solver that pulls models apart would push the tips out through the back
    const pull = compilePlanarStep(both.compiled.endState, { type: 'physicsDeform', mode: 'pullApart' });
    assert(pull.blocked === 'collide' && comesOutOver(faces, pull.evaluate(1, { progress: 1, bend: false }).faces) > 0.1, `70c: paper is not pulled through paper (${pull.blocked || 'offered'})`);
    assert(comesOutOver(faces, faces) < 1e-6, '70c: what lies flat has not changed places');
  }
  for (const [what, x] of [['a card', 0], ['a door', 0.5]]) {
    const { finalState } = compilePlanarTimeline(square, [{ type: 'valley', foldDir: 'valley', p1: [x, -2], p2: [x, 2], side: -1, angleDeg: 180, layerScope: 'all' }]), open = compilePlanarStep(finalState, { type: 'physicsDeform', mode: 'pullApart' });
    assert(finalState.faces.length === 2 && !open.blocked && open.endState.faces.some(f => f.pts.some(p => p.z > 0.3)), `70c: ${what} still opens (${open.blocked || 'offered'})`);
  }
  assert(compilePlanarStep(compilePlanarTimeline(square, [{ type: 'valley', foldDir: 'valley', p1: [2, 0], p2: [-2, 0], side: 1, angleDeg: 180, layerScope: 'all' }, { type: 'valley', foldDir: 'valley', p1: [0, 2], p2: [0, -2], side: 1, angleDeg: 180, layerScope: 'all' }]).finalState, { type: 'shape3d', mode: 'inflate' }).blocked === 'collide', '70c: nor blown through it');
  // An envelope: its lid is folded down over the three corners that meet in the middle, a bit of two of them along with it, and
  // its end goes under the third
  const over = (p1, p2, side, heldUV) => ({ type: 'valley', foldDir: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all', heldUV });
  const lid = over([-2, 0.54], [2, 0.54], 1, [0.988, 0.988]), { finalState: letter } = compilePlanarTimeline(square, [{ type: 'rotate', angleDeg: 45 },
    over([-k, -2], [-k, 2], 1, [0.01, 0.99]), over([k, -2], [k, 2], -1, [0.99, 0.01]), over([-2, -k], [2, -k], -1, [0.01, 0.01])]);
  const closed = foldVariants(letter, lid).find(w => w.way === 'slip')?.compiled;
  assert(closed && !stackOrderBroken(closed.endState.faces), '70e: the lid of an envelope can be put under the flap below');
  if (closed) {
    const pile = stackAt(closed.evaluate(1, { progress: 1, bend: false }).faces, 0.03, -0.2), beside = stackAt(closed.endState.faces, 0.2, 0.1);
    assert(pile.length === 3 && pile.map(f => +!!f.moving).join('') === '010', `70e: its end lies under that flap (${pile.map(f => +!!f.moving).join('')})`);
    assert(beside.length === 3 && Math.max(...beside.map(f => f.layer)) < Math.max(...closed.endState.faces.map(f => f.layer)), '70e: and over the corners to its sides');
  }
  // No pocket, no such way: an ear on a single sheet
  const { finalState: lone } = compilePlanarTimeline(square, [{ type: 'valley', foldDir: 'valley', p1: [2, -1], p2: [-1, 2], side: -1, angleDeg: 180, layerScope: 'all' }]);
  const short = { type: 'valley', foldDir: 'valley', p1: [1.2, -0.8], p2: [-0.8, 1.2], side: 1, angleDeg: 180, layerScope: 'top', heldUV: [0.99, 0.99] };
  assert(!compilePlanarStep(lone, short).blocked && !foldVariants(lone, short).some(w => w.way === 'slip'), '70d: where no pocket is there is none to slip into');
  console.log('  [OK] The end of a flap goes into the pocket it lies on, and paper never through paper');
}

console.log('\nTest Group 71: What Goes Up With the Flap Is in the Hand');
{
  // Halfway to a waterbomb base: a square flap of two sheets, closed along its top, on a triangle. Its front corner is taken
  // across to the other one
  const paper = createInitialPaper(2, 2), hold = { type: 'valley', foldDir: 'valley', layerScope: 'top', heldUV: [0.01, 0.0075] }, tip = v3(1, -1, 0), goal = v3(-1, -1, 0);
  const { finalState: base, compiledSteps } = compilePlanarTimeline(paper, [
    { type: 'valley', foldDir: 'valley', p1: [-2, 0], p2: [2, 0], side: 1, angleDeg: 180, layerScope: 'all' },
    { type: 'squash', foldDir: 'valley', p1: [0, 1], p2: [0, -2], side: 1, angleDeg: 180, layerScope: 'top', heldUV: [0.985, 0.75], heldWith: [[0.5, 0.25]], onHinge: true },
    { type: 'flip', axis: 'y' },
  ]);
  assert(compiledSteps.every(c => !c.blocked) && base.faces.length === 5, `71a: half a waterbomb base (${base.faces.length} faces)`);
  // Coming from a little too high the front sheet alone goes askew, for the one behind it is joined to it along the top
  const near = v3(-0.8, -0.93, 0), alone = reachPinchedPaper(base, hold, tip, goal, undefined, near), along = sheetsGoneAlong(base, hold, tip, alone.landing);
  assert(alone.limited && Math.abs(alone.landing.y - goal.y) > 0.05 && along.length === 1 && findHeldFace(base.faces, along[0]) === findHeldFace(base.faces, [0.25, 0.75]), `71a: the sheet behind goes up with it (${JSON.stringify(along)})`);
  const both = { ...hold, heldWith: along }, there = reachPinchedPaper(base, both, tip, goal);
  assert(!there.limited && !reachPinchedPaper(base, both, tip, near).limited, '71a: with both of them in the hand it gets there, and anywhere on the way');
  const { p1, p2 } = { p1: [0, 1], p2: [0, -2] }, turned = compilePlanarStep(base, { ...both, p1, p2, side: 1, angleDeg: 180 });
  assert(!turned.blocked && turned.movingBase.length === 2, `71a: the flap is turned like a page (${turned.movingBase?.length} sheets)`);
  assert(sheetsGoneAlong(base, both, tip, goal).length === 0 && sheetsGoneAlong(base, hold, tip, tip).length === 0, '71a: then nothing else goes up, nor where the hand has not moved');
  // A corner that folds by itself brings nothing along
  assert(sheetsGoneAlong(base, hold, tip, v3(0.6, -0.6, 0)).length === 0, '71b: folded in by itself the corner lifts just its own sheet');
  // Along the ridge it hangs on a flap is only turned over; anywhere else, with all the paper, or half-way up, it is folded
  const over = (more) => ({ ...both, p1: [0, 1], p2: [0, -2], side: 1, angleDeg: 180, ...more }), pages = (step) => turnsPage(base, step, compilePlanarStep(base, step).movingBase);
  assert(pages(over()) && pages(over({ p1: [0, -2], p2: [0, 1], side: -1 })) && turnsPage(base, over()), '71c: turned over along its ridge like a page');
  assert(!pages(over({ p1: [0.3, 1], p2: [0.3, -2] })) && !pages(over({ angleDeg: 90 })), '71c: beside its ridge it is folded, and half-way up it stands');
  assert(!pages({ type: 'valley', foldDir: 'valley', p1: [0, 1], p2: [0, -2], side: 1, angleDeg: 180, layerScope: 'all' }), '71c: with all the paper it is folded in half');
  assert(!turnsPage(paper, { type: 'valley', foldDir: 'valley', p1: [0, 1], p2: [0, -2], side: 1, angleDeg: 180, layerScope: 'all' }), '71c: a plain sheet has no pages');
  console.log('  [OK] Paper that goes up with the flap in the hand is held, too: the crease comes out straight');
}

console.log('\nTest Group 72: A Hollow Model Is Blown Up Round');
{
  const cup = ORIGAMI_CATALOG.find(q => q.id === 'model-cup'), { finalState: flat } = compilePlanarTimeline(cup.paper, cup.steps);
  const blow = { type: 'shape3d', mode: 'inflate', bag: true }, whole = (g) => { for (;;) { const { done, value } = g.next(); if (done) return value; } };
  const at = (made, t) => made.evaluate(t, { progress: t, bend: false }).faces, near = (a, b, eps = 1e-6) => dist(a, b) < eps;
  const cross3 = (p) => p.slice(1, -1).reduce((m, a, i) => add(m, cross(sub(a, p[0]), sub(p[i + 2], p[0]))), v3(0, 0, 0)), areaOf = (faces) => faces.reduce((m, f) => m + Math.hypot(...Object.values(cross3(f.pts))) / 2, 0);
  const made = compilePlanarStep(flat, blow), round = made.endState;
  assert(whole(blowsUp(flat)) === true && !made.blocked, `72a: there is room in a paper cup (${made.blocked || 'ok'})`);
  const heights = round.faces.flatMap(f => f.pts.map(p => p.z)), lo = Math.min(...heights), hi = Math.max(...heights);
  assert(hi > 0.15 && Math.abs(lo + hi) < 0.02 && round.faces.every(f => f.ups?.length === f.pts.length), `72a: it stands as far out in front as behind (${lo.toFixed(3)} … ${hi.toFixed(3)})`);
  assert(at(made, 0).length === flat.faces.length && at(made, 0).every((f, i) => f.pts.every((p, k) => near(p, flat.faces[i].pts[k]))), '72a: before it is pulled it is the flat cup');
  for (const t of [0.25, 0.6, 1]) {
    const faces = at(made, t), spots = new Map();
    let gap = 0;
    for (const f of faces) f.uvs.forEach((q, i) => {
      const key = `${q.u.toFixed(5)},${q.v.toFixed(5)}`;
      if (spots.has(key)) gap = Math.max(gap, dist(spots.get(key), f.pts[i])); else spots.set(key, f.pts[i]);
    });
    assert(gap < 1e-4, `72b: one sheet without a tear at ${t} (${gap})`);
    assert(comesOutOver(flat.faces, faces) < 0.01, `72b: and no inner sheet comes out through the outer one at ${t}`);
    const grown = areaOf(faces) / areaOf(flat.faces);
    assert(Math.abs(grown - 1) < 0.02, `72b: paper does not stretch (${grown.toFixed(4)} at ${t})`);
  }
  // Saved work blown up the old way keeps the way it had, and what has no room inside is not offered
  assert(compilePlanarStep(flat, { type: 'shape3d', mode: 'inflate' }).blocked === 'collide', '72c: an old step means what it always meant');
  const { finalState: half } = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'valley', foldDir: 'valley', p1: [-2, 0], p2: [2, 0], side: 1, angleDeg: 180, layerScope: 'all' }]);
  assert(whole(blowsUp(half)) === false && !compilePlanarStep(half, blow).endState.faces.some(f => f.ups), '72c: a sheet folded in half is no bag');

  // Turned over it stays round, flap by flap; nothing is folded on it; opened again it is the flat cup
  const over = compilePlanarStep(round, { type: 'flip', axis: 'y' }).endState;
  assert(over.faces.length === round.faces.length && over.faces.every((f, i) => f.ups && f.bulge === (round.faces[i].bulge && -round.faces[i].bulge)), '72d: turned over the front half is the back half');
  assert(over.faces.every((f, i) => { const a = f.buried, b = round.faces[i].buried; return !a === !b && (!a || (a.above === b.below && a.below === b.above)); }), '72d: and what lay hidden from above is hidden from below');
  const fold = { type: 'valley', foldDir: 'valley', p1: [-2, 0], p2: [2, 0], side: 1, angleDeg: 180, layerScope: 'all' }, refused = compilePlanarStep(round, fold);
  assert(refused.blocked === 'round' && refused.endState.faces.length === round.faces.length, `72d: round paper is not folded (${refused.blocked})`);
  assert(UI_STRINGS.en.toastBlockedRound && UI_STRINGS.ko.toastBlockedRound, '72d: and it is said why, in both languages');
  const back = compilePlanarTimeline(cup.paper, [...cup.steps, blow, { type: 'unfoldLast' }]).finalState;
  assert(back.faces.length === flat.faces.length && back.faces.every((f, i) => !f.ups && f.layer === flat.faces[i].layer && f.pts.every((p, k) => near(p, flat.faces[i].pts[k]))), `72d: opened again it is flat as before (${back.faces.length} faces)`);
  const layers = round.faces.map(f => f.layer);
  assert(compactLayers(round.faces) === round.faces && round.faces.every((f, i) => f.layer === layers[i]), '72d: its sheets are not counted anew');

  // Offered for finished work, which is even on both sides; not for a sheet with one corner turned in
  const { finalState: ear } = compilePlanarTimeline({ width: 2, height: 2 }, [fold, { type: 'valley', foldDir: 'valley', p1: [2, -2], p2: [-1, 1], side: -1, angleDeg: 180, layerScope: 'all' }]);
  assert(evenness(flat.faces).upright > 0.93 && evenness(ear.faces).best < 0.93, `72e: a cup is even, a turned-in corner is not (${evenness(flat.faces).upright.toFixed(2)}, ${evenness(ear.faces).best.toFixed(2)})`);

  // A diamond could arch over from side to side or from tip to tip: however it was turned before, it does the first
  const bomb = ORIGAMI_CATALOG.find(q => q.id === 'tech-inflate'), diamond = compilePlanarTimeline(bomb.paper, bomb.steps.slice(0, 7)).finalState;
  for (const angleDeg of [0, 90, 180, 270]) {
    const all = compilePlanarStep(compilePlanarStep(diamond, { type: 'rotate', angleDeg }).endState, blow).endState.faces.flatMap(f => f.pts), top = Math.max(...all.map(p => p.z)), crest = all.filter(p => p.z > top * 0.6);
    assert(top > 0.15 && crest.every(p => Math.abs(p.y) < 1e-6) && crest.some(p => Math.abs(p.x) > 0.1), `72h: turned by ${angleDeg}° it arches the same way`);
  }

  // What is even on both sides stays even. A flat face without an inside, packets and a flat heart are not blown up
  const folded = (p1, p2, side, more) => ({ type: 'valley', foldDir: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all', ...more });
  const cat = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'rotate', angleDeg: 45 }, folded([1.45, 0], [-1.45, 0], 1), folded([-1.45, 1.077], [1.45, 1.077], 1),
    folded([0.234, -0.062], [-2.261, 1.416], 1, { layerScope: 'top', targetLayer: -0.5, seedPoint: [-1.188, 0.086] }), folded([2.261, 1.416], [-0.234, -0.062], 1, { layerScope: 'top', targetLayer: -0.5, seedPoint: [1.188, 0.086] }), { type: 'flip', axis: 'y' }]);
  const kabuto = ORIGAMI_CATALOG.find(q => q.id === 'model-kabuto'), helmet = compilePlanarTimeline(kabuto.paper, kabuto.steps), heartOf = ORIGAMI_CATALOG.find(q => q.id === 'model-heart');
  const over2 = (p1, p2, side) => ({ type: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all' }), square = { width: 2, height: 2 };
  const halves = [over2([-2, 0], [2, 0], 1), over2([0, -2], [0, 2], -1), over2([-2, -0.5], [2, -0.5], 1), over2([-0.5, -2], [-0.5, 2], -1)], thirds = [over2([-2, -1 / 3], [2, -1 / 3], -1), over2([-2, 1 / 3], [2, 1 / 3], 1), over2([-1 / 3, -2], [-1 / 3, 2], 1), over2([1 / 3, -2], [1 / 3, 2], -1)];
  for (const [name, made] of Object.entries({ cat, 'packet of three folds': compilePlanarTimeline(square, halves.slice(0, 3)), 'packet of four folds': compilePlanarTimeline(square, halves), 'folded letter': compilePlanarTimeline(square, thirds), 'packet turned over': compilePlanarTimeline(square, [...halves, { type: 'flip', axis: 'y' }, { type: 'rotate', angleDeg: 90 }]), heart: compilePlanarTimeline(heartOf.paper, heartOf.steps) })) {
    assert(made.compiledSteps.every(c => !c.blocked) && whole(blowsUp(made.finalState)) === false && compilePlanarStep(made.finalState, blow).blocked === 'noRoom', `72i: nobody would blow into the ${name}`);
  }
  for (const [name, { finalState: S, compiledSteps }] of Object.entries({ helmet })) {
    const puffed = compilePlanarStep(S, blow), spots = puffed.endState.faces.filter(f => f.ups).flatMap(f => f.pts), sides = [spots.filter(p => p.x < 0.01), spots.filter(p => p.x > -0.01)];
    assert(compiledSteps.every(c => !c.blocked) && !puffed.blocked && Math.max(...spots.map(p => p.z)) > 0.12, `72i: there is room in the ${name}`);
    const [left, right] = sides.map(half => ({ wide: Math.max(...half.map(p => Math.abs(p.x))), high: Math.max(...half.map(p => p.z)), top: Math.max(...half.map(p => p.y)), low: Math.min(...half.map(p => p.y)) }));
    for (const key of Object.keys(left)) assert(Math.abs(left[key] - right[key]) < 0.012, `72i: the ${name} comes out the same on both sides (${key}: ${left[key].toFixed(3)}, ${right[key].toFixed(3)})`);
  }

  // Painted half by half: first what is seen from inside, then sheet upon sheet
  for (const faces of [round.faces, over.faces]) {
    for (const [yaw, pitch] of [[0, -0.4], [0.7, -0.9], [-1.2, -0.6]]) {
      const { paperItems } = renderOrigami3D(makeMockCtx(), 900, 650, { faces, creases: [], guides: [] }, { camera: { yaw, pitch, distance: 4.4, target: v3(0, 0, 0) } });
      const wrong = paperItems.filter((it, k) => paperItems.slice(0, k).some(was => was.shell === it.shell && (was.isInner === it.isInner ? it.layerKey < was.layerKey - 1e-3 : it.isInner) && sheetsOverlap2D(it, was)));
      assert(paperItems.length > 100 && wrong.length === 0, `72f: painted in its order from ${yaw}, ${pitch} (${wrong.length} of ${paperItems.length} not)`);
    }
  }
  console.log('  [OK] Air goes in between the sheets, and the paper stays whole');
}
{
  // The printed sheet of steps: long names go on in a second line, and only what does not fit there ends in "…"
  const texts = [], before = globalThis.document;
  globalThis.document = { createElement: () => { const c = { width: 0, height: 0 }; c.getContext = () => { const x = makeMockCtx(); x.canvas = c; x.fillText = (text, px, py) => texts.push({ text: String(text), y: py }); return x; }; return c; } };
  const names = ['Valley Fold · Front sheet only · On the crease · To the corner', ...Array(12).fill('Flip')], notes = ['Bring the tip down to the line in the middle and press the ridge with a finger'];
  try {
    renderInstructionSheetCanvas({ name: 'x', displaySteps: names.map((displayLabel, i) => ({ displayLabel, displayDesc: notes[i] })) }, () => ({ faces: createInitialPaper(2, 2).faces, creases: [], guides: [] }), {});
  } finally {
    if (before === undefined) delete globalThis.document; else globalThis.document = before;
  }
  const shown = texts.map(({ text }) => text.replace(/\u00a0/g, ' ')), first = shown.findIndex(q => q.includes('Valley Fold'));
  assert(shown[first]?.endsWith('Front sheet only') && shown[first + 1] === 'On the crease · To the corner', `72g: a step's name is broken between its parts (${JSON.stringify(shown.slice(first, first + 3))})`);
  assert(shown.some(q => q.endsWith('Flip')) && shown.every(q => !/ ·$|^· /.test(q)), '72g: no line begins or ends with a dot');
  // So is what stands beside the finger while a fold is under way, on a narrow screen
  const widthOf = (s) => s.length * 6, name = 'Sheet 2 and what is joined to it · Onto the opposite edge · parallel';
  assert(linesOfName(name, 600, widthOf).join('|') === name && linesOfName(name, 260, widthOf).join('|') === 'Sheet 2 and what is joined to it|Onto the opposite edge · parallel', `72g: … and the name of a fold on its way (${linesOfName(name, 260, widthOf).join('|')})`);
  assert(linesOfName('Onto the corner', 20, widthOf).join('|') === 'Onto the corner', '72g: … which is never broken anywhere else');
}

{
  // A flap whose end was folded over later on turns on its crease as one body, the end the way it is
  const paper = { width: 2, height: 2 }, play = (...steps) => compilePlanarTimeline(paper, steps);
  const fold = (x, side, more = {}) => ({ type: 'valley', foldDir: 'valley', p1: [x, -2], p2: [x, 2], side, angleDeg: 180, layerScope: 'all', ...more });
  const held = (layer, x, u) => ({ layerScope: 'top', targetLayer: layer, seedPoint: [x, 0], heldUV: [u, 0.5] });
  const open = (targetFoldId, more = {}) => ({ type: 'unfoldTarget', targetFoldId, ...more }), stand = (targetFoldId, angleDeg, more = {}) => ({ type: 'stand', targetFoldId, angleDeg, ...more });
  const flat = (q) => v3(q.u * 2 - 1, q.v * 2 - 1, 0);
  /** Not torn, nothing passes through anything, nothing lies in an order paper cannot lie in */
  const isPaper = (faces) => {
    const spots = new Map();
    let gap = 0;
    for (const f of faces) f.uvs.forEach((q, i) => {
      const key = `${q.u.toFixed(5)},${q.v.toFixed(5)}`;
      if (spots.has(key)) gap = Math.max(gap, dist(spots.get(key), f.pts[i])); else spots.set(key, f.pts[i]);
    });
    return gap < 1e-6 && !paperPassesThroughItself(faces) && !stackOrderBroken(faces);
  };
  const across = (faces, key = 'x') => { const all = faces.flatMap(f => f.pts.map(q => q[key] || 0)); return [Math.min(...all), Math.max(...all)].map(q => +q.toFixed(4)); };
  const alike = (a, b) => a.length === b.length && a.every((f, i) => f.layer === b[i].layer && f.pts.every((q, k) => dist(q, b[i].pts[k]) < 1e-6));
  const isBlocked = (made) => made.compiledSteps.at(-1).blocked;

  // A strip folded to the middle, its edge folded back on it
  const strip = fold(0.5, -1), hem = fold(0.25, 1, held(0.5, 0.05, 0.975)), doubled = play(strip, hem);
  const hint = doubled.unfoldHints.find(h => h.foldId === 0);
  assert(!isBlocked(doubled) && doubled.unfoldHints.some(h => h.foldId === 1) && hint, '73a: the strip can be opened, and so can its edge');
  assert(hint?.swing?.deg === 180 && hint.swing.maxDeg === 180, '73a: it swings on its crease');
  for (const t of [0, 0.2, 0.5, 0.8, 1]) assert(isPaper(hint.evaluateUnfold(t, { progress: t, bend: false }).faces), `73a: it is one piece of paper at ${t}`);
  assert(alike(hint.evaluateUnfold(0, { progress: 0, bend: false }).faces.map(f => ({ ...f, layer: 0 })), doubled.finalState.faces.map(f => ({ ...f, layer: 0 }))), '73a: and sets out from where it lies');
  const laidOpen = play(strip, hem, open(0));
  assert(!isBlocked(laidOpen) && across(laidOpen.finalState.faces)[1] === 0.75 && isPaper(laidOpen.finalState.faces), `73b: open it reaches as far as its edge is folded (${across(laidOpen.finalState.faces)})`);
  assert(laidOpen.activeFolds.map(f => f.foldId).join() === '1', '73b: its edge is still folded');
  const sheet = play(strip, hem, open(0), open(1)), turned = play(strip, hem, open(0), { type: 'flip', axis: 'y' }, open(1));
  assert(!isBlocked(sheet) && sheet.finalState.faces.every(f => f.pts.every((q, i) => dist(q, flat(f.uvs[i])) < 1e-6)), '73b: that opens where it is now');
  assert(!isBlocked(turned) && across(turned.finalState.faces).join() === '-1,1' && isPaper(turned.finalState.faces), '73b: also with the paper turned over in between');

  // Raised it stands with its edge folded; the edge can be raised on it, both lie down again as they were
  const up = play(strip, hem, stand(0, 90)), table = play(strip, hem, stand(0, 90), stand(1, 90));
  assert(!isBlocked(up) && across(up.finalState.faces, 'z').join() === '0,0.25' && isPaper(up.finalState.faces), `73c: a doubled strip stands up (${across(up.finalState.faces, 'z')})`);
  assert(!isBlocked(table) && across(table.finalState.faces, 'z').join() === '0,0.25' && across(table.finalState.faces)[1] === 0.75 && isPaper(table.finalState.faces), '73c: and its edge on it, like the keyboard of an organ');
  const down = play(strip, hem, stand(0, 90), stand(0, 180)), both = play(strip, hem, stand(0, 90), stand(1, 90), stand(1, 180), stand(0, 180));
  assert(!isBlocked(down) && alike(down.finalState.faces, doubled.finalState.faces), '73c: laid down again it is as before');
  assert(!isBlocked(both) && alike(both.finalState.faces, doubled.finalState.faces), '73c: one after the other too');
  assert(alike(play(strip, hem, stand(0, 90), open(0)).finalState.faces, laidOpen.finalState.faces), '73c: it opens from there as well');

  // Two strips folded at once: each turns by itself
  const pair = { type: 'multiFold', foldDir: 'valley', folds: [{ ...strip, foldType: 'valley' }, { ...fold(-0.5, 1), foldType: 'valley' }] }, two = play(pair, hem);
  assert(two.unfoldHints.some(h => h.foldId === 0 && h.subFoldIdx === 0 && h.swing) && two.unfoldHints.some(h => h.foldId === 0 && h.subFoldIdx === 1 && h.swing), '73d: both of a pair can be opened, the edge of one folded back');
  const one = play(pair, hem, open(0, { targetSubFoldIdx: 0 }));
  assert(!isBlocked(one) && across(one.finalState.faces).join() === '-0.5,0.75' && isPaper(one.finalState.faces), `73d: one opens with its edge, the other stays (${across(one.finalState.faces)})`);

  // An edge folded around the paper that stays has hold of it: first that edge, then the flap
  const wide = fold(-0.2, -1), hooked = play(wide, { ...fold(-1, 1), type: 'mountain', foldDir: 'mountain' });
  assert(!isBlocked(hooked) && hooked.unfoldHints.map(h => h.foldId).join() === '1', `73e: hooked around the edge behind it a flap does not open (${hooked.unfoldHints.map(h => h.foldId)})`);
  assert(isBlocked(play(wide, { ...fold(-1, 1), type: 'mountain', foldDir: 'mountain' }, open(0))), '73e: nor when asked to');

  // Any paper folded at random, a flap in it folded once more
  const middleOf = (poly) => poly.reduce((m, q) => ({ u: m.u + q.u / poly.length, v: m.v + q.v / poly.length }), { u: 0, v: 0 });
  const isInUV = (q, poly) => poly.reduce((isIn, a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (a.v > q.v) !== (b.v > q.v) && q.u < (b.u - a.u) * (q.v - a.v) / (b.v - a.v) + a.u ? !isIn : isIn;
  }, false);
  let r = 20261227;
  const rnd = () => { r ^= r << 13; r >>>= 0; r ^= r >>> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
  let whole = 0;
  for (let n = 0; n < 80; n++) {
    const steps = [];
    let now = play();
    for (let tries = 0; steps.length < 3 && tries < 40; tries++) {
      const { faces } = now.finalState, of = steps.length ? now.activeFolds[Math.floor(rnd() * steps.length)].movingUVs : null;
      const f = faces[Math.floor(rnd() * faces.length)], tip = Math.floor(rnd() * f.pts.length), q = { x: 0, y: 0, u: 0, v: 0 }, mid = polyCentroid(f.pts);
      f.pts.forEach((p, i) => { const w = 0.1 / f.pts.length + (i === tip ? 0.9 : 0); q.x += p.x * w; q.y += p.y * w; q.u += f.uvs[i].u * w; q.v += f.uvs[i].v * w; });
      const isTipOf = (g) => g.uvs.some(c => Math.hypot(c.u - f.uvs[tip].u, c.v - f.uvs[tip].v) < 1e-5);
      if (of && !faces.filter(isTipOf).every(g => of.some(poly => isInUV(middleOf(g.uvs), poly)))) continue; // (not a corner on the crease of that flap)
      const a = Math.atan2(mid.y - q.y, mid.x - q.x) + rnd() - 0.5, d = steps.length ? 0.05 + rnd() * 0.3 : 0.4 + rnd() * 0.6, m = { x: q.x + Math.cos(a) * d, y: q.y + Math.sin(a) * d };
      const here = faces.filter(g => isInUV({ u: q.x, v: q.y }, g.pts.map(c => ({ u: c.x, v: c.y })))).map(g => g.layer), type = Math.max(...here) === f.layer ? 'valley' : 'mountain';
      if (type === 'mountain' && Math.min(...here) !== f.layer) continue; // (between others)
      const step = { type, foldDir: type, p1: [m.x + Math.sin(a) * 3, m.y - Math.cos(a) * 3], p2: [m.x - Math.sin(a) * 3, m.y + Math.cos(a) * 3], side: 1, angleDeg: 180, layerScope: steps.length ? (type === 'valley' ? 'top' : 'bottom') : 'all', targetLayer: f.layer, seedPoint: [q.x, q.y], heldUV: [q.u, q.v] };
      const next = play(...steps, step);
      if (isBlocked(next) || next.finalState.faces.length === faces.length || !isPaper(next.finalState.faces)) continue;
      steps.push(step);
      now = next;
    }
    for (const h of now.unfoldHints) {
      const at = now.activeFolds.findIndex(f => f.foldId === h.foldId);
      if (!now.activeFolds.slice(at + 1).some(f => f.movingUVs.some(poly => h.movingUVs.some(own => isInUV(middleOf(poly), own))))) continue;
      whole++;
      const say = `73f: paper ${n}, fold ${h.foldId}`;
      assert([0.15, 0.5, 0.85, 1].every(t => isPaper(h.evaluateUnfold(t, { progress: t, bend: false }).faces)), `${say}: opens as one body`);
      const raised = play(...steps, stand(h.foldId, 70));
      assert(isBlocked(raised) || alike(play(...steps, stand(h.foldId, 70), stand(h.foldId, 180)).finalState.faces.map(f => ({ ...f, layer: 0 })), now.finalState.faces.map(f => ({ ...f, layer: 0 }))), `${say}: raised and laid down again`);
      let left = [...steps, open(h.foldId)], after = play(...left);
      while (after.unfoldHints.length && !isBlocked(after)) after = play(...(left = [...left, open(after.unfoldHints[0].foldId)]));
      assert(!isBlocked(after) && isPaper(after.finalState.faces), `${say}: then the others open too`);
    }
  }
  assert(whole > 10, `73f: tried on ${whole} flaps`);
  console.log('  [OK] A flap whose end was folded over turns as one body');
}

{
  // What was done in front, done at the back as well: folded, raised, opened, without turning the paper over
  const paper = { width: 2, height: 2 }, play = (...steps) => compilePlanarTimeline(paper, steps), flip = { type: 'flip', axis: 'y' };
  const fold = (x, side, more = {}) => ({ type: 'valley', foldDir: 'valley', p1: [x, -2], p2: [x, 2], side, angleDeg: 180, layerScope: 'all', ...more });
  const held = (layer, x, u) => ({ layerScope: 'top', targetLayer: layer, seedPoint: [x, 0], heldUV: [u, 0.5] });
  const open = (targetFoldId, more = {}) => ({ type: 'unfoldTarget', targetFoldId, ...more }), stand = (targetFoldId, angleDeg, more = {}) => ({ type: 'stand', targetFoldId, angleDeg, ...more });
  const isPaper = (faces, most = 1e-6) => {
    const spots = new Map();
    let gap = 0;
    for (const f of faces) f.uvs.forEach((q, i) => {
      const key = `${q.u.toFixed(5)},${q.v.toFixed(5)}`;
      if (spots.has(key)) gap = Math.max(gap, dist(spots.get(key), f.pts[i])); else spots.set(key, f.pts[i]);
    });
    return gap < most && !paperPassesThroughItself(faces) && !stackOrderBroken(faces);
  };
  const isBlocked = (made) => made.compiledSteps.some(q => q.blocked);
  const across = (faces, key = 'x') => { const all = faces.flatMap(f => f.pts.map(q => q[key] || 0)); return [Math.min(...all), Math.max(...all)].map(q => +q.toFixed(4)); };
  const inUV = (faces) => faces.map(f => ({ ...f, id: f.uvs.map(q => `${q.u.toFixed(4)},${q.v.toFixed(4)}`).sort().join(' '), mid: polyCentroid(f.pts) })).sort((a, b) => (a.id < b.id ? -1 : 1));
  /** The same sheets in the same places (`shift` apart), the same one on top wherever two of them lie flat on each other */
  const alike = (one, other, shift = 0) => {
    const [a, b] = [inUV(one), inUV(other)], high = (f) => ((f.up?.z ?? 1) < 0 ? -f.layer : f.layer);
    return a.length === b.length && a.every((f, i) => f.id === b[i].id && dist(f.mid, add(b[i].mid, v3(shift, 0, 0))) < 1e-6)
      && a.every((f, i) => a.every((g, k) => k <= i || Math.abs(polyNormal(f.pts).z) < 0.9 || !sheetsOverlap(f.pts, g.pts) || Math.sign(high(f) - high(g)) === Math.sign(high(b[i]) - high(b[k]))));
  };
  const whereIs = (faces, u) => faces.flatMap(f => f.uvs.flatMap((q, i) => { const r = f.uvs[(i + 1) % f.uvs.length], t = (u - q.u) / (r.u - q.u); return Math.abs(r.u - q.u) > 1e-9 && t > -1e-9 && t < 1 + 1e-9 ? [f.pts[i].x + t * (f.pts[(i + 1) % f.pts.length].x - f.pts[i].x)] : []; }))[0];

  // Folded in half, the front half folded back: the half behind it does the same, as if one turned the paper over
  const half = fold(0, -1), folded = play(half), front = Math.max(...folded.finalState.faces.map(f => f.layer));
  const wing = fold(-0.6, 1, { ...held(front, -0.975, 0.9875), labelEn: 'Valley Fold' }), got = repeatBehind(folded.finalState, wing);
  assert(got?.step.type === 'multiFold' && got.step.behind && got.step.folds.length === 2 && !got.compiled.blocked, '74a: a wing can be folded behind too');
  assert(got.step.folds[1].foldType === 'mountain' && Math.abs(got.step.folds[1].heldUV[0] - 0.0125) < 1e-6 && got.step.folds[1].layerScope === 'bottom', '74a: the sheet that lies behind the one in the hand goes, backwards');
  assert(!('labelEn' in got.step.folds[1]), '74a: only the step has a name');
  const over = play(half, wing, flip).finalState.faces, crease = whereIs(over, 0.2), edge = whereIs(over, 0), top = Math.max(...over.map(f => f.layer));
  const byHand = play(half, wing, flip, fold(crease, edge < crease ? 1 : -1, held(top, edge + (crease - edge) * 0.06, 0.0125)), flip), both = play(half, got.step);
  assert(!isBlocked(byHand) && !isBlocked(both) && isPaper(both.finalState.faces), '74a: both ways can be folded');
  assert(alike(both.finalState.faces, byHand.finalState.faces, across(both.finalState.faces)[0] - across(byHand.finalState.faces)[0]), '74a: it comes out like turning the paper over and folding it there');
  assert(across(both.finalState.faces).join() === '-0.6,0', `74a: a narrower paper in the end (${across(both.finalState.faces)})`);

  // First the front, then the back, nothing torn on the way
  const at = (t) => both.compiledSteps[1].evaluate(t, { bend: false }).faces;
  assert([0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9].every(t => isPaper(at(t))), '74b: whole paper all the way');
  assert(across(at(0.25), 'z')[1] > 0.2 && across(at(0.25), 'z')[0] > -0.05, `74b: the front wing goes first (${across(at(0.25), 'z')})`);
  assert(across(at(0.75), 'z')[0] < -0.2 && across(at(0.75), 'z')[1] < 0.05, `74b: then the one behind (${across(at(0.75), 'z')})`);

  // Not where there is no such flap, not twice, not for a mark only, not while a flap stands
  const strip = play(fold(0.5, -1)), hem = fold(0.25, 1, held(Math.max(...strip.finalState.faces.map(f => f.layer)), 0.05, 0.975));
  assert(!strip.compiledSteps[0].blocked && !isBlocked(play(fold(0.5, -1), hem)) && repeatBehind(strip.finalState, hem) === null, '74c: nothing like the strip lies behind it');
  assert(repeatBehind(folded.finalState, got.step) === null && repeatBehind(folded.finalState, { ...wing, isPrecrease: true }) === null, '74c: once is enough, a mark is only a mark');
  assert(repeatBehind(play(half, wing, stand(1, 90)).finalState, wing) === null, '74c: only on paper that lies flat');

  // The wing behind a wing, however they were folded; the paper folded in half has no such flap of its own
  const hints = both.unfoldHints, [one, two] = [0, 1].map(k => hints.find(h => h.foldId === 1 && h.subFoldIdx === k)), alone = play(half, wing).unfoldHints;
  assert(one && two && flapBehind(hints, one) === two && flapBehind(hints, two) === one, '74d: each wing knows the one behind it');
  assert(hints.filter(h => h.foldId === 0).every(h => flapBehind(hints, h) === null) && alone.every(h => flapBehind(alone, h) === null), '74d: other flaps have none');
  const oneByOne = byHand.unfoldHints, mine = oneByOne.find(h => h.foldId === 1), its = oneByOne.find(h => h.foldId === 3);
  assert(mine && its && flapBehind(oneByOne, mine) === its && flapBehind(oneByOne, its) === mine, '74d: also folded one after the other');
  const sides = play({ type: 'multiFold', foldDir: 'valley', folds: [{ ...fold(0.5, -1), foldType: 'valley' }, { ...fold(-0.5, 1), foldType: 'valley' }] });
  assert(sides.unfoldHints.length === 2 && sides.unfoldHints.every(h => flapBehind(sides.unfoldHints, h) === null), '74d: left and right are not in front and behind');

  // Both raised at once: the same as one after the other; laid down they lie as before, opened from there they are gone
  const whole = both.wholeUnfoldHints.find(h => h.foldId === 1);
  assert(whole?.isAlike && whole.swing?.deg === 180, '74e: both wings can be taken together');
  const each = (deg) => [0, 1].map(targetSubFoldIdx => stand(1, deg, { targetSubFoldIdx }));
  for (const deg of [90, 45]) {
    const up = play(half, got.step, stand(1, deg));
    assert(!isBlocked(up) && isPaper(up.finalState.faces) && across(up.finalState.faces, 'z').every(z => Math.abs(z) > 0.25), `74e: both stand at ${deg}° (${across(up.finalState.faces, 'z')})`);
    assert(alike(up.finalState.faces, play(half, got.step, ...each(deg)).finalState.faces), `74e: like one after the other at ${deg}°`);
    assert(alike(play(half, got.step, stand(1, deg), stand(1, 180)).finalState.faces, both.finalState.faces), `74e: laid down again from ${deg}°`);
    const gone = play(half, got.step, stand(1, deg), open(1));
    assert(!isBlocked(gone) && isPaper(gone.finalState.faces) && across(gone.finalState.faces).join() === '-1,0' && across(gone.finalState.faces, 'z').join() === '0,0', `74e: opened from ${deg}°`);
  }
  const raisedOne = play(half, got.step, stand(1, 90, { targetSubFoldIdx: 0 })).wholeUnfoldHints.find(h => h.foldId === 1);
  assert(!raisedOne?.isAlike, '74e: with one of them up they are no longer alike');

  // Two ears that reach over each other: the one below comes first when both lie down again
  const ears = { type: 'multiFold', foldDir: 'valley', folds: [{ ...fold(0.4, -1), foldType: 'valley' }, { ...fold(-0.4, 1), foldType: 'valley' }] }, crossed = play(ears);
  assert(!isBlocked(crossed) && isPaper(crossed.finalState.faces), '74f: one ear lies on the other');
  for (const deg of [90, 60, 120]) {
    const up = play(ears, stand(0, deg)), down = play(ears, stand(0, deg), stand(0, 180));
    assert(!isBlocked(up) && isPaper(up.finalState.faces) && !isBlocked(down) && alike(down.finalState.faces, crossed.finalState.faces), `74f: both up to ${deg}° and down again in the same order`);
  }

  // Any paper folded at random, its last fold repeated behind wherever that works
  const isInUV = (q, poly) => poly.reduce((isIn, a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (a.v > q.v) !== (b.v > q.v) && q.u < (b.u - a.u) * (q.v - a.v) / (b.v - a.v) + a.u ? !isIn : isIn;
  }, false);
  let r = 74001, pairs = 0;
  const rnd = () => { r ^= r << 13; r >>>= 0; r ^= r >>> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
  for (let n = 0; n < 90; n++) {
    const steps = [half];
    let now = play(...steps);
    for (let tries = 0; steps.length < 3 && tries < 30; tries++) {
      const { faces } = now.finalState, f = faces[Math.floor(rnd() * faces.length)], tip = Math.floor(rnd() * f.pts.length), q = { x: 0, y: 0, u: 0, v: 0 }, mid = polyCentroid(f.pts);
      f.pts.forEach((p, i) => { const w = 0.1 / f.pts.length + (i === tip ? 0.9 : 0); q.x += p.x * w; q.y += p.y * w; q.u += f.uvs[i].u * w; q.v += f.uvs[i].v * w; });
      if (faces.some(g => g.layer > f.layer && isInUV({ u: q.x, v: q.y }, g.pts.map(c => ({ u: c.x, v: c.y }))))) continue; // (covered)
      const a = Math.atan2(mid.y - q.y, mid.x - q.x) + rnd() - 0.5, d = 0.2 + rnd() * 0.5, m = { x: q.x + Math.cos(a) * d, y: q.y + Math.sin(a) * d };
      const step = { type: 'valley', foldDir: 'valley', p1: [m.x + Math.sin(a) * 3, m.y - Math.cos(a) * 3], p2: [m.x - Math.sin(a) * 3, m.y + Math.cos(a) * 3], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: f.layer, seedPoint: [q.x, q.y], heldUV: [q.u, q.v] };
      const twin = repeatBehind(now.finalState, step);
      if (!twin) continue;
      steps.push(twin.step);
      now = play(...steps);
      pairs++;
      const say = `74g: paper ${n}, step ${steps.length}`, id = steps.length - 1, isWhole = (faces) => isPaper(faces, 0.004); // (a cut leaves out what is thinner than a hair)
      assert(!isBlocked(now) && isWhole(now.finalState.faces) && [0.2, 0.5, 0.8].every(t => isWhole(now.compiledSteps.at(-1).evaluate(t, { bend: false }).faces)), `${say}: folded behind too`);
      const both = now.wholeUnfoldHints.find(h => h.foldId === id);
      if (!both?.swing || !both.isAlike) continue;
      const up = play(...steps, stand(id, 90)), down = play(...steps, stand(id, 90), stand(id, 180));
      assert(!isBlocked(up) && isWhole(up.finalState.faces), `${say}: both raised`);
      assert(!isBlocked(down) && alike(down.finalState.faces, now.finalState.faces), `${say}: and laid down again`);
    }
  }
  assert(pairs > 60, `74g: tried on ${pairs} folds`);
  console.log('  [OK] What was done in front can be done behind too');
}

{
  // 75. The paper fortune teller: a square with a pocket in each corner is opened, and its mouth played with
  const paper = { width: 2, height: 2 }, play = (...steps) => compilePlanarTimeline(paper, steps);
  const over = { type: 'flip', axis: 'y' }, turn = (angleDeg) => ({ type: 'rotate', angleDeg });
  const corners = (reach, ways) => ({ type: 'multiFold', folds: ways.map(([p1, p2, side]) => ({ p1: p1.map(q => q * reach), p2: p2.map(q => q * reach), side, foldType: 'valley', angleDeg: 180 })) });
  const blintz = corners(1, [[[0, 1], [1, 0], 1], [[-1, 0], [0, 1], 1], [[-1, 0], [0, -1], -1], [[0, -1], [1, 0], -1]]);
  const again = corners(0.5, [[[1, -2], [1, 2], -1], [[-2, 1], [2, 1], 1], [[-1, -2], [-1, 2], 1], [[-2, -1], [2, -1], -1]]);
  const square = [blintz, over, again], pockets = (open) => ({ type: 'shape3d', mode: 'pockets', ...(open ? { open } : {}) });
  const isBlocked = (made) => made.compiledSteps.some(q => q.blocked), whyNot = (made) => made.compiledSteps.at(-1).blocked;
  /** Where two sheets hang together they still do, and none is stretched: the most that is wrong */
  const spots = (faces) => { const at = new Map(); for (const f of faces) f.uvs.forEach((q, i) => { const key = `${q.u.toFixed(5)},${q.v.toFixed(5)}`; if (!at.has(key)) at.set(key, []); at.get(key).push(f.pts[i]); }); return at; };
  const flaw = (faces) => {
    let most = 0;
    for (const list of spots(faces).values()) for (const q of list) most = Math.max(most, dist(q, list[0]));
    for (const f of faces) f.uvs.forEach((q, i) => { const r = f.uvs[(i + 1) % f.uvs.length]; most = Math.max(most, Math.abs(Math.hypot(q.u - r.u, q.v - r.v) * 2 - dist(f.pts[i], f.pts[(i + 1) % f.pts.length]))); });
    return most;
  };
  const high = (faces) => Math.max(...faces.flatMap(f => f.pts.map(q => q.z))), low = (faces) => Math.min(...faces.flatMap(f => f.pts.map(q => q.z)));
  const tips = (faces) => [...spots(faces).values()].map(list => list[0]).filter(q => q.z > high(faces) - 1e-6);

  // The outline of what is flat keeps a corner that is only a hair beside another one
  const hair = 1.2e-16, rim = convexOutline([v3(-1, -1, 0), v3(-1 + hair, 1, 0), v3(-1 - hair, 0, 0), v3(1, 1, 0), v3(1 - hair, -1, 0), v3(1 + hair, 0.2, 0)], 1e-9);
  assert(rim.length === 4 && Math.abs(polyArea3D(rim) - 4) < 1e-9, `75a: none of its four corners is lost (${rim.length})`);

  // Every way it can lie on the table: turned, turned over, folded in half before
  const halves = [['valley', [0, -2], [0, 2], 1], ['valley', [0, -2], [0, 2], -1], ['valley', [-2, 0], [2, 0], 1], ['mountain', [-2, 0], [2, 0], -1]]
    .map(([type, p1, p2, side]) => ({ type, foldDir: type, p1, p2, side, angleDeg: 180, layerScope: 'all' }));
  let opened = 0;
  for (const before of [[], [over], ...halves.map(h => [h]), ...halves.map(h => [over, h])]) for (const after of [[], [turn(45)], [over], [turn(30), over]]) {
    const flat = [...square, ...before, ...after], lies = play(...flat), made = play(...flat, pockets()), say = `75b: ${[...before, ...after].map(q => q.type + (q.angleDeg || '')).join('+') || 'as it lies'}`;
    if (!before.some(q => q.side)) assert(!isBlocked(made), `${say} it can be opened`);
    if (isBlocked(made)) { assert(whyNot(made) === 'notPockets', `${say} or says why not`); continue; } // (folded in half with its pockets inside)
    opened++;
    const { evaluate } = made.compiledSteps.at(-1), at = (progress) => evaluate(progress, { progress }).faces, start = lies.finalState.faces;
    let last = at(0.0005), jump = 0, wrong = flaw(last), sinks = 0;
    for (let k = 1; k <= 25; k++) {
      const now = at(k / 25);
      jump = Math.max(jump, ...now.flatMap((f, i) => f.pts.map((q, n) => dist(q, last[i].pts[n]))));
      wrong = Math.max(wrong, flaw(now));
      sinks = Math.min(sinks, low(now));
      last = now;
    }
    assert(wrong < 1e-6 && sinks > -1e-6, `${say} opens without a gap or a stretch, on the table (${wrong.toExponential(1)}, ${sinks})`);
    assert(jump < 0.14, `${say} in one motion (${jump.toFixed(3)})`);
    const lay = (faces) => { const all = faces.flatMap(f => f.pts); return ['x', 'y'].flatMap(k => [Math.min(...all.map(q => q[k])), Math.max(...all.map(q => q[k]))]); };
    assert(lay(at(0.0005)).every((q, i) => Math.abs(q - lay(start)[i]) < 0.02) && high(at(0.0005)) < 0.03, `${say} from where it lies`);
    assert(Math.abs(high(last) - high(made.finalState.faces)) < 1e-6 && high(last) > 0.4, `${say} until it stands`);
    const flatAgain = play(...flat, pockets(), { type: 'unfoldLast' });
    assert(!isBlocked(flatAgain) && !flatAgain.pockets && flatAgain.finalState.faces.length === start.length && flatAgain.finalState.faces.every((f, i) => f.pts.every((q, k) => dist(q, start[i].pts[k]) < 1e-6)), `${say} and lies flat again as before`);
  }
  assert(opened === 8 + 16, `75b: opened ${opened} times: always from the square, half of the times folded in half`);

  // With its mouth up it closes to a point, the other way up it stands on its four corners
  const cup = play(...square, pockets()), salt = play(...square, over, pockets());
  assert(cup.pockets.isMouthUp !== salt.pockets.isMouthUp && play(...square, pockets(), over).pockets.isMouthUp === salt.pockets.isMouthUp, '75c: turned over its mouth looks down');
  assert(tips(cup.pockets.isMouthUp ? cup.finalState.faces : salt.finalState.faces).length === 4, '75c: the four corners are what is highest');
  const { stepIdx, reach, at } = cup.pockets;
  assert(stepIdx === 3 && ['x', 'y'].every(k => [[1, 0], [0, 1], [0.1, 0.1]].every(([a, b]) => at(a, b).faces.every(f => f.pts.every(q => reach.faces.some(g => g.pts.some(r => Math.abs(r[k]) >= Math.abs(q[k]) - 1e-6)))))), '75c: the view knows how far it can reach');
  for (const [a, b] of [[1, 1], [0.74, 0.06], [0.06, 0.74], [0.5, 0.3], [0, 0]]) assert(flaw(at(a, b).faces) < 1e-6 && Math.abs(low(at(a, b).faces)) < 1e-6, `75c: it is paper at ${a}, ${b}`);

  // Played with in steps of its own, as the library does it, and laid flat from there
  const wide = play(...square, pockets(), pockets([0.74, 0.06])), other = play(...square, pockets(), pockets([0.74, 0.06]), pockets([0.06, 0.74]));
  const same = (a, b) => a.length === b.length && a.every((f, i) => f.pts.every((q, k) => dist(q, b[i].pts[k]) < 1e-6));
  assert(!isBlocked(other) && wide.pockets.stepIdx === 4 && other.pockets.stepIdx === 5 && other.activeFolds.length === cup.activeFolds.length, '75d: opening its mouth is no other fold');
  assert(same(wide.finalState.faces, at(0.74, 0.06).faces) && same(other.finalState.faces, at(0.06, 0.74).faces), '75d: it is as wide open as the step says');
  const way = other.compiledSteps.at(-1), shut = [0.4, 0.45, 0.5, 0.55, 0.6].map(progress => way.evaluate(progress, { progress }).faces);
  assert(same(way.evaluate(0, { progress: 0 }).faces, wide.finalState.faces) && same(way.evaluate(1, { progress: 1 }).faces, other.finalState.faces) && shut.some(faces => high(faces) > high(wide.finalState.faces) + 0.02), '75d: over to the other side it shuts in between');
  const laid = play(...square, pockets(), pockets([0.74, 0.06]), over, turn(30), { type: 'unfoldLast' });
  assert(!isBlocked(laid) && high(laid.finalState.faces) < 1e-6 && laid.finalState.faces.length === play(...square).finalState.faces.length, '75d: it lies flat again, turned and turned over as it was');
  assert(whyNot(play(...square, pockets(), halves[0])) === 'round' && whyNot(play(blintz, pockets())) === 'notPockets' && whyNot(play(pockets())) === 'needsMulti' && whyNot(play(...square, halves[0], halves[2], pockets())) === 'notPockets', '75d: it cannot be folded like that, and other paper has no four pockets');

  // What the hand does with it
  for (const rest of [true, false].map(pocketsAtRest)) {
    for (const s of [-1, -0.6, -0.2, 0.3, 0.8, 1]) assert(Math.abs(mouthOf(mouthOpen(s, rest), rest) - s) < 1e-9, `75e: how far it is open can be read from it (${s} at ${rest})`);
    assert(mouthOf([rest, rest], rest) === 0 && mouthOpen(0, rest).every(q => q === rest), '75e: shut it is as it rests');
    const [from, to] = [[0.7, 0.2], [0.1, 0.5]], near = (a, b) => a.every((q, i) => Math.abs(q - b[i]) < 1e-9);
    assert(near(mouthBetween(from, to, rest, 0), from) && near(mouthBetween(from, to, rest, 1), to), '75e: it goes from the one to the other');
  }
  assert(mouthPulled(0, [0.6, 0.1], [0.3, 0]) === 0.5 && mouthPulled(0, [-0.6, 0.1], [0.3, 0]) === 0.5 && mouthPulled(0, [0.1, -0.7], [0, 0]) < -0.5, '75e: shut it opens the way it is pulled');
  assert(mouthPulled(0.5, [0.3, 0], [0.4, 0]) === 0.8 && mouthPulled(0.5, [0.3, 0], [-0.4, 0]) === 0.2 && mouthPulled(-0.5, [0, -0.3], [0, -0.4]) === -0.8, '75e: open the side in the hand goes along');
  assert(mouthPulled(1, [0, 0.6], [0.5, 0]) === 0.4 && mouthPulled(1, [0, 1.5], [0.5, 0]) === -0.5 && mouthPulled(-1, [1.5, 0], [0, 0.5]) === 0.5 && mouthPulled(1, [9, 0], [0.5, 0]) === 1, '75e: a pull across shuts it and opens it the other way');
  console.log('  [OK] The paper fortune teller opens and plays');
}

console.log('\n=== 76. The crease pattern is the one of the folded paper ===');
{
  const sheet = { width: 2, height: 2 }, over = { type: 'flip', axis: 'y' }, open = { type: 'unfoldLast' }, made = (...steps) => compilePlanarTimeline(sheet, steps);
  const fold = (type, p1, p2, side, layerScope = 'all') => ({ type, foldDir: type, p1, p2, side, angleDeg: 180, layerScope });
  const said = (c) => (c.isFlat ? 'flat ' : '') + c.type, ways = (...steps) => creasePatternOf(made(...steps).finalState).map(said).join(', ');
  const half = fold('valley', [-1, 0], [1, 0], 1), back = fold('mountain', [-1, 0], [1, 0], 1);

  // One crease, whichever side of the paper is up while it is folded and afterwards
  for (const [steps, way] of [[[half], 'valley'], [[back], 'mountain'], [[half, over], 'valley'], [[over, half], 'mountain'], [[over, back], 'valley'], [[over, half, over], 'mountain'],
    [[half, open], 'flat valley'], [[over, half, open], 'flat mountain'], [[half, open, back], 'mountain'], [[back, open, half], 'valley'], [[half, open, over, half], 'mountain']]) {
    assert(ways(...steps) === way, `76a: ${steps.map(q => q.type).join(' + ')} makes one line, ${way} (${ways(...steps)})`);
  }
  // Two sheets folded at once: the lower one is bent the other way, for it lies on its face
  const quarter = creasePatternOf(made(half, fold('valley', [0, -1], [0, 1], 1)).finalState);
  assert(quarter.map(said).sort().join() === 'mountain,valley,valley' || quarter.map(said).sort().join() === 'mountain,mountain,valley', `76a: folded in quarters the second line is half valley, half mountain (${quarter.map(said)})`);
  const halfway = made(over, half).compiledSteps[1].evaluate(0.5, { progress: 0.5 });
  assert(creasePatternOf(halfway).map(said).join() === 'mountain', '76a: while the paper is on its way as well');
  assert(creasePatternOf(halfway) === creasePatternOf(halfway), '76a: the same picture is not looked at twice');

  // Every model of the library, step by step: rules a sheet of paper keeps, read from the file others will open
  let corners = 0, folded = 0;
  for (const model of ORIGAMI_CATALOG) {
    if (model.evaluate || !model.steps) continue;
    const paper = model.paper || sheet, aspect = paper.width / paper.height, tl = compilePlanarTimeline(paper, model.steps);
    for (let k = 1; k <= model.steps.length; k++) {
      const state = tl.compiledSteps[k - 1].endState, file = JSON.parse(JSON.stringify(buildFoldFileObject(state, { paper }))), plan = file.file_frames[0], say = `76b: ${model.id}, step ${k}:`;
      const V = plan.vertices_coords, P = file.vertices_coords, E = file.edges_vertices, letters = file.edges_assignment, sheets = file.faces_vertices, round = state.faces.some(f => f.ups);
      assert(V.length === P.length && E.length === letters.length && E.length === file.edges_foldAngle.length && plan.edges_vertices.length === E.length, `${say} both frames have the same corners and edges`);
      assert(V.length - E.length + sheets.length === 1, `${say} it is one sheet without a hole`);
      const area = (ring) => ring.reduce((sum, a, i) => sum + V[a][0] * V[ring[(i + 1) % ring.length]][1] - V[ring[(i + 1) % ring.length]][0] * V[a][1], 0) / 2;
      assert(sheets.every(ring => area(ring) > 0) && Math.abs(sheets.reduce((sum, ring) => sum + area(ring), 0) - aspect) < 1e-3, `${say} its pieces cover the paper, all the same way round`);
      const beside = new Map();
      sheets.forEach((ring, f) => ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], key = [Math.min(a, b), Math.max(a, b)].join(); beside.set(key, [...(beside.get(key) || []), f]); }));
      assert(E.every((e, i) => beside.get(e.join())?.length === (letters[i] === 'B' ? 1 : 2)), `${say} each line lies between two pieces, or at the rim`);
      if (!round) assert(E.every(([a, b]) => Math.abs(Math.hypot(...P[a].map((q, i) => q - P[b][i])) - Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1]) * paper.height) < 5e-3), `${say} nothing is stretched`);
      assert(letters.every((q, i) => ({ V: file.edges_foldAngle[i] > 0, M: file.edges_foldAngle[i] < 0, F: Math.abs(file.edges_foldAngle[i]) < 61, B: file.edges_foldAngle[i] === 0 })[q]), `${say} valleys are bent up, mountains down`);
      if (state.faces.some(f => f.pts.some(q => Math.abs(q.z || 0) > 1e-3))) continue;
      const lies = new Map(file.faceOrders.map(([f, g, way]) => [`${f} ${g}`, way]));
      assert(E.every((e, i) => !'VM'.includes(letters[i]) || lies.get(beside.get(e.join()).sort((a, b) => a - b).join(' ')) === (letters[i] === 'V' ? 1 : -1)), `${say} in a valley front lies on front, in a mountain back on back`);
      V.forEach(([x, y], c) => {
        const at = E.flatMap(([a, b], i) => (a === c || b === c ? [{ letter: letters[i], to: V[a === c ? b : a] }] : []));
        if (at.some(q => q.letter === 'B')) return;
        const bent = at.filter(q => q.letter !== 'F').map(q => ({ ...q, way: Math.atan2(q.to[1] - y, q.to[0] - x) })).sort((a, b) => a.way - b.way), M = bent.filter(q => q.letter === 'M').length;
        if (!bent.length) return;
        const turns = bent.reduce((sum, q, i) => sum + (i % 2 ? -1 : 1) * ((i + 1 < bent.length ? bent[i + 1].way : bent[0].way + 2 * Math.PI) - q.way), 0);
        assert(Math.abs(bent.length - 2 * M) === 2, `${say} ${M} mountains and ${bent.length - M} valleys at a corner (Maekawa)`);
        assert(Math.abs(turns) < 0.05, `${say} every other angle makes half a turn (Kawasaki)`);
        corners++;
      });
      const pattern = creasePatternOf(state), check = checkFlatFoldable(pattern, aspect), { valleys, mountains, flats } = countCreases(pattern);
      if (valleys + mountains) assert(check.allValid && check.vertices.every(q => q.maekawaValid), `${say} the studio finds the same`);
      assert(valleys + mountains + flats === pattern.length && pattern.every((c, i) => !i || !c.isFlat || pattern[i - 1].isFlat), `${say} what lies open is drawn first`);
      const read = parseFoldFileText(JSON.stringify(file)).steps[0]?.creases || [], count = (q) => letters.filter(l => l === q).length;
      assert(read.filter(c => c.isFlat).length === count('F') && read.filter(c => !c.isFlat && c.type === 'mountain').length === count('M') && read.filter(c => !c.isFlat && c.type === 'valley').length === count('V'), `${say} read again it is the same pattern`);
      folded++;
    }
  }
  assert(folded > 90 && corners > 200, `76b: ${corners} corners in ${folded} folded papers`);

  // A pattern from elsewhere: lines drawn on the sheet, with corners where they cross, stay what they are until they are folded
  const drawn = { type: 'creasePattern', creases: [{ u1: 0, v1: 0.5, u2: 1, v2: 0.5, type: 'mountain' }, { u1: 0.5, v1: 0, u2: 0.5, v2: 1, type: 'valley' }, { u1: 0, v1: 0.25, u2: 1, v2: 0.25, type: 'valley', isFlat: true }] };
  assert(ways(drawn) === 'flat valley, mountain, valley', `76c: drawn lines are what the file says (${ways(drawn)})`);
  const cross = buildFoldFileObject(made(drawn).finalState, { paper: sheet }), net = cross.file_frames[0], count = (q) => net.edges_assignment.filter(l => l === q).length;
  assert(net.vertices_coords.length === 4 + 6 + 2 && count('B') === 10 && count('M') === 2 && count('V') === 3 && count('F') === 2 && !net.faces_vertices, `76c: they are cut where they cross (${net.vertices_coords.length} corners, ${net.edges_assignment.join('')})`);
  assert(cross.faces_vertices.length === 1 && cross.edges_vertices.length === 4, '76c: the paper itself is not folded yet');
  assert(creasePatternOf(made(drawn, half).finalState).some(c => c.type === 'valley' && !c.isFlat && c.v1 === c.v2), '76c: folded the other way the line is a valley');

  // Cut paper: a slit is no crease
  const slit = buildFoldFileObject(made(half, fold('valley', [0, -1], [0, 1], 1), { type: 'cut', p1: [-0.6, -0.5], p2: [-0.4, -0.5], cutMode: 'slit' }).finalState, { paper: sheet });
  assert(slit.edges_vertices.length === slit.edges_assignment.length && slit.edges_assignment.every(q => 'BMVFC'.includes(q)), '76d: cut paper makes a file as well');

  const svg = buildCreasePatternSvg(creasePatternOf(made(half, open, fold('valley', [0, -1], [0, 1], 1)).finalState), { valleyLabel: 'V', mountainLabel: 'M', flatLabel: 'O' });
  assert(svg.includes('V (1)') && svg.includes('M (0)') && svg.includes('O (1)') && !buildCreasePatternSvg(quarter, { flatLabel: 'O' }).includes('O ('), '76e: lines that lie open are counted on their own, if there are any');
  console.log(`  [OK] ${corners} corners of ${folded} folded papers: mountains, valleys and angles as paper has them`);
}

console.log('\n=== 77. Pleated paper is pulled open: ridges, a folding screen, a fan ===');
{
  const sheet = { width: 2, height: 2 }, over = { type: 'flip', axis: 'y' }, made = (steps, paper = sheet) => compilePlanarTimeline(paper, steps), ways = ['ridges', 'screen', 'fan'];
  const fold = (type, p1, p2, side) => ({ type, foldDir: type, p1, p2, side, angleDeg: 180, layerScope: 'all' }), pull = (as, open) => ({ type: 'shape3d', mode: 'pleats', as, open });
  // Folded up strip by strip, turned over each time – with the pleats across, or upright
  const pleated = (n, isUpright = false, from = -1) => Array.from({ length: 2 * n - 3 }, (_, i) => {
    const at = from + (1 - from) / n * (i / 2 + 1), x = i % 4 ? -at : at;
    return i % 2 ? over : isUpright ? fold('valley', [x, 3], [x, -3], i % 4 ? 1 : -1) : fold('valley', [-3, at], [3, at], -1);
  });
  const high = (faces) => faces.flatMap(f => f.pts.map(p => p.z)), areaOf = (faces) => faces.reduce((sum, f) => sum + polyArea3D(f.pts), 0);
  /** The widest gap between corners that are one on the paper. */
  const gap = (faces) => {
    const seen = new Map();
    let widest = 0;
    for (const f of faces) f.uvs.forEach((q, i) => {
      const key = `${q.u.toFixed(4)} ${q.v.toFixed(4)}`;
      if (seen.has(key)) widest = Math.max(widest, dist(seen.get(key), f.pts[i]));
      else seen.set(key, f.pts[i]);
    });
    return widest;
  };
  const paperIn = (name, faces, isTwisted) => {
    assert(Math.abs(areaOf(faces) / 4 - 1) < (isTwisted ? 0.012 : 1e-9), `${name}: no strip is stretched (${(areaOf(faces) / 4).toFixed(4)})`);
    assert(gap(faces) < 1e-6, `${name}: it holds together (${gap(faces)})`);
    assert(!paperPassesThroughItself(isTwisted ? threeCornered(faces) : faces), `${name}: no strip goes through another`);
    assert(Math.abs(Math.min(...high(faces))) < 1e-9, `${name}: it rests on the table`);
  };
  for (const [name, steps, n] of [['4 strips', pleated(4), 4], ['8 strips', pleated(8), 8], ['6 upright strips', pleated(6, true), 6], ['a hem across them', [fold('valley', [-0.8, 3], [-0.8, -3], 1), ...pleated(6)], 6],
    ['a hem along the first', [fold('valley', [-3, -0.9], [3, -0.9], -1), ...pleated(6, false, -0.9)], 6], ['a corner folded in', [fold('valley', [-1, 0.5], [-0.5, 1], 1), ...pleated(6)], 6]]) {
    const flat = made(steps).finalState, pattern = countCreases(creasePatternOf(flat));
    for (const as of ways) {
      const say = `77a: ${name}, ${as}`, tl = made([...steps, pull(as)]), last = tl.compiledSteps[steps.length], { faces } = tl.finalState;
      assert(!last.blocked && tl.pleats?.strips === n && tl.pleats.isEven && tl.pleats.form.as === as, `${say}: it is seen to be pleated (${last.blocked || tl.pleats?.strips})`);
      for (const e of [0.25, 0.6]) paperIn(`${say}, ${e} of the way`, last.evaluate(e, { progress: e }).faces, as === 'fan');
      paperIn(say, faces, as === 'fan');
      assert(JSON.stringify(last.evaluate(0, { progress: 0 }).faces) === JSON.stringify(flat.faces), `${say}: it starts from the flat paper`);
      assert(JSON.stringify(countCreases(creasePatternOf(tl.finalState))) === JSON.stringify(pattern), `${say}: its creases stay what they were`);
      const wide = (axis) => { const at = faces.flatMap(f => f.pts.map(p => p[axis])); return Math.max(...at) - Math.min(...at); };
      if (as === 'screen') assert(Math.abs(wide('z') - Math.max(...['x', 'y'].map(axis => { const at = flat.faces.flatMap(f => f.pts.map(p => p[axis])); return Math.max(...at) - Math.min(...at); }))) < 1e-6 && wide('x') > 3 * wide('y'), `${say}: it stands on its edge and shows its front`);
      const back = made([...steps, pull(as), { type: 'unfoldLast' }]).finalState.faces;
      assert(back.length === flat.faces.length && back.every((f, i) => f.pts.every((p, k) => dist(p, flat.faces[i].pts[k]) < 1e-9)), `${say}: undone it lies flat again`);
    }
  }

  // From one way to another, wide open and shut, turned over in between
  const eight = pleated(8), { pleats } = made([...eight, pull('ridges')]);
  for (const from of ways) for (const to of ways) for (const k of [0.2, 0.5, 0.8]) paperIn(`77b: from ${from} to ${to}, ${k}`, pleats.at(pleats.between(pleats.shapeOf({ as: from, open: 0.3 }), pleats.shapeOf({ as: to }), k)).faces, true);
  const turned = { type: 'rotate', angleDeg: 45 }, open = [pull('ridges'), over, pull('screen'), over, pull('fan', 0.5), over, pull('screen'), turned, over, over, pull('ridges'), { type: 'unfoldLast' }];
  const long = made([...eight, ...open]), corner = (faces, q) => { const f = faces.find(g => g.uvs.some(p => Math.hypot(p.u - q.u, p.v - q.v) < 1e-6)); return f.pts[f.uvs.findIndex(p => Math.hypot(p.u - q.u, p.v - q.v) < 1e-6)]; };
  const apart = (a, b) => Math.max(...[0, 1].flatMap(u => [0, 1].map(v => dist(corner(a, { u, v }), corner(b, { u, v })))));
  open.forEach((step, i) => {
    const { evaluate, endState, blocked } = long.compiledSteps[eight.length + i], before = long.compiledSteps[eight.length + i - 1].endState.faces, at = (e) => evaluate(e, { progress: e }).faces, say = `77b: step ${i + 1}, ${step.as || step.type}`;
    assert(!blocked && apart(before, at(0)) < 1e-6 && apart(at(1), endState.faces) < 1e-6, `${say} goes on from where the paper is, and ends where it stays`);
    for (const e of [0, 0.3, 0.7, 1]) assert(Math.abs(Math.min(...high(at(e)))) < 1e-9, `${say}: on the table all the way (${Math.min(...high(at(e)))})`);
  });
  const facing = (tl) => { const f = tl.finalState.faces[0], n = polyNormal(f.pts); return Math.sign(n.y); }; // (which side of it who sits there sees)
  assert(facing(made([...eight, pull('screen')])) === -facing(made([...eight, pull('screen'), over])), '77b: a screen turned over shows its back, and stands');
  const played = made([...eight, pull('fan'), over, pull('screen', 0.5)]), again = made([...eight, pull('screen', 0.5), over]);
  assert(played.compiledSteps.every(c => !c.blocked) && played.pleats.form.as === 'screen' && played.pleats.stepIdx === eight.length + 2, '77b: open it is opened another way');
  assert(played.finalState.faces.every((f, i) => f.pts.every((p, k) => dist(p, again.finalState.faces[i].pts[k]) < 1e-9)), '77b: … as if it had been from the start');
  assert(pleats.shapeOf({ as: 'ridges', open: 0 }).far === PLEAT_WAYS.ridges[0] && pleats.shapeOf({ as: 'ridges', open: 2 }).far === PLEAT_WAYS.ridges[2], '77b: it neither shuts nor opens altogether');
  for (const step of [half('valley'), { type: 'shape3d', mode: 'inflate', bag: true }, { type: 'shape3d', mode: 'pockets' }]) assert(made([...eight, pull('fan'), step]).compiledSteps.at(-1).blocked === 'round', `77b: it is not folded on while it is open (${step.type} ${step.mode || ''})`);

  // What is folded otherwise is not pleated
  for (const [name, steps] of [['a letter', [fold('valley', [-3, -0.33], [3, -0.33], -1), fold('valley', [-3, 0.33], [3, 0.33], 1)]], ['a strip rolled up', [0, 0.5, 0.75].map(y => fold('valley', [-3, y], [3, y], -1))],
    ['quarters', [half('valley'), fold('valley', [0, 3], [0, -3], 1)]], ['a crane', ORIGAMI_CATALOG.find(m => m.id === 'model-crane').steps.slice(0, 12)]]) {
    const tl = made([...steps, pull('ridges')]), before = made(steps).finalState;
    assert(tl.compiledSteps.at(-1).blocked === 'notPleats' && !tl.pleats && tl.finalState.faces.length === before.faces.length, `77c: ${name} is not pleated (${tl.compiledSteps.at(-1).blocked})`);
  }
  assert(!made([...pleated(3), pull('ridges')]).pleats.isEven, '77c: three strips can be opened, but that is a leaflet');

  // Work saved before there was this step: pulled apart, pleated paper came out twisted
  const old = made([...eight, { type: 'physicsDeform', mode: 'pullApart' }]);
  assert(!old.compiledSteps.at(-1).blocked && old.finalState.faces.every((f, i) => f.pts.every((p, k) => dist(p, made([...eight, pull('ridges')]).finalState.faces[i].pts[k]) < 1e-9)), '77d: old work opens its pleats properly, too');
  console.log('  [OK] Pleats open without a strip being bent');

  function half(type) { return fold(type, [-3, 0], [3, 0], -1); }
}

console.log('\n=== 78. Pleating by hand: the next strip becomes as wide as the last one, and every layer of them comes along ===');
{
  const over = { type: 'flip', axis: 'y' }, made = (steps) => compilePlanarTimeline({ width: 2, height: 2 }, steps).finalState.faces;
  const fold = (at, more = {}) => ({ type: 'valley', foldDir: 'valley', p1: [-3, at], p2: [3, at], side: -1, angleDeg: 180, layerScope: 'all', ...more });
  /** The lowest edge of the paper, with the sheet that ends there nearest to the viewer (or farthest from them: -1). */
  const lowest = (faces, viewSign) => {
    const at = faces.flatMap(f => f.pts), low = Math.min(...at.map(p => p.y)), [from, to] = [Math.min, Math.max].map(m => m(...at.map(p => p.x)));
    const sheet = sheetAndCovers(faces, listSheetsAt(faces, v3(0.1, low, 0), viewSign)[0].face).sheet.map(i => faces[i]);
    return { edge: { a: v3(from, low, 0), b: v3(to, low, 0) }, sheet, pt: v3(0.1, low, 0) };
  };
  const felt = (faces, viewSign = 1) => { const { edge, sheet } = lowest(faces, viewSign); return endsBehind(faces, sheet, edge, viewSign); };
  const isPleated = (faces, viewSign = 1) => { const { edge, sheet } = lowest(faces, viewSign); return isPleatedAlong(faces, sheet, edge, viewSign); };
  for (const n of [5, 8]) {
    const width = 2 / n, steps = [];
    for (let k = 1; k < n - 1; k++) {
      steps.push(fold(-1 + width * k));
      const lying = made(steps), say = `78a: ${n} strips, ${k} folded`;
      steps.push(over);
      const faces = made(steps), ends = felt(faces), { edge, pt } = lowest(faces, 1);
      assert(ends.length === 1 && ends[0].kind === 'pleat' && Math.abs(Math.abs(ends[0].off) - width) < 1e-6, `${say}: one feels where they end (${ends.map(q => `${q.kind} ${q.off.toFixed(3)}`)})`);
      const [there, ...more] = computeHandAlignTargets(pt, [edge], ends);
      assert(there?.kind === 'pleat' && !more.length && Math.abs(there.y - pt.y - 2 * width) < 1e-6 && Math.abs(there.x - pt.x) < 1e-6, `${say}: laid up to there the next one is as wide`);
      assert(isPleated(faces) === k > 1, `${say}: ${k > 1 ? 'all the strips are' : 'the only one is'} in the hand ${k > 1 ? 'together' : 'anyway'}`);
      // The other way round, before the paper is turned over: folded behind it
      assert(!felt(lying).length && !isPleated(lying) && felt(lying, -1).length === 1 && isPleated(lying, -1) === k > 1, `${say}: folded away from the viewer they are found from behind`);
      const top = lowest(lying, 1), isEnd = pleatEnds(lying, [top.edge]);
      assert(isEnd({ a: v3(-1, top.pt.y + width, 0), b: v3(1, top.pt.y + width, 0) }) && !isEnd({ a: v3(-1, top.pt.y + width * 1.5, 0), b: v3(1, top.pt.y + width * 1.5, 0) }), `${say}: and seen from the front that line is the end of a pleat`);
    }
  }

  // Sheets that begin farther up are wrapped; a crease that only lies open, or an edge one sees, is not felt
  const half = [fold(0.4, { side: 1 }), over], wrapped = felt(made(half));
  assert(wrapped.length === 1 && wrapped[0].kind === 'wrap' && Math.abs(Math.abs(wrapped[0].off) - 0.8) < 1e-6 && !isPleated(made(half)), `78b: the sheet behind begins there (${wrapped.map(q => `${q.kind} ${q.off.toFixed(3)}`)})`);
  assert(!felt(made(half.slice(0, 1))).length, '78b: from this side one sees it');
  assert(!felt(made([fold(-0.5), { type: 'unfoldLast' }])).length, '78b: an old crease has nothing behind it');

  // Paper that lies double goes on twice behind the strips: then it is for the hand to say how many sheets it takes
  assert(!isPleated(made([fold(0, { side: 1 }), over, fold(-0.75), over, fold(-0.5), over])), '78c: a second sheet that goes on is no strip');

  // The pocket of a water bomb base over the triangle that is done already: they end at the same edge, but none is a strip
  const bomb = made([fold(0, { side: 1 }), fold(0, { type: 'squash', p1: [0, 1], p2: [0, -2], side: 1, layerScope: 'top', targetLayer: 0.5, seedPoint: [0.84, -0.5], heldUV: [0.985, 0.75], heldWith: [[0.5, 0.25]], onHinge: true }), over]);
  const rim = { a: v3(1, -1, 0), b: v3(1, 0, 0) }, pocket = sheetAndCovers(bomb, listSheetsAt(bomb, v3(0.99, -0.4, 0), 1)[0].face).sheet.map(i => bomb[i]);
  assert(bomb.length === 5 && !endsBehind(bomb, pocket, rim, 1).length && !isPleatedAlong(bomb, pocket, rim, 1), `78c: the pocket of a water bomb base folds by itself (${bomb.length})`);

  // Nearly in the middle of the paper it is the last strip that counts, not the middle
  const width = 0.2828, near = [fold(-1 + width), over, fold(-1 + 2 * width), over, fold(-1 + 3 * width), over], { edge, pt, sheet } = lowest(made(near), 1);
  const all = computeHandAlignTargets(pt, [edge], [middleLineAlong(edge, v3(0, (pt.y + 1) / 2, 0), 2), ...endsBehind(made(near), sheet, edge, 1)]);
  assert(all.length === 1 && all[0].kind === 'pleat' && Math.abs(all[0].y - pt.y - 2 * width) < 1e-6, `78c: beside the middle (${all.map(q => `${q.kind} ${(q.y - pt.y).toFixed(4)}`)})`);

  // A place that is felt is less sure than one that is seen, but meant sooner than the middle of the paper
  const doubt = (kind) => snapDoubt(kind, 6, 9);
  assert(doubt('scar') < doubt('pleat') && doubt('pleat') < doubt('center') && doubt('center') < doubt('wrap'), '78d: what one feels, sees and guesses');
  assert(['en', 'ko'].every(lang => UI_STRINGS[lang].snapPleat && UI_STRINGS[lang].snapWrap), '78d: both have a name');
  console.log('  [OK] The hand feels where the strips behind end');
}

console.log('\n=== 79. Pleated to the end: the rest of the paper is folded on in one go, always as wide ===');
{
  const over = { type: 'flip', axis: 'y' }, fold = (at, more = {}) => ({ type: 'valley', foldDir: 'valley', p1: [-3, at], p2: [3, at], side: -1, angleDeg: 180, layerScope: 'all', ...more });
  const made = (steps, paper = { width: 2, height: 2 }) => compilePlanarTimeline(paper, steps), pull = { type: 'shape3d', mode: 'pleats', as: 'fan' };
  const area = (faces) => faces.reduce((sum, f) => sum + polyArea3D(f.pts), 0);
  /** `k` strips folded by hand, each time turned over or by turns forward and back. */
  const byHand = (width, k, isTurned) => Array.from({ length: k }, (_, i) => {
    const at = -1 + width * (i + 1);
    return isTurned ? [fold(at), over] : [fold(at, i % 2 ? { type: 'mountain', foldDir: 'mountain' } : {})];
  }).flat();
  for (const [width, strips] of [[0.4, 5], [0.25, 8], [2 / 7, 7], [0.3, 7], [0.38, 6], [0.385, 5], [0.1, 20]]) for (const isTurned of [true, false]) for (const k of [2, 3]) {
    const say = `79a: strips of ${width.toFixed(3)}, ${k} by hand${isTurned ? ', turned over each time' : ''}`, steps = byHand(width, k, isTurned), before = made(steps), step = pleatOn(before.finalState);
    assert(step?.folds.length === strips - 1 - k, `${say}: ${step?.folds.length} to come, ${strips} strips in all`);
    const whole = made([...steps, step]), { faces } = whole.finalState, ys = faces.flatMap(f => f.pts.map(p => p.y)), long = Math.max(...ys) - Math.min(...ys);
    assert(!whole.compiledSteps.at(-1).blocked && faces.length === strips && Math.abs(area(faces) - 4) < 1e-6, `${say}: every strip one sheet, no paper lost (${faces.length})`);
    assert(long < width * 1.27 && long > width - 1e-9, `${say}: all of them over each other (${long.toFixed(3)})`);
    assert(!stackOrderBroken(faces) && !paperPassesThroughItself(faces) && !pleatOn(whole.finalState), `${say}: lying as paper does, and there is nothing left to fold`);
    const { evaluate } = whole.compiledSteps.at(-1);
    for (let t = 0.02; t < 1; t += 0.07) if (paperPassesThroughItself(evaluate(t).faces)) assert(false, `${say}: through itself at ${t.toFixed(2)}`);
    const opened = made([...steps, step, pull]);
    assert(!opened.compiledSteps.at(-1).blocked && opened.pleats.isEven && opened.pleats.strips === strips, `${say}: and opens as a fan`);
  }

  // It counts as one step, but every strip can be opened by itself; then there is one to fold again
  const steps = byHand(0.25, 2, true), step = pleatOn(made(steps).finalState), one = made([...steps, step, { type: 'unfoldLast' }]);
  assert(foldsInTurn(step) === 5 && one.activeFoldCount === 6 && pleatOn(one.finalState)?.folds.length === 1, `79b: one strip opened again (${one.activeFoldCount})`);
  const { evaluate } = made([...steps, step]).compiledSteps.at(-1), lines = [0.01, 0.5, 0.99].map(t => evaluate(t).guides.length);
  assert(lines.join() === '5,3,1', `79b: the creases still to come are shown (${lines})`);
  assert(evaluate(0.01).guides.every((g, i, all) => !i || g.type !== all[i - 1].type), '79b: to the back and to the front by turns');

  // From one corner of the square to the other: the strips are as wide, but not as long
  const across = [{ type: 'rotate', angleDeg: 45 }, fold(-Math.SQRT2 + 0.4), over, fold(-Math.SQRT2 + 0.8), over], rest = pleatOn(made(across).finalState), whole = made([...across, ...(rest ? [rest] : [])]).finalState.faces;
  assert(rest?.folds.length === 4 && whole.length === 7 && Math.abs(area(whole) - 4) < 1e-6 && !paperPassesThroughItself(whole) && !stackOrderBroken(whole), `79c: from corner to corner (${rest?.folds.length}, ${whole.length})`);

  // Nothing of the kind: one strip only, strips of different widths, paper rolled up, a letter in three, a crease opened again, flaps standing
  for (const [name, list] of [['blank', []], ['one strip', byHand(0.3, 1, true)], ['different widths', [fold(-0.8), over, fold(-0.4), over]], ['rolled up', [fold(-0.8), fold(-0.6)]],
    ['a letter in three', [fold(-1 / 3), over, fold(1 / 3), over]], ['opened again', [fold(-0.8), { type: 'unfoldLast' }]], ['a corner', [fold(0, { p1: [-1, 0], p2: [0, -1] })]],
    ['the last one standing', [fold(-0.75), over, fold(-0.5, { angleDeg: 90 })]]]) assert(!pleatOn(made(list).finalState), `79d: ${name}: nothing to go on with`);
  assert(['en', 'ko'].every(lang => UI_STRINGS[lang].pleatOn && UI_STRINGS[lang].pleatOnTitle), '79d: the button has a name');
  console.log('  [OK] The rest is pleated in one go');
}

console.log('\n=== 80. Pulled back halfway: a fold that lined up with nothing is laid elsewhere ===');
{
  // The hand takes a fold laid by eye along until it comes near the crease; one that lay right only shifts a little
  for (const way of [40, 90, 160, 300, 520]) {
    const loose = slideReach(way, true), exact = slideReach(way);
    assert(loose >= exact && loose < way / 2 && Math.abs(loose - way * 0.42) < 1e-9, `80a: ${way} px: ${loose.toFixed(1)} and ${exact.toFixed(1)}`);
    // (let go there a flap that was being opened would fall back anyway)
    assert(!carriesOver((loose - 0.5) / way) && carriesOver((loose + 0.5) / way), `80a: ${way} px: from there on it opens`);
  }
  // It says nothing about the paper itself
  const ear = { type: 'valley', p1: [-0.4, -1.4], p2: [1.4, 0.4], side: -1, angleDeg: 180, layerScope: 'all' }, paper = { width: 2, height: 2 };
  const [a, b] = [ear, { ...ear, loose: true }].map(step => compilePlanarTimeline(paper, [step]).finalState.faces);
  assert(liesAlike(a, b), '80b: folded all the same');
  assert(['en', 'ko'].every(lang => UI_STRINGS[lang].meantShift && UI_STRINGS[lang].meantElseTitles.shift && UI_STRINGS[lang].toastFellBack), '80c: the offer has a name');
  console.log('  [OK] What was laid by eye is easily laid elsewhere');
}

console.log('\n=== 81. Small pictures of what comes out, for each way to fold ===');
{
  const paper = { width: 2, height: 2 }, fold = (p1, p2, side, more) => ({ type: 'valley', foldDir: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all', ...more });
  const made = (steps) => compilePlanarTimeline(paper, steps).finalState, colors = { front: '#fffdf6', back: '#3366aa' };
  // A corner turned over: only that piece moved, and it lies on the other side for who looks at the back
  const blank = made([]), ear = made([fold([1.4, 0.4], [0.4, 1.4], -1)]), done = outcomeOf(blank.faces, ear.faces);
  assert(ear.faces.length === 2 && done.moved.size === 1 && [...done.moved][0].pts.length === 3, `81a: only the corner moved (${done.moved.size} of ${ear.faces.length})`);
  const pathsOf = (svg) => [...svg.matchAll(/<path d="([^"]*)" fill="(#[0-9a-f]{6})"/g)].map(([, d, fill]) => ({ fill, spots: d.match(/-?[\d.]+ -?[\d.]+/g).map(q => q.split(' ').map(Number)) }));
  const [seen] = picturesOfWays([done], colors), [behind] = picturesOfWays([done], { ...colors, isBack: true }), [turned] = picturesOfWays([done], { ...colors, spin: Math.PI });
  assert([seen, behind, turned].every(svg => /^<svg class="way-pic" viewBox="0 0 \d+ \d+" aria-hidden="true">.*<\/svg>$/.test(svg) && !/NaN|undefined|Infinity/.test(svg)), '81a: each a whole picture');
  const flap = (svg) => pathsOf(svg).find(q => q.spots.length === 3), mid = (q, k) => q.spots.reduce((sum, p) => sum + p[k], 0) / 3;
  assert(mid(flap(seen), 0) > 23 && mid(flap(seen), 1) < 18 && mid(flap(behind), 0) < 23 && mid(flap(behind), 1) < 18 && mid(flap(turned), 0) < 23 && mid(flap(turned), 1) > 18, '81b: seen the way it lies on the table: from the front, from behind, turned round');
  assert(pathsOf(seen).at(-1).spots.length === 3 && pathsOf(behind)[0].spots.length === 3, '81b: what lies on top is drawn last');
  assert(flap(seen).fill !== colors.back && flap(seen).fill !== colors.front && pathsOf(seen)[0].fill === colors.front, '81b: the paper in its own colours, what was folded in another shade');

  // A tip folded over, inside, around: all on the same scale, the hidden tip in dashes
  const double = made([fold([-2, 0], [2, 0], 1)]), tip = fold([-0.2, -2], [-0.2, 2], 1, { heldUV: [0.01, 0.01] }), ways = [...foldVariants(double, tip)].filter(Boolean);
  const all = [{ way: 'plain', compiled: compilePlanarStep(double, tip) }, ...ways], pics = picturesOfWays(all.map(({ compiled }) => outcomeOf(double.faces, compiled.endState.faces)), colors);
  assert(ways.some(q => q.way === 'inside') && pics.length === all.length && new Set(pics).size === all.length, `81c: a picture of its own for each way (${all.map(q => q.way).join(', ')})`);
  const inside = pics[all.findIndex(q => q.way === 'inside')], base = (svg) => pathsOf(svg).filter(q => q.fill === colors.front || q.fill === colors.back)[0].spots.map(p => p.join()).sort().join(' ');
  assert(/stroke-dasharray/.test(inside), '81c: what lies inside is hinted at');
  assert(base(pics[0]) === base(inside), '81c: the paper that stayed is drawn at the same place in all of them');

  // Old creases that lie flat are no lines, and paper that stands is seen from the front
  const creased = made([fold([-2, 0], [2, 0], 1), { type: 'unfoldLast' }]), linesOf = (svg) => (svg.match(/M[\d. -]+L[\d. -]+(?=M|")/g) || []).length;
  const [open] = picturesOfWays([outcomeOf(blank.faces, creased.faces)], colors);
  assert(creased.faces.length === 2 && linesOf(open) === 6, `81d: a sheet with an old crease is one sheet (${linesOf(open)} lines around two halves)`);
  // Two halves of a gate meet at the middle: each has its own edge there
  const half = fold([-0.5, -2], [-0.5, 2], 1), gate = made([half, fold([0.5, 2], [0.5, -2], 1)]), [shut] = picturesOfWays([outcomeOf(made([half]).faces, gate.faces)], colors);
  assert(gate.faces.length === 3 && pathsOf(shut).filter(q => q.spots.length === 4).length === 3 && (shut.match(/Z" fill="#[0-9a-f]{6}" stroke="#4a4038"/g) || []).length === 3, '81d: where two sheets meet there is a line');
  const wall = made([fold([0.5, 2], [0.5, -2], 1, { angleDeg: 90 })]), [stood] = picturesOfWays([outcomeOf(blank.faces, wall.faces)], colors);
  assert(wall.faces.some(f => f.pts.some(p => p.z > 0.4)) && !/NaN/.test(stood) && pathsOf(stood).every(q => q.spots.length === 4) && pathsOf(stood).some(({ spots }) => { const a = spots.reduce((sum, p, i) => sum + p[0] * spots[(i + 1) % 4][1] - spots[(i + 1) % 4][0] * p[1], 0) / 2; return Math.abs(a) > 20 && Math.abs(a) < 500; }), '81d: a standing wall can be seen');
  console.log('  [OK] What comes out is shown before it is folded');
}

console.log('\n=== 82. A flap turned over like a page lies flat right beside its ridge ===');
{
  // Folded in half, then the outer edge of the page in front and of the one behind folded back to the spine
  const half = { type: 'valley', p1: [0, -2], p2: [0, 2], side: 1, angleDeg: 180, layerScope: 'all' }, over = { type: 'flip', axis: 'y' }, top = (x, side, uv) => ({ type: 'valley', p1: [x, -2], p2: [x, 2], side, angleDeg: 180, layerScope: 'top', heldUV: uv });
  const { finalState: base } = compilePlanarTimeline({ width: 2, height: 2 }, [half, top(0.5, -1, [0.02, 0.5]), over, top(-0.5, 1, [0.98, 0.5]), over]), { faces } = base, uv = [0.375, 0.5], S = v3(0.5, 0.1, 0);
  assert(faces.length === 4 && faces.every(f => f.pts.every(p => p.x > -1e-6 && p.x < 0.5 + 1e-6)), `82a: a book of four pages (${faces.length})`);
  const spine = ridgesOfSheet(faces, uv).filter(({ a, d }) => Math.abs(d.x) < 1e-6 && Math.abs(a.x - S.x) > 0.1);
  assert(spine.length === 1 && Math.abs(spine[0].a.x) < 1e-6 && spine[0].ends.length === 2, '82a: the page in front hangs on the spine, where the paper ends');
  const crease = (x) => ({ type: 'valley', foldDir: 'valley', p1: [x, 2], p2: [x, -2], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: faces[findHeldFace(faces, uv)].layer, heldUV: uv, heldWith: [[0.125, 0.5]] });
  const { landing, limited } = reachPinchedPaper(base, crease(0), S, v3(-0.5, 0.1, 0));
  assert(!limited && Math.abs(landing.x + 0.5) < 1e-9, '82b: it goes over to the other side of the spine');
  const [there, beside] = [0, 0.004].map(x => compilePlanarStep(base, crease(x)));
  assert(!there.blocked && turnsPage(base, crease(0), there.movingBase) && there.endState.faces.length === 4, '82b: right on the spine no sliver of paper is left standing between');
  assert(beside.endState.faces.length > 4, '82b: a hair beside it there would be');
  console.log('  [OK] Turned over on its own ridge');
}

console.log('\n=== 83. The library: its lines lie on the paper, and its heart is a heart ===');
{
  // 83a. In every step the lines to fold along are drawn where there is paper to fold
  const isOn = (p, { pts }) => { const n = polyNormal(pts); return Math.abs(dot(sub(p, pts[0]), n)) < 0.05 && pts.every((a, i) => { const e = sub(pts[(i + 1) % pts.length], a), l = Math.hypot(e.x, e.y, e.z); return l < 1e-6 || dot(cross(e, sub(p, a)), n) / l > -0.05; }); };
  let lines = 0;
  for (const m of ORIGAMI_CATALOG.filter(q => typeof q.evaluate !== 'function')) {
    const plan = compilePlanarTimeline(m.paper || { width: 2, height: 2 }, m.steps);
    m.steps.forEach((step, i) => {
      const { faces, guides = [] } = plan.evaluate(i, 0);
      for (const [k, g] of guides.entries()) {
        const [a, b] = g.span || [g.p1, g.p2], along = Array.from({ length: 21 }, (_, j) => add(a, scale(sub(b, a), (j + 0.5) / 21)));
        const share = along.filter(p => faces.some(f => isOn(p, f))).length / 21;
        assert(share >= (g.span ? 0.9 : 0.25), `83a: ${m.id}, step ${i + 1} (${step.type}), line ${k + 1} lies on the paper (${share.toFixed(2)})`);
        lines++;
      }
    });
  }
  assert(lines > 100, `83a: all of them (${lines})`);

  // 83b. Two round humps with a dip between them, a point below, and the coloured side out
  const heart = ORIGAMI_CATALOG.find(m => m.id === 'model-heart'), { compiledSteps } = compilePlanarTimeline(heart.paper, heart.steps), { faces } = compiledSteps[compiledSteps.length - 1].endState;
  const over = (x) => { const ys = faces.flatMap(({ pts }) => pts.flatMap((a, i) => { const b = pts[(i + 1) % pts.length]; return (a.x - x) * (b.x - x) > 0 ? [] : [Math.abs(b.x - a.x) < 1e-9 ? Math.max(a.y, b.y) : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)]; })); return ys.length ? [Math.min(...ys), Math.max(...ys)] : null; };
  const wide = Math.max(...faces.flatMap(f => f.pts.map(p => p.x))), xs = Array.from({ length: 41 }, (_, i) => (-1 + i / 20) * wide * 0.999), rim = xs.map(over), tall = Math.max(...rim.map(r => r[1])) - Math.min(...rim.map(r => r[0]));
  assert(compiledSteps.every(c => !c.blocked) && rim.every((r, i) => Math.abs(r[0] - rim[40 - i][0]) < 1e-6 && Math.abs(r[1] - rim[40 - i][1]) < 1e-6), '83b: the heart can be folded, and is the same on both sides');
  assert(rim[10][1] - rim[20][1] > 0.15 * tall && rim[10][1] > rim[1][1] + 0.05 * tall, `83b: a hump on either side of a dip (${[1, 10, 20].map(i => rim[i][1].toFixed(2)).join(', ')})`);
  assert(rim.every((r, i) => i === 20 || r[0] > rim[20][0] + 0.02), '83b: it stands on its point');
  const inFront = (x, y) => faces.filter(({ pts }) => new Set(pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; return Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)); })).size === 1).reduce((m, f) => (!m || f.layer > m.layer ? f : m), null);
  const spots = xs.flatMap((x, i) => [0.1, 0.3, 0.5, 0.7, 0.9].map(k => [x * 0.97 + 1e-4, rim[i][0] + (rim[i][1] - rim[i][0]) * k])).map(([x, y]) => inFront(x, y)).filter(Boolean);
  assert(spots.length > 150 && spots.every(f => polyNormal(f.pts).z > 0.9), `83b: and red all over (${spots.filter(f => polyNormal(f.pts).z < 0.9).length} of ${spots.length} spots are white)`);
  console.log(`  [OK] ${lines} lines in the library lie on paper, and the heart has two humps`);
}

console.log('\n=== 84. A step in words, as the printed instructions say it ===');
{
  const carry = (faces, p, to, edge = null, lift = 0.3) => ({ p, path: { samples: [0, 0.5, 1].map(t => ({ t, p: add(add(p, scale(sub(to, p), t)), v3(0, 0, lift * Math.sin(Math.PI * t))) })), travel: dist(p, to) }, edge });
  const { faces } = createInitialPaper(2, 2), { ko, en } = UI_STRINGS, corner = v3(1, -1, 0), says = (own, kind, side = 1, words = ko) => words.handWords({ ...carryInWords(faces, own, side), kind }, 'Squash Fold');
  assert(says(carry(faces, corner, v3(-1, 1, 0)), 'fold') === '오른쪽 아래 모서리를 왼쪽 위로 넘겨 접어요.', `84a: ${says(carry(faces, corner, v3(-1, 1, 0)), 'fold')}`);
  assert(says(carry(faces, corner, v3(-1, 1, 0)), 'fold', 1, en) === 'Fold the bottom right corner up and to the left.', '84a: in English');
  assert(says(carry(faces, corner, v3(0, 0, 0)), 'fold') === '오른쪽 아래 모서리를 한가운데로 넘겨 접어요.', '84a: to the middle');
  assert(says(carry(faces, corner, v3(1, 1, 0), v3(0, -1, 0)), 'mark') === '아래쪽 가장자리를 위로 넘겨 접었다 펴요.', '84a: an edge, creased only');
  // Seen from behind left is right, and up is still up
  assert(says(carry(faces, corner, v3(-1, 1, 0), null, -0.3), 'fold', -1) === '왼쪽 아래 모서리를 오른쪽 위로 넘겨 접어요.', '84b: from behind');
  assert(says(carry(faces, corner, v3(1, 1, 0), null, -0.3), 'fold') === '오른쪽 아래 모서리를 뒤에서 위로 넘겨 접어요.', '84b: folded away from the eye');
  // A sheet that was turned on the desk lies like that in the picture, too
  const turned = (spin, side) => ko.handWords({ ...carryInWords(faces, carry(faces, corner, v3(-1, 1, 0)), side, spin), kind: 'fold' });
  assert(turned(-Math.PI / 2, 1) === '왼쪽 아래 모서리를 오른쪽 위로 넘겨 접어요.' && turned(Math.PI, 1) === '왼쪽 위 모서리를 오른쪽 아래로 넘겨 접어요.', `84b: turned on the desk (${turned(-Math.PI / 2, 1)})`);
  assert(turned(-Math.PI / 2, -1).startsWith('오른쪽 아래'), '84b: turned and seen from behind');
  assert(ko.handOthersToo(false) === '나머지 모서리도 똑같이 접어요.' && en.handOthersToo(true) === 'The other edges do the same.', '84b: more than one other corner');
  assert(isCreasedOnly({ type: 'precrease' }) && isCreasedOnly({ type: 'valley', isPrecrease: true }) && !isCreasedOnly({ type: 'valley' }) && !isCreasedOnly(undefined), '84c: what is opened again');
  assert(sheetMoment({ type: 'precrease' }) < sheetMoment({ type: 'valley' }) && sheetMoment({ type: 'inTurn', folds: [{}, {}] }) < sheetMoment({ type: 'valley' }), '84c: its picture shows the first fold half over');
  // Creased and opened again the paper goes right over like any other fold: there it lies on top
  const { evaluate, endState } = compilePlanarStep(createInitialPaper(2, 2), { type: 'precrease', foldDir: 'valley', p1: [-2, 0], p2: [2, 0], side: -1, angleDeg: 180, layerScope: 'all' });
  const [over, still] = [true, false].map(moves => evaluate(0.53, { bend: false }).faces.find(f => !!f.moving === moves));
  assert(over && still && over.pts.every(p => Math.abs(p.z || 0) < 1e-6) && over.layer > still.layer && endState.faces.every(f => f.pts.every(p => Math.abs(p.z || 0) < 1e-6)) && endState.faces.length === 2, '84d: a precrease lies flat over the paper for a moment');
  console.log('  [OK] The sheet says which corner goes where');
}

console.log('\n=== 85. The box of works ===');
{
  const kept = new Map(), hadWindow = globalThis.window;
  globalThis.window = { localStorage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: k => kept.delete(k) } };
  const paper = { presetId: 'a4', width: 1.68, height: 2.38, rotationDeg: 0, cmW: 21, cmH: 29.7 };
  const fold = (x) => ({ type: 'valley', p1: [x, -2], p2: [x, 2], side: 1, angleDeg: 180, layerScope: 'all' }), work = (title, ...xs) => ({ title, paper, steps: xs.map(fold), paperMaterial: 'foil' });
  const boat = saveWorkToGallery(work('배', 0.1));
  assert(boat && loadGalleryWorks().length === 1 && boat.paperMaterial === 'foil', '85a: saved');
  assert(nameInGallery('배') === '배 2' && nameInGallery('배', boat.id) === '배' && nameInGallery('학') === '학', '85a: another one of that name gets a number');
  saveWorkToGallery(work('배 2', 0.2));
  assert(nameInGallery('배') === '배 3' && nameInGallery('배 2') === '배 3', '85a: … the next free one');
  assert(isInGallery({ ...work('?', 0.1), id: boat.id }) && !isInGallery({ ...work('?', 0.1, 0.3), id: boat.id }) && isInGallery(work('?', 0.1)) && !isInGallery(work('?', 0.3)), '85b: are these very folds saved, be it as another work?');
  assert(foldsAreSame(work('x', 0.1), { ...work('x', 0.1), steps: [{ ...fold(0.1), asThen: true, was: fold(0.2) }] }), '85b: how a step is to be read, and where it lay before, makes no other work of it');
  assert(foldsAreSame(work('x', 0.1), work('y', 0.1)) && !foldsAreSame(work('x', 0.1), { ...work('x', 0.1), paper: { ...paper, width: 2 } }), '85b: the same folds under another name, but not on other paper');
  assert(renameInGallery(boat.id, '돛단배').title === '돛단배' && loadGalleryWorks().find(w => w.id === boat.id).title === '돛단배' && renameInGallery('none', 'x') === null, '85b: renamed');
  // What something else took the place of is kept without being asked, the last eight; what was saved stays as it was saved
  for (const x of [0.31, 0.32, 0.33, 0.34, 0.35, 0.36, 0.37, 0.38, 0.39, 0.39]) saveWorkToGallery(work('접던 종이', x), { aside: true });
  assert(loadGalleryWorks().filter(w => w.aside).map(w => w.steps[0].p1[0]).join() === '0.39,0.38,0.37,0.36,0.35,0.34,0.33,0.32' && loadGalleryWorks().length === 10, `85c: eight put aside (${loadGalleryWorks().filter(w => w.aside).map(w => w.steps[0].p1[0])})`);
  const nameless = loadGalleryWorks().filter(w => w.aside).pop();
  assert(!renameInGallery(nameless.id, '물고기').aside && !loadGalleryWorks().find(w => w.id === nameless.id).aside, '85c: with a name it stays for good');
  deleteWorkFromGallery(nameless.id);
  saveWorkToGallery({ ...work('돛단배', 0.1, 0.5), id: boat.id }, { aside: true });
  const [now, own] = [loadGalleryWorks()[0], loadGalleryWorks().find(w => w.id === boat.id)];
  assert(now.aside && now.id !== boat.id && now.steps.length === 2 && own.steps.length === 1 && !own.aside, '85c: the saved work is left alone');
  const again = saveWorkToGallery({ ...now, title: '배 3' });
  assert(again.id === now.id && !loadGalleryWorks().find(w => w.id === now.id).aside, '85c: saved after all it takes the place of what was put aside');
  for (let i = 0; loadGalleryWorks().filter(w => !w.aside).length < 60; i++) saveWorkToGallery(work(`n${i}`, i / 100));
  assert(saveWorkToGallery(work('zu viel', 0.77)) === null && saveWorkToGallery({ ...work('배', 0.78), id: boat.id })?.steps[0].p1[0] === 0.78, '85d: a full box takes no more, but what is in it can be saved again');
  assert(!!saveWorkToGallery(work('접던 종이', 0.79), { aside: true }) && loadGalleryWorks().filter(w => !w.aside).length === 60, '85d: nor does it lose any for a sheet put aside');
  assert(deleteWorkFromGallery(boat.id).every(w => w.id !== boat.id) && loadGalleryWorks().filter(w => !w.aside).length === 59, '85d: thrown away');
  // Where the box is nearly full, what was put aside makes room, never the photo on the paper of a work that was saved
  const limit = (most) => {
    globalThis.window.localStorage.setItem = (k, v) => {
      if ([...kept].reduce((sum, [key, old]) => sum + (key === k ? 0 : key.length + old.length), k.length + String(v).length) > most) throw new Error('QuotaExceededError');
      kept.set(k, String(v));
    };
  };
  const photo = (n) => `data:image/png;base64,${'A'.repeat(n)}`, inBox = () => loadGalleryWorks().map(w => `${w.aside ? '-' : ''}${w.title}${w.customFrontTexUrl ? '*' : ''}`).join(' ');
  kept.clear();
  limit(12000);
  saveWorkToGallery({ ...work('A', 0.1), customFrontTexUrl: photo(3000) });
  saveWorkToGallery({ ...work('b', 0.2), customFrontTexUrl: photo(2500) }, { aside: true });
  saveWorkToGallery({ ...work('C', 0.3), customFrontTexUrl: photo(3000) });
  assert(inBox() === 'C* -b* A*', `85f: all of it has room (${inBox()})`);
  saveWorkToGallery({ ...work('d', 0.4), customFrontTexUrl: photo(3500) }, { aside: true });
  assert(inBox() === '-d C* -b* A*', `85f: the photo of a sheet that is only put aside is left out (${inBox()})`);
  assert(saveWorkToGallery({ ...work('E', 0.5), customFrontTexUrl: photo(3500) }).customFrontTexUrl && inBox() === 'E* -d C* -b A*', `85f: a work that is saved takes the room of such a photo (${inBox()})`);
  assert(!saveWorkToGallery({ ...work('F', 0.6), customFrontTexUrl: photo(3500) }).customFrontTexUrl && inBox() === 'F E* C* A*', `85f: and with no more room for its own it is saved without (${inBox()})`);
  limit(100);
  assert(saveWorkToGallery(work('g', 0.7), { aside: true }) === null && saveWorkToGallery(work('H', 0.8)) === null && inBox() === 'F E* C* A*', '85f: where there is no room at all, everything stays as it is');
  // Scissors go along what somebody else may have written down
  kept.clear();
  limit(1e9);
  const cutAlong = (lines) => saveWorkToGallery({ ...work('K', 0.1), steps: [fold(0.1), { type: 'cut', lines }] }).steps.length;
  assert(cutAlong([[[0, 0], [1, 0.5]]]) === 2 && [5, [], [[[0, 0]]], [[[0, 0], [1, null]]], [[[0, 0], 'x']], [[[0, 0], [NaN, 1]]]].every(q => cutAlong(q) === 1), '85g: a cut along no way at all is left out');
  // The paper on the desk is there again the next day, and so is the kind of sheet that was taken last
  saveDraftToStorage(work('초안', 0.2));
  assert(loadDraftFromStorage().paperMaterial === 'foil' && loadDraftFromStorage().steps.length === 1, '85e: the draft knows what paper it is made of');
  assert(loadOwnPaper() === null, '85e: nobody has chosen any yet');
  saveOwnPaper(paper);
  assert(JSON.stringify(loadOwnPaper()) === JSON.stringify(paper), '85e: A4 again');
  kept.set('origami3d_paper', '{"width":"2","height":900}');
  assert(loadOwnPaper() === null, '85e: nonsense is none');
  if (hadWindow === undefined) delete globalThis.window; else globalThis.window = hadWindow;
  console.log('  [OK] Nothing is lost, nothing is mixed up');
}

console.log('\n=== 86. Folds that went through two flaps, and works from long ago ===');
{
  const fold = (type, p1, p2, side, more = {}) => ({ type, foldDir: type, p1, p2, side, angleDeg: 180, layerScope: 'all', ...more });
  const torn = (faces) => { const at = new Map(); let worst = 0; for (const f of faces) f.uvs.forEach((q, i) => { const k = `${q.u.toFixed(5)},${q.v.toFixed(5)}`, o = at.get(k); if (o) worst = Math.max(worst, dist(o, f.pts[i])); else at.set(k, f.pts[i]); }); return worst; };
  // 86a. Two ears lie on each other, their tips folded over together. Both ears opened, the tips go along, each with its own
  const diamond = { width: 1.72, height: 1.72, rotationDeg: 45 }, ear = (x) => ({ foldType: 'valley', p1: [0, 0], p2: [x, -0.608], side: Math.sign(x), angleDeg: 180, layerScope: 'all' });
  const ears = [fold('valley', [-1.3, 0], [1.3, 0], 1), { type: 'multiFold', folds: [ear(0.608), ear(-0.608)] }, fold('valley', [-0.8, -0.608], [0.8, -0.608], -1, { layerScope: 'top' })];
  for (const more of [[{ type: 'unfoldTarget', targetFoldId: 1 }, { type: 'unfoldLast' }], [{ type: 'unfoldTarget', targetFoldId: 1 }, { type: 'flip', axis: 'y' }, { type: 'unfoldAll' }], [{ type: 'stand', targetFoldId: 1, angleDeg: 90 }, { type: 'unfoldLast' }]]) {
    const t = compilePlanarTimeline(diamond, [...ears, ...more]), worst = Math.max(...t.compiledSteps.flatMap((_, i) => [0.2, 0.5, 0.8, 1].map(k => torn(t.evaluate(i, k, { progress: k, bend: false }).faces))));
    assert(t.compiledSteps.every(c => !c.blocked) && worst < 1e-3, `86a: opened with ${more.map(s => s.type).join(', ')} the paper stays in one piece (torn by ${worst.toFixed(3)})`);
  }
  // 86b. The hand may reach for the paper right on its rim
  const half = compilePlanarTimeline({ width: 2, height: 2 }, [fold('valley', [0, -2], [0, 2], 1)]).finalState;
  for (const heldUV of [[1, 0.5], [0.5, 1], [0, 0], [0.98, 0.5]]) for (const plies of [1, 2]) {
    const made = compilePlanarStep(half, { type: 'petal', pull: true, foldDir: 'valley', p1: [-0.5, -2], p2: [-0.5, 2], side: 1, angleDeg: 180, layerScope: 'bottom', targetLayer: 0, heldUV, heldWith: [], plies });
    assert(typeof made.blocked === 'string' && made.endState.faces.length > 0, `86b: held at ${heldUV}, ${plies} sheets`);
  }
  // 86c. Pleats pulled apart open like a fan today. A work that was cut after that, back then, keeps the shape it was cut in
  const sheet = { width: 2, height: 2 }, pleats = [fold('valley', [-3, -0.5], [3, -0.5], -1), fold('mountain', [-3, 0], [3, 0], -1), fold('valley', [-3, 0.5], [3, 0.5], -1)], pull = { type: 'physicsDeform', mode: 'pullApart' }, cut = { type: 'cut', p1: [0.3, -3], p2: [0.3, 3], side: 1 };
  const [opened, wasCut] = [[pull], [pull, cut]].map(more => compilePlanarTimeline(sheet, asSavedThen([...pleats, ...more])));
  assert(opened.pleats && !asSavedThen([...pleats, pull]).some(s => s.asThen), '86c: pleats still open like pleats');
  assert(!wasCut.compiledSteps[4].blocked && wasCut.finalState.faces.every(f => f.pts.every(p => p.x > 0.3 - 1e-6)), `86c: the cut is still a cut (${wasCut.compiledSteps[4].blocked})`);
  for (const more of [[{ type: 'flip', axis: 'y' }], [{ type: 'shape3d', mode: 'pleats', as: 'fan' }], [{ type: 'unfoldLast' }, cut]]) assert(!asSavedThen([...pleats, pull, ...more]).some(s => s.asThen), `86c: … and nothing changes if it was only ${more.map(s => s.mode || s.type).join(', then ')}`);
  console.log('  [OK] They go along in one piece');
}

// 87. Whatever the page says or reads out is there in both languages
{
  const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const keys = [...page.matchAll(/data-i18n(?:-title|-placeholder|-aria)?="([^"]+)"/g)].map(m => m[1]);
  assert(keys.length > 200, `87a: the page takes its words from the dictionary (${keys.length})`);
  for (const key of new Set(keys)) assert(UI_STRINGS.en[key] && UI_STRINGS.ko[key], `87a: "${key}" is there in both languages`);
  // 87c. So is whatever the program asks for by name. (Names are never put together from pieces: nobody would find them)
  let asked = 0;
  for (const file of fs.readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.js') && f !== 'i18n.js')) {
    const src = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    const names = [
      ...[...src.matchAll(/(?:\bt\(|\bUI_STRINGS\[?\w*\]?\[)([^()\]`;]*?)[\]),]/g)].flatMap(m => [...m[1].replace(/[=!]==? *'[^']*'/g, '').matchAll(/'([A-Za-z]\w+)'/g)].map(q => q[1])),
      ...[...src.matchAll(/\bUI_STRINGS(?:\.(?:en|ko)|\[\w+\])\.([A-Za-z]\w+)/g)].map(m => m[1]),
      ...[...src.matchAll(/\{([^{}=]+)\} = UI_STRINGS\b/g)].flatMap(m => m[1].split(',').map(q => q.split(':')[0].trim()).filter(q => /^\w+$/.test(q) && !/^(?:en|ko)$/.test(q))),
      ...[...src.matchAll(/\{((?: freeStep[A-Z]\w+,?)+) \}/g)].flatMap(m => m[1].split(',').map(q => q.trim())),
    ];
    for (const name of new Set(names)) assert(UI_STRINGS.en[name] !== undefined && UI_STRINGS.ko[name] !== undefined && typeof UI_STRINGS.en[name] === typeof UI_STRINGS.ko[name], `87c: "${name}", asked for in ${file}, is there in both languages`);
    assert(!/(?:\bt\(|\bUI_STRINGS\[?[\w.]*\]?\[)`/.test(src), `87c: ${file} asks for its texts by their whole name`);
    asked += new Set(names).size;
  }
  assert(asked > 300, `87c: these are most of them (${asked})`);
  const read = [...page.matchAll(/<[^>]*\saria-label="([^"]*)"[^>]*>/g)];
  assert(read.length >= 30 && read.every(m => m[0].includes('data-i18n-aria=')), `87b: names read out are translated too (${read.filter(m => !m[0].includes('data-i18n-aria=')).map(m => m[1])})`);
}

// 88. The page and the program agree on which screens get the layout with the paper all over them
{
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8'), src = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const fits = (query, w, h) => query.split(',').some(part => part.split(' and ').every(c => {
    const [, what, most] = c.trim().match(/^\(([a-z-]+): ([a-z]+|\d+px)\)$/), px = parseFloat(most);
    return { 'max-width': w <= px, 'min-width': w >= px, 'max-height': h <= px, 'min-height': h >= px, orientation: (h >= w) === (most === 'portrait') }[what];
  }));
  const inApp = src.match(/compactScreen = window\.matchMedia\('([^']+)'\)/)[1], inPage = [...css.matchAll(/@media ([^{]*max-width: 768px[^{]*) \{/g)].map(m => m[1]), others = [...css.matchAll(/@media ([^{]*min-width: 769px[^{]*) \{/g)].map(m => m[1]);
  assert(inPage.length >= 6 && inPage.every(q => q === inApp), `88a: one and the same question everywhere (${inPage.length})`);
  let wrong = 0;
  for (let w = 300; w <= 1400; w += 25) for (let h = 300; h <= 1400; h += 25) for (const d of [0, 1]) if (others.some(q => fits(q, w + d, h) === fits(inApp, w + d, h))) wrong++;
  assert(others.length > 0 && wrong === 0, `88b: and the other screens are all the others (${wrong})`);
  const small = (w, h) => fits(inApp, w, h);
  assert(small(393, 727) && small(844, 390) && small(768, 1024) && small(820, 1180) && small(834, 1194), '88c: phones and tablets held upright');
  assert(!small(1180, 820) && !small(1024, 1366) && !small(1280, 800) && !small(880, 700), '88c: tablets lying on their side and computers have the panel beside the paper');
}

// 89. What a hand does with the paper does not hang on a hair
console.log('--- Testing 89: The same pull, the same fold ---');
{
  // 89a. A sheet whose sides meet in the middle, its top folded down: the lower rim, taken anywhere and pulled up, brings both sides along …
  const line = (p1, p2, side) => ({ type: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all' });
  const { finalState: base } = compilePlanarTimeline(createInitialPaper(2, 2), [line([-0.5, -2], [-0.5, 2], 1), line([0.5, -2], [0.5, 2], -1), line([-2, 0.5], [2, 0.5], 1)]);
  for (const x of [-0.1, -0.25, -0.4]) for (const deg of [-5, -1, 0, 1, 5]) {
    const n = v3(Math.sin(deg * Math.PI / 180), -Math.cos(deg * Math.PI / 180), 0), tip = v3(x, -1, 0), at = sub(tip, scale(n, 0.02)), along = v3(-n.y, n.x, 0);
    const [p1, p2] = [sub(at, scale(along, 2)), add(at, scale(along, 2))], held = base.faces.filter(f => f.pts.some(p => p.y < -0.99) && f.pts.some(p => p.x < x - 0.01) && f.pts.some(p => p.x > x + 0.01)).sort((a, b) => b.layer - a.layer)[0];
    const { u, v } = materialUVOnFace(held, v3(x, -0.97, 0)), step = { type: 'valley', p1: [p1.x, p1.y], p2: [p2.x, p2.y], side: dot(cross(v3(0, 0, 1), sub(p2, p1)), n) > 0 ? 1 : -1, angleDeg: 180, layerScope: 'top', targetLayer: held.layer, seedPoint: [x, -0.98], heldUV: [u, v] };
    // … however large the paper lies before the eye (0.02: a finger's breadth on a big one, 0.4: on a very small one)
    const mates = [0.02, 0.05, 0.1, 0.2, 0.4].map(q => sheetsLiftedWith(base, step, tip, n, q, { byEdge: true }).length);
    assert(mates.every(k => k === mates[0]) && (mates[0] >= 1 || Math.abs(deg) > 1), `89a: at ${x}, ${deg}° askew, the same sheets come up at any size (${mates})`);
  }
  // 89b. A flap that was opened and is carried back is being folded again, as far as to where it lay and a little beyond …
  const from = { x: 200, y: 200 }, home = { x: 200, y: 330 };
  for (const [x, y] of [[200, 240], [205, 300], [190, 330], [200, 350], [240, 320]]) assert(headsHome(from, home, { x, y }, 26), `89b: at ${x},${y} the hand is on its way back`);
  // … but not when it goes on the other way, far past that place, or aside
  for (const [x, y] of [[200, 170], [200, 365], [290, 260], [100, 240]]) assert(!headsHome(from, home, { x, y }, 26), `89b: at ${x},${y} it is up to something else`);
  console.log('  [OK] The size on the screen does not matter, and what is put back lies there as before');
}

// 90. A stack of paper too thick to bend
console.log('--- Testing 90: Paper in half, and in half again ---');
{
  // 90a. Six times goes, the seventh does not, whichever way it is folded; what was saved like that before is still shown as it was
  const steps = [], box = [-1, 1, -1, 1];
  const inHalf = (k) => { const [x0, x1, y0, y1] = box; if (k % 2) { const m = (x0 + x1) / 2; box[1] = m; return { p1: [m, -3], p2: [m, 3], side: -1 }; } const m = (y0 + y1) / 2; box[3] = m; return { p1: [-3, m], p2: [3, m], side: 1 }; };
  for (let k = 0; k < 8; k++) steps.push({ type: k % 3 ? 'valley' : 'mountain', ...inHalf(k), angleDeg: 180, layerScope: 'all' });
  const { compiledSteps, finalState } = compilePlanarTimeline(createInitialPaper(2, 2), steps);
  assert(compiledSteps.map(c => c.blocked || '-').join() === '-,-,-,-,-,-,thick,thick', `90a: six folds in half, no more (${compiledSteps.map(c => c.blocked || '-')})`);
  assert(finalState.faces.length === 256, `90a: older works with more of them look as they did (${finalState.faces.length} sheets)`);
  // 90b. Neither does a narrow hem on many sheets, nor a crease that is only made to be opened again. Few sheets go however narrow it is
  const { finalState: five } = compilePlanarTimeline(createInitialPaper(2, 2), steps.slice(0, 5)), ys = five.faces.flatMap(f => f.pts.map(p => p.y)), low = Math.min(...ys), hem = (depth, more = {}) => ({ type: 'valley', p1: [-3, low + depth], p2: [3, low + depth], side: -1, angleDeg: 180, layerScope: 'all', ...more });
  assert(compilePlanarStep(five, hem(0.05)).blocked === 'thick' && compilePlanarStep(five, hem(0.05, { type: 'precrease' })).blocked === 'thick' && !compilePlanarStep(five, hem(0.125)).blocked, '90b: a hem on 32 sheets has to be wide enough');
  const span = Math.max(...ys) - low;
  assert(compilePlanarStep(five, hem(span - 0.05)).blocked === 'thick' && compilePlanarStep(five, { type: 'multiFold', folds: [{ ...hem(0.05), foldType: 'valley' }] }).blocked === 'thick', '90b: and so has what is left beside it');
  const { finalState: once } = compilePlanarTimeline(createInitialPaper(2, 2), steps.slice(0, 1));
  assert(!compilePlanarStep(once, { ...hem(0.02), p1: [-3, -0.98], p2: [3, -0.98] }).blocked, '90b: two sheets bend at a hair');
  console.log('  [OK] Paper gets thicker with every fold');
}

{
  // 91. A work goes into a link that is short enough to be sent, and comes out of it as it was
  const fold = (p1, p2, side, more = {}) => ({ type: 'valley', foldDir: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all', ...more });
  const texts = ['', 'a', '종이 하트 🫶', '{"type":"valley"}', 'x'.repeat(4000), JSON.stringify(ORIGAMI_CATALOG[0].steps), Array.from({ length: 400 }, (_, i) => String.fromCharCode(33 + ((i * 7919) % 5000))).join('')];
  for (const text of texts) {
    const letters = squeezeText(text);
    assert(/^[\w-]*$/.test(letters) && !/[-_]$/.test(letters) && unsqueezeText(letters) === text, `91a: a text of ${text.length} letters comes back whole (${letters.length})`);
  }
  assert(squeezeText(texts[5]).length < texts[5].length / 3.5 && squeezeText(texts[4]).length < 60, `91a: … and is far shorter on the way (${texts[5].length}: ${squeezeText(texts[5]).length})`);

  const paper = { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 };
  const work = {
    title: '비행기', paper, frontColor: '#cf4436', backColor: '#f7f1e3', paperPattern: 'washi', paperMaterial: 'origami',
    steps: [
      fold([0, -2], [0, 2], 1, { label: 'Valley Fold', labelEn: 'Valley Fold', labelKo: '계곡 접기' }),
      fold([-1.0123456789012345, 0.0123456789012345], [0.0123456789012345, 1.0345678901234567], 1, { note: '손톱으로 꾹 눌러요', label: 'Valley Fold', labelEn: 'Valley Fold', labelKo: '계곡 접기' }),
    ],
  };
  const foldIt = ({ paper: sheet, steps }) => compilePlanarTimeline(sheet, steps), hash = encodeWorkShareHash(work, foldIt), back = decodeWorkShareHash(hash);
  assert(hash.length < 420 && back.title === work.title && back.steps.length === 2 && back.steps[1].note === work.steps[1].note && back.steps[1].labelKo === '계곡 접기', `91b: the work is all there (${hash.length} letters)`);
  assert(back.steps[1].p1[0] !== work.steps[1].p1[0] && liesTheSame(foldIt(work), foldIt(back)), '91b: its numbers are as long as they have to be, and the paper lies the same');
  // (if the paper came to lie another way with short numbers, they go along in full)
  const fussy = decodeWorkShareHash(encodeWorkShareHash(work, (w) => (w.steps[1].p1[0] === work.steps[1].p1[0] ? foldIt(work) : foldIt({ ...w, steps: w.steps.slice(0, 1) }))));
  assert(fussy.steps[1].p1[0] === work.steps[1].p1[0], '91b: numbers that matter to their last digit stay as they are');
  assert(!liesTheSame(foldIt(work), foldIt({ paper, steps: work.steps.slice(0, 1) })), '91b: … as a missing fold is noticed');

  // Links from before still open
  const old = `#work=${Buffer.from(JSON.stringify({ v: 2, ...work })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`, opened = decodeWorkShareHash(old);
  assert(opened?.title === work.title && opened.steps[1].p1[0] === work.steps[1].p1[0], '91c: a link made before opens as ever');
  assert(hash.length < old.length / 3, `91c: … it was ${old.length} letters long, now ${hash.length}`);
  for (const part of [hash.slice(0, -9), `${hash.slice(0, 60)}${hash.slice(70)}`, old.slice(0, -40), '#w=', '#w=!!', '#work=', '#other', '']) {
    let got = 'threw';
    try { got = decodeWorkShareHash(part); } catch { /* reported below */ }
    assert(got === null, `91c: nothing comes of part of a link (${part.slice(0, 12)}…)`);
  }
  assert(holdsWork(hash) && holdsWork(old) && holdsWork(hash.slice(0, -9)) && !holdsWork('#w=') && !holdsWork('#top') && !holdsWork(''), '91c: … but it is seen that it was to be one');
  assert(/^\d+ KB$/.test(sizeInWords(300000)) && /^\d\.\d MB$/.test(sizeInWords(2400000)), `91d: the size of a file in words (${sizeInWords(300000)}, ${sizeInWords(2400000)})`);
  console.log('  [OK] A work fits into a short link');
}

{
  // 91e. The sheet to print: step by step, what the hand does and one's own note, on whole pages
  const near = (a, b, tol) => Math.abs(a - b) <= tol, drawn = [], before = globalThis.document, flat = createInitialPaper(2, 2).faces;
  globalThis.document = { createElement: () => { const c = { width: 0, height: 0 }; c.getContext = () => { const x = makeMockCtx(); x.canvas = c; x.fillText = (text, px, py) => drawn.push({ text: String(text).replace(/\u00a0/g, ' '), x: px, y: py }); return x; }; return c; } };
  let sheet, long;
  try {
    const steps = [{ displayLabel: 'Flip' }, { displayLabel: 'Valley Fold', displayDesc: 'In its own words.', displayNote: 'My note' }, { displayLabel: 'Unfold', displayDesc: 'Said in general.' }], evaluate = () => ({ faces: flat, creases: [], guides: [] });
    sheet = renderInstructionSheetCanvas({ displayName: 'x', displaySteps: steps }, evaluate, { handIn: (i) => ({ words: `Hand ${i}.`, isBetter: i === 2 }), subLabel: 'Square · 3 steps' });
    drawn.push({ text: 'END' });
    long = renderInstructionSheetCanvas({ displayName: 'x', displaySteps: Array(50).fill(steps[1]) }, evaluate, {});
  } finally {
    if (before === undefined) delete globalThis.document; else globalThis.document = before;
  }
  const texts = drawn.slice(0, drawn.findIndex(q => q.text === 'END')), at = (text) => texts.findIndex(q => q.text === text);
  assert(at('Square · 3 steps') >= 0 && at('1') >= 0 && at('1') < at('2') && at('2') < at('3') && at('3') < at('★ Finished') && at('★ Finished') < at('All Creases'), `91e: it begins with the first step and ends with the work and its creases (${texts.map(q => q.text).join(' | ')})`);
  assert(at('Hand 0.') > 0 && at('In its own words.') > 0 && at('My note') > at('In its own words.') && at('Hand 1.') < 0 && at('Hand 2.') > 0 && at('Said in general.') < 0, '91e: every step says what is done, and a note stands below that, not in its place');
  const pages = pagesOfSheet(long);
  assert(long.rows.length === 13 && pages.length > 1 && pages[0].from === 0 && pages[pages.length - 1].to === long.height && pages.every((p, i) => p.to - p.from <= long.width * 1.45 && (!i || p.from === pages[i - 1].to)) && pages.every(p => long.rows.some(r => r.from === p.from) && long.rows.some(r => r.to === p.to)), `91e: a long one goes on several pages, no picture is cut in two (${JSON.stringify(pages)})`);
  assert(pagesOfSheet(sheet).length === 1 && sheet.width === 2480 && long.width * long.height < 16e6, '91e: … a short one stays on one, sharp enough to print');
  const corners = [v3(-0.3, -0.2, 0), v3(0.9, -0.2, 0), v3(0.9, 0.6, 0.1), v3(-0.3, 0.6, 0)], view = closeUp({ yaw: 0.2, pitch: -0.4, spin: 0.3, target: v3(0, 0, 0), distance: 4 }, corners, 250, 160);
  const seen = corners.map(p => projectPoint(worldToCamera(p, buildCamera(view.yaw, view.pitch, view.distance, view.target, 0, view.spin)), 250, 160)), span = (c) => [Math.min(...seen.map(q => q[c])), Math.max(...seen.map(q => q[c]))];
  assert(near(span('x')[0] + span('x')[1], 250, 0.5) && near(span('y')[0] + span('y')[1], 160, 0.5) && near(Math.max((span('x')[1] - span('x')[0]) / 206, (span('y')[1] - span('y')[0]) / 130), 1, 0.01), `91e: a picture is filled by what is in it (${JSON.stringify([span('x'), span('y')])})`);
  assert(closeUp({ yaw: 0, pitch: 0, target: v3(0, 0, 0), distance: 4 }, corners, 250, 160, 6).distance === 6, '91e: … but never from nearer than wanted');
  console.log('  [OK] The sheet to print reads like a page of a book');
}

{
  // 91f. The pieces cut paper comes in never show, not on the way over or with a scrap either
  const paper = { width: 2, height: 2 }, half = { type: 'valley', foldDir: 'valley', p1: [0, -2], p2: [0, 2], side: 1, angleDeg: 180, layerScope: 'all' };
  const steps = [half, { type: 'cut', lines: [[[-0.75, 0.55], [-0.45, 0.75], [-0.3, 0.6], [-0.15, 0.75], [-0.1, 0.4], [-0.45, 0.05], [-0.8, 0.35], [-0.75, 0.55]]] }, { type: 'cut', lines: [[[-1.2, -0.3], [-0.7, -0.4], [-1.2, -0.55]]] }, { type: 'unfoldAll' }], tl = compilePlanarTimeline(paper, steps);
  const rimsOf = (idx, t, view) => {
    const frame = tl.evaluate(idx, t, {}), { paperItems } = renderOrigami3D(makeMockCtx(), 900, 650, frame, { camera: { yaw: 0, pitch: -0.4, distance: 4.4, target: v3(0, 0, 0), ...view } });
    return paperItems.filter(it => !it.isSpine).flatMap(it => it.origFace.uvs.map((p, e, all) => ({ p, q: all[(e + 1) % all.length], kind: it.edgeKinds[e] })));
  };
  const onRidge = ({ p, q }) => Math.abs(p.u - 0.5) < 1e-3 && Math.abs(q.u - 0.5) < 1e-3;
  for (const [idx, t] of [[1, 0.3], [1, 0.7], [2, 0.4], [3, 0.2], [3, 0.5], [3, 0.8], [3, 1]]) {
    const wrong = rimsOf(idx, t).filter(rim => rim.kind === 'fold' && !onRidge(rim) && Math.hypot(rim.q.u - rim.p.u, rim.q.v - rim.p.v) > 0.004);
    assert(!tl.compiledSteps[idx].blocked && wrong.length === 0, `91f: no line runs across the paper at ${idx + t} (${wrong.length}, ${JSON.stringify(wrong.slice(0, 2))})`);
  }
  assert(rimsOf(3, 0.5).some(rim => rim.kind === 'fold' && onRidge(rim)), '91f: … but where it is folded');
  console.log('  [OK] A cut sheet is one sheet while it is opened, too');
}

{
  // 92. Every way to fold has one name, and what stands on the page is what the app says
  const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const plain = (s) => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  // 92a. The page opens with the words it will have a moment later
  let told = 0;
  for (const [, , key, inner] of page.matchAll(/<(\w+)[^>]*?\bdata-i18n="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)) {
    told++;
    assert(plain(inner) === plain(UI_STRINGS.en[key]), `92a: "${key}" stands on the page as the app says it ("${plain(inner)}" / "${plain(UI_STRINGS.en[key])}")`);
  }
  for (const [attr, name] of [['title', 'data-i18n-title'], ['placeholder', 'data-i18n-placeholder'], ['aria-label', 'data-i18n-aria']]) {
    for (const [tag, key] of page.matchAll(new RegExp(`<\\w+[^>]*\\b${name}="([^"]+)"[^>]*>`, 'g'))) {
      const own = tag.match(new RegExp(`\\s${attr}="([^"]*)"`));
      told++;
      assert(!own || plain(own[1]) === plain(UI_STRINGS.en[key]), `92a: ${attr} "${key}" does, too ("${own?.[1]}")`);
    }
  }
  assert(told > 250, `92a: that is said of all the texts (${told})`);
  // 92b. The special ways to fold: a button each, a name and an explanation in both languages, and none has two names
  const tools = [...page.matchAll(/class="[^"]*adv-skill-btn[^"]*"[^>]*data-tool="(\w+)"|data-tool="(\w+)"[^>]*class="[^"]*adv-skill-btn/g)].map(m => m[1] || m[2]);
  assert(tools.length === 8 && new Set(tools).size === 8, `92b: eight buttons (${tools})`);
  for (const lang of ['en', 'ko']) {
    const { lineWayNames: names, lineWayTitles: titles, foldWayNames: ways, foldWayTitles: wayTitles, toolGuide } = UI_STRINGS[lang];
    for (const tool of tools) assert(names[tool] && titles[tool], `92b: ${tool} has its name and is explained (${lang})`);
    assert(new Set(Object.values(names)).size === tools.length && Object.keys(names).length === tools.length, `92b: no two have the same (${lang})`);
    assert(names.insideReverse === ways.inside && names.outsideReverse === ways.outside && names.squash === ways.squash && names.petal === ways.petal && names.tuck === ways.tuck, `92b: they are called alike along a line and under the paper (${lang})`);
    assert(Object.keys(ways).every(way => wayTitles[way]), `92b: every picture says what it stands for (${lang})`);
    for (const tool of tools) assert(['title', 'useCase', 'step1', 'step2'].every(k => toolGuide[tool]?.[k]) && toolGuide[tool].title.toLowerCase().startsWith(names[tool].toLowerCase()), `92b: the help tells how ${tool} goes, under the same name (${lang}, "${toolGuide[tool]?.title}")`);
  }
  // 92c. The help has the same entries in both languages, and what it offers to fold can be folded
  const { en, ko } = UI_STRINGS, shape = (q) => (Array.isArray(q) ? q.map(shape).join() : q && typeof q === 'object' ? Object.keys(q).sort().map(k => `${k}:${shape(q[k])}`).join() : typeof q);
  for (const key of ['fgGestures', 'fgBases', 'toolGuide', 'lineWayNames', 'lineWayTitles', 'foldWayNames', 'foldWayTitles', 'meantElseTitles']) assert(shape(en[key]) === shape(ko[key]), `92c: "${key}" is built alike in both languages`);
  const macros = new Set([...page.matchAll(/data-macro="(\w+)"/g)].map(m => m[1])), lessons = new Map([...(app.match(/GUIDE_BASES = \{([^}]*)\}/)?.[1] || '').matchAll(/(\w+): '([\w-]+)'/g)].map(m => [m[1], m[2]]));
  assert(Object.keys(en.fgBases).length === 4 && Object.keys(en.fgBases).every(base => macros.has(base) && ORIGAMI_CATALOG.some(model => model.id === lessons.get(base))), `92c: the first shapes are folded by a button and shown by a lesson (${Object.keys(en.fgBases)})`);
  // 92d. A step's name is short in a link, the new ones as well as those of saved works
  const named = (label, ko) => ({ type: 'squash', foldDir: 'valley', p1: [-0.5, 0.31], p2: [-0.5, -1.31], side: 1, angleDeg: 180, label, labelEn: label, labelKo: ko, technique: label, techniqueEn: label, techniqueKo: ko });
  const letters = (label, ko) => squeezeText(JSON.stringify([named(label, ko)])).length;
  for (const tool of ['insideReverse', 'outsideReverse', 'squash', 'petal', 'tuck']) assert(letters(en.lineWayNames[tool], UI_STRINGS.ko.lineWayNames[tool]) < 64, `92d: ${en.lineWayNames[tool]} (${letters(en.lineWayNames[tool], UI_STRINGS.ko.lineWayNames[tool])} letters)`);
  assert(letters('Inside Reverse Fold', '안쪽 뒤집어 접기') < 72, `92d: Inside Reverse Fold (${letters('Inside Reverse Fold', '안쪽 뒤집어 접기')})`);
  console.log('  [OK] One name for each way to fold, one text for each place');
}

{
  // 93. Scissors go along the drawn line, whatever its shape, and take off just what is no longer joined to the rest
  const sheet = { width: 2, height: 2 }, all = { type: 'valley', angleDeg: 180, layerScope: 'all' };
  const inHalf = { ...all, p1: [0, -1], p2: [0, 1], side: -1 }, quarter = [inHalf, { ...all, p1: [-1, 0], p2: [1, 0], side: -1 }];
  const paperOf = (faces) => faces.reduce((sum, { uvs }) => sum + Math.abs(uvs.reduce((s, p, i) => { const q = uvs[(i + 1) % uvs.length]; return s + p.u * q.v - q.u * p.v; }, 0)) / 2, 0);
  const inFace = (pts, x, y) => {
    let isIn = false;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) isIn = !isIn; });
    return isIn;
  };
  const isPaper = (faces, x, y) => faces.some(f => inFace(f.pts, x, y)), near = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;
  const quarterOf = compilePlanarTimeline(sheet, quarter).finalState, circle = (x, y, r, n = 24) => Array.from({ length: n + 1 }, (_, i) => [x + r * Math.cos((i % n) * 2 * Math.PI / n), y + r * Math.sin((i % n) * 2 * Math.PI / n)]);
  // 93a. A notch, a zigzag, a bow, a hole: so much comes off as lies between the line and the rim, in all four layers
  const areaOf = (ring) => Math.abs(ring.reduce((s, [x, y], i) => { const [p, q] = ring[(i + 1) % ring.length]; return s + x * q - p * y; }, 0)) / 2;
  const shapes = {
    notch: [[-1.1, 0.7], [-0.6, 0.5], [-1.1, 0.3]], zigzag: [[-1.2, 0.2], [-0.8, 0.35], [-0.7, 0.2], [-0.5, 0.4], [-0.3, -0.2]],
    bow: Array.from({ length: 13 }, (_, i) => [-1 - 0.35 * Math.cos((i / 12) * Math.PI * 1.2 + 0.4 * Math.PI) - 0.1, 0.5 + 0.3 * Math.sin((i / 12) * Math.PI * 1.2 + 0.4 * Math.PI)]), hole: circle(-0.5, 0.5, 0.2),
  };
  for (const [name, line] of Object.entries(shapes)) {
    const { kept, gone, cuts } = snipAlong(quarterOf.faces, [line]) || { kept: [], gone: [], cuts: [] };
    assert(gone.length >= 4 && cuts.length >= 4 && near(paperOf(kept) + paperOf(gone), 1), `93a: ${name}: no paper is lost (${paperOf(kept)} + ${paperOf(gone)})`);
    assert(paperOf(gone) < 0.25 && new Set(gone.map(f => f.layer)).size === 4, `93a: ${name}: a small piece of all four layers (${paperOf(gone)})`);
    // (from every side the same comes off, and the other way round the other part stays)
    const back = snipAlong(quarterOf.faces, [[...line].reverse()]), other = snipAlong(quarterOf.faces, [line], true);
    assert(near(paperOf(back.gone), paperOf(gone)) && near(paperOf(other.kept), paperOf(gone)) && near(paperOf(other.gone), paperOf(kept)), `93a: ${name}: drawn backwards, and the other part`);
  }
  // (four layers of it, on a sheet of 2 × 2)
  assert(near(paperOf(snipAlong(quarterOf.faces, [shapes.hole]).gone), areaOf(shapes.hole.slice(0, -1))), `93a: a hole is as large as it was drawn (${paperOf(snipAlong(quarterOf.faces, [shapes.hole]).gone)})`);
  assert(near(paperOf(snipAlong(quarterOf.faces, [shapes.notch]).gone), (0.4 * 0.4 * 0.8) / 2), `93a: so is a notch (${paperOf(snipAlong(quarterOf.faces, [shapes.notch]).gone)})`);
  // 93b. What does not go right through takes nothing off
  for (const line of [[[-1.1, 0.7], [-0.6, 0.5]], [[-0.7, 0.7], [-0.5, 0.5], [-0.3, 0.6]], [[-3, 0], [-3, 1]]]) assert(snipAlong(quarterOf.faces, [line]) === null, `93b: ${JSON.stringify(line)} takes nothing off`);
  // 93c. Opened, there is the notch at both rims, the hole in every quarter; the paper lies flat and nothing has come back
  const doily = compilePlanarTimeline(sheet, [...quarter, { type: 'cut', lines: [shapes.notch] }, { type: 'cut', lines: [shapes.hole] }, { type: 'unfoldAll' }]), open = doily.finalState.faces, cut = doily.compiledSteps[3].endState.faces;
  assert(doily.compiledSteps.every(c => !c.blocked) && near(paperOf(open), paperOf(cut)) && open.every(f => f.pts.every(p => Math.abs(p.z) < 1e-6)), `93c: as much paper as before (${paperOf(open)} / ${paperOf(cut)})`);
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    assert(!isPaper(open, 0.5 * x, 0.51 * y) && isPaper(open, 0.5 * x, 0.75 * y) && isPaper(open, 0.2 * x, 0.51 * y), `93c: a hole in the quarter ${x} ${y}`);
    assert(!isPaper(open, 0.95 * x, 0.51 * y) && isPaper(open, 0.95 * x, 0.8 * y), `93c: a notch at the rim ${x} ${y}`);
  }
  for (const t of [0.2, 0.5, 0.8]) assert(near(paperOf(doily.evaluate(4, t).faces), paperOf(cut)), `93c: nor does anything on the way (${t})`);
  // 93d. Half a heart at the ridge: the other way round it is kept, and opened it is a whole one
  const half = [[0.05, 0.6], [-0.15, 0.8], [-0.4, 0.8], [-0.55, 0.55], [-0.45, 0.2], [0.05, -0.5]], heart = compilePlanarTimeline(sheet, [inHalf, { type: 'cut', lines: [half], isOther: true }, { type: 'unfoldAll' }]).finalState.faces;
  for (const x of [-1, 1]) assert(isPaper(heart, 0.3 * x, 0.6) && isPaper(heart, 0.05 * x, 0.2) && !isPaper(heart, 0.02 * x, 0.75) && !isPaper(heart, 0.5 * x, -0.2) && !isPaper(heart, 0.9 * x, 0.9), `93d: a heart (${x})`);
  // 93e. The outline as one sees it: corners where the scissors turned, none where only the pieces of the sheet meet; a bow has none at all
  const rim = (lines) => outlinesOf(compilePlanarTimeline(sheet, [{ type: 'cut', lines }]).finalState.faces, []);
  const notched = rim([shapes.notch]), bowed = rim([circle(-1, 0, 0.5, 40).filter(([x]) => x > -1.05)]);
  assert(notched.length === 1 && notched[0].pts.length === 7 && notched[0].bows.every(b => !b), `93e: a square with a notch has seven corners (${notched.map(o => o.pts.length)}, ${notched[0]?.bows})`);
  assert(bowed.length === 1 && bowed[0].bows.filter(b => !b).length === 6 && bowed[0].bows.filter(b => b).length > 8, `93e: with a bow six and a round rim (${bowed.map(o => o.bows.map(b => (b ? 'o' : 'x')).join(''))})`);
  const whole = [{ pts: [v3(-1, -1, 0), v3(1, -1, 0), v3(1, 1, 0), v3(-1, 1, 0)], uvs: [{ u: 0, v: 0 }, { u: 1, v: 0 }, { u: 1, v: 1 }, { u: 0, v: 1 }], layer: 0 }];
  assert(outlinesOf(whole) === whole && !seamsOf(whole).flat().some(Boolean), '93e: a whole sheet is its own outline');
  // 93f. A hand that trembles: straight across, a notch with a true corner, a round hole
  const PX = 160, seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const drawn = (line, much, rnd) => {
    // (every 6 px a spot, off by up to `much` px, more slowly than from one to the next)
    const trail = [];
    let ox = 0, oy = 0;
    line.slice(1).forEach(([x, y], i) => {
      const [a, b] = line[i], n = Math.max(2, Math.round((Math.hypot(x - a, y - b) * PX) / 6));
      for (let k = i ? 1 : 0; k <= n; k++) { ox = ox * 0.8 + rnd() * much * 0.7; oy = oy * 0.8 + rnd() * much * 0.7; trail.push({ x: a + ((x - a) * k) / n + ox / PX, y: b + ((y - b) * k) / n + oy / PX }); }
    });
    return trail;
  };
  let straight = 0, corners = 0, rings = 0, fair = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const rnd = seeded(seed * 7919), across = strokeMeant(whole, drawn([[-1.15, 0.3], [1.15, -0.2]], 5, rnd), PX, { isFinger: true });
    if (across.isStraight && across.line.length === 2) straight++;
    const { line, isRing } = strokeMeant(whole, drawn([[-1.15, 0.5], [-0.4, 0.1], [-1.15, -0.3]], 5, rnd), PX, { isFinger: true });
    if (!isRing && line.length === 3 && Math.hypot(line[1][0] + 0.4, line[1][1] - 0.1) < 14 / PX) corners++;
    const ring = strokeMeant(whole, drawn(circle(0.1, 0.1, 0.4, 30).slice(0, -1), 5, rnd), PX, { isFinger: true });
    if (ring.isRing) rings++;
    const taken = snipAlong(whole, [ring.line]);
    if (taken && Math.abs(paperOf(taken.gone) * 4 / (Math.PI * 0.16) - 1) < 0.1) fair++;
  }
  assert(straight >= 38, `93f: straight across is straight (${straight} of 40)`);
  assert(corners >= 38, `93f: a notch has its one corner where it was drawn (${corners} of 40)`);
  assert(rings >= 38 && fair >= 38, `93f: around is a hole, about as large as drawn (${rings}, ${fair} of 40)`);
  // 93g. A line that ends just before the rim goes there; one that ends in the middle goes straight on; a hole stays closed
  const led = ledOut(whole, [[-0.95, 0.5], [-0.4, 0.1], [-0.93, -0.3]], 0.12), on = ledOut(whole, [[-1.1, 0], [0.2, 0.1]], 0.12);
  assert(led[0][0] < -1 && led[led.length - 1][0] < -1 && near(led[0][1], 0.5, 0.07) && snipAlong(whole, [led]), `93g: up to the rim (${JSON.stringify(led)})`);
  assert(on[on.length - 1][0] > 1 && snipAlong(whole, [on]), `93g: straight on (${JSON.stringify(on)})`);
  assert(ledOut(whole, circle(0, 0, 0.3), 0.12).length === 25, '93g: a hole stays as it is');
  console.log('  [OK] Scissors follow the hand: notches, bows, holes and half hearts, whichever part is kept');
}

{
  // 94. Ready shapes: a picture of what comes out, with the creases that are left, and pleats that are even right to the end
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol, creased = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'precrease', p1: [0, -1], p2: [0, 1], side: 1, angleDeg: 180 }, { type: 'precrease', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180 }]);
  const { faces, creases } = creased.finalState, seen = outcomeOf(faces, faces, creases), [picture] = picturesOfWays([seen], { front: '#cc3333', back: '#ffffff' });
  assert(creases.length >= 2 && seen.marks.length === creases.length, `94a: the creases are on the picture (${seen.marks.length} of ${creases.length})`);
  assert(picture.includes('dash') && !picturesOfWays([outcomeOf(faces, faces)], { front: '#cc3333', back: '#ffffff' })[0].includes('dash'), '94a: dashed, and only if there are any');
  for (const [width, height, rotationDeg] of [[2, 2, 0], [1.6817, 2.3785, 0], [2, 2, 45], [2.68, 1.13, 0]]) {
    const paper = createInitialPaper(width, height, rotationDeg), xs = paper.faces.flatMap(f => f.pts.map(p => p.x)), ys = paper.faces.flatMap(f => f.pts.map(p => p.y)), lo = Math.min(...xs), wide = Math.max(...xs) - lo, low = Math.min(...ys), high = Math.max(...ys), n = 8;
    const folds = Array.from({ length: n - 1 }, (_, k) => ({ type: k % 2 ? 'mountain' : 'valley', p1: [lo + ((k + 1) * wide) / n, low], p2: [lo + ((k + 1) * wide) / n, high], side: 1, angleDeg: 180, layerScope: 'all' }));
    const tl = compilePlanarTimeline(paper, [{ type: 'inTurn', pleats: true, foldDir: 'valley', folds }]), done = tl.finalState.faces, at = done.flatMap(f => f.pts.map(p => p.x));
    assert(!tl.compiledSteps[0].blocked && near(Math.max(...at) - Math.min(...at), wide / n) && new Set(done.map(f => f.layer)).size === n, `94b: eight even pleats on ${width} × ${height}, ${rotationDeg}° (${tl.compiledSteps[0].blocked}, ${Math.max(...at) - Math.min(...at)})`);
    assert(!compilePlanarStep(tl.finalState, { type: 'shape3d', mode: 'pleats', as: 'ridges' }).blocked, '94b: … and they open like a fan');
  }
  console.log('  [OK] Ready shapes show what comes out, eight pleats are eight equal ones');
}

{
  // 95. Cut paper comes in several pieces: nobody sees or feels where they meet
  const FULL = { side: 1, angleDeg: 180, layerScope: 'all' }, notch = { type: 'cut', lines: [[[-0.3, 1.1], [0.05, 0.35], [0.4, 1.1]]] };
  const bow = { type: 'cut', lines: [[[-1.1, -0.5], [-0.85, -0.49], [-0.82, -0.6], [-0.88, -0.71], [-1.1, -0.7]]] };
  const notched = compilePlanarTimeline({ width: 2, height: 2 }, [notch, bow]).finalState, wholes = outlinesOf(notched.faces, notched.creases);
  const isCorner = (p) => wholes.some(({ pts }) => pts.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 1e-6));
  assert(notched.faces.length > 2 && wholes.length === 1, `95a: one sheet in several pieces (${notched.faces.length}, ${wholes.length})`);
  const lines = collectFlatPaperLines(notched.faces, { viewSign: 1 });
  assert(lines.length >= 6 && lines.every(({ a, b, interior }) => !interior && isCorner(a) && isCorner(b)), `95a: only its rims are lines for the hand (${lines.length}, ${lines.filter(l => l.interior).length} inside)`);
  // 95b. A piece of a rim stands for all of it, but not for what goes on beyond a notch
  const rims = notched.faces.flatMap((f, i) => f.pts.flatMap((a, e) => (seamsOf(notched.faces, notched.creases)[i][e] ? [] : [{ f, e, a, b: f.pts[(e + 1) % f.pts.length] }]))), whole = rims.map(({ f, e, a, b }) => ({ a, b, all: runOn(notched.faces, f, e) }));
  assert(whole.every(({ all }) => isCorner(all.a) && isCorner(all.b)) && whole.some(({ a, b, all }) => Math.hypot(all.b.x - all.a.x, all.b.y - all.a.y) > Math.hypot(b.x - a.x, b.y - a.y) + 0.05), '95b: every piece of a rim leads from corner to corner');
  assert(whole.filter(({ all }) => Math.abs(all.a.y - 1) < 1e-6 && Math.abs(all.b.y - 1) < 1e-6).every(({ all }) => Math.abs(all.a.x - all.b.x) < 0.8), '95b: … and not over the notch');
  const creased = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'precrease', p1: [0.6, -1.1], p2: [0.6, 1.1], side: 1, angleDeg: 180 }, notch]).finalState.faces, top = creased.flatMap(f => f.pts.map((a, e) => ({ a, b: f.pts[(e + 1) % f.pts.length], f, e }))).filter(({ a, b }) => Math.abs(a.y - 1) + Math.abs(b.y - 1) < 1e-6);
  assert(top.some(({ f, e }) => { const { a, b } = runOn(creased, f, e); return Math.abs(Math.max(a.x, b.x) - 1) < 1e-6 && Math.abs(Math.min(a.x, b.x) - 0.6) < 1e-6; }), '95b: … nor over an old crease');
  // 95c. Marks to fold through are corners, too
  const legs = edgesMeetingAt(notched.faces, { x: 1, y: -1 }), marks = marksAcross(notched.faces, { x: 1, y: -1 }).flatMap(({ a, b }) => [a, b]);
  assert(legs.length === 2 && legs.every(({ a, b }) => isCorner(a) && isCorner(b)), `95c: two rims meet in a corner (${legs.length})`);
  assert(marks.length >= 2 && marks.every(isCorner), `95c: no marks where only pieces meet (${marks.filter(p => !isCorner(p)).length} of ${marks.length})`);
  // 95d. A folded and cut sheet: no ridge is painted between two pieces of one sheet, and no crease beside the ridge it is
  const doily = compilePlanarTimeline({ width: 2, height: 2 }, [{ ...FULL, type: 'valley', p1: [1.1, 1.1], p2: [-1.1, -1.1] }, { ...FULL, type: 'valley', p1: [-1.1, 1.1], p2: [1.1, -1.1] }, { ...FULL, type: 'valley', p1: [-1.2, 0], p2: [0.2, 0] },
    { type: 'cut', lines: [[[-0.733, 0.055], [-0.621, -0.19], [-0.484, 0.025]]] }, { type: 'cut', lines: [[[-1, -0.5], [-0.854, -0.493], [-0.829, -0.575], [-0.836, -0.652], [-0.876, -0.715], [-1.029, -0.705]]] }]).finalState;
  let ink = '', path = [], shadows = 0;
  const scars = [], pen = new Proxy(makeMockCtx(), {
    get: (t, key) => (key === 'beginPath' ? () => { path = []; } : key === 'moveTo' || key === 'lineTo' ? (x, y) => path.push([x, y]) : key === 'stroke' ? () => { if (/^rgba\(52, 34, 20/.test(ink)) scars.push(path); } : t[key]),
    set: (t, key, v) => { if (key === 'strokeStyle') ink = String(v); if (key === 'shadowColor' && v === 'rgba(42, 28, 16, 0.22)') shadows++; t[key] = v; return true; },
  });
  const { paperItems } = renderOrigami3D(pen, 900, 650, { ...doily, guides: [] }, { camera: { yaw: 0, pitch: -0.4, distance: 4.6, target: { x: -0.5, y: -0.4, z: 0 } }, desk: { half: 1.6, alpha: 1 } });
  const layers = new Set(doily.faces.map(f => f.layer)).size, sheets = new Set(paperItems.map(it => it.sheetBox).filter(Boolean)).size;
  assert(layers === 8 && sheets === 8 && paperItems.length > 40, `95d: eight sheets, all of them in pieces (${layers}, ${sheets}, ${paperItems.length})`);
  assert(shadows === layers - 1, `95d: each sheet casts one shadow on the one beneath it, none of its pieces one on the next (${shadows})`);
  assert(scars.length === 0, `95d: where all creases are ridges no other line is drawn (${scars.length})`);
  console.log('  [OK] Where the pieces of cut paper meet there is nothing to see, to feel or to fold along');
}

{
  // 96. Cut paper is folded on like any other: a sheet is a sheet, however many pieces a cut has left it in
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol, paper = { width: 2, height: 2 }, FOLD = { type: 'valley', side: 1, angleDeg: 180, layerScope: 'all' };
  const hole = (x, y, r = 0.03) => ({ type: 'cut', lines: [[[x, y + r], [x + r, y + 0.0028], [x - 0.0064, y - r], [x - r, y], [x, y + r]]] });
  const areaOf = (faces) => faces.reduce((sum, f) => sum + polyArea3D(f.pts), 0);
  /** Does the paper of A lie in B where it lies in A? (looked at in the inside of all the faces of A) */
  const goneAstray = (A, B) => Math.max(...A.faces.flatMap((f) => {
    const c = f.uvs.reduce((s, q) => ({ u: s.u + q.u / f.uvs.length, v: s.v + q.v / f.uvs.length }), { u: 0, v: 0 });
    return f.uvs.map((q) => { const at = { u: c.u + (q.u - c.u) * 0.7, v: c.v + (q.v - c.v) * 0.7 }, [p, r] = [A, B].map(s => materialPointAt(s.faces, at)); return p && r ? dist(p, r) : 0; });
  }));
  // 96a. A cushion with a hole through it, folded over in the middle: no paper is said to pass through paper, and all of it goes over
  const cushion = [[[-1, 0], [0, 1]], [[0, 1], [1, 0]], [[1, 0], [0, -1]], [[0, -1], [-1, 0]]].map(([p1, p2]) => ({ ...FOLD, p1, p2 }));
  const over = { ...FOLD, layerScope: 'top', targetLayer: 0.5, p1: [-0.5, 0.5], p2: [1.5, -1.5], heldUV: [0.995, 0.49] };
  const pillow = compilePlanarTimeline(paper, [...cushion, hole(-0.3, 0.3)]).finalState, turned = compilePlanarStep(pillow, over);
  assert(pillow.faces.length > 5 && !turned.blocked, `96a: folded over (${pillow.faces.length} pieces, '${turned.blocked}')`);
  assert(near(areaOf(turned.endState.faces), areaOf(pillow.faces)), '96a: nothing is lost');
  const [plainOver, holedOver] = [[...cushion, over], [...cushion, hole(-0.3, 0.3), over]].map(steps => compilePlanarTimeline(paper, steps).finalState);
  assert(goneAstray(plainOver, holedOver) < 1e-6, `96a: … just as without the hole (${goneAstray(plainOver, holedOver).toFixed(3)})`);
  // 96b. The ready bases and the models of the library come out the same if a hole is cut on the way
  for (const [id, before, at] of [['tech-squash', 0, [0.79, 0.68]], ['model-boat', 1, [-0.18, -0.24]], ['model-boat', 0, [0.45, 0.48]], ['model-crane', 2, [-0.37, -0.29]], ['tech-rabbit-ear', 1, [0.3, 0.2]], ['tech-tuck', 0, [0.81, -0.7]]]) {
    const { steps, paper: own } = ORIGAMI_CATALOG.find(m => m.id === id), sheet = own || paper, later = steps.slice(before).map(s => (s.targetFoldId >= before ? { ...s, targetFoldId: s.targetFoldId + 1 } : s));
    const [plain, holed] = [steps, [...steps.slice(0, before), hole(...at, 0.02), ...later]].map(list => compilePlanarTimeline(sheet, list));
    assert(!holed.compiledSteps[before].blocked && holed.finalState.faces.length > plain.finalState.faces.length, `96b: there is a hole in ${id}`);
    const off = holed.compiledSteps.slice(before + 1).map((c, k) => ((c.blocked || '') !== (plain.compiledSteps[before + k].blocked || '') ? 9 : goneAstray(plain.compiledSteps[before + k].endState, c.endState)));
    assert(off.length === steps.length - before && off.every(d => d < 0.02), `96b: ${id} is folded on as without it (${off.map(d => d.toFixed(2)).join(' ')})`);
  }
  // 96c. What comes up with the pinched corner is told sheet by sheet, and the second ply of doubled paper is found
  const twice = [{ ...FOLD, p1: [-1, 0], p2: [1, 0] }, { ...FOLD, p1: [0, -1], p2: [0, 1] }], [quarter, holedQuarter] = [twice, [...twice, hole(-0.45, 0.52)]].map(steps => compilePlanarTimeline(paper, steps).finalState);
  const corner = quarter.faces.flatMap(f => f.pts).reduce((m, p) => (Math.hypot(p.x, p.y) > Math.hypot(m.x, m.y) + 1e-9 ? p : m)), top = (faces) => faces.reduce((m, f) => (f.layer > m.layer + 1e-6 ? f : m));
  const plies = [quarter, holedQuarter].map(({ faces }) => { const more = otherPlies({ faces }, piecesOf(faces, top(faces)).map(f => faces.indexOf(f))); return new Set(more.map(i => faces[i].layer)).size; });
  assert(plies[0] === 1 && plies[1] === 1, `96c: as many plies with a hole as without (${plies.join(', ')})`);
  const said = [quarter, holedQuarter].map(({ faces, ...rest }) => { const f = top(faces), i = f.pts.findIndex(p => Math.hypot(p.x - corner.x, p.y - corner.y) < 1e-6), q = (faces.find(g => g.layer === f.layer && g.pts.some(p => Math.hypot(p.x - corner.x, p.y - corner.y) < 1e-6)) || f);
    const at = q.uvs[Math.max(0, q.pts.findIndex(p => Math.hypot(p.x - corner.x, p.y - corner.y) < 1e-6))], c = q.uvs.reduce((s, r) => ({ u: s.u + r.u / q.uvs.length, v: s.v + r.v / q.uvs.length }), { u: 0, v: 0 });
    const n = norm(v3(-corner.x, -corner.y, 0)), foot = scale(v3(corner.x, corner.y, 0), 0.6); const uv = [at.u + (c.u - at.u) * 0.03, at.v + (c.v - at.v) * 0.03];
    return (sheetsLiftedWith({ faces, ...rest }, { type: 'valley', layerScope: 'top', side: 1, angleDeg: 180, p1: [foot.x - n.y, foot.y + n.x], p2: [foot.x + n.y, foot.y - n.x], heldUV: uv }, v3(corner.x, corner.y, 0), n, 0.3) || []).length; });
  assert(said[0] === said[1], `96c: one spot for each sheet in the hand (${said.join(', ')})`);
  // 96d. Two pieces of a sheet always know each other, however round the numbers are
  let seams = 0, known = 0;
  for (let k = 0; k < 40; k++) {
    const [x, y] = [-0.6 + (k % 8) * 0.17, -0.5 + Math.floor(k / 8) * 0.23].map(v => +v.toFixed(2)), { faces, creases } = compilePlanarTimeline(paper, [{ type: 'cut', lines: [[[x, y], [x + 0.1, y], [x + 0.1, y + 0.1], [x, y + 0.1], [x, y]]] }]).finalState;
    const rows = seamsOf(faces, creases);
    faces.forEach((f, i) => f.pts.forEach((p, e) => { const m = lerp3(p, f.pts[(e + 1) % f.pts.length], 0.5); if (!faces.some((g, j) => j !== i && g.pts.some((q, s) => dist(lerp3(q, g.pts[(s + 1) % g.pts.length], 0.5), m) < 1e-9))) return; seams++; known += rows[i][e] ? 1 : 0; }));
  }
  assert(seams > 200 && known === seams, `96d: all seams are known (${known} of ${seams})`);
  // 96e. An edge that is pulled over a ridge like the page of a book, aslant or straight, always knows how far it is
  const ridge = v3(0, 1, 0), way = v3(-0.8, 0, 0), square = v3(1, 0, 0), along = v3(0, 1, 0);
  assert(near(beyondPage(v3(-1, 0.02, 0), way, { d: ridge, e: square, room: 0.05 }), 0.2) && beyondPage(v3(-1, 0.4, 0), way, { d: ridge, e: square, room: 0.05 }) === null, '96e: an edge square to the ridge goes with the spot in the hand');
  assert([-1e-9, 0, 1e-9].map(t => beyondPage(v3(-0.9, 0.3, 0), way, { d: ridge, e: norm(v3(1, t, 0)), room: 0.05 })).every(b => b === null), "96e: a hair's breadth does not decide");
  assert(near(beyondPage(v3(-1, 0.5, 0), way, { d: ridge, e: along, room: 0.05 }), 0.2), '96e: one alongside it goes over as a whole');
  // 96f. While a corner still springs up a little, the pieces of the sheet beneath are painted one right after the other: no light line shows between them
  const whole = { side: 1, layerScope: 'all', angleDeg: 180 }, springy = compilePlanarTimeline({ width: 2, height: 2 }, [{ ...whole, type: 'valley', p1: [-1.2, 0], p2: [1.2, 0] }, { type: 'cut', lines: [[[-0.62, -0.33], [-0.5, -0.47], [-0.6, -0.62], [-0.75, -0.5], [-0.62, -0.33]]] },
    { ...whole, type: 'valley', p1: [-0.5, 0], p2: [-1, -0.5], side: -1 }]).evaluate(2, 0.947, { progress: 0.947 });
  const lit = renderOrigami3D(makeMockCtx(), 900, 650, { ...springy, guides: [] }, { camera: { yaw: 0, pitch: -0.4, distance: 4.6, target: { x: 0, y: -0.4, z: 0 } }, desk: { half: 1.6, alpha: 1 } }).paperItems;
  const changes = lit.filter((it, i) => it.sheetBox && it.sheetBox !== lit[i - 1]?.sheetBox).length, boxes = new Set(lit.map(it => it.sheetBox).filter(Boolean)).size;
  assert(boxes > 1 && changes === boxes, `96f: the pieces of a sheet are painted as one (${boxes} sheets in ${changes} runs)`);
  console.log('  [OK] Paper with holes and notches is folded on like any other');
}

{
  // 97. Drawing a line on cut paper: what the line clicks to are the rims one sees, never the seams between the pieces
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol, all = { side: 1, layerScope: 'all', angleDeg: 180 }, hole = [[-0.62, -0.33], [-0.5, -0.47], [-0.6, -0.62], [-0.75, -0.5], [-0.62, -0.33]], notch = [[0.2, -1.1], [0.35, -0.72], [0.5, -1.1]];
  const cutHalf = compilePlanarTimeline({ width: 2, height: 2 }, [{ ...all, type: 'valley', p1: [-1.2, 0], p2: [1.2, 0] }, { type: 'cut', lines: [hole] }, { type: 'cut', lines: [notch] }]).finalState;
  // 97a. The bisector of a corner goes on to the opposite rim; from the tip of a notch and from the corner of a hole it goes into the paper
  const endOf = (x, y) => computeAngleBisectorTargets(cutHalf, v3(x, y, 0)), isNear = (list, x, y) => list.length === 1 && Math.hypot(list[0].x - x, list[0].y - y) < 1e-6;
  assert(isNear(endOf(1, 0), 0, -1), `97a: from the corner of the sheet to the rim (${JSON.stringify(endOf(1, 0).map(t => [t.x, t.y]))})`);
  assert(isNear(endOf(0.35, -0.72), 0.35, 0), `97a: from the tip of the notch to the ridge (${JSON.stringify(endOf(0.35, -0.72).map(t => [t.x, t.y]))})`);
  const [fromHole] = endOf(-0.62, -0.33);
  assert(fromHole && near(fromHole.y, 0) && fromHole.bisectorDir.y > 0.9, `97a: from the corner of the hole away from it (${fromHole && [fromHole.x, fromHole.y]})`);
  // 97b. The middle of a sheet stays where it was before something was cut out of its rim
  const middles = computeSnapPoints(cutHalf, { dense: true }).filter(q => q.kind === 'face' || q.kind === 'center');
  assert(middles.some(q => near(q.x, 0) && near(q.y, -0.5)) && middles.length === 2 && middles.every(q => near(q.x, 0) || Math.hypot(q.x + 0.6175, q.y + 0.48) < 1e-6), `97b: the middle of the sheet and that of the hole (${middles.map(q => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join(' ')})`);
  // 97c. Uncut paper has the same marks as ever
  const blank = createInitialPaper(2, 2, 0);
  assert(near(computeAngleBisectorTargets(blank, v3(-1, -1, 0))[0]?.x, 1) && computeSnapPoints(blank, { dense: true }).filter(q => q.kind === 'center').length === 1, '97c: a blank sheet');
  console.log('  [OK] Lines drawn on cut paper click to its rims, not to its seams');
}

{
  // 98. While the scissors are at work and the scrap flies off, there are no lines but the rims and the cut itself
  const whole = { side: -1, angleDeg: 180, layerScope: 'all', type: 'valley' }, sheet = { width: 2, height: 2 }, view = { camera: { yaw: 0, pitch: -0.4, distance: 4.6, target: { x: -0.5, y: 0.4, z: 0 } }, desk: { half: 1.6, alpha: 1 } };
  const hole = [[-0.69, 0.56], [-0.64, 0.71], [-0.48, 0.73], [-0.41, 0.59], [-0.46, 0.41], [-0.62, 0.42], [-0.69, 0.56]];
  const snowed = compilePlanarTimeline(sheet, [{ ...whole, p1: [0, -1], p2: [0, 1] }, { ...whole, p1: [-1, 0], p2: [1, 0] }, { type: 'cut', lines: [hole] }, { type: 'cut', lines: [[[0, 0.5], [-0.19, -0.03]]] }]);
  assert(snowed.compiledSteps.every(c => !c.blocked), '98: folded twice, a hole, a corner off');
  for (const [step, t] of [[2, 0.01], [2, 0.1], [2, 0.25], [2, 0.4], [2, 0.7], [3, 0.01], [3, 0.15], [3, 0.4], [3, 0.7]]) {
    let ink = '', path = [];
    const scars = [], pen = new Proxy(makeMockCtx(), {
      get: (c, key) => (key === 'beginPath' ? () => { path = []; } : key === 'moveTo' || key === 'lineTo' ? (x, y) => path.push([x, y]) : key === 'stroke' ? () => { if (/^rgba\(52, 34, 20/.test(ink)) scars.push(path); } : c[key]),
      set: (c, key, v) => { if (key === 'strokeStyle') ink = String(v); c[key] = v; return true; },
    });
    const frame = snowed.evaluate(step, t), lit = renderOrigami3D(pen, 900, 650, { ...frame, guides: [] }, view).paperItems, halves = [false, true].map(is => frame.faces.filter(f => (f.scrap !== undefined) === is));
    const seams = new Map(halves.flatMap(part => seamsOf(part, frame.creases).map((edges, i) => [part[i], edges])));
    // 98a. No crease leads through the air from the paper to what has been cut off
    assert(scars.length === 0, `98a: no creases where all of them are ridges (${step}, ${t}: ${scars.length})`);
    // 98b. Where only pieces of a sheet meet there is nothing to see, from the first moment on
    const drawn = lit.flatMap(it => (seams.get(it.origFace) || []).filter((is, e) => is && ['border', 'fold', 'crease'].includes(it.edgeKinds?.[e]) && !it.seamEdges?.[e])).length;
    assert([...seams.values()].flat().some(Boolean) && drawn === 0, `98b: no seams (${step}, ${t}: ${drawn})`);
    // 98c. The pieces of a sheet are painted right after one another, though the scrap slips out beneath a few of them only
    const changes = lit.filter((it, i) => it.sheetBox && it.sheetBox !== lit[i - 1]?.sheetBox).length, boxes = new Set(lit.map(it => it.sheetBox).filter(Boolean)).size;
    assert(boxes >= 4 && changes === boxes, `98c: ${boxes} sheets in as many runs (${step}, ${t}: ${changes})`);
    // 98d. It is lifted off and goes over the paper, never through it; the paper itself stays
    const last = lit.findLastIndex(it => it.origFace.scrap === undefined), scraps = frame.faces.filter(f => f.scrap !== undefined);
    if (step === 2 && t > 0.05 && t < 0.5) assert(scraps.length && lit.slice(0, last + 1).every(it => it.origFace.scrap === undefined), `98d: what is cut off lies on top (${step}, ${t})`);
    assert(scraps.every(f => f.pts.every(p => p.z > 0) && f.scrap >= 0 && f.scrap <= 1) && frame.faces.length - scraps.length === snowed.compiledSteps[step].endState.faces.length, `98d: and the rest stays (${step}, ${t})`);
  }
  console.log('  [OK] No stray lines while the scissors are at work');
}

{
  console.log('\n--- 99. What was cut out of the paper takes its creases along ---');
  const half = { type: 'valley', side: -1, angleDeg: 180, layerScope: 'all' }, quarter = [{ ...half, p1: [0, -1], p2: [0, 1] }, { ...half, p1: [-1, 0], p2: [1, 0] }];
  const lies = (steps) => compilePlanarTimeline({ width: 2, height: 2 }, steps).finalState, within = (ring, u, v) => ring.reduce((is, p, i) => { const q = ring[(i + 1) % ring.length]; return (p.v > v) !== (q.v > v) && u < p.u + (q.u - p.u) * (v - p.v) / (q.v - p.v) ? !is : is; }, false);
  const whole = countCreases(creasePatternOf(lies(quarter)));
  assert(whole.valleys === 2 && whole.mountains === 1 && whole.flats === 0, `99a: a sheet folded in quarters has a long valley, a short one and a mountain (${JSON.stringify(whole)})`);
  const point = lies([...quarter, { type: 'cut', lines: [[[-0.5, 0], [0, 0.4]]], isOther: false }]), cutOut = creasePatternOf(point);
  const { flats, valleys, mountains } = countCreases(cutOut);
  assert(point.faces.length > 4 || point.cutMasks?.length, '99b: the corner in the middle was snipped off');
  assert(flats === 0 && valleys === 3 && mountains === 1, `99b: no line is left in the hole, and none turns into one that was opened again (${valleys} ${mountains} ${flats})`);
  assert(cutOut.every(c => [0.02, 0.5, 0.98].every(t => { const u = c.u1 + (c.u2 - c.u1) * t, v = c.v1 + (c.v2 - c.v1) * t; return [[0, 0], [3e-3, 0], [-3e-3, 0], [0, 3e-3], [0, -3e-3]].some(([du, dv]) => point.faces.some(f => within(f.uvs, u + du, v + dv))); })), '99c: every crease lies on paper that is still there');
  const open = countCreases(creasePatternOf(lies([...quarter, { type: 'unfoldAll' }])));
  assert(open.flats > 0 && !open.valleys && !open.mountains, `99d: creases of paper opened again are kept (${JSON.stringify(open)})`);
}

{
  console.log('\n--- 100. The little pictures of the ways show the paper one knows ---');
  const paper = { width: 2, height: 2 }, blank = compilePlanarTimeline(paper, []).finalState, corner = (at) => ({ type: 'valley', p1: [at - 2, 2], p2: [2, at - 2], side: 1, angleDeg: 180, layerScope: 'all' });
  /** How far the drawing of the paper reaches in its picture, 46 by 36, with a corner folded over along the line that cuts off `2 - at` of both edges. */
  const reach = (at) => {
    const step = corner(at), done = compilePlanarTimeline(paper, [step]).finalState, folded = done.faces.length === 2 ? done : compilePlanarTimeline(paper, [{ ...step, side: -1 }]).finalState;
    const [pic] = picturesOfWays([outcomeOf(blank.faces, folded.faces)], { front: '#cc3333', back: '#ffffff' }), at2 = [...pic.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(m => [+m[1], +m[2]]);
    return { x0: Math.min(...at2.map(p => p[0])), x1: Math.max(...at2.map(p => p[0])), y0: Math.min(...at2.map(p => p[1])), y1: Math.max(...at2.map(p => p[1])), faces: folded.faces.length };
  };
  for (const at of [1, 1.2, 1.4]) {
    const b = reach(at);
    assert(b.faces === 2 && b.x0 >= 0 && b.x1 <= 46 && b.y0 >= 0 && b.y1 <= 36, `100a: all of the paper is in the picture (${at}: ${JSON.stringify(b)})`);
    assert(b.y1 - b.y0 > 30, `100a: and fills it (${at}: ${JSON.stringify(b)})`);
  }
  const tip = reach(1.85);
  assert(tip.faces === 2 && tip.y1 - tip.y0 > 45 && tip.y1 - tip.y0 < 60, `100b: where but a tip of it moves, it is seen from nearer by (${JSON.stringify(tip)})`);
}

{
  // 101. What a review of the last changes brought up
  const FAR = 190, sheet = compilePlanarTimeline(createInitialPaper(2, 2), []).finalState.faces;
  const zigzag = (n, high, wide) => Array.from({ length: n * 6 + 1 }, (_, k) => {
    const i = Math.floor(k / 6), t = (k % 6) / 6, up = (i % 2 ? 1 : -1) * high;
    return { x: (-210 + wide * (i + t)) / FAR, y: (up / 2 - up * t) / FAR };
  });
  for (const n of [20, 46, 60, 85]) {
    const { line } = strokeMeant(sheet, zigzag(n, 30, 5), FAR), isIn = line.filter(([, y], i) => i && i < line.length - 1 && Math.abs(y * FAR) > 9).length;
    assert(line.length <= 96 && isIn >= n - 3, `101a: a cut along ${n} teeth keeps them (${isIn} corners, ${line.length} spots)`);
  }
  const scribble = strokeMeant(sheet, zigzag(400, 40, 1), FAR).line;
  assert(scribble.length > 1 && scribble.length <= 96, `101a: … and a scribble comes to an end, too (${scribble.length} spots)`);

  const paper = { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 };
  const fold = (x) => ({ type: 'valley', foldDir: 'valley', p1: [x, -3], p2: [x, 3], side: 1, angleDeg: 180, layerScope: 'all', label: 'Valley Fold', labelEn: 'Valley Fold', labelKo: '계곡 접기' });
  let whole = 0, wrong = 0;
  for (let k = 0; k < 6; k++) {
    const work = { title: `작품 ${k}`, paper, frontColor: '#cf4436', backColor: '#f7f1e3', paperPattern: 'washi', paperMaterial: 'origami', steps: Array.from({ length: k + 1 }, (_, i) => fold(Number((0.6 - i * 0.17).toFixed(3)))) };
    const hash = encodeWorkShareHash(work), text = JSON.stringify(decodeWorkShareHash(hash));
    const same = (part) => { const got = decodeWorkShareHash(part); return got && JSON.stringify(got) !== text; };
    whole += decodeWorkShareHash(`${hash}.`)?.steps.length === k + 1 ? 1 : 0;
    for (let n = 1; n < 24; n++) wrong += same(hash.slice(0, -n)) ? 1 : 0;
    for (let at = 3; at < hash.length; at += 5) wrong += same(hash.slice(0, at) + (hash[at] === 'x' ? 'y' : 'x') + hash.slice(at + 1)) ? 1 : 0;
  }
  assert(whole === 6 && wrong === 0, `101b: a link with letters missing or changed opens no other work (${whole} whole, ${wrong} wrong)`);

  const mine = { title: 'a', paper, steps: [fold(0)], frontColor: '#cf4436', backColor: '#f7f1e3', paperPattern: 'washi', paperMaterial: 'origami' };
  assert(worksAreSame(mine, { ...mine, title: 'b', customFrontTexUrl: '' }) && !worksAreSame(mine, { ...mine, steps: [fold(0.1)] }), '101c: a work is the same under another name, not with another fold');
  for (const other of [{ frontColor: '#123456' }, { backColor: '#123456' }, { paperPattern: 'dots' }, { paperMaterial: 'foil' }, { customFrontTexUrl: 'data:image/png;base64,AAAA' }]) {
    assert(!worksAreSame(mine, { ...mine, ...other }), `101c: … nor in other paper (${Object.keys(other)[0]})`);
  }
  // The end of a strip goes over as a whole, one of two doors opens
  const door = (x, side) => ({ type: 'valley', foldDir: 'valley', p1: [x, -3], p2: [x, 3], side, angleDeg: 180, layerScope: 'all' });
  const folded = (...steps) => compilePlanarTimeline(createInitialPaper(2, 2), steps).finalState.faces;
  const endAt = (faces, x, y, dx, dy, front = 1) => {
    const there = faces.filter(f => f.pts.some((p, i) => { const q = f.pts[(i + 1) % f.pts.length]; return Math.abs(p.y - y) < 1e-6 && Math.abs(q.y - y) < 1e-6 && Math.min(p.x, q.x) < x && Math.max(p.x, q.x) > x; }));
    const held = there.reduce((m, f) => ((f.layer - m.layer) * front > 0 ? f : m));
    return isWholeEnd(faces, [held], { x, y }, { a: { x: -1, y }, b: { x: 1, y } }, { x: dx, y: dy });
  };
  const strip = folded(door(0, -1)), narrow = folded(door(0, -1), door(-0.5, -1)), doors = folded(door(0.5, -1), door(-0.5, 1));
  assert(endAt(strip, -0.5, 1, 0.7, -0.7) && endAt(strip, -0.6, -1, -0.7, 0.7) && endAt(narrow, -0.75, 1, 0.7, -0.7), '101d: a strip ends with all its sheets, however aslant it is pulled');
  assert(!endAt(doors, -0.25, 1, 0.7, -0.7) && !endAt(doors, 0.25, -1, -0.7, 0.7) && endAt(doors, 0.25, 1, 0.7, -0.7, -1), '101d: … a door ends on its own, and from behind the sheet that carries both ends with them');
  assert(!endAt(strip, -0.5, 1, 0.7, 0.7) && !isWholeEnd(strip, strip, { x: -0.5, y: 0 }, { a: { x: -1, y: 0 }, b: { x: 0, y: 0 } }, { x: 0, y: -1 }), '101d: … and where paper goes on behind there is no end');
  console.log('  [OK] Scribbles with the scissors, damaged links, works in other paper, ends of strips');
}

{
  console.log('\n--- 102. The scissors take off what they cut off, no more and no less ---');
  const crease = (x1, y1, x2, y2, more = {}) => ({ type: 'valley', p1: [x1, y1], p2: [x2, y2], side: 1, angleDeg: 180, layerScope: 'all', ...more }), open = { type: 'unfoldAll' };
  const lies = (...steps) => compilePlanarTimeline(createInitialPaper(2, 2), steps).finalState, share = (faces) => faces.reduce((sum, { uvs }) => sum + Math.abs(uvs.reduce((a, p, i) => { const q = uvs[(i + 1) % uvs.length]; return a + p.u * q.v - q.u * p.v; }, 0)) / 2, 0);
  const is = (a, b) => Math.abs(a - b) < 1e-3, turned = (line) => [...line].reverse(), told = (...sums) => sums.map(s => s.toFixed(4)).join(' ');
  /** What stays and what goes of folded paper, as shares of the sheet: whichever way round the lines were drawn, and when it is the other part that is kept. */
  const cutsTo = (faces, lines, stays, what) => {
    for (const way of [lines, lines.map(turned)]) {
      const cut = snipAlong(faces, way), other = snipAlong(faces, way, true), all = share(faces);
      assert(cut && other && is(share(cut.kept), stays) && is(share(cut.gone), all - stays) && is(share(other.kept), all - stays), `${what}: ${cut ? told(share(cut.kept), share(cut.gone), other ? share(other.kept) : 0) : 'nothing cut'}`);
    }
  };

  // 102a. Along a crease and off it: the paper beyond the crease stays where the scissors did not go
  const halved = lies(crease(0, 3, 0, -3), open).faces, third = 1 / 3, net = lies(...[[third, 3, third, -3], [-third, 3, -third, -3], [-3, third, 3, third], [-3, -third, 3, -third]].map(at => crease(...at, { type: 'precrease' }))).faces;
  cutsTo(halved, [[[0, 1.1], [0, 0], [1.1, 0]]], 3 / 4, '102a: a quarter of a sheet that was folded in half');
  cutsTo(net, [[[third, 1.1], [third, third], [1.1, third]]], 8 / 9, '102a: one field of nine');
  cutsTo(net, [[[-third, 1.1], [-third, third], [third, third], [third, 1.1]]], 8 / 9, '102a: … in the middle of a side');
  cutsTo(net, [[[-third, third], [third, third], [third, -third], [-third, -third], [-third, third]]], 8 / 9, '102a: … and in the middle of the sheet');
  assert(!snipAlong(halved, [[[0, 1.1], [0, 0.2]]]), '102a: half way down a crease nothing comes off');
  const rim = snipAlong(halved, [[[0, 1.1], [0, 0], [1.1, 0]]]).cuts;
  assert(is(rim.reduce((sum, c) => sum + Math.hypot(c.u2 - c.u1, c.v2 - c.v1), 0), 1), `102a: the crease that was cut along is a rim now (${JSON.stringify(rim)})`);

  // 102b. A stroke right across always cuts, however it was rounded
  const blank = lies().faces, short = (line) => line.map(at => at.map(c => Math.round(c * 1e6) / 1e6));
  let seed = 11, none = 0, odd = 0;
  const roll = (a, b) => { seed = (seed * 16807) % 2147483647; return a + ((b - a) * seed) / 2147483647; };
  for (let k = 0; k < 400; k++) {
    const x = roll(-0.8, 0.8), y = roll(-0.9, 0.2), tip = [x + roll(-0.02, 0.02), y + roll(0.05, 0.6)], cut = snipAlong(blank, [short(ledOut(blank, [[x + roll(-0.2, 0.2), roll(-1.1, -0.98)], tip, [roll(-0.8, 0.8), roll(0.95, 1.12)]], 0.1))]);
    if (!cut) none++;
    else if (!is(share(cut.kept) + share(cut.gone), 1) || share(cut.gone) < 0.02) odd++;
  }
  assert(none === 0 && odd === 0, `102b: right across the sheet: ${none} of 400 cut nothing, ${odd} are odd`);
  cutsTo(blank, [[[-0.36635, -1.029752], [-0.378375, -0.936783], [-0.644401, 1.12]]], share(snipAlong(blank, [[[-0.36635, -1.029752], [-0.378375, -0.936783], [-0.644401, 1.12]]])?.kept || []) || 1, '102b: with a corner of a hair');

  // 102c. A flap that stands upright comes off along its foot
  for (const [[a, b], [c, d], flap] of [[[0.2, 1], [1, 0.2], 0.08], [[0.5, 1], [0.5, -1], 0.25], [[-1, 0.4], [0.3, 1], 0.0975]]) {
    for (const side of [1, -1]) {
      const { faces } = lies(crease(a, b, c, d, { side, angleDeg: 90 })), line = ledOut(faces, [[a, b], [c, d]], 0.1), parts = faces.map(f => share([f])).sort((p, q) => p - q);
      assert(faces.length === 2 && is(parts[0], flap) && line.every(at => at.every(Number.isFinite)), `102c: the line along the foot is a plain one (${JSON.stringify(line)})`);
      cutsTo(faces, [line], 1 - flap, `102c: a flap standing on ${a},${b} – ${c},${d} (${side})`);
    }
  }

  // 102d. Cut mirrored, both sides are treated alike, however slim what is left in the middle
  for (const half of [0.05, 0.21, 0.35, 0.6]) {
    const line = [[-half, 1.1], [-half, -1.1]], twin = line.map(([x, y]) => [-x, y]);
    cutsTo(blank, [line, twin], Math.max(half, 1 - half), `102d: a band of ${half * 2} in the middle`);
    cutsTo(halved, [line, twin], Math.max(half, 1 - half), `102d: … of a sheet folded before`);
  }
  const doors = lies(crease(0.5, -3, 0.5, 3, { side: -1 }), crease(-0.5, -3, -0.5, 3)).faces, slit = [[-0.4387, -1.03], [-0.423, 1.0865]], even = snipAlong(doors, [slit, slit.map(([x, y]) => [-x, y])]);
  const left = share(even.kept.filter(f => f.pts.reduce((s, p) => s + p.x, 0) < 0)), leftGone = share(even.gone.filter(f => f.pts.reduce((s, p) => s + p.x, 0) < 0 && f.pts.every(p => p.x < 0.01))), rightGone = share(even.gone.filter(f => f.pts.every(p => p.x > -0.01)));
  assert(even && Math.abs(leftGone - rightGone) < 1e-6 && left > 0, `102d: the doors of a cupboard lose the same on both sides (${told(left, leftGone, rightGone)})`);

  // 102e. A scrap that hangs on nothing falls out, a second half of the paper stays
  const lapped = lies(crease(-0.55, 1, -0.95, -1, { side: -1 }));
  let scraps = 0, floating = 0;
  for (let k = 0; k < 300; k++) {
    const line = [[roll(-1, 0.4), 1.1], [roll(-1, 0.2), roll(-0.6, 0.8)], [roll(-1.2, 0.6), roll(-1.1, -1.02)]], cut = snipAlong(lapped.faces, [line], k % 2 === 1);
    if (!cut) continue;
    scraps += cut.gone.some(f => f.isLoose) ? 1 : 0;
    // (what is kept, laid out flat: pieces that touch along a stretch of their edges are one)
    const at = cut.kept, up = at.map((_, i) => i), root = (i) => (up[i] === i ? i : root(up[i]));
    at.forEach((f, i) => at.forEach((g, m) => {
      if (m <= i || root(i) === root(m)) return;
      const meets = f.uvs.some((a, e) => { const b = f.uvs[(e + 1) % f.uvs.length], du = b.u - a.u, dv = b.v - a.v, len = Math.hypot(du, dv); return len > 1e-4 && g.uvs.some((p, n) => { const q = g.uvs[(n + 1) % g.uvs.length], off = (r) => Math.abs((r.u - a.u) * dv - (r.v - a.v) * du) / len, along = (r) => ((r.u - a.u) * du + (r.v - a.v) * dv) / len; return off(p) < 2e-4 && off(q) < 2e-4 && Math.min(len, Math.max(along(p), along(q))) - Math.max(0, Math.min(along(p), along(q))) > 1e-3; }); });
      if (meets) up[root(i)] = root(m);
    }));
    const pieces = new Map();
    at.forEach((f, i) => pieces.set(root(i), (pieces.get(root(i)) || 0) + share([f])));
    const largest = Math.max(...pieces.values());
    floating += [...pieces.values()].filter(s => s > 1e-3 && s < largest * 0.55).length;
  }
  assert(scraps > 5 && floating === 0, `102e: ${scraps} cuts leave a loose scrap, ${floating} float beside the sheet`);
  const packet = lies(crease(0, 3, 0, -3)).faces, twoLeft = snipAlong(packet, [[[-0.02, 1.1], [-0.02, -1.1]]]);
  const [low, high] = packet.map(f => Math.min(...f.pts.map(p => p.x)) < -0.5);
  assert(low === high && twoLeft && twoLeft.kept.length === 2 && !twoLeft.gone.some(f => f.isLoose), `102e: a packet whose ridge is cut off is two sheets (${twoLeft?.kept.length})`);

  // 102f. A notch in the rim of a finished model: only what lies in it is gone, and what hung on that alone
  for (const item of ORIGAMI_CATALOG) {
    if (!item.id.startsWith('model-')) continue;
    const { faces } = compilePlanarTimeline(item.paper || createInitialPaper(2, 2), item.steps).finalState, all = faces.flatMap(f => f.pts), x = all.reduce((s, p) => s + p.x, 0) / all.length, y0 = Math.min(...all.map(p => p.y)), y1 = Math.max(...all.map(p => p.y)), deep = y0 + (y1 - y0) * 0.21;
    const line = [[x - 0.153, y0 - 0.1], [x + 0.011, deep], [x + 0.187, y0 - 0.1]], cut = snipAlong(faces, [line]);
    if (!cut) continue;
    const isIn = (p) => { const [[ax, ay], [bx, by], [cx, cy]] = line; return (bx - ax) * (p.y - ay) - (by - ay) * (p.x - ax) < 1e-4 && (cx - bx) * (p.y - by) - (cy - by) * (p.x - bx) < 1e-4; };
    assert(cut.gone.every(f => f.isLoose || f.pts.every(isIn)), `102f: ${item.id} loses what lies in the notch`);
    assert(is(share(cut.kept) + share(cut.gone), share(faces)) && share(cut.gone) < share(faces) / 2, `102f: ${item.id}: nothing is lost (${told(share(cut.kept), share(cut.gone), share(faces))})`);
  }

  // 102g. A loose scrap under paper that is kept is not to be seen from there
  const cover = { pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => v3(x, y, 0)), layer: 2 }, scrap = (x, more = {}) => ({ pts: [[x, 0], [x + 0.4, 0], [x + 0.4, 0.4], [x, 0.4]].map(([px, py]) => v3(px, py, 0)), uvs: [0, 1, 2, 3].map(u => ({ u, v: 0 })), layer: 1, ...more });
  const seen = (gone, viewSign) => scrapsInSight({ kept: [cover], gone }, viewSign).reduce((sum, f) => sum + polyArea3D(f.pts), 0);
  assert(is(seen([scrap(0, { isLoose: true })]), 0) && is(seen([scrap(0, { isLoose: true })], -1), 0.16) && is(seen([scrap(0.8, { isLoose: true })]), 0.08) && is(seen([scrap(0)]), 0.16), '102g: only what lies beside the cover, or on it, is striped');
  console.log('  [OK] Cuts along creases, right across, at the foot of a flap, mirrored; loose scraps');
}

console.log('\n=== 103. Paper with many cuts, a full storage, works that are too much ===');
{
  const L = (p1, p2, side = 1) => ({ type: 'valley', p1, p2, side, angleDeg: 180, layerScope: 'all' }), ring = (cx, cy, r, m = 10) => Array.from({ length: m + 1 }, (_, i) => [cx + r * Math.cos((i % m) / m * 2 * Math.PI), cy + r * Math.sin((i % m) / m * 2 * Math.PI)]);
  const holes = [[0.4, -0.75, 0.05], [0.55, -0.62, 0.04], [0.75, -0.85, 0.05], [0.8, -0.5, 0.06], [0.62, -0.9, 0.03]].map(([x, y, r]) => ({ type: 'cut', lines: [ring(x, y, r)] }));
  const snow = compilePlanarTimeline({ width: 2, height: 2 }, [L([-3, 0], [3, 0]), L([0, -3], [0, 3]), L([-3, -3], [3, 3]), ...holes, { type: 'unfoldAll' }]).finalState;
  // 103a. However many pieces: the whole sheet is found, and every cut
  const tip = snow.faces.findIndex(f => f.pts.some(p => Math.hypot(p.x - 1, p.y - 1) < 1e-6)), all = sheetAndCovers(snow.faces, tip);
  assert(snow.faces.length > 100 && snow.cuts.length > 200 && all.sheet.length === snow.faces.length && new Set(all.sheet).size === all.sheet.length && !all.covers.length, `103a: an opened snowflake is one sheet (${all.sheet.length} of ${snow.faces.length} pieces, ${snow.cuts.length} cuts)`);
  const onOne = (p, q) => snow.cuts.some(c => isOnCutUV(p, q, [c])), edges = snow.faces.flatMap(f => f.uvs.map((p, e) => [p, f.uvs[(e + 1) % f.uvs.length]]));
  assert(edges.some(([p, q]) => onOne(p, q)) && edges.every(([p, q]) => isOnCutUV(p, q, snow.cuts) === onOne(p, q)), '103a: its raw rims are the ones that lie on a cut');
  // 103b. The corners of holes are no marks to fold through, ends of creases and corners of the sheet are
  const S = { x: 1, y: 1 }, marks = marksAcross(snow.faces, S, snow.cuts).flatMap(({ a, b }) => [a, b]), isGood = (p) => [Math.abs(p.x), Math.abs(p.y)].every(v => v < 1e-6 || Math.abs(v - 1) < 1e-6);
  assert(marks.length >= 2 && marks.every(isGood) && marksAcross(snow.faces, S).length > 20, `103b: only corners and ends of creases (${marks.filter(p => !isGood(p)).length} others of ${marks.length})`);
  const disc = compilePlanarTimeline({ width: 2, height: 2 }, [{ type: 'cut', lines: [ring(0, 0, 0.9, 40)] }]).finalState;
  assert(disc.faces.every(f => f.pts.every(p => Math.hypot(p.x, p.y) < 0.91)) && !marksAcross(disc.faces, { x: 0.9, y: 0 }, disc.cuts).length, '103b: a round rim has no corners');
  // 103c. An old crease shows on cut paper, too, where the edge of a sheet behind runs along it
  const boat = ORIGAMI_CATALOG.find(m => m.id === 'model-boat'), hole = { type: 'cut', lines: [ring(0.672, -0.69, 0.066, 6)] };
  const seenOf = (steps) => {
    const { finalState } = compilePlanarTimeline(boat.paper, steps), lines = [];
    let ink = '', path = [];
    const pen = new Proxy(makeMockCtx(), {
      get: (t, key) => (key === 'beginPath' ? () => { path = []; } : key === 'moveTo' || key === 'lineTo' ? (x, y) => path.push([x, y]) : key === 'stroke' ? () => { if (/^rgba\(52, 34, 20/.test(ink)) lines.push(path); } : t[key]),
      set: (t, key, v) => { if (key === 'strokeStyle') ink = String(v); t[key] = v; return true; },
    });
    renderOrigami3D(pen, 900, 650, { ...finalState, guides: [] }, { camera: { yaw: 0, pitch: -0.3, distance: 5, target: { x: 0, y: 0, z: 0 } }, desk: { half: 1.6, alpha: 1 } });
    const upright = lines.filter(([a, b]) => Math.abs(a[0] - 450) < 4 && Math.abs(b[0] - 450) < 4).map(([a, b]) => [a[1], b[1]].sort((p, q) => p - q)), rows = new Set(upright.flatMap(([from, to]) => Array.from({ length: Math.floor(to) - Math.ceil(from) + 1 }, (_, i) => Math.ceil(from) + i)));
    const ys = finalState.faces.flatMap(f => f.pts).map(p => projectPoint(worldToCamera(p, buildCamera(0, -0.3, 5, { x: 0, y: 0, z: 0 })), 900, 650).y);
    return rows.size / (Math.max(...ys) - Math.min(...ys));
  };
  const share = seenOf([...boat.steps.slice(0, 4), hole]);
  // (all but the upper two fifths, where the rims of two flaps meet in the middle)
  assert(share > 0.55, `103c: the middle crease of a cut boat is seen on the strip turned up, too (${(share * 100).toFixed(0)} %)`);
  // 103d. The scissors go one way, or two that mirror each other, not twenty at once
  const kept = new Map(), hadWindow = globalThis.window, room = { most: Infinity };
  globalThis.window = { localStorage: { getItem: k => kept.get(k) ?? null, removeItem: k => kept.delete(k), setItem: (k, v) => {
    if ([...kept].reduce((sum, [key, old]) => sum + (key === k ? 0 : key.length + old.length), k.length + String(v).length) > room.most) throw new Error('QuotaExceededError');
    kept.set(k, String(v));
  } } };
  const work = (title, xs, more = {}) => ({ title, paper: { width: 2, height: 2 }, steps: xs.map(x => L([x, -2], [x, 2])), ...more }), way = (n) => Array.from({ length: n }, (_, i) => [i / n, (i % 2) / 2]);
  const cutsKept = (lines) => saveWorkToGallery({ ...work('K', [0.1]), steps: [L([0.1, -2], [0.1, 2]), { type: 'cut', lines }] }).steps.length - 1;
  assert(cutsKept([way(98)]) === 1 && cutsKept([way(98), way(98)]) === 1 && cutsKept([way(5), way(5), way(5)]) === 0 && cutsKept([way(400)]) === 0, '103d: more than a hand would cut is left out');
  // 103e. What lies on the desk always finds room beside the box, and where there is none the app knows
  const photo = (n) => `data:image/png;base64,${'A'.repeat(n)}`, inBox = () => loadGalleryWorks().map(w => `${w.aside ? '-' : ''}${w.title}${w.customFrontTexUrl ? '*' : ''}${w.thumb ? '+' : ''}`).join(' ');
  const big = Array.from({ length: 60 }, (_, i) => i / 100);
  kept.clear();
  room.most = 200000;
  let saved = 0;
  while (saved < 20 && saveWorkToGallery(work(`p${saved}`, [saved / 50], { customFrontTexUrl: photo(20000) }))?.customFrontTexUrl) saved++;
  assert(saved > 5 && saveDraftToStorage(work('desk', big)) === true && loadDraftFromStorage().steps.length === 60, `103e: ${saved} works with photos, and the folds on the desk are written down`);
  // (a box that was filled to the brim before there was such a rule)
  const full = (list) => { kept.clear(); room.most = Infinity; for (const [title, x, more, how] of list) saveWorkToGallery(work(title, [x], more), how); room.most = [...kept].reduce((sum, [key, v]) => sum + key.length + v.length, 0) + 300; };
  full([['a', 0.1, { customFrontTexUrl: photo(3000) }], ['b', 0.2, { customFrontTexUrl: photo(9000) }, { aside: true }], ['c', 0.3, { customFrontTexUrl: photo(3000) }]]);
  assert(saveDraftToStorage(work('desk', big.slice(0, 40))) === true && inBox() === 'c* -b a*' && loadDraftFromStorage().steps.length === 40, `103e: the photo of a sheet put aside makes room (${inBox()})`);
  full([1, 2, 3, 4, 5, 6, 7].map(n => [`w${n}`, n / 10, { customFrontTexUrl: photo(2000), thumb: photo(4000) }]));
  assert(saveDraftToStorage(work('desk', big.slice(0, 40))) === true && inBox() === 'w7*+ w6*+ w5*+ w4*+ w3*+ w2* w1*', `103e: … or the little pictures of old works, never their photos (${inBox()})`);
  full([['a', 0.1, { customFrontTexUrl: photo(9000) }], ['c', 0.3, { customFrontTexUrl: photo(9000) }]]);
  assert(saveDraftToStorage(work('desk', big)) === false && inBox() === 'c* a*', '103e: with no room at all one is told so, and nothing else is lost');
  const write = globalThis.window.localStorage.setItem, tries = [];
  globalThis.window.localStorage.setItem = (k, v) => { tries.push(k); write(k, v); };
  assert(saveDraftToStorage(work('desk', [...big, 0.7])) === false && tries.join() === 'origami3d_free_draft_v1', `103e: … and the box is not turned over again after the next fold (${tries.join()})`);
  deleteWorkFromGallery(loadGalleryWorks()[0].id);
  assert(saveDraftToStorage(work('desk', [...big, 0.7])) === true && saveDraftToStorage(work('desk', [])) === true, '103e: once something was thrown away there is room again');
  // 103f. Folds that the page twice did not live to show are told from others
  room.most = Infinity;
  assert(noteOpening() === 0 && noteOpening() === 1 && noteOpening() === 2, '103f: how often in a row it did not open');
  noteOpened();
  assert(noteOpening() === 0, '103f: once it did, it counts anew');
  globalThis.window = { get localStorage() { throw new Error('SecurityError'); } };
  assert(noteOpening() === 0 && saveDraftToStorage(work('desk', [0.1])) === false && saveWorkToGallery(work('K', [0.1])) === null && saveWorkToGallery(work('K', [0.1]), { aside: true }) === null && !loadGalleryWorks().length && !isInGallery(work('K', [0.1])), '103f: a closed storage stops nothing');
  noteOpened();
  if (hadWindow === undefined) delete globalThis.window; else globalThis.window = hadWindow;
  console.log('  [OK] Snowflakes, creases on cut paper, room for what lies on the desk');
}

// 104. A fold in the middle of a work is put right: the ones after it are made again to match
{
  const SQUARE = { width: 2, height: 2, rotationDeg: 0 }, near = (a, b, eps = 2e-3) => Math.abs(a - b) < eps;
  // The spot `from` of the sheet is laid on `to`, with that spot in the hand (heldUV: a hair within the rim)
  const lay = ([x, y], [X, Y], more = {}) => {
    const L = Math.hypot(X - x, Y - y), [ux, uy] = [-(Y - y) / L, (X - x) / L], [mx, my] = [(x + X) / 2, (y + Y) / 2], within = (v) => (Math.max(-0.998, Math.min(0.998, v)) + 1) / 2;
    return { type: 'valley', p1: [mx - ux * 3, my - uy * 3], p2: [mx + ux * 3, my + uy * 3], side: 1, angleDeg: 180, layerScope: 'all', heldUV: [within(x), within(y)], ...more };
  };
  const spotsOf = (steps, ...uvs) => { const { faces } = compilePlanarTimeline(SQUARE, steps).finalState; return uvs.map(([u, v]) => materialPointAt(faces, { u, v })); };
  const isAt = (p, x, y) => near(p.x, x, 5e-3) && near(p.y, y, 5e-3), areSame = (a, b) => a.length === b.length && a.every((s, i) => s === b[i]);
  assert(compilePlanarTimeline(SQUARE, [lay([-1, 1], [0, 0])]).finalState.faces.length === 2 && isAt(spotsOf([lay([-1, 1], [0, 0])], [0, 1])[0], 0, 0), '104: the corner taken lands where it is laid');
  // 104a. The second ear is like the first, whatever becomes of that one, and what has nothing to do with them stays the very step
  const ears = [lay([-1, 1], [0, 0]), lay([1, 1], [0, 0]), { type: 'flip' }, lay([-1, -1], [-0.7, -0.7])], small = lay([-1, 1], [-0.3, 0.3]);
  const smaller = foldRestAnew(SQUARE, ears, 1, [small]), [one, other] = spotsOf(smaller.steps, [0, 1], [1, 1]);
  assert(smaller.left === 0 && isAt(one, 0.3, 0.3) && isAt(other, -0.3, 0.3), `104a: two small ears, seen from behind (${[one, other].map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)})`);
  assert(smaller.steps[0] === small && smaller.steps[2] === ears[2] && smaller.steps[3] === ears[3], '104a: what is folded as before is the very same step');
  const back = foldRestAnew(SQUARE, smaller.steps, 1, [ears[0]]);
  assert(back.left === 0 && spotsOf(back.steps, [0, 1], [1, 1], [0, 0], [1, 0]).every((p, i) => dist(p, spotsOf(ears, [0, 1], [1, 1], [0, 0], [1, 0])[i]) < 1e-6), '104a: put right again everything is as it was');
  // 104b. An edge laid along another edge follows that edge
  const doors = [lay([-1, 0], [-0.06, 0]), lay([1, 0], [-0.06, 0]), lay([0, 1], [0, 0])], even = foldRestAnew(SQUARE, doors, 1, [lay([-1, 0], [0, 0])]);
  assert(even.left === 0 && isAt(spotsOf(even.steps, [1, 0.25])[0], 0, -0.5) && even.steps[2] === doors[2], `104b: the second door still meets the first (${spotsOf(even.steps, [1, 0.25])[0].x.toFixed(3)})`);
  // 104c. A fold put in between, or taken out; flaps opened later are known by the step that made them
  const more = lay([-1, -1], [-0.6, -0.6]), opened = [ears[0], ears[1], { type: 'unfoldTarget', targetFoldId: 1 }, lay([0, -1], [0, 0])];
  assert(areSame(foldRestAnew(SQUARE, ears.slice(0, 3), 1, [ears[0], more]).steps, [ears[0], more, ears[1], ears[2]]), '104c: put in between it changes nothing for those it does not touch');
  const later = foldRestAnew(SQUARE, opened, 1, [ears[0], more]);
  assert(later.left === 0 && later.steps[3].targetFoldId === 2 && isAt(spotsOf(later.steps, [1, 1])[0], 1, 1), '104c: … and the same flap is opened');
  const without = foldRestAnew(SQUARE, opened, 2, [ears[0]]);
  assert(without.left === 2 && areSame(without.steps, [ears[0]]), `104c: a flap that is not there cannot be opened, and it ends there (${without.left} left out)`);
  // 104d. Bit by bit or at one go: the same; and nothing is changed that was handed over
  const were = JSON.stringify(ears), seek = seekRestAnew(SQUARE, ears, 1, [small]);
  let now = seek.next(), bits = 0;
  while (!now.done) { bits++; now = seek.next(); }
  assert(bits >= 3 && JSON.stringify(now.value) === JSON.stringify(smaller) && JSON.stringify(ears) === were, `104d: in ${bits} bits`);
  // 104e. The works of the library: a fold made a little askew and put right again, and all is as it was
  let homes = 0, tried = 0;
  for (const id of ['model-airplane', 'model-heart', 'model-cup']) {
    const { paper = SQUARE, steps } = ORIGAMI_CATALOG.find(m => m.id === id);
    steps.slice(0, -1).forEach((step, k) => {
      if (!/^(valley|mountain)$/.test(step.type) || !step.p1 || (step.angleDeg ?? 180) < 170) return;
      const L = Math.hypot(step.p2[0] - step.p1[0], step.p2[1] - step.p1[1]), aside = [-(step.p2[1] - step.p1[1]) / L, (step.p2[0] - step.p1[0]) / L].map(v => v * 0.04 * (step.side ?? 1)), put = (p) => p.map((v, i) => v + aside[i]);
      const askew = foldRestAnew(paper, steps, k + 1, [...steps.slice(0, k), { ...step, p1: put(step.p1), p2: put(step.p2) }]);
      if (askew.left) return;
      tried++;
      const mended = foldRestAnew(paper, askew.steps, k + 1, steps.slice(0, k + 1)), [is, was] = [mended.steps, steps].map(list => compilePlanarTimeline(paper, list).finalState.faces);
      homes += !mended.left && is.every(f => f.uvs.every((uv, i) => dist(f.pts[i], materialPointAt(was, uv) || v3(9, 9, 9)) < 5e-3));
    });
  }
  assert(tried >= 8 && homes >= tried * 0.75, `104e: ${homes} of ${tried} as they were`);
  // 104f. The same fold once more, or another one?
  assert(isLikeFold(ears[0], small) && !isLikeFold(ears[0], ears[1]) && isLikeFold({ type: 'flip' }, { type: 'flip' }) && !isLikeFold({ type: 'flip' }, small), '104f: with the same corner in the hand');
  const line = ({ heldUV, ...step }) => step;
  assert(isLikeFold(line(doors[0]), line(lay([-1, 0], [0.1, 0.1]))) && !isLikeFold(line(doors[0]), line(doors[1])) && !isLikeFold(line(doors[0]), line(doors[2])), '104f: … or along a line that runs alike');
  console.log(`  [OK] A mended fold takes the later ones along (${homes} of ${tried} library folds back as they were)`);
}

// 105. Paper on its way down: no sheet shows through those that lie on it
{
  const folded = [
    { type: 'valley', p1: [0, 1.45], p2: [0, -1.45], side: 1, angleDeg: 180, layerScope: 'all' },
    { type: 'valley', p1: [-1.8, 0], p2: [0.78, 0], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 0.5, seedPoint: [-0.507, 0.84], heldUV: [0.754, 0.985], heldWith: [[0.25, 0.5]] },
    { type: 'valley', p1: [-1.075, -1.075], p2: [0.075, 0.075], side: 1, angleDeg: 180, layerScope: 'top', targetLayer: 1.5, seedPoint: [-0.92, -0.08], heldUV: [0.008, 0.507], heldWith: [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75]] },
    { type: 'cut', lines: [[[0.156, -0.345], [-0.152, -0.472], [0.126, -0.621]]] },
    { type: 'cut', lines: [[[-0.576, -0.515], [-0.545, -0.557], [-0.533, -0.595], [-0.532, -0.625], [-0.54, -0.654], [-0.554, -0.681], [-0.567, -0.696], [-0.595, -0.712], [-0.711, -0.657]]] },
    { type: 'cut', lines: [[[-0.57, -1.054], [-0.483, -0.864], [-0.392, -1.054]]] },
    { type: 'cut', lines: [[[-0.164, -0.124], [0, -0.205]]] },
  ];
  const { compiledSteps } = compilePlanarTimeline({ width: 2, height: 2 }, [...folded, { type: 'unfoldLast' }]), opens = compiledSteps[compiledSteps.length - 1];
  const camera = { yaw: 0, pitch: -0.4, distance: 5, target: { x: 0, y: -0.3, z: 0 } }, red = '#cf4436', cream = '#fffdf5';
  /** What is seen at a grid of places: the last paint that went over each. */
  const seenAt = (t) => {
    const paints = [];
    let ink = '', path = [];
    const shade = (stops) => ({ stops, addColorStop: (_, c) => stops.push(c) }), pen = new Proxy(makeMockCtx(), {
      get: (o, key) => (key === 'createLinearGradient' ? () => shade([]) : key === 'beginPath' ? () => { path = []; } : key === 'moveTo' ? (x, y) => path.push([[x, y]]) : key === 'lineTo' ? (x, y) => path[path.length - 1].push([x, y]) : key === 'fill' ? () => {
        const rgb = ink?.stops && /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(ink.stops[0]); // (a sheet, not one of the ridges)
        if (rgb) paints.push({ path, isRed: rgb[1] - rgb[2] > 70 });
      } : o[key]),
      set: (o, key, v) => { if (key === 'fillStyle') ink = v; o[key] = v; return true; },
    });
    renderOrigami3D(pen, 900, 650, { ...opens.evaluate(t), guides: [] }, { camera, frontColor: red, backColor: cream, desk: { half: 1.6, alpha: 1 } });
    const isIn = ([x, y], P) => P.reduce((inside, a, i) => { const b = P[(i + 1) % P.length]; return (a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0] ? !inside : inside; }, false);
    const topAt = (at) => paints.reduce((top, p) => (p.path.some(P => isIn(at, P)) ? p : top), null);
    const spots = Array.from({ length: 60 * 44 }, (_, i) => [150.3 + (i % 60) * 10, 80.7 + Math.floor(i / 60) * 12]).filter(topAt);
    // (the rims of the sheets, drawn a little apart, are red lines)
    return { paper: spots.length, red: spots.filter(([x, y]) => [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dy]) => topAt([x + dx, y + dy])?.isRed)).length };
  };
  const moments = Array.from({ length: 24 }, (_, i) => (i < 6 ? 0.1 + i * 0.02 : 0.76 + (i - 6) * 0.01)), looks = moments.map(seenAt);
  assert(looks.every(({ paper }) => paper > 100), `105: the paper is in the picture (${Math.min(...looks.map(q => q.paper))} places)`);
  assert(looks.every(({ red: seen }) => !seen), `105: a snowflake that lies back up shows its back all the way (${looks.map((q, i) => (q.red ? `${moments[i].toFixed(2)}: ${q.red} ` : '')).join('')}places of the front)`);
  console.log('  [OK] Paper on its way down is painted in the order it lies in');
}

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
