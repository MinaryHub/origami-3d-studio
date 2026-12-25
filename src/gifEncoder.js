// ============================================================================
// gifEncoder.js — Pure-JS Spec-Compliant GIF89a Encoder
// Features: 7-bit RGB Median-Cut 256-color quantization, O(1) LUT pixel
// mapping, LZW variable-code compression (9..12-bit), NETSCAPE2.0 looping.
// ============================================================================

class ByteBuffer {
  constructor(initialSize = 65536) {
    this.buf = new Uint8Array(initialSize);
    this.len = 0;
  }
  ensure(extra) {
    if (this.len + extra <= this.buf.length) return;
    let nextSize = this.buf.length * 2;
    while (nextSize < this.len + extra) nextSize *= 2;
    const next = new Uint8Array(nextSize);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  writeByte(b) {
    this.ensure(1);
    this.buf[this.len++] = b & 0xff;
  }
  writeShortLE(v) {
    this.ensure(2);
    this.buf[this.len++] = v & 0xff;
    this.buf[this.len++] = (v >> 8) & 0xff;
  }
  writeString(str) {
    this.ensure(str.length);
    for (let i = 0; i < str.length; i++) {
      this.buf[this.len++] = str.charCodeAt(i) & 0xff;
    }
  }
  writeBytes(arr, offset = 0, count = arr.length) {
    this.ensure(count);
    this.buf.set(arr.subarray(offset, offset + count), this.len);
    this.len += count;
  }
  toUint8Array() {
    return this.buf.slice(0, this.len);
  }
}

/**
 * Median-Cut quantizer operating on a 7-bit RGB histogram (2,097,152 bins). Coarser bins melt the
 * pale back of the paper into a pale background. Palette colours are true averages of the pixels.
 * Returns { palette: Uint8Array(768), lut: Uint8Array(2097152) }; `work` keeps the big tables between frames.
 * Pixels marked in `skip` do not count, and the last palette entry stays free for "leave as it was".
 */
function quantizeFrameRGBA(rgba, width, height, work = {}, skip = null) {
  if (!work.hist) {
    work.hist = new Uint32Array(2097152);
    work.lut = new Uint8Array(2097152);
    work.used = [];
  }
  const { hist, lut, used } = work;
  for (let i = 0; i < used.length; i++) hist[used[i]] = 0;
  used.length = 0;
  const pixelCount = width * height;
  for (let o = 0, end = pixelCount * 4; o < end; o += 4) {
    if (skip && skip[o >> 2]) continue;
    const idx = ((rgba[o] >> 1) << 14) | ((rgba[o + 1] >> 1) << 7) | (rgba[o + 2] >> 1);
    if (hist[idx]++ === 0) used.push(idx);
  }

  const bins = used.map(idx => ({ idx, r: (idx >> 14) & 127, g: (idx >> 7) & 127, b: idx & 127, count: hist[idx] }));

  if (bins.length === 0) {
    return {
      palette: new Uint8Array(768),
      lut,
    };
  }

  const makeBox = (list) => {
    let rMin = 127, rMax = 0, gMin = 127, gMax = 0, bMin = 127, bMax = 0;
    let total = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.r < rMin) rMin = c.r;
      if (c.r > rMax) rMax = c.r;
      if (c.g < gMin) gMin = c.g;
      if (c.g > gMax) gMax = c.g;
      if (c.b < bMin) bMin = c.b;
      if (c.b > bMax) bMax = c.b;
      total += c.count;
    }
    const rRange = rMax - rMin;
    const gRange = gMax - gMin;
    const bRange = bMax - bMin;
    const maxRange = Math.max(rRange, gRange, bRange);
    return {
      list,
      total,
      rRange,
      gRange,
      bRange,
      score: maxRange * Math.log2(total + 1),
    };
  };

  const boxes = [makeBox(bins)];
  const maxColors = 255;

  while (boxes.length < maxColors) {
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.list.length > 1 && box.score > bestScore) {
        bestScore = box.score;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;

    const box = boxes[bestIdx];
    const list = box.list;
    if (box.gRange >= box.rRange && box.gRange >= box.bRange) {
      list.sort((a, b) => a.g - b.g);
    } else if (box.rRange >= box.bRange) {
      list.sort((a, b) => a.r - b.r);
    } else {
      list.sort((a, b) => a.b - b.b);
    }

    const half = box.total * 0.5;
    let acc = 0;
    let split = 1;
    for (let i = 0; i < list.length - 1; i++) {
      acc += list[i].count;
      if (acc >= half) {
        split = i + 1;
        break;
      }
    }

    const left = list.slice(0, split);
    const right = list.slice(split);
    boxes[bestIdx] = makeBox(left);
    boxes.push(makeBox(right));
  }

  for (let i = 0; i < boxes.length; i++) {
    for (const c of boxes[i].list) lut[c.idx] = i;
  }
  const sums = new Float64Array(boxes.length * 4);
  for (let o = 0, end = pixelCount * 4; o < end; o += 4) {
    if (skip && skip[o >> 2]) continue;
    const k = lut[((rgba[o] >> 1) << 14) | ((rgba[o + 1] >> 1) << 7) | (rgba[o + 2] >> 1)] * 4;
    sums[k] += rgba[o];
    sums[k + 1] += rgba[o + 1];
    sums[k + 2] += rgba[o + 2];
    sums[k + 3]++;
  }
  const palette = new Uint8Array(768);
  for (let i = 0; i < boxes.length; i++) {
    for (let c = 0; c < 3; c++) palette[i * 3 + c] = Math.round(sums[i * 4 + c] / sums[i * 4 + 3]);
  }

  return { palette, lut };
}

/**
 * LZW encoder for 8-bit indexed pixel stream (minCodeSize = 8).
 * Uses a fast open-addressed hash table (size 5003) for O(1) dictionary lookup.
 */
function writeLZW(out, indices, minCodeSize = 8) {
  out.writeByte(minCodeSize);

  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const HASH_SIZE = 5003;
  const hashKey = new Int32Array(HASH_SIZE);
  const hashVal = new Int16Array(HASH_SIZE);
  hashKey.fill(-1);

  let nextCode = eoiCode + 1;
  let codeSize = minCodeSize + 1;
  let maxCode = 1 << codeSize;

  let bitBuf = 0;
  let bitCount = 0;
  const subBlock = new Uint8Array(256);
  let subLen = 0;

  const flushSubBlock = () => {
    if (subLen > 0) {
      out.writeByte(subLen);
      out.writeBytes(subBlock, 0, subLen);
      subLen = 0;
    }
  };

  const emitCode = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      subBlock[subLen++] = bitBuf & 0xff;
      if (subLen === 255) flushSubBlock();
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  const resetTable = () => {
    hashKey.fill(-1);
    nextCode = eoiCode + 1;
    codeSize = minCodeSize + 1;
    maxCode = 1 << codeSize;
  };

  emitCode(clearCode);

  const n = indices.length;
  if (n > 0) {
    let prefix = indices[0];
    for (let i = 1; i < n; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      let h = ((k << 4) ^ prefix) % HASH_SIZE;
      if (h < 0) h += HASH_SIZE;
      const step = h === 0 ? 1 : HASH_SIZE - h;

      let found = -1;
      while (true) {
        const hk = hashKey[h];
        if (hk === key) {
          found = hashVal[h];
          break;
        }
        if (hk === -1) break;
        h -= step;
        if (h < 0) h += HASH_SIZE;
      }

      if (found !== -1) {
        prefix = found;
      } else {
        emitCode(prefix);
        if (nextCode < 4096) {
          hashKey[h] = key;
          hashVal[h] = nextCode;
          if (nextCode === maxCode && codeSize < 12) {
            codeSize++;
            maxCode = 1 << codeSize;
          }
          nextCode++;
        } else {
          emitCode(clearCode);
          resetTable();
        }
        prefix = k;
      }
    }
    emitCode(prefix);
  }

  emitCode(eoiCode);
  if (bitCount > 0) {
    subBlock[subLen++] = bitBuf & 0xff;
    bitCount = 0;
  }
  flushSubBlock();
  out.writeByte(0); // Block terminator
}

export class GifEncoder {
  constructor(width, height, repeat = 0) {
    this.width = width;
    this.height = height;
    this.repeat = repeat; // 0 = infinite loop
    this.out = new ByteBuffer(Math.max(65536, width * height * 2));
    this.started = false;
    this.frameCount = 0;
    this.indicesBuf = new Uint8Array(width * height);
    this.tables = {};
    this.skipBuf = new Uint8Array(width * height);
    this.source = null; // pixels of the frame before, as given
    this.shown = new Uint8Array(width * height * 3); // and as the GIF shows them
  }

  _writeHeader() {
    const o = this.out;
    o.writeString('GIF89a');
    // Logical Screen Descriptor
    o.writeShortLE(this.width);
    o.writeShortLE(this.height);
    o.writeByte(0x70); // No Global Color Table, 8-bit color resolution
    o.writeByte(0);    // Background color index
    o.writeByte(0);    // Pixel aspect ratio

    // NETSCAPE2.0 Application Extension for looping
    if (this.repeat >= 0) {
      o.writeByte(0x21); // Extension Introducer
      o.writeByte(0xff); // Application Extension Label
      o.writeByte(11);   // Block Size
      o.writeString('NETSCAPE2.0');
      o.writeByte(3);    // Sub-block size
      o.writeByte(1);    // Loop sub-block ID
      o.writeShortLE(this.repeat);
      o.writeByte(0);    // Block terminator
    }
    this.started = true;
  }

  /**
   * Add a frame from RGBA Uint8ClampedArray / Uint8Array.
   * @param {Uint8ClampedArray|Uint8Array} rgba
   * @param {number} delayMs Frame display delay in milliseconds
   */
  addFrame(rgba, delayMs = 60) {
    if (!this.started) this._writeHeader();
    const o = this.out;
    const { width, height, skipBuf: skip } = this;
    const pixelCount = width * height;

    // Only what changed since the frame before is stored; the rest is left as it was
    const now = new Uint32Array(rgba.slice(0, pixelCount * 4).buffer);
    const before = this.source, shown = this.shown;
    let x0 = width, x1 = -1, y0 = height, y1 = -1;
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        // What is on screen may stay if it is close enough. (Unchanged pixels get more leeway, but not
        // so much that a pale trace stays where the paper has been.)
        const o4 = i * 4, o3 = i * 3;
        const off = before ? Math.max(Math.abs(shown[o3] - rgba[o4]), Math.abs(shown[o3 + 1] - rgba[o4 + 1]), Math.abs(shown[o3 + 2] - rgba[o4 + 2])) : 255;
        skip[i] = off <= (before && before[i] === now[i] ? 2 : 1) ? 1 : 0;
        if (skip[i]) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
    if (x1 < 0) { x0 = x1 = y0 = y1 = 0; }
    this.source = now;

    const { palette, lut } = quantizeFrameRGBA(rgba, width, height, this.tables, skip);
    const LEAVE = 255;
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const indices = this.indicesBuf.subarray(0, w * h);
    for (let y = y0, k = 0; y <= y1; y++) {
      for (let i = y * width + x0, end = i + w; i < end; i++, k++) {
        const off = i * 4;
        if (skip[i]) { indices[k] = LEAVE; continue; }
        const c = lut[((rgba[off] >> 1) << 14) | ((rgba[off + 1] >> 1) << 7) | (rgba[off + 2] >> 1)];
        indices[k] = c;
        shown[i * 3] = palette[c * 3];
        shown[i * 3 + 1] = palette[c * 3 + 1];
        shown[i * 3 + 2] = palette[c * 3 + 2];
      }
    }

    // Graphic Control Extension
    const delayCs = Math.max(2, Math.round(delayMs / 10));
    o.writeByte(0x21);
    o.writeByte(0xf9);
    o.writeByte(4);    // Block size
    o.writeByte(0x05); // Disposal method 1 (do not dispose), transparent index in use
    o.writeShortLE(delayCs);
    o.writeByte(LEAVE); // Transparent color index
    o.writeByte(0);    // Block terminator

    // Image Descriptor
    o.writeByte(0x2c);
    o.writeShortLE(x0);
    o.writeShortLE(y0);
    o.writeShortLE(w);
    o.writeShortLE(h);
    o.writeByte(0x87); // Local Color Table present (size = 2^(7+1) = 256)

    // Local Color Table (256 * 3 bytes)
    o.writeBytes(palette, 0, 768);

    // LZW Image Data
    writeLZW(o, indices, 8);
    this.frameCount++;
  }

  finish() {
    if (!this.started) this._writeHeader();
    this.out.writeByte(0x3b); // GIF Trailer
    return this.out.toUint8Array();
  }
}

/**
 * Build self-contained JavaScript source for an inline Blob Web Worker that runs
 * GifEncoder off the main UI thread (works in single-file HTML builds and offline).
 */
export function buildGifWorkerSource() {
  return [
    ByteBuffer.toString(),
    quantizeFrameRGBA.toString(),
    writeLZW.toString(),
    GifEncoder.toString(),
    `
let encoder = null;
let encodedCount = 0;
let totalExpected = 0;
self.onmessage = function (ev) {
  const msg = ev.data;
  if (!msg || !msg.type) return;
  try {
    if (msg.type === 'init') {
      encoder = new GifEncoder(msg.width, msg.height, msg.repeat ?? 0);
      encodedCount = 0;
      totalExpected = msg.totalFrames || 0;
    } else if (msg.type === 'frame') {
      if (!encoder) return;
      const rgba = new Uint8ClampedArray(msg.buffer);
      encoder.addFrame(rgba, msg.delay || 60);
      encodedCount++;
      self.postMessage({ type: 'progress', encoded: encodedCount, total: totalExpected });
    } else if (msg.type === 'finish') {
      if (!encoder) throw new Error('Encoder not initialized');
      const bytes = encoder.finish();
      const buf = bytes.buffer;
      self.postMessage({ type: 'done', buffer: buf, byteLength: bytes.byteLength, frames: encoder.frameCount }, [buf]);
      encoder = null;
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err) });
  }
};
`,
  ].join('\n');
}

/**
 * Spawn an inline Blob Web Worker for off-thread GIF89a encoding.
 * Returns { worker, terminate } or null if Workers / Blob URLs are unavailable.
 */
export function createGifWorker() {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  let url = null;
  try {
    const src = buildGifWorkerSource();
    const blob = new Blob([src], { type: 'application/javascript' });
    url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    return {
      worker,
      terminate() {
        try { worker.terminate(); } catch { /* ignore */ }
        if (url) {
          try { URL.revokeObjectURL(url); } catch { /* ignore */ }
          url = null;
        }
      },
    };
  } catch {
    if (url) {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    }
    return null;
  }
}
