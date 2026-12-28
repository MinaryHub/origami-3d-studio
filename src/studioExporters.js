// ============================================================================
// studioExporters.js — Client-side PNG 3D Snapshot (with transparent option),
//                      Printable 2D Crease Pattern SVG, & JSON File Export
// ============================================================================

import { renderOrigami3D, renderCreasePattern2D, isBoundaryUVEdge, isOnCutUV } from './renderer3d.js';
import { buildFoldFileObject } from './origamiAnalysis.js';
import { creasePatternOf, countCreases } from './creasePattern.js';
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

export function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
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

export function downloadVideoBlob(blob, title, mimeType = '') {
  const isMp4 = String(mimeType || blob?.type || '').toLowerCase().includes('mp4');
  const ext = isMp4 ? 'mp4' : 'webm';
  const fname = `${slugifyFilename(title, 'origami')}-3d-60fps.${ext}`;
  triggerBlobDownload(blob, fname);
}

/** Text that goes on in the next line where one is full; what does not fit into the last ends in "…". Tells how many lines it took. */
function drawWrappedSheetText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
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
  lines.forEach((str, i) => {
    while (str.length > 3 && ctx.measureText(str).width > maxWidth) str = `${str.slice(0, -2)}…`;
    ctx.fillText(str, x, y + i * lineHeight);
  });
  return lines.length;
}

/** Is the paper only creased there, and opened again? */
export const isCreasedOnly = (step) => step?.type === 'precrease' || !!step?.isPrecrease;
/** How far into a step its picture on the sheet is taken: the first of its folds is half over (one that opens again gets there sooner). */
export const sheetMoment = (step) => (isCreasedOnly(step) ? 0.18 : 0.35) / foldsInTurn(step);

/**
 * Render a print-ready grid instruction sheet (CP + step-by-step mid-fold
 * thumbnails with Yoshizawa-Randlett guides & notes + final finished model).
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
    countLabel = (n) => `${n} steps · 1:1`,
    valleyLabel = 'Valley',
    mountainLabel = 'Mountain',
    flatLabel = 'Opened',
    cpCellLabel = 'Crease Pattern',
    finalCellLabel = 'Finished Model',
    doneLabel = 'DONE',
    footerLabel = 'Printable Guide Sheet',
    stepLabelPrefix = 'STEP',
    handIn = () => null, // step index => { ahead, isAgain, words }: the way the paper has still to go on its picture (and back), and what the hand does
  } = options;

  const viewOf = typeof camera === 'function' ? camera : () => camera;
  const steps = Array.isArray(model?.displaySteps) ? model.displaySteps : [];
  const totalCells = steps.length + 2; // Cell 0: CP, Cells 1..N: steps, Last: Finished
  const cols = totalCells <= 4 ? 2 : totalCells <= 9 ? 3 : 4;
  const rows = Math.ceil(totalCells / cols);

  const sheetW = 1240;
  const padX = 48;
  const headerH = 104;
  const footerH = 58;
  const gap = 22;
  const cellW = Math.floor((sheetW - padX * 2 - gap * (cols - 1)) / cols);
  const imgH = Math.round(cellW * 0.68);
  const cellH = imgH + 74;
  const sheetH = headerH + rows * cellH + Math.max(0, rows - 1) * gap + footerH;

  const sheet = document.createElement('canvas');
  sheet.width = sheetW;
  sheet.height = sheetH;
  const ctx = sheet.getContext('2d');

  // Clean printable white page
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sheetW, sheetH);

  // Header
  ctx.fillStyle = '#1c1917';
  ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(String(model?.displayName || 'Origami 3D Model'), padX, 34);
  ctx.fillStyle = '#78716c';
  ctx.font = '500 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`${model?.displaySub || ''} · ${countLabel(steps.length)}`.replace(/^\s*·\s*/, ''), padX, 72);

  ctx.strokeStyle = '#e7e5e4';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, headerH - 12);
  ctx.lineTo(sheetW - padX, headerH - 12);
  ctx.stroke();

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = cellW - 20;
  thumbCanvas.height = imgH - 12;
  const thumbCtx = thumbCanvas.getContext('2d');

  const cpSize = Math.min(thumbCanvas.width, thumbCanvas.height);
  const cpTemp = document.createElement('canvas');
  cpTemp.width = cpSize;
  cpTemp.height = cpSize;
  const cpTempCtx = cpTemp.getContext('2d');

  const finalFrame = evaluateAtPos(steps.length);
  const creases = creasePatternOf(finalFrame || {}), { valleys, mountains, flats } = countCreases(creases);

  for (let i = 0; i < totalCells; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = padX + col * (cellW + gap);
    const y = headerH + row * (cellH + gap);

    // Card frame
    ctx.fillStyle = '#faf8f4';
    ctx.strokeStyle = '#e7e2d9';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, cellW, cellH, 12);
    else ctx.rect(x, y, cellW, cellH);
    ctx.fill();
    ctx.stroke();

    const ix = x + 10;
    const iy = y + 10;

    if (i === 0) {
      // Cell 0: 2D Crease Pattern
      ctx.fillStyle = '#fffdf9';
      ctx.fillRect(ix, iy, thumbCanvas.width, thumbCanvas.height);
      renderCreasePattern2D(cpTempCtx, cpSize, creases, false, paperAspect, finalFrame?.faces, finalFrame?.cuts);
      ctx.drawImage(cpTemp, ix + (thumbCanvas.width - cpSize) * 0.5, iy + (thumbCanvas.height - cpSize) * 0.5);

      ctx.fillStyle = '#0d9488';
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText('CP 2D', x + 12, y + imgH + 8);
      ctx.fillStyle = '#1c1917';
      ctx.font = '700 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(cpCellLabel, x + 12, y + imgH + 26);
      ctx.fillStyle = '#57534e';
      ctx.font = '500 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText([`${valleyLabel} (${valleys})`, `${mountainLabel} (${mountains})`, ...(flats ? [`${flatLabel} (${flats})`] : [])].join(' · '), x + 12, y + imgH + 46);
    } else if (i === totalCells - 1) {
      // Last cell: Finished Model
      renderOrigami3D(thumbCtx, thumbCanvas.width, thumbCanvas.height, finalFrame, {
        camera: viewOf(finalFrame.faces, steps.length),
        frontColor,
        backColor,
        paperPattern,
        customFrontTex,
        customBackTex,
        isDark: false,
        showGuides: false,
        showShadow: true,
      });
      ctx.drawImage(thumbCanvas, ix, iy);
      ctx.fillStyle = '#cf4436';
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`★ ${doneLabel}`, x + 12, y + imgH + 8);
      ctx.fillStyle = '#1c1917';
      ctx.font = '700 13.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(finalCellLabel, x + 12, y + imgH + 26);
    } else {
      // Step cell (mid-fold snapshot with guides!)
      const sIdx = i - 1;
      const stepMeta = steps[sIdx], pos = sIdx + sheetMoment(stepMeta);
      const frame = evaluateAtPos(pos), hand = handIn(sIdx);
      renderOrigami3D(thumbCtx, thumbCanvas.width, thumbCanvas.height, frame, {
        camera: viewOf(frame.faces, pos),
        frontColor,
        backColor,
        paperPattern,
        customFrontTex,
        customBackTex,
        isDark: false,
        showGuides: true,
        showShadow: true,
        practiceOverlay: hand?.ahead && { ahead: hand.ahead, isAgain: hand.isAgain },
      });
      ctx.drawImage(thumbCanvas, ix, iy);

      ctx.fillStyle = '#cf4436';
      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`${stepLabelPrefix} ${sIdx + 1}`, x + 12, y + imgH + 8);
      ctx.fillStyle = '#1c1917';
      ctx.font = '700 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const label = String(stepMeta?.displayLabel || stepMeta?.displayTech || '').split(' · ').map(part => part.replace(/ /g, '\u00a0')).join(' · ');
      const labelLines = drawWrappedSheetText(ctx, label, x + 12, y + imgH + 24, cellW - 24, 15);
      const desc = stepMeta?.displayNote || stepMeta?.displayDesc || hand?.words || '';
      if (desc) {
        ctx.fillStyle = '#57534e';
        ctx.font = '400 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        drawWrappedSheetText(ctx, desc, x + 12, y + imgH + 27 + 15 * labelLines, cellW - 24, 14, labelLines > 1 ? 1 : 2);
      }
    }
  }

  // Footer legend
  const fy = sheetH - 30;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.setLineDash([8, 5]);
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 2.4;
  ctx.moveTo(padX, fy + 6);
  ctx.lineTo(padX + 34, fy + 6);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#2563eb';
  ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`${valleyLabel} (${valleys})`, padX + 42, fy - 1);

  ctx.beginPath();
  ctx.setLineDash([12, 5, 3, 5]);
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 2.4;
  ctx.moveTo(padX + 190, fy + 6);
  ctx.lineTo(padX + 224, fy + 6);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#dc2626';
  ctx.fillText(`${mountainLabel} (${mountains})`, padX + 232, fy - 1);

  if (flats) {
    ctx.beginPath();
    ctx.strokeStyle = '#a8a29e';
    ctx.lineWidth = 1.4;
    ctx.moveTo(padX + 380, fy + 6);
    ctx.lineTo(padX + 414, fy + 6);
    ctx.stroke();
    ctx.fillStyle = '#78716c';
    ctx.fillText(`${flatLabel} (${flats})`, padX + 422, fy - 1);
  }

  ctx.fillStyle = '#a8a29e';
  ctx.textAlign = 'right';
  ctx.font = '500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`Origami 3D Studio · ${footerLabel}`, sheetW - padX, fy);
  ctx.textAlign = 'left';

  return sheet;
}

export function downloadInstructionSheetPng(sheetCanvas, title) {
  if (!sheetCanvas) return;
  const dataUrl = sheetCanvas.toDataURL('image/png');
  const fname = `${slugifyFilename(title, 'origami')}-instruction-sheet.png`;
  downloadDataUrl(dataUrl, fname);
}

/**
 * Open a clean print preview for saving the instruction sheet as PDF / printing.
 * Falls back to a hidden iframe if popups are blocked.
 */
export function printInstructionSheetPdf(sheetCanvas, title) {
  if (!sheetCanvas) return;
  const dataUrl = sheetCanvas.toDataURL('image/png');
  const safeTitle = escapeXml(title || 'Origami Instruction Sheet');
  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${safeTitle}</title>
  <style>
    @page { size: A4; margin: 8mm; }
    html, body { margin: 0; padding: 0; background: #fff; }
    img { width: 100%; height: auto; display: block; }
  </style>
</head>
<body>
  <img src="${dataUrl}" alt="${safeTitle}" />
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
