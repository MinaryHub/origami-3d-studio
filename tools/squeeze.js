// ============================================================================
// squeeze.js — Takes comments and indentation out of the shipped script and
//              styles (a fifth less to load). Nothing else is touched: strings,
//              templates and regular expressions stay as they were written.
// ============================================================================

const WORD = /[\w$\u0080-\uffff]/;
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'yield', 'await']);

/** Throws where it cannot tell what it is looking at; the caller then ships the script as it is. */
export function squeezeJs(code) {
  const templates = [], lines = []; // (templates: how many braces are open in each `${ }` we are in)
  let line = '', i = 0, last = '';
  const fail = (what) => { throw new Error(`squeeze: ${what} in "${code.slice(Math.max(0, i - 40), i + 40)}"`); };
  const emit = (text) => { line += text; };
  const breakLine = () => {
    if (line) lines.push(line.trimEnd());
    line = '';
  };
  /** Copies text up to the end of the template or its next `${`; `i` is on its first character. */
  const template = () => {
    const from = i;
    for (; i < code.length; i++) {
      if (code[i] === '\\') i++;
      else if (code[i] === '`') { emit(code.slice(from, ++i)); last = ')'; return; }
      else if (code[i] === '$' && code[i + 1] === '{') { i += 2; emit(code.slice(from, i)); templates.push(0); last = '{'; return; }
    }
    fail('a template without an end');
  };
  while (i < code.length) {
    const c = code[i], next = code[i + 1];
    if (c === '\n') { breakLine(); i++; }
    else if (c === ' ' || c === '\t' || c === '\r') { if (line) line += c; i++; }
    else if (c === '/' && next === '/') { while (i < code.length && code[i] !== '\n') i++; }
    else if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end < 0) fail('a comment without an end');
      if (code.slice(i, end).includes('\n')) breakLine();
      else if (line) line += ' ';
      i = end + 2;
    } else if (c === '"' || c === "'") {
      const from = i++;
      while (code[i] !== c) {
        if (i >= code.length || code[i] === '\n') fail('a string without an end');
        i += code[i] === '\\' ? 2 : 1;
      }
      emit(code.slice(from, ++i));
      last = ')';
    } else if (c === '`') { emit(c); i++; template(); }
    else if (c === '/') {
      const divides = last === ')' || last === ']' || (WORD.test(last[0] || '') && !BEFORE_REGEX.has(last)) || /(\+\+|--)\s*$/.test(line.slice(-4));
      if (last === '}') fail('a slash after a brace');
      if (divides) { emit(c); last = c; i++; continue; }
      const from = i++;
      for (let inClass = false; code[i] !== '/' || inClass; i++) {
        if (i >= code.length || code[i] === '\n') fail('a regular expression without an end');
        if (code[i] === '\\') i++;
        else if (code[i] === '[') inClass = true;
        else if (code[i] === ']') inClass = false;
      }
      i++;
      while (WORD.test(code[i] || '')) i++;
      emit(code.slice(from, i));
      last = ')';
    } else if (WORD.test(c)) {
      const from = i;
      while (i < code.length && WORD.test(code[i])) i++;
      last = code.slice(from, i);
      emit(last);
    } else {
      emit(c);
      i++;
      last = c;
      if (c === '{' && templates.length) templates[templates.length - 1]++;
      else if (c === '}' && templates.length) {
        if (templates[templates.length - 1] === 0) { templates.pop(); template(); } else templates[templates.length - 1]--;
      }
    }
  }
  if (templates.length) fail('a template without an end');
  breakLine();
  return lines.join('\n');
}

/** Styles: no comments, no indentation, no empty lines. */
export function squeezeCss(css) {
  return css.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\*[\s\S]*?\*\//g, m => (m.startsWith('/*') ? '' : m)).replace(/^[ \t]+/gm, '').replace(/[ \t]+$/gm, '').replace(/\n{2,}/g, '\n').trim();
}
