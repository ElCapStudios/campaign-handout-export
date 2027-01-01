// Where a page may be saved, and what the preview shows. No app code here.
export type Files = {
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<unknown>;
  write(path: string, data: string): Promise<unknown>;
};
export type Settings = { folder: string; code?: string };

export const DEFAULT_FOLDER = 'Player pages';

// Only the folder name is kept. No note text ever goes into the settings.
export function readSettings(saved: unknown): Settings {
  const { folder, code } = (saved ?? {}) as Partial<Settings>;
  const settings: Settings = { folder: typeof folder === 'string' ? folder : DEFAULT_FOLDER };
  if (typeof code === 'string') settings.code = code;
  return settings;
}

const BAD_NAME = /[/\\:*?"<>|\p{Cc}]/u;

// The vault path of the page, or null if the name or folder is not usable.
export function exportPath(folder: string, name: string): string | null {
  if (!name.trim() || name.startsWith('.') || /[. ]$/.test(name) || BAD_NAME.test(name)) return null;
  const parts = folder.replace(/\\/g, '/').split('/').filter(Boolean);
  // A name that starts with a dot would reach the app's own folders, or leave the vault.
  if (parts.some((p) => p.startsWith('.') || BAD_NAME.test(p))) return null;
  return [...parts, `${name}.html`].join('/');
}

// Writes the page. An existing file is replaced only if `replace` names that file.
export async function save(files: Files, path: string, html: string, replace: string | null): Promise<'saved' | 'exists'> {
  if (replace !== path && (await files.exists(path))) return 'exists';
  const parts = path.split('/').slice(0, -1);
  for (let n = 1; n <= parts.length; n++) {
    const folder = parts.slice(0, n).join('/');
    if (!(await files.exists(folder))) await files.mkdir(folder);
  }
  await files.write(path, html);
  return 'saved';
}

// A sandbox does not stop a link from loading a website inside the preview frame.
// Note text is escaped, so only a real link matches.
export const previewHtml = (html: string) => html.replace(/<a href=/g, '<a data-href=');
