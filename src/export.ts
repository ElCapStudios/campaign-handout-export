import { parse } from './parse.ts';
import { render, type Book, type Images } from './render.ts';
import { StopError, type ReportItem, type Stop } from './model.ts';

export type { Book, Images, ReportItem, Stop };
export type Converted =
  | { ok: true; body: string; report: ReportItem[] }
  | { ok: false; stop: Stop };
export type Result =
  | { ok: true; html: string; report: ReportItem[] }
  | { ok: false; stop: Stop };

// Fixed rules only: no font or file is loaded, and no note data goes in here.
export const STYLE = [
  ':root{color-scheme:light dark;--bg:#fdfcf9;--fg:#1d1b18;--soft:#625d55;--line:#d6d0c4;--box:#f3efe6;--link:#1d5a8a}',
  '@media screen and (prefers-color-scheme:dark){:root{--bg:#17181b;--fg:#e4e1da;--soft:#a7a299;--line:#3d3e44;--box:#222328;--link:#8cc2ee}}',
  'html{-webkit-text-size-adjust:100%;text-size-adjust:100%}',
  'body{font:1.0625rem/1.65 Charter,Georgia,Cambria,serif;max-width:40rem;margin:2rem auto;padding:0 1.25rem;background:var(--bg);color:var(--fg);overflow-wrap:break-word}',
  'h1,h2,h3,h4,h5,h6{font-family:system-ui,sans-serif;line-height:1.25;margin:1.8em 0 .6em}h1{font-size:1.75rem}h2{font-size:1.35rem}h3{font-size:1.15rem}h4,h5,h6{font-size:1rem}',
  'p,ul,ol,pre,table{margin:.9em 0}li{margin:.25em 0}a{color:var(--link)}hr{border:0;border-top:1px solid var(--line);margin:2em 0}',
  'table{display:block;width:max-content;max-width:100%;overflow-x:auto;border-collapse:collapse;font-size:.95em}td,th{border:1px solid var(--line);padding:.35rem .7rem;text-align:left;vertical-align:top}th{background:var(--box);font-family:system-ui,sans-serif}',
  'blockquote{margin:1.2em 0;padding:.1rem 1.1rem;border-left:4px solid var(--line);color:var(--soft)}',
  '.callout{margin:1.2em 0;padding:.1rem 1.1rem;background:var(--box);border:1px solid var(--line);border-left:4px solid var(--link);border-radius:6px}.callout-title{font-family:system-ui,sans-serif;font-weight:600}',
  'code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9em;background:var(--box);border-radius:3px;padding:0 .25em}pre{white-space:pre-wrap;background:var(--box);border-radius:6px;padding:.8rem 1rem}pre code{padding:0}',
  'img{display:block;max-width:100%;height:auto;margin:1.2em auto;border-radius:6px}mark{background:#f5dd7a;color:#1d1b18}.footnotes{font-size:.9em;color:var(--soft)}',
  '@media print{:root{color-scheme:light;--bg:#fff;--fg:#000;--soft:#333;--line:#999;--box:#f4f4f4;--link:#000}body{max-width:none;margin:0;padding:0;font-size:11pt}table{display:table;width:auto;overflow:visible}h1,h2,h3,h4,.callout-title{break-after:avoid}tr,img,.callout,pre{break-inside:avoid}}',
].join('');

export const count = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function decode(source: string | Uint8Array): string {
  let text: string;
  try {
    text = typeof source === 'string' ? source : new TextDecoder('utf-8', { fatal: true }).decode(source);
  } catch {
    throw new StopError('D2', 1);
  }
  if (text.includes('\0')) throw new StopError('D2', 1);
  return text;
}

// The one converter: the free export and the book both use it.
export function convert(source: string | Uint8Array, images?: Images, book?: Book): Converted {
  try {
    const parsed = parse(decode(source));
    const page = render(parsed.lines, parsed.codes, images, book);
    const report = [...parsed.report, ...page.report].sort((a, b) => a.line - b.line);
    return { ok: true, body: page.body, report };
  } catch (error) {
    if (error instanceof StopError) return { ok: false, stop: error.stop };
    // The call stack ran out: report it as nesting, and write nothing.
    if (error instanceof RangeError) return { ok: false, stop: new StopError('D5', 1).stop };
    throw error;
  }
}

// Builds the page in memory. It reads no other file and writes none.
// A picture is in the page only if `images` gives its data.
export function exportNote(source: string | Uint8Array, name: string, images?: Images): Result {
  const page = convert(source, images);
  if (!page.ok) return page;
  // Note text is escaped, so only the page writer can make this tag.
  const policy = page.body.includes('<img ') ? '; img-src data:' : '';
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'${policy}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(name)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${page.body}
</main>
</body>
</html>
`;
  return { ok: true, html, report: page.report };
}
