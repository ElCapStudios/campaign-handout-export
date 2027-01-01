// The paid book: many notes in one page. Each note goes through the same converter
// as the one-note export. No app code here.
import { convert, esc, STYLE, type ReportItem, type Stop } from './export.ts';

export const LIMITS = { notes: 200, bytes: 25_000_000 };

// What the app gives. `read` and `image` throw on a read error.
export type BookIO = {
  read(path: string): Promise<Uint8Array>;
  // The vault path that a link in the note `from` points to.
  resolve(target: string, from: string): string | null;
  // The redrawn picture, or null if there is none to show.
  image(target: string, from: string): Promise<string | null>;
};
export type Note = { path: string; rel: string; reason: string | null };
export type Scan = { titles: { path: string; title: string }[]; stopped: { path: string; rel: string; stop: Stop }[] };
export type Page = { ok: true; html: string } | { ok: false; message: string };
export type Made =
  | { ok: false; message: string }
  | { ok: true; report: { title: string; rel: string; items: ReportItem[] }[]; page: (title: string) => Page };

// The word rule of spec 1 (U11): a whole word, with no letter or digit beside it.
const WORD = /(?<![\p{L}\p{N}])(?:secrets?|gms?|dms?)(?![\p{L}\p{N}])/iu;
const hidden = (name: string) => {
  const clean = name.replace(/\p{Cf}/gu, '');
  return clean.startsWith('_') || WORD.test(clean);
};

// Why a note is left out by name, or null. `rel` is its path below the picked folder, without ".md".
export function leftOut(rel: string): string | null {
  const parts = rel.split('/');
  const name = parts.pop()!;
  if (parts.some(hidden)) return 'its folder name starts with _ or holds gm, dm or secret';
  return hidden(name) ? 'its name starts with _ or holds gm, dm or secret' : null;
}

// The only script in a book. It holds no note data: it reads the text on the page.
const SCRIPT = String.raw`
var box = document.getElementById('q');
var notes = document.querySelectorAll('section.note');
var items = document.querySelectorAll('nav li');
function plain(s) { return s.toLowerCase().replace(/\s+/g, ' ').trim(); }
function filter() {
  var q = plain(box.value);
  var found = 0;
  for (var i = 0; i < notes.length; i++) {
    var off = plain(notes[i].textContent).indexOf(q) < 0;
    notes[i].classList.toggle('off', off);
    items[i].classList.toggle('off', off);
    if (!off) found++;
  }
  box.nextElementSibling.hidden = found > 0;
}
box.parentNode.hidden = false;
box.addEventListener('input', filter);
// A link to a note that the search hides ends the search.
document.addEventListener('click', function (event) {
  var link = event.target.closest && event.target.closest('a[href^="#"]');
  if (!link || !box.value) return;
  var target = document.getElementById(link.getAttribute('href').slice(1));
  if (target && target.closest('.off')) {
    box.value = '';
    filter();
  }
});
`;
// SHA-256 of SCRIPT, for the page's security policy. A test checks it.
const SCRIPT_HASH = 'sha256-p+v6ZP6aHYycbxkHOWVkASLNh0QIM8DsMCRDXwkswvQ=';
const BOOK_STYLE = [
  'header{text-align:center;border-bottom:3px double var(--line);padding:1rem 0}.book-title{font-size:2.25rem;margin:0}',
  '.search{position:sticky;top:0;background:var(--bg);padding:.5rem 0;margin:0;z-index:1}#q{box-sizing:border-box;width:100%;font:1rem system-ui,sans-serif;padding:.5rem .7rem;border:1px solid var(--line);border-radius:6px;background:var(--box);color:var(--fg)}',
  'nav{font-family:system-ui,sans-serif;font-size:.95rem}nav ul{list-style:none;padding:0}nav a{display:block;padding:.2rem 0;text-decoration:none}',
  'section.note{border-top:1px solid var(--line);margin-top:2.5rem;scroll-margin-top:3.5rem}#contents{scroll-margin-top:4rem}',
  '.back{position:fixed;right:1rem;bottom:1rem;font:.9rem system-ui,sans-serif;background:var(--box);border:1px solid var(--line);border-radius:2rem;padding:.4rem .9rem;text-decoration:none}',
  '@media screen{.off{display:none}}',
  '@media screen and (min-width:64rem){body{margin:2rem 2rem 4rem max(19rem,calc(50% - 21.25rem))}nav{position:fixed;top:0;bottom:0;left:0;width:15rem;overflow-y:auto;padding:0 1rem;border-right:1px solid var(--line);background:var(--box)}.back{display:none}}',
  '@media print{.search,.back{display:none}header{border:0}section.note{break-before:page;border:0;margin:0}nav a{color:var(--fg)}}',
].join('');

export function createBook(folder: string, paths: string[], io: BookIO) {
  const below = folder.replace(/^\/+|\/+$/g, '');
  const start = below ? `${below}/` : '';
  const notes: Note[] = paths
    .filter((path) => path.startsWith(start) && /\.md$/i.test(path))
    .sort()
    .map((path) => {
      const rel = path.slice(start.length).replace(/\.md$/i, '');
      return { path, rel, reason: leftOut(rel) };
    });

  // Each file is read once, so a later edit does not change this book.
  const sources = new Map<string, Promise<Uint8Array>>();
  const pictures = new Map<string, Promise<string | null>>();
  const source = (path: string) => sources.get(path) ?? sources.set(path, io.read(path)).get(path)!;
  const picture = (target: string, from: string) => {
    const id = JSON.stringify([from, target]);
    return pictures.get(id) ?? pictures.set(id, io.image(target, from)).get(id)!;
  };

  // The first pass: which notes stop, and which pictures the others show.
  async function sort(included: Set<string>) {
    const good: { path: string; rel: string; name: string; bytes: Uint8Array; wanted: string[] }[] = [];
    const stopped: Scan['stopped'] = [];
    for (const { path, rel } of notes) {
      if (!included.has(path)) continue;
      const bytes = await source(path);
      const wanted = new Set<string>();
      const page = convert(bytes, (target) => void wanted.add(target));
      if (page.ok) good.push({ path, rel, name: rel.split('/').pop()!, bytes, wanted: [...wanted] });
      else stopped.push({ path, rel, stop: page.stop });
    }
    good.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }) || (a.path < b.path ? -1 : 1));
    const used = new Set<string>();
    const titled = good.map((note, i) => {
      let title = note.name;
      for (let n = 2; used.has(title); n++) title = `${note.name} (${n})`;
      used.add(title);
      return { ...note, title, anchor: `n${i + 1}` };
    });
    return { good: titled, stopped };
  }

  return {
    notes,

    async scan(included: Set<string>): Promise<Scan> {
      const { good, stopped } = await sort(included);
      return { titles: good.map(({ path, title }) => ({ path, title })), stopped };
    },

    // Stopped notes are left out. The window asks for the user's yes before it saves.
    // A sample is the preview for a locked book: the title, the contents and the first note only.
    async make(included: Set<string>, sample = false): Promise<Made> {
      const { good } = await sort(included);
      if (!good.length) return { ok: false, message: 'There is no note to export. No file was written.' };
      if (good.length > LIMITS.notes)
        return { ok: false, message: `The book has ${good.length} notes. The limit is ${LIMITS.notes}. No file was written.` };

      const anchors = new Map(good.map((note) => [note.path, note.anchor]));
      const report: Extract<Made, { ok: true }>['report'] = [];
      const sections: string[] = [];
      for (const note of sample ? good.slice(0, 1) : good) {
        const data = new Map<string, string>();
        for (const target of note.wanted) {
          const url = await picture(target, note.path);
          if (url) data.set(target, url);
        }
        const page = convert(note.bytes, (target) => data.get(target), {
          anchor: note.anchor,
          find: (target) => anchors.get(io.resolve(target, note.path) ?? '') ?? null,
        });
        if (!page.ok) throw new Error('a note changed between two passes');
        if (page.report.length) report.push({ title: note.title, rel: note.rel, items: page.report });
        // A first heading that repeats the note's name would print the title twice.
        const repeat = page.body.match(/^<h([1-6])>([^\n]*)<\/h\1>\n?/);
        const body = repeat && repeat[2].toLowerCase() === esc(note.name).replace(/'/g, '&#39;').toLowerCase() ? page.body.slice(repeat[0].length) : page.body;
        sections.push(`<section class="note" id="${note.anchor}">\n<h1>${esc(note.title)}</h1>\n${body}\n</section>`);
      }
      const contents = good.map((note) => `<li><a href="#${note.anchor}">${esc(note.title)}</a></li>`).join('\n');
      const search = sample ? '' : '<p class="search" hidden><input id="q" type="search" placeholder="Search" aria-label="Search"><span hidden>Nothing found.</span></p>\n';
      const script = sample ? '' : `<script>${SCRIPT}</script>\n`;
      // Note text is escaped, so only the page writer can make this tag.
      const policy = sections.some((s) => s.includes('<img ')) ? '; img-src data:' : '';
      const main = sections.join('\n');

      const page = (title: string): Page => {
        const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src '${SCRIPT_HASH}'${policy}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${STYLE}${BOOK_STYLE}</style>
</head>
<body>
<header id="contents">
<h1 class="book-title">${esc(title)}</h1>
</header>
${search}<nav>
<ul>
${contents}
</ul>
</nav>
<main>
${main}
</main>
<a href="#contents" class="back">Contents</a>
${script}</body>
</html>
`;
        const size = new TextEncoder().encode(html).length;
        if (size > LIMITS.bytes)
          return { ok: false, message: `The book is ${size} bytes. The limit is ${LIMITS.bytes}. No file was written.` };
        return { ok: true, html };
      };
      return { ok: true, report, page };
    },
  };
}
