// Pictures: only a redrawn copy goes into the page, so no hidden file data stays.
// The canvas is behind CanvasEnv, so that all of this runs in Node.
import { exportNote, type ReportItem, type Stop } from './export.ts';

type Bitmap = { width: number; height: number; close?: () => void };
export type CanvasEnv = {
  decode(bytes: Blob): Promise<Bitmap>;
  canvas(width: number, height: number): {
    getContext(kind: '2d'): { drawImage(image: any, x: number, y: number): unknown } | null;
    toDataURL(type: string, quality?: number): string;
  };
};

// The type is read from the file's first bytes, not from its name.
export function imageType(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  return head.startsWith('RIFF') && head.slice(8) === 'WEBP' ? 'image/webp' : null;
}

// Returns null if the picture cannot be redrawn. The original bytes are never returned.
export async function redraw(bytes: Uint8Array, env: CanvasEnv): Promise<string | null> {
  const type = imageType(bytes);
  if (!type) return null;
  try {
    const bitmap = await env.decode(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
    const canvas = env.canvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    return canvas.toDataURL(type, 0.92);
  } catch {
    return null;
  }
}

export type LoadImage = (target: string) => Promise<string | null>;
export type Prepared =
  | { ok: false; stop: Stop }
  | { ok: true; report: ReportItem[]; page: (name: string) => { html: string } };

// Reads only the pictures that public text uses: the first pass asks for them.
export async function prepareExport(source: string | Uint8Array, load: LoadImage): Promise<Prepared> {
  const wanted = new Set<string>();
  const first = exportNote(source, '', (target) => void wanted.add(target));
  if (!first.ok) return first;
  const data = new Map<string, string>();
  for (const target of wanted) {
    const url = await load(target).catch(() => null);
    if (url) data.set(target, url);
  }
  const build = (name: string) => {
    const result = exportNote(source, name, (target) => data.get(target));
    if (!result.ok) throw new Error('the page changed between two passes');
    return result;
  };
  return { ok: true, report: build('').report, page: build };
}
