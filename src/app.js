// ============================================================================
// app.js — Interactive 3D Origami Studio Controller (Desktop & Mobile Touch)
// Features: Direct Drag-to-Fold (Huzita-Hatori Axiom 2 live 3D folding!),
//           2-Point Precision Line Fold, Multi-Touch Pinch Zoom & Orbit,
//           Mobile Bottom Sheet Drawer, Timeline Scrubber & Full-Process GIF
// ============================================================================

import { buildCamera, focalPixels, turnFlat, v3, add, sub, scale, dot, cross, norm, dist, lerp3, polyNormal, polyCentroid, polyArea3D, screenToPlane, worldToCamera, projectPoint, splitPolygonByPlane, convexOutline } from './math3d.js';
import { outcomeOf, picturesOfWays } from './foldPictures.js';
import { BEND_FACE_BUDGET, compilePlanarTimeline, compilePlanarStep, computeSnapPoints, computeAngleBisectorTargets, getScaleTicks, piecesOf, onePerSheet, findHeldSheet, analyzeLineFoldSides, createInitialPaper, findHeldFace, reachPinchedPaper, foldsAsFarAs, sheetsLiftedWith, bodyBehind, sheetsEndingAt, twinGap, bodiesAtTip, bodiesBeside, tipAxis, wanderingCreases, sheetsBoundTo, sheetsGoneAlong, turnsPage, seekFoldVariants, seekPairVariants, foldWithPile, repeatBehind, flapBehind, isFlatPaper, analyzeGrabPoint, suggestGrabLayer, listSheetsAt, sheetAndCovers, sheetsOverlap, findUnfoldTargetForUV, uvPolyCentroid, blowsUp, withoutStep, foldedLast, stepsWithout, stepsWith, asSavedThen, ridgesOfSheet, sheetsOverRidge, otherPlies, endOfBox, pleatOn, foldsInTurn } from './planarEngine.js';
import { seekRestAnew, foldRestAnew, isLikeFold } from './refold.js';
import { evenness } from './bag.js';
import { pocketsAtRest, mouthOpen, mouthOf, mouthPulled } from './pockets.js';
import { ORIGAMI_CATALOG, PAPER_PRESETS } from './kinematicModels.js';
import { renderOrigami3D, motifPicture, sheetsOverlap2D, drawDragBadge, renderCreasePattern2D, computeLayerThick, isScreenPointOccluded, isBehindPaper, distToSegmentSq2D, pick3DCreaseAtPoint, PAPER_PATTERNS } from './renderer3d.js';
import { GifEncoder, createGifWorker } from './gifEncoder.js';
import { checkFlatFoldable, hitTestCrease2D, parseFoldFileText } from './origamiAnalysis.js';
import { creasePatternOf, countCreases } from './creasePattern.js';
import { PLEAT_WAYS } from './pleats.js';
import { isMereSeam, ledOut, runOn, scrapsInSight, snipAlong, strokeMeant } from './scissors.js';
import { UI_STRINGS, getInitialLang, saveLang, localizeModel } from './i18n.js';
import { createPaperAudio } from './paperAudio.js';
import { getPaperMaterial, createSpringState, stepDampedSpring, hasLanded, computeSpringbackDeg } from './paperPhysics.js';
import {
  saveDraftToStorage, loadDraftFromStorage, clearDraftFromStorage, noteOpening, noteOpened, savePlace, loadPlace, saveAlong, loadAlong, saveOwnPaper, loadOwnPaper,
  loadGalleryWorks, saveWorkToGallery, deleteWorkFromGallery, isInGallery, worksAreSame, nameInGallery, renameInGallery, MAX_ASIDE_ITEMS,
  buildPortableWorkPayload, encodeWorkShareHash, decodeWorkShareHash, holdsWork, parseWorkJsonText,
  getSavedThemePref, saveThemePref, hasSeenCoachmark, markCoachmarkSeen, loadTips, saveTips, undoDepth,
} from './studioStorage.js';
import {
  renderSnapshotPng, triggerBlobDownload, fileOfDataUrl, canSendFile, sizeInWords, downloadCreasePatternSvg, downloadWorkJson, downloadFoldFile,
  pickBestVideoMimeType, renderInstructionSheetCanvas,
  printInstructionSheetPdf, slugifyFilename, sheetMoment, isCreasedOnly,
} from './studioExporters.js';
import {
  extractStepPracticeGuides, matchStrokeToPracticeGuides,
  extractPracticeCornerHint, practiceIntent, leadsBehind, bestPracticeView,
} from './practiceMode.js';
import {
  HAND_HOME_PITCH, findPaperEdgeGrab, restingEdgeGrab, coverTest, showsBeside, paperAngleAt, goesOnBehind, isWholeEnd, collectFlatPaperLines, endsBehind, pleatEnds, isPleatedAlong, computeHandAlignTargets, edgesMeetingAt, marksAcross, materialPointAt,
  materialUVOnFace, mirroredSpot, shapeBetween, sampleMaterialPath, projectHandPath, closestOnHandPath, handPathSag, resolveHingeRelease, trackStillness, thinkAgain, asksWhereStill, standsAbove, staysUp, HAND_STAND_MS, HAND_BACK_REST_MS, HAND_BACK_STOP_MS, HAND_BACK_STAND_MS, shareOfSwing, trackCarry, carriesOver,
  snapStandingAngle, snapDoubt, cleanPullTolerance, createCreaseRub, advanceCreaseRub, rubbedSpans, isRubMotion, resolveTurnRelease, flickOver, letGoOnTheWay, pushOver, tookAim,
  deskVisibility, restsOnDesk, LOOK_TURN, deskLookOf, viewOfLook, lookOn, paperOutlineAngles, settleSpin, landingsAhead, layOnTable, trackHandRest, middlesAlong, halvingSpots, landingsOnMiddle, halfBeside,
  handAngleBetween, askewOfSwing, widthAt, ridgeOnPaper, middleLineAlong, thirdLineAlong, cornerHalves, wholeEdgeLandings, slantLandings, twinCreases, twinsOnSheet, sampleHandFrames, trackSpotPath, pickCarryCorner, carryInWords, wayOfCorner,
  outwardPath, carriedFraction, trackHandSwing, withoutDrift, swingRouteGap, swingUnderHand, endUnderHand, readFlapPull, trackFlapOpening, HAND_OPEN_REST_MS, headsHome, hingeOfArc, liesAlike, pullsOffPaper, beyondPage, isDrawnAside, pullsTipAside, takesHingeAlong, isWithinPile, slideReach,
} from './handFold.js';

export function initOrigamiStudio() {
  const initLang = getInitialLang();

  // ---- State ----
  const state = {
    lang: initLang, // 'en' (default) | 'ko'
    mode: 'library', // 'library' | 'free'
    catalogFilter: 'all', // 'all' | 'model' | 'basic' | '3d' | 'advanced'
    catalogSearch: '',
    selectedId: 'model-crane',
    frontColor: PAPER_PRESETS[0].front,
    backColor: PAPER_PRESETS[0].back,
    paperPattern: 'washi', // 'washi' | 'asanoha' | 'dots' | 'stripes' | 'grid' | 'gradient'
    paperMaterial: 'origami', // 'origami' | 'washi' | 'cardstock' | 'foil'
    paperPhysics: true,
    unpressedSpringback: null,
    showGuides: true,
    showWireframe: false,
    showXRay: false,
    showCP: true,
    askedForCP: false, // switched on by hand: shown even where it covers some paper
    autoOrbit: false,
    isHeldUp: false, // looked at in the air, not lying on the desk
    themePref: getSavedThemePref(), // 'auto' | 'light' | 'dark'
    isDark: false,
    sheetOpen: false,

    // Playback timeline (continuous float in [0, stepCount])
    playPos: 0,
    playing: true,
    loopPlay: false,
    loopHoldTimer: 0,
    playbackSpeed: 1.0,
    pauseBetweenSteps: 0.42,
    stepHoldTimer: 0,
    lastScrolledStepIdx: -1,
    savedLibPlayPos: null,
    savedLibPlaying: true,

    // 3D Orbit Camera
    camera: { yaw: 0.58, pitch: 0.34, distance: 4.8, target: v3(0, 0, 0), spin: 0, zoom: 1 },
    lookAt: null, // the spot of the paper brought to the middle of the stage, null = the whole paper
    spinRest: 0, // how far the sheet lies turned on the desk
    walked: null, // ({ from, to }: only because it is looked at from the side)
    deskAt: { x: 0, y: 0 }, // the middle of the desk mat in sheet coordinates: it stays put while the sheet turns
    targetCamera: null,
    userZoomScale: 1.0,

    // Free Fold Studio state
    freeTitle: UI_STRINGS[initLang].defaultFreeTitle,
    freePaper: { presetId: 'square', width: 2.0, height: 2.0, rotationDeg: 0, cmW: 15, cmH: 15 },
    ownPaper: null, // the paper last chosen by hand: new sheets are of that kind, whatever a model was folded from
    freeSteps: [],
    freeRedo: [],
    activeWorkId: null,
    freeResetBackup: null, // the work a new sheet, a fork or a loaded model took the place of; undoing brings it back
    freeTool: 'valley', // 'valley' | 'mountain' | 'precrease' | 'pleat' | 'insideReverse' | 'outsideReverse' | 'sink' | 'rabbitEar' | 'squash' | 'petal' | 'tuck' | 'swivel'
    freeFoldDir: 'valley', // 'valley' (toward Front +Z) | 'mountain' (toward Back -Z)
    freeInteractMode: 'hand', // 'hand' | 'line' (lines are drawn, to fold along them) | 'cut'
    handFlapAction: 'swing', // pulling a folded flap: 'swing' it on its crease | 'crease' it anew
    freeAngle: 180,
    freeLayerScope: 'all', // 'all' | 'top' | 'bottom' (for the tools; a hand takes the sheet in front, or all of them:)
    handTakesPile: false,
    freePleatOffset: 0.25,
    freeMirror: false,
    lineScaleMode: 'tenth', // 'tenth' (10%) | 'third' (1/3·1/6) | 'eighth' (1/4·1/8)
    dismissedPostFoldStepIdx: -1,
    activeCamPreset: '3d',
    coachMarkActive: !hasSeenCoachmark(),
    coachMarkStart: 0,
    activeExportTab: 'gif',
    practice: {
      active: false,
      stepIdx: 0,
      animatingTo: null,
      returning: false, // a half-finished pull falling back to the start of the step
      pull: null, // { path, t, moved } while a hand carries the paper through the step
      guides: [],
      cornerHint: null,
      strokeStart: null,
      strokeEnd: null,
      calledAt: 0, // when the hand took another place, and the glowing spot called it back
      view: null, // { yaw, pitch, key } the paper was laid in for this step
      doneWith: '', // the model that has just been folded along to its end
      matchedFlashUntil: 0,
    },
    restoredStepCount: 0,
    restoredToastShown: false,

    // Interactive Line-Fold & On-Paper Direct Manipulation state
    pickP1: null,
    pickP2: null,
    pickSurfaceNormal: null, // 3D face normal of the surface the line is drawn on
    pleatFirstLine: null, // { p1, p2, surfaceNormal } when drawing 2nd line of a 2-line Pleat/Crimp
    hoverWorld: null,
    hoveredSnap: null,
    hoverCorner: null, // { pt, inwardDir }: the corner under the pointer curls up a little
    hoveredFlatCrease: null, // { crease, seg3d, scrA, scrB } for 1-click refolding along 3D pre-crease
    previewSkillOverride: null, // temporary 3D technique hover preview key
    pull3DHovered: false,
    pull3DActive: false,
    pull3DCompiled: null,
    pull3DStep: null,
    pull3DAt: null, // where on screen its handle was when it was grabbed
    pull3DGrab: null, // the paper within reach there, until it is clear which of the two is meant
    pull3DProgress: 0,
    mouth: null, // the paper fortune teller while it opens or shuts, see takeMouth()
    hoverSide: 0,
    lineDrawing: false, // finger/mouse is down drawing the crease line
    lineAngleDeg: null, // live crease angle (to the paper edge) while drawing
    lineSnapKey: '', // i18n key of the snap the line end sits on
    lineSnapLabel: '', // localized snap label (e.g. Corner, Face Center, Edge 30%, Angle Bisector)
    activeLineEdge: null, // { a, b, pct, ticks, layer } for illuminating scale ticks along hovered edge
    activeBisector: null, // { origin, target, halfAngleDeg } when locked onto a corner angle bisector
    lineRefAngle: 0, // paper edge direction the 5° grid is measured from
    // Hold-and-Slide live 3D partial-angle sculpting
    angleScrubActive: false,
    angleScrubDeg: 90,
    angleScrubSide: 0,
    angleScrubCompiled: null,
    angleScrubPointer: null,
    angleScrubHoldInfo: null,
    // Touch Long-Press hold-to-unfold state
    unfoldHold: null,
    // Long-click / long-press hold to switch stacked drag fold/unfold from 1 sheet to ALL sheets
    stackHold: null,

    // Interactive Direct Drag-to-Fold / Unfold live state
    dragFoldActive: false,
    dragScopeMode: 'single', // 'single' (one-click drag = 1 sheet) | 'all' (long-click drag = all sheets)
    dragPile: false, // "All sheets" is on, but the hand took hold in the middle of the paper: flaps open there as ever
    dragLead: 0, // how many of the `dragSheets` come along with the front sheet anyway
    dragStart: null,
    dragCurrent: null,
    dragSnapLabel: '',
    dragCrease: null,
    dragMirrorCrease: null,
    dragLiveStep: null,
    dragLiveCompiled: null,
    dragLiveT: 0,
    dragIsUnfold: false,
    dragUnfoldGhost: null,
    dragCancelZone: false,
    dragEdgeOn: false, // the pinched sheet is seen edge-on, so the finger cannot aim along it
    dragShiftFlip: false,
    dragAltFree: false,
    lastSnapId: '',
    // Physical drag model (corner follows the finger in 3D)
    dragProgress: 0,
    dragLift: 0.3,
    dragSpeed: 0,
    dragSpeedTarget: 0,
    dragPace: 0, // px per ms, smoothed: a hand on its way is not aiming yet
    dragFar: { of: null, px: 0 }, // how far the hand has been from where it took hold of this spot
    dragHurry: 0, // 0..1, how much of that counted when the fold was last worked out
    dragLastMoveT: 0,
    dragMovedAt: 0, // when the hand itself was there
    dragPointer: null,
    dragSnapped: false,
    dragUnfoldArc: null,
    dragLiveKey: '',
    dragRefAngle: 0,
    dragAngleSnap: 0, // 0 = none, 45 = diagonal (45°/135°), 90 = edge-aligned (0°/90°), 22 = halfway between, 1 = a tip straight back
    dragMotion: '', // 'swing' | 'unfold' | 'fold' once the hand has clearly started one of them
    dragGrips: null, // flaps that meet in the pinched corner; the pull decides which one is held
    dragLegs: null, // separate bodies of paper that end side by side in the pinched tip
    dragSheets: null, // sheets lifted together with the pinched one, fixed for the whole drag
    dragTook: null, // paper that went taut takes more of them along: { all, own }, `own` being those lifted before
    dragPlaced: null, // the fold currently shown for the drag, after the paper's own limits
    dragClock: 0, // what time it is for the hand
    dragStill: null, // since when the hand rests, and where: see trackStillness()
    dragBack: null, // a flap pulled back is folded back there and not opened: { x, y, id, was }
    dragBackOff: null, // where the hand has waited for the flap to stand: { x, y }
    dragTip: null, // which way the held tip runs: { S, uv, of, axis }
    dragOutOfReach: null, // creases the drag wanted to click into and could not reach: { keys, sheets, placed }
    dragArrived: null, // the place where the paper went taut while the hand pulled on: { landing, sx, sy, key, placed }
    dragLimited: '', // 'taut' | 'blocked' when the paper stopped before the finger did
    dragBlocked: '', // 'cross' | 'collide' when real paper could not make the dragged fold
    dragHeldSpot: null, // the pinched corner itself in sheet coordinates
    dragKeep: null, // sheets that were opened together and stay between the fingers
    dragPlies: null, // those in the hand before the other ply of double paper joined them
    dragReopened: null, // the held flap was opened during this drag and is being folded anew
    dragSoft: null, // the fold just made, as long as the hand has hold of its flap: it can still be shifted
    dragSlid: null, // it is being shifted: { step, type, scope, mirror, behind, at, reach, … }
    dragHome: null, // an opened flap has been laid back where it was: { at, dx, dy }, see putBackHome()
    dragSlideOver: false, // the flap went further than a little shift would, so that is not what is meant
    dragPicked: null, // { n, veil } one sheet chosen out of a stack; it is folded all by itself
    dragOffset: null, // the pull began on a handle beside the corner: how far the corner is off the finger
    dragFrame: null, // where the eye goes while an opening flap would leave the screen
    sheetFan: null, // handles spread out beside stacked corners, one per sheet
    sheer: null, // { uvs, k } sheets in front of the picked one, seen through
    sheerUntil: 0,
    settle: null,
    creaseFlash: null,
    // Fold-by-hand model (see handFold.js)
    hoverEdge: null, // { a, b, pt, layer, inwardDir } paper edge a hand could pinch right here
    turnHint: null, // { x, y, mid, text } beside the sheet, where a pull turns it on the desk
    dragByEdge: false, // the hand holds a straight edge, not a corner
    dragInside: false, // the hand pulls a flap by its face
    dragPressPt: null, // where the hand took the paper, a little beside the corner it carries
    dragTaken: null, // the same on the screen: { at: the corner, x, y, dx, dy: off that corner, scale: px per unit then }
    dragFinger: null, // where the finger itself is on the screen
    dragKeepsSpot: null, // does it stay on the spot it took, and not take the corner to its place?
    dragInHand: null, // { faces, idx, sheet } the faces of the sheet in the hand
    dragOutwards: false, // the hand pulls the paper away from itself: nothing to fold there
    dragAlignTargets: null, // landing spots that line paper edges / old creases up exactly
    dragOnePiece: false, // all the paper at the pinched spot is one piece around a ridge
    dragAhead: [], // { x, y, kind, line, k } places ahead of the hand it may be headed for, faded in by k
    dragPoints: null, // the points in sight that a held corner can land on
    dragHeldEdge: null, // the edge the paper is held by, if it is
    dragPages: null, // the ridges the held sheet hangs on, and on which of them it turns over like a page: { S, base, sheet, legs, ridges }
    dragTable: null, // a standing or leaning flap laid out as if it lay on the table, and what it can be aimed at there
    dragTurn: null, // the flaps that can still be turned about their root by the sheet in the hand
    dragAlignLine: null, // the line the held edge is currently lined up with
    dragGrabPairs: null, // unfold arcs through the exact spot the hand holds
    dragWayBack: null, // a closed tip that only opens once it is back where its fold took it from
    dragLanding: null, // what the paper is brought to now, and since when: { id, x, y, since, before, rest }
    dragTold: false, // has it been said in this pull how to put the paper down beside a place it clicks into?
    dragOff: 0, // how far the hand is off the place where the paper has clicked in (px)
    dragTried: new Map(), // could the end of the flap be folded back at this place? (tried out once)
    dragLeft: new Map(), // places the hand has left again: where -> { at: when, near }; at -Infinity: it stays away from there
    dragHinge: null, // { path, compiled, maxDeg, startDeg, t } flap that can swing on its last crease
    dragHingeActive: false,
    dragHingeHeld: false,
    dragTouch: false, // a real fingertip covers the paper: show the loupe
    creaseRub: null, // fingertip currently running along a ridge
    cut: null, // the scissors at work: { trail, px, pointer, isOther, isFree } and what comes of it (see readCut)
    soundOn: true,

    // Compiled timeline cache
    compiledPlanar: null,
    snapPoints: [],
    lineSnapPoints: [], // denser set for Line Fold: corners, edge 25/50/75 %, face centres

    // GIF export state
    gifBusy: false,
    gifCancel: false,
    gifBlobUrl: null,
    gifBlob: null,
    activeGifWorker: null,

    // v2.1.0 features state
    showKawasaki: false,
    highlightedCrease: null,
    selectedCrease: null,
    last3DCreaseHoverMs: 0,
    customFrontTexUrl: '',
    customBackTexUrl: '',
    customFrontTexCanvas: null,
    customBackTexCanvas: null,
    videoBusy: false,
    videoCancel: false,
    videoBlob: null,
    videoMime: '',
    videoBlobUrl: null,
    sheetCanvas: null,
    sheetBlob: null,
    deferredInstallPrompt: null,
  };

  // ---- Localization Helpers ----
  const t = (key, ...args) => {
    const dict = UI_STRINGS[state.lang] || UI_STRINGS.en;
    const val = dict[key] !== undefined ? dict[key] : UI_STRINGS.en[key];
    return typeof val === 'function' ? val(...args) : val;
  };

  function applyStaticI18n() {
    document.documentElement.lang = state.lang;
    document.title = t('docTitle');
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const val = t(el.dataset.i18n);
      if (typeof val === 'string') el.textContent = val;
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const val = t(el.dataset.i18nTitle);
      if (typeof val === 'string') el.title = val;
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const val = t(el.dataset.i18nPlaceholder);
      if (typeof val === 'string') el.placeholder = val;
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const val = t(el.dataset.i18nAria);
      if (typeof val === 'string') el.setAttribute('aria-label', val);
    });
    document.querySelectorAll('[data-i18n-count]').forEach((el) => {
      el.textContent = t('countUnit', el.dataset.i18nCount);
    });
    document.querySelectorAll('[data-lang-opt]').forEach((el) => {
      el.classList.toggle('active', el.dataset.langOpt === state.lang);
    });
    document.querySelectorAll('#fold-3d-skills [data-tool]').forEach((btn) => {
      btn.querySelector('span').textContent = t('lineWayNames')[btn.dataset.tool];
      btn.title = t('lineWayTitles')[btn.dataset.tool];
    });
    const patNames = UI_STRINGS[state.lang]?.paperPatterns || {};
    document.querySelectorAll('[data-pattern]').forEach((btn) => {
      const picture = motifPicture(btn.dataset.pattern);
      btn.innerHTML = `<i class="pattern-pic"${picture && ` style="background-image: url(${picture})"`}></i>${patNames[btn.dataset.pattern]}`;
    });
  }

  function toggleLanguage() {
    const prevDefault = UI_STRINGS[state.lang].defaultFreeTitle;
    state.lang = state.lang === 'en' ? 'ko' : 'en';
    saveLang(state.lang);
    if (!state.freeTitle || state.freeTitle === prevDefault) {
      state.freeTitle = t('defaultFreeTitle');
    }
    applyStaticI18n();
    renderPaperSwatches();
    if ($('fold-guide-modal')?.classList.contains('open')) renderFoldGuideModal();
    syncUI();
  }

  // ---- DOM References ----
  const $ = (id) => document.getElementById(id);
  const canvas = $('viewport-canvas');
  const ctx = canvas.getContext('2d');
  const cpCanvas = $('cp-canvas');
  const cpCtx = cpCanvas.getContext('2d');

  // Phones, held upright or lying on their side, and tablets held upright get the layout with the paper all over the screen (see styles.css)
  const compactScreen = window.matchMedia('(max-width: 768px), (max-width: 1000px) and (max-height: 500px), (max-width: 900px) and (orientation: portrait)');
  const isMobileViewport = () => compactScreen.matches;

  // A fingertip covers what it points at and lands less exactly than a mouse or a pen, on any screen
  let pointing = window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
  const withFinger = () => pointing === 'touch';
  // When the hand did that: a phone busy drawing hears of it late, and then of several things at once
  let handAt = 0;
  const pointWith = (e) => {
    const late = performance.now() - e.timeStamp;
    handAt = performance.now() - (late > 0 && late < 3000 ? late : 0);
    if (e.pointerType) pointing = e.pointerType;
  };

  // Complete Light / Dark theme controller (respects user toggle & OS prefers-color-scheme)
  const darkMediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function applyTheme(pref = state.themePref) {
    state.themePref = pref;
    const html = document.documentElement;
    let dark = false;
    if (pref === 'dark') dark = true;
    else if (pref === 'light') dark = false;
    else {
      if (html.classList.contains('dark')) dark = true;
      else if (html.classList.contains('light')) dark = false;
      else dark = !!(darkMediaQuery && darkMediaQuery.matches);
    }
    state.isDark = dark;
    html.classList.toggle('dark', dark);
    html.classList.toggle('light', !dark);
    if ($('toggle-dark')) $('toggle-dark').classList.toggle('active', dark);
  }
  applyTheme(state.themePref);
  if (darkMediaQuery && darkMediaQuery.addEventListener) {
    darkMediaQuery.addEventListener('change', () => {
      if (state.themePref === 'auto') { applyTheme('auto'); renderAll(); }
    });
  }
  window.addEventListener('themechange', () => { applyTheme(state.themePref); renderAll(); });

  function dismissCoachMark() {
    if (!state.coachMarkActive) return;
    state.coachMarkActive = false;
    markCoachmarkSeen();
  }

  // ---- Mobile Bottom Sheet Controls (+ Swipe-Down to Close) ----
  function openSheet() {
    state.sheetOpen = true;
    const sb = $('studio-sidebar');
    sb.style.transform = '';
    sb.classList.add('sheet-open');
    sb.classList.toggle('for-tools', state.mode !== 'library');
    $('panel-free').scrollTop = 0;
    $('sheet-backdrop').classList.add('open');
    $('sheet-title').textContent = state.mode === 'library'
      ? t('sheetTitleLibrary')
      : t('sheetTitleFree');
  }

  function closeSheet() {
    state.sheetOpen = false;
    const sb = $('studio-sidebar');
    sb.style.transform = '';
    sb.classList.remove('sheet-dragging');
    sb.classList.remove('sheet-open');
    $('sheet-backdrop').classList.remove('open');
  }

  // Swipe down on mobile bottom sheet header handle to dismiss smoothly
  const sheetHeaderEl = document.querySelector('.sheet-header');
  if (sheetHeaderEl) {
    let sheetSwipeStartY = 0;
    let sheetSwipeDy = 0;
    let sheetSwiping = false;
    sheetHeaderEl.addEventListener('pointerdown', (e) => {
      if (!state.sheetOpen || e.target.closest('button')) return;
      sheetSwiping = true;
      sheetSwipeStartY = e.clientY;
      sheetSwipeDy = 0;
      $('studio-sidebar').classList.add('sheet-dragging');
      try { sheetHeaderEl.setPointerCapture(e.pointerId); } catch {}
    });
    sheetHeaderEl.addEventListener('pointermove', (e) => {
      if (!sheetSwiping) return;
      sheetSwipeDy = Math.max(0, e.clientY - sheetSwipeStartY);
      $('studio-sidebar').style.transform = `translateY(${sheetSwipeDy}px)`;
    });
    const finishSheetSwipe = () => {
      if (!sheetSwiping) return;
      sheetSwiping = false;
      const sb = $('studio-sidebar');
      sb.classList.remove('sheet-dragging');
      if (sheetSwipeDy > 72) {
        closeSheet();
      } else {
        sb.style.transform = '';
      }
    };
    sheetHeaderEl.addEventListener('pointerup', finishSheetSwipe);
    sheetHeaderEl.addEventListener('pointercancel', finishSheetSwipe);
  }

  // ---- Toast, Haptics, Auto-Save, Mirror, Loop & Shortcuts Helpers ----
  let toastTimer = null;
  let joinedTold = false;
  function showToast(msg, durationMs = 2000) {
    // (over an open window, where the foot of the stage lies in the dark)
    const el = $(document.querySelector('.modal-backdrop.open') ? 'window-toast' : 'studio-toast');
    if (!el || !msg) return;
    hideToast();
    el.textContent = withFinger() ? msg.replace(/\s?\(Ctrl[^)]*\)/, '') : msg; // (a phone has no such keys)
    // It takes the place of the advice at the foot of the stage, where it hides no paper (on a phone it goes to the top
    // while the hand itself is down there)
    const stage = canvas.getBoundingClientRect(), cards = stageBars.top.filter(q => q?.offsetHeight).map(q => q.getBoundingClientRect().bottom - stage.top);
    el.style.setProperty('--below-cards', `${Math.round(Math.max(0, ...cards)) + 6}px`);
    el.classList.toggle('at-top', [...activePointers.values()].some(p => p.y > stage.height * 0.56));
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, durationMs);
  }

  function hideToast() {
    for (const id of ['studio-toast', 'window-toast']) $(id)?.classList.remove('show');
  }

  // Some things are explained the first times only, and no more once the hand has done them
  const tips = loadTips();
  const isToTell = (tip) => (tips[tip] || 0) < 2;
  function noteTip(tip, isKnown = false) {
    tips[tip] = isKnown ? 99 : (tips[tip] || 0) + 1;
    saveTips(tips);
  }

  const paperAudio = createPaperAudio(() => state.soundOn);
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(type, paperAudio.wake, { capture: true, passive: true });

  function triggerHaptic(ms = 8) {
    try {
      if (withFinger() && navigator.vibrate) navigator.vibrate(ms);
    } catch {
      // Ignore unsupported vibration environments
    }
  }

  function syncCustomTexUI() {
    const fBtn = $('btn-tex-front');
    const fThumb = $('tex-front-thumb');
    const fClr = $('btn-tex-front-clear');
    if (fBtn) fBtn.classList.toggle('has-tex', !!state.customFrontTexUrl);
    if (fThumb) fThumb.style.backgroundImage = state.customFrontTexUrl ? `url("${state.customFrontTexUrl}")` : '';
    if (fClr) fClr.style.display = state.customFrontTexUrl ? 'grid' : 'none';

    const bBtn = $('btn-tex-back');
    const bThumb = $('tex-back-thumb');
    const bClr = $('btn-tex-back-clear');
    if (bBtn) bBtn.classList.toggle('has-tex', !!state.customBackTexUrl);
    if (bThumb) bThumb.style.backgroundImage = state.customBackTexUrl ? `url("${state.customBackTexUrl}")` : '';
    if (bClr) bClr.style.display = state.customBackTexUrl ? 'grid' : 'none';
  }

  function hydrateCustomTexture(side, dataUrl) {
    const isFront = side === 'front';
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      if (isFront) { state.customFrontTexUrl = ''; state.customFrontTexCanvas = null; }
      else { state.customBackTexUrl = ''; state.customBackTexCanvas = null; }
      syncCustomTexUI();
      return;
    }
    if (isFront) state.customFrontTexUrl = dataUrl;
    else state.customBackTexUrl = dataUrl;
    syncCustomTexUI();
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const sz = 512;
      c.width = sz; c.height = sz;
      const g = c.getContext('2d');
      const iw = img.naturalWidth || sz, ih = img.naturalHeight || sz;
      const sc = Math.max(sz / iw, sz / ih);
      const dw = iw * sc, dh = ih * sc;
      g.drawImage(img, (sz - dw) * 0.5, (sz - dh) * 0.5, dw, dh);
      if (isFront) state.customFrontTexCanvas = c;
      else state.customBackTexCanvas = c;
      renderAll();
    };
    img.src = dataUrl;
  }

  function loadImageFileToTexture(side, file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        const sz = 512;
        c.width = sz; c.height = sz;
        const g = c.getContext('2d');
        const iw = img.naturalWidth || sz, ih = img.naturalHeight || sz;
        const sc = Math.max(sz / iw, sz / ih);
        const dw = iw * sc, dh = ih * sc;
        g.drawImage(img, (sz - dw) * 0.5, (sz - dh) * 0.5, dw, dh);
        const dataUrl = c.toDataURL('image/jpeg', 0.82);
        if (side === 'front') {
          state.customFrontTexUrl = dataUrl;
          state.customFrontTexCanvas = c;
        } else {
          state.customBackTexUrl = dataUrl;
          state.customBackTexCanvas = c;
        }
        syncCustomTexUI();
        saveFreeDraft();
        renderAll();
        const sideLabel = side === 'front' ? (state.lang === 'ko' ? '앞면' : 'front') : (state.lang === 'ko' ? '뒷면' : 'back');
        showToast(t('toastTexLoaded', sideLabel), 2000);
      };
      img.onerror = () => showToast(t('toastTexInvalid'), 2200);
      img.src = String(reader.result || '');
    };
    reader.onerror = () => showToast(t('toastTexInvalid'), 2200);
    reader.readAsDataURL(file);
  }

  /** All of the present work, for undoing at one go what replaces it. */
  function snapshotOfWork() {
    const copy = (v) => JSON.parse(JSON.stringify(v));
    const { frontColor, backColor, paperPattern, paperMaterial, customFrontTexUrl, customBackTexUrl, activeWorkId } = state;
    return {
      steps: copy(state.freeSteps), redo: state.freeRedo.map(s => (s.work ? s : copy(s))), title: state.freeTitle, paper: copy(state.freePaper),
      frontColor, backColor, paperPattern, paperMaterial, customFrontTexUrl, customBackTexUrl, activeWorkId, back: state.freeResetBackup, rest: restAside,
    };
  }

  /**
   * Something else takes the place of the present work. Undoing brings the work back when no more
   * than `steps` of the new one are left, and what it had itself taken the place of after that.
   */
  function setWorkAside(steps = [], more = {}) {
    state.freeResetBackup = { ...snapshotOfWork(), ...more, depth: undoDepth(steps) };
    restAside = null;
    let old = state.freeResetBackup;
    for (let n = 0; n < 12 && old; n++) old = old.back;
    if (old) old.back = null;
  }

  /**
   * Folds on the desk that nobody has saved go into the box before the `next` work takes their place.
   * What became of them, as a key of the texts; '' if there was nothing to keep.
   */
  function keepWhatLies(next = null) {
    const work = workOnDesk(), { steps } = work;
    if (steps.length < 3 && !steps.some(s => s.type === 'cut')) return ''; // (soon folded once more, and Undo brings it back)
    if (isInGallery(work) || (next?.paper && worksAreSame(work, next))) return '';
    if (next?.id === work.id) work.id = null; // (an older state of this very work is opened once more: both are kept)
    const sheet = state.mode === 'free' ? null : compilePlanarTimeline(state.freePaper, state.freeSteps);
    return saveWorkToGallery({ ...work, thumb: captureWorkThumbnail(sheet) }, { aside: true }) ? 'toastKeptAside' : 'toastNoRoomAside';
  }

  function bringBackWork(snap) {
    state.freeResetBackup = snap.back || null;
    restAside = snap.rest || null;
    state.freeSteps = [...snap.steps];
    state.freeRedo = [...snap.redo];
    state.freeTitle = snap.title;
    state.freePaper = snap.paper;
    state.frontColor = snap.frontColor;
    state.backColor = snap.backColor;
    state.paperPattern = snap.paperPattern || 'washi';
    state.paperMaterial = getPaperMaterial(snap.paperMaterial).id;
    hydrateCustomTexture('front', snap.customFrontTexUrl || '');
    hydrateCustomTexture('back', snap.customBackTexUrl || '');
    state.activeWorkId = snap.activeWorkId || null;
    if ($('color-front')) $('color-front').value = state.frontColor;
    if ($('color-back')) $('color-back').value = state.backColor;
    clearInteractiveDraft();
    clearUnpressedSpringback();
    rebuildCompiledTimeline();
    state.playing = false;
    state.playPos = snap.at ?? state.freeSteps.length;
    renderPaperSwatches();
    saveFreeDraft();
    syncUI();
  }

  function saveFreeDraft() {
    const isKept = saveDraftToStorage({
      title: state.freeTitle,
      paper: state.freePaper,
      steps: wholeSteps(),
      frontColor: state.frontColor,
      backColor: state.backColor,
      paperPattern: state.paperPattern,
      paperMaterial: state.paperMaterial,
      customFrontTexUrl: state.customFrontTexUrl,
      customBackTexUrl: state.customBackTexUrl,
      mirror: state.freeMirror,
      foldDir: state.freeFoldDir,
      workId: state.activeWorkId,
    });
    // Folds that would be gone with the page: said once, as soon as there is something to lose
    if (isKept) state.toldUnkept = false;
    else if (!state.toldUnkept && state.freeSteps.length > 2) {
      state.toldUnkept = true;
      setTimeout(() => showToast(t('toastNotKept'), 7000), 1200);
    }
  }

  /** Is there a sheet at the end of these steps? A damaged file or link may leave out where to fold, or have it miles away from the paper. */
  function canBeFolded(paper, steps) {
    const isHere = ({ faces }) => faces.every(f => f.pts.every(p => Math.abs(p.x) + Math.abs(p.y) + Math.abs(p.z || 0) < 1000));
    try {
      const { compiledSteps, finalState } = compilePlanarTimeline(paper, steps);
      return isHere(finalState) && compiledSteps.every(q => !q.endState || isHere(q.endState));
    } catch {
      return false;
    }
  }

  function applyLoadedWorkData(data, { workId = null, switchToFree = false, notify = '' } = {}) {
    if (!data) return false;
    // A saved or shared work that belongs to a moving Library model opens there and leaves the free fold alone
    const match = switchToFree && typeof data.libraryModelId === 'string' && ORIGAMI_CATALOG.find(m => m.id === data.libraryModelId);
    const steps = asSavedThen(JSON.parse(JSON.stringify(data.steps || [])));
    if (!match && !canBeFolded(data.paper, steps)) {
      showToast(t('toastWorkDamaged'), 3600);
      return false;
    }
    let kept = '';
    if (switchToFree && !match) {
      putPaperDown();
      kept = keepWhatLies(data);
      restAside = null;
      if (state.freeSteps.length > 0) setWorkAside();
    }
    if (typeof data.frontColor === 'string') {
      state.frontColor = data.frontColor;
      if ($('color-front')) $('color-front').value = data.frontColor;
    }
    if (typeof data.backColor === 'string') {
      state.backColor = data.backColor;
      if ($('color-back')) $('color-back').value = data.backColor;
    }
    if (typeof data.paperPattern === 'string') {
      state.paperPattern = data.paperPattern;
    }
    state.paperMaterial = getPaperMaterial(data.paperMaterial).id;
    hydrateCustomTexture('front', data.customFrontTexUrl || '');
    hydrateCustomTexture('back', data.customBackTexUrl || '');
    if (match) {
      selectLibraryModel(match.id, true);
      renderPaperSwatches();
      syncUI();
      if (notify) showToast(notify, 2400);
      return true;
    }
    state.freeSteps = steps;
    state.freeRedo = [];
    state.activeWorkId = workId;
    if (data.paper && typeof data.paper.width === 'number') state.freePaper = { ...data.paper };
    if (typeof data.title === 'string' && data.title.trim()) state.freeTitle = data.title;
    state.freeMirror = !!data.mirror;
    if (data.foldDir === 'mountain' || data.foldDir === 'valley') {
      state.freeFoldDir = data.foldDir;
      if (state.freeTool === 'valley' || state.freeTool === 'mountain') {
        state.freeTool = data.foldDir;
      }
    }
    if (switchToFree) {
      exitPracticeMode(false);
      state.mode = 'free';
      state.autoOrbit = false;
      state.playing = false;
      clearInteractiveDraft();
      rebuildCompiledTimeline();
      state.playPos = state.freeSteps.length;
      const bounds = getCurrentPaperBounds();
      resetLook();
      state.activeCamPreset = 'front';
      state.targetCamera = { ...getFreeHomeView(), distance: idealDistanceForRadius(bounds.radius) };
      if (!liesFlatAt(state.playPos)) lookAcross();
      renderPaperSwatches();
      saveFreeDraft();
      syncUI();
    }
    if (notify) showToast(kept ? `${notify} · ${t(kept)}` : notify, kept ? 4200 : 2400);
    return true;
  }

  function loadFreeDraft() {
    const data = loadDraftFromStorage(), own = state.ownPaper = loadOwnPaper();
    if (!data) {
      if (own) state.freePaper = { ...own };
      return;
    }
    // Twice in a row the page never came so far as to show these folds: they wait in the box
    if (noteOpening() > 1 && (isInGallery({ ...data, id: data.workId }) || saveWorkToGallery({ ...data, id: null }, { aside: true }))) {
      clearFreeDraft();
      if (own) state.freePaper = { ...own };
      showToast(t('toastTooSlow'), 7000);
      return;
    }
    if (applyLoadedWorkData(data, { workId: data.workId || null })) state.restoredStepCount = data.steps.length;
  }

  function clearFreeDraft() {
    clearDraftFromStorage();
  }

  function isHandMode() {
    return state.freeInteractMode === 'hand';
  }
  /** The paper lies on the desk before the hands, whatever tool they hold: folded freely, or along with the library. */
  function isAtDesk() {
    return state.mode === 'free' || state.practice.active;
  }
  /** Folds a bare hand can do without a drawn line first. */
  function isHandTool(tool) {
    return tool === 'valley' || tool === 'mountain' || tool === 'precrease';
  }
  function isLineMode() {
    return state.freeInteractMode === 'line';
  }

  /** Resting view of the free-fold sheet: as it lies on the desk. */
  function getFreeHomeView() {
    return { yaw: 0, pitch: HAND_HOME_PITCH };
  }

  function setInteractMode(mode) {
    state.freeInteractMode = mode;
    // Techniques that need a drawn crease line cannot stay armed in bare hands
    if (isHandMode() && !isHandTool(state.freeTool)) state.freeTool = state.freeFoldDir;
    clearInteractiveDraft();
    if (isLineMode()) state.dismissedPostFoldStepIdx = state.freeSteps.length - 1; // (a new line is wanted, not the last fold in another way)
    if (mode === 'cut' && state.unpressedSpringback) state.unpressedSpringback.targetP = 1; // (held flat for the scissors)
    syncUI();
  }

  function preserveDrawnLineOrClear() {
    if (isLineMode() && state.pickP1 && state.pickP2 && !state.angleScrubActive && !state.dragFoldActive && !state.cut) {
      const p1 = state.pickP1;
      const p2 = state.pickP2;
      const sn = state.pickSurfaceNormal;
      clearInteractiveDraft();
      state.pickP1 = p1;
      state.pickP2 = p2;
      state.pickSurfaceNormal = sn;
    } else {
      clearInteractiveDraft();
    }
  }

  function setFoldDir(dir) {
    const next = dir === 'mountain' ? 'mountain' : 'valley';
    state.freeFoldDir = next;
    if (state.freeTool === 'valley' || state.freeTool === 'mountain') {
      state.freeTool = next;
    }
    if (state.freeInteractMode === 'cut') setInteractMode('hand'); // (that is how to fold: the scissors are put down)
    preserveDrawnLineOrClear();
    saveFreeDraft();
    syncUI();
  }

  /** The other way, said in words the first few times: what "behind" means shows only with the next fold. */
  function turnFoldDir() {
    setFoldDir(state.freeFoldDir === 'mountain' ? 'valley' : 'mountain');
    if (dirTold++ < 4) showToast(t(state.freeFoldDir === 'mountain' ? 'toastFoldsBehind' : 'toastFoldsOver'), 2600);
  }
  let dirTold = 0;

  function setFoldTool(tool) {
    state.freeTool = tool;
    state.previewSkillOverride = null;
    if (tool === 'valley' || tool === 'mountain') {
      state.freeFoldDir = tool;
    } else if (tool !== 'precrease' && tool !== 'pleat' && $('fold-3d-skills')) {
      $('fold-3d-skills').open = true;
    }
    if (state.mode === 'free' && isHandMode() && !isHandTool(tool)) setInteractMode('line');
    else if (state.freeInteractMode === 'cut') setInteractMode(isHandTool(tool) ? 'hand' : 'line'); // (the scissors are put down)
    preserveDrawnLineOrClear();
    saveFreeDraft();
    syncUI();
  }

  function setScaleMode(mode) {
    const next = (mode === 'third' || mode === 'eighth') ? mode : 'tenth';
    if (state.lineScaleMode === next) return;
    state.lineScaleMode = next;
    if (state.mode === 'free' && state.compiledPlanar) state.lineSnapPoints = aimsOn(state.compiledPlanar, true);
    syncUI();
  }

  function syncOptionsSummary() {
    if (!$('options-summary')) return;
    const parts = [];
    if (state.freeAngle !== 180) parts.push(`${state.freeAngle}°`);
    if (state.lineScaleMode !== 'tenth') parts.push(state.lineScaleMode === 'third' ? t('scaleThird') : t('scaleEighth'));
    if (isHandMode()) { if (state.handTakesPile) parts.push(t('pileAll')); }
    else if (state.freeLayerScope === 'top') parts.push(t('layerTop'));
    else if (state.freeLayerScope === 'bottom') parts.push(t('layerBottom'));
    $('options-summary').textContent = parts.length ? parts.join(' · ') : t('optDefault');
    $('options-summary').classList.toggle('has-active', parts.length > 0);
  }

  function setFreeAngle(deg) {
    const clamped = Math.max(15, Math.min(180, Math.round(Number(deg) || 180)));
    state.freeAngle = clamped;
    if ($('free-angle-slider')) $('free-angle-slider').value = String(clamped);
    if ($('free-angle-val')) $('free-angle-val').textContent = `${clamped}°`;
    syncOptionsSummary();
    document.querySelectorAll('[data-angle]').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.angle) === clamped);
    });
    updateFreeBanner();
  }

  function swapPaperColors() {
    takePaperColors({ front: state.backColor, back: state.frontColor });
    showToast(t('toastSwappedSides'), 1500);
  }

  function toggleMirrorFold() {
    state.freeMirror = !state.freeMirror;
    clearInteractiveDraft();
    saveFreeDraft();
    syncUI();
  }

  function toggleLoopPlay() {
    state.loopPlay = !state.loopPlay;
    state.loopHoldTimer = 0;
    syncPlaybackControls();
  }

  function openShortcutsModal() {
    closeSheet();
    if ($('shortcuts-modal')) $('shortcuts-modal').classList.add('open');
  }

  function closeShortcutsModal() {
    if ($('shortcuts-modal')) $('shortcuts-modal').classList.remove('open');
  }

  // ---- v2.3.0: Fold Style Discoverability, Inline How-To Card, Demos & Fold Guide Modal ----
  const TOOL_DEMO_MODEL_MAP = {
    fold: 'tech-valley',
    precrease: 'tech-precrease',
    pleat: 'tech-pleat',
    insideReverse: 'tech-reverse',
    outsideReverse: 'tech-outside-reverse',
    sink: 'tech-open-sink',
    rabbitEar: 'tech-rabbit-ear',
    squash: 'tech-squash',
    petal: 'tech-petal',
    tuck: 'tech-tuck',
    swivel: 'tech-swivel',
  };

  const TOOL_ICON_SVGS = {
    fold: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h10l6 6v8H4Z"/><path d="M14 5v6h6"/></svg>',
    precrease: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M5 19 19 5" stroke-dasharray="2.8 2.8"/></svg>',
    pleat: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 16 8.5 8l7 8L21 8"/></svg>',
    insideReverse: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 18 11 6l5 6-4 6"/><path d="M19 6 14 11m0-3.5V11h3.5"/></svg>',
    outsideReverse: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 18 11 8l4 10"/><path d="M7 8a6 6 0 0 1 11 2.5"/><path d="M19.5 7.5 18 11l-3.2-1.6"/></svg>',
    sink: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 18 9 11h6l5 7"/><path d="M12 4v10m-3-3 3 3 3-3"/></svg>',
    rabbitEar: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 4 19h16Z"/><path d="M12 4v10m-8 5 8-5m8 5-8-5" stroke-dasharray="2.4 2.2"/></svg>',
    squash: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 11l8 10 8-10Z"/><path d="M12 3v18" stroke-dasharray="2.4 2.2"/><path d="M7.5 11h9"/></svg>',
    petal: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 18h14Z"/><path d="M12 3 8.5 18m3.5-15 3.5 15"/><path d="M12 10V4m-2.5 2.5L12 4l2.5 2.5"/></svg>',
    tuck: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10v12H4Z"/><path d="M14 6h2v12h-2" opacity="0.45"/><path d="M20 12H9m3-3-3 3 3 3"/></svg>',
    swivel: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="18" r="2"/><path d="M6 18 11 5l6 3-11 10"/><path d="M14 7a7 7 0 0 1 5 6.5m2-1.5-2 2-2-2"/></svg>',
  };

  const guideIcon = (lines) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${lines}</svg>`;
  const GESTURE_ICON_SVGS = [
    guideIcon('<path d="M5 19 19 5"/><path d="M12 5h7v7"/>'),
    guideIcon('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5" stroke-dasharray="3 3"/>'),
    guideIcon('<path d="M4 12h16" stroke-dasharray="3 3"/><rect x="7" y="4" width="10" height="5" rx="2.5"/>'),
    guideIcon('<path d="M3 19h18"/><path d="M8 19V6"/><path d="M8 6c5 0 9 4 9 9" stroke-dasharray="3 3"/>'),
    guideIcon('<path d="M4 20 10 4" stroke-dasharray="3 3"/><path d="M14 20 20 4"/>'),
    guideIcon('<path d="M4 6h15"/><path d="M4 18h15"/><path d="M20 12H8"/><path d="m12 8-4 4 4 4"/>'),
    guideIcon('<path d="M12 21V5"/><path d="m8 9 4-4 4 4"/><path d="m3 13 5 5"/><path d="m21 13-5 5"/>'),
    guideIcon('<path d="M4 9v10h16V9"/><path d="M12 14V4"/><path d="m8.5 7.5 3.5-3.5 3.5 3.5"/>'),
    guideIcon('<path d="M12 3v18"/><path d="m8 7 4-4 4 4"/><path d="m8 17 4 4 4-4"/>'),
    guideIcon('<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>'),
    guideIcon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8"/><path d="M10.5 8v5"/><path d="M8 10.5h5"/>'),
    guideIcon('<circle cx="6" cy="7" r="2.6"/><circle cx="6" cy="17" r="2.6"/><path d="M8.2 8.5 20 17"/><path d="M8.2 15.5 20 7"/>'),
    guideIcon('<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 15 20 9"/>'),
  ];
  const BASE_ICON_SVGS = {
    waterbomb: guideIcon('<path d="M12 5 3 18h18Z"/><path d="M12 5v13" stroke-dasharray="2.8 2.4"/>'),
    preliminary: guideIcon('<path d="m12 3 8 9-8 9-8-9Z"/><path d="M12 3v18" stroke-dasharray="2.8 2.4"/>'),
    birdBase: guideIcon('<path d="m12 2 5 14-5 6-5-6Z"/><path d="M12 2v20" stroke-dasharray="2.8 2.4"/>'),
    accordion: guideIcon('<path d="M3 17 7 7l4 10 4-10 4 10 2-5"/>'),
  };

  function getCurrentMaxStackLayers() {
    const faces = state.compiledPlanar?.finalState?.faces;
    if (!Array.isArray(faces) || faces.length === 0) return 1;
    const layers = new Set();
    for (const f of faces) layers.add(Math.round(f.layer || 0));
    return Math.max(1, layers.size);
  }

  let lastToolGuideSig = '';
  function syncToolGuideCard() {
    const card = $('tool-guide-card');
    if (!card) return;
    const isPlain = state.freeTool === 'valley' || state.freeTool === 'mountain';
    const hide = state.mode !== 'free' || state.freeInteractMode === 'cut' || isPlain;
    if (hide) {
      card.style.display = 'none';
      lastToolGuideSig = '';
      return;
    }
    const guides = UI_STRINGS[state.lang]?.toolGuide || {};
    const g = guides[state.freeTool];
    if (!g) {
      card.style.display = 'none';
      lastToolGuideSig = '';
      return;
    }
    const needsPrep = !!g.needsMulti && getCurrentMaxStackLayers() < 2;
    const sig = `${state.lang}|${state.freeTool}|${needsPrep ? 1 : 0}`;
    card.style.display = 'flex';
    if (sig === lastToolGuideSig) return;
    lastToolGuideSig = sig;
    card.innerHTML = `
      <div class="tg-head">
        <div class="tg-title">${g.title}</div>
        <div class="tg-use">${g.useCase}</div>
      </div>
      <div class="tg-steps">
        <div class="tg-step"><span class="tg-num">1</span><span>${g.step1}</span></div>
        <div class="tg-step"><span class="tg-num">2</span><span>${g.step2}</span></div>
      </div>
      ${needsPrep ? `<div class="tool-guide-warn">${t('toolNeedsMultiHint')}</div>` : ''}
      <div class="tool-guide-actions">
        ${needsPrep ? `<button id="btn-tool-prep-demo" class="tg-action-btn primary" type="button" data-tool-prep="${state.freeTool}">${t('btnPrepDemo')}</button>` : ''}
        <button id="btn-tool-watch-demo" class="tg-action-btn" type="button" data-tool-demo="${state.freeTool}">${t('btnWatch3dDemo')}</button>
      </div>
    `;
  }

  /** The library plays how it is folded. */
  function watchLesson(id) {
    closeFoldGuideModal();
    closeSheet();
    selectLibraryModel(id, true);
    showToast(t('toastDemoOpened'), 2600);
  }

  function prepareDemoForTool(tool) {
    putPaperDown();
    // A petal fold needs a Square Base, and that only folds from square paper
    const newPaper = tool === 'petal' && compilePlanarStep(createInitialPaper(
      state.freePaper?.width || 2, state.freePaper?.height || 2, state.freePaper?.rotationDeg || 0
    ), { type: 'preliminaryBase' }).blocked ? makePaperSpec(15, 15, 0, 'square') : null;
    const kept = keepWhatLies();
    if (newPaper && !state.freeSteps.length) setWorkAside();
    layAsideForNewSheet();
    state.activeWorkId = null; // (the sample is no new state of the work that was saved)
    if (newPaper) state.freePaper = newPaper;
    const hw = (state.freePaper?.width || 2) * 0.5;
    const hh = (state.freePaper?.height || 2) * 0.5;
    if (tool === 'tuck') {
      // Right side becomes a 2-layer pocket; left side remains a 1-layer tab ready to tuck in.
      state.freeSteps = [{
        type: 'valley',
        p1: [0.35 * hw, -hh],
        p2: [0.35 * hw, hh],
        side: -1,
        angleDeg: 180,
        labelEn: 'Pocket Fold (Sample)',
        labelKo: '주머니 접기 (예시)',
        techniqueEn: 'Valley Fold',
        techniqueKo: '계곡 접기',
      }];
    } else if (tool === 'petal') {
      state.freeSteps = [{
        type: 'preliminaryBase',
        labelEn: 'Square Base (Sample)',
        labelKo: '사각 주머니 (예시)',
        techniqueEn: 'Preliminary Base',
        techniqueKo: '사각 주머니',
      }];
    } else {
      state.freeSteps = [{
        type: 'valley',
        p1: [-hw, hh],
        p2: [hw, -hh],
        side: 1,
        angleDeg: 180,
        labelEn: 'Diagonal Half Fold (Sample)',
        labelKo: '대각선 반 접기 (예시)',
        techniqueEn: 'Valley Fold',
        techniqueKo: '계곡 접기',
      }];
    }
    state.freeRedo = [];
    state.freeInteractMode = 'line';
    state.freeTool = tool;
    state.dismissedPostFoldStepIdx = -1;
    clearInteractiveDraft();
    rebuildCompiledTimeline();
    state.playing = false;
    state.playPos = state.freeSteps.length;
    const bounds = getCurrentPaperBounds();
    state.targetCamera = {
      yaw: 0.25,
      pitch: 0.18,
      distance: idealDistanceForRadius(bounds.radius),
    };
    saveFreeDraft();
    syncUI();
    showToast(kept ? `${t('toastPrepDemo')} · ${t(kept)}` : t('toastPrepDemo'), kept ? 4200 : 2800);
  }

  // Forms that many models begin with: the button that folds it at once, and the lesson that shows how
  const GUIDE_BASES = { waterbomb: 'tech-waterbomb', preliminary: 'tech-preliminary', birdBase: 'tech-petal', accordion: 'model-fan' };

  /** How everything is folded: a list of short titles, each of which opens at a touch. */
  function renderFoldGuideModal() {
    const body = $('fold-guide-body');
    if (!body) return;
    const { fgGestures, fgBases, toolGuide } = UI_STRINGS[state.lang], isOpen = new Set([...body.querySelectorAll('details[open]')].map(d => d.dataset.guide));
    const entry = (id, icon, title, says, does = '') => `
      <details class="fg-item" data-guide="${id}"${isOpen.has(id) ? ' open' : ''}>
        <summary><span class="fg-ico">${icon}</span><span>${title}</span></summary>
        <div class="fg-says">${says.map(line => `<p>${line}</p>`).join('')}${does && `<div class="fg-actions">${does}</div>`}</div>
      </details>`;
    const button = (what, name, isMain) => `<button class="tg-action-btn${isMain ? ' primary' : ''}" type="button" ${what}>${name}</button>`;
    const section = (title, list) => `<div><h3 class="fg-sec-title">${title}</h3><div class="fg-list">${list.join('')}</div></div>`;
    body.innerHTML = section(t('fgSecGestures'), fgGestures.map(({ title, says }, i) => entry(`hand${i}`, GESTURE_ICON_SVGS[i], title, says)))
      + section(t('fgSecBases'), Object.keys(GUIDE_BASES).map(id => entry(id, BASE_ICON_SVGS[id], fgBases[id].title, fgBases[id].says, button(`data-guide-base="${id}"`, t('btnFoldBase'), true) + button(`data-guide-lesson="${GUIDE_BASES[id]}"`, t('btnWatch3dDemo')))))
      + section(t('fgSecTechniques'), Object.keys(TOOL_DEMO_MODEL_MAP).map((tool) => {
        const { title, useCase, step1, step2 } = toolGuide[tool];
        return entry(tool, TOOL_ICON_SVGS[tool], title, [useCase, `① ${step1}`, `② ${step2}`], button(`data-guide-use="${tool}"`, t('btnUseTool'), true) + button(`data-guide-lesson="${TOOL_DEMO_MODEL_MAP[tool]}"`, t('btnWatch3dDemo')));
      }));
  }

  /** One of those forms, folded at once: on a new square sheet if the paper at hand is not a blank one. Undo brings that back. */
  function foldBase(id) {
    closeFoldGuideModal();
    closeSheet();
    if (state.mode !== 'free') switchMode('free');
    if (state.freeSteps.length) takeNewSheet();
    if (Math.abs(state.freePaper.width - state.freePaper.height) > 1e-3) applyPaperSizePreset('square', true);
    applyQuickMacro(id);
  }

  function openFoldGuideModal() {
    closeSheet();
    renderFoldGuideModal();
    if ($('fold-guide-modal')) $('fold-guide-modal').classList.add('open');
    if ($('fold-guide-body')) $('fold-guide-body').scrollTop = 0;
  }

  function closeFoldGuideModal() {
    if ($('fold-guide-modal')) $('fold-guide-modal').classList.remove('open');
  }

  // ---- Active Work Helpers ----
  function getActiveModel() {
    if (state.mode === 'free') {
      return {
        id: 'free-custom',
        category: 'free',
        name: state.freeTitle || t('defaultFreeTitle'),
        enName: state.lang === 'en' ? 'Custom Free Fold' : '자유 창작 스튜디오',
        steps: state.freeSteps,
        paper: state.freePaper,
      };
    }
    return ORIGAMI_CATALOG.find(m => m.id === state.selectedId) || ORIGAMI_CATALOG[0];
  }

  function getLocalizedActiveModel() {
    return localizeModel(getActiveModel(), state.lang);
  }

  /** The paper after these steps, and the points on it that a hand or a line can aim at. */
  function compileSheet(paper, steps) {
    const compiledPlanar = compilePlanarTimeline(paper || { width: 2, height: 2 }, steps);
    const aims = (dense) => (state.mode === 'free' ? aimsOn(compiledPlanar, dense) : []);
    return { compiledPlanar, snapPoints: aims(), lineSnapPoints: aims(true) };
  }

  /** (none where nothing can be folded any more: a model that is blown up or stands open is only played with) */
  function aimsOn(sheet, dense = false) {
    return isBlownUp(sheet) || toyOf(sheet) ? [] : computeSnapPoints(sheet.finalState, dense ? { dense, scaleMode: state.lineScaleMode } : {});
  }

  function rebuildCompiledTimeline() {
    const model = getActiveModel();
    Object.assign(state, typeof model.evaluate === 'function'
      ? { compiledPlanar: null, snapPoints: [], lineSnapPoints: [] }
      : compileSheet(model.paper, model.steps));
    // (a fold that still springs open is seen only as long as it is the last one)
    const spring = state.unpressedSpringback;
    if (spring && spring.step !== state.freeSteps[state.freeSteps.length - 1]) clearUnpressedSpringback();
    if (state.dismissedPostFoldStepIdx >= state.freeSteps.length) {
      state.dismissedPostFoldStepIdx = -1;
    }
  }

  function getPhysicsEvalOpts(extra = {}) {
    return {
      ...(state.paperPhysics ? { physics: true, materialId: state.paperMaterial } : {}),
      bendSheets: bendDetail.sheets,
      ...extra,
    };
  }

  // A soft bend is drawn as a row of narrow strips. Where drawing takes too long it gets fewer of them.
  const bendDetail = { sheets: BEND_FACE_BUDGET, drawn: 0, slow: 0, quick: 0 };
  function tuneBendDetail(ms) {
    const d = bendDetail;
    if (!d.drawn) return;
    d.slow = ms > 17 ? d.slow + (ms > 60 ? 2 : 1) : 0;
    d.quick = ms < 6 ? d.quick + 1 : 0;
    if (d.slow >= 2) Object.assign(d, { slow: 0, sheets: Math.max(40, Math.min(d.sheets, d.drawn) * Math.max(0.4, Math.min(0.8, 17 / ms))) });
    else if (d.quick >= 90) Object.assign(d, { quick: 0, sheets: Math.min(BEND_FACE_BUDGET, d.sheets * 1.3) });
  }

  function syncPressCreaseButton() {
    const btn = $('btn-press-crease');
    if (!btn) return;
    const ctxVisible = $('free-context-bar') && $('free-context-bar').style.display !== 'none';
    const show = Boolean(
      state.mode === 'free'
      && state.paperPhysics
      && state.unpressedSpringback
      && !state.playing
      && !state.dragFoldActive
      && state.freeInteractMode !== 'cut'
      && !ctxVisible
    );
    btn.style.display = show ? '' : 'none';
  }

  function clearUnpressedSpringback() {
    state.unpressedSpringback = null;
    syncPressCreaseButton();
  }

  /** Did the last fold go in under other paper? Then that paper holds it down. */
  function isTuckedIn(step, compiled) {
    if (step.type !== 'valley' && step.type !== 'mountain') return false;
    const faces = compiled.finalState.faces;
    const moved = faces.map(f => isInSheets(compiled.topUnfoldHint?.movingUVs, uvPolyCentroid(f.uvs)));
    return faces.some((_, i) => moved[i] && sheetAndCovers(faces, i, step.type === 'mountain' ? -1 : 1).covers.some(j => !moved[j]));
  }

  let rubToldAt = -1; // after how many steps the hand was last asked to rub the ridge
  const SPRING_MOST = 0.07; // no higher than this the end of a fresh fold springs up: it lies where the hand laid it
  function maybeArmSpringbackForLastStep() {
    if (state.mode !== 'free' || !state.paperPhysics || state.freeSteps.length === 0) return;
    const step = state.freeSteps[state.freeSteps.length - 1];
    const lastCompiled = state.compiledPlanar?.compiledSteps?.[state.compiledPlanar.compiledSteps.length - 1];
    if (!step || !lastCompiled || lastCompiled.blocked || step.isPrecrease) return;
    let deg = 0;
    if (step.type === 'valley' || step.type === 'mountain') {
      deg = Math.abs(step.angleDeg ?? 180);
    } else if (step.type === 'multiFold' && Array.isArray(step.folds) && step.folds.length > 0) {
      deg = Math.abs(step.folds[0].angleDeg ?? 180);
    }
    if (deg < 165 || isTuckedIn(step, state.compiledPlanar)) return;
    const stackDepth = Math.max(1, Math.min(8, state.compiledPlanar?.finalState?.faces?.length || 1));
    const poseAt = (progress) => lastCompiled.evaluate(1, { progress, bend: false }).faces;
    const freely = computeSpringbackDeg(state.paperMaterial, stackDepth, deg), lying = poseAt(1), sprung = poseAt(1 - freely / 180);
    const up = Math.max(...sprung.flatMap(({ pts }, i) => pts.map((p, j) => dist(p, lying[i].pts[j]))));
    const sbDeg = freely * Math.min(1, SPRING_MOST / (up || 1));
    if (sbDeg <= 1.0) return;
    const targetP = Math.max(0.82, 1 - sbDeg / 180);
    if (isToTell('rub') && rubToldAt !== state.freeSteps.length) {
      rubToldAt = state.freeSteps.length;
      noteTip('rub');
    }
    state.unpressedSpringback = {
      step,
      isTold: rubToldAt === state.freeSteps.length, // (that it can be rubbed flat)
      angleDeg: deg,
      stackDepth,
      spring: createSpringState(1.0, 0),
      targetP,
      compiled: lastCompiled,
    };
    updateFreeContextBar();
    syncPressCreaseButton();
    updateFreeBanner();
  }

  /**
   * A stroke from the very corner along a fresh ridge may mean the ridge (rub it) or the corner (fold the sheet in half
   * once more). The hand shows which one it is used to: who has rubbed a fold flat does so again with the next one, until
   * the same corner is taken along the same ridge right afterwards.
   */
  function learnRub(isRub) {
    if (!!tips.rubs === isRub) return;
    tips.rubs = Number(isRub);
    saveTips(tips);
  }
  const alongRidge = new WeakSet(); // the folds made by a stroke along a fresh ridge
  let ridgeBeside = null; // that ridge, while the paper is in the hand
  let rubbedFrom = null; // the corner in which the stroke began that has pressed the last fold: { pt, segs }

  let pressedFold = null; // the last fold, once its crease is pressed
  function pressUnpressedCrease() {
    const sp = state.unpressedSpringback;
    if (!sp) return;
    state.unpressedSpringback = null;
    noteTip('rub', true);
    rubToldAt = -1;
    pressedFold = state.freeSteps[state.freeSteps.length - 1];
    updateFreeContextBar();
    syncPressCreaseButton();
    updateFreeBanner();
    try {
      const endFrame = sp.compiled.evaluate(1, { progress: 1, bend: false });
      if (Array.isArray(endFrame?.guides) && endFrame.guides.length > 0) {
        const segs = [];
        for (const g of endFrame.guides) {
          if (!g?.p1 || !g?.p2) continue;
          const cl = ridgeOnPaper(g, endFrame.faces) || clipCreaseToPaper(g, endFrame.faces) || g;
          segs.push({ p1: cl.p1, p2: cl.p2 });
        }
        if (segs.length > 0) {
          state.creaseFlash = { segments: segs, start: performance.now(), dur: 460 };
        }
      }
    } catch { /* ignore */ }
    paperAudio.crease(1.0);
    triggerHaptic([8, 24, 14]);
    startSettle({
      compiled: sp.compiled,
      from: sp.spring ? sp.spring.x : sp.targetP,
      to: 1,
      kind: 'press',
      dur: 0.16,
      onDone: () => {
        showToast(t('pressCreaseToast'), 1800);
      },
    });
  }

  /** The paper there. (`asMade`: … as the step itself opens it, not as somebody plays with it just now.) */
  function evaluateAtPos(pos, { asMade = false, ...opts } = {}) {
    const model = getActiveModel();
    const total = model.steps.length;
    if (total === 0) {
      const init = createInitialPaper(state.freePaper.width, state.freePaper.height, state.freePaper.rotationDeg);
      return { faces: init.faces, creases: [], guides: [], stepIdx: -1, t: 0 };
    }
    const clamped = Math.max(0, Math.min(total, pos));
    let stepIdx = Math.floor(clamped);
    let t = clamped - stepIdx;
    if (stepIdx >= total) {
      stepIdx = total - 1;
      t = 1.0;
    }
    const frame = typeof model.evaluate === 'function'
      ? model.evaluate(stepIdx, t)
      : (t === 1 && !asMade && toyFrame()) || state.compiledPlanar.evaluate(stepIdx, t, getPhysicsEvalOpts(opts));
    return { ...frame, stepIdx, t };
  }

  /**
   * A step that is gone on to, gone back over or undone is seen to happen: `showAt(p)` is the paper on its way
   * `from` p `to` p, `dur` seconds a step. Only a picture of it, the work itself is there already.
   */
  const passing = { showAt: null };
  function letPass(showAt, from, to, dur) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const { mode, selectedId, compiledPlanar, unpressedSpringback: spring } = state;
    if (spring) glide.kind = 'back'; // (a springy fold stands up a little yet)
    Object.assign(passing, { showAt, from, to, since: performance.now(), dur: dur * Math.abs(to - from) * 1000, of: { mode, selectedId, compiledPlanar } });
  }

  /** The last fold lies otherwise now: the paper glides there, or is folded once more if it went over another way. */
  function showOtherWay(isAnew) {
    const n = state.playPos, now = performance.now();
    if (now - glide.asked > 200) glide.kind = 'back'; // (while a slider is drawn the paper keeps up with it)
    glide.asked = now;
    if (isAnew && n > 0) letPass(evaluateAtPos, n - 0.75, n, 0.8);
  }

  function passingFrame() {
    const { showAt, from, to, since, dur, of } = passing;
    if (!showAt) return null;
    const k = (performance.now() - since) / dur, isSame = Object.keys(of).every(key => of[key] === state[key]);
    if (k < 1 && isSame && !state.playing && !state.settle && !activePointers.size) return showAt(from + (to - from) * k);
    passing.showAt = null;
    return null;
  }

  // ---- Adaptive 3D Paper Bounds & Auto-Framing ----
  /** Middle and reach of the paper; `turned` is how far it lies turned before the viewer. (What the scissors took off does not count on its way out.) */
  function computePaperBounds(faces, turned = 0) {
    if (!faces || !faces.length) return { center: v3(0, 0, 0), radius: 1.414 };
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < faces.length; i++) {
      const { pts, scrap } = faces[i];
      if (scrap !== undefined) continue;
      for (let k = 0; k < pts.length; k++) {
        const p = turnFlat(pts[k], turned);
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
    }
    if (!Number.isFinite(minX)) return { center: v3(0, 0, 0), radius: 1.414 };
    const center = turnFlat(v3((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5), -turned);
    const radius = Math.max(0.24, 0.5 * Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
    return { center, radius };
  }

  /** On a phone lying on its side the bars stand beside the paper: come closer, as far as they leave it room. */
  const roomLean = () => {
    const wide = canvas.width / canvas.height;
    return isMobileViewport() && wide > 1.3 ? Math.max(0.78, Math.min(1, 1.25 - 0.235 * wide)) : 1;
  };

  function idealDistanceForRadius(radius) {
    const factor = (isMobileViewport() ? 3.08 : 3.16) * roomLean();
    if (state.mode === 'free' && isHandMode()) {
      // On the desk the model looks smaller as it is folded, like a real one; the eye leans in only partly
      const sheet = Math.hypot(state.freePaper?.width || 2, state.freePaper?.height || 2) * 0.5;
      radius = sheet * Math.pow(Math.max(0.05, radius / sheet), 0.72);
    }
    return Math.max(1.25, Math.min(6.4, radius * factor));
  }

  /** How far the paper reaches from its middle during each step of the open library work, and at its end. */
  let librarySizes = { key: null, sheet: 1.414, steps: [] };
  function getLibrarySizes() {
    const model = getActiveModel();
    const key = state.compiledPlanar || model;
    if (librarySizes.key === key) return librarySizes;
    const reach = (pos) => {
      const { faces } = evaluateAtPos(pos), c = computePaperBounds(faces).center;
      return Math.max(0.24, ...faces.flatMap(f => f.pts.map(q => Math.hypot(q.x - c.x, q.y - c.y, (q.z || 0) - c.z))));
    };
    const steps = model.steps.map((_, i) => Math.max(reach(i), reach(i + 0.5), reach(i + 0.9999)));
    steps.push(reach(model.steps.length));
    librarySizes = { key, sheet: reach(0), steps };
    return librarySizes;
  }

  /** Viewing distance for a moment of a library work: the eye leans in as the model gets smaller. */
  function libraryDistanceAt(pos) {
    const { sheet, steps } = getLibrarySizes();
    const size = steps[Math.max(0, Math.min(steps.length - 1, Math.floor(pos + 1e-6)))];
    // Seen from an angle, a model swings out further than a sheet on the desk: lean in only half as far
    return Math.max(1.6, Math.min(6.4, 3.45 * (1 + roomLean()) / 2 * sheet * Math.pow(size / sheet, 0.72)));
  }

  /**
   * Following along, the eye rests where the step can be seen from its beginning to its end (a sheet may
   * turn over to one side), a finger finds room around the corner it carries, and no card or bar lies over them.
   */
  let practiceEye = { key: '' };

  // How the eye keeps its place while the paper gets another shape: so much larger or smaller than it might be; and so far
  // aside, as a part of the paper's own half width or height (a sheet folded in half is looked at anew, but the first of two
  // doors, or the first third of a letter, waits for the second one). But what a finger is to take hold of must not be tiny:
  // paper that looks smaller than so many pixels is brought nearer at once.
  const EYE_KEEPS = { size: 1.42, aside: 0.62, least: 200, small: 1.12 };

  /** So much nearer than now may the eye go, and still stays: paper seen in the box `[x0, x1, y0, y1]` is large enough for the hand, or it is not. */
  const mayGrow = ([x0, x1, y0, y1]) => (withFinger() && Math.max(x1 - x0, y1 - y0) < EYE_KEEPS.least ? EYE_KEEPS.small : EYE_KEEPS.size);

  /** Does paper that is seen in the box `[x0, x1, y0, y1]` lie far aside of the places where its middle might be (looked at anew, or as it was)? */
  function liesAside([x0, x1, y0, y1], ...places) {
    const isFar = (from, to, spots) => Math.min(...spots.map(m => Math.abs((from + to) / 2 - m))) > EYE_KEEPS.aside * Math.max(20, (to - from) / 2);
    return isFar(x0, x1, places.map(q => q.x)) || isFar(y0, y1, places.map(q => q.y));
  }

  function practiceEyeRest() {
    if (state.mode !== 'library' || !state.practice.active || state.lookAt || state.userZoomScale < 0.95) return null;
    const w = canvas.clientWidth, h = canvas.clientHeight, { yaw, pitch, spin } = { ...state.camera, ...state.targetCamera };
    const { room, bars } = stageShift, wide = { left: -Infinity, right: Infinity }, high = { top: -Infinity, bottom: Infinity };
    const walls = [
      { side: 'left', edge: 0, ...high }, { side: 'right', edge: w, ...high },
      { side: 'top', edge: room?.top ?? 0, ...wide }, { side: 'bottom', edge: room?.bottom ?? h, ...wide },
      ...(room ? bars.filter(b => b.side === 'left' || b.side === 'right') : bars),
    ];
    const key = [state.selectedId, state.practice.stepIdx, w, h, stageShift.to, yaw.toFixed(3), pitch.toFixed(3), (spin || 0).toFixed(3), ...walls.flatMap(b => [b.left, b.right, b.top, b.bottom, b.edge].map(Math.round))].join();
    if (practiceEye.key === key) return practiceEye;
    const frames = getPracticeFrames(), hint = state.practice.cornerHint, finger = withFinger() ? 28 : 16;
    const spots = [frames[0], frames[frames.length - 1]].flatMap(faces => faces.flatMap(f => f.pts.map(p => ({ p, m: 8 }))));
    if (hint) spots.push({ p: hint.fromPt, m: finger }, { p: hint.toPt, m: finger }, ...(hint.path || []).map(p => ({ p, m: 8 })));
    const focal = focalPixels(w, h), lift = isMobileViewport() ? 0 : 0.03; // (as eyePose() looks at the desk)
    const look = (at, distance) => {
      const cam = buildCamera(yaw, pitch, distance, sub(at, turnFlat(v3(0, lift * distance, 0), -(spin || 0))), -stageShift.to / focal, spin || 0);
      const past = { left: -Infinity, right: -Infinity, top: -Infinity, bottom: -Infinity }; // so far beyond each side (below 0: so much is free)
      for (const { p, m } of spots) {
        const q = projectPoint(worldToCamera(p, cam), w, h);
        for (const b of walls) {
          const isLevel = b.side === 'top' || b.side === 'bottom', out = b.side === 'top' || b.side === 'left' ? -1 : 1;
          if (isLevel ? q.x < b.left - m || q.x > b.right + m : q.y < b.top - m || q.y > b.bottom + m) continue;
          past[b.side] = Math.max(past[b.side], m + ((isLevel ? q.y : q.x) - b.edge) * out);
        }
      }
      return { cam, past, isOut: Math.max(past.left, past.right, past.top, past.bottom) >= 0.5 };
    };
    let distance = libraryDistanceAt(state.practice.stepIdx), at = computePaperBounds(frames[0]).center;
    const asideOf = (eye) => {
      const { cam } = look(eye.at, eye.distance), seen = frames[0].flatMap(f => f.pts.map(p => projectPoint(worldToCamera(p, cam), w, h))), xs = seen.map(q => q.x), ys = seen.map(q => q.y);
      return [[Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], projectPoint(worldToCamera(eye.at, cam), w, h)];
    };
    // (from step to step the paper stays where it lies, see studioEyeRest())
    const way = [state.selectedId, w, h, stageShift.to, yaw.toFixed(3), pitch.toFixed(3), (spin || 0).toFixed(3)].join(), was = practiceEye;
    if (was.way === way && was.distance < distance * mayGrow(asideOf(was)[0]) && was.distance > distance / EYE_KEEPS.size && !look(was.at, was.distance).isOut
      && !liesAside(...asideOf(was))) return (practiceEye = { ...was, key });
    for (let i = 0; i < 12; i++) {
      const { cam, past, isOut } = look(at, distance);
      if (!isOut) break;
      const lacks = Math.max((past.left + past.right) / w, (past.top + past.bottom) / h), px = distance / focal;
      if (lacks > 0.001) distance = Math.min(8.4, distance * (1 + 1.3 * lacks));
      const shift = (lo, hi) => (lo + hi > 0 ? (lo - hi) / 2 : Math.max(0, lo) - Math.max(0, hi));
      at = add(at, add(scale(cam.right, -shift(past.left, past.right) * px), scale(cam.up, shift(past.top, past.bottom) * px)));
    }
    return (practiceEye = { key, way, at, distance });
  }

  /**
   * A sheet that stands up comes nearer to the eye and looks larger than one lying on the desk. If it would
   * reach down behind the bars, where no hand can take hold of it, the eye rests a little lower or further off.
   *
   * And paper on a desk stays where it lies while its corners are folded over: the next one is where the hand saw it.
   * So the eye keeps the place it had, too, as long as all of the paper is in reach from there, looks nearly as large
   * as it might and does not lie far to one side.
   */
  let studioEye = { key: '' };
  function studioEyeRest(bounds) {
    // (a step that is just being done is looked at from where its end will be seen)
    const isDone = state.playing && state.playPos > state.freeSteps.length - 1, pos = isDone ? state.freeSteps.length : state.playPos;
    if (state.mode !== 'free' || (state.playing && !isDone) || state.autoOrbit || !showsWholePaper()) return void (state.eyeKept = null);
    // (m: a fingertip that misses a corner by this much must not land on a button)
    const w = canvas.clientWidth, h = canvas.clientHeight, m = withFinger() ? 20 : 14, { bars, best } = stageShift;
    const { yaw, pitch, spin, zoom } = { ...state.camera, ...state.targetCamera }, sheet = state.compiledPlanar;
    if (isDone) bounds = computePaperBounds(evaluateAtPos(pos).faces, state.spinRest);
    const far = comfortableDistance(bounds), focal = focalPixels(w, h), lift = isMobileViewport() ? 0 : 0.03;
    if (state.targetCamera) state.eyeKept = null; // (it is on its way to another view)
    const key = [pos, w, h, far.toFixed(3), best, !!state.eyeKept, ...[yaw, pitch, spin, zoom].map(a => a.toFixed(3)), ...bars.flatMap(b => [b.left, b.right, b.top, b.edge])].join();
    if (studioEye.key === key && studioEye.sheet === sheet) {
      if (!state.targetCamera) state.eyeKept = studioEye.rest; // (from here on it stays: it has arrived)
      return studioEye.rest;
    }
    const { faces } = evaluateAtPos(pos);
    const look = (at, distance, shift, walls = bars) => {
      const cam = buildCamera(yaw, pitch, distance, sub(at, turnFlat(v3(0, (lift * distance) / zoom, 0), -spin)), -shift / focal, spin, zoom);
      const seen = faces.map(f => f.pts.map(p => projectPoint(worldToCamera(p, cam), w, h)));
      // From where to where the paper reaches (`k`) in the stretch a..b of the other way (`j`): its edges run under a bar, too, not its corners alone
      const reach = (k, j, a, b) => {
        let lo = Infinity, hi = -Infinity;
        for (const pts of seen) {
          pts.forEach((p, i) => {
            const q = pts[(i + 1) % pts.length], d = q[j] - p[j];
            if (Math.max(p[j], q[j]) < a || Math.min(p[j], q[j]) > b) return;
            for (const s of Math.abs(d) < 1e-6 ? [0, 1] : [(a - p[j]) / d, (b - p[j]) / d]) {
              const v = p[k] + (q[k] - p[k]) * Math.max(0, Math.min(1, s));
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
          });
        }
        return [lo, hi];
      };
      const box = [...reach('x', 'y', -Infinity, Infinity), ...reach('y', 'x', -Infinity, Infinity)];
      let low = box[3] + m - h, free = box[2] - m; // so far below the bars at the bottom, so much room at the top
      let left = -Infinity, right = -Infinity; // so far under what stands at the side (or, less than nothing, beside it)
      for (const b of walls) {
        const isAside = b.side === 'left' || b.side === 'right', [from, to] = isAside ? reach('x', 'y', b.top - m, b.bottom + m) : reach('y', 'x', b.left - m, b.right + m);
        if (from > to) continue;
        if (b.side === 'bottom') low = Math.max(low, to + m - b.edge);
        else if (b.side === 'top') free = Math.min(free, from - m - b.edge);
        else if (b.side === 'left') left = Math.max(left, b.edge + m - from);
        else right = Math.max(right, to + m - b.edge);
      }
      // (nothing at one side, but at the other: then that one goes to the edge of the stage)
      if (Math.max(left, right) > -Infinity) [left, right] = [Math.max(left, m - box[0]), Math.max(right, box[1] + m - w)];
      return { cam, low, free, left, right, box };
    };
    const fit = (walls) => {
      let at = center, distance = far;
      for (let i = 0; i < 10; i++) {
        const { cam, low, free, left, right } = look(at, distance, best, walls), tall = low - free, wide = left + right, px = distance / (focal * zoom);
        // (it lies high for the sake of the buttons that come after a fold, but not under what stands above it)
        const rise = tall > 0.5 ? (low + free) / 2 : low >= 0.5 ? low : Math.min(0, free);
        if (Math.abs(rise) < 0.5 && tall <= 0.5 && Math.max(left, right) < 0.5) break;
        if (tall > 0.5) distance = Math.min(far * 2.4, distance * (1 + (1.15 * tall) / h));
        else if (wide > 0.5) distance = Math.min(far * 1.6, distance * (1 + (1.15 * wide) / w));
        at = add(at, scale(cam.up, -rise * px));
        at = add(at, scale(cam.right, (wide > 0.5 ? (right - left) / 2 : Math.max(0, right) - Math.max(0, left)) * px));
      }
      return { at, distance };
    };
    const way = [w, h, ...[yaw, pitch, spin, zoom].map(a => a.toFixed(3))].join(), { center } = bounds;
    // (turned over or round as a whole, the paper does so where it lies)
    const turns = state.freeSteps.slice(0, Math.ceil(pos - 1e-6)).filter(q => q.type === 'flip' || q.type === 'rotate').length;
    let kept = state.eyeKept;
    if (kept && kept.turns !== turns) kept = { ...kept, at: add(kept.at, sub(center, kept.center)) };
    // On a phone lying on its side there may be more room beside a card in a corner than below it
    const isInCorner = (b) => w > h && isMobileViewport() && (b.side === 'top' || b.side === 'bottom') && (b.right < w * 0.42 || b.left > w * 0.58);
    const aside = (b) => (b.right < w * 0.42 ? { ...b, side: 'left', edge: b.right } : { ...b, side: 'right', edge: b.left });
    const middleFrom = (eye) => {
      const { box: [x0, x1, y0, y1] } = look(eye.at, eye.distance, best);
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    };
    const inBars = [fit(bars), ...(bars.some(isInCorner) ? [fit(bars.map(b => (isInCorner(b) ? aside(b) : b)))] : [])]
      .sort((a, b) => a.distance - b.distance)[0];
    if (kept?.way === way) {
      // (while pieces are cut off one after the other it need not come closer each time)
      const size = Math.max(far, inBars.distance), most = state.freeInteractMode === 'cut' ? 2 : mayGrow(look(kept.at, kept.distance, kept.shift).box);
      const isNear = kept.distance < size * most && kept.distance > size / EYE_KEEPS.size;
      // What has come out beyond the stage or under a bar comes back in as the eye moves away a little, on the same spot
      for (let near = isNear ? kept.distance : size, i = 0; i < 4 && (near < size * 1.15 || (isNear && !i)); i++) {
        const { cam, low, free, left, right, box } = look(kept.at, near, kept.shift), { x, y } = projectPoint(worldToCamera(kept.at, cam), w, h), [x0, x1, y0, y1] = box;
        if (liesAside(box, middleFrom(inBars), kept.middle)) break;
        if (Math.max(low, -free, left, right, m - x0, x1 + m - w) < m * 0.3) {
          stageShift.to = kept.shift;
          state.eyeKept = { ...kept, distance: near, turns, center };
          studioEye = { key, sheet, rest: state.eyeKept };
          return state.eyeKept;
        }
        const out = (reach, room) => (room > 20 ? reach / room : 9);
        near *= 1.01 * Math.max(1, out(x - x0, x - Math.max(m, x0 + left)), out(x1 - x, Math.min(w - m, x1 - right) - x), out(y1 - y, y1 - low - y), out(y - y0, y - y0 + free));
      }
    }
    stageShift.to = best;
    // Where the buttons that come after a fold will stand is kept free, too, if the paper need not be much smaller for it
    const wall = { side: 'bottom', left: 0, right: w, top: h - ROOM_FOR_WAYS, bottom: h, edge: h - ROOM_FOR_WAYS };
    const clear = isMobileViewport() && h > w ? fit([...bars, wall]) : null;
    const eye = clear?.distance < Math.max(far, inBars.distance) * 1.1 ? clear : inBars, rest = { ...eye, shift: best, way, turns, center, middle: middleFrom(eye) };
    if (!state.targetCamera) state.eyeKept = rest;
    studioEye = { key, sheet, rest };
    return rest;
  }

  /** Distance that shows the paper on screen well, before the user's own zoom. */
  function comfortableDistance(bounds = getCurrentPaperBounds()) {
    return state.mode === 'free' ? idealDistanceForRadius(bounds.radius) : libraryDistanceAt(state.playPos);
  }

  function getCurrentPaperBounds() {
    // (what is played with is looked at from one place, however wide it is open)
    const { faces } = toyHere()?.reach || evaluateAtPos(state.playPos);
    return computePaperBounds(faces, state.spinRest);
  }

  // ---- Interactive Library Follow-Along Practice Mode ----
  function refreshPracticeGuides() {
    if (!state.practice.active || state.mode !== 'library') {
      state.practice.guides = [];
      state.practice.cornerHint = null;
      return;
    }
    const model = getActiveModel();
    state.practice.guides = extractStepPracticeGuides(model, state.practice.stepIdx, state.compiledPlanar);
    const startFrame = evaluateAtPos(state.practice.stepIdx);
    const hint = extractPracticeCornerHint(startFrame, state.practice.guides);
    // Point at paper that really gets carried in this step, and show the way it really goes
    const frames = getPracticeFrames();
    const carry = pickCarryCorner(frames, hint?.fromPt, (f, faceIdx, i) => practiceSpotPath(frames, f, faceIdx, f.pts[i], f.uvs?.[i]));
    state.practice.cornerHint = carry
      ? {
          fromPt: carry.p,
          toPt: carry.path.samples[carry.path.samples.length - 1].p,
          path: carry.path.samples.map(q => q.p),
        }
      : hint;
    turnToStep();
  }

  /** Before the hands on the desk; but a step of which hardly anything would be seen from there is looked at from the side. */
  function practiceView() {
    const [faces] = getPracticeFrames(), { cornerHint, view: was } = state.practice;
    const { center } = computePaperBounds(faces), own = getActiveModel().defaultCamera || { yaw: 0.52, pitch: 0.38 };
    const views = [
      { yaw: 0, pitch: HAND_HOME_PITCH, key: 'front' }, { yaw: own.yaw, pitch: own.pitch, key: '3d' },
      ...[0.7, -0.7].map(yaw => ({ yaw, pitch: -0.5, key: '3d' })),
    ];
    // (once the model stands there in the round, it is not turned to and fro)
    const stands = faces.some(f => f.pts.some(p => Math.abs((p.z || 0) - (faces[0].pts[0].z || 0)) > 0.25));
    if (stands && was) views.unshift(was);
    const isHidden = (p, view) => {
      const cam = buildCamera(view.yaw, view.pitch, 4.4, center);
      cam.paperItems = faces.map((origFace) => {
        const scrPts = origFace.pts.map(q => projectPoint(worldToCamera(q, cam), 1000, 1000)), xs = scrPts.map(q => q.x), ys = scrPts.map(q => q.y);
        return { origFace, scrPts, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
      });
      return isBehindPaper(p, cam, 1000, 1000);
    };
    return bestPracticeView(cornerHint?.path, views, isHidden);
  }

  /** The paper is laid that way for the step, unless another view was chosen meanwhile. Has it been turned? */
  function turnToStep(isAnyway = false) {
    const { view: was } = state.practice, { yaw, pitch } = { ...state.camera, ...state.targetCamera };
    const isLeft = was && (state.activeCamPreset !== was.key || Math.abs(yaw - was.yaw) > 0.05 || Math.abs(pitch - was.pitch) > 0.05);
    if (isLeft && !isAnyway) return false;
    const view = practiceView();
    state.practice.view = view;
    if (!isLeft && was && view.yaw === was.yaw && view.pitch === was.pitch) return false;
    applyCameraPreset(view.yaw, view.pitch, view.key);
    const rest = practiceEyeRest();
    if (rest) state.targetCamera.distance = rest.distance;
    return true;
  }

  /** The sheet at evenly spaced moments of the current practice step (kept until the step changes). */
  let practiceFrames = { key: '', frames: null };
  function getPracticeFrames() {
    const idx = state.practice.stepIdx;
    const key = `${state.selectedId}:${idx}:${state.paperPhysics ? state.paperMaterial : ''}`;
    if (practiceFrames.key !== key) {
      practiceFrames = { key, frames: sampleHandFrames((k) => evaluateAtPos(idx + k * 0.999).faces) };
    }
    return practiceFrames.frames;
  }

  /** Where one spot of the sheet goes during the step: by sheet position when known, else by its face. */
  function practiceSpotPath(frames, face, faceIdx, p, uv) {
    if (typeof getActiveModel().evaluate === 'function') return trackSpotPath(frames, faceIdx, p);
    return uv ? sampleMaterialPath((k) => frames[Math.round(k * (frames.length - 1))], uv, frames.length - 1) : null;
  }

  /** Whoever puts the device away in the middle of a model finds it as it was left. */
  const along = loadAlong();
  function noteAlong(isDone = false) {
    const { selectedId: id, practice: { active, stepIdx } } = state;
    if (isDone) delete along.at[id];
    else if (stepIdx > 0) along.at[id] = stepIdx;
    along.on = active ? id : '';
    saveAlong(along);
  }

  /** How many steps are folded already where folding along would go on: the paper was put there, or left there last time. */
  function alongFrom() {
    const total = getActiveModel().steps.length, shown = Math.floor(state.playPos + 0.001), left = along.at[state.selectedId] || 0;
    if (state.practice.active || isPracticeDone()) return 0;
    if (!state.playing && shown > 0 && shown < total) return shown;
    return left < total ? left : 0;
  }

  /** Back at a model that was being folded when the page was left. */
  function goOnAlong() {
    const { on, at } = along, model = ORIGAMI_CATALOG.find(m => m.id === on), n = at[on];
    if (!model || !(n < model.steps.length)) return false;
    selectLibraryModel(on, false);
    startPracticeMode(n);
    showToast(t('toastAlongRestored', n + 1), 4000);
    return true;
  }

  function startPracticeMode(from = 0) {
    if (state.mode !== 'library') return;
    const model = getActiveModel();
    if (!model.steps || model.steps.length === 0) return;
    state.playing = false;
    state.playPos = from;
    state.practice.active = true;
    state.practice.stepIdx = from;
    state.practice.animatingTo = null;
    state.practice.returning = false;
    state.practice.pull = null;
    state.practice.strokeStart = null;
    state.practice.strokeEnd = null;
    state.practice.matchedFlashUntil = 0;
    state.practice.view = null;
    state.practice.doneWith = '';
    noteAlong();
    refreshPracticeGuides();
    if (isMobileViewport()) closeSheet();
    syncUI();
  }

  function exitPracticeMode(doSync = true) {
    if (!state.practice.active) return;
    state.practice.active = false;
    noteAlong();
    state.practice.animatingTo = null;
    state.practice.returning = false;
    state.practice.pull = null;
    state.practice.guides = [];
    state.practice.cornerHint = null;
    state.practice.strokeStart = null;
    state.practice.strokeEnd = null;
    leaveDesk();
    if (doSync) syncUI();
  }

  /** The paper in this step goes behind the sheet, as it is looked at. */
  function foldsBehind() {
    const { yaw, pitch, spin } = { ...state.camera, ...state.targetCamera }, { forward } = buildCamera(yaw, pitch, 1, undefined, 0, spin || 0);
    return leadsBehind(state.practice.cornerHint?.path, scale(forward, -1));
  }

  /** The model that was folded along is looked at from all sides again, unless another view was chosen meanwhile. */
  function leaveDesk() {
    if (state.activeCamPreset === 'front' || state.activeCamPreset === '3d') resetCameraView();
  }

  function advancePracticeStep(autoFolded = false) {
    if (!state.practice.active) return;
    const total = getActiveModel().steps.length;
    const targetPos = Math.min(total, state.practice.stepIdx + 1);
    state.practice.animatingTo = targetPos;
    state.practice.returning = false;
    state.practice.strokeStart = null;
    state.practice.strokeEnd = null;
    state.practice.matchedFlashUntil = performance.now() + 420;
    paperAudio.crease(0.8);
    triggerHaptic(12);
    if (!autoFolded) {
      if (targetPos >= total) showToast(t('practiceComplete'), 2800);
      else showToast(t('practiceStepDone', state.practice.stepIdx + 1), 1500);
    }
    syncPracticeHud();
  }

  /**
   * At the foot of the library's stage: what can be done about the step being folded along. On a phone, whose list
   * of models is shut, also the way into that; and once a model is finished, what may come next.
   */
  function syncPracticeHud() {
    const bar = $('practice-hud-bar');
    if (!bar) return;
    const { active, stepIdx } = state.practice, model = getActiveModel(), total = model.steps.length;
    syncModelButtons();
    const isDone = !active && isPracticeDone(), from = alongFrom();
    const isShown = state.mode === 'library' && total > 0 && (active || isDone || isMobileViewport());
    bar.style.display = isShown ? 'flex' : 'none';
    if (!isShown) return;
    const put = (id, isIn, text) => {
      const el = $(id);
      if (!el) return;
      el.style.display = isIn ? '' : 'none';
      if (text && el.textContent !== text) el.textContent = text;
    };
    put('practice-progress-lbl', active, `${t('practiceTitle')} ${Math.min(total, stepIdx + 1)}/${total}`);
    put('btn-practice-start', !active, isDone ? t('btnPracticeAgain') : alongWords(from));
    put('btn-practice-anew', from > 0);
    put('btn-practice-auto', active);
    put('btn-practice-to-free', (active || isDone) && typeof model.evaluate !== 'function');
    put('btn-practice-exit', active);
  }

  function alongWords(from) {
    return from ? t('btnPracticeFrom', from + 1) : t('btnPracticeStart');
  }

  /** Under the words about a model: fold it along, or take it over to the free table. */
  function syncModelButtons() {
    const box = document.querySelector('#library-info-card .info-actions');
    if (!box) return;
    const { active } = state.practice, from = alongFrom(), key = [state.selectedId, state.lang, active, from].join();
    if (box.dataset.shown === key) return;
    box.dataset.shown = key;
    box.innerHTML = `
      <button id="btn-practice-toggle" class="${active ? 'btn-secondary' : 'btn-primary'} full-w">${active ? t('btnPracticeExit') : alongWords(from)}</button>
      ${from ? `<button id="btn-practice-over" class="btn-secondary full-w">${t('btnPracticeAnew')}</button>` : ''}
      ${typeof getActiveModel().evaluate !== 'function' ? `<button id="btn-branch-free" class="btn-secondary full-w">${t('btnBranchFree')}</button>` : ''}
    `;
    $('btn-practice-toggle').addEventListener('click', () => (state.practice.active ? exitPracticeMode(true) : startPracticeMode(alongFrom())));
    $('btn-practice-over')?.addEventListener('click', () => startPracticeMode());
    $('btn-branch-free')?.addEventListener('click', () => branchCurrentToFreeStudio());
  }

  /** The model lies there finished, just as it was folded along. */
  function isPracticeDone() {
    return state.practice.doneWith === state.selectedId && !state.playing && state.playPos >= getActiveModel().steps.length - 0.001;
  }

  function syncPracticeToPlayPos() {
    if (state.mode !== 'library') return;
    if (!state.practice.active) {
      syncPracticeHud();
      return;
    }
    const total = getActiveModel().steps.length;
    state.practice.animatingTo = null;
    state.practice.returning = false;
    state.practice.pull = null;
    state.practice.strokeStart = null;
    state.practice.strokeEnd = null;
    if (state.playPos >= total - 0.001) {
      exitPracticeMode(true);
      return;
    }
    state.practice.stepIdx = Math.max(0, Math.min(total - 1, Math.floor(state.playPos + 0.001)));
    noteAlong();
    refreshPracticeGuides();
    syncPracticeHud();
    updateFreeBanner();
  }

  // ---- Model & Mode Switching ----
  function selectLibraryModel(id, autoPlay = true) {
    putPaperDown();
    exitPracticeMode(false);
    state.mode = 'library';
    state.selectedId = id;
    state.activeCamPreset = '3d';
    resetLook();
    clearInteractiveDraft();
    clearUnpressedSpringback();
    rebuildCompiledTimeline();
    state.playPos = 0;
    state.stepHoldTimer = 0;
    state.playing = autoPlay;
    state.savedLibPlayPos = 0;
    state.savedLibPlaying = autoPlay;
    const model = getActiveModel();
    const bounds = getCurrentPaperBounds();
    if (model.defaultCamera) {
      state.targetCamera = { ...model.defaultCamera, distance: comfortableDistance(bounds) };
    }
    if (isMobileViewport()) closeSheet();
    syncUI();
  }

  function switchMode(newMode) {
    putPaperDown();
    if (state.mode === newMode) return;
    if (state.mode === 'library') {
      state.savedLibPlayPos = state.playPos;
      state.savedLibPlaying = state.playing;
    }
    exitPracticeMode(false);
    state.mode = newMode;
    state.autoOrbit = false;
    resetLook();
    clearInteractiveDraft();
    rebuildCompiledTimeline();
    if (newMode === 'free') {
      state.playing = false;
      state.playPos = state.freeSteps.length;
      state.activeCamPreset = 'front';
      if (state.coachMarkActive && !state.coachMarkStart) {
        state.coachMarkStart = performance.now();
      }
      const bounds = getCurrentPaperBounds();
      state.targetCamera = {
        ...getFreeHomeView(),
        distance: idealDistanceForRadius(bounds.radius),
      };
      if (state.restoredStepCount > 0 && !state.restoredToastShown) {
        state.restoredToastShown = true;
        showToast(t('toastRestored', state.restoredStepCount), 2600);
      }
    } else {
      state.activeCamPreset = '3d';
      const m = getActiveModel();
      const maxSteps = m.steps.length;
      state.playPos = state.savedLibPlayPos !== null ? Math.max(0, Math.min(maxSteps, state.savedLibPlayPos)) : 0;
      state.playing = state.savedLibPlaying;
      state.stepHoldTimer = 0;
      const bounds = getCurrentPaperBounds();
      if (m.defaultCamera) state.targetCamera = { ...m.defaultCamera, distance: comfortableDistance(bounds) };
    }
    if (isMobileViewport()) closeSheet();
    syncUI();
  }

  function branchCurrentToFreeStudio(upToStep = null) {
    const model = getActiveModel();
    if (typeof model.evaluate === 'function') return;
    const stepLimit = Number.isInteger(upToStep) && upToStep >= 0
      ? Math.min(model.steps.length, upToStep)
      : model.steps.length;
    exitPracticeMode(false);
    putPaperDown();
    const loc = localizeModel(model, state.lang);
    const enLoc = localizeModel(model, 'en');
    const koLoc = localizeModel(model, 'ko');
    const mp = model.paper || { width: 2, height: 2, rotationDeg: 0 };
    const isSq = Math.abs((mp.width || 2) - (mp.height || 2)) < 1e-3;
    const rot = mp.rotationDeg || 0;
    const kept = keepWhatLies();
    if (state.freeSteps.length > 0) setWorkAside();
    state.freeTitle = t('myOwnTitle', loc.displayName);
    state.freePaper = {
      presetId: mp.presetId || (isSq ? (rot === 45 ? 'diamond' : 'square') : 'custom'),
      width: mp.width || 2,
      height: mp.height || 2,
      rotationDeg: rot,
      cmW: mp.cmW || Number(((mp.width || 2) * 7.5).toFixed(1)),
      cmH: mp.cmH || Number(((mp.height || 2) * 7.5).toFixed(1)),
    };
    state.freeSteps = model.steps.slice(0, stepLimit).map((s, idx) => ({
      ...JSON.parse(JSON.stringify(s)),
      labelEn: enLoc.displaySteps[idx]?.displayLabel || s.label,
      labelKo: koLoc.displaySteps[idx]?.displayLabel || s.label,
      techniqueEn: enLoc.displaySteps[idx]?.displayTech || s.technique,
      techniqueKo: koLoc.displaySteps[idx]?.displayTech || s.technique,
      descEn: enLoc.displaySteps[idx]?.displayDesc || s.desc || '',
      descKo: koLoc.displaySteps[idx]?.displayDesc || s.desc || '',
    }));
    state.freeRedo = [];
    state.activeWorkId = null;
    state.mode = 'free';
    state.autoOrbit = false;
    resetLook();
    clearInteractiveDraft();
    rebuildCompiledTimeline();
    state.playing = false;
    state.playPos = state.freeSteps.length;
    const bounds = getCurrentPaperBounds();
    state.activeCamPreset = 'front';
    state.targetCamera = {
      ...getFreeHomeView(),
      distance: idealDistanceForRadius(bounds.radius),
    };
    saveFreeDraft();
    if (isMobileViewport()) closeSheet();
    syncUI();
    showToast(t(kept || 'toastContinuedInFree'), kept ? 3600 : 2400);
  }

  let angleHoldTimer = null;
  function clearAngleHoldTimer() {
    if (angleHoldTimer) {
      clearTimeout(angleHoldTimer);
      angleHoldTimer = null;
    }
  }

  let ghostFoldCache = { key: '', faces: null };
  let lineHoverAt = null; // where the pointer hovers beside a drawn line: { x, y, w, h, pill }
  let pendingActionPill = null;
  let creaseRefoldPending = null;
  let creaseRubPending = null;
  let handPending = null; // finger is down on an edge / ridge but has not committed to a motion yet
  let fanWait = null; // the pointer rests on stacked paper: its handles spread out in a moment
  let fanHintDue = false, pileHintShown = false, fanHintShown = false, slideHintShown = false, wayHintShown = false, flickHintShown = false;
  const stepVeils = new WeakMap();
  let handTurn = null; // the sheet is being turned in the hands (`looks`: only to look at it from all sides)
  let looking = null, gliding = null; // where the eye is while a hand looks around, and what is left of its push: see lookAround()
  let toldLook = false; // the hint speaks of looking around
  let handTrail = []; // where the hand has been since it came down a moment ago
  let deskBlend = 0; // 0..1 cross-fade between the open studio floor and the folding desk

  function clearInteractiveDraft() {
    clearAngleHoldTimer();
    handPending = null;
    if (state.mouth?.held) state.mouth = state.mouth.left;
    if (state.pleat?.held) state.pleat = state.pleat.left;
    if (state.dragReopened) takeBackReopened();
    state.dragSoft = null;
    state.dragSlid = null;
    state.dragHome = null;
    state.dragSlideOver = false;
    state.dragHeldSpot = null;
    state.dragKeep = null;
    state.dragPlies = null;
    state.dragPicked = null;
    state.dragOffset = null;
    state.dragFrame = null;
    edgeSlide.cam = null;
    state.sheetFan = null;
    fanWait = null;
    handTurn = null;
    state.hoverEdge = null;
    state.turnHint = null;
    state.dragByEdge = false;
    state.dragInside = false;
    state.dragPressPt = null;
    state.dragTaken = null;
    state.dragFinger = null;
    state.dragKeepsSpot = null;
    state.dragInHand = null;
    state.dragOutwards = false;
    state.dragAlignTargets = null;
    state.dragPoints = null;
    state.dragHeldEdge = null;
    state.dragPages = null;
    state.dragTable = null;
    state.dragTurn = null;
    state.dragAhead = [];
    state.dragAlignLine = null;
    state.dragGrabPairs = null;
    state.dragWayBack = null;
    state.dragLanding = null;
    state.dragLeft = new Map();
    state.dragTold = false;
    state.dragTried = new Map();
    state.dragStill = state.dragBack = state.dragBackOff = null;
    state.dragHinge = null;
    state.dragHingeActive = false;
    state.dragHingeHeld = false;
    state.creaseRub = null;
    pendingActionPill = null;
    creaseRefoldPending = null;
    creaseRubPending = null;
    ghostFoldCache.key = '';
    ghostFoldCache.faces = null;
    state.unfoldHold = null;
    state.stackHold = null;
    state.pickP1 = null;
    state.pickP2 = null;
    state.pickSurfaceNormal = null;
    state.pleatFirstLine = null;
    state.hoverCorner = null;
    state.hoveredFlatCrease = null;
    state.previewSkillOverride = null;
    state.pull3DHovered = false;
    state.pull3DActive = false;
    state.pull3DCompiled = null;
    state.pull3DStep = null;
    state.pull3DGrab = null;
    state.pull3DProgress = 0;
    state.hoverSide = 0;
    state.lineDrawing = false;
    state.lineAngleDeg = null;
    state.lineSnapKey = '';
    state.lineSnapLabel = '';
    state.activeLineEdge = null;
    state.activeBisector = null;
    state.angleScrubActive = false;
    state.angleScrubDeg = 90;
    state.angleScrubSide = 0;
    state.angleScrubCompiled = null;
    state.angleScrubPointer = null;
    state.angleScrubHoldInfo = null;
    state.dragFoldActive = false;
    state.dragScopeMode = 'single';
    state.dragPile = false;
    state.dragStart = null;
    state.dragCurrent = null;
    state.dragSnapLabel = '';
    state.dragCrease = null;
    state.dragMirrorCrease = null;
    state.dragLiveStep = null;
    state.dragLiveCompiled = null;
    state.dragLiveT = 0;
    state.dragIsUnfold = false;
    state.dragUnfoldGhost = null;
    state.dragCancelZone = false;
    state.dragShiftFlip = false;
    state.dragAltFree = false;
    state.dragPickedLayer = null;
    state.dragAutoFlap = false;
    state.dragPickedFaceUV = null;
    state.dragPickedFaceCentroid = null;
    state.dragStackedCorner = false;
    state.dragOnePiece = false;
    state.dragLayerToggle = false;
    state.lastSnapId = '';
    state.dragProgress = 0;
    state.dragPointer = null;
    state.dragSnapped = false;
    state.dragUnfoldArc = null;
    state.dragLiveKey = '';
    state.dragAngleSnap = 0;
    state.dragBlocked = '';
    state.dragMotion = '';
    state.dragGrips = null;
    state.dragLegs = null;
    state.dragSheets = null;
    state.dragPlaced = null;
    state.dragLimited = '';
    state.cut = null;
  }

  function hasActiveInteractiveDraft() {
    return !!(
      state.pickP1 ||
      state.pickP2 ||
      state.pleatFirstLine ||
      state.lineDrawing ||
      state.creaseRub ||
      state.angleScrubActive ||
      state.dragFoldActive ||
      state.pull3DActive ||
      state.cut
    );
  }

  function pickFrontMostFaceAt(sx, sy) {
    const items = lastCam?.paperItems;
    if (!items || !items.length) return null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.isSpine || !it.origFace) continue;
      if (sx < it.minX - 3 || sx > it.maxX + 3 || sy < it.minY - 3 || sy > it.maxY + 3) continue;
      if (!pointInPoly2D(sx, sy, it.scrPts)) continue;
      return it.origFace;
    }
    return null;
  }

  // ---- Free Fold Actions ----
  /** What the folds are called on their steps. */
  function toolNames(isBack = false, twoLines = false) {
    const ways = ({ lineWayNames, foldWayNames: { slip } }) => ({ ...lineWayNames, slip });
    return {
      en: {
        valley: 'Valley Fold',
        mountain: 'Mountain Fold',
        precrease: isBack ? 'Back Pre-crease' : 'Pre-crease',
        pleat: twoLines ? 'Pleat along two lines' : (isBack ? 'Pleat to the back' : 'Pleat'),
        ...ways(UI_STRINGS.en),
        reangle: 'Flap Turned',
        wall: 'Box Wall',
        page: 'Page Turn',
      },
      ko: {
        valley: '계곡 접기',
        mountain: '산 접기',
        precrease: isBack ? '뒤로 접었다 펴기' : '접었다 펴기',
        pleat: twoLines ? '두 선을 따라 계단 접기' : (isBack ? '뒤로 계단 접기' : '계단 접기'),
        ...ways(UI_STRINGS.ko),
        reangle: '날개 각도 바꾸기',
        wall: '상자 벽 세우기',
        page: '날개 넘기기',
      },
    };
  }

  /** What the way to fold that is chosen in the tools is called. */
  const armedToolName = () => t('lineWayNames')[state.freeTool] || t({ precrease: 'toolPrecreaseName', pleat: 'toolPleatName' }[state.freeTool] || 'toolFoldName');

  /** A step given the name of one kind of fold. */
  function namedFold(step, kind) {
    const { en, ko } = toolNames();
    return { ...step, label: en[kind], labelEn: en[kind], labelKo: ko[kind], technique: en[kind], techniqueEn: en[kind], techniqueKo: ko[kind] };
  }

  /** A flap that goes over along the ridge it hangs on is turned like a page: nothing new is folded there, at no angle either. */
  function namedAsTurn(step, base, moving) {
    if (!step.heldUV || step.way || step.pull || !(step.type === 'valley' || step.type === 'mountain')) return step;
    const isTurn = turnsPage(base, step, moving), named = namedFold(step, isTurn ? 'page' : step.type), { techniqueEn: en, techniqueKo: ko } = named;
    if (isTurn === (step.techniqueEn === toolNames().en.page)) return step;
    const angles = angleWords();
    for (const key of ['label', 'labelEn', 'labelKo']) if (step[key]) named[key] = withoutWords(step[key].replace(step.techniqueEn, en).replace(step.techniqueKo, ko), angles);
    return named;
  }

  const angleWords = () => ['snapAngle45', 'snapAngle22', 'snapAngleTip', 'snapAngle90'].flatMap(k => [UI_STRINGS.en[k], UI_STRINGS.ko[k]]);
  const withoutWords = (label, words) => label.split(' · ').filter(word => !words.includes(word)).join(' · ');

  /** The names of something done on both halves of the paper, or in front and behind, after the `one` in the hand. */
  function namesAsPair(one, isBehind) {
    const [en, ko] = ['en', 'ko'].map((lang) => {
      const more = UI_STRINGS[lang][isBehind ? 'behindSuffix' : 'mirrorSuffix'];
      return (name) => (name.endsWith(isBehind ? ')' : '°)') ? `${name.slice(0, -1)} · ${more})` : `${name} (${more})`);
    });
    return {
      label: en(one.labelEn), labelEn: en(one.labelEn), labelKo: ko(one.labelKo),
      technique: en(one.techniqueEn), techniqueEn: en(one.techniqueEn), techniqueKo: ko(one.techniqueKo),
    };
  }

  /** The name of a fold made on both halves of the paper, or repeated behind. */
  const namedAsPair = (step, one) => ({ ...step, ...namesAsPair(one, step.behind) });

  /** Which message explains why real paper refuses this fold. */
  function blockedToastKey(reason, stepType) {
    return {
      notTriangle: 'toastNotTriangle',
      notSquare: 'toastBlockedNotSquare',
      alreadyFolded: 'toastBlockedAlreadyFolded',
      needsMulti: stepType === 'physicsDeform' ? 'toastNeedsMultiForPull' : 'toastBlockedNeedsMulti',
      needsCreases: 'toastNeedsCreases',
      cross: 'toastBlockedCross',
      tear: stepType === 'pocketOpen' ? 'toastBlockedNotPocket' : 'toastBlockedTear',
      pocketSmall: stepType === 'outsideReverse' ? 'toastBlockedWrap' : 'toastBlockedPocketSmall',
      notSquash: 'toastBlockedNotSquash',
      notPetal: 'toastBlockedNotPetal',
      noPocket: 'toastBlockedNoPocket',
      notPocket: 'toastBlockedNotPocket',
      notFlap: 'toastBlockedNotFlap',
      notBoat: 'toastBlockedNotBoat',
      round: 'toastBlockedRound',
      notPockets: 'toastBlockedNotPockets',
      notPleats: 'toastBlockedNotPleats',
      noRoom: 'toastBlockedNoRoom',
      thick: 'toastBlockedThick',
    }[reason] || 'toastBlockedCollide';
  }

  function addFreeStep(step, startOffsetT = 0, alreadyFolded = false, keepRedo = false) {
    dismissCoachMark();
    if (state.mouth && !state.mouth.held) keepMouth();
    if (state.pleat && !state.pleat.held) keepPleats();
    clearUnpressedSpringback();
    if (!alreadyFolded) finishSettleNow();
    const prevRedo = state.freeRedo, last = state.freeSteps[state.freeSteps.length - 1], stays = !!last?.aside && !keepRedo;
    if (stays) delete last.aside; // (turned over only to look, but folded there now)
    state.freeSteps.push(step);
    // A brand-new fold invalidates the redo history; redoing keeps the rest of it
    state.freeRedo = keepRedo ? prevRedo : [];
    clearInteractiveDraft();
    rebuildCompiledTimeline();
    const lastCompiled = state.compiledPlanar?.compiledSteps?.[state.compiledPlanar.compiledSteps.length - 1];
    if (lastCompiled?.blocked) {
      // Real paper could not do this (crease through standing paper / paper through paper / non-triangle rabbit ear)
      state.freeSteps.pop();
      if (stays) last.aside = true;
      state.freeRedo = prevRedo;
      rebuildCompiledTimeline();
      showToast(t(blockedToastKey(lastCompiled.blocked, step.type)), 3600);
      triggerHaptic([12, 40, 12]);
      syncUI();
      return false;
    }
    if (lastCompiled && !keepRedo) Object.assign(step, namedAsTurn(step, sheetBefore(state.freeSteps.length - 1), lastCompiled.movingBase));
    if (!keepRedo) noteRest(step, prevRedo);
    // (one who folds by hand sees the other sheets come along: that need not be said each time)
    if (lastCompiled?.physicsNote && !(alreadyFolded && joinedTold)) {
      joinedTold = true;
      showToast(t(lastCompiled.physicsNote === 'tear' ? 'toastPhysTear' : 'toastPhysCollide'), 3200);
    }
    // A fold that was physically dragged & pressed by hand is already in place: no replay
    state.playPos = alreadyFolded
      ? state.freeSteps.length
      : Math.max(0, state.freeSteps.length - 1 + startOffsetT);
    state.playing = !alreadyFolded;
    state.stepHoldTimer = 0;
    state.loopHoldTimer = 0;
    saveFreeDraft();
    syncUI();
    if (alreadyFolded) {
      maybeArmSpringbackForLastStep();
    } else {
      syncPressCreaseButton();
    }
    return true;
  }

  function unfoldLastFreeStep() {
    finishSettleNow();
    foldWhatIsShown();
    if (state.mode !== 'free' || !state.compiledPlanar || state.compiledPlanar.activeFoldCount === 0) return;
    if (isMobileViewport()) closeSheet();
    const activeFolds = state.compiledPlanar.activeFolds || [];
    const topStep = activeFolds.length
      ? activeFolds[activeFolds.length - 1].step
      : state.freeSteps.slice().reverse().find(s => !['unfoldLast', 'unfoldTarget', 'unfoldAll', 'stand', 'precrease', 'flip', 'rotate', 'cut'].includes(s.type) && !s.isPrecrease);
    const enLbl = topStep?.labelEn || topStep?.label || '';
    const koLbl = topStep?.labelKo || topStep?.label || '';
    addFreeStep({
      type: 'unfoldLast',
      label: UI_STRINGS.en.freeStepUnfoldLast(enLbl),
      labelEn: UI_STRINGS.en.freeStepUnfoldLast(enLbl),
      labelKo: UI_STRINGS.ko.freeStepUnfoldLast(koLbl),
      technique: 'Unfold',
      techniqueEn: UI_STRINGS.en.freeStepUnfoldTech,
      techniqueKo: UI_STRINGS.ko.freeStepUnfoldTech,
      descEn: UI_STRINGS.en.freeStepUnfoldLastDesc,
      descKo: UI_STRINGS.ko.freeStepUnfoldLastDesc,
    });
  }

  function unfoldLastByButton() {
    const { length } = state.freeSteps;
    unfoldLastFreeStep();
    if (state.freeSteps.length <= length || !isToTell('unfold')) return;
    noteTip('unfold');
    showToast(t('toastUnfoldKeeps'), 4200);
  }

  function unfoldAllFreeSteps() {
    finishSettleNow();
    foldWhatIsShown();
    if (state.mode !== 'free' || !state.compiledPlanar || state.compiledPlanar.activeFoldCount === 0) return;
    if (isMobileViewport()) closeSheet();
    addFreeStep({
      type: 'unfoldAll',
      label: UI_STRINGS.en.freeStepUnfoldAll,
      labelEn: UI_STRINGS.en.freeStepUnfoldAll,
      labelKo: UI_STRINGS.ko.freeStepUnfoldAll,
      technique: 'Unfold',
      techniqueEn: UI_STRINGS.en.freeStepUnfoldTech,
      techniqueKo: UI_STRINGS.ko.freeStepUnfoldTech,
      descEn: UI_STRINGS.en.freeStepUnfoldAllDesc,
      descKo: UI_STRINGS.ko.freeStepUnfoldAllDesc,
    });
  }

  function unfoldAtScreenPoint(sx, sy, { all = false } = {}) {
    finishSettleNow();
    foldWhatIsShown();
    if (state.mode !== 'free' || !state.compiledPlanar) return false;
    if ((state.compiledPlanar.activeFoldCount || 0) === 0) {
      if (state.freeSteps.length > 0) showToast(t('toastNoFoldToUnfold'), 1400);
      return false;
    }
    if (all) {
      paperAudio.unfold();
      triggerHaptic([10, 26, 10]);
      unfoldAllFreeSteps();
      showToast(t('toastUnfoldedAll'), 1800);
      return true;
    }
    const face = (Number.isFinite(sx) && Number.isFinite(sy)) ? pickFrontMostFaceAt(sx, sy) : null;
    const uvPt = (face && face.uvs && face.uvs.length >= 3) ? uvPolyCentroid(face.uvs) : null;
    const target = findUnfoldTargetForUV(state.compiledPlanar, uvPt);
    if (!target) return false;

    const targetStep = target.step;
    const enLbl = targetStep?.labelEn || targetStep?.label || '';
    const koLbl = targetStep?.labelKo || targetStep?.label || '';
    const stepSpec = target.type === 'unfoldTarget'
      ? {
          type: 'unfoldTarget',
          targetFoldId: target.targetFoldId,
          ...(Number.isInteger(target.targetSubFoldIdx) ? { targetSubFoldIdx: target.targetSubFoldIdx } : {}),
          label: UI_STRINGS.en.freeStepUnfoldLast(enLbl),
          labelEn: UI_STRINGS.en.freeStepUnfoldLast(enLbl),
          labelKo: UI_STRINGS.ko.freeStepUnfoldLast(koLbl),
          technique: 'Unfold',
          techniqueEn: UI_STRINGS.en.freeStepUnfoldTech,
          techniqueKo: UI_STRINGS.ko.freeStepUnfoldTech,
          descEn: UI_STRINGS.en.freeStepUnfoldLastDesc,
          descKo: UI_STRINGS.ko.freeStepUnfoldLastDesc,
        }
      : {
          type: 'unfoldLast',
          label: UI_STRINGS.en.freeStepUnfoldLast(enLbl),
          labelEn: UI_STRINGS.en.freeStepUnfoldLast(enLbl),
          labelKo: UI_STRINGS.ko.freeStepUnfoldLast(koLbl),
          technique: 'Unfold',
          techniqueEn: UI_STRINGS.en.freeStepUnfoldTech,
          techniqueKo: UI_STRINGS.ko.freeStepUnfoldTech,
          descEn: UI_STRINGS.en.freeStepUnfoldLastDesc,
          descKo: UI_STRINGS.ko.freeStepUnfoldLastDesc,
        };

    paperAudio.unfold();
    triggerHaptic([8, 22]);
    const ok = addFreeStep(stepSpec);
    if (ok) {
      const shownLbl = state.lang === 'ko' ? koLbl : enLbl;
      showToast(t('toastUnfoldedStep', shownLbl), 1800);
    }
    return ok;
  }

  function undoFreeStep(e) {
    putPaperDown();
    const back = state.freeResetBackup;
    if (back && undoDepth(state.freeSteps) <= back.depth) {
      if (e?.repeat) return; // a key held down stops at the beginning of this sheet
      const work = snapshotOfWork();
      bringBackWork(back);
      state.freeRedo.push({ work });
      syncUI();
      showToast(t(back.isMend ? 'toastMendBack' : back.isOut ? 'toastStepBack' : back.at === undefined ? 'toastNewSheetRestored' : 'toastLaterBack'), 1800);
      return;
    }
    const { freeSteps: { length: n }, playPos, compiledPlanar, unpressedSpringback: spring } = state;
    if (n === 0) return;
    const gone = state.freeSteps.pop();
    if (!gone.aside) state.freeRedo.push(gone);
    if (gone.was) { // it was only shifted: back to where it lay, and to when it was folded
      const { at = state.freeSteps.length, ...step } = gone.was;
      if (standsAs.has(gone.was)) standsAs.set(step, standsAs.get(gone.was));
      state.freeSteps = stepsWith(state.freeSteps, at, step);
    }
    clearInteractiveDraft();
    clearUnpressedSpringback();
    rebuildCompiledTimeline();
    state.playing = false;
    state.playPos = state.freeSteps.length;
    const made = playPos > n - 0.01 && compiledPlanar?.compiledSteps?.[n - 1];
    if (alongRidge.has(gone)) { // it was the ridge that was to be rubbed: there it is again
      learnRub(true);
      maybeArmSpringbackForLastStep();
    }
    if (gone.was) showOtherWay(gone.was.at === undefined && (gone.was.type !== gone.type || gone.was.way !== gone.way));
    else if (made && !made.blocked && gone.type !== 'precrease' && !gone.isPrecrease) {
      letPass((p) => made.evaluate(p, getPhysicsEvalOpts()), 1, 0, 0.35);
      if (spring) glide.kind = 'back';
    }
    saveFreeDraft();
    syncUI();
  }

  function forkFreeFromStep(keepCount) {
    putPaperDown();
    if (state.mode !== 'free') return;
    const n = Math.max(0, Math.min(state.freeSteps.length, Math.floor(keepCount)));
    if (n >= state.freeSteps.length) return;
    setWorkAside(state.freeSteps.slice(0, n), { at: n });
    // Redoing brings the steps back one by one, undoing all at once
    state.freeRedo = state.freeSteps.splice(n).reverse();
    clearInteractiveDraft();
    clearUnpressedSpringback();
    rebuildCompiledTimeline();
    state.playing = false;
    state.playPos = state.freeSteps.length;
    saveFreeDraft();
    syncUI();
    showToast(t('toastForkedStep', n), 2200);
  }

  /** How many steps the paper on the desk has behind it; a fold still going on counts as made. */
  function shownSteps() {
    const all = state.freeSteps.length, pos = state.playPos;
    return state.playing && pos >= all - 1 ? all : Math.min(all, Math.round(pos));
  }

  let sheetThen = {};
  /** What a hand finds on the desk: the paper as it is shown, also when that is how it was some steps ago. */
  function shownSheet() {
    const n = shownSteps(), { compiledPlanar, snapPoints, lineSnapPoints, freeSteps, playPos, lineScaleMode } = state;
    if (state.mode !== 'free' || n >= freeSteps.length) return { compiledPlanar, snapPoints, lineSnapPoints, freeSteps, playPos };
    if (sheetThen.of !== compiledPlanar || sheetThen.n !== n || sheetThen.scale !== lineScaleMode) {
      const steps = freeSteps.slice(0, n).map(s => ({ ...s }));
      sheetThen = { of: compiledPlanar, n, scale: lineScaleMode, sheet: { ...compileSheet(state.freePaper, steps), freeSteps: steps, playPos: n } };
    }
    return sheetThen.sheet;
  }

  /** Looks at the desk without touching anything. What the banner has to say to it waits until then. */
  let glance = null;
  function onShownSheet(look) {
    if (glance) return look();
    const { compiledPlanar, snapPoints, lineSnapPoints, freeSteps, playPos } = state;
    Object.assign(state, shownSheet());
    glance = { told: false, isPast: state.freeSteps !== freeSteps };
    try {
      return look();
    } finally {
      const { told } = glance;
      glance = null;
      Object.assign(state, { compiledPlanar, snapPoints, lineSnapPoints, freeSteps, playPos });
      if (told) updateFreeBanner();
    }
  }

  /**
   * The hand folds the paper it sees, also when one has gone back some steps to look at it. The folds
   * that came later wait aside: they are back if nothing is folded after all, and by undoing the fold.
   */
  let laterFolds = null;
  function foldWhatIsShown() {
    const { compiledPlanar, snapPoints, lineSnapPoints, freeSteps } = state;
    if (state.playPos >= freeSteps.length) return;
    const sheet = shownSheet();
    if (sheet.freeSteps !== freeSteps) laterFolds ||= { compiledPlanar, snapPoints, lineSnapPoints, freeSteps, playPos: sheet.playPos, freeRedo: [...state.freeRedo] };
    Object.assign(state, sheet, { playing: false, playPos: sheet.freeSteps.length });
    syncPlaybackControls();
  }

  const isPaperInHand = () => activePointers.size > 0 || hasActiveInteractiveDraft() || !!(state.settle || handPending || state.sheetFan || state.dragPicked);

  /** The steps of the whole work, also while the hand is at the paper as it was some steps ago. */
  function wholeSteps() {
    const { freeSteps } = state.dragReopened?.before.sheet || state, of = laterFolds;
    return of && JSON.stringify(freeSteps) === JSON.stringify(of.freeSteps.slice(0, of.playPos)) ? of.freeSteps : freeSteps;
  }

  /** A note belongs to its step wherever that is kept at the moment; the fold itself stays what it is. */
  function noteOnStep(idx, note) {
    for (const steps of new Set([state.freeSteps, laterFolds?.freeSteps, sheetThen.sheet?.freeSteps])) {
      if (!steps?.[idx]) continue;
      if (note) steps[idx].note = note;
      else delete steps[idx].note;
    }
  }

  function settleLaterFolds() {
    if (!laterFolds) return;
    const whole = laterFolds, isSame = wholeSteps() === whole.freeSteps, { freeSteps: had, playPos: n } = whole, now = state.freeSteps;
    laterFolds = null;
    if (isSame) {
      Object.assign(state, whole);
      syncPlaybackControls();
      return;
    }
    // (moved once more: what was dropped or bent the first time may still go as it was)
    const steps = isMendedAt(n, had) ? lastMend.steps : had;
    setWorkAside(now, { steps: had, redo: whole.freeRedo, at: n, isMend: now.length === n });
    if (now.length !== n) {
      keepRest(steps, n);
      showToast(t('toastForkedStep', Math.min(n, now.length)), 2600);
      syncUI();
      return;
    }
    const { steps: made, left } = foldRestAnew(state.freePaper, steps, n, now);
    takeRestAnew(steps, n, made);
    lastMend = { steps, n, made: [...state.freeSteps] };
    updateFreeContextBar();
    showToast(left ? t('toastRestPartly', made.length - n, left) : t('toastRestAnew', made.length - n), 3000);
  }

  // The fold put right last and what became of the ones after it: { steps: the work as it was, n: its number, made: the work as it is }
  let lastMend = null;
  const isMendedAt = (n, steps) => !!lastMend && lastMend.n === n && lastMend.made.length === steps.length && steps.every((s, i) => s === lastMend.made[i]);

  // Folds that went because something was folded before them: { steps: the work they belong to, n: how many of its steps come before
  // them, length: how many steps there were then, from, isInstead: see keepRest, paper, known: see aboutLast }. They can be made
  // again on the paper there is now.
  let restAside = null;

  /**
   * After the first `from` of these `steps` something new was folded, in place of the next one (`isInstead`, or if it is much like
   * it) or in between, or the last of them was put back: the others are laid aside.
   */
  function keepRest(steps, from, isInstead = false) {
    const { length } = state.freeSteps, isNext = length > from && (isInstead || isLikeFold(steps[from], state.freeSteps[from]));
    restAside = steps.length > from + isNext ? { steps, from, isInstead, n: from + isNext, length, paper: JSON.stringify(state.freePaper), known: new WeakMap() } : null;
  }

  /** The folds after the first `n` of these `steps` were made again on top of what lies there: `made`, from its step `at` on. */
  function takeRestAnew(steps, n, made, at = state.freeSteps.length, playing = false) {
    const angles = angleWords(), way = ({ p1, p2 }) => Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
    state.freeSteps = made.map((step, i) => {
      const was = i >= at && steps[i - at + n];
      if (!was || step === was || !step.p1 || !was.p1 || Math.abs(Math.sin(way(step) - way(was))) < 7e-3) return step;
      const named = { ...step }; // (its crease runs at another angle now)
      for (const key of ['label', 'labelEn', 'labelKo']) if (step[key]) named[key] = withoutWords(step[key], angles);
      return named;
    });
    state.freeResetBackup.depth = undoDepth(state.freeSteps);
    clearInteractiveDraft();
    clearUnpressedSpringback();
    rebuildCompiledTimeline();
    Object.assign(state, { playing, playPos: at, stepHoldTimer: 0, loopHoldTimer: 0 });
    saveFreeDraft();
    syncUI();
  }

  /** A fold was changed, or another one made in its place, after later ones had been taken back: those may still be wanted. */
  function noteRest(step, redo) {
    const now = state.freeSteps.slice(0, -1), { at, ...was } = step.was || {}, steps = step.was ? stepsWith(now, at ?? now.length, was) : [...now], from = steps.length;
    for (let i = redo.length - 1; i >= 0 && !redo[i].work; i--) {
      if (steps[steps.length - 1]?.aside) steps.pop();
      if (redo[i].was) steps.splice(redo[i].was.at ?? steps.length - 1, 1);
      steps.push(redo[i]);
    }
    if (steps.length > from) keepRest(steps, from, !step.was);
    else if (!step.was && restAside && now.length < restAside.length) restAside = null; // (this is another paper than the one they were to go on)
  }

  /** Those folds, made again on the paper there is now: { steps, more: how many, left }. Null if there are none, or while it is not known. */
  function laterFoldsAnew() {
    const { steps, n, length, paper, known } = restAside || {}, now = state.freeSteps;
    if (!steps || now.length < length || now.length > Math.max(length, n) || paper !== JSON.stringify(state.freePaper)) return null;
    return aboutLast(known, function* () {
      const found = yield* seekRestAnew(state.freePaper, steps, n, [...now]), more = found.steps.length - now.length;
      return more > 0 ? { ...found, more } : null;
    });
  }

  function foldRestAgain() {
    const found = laterFoldsAnew(), { steps, n } = restAside || {}, at = state.freeSteps.length;
    if (!found) return;
    finishSettleNow();
    setWorkAside(found.steps, { at, isMend: true });
    state.freeRedo = [];
    takeRestAnew(steps, n, found.steps, at, true); // (one sees them being folded)
    if (found.left) showToast(t('toastRestPartly', found.more, found.left), 3000);
    else hideToast();
  }

  /** The buttons and the timeline are about the whole work, so what is in the hand is put down first. */
  function putPaperDown() {
    finishSettleNow();
    if (!laterFolds && !state.dragReopened) return;
    clearInteractiveDraft();
    settleLaterFolds();
  }

  function redoFreeStep() {
    putPaperDown();
    if (state.freeRedo.length === 0) return;
    const step = state.freeRedo.pop();
    if (step.work) {
      bringBackWork(step.work);
      return;
    }
    // A step done in another way takes the place of the one before, if that is still there
    const bare = ({ note, was, at, ...fold }) => JSON.stringify(fold), { freeSteps: had } = state, isAside = !!had[had.length - 1]?.aside;
    const freeSteps = state.freeSteps = isAside ? had.slice(0, -1) : had;
    const at = step.was?.at ?? freeSteps.length - 1, isThere = !!step.was && !!freeSteps[at] && bare(step.was) === bare(freeSteps[at]);
    if (isThere) state.freeSteps = stepsWithout(freeSteps, at);
    if (addFreeStep(step, 0, isThere, true) !== false) return;
    state.freeRedo.push(step);
    state.freeSteps = had;
    rebuildCompiledTimeline();
  }

  const PAPER_SIZE_PRESETS = {
    square:  { id: 'square',  cmW: 15,   cmH: 15,   rotationDeg: 0,  nameKey: 'psSquare' },
    a4:      { id: 'a4',      cmW: 21,   cmH: 29.7, rotationDeg: 0,  nameKey: 'psA4' },
    letter:  { id: 'letter',  cmW: 21.6, cmH: 27.9, rotationDeg: 0,  nameKey: 'psLetter' },
    rect21:  { id: 'rect21',  cmW: 10,   cmH: 20,   rotationDeg: 0,  nameKey: 'psRect21' },
    bill:    { id: 'bill',    cmW: 15.6, cmH: 6.6,  rotationDeg: 0,  nameKey: 'psBill' },
    diamond: { id: 'diamond', cmW: 15,   cmH: 15,   rotationDeg: 45, nameKey: 'psDiamond' },
  };

  function makePaperSpec(cmW, cmH, rotationDeg = 0, presetId = 'custom') {
    const rw = Math.max(1, Math.min(100, Number(cmW) || 15));
    const rh = Math.max(1, Math.min(100, Number(cmH) || 15));
    let effW = rw, effH = rh;
    if (effW / effH > 4.0) effW = effH * 4.0;
    else if (effH / effW > 4.0) effH = effW * 4.0;
    const s = Math.sqrt(4.0 / (effW * effH));
    let width = effW * s;
    let height = effH * s;
    const maxDim = Math.max(width, height);
    if (maxDim > 2.68) {
      const shrink = 2.68 / maxDim;
      width *= shrink;
      height *= shrink;
    }
    return {
      presetId,
      width: Number(width.toFixed(4)),
      height: Number(height.toFixed(4)),
      rotationDeg,
      cmW: Number(rw.toFixed(1)),
      cmH: Number(rh.toFixed(1)),
    };
  }

  function formatRatioLabel(paper) {
    const w = paper?.width || 2;
    const h = paper?.height || 2;
    if (Math.abs(w - h) < 1e-3) return paper?.rotationDeg === 45 ? '1:1 ◇' : '1:1';
    const fmt = (v) => v.toFixed(2).replace(/\.?0+$/, '');
    return w > h ? `${fmt(w / h)}:1` : `1:${fmt(h / w)}`;
  }

  function setFreePaperSize(paperSpec, toastLabel = '') {
    putPaperDown();
    layAsideForNewSheet();
    state.freePaper = state.ownPaper = { ...paperSpec };
    saveOwnPaper(paperSpec);
    state.freeSteps = [];
    state.freeRedo = [];
    state.activeWorkId = null;
    resetLook();
    state.restoredStepCount = 0;
    clearInteractiveDraft();
    clearUnpressedSpringback();
    rebuildCompiledTimeline();
    state.playing = false;
    state.playPos = 0;
    clearFreeDraft();
    const bounds = getCurrentPaperBounds();
    state.targetCamera = {
      yaw: state.camera.yaw,
      pitch: state.camera.pitch,
      distance: idealDistanceForRadius(bounds.radius),
    };
    syncUI();
    if (toastLabel) showToast(t('toastPaperSize', toastLabel), 2000);
    if (isMobileViewport()) closeSheet();
  }

  const presetSpec = ({ cmW, cmH, rotationDeg, id }) => makePaperSpec(cmW, cmH, rotationDeg, id);

  /** "A4 (1:1.41)": the sheet by its name, if it has one, and its shape. */
  function paperInWords(paper) {
    const shape = (p) => Math.max(p.width / p.height, p.height / p.width);
    const known = PAPER_SIZE_PRESETS[paper.presetId] || Object.values(PAPER_SIZE_PRESETS).find(p => Math.abs(shape({ width: p.cmW, height: p.cmH }) - shape(paper)) < 0.006);
    return `${t(known ? known.nameKey : 'psCustom')} (${formatRatioLabel(paper)})`;
  }

  function applyPaperSizePreset(presetId, isQuiet = false) {
    const preset = PAPER_SIZE_PRESETS[presetId];
    if (!preset) return;
    const spec = presetSpec(preset);
    setFreePaperSize(spec, isQuiet ? '' : `${t(preset.nameKey)} (${formatRatioLabel(spec)})`);
  }

  /**
   * Before the first fold a phone shows the sheets there are to take one from, first their shapes and, at
   * a touch, their colors: the drawer has them far down, and lies over the paper.
   */
  const PAPERS_AT_HAND = ['square', 'a4', 'letter', 'rect21', 'bill'];
  let paperAsked = 'shapes'; // what the chooser asks for: 'shapes', 'colors' or 'patterns', one after the other
  function paperChips() {
    const chip = (says, picture, name) => `<button class="ctx-chip has-pic" ${says}><svg class="way-pic" viewBox="0 0 46 36" aria-hidden="true">${picture}</svg><span>${name}</span></button>`;
    const sheet = (width, height, front, pattern = state.paperPattern, more = '') => {
      const at = `x="${23 - width / 2}" y="${18 - height / 2}" width="${width}" height="${height}"${more}`, motif = motifPicture(pattern);
      return `<rect ${at} fill="${front}"/>${motif && `<image ${at} href="${motif}" preserveAspectRatio="xMidYMid slice"/>`}`;
    };
    const next = (what, picture, name) => `<span class="ctx-sep"></span>${chip(`data-ctx-papers="${what}"`, picture, name)}`;
    if (paperAsked === 'shapes') {
      const shapes = PAPERS_AT_HAND.map((id) => {
        const { width, height } = presetSpec(PAPER_SIZE_PRESETS[id]);
        return chip(`data-ctx-paper="${id}"`, sheet(width * 12, height * 12, state.frontColor), t(PAPER_SIZE_PRESETS[id].nameKey));
      });
      const fan = [1, 2, 4].map((k, i) => sheet(15, 21, PAPER_PRESETS[k].front, 'washi', ` transform="rotate(${i * 24 - 24} 23 30)"`)).join('');
      return shapes.join('') + next('colors', fan, t('papersColor'));
    }
    const { width, height, rotationDeg } = state.freePaper, k = Math.min(12, 30 / Math.max(width, height)), w = width * k, h = height * k, names = t(paperAsked === 'colors' ? 'paperNames' : 'paperPatterns');
    const lying = (front, back, pattern) => `<g${rotationDeg ? ` transform="rotate(${rotationDeg} 23 18)"` : ''}>${sheet(w, h, front, pattern)}<path d="M${23 + w / 2} ${18 + h / 2 - 9}v9h-9z" fill="${back}"/></g>`;
    if (paperAsked === 'patterns') {
      return PAPER_PATTERNS.map(({ id }) => chip(`data-ctx-pattern="${id}"`, lying(state.frontColor, state.backColor, id), names[id])).join('') + next('shapes', sheet(24, 24, state.frontColor), t('papersShape'));
    }
    return PAPER_PRESETS.map(({ id, front, back }) => chip(`data-ctx-color="${id}"`, lying(front, back), names[id].replace(/ \(.*/, ''))).join('')
      + next('patterns', sheet(24, 24, state.frontColor, state.paperPattern === 'washi' ? 'asanoha' : state.paperPattern), t('papersPattern'));
  }

  function takePattern(id) {
    state.paperPattern = id;
    saveFreeDraft();
    syncUI();
  }

  function takePaperColors({ front, back }) {
    state.frontColor = front;
    state.backColor = back;
    $('color-front').value = front;
    $('color-back').value = back;
    renderPaperSwatches();
    updateFreeContextBar(); // (the paper shows on its buttons)
    saveFreeDraft();
  }

  function swapPaperOrientation() {
    const cur = state.freePaper;
    if (Math.abs(cur.width - cur.height) < 1e-3) {
      const nextRot = cur.rotationDeg === 45 ? 0 : 45;
      const nextPreset = nextRot === 45 ? 'diamond' : 'square';
      const spec = makePaperSpec(cur.cmW || 15, cur.cmH || 15, nextRot, nextPreset);
      setFreePaperSize(spec, `${t(PAPER_SIZE_PRESETS[nextPreset].nameKey)} (${formatRatioLabel(spec)})`);
      return;
    }
    const spec = makePaperSpec(cur.cmH || cur.height * 7.5, cur.cmW || cur.width * 7.5, cur.rotationDeg || 0, cur.presetId || 'custom');
    setFreePaperSize(spec, formatRatioLabel(spec));
  }

  /** The next sheet is another work, with a name of its own (one that was given before the first fold stays). */
  function layAsideForNewSheet() {
    restAside = null;
    if (!state.freeSteps.length) return;
    setWorkAside();
    state.freeTitle = t('defaultFreeTitle');
  }

  function resetFreeStudio() {
    putPaperDown();
    if (state.freeInteractMode === 'cut') state.freeInteractMode = 'hand'; // (a new sheet is there to be folded first)
    layAsideForNewSheet();
    state.freePaper = { ...(state.ownPaper || makePaperSpec(15, 15, 0, 'square')) };
    state.freeSteps = [];
    state.freeRedo = [];
    state.activeWorkId = null;
    resetLook();
    state.restoredStepCount = 0;
    clearInteractiveDraft();
    clearUnpressedSpringback();
    // It is folded as the very first one was, whatever was switched for the last one (only the mirror axis is seen on the paper)
    if (isHandMode()) Object.assign(state, { freeTool: 'valley', freeFoldDir: 'valley', handFlapAction: 'swing', handTakesPile: false });
    rebuildCompiledTimeline();
    state.playing = false;
    state.playPos = 0;
    clearFreeDraft();
    resetCameraView(); // a new sheet lies straight before the hands
    syncUI();
  }

  function deleteFreeStepAt(idx) {
    putPaperDown();
    if (state.mode !== 'free') return;
    if (idx < 0 || idx >= state.freeSteps.length) return;
    // (`was` is about where a step stood in the whole work, and Undo brings that back)
    const { steps: surviving, dropped } = withoutStep(state.freePaper, state.freeSteps.map(({ was, ...step }) => step), idx);
    setWorkAside(surviving, { isOut: true });
    state.freeSteps = surviving;
    state.freeRedo = [];
    clearInteractiveDraft();
    rebuildCompiledTimeline();
    state.playPos = Math.min(state.playPos, state.freeSteps.length);
    state.playing = false;
    saveFreeDraft();
    syncUI();
    if (dropped) showToast(t('toastStepsGoneToo', dropped), 3600);
    else if (idx < surviving.length) showToast(t('toastStepTaken', idx + 1), 2600);
  }

  /**
   * True when the camera is currently facing the rear (-Z) side of the paper.
   * All Free Studio fold directions, layer scopes, and macros resolve relative
   * to whichever side of the paper the user is currently looking at.
   */
  function isViewingBackSide() {
    if (lastCam) return (lastCam.eye.z - lastCam.target.z) < 0;
    return Math.cos(state.camera.pitch) * Math.cos(state.camera.yaw) < 0;
  }

  function resolveWorldFoldDir(uiDir) {
    if (!isViewingBackSide()) return uiDir;
    return uiDir === 'mountain' ? 'valley' : 'mountain';
  }

  /** The layers chosen for the tools. A hand holds paper instead: what it takes along depends on where it takes hold. */
  function toolLayerScope() {
    return isHandMode() ? 'all' : state.freeLayerScope;
  }

  /** … and the choice as the buttons show it. */
  function shownLayerScope() {
    return isHandMode() ? (state.handTakesPile ? 'all' : 'top') : state.freeLayerScope;
  }

  function resolveWorldLayerScope(uiScope = toolLayerScope()) {
    if (!isViewingBackSide() || uiScope === 'all') return uiScope;
    return uiScope === 'top' ? 'bottom' : 'top';
  }

  const TURN_OVER = { type: 'flip', axis: 'y', label: 'Flip Paper', labelEn: 'Flip Paper', labelKo: '종이 뒤집기', techniqueEn: 'Flip', techniqueKo: '뒤집기' };

  /**
   * The sheet comes to lie on its other side (`isDone`: it lies there). Turned over twice in a row nothing has happened: the
   * step for the first time goes again. While folds that were taken back can still be redone one only has a look (`aside`):
   * to redo them the sheet is turned back first.
   */
  function noteTurnOver(isDone) {
    const { freeSteps: steps, freeRedo: redo, compiledPlanar: { compiledSteps } } = state, n = steps.length, made = compiledSteps[n - 1];
    const isTurn = (step) => step?.type === 'flip' && step.axis === 'y' && !step.note;
    if (!isTurn(steps[n - 1])) {
      const again = isTurn(redo[redo.length - 1]) && redo.pop();
      return void addFreeStep(again || { ...TURN_OVER, ...(redo.length ? { aside: true } : {}) }, 0, isDone, true);
    }
    const last = steps.pop();
    if (redo.length && !last.aside) redo.push(last);
    clearInteractiveDraft();
    clearUnpressedSpringback();
    rebuildCompiledTimeline();
    Object.assign(state, { playing: false, playPos: n - 1 });
    if (!isDone) letPass((p) => made.evaluate(p, getPhysicsEvalOpts()), 1, 0, 0.8);
    saveFreeDraft();
    syncUI();
  }

  /** The button for it. Looking at an earlier step one only wants to see it from behind. */
  function turnSheetOver() {
    if (shownSteps() >= state.freeSteps.length) noteTurnOver(false);
    else comeToRest({ yaw: (Math.round(state.camera.yaw / Math.PI) + 1) * Math.PI, pitch: getFreeHomeView().pitch, flipped: true });
  }

  function applyQuickMacro(macroId) {
    finishSettleNow();
    if (macroId === 'flip') return void turnSheetOver();
    const steps = stepsOfMacro(macroId);
    if (isMobileViewport()) closeSheet();
    for (const step of steps) if (!addFreeStep(step)) break;
  }

  /** The steps that fold a ready shape. `blank`: for its picture, out of such a blank sheet, looked at from the front. */
  function stepsOfMacro(macroId, blank = null) {
    const xSign = !blank && isViewingBackSide() ? -1 : 1;
    const scope = blank ? 'all' : resolveWorldLayerScope(toolLayerScope());
    const uiDir = state.freeFoldDir === 'mountain' ? 'mountain' : 'valley';
    const dir = blank ? uiDir : resolveWorldFoldDir(uiDir);
    const isBack = uiDir === 'mountain';
    const ang = state.freeAngle;
    const paper = blank || state.freePaper;
    const hw = (paper?.width || 2) * 0.5;
    const hh = (paper?.height || 2) * 0.5;
    const rotDeg = ((paper?.rotationDeg || 0) % 360 + 360) % 360;
    const isSquare = Math.abs(hw - hh) < 1e-3;
    const isDiamond = isSquare && Math.abs(rotDeg - 45) < 1;
    const m = Math.min(hw, hh), far = Math.max(hw, hh);
    // On an oblong sheet the tip is made at a short edge: the upper one, or the left one if it lies on its side
    const put = (x, y) => (hw > hh ? [-y, x] : [x, y]);
    const dirWordEn = isBack ? 'Mountain' : 'Valley';
    const dirWordKo = isBack ? '산' : '계곡';
    const dirTagEn = isBack ? ` (${UI_STRINGS.en.backDirSuffix})` : '';
    const dirTagKo = isBack ? ` (${UI_STRINGS.ko.backDirSuffix})` : '';
    const techEn = isBack ? 'Mountain Fold' : 'Valley Fold';
    const techKo = isBack ? '산 접기' : '계곡 접기';

    let diagStep, halfVStep, halfHStep, kiteStep, blintzStep, gridVStep, gridHStep;
    if (isDiamond) {
      const R = hw * Math.SQRT2;
      const hR = R * 0.5;
      const xHit = R * (2 - Math.SQRT2);
      const yHit = R * (Math.SQRT2 - 1);
      diagStep = { type: dir, p1: [-xSign * hR, -hR], p2: [xSign * hR, hR], side: -xSign, angleDeg: ang, layerScope: scope, label: `Diagonal ${dirWordEn} Fold`, labelEn: `Diagonal ${dirWordEn} Fold`, labelKo: `대각선 ${dirWordKo} 접기`, techniqueEn: techEn, techniqueKo: techKo };
      halfVStep = { type: dir, p1: [0, -R], p2: [0, R], side: -xSign, angleDeg: ang, layerScope: scope, label: `Vertical Half Fold${dirTagEn}`, labelEn: `Vertical Half Fold${dirTagEn}`, labelKo: `세로 반 접기${dirTagKo}`, techniqueEn: techEn, techniqueKo: techKo };
      halfHStep = { type: dir, p1: [-R, 0], p2: [R, 0], side: 1, angleDeg: ang, layerScope: scope, label: `Horizontal Half Fold${dirTagEn}`, labelEn: `Horizontal Half Fold${dirTagEn}`, labelKo: `가로 반 접기${dirTagKo}`, techniqueEn: techEn, techniqueKo: techKo };
      gridVStep = { type: 'precrease', foldDir: dir, creaseType: dir, p1: [0, -R], p2: [0, R], side: -xSign, label: `Vertical Center Pre-crease${dirTagEn}`, labelEn: `Vertical Center Pre-crease${dirTagEn}`, labelKo: `세로 중심 예비선${dirTagKo}`, techniqueEn: 'Pre-crease', techniqueKo: '접었다 펴기' };
      gridHStep = { type: 'precrease', foldDir: dir, creaseType: dir, p1: [-R, 0], p2: [R, 0], side: 1, label: `Horizontal Center Pre-crease${dirTagEn}`, labelEn: `Horizontal Center Pre-crease${dirTagEn}`, labelKo: `가로 중심 예비선${dirTagKo}`, techniqueEn: 'Pre-crease', techniqueKo: '접었다 펴기' };
      kiteStep = {
        type: 'multiFold', label: `Kite Fold${dirTagEn}`, labelEn: `Kite Fold${dirTagEn}`, labelKo: `아이스크림 접기${dirTagKo}`, techniqueEn: 'Kite Fold', techniqueKo: '아이스크림 접기',
        folds: [
          { p1: [0, -R], p2: [xHit, yHit], side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
          { p1: [0, -R], p2: [-xHit, yHit], side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
        ],
      };
      blintzStep = {
        type: 'multiFold', label: `Blintz Fold${dirTagEn}`, labelEn: `Blintz Fold (4 Corners)${dirTagEn}`, labelKo: `방석 접기 (4모서리)${dirTagKo}`, techniqueEn: 'Blintz Fold', techniqueKo: '방석 접기',
        folds: [
          { p1: [-hR, hR], p2: [hR, hR], side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
          { p1: [-hR, -hR], p2: [hR, -hR], side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
          { p1: [hR, -hR], p2: [hR, hR], side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
          { p1: [-hR, -hR], p2: [-hR, hR], side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
        ],
      };
    } else {
      diagStep = { type: dir, p1: [-xSign * hw, -hh], p2: [xSign * hw, hh], side: -xSign, angleDeg: ang, layerScope: scope, label: `Diagonal ${dirWordEn} Fold`, labelEn: `Diagonal ${dirWordEn} Fold`, labelKo: `대각선 ${dirWordKo} 접기`, techniqueEn: techEn, techniqueKo: techKo };
      halfVStep = { type: dir, p1: [0, -hh], p2: [0, hh], side: -xSign, angleDeg: ang, layerScope: scope, label: `Vertical Half Fold${dirTagEn}`, labelEn: `Vertical Half Fold${dirTagEn}`, labelKo: `세로 반 접기${dirTagKo}`, techniqueEn: techEn, techniqueKo: techKo };
      halfHStep = { type: dir, p1: [-hw, 0], p2: [hw, 0], side: 1, angleDeg: ang, layerScope: scope, label: `Horizontal Half Fold${dirTagEn}`, labelEn: `Horizontal Half Fold${dirTagEn}`, labelKo: `가로 반 접기${dirTagKo}`, techniqueEn: techEn, techniqueKo: techKo };
      gridVStep = { type: 'precrease', foldDir: dir, creaseType: dir, p1: [0, -hh], p2: [0, hh], side: -xSign, label: `Vertical Center Pre-crease${dirTagEn}`, labelEn: `Vertical Center Pre-crease${dirTagEn}`, labelKo: `세로 중심 예비선${dirTagKo}`, techniqueEn: 'Pre-crease', techniqueKo: '접었다 펴기' };
      gridHStep = { type: 'precrease', foldDir: dir, creaseType: dir, p1: [-hw, 0], p2: [hw, 0], side: 1, label: `Horizontal Center Pre-crease${dirTagEn}`, labelEn: `Horizontal Center Pre-crease${dirTagEn}`, labelKo: `가로 중심 예비선${dirTagKo}`, techniqueEn: 'Pre-crease', techniqueKo: '접었다 펴기' };
      if (isSquare) {
        const k = 2 * hw * (Math.SQRT2 - 1);
        kiteStep = {
          type: 'multiFold', label: `Kite Fold${dirTagEn}`, labelEn: `Kite Fold${dirTagEn}`, labelKo: `아이스크림 접기${dirTagKo}`, techniqueEn: 'Kite Fold', techniqueKo: '아이스크림 접기',
          folds: [
            { p1: [-xSign * hw, -hh], p2: [xSign * hw, -hh + k], side: -xSign, foldType: dir, angleDeg: ang, layerScope: scope },
            { p1: [-xSign * hw, -hh], p2: [-xSign * hw + xSign * k, hh], side: xSign, foldType: dir, angleDeg: ang, layerScope: scope },
          ],
        };
      } else {
        kiteStep = {
          type: 'multiFold', label: `Kite Fold${dirTagEn}`, labelEn: `Kite Fold${dirTagEn}`, labelKo: `아이스크림 접기${dirTagKo}`, techniqueEn: 'Kite Fold', techniqueKo: '아이스크림 접기',
          folds: [
            { p1: put(0, far), p2: put(m, far - m), side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
            { p1: put(-m, far - m), p2: put(0, far), side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
          ],
        };
      }
      blintzStep = {
        type: 'multiFold', label: `Blintz Fold${dirTagEn}`, labelEn: `Blintz Fold (4 Corners)${dirTagEn}`, labelKo: `방석 접기 (4모서리)${dirTagKo}`, techniqueEn: 'Blintz Fold', techniqueKo: '방석 접기',
        folds: [
          { p1: [hw - m, hh], p2: [hw, hh - m], side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
          { p1: [-hw, hh - m], p2: [-hw + m, hh], side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
          { p1: [-hw, -hh + m], p2: [-hw + m, -hh], side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
          { p1: [hw - m, -hh], p2: [hw, -hh + m], side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
        ],
      };
    }

    const macros = {
      diag: diagStep,
      halfV: halfVStep,
      halfH: halfHStep,
      kite: kiteStep,
      blintz: blintzStep,
      pleat: { type: 'pleat', foldDir: dir, p1: [-0.25 * hw * xSign, -hh], p2: [-0.25 * hw * xSign, hh], side: -xSign, offset: state.freePleatOffset * hw, angleDeg: ang, layerScope: scope, label: `Pleat Fold${dirTagEn}`, labelEn: `Pleat Fold${dirTagEn}`, labelKo: `계단 접기${dirTagKo}`, techniqueEn: 'Pleat Fold', techniqueKo: '계단 접기' },
      rot90: { type: 'rotate', angleDeg: 90 * xSign, label: 'Rotate 90°', labelEn: 'Rotate 90°', labelKo: '90° 회전', techniqueEn: 'Rotate', techniqueKo: '회전' },
      rot45: { type: 'rotate', angleDeg: 45 * xSign, label: 'Rotate 45°', labelEn: 'Rotate 45°', labelKo: '45° 회전', techniqueEn: 'Rotate', techniqueKo: '회전' },
    };
    const across = isDiamond ? hw * Math.SQRT2 : hw, up = isDiamond ? across : hh;
    macros.cupboard = {
      type: 'multiFold',
      label: `Cupboard Base${dirTagEn}`,
      labelEn: `Cupboard Base${dirTagEn}`,
      labelKo: `문 접기${dirTagKo}`,
      techniqueEn: 'Cupboard Fold',
      techniqueKo: '문 접기',
      folds: [
        { p1: [-across * 0.5, -up], p2: [-across * 0.5, up], side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
        { p1: [across * 0.5, -up], p2: [across * 0.5, up], side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
      ],
    };
    if (macroId === 'doubleKite') {
      let upperKiteStep;
      if (isDiamond) {
        const R = hw * Math.SQRT2;
        const xHit = R * (2 - Math.SQRT2);
        const yHit = R * (Math.SQRT2 - 1);
        upperKiteStep = {
          type: 'multiFold',
          label: `Diamond Base (Upper)${dirTagEn}`,
          labelEn: `Diamond Base (Upper)${dirTagEn}`,
          labelKo: `마름모 기본형 (윗날개)${dirTagKo}`,
          techniqueEn: 'Diamond Base',
          techniqueKo: '마름모 기본형',
          folds: [
            { p1: [0, R], p2: [xHit, -yHit], side: 1, foldType: dir, angleDeg: ang, layerScope: scope },
            { p1: [0, R], p2: [-xHit, -yHit], side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
          ],
        };
      } else if (isSquare) {
        const k = 2 * hw * (Math.SQRT2 - 1);
        upperKiteStep = {
          type: 'multiFold',
          label: `Diamond Base (Upper)${dirTagEn}`,
          labelEn: `Diamond Base (Upper)${dirTagEn}`,
          labelKo: `마름모 기본형 (윗날개)${dirTagKo}`,
          techniqueEn: 'Diamond Base',
          techniqueKo: '마름모 기본형',
          folds: [
            { p1: [xSign * hw, hh], p2: [xSign * hw - xSign * k, -hh], side: xSign, foldType: dir, angleDeg: ang, layerScope: scope },
            { p1: [xSign * hw, hh], p2: [-xSign * hw, hh - k], side: -xSign, foldType: dir, angleDeg: ang, layerScope: scope },
          ],
        };
      } else {
        upperKiteStep = {
          type: 'multiFold',
          label: `Diamond Base (Upper)${dirTagEn}`,
          labelEn: `Diamond Base (Upper)${dirTagEn}`,
          labelKo: `마름모 기본형 (윗날개)${dirTagKo}`,
          techniqueEn: 'Diamond Base',
          techniqueKo: '마름모 기본형',
          folds: [
            { p1: put(-m, m - far), p2: put(0, -far), side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
            { p1: put(0, -far), p2: put(m, m - far), side: -1, foldType: dir, angleDeg: ang, layerScope: scope },
          ],
        };
      }
      return [kiteStep, upperKiteStep];
    }
    if (macroId === 'accordion') {
      // Eight strips from one side to the other, to and fro
      const back = { valley: 'mountain', mountain: 'valley' }[dir];
      const folds = [1, 2, 3, 4, 5, 6, 7].map((k) => {
        const x = xSign * across * (k / 4 - 1);
        return { type: k % 2 ? dir : back, p1: [x, -up], p2: [x, up], side: xSign, angleDeg: 180, layerScope: 'all' };
      });
      return [{
        type: 'inTurn', pleats: true, foldDir: dir, folds, label: 'Eight Pleats', labelEn: 'Eight Pleats', labelKo: '여덟 칸 병풍 접기', techniqueEn: 'Accordion Fold', techniqueKo: '병풍 접기',
        descEn: 'Eight strips of the same width, folded to the front and to the back by turns.', descKo: '같은 너비의 여덟 칸을 앞뒤로 번갈아 접습니다.',
      }];
    }
    if (macroId === 'grid') {
      return [gridVStep, gridHStep];
    }
    if (macroId === 'starCrease') {
      const diagA = isDiamond
        ? { type: 'precrease', foldDir: dir, creaseType: dir, p1: [-across * 0.5, -across * 0.5], p2: [across * 0.5, across * 0.5], side: -xSign, label: `Diagonal Pre-crease 1${dirTagEn}`, labelEn: `Diagonal Pre-crease 1${dirTagEn}`, labelKo: `대각선 예비선 1${dirTagKo}`, techniqueEn: 'Pre-crease', techniqueKo: '접었다 펴기' }
        : { type: 'precrease', foldDir: dir, creaseType: dir, p1: [-hw, -hh], p2: [hw, hh], side: -xSign, label: `Diagonal Pre-crease 1${dirTagEn}`, labelEn: `Diagonal Pre-crease 1${dirTagEn}`, labelKo: `대각선 예비선 1${dirTagKo}`, techniqueEn: 'Pre-crease', techniqueKo: '접었다 펴기' };
      const diagB = isDiamond
        ? { type: 'precrease', foldDir: dir, creaseType: dir, p1: [-across * 0.5, across * 0.5], p2: [across * 0.5, -across * 0.5], side: 1, label: `Diagonal Pre-crease 2${dirTagEn}`, labelEn: `Diagonal Pre-crease 2${dirTagEn}`, labelKo: `대각선 예비선 2${dirTagKo}`, techniqueEn: 'Pre-crease', techniqueKo: '접었다 펴기' }
        : { type: 'precrease', foldDir: dir, creaseType: dir, p1: [-hw, hh], p2: [hw, -hh], side: 1, label: `Diagonal Pre-crease 2${dirTagEn}`, labelEn: `Diagonal Pre-crease 2${dirTagEn}`, labelKo: `대각선 예비선 2${dirTagKo}`, techniqueEn: 'Pre-crease', techniqueKo: '접었다 펴기' };
      return [gridVStep, gridHStep, diagA, diagB];
    }
    if (macroId === 'helmet') {
      if (isDiamond) {
        const R = hw * Math.SQRT2;
        return [{ type: 'valley', p1: [-R, 0], p2: [R, 0], side: -1, angleDeg: 180, layerScope: 'all', label: 'Half Triangle Base', labelEn: 'Half Triangle Base', labelKo: '삼각 반 접기', techniqueEn: 'Valley Fold', techniqueKo: '계곡 접기' }, {
          type: 'multiFold',
          label: `Helmet Base${dirTagEn}`,
          labelEn: `Helmet Base${dirTagEn}`,
          labelKo: `삼각 두건 기본형${dirTagKo}`,
          techniqueEn: 'Helmet Base',
          techniqueKo: '삼각 두건 기본형',
          folds: [
            { p1: [0, 0], p2: [-R * 0.5, R * 0.5], side: 1, foldType: dir, angleDeg: 180, layerScope: 'all' },
            { p1: [0, 0], p2: [R * 0.5, R * 0.5], side: -1, foldType: dir, angleDeg: 180, layerScope: 'all' },
          ],
        }];
      } else if (!isSquare) {
        // The hat of newspaper: folded in half, and the corners at that fold to the middle
        return [{ type: 'valley', p1: put(-m, 0), p2: put(m, 0), side: 1, angleDeg: 180, layerScope: 'all', label: 'Half Fold', labelEn: 'Half Fold', labelKo: '반 접기', techniqueEn: 'Valley Fold', techniqueKo: '계곡 접기' }, {
          type: 'multiFold',
          label: `Helmet Base${dirTagEn}`,
          labelEn: `Helmet Base${dirTagEn}`,
          labelKo: `삼각 두건 기본형${dirTagKo}`,
          techniqueEn: 'Helmet Base',
          techniqueKo: '삼각 두건 기본형',
          folds: [
            { p1: put(0, 0), p2: put(m, -m), side: 1, foldType: dir, angleDeg: 180, layerScope: 'all' },
            { p1: put(-m, -m), p2: put(0, 0), side: 1, foldType: dir, angleDeg: 180, layerScope: 'all' },
          ],
        }];
      } else {
        return [{ type: 'valley', p1: [-hw, -hh], p2: [hw, hh], side: -1, angleDeg: 180, layerScope: 'all', label: 'Diagonal Triangle Base', labelEn: 'Diagonal Triangle Base', labelKo: '대각선 삼각 접기', techniqueEn: 'Valley Fold', techniqueKo: '계곡 접기' }, {
          type: 'multiFold',
          label: `Helmet Base${dirTagEn}`,
          labelEn: `Helmet Base${dirTagEn}`,
          labelKo: `삼각 두건 기본형${dirTagKo}`,
          techniqueEn: 'Helmet Base',
          techniqueKo: '삼각 두건 기본형',
          folds: [
            { p1: [0, 0], p2: [-hw, 0], side: 1, foldType: dir, angleDeg: 180, layerScope: 'all' },
            { p1: [0, 0], p2: [0, hh], side: -1, foldType: dir, angleDeg: 180, layerScope: 'all' },
          ],
        }];
      }
    }
    if (macroId === 'preliminary') {
      return [{
        type: 'preliminaryBase',
        label: 'Square Base', labelEn: 'Square Base', labelKo: '사각 주머니',
        techniqueEn: 'Preliminary Base', techniqueKo: '사각 주머니',
      }];
    }
    if (macroId === 'waterbomb') {
      return [{
        type: 'waterbombBase',
        label: 'Waterbomb Base', labelEn: 'Waterbomb Base', labelKo: '삼각 주머니',
        techniqueEn: 'Waterbomb Base', techniqueKo: '삼각 주머니',
      }];
    }
    if (macroId === 'birdBase') {
      // (paper that is folded already may be a square pocket)
      const layers = blank ? [0] : (state.compiledPlanar?.finalState?.faces || []).map(f => f.layer), isBlank = layers.length < 2 || Math.max(...layers) - Math.min(...layers) < 0.5;
      const pocket = { type: 'preliminaryBase', label: 'Square Base', labelEn: 'Square Base', labelKo: '사각 주머니', techniqueEn: 'Preliminary Base', techniqueKo: '사각 주머니' };
      const R = m * Math.SQRT1_2, yK = R * (Math.SQRT2 - 1), xK = R * (2 - Math.SQRT2);
      const petal = { type: 'petal', foldDir: 'valley', p1: [-xK, yK], p2: [xK, yK], side: -1, angleDeg: 180, layerScope: 'top', techniqueEn: 'Petal Fold', techniqueKo: '꽃잎 접기' };
      return [
        ...(isBlank ? [pocket] : []),
        { ...petal, label: 'Front Petal Fold', labelEn: 'Front Petal Fold', labelKo: '앞면 꽃잎 접기' }, { ...TURN_OVER },
        { ...petal, label: 'Back Petal Fold', labelEn: 'Back Petal Fold', labelKo: '뒷면 꽃잎 접기' }, { ...TURN_OVER },
      ];
    }
    if (macroId === 'pocketOpen') {
      return [{ ...OPEN_HAT }];
    }
    if (macroId === 'boatOpen') {
      return [{ ...OPEN_BOAT }];
    }
    if (macroId === 'inflate') {
      return [{ ...BLOW_UP }];
    }
    if (macroId === 'physicsPull') {
      return [isPleated() ? { ...PLEATS.ridges } : {
        type: 'physicsDeform', mode: 'pullApart',
        label: 'Pull & Shape', labelEn: 'Pull & Shape', labelKo: '물리 당겨 펼치기',
        techniqueEn: 'XPBD Pull', techniqueKo: '물리 당겨 펼치기',
      }];
    }
    if (macroId === 'foldAllCreases') {
      return [{
        type: 'physicsDeform', mode: 'foldAll',
        label: 'Fold All Creases', labelEn: 'Fold All Creases', labelKo: '전개도 동시 접기',
        techniqueEn: 'XPBD Fold-All', techniqueKo: '전개도 동시 접기',
      }];
    }
    return macros[macroId] ? [macros[macroId]] : [];
  }

  /** What comes out when one of the ready shapes is folded, as a small picture on its button: of paper like the one on the table. */
  let macroPicsOf = ''; // that paper, and how it is folded
  function drawMacroPictures() {
    const { width, height, rotationDeg = 0 } = state.freePaper, { frontColor: front, backColor: back } = state;
    const now = JSON.stringify([width, height, rotationDeg, front, back, state.freeFoldDir, state.freeAngle, state.freePleatOffset]);
    if (!$('fold-quick').open || now === macroPicsOf) return;
    macroPicsOf = now;
    // (pleated to the end it is but a strip: it is shown a little open)
    const foldedOutOf = (sheet, id) => compilePlanarTimeline(sheet, [...stepsOfMacro(id, sheet), ...(id === 'accordion' ? [PLEATS.ridges] : [])]);
    const work = function* () {
      for (const spot of document.querySelectorAll('.macro-pic')) {
        const btn = spot.parentElement, done = foldedOutOf({ width, height, rotationDeg }, btn.dataset.macro), isOff = done.compiledSteps.some(c => c.blocked);
        const { faces, creases } = (isOff ? foldedOutOf({ width: 2, height: 2, rotationDeg: 0 }, btn.dataset.macro) : done).finalState;
        [spot.innerHTML] = picturesOfWays([outcomeOf(faces, faces, creases)], { front, back });
        btn.classList.toggle('is-off', isOff); // (it takes a square sheet)
        yield;
      }
    };
    quietly(work(), () => macroPicsOf === now, () => {});
  }


  // ---- Geometry Hit-Test & Direct Drag-to-Fold Helpers ----
  let lastCam = null;

  function getCanvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width, h: rect.height };
  }

  /** All snap points within radiusPx of the screen point, best (lowest score) first. */
  function findSnapCandidates(sx, sy, w, h, radiusPx = 28, excludePt = null, allowMinor = true, checkOcclusion = false, pool = state.snapPoints) {
    if (!lastCam || !pool || pool.length === 0) return [];
    const faces = state.compiledPlanar?.finalState?.faces;
    const layerThick = computeLayerThick(faces);
    const viewSideZ = (lastCam.eye.z - lastCam.target.z) >= 0 ? 1 : -1;
    const paperItems = checkOcclusion ? (lastCam.paperItems || null) : null;
    const out = [];
    for (const sp of pool) {
      if (!allowMinor && (sp.kind === 'quarter' || sp.kind === 'tenth' || sp.kind === 'intersect' || sp.kind === 'face' || sp.kind === 'incenter' || sp.kind === 'bisector')) continue;
      if (excludePt && Math.hypot(sp.x - excludePt.x, sp.y - excludePt.y, (sp.z || 0) - (excludePt.z || 0)) < 0.08) continue;
      const spLayer = viewSideZ >= 0 ? (sp.maxLayer ?? 0) : (sp.minLayer ?? 0);
      const spWorld = v3(sp.x, sp.y, (sp.z || 0) + spLayer * layerThick);
      const pr = projectPoint(worldToCamera(spWorld, lastCam), w, h);
      const d = Math.hypot(pr.x - sx, pr.y - sy);
      if (d >= radiusPx) continue;
      if (paperItems && isScreenPointOccluded(pr.x, pr.y, spLayer * viewSideZ, paperItems)) continue;
      // Magnetic priority: corners > angle bisectors > paper center / crossings / incenter / face centers > 50% > scale ticks
      const bias = sp.kind === 'vertex' ? 0
        : sp.kind === 'bisector' ? 1.4
        : sp.kind === 'center' ? 1.6
        : sp.kind === 'intersect' ? 2.0
        : sp.kind === 'incenter' ? 2.1
        : sp.kind === 'face' ? 2.4
        : sp.kind === 'midpoint' ? 3.0
        : sp.kind === 'tenth' ? 4.2
        : 5.5;
      const score = d + bias;
      if (score < radiusPx) out.push({ sp, d, score });
    }
    out.sort((a, b) => a.score - b.score);
    return out;
  }

  function findNearestSnap(sx, sy, w, h, radiusPx = 28, excludePt = null, allowMinor = true, checkOcclusion = false) {
    const c = findSnapCandidates(sx, sy, w, h, radiusPx, excludePt, allowMinor, checkOcclusion);
    return c.length ? c[0].sp : null;
  }

  function pointInPoly2D(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
      if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function isPointOnPaper(worldPt) {
    if (!worldPt || !state.compiledPlanar) return false;
    for (const f of state.compiledPlanar.finalState.faces) {
      if (pointInPoly2D(worldPt.x, worldPt.y, f.pts)) return true;
    }
    return false;
  }

  /**
   * Raycast (sx, sy) against the rendered 3D paper faces (front-most first, including 45°/90°
   * standing flaps!), falling back to the z = 0 table plane when outside all faces.
   */
  function raycastPaperSurface(sx, sy, w, h, refNormal = null, refOrigin = null) {
    if (!lastCam) return null;
    const items = lastCam.paperItems;
    if (items && items.length) {
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (it.isSpine || !it.origFace) continue;
        if (sx < it.minX - 3 || sx > it.maxX + 3 || sy < it.minY - 3 || sy > it.maxY + 3) continue;
        if (!pointInPoly2D(sx, sy, it.scrPts)) continue;
        const fn = polyNormal(it.origFace.pts);
        const hit = screenToPlane(sx, sy, w, h, lastCam, it.origFace.pts[0], fn);
        if (hit) return { pt: hit, normal: fn, onFace: true };
      }
    }
    if (refNormal && refOrigin && Math.abs(refNormal.z) < 0.995) {
      const hitRef = screenToPlane(sx, sy, w, h, lastCam, refOrigin, refNormal);
      if (hitRef) return { pt: hitRef, normal: refNormal, onFace: false };
    }
    const ground = screenToPlane(sx, sy, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1));
    return ground ? { pt: v3(ground.x, ground.y, 0), normal: v3(0, 0, 1), onFace: isPointOnPaper(ground) } : null;
  }

  function computeLinePlaneNormal(p1, p2, surfaceNormal = null) {
    if (!p1 || !p2) return v3(0, 1, 0);
    const axis = norm(sub(p2, p1));
    const sn = surfaceNormal || state.pickSurfaceNormal;
    if ((sn && Math.abs(sn.z) < 0.995) || Math.hypot(axis.x, axis.y) < 0.15) {
      const cand = norm(cross(sn || v3(0, 0, 1), axis));
      if (Math.hypot(cand.x, cand.y, cand.z) > 0.5) return cand;
    }
    const flatN = norm(cross(v3(0, 0, 1), axis));
    if (Math.hypot(flatN.x, flatN.y, flatN.z) > 0.5) return flatN;
    if (state.compiledPlanar) {
      for (const f of state.compiledPlanar.finalState.faces) {
        const cand = norm(cross(polyNormal(f.pts), axis));
        if (Math.hypot(cand.x, cand.y, cand.z) > 0.5) return cand;
      }
    }
    return v3(1, 0, 0);
  }

  function findUnfoldPairForPoint(pt) {
    const hint = state.compiledPlanar?.topUnfoldHint;
    if (!hint || !hint.pairs || !pt) return null;
    let best = null;
    let bestD = 0.36;
    for (const pair of hint.pairs) {
      const d = Math.hypot(pair.folded.x - pt.x, pair.folded.y - pt.y);
      if (d < bestD) {
        bestD = d;
        best = pair;
      }
    }
    return best;
  }

  function pointLineDist2D(px, py, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return Math.abs((px - a[0]) * (-dy) + (py - a[1]) * dx) / len;
  }

  function pickFrontMostLayerAt(sx, sy, snap, w, h) {
    const viewSideZ = lastCam && (lastCam.eye.z - lastCam.target.z) < 0 ? -1 : 1;
    // When grabbing a snap point (corner/midpoint), use its exact front-most visible layer!
    if (snap && Number.isFinite(snap.maxLayer) && Number.isFinite(snap.minLayer)) {
      return viewSideZ >= 0 ? snap.maxLayer : snap.minLayer;
    }
    const items = lastCam?.paperItems;
    if (!items || items.length === 0) return null;
    // paperItems is sorted back-to-front by layerKey -> pick front-most face containing or touching (sx, sy)
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.isSpine) continue;
      if (sx < it.minX - 6 || sx > it.maxX + 6 || sy < it.minY - 6 || sy > it.maxY + 6) continue;
      if (pointInPoly2D(sx, sy, it.scrPts)) return it.origFace.layer ?? 0;
      const pts = it.scrPts;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k], b = pts[(k + 1) % pts.length];
        const vx = b.x - a.x, vy = b.y - a.y;
        const lenSq = vx * vx + vy * vy;
        const t = lenSq > 1e-4 ? Math.max(0, Math.min(1, ((sx - a.x) * vx + (sy - a.y) * vy) / lenSq)) : 0;
        if (Math.hypot(sx - (a.x + t * vx), sy - (a.y + t * vy)) <= 6) {
          return it.origFace.layer ?? 0;
        }
      }
    }
    return null;
  }

  /**
   * Build either a single fold step or a left-right symmetric multiFold step
   * when Mirror Fold mode is active and the two halves do not collide across x = center.x.
   * `held`: the paper between the fingers, `twin`: its like on the other half, if there is any.
   */
  function buildFoldStepWithMirror(spec, paperBounds, mirror = state.freeMirror) {
    const {
      toolType, foldDir = 'valley', p1, p2, side, angleDeg, layerScope, offset,
      targetLayer = null, seedPoint = null, held = null, twin = null,
      labelEn, labelKo, techniqueEn, techniqueKo,
    } = spec;

    const singleStep = {
      type: toolType,
      foldDir,
      p1,
      p2,
      side,
      angleDeg,
      layerScope,
      offset,
      ...(Number.isFinite(targetLayer) ? { targetLayer } : {}),
      ...(seedPoint ? { seedPoint } : {}),
      ...held,
      label: labelEn,
      labelEn,
      labelKo,
      technique: techniqueEn,
      techniqueEn,
      techniqueKo,
    };

    if (!mirror || (held && !twin) || (toolType !== 'valley' && toolType !== 'mountain' && toolType !== 'precrease')) {
      return { step: singleStep, mirrorCrease: null };
    }

    const mx = paperBounds.center.x;
    const mp1 = [2 * mx - p1[0], p1[1]];
    const mp2 = [2 * mx - p2[0], p2[1]];
    const mSide = -side;

    // Skip mirroring if crease is virtually identical to its mirror (e.g. horizontal or center vertical fold)
    // (two flaps may well go over the same line; but down the middle both halves would only change places)
    const sameLine = pointLineDist2D(mp1[0], mp1[1], p1, p2) < 0.08 && pointLineDist2D(mp2[0], mp2[1], p1, p2) < 0.08;
    if (sameLine && (!twin || Math.abs(p1[0] - p2[0]) < 0.08)) {
      return { step: singleStep, mirrorCrease: null };
    }

    // Skip mirroring if the primary fold's moving side strictly crosses the center axis (would overlap itself)
    const ax = p2[0] - p1[0], ay = p2[1] - p1[1];
    const aLen = Math.hypot(ax, ay) || 1;
    const nx = -ay / aLen, ny = ax / aLen;
    const centerSigned = ((mx - p1[0]) * nx + (paperBounds.center.y - p1[1]) * ny) * side;
    if (centerSigned > 0.06 && !twin) { // (a flap goes by itself, wherever the middle of the model is)
      return { step: singleStep, mirrorCrease: null };
    }

    const isPre = toolType === 'precrease';
    const subFoldType = isPre ? foldDir : toolType;
    const subAngle = isPre ? 180 : angleDeg;
    const mSeed = seedPoint ? [2 * mx - seedPoint[0], seedPoint[1]] : null;
    const mirrorStep = namedAsPair({
      type: 'multiFold',
      ...(isPre ? { isPrecrease: true } : {}),
      folds: [
        { p1, p2, side, foldType: subFoldType, angleDeg: subAngle, layerScope, ...(Number.isFinite(targetLayer) ? { targetLayer } : {}), ...(seedPoint ? { seedPoint } : {}), ...held },
        { p1: mp1, p2: mp2, side: mSide, foldType: subFoldType, angleDeg: subAngle, layerScope, ...(Number.isFinite(targetLayer) && !twin ? { targetLayer } : {}), ...(mSeed ? { seedPoint: mSeed } : {}), ...twin },
      ],
    }, singleStep);

    return {
      step: mirrorStep,
      mirrorCrease: { p1: v3(mp1[0], mp1[1], 0), p2: v3(mp2[0], mp2[1], 0) },
    };
  }

  let lastDragSx = 0, lastDragSy = 0, lastDragW = 0, lastDragH = 0;

  // ---------------------------------------------------------------------------
  // Physical Drag-to-Fold model
  //
  // Real paper: you pinch a corner, lift it, carry it over and press it down.
  // The grabbed corner therefore sits exactly under the finger in 3D, hovering at
  // a "lift" height above the sheet. For any 3D corner position P, the unique
  // crease that rotates the corner S onto P is the intersection of the
  // perpendicular-bisector plane of S-P with the paper plane, and the fold angle
  // is the angle S-F-P around that crease (F = foot of S on the crease).
  // Lift height follows hand speed (fast = carried high, resting = laid low) and
  // drops onto magnetic snap targets, so the paper settles where you aim.
  // ---------------------------------------------------------------------------

  /** Crease line in z = 0 that rotates S (z = 0) onto 3D point X. */
  function creaseFromTip(S, X) {
    const nx = X.x - S.x, ny = X.y - S.y;
    const nLenSq = nx * nx + ny * ny;
    if (nLenSq < 1e-8) return null;
    const c = ((X.x * X.x + X.y * X.y + (X.z || 0) * (X.z || 0)) - (S.x * S.x + S.y * S.y)) * 0.5;
    const k = (c - (S.x * nx + S.y * ny)) / nLenSq;
    const F = v3(S.x + nx * k, S.y + ny * k, 0);
    const sfx = S.x - F.x, sfy = S.y - F.y;
    const sfLen = Math.hypot(sfx, sfy);
    if (sfLen < 1e-5) return null;
    const u = v3(sfx / sfLen, sfy / sfLen, 0);
    const dir = norm(v3(-ny, nx, 0));
    return {
      foot: F,
      dir,
      u,
      radius: sfLen,
      landing: v3(2 * F.x - S.x, 2 * F.y - S.y, 0),
    };
  }

  /** Precompute the circular arc a folded tip travels when it is peeled back open. */
  function buildUnfoldArc(pair) {
    if (!pair || !pair.mid) return null;
    const A = pair.unfolded, B = pair.mid, C = pair.folded;
    const ab = sub(B, A), ac = sub(C, A);
    const n = cross(ab, ac);
    const nn = dot(n, n);
    if (nn < 1e-8) return null;
    const term1 = cross(n, ab);
    const term2 = cross(ac, n);
    const abL = dot(ab, ab), acL = dot(ac, ac);
    const center = v3(
      A.x + (acL * term1.x + abL * term2.x) / (2 * nn),
      A.y + (acL * term1.y + abL * term2.y) / (2 * nn),
      A.z + (acL * term1.z + abL * term2.z) / (2 * nn)
    );
    const rA = sub(A, center);
    const R = Math.hypot(rA.x, rA.y, rA.z);
    if (R < 1e-4) return null;
    const e1 = norm(rA);
    const rB = sub(B, center);
    const bPerp = sub(rB, v3(e1.x * dot(rB, e1), e1.y * dot(rB, e1), e1.z * dot(rB, e1)));
    if (Math.hypot(bPerp.x, bPerp.y, bPerp.z) < 1e-6) return null;
    const e2 = norm(bPerp);
    const rC = sub(C, center);
    let total = Math.atan2(dot(rC, e2), dot(rC, e1));
    if (total < 0) total += Math.PI * 2;
    if (total < 0.2) return null;
    return { center, R, e1, e2, total };
  }

  /** The whole way of an unfolding tip on screen, its open end first. */
  function unfoldArcOnScreen(arc, w, h) {
    return Array.from({ length: 25 }, (_, i) => {
      const phi = (arc.total * i) / 24;
      const p = add(arc.center, add(scale(arc.e1, arc.R * Math.cos(phi)), scale(arc.e2, arc.R * Math.sin(phi))));
      return { t: i / 24, ...projectPoint(worldToCamera(p, lastCam), w, h) };
    });
  }

  /** Screen-space closest point on the unfold arc: returns { phi, distPx }. */
  function closestOnUnfoldArc(arc, x, y, w, h) {
    const { x: sx, y: sy } = onSwingRoute(unfoldArcOnScreen(arc, w, h), x, y, w, h);
    const at = (phi) => {
      const c = Math.cos(phi), s = Math.sin(phi);
      const p = v3(
        arc.center.x + arc.R * (c * arc.e1.x + s * arc.e2.x),
        arc.center.y + arc.R * (c * arc.e1.y + s * arc.e2.y),
        arc.center.z + arc.R * (c * arc.e1.z + s * arc.e2.z)
      );
      const pr = projectPoint(worldToCamera(p, lastCam), w, h);
      return Math.hypot(pr.x - sx, pr.y - sy);
    };
    const N = 40;
    let bestPhi = arc.total, bestD = Infinity;
    for (let i = 0; i <= N; i++) {
      const phi = (arc.total * i) / N;
      const d = at(phi);
      if (d < bestD) { bestD = d; bestPhi = phi; }
    }
    // Local refinement
    let step = arc.total / N;
    for (let it = 0; it < 6; it++) {
      step *= 0.5;
      for (const cand of [bestPhi - step, bestPhi + step]) {
        if (cand < 0 || cand > arc.total) continue;
        const d = at(cand);
        if (d < bestD) { bestD = d; bestPhi = cand; }
      }
    }
    if (Math.abs(arc.total - Math.PI) < 0.1) bestPhi = arc.total * swingUnderHand(unfoldArcOnScreen(arc, w, h), sx, sy, bestPhi / arc.total);
    return { phi: bestPhi, distPx: bestD };
  }

  /**
   * Reference edge direction at the grabbed point (the paper edge running through the
   * grabbed corner, else the nearest edge) so fold-angle snapping follows the paper's
   * own orientation — rotated sheets, the Diamond preset and earlier folds included.
   */
  function computeEdgeRefAngle(pt, faces = state.compiledPlanar?.finalState?.faces) {
    if (!faces || !pt) return 0;
    let bestLen = -1, bestAng = 0;
    let nearD = Infinity, nearAng = 0;
    for (const f of faces) {
      const n = f.pts.length;
      for (let k = 0; k < n; k++) {
        const a = f.pts[k], b = f.pts[(k + 1) % n];
        const ex = b.x - a.x, ey = b.y - a.y;
        const L = Math.hypot(ex, ey);
        if (L < 1e-4) continue;
        const touches = Math.hypot(a.x - pt.x, a.y - pt.y) < 2e-3 || Math.hypot(b.x - pt.x, b.y - pt.y) < 2e-3;
        if (touches && L > bestLen) { bestLen = L; bestAng = Math.atan2(ey, ex); }
        const tt = Math.max(0, Math.min(1, ((pt.x - a.x) * ex + (pt.y - a.y) * ey) / (L * L)));
        const d = Math.hypot(pt.x - (a.x + ex * tt), pt.y - (a.y + ey * tt));
        if (d < nearD) { nearD = d; nearAng = Math.atan2(ey, ex); }
      }
    }
    return bestLen > 0 ? bestAng : nearAng;
  }

  /**
   * Angle snap: if the crease direction is near a multiple of 45° relative to the paper
   * edge, return the snapped unit direction (with hysteresis), else null. A slender tip
   * is folded back along its own middle, `tip`, rather than square to one of its edges.
   */
  function snapCreaseDirection(dir, pulledPx, tip = null) {
    const step = Math.PI / 4;
    const ang = Math.atan2(dir.y, dir.x) - state.dragRefAngle, off = (n) => (Math.abs(ang - n * step) * 180) / Math.PI;
    const kept = !!state.dragAngleSnap, sure = 1 - 0.5 * state.dragHurry;
    let k = Math.round(ang / step);
    if (tip !== null) {
      const turn = Math.atan2(dir.y, dir.x) - tip - Math.PI / 2, aside = Math.abs(turn - Math.round(turn / Math.PI) * Math.PI);
      const room = Math.min(8, cleanPullTolerance(pulledPx, { kept: state.dragAngleSnap === 1 })) * (1 - 0.5 * state.dragHurry);
      if ((aside * 180) / Math.PI <= Math.min(room, off(k) - 0.6)) {
        const to = v3(-Math.sin(tip), Math.cos(tip), 0);
        return { dir: dot(to, dir) < 0 ? scale(to, -1) : to, kind: 1, slack: room };
      }
    }
    // An edge pulled roughly straight should fold straight; the hand is never that exact, least of all on a short way
    let slack = cleanPullTolerance(pulledPx, { kept }) * sure;
    if (state.dragByEdge) {
      const flat = Math.round(ang / Math.PI) * 4, room = cleanPullTolerance(pulledPx, { edge: true, kept }) * sure;
      if (off(flat) <= room) [k, slack] = [flat, room];
    }
    if (off(k) > slack) return null;
    const a = state.dragRefAngle + k * step;
    const kind = (((k % 2) + 2) % 2) === 1 ? 45 : 90;
    return { dir: v3(Math.cos(a), Math.sin(a), 0), kind, slack };
  }

  /**
   * Halfway between those angles a folded edge comes to lie along the slant of another one, as on a
   * paper cup. Only a hand that comes really close means that: `px` is how far it is off.
   */
  function halfAngleAim(X, dir, landScale, tremor) {
    const step = Math.PI / 4, S = state.dragStart, kept = state.dragAngleSnap === 22 ? 1.4 : 1;
    const ang = Math.atan2(dir.y, dir.x) - state.dragRefAngle, a = (Math.floor(ang / step) + 0.5) * step;
    if (Math.abs(ang - a) * 180 / Math.PI > 3.2 * kept) return null;
    const to = v3(Math.cos(a + state.dragRefAngle), Math.sin(a + state.dragRefAngle), 0);
    const px = Math.abs((X.x - S.x) * to.x + (X.y - S.y) * to.y) * landScale;
    return px > tremor * 1.6 * kept ? null : { dir: to, kind: 22, slack: 3.2, doubt: snapDoubt('clean', px / kept, tremor) };
  }

  /** 45 / 90 when a crease is (within ~1.2°) at a multiple of 45° to the paper edge, else 0. */
  function creaseAngleKind(fold) {
    if (!fold) return 0;
    const step = Math.PI / 4;
    const ang = Math.atan2(fold.dir.y, fold.dir.x) - state.dragRefAngle;
    const k = Math.round(ang / step);
    if (Math.abs(ang - k * step) > (1.2 * Math.PI) / 180) return 0;
    return (((k % 2) + 2) % 2) === 1 ? 45 : 90;
  }

  // ---- Line Fold: snapping the crease line's two ends (corners · face centers · scale ticks · angle bisectors) ----
  const LINE_SNAP_KEYS = {
    vertex: 'snapVertex',
    center: 'snapCenter',
    midpoint: 'snapMid',
    tenth: 'snapEdgeTick',
    bisector: 'snapBisector',
    incenter: 'snapIncenter',
    intersect: 'snapIntersect',
    quarter: 'snapQuarter',
    face: 'snapFace',
  };
  const LINE_ANGLE_STEP = (5 * Math.PI) / 180;

  /** Crease angle to the paper edge in [0°, 180°), as shown on the line badge. */
  function lineAngleOf(a, b) {
    const deg = ((Math.atan2(b.y - a.y, b.x - a.x) - state.lineRefAngle) * 180) / Math.PI;
    const r = ((Math.round(deg * 10) / 10) % 180 + 180) % 180;
    return r > 179.95 ? 0 : r;
  }

  function formatLineAngle(deg) {
    const r = Math.round(deg * 10) / 10;
    return `${Number.isInteger(r) ? r : r.toFixed(1)}°`;
  }

  function formatLineSnapLabel(snap, key) {
    if (snap && snap.kind === 'bisector') {
      return t('snapBisector', snap.halfAngleDeg ?? 22.5);
    }
    if (snap && (snap.kind === 'tenth' || (snap.kind === 'midpoint' && (snap.tickLabel || Number.isFinite(snap.pct))))) {
      if (snap.tickLabel && state.lineScaleMode !== 'tenth') {
        return t('snapEdgeTick', snap.tickLabel);
      }
      if (Number.isFinite(snap.pct)) return t('snapEdgePct', snap.pct);
    }
    if (key && key !== 'snapAngle') return t(key);
    return '';
  }

  /**
   * Continuous edge-scale projection fallback when the sheet is zoomed in enough that
   * adjacent ticks along a long edge sit further apart than the point-snap radius.
   */
  function findEdgeTenthProjection(sx, sy, w, h, anchor = null) {
    if (!lastCam || !state.lineSnapPoints || !state.lineSnapPoints.length) return null;
    const faces = state.compiledPlanar?.finalState?.faces;
    const layerThick = computeLayerThick(faces);
    const viewSideZ = (lastCam.eye.z - lastCam.target.z) >= 0 ? 1 : -1;
    const maxEdgePx = withFinger() ? 28 : 20;
    const ticks = getScaleTicks(state.lineScaleMode);
    const allStops = [
      { frac: 0, pct: 0, tickLabel: '0%', kind: 'vertex' },
      ...ticks.map(tk => ({ ...tk, kind: Math.abs(tk.frac - 0.5) < 1e-4 ? 'midpoint' : 'tenth' })),
      { frac: 1, pct: 100, tickLabel: '100%', kind: 'vertex' },
    ];
    let bestD = maxEdgePx;
    let bestHit = null;
    for (const sp of state.lineSnapPoints) {
      if (sp.pct !== 50 || !sp.edgeA || !sp.edgeB) continue;
      const eLayer = viewSideZ >= 0 ? (sp.maxLayer ?? 0) : (sp.minLayer ?? 0);
      const zOff = eLayer * layerThick;
      const wA = v3(sp.edgeA.x, sp.edgeA.y, (sp.edgeA.z || 0) + zOff);
      const wB = v3(sp.edgeB.x, sp.edgeB.y, (sp.edgeB.z || 0) + zOff);
      const sA = projectPoint(worldToCamera(wA, lastCam), w, h);
      const sB = projectPoint(worldToCamera(wB, lastCam), w, h);
      const vx = sB.x - sA.x, vy = sB.y - sA.y;
      const lenSq = vx * vx + vy * vy;
      if (lenSq < 64) continue;
      const tSeg = Math.max(0, Math.min(1, ((sx - sA.x) * vx + (sy - sA.y) * vy) / lenSq));
      const d = Math.hypot(sx - (sA.x + vx * tSeg), sy - (sA.y + vy * tSeg));
      if (d >= bestD) continue;

      let chosen = allStops[0];
      let minStopDiff = Infinity;
      for (const st of allStops) {
        const df = Math.abs(tSeg - st.frac);
        if (df < minStopDiff) { minStopDiff = df; chosen = st; }
      }
      const frac = chosen.frac;
      const qx = sp.edgeA.x + (sp.edgeB.x - sp.edgeA.x) * frac;
      const qy = sp.edgeA.y + (sp.edgeB.y - sp.edgeA.y) * frac;
      const qz = (sp.edgeA.z || 0) + ((sp.edgeB.z || 0) - (sp.edgeA.z || 0)) * frac;
      if (anchor && Math.hypot(qx - anchor.x, qy - anchor.y, qz - (anchor.z || 0)) < 0.08) continue;
      bestD = d;
      const existing = state.lineSnapPoints.find(q => Math.hypot(q.x - qx, q.y - qy, (q.z || 0) - qz) < 0.018);
      bestHit = existing || {
        x: qx,
        y: qy,
        z: qz,
        kind: chosen.kind,
        pct: chosen.kind !== 'vertex' ? chosen.pct : undefined,
        tickLabel: chosen.kind !== 'vertex' ? chosen.tickLabel : undefined,
        edgeA: sp.edgeA,
        edgeB: sp.edgeB,
        ticks,
        minLayer: sp.minLayer,
        maxLayer: sp.maxLayer,
      };
    }
    return bestHit;
  }

  /**
   * Where a Line Fold end lands for the pointer at (sx, sy): a magnetic point (corner,
   * angle bisector, face centre, triangle incenter, active scale tick, crossing) on any
   * 3D face; otherwise, for the second end, 5° angle steps (Alt: free).
   */
  function resolveLinePoint(sx, sy, w, h, anchor = null, free = false) {
    const surf = raycastPaperSurface(sx, sy, w, h, state.pickSurfaceNormal, anchor);
    const raw = surf ? surf.pt : null;
    const surfNormal = surf ? surf.normal : v3(0, 0, 1);
    const onSurface = !!(surf && surf.onFace);
    const radius = withFinger() ? 38 : 28;

    const bisectors = (!free && anchor && state.compiledPlanar)
      ? computeAngleBisectorTargets(state.compiledPlanar.finalState, anchor)
      : [];
    const pool = bisectors.length ? [...bisectors, ...state.lineSnapPoints] : state.lineSnapPoints;
    const cands = free ? [] : findSnapCandidates(sx, sy, w, h, radius, anchor, true, false, pool);
    let snap = cands.length ? cands[0].sp : (free ? null : findEdgeTenthProjection(sx, sy, w, h, anchor));

    // Also allow ray-angle lock onto an exact corner angle bisector while dragging across the face!
    if (!free && !snap && bisectors.length && anchor && raw) {
      const sAnch = projectPoint(worldToCamera(anchor, lastCam), w, h);
      const ptrLen = Math.hypot(sx - sAnch.x, sy - sAnch.y);
      if (ptrLen > 24) {
        const ptrAng = Math.atan2(sy - sAnch.y, sx - sAnch.x);
        let bestAngErr = (4.2 * Math.PI) / 180;
        let bestBi = null;
        for (const bi of bisectors) {
          const sBi = projectPoint(worldToCamera(v3(bi.x, bi.y, bi.z || 0), lastCam), w, h);
          const biAng = Math.atan2(sBi.y - sAnch.y, sBi.x - sAnch.x);
          let diff = Math.abs(ptrAng - biAng);
          if (diff > Math.PI) diff = Math.PI * 2 - diff;
          if (diff < bestAngErr) { bestAngErr = diff; bestBi = bi; }
        }
        if (bestBi) snap = bestBi;
      }
    }

    if (snap) {
      const pt = v3(snap.x, snap.y, snap.z || 0);
      const key = LINE_SNAP_KEYS[snap.kind] || 'snapMid';
      const viewSideZ = lastCam && (lastCam.eye.z - lastCam.target.z) < 0 ? -1 : 1;
      const eLayer = viewSideZ >= 0 ? (snap.maxLayer ?? 0) : (snap.minLayer ?? 0);
      const edge = (snap.edgeA && snap.edgeB)
        ? { a: snap.edgeA, b: snap.edgeB, pct: snap.pct ?? null, ticks: snap.ticks || getScaleTicks(state.lineScaleMode), layer: eLayer }
        : null;
      const bisector = snap.kind === 'bisector' && snap.bisectorOrigin
        ? { origin: v3(snap.bisectorOrigin.x, snap.bisectorOrigin.y, snap.bisectorOrigin.z || 0), target: pt, halfAngleDeg: snap.halfAngleDeg }
        : null;
      return {
        pt,
        snap,
        raw,
        onSurface: true,
        surfaceNormal: surfNormal,
        key,
        label: formatLineSnapLabel(snap, key),
        edge,
        bisector,
        angleDeg: anchor ? lineAngleOf(anchor, pt) : null,
      };
    }
    if (!raw) return { pt: null, snap: null, raw: null, onSurface: false, surfaceNormal: surfNormal, key: '', label: '', edge: null, bisector: null, angleDeg: null };
    const rp = v3(raw.x, raw.y, raw.z || 0);
    if (!anchor) return { pt: rp, snap: null, raw, onSurface, surfaceNormal: surfNormal, key: '', label: '', edge: null, bisector: null, angleDeg: null };
    if (Math.abs(surfNormal.z) < 0.995 || Math.abs(anchor.z || 0) > 1e-3 || Math.abs(rp.z || 0) > 1e-3) {
      return { pt: rp, snap: null, raw, onSurface, surfaceNormal: surfNormal, key: '', label: '', edge: null, bisector: null, angleDeg: lineAngleOf(anchor, rp) };
    }
    const dx = rp.x - anchor.x, dy = rp.y - anchor.y;
    const len = Math.hypot(dx, dy);
    if (free || len < 1e-6) return { pt: rp, snap: null, raw, onSurface, surfaceNormal: surfNormal, key: '', label: '', edge: null, bisector: null, angleDeg: lineAngleOf(anchor, rp) };
    const rel = Math.atan2(dy, dx) - state.lineRefAngle;
    const a = state.lineRefAngle + Math.round(rel / LINE_ANGLE_STEP) * LINE_ANGLE_STEP;
    const pt = v3(anchor.x + Math.cos(a) * len, anchor.y + Math.sin(a) * len, 0);
    return { pt, snap: null, raw, onSurface, surfaceNormal: surfNormal, key: 'snapAngle', label: '', edge: null, bisector: null, angleDeg: lineAngleOf(anchor, pt) };
  }

  /** Apply a resolved line end to the live state (hover marker, scale ruler, bisector ray, badge, snap tick). */
  function applyLineEnd(res) {
    state.hoverWorld = res.pt;
    state.hoveredSnap = res.snap;
    state.lineAngleDeg = res.angleDeg;
    state.lineSnapKey = res.key;
    state.lineSnapLabel = res.label || '';
    state.activeLineEdge = res.edge || null;
    state.activeBisector = res.bisector || null;
    const sid = res.snap ? `${res.snap.kind}:${res.snap.x.toFixed(2)},${res.snap.y.toFixed(2)},${(res.snap.z || 0).toFixed(2)}`
      : (res.key === 'snapAngle' && res.angleDeg !== null ? `ang:${Math.round(res.angleDeg)}` : '');
    if (sid && sid !== state.lastSnapId && (state.lineDrawing || state.pickP1)) {
      paperAudio.snapTick();
      if (state.lineDrawing && (res.snap || Math.round(res.angleDeg) % 45 === 0)) triggerHaptic(4);
    }
    state.lastSnapId = sid;
  }

  function lineRefAngleFor() {
    return ((state.freePaper?.rotationDeg || 0) * Math.PI) / 180;
  }

  // ---------------------------------------------------------------------------
  // Fold by hand: pinch any edge or corner, line edges up, swing flaps on their crease
  // ---------------------------------------------------------------------------

  /** Shorter on-screen side of the model, so grab zones shrink with small models. */
  function getPaperScreenSpan() {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const it of lastCam?.paperItems || []) {
      if (it.minX < x0) x0 = it.minX;
      if (it.maxX > x1) x1 = it.maxX;
      if (it.minY < y0) y0 = it.minY;
      if (it.maxY > y1) y1 = it.maxY;
    }
    return x1 > x0 ? Math.max(40, Math.min(x1 - x0, y1 - y0)) : 400;
  }

  /** How close to a corner or an edge (px) does a pinch still take it? */
  function handGrabReach() {
    const span = getPaperScreenSpan();
    // (who looks around takes hold of the paper anywhere to turn it: only right at its tips is it folded, with the mouse at its rims, too)
    if (isLookedAt()) return withFinger() ? { corner: Math.min(22, span * 0.16), edge: 0 } : { corner: Math.min(14, span * 0.1), edge: Math.min(7, span * 0.05) };
    return withFinger()
      ? { corner: Math.min(36, span * 0.26), edge: Math.min(28, span * 0.2) }
      : { corner: Math.min(26, span * 0.2), edge: Math.min(18, span * 0.14) };
  }

  // ---- A fresh fold springs up a little: its flap is seen beside the place where it will lie ----
  /** The sheet at rest that a drawn one belongs to. */
  function restingFaceOf(drawn, faces) {
    if (!drawn?.uvs) return null;
    const { u, v } = uvPolyCentroid(drawn.uvs);
    return faces[findHeldFace(faces, [u, v])] || drawn;
  }

  /** How far (px) is the finger from a sheet as it is drawn? 0 on it. */
  function offSeenSheet(face, faces, sx, sy) {
    let off = Infinity;
    for (const it of lastCam.paperItems) {
      if (it.isSpine || !it.origFace || restingFaceOf(it.origFace, faces) !== face) continue;
      const q = it.scrPts;
      if (pointInPoly2D(sx, sy, q)) return 0;
      q.forEach((a, i) => { const b = q[(i + 1) % q.length]; off = Math.min(off, distToSegmentSq2D(sx, sy, a.x, a.y, b.x, b.y)); });
    }
    return Math.sqrt(off);
  }

  /** The nearest corner within reach. One that a springy flap holds up also counts where it is seen. */
  function findHandCorner(sx, sy, w, h, reach, faces, viewSign) {
    let [best] = findSnapCandidates(sx, sy, w, h, reach, null, false, true);
    if (state.unpressedSpringback && state.paperPhysics && !state.playing) {
      const items = lastCam.paperItems, drawn = items.filter(it => it.origFace?.uvs && !it.isSpine).map(it => it.origFace);
      for (const { sp } of findSnapCandidates(sx, sy, w, h, reach + 45, null, false)) {
        if (sp.kind !== 'vertex') continue;
        for (const f of faces) {
          const i = f.pts.findIndex(p => Math.hypot(p.x - sp.x, p.y - sp.y, (p.z || 0) - (sp.z || 0)) < 0.01);
          const seen = i >= 0 && materialPointAt(drawn, f.uvs[i], 1e-4);
          if (!seen || Math.hypot(seen.x - sp.x, seen.y - sp.y, (seen.z || 0) - (sp.z || 0)) < 0.01) continue;
          const at = projectPoint(worldToCamera(seen, lastCam), w, h), score = Math.hypot(at.x - sx, at.y - sy);
          if (score < (best?.score ?? reach) && !isScreenPointOccluded(at.x, at.y, (f.layer || 0) * viewSign, items)) best = { sp, score };
        }
      }
    }
    return best?.sp || null;
  }

  /**
   * Beside the tip of a springy flap a sliver of the sheet below shows. A hand that takes hold
   * there means the flap: the front one of `tips` that covers the spot when it lies flat.
   */
  function springyCoverOf(under, tips, faces, sx, sy, w, h, viewSign) {
    const at = screenToPlane(sx, sy, w, h, lastCam, under.pts[0], polyNormal(under.pts));
    if (!at) return null;
    const isInFront = (f, g) => ((f.layer ?? 0) - (g.layer ?? 0)) * viewSign > 0.05;
    const slack = (withFinger() ? 8 : 4) / paperPixelScale(at, w, h); // (hardly beside it is meant for the flap, too)
    const covers = ({ pts }) => pointInPoly2D(at.x, at.y, pts)
      || pts.some((a, i) => { const b = pts[(i + 1) % pts.length]; return distToSegmentSq2D(at.x, at.y, a.x, a.y, b.x, b.y) < slack * slack; });
    const over = tips.filter(f => isInFront(f, under) && covers(f)).reduce((a, f) => (a && !isInFront(f, a) ? a : f), null);
    return over && offSeenSheet(over, faces, sx, sy) < 16 ? over : null;
  }

  /** Does this sheet show at its corner `at`? One that lies all under other paper and only just reaches its edge does not. */
  function isTipSeen({ pts, layer }, at, isCovered) {
    if (Math.abs(polyNormal(pts).z) < 0.98) return true;
    const i = pts.findIndex(p => Math.hypot(p.x - at.x, p.y - at.y) < 0.01), [a, b] = [pts[(i + pts.length - 1) % pts.length], pts[(i + 1) % pts.length]].map(q => {
      const d = sub(q, pts[i]), len = Math.hypot(d.x, d.y) || 1;
      return scale(d, Math.min(0.03, len / 2) / len);
    });
    return [0.1, 0.5, 0.9].some(k => !isCovered(pts[i].x + a.x * (1 - k) + b.x * k, pts[i].y + a.y * (1 - k) + b.y * k, layer || 0));
  }

  /** The step that blew the paper up or pulled it into a solid shape: then the hand turns it to look at it, and does not fold it any more. */
  function shapingStep() {
    const last = state.freeSteps[state.freeSteps.length - 1 - [...state.freeSteps].reverse().findIndex(s => s.type !== 'flip' && s.type !== 'rotate')];
    return last?.type === 'shape3d' || last?.mode === 'pullApart' ? last : null;
  }

  /** Round paper is not folded with any tool (see `compilePlanarStep`), only looked at from all sides. */
  function isBlownUp(sheet = state.compiledPlanar) {
    return !!sheet?.finalState.faces[0]?.ups;
  }

  /** What would a pinch at this screen point pick up? Corner first, then the nearest edge, of no sheet that is one of `reach.but`. */
  function findHandGrab(sx, sy, w, h, reach = null) {
    if (!lastCam || !state.compiledPlanar || shapingStep()) return null;
    reach ||= handGrabReach();
    const faces = state.compiledPlanar.finalState.faces;
    const viewSign = isViewingBackSide() ? -1 : 1;
    const corner = reach.corner ? findHandCorner(sx, sy, w, h, reach.corner, faces, viewSign) : null;
    if (corner && corner.kind === 'vertex') {
      const pointed = analyzeGrabPoint(faces, corner, viewSign).filter(l => l.present && l.corner).map(l => l.layer);
      const touches = (f) => f?.pts?.some(p => Math.hypot(p.x - corner.x, p.y - corner.y, (p.z || 0) - (corner.z || 0)) < 0.01);
      const tips = faces.filter(touches), isCovered = coverTest(faces, viewSign);
      if (tips.some(f => pointed.some(l => Math.abs(l - f.layer) < 0.01) && isTipSeen(f, corner, isCovered))) {
        const under = restingFaceOf(pickFrontMostFaceAt(sx, sy), faces);
        const frontLayer = viewSign > 0 ? corner.maxLayer : corner.minLayer;
        const front = tips.filter(f => Math.abs((f.layer || 0) - frontLayer) < 0.01);
        const nearest = (some) => some.map(f => ({ f, off: some.length > 1 ? offSeenSheet(f, faces, sx, sy) : 0 })).reduce((a, q) => (a && a.off <= q.off ? a : q), null)?.f;
        const face = touches(under) ? springyCoverOf(under, tips, faces, sx, sy, w, h, viewSign) || under : nearest(front.length ? front : tips) || null;
        return { pt: v3(corner.x, corner.y, corner.z || 0), snap: corner, face, layer: face?.layer ?? 0 };
      }
    }
    if (!reach.edge) return null;
    const items = lastCam.paperItems, flats = items.filter(it => !it.isBendStrip), { but } = reach;
    let edge = findPaperEdgeGrab(but ? items.filter(it => it.origFace && !but(restingFaceOf(it.origFace, faces))) : items, sx, sy, reach.edge, lastCam,
      (px, py, layerKey, margin, flat) => isScreenPointOccluded(px, py, layerKey, flat ? flats : items, margin));
    if (!edge) return null;
    // Springy or still moving paper is drawn off the place where it will lie once it is held
    const drawn = items.filter(it => it.origFace && !it.isSpine).map(it => it.origFace);
    edge = restingEdgeGrab(edge, drawn, faces, viewSign);
    // A rim of cut paper comes in several pieces: one takes hold of all of it
    const { pts } = edge.face, side = pts.findIndex((p, i) => dist(p, edge.a) + dist(pts[(i + 1) % pts.length], edge.b) < 1e-6);
    const { a, b } = side < 0 ? edge : runOn(faces, edge.face, side), isInPieces = dist(a, b) > dist(edge.a, edge.b) + 1e-6;
    if (isInPieces) {
      const d = sub(edge.b, edge.a), [from, to] = [a, b].map(p => dot(sub(p, edge.a), d) / dot(d, d));
      if (edge.shown) edge.shown = { ...edge.shown, a: lerp3(edge.shown.a, edge.shown.b, from), b: lerp3(edge.shown.a, edge.shown.b, to) };
      edge = { ...edge, a, b };
    }
    if (state.playing || isInPieces) {
      // Paper caught while it still moves comes to rest at once: take the spot then under the finger
      const on = (!state.playing && edge.shown) || edge, spot = (k) => projectPoint(worldToCamera(lerp3(on.a, on.b, k), lastCam), w, h);
      const off = (k) => { const q = spot(k); return Math.hypot(q.x - sx, q.y - sy); };
      let lo = 0, hi = 1;
      for (let i = 0; i < 24; i++) {
        const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
        if (off(m1) < off(m2)) hi = m2; else lo = m1;
      }
      // (as in `findPaperEdgeGrab`: near the middle of the rim the middle is meant)
      const [q, mid, p1, p2] = [(lo + hi) / 2, 0.5, 0, 1].map(spot), isMiddle = Math.hypot(q.x - mid.x, q.y - mid.y) < Math.min(12, Math.hypot(p1.x - p2.x, p1.y - p2.y) * 0.12);
      edge.pt = lerp3(edge.a, edge.b, isMiddle ? 0.5 : (lo + hi) / 2);
      if (edge.shown) edge.shown.pt = lerp3(edge.shown.a, edge.shown.b, isMiddle ? 0.5 : (lo + hi) / 2);
    }
    // An old crease running into the edge is a natural place to pinch it
    if (corner && corner.kind === 'vertex') {
      const L = Math.hypot(edge.b.x - edge.a.x, edge.b.y - edge.a.y) || 1;
      const off = Math.abs((corner.x - edge.a.x) * (edge.b.y - edge.a.y) - (corner.y - edge.a.y) * (edge.b.x - edge.a.x)) / L;
      const near = Math.hypot(corner.x - edge.pt.x, corner.y - edge.pt.y);
      if (off < 0.005 && near < Math.min(0.12, L * 0.2)) edge.pt = v3(corner.x, corner.y, corner.z || 0);
    }
    return { pt: edge.pt, snap: null, face: edge.face, layer: edge.layer, edge };
  }

  /** Hovered edge plus the direction its sheet lies in, so the lifted lip curls the right way. */
  function describeHoverEdge({ edge, layer, ...grab }) {
    const { a, b, pt, face } = edge.shown || { ...edge, pt: grab.pt, face: grab.face };
    const L = Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0)) || 1;
    const u = v3((b.x - a.x) / L, (b.y - a.y) / L, ((b.z || 0) - (a.z || 0)) / L);
    const toFace = face ? sub(middleOf(face), pt) : v3(0, 0, 0);
    const k = dot(toFace, u);
    const inwardDir = norm(v3(toFace.x - u.x * k, toFace.y - u.y * k, toFace.z - u.z * k));
    return { a, b, pt, layer, inwardDir };
  }

  /** A flap that swings freely on its crease, 0..180 deg, from exactly where it is held. */
  function hingeAt(uv, compiled, maxDeg, startDeg, hint = null) {
    const path = sampleMaterialPath((k) => compiled.evaluate(0, { progress: k, bend: false }).faces, uv, 36);
    if (!path || path.travel < 0.12) return null;
    return { path, compiled, hint, maxDeg, startDeg, t0: startDeg / maxDeg, t: startDeg / maxDeg, still: { x: 0, y: 0, at: 0, trail: [] } };
  }

  /** The hinge of the fold just made. */
  function buildDragHinge(uv) {
    const info = getLastEditableFoldStep();
    const hint = state.compiledPlanar?.topUnfoldHint;
    if (!uv || !info || !hint || hint.step !== info.step) return null;
    if (info.step.type !== 'valley' && info.step.type !== 'mountain') return null;
    const steps = state.compiledPlanar.compiledSteps;
    let compiled = steps[info.index];
    let maxDeg = info.deg;
    if (maxDeg < 180) {
      const base = info.index > 0 ? steps[info.index - 1].endState : state.compiledPlanar.initState;
      const full = compilePlanarStep(base, { ...info.step, angleDeg: 180 });
      if (!full.blocked) { compiled = full; maxDeg = 180; }
      else if (hint.swing?.maxDeg > maxDeg) { compiled = hint.swing; maxDeg = compiled.maxDeg; }
    }
    return hingeAt(uv, compiled, maxDeg, info.deg);
  }

  // ---- One sheet out of a stack: every corner or edge lying in the same spot gets a handle ----
  const FAN_MOST = 6;

  /** What it takes to hold sheet `n` (0 = the one in front) of the stack under `grab`. */
  function grabSheet(grab, unit, n) {
    const faces = state.compiledPlanar.finalState.faces;
    const edge = unit.edge ? { ...unit.edge, pt: grab.pt, face: faces[unit.face] } : null;
    return {
      pt: grab.pt, face: faces[unit.face], layer: unit.layer,
      snap: grab.snap || (edge ? null : { ...grab.pt, kind: 'vertex', minLayer: unit.layer, maxLayer: unit.layer }),
      edge,
      picked: describePicked(faces, unit.face, n),
    };
  }

  /** Sheet `n` of a stack: its faces, the paper in front of it and which creases it opens alone. */
  function describePicked(faces, face, n) {
    const { sheet, covers } = sheetAndCovers(faces, face, isViewingBackSide() ? -1 : 1);
    return { n, sheet, veil: covers.map(i => faces[i].uvs), alone: new Map() };
  }

  /** The sheets that can be told apart where the hand is about to pinch, or null if there is just one. */
  function stackUnder(grab) {
    // (a mirrored fold also moves the other half, which is not in the hand)
    if (!grab?.pt || state.freeMirror || state.playing || state.playPos < state.freeSteps.length) return null;
    const units = listSheetsAt(state.compiledPlanar.finalState.faces, grab.pt, isViewingBackSide() ? -1 : 1);
    return units.length < 2 ? null : units.map((u, n) => ({ ...u, n }));
  }

  /**
   * A handle for every sheet beside the spot. There is not room for all of a thick stack: then it is some of
   * them, starting with sheet `from`, and the one at the very back; one handle more goes on to the next ones.
   */
  function openSheetFan(grab, units, pinned, from = 0) {
    const rect = canvas.getBoundingClientRect(), w = rect.width, h = rect.height;
    const faces = state.compiledPlanar.finalState.faces;
    const finger = withFinger();
    const r = finger ? 18 : 14, gap = finger ? 8 : 5;
    const scr = (p) => projectPoint(worldToCamera(p, lastCam), w, h);
    const at = scr(grab.pt);
    const back = units.length - 1, isThick = back >= FAN_MOST, to = isThick ? Math.min(back, from + FAN_MOST - 1) : back;
    // Flaps meeting from different sides show their handles on themselves, a real stack beside it
    const groups = [], shown = [...units.slice(from, to), units[back]];
    for (const u of shown) {
      const c = scr(middleOf(faces[u.face]));
      const dir = Math.atan2(c.y - at.y, c.x - at.x);
      const near = groups.find(g => Math.abs(Math.atan2(Math.sin(dir - g.dir), Math.cos(dir - g.dir))) < 0.6);
      if (near) near.units.push(u); else groups.push({ dir, units: [u] });
    }
    const spread = (items, middle) => {
      const step = Math.min((finger ? 40 : 38) * Math.PI / 180, items.length > 1 ? (175 * Math.PI) / 180 / (items.length - 1) : 1);
      const R = Math.max(finger ? 62 : 50, (2 * r + gap) / (2 * Math.sin(step / 2)));
      // From left to right, or from the top down
      const way = Math.cos(middle + Math.PI / 2) + 0.2 * Math.sin(middle + Math.PI / 2) > 0 ? 1 : -1;
      return items.map((it, i) => {
        const a = middle + way * step * (i - (items.length - 1) / 2);
        return { ...it, dx: Math.cos(a) * R, dy: Math.sin(a) * R };
      });
    };
    // Free to press: over the paper's stage, with room for a finger before the next button begins
    const room = r + (finger ? 16 : 4);
    const beside = [0, 1, 2, 3, 4, 5, 6, 7].map(i => [room * Math.cos((i * Math.PI) / 4), room * Math.sin((i * Math.PI) / 4)]);
    // (the handle on the paper that opens its pocket, too)
    const pull = lastCam.pullHandleRect;
    const isOnPull = (it) => !!pull && Math.abs(at.x + it.dx - pull.x - pull.w / 2) < pull.w / 2 + r && Math.abs(at.y + it.dy - pull.y - pull.h / 2) < pull.h / 2 + r;
    const free = (items) => items.filter((it) => {
      const x = at.x + it.dx, y = at.y + it.dy;
      const under = (dx, dy) => document.elementFromPoint(rect.left + x + dx, rect.top + y + dy);
      return x > r + 4 && y > r + 4 && x < w - r - 4 && y < h - r - 4 && !isOnPull(it)
        && under(0, 0) === canvas && beside.every(([dx, dy]) => [canvas, null].includes(under(dx, dy)));
    }).length;
    let items;
    if (groups.length > 1) {
      if (isThick) groups.reduce((m, g) => (g.units.length < m.units.length ? g : m)).units.push({ n: 'more' });
      items = groups.flatMap(g => g.units.map((u, i) => {
        const R = (finger ? 56 : 46) + i * (2 * r + gap);
        return { n: u.n, dx: Math.cos(g.dir) * R, dy: Math.sin(g.dir) * R };
      }));
    } else {
      const all = [...shown.map(u => ({ n: u.n })), { n: 'all' }];
      if (isThick) all.splice(-2, 0, { n: 'more' });
      // Outwards, or turned as little as it takes to keep clear of every button
      const outward = groups[0].dir + Math.PI;
      let most = -1;
      for (let i = 0; i < 18 && most < all.length; i++) {
        const fan = spread(all, outward + (i % 2 ? 0.35 : -0.35) * Math.ceil(i / 2)), n = free(fan);
        if (n > most) [items, most] = [fan, n];
      }
    }
    const had = state.sheetFan;
    state.sheetFan = {
      grab, units, items, r, pinned, hover: null, selected: had?.grab === grab ? had.selected : null, next: to < back ? to : 0,
      base: state.compiledPlanar, k: had ? had.k : 0, leftAt: 0, overPull: had?.overPull || items.some(isOnPull),
    };
    fanWait = null;
    if (!had) { paperAudio.snapTick(); triggerHaptic(5); }
    updateFreeBanner();
  }

  function closeSheetFan() {
    fanWait = null;
    if (!state.sheetFan) return;
    state.sheetFan = null;
    updateFreeBanner();
  }

  /** The handle under the pointer. */
  function fanItemAt(x, y, w, h) {
    const fan = state.sheetFan;
    if (!fan || !lastCam) return null;
    const at = projectPoint(worldToCamera(fan.grab.pt, lastCam), w, h);
    let best = null;
    for (const it of fan.items) {
      const d = Math.hypot(x - at.x - it.dx, y - at.y - it.dy);
      if (d < fan.r + (withFinger() ? 7 : 5) && (!best || d < best.d)) best = { d, it };
    }
    return best?.it || null;
  }

  function grabFromFan(n) {
    const { grab, units } = state.sheetFan;
    return n === 'all' ? grab : grabSheet(grab, units.find(u => u.n === n), n);
  }

  /** The chosen sheet stays chosen: pinching any of its corners or edges takes just that sheet. */
  function preferPicked(grab) {
    const picked = state.sheetFan?.selected;
    if (!grab || !picked) return null;
    if (picked === 'all') return Math.hypot(grab.pt.x - state.sheetFan.grab.pt.x, grab.pt.y - state.sheetFan.grab.pt.y) < 0.05 ? 'all' : null;
    const unit = stackUnder(grab)?.find(u => picked.picked.sheet.includes(u.face));
    return unit ? grabSheet(grab, unit, unit.n) : null;
  }

  function pickSheet(n) {
    const fan = state.sheetFan;
    const same = fan.selected && (fan.selected === n || fan.selected.picked?.n === n);
    fan.selected = same ? null : n === 'all' ? 'all' : grabFromFan(n);
    fan.pinned = true;
    paperAudio.snapTick();
    triggerHaptic(8);
    updateFreeBanner();
  }

  /** The pointer moves over the paper with no button down. Returns true on top of a handle. */
  function hoverSheetFan(x, y, w, h, grab) {
    const fan = state.sheetFan;
    const it = fanItemAt(x, y, w, h);
    if (fan) {
      const was = fan.hover;
      fan.hover = it ? it.n : null;
      if (was !== fan.hover) updateFreeBanner();
      const at = projectPoint(worldToCamera(fan.grab.pt, lastCam), w, h);
      const far = Math.max(...fan.items.map(q => Math.hypot(q.dx, q.dy))) + fan.r + 16;
      const near = Math.hypot(x - at.x, y - at.y) < far;
      fan.leftAt = near ? 0 : fan.leftAt || performance.now();
      if (it) { fanWait = null; return true; }
      if (fan.pinned || (grab && Math.hypot(grab.pt.x - fan.grab.pt.x, grab.pt.y - fan.grab.pt.y) < (grab.snap ? 0.03 : 0.3))) return false;
    }
    if (!grab) { fanWait = null; return false; }
    const still = fanWait && (grab.snap
      ? fanWait.grab.snap && Math.hypot(grab.pt.x - fanWait.grab.pt.x, grab.pt.y - fanWait.grab.pt.y) < 0.01
      : !fanWait.grab.snap && Math.hypot(x - fanWait.x, y - fanWait.y) < 4);
    if (!still) fanWait = { grab, x, y, at: performance.now() + (grab.snap ? 220 : 450) };
    return false;
  }

  function stepSheetFan(dt, now) {
    if (fanWait && now >= fanWait.at) {
      const { grab } = fanWait;
      fanWait = null;
      const units = activePointers.size === 0 && isHandMode() && state.mode === 'free' ? stackUnder(grab) : null;
      if (units) openSheetFan(grab, units, false);
    }
    const fan = state.sheetFan;
    if (fan) {
      if (fan.base !== state.compiledPlanar || state.freeMirror || !isHandMode() || state.mode !== 'free' || state.playing
        || (!fan.pinned && fan.leftAt && now - fan.leftAt > 260)) closeSheetFan();
      else fan.k += (1 - fan.k) * (1 - Math.exp(-dt * 16));
    }
    // Paper in front of the sheet in question turns sheer, and solid again afterwards
    const n = fan?.hover;
    let veil = state.dragFoldActive ? (state.dragScopeMode === 'all' ? null : state.dragPicked?.veil)
      : typeof n === 'number' ? grabFromFanCached(n).picked.veil
        : n === 'all' ? null : state.sheetFan?.selected?.picked?.veil || veilOfPlayedStep();
    if (state.dragFoldActive && veil?.length) state.sheerUntil = now + 700; // long enough to see where it went
    else if (!veil?.length && now < state.sheerUntil) veil = state.sheer?.uvs;
    if (veil?.length) state.sheer = { uvs: veil, k: state.sheer?.k || 0 };
    if (state.sheer) {
      state.sheer.k += ((veil?.length ? 1 : 0) - state.sheer.k) * (1 - Math.exp(-dt * 14));
      if (!veil?.length && state.sheer.k < 0.03) state.sheer = null;
    }
  }

  /** While a fold that slides in between other sheets is played back, those in front turn sheer too. */
  function veilOfPlayedStep() {
    const i = Math.floor(state.playPos), k = state.playPos - i;
    const step = state.freeSteps[i], compiled = state.compiledPlanar?.compiledSteps?.[i];
    if (state.mode !== 'free' || !(k > 0.02 && k < 0.98) || !step?.heldUV || !compiled || compiled.blocked) return null;
    if (step.type !== 'valley' && step.type !== 'mountain') return null;
    const sign = step.type === 'mountain' ? -1 : 1;
    if (sign !== (isViewingBackSide() ? -1 : 1)) return null;
    if (!stepVeils.has(compiled)) {
      // (what lies in front of the paper that moves, where it sets out from or where it goes)
      const hiding = [0, 1].flatMap(progress => {
        const { faces } = compiled.evaluate(progress, { progress, bend: false }), goes = faces.filter(f => f.moving);
        return faces.filter(g => !g.moving && goes.some(f => ((g.layer || 0) - (f.layer || 0)) * sign > 0.05 && sheetsOverlap(f.pts, g.pts)));
      });
      stepVeils.set(compiled, hiding.map(f => f.uvs));
    }
    return stepVeils.get(compiled);
  }

  function grabFromFanCached(n) {
    const fan = state.sheetFan;
    fan.cache ||= new Map();
    if (!fan.cache.has(n)) fan.cache.set(n, grabFromFan(n));
    return fan.cache.get(n);
  }

  /** What the renderer needs to draw the handles and the sheet they stand for. */
  function sheetFanView() {
    const fan = state.sheetFan;
    if (!fan || fan.base !== state.compiledPlanar) return null;
    const faces = fan.base.finalState.faces;
    const chosen = fan.selected === 'all' ? 'all' : fan.selected?.picked.n;
    const on = fan.hover ?? chosen ?? null;
    const side = (u) => (polyNormal(faces[u.face].pts).z * (isViewingBackSide() ? -1 : 1) >= 0 ? state.frontColor : state.backColor);
    let sheet = null;
    if (typeof on === 'number') {
      const own = (fan.hover === null ? fan.selected : grabFromFanCached(on)).picked.sheet.map(i => faces[i]);
      const rim = own.flatMap(f => f.pts.flatMap((a, i) => {
        const j = (i + 1) % f.pts.length, u = f.uvs[i], w = f.uvs[j];
        const mid = { u: (u.u + w.u) / 2, v: (u.v + w.v) / 2 };
        return own.some(g => g !== f && materialPointAt([g], mid, 2e-3)) ? [] : [[a, f.pts[j]]];
      }));
      sheet = { faces: own.map(f => f.pts), rim };
    }
    return {
      pt: fan.grab.pt, k: fan.k, r: fan.r, sheet,
      items: fan.items.map(it => ({
        dx: it.dx, dy: it.dy, on: it.n === on,
        text: it.n === 'all' ? t('sheetFanAll') : it.n === 'more' ? '\u22EF' : String(it.n + 1),
        fill: typeof it.n !== 'number' ? (state.isDark ? '#3a3742' : '#ffffff') : side(fan.units.find(u => u.n === it.n)),
      })),
    };
  }

  /** The points of the folded paper a corner can be taken to: those that can be seen. */
  function pointsInSight(faces) {
    const viewSign = isViewingBackSide() ? -1 : 1, isCovered = coverTest(faces, viewSign), hair = 0.004;
    const isMiddle = (p, a, b) => Math.hypot((a.x + b.x) / 2 - p.x, (a.y + b.y) / 2 - p.y) < 0.012;
    // (the middle of an old crease is hard to see, unlike that of an edge)
    const isFaint = (p) => {
      const on = p.kind === 'midpoint' ? faces.filter(f => f.pts.some((a, i) => isMiddle(p, a, f.pts[(i + 1) % f.pts.length]))) : [];
      return on.length > 1 && on.every(f => on.some(g => g !== f && Math.abs((g.layer || 0) - (f.layer || 0)) < 0.05));
    };
    return state.snapPoints.filter((p) => {
      const layer = (viewSign > 0 ? p.maxLayer : p.minLayer) ?? 0;
      return [[hair, hair], [hair, -hair], [-hair, hair], [-hair, -hair]].some(([dx, dy]) => !isCovered(p.x + dx, p.y + dy, layer));
    }).map(p => (isFaint(p) ? { ...p, isFaint: true } : p));
  }

  /** The plain folds made so far, the latest first, each with the paper as it lay before; `isRaised`: of a flap that stood or leaned. */
  function foldsSoFar(most = 6) {
    const { initState, compiledSteps } = state.compiledPlanar, out = [];
    for (let i = compiledSteps.length - 1; i >= 0 && out.length < most; i--) {
      const { step } = compiledSteps[i], { faces } = i ? compiledSteps[i - 1].endState : initState;
      // (several made at once count one by one, and those repeated behind are made at once as well)
      for (const { type, foldType, p1, p2, side, angleDeg = 180, heldUV, planeNormal } of (step.type === 'multiFold' || step.behind) && step.folds || [step]) {
        if (!['valley', 'mountain', 'precrease'].includes(foldType || type) || !p1 || !p2 || angleDeg < 170) continue;
        out.push({ faces, p1: v3(...p1), p2: v3(...p2), side, heldUV, isRaised: !!planeNormal, from: heldUV && materialPointAt(faces, { u: heldUV[0], v: heldUV[1] }) });
      }
    }
    return out;
  }

  /** Where the paper held here lines up exactly: with other edges, with old creases and marks, or like its twin. */
  function findLandings(faces, grab) {
    const { pt, face, edge, isRaised } = grab, places = findLinedUp(faces, grab);
    if (face) {
      const reach = (withFinger() ? 32 : 22) / paperPixelScale(pt, lastDragW, lastDragH), lines = collectFlatPaperLines(faces, { viewSign: isViewingBackSide() ? -1 : 1 });
      const isKnown = (at) => places.some(q => Math.hypot(q.x - at.x, q.y - at.y) < 0.012);
      for (const at of wholeEdgeLandings(pt, flapOf(faces, face), lines, reach)) if (!isKnown(at)) places.push(at);
      // Turned over like the page of a book a flap lies flat again beside the ridge it hangs on, also where the paper ends there
      const { u, v } = uvPolyCentroid(face.uvs);
      for (const { a, d, ends } of ridgesOfSheet(faces, [u, v])) {
        const off = (pt.x - a.x) * -d.y + (pt.y - a.y) * d.x, at = { x: pt.x + 2 * off * d.y, y: pt.y - 2 * off * d.x };
        if (Math.abs(off) > 0.08 && ends.length > 1 && !isKnown(at)) places.push({ kind: 'scar', ...at, line: { a: ends[0], b: ends[1] } });
      }
    }
    if (face?.uvs && !state.freeMirror) {
      const done = foldsSoFar(), { width = 2, height = 2 } = state.freePaper || {};
      const onSheet = twinsOnSheet(pt, face, isRaised ? done : done.filter(d => d.isRaised), { edge, square: Math.abs(width - height) < 1e-6 });
      for (const twin of [...(isRaised ? [] : twinCreases(pt, face, done.filter(d => !d.isRaised), edge)), ...onSheet]) {
        const fold = clipCreaseToPaper({ p1: twin.a, p2: twin.b }, faces);
        const L = Math.hypot(twin.b.x - twin.a.x, twin.b.y - twin.a.y), nx = -(twin.b.y - twin.a.y) / L, ny = (twin.b.x - twin.a.x) / L;
        const off = (pt.x - twin.a.x) * nx + (pt.y - twin.a.y) * ny, x = pt.x - 2 * off * nx, y = pt.y - 2 * off * ny;
        if (!fold || Math.abs(off) < 0.04) continue;
        const known = places.find(q => Math.hypot(q.x - x, q.y - y) < 0.012);
        if (known) known.isTwin = true; // it lines up there, and it would match what was folded before
        else places.push({ kind: 'twin', x, y, line: { a: fold.p1, b: fold.p2 } });
      }
    }
    if (!state.freeMirror) {
      const pieces = [faces, face ? flapOf(faces, face) : []], placeAt = (at, r = 0.012) => places.find(q => Math.hypot(q.x - at.x, q.y - at.y) < r);
      for (const at of halvingSpots(pt, pieces)) {
        const known = placeAt(at);
        if (known) known.isHalf = true;
      }
      // (a line that is only imagined does not count close to a place that can be seen)
      for (const at of edge ? [] : landingsOnMiddle(pt, pieces)) if (!placeAt(at, 0.1)) places.push({ kind: 'center', ...at });
    }
    return places;
  }

  /** The flat pieces that hang together with this one, across the creases that lie open in it. */
  function flapOf(faces, face) {
    const { u, v } = uvPolyCentroid(face.uvs), idx = findHeldFace(faces, [u, v]);
    return idx < 0 ? [] : sheetAndCovers(faces, idx).sheet.map(i => faces[i]);
  }

  /** Where the sheet in the hand runs on over the end of others behind it, alongside one of these edges. */
  function feltAlong(faces, face, edges) {
    const sheet = face ? flapOf(faces, face) : [], viewSign = isViewingBackSide() ? -1 : 1;
    return sheet.length ? edges.flatMap(edge => endsBehind(faces, sheet, edge, viewSign)) : [];
  }

  function findLinedUp(faces, { pt, face, edge }) {
    const lines = collectFlatPaperLines(faces, { viewSign: isViewingBackSide() ? -1 : 1 });
    // (the end of the last pleat is no crease, though one folds along it)
    const named = (places, edges) => {
      const isEnd = places.some(q => q.kind === 'scar') ? pleatEnds(faces, edges) : null;
      return isEnd ? places.map(q => (q.kind === 'scar' && isEnd(q.line) ? { ...q, name: 'pleat' } : q)) : places;
    };
    if (edge) {
      const { center, radius } = computePaperBounds(faces), isPlain = !state.compiledPlanar.activeFoldCount;
      if (state.freeMirror || isPlain) {
        lines.push(middleLineAlong(edge, center, radius * 0.7), ...(isPlain ? [] : feltAlong(faces, face, [edge])));
        if (!state.freeMirror) lines.push(thirdLineAlong(edge, center, radius * 0.7));
        const all = named(computeHandAlignTargets(pt, [{ a: edge.a, b: edge.b }], lines), [edge]), pleats = all.filter(q => (q.name || q.kind) === 'pleat');
        // (one goes on pleating as before, also where that is nearly the middle)
        return all.filter(q => q.kind !== 'center' || !pleats.some(o => Math.hypot(o.x - q.x, o.y - q.y) < 0.1));
      }
      lines.push(...feltAlong(faces, face, [edge]));
      // Folded paper has a middle, too, as a whole and flap by flap, unless there is a line to see right beside it
      lines.push(...middlesAlong(edge, [faces, face ? flapOf(faces, face) : []], radius * 0.7));
      const all = computeHandAlignTargets(pt, [{ a: edge.a, b: edge.b }], lines), u = norm(sub(edge.b, edge.a));
      const isFelt = (q) => q.kind === 'pleat' || q.kind === 'wrap', over = all.filter(o => o.kind !== 'center' && Math.abs((o.x - pt.x) * u.x + (o.y - pt.y) * u.y) < 0.02);
      const near = (q, list) => Math.min(Infinity, ...list.map(o => Math.hypot(o.x - q.x, o.y - q.y))), seen = over.filter(q => !isFelt(q)), sure = over.filter(q => !isFelt(q) || near(q, seen) >= 0.1);
      return named(all.filter(q => (q.kind === 'center' ? near(q, sure) >= 0.1 : !isFelt(q) || sure.includes(q))).map(q => (q.kind === 'center' && near(q, sure) < 0.3 ? { ...q, doubt: 2.5 } : q)), [edge]);
    }
    // The sheet in the hand comes first, then the other sheets whose edges run into the same corner
    const sheet = face ? flapOf(faces, face) : [];
    const held = edgesMeetingAt(sheet, pt);
    lines.push(...cornerHalves(sheet, pt, held), ...feltAlong(faces, face, held).filter(T => T.kind === 'pleat'));
    for (const f of [...sheet, ...faces]) {
      f.pts.forEach((a, i) => {
        const b = f.pts[(i + 1) % f.pts.length];
        const at = (p) => Math.hypot(p.x - pt.x, p.y - pt.y);
        if (Math.min(at(a), at(b)) > 0.01 || isMereSeam(f, i)) return;
        const far = at(a) > at(b) ? a : b;
        if (!held.some(e => Math.min(Math.hypot(e.a.x - far.x, e.a.y - far.y), Math.hypot(e.b.x - far.x, e.b.y - far.y)) < 0.01)) held.push({ a, b });
      });
    }
    // (a line that is only imagined does not count close to one that can be seen)
    const all = computeHandAlignTargets(pt, held, lines, marksAcross(sheet, pt, state.compiledPlanar.finalState.cuts)), seen = all.filter(q => q.kind === 'edge' || q.kind === 'scar');
    const places = named(all.filter(q => (q.kind !== 'half' && q.kind !== 'pleat') || !seen.some(o => Math.hypot(o.x - q.x, o.y - q.y) < (q.kind === 'half' ? 0.16 : 0.1))), held);
    const slants = slantLandings(pt, state.dragRefAngle, lines).filter(q => !places.some(o => Math.hypot(o.x - q.x, o.y - q.y) < 0.02));
    return [...places, ...slants];
  }

  /** Called right after a drag starts in hand mode: work out everything this grip can do. */
  function armHandGrip(grab) {
    const faces = state.compiledPlanar.finalState.faces;
    state.dragByEdge = !!grab.edge;
    state.dragHeldEdge = grab.edge || null;
    state.dragInside = !!grab.inside;
    if (!grab.snap) state.dragPickedLayer = grab.layer;
    if (grab.edge) {
      state.dragRefAngle = Math.atan2(grab.edge.b.y - grab.edge.a.y, grab.edge.b.x - grab.edge.a.x);
    }
    state.dragAlignTargets = findLandings(faces, grab);
    state.dragPoints = pointsInSight(faces);

    state.dragPicked = grab.picked || null;
    if (grab.face) armGrips(grab.face, grab.pt, grab.edge);
    if (grab.picked) state.dragGrips = null; // chosen on purpose: the direction of the pull has no say in it
    state.dragLegs = grab.edge || grab.inside || grab.picked || !grab.face ? null : legsAt(faces, grab);
  }

  /** The bodies of paper beside the held one that end in the same tip, the ones in sight first. */
  function legsAt(faces, { pt, face }) {
    const ends = bodiesAtTip(faces, pt), viewSign = isViewingBackSide() ? -1 : 1, on = uvPolyCentroid(face.uvs);
    const others = ends ? bodiesBeside(ends, findHeldFace(faces, [on.u, on.v])) : [];
    if (!others.length) return null;
    for (const b of others) b.top = b.sheets.map(i => faces[i]).reduce((a, f) => (((f.layer ?? 0) - (a.layer ?? 0)) * viewSign > 0 ? f : a));
    others.sort((a, b) => (b.top.layer - a.top.layer) * viewSign);
    return { mid: ends.mid, others, own: null, taken: null, also: [] };
  }

  /** The corner goes on right under the finger: only which of two legs was pressed still counts. */
  function keepPressed() {
    if (state.dragLegs) state.dragLegs.press ||= state.dragPressPt;
  }

  /**
   * Two legs hang down side by side: the hand takes the one to whose side it goes, and both when it
   * goes straight between them, unless it has clearly taken hold of one. Only where it goes counts,
   * not which way it came. Returns whether it holds another one now.
   */
  function chooseLeg(dx, dy) {
    const { dragLegs: legs, dragStart: S } = state, L = Math.hypot(dx, dy), P = state.dragPressPt || legs?.press;
    if (!legs || L < 0.04) return false;
    const turned = (x, y) => { const a = Math.atan2(y, x) - legs.mid; return Math.atan2(Math.sin(a), Math.cos(a)); };
    const way = turned(dx, dy), press = P ? sub(P, S) : v3(0, 0, 0), pressed = Math.hypot(press.x, press.y) * paperPixelScale(S, lastDragW, lastDragH);
    const straight = (10 * Math.PI) / 180;
    const passed = legs.others.filter(b => Math.abs(way) < 1.75 && (way - b.parts) * b.side > straight);
    const next = passed.find(b => passed.every(o => (b.parts - o.parts) * b.side >= 0)) || null;
    const isBoth = (b) => Math.abs(way - b.parts) <= straight && Math.sin(turned(press.x, press.y) - b.parts) * -b.side * pressed <= (withFinger() ? 15 : 9);
    const also = next ? [] : legs.others.filter(isBoth).flatMap(b => b.sheets);
    if (String(also) !== String(legs.also)) state.dragSheets = state.dragPlies = null;
    legs.also = also;
    if (next === legs.taken) return !!next;
    const { faces } = state.compiledPlanar.finalState;
    if (!legs.taken) legs.own = { uv: state.dragPickedFaceUV, at: state.dragHeldSpot, c: state.dragPickedFaceCentroid, layer: state.dragPickedLayer };
    const grip = next ? describeGrip(next.top, S) : legs.own;
    if (!grip?.uv) return false;
    legs.taken = next;
    takeGrip(grip);
    if (state.dragMotion === 'fold') state.dragSoft = null;
    state.dragSheets = state.dragPlies = null;
    if (state.dragAlignTargets) state.dragAlignTargets = findLandings(faces, { pt: S, face: faces[findHeldFace(faces, [grip.uv.u, grip.uv.v])] });
    return !!next;
  }

  /** A sheet that was picked on purpose only opens if nothing else has to open along with it. */
  function opensWithoutOthers(hint) {
    const { sheet: own, alone } = state.dragPicked || {};
    if (!own || !hint) return true;
    if (!alone.has(hint)) {
      alone.set(hint, !state.compiledPlanar.finalState.faces.some((f, i) => !own.includes(i) && isInSheets(hint.movingUVs, uvPolyCentroid(f.uvs))));
    }
    return alone.get(hint);
  }

  /** Is this spot of the paper on one of these pieces (both in sheet coordinates)? */
  function isInSheets(polys, q) {
    return (polys || []).some(poly => materialPointAt([{ uvs: poly, pts: poly.map(c => v3(c.u, c.v, 0)) }], q, 1e-6));
  }

  /** This flap held at `pt`: a spot just inside the pinched one, so it clearly belongs to it. */
  function describeGrip(f, pt, edge = null) {
    const along = edge && norm(sub(edge.b, edge.a)), c = middleOf(f), way = sub(c, pt);
    const uv = materialUVOnFace(f, add(pt, scale(sub(polyCentroid(f.pts), pt), 0.03)));
    return uv ? { uv, at: materialUVOnFace(f, pt), c, into: along ? sub(way, scale(along, dot(way, along))) : way, layer: f.layer ?? 0, edge } : null;
  }

  /** Remember which flap is held, plus the others that share its corner, or meet it all along the pinched edge. */
  function armGrips(face, pt, edge = null) {
    const describe = (f) => describeGrip(f, pt, edge);
    const meets = (f) => f.pts.some((p, i) => {
      const d = edge ? sub(f.pts[(i + 1) % f.pts.length], p) : v3(0, 0, 0);
      const off = sub(add(p, scale(d, Math.max(0, Math.min(1, dot(sub(pt, p), d) / (dot(d, d) || 1))))), pt);
      return Math.hypot(off.x, off.y, off.z || 0) < 0.012;
    });
    const first = describe(face);
    if (!first) return;
    state.dragGrips = [first];
    const { faces } = state.compiledPlanar.finalState, isCovered = coverTest(faces, isViewingBackSide() ? -1 : 1), known = new Set(piecesOf(faces, face));
    // (it does not have to lie as high as the one in the hand, but it has to show right there)
    const isSeen = (f, { into }) => Math.abs(polyNormal(f.pts).z) > 0.98 && showsBeside(f, pt, into, isCovered);
    for (const f of faces) {
      if (!meets(f) || (known.has(f) && f !== face)) continue;
      const g = describe(f);
      if (!g || Math.hypot(g.uv.u - first.uv.u, g.uv.v - first.uv.v) <= 1e-3) continue;
      if (Math.abs(g.layer - first.layer) > 0.55 && !isSeen(f, g)) continue;
      state.dragGrips.push(g);
      for (const piece of piecesOf(faces, f)) known.add(piece);
    }
    takeGrip(first);
  }

  /** Where the hand has gone on the table since it came down, mostly a little beside the spot it holds. */
  function wayOfHand(sx, sy, w, h) {
    const [from, to] = [[dragStartX, dragStartY], [sx, sy]].map(([x, y]) => screenToPlane(x, y, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1)));
    return from && to ? sub(to, from) : v3(0, 0, 0);
  }

  /** Where several flaps meet, can the hand still take another one? It has hardly moved yet. */
  const isGripOpen = ({ x, y }) => state.dragGrips?.length > 1 && Math.hypot(x, y) < 0.04;

  /** Where several flaps meet, the first pull shows which of them is meant. */
  function chooseGrip({ x: dx, y: dy }) {
    const grips = state.dragGrips || [];
    const L = Math.hypot(dx, dy);
    if (grips.length < 2 || isGripOpen({ x: dx, y: dy })) return;
    // (straight into its paper, or the way it opens)
    const along = ({ x, y }) => (x * dx + y * dy) / (L * (Math.hypot(x, y) || 1)), ahead = (g) => Math.max(...[g.into, ...(g.opens ||= waysOpen(g.uv))].map(along));
    const cur = grips.find(g => g.uv === state.dragPickedFaceUV) || grips[0];
    const best = grips.reduce((m, g) => (ahead(g) > ahead(m) ? g : m), cur);
    // (the finger may have come down just beside the flap that lies straight ahead; and away from all of them the one just folded is pushed on)
    if (ahead(best) <= Math.max(state.dragSoft ? 0 : -1, ahead(cur) + (ahead(cur) > 0.3 ? 0.45 : 0.1))) return;
    takeGrip(best);
    const faces = state.compiledPlanar.finalState.faces;
    if (state.dragAlignTargets) state.dragAlignTargets = findLandings(faces, { pt: state.dragStart, face: faces[findHeldFace(faces, [best.uv.u, best.uv.v])], edge: best.edge });
  }

  function takeGrip({ uv, at, c, layer }) {
    state.dragPickedFaceCentroid = { x: c.x, y: c.y };
    state.dragPickedFaceUV = uv;
    state.dragHeldSpot = at;
    state.dragPickedLayer = layer;
    // (the flap held before may have begun to swing)
    Object.assign(state, { dragHinge: null, dragHingeActive: false, dragHingeHeld: false, dragGrabPairs: null, dragWayBack: null, dragSoft: null, dragBack: null });
    if (!isHandMode() || state.handFlapAction === 'crease') return;
    const { hinge, pairs, back } = openingsAt(uv);
    // (a flap taken by its face can only be opened: at a closed tip as well)
    Object.assign(state, { dragHinge: hinge, dragGrabPairs: back && state.dragInside ? [...pairs, back] : pairs, dragWayBack: state.dragInside ? null : back });
    const isPlain = ['valley', 'mountain'].includes(state.freeTool) && state.freeAngle === 180 && !state.dragShiftFlip;
    state.dragSoft = isPlain && !state.dragReopened ? softFoldAt(uv) : null;
  }

  /** The folds that can be opened. With "mirror" on, what was folded on both halves at once opens or stands up on both as well. */
  function openHints() {
    const { unfoldHints = [], wholeUnfoldHints = [] } = state.compiledPlanar;
    if (!state.freeMirror) return unfoldHints;
    const both = (hint) => Number.isInteger(hint.subFoldIdx) && (isPairOfFolds(hint.step) || hint.step.behind) && wholeUnfoldHints.find(q => q.foldId === hint.foldId && q.isAlike);
    return [...new Set(unfoldHints.map(hint => both(hint) || hint))];
  }

  /** The ways the paper opens at this spot: swinging on the last crease, or on older ones. */
  function openingsAt(uv, whole = isWholeStackGrip()) {
    let hinge = whole || !opensWithoutOthers(state.compiledPlanar.topUnfoldHint) ? null : buildDragHinge(uv);
    const last = !!hinge, pairs = [];
    let back = null;
    for (const hint of openHints()) {
      if ((last || whole) && hint.isTop) continue;
      const at = (k) => materialPointAt(hint.evaluateUnfold(k, { progress: k, bend: false }).faces, uv, 1e-3);
      if (!isInSheets(hint.movingUVs, uv) || !opensWithoutOthers(hint)) continue;
      const folded = at(0), mid = at(0.5), unfolded = at(1);
      if (!folded || !mid || !unfolded) continue;
      const way = Math.hypot(folded.x - unfolded.x, folded.y - unfolded.y, folded.z - unfolded.z);
      // A flap folded earlier turns on its crease just the same
      const swing = !hinge && !whole && hint.swing, stands = swing && swing.deg < 165;
      const isClosed = !stands && way >= 0.12 && !comesOffThere(hint, folded, unfolded, way);
      if (swing && (hinge = hingeAt(uv, swing, swing.maxDeg, swing.deg, hint))) continue;
      if (isClosed && !whole) back ||= { hint, pair: { folded, mid, unfolded } };
      if (!stands && (way < 0.12 || isClosed)) continue;
      if (way >= 0.12) pairs.push({ hint, pair: { folded, mid, unfolded } });
    }
    return { hinge, pairs, back };
  }

  /** Which ways this spot goes when the paper is opened there. */
  function waysOpen(uv) {
    const { hinge, pairs } = openingsAt(uv), ways = pairs.map(({ pair }) => sub(pair.unfolded, pair.folded));
    if (hinge && !isStanding(hinge)) ways.push(sub(hinge.path.samples[0].p, hinge.path.samples[hinge.path.samples.length - 1].p));
    return ways;
  }

  /** Is this the flap that already swings on the hinge in the hand? */
  function isOnHinge({ foldId, subFoldIdx, isTop }) {
    const { dragHinge: hg } = state;
    return !!hg && (hg.hint ? hg.hint.foldId === foldId && hg.hint.subFoldIdx === subFoldIdx : isTop);
  }

  /**
   * The middle of the paper turns the whole sheet. But pulling a flap by its face the way it
   * opens lifts that flap: returns the grip then, and how far (deg) the pull is off that way.
   * A quick flick (`ms` it took so far) still turns the sheet over.
   */
  function flapOpenedBy(sx, sy, x, y, w, h, ms = null) {
    const pulled = Math.hypot(x - sx, y - sy);
    if (state.handFlapAction === 'crease' || (ms !== null && pulled / Math.max(1, ms) > 0.8) || state.playPos < state.freeSteps.length) return null;
    const face = pickFrontMostFaceAt(sx, sy);
    const pt = face && screenToPlane(sx, sy, w, h, lastCam, face.pts[0], polyNormal(face.pts));
    const uv = pt && materialUVOnFace(face, pt);
    if (!uv) return null;
    const { hinge, pairs, back } = openingsAt(uv);
    const toScr = (p) => projectPoint(worldToCamera(p, lastCam), w, h), home = toScr(pt);
    const askewOf = ({ mid, unfolded }) => {
      const end = toScr(unfolded);
      return Math.hypot(end.x - home.x, end.y - home.y) > (ms === null ? 20 : 40) ? askewOfSwing(home, toScr(mid), end, x - sx, y - sy) : 180;
    };
    const ways = [...pairs, ...(back ? [back] : [])].map(g => g.pair), on = hinge?.path.samples;
    if (hinge?.startDeg >= 168) ways.push({ mid: on[on.length >> 1].p, unfolded: on[0].p });
    const askew = Math.min(180, ...ways.map(askewOf));
    return askew < 50 ? { pt, snap: null, face, layer: face.layer ?? 0, inside: true, askew } : null;
  }

  /**
   * Pulling at a spot can only open a fold if the sheets part there. At a closed tip, where all
   * the paper around the finger goes along, it cannot.
   */
  function comesOffThere(hint, folded, unfolded, way) {
    const open = hint.evaluateUnfold(1, { progress: 1, bend: false }).faces;
    let others = 0;
    for (const f of state.compiledPlanar.finalState.faces) {
      if (!pointInPoly2D(folded.x, folded.y, f.pts)) continue;
      const uv = materialUVOnFace(f, folded);
      const to = uv && materialPointAt(open, uv, 1e-3);
      if (!to) continue;
      if (Math.hypot(to.x - unfolded.x, to.y - unfolded.y, to.z - unfolded.z) > way * 0.5) return true;
      others++;
    }
    return others < 2;
  }

  /** Holding first takes the whole stack: it is folded together, not peeled apart again. */
  function isWholeStackGrip() {
    return isHandMode() && state.dragScopeMode === 'all' && state.dragStackedCorner;
  }

  /** Swing the held flap along its real arc. Returns false when the hand is doing something else. */
  function updateHingeSwing(sx, sy, w, h) {
    const hg = state.dragHinge;
    const scr = projectHandPath(hg.path, lastCam, w, h), { x: ex, y: ey, from: start } = onSwingRoute(scr, sx, sy, w, h);
    const sag = handPathSag(scr);
    const reach = withFinger() ? 34 : 26;
    // Is the hand following the swing, or heading somewhere else?
    const hit = trackHandSwing(scr, ex, ey, start.x, start.y, state.dragHingeActive ? hg.arcT : hg.t0, hg.t0, reach);
    const home = scr[Math.round(hg.t0 * (scr.length - 1))];
    // (a sheet picked by its number is meant to be folded, unless it is clearly pulled open)
    const opened = openSpots(home, scr[0], w, h), ends = state.dragPicked ? opened : [...opened, scr[scr.length - 1]];
    // A flap that stands can be taken along through the air as well, whichever way that looks from here
    if (isStanding(hg) && hit.distPx < reach) ends.push(hit.held);
    const pull = readFlapPull({ home, ends, ...pullOfHand(sx, sy, w, h), was: state.dragHingeActive });
    const staysHome = () => {
      state.dragHingeActive = state.dragHingeHeld = false;
      hg.seen = hg.t0;
      return false;
    };
    const over = isPulledOverItself(sx, sy, w, h, pull, hit);
    if (over && state.dragMotion !== 'swing') {
      state.dragPullSure &&= over === 'surely';
      return staysHome();
    }
    if (over && hit.distPx > reach) { foldAsItLies(); return false; }
    state.dragPullSure &&= pull.sure;
    // Once the flap is clearly swinging it stays on its crease, until the hand has opened it or
    // goes where that crease cannot take the paper: then the same pull goes on as a new fold
    // (seen for the first time halfway across the table, it is far from where its tip would be in the air)
    const isNearIt = () => hit.distPx < reach * (state.dragHingeActive ? 2.1 : 1) + sag || swingRouteGap(scr, ex, ey) < reach * 0.5;
    const ok = state.dragMotion === 'swing' || (pull.opens && isNearIt());
    if (!ok) return staysHome();
    const now = performance.now();
    const { stoodUp: up } = hg;
    if (up && Math.hypot(sx - up.x, sy - up.y) > (withFinger() ? 12 : 8)) hg.stoodUp = null;
    const at = hg.stoodUp ? up.deg / hg.maxDeg : hg.maxDeg === 180 ? swingUnderHand(scr, ex, ey, hit.t, hg.t0) : hit.t;
    if (state.dragMotion === 'swing') {
      const deg = at * hg.maxDeg;
      const path = scr.slice(0, Math.max(2, Math.ceil(hg.t0 * (scr.length - 1)) + 1));
      const from = hg.startDeg >= 168 ? start : null;
      const [open, shut] = [scr[0], scr[scr.length - 1]], width = Math.hypot(shut.x - open.x, shut.y - open.y);
      const go = trackFlapOpening(hg.opening ||= {}, { scr: deg > hg.startDeg ? scr : path, x: ex, y: ey, deg, now, reach, drift: isEyeMoving(), from, width });
      if (go === 'aside' || (go && !hg.opening.rested && isOnStandingFlap(sx, sy, w, h))) { foldAsItLies(); return false; }
      const step = go && (hg.hint?.step || getLastEditableFoldStep()?.step);
      if (step && foldOnFromOpened(go, makeUnfoldStep(step, hg.hint), hg.hint || state.compiledPlanar.topUnfoldHint, deg, sx, sy, w, h)) return true;
    }
    hg.still = trackStillness(state.dragHingeActive ? hg.still : null, sx, sy, now, 5);
    if (now - hg.still.at < HAND_STAND_MS) state.dragHingeHeld = false;
    state.dragHingeActive = true;
    hg.arcT = hit.t;
    hg.t = at;
    const opens = at * hg.maxDeg <= hg.startDeg;
    if (hg.carry?.opens !== opens) hg.carry = { opens };
    trackCarry(hg.carry, shareOfSwing(at * hg.maxDeg, hg.startDeg, hg.maxDeg));
    // (the eye stays where it is until the flap really goes over)
    if (state.dragMotion === 'swing' && hg.t < hg.t0) makeRoomOnTheWay(1 - hg.t, hg.path.samples[0].p, () => hg.compiled.evaluate(0, { progress: 0, bend: false }).faces, sx, sy, w, h);
    hg.topPace = Math.max(hg.topPace || 0, state.dragPace);
    if (state.dragPace < hg.topPace * 0.45) layWhereHandRests(); // (slowing down it is about to land)
    showHingePose();
    return true;
  }

  /** Does the flap in the hand stand, and not just lie open or shut? */
  const isStanding = (hg) => !!hg && hg.startDeg > 12 && hg.startDeg < 168;

  /** Is this on the standing flap that the hand has taken, the way it stood then, or hardly beside it? Its tip is folded there. */
  function isOnStandingFlap(sx, sy, w, h) {
    const { dragHinge: hg, dragPickedFaceUV: uv } = state, { faces } = state.compiledPlanar.finalState;
    const own = isStanding(hg) && uv && faces[findHeldFace(faces, [uv.u, uv.v])];
    if (!own) return false;
    const n = polyNormal(own.pts), at = polyCentroid(own.pts), beside = (withFinger() ? 20 : 14) ** 2;
    return faces.some((f) => {
      if (Math.abs(dot(n, polyNormal(f.pts))) < 0.999 || Math.abs(dot(n, sub(polyCentroid(f.pts), at))) > 0.01) return false;
      const scr = f.pts.map(p => projectPoint(worldToCamera(p, lastCam), w, h));
      return pointInPoly2D(sx, sy, scr) || scr.some((p, i) => {
        const q = scr[(i + 1) % scr.length];
        return distToSegmentSq2D(sx, sy, p.x, p.y, q.x, q.y) < beside;
      });
    });
  }

  /**
   * A flap that stands is pulled down over itself: does it swing, or is its tip folded there? It swings
   * as long as the tip can keep to the finger that way. But who turns the view until a steep flap is seen
   * squarely has it before them like a sheet on the table: pulled towards its own crease it is folded.
   * (Pulled on past that crease it closes.)
   */
  function isPulledOverItself(sx, sy, w, h, pull, hit) {
    const { dragHinge: hg, dragStart: S, dragInside, dragPicked } = state, tilt = !dragInside && !dragPicked && isStanding(hg) ? tiltedGripPlane() : null;
    if (!(tilt?.facing > 0.3) || !isOnStandingFlap(sx, sy, w, h)) return '';
    const [home, foot] = [S, hingeOfFlap(hg)].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    const aside = handAngleBetween(sx - dragStartX, sy - dragStartY, foot.x - home.x, foot.y - home.y);
    if (tilt.facing > 0.85 && Math.abs(tilt.n.z) < 0.35 && aside < 90) return 'surely';
    const limit = Math.min(18, aside + 4);
    return hit.distPx > 16 && pull.off > limit ? (pull.isClearOf(limit) ? 'surely' : 'it seems') : '';
  }

  // ---- Fold a flap back upon itself ----

  let tryingOut = false; // (what is only tried for a moment makes no sound)
  let foldingBack = false; // (the end of a flap that would open otherwise: it is taken to the places in reach, the lesser ones as well)

  /** Does the flap in the hand lie on the table and open, so that its end could be folded back upon it as well? */
  function mayFoldBack() {
    const { dragHinge: hg } = state;
    if (state.dragBack || state.dragBackOff || !isHandMode() || state.dragAltFree || state.dragCancelZone) return false;
    return state.dragHingeActive ? hg.startDeg >= 168 && !state.dragHingeHeld : state.dragIsUnfold && !!state.dragUnfoldArc?.pair;
  }

  /**
   * Is it time to see whether the end of the pulled flap lines up with something there? See asksWhereStill().
   * `short`: a flap this short is nearly open there, so many px are missing.
   */
  function asksFoldBack(sx, sy, w, h, letGo = false) {
    const { dragStill: still, dragClock: now, dragHinge: hg } = state;
    if (!(now - still?.at >= (letGo ? HAND_BACK_STOP_MS : HAND_BACK_REST_MS)) || !mayFoldBack()) return null;
    const end = state.dragHingeActive ? hg.path.samples[0].p : state.dragUnfoldArc.pair.unfolded;
    const [home, open] = [state.dragStart, end].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    const way = Math.hypot(open.x - home.x, open.y - home.y);
    const scr = state.dragHingeActive ? projectHandPath(hg.path, lastCam, w, h) : unfoldArcOnScreen(state.dragUnfoldArc, w, h);
    // (open is open, whether the hand has taken the corner there or the spot beside it that it holds)
    const short = Math.min(...[{ x: sx, y: sy }, onSwingRoute(scr, sx, sy, w, h)].map(q => Math.hypot(q.x - open.x, q.y - open.y)));
    if (Math.hypot(sx - home.x, sy - home.y) < 24 || short < Math.max(way * 0.2, Math.min(way * 0.27, withFinger() ? 34 : 26))) return null;
    const { off } = readFlapPull({ home, ends: openSpots(home, open, w, h), ...pullOfHand(sx, sy, w, h) });
    // (that far from everywhere the flap passes on its way over the hand is somewhere else)
    const isOff = swingRouteGap(scr, sx, sy) > (withFinger() ? 30 : 22);
    const near = asksWhereStill(still, sx, sy, now, { aside: isOff || off > 14, letGo, isPast: isPastOldCrease(end, sx, sy, w, h) });
    // (a short flap is as good as open there, unless its end has just come to the old crease)
    return near ? { near: isOff ? 1 : near, short: short < (withFinger() ? 34 : 26) ? short : 0 } : null;
  }

  /** The flap that was opening lies flat again, for its end to be folded. */
  const LAID_BACK = { dragHingeActive: false, dragIsUnfold: false, dragUnfoldArc: null, dragUnfoldGhost: null, dragSoft: null, dragSheets: null, dragPlies: null, dragLiveKey: '' };

  /** All the sheets of the flap that is being pulled open, by a spot on each. */
  function sheetsPulledOpen() {
    const flap = (state.dragHingeActive ? state.dragHinge.hint : state.dragUnfoldArc.hint) || state.compiledPlanar.topUnfoldHint;
    return state.compiledPlanar.finalState.faces.map(f => uvPolyCentroid(f.uvs)).filter(m => isInSheets(flap?.movingUVs, m)).map(m => [m.u, m.v]);
  }

  /** Is the end of the flap folded back with the hand at (x, y)? If the front sheet does not go by itself, then the `whole` flap? */
  function foldsBackAt(x, y, w, h, isThere, whole = null) {
    const p = screenToPlane(x, y, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1));
    if (!p) return false;
    const goes = () => {
      foldPinchedPaper(x, y, w, h, v3(p.x, p.y, 0));
      return isThere();
    };
    tryingOut = foldingBack = true;
    try {
      if (goes()) return true;
      // The front sheet may hang on those behind it at both of its sides. The hand has the whole flap
      if (!whole || !(state.dragPlaced?.pocket || state.dragPlaced?.limited)) return false;
      Object.assign(state, { dragKeep: whole, dragSheets: null, dragPlies: null, dragPlaced: null, dragLiveKey: '' });
      return goes();
    } finally {
      tryingOut = foldingBack = false;
    }
  }

  /**
   * On its way the end of a flap that is pulled open could be folded back, too, if the hand stopped there. The likeliest
   * place ahead of the hand for that is marked beforehand: tried out once, so that the paper really folds there.
   */
  function markFoldBack(w, h) {
    const { dragStart: S, dragHinge: hg, dragPickedFaceUV: uv, dragTried: tried } = state, onScreen = (p) => projectPoint(worldToCamera(p, lastCam), w, h);
    const X = mayFoldBack() && uv && handHurry() < 0.5 ? screenToPlane(lastDragSx, lastDragSy, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1)) : null;
    if (!X) { markAhead([]); return; }
    const end = state.dragHingeActive ? hg.path.samples[0].p : state.dragUnfoldArc.pair.unfolded, way = sub(end, S);
    const [home, open] = [S, end].map(onScreen), far = Math.hypot(open.x - home.x, open.y - home.y);
    // (beyond the old crease the flap opens, and right beside its start or end there is nothing to choose)
    const isOnWay = (q) => {
      const at = onScreen(q);
      return dot(sub(q, S), way) <= 0.53 * dot(way, way) && Math.hypot(at.x - home.x, at.y - home.y) > 24 && Math.hypot(at.x - open.x, at.y - open.y) > Math.max(far * 0.2, Math.min(far * 0.27, 34));
    };
    const folds = (q) => {
      const key = [S.x, S.y, uv.u, uv.v, q.x, q.y].map(v => v.toFixed(3)).join();
      if (!tried.has(key)) {
        const as = heldNow(), whole = sheetsPulledOpen(), at = onScreen(q);
        Object.assign(state, LAID_BACK);
        try {
          tried.set(key, foldsBackAt(at.x, at.y, w, h, () => isFoldedBackAt(at.x, at.y, w, h), whole));
        } finally {
          Object.assign(state, as);
        }
      }
      return tried.get(key);
    };
    const places = [...(state.dragByEdge ? [] : state.dragPoints || state.snapPoints), ...(state.dragAlignTargets || [])];
    markAhead(landingsAhead(S, X, places.map(q => ({ ...q, z: q.z || 0 })).filter(isOnWay), 1).filter(folds), true);
  }

  /**
   * A flap that is pulled back opens on its old crease, or its end is folded back upon it: the hand sets out
   * alike for both. Where it comes to rest with the end lined up exactly, the end is folded there. The flap
   * opens after all if the hand goes on, and stands if the hand waits there.
   */
  function foldsBackThere(sx, sy, w, h, letGo = false) {
    const { dragBack: back, dragHinge: hg, dragClock: now, dragKeep } = state;
    const foldAt = (x, y, near, whole) => foldsBackAt(x, y, w, h, () => isFoldedBackAt(sx, sy, w, h, near), whole);
    if (back) {
      const stands = mayStandThere() && now - state.dragStill.at > HAND_BACK_STAND_MS;
      // (the end stays in its place while the finger trembles there)
      if (!stands && ((foldAt(sx, sy) && state.lastSnapId === back.id) || (Math.hypot(sx - back.x, sy - back.y) < (withFinger() ? 20 : 14) && foldAt(back.x, back.y)))) return true;
      if (stands) Object.assign(hg, { still: { x: sx, y: sy, at: now - HAND_STAND_MS, trail: [] }, stoodUp: { x: sx, y: sy, deg: standingDeg() } });
      Object.assign(state, back.was, { dragBack: null, dragBackOff: stands ? { x: sx, y: sy } : null });
      return false;
    }
    const { near, short } = asksFoldBack(sx, sy, w, h, letGo) || {};
    if (!near) return false;
    state.dragStill.asked = { x: sx, y: sy, now, near };
    // (a hand that goes along with the end through the air holds it there)
    const scr = state.dragHingeActive ? projectHandPath(hg.path, lastCam, w, h) : null, on = scr && onSwingRoute(scr, sx, sy, w, h), inAir = scr ? closestOnHandPath(scr, on.x, on.y, hg.arcT, 1).distPx : Infinity;
    const as = heldNow(), { dragHingeActive, dragIsUnfold, dragUnfoldArc, dragMotion, dragSoft, dragSheets, dragPlies, dragLift } = state;
    const whole = sheetsPulledOpen();
    // From the angle it has now the flap is laid down
    const up = dragHingeActive ? 1 - (hg.seen ?? hg.t) * (hg.maxDeg / 180) : state.dragProgress;
    Object.assign(state, LAID_BACK, { dragLift: Math.max(dragLift, Math.tan((Math.min(0.5, up) * Math.PI) / 2)) });
    let lies = false;
    try {
      const end = as.dragHingeActive ? hg.path.samples[0].p : as.dragUnfoldArc.pair.unfolded, isEarly = !isPastOldCrease(end, sx, sy, w, h);
      const gap = () => gapToLanding(sx, sy, w, h), beside = () => (near === 1 || isEarly ? standsBeside(hg, w, h) : 0);
      const way = sub(end, state.dragStart), isOnCrease = () => dot(sub(state.dragPlaced.landing, state.dragStart), way) <= 0.53 * dot(way, way);
      // (past the old crease, and past that place as well: whoever goes on from there opens the flap)
      const passed = () => {
        const at = projectPoint(worldToCamera(state.dragPlaced.landing, lastCam), w, h), [hand, place] = [{ x: sx, y: sy }, at].map(q => pastOldCrease(end, q.x, q.y, w, h).px);
        return Math.min(hand, hand - place) > (withFinger() ? 15 : 11);
      };
      lies = foldAt(sx, sy, near, whole) && !/^(quarter|tenth|face):/.test(state.lastSnapId) && !passed() && (!short || (gap() < short * 0.7 && isOnCrease()))
        && (gap() <= Math.max(inAir + 4, beside() / 2) || (near === 1 && beside() < (withFinger() ? 22 : 14)));
    } finally {
      if (!lies) Object.assign(state, as);
    }
    if (!lies) return false;
    state.dragBack = { x: sx, y: sy, id: state.lastSnapId, was: { dragHingeActive, dragIsUnfold, dragUnfoldArc, dragMotion, dragSoft, dragSheets, dragPlies, dragKeep, dragFrame: state.dragFrame } };
    if (state.dragFrame) state.dragFrame = { still: true }; // (an eye that draws back stops, too)
    clickInPlace();
    return true;
  }

  /** Would the flap that is folded back here stand upright over this place as well? */
  function mayStandThere() {
    return !!state.dragBack?.was.dragHingeActive && staysUp(standingDeg(), false) && !hasWing(flapSwung());
  }

  const flapSwung = () => state.dragHinge.hint || state.compiledPlanar.topUnfoldHint;

  /** How much paper these polygons of the sheet (in u, v) are. */
  const uvAreaOf = (polys) => polys.reduce((sum, uvs) => sum + polyArea3D(uvs.map(q => v3(q.u, q.v, 0))), 0);

  /**
   * Is this one half of a model folded in two, as the body of a plane? What is folded back on it is a wing: nobody
   * opens the whole body to stand that up. (A blank sheet folded in two is a card, and that does stand.)
   */
  function hasWing({ movingUVs }) {
    return movingUVs.length > 1 && Math.abs(uvAreaOf(movingUVs) / uvAreaOf(state.compiledPlanar.finalState.faces.map(f => f.uvs)) - 0.5) < 0.01;
  }

  /**
   * Once the paper is turned over, the half in front is the one that the fold through the middle had left on the table. Is
   * nothing but the end of that half turned back here, as far as the ridge? Then it is a wing just like the first.
   */
  function isOtherWing(compiled, landing) {
    const { faces } = state.compiledPlanar.finalState, moved = [];
    for (const { uvs, pts } of compiled.endState.faces) {
      const on = uvPolyCentroid(uvs), was = materialPointAt(faces, on);
      if (was && dist(was, polyCentroid(pts)) >= 0.02) moved.push(on);
    }
    return moved.length > 0 && openHints().some(({ movingUVs, swing }) => {
      if (!swing || swing.deg < 168 || !hasWing({ movingUVs }) || moved.some(on => isInSheets(movingUVs, on))) return false;
      const rest = faces.filter(f => !isInSheets(movingUVs, uvPolyCentroid(f.uvs)));
      // (the ridge: where the corners lie that both halves have)
      const spine = rest.length < 2 ? [] : rest.flatMap(f => f.pts.filter((p, i) => movingUVs.some(poly => poly.some(q => Math.hypot(q.u - f.uvs[i].u, q.v - f.uvs[i].v) < 1e-4))));
      const a = spine[0], b = spine.reduce((far, p) => (dist(p, a) > dist(far, a) ? p : far), a);
      if (!a || dist(a, b) < 0.1) return false;
      const beside = (p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x), from = beside(state.dragStart);
      return beside(landing) * Math.sign(from) <= 0.25 * Math.abs(from);
    });
  }

  /**
   * The flap whose end is folded back here may stand over this place just as well: { flap, deg }, or null. A wing
   * stands by itself once it is folded: { own, deg }.
   */
  function standsInstead(compiled) {
    const { dragPlaced: made, dragPickedFaceUV: uv, compiledPlanar: { finalState, topUnfoldHint } } = state, wing = { own: true, deg: 90 };
    if (state.dragBack) return mayStandThere() ? { flap: flapSwung(), deg: standingDeg() } : state.dragBack.was.dragHingeActive && hasWing(flapSwung()) ? wing : null;
    // Folded without having been lifted: up to its old crease it is the wall of a box
    const hg = uv && made?.landing && !made.pocket ? openingsAt(uv).hinge : null, flap = hg?.hint || topUnfoldHint;
    if (!(hg?.startDeg >= 168)) return !hg && uv && made?.landing && !made.pocket && isOtherWing(compiled, made.landing) ? wing : null;
    const foot = hingeOfFlap(hg), way = sub(hg.path.samples[hg.path.samples.length - 1].p, foot), off = sub(made.landing, foot);
    if (Math.hypot(off.x, off.y) > Math.hypot(way.x, way.y) * 0.15) return null;
    const goesAlong = compiled.endState.faces.every(({ uvs, pts }) => {
      const on = uvPolyCentroid(uvs), was = materialPointAt(finalState.faces, on);
      return !was || dist(was, polyCentroid(pts)) < 0.02 || isInSheets(flap.movingUVs, on);
    });
    return !goesAlong ? null : hasWing(flap) ? wing : { flap, deg: 90 };
  }

  /** A flap folded back that is held on there will stand in a while: how soon? */
  function untilItStands() {
    const { dragStill: still } = state;
    if (gestureMode !== 'drag-fold' || !mayStandThere()) return null;
    const share = (performance.now() - still.at) / HAND_BACK_STAND_MS, progress = Math.min(1, (share - 0.25) / 0.75);
    return progress > 0 ? { pointer: state.dragFinger, progress, label: t('handStandHold', standingDeg()), isBelow: !withFinger() } : null;
  }

  /** How a flap stands that was held on where its end would be folded back: with the end above that place. */
  function standingDeg() {
    const { dragHinge: hg, dragPlaced: { landing } } = state, { samples } = hg.path;
    return snapStandingAngle(standsAbove(hingeOfFlap(hg), samples[samples.length - 1].p, landing), flapPx(hg));
  }

  /** How far is the finger from where the held corner comes down, or from the line where a held edge does? */
  function gapToLanding(sx, sy, w, h) {
    const { landing, p1, p2 } = state.dragPlaced, onScreen = (p) => projectPoint(worldToCamera(p, lastCam), w, h);
    const at = onScreen(landing), on = onScreen(add(landing, sub(p2, p1))), L = Math.hypot(on.x - at.x, on.y - at.y);
    if (!state.dragByEdge || L < 1) return Math.hypot(at.x - sx, at.y - sy);
    return Math.abs((sx - at.x) * (on.y - at.y) - (sy - at.y) * (on.x - at.x)) / L;
  }

  /**
   * How far beside its landing is the end of a flap seen that stands above it? A hand that rests nearer to the landing
   * wants it folded there. With a short flap both are the same to a finger: it is folded, and stands if the hand waits.
   */
  function standsBeside(hg, w, h) {
    if (!hg) return 0;
    const { samples } = hg.path, { landing } = state.dragPlaced, foot = hingeOfFlap(hg), off = Math.hypot(landing.x - foot.x, landing.y - foot.y);
    const up = Math.sqrt(Math.max(0, dist(samples[samples.length - 1].p, foot) ** 2 - off ** 2)) * (samples[samples.length >> 1].p.z < foot.z ? -1 : 1);
    const end = projectPoint(worldToCamera(add(landing, v3(0, 0, up)), lastCam), w, h);
    return gapToLanding(end.x, end.y, w, h);
  }

  /** Is the flap folded at this moment, its end lined up with something right under the finger (or `anywhere` there)? */
  function isFoldedBackAt(sx, sy, w, h, near = 1, anywhere = false) {
    const { dragPlaced: made, dragLiveCompiled: cc } = state;
    if (!(state.dragSnapped || anywhere) || state.dragCancelZone || !state.dragLiveStep || !cc || cc.blocked) return false;
    if (!made || made.limited || made.turned || made.pocket || made.asItWas) return false;
    return gapToLanding(sx, sy, w, h) < (withFinger() ? 30 : 22) * near;
  }

  /** The spot of the old crease that the held one turns about. */
  function hingeOfFlap({ path: { samples } }) {
    return hingeOfArc(samples[0].p, samples[samples.length >> 1].p, samples[samples.length - 1].p);
  }

  /** How long is this flap on screen, from its crease to the spot held? */
  const flapPx = (hg) => dist(hg.path.samples[0].p, hingeOfFlap(hg)) * paperPixelScale(state.dragStart, lastDragW, lastDragH);

  /** The hand only seemed to open the flap: from here on it folds the paper as it lies. */
  function foldAsItLies() {
    if (state.dragHinge) Object.assign(state.dragHinge, { opening: null, seen: state.dragHinge.t0 });
    Object.assign(state, { dragMotion: 'fold', dragHingeActive: false, dragHingeHeld: false, dragIsUnfold: false, dragUnfoldArc: null, dragUnfoldGhost: null, dragLiveKey: '' });
    state.dragSheets = state.dragPlies = null; // what comes along shows in the way it goes now
    state.dragFrame = null;
  }

  /** The step that opens one fold again: the last one, or the one a hint points at. */
  function makeUnfoldStep(folded, hint = null) {
    const lbl = (lang) => UI_STRINGS[lang].freeStepUnfoldLast((lang === 'ko' ? folded?.labelKo : folded?.labelEn) || folded?.label || '');
    const isTop = !hint || (hint.isTop !== false && !Number.isInteger(hint.subFoldIdx));
    return {
      ...(isTop ? { type: 'unfoldLast' } : {
        type: 'unfoldTarget',
        targetFoldId: hint.foldId,
        ...(Number.isInteger(hint.subFoldIdx) ? { targetSubFoldIdx: hint.subFoldIdx } : {}),
      }),
      label: lbl('en'), labelEn: lbl('en'), labelKo: lbl('ko'),
      technique: 'Unfold', techniqueEn: UI_STRINGS.en.freeStepUnfoldTech, techniqueKo: UI_STRINGS.ko.freeStepUnfoldTech,
      descEn: UI_STRINGS.en.freeStepUnfoldLastDesc, descKo: UI_STRINGS.ko.freeStepUnfoldLastDesc,
    };
  }

  // ---- Open a flap and fold it on in one pull ----

  /** Where the eye has to aim at this distance for the paper under the finger to stay there. */
  function aimKeeping(anchor, distance, w, h) {
    const { target } = state.camera;
    let aim = v3(target.x, target.y, target.z);
    for (let i = 0; i < 6; i++) {
      const on = screenToPlane(anchor.x, anchor.y, w, h, eyeAt(w, h, distance, aim), v3(0, 0, 0), v3(0, 0, 1));
      if (!on) return null;
      aim = add(aim, v3(anchor.at.x - on.x, anchor.at.y - on.y, 0));
    }
    return aim;
  }

  /**
   * A flap goes over and is `open` so far (0..1), its end will lie at `end`: does the eye draw back now? As long as
   * the hand can see that place, the eye does so late and just a little. If not, it does so as soon as the hand is
   * past the old crease: until there the end may well be folded back, and the place it is taken to must not move.
   */
  function makeRoomOnTheWay(open, end, faces, sx, sy, w, h) {
    const at = projectPoint(worldToCamera(end, lastCam), w, h), rim = 14, isSeen = at.x > rim && at.y > rim && at.x < w - rim && at.y < h - rim;
    if (isSeen ? open > 0.72 : isPastOldCrease(end, sx, sy, w, h)) makeRoomFor(faces(), sx, sy, w, h, isSeen ? 1.25 : 1.9);
  }

  /** How many px past the crease of the flap whose end will lie at `end` when it is open? And how long is the `way` there? */
  function pastOldCrease(end, sx, sy, w, h) {
    const S = state.dragStart, [home, fold, open] = [S, scale(add(S, end), 0.5), end].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    const dx = open.x - home.x, dy = open.y - home.y, way = Math.hypot(dx, dy) || 1;
    return { px: ((sx - fold.x) * dx + (sy - fold.y) * dy) / way, way };
  }

  /** Is the hand clearly past the crease of the flap whose end will lie at `end` when it is open? */
  function isPastOldCrease(end, sx, sy, w, h) {
    const { px, way } = pastOldCrease(end, sx, sy, w, h);
    return px > Math.min(withFinger() ? 30 : 22, way * 0.12);
  }

  /** Would the opened paper leave the screen? Then the eye draws back while the flap goes over. */
  function makeRoomFor(faces, sx, sy, w, h, furthest = 1.9) {
    if (state.dragFrame || !faces?.length) return;
    state.dragFrame = { still: true };
    const mx = Math.min(36, w * 0.05), my = Math.min(36, h * 0.05);
    const fits = (cam) => faces.every(f => f.pts.every((p) => {
      const q = projectPoint(worldToCamera(p, cam), w, h);
      return q.x > mx && q.y > my && q.x < w - mx && q.y < h - my;
    }));
    const at = screenToPlane(sx, sy, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1));
    if (!at || state.camera.zoom > 1.05 || fits(lastCam)) return; // who looks closely wants to see just this place
    const { distance } = state.camera;
    const anchor = { x: sx, y: sy, at };
    let to = distance;
    for (const most = Math.min(8.4, distance * furthest); to < most;) {
      to = Math.min(most, to * 1.05);
      const aim = aimKeeping(anchor, to, w, h);
      if (aim && fits(eyeAt(w, h, to, aim))) break;
    }
    state.dragFrame = { cam: lastCam, anchor, distance: to };
  }

  function isEyeMoving() {
    return (!!state.dragFrame && !state.dragFrame.still) || !!edgeSlide.cam;
  }

  /** The hand stays where it is on the stage, and so does its hold on the paper, while the eye moves. */
  function keepHold(cam) {
    const [was, is] = [cam, lastCam].map(c => projectPoint(worldToCamera(state.dragStart, c), lastDragW, lastDragH));
    dragStartX += is.x - was.x;
    dragStartY += is.y - was.y;
    if (state.dragReopened) state.dragReopened.near = Infinity; // only the finger can leave the open place, not the eye
    updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
    updateFreeBanner();
  }

  /**
   * Looking closely, the view slides along when the hand comes to the border of the stage with the paper. Seen from
   * the usual distance it does so only at the very rim, while the paper in the hand would go on: the screen ends there,
   * not the way of the flap.
   */
  const edgeSlide = { cam: null, since: 0 };
  function stepEdgeSlide(dt, now) {
    const slide = edgeSlide, w = lastDragW, h = lastDragH, x = lastDragSx, y = lastDragSy;
    if (slide.cam) {
      const { cam } = slide;
      slide.cam = null;
      keepHold(cam);
      if (!state.dragFoldActive) return;
    }
    const { faces } = state.compiledPlanar.finalState;
    const isClose = state.camera.zoom >= 1.05, near = isClose ? (withFinger() ? 52 : 36) : withFinger() ? 24 : 14, beyond = isClose ? near * 1.5 : 170;
    const goesOn = isClose || (state.dragMotion === 'fold' && !!state.dragPlaced && !state.dragSnapped && !state.dragLimited && !state.dragPlaced.isFull && !state.dragSlid
      && sheetInHand(faces).length < faces.length); // (a sheet that hangs on nothing else has no business out there)
    const push = (room) => Math.max(0, Math.min(1, 1 - room / near));
    let vx = push(w - x) - push(x), vy = push(h - y) - push(y);
    // Only the way the hand is going, and no further than there is paper to be seen
    if (vx * (x - dragStartX) <= 0) vx = 0;
    if (vy * (y - dragStartY) <= 0) vy = 0;
    if (vx || vy) {
      const seen = faces.flatMap(f => f.pts.map(p => projectPoint(worldToCamera(p, lastCam), w, h)));
      if (vx && !seen.some(q => (vx > 0 ? q.x - w : -q.x) > -beyond)) vx = 0;
      if (vy && !seen.some(q => (vy > 0 ? q.y - h : -q.y) > -beyond)) vy = 0;
    }
    if ((!vx && !vy) || !goesOn || !state.dragPullSure || state.settle || isEyeMoving()) { slide.since = 0; return; }
    slide.since ||= now;
    if (now - slide.since < (isClose ? 130 : 260)) return;
    const { target } = state.camera, flat = v3(0, 0, target.z || 0), px = (isClose ? 460 : 200) * dt;
    const [from, to] = [[w / 2, h / 2], [w / 2 + vx * px, h / 2 + vy * px]].map(([a, b]) => screenToPlane(a, b, w, h, lastCam, flat, v3(0, 0, 1)));
    if (!from || !to) return;
    slide.cam = lastCam;
    state.camera.target = { x: target.x + to.x - from.x, y: target.y + to.y - from.y, z: target.z };
    if (isClose) rememberLook(); // (else the whole paper is seen again afterwards)
  }

  /** The eye draws back, and the paper keeps to the finger. */
  function stepDragFrame(dt) {
    const fr = state.dragFrame, cam = state.camera;
    if (!fr || fr.still) return;
    if (fr.cam !== lastCam) {
      const { cam: was } = fr;
      fr.cam = lastCam;
      keepHold(was);
      if (fr !== state.dragFrame) return;
    }
    if (fr.last) { fr.still = true; return; }
    const k = 1 - Math.exp(-dt * 6);
    cam.distance += (fr.distance - cam.distance) * k;
    const aim = aimKeeping(fr.anchor, cam.distance, lastDragW, lastDragH);
    if (aim) cam.target = { x: aim.x, y: aim.y, z: aim.z };
    fr.last = fr.distance - cam.distance < 0.015;
  }

  const frontOpens = new WeakMap(); // spot of the sheet in the hand -> the ways its front sheet opens

  /**
   * A hand that set out on a new fold but arrives where the old crease lays the flap open has
   * opened it: from here on the flap swings on that crease again.
   */
  function foldTurnsIntoOpening(sx, sy, w, h) {
    // (a pull off the paper folds nothing; the way the tip came from is all it can mean)
    const isIdle = !state.dragMotion && state.dragOutwards && state.dragPullSure && state.dragCancelZone && !state.dragHingeActive && !state.dragIsUnfold;
    if ((state.dragMotion !== 'fold' && !isIdle) || state.dragReopened || state.dragAltFree || !isHandMode() || state.handFlapAction === 'crease') return;
    // (there with the corner, or with the spot of the paper beside it that the finger took)
    const taken = spotTaken(w, h), near = (p, px = 16) => {
      const q = projectPoint(worldToCamera(p, lastCam), w, h), gone = taken && wayOfCorner(taken.beside, taken.way, { x: q.x - taken.home.x, y: q.y - taken.home.y });
      return Math.hypot(q.x - sx, q.y - sy) < px || (!!gone && Math.hypot(taken.home.x + gone.x - q.x, taken.home.y + gone.y - q.y) < px);
    };
    // (all sheets went along so far: over there hardly anything of them would stay behind, but the front one lies open)
    const isPile = isWholeStackGrip() && state.handTakesPile && !state.dragSnapped, { dragPickedFaceUV: uv } = state;
    if (isPile && uv && !frontOpens.has(uv)) frontOpens.set(uv, openingsAt(uv, false));
    const ways = isPile && frontOpens.get(uv), wide = ways ? (withFinger() ? 48 : 38) : 16;
    const hg = ways ? ways.hinge : state.dragHinge;
    if (hg) hg.openAt ||= materialPointAt(hg.compiled.evaluate(0, { progress: 0, bend: false }).faces, state.dragHeldSpot || uv, 0.05);
    const takeFront = () => ways && Object.assign(state, { dragScopeMode: 'single', dragHinge: hg, dragGrabPairs: ways.pairs, dragWayBack: ways.back });
    if (ways && ((hg?.openAt && near(hg.openAt, wide)) || ways.pairs.some(g => near(g.pair.unfolded, wide)))) takeFront();
    if (hg?.openAt && near(hg.openAt, wide)) {
      hg.t = 0;
      hg.arcT = 0;
      state.dragHingeActive = true;
      state.dragMotion = 'swing';
      state.dragFrame = { still: true }; // the hand is there already
      return;
    }
    // Pulled on past its own crease a standing flap goes over: from there the tip can be folded no further
    const tilt = isStanding(hg) && !state.dragInside ? tiltedGripPlane() : null, foot = tilt?.facing > 0.3 && hingeOfFlap(hg);
    const X = foot && screenToPlane(sx, sy, w, h, lastCam, state.dragStart, tilt.n);
    if (X && dot(sub(X, foot), norm(sub(foot, state.dragStart))) * paperPixelScale(foot, w, h) > (withFinger() ? 30 : 24)) {
      const hit = closestOnHandPath(projectHandPath(hg.path, lastCam, w, h), sx, sy, 1, 1);
      Object.assign(hg, { t: hit.t, arcT: hit.t, opening: null, seen: hg.t0 });
      takeFront();
      Object.assign(state, { dragHingeActive: true, dragMotion: 'swing', dragFrame: { still: true } });
      return;
    }
    // (a tip turned inside can be folded over; pulled on where that goes no further, it comes out again)
    let { dragWayBack: back } = state;
    if (back && !near(back.pair.unfolded, withFinger() ? 32 : 24)) {
      const [home, open] = [back.pair.folded, back.pair.unfolded].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
      if (!((isIdle || (state.dragPlaced?.limited && state.dragPlaced.shortPx > 12)) && opensFlap(home, open, sx, sy, w, h))) back = null;
    }
    const open = (state.dragGrabPairs || []).find(g => near(g.pair.unfolded, wide)) || back;
    const arc = open && buildUnfoldArc(open.pair);
    if (!arc) return;
    state.dragUnfoldArc = { ...arc, pair: open.pair, hint: open.hint };
    state.dragIsUnfold = true;
    state.dragMotion = 'unfold';
    state.dragFrame = { still: true };
  }

  /**
   * The hand has opened the flap it holds (`how` 'open'), or pulls it away from its old crease
   * ('away'). Either way the paper is opened there and stays between the fingers, held at the
   * same spot of the sheet, ready to be folded anywhere else.
   */
  function foldOnFromOpened(how, step, hint, deg, sx, sy, w, h) {
    const swing = state.dragHinge?.opening || state.dragUnfoldArc?.opening || {};
    if (swing.stuck) return false;
    const { dragHinge: hg, dragUnfoldArc: arc } = state, lies = how === 'open' && (state.dragHingeActive ? hg.path.samples[0].p : arc?.pair?.unfolded);
    const pull = lies ? pullToAskAbout(lies) : null; // (in case the hand leaves it at that)
    const home = state.dragReopened?.home || holdNow(w, h);
    swing.stuck = !holdAnew([...state.freeSteps, step], hint, w, h);
    if (swing.stuck) return false;
    Object.assign(state.dragReopened, { pull, home });
    if (how === 'away') {
      // Halfway up the flap keeps its angle for the moment and is then laid down by the hand
      state.dragReopened.left = true;
      state.dragMotion = 'fold';
      state.dragLift = Math.max(0.16, Math.min(2.2, Math.tan(((180 - deg) * Math.PI) / 360)));
    } else if (!swing.rested) {
      // It never stopped there: the paper goes right on with it, unless it only went a little too far
      Object.assign(state.dragReopened, { near: swing.near, room: withFinger() ? 44 : 32 });
    }
    makeRoomFor(state.compiledPlanar.finalState.faces, sx, sy, w, h);
    if (how === 'open') {
      paperAudio.unfold();
      triggerHaptic([8, 24, 8]);
    }
    updateDirectDragFold(sx, sy, w, h);
    updateFreeBanner();
    return true;
  }

  /**
   * Lays the paper as `steps` have it, with the hand still holding the same spot of the sheet:
   * what it does from now on starts where that spot lies then. False if it lies nowhere.
   */
  function holdAnew(steps, hint, w, h) {
    const { dragPickedFaceUV: uv, dragHeldSpot: spot, dragStart: S } = state;
    if (!uv || !spot) return false;
    // Sheets that were opened together stay together in the hand
    const mates = state.compiledPlanar.finalState.faces.flatMap((f) => {
      const near = f.pts.some((p, i) => {
        const q = f.pts[(i + 1) % f.pts.length], d = sub(q, p);
        const k = Math.max(0, Math.min(1, dot(sub(S, p), d) / (dot(d, d) || 1)));
        const off = sub(add(p, scale(d, k)), S);
        return Math.hypot(off.x, off.y) < 0.012;
      });
      const m = near && materialUVOnFace(f, add(S, scale(sub(polyCentroid(f.pts), S), 0.03)));
      return m && Math.hypot(m.u - uv.u, m.v - uv.v) > 1e-3 && isInSheets(hint?.movingUVs, m) ? [[m.u, m.v]] : [];
    });

    const { compiledPlanar, snapPoints, lineSnapPoints, freeSteps } = state;
    const sheet = { compiledPlanar, snapPoints, lineSnapPoints, freeSteps };
    const first = state.dragReopened?.before
      || { sheet, steps: freeSteps, playPos: state.playPos, spring: state.unpressedSpringback, faces: compiledPlanar.finalState.faces, at: S };
    state.freeSteps = steps;
    rebuildCompiledTimeline();
    const made = state.compiledPlanar.compiledSteps[steps.length - 1];
    const faces = state.compiledPlanar.finalState.faces;
    const face = faces[findHeldFace(faces, [uv.u, uv.v])];
    const U = !made?.blocked && face ? materialPointAt([face], spot, 0.05) : null;
    if (!U) {
      Object.assign(state, sheet);
      return false;
    }

    clearUnpressedSpringback();
    state.playPos = state.freeSteps.length;
    state.dragReopened = { before: first, live: state.freeSteps, near: Infinity, room: 24, left: false };
    const at = projectPoint(worldToCamera(U, lastCam), w, h);
    dragStartX = at.x;
    dragStartY = at.y;
    const snap = state.snapPoints.find(p => p.kind === 'vertex' && Math.hypot(p.x - U.x, p.y - U.y, (p.z || 0) - (U.z || 0)) < 0.01) || null;
    const byEdge = state.dragByEdge;
    const stacked = isStackedGrabPoint(U, snap);
    Object.assign(state, {
      dragStart: U, dragPressPt: null, dragCurrent: U, dragStackedCorner: stacked, dragOnePiece: stacked && isOnePieceAt(U),
      dragAutoFlap: state.dragScopeMode !== 'all' && toolLayerScope() === 'all' && (stacked || isRaisedInteriorFlapSnap(snap)),
      dragIsUnfold: false, dragUnfoldArc: null, dragUnfoldGhost: null, dragHingeActive: false, dragHingeHeld: false,
      dragLiveStep: null, dragLiveCompiled: null, dragLiveKey: '', dragPlaced: null, dragSheets: null, dragPlies: null, dragKeep: mates, dragPile: false,
      dragCrease: null, dragMirrorCrease: null, dragAlignLine: null, dragAngleSnap: 0, dragSnapped: false, dragSnapLabel: '',
      dragLimited: '', dragBlocked: '', dragProgress: 0, lastSnapId: '',
      dragRefAngle: computeEdgeRefAngle(U), dragMotion: '', dragLift: 0.3,
    });
    let edge = null;
    if (byEdge) {
      const off = (a, b) => {
        const d = sub(b, a), k = Math.max(0, Math.min(1, dot(sub(U, a), d) / (dot(d, d) || 1)));
        const q = sub(add(a, scale(d, k)), U);
        return Math.hypot(q.x, q.y, q.z);
      };
      face.pts.forEach((a, i) => {
        const b = face.pts[(i + 1) % face.pts.length], d = off(a, b);
        if (!edge || d < edge.d) edge = { a, b, d };
      });
    }
    const inside = state.dragInside;
    const grab = { pt: U, snap: byEdge || inside ? null : (snap || { ...U, kind: 'vertex' }), face, layer: face.layer ?? 0, edge, inside };
    if (state.dragPicked) grab.picked = describePicked(faces, faces.indexOf(face), state.dragPicked.n);
    if (isHandMode()) armHandGrip(grab);
    else armGrips(face, U);
    state.dragGrips = state.dragLegs = null; // the hand already holds this flap, there is nothing left to choose
    state.dragOffset = null;
    return true;
  }

  /** What the hand holds, and how: all but what it is doing itself, which goes on meanwhile. */
  const gripNow = () => Object.fromEntries(Object.entries(state).filter(([k]) => /^drag(?!Pointer|Finger|Pace|Speed|LastMove|MovedAt|Clock|Still|Lift|Ahead)/.test(k)));

  /** The same, to come back to from an opened flap: with the spot that is held, and where the finger came down beside it. */
  function holdNow(w, h) {
    const at = state.dragStart, on = projectPoint(worldToCamera(at, lastCam), w, h);
    return { at, held: gripNow(), dx: dragStartX - on.x, dy: dragStartY - on.y };
  }

  /** Does the hand carry the flap it has opened back to where it took it? */
  function comesHome(sx, sy, w, h) {
    const [from, home] = [state.dragStart, state.dragReopened.home.at].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    return headsHome(from, home, { x: sx, y: sy }, withFinger() ? 26 : 18);
  }

  /** Is the hand where the paper was taken, or where the finger came down beside it? */
  function isAtHome({ at, dx, dy }, sx, sy, w, h) {
    const on = projectPoint(worldToCamera(at, lastCam), w, h);
    return Math.min(Math.hypot(sx - on.x, sy - on.y), Math.hypot(sx - on.x - dx, sy - on.y - dy)) < (withFinger() ? 20 : 12);
  }

  /** Is the opened flap back where the hand took it, and rests there (or is let go)? */
  function isBackHome(sx, sy, w, h, letGo = false) {
    const { dragReopened: re, dragStill: still, dragClock: now } = state;
    if (!re?.home || !re.left || state.dragSlid || state.dragAltFree || !(letGo || now - (still?.at ?? now) > HAND_OPEN_REST_MS)) return false;
    return isAtHome(re.home, sx, sy, w, h);
  }

  /** There it lies as it did before, as if nothing had happened. */
  function putBackHome(w, h) {
    const { home } = state.dragReopened, { at, held, dx, dy } = home, on = projectPoint(worldToCamera(at, lastCam), w, h), { dragHinge: hg } = held;
    takeBackReopened();
    if (hg) Object.assign(hg, { t: hg.t0, arcT: hg.t0, seen: hg.t0, opening: null, carry: null, still: null, stoodUp: null });
    Object.assign(state, held, {
      dragMotion: '', dragHingeActive: false, dragHingeHeld: false, dragIsUnfold: false, dragUnfoldArc: null, dragUnfoldGhost: null,
      dragLiveStep: null, dragLiveCompiled: null, dragPlaced: null, dragLiveKey: '', dragCrease: null, dragMirrorCrease: null, dragAlignLine: null,
      dragProgress: 0, dragCurrent: at, dragLimited: '', dragBlocked: '', dragSnapped: false, dragSnapLabel: '', dragCancelZone: true, dragSlideOver: false, lastSnapId: '', dragHome: home,
    });
    [dragStartX, dragStartY] = [on.x + dx, on.y + dy];
  }

  /** The drag was called off: the flap lies again as it did when the hand took it. */
  function takeBackReopened() {
    const { before, live } = state.dragReopened;
    state.dragReopened = null;
    if (state.freeSteps !== live) return;
    Object.assign(state, before.sheet);
    state.playPos = before.playPos;
    state.unpressedSpringback = before.spring;
  }

  // ---- Shift a fold until it lies right ----

  const lastAgain = new WeakMap(); // sheet -> Map(index of a step -> how it looks when that one is folded last, or null)

  /**
   * The fold because of which the sheet held at `uv` lies where it lies: { step, sheet, others, from }, with the
   * `others` folded before it. One made earlier (step number `from`) will do as well if nothing was laid over it since.
   */
  function foldLaidAt(uv) {
    const { freeSteps: steps, compiledPlanar: now } = state;
    const made = now.activeFolds.filter(f => isInSheets(f.movingUVs, uv)).pop(), step = made?.step;
    // A tip turned inside or around can be set at another angle just as well, a squashed one cannot
    if (!step || step.planeNormal || !(step.type === 'wall' ? step.over : step.way ? step.way !== 'squash' && step.way !== 'petal' : editableAngleOf(step) >= 168)) return null;
    if (step === steps[steps.length - 1]) return { step, sheet: now, others: steps.slice(0, -1), from: steps.length - 1 };
    if (!lastAgain.has(now)) lastAgain.set(now, new Map());
    const known = lastAgain.get(now), id = made.foldId;
    if (!known.has(id)) {
      const last = foldedLast(state.freePaper, steps, id, now);
      known.set(id, last && liesAlike(last.sheet.finalState.faces, now.finalState.faces, 2e-3) ? { ...last, from: id } : null);
    }
    return known.get(id);
  }

  /** Number `from` of the steps is about to be made anew elsewhere: how undoing puts it back, to where and when it was folded. */
  const asItLay = (steps, from) => (from < steps.length - 1 ? { ...steps[from], at: from } : steps[from]);

  /** That takes a moment to find out: it is done as soon as the hand has come down, before it pulls. */
  function lookAtFoldOf(grab) {
    const pressed = handPending;
    requestAnimationFrame(() => setTimeout(() => {
      if (gestureMode !== 'hand-pending' || handPending !== pressed) return;
      onShownSheet(() => {
        const { uv } = describeGrip(grab.face, grab.pt, grab.edge) || {};
        if (uv) foldLaidAt(uv);
      });
    }));
  }

  /** That fold, if it can be laid elsewhere. */
  function softFoldAt(uv) {
    const laid = foldLaidAt(uv);
    if (!laid) return null;
    const { step, sheet, others: rest, from } = laid, hint = sheet.topUnfoldHint;
    const [a, b, more] = step.folds || [plainFoldOf(step)], type = step.type === 'wall' ? step.foldDir : a.foldType || a.type;
    // Both ears folded at once go on moving alike, and so do a flap in front and the one behind it
    const alike = b && (step.behind || Math.hypot(a.p1[1] - b.p1[1], a.p2[1] - b.p2[1], a.p1[0] + b.p1[0] - a.p2[0] - b.p2[0]) < 1e-6);
    if ((type !== 'valley' && type !== 'mountain') || (b && !alike) || more) return null;
    if (!opensWithoutOthers(hint)) return null;
    const flap = b ? sheet.unfoldHints.find(q => q.step === step && isInSheets(q.movingUVs, uv)) : hint;
    if (!flap || (step.behind && flap.subFoldIdx)) return null; // the other ear lies on this one, or this is the flap behind
    const open = materialPointAt(hint.evaluateUnfold(1, { progress: 1, bend: false }).faces, uv, 0.05);
    const S = state.dragStart, way = open && sub(open, S), high = open && Math.hypot(way.x, way.y) / 2;
    if (!open || high < 0.12) return null; // (held by the ridge itself: that cannot be laid elsewhere)
    // A corner folded in has one tip. Who takes it a little to any side wants it to lie elsewhere;
    // a corner of a sheet folded in half is where the next fold starts just as well.
    const off = (p) => high - ((p.x - S.x) * way.x + (p.y - S.y) * way.y) / (2 * high);
    const others = state.compiledPlanar.finalState.faces.filter(f => isInSheets(flap.movingUVs, uvPolyCentroid(f.uvs)))
      .flatMap(f => f.pts.filter(p => Math.hypot(p.x - S.x, p.y - S.y) > 0.02).map(off));
    const tip = !step.way && !state.dragByEdge && !state.dragInside && high > 1.25 * Math.max(0, ...others);
    // (the end of a neck goes along when it is pulled aside; towards the neck it is folded over, for a head)
    const { evaluate } = sheet.compiledSteps[rest.length], before = (sheet.compiledSteps[rest.length - 1]?.endState || sheet.initState).faces;
    return {
      step, from, hint, flap, type, evaluate, before, others: rest, mirror: !!b && !step.behind, behind: !!step.behind, scope: a.layerScope === 'all' ? 'all' : 'top',
      open, tip, aside: !!step.way, isLoose: !!step.loose && !step.way,
    };
  }

  let slidesAgain = false; // (what turns out to be no shift after all is not tried once more in the same breath)

  /**
   * A fold need not lie right at once. The hand takes the flap again and moves it: the crease goes
   * along, as if the paper had been laid there in the first place.
   */
  function slideLastFold(sx, sy, w, h) {
    const { dragSoft: soft, dragStart: at } = state;
    if (!soft || state.dragReopened || slidesAgain || (isWholeStackGrip() && !turnsAllOver(sx, sy, w, h))) return false;
    const [home, open] = [at, soft.open].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    // The corner goes just as far as the finger does
    const offset = state.dragOffset || { x: home.x - dragStartX, y: home.y - dragStartY, sx: dragStartX, sy: dragStartY };
    if (!state.dragOffset) ({ x: sx, y: sy } = underFinger(sx, sy, offset));
    const sheet = sheetInHand(state.compiledPlanar.finalState.faces), reach = slideReach(Math.hypot(open.x - home.x, open.y - home.y), soft.isLoose);
    if (goesOver({ at, open: soft.open, tip: soft.tip, sheet, reach }, state.dragInside, sx, sy, w, h)) return false;
    if (!state.dragOffset) {
      state.dragOffset = offset;
      [dragStartX, dragStartY] = [home.x, home.y];
      keepPressed();
      state.dragPressPt = null;
    }
    const held = gripNow(); // (to come back to)
    const slid = { ...soft, at, held, sheet, reach, sure: null, turnsAt: turningPointOf(soft) };
    if (soft.scope === 'all' || isWholeStackGrip()) state.dragScopeMode = soft.scope === 'all' ? 'all' : 'single';
    if (!holdAnew(soft.others, soft.flap, w, h)) { // (of two flaps folded at once the hand holds this one)
      Object.assign(state, held, { dragSoft: null });
      return false;
    }
    state.dragReopened.left = true;
    Object.assign(state, { dragSlid: slid, dragOffset: held.dragOffset, dragMotion: 'fold', dragLift: 0.16 });
    slidesAgain = true;
    try {
      updateDirectDragFold(sx, sy, w, h);
    } finally {
      slidesAgain = false;
    }
    if (state.dragSlid === slid && !foldsAlike(slid, Math.hypot(sx - home.x, sy - home.y))) {
      takeBackReopened();
      Object.assign(state, held, { dragSlid: null, dragSoft: null });
      [dragStartX, dragStartY] = [home.x, home.y];
      return false;
    }
    updateFreeBanner();
    return true;
  }

  /** With all the sheets in the hand: does this pull take a large part of the paper over? Nobody pulls a tip aside for that. */
  function turnsAllOver(sx, sy, w, h) {
    const { dragStart: S } = state, X = screenToPlane(sx, sy, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1)), crease = X && creaseFromTip(S, X);
    return !!crease && pullsFoldAlong(state.compiledPlanar.finalState.faces, S, crease, false, w, h);
  }

  /** Is the fold shifted by hand still the same one? It may have been made in a way the hand does not fold. */
  function foldsAlike({ hint, behind }, shiftedPx) {
    const { dragPlaced: made, dragLiveCompiled: compiled } = state;
    if (!made || made.asItWas || made.pocket === 'wall') return true; // (the end of a box goes on up between its walls)
    if ((made.limited && made.shortPx > shiftedPx + 28) || (behind && !made.isBehind)) return false;
    const share = uvAreaOf(compiled.evaluate(0, { progress: 0, bend: false }).faces.filter(f => f.moving).map(f => f.uvs)) / uvAreaOf(hint.movingUVs);
    return share > 0.55 && share < 1.8;
  }

  /** Is the hand on its way to where the flap lies open? */
  function opensFlap(home, open, x, y, w, h) {
    return readFlapPull({ home, ends: openSpots(home, open, w, h), ...pullOfHand(x, y, w, h) }).opens;
  }

  /**
   * The edge of the flap folded last lies on the spine of another one, as when a wing is lined up with the keel,
   * and is pulled on past it. Nobody opens a page right at its spine: it is the edge that is to lie farther over.
   */
  function goesPastSpine(sx, sy, w, h) {
    const { dragStart: S, dragSoft: soft, dragPickedFaceUV: uv, compiledPlanar: { finalState: { faces } } } = state;
    const crease = creaseFromTip(S, add(S, wayOfHand(sx, sy, w, h)));
    if (!crease || !pullsFoldAlong(sheetInHand(faces), S, crease, state.dragInside, w, h)) return false;
    soft.atSpine ??= openHints().filter(hint => hint.foldId !== soft.hint.foldId && isInSheets(hint.movingUVs, uv)).every((hint) => {
      const [shut, open] = [0, 1].map(k => hint.evaluateUnfold(k, { progress: k, bend: false }).faces);
      const wayAt = (q) => { const [a, b] = [shut, open].map(all => materialPointAt(all, q, 1e-3)); return a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : 0; };
      return wayAt(uv) < 0.25 * Math.max(...hint.movingUVs.flat().map(wayAt));
    });
    return soft.atSpine;
  }

  /**
   * A crease that starts at a corner, or where another crease ends, goes on starting there: a wing laid a little farther
   * over turns about the nose of the plane. That point, if the edge in the hand (or one at the corner in it) runs into it.
   */
  function turningPointOf({ step, flap, before }) {
    const { dragStart: S, dragByEdge, dragInside, dragHeldEdge, compiledPlanar: { finalState: { faces } } } = state;
    const { p1, p2 } = step.folds?.[flap.subFoldIdx || 0] || plainFoldOf(step) || {}, sheet = sheetInHand(faces);
    if (!p1 || dragInside) return null;
    const P = v3(p1[0], p1[1], 0), u = norm(sub(v3(p2[0], p2[1], 0), P)), found = [];
    for (const { a, b } of dragByEdge ? [dragHeldEdge].filter(Boolean) : edgesMeetingAt(sheet, S)) {
      const e = norm(sub(b, a)), turn = u.x * e.y - u.y * e.x, d = sub(a, P);
      if (Math.abs(turn) < 0.05) continue;
      const at = add(P, scale(u, (d.x * e.y - d.y * e.x) / turn));
      const uvs = sheet.flatMap(f => f.uvs.filter((_, i) => Math.hypot(f.pts[i].x - at.x, f.pts[i].y - at.y) < 0.02));
      if (uvs.some(q => before.some(f => f.uvs.some(o => Math.hypot(o.u - q.u, o.v - q.v) < 1e-3)))) found.push(at);
    }
    return found.length === 1 ? found[0] : null;
  }

  /** Which way on the screen does the held tip run back along its own middle? That way it is folded. */
  function ownWayOfTip(w, h) {
    const { dragStart: S, dragPickedFaceUV: uv, dragByEdge, dragInside, dragTip: known, compiledPlanar: { finalState: { faces } } } = state;
    if (dragByEdge || dragInside || !uv) return null;
    if (known?.S !== S || known.uv !== uv || known.of !== faces) {
      const held = findHeldFace(faces, [uv.u, uv.v]);
      state.dragTip = { S, uv, of: faces, axis: held < 0 ? null : tipAxis(faces, [held], S) };
    }
    const { axis } = state.dragTip;
    if (axis === null) return null;
    const [from, to] = [S, add(S, v3(Math.cos(axis) * 0.1, Math.sin(axis) * 0.1, 0))].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    return { x: to.x - from.x, y: to.y - from.y };
  }

  /** Which way the held edge runs on the screen, and how far it may drift along under a hand that opens the flap. */
  function driftOfEdge(home, open, w, h) {
    const { dragByEdge, dragHeldEdge: held } = state;
    if (!dragByEdge || !held?.a) return null;
    const [a, b] = [held.a, held.b].map(p => projectPoint(worldToCamera(p, lastCam), w, h)), L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { u: { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, most: 0.4 * Math.hypot(open.x - home.x, open.y - home.y) };
  }

  /** Where on the screen the hand may go to open its flap. */
  function openSpots(home, open, w, h) {
    const { u, most } = driftOfEdge(home, open, w, h) || {};
    return [open, ...(u ? [-most, most].map(d => ({ x: open.x + u.x * d, y: open.y + u.y * d })) : [])];
  }

  /**
   * Where the hand is on the way this flap swings, and where on that way it came from: as if it had taken
   * the very corner, and as if the edge it holds had not drifted along.
   */
  function onSwingRoute(scr, x, y, w, h) {
    const [open, shut] = [scr[0], scr[scr.length - 1]], { u, most } = driftOfEdge(shut, open, w, h) || {};
    // (an edge that turns on its way over has no such direction)
    const drifts = u && Math.abs((open.x - shut.x) * u.x + (open.y - shut.y) * u.y) < 0.6 * most, on = (q) => (drifts ? withoutDrift(scr, q.x, q.y, u, most) : q);
    // The finger stays on the spot of the paper it took, or it takes the corner itself to its place
    const taken = spotTaken(w, h), home = taken?.home, isShut = home && Math.hypot(home.x - shut.x, home.y - shut.y) < 3;
    const gone = taken && wayOfCorner(taken.beside, taken.way, isShut ? { x: open.x - shut.x, y: open.y - shut.y } : { x: 0, y: 0 });
    const itself = { ...on({ x, y }), from: { x: dragStartX, y: dragStartY } };
    if (!gone) return itself;
    const kept = { ...on({ x: home.x + gone.x, y: home.y + gone.y }), from: home };
    const more = swingRouteGap(scr, kept.x, kept.y) - swingRouteGap(scr, itself.x, itself.y);
    if (state.dragKeepsSpot === null || Math.abs(more) > 6) state.dragKeepsSpot = more <= 0;
    return state.dragKeepsSpot ? kept : itself;
  }

  /** The finger on the spot of the paper where it came down: how far `beside` the corner that is, and which `way` it has gone since. */
  function spotTaken(w, h, { dragTaken: p, dragStart } = state) {
    const { dragFinger: f } = state;
    if (!p || !f || p.at !== dragStart || Math.hypot(p.dx, p.dy) < 3) return null;
    // (further away the paper is smaller, and so is what lies between the two)
    const home = projectPoint(worldToCamera(dragStart, lastCam), w, h), k = paperPixelScale(dragStart, w, h) / p.scale, beside = { x: p.dx * k, y: p.dy * k };
    return { home, beside, way: { x: f.x - home.x - beside.x, y: f.y - home.y - beside.y } };
  }

  /** The pull of the hand on the screen, from where to where: that of the finger itself, if it still holds what it took. */
  function pullOfHand(sx, sy, w, h, held = state) {
    const { home, beside, way } = spotTaken(w, h, held) || {};
    const from = home ? { x: home.x + beside.x, y: home.y + beside.y } : { x: dragStartX, y: dragStartY };
    return { startX: from.x, startY: from.y, x: home ? from.x + way.x : sx, y: home ? from.y + way.y : sy };
  }

  /**
   * Could the last fold be meant, not a new one across its flap? Who pulls a flap aside does not fold
   * it. That shows in the way the hand sets out; how far it goes afterwards makes no difference.
   */
  function pullsFoldAlong(sheet, S, { u, radius }, inside, w, h, share = 0.38, open = null) {
    const foot = sub(S, scale(u, Math.min(radius, 14 / paperPixelScale(S, w, h))));
    return pullsOffPaper(sheet, S, { u, foot }, inside, share) || (!!open && takesHingeAlong(sheet, S, open, { u, foot })) || (!inside && !state.dragByEdge && pullsTipAside(sheet, S, u, share > 0.5 ? 15 : share < 0.3 ? 45 : 24));
  }

  /** Pulled back further than a shift would go: is the flap meant to open or to be folded on? */
  function goesOver({ at, open, tip, sheet, reach, held = state }, inside, sx, sy, w, h, share) {
    const [home, end] = [at, open].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    if (Math.hypot(sx - home.x, sy - home.y) <= reach) return false;
    const X = screenToPlane(sx, sy, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1));
    const crease = X && creaseFromTip(at, X);
    return readFlapPull({ home, ends: openSpots(home, end, w, h), startX: home.x, startY: home.y, x: sx, y: sy, ...(spotTaken(w, h, held) && pullOfHand(sx, sy, w, h, held)) }).opens
      || (!!crease && !pullsFoldAlong(sheet, at, crease, inside, w, h, share, tip ? open : null));
  }

  function leaveSlide(sx, sy, w, h) {
    const { dragSlid: slid } = state;
    if (!slid) return;
    const home = projectPoint(worldToCamera(slid.at, lastCam), w, h), way = { x: sx - home.x, y: sy - home.y };
    if (Math.hypot(way.x, way.y) <= slid.reach) return;
    // Asked again when the hand turns another way after all, or has gone a good deal farther: the first bit of a
    // pull tells little about its direction. If it is not a sharp turn that has to be plain
    const turned = slid.sure ? handAngleBetween(way.x, way.y, slid.sure.x, slid.sure.y) : 90;
    if (turned < 20 && Math.hypot(way.x, way.y) < 1.6 * Math.hypot(slid.sure.x, slid.sure.y)) return;
    slid.sure = goesOver(slid, slid.held.dragInside, sx, sy, w, h, turned < 50 ? 0.25 : undefined) ? null : way;
    if (slid.sure) return;
    takeBackReopened();
    Object.assign(state, slid.held, { dragSlid: null, dragSlideOver: true });
    [dragStartX, dragStartY] = [home.x, home.y];
  }

  /** All that is known about the paper in the hand, to come back to after trying something. */
  const heldNow = () => Object.fromEntries(Object.entries(state).filter(([k]) => /^(drag|freeSteps|compiledPlanar|playPos|snapPoints|lineSnapPoints|unpressed|lastSnapId)/.test(k)));

  /** The last fold cannot be shifted to where the hand is, it stops `short` of it. Would a new one get there? */
  function foldsAnewInstead(sx, sy, w, h, short) {
    const { dragSlid: slid } = state, start = [dragStartX, dragStartY], T = performance.now(), { tried } = slid;
    // (asked now and then on the way, and once more where the hand stops)
    if (tried && (Math.hypot(sx - tried.x, sy - tried.y) < 4 || T - tried.at < tried.wait)) return false;
    const home = projectPoint(worldToCamera(slid.at, lastCam), w, h);
    const now = heldNow();
    takeBackReopened();
    Object.assign(state, slid.held, { dragSlid: null, dragSoft: null, dragSlideOver: true });
    [dragStartX, dragStartY] = [home.x, home.y];
    tryingOut = true;
    let gets = false;
    try {
      updateDirectDragFold(sx, sy, w, h);
      const { dragPlaced: made } = state;
      gets = !!made && (!made.limited || made.shortPx < short - 28);
    } finally {
      tryingOut = false;
      if (!gets) {
        Object.assign(state, now);
        [dragStartX, dragStartY] = start;
      }
    }
    if (gets) {
      if (state.dragSnapped) clickInPlace();
      return true;
    }
    slid.tried = { x: sx, y: sy, at: performance.now(), wait: Math.max(120, (performance.now() - T) * 8) };
    return false;
  }

  /** The hand let go: what was opened on the way stays opened. Returns the paper it all began with. */
  function keepReopened() {
    const re = state.dragReopened;
    if (!re) return null;
    state.dragReopened = null;
    if (state.dragSlid) return { ...re.before, slid: state.dragSlid.from };
    state.freeRedo = [];
    saveFreeDraft();
    syncUI();
    return re.before;
  }

  /** Add the fold just made, unless it only put an opened flap back where it had been. */
  function addDraggedFold(step, endState, before) {
    if (step.type === 'reangle') return addTurn(step, endState.faces);
    const slid = before && before.slid >= 0 ? asItLay(before.steps, before.slid) : null;
    if (!before || !liesAlike(endState?.faces, before.faces)) {
      const added = addFreeStep(slid ? { ...step, ...(slid.note ? { note: slid.note } : {}), was: slid } : step, 0, true);
      if (added !== false || !slid) return added;
    }
    state.freeSteps = before.steps;
    state.unpressedSpringback = before.spring;
    clearInteractiveDraft();
    rebuildCompiledTimeline();
    state.playPos = state.freeSteps.length;
    state.playing = false;
    saveFreeDraft();
    syncUI();
    return true;
  }

  /** Push the current swing angle into the live-drag state the renderer reads. */
  function showHingePose() {
    const hg = state.dragHinge;
    const deg = hg.t * hg.maxDeg;
    const shown = state.dragHingeHeld ? snapStandingAngle(deg, flapPx(hg)) : deg;
    // (other paper may stand in the way of laying it flat: there it stops)
    const leans = hg.maxDeg < 180 && hg.maxDeg > hg.startDeg && hg.t > 0.985;
    const atRest = deg <= 12 ? 'open' : deg >= 168 ? 'flat' : leans ? 'stop' : '';
    if (atRest && state.lastSnapId !== `hinge-${atRest}`) {
      state.lastSnapId = `hinge-${atRest}`;
      if (Math.abs(deg - hg.startDeg) > 20) { triggerHaptic(8); paperAudio.snapTick(); }
    } else if (!atRest) state.lastSnapId = '';
    state.dragCancelZone = false;
    state.dragIsUnfold = true;
    state.dragAngleSnap = 0;
    state.dragBlocked = '';
    state.dragSnapped = !!atRest;
    state.dragCrease = null;
    state.dragMirrorCrease = null;
    state.dragAlignLine = null;
    state.dragLiveStep = null;
    state.dragLiveCompiled = hg.compiled;
    state.dragLiveKey = '';
    state.dragProgress = Math.max(0, Math.min(1, shown / hg.maxDeg));
    state.dragUnfoldGhost = hg.path.samples[0].p;
    state.dragCurrent = hg.path.samples[Math.round(hg.t * (hg.path.samples.length - 1))].p;
    state.dragSnapLabel = atRest === 'open' ? t('unfoldSnapOrigin')
      : leans ? t('foldStopLabel')
      : state.dragHingeHeld ? t('handStandLabel', Math.round(shown)) : `${Math.round(shown)}°`;
  }

  /**
   * Nearest landing spot that lines paper up exactly. Held by an edge, the paper may slide
   * sideways under the finger, so mostly the distance to the target line counts; but the way the
   * hand went tells how the edge is to turn, the more so the shorter the pull. `angSnap`: a clean angle
   * would do as well, the hand is `askewPx` beside that way. `keeps`: is this the place it is held at now?
   */
  function findAlignTarget(sx, sy, w, h, radiusPx, tremor, angSnap, askewPx, keeps, accept) {
    const S = state.dragStart;
    const toScr = (p) => projectPoint(worldToCamera(p, lastCam), w, h), home = toScr(S);
    let best = null;
    for (const tg of state.dragAlignTargets || []) {
      const q = toScr(v3(tg.x, tg.y, 0));
      const a = toScr(tg.line.a), b = toScr(tg.line.b);
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const along = ((sx - q.x) * (b.x - a.x) + (sy - q.y) * (b.y - a.y)) / L;
      const across = ((sx - q.x) * (b.y - a.y) - (sy - q.y) * (b.x - a.x)) / L;
      const slack = state.dragByEdge && tg.kind !== 'scar' && !tg.beside ? Math.min(1, Math.hypot(0.3, tremor * 6 / Math.max(1, Math.hypot(q.x - home.x, q.y - home.y)))) : 1;
      const d = Math.hypot(across, along * slack);
      // Where nothing is to be seen on the paper, the hand has to come closer
      let limit = radiusPx * (tg.kind === 'slant' || tg.kind === 'half' ? 0.75 : 1), askew = 0;
      if (angSnap && !(state.dragByEdge && angSnap.kind === 45)) { // (hardly ever is an edge meant to be folded askew)
        const f = creaseFromTip(S, v3(tg.x, tg.y, 0));
        const sameDir = f && Math.abs(f.dir.x * angSnap.dir.x + f.dir.y * angSnap.dir.y) > 0.9997;
        // (an edge is folded to a line far more often than just anywhere, parallel to where it was)
        const room = state.dragByEdge ? Math.min(radiusPx * 0.7, Math.hypot(tremor * 2.05, askewPx)) * (limit / radiusPx) : radiusPx * 0.45;
        if (!sameDir) limit = tg.isTwin || tg.whole ? radiusPx * 0.75 : room;
        if (!sameDir && state.dragByEdge && !tg.isTwin && !tg.whole) askew = 0.8; // (an edge pulled straight is to stay parallel)
      }
      const doubt = snapDoubt(tg.kind, d, tremor) + askew + (tg.doubt || 0) - (tg.isTwin ? 0.8 : 0);
      if (d < limit * (keeps(tg) ? 1.15 : 1) && (!best || doubt < best.doubt) && accept(tg, doubt)) best = { d, doubt, tg };
    }
    return best;
  }

  /** Screen-space ridges of the last fold that still spring open and can be rubbed flat. */
  function getSpringyRidges(w, h) {
    if (!state.unpressedSpringback || !state.paperPhysics || !lastCam || state.playPos < state.freeSteps.length) return [];
    if (glance?.isPast || laterFolds) return []; // (the paper lies there as it was before that fold)
    const segs = [];
    try {
      const fr = state.unpressedSpringback.compiled.evaluate(1, { progress: 1, bend: false });
      for (const g of fr?.guides || []) {
        if (!g?.p1 || !g?.p2) continue;
        const cl = ridgeOnPaper(g, fr.faces);
        if (!cl) continue;
        const seen = (p) => { const c = worldToCamera(p, lastCam); return c.z > 0.1 ? projectPoint(c, w, h) : null; };
        let { p1, p2 } = cl, s1 = seen(p1), s2 = seen(p2);
        if (!s1 || !s2) continue;
        const short = 26 / Math.hypot(s2.x - s1.x, s2.y - s1.y);
        if (short > 1) { // (a beak, a narrow hem: one strokes across it, a little further than it goes)
          const mid = scale(add(p1, p2), 0.5);
          [p1, p2] = [p1, p2].map(p => add(mid, scale(sub(p, mid), short)));
          [s1, s2] = [p1, p2].map(seen);
          if (!s1 || !s2) continue;
        }
        segs.push({ s1, s2, p1, p2 });
      }
    } catch { /* a ridge we cannot locate is simply not rubbable */ }
    return segs;
  }

  function ridgesNear(segs, x, y, tol) {
    return segs.filter(({ s1, s2 }) => {
      const dx = s2.x - s1.x, dy = s2.y - s1.y;
      const k = Math.max(0, Math.min(1, ((x - s1.x) * dx + (y - s1.y) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - (s1.x + dx * k), y - (s1.y + dy * k)) <= tol;
    });
  }

  const RUB_ENOUGH = 0.5; // (share of the ridge: a stroke over the middle of it, as shown, does it)

  /** Fingertip sliding along the ridge: the paper goes flat exactly as far as it was rubbed. */
  function rubCreaseTo(x, y) {
    const rub = state.creaseRub;
    const sp = state.unpressedSpringback;
    if (!rub || !sp) return;
    const before = rub.coverage;
    const on = advanceCreaseRub(rub, x, y, withFinger() ? 40 : 30);
    rub.pointer = { x, y };
    if (on && rub.coverage > before) {
      sp.targetP = rub.restP + (1 - rub.restP) * Math.min(1, rub.coverage / RUB_ENOUGH);
      paperAudio.rustle(0.55);
      if (Math.floor(rub.coverage * 8) > Math.floor(before * 8)) triggerHaptic(5);
    }
    if (rub.coverage >= RUB_ENOUGH) {
      learnRub(true);
      rubbedOn = mayBringCorner(rub);
      rubbedFrom = rubbedOn && { pt: rub.hp.grab.pt, segs: rub.segs };
      state.creaseRub = null;
      gestureMode = 'unfold-hold-done';
      paperAudio.stopRustle();
      canvas.style.cursor = '';
      pressUnpressedCrease();
    }
  }

  let rubbedOn = null; // the finger that has pressed a ridge is still down, and set off with the corner in which the ridge begins: { hp, ends, still, timer }

  /** A pointed corner may be taken along its own ridge to fold the paper in half once more, or to its middle: where it would come to lie. */
  function mayBringCorner({ hp, segs }) {
    if (!hp?.grab || hp.grab.edge || paperAngleAt(state.compiledPlanar.finalState.faces, hp.grab.pt) > 100) return null;
    const ends = segs.flatMap(({ s1, s2 }) => [s1, s2]), off = (p) => Math.hypot(p.x - hp.sx, p.y - hp.sy);
    const [near, far] = [Math.min, Math.max].map(pick => ends.find(p => off(p) === pick(...ends.map(off))));
    return { hp, ends: [far, { x: (near.x + far.x) / 2, y: (near.y + far.y) / 2 }], still: null, timer: 0 };
  }

  /** The ridge is pressed. A finger that comes to rest in such a place has brought its corner there: now the paper comes along. */
  function bringsCorner(e, x, y, w, h) {
    const on = rubbedOn, since = on.still?.at;
    on.still = trackStillness(on.still, x, y, performance.now(), withFinger() ? 6 : 4);
    if (on.still.at === since) return;
    clearTimeout(on.timer);
    if (!on.ends.some((p, i) => Math.hypot(x - p.x, y - p.y) <= (withFinger() ? 40 : 28) / (i + 1))) return;
    on.timer = setTimeout(() => {
      if (rubbedOn !== on || gestureMode !== 'unfold-hold-done' || activePointers.size !== 1) return;
      learnRub(false);
      liftsAfterAll(on.hp, e, x, y, w, h);
    }, HAND_AIM_MS);
  }

  function updateDirectDragFold(sx, sy, w, h) {
    if (!state.dragStart || !lastCam || !state.compiledPlanar) return;
    const lowering = state.settle && state.settle.kind === 'lower';
    if (!lowering) leaveSlide(sx, sy, w, h);
    lastDragSx = sx; lastDragSy = sy; lastDragW = w; lastDragH = h;
    state.dragPointer = { x: sx, y: sy };
    const S = state.dragStart;
    const ground = screenToPlane(sx, sy, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1));
    const rawPt = ground ? v3(ground.x, ground.y, 0) : S;
    const re = state.dragReopened;
    if (re && !re.left && !lowering) {
      // Just opened: the paper lies still until the hand sets out again
      const d = Math.hypot(sx - dragStartX, sy - dragStartY);
      re.near = Math.min(re.near, d);
      if (d < Math.max(re.room, re.near + 14)) {
        state.dragCancelZone = true;
        state.dragCurrent = S;
        return;
      }
      re.left = true;
    }
    // Swinging a flap, opening one and making a new fold start alike. After the first bit of
    // the pull it is clear which one it is; from then on the paper never changes its mind
    // unless the hand goes back to where it started.
    if (!lowering && isBackHome(sx, sy, w, h)) {
      putBackHome(w, h);
      paperAudio.crease(0.3);
      triggerHaptic(8);
      return;
    }
    if (state.dragHome && !lowering) {
      if (isAtHome(state.dragHome, sx, sy, w, h)) return; // (it stays there, until the hand sets out once more)
      state.dragHome = null;
    }
    const pulled = Math.hypot(sx - dragStartX, sy - dragStartY);
    if (!lowering && (pulled < 18 || (state.dragAltFree && state.dragMotion !== 'fold'))) state.dragMotion = '';
    if (re?.home && !lowering && !state.dragSlid && pulled >= 18) {
      const isBack = comesHome(sx, sy, w, h);
      if (isBack && state.dragMotion !== 'fold') foldAsItLies();
      else if (!isBack && re.isBack) state.dragMotion = '';
      re.isBack = isBack;
    }
    state.dragPullSure = pulled >= 40;
    if (!lowering && (state.dragFar.of !== S || pulled > state.dragFar.px)) state.dragFar = { of: S, px: pulled };
    const settleMotion = (kind) => { if (state.dragPullSure) state.dragMotion = kind; };
    if (!lowering) foldTurnsIntoOpening(sx, sy, w, h);
    if (!lowering && (!state.dragMotion || state.dragMotion === 'fold') && !chooseLeg(rawPt.x - S.x, rawPt.y - S.y) && !state.dragMotion) chooseGrip(wayOfHand(sx, sy, w, h));
    if (state.dragSoft && !state.dragSlideOver && !lowering) {
      const [home, open] = [S, state.dragSoft.open].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
      if (pulled > slideReach(Math.hypot(open.x - home.x, open.y - home.y), state.dragSoft.isLoose)) state.dragSlideOver = true;
      else if (pulled > 5 && !isGripOpen(wayOfHand(sx, sy, w, h)) && handHurry() < 0.5 && (state.dragSoft.tip || (!state.dragSoft.aside && (opensFlap(home, open, sx, sy, w, h) || goesPastSpine(sx, sy, w, h)))) && slideLastFold(sx, sy, w, h)) return;
    }
    if (!lowering && foldsBackThere(sx, sy, w, h)) return;
    if (state.dragHinge && !state.dragAltFree && (!state.dragMotion || state.dragMotion === 'swing') && updateHingeSwing(sx, sy, w, h)) {
      settleMotion('swing');
      return;
    }
    state.dragAlignLine = null;

    // 1. Physical Drag-to-Unfold: when multiple folded corners meet (e.g. Blintz center or two
    //    separate flaps folded to the same spot), pick the flap whose unfold arc matches the
    //    drag direction and/or clicked face UV, and emit unfoldTarget when needed.
    const singles = openHints();
    const singleHintList = singles.length
      ? singles
      : (state.compiledPlanar.topUnfoldHint ? [state.compiledPlanar.topUnfoldHint] : []);
    const hintList = (state.dragScopeMode === 'all' && state.compiledPlanar.wholeUnfoldHints?.length > 0)
      ? [...state.compiledPlanar.wholeUnfoldHints, ...singleHintList]
      : singleHintList.filter(opensWithoutOthers);
    let bestUnfold = null;
    const arcSag = (arc) => handPathSag([arc.pair.folded, arc.pair.mid, arc.pair.unfolded]
      .map(p => projectPoint(worldToCamera(p, lastCam), w, h)));
    const mayUnfold = !(isHandMode() && state.handFlapAction === 'crease');
    if (hintList.length > 0 && !state.dragAltFree && !lowering && mayUnfold && state.dragMotion !== 'fold') {
      const dragDx = rawPt.x - S.x;
      const dragDy = rawPt.y - S.y;
      const dragLen = Math.hypot(dragDx, dragDy);
      const dvx = dragLen > 0.04 ? dragDx / dragLen : 0;
      const dvy = dragLen > 0.04 ? dragDy / dragLen : 0;
      const uvPt = state.dragPickedFaceUV;
      const ptInUV = (p, poly) => {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const xi = poly[i].u, yi = poly[i].v, xj = poly[j].u, yj = poly[j].v;
          if (((yi > p.v) !== (yj > p.v)) && (p.u < ((xj - xi) * (p.v - yi)) / (yj - yi + 1e-12) + xi)) inside = !inside;
        }
        return inside;
      };
      const enterPx = withFinger() ? 34 : 26;
      const keepPx = enterPx * 2.1;

      const readPull = (pair, was) => {
        const [home, open] = [pair.folded, pair.unfolded].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
        return readFlapPull({ home, ends: openSpots(home, open, w, h), ...pullOfHand(sx, sy, w, h), was, folds: ownWayOfTip(w, h) });
      };

      if (state.dragIsUnfold && state.dragUnfoldArc && state.dragUnfoldArc.hint) {
        const hit = closestOnUnfoldArc(state.dragUnfoldArc, sx, sy, w, h);
        const pull = readPull(state.dragUnfoldArc.pair, true);
        if (state.dragMotion !== 'unfold') state.dragPullSure &&= pull.sure;
        if (state.dragMotion === 'unfold' || (pull.opens && hit.distPx < keepPx + arcSag(state.dragUnfoldArc))) {
          bestUnfold = { hint: state.dragUnfoldArc.hint, pair: state.dragUnfoldArc.pair, arc: state.dragUnfoldArc, hit };
        }
      }

      if (!bestUnfold) {
        let bestScore = Infinity;
        for (const hnt of hintList) {
          if (!hnt || !hnt.pairs || isOnHinge(hnt) || (isWholeStackGrip() && hnt.isTop)) continue;
          const heldPairs = (state.dragGrabPairs || []).filter(g => g.hint === hnt).map(g => g.pair);
          const uvMatch = !!(uvPt && hnt.movingUVs && hnt.movingUVs.some(poly => ptInUV(uvPt, poly)));
          // Only the flap between the fingers can open, not another one that ends nearby
          if (uvPt && hnt.movingUVs && !uvMatch) continue;
          // By hand it has to be the very spot that is held, and it has to come off what lies there
          for (const pair of state.dragGrabPairs && state.dragScopeMode !== 'all' ? heldPairs : [...heldPairs, ...hnt.pairs]) {
            const dFold = Math.hypot(pair.folded.x - S.x, pair.folded.y - S.y);
            if (dFold >= 0.36) continue;
            if (dragLen > 0.04) {
              const ux = pair.unfolded.x - pair.folded.x;
              const uy = pair.unfolded.y - pair.folded.y;
              const uLen = Math.hypot(ux, uy) || 1;
              const align = (dvx * ux + dvy * uy) / uLen;
              const pull = readPull(pair, false);
              state.dragPullSure &&= pull.sure;
              if (!pull.opens) continue;
              const arc = buildUnfoldArc(pair);
              if (!arc) continue;
              const hit = closestOnUnfoldArc(arc, sx, sy, w, h);
              if (hit.distPx >= enterPx + arcSag({ pair })) continue;
              const isSingleHint = Number.isInteger(hnt.subFoldIdx);
              const isWholeHint = !!hnt.isWholeStack || !isSingleHint;
              const scopeBias = state.dragScopeMode === 'all'
                ? (isWholeHint ? -32 : 28)
                : (isSingleHint ? -24 : (hnt.isWholeStack ? 26 : 0));
              const score = hit.distPx - align * 18 - (uvMatch ? 12 : 0) + scopeBias;
              if (score < bestScore) {
                bestScore = score;
                bestUnfold = { hint: hnt, pair, arc: { ...arc, pair, hint: hnt }, hit };
              }
            } else {
              const isSingleHint = Number.isInteger(hnt.subFoldIdx);
              const isWholeHint = !!hnt.isWholeStack || !isSingleHint;
              const scopeBias = state.dragScopeMode === 'all'
                ? (isWholeHint ? -45 : 35)
                : (isSingleHint ? -30 : (hnt.isWholeStack ? 30 : 0));
              const score = dFold * 100 - (uvMatch ? 40 : 0) + scopeBias;
              if (score < bestScore) {
                bestScore = score;
                const arc = buildUnfoldArc(pair);
                if (arc) {
                  const hit = closestOnUnfoldArc(arc, sx, sy, w, h);
                  bestUnfold = { hint: hnt, pair, arc: { ...arc, pair, hint: hnt }, hit };
                }
              }
            }
          }
        }
      }
    }
    state.dragUnfoldGhost = bestUnfold ? bestUnfold.pair.unfolded : null;
    if (bestUnfold && bestUnfold.arc && bestUnfold.hit) {
      const { hint, pair: unfoldPair, arc, hit } = bestUnfold;
      state.dragUnfoldArc = arc;
      const enterPx = (withFinger() ? 34 : 26) + arcSag(arc);
      const keepPx = enterPx + (withFinger() ? 37 : 29);
      const keep = state.dragMotion === 'unfold' || (state.dragIsUnfold ? hit.distPx < keepPx : hit.distPx < enterPx);
      const progressU = 1 - hit.phi / arc.total;
      // A tip rises steeply at first: the hand may be well on its way while the arc hardly shows it
      const [from, to] = [unfoldPair.folded, unfoldPair.unfolded].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
      const itsWay = pulled >= 18 && handAngleBetween(sx - dragStartX, sy - dragStartY, to.x - from.x, to.y - from.y) < 42;
      if (keep && (state.dragIsUnfold || progressU > 0.04 || !dragMoved || itsWay)) {
        const snapped = progressU > 0.9;
        if (snapped && state.lastSnapId !== 'unfold-origin') {
          state.lastSnapId = 'unfold-origin';
          clickInPlace();
        } else if (!snapped && state.lastSnapId === 'unfold-origin') {
          state.lastSnapId = '';
        }
        const step = makeUnfoldStep(hint.step, hint);
        if (state.dragMotion === 'unfold') {
          const deg = (hit.phi * 180) / Math.PI;
          const scr = unfoldArcOnScreen(arc, w, h), go = trackFlapOpening(arc.opening ||= {}, {
            scr, ...onSwingRoute(scr, sx, sy, w, h), deg, now: performance.now(), reach: withFinger() ? 34 : 26, drift: isEyeMoving(),
          });
          if (go === 'aside') {
            foldAsItLies();
            foldPinchedPaper(sx, sy, w, h, rawPt);
            return;
          }
          if (go && foldOnFromOpened(go, step, hint, deg, sx, sy, w, h)) return;
        }
        state.dragCancelZone = false;
        state.dragAngleSnap = 0;
        state.dragIsUnfold = true;
        state.dragSnapped = snapped;
        state.dragCurrent = snapped ? v3(unfoldPair.unfolded.x, unfoldPair.unfolded.y, 0) : rawPt;
        state.dragSnapLabel = snapped ? t('unfoldSnapOrigin') : t('unfoldDragOut');
        state.dragCrease = null;
        state.dragMirrorCrease = null;
        state.dragLiveStep = step;
        state.dragLiveCompiled = { evaluate: hint.evaluateUnfold };
        state.dragProgress = Math.max(0, Math.min(1, progressU));
        trackCarry(arc.carry ||= {}, state.dragProgress);
        settleMotion('unfold');
        if (state.dragMotion === 'unfold') makeRoomOnTheWay(progressU, unfoldPair.unfolded, () => hint.evaluateUnfold(1, { progress: 1, bend: false }).faces, sx, sy, w, h);
        return;
      }
    }
    foldPinchedPaper(sx, sy, w, h, rawPt);
    if (!state.dragCancelZone) settleMotion('fold'); // (nothing is decided as long as nothing folds)
  }

  /** The plane of a pinched sheet that is standing or tilted, facing the viewer; null on the table. */
  function tiltedGripPlane() {
    const uv = state.dragPickedFaceUV;
    const faces = state.compiledPlanar.finalState.faces;
    const face = uv ? faces[findHeldFace(faces, [uv.u, uv.v])] : null;
    if (!face) return null;
    let n = polyNormal(face.pts);
    if (Math.abs(n.z) > 0.9995 && face.pts.every(p => Math.abs(p.z || 0) < 0.01)) return null;
    const toEye = norm(sub(lastCam.eye, state.dragStart));
    if (dot(n, toEye) < 0) n = scale(n, -1);
    return { n, facing: dot(n, toEye), viewSide: dot(face.up || v3(0, 0, 1), n) >= 0 ? 1 : -1 };
  }

  /** The flap in the hand stands or leans: laid out like a sheet on the table, with all it can be aimed at. */
  function tableInHand(faces) {
    const { dragStart: S, dragPickedFaceUV: uv, dragPressPt: P, dragHeldEdge: held, dragTable: known } = state;
    if (known && known.of === faces && known.uv === uv && known.S === S) return known;
    const idx = findHeldFace(faces, [uv.u, uv.v]), laid = layOnTable(faces, idx, S), home = v3(0, 0, 0);
    const edge = held && { a: laid.put(held.a), b: laid.put(held.b) };
    // Where the finger came down, seen on the flap itself
    const [eye, press] = [lastCam.eye, P].map(p => p && laid.put(p)), k = P && Math.abs(eye.z - press.z) > 1e-6 ? eye.z / (eye.z - press.z) : 0;
    const aims = {
      dragStart: home, freeMirror: false, dragPoints: null, dragAlignTargets: null,
      dragPressPt: k > 0 ? { ...add(eye, scale(sub(press, eye), k)), z: 0 } : null,
      dragRefAngle: edge ? Math.atan2(edge.b.y - edge.a.y, edge.b.x - edge.a.x) : computeEdgeRefAngle(home, laid.faces),
      snapPoints: computeSnapPoints({ faces: laid.faces }),
    };
    const table = { ...laid, of: faces, uv, S, aims };
    onTheTable(table, () => {
      const face = laid.faces[findHeldFace(laid.faces, [uv.u, uv.v])];
      aims.dragPoints = pointsInSight(laid.faces);
      aims.dragAlignTargets = findLandings(laid.faces, { pt: home, face, edge, isRaised: true });
    });
    return (state.dragTable = table);
  }

  /** Whatever `look` finds out, it sees the flap in the hand as it lies on its table. */
  function onTheTable(table, look) {
    const cam = lastCam, was = Object.fromEntries(Object.keys(table.aims).map(k => [k, state[k]]));
    lastCam = table.see(cam);
    Object.assign(state, table.aims);
    try {
      return look();
    } finally {
      lastCam = cam;
      Object.assign(state, was);
    }
  }

  /** A crease in any plane, described the way creaseFromTip does for paper on the table. */
  function creaseInPlane(S, X, n) {
    const d = sub(X, S);
    const len = Math.hypot(d.x, d.y, d.z);
    if (len < 1e-4) return null;
    const u = scale(d, -1 / len);
    return { foot: add(S, scale(d, 0.5)), u, dir: norm(cross(u, n)), radius: len / 2, landing: X };
  }

  /** Screen pixels covered by one unit of paper around a point. */
  function paperPixelScale(P, w, h) {
    const at = (p) => projectPoint(worldToCamera(p, lastCam), w, h);
    const o = at(P), a = at(add(P, v3(0.1, 0, 0))), b = at(add(P, v3(0, 0.1, 0)));
    return Math.max(40, (Math.hypot(a.x - o.x, a.y - o.y) + Math.hypot(b.x - o.x, b.y - o.y)) * 5);
  }

  /** The faces of the sheet in the hand, across the creases that lie flat in it. */
  function sheetInHand(faces) {
    const uv = state.dragPickedFaceUV;
    const idx = uv ? findHeldFace(faces, [uv.u, uv.v]) : -1;
    if (idx < 0) return faces;
    if (state.dragInHand?.faces !== faces || state.dragInHand.idx !== idx) {
      state.dragInHand = { faces, idx, sheet: sheetAndCovers(faces, idx).sheet.map(i => faces[i]) };
    }
    return state.dragInHand.sheet;
  }

  /** The other sheets that are in the fingers, too, where the held one is taken by its ridge. */
  function sheetsBehindRidge(faces, S) {
    const { dragPickedFaceUV: uv } = state;
    return uv ? sheetsOverRidge(faces, [uv.u, uv.v], S).slice(1) : [];
  }

  /** Is there no other paper behind the part of the held sheet that this crease would fold? */
  function isClearBehind(faces, { foot, u }) {
    const sheet = sheetInHand(faces);
    const layer = sheet[0]?.layer || 0, away = isViewingBackSide() ? 1 : -1;
    const parts = sheet.flatMap(f => splitPolygonByPlane(f.pts, f.uvs, foot, u).pos || []);
    return !faces.some(f => ((f.layer || 0) - layer) * away > 0.05 && parts.some(p => sheetsOverlap(f.pts, p.pts)));
  }

  /** Faint marks ahead of the hand: they come and go softly. `isBack`: where the flap could be folded back instead of opening. */
  function markAhead(places, isBack = false) {
    for (const m of state.dragAhead) m.on = false;
    for (const { x, y, z = 0, kind, line = null } of places) {
      const known = state.dragAhead.find(m => Math.hypot(m.x - x, m.y - y, m.z - z) < 0.01 && m.isBack === isBack);
      if (known) known.on = true;
      else state.dragAhead.push({ x, y, z, kind, line, isBack, on: true, k: 0 });
    }
  }

  const isMarkedAhead = () => state.dragAhead.some(m => m.on);

  /** How many sheets lie one on the other in the corner of the flap that swings? (An edge is meant with all that hangs on it.) */
  function pliesInHand() {
    const { dragHinge: hg, dragStart: S, dragPicked, dragByEdge, dragInside } = state;
    if (dragPicked || dragByEdge || dragInside || holdsAllThere() || state.freeMirror) return 1;
    if (hg.plies === undefined) {
      const { faces } = state.compiledPlanar.finalState, { movingUVs } = flapSwung() || {};
      hg.plies = listSheetsAt(faces, S, isViewingBackSide() ? -1 : 1).filter(u => isInSheets(movingUVs, uvPolyCentroid(faces[u.face].uvs))).length;
    }
    return hg.plies;
  }

  /** A flap opened on the way, or shifted, and brought back to where it lay: there it is again, just as it was. */
  function liesAsBefore(sx, sy, w, h) {
    const dragProgress = Math.max(0.02, Math.min(0.995, 1 - (2 * Math.atan(state.dragLift)) / Math.PI));
    if (state.settle?.kind === 'lower') {
      if (state.dragPlaced?.asItWas) state.dragProgress = dragProgress;
      return !!state.dragPlaced?.asItWas;
    }
    const { dragSlid: slid } = state, { before } = state.dragReopened || {};
    if (!before) return false;
    if (slid ? !slid.back : state.freeSteps.length !== before.steps.length + 1) return false;
    const lay = projectPoint(worldToCamera(before.at, lastCam), w, h);
    if (!slid && Math.hypot(sx - lay.x, sy - lay.y) > (withFinger() ? 13 : 10)) return false;
    const { compiledSteps } = state.compiledPlanar, opened = compiledSteps[compiledSteps.length - 1];
    if (state.lastSnapId !== 'again') {
      triggerHaptic(8);
      paperAudio.snapTick();
    }
    markAhead([]);
    Object.assign(state, {
      lastSnapId: 'again', dragSnapped: true, dragAngleSnap: 0, dragAlignLine: null, dragSnapLabel: t('slideBackLabel'),
      dragCancelZone: false, dragOutwards: false, dragLimited: '', dragBlocked: '', dragCrease: null, dragMirrorCrease: null,
      dragCurrent: before.at, dragLiveKey: 'again', dragPlaced: { landing: before.at, limited: '', asItWas: true },
      dragLiveStep: { type: 'valley' }, // (only until it turns out that nothing has changed)
      dragLiveCompiled: {
        endState: before.sheet.compiledPlanar.finalState,
        evaluate: slid ? slid.evaluate : (k, opts = {}) => opened.evaluate(1 - k, { ...opts, progress: 1 - (opts.progress ?? k) }),
      },
      dragProgress,
    });
    return true;
  }

  /**
   * What is the hand after when it takes the paper from `dragStart` to X, both on the table? Returns
   * the exact `landing` it means: a place that can be seen (`target`), or one that folds at a clean
   * angle (`ang`); and what lies `ahead`, if it is still on its way. The crease of a flap that is only
   * turned about its tip goes through that point (`pivot`).
   */
  function takeAim(X, sx, sy, w, h, { faces, snapRadius, hurry, ownWay, radius, pxScale, landScale, without, pivot = null }) {
    const S = state.dragStart;
    // A snap may nudge the crease, but not carry it off to another part of the paper
    const MINOR_SNAPS = new Set(['quarter', 'intersect', 'midpoint', 'tenth', 'face']);
    const heldAt = state.dragPickedFaceUV ? findHeldFace(faces, [state.dragPickedFaceUV.u, state.dragPickedFaceUV.v]) : -1;
    const tip = state.dragByEdge || heldAt < 0 ? null : tipAxis(faces, [heldAt, ...(state.dragLegs?.also || [])], S);
    const alignKinds = { scar: 'alignScar', pleat: 'pleat', wrap: 'wrap', center: 'center', marks: 'alignMarks', twin: 'twin', third: 'third', half: 'half', slant: 'slant' };
    const snapIdOf = (kind, x, y) => `${kind}:${x.toFixed(2)},${y.toFixed(2)}`, kindOf = (tg) => alignKinds[tg.name || tg.kind] || 'alignEdge';
    const toScr = (p) => projectPoint(worldToCamera(p, lastCam), w, h);
    const home = toScr(S);
    const tremor = withFinger() ? 9 : 7;
    const paperPx = radius * pxScale;
    const nudgePx = Math.min(withFinger() ? 30 : 26, Math.max(paperPx * 0.155, Math.min(tremor * 1.8, paperPx * 0.25))) * (1 - 0.6 * hurry) * (1 - 0.72 * ownWay);
    const lockToDir = (X, dir) => {
      const along = (X.x - S.x) * dir.x + (X.y - S.y) * dir.y;
      return v3(X.x - dir.x * along, X.y - dir.y * along, 0);
    };

    /** What is the hand after when it takes the corner to X, at (px, py) on the screen? */
    const readAim = (X, px, py) => {
      const crease = creaseFromTip(S, X);
      if (!crease) return null;
      const seg = clipCreaseToPaper({ p1: sub(crease.foot, scale(crease.dir, 1.6)), p2: add(crease.foot, scale(crease.dir, 1.6)) }, faces)
        || { p1: crease.foot, p2: crease.foot };
      const pulledPx = Math.hypot(px - home.x, py - home.y);
      // (where along the line an edge comes down hardly matters, and a short pull is easily askew)
      const turnRoom = Math.max(Math.max(10.5, cleanPullTolerance(pulledPx, { edge: state.dragByEdge }) + 1) * (1 - 0.5 * hurry),
        state.dragByEdge ? (Math.atan2(18, pulledPx) * 180) / Math.PI : 0);
      const isNudge = (f, minor = false, id = '', maxTurn = turnRoom) => {
        // (nor has a hand that set out this way anything behind it in mind)
        if (!f || dot(f.u, crease.u) < 0.3) return false;
        const off = (p) => Math.abs((p.x - f.foot.x) * f.u.x + (p.y - f.foot.y) * f.u.y) * pxScale;
        if (pivot && off(pivot) > 2) return false;
        let room = nudgePx * (minor && !foldingBack ? 0.6 : 1);
        if (id && isRefused(id)) room = Math.min(room * 0.45, (state.dragLeft.get(spotOf(id)).near ?? Infinity) / 1.2);
        if (id && id === state.lastSnapId) room *= 1.3;
        // The corner itself never leaves the finger by more than a fingertip (a held edge may slide along)
        const miss = sub(f.landing, crease.landing);
        if ((state.dragByEdge ? Math.abs(dot(miss, f.u)) : Math.hypot(miss.x, miss.y)) * landScale > room * 1.2) return false;
        if (Math.max(off(seg.p1), off(seg.p2)) <= room) return true;
        // Lining edges up may turn a long crease a little about the place where it already is
        return !minor && off(crease.foot) <= room * 0.7 && dot(f.u, crease.u) > Math.cos((maxTurn * Math.PI) / 180);
      };
      let ang = snapCreaseDirection(crease.dir, pulledPx, tip);
      if (ang && !isNudge(creaseFromTip(S, lockToDir(X, ang.dir)), false, state.dragAngleSnap ? state.lastSnapId : '', ang.slack + 1)) ang = null;

      // Point-snap candidates vs angle snap. Folded models are dense with midpoints,
      // intersections and quarter points, so a nearby point must not steal an intended
      // 45° fold: while the hand aims at a snapped angle, only points that KEEP that
      // angle win, unless the finger sits practically on top of a point.
      // A corner lands on points; a held edge lands on lines (its grip point is arbitrary).
      const points = state.dragByEdge ? [] : findSnapCandidates(px, py, w, h, snapRadius, S, hurry < 0.5, false, state.dragPoints || state.snapPoints)
        .filter(({ sp }) => !without.includes(snapIdOf(sp.kind, sp.x, sp.y)) && isNudge(creaseFromTip(S, v3(sp.x, sp.y, 0)), MINOR_SNAPS.has(sp.kind), snapIdOf(sp.kind, sp.x, sp.y)));
      // (a slender tip goes straight back unless some other place is the more likely one)
      const clean = ang?.kind === 1 ? null : ang, aside = ang ? sub(X, lockToDir(X, ang.dir)) : null;
      const byAngle = ang ? snapDoubt(clean ? 'clean' : 'tip', Math.hypot(aside.x, aside.y) * landScale, tremor) : Infinity, straight = clean ? Infinity : byAngle;
      const turnsTip = (q) => !(Math.abs(dot(creaseFromTip(S, v3(q.x, q.y, 0))?.dir || ang.dir, ang.dir)) > Math.cos((1.2 * Math.PI) / 180));
      // A corner that is led back along its own middle is to be folded evenly: one of its edges alone lines up with something only if the
      // hand is taken aside to that place
      const isEven = clean && tip !== null && Math.abs(clean.dir.x * Math.cos(tip) + clean.dir.y * Math.sin(tip)) < 0.02;
      const evenly = isEven ? snapDoubt('even', Math.hypot(aside.x, aside.y) * landScale, tremor) : Infinity, isLopsided = (tg) => ['edge', 'center', 'third', 'half', 'slant'].includes(tg.kind) && !tg.whole && !tg.isTwin;
      const idOf = (tg) => snapIdOf(kindOf(tg), tg.x, tg.y);
      const align = findAlignTarget(px, py, w, h, snapRadius, tremor, clean, aside ? Math.hypot(aside.x, aside.y) * landScale : 0, tg => idOf(tg) === state.lastSnapId,
        (tg, doubt) => !without.includes(idOf(tg)) && isNudge(creaseFromTip(S, v3(tg.x, tg.y, 0)), false, idOf(tg), turnRoom * (tg.isTwin ? 1.5 : 1))
          && !(straight < doubt && turnsTip(tg)) && !(evenly < doubt && isLopsided(tg) && turnsTip(tg)));
      const aim = { ang, target: null, line: null, doubt: Infinity, byAngle };
      for (const { sp, d } of points) {
        // While the hand aims at a clean angle, a point that would turn the crease has to be hit squarely
        const f = clean && creaseFromTip(S, v3(sp.x, sp.y, 0));
        const turns = clean && !(f && Math.abs(dot(f.dir, clean.dir)) > Math.cos((1.2 * Math.PI) / 180));
        if (turns && d >= (withFinger() ? 12 : 9)) continue;
        const doubt = snapDoubt(sp.isFaint ? 'faint' : sp.kind, d, tremor) + (turns ? 1.5 : 0);
        if (doubt < aim.doubt && !(straight < doubt && turnsTip(sp))) Object.assign(aim, { doubt, target: sp });
      }
      if (align && align.doubt < aim.doubt) {
        Object.assign(aim, { doubt: align.doubt, target: { kind: kindOf(align.tg), x: align.tg.x, y: align.tg.y }, line: align.tg.line });
      }
      const even = aim.target && halfBeside(S, aim.target, state.dragAlignTargets);
      if (even && !without.includes(snapIdOf(kindOf(even), even.x, even.y))) {
        const q = toScr(v3(even.x, even.y, 0)), kind = kindOf(even);
        const grip = state.dragPressPt ? toScr(state.dragPressPt) : home, beside = Math.hypot(grip.x - home.x, grip.y - home.y);
        if (Math.hypot(px - q.x, py - q.y) < (withFinger() ? 26 : 20) + Math.min(10, beside) && isNudge(creaseFromTip(S, v3(even.x, even.y, 0)), false, snapIdOf(kind, even.x, even.y))) {
          Object.assign(aim, { target: { kind, x: even.x, y: even.y }, line: even.line });
        }
      }
      const half = !ang && !state.dragByEdge && hurry < 0.5 && halfAngleAim(X, crease.dir, landScale, tremor);
      // (a place on that very way is meant all the more)
      const onWay = half && aim.target && Math.abs(dot(creaseFromTip(S, v3(aim.target.x, aim.target.y, 0)).dir, half.dir)) > 0.9998;
      if (half && !onWay && half.doubt < aim.doubt && isNudge(creaseFromTip(S, lockToDir(X, half.dir)))) {
        Object.assign(aim, { doubt: half.doubt, ang: half, target: null, line: null });
      }
      return aim;
    };

    let aim = readAim(X, sx, sy);
    // Usually the corner itself is taken to its place. But a hand that took hold a little beside
    // it and moves straight across means the paper to keep its place between the fingers.
    const grip = state.dragPressPt && creaseFromTip(state.dragPressPt, X);
    const kept = grip && sub(S, scale(grip.u, 2 * dot(sub(S, grip.foot), grip.u)));
    const keptAt = kept && toScr(kept);
    if (keptAt && Math.hypot(keptAt.x - sx, keptAt.y - sy) > 6) {
      const firm = readAim(kept, keptAt.x, keptAt.y);
      const across = firm?.ang && firm.ang.kind !== 22 ? lockToDir(X, firm.ang.dir) : null;
      const acrossAt = across && toScr(across);
      for (const other of [firm, across && readAim(across, acrossAt.x, acrossAt.y)]) {
        // (the corner itself comes along at a clean angle: that says something, too)
        if (other?.target && other.doubt + 1.2 < Math.min(aim?.doubt ?? Infinity, aim?.byAngle ?? Infinity)) aim = { ...other, doubt: other.doubt + 1.2 };
      }
      if (firm?.ang && aim && !aim.target && !aim.ang) aim.ang = firm.ang;
    }
    const { target = null, line = null, ang = null } = aim || {}, on = target && v3(target.x, target.y, 0);
    const miss = on && sub(on, X), across = miss && state.dragByEdge ? creaseFromTip(S, on)?.u : null;
    return {
      off: miss ? (across ? Math.abs(dot(miss, across)) : Math.hypot(miss.x, miss.y)) * landScale : 0,
      target, line, ang, landing: on || (ang && lockToDir(X, ang.dir)),
      kind: on ? creaseAngleKind(creaseFromTip(S, on)) : 0, id: on ? snapIdOf(target.kind, target.x, target.y) : '',
      ahead: on ? [] : landingsAhead(S, X, [...(state.dragByEdge ? [] : state.dragPoints || state.snapPoints), ...(state.dragAlignTargets || [])]),
    };
  }

  /** Flaps the held sheet belongs to that can still be drawn to another angle, with their roots seen from the hand. */
  function turnsInHand(faces, uv) {
    const known = state.dragTurn, S = state.dragStart;
    if (known && known.of === faces && known.uv === uv && known.S === S) return known;
    const from = state.dragPressPt || S, far = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    const areaOf = (list) => list.reduce((sum, f) => sum + polyArea3D(f.pts), 0), all = areaOf(faces);
    const ways = wanderingCreases(faces, findHeldFace(faces, [uv.u, uv.v])).filter(c => c.pivot).flatMap(c => {
      const own = [...c.moving].map(i => faces[i]), pts = own.flatMap(f => f.pts), length = Math.max(...pts.map(p => far(p, c.pivot))), arm = far(S, c.pivot);
      // Nobody turns a flap close to its root or by its crease, or the whole model by one of its flaps …
      if (arm < Math.max(0.12, length * 0.35) || Math.abs(dot(sub(S, c.pivot), c.inward)) < arm * 0.25 || areaOf(own) > all * 0.5) return [];
      // … and only a slender one points somewhere
      const offLine = (p) => handAngleBetween(p.x - c.pivot.x, p.y - c.pivot.y, S.x - c.pivot.x, S.y - c.pivot.y);
      return pts.some(p => far(p, c.pivot) > length * 0.5 && offLine(p) > 40) ? [] : [{ crease: c, isEnd: arm > length * 0.6, good: 0, stuck: 0 }];
    });
    return state.dragTurn = { of: faces, uv, S, from, ways, on: null };
  }

  /** The step that turns a flap: its crease goes from `hinge` to the line p1-p2. */
  function turnStep({ p1, p2, hinge: [a, b], heldUV }) {
    const between = Math.atan2((b[0] - a[0]) * (p2[1] - p1[1]) - (b[1] - a[1]) * (p2[0] - p1[0]), (b[0] - a[0]) * (p2[0] - p1[0]) + (b[1] - a[1]) * (p2[1] - p1[1]));
    const deg = Math.round(Math.abs(Math.atan(Math.tan(between))) * 360 / Math.PI), { label, labelKo, ...step } = namedFold({ type: 'reangle', p1, p2, hinge: [a, b], heldUV, angleDeg: 180, foldDir: 'valley', layerScope: 'top' }, 'reangle');
    return { ...step, label: `${label} · ${deg}°`, labelEn: `${label} · ${deg}°`, labelKo: `${labelKo} · ${deg}°` };
  }

  /** Turned once more it is still one turn: a single step says where the flap points, and Undo knows where it pointed before. */
  function addTurn(step, faces) {
    const { freeSteps: steps, freePaper } = state, last = steps[steps.length - 1];
    if (last?.type === 'reangle') {
      const { note, was, ...first } = last, whole = turnStep({ ...step, hinge: first.hinge, heldUV: first.heldUV });
      const joined = compilePlanarStep(compilePlanarTimeline(freePaper, steps.slice(0, -1)).finalState, whole);
      if (!joined.blocked && liesAlike(joined.endState.faces, faces)) {
        state.freeSteps = steps.slice(0, -1);
        if (addFreeStep({ ...whole, ...(note ? { note } : {}), was: last }, 0, true) !== false) return true;
        state.freeSteps = steps;
        rebuildCompiledTimeline();
      }
    }
    return addFreeStep(step, 0, true);
  }

  /** This flap turned about its root by `turn`, or as far as it goes that way: { angle, step, compiled, p1, p2, limited }, or null. */
  function turnFlapBy(base, uv, way, turn) {
    const { pivot: A, dir, ends } = way.crease, side = Math.sign(turn);
    if (Math.abs(turn) < 0.02 || way.stuck === side) return null;
    const at = (angle) => {
      const [c, s] = [Math.cos(angle / 2), Math.sin(angle / 2)], along = v3(dir.x * c - dir.y * s, dir.x * s + dir.y * c, 0);
      const p1 = sub(A, scale(along, 1.6)), p2 = add(A, scale(along, 1.6));
      const step = turnStep({ p1: [p1.x, p1.y], p2: [p2.x, p2.y], hinge: ends.map(p => [p.x, p.y]), heldUV: [uv.u, uv.v] });
      const compiled = compilePlanarStep(base, step);
      return compiled.blocked ? null : { angle, step, compiled, p1, p2, limited: '' };
    };
    let got = at(turn);
    if (!got) {
      // Something is in the way: as far as it goes, from where it was a moment ago
      let [lo, hi] = [way.good * side > 0 && Math.abs(way.good) < Math.abs(turn) ? way.good : 0, turn];
      for (let i = 0; i < 4 && Math.abs(hi - lo) > 0.02; i++) {
        const next = at((lo + hi) / 2);
        if (next) [got, lo] = [next, next.angle];
        else hi = (lo + hi) / 2;
      }
      got ||= lo ? at(lo) : null;
      if (got) got.limited = 'blocked';
      else way.stuck = side;
    }
    if (got) way.good = got.angle;
    return got;
  }

  /**
   * The end of a neck or a tail led about its root: the whole flap turns and its crease goes along, also
   * if other folds were made since. True if that is what the hand does.
   */
  function turnPinchedFlap(rawPt, pxScale) {
    const { dragStart: S, dragPickedFaceUV: uv } = state, base = state.compiledPlanar.finalState;
    if (!uv || state.dragAltFree || state.dragPicked) return false;
    const held = turnsInHand(base.faces, uv), { from, on } = held, pulled = Math.hypot(rawPt.x - from.x, rawPt.y - from.y);
    const meant = held.ways.map(way => {
      const A = way.crease.pivot, a = [from.x - A.x, from.y - A.y], b = [rawPt.x - A.x, rawPt.y - A.y];
      // Along the arc about its root the end is turned; back along itself, or halfway back to the side as
      // a head is made, it is folded over (all the more so if the hand has rested to take all the sheets)
      const off = Math.abs(Math.hypot(...a) - Math.hypot(...b)) / (pulled || 1), end = state.dragScopeMode === 'all' ? 0.25 : 0.36;
      const room = way.isEnd || state.dragInside ? end : state.dragOutwards ? 0.7 : 0;
      return { way, off: way === on ? off * 0.88 : off, room, reach: Math.hypot(...b), turn: Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) };
    }).filter(q => q.off < q.room).sort((p, q) => p.off - q.off);
    const key = [uv.u, uv.v, rawPt.x, rawPt.y].map(v => v.toFixed(4)).join('|');
    if (held.key !== key || !held.shown) {
      let best = null;
      for (const { way, reach, turn: free } of meant) {
        // (an even angle between flap and body is easy to hit)
        const { bent } = way.crease, step = Math.PI / 12, even = bent === null ? free : Math.round((bent + free) / step) * step - bent;
        const isEven = bent !== null && Math.abs(even - free) * Math.min(1.2 * reach * pxScale, 400) < (withFinger() ? 12 : 9);
        const got = turnFlapBy(base, uv, way, isEven ? even : free);
        if (got && (!best || !got.limited || Math.abs(got.angle) > Math.abs(best.got.angle))) best = { way, got, even: isEven && !got.limited ? Math.round((bent + even) / step) : null };
        if (got && !got.limited) break;
      }
      Object.assign(held, { key, shown: best });
    }
    held.on = held.shown?.way || null;
    if (!held.shown || !meant.length) {
      held.shown = null;
      return false;
    }
    const { way: { crease: { pivot: A } }, got, even } = held.shown, [c, s] = [Math.cos(got.angle), Math.sin(got.angle)], w = sub(S, A);
    const landing = v3(A.x + w.x * c - w.y * s, A.y + w.x * s + w.y * c, 0), id = even === null ? '' : `turn:${even}`;
    const shortPx = Math.hypot(landing.x - rawPt.x, landing.y - rawPt.y) * pxScale;
    if (got.limited && !state.dragPlaced?.limited && !tryingOut) triggerHaptic([10, 30, 10]);
    if (id && state.lastSnapId !== id && !tryingOut) clickInPlace();
    markAhead([]);
    Object.assign(state, {
      dragPlaced: { p1: got.p1, p2: got.p2, landing, step: got.step, limited: got.limited, turned: got.angle, shortPx },
      dragLiveCompiled: got.compiled, dragLiveKey: key, dragLiveStep: got.step, dragCurrent: landing, dragCrease: got.compiled.evaluate(1).guides[0] || null, dragMirrorCrease: null, dragAlignLine: null,
      lastSnapId: id, dragSnapped: !!id, dragAngleSnap: 0, dragOutwards: false, dragCancelZone: false, dragEdgeOn: false, dragLimited: got.limited, dragBlocked: '', dragSheets: null, dragPlies: null,
      dragSnapLabel: got.limited && shortPx > 16 ? t('foldStopLabel') : `${t('pullTurnLabel')} · ${Math.round(Math.abs(got.angle) * 180 / Math.PI)}°`,
      dragProgress: 0.999,
    });
    return true;
  }

  /**
   * Make a new fold with the pinched paper: the crease lies halfway between corner and finger. The places
   * in `without` cannot be reached; `isOver`: this is where the flap in the hand lies turned over like a page.
   */
  function foldPinchedPaper(sx, sy, w, h, rawPt, useSnaps = true, without = [], isOver = false) {
    const S = state.dragStart, { lastSnapId: snappedTo, dragAngleSnap: snappedAt } = state;
    const faces = state.compiledPlanar.finalState.faces;
    const snapRadius = withFinger() ? 36 : 26;

    state.dragIsUnfold = false;
    state.dragLimited = '';
    // A fold that is only shifted stays the fold it was: the same way round, through the same sheets
    const { dragSlid: slid } = state;
    const uiDir = slid ? resolveWorldFoldDir(slid.type) : getEffectiveFoldDir();
    const uiTool = slid ? uiDir : getEffectiveDragTool();
    const foldAngle = slid ? 180 : state.freeAngle, mirror = slid ? slid.mirror : state.freeMirror;
    let ownWay = 0; // 0..1: how much the paper follows the finger alone, past the places it could line up with
    if (slid) {
      const was = projectPoint(worldToCamera(slid.at, lastCam), w, h), shifted = Math.hypot(sx - was.x, sy - was.y);
      Object.assign(slid, { shifted, far: Math.max(slid.far || 0, shifted) });
      // (a hand that comes back from afar does not hit the spot to a hair)
      slid.back = shifted < (slid.far < 40 ? 5 : withFinger() ? 13 : 10);
      // On the way back it rises as it will when it opens
      const { dragHinge: hg } = slid.held;
      slid.lift = hg && !slid.sure ? Math.tan(((1 - swingUnderHand(projectHandPath(hg.path, lastCam, w, h), sx, sy, 1)) * Math.PI) / 2) : 0;
      ownWay = Math.max(0, Math.min(1, (190 - shifted) / 150));
    }
    if (liesAsBefore(sx, sy, w, h)) return;
    let pivot = null;
    if (slid?.turnsAt) {
      // (as long as the hand goes round that point, more or less)
      const d = sub(rawPt, slid.turnsAt), L = Math.hypot(d.x, d.y), r = Math.hypot(S.x - slid.turnsAt.x, S.y - slid.turnsAt.y);
      if (Math.abs(L - r) * paperPixelScale(slid.at, w, h) < 10 + 0.4 * slid.shifted) {
        pivot = slid.turnsAt;
        rawPt = add(pivot, v3((d.x * r) / L, (d.y * r) / L, 0));
      }
    }
    const tilt = tiltedGripPlane();
    const worldDir = tilt ? ((uiDir === 'mountain') === (tilt.viewSide > 0) ? 'mountain' : 'valley') : resolveWorldFoldDir(uiDir);
    const paperBounds = computePaperBounds(faces);
    if (tilt) {
      const hit = tilt.facing > 0.15 ? screenToPlane(sx, sy, w, h, lastCam, S, tilt.n) : null;
      rawPt = hit || S;
    }
    const groundDist = Math.hypot(rawPt.x - S.x, rawPt.y - S.y, tilt ? rawPt.z - S.z : 0);
    // As narrow a strip as the hand can fold on purpose, seen closely all the narrower. But who comes back from
    // farther away puts the paper down there
    const leastWay = Math.max(0.035, Math.min(0.14, paperBounds.radius * 0.12));
    const minDrag = Math.min(leastWay, Math.max(0.02, (state.dragFar.px > 60 ? 28 : withFinger() ? 13 : 9) / paperPixelScale(S, w, h)));

    // The crease always belongs to the spot under the finger, never to how high the paper is
    // lifted at the moment: the line shown while folding is the line you get on release.
    const creaseTo = (X) => (tilt ? creaseInPlane(S, X, tilt.n) : creaseFromTip(S, X));
    const freeCrease = groundDist >= minDrag ? creaseTo(rawPt) : null;
    const hurry = state.dragHurry = handHurry();
    // A flap that stands or leans is aimed with as if it lay on the table, just like a flat sheet
    const table = tilt && freeCrease ? tableInHand(faces) : null;
    const lift = (q) => (table ? { ...q, ...table.lift(q), ...(q.line ? { line: { a: table.lift(q.line.a), b: table.lift(q.line.b) } } : {}) } : q);
    const look = (but = without) => {
      const X = table ? table.put(rawPt) : rawPt, home = state.dragStart;
      const scales = { pxScale: paperPixelScale(home, w, h), landScale: paperPixelScale(X, w, h) };
      const canAim = freeCrease && useSnaps && !state.dragAltFree;
      return { ...scales, ...(canAim ? takeAim(X, sx, sy, w, h, { ...scales, faces: table ? table.faces : faces, snapRadius, hurry, ownWay, radius: paperBounds.radius, without: but, pivot }) : null) };
    };
    const { pxScale, landScale, landing: aimAt = null, target = null, line = null, ang: angSnap = null, kind: snapAngleKind = 0, id: snapId = '', off = 0, ahead = [] } = table ? onTheTable(table, () => look()) : look();
    const home = projectPoint(worldToCamera(S, lastCam), w, h);
    const snapTarget = target && lift(target);
    state.dragAlignLine = line && lift({ x: 0, y: 0, line }).line;
    markAhead(ahead.map(lift));

    const snapKeyMap = {
      alignEdge: 'snapAlignEdge',
      alignScar: 'snapAlignScar',
      alignMarks: 'snapAlignMarks',
      pleat: 'snapPleat',
      wrap: 'snapWrap',
      twin: 'snapTwin',
      half: 'snapHalf',
      slant: 'snapSlant',
      third: 'snapThird',
      vertex: 'aimCorner',
      center: 'aimCenter',
      midpoint: 'aimMiddle',
      intersect: 'aimCrossing',
      quarter: 'aimQuarter',
      tenth: 'aimTenth',
      face: 'aimFace',
    };
    const snapKey = snapTarget ? (snapKeyMap[snapTarget.kind] || 'snapAngle') : '';
    const labelKeys = [];
    let ending = null; // "all sheets" in the middle of the paper: the other ones that end in the spot, too
    const scopeWord = () => {
      if (state.dragPicked && state.dragScopeMode !== 'all') return null; // (named separately below)
      if (state.dragKeep?.length || state.dragPile === 'pleat') return null; // Several sheets opened together are folded on together, and pleats, too
      const isAll = !!ending || state.dragScopeMode === 'all' || state.dragPile;
      if (isAll ? ending?.length === 0 : holdsAllThere()) return null; // No sheet is left behind: nothing to say about layers
      if (toolLayerScope() !== 'all') return null;
      if (state.dragStackedCorner || ending) return isAll ? 'dragAllLayersLabel' : 'autoFlapLabel';
      return state.dragAutoFlap ? 'autoFlapLabel' : null;
    };
    if (snapKey) labelKeys.push(snapKey);
    state.dragSnapped = !!snapTarget;

    let clicks = !!snapId && state.lastSnapId !== snapId; // felt and heard once the paper really gets there
    state.lastSnapId = snapId;
    state.dragOff = off;

    const targetDist = snapTarget ? Math.hypot(snapTarget.x - S.x, snapTarget.y - S.y, tilt ? snapTarget.z - S.z : 0) : groundDist;
    // (one that is only shifted takes along what it takes)
    const wouldBe = !slid && ((aimAt && creaseTo(lift(aimAt))) || freeCrease);
    // (a flap taken by its ridge comes along as a whole if the paper behind it is folded over)
    // (and a sheet that hangs on nothing else just slides along, if it is drawn off to the side)
    const held = sheetInHand(faces);
    state.dragOutwards = !!wouldBe && !!freeCrease
      && ((pullsOffPaper(held, S, wouldBe, state.dragInside) && (state.dragInside || sheetsBehindRidge(faces, S).every(sheet => pullsOffPaper(sheet, S, wouldBe))))
        || (!state.dragInside && held.length === faces.length && isDrawnAside(held, S, wouldBe.u)));
    // (who has opened the flap and lays it back a little too far wants it where it was)
    const gone = Math.hypot(sx - dragStartX, sy - dragStartY), shifts = gone > (state.dragSlideOver ? 28 : hurry < 0.5 ? (state.dragSoft?.aside ? 12 : 5) : 24);
    if (state.dragSoft && !state.settle && !tilt && !isGripOpen(wayOfHand(sx, sy, w, h)) && shifts) {
      const way = creaseTo(rawPt);
      // (a new fold that is under way turns into that one only where nothing else makes sense)
      if (way && pullsFoldAlong(sheetInHand(faces), S, way, state.dragInside, w, h, state.dragMotion === 'fold' ? 0.55 : undefined) && slideLastFold(sx, sy, w, h)) return;
    }
    // Back where the finger came down nothing is folded, also if that was a little beside the corner
    const hasReturned = !slid && !state.settle && gone < (withFinger() ? 9 : 7);
    const mayTurn = isHandMode() && state.handFlapAction !== 'crease' && !slid && !tilt && freeCrease && !hasReturned && uiTool === uiDir && foldAngle === 180 && !mirror;
    if (mayTurn && !isWholeStackGrip() && !state.dragPile && turnPinchedFlap(rawPt, pxScale)) return;
    if (targetDist < minDrag || hasReturned || state.dragOutwards) {
      state.dragAngleSnap = 0;
      state.dragSnapLabel = '';
      state.dragCancelZone = dragMoved;
      state.dragEdgeOn = !!tilt && tilt.facing <= 0.15;
      state.dragCurrent = rawPt;
      state.dragCrease = null;
      state.dragMirrorCrease = null;
      state.dragLiveStep = null;
      state.dragLiveCompiled = null;
      state.dragPlaced = null;
      state.dragSheets = state.dragPlies = null; // what comes along is seen anew when the hand comes back over the paper
      state.dragProgress = 0;
      return;
    }
    state.dragCancelZone = false;

    const targetRad = Math.max(0.2, (foldAngle * Math.PI) / 180);
    // On a target the crease is the exact bisector; at 45° / 90° only its direction is locked
    const newAngleKind = snapTarget ? snapAngleKind : angSnap ? angSnap.kind : 0;
    const fold = aimAt ? creaseTo(lift(aimAt)) : freeCrease;
    if (newAngleKind && state.dragAngleSnap !== newAngleKind) clicks = true;
    state.dragAngleSnap = newAngleKind;
    // (a place that has a name says it all)
    if (newAngleKind && !snapKey) labelKeys.push({ 45: 'snapAngle45', 22: 'snapAngle22', 1: 'snapAngleTip' }[newAngleKind] || 'snapAngle90');
    // Sheets joined to the picked one where the hand holds it have to come along
    const uvInHand = state.dragPickedFaceUV, worldTool = (uiTool === 'valley' || uiTool === 'mountain') ? worldDir : uiTool;
    const isPlainFold = worldTool === 'valley' || worldTool === 'mountain' || worldTool === 'precrease';
    let effUiScope = toolLayerScope();
    if (toolLayerScope() === 'all') {
      effUiScope = (state.dragScopeMode === 'all' || state.dragPile)
        ? 'all'
        : ((state.dragAutoFlap || state.dragStackedCorner) ? 'top' : 'all');
    }
    if (state.dragLayerToggle && state.dragStackedCorner) {
      effUiScope = effUiScope === 'all' ? 'top' : 'all';
    }
    if (slid) effUiScope = slid.scope;
    // All sheets, that is all that end between the fingers: in the middle of the paper those behind stay on the table
    else if (fold && effUiScope === 'all' && uvInHand && isPlainFold && !tilt && isHandMode() && isFlatPaper(faces)) {
      ending = sheetsEndingAt(faces, [uvInHand.u, uvInHand.v], v3(S.x, S.y, 0), fold.u, { also: state.dragLegs?.also, type: worldTool });
      // (an edge in the middle of the paper that is pulled along itself: that is just this flap)
      if (!ending && state.dragPile && isWithinPile(faces, S)) ending = [];
      if (ending) effUiScope = 'top';
    }
    const scopeSaid = scopeWord();
    if (scopeSaid) labelKeys.unshift(scopeSaid);
    const joined = state.dragPicked && (state.dragSheets || []).some(m => !state.dragPicked.sheet.includes(findHeldFace(state.compiledPlanar.finalState.faces, m)));
    const pickedLabel = (lang) => (state.dragPicked && state.dragScopeMode !== 'all'
      ? [UI_STRINGS[lang][joined ? 'sheetJoinedLabel' : 'sheetOnlyLabel'](state.dragPicked.n + 1)] : []);
    const nameSnap = () => {
      state.dragSnapLabel = [...(slid ? [t('slideLabel')] : []), ...pickedLabel(state.lang === 'ko' ? 'ko' : 'en'), ...labelKeys.map(k => t(k))].join(' · ');
    };
    nameSnap();
    if (!fold) return;

    const halfCrease = Math.max(0.45, Math.min(1.45, paperBounds.radius * 1.15));
    const sheetNormal = tilt ? tilt.n : v3(0, 0, 1);

    // A sheet picked out of the stack folds by itself, sliding in under those in front of it
    const picked = !tilt && isPlainFold && state.dragScopeMode !== 'all' ? state.dragPicked : null;
    if (picked) effUiScope = 'top';
    const heldUV = isPlainFold && state.dragPickedFaceUV && (tilt || effUiScope !== 'all')
      ? [state.dragPickedFaceUV.u, state.dragPickedFaceUV.v] : null;
    // Whatever lies between the fingers goes along, but not what the same line crosses elsewhere
    const pile = isPlainFold && !tilt && effUiScope === 'all' && uvInHand
      && isHandMode() && (!slid || handsOwn(slid.step).pile) && isFlatPaper(faces) ? [uvInHand.u, uvInHand.v] : null;
    // A flap folded away from the viewer goes behind the whole model, unless paper lies right behind it
    const goesBehind = heldUV && !tilt && uiDir === 'mountain' && effUiScope === 'top' && isClearBehind(faces, fold);
    const worldScope = picked?.veil.length ? (worldDir === 'mountain' ? 'top' : 'bottom')
      : !tilt ? resolveWorldLayerScope(goesBehind ? 'bottom' : effUiScope)
      : state.dragScopeMode === 'all' ? 'all' : (tilt.viewSide > 0 ? 'top' : 'bottom');
    let seedPoint = null;
    if (effUiScope !== 'all' && !tilt) {
      const stayDirX = -fold.u.x;
      const stayDirY = -fold.u.y;
      const pc = state.dragPickedFaceCentroid;
      if (pc && ((pc.x - S.x) * stayDirX + (pc.y - S.y) * stayDirY) > 0.01) {
        seedPoint = [S.x + (pc.x - S.x) * 0.16, S.y + (pc.y - S.y) * 0.16];
      } else {
        seedPoint = [S.x, S.y];
      }
    }
    const { en: toolNamesEn, ko: toolNamesKo } = toolNames(uiDir === 'mountain');
    const sufEn = [...pickedLabel('en'), ...labelKeys.map(k => UI_STRINGS.en[k])].map(x => ` · ${x}`).join('');
    const sufKo = [...pickedLabel('ko'), ...labelKeys.map(k => UI_STRINGS.ko[k])].map(x => ` · ${x}`).join('');

    /** The paper between the fingers, as a step names it ... */
    const inHand = () => {
      const also = heldUV ? state.dragSheets || [] : (state.dragLegs?.also || []).map(i => uvPolyCentroid(faces[i].uvs)).map(q => [q.u, q.v]);
      const all = !heldUV ? { pile: true } : ending?.length ? { pile: true, lead: Math.min(state.dragLead, also.length) } : {};
      return heldUV || pile ? { heldUV: heldUV || pile, ...all, ...(also.length ? { heldWith: also } : {}) } : null;
    };
    /** ... and its like on the other half of the model. */
    const twinOf = ({ heldUV: uv, heldWith = [], lead, ...how }) => {
      const spots = (list) => list.map(q => mirroredSpot(faces, q, paperBounds.center.x, isViewingBackSide())).filter(Boolean), [at] = spots([uv]), also = spots(heldWith);
      return at && { ...how, ...(lead === undefined ? {} : { lead: spots(heldWith.slice(0, lead)).length }), heldUV: at, ...(also.length ? { heldWith: also } : {}) };
    };

    /** What the hand does to this half of the model, done to the other one as well; null if that has no such flap. */
    let unlike = false;
    const bothAt = (base, f, reach) => {
      const both = buildAt(f, reach, true), compiled = both.mirrorCrease ? compilePlanarStep(base, both.step) : null;
      if (!compiled || compiled.blocked || !heldUV) return compiled && [both, compiled];
      const lifted = compiled.evaluate(0, { progress: 0, bend: false }).faces.filter(q => q.moving);
      const [mine, its] = [0, 1].map(k => lifted.filter(q => q.subFoldIdx === k));
      // (made by hand, the halves of a model are never quite alike, but they are of the same sheets)
      if (twinGap(mine, its, paperBounds.center.x) <= (mine.length === its.length ? 0.08 : 0.02)) return [both, compiled];
      unlike = true;
      return null;
    };

    // The same fold with its crease at any distance from the pinched corner; `both`: on both halves of the model
    const buildAt = (f, reach, both = mirror && !tilt && !heldUV && !pile) => {
      const mid = sub(S, scale(f.u, reach));
      const p1 = sub(mid, scale(f.dir, halfCrease)), p2 = add(mid, scale(f.dir, halfCrease));
      const leftNormal = norm(cross(sheetNormal, f.dir));
      const side = dot(f.u, leftNormal) >= 0 ? 1 : -1;
      const flatPair = (p) => (tilt ? [p.x, p.y, p.z] : [p.x, p.y]), held = inHand();
      const built = buildFoldStepWithMirror({
        toolType: worldTool,
        foldDir: worldDir,
        p1: flatPair(p1),
        p2: flatPair(p2),
        side,
        angleDeg: foldAngle,
        layerScope: worldScope,
        targetLayer: effUiScope === 'top' && !tilt ? state.dragPickedLayer : null,
        seedPoint,
        held,
        twin: both && held && twinOf(held),
        offset: state.freePleatOffset * ((state.freePaper?.width || 2) * 0.5),
        labelEn: `${toolNamesEn[uiTool]}${sufEn}`,
        labelKo: `${toolNamesKo[uiTool]}${sufKo}`,
        techniqueEn: toolNamesEn[uiTool],
        techniqueKo: toolNamesKo[uiTool],
      }, paperBounds, both);
      if (tilt) built.step.planeNormal = [leftNormal.x, leftNormal.y, leftNormal.z];
      return { ...built, p1, p2, reach, line: f, landing: sub(S, scale(f.u, reach * 2)) };
    };

    const plainStep = (step) => (step.folds ? { ...step.folds[0], type: step.folds[0].foldType } : step);

    /** Does paper come along that is not between the fingers? (Two flaps ending in one corner both are.) */
    const beside = state.dragLegs?.also || [];
    const bringsOthers = (base, also = beside) => {
      const own = [...sheetInHand(base.faces), ...also.map(i => base.faces[i])].flatMap(f => piecesOf(base.faces, f));
      return (state.dragSheets || []).some(m => !own.includes(base.faces[findHeldFace(base.faces, m)]));
    };

    /** Where the held sheet ends on top of others that go on behind the spot, those stay on the table. */
    let behind = null;
    const staysBehind = (base) => {
      if (!heldUV || tilt || picked) return null;
      if (behind?.base !== base || behind.u !== fold.u) behind = { base, u: fold.u, got: bodyBehind(base.faces, heldUV, v3(S.x, S.y, 0), fold.u, beside) };
      return behind.got;
    };

    /**
     * The held sheet alone goes taut, yet the hand pulls on: the paper joined to its sides folds in, as
     * it does in the hand (a petal fold; with a joint on one side only the pocket opens and is squashed).
     * `mates` is the other ply of paper that lies double, if the hand has both.
     */
    const openPocket = (base, mates = [], pair = beside) => {
      if (!heldUV || tilt || mirror || slid || foldAngle < 180 || worldTool !== worldDir) return null;
      if (bringsOthers(base, [...beside, ...mates])) return null;
      const also = pair.map(i => uvPolyCentroid(base.faces[i].uvs)).map(q => [q.u, q.v]);
      const stays = (staysBehind(base)?.behind || []).map(({ face, p }) => ({ p, uv: materialUVOnFace(base.faces[face], p) }));
      const isOff = (faces, p, uv) => { const q = uv && materialPointAt(faces, uv); return !!q && Math.hypot(q.x - p.x, q.y - p.y) > 0.02; };
      // (its sides fold in, but no pocket has the better part of the paper turned over)
      const goesAlong = (faces) => stays.length > 0 && (stays.some(({ p, uv }) => isOff(faces, p, uv))
        || base.faces.reduce((sum, f) => sum + (isOff(faces, polyCentroid(f.pts), uvPolyCentroid(f.uvs)) ? polyArea3D(f.pts) : 0), 0) > base.faces.reduce((sum, f) => sum + polyArea3D(f.pts), 0) * 0.5);
      const at = (q, f = fold) => {
        const c = buildAt(f, q), step = { ...c.step, type: 'petal', pull: true, heldWith: also, ...(mates.length ? { plies: 2 } : {}) };
        const cc = compilePlanarStep(base, step);
        return cc.blocked || goesAlong(cc.endState.faces) ? null : [c, step, cc];
      };
      // As far as the sides can follow is a good place to stop: the hand need not hit it exactly
      const near = (withFinger() ? 24 : 17) / pxScale, ridges = ridgesOfSheet(base.faces, heldUV), goal = scale(fold.u, -fold.radius * 2);
      // Nor the line of a ridge that the sheet hangs on, where it is drawn out as far as it goes
      const alongRidge = () => {
        let best = null, least = Infinity;
        for (const { a, d } of ridges) {
          const w = sub(a, S), v = scale(sub(w, scale(d, dot(w, d))), 2), len = Math.hypot(v.x, v.y);
          if (len < leastWay) continue;
          const on = dot(goal, v) / len, aside = Math.hypot(goal.x - (v.x * on) / len, goal.y - (v.y * on) / len);
          if (on < len - near * 2 || aside > Math.min(near * 1.5, on * 0.2) || aside >= least) continue;
          const f = creaseTo(add(S, v)), got = f && at(f.radius, f);
          if (got) [best, least] = [got, aside];
        }
        return best;
      };
      // Nor the place on such a ridge where an old crease ends: the new one starts there, most likely at an even angle
      const fromMark = () => {
        const spots = ridges.flatMap(({ d, ends }) => ends.flatMap(K => {
          const turn = Math.atan2(cross(d, fold.dir).z, dot(d, fold.dir)), even = Math.round(turn / (Math.PI / 8)) * (Math.PI / 8);
          return (Math.abs(turn - even) < 0.1 ? [even, turn] : [turn]).map((angle, k) => {
            const w = sub(S, K), [c, s] = [Math.cos(angle), Math.sin(angle)], v = v3(d.x * c - d.y * s, d.x * s + d.y * c, 0);
            const to = scale(sub(scale(v, dot(w, v)), w), 2);
            return { to, gap: Math.hypot(to.x - goal.x, to.y - goal.y) * (k ? 2 : 1) };
          });
        })).filter(q => q.gap < near && Math.hypot(q.to.x, q.to.y) > leastWay).sort((q, r) => q.gap - r.gap);
        for (const { to } of spots.slice(0, 3)) {
          const f = creaseTo(add(S, to)), got = f && at(f.radius, f);
          if (got && Math.abs(got[2].gaveWay) < 1e-3) return got;
        }
        return null;
      };
      const ridge = alongRidge() || fromMark(), end = ridge || at(fold.radius + near), isFull = !!end && (!!ridge || end[2].gaveWay > 1e-6);
      const got = isFull ? end : at(fold.radius);
      // (if two flaps will not go together, the one that was pressed comes by itself)
      if (!got) return pair.length ? openPocket(base, mates, []) : null;
      const [, step, compiled] = got, kind = compiled.sides === 2 && !pair.length ? 'petal' : 'squash';
      const placed = isFull && !ridge ? buildAt(fold, fold.radius + near - compiled.gaveWay) : got[0];
      return [{ ...placed, step: namedFold({ ...step, type: kind }, kind), pocket: kind, isFull }, compiled];
    };

    /**
     * Between walls that stand the end of the paper cannot be folded over: it goes up as a wall itself, its corners
     * folding in behind it, over the rim if it is long enough, and down inside. Its tip stays under the finger.
     */
    const raiseEnd = (base) => {
      if (tilt || mirror || slid?.step.way || !(worldTool === 'valley' || worldTool === 'mountain') || worldTool !== worldDir || foldAngle < 180 || isFlatPaper(base.faces)) return null;
      const lift = worldDir === 'mountain' ? -1 : 1, uv = state.dragPickedFaceUV, held = uv ? findHeldFace(base.faces, [uv.u, uv.v]) : -1;
      const box = endOfBox(base, held, v3(S.x, S.y, 0), fold.u, lift);
      if (!box) return null;
      const { out, high, marks, isStraight } = box, way = dot(fold.u, out) * fold.radius * 2, near = (withFinger() ? 24 : 17) * (1 - 0.72 * ownWay) / pxScale;
      const at = (long) => {
        const o = sub(v3(S.x, S.y, 0), scale(out, long)), dir = v3(-out.y, out.x, 0), p1 = sub(o, scale(dir, halfCrease)), p2 = add(o, scale(dir, halfCrease));
        const { p1: _a, p2: _b, heldUV: _c, heldWith: _d, seedPoint: _e, targetLayer: _f, ...plain } = buildAt(fold, fold.radius).step;
        const step = namedFold({ ...plain, type: 'wall', foldDir: worldDir, p1: [p1.x, p1.y], p2: [p2.x, p2.y], side: -1, angleDeg: 90, layerScope: 'all', ...(long > high + 0.012 ? { over: true } : {}) }, 'wall');
        const cc = compilePlanarStep(base, step), on = Math.max(0, long - high * 2);
        return cc.blocked ? null : [{ step, p1, p2, mirrorCrease: null, reach: long, landing: sub(o, scale(out, -on)), pocket: 'wall', isFull: true }, cc];
      };
      // It lies along the bottom with what is left beyond the lining: that end follows the finger, or else the wall does
      const long = way < high * 2 ? way : way / 2 + high, off = (q) => Math.abs(q - long);
      const good = [...marks, ...(isStraight ? [high] : [])].filter(q => off(q) < (isStraight && q === high ? Math.max(near, high * 0.6) : near)).sort((a, b) => off(a) - off(b));
      for (const q of [...good, long]) { const got = q > 0.03 && at(q); if (got) return got; }
      return null;
    };

    // Work it out again only when the hand asked for another crease (lift easing re-runs this every frame)
    const key = [worldTool, worldDir, worldScope, mirror, foldAngle, state.freePleatOffset,
      state.dragPickedLayer ?? '', heldUV || pile || '', seedPoint || '', ...[fold.foot.x, fold.foot.y, fold.foot.z || 0, fold.u.x, fold.u.y, fold.u.z || 0].map(v => v.toFixed(4))].join('|');
    // A crease that was to click into place turns out to be out of reach: another place close by may be
    // meant, or the paper follows the bare finger. That place is not tried again before the paper has moved on
    const isSnapped = !!(snapTarget || angSnap), isOut = () => {
      const { keys, placed, sheets } = state.dragOutOfReach || {}, now = state.dragSheets;
      return !!placed && placed === state.dragPlaced && keys.includes(key)
        && (sheets === now || (sheets?.length === now?.length && !!now && now.every((m, i) => m[0] === sheets[i][0] && m[1] === sheets[i][1])));
    };
    const followFinger = () => {
      const { dragSheets: sheets } = state, others = snapId && without.length < 2 ? [...without, snapId] : null;
      Object.assign(state, { lastSnapId: snappedTo, dragAngleSnap: snappedAt });
      foldPinchedPaper(sx, sy, w, h, rawPt, !!others, others || []);
      const { keys = [], placed } = state.dragOutOfReach || {}, known = placed === state.dragPlaced ? keys : [];
      state.dragOutOfReach = { keys: known.includes(key) ? known : [...known, key], sheets, placed: state.dragPlaced };
    };
    if (isSnapped && isOut()) {
      followFinger();
      return;
    }
    /** Held fast right beside a place it fits in, the paper has arrived there: only the hand went on too far. */
    const settleBeside = (there) => {
      Object.assign(state, { lastSnapId: snappedTo, dragAngleSnap: snappedAt });
      foldPinchedPaper(there.sx, there.sy, w, h, there.landing, true, without, there.isPage);
      state.dragArrived = { ...there, key, placed: state.dragPlaced };
    };
    if (state.dragPlaced && state.dragArrived?.key === key && state.dragArrived.placed === state.dragPlaced) {
      settleBeside(state.dragArrived);
      return;
    }
    if (!state.dragLiveCompiled || state.dragLiveKey !== key || !state.dragPlaced) {
      const base = state.compiledPlanar.finalState;
      const wasLimited = !!state.dragPlaced?.limited;
      const tip = tilt ? S : v3(S.x, S.y, 0);
      const liftedEarly = Math.min(paperBounds.radius * 0.35, (isMobileViewport() ? 40 : 50) / pxScale);
      // (of a slender tip pulled aside only what ends there is between the fingers, not the body it hangs on)
      const isAside = heldUV && !tilt && !state.dragByEdge && pullsTipAside(sheetInHand(base.faces), S, fold.u);
      const inFingers = (list) => {
        const own = isAside && list ? list.filter(m => piecesOf(base.faces, base.faces[findHeldFace(base.faces, m)]).some(f => f?.pts.some(p => Math.hypot(p.x - S.x, p.y - S.y) < 0.012))) : list;
        const stays = own?.length ? staysBehind(base) : null;
        return stays ? own.filter(m => !stays.body.has(findHeldFace(base.faces, m))) : own;
      };
      const liftedNow = (much = '') => {
        state.dragSheets = null;
        const { step } = buildAt(fold, fold.radius), lifted = (close) => inFingers(sheetsLiftedWith(base, step, tip, fold.u, liftedEarly, { byEdge: state.dragByEdge, also: state.dragLegs?.also, close }));
        if (much === 'near') return lifted(!state.dragByEdge);
        const all = lifted(false), own = state.dragByEdge || much === 'all' ? all : lifted(true);
        // Nobody pulls a rim over quite straight. What hangs on it from end to end is meant to come, too, if it takes that to get there
        const { a, b } = (state.dragByEdge && state.dragHeldEdge) || {}, rim = a && norm(sub(b, a)), askew = rim ? dot(fold.u, rim) : 1;
        // (and however aslant it is pulled where the sheet in the hand ends together with all the paper, as at the end of a strip)
        // (of a fold that is being moved those sheets come that had been folded)
        const isEnd = !state.dragReopened && Math.abs(askew) < 0.94 && isWholeEnd(base.faces, sheetInHand(base.faces), S, { a, b }, scale(fold.u, -1));
        if (isEnd || Math.abs(askew) < Math.sin(Math.PI / 12)) {
          const whole = inFingers(sheetsLiftedWith(base, step, tip, norm(sub(fold.u, scale(rim, askew))), liftedEarly, { byEdge: true, also: state.dragLegs?.also }));
          const getsThere = (sheets) => {
            state.dragSheets = sheets;
            const { limited } = reachPinchedPaper(base, plainStep(buildAt(fold, fold.radius).step), tip, sub(tip, scale(fold.u, fold.radius * 2)), sheetNormal);
            state.dragSheets = null;
            return !limited;
          };
          if (whole.length > all.length && !getsThere(all) && getsThere(whole)) return whole;
        }
        if (own.length >= all.length) return all;
        // The rest of it hangs on these only far away from the fingers. Will the hand, going on like this, get far without?
        state.dragSheets = own;
        const ahead = sub(tip, scale(fold.u, liftedEarly * 2)), got = reachPinchedPaper(base, plainStep(buildAt(fold, fold.radius).step), tip, ahead, sheetNormal);
        state.dragSheets = null;
        if (!got.limited || dist(got.landing, ahead) * landScale <= 14) return own;
        state.dragTook = { all, own };
        return all;
      };
      /**
       * A flap can be turned over like the page of a book, on a ridge it hangs on. A hand that goes on beyond that place leaves
       * it there: `over` is where the spot in the hand comes to lie then. `isAhead`: the hand is on the way there with an edge
       * that lies alongside the ridge.
       */
      const pageInHand = () => {
        const { dragByEdge: byEdge, dragHeldEdge: edge, dragSheets: had, dragLegs: legs } = state, all = state.dragTook?.all || had, sheets = byEdge ? '' : [had, all].join('|');
        if (!heldUV || picked || tilt || slid || state.dragAltFree || ending?.length || (byEdge && !edge?.a)) return {};
        const goal = sub(tip, scale(fold.u, fold.radius * 2)), out = sub(goal, tip), sheet = String(heldUV), e = byEdge && norm(sub(edge.b, edge.a));
        if (!state.dragPages || Object.entries({ S, base, sheet, legs }).some(([what, now]) => state.dragPages[what] !== now)) state.dragPages = { S, base, sheet, legs, ridges: ridgesOfSheet(base.faces, heldUV) };
        const turnsOn = (landing) => {
          const line = creaseTo(landing), build = () => plainStep(buildAt(line, line.radius).step);
          const goesOver = (sheets) => {
            state.dragSheets = sheets;
            const step = build();
            if (reachPinchedPaper(base, step, tip, landing, sheetNormal).limited) return false;
            const { blocked, movingBase } = compilePlanarStep(base, step);
            return !blocked && turnsPage(base, step, movingBase);
          };
          state.dragSheets = null;
          // (a corner takes along what has come up with it, an edge what hangs on it that way)
          const isPage = byEdge ? goesOver(inFingers(sheetsLiftedWith(base, build(), tip, line.u, liftedEarly, { byEdge, also: legs?.also }))) : [had, all].some(goesOver);
          state.dragSheets = had;
          return isPage;
        };
        let found = null, least = Infinity, isAhead = false;
        for (const ridge of state.dragPages.ridges) {
          const { a, d } = ridge, w = sub(a, tip), way = scale(sub(w, scale(d, dot(w, d))), 2), len = Math.hypot(way.x, way.y), landing = add(tip, way), gap = dist(landing, goal);
          const on = dot(out, way) / len;
          if (len < leastWay || on < 0.5 * Math.hypot(out.x, out.y)) continue;
          const beyond = beyondPage(out, way, { d, e, room: 24 / landScale });
          if (beyond === null) continue;
          if (beyond * landScale < 3 ? !byEdge || on < 0.9 * Math.hypot(out.x, out.y) || Math.abs(dot(d, e)) < 0.9 : gap >= least) continue;
          if (ridge.sheets !== sheets) Object.assign(ridge, { isPage: turnsOn(landing), sheets });
          if (!ridge.isPage) continue;
          if (beyond * landScale < 3) isAhead = true;
          else [found, least] = [landing, gap];
        }
        const at = found && projectPoint(worldToCamera(found, lastCam), w, h);
        return { over: at && { landing: found, sx: at.x, sy: at.y, isPage: true }, isAhead };
      };
      const page = isOver || !state.dragByEdge || state.settle?.kind === 'lower' ? {} : pageInHand();
      if (page.over) {
        settleBeside(page.over);
        return;
      }
      const isAnew = heldUV && (!state.dragMotion || !state.dragSheets || state.dragByEdge || ending?.length) && state.settle?.kind !== 'lower';
      if (isAnew) {
        // Sheets joined right at the pinched corner come up with it. That is settled in the
        // first bit of the pull; paper that would only join later makes the flap go taut.
        // (Along an edge the crease can turn towards either end, and with it what hangs on it)
        state.dragSheets = liftedNow();
        // Laid over alongside itself the edge of a wing would take along all that ends in its point: not on the way to turning it over
        if (page.isAhead && angSnap && !snapTarget) {
          const had = state.dragSheets, bare = creaseTo(rawPt), areaOf = (list) => list.flatMap(m => piecesOf(base.faces, base.faces[findHeldFace(base.faces, m)])).reduce((sum, f) => sum + polyArea3D(f?.pts || []), 0);
          state.dragSheets = null;
          const own = bare && inFingers(sheetsLiftedWith(base, buildAt(bare, bare.radius).step, tip, bare.u, liftedEarly, { byEdge: true, also: state.dragLegs?.also }));
          state.dragSheets = had;
          if (own && areaOf([heldUV, ...own]) * 2 < areaOf([heldUV, ...had])) {
            followFinger();
            return;
          }
        }
        if (ending?.length) {
          const lead = state.dragSheets, known = lead.map(m => findHeldSheet(base.faces, m));
          Object.assign(state, { dragLead: lead.length, dragSheets: [...lead, ...ending.filter(m => !known.includes(findHeldSheet(base.faces, m)))] });
        }
      }
      if (heldUV && state.dragKeep?.length && state.settle?.kind !== 'lower') {
        const had = state.dragSheets || [];
        const extra = state.dragKeep.filter(m => findHeldSheet(base.faces, m) !== findHeldSheet(base.faces, heldUV)
          && !had.some(o => findHeldSheet(base.faces, o) === findHeldSheet(base.faces, m)));
        if (extra.length) state.dragSheets = [...had, ...extra];
      }
      const hadBoth = !!state.dragPlies;
      if (hadBoth && !isAnew) state.dragSheets = state.dragPlies;
      state.dragPlies = null;
      let limited = '', asked = null, askedShort = 0, pocket = null;
      let made = fold;
      const goal = sub(tip, scale(fold.u, fold.radius * 2));
      const reach = () => reachPinchedPaper(base, plainStep(buildAt(fold, fold.radius).step), tip, goal, sheetNormal, state.dragPlaced?.landing);
      /** Is there another place close by to click into that the sheets in the hand reach by themselves? */
      const reachesAnother = () => {
        const but = [...without, snapId];
        while (snapId && but.length < 3) {
          const next = table ? onTheTable(table, () => look(but)) : look(but), f = next.id && next.landing && creaseTo(lift(next.landing));
          if (!f) return false;
          if (!reachPinchedPaper(base, plainStep(buildAt(f, f.radius).step), tip, sub(tip, scale(f.u, f.radius * 2)), sheetNormal).limited) return true;
          but.push(next.id);
        }
        return false;
      };
      /** The place right beside this landing that the sheets in the hand reach, if there is one to click into. */
      const besideTaut = (landing) => {
        const at = projectPoint(worldToCamera(landing, lastCam), w, h);
        state.lastSnapId = snappedTo;
        const aim = takeAim(landing, at.x, at.y, w, h, { pxScale, landScale: paperPixelScale(landing, w, h), faces, snapRadius, hurry, ownWay, radius: paperBounds.radius, without, pivot });
        state.lastSnapId = snapId;
        const f = aim.id && aim.landing && creaseTo(aim.landing), step = f && buildAt(f, f.radius).step;
        if (!f || reachPinchedPaper(base, plainStep(step), tip, sub(tip, scale(f.u, f.radius * 2)), sheetNormal).limited || compilePlanarStep(base, step).blocked) return null;
        const there = projectPoint(worldToCamera(aim.landing, lastCam), w, h);
        return { landing: aim.landing, sx: there.x, sy: there.y };
      };
      /** Where the paper lies double and one ply cannot go alone, the hand has both of them: { got } or { pocket }. */
      const takeBothPlies = () => {
        const mates = heldUV && !tilt ? otherPlies(base, sheetInHand(base.faces).map(f => base.faces.indexOf(f))) : [];
        if (!mates.length) return {};
        const had = state.dragSheets || [], known = had.map(m => findHeldSheet(base.faces, m));
        if (!bringsOthers(base, [...beside, ...mates])) {
          const more = onePerSheet(base.faces, mates).map(i => uvPolyCentroid(base.faces[i].uvs)).map(q => [q.u, q.v]).filter(m => !known.includes(findHeldSheet(base.faces, m)));
          state.dragSheets = [...had, ...more];
          const got = reach();
          if (!got.limited) {
            if (more.length) state.dragPlies = had;
            return { got };
          }
        }
        state.dragSheets = picked ? null : had;
        const opened = openPocket(base, mates);
        if (!opened) state.dragSheets = had;
        return opened ? { pocket: opened } : {};
      };
      if (picked && bringsOthers(base)) {
        // Just this one sheet was picked: rather than taking along what it is joined to, it opens like a pocket
        const { dragSheets } = state;
        state.dragSheets = null;
        pocket = openPocket(base);
        if (!pocket) {
          state.dragSheets = dragSheets;
          pocket = takeBothPlies().pocket || null;
        }
      }
      if (!pocket && !isFlatPaper(base.faces) && compilePlanarStep(base, buildAt(fold, fold.radius).step).blocked) pocket = raiseEnd(base);
      if (isPlainFold && !pocket) {
        const missBy = (r) => Math.hypot(goal.x - r.landing.x, goal.y - r.landing.y) * landScale, farShort = withFinger() ? 28 : 24;
        // The flap in the hand goes alone as far as it can. Only a hand that pulls on well beyond has all that hangs on it
        // come along, and that stays on the table again as soon as the flap gets there by itself
        const took = state.dragSheets && [state.dragTook?.all, state.dragTook?.own].includes(state.dragSheets) ? state.dragTook : null;
        if (took) state.dragSheets = took.own;
        let got = reach();
        // What goes up with the flap anyway the hand has between its fingers, too: pulled along by a corner it would draw the crease askew
        const along = got.limited && heldUV && !tilt && !ending?.length ? sheetsGoneAlong(base, plainStep(buildAt(fold, fold.radius).step), tip, got.landing) : [];
        if (along.length) {
          const alone = got, own = state.dragSheets || [];
          state.dragSheets = [...own, ...along];
          got = reach();
          if (got.limited && missBy(got) > missBy(alone) - 1) [got, state.dragSheets] = [alone, own];
          else state.dragTook = { all: state.dragSheets, own };
        }
        if (took && got.limited && missBy(got) > (took.since && state.dragClock - took.since > 300 ? farShort / 2 : farShort)) {
          if (reachesAnother()) {
            followFinger();
            return;
          }
          const alone = got;
          state.dragSheets = took.all;
          got = reach();
          if (missBy(alone) < missBy(got) + 10) [got, state.dragSheets] = [alone, took.own];
        }
        // (a pull that has turned since then, or that the paper follows less and less, may well be meant for more sheets)
        const before = wasLimited && !state.dragByEdge && state.dragPlaced.asked;
        asked = before && Math.hypot(sx - home.x, sy - home.y) > 110 && dot(before, fold.u) > Math.cos(Math.PI / 24) ? before : null;
        askedShort = asked ? state.dragPlaced.askedShort : 0;
        const short = got.limited && heldUV ? missBy(got) : 0, isFar = short > farShort;
        const isTaut = asked ? short > askedShort + 12 || (isFar && askedShort <= farShort) : short > 14;
        if (isTaut) {
          if (reachesAnother()) {
            followFinger();
            return;
          }
          // (one sheet picked out of a stack opens like a pocket before it takes any other along)
          pocket = picked ? openPocket(base) : null;
        }
        if (isTaut && !pocket) {
          // The hand set out askew: the sheets that come up at once with a pull this way are the
          // ones it holds. That shows when the paper goes taut.
          asked = fold.u;
          const had = state.dragSheets || [];
          const mates = liftedNow(isFar ? 'all' : 'near');
          const extra = mates.filter(m => !had.some(o => findHeldSheet(base.faces, o) === findHeldSheet(base.faces, m)));
          let held = had;
          // Pulled where the sheet cannot go at all without those it hangs on: if they lie between
          // the fingers as well, the hand must have them all
          state.dragSheets = had;
          const boundAt = (q) => (tilt ? null : inFingers(sheetsBoundTo(base, plainStep(buildAt(fold, fold.radius).step), tip, fold.u, q))), bound = boundAt();
          // (that may show only farther on, as with corners folded up behind it whose tips lie there loose)
          const later = short > farShort * 1.4 && !ending?.length ? boundAt(fold.radius) : null, laterOn = later && [...had, ...later];
          for (const set of [extra.length ? [...had, ...extra] : null, !ending?.length && mates.length < had.length + extra.length ? mates : null, bound && [...had, ...bound], laterOn]) {
            if (!set || !got.limited) continue;
            // (not where the sheet in the hand can go on by itself, its sides folding in)
            if (set === laterOn) {
              state.dragSheets = held;
              pocket = openPocket(base);
              if (pocket) break;
            }
            state.dragSheets = set;
            const now = reach();
            if (!now.limited || missBy(now) < missBy(got) - 14) [got, held] = [now, set];
          }
          if (!pocket) state.dragSheets = held;
          askedShort = missBy(got);
          if (held !== had) state.dragTook = { all: held, own: took && took.all === had ? took.own : had, since: held === laterOn ? state.dragClock : 0 };
        }
        if (got.limited && !pocket && missBy(got) > (state.dragPlaced?.pocket || hadBoth ? 15 : 24)) {
          pocket = openPocket(base);
          if (!pocket) ({ got = got, pocket = null } = takeBothPlies());
        }
        // At a tip in which all the paper ends a hand that goes on far beyond what the flap allows folds the whole of it
        // over. (Not when the flap has gone over like a page: then it lies there, however far the hand swings on)
        const isPageOver = () => {
          const f = creaseTo(got.landing), { step } = (f && buildAt(f, f.radius)) || {};
          return !!step && turnsPage(base, plainStep(step), compilePlanarStep(base, step).movingBase);
        };
        if (got.limited && !pocket && !picked && heldUV && !tilt && missBy(got) > farShort * 1.4 && paperAngleAt(base.faces, S) < 125 && !isPageOver()) {
          const alone = got, own = state.dragSheets || [], { step } = buildAt(fold, fold.radius);
          const all = compilePlanarStep(base, { ...plainStep(step), layerScope: 'all', heldUV: undefined, heldWith: undefined }).movingBase || [];
          state.dragSheets = onePerSheet(base.faces, [...new Set(all)]).map(i => uvPolyCentroid(base.faces[i].uvs)).map(q => [q.u, q.v]);
          got = reach();
          if (got.limited) [got, state.dragSheets] = [alone, own];
          else Object.assign(state, { dragTook: { all: state.dragSheets, own }, dragPlies: null });
        }
        if (got.limited && !pocket) {
          if (isSnapped) {
            followFinger();
            return;
          }
          const arrived = !state.dragAltFree && !slid && !tilt ? besideTaut(got.landing) || (isOver || state.dragByEdge ? null : pageInHand().over) : null;
          if (arrived) {
            settleBeside(arrived);
            return;
          }
          limited = 'taut';
          made = creaseTo(got.landing);
        }
      }
      const hardlyMoves = (X) => Math.hypot(X.x - S.x, X.y - S.y, tilt ? X.z - S.z : 0) < leastWay * 0.98;
      if (!made || (limited && hardlyMoves(made.landing))) {
        // Held fast on every side (say, at the end of a ridge): the paper stays where it lies
        Object.assign(state, {
          dragSnapLabel: t('foldStopLabel'), dragLimited: 'taut', dragCurrent: S, dragCrease: null, dragMirrorCrease: null,
          dragLiveStep: null, dragLiveCompiled: null, dragPlaced: null, dragProgress: 0, dragBlocked: '',
        });
        return;
      }
      let [placed, compiled] = pocket || [buildAt(made, made.radius)];
      if (!pocket) compiled = compilePlanarStep(base, placed.step);
      if (compiled.blocked && isSnapped) {
        followFinger();
        return;
      }
      const lastShown = state.dragPlaced && !state.dragPlaced.asItWas && state.dragLiveCompiled && !state.dragLiveCompiled.blocked ? state.dragPlaced : null;
      /**
       * Among standing paper a flap cannot be carried through whatever is in the way, not even when there is room again
       * behind it. Follow the hand from the fold shown now (or from the corner itself) as far as every fold on the way
       * is one real paper can make. `make`: the fold to a place, `shown`: the last one of that kind.
       */
      const asFarAsItGoes = ([placed, compiled], make, shown) => {
        const goal = placed.landing;
        const gap = (P) => { const d = sub(goal, P); return Math.hypot(d.x, d.y, d.z) * pxScale; };
        const foldAt = (P, keepsSheets = false) => {
          const f = hardlyMoves(P) ? null : creaseTo(P), got = f && make(f, keepsSheets);
          return !got || got[1].blocked ? null : got;
        };
        const foldTo = (home, k) => foldAt(add(home, scale(sub(goal, home), k)));
        const walk = (home, start, wholeWay = false) => {
          const n = Math.max(1, Math.min(8, Math.ceil(gap(home) / 30)));
          let good = start, lo = 0, hi = 1;
          for (let i = 1; i <= n; i++) {
            const got = i === n ? (compiled.blocked ? null : [placed, compiled]) : foldTo(home, i / n);
            if (!got && wholeWay) return null;
            if (!got) { hi = i / n; break; }
            good = got;
            lo = i / n;
          }
          if (lo === 1) return good;
          for (let it = 0; it < 4; it++) {
            const got = foldTo(home, (lo + hi) / 2);
            if (got) { good = got; lo = (lo + hi) / 2; } else hi = (lo + hi) / 2;
          }
          return good;
        };
        // With something in the way straight ahead the paper slides along it, as near to the hand as it gets
        const slide = (start) => {
          const until = performance.now() + 14;
          let at = start ? start[0].landing : v3(S.x, S.y, goal.z), good = start, side = 1;
          for (let px = Math.min(36, gap(at) * 0.8); px > 5 && performance.now() < until;) {
            const d = sub(goal, at);
            const ahead = scale(d, px / (Math.hypot(d.x, d.y, d.z) * pxScale || 1)), across = cross(sheetNormal, ahead);
            let went = false;
            for (const turn of [0.45, -0.45, 1.05, -1.05]) {
              const to = add(at, add(scale(ahead, Math.cos(turn)), scale(across, side * Math.sin(turn))));
              const got = gap(to) < gap(at) - 1 && foldAt(to, !!heldUV);
              if (!got) continue;
              [good, at, went] = [got, to, true];
              if (turn < 0) side = -side;
              break;
            }
            if (!went) px /= 2;
          }
          return good;
        };
        const corner = v3(S.x, S.y, goal.z);
        let best = shown ? walk(shown.landing, [{ ...shown }, state.dragLiveCompiled]) : null;
        if (!best) best = walk(corner, null);
        // Starting over from the corner counts only if that way is clear all along
        else if (best[0] !== placed && !compiled.blocked) best = walk(corner, null, true) || best;
        return !best || best[0] !== placed ? slide(best) : best;
      };
      if (compiled.blocked ? compiled.blocked !== 'thick' : !pocket && !isFlatPaper(base.faces)) {
        const isSame = (step, f) => foldsAsFarAs(base, plainStep(step), tip, f.u, f.radius);
        // (nor does it take more sheets along on the way there)
        const isOwn = !!heldUV && !pocket && isSame(placed.step, made);
        const best = asFarAsItGoes([placed, compiled], (f, keepsSheets) => {
          const c = buildAt(f, f.radius);
          return (keepsSheets || isOwn) && !isSame(c.step, f) ? null : [c, compilePlanarStep(base, c.step)];
        }, lastShown);
        if (best && best[0] !== placed) { [placed, compiled] = best; limited = 'blocked'; }
      }
      if (limited && isSnapped) {
        followFinger();
        return;
      }
      if (slid?.step.way) {
        // It was turned inside, or around: so it is where the hand sets it now, or as near to it as that goes
        const { type, way } = slid.step;
        const turn = (c) => {
          const step = namedFold({ ...c.step, type, foldDir: c.step.type, way }, type), turned = compilePlanarStep(base, step);
          return turned.blocked ? null : [{ ...c, step }, turned];
        };
        let got = limited || compiled.blocked ? null : turn(placed);
        if (!got) {
          const way = sub(sub(S, scale(fold.u, fold.radius * 2)), slid.at);
          const at = (k) => { const f = creaseTo(add(slid.at, scale(way, k))); return f && turn(buildAt(f, f.radius)); };
          limited = 'blocked';
          // (a moment ago it went `share` of the way: not much will have changed, and it gets closer every time)
          let lo = 0, hi = 1, k = slid.share || 0, by = slid.by || 1 / 32;
          for (let i = 0; i < 12 && hi - lo > 0.032; i++) {
            const now = at(k);
            if (now) [got, lo] = [now, k];
            else hi = k;
            if (!now && !k) break;
            k = hi === 1 ? Math.min(lo + by, (lo + 1) / 2) : lo === 0 && !got ? Math.max(0, hi - by) : (lo + hi) / 2;
            by *= 2;
          }
          Object.assign(slid, { share: lo, by: Math.max(1 / 128, Math.min(1 / 32, (hi - lo) / 2)) });
        }
        if (got) [placed, compiled] = got;
      }
      const isAimed = !tilt && placed.step.heldUV && placed.line && !placed.pocket && !compiled.blocked;
      const alsoBehind = () => {
        const both = repeatBehind(base, placed.step);
        if (both) [placed, compiled] = [{ ...placed, step: withBehind(both, placed.step), isBehind: true }, both.compiled];
        return !!both;
      };
      if (slid?.behind && isAimed) {
        // (the flap in front and the one behind it go on moving alike, or no farther)
        if (!alsoBehind() && lastShown) [placed, compiled, limited] = [{ ...lastShown }, state.dragLiveCompiled, 'blocked'];
      } else if (mirror && isAimed) {
        // The other half of the model does what the hand does to this one. The two flaps may well want the same place or
        // the same paper: then they come as far as they both can. Without such a flap over there it may lie behind, where
        // the model was folded in half; or else this half folds alone.
        const isMiddle = [placed.p1, placed.p2].every(q => Math.abs(q.x - paperBounds.center.x) < 0.04), twin = twinOf(inHand());
        const isAll = isMiddle || (twin && Math.abs(placed.line.u.x) < 0.05 && compiled.movingBase?.includes(findHeldFace(base.faces, twin.heldUV)));
        const goal = isAll ? null : bothAt(base, placed.line, placed.reach);
        const pair = goal?.[1].blocked ? asFarAsItGoes(goal, (f) => bothAt(base, f, f.radius), lastShown?.mirrorCrease ? lastShown : null) : goal;
        if (pair && !unlike && !pair[1].blocked && pair[0].reach > placed.reach * 0.2) {
          if (pair !== goal) limited = 'blocked';
          [placed, compiled] = pair;
        } else if (slid && lastShown) [placed, compiled, limited] = [{ ...lastShown }, state.dragLiveCompiled, 'blocked']; // (both ears folded before go on moving alike)
        else if (!isAll && !alsoBehind()) placed.isAlone = true;
      }
      placed.limited = limited;
      Object.assign(placed, { asked, askedShort });
      const missed = sub(sub(S, scale(fold.u, fold.radius * 2)), placed.landing);
      placed.shortPx = Math.hypot(missed.x, missed.y, missed.z) * pxScale;
      const scopeNow = scopeWord();
      if (scopeNow !== scopeSaid) {
        // Which sheets go along has only come out now
        labelKeys.splice(0, scopeSaid ? 1 : 0, ...(scopeNow ? [scopeNow] : []));
        nameSnap();
        placed.step = renamedScope(placed.step, placed.isBehind ? '' : scopeNow);
      }
      state.dragPlaced = placed;
      state.dragLiveCompiled = compiled;
      state.dragLiveKey = key;
      if ((limited || compiled.blocked) && !wasLimited && !tryingOut) triggerHaptic([10, 30, 10]);
    }
    if (clicks) clickInPlace();
    const placed = state.dragPlaced;
    if (slid && !slid.aside && placed.limited && placed.shortPx > 28 && !state.settle && foldsAnewInstead(sx, sy, w, h, placed.shortPx)) return;
    state.dragCurrent = placed.landing;
    const { span, spans = [span] } = state.dragLiveCompiled;
    state.dragCrease = { p1: placed.p1, p2: placed.p2, span: spans[0] };
    state.dragMirrorCrease = placed.mirrorCrease && { ...placed.mirrorCrease, span: spans[1] };
    state.dragLiveStep = placed.step;
    state.dragLimited = placed.limited;
    state.dragBlocked = state.dragLiveCompiled.blocked || '';
    if (placed.pocket) state.dragSnapLabel = t({ petal: 'pullPetalLabel', wall: 'pullWallLabel' }[placed.pocket] || 'pullSquashLabel');
    else if (placed.isBehind) state.dragSnapLabel = [...(slid ? [t('slideLabel')] : []), ...['behindToo', ...labelKeys.filter(k => k !== 'autoFlapLabel')].map(k => t(k))].join(' · ');
    if (state.dragBlocked) state.dragSnapLabel = t(state.dragBlocked === 'thick' ? 'foldThickLabel' : 'foldBlockedLabel');
    else if (placed.limited && placed.shortPx > 16) {
      state.dragSnapLabel = t(placed.limited === 'taut' && state.dragStackedCorner && !state.dragPicked && state.dragScopeMode !== 'all' && !holdsAllThere() ? 'foldTautLabel' : 'foldStopLabel');
    }
    // Refused from the very start: the paper only strains a little under the finger
    const theta = Math.PI - 2 * Math.atan(state.dragLift);
    state.dragProgress = state.dragBlocked ? 0.06 : Math.max(0.02, Math.min(0.995, theta / targetRad));
  }

  /** The paper comes to a place it lines up with: that is felt and heard. */
  function clickInPlace() {
    if (tryingOut) return;
    triggerHaptic(8);
    paperAudio.snapTick();
  }

  /** How hurried is the hand, 0..1? On its way it only passes places by; slowing down it takes aim. */
  function handHurry(now = performance.now()) {
    if (state.settle?.kind === 'lower') return 0;
    const pace = state.dragPace * Math.exp(-Math.max(0, now - state.dragLastMoveT - 20) / 60);
    return Math.max(0, Math.min(1, (pace - 0.3) / 0.6));
  }

  /** Per-frame drag physics: hand-speed driven lift height, eased like a real wrist. */
  function stepDragPhysics(dt, now) {
    if (!state.dragFoldActive || gestureMode !== 'drag-fold') return;
    stepDragFrame(dt);
    stepEdgeSlide(dt, now);
    if (!state.dragFoldActive) return;
    const restsOpen = (op) => op?.open && !op.stuck && state.dragMotion && now - op.restAt >= HAND_OPEN_REST_MS;
    if (now - state.dragLastMoveT > 70) state.dragSpeedTarget = 0;
    state.dragClock = now;
    if (!state.dragTold && isToTell('beside') && isBesidePlace(now)) {
      noteTip('beside');
      state.dragTold = true;
    }
    if (hasSecondThoughts(now)) {
      noteTip('beside', true);
      triggerHaptic(6);
      updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
      updateFreeBanner();
    }
    // A flap brought to rest is folded back there, and stands after a while, without the hand moving
    if (state.dragBack ? mayStandThere() && now - state.dragStill.at > HAND_BACK_STAND_MS : asksFoldBack(lastDragSx, lastDragSy, lastDragW, lastDragH)) {
      updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
      updateFreeBanner();
    }
    if (isBackHome(lastDragSx, lastDragSy, lastDragW, lastDragH)) {
      updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
      updateFreeBanner();
    }
    const attack = state.dragSpeedTarget > state.dragSpeed ? 14 : 3.2;
    state.dragSpeed += (state.dragSpeedTarget - state.dragSpeed) * (1 - Math.exp(-dt * attack));
    const liftTarget = state.dragSnapped || state.dragLimited ? 0.11 : Math.max(0.16 + 0.16 * state.dragSpeed, state.dragSlid?.lift || 0);
    const prevLift = state.dragLift;
    state.dragLift += (liftTarget - state.dragLift) * (1 - Math.exp(-dt * 9));
    paperAudio.rustle(state.dragSpeed);
    if (state.dragHingeActive || state.dragIsUnfold) {
      const was = isMarkedAhead();
      markFoldBack(lastDragW, lastDragH);
      if (isMarkedAhead() !== was) updateFreeBanner();
    }
    const making = !state.dragLimited && !state.dragCancelZone;
    for (const m of state.dragAhead) m.k += ((m.on && making ? 1 : 0) - m.k) * (1 - Math.exp(-dt * 9));
    state.dragAhead = state.dragAhead.filter(m => m.on || m.k > 0.03);
    if (state.dragHingeActive) {
      // Past its dead point the flap swishes over, it does not jump
      const { dragHinge: hg, dragProgress: to } = state, most = dt * 7;
      hg.seen = Math.abs((hg.seen ?? to) - to) <= most ? to : hg.seen + Math.sign(to - hg.seen) * most;
      // Holding the flap still for a moment leaves it standing at that angle, unless it is back
      // where the hand took it: a short flap stands steep there after the least little slip
      if (now - hg.still.at > 90) layWhereHandRests();
      const deg = hg.t * hg.maxDeg;
      const isAway = Math.hypot(lastDragSx - dragStartX, lastDragSy - dragStartY) > (withFinger() ? 9 : 7);
      // (unless it is to be folded back there: that is asked first)
      const since = Math.max(hg.still.at, (mayFoldBack() && state.dragStill?.at) || 0);
      if (!state.dragHingeHeld && isAway && staysUp(deg, isStanding(hg)) && now - since > HAND_STAND_MS) {
        state.dragHingeHeld = true;
        triggerHaptic(12);
        paperAudio.snapTick();
        showHingePose();
        updateFreeBanner();
      }
      if (restsOpen(state.dragHinge.opening)) updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
      return;
    }
    if (state.dragIsUnfold && restsOpen(state.dragUnfoldArc?.opening)) updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
    if ((Math.abs(state.dragLift - prevLift) > 0.0015 || state.dragHurry - handHurry(now) > 0.1) && !state.dragIsUnfold) {
      updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
    }
  }

  // ---------------------------------------------------------------------------
  // Release physics: the flap drops and is pressed flat (or springs back open)
  // ---------------------------------------------------------------------------
  function clipCreaseToPaper(cr, faces) {
    if (!cr || !faces || !faces.length) return null;
    if (cr.span) return { p1: cr.span[0], p2: cr.span[1] };
    const N = 90;
    let first = -1, last = -1;
    for (let i = 0; i <= N; i++) {
      const tt = i / N;
      const x = cr.p1.x + (cr.p2.x - cr.p1.x) * tt;
      const y = cr.p1.y + (cr.p2.y - cr.p1.y) * tt;
      let inside = false;
      for (const f of faces) {
        if (pointInPoly2D(x, y, f.pts)) { inside = true; break; }
      }
      if (inside) {
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first < 0 || last <= first) return null;
    const lerpPt = (tt) => v3(cr.p1.x + (cr.p2.x - cr.p1.x) * tt, cr.p1.y + (cr.p2.y - cr.p1.y) * tt, 0);
    return { p1: lerpPt(first / N), p2: lerpPt(last / N) };
  }

  function startSettle(spec) {
    finishSettleNow();
    state.settle = {
      ...spec,
      elapsed: 0,
      p: spec.from,
      spring: createSpringState(spec.from, spec.v0 || 0),
      pressed: false,
    };
  }

  /** Whatever is still on its way comes to lie at once. */
  function finishSettleNow() {
    finishTurnOver();
    endSettle();
  }

  function endSettle() {
    const st = state.settle;
    if (!st) return;
    if (st.kind === 'lower') {
      state.dragLift = 0;
      updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
    }
    state.settle = null;
    if (!st.pressed && st.onPress) st.onPress();
    if (st.onDone) st.onDone();
  }

  function stepSettle(passed) {
    const st = state.settle;
    if (!st) return;
    const dt = st.elapsed ? passed : Math.min(1 / 60, passed); // (letting go took a while in itself)
    st.elapsed += dt;
    const { from, kind } = st;
    if (kind === 'lower') {
      // The hand presses the lifted corner straight down where the finger is: the lift
      // height falls to zero (gravity-like) while the crease re-solves every frame, so the
      // corner touches down exactly under the cursor.
      const tau = Math.min(1, st.elapsed / st.dur);
      const fall = 0.3 * tau + 0.7 * tau * tau;
      state.dragLift = st.lift0 * (1 - fall);
      updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
      if (tau >= 1) endSettle();
    } else if (kind === 'press') {
      if (state.paperPhysics) {
        st.spring = stepDampedSpring(st.spring, 1, dt, state.paperMaterial, { omegaMul: 1.25 });
        st.p = Math.max(0, Math.min(1.04, st.spring.x));
        if (st.spring.settled || st.elapsed > 0.9) {
          st.p = 1;
          if (!st.pressed) { st.pressed = true; if (st.onPress) st.onPress(); }
          state.settle = null;
          if (st.onDone) st.onDone();
        }
      } else {
        // Gravity-like drop that accelerates into the table, then the crease is pressed
        const tau = Math.min(1, st.elapsed / st.dur);
        st.p = from + (1 - from) * (0.3 * tau + 0.7 * tau * tau);
        if (tau >= 1) {
          st.p = 1;
          if (!st.pressed) { st.pressed = true; if (st.onPress) st.onPress(); }
          state.settle = null;
          if (st.onDone) st.onDone();
        }
      }
    } else if (kind === 'precrease') {
      // Press flat, hold a beat, then let the sheet spring back open with a crease
      const d1 = st.dur, hold = 0.06, d2 = 0.34;
      const e = st.elapsed;
      if (e < d1) {
        const tau = e / d1;
        st.p = from + (1 - from) * (0.3 * tau + 0.7 * tau * tau);
      } else {
        if (!st.pressed) { st.pressed = true; if (st.onPress) st.onPress(); }
        if (e < d1 + hold) st.p = 1;
        else if (state.paperPhysics) {
          st.spring = stepDampedSpring(st.spring, 0, dt, state.paperMaterial, { omegaMul: 1.1 });
          st.p = Math.max(0, Math.min(1, st.spring.x));
          if (st.spring.settled || e > d1 + hold + 1.1) {
            st.p = 0;
            state.settle = null;
            if (st.onDone) st.onDone();
          }
        } else {
          const tau = Math.min(1, (e - d1 - hold) / d2);
          st.p = 1 - (1 - Math.pow(1 - tau, 3));
          if (tau >= 1) {
            st.p = 0;
            state.settle = null;
            if (st.onDone) st.onDone();
          }
        }
      }
    } else {
      // 'spring' toward st.to using damped second-order spring when paperPhysics is enabled
      if (st.elapsed < (st.delay || 0)) {
        st.p = from;
        return;
      }
      if (state.paperPhysics) {
        const mat = getPaperMaterial(state.paperMaterial);
        st.spring = stepDampedSpring(st.spring, st.to, dt, state.paperMaterial, {
          omegaMul: st.to > from ? mat.unfoldSnap : 1.0,
        });
        st.p = Math.max(0, Math.min(1, st.spring.x));
        if (hasLanded(st.spring, st.to) || (st.elapsed - (st.delay || 0)) > 1.2) {
          st.p = st.to;
          state.settle = null;
          if (st.onDone) st.onDone();
        }
      } else {
        const tau = Math.max(0, Math.min(1, (st.elapsed - (st.delay || 0)) / st.dur));
        const eased = 1 - Math.pow(1 - tau, 3);
        st.p = from + (st.to - from) * eased;
        if (tau >= 1) {
          st.p = st.to;
          state.settle = null;
          if (st.onDone) st.onDone();
        }
      }
    }
  }

  function flashCreases(segments) {
    const segs = (segments || []).filter(Boolean);
    if (!segs.length) return;
    state.creaseFlash = { segments: segs, start: performance.now(), dur: 520 };
  }

  /**
   * A standing flap is laid open or shut where the hand rests on that place, however it got there. One that lay
   * shut is meant to lie open as soon as it is nearly there: nobody leaves it hanging just above the table.
   */
  function layWhereHandRests() {
    const hg = state.dragHinge, stood = isStanding(hg);
    if (hg.maxDeg < 180 || state.dragHingeHeld || (!stood && hg.arcT > 0.17)) return;
    const scr = projectHandPath(hg.path, lastCam, lastDragW, lastDragH), { x, y } = onSwingRoute(scr, lastDragSx, lastDragSy, lastDragW, lastDragH);
    const near = stood ? [14, 18] : [26, 34], end = endUnderHand(scr, x, y, hg.arcT, hg.t0, near[+withFinger()]);
    if (end === null || (!stood && end)) return;
    hg.arcT = hg.t = end;
    showHingePose();
  }

  /** Let go of a swinging flap: it falls open, falls shut, or stands where the hand paused. */
  function releaseHingeSwing() {
    const hg = state.dragHinge;
    if (handHurry() < 0.5) layWhereHandRests();
    const from = hg.seen ?? state.dragProgress;
    const target = resolveHingeRelease({ deg: hg.t * hg.maxDeg, startDeg: hg.startDeg, held: state.dragHingeHeld || !!hg.stoodUp, far: hg.carry?.far, maxDeg: hg.maxDeg, px: flapPx(hg) });
    const step = hg.hint?.step || getLastEditableFoldStep()?.step, pull = pullToAskAbout(hg.path.samples[0].p);
    paperAudio.stopRustle();
    keepReopened();
    clearInteractiveDraft();
    updateFreeBanner();
    if (!step) return;
    startSettle({
      compiled: hg.compiled, from, to: Math.min(1, target / hg.maxDeg), kind: 'spring', dur: 0.24,
      onDone: () => {
        if (target === 0) {
          paperAudio.unfold();
          triggerHaptic(10);
          addFreeStep(makeUnfoldStep(step, hg.hint), 0, true);
          askWhatElse(pull);
          return;
        }
        paperAudio.crease(target === 180 ? 0.8 : 0.35);
        if (target === hg.startDeg) {
          askWhatElse(pull, true);
          return;
        }
        clearUnpressedSpringback();
        if (hg.hint) turnFlap(hg.hint, target);
        else setLastStepAngle(target);
        if (target < 180) showToast(t('handStandToast', target), 1800);
        else if (!hg.hint) maybeArmSpringbackForLastStep();
        if (target < hg.startDeg) askWhatElse(pull);
      },
    });
  }

  /** The step that leaves this flap standing at this angle, or presses it flat again. */
  function makeStandStep({ foldId, subFoldIdx, isWholeStack, step: folded }, deg) {
    const inWords = ({ freeStepStand, freeStepLayFlat, freeStepDescStand, freeStepDescLayFlat }) => (deg < 180 ? { label: freeStepStand(deg), desc: freeStepDescStand(deg) } : { label: freeStepLayFlat, desc: freeStepDescLayFlat });
    const en = inWords(UI_STRINGS.en), ko = inWords(UI_STRINGS.ko);
    const step = {
      type: 'stand', targetFoldId: foldId, ...(Number.isInteger(subFoldIdx) ? { targetSubFoldIdx: subFoldIdx } : {}), angleDeg: deg,
      label: en.label, labelEn: en.label, labelKo: ko.label,
      technique: 'Turn a flap', techniqueEn: UI_STRINGS.en.freeStepTurnTech, techniqueKo: UI_STRINGS.ko.freeStepTurnTech,
      descEn: en.desc, descKo: ko.desc,
    };
    return isWholeStack && folded?.folds?.length > 1 ? { ...step, ...namesAsPair(step, folded.behind) } : step;
  }

  /** A flap folded earlier is left standing at this angle, or pressed flat again. */
  function turnFlap(hint, deg) {
    const step = makeStandStep(hint, deg);
    // The same flap once more: one step says where it stands now, and Undo knows where it stood before
    const last = state.freeSteps[state.freeSteps.length - 1];
    const again = last?.type === 'stand' && last.targetFoldId === step.targetFoldId && last.targetSubFoldIdx === step.targetSubFoldIdx;
    if (again) state.freeSteps.pop();
    if (addFreeStep(again ? { ...step, was: last } : step, 0, true) === false && again) {
      state.freeSteps.push(last);
      rebuildCompiledTimeline();
      state.playPos = state.freeSteps.length;
      syncUI();
    }
  }

  const spotOf = (snapId) => snapId.split(':')[1];

  /** A place the hand has left again, and stayed away from for a while, is not the one it is after: one can put the paper down close by, too. */
  function isRefused(snapId) {
    return state.dragClock - (state.dragLeft.get(spotOf(snapId))?.at ?? Infinity) > 300;
  }

  /** Does the hand rest a little farther from the place where the paper has clicked in than before? Then it is not after that place. */
  function hasSecondThoughts(now) {
    const { dragLanding: on, dragStill: still, dragLeft: left } = state;
    if (!on?.id || on.id !== state.lastSnapId || !still || !state.dragSnapped || state.dragBack || state.dragHingeActive || state.dragIsUnfold) return false;
    const { rest, near } = thinkAgain(on.rest, state.dragOff, now - still.at, withFinger() ? 8 : 5), rests = rest !== undefined;
    on.rest = rest;
    if (near) left.set(spotOf(on.id), { at: -Infinity, near });
    else if (rests) left.delete(spotOf(on.id)); // (back at rest there it is welcome again)
    return near > 0;
  }

  /** The hand rests, and the paper has clicked in at some distance from the fingertip. */
  function isBesidePlace(now) {
    const { dragSnapped, dragOff: off, dragStill: still, dragSlid, dragBack, dragIsUnfold, dragHingeActive } = state;
    return dragSnapped && off > (withFinger() ? 14 : 9) && !!still && now - still.at > 350 && !(dragSlid || dragBack || dragIsUnfold || dragHingeActive);
  }

  /** The place the paper has been brought to, and the one before if it lay there for a while. */
  function noteLanding(now) {
    const { dragLanding: on, dragPointer: at } = state;
    const id = state.dragSnapped && state.dragPlaced && !state.dragIsUnfold && !state.dragHingeActive ? state.lastSnapId : '';
    const [from, to] = [on?.id, id].map(q => q && spotOf(q)), left = state.dragLeft;
    if (from !== to) {
      // (back at once from a little too far it is there after all, however long it stays)
      if (to && isRefused(id)) left.set(to, { ...left.get(to), at: -Infinity }); else left.delete(to);
      if (from && !left.has(from)) left.set(from, { at: now });
    }
    if (on?.id === id) Object.assign(on, at);
    else state.dragLanding = { ...at, id, since: now, before: on?.id && now - on.since > 90 ? { ...on, before: null, left: now } : on?.before };
  }

  /** The hand had brought the paper to its place and only slipped off it while letting go. */
  function backToLanding(w, h) {
    const { dragLanding: on, dragPointer: at } = state, was = on?.before;
    if (!was || was.id === on.id || !at || handAt - was.left > 110 || state.dragLeft.get(spotOf(was.id))?.near) return;
    if (Math.hypot(at.x - was.x, at.y - was.y) > (withFinger() ? 11 : 6)) return;
    state.lastSnapId = was.id;
    updateDirectDragFold(was.x, was.y, w, h);
    if (state.lastSnapId !== was.id) updateDirectDragFold(at.x, at.y, w, h);
  }

  function releaseDirectDrag() {
    state.dragClock = handAt;
    if (dragMoved && isBackHome(lastDragSx, lastDragSy, lastDragW, lastDragH, true)) putBackHome(lastDragW, lastDragH);
    if (!state.dragBack && dragMoved) foldsBackThere(lastDragSx, lastDragSy, lastDragW, lastDragH, true);
    if (state.dragHingeActive) {
      releaseHingeSwing();
      return;
    }
    const compiled = state.dragLiveCompiled;
    const p0 = state.dragProgress || 0;
    const step = state.dragLiveStep;
    const baseFaces = state.compiledPlanar?.finalState?.faces || [];
    const isUnfold = state.dragIsUnfold, beenOver = state.dragUnfoldArc?.carry?.far;
    const stroked = ridgeBeside && ridgesNear(ridgeBeside, lastDragSx, lastDragSy, withFinger() ? 34 : 24).length > 0;
    ridgeBeside = null;
    const { dragSlid: slid } = state;
    // A tap that slipped a little is not a hand putting something right, nor one that folds a narrow strip
    const slipped = (slid ? slid.far : state.dragFar.px) < 22 && handAt - pressedAt < (slid ? 250 : 160);
    const cancel = state.dragCancelZone || !dragMoved || (slipped && !slid && !isUnfold);
    if (slid && (cancel || slipped || !step || !compiled || compiled.blocked)) {
      // Not shifted after all: the fold lies where it was, unless the hand has opened it
      paperAudio.stopRustle();
      clearInteractiveDraft();
      updateFreeBanner();
      if (slipped) return;
      if (cancel && dragMoved) {
        state.freeSteps = [...slid.others, slid.step];
        addFreeStep(makeUnfoldStep(slid.step), 0, true);
      }
      else if (compiled?.blocked) showToast(t(blockedToastKey(compiled.blocked)), 3600);
      return;
    }
    const keepDrag = {
      dragStart: state.dragStart,
      dragPickedLayer: state.dragPickedLayer,
      dragAutoFlap: state.dragAutoFlap,
      dragPickedFaceUV: state.dragPickedFaceUV,
      dragPickedFaceCentroid: state.dragPickedFaceCentroid,
      dragStackedCorner: state.dragStackedCorner,
      dragOnePiece: state.dragOnePiece,
      dragLayerToggle: state.dragLayerToggle,
      dragScopeMode: state.dragScopeMode,
      dragPile: state.dragPile,
      dragLead: state.dragLead,
      dragShiftFlip: state.dragShiftFlip,
      dragAltFree: state.dragAltFree,
      dragLift: state.dragLift,
      dragLiveKey: state.dragLiveKey,
      dragByEdge: state.dragByEdge,
      dragInside: state.dragInside,
      dragPressPt: state.dragPressPt,
      dragAlignTargets: state.dragAlignTargets,
      dragPoints: state.dragPoints,
      dragHeldEdge: state.dragHeldEdge,
      dragTable: state.dragTable,
      dragTurn: state.dragTurn,
      dragMotion: 'fold',
      dragPicked: state.dragPicked,
      dragKeep: state.dragKeep,
      dragSheets: state.dragSheets,
      dragPlies: state.dragPlies,
      dragLegs: state.dragLegs,
      dragPlaced: state.dragPlaced,
      dragSlid: slid,
      lastSnapId: state.lastSnapId,
      dragLeft: state.dragLeft,
      dragAngleSnap: state.dragAngleSnap,
    };
    const stood = slid && standsAs.get(slid.step); // (shifted, that flap can stand there all the same)
    const stands = cancel || !compiled || compiled.blocked ? null : !slid ? standsInstead(compiled) : stood && (stood.own || slid.from === slid.others.length) ? stood : null, pull = isUnfold && state.dragUnfoldArc?.pair ? pullToAskAbout(state.dragUnfoldArc.pair.unfolded) : null;
    // Laid by eye alone, where it lines up with nothing: that is the kind of fold one wants to touch up
    const byEye = isHandMode() && !slid && !state.dragByEdge && !state.dragSnapped && !state.dragAngleSnap && !state.dragLimited;
    const isLoose = isHandMode() && !state.dragSnapped && !state.dragLimited;
    paperAudio.stopRustle();
    if (cancel && !slid) askWhatElse(state.dragReopened?.pull);
    const before = keepReopened();
    clearInteractiveDraft();
    updateFreeBanner();

    if (!compiled || !step) return;

    if (cancel) {
      if (p0 > 0.01) {
        startSettle({ compiled, from: p0, to: 0, kind: 'spring', dur: 0.24 + 0.16 * p0 });
      }
      return;
    }

    if (!isUnfold && compiled.blocked) {
      // The paper refuses: it springs back and we say why
      startSettle({ compiled, from: p0, to: 0, kind: 'spring', dur: 0.28 + 0.16 * p0 });
      showToast(t(blockedToastKey(compiled.blocked)), 3600);
      triggerHaptic([12, 40, 12]);
      return;
    }

    if (isUnfold) {
      if (carriesOver(p0, beenOver)) {
        startSettle({
          compiled, from: p0, to: 1, kind: 'spring', dur: 0.16 + 0.24 * (1 - p0),
          onDone: () => { paperAudio.unfold(); triggerHaptic(10); addFreeStep(step, 0, true); askWhatElse(pull); },
        });
      } else {
        // Not pulled far enough: the crease's memory snaps the flap back down
        startSettle({
          compiled, from: p0, to: 0, kind: 'spring', dur: 0.2 + 0.2 * p0,
          onDone: () => { paperAudio.crease(0.5); askWhatElse(pull, true); },
        });
      }
      return;
    }

    // Keep the live drag alive while the corner is lowered onto the table under the finger
    state.dragFoldActive = true;
    Object.assign(state, keepDrag);
    state.dragLiveCompiled = compiled;
    state.dragLiveStep = step;
    state.dragProgress = p0;
    const isPrecrease = step.type === 'precrease' || !!step.isPrecrease;
    const pressNow = () => {
      paperAudio.crease(1);
      triggerHaptic([6, 28, 14]);
      flashCreases([
        clipCreaseToPaper(state.dragCrease, baseFaces),
        clipCreaseToPaper(state.dragMirrorCrease, baseFaces),
      ]);
    };
    startSettle({
      kind: 'lower',
      lift0: Math.max(0.0001, keepDrag.dragLift),
      dur: 0.1 + 0.24 * (1 - p0),
      onPress: pressNow,
      onDone: () => {
        const finalStep = state.dragLiveStep || step;
        const finalCompiled = state.dragLiveCompiled || compiled;
        const finalP = state.dragProgress;
        clearInteractiveDraft();
        if (isPrecrease) {
          // Pre-crease: pressed flat, then the sheet relaxes back open leaving the crease
          startSettle({
            compiled: finalCompiled, from: finalP, to: 0, kind: 'spring', dur: 0.36, delay: 0.06,
            onDone: () => { addFreeStep(finalStep, 0, true); },
          });
        } else {
          const added = addDraggedFold(asLaid(finalStep, isLoose), finalCompiled.endState, before);
          if (added === false) return;
          if (stroked) alongRidge.add(state.freeSteps[state.freeSteps.length - 1]);
          if (stands) {
            standsAs.set(state.freeSteps[state.freeSteps.length - 1], stands);
            updateFreeContextBar();
          }
          // (that there were more sheets is worth a word only if some stayed behind)
          const last = state.freeSteps.length - 1, isStackSplit = () => !handsOwn(state.freeSteps[last]).pile && !!foldWithPile(sheetBefore(last), state.freeSteps[last]);
          if (keepDrag.dragPlaced?.isAlone) showToast(t('toastMirrorAlone'), 3600);
          else if (keepDrag.dragPlaced?.isBehind && !slid) showToast(t('toastMirrorBehind'), 3600);
          else if (fanHintDue && !fanHintShown && isStackSplit()) {
            showToast(t(!pileHintShown ? 'toastFrontFolded' : withFinger() ? 'toastSheetPickTouch' : 'toastSheetPick'), 3600);
            fanHintShown = pileHintShown;
            pileHintShown = true;
          } else if (byEye && !slideHintShown) {
            slideHintShown = true;
            showToast(t('toastSlideHint'), 4200);
          }
        }
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Scissors: they go along the line one draws, through every layer. What no longer hangs together with most of the paper falls away
  // (with Shift that is what stays). Cut-away paper stays gone when the model is unfolded later: fold, cut, unfold makes a snowflake.
  // ---------------------------------------------------------------------------
  function takeScissors(x, y, w, h) {
    const at = screenToPlane(x, y, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1));
    if (!at) return false;
    hideToast();
    state.cut = { trail: [], px: paperPixelScale(v3(0, 0, 0), w, h), line: [], lines: [], gone: null, cost: 0, readAt: 0 };
    return true;
  }

  /** The scissors went on to (x, y). What comes of it is worked out for the next picture, not at every little move. */
  function moveScissors(x, y, w, h, { shiftKey, altKey }) {
    const at = screenToPlane(x, y, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1));
    if (at) state.cut.trail.push({ x: at.x, y: at.y });
    Object.assign(state.cut, { pointer: { x, y }, isOther: !!shiftKey, isFree: !!altKey, isStale: true });
  }

  /** What would be cut now: `line` as it is drawn, `lines` all the ways the scissors go, `gone` what falls off (null: nothing). */
  function readCut(w, h, isAtOnce = false) {
    const { cut } = state, began = performance.now();
    if (!cut?.isStale || !lastCam || !state.compiledPlanar || (!isAtOnce && began - cut.readAt < cut.cost * 2)) return;
    const { faces } = state.compiledPlanar.finalState, isFinger = withFinger(), axisX = state.freeMirror ? computePaperBounds(faces).center.x : null;
    const spotNear = cut.isFree ? null : (x, y, within) => {
      const at = projectPoint(worldToCamera(v3(x, y, 0), lastCam), w, h), snap = findNearestSnap(at.x, at.y, w, h, within);
      return snap && [snap.x, snap.y];
    };
    const { line, isStraight, isRing } = strokeMeant(faces, cut.trail, cut.px, { isFinger, spotNear }), whole = [];
    if (dragMoved && line.slice(1).some(([x, y], i) => Math.hypot(x - line[i][0], y - line[i][1]) > 0.04)) {
      const led = ledOut(faces, line, (isFinger ? 26 : 14) / cut.px, axisX);
      whole.push(led);
      if (axisX !== null) whole.push(led.map(([x, y]) => [2 * axisX - x, y]));
    }
    const lines = whole.map(list => list.map(q => q.map(v => Math.round(v * 1e6) / 1e6)));
    const parted = lines.length ? snipAlong(faces, lines, cut.isOther) : null, gone = parted && scrapsInSight(parted, isViewingBackSide() ? -1 : 1);
    Object.assign(cut, { line, isStraight, isRing, lines, gone, isStale: false, readAt: performance.now(), cost: performance.now() - began });
    updateFreeBanner();
  }

  const CUTS = {
    straight: {
      labelEn: 'Scissors Cut', labelKo: '가위로 자르기',
      descEn: 'Snip straight through every layer and let the scrap fall away. Unfold later to reveal the cut pattern.',
      descKo: '모든 겹을 한 번에 곧게 자르고 잘린 조각을 떼어냅니다. 나중에 펼치면 자른 무늬가 드러납니다.',
    },
    shape: {
      labelEn: 'Cut a Shape', labelKo: '모양대로 오리기',
      descEn: 'Cut along the drawn line through every layer and take the scrap away. Unfold later to reveal the cut pattern.',
      descKo: '그은 선을 따라 모든 겹을 한 번에 오리고 잘린 조각을 떼어냅니다. 나중에 펼치면 오린 무늬가 드러납니다.',
    },
    ring: {
      labelEn: 'Cut a Hole', labelKo: '구멍 오리기',
      descEn: 'Cut all around the hole through every layer and take the scrap away. Unfold later to reveal the cut pattern.',
      descKo: '모든 겹에 한 번에 구멍을 오리고 잘린 조각을 떼어냅니다. 나중에 펼치면 오린 무늬가 드러납니다.',
    },
  };

  function commitCut(w, h) {
    readCut(w, h, true);
    const { cut } = state;
    clearInteractiveDraft();
    updateFreeBanner();
    if (!dragMoved || !cut?.lines.length) return;
    if (!cut.gone) {
      showToast(t('toastCutNothing'), 2600);
      return;
    }
    paperAudio.snip();
    triggerHaptic([5, 20, 5]);
    const names = CUTS[cut.isStraight ? 'straight' : cut.isRing ? 'ring' : 'shape'];
    addFreeStep({ type: 'cut', lines: cut.lines, ...(cut.isOther ? { isOther: true } : {}), label: names.labelEn, ...names, technique: 'Cut', techniqueEn: 'Cut', techniqueKo: '자르기' });
  }

  /** The last cut, and the same one with the other part kept: [{ step, faces, area }], the larger part first. Null after anything else. */
  const cutBothWays = new WeakMap();
  function partsOfLastCut() {
    const index = state.freeSteps.length - 1, last = state.freeSteps[index], base = last?.type === 'cut' && sheetBefore(index);
    if (!base) return null;
    if (!cutBothWays.has(last)) {
      const { was, ...step } = last, other = step.lines ? { ...step, isOther: !step.isOther } : { ...step, side: -step.side };
      const parts = [step, other].map((own) => {
        const { faces } = compilePlanarStep(base, own).endState;
        return { step: own, faces, area: faces.reduce((sum, f) => sum + polyArea3D(f.pts), 0) };
      });
      const isFirst = step.lines ? !step.isOther : step.side > 0; // (halves of one size keep their places, too)
      cutBothWays.set(last, parts.every(q => q.faces.length) ? parts.sort((a, b) => (Math.abs(b.area - a.area) > 1e-3 ? b.area - a.area : (a.step === step) === isFirst ? -1 : 1)) : null);
    }
    return cutBothWays.get(last);
  }

  function keepOtherPart(k) {
    const part = partsOfLastCut()?.[k];
    if (!part) return;
    paperAudio.snip();
    changeLastStep(state.freeSteps.length - 1, (step) => {
      if (step.lines) { if (part.step.isOther) step.isOther = true; else delete step.isOther; } else step.side = part.step.side;
    });
  }

  function isRaisedInteriorFlapSnap(snap) {
    if (!snap || (snap.kind !== 'vertex' && snap.kind !== 'midpoint')) return false;
    const faces = state.compiledPlanar?.finalState?.faces;
    if (!faces || faces.length <= 1) return false;
    let gMin = Infinity, gMax = -Infinity;
    for (const f of faces) {
      if (f.layer < gMin) gMin = f.layer;
      if (f.layer > gMax) gMax = f.layer;
    }
    if (gMax - gMin < 0.5) return false;
    return isViewingBackSide()
      ? (snap.maxLayer < gMax - 0.05)
      : (snap.minLayer > gMin + 0.05);
  }

  function pointDistToPaper(pt) {
    if (!pt || !state.compiledPlanar) return Infinity;
    const pz = pt.z || 0;
    if (Math.abs(pz) < 1e-3 && isPointOnPaper(pt)) return 0;
    let best = Infinity;
    for (const f of state.compiledPlanar.finalState.faces) {
      const pts = f.pts;
      const fn = polyNormal(pts);
      const planeD = Math.abs(dot(sub(pt, pts[0]), fn));
      const proj = sub(pt, v3(fn.x * dot(sub(pt, pts[0]), fn), fn.y * dot(sub(pt, pts[0]), fn), fn.z * dot(sub(pt, pts[0]), fn)));
      let inside = true;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if (dot(cross(sub(b, a), sub(proj, a)), fn) < -1e-4) { inside = false; break; }
      }
      if (inside && planeD < best) { best = planeD; continue; }
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const vx = b.x - a.x, vy = b.y - a.y, vz = (b.z || 0) - (a.z || 0);
        const lenSq = vx * vx + vy * vy + vz * vz;
        const tSeg = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((pt.x - a.x) * vx + (pt.y - a.y) * vy + (pz - (a.z || 0)) * vz) / lenSq)) : 0;
        const d = Math.hypot(pt.x - (a.x + vx * tSeg), pt.y - (a.y + vy * tSeg), pz - ((a.z || 0) + vz * tSeg));
        if (d < best) best = d;
      }
    }
    return best;
  }

  function getCurrentLineSides(p1 = state.pickP1, p2 = state.pickP2, surfNormal = state.pickSurfaceNormal) {
    if (!p1 || !p2 || !state.compiledPlanar) return null;
    const viewSideZ = isViewingBackSide() ? -1 : 1;
    const worldDir = resolveWorldFoldDir(state.freeFoldDir);
    const nrm = computeLinePlaneNormal(p1, p2, surfNormal);
    return analyzeLineFoldSides(state.compiledPlanar.finalState.faces, p1, p2, viewSideZ, worldDir, nrm);
  }

  function computeLineSideHints() {
    if (!isLineMode() || !state.pickP1 || !state.pickP2 || state.angleScrubActive || !state.compiledPlanar) return null;
    const sides = getCurrentLineSides();
    if (!sides) return null;
    const faces = state.compiledPlanar.finalState.faces;
    const layerThick = computeLayerThick(faces);
    const effTool = state.previewSkillOverride || state.freeTool;
    const activeSkillLbl = t('lineWayNames')[effTool] || '';
    const out = [];
    for (const s of [sides.pos, sides.neg]) {
      if (!s || s.area <= 0.008 || !s.center) continue;
      let label;
      let buttons;
      if (effTool === 'pleat') {
        label = t('lineTapPleat');
        buttons = [{ id: 'primary', label, forceAll: true, primary: true }];
      } else if (activeSkillLbl) {
        label = t('lineTapSkill', activeSkillLbl, state.freeAngle);
        buttons = [{ id: 'primary', label, forceAll: true, primary: true }];
      } else if (s.layerCount >= 2 && s.canSingle) {
        // Unified rule matching corner drag: 1-tap = 1 Sheet (primary), Hold/Double-tap or All pill = All Layers!
        const oneLbl = state.freeAngle !== 180
          ? `${t('pillFoldOnePrimary')} ${state.freeAngle}°`
          : t('pillFoldOnePrimary');
        const allLbl = t('pillFoldAllShort', s.layerCount);
        label = oneLbl;
        buttons = [
          { id: 'one', label: oneLbl, forceAll: false, primary: true },
          { id: 'all', label: allLbl, forceAll: true, primary: false },
        ];
      } else {
        label = s.layerCount >= 2
          ? t('lineTapJoined', s.layerCount)
          : (state.freeAngle !== 180 ? `${t('pillFoldSingle')} ${state.freeAngle}°` : t('pillFoldSingle'));
        buttons = [{ id: 'all', label, forceAll: true, primary: true }];
      }
      out.push({
        side: s.side,
        worldPt: v3(s.center.x, s.center.y, (s.center.z || 0) + (s.topLayer || 0) * layerThick),
        label,
        buttons,
        layerCount: s.layerCount,
        canSingle: s.canSingle,
      });
    }
    return out;
  }

  function buildLineFoldStep(p1, p2, side, sx, sy, w, h, tapWorldPt = null, {
    forceAllLayers = false,
    angleOverride = null,
    toolOverride = null,
    foldDirOverride = null,
    surfNormal = state.pickSurfaceNormal,
    customQ1 = null,
    customQ2 = null,
  } = {}) {
    if (!p1 || !p2 || !state.compiledPlanar) return null;
    const sides = getCurrentLineSides(p1, p2, surfNormal);
    const sideInfo = side > 0 ? sides?.pos : sides?.neg;
    if (!sideInfo || sideInfo.area <= 2e-4) return null;

    const uiDir = foldDirOverride || state.freeFoldDir;
    const activeTool = toolOverride === 'fold'
      ? uiDir
      : (toolOverride || state.freeTool);
    const isPlain = activeTool === 'valley' || activeTool === 'mountain';
    const uiTool = isPlain ? uiDir : activeTool;
    const worldDir = resolveWorldFoldDir(uiDir);
    const worldTool = isPlain ? worldDir : activeTool;
    const isBack = uiDir === 'mountain';
    const angleDeg = Number.isFinite(angleOverride) ? angleOverride : state.freeAngle;
    const isWholeStackSkill = uiTool === 'insideReverse' || uiTool === 'outsideReverse' || uiTool === 'sink' || uiTool === 'squash' || uiTool === 'swivel';
    const isSingleFlapSkill = uiTool === 'rabbitEar' || uiTool === 'petal' || uiTool === 'tuck';
    const needsMultiWarning = uiTool === 'insideReverse' || uiTool === 'outsideReverse' || uiTool === 'sink' || uiTool === 'squash';

    const useSingleSheet = !isWholeStackSkill && !forceAllLayers && (isSingleFlapSkill || sideInfo.layerCount >= 2);
    let worldScope = 'all';
    let targetLayer = null;
    let seedPoint = null;
    if (useSingleSheet && sideInfo.layerCount >= 2) {
      const uiSingleScope = toolLayerScope() === 'bottom' ? 'bottom' : 'top';
      worldScope = resolveWorldLayerScope(uiSingleScope);
      if (uiSingleScope === 'top') {
        targetLayer = pickFrontMostLayerAt(sx, sy, null, w, h);
      }
      if (tapWorldPt && pointDistToPaper(tapWorldPt) < 0.08) {
        seedPoint = [tapWorldPt.x, tapWorldPt.y, tapWorldPt.z || 0];
      }
    } else if (tapWorldPt && (
      ['insideReverse', 'outsideReverse', 'sink', 'squash', 'petal'].includes(uiTool) ||
      (pointDistToPaper(tapWorldPt) < 0.08 && Math.abs(tapWorldPt.z || 0) > 1e-3)
    )) {
      seedPoint = [tapWorldPt.x, tapWorldPt.y, tapWorldPt.z || 0];
    }

    const has2LinePleat = uiTool === 'pleat' && customQ1 && customQ2;
    const { en: toolNamesEn, ko: toolNamesKo } = toolNames(isBack, has2LinePleat);
    const layerTagEn = (!isWholeStackSkill && !isSingleFlapSkill && sideInfo.layerCount >= 2)
      ? (useSingleSheet && sideInfo.canSingle ? ` · ${UI_STRINGS.en.stepOneSheetSuffix}` : forceAllLayers ? ` · ${UI_STRINGS.en.stepAllLayersSuffix(sideInfo.layerCount)}` : '')
      : '';
    const layerTagKo = (!isWholeStackSkill && !isSingleFlapSkill && sideInfo.layerCount >= 2)
      ? (useSingleSheet && sideInfo.canSingle ? ` · ${UI_STRINGS.ko.stepOneSheetSuffix}` : forceAllLayers ? ` · ${UI_STRINGS.ko.stepAllLayersSuffix(sideInfo.layerCount)}` : '')
      : '';

    const nrm = sides.planeNormal || computeLinePlaneNormal(p1, p2, surfNormal);
    const needs3DPlane = Math.abs(nrm.z) > 1e-3 || Math.abs(p1.z || 0) > 1e-3 || Math.abs(p2.z || 0) > 1e-3;
    const isPreTool = uiTool === 'precrease';
    const effAngleDeg = isPreTool ? 180 : angleDeg;
    const angSuffix = effAngleDeg === 180 ? '' : ` (${effAngleDeg}°)`;
    const paperBounds = computePaperBounds(state.compiledPlanar.finalState.faces);
    const built = buildFoldStepWithMirror({
      toolType: worldTool,
      foldDir: worldDir,
      p1: needs3DPlane ? [p1.x, p1.y, p1.z || 0] : [p1.x, p1.y],
      p2: needs3DPlane ? [p2.x, p2.y, p2.z || 0] : [p2.x, p2.y],
      side,
      angleDeg: effAngleDeg,
      layerScope: worldScope,
      targetLayer,
      seedPoint,
      offset: state.freePleatOffset * ((state.freePaper?.width || 2) * 0.5),
      labelEn: `${toolNamesEn[uiTool]}${layerTagEn}${angSuffix}`,
      labelKo: `${toolNamesKo[uiTool]}${layerTagKo}${angSuffix}`,
      techniqueEn: toolNamesEn[uiTool],
      techniqueKo: toolNamesKo[uiTool],
    }, paperBounds);

    if (needs3DPlane && built.step.type !== 'multiFold') {
      built.step.planeNormal = [nrm.x, nrm.y, nrm.z];
    }
    if (has2LinePleat) {
      built.step.q1 = [customQ1.x, customQ1.y, customQ1.z || 0];
      built.step.q2 = [customQ2.x, customQ2.y, customQ2.z || 0];
    }
    return { step: built.step, sideInfo, useSingleSheet, isWholeStackSkill, needsMultiWarning };
  }

  function executeLineSideFold(p1, p2, side, sx, sy, w, h, tapWorldPt = null, {
    forceAllLayers = false,
    startOffsetT = 0,
    angleOverride = null,
    toolOverride = null,
    foldDirOverride = null,
    alreadyFolded = false,
    surfNormal = state.pickSurfaceNormal,
    customQ1 = null,
    customQ2 = null,
  } = {}) {
    const built = buildLineFoldStep(p1, p2, side, sx, sy, w, h, tapWorldPt, {
      forceAllLayers,
      angleOverride,
      toolOverride,
      foldDirOverride,
      surfNormal,
      customQ1,
      customQ2,
    });
    if (!built) return { committed: false, sideInfo: null, useSingleSheet: false };
    const committed = addFreeStep(built.step, startOffsetT, alreadyFolded);
    if (committed) {
      paperAudio.crease(forceAllLayers ? 0.85 : 0.65);
      triggerHaptic(forceAllLayers ? [10, 28, 12] : 10);
      if (built.needsMultiWarning && built.sideInfo.layerCount < 2) {
        showToast(t('toastSingleLayerRev'), 2400);
      }
    }
    return { committed, sideInfo: built.sideInfo, useSingleSheet: built.useSingleSheet };
  }

  function foldAlong3DCrease(hit, flipDir = false, sx = 0, sy = 0, w = 1, h = 1) {
    if (!hit || !hit.seg3d || !state.compiledPlanar) return false;
    const rawFaces = state.compiledPlanar.finalState?.faces || [];
    const hasTilted3D = rawFaces.some(f => f.pts.some(p => Math.abs(p.z || 0) > 1e-3));
    let p1 = v3(hit.seg3d.p1.x, hit.seg3d.p1.y, 0);
    let p2 = v3(hit.seg3d.p2.x, hit.seg3d.p2.y, 0);
    let surfNormal = v3(0, 0, 1);
    if (hasTilted3D) {
      const mid = v3(
        (hit.seg3d.p1.x + hit.seg3d.p2.x) * 0.5,
        (hit.seg3d.p1.y + hit.seg3d.p2.y) * 0.5,
        ((hit.seg3d.p1.z || 0) + (hit.seg3d.p2.z || 0)) * 0.5
      );
      let bestFace = null, bestD = Infinity;
      for (const f of rawFaces) {
        const c = polyCentroid(f.pts);
        const d = Math.hypot(c.x - mid.x, c.y - mid.y, (c.z || 0) - mid.z);
        if (d < bestD) { bestD = d; bestFace = f; }
      }
      if (bestFace && bestFace.pts.length >= 3) {
        const fn = polyNormal(bestFace.pts);
        const f0 = bestFace.pts[0];
        const projToFace = (pt) => {
          const off = dot(sub(pt, f0), fn);
          return v3(pt.x - fn.x * off, pt.y - fn.y * off, (pt.z || 0) - fn.z * off);
        };
        p1 = projToFace(hit.seg3d.p1);
        p2 = projToFace(hit.seg3d.p2);
        surfNormal = fn;
      }
    }
    const sides = getCurrentLineSides(p1, p2, surfNormal);
    if (!sides) return false;
    const posArea = sides.pos?.area || 0;
    const negArea = sides.neg?.area || 0;
    if (posArea <= 2e-4 && negArea <= 2e-4) return false;
    let side = 1;
    if (posArea > 2e-4 && negArea > 2e-4) {
      side = posArea <= negArea ? 1 : -1;
    } else {
      side = posArea > 2e-4 ? 1 : -1;
    }
    const viewingBack = isViewingBackSide();
    let baseUiDir = (hit.crease?.type === 'mountain')
      ? (viewingBack ? 'valley' : 'mountain')
      : (viewingBack ? 'mountain' : 'valley');
    if (flipDir) baseUiDir = baseUiDir === 'mountain' ? 'valley' : 'mountain';
    const sideInfo = side > 0 ? sides.pos : sides.neg;
    const tapPt = sideInfo?.center ? v3(sideInfo.center.x, sideInfo.center.y, sideInfo.center.z || 0) : null;
    const forceAll = toolLayerScope() === 'all' ? !(sideInfo && sideInfo.layerCount >= 2 && sideInfo.canSingle) : false;
    const res = executeLineSideFold(p1, p2, side, sx, sy, w, h, tapPt, {
      forceAllLayers: forceAll,
      toolOverride: baseUiDir,
      foldDirOverride: baseUiDir,
      surfNormal,
    });
    if (res.committed) {
      showToast(t('toastCreaseRefolded'), 1900);
      return true;
    }
    return false;
  }

  /** Is the left half of these corners the mirror image of the right one? */
  function isMirrored(corners) {
    const xs = corners.map(p => p.x), [a, b] = [Math.min(...xs), Math.max(...xs)];
    return corners.every(p => corners.some(q => Math.hypot(a + b - p.x - q.x, p.y - q.y, (p.z || 0) - (q.z || 0)) < (b - a) * 0.03));
  }

  const FOUR_POCKETS = {
    type: 'shape3d', mode: 'pockets',
    label: 'Open the Four Pockets', labelEn: 'Open the Four Pockets', labelKo: '네 주머니 벌리기',
    techniqueEn: 'Open Pockets', techniqueKo: '주머니 벌리기',
    descEn: 'Put thumbs and forefingers into the four pockets and bring the four corners together.',
    descKo: '네 주머니에 엄지와 집게손가락을 하나씩 넣고 네 귀퉁이를 모읍니다.',
  };
  /** Paper folded to and fro, pulled open: the ways it lies or stands there then. */
  const PLEATS = {
    ridges: {
      label: 'Pull the Pleats Open', labelEn: 'Pull the Pleats Open', labelKo: '주름 펼치기',
      descEn: 'Take hold of the first and the last strip and pull them apart: all the pleats open together.',
      descKo: '맨 앞과 맨 뒤를 잡고 양쪽으로 당기면 주름이 한꺼번에 벌어집니다.',
    },
    screen: {
      label: 'Folding Screen', labelEn: 'Folding Screen', labelKo: '병풍 세우기',
      descEn: 'Stand the pleated paper on its edge and open it a little: it stands by itself.',
      descKo: '주름을 조금 벌려 모서리로 세우면 병풍처럼 혼자 섭니다.',
    },
    fan: {
      label: 'Spread the Fan', labelEn: 'Spread the Fan', labelKo: '부채 펼치기',
      descEn: 'Hold the pleats together at one end and spread the other.',
      descKo: '한쪽 끝을 모아 쥐고 다른 쪽을 활짝 벌립니다.',
    },
  };
  for (const [as, names] of Object.entries(PLEATS)) PLEATS[as] = { type: 'shape3d', mode: 'pleats', as, techniqueEn: 'Open Pleats', techniqueKo: '주름 펼치기', ...names };

  const PLEAT_ON = {
    label: 'Pleat to the End', labelEn: 'Pleat to the End', labelKo: '끝까지 번갈아 접기', techniqueEn: 'Accordion Fold', techniqueKo: '병풍 접기',
    descEn: 'Always as wide as the last strip, to the back and to the front by turns, until no paper is left.',
    descKo: '늘 같은 너비로 앞뒤로 번갈아, 종이가 끝날 때까지 접습니다.',
  };

  const OPEN_HAT = {
    type: 'pocketOpen',
    label: 'Open Pocket', labelEn: 'Open Pocket', labelKo: '주머니 벌려 누르기',
    techniqueEn: 'Pocket Open', techniqueKo: '주머니 벌려 누르기',
    descEn: 'Put your thumbs into the opening, spread front and back until the two ends meet, and press it flat into a diamond.',
    descKo: '열린 곳에 엄지를 넣어 앞뒤로 벌리고, 양 끝이 만나면 마름모로 납작하게 누릅니다.',
  };

  const OPEN_BOAT = {
    type: 'shape3d', mode: 'boatHull',
    label: 'Pull Boat Hull', labelEn: 'Pull Boat Hull', labelKo: '3D 배 펼치기',
    techniqueEn: '3D Pull-Out', techniqueKo: '3D 배 펼치기',
    descEn: 'Take the two loose tips at the top and draw them apart, slowly, until the boat stands open.',
    descKo: '위쪽에 겹친 두 끝을 잡고 양옆으로 천천히 벌리면 배가 됩니다.',
  };

  const BLOW_UP = {
    type: 'shape3d', mode: 'inflate', bag: true,
    label: '3D Inflate', labelEn: '3D Inflate', labelKo: '입체 부풀리기',
    techniqueEn: '3D Inflate', techniqueKo: '입체 부풀리기',
    descEn: 'Blow into the opening, or spread it with your fingers, until the model is round.',
    descKo: '열린 곳으로 바람을 불어 넣거나 손가락으로 벌려 둥글게 부풀립니다.',
  };

  /** What the finished model could be pulled or blown up into: { worldPt, step, labelKey } or null. Every `yield` is a place to stop at. */
  function* findPull3D(fs, lastStep) {
    const faces = fs.faces || [];
    if (faces.length < 4) return null;
    let minL = Infinity, maxL = -Infinity;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const f of faces) {
      if (f.layer < minL) minL = f.layer;
      if (f.layer > maxL) maxL = f.layer;
      for (const p of f.pts) {
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
        const z = p.z || 0;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
    }
    const spanL = maxL - minL;
    if (spanL < 2.5 || maxZ - minZ >= 0.14) return null;
    let topSpanX = 0, botSpanX = 0;
    const yHi = maxY - (maxY - minY) * 0.15;
    const yLo = minY + (maxY - minY) * 0.15;
    let tMin = Infinity, tMax = -Infinity, bMin = Infinity, bMax = -Infinity;
    for (const f of faces) {
      for (const p of f.pts) {
        if (p.y >= yHi) { if (p.x < tMin) tMin = p.x; if (p.x > tMax) tMax = p.x; }
        if (p.y <= yLo) { if (p.x < bMin) bMin = p.x; if (p.x > bMax) bMax = p.x; }
      }
    }
    if (Number.isFinite(tMin)) topSpanX = tMax - tMin;
    if (Number.isFinite(bMin)) botSpanX = bMax - bMin;
    // A pocket opens into a diamond only when its two halves mirror each other
    const isEven = isMirrored(faces.flatMap(f => f.pts.map(p => ({ x: p.x, y: p.y }))));
    const isHatTriangle = isEven && lastStep.type !== 'pocketOpen' && topSpanX < (maxX - minX) * 0.18 && botSpanX > (maxX - minX) * 0.65;
    // What is blown up need not be quite as even. With seven sheets (as in a cup) the work may be finished, with twice that it is, whichever way it lies
    const { upright, best } = spanL > 5.5 ? evenness(faces) : {};

    const pulls = [
      ['pull3dPockets', { ...FOUR_POCKETS }],
      ['pull3dPleats', { ...PLEATS.ridges }],
      lastStep.type === 'pocketOpen' && spanL >= 5.5 && ['pull3dBoat', { ...OPEN_BOAT }],
      isHatTriangle && ['pull3dPocket', { ...OPEN_HAT }],
      (spanL > 14 ? best : upright) > 0.93 && ['pull3dBlow', { ...BLOW_UP }],
    ];
    // Offer only what real paper could end up in, and what comes out as even as it was
    const opensWell = ({ blocked, endState, pleats }, key) => {
      if (blocked || key === 'pull3dBoat' || key === 'pull3dPockets') return !blocked;
      if (pleats) return pleats.isEven;
      const pts = endState.faces.flatMap(f => f.pts), outline = convexOutline(pts, 1e-3);
      return key === 'pull3dPocket' ? outline.length === 4 && isMirrored(outline) : isMirrored(pts);
    };
    for (const pull of pulls) {
      if (!pull) continue;
      yield;
      const [labelKey, step] = pull;
      if (!(labelKey === 'pull3dBlow' ? yield* blowsUp(fs) : opensWell(compilePlanarStep(fs, step), labelKey))) continue;
      return { worldPt: v3(maxX + Math.max(0.22, (maxX - minX) * 0.20), (minY + maxY) * 0.5, 0.02), step, labelKey };
    }
    return null;
  }

  /** Does one more piece of that. Returns whether there is more to do. */
  function lookForPull3D() {
    const { work } = pull3DCache, { done, value } = work ? work.next() : { done: true };
    if (work && done) {
      Object.assign(pull3DCache, { work: null, spec: value });
      if (value) state.dirty = true;
    }
    return !done;
  }

  let pull3DCache = { of: null, spec: null, work: null };
  function computePull3DHandle() {
    if (
      state.mode !== 'free' ||
      state.freeInteractMode === 'cut' ||
      state.pickP1 ||
      state.dragFoldActive ||
      state.cut ||
      state.angleScrubActive ||
      state.playing ||
      state.sheetFan?.overPull || // its place is taken while a sheet is being chosen
      state.playPos < state.freeSteps.length - 0.01 ||
      !state.compiledPlanar?.finalState
    ) {
      return null;
    }
    if (state.pull3DActive && state.pull3DStep) {
      const b = computePaperBounds(state.compiledPlanar.finalState.faces);
      return {
        worldPt: v3(b.center.x + b.radius * 0.78, b.center.y, 0.02),
        label: t(state.pull3DStep.bag ? 'pull3dBlowBadge' : 'pull3dLiveBadge', Math.round(state.pull3DProgress * 100)),
        step: state.pull3DStep,
        active: true,
        hovered: true,
        at: state.pull3DAt,
      };
    }
    const lastStep = state.freeSteps[state.freeSteps.length - 1];
    if (!lastStep || lastStep.type === 'shape3d' || lastStep.type === 'physicsDeform') {
      return null;
    }
    if (pull3DCache.of !== state.compiledPlanar) {
      pull3DCache = { of: state.compiledPlanar, spec: null, work: findPull3D(state.compiledPlanar.finalState, lastStep) };
      ahead.since = performance.now(); // (to be found while the paper rests)
    }
    if (!pull3DCache.spec) return null;
    return {
      worldPt: pull3DCache.spec.worldPt,
      step: pull3DCache.spec.step,
      label: t(pull3DCache.spec.labelKey),
      short: t('pull3dShort')[pull3DCache.spec.labelKey],
      hovered: !!state.pull3DHovered,
      active: false,
      room: stageShift.room,
      gap: withFinger() ? 22 : 14, // so far from the paper, lest it is hit instead of the edge
    };
  }

  function computeFreePreviewFaces() {
    if (!state.pickP1 || !state.pickP2 || state.hoverSide === 0 || state.angleScrubActive || !state.compiledPlanar) return [];
    const nrm = computeLinePlaneNormal(state.pickP1, state.pickP2, state.pickSurfaceNormal);
    const out = [];
    const sideN = state.hoverSide > 0 ? nrm : v3(-nrm.x, -nrm.y, -nrm.z);
    for (const f of state.compiledPlanar.finalState.faces) {
      if (!f.pts.some(p => dot(sub(p, state.pickP1), sideN) > 0.02)) continue;
      const parts = splitPolygonByPlane(f.pts, f.uvs, state.pickP1, sideN);
      if (parts.pos) out.push({ pts: parts.pos.pts });
    }
    return out;
  }

  function computeGhostFoldFaces() {
    if (!isLineMode() || !state.pickP1 || !state.pickP2 || state.angleScrubActive || !state.compiledPlanar) {
      return null;
    }
    let effSide = state.hoverSide;
    if (effSide === 0 && state.previewSkillOverride) {
      const sides = getCurrentLineSides();
      if (sides) {
        const pa = sides.pos?.area || 0;
        const na = sides.neg?.area || 0;
        if (pa > 2e-4 && na > 2e-4) effSide = pa <= na ? 1 : -1;
        else if (pa > 2e-4) effSide = 1;
        else if (na > 2e-4) effSide = -1;
      }
    }
    if (effSide === 0) return null;
    const effTool = state.previewSkillOverride || state.freeTool;
    const p1 = state.pickP1, p2 = state.pickP2;
    // Fold in the preview exactly what a tap (or the pill) at this very spot would fold
    const at = lineHoverAt, tap = !at || at.pill ? null : state.hoverWorld;
    const forceAllLayers = at?.pill ? !!at.pill.forceAllLayers : false;
    let sx = at?.x || 0, sy = at?.y || 0, w = at?.w || 1, h = at?.h || 1, spot = tap;
    if (state.hoverSide === 0) {
      // Only the tool button is hovered: assume a tap in the middle of the smaller side
      const sides = getCurrentLineSides();
      spot = (effSide > 0 ? sides?.pos : sides?.neg)?.center || null;
      if (spot && lastCam) {
        const rect = canvas.getBoundingClientRect();
        w = rect.width; h = rect.height;
        const sp = projectPoint(worldToCamera(spot, lastCam), w, h);
        sx = sp.x; sy = sp.y;
      }
    }
    const key = [
      p1.x.toFixed(3), p1.y.toFixed(3), (p1.z || 0).toFixed(3),
      p2.x.toFixed(3), p2.y.toFixed(3), (p2.z || 0).toFixed(3),
      effSide, state.freeFoldDir, effTool, state.freeAngle, state.freePleatOffset,
      state.freeSteps.length, isViewingBackSide() ? 'b' : 'f',
      state.freeMirror ? 'm' : '',
      forceAllLayers ? 'all' : toolLayerScope(),
      spot ? `${spot.x.toFixed(1)},${spot.y.toFixed(1)},${pickFrontMostLayerAt(sx, sy, null, w, h)}` : '',
    ].join('|');
    if (ghostFoldCache.key === key) return ghostFoldCache.faces;
    try {
      const built = buildLineFoldStep(p1, p2, effSide, sx, sy, w, h, spot, {
        forceAllLayers,
        toolOverride: effTool,
        surfNormal: state.pickSurfaceNormal,
      });
      if (!built) {
        ghostFoldCache = { key, faces: null };
        return null;
      }
      const compiled = compilePlanarStep(state.compiledPlanar.finalState, built.step);
      if (!compiled || compiled.blocked || !compiled.evaluate) {
        ghostFoldCache = { key, faces: null };
        return null;
      }
      const evalState = compiled.evaluate(1, { progress: 1 });
      const faces = (evalState?.faces || []).filter(f => f.moving && f.pts && f.pts.length >= 3).map(f => ({ pts: f.pts }));
      ghostFoldCache = { key, faces: faces.length > 0 ? faces : null };
      return ghostFoldCache.faces;
    } catch {
      ghostFoldCache = { key, faces: null };
      return null;
    }
  }

  function computeHoverCorner(snap, sx = NaN, sy = NaN) {
    if (!snap || snap.kind !== 'vertex' || !state.compiledPlanar?.finalState?.faces?.length) return null;
    let tx = null, ty = null;
    if (Number.isFinite(sx) && Number.isFinite(sy)) {
      const f = pickFrontMostFaceAt(sx, sy);
      if (f && f.pts && f.pts.some(p => Math.hypot(p.x - snap.x, p.y - snap.y, (p.z || 0) - (snap.z || 0)) < 0.08)) {
        const c = polyCentroid(f.pts);
        if (Math.hypot(c.x - snap.x, c.y - snap.y) > 0.02) {
          tx = c.x; ty = c.y;
        }
      }
    }
    if (tx === null) {
      const bounds = computePaperBounds(state.compiledPlanar.finalState.faces);
      tx = bounds.center.x; ty = bounds.center.y;
    }
    const dx = tx - snap.x;
    const dy = ty - snap.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      pt: v3(snap.x, snap.y, snap.z || 0),
      inwardDir: v3(dx / len, dy / len, 0),
    };
  }

  // ---- Multi-Touch Pointer & Gesture System ----
  const activePointers = new Map(); // pointerId -> { x, y }
  let gestureMode = 'none'; // 'none' | 'orbit' | 'drag-fold' | 'pinch' | 'line-draw' | 'line-ready-tap' | 'line-double-tap' | 'line-angle-scrub' | 'action-pill'
  let dragMoved = false;
  let dragStartX = 0, dragStartY = 0, pressedAt = 0;
  let dragLastX = 0, dragLastY = 0;
  let dragStartButton = 0;
  let pinchStartDist = 0;
  let lastTapTime = 0, lastTapX = 0, lastTapY = 0;
  /** Was the place tapped a moment ago, too? */
  function isSecondTap(x, y) {
    const second = handAt - lastTapTime < 320 && Math.hypot(x - lastTapX, y - lastTapY) < 36;
    lastTapTime = second ? 0 : handAt;
    lastTapX = x;
    lastTapY = y;
    return second;
  }

  let lineDrawHadP1 = false;
  let lineReadyHold = null;
  let lastLineTapFold = null; // tracks a recent 1-sheet tap fold so a 2nd tap upgrades to All Layers
  let angleScrubStartY = 0;
  let angleScrubStartDeg = 90;
  let hadDraftBeforeGesture = false;
  let twoFingerTap = null;
  let practiceHeld = null; // following along: { pull, line, isTold } under the finger, until it carries paper

  function maybeArmTouchUnfoldHold(e, x, y) {
    if (
      state.mode !== 'free' ||
      (e.pointerType !== 'touch' && e.pointerType !== 'pen') ||
      !isLineMode() ||
      hadDraftBeforeGesture ||
      (state.compiledPlanar?.activeFoldCount || 0) <= 0 ||
      !pickFrontMostFaceAt(x, y)
    ) {
      state.unfoldHold = null;
      return;
    }
    state.unfoldHold = {
      pointerId: e.pointerId,
      startTime: performance.now(),
      sx: x,
      sy: y,
      curX: x,
      curY: y,
      progress: 0,
    };
  }

  function enterLineAngleScrub(x, y, w, h) {
    clearAngleHoldTimer();
    if (gestureMode !== 'line-ready-tap' || dragMoved || !state.pickP1 || !state.pickP2 || !state.compiledPlanar) return;
    const surf = raycastPaperSurface(x, y, w, h, state.pickSurfaceNormal, state.pickP1);
    if (!surf || !surf.pt) return;
    const nrm = computeLinePlaneNormal(state.pickP1, state.pickP2, state.pickSurfaceNormal);
    const d = dot(sub(surf.pt, state.pickP1), nrm);
    if (Math.abs(d) < 0.025) return;
    const side = d > 0 ? 1 : -1;
    const built180 = buildLineFoldStep(state.pickP1, state.pickP2, side, x, y, w, h, surf.pt, {
      forceAllLayers: false,
      angleOverride: 180,
    });
    if (!built180) return;
    const compiled = compilePlanarStep(state.compiledPlanar.finalState, built180.step);
    if (compiled.blocked) return;

    gestureMode = 'line-angle-scrub';
    state.angleScrubActive = true;
    state.angleScrubSide = side;
    state.angleScrubDeg = state.freeAngle < 180 ? state.freeAngle : 90;
    angleScrubStartDeg = state.angleScrubDeg;
    angleScrubStartY = y;
    state.angleScrubCompiled = compiled;
    state.angleScrubPointer = { x, y };
    state.angleScrubHoldInfo = {
      p1: v3(state.pickP1.x, state.pickP1.y, state.pickP1.z || 0),
      p2: v3(state.pickP2.x, state.pickP2.y, state.pickP2.z || 0),
      surfNormal: state.pickSurfaceNormal,
      side,
      sx: x,
      sy: y,
      w,
      h,
      tapWorldPt: surf.pt,
    };
    paperAudio.pickup();
    triggerHaptic(14);
    updateFreeBanner();
  }

  function updateLineAngleScrub(x, y) {
    if (!state.angleScrubActive) return;
    state.angleScrubPointer = { x, y };
    const dy = angleScrubStartY - y;
    let deg = Math.round(Math.max(15, Math.min(180, angleScrubStartDeg + dy * 0.75)));
    for (const snapDeg of [30, 45, 60, 90, 120, 135, 150, 180]) {
      if (Math.abs(deg - snapDeg) <= 3) {
        deg = snapDeg;
        break;
      }
    }
    if (deg !== state.angleScrubDeg) {
      if ([30, 45, 60, 90, 120, 135, 150, 180].includes(deg)) {
        paperAudio.snapTick();
        triggerHaptic(5);
      }
      state.angleScrubDeg = deg;
      updateFreeBanner();
    }
  }

  function isStackedGrabPoint(pt, snap) {
    if (snap && Number.isFinite(snap.minLayer) && Number.isFinite(snap.maxLayer) && (snap.maxLayer - snap.minLayer) >= 0.5) {
      return true;
    }
    const faces = state.compiledPlanar?.finalState?.faces;
    if (!faces || faces.length < 2 || !pt) return false;
    const layers = new Set();
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      if (!f.pts || f.pts.length < 3) continue;
      let hit = pointInPoly2D(pt.x, pt.y, f.pts);
      if (!hit) {
        for (let k = 0; k < f.pts.length; k++) {
          if (Math.hypot(f.pts[k].x - pt.x, f.pts[k].y - pt.y) < 0.12) { hit = true; break; }
        }
      }
      if (hit) {
        layers.add(Math.round((f.layer || 0) * 20));
        if (layers.size >= 2) return true;
      }
    }
    // (held right on an edge, the spot is neither inside nor outside the sheets that end there)
    return analyzeGrabPoint(faces, pt).filter(q => q.present).length > 1;
  }

  /** Is all the paper at this spot one piece, bent around a ridge? Then no sheet is left behind or to be chosen. */
  function isOnePieceAt(pt) {
    const faces = state.compiledPlanar?.finalState?.faces;
    const view = isViewingBackSide() ? -1 : 1;
    const front = faces && pt && listSheetsAt(faces, pt, view)[0];
    return !!front && analyzeGrabPoint(faces, pt, view).every(q => !q.present || (q.layer > front.layers[0] - 0.05 && q.layer < front.layers[1] + 0.05));
  }

  /** Does the hand hold all the paper lying at its spot: one piece around a ridge, or because all of it came along? */
  function holdsAllThere() {
    if (state.dragOnePiece) return true;
    const faces = state.compiledPlanar?.finalState?.faces;
    const uv = state.dragPickedFaceUV;
    if (!faces || !uv || !state.dragSheets?.length) return false;
    const mine = [[uv.u, uv.v], ...state.dragSheets].map(m => faces[findHeldFace(faces, m)]?.layer);
    return analyzeGrabPoint(faces, state.dragStart, isViewingBackSide() ? -1 : 1).every(q => !q.present || mine.some(l => Math.abs(l - q.layer) < 0.05));
  }

  /** In the middle of the paper: do other sheets end where this one does, so that the hand can have them all? */
  function endsWithOthers({ face, pt, edge }) {
    const { uv, into } = describeGrip(face, pt, edge) || {}, long = into && Math.hypot(into.x, into.y);
    return !!long && !!sheetsEndingAt(state.compiledPlanar.finalState.faces, [uv.u, uv.v], pt, scale(into, -1 / long))?.length;
  }

  function maybeArmStackHold(ev, sx, sy, pt, snap, grab) {
    if (
      state.mode !== 'free' ||
      toolLayerScope() !== 'all' ||
      !ev ||
      (ev.button !== undefined && ev.button !== 0) ||
      !isStackedGrabPoint(pt, snap) ||
      isOnePieceAt(pt) ||
      (isHandMode() && isWithinPile(state.compiledPlanar.finalState.faces, pt) && !(grab?.face && endsWithOthers(grab)))
    ) {
      state.stackHold = null;
      return false;
    }
    state.stackHold = {
      pointerId: ev.pointerId,
      startTime: performance.now(),
      sx,
      sy,
      curX: sx,
      curY: sy,
      progress: 0,
      triggered: false,
    };
    return true;
  }

  function startDirectDragFold(startPt, snap, sx, sy, cw, ch, ev, forceAll = false) {
    const unfoldPair = findUnfoldPairForPoint(startPt);
    const stacked = isStackedGrabPoint(startPt, snap);
    gestureMode = 'drag-fold';
    state.hoverCorner = null;
    state.dragFoldActive = true;
    state.dragScopeMode = forceAll ? 'all' : 'single';
    state.dragPile = false;
    state.dragStackedCorner = stacked;
    state.dragOnePiece = stacked && isOnePieceAt(startPt);
    state.dragLayerToggle = false;
    state.dragShiftFlip = !!ev?.shiftKey;
    state.dragAltFree = !!ev?.altKey;
    const grabLayer = (toolLayerScope() === 'all' && snap && state.compiledPlanar)
      ? suggestGrabLayer(state.compiledPlanar.finalState.faces, startPt, isViewingBackSide() ? -1 : 1)
      : null;
    state.dragPickedLayer = grabLayer ?? pickFrontMostLayerAt(sx, sy, snap, cw, ch);
    // Overlapping sheets default to 1-sheet (top flap) on short/one-click drag; long-click drag sets 'all'!
    state.dragAutoFlap = !forceAll && toolLayerScope() === 'all' && (stacked || grabLayer !== null || isRaisedInteriorFlapSnap(snap));
    state.dragCancelZone = false;
    state.lastSnapId = '';
    state.dragStart = startPt;
    const corner = projectPoint(worldToCamera(startPt, lastCam), cw, ch);
    state.dragTaken = isHandMode() ? { at: startPt, x: sx, y: sy, dx: sx - corner.x, dy: sy - corner.y, scale: paperPixelScale(startPt, cw, ch) } : null;
    state.dragFinger = { x: sx, y: sy };
    state.dragKeepsSpot = null;
    state.dragPressPt = isHandMode() && snap ? screenToPlane(sx, sy, cw, ch, lastCam, startPt, v3(0, 0, 1)) : null;
    state.dragCurrent = startPt;
    state.dragSnapLabel = '';
    state.dragCrease = null;
    state.dragMirrorCrease = null;
    state.dragLiveStep = null;
    state.dragLiveCompiled = null;
    state.dragIsUnfold = false;
    state.dragUnfoldGhost = unfoldPair ? unfoldPair.unfolded : null;
    state.dragUnfoldArc = null;
    state.dragProgress = 0;
    state.dragLift = 0.3;
    state.dragSpeed = 0;
    state.dragSpeedTarget = 0;
    state.dragPace = 0;
    state.dragLastMoveT = performance.now();
    state.dragMovedAt = handAt;
    state.dragPointer = { x: sx, y: sy };
    state.dragSnapped = false;
    state.dragLiveKey = '';
    state.dragAngleSnap = 0;
    state.dragRefAngle = computeEdgeRefAngle(startPt);
    lastDragSx = sx; lastDragSy = sy; lastDragW = cw; lastDragH = ch;
    canvas.style.cursor = 'grabbing';
    paperAudio.pickup();
    paperAudio.startRustle();
    triggerHaptic(6);
    state.dragTouch = ev?.pointerType === 'touch';
    state.unfoldHold = null; // (the pinch already waited for a hold before the paper moved)
    updateFreeBanner();
  }

  /**
   * Follow-along folding: the spot under the finger is carried along the path the paper
   * really takes in this step, so any model (planar or 3D technique) can be folded by hand.
   */
  const HINT_WAY_LEAST = 12; // px the glowing spot has to go on the screen, to be carried there
  function findPracticePull(sx, sy, w, h) {
    const frames = getPracticeFrames();
    const follow = (face, p, uv, least = 26) => {
      const faceIdx = nearestFrameFace(frames[0], face);
      const whole = faceIdx >= 0 ? practiceSpotPath(frames, face, faceIdx, p, uv) : null;
      if (!whole || whole.travel < 0.12) return null;
      const path = outwardPath(whole);
      const scr = projectHandPath(path, lastCam, w, h);
      const far = scr.reduce((m, q) => (Math.hypot(q.x - scr[0].x, q.y - scr[0].y) > Math.hypot(m.x - scr[0].x, m.y - scr[0].y) ? q : m), scr[0]);
      const reach = { x: far.x - scr[0].x, y: far.y - scr[0].y };
      // Its way may set out in quite another direction (a wing tip swinging over)
      const next = scr.find(q => Math.hypot(q.x - scr[0].x, q.y - scr[0].y) > 14) || far;
      const setOut = { x: next.x - scr[0].x, y: next.y - scr[0].y };
      return Math.hypot(reach.x, reach.y) > least ? { path, t: path.samples[0].t, far: reach, setOut } : null;
    };
    // 1. The glowing corner, 2. the spot actually touched, 3. the closest corner that moves in this step
    const grip = withFinger() ? 40 : 30;
    const hint = state.practice.cornerHint;
    const near = [];
    for (const it of lastCam.paperItems) {
      if (it.isSpine || !it.origFace) continue;
      it.origFace.pts.forEach((p, i) => {
        const q = projectPoint(worldToCamera(p, lastCam), w, h);
        const d = Math.hypot(q.x - sx, q.y - sy);
        const isHint = hint && Math.hypot(p.x - hint.fromPt.x, p.y - hint.fromPt.y, (p.z || 0) - (hint.fromPt.z || 0)) < 0.03;
        if (d < grip * 1.75) near.push({ d: isHint && d < grip ? -1 : d, q, p, face: it.origFace, uv: it.origFace.uvs?.[i] });
      });
    }
    near.sort((a, b) => a.d - b.d);
    const fromCorner = (n) => {
      const got = follow(n.face, n.p, n.uv, n.d < 0 ? HINT_WAY_LEAST : undefined);
      return got && { ...got, offX: n.q.x - sx, offY: n.q.y - sy };
    };
    // (sheets meeting there may part to different sides: the hand then goes with the one moving its way)
    const ways = near.filter(n => n.d < 0).map(fromCorner).filter(Boolean);
    if (ways.length) return { ...ways[0], ways };
    const face = pickFrontMostFaceAt(sx, sy);
    if (face) {
      const p = screenToPlane(sx, sy, w, h, lastCam, face.pts[0], polyNormal(face.pts));
      const got = p && follow(face, p, materialUVOnFace(face, p));
      if (got) return { ...got, offX: 0, offY: 0 };
    }
    for (const n of near.slice(0, 8)) {
      const got = fromCorner(n);
      if (got) return got;
    }
    return null;
  }

  /** The way the dashed line runs that the finger sets down beside (often a little before it begins), or null. */
  function guideBeside(x, y, w, h) {
    const near = withFinger() ? 30 : 20;
    for (const { p1, p2, type } of state.practice.guides) {
      if (type === 'action') continue;
      const [a, b] = [p1, p2].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
      const ex = b.x - a.x, ey = b.y - a.y, k = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey || 1)));
      if (Math.hypot(a.x + ex * k - x, a.y + ey * k - y) < near) return { x: ex, y: ey };
    }
    return null;
  }

  /** The hand holds a place that stays where it is: the glowing spot calls it, turned to where it can be taken if need be. */
  function callToHint(w, h, isSaid = true) {
    state.practice.calledAt = performance.now();
    const { path = [] } = state.practice.cornerHint || {}, way = path.map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    const isInReach = !way.length || (way.some(q => Math.hypot(q.x - way[0].x, q.y - way[0].y) > HINT_WAY_LEAST) && !isBehindPaper(path[0], lastCam, w, h));
    const isTurned = !isInReach && turnToStep(true);
    if (isSaid) showToast(t(isTurned ? 'practiceFromHere' : 'practiceNotHere'), 2200);
  }

  /** Index of the sampled face lying where the drawn face lies (the renderer may reorder them). */
  function nearestFrameFace(faces, face) {
    let best = -1, bestD = 0.05;
    faces.forEach((f, i) => {
      if (f.pts.length !== face.pts.length) return;
      const d = f.pts.reduce((m, q, k) => Math.max(m, Math.hypot(q.x - face.pts[k].x, q.y - face.pts[k].y, (q.z || 0) - (face.pts[k].z || 0))), 0)
        + Math.abs((f.layer || 0) - (face.layer || 0)) * 1e-3;
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  /** Was the dashed line run along from here to there? */
  function isLineTraced(from, to, w, h) {
    return matchStrokeToPracticeGuides(from, to, state.practice.guides, lastCam, w, h).matched;
  }

  function movePracticePull(x, y, w, h) {
    const pull = state.practice.pull;
    const on = (path) => closestOnHandPath(projectHandPath(path, lastCam, w, h), x + pull.offX, y + pull.offY, pull.goal ?? pull.t, 1);
    let hit = on(pull.path);
    // Sheets that set out together and part later: the finger decides which one it is carrying
    for (const way of pull.ways || []) {
      const other = way.path === pull.path ? null : on(way.path);
      if (other && other.distPx < hit.distPx - 6) { pull.path = way.path; hit = other; }
    }
    if (Number.isFinite(hit.distPx)) pull.goal = hit.t;
  }

  /** The paper follows the hand smoothly, even where its path swings wide of the finger. */
  function stepPracticePull(dt) {
    const pull = state.practice.pull;
    if (!pull || pull.goal === undefined || Math.abs(pull.goal - pull.t) < 5e-4) return;
    const was = carriedFraction(pull.path, pull.t);
    const next = pull.t + (pull.goal - pull.t) * (1 - Math.exp(-dt * 22));
    paperAudio.rustle(Math.min(1, Math.abs(next - pull.t) * 14));
    pull.t = next;
    if (carriedFraction(pull.path, next) > 0.96 && was <= 0.96) { triggerHaptic(8); paperAudio.snapTick(); }
    state.playPos = state.practice.stepIdx + Math.min(0.999, next);
    syncPlaybackControls();
  }

  /** The hand that follows along has other things to do: the paper falls back to where it lay. */
  function dropPracticePull() {
    practiceHeld = null;
    if (!state.practice.pull) return;
    state.practice.pull = null;
    state.practice.returning = true;
  }

  function releasePracticePull(at, w, h) {
    const pull = state.practice.pull;
    state.practice.pull = null;
    paperAudio.stopRustle();
    canvas.style.cursor = '';
    // Paper that stands upright has come this share of its way; let go beyond that it falls over, before that it falls
    // back. On a short way the hand's own wobble counts for more: less of it has to be covered
    const px = Math.hypot(pull.far.x, pull.far.y), least = Math.SQRT1_2 - 0.35 * Math.max(0, Math.min(1, (90 - px) / 60));
    const share = carriedFraction(pull.path, pull.goal ?? pull.t);
    // (a hand that runs along the dashed line may set out askew, too)
    if (share >= least || isLineTraced({ x: dragStartX, y: dragStartY }, at, w, h)) {
      advancePracticeStep(false);
    } else {
      // Not carried far enough: the paper falls back open
      state.practice.returning = true;
      if (share > 0.12) showToast(t('practiceTryAgain'), 1900);
    }
    updateFreeBanner();
  }

  // ---- The paper fortune teller: with its four pockets open its mouth is played with ----

  /** What there is to be played with, once the paper has been opened that far: the fortune teller, or pleated paper. */
  const toyOf = (sheet) => sheet?.pockets || sheet?.pleats || null;

  /**
   * … if it lies there now, one's own or a finished model of the library: what it is like and at(…), its sheets if it were
   * opened otherwise, see compilePlanarTimeline(). Or null.
   */
  function toyHere() {
    return !state.playing && !state.practice.active && state.playPos >= getActiveModel().steps.length - 0.01 ? toyOf(state.compiledPlanar) : null;
  }

  /** … and whoever takes it while it is still being turned over need not wait. */
  function toyAtHand() {
    const { length } = getActiveModel().steps;
    if (state.playing && state.playPos >= length - 1 && toyOf(state.compiledPlanar)) {
      state.playing = false;
      state.playPos = length;
      if (state.mode !== 'free') syncUI();
    }
    return toyHere();
  }

  /** The fortune teller lying there: { stepIdx, open, isMouthUp, corners, reach, at(a, b) }. */
  const mouthHere = () => (state.compiledPlanar?.pockets ? toyHere() : null);
  const mouthAtHand = () => (state.compiledPlanar?.pockets ? toyAtHand() : null);
  /** Pleated paper lying there open: { stepIdx, form, shapeOf, between, reach, at(shape) }. */
  const pleatsHere = () => (state.compiledPlanar?.pleats ? toyHere() : null);
  const pleatsAtHand = () => (state.compiledPlanar?.pleats ? toyAtHand() : null);

  const isPaperAt = (x, y, pad = withFinger() ? 12 : 4) => [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([dx, dy]) => pickFrontMostFaceAt(x + dx, y + dy));

  /** What is seen of it while it moves. */
  function toyFrame() {
    const { mouth, pleat, compiledPlanar } = state, toy = (mouth || pleat)?.of === compiledPlanar ? toyHere() : null;
    return toy && (mouth ? toy.at(...mouth.open) : toy.at(pleat.shape));
  }

  /**
   * It is taken in hand, or opens by itself: `s` tells how far its mouth is open, 0 shut, 1 along its X, -1 along its Y.
   * (It may have come to lie there otherwise, before it was turned over: that is what is `off`. `left`: how it lay before.)
   */
  function takeMouth(more) {
    const { open: laid, isMouthUp } = mouthHere(), going = state.mouth?.of === state.compiledPlanar ? state.mouth : null;
    const open = going?.open || laid, rest = pocketsAtRest(isMouthUp), s = going ? going.s : mouthOf(open, rest), shape = mouthOpen(s, rest);
    state.mouth = { of: state.compiledPlanar, open, rest, s, from: s, to: going?.to, off: open.map((q, i) => q - shape[i]), left: leftAs(going), ...more };
  }

  /** The two ways it opens as they are seen on the screen: px for half a side of the paper, from its middle. */
  function mouthWays({ corners }, w, h) {
    const at = (...list) => projectPoint(worldToCamera(polyCentroid(list.map(i => corners[i])), lastCam), w, h), mid = at(0, 1, 2, 3);
    return [mid, ...[at(0, 3), at(0, 1)].map(p => ({ x: p.x - mid.x, y: p.y - mid.y }))];
  }

  /** The hand takes hold of the open model: it pulls its mouth open now. */
  function holdMouth(x, y, w, h) {
    const pockets = isPaperAt(x, y) && mouthAtHand();
    if (!pockets) return false;
    const [mid, X, Y] = mouthWays(pockets, w, h), [lx, ly] = [X, Y].map(q => Math.hypot(q.x, q.y) || 1);
    const cos = (X.x * Y.x + X.y * Y.y) / (lx * ly), skew = Math.max(0.4, 1 - cos * cos);
    // (seen at a slant the two ways are not at right angles)
    const along = (dx, dy) => {
      const [u, v] = [(dx * X.x + dy * X.y) / lx, (dx * Y.x + dy * Y.y) / ly];
      return [(u - v * cos) / skew, (v - u * cos) / skew];
    };
    takeMouth({ held: { along, reach: Math.max(56, Math.min(130, Math.max(lx, ly) * 0.66)), spot: along(x - mid.x, y - mid.y) } });
    canvas.style.cursor = 'grabbing';
    paperAudio.pickup();
    return true;
  }

  function pullMouth(x, y) {
    const { held, from } = state.mouth, dx = x - dragStartX, dy = y - dragStartY, far = Math.hypot(dx, dy);
    if (far <= 6 && !dragMoved) return;
    if (!dragMoved) paperAudio.startRustle();
    dragMoved = true;
    const k = Math.max(0, far - 6) / (far || 1) / held.reach; // (it starts from where it was)
    showMouth(mouthPulled(from, held.along(dx, dy).map(q => q * k), held.spot), 1 - 2 * k * far);
    paperAudio.rustle(Math.min(1, far / 120));
  }

  /** Let go it stays as it is; flung it goes on, and a tap opens it the one way and then the other. */
  function letMouthGo(x, y) {
    const { s, held, to } = state.mouth, first = handTrail.find(q => handAt - q.t < 90);
    paperAudio.stopRustle();
    if (!dragMoved) {
      const last = to ?? s;
      playMouth(Math.abs(last) > 0.2 ? -Math.sign(last) : lastMouthWay ? -lastMouthWay : mouthWayAcross());
      return;
    }
    const [dx, dy] = first ? [x - first.x, y - first.y] : [0, 0], isFlung = first && Math.hypot(dx, dy) / Math.max(16, handAt - first.t) > 0.45;
    const next = isFlung ? mouthPulled(s, held.along(dx, dy).map(q => q / held.reach), held.spot) : s;
    playMouth(isFlung && Math.abs(next) > 0.15 && Math.abs(next) >= Math.abs(s) ? Math.sign(next) : Math.abs(next) > 0.85 ? Math.sign(next) : Math.abs(next) < 0.12 ? 0 : s);
  }

  /** Which of the two ways goes across the screen: 1 or -1. */
  function mouthWayAcross(pockets = mouthHere()) {
    const { width, height } = canvas.getBoundingClientRect(), [, X, Y] = mouthWays(pockets, width, height);
    return Math.abs(X.x) * Math.hypot(Y.x, Y.y) >= Math.abs(Y.x) * Math.hypot(X.x, X.y) ? 1 : -1;
  }

  let lastMouthWay = 0, mouthAcross = 1; // … the way it opened last, and the one its buttons call "across"
  function showMouth(s, left) {
    const { mouth } = state, shape = mouthOpen(s, mouth.rest);
    if (Math.sign(s) !== Math.sign(mouth.s) && Math.abs(mouth.s) > 0.01 || Math.abs(s) === 1 && Math.abs(mouth.s) < 1) { // it claps
      paperAudio.snapTick();
      triggerHaptic(5);
    }
    if (Math.abs(s) > 0.2) lastMouthWay = Math.sign(s);
    Object.assign(mouth, { s, open: shape.map((q, i) => q + mouth.off[i] * Math.max(0, left)) });
  }

  /** It opens or shuts by itself. */
  function playMouth(to) {
    takeMouth({ to, since: performance.now() });
    const { from, off } = state.mouth, far = Math.abs(to - from) + Math.abs(off[0]) + Math.abs(off[1]);
    state.mouth.dur = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 1 : 90 + 190 * far;
    updateFreeBanner();
  }

  function stepMouth(now) {
    dropLostToy();
    const { mouth } = state;
    if (!mouth || mouth.held || mouth.isLeft) return;
    const t01 = Math.min(1, Math.max(0, now - mouth.since) / mouth.dur), k = t01 * t01 * (3 - 2 * t01);
    showMouth(mouth.from + (mouth.to - mouth.from) * k, 1 - k);
    if (t01 === 1) keepMouth();
  }

  /** Someone pressed a key and looks at an earlier step now, or the fold is undone: then there is nothing left in the hand. */
  function dropLostToy() {
    if (state.mouth && (state.mouth.of !== state.compiledPlanar || !mouthHere())) state.mouth = null;
    if (state.pleat && (state.pleat.of !== state.compiledPlanar || !pleatsHere())) state.pleat = null;
  }

  /** (A model of the library stays as it was left for as long as one stays with it: its last step is nobody's to change.) */
  const leftAs = (toy) => (toy?.isLeft ? toy : toy?.left || null);

  /** As it is now it stays. That is no fold of its own: undoing lays the paper flat again. */
  function keepMouth() {
    const { of: sheet, to, rest } = state.mouth, { stepIdx } = sheet.pockets;
    if (state.mode !== 'free') return void (state.mouth = { ...state.mouth, isLeft: true });
    state.mouth = null;
    if (sheet !== state.compiledPlanar) return;
    const step = state.freeSteps[stepIdx], isNamed = step.open && step.label !== FOUR_POCKETS.label; // ("Open Across" of the library is that no longer)
    state.freeSteps[stepIdx] = { ...step, ...(isNamed ? FOUR_POCKETS : {}), open: mouthOpen(to, rest).map(q => Math.round(q * 1000) / 1000) };
    rebuildCompiledTimeline();
    saveFreeDraft();
    syncUI();
  }

  // ---- Pleated paper: pulled open it lies there in ridges, stands like a folding screen or spreads as a fan ----

  /** Is what lies there folded to and fro, strip over strip? */
  const isPleated = () => !!compilePlanarStep(state.compiledPlanar.finalState, PLEATS.ridges).pleats;

  /** The way it is held (`state.pleat`), or lies there: a shape for its at(). */
  const pleatShape = (pleats) => (state.pleat?.of === state.compiledPlanar ? state.pleat.shape : pleats.shapeOf(pleats.form));
  const howOpen = ({ as }, { far }) => { const [least, , most] = PLEAT_WAYS[as]; return Math.max(least, Math.min(most, far)); };

  /** The hand takes hold of it: outwards it opens, inwards it shuts. Pulled along the pleats it is only turned to be looked at. */
  function holdPleats(x, y, w, h) {
    const pleats = isPaperAt(x, y) && pleatsAtHand();
    if (!pleats) return false;
    const shape = pleatShape(pleats), form = { ...(state.pleat?.form || pleats.form), open: undefined }, { faces } = pleats.at(shape), layers = faces.map(f => f.layer);
    const [bottom, top] = [Math.min(...layers), Math.max(...layers)].map((layer) => {
      const pts = faces.filter(f => f.layer === layer).flatMap(f => f.pts);
      return projectPoint(worldToCamera(polyCentroid(pts), lastCam), w, h);
    });
    const long = Math.hypot(top.x - bottom.x, top.y - bottom.y) || 1, ux = (top.x - bottom.x) / long, uy = (top.y - bottom.y) / long;
    const spot = ((x - (top.x + bottom.x) / 2) * ux + (y - (top.y + bottom.y) / 2) * uy) / (long / 2), open = howOpen(form, shape);
    // (so much of a pull opens it all the way that the paper keeps to the finger)
    state.pleat = { of: state.compiledPlanar, shape, form, left: leftAs(state.pleat), held: { ux, uy, open, side: Math.abs(spot) < 0.2 ? 0 : Math.sign(spot), reach: Math.max(50, long / 2 / open * Math.max(0.5, Math.min(1.2, Math.abs(spot)))) } };
    canvas.style.cursor = 'grabbing';
    paperAudio.pickup();
    return true;
  }

  function pullPleats(x, y) {
    const { held, form, of } = state.pleat, dx = x - dragStartX, dy = y - dragStartY, far = Math.hypot(dx, dy), along = dx * held.ux + dy * held.uy;
    if (far <= 8 && !dragMoved) return;
    if (!dragMoved) {
      if (Math.abs(along) < far * 0.5) { // along the pleats: it is turned to be looked at
        const { shape } = state.pleat;
        state.pleat = null;
        playPleats({ ...form, open: howOpen(form, shape) }, shape);
        gestureMode = 'orbit';
        handTurn = state.mode === 'free' ? turnFromHere() : null;
        return;
      }
      held.side ||= held.open > PLEAT_WAYS[form.as][1] - 0.05 ? -Math.sign(along) : Math.sign(along);
      paperAudio.startRustle();
    }
    dragMoved = true;
    const k = Math.max(0, far - 8) / (far || 1), [least, , most] = PLEAT_WAYS[form.as];
    held.wants = held.open + along * k * held.side / held.reach;
    showPleats(of.pleats.shapeOf({ ...form, open: Math.max(least, Math.min(most, held.wants)) }));
    paperAudio.rustle(Math.min(1, far / 120));
  }

  /** Let go it stays as it is, flung it goes on; a tap folds it up and opens it again. */
  function letPleatsGo(x, y) {
    const { held, form, shape } = state.pleat, [least, rule, most] = PLEAT_WAYS[form.as], open = howOpen(form, shape), first = handTrail.find(q => handAt - q.t < 90);
    paperAudio.stopRustle();
    if (!dragMoved) return playPleats({ ...form, open: open > least + 0.12 ? least : rule });
    const speed = first ? ((x - first.x) * held.ux + (y - first.y) * held.uy) * held.side / Math.max(16, handAt - first.t) : 0;
    if (held.open > most - 0.05 && held.wants > most + 0.1) showToast(t('toastPleatsWide'), 2600);
    playPleats({ ...form, open: speed > 0.45 ? (open > rule - 0.05 ? most : rule) : speed < -0.45 ? least : open });
  }

  function showPleats(shape) {
    const [least] = PLEAT_WAYS[state.pleat.form.as], was = state.pleat.shape.far;
    if (shape.far <= least + 1e-6 && was > least + 1e-6) { // it claps shut
      paperAudio.snapTick();
      triggerHaptic(5);
    }
    state.pleat.shape = shape;
  }

  /** It goes over to another form by itself. */
  function playPleats(form, from = pleatShape(pleatsHere())) {
    const to = pleatsHere().shapeOf(form), isTurned = from.turn.some((v, i) => Math.abs(v - to.turn[i]) > 0.02);
    const ms = isTurned ? 700 : 90 + 420 * Math.abs(to.far - from.far) + 420 * Math.abs(to.near - from.near);
    state.pleat = { of: state.compiledPlanar, form, shape: from, from, to, since: performance.now(), dur: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 1 : ms };
    updateFreeBanner();
  }

  function stepPleats(now) {
    const { pleat } = state;
    if (!pleat || pleat.held || pleat.isLeft) return;
    const t01 = Math.min(1, Math.max(0, now - pleat.since) / pleat.dur);
    showPleats(pleat.of.pleats.between(pleat.from, pleat.to, t01 * t01 * (3 - 2 * t01)));
    if (t01 === 1) keepPleats();
  }

  /** As it is now it stays. That is no fold of its own: undoing lays the paper flat again. */
  function keepPleats() {
    const { of: sheet, form, to } = state.pleat, { stepIdx } = sheet.pleats;
    if (state.mode !== 'free') return void (state.pleat = { ...state.pleat, isLeft: true });
    state.pleat = null;
    if (sheet !== state.compiledPlanar) return;
    const step = state.freeSteps[stepIdx], isOwn = Object.values(PLEATS).some(p => p.labelKo === step.labelKo) || step.type !== 'shape3d';
    state.freeSteps[stepIdx] = { ...step, ...(isOwn || step.as !== form.as ? PLEATS[form.as] : {}), as: form.as, open: Math.round(howOpen(form, to) * 1000) / 1000 };
    rebuildCompiledTimeline();
    saveFreeDraft();
    syncUI();
  }

  /**
   * Grab the on-paper 3D Pull / Open Pocket / Boat Hull handle if it is under the finger. `grab`: the
   * paper within reach there; who only brushes the handle and pulls over the paper has hold of that.
   */
  function tryStartPull3D(x, y, grab = null) {
    const phRect = state.pickP1 ? null : lastCam.pullHandleRect;
    const isOn = (pad) => x >= phRect.x - pad && x <= phRect.x + phRect.w + pad && y >= phRect.y - pad && y <= phRect.y + phRect.h + pad;
    if (!phRect || !isOn(grab ? 0 : withFinger() ? 8 : 3)) return false;
    const [step, compiled] = onShownSheet(() => {
      const { step: pull } = computePull3DHandle() || {};
      return [pull, pull && compilePlanarStep(state.compiledPlanar.finalState, pull)];
    });
    if (!compiled || compiled.blocked) return false;
    foldWhatIsShown();
    takePull3D({ step, compiled }, isOn(-6) ? null : grab);
    return true;
  }

  function takePull3D({ step, compiled }, grab = null) {
    const { x, y } = lastCam.pullHandleRect || {};
    gestureMode = 'pull-3d';
    state.pull3DAt = x === undefined ? null : { x, y };
    state.pull3DStep = step;
    state.pull3DCompiled = compiled;
    state.pull3DGrab = grab;
    state.pull3DActive = true;
    state.pull3DProgress = 0.04;
    state.hoverCorner = state.hoveredSnap = null; // (the corner is on its way now)
    paperAudio.pickup();
    paperAudio.startRustle();
    triggerHaptic(8);
    updateFreeBanner();
  }

  /** A boat or pleats open when they are drawn apart: { step, compiled }, once that has been found out while the paper rested (see thinkAhead). */
  function drawnOpen() {
    const { of, spec } = pull3DCache;
    if (of !== state.compiledPlanar || !['pull3dBoat', 'pull3dPleats'].includes(spec?.labelKey) || state.playPos < state.freeSteps.length - 0.01) return null;
    spec.compiled ||= compilePlanarStep(of.finalState, spec.step);
    return spec.compiled.blocked ? null : spec;
  }

  /** Is this the tip where the two ends of the boat lie on each other, and does the hand draw one of them off to its side? */
  function drawsEndsApart({ pt }, dx, dy, w, h) {
    const spec = drawnOpen();
    if (!spec || spec.labelKey !== 'pull3dBoat') return null;
    const open = spec.compiled.evaluate(0, { progress: 1, bend: false }).faces, ends = [];
    for (const { pts, uvs } of state.compiledPlanar.finalState.faces) {
      pts.forEach((p, i) => { const to = dist(p, pt) < 0.03 && materialPointAt(open, uvs[i], 1e-3); if (to) ends.push(to); });
    }
    let way = null, most = 0.3;
    for (const a of ends) for (const b of ends) if (Math.hypot(b.x - a.x, b.y - a.y) > most) { way = v3(b.x - a.x, b.y - a.y, 0); most = Math.hypot(way.x, way.y); }
    if (!way) return null;
    const [from, to] = [pt, add(pt, scale(way, 0.2 / most))].map(p => projectPoint(worldToCamera(p, lastCam), w, h)), ux = to.x - from.x, uy = to.y - from.y;
    return Math.abs(dx * ux + dy * uy) > 0.72 * Math.hypot(dx, dy) * Math.hypot(ux, uy) ? spec : null;
  }

  /** Pulled off the paper there is nothing to fold: that draws a boat, or pleats, open instead. */
  function opensByPullingOff(x, y) {
    if (!isHandMode() || !state.dragOutwards || !state.dragCancelZone || state.dragHingeActive || state.dragIsUnfold || state.dragReopened || state.dragHome || state.dragSlid) return false;
    if (Math.hypot(x - dragStartX, y - dragStartY) < (withFinger() ? 26 : 18)) return false;
    const spec = drawnOpen();
    if (!spec) return false;
    clearInteractiveDraft();
    [dragStartX, dragStartY] = [x, y]; // (from here on it opens, without a jump)
    takePull3D(spec);
    return true;
  }

  /** Does this pull take the corner or edge within reach across the paper it belongs to? */
  function pullsOverPaper(grab, x, y, w, h) {
    const [at, mid] = [grab.pt, grab.face && middleOf(grab.face)].map(p => p && projectPoint(worldToCamera(p, lastCam), w, h));
    let ix = mid ? mid.x - at.x : 0, iy = mid ? mid.y - at.y : 0;
    if (grab.edge) {
      const [a, b] = [grab.edge.a, grab.edge.b].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, k = (ix * (b.x - a.x) + iy * (b.y - a.y)) / (L * L);
      ix -= (b.x - a.x) * k;
      iy -= (b.y - a.y) * k;
    }
    const dx = x - dragStartX, dy = y - dragStartY;
    return dx * ix + dy * iy > 0.6 * Math.hypot(dx, dy) * Math.hypot(ix, iy) && (ix !== 0 || iy !== 0);
  }

  /**
   * The corner or the edge within reach that this pull would fold inwards: `askew` tells how far
   * (deg) the pull is off its straight way in, `dx`, `dy` how far beside it the finger came down.
   */
  function besideGrab(sx, sy, x, y, w, h, reach) {
    const grab = findHandGrab(sx, sy, w, h, reach);
    if (!grab?.face) return null;
    const at = projectPoint(worldToCamera(grab.pt, lastCam), w, h);
    return { grab, askew: askewFrom(grab, x - sx, y - sy, w, h), dx: sx - at.x, dy: sy - at.y };
  }

  /** How far (deg) this pull is off the straight way from the corner or edge into its paper. */
  function askewFrom({ pt, face, edge }, dx, dy, w, h) {
    const toScr = (p) => projectPoint(worldToCamera(p, lastCam), w, h);
    const at = toScr(pt), mid = toScr(middleOf(face));
    let ix = mid.x - at.x, iy = mid.y - at.y;
    if (edge) {
      const a = toScr(edge.a), b = toScr(edge.b);
      const side = Math.sign(ix * (a.y - b.y) + iy * (b.x - a.x)) || 1;
      ix = (a.y - b.y) * side;
      iy = (b.x - a.x) * side;
    }
    return handAngleBetween(dx, dy, ix, iy);
  }

  /**
   * A tip may end right at the edge of another flap. Who pulls that flap open, or over, from there
   * means the flap and not the tip, which could only go another way. Returns null if there is none,
   * `grab` is empty if the tip is meant after all.
   */
  function flapBesideTip({ grab, sx, sy, chosen }, x, y, w, h) {
    if (!grab?.snap || !grab.face || grab.picked || chosen) return null;
    const { faces } = state.compiledPlanar.finalState, dx = x - sx, dy = y - sy;
    const endsHere = (f) => widthAt([f], grab.pt) > 0 && widthAt(flapOf(faces, f), grab.pt) < 170;
    const over = besideGrab(sx, sy, x, y, w, h, { corner: 0, edge: handGrabReach().edge, but: endsHere });
    if (!over || over.askew > 50 || endsHere(over.grab.face)) return null;
    const isCovered = coverTest(faces, isViewingBackSide() ? -1 : 1), tips = faces.filter(f => endsHere(f) && isTipSeen(f, grab.pt, isCovered));
    const askew = Math.min(180, ...tips.flatMap(f => [askewTo(grab.pt, middleOf(f), dx, dy, w, h), askewOpening({ face: f, pt: grab.pt }, dx, dy, w, h)])), opens = askewOpening(over.grab, dx, dy, w, h);
    return { grab: opens < 50 ? (opens + 8 < askew ? over.grab : null) : over.askew + 35 < askew ? over.grab : null };
  }

  /** Is this corner or edge pulled off its paper, and not the way it opens either? */
  function leavesPaper(grab, dx, dy, w, h) {
    if (!grab.face) return false;
    const off = askewFrom(grab, dx, dy, w, h);
    if (grab.edge?.a || off <= 95) return off > 110;
    return (off > 110 || widthAt(flapOf(state.compiledPlanar.finalState.faces, grab.face), grab.pt) > 80) && askewOpening(grab, dx, dy, w, h) > 60;
  }

  /** Pulled this way, would nearly all of the sheet come along with the corner or edge? Then nothing is folded there. */
  function foldsNothing({ pt, face }, sx, sy, x, y, w, h) {
    const [from, to] = [[sx, sy], [x, y]].map(([a, b]) => screenToPlane(a, b, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1)));
    const way = from && to ? sub(to, from) : v3(0, 0, 0), L = Math.hypot(way.x, way.y);
    return !!face && L > 1e-6 && pullsOffPaper(flapOf(state.compiledPlanar.finalState.faces, face), pt, { foot: add(pt, scale(way, 0.5)), u: scale(way, -1 / L) });
  }

  /**
   * Neither edge nor corner folds off the paper; but pulled that way over its ridge the flap in question opens.
   * And who has the finger on a flap beside an edge, and pulls along that edge the way the flap opens, means the flap.
   */
  function flapInstead(hp, x, y, w, h) {
    const flap = tipMeant(hp, x, y, w, h) || flapMeantInstead(hp, x, y, w, h);
    return flap && (tipBeside(flap, hp.sx, hp.sy, x, y, w, h) || flap);
  }

  function middleOfSheet(sheet) {
    const area = sheet.map(f => polyArea3D(f.pts)), whole = area.reduce((sum, a) => sum + a, 0) || 1;
    return sheet.reduce((m, f, i) => add(m, scale(polyCentroid(f.pts), area[i] / whole)), v3(0, 0, 0));
  }

  /** The middle of the paper this face shows, up to the creases and rims around it. */
  function middleOf(face) {
    const pieces = piecesOf(state.compiledPlanar.finalState.faces, face);
    return pieces.length > 1 ? middleOfSheet(pieces) : polyCentroid(face.pts);
  }

  /** The sheets whose tips are seen to end at `pt`: [{ face, sheet }]. */
  function tipsEndingAt(pt) {
    const { faces } = state.compiledPlanar.finalState, isCovered = coverTest(faces, isViewingBackSide() ? -1 : 1), found = [];
    for (const face of faces) {
      if (!(widthAt([face], pt) > 0) || found.some(q => q.sheet.includes(face)) || !isTipSeen(face, pt, isCovered)) continue;
      const sheet = flapOf(faces, face);
      if (widthAt(sheet, pt) < 170) found.push({ face, sheet });
    }
    return found;
  }

  /** Do tips meet here that point different ways, like four corners folded to the middle? Then it takes a longer pull to tell which one is meant. */
  function doTipsMeet({ grab, chosen }) {
    if (!grab?.snap || !grab.face || grab.picked || chosen) return false;
    const [first, ...others] = tipsEndingAt(grab.pt).map(({ sheet }) => norm(sub(middleOfSheet(sheet), grab.pt)));
    return others.some(d => dot(d, first) < 0.8);
  }

  /** Where several tips end in one spot the pull leads over the one that is meant. */
  function tipMeant({ grab, sx, sy }, x, y, w, h) {
    if (!grab?.snap || !grab.face) return null;
    const { faces } = state.compiledPlanar.finalState, { pt } = grab, own = flapOf(faces, grab.face), askewOver = (sheet) => askewTo(pt, middleOfSheet(sheet), x - sx, y - sy, w, h), askew = askewOver(own);
    if (askew < 40) return null;
    const best = tipsEndingAt(pt).filter(q => !own.includes(q.face)).map(({ face, sheet }) => ({ face, askew: askewOver(sheet) })).reduce((a, q) => (a.askew <= q.askew ? a : q), { askew: Math.min(50, askew - 10) });
    return best.face ? { ...grab, ...best, layer: best.face.layer ?? 0 } : null;
  }

  /** Taken right beside its tip, and pulled straight over from there, a flap is held by that tip. */
  function tipBeside({ face, askew }, sx, sy, x, y, w, h) {
    const { faces } = state.compiledPlanar.finalState, sheet = flapOf(faces, face), { corner: reach } = handGrabReach();
    if (!sheet.length) return null;
    const near = sheet.flatMap(f => f.pts.map((p) => { const q = projectPoint(worldToCamera(p, lastCam), w, h); return { f, p, off: Math.hypot(q.x - sx, q.y - sy) }; }));
    const { f, p, off } = near.filter(q => widthAt(sheet, q.p) < 170).reduce((a, q) => (a && a.off <= q.off ? a : q), null) || {};
    if (!p || off > reach || askewTo(p, middleOfSheet(sheet), x - sx, y - sy, w, h) > 40) return null;
    return { pt: v3(p.x, p.y, p.z || 0), snap: { ...p, kind: 'vertex', minLayer: f.layer, maxLayer: f.layer }, face: f, layer: f.layer ?? 0, askew };
  }

  function flapMeantInstead({ grab, sx, sy }, x, y, w, h) {
    const dx = x - sx, dy = y - sy, leaves = leavesPaper(grab, dx, dy, w, h);
    if (!leaves && !(grab.edge?.a && askewFrom(grab, dx, dy, w, h) > 65)) return null;
    const flap = flapOpenedBy(sx, sy, x, y, w, h);
    if (leaves && flap) return flap;
    if (leaves || foldsNothing(grab, sx, sy, x, y, w, h)) {
      // (then it may as well be the flap that the finger came down just beside: that is held by its edge)
      const far = (withFinger() ? 16 : 10) / Math.hypot(dx, dy), [ox, oy] = [dx * far, dy * far];
      const near = flap || flapOpenedBy(sx + ox, sy + oy, x + ox, y + oy, w, h);
      if (!(near?.askew < 28)) return null;
      const sheet = flap ? null : flapOf(state.compiledPlanar.finalState.faces, near.face);
      const rim = sheet && besideGrab(sx, sy, x, y, w, h, { corner: 0, edge: handGrabReach().edge, but: (f) => !sheet.includes(f) });
      return rim?.askew < 40 ? { ...rim.grab, askew: near.askew } : near;
    }
    if (!flap) return null;
    const at = projectPoint(worldToCamera(grab.pt, lastCam), w, h);
    return flap.askew < 28 && Math.hypot(sx - at.x, sy - at.y) > handGrabReach().edge * 0.4 ? flap : null;
  }

  /**
   * Fingers that pull along the edge they took, or take a tip on which all the rest hangs, cannot mean that sheet.
   * But where a corner of the paper inside ends, they reach in and draw that one out (the wings of a pinwheel, a
   * frog's hind legs): then its pocket opens. So do those that came down right beside such a corner, on paper that
   * is held fast there. `flap`: what else the pull may be meant to open.
   */
  function cornerWithin({ grab, sx, sy }, x, y, w, h, flap = null) {
    const dx = x - sx, dy = y - sy, { finalState: base } = state.compiledPlanar, { faces } = base;
    const opens = grab.face ? Math.min(flap?.askew ?? 180, askewOpening(grab, dx, dy, w, h)) : 0;
    if (opens < 25 || state.freeMirror || state.handFlapAction === 'crease' || !isFlatPaper(faces)) return null;
    const [from, to] = [[sx, sy], [x, y]].map(([a, b]) => screenToPlane(a, b, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1)));
    const way = from && to ? norm(sub(to, from)) : null, viewSign = isViewingBackSide() ? -1 : 1, { radius } = computePaperBounds(faces);
    if (!way) return null;
    const askew = askewFrom(grab, dx, dy, w, h), goesOver = askew < 55, isOff = askew > 110; // (off its own paper no edge can be folded)
    // (the end of a strip can be folded over as a whole well aslant, too)
    const isEnd = askew < 80 && !!grab.edge && isWholeEnd(faces, flapOf(faces, grab.face), grab.pt, grab.edge, way);
    const [near, far] = (withFinger() ? [goesOver ? 18 : 26, goesOver || isOff ? 45 : 26] : [goesOver ? 9 : 16, goesOver || isOff ? 30 : 16]).map(px => px / paperPixelScale(grab.pt, w, h));
    const off = (p) => Math.hypot(p.x - grab.pt.x, p.y - grab.pt.y), { a, b } = grab.edge || {};
    // (along the edge the finger seldom comes down right at that corner)
    const ends = a ? faces.flatMap(f => f.pts).filter(p => off(p) < far && distToSegmentSq2D(p.x, p.y, a.x, a.y, b.x, b.y) < 1e-4) : [grab.pt];
    if (!ends.length) return null;
    const { x: atX, y: atY, z: atZ = 0 } = ends.reduce((m, p) => (off(p) < off(m) ? p : m)), spot = v3(atX, atY, atZ), isCovered = coverTest(faces, viewSign);
    // The first bit of a pull is not very straight: which of the corners that end there has an edge, or its middle, along it?
    const offWay = (d) => (Math.acos(Math.max(-1, Math.min(1, dot(d, way)))) * 180) / Math.PI;
    const edgesAt = ({ pts }, i) => [1, pts.length - 1].map(k => pts[(i + k) % pts.length]).map(q => norm(v3(q.x - atX, q.y - atY, 0)));
    const cornerAt = ({ pts }) => pts.findIndex(p => Math.hypot(p.x - atX, p.y - atY) < 0.01);
    const inside = listSheetsAt(faces, spot, viewSign).flatMap((u, n) => {
      const i = n && u.corner ? cornerAt(faces[u.face]) : -1;
      if (i < 0 || isTipSeen(faces[u.face], spot, isCovered)) return [];
      const [e1, e2] = edgesAt(faces[u.face], i);
      const ways = [e1, e2, norm(add(e1, e2))].map((d, k) => ({ d: k > 1 ? way : d, off: offWay(d) + (k > 1 ? 15 : 0) }));
      // (the hand may as well mean to open the flap: then the corner has to lie clearly better)
      const good = ways.filter(q => q.off < (opens < 45 ? opens - 15 : 42)).sort((p, q) => p.off - q.off);
      return good.length ? [{ u, n, ways: good.map(q => q.d), off: good[0].off }] : [];
    }).sort((p, q) => Math.round((p.off - q.off) / 12) || p.n - q.n).slice(0, 4);
    if (!inside.length) return null;
    const held = goesOver || isEnd || !a ? holdsFast(base, grab, way, radius) : null, isFree = (q) => !!q && !q.isTaut && (q.isAll ? isEnd : goesOver || !a);
    // (a whole pile is folded over from its rim, though; and the corner in the hand may just as well be led along its own edge)
    const own = a ? -1 : cornerAt(grab.face);
    if (isFree(held) || (own >= 0 && edgesAt(grab.face, own).some(d => offWay(d) < 42 && isFree(holdsFast(base, grab, d, radius))))) return null;
    // (and far from that corner the edge itself is meant, unless it hardly gives)
    if (held && off(spot) > near && held.gives > 0.4) return null;
    let tries = 14; // (nobody waits for the paper in the hand)
    const drawsOut = (u, d, reach, plies) => {
      if (tries-- < 1) return false;
      const { uv } = describeGrip(faces[u.face], spot) || {}, foot = add(spot, scale(d, reach / 2)), [p1, p2] = [-2, 2].map(k => add(foot, scale(v3(-d.y, d.x, 0), k)));
      return !!uv && !compilePlanarStep(base, {
        type: 'petal', pull: true, foldDir: viewSign > 0 ? 'valley' : 'mountain', p1: [p1.x, p1.y], p2: [p2.x, p2.y], side: 1, angleDeg: 180,
        layerScope: viewSign > 0 ? 'bottom' : 'top', targetLayer: u.layer, heldUV: [uv.u, uv.v], heldWith: [], ...(plies > 1 ? { plies } : {}),
      }).blocked;
    };
    // (a taut tip that opens a pocket itself is meant itself)
    if (goesOver && !a && [1, 2].some(plies => drawsOut({ face: faces.indexOf(grab.face), layer: grab.layer }, way, radius * 0.6, plies))) return null;
    // (paper that lies double there comes out double: both sheets of it if need be, before one from further below)
    const found = inside.find(({ u, ways }) => ways.some(d => [1, 2].some(plies => [1.1, 0.6].some(k => drawsOut(u, d, radius * k, plies)))));
    return found ? grabSheet({ pt: spot, snap: null }, found.u, found.n) : null;
  }

  /** Is this corner or edge kept from going that way by the paper it is joined to (`isTaut`; `gives`: how much of the way it goes), or goes only with nearly all of it (`isAll`)? */
  function holdsFast(base, { pt, face, edge }, way, radius) {
    const { faces } = base, { uv, layer } = describeGrip(face, pt, edge) || {}, isBack = isViewingBackSide(), q = radius * 0.2;
    if (!uv) return {};
    const foot = add(pt, scale(way, q)), [p1, p2] = [-2, 2].map(k => add(foot, scale(v3(-way.y, way.x, 0), k))), foldDir = isBack ? 'mountain' : 'valley';
    const step = { type: foldDir, foldDir, p1: [p1.x, p1.y], p2: [p2.x, p2.y], side: 1, angleDeg: 180, layerScope: isBack ? 'bottom' : 'top', targetLayer: layer, heldUV: [uv.u, uv.v] };
    const mates = sheetsLiftedWith(base, step, pt, scale(way, -1), q, { byEdge: !!edge }), areaOf = (list) => list.reduce((sum, f) => sum + polyArea3D(f.pts), 0);
    const lifted = new Set([step.heldUV, ...mates].flatMap(m => piecesOf(faces, faces[findHeldFace(faces, m)])).filter(Boolean)), far = radius * 0.6;
    const reachWith = (list) => reachPinchedPaper(base, { ...step, heldWith: list }, pt, add(pt, scale(way, far))), alone = reachWith(mates);
    // (what goes up with it on the way does not hold it back)
    const along = alone.limited ? sheetsGoneAlong(base, { ...step, heldWith: mates }, pt, alone.landing) : [], { limited, landing } = along.length ? reachWith([...mates, ...along]) : alone;
    return { isAll: areaOf([...lifted]) > areaOf(faces) * 0.7, isTaut: !!limited, gives: Math.hypot(landing.x - pt.x, landing.y - pt.y) / far };
  }

  /** How far (deg) a pull is off the straight way from one spot to another, if that is far enough to tell. */
  function askewTo(from, to, dx, dy, w, h) {
    const [a, b] = [from, to].map(p => projectPoint(worldToCamera(p, lastCam), w, h));
    return Math.hypot(b.x - a.x, b.y - a.y) < 18 ? 180 : handAngleBetween(dx, dy, b.x - a.x, b.y - a.y);
  }

  /** How far (deg) a pull is off the ways the paper can be opened by what the hand holds. */
  function askewOpening({ face, pt, edge = null }, dx, dy, w, h) {
    const grip = describeGrip(face, pt, edge), { hinge, pairs, back } = grip ? openingsAt(grip.uv, false) : { pairs: [] };
    return Math.min(180, ...[hinge?.path.samples[0].p, back?.pair.unfolded, ...pairs.map(g => g.pair.unfolded)].filter(Boolean).map(p => askewTo(pt, p, dx, dy, w, h)));
  }

  /**
   * With "All sheets" switched on the whole pile is folded over from its rim. At a spot behind which the paper goes
   * on nobody can do that: there it is a flap that is taken, with all the sheets that end in it, and it may open as well.
   */
  function pullsFromWithin({ grab, sx, sy, chosen, item }, x, y, w, h) {
    if (chosen || item || !grab?.face) return false;
    const [from, to] = [[sx, sy], [x, y]].map(([a, b]) => screenToPlane(a, b, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1)));
    return !!from && !!to && goesOnBehind(state.compiledPlanar.finalState.faces, grab.pt, to.x - from.x, to.y - from.y);
  }

  /** Corner and edge zones a thumb reaches that did not quite land on them. */
  function thumbReach() {
    const span = getPaperScreenSpan();
    return { corner: Math.min(58, span * 0.3), edge: Math.min(44, span * 0.25) };
  }

  /**
   * A thumb hardly lands on the very edge. Taking the sheet a little further in and pulling it
   * over folds it just the same: the corner or edge comes to the finger on the way. Pulled any
   * other way, or flicked, the sheet turns.
   */
  function grabBeside(sx, sy, x, y, ms, w, h) {
    if (Math.hypot(x - sx, y - sy) / Math.max(1, ms) > 0.8 || state.playPos < state.freeSteps.length || !pickFrontMostFaceAt(sx, sy)) return null;
    const { corner, edge } = thumbReach();
    const found = [{ corner, edge: 0 }, { corner: 0, edge }].map(reach => besideGrab(sx, sy, x, y, w, h, reach)).filter(Boolean);
    return found.sort((p, q) => p.askew - q.askew)[0] || null;
  }

  /**
   * Does the finger run along a springy ridge, instead of pulling the paper it has come down on? The
   * very tip in which a ridge ends is there to be folded over, and so is a corner closer to the finger
   * than the ridge. (But nobody folds a blunt corner along its own ridge: who sets off there rubs it from
   * end to end.) An edge that is closer is pulled, unless the way goes straight along the ridge.
   * Who has just been asked to rub it begins at its very end, corner or not, and who is used to it as well.
   */
  function rubsRidge({ grab, ridges, sx, sy, wants }, dx, dy, w, h) {
    if (wants === 'paper') return false;
    if (!ridges.length || !grab) return ridges.length > 0;
    if ((state.unpressedSpringback?.isTold || tips.rubs) && isRubMotion(ridges, dx, dy, 0.92)) return true;
    const at = projectPoint(worldToCamera(grab.pt, lastCam), w, h), off = Math.hypot(at.x - sx, at.y - sy);
    const isCloser = !ridgesNear(ridges, sx, sy, off + 5).length;
    const longest = Math.max(...ridges.map(({ s1, s2 }) => Math.hypot(s2.x - s1.x, s2.y - s1.y)));
    if (!grab.edge && (isCloser || off < Math.min(withFinger() ? 26 : 16, longest * 0.2))) {
      return !isCloser && isRubMotion(ridges, dx, dy, 0.97) && paperAngleAt(state.compiledPlanar.finalState.faces, grab.pt) > 100;
    }
    return isRubMotion(ridges, dx, dy, isCloser ? 0.95 : 0.8);
  }

  /** Finger moved after touching an edge or ridge in hand mode: rub the ridge, or lift the paper. */
  function commitHandPending(e, x, y, w, h) {
    const hp = handPending;
    const dx = x - hp.sx, dy = y - hp.sy;
    if (Math.hypot(dx, dy) < 7) return;
    // Set down beside a ridge, farther off than one takes an edge, and drawn right across it: nobody rubs like that, it is to be folded over
    if (!hp.grab && hp.ridges.length && !isRubMotion(hp.ridges, dx, dy, 0.5)) {
      if (Math.hypot(dx, dy) < 12) return;
      hp.grab = findHandGrab(hp.sx, hp.sy, w, h, { corner: 0, edge: withFinger() ? 40 : 30 });
    }
    // A thumb on the edge close to a corner: which of the two it means shows in the way it pulls
    const nook = e.pointerType !== 'mouse' && hp.grab?.edge && !hp.chosen
      ? besideGrab(hp.sx, hp.sy, x, y, w, h, { corner: thumbReach().corner, edge: 0 }) : null;
    hp.pile = hp.forceAll && pullsFromWithin(hp, x, y, w, h);
    const useAll = (hp.forceAll && !hp.pile) || !!state.stackHold?.triggered, flap = useAll ? null : flapBesideTip(hp, x, y, w, h);
    hp.tipsMeet ??= !useAll && doTipsMeet(hp);
    if ((nook || flap || hp.tipsMeet) && Math.hypot(dx, dy) < (hp.tipsMeet && withFinger() ? 18 : 12)) return;
    dragMoved = true;
    handPending = null;
    state.stackHold = null;
    if (rubsRidge(hp, dx, dy, w, h)) {
      gestureMode = 'crease-rub';
      state.hoverEdge = null;
      state.hoverCorner = null;
      state.creaseRub = { ...createCreaseRub(getSpringyRidges(w, h)), restP: state.unpressedSpringback.targetP, pointer: { x, y }, hp };
      paperAudio.startRustle();
      rubCreaseTo(hp.sx, hp.sy);
      rubCreaseTo(x, y);
      updateFreeBanner();
      return;
    }
    if (!hp.grab) {
      gestureMode = 'orbit';
      return;
    }
    if (nook?.askew < 90 && nook.askew + 10 < besideGrab(hp.sx, hp.sy, x, y, w, h)?.askew) Object.assign(hp, { grab: nook.grab, beside: nook });
    if (flap?.grab) hp.grab = flap.grab;
    else if (!hp.grab.picked && !hp.chosen && !hp.beside && !useAll) {
      const opened = flapInstead(hp, x, y, w, h);
      hp.grab = cornerWithin(hp, x, y, w, h, opened) || opened || hp.grab;
    }
    if (rubbedFrom && hp.grab.pt && dist(hp.grab.pt, rubbedFrom.pt) < 0.05 && isRubMotion(rubbedFrom.segs, dx, dy, 0.92)) learnRub(false);
    rubbedFrom = null;
    ridgeBeside = !hp.wants && isRubMotion(hp.ridges, dx, dy, 0.92) ? hp.ridges : null;
    const boat = useAll || hp.chosen || hp.grab.picked || hp.grab.edge ? null : drawsEndsApart(hp.grab, dx, dy, w, h);
    if (boat) return void takePull3D(boat);
    liftPaper(hp, useAll, e, x, y, w, h);
  }

  /** The hand set off along the ridge and then left it without having rubbed much: it is the paper it wants. */
  function liftsFromRidge(e, x, y, w, h) {
    const { hp, segs, coverage, restP } = state.creaseRub;
    if (!hp?.grab || coverage > 0.3 || ridgesNear(segs, x, y, withFinger() ? 40 : 30).length) return false;
    state.unpressedSpringback.targetP = restP;
    state.creaseRub = null;
    paperAudio.stopRustle();
    liftsAfterAll(hp, e, x, y, w, h);
    return true;
  }

  function liftsAfterAll(hp, e, x, y, w, h) {
    rubbedOn = null;
    gestureMode = 'hand-pending';
    handPending = Object.assign(hp, { wants: 'paper' });
    commitHandPending(e, x, y, w, h);
  }

  /** Does this pull fold the next strip of pleated paper? All that lies pleated there is between the fingers then. */
  function goesOnPleating({ grab, sx, sy }, x, y, w, h) {
    const { faces } = state.compiledPlanar.finalState;
    if (!isHandMode() || !grab?.face || grab.picked || grab.inside || toolLayerScope() !== 'all' || !isFlatPaper(faces)) return false;
    const [from, to] = [[sx, sy], [x, y]].map(([a, b]) => screenToPlane(a, b, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1))), sheet = flapOf(faces, grab.face);
    if (!from || !to) return false;
    const way = norm(sub(to, from)), edges = (grab.edge ? [grab.edge] : edgesMeetingAt(sheet, grab.pt)).filter(({ a, b }) => Math.abs(dot(norm(sub(b, a)), way)) < 0.42);
    // (folded away from the viewer they are looked at from behind)
    const isAway = getEffectiveFoldDir() === 'mountain', viewSign = isViewingBackSide() !== isAway ? -1 : 1, last = edges.length && isAway ? listSheetsAt(faces, grab.pt, viewSign)[0] : null;
    return edges.some(edge => isPleatedAlong(faces, last ? flapOf(faces, faces[last.face]) : sheet, edge, viewSign));
  }

  /** The hand has the paper and sets off with it. */
  function liftPaper(hp, useAll, e, x, y, w, h) {
    const last = state.freeSteps[state.freeSteps.length - 1];
    if (last && meantElse.get(last)?.fellBack) meantElse.delete(last); // (a flap that fell back: that pull is over)
    const stack = hp.grab.picked || hp.grab.inside || useAll || hp.pile ? null : stackUnder(hp.grab);
    hideToast(); // (whatever it said was about the last fold)
    closeSheetFan();
    startDirectDragFold(hp.grab.pt, hp.grab.snap, hp.sx, hp.sy, w, h, e, useAll);
    state.dragPile = !!hp.pile || (!useAll && goesOnPleating(hp, x, y, w, h) && 'pleat');
    armHandGrip(hp.grab);
    const beside = hp.item || hp.beside;
    if (beside) {
      // Pulled by its handle: the corner catches up with the finger on the way
      state.dragOffset = { x: -beside.dx, y: -beside.dy, sx: hp.sx, sy: hp.sy };
      if (!hp.item) keepPressed();
      state.dragPressPt = null;
      dragStartX = hp.sx - beside.dx;
      dragStartY = hp.sy - beside.dy;
    }
    const q = underFinger(x, y);
    state.dragFinger = { x, y };
    updateDirectDragFold(q.x, q.y, w, h);
    updateFreeBanner();
    // (said once the paper lies again: now the word would cover what the hand is shown)
    fanHintDue = !!stack;
  }

  /** Where the held corner is wanted while it catches up with a finger that began beside it. */
  function underFinger(x, y, off = state.dragOffset) {
    if (!off) return { x, y };
    const k = Math.max(0, 1 - Math.hypot(x - off.sx, y - off.sy) / 150);
    return { x: x + off.x * k, y: y + off.y * k };
  }

  /** Two-finger gesture: a tap opens the last fold, otherwise the fingers zoom, turn and slide the view. */
  function beginTwoFingers(w, h) {
    paperAudio.stopRustle();
    canvas.style.cursor = '';
    dropPracticePull();
    clearInteractiveDraft();
    lastLineTapFold = null;
    lineReadyHold = null;
    const entries = Array.from(activePointers.entries());
    const p0 = entries[0][1], p1 = entries[1][1];
    pinchStartDist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    startPinch(p0, p1, w, h);
    twoFingerTap = {
      startTime: handAt,
      starts: new Map([[entries[0][0], { x: p0.x, y: p0.y }], [entries[1][0], { x: p1.x, y: p1.y }]]),
      moved: false,
      maxPointers: 2,
      hadDraft: hadDraftBeforeGesture,
      midX: (p0.x + p1.x) * 0.5,
      midY: (p0.y + p1.y) * 0.5,
    };
    gestureMode = 'pinch';
    updateFreeBanner();
  }

  // ---- One finger keeps the paper in place, another one folds ----
  const steadyFingers = new Map(); // the ones that only rest there: pointerId -> where and since when

  /**
   * Paper is held with one hand and folded with the other. A finger that has been resting for a
   * moment holds the sheet when another one takes a corner; one that comes down while a fold is in
   * the hand steadies it. Returns true if the finger that just came down has nothing else to do.
   */
  function onlySteadies(e, x, y, w, h) {
    if (e.pointerType === 'mouse' || activePointers.size !== 2 || state.mode !== 'free' || !isHandMode()) return false;
    if (handAt - pressedAt < 220) return false; // both at once: they zoom and turn
    if (gestureMode === 'drag-fold' || gestureMode === 'crease-rub') {
      activePointers.delete(e.pointerId);
      steadyFingers.set(e.pointerId, { x, y, at: handAt });
      return true;
    }
    if (dragMoved || (gestureMode !== 'hand-pending' && gestureMode !== 'orbit') || !onShownSheet(() => findHandGrab(x, y, w, h))) return false;
    const [[first, at]] = activePointers;
    activePointers.delete(first);
    steadyFingers.set(first, { ...at, at: handAt });
    twoFingerTap = null;
    clearInteractiveDraft();
    gestureMode = 'none';
    return false;
  }

  /** A resting finger may slip a little. Setting out together with the other one, it zooms after all. */
  function moveSteadyFinger(e, x, y, w, h) {
    const f = steadyFingers.get(e.pointerId);
    if (activePointers.size !== 1 || handAt - Math.max(f.at, pressedAt) > 450 || Math.hypot(x - f.x, y - f.y) < 18) return;
    steadyFingers.delete(e.pointerId);
    activePointers.set(e.pointerId, { x, y });
    beginTwoFingers(w, h);
  }

  canvas.addEventListener('pointerdown', (e) => {
    ctxPlaces = null;
    pointWith(e);
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore uncapturable pointer */ }
    clearTimeout(lateMove);
    handRest = null;
    finishSettleNow();
    const { x, y, w, h } = getCanvasCoords(e);
    if (activePointers.size === 0) {
      hadDraftBeforeGesture = hasActiveInteractiveDraft();
      twoFingerTap = null;
    }
    activePointers.set(e.pointerId, { x, y });
    if (onlySteadies(e, x, y, w, h)) return;
    state.targetCamera = null;
    dragStartButton = e.button;

    if (activePointers.size === 2) {
      beginTwoFingers(w, h);
      return;
    }

    if (activePointers.size > 2) {
      if (twoFingerTap) {
        twoFingerTap.maxPointers = activePointers.size;
        twoFingerTap.moved = true;
      }
      state.unfoldHold = null;
      return;
    }

    dragMoved = false;
    looking = gliding = null;
    dragStartX = dragLastX = x;
    dragStartY = dragLastY = y;
    pressedAt = handAt;
    handTrail = [{ x, y, t: handAt }];

    // Right-click or Middle-click drag ALWAYS orbits 3D camera; quick Right-click unfolds!
    if (e.button === 1 || e.button === 2) {
      gestureMode = 'orbit';
      return;
    }

    if (state.mode === 'free') {
      dismissCoachMark();
      // What turns by itself is stopped by the hand that touches it, and is turned by it from there on
      if (state.autoOrbit) {
        keepLooking();
        gestureMode = 'orbit';
        handTurn = turnFromHere();
        canvas.style.cursor = 'grabbing';
        return;
      }
    } else if (state.autoOrbit) leaveCamPreset();

    // Following along: the paper that moves in this step goes with the hand
    if (state.mode === 'library' && state.practice.active && lastCam && state.practice.animatingTo === null) {
      const pull = findPracticePull(x, y, w, h), line = guideBeside(x, y, w, h);
      if (pull || line || pickFrontMostFaceAt(x, y)) {
        if (state.practice.returning) {
          state.practice.returning = false;
          state.playPos = state.practice.stepIdx;
        }
        practiceHeld = { pull, line, isTold: false };
        gestureMode = 'practice-held';
        return;
      }
    }

    // The finished fortune teller, or the fan, is played with where it lies
    if (state.mode === 'library' && lastCam && (holdMouth(x, y, w, h) || holdPleats(x, y, w, h))) {
      gestureMode = 'mouth';
      return;
    }

    // Scissors: they can set out anywhere (even off the paper, like real ones)
    const isRound = state.mode === 'free' && onShownSheet(() => isBlownUp() || !!toyOf(state.compiledPlanar));
    if (state.mode === 'free' && state.freeInteractMode === 'cut' && !isRound && lastCam && state.compiledPlanar) {
      foldWhatIsShown();
      if (takeScissors(x, y, w, h)) {
        gestureMode = 'cut';
        moveScissors(x, y, w, h, e);
        updateFreeBanner();
        return;
      }
    }

    // Fold by hand: pinch an edge/corner to fold, rub a ridge to crease it, push the middle to turn the paper
    if (state.mode === 'free' && (isHandMode() || isRound) && lastCam && state.compiledPlanar) {
      fanWait = null;
      if (holdMouth(x, y, w, h) || holdPleats(x, y, w, h)) {
        gestureMode = 'mouth';
        return;
      }
      const item = fanItemAt(x, y, w, h);
      if (item?.n === 'more') {
        const { grab, units, next } = state.sheetFan;
        openSheetFan(grab, units, true, next);
        paperAudio.snapTick();
        triggerHaptic(5);
        return;
      }
      if (item) {
        foldWhatIsShown();
        gestureMode = 'hand-pending';
        handPending = { grab: grabFromFan(item.n), item, ridges: [], sx: x, sy: y, forceAll: item.n === 'all' };
        state.sheetFan.hover = item.n;
        canvas.style.cursor = 'grabbing';
        updateFreeBanner();
        return;
      }
      let grab = onShownSheet(() => findHandGrab(x, y, w, h));
      if (tryStartPull3D(x, y, grab)) return;
      if (grab) foldWhatIsShown();
      const ridges = ridgesNear(getSpringyRidges(w, h), x, y, withFinger() ? 34 : 24);
      const chosen = preferPicked(grab);
      if (chosen && chosen !== 'all') grab = chosen;
      const all = chosen ? chosen === 'all' : state.handTakesPile && !!grab?.face && isStackedGrabPoint(grab.pt, grab.snap) && !isOnePieceAt(grab.pt);
      if (grab || ridges.length) {
        gestureMode = 'hand-pending';
        handPending = { grab, ridges: chosen ? [] : ridges, sx: x, sy: y, forceAll: all, chosen };
        if (grab?.face) lookAtFoldOf(grab);
        if (grab && !chosen && !all) maybeArmStackHold(e, x, y, grab.pt, grab.snap, grab);
        canvas.style.cursor = grab ? 'grabbing' : 'pointer';
        return;
      }
      closeSheetFan();
      gestureMode = 'orbit';
      handTurn = turnFromHere();
      // (A finger that only rests on the paper holds it, it does not open anything)
      if (handTurn.looks) canvas.style.cursor = 'grabbing';
      else if (pickFrontMostFaceAt(x, y)) canvas.style.cursor = 'move';
      else {
        handTurn.beside = canTurnFromBeside();
        if (handTurn.beside) canvas.style.cursor = 'grabbing';
      }
      return;
    }

    // Along a line: the buttons on the paper and the handle to pull it open come first, then rubbing a crease, folding along an old one, drawing
    if (state.mode === 'free' && isLineMode() && lastCam && state.compiledPlanar) {
      creaseRefoldPending = null;
      creaseRubPending = null;
      foldWhatIsShown();

      // 0a. Hit-test on-paper 3D Pull / Open Pocket / Boat Hull handle
      if (tryStartPull3D(x, y)) return;

      // 0b. Hit-test on-paper 1-tap action pills first
      if (state.pickP1 && state.pickP2 && Array.isArray(lastCam.actionPillRects) && lastCam.actionPillRects.length > 0) {
        const pad = withFinger() ? 6 : 2;
        for (const pill of lastCam.actionPillRects) {
          if (x >= pill.x - pad && x <= pill.x + pill.w + pad && y >= pill.y - pad && y <= pill.y + pill.h + pad) {
            pendingActionPill = pill;
            gestureMode = 'action-pill';
            return;
          }
        }
      }

      if (!state.pickP1 && !state.pickP2) {
        // 1a. Arm tactile fingernail crease-rubbing if pressing near an active unpressed springback ridge!
        if (state.unpressedSpringback && state.paperPhysics) {
          try {
            const spFrame = state.unpressedSpringback.compiled.evaluate(1, { progress: 1, bend: false });
            const spGuides = spFrame?.guides || [];
            const scrSegs = [];
            for (const g of spGuides) {
              if (!g?.p1 || !g?.p2) continue;
              const cl = clipCreaseToPaper(g, spFrame.faces) || g;
              const c1 = worldToCamera(cl.p1, lastCam);
              const c2 = worldToCamera(cl.p2, lastCam);
              if (c1.z <= 0.1 || c2.z <= 0.1) continue;
              const s1 = projectPoint(c1, w, h);
              const s2 = projectPoint(c2, w, h);
              const len = Math.hypot(s2.x - s1.x, s2.y - s1.y);
              if (len < 12) continue;
              const ux = (s2.x - s1.x) / len, uy = (s2.y - s1.y) / len;
              const proj = Math.max(0, Math.min(len, (x - s1.x) * ux + (y - s1.y) * uy));
              const d = Math.hypot(x - (s1.x + ux * proj), y - (s1.y + uy * proj));
              if (d <= (withFinger() ? 32 : 24)) {
                scrSegs.push({ s1, s2, ux, uy, len });
              }
            }
            if (scrSegs.length > 0) {
              creaseRubPending = { segs: scrSegs, lastX: x, lastY: y, alongDist: 0 };
            }
          } catch { /* ignore */ }
        }
      }

      // 1b. Check if this press is the 2nd tap of a Double-Tap on a multi-layer fold!
      if (lastLineTapFold && handAt - lastLineTapFold.time < 430) {
        const nearScreen = Math.hypot(x - lastLineTapFold.sx, y - lastLineTapFold.sy) < (withFinger() ? 76 : 56);
        let sameSideTap = false;
        if (!nearScreen) {
          const surfTap = raycastPaperSurface(x, y, w, h, lastLineTapFold.surfNormal, lastLineTapFold.p1);
          if (surfTap?.pt) {
            const nrm = computeLinePlaneNormal(lastLineTapFold.p1, lastLineTapFold.p2, lastLineTapFold.surfNormal);
            const d = dot(sub(surfTap.pt, lastLineTapFold.p1), nrm);
            sameSideTap = (d * lastLineTapFold.side > 0.03) && Math.hypot(x - lastLineTapFold.sx, y - lastLineTapFold.sy) < 160;
          }
        }
        if (nearScreen || sameSideTap) {
          gestureMode = 'line-double-tap';
          return;
        }
        lastLineTapFold = null;
      } else {
        lastLineTapFold = null;
      }

      state.lineRefAngle = lineRefAngleFor();

      // 2. When a fold line (pickP1 -> pickP2) is already drawn:
      if (state.pickP1 && state.pickP2) {
        const s1 = projectPoint(worldToCamera(state.pickP1, lastCam), w, h);
        const s2 = projectPoint(worldToCamera(state.pickP2, lastCam), w, h);
        const d1 = Math.hypot(x - s1.x, y - s1.y);
        const d2 = Math.hypot(x - s2.x, y - s2.y);
        const handleRad = withFinger() ? 32 : 22;
        if (d1 < handleRad || d2 < handleRad) {
          // Dragging an endpoint handle fine-tunes the drawn line!
          if (d1 < d2) state.pickP1 = state.pickP2;
          state.pickP2 = null;
          state.hoverSide = 0;
          gestureMode = 'line-draw';
          state.lineDrawing = true;
          lineDrawHadP1 = true;
          applyLineEnd(resolveLinePoint(x, y, w, h, state.pickP1, !!e.altKey));
          updateFreeBanner();
          return;
        }

        const startRes = resolveLinePoint(x, y, w, h, null, !!e.altKey);
        const onPaper = startRes.snap || startRes.onSurface || (startRes.raw && pointDistToPaper(startRes.raw) < 0.06);
        if (onPaper) {
          // Tap = 1-sheet fold (or single sheet); Hold on multi-layer side = All Layers; Hold on 1-layer = Angle Scrub!
          gestureMode = 'line-ready-tap';
          lineReadyHold = { startRes, forceAllLayers: false };
          clearAngleHoldTimer();
          let armedStackOnLine = false;
          if (toolLayerScope() === 'all' && startRes.pt) {
            const nrm = computeLinePlaneNormal(state.pickP1, state.pickP2, state.pickSurfaceNormal);
            const d = dot(sub(startRes.pt, state.pickP1), nrm);
            if (Math.abs(d) > 0.025) {
              const sides = getCurrentLineSides();
              const sInfo = d > 0 ? sides?.pos : sides?.neg;
              if (sInfo && sInfo.layerCount >= 2 && sInfo.canSingle) {
                state.stackHold = {
                  pointerId: e.pointerId,
                  startTime: performance.now(),
                  sx: x,
                  sy: y,
                  curX: x,
                  curY: y,
                  progress: 0,
                  triggered: false,
                  forLineTap: true,
                };
                armedStackOnLine = true;
              }
            }
          }
          if (!armedStackOnLine && state.freeTool !== 'precrease') {
            angleHoldTimer = setTimeout(() => enterLineAngleScrub(x, y, w, h), 240);
          }
          return;
        }
        // Pressing outside the paper falls through to 'orbit'
      } else {
        // 3. Drawing the crease line (drag in one stroke OR tap two endpoints OR 1-tap refold an existing 3D pre-crease!)
        const hadP1 = !!state.pickP1;
        const res = resolveLinePoint(x, y, w, h, state.pickP1, !!e.altKey);
        const onPaper = res.snap || res.onSurface || (res.raw && pointDistToPaper(res.raw) < 0.06);
        const isHubSnap = res.snap && (res.snap.kind === 'vertex' || res.snap.kind === 'center');
        if (!hadP1 && !isHubSnap) {
          const crHit = state.hoveredFlatCrease || pick3DCreaseAtPoint(x, y, evaluateAtPos(state.playPos), lastCam, w, h, withFinger() ? 16 : 11, { onlyUnfolded: true });
          if (crHit && crHit.seg3d) {
            creaseRefoldPending = { hit: crHit, shiftKey: !!e.shiftKey };
          }
        }
        if (hadP1 || onPaper) {
          gestureMode = 'line-draw';
          state.lineDrawing = true;
          state.hoverCorner = null;
          lineDrawHadP1 = hadP1;
          if (!hadP1) {
            state.pickP1 = res.pt;
            state.pickSurfaceNormal = res.surfaceNormal || v3(0, 0, 1);
            state.lastSnapId = '';
            if (res.snap) { paperAudio.snapTick(); triggerHaptic(4); }
            applyLineEnd({ pt: res.pt, snap: res.snap, key: res.key, label: res.label, edge: res.edge, bisector: null, angleDeg: null });
            if (!creaseRefoldPending && !creaseRubPending) {
              maybeArmTouchUnfoldHold(e, x, y);
            }
          } else {
            applyLineEnd(res);
          }
          updateFreeBanner();
          return;
        }
      }
    }

    // Beside the paper, and in the library: a drag turns the view
    gestureMode = 'orbit';
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // A phone hands a touch just beside a button over to that button, unless what the finger is on can be pressed as well
  canvas.addEventListener('click', () => {});

  // A double click brings that spot close or shows the whole sheet again (not where clicks draw lines)
  canvas.addEventListener('dblclick', (e) => {
    if (state.mode === 'free' && isLineMode()) return;
    const { x, y, w, h } = getCanvasCoords(e);
    if (state.mode === 'free' && isHandMode() && ridgesNear(getSpringyRidges(w, h), x, y, 24).length) return; // those clicks pressed a crease
    closeSheetFan();
    lookCloser(x, y, w, h);
  });

  canvas.addEventListener('pointerleave', () => {
    if (!sheetMove) state.turnHint = null;
    state.hoverEdge = null;
    state.hoverCorner = null;
    fanWait = null;
    if (state.sheetFan) {
      state.sheetFan.hover = null;
      state.sheetFan.leftAt ||= performance.now();
    }
  });

  // Letting go, a hand slips a little: while something is being placed, the paper follows small
  // moves out of rest a moment later, so the fold (line, cut, angle) stays the one that was shown.
  const PLACING = new Set(['drag-fold', 'line-draw', 'cut', 'line-angle-scrub']);
  const SLIPS = { touch: { slack: 2.5, room: 13, wait: 90 }, pen: { slack: 2.5, room: 8, wait: 70 }, mouse: { slack: 2, room: 6, wait: 60 } };
  let handRest = null, lateMove = 0;

  /** The hand moved (or, without `e`, a moment went by): take along what it is placing. */
  function placeByHand(e, at) {
    clearTimeout(lateMove);
    if (!handRest) return;
    const now = e ? handAt : performance.now(), { slip } = handRest;
    const show = trackHandRest(handRest, e && { ...at, t: now, e }, now, slip);
    if (handRest.held.length) lateMove = setTimeout(placeByHand, Math.max(1, handRest.held[0].t + slip.wait - performance.now() + 1));
    if (show && PLACING.has(gestureMode)) followPointer(show.e);
  }

  /** Where the hand let go: after a slip, the place where it had come to rest. */
  function letGoAt(at) {
    const rest = PLACING.has(gestureMode) ? handRest : null;
    clearTimeout(lateMove);
    handRest = null;
    if (!rest) return at;
    trackHandRest(rest, { ...at, t: handAt }, handAt, rest.slip);
    return rest.shown[rest.shown.length - 1];
  }

  canvas.addEventListener('pointermove', (e) => {
    pointWith(e);
    const { x, y, w, h } = getCanvasCoords(e);
    if (steadyFingers.has(e.pointerId)) {
      moveSteadyFinger(e, x, y, w, h);
      return;
    }
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x, y });
      if (activePointers.size > 1) handTrail = [];
      else if (handTrail.length && handAt - handTrail[0].t < 720) handTrail.push({ x, y, t: handAt });
    }
    if (!PLACING.has(gestureMode)) {
      handRest = null;
      followPointer(e);
    } else if (handRest) placeByHand(e, { x, y });
    else {
      handRest = { shown: [{ x, y, t: handAt }], held: [], slip: SLIPS[e.pointerType] || SLIPS.mouse };
      followPointer(e);
    }
  });

  function followPointer(e) {
    const { x, y, w, h } = getCanvasCoords(e);
    if (state.unfoldHold && e.pointerId === state.unfoldHold.pointerId) {
      if (Math.hypot(x - state.unfoldHold.sx, y - state.unfoldHold.sy) > 11) {
        state.unfoldHold = null;
      } else {
        state.unfoldHold.curX = x;
        state.unfoldHold.curY = y;
      }
    }
    if (state.stackHold && e.pointerId === state.stackHold.pointerId && !state.stackHold.triggered) {
      if (Math.hypot(x - state.stackHold.sx, y - state.stackHold.sy) > 11) {
        state.stackHold = null;
      } else {
        const sh = state.stackHold;
        // Lifting a flap slowly is not a hold: only a finger resting in one place counts
        if (gestureMode === 'hand-pending' && Math.hypot(x - (sh.restX ?? sh.sx), y - (sh.restY ?? sh.sy)) > 2.5) {
          sh.restX = x; sh.restY = y;
          sh.startTime = performance.now();
          sh.frames = 0;
          sh.progress = 0;
        }
        sh.curX = x;
        sh.curY = y;
      }
    }
    if (gestureMode === 'unfold-hold-done') {
      if (rubbedOn) bringsCorner(e, x, y, w, h);
      return;
    }

    // 1. Two-finger pinch zoom & orbit (deadzone-guarded so 2-finger tap unfolds without camera jitter)
    if (gestureMode === 'pinch' && activePointers.size >= 2) {
      const pts = Array.from(activePointers.values());
      const curDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const distDelta = Math.abs(curDist - pinchStartDist);
      let maxFingerMove = 0;
      if (twoFingerTap) {
        for (const [pid, pos] of activePointers.entries()) {
          const st = twoFingerTap.starts.get(pid);
          if (st) maxFingerMove = Math.max(maxFingerMove, Math.hypot(pos.x - st.x, pos.y - st.y));
        }
        if (maxFingerMove > 16 || distDelta > 14) {
          twoFingerTap.moved = true;
        }
      }
      if (sheetMove) movePinch(pts[0], pts[1], w, h);
      return;
    }

    // 1b. Holding an on-paper 1-tap action pill
    if (gestureMode === 'action-pill') {
      if (Math.hypot(x - dragStartX, y - dragStartY) > 12) dragMoved = true;
      return;
    }

    // 1d. Hand mode: a touch on an edge or ridge turns into lifting the paper or rubbing the crease
    if (gestureMode === 'hand-pending' && handPending) {
      commitHandPending(e, x, y, w, h);
      return;
    }
    if (gestureMode === 'crease-rub' && state.creaseRub) {
      if (!liftsFromRidge(e, x, y, w, h)) rubCreaseTo(x, y);
      return;
    }

    // 2. Direct Drag-to-Fold live 3D folding!
    if (gestureMode === 'drag-fold' && state.dragFoldActive) {
      state.dragShiftFlip = !!e.shiftKey;
      state.dragAltFree = !!e.altKey;
      if (Math.hypot(x - dragStartX, y - dragStartY) > 6) dragMoved = true;
      const hold = underFinger(x, y);
      state.dragFinger = { x, y };
      const dtMove = Math.max(4, handAt - state.dragMovedAt);
      const prev = state.dragPointer || { x, y };
      const speedPx = (Math.hypot(hold.x - prev.x, hold.y - prev.y) / dtMove) * 1000;
      state.dragSpeedTarget = Math.max(0, Math.min(1, speedPx / 1300));
      state.dragPace += (speedPx / 1000 - state.dragPace) * (1 - Math.exp(-dtMove / 40));
      state.dragMovedAt = handAt;
      state.dragLastMoveT = performance.now();
      state.dragClock = handAt;
      state.dragStill = trackStillness(state.dragStill, hold.x, hold.y, handAt, withFinger() ? 6 : 4);
      if (state.dragBackOff && Math.hypot(hold.x - state.dragBackOff.x, hold.y - state.dragBackOff.y) > (withFinger() ? 10 : 7)) state.dragBackOff = null;
      updateDirectDragFold(hold.x, hold.y, w, h);
      if (opensByPullingOff(x, y)) return;
      noteLanding(handAt);
      updateFreeBanner();
      return;
    }

    // 2a-pull. Live interactive 3D Pull / Open Pocket / Boat Hull dragging on paper!
    if (gestureMode === 'mouth') {
      dropLostToy();
      if (state.mouth?.held) pullMouth(x, y);
      else if (state.pleat?.held) pullPleats(x, y);
      return;
    }

    if (gestureMode === 'pull-3d' && state.pull3DActive) {
      const d = Math.hypot(x - dragStartX, y - dragStartY);
      const { pull3DGrab: grab } = state;
      if (grab) {
        if (d <= 7) return;
        state.pull3DGrab = null;
        if (pullsOverPaper(grab, x, y, w, h)) {
          paperAudio.stopRustle();
          clearInteractiveDraft();
          gestureMode = 'hand-pending';
          handPending = { grab, ridges: [], sx: dragStartX, sy: dragStartY, forceAll: false };
          canvas.style.cursor = 'grabbing';
          followPointer(e);
          return;
        }
      }
      if (d > 6) dragMoved = true;
      state.pull3DProgress = Math.max(0.04, Math.min(1.0, d / (withFinger() ? 110 : 135)));
      paperAudio.rustle(Math.min(1, d / 120));
      updateFreeBanner();
      return;
    }

    // 2a-scrub. Live Hold-and-Slide 3D Partial Angle sculpting (15°..180°)
    if (gestureMode === 'line-angle-scrub' && state.angleScrubActive) {
      dragMoved = true;
      updateLineAngleScrub(x, y);
      return;
    }

    // 2a-0. Pressing on paper while a line is already drawn: dragging redraws (or draws 2nd Pleat/Crimp line!)
    if (gestureMode === 'line-ready-tap') {
      const redrawThr = withFinger() ? 13 : 9;
      if (Math.hypot(x - dragStartX, y - dragStartY) > redrawThr && lineReadyHold?.startRes?.pt) {
        clearAngleHoldTimer();
        state.stackHold = null;
        dragMoved = true;
        gestureMode = 'line-draw';
        state.lineDrawing = true;
        lineDrawHadP1 = false;
        if (state.freeTool === 'pleat' && state.pickP1 && state.pickP2 && !state.pleatFirstLine) {
          state.pleatFirstLine = {
            p1: v3(state.pickP1.x, state.pickP1.y, state.pickP1.z || 0),
            p2: v3(state.pickP2.x, state.pickP2.y, state.pickP2.z || 0),
            surfaceNormal: state.pickSurfaceNormal,
          };
        }
        state.pickP1 = lineReadyHold.startRes.pt;
        state.pickSurfaceNormal = lineReadyHold.startRes.surfaceNormal || v3(0, 0, 1);
        state.pickP2 = null;
        state.hoverSide = 0;
        state.lastSnapId = '';
        lineReadyHold = null;
        applyLineEnd(resolveLinePoint(x, y, w, h, state.pickP1, !!e.altKey));
        updateFreeBanner();
      }
      return;
    }

    if (gestureMode === 'line-double-tap') {
      if (Math.hypot(x - dragStartX, y - dragStartY) > (withFinger() ? 18 : 12)) dragMoved = true;
      return;
    }

    // 2a. Drawing a Line Fold crease (or rubbing along an unpressed springback ridge!)
    if (gestureMode === 'line-draw' && state.lineDrawing) {
      if (Math.hypot(x - dragStartX, y - dragStartY) > 6) {
        dragMoved = true;
        creaseRefoldPending = null;
      }
      if (creaseRubPending && state.unpressedSpringback) {
        const dx = x - creaseRubPending.lastX;
        const dy = y - creaseRubPending.lastY;
        creaseRubPending.lastX = x;
        creaseRubPending.lastY = y;
        let nearAny = false;
        let maxAlong = 0;
        for (const sg of creaseRubPending.segs) {
          const proj = Math.max(0, Math.min(sg.len, (x - sg.s1.x) * sg.ux + (y - sg.s1.y) * sg.uy));
          const perp = Math.hypot(x - (sg.s1.x + sg.ux * proj), y - (sg.s1.y + sg.uy * proj));
          if (perp <= (withFinger() ? 34 : 26)) {
            nearAny = true;
            maxAlong = Math.max(maxAlong, Math.abs(dx * sg.ux + dy * sg.uy));
          }
        }
        if (!nearAny) {
          creaseRubPending = null;
        } else {
          creaseRubPending.alongDist += maxAlong;
          if (creaseRubPending.alongDist >= (withFinger() ? 26 : 32)) {
            creaseRubPending = null;
            state.lineDrawing = false;
            clearInteractiveDraft();
            gestureMode = 'unfold-hold-done';
            pressUnpressedCrease();
            return;
          }
        }
      }
      if (dragMoved || lineDrawHadP1) applyLineEnd(resolveLinePoint(x, y, w, h, state.pickP1, !!e.altKey));
      updateFreeBanner();
      return;
    }

    // 2b. Scissors line
    if (gestureMode === 'cut' && state.cut) {
      if (Math.hypot(x - dragStartX, y - dragStartY) > 6) dragMoved = true;
      moveScissors(x, y, w, h, e);
      return;
    }

    // 2c. Following along: the hand carries the paper it holds, traces the dashed line, or is told where to take hold
    if (gestureMode === 'practice-held' && practiceHeld && state.practice.active) {
      const dx = x - dragStartX, dy = y - dragStartY, far = Math.hypot(dx, dy);
      if (far > 6) dragMoved = true;
      if (far <= 8 || practiceHeld.isTold) return;
      // (it may set out askew and only then turn the way it means)
      const angleOff = (q) => Math.min(handAngleBetween(dx, dy, q.far.x, q.far.y), handAngleBetween(dx, dy, q.setOut.x, q.setOut.y));
      const { pull: held, line } = practiceHeld, ways = held ? held.ways || [held] : [];
      const pull = ways.length ? ways.reduce((a, b) => (angleOff(b) < angleOff(a) - 1 ? b : a)) : null;
      const intent = practiceIntent(dx, dy, line, pull && angleOff(pull));
      if (intent === 'carry') {
        practiceHeld = null;
        gestureMode = 'practice-pull';
        state.practice.strokeStart = null;
        state.practice.strokeEnd = null;
        state.practice.pull = { ...pull, ways };
        canvas.style.cursor = 'grabbing';
        paperAudio.pickup();
        paperAudio.startRustle();
        triggerHaptic(6);
        movePracticePull(x, y, w, h);
        return;
      }
      // (where no paper is seen to move in a step, any stroke over it does)
      const isTraced = intent === 'trace' || !state.practice.cornerHint;
      state.practice.strokeStart = isTraced ? { x: dragStartX, y: dragStartY } : null;
      state.practice.strokeEnd = isTraced ? { x, y } : null;
      if (!isTraced && far > 24) {
        practiceHeld.isTold = true;
        callToHint(w, h);
      }
      return;
    }
    if (gestureMode === 'practice-pull' && state.practice.pull) {
      movePracticePull(x, y, w, h);
      return;
    }

    if (gestureMode === 'sheet-turn' && sheetMove) {
      moveMatTurn(x, y, w, h);
      return;
    }

    // 3. Camera Orbit drag
    if (gestureMode === 'orbit' && activePointers.size === 1) {
      const far = Math.hypot(x - dragStartX, y - dragStartY);
      if (handTurn?.looks && !dragMoved) {
        if (far < (e.pointerType === 'mouse' ? 4 : 8)) return;
        [dragLastX, dragLastY, handTurn.at] = [x, y, handAt];
        dragMoved = true;
      } else if (handTurn && !dragMoved) {
        if (far < (e.pointerType === 'mouse' ? 8 : 12)) return; // too little to tell what the hand is up to
        if (handTurn.beside && startMatTurn(dragStartX, dragStartY, x, y, w, h)) {
          handTurn = null;
          dragMoved = true;
          gestureMode = 'sheet-turn';
          return;
        }
        const ms = handAt - handTurn.at;
        const flap = flapOpenedBy(dragStartX, dragStartY, x, y, w, h, ms);
        if (flap && far < 22 && flap.askew >= 28) return; // not clear yet
        const opens = flap?.askew < 32, beside = opens || e.pointerType === 'mouse' ? null : grabBeside(dragStartX, dragStartY, x, y, ms, w, h);
        if (beside && far < 22 && beside.askew >= 35 && beside.askew < 60) return; // nor yet
        const grab = opens ? flap : beside?.askew < 50 ? beside.grab : null;
        if (grab) {
          handTurn = null;
          state.unfoldHold = null;
          dragMoved = true;
          liftPaper({ grab, beside, sx: dragStartX, sy: dragStartY }, false, e, x, y, w, h);
          return;
        }
        dragLastX = x;
        dragLastY = y;
        handTurn.at = handAt;
        state.turnHint = null; // the view tilts, the sheet stays as it lies
      }
      const dx = x - dragLastX;
      const dy = y - dragLastY;
      if (far > 6) dragMoved = true;
      if (dragMoved) {
        lookAround(dx, dy);
        if (handTurn?.looks) keepLooking(); else leaveCamPreset();
      }
      if (handTurn) {
        const ms = Math.max(4, handAt - handTurn.at);
        const k = Math.min(1, ms / 40);
        handTurn.vx += (dx / ms - handTurn.vx) * k;
        handTurn.vy += (dy / ms - handTurn.vy) * k;
        handTurn.at = handAt;
      }
      dragLastX = x;
      dragLastY = y;
      return;
    }

    if (activePointers.size === 0 && state.mode === 'library' && lastCam) canvas.style.cursor = toyHere() && isPaperAt(x, y) ? 'grab' : '';

    // 4. Desktop hover feedback when idle in Free Studio
    if (activePointers.size === 0 && state.mode === 'free' && !state.playing && lastCam) {
      const surf = raycastPaperSurface(x, y, w, h, state.pickSurfaceNormal, state.pickP1);
      const worldPt = surf ? surf.pt : null;
      const lineCapable = isLineMode();

      // Check hover over on-paper 3D Pull Handle first
      const phRect = (!state.pickP1 && lastCam.pullHandleRect) ? lastCam.pullHandleRect : null;
      const overPullHandle = !!(phRect && x >= phRect.x && x <= phRect.x + phRect.w && y >= phRect.y && y <= phRect.y + phRect.h);
      state.pull3DHovered = overPullHandle;
      if (overPullHandle) {
        state.hoverCorner = null;
        state.hoveredFlatCrease = null;
        state.hoveredSnap = null;
        canvas.style.cursor = 'grab';
        return;
      }

      if (isHandMode()) onShownSheet(() => {
        const grab = findHandGrab(x, y, w, h);
        const onRidge = ridgesNear(getSpringyRidges(w, h), x, y, 14).length > 0;
        const had = !!(state.hoverCorner || state.hoverEdge);
        state.hoveredSnap = null;
        state.hoveredFlatCrease = null;
        state.hoverWorld = null;
        state.hoverSide = 0;
        const onHandle = hoverSheetFan(x, y, w, h, onRidge ? null : grab);
        state.hoverCorner = grab?.snap && !onHandle ? computeHoverCorner(grab.snap, x, y) : null;
        state.hoverEdge = grab?.edge && !onRidge && !onHandle ? describeHoverEdge(grab) : null;
        const onPaper = !!pickFrontMostFaceAt(x, y);
        state.turnHint = grab || onRidge || onHandle || onPaper ? null : turnHintAt(x, y, w, h);
        canvas.style.cursor = onHandle || grab ? 'grab' : onRidge ? 'pointer' : isLookedAt() ? 'grab' : onPaper ? 'move' : state.turnHint ? 'grab' : '';
        if (had !== !!grab) updateFreeBanner();
      }); else if (lineCapable && !state.pickP2) {
        state.hoverCorner = null;
        if (!state.pickP1) {
          state.lineRefAngle = lineRefAngleFor();
          const res = resolveLinePoint(x, y, w, h, null, !!e.altKey);
          applyLineEnd(res);
          // Detect refoldable flat 3D pre-crease / unfolded scar when not snapped to a corner vertex or center hub
          let flatHit = null;
          const isHubSnap = res.snap && (res.snap.kind === 'vertex' || res.snap.kind === 'center');
          if (!isHubSnap && !withFinger()) {
            flatHit = pick3DCreaseAtPoint(x, y, evaluateAtPos(state.playPos), lastCam, w, h, 11, { onlyUnfolded: true });
          }
          state.hoveredFlatCrease = flatHit;
          if (flatHit) {
            state.hoveredSnap = null;
            state.activeLineEdge = null;
          }
          canvas.style.cursor = flatHit
            ? 'pointer'
            : ((res.snap || res.onSurface || (res.raw && pointDistToPaper(res.raw) < 0.06)) ? 'crosshair' : '');
          state.hoverSide = 0;
        } else {
          state.hoveredFlatCrease = null;
          state.lineRefAngle = lineRefAngleFor();
          const res = resolveLinePoint(x, y, w, h, state.pickP1, !!e.altKey);
          applyLineEnd(res);
          canvas.style.cursor = (res.snap || res.onSurface || (res.raw && pointDistToPaper(res.raw) < 0.06) || state.pickP1) ? 'crosshair' : '';
          state.hoverSide = 0;
          if (state.pickP1) updateFreeBanner();
        }
      } else if (lineCapable && state.pickP1 && state.pickP2) {
        state.hoverCorner = null;
        state.hoveredFlatCrease = null;
        state.hoveredSnap = null;
        state.activeLineEdge = null;
        state.activeBisector = null;
        state.hoverWorld = worldPt ? v3(worldPt.x, worldPt.y, worldPt.z || 0) : null;
        let overPill = null;
        if (Array.isArray(lastCam.actionPillRects)) {
          for (const pill of lastCam.actionPillRects) {
            if (x >= pill.x && x <= pill.x + pill.w && y >= pill.y && y <= pill.y + pill.h) {
              overPill = pill;
              break;
            }
          }
        }
        lineHoverAt = { x, y, w, h, pill: overPill };
        if (overPill) {
          state.hoverSide = overPill.side;
          canvas.style.cursor = 'pointer';
        } else {
          const s1 = projectPoint(worldToCamera(state.pickP1, lastCam), w, h);
          const s2 = projectPoint(worldToCamera(state.pickP2, lastCam), w, h);
          const overHandle = Math.hypot(x - s1.x, y - s1.y) < 18 || Math.hypot(x - s2.x, y - s2.y) < 18;
          if (overHandle) {
            state.hoverSide = 0;
            canvas.style.cursor = 'grab';
          } else if (state.hoverWorld && pointDistToPaper(state.hoverWorld) < 0.45) {
            const nrm = computeLinePlaneNormal(state.pickP1, state.pickP2, state.pickSurfaceNormal);
            const d = dot(sub(state.hoverWorld, state.pickP1), nrm);
            const side = Math.abs(d) > 0.03 ? (d > 0 ? 1 : -1) : 0;
            const sides = side ? getCurrentLineSides() : null;
            const hasArea = side > 0 ? (sides?.pos?.area || 0) > 2e-4 : side < 0 ? (sides?.neg?.area || 0) > 2e-4 : false;
            state.hoverSide = hasArea ? side : 0;
            canvas.style.cursor = hasArea ? 'pointer' : '';
          } else {
            state.hoverSide = 0;
            canvas.style.cursor = '';
          }
        }
      } else {
        state.hoveredFlatCrease = null;
        const snap = findNearestSnap(x, y, w, h, 26, null, true, false);
        state.hoveredSnap = snap;
        state.hoverCorner = null;
        canvas.style.cursor = 'crosshair';
        state.hoverWorld = snap ? v3(snap.x, snap.y, snap.z || 0) : (worldPt ? v3(worldPt.x, worldPt.y, worldPt.z || 0) : null);
        state.hoverSide = 0;
      }
    }

    // Bidirectional 3D -> 2D CP crease highlight when browsing/orbiting
    if (state.mode === 'library' && !gestureMode && state.showCP && lastCam && !isMobileViewport()) {
      const nowMs = performance.now();
      if (nowMs - state.last3DCreaseHoverMs > 60) {
        state.last3DCreaseHoverMs = nowMs;
        const seen = evaluateAtPos(state.playPos), hit = pick3DCreaseAtPoint(x, y, { ...seen, creases: creasePatternOf(seen) }, lastCam, w, h, 11);
        state.highlightedCrease = hit ? hit.crease : null;
      }
    }
  }

  function handleLineTapAt(x, y, w, h, forceAllFromHold = false) {
    if (!state.pickP1 || !state.pickP2 || !lastCam || !state.compiledPlanar) return;
    const surf = raycastPaperSurface(x, y, w, h, state.pickSurfaceNormal, state.pickP1);
    if (!surf || !surf.pt) return;
    const pt = surf.pt;
    if (pointDistToPaper(pt) > 0.48) {
      // Tapping far outside the sheet clears the draft line cleanly
      clearInteractiveDraft();
      updateFreeBanner();
      return;
    }
    const nrm = computeLinePlaneNormal(state.pickP1, state.pickP2, state.pickSurfaceNormal);
    const d = dot(sub(pt, state.pickP1), nrm);
    if (Math.abs(d) < 0.025) return;
    const side = d > 0 ? 1 : -1;
    const p1Copy = v3(state.pickP1.x, state.pickP1.y, state.pickP1.z || 0);
    const p2Copy = v3(state.pickP2.x, state.pickP2.y, state.pickP2.z || 0);
    const surfNormCopy = state.pickSurfaceNormal;
    const prevStepCount = state.freeSteps.length;
    // Unified multi-layer rule: short tap = 1 sheet (when separable in 'all' mode); hold or double-tap = All Layers!
    const useAll = !!forceAllFromHold;
    const res = executeLineSideFold(p1Copy, p2Copy, side, x, y, w, h, pt, { forceAllLayers: useAll, surfNormal: surfNormCopy });
    const isWholeStackSkill = state.freeTool === 'insideReverse' || state.freeTool === 'outsideReverse' || state.freeTool === 'sink' || state.freeTool === 'squash' || state.freeTool === 'swivel';
    if (!useAll && !isWholeStackSkill && res.sideInfo && res.sideInfo.layerCount >= 2) {
      lastLineTapFold = {
        time: handAt,
        sx: x,
        sy: y,
        p1: p1Copy,
        p2: p2Copy,
        surfNormal: surfNormCopy,
        side,
        layerCount: res.sideInfo.layerCount,
        stepCommitted: res.committed,
        prevStepCount,
      };
      if (res.committed && res.sideInfo.canSingle) {
        showToast(t('toastFoldedOneSheet', res.sideInfo.layerCount), 2200);
      }
    } else if (useAll && !isWholeStackSkill && res.committed && res.sideInfo && res.sideInfo.layerCount >= 2) {
      showToast(t('toastFoldedAllLayers', res.sideInfo.layerCount), 2000);
    }
  }

  const isAmidPaper = (pt, r) => Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6).every(a => isPointOnPaper(v3(pt.x + r * Math.cos(a), pt.y + r * Math.sin(a), 0)));
  /** How far to the right the hand has gone since it came down (what it took hold of may have been laid under it since). */
  const sweptBy = () => handTrail[handTrail.length - 1].x - handTrail[0].x;
  /** Did the finger come down only somewhere near what it took hold of? */
  const isBesideGrip = ({ dx, dy }) => Math.hypot(dx, dy) > (withFinger() ? 14 : 9);
  /** How far the flap in the hand has been opened. */
  const openedSoFar = () => (state.dragHingeActive ? 1 - state.dragProgress : state.dragProgress);

  /**
   * A hand in a hurry folds as well: it put the finger right on the rim of the paper, or on the end of a flap, and brought it
   * just to its place, where it stopped before it let go (`stopped`). Then any flap that has begun to open counts, any fold in
   * line with something and whatever was folded from the rim. But nobody takes aim in no time: a short push from amid the paper,
   * or from the face of a flap, turns the sheet over, whichever way it goes. So does one that goes on into the air, unless it
   * has thrown a flap open that was taken by its end, or the rim of the paper right across it.
   */
  function landsInFlight(w, h, stopped) {
    const { dragStart: S, dragPointer: at, dragTaken: took } = state, aims = stopped && tookAim(handTrail);
    if (!at || !took || state.dragInside || (isBesideGrip(took) && (!aims || letGoOnTheWay(handTrail, handAt)))) return false;
    if (state.dragReopened && !state.dragSlid && state.dragCancelZone) return true; // (it lies open, the hand flew on past that place)
    // (a tip on its way over goes over; an edge is where a hand that turns the sheet may come down as well)
    if (state.dragIsUnfold) return openedSoFar() > (stopped ? 0.3 : state.dragByEdge ? 0.74 : 0.5);
    const isInner = isAmidPaper(S, 0.04);
    if (!aims && isInner) return false;
    state.dragPace = 0; // (let go, the paper finds its place)
    updateDirectDragFold(at.x, at.y, w, h);
    const { landing } = state.dragPlaced || {};
    // (nobody puts a fold right in a hurry)
    return !!landing && (state.dragSnapped || (aims && !isInner)) && !state.dragIsUnfold && !state.dragSlid && (stopped || isAcrossPaper(S, landing));
  }

  /** Does this way lead over nearly all of the paper? */
  function isAcrossPaper(from, to) {
    const way = sub(to, from), along = state.compiledPlanar.finalState.faces.flatMap(f => f.pts.map(p => dot(p, way)));
    return dot(way, way) > 0.75 * (Math.max(...along) - Math.min(...along));
  }

  /**
   * A calm sweep to the side turns a plain sheet over. Where flaps lie there it does so, too, although the finger came down
   * beside the tip or the edge of one: if the hand was still on its way when it let go, if the way leads along that edge, or
   * if the flap neither opens nor comes to lie at any place. Returns how long such a sweep may take (ms), 0 if the hand is up
   * to something else.
   */
  function mayBeSweep(w, h) {
    const { dragStart: S, dragFinger: at, dragTaken: took, dragHeldEdge: edge } = state;
    const from = took && screenToPlane(took.x, took.y, w, h, lastCam, v3(0, 0, 0), v3(0, 0, 1));
    if (!from || !isAmidPaper(from, 0.04)) return 0;
    if (state.dragIsUnfold) return openedSoFar() < 0.3 ? 450 : 0;
    if (isBesideGrip(took) && letGoOnTheWay(handTrail, handAt)) return 700;
    if (!state.dragSlid && !isAmidPaper(S, 0.04)) return 0;
    const [a, b] = state.dragByEdge && edge?.a ? [edge.a, edge.b].map(p => projectPoint(worldToCamera(p, lastCam), w, h)) : [];
    const askew = a ? handAngleBetween(at.x - took.x, at.y - took.y, b.x - a.x, b.y - a.y) : 90;
    return !state.dragSnapped || Math.min(askew, 180 - askew) < 30 ? 700 : 0;
  }

  /** The hand did not mean to fold: what it had lifted falls back. */
  function letFallBack() {
    const { dragHinge: hg, dragLiveCompiled: compiled, dragProgress: from } = state;
    const back = state.dragReopened || !compiled ? null
      : state.dragHingeActive ? { compiled: hg.compiled, from: hg.seen ?? from, to: Math.min(1, hg.startDeg / hg.maxDeg) }
        : from > 0.01 && { compiled, from, to: 0 };
    paperAudio.stopRustle();
    clearInteractiveDraft();
    updateFreeBanner();
    if (back) startSettle({ ...back, kind: 'spring', dur: 0.2 });
  }

  let turnsOver = false; // the hand has turned the sheet over, and it is still on its way

  /** The turned sheet lies down on the desk, on this side or on the other. */
  function comeToRest({ yaw, pitch, flipped }) {
    state.targetCamera = { yaw, pitch, distance: state.camera.distance };
    state.isHeldUp = false;
    state.activeCamPreset = Math.round(yaw / Math.PI) % 2 === 0 ? 'front' : 'back';
    syncCamButtons();
    if (!flipped) return;
    turnsOver = true;
    if (state.unpressedSpringback) state.unpressedSpringback.targetP = 1; // (its own weight presses the last fold flat)
    paperAudio.unfold();
    triggerHaptic(10);
  }

  /** A sheet on its way over lies there at once: something else is to be done with it. */
  function finishTurnOver() {
    if (turnsOver) finishLook();
  }

  /** … and so does whatever the eye was on its way to. */
  function finishLook() {
    if (!state.targetCamera) return;
    Object.assign(state.camera, state.targetCamera);
    state.targetCamera = null;
    if (turnsOver) keepTurnedOver();
    renderAll(); // (the hand that comes now goes by what is drawn)
  }

  /**
   * A flat sheet that was turned over by hand really lies on its other side, just as by the button: what the eye went round
   * it for becomes a step. So undoing takes that back, and the instructions tell of it. Everything is seen as before.
   */
  function keepTurnedOver() {
    turnsOver = false;
    const { camera: cam, mode, playPos, freeSteps, compiledPlanar, lookAt, deskAt } = state, half = Math.round(cam.yaw / Math.PI);
    if (mode !== 'free' || !isHandMode() || half % 2 === 0 || playPos < freeSteps.length || !compiledPlanar.finalState.faces.every(f => f.pts.every(p => Math.abs(p.z || 0) < 0.04))) return;
    const over = (p) => v3(-p.x, p.y, -(p.z || 0));
    Object.assign(cam, { yaw: cam.yaw - half * Math.PI, target: over(cam.target), spin: -cam.spin });
    Object.assign(state, { spinRest: -state.spinRest, walked: null, deskAt: { x: -deskAt.x, y: deskAt.y }, lookAt: lookAt && { at: over(lookAt.at), from: over(lookAt.from) }, activeCamPreset: showsWholePaper() ? 'front' : '' });
    lastCam = { ...lastCam, ...eyeAt(canvas.clientWidth, canvas.clientHeight) };
    state.settle = null;
    noteTurnOver(true);
    syncCamButtons();
  }

  function handlePointerRelease(e) {
    pointWith(e);
    if (steadyFingers.delete(e.pointerId)) return;
    const { w, h, ...at } = getCanvasCoords(e), { x, y } = letGoAt(at);
    activePointers.delete(e.pointerId);
    clearAngleHoldTimer();
    const heldStackTriggered = !!(state.stackHold && state.stackHold.triggered);
    state.unfoldHold = null;
    state.stackHold = null;
    creaseRubPending = null;

    if (gestureMode === 'unfold-hold-done') {
      rubbedOn = null;
      if (activePointers.size === 0) gestureMode = 'none';
      return;
    }

    if (gestureMode === 'mouth') {
      if (activePointers.size === 0) gestureMode = 'none';
      canvas.style.cursor = '';
      dropLostToy();
      if (state.mouth?.held) letMouthGo(x, y);
      else if (state.pleat?.held) letPleatsGo(x, y);
      return;
    }

    // Commit interactive on-paper 3D Pull / Open Pocket / Boat Hull!
    if (gestureMode === 'pull-3d') {
      if (activePointers.size === 0) gestureMode = 'none';
      paperAudio.stopRustle();
      canvas.style.cursor = '';
      const step = state.pull3DStep;
      const prog = state.pull3DProgress;
      state.pull3DActive = false;
      state.pull3DCompiled = null;
      state.pull3DStep = null;
      state.pull3DProgress = 0;
      if (step) {
        if (!dragMoved) {
          addFreeStep(step);
        } else if (prog >= 0.16) {
          addFreeStep(step, prog, prog >= 0.92);
        } else {
          updateFreeBanner();
        }
      }
      return;
    }

    // 1-Tap on-paper Action Pill execution (1 Sheet / All (N) / Fold)
    if (gestureMode === 'action-pill') {
      if (activePointers.size === 0) gestureMode = 'none';
      const pill = pendingActionPill;
      pendingActionPill = null;
      if (!dragMoved && pill && state.pickP1 && state.pickP2 && state.compiledPlanar) {
        const p1Copy = v3(state.pickP1.x, state.pickP1.y, state.pickP1.z || 0);
        const p2Copy = v3(state.pickP2.x, state.pickP2.y, state.pickP2.z || 0);
        const surfNormCopy = state.pickSurfaceNormal;
        const res = executeLineSideFold(p1Copy, p2Copy, pill.side, x, y, w, h, null, {
          forceAllLayers: pill.forceAllLayers,
          surfNormal: surfNormCopy,
        });
        if (res.committed && res.sideInfo && res.sideInfo.layerCount >= 2) {
          showToast(
            pill.forceAllLayers
              ? t('toastFoldedAllLayers', pill.layerCount || res.sideInfo.layerCount)
              : t('toastFoldedOneSheet', res.sideInfo.layerCount),
            2200
          );
        }
      }
      return;
    }

    // Hand mode: touched an edge without moving -> nothing happens, the paper just stays put
    if (gestureMode === 'hand-pending') {
      if (activePointers.size === 0) gestureMode = 'none';
      const hp = handPending;
      handPending = null;
      canvas.style.cursor = '';
      if (hp?.item) {
        if (e.pointerType === 'touch' && state.sheetFan) state.sheetFan.hover = null;
        pickSheet(hp.item.n);
      } else if (e.pointerType === 'touch' && isSecondTap(x, y)) {
        closeSheetFan();
        lookCloser(x, y, w, h);
      } else if (hp?.grab && !hp.chosen) {
        // Tapped where several sheets lie on one another: show them side by side to choose from
        const units = stackUnder(hp.grab);
        if (units) {
          openSheetFan(hp.grab, units, true);
          if (hp.forceAll) pickSheet('all');
        } else closeSheetFan();
      }
      return;
    }
    if (gestureMode === 'crease-rub') {
      if (activePointers.size === 0) gestureMode = 'none';
      state.creaseRub = null; // a partly rubbed ridge stays partly flat
      paperAudio.stopRustle();
      canvas.style.cursor = '';
      updateFreeBanner();
      return;
    }

    if (gestureMode === 'sheet-turn') {
      gestureMode = 'none';
      canvas.style.cursor = '';
      restSheet();
      return;
    }

    // 2-Finger Tap to Unfold (when both fingers touch & lift quickly without pinching/dragging)
    if (gestureMode === 'pinch') {
      if (activePointers.size === 0) {
        gestureMode = 'none';
        restSheet();
        const tf = twoFingerTap;
        twoFingerTap = null;
        if (tf && !tf.moved && tf.maxPointers === 2 && (handAt - tf.startTime) < 400 && state.mode === 'free') {
          if (tf.hadDraft) {
            updateFreeBanner();
          } else {
            unfoldAtScreenPoint(tf.midX, tf.midY, { all: false });
          }
        }
      }
      return;
    }

    if (gestureMode === 'practice-pull') {
      gestureMode = 'none';
      if (state.practice.pull) releasePracticePull({ x, y }, w, h);
      return;
    }

    if (gestureMode === 'practice-held') {
      const { strokeStart: from, strokeEnd: to, active, cornerHint } = state.practice, { pull, isTold } = practiceHeld || {};
      gestureMode = 'none';
      practiceHeld = null;
      state.practice.strokeStart = null;
      state.practice.strokeEnd = null;
      if (!active || isTold) return;
      const far = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
      if (far && (isLineTraced(from, to, w, h) || (!cornerHint && far >= 34))) advancePracticeStep(false);
      else if (far >= 24 || !pull) callToHint(w, h, far >= 24); // (a tap beside it only makes it glow)
      return;
    }

    if (gestureMode === 'cut') {
      gestureMode = 'none';
      commitCut(w, h);
      return;
    }

    // Commit Hold-and-Slide live 3D partial-angle fold!
    if (gestureMode === 'line-angle-scrub') {
      if (activePointers.size === 0) gestureMode = 'none';
      const info = state.angleScrubHoldInfo;
      const deg = state.angleScrubDeg;
      state.angleScrubActive = false;
      state.angleScrubCompiled = null;
      state.angleScrubHoldInfo = null;
      if (info) {
        executeLineSideFold(info.p1, info.p2, info.side, info.sx, info.sy, info.w, info.h, info.tapWorldPt, {
          forceAllLayers: false,
          angleOverride: deg,
          alreadyFolded: true,
          surfNormal: info.surfNormal,
        });
      }
      return;
    }

    // Double-Tap on a multi-layer side: upgrade the 1-sheet fold to ALL overlapping layers!
    if (gestureMode === 'line-double-tap') {
      if (activePointers.size === 0) gestureMode = 'none';
      const info = lastLineTapFold;
      lastLineTapFold = null;
      if (!dragMoved && info && state.compiledPlanar) {
        const curOffsetT = (info.stepCommitted && state.playing)
          ? Math.max(0, Math.min(0.82, state.playPos - info.prevStepCount))
          : 0;
        if (info.stepCommitted && state.freeSteps.length === info.prevStepCount + 1) {
          state.freeSteps.pop();
          rebuildCompiledTimeline();
        }
        const surf = raycastPaperSurface(x, y, w, h, info.surfNormal, info.p1);
        const pt = surf ? surf.pt : null;
        const res = executeLineSideFold(info.p1, info.p2, info.side, x, y, w, h, pt, {
          forceAllLayers: true,
          startOffsetT: curOffsetT,
          surfNormal: info.surfNormal,
        });
        if (res.committed) {
          showToast(t('toastFoldedAllLayers', info.layerCount), 2200);
        }
      }
      return;
    }

    // Single-Tap (or Long-Hold-All release) on paper when fold line (pickP1 -> pickP2) is ready
    if (gestureMode === 'line-ready-tap') {
      if (activePointers.size === 0) gestureMode = 'none';
      const forceAll = !!(lineReadyHold?.forceAllLayers || heldStackTriggered);
      lineReadyHold = null;
      if (!dragMoved) {
        handleLineTapAt(x, y, w, h, forceAll);
      }
      return;
    }

    // Line Fold: a drag draws the whole crease; a tap places one end at a time (or refolds a 3D pre-crease!)
    if (gestureMode === 'line-draw') {
      if (activePointers.size === 0) gestureMode = 'none';
      state.lineDrawing = false;
      const crPending = creaseRefoldPending;
      creaseRefoldPending = null;
      if (!dragMoved && !lineDrawHadP1 && crPending && crPending.hit) {
        clearInteractiveDraft();
        if (foldAlong3DCrease(crPending.hit, crPending.shiftKey || !!e.shiftKey, x, y, w, h)) {
          return;
        }
      }
      if (dragMoved || lineDrawHadP1) {
        const res = resolveLinePoint(x, y, w, h, state.pickP1, !!e.altKey);
        const end = res.pt || state.hoverWorld;
        if (end && state.pickP1 && Math.hypot(end.x - state.pickP1.x, end.y - state.pickP1.y, (end.z || 0) - (state.pickP1.z || 0)) >= 0.08) {
          // If this is the 2nd line of a 2-Line Pleat / Crimp, commit the 2-line pleat immediately!
          if (state.freeTool === 'pleat' && state.pleatFirstLine) {
            const first = state.pleatFirstLine;
            const q1 = v3(state.pickP1.x, state.pickP1.y, state.pickP1.z || 0);
            const q2 = v3(end.x, end.y, end.z || 0);
            const qMid = v3((q1.x + q2.x) * 0.5, (q1.y + q2.y) * 0.5, (q1.z + q2.z) * 0.5);
            const nrm1 = computeLinePlaneNormal(first.p1, first.p2, first.surfaceNormal);
            const dQ = dot(sub(qMid, first.p1), nrm1);
            const side = dQ >= 0 ? 1 : -1;
            state.pleatFirstLine = null;
            executeLineSideFold(first.p1, first.p2, side, x, y, w, h, qMid, {
              surfNormal: first.surfaceNormal,
              customQ1: q1,
              customQ2: q2,
            });
            return;
          }
          state.pickP2 = end;
          state.lineAngleDeg = res.angleDeg;
          state.lineSnapKey = res.key;
          state.lineSnapLabel = res.label || '';
          state.activeLineEdge = null;
          state.activeBisector = null;
          state.hoveredSnap = null;
          state.hoverSide = 0;
          paperAudio.snapTick();
          triggerHaptic(8);
        } else if (!lineDrawHadP1) {
          // Drew too short a line: start over (restore 1st pleat line if one existed)
          if (state.pleatFirstLine) {
            state.pickP1 = state.pleatFirstLine.p1;
            state.pickP2 = state.pleatFirstLine.p2;
            state.pickSurfaceNormal = state.pleatFirstLine.surfaceNormal;
            state.pleatFirstLine = null;
          } else {
            state.pickP1 = null;
          }
          state.activeLineEdge = null;
          state.activeBisector = null;
        } else if (!dragMoved) {
          // Tapped right back on P1: cancel P1 cleanly
          state.pickP1 = null;
          state.activeLineEdge = null;
          state.activeBisector = null;
        }
      }
      updateFreeBanner();
      return;
    }

    // Finish Direct Drag-to-Fold!
    if (gestureMode === 'drag-fold') {
      gestureMode = 'none';
      canvas.style.cursor = '';
      backToLanding(w, h);
      // Flicked, the sheet turns over, whatever the finger came down on
      const mayTurn = isHandMode() && !state.dragPicked && !steadyFingers.size, full = mayTurn ? flickOver(handTrail, handAt) : 0;
      const push = full || (mayTurn ? pushOver(handTrail, handAt) : 0), calm = mayTurn && !push && mayBeSweep(w, h), sweep = calm ? pushOver(handTrail, handAt, calm) : 0;
      const flick = push && !landsInFlight(w, h, !full) ? push : sweep;
      if (flick) {
        letFallBack();
        const { yaw, pitch } = state.camera;
        comeToRest(resolveTurnRelease({ yaw, pitch, startYaw: yaw, vx: flick, vy: 0, dx: sweptBy(), flat: true }));
        if (!flickHintShown) {
          flickHintShown = true;
          showToast(t('toastFlickHint'), 3600);
        }
        return;
      }
      // Let go: the flap drops & gets pressed into a crease (or springs back open)
      releaseDirectDrag();
      return;
    }

    // Hand mode: the turned sheet flips over on a flick, or settles back onto the desk
    if (gestureMode === 'orbit' && handTurn) {
      const turn = handTurn;
      handTurn = null;
      canvas.style.cursor = '';
      if (dragMoved) {
        if (activePointers.size === 0) gestureMode = 'none';
        const stale = handAt - turn.at > 90;
        if (turn.looks) {
          const { vx, vy } = turn, much = Math.hypot(vx, vy), most = Math.min(1, 1.6 / Math.max(1e-6, much)), { yaw, spin } = state.camera;
          if (!stale && much > 0.1) gliding = { vx: vx * most, vy: vy * most };
          else if (!isLookedAt() && Math.cos(yaw) > 0) { // nearly as it lay before the hands: there it lies down again
            Object.assign(state, { spinRest: settleSpin(spin, paperOutlineAngles(state.compiledPlanar?.finalState?.faces)), walked: null });
            comeToRest({ yaw: Math.round(yaw / Math.PI) * Math.PI, pitch: HAND_HOME_PITCH, flipped: false });
          }
          noteTip('look', true);
          tellWayBack();
          updateFreeBanner();
          return;
        }
        const flick = flickOver(handTrail, handAt) || pushOver(handTrail, handAt), isFlat = isFlatNow();
        const rest = resolveTurnRelease({
          yaw: state.camera.yaw, pitch: state.camera.pitch, startYaw: turn.startYaw,
          vx: flick || (stale ? 0 : turn.vx), vy: flick || stale ? 0 : turn.vy, dx: flick ? sweptBy() : x - dragStartX,
          flat: isFlat,
        });
        // (turned over it lies as it lay before, however far the push had turned it on the desk)
        if (rest?.flipped && looking && !looking.isUp) Object.assign(state, { spinRest: state.walked?.from ?? state.spinRest, walked: null });
        if (rest) comeToRest(rest);
        else if (isLookedAt()) keepLooking();
        if (rest && !rest.flipped && isFlat && isToTell('look') && Math.abs(y - dragStartY) > 60) {
          noteTip('look');
          showToast(t('toastLookAround'), 3600);
        }
        return;
      }
    }

    // Quick right-click (without drag): cancel active Free Studio draft if any, otherwise unfold!
    if (gestureMode === 'orbit' && dragStartButton === 2 && !dragMoved && state.mode === 'free') {
      if (activePointers.size === 0) gestureMode = 'none';
      if (hasActiveInteractiveDraft()) {
        clearInteractiveDraft();
        updateFreeBanner();
      } else {
        unfoldAtScreenPoint(x, y, { all: !!e.shiftKey });
      }
      return;
    }

    if (gestureMode === 'orbit' && dragMoved && isLookedAt()) keepLooking();

    // Mobile double-tap on empty space (outside Line mode) resets camera smoothly
    const wasTap = gestureMode === 'orbit' && !dragMoved && (e.button === 0 || e.pointerType === 'touch');
    if (activePointers.size === 0) gestureMode = 'none';

    if (wasTap && e.pointerType === 'touch' && !(state.mode === 'free' && isLineMode()) && isSecondTap(x, y)) {
      lookCloser(x, y, w, h);
      return;
    }

    if (!wasTap || state.mode !== 'free' || !isLineMode() || !lastCam) return;

    foldWhatIsShown();

    if (state.pickP1 && state.pickP2) {
      handleLineTapAt(x, y, w, h);
    }
  }

  canvas.addEventListener('pointerup', handlePointerRelease);
  canvas.addEventListener('pointercancel', (e) => {
    if (steadyFingers.delete(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    twoFingerTap = null;
    state.unfoldHold = null;
    if (activePointers.size === 0) {
      gestureMode = 'none';
      paperAudio.stopRustle();
      canvas.style.cursor = '';
      restSheet();
      dropPracticePull();
      clearInteractiveDraft();
      updateFreeBanner();
    }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (activePointers.size > 0) return; // the hand holds the paper right now
    finishLook();
    const { x, y, w, h } = getCanvasCoords(e);
    // Two fingers spread on a trackpad arrive as small steps with the Ctrl key
    const by = e.deltaY * (e.deltaMode === 1 ? 30 : 1) * (e.ctrlKey ? 0.01 : 0.001);
    const from = zoomNow(), to = from * Math.exp(Math.max(-0.4, Math.min(0.4, by)));
    zoomAt(x, y, (from - 1) * (to - 1) < -1e-4 ? 1 : to, w, h); // it clicks into place at the whole sheet
    if (to < 0.8) tellWayBack();
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') {
      // Escape still closes an open dialog or blurs search input cleanly.
      if (e.key === 'Escape') {
        if ($('fold-guide-modal')?.classList.contains('open')) { e.target.blur(); closeFoldGuideModal(); }
        else if ($('shortcuts-modal')?.classList.contains('open')) { e.target.blur(); closeShortcutsModal(); }
        else if ($('gif-modal')?.classList.contains('open')) { e.target.blur(); closeGifModal(); }
        else if ($('works-modal')?.classList.contains('open')) { e.target.blur(); closeWorksModal(); }
        else if ($('cp-modal')?.classList.contains('open')) { e.target.blur(); closeCpModal(); }
        else e.target.blur();
      }
      return;
    }

    if (state.cut && (e.key === 'Shift' || e.key === 'Alt')) {
      Object.assign(state.cut, e.key === 'Shift' ? { isOther: true } : { isFree: true }, { isStale: true });
      return;
    }
    if (e.key === 'Escape' && state.cut) {
      clearInteractiveDraft();
      gestureMode = 'none';
      updateFreeBanner();
      return;
    }

    // Live Shift / Alt / 1 / Tab modulation during active Drag-to-Fold
    if (state.dragFoldActive && (e.key === '1' || e.key === 'Tab') && state.dragStackedCorner) {
      e.preventDefault();
      state.dragLayerToggle = !state.dragLayerToggle;
      updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
      updateFreeBanner();
      return;
    }
    if (state.dragFoldActive && (e.key === 'Shift' || e.key === 'Alt')) {
      const nextShift = e.key === 'Shift' ? true : state.dragShiftFlip;
      const nextAlt = e.key === 'Alt' ? true : state.dragAltFree;
      if (nextShift !== state.dragShiftFlip || nextAlt !== state.dragAltFree) {
        state.dragShiftFlip = nextShift;
        state.dragAltFree = nextAlt;
        updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
        updateFreeBanner();
      }
      return;
    }

    const key = e.key.toLowerCase();

    if (e.key === 'Escape') {
      if ($('fold-guide-modal')?.classList.contains('open')) { closeFoldGuideModal(); return; }
      if ($('shortcuts-modal')?.classList.contains('open')) { closeShortcutsModal(); return; }
      if ($('gif-modal')?.classList.contains('open')) { closeGifModal(); return; }
      if ($('works-modal')?.classList.contains('open')) { closeWorksModal(); return; }
      if ($('cp-modal')?.classList.contains('open')) { closeCpModal(); return; }
      if (state.sheetOpen) { closeSheet(); return; }
      if (state.mode === 'library' && state.practice.active) { exitPracticeMode(true); return; }
      if (state.mode === 'free') {
        // Let go of the paper; the rest of this gesture does nothing
        if (gestureMode === 'hand-pending' || gestureMode === 'crease-rub' || (gestureMode === 'drag-fold' && isHandMode())) {
          gestureMode = 'unfold-hold-done';
          paperAudio.stopRustle();
          canvas.style.cursor = '';
        }
        clearInteractiveDraft();
        updateFreeBanner();
      }
      return;
    }

    if (e.key === '?' || (e.shiftKey && e.key === '/')) {
      e.preventDefault();
      if ($('shortcuts-modal')?.classList.contains('open')) closeShortcutsModal();
      else openShortcutsModal();
      return;
    }

    // Behind an open dialog the paper stays as it is
    if (document.querySelector('.modal-backdrop.open')) return;

    // Undo / Redo
    if ((e.metaKey || e.ctrlKey) && (key === 'z' || key === 'y') && state.mode === 'free') {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) redoFreeStep();
      else undoFreeStep(e);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      jumpToStep(Math.max(0, Math.ceil(state.playPos) - 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      jumpToStep(Math.min(getActiveModel().steps.length, Math.floor(state.playPos) + 1));
    } else if (key === 'l') {
      toggleLoopPlay();
    } else if (key === 'r') {
      resetCameraView(true);
    } else if (key === '1') {
      lookAcross();
    } else if (key === '2') {
      applyCameraPreset(0.0, deskPitchOr(0.02), 'front');
    } else if (key === '3') {
      lookFromTheSide();
    } else if (key === '4') {
      lookFromAbove();
    } else if (key === '5') {
      applyCameraPreset(Math.PI, deskPitchOr(0.04), 'back');
    } else if (state.mode === 'free') {
      if (key === 'h') { setInteractMode('hand'); }
      else if (key === 'd') { setInteractMode('line'); }
      else if (key === 'c') { setInteractMode('cut'); }
      else if (key === 'v') { setFoldDir('valley'); }
      else if (key === 'm') { setFoldDir('mountain'); }
      else if (key === 't') { toggleSingleFlapScope(); }
      else if (key === 'x') { toggleMirrorFold(); }
      else if (key === 'u') { unfoldLastFreeStep(); }
      else if (key === 'f') { applyQuickMacro('flip'); }
      else if (key === 'g') { applyQuickMacro('rot45'); }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (state.cut && (e.key === 'Shift' || e.key === 'Alt')) {
      Object.assign(state.cut, e.key === 'Shift' ? { isOther: false } : { isFree: false }, { isStale: true });
      return;
    }
    if (state.dragFoldActive && (e.key === 'Shift' || e.key === 'Alt')) {
      const nextShift = e.key === 'Shift' ? false : state.dragShiftFlip;
      const nextAlt = e.key === 'Alt' ? false : state.dragAltFree;
      if (nextShift !== state.dragShiftFlip || nextAlt !== state.dragAltFree) {
        state.dragShiftFlip = nextShift;
        state.dragAltFree = nextAlt;
        updateDirectDragFold(lastDragSx, lastDragSy, lastDragW, lastDragH);
        updateFreeBanner();
      }
    }
  });

  // ---- Playback Controls ----
  function togglePlay() {
    putPaperDown();
    const total = getActiveModel().steps.length;
    if (total === 0) return;
    if (!state.playing && state.practice.active) {
      exitPracticeMode(false);
    }
    if (!state.playing && state.playPos >= total - 0.001) {
      state.playPos = 0;
    }
    state.playing = !state.playing;
    state.stepHoldTimer = 0;
    syncPlaybackControls();
    syncPracticeHud();
    updateFreeBanner();
  }

  function jumpToStep(stepIdx) {
    putPaperDown();
    const total = getActiveModel().steps.length, was = state.playPos;
    state.playing = false;
    state.playPos = Math.max(0, Math.min(total, stepIdx));
    const way = state.playPos - was;
    if (Math.abs(way) < 1.01) letPass(evaluateAtPos, was, state.playPos, way > 0 ? 0.7 : 0.4);
    syncPlaybackControls();
    syncPracticeToPlayPos();
  }

  // ---- UI Rendering & Sync ----
  function renderCatalogList() {
    const modelsEl = $('catalog-models');
    const basicEl = $('catalog-tech-basic');
    const t3dEl = $('catalog-tech-3d');
    const advEl = $('catalog-tech-adv');
    modelsEl.innerHTML = '';
    basicEl.innerHTML = '';
    t3dEl.innerHTML = '';
    advEl.innerHTML = '';

    const f = state.catalogFilter;
    const q = (state.catalogSearch || '').trim().toLowerCase();

    document.querySelectorAll('[data-filter]').forEach(ch => {
      ch.classList.toggle('active', ch.dataset.filter === f);
    });

    let cModels = 0, cBasic = 0, c3d = 0, cAdv = 0;
    for (const rawItem of ORIGAMI_CATALOG) {
      const item = localizeModel(rawItem, state.lang);
      if (q) {
        const hay = `${item.displayName} ${item.displaySub} ${item.name || ''} ${item.enName || ''} ${item.displaySummary || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const btn = document.createElement('button');
      btn.className = `catalog-item ${state.selectedId === item.id ? 'active' : ''}`;
      btn.innerHTML = `
        <div class="catalog-item-top">
          <span class="catalog-item-name">${item.displayName}</span>
          <span class="catalog-diff">${item.displayDiff}</span>
        </div>
        <div class="catalog-item-sub">${item.displaySub} · ${t('stepCountUnit', item.steps.length)}${along.at[item.id] < item.steps.length ? ` · <b>${t('alongUpTo', along.at[item.id])}</b>` : ''}</div>
      `;
      btn.addEventListener('click', () => selectLibraryModel(item.id, true));
      if (item.category === 'model') { modelsEl.appendChild(btn); cModels++; }
      else if (item.group === 'basic') { basicEl.appendChild(btn); cBasic++; }
      else if (item.group === '3d') { t3dEl.appendChild(btn); c3d++; }
      else { advEl.appendChild(btn); cAdv++; }
    }

    const showModels = (f === 'all' || f === 'model') && cModels > 0;
    const showBasic = (f === 'all' || f === 'basic') && cBasic > 0;
    const show3d = (f === 'all' || f === '3d') && c3d > 0;
    const showAdv = (f === 'all' || f === 'advanced') && cAdv > 0;
    $('sec-models').style.display = showModels ? 'block' : 'none';
    $('sec-basic').style.display = showBasic ? 'block' : 'none';
    $('sec-3d').style.display = show3d ? 'block' : 'none';
    $('sec-advanced').style.display = showAdv ? 'block' : 'none';
    if ($('library-search-empty')) {
      $('library-search-empty').style.display = (showModels || showBasic || show3d || showAdv) ? 'none' : 'block';
    }
  }

  function renderPaperSwatches() {
    const container = $('paper-swatches');
    $('paper-pattern-grid').style.setProperty('--paper-front', state.frontColor);
    container.innerHTML = '';
    const names = UI_STRINGS[state.lang].paperNames || {};
    for (const p of PAPER_PRESETS) {
      const sw = document.createElement('button');
      sw.className = `swatch-btn ${state.frontColor === p.front ? 'active' : ''}`;
      sw.title = names[p.id] || p.name;
      sw.style.backgroundImage = `linear-gradient(135deg, ${p.front} 50%, ${p.back} 50%)`;
      sw.addEventListener('click', () => takePaperColors(p));
      container.appendChild(sw);
    }
  }

  function renderTimelineSteps() {
    const list = $('step-pills');
    const model = getLocalizedActiveModel();
    list.innerHTML = '';
    state.lastScrolledStepIdx = -1;

    if (model.displaySteps.length === 0) {
      list.innerHTML = `<div class="empty-steps">${t('emptyTimelineHint')}</div>`;
      return;
    }

    const activeIdx = shownStepIdx(model.displaySteps.length);
    model.displaySteps.forEach((s, idx) => {
      const pill = document.createElement('div');
      pill.className = `step-pill ${idx === activeIdx ? 'active' : idx < activeIdx ? 'done' : ''}`;
      const hasNote = !!(s.displayNote && s.displayNote.trim());
      pill.innerHTML = `
        <span class="step-num">${idx + 1}</span>
        <span class="step-txt"></span>
        ${hasNote ? '<span class="step-pill-note-dot"></span>' : ''}
        ${state.mode === 'free' ? `<button class="step-del" title="${t('stepDeleteTitle')}" data-del="${idx}">×</button>` : ''}
      `;
      // (words out of a file or a link are never read as markup)
      pill.querySelector('.step-txt').textContent = s.displayLabel || s.displayTech;
      if (hasNote) pill.querySelector('.step-pill-note-dot').title = s.displayNote;
      pill.addEventListener('click', (ev) => {
        if (ev.target.dataset.del !== undefined) {
          ev.stopPropagation();
          deleteFreeStepAt(Number(ev.target.dataset.del));
          return;
        }
        jumpToStep(state.mode === 'library' ? idx : idx + 1);
      });
      list.appendChild(pill);
    });
  }

  const EDITABLE_ANGLE_STEP_TYPES = new Set([
    'valley', 'mountain', 'multiFold', 'pleat', 'insideReverse', 'outsideReverse', 'sink', 'rabbitEar',
    'squash', 'petal', 'tuck', 'swivel',
  ]);

  function getLastEditableFoldStep() {
    if (state.mode !== 'free' || state.freeSteps.length === 0) return null;
    const index = state.freeSteps.length - 1;
    const step = state.freeSteps[index], deg = editableAngleOf(step);
    return deg === null ? null : { step, index, deg };
  }

  /** The angle of a fold that can be given another one, or null. */
  function editableAngleOf(step) {
    if (!step || step.isPrecrease || !EDITABLE_ANGLE_STEP_TYPES.has(step.type)) return null;
    return Math.round(Math.abs((step.type === 'multiFold' ? step.folds?.[0]?.angleDeg : null) ?? step.angleDeg ?? 180));
  }

  function replaceAngleTag(str, deg) {
    if (!str) return str;
    if (/\(\d+°\)/.test(str)) return str.replace(/\(\d+°\)/, `(${deg}°)`);
    return `${str} (${deg}°)`;
  }

  /**
   * Do the last step in another way. Undo brings it back as it was; what the paper cannot do is
   * refused. `toast` says what has changed. Returns whether it worked.
   */
  function changeLastStep(index, change, toast = '') {
    finishSettleNow();
    const before = state.freeSteps[index], { was, ...plain } = before, spring = state.unpressedSpringback;
    const step = JSON.parse(JSON.stringify(plain));
    change(step);
    if (plain.note) step.note = plain.note; // (what was written down about this step stays)
    else delete step.note;
    if (JSON.stringify(step) === JSON.stringify(plain)) return true;
    state.freeSteps[index] = { ...step, was: before };
    const redo = state.freeRedo;
    rebuildCompiledTimeline();
    const refused = state.compiledPlanar?.compiledSteps?.[index]?.blocked;
    if (refused) {
      state.freeSteps[index] = before;
      rebuildCompiledTimeline();
      state.unpressedSpringback = spring;
      showToast(t(blockedToastKey(refused, step.type)), 2800);
      return false;
    }
    Object.assign(state.freeSteps[index], namedAsTurn(state.freeSteps[index], sheetBefore(index), state.compiledPlanar?.compiledSteps?.[index]?.movingBase));
    state.freeRedo = [];
    if (index === state.freeSteps.length - 1) noteRest(state.freeSteps[index], redo);
    state.playing = false;
    state.playPos = state.freeSteps.length;
    showOtherWay(step.type !== plain.type);
    saveFreeDraft();
    syncUI();
    if (toast) showToast(toast, 1800);
    return true;
  }

  /** The paper as it lay before this step. */
  function sheetBefore(index) {
    const { initState, compiledSteps } = state.compiledPlanar || {};
    return index > 0 ? compiledSteps?.[index - 1]?.endState : initState;
  }

  /** The plain fold along the same crease as a tip that was turned inside, around ... */
  function plainFoldOf(step) {
    if (!step?.way) return step;
    const { way, was, foldDir, spread, onHinge, front, slip, folds, ...fold } = step;
    for (let p = was; p; p = p.was) if (!p.way && `${p.p1},${p.p2}` === `${fold.p1},${fold.p2}`) return p; // (with its full name)
    if (!folds) return namedFold({ ...fold, foldDir, type: foldDir }, foldDir);
    const both = folds.map(({ p1, p2, side, angleDeg, layerScope, targetLayer, seedPoint, heldUV, heldWith, pile, lead }) => ({
      p1, p2, side, foldType: foldDir, angleDeg, layerScope, targetLayer, seedPoint, heldUV, heldWith, pile, lead,
    }));
    return namedAsPair({ type: 'multiFold', folds: both }, namedFold({}, foldDir));
  }

  /** A fold made alike on both halves of the paper at once. */
  const isPairOfFolds = (step) => step?.type === 'multiFold' && step.folds?.length === 2 && !step.behind;
  /** ... of which the hand made the first half. */
  const handsOwn = (step) => step?.folds?.[0] || step;

  /** What was folded in front, of a fold that was repeated behind. */
  function frontOf(step) {
    if (!step?.behind) return step;
    const { behind, was, folds, ...pair } = step, [{ foldType, ...own }] = folds;
    if (folds.length === 2) return { type: foldType, ...own };
    const front = { ...pair, folds: folds.slice(0, folds.length / 2) };
    for (const key of ['label', 'labelEn', 'labelKo', 'technique', 'techniqueEn', 'techniqueKo']) {
      for (const { behindSuffix } of [UI_STRINGS.en, UI_STRINGS.ko]) if (front[key]) front[key] = front[key].replace(` (${behindSuffix})`, '').replace(` · ${behindSuffix})`, ')');
    }
    return front;
  }

  /** The fold of the front (with its full name) with that at the back. */
  const withBehind = ({ step }, front) => namedAsPair(step, renamedScope(front, ''));

  /** One of the ways as a step with its name. */
  function namedWay({ way, step }) {
    const named = (own) => namedFold({ ...own, way }, { inside: 'insideReverse', outside: 'outsideReverse', slip: 'slip', petal: 'petal' }[way] || own.type);
    if (!step.folds) return named(step);
    const folds = step.folds.map(named);
    return namedAsPair({ ...step, way, folds }, folds[0]);
  }

  /** Which of the ways below the paper this fold was made: '' if its tip was simply folded over, 'stand' if the flap stands there instead. */
  const wayOfFold = (step) => step?.way || (step?.type === 'stand' ? 'stand' : step?.pull ? handsOwn(step).type : '');

  /** The plain fold along the hinge a corner was pulled over until its pocket opened: all that hangs on it goes along. */
  function plainFoldOfPull({ was, pull, plies, heldWith, ...fold }, base) {
    const [hinge] = compilePlanarStep(base, { ...fold, pull, plies, heldWith }).evaluate(1, { progress: 1, bend: false }).guides;
    if (!hinge) return null;
    const d = norm(sub(hinge.p2, hinge.p1)), from = add(hinge.p1, scale(d, -0.5)), to = add(hinge.p2, scale(d, 0.5));
    return namedFold({ ...fold, type: fold.foldDir, p1: [from.x, from.y], p2: [to.x, to.y] }, fold.foldDir);
  }

  /** Does a piece of work in quiet moments, a little at a time, for in a thick stack it takes a while: the hand always goes first. */
  function quietly(work, isWanted, then) {
    const goOn = () => {
      if (!isWanted()) return;
      if (activePointers.size) { setTimeout(goOn, 200); return; }
      const since = performance.now();
      let now;
      try {
        do now = work.next(); while (!now.done && performance.now() - since < 8);
      } catch (error) {
        then(null); // (nobody is to wait for it)
        throw error;
      }
      if (now.done) then(now.value); else setTimeout(goOn, 0);
    };
    setTimeout(goOn, 30);
  }

  /**
   * What is known about the last step is found out in a quiet moment: it may take until the next look. `known`: last step ->
   * { base, found, isDone }; `seek(base, last)` goes through it bit by bit and returns what there is, or null.
   */
  function aboutLast(known, seek) {
    const index = state.freeSteps.length - 1, last = state.freeSteps[index], cp = state.compiledPlanar;
    if (!last || shownSteps() !== index + 1 || cp?.compiledSteps.length !== index + 1) return null;
    const base = sheetBefore(index), was = known.get(last);
    if (was && was.base === base) return was.found;
    const now = { base, found: null, isDone: false }, isWanted = () => {
      if (state.freeSteps[index] === last && state.compiledPlanar === cp) return known.get(last) === now;
      if (known.get(last) === now) known.delete(last);
      return false;
    };
    known.set(last, now);
    quietly(seek(base, last), isWanted, (found) => {
      Object.assign(now, { found: found || null, isDone: true });
      updateFreeContextBar();
    });
    return null;
  }

  const waysKnown = new WeakMap(), pilesKnown = new WeakMap(), behindKnown = new WeakMap(), standSeen = new WeakMap();
  const WAYS_MOST_MS = 2000; // no longer than this is spent looking for ways to fold

  /** How else the crease just made can be folded: [{ way, step, done }], the plain fold first (`done`: see outcomeOf). Null while there is nothing to choose. */
  function waysOfLastFold() {
    const last = state.freeSteps[state.freeSteps.length - 1];
    const step = wayOfFold(last) === 'stand' ? waysKnown.get(last)?.found?.[0].step : frontOf(last), simple = !step || step.pull ? null : plainFoldOf(step);
    if (!step || (!step.pull && ((simple?.type !== 'valley' && simple?.type !== 'mountain' && !isPairOfFolds(simple)) || simple.isPrecrease))) return null;
    return aboutLast(waysKnown, base => seekWays(base, step, simple));
  }

  // What else can be done along a line that is drawn. It is tried out once it is asked for: only what works is offered, with a picture of it.
  const lineWays = { sheet: null, key: '', found: null, isOpen: false };
  const LINE_WAYS = ['insideReverse', 'outsideReverse', 'squash', 'petal', 'tuck', 'sink', 'rabbitEar', 'swivel'];

  /** The other ways to fold along the line there is, [{ tool, step, done }], or null while they are looked for. */
  function waysAlongLine() {
    const lineNow = () => JSON.stringify([state.pickP1, state.pickP2, state.freeMirror, isViewingBackSide()]), sheet = state.compiledPlanar, key = lineNow();
    if (lineWays.sheet !== sheet || lineWays.key !== key) {
      Object.assign(lineWays, { sheet, key, found: null });
      const isWanted = () => {
        if (lineWays.sheet !== sheet || lineWays.key !== key) return false;
        const isStill = lineWays.isOpen && state.compiledPlanar === sheet && lineNow() === key;
        if (!isStill) lineWays.key = '';
        return isStill;
      };
      quietly(seekWaysAlong(state.pickP1, state.pickP2), isWanted, (found) => {
        lineWays.found = found || [];
        updateFreeContextBar();
      });
    }
    return lineWays.found;
  }

  function* seekWaysAlong(p1, p2) {
    const base = state.compiledPlanar.finalState, { width: w, height: h } = canvas.getBoundingClientRect(), sides = getCurrentLineSides(p1, p2), found = [];
    const [tip, body] = [sides?.pos, sides?.neg].filter(s => s?.center && s.area > 2e-4).sort((a, b) => a.area - b.area);
    if (!body) return found; // (a line along the rim)
    const parts = body.area < tip.area * 1.25 ? [tip, body] : [tip], build = ({ side, center }, how) => {
      const at = projectPoint(worldToCamera(center, lastCam), w, h);
      return buildLineFoldStep(p1, p2, side, at.x, at.y, w, h, center, { angleOverride: 180, ...how });
    };
    // (what comes of it when all the sheets are simply folded over is no other way)
    const overs = new Map(), isJustOver = (part, faces) => {
      if (!overs.has(part)) overs.set(part, ['valley', 'mountain'].map(foldDirOverride => compilePlanarStep(base, build(part, { toolOverride: 'fold', foldDirOverride, forceAllLayers: true }).step).endState.faces));
      return overs.get(part).some(over => liesAlike(over, faces));
    };
    for (const tool of LINE_WAYS) {
      for (const part of parts) {
        if (part.layerCount < 2 && tool !== 'rabbitEar') continue; // (there is nothing to open or to go into)
        const built = build(part, { toolOverride: tool }), made = built && compilePlanarStep(base, built.step), faces = made && !made.blocked && made.endState.faces;
        const isNew = faces && !liesAlike(faces, base.faces) && !found.some(q => liesAlike(q.done.faces, faces)) && !isJustOver(part, faces);
        if (isNew) found.push({ tool, step: built.step, done: outcomeOf(base.faces, faces) });
        yield;
        if (isNew) break;
      }
    }
    return found;
  }

  function foldAlongLine(tool) {
    const way = lineWays.found?.find(q => q.tool === tool);
    if (!way || !addFreeStep(way.step)) return;
    paperAudio.crease(0.65);
    triggerHaptic(10);
  }

  /** Looks at one way after the other: each `yield` is a place to stop at. */
  function* seekWays(base, step, simple) {
    const plain = simple || plainFoldOfPull(step, base);
    if (!plain) return null;
    const { was: _, ...bare } = plain, pulled = [], found = [], flat = compilePlanarStep(base, bare);
    if (step.pull && flat.blocked) return null;
    const seen = (way, own, made) => ({ way, step: own, done: outcomeOf(base.faces, made.endState.faces) });
    // A corner that was pulled until its pocket opened, now or before it was folded over instead
    for (let p = step; p && !pulled.length; p = p.was) {
      if (!p.pull || (p !== step && `${plainFoldOfPull(p, base)?.p1}` !== `${bare.p1}`)) continue;
      const { was: before, ...own } = p;
      pulled.push(seen(p.type, own, compilePlanarStep(base, own)));
    }
    let since = performance.now(), spent = 0;
    for (const way of (bare.folds ? seekPairVariants : seekFoldVariants)(base, bare)) {
      const kind = way?.way === 'squash' && way.compiled.sides === 2 ? 'petal' : way?.way; // (its sides come in with it)
      const made = way && kind !== pulled[0]?.way && seen(kind, namedWay({ ...way, way: kind }), way.compiled);
      // (around the flap or inside it is the same where nothing lies in between)
      if (made && !(way.way === 'outside' && found.some(q => q.way === 'inside' && liesAlike(q.done.faces, made.done.faces)))) found.push(made);
      spent += performance.now() - since;
      if (spent > WAYS_MOST_MS) break;
      yield;
      since = performance.now();
    }
    return pulled.length || found.length ? [seen('', bare, flat), ...pulled, ...found] : null;
  }

  /** Another version of the last step (or of its front), found at one go. */
  const otherOfLast = (known, find) => aboutLast(known, function* (base, last) { return find(base, frontOf(last)); });

  /** How the paper would look if the last fold were made to stand instead (see standInsteadOfLast). */
  const standOfLast = ({ own, flap, deg }) => aboutLast(standSeen, function* (base) {
    const { freeSteps: steps, compiledPlanar: { finalState: now } } = state, before = own ? steps : steps.slice(0, -1);
    const { compiledSteps, finalState } = compilePlanarTimeline(state.freePaper, [...before, own ? wingToStand(deg) : makeStandStep(flap, deg)]);
    return compiledSteps[before.length].blocked ? null : outcomeOf((own ? now : base).faces, finalState.faces);
  });

  /** The fold just made with all the sheets at its tip, if only those in front came along, or the other way round. */
  function otherPileOfLast() {
    const last = state.freeSteps[state.freeSteps.length - 1];
    if (!handsOwn(last)?.heldUV || last.way || last.pull) return null;
    return otherOfLast(pilesKnown, (base, step) => {
      const other = foldWithPile(base, step);
      return other && renamedPile(other);
    });
  }

  /** The fold just made, repeated behind; or the one in front alone, if it was. A flap raised or opened: the same with that behind. */
  function behindOfLast() {
    const last = state.freeSteps[state.freeSteps.length - 1], isFlap = /^(stand|unfold(Target|Last))$/.test(last?.type);
    if (!isFlap && (!handsOwn(last)?.heldUV || last.isPrecrease)) return null;
    return otherOfLast(behindKnown, (base, step) => {
      if (last.behind) return step;
      if (isFlap) return likewiseBehind(last);
      const both = repeatBehind(base, step);
      return both && withBehind(both, step);
    });
  }

  /** The step that raises or opens the flap behind, just like the one that the last step raised or opened. */
  function likewiseBehind(last) {
    const { unfoldHints, wholeUnfoldHints } = state.compiledPlanar, before = compilePlanarTimeline(state.freePaper, state.freeSteps.slice(0, -1));
    const { targetFoldId: id = before.topUnfoldHint?.foldId, targetSubFoldIdx: sub = null, angleDeg } = last;
    const mine = before.unfoldHints.find(q => q.foldId === id && (q.subFoldIdx === sub || sub === null)), its = mine && flapBehind(before.unfoldHints, mine);
    // (both flaps of a pair: then both of those behind)
    const isPair = sub === null && !!mine && mine.subFoldIdx !== null;
    const hint = its && !(isPair && its.foldId === id) && (isPair ? wholeUnfoldHints : unfoldHints).find(q => q.foldId === its.foldId && (isPair || q.subFoldIdx === its.subFoldIdx));
    if (!hint) return null;
    const step = last.type === 'stand' ? hint.swing && angleDeg !== hint.swing.deg && makeStandStep(hint, angleDeg) : makeUnfoldStep(hint.step, hint);
    return step && { ...step, ...namesAsPair(step, true) };
  }

  /** "Valley Fold · Front sheet only · 45° Fold" becomes "Valley Fold · All together · 45° Fold", and back. */
  function renamedPile(step) {
    return renamedScope(step, handsOwn(step).pile ? 'dragAllLayersLabel' : 'autoFlapLabel');
  }

  /** The step with the word (its key) for the sheets that go along, or without one. */
  function renamedScope(step, scope) {
    const named = { ...step };
    for (const key of ['label', 'labelEn', 'labelKo']) {
      if (!step[key]) continue;
      const words = UI_STRINGS[/[가-힣]/.test(step[key]) ? 'ko' : 'en'], { autoFlapLabel: one, dragAllLayersLabel: all } = words;
      const which = [one, all, 'Top Flap Only', 'All Layers', '위 날개만', '전체 겹', ...Array.from({ length: 24 }, (_, i) => [words.sheetOnlyLabel(i + 1), words.sheetJoinedLabel(i + 1)]).flat()];
      const [tool, ...more] = step[key].split(' · ').filter(part => !which.includes(part));
      named[key] = [tool, ...(scope ? [words[scope]] : []), ...more].join(' · ');
    }
    return named;
  }

  /** The last step done as `to` instead, seen from `at` (0..1) on. `keep` what is known about it: the step it is now is given. */
  function foldLastAs(to, { toast = '', at = 0.22, keep }) {
    const index = state.freeSteps.length - 1;
    clearUnpressedSpringback();
    if (!changeLastStep(index, (step) => {
      for (const key of Object.keys(step)) delete step[key];
      Object.assign(step, JSON.parse(JSON.stringify(to)));
    }, toast)) return false;
    keep?.(state.freeSteps[index], sheetBefore(index));
    paperAudio.rustle(0.6);
    triggerHaptic(10);
    state.playPos = index + at; // (as a rule from where the tip still stands up a little: that is how the hand would do it)
    state.playing = true;
    syncUI();
    return true;
  }

  const withoutPast = ({ was: _, ...step }) => step;

  /** The other sheets that lie at the tip go along after all, or only the one in front does. */
  function foldLastWithPile() {
    const before = state.freeSteps[state.freeSteps.length - 1], other = otherPileOfLast();
    if (!other) return;
    foldLastAs(other, {
      toast: t(handsOwn(other).pile ? 'toastPileAll' : 'toastPileOne'),
      keep: (now, base) => pilesKnown.set(now, { base, found: withoutPast(frontOf(before)) }),
    });
  }

  /** The like flap behind does the same as the one just folded, or it is left as it was after all. */
  function foldLastBehind() {
    const before = state.freeSteps[state.freeSteps.length - 1], other = behindOfLast();
    if (!other) return;
    if (!other.folds && !before.behind) {
      // (it is raised, or opened: that is a step of its own)
      finishSettleNow();
      if (addFreeStep(other) !== false) showToast(t('toastBehindMoved'), 2200);
      return;
    }
    const ways = waysKnown.get(before)?.found, pile = pilesKnown.get(before)?.found, stands = standsAs.get(before);
    foldLastAs(other, {
      toast: t(other.behind ? 'toastBehindToo' : 'toastFrontOnly'), at: other.behind ? 0.5 : 0.22,
      keep: (now, base) => {
        if (stands?.own) standsAs.set(now, stands);
        behindKnown.set(now, { base, found: withoutPast(before) });
        if (ways) waysKnown.set(now, { base, found: ways });
        if (pile) pilesKnown.set(now, { base, found: pile });
      },
    });
  }

  /** How long a step plays, as a part of what a single fold takes: first the one half of the paper and then the other, or strip after strip. */
  const timeToPlay = (step) => (step?.pleats ? 0.45 + 0.4 * foldsInTurn(step) : foldsInTurn(step) > 1 ? 1.6 : 1);

  /** What is left of a pleated paper, folded strip after strip as wide as before: the step for it, or null. */
  const pleatsKnown = new WeakMap(); // the paper as it lies there -> that step
  function pleatsLeft() {
    const base = state.compiledPlanar?.finalState;
    if (!base || !isHandMode() || !state.freeSteps.length) return null;
    if (!pleatsKnown.has(base)) pleatsKnown.set(base, pleatOn(base));
    return pleatsKnown.get(base);
  }

  function pleatToTheEnd() {
    finishSettleNow();
    const step = pleatsLeft();
    if (step) addFreeStep({ ...step, ...PLEAT_ON });
  }

  /** The tip that was just folded over goes in between its sheets instead, or around them ... */
  function foldLastAnotherWay(way) {
    const last = state.freeSteps[state.freeSteps.length - 1], list = waysOfLastFold(), one = list?.find(v => v.way === way)?.step;
    if (!one || wayOfFold(last) === way) return;
    // (repeated behind it goes that way there as well, if it can)
    const both = last.behind && repeatBehind(sheetBefore(state.freeSteps.length - 1), one), to = both ? withBehind(both, one) : one;
    const stands = standsAs.get(last), isTwice = to.behind || to.type === 'inTurn';
    if (!foldLastAs(to, {
      at: 0.22 / (isTwice ? 2 : 1),
      keep: (now, base) => {
        waysKnown.set(now, { base, found: list });
        if (stands) standsAs.set(now, stands);
      },
    })) return;
    if ((way === 'inside' || way === 'outside') && !wayHintShown && !isTwice) {
      wayHintShown = true;
      showToast(t('toastWayHint'), 3600);
    }
  }

  const standsAs = new WeakMap(); // step that folds a flap's end back upon it -> how the flap could stand there: { flap, deg }, or its end: { own, deg }

  function standInsteadOfLast() {
    const { freeSteps: steps } = state, last = steps[steps.length - 1];
    return (last && shownSteps() === steps.length && standsAs.get(last)) || null;
  }

  /** The flap whose end was just folded back stands over that place instead, like the wall of a box. A wing is raised as it is folded. */
  function standLastInstead() {
    const to = standInsteadOfLast(), toast = to && t('handStandToast', to.deg), index = state.freeSteps.length - 1, last = state.freeSteps[index];
    if (!to || wayOfFold(last) === 'stand') return;
    if (!to.own) {
      const seen = standSeen.get(last)?.found, list = waysOfLastFold()
        || [{ way: '', step: withoutPast(last), done: outcomeOf(sheetBefore(index).faces, state.compiledPlanar.finalState.faces) }];
      foldLastAs(makeStandStep(to.flap, to.deg), {
        toast, at: 0.05,
        keep: (now, base) => {
          standsAs.set(now, to);
          waysKnown.set(now, { base, found: list });
          if (seen) standSeen.set(now, { base, found: seen });
        },
      });
      return;
    }
    finishSettleNow();
    if (addFreeStep(wingToStand(to.deg)) !== false) showToast(toast, 2200);
  }

  /** The step that raises the wing just folded, and the one behind with it if both were folded at once. */
  function wingToStand(deg) {
    const { topUnfoldHint: top, wholeUnfoldHints: whole } = state.compiledPlanar;
    return makeStandStep(whole.find(q => q.step === top.step && q.step.folds) || top, deg);
  }

  const meantElse = new WeakMap(); // last step: a pull that opened a flap, left it standing or let it fall back -> { steps, ways: [{ way, step }], fellBack }
  let fellBackTold = 0;

  /** All it takes to ask later on what else this pull could have meant. `open`: where its flap lies open. */
  function pullToAskAbout(open) {
    if (!isHandMode() || state.dragAltFree) return null;
    return { held: heldNow(), steps: [...state.freeSteps], eye: lastCam, from: [dragStartX, dragStartY], at: [lastDragSx, lastDragSy, lastDragW, lastDragH], open };
  }

  /**
   * The flap opened or stands now. But the hand may have wanted to fold its end over just there ('here'), or to take
   * only the sheet in front to where it is: then the pocket opens and is squashed. Worked out in a quiet moment.
   * `fellBack`: let go halfway it did neither. Then its end is folded there wherever that is, or the flap is laid there ('shift').
   */
  function askWhatElse(pull, fellBack = false) {
    const index = state.freeSteps.length - 1, step = state.freeSteps[index], cp = state.compiledPlanar;
    const look = () => {
      if (state.freeSteps[index] !== step || state.compiledPlanar !== cp) return;
      if (activePointers.size || state.settle) { setTimeout(look, 200); return; }
      const { topUnfoldHint, unfoldHints, wholeUnfoldHints } = pull.held.compiledPlanar;
      const flap = step.targetFoldId === undefined ? topUnfoldHint : [...unfoldHints, ...wholeUnfoldHints].find(q => q.foldId === step.targetFoldId); // (both of a pair at once)
      if (!flap && !fellBack) return;
      const ways = otherMeaningsOf(pull, flap, !fellBack && /^unfold/.test(step.type), fellBack);
      if (!ways.length) return;
      meantElse.set(step, { steps: pull.steps, ways, fellBack });
      updateFreeContextBar();
      if (fellBack && fellBackTold++ < 3) showToast(t('toastFellBack'), 4200);
    };
    const [fx, fy] = pull?.from || [], [x, y] = pull?.at || [];
    if (pull && step && !(fellBack && Math.hypot(x - fx, y - fy) < (withFinger() ? 30 : 22))) setTimeout(look, 30);
  }

  /** Laid where it lines up with nothing the paper is easily moved once more (see slideReach). */
  const asLaid = (step, isLoose = !state.dragSnapped) => (isLoose ? { ...step, loose: true } : step);

  /** `flap`: the hint of the flap that the hand has pulled at; has it `opened`, or does it stand now? */
  function otherMeaningsOf({ held, eye, from, at: [sx, sy, w, h], open }, flap, opened, fellBack) {
    const now = heldNow(), was = [lastCam, dragStartX, dragStartY], ways = [];
    const attempt = (x, y, X, more = {}, without = []) => {
      Object.assign(state, held, {
        dragHingeActive: false, dragIsUnfold: false, dragUnfoldArc: null, dragUnfoldGhost: null, dragBack: null, dragSoft: null, dragSlid: null, dragSheets: null, dragPlies: null,
        dragPlaced: null, dragMotion: 'fold', dragLiveKey: '', dragPace: 0, ...more,
      });
      if (X) foldPinchedPaper(x, y, w, h, v3(X.x, X.y, 0), true, without);
      return X && state.dragLiveStep && !state.dragLiveCompiled?.blocked ? state.dragPlaced : null;
    };
    [lastCam, dragStartX, dragStartY] = [eye, ...from];
    tryingOut = true;
    try {
      const { faces } = held.compiledPlanar.finalState, uv = held.dragPickedFaceUV, there = projectPoint(worldToCamera(open, eye), w, h);
      // (a flap that was squashed or tucked in goes back to where it was; its end laid over there in one fold is something else)
      const isLeft = !opened && !fellBack; // standing: as likely its end was to be folded up over the crease, a pleat
      const isShort = Math.hypot(sx - there.x, sy - there.y) > (withFinger() ? 40 : 30) * (isLeft ? 0.6 : 1), at = isShort ? { x: sx, y: sy } : there;
      const isElse = isShort || (opened && !['valley', 'mountain', 'multiFold'].includes(flap.step.type));
      const to = isShort ? screenToPlane(sx, sy, w, h, eye, v3(0, 0, 0), v3(0, 0, 1)) : open, isOpen = (made) => Math.hypot(made.landing.x - open.x, made.landing.y - open.y) < 0.05;
      let laid = isElse && attempt(at.x, at.y, to);
      // (where a flap was left standing nothing had clicked in: it is folded just there, not all the way over nor to the next place)
      for (const left = []; laid && isLeft && left.length < 3 && state.lastSnapId && (isOpen(laid) || gapToLanding(at.x, at.y, w, h) > 12);) {
        left.push(state.lastSnapId);
        laid = attempt(at.x, at.y, to, {}, left);
      }
      if (laid && !(isLeft && isOpen(laid)) && isFoldedBackAt(at.x, at.y, w, h, 1, fellBack || isLeft)
        && !(opened && liesAlike(now.compiledPlanar.finalState.faces, state.dragLiveCompiled.endState.faces))) {
        ways.push({ way: 'here', step: asLaid(state.dragLiveStep), done: outcomeOf(faces, state.dragLiveCompiled.endState.faces) });
      }
      if (fellBack) {
        const to = shiftedTo(held, sx, sy, w, h);
        if (to) ways.push(to);
        return ways;
      }
      const face = flap && !held.dragPicked && uv && isFlatPaper(faces) ? findHeldFace(faces, [uv.u, uv.v]) : -1;
      const made = face >= 0 && attempt(there.x, there.y, open, { dragPicked: describePicked(faces, face, 0), dragFinger: there, dragPressPt: null, dragTaken: null, dragInside: false });
      if (made?.pocket && Math.hypot(made.landing.x - open.x, made.landing.y - open.y) < 0.05) ways.push({ way: made.pocket, step: state.dragLiveStep, done: outcomeOf(faces, state.dragLiveCompiled.endState.faces) });
    } finally {
      tryingOut = false;
      Object.assign(state, now);
      [lastCam, dragStartX, dragStartY] = was;
    }
    return ways;
  }

  /** The flap that fell back, laid instead where the hand let go of it: folded elsewhere, if it was folded last. */
  function shiftedTo(held, sx, sy, w, h) {
    Object.assign(state, held, { dragHingeActive: false, dragIsUnfold: false, dragUnfoldArc: null, dragUnfoldGhost: null, dragBack: null, dragSlid: null });
    const { dragSoft: soft, freeSteps: had } = state;
    if (!soft || soft.aside || !holdAnew(soft.others, soft.flap, w, h)) return null;
    state.dragReopened.left = true;
    Object.assign(state, { dragMotion: 'fold', dragSlid: { ...soft, at: held.dragStart, held, sheet: [], reach: Infinity }, dragLiveKey: '' });
    updateDirectDragFold(sx, sy, w, h);
    const { dragLiveStep: step, dragLiveCompiled: made, dragCancelZone } = state;
    if (!step || !made || made.blocked || dragCancelZone || !foldsAlike(soft, 0) || gapToLanding(sx, sy, w, h) > (withFinger() ? 30 : 22)) return null;
    return {
      way: 'shift', step: { ...asLaid(step), ...(soft.step.note ? { note: soft.step.note } : {}), was: asItLay(had, soft.from) }, steps: soft.others,
      done: outcomeOf(state.compiledPlanar.finalState.faces, made.endState.faces),
    };
  }

  function whatElseWasMeant() {
    const { freeSteps: steps } = state;
    return (steps.length && shownSteps() === steps.length && meantElse.get(steps[steps.length - 1])?.ways) || null;
  }

  /** The pull did something else than was meant: it is taken back and done as it should have been. */
  function foldAsMeant(way) {
    const { freeSteps: now, freeRedo: redo } = state, rest = restAside, { steps, ways } = meantElse.get(now[now.length - 1]) || {}, to = ways?.find(v => v.way === way);
    if (!to) return;
    finishSettleNow();
    hideToast();
    state.freeSteps = [...(to.steps || steps)];
    paperAudio.rustle(0.6);
    triggerHaptic(10);
    if (addFreeStep(to.step, 0.22) !== false) {
      if (rest) keepRest(rest.steps, rest.from, rest.isInstead);
      return;
    }
    Object.assign(state, { freeSteps: now, freeRedo: redo, playPos: now.length, playing: false });
    rebuildCompiledTimeline();
    syncUI();
  }

  function setLastStepAngle(deg) {
    const info = getLastEditableFoldStep();
    if (!info) return;
    const clamped = Math.max(15, Math.min(180, Math.round(Number(deg) || 180)));
    if (clamped !== info.deg) changeLastStep(info.index, (step) => {
      step.angleDeg = clamped;
      if (step.type === 'multiFold' && Array.isArray(step.folds)) step.folds.forEach(sf => { sf.angleDeg = clamped; });
      for (const key of ['label', 'labelEn', 'labelKo']) if (step[key]) step[key] = replaceAngleTag(step[key], clamped);
    });
  }

  function isQuickFixFoldStep(step) {
    return !!step && !step.isPrecrease && (step.type === 'valley' || step.type === 'mountain' || step.type === 'multiFold');
  }

  /** (repeated behind, a fold goes to the front and to the back already, each with sheets of its own) */
  const isOneSided = (step) => isQuickFixFoldStep(step) && !step.behind;

  function stepHasMultiLayerScopeOption(step, index) {
    if (!isOneSided(step)) return false;
    const curScope = step.type === 'multiFold' ? (step.folds?.[0]?.layerScope || 'all') : (step.layerScope || 'all');
    if (curScope !== 'all') return true;
    const prevFaces = sheetBefore(index)?.faces;
    if (!prevFaces || prevFaces.length < 2) return false;
    const layers = new Set();
    for (const f of prevFaces) layers.add(Math.round(f.layer || 0));
    return layers.size >= 2;
  }

  /** The names of a step whose direction changed: "Valley" ↔ "Mountain", or "(behind)" for those without such a word. */
  function renameTurnedStep(step, toMountain) {
    for (const key of ['label', 'labelEn', 'labelKo', 'techniqueEn', 'techniqueKo']) {
      const name = step[key];
      if (!name) continue;
      const behind = ` (${UI_STRINGS[/[가-힣]/.test(name) ? 'ko' : 'en'].backDirSuffix})`;
      if (!toMountain) step[key] = name.replace(behind, '').replace(/Mountain/g, 'Valley').replace(/뒷면\(산\)|산(?= 접기)/g, '계곡');
      else if (/Valley|계곡/.test(name)) step[key] = name.replace(/Valley/g, 'Mountain').replace(/앞면\(계곡\)|계곡/g, '산');
      else if (key.startsWith('label') && !name.includes(behind)) step[key] = name + behind;
    }
  }

  function flipLastStepDirection() {
    const info = getLastEditableFoldStep();
    if (!info || !isOneSided(info.step)) return;
    changeLastStep(info.index, (step) => {
      const many = step.type === 'multiFold' && Array.isArray(step.folds);
      const next = (many ? step.folds[0]?.foldType : step.type) === 'mountain' ? 'valley' : 'mountain';
      if (many) step.folds.forEach(sf => { sf.foldType = sf.foldType === 'mountain' ? 'valley' : 'mountain'; });
      else {
        step.type = next;
        if (step.foldDir) step.foldDir = next;
        if (step.creaseType) step.creaseType = next;
      }
      renameTurnedStep(step, next === 'mountain');
    }, t('toastStepFlipped'));
  }

  function toggleLastStepLayerScope() {
    const info = getLastEditableFoldStep();
    if (!info || !isOneSided(info.step)) return;
    const curScope = info.step.type === 'multiFold' ? (info.step.folds?.[0]?.layerScope || 'all') : (info.step.layerScope || 'all');
    const nextScope = curScope === 'all' ? resolveWorldLayerScope('top') : 'all';
    changeLastStep(info.index, (step) => {
      for (const own of step.folds || [step]) {
        own.layerScope = nextScope;
        if (own.lead !== undefined) own.heldWith = own.heldWith.slice(0, own.lead);
        delete own.pile;
        delete own.lead;
        if (nextScope !== 'all') continue;
        delete own.targetLayer;
        if (own.heldUV && !own.planeNormal) own.pile = true;
      }
    }, t('toastStepScopeToggled', nextScope === 'all'));
  }

  function convertLastStepToPrecrease() {
    const info = getLastEditableFoldStep();
    if (!info || !isQuickFixFoldStep(info.step)) return;
    changeLastStep(info.index, (step) => {
      if (step.type === 'multiFold') {
        step.isPrecrease = true;
        return;
      }
      const prevDir = step.type === 'mountain' ? 'mountain' : 'valley';
      step.type = 'precrease';
      step.foldDir = prevDir;
      step.creaseType = prevDir;
      step.angleDeg = 180;
      step.labelEn = prevDir === 'mountain' ? 'Back Pre-crease' : 'Pre-crease';
      step.labelKo = prevDir === 'mountain' ? '뒤로 접었다 펴기' : '접었다 펴기';
      step.techniqueEn = step.labelEn;
      step.techniqueKo = step.labelKo;
      if (step.label) step.label = state.lang === 'ko' ? step.labelKo : step.labelEn;
    }, t('toastStepToPrecrease'));
  }

  // The fold seen from the edge of its sheets: laid over, in between them, around them, spread, in a pocket
  const FOLD_WAY_ICONS = Object.fromEntries(Object.entries({
    plain: '<path d="M2 17h14M2 13h14a3.5 3.5 0 0 0 0-7h-8"/>',
    inside: '<path d="M2 5h20M2 19h20"/><path d="M22 12H9m4-4-4 4 4 4"/>',
    outside: '<path d="M8 10h14M8 14h14"/><path d="M15 5H6a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h9"/>',
    squash: '<path d="M12 4 3 12l9 8 9-8z"/><path d="M12 4v16"/>',
    petal: '<path d="M12 3 5 12l7 9 7-9z"/><path d="M5 12h14"/>',
    tuck: '<path d="M2 6h13M2 18h20"/><path d="M20 12H7m4-4-4 4 4 4"/>',
    slip: '<path d="M3 11v9h18v-9M3 11h5m8 0h5"/><path d="M12 3v12m-4-4 4 4 4-4"/>',
    stand: '<path d="M2 20h20M12 20V4"/><path d="m8 8 4-4 4 4"/>',
    shift: '<path d="M2 18h20"/><path d="M4 9h15m-4-4 4 4-4 4"/>',
    pile: '<path d="M2 18h13a6.5 6.5 0 0 0 0-13H8"/><path d="M2 14h13a2.5 2.5 0 0 0 0-5H8"/>',
    behind: '<path d="M2 11h13a3 3 0 0 0 0-6H8"/><path d="M2 13h13a3 3 0 0 1 0 6H8"/>',
    rest: '<path d="M4 5v14l7-7zM13 5v14l7-7z"/>',
  }).map(([k, d]) => [k, `<svg class="way-svg" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`]));
  const MOUTH_ICONS = Object.fromEntries(Object.entries({
    across: '<path d="M9 5 3 12l6 7M15 5l6 7-6 7"/>',
    along: '<path d="m5 9 7-6 7 6M5 15l7 6 7-6"/>',
    shut: '<path d="M12 3v18M3 12h18"/>',
  }).map(([k, d]) => [k, `<svg class="way-svg" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`]));

  const PLEAT_ICONS = Object.fromEntries(Object.entries({
    ridges: '<path d="m2 16 4-8 4 8 4-8 4 8 4-8"/>',
    screen: '<path d="M3 5v13l6 2V7zM9 7l6-2v13l-6 2M15 5l6 2v13l-6-2"/>',
    fan: '<path d="M12 21 3 9c5-5 13-5 18 0zM12 21 8.5 6M12 21l3.5-15"/>',
  }).map(([k, d]) => [k, `<svg class="way-svg" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`]));

  let barIsNew = 0, lastCtxBarSig = '', lastCtxShown = []; // what the bar shows: its state, and the ways to fold that are on its buttons
  let lastFoldAsked = -1; // the number of folds when more was offered for the last one
  let ctxPlaces = null; // the buttons for the last fold in their places, while it is tried this way and that: { folds, sheets, ways, press }, see inPlace
  let picturesFrom = ''; // from where the paper is seen in the pictures on the buttons
  const pictureEye = () => ({ isBack: isViewingBackSide(), spin: Math.round(state.camera.spin * 8) / 8 });
  /** A finger on its way to the paper must not hit buttons that have only just come up there: for a moment it goes through them. */
  function comesUp(bar) {
    bar.classList.add('is-new');
    clearTimeout(barIsNew);
    barIsNew = setTimeout(() => bar.classList.remove('is-new'), 300);
  }

  /** Too many pictures for one row on a phone: they get smaller, and at last they stand in two rows. Beside the paper (on a phone lying on its side) it is the height that counts. */
  function fitBar(bar) {
    const row = bar.querySelector('.ctx-ways');
    for (const size of ['is-tight', 'is-tiny', 'is-narrow', 'is-split']) if (row && row.scrollWidth > row.clientWidth + 1) row.classList.add(size);
    if (bar.scrollHeight > bar.clientHeight + 1) bar.classList.add('is-low');
    // (a line between two groups is for those that stand side by side)
    const isRow = getComputedStyle(bar).flexDirection === 'row', middle = (el) => { const q = el.getBoundingClientRect(); return (q.top + q.bottom) / 2; };
    for (const { previousElementSibling: one, nextElementSibling: other, classList } of bar.querySelectorAll(':scope > .ctx-sep')) classList.toggle('is-end', isRow && !(one && other && Math.abs(middle(one) - middle(other)) < 9));
    const [first, last] = row ? [] : [bar.firstElementChild, bar.lastElementChild].map(el => el.getBoundingClientRect());
    bar.classList.toggle('is-wrapped', !!first && last.top > first.bottom);
  }

  function updateFreeContextBar() {
    const bar = $('free-context-bar');
    if (!bar) return;
    const hide = state.mode !== 'free'
      || state.dragFoldActive
      || state.pull3DActive
      || state.cut
      || state.angleScrubActive;
    if (hide) {
      bar.style.display = 'none';
      syncPressCreaseButton();
      return;
    }
    if (state.sheetFan?.pinned) return; // (its numbers have found their places beside the bar as it is)

    const isLine = isLineMode();
    const lineReady = isLine && !!(state.pickP1 && state.pickP2);
    if (!lineReady) lineWays.isOpen = false;
    const hasSpringback = Boolean(state.paperPhysics && state.unpressedSpringback && !state.playing);

    // 0. If user scrubbed timeline to an earlier step, offer 1-tap "Fork from Step N"!
    const scrubbedStep = shownSteps();
    if (!state.playing && state.freeSteps.length > 0 && scrubbedStep < state.freeSteps.length && !state.pickP1) {
      bar.style.display = 'flex';
      const isMended = isMendedAt(scrubbedStep, state.freeSteps), sig = `fork:${state.lang}:${scrubbedStep}:${isMended ? 1 : 0}`;
      if (sig !== lastCtxBarSig) {
        lastCtxBarSig = sig;
        bar.classList.remove('is-low');
        const strong = (is) => (is ? ' active-skill' : ''); // (what comes next as a rule)
        bar.innerHTML = `<span class="ctx-row"><button class="ctx-chip${strong(isMended)}" data-ctx-play-on="1">${FOLD_WAY_ICONS.rest}${t('playOnBtn')}</button>
          <button class="ctx-chip${strong(!isMended)}" data-ctx-fork="${scrubbedStep}">${t('forkStepBtn', scrubbedStep)}</button></span>`;
      }
      syncPressCreaseButton();
      return;
    }

    // Scissors: which part is to stay, and what it looks like unfolded
    if (state.freeInteractMode === 'cut') {
      const parts = shownSteps() >= state.freeSteps.length && !state.playing && partsOfLastCut(), wasShut = bar.style.display === 'none';
      bar.style.display = parts ? 'flex' : 'none';
      if (parts) {
        const base = sheetBefore(state.freeSteps.length - 1), canUnfold = state.compiledPlanar.activeFoldCount > 0, last = state.freeSteps[state.freeSteps.length - 1];
        const sig = `cut:${state.lang}:${state.freeSteps.length}:${JSON.stringify([last.lines || [last.p1, last.p2], pictureEye(), state.frontColor, state.backColor])}`;
        if (sig !== lastCtxBarSig) {
          lastCtxBarSig = sig;
          picturesFrom = JSON.stringify(pictureEye());
          const pics = picturesOfWays(parts.map(({ faces }) => outcomeOf(base.faces, faces)), { ...pictureEye(), front: state.frontColor, back: state.backColor });
          const names = t(Math.abs(parts[0].area - parts[1].area) < 1e-3 ? 'cutHalves' : 'cutParts');
          bar.classList.remove('is-low');
          bar.innerHTML = `<span class="ctx-ways" role="group" aria-label="${t('cutKeepTitle')}">${names
            .map((name, k) => `<button class="ctx-chip has-pic" data-ctx-part="${k}">${pics[k] || ''}<span>${name}</span></button>`).join('')}
            ${canUnfold ? `<span class="ctx-sep"></span><span class="ctx-sheets"><button class="ctx-chip" data-ctx-unfold-all="1">${t('btnUnfoldAll')}</button></span>` : ''}</span>`;
          fitBar(bar);
        }
        if (wasShut) comesUp(bar);
        const isOwn = ({ step }) => (last.lines ? !step.isOther === !last.isOther : step.side === last.side);
        bar.querySelectorAll('[data-ctx-part]').forEach(b => {
          const on = isOwn(parts[+b.dataset.ctxPart]);
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', String(on));
        });
      }
      syncPressCreaseButton();
      return;
    }

    // The paper fortune teller has a mouth to open and shut
    const pockets = shownSteps() >= state.freeSteps.length && state.compiledPlanar?.pockets;
    if (pockets) {
      bar.style.display = 'flex';
      const sig = `mouth:${state.lang}`;
      if (sig !== lastCtxBarSig) {
        lastCtxBarSig = sig;
        bar.classList.remove('is-low');
        bar.innerHTML = `<span class="ctx-ways" role="group" aria-label="${t('mouthTitle')}">${['across', 'along', 'shut']
          .map(way => `<button class="ctx-chip" data-ctx-mouth="${way}">${MOUTH_ICONS[way]}${t('mouthWays')[way]}</button>`).join('')}</span>`;
      }
      const rest = pocketsAtRest(pockets.isMouthUp), s = state.mouth?.to ?? mouthOf(pockets.open, rest), isOpen = Math.max(...pockets.open) > rest + 0.05;
      if (lastCam) mouthAcross = mouthWayAcross(pockets);
      const way = Math.abs(s) >= 0.1 ? (Math.sign(s) === mouthAcross ? 'across' : 'along') : state.mouth || !isOpen ? 'shut' : '';
      bar.querySelectorAll('[data-ctx-mouth]').forEach(b => {
        b.classList.toggle('active', b.dataset.ctxMouth === way);
        b.setAttribute('aria-pressed', String(b.dataset.ctxMouth === way));
      });
      syncPressCreaseButton();
      return;
    }

    // Pleated paper lies, stands or is held together at one end
    const pleats = shownSteps() >= state.freeSteps.length && state.compiledPlanar?.pleats;
    if (pleats) {
      bar.style.display = 'flex';
      const sig = `pleats:${state.lang}`;
      if (sig !== lastCtxBarSig) {
        lastCtxBarSig = sig;
        bar.classList.remove('is-low');
        bar.innerHTML = `<span class="ctx-ways" role="group" aria-label="${t('pleatTitle')}">${Object.keys(PLEATS)
          .map(as => `<button class="ctx-chip" data-ctx-pleats="${as}">${PLEAT_ICONS[as]}${t('pleatWays')[as]}</button>`).join('')}</span>`;
      }
      const { as } = state.pleat?.form || pleats.form;
      bar.querySelectorAll('[data-ctx-pleats]').forEach(b => {
        b.classList.toggle('active', b.dataset.ctxPleats === as);
        b.setAttribute('aria-pressed', String(b.dataset.ctxPleats === as));
      });
      syncPressCreaseButton();
      return;
    }

    if (isBlownUp()) {
      bar.style.display = 'none';
      syncPressCreaseButton();
      return;
    }

    // Hand mode: the paper itself is the interface. The only choice left is what pulling a flap means.
    if (isHandMode()) {
      const canSwing = (state.compiledPlanar?.activeFoldCount || 0) > 0 && !shapingStep();
      const armedPre = state.freeTool === 'precrease';
      const last = state.freeSteps[state.freeSteps.length - 1], meant = whatElseWasMeant(), more = pleatsLeft(), rest = laterFoldsAnew();
      if (ctxPlaces?.folds !== state.freeSteps.length) ctxPlaces = null;
      const all = { ways: waysOfLastFold(), stands: standInsteadOfLast(), other: otherPileOfLast(), behind: behindOfLast() }, standing = all.stands && standOfLast(all.stands);
      if (state.freeSteps.length) paperAsked = 'shapes';
      if (!state.freeSteps.length && !armedPre && isMobileViewport()) {
        const { width, height, rotationDeg } = state.freePaper;
        const wasShut = bar.style.display === 'none', sig = `papers:${state.lang}:${paperAsked}:${state.frontColor}:${state.backColor}:${state.paperPattern}${paperAsked === 'shapes' ? '' : `:${width}:${height}:${rotationDeg}`}`;
        bar.style.display = 'flex';
        if (sig !== lastCtxBarSig) {
          lastCtxBarSig = sig;
          bar.classList.remove('is-low');
          bar.innerHTML = `<span class="ctx-ways" role="group" aria-label="${t('papersTitle')}">${paperChips()}</span>`;
          fitBar(bar);
        }
        if (wasShut) comesUp(bar);
        bar.querySelectorAll('[data-ctx-paper], [data-ctx-color], [data-ctx-pattern]').forEach(b => {
          const { ctxPaper, ctxColor, ctxPattern } = b.dataset;
          const on = ctxPaper ? ctxPaper === state.freePaper.presetId : ctxPattern ? ctxPattern === state.paperPattern : PAPER_PRESETS.find(p => p.id === ctxColor).front === state.frontColor;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', String(on));
        });
        syncPressCreaseButton();
        return;
      }
      if (!canSwing && !armedPre && !meant && !rest) {
        bar.style.display = 'none';
        syncPressCreaseButton();
        return;
      }
      const wasThere = bar.style.display !== 'none', hadWays = wasThere && !!bar.querySelector('.ctx-ways');
      bar.style.display = 'flex';
      if (!wasThere) comesUp(bar);
      // What else may be done with the last fold comes all at once: nothing moves under a finger on its way there
      const isSeeking = [waysKnown, standSeen, pilesKnown, behindKnown, ...(restAside ? [restAside.known] : [])].some(known => known.get(last)?.isDone === false), isStillThere = lastFoldAsked === state.freeSteps.length && bar.querySelector('.ctx-ways:not(.ctx-meant)');
      if (isSeeking && isStillThere) { syncPressCreaseButton(); return; }
      const { ways, stands, other, behind } = isSeeking ? {} : all;
      lastFoldAsked = ways || stands || other || behind ? state.freeSteps.length : -1;
      // (its button stays where it was, with a tick: a second tap must not hit what would move up)
      const isPressed = !hasSpringback && !!pressedFold && pressedFold === last;
      const eye = { ...pictureEye(), front: state.frontColor, back: state.backColor };
      const sig = `hand:${state.lang}:${canSwing ? 1 : 0}:${hasSpringback ? (state.unpressedSpringback.isTold ? 3 : 1) : isPressed ? 2 : 0}:${armedPre ? 1 : 0}:${other ? 1 : 0}:${behind ? 1 : 0}:${more ? 1 : 0}:${rest?.more || 0}:${JSON.stringify(eye)}`;
      const shown = [ways, stands, stands && standing, meant].map(q => q || null);
      if (sig !== lastCtxBarSig || shown.some((q, i) => q !== lastCtxShown[i])) {
        lastCtxBarSig = sig;
        lastCtxShown = shown;
        picturesFrom = ways || stands || meant ? JSON.stringify(pictureEye()) : '';
        // Every way with a small picture of what comes out
        const drawn = (list) => { const known = list.filter(q => q.done), pics = picturesOfWays(known.map(q => q.done), eye); return list.map(q => pics[known.indexOf(q)]); };
        const chip = (what, title, icon, name, pic) => `
            <button class="ctx-chip${pic ? ' has-pic' : ''}" ${what} title="${title}">${pic || icon}<span>${name}</span></button>`;
        // While one and the same fold is tried this way and that every button stays in its place: what does not go along with the others is but faded
        const before = ctxPlaces, faded = (html) => html.replace('class="', 'aria-disabled="true" class="is-off ');
        const inPlace = (had, now) => { const all = new Map([...(had || []), ...now]); return { all, html: [...all].map(([key, html]) => (now.has(key) ? html : faded(html))) }; };
        const offered = ways || (stands || before?.ways.size ? [{ way: '', done: outcomeOf(sheetBefore(state.freeSteps.length - 1).faces, state.compiledPlanar.finalState.faces) }] : []);
        const pics = drawn(offered), wayChips = offered.map(({ way }, i) => [way, chip(`data-ctx-way="${way}"`, t('foldWayTitles')[way || 'plain'], FOLD_WAY_ICONS[way || 'plain'], t('foldWayNames')[way || 'plain'], pics[i])]);
        if (stands) wayChips.splice(1, 0, ['stand', chip(`data-ctx-stand="${stands.deg}"`, t(stands.own ? 'standWingTitle' : 'standInsteadTitle'), FOLD_WAY_ICONS.stand, t('handStandLabel', stands.deg), standing && picturesOfWays([standing], eye)[0])]);
        const sheetChips = [other && ['pile', chip('data-ctx-pile="1"', t('pileTitle'), FOLD_WAY_ICONS.pile, t('pileAll'))], behind && ['behind', chip('data-ctx-behind="1"', t('behindTitle'), FOLD_WAY_ICONS.behind, t('behindToo'))]].filter(Boolean);
        const { all: allWays, html: chips } = inPlace(before?.ways, new Map(wayChips)), { all: allSheets, html: sheets } = inPlace(before?.sheets, new Map(sheetChips));
        const press = !hasSpringback && !isPressed && !!before?.press;
        ctxPlaces = isSeeking || !(allWays.size || allSheets.size) ? null : { folds: state.freeSteps.length, sheets: allSheets, ways: allWays, press: hasSpringback || isPressed || press };
        if (sheets.length) chips.unshift(`
            <span class="ctx-sheets">${sheets.join('')}</span>${chips.length ? '<span class="ctx-sep"></span>' : ''}`);
        const meantPics = drawn(meant || []);
        const instead = (meant || []).map(({ way }, i) => chip(`data-ctx-meant="${way}"`, t('meantElseTitles')[way], FOLD_WAY_ICONS[way] || FOLD_WAY_ICONS.plain, way === 'here' ? t('meantHere') : way === 'shift' ? t('meantShift') : t('foldWayNames')[way], meantPics[i]));
        bar.classList.remove('is-low');
        const group = (title, list, more = '') => (list.length ? `<span class="ctx-ways${more}" role="group" aria-label="${title}"><span class="ctx-lbl">${title}</span>${list.join('')}</span><span class="ctx-sep"></span>` : '');
        bar.innerHTML = `
          ${group(t('foldWaysTitle'), chips)}${group(t('meantElseTitle'), instead, ' ctx-meant')}
          ${canSwing ? `
            <span class="ctx-switch" role="group" aria-label="${t('handFlapTitle')}" title="${t('handFlapTitle')}"><span class="ctx-lbl">${t('handFlap')}</span>
            <span class="ctx-pair"><button class="ctx-chip" data-ctx-flap="swing" title="${t('handFlapSwingTitle')}">${t('handFlapSwing')}</button>
            <button class="ctx-chip" data-ctx-flap="crease" title="${t('handFlapCreaseTitle')}">${t('handFlapCrease')}</button></span></span>` : ''}
          ${more ? `<span class="ctx-sep"></span><button class="ctx-chip" data-ctx-pleat-on="1" title="${t('pleatOnTitle')}">${PLEAT_ICONS.ridges}${t('pleatOn')}</button>` : ''}
          ${rest ? `<span class="ctx-sep"></span><button class="ctx-chip" data-ctx-rest="1" title="${t('foldRestTitle')}">${FOLD_WAY_ICONS.rest}${t('foldRest')}</button>` : ''}
          ${hasSpringback ? `<span class="ctx-sep"></span><button class="ctx-chip ctx-press-crease${state.unpressedSpringback.isTold ? ' is-told' : ''}" data-ctx-press-crease="1" title="${t('pressCreaseTitle')}">${t('ctxPressCrease')}</button>` : ''}
          ${isPressed ? `<span class="ctx-sep"></span><button class="ctx-chip ctx-pressed" aria-disabled="true">${t('ctxPressCrease').replace('✦', '✓')}</button>` : ''}
          ${press ? `<span class="ctx-sep"></span><button class="is-off ctx-chip ctx-press-crease" aria-disabled="true">${t('ctxPressCrease')}</button>` : ''}
          ${armedPre ? `${canSwing ? '<span class="ctx-sep"></span>' : ''}<button class="ctx-chip active-skill" data-ctx-reset-tool="1">${t('toolPrecreaseName')} ✕</button>` : ''}
        `;
        if (!hadWays && chips.length + instead.length) comesUp(bar);
        fitBar(bar);
      }
      bar.querySelectorAll('[data-ctx-way]').forEach(b => {
        const on = b.dataset.ctxWay === wayOfFold(state.freeSteps[state.freeSteps.length - 1]);
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      bar.querySelectorAll('[data-ctx-stand]').forEach(b => {
        const on = !!stands && !stands.own && wayOfFold(last) === 'stand';
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      bar.querySelectorAll('[data-ctx-pile]').forEach(b => {
        const on = !!handsOwn(state.freeSteps[state.freeSteps.length - 1]).pile;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      bar.querySelectorAll('[data-ctx-behind]').forEach(b => {
        const on = !!state.freeSteps[state.freeSteps.length - 1].behind;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      bar.querySelectorAll('[data-ctx-flap]').forEach(b => {
        const on = b.dataset.ctxFlap === state.handFlapAction;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      syncPressCreaseButton();
      return;
    }

    const rawLastEdit = (!state.pickP1 && !state.pleatFirstLine) ? getLastEditableFoldStep() : null;
    const lastEdit = (rawLastEdit && rawLastEdit.index !== state.dismissedPostFoldStepIdx) ? rawLastEdit : null;
    if (!isLine && !lastEdit && !hasSpringback) {
      bar.style.display = 'none';
      syncPressCreaseButton();
      return;
    }

    const isPlainTool = state.freeTool === 'valley' || state.freeTool === 'mountain';
    const armedSkillLbl = isPlainTool ? '' : armedToolName();
    const isMtn = state.freeFoldDir === 'mountain';

    // 1. A line is drawn on the paper: which way and how far it is folded there, and what else can be done along it
    if (lineReady) {
      bar.style.display = 'flex';
      const isOpen = isPlainTool && lineWays.isOpen, ways = isOpen ? waysAlongLine() : null, hasDir = !isMobileViewport(), deg = state.freeAngle; // (on a phone the direction stands in the row below)
      const eye = { ...pictureEye(), front: state.frontColor, back: state.backColor };
      const sig = `ready:${state.lang}:${hasDir ? 1 : 0}:${armedSkillLbl}:${deg}:${isOpen ? JSON.stringify(eye) : ''}`;
      if (sig !== lastCtxBarSig || ways !== lastCtxShown[0]) {
        lastCtxBarSig = sig;
        lastCtxShown = [ways];
        picturesFrom = isOpen ? JSON.stringify(pictureEye()) : '';
        const pics = picturesOfWays((ways || []).map(q => q.done), eye), names = t('lineWayNames'), titles = t('lineWayTitles');
        const list = (ways || []).map(({ tool }, i) => `<button class="ctx-chip has-pic" data-ctx-along="${tool}" title="${titles[tool]}">${pics[i]}<span>${names[tool]}</span></button>`);
        bar.classList.remove('is-low');
        bar.innerHTML = `
          ${isOpen ? `<span class="ctx-ways" role="group" aria-label="${t('ctxMoreWays')}">${list.join('') || `<span class="ctx-note">${t(ways ? 'ctxNoWays' : 'ctxSeekWays')}</span>`}</span><span class="ctx-sep"></span>` : ''}
          ${hasDir ? '<button class="ctx-chip ctx-dir" data-ctx-dir="1"></button><span class="ctx-sep"></span>' : ''}
          <span class="ctx-row">${[45, 90, 180].map(q => `<button class="ctx-chip${q === deg ? ' active' : ''}" data-ctx-angle="${q}">${q}°</button>`).join('')}
          ${[45, 90, 180].includes(deg) ? '' : `<span class="ctx-chip active">${deg}°</span>`}</span>
          <span class="ctx-sep"></span>
          <span class="ctx-row">${armedSkillLbl ? `<button class="ctx-chip active-skill" data-ctx-reset-tool="1">${armedSkillLbl} ✕</button>`
            : `<button class="ctx-chip${isOpen ? ' active-skill' : ''}" data-ctx-more="1" aria-expanded="${isOpen}">${t('ctxMoreWays')} ${isOpen ? '▾' : '▴'}</button>`}
          <button class="ctx-chip ctx-cancel" data-ctx-clear="1" aria-label="${t('ariaCancel')}">✕</button></span>
        `;
        fitBar(bar);
      }
      const dirChip = bar.querySelector('[data-ctx-dir]');
      if (dirChip) {
        dirChip.textContent = isMtn ? t('mobMountain') : t('mobValley');
        dirChip.classList.toggle('ctx-dir-back', isMtn);
        dirChip.classList.toggle('ctx-dir-front', !isMtn);
      }
      syncPressCreaseButton();
      return;
    }

    // 2. Just completed a fold: Unified Post-Fold Bar (✦ Press Crease · Flip Side · All/Top 1 · Angle · Crease Only)
    if (lastEdit) {
      bar.style.display = 'flex';
      const isQuickFix = isQuickFixFoldStep(lastEdit.step), canTurn = isOneSided(lastEdit.step);
      const showScopeToggle = stepHasMultiLayerScopeOption(lastEdit.step, lastEdit.index);
      const curScope = lastEdit.step.type === 'multiFold'
        ? (lastEdit.step.folds?.[0]?.layerScope || 'all')
        : (lastEdit.step.layerScope || 'all');
      const isBehind = (lastEdit.step.type === 'multiFold' ? lastEdit.step.folds?.[0]?.foldType : lastEdit.step.type) === 'mountain';
      const isPresetDeg = [45, 90, 180].includes(lastEdit.deg), rest = laterFoldsAnew();
      const sig = `post:${state.lang}:${lastEdit.index}:${hasSpringback ? 1 : 0}:${rest ? 1 : 0}:${isQuickFix ? 1 : 0}${canTurn ? (isBehind ? 2 : 1) : 0}:${showScopeToggle ? curScope : 'n'}:${isPresetDeg ? 'p' : lastEdit.deg}:${armedSkillLbl}`;
      if (sig !== lastCtxBarSig) {
        lastCtxBarSig = sig;
        bar.classList.remove('is-low');
        bar.innerHTML = `
          ${hasSpringback ? `<button class="ctx-chip ctx-press-crease" data-ctx-press-crease="1" title="${t('pressCreaseTitle')}">${t('ctxPressCrease')}</button><span class="ctx-sep"></span>` : ''}
          ${rest ? `<button class="ctx-chip" data-ctx-rest="1" title="${t('foldRestTitle')}">${FOLD_WAY_ICONS.rest}${t('foldRest')}</button><span class="ctx-sep"></span>` : ''}
          ${canTurn || showScopeToggle ? `<span class="ctx-row">${canTurn ? `<button class="ctx-chip ctx-flip" data-ctx-flip="1">${t(isBehind ? 'ctxFoldOver' : 'ctxFoldBehind')}</button>` : ''}
          ${showScopeToggle ? `<button class="ctx-chip ctx-scope" data-ctx-toggle-scope="1">${t(curScope === 'all' ? 'pileOne' : 'pileAll')}</button>` : ''}</span><span class="ctx-sep"></span>` : ''}
          <span class="ctx-row">${[45, 90, 180].map(q => `<button class="ctx-chip" data-ctx-last-angle="${q}">${q}°</button>`).join('')}
          ${!isPresetDeg ? `<span class="ctx-chip active">${lastEdit.deg}°</span>` : ''}</span>
          ${isQuickFix || armedSkillLbl ? '<span class="ctx-sep"></span>' : ''}
          <span class="ctx-row">${isQuickFix ? `<button class="ctx-chip" data-ctx-to-precrease="1">${t('ctxToPrecrease')}</button>` : ''}
          ${armedSkillLbl ? `<button class="ctx-chip active-skill" data-ctx-reset-tool="1">${armedSkillLbl} ✕</button>` : ''}
          <button class="ctx-chip ctx-cancel" data-ctx-dismiss-post="1" aria-label="${t('ariaClose')}">✕</button></span>
        `;
        fitBar(bar);
      }
      bar.querySelectorAll('[data-ctx-last-angle]').forEach(b => {
        b.classList.toggle('active', Number(b.dataset.ctxLastAngle) === lastEdit.deg);
      });
      syncPressCreaseButton();
      return;
    }

    // 3. Idle on Desktop: zero duplication unless an advanced skill or unpressed springback is active
    const mob = isMobileViewport();
    if (!mob) {
      if (!armedSkillLbl && !hasSpringback) {
        bar.style.display = 'none';
        syncPressCreaseButton();
        return;
      }
      bar.style.display = 'flex';
      const sig = `desk-armed:${state.lang}:${hasSpringback ? 1 : 0}:${armedSkillLbl}`;
      if (sig !== lastCtxBarSig) {
        lastCtxBarSig = sig;
        bar.innerHTML = `
          ${hasSpringback ? `<button class="ctx-chip ctx-press-crease" data-ctx-press-crease="1" title="${t('pressCreaseTitle')}">${t('ctxPressCrease')}</button>` : ''}
          ${(hasSpringback && armedSkillLbl) ? `<span class="ctx-sep"></span>` : ''}
          ${armedSkillLbl ? `<button class="ctx-chip active-skill" data-ctx-reset-tool="1">${armedSkillLbl} ✕</button>` : ''}
        `;
      }
      syncPressCreaseButton();
      return;
    }

    // 4. Idle on Mobile (drawer closed): what the line clicks to (+ Press Crease)
    bar.style.display = 'flex';
    const sig = `mob-idle:${state.lang}:${hasSpringback ? 1 : 0}:${armedSkillLbl}`;
    if (sig !== lastCtxBarSig) {
      lastCtxBarSig = sig;
      bar.innerHTML = `
        ${hasSpringback ? `<button class="ctx-chip ctx-press-crease" data-ctx-press-crease="1">${t('ctxPressCrease')}</button><span class="ctx-sep"></span>` : ''}
        <span class="ctx-lbl">${t('ctxScale')}</span>
        <span class="ctx-row"><button class="ctx-chip" data-ctx-scale="tenth">10%</button>
        <button class="ctx-chip" data-ctx-scale="third">1/3</button>
        <button class="ctx-chip" data-ctx-scale="eighth">1/8</button></span>
        ${armedSkillLbl ? `<span class="ctx-sep"></span><button class="ctx-chip active-skill" data-ctx-reset-tool="1">${armedSkillLbl} ✕</button>` : ''}
      `;
    }
    bar.querySelectorAll('[data-ctx-scale]').forEach(b => {
      b.classList.toggle('active', b.dataset.ctxScale === state.lineScaleMode);
    });
    syncPressCreaseButton();
  }

  /** Say what the hands can do now. A hint that takes two lines breaks between its parts, not within them. */
  function sayHint(text) {
    const el = $('free-guide-text');
    if (el.textContent === text) return;
    const parts = text.split(' · ');
    el.replaceChildren(...parts.flatMap((part, i) => {
      const span = document.createElement('span'), dot = document.createElement('i');
      dot.textContent = ' ·';
      span.append(part, ...(i < parts.length - 1 ? [dot] : []));
      return i ? [' ', span] : [span];
    }));
  }

  /** How it is played with. */
  function toyHint() {
    const { pockets } = state.compiledPlanar;
    if (!pockets) return t(withFinger() ? 'bannerPleatsMobile' : 'bannerPleats');
    return t(!pockets.isMouthUp ? 'bannerMouthDown' : withFinger() ? 'bannerMouthMobile' : 'bannerMouth');
  }

  function updateFreeBanner() {
    if (glance) { glance.told = true; return; }
    const banner = $('free-guide-banner');
    if (state.mode !== 'free') {
      if (state.mode === 'library' && state.practice.active) {
        const total = getActiveModel().steps.length;
        const cur = Math.min(total, state.practice.stepIdx + 1);
        const isActionStep = state.practice.guides.length > 0 && state.practice.guides[0].type === 'action';
        const turnsOver = getActiveModel().steps[cur - 1].type === 'flip';
        banner.style.display = 'flex';
        const { type } = getActiveModel().steps[cur - 1], isPlain = !isActionStep && ['valley', 'mountain', 'precrease', 'multiFold'].includes(type);
        sayHint(t(turnsOver ? 'practiceFlipBanner' : !isPlain ? 'practiceActionBanner' : foldsBehind() ? 'practiceBehindBanner' : 'practiceBanner', cur, total, type === 'multiFold'));
      } else {
        const toy = state.mode === 'library' && toyHere();
        banner.style.display = toy ? 'flex' : 'none';
        if (toy) sayHint(toyHint());
      }
      banner.classList.remove('has-help');
      updateFreeContextBar();
      return;
    }
    banner.style.display = 'flex';
    toldLook = isLookedAt();
    banner.classList.toggle('has-help', isHandMode() && !state.dragFoldActive && !state.sheetFan && !state.creaseRub && !state.playing);
    const canUnfold = (state.compiledPlanar?.activeFoldCount || 0) > 0;
    if (state.pull3DActive) {
      sayHint(t(state.pull3DStep?.bag ? 'pull3dBlowBadge' : 'pull3dLiveBadge', Math.round(state.pull3DProgress * 100)));
    } else if (toyOf(state.compiledPlanar) && shownSteps() >= state.freeSteps.length) {
      sayHint(toyHint());
    } else if (!isHandMode() && isBlownUp() && shownSteps() >= state.freeSteps.length) {
      sayHint(t('bannerHandShaped'));
    } else if (isHandMode() && !(state.dragFoldActive && !state.dragHingeActive)) {
      const tight = isMobileViewport();
      if (state.dragHingeActive) {
        const plies = pliesInHand();
        sayHint(state.dragHingeHeld ? t('bannerHandStand') : plies > 1 ? t('bannerHandSwingPlies', plies) : isMarkedAhead() ? t('bannerHandSwingBack', state.dragByEdge) : t('bannerHandSwing'));
      } else if (state.sheetFan) {
        const fan = state.sheetFan;
        const n = fan.hover ?? (fan.selected === 'all' ? 'all' : fan.selected?.picked.n) ?? null;
        sayHint(n === null || n === 'more' ? t('bannerSheetFan', fan.units[fan.units.length - 1].n + 1)
          : n === 'all' ? t('bannerSheetAll')
            : t('bannerSheetPicked', n + 1));
      } else if (state.creaseRub) {
        sayHint(t('bannerHandRubbing'));
      } else if (!state.playing && shownSteps() < state.freeSteps.length) {
        const at = shownSteps(), { type, p1, folds } = state.freeSteps[at - 1] || {};
        sayHint(t('bannerLookingBack', at, state.freeSteps.length - at, !!(p1 || folds) && !/^(cut|precrease)$/.test(type)));
      } else if (toldLook && state.autoOrbit) {
        sayHint(t('bannerSpinning'));
      } else if (shapingStep()) {
        sayHint(t('bannerHandShaped'));
      } else if (toldLook) {
        sayHint(t('bannerLookAround'));
      } else if (state.paperPhysics && state.unpressedSpringback?.isTold && !state.playing) {
        sayHint(t('bannerHandRubHint'));
      } else if (state.freeMirror) {
        sayHint(t('bannerDragMirrorHint'));
      } else if (state.freeTool === 'precrease') {
        sayHint(t('bannerHandPrecrease'));
      } else if (state.handTakesPile && getCurrentMaxStackLayers() >= 2) {
        sayHint(t('bannerHandPile'));
      } else if (canUnfold) {
        sayHint(state.handFlapAction === 'crease'
          ? t('bannerHandNewCrease')
          : t(tight ? 'bannerHandFoldedMobile' : 'bannerHandFolded'));
      } else {
        sayHint(t(tight ? 'bannerHandIdleMobile' : 'bannerHandIdle'));
      }
    } else if (isHandMode()) { // the paper is on its way over
      if (state.dragCancelZone) {
        sayHint(t(state.dragReopened ? 'bannerHandOpened' : state.dragHome ? 'bannerDragHome' : state.dragOutwards ? 'bannerDragInward' : 'bannerDragCancel'));
      } else if (state.dragIsUnfold) {
        sayHint(isMarkedAhead() ? t('bannerHandSwingBack', state.dragByEdge) : t('bannerDragUnfoldActive'));
      } else if (state.dragSlid && !state.dragLiveCompiled?.blocked) {
        sayHint(t(withFinger() ? 'bannerSlideMobile' : 'bannerSlide'));
      } else if (state.dragPlaced?.turned) {
        sayHint(t('bannerTurn'));
      } else {
        const note = state.dragLiveCompiled?.physicsNote;
        const blockedNote = state.dragLiveCompiled?.blocked, mayStand = mayStandThere();
        const base = blockedNote
          ? t({ cross: 'bannerBlockedCross', thick: 'bannerBlockedThick' }[blockedNote] || 'bannerBlockedCollide')
          : note
          ? t(note === 'tear' ? 'bannerPhysTear' : 'bannerPhysCollide')
          : mayStand
            ? t('bannerFoldBack')
          : state.dragSnapLabel
            ? t('bannerDragActiveSnap', state.dragSnapLabel)
            : t('bannerDragActiveNoSnap');
        sayHint(withFinger() || mayStand
          ? base
          : `${base} · ${t(state.dragStackedCorner && !holdsAllThere() ? 'bannerDragLayerHint' : 'bannerDragShiftHint')}`);
      }
    } else if (state.freeInteractMode === 'cut') {
      if (state.cut?.gone) {
        sayHint(withFinger() ? t('bannerCutActiveMobile') : t('bannerCutActive'));
      } else if (state.cut) {
        sayHint(t('bannerCutCross'));
      } else {
        sayHint(t('bannerCutIdle'));
      }
    } else {
      const isPlainTool = state.freeTool === 'valley' || state.freeTool === 'mountain';
      if (state.angleScrubActive) {
        sayHint(t('bannerHoldAngle', state.angleScrubDeg));
      } else if (state.freeTool === 'pleat' && (state.pleatFirstLine || (state.pickP1 && state.pickP2))) {
        sayHint(t('bannerPleatLine2'));
      } else if (!state.pickP1) {
        if (!isPlainTool) {
          sayHint(t(state.freeTool === 'precrease' ? 'bannerToolPrecrease' : state.freeTool === 'pleat' ? 'bannerToolPleat' : 'bannerToolLine', armedToolName()));
        } else if (state.paperPhysics && state.unpressedSpringback?.isTold && !state.playing) {
          sayHint(t('bannerRubCreaseHint'));
        } else {
          sayHint(canUnfold
            ? t(withFinger() ? 'bannerLine1UnfoldMobile' : 'bannerLine1UnfoldDesktop')
            : t('bannerLine1'));
        }
      } else if (!state.pickP2) {
        sayHint(t('bannerLine2'));
      } else if (!isPlainTool) {
        sayHint(t('bannerLine3Skill', armedToolName()));
      } else {
        const sides = getCurrentLineSides();
        const hasMulti = (sides?.pos?.layerCount || 0) >= 2 || (sides?.neg?.layerCount || 0) >= 2;
        sayHint(t(hasMulti ? 'bannerLine3' : 'bannerLine3Single'));
      }
    }
    updateFreeContextBar();
  }

  function syncCpOverlayVisibility() {
    const el = $('cp-overlay');
    if (!el) return;
    const hideBlankFree = state.mode === 'free' && state.freeSteps.length === 0;
    el.style.display = (state.showCP && !hideBlankFree) ? 'block' : 'none';
  }

  function syncCamButtons() {
    const map = { '3d': 'cam-3d', front: 'cam-front', back: 'cam-back', side: 'cam-side', top: 'cam-top' };
    for (const [k, id] of Object.entries(map)) {
      const btn = $(id);
      if (btn) btn.classList.toggle('active', !state.autoOrbit && state.activeCamPreset === k);
    }
    if ($('cam-spin')) $('cam-spin').classList.toggle('active', state.autoOrbit);
    if (toldLook !== isLookedAt()) updateFreeBanner();
  }

  /** The step the screen speaks of: in one's own work the last one made, in a lesson the one to come. */
  function shownStepIdx(total) {
    const pos = state.playPos, made = Math.round(pos);
    const looksBack = state.mode === 'free' && !state.playing && Math.abs(pos - made) < 0.001;
    return Math.min(total, looksBack ? made : Math.floor(pos) + 1) - 1;
  }

  function syncPlaybackControls() {
    const model = getLocalizedActiveModel();
    const total = model.displaySteps.length;
    const slider = $('timeline-slider');
    slider.max = String(Math.max(1, total));
    slider.value = String(Math.min(total, state.playPos));
    slider.disabled = total === 0;

    // An empty sheet has its steps' place already: nothing moves when the first fold is made
    const dock = $('timeline-dock'), isEmpty = state.mode === 'free' && total === 0;
    if (dock) {
      dock.classList.toggle('empty', isEmpty && !laterFolds);
      dock.classList.toggle('free-mode', state.mode === 'free');
      dock.classList.toggle('is-playing', state.playing);
    }

    $('btn-play').innerHTML = state.playing
      ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg> ${t('btnPause')}`
      : `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg> ${t('btnPlay')}`;
    $('mob-play').textContent = state.playing ? t('mobPause') : t('mobPlay');
    if ($('btn-loop')) {
      $('btn-loop').classList.toggle('active', state.loopPlay);
      $('btn-loop').setAttribute('aria-pressed', String(state.loopPlay));
    }

    const curIdx = shownStepIdx(total);
    const stepObj = curIdx >= 0 ? model.displaySteps[curIdx] : null;
    $('hud-step-counter').textContent = total > 0 ? `STEP ${curIdx + 1} / ${total}` : 'STEP 0 / 0';
    $('hud-step-title').textContent = stepObj ? (stepObj.displayLabel || stepObj.displayTech) : t('emptyStepTitle');
    $('hud-step-desc').textContent = stepObj?.displayDesc || (state.mode === 'free'
      ? t('emptyStepDesc')
      : model.displaySummary);
    $('hud-step-counter').style.display = isEmpty ? 'none' : '';
    const noteRow = $('hud-step-note-row');
    if (noteRow) {
      const showNoteRow = state.mode === 'free' && total > 0 && curIdx >= 0;
      noteRow.style.display = showNoteRow ? 'flex' : 'none';
      if (showNoteRow && document.activeElement !== $('hud-step-note-input')) {
        const noteText = (stepObj?.displayNote || '').trim();
        if ($('hud-step-note-text')) {
          $('hud-step-note-text').textContent = noteText;
          $('hud-step-note-text').style.display = noteText ? 'inline' : 'none';
        }
        noteRow.classList.toggle('is-empty', !noteText);
        if ($('btn-edit-step-note')) {
          if (noteText) {
            $('btn-edit-step-note').innerHTML = '<svg class="edit-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
          } else {
            $('btn-edit-step-note').textContent = t('stepNoteAdd');
          }
          $('btn-edit-step-note').style.display = 'inline-flex';
        }
        if ($('hud-step-note-input')) $('hud-step-note-input').style.display = 'none';
      }
    }

    const pills = $('step-pills').children;
    for (let i = 0; i < pills.length; i++) {
      pills[i].classList.toggle('active', i === curIdx);
      pills[i].classList.toggle('done', i < curIdx);
    }
    if (curIdx >= 0 && curIdx < pills.length && curIdx !== state.lastScrolledStepIdx) {
      state.lastScrolledStepIdx = curIdx;
      try {
        pills[curIdx].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      } catch {
        // Fallback for older browsers
      }
    }
    if (state.mode === 'free') {
      if (state.playing) updateFreeContextBar();
      else updateFreeBanner();
    } else {
      syncPracticeHud();
      updateFreeBanner();
    }
  }

  function syncWorksBadge() {
    const badge = $('works-count-badge');
    if (!badge) return;
    const count = loadGalleryWorks().length;
    badge.textContent = String(count);
    badge.style.display = count > 0 ? 'inline-grid' : 'none';
  }

  function syncMobileBar() {
    $('mob-bar-library').style.display = state.mode === 'library' ? 'flex' : 'none';
    $('mob-bar-free').style.display = state.mode === 'free' ? 'flex' : 'none';

    $('mob-interact-toggle').textContent = t({ hand: 'mobInteractHand', line: 'mobInteractLine', cut: 'mobInteractCut' }[state.freeInteractMode]);

    const isMountain = state.freeFoldDir === 'mountain';
    const dirBtn = $('mob-fold-dir');
    dirBtn.textContent = isMountain ? t('mobMountain') : t('mobValley');
    dirBtn.classList.toggle('mountain', isMountain);
    dirBtn.disabled = state.freeInteractMode === 'cut';
    const canUnfold = (state.compiledPlanar?.activeFoldCount || 0) > 0;
    const canUndo = state.freeSteps.length > 0 || !!state.freeResetBackup;
    $('mob-unfold').disabled = !canUnfold;
    $('mob-undo').disabled = !canUndo;
    $('mob-redo').disabled = state.freeRedo.length === 0;
  }

  function syncQuickRail() {
    const rail = $('free-quick-rail');
    if (!rail) return;
    rail.style.display = state.mode === 'free' ? 'flex' : 'none';
    if (state.mode !== 'free') return;

    const isMountain = state.freeFoldDir === 'mountain';
    const qDir = $('qbtn-dir');
    if (qDir) {
      qDir.classList.toggle('is-mountain', isMountain);
      qDir.classList.toggle('is-valley', !isMountain);
      qDir.disabled = state.freeInteractMode === 'cut';
      const ico = qDir.querySelector('.q-ico');
      if (ico) ico.textContent = isMountain ? '▼' : '▲';
      const lbl = $('qbtn-dir-lbl');
      if (lbl) lbl.textContent = isMountain ? t('quickMountain') : t('quickValley');
    }
    const qLayer = $('qbtn-layer');
    if (qLayer) {
      // The hand takes the sheet in front unless told otherwise, a tool folds all of them
      const inHand = isHandMode(), sc = shownLayerScope(), usual = inHand ? 'top' : 'all';
      qLayer.disabled = state.freeInteractMode === 'cut' || (sc === usual && getCurrentMaxStackLayers() < 2); // (scissors go through all of them; one single sheet: nothing to choose)
      qLayer.classList.toggle('active-layer', sc !== usual);
      qLayer.title = t(inHand ? 'quickPileTitle' : 'quickLayerTitle');
      const svg = qLayer.querySelector('.q-layer-svg');
      if (svg) {
        svg.innerHTML = sc === 'all'
          ? '<path d="M12 4 3 9l9 5 9-5-9-5Z"/><path d="m3 14 9 5 9-5"/>'
          : sc === 'top'
            ? '<path d="M12 5 3 10l9 5 9-5-9-5Z" fill="currentColor" fill-opacity="0.22"/><path d="m3 15 9 5 9-5" opacity="0.35"/>'
            : '<path d="M12 5 3 10l9 5 9-5-9-5Z" opacity="0.35"/><path d="m3 15 9 5 9-5" fill="currentColor" fill-opacity="0.22"/>';
      }
      // (like the language beside it: both are named, and one is lit)
      const says = inHand
        ? ['top', 'all'].map(k => `<span class="q-opt${sc === k ? ' on' : ''}">${t(k === 'all' ? 'quickPileAll' : 'quickPileOne')}</span>`).join(' / ')
        : t(sc === 'all' ? 'quickLayerAll' : sc === 'top' ? 'quickLayerOne' : 'quickLayerBack');
      const lbl = $('qbtn-layer-lbl');
      if (lbl && lbl.innerHTML !== says) lbl.innerHTML = says;
    }
    if ($('qbtn-mirror')) {
      $('qbtn-mirror').classList.toggle('active-mirror', state.freeMirror);
    }
    const canUnfold = (state.compiledPlanar?.activeFoldCount || 0) > 0;
    const canUndo = state.freeSteps.length > 0 || !!state.freeResetBackup;
    if ($('qbtn-unfold')) $('qbtn-unfold').disabled = !canUnfold;
    if ($('qbtn-undo')) $('qbtn-undo').disabled = !canUndo;
    if ($('qbtn-redo')) $('qbtn-redo').disabled = state.freeRedo.length === 0;
  }

  function syncUI() {
    $('tab-library').classList.toggle('active', state.mode === 'library');
    $('tab-free').classList.toggle('active', state.mode === 'free');
    $('panel-library').style.display = state.mode === 'library' ? 'flex' : 'none';
    $('panel-free').style.display = state.mode === 'free' ? 'flex' : 'none';
    $('sheet-title').textContent = state.mode === 'library' ? t('sheetTitleLibrary') : t('sheetTitleFree');

    const model = getLocalizedActiveModel();
    $('work-title-badge').textContent = model.displayName;
    $('work-subtitle').textContent = model.displaySub;
    if ($('btn-edit-title')) {
      $('btn-edit-title').style.display = state.mode === 'free' ? 'inline-flex' : 'none';
    }
    if (document.activeElement !== $('work-title-inline-input')) {
      if ($('work-title-inline-input')) $('work-title-inline-input').style.display = 'none';
      $('work-title-badge').style.display = '';
    }
    if ($('toggle-kawasaki')) $('toggle-kawasaki').classList.toggle('active', state.showKawasaki);
    if ($('cp-kawasaki-toggle')) {
      $('cp-kawasaki-toggle').classList.toggle('active', state.showKawasaki);
      $('cp-kawasaki-toggle').setAttribute('aria-pressed', String(state.showKawasaki));
    }
    syncCustomTexUI();

    const infoCard = $('library-info-card');
    if (state.mode === 'library') {
      infoCard.innerHTML = `
        <div class="info-head">
          <span class="info-badge">${model.displayBadge}</span>
          <span class="info-diff">${model.displayDiff}</span>
        </div>
        <p class="info-summary">${model.displaySummary}</p>
        ${model.displaySymbol ? `<div class="info-meta"><b>${t('metaSymbol')}</b> ${model.displaySymbol}</div>` : ''}
        ${model.displayUsage ? `<div class="info-meta"><b>${t('metaUsage')}</b> ${model.displayUsage}</div>` : ''}
        <div class="info-actions"></div>
      `;
      syncModelButtons();
    }

    if (state.mode === 'free') {
      const canUnfold = (state.compiledPlanar?.activeFoldCount || 0) > 0;
      $('free-title-input').value = state.freeTitle;
      $('btn-unfold-last').disabled = !canUnfold;
      $('btn-unfold-all').disabled = !canUnfold;
      $('pleat-offset-row').style.display = state.freeTool === 'pleat' ? 'flex' : 'none';
      if ($('scale-mode-row')) {
        $('scale-mode-row').style.display = isLineMode() ? 'flex' : 'none';
      }
      if ($('btn-mirror-toggle')) {
        $('btn-mirror-toggle').classList.toggle('active', state.freeMirror);
        $('btn-mirror-toggle').setAttribute('aria-pressed', String(state.freeMirror));
        if ($('mirror-state-pill')) $('mirror-state-pill').textContent = state.freeMirror ? 'ON' : 'OFF';
      }
      document.querySelectorAll('[data-fold-dir]').forEach(b => {
        b.classList.toggle('active', state.freeInteractMode !== 'cut' && b.dataset.foldDir === state.freeFoldDir);
      });
      const isPlainFold = state.freeTool === 'valley' || state.freeTool === 'mountain';
      document.querySelectorAll('[data-tool]').forEach(b => {
        b.classList.toggle('active', state.freeInteractMode !== 'cut' && (b.dataset.tool === 'fold' ? isPlainFold : b.dataset.tool === state.freeTool));
      });
      document.querySelectorAll('[data-scale]').forEach(b => {
        b.classList.toggle('active', b.dataset.scale === state.lineScaleMode);
      });
      document.querySelectorAll('[data-angle]').forEach(b => {
        b.classList.toggle('active', Number(b.dataset.angle) === state.freeAngle);
      });
      if ($('free-angle-slider')) $('free-angle-slider').value = String(state.freeAngle);
      if ($('free-angle-val')) $('free-angle-val').textContent = `${state.freeAngle}°`;

      // Summary badge on 3D Techniques & Angle · Snap · Layers accordions
      if ($('skills-summary')) {
        const armed = t('lineWayNames')[state.freeTool];
        $('skills-summary').textContent = armed || t('skillsSummaryAuto');
        $('skills-summary').classList.toggle('has-active', !!armed);
      }
      syncOptionsSummary();
      syncToolGuideCard();
      if ($('paper-summary')) {
        const ps = state.freePaper || {};
        const presetKey = PAPER_SIZE_PRESETS[ps.presetId]?.nameKey;
        const patNames = UI_STRINGS[state.lang]?.paperPatterns || {};
        const patSuffix = state.paperPattern !== 'washi' ? ` · ${patNames[state.paperPattern] || state.paperPattern}` : '';
        const matKeyMap = { origami: 'matOrigami', washi: 'matWashi', cardstock: 'matCardstock', foil: 'matFoil' };
        const matSuffix = state.paperMaterial !== 'origami' ? ` · ${t(matKeyMap[state.paperMaterial] || 'matOrigami')}` : '';
        $('paper-summary').textContent = `${presetKey ? t(presetKey) : t('psCustom')} · ${formatRatioLabel(ps)}${patSuffix}${matSuffix}`;
      }
      document.querySelectorAll('[data-interact]').forEach(b => b.classList.toggle('active', b.dataset.interact === state.freeInteractMode));
      const activePreset = state.freePaper?.presetId || 'square';
      document.querySelectorAll('[data-paper-size]').forEach(b => {
        b.classList.toggle('active', b.dataset.paperSize === activePreset);
      });
      document.querySelectorAll('[data-pattern]').forEach(b => {
        b.classList.toggle('active', b.dataset.pattern === state.paperPattern);
      });
      document.querySelectorAll('[data-material]').forEach(b => {
        b.classList.toggle('active', b.dataset.material === state.paperMaterial);
      });
      syncPressCreaseButton();
      if ($('paper-ratio-badge')) {
        $('paper-ratio-badge').textContent = formatRatioLabel(state.freePaper);
      }
      if ($('paper-custom-w') && document.activeElement !== $('paper-custom-w')) {
        $('paper-custom-w').value = String(state.freePaper?.cmW ?? Number((state.freePaper.width * 7.5).toFixed(1)));
      }
      if ($('paper-custom-h') && document.activeElement !== $('paper-custom-h')) {
        $('paper-custom-h').value = String(state.freePaper?.cmH ?? Number((state.freePaper.height * 7.5).toFixed(1)));
      }
      syncLayerButtons();
    }

    syncCpOverlayVisibility();
    syncCamButtons();
    syncPracticeHud();
    syncWorksBadge();
    if ($('toggle-xray')) $('toggle-xray').classList.toggle('active', state.showXRay);
    if ($('toggle-dark')) $('toggle-dark').classList.toggle('active', state.isDark);
    // Free Fold: the step card stays a slim title line (the guide pill explains what to do)
    document.querySelector('.work-card')?.classList.toggle('compact', state.mode === 'free');
    renderCatalogList();
    renderTimelineSteps();
    updateFreeBanner();
    syncPlaybackControls();
    syncMobileBar();
    syncQuickRail();
    drawMacroPictures();
  }

  // ---- Main Animation & Render Loop ----
  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    holdStill(w, h, rect.top);
    return { w, h };
  }

  /** A bar that comes or goes makes the stage higher or lower: the paper stays where it is on the screen, and glides from there. */
  function holdStill(w, h, top) {
    const { was } = stageShift;
    stageShift.was = { w, h, top };
    if (!was || was.w !== w || (was.h === h && was.top === top)) return;
    stageShift.px += was.top + was.h / 2 - top - h / 2;
    stageShift.k *= focalPixels(w, was.h) / focalPixels(w, h);
  }

  function getEffectiveFoldDir() {
    if (state.dragShiftFlip) {
      return state.freeFoldDir === 'mountain' ? 'valley' : 'mountain';
    }
    return state.freeFoldDir;
  }

  function getEffectiveDragTool() {
    if (state.freeTool === 'valley' || state.freeTool === 'mountain') {
      return getEffectiveFoldDir();
    }
    return state.freeTool;
  }

  const loupe = { R: 52, side: 0 }; // `side` of the paper it is on, -1 or 1, as long as the hand folds
  /** Above the fingertip. Where the stage is too low for that it would cover half the paper: there it goes beside it, across from the hand. */
  function loupePlace(x, y, w, h) {
    const { R } = loupe, least = R + 8, within = (v, room) => Math.max(least, Math.min(room - least, v));
    if (h < 420) {
      const all = lastCam.paperItems || [], left = Math.min(x - 104, ...all.map(it => it.minX - R - 12)), right = Math.max(x + 104, ...all.map(it => it.maxX + R + 12));
      const sides = [left >= least && -1, right <= w - least && 1].filter(Boolean);
      if (!sides.includes(loupe.side)) loupe.side = sides.length === 2 ? (x - left > right - x ? -1 : 1) : sides[0] || 0;
      if (loupe.side) return { cx: loupe.side < 0 ? left : right, cy: within(y, h) };
    }
    const above = y - 150 > least;
    return { cx: within(above ? x : x + (x < w / 2 ? 104 : -104), w), cy: above ? y - 128 : Math.max(least, y - 30) };
  }

  /** A fingertip hides exactly the spot that has to line up, so show it magnified beside it. */
  function drawTouchLoupe(w, h) {
    const { x, y } = state.dragPointer, { R } = loupe, ZOOM = 1.55, { cx, cy } = loupePlace(x, y, w, h);
    const dpr = canvas.width / w;
    const src = (R / ZOOM) * 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.shadowColor = 'rgba(30, 20, 10, 0.32)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = state.isDark ? '#1b1a20' : '#f0e9df';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.clip();
    const sx = Math.max(0, Math.min(w - src, x - src / 2));
    const sy = Math.max(0, Math.min(h - src, y - src / 2));
    ctx.drawImage(canvas, sx * dpr, sy * dpr, src * dpr, src * dpr, cx - R, cy - R, R * 2, R * 2);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = state.isDark ? 'rgba(255,255,255,0.75)' : '#ffffff';
    ctx.stroke();
    const badge = lastCam.dragBadge;
    if (badge) drawDragBadge(ctx, w, badge.text, cx, cy - R - 16 > 22 ? cy - R - 16 : cy + R + 16, badge.tone);
  }

  // ---- Where the paper sits on the stage ----
  /**
   * On a phone the bars take much of the top and the bottom of the stage: the paper sits in the
   * middle of what they leave free, and while a hand folds, the bars step aside.
   */
  const stageBars = {
    top: [$('work-card'), document.querySelector('.cam-bar'), $('free-quick-rail')],
    bottom: [$('free-context-bar'), $('btn-press-crease'), $('practice-hud-bar'), $('free-guide-banner')],
  };
  const ROOM_FOR_WAYS = 142; // the hint at the bottom of a phone's stage and both rows of buttons above it
  const stageShift = { px: 0, to: 0, best: 0, k: 1, was: null, checked: 0, w: 0, room: null, bars: [] }; // (px: moved up or down, k: enlarged; best: in the middle of the room)

  function findStageShift() {
    const stage = canvas.getBoundingClientRect();
    stageShift.room = null;
    // (on a phone lying on its side the columns of buttons stand to the left and right of the paper)
    const isLying = isMobileViewport() && stage.width > stage.height;
    stageShift.bars = ['top', 'bottom'].flatMap(at => stageBars[at].filter(el => el?.offsetHeight).map((el) => {
      const r = el.getBoundingClientRect(), isLeft = r.left + r.right < stage.left + stage.right;
      const side = isLying && r.height > r.width ? (isLeft ? 'left' : 'right') : at;
      // (there the card with the name grows and shrinks with the names of the steps: its widest counts, or the paper moved each time)
      const right = isLying && el === stageBars.top[0] ? Math.max(r.right, stage.left + 10 + stage.width * 0.34) : r.right;
      return {
        side, left: r.left - stage.left, right: right - stage.left, top: r.top - stage.top, bottom: r.bottom - stage.top,
        edge: { top: r.bottom - stage.top, bottom: r.top - stage.top, left: r.right - stage.left, right: r.left - stage.left }[side],
      };
    }));
    if (!isMobileViewport()) return 0;
    // What stands beside the paper, as on a phone lying on its side, leaves it the whole height
    const middle = stage.left + stage.width / 2, half = Math.min(stage.width, stage.height) * 0.42;
    const shown = (list) => list.filter(el => el?.offsetHeight).map(el => el.getBoundingClientRect())
      .filter(r => r.left < middle + half && r.right > middle - half);
    const top = Math.max(0, ...shown(stageBars.top).map(r => r.bottom - stage.top));
    const bottom = Math.min(stage.height, ...shown(stageBars.bottom).map(r => r.top - stage.top));
    if (bottom - top < 80) return 0;
    // (a fingertip reaches a little further down than the corner it takes hold of)
    stageShift.room = { top: top + 6, bottom: bottom - (withFinger() ? 14 : 6) };
    // Seen from above the desk the near half of the sheet reaches down further than the far half up
    const low = isAtDesk() ? stage.width * 0.025 : stage.width > stage.height ? stage.height * 0.04 : 0;
    // (the buttons that come after a fold find their room free, and the paper need not make way for them)
    const free = state.mode === 'free' && stage.height > stage.width ? Math.min(bottom, stage.height - ROOM_FOR_WAYS) : bottom;
    return (top + free - stage.height) / 2 - low;
  }

  /** The little crease map keeps to a corner of the stage where it hides neither paper nor the handle
      on it; without one it goes away, unless it was called for. */
  function placeCreaseMap() {
    const map = $('cp-overlay'), { offsetWidth: mw, offsetHeight: mh } = map;
    // (a fold of one's own shown once more does not send it to another corner and back)
    if (!mh || !lastCam?.paperItems || (state.playing && state.mode === 'free')) return;
    const stage = canvas.getBoundingClientRect();
    const taken = ['work-card', 'free-quick-rail', 'free-guide-banner', 'free-context-bar', 'practice-hud-bar']
      .map(id => $(id)).filter(el => el?.offsetHeight).map(el => el.getBoundingClientRect());
    const pull = lastCam.pullHandleRect, [px, py] = pull ? [stage.left + pull.x, stage.top + pull.y] : [];
    if (pull) taken.push({ left: px, right: px + pull.w, top: py, bottom: py + pull.h });
    // Following along, the way to go and the place where the paper comes to lie stay in sight as well
    const { active, cornerHint } = state.practice, onScreen = (p) => projectPoint(worldToCamera(p, lastCam), stage.width, stage.height);
    const ahead = state.mode !== 'library' || !active ? [] : [
      ...getPracticeFrames().slice(-1)[0].map(f => f.pts.map(onScreen)),
      ...(cornerHint?.path || []).map(onScreen).map((b, i, way) => [way[Math.max(0, i - 1)], b, { x: b.x + 1, y: b.y + 2 }]),
    ].map(scrPts => ({ scrPts }));
    const spots = {
      low: [stage.width - 16 - mw, stage.height - 14 - mh],
      high: [stage.width - 16 - mw, 56],
      left: [14, stage.height - 14 - mh],
    };
    const isFree = (at) => {
      if (!spots[at]) return false;
      const [x, y] = spots[at], X = x + stage.left, Y = y + stage.top, near = 16;
      if (taken.some(r => r.left < X + mw + 6 && r.right > X - 6 && r.top < Y + mh + 6 && r.bottom > Y - 6)) return false;
      const box = [[x - near, y - near], [x + mw + near, y - near], [x + mw + near, y + mh + near], [x - near, y + mh + near]]
        .map(([bx, by]) => ({ x: bx, y: by }));
      return ![...lastCam.paperItems, ...ahead].some(it => sheetsOverlap2D({ scrPts: box }, it));
    };
    // A model that only plays needs no room for hands
    const at = state.playing ? 'low' : [map.dataset.at || 'low', ...Object.keys(spots)].find(isFree) || (state.askedForCP ? 'low' : 'none');
    if (map.dataset.at !== at) map.dataset.at = at;
  }

  function stepStageShift(dt, now) {
    const busy = state.dragFoldActive || state.pull3DActive || !!state.creaseRub || !!state.practice.pull;
    canvas.parentElement.classList.toggle('hands-on', busy);
    if (busy || handPending || activePointers.size) return;
    if (now - stageShift.checked > 160) {
      stageShift.checked = now;
      stageShift.best = findStageShift();
      stageShift.to = (state.mode === 'free' ? state.eyeKept?.shift : null) ?? stageShift.best;
      if (!isMobileViewport()) placeCreaseMap();
    }
    const jump = stageShift.w !== canvas.width; // first picture, or the screen was turned
    stageShift.w = canvas.width;
    const ease = jump ? 1 : 1 - Math.exp(-dt * 7);
    stageShift.px += (stageShift.to - stageShift.px) * ease;
    stageShift.k += (1 - stageShift.k) * ease;
  }

  /** How the stage is looked at right now, or would be from another distance and aim. */
  function eyePose(w, h, distance = state.camera.distance, target = state.camera.target) {
    const { yaw, pitch, spin, zoom } = state.camera;
    // Sitting a little lower at the desk keeps the near edge clear of the bars at the bottom
    const lift = isMobileViewport() ? 0 : (deskBlend * distance * 0.03) / zoom;
    return { yaw, pitch, distance, spin, zoom: zoom * stageShift.k, shift: lensShift(w, h), target: sub(target, turnFlat(v3(0, lift, 0), -spin)) };
  }

  function eyeAt(w, h, distance, target) {
    const p = eyePose(w, h, distance, target);
    return buildCamera(p.yaw, p.pitch, p.distance, p.target, p.shift, p.spin, p.zoom);
  }

  function lensShift(w, h) {
    return -stageShift.px / focalPixels(w, h);
  }

  // ---- A closer look, and the sheet turned on the desk ----
  const LOOK_NEAR = 0.3, LOOK_FAR = 2.2; // the user's own zoom: below 1 is closer than the whole sheet
  const wayBackTold = new Set();
  let lookedAt = 0;

  /** Where the eye rests: the middle of the paper, or the spot of it that was brought there. */
  function eyeRest(bounds = getCurrentPaperBounds()) {
    const look = state.lookAt;
    if (!look) return bounds.center;
    // In a library work the paper wanders while it plays: the eye goes along
    const off = sub(look.at, state.mode === 'library' ? look.from : bounds.center);
    const far = Math.hypot(off.x, off.y, off.z);
    const reach = bounds.radius * Math.min(1, 0.45 + Math.max(0, 1 - state.userZoomScale) * 1.3);
    return add(bounds.center, scale(off, far > reach ? reach / far : 1));
  }

  /** The paper stays the way it was moved: with this spot in the middle of the stage. */
  function rememberLook(at = state.camera.target) {
    state.lookAt = { at: v3(at.x, at.y, at.z), from: getCurrentPaperBounds().center };
    state.targetCamera = null;
    leaveCamPreset();
  }

  /** The view is no longer the one of the lit button. */
  function leaveCamPreset() {
    if (!state.autoOrbit && !state.activeCamPreset) return;
    state.autoOrbit = false;
    state.activeCamPreset = '';
    syncCamButtons();
  }

  /** Looked at from all sides: that is what the button "3D" stands for. */
  function keepLooking() {
    if (!state.autoOrbit && state.activeCamPreset === '3d') return;
    Object.assign(state, { autoOrbit: false, activeCamPreset: '3d' });
    syncCamButtons();
  }

  /** Is the paper looked at from elsewhere than straight before the hands? Then a drag goes on looking around, and nothing turns it over. */
  function isLookedAt() {
    if (state.mode !== 'free') return false;
    const { yaw, pitch } = state.targetCamera || state.camera;
    return state.autoOrbit || Math.hypot(yaw - Math.round(yaw / Math.PI) * Math.PI, pitch - HAND_HOME_PITCH) > 0.2;
  }

  /** A hand comes down on the paper, or beside it, that is not going to fold. */
  function turnFromHere() {
    return { startYaw: state.camera.yaw, vx: 0, vy: 0, at: handAt, looks: isLookedAt() };
  }

  function isFlatNow() {
    return (state.compiledPlanar?.finalState?.faces || []).every(f => f.pts.every(p => Math.abs(p.z || 0) < 0.04));
  }

  /**
   * The hand looks around by (dx, dy) px. What lies on the desk goes round there while the head goes up or down; what would not stand
   * on it is held up before the eye, and so is a flat sheet that is only lifted for a moment.
   */
  function lookAround(dx, dy) {
    const { camera } = state;
    if (!looking) {
      if (state.mode === 'free' && !onTheDesk().rests) state.isHeldUp = true;
      const isPeek = handTurn && !handTurn.looks && isFlatNow();
      looking = !isPeek && camera.pitch <= 0.02 && liesBeforeHands() ? deskLookOf(camera) : { isUp: true };
    }
    if (looking.isUp) {
      camera.yaw -= dx * LOOK_TURN;
      camera.pitch = Math.max(-1.42, Math.min(1.42, camera.pitch + dy * LOOK_TURN));
      return;
    }
    looking = lookOn(looking, dx, dy);
    const { yaw, pitch, spin } = viewOfLook(looking), { walked, spinRest } = state;
    Object.assign(camera, { yaw, pitch });
    setSpin(spin);
    Object.assign(state, { spinRest: spin, walked: { from: walked?.to === spinRest ? walked.from : spinRest, to: spin } });
  }

  /** A push keeps it turning for a moment after the hand has let go. */
  function glideOn(dt) {
    const { vx, vy } = gliding, k = Math.exp(-dt * 5);
    if (state.targetCamera || activePointers.size || !isLookedAt() || Math.hypot(vx, vy) < 0.02) return void (gliding = null);
    lookAround(vx * dt * 1000, vy * dt * 1000);
    gliding = { vx: vx * k, vy: vy * k };
  }

  /** The sheet lies as one of the buttons shows it again: that one lights up. */
  function findCamPreset() {
    if (state.mode !== 'free' || state.autoOrbit || state.targetCamera || state.spinRest || !showsWholePaper()) return;
    const { yaw, pitch } = state.camera, half = Math.round(yaw / Math.PI);
    if (Math.abs(yaw - half * Math.PI) > 0.02 || Math.abs(pitch - getFreeHomeView().pitch) > 0.02) return;
    state.activeCamPreset = half % 2 ? 'back' : 'front';
    syncCamButtons();
  }

  /** The whole sheet again, lying straight unless it is to stay turned. */
  function resetLook(turned = false) {
    state.lookAt = null;
    state.userZoomScale = 1;
    if (turned) return;
    state.isHeldUp = false;
    state.spinRest = 0;
    state.camera.spin = Math.atan2(Math.sin(state.camera.spin), Math.cos(state.camera.spin));
  }

  /** The present direction of view with the whole paper in it, for pictures that stay. */
  function wholeView(faces, pos) {
    const { yaw, pitch, spin } = state.camera;
    const { center, radius } = computePaperBounds(faces, spin);
    return { yaw, pitch, spin, target: center, distance: state.mode === 'free' ? idealDistanceForRadius(radius) : libraryDistanceAt(pos) };
  }

  function showsWholePaper() {
    return !state.lookAt && Math.abs(state.userZoomScale - 1) < 0.06;
  }

  function setZoom(zoom) {
    state.userZoomScale = Math.max(LOOK_NEAR, Math.min(LOOK_FAR, zoom));
    const fit = comfortableDistance();
    state.camera.distance = Math.min(8.4, fit * Math.max(1, state.userZoomScale));
    state.camera.zoom = 1 / Math.min(1, state.userZoomScale);
  }

  /** The user's zoom at this moment, also while the view is still gliding to it. */
  function zoomNow() {
    return state.camera.distance / comfortableDistance() / state.camera.zoom;
  }

  /** The spot of the paper's plane seen at a place of the stage (edge-on: of the plane facing the eye). */
  function spotUnder(sx, sy, w, h) {
    const cam = eyeAt(w, h);
    const facing = Math.abs(cam.forward.z) > 0.35;
    const normal = facing ? v3(0, 0, 1) : cam.forward;
    const at = screenToPlane(sx, sy, w, h, cam, state.camera.target, normal);
    return at && { at, normal };
  }

  /** Slides the view until that spot shows at this place. */
  function bringTo(spot, sx, sy, w, h) {
    const now = spot && screenToPlane(sx, sy, w, h, eyeAt(w, h), spot.at, spot.normal);
    if (now) state.camera.target = add(state.camera.target, sub(spot.at, now));
  }

  /** Closer or farther, and the paper under the pointer stays under it. */
  function zoomAt(sx, sy, zoom, w, h) {
    const spot = spotUnder(sx, sy, w, h);
    const out = zoom > zoomNow();
    setZoom(zoom);
    bringTo(spot, sx, sy, w, h);
    rememberLook();
    if (out && state.userZoomScale > 0.92) state.lookAt = null;
    else state.camera.target = eyeRest();
    findCamPreset();
  }

  /** Two quick taps on the paper bring that spot close, two more show the whole sheet again, always as it lies;
   *  beside the paper they bring back the view it began with. */
  function lookCloser(sx, sy, w, h) {
    // Some phones report two taps as a double click as well
    const now = performance.now();
    if (now - lookedAt < 450) return;
    lookedAt = now;
    const spot = pickFrontMostFaceAt(sx, sy) && spotUnder(sx, sy, w, h);
    if (!spot) {
      resetCameraView(true);
    } else if (showsWholePaper()) {
      state.userZoomScale = 0.5;
      rememberLook(spot.at);
      tellWayBack();
    } else {
      resetLook(true);
      findCamPreset();
    }
  }

  /** The first time the view was changed: how to get the whole sheet back, or have it lie straight again. */
  function tellWayBack() {
    const how = !showsWholePaper() ? (withFinger() ? 'toastWayBackTouch' : 'toastWayBack')
      : state.spinRest && !isViewingBackSide() ? 'toastLayStraight' : '';
    if (!how || wayBackTold.has(how)) return;
    wayBackTold.add(how);
    showToast(t(how), 3200);
  }

  /** Turns the sheet on the desk about a spot of it; the mat stays as it is. */
  function setSpin(to, about = state.camera.target) {
    const by = to - state.camera.spin;
    if (!by) return;
    const at = turnFlat(v3(state.deskAt.x - about.x, state.deskAt.y - about.y, 0), -by);
    state.deskAt = { x: about.x + at.x, y: about.y + at.y };
    state.camera.spin = to;
  }

  /** The sheet glides into the position it was turned to. */
  function stepSpin(dt) {
    const by = state.spinRest - state.camera.spin;
    const k = 1 - Math.exp(-dt * 9);
    setSpin(Math.abs(by) < 0.002 ? state.spinRest : state.camera.spin + by * k);
    if (!state.spinRest && (state.deskAt.x || state.deskAt.y)) {
      const near = Math.hypot(state.deskAt.x, state.deskAt.y) < 0.002;
      state.deskAt = near ? { x: 0, y: 0 } : { x: state.deskAt.x * (1 - k), y: state.deskAt.y * (1 - k) };
    }
  }

  /** Seen from its front or its back, not from the side: then it lies on the desk before the hands. */
  function liesBeforeHands() {
    return state.mode === 'free' && !state.isHeldUp && !!lastCam && deskVisibility(lastCam) > 0.5;
  }

  // Two fingers on the sheet, or one beside it: they slide it, turn it and bring it closer.
  let sheetMove = null;

  function startPinch(p0, p1, w, h) {
    const dist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    sheetMove = {
      had: state.lookAt, dist, dir: Math.atan2(p1.y - p0.y, p1.x - p0.x), turn: 0,
      x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2,
      zoom: zoomNow(), spin: state.camera.spin, onDesk: liesBeforeHands(),
    };
  }

  /** What the two fingers did so far; small tremors of two fingers that only tap move nothing. */
  function movePinch(p0, p1, w, h) {
    const mv = sheetMove;
    const x = (p0.x + p1.x) / 2, y = (p0.y + p1.y) / 2;
    const dist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    const dir = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const step = dir - mv.dir;
    mv.turn += Math.atan2(Math.sin(step), Math.cos(step));
    mv.dir = dir;
    if (!mv.zooms && Math.abs(dist - mv.dist) > 12 && Math.abs(Math.log(dist / mv.dist)) > 0.06) Object.assign(mv, { zooms: true, dist });
    if (!mv.onDesk) {
      // Seen from the side, or while drawing lines: two fingers walk around the paper
      if (!mv.moves && !mv.zooms && Math.hypot(x - mv.x, y - mv.y) < 5) return;
      mv.moves = true;
      if (mv.zooms) zoomAt(x, y, (mv.zoom * mv.dist) / dist, w, h);
      lookAround(x - mv.x, y - mv.y);
      mv.x = x;
      mv.y = y;
      state.autoOrbit = false;
      return;
    }
    const turned = Math.abs(mv.turn);
    if (!mv.turnFrom && turned > 0.17 && turned * dist > 26) mv.turnFrom = mv.turn;
    if (!mv.spot) {
      if (!mv.zooms && !mv.turnFrom && Math.hypot(x - mv.x, y - mv.y) < 8) return;
      mv.spot = spotUnder(x, y, w, h);
    }
    if (mv.zooms) {
      const zoom = (mv.zoom * mv.dist) / dist;
      mv.out = zoom > mv.zoom;
      setZoom(zoom);
    }
    if (mv.turnFrom) {
      // The fingers had to turn a bit before the sheet did: it catches up soon
      const late = mv.turnFrom * Math.max(0, 1 - (turned - Math.abs(mv.turnFrom)) / 0.35);
      setSpin(mv.spin + (isViewingBackSide() ? 1 : -1) * (mv.turn - late), mv.spot?.at);
    }
    bringTo(mv.spot, x, y, w, h);
    mv.slides ||= Math.hypot(x - mv.x, y - mv.y) > 30;
    rememberLook();
    if (mv.turnFrom) showTurned(x, Math.min(p0.y, p1.y) - 58);
  }

  /** A flat sheet lying straight before the hands can be turned from the desk beside it. */
  function canTurnFromBeside() {
    return isFlatNow() && !isLookedAt() && liesBeforeHands() && deskVisibility(lastCam) > 0.95;
  }

  /** A mouse close beside the sheet is told that it can turn it from there. */
  function turnHintAt(x, y, w, h) {
    if (!canTurnFromBeside()) return null;
    let near = Infinity;
    for (const it of lastCam.paperItems || []) {
      it.scrPts.forEach((a, i) => {
        const b = it.scrPts[(i + 1) % it.scrPts.length];
        const ex = b.x - a.x, ey = b.y - a.y, k = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey || 1)));
        near = Math.min(near, Math.hypot(a.x + ex * k - x, a.y + ey * k - y));
      });
    }
    return near < 80 ? { x, y, mid: projectPoint(worldToCamera(getCurrentPaperBounds().center, lastCam), w, h) } : null;
  }

  /** While it turns: how far, counted from lying straight; near a rest position that one is named. */
  function showTurned(x, y, mid = null) {
    const to = settleSpin(state.camera.spin, sheetMove.sides ||= paperOutlineAngles(state.compiledPlanar?.finalState?.faces));
    const deg = Math.round(Math.abs(Math.atan2(Math.sin(to), Math.cos(to))) * (180 / Math.PI));
    if (sheetMove.to !== undefined && Math.abs(sheetMove.to - to) > 0.1) triggerHaptic(6);
    sheetMove.to = to;
    state.turnHint = { x, y, mid, active: true, text: `${deg}°` };
  }

  /** Pulling around the sheet from beside it turns it; pulling to or from it tilts the view as ever. */
  function startMatTurn(sx, sy, x, y, w, h) {
    const bounds = getCurrentPaperBounds();
    const mid = projectPoint(worldToCamera(bounds.center, eyeAt(w, h)), w, h);
    const rx = sx - mid.x, ry = sy - mid.y, mx = x - sx, my = y - sy;
    const across = Math.abs(rx * my - ry * mx) / ((Math.hypot(rx, ry) || 1) * (Math.hypot(mx, my) || 1));
    if (across < 0.6 || Math.hypot(rx, ry) < 40) return false;
    sheetMove = { had: state.lookAt, mid, about: bounds.center, dir: Math.atan2(ry, rx), turn: 0, spin: state.camera.spin, x, y };
    return true;
  }

  function moveMatTurn(x, y, w, h) {
    const mv = sheetMove;
    const dir = Math.atan2(y - mv.mid.y, x - mv.mid.x);
    mv.turn += Math.atan2(Math.sin(dir - mv.dir), Math.cos(dir - mv.dir));
    mv.dir = dir;
    mv.x = x;
    mv.y = y;
    const spot = { at: mv.about, normal: v3(0, 0, 1) };
    setSpin(mv.spin + (isViewingBackSide() ? 1 : -1) * mv.turn, mv.about);
    bringTo(spot, mv.mid.x, mv.mid.y, w, h);
    if (state.lookAt) rememberLook();
    leaveCamPreset();
    showTurned(x, y, mv.mid);
  }

  /** The hands let go of the sheet they moved. */
  function restSheet() {
    const mv = sheetMove;
    sheetMove = null;
    state.turnHint = null;
    if (!mv) return;
    if (!mv.had && !mv.zooms && !mv.slides) state.lookAt = null; // only turned: it lies in the middle again
    if (mv.out && state.userZoomScale > 0.88) {
      // Fingers that close to see the whole sheet again usually close a bit too far
      state.lookAt = null;
      if (state.userZoomScale < 1.3) state.userZoomScale = 1;
    }
    state.spinRest = settleSpin(state.camera.spin, paperOutlineAngles(state.compiledPlanar?.finalState?.faces));
    if (Math.abs(state.spinRest) < 1e-6) state.spinRest = 0;
    findCamPreset();
    tellWayBack();
  }

  /**
   * When the paper in the hand clicks into place or turns into another fold it gets there in a moment, not at
   * once: nothing jumps under the finger. Returns the frame to be shown instead of this one.
   */
  const glide = { kind: '', spot: null, hand: null, shown: null, from: null, at: 0, dur: 0, asked: 0 };
  function glideThere(frame, w, h) {
    const { dragFoldActive: isHeld, dragHeldSpot: uv, dragPointer: hand, dragPlaced: made } = state, now = performance.now();
    if (!isHeld && !state.settle && !glide.kind && !glide.from) {
      glide.shown = frame.faces;
      return frame;
    }
    const kind = !isHeld ? '' : state.settle ? glide.kind : state.dragCancelZone ? 'none' : state.dragHingeActive ? 'swing' : state.dragIsUnfold ? 'open'
      : `fold ${made?.pocket || ''} ${state.dragSheets?.length || 0}`;
    const at = isHeld && uv && lastCam ? materialPointAt(frame.faces, uv, 0.05) : null, spot = at && projectPoint(worldToCamera(at, lastCam), w, h);
    const leaps = spot && glide.spot && hand && glide.hand && Math.hypot(spot.x - glide.spot.x, spot.y - glide.spot.y) > 7 + 1.3 * Math.hypot(hand.x - glide.hand.x, hand.y - glide.hand.y);
    if ((kind !== glide.kind || leaps) && glide.shown) Object.assign(glide, { from: glide.shown, at: now - 16, dur: glide.kind === 'back' ? 220 : 90 });
    const k = glide.from ? (now - glide.at) / glide.dur : 1, isShort = k < 1 && glide.from.length * frame.faces.length < 60000;
    if (!isShort) glide.from = null;
    const faces = isShort ? shapeBetween(glide.from, frame.faces, 1 - (1 - k) ** 2) : frame.faces;
    Object.assign(glide, { kind, spot, hand: hand && { x: hand.x, y: hand.y }, shown: faces });
    return isShort ? { ...frame, faces } : frame;
  }

  const paperAtRest = {}; // see drawPaperAtRest()

  /**
   * Which flaps open, and how, takes a moment to find out where many sheets lie on each other. It is worked
   * out piece by piece while nobody touches the paper: then the paper comes along at once when it is lifted.
   */
  const ahead = { sheet: null, since: 0, isHeard: false };
  function thinkAhead(now) {
    const sheet = state.compiledPlanar;
    const rests = !!sheet && state.mode === 'free' && state.freeInteractMode !== 'cut' && !activePointers.size && !isPaperInHand() && !state.playing && !state.settle;
    if (!rests || sheet !== ahead.sheet) Object.assign(ahead, { sheet: rests ? sheet : null, since: now });
    else if (now - ahead.since > 300) {
      const began = performance.now();
      if (!ahead.isHeard) paperAudio.getReady();
      ahead.isHeard = true;
      while (performance.now() - began < 5) if (![isHandMode() && sheet.prepareHints(), lookForPull3D()].some(Boolean)) { ahead.since = Infinity; break; }
    }
  }

  /** The crease pattern beside the paper. While the paper moves, it is looked up only now and then. */
  const patternShown = { at: -Infinity, faces: null, pattern: [] };
  function patternNow(frame) {
    const now = performance.now();
    if (frame.faces !== patternShown.faces && now - patternShown.at > 90) Object.assign(patternShown, { at: now, faces: frame.faces, pattern: creasePatternOf(frame) });
    return patternShown.pattern;
  }

  function renderAll() {
    const { w, h } = resizeCanvas();

    // If user is actively Drag-to-Folding, Hold-and-Slide Angle Scrubbing, or Unfolding, render the LIVE 3D mesh directly!
    const onItsWay = passingFrame();
    let frame;
    if (state.settle && state.settle.compiled) {
      frame = state.settle.compiled.evaluate(0, getPhysicsEvalOpts({ progress: state.settle.p }));
    } else if (state.angleScrubActive && state.angleScrubCompiled) {
      frame = state.angleScrubCompiled.evaluate(0, getPhysicsEvalOpts({ progress: state.angleScrubDeg / 180 }));
    } else if (state.pull3DActive && state.pull3DCompiled) {
      frame = state.pull3DCompiled.evaluate(0, getPhysicsEvalOpts({ progress: state.pull3DProgress }));
    } else if (state.dragFoldActive && state.dragLiveCompiled && !state.dragCancelZone) {
      frame = state.dragLiveCompiled.evaluate(0, getPhysicsEvalOpts({ progress: (state.dragHingeActive ? state.dragHinge.seen : null) ?? state.dragProgress, isUnfolding: !!state.dragIsUnfold }));
    } else if (onItsWay) {
      frame = onItsWay;
    } else if (state.mode === 'free' && state.paperPhysics && state.unpressedSpringback && !state.playing && state.playPos >= state.freeSteps.length - 0.01) {
      frame = state.unpressedSpringback.compiled.evaluate(0, getPhysicsEvalOpts({ progress: state.unpressedSpringback.spring.x }));
    } else {
      frame = evaluateAtPos(state.playPos);
    }
    frame = glideThere(frame, w, h);

    bendDetail.drawn = frame.faces.some(f => f.bendStrip) ? frame.faces.length : 0;

    let creaseFlash = null;
    if (state.creaseFlash) {
      const ft = (performance.now() - state.creaseFlash.start) / state.creaseFlash.dur;
      if (ft >= 1) state.creaseFlash = null;
      else creaseFlash = { segments: state.creaseFlash.segments, t: ft };
    }

    const showFreeOverlay = state.mode === 'free'
      && !state.settle
      && !onItsWay
      && (state.dragFoldActive || state.creaseRub || state.pull3DActive || state.cut || state.angleScrubActive || state.unfoldHold || state.stackHold || (!state.playing && Math.abs(state.playPos - Math.round(state.playPos)) < 0.01));

    if (state.cut) readCut(w, h);
    const effDir = state.dragFoldActive ? getEffectiveFoldDir() : state.freeFoldDir;
    const mirrorAxisX = (showFreeOverlay && state.freeMirror && state.compiledPlanar && !state.pull3DActive && !shapingStep())
      ? computePaperBounds(shownSheet().compiledPlanar.finalState.faces).center.x
      : null;

    const lineCapable = isLineMode();
    const liveLineSnapLbl = lineCapable
      ? formatLineSnapLabel(state.hoveredSnap, state.lineSnapKey)
      : '';
    const lineBadge = lineCapable
      ? (state.pickP1 && !state.pickP2 && state.hoverWorld && state.lineAngleDeg !== null
          ? `${formatLineAngle(state.lineAngleDeg)}${liveLineSnapLbl ? ' · ' + liveLineSnapLbl : ''}`
          : (!state.pickP1 && state.hoveredSnap && liveLineSnapLbl ? liveLineSnapLbl : ''))
      : '';

    const freeOverlay = showFreeOverlay
      ? onShownSheet(() => ({
          interactMode: state.dragFoldActive ? 'drag' : state.freeInteractMode,
          snapPoints: state.dragFoldActive ? state.snapPoints : lineCapable ? state.lineSnapPoints : isHandMode() ? []
            // (nothing lies on a pattern that is cut out already: one wants to see it)
            : state.freeInteractMode === 'cut' && !state.cut && state.compiledPlanar?.finalState.cutMasks?.length ? [state.hoveredSnap].filter(Boolean) : state.snapPoints,
          hoverEdge: state.sheetFan ? null : state.hoverEdge, // (the numbers of the sheets stand there)
          sheetFan: isHandMode() && !state.dragFoldActive ? sheetFanView() : null,
          turnHint: isHandMode() ? state.turnHint : null,
          alignLine: state.dragAlignLine,
          ahead: isHandMode() && !state.settle ? state.dragAhead : null,
          dragGripEdge: state.dragByEdge,
          swingArc: state.dragHingeActive ? state.dragHinge.path.samples.map(q => q.p) : null,
          creaseRub: state.creaseRub
            ? {
                pointer: state.creaseRub.pointer,
                pressed: state.creaseRub.segs.flatMap(sg => rubbedSpans(sg).map(([k0, k1]) => ({ p1: sg.p1, p2: sg.p2, k0, k1 }))),
              }
            : null,
          rubHint: isHandMode() && state.unpressedSpringback?.isTold && !state.creaseRub && !state.dragFoldActive && !handPending && !state.playing
            ? getSpringyRidges(w, h).slice(0, 2)
            : null,
          clock: performance.now() / 1000,
          lineBadge,
          lineReach: lineCapable && state.compiledPlanar ? computePaperBounds(state.compiledPlanar.finalState.faces) : null,
          activeLineEdge: lineCapable ? state.activeLineEdge : null,
          activeBisector: lineCapable ? state.activeBisector : null,
          pleatLine1: lineCapable ? state.pleatFirstLine : null,
          angleScrub: state.angleScrubActive ? { angleDeg: state.angleScrubDeg, pointer: state.angleScrubPointer } : null,
          unfoldHold: untilItStands() || (state.stackHold && state.stackHold.progress > 0.01
            ? {
                pointer: { x: state.stackHold.curX, y: state.stackHold.curY },
                progress: state.stackHold.progress,
                label: t('holdAllLayersBadge'),
                color: 'rgba(79, 70, 229, 0.95)',
                fillColor: 'rgba(79, 70, 229, 0.14)',
              }
            : (state.unfoldHold && state.unfoldHold.progress > 0.01
                ? { pointer: { x: state.unfoldHold.curX, y: state.unfoldHold.curY }, progress: state.unfoldHold.progress, label: t('unfoldBadge') }
                : null)),
          lineSideHints: computeLineSideHints(),
          hoveredSnap: state.hoveredSnap,
          hoverCorner: state.sheetFan ? null : state.hoverCorner,
          hoveredFlatCrease: (!state.pickP1 && !state.dragFoldActive && !state.pull3DActive && state.hoveredFlatCrease)
            ? {
                seg3d: state.hoveredFlatCrease.seg3d,
                label: t('creaseHoverBadge'),
                isMountain: isViewingBackSide()
                  ? state.hoveredFlatCrease.crease?.type !== 'mountain'
                  : state.hoveredFlatCrease.crease?.type === 'mountain',
              }
            : null,
          pullHandle: computePull3DHandle(),
          ghostFoldFaces: computeGhostFoldFaces(),
          backColor: state.backColor,
          p1: state.pickP1,
          p2: state.pickP2,
          hoverWorld: state.hoverWorld,
          foldType: effDir === 'mountain' ? 'mountain' : 'valley',
          hoverSide: state.hoverSide,
          previewFaces: computeFreePreviewFaces(),
          dragStart: state.dragStart,
          dragCurrent: state.dragCurrent,
          dragSnapLabel: untilItStands() ? '' : state.dragTold && state.dragSnapped && state.dragSnapLabel ? `${state.dragSnapLabel} · ${t('besideLabel')}` : state.dragSnapLabel,
          dragCrease: state.dragCrease,
          dragMirrorCrease: state.dragMirrorCrease,
          mirrorAxisX,
          dragIsUnfold: state.dragIsUnfold,
          unfoldGhost: state.dragUnfoldGhost,
          unfoldGhostLabel: t('unfoldBadge'),
          dragCancelZone: state.dragCancelZone,
          dragBlocked: !!state.dragBlocked,
          dragOpened: !!(state.dragReopened || state.dragHome),
          dragCancelLabel: t(state.dragEdgeOn ? 'foldTurnLabel' : state.dragReopened ? 'handOpenedLabel' : state.dragHome ? 'slideBackLabel' : state.dragOutwards ? 'dragInwardLabel' : 'dragCancelBadge'),
          dragPointer: state.dragPointer,
          dragTouch: state.dragTouch,
          dragSnapped: state.dragSnapped,
          dragAngleSnap: state.dragAngleSnap,
          cut: state.cut,
          cutLabel: t('cutScrapLabel'),
          room: stageShift.room,
          cmPerUnit: (state.freePaper?.cmW || 15) / (state.freePaper?.width || 2),
        }))
      : null;

    const totalSteps = getActiveModel().steps.length;
    const isFinishedFinal = totalSteps > 0 && state.playPos >= totalSteps - 0.005 && !state.dragFoldActive && !state.angleScrubActive && !state.pull3DActive;
    const nowMs = performance.now();

    const deskSheet = state.mode === 'free' ? state.freePaper : getActiveModel().paper;
    const carried = state.mode === 'library' && state.practice.pull;
    const practiceOverlay = (state.mode === 'library' && state.practice.active && state.practice.guides.length > 0 && state.practice.animatingTo === null && !state.practice.pull && !state.practice.returning && !onItsWay)
      ? {
          guides: state.practice.guides,
          cornerHint: state.practice.cornerHint,
          strokeStart: state.practice.strokeStart,
          strokeEnd: state.practice.strokeEnd,
          matched: nowMs < state.practice.matchedFlashUntil,
          pulsePhase: nowMs / 1000,
          called: (nowMs - state.practice.calledAt) / 1000,
          // Where a hand shows the way no words lie over the paper
          label: state.practice.cornerHint ? '' : t(state.practice.guides[0].type !== 'action' ? 'practiceTraceHint' : getActiveModel().steps[state.practice.stepIdx]?.type === 'flip' ? 'practiceFlipHint' : 'practiceActionHint'),
        }
      : null;

    const coachIdle = state.mode === 'free' && state.coachMarkActive && state.freeSteps.length === 0 && !state.pickP1 && !state.dragFoldActive;
    const coachMark = coachIdle && isHandMode() && !handPending
      ? {
          hand: true,
          phase: ((nowMs - (state.coachMarkStart || nowMs)) / 5200) % 1,
          labels: [t('coachHandCorner'), t('coachHandEdge')],
          halfW: (state.freePaper?.width || 2) * 0.5,
          halfH: (state.freePaper?.height || 2) * 0.5,
          rotationDeg: state.freePaper?.rotationDeg || 0,
          paperColor: state.backColor,
        }
      : coachIdle && lineCapable
      ? {
          hand: false,
          phase: ((nowMs - (state.coachMarkStart || nowMs)) / 3600) % 1,
          labelDraw: t('coachDraw'),
          labelTap: t('coachTap'),
          halfW: (state.freePaper?.width || 2) * 0.5,
          halfH: (state.freePaper?.height || 2) * 0.5,
          rotationDeg: state.freePaper?.rotationDeg || 0,
        }
      : null;

    const pSpecCur = state.mode === 'free' ? state.freePaper : (getActiveModel().paper || { width: 2, height: 2 });
    const pAspectCur = (pSpecCur?.width || 2) / (pSpecCur?.height || 2);
    const activeHLCrease = state.highlightedCrease || state.selectedCrease || null;
    const activeKawasaki = state.showKawasaki ? checkFlatFoldable(patternNow(frame), pAspectCur) : null;

    lastCam = renderOrigami3D(ctx, w, h, frame, {
      camera: eyePose(w, h),
      frontColor: state.frontColor,
      backColor: state.backColor,
      paperPattern: state.paperPattern,
      paperMaterial: state.paperMaterial,
      customFrontTex: state.customFrontTexCanvas,
      customBackTex: state.customBackTexCanvas,
      isDark: state.isDark,
      showGuides: state.showGuides && !practiceOverlay && !isFinishedFinal && !state.dragFoldActive && !state.angleScrubActive && !state.pull3DActive,
      showWireframe: state.showWireframe,
      showXRay: state.showXRay,
      showShadow: true,
      desk: deskBlend > 0.01 ? { alpha: deskBlend, half: Math.max(deskSheet?.width || 2, deskSheet?.height || 2) * 0.8, at: state.mode === 'free' ? state.deskAt : null } : null,
      freeOverlay,
      practiceOverlay: practiceOverlay || (carried ? { ahead: carried.path.samples.filter(q => q.t >= carried.t).map(q => q.p), pulsePhase: nowMs / 1000 } : null),
      coachMark,
      creaseFlash,
      highlightedCrease: activeHLCrease,
      showKawasaki: state.showKawasaki,
      kawasakiData: activeKawasaki,
      sheer: state.mode === 'free' ? state.sheer : null,
      keep: paperAtRest,
    });
    if (mouthHere() && mouthWayAcross() !== mouthAcross) {
      mouthAcross = -mouthAcross; // seen from another side "across" is the other way
      updateFreeContextBar();
    }

    if (state.dragFoldActive && state.dragTouch && state.dragPointer && !state.settle) drawTouchLoupe(w, h); else loupe.side = 0;

    if (state.showCP && !isMobileViewport() && $('cp-overlay').dataset.at !== 'none') {
      renderCreasePattern2D(cpCtx, cpCanvas.width, patternNow(frame), state.isDark, pAspectCur, frame.faces, frame.cuts, {
        highlightedCrease: activeHLCrease,
        kawasaki: activeKawasaki,
      });
    }

    if ($('cp-modal')?.classList.contains('open')) {
      if (
        Math.abs(state.playPos - lastCpModalPos) > 1e-3 ||
        state.isDark !== lastCpModalDark ||
        state.showKawasaki !== lastCpModalKawa ||
        activeHLCrease !== lastCpModalHL
      ) {
        lastCpModalPos = state.playPos;
        lastCpModalDark = state.isDark;
        lastCpModalKawa = state.showKawasaki;
        lastCpModalHL = activeHLCrease;
        renderCreaseStatsAndCanvas($('cp-modal-canvas'), $('cp-modal-stats'));
      }
    }
  }

  let lastTime = performance.now();
  function tick(now) {
    requestAnimationFrame(tick); // asked for first: a frame that fails must not stop the ones after it
    const passed = (now - lastTime) / 1000, dt = Math.min(0.05, passed);
    lastTime = now;
    stepSettle(Math.min(0.15, passed)); // (paper falls no slower because the pictures come slowly)
    stepDragPhysics(dt, now);
    stepSheetFan(dt, now);
    if (state.mode === 'free' && state.paperPhysics && state.unpressedSpringback && !state.playing && !state.settle) {
      state.unpressedSpringback.spring = stepDampedSpring(
        state.unpressedSpringback.spring,
        state.unpressedSpringback.targetP,
        dt,
        state.paperMaterial,
        { omegaMul: 0.85 }
      );
    }

    stepPracticePull(dt);
    stepMouth(now);
    stepPleats(now);

    // Practice Mode: a half-finished pull falls back open
    if (state.mode === 'library' && state.practice.active && state.practice.returning) {
      state.playPos -= dt * 1.9;
      if (state.playPos <= state.practice.stepIdx + 0.002) {
        state.playPos = state.practice.stepIdx;
        state.practice.returning = false;
      }
      syncPlaybackControls();
    }

    // Practice Mode smooth step animation after user matches a guide line
    if (state.mode === 'library' && state.practice.active && state.practice.animatingTo !== null) {
      const targetPos = state.practice.animatingTo;
      state.playPos += dt * 1.15;
      if (state.playPos >= targetPos) {
        state.playPos = targetPos;
        state.practice.animatingTo = null;
        const totalP = getActiveModel().steps.length;
        if (targetPos >= totalP) {
          state.practice.active = false;
          state.practice.doneWith = state.selectedId;
          noteAlong(true);
          state.practice.guides = [];
          leaveDesk();
          syncUI();
        } else {
          state.practice.stepIdx = Math.floor(targetPos);
          noteAlong();
          refreshPracticeGuides();
          syncPlaybackControls();
          syncPracticeHud();
          updateFreeBanner();
        }
      } else {
        syncPlaybackControls();
      }
    }

    // Long-click / long-press hold on overlapping paper: switch drag fold/unfold or line-tap to ALL sheets!
    if (state.stackHold && !state.stackHold.triggered) {
      if (dragMoved || activePointers.size !== 1) {
        state.stackHold = null;
      } else {
        const elapsed = now - state.stackHold.startTime;
        const RING_DELAY = handPending ? 220 : 100;
        const HOLD_TOTAL = handPending ? 520 : 340;
        // One long stalled frame is not a hold: movement may still be waiting to be delivered
        state.stackHold.frames = (state.stackHold.frames || 0) + 1;
        if (elapsed >= HOLD_TOTAL && state.stackHold.frames >= 5) {
          state.stackHold.triggered = true;
          state.stackHold.progress = 1;
          triggerHaptic(14);
          paperAudio.snapTick();
          if (handPending) {
            handPending.forceAll = true;
          } else if (lineReadyHold && state.stackHold.forLineTap) {
            lineReadyHold.forceAllLayers = true;
          } else if (state.dragFoldActive) {
            state.dragScopeMode = 'all';
            state.dragAutoFlap = false;
            state.dragLayerToggle = false;
            state.dragIsUnfold = false;
            state.dragUnfoldArc = null;
            updateFreeBanner();
          }
          showToast(t('toastLongClickAllLayers'), 2200);
        } else if (elapsed > RING_DELAY) {
          state.stackHold.progress = Math.min(1, (elapsed - RING_DELAY) / (HOLD_TOTAL - RING_DELAY));
        }
      }
    }

    // Touch Long-Press hold-to-unfold progress & trigger
    if (state.unfoldHold) {
      if (dragMoved || activePointers.size !== 1) {
        state.unfoldHold = null;
      } else {
        const elapsed = now - state.unfoldHold.startTime;
        const RING_DELAY = 130;
        const HOLD_TOTAL = 420;
        if (elapsed >= HOLD_TOTAL) {
          const { curX, curY } = state.unfoldHold;
          state.unfoldHold = null;
          paperAudio.stopRustle();
          canvas.style.cursor = '';
          clearInteractiveDraft();
          gestureMode = 'unfold-hold-done';
          unfoldAtScreenPoint(curX, curY, { all: false });
        } else if (elapsed > RING_DELAY) {
          state.unfoldHold.progress = (elapsed - RING_DELAY) / (HOLD_TOTAL - RING_DELAY);
        }
      }
    }

    const total = getActiveModel().steps.length;
    if (state.playing && total > 0) {
      if (state.loopHoldTimer > 0) {
        state.loopHoldTimer -= dt;
        if (state.loopHoldTimer <= 0) {
          state.playPos = 0;
          state.stepHoldTimer = 0;
          syncPlaybackControls();
        }
      } else if (state.stepHoldTimer > 0) {
        state.stepHoldTimer -= dt;
      } else {
        const prevStep = Math.floor(state.playPos);
        state.playPos += dt * (0.78 / timeToPlay(getActiveModel().steps[prevStep])) * state.playbackSpeed;
        const nextStep = Math.floor(state.playPos);
        if (state.playPos >= total) {
          state.playPos = total;
          if (state.loopPlay) {
            state.loopHoldTimer = 1.05 / state.playbackSpeed;
          } else {
            state.playing = false;
            if (state.mode === 'free') maybeArmSpringbackForLastStep();
          }
        } else if (nextStep > prevStep) {
          state.playPos = nextStep;
          state.stepHoldTimer = state.pauseBetweenSteps / state.playbackSpeed;
        }
        syncPlaybackControls();
      }
    }

    if (laterFolds && !isPaperInHand()) settleLaterFolds();
    stepStageShift(dt, now);
    deskBlend += ((isAtDesk() && !(state.mode === 'free' && state.isHeldUp) ? 1 : 0) - deskBlend) * (1 - Math.exp(-dt * 9));

    // Smooth camera transitions & continuous auto-framing around the paper's true 3D center
    const handsOnPaper = state.practice.pull || state.creaseRub || handPending || sheetMove || state.mouth?.held || state.pleat?.held;
    if (!state.dragFoldActive && !state.angleScrubActive && !state.pull3DActive && !handsOnPaper) {
      const bounds = getCurrentPaperBounds(), step = practiceEyeRest() || studioEyeRest(bounds);
      const rest = step?.at || eyeRest(bounds);
      if (gliding) glideOn(dt);
      stepSpin(dt);
      state.camera.zoom += (1 / Math.min(1, state.userZoomScale) - state.camera.zoom) * (1 - Math.exp(-dt * 8));
      if (state.targetCamera) {
        const k = Math.min(1, dt * 8);
        state.camera.yaw += (state.targetCamera.yaw - state.camera.yaw) * k;
        state.camera.pitch += (state.targetCamera.pitch - state.camera.pitch) * k;
        state.camera.distance += (state.targetCamera.distance - state.camera.distance) * k;
        state.camera.target.x += (rest.x - state.camera.target.x) * k;
        state.camera.target.y += (rest.y - state.camera.target.y) * k;
        state.camera.target.z += (rest.z - state.camera.target.z) * k;
        if (
          Math.abs(state.targetCamera.yaw - state.camera.yaw) < 0.002 &&
          Math.abs(state.targetCamera.pitch - state.camera.pitch) < 0.002 &&
          Math.abs(state.targetCamera.distance - state.camera.distance) < 0.005 &&
          Math.hypot(rest.x - state.camera.target.x, rest.y - state.camera.target.y, rest.z - state.camera.target.z) < 0.004
        ) {
          state.camera.yaw = state.targetCamera.yaw;
          state.camera.pitch = state.targetCamera.pitch;
          state.camera.distance = state.targetCamera.distance;
          state.camera.target = { x: rest.x, y: rest.y, z: rest.z };
          state.targetCamera = null;
          if (turnsOver) keepTurnedOver();
        }
      } else {
        if (state.autoOrbit && state.onTurntable) setSpin(state.spinRest += dt * 0.48);
        else if (state.autoOrbit) state.camera.yaw += dt * 0.48;
        // Keep the paper smoothly centered as folds shift its centroid
        const kCenter = 1 - Math.exp(-dt * 6.5);
        state.camera.target.x += (rest.x - state.camera.target.x) * kCenter;
        state.camera.target.y += (rest.y - state.camera.target.y) * kCenter;
        state.camera.target.z += (rest.z - state.camera.target.z) * kCenter;

        // Smoothly keep the paper comfortably sized even after many consecutive folds
        // (between the bars of a very small screen there is little room: the paper is seen from farther off)
        const desiredDist = Math.max(1.05, Math.min(step ? 14 : 8.4, (step?.distance ?? comfortableDistance(bounds)) * Math.max(1, state.userZoomScale)));
        const kDist = 1 - Math.exp(-dt * (state.mode === 'free' ? 5.0 : 2.4));
        state.camera.distance += (desiredDist - state.camera.distance) * kDist;
      }
    }

    const began = performance.now();
    try {
      renderAll();
    } catch (err) {
      canvas.width = 0; // takes along what the broken frame left behind: clips, transforms
      throw err;
    }
    tuneBendDetail(performance.now() - began);
    if (picturesFrom && !activePointers.size && picturesFrom !== JSON.stringify(pictureEye())) updateFreeContextBar();
    thinkAhead(now);
  }

  // ---- UNIFIED EXPORT STUDIO (GIF · 3D PNG · PRINTABLE 2D SVG) ----
  function getActivePaperAspect() {
    const pSpec = state.mode === 'free' ? state.freePaper : (getActiveModel().paper || { width: 2, height: 2 });
    return (pSpec?.width || 2) / (pSpec?.height || 2);
  }

  function renderCreaseStatsAndCanvas(targetCanvas, targetStatsEl) {
    if (!targetCanvas) return;
    const frame = evaluateAtPos(state.playPos);
    const creases = creasePatternOf(frame);
    const aspect = getActivePaperAspect();
    const kawa = checkFlatFoldable(creases, aspect);
    const activeHL = state.highlightedCrease || state.selectedCrease || null;
    const cctx = targetCanvas.getContext('2d');
    renderCreasePattern2D(cctx, targetCanvas.width, creases, state.isDark, aspect, frame.faces, frame.cuts, {
      highlightedCrease: activeHL,
      kawasaki: state.showKawasaki ? kawa : null,
    });
    if (targetStatsEl) {
      const { valleys, mountains, flats } = countCreases(creases);
      targetStatsEl.textContent = t('cpStats', valleys, mountains, flats);
    }
    if (targetCanvas === $('cp-modal-canvas')) {
      const statusEl = $('cp-kawasaki-status');
      if (statusEl) {
        statusEl.classList.remove('ok', 'bad');
        if (kawa.totalInterior === 0) {
          statusEl.textContent = t('kawasakiNone');
        } else if (kawa.allValid) {
          statusEl.textContent = t('kawasakiValid', kawa.totalInterior);
          statusEl.classList.add('ok');
        } else {
          statusEl.textContent = t('kawasakiInvalid', kawa.invalidCount, kawa.totalInterior);
          statusEl.classList.add('bad');
        }
      }
      updateCpInspector();
    }
  }

  function updateCpInspector() {
    const txtEl = $('cp-inspector-text');
    const jumpBtn = $('cp-jump-step-btn');
    if (!txtEl) return;
    const cr = state.highlightedCrease || state.selectedCrease || null;
    if (!cr) {
      txtEl.textContent = t('cpInspectorEmpty');
      if (jumpBtn) jumpBtn.style.display = 'none';
      return;
    }
    const typeLbl = t(cr.isFlat ? 'cpFlat' : cr.type === 'mountain' ? 'cpMountain' : 'cpValley');
    const hasStep = Number.isInteger(cr.stepIdx) && cr.stepIdx >= 0;
    const stepLbl = hasStep ? t('cpStepNum', cr.stepIdx + 1) : t('cpStepUnknown');
    txtEl.textContent = t('cpInspectorInfo', typeLbl, stepLbl);
    if (jumpBtn) {
      jumpBtn.style.display = hasStep ? 'inline-flex' : 'none';
      jumpBtn.dataset.stepIdx = hasStep ? String(cr.stepIdx) : '';
    }
  }

  /** All of the paper as it lies on the stage, in a picture of whatever shape. */
  function pictureOfStage(width, height) {
    const transparentBg = !!$('png-transparent')?.checked, frame = evaluateAtPos(state.playPos), view = wholeView(frame.faces, state.playPos);
    // (seen from the chair flat paper narrows towards the far side: its picture is taken from straight above)
    if (/^(front|back)$/.test(state.activeCamPreset) && liesFlatAt(state.playPos)) view.pitch = 0;
    return renderSnapshotPng(frame, {
      width,
      height,
      transparentBg,
      camera: view,
      frontColor: state.frontColor,
      backColor: state.backColor,
      paperPattern: state.paperPattern,
      paperMaterial: state.paperMaterial,
      customFrontTex: state.customFrontTexCanvas,
      customBackTex: state.customBackTexCanvas,
      isDark: state.isDark,
      showGuides: false,
      showWireframe: state.showWireframe,
      showXRay: state.showXRay,
      showShadow: !transparentBg,
    }).dataUrl;
  }

  const pngSize = () => ($('png-resolution')?.value || '1280x960').split('x').map(Number);

  function refreshPngExportPreview() {
    const img = $('png-preview-img');
    if (!img) return;
    const [pw, ph] = pngSize();
    img.src = pictureOfStage(520, Math.round((520 * ph) / pw));
  }

  const ACROSS = { pitch: -0.86, spin: -0.5 }, HELD_UP = { yaw: 0.52, pitch: 0.38 };
  /** Whatever view is on, the sheet is drawn like a page of a book: from straight above, and from the side where paper stands or is made to. */
  function sheetView(faces, pos) {
    const { center, radius } = computePaperBounds(faces), isFlat = liesFlatAt(Math.floor(pos)) && liesFlatAt(Math.ceil(pos));
    const from = isFlat ? { yaw: 0, pitch: 0, spin: 0 } : restsOnDesk(faces).rests ? { yaw: 0, ...ACROSS } : { ...HELD_UP, spin: 0 };
    return { ...from, target: center, distance: state.mode === 'free' ? idealDistanceForRadius(radius) : libraryDistanceAt(pos) };
  }

  /** What the hand does in a step, for its picture on the sheet: the way the paper has still to go there, and in words. */
  function handInStep(i) {
    const step = getActiveModel().steps[i], turns = foldsInTurn(step);
    if (step.type === 'cut') return null; // (the scrap beside the paper says it all)
    const frames = sampleHandFrames((k) => evaluateAtPos(i + (k * 0.999) / turns).faces, 20);
    const carry = pickCarryCorner(frames, null, (f, faceIdx, j) => practiceSpotPath(frames, f, faceIdx, f.pts[j], f.uvs?.[j]));
    if (!carry) return null;
    const own = step.folds?.[0] || step, type = own.foldType || own.type, isPlain = /^(valley|mountain)$/.test(type);
    const { spin } = sheetView(frames[0], i + sheetMoment(step)), side = 1; // (as its picture is seen)
    // (the name of that way stands above already)
    const inWay = Object.entries(t('foldWayTitles')).find(([way]) => way === (own.way || { insideReverse: 'inside', outsideReverse: 'outside' }[type] || type))?.[1].replace(/ \([^)]*\)$/, '');
    const kind = step.pleats ? '' : type === 'unfoldAll' ? '' : /^unfold/.test(type) ? 'open' : type === 'stand' ? 'stand' : isCreasedOnly(step) ? 'mark' : isPlain ? 'fold' : inWay ? 'way' : '';
    const told = carryInWords(frames[0], carry, side, spin), folds = step.folds?.length || 1;
    const turned = type === 'rotate' && cross(carry.path.samples[0].p, carry.path.samples[carry.path.samples.length >> 2].p).z * side;
    const words = type === 'flip' ? t('handTurnOver') : turned ? t('handTurn', Math.abs(step.angleDeg), turned < 0) : type === 'unfoldAll' ? t('handOpenAll') : kind && t('handWords', { kind, ...told, deg: step.angleDeg }, inWay), too = folds < 2 ? '' : step.behind ? t('handBehindToo') : folds > 2 ? t('handOthersToo', told.isEdge) : t('handOtherToo');
    const { freeStepUnfoldLastDesc, freeStepUnfoldAllDesc, freeStepDescStand, freeStepDescLayFlat } = UI_STRINGS.ko;
    return {
      ahead: carry.path.samples.filter(q => q.t > sheetMoment(step) * turns - 0.026).map(q => q.p), isAgain: kind === 'mark', words: words && (too ? `${words} ${too}` : words),
      isBetter: [freeStepUnfoldLastDesc, freeStepUnfoldAllDesc, freeStepDescStand(step.angleDeg), freeStepDescLayFlat].includes(step.descKo),
    };
  }

  let sheetPicture = '';
  function refreshSheetExportPreview() {
    const img = $('sheet-preview-img');
    if (!img) return;
    const model = getLocalizedActiveModel();
    const pSpec = state.mode === 'free' ? state.freePaper : (getActiveModel().paper || { width: 2, height: 2 });
    state.sheetCanvas = renderInstructionSheetCanvas(model, evaluateAtPos, {
      camera: sheetView,
      handIn: handInStep,
      frontColor: state.frontColor,
      backColor: state.backColor,
      paperPattern: state.paperPattern,
      paperMaterial: state.paperMaterial,
      customFrontTex: state.customFrontTexCanvas,
      customBackTex: state.customBackTexCanvas,
      paperAspect: getActivePaperAspect(),
      subLabel: t('sheetSub', paperInWords(pSpec), model.displaySteps.length),
      valleyLabel: t('cpValley'),
      mountainLabel: t('cpMountain'),
      flatLabel: t('cpFlat'),
      valleyLegend: t('sheetValley'),
      mountainLegend: t('sheetMountain'),
      cpCellLabel: t('sheetCpCell'),
      finalCellLabel: t('sheetFinalCell'),
      footerLabel: t('sheetFooter'),
    });
    state.sheetBlob = null;
    const made = state.sheetCanvas;
    made.toBlob((blob) => {
      if (state.sheetCanvas !== made) return;
      state.sheetBlob = blob;
      if (sheetPicture) URL.revokeObjectURL(sheetPicture);
      img.src = sheetPicture = URL.createObjectURL(blob);
    });
  }

  function switchExportTab(tabId) {
    state.activeExportTab = tabId;
    document.querySelectorAll('[data-export-tab]').forEach(btn => {
      const act = btn.dataset.exportTab === tabId;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-selected', String(act));
    });
    if ($('export-pane-gif')) $('export-pane-gif').style.display = tabId === 'gif' ? 'block' : 'none';
    if ($('export-pane-video')) $('export-pane-video').style.display = tabId === 'video' ? 'block' : 'none';
    if ($('export-pane-png')) $('export-pane-png').style.display = tabId === 'png' ? 'block' : 'none';
    if ($('export-pane-svg')) $('export-pane-svg').style.display = tabId === 'svg' ? 'block' : 'none';
    if ($('export-pane-sheet')) $('export-pane-sheet').style.display = tabId === 'sheet' ? 'block' : 'none';
    if (tabId === 'png') refreshPngExportPreview();
    if (tabId === 'svg') renderCreaseStatsAndCanvas($('export-svg-canvas'), $('export-svg-stats'));
    if (tabId === 'sheet') refreshSheetExportPreview();
    if (tabId === 'video') {
      const supported = !!pickBestVideoMimeType() && typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
      if ($('video-unsupported-msg')) $('video-unsupported-msg').style.display = supported ? 'none' : 'block';
      if ($('video-start-btn')) $('video-start-btn').disabled = !supported || state.videoBusy;
    }
  }

  function openGifModal(defaultTab = 'gif') {
    putPaperDown();
    closeSheet();
    if (state.playing) {
      state.playing = false;
      syncPlaybackControls();
    }
    const model = getLocalizedActiveModel();
    $('gif-modal').classList.add('open');
    $('gif-work-name').textContent = t('gifWorkSub', model.displayName, model.displaySteps.length);
    for (const kind of ['gif', 'video']) {
      $(`${kind}-progress-wrap`).style.display = 'none';
      showMade(kind, false);
    }
    $('gif-start-btn').disabled = false;
    const canSend = canSendFile(new File(['.'], 'a.png', { type: 'image/png' }));
    document.querySelectorAll('[data-send-file]').forEach((btn) => { btn.style.display = canSend ? '' : 'none'; });
    if ($('gif-title-field')) $('gif-title-field').style.display = state.mode === 'free' ? '' : 'none';
    switchExportTab(defaultTab);
  }

  /** A GIF or a video is ready: to have it is what one wants now, making it once more stands back. Or it is still to be made. */
  function showMade(kind, isMade) {
    const start = $(`${kind}-start-btn`), result = $(`${kind}-result-wrap`);
    result.style.display = isMade ? 'block' : 'none';
    start.classList.toggle('btn-primary', !isMade);
    start.classList.toggle('btn-secondary', isMade);
    start.textContent = t(isMade ? 'gifRetryBtn' : kind === 'gif' ? 'gifStartBtn' : 'videoStartBtn');
    if (isMade) result.closest('.modal-card').scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** What was made in this part of the window, as a file. */
  function madeFile(kind) {
    const name = slugifyFilename(getLocalizedActiveModel().displayName, 'origami');
    if (kind === 'gif') return new File([state.gifBlob], `${name}.gif`, { type: 'image/gif' });
    if (kind === 'video') {
      const type = state.videoMime.split(';')[0] || 'video/webm';
      return new File([state.videoBlob], `${name}.${type.includes('mp4') ? 'mp4' : 'webm'}`, { type });
    }
    if (kind === 'png') return fileOfDataUrl(pictureOfStage(...pngSize()), `${name}.png`);
    if (!state.sheetCanvas) refreshSheetExportPreview();
    const as = `${name}-${t('sheetFileWord')}.png`;
    return state.sheetBlob ? new File([state.sheetBlob], as, { type: 'image/png' }) : fileOfDataUrl(state.sheetCanvas.toDataURL('image/png'), as);
  }

  function saveMadeFile(kind) {
    const file = madeFile(kind);
    triggerBlobDownload(file, file.name);
    showToast(t('toastFileSaved'), 2200);
  }

  /** A link or a file goes on to another app, by the window the phone has for that. False if it has none (closing that window is an answer, too). */
  async function sendOn(what) {
    try {
      await navigator.share(what);
      return true;
    } catch (e) {
      return e?.name === 'AbortError';
    }
  }

  function cancelGifExport() {
    if (!state.gifBusy) return;
    state.gifCancel = true;
    if (state.activeGifWorker) {
      state.activeGifWorker.terminate();
      state.activeGifWorker = null;
    }
    state.gifBusy = false;
    $('gif-start-btn').disabled = false;
    $('gif-progress-wrap').style.display = 'none';
    showMade('gif', false);
  }

  function cancelVideoExport() {
    if (!state.videoBusy) return;
    state.videoCancel = true;
  }

  function closeGifModal() {
    if (state.gifBusy) cancelGifExport();
    if (state.videoBusy) cancelVideoExport();
    $('gif-modal').classList.remove('open');
  }

  function exportCurrentCreaseSvg() {
    const model = getLocalizedActiveModel();
    const frame = evaluateAtPos(state.playPos);
    const pSpec = state.mode === 'free' ? state.freePaper : (getActiveModel().paper || { width: 2, height: 2 });
    downloadCreasePatternSvg(creasePatternOf(frame), {
      title: model.displayName,
      paperAspect: getActivePaperAspect(),
      faces: frame.faces,
      cuts: frame.cuts,
      valleyLabel: t('cpValley'),
      mountainLabel: t('cpMountain'),
      flatLabel: t('cpFlat'),
      ratioLabel: formatRatioLabel(pSpec),
    });
    showToast(t('toastFileSaved'), 2200);
  }

  function exportCurrentFoldFile() {
    const model = getLocalizedActiveModel();
    const frame = evaluateAtPos(state.playPos, { physics: false, bend: false });
    const pSpec = state.mode === 'free' ? state.freePaper : (getActiveModel().paper || { width: 2, height: 2 });
    const appVer = $('app-version-badge')?.textContent?.replace(/^v/i, '') || '2.1.0';
    downloadFoldFile(frame, {
      title: model.displayName,
      paper: pSpec,
      appVersion: appVer,
      workPayload: state.mode === 'free'
        ? buildPortableWorkPayload(getCurrentPortableWork(), { includeTextures: false })
        : null,
    });
    showToast(t('toastFileSaved'), 2200);
  }

  // ---- 2D CREASE PATTERN ZOOM MODAL (Desktop & Mobile) ----
  let lastCpModalPos = -1;
  let lastCpModalDark = null;
  let lastCpModalKawa = null;
  let lastCpModalHL = null;

  function openCpModal() {
    putPaperDown();
    closeViewMenu();
    closeSheet();
    lastCpModalPos = state.playPos;
    lastCpModalDark = state.isDark;
    lastCpModalKawa = state.showKawasaki;
    lastCpModalHL = state.highlightedCrease || state.selectedCrease || null;
    $('cp-modal')?.classList.add('open');
    renderCreaseStatsAndCanvas($('cp-modal-canvas'), $('cp-modal-stats'));
  }

  function closeCpModal() {
    state.selectedCrease = null;
    state.highlightedCrease = null;
    $('cp-modal')?.classList.remove('open');
  }

  // ---- MY ORIGAMI WORKS GALLERY & SHARING ----
  /** A small picture of the finished work, whichever step is on the desk; `sheet`: of one that is not looked at just now. */
  function captureWorkThumbnail(sheet = null) {
    try {
      const at = getActiveModel().steps.length;
      const frame = sheet ? sheet.evaluate(sheet.compiledSteps.length - 1, 1) : evaluateAtPos(at, { asMade: true });
      const { center, radius } = computePaperBounds(frame.faces);
      const snap = renderSnapshotPng(frame, {
        width: 240,
        height: 150,
        transparentBg: false,
        camera: sheet ? { ...getFreeHomeView(), spin: 0, target: center, distance: idealDistanceForRadius(radius) } : wholeView(frame.faces, at),
        frontColor: state.frontColor,
        backColor: state.backColor,
        paperPattern: state.paperPattern,
      paperMaterial: state.paperMaterial,
        customFrontTex: state.customFrontTexCanvas,
        customBackTex: state.customBackTexCanvas,
        isDark: state.isDark,
        showGuides: false,
        showShadow: true,
      });
      return snap.dataUrl;
    } catch {
      return '';
    }
  }

  /** The work of one's own, whether it is looked at just now or a model of the library. */
  function workOnDesk() {
    const { frontColor, backColor, paperPattern, paperMaterial, customFrontTexUrl, customBackTexUrl } = state, steps = wholeSteps();
    return {
      id: state.activeWorkId, title: state.freeTitle || t('defaultFreeTitle'), libraryModelId: null, stepCount: steps.length, paper: state.freePaper,
      frontColor, backColor, paperPattern, paperMaterial, customFrontTexUrl, customBackTexUrl, steps,
    };
  }

  function getCurrentPortableWork() {
    if (state.mode === 'free') return workOnDesk();
    const model = getActiveModel();
    const loc = getLocalizedActiveModel();
    const isKinematic = typeof model.evaluate === 'function';
    return {
      id: null,
      title: loc.displayName,
      libraryModelId: isKinematic ? model.id : null,
      stepCount: (model.steps || []).length,
      paper: model.paper || { presetId: 'square', width: 2, height: 2, rotationDeg: 0, cmW: 15, cmH: 15 },
      frontColor: state.frontColor,
      backColor: state.backColor,
      paperPattern: state.paperPattern,
      paperMaterial: state.paperMaterial,
      customFrontTexUrl: state.customFrontTexUrl,
      customBackTexUrl: state.customBackTexUrl,
      steps: isKinematic ? [] : (model.steps || []),
    };
  }

  function renderWorksList() {
    const listEl = $('works-list');
    if (!listEl) return;
    const works = loadGalleryWorks();
    syncWorksBadge();
    const tellOfAsides = (all) => {
      $('works-aside-note').style.display = all.some(w => w.aside) ? '' : 'none';
      $('works-aside-note').textContent = t('worksAsideNote', MAX_ASIDE_ITEMS);
    };
    tellOfAsides(works);
    if (works.length === 0) {
      listEl.innerHTML = `<div class="works-empty">${t('worksEmpty')}</div>`;
      return;
    }
    listEl.innerHTML = '';
    for (const w of works) {
      const card = document.createElement('div');
      card.className = 'work-item';
      const ratio = formatRatioLabel(w.paper);
      const count = w.libraryModelId
        ? (ORIGAMI_CATALOG.find(m => m.id === w.libraryModelId)?.steps?.length || w.stepCount || 0)
        : (w.steps || []).length;
      const about = (isAside) => `${isAside ? `${t('worksAside')} · ` : ''}${t('worksStepsMeta', count, ratio)}`;
      const thumbHtml = w.thumb
        ? `<img class="work-thumb" src="${w.thumb}" alt="" />`
        : `<div class="work-thumb-placeholder">❖</div>`;
      card.innerHTML = `
        ${thumbHtml}
        <div class="work-item-body">
          <button class="work-item-title" title="${t('worksRename')}"></button>
          <div class="work-item-meta">${about(w.aside)}</div>
          <div class="work-item-actions">
            <button class="btn-primary" data-work-load="${w.id}">${t('worksLoad')}</button>
            <button class="btn-secondary" data-work-del="${w.id}">${t('worksDelete')}</button>
          </div>
        </div>
      `;
      const name = card.querySelector('.work-item-title');
      name.textContent = w.title || t('defaultFreeTitle');
      name.addEventListener('click', () => renameWork(name, w, (now) => {
        card.querySelector('.work-item-meta').textContent = about(now.aside);
        tellOfAsides(loadGalleryWorks());
      }));
      card.querySelector('[data-work-load]').addEventListener('click', () => {
        if (applyLoadedWorkData(w, { workId: w.id, switchToFree: true, notify: t('toastWorkLoaded', w.title) })) closeWorksModal();
      });
      // (thrown away it is gone for good: only the second tap does it)
      const del = card.querySelector('[data-work-del]');
      del.addEventListener('click', () => {
        if (!del.classList.contains('confirming')) {
          del.classList.add('confirming');
          del.textContent = t('worksDeleteSure');
          setTimeout(() => { del.classList.remove('confirming'); del.textContent = t('worksDelete'); }, 3000);
          return;
        }
        deleteWorkFromGallery(w.id);
        if (state.activeWorkId === w.id) state.activeWorkId = null;
        renderWorksList();
        showToast(t('toastWorkDeleted', name.textContent), 2000);
      });
      listEl.appendChild(card);
    }
  }

  /** A work in the box gets its name where it stands. */
  function renameWork(name, work, onDone) {
    const field = document.createElement('input');
    Object.assign(field, { className: 'inline-title-input', type: 'text', maxLength: 80, value: name.textContent });
    field.setAttribute('aria-label', t('worksName'));
    name.replaceWith(field);
    field.focus();
    field.select();
    let isOver = false;
    const finish = (isMeant) => {
      if (isOver) return;
      isOver = true;
      const title = field.value.trim(), now = isMeant && title && title !== work.title && renameInGallery(work.id, title);
      if (now) {
        work.title = name.textContent = title;
        onDone(now);
        if (work.aside && !now.aside) showToast(t('toastKeptForGood', title), 2600);
        work.aside = now.aside;
        if (state.activeWorkId === work.id) {
          state.freeTitle = title;
          if (state.mode === 'free') $('works-name').value = title;
          saveFreeDraft();
          syncUI();
        }
      }
      field.replaceWith(name); // (nothing else in the list: a finger may be on its way to another button there)
    };
    field.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(e.key === 'Enter'); }
    });
    field.addEventListener('blur', () => finish(true));
  }

  function openWorksModal() {
    putPaperDown();
    closeSheet();
    if ($('works-name')) $('works-name').value = getCurrentPortableWork().title;
    $('btn-works-share').dataset.i18n = sendsLinks() ? 'btnSendLink' : 'btnShareLink';
    $('btn-works-share').textContent = t(sendsLinks() ? 'btnSendLink' : 'btnShareLink');
    renderWorksList();
    $('works-modal')?.classList.add('open');
  }

  /** With a finger on a phone a link is sent right away, by the window the phone has for that. With the mouse it is copied. */
  const sendsLinks = () => withFinger() && typeof navigator.share === 'function';

  /** Text for pasting it elsewhere. False if the browser does not allow it. */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* the old way, then */ }
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.append(field);
    field.select();
    field.setSelectionRange(0, text.length);
    let isCopied = false;
    try {
      isCopied = document.execCommand('copy');
    } catch { /* neither */ }
    field.remove();
    return isCopied;
  }

  function closeWorksModal() {
    $('works-modal')?.classList.remove('open');
  }

  async function runFullProcessGifExport() {
    if (state.gifBusy) return;
    const model = getLocalizedActiveModel();
    const totalSteps = model.displaySteps.length;

    const [gw, gh] = $('gif-resolution').value.split('x').map(Number);
    const fps = Number($('gif-fps').value);
    const stepDurationSec = Number($('gif-speed').value);
    const camMode = $('gif-camera-mode').value;
    const includeHud = $('gif-show-hud').checked;
    const includeSpin = camMode === 'orbit-spin' || camMode === 'fixed-spin';

    state.gifBusy = true;
    state.gifCancel = false;
    $('gif-start-btn').disabled = true;
    $('gif-result-wrap').style.display = 'none';
    $('gif-progress-wrap').style.display = 'block';
    $('gif-progress-wrap').scrollIntoView({ block: 'nearest' });
    $('gif-progress-bar').style.width = '0%';
    $('gif-progress-text').textContent = t('gifPreparing');

    const frameDelayMs = Math.round(1000 / fps);
    const framesPerStep = Math.max(8, Math.round(fps * stepDurationSec));
    const holdFrames = Math.max(3, Math.round(fps * 0.32));
    const introHold = Math.max(4, Math.round(fps * 0.45));
    const spinFrames = includeSpin ? Math.round(fps * 2.4) : Math.round(fps * 0.9);

    const schedule = [];
    const baseYaw = state.camera.yaw;
    const basePitch = state.camera.pitch;
    const baseDist = state.camera.distance;

    for (let i = 0; i < introHold; i++) {
      schedule.push({
        pos: 0, yaw: baseYaw, pitch: basePitch, dist: baseDist, delay: frameDelayMs,
        stepNum: totalSteps > 0 ? 1 : 0,
        label: totalSteps > 0 ? t('gifIntroLabel') : model.displayName,
        technique: t('gifIntroTech'), progress: 0,
      });
    }

    const totalAnimSteps = Math.max(1, totalSteps);
    for (let s = 0; s < totalSteps; s++) {
      const stepMeta = model.displaySteps[s], frames = Math.round(framesPerStep * timeToPlay(stepMeta));
      const stepLabel = stepMeta.displayLabel || stepMeta.displayTech || `Step ${s + 1}`;
      for (let f = 0; f < frames; f++) {
        const localT = f / (frames - 1);
        const globalFrac = (s + localT) / totalAnimSteps;
        const orbitOffset = camMode === 'orbit-spin' ? Math.sin(globalFrac * Math.PI * 2) * 0.34 : 0;
        schedule.push({
          pos: s + localT * 0.9999,
          yaw: baseYaw + orbitOffset,
          pitch: basePitch + (camMode === 'orbit-spin' ? Math.sin(globalFrac * Math.PI) * 0.08 : 0),
          dist: baseDist, delay: frameDelayMs, stepNum: s + 1,
          label: stepLabel,
          technique: stepMeta.displayTech || '', progress: globalFrac,
        });
      }
      schedule.push({
        pos: s + 0.9999,
        yaw: baseYaw + (camMode === 'orbit-spin' ? Math.sin(((s + 1) / totalAnimSteps) * Math.PI * 2) * 0.34 : 0),
        pitch: basePitch, dist: baseDist, delay: Math.round(frameDelayMs * holdFrames), stepNum: s + 1,
        label: stepLabel,
        technique: stepMeta.displayTech || '', progress: (s + 1) / totalAnimSteps,
      });
    }

    for (let f = 0; f < spinFrames; f++) {
      const frac = f / Math.max(1, spinFrames - 1);
      schedule.push({
        pos: totalSteps,
        yaw: includeSpin ? baseYaw + frac * Math.PI * 2 : baseYaw,
        pitch: basePitch + (includeSpin ? Math.sin(frac * Math.PI) * 0.14 : 0),
        dist: baseDist * (includeSpin ? 0.96 : 1.0), delay: frameDelayMs,
        stepNum: totalSteps, label: t('gifDoneLabel', model.displayName), technique: t('gifDoneTech'), progress: 1.0,
      });
    }

    const offCanvas = document.createElement('canvas');
    offCanvas.width = gw;
    offCanvas.height = gh;
    const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });

    const totalFrames = schedule.length;
    const { spinRest: spin } = state;
    const initBounds = computePaperBounds(evaluateAtPos(0).faces, spin);
    const gifTarget = { x: initBounds.center.x, y: initBounds.center.y, z: initBounds.center.z };
    const startDist = state.mode === 'free' ? idealDistanceForRadius(initBounds.radius) : libraryDistanceAt(0) * Math.max(1, state.userZoomScale);
    let gifDist = startDist;

    const finalizeGifBytes = (bytes) => {
      if (state.gifCancel) return;
      if (state.gifBlobUrl) URL.revokeObjectURL(state.gifBlobUrl);
      state.gifBlob = new Blob([bytes], { type: 'image/gif' });
      state.gifBlobUrl = URL.createObjectURL(state.gifBlob);
      $('gif-preview-img').src = state.gifBlobUrl;
      $('gif-meta-info').textContent = t('madeMeta', gw, gh, Math.round(schedule.reduce((a, b) => a + b.delay, 0) / 1000), sizeInWords(bytes.length));
      $('gif-progress-wrap').style.display = 'none';
      $('gif-start-btn').disabled = false;
      state.gifBusy = false;
      showMade('gif', true);
    };

    const renderGifFrame = (item) => {
      const frameData = evaluateAtPos(item.pos, { asMade: true });
      const fb = computePaperBounds(frameData.faces, spin);
      gifTarget.x += (fb.center.x - gifTarget.x) * 0.28;
      gifTarget.y += (fb.center.y - gifTarget.y) * 0.28;
      gifTarget.z += (fb.center.z - gifTarget.z) * 0.28;
      const fitD = state.mode === 'free' ? idealDistanceForRadius(fb.radius) : libraryDistanceAt(item.pos) * Math.max(1, state.userZoomScale);
      gifDist += (fitD * (item.dist / Math.max(0.1, baseDist)) - gifDist) * 0.24;
      renderOrigami3D(offCtx, gw, gh, frameData, {
        camera: { yaw: item.yaw, pitch: item.pitch, distance: gifDist, target: { ...gifTarget }, spin },
        frontColor: state.frontColor,
        backColor: state.backColor,
        paperPattern: state.paperPattern,
      paperMaterial: state.paperMaterial,
        customFrontTex: state.customFrontTexCanvas,
        customBackTex: state.customBackTexCanvas,
        isDark: state.isDark,
        showGuides: state.showGuides && item.progress < 1.0,
        showWireframe: state.showWireframe,
        showXRay: state.showXRay,
        showShadow: true,
        hudOverlay: includeHud
          ? { title: model.displayName, stepLabel: item.label, technique: item.technique, stepNum: item.stepNum, totalSteps, progress: item.progress }
          : null,
      });
    };

    // Prefer off-thread Inline Blob Web Worker so UI stays responsive during high-res GIF encoding
    const workerHandle = createGifWorker();
    if (workerHandle) {
      state.activeGifWorker = workerHandle;
      let inFlight = 0;
      let workerFailed = false;
      let resolveDone;
      const donePromise = new Promise((res) => { resolveDone = res; });

      workerHandle.worker.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'progress') {
          inFlight = Math.max(0, inFlight - 1);
          const pct = Math.round((msg.encoded / Math.max(1, totalFrames)) * 100);
          $('gif-progress-bar').style.width = `${pct}%`;
          $('gif-progress-text').textContent = t('gifEncoding', pct);
        } else if (msg.type === 'done') {
          resolveDone({ bytes: new Uint8Array(msg.buffer) });
        } else if (msg.type === 'error') {
          workerFailed = true;
          resolveDone({ error: msg.message || 'Worker error' });
        }
      };
      workerHandle.worker.onerror = () => {
        workerFailed = true;
        resolveDone({ error: 'Worker runtime error' });
      };

      workerHandle.worker.postMessage({ type: 'init', width: gw, height: gh, repeat: 0, totalFrames });
      for (let i = 0; i < totalFrames; i++) {
        if (state.gifCancel || workerFailed) break;
        while (inFlight >= 4 && !state.gifCancel && !workerFailed) {
          await new Promise(r => setTimeout(r, 4));
        }
        if (state.gifCancel || workerFailed) break;
        const item = schedule[i];
        renderGifFrame(item);
        const imgData = offCtx.getImageData(0, 0, gw, gh);
        const buf = imgData.data.buffer;
        inFlight++;
        workerHandle.worker.postMessage({ type: 'frame', buffer: buf, delay: item.delay }, [buf]);
        if (i % 2 === 0) await new Promise(r => setTimeout(r, 0));
      }

      if (state.gifCancel) {
        workerHandle.terminate();
        state.activeGifWorker = null;
        return;
      }

      if (!workerFailed) {
        workerHandle.worker.postMessage({ type: 'finish' });
        const result = await donePromise;
        workerHandle.terminate();
        state.activeGifWorker = null;
        if (result && result.bytes && !state.gifCancel) {
          finalizeGifBytes(result.bytes);
          return;
        }
      } else {
        workerHandle.terminate();
        state.activeGifWorker = null;
      }
      // If worker errored out, fall through to main-thread fallback below
      gifTarget.x = initBounds.center.x;
      gifTarget.y = initBounds.center.y;
      gifTarget.z = initBounds.center.z;
      gifDist = startDist;
    }

    // Main-thread fallback (e.g. strict CSP / sandbox blocking Blob Workers)
    const encoder = new GifEncoder(gw, gh, 0);
    for (let i = 0; i < totalFrames; i++) {
      if (state.gifCancel) {
        state.gifBusy = false;
        $('gif-start-btn').disabled = false;
        return;
      }
      const item = schedule[i];
      renderGifFrame(item);
      encoder.addFrame(offCtx.getImageData(0, 0, gw, gh).data, item.delay);
      const pct = Math.round(((i + 1) / totalFrames) * 100);
      $('gif-progress-bar').style.width = `${pct}%`;
      $('gif-progress-text').textContent = t('gifEncoding', pct);
      if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));
    }
    finalizeGifBytes(encoder.finish());
  }

  async function runFullProcessVideoExport() {
    if (state.videoBusy) return;
    const mimeType = pickBestVideoMimeType();
    if (!mimeType || typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
      if ($('video-unsupported-msg')) $('video-unsupported-msg').style.display = 'block';
      return;
    }
    const model = getLocalizedActiveModel();
    const totalSteps = model.displaySteps.length;
    const [vw, vh] = ($('video-resolution')?.value || '1280x720').split('x').map(Number);
    const fps = Number($('video-fps')?.value || 60);
    const stepDurationSec = Number($('video-speed')?.value || 0.95);
    const camMode = $('video-camera-mode')?.value || 'orbit-spin';
    const includeHud = !!$('video-show-hud')?.checked;
    const includeSpin = camMode === 'orbit-spin' || camMode === 'fixed-spin';

    const introSec = 0.45;
    const holdPerStepSec = 0.25;
    const spinSec = includeSpin ? 2.4 : 0.9;
    const stepsTotalSec = totalSteps * (stepDurationSec + holdPerStepSec);
    const totalSec = introSec + stepsTotalSec + spinSec;

    state.videoBusy = true;
    state.videoCancel = false;
    $('video-start-btn').disabled = true;
    $('video-result-wrap').style.display = 'none';
    $('video-progress-wrap').style.display = 'block';
    $('video-progress-wrap').scrollIntoView({ block: 'nearest' });
    $('video-progress-bar').style.width = '0%';
    $('video-progress-text').textContent = t('videoRecording', 0);

    const vCanvas = document.createElement('canvas');
    vCanvas.width = vw;
    vCanvas.height = vh;
    const vCtx = vCanvas.getContext('2d');

    const stream = vCanvas.captureStream(fps);
    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: vw >= 1920 ? 8_000_000 : 5_000_000 });
    } catch {
      recorder = new MediaRecorder(stream);
    }
    recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };

    const stopped = new Promise((res) => { recorder.onstop = res; });
    recorder.start(100);

    const baseYaw = state.camera.yaw;
    const basePitch = state.camera.pitch;
    const baseDist = state.camera.distance;
    const { spinRest: spin } = state;
    const initBounds = computePaperBounds(evaluateAtPos(0).faces, spin);
    const vidTarget = { x: initBounds.center.x, y: initBounds.center.y, z: initBounds.center.z };
    let vidDist = state.mode === 'free' ? idealDistanceForRadius(initBounds.radius) : libraryDistanceAt(0) * Math.max(1, state.userZoomScale);
    const totalAnimSteps = Math.max(1, totalSteps);
    const startTs = performance.now();

    const drawFrameAtSec = (elapsed) => {
      let pos = 0, yaw = baseYaw, pitch = basePitch, dist = baseDist;
      let stepNum = totalSteps > 0 ? 1 : 0;
      let label = totalSteps > 0 ? t('gifIntroLabel') : model.displayName;
      let technique = t('gifIntroTech');
      let progress = 0;

      if (elapsed <= introSec) {
        pos = 0;
      } else if (elapsed <= introSec + stepsTotalSec && totalSteps > 0) {
        const st = elapsed - introSec;
        const unit = stepDurationSec + holdPerStepSec;
        const sIdx = Math.min(totalSteps - 1, Math.floor(st / unit));
        const inStep = st - sIdx * unit;
        const localT = Math.min(1, inStep / stepDurationSec);
        const stepMeta = model.displaySteps[sIdx];
        pos = sIdx + localT * 0.9999;
        progress = (sIdx + localT) / totalAnimSteps;
        const orbitOffset = camMode === 'orbit-spin' ? Math.sin(progress * Math.PI * 2) * 0.34 : 0;
        yaw = baseYaw + orbitOffset;
        pitch = basePitch + (camMode === 'orbit-spin' ? Math.sin(progress * Math.PI) * 0.08 : 0);
        stepNum = sIdx + 1;
        label = stepMeta?.displayLabel || stepMeta?.displayTech || `Step ${sIdx + 1}`;
        technique = stepMeta?.displayTech || '';
      } else {
        const sp = Math.min(1, (elapsed - introSec - stepsTotalSec) / Math.max(0.1, spinSec));
        pos = totalSteps;
        progress = 1.0;
        yaw = includeSpin ? baseYaw + sp * Math.PI * 2 : baseYaw;
        pitch = basePitch + (includeSpin ? Math.sin(sp * Math.PI) * 0.14 : 0);
        dist = baseDist * (includeSpin ? 0.96 : 1.0);
        stepNum = totalSteps;
        label = t('gifDoneLabel', model.displayName);
        technique = t('gifDoneTech');
      }

      const frameData = evaluateAtPos(pos, { asMade: true });
      const fb = computePaperBounds(frameData.faces, spin);
      vidTarget.x += (fb.center.x - vidTarget.x) * 0.28;
      vidTarget.y += (fb.center.y - vidTarget.y) * 0.28;
      vidTarget.z += (fb.center.z - vidTarget.z) * 0.28;
      const fitD = state.mode === 'free' ? idealDistanceForRadius(fb.radius) : libraryDistanceAt(pos) * Math.max(1, state.userZoomScale);
      vidDist += (fitD * (dist / Math.max(0.1, baseDist)) - vidDist) * 0.24;

      renderOrigami3D(vCtx, vw, vh, frameData, {
        camera: { yaw, pitch, distance: vidDist, target: { ...vidTarget }, spin },
        frontColor: state.frontColor,
        backColor: state.backColor,
        paperPattern: state.paperPattern,
      paperMaterial: state.paperMaterial,
        customFrontTex: state.customFrontTexCanvas,
        customBackTex: state.customBackTexCanvas,
        isDark: state.isDark,
        showGuides: state.showGuides && progress < 1.0,
        showWireframe: state.showWireframe,
        showXRay: state.showXRay,
        showShadow: true,
        hudOverlay: includeHud
          ? { title: model.displayName, stepLabel: label, technique, stepNum, totalSteps, progress }
          : null,
      });
    };

    await new Promise((resolve) => {
      const stepRaf = () => {
        if (state.videoCancel) { resolve(); return; }
        const elapsed = (performance.now() - startTs) / 1000;
        const pct = Math.min(100, Math.round((elapsed / totalSec) * 100));
        drawFrameAtSec(Math.min(totalSec, elapsed));
        $('video-progress-bar').style.width = `${pct}%`;
        $('video-progress-text').textContent = t('videoRecording', pct);
        if (elapsed >= totalSec) { resolve(); return; }
        requestAnimationFrame(stepRaf);
      };
      requestAnimationFrame(stepRaf);
    });

    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
    stream.getTracks().forEach(tr => tr.stop());

    state.videoBusy = false;
    $('video-start-btn').disabled = false;
    $('video-progress-wrap').style.display = 'none';

    if (state.videoCancel) {
      showMade('video', false);
      return;
    }

    const blobType = recorder.mimeType || mimeType;
    const blob = new Blob(chunks, { type: blobType });
    if (state.videoBlobUrl) URL.revokeObjectURL(state.videoBlobUrl);
    state.videoBlob = blob;
    state.videoMime = blobType;
    state.videoBlobUrl = URL.createObjectURL(blob);

    const previewEl = $('video-preview-el');
    if (previewEl) {
      previewEl.src = state.videoBlobUrl;
      previewEl.play?.().catch(() => undefined);
    }
    $('video-meta-info').textContent = t('madeMeta', vw, vh, Math.round(totalSec), sizeInWords(blob.size));
    showMade('video', true);
  }

  // ---- Wire Up Event Listeners ----
  $('tab-library').addEventListener('click', () => switchMode('library'));
  $('tab-free').addEventListener('click', () => switchMode('free'));
  $('btn-lang-toggle').addEventListener('click', toggleLanguage);

  // Mobile sheet drawer & quick thumb bar listeners
  $('sheet-backdrop').addEventListener('click', closeSheet);
  $('sheet-close-btn').addEventListener('click', closeSheet);
  $('mob-open-library').addEventListener('click', openSheet);
  $('mob-open-tools').addEventListener('click', openSheet);
  $('mob-play').addEventListener('click', togglePlay);
  $('mob-prev').addEventListener('click', () => jumpToStep(Math.max(0, Math.ceil(state.playPos) - 1)));
  $('mob-next').addEventListener('click', () => jumpToStep(Math.min(getActiveModel().steps.length, Math.floor(state.playPos) + 1)));
  $('mob-undo').addEventListener('click', undoFreeStep);
  $('mob-redo').addEventListener('click', redoFreeStep);
  $('mob-unfold').addEventListener('click', unfoldLastByButton);
  $('mob-interact-toggle').addEventListener('click', () => {
    // 1-tap cycle: fold by hand -> draw a line -> scissors -> back to the hands
    setInteractMode(isHandMode() ? 'line' : isLineMode() ? 'cut' : 'hand');
  });
  $('mob-fold-dir').addEventListener('click', turnFoldDir);

  // View, X-Ray, Dark Mode & color controls
  $('color-front').addEventListener('input', (e) => takePaperColors({ front: e.target.value, back: state.backColor }));
  $('color-back').addEventListener('input', (e) => takePaperColors({ front: state.frontColor, back: e.target.value }));
  if ($('btn-swap-colors')) $('btn-swap-colors').addEventListener('click', swapPaperColors);
  $('toggle-guides').addEventListener('click', (e) => { state.showGuides = !state.showGuides; e.currentTarget.classList.toggle('active', state.showGuides); });
  $('toggle-cp').addEventListener('click', (e) => {
    state.showCP = state.askedForCP = !state.showCP;
    e.currentTarget.classList.toggle('active', state.showCP);
    syncCpOverlayVisibility();
  });
  if ($('btn-cp-close')) {
    $('btn-cp-close').addEventListener('click', () => {
      state.showCP = false;
      $('toggle-cp')?.classList.remove('active');
      syncCpOverlayVisibility();
    });
  }
  if ($('toggle-xray')) {
    $('toggle-xray').addEventListener('click', (e) => {
      state.showXRay = !state.showXRay;
      if (state.showXRay && state.showWireframe) {
        state.showWireframe = false;
        $('toggle-wire')?.classList.remove('active');
      }
      e.currentTarget.classList.toggle('active', state.showXRay);
    });
  }
  $('toggle-wire').addEventListener('click', (e) => {
    state.showWireframe = !state.showWireframe;
    if (state.showWireframe && state.showXRay) {
      state.showXRay = false;
      $('toggle-xray')?.classList.remove('active');
    }
    e.currentTarget.classList.toggle('active', state.showWireframe);
  });
  if ($('toggle-dark')) {
    $('toggle-dark').addEventListener('click', () => {
      const nextPref = state.isDark ? 'light' : 'dark';
      saveThemePref(nextPref);
      applyTheme(nextPref);
      renderAll();
    });
  }
  if ($('btn-open-cp-modal')) $('btn-open-cp-modal').addEventListener('click', openCpModal);
  if (cpCanvas) cpCanvas.addEventListener('click', openCpModal);
  if ($('cp-modal-close-btn')) $('cp-modal-close-btn').addEventListener('click', closeCpModal);
  if ($('cp-modal')) $('cp-modal').addEventListener('click', (e) => { if (e.target === $('cp-modal')) closeCpModal(); });
  if ($('cp-modal-svg-btn')) $('cp-modal-svg-btn').addEventListener('click', exportCurrentCreaseSvg);

  const SOUND_KEY = 'origami3d_sound_v1';
  try { state.soundOn = localStorage.getItem(SOUND_KEY) !== 'off'; } catch { state.soundOn = true; }
  if ($('toggle-sound')) {
    $('toggle-sound').classList.toggle('active', state.soundOn);
    $('toggle-sound').addEventListener('click', (e) => {
      state.soundOn = !state.soundOn;
      e.currentTarget.classList.toggle('active', state.soundOn);
      try { localStorage.setItem(SOUND_KEY, state.soundOn ? 'on' : 'off'); } catch { /* storage blocked */ }
      if (state.soundOn) paperAudio.crease(0.6);
    });
  }
  const PHYSICS_KEY = 'origami3d_physics_v1';
  try { state.paperPhysics = localStorage.getItem(PHYSICS_KEY) !== 'off'; } catch { state.paperPhysics = true; }
  if ($('toggle-physics')) {
    $('toggle-physics').classList.toggle('active', state.paperPhysics);
    $('toggle-physics').addEventListener('click', (e) => {
      state.paperPhysics = !state.paperPhysics;
      e.currentTarget.classList.toggle('active', state.paperPhysics);
      try { localStorage.setItem(PHYSICS_KEY, state.paperPhysics ? 'on' : 'off'); } catch { /* storage blocked */ }
      if (!state.paperPhysics) clearUnpressedSpringback();
      syncUI();
    });
  }

  // Camera presets (always re-center & auto-frame the current paper!)
  function applyCameraPreset(yaw, pitch, presetKey = '', walk = 0, isHeldUp = false) {
    state.autoOrbit = false;
    state.activeCamPreset = presetKey;
    const isStraight = presetKey === 'front' || (presetKey === 'back' && isViewingBackSide()); // pressed for the side in view: lay it straight
    resetLook(!isStraight);
    state.isHeldUp = isHeldUp; // (before the eye, not on the desk)
    // `walk`: that far around the desk (back again with the next button, unless the sheet was turned by hand since then)
    const { walked, spinRest } = state, own = !isStraight && walked?.to === spinRest ? walked.from : spinRest;
    state.walked = walk ? { from: own, to: own + walk } : null;
    state.spinRest = own + walk;
    const bounds = getCurrentPaperBounds();
    state.targetCamera = { yaw, pitch, distance: comfortableDistance(bounds) };
    syncCamButtons();
  }
  function resetCameraView(notify = false) {
    if (state.mode === 'free') {
      const home = getFreeHomeView();
      applyCameraPreset(home.yaw, home.pitch, 'front');
    } else {
      const m = getActiveModel();
      const c = m.defaultCamera || { yaw: 0.52, pitch: 0.38 };
      applyCameraPreset(c.yaw, c.pitch, '3d');
    }
    if (notify) showToast(t('toastCamReset'), 1400);
  }
  /** Is there nothing that stands up from the paper at this moment? */
  function liesFlatAt(pos) {
    const heights = evaluateAtPos(pos).faces.flatMap(f => f.pts.map(p => p.z || 0));
    return heights.reduce((most, z) => Math.max(most, z), -Infinity) - heights.reduce((least, z) => Math.min(least, z), Infinity) < 0.06;
  }
  /** From the side, to see how high it stands. Paper on the desk: the head goes down to the right of the chair, not around to the far side. */
  function lookAcross() {
    const isBack = isViewingBackSide();
    if (state.mode === 'free') applyCameraPreset(...(onTheDesk().rests ? [isBack ? Math.PI : 0, ACROSS.pitch, '3d', isBack ? -ACROSS.spin : ACROSS.spin] : [HELD_UP.yaw, HELD_UP.pitch, '3d', 0, true]));
    else applyCameraPreset(...(isAtDesk() ? [(isBack ? Math.PI : 0) + 0.38, -0.66] : [0.52, 0.38]), '3d');
  }
  /** What lies on the desk is seen as from there: from the side with the head low, or from straight above. */
  function onTheDesk() {
    const lies = state.mode === 'free' ? restsOnDesk(evaluateAtPos(state.playPos).faces) : null;
    return lies?.rests ? lies : { rests: false, tall: 0 };
  }
  function lookFromTheSide() {
    const { rests, tall } = onTheDesk();
    applyCameraPreset(...(rests ? [0.0, tall > 0.15 ? -1.3 : -1.12, 'side', -Math.PI / 2] : [1.48, 0.22, 'side', 0, true]));
  }
  function lookFromAbove() {
    const { rests } = onTheDesk();
    applyCameraPreset(0.0, rests ? 0.0 : 1.32, 'top', 0, !rests);
  }
  $('cam-3d').addEventListener('click', lookAcross);
  const deskPitchOr = (pitch) => (isAtDesk() ? HAND_HOME_PITCH : pitch);
  $('cam-front').addEventListener('click', () => applyCameraPreset(0.0, deskPitchOr(0.02), 'front'));
  if ($('cam-back')) $('cam-back').addEventListener('click', () => applyCameraPreset(Math.PI, deskPitchOr(0.04), 'back'));
  $('cam-side').addEventListener('click', lookFromTheSide);
  $('cam-top').addEventListener('click', lookFromAbove);
  $('cam-spin').addEventListener('click', () => {
    // (it stops as it is seen at that moment, which is not the view it started from)
    if (state.autoOrbit) { leaveCamPreset(); return; }
    // A box is turned on the desk; what is drawn upright, or has a back to show, turns before the eye
    state.onTurntable = onTheDesk().tall > 0.15;
    if (state.onTurntable) applyCameraPreset(0.0, Math.max(-1.05, Math.min(-0.85, state.camera.pitch)));
    else state.isHeldUp = true;
    state.autoOrbit = true;
    syncCamButtons();
  });

  // Playback controls
  $('btn-play').addEventListener('click', togglePlay);
  $('btn-restart').addEventListener('click', () => {
    const goesOn = state.playing && !state.practice.active;
    jumpToStep(0);
    if (goesOn) Object.assign(state, { playing: true, stepHoldTimer: 0, loopHoldTimer: 0 });
    syncPlaybackControls();
  });
  $('btn-prev').addEventListener('click', () => jumpToStep(Math.max(0, Math.ceil(state.playPos) - 1)));
  $('btn-next').addEventListener('click', () => jumpToStep(Math.min(getActiveModel().steps.length, Math.floor(state.playPos) + 1)));
  $('timeline-slider').addEventListener('input', (e) => {
    const pos = Number(e.target.value);
    putPaperDown();
    clearUnpressedSpringback();
    Object.assign(state, { playing: false, playPos: pos });
    syncPlaybackControls();
    syncPracticeToPlayPos();
  });
  $('speed-select').addEventListener('change', (e) => { state.playbackSpeed = Number(e.target.value); });
  if ($('btn-loop')) $('btn-loop').addEventListener('click', toggleLoopPlay);

  // Practice Mode floating HUD buttons
  $('btn-practice-start').addEventListener('click', () => startPracticeMode(alongFrom()));
  $('btn-practice-anew').addEventListener('click', () => startPracticeMode());
  if ($('btn-practice-auto')) $('btn-practice-auto').addEventListener('click', () => advancePracticeStep(true));
  if ($('btn-practice-to-free')) {
    $('btn-practice-to-free').addEventListener('click', () => {
      branchCurrentToFreeStudio(isPracticeDone() ? null : state.practice.stepIdx);
    });
  }
  if ($('btn-practice-exit')) $('btn-practice-exit').addEventListener('click', () => exitPracticeMode(true));

  // Free Fold Studio controls
  $('free-title-input').addEventListener('input', (e) => {
    state.freeTitle = e.target.value;
    $('work-title-badge').textContent = state.freeTitle || t('defaultFreeTitle');
    if ($('gif-modal').classList.contains('open')) {
      $('gif-work-name').textContent = t('gifWorkSub', state.freeTitle || t('defaultFreeTitle'), getLocalizedActiveModel().displaySteps.length);
    }
    saveFreeDraft();
  });
  document.querySelectorAll('[data-interact]').forEach(btn => {
    btn.addEventListener('click', () => {
      setInteractMode(btn.dataset.interact);
      if (state.sheetOpen) closeSheet(); // (the paper is what it is wanted for)
    });
  });
  document.querySelectorAll('[data-fold-dir]').forEach(btn => {
    btn.addEventListener('click', () => setFoldDir(btn.dataset.foldDir));
  });
  document.querySelectorAll('[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => setFoldTool(btn.dataset.tool === 'fold' ? state.freeFoldDir : btn.dataset.tool));
    btn.addEventListener('pointerenter', () => {
      if (state.mode === 'free' && state.pickP1 && state.pickP2) {
        state.previewSkillOverride = btn.dataset.tool === 'fold' ? state.freeFoldDir : btn.dataset.tool;
      }
    });
    btn.addEventListener('pointerleave', () => {
      if (state.previewSkillOverride) state.previewSkillOverride = null;
    });
  });
  document.querySelectorAll('[data-scale]').forEach(btn => {
    btn.addEventListener('click', () => setScaleMode(btn.dataset.scale));
  });
  document.querySelectorAll('[data-pattern]').forEach(btn => {
    btn.addEventListener('click', () => takePattern(btn.dataset.pattern));
  });
  document.querySelectorAll('[data-material]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.paperMaterial = getPaperMaterial(btn.dataset.material).id;
      clearUnpressedSpringback();
      saveFreeDraft();
      syncUI();
    });
  });
  if ($('btn-press-crease')) {
    $('btn-press-crease').addEventListener('click', () => pressUnpressedCrease());
  }
  if ($('btn-mirror-toggle')) $('btn-mirror-toggle').addEventListener('click', toggleMirrorFold);
  $('btn-unfold-last').addEventListener('click', unfoldLastByButton);
  $('btn-unfold-all').addEventListener('click', unfoldAllFreeSteps);
  $('free-angle-slider').addEventListener('input', (e) => setFreeAngle(Number(e.target.value)));
  document.querySelectorAll('[data-angle]').forEach(btn => {
    btn.addEventListener('click', () => setFreeAngle(Number(btn.dataset.angle)));
  });
  /** A finger comes down beside a small button as easily as on it: the one closest to a tap on the bar, if there is any. */
  const buttonNearest = (bar, { clientX: x, clientY: y }) => [...bar.querySelectorAll('button:not(:disabled)')].reduce((best, el) => {
    const r = el.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    return r.width && d < best.d ? { el, d } : best;
  }, { el: null, d: 14 }).el;
  let lastChipTap = null;
  if ($('free-context-bar')) {
    $('free-context-bar').addEventListener('click', (e) => {
      const chip = e.target.closest('button') || (e.pointerType === 'mouse' ? null : buttonNearest(e.currentTarget, e));
      if (!chip || chip.classList.contains('is-off')) return;
      // A quick second tap means what stood there for the first one: the row may have closed up in the meantime
      const now = performance.now(), says = JSON.stringify(chip.dataset), last = lastChipTap;
      lastChipTap = { says, at: now, x: e.clientX, y: e.clientY };
      if (last && now - last.at < 600 && last.says !== says && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 24) return;
      if (chip.dataset.ctxPressCrease) {
        pressUnpressedCrease();
      } else if (chip.dataset.ctxPart) {
        keepOtherPart(+chip.dataset.ctxPart);
      } else if (chip.dataset.ctxUnfoldAll) {
        unfoldAllFreeSteps();
      } else if (chip.dataset.ctxPile) {
        foldLastWithPile();
      } else if (chip.dataset.ctxMouth) {
        const way = chip.dataset.ctxMouth;
        if (mouthAtHand()) playMouth(way === 'shut' ? 0 : mouthWayAcross() * (way === 'across' ? 1 : -1));
      } else if (chip.dataset.ctxPleats) {
        if (pleatsAtHand()) playPleats({ as: chip.dataset.ctxPleats });
      } else if (chip.dataset.ctxPaper) {
        applyPaperSizePreset(chip.dataset.ctxPaper, true);
      } else if (chip.dataset.ctxPapers) {
        paperAsked = chip.dataset.ctxPapers;
        updateFreeContextBar();
      } else if (chip.dataset.ctxPattern) {
        takePattern(chip.dataset.ctxPattern);
      } else if (chip.dataset.ctxColor) {
        takePaperColors(PAPER_PRESETS.find(p => p.id === chip.dataset.ctxColor));
      } else if (chip.dataset.ctxPleatOn) {
        pleatToTheEnd();
      } else if (chip.dataset.ctxRest) {
        foldRestAgain();
      } else if (chip.dataset.ctxBehind) {
        foldLastBehind();
      } else if (chip.dataset.ctxWay !== undefined) {
        foldLastAnotherWay(chip.dataset.ctxWay);
      } else if (chip.dataset.ctxMeant) {
        foldAsMeant(chip.dataset.ctxMeant);
      } else if (chip.dataset.ctxStand !== undefined) {
        standLastInstead();
      } else if (chip.dataset.ctxFlap) {
        state.handFlapAction = chip.dataset.ctxFlap === 'crease' ? 'crease' : 'swing';
        updateFreeBanner();
      } else if (chip.dataset.ctxPlayOn) {
        togglePlay();
      } else if (chip.dataset.ctxFork !== undefined) {
        forkFreeFromStep(Number(chip.dataset.ctxFork));
      } else if (chip.dataset.ctxDir) {
        turnFoldDir();
      } else if (chip.dataset.ctxFlip) {
        flipLastStepDirection();
      } else if (chip.dataset.ctxToggleScope) {
        toggleLastStepLayerScope();
      } else if (chip.dataset.ctxToPrecrease) {
        convertLastStepToPrecrease();
      } else if (chip.dataset.ctxAngle) {
        setFreeAngle(Number(chip.dataset.ctxAngle));
      } else if (chip.dataset.ctxLastAngle) {
        setLastStepAngle(Number(chip.dataset.ctxLastAngle));
      } else if (chip.dataset.ctxMore) {
        lineWays.isOpen = !lineWays.isOpen;
        updateFreeContextBar();
      } else if (chip.dataset.ctxAlong) {
        foldAlongLine(chip.dataset.ctxAlong);
      } else if (chip.dataset.ctxScale) {
        setScaleMode(chip.dataset.ctxScale);
      } else if (chip.dataset.ctxClear) {
        clearInteractiveDraft();
        updateFreeBanner();
      } else if (chip.dataset.ctxResetTool) {
        setFoldTool(state.freeFoldDir);
      } else if (chip.dataset.ctxDismissPost) {
        const le = getLastEditableFoldStep();
        if (le) state.dismissedPostFoldStepIdx = le.index;
        updateFreeContextBar();
      }
    });
    $('free-context-bar').addEventListener('pointerover', (e) => {
      if (state.mode !== 'free' || !state.pickP1 || !state.pickP2) return;
      const chip = e.target.closest('button[data-ctx-along]');
      if (chip) state.previewSkillOverride = chip.dataset.ctxAlong;
    });
    $('free-context-bar').addEventListener('pointerout', (e) => {
      const chip = e.target.closest('button[data-ctx-along]');
      if (chip && !chip.contains(e.relatedTarget)) state.previewSkillOverride = null;
    });
  }
  $('free-pleat-offset').addEventListener('input', (e) => { state.freePleatOffset = Number(e.target.value); $('free-pleat-val').textContent = `${Math.round(state.freePleatOffset * 100)}%`; });
  function syncLayerButtons() {
    const shown = shownLayerScope(), inHand = isHandMode();
    for (const [scope, name] of [['all', inHand ? 'pileAll' : 'layerAll'], ['top', inHand ? 'pileOne' : 'layerTop'], ['bottom', 'layerBottom']]) {
      const b = $(`layer-${scope}`);
      if (!b) continue;
      b.classList.toggle('active', scope === shown);
      b.dataset.i18n = name;
      b.textContent = t(name);
      if (scope === 'bottom') b.style.display = inHand ? 'none' : ''; // (the hand turns the paper over for that)
    }
  }
  function setLayerScope(scope, withToast = false) {
    const inHand = isHandMode();
    if (inHand) {
      state.handTakesPile = scope === 'all';
      closeSheetFan();
    } else state.freeLayerScope = scope;
    syncLayerButtons();
    syncQuickRail();
    syncOptionsSummary();
    updateFreeBanner();
    if (withToast) {
      const [all, one] = inHand ? ['toastHandPile', 'toastHandFront'] : ['toastLayerAll', 'toastLayerOne'];
      showToast(t(scope === 'all' ? all : one), inHand ? 2600 : 2000);
    }
  }
  const toggleSingleFlapScope = () => setLayerScope(shownLayerScope() === 'all' ? 'top' : 'all', true);
  $('layer-all').addEventListener('click', () => setLayerScope('all'));
  $('layer-top').addEventListener('click', () => setLayerScope('top'));
  if ($('layer-bottom')) $('layer-bottom').addEventListener('click', () => setLayerScope('bottom'));
  document.querySelectorAll('[data-paper-size]').forEach(btn => {
    btn.addEventListener('click', () => applyPaperSizePreset(btn.dataset.paperSize));
  });
  if ($('btn-paper-orient')) {
    $('btn-paper-orient').addEventListener('click', swapPaperOrientation);
  }
  const applyCustomPaperFromInputs = () => {
    const wVal = parseFloat($('paper-custom-w')?.value || '15');
    const hVal = parseFloat($('paper-custom-h')?.value || '15');
    if (!Number.isFinite(wVal) || !Number.isFinite(hVal) || wVal <= 0 || hVal <= 0) return;
    const spec = makePaperSpec(wVal, hVal, 0, 'custom');
    setFreePaperSize(spec, `${spec.cmW}×${spec.cmH} (${formatRatioLabel(spec)})`);
  };
  if ($('btn-paper-custom-apply')) {
    $('btn-paper-custom-apply').addEventListener('click', applyCustomPaperFromInputs);
  }
  for (const id of ['paper-custom-w', 'paper-custom-h']) {
    const el = $(id);
    if (el) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyCustomPaperFromInputs(); });
  }

  document.querySelectorAll('[data-macro]').forEach(btn => btn.addEventListener('click', () => applyQuickMacro(btn.dataset.macro)));
  $('fold-quick').addEventListener('toggle', drawMacroPictures);
  if ($('btn-undo')) $('btn-undo').addEventListener('click', undoFreeStep);
  if ($('btn-redo')) $('btn-redo').addEventListener('click', redoFreeStep);
  /** A new sheet comes at once: nothing is lost by it, so nothing is asked. */
  function takeNewSheet() {
    if (state.mode !== 'free') switchMode('free');
    const hasNoRoom = keepWhatLies() === 'toastNoRoomAside';
    resetFreeStudio();
    paperAudio.pickup();
    showToast(t(!state.freeResetBackup ? 'toastNewSheet' : hasNoRoom ? 'toastNoRoomAside' : 'toastNewSheetUndoable'), !state.freeResetBackup ? 2400 : hasNoRoom ? 6000 : 4500);
  }
  $('qbtn-new').addEventListener('click', takeNewSheet);

  // Floating Quick-Action Rail controls (in Free Fold Canvas)
  if ($('qbtn-dir')) $('qbtn-dir').addEventListener('click', turnFoldDir);
  if ($('qbtn-layer')) $('qbtn-layer').addEventListener('click', toggleSingleFlapScope);
  if ($('qbtn-mirror')) $('qbtn-mirror').addEventListener('click', toggleMirrorFold);
  if ($('qbtn-flip')) $('qbtn-flip').addEventListener('click', () => applyQuickMacro('flip'));
  if ($('qbtn-rot')) $('qbtn-rot').addEventListener('click', () => applyQuickMacro('rot45'));
  if ($('qbtn-unfold')) $('qbtn-unfold').addEventListener('click', unfoldLastByButton);
  if ($('qbtn-undo')) $('qbtn-undo').addEventListener('click', undoFreeStep);
  if ($('qbtn-redo')) $('qbtn-redo').addEventListener('click', redoFreeStep);

  // Keyboard Shortcuts Modal controls
  if ($('btn-shortcuts')) $('btn-shortcuts').addEventListener('click', () => { closeViewMenu(); openShortcutsModal(); });

  // View menu
  function setViewMenu(open) {
    const menu = $('view-menu');
    const btn = $('btn-view-menu');
    if (!menu || !btn) return;
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('active', open);
  }
  function closeViewMenu() { setViewMenu(false); }
  if ($('btn-view-menu')) {
    $('btn-view-menu').addEventListener('click', (e) => {
      e.stopPropagation();
      setViewMenu($('view-menu').hidden);
    });
    $('view-menu').addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', closeViewMenu);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeViewMenu(); });
  }
  if ($('shortcuts-close-btn')) $('shortcuts-close-btn').addEventListener('click', closeShortcutsModal);
  if ($('shortcuts-modal')) {
    $('shortcuts-modal').addEventListener('click', (e) => { if (e.target === $('shortcuts-modal')) closeShortcutsModal(); });
  }
  // Fold Guide Modal & Inline Tool Guide Card controls
  for (const id of ['btn-fold-guide', 'btn-banner-help']) $(id)?.addEventListener('click', openFoldGuideModal);
  if ($('fold-guide-close-btn')) $('fold-guide-close-btn').addEventListener('click', closeFoldGuideModal);
  if ($('fold-guide-modal')) {
    $('fold-guide-modal').addEventListener('click', (e) => { if (e.target === $('fold-guide-modal')) closeFoldGuideModal(); });
  }
  if ($('fold-guide-body')) {
    $('fold-guide-body').addEventListener('click', (e) => {
      const useBtn = e.target.closest('[data-guide-use]');
      if (useBtn) {
        const tool = useBtn.dataset.guideUse;
        closeFoldGuideModal();
        if (state.mode !== 'free') switchMode('free');
        setInteractMode(tool === 'fold' ? 'hand' : 'line');
        setFoldTool(tool === 'fold' ? state.freeFoldDir : tool);
        closeSheet();
        return;
      }
      const does = e.target.closest('[data-guide-base], [data-guide-lesson]')?.dataset;
      if (does?.guideBase) foldBase(does.guideBase);
      else if (does) watchLesson(does.guideLesson);
    });
  }
  if ($('tool-guide-card')) {
    $('tool-guide-card').addEventListener('click', (e) => {
      const prepBtn = e.target.closest('[data-tool-prep]');
      if (prepBtn) {
        prepareDemoForTool(prepBtn.dataset.toolPrep);
        return;
      }
      const demoBtn = e.target.closest('[data-tool-demo]');
      if (demoBtn) {
        watchLesson(TOOL_DEMO_MODEL_MAP[demoBtn.dataset.toolDemo]);
      }
    });
  }

  // Unified Export Studio Modal controls (GIF · PNG · SVG)
  $('btn-open-gif').addEventListener('click', () => openGifModal('gif'));
  $('gif-close-btn').addEventListener('click', closeGifModal);
  $('gif-modal').addEventListener('click', (e) => { if (e.target === $('gif-modal')) closeGifModal(); });
  $('gif-start-btn').addEventListener('click', runFullProcessGifExport);
  document.querySelectorAll('[data-export-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchExportTab(btn.dataset.exportTab));
  });
  if ($('png-resolution')) $('png-resolution').addEventListener('change', refreshPngExportPreview);
  if ($('png-transparent')) $('png-transparent').addEventListener('change', refreshPngExportPreview);
  document.querySelectorAll('[data-save-file]').forEach((btn) => {
    btn.addEventListener('click', () => saveMadeFile(btn.dataset.saveFile));
  });
  document.querySelectorAll('[data-send-file]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const file = madeFile(btn.dataset.sendFile);
      if (!canSendFile(file) || !await sendOn({ files: [file], title: getLocalizedActiveModel().displayName })) saveMadeFile(btn.dataset.sendFile);
    });
  });
  // Something else is wished for than what lies there made: making it is the thing to do again
  for (const kind of ['gif', 'video']) {
    $(`export-pane-${kind}`).addEventListener('change', () => {
      $(`${kind}-start-btn`).classList.add('btn-primary');
      $(`${kind}-start-btn`).classList.remove('btn-secondary');
    });
  }
  if ($('btn-download-svg')) $('btn-download-svg').addEventListener('click', exportCurrentCreaseSvg);
  if ($('btn-download-fold')) $('btn-download-fold').addEventListener('click', exportCurrentFoldFile);
  if ($('cp-modal-fold-btn')) $('cp-modal-fold-btn').addEventListener('click', exportCurrentFoldFile);
  if ($('gif-cancel-btn')) $('gif-cancel-btn').addEventListener('click', cancelGifExport);
  if ($('video-start-btn')) $('video-start-btn').addEventListener('click', runFullProcessVideoExport);
  if ($('video-cancel-btn')) $('video-cancel-btn').addEventListener('click', cancelVideoExport);
  if ($('btn-print-sheet-pdf')) {
    $('btn-print-sheet-pdf').addEventListener('click', () => {
      if (!state.sheetCanvas) refreshSheetExportPreview();
      printInstructionSheetPdf(state.sheetCanvas, getLocalizedActiveModel().displayName);
    });
  }

  // Inline Work Title Edit (Free Fold HUD)
  const beginInlineTitleEdit = () => {
    if (state.mode !== 'free') return;
    const badge = $('work-title-badge');
    const inp = $('work-title-inline-input');
    if (!badge || !inp) return;
    inp.value = state.freeTitle || t('defaultFreeTitle');
    badge.style.display = 'none';
    if ($('btn-edit-title')) $('btn-edit-title').style.display = 'none';
    inp.style.display = 'inline-block';
    inp.focus();
    inp.select();
  };
  const finishInlineTitleEdit = (save) => {
    const badge = $('work-title-badge');
    const inp = $('work-title-inline-input');
    if (!badge || !inp || inp.style.display === 'none') return;
    if (save) {
      const next = inp.value.trim().slice(0, 80);
      if (next) {
        state.freeTitle = next;
        if ($('free-title-input')) $('free-title-input').value = next;
        saveFreeDraft();
      }
    }
    inp.style.display = 'none';
    inp.blur();
    badge.textContent = state.freeTitle || t('defaultFreeTitle');
    badge.style.display = '';
    if ($('btn-edit-title')) $('btn-edit-title').style.display = state.mode === 'free' ? 'inline-flex' : 'none';
  };
  if ($('btn-edit-title')) $('btn-edit-title').addEventListener('click', beginInlineTitleEdit);
  if ($('work-title-badge')) {
    $('work-title-badge').addEventListener('click', () => { if (state.mode === 'free') beginInlineTitleEdit(); });
  }
  if ($('work-title-inline-input')) {
    $('work-title-inline-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finishInlineTitleEdit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finishInlineTitleEdit(false); }
    });
    $('work-title-inline-input').addEventListener('blur', () => finishInlineTitleEdit(true));
  }

  // Inline Per-Step Note Edit (Free Fold HUD)
  const beginStepNoteEdit = () => {
    if (state.mode !== 'free' || state.freeSteps.length === 0) return;
    const curIdx = shownStepIdx(state.freeSteps.length);
    const inp = $('hud-step-note-input');
    if (!inp || curIdx < 0) return;
    inp.value = state.freeSteps[curIdx]?.note || '';
    inp.dataset.stepIdx = String(curIdx);
    if ($('hud-step-note-text')) $('hud-step-note-text').style.display = 'none';
    if ($('btn-edit-step-note')) $('btn-edit-step-note').style.display = 'none';
    $('hud-step-note-row')?.classList.remove('is-empty');
    inp.style.display = 'inline-block';
    inp.focus();
  };
  const finishStepNoteEdit = (save) => {
    const inp = $('hud-step-note-input');
    if (!inp || inp.style.display === 'none') return;
    const idx = Number(inp.dataset.stepIdx), step = wholeSteps()[idx], note = inp.value.trim().slice(0, 240);
    if (save && step && note !== (step.note || '')) {
      noteOnStep(idx, note);
      saveFreeDraft();
      renderTimelineSteps();
    }
    inp.style.display = 'none';
    inp.blur();
    syncPlaybackControls();
  };
  if ($('btn-edit-step-note')) $('btn-edit-step-note').addEventListener('click', beginStepNoteEdit);
  if ($('hud-step-note-input')) {
    $('hud-step-note-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finishStepNoteEdit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finishStepNoteEdit(false); }
    });
    $('hud-step-note-input').addEventListener('blur', () => finishStepNoteEdit(true));
  }

  // Kawasaki 180° flat-foldability checker toggles (View menu & CP modal)
  const toggleKawasaki = () => {
    state.showKawasaki = !state.showKawasaki;
    if ($('toggle-kawasaki')) $('toggle-kawasaki').classList.toggle('active', state.showKawasaki);
    if ($('cp-kawasaki-toggle')) {
      $('cp-kawasaki-toggle').classList.toggle('active', state.showKawasaki);
      $('cp-kawasaki-toggle').setAttribute('aria-pressed', String(state.showKawasaki));
    }
    if ($('cp-modal')?.classList.contains('open')) {
      renderCreaseStatsAndCanvas($('cp-modal-canvas'), $('cp-modal-stats'));
    }
    renderAll();
  };
  if ($('toggle-kawasaki')) $('toggle-kawasaki').addEventListener('click', toggleKawasaki);
  if ($('cp-kawasaki-toggle')) $('cp-kawasaki-toggle').addEventListener('click', toggleKawasaki);

  // Custom Front/Back Photo Paper Texture uploads & clear buttons
  if ($('btn-tex-front') && $('tex-front-input')) {
    $('btn-tex-front').addEventListener('click', () => $('tex-front-input').click());
    $('tex-front-input').addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (f) loadImageFileToTexture('front', f);
    });
  }
  if ($('btn-tex-front-clear')) {
    $('btn-tex-front-clear').addEventListener('click', () => {
      hydrateCustomTexture('front', '');
      saveFreeDraft();
      renderAll();
    });
  }
  if ($('btn-tex-back') && $('tex-back-input')) {
    $('btn-tex-back').addEventListener('click', () => $('tex-back-input').click());
    $('tex-back-input').addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (f) loadImageFileToTexture('back', f);
    });
  }
  if ($('btn-tex-back-clear')) {
    $('btn-tex-back-clear').addEventListener('click', () => {
      hydrateCustomTexture('back', '');
      saveFreeDraft();
      renderAll();
    });
  }

  // Bidirectional 2D CP -> 3D Crease Highlight & Inspector
  const bindCpHover = (targetCanvas, isModal) => {
    if (!targetCanvas) return;
    const hitFromEv = (ev) => {
      const rect = targetCanvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const px = ((ev.clientX - rect.left) / rect.width) * targetCanvas.width;
      const py = ((ev.clientY - rect.top) / rect.height) * targetCanvas.height;
      const frame = evaluateAtPos(state.playPos);
      return hitTestCrease2D(px, py, targetCanvas.width, creasePatternOf(frame), getActivePaperAspect(), isModal ? 12 : 9);
    };
    targetCanvas.addEventListener('mousemove', (ev) => {
      const hit = hitFromEv(ev);
      state.highlightedCrease = hit ? hit.crease : null;
      targetCanvas.style.cursor = hit ? 'pointer' : '';
      if (isModal) updateCpInspector();
    });
    targetCanvas.addEventListener('mouseleave', () => {
      state.highlightedCrease = null;
      if (isModal) updateCpInspector();
    });
    if (isModal) {
      targetCanvas.addEventListener('click', (ev) => {
        const hit = hitFromEv(ev);
        state.selectedCrease = hit ? hit.crease : null;
        state.highlightedCrease = state.selectedCrease;
        renderCreaseStatsAndCanvas(targetCanvas, $('cp-modal-stats'));
      });
    }
  };
  bindCpHover(cpCanvas, false);
  bindCpHover($('cp-modal-canvas'), true);
  if ($('cp-jump-step-btn')) {
    $('cp-jump-step-btn').addEventListener('click', (e) => {
      const sIdx = Number(e.currentTarget.dataset.stepIdx);
      if (Number.isInteger(sIdx) && sIdx >= 0) {
        state.playing = false;
        state.playPos = sIdx + 1;
        syncPlaybackControls();
        closeCpModal();
      }
    });
  }

  // My Works Gallery & Share Modal controls
  if ($('btn-open-works')) $('btn-open-works').addEventListener('click', openWorksModal);
  if ($('works-close-btn')) $('works-close-btn').addEventListener('click', closeWorksModal);
  if ($('works-modal')) $('works-modal').addEventListener('click', (e) => { if (e.target === $('works-modal')) closeWorksModal(); });
  if ($('btn-works-save')) {
    $('btn-works-save').addEventListener('click', () => {
      const cur = getCurrentPortableWork(), own = loadGalleryWorks().find(w => w.id === cur.id);
      const name = $('works-name')?.value.trim().slice(0, 80) || cur.title;
      // (what was saved under another name is another work, and both stay)
      const id = own && (own.aside || own.title === name) ? own.id : null, title = nameInGallery(name, id);
      const saved = saveWorkToGallery({ ...cur, id, title, thumb: captureWorkThumbnail() });
      if (!saved) { showToast(t('toastBoxFull'), 4200); return; }
      if (state.mode === 'free') {
        Object.assign(state, { activeWorkId: saved.id, freeTitle: title });
        saveFreeDraft();
        syncUI();
      }
      if ($('works-name')) $('works-name').value = title;
      renderWorksList();
      const isBare = ['customFrontTexUrl', 'customBackTexUrl'].some(k => cur[k] && !saved[k]);
      showToast(isBare ? t('toastPhotoLeftOut') : t('toastWorkSaved', title), isBare ? 4200 : 2000);
    });
  }
  if ($('btn-works-share')) {
    $('btn-works-share').addEventListener('click', async () => {
      const cur = getCurrentPortableWork(), hash = encodeWorkShareHash(cur, ({ paper, steps }) => compilePlanarTimeline(createInitialPaper(paper.width, paper.height, paper.rotationDeg || 0), steps));
      const url = `${window.location.href.split('#')[0]}${hash}`, hasPhoto = cur.customFrontTexUrl || cur.customBackTexUrl;
      const isSent = sendsLinks() && await sendOn({ title: cur.title, url }), isCopied = !isSent && await copyText(url);
      if (!isSent && !isCopied) {
        try {
          window.history.replaceState(null, '', hash);
        } catch { /* file:// or sandbox */ }
      }
      if (hasPhoto) showToast(t('toastLinkNoPhoto'), 5200);
      else if (!isSent) showToast(t(isCopied ? 'toastLinkCopied' : 'toastLinkFallback'), 3000);
    });
  }
  if ($('btn-works-export-json')) {
    $('btn-works-export-json').addEventListener('click', () => {
      const cur = getCurrentPortableWork();
      downloadWorkJson(buildPortableWorkPayload(cur), cur.title);
      showToast(t('toastFileSaved'), 2200);
    });
  }
  if ($('btn-works-import-json') && $('works-import-file')) {
    $('btn-works-import-json').addEventListener('click', () => $('works-import-file').click());
    $('works-import-file').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const raw = String(reader.result || '');
        const parsedJson = parseWorkJsonText(raw);
        if (parsedJson) {
          if (applyLoadedWorkData(parsedJson, { switchToFree: true, notify: t('toastJsonImported', parsedJson.title) })) closeWorksModal();
          return;
        }
        const parsedFold = parseFoldFileText(raw);
        if (parsedFold) {
          const creaseCount = parsedFold.steps?.[0]?.creases?.length || parsedFold.steps?.length || 0;
          if (applyLoadedWorkData(parsedFold, { switchToFree: true, notify: t('toastFoldImported', parsedFold.title, creaseCount) })) closeWorksModal();
          return;
        }
        showToast(t('toastFoldInvalid'), 2400);
      };
      reader.readAsText(file);
    });
  }

  // Library Category Filter & Quick Search
  document.querySelectorAll('[data-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.catalogFilter = btn.dataset.filter;
      renderCatalogList();
    });
  });
  if ($('library-search')) {
    $('library-search').addEventListener('input', (e) => {
      state.catalogSearch = e.target.value || '';
      renderCatalogList();
    });
  }

  // PWA Service Worker registration, Install Prompt & Online/Offline badge
  const syncOnlineBadge = () => {
    if ($('offline-badge')) {
      $('offline-badge').style.display = navigator.onLine === false ? 'inline-flex' : 'none';
    }
  };
  window.addEventListener('online', syncOnlineBadge);
  window.addEventListener('offline', syncOnlineBadge);
  syncOnlineBadge();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if ($('btn-pwa-install')) $('btn-pwa-install').style.display = 'flex';
  });
  window.addEventListener('appinstalled', () => {
    state.deferredInstallPrompt = null;
    if ($('btn-pwa-install')) $('btn-pwa-install').style.display = 'none';
  });
  if ($('btn-pwa-install')) {
    $('btn-pwa-install').addEventListener('click', async () => {
      closeViewMenu();
      const promptEv = state.deferredInstallPrompt;
      if (!promptEv) return;
      promptEv.prompt();
      try { await promptEv.userChoice; } catch { /* ignore */ }
      state.deferredInstallPrompt = null;
      $('btn-pwa-install').style.display = 'none';
    });
  }
  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }

  // ---- Bootstrap ----
  /** A link that somebody passed on is opened once: loaded again, the page shows what has been folded since. */
  function openSharedLink() {
    const shared = decodeWorkShareHash(window.location.hash);
    if (!shared && holdsWork(window.location.hash)) showToast(t('toastLinkBroken'), 6000);
    if (!shared || !applyLoadedWorkData(shared, { switchToFree: true, notify: t('toastSharedLoaded', shared.title) })) return false;
    try {
      window.history.replaceState(null, '', window.location.href.split('#')[0]);
    } catch { /* file:// or sandbox */ }
    return true;
  }
  window.addEventListener('hashchange', openSharedLink);
  loadFreeDraft();
  applyStaticI18n();
  renderPaperSwatches();
  syncCustomTexUI();
  if (holdsWork(window.location.hash)) noteOpened(); // (what comes now is not the folds of last time)
  if (!openSharedLink()) {
    const trouble = $('studio-toast')?.classList.contains('show') ? $('studio-toast').textContent : ''; // (with the link)
    // Paper left on the table still lies there; who comes to look sees a crane fold itself
    if (loadPlace() === 'free') {
      switchMode('free');
      Object.assign(state.camera, state.targetCamera);
      state.targetCamera = null;
    } else if (!goOnAlong()) selectLibraryModel('model-crane', true);
    if (trouble) showToast(trouble, 6000);
  }
  const rememberPlace = () => savePlace(state.mode);
  // (left at once, before anything could be shown: that says nothing about the folds)
  window.addEventListener('pagehide', () => { rememberPlace(); if (performance.now() < 3000) noteOpened(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) rememberPlace(); });
  // The step card grows with its text: the quick actions below it follow (mobile)
  if (typeof ResizeObserver !== 'undefined' && $('work-card')) {
    const card = $('work-card'), stage = card.closest('.canvas-stage');
    const place = () => stage.style.setProperty('--work-card-bottom', `${Math.round(card.getBoundingClientRect().bottom - stage.getBoundingClientRect().top)}px`);
    new ResizeObserver(place).observe(card);
    place();
    // A hint of two lines lifts what stands above it (mobile)
    const banner = $('free-guide-banner');
    const lift = () => stage.style.setProperty('--over-banner', `${Math.max(43, banner.offsetHeight + 15)}px`);
    new ResizeObserver(lift).observe(banner);
    lift();
    // And the choices under the paper may take two rows: a word on what happened stands above them, or beside them as a column
    const bar = $('free-context-bar');
    new ResizeObserver(() => {
      stage.style.setProperty('--bar-h', `${Math.max(31, bar.offsetHeight)}px`);
      stage.style.setProperty('--bar-w', `${bar.offsetWidth}px`);
    }).observe(bar);
  }

  requestAnimationFrame(() => setTimeout(noteOpened, 800)); // (what had to be drawn first is drawn by then)
  requestAnimationFrame(tick);
}
