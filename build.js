// ============================================================================
// build.js — Bundles modular ES source files into a single self-contained HTML
//            studio file (zero external CDN dependencies except allowlisted
//            Antigravity Tailwind script for artifact styling).
// ============================================================================

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { squeezeJs, squeezeCss } from './tools/squeeze.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const moduleOrder = [
  'src/math3d.js',
  'src/handFold.js',
  'src/paperPhysics.js',
  'src/bag.js',
  'src/pockets.js',
  'src/creasePattern.js',
  'src/pleats.js',
  'src/scissors.js',
  'src/gifEncoder.js',
  'src/planarEngine.js',
  'src/refold.js',
  'src/foldPictures.js',
  'src/origamiAnalysis.js',
  'src/advancedTechniques.js',
  'src/kinematicModels.js',
  'src/renderer3d.js',
  'src/i18n.js',
  'src/paperAudio.js',
  'src/shortLink.js',
  'src/studioStorage.js',
  'src/studioExporters.js',
  'src/practiceMode.js',
  'src/app.js',
];

function stripImportsExports(code) {
  // Remove single-line and multi-line ES import statements
  let out = code.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
  // Replace `export ` keywords while preserving declarations
  out = out.replace(/^export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, '');
  return out.trim();
}

const wholeJs = [
  '(function () {',
  '  "use strict";',
  ...moduleOrder.map(rel => {
    const raw = fs.readFileSync(path.join(root, rel), 'utf8');
    return `\n  // ---- ${rel} ----\n` + stripImportsExports(raw);
  }),
  '\n  if (document.readyState === "loading") {',
  '    document.addEventListener("DOMContentLoaded", initOrigamiStudio);',
  '  } else {',
  '    initOrigamiStudio();',
  '  }',
  '})();',
].join('\n');

let bundledJs = wholeJs;
try {
  bundledJs = squeezeJs(wholeJs);
  new Function(bundledJs);
} catch (err) {
  console.warn(`[WARN] Script shipped with its comments: ${err.message}`);
  bundledJs = wholeJs;
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const appVersion = `v${pkg.version}`;

const css = squeezeCss(fs.readFileSync(path.join(root, 'styles.css'), 'utf8'));
const htmlTemplate = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace(/(<[^>]*data-app-version\b[^>]*>)[^<]*(<\/)/g, `$1${appVersion}$2`)
  .replace(/(<[^>]*data-app-version-full\b[^>]*>)[^<]*(<\/)/g, `$1Origami 3D · ${appVersion}$2`);

const assetsDir = path.join(root, 'assets');
const faviconSvgPath = path.join(assetsDir, 'favicon.svg');
const inlineFaviconDataUri = fs.existsSync(faviconSvgPath)
  ? `data:image/svg+xml,${encodeURIComponent(fs.readFileSync(faviconSvgPath, 'utf8').replace(/\s+/g, ' ').trim())}`
  : '';

const selfContainedHtml = htmlTemplate
  .replace(
    'href="/favicon.svg"',
    inlineFaviconDataUri ? `href="${inlineFaviconDataUri}"` : 'href="/favicon.svg"'
  )
  .replace(/^\s*<link rel="(?:apple-touch-icon|manifest|shortcut icon)"[^>]*>\n?/gm, '')
  .replace(/^\s*<link rel="icon" type="image\/png"[^>]*>\n?/gm, '')
  .replace(
    '<link rel="stylesheet" href="./styles.css" />',
    () => `<script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>\n  <style>\n${css}\n  </style>`
  )
  .replace(
    /<script type="module">[\s\S]*?<\/script>/,
    () => `<script>\n${bundledJs}\n  </script>`
  );

// Clean standalone production build for Vercel (zero external script requests!)
const vercelHtml = htmlTemplate
  .replace(
    '<link rel="stylesheet" href="./styles.css" />',
    () => `<style>\n${css}\n  </style>`
  )
  .replace(
    /<script type="module">[\s\S]*?<\/script>/,
    () => `<script>\n${bundledJs}\n  </script>`
  );

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.mkdirSync(path.join(root, 'public'), { recursive: true });
if (fs.existsSync(assetsDir)) {
  for (const file of fs.readdirSync(assetsDir)) {
    if (file === 'sw.js') continue;
    fs.copyFileSync(path.join(assetsDir, file), path.join(root, 'public', file));
  }
}
const swTemplatePath = path.join(assetsDir, 'sw.js');
if (fs.existsSync(swTemplatePath)) {
  const swContent = fs.readFileSync(swTemplatePath, 'utf8').replaceAll('{{APP_VERSION}}', appVersion);
  fs.writeFileSync(path.join(root, 'public', 'sw.js'), swContent, 'utf8');
}
const outPath = path.join(root, 'dist/origami_3d_studio.html');
const vercelOutPath = path.join(root, 'public/index.html');
fs.writeFileSync(outPath, selfContainedHtml, 'utf8');
fs.writeFileSync(vercelOutPath, vercelHtml, 'utf8');

// Syntax-check the bundled JS with Node's Function constructor!
try {
  new Function(bundledJs);
  console.log(`[OK] Bundled JS syntax verified (${(bundledJs.length / 1024).toFixed(1)} KB)`);
  console.log(`[OK] Artifact HTML written to ${outPath} (${(selfContainedHtml.length / 1024).toFixed(1)} KB)`);
  console.log(`[OK] Vercel production build written to ${vercelOutPath} (${(vercelHtml.length / 1024).toFixed(1)} KB)`);
} catch (err) {
  console.error('[FAIL] Bundled JS syntax error:', err);
  process.exit(1);
}
