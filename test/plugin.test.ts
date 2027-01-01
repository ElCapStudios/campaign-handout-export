// The built plugin, run with a small stand-in for the app. This is not the app check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

type Fake = { tag: string; text: string; attrs: Record<string, string>; children: Fake[]; click?: () => unknown; change?: (v: string) => unknown };

function el(tag: string, o: { text?: string; cls?: string } = {}): any {
  const node: any = { tag, text: o.text ?? '', attrs: {}, children: [] };
  node.createEl = (t: string, opts?: object) => { const c = el(t, opts); node.children.push(c); return c; };
  node.createDiv = (opts?: object) => node.createEl('div', opts);
  node.empty = () => { node.children.length = 0; node.text = ''; };
  node.setText = (t: string) => { node.text = t; };
  node.setAttribute = (k: string, v: string) => { node.attrs[k] = v; };
  node.addClass = () => {};
  return node;
}
const all = (n: Fake): Fake[] => [n, ...n.children.flatMap(all)];
const settle = () => new Promise((r) => setTimeout(r, 10));

function load(noteText: string, files: Record<string, string> = {}) {
  const code = buildSync({
    entryPoints: [fileURLToPath(new URL('../src/main.ts', import.meta.url))],
    bundle: true, format: 'cjs', write: false, external: ['obsidian', 'electron'], logLevel: 'silent',
  }).outputFiles[0].text;
  const state = { commands: [] as any[], modal: null as any, notices: [] as string[], cursor: null as any, files: new Map(Object.entries(files)) };
  class Plugin {
    app: any;
    constructor(app: any) { this.app = app; }
    addCommand(c: any) { state.commands.push(c); }
    addSettingTab() {}
    loadData() { return Promise.resolve(null); }
    saveData() { return Promise.resolve(); }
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
  class Setting {
    row: any;
    constructor(parent: any) { this.row = parent.createDiv(); }
    setName(t: string) { this.row.createEl('label', { text: t }); return this; }
    setDesc() { return this; }
    addText(build: (c: any) => void) {
      const input = this.row.createEl('input');
      const c: any = { setValue: (v: string) => { input.attrs.value = v; return c; }, onChange: (f: any) => { input.change = f; return c; } };
      build(c);
      return this;
    }
    addButton(build: (c: any) => void) {
      const button = this.row.createEl('button');
      const c: any = {
        setButtonText: (t: string) => { button.text = t; return c; }, setCta: () => c,
        setDisabled: () => c, onClick: (f: any) => { button.click = f; return c; },
      };
      build(c);
      return this;
    }
  }
  class MarkdownView {
    file: any;
    editor = { setCursor: (p: any) => { state.cursor = p; }, scrollIntoView() {}, focus() {} };
    save() { return Promise.resolve(); }
  }
  class Notice { constructor(t: string) { state.notices.push(t); } }
  const stub = { Plugin, Modal, Setting, MarkdownView, Notice, PluginSettingTab: class {}, FuzzySuggestModal: class {}, Platform: { isDesktopApp: false } };
  const module = { exports: {} as any };
  new Function('require', 'module', 'exports', code)(() => stub, module, module.exports);

  const file = { path: 'DM/Session 1.md', basename: 'Session 1', extension: 'md' };
  const view = new MarkdownView();
  view.file = file;
  const app = {
    workspace: {
      getActiveFile: () => file,
      getActiveViewOfType: () => view,
      getLeaf: () => ({ openFile: async () => {} }),
    },
    metadataCache: { getFirstLinkpathDest: () => null },
    vault: {
      readBinary: async () => new TextEncoder().encode(noteText).buffer,
      adapter: {
        exists: async (p: string) => state.files.has(p),
        mkdir: async (p: string) => void state.files.set(p, ''),
        write: async (p: string, d: string) => void state.files.set(p, d),
      },
    },
  };
  const plugin = new module.exports.default(app);
  const run = async () => {
    await plugin.onload();
    assert.equal(state.commands.length, 2);
    assert.equal(state.commands[0].name, 'Export note for players');
    assert.equal(state.commands[0].checkCallback(true), true);
    state.commands[0].checkCallback(false);
    await settle();
  };
  const nodes = () => all(state.modal.contentEl);
  return { state, run, nodes };
}

test('R2, R3: the window shows the page and report, and writes only on confirm', async () => {
  const p = load('PUBLIC\n%% CANARY %%\n');
  await p.run();
  assert.equal(p.state.files.size, 0);
  const frame = p.nodes().find((n) => n.tag === 'iframe')!;
  assert.equal(frame.attrs.sandbox, '');
  assert.ok(frame.attrs.srcdoc.includes('PUBLIC') && !frame.attrs.srcdoc.includes('CANARY'));
  assert.ok(p.nodes().some((n) => n.text.includes('CANARY')), 'the report is in the window');
  await p.nodes().find((n) => n.text === 'Save page')!.click!();
  await settle();
  assert.deepEqual([...p.state.files.keys()], ['Player pages', 'Player pages/Session 1.html']);
  assert.ok(!p.state.files.get('Player pages/Session 1.html')!.includes('CANARY'));
  assert.ok(!p.state.notices.join().includes('CANARY'));
});

test('an older page is replaced only after the button says so', async () => {
  const p = load('PUBLIC\n', { 'Player pages': '', 'Player pages/Session 1.html': 'OLD' });
  await p.run();
  await p.nodes().find((n) => n.text === 'Replace older page')!.click!();
  await settle();
  assert.match(p.state.files.get('Player pages/Session 1.html')!, /PUBLIC/);
});

test('a name change that hits an older page asks again', async () => {
  const p = load('PUBLIC\n', { 'Player pages/Old.html': 'OLD' });
  await p.run();
  const input = p.nodes().find((n) => n.tag === 'input')!;
  await input.change!('Old');
  await settle();
  assert.ok(p.nodes().some((n) => n.text === 'Replace older page'));
  assert.equal(p.state.files.get('Player pages/Old.html'), 'OLD');
});

test('a stop shows the line, writes nothing and goes to the line', async () => {
  const p = load('PUBLIC\n%%secret%%\nCANARY\n', { 'Player pages/Session 1.html': 'OLD' });
  await p.run();
  assert.ok(p.nodes().some((n) => n.text.includes('line 2:')));
  assert.ok(!p.nodes().some((n) => n.text.includes('CANARY') || n.tag === 'iframe'));
  await p.nodes().find((n) => n.text === 'Go to line 2')!.click!();
  await settle();
  assert.deepEqual(p.state.cursor, { line: 1, ch: 0 });
  assert.equal(p.state.files.get('Player pages/Session 1.html'), 'OLD');
});
