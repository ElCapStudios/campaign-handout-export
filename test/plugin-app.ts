// A small stand-in for the app, for the built plugin. This is not the app check.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CODE = 'TEST-CODE-not-a-real-one-1';
export const OLDER = 'TEST-CODE-not-a-real-one-0';
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const LINK = 'https://buy.stripe.com/TESTONLY';
export const root = fileURLToPath(new URL('..', import.meta.url));

const bundle = (await build({
  entryPoints: [join(root, 'src/main.ts')], bundle: true, format: 'cjs', write: false, external: ['obsidian', 'electron'], logLevel: 'silent',
  plugins: [{ name: 'test-release', setup: (b) => void b.onLoad({ filter: /release\.json$/ }, () => ({ contents: JSON.stringify({ codeHashes: [sha(OLDER), sha(CODE)], paymentLink: LINK }), loader: 'json' })) }],
})).outputFiles[0].text;

function el(tag: string, o: any = {}): any {
  const node: any = { tag, text: o.text ?? '', attrs: { ...(o.attr ?? {}), ...(o.href ? { href: o.href } : {}) }, type: o.type, children: [], checked: false, cls: o.cls };
  node.createEl = (t: string, opts?: object) => { const c = el(t, opts); node.children.push(c); return c; };
  node.createDiv = (opts?: object) => node.createEl('div', opts);
  node.empty = () => { node.children.length = 0; node.text = ''; };
  node.setText = (t: string) => { node.text = t; };
  node.setAttribute = (k: string, v: string) => { node.attrs[k] = v; };
  node.addClass = () => {};
  return node;
}
export const all = (n: any): any[] => [n, ...n.children.flatMap(all)];
export const settle = () => new Promise((r) => setTimeout(r, 30));

export function load(sample: Record<string, string>, o: { desktop?: boolean; saved?: unknown; files?: Record<string, string>; folder?: string } = {}) {
  const notes = { ...sample };
  const state = { commands: [] as any[], modal: null as any, suggest: null as any, tab: null as any, notices: [] as string[], saved: o.saved ?? null as any, files: new Map(Object.entries(o.files ?? {})), reads: notes, opened: [] as string[], cursor: null as any, openedFile: '' };
  class Plugin {
    app: any;
    constructor(app: any) { this.app = app; }
    addCommand(c: any) { state.commands.push(c); }
    addSettingTab(t: any) { state.tab = t; }
    loadData() { return Promise.resolve(state.saved); }
    saveData(d: any) { state.saved = structuredClone(d); return Promise.resolve(); }
  }
  class Modal {
    app: any;
    contentEl = el('div');
    modalEl = el('div');
    constructor(app: any) { this.app = app; }
    setTitle() {}
    open() { state.modal = this; (this as any).onOpen(); }
    close() { state.modal = null; }
  }
  class FuzzySuggestModal {
    app: any;
    constructor(app: any) { this.app = app; }
    setPlaceholder() {}
    open() { state.suggest = this; }
  }
  class PluginSettingTab {
    containerEl = el('div');
    constructor(_app: any, _plugin: any) {}
  }
  class Setting {
    row: any;
    constructor(parent: any) { this.row = parent.createDiv(); }
    setName(t: string) { this.row.createEl('label', { text: t }); return this; }
    setDesc() { return this; }
    addText(build: (c: any) => void) {
      const input = this.row.createEl('input');
      const c: any = { setValue: (v: string) => { input.attrs.value = v; return c; }, onChange: (f: any) => { input.change = f; return c; }, setPlaceholder: () => c };
      build(c);
      return this;
    }
    addButton(build: (c: any) => void) {
      const button = this.row.createEl('button');
      const c: any = {
        setButtonText: (t: string) => { button.text = t; return c; }, setCta: () => c,
        setDisabled: (d: boolean) => { button.disabled = d; return c; }, onClick: (f: any) => { button.click = f; return c; },
      };
      build(c);
      return this;
    }
  }
  class MarkdownView {
    editor = { setCursor: (p: any) => { state.cursor = p; }, scrollIntoView() {}, focus() {} };
    save() { return Promise.resolve(); }
  }
  class FileSystemAdapter {
    exists = async (p: string) => state.files.has(p);
    mkdir = async (p: string) => void state.files.set(p, '');
    write = async (p: string, d: string) => void state.files.set(p, d);
    getFullPath = (p: string) => `/vault/${p}`;
  }
  const electron = { shell: { openPath: async (p: string) => (state.opened.push(p), '') } };
  class Notice { constructor(t: string) { state.notices.push(t); } }
  const stub = { Plugin, Modal, Setting, MarkdownView, Notice, PluginSettingTab, FuzzySuggestModal, FileSystemAdapter, Platform: { isDesktopApp: o.desktop ?? true } };
  const module = { exports: {} as any };
  new Function('require', 'module', 'exports', bundle)((name: string) => (name === 'electron' ? electron : stub), module, module.exports);

  const file = (path: string) => ({ path, basename: path.split('/').pop()!.replace(/\.[^.]*$/, ''), extension: path.split('.').pop()! });
  const folder = { path: o.folder ?? 'Campaign', name: o.folder ?? 'Campaign', children: [], isRoot: () => false };
  const app = {
    workspace: {
      getActiveFile: () => null,
      getActiveViewOfType: () => (state.openedFile ? new MarkdownView() : null),
      getLeaf: () => ({ openFile: async (f: any) => { state.openedFile = f.path; } }),
    },
    metadataCache: { getFirstLinkpathDest: (t: string) => { const p = Object.keys(notes).find((k) => k.endsWith(`/${t}.md`) || k.endsWith(`/${t}`)); return p ? file(p) : null; } },
    vault: {
      getAllLoadedFiles: () => [folder, file('Campaign/a.md')],
      getMarkdownFiles: () => Object.keys(notes).filter((p) => p.endsWith('.md')).map(file),
      readBinary: async (f: any) => {
        if (notes[f.path] === 'UNREADABLE') throw new Error('CANARY-error');
        return new TextEncoder().encode(notes[f.path]).buffer;
      },
      adapter: new FileSystemAdapter(),
    },
  };
  const plugin = new module.exports.default(app);
  const nodes = () => all(state.modal.contentEl);
  const open = async () => {
    await plugin.onload();
    const command = state.commands.find((c) => c.name === 'Export folder as player book')!;
    command.callback();
    assert.deepEqual(state.suggest.getItems().map((f: any) => state.suggest.getItemText(f)), [folder.path]);
    state.suggest.onChooseItem(folder);
    await settle();
  };
  const text = () => nodes().map((n) => n.text).join('\n');
  const button = () => nodes().find((n) => n.text === 'Save book');
  const frame = () => nodes().find((n) => n.tag === 'iframe');
  const box = (label: string) => {
    const row = nodes().find((n) => n.tag === 'label' && n.children.some((c: any) => c.text === label))!;
    return row.children.find((c: any) => c.type === 'checkbox');
  };
  const tick = async (label: string, on: boolean) => { const b = box(label); b.checked = on; b.onchange(); await settle(); };
  const save = async () => { await button().click(); await settle(); };
  return { state, plugin, open, nodes, text, button, frame, tick, save, box };
}

