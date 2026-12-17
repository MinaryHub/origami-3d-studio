// ============================================================================
// studioExporters.js — Client-side PNG 3D Snapshot (with transparent option),
//                      Printable 2D Crease Pattern SVG, & JSON File Export
// ============================================================================

import { renderOrigami3D } from './renderer3d.js';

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
  let valleyCount = 0;
  let mountainCount = 0;

  const creaseSvgLines = safeCreases.map((c) => {
    const isM = c.type === 'mountain';
    if (isM) mountainCount++;
    else valleyCount++;
    const color = isM ? '#dc2626' : '#2563eb';
    const dash = isM ? '14 6 3 6' : '10 7';
    return `    <line x1="${toX(c.u1)}" y1="${toY(c.v1)}" x2="${toX(c.u2)}" y2="${toY(c.v2)}" stroke="${color}" stroke-width="2.2" stroke-dasharray="${dash}" stroke-linecap="round" />`;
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
    // Find surviving outer perimeter edges (edges appearing once across UV polygons)
    const edgeMap = new Map();
    const q = (n) => Math.round(n * 1000);
    for (const f of uvFaces) {
      const uvs = f.uvs;
      for (let i = 0; i < uvs.length; i++) {
        const a = uvs[i], b = uvs[(i + 1) % uvs.length];
        const ka = `${q(a.u)},${q(a.v)}`, kb = `${q(b.u)},${q(b.v)}`;
        if (ka === kb) continue;
        const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        const prev = edgeMap.get(key);
        if (prev) prev.count++;
        else edgeMap.set(key, { a, b, count: 1 });
      }
    }
    const borderLines = [];
    for (const e of edgeMap.values()) {
      if (e.count === 1) {
        borderLines.push(`    <line x1="${toX(e.a.u)}" y1="${toY(e.a.v)}" x2="${toX(e.b.u)}" y2="${toY(e.b.v)}" />`);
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
    `  <text x="${pad + 44}" y="${footerY}" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" font-size="14" font-weight="600" fill="#2563eb">${escapeXml(valleyLabel)} (${valleyCount})</text>`,
    `  <line x1="${pad + 210}" y1="${footerY - 6}" x2="${pad + 244}" y2="${footerY - 6}" stroke="#dc2626" stroke-width="2.6" stroke-dasharray="12 5 3 5" stroke-linecap="round" />`,
    `  <text x="${pad + 254}" y="${footerY}" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif" font-size="14" font-weight="600" fill="#dc2626">${escapeXml(mountainLabel)} (${mountainCount})</text>`,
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
