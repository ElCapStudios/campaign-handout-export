// Writes only the items on the spec's allowed list. All note text is escaped.
import { StopError, PLACEHOLDER, type Code, type Line, type ReportItem } from './model.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// A code block is printed only under one of these names. Every other one is removed.
const SHOWN = new Set(['', 'text', 'txt', 'js', 'json', 'yaml', 'html', 'css']);
const IMAGE = /\.(png|jpe?g|webp|gif|svg|bmp|avif|tiff?)([?#|].*)?$/i;
const WEB = /^https?:\/\/[^\s<>"']+$/i;
// A link, embed or footnote mark. An address that holds one holds a typed name or path.
const TYPED_MARK = /\[\[|\[\^|!\[|\^\[/;
// A tag: "#", then no space and no punctuation other than _ - /, with one sign that is not a digit.
// This takes symbols, joined emoji and combining signs. In doubt the text goes, and is reported.
const TAG_SIGN = String.raw`[^\s!-,.:-@\[-\^\u0060{-~\u2000-\u200C\u200E-\u201F\u2022-\u206F\u2E00-\u2E7F\uE000-\uE003]`;
// Invisible format signs, such as a zero-width space, do not end a tag.
const TAG_PART = String.raw`(?:\p{Cf}|${TAG_SIGN})`;
const TAG_BODY = String.raw`#${TAG_PART}*(?!\p{N})${TAG_PART}+`;
const TAG = new RegExp(`^${TAG_BODY}`, 'u');
// A tag or block id in a heading line. A link to the heading may leave it out.
const HEADING_EXTRAS = new RegExp(String.raw`(^|[\s([{*_~=])${TAG_BODY}|\s\^[A-Za-z0-9-]+\s*$`, 'gu');
const FENCE_LINE = /^[ \t]*\uE000(\d+)\uE001[ \t]*$/;
const QUOTE = /^[ \t]{0,3}>[ \t]?/;
const HEADING = /^[ \t]{0,3}(#{1,6})(?:[ \t]+|$)(.*)$/;
const RULE = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
const DIVIDER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
// The only forms of a definition that are accepted. They are tested after the quote marks.
const FOOTNOTE = /^ {0,3}\[\^([^\]\[\\\s]+)\]:(?:[ \t]+|$)(.*)$/;
const REFERENCE = /^ {0,3}\[([^\]\[\\^]+)\]:[ \t]*(<[^<>]*>|[^\s<>]+)(?:[ \t]+(?:"[^"\\]*"|'[^'\\]*'|\([^()\\]*\)))?[ \t]*$/;
const MAX_DEPTH = 40;
const MARKS = /^(?: {0,3}>[ \t]?|[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[.\][ \t]+)?)*[ \t]*/;
// "[name]: two words". No reader takes it as a definition: text follows the link part
// and cannot be a title. A link part that looks like a path or address stays in doubt.
// The first word may end in a colon ("AC: 15").
const SPEECH = /^\[[^\]\[\\^]+\]:[ \t]+(?:\p{L}+:|[^ \t<\/\\:][^ \t\/\\:]*)[ \t]+[^ \t"'(]/u;
const ONE_WORD = /^\[[^\]\[\\^]+\]:[ \t]+[^ \t<\/\\:]+[ \t]*$/;
const FILE_NAME = /\.(?:md|png|jpe?g|webp|gif|svg|pdf|canvas|base|mp3|mp4|wav)(?![A-Za-z0-9])/i;
const ODD_SPACE = /[^\S \t]|\p{Cf}/u;
const HEADING_AFTER = /^#{1,6}[ \t]+\S/;
// Every mark that can stand before a block: quote, list, task box, footnote label, callout.
const CONTAINERS = /^(?:\s|>|(?:[-*+]|\d{1,9}[.)])(?=\s|$)|\[.\](?=\s|$)|\[\^[^\]]*\]:|\[![^\]]*\][+-]?|\^\[)*/u;
const FENCE_MARK = /^(?:`{3}|~{3})/;

const isSpeech = (text: string) => !ODD_SPACE.test(text) && !FILE_NAME.test(text) && SPEECH.test(text.replace(MARKS, ''));
// A list item such as "- [Chest]: empty" is a real definition to some readers.
const isListedWord = (text: string) => {
  const marks = text.match(MARKS)![0];
  return /[-*+.)]/.test(marks) && !ODD_SPACE.test(text) && !FILE_NAME.test(text) && ONE_WORD.test(text.slice(marks.length));
};

const quoteOf = (s: string) => s.match(/^(?: {0,3}>[ \t]?)*/)![0];
const depthOf = (s: string) => quoteOf(s).split('>').length - 1;

// True if the line could be read as a definition by any reader. Wide on purpose.
function mayDefine(rows: Line[], i: number): boolean {
  const s = rows[i].text
    .replace(/\p{Cf}/gu, '')
    .replace(/^(?:\s|>|(?:[-*+]|\d{1,9}[.)])(?=[\s[>]|$)|\[.\](?=\s))*/u, '');
  if (s[0] !== '[' || s[1] === '[') return false;
  let depth = 0;
  for (let c = 0; c < s.length; c++) {
    if (s[c] === '\\') c++;
    else if (s[c] === '[') depth++;
    else if (s[c] === ']' && --depth === 0) return s[c + 1] === ':';
  }
  // The label is still open. Look for its end in the rest of the paragraph.
  for (let n = i + 1; n < rows.length && rows[n].text.trim(); n++) if (rows[n].text.includes(']:')) return true;
  return false;
}
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const columns = (s: string) => s.replace(/\t/g, '    ').length;

type Def = { lines: Line[]; source: string };
type Ref = { url: string; line: number; source: string; used: boolean };

// Gives the page data for a picture in the vault, or nothing to leave it out.
export type Images = (target: string) => string | undefined;

// In a book: links between notes, and ids that start with the note's anchor.
export type Book = {
  anchor: string;
  // The anchor of another note in the book, 'self', or null for any other note.
  find(target: string): string | null;
};

// The note a Markdown link names, or null for a web or app address.
function notePath(dest: string): string | null {
  let path = dest.trim().replace(/\s+(?:"[^"]*"|'[^']*'|\([^()]*\))$/, '').replace(/^<([\s\S]*)>$/, '$1');
  if (!path || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return null;
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  return /[\uE000-\uE003\n]/.test(path) ? null : path.split(/[#^]/)[0];
}

const LOCAL_IMAGE = /\.(?:png|jpe?g|webp)$/i;
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const SIZE = /^\d+(?:x\d+)?$/;

// The path of a picture as the note names it, or null for anything not in the vault.
function localTarget(dest: string, markdown: boolean): string | null {
  let path = dest.trim();
  if (markdown) {
    path = path.replace(/\s+(?:"[^"]*"|'[^']*'|\([^()]*\))$/, '').replace(/^<([\s\S]*)>$/, '$1');
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return null;
    try {
      path = decodeURIComponent(path);
    } catch {
      return null;
    }
  }
  return LOCAL_IMAGE.test(path) && !/[\uE000-\uE003\n]/.test(path) ? path : null;
}

// Alt text is only what the game master typed as an alias, never a file or folder name.
function altText(typed: string, target: string): string {
  const alt = typed.trim();
  const file = target.split('/').pop()!.toLowerCase();
  if (SIZE.test(alt) || /[\\\/#\[\]\uE000-\uE003]/.test(alt) || FILE_NAME.test(alt)) return '';
  return alt.toLowerCase() === file.replace(LOCAL_IMAGE, '') ? '' : alt;
}

export function render(input: Line[], codes: Code[], images?: Images, book?: Book): { body: string; report: ReportItem[] } {
  const report: ReportItem[] = [];
  const prefix = book ? `${book.anchor}-` : '';
  const footnotes = new Map<string, Def>();
  const refs = new Map<string, Ref>();
  const order: Def[] = [];
  const numbers = new Map<string, number>();

  const restore = (s: string) => s.replace(PLACEHOLDER, (_, n) => codes[Number(n)].source);
  const removed = (type: string, line: number, text: string) => report.push({ type, line, text: restore(text) });

  // Definitions are taken out first. They reach the page only if public text uses them.
  // Any doubt about where one starts or ends stops the export.
  const lines: Line[] = [];
  for (let i = 0; i < input.length; i++) {
    const { no, text } = input[i];
    if (!mayDefine(input, i) || isSpeech(text)) {
      lines.push(input[i]);
      continue;
    }
    const depth = depthOf(text);
    const inner = text.slice(quoteOf(text).length);
    const note = inner.match(FOOTNOTE);
    const ref = note ? null : inner.match(REFERENCE);
    if (!note && !ref) throw new StopError(isListedWord(text) ? 'D6' : 'D4', no);
    // Under a speaker line, a reader may show this one as text. Dropping it is not safe.
    if (ref && i > 0 && input[i - 1].no === no - 1 && isSpeech(input[i - 1].text)) throw new StopError('D6', no);
    const body: Line[] = [{ no, text: note ? note[2] : inner }];
    let source = inner;
    let gap = false;
    while (i + 1 < input.length) {
      const row = input[i + 1];
      const same = depthOf(row.text) === depth;
      const next = same ? row.text.slice(quoteOf(row.text).length) : row.text;
      // Only plain spaces make a blank line. Other space characters count as text.
      if (/^[ \t]*$/.test(next)) {
        gap = true;
        i++;
        continue;
      }
      // A line of only unusual spaces may or may not be blank to the app.
      if (note && !next.replace(/\s|\p{Cf}/gu, '')) throw new StopError('D4', row.no);
      const indent = columns(next.match(/^[ \t]*/)![0]);
      if (note && indent >= (gap ? 4 : 1)) {
        // A further line of this footnote. A definition or code block inside it is doubtful.
        const fenced = [...next.matchAll(PLACEHOLDER)].some((m) => codes[Number(m[1])].kind === 'fence');
        if (mayDefine(input, i + 1) || fenced || /^\s*(?:`{3}|~{3})/.test(next)) throw new StopError('D4', row.no);
        body.push({ no: row.no, text: next.trim() });
        source += '\n' + next;
        gap = false;
        i++;
        continue;
      }
      // What follows must clearly be outside: after a blank line, or another definition.
      const rest = next.slice(quoteOf(next).length);
      const definition = same && (FOOTNOTE.test(next) || REFERENCE.test(next));
      // A heading ends a definition, unless a removal made the line look like one.
      if (same && !row.cut && HEADING_AFTER.test(next)) break;
      if (!definition && (!gap || (indent > 0 && !mayDefine(input, i + 1)) || !rest.trim() && !same)) {
        if (ref && !gap && isSpeech(next)) throw new StopError('D6', no);
        throw new StopError('D4', row.no);
      }
      break;
    }
    // Give back trailing blank lines, so the blocks around the definition stay apart.
    if (gap) i--;
    if (note) {
      if (footnotes.has(key(note[1]))) removed('footnote', no, source);
      else footnotes.set(key(note[1]), { lines: body, source });
    } else if (refs.has(key(ref![1]))) removed('reference', no, source);
    else refs.set(key(ref![1]), { url: ref![2].replace(/^<|>$/g, ''), line: no, source, used: false });
  }

  // A fence that was not read as a code block is still in the text. What it holds is unknown.
  for (const { no, text } of input) {
    if (FENCE_MARK.test(text.replace(/\p{Cf}/gu, '').replace(CONTAINERS, ''))) throw new StopError('D7', no);
  }

  // The headings that are left after the hidden text is gone.
  const headings = new Set<string>();
  for (const { text } of lines) {
    const m = text.replace(MARKS, '').match(HEADING);
    if (!m) continue;
    const heading = m[2].replace(/[ \t]+#+[ \t]*$/, '');
    headings.add(key(heading));
    headings.add(key(heading.replace(HEADING_EXTRAS, '$1')));
  }

  const footnote = (name: string, def: Def): number => {
    let n = numbers.get(name);
    if (!n) {
      n = order.push(def);
      numbers.set(name, n);
    }
    return n;
  };
  const marker = (n: number) => `<sup><a href="#${prefix}fn${n}">${n}</a></sup>`;

  function inline(source: Line[]): string {
    const s = source.map((l) => l.text).join('\n');
    const atoms: string[] = [];
    const atom = (html: string) => `\uE002${atoms.push(html) - 1}\uE003`;
    const lineAt = (i: number) => source[s.slice(0, i).split('\n').length - 1].no;

    // Index of the bracket that closes the one at `from`, or -1.
    const closing = (from: number, end: number): number => {
      let depth = 0;
      for (let i = from; i < end; i++) {
        if (s[i] === '\\') i++;
        else if (s[i] === '[') depth++;
        else if (s[i] === ']' && --depth === 0) return i;
      }
      return -1;
    };
    const closingParen = (from: number, end: number): number => {
      let depth = 0;
      for (let i = from; i < end; i++) {
        const c = s[i];
        if (c === '\\') i++;
        else if ((c === '"' || c === "'") && /\s/.test(s[i - 1])) {
          const quoted = s.slice(i + 1, end).match(new RegExp(`^[^${c}]*${c}(?=\\s*\\))`));
          if (quoted) i += quoted[0].length;
        } else if (c === '(') depth++;
        else if (c === ')' && --depth === 0) return i;
      }
      return -1;
    };

    // The picture as page data, or null: then it is removed and reported.
    const picture = (target: string | null, alt: string): string | null => {
      const data = target === null ? undefined : images?.(target);
      if (!data || !DATA_IMAGE.test(data)) return null;
      return atom(`<img src="${data}" alt="${esc(altText(alt, target!))}">`);
    };

    const link = (url: string, label: string) => atom(`<a href="${esc(url)}" rel="noreferrer">`) + label + atom('</a>');

    // The anchor for a link to a note, if that note is another note in the book.
    const inBook = (target: string): string | null => {
      const found = !book || !target ? null : book.find(target);
      return found === book?.anchor ? null : found;
    };
    const toNote = (anchor: string, label: string) => atom(`<a href="#${anchor}">`) + label + atom('</a>');

    function scan(from: number, end: number, depth = 0, inLink = false): string {
      if (depth > MAX_DEPTH) throw new StopError('D5', lineAt(from));
      let text = '';
      let i = from;
      while (i < end) {
        const rest = s.slice(i, end);
        const before = i === 0 ? ' ' : s[i - 1];
        let m: RegExpMatchArray | null;

        if ((m = rest.match(/^\uE000(\d+)\uE001/))) {
          const c = codes[Number(m[1])];
          // A code block in a text position would skip the blocked block check.
          if (c.kind === 'fence') throw new StopError('D7', lineAt(i));
          if (/^\s*\$?=/.test(c.body)) removed('query', lineAt(i), c.source);
          else text += atom(`<code>${esc(c.body)}</code>`);
          i += m[0].length;
        } else if ((m = rest.match(/^\\([!-\/:-@[-`{-~])/))) {
          text += atom(esc(m[1]));
          i += 2;
        } else if ((m = rest.match(/^!\[\[([^\n]*?)\]\]/))) {
          const [target, ...aliases] = m[1].split(/\\?\|/);
          const img = picture(localTarget(target, false), aliases.filter((a) => !SIZE.test(a.trim())).join('|'));
          if (img) text += img;
          else removed(IMAGE.test(target) ? 'image' : 'embed', lineAt(i), m[0]);
          i += m[0].length;
        } else if ((m = rest.match(/^\[\[([^\n]*?)\]\]/))) {
          const parts = m[1].split(/\\?\|/);
          const target = parts[0].split(/[#^]/)[0].replace(/\\/g, '/');
          // A link to a heading in this note shows it, only if that heading is public here.
          // A heading in hidden text, and a block id, are not shown.
          // Nor is one with a link or a picture in it: its address is a typed path.
          const named = parts[0].split('#').slice(1);
          const heading = named.every((h) => !/[[\]]/.test(h) && headings.has(key(h))) ? named.join(' > ') : '';
          const label = parts.length > 1 ? parts.slice(1).join('|') : target ? target.split('/').pop()!.replace(/\.md$/i, '') : heading;
          const shown = atom(esc(restore(label)));
          const anchor = inBook(target);
          // In a book, a link to another note in it that drops nothing is not a removal.
          if (!anchor || /[\\/#^]/.test(parts[0]) || parts[0].endsWith('.md')) {
            const self = !book || !target || book.find(target) === book.anchor;
            removed(!self && !anchor && parts.length === 1 ? 'unlinked' : 'link', lineAt(i), m[0]);
          }
          text += anchor && !inLink ? toNote(anchor, shown) : shown;
          i += m[0].length;
        } else if (rest.startsWith('^[') && closing(i + 1, end) > 0) {
          const close = closing(i + 1, end);
          const name = `inline ${i} ${lineAt(i)}`;
          const def = { lines: [{ no: lineAt(i), text: s.slice(i + 2, close) }], source: s.slice(i, close + 1) };
          text += atom(marker(footnote(name, def)));
          i = close + 1;
        } else if ((m = rest.match(/^\[\^([^\]\s]+)\]/))) {
          const def = footnotes.get(key(m[1]));
          if (def) text += atom(marker(footnote(key(m[1]), def)));
          else removed('footnote', lineAt(i), m[0]);
          i += m[0].length;
        } else if (rest.startsWith('[') || rest.startsWith('![')) {
          const image = s[i] === '!';
          const open = image ? i + 1 : i;
          const close = closing(open, end);
          let next = -1;
          let url: string | null = null;
          let title = false;
          let source = '';
          if (close > 0 && s[close + 1] === '(') {
            const paren = closingParen(close + 1, end);
            if (paren < 0) throw new StopError('D1', lineAt(i));
            const dest = s.slice(close + 2, paren).trim();
            const web = dest.match(/^<?(https?:\/\/[^\s<>"']+?)>?(\s+(?:"[\s\S]*"|'[\s\S]*'|\([\s\S]*\)))?$/i);
            url = web && !TYPED_MARK.test(web[1]) ? web[1] : '';
            source = dest;
            title = !!url && !!web![2];
            next = paren + 1;
          } else if (close > 0) {
            const second = s.slice(close + 1, end).match(/^\[([^\]\n]*)\]/);
            const ref = refs.get(key(second?.[1] || s.slice(open + 1, close)));
            if (ref) {
              ref.used = true;
              url = WEB.test(ref.url) && !TYPED_MARK.test(ref.url) ? ref.url : '';
              source = ref.url;
              next = close + 1 + (second ? second[0].length : 0);
            }
          }
          if (next < 0) {
            text += s[i];
            i++;
            continue;
          }
          if (image) {
            const alt = s.slice(open + 1, close).replace(/\|\d+(?:x\d+)?$/, '');
            const img = picture(localTarget(source, true), alt);
            if (img) text += img;
            else removed('image', lineAt(i), s.slice(i, next));
          } else {
            const note = book && url === '' ? notePath(source) : null;
            const anchor = note === null ? null : inBook(note);
            const label = scan(open + 1, close, depth + 1, inLink || !!url || !!anchor);
            if (url) {
              if (title) removed('link-title', lineAt(i), s.slice(i, next));
              text += link(url, label);
            } else if (anchor && !inLink) {
              // A heading or a title in the address is not kept.
              if (/[#^"']/.test(source)) removed('link', lineAt(i), s.slice(i, next));
              text += toNote(anchor, label);
            } else {
              removed('link', lineAt(i), s.slice(i, next));
              text += label;
            }
          }
          i = next;
        } else if ((m = rest.match(/^<([a-z][a-z0-9+.-]+:[^\s<>]*)>/i))) {
          if (WEB.test(m[1]) && !TYPED_MARK.test(m[1])) text += inLink ? atom(esc(m[1])) : link(m[1], atom(esc(m[1])));
          else removed('link', lineAt(i), m[0]);
          i += m[0].length;
        } else if (!/[A-Za-z0-9]/.test(before) && (m = rest.match(/^https?:\/\/[^\s<>"'\uE000\uE002]+/i))) {
          // The address ends where a link, embed or footnote mark touches it.
          let cut = 0;
          for (; cut < m[0].length; cut++) {
            const at = i + cut;
            if (TYPED_MARK.test(s.slice(at, at + 2))) break;
            const close = s[at] === '[' ? closing(at, end) : -1;
            if (close > 0 && (s[close + 1] === '(' || s[close + 1] === '[')) break;
          }
          let url = m[0].slice(0, cut).replace(/[.,;:!?*_~=\]]+$/, '');
          while (url.endsWith(')') && url.split('(').length < url.split(')').length) url = url.slice(0, -1);
          text += inLink ? atom(esc(url)) : link(url, atom(esc(url)));
          i += url.length;
        } else if (!/[A-Za-z0-9]/.test(before) && (m = rest.match(/^(?:[a-z][a-z0-9+.-]+:\/\/|(?:obsidian|file):)[^\s<>"']+/i))) {
          removed('link', lineAt(i), m[0]);
          i += m[0].length;
        } else if (/[\s([{*_~=]/.test(before) && (m = rest.match(TAG))) {
          removed('tag', lineAt(i), m[0]);
          i += m[0].length;
        } else if (/\s/.test(before) && (m = rest.match(/^\^[A-Za-z0-9-]+[ \t]*(?=\n|$)/))) {
          removed('block-id', lineAt(i), m[0].trim());
          i += m[0].length;
        } else {
          text += s[i];
          i++;
        }
      }
      return text;
    }

    let html = esc(scan(0, s.length).trim());
    for (const [pattern, tag] of [
      [/\*\*(?=\S)([\s\S]*?\S)\*\*/g, 'strong'],
      [/(?<![\p{L}\p{N}])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}])/gu, 'strong'],
      [/~~(?=\S)([\s\S]*?\S)~~/g, 'del'],
      [/==(?=\S)([\s\S]*?\S)==/g, 'mark'],
      [/\*(?=[^\s*])([^*]*?[^\s*])\*/g, 'em'],
      [/(?<![\p{L}\p{N}])_(?=[^\s_])([^_]*?[^\s_])_(?![\p{L}\p{N}])/gu, 'em'],
    ] as const) {
      html = html.replace(pattern, `<${tag}>$1</${tag}>`);
    }
    const fill = (h: string): string => h.replace(/\uE002(\d+)\uE003/g, (_, n) => fill(atoms[Number(n)]));
    return fill(html).replace(/\n/g, '<br>\n');
  }

  const startsBlock = (rows: Line[], i: number) => {
    const t = rows[i].text;
    return !t.trim() || FENCE_LINE.test(t) && codes[Number(t.match(FENCE_LINE)![1])].kind === 'fence' || QUOTE.test(t) || HEADING.test(t) || RULE.test(t) || ITEM.test(t) || isTable(rows, i);
  };
  const isTable = (rows: Line[], i: number) =>
    rows[i].text.includes('|') && !!rows[i + 1] && rows[i + 1].text.includes('|') && DIVIDER.test(rows[i + 1].text);

  function cells(row: Line, tag: string): string {
    const parts = row.text.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
    // A pipe inside a wikilink alias is written as "\|". Keep it for the link reader.
    const split = parts.split(/(?<!\\)\|(?![^[\]]*\]\])/);
    return `<tr>${split.map((c) => `<${tag}>${inline([{ no: row.no, text: c.trim() }])}</${tag}>`).join('')}</tr>`;
  }

  function blocks(rows: Line[], tight = false, depth = 0): string {
    if (depth > MAX_DEPTH) throw new StopError('D5', rows[0].no);
    const html: string[] = [];
    let i = 0;
    while (i < rows.length) {
      const { no, text } = rows[i];
      let m: RegExpMatchArray | null;

      if (!text.trim()) {
        i++;
      } else if ((m = text.match(FENCE_LINE)) && codes[Number(m[1])].kind === 'fence') {
        const c = codes[Number(m[1])];
        if (!SHOWN.has(c.lang)) removed('block', no, c.source);
        else html.push(`<pre><code>${esc(c.body)}</code></pre>`);
        i++;
      } else if (QUOTE.test(text)) {
        const inner: Line[] = [];
        while (i < rows.length && QUOTE.test(rows[i].text)) {
          inner.push({ no: rows[i].no, text: rows[i].text.replace(QUOTE, '') });
          i++;
        }
        const callout = inner[0].text.match(/^[ \t]*\[!([^\]]*)\][+-]?[ \t]*(.*)$/);
        if (callout) {
          if (/^[ \t]*\[![^\]]*\]-/.test(inner[0].text)) removed('folded-callout', inner[0].no, inner[0].text.trim());
          // What follows a bar in the type is a setting for the app, not text.
          const [type, ...settings] = callout[1].split('|');
          if (settings.length) removed('callout-data', inner[0].no, inner[0].text.trim());
          const title = callout[2] || type.charAt(0).toUpperCase() + type.slice(1);
          html.push(`<aside class="callout">\n<p class="callout-title">${inline([{ no: inner[0].no, text: title }])}</p>\n${blocks(inner.slice(1), false, depth + 1)}\n</aside>`);
        } else html.push(`<blockquote>\n${blocks(inner, false, depth + 1)}\n</blockquote>`);
      } else if ((m = text.match(HEADING))) {
        const level = m[1].length;
        html.push(`<h${level}>${inline([{ no, text: m[2].replace(/[ \t]+#+[ \t]*$/, '') }])}</h${level}>`);
        i++;
      } else if (RULE.test(text)) {
        html.push('<hr>');
        i++;
      } else if (isTable(rows, i)) {
        const head = cells(rows[i], 'th');
        const body: string[] = [];
        for (i += 2; i < rows.length && rows[i].text.includes('|') && !QUOTE.test(rows[i].text); i++) body.push(cells(rows[i], 'td'));
        html.push(`<table>\n<thead>${head}</thead>\n<tbody>\n${body.join('\n')}\n</tbody>\n</table>`);
      } else if ((m = text.match(ITEM))) {
        const indent = columns(m[1]);
        const tag = /\d/.test(m[2]) ? 'ol' : 'ul';
        const start = tag === 'ol' && parseInt(m[2]) !== 1 ? ` start="${parseInt(m[2])}"` : '';
        const items: string[] = [];
        while (i < rows.length) {
          const item = rows[i].text.match(ITEM);
          if (!item || columns(item[1]) !== indent || /\d/.test(item[2]) !== (tag === 'ol') || RULE.test(rows[i].text)) break;
          let first = item[4] ?? '';
          let box = '';
          const task = first.match(/^\[(.)\](?:[ \t]+|$)/);
          if (task) {
            box = `<input type="checkbox" disabled${task[1] === ' ' ? '' : ' checked'}> `;
            first = first.slice(task[0].length);
          }
          const width = indent + item[2].length + 1;
          const content: Line[] = [{ no: rows[i].no, text: first }];
          for (i++; i < rows.length; i++) {
            const t = rows[i].text;
            const depth = columns(t.match(/^[ \t]*/)![0]);
            if (!t.trim()) {
              const next = rows.slice(i + 1).find((r) => r.text.trim());
              if (!next || columns(next.text.match(/^[ \t]*/)![0]) <= indent) break;
            } else if (depth <= indent && startsBlock(rows, i)) break;
            content.push({ no: rows[i].no, text: t.replace(new RegExp(`^[ \\t]{0,${Math.min(depth, width)}}`), '') });
          }
          items.push(`<li>${box}${blocks(content, true, depth + 1)}</li>`);
          while (i < rows.length && !rows[i].text.trim()) i++;
        }
        html.push(`<${tag}${start}>\n${items.join('\n')}\n</${tag}>`);
      } else {
        const paragraph = [rows[i]];
        for (i++; i < rows.length && !startsBlock(rows, i); i++) paragraph.push(rows[i]);
        const content = inline(paragraph);
        if (content) html.push(tight && !html.length ? content : `<p>${content}</p>`);
      }
    }
    return html.join('\n');
  }

  let body = blocks(lines);

  const notes: string[] = [];
  // A footnote may use another footnote, so the list can grow while it is read.
  for (let n = 0; n < order.length; n++) notes.push(`<li id="${prefix}fn${n + 1}">${inline(order[n].lines)}</li>`);
  if (notes.length) body += `\n<section class="footnotes">\n<hr>\n<ol>\n${notes.join('\n')}\n</ol>\n</section>`;

  const used = new Set(order);
  for (const def of footnotes.values()) if (!used.has(def)) removed('footnote', def.lines[0].no, def.source);
  for (const ref of refs.values()) if (!ref.used) removed('reference', ref.line, ref.source);

  return { body, report };
}
