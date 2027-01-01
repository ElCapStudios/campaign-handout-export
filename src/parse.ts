// Removes everything a player must not see, before any other step.
// Code is lifted into placeholders here, so the page writer never reads it again.
// The rules are the closed list. A form that is not listed stops.
import { StopError, OPEN, CLOSE, PLACEHOLDER, type Code, type Line, type ReportItem } from './model.ts';

export type Parsed = { lines: Line[]; codes: Code[]; report: ReportItem[] };

const TOKENS = ['%%', '```', '~~~', '$$', '<!--', '<%'];
const ANY_TOKEN = /%%|```|~~~|\$\$|<!--|<%/;
// Characters that some readers take as a line end.
const BREAKS = /[\v\f\u0085\u2028\u2029]/g;

const QUOTE_MARKS = /^(?:> ?)*/;
const MARKS = '(?:[ \\t>]|(?:[-*+]|\\d{1,9}[.)])(?=[ \\t])|\\[.\\](?=[ \\t]))*';
const ONLY_MARKS = new RegExp(`^${MARKS}`);
const MARKER_LINE = new RegExp(`^(${MARKS})%%[ \\t]*(\\/?)[ \\t]*secret[ \\t]*%%[ \\t]*$`, 'i');
const ANY_MARKER = /%%[ \t]*\/?[ \t]*secret[ \t]*%%/i;

const FENCE_OPEN = /^((?:> ?)*)(`{3,}|~{3,})([A-Za-z0-9_-]*)[ \t]*$/;
// Backticks where a block could start: behind any mark a reader may skip.
const FENCE_BEHIND_MARKS = /^(?:\s|\p{Cf}|>|(?:[-*+]|\d{1,9}[.)])(?=\s|$)|\[.\](?=\s|$)|\[\^[^\]]*\]:|\[![^\]]*\][+-]?)*```/u;
// A mark that stands alone after quote marks and up to 3 spaces.
const alone = (mark: string) => new RegExp(`^((?:> ?)*) {0,3}${mark}[ \\t]*$`);
const PERCENT = alone('%%');
const MATH = alone('\\$\\$');
const HTML_OPEN = alone('<!--');
const HTML_CLOSE = alone('-->');

// Used only to drop a line that holds nothing but marks after a removal.
const PREFIX = /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)(?:[ \t]+\[.\](?=[ \t]|$))?))*[ \t]*/;

// A secret, gm or dm word anywhere in a callout type, as a whole word between marks.
const CALLOUT = />\s*\[!(?:[^\]]*[^\p{L}\p{N}\]])?(?:secrets?|gms?|dms?)(?![\p{L}\p{N}])/iu;
const secretCallout = (s: string) => CALLOUT.test(s.replace(/\p{Cf}/gu, ''));

const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

const depthIn = (marks: string) => marks.split('>').length - 1;

// The line after `depth` quote marks, or null if it has fewer.
function inQuote(line: string, depth: number): string | null {
  for (let d = 0; d < depth; d++) {
    if (line[0] !== '>') return null;
    line = line.slice(line[1] === ' ' ? 2 : 1);
  }
  return line;
}

// Damerau distance of at most one from "secret", or "secret" with a tail.
function nearSecret(word: string): boolean {
  const w = word.toLowerCase();
  const t = 'secret';
  if (w.startsWith(t)) return true;
  if (Math.abs(w.length - t.length) > 1) return false;
  let i = 0;
  while (i < w.length && w[i] === t[i]) i++;
  return (
    w.slice(i + 1) === t.slice(i + 1) ||
    w.slice(i) === t.slice(i + 1) ||
    w.slice(i + 1) === t.slice(i) ||
    (w[i] === t[i + 1] && w[i + 1] === t[i] && w.slice(i + 2) === t.slice(i + 2))
  );
}

// A comment that is one word, and that word is a closing mark or near "secret".
function looksLikeMarker(text: string): boolean {
  const word = text.replace(/\p{Cf}/gu, '').trim();
  return /^\/[ \t]*\S+$/.test(word) || (/^\S+$/.test(word) && nearSecret(word));
}

// The same for a short comment that stands alone on its line.
function looksLikeShortMarker(text: string): boolean {
  const words = text.replace(INVISIBLE, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.length === 1 && /^hidden$/i.test(words[0])) return true;
  return words.length <= 2 && words.some((w) => nearSecret(w) || /^(?:gm|dm)s?$/i.test(w));
}

// A section mark in other words, such as "secret starts here" or "endsecret".
// Only comments of five words or fewer, so that sentences still export.
const EDGE = '(?:start(?:s|ed|ing)?|begin(?:s|ning)?|open(?:s|ed|ing)?|end(?:s|ed|ing)?|close[sd]?|closing|stop(?:s|ped|ping)?)';
const EDGE_WORD = new RegExp(`^${EDGE}$`, 'i');
const JOINED = [new RegExp(`^${EDGE}(.+)$`, 'i'), new RegExp(`^(.+?)${EDGE}$`, 'i')];
const secretWord = (w: string) => nearSecret(w) || /^(?:hidden|spoilers?|gms?|dms?)$/i.test(w);
// A range with no start or end word: "below", "from here".
const RANGE_WORDS = /\bbelow\b|\bfrom here\b/i;

function looksLikeSectionMark(text: string): boolean {
  const clean = text.replace(INVISIBLE, '');
  if (clean.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length > 5) return false;
  const words = clean.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const phrase = words.join(' ');
  if (/^(?:gm|dm)s? only$/i.test(phrase)) return true;
  if (RANGE_WORDS.test(phrase) && words.some(secretWord)) return true;
  if (words.some((w) => JOINED.some((j) => secretWord(w.match(j)?.[1] ?? '')))) return true;
  return words.some((w) => EDGE_WORD.test(w)) && words.some(secretWord);
}

// Marks that may stand before a heading comment: "## %%DM only%%".
const HEADING = new RegExp(`^${MARKS}(?:#{1,6}[ \\t]+${MARKS})?`);

// A comment whose whole text, over one or more lines, reads as a marker.
// `alone`: it stands at the start of a line, so a short marker word counts too.
const readsAsMarker = (text: string, alone: boolean) =>
  looksLikeMarker(text) || looksLikeSectionMark(text) || (alone && looksLikeShortMarker(text));

// Only marks, a heading mark included, stand before this place.
const startsLine = (line: string, at: number) => line.match(HEADING)![0].length >= at;

type Span = { start: number; end: number; body: string };

// Inline code: single backticks that pair on the same line.
function spansOf(line: string, no: number): Span[] {
  const spans: Span[] = [];
  let open = -1;
  for (let c = 0; c < line.length; c++) {
    if (line[c] !== '`') continue;
    if (line[c + 1] === '`' || line[c - 1] === '\\') throw new StopError('D3', no);
    if (open < 0) {
      open = c;
      continue;
    }
    const body = line.slice(open + 1, c);
    if (ANY_TOKEN.test(body)) throw new StopError('U10', no);
    if (!body.trim()) throw new StopError('D3', no);
    spans.push({ start: open, end: c + 1, body });
    open = -1;
  }
  if (open >= 0) throw new StopError('D3', no);
  // In a table, cells split before code spans do.
  let outside = line;
  for (const s of [...spans].reverse()) outside = outside.slice(0, s.start) + outside.slice(s.end);
  if (outside.includes('|') && spans.some((s) => s.body.includes('|'))) throw new StopError('D3', no);
  return spans;
}

// Checks a comment that opens and closes on one line, and returns where it ends.
function oneLineComment(line: string, no: number): { from: number; to: number } {
  const a = line.indexOf('%%');
  const b = line.indexOf('%%', a + 2);
  if (b < 0 || line.indexOf('%%', b + 2) >= 0) throw new StopError('U1', no);
  const before = line.slice(0, a);
  const body = line.slice(a + 2, b);
  const after = line.slice(b + 2);
  const marksOnly = line.match(ONLY_MARKS)![0].length >= a;
  const outside = (before + after).replace(/\[\[.*?\]\]/g, '');
  const openLink = (s: string) => /\[[^\]]*$/.test(s) || /\]\([^)]*$/.test(s);
  // A short marker word under a heading mark counts as one at the start of a line.
  if (readsAsMarker(body, startsLine(line, a))) throw new StopError('U8', no);
  if (
    !body ||
    (!marksOnly && !/[ \t]$/.test(before)) ||
    (marksOnly ? !/^[ \t]*$/.test(after) : !/^(?:$|[ \t.,;:!?)])/.test(after)) ||
    before.endsWith('\\') ||
    body.endsWith('\\') ||
    body.split(/[ \t]+/).filter(Boolean).pop()?.includes('://') ||
    openLink(before) ||
    openLink(body) ||
    (outside.includes('|') && body.includes('|'))
  ) throw new StopError('U1', no);
  return { from: a, to: b + 2 };
}

type Block =
  | { kind: 'code'; line: number; depth: number; prefix: string; mark: string; info: string; body: string[] }
  | { kind: 'math' | 'html'; line: number; depth: number };

export function parse(source: string): Parsed {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/[\uE000-\uF8FF]/g, '\uFFFD');
  const cr = text.indexOf('\r');
  if (cr >= 0) throw new StopError('D2', text.slice(0, cr).split('\n').length);
  const original = text.split('\n');
  // The end of the last line is not a line of its own.
  if (original.length > 1 && !original[original.length - 1]) original.pop();
  const raw = original.map((l) => l.replace(BREAKS, ' '));

  const codes: Code[] = [];
  const report: ReportItem[] = [];
  const out: string[] = raw.map(() => '');
  const kept: boolean[] = raw.map(() => false);
  const cut: boolean[] = raw.map(() => false);
  // Properties, code blocks and math blocks: rule 10 does not count their dollar signs.
  const apart: boolean[] = raw.map(() => false);

  let block: Block | null = null;
  let comment: { line: number; depth: number } | null = null;
  let secret: { line: number; depth: number } | null = null;

  const code = (entry: Code) => `${OPEN}${codes.push(entry) - 1}${CLOSE}`;
  const remove = (type: string, line: number, gone: string) => {
    if (!secret) report.push({ type, line, text: gone });
  };
  const rows = (from: number, to: number) => raw.slice(from - 1, to).join('\n');

  // Writes a line to the page, without the range `gone` and with inline code lifted out.
  const emit = (i: number, spans: Span[], gone?: { from: number; to: number }) => {
    if (gone) cut[i] = true;
    if (secret || comment) return;
    const line = raw[i];
    const piece = (from: number, to: number) => {
      let s = '';
      let at = from;
      for (const span of spans) {
        if (span.start < from || span.end > to) continue;
        s += line.slice(at, span.start) + code({ kind: 'span', body: span.body, lang: '', source: line.slice(span.start, span.end) });
        at = span.end;
      }
      return s + line.slice(at, to);
    };
    out[i] = gone ? piece(0, gone.from) + piece(gone.to, line.length) : piece(0, line.length);
    kept[i] = !!out[i] || !line;
  };

  let i = 0;

  // Rule 2: properties are never exported.
  if (raw[0] === '---') {
    const end = raw.findIndex((l, n) => n > 0 && l === '---');
    if (end < 0 || raw.slice(1, end).some((l) => l.startsWith('...') || ANY_TOKEN.test(l))) throw new StopError('U9', 1);
    remove('properties', 1, rows(1, end + 1));
    for (; i <= end; i++) apart[i] = cut[i] = true;
  } else if (/^---[\s\p{Cf}]+$/u.test(raw[0])) throw new StopError('U9', 1);

  for (; i < raw.length; i++) {
    const line = raw[i];
    const no = i + 1;

    // Rule 1: an odd line end matters where marks or blocks are.
    if (line !== original[i] && (block || comment || ANY_TOKEN.test(original[i]))) throw new StopError('D2', no);
    if (line.includes('<%')) throw new StopError(block?.kind === 'code' ? 'U10' : 'U9', no);

    if (block?.kind === 'code') {
      apart[i] = cut[i] = true;
      const inner = inQuote(line, block.depth);
      if (inner === null) throw new StopError('D7', no);
      const close = line.match(FENCE_OPEN);
      if (close && depthIn(close[1]) === block.depth && close[2] === block.mark && !close[3]) {
        if (!secret && !comment) {
          const { mark, info, body, prefix } = block;
          out[block.line - 1] = prefix + code({ kind: 'fence', body: body.join('\n'), lang: info.toLowerCase(), source: [mark + info, ...body, mark].join('\n') });
          kept[block.line - 1] = true;
          cut[block.line - 1] = false;
        }
        block = null;
        continue;
      }
      if (ANY_TOKEN.test(line) || secretCallout(line)) throw new StopError('U10', no);
      block.body.push(inner);
      continue;
    }

    // A secret callout stops inside a secret block too.
    if (secret && secretCallout(line)) throw new StopError('U11', no, 'U11_IN_SECRET');

    if (block?.kind === 'math') {
      apart[i] = true;
      const inner = inQuote(line, block.depth);
      if (inner === null) throw new StopError('D8', no);
      const close = line.match(MATH);
      if (close && depthIn(close[1]) === block.depth) block = null;
      else if (!inner.trim() || ANY_TOKEN.test(line) || /[$`]/.test(line)) throw new StopError('D8', no);
      emit(i, []);
      continue;
    }

    if (block?.kind === 'html') {
      cut[i] = true;
      if (inQuote(line, block.depth) === null) throw new StopError('U7', no);
      const close = line.match(HTML_CLOSE);
      if (close) {
        if (depthIn(close[1]) !== block.depth) throw new StopError('U7', no);
        const { line: from, depth } = block;
        const body = raw.slice(from, i).map((l) => inQuote(l, depth)).join('\n');
        if (readsAsMarker(body, true)) throw new StopError('U8', from);
        remove('html-comment', block.line, rows(block.line, no));
        block = null;
        continue;
      }
      if (line.includes('%%')) throw new StopError('U1', no);
      if (ANY_TOKEN.test(line)) throw new StopError('U10', no);
      if (line.includes('-->')) throw new StopError('U9', no);
      spansOf(line, no);
      continue;
    }

    // Outside a block, and maybe inside a %% comment.
    if (comment) {
      cut[i] = true;
      if (inQuote(line, comment.depth) === null) throw new StopError('U7', no);
    }

    // Rule 3: one kind of token on a line.
    if (line.includes('%%%')) throw new StopError('U1', no);
    if (line.includes('$$$')) throw new StopError('D8', no);
    const kinds = TOKENS.filter((t) => line.includes(t));
    if (kinds.length > 1) throw new StopError(kinds.includes('%%') ? 'U1' : 'U10', no);

    // Rule 4: a code block. It is read before inline code.
    if (kinds[0] === '```' || kinds[0] === '~~~') {
      const open = line.match(FENCE_OPEN);
      if (open) {
        const [, prefix, mark, info] = open;
        block = { kind: 'code', line: no, depth: depthIn(prefix), prefix, mark, info, body: [] };
        apart[i] = cut[i] = true;
        continue;
      }
      if (kinds[0] === '~~~' || FENCE_BEHIND_MARKS.test(line)) throw new StopError('D7', no);
    }

    const spans = spansOf(line, no);

    if (comment) {
      const close = line.match(PERCENT);
      if (close) {
        if (depthIn(close[1]) !== comment.depth) throw new StopError('U7', no);
        const depth = comment.depth;
        const body = raw.slice(comment.line, i).map((l) => inQuote(l, depth)).join('\n');
        if (readsAsMarker(body, true)) throw new StopError('U8', comment.line);
        remove('comment', comment.line, rows(comment.line, no));
        comment = null;
      } else if (ANY_MARKER.test(line) && !MARKER_LINE.test(line)) throw new StopError('U6', no);
      else if (kinds.length) throw new StopError('U1', no);
      continue;
    }

    // Rule 5: math.
    if (kinds[0] === '$$') {
      const open = line.match(MATH);
      if (open) {
        block = { kind: 'math', line: no, depth: depthIn(open[1]) };
        apart[i] = true;
      } else {
        const parts = line.split('$$');
        if (parts.length !== 3 || !parts[1].trim() || /[$`]/.test(parts[1]) || parts[0].endsWith('\\') || parts[1].endsWith('\\')) throw new StopError('D8', no);
      }
      emit(i, spans);
      continue;
    }

    // Rule 8: an HTML comment.
    if (kinds[0] === '<!--') {
      const open = line.match(HTML_OPEN);
      if (open) {
        block = { kind: 'html', line: no, depth: depthIn(open[1]) };
        cut[i] = true;
        continue;
      }
      const from = line.indexOf('<!--');
      const end = line.indexOf('-->', from + 4);
      if (end < 0) throw new StopError('U9', no, 'U9_HTML');
      const body = line.slice(from + 4, end);
      if (body.startsWith('>') || body.startsWith('->')) throw new StopError('U9', no);
      if (line.indexOf('<!--', from + 4) >= 0) throw new StopError('U10', no);
      const to = end + 3;
      if (readsAsMarker(body, startsLine(line, from))) throw new StopError('U8', no);
      // A code span must not reach from inside the comment to outside it.
      if (spans.some((s) => s.start > from && s.start < to && s.end > to)) throw new StopError('D3', no);
      remove('html-comment', no, line.slice(from, to));
      emit(i, spans, { from, to });
      continue;
    }

    // Rules 6 and 7: secret markers and %% comments.
    if (kinds[0] === '%%') {
      const marker = line.match(MARKER_LINE);
      if (marker) {
        const depth = depthIn(marker[1]);
        cut[i] = true;
        if (marker[2]) {
          if (!secret) throw new StopError('U5', no);
          if (depth !== secret.depth) throw new StopError('U7', no);
          report.push({ type: 'secret', line: secret.line, text: rows(secret.line, no) });
          secret = null;
        } else {
          if (secret) throw new StopError('U5', no);
          secret = { line: no, depth };
        }
        continue;
      }
      if (ANY_MARKER.test(line)) throw new StopError('U6', no);
      const open = line.match(PERCENT);
      if (open) {
        comment = { line: no, depth: depthIn(open[1]) };
        cut[i] = true;
        continue;
      }
      const gone = oneLineComment(line, no);
      remove('comment', no, line.slice(gone.from, gone.to));
      emit(i, spans, gone);
      continue;
    }

    emit(i, spans);
  }

  if (block) throw new StopError(block.kind === 'math' ? 'D8' : 'U9', block.line);
  if (comment) throw new StopError('U1', comment.line);
  if (secret) throw new StopError('U4', secret.line);

  checkDollars(raw, apart);

  const lines: Line[] = [];
  for (let n = 0; n < raw.length; n++) {
    if (!kept[n]) continue;
    const text = out[n];
    if (cut[n] && !text.replace(PREFIX, '').trim()) continue;
    // "cut": something was removed before or inside the kept text, not only after it.
    lines.push({ no: n + 1, text, cut: cut[n] && !raw[n].startsWith(text) });
  }

  for (const { no, text } of lines) {
    const bare = text.replace(PLACEHOLDER, ' ');
    // Removing text must not join two halves into a new marker.
    if (bare.includes('%%') || bare.includes('<!--')) throw new StopError('U1', no);
    // Any quote mark followed by such a type, whatever comes before it on the line.
    const plain = bare.replace(/\p{Cf}/gu, '');
    // A letter or digit next to the word makes it another word ("secretary").
    if (CALLOUT.test(plain)) throw new StopError('U11', no);
    // <address> autolinks and <path with spaces> link destinations are links, not HTML.
    if (/<[A-Za-z/!?]/.test(bare.replace(/\]\([ \t]*<[^<>]*>/g, '](').replace(/<[a-z][a-z0-9+.-]+:[^\s<>]*>/gi, ' '))) throw new StopError('U12', no);
  }

  return { lines, codes, report };
}

// Rule 10: inline math can hide a mark from the app, maybe over more than one line.
// A run of lines with two or more dollar signs holds no backtick and no comment mark.
function checkDollars(raw: string[], apart: boolean[]) {
  let dollars = 0;
  let second = 0;
  let marks = false;
  for (let n = 0; n <= raw.length; n++) {
    if (n === raw.length || apart[n] || /^[ \t]*$/.test(raw[n].replace(QUOTE_MARKS, ''))) {
      if (second && marks) throw new StopError('D8', second);
      dollars = second = 0;
      marks = false;
      continue;
    }
    dollars += raw[n].split('$').length - 1;
    if (dollars >= 2) second ||= n + 1;
    marks ||= /`|%%|<!--/.test(raw[n]);
  }
}
