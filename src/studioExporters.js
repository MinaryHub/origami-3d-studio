// ============================================================================
// studioExporters.js — Client-side PNG 3D Snapshot (with transparent option),
//                      Printable 2D Crease Pattern SVG, & JSON File Export
// ============================================================================

import { renderOrigami3D, renderCreasePattern2D, isBoundaryUVEdge } from './renderer3d.js';
import { isOnCutUV } from './scissors.js';
import { buildFoldFileObject } from './origamiAnalysis.js';
import { creasePatternOf, countCreases } from './creasePattern.js';
import { add, scale, buildCamera, worldToCamera, projectPoint, focalPixels } from './math3d.js';
import { foldsInTurn } from './planarEngine.js';

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function slugifyFilename(name, fallback = 'origami-3d') {
  const clean = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || fallback;
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** What a `data:` address holds, as a file of this name. */
export function fileOfDataUrl(dataUrl, name) {
  const [head, letters] = dataUrl.split(','), held = atob(letters), bytes = new Uint8Array(held.length);
  for (let i = 0; i < held.length; i++) bytes[i] = held.charCodeAt(i);
  return new File([bytes], name, { type: /^data:([^;]+)/.exec(head)[1] });
}

/** Can this device hand files like this one on to another app? */
export function canSendFile(file) {
  try {
    return !!file && !!navigator.canShare && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** The bytes of a file in words. */
export const sizeInWords = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

/**
 * Render a high-resolution PNG snapshot of the current 3D origami frame.
 * Returns { dataUrl, blob, width, height }.
 */
export function renderSnapshotPng(frameData, options = {}) {
  const {
    width = 1200,
    height = 900,
    transparentBg = true,
    camera,
    frontColor = '#cf4436',
    backColor = '#f7f1e3',
    paperPattern = 'washi',
    customFrontTex = null,
    customBackTex = null,
    isDark = false,
    showGuides = false,
    showWireframe = false,
    showXRay = false,
    showShadow = true,
  } = options;

  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const ctx = off.getContext('2d');
  renderOrigami3D(ctx, width, height, frameData, {
    camera,
    frontColor,
    backColor,
    paperPattern,
    customFrontTex,
    customBackTex,
    isDark,
    showGuides,
    showWireframe,
    showXRay,
    showShadow: transparentBg ? false : showShadow,
    transparentBg,
  });

  const dataUrl = off.toDataURL('image/png');
  return { dataUrl, width, height };
}

/**
 * Build a clean, print-ready vector SVG of the 2D Crease Pattern (전개도)
 * using Yoshizawa-Randlett Valley (blue dashed) & Mountain (red dash-dot) lines.
 */
export function buildCreasePatternSvg(creases, options = {}) {
  const {
    title = 'Origami Crease Pattern',
    paperAspect = 1,
    faces = null,
    cuts = null,
    valleyLabel = 'Valley',
    mountainLabel = 'Mountain',
    flatLabel = 'Opened',
    ratioLabel = '1:1',
  } = options;

  const svgW = 800;
  const svgH = 880;
  const pad = 76;
  const boxSize = svgW - pad * 2;
  const aspect = Math.max(0.25, Math.min(4.0, Number.isFinite(paperAspect) && paperAspect > 0 ? paperAspect : 1));
  const drawW = aspect >= 1 ? boxSize : boxSize * aspect;
  const drawH = aspect >= 1 ? boxSize / aspect : boxSize;
  const ox = (svgW - drawW) * 0.5;
  const oy = 96 + (boxSize - drawH) * 0.5;

  const toX = (u) => (ox + u * drawW).toFixed(2);
  const toY = (v) => (oy + (1 - v) * drawH).toFixed(2);

  const safeCreases = Array.isArray(creases) ? creases : [];
  const { valleys, mountains, flats } = countCreases(safeCreases);

  const creaseSvgLines = safeCreases.map((c) => {
    const isM = c.type === 'mountain';
    const look = c.isFlat ? 'stroke="#a8a29e" stroke-width="1.2"'
      : `stroke="${isM ? '#dc2626' : '#2563eb'}" stroke-width="2.2" stroke-dasharray="${isM ? '14 6 3 6' : '10 7'}"`;
    return `    <line x1="${toX(c.u1)}" y1="${toY(c.v1)}" x2="${toX(c.u2)}" y2="${toY(c.v2)}" ${look} stroke-linecap="round" />`;
  }).join('\n');

  const hasCuts = Array.isArray(cuts) && cuts.length > 0 && Array.isArray(faces) && faces.some(f => f.uvs && f.uvs.length >= 3);
  let paperBoundarySvg = `  <rect x="${ox.toFixed(2)}" y="${oy.toFixed(2)}" width="${drawW.toFixed(2)}" height="${drawH.toFixed(2)}" fill="#fffdf9" stroke="#292524" stroke-width="2.6" />`;
  let clipDef = '';
  let cutLinesSvg = '';

  if (hasCuts) {
    const uvFaces = faces.filter(f => f.uvs && f.uvs.length >= 3);
    const polyPaths = uvFaces.map(f => {
      const pts = f.uvs.map(uv => `${toX(uv.u)},${toY(uv.v)}`).join(' ');
      return `    <polygon points="${pts}" />`;
    }).join('\n');
    // Collect deduplicated surviving boundary & scissor-cut edges (avoids false borders on UV T-junctions)
    const seenEdges = new Set();
    const q = (n) => Math.round(n * 1000);
    const borderLines = [];
    for (const f of uvFaces) {
      const uvs = f.uvs;
      for (let i = 0; i < uvs.length; i++) {
        const a = uvs[i], b = uvs[(i + 1) % uvs.length];
        if (!isBoundaryUVEdge(a, b) && !isOnCutUV(a, b, cuts)) continue;
        const ka = `${q(a.u)},${q(a.v)}`, kb = `${q(b.u)},${q(b.v)}`;
        if (ka === kb) continue;
        const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        borderLines.push(`    <line x1="${toX(a.u)}" y1="${toY(a.v)}" x2="${toX(b.u)}" y2="${toY(b.v)}" />`);
      }
    }
    clipDef = `  <defs>\n    <clipPath id="paperClip">\n${polyPaths}\n    </clipPath>\n  </defs>\n`;
    paperBoundarySvg = [
      `  <rect x="${ox.toFixed(2)}" y="${oy.toFixed(2)}" width="${drawW.toFixed(2)}" height="${drawH.toFixed(2)}" fill="none" stroke="#a8a29e" stroke-width="1.4" stroke-dasharray="6 6" />`,
      `  <g fill="#fffdf9" stroke="none">\n${polyPaths}\n  </g>`,
    ].join('\n');
    const allCutAndPerimeter = borderLines.length > 0
      ? borderLines
      : cuts.map(c => `    <line x1="${toX(c.u1)}" y1="${toY(c.v1)}" x2="${toX(c.u2)}" y2="${toY(c.v2)}" />`);
    cutLinesSvg = `  <g stroke="#292524" stroke-width="2.6" stroke-linecap="round">\n${allCutAndPerimeter.join('\n')}\n  </g>`;
  }

  const footerY = svgH - 36;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}">`,
    `  <rect width="${svgW}" height="${svgH}" fill="#ffffff" />`,
    clipDef,
    `  <text x="${pad}" y="52" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" font-size="24" font-weight="700" fill="#1c1917">${escapeXml(title)}</text>`,
    `  <text x="${svgW - pad}" y="52" text-anchor="end" font-family="ui-monospace, Menlo, monospace" font-size="14" font-weight="600" fill="#78716c">${escapeXml(ratioLabel)}</text>`,
    paperBoundarySvg,
    `  <g${hasCuts ? ' clip-path="url(#paperClip)"' : ''}>`,
    creaseSvgLines,
    `  </g>`,
    cutLinesSvg,
    `  <line x1="${pad}" y1="${footerY - 6}" x2="${pad + 34}" y2="${footerY - 6}" stroke="#2563eb" stroke-width="2.6" stroke-dasharray="8 5" stroke-linecap="round" />`,
    `  <text x="${pad + 44}" y="${footerY}" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" font-size="14" font-weight="600" fill="#2563eb">${escapeXml(valleyLabel)} (${valleys})</text>`,
    `  <line x1="${pad + 170}" y1="${footerY - 6}" x2="${pad + 204}" y2="${footerY - 6}" stroke="#dc2626" stroke-width="2.6" stroke-dasharray="12 5 3 5" stroke-linecap="round" />`,
    `  <text x="${pad + 214}" y="${footerY}" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" font-size="14" font-weight="600" fill="#dc2626">${escapeXml(mountainLabel)} (${mountains})</text>`,
    flats ? `  <line x1="${pad + 340}" y1="${footerY - 6}" x2="${pad + 374}" y2="${footerY - 6}" stroke="#a8a29e" stroke-width="1.6" stroke-linecap="round" />
  <text x="${pad + 384}" y="${footerY}" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" font-size="14" font-weight="600" fill="#78716c">${escapeXml(flatLabel)} (${flats})</text>` : '',
    `  <text x="${svgW - pad}" y="${footerY}" text-anchor="end" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" font-size="12" fill="#a8a29e">Origami 3D Studio</text>`,
    `</svg>`,
  ].join('\n');
}

export function downloadCreasePatternSvg(creases, options = {}) {
  const svg = buildCreasePatternSvg(creases, options);
  const fname = `${slugifyFilename(options.title, 'origami')}-crease-pattern.svg`;
  triggerBlobDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), fname);
}

export function downloadWorkJson(payload, title) {
  const json = JSON.stringify(payload, null, 2);
  const fname = `${slugifyFilename(title, 'origami')}.origami.json`;
  triggerBlobDownload(new Blob([json], { type: 'application/json;charset=utf-8' }), fname);
}

export function downloadFoldFile(frameData, options = {}) {
  const foldObj = buildFoldFileObject(frameData, options);
  const json = JSON.stringify(foldObj, null, 2);
  const fname = `${slugifyFilename(options.title, 'origami')}.fold`;
  triggerBlobDownload(new Blob([json], { type: 'application/json;charset=utf-8' }), fname);
}

/**
 * Probe the browser's MediaRecorder MIME support for crisp MP4/WebM export.
 */
export function pickBestVideoMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch { /* ignore */ }
  }
  return '';
}

/** Text broken into lines of this width; what does not fit into the last of them ends in "…". */
function linesOfText(ctx, text, maxWidth, maxLines) {
  const lines = [];
  let line = '';
  for (const word of String(text || '').trim().split(/[^\S\u00a0]+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word;
    if (line && lines.length < maxLines - 1 && ctx.measureText(test).width > maxWidth) {
      lines.push(line.replace(/ ·$/, ''));
      line = word === '·' ? '' : word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.map((str) => {
    while (str.length > 3 && ctx.measureText(str).width > maxWidth) str = `${str.slice(0, -2)}…`;
    return str;
  });
}

/** Is the paper only creased there, and opened again? */
export const isCreasedOnly = (step) => step?.type === 'precrease' || !!step?.isPrecrease;
/** How far into a step its picture on the sheet is taken: the first of its folds is half over (one that opens again gets there sooner). */
export const sheetMoment = (step) => (isCreasedOnly(step) ? 0.18 : 0.35) / foldsInTurn(step);

/** The same view, with all these points in the middle of a picture of this size and as large as they fit in, but from no nearer than `nearest`. */
export function closeUp({ yaw, pitch, spin = 0, target, distance }, points, w, h, nearest = 0) {
  for (let k = 0; k < 8; k++) {
    const cam = buildCamera(yaw, pitch, distance, target, 0, spin), seen = points.map(p => projectPoint(worldToCamera(p, cam), w, h)), per = distance / focalPixels(w, h);
    const [x, y] = ['x', 'y'].map(c => seen.reduce(([lo, hi], q) => [Math.min(lo, q[c]), Math.max(hi, q[c])], [Infinity, -Infinity]));
    target = add(target, add(scale(cam.right, ((x[0] + x[1]) / 2 - w / 2) * per), scale(cam.up, (h / 2 - (y[0] + y[1]) / 2) * per)));
    distance = Math.max(nearest, distance * Math.max((x[1] - x[0]) / (w - 44), (y[1] - y[0]) / (h - 30)));
  }
  return { yaw, pitch, spin, target, distance };
}

const SHEET_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
/** What stands under a picture of the sheet: what is done, how the hand does it, and what one has noted about it oneself. */
const SHEET_TEXTS = {
  title: { font: `700 15px ${SHEET_FONT}`, ink: '#1c1917', step: 19, most: 2 },
  says: { font: `400 13.5px ${SHEET_FONT}`, ink: '#44403c', step: 18, most: 3 },
  note: { font: `600 13px ${SHEET_FONT}`, ink: '#713f12', step: 17, most: 4 },
};

/**
 * The sheet to print: a picture of every step on its way, with its lines and the way of the hand, what is done there and one's
 * own note, then the finished work and the map of all creases. The canvas tells in `rows` where a page may end (from and to).
 */
export function renderInstructionSheetCanvas(model, evaluateAtPos, options = {}) {
  const {
    camera = { yaw: 0.35, pitch: 0.42, distance: 4.5, target: { x: 0, y: 0, z: 0 } }, // or (faces, pos) => camera
    frontColor = '#cf4436',
    backColor = '#f7f1e3',
    paperPattern = 'washi',
    customFrontTex = null,
    customBackTex = null,
    paperAspect = 1,
    subLabel = '',
    valleyLabel = 'Valley',
    mountainLabel = 'Mountain',
    flatLabel = 'Opened',
    valleyLegend = 'Fold to the front',
    mountainLegend = 'Fold to the back',
    cpCellLabel = 'All Creases',
    finalCellLabel = 'Finished',
    footerLabel = 'How to fold it',
    handIn = () => null, // step index => { ahead, isAgain, words, isBetter }: the way the paper has still to go on its picture (and back), and what the hand does (better said than in the step's own words)
  } = options;

  const viewOf = typeof camera === 'function' ? camera : () => camera;
  const steps = Array.isArray(model?.displaySteps) ? model.displaySteps : [];
  const finalFrame = evaluateAtPos(steps.length);
  const creases = creasePatternOf(finalFrame || {}), { valleys, mountains, flats } = countCreases(creases);
  const cells = steps.map((step, i) => {
    const hand = handIn(i);
    return {
      no: i + 1, pos: i + sheetMoment(step), hand,
      title: String(step?.displayLabel || step?.displayTech || '').split(' · ').map(part => part.replace(/ /g, '\u00a0')).join(' · '),
      says: (hand?.isBetter && hand.words) || step?.displayDesc || hand?.words || '',
      note: String(step?.displayNote || '').trim(),
    };
  });
  cells.push({ pos: steps.length, title: `★ ${finalCellLabel}` });
  cells.push({ isMap: true, title: cpCellLabel, says: [[valleyLabel, valleys], [mountainLabel, mountains], [flatLabel, flats]].filter(([, n]) => n).map(([name, n]) => `${name} ${n}`).join(' · ') });

  const cols = cells.length <= 4 ? 2 : cells.length <= 12 ? 3 : 4;
  const sheetW = 1240, padX = 48, headerH = 106, footerH = 58, gap = 22;
  const cellW = Math.floor((sheetW - padX * 2 - gap * (cols - 1)) / cols), imgW = cellW - 20, imgH = Math.round(cellW * 0.62);
  const sheet = document.createElement('canvas'), ctx = sheet.getContext('2d');

  // First the texts: a row is as high as the longest of them wants it
  for (const cell of cells) {
    let high = 0;
    cell.lines = Object.entries(SHEET_TEXTS).flatMap(([kind, { font, step, most }]) => {
      if (!cell[kind]) return [];
      ctx.font = font;
      if (kind === 'note') high += 12;
      const lines = linesOfText(ctx, cell[kind], imgW - (kind === 'note' ? 20 : 4), most).map((text, i) => ({ kind, text, y: high + i * step }));
      high += lines.length * step + (kind === 'note' ? 7 : 3);
      return lines;
    });
    cell.textH = high;
  }
  const rows = [];
  for (let from = 0, y = headerH; from < cells.length; from += cols) {
    const high = 10 + imgH + 11 + Math.max(...cells.slice(from, from + cols).map(cell => cell.textH)) + 9;
    rows.push({ y, high });
    y += high + gap;
  }
  const last = rows[rows.length - 1], sheetH = last.y + last.high + footerH;

  // As sharp as print wants it, and no larger than a phone can hold
  const fine = Math.min(2, Math.sqrt(15e6 / (sheetW * sheetH)));
  sheet.width = Math.round(sheetW * fine);
  sheet.height = Math.round(sheetH * fine);
  ctx.setTransform(fine, 0, 0, fine, 0, 0);
  sheet.rows = rows.map(({ y, high }, i) => ({ from: i ? Math.round((y - gap / 2) * fine) : 0, to: rows[i + 1] ? Math.round((y + high + gap / 2) * fine) : sheet.height }));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sheetW, sheetH);
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1c1917';
  ctx.font = `700 30px ${SHEET_FONT}`;
  ctx.fillText(String(model?.displayName || 'Origami 3D Model'), padX, 32);
  ctx.fillStyle = '#57534e';
  ctx.font = `500 16px ${SHEET_FONT}`;
  ctx.fillText(subLabel, padX, 70);

  const thumb = document.createElement('canvas');
  thumb.width = Math.round(imgW * fine);
  thumb.height = Math.round(imgH * fine);
  const thumbCtx = thumb.getContext('2d');
  const box = (x, y, w, h, r) => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  };

  // What becomes smaller while it is folded is drawn a little larger
  const start = evaluateAtPos(0).faces, nearest = closeUp(viewOf(start, 0), start.flatMap(f => f.pts), imgW, imgH).distance * 0.6;
  cells.forEach((cell, i) => {
    const { y, high } = rows[Math.floor(i / cols)], x = padX + (i % cols) * (cellW + gap), ix = x + 10, iy = y + 10;
    ctx.fillStyle = '#fbf9f5';
    ctx.strokeStyle = '#ddd6ca';
    ctx.lineWidth = 1.2;
    box(x, y, cellW, high, 12);
    ctx.fill();
    ctx.stroke();

    if (cell.isMap) {
      const size = Math.min(imgW, imgH), map = document.createElement('canvas');
      map.width = map.height = Math.round(size * fine);
      const mapCtx = map.getContext('2d');
      mapCtx.setTransform(fine, 0, 0, fine, 0, 0);
      renderCreasePattern2D(mapCtx, size, creases, false, paperAspect, finalFrame?.faces, finalFrame?.cuts);
      ctx.drawImage(map, ix + (imgW - size) * 0.5, iy + (imgH - size) * 0.5, size, size);
    } else {
      const frame = cell.no ? evaluateAtPos(cell.pos) : finalFrame, { hand } = cell;
      thumbCtx.setTransform(fine, 0, 0, fine, 0, 0);
      renderOrigami3D(thumbCtx, imgW, imgH, frame, {
        camera: closeUp(viewOf(frame.faces, cell.pos), [...frame.faces.flatMap(f => f.pts), ...(hand?.ahead || [])], imgW, imgH, nearest),
        frontColor,
        backColor,
        paperPattern,
        customFrontTex,
        customBackTex,
        isDark: false,
        transparentBg: true,
        inked: true,
        showGuides: !!cell.no,
        showShadow: true,
        practiceOverlay: hand?.ahead && { ahead: hand.ahead, isAgain: hand.isAgain },
      });
      ctx.drawImage(thumb, ix, iy, imgW, imgH);
    }
    if (cell.no) {
      ctx.beginPath();
      ctx.arc(ix + 16, iy + 16, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#cf4436';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${cell.no > 99 ? 12 : 15}px ${SHEET_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(cell.no), ix + 16, iy + 16.5);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    }
    const top = iy + imgH + 11, noted = cell.lines.filter(({ kind }) => kind === 'note');
    if (noted.length) {
      ctx.fillStyle = '#fdf0c8';
      box(ix, top + noted[0].y - 7, imgW, noted.length * SHEET_TEXTS.note.step + 11, 6);
      ctx.fill();
    }
    for (const { kind, text, y: down } of cell.lines) {
      ctx.fillStyle = SHEET_TEXTS[kind].ink;
      ctx.font = SHEET_TEXTS[kind].font;
      ctx.fillText(text, ix + (kind === 'note' ? 10 : 2), top + down);
    }
  });

  // What the lines mean
  const fy = sheetH - 32;
  let lx = padX;
  ctx.lineCap = 'round';
  for (const [dashes, ink, wide, text] of [[[8, 5], '#2563eb', 2.4, valleyLegend], [[12, 5, 3, 5], '#dc2626', 2.4, mountainLegend], ...(flats ? [[[], '#a8a29e', 1.4, flatLabel]] : [])]) {
    ctx.beginPath();
    ctx.setLineDash(dashes);
    ctx.strokeStyle = ink;
    ctx.lineWidth = wide;
    ctx.moveTo(lx, fy + 7);
    ctx.lineTo(lx + 36, fy + 7);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#44403c';
    ctx.font = `600 13.5px ${SHEET_FONT}`;
    ctx.fillText(text, lx + 46, fy);
    lx += 46 + ctx.measureText(text).width + 34;
  }
  ctx.fillStyle = '#a8a29e';
  ctx.textAlign = 'right';
  ctx.font = `500 12px ${SHEET_FONT}`;
  ctx.fillText(`Origami 3D Studio · ${footerLabel}`, sheetW - padX, fy + 1);
  ctx.textAlign = 'left';

  return sheet;
}

/** The sheet as pages of paper: each takes as many whole rows of pictures as go on it. */
export function pagesOfSheet({ rows = [], width, height }, tall = 281 / 194) {
  const pages = [];
  for (const { from, to } of rows.length ? rows : [{ from: 0, to: height }]) {
    const page = pages[pages.length - 1];
    if (page && to - page.from <= width * tall * 0.985) page.to = to;
    else pages.push({ from, to });
  }
  return pages;
}

/**
 * Open a clean print preview for saving the instruction sheet as PDF / printing.
 * Falls back to a hidden iframe if popups are blocked.
 */
export function printInstructionSheetPdf(sheetCanvas, title) {
  if (!sheetCanvas) return;
  const safeTitle = escapeXml(title || 'Origami Instruction Sheet'), page = document.createElement('canvas');
  const pictures = pagesOfSheet(sheetCanvas).map(({ from, to }) => {
    Object.assign(page, { width: sheetCanvas.width, height: to - from });
    page.getContext('2d').drawImage(sheetCanvas, 0, -from);
    return `<img src="${page.toDataURL('image/png')}" alt="${safeTitle}" />`;
  });
  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${safeTitle}</title>
  <style>
    @page { size: A4; margin: 8mm; }
    html, body { margin: 0; padding: 0; background: #fff; }
    img { width: 100%; height: auto; display: block; }
    img + img { break-before: page; page-break-before: always; }
  </style>
</head>
<body>
  ${pictures.join('\n  ')}
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 180); };<\/script>
</body>
</html>`;

  const win = window.open('', '_blank');
  if (win && win.document) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return;
  }

  // Fallback hidden iframe when popup blocker rejects window.open
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
  }
  setTimeout(() => {
    try { document.body.removeChild(iframe); } catch { /* ignore */ }
  }, 60000);
}
