import assert from 'node:assert/strict';
import { exportNote, type ReportItem, type Stop } from '../src/export.ts';

export const note = (...lines: string[]) => lines.join('\n') + '\n';

export function ok(source: string, name = 'Note'): { html: string; body: string; report: ReportItem[] } {
  const r = exportNote(source, name);
  assert.ok(r.ok, r.ok ? '' : `unexpected stop ${r.stop.code} line ${r.stop.line}`);
  const body = r.html.slice(r.html.indexOf('<main>') + 6, r.html.indexOf('</main>'));
  return { html: r.html, body, report: r.report };
}

export function stop(source: string | Uint8Array): Stop {
  const r = exportNote(source, 'Note');
  assert.ok(!r.ok, 'expected the export to stop, but it wrote a page');
  return r.stop;
}

// "Absent" covers the raw text and any decoded form inside it.
export function absent(html: string, ...canaries: string[]) {
  const decoded = [html];
  try { decoded.push(decodeURIComponent(html.replace(/%(?![0-9a-f]{2})/gi, '%25'))); } catch {}
  decoded.push(html.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))));
  for (const m of html.matchAll(/base64,([A-Za-z0-9+/=]+)/g)) decoded.push(Buffer.from(m[1], 'base64').toString('latin1'));
  for (const c of canaries) {
    for (const d of decoded) assert.ok(!d.toLowerCase().includes(c.toLowerCase()), `canary leaked: ${c}`);
  }
}

export function present(html: string, ...canaries: string[]) {
  for (const c of canaries) assert.ok(html.includes(c), `public text missing: ${c}`);
}
