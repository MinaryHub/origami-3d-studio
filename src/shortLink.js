// ============================================================================
// shortLink.js — A work written in few letters: what a link carries
//
// The text of a work is told bit by bit, and before each bit a foreteller says
// how sure it is what comes next. Only what it did not expect takes up room.
// It learns while it reads, and it starts out knowing what works look like: it
// has read KNOWN_TEXT. Whoever opens the link asks the same foreteller the same
// questions, so it has to count exactly alike everywhere: whole numbers only,
// no Math.exp and the like (their last digits differ from browser to browser).
// ============================================================================

/**
 * What every foreteller has read beforehand.
 * NEVER CHANGE THIS TEXT, nor anything that counts below: the links made so far could not be read any more.
 * (A better one gets a new name in the link, and the old one stays to read the old links.)
 */
const KNOWN_TEXT = [
  '"Mountain Fold","techniqueKo":"산 접기","Inside Reverse Fold","techniqueKo":"안쪽 뒤집어 접기","Squash Fold","techniqueKo":"눌러 접기","Page Turn",',
  '"techniqueKo":"날개 넘기기","Outside Reverse Fold","techniqueKo":"바깥쪽 뒤집어 접기","Sink Fold","techniqueKo":"함몰(Sink) 접기","Tuck Fold","techniqueKo":"끼워 넣기",',
  '"Rabbit-Ear Fold","techniqueKo":"토끼귀 접기","Box Wall","techniqueKo":"상자 벽 세우기","Pleat Fold","techniqueKo":"단 접기","Flap Turned",',
  '"techniqueKo":"날개 각도 바꾸기","Petal Fold","techniqueKo":"꽃잎 접기","Pleat","techniqueKo":"계단 접기","Swivel","techniqueKo":"돌려 접기","Push in",',
  '"techniqueKo":"속으로 누르기","Into pocket","techniqueKo":"틈에 끼우기","Tuck under","techniqueKo":"밑으로 넣기","Rabbit ear","techniqueKo":"토끼귀 접기","Wrap around",',
  '"techniqueKo":"겉으로 씌우기","Petal fold","techniqueKo":"꽃잎 접기","Open & squash","techniqueKo":"벌려 누르기","Tuck inside",',
  '"techniqueKo":"안으로 넣기",Fold · Onto the center","labelKo":"계곡 접기 · 한가운데에 맞춤",Fold · Where the creases cross",',
  '"labelKo":"계곡 접기 · 자국이 만나는 곳에 맞춤",Fold · A quarter along the edge","labelKo":"계곡 접기 · 변의 4분의 1에 맞춤",Fold · Onto the middle of the edge",',
  '"labelKo":"계곡 접기 · 변 가운데에 맞춤",Fold · From mark to mark","labelKo":"계곡 접기 · 두 자국을 잇는 선",Fold · Same width again",',
  '"labelKo":"계곡 접기 · 앞 칸과 같은 너비",Fold · Around the sheet behind","labelKo":"계곡 접기 · 뒤 종이 끝에 맞춤",Fold · A third over",',
  '"labelKo":"계곡 접기 · 3등분 자리에 맞춤",Fold · Onto the diagonal","labelKo":"계곡 접기 · 대각선에 맞춤",Fold · Onto the opposite edge · parallel",',
  '"labelKo":"계곡 접기 · 맞은편 변에 · 나란히",Fold · 22.5° to the edge","labelKo":"계곡 접기 · 가장자리와 22.5°",Fold · Straight Back",',
  '"labelKo":"계곡 접기 · 똑바로 접기",Fold · Parallel to the edge","labelKo":"계곡 접기 · 가장자리와 나란히",Fold · 45° to the edge",',
  '"labelKo":"계곡 접기 · 가장자리와 45°",Fold · All sheets","labelKo":"계곡 접기 · 모두 함께",Fold · Front sheet only",',
  '"labelKo":"계곡 접기 · 앞 장만",Fold · Same as the other side","labelKo":"계곡 접기 · 반대쪽과 똑같이",Fold · Onto the corner",',
  '"labelKo":"계곡 접기 · 모서리에 맞춤",Fold (Mirror)","labelKo":"계곡 접기 (대칭)",Fold (and behind)","labelKo":"계곡 접기 (뒤쪽도)"',
  '\n',
  '{"app":"origami-3d-studio","v":2,"title":"My 3D Origami나의 3D 종이접기","paper":{"presetId":"square","width":2,"height":2,"rotationDeg":0,"cmW":15,"cmH":15},"frontColor":"#cf4436","backColor":"#f7f1e3","paperPattern":"washi","paperMaterial":"origami","steps":[',
  '{"type":"cut","lines":[[[-1.1,0.46],[-0.68,0.58],[-1.13,0.8]]],"label":"Cut a Shape","labelEn":"Cut a Shape","labelKo":"모양대로 오리기","descEn":"Cut along the drawn line through every layer and take the scrap away. Unfold later to reveal the cut pattern.","descKo":"그은 선을 따라 모든 겹을 한 번에 오리고 잘린 조각을 떼어냅니다. 나중에 펼치면 오린 무늬가 드러납니다.","technique":"Cut","techniqueEn":"Cut","techniqueKo":"자르기"},',
  '{"type":"rotate","angleDeg":45,"label":"Rotate 45°","labelEn":"Rotate 45°","labelKo":"45° 회전","techniqueEn":"Rotate","techniqueKo":"회전"},',
  '{"type":"precrease","foldDir":"valley","creaseType":"valley","p1":[-1.41,1.41],"p2":[1.41,-1.41],"side":-1,"angleDeg":180,"layerScope":"all","label":"Pre-crease","labelEn":"Pre-crease","labelKo":"접었다 펴기","technique":"Pre-crease","techniqueEn":"Pre-crease","techniqueKo":"접었다 펴기"},',
  '{"type":"insideReverse","foldDir":"valley","p1":[-1.32,-0.65],"p2":[0.65,1.32],"side":1,"angleDeg":180,"layerScope":"top","offset":0.17,"targetLayer":0.5,"seedPoint":[-0.63,0.63],"heldUV":[0.01,0.75],"heldWith":[[0.17,0.83]],"label":"Tuck inside","labelEn":"Tuck inside","labelKo":"안으로 넣기","technique":"Tuck inside","techniqueEn":"Tuck inside","techniqueKo":"안으로 넣기","way":"inside"},',
  '{"type":"squash","foldDir":"valley","p1":[-0.5,0.31],"p2":[-0.5,-1.31],"side":1,"angleDeg":180,"layerScope":"top","offset":0.25,"targetLayer":1.5,"seedPoint":[-0.04,-0.5],"label":"Open & squash","labelEn":"Open & squash","labelKo":"벌려 누르기","technique":"Open & squash","techniqueEn":"Open & squash","techniqueKo":"벌려 누르기","heldUV":[0,0.25],"pull":true,"heldWith":[],"plies":2,"onHinge":true},',
  '{"type":"valley","foldDir":"valley","p1":[1.18,-0.84],"p2":[-1.18,-0.84],"side":1,"angleDeg":180,"layerScope":"top","offset":0.21,"targetLayer":-0.5,"seedPoint":[0.07,-1.13],"heldUV":[0.51,1],"heldWith":[[0.25,0.84]],"label":"Valley Fold · Front sheet only · Onto the crease","labelEn":"Valley Fold · Front sheet only · Onto the crease","labelKo":"계곡 접기 · 앞 장만 · 접은 자국에 맞춤","technique":"Valley Fold","techniqueEn":"Valley Fold","techniqueKo":"계곡 접기"},',
  '{"type":"valley","foldDir":"valley","p1":[-1.41,0.75],"p2":[0.81,0.75],"side":1,"angleDeg":180,"layerScope":"all","offset":0.21,"heldUV":[0.01,0.99],"pile":true,"label":"Valley Fold · Same as the other side","labelEn":"Valley Fold · Same as the other side","labelKo":"계곡 접기 · 반대쪽과 똑같이","technique":"Valley Fold","techniqueEn":"Valley Fold","techniqueKo":"계곡 접기"},',
  '{"type":"flip","axis":"y","label":"Flip Paper","labelEn":"Flip Paper","labelKo":"종이 뒤집기","techniqueEn":"Flip","techniqueKo":"뒤집기"},',
  '{"type":"unfoldLast","label":"Unfold (Valley Fold · Onto the edge)","labelEn":"Unfold (Valley Fold · Onto the edge)","labelKo":"펼치기 (계곡 접기 · 가장자리에 맞춤)","technique":"Unfold","techniqueEn":"Unfold","techniqueKo":"펼치기","descEn":"Smoothly unfolds the most recent fold while keeping its crease mark.","descKo":"가장 최근에 접은 겹을 접기 자국을 유지한 채 부드럽게 펼칩니다."},',
  '{"type":"valley","foldDir":"valley","p1":[0,0.58],"p2":[0,-1.79],"side":1,"angleDeg":180,"layerScope":"top","offset":0.21,"targetLayer":0.5,"seedPoint":[0.71,-0.6],"heldUV":[0.98,0.75],"heldWith":[[0.5,0.25]],"label":"Valley Fold · Onto the edge","labelEn":"Valley Fold · Onto the edge","labelKo":"계곡 접기 · 가장자리에 맞춤","technique":"Valley Fold","techniqueEn":"Valley Fold","techniqueKo":"계곡 접기"}',
  ']}\n',
].join('');

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The end of the text: a line break, which JSON never holds. */
const LAST_BYTE = 10;

/** As much text as a link is believed to hold (a broken one could go on forever). */
const LONGEST_TEXT = 600000;

/** How many of the letters before it each of the memories goes by. */
const LOOKS_BACK = [0, 1, 2, 3, 4, 6];
const MEMORY_BITS = 17;

/** 4096 / (1 + e^-x) at x = -8, -7.5 … 8 */
const S_CURVE = [1, 2, 4, 6, 10, 17, 27, 45, 74, 120, 194, 311, 488, 747, 1102, 1546, 2048, 2550, 2994, 3349, 3608, 3785, 3902, 3976, 4022, 4051, 4069, 4079, 4086, 4090, 4092, 4094, 4095];

/** How likely a 1 is (of 4096), for a leaning from -2047 (surely 0) to 2047 (surely 1). */
function chanceFor(leaning) {
  const x = Math.max(-2047, Math.min(2047, leaning)) + 2048, i = x >> 7, w = x & 127;
  return Math.max(1, Math.min(4095, (S_CURVE[i] * (128 - w) + S_CURVE[i + 1] * w + 64) >> 7));
}

/** Who says how likely the next bit is a 1, and learns what it was. */
function makeForeteller() {
  // The leaning for each chance: `chanceFor` the other way round
  const leaningFor = new Int16Array(4096);
  for (let leaning = -2047, chance = 0; chance < 4096; chance++) {
    while (leaning < 2047 && chanceFor(leaning) < chance) leaning++;
    leaningFor[chance] = leaning;
  }
  // A memory soon believes what it sees for the first time, and later changes its mind slowly
  const pace = Array.from({ length: 31 }, (_, times) => Math.floor(327680 / (5 * times + 8)));
  const memories = LOOKS_BACK.map(() => ({ chance: new Uint16Array(1 << MEMORY_BITS).fill(32768), times: new Uint8Array(1 << MEMORY_BITS), at: 0, place: 0 }));
  const voices = memories.length + 1, says = new Int32Array(voices);
  // How much is given to what each of them says: while nothing like this was read before, a little of it, a lot of it
  const trust = new Int32Array(voices * 3).fill(16000);
  // The same letters were read earlier: what came next there? How often that was right, by how long it has been so
  const read = [], lastSeen = new Map(), again = new Uint16Array(32).fill(49152);
  let bits = 1, count = 0, twin = 0, alike = 0, guess = -1, row = 0, chance = 2048;

  /** How likely the next bit is a 1: 1 to 4095 of 4096. */
  const foretell = () => {
    let sum = 0;
    row = (alike > 15 ? 2 : alike > 0 ? 1 : 0) * voices;
    memories.forEach((m, i) => {
      m.at = Math.imul(m.place + Math.imul(bits, 0x2F0B4C47), 0x9E3779B1) >>> (32 - MEMORY_BITS);
      says[i] = leaningFor[m.chance[m.at] >> 4];
    });
    guess = -1;
    says[voices - 1] = 0;
    if (alike > 0) {
      if (((read[twin] | 256) >> (8 - count)) === bits) {
        guess = (read[twin] >> (7 - count)) & 1;
        const sure = leaningFor[again[Math.min(alike, 31)] >> 4];
        says[voices - 1] = guess ? sure : -sure;
      } else alike = 0;
    }
    for (let i = 0; i < voices; i++) sum += Math.imul(trust[row + i], says[i]) >> 8;
    chance = chanceFor(sum >> 8);
    return chance;
  };

  /** What the foretold bit really was. */
  const learn = (bit) => {
    const miss = ((bit << 12) - chance) * 10;
    for (let i = 0; i < voices; i++) trust[row + i] += (says[i] * miss + 0x8000) >> 16;
    for (const m of memories) {
      const seen = m.times[m.at];
      m.chance[m.at] += Math.imul(((bit ? 65535 : 0) - m.chance[m.at]) >> 1, pace[seen]) >> 15;
      if (seen < 30) m.times[m.at]++;
    }
    if (guess >= 0) {
      const k = Math.min(alike, 31);
      again[k] += ((guess === bit ? 65535 : 0) - again[k]) >> 5;
    }
    bits = (bits << 1) | bit;
    if (++count === 8) endOfByte(bits & 255);
  };

  const endOfByte = (byte) => {
    read.push(byte);
    bits = 1;
    count = 0;
    const n = read.length;
    memories.forEach((m, i) => {
      let place = Math.imul(LOOKS_BACK[i], 0x3D4D51CB);
      for (let k = 1; k <= LOOKS_BACK[i]; k++) place = Math.imul(place ^ ((read[n - k] || 0) + 1), 0x0700100D + k);
      m.place = place;
    });
    if (alike > 0 && read[twin] === byte) {
      alike++;
      twin++;
    } else alike = 0;
    if (n < 6) return;
    let key = 7;
    for (let k = 1; k <= 6; k++) key = (Math.imul(key, 0x2F0B4C47) + read[n - k]) | 0;
    if (!alike && lastSeen.has(key)) {
      twin = lastSeen.get(key);
      while (alike < 40 && twin - 1 - alike >= 0 && read[twin - 1 - alike] === read[n - 1 - alike]) alike++;
    }
    lastSeen.set(key, n);
  };

  for (const byte of new TextEncoder().encode(KNOWN_TEXT)) {
    for (let i = 7; i >= 0; i--) {
      foretell();
      learn((byte >> i) & 1);
    }
  }
  return { foretell, learn };
}

/** Where the span from `low` to `high` is parted: the likelier the 1, the larger its share, the lower one. */
const partOf = (low, high, chance) => low + Math.floor((high - low) / 4096) * chance;

/** Two letters by which the text is known again: a link that was cut off or lost a letter on its way does not end in the right ones. */
function sealOf(text) {
  let sum = 0x811C9DC5;
  for (const byte of new TextEncoder().encode(text)) sum = Math.imul(sum ^ byte, 0x01000193);
  const n = ((sum ^ (sum >>> 15)) >>> 0) % 3844;
  return LETTERS[n % 62] + LETTERS[Math.floor(n / 62)]; // (never one of the last two: what looks like the end of a sentence would be left out of the link)
}

/** The text in few letters, all of them fit for a link. */
export function squeezeText(text) {
  const { foretell, learn } = makeForeteller(), out = [];
  let low = 0, high = 0xffffffff;
  for (const byte of [...new TextEncoder().encode(text), LAST_BYTE]) {
    for (let i = 7; i >= 0; i--) {
      const bit = (byte >> i) & 1, part = partOf(low, high, foretell());
      if (bit) high = part;
      else low = part + 1;
      learn(bit);
      while (((low ^ high) >>> 24) === 0) {
        out.push(high >>> 24);
        low = (low << 8) >>> 0;
        high = ((high << 8) | 255) >>> 0;
      }
    }
  }
  // As few bytes more as it takes to be within the last span, with nothing but zeros after them
  for (let unit = 0x1000000; ; unit /= 256) {
    const end = Math.ceil(low / unit) * unit;
    if (end > high) continue;
    for (let u = 0x1000000; u >= unit; u /= 256) out.push(Math.floor(end / u) % 256);
    break;
  }
  let letters = '';
  for (let i = 0; i < out.length; i += 3) {
    const three = (out[i] << 16) | ((out[i + 1] || 0) << 8) | (out[i + 2] || 0);
    letters += LETTERS[three >> 18] + LETTERS[(three >> 12) & 63] + LETTERS[(three >> 6) & 63] + LETTERS[three & 63];
  }
  return letters.replace(/A{1,4}$/, '') + sealOf(text); // (zeros)
}

/** The text squeezed into these letters, or null if they are not all there. */
export function unsqueezeText(sealed) {
  const { foretell, learn } = makeForeteller(), text = [], letters = sealed.slice(0, -2);
  let low = 0, high = 0xffffffff, at = 0, held = 0, holds = 0, here = 0;
  const nextByte = () => {
    while (holds < 8) {
      held = ((held << 6) | Math.max(0, LETTERS.indexOf(letters[at] || 'A'))) & 0xffff;
      holds += 6;
      at++;
    }
    holds -= 8;
    return (held >> holds) & 255;
  };
  for (let i = 0; i < 4; i++) here = here * 256 + nextByte();
  while (text.length < LONGEST_TEXT && at < letters.length + 12) {
    let byte = 0;
    for (let i = 0; i < 8; i++) {
      const part = partOf(low, high, foretell()), bit = here <= part ? 1 : 0;
      if (bit) high = part;
      else low = part + 1;
      learn(bit);
      byte = byte * 2 + bit;
      while (((low ^ high) >>> 24) === 0) {
        low = (low << 8) >>> 0;
        high = ((high << 8) | 255) >>> 0;
        here = ((here << 8) | nextByte()) >>> 0;
      }
    }
    if (byte === LAST_BYTE) {
      const read = new TextDecoder().decode(new Uint8Array(text));
      return sealed.endsWith(sealOf(read)) ? read : null;
    }
    text.push(byte);
  }
  return null;
}
