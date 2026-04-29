'use strict';

// ─── Tokenizer ────────────────────────────────────────────────────────────────

function tokenize(pattern) {
  const tokens = [];
  let i = 0;
  let captureIdx = 0;

  while (i < pattern.length) {
    const ch = pattern[i];

    if (ch === '\\') {
      if (i + 1 >= pattern.length) {
        tokens.push({ text: '\\', type: 'literal' }); i++; continue;
      }
      const next = pattern[i + 1];
      tokens.push({ text: '\\' + next, type: 'escape', raw: next });
      i += 2;

    } else if (ch === '[') {
      const tok = readCharClass(pattern, i);
      tokens.push(tok);
      i += tok.text.length;

    } else if (ch === '(') {
      const tok = readGroup(pattern, i, captureIdx);
      if (tok.groupType === 'capturing' || tok.groupType === 'named') {
        captureIdx++;
        tok.groupIndex = captureIdx;
      }
      tokens.push(tok);
      i += tok.text.length;

    } else if (ch === '^') {
      tokens.push({ text: '^', type: 'anchor', anchor: 'start' }); i++;

    } else if (ch === '$') {
      tokens.push({ text: '$', type: 'anchor', anchor: 'end' }); i++;

    } else if (ch === '.') {
      tokens.push({ text: '.', type: 'dot' }); i++;

    } else if (ch === '|') {
      tokens.push({ text: '|', type: 'alt' }); i++;

    } else if (ch === '*' || ch === '+' || ch === '?' || ch === '{') {
      const tok = readQuantifier(pattern, i);
      tokens.push(tok);
      i += tok.text.length;

    } else {
      tokens.push({ text: ch, type: 'literal' }); i++;
    }
  }

  return tokens;
}

function readCharClass(pattern, start) {
  let i = start + 1;
  let inner = '';
  let negated = false;

  if (pattern[i] === '^') { negated = true; inner += '^'; i++; }
  if (pattern[i] === ']') { inner += ']'; i++; }

  while (i < pattern.length && pattern[i] !== ']') {
    if (pattern[i] === '\\' && i + 1 < pattern.length) {
      inner += pattern[i] + pattern[i + 1]; i += 2;
    } else {
      inner += pattern[i]; i++;
    }
  }

  const text = pattern.slice(start, i + 1);
  const content = negated ? inner.slice(1) : inner;
  return { text, type: 'class', negated, content };
}

function readGroup(pattern, start, captureIdx) {
  let i = start + 1;
  let groupType = 'capturing';
  let name = null;

  if (pattern[i] === '?') {
    const p2 = pattern[i + 1];
    const p3 = pattern[i + 2];
    if (p2 === ':')               { groupType = 'non_capturing'; i += 2; }
    else if (p2 === '=')          { groupType = 'lookahead_pos'; i += 2; }
    else if (p2 === '!')          { groupType = 'lookahead_neg'; i += 2; }
    else if (p2 === '<' && p3 === '=') { groupType = 'lookbehind_pos'; i += 3; }
    else if (p2 === '<' && p3 === '!') { groupType = 'lookbehind_neg'; i += 3; }
    else if (p2 === '<') {
      const end = pattern.indexOf('>', i + 2);
      if (end !== -1) { name = pattern.slice(i + 2, end); groupType = 'named'; i = end + 1; }
    }
  }

  const contentStart = i;
  let depth = 1;

  while (i < pattern.length && depth > 0) {
    if (pattern[i] === '\\') { i += 2; continue; }
    if (pattern[i] === '[') {
      i++;
      if (pattern[i] === '^') i++;
      if (pattern[i] === ']') i++;
      while (i < pattern.length && pattern[i] !== ']') { if (pattern[i] === '\\') i++; i++; }
      i++; continue;
    }
    if (pattern[i] === '(') depth++;
    else if (pattern[i] === ')') depth--;
    i++;
  }

  const text = pattern.slice(start, i);
  const content = pattern.slice(contentStart, i - 1);
  return { text, type: 'group', groupType, content, name };
}

function readQuantifier(pattern, start) {
  const ch = pattern[start];
  let text = ch;
  let i = start + 1;

  if (ch === '{') {
    while (i < pattern.length && pattern[i] !== '}') { text += pattern[i]; i++; }
    if (i < pattern.length) { text += '}'; i++; }
  }

  let lazy = false;
  if (pattern[i] === '?') { text += '?'; lazy = true; i++; }

  return { text, type: 'quant', lazy };
}

// ─── Explainer ────────────────────────────────────────────────────────────────

function explain(token) {
  switch (token.type) {
    case 'anchor':
      return token.anchor === 'start'
        ? 'Start of string (or line in multiline mode)'
        : 'End of string (or line in multiline mode)';

    case 'dot':
      return 'Any single character except newline';

    case 'alt':
      return 'OR — match either the left or right side';

    case 'escape':
      return explainEscape(token.raw);

    case 'class':
      return explainClass(token);

    case 'group':
      return explainGroup(token);

    case 'quant':
      return explainQuant(token.text, token.lazy);

    case 'literal':
      if (token.text === ' ') return 'Literal space character';
      return `Literal character "${token.text}"`;

    default:
      return token.text;
  }
}

function explainEscape(ch) {
  const map = {
    d: 'Any digit — [0-9]',
    D: 'Any non-digit character',
    w: 'Any word character — [a-zA-Z0-9_]',
    W: 'Any non-word character',
    s: 'Any whitespace — space, tab, newline…',
    S: 'Any non-whitespace character',
    b: 'Word boundary — transition between word and non-word character',
    B: 'Non-word boundary',
    n: 'Newline character',
    t: 'Tab character',
    r: 'Carriage return',
    f: 'Form feed',
    v: 'Vertical tab',
    '0': 'Null character',
    u: 'Unicode escape (followed by 4 hex digits)',
    x: 'Hex escape (followed by 2 hex digits)',
    p: 'Unicode property escape',
    P: 'Negated Unicode property escape',
  };
  if (map[ch]) return map[ch];
  if (/[1-9]/.test(ch)) return `Backreference to capture group #${ch}`;
  return `Escaped literal "${ch}"`;
}

function explainClass(token) {
  const parts = parseClassContent(token.content);
  const list = parts.join(', ');
  return token.negated
    ? `Any character NOT in: ${list}`
    : `Any one character from: ${list}`;
}

function parseClassContent(content) {
  const parts = [];
  let i = 0;
  while (i < content.length) {
    if (content[i] === '\\' && i + 1 < content.length) {
      parts.push(explainEscape(content[i + 1])); i += 2;
    } else if (i + 2 < content.length && content[i + 1] === '-') {
      parts.push(`"${content[i]}" to "${content[i + 2]}"`); i += 3;
    } else {
      parts.push(`"${content[i]}"`); i++;
    }
  }
  return parts;
}

function explainGroup(token) {
  const { groupType, name, groupIndex, content } = token;
  const inner = content ? ` — contains: \`${content}\`` : '';

  switch (groupType) {
    case 'capturing':     return `Capturing group #${groupIndex} — saves the matched text`;
    case 'non_capturing': return `Non-capturing group — groups without saving`;
    case 'lookahead_pos': return `Positive lookahead — asserts what follows matches \`${content}\``;
    case 'lookahead_neg': return `Negative lookahead — asserts what follows does NOT match \`${content}\``;
    case 'lookbehind_pos':return `Positive lookbehind — asserts what precedes matches \`${content}\``;
    case 'lookbehind_neg':return `Negative lookbehind — asserts what precedes does NOT match \`${content}\``;
    case 'named':         return `Named capturing group "${name}" — saves matched text`;
    default:              return `Group${inner}`;
  }
}

function explainQuant(q, lazy) {
  const lazyNote = lazy ? ', as few times as possible (lazy)' : ', as many times as possible (greedy)';
  const base = lazy ? q.slice(0, -1) : q;

  if (base === '*') return `Repeat previous zero or more times${lazyNote}`;
  if (base === '+') return `Repeat previous one or more times${lazyNote}`;
  if (base === '?') return 'Previous is optional — zero or one time';

  const m = base.match(/^\{(\d+)(?:,(\d*)?)?\}$/);
  if (m) {
    const min = m[1];
    const hasComma = base.includes(',');
    const max = m[2];
    if (!hasComma)         return `Repeat previous exactly ${min} time${min === '1' ? '' : 's'}`;
    if (max === undefined || max === '') return `Repeat previous at least ${min} time${min === '1' ? '' : 's'}${lazyNote}`;
    return `Repeat previous between ${min} and ${max} times${lazyNote}`;
  }

  return `Quantifier: ${q}`;
}

// ─── Type → CSS class ─────────────────────────────────────────────────────────

function typeClass(token) {
  if (token.type === 'anchor') return 't-anchor';
  if (token.type === 'quant')  return 't-quant';
  if (token.type === 'escape') return 't-escape';
  if (token.type === 'class')  return 't-class';
  if (token.type === 'group')  return 't-group';
  if (token.type === 'alt')    return 't-alt';
  if (token.type === 'dot')    return 't-dot';
  return 't-lit';
}

function typeLabel(token) {
  const map = {
    anchor: 'anchor',
    dot:    'any char',
    alt:    'or',
    escape: 'escape',
    class:  'class',
    quant:  'quantifier',
    literal:'literal',
  };
  if (token.type === 'group') {
    const lm = {
      capturing: 'group', non_capturing: 'group', named: 'group',
      lookahead_pos: 'lookahead', lookahead_neg: 'lookahead',
      lookbehind_pos: 'lookbehind', lookbehind_neg: 'lookbehind',
    };
    return lm[token.groupType] || 'group';
  }
  return map[token.type] || token.type;
}

// ─── Summary builder ──────────────────────────────────────────────────────────

function buildSummary(tokens, flags) {
  const parts = [];
  let anchorStart = false;
  let anchorEnd = false;
  let i = 0;

  if (tokens[0]?.type === 'anchor' && tokens[0].anchor === 'start') { anchorStart = true; i = 1; }
  const last = tokens[tokens.length - 1];
  if (last?.type === 'anchor' && last.anchor === 'end') anchorEnd = true;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.type === 'anchor') { i++; continue; }
    if (tok.type === 'quant')  { i++; continue; }
    if (tok.type === 'alt')    { parts.push('OR'); i++; continue; }

    let desc = explain(tok);
    if (tokens[i + 1]?.type === 'quant') {
      const q = tokens[i + 1];
      desc += ' (' + shortQuant(q.text, q.lazy) + ')';
      i += 2;
    } else {
      i++;
    }
    parts.push(desc);
  }

  let body = parts.join(', then ').replace(/, then OR, then /g, ' OR ');

  let result = (anchorStart ? 'From start of string: ' : '') + body;
  if (anchorEnd) result += ' — until end of string';

  const fl = [];
  if (flags.includes('i')) fl.push('case-insensitive');
  if (flags.includes('g')) fl.push('find all matches');
  if (flags.includes('m')) fl.push('multiline');
  if (flags.includes('s')) fl.push('dot matches newline');
  if (flags.includes('u')) fl.push('unicode');
  if (fl.length) result += `. Flags: ${fl.join(', ')}.`;

  return result;
}

function shortQuant(q, lazy) {
  const lazyNote = lazy ? ' (lazy)' : '';
  const base = lazy ? q.slice(0, -1) : q;
  if (base === '*') return `zero or more${lazyNote}`;
  if (base === '+') return `one or more${lazyNote}`;
  if (base === '?') return 'optional';
  const m = base.match(/^\{(\d+)(?:,(\d*)?)?\}$/);
  if (m) {
    const hasComma = base.includes(',');
    if (!hasComma) return `×${m[1]}`;
    if (!m[2]) return `≥${m[1]}${lazyNote}`;
    return `${m[1]}–${m[2]}${lazyNote}`;
  }
  return q;
}

// ─── DOM helpers ──────────────────────────────────────────────────────────────

function esc(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Render ───────────────────────────────────────────────────────────────────

function render(pattern, flags) {
  const errorBox = document.getElementById('error-box');
  const output   = document.getElementById('output');

  if (!pattern) {
    errorBox.classList.add('hidden');
    output.classList.add('hidden');
    return;
  }

  // Validate
  try { new RegExp(pattern, flags); }
  catch (e) {
    errorBox.textContent = 'Invalid regex: ' + e.message;
    errorBox.classList.remove('hidden');
    output.classList.add('hidden');
    return;
  }

  errorBox.classList.add('hidden');

  const tokens = tokenize(pattern);
  const tbody  = document.getElementById('breakdown-body');
  const visualP = document.getElementById('visual-pattern');
  const visualF = document.getElementById('visual-flags');
  const summaryEl = document.getElementById('summary-text');

  // ── Visual regex
  visualP.innerHTML = tokens.map((tok, idx) =>
    `<span class="hl ${typeClass(tok)}" data-idx="${idx}">${esc(tok.text)}</span>`
  ).join('');
  visualF.textContent = flags;

  // ── Breakdown
  tbody.innerHTML = '';
  tokens.forEach((tok, idx) => {
    const tr = document.createElement('tr');
    tr.dataset.idx = idx;

    const tdTok = document.createElement('td');
    tdTok.className = `td-token ${typeClass(tok)}`;
    tdTok.textContent = tok.text;

    const tdExpl = document.createElement('td');
    tdExpl.className = 'td-expl';

    const badge = document.createElement('span');
    badge.className = `badge ${typeClass(tok)}`;
    badge.textContent = typeLabel(tok);

    tdExpl.appendChild(badge);
    tdExpl.appendChild(document.createTextNode(explain(tok)));

    tr.appendChild(tdTok);
    tr.appendChild(tdExpl);

    // Hover: highlight matching visual token
    tr.addEventListener('mouseenter', () => {
      tr.classList.add('hovered');
      const hlTokens = visualP.querySelectorAll('.hl');
      hlTokens.forEach(el => {
        if (el.dataset.idx === String(idx)) el.classList.add('bright');
        else el.classList.add('dim');
      });
    });
    tr.addEventListener('mouseleave', () => {
      tr.classList.remove('hovered');
      visualP.querySelectorAll('.hl').forEach(el => el.classList.remove('dim', 'bright'));
    });

    tbody.appendChild(tr);
  });

  // ── Summary
  summaryEl.textContent = buildSummary(tokens, flags);

  output.classList.remove('hidden');
}

// ─── Init ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  const patternEl = document.getElementById('pattern');
  const flagsEl   = document.getElementById('flags');

  function run() {
    // Strip surrounding / / delimiters if pasted as full regex literal
    let p = patternEl.value;
    const fullRegex = p.match(/^\/(.*)\/([gimsuy]*)$/s);
    if (fullRegex) {
      p = fullRegex[1];
      patternEl.value = p;
      if (!flagsEl.value) flagsEl.value = fullRegex[2];
    }
    render(p, flagsEl.value.replace(/[^gimsuy]/g, ''));
  }

  patternEl.addEventListener('input', run);
  flagsEl.addEventListener('input', run);

  document.querySelectorAll('.eg').forEach(btn => {
    btn.addEventListener('click', () => {
      patternEl.value = btn.dataset.p;
      flagsEl.value   = btn.dataset.f || '';
      run();
      patternEl.focus();
    });
  });

  patternEl.focus();
});
