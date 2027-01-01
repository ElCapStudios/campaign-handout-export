import { FileSystemAdapter, FuzzySuggestModal, MarkdownView, Modal, Notice, Platform, Plugin, PluginSettingTab, Setting, type App, type TFile, type TFolder } from 'obsidian';
import release from '../release.json';
import { createBook, type Made, type Scan } from './book.ts';
import { codeMatches } from './lock.ts';
import { prepareExport, redraw, type CanvasEnv, type Prepared } from './images.ts';
import { count } from './export.ts';
import { exportPath, previewHtml, readSettings, save, type Settings } from './session.ts';

// Electron is loaded only on a click on a computer. A phone does not have it.
declare const require: (name: 'electron') => { shell: { openPath(path: string): Promise<string> } };

const canvasEnv: CanvasEnv = {
  decode: (bytes) => createImageBitmap(bytes),
  canvas: (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
};

// One note, read and built in memory. A folder export can call this for each note.
async function prepareNote(app: App, file: TFile): Promise<Prepared> {
  // Text typed a moment ago may not be in the file yet.
  const view = app.workspace.getActiveViewOfType(MarkdownView);
  if (view?.file?.path === file.path) await view.save();
  const bytes = new Uint8Array(await app.vault.readBinary(file));
  return prepareExport(bytes, async (target) => {
    const image = app.metadataCache.getFirstLinkpathDest(target, file.path);
    if (!image || !/^(?:png|jpe?g|webp)$/i.test(image.extension)) return null;
    return redraw(new Uint8Array(await app.vault.readBinary(image)), canvasEnv);
  });
}

const PRICE = 'EUR 7, one time, tax included';

// The removal report lives in these windows only.
function reportList(parent: HTMLElement, items: { line: number; type: string; text: string }[]) {
  const list = parent.createEl('ul', { cls: 'che-report' });
  for (const item of items) {
    const row = list.createEl('li');
    row.createEl('strong', { text: `Line ${item.line}: ${item.type}` });
    row.createEl('pre', { text: item.text });
  }
}

// A preview frame with an empty sandbox: no scripts, and no access to the app.
function previewFrame(parent: HTMLElement) {
  const frame = parent.createEl('iframe', { cls: 'che-preview' });
  frame.setAttribute('sandbox', '');
  return (html: string) => frame.setAttribute('srcdoc', previewHtml(html));
}

function buyLink(parent: HTMLElement) {
  if (release.paymentLink.startsWith('https://')) {
    parent.createEl('a', { text: 'Buy the unlock code', href: release.paymentLink });
  } else parent.createEl('p', { text: 'The payment link is not set in this build.' });
}

// What the window shows after a save.
function savedView(modal: Modal, what: string, path: string) {
  new Notice(`${what} saved: ${path}`);
  modal.contentEl.empty();
  modal.contentEl.createEl('p', { text: `${what} saved: ${path}` });
  const row = new Setting(modal.contentEl);
  const adapter = modal.app.vault.adapter;
  if (Platform.isDesktopApp && adapter instanceof FileSystemAdapter) {
    row.addButton((button) =>
      button.setButtonText('Open in browser').setCta().onClick(async () => {
        const error = await require('electron').shell.openPath(adapter.getFullPath(path));
        if (error) new Notice('The page could not be opened. It is in your vault.');
      }),
    );
  }
  row.addButton((button) => button.setButtonText('Close').onClick(() => modal.close()));
}

async function goToLine(app: App, file: TFile, line: number) {
  await app.workspace.getLeaf(false).openFile(file, { state: { mode: 'source' } });
  const view = app.workspace.getActiveViewOfType(MarkdownView);
  if (!view) return;
  const at = { line: line - 1, ch: 0 };
  view.editor.setCursor(at);
  view.editor.scrollIntoView({ from: at, to: at }, true);
  view.editor.focus();
}

// The warning about an older file, and the button that saves.
function saveRow(app: App, parent: HTMLElement, o: {
  folder: string;
  name: () => string;
  // The bytes to save, or null while there is nothing that may be saved.
  html: () => string | null;
  label: (found: boolean) => string;
  done: (path: string) => void;
}) {
  // The path that the window has said it will replace.
  let replace: string | null = null;
  let button: { setButtonText(t: string): unknown; setDisabled(d: boolean): unknown } | null = null;
  // This part stays in sight while the window scrolls.
  const foot = parent.createDiv({ cls: 'che-actions' });
  const warning = foot.createEl('p', { cls: 'che-warning' });
  const reason = foot.createEl('p', { cls: 'che-warning' });

  const check = async () => {
    const path = exportPath(o.folder, o.name());
    const found = path !== null && (await app.vault.adapter.exists(path));
    if (path !== exportPath(o.folder, o.name())) return;
    replace = found ? path : null;
    warning.setText(found ? `${path} is there already. It will be replaced.` : '');
    button?.setButtonText(o.label(found));
  };

  const confirm = async () => {
    const path = exportPath(o.folder, o.name());
    const html = o.html();
    if (html === null) return;
    if (path === null) {
      new Notice('Use another page name, or another folder in the settings.');
      return;
    }
    if ((await save(app.vault.adapter, path, html, replace)) === 'exists') {
      await check();
      return;
    }
    o.done(path);
  };

  new Setting(foot).addButton((b) => {
    button = b;
    b.setButtonText(o.label(false))
      .setCta()
      .onClick(() => confirm().catch(() => void new Notice('Export failed. No page was saved.')));
  });
  void check();
  return {
    check,
    // `why` says why the button is off, and is empty while it is on.
    enable: (why: string) => {
      button?.setDisabled(!!why);
      reason.setText(why);
    },
  };
}

class ExportModal extends Modal {
  file: TFile;
  prepared: Prepared;
  folder: string;

  constructor(app: App, file: TFile, prepared: Prepared, folder: string) {
    super(app);
    this.file = file;
    this.prepared = prepared;
    this.folder = folder;
  }

  onOpen() {
    const { contentEl, prepared } = this;
    this.modalEl.addClass('che-export');
    this.setTitle('Export for players');
    if (!prepared.ok) {
      const { line, message } = prepared.stop;
      contentEl.createEl('p', { text: `The export stopped. No file was written.` });
      contentEl.createEl('p', { text: message });
      new Setting(contentEl).addButton((button) =>
        button.setButtonText(`Go to line ${line}`).setCta().onClick(() => {
          this.close();
          return goToLine(this.app, this.file, line);
        }),
      );
      return;
    }

    previewFrame(contentEl)(prepared.page(this.file.basename).html);

    contentEl.createEl('h3', { text: `Removal report: ${count(prepared.report.length)}` });
    reportList(contentEl, prepared.report);
    this.confirmRow(prepared);
  }

  confirmRow(prepared: Extract<Prepared, { ok: true }>) {
    let name = this.file.basename;
    let row: ReturnType<typeof saveRow> | null = null;
    new Setting(this.contentEl).setName('Page name').addText((text) =>
      text.setValue(name).onChange((value) => {
        name = value;
        return row?.check();
      }),
    );
    row = saveRow(this.app, this.contentEl, {
      folder: this.folder,
      name: () => name,
      html: () => prepared.page(name).html,
      label: (found) => (found ? 'Replace older page' : 'Save page'),
      done: (path) => savedView(this, 'Page', path),
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

type Book = ReturnType<typeof createBook>;

class FolderPicker extends FuzzySuggestModal<TFolder> {
  pick: (folder: TFolder) => void;

  constructor(app: App, pick: (folder: TFolder) => void) {
    super(app);
    this.pick = pick;
    this.setPlaceholder('Folder to export');
  }

  getItems() {
    return this.app.vault.getAllLoadedFiles().filter((f): f is TFolder => 'children' in f);
  }

  getItemText(folder: TFolder) {
    return folder.path;
  }

  onChooseItem(folder: TFolder) {
    this.pick(folder);
  }
}

// The one window for a whole folder. The ticks are not saved.
class BookModal extends Modal {
  book: Book;
  title: string;
  folder: string;
  unlocked: boolean;
  go: (path: string, line: number) => unknown;
  included: Set<string>;
  // Only the last change is drawn.
  turn = 0;

  constructor(app: App, book: Book, title: string, folder: string, unlocked: boolean, go: BookModal['go']) {
    super(app);
    this.book = book;
    this.title = title;
    this.folder = folder;
    this.unlocked = unlocked;
    this.go = go;
    this.included = new Set(book.notes.filter((n) => !n.reason).map((n) => n.path));
  }

  onOpen() {
    this.modalEl.addClass('che-export');
    this.setTitle('Export player book');
    void this.refresh();
  }

  async refresh() {
    const turn = ++this.turn;
    this.contentEl.empty();
    this.contentEl.createEl('p', { text: 'Reading the notes...' });
    try {
      const scan = await this.book.scan(this.included);
      // Without the code only the first note is built, for the preview.
      const made = await this.book.make(this.included, !this.unlocked);
      if (turn === this.turn) this.draw(scan, made);
    } catch {
      // Error text can hold note text or paths, so it is not shown or logged.
      if (turn !== this.turn) return;
      this.contentEl.empty();
      this.contentEl.createEl('p', { text: 'A note or image could not be read. No file was written.' });
    }
  }

  tickRow(parent: HTMLElement, path: string, label: string, detail: string) {
    const row = parent.createEl('label', { cls: 'che-note' });
    const box = row.createEl('input', { type: 'checkbox' });
    box.checked = this.included.has(path);
    box.onchange = () => {
      if (box.checked) this.included.add(path);
      else this.included.delete(path);
      void this.refresh();
    };
    row.createEl('span', { text: label });
    if (detail) row.createEl('small', { text: detail });
  }

  draw(scan: Scan, made: Made) {
    const { contentEl, book } = this;
    contentEl.empty();
    const out = book.notes.filter((n) => !this.included.has(n.path));
    contentEl.createEl('p', { text: `${scan.titles.length} notes in the book, ${out.length} left out, ${scan.stopped.length} stopped.` });

    contentEl.createEl('h3', { text: 'Titles in the book' });
    contentEl.createEl('p', { text: 'Each title is printed in the book. Check that none of them tells a secret.' });
    const titles = contentEl.createDiv({ cls: 'che-list' });
    for (const { path, title } of scan.titles) {
      const rel = book.notes.find((n) => n.path === path)!.rel;
      // The file name is shown only when the title is not the same.
      this.tickRow(titles, path, title, rel.split('/').pop() === title ? '' : rel);
    }

    if (out.length) {
      contentEl.createEl('h3', { text: 'Left out' });
      const list = contentEl.createDiv({ cls: 'che-list' });
      for (const note of out) this.tickRow(list, note.path, note.rel, note.reason ?? 'you removed the tick');
    }
    // The bytes of the last preview. Only these are saved.
    let html: string | null = null;
    let agreed = !scan.stopped.length;
    // Says why "Save book" is off, or turns it on. Set once the button is there.
    let sync = () => {};
    if (scan.stopped.length) {
      contentEl.createEl('h3', { text: 'Stopped' });
      const list = contentEl.createEl('ul');
      for (const { path, rel, stop } of scan.stopped) {
        const row = list.createEl('li', { text: `${rel}: ${stop.message} ` });
        row.createEl('button', { text: `Go to line ${stop.line}` }).onclick = () => {
          this.close();
          return this.go(path, stop.line);
        };
      }
      if (this.unlocked && made.ok) {
        const label = contentEl.createEl('label', { cls: 'che-note' });
        const box = label.createEl('input', { type: 'checkbox' });
        const many = scan.stopped.length;
        label.createEl('span', { text: many === 1 ? 'Leave out this note' : `Leave out these ${many} notes` });
        box.onchange = () => {
          agreed = box.checked;
          sync();
        };
      }
    }

    if (!this.unlocked) return this.drawLocked(made);
    if (!made.ok) {
      contentEl.createEl('p', { text: made.message });
      return;
    }

    let page = made.page(this.title);
    let row: ReturnType<typeof saveRow> | null = null;
    new Setting(contentEl).setName('Book title').addText((text) =>
      text.setValue(this.title).onChange((value) => {
        this.title = value;
        page = made.page(value);
        update();
        return row?.check();
      }),
    );
    const message = contentEl.createEl('p', { cls: 'che-warning' });
    const show = previewFrame(contentEl);

    const total = made.report.reduce((n, note) => n + note.items.length, 0);
    contentEl.createEl('h3', { text: `Removal report: ${count(total)}` });
    for (const note of made.report) {
      contentEl.createEl('h4', { text: note.rel });
      reportList(contentEl, note.items);
    }

    row = saveRow(this.app, contentEl, {
      folder: this.folder,
      name: () => this.title,
      html: () => (agreed ? html : null),
      label: () => 'Save book',
      done: (path) => {
        // A scan that is still running must not draw over this view.
        this.turn++;
        savedView(this, 'Book', path);
      },
    });
    const update = () => {
      html = page.ok ? page.html : null;
      message.setText(page.ok ? '' : page.message);
      show(page.ok ? page.html : '');
      sync();
    };
    sync = () => row?.enable(html === null ? 'Save book is off: see the message above.' : agreed ? '' : 'Save book is off: tick the box under "Stopped" first.');
    update();
  }

  drawLocked(sample: Made) {
    const { contentEl } = this;
    contentEl.createEl('p', { text: 'Saving a player book is the paid part.' });
    contentEl.createEl('p', { text: PRICE });
    buyLink(contentEl);
    contentEl.createEl('p', { text: 'Enter the code in the plugin settings, then run the command again.' });
    const page = sample.ok ? sample.page(this.title) : sample;
    if (!page.ok) {
      contentEl.createEl('p', { text: page.message });
      return;
    }
    contentEl.createEl('h3', { text: 'Preview: the title, the contents and the first note' });
    previewFrame(contentEl)(page.html);
  }

  onClose() {
    this.turn++;
    this.contentEl.empty();
  }
}

class ExportSettings extends PluginSettingTab {
  plugin: CampaignHandoutExport;

  constructor(app: App, plugin: CampaignHandoutExport) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName('Export folder')
      .setDesc('A folder in this vault. Leave empty for the top folder.')
      .addText((text) =>
        text.setValue(this.plugin.settings.folder).onChange((folder) => {
          this.plugin.settings = { ...this.plugin.settings, folder };
          return this.plugin.saveData(this.plugin.settings);
        }),
      );

    const area = this.containerEl.createDiv();
    // Without a saved code the box is there at once.
    if (!this.plugin.settings.code) return this.codeForm(area);
    void codeMatches(this.plugin.settings.code, release.codeHashes).then((unlocked) => {
      if (!unlocked) return this.codeForm(area);
      new Setting(area).setName('Unlocked').addButton((button) =>
        button.setButtonText('Enter another code').onClick(() => {
          area.empty();
          this.codeForm(area, false);
        }),
      );
    });
  }

  codeForm(area: HTMLElement, locked = true) {
    let code = '';
    new Setting(area)
      .setName('Unlock code')
      .setDesc(`For saving a player book. ${PRICE}. The code is checked on this device only.`)
      .addText((text) =>
        text.onChange((value) => {
          code = value;
        }),
      )
      .addButton((button) =>
        button.setButtonText('Unlock').onClick(async () => {
          if (!(await codeMatches(code, release.codeHashes))) {
            new Notice('This code does not match.');
            return;
          }
          this.plugin.settings = { ...this.plugin.settings, code: code.trim() };
          await this.plugin.saveData(this.plugin.settings);
          new Notice('Unlocked. You can now save a player book.');
          this.display();
        }),
      );
    if (locked) buyLink(area);
  }
}

export default class CampaignHandoutExport extends Plugin {
  settings: Settings = readSettings(null);

  async onload() {
    this.settings = readSettings(await this.loadData());
    this.addSettingTab(new ExportSettings(this.app, this));
    this.addCommand({
      id: 'export-note-for-players',
      name: 'Export note for players',
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (file?.extension !== 'md') return false;
        if (!checking) void this.exportNoteFile(file);
        return true;
      },
    });
    this.addCommand({
      id: 'export-folder-as-player-book',
      name: 'Export folder as player book',
      callback: () => new FolderPicker(this.app, (folder) => void this.exportFolder(folder)).open(),
    });
  }

  async exportFolder(folder: TFolder) {
    try {
      // Text typed a moment ago may not be in the file yet.
      await this.app.workspace.getActiveViewOfType(MarkdownView)?.save();
      const files = new Map(this.app.vault.getMarkdownFiles().map((f) => [f.path, f]));
      const find = (target: string, from: string) => this.app.metadataCache.getFirstLinkpathDest(target, from);
      // The top folder's name is the vault name, which never goes into a book.
      const top = folder.isRoot();
      const book = createBook(top ? '' : folder.path, [...files.keys()], {
        read: async (path) => new Uint8Array(await this.app.vault.readBinary(files.get(path)!)),
        resolve: (target, from) => find(target, from)?.path ?? null,
        image: async (target, from) => {
          const image = find(target, from);
          if (!image || !/^(?:png|jpe?g|webp)$/i.test(image.extension)) return null;
          return redraw(new Uint8Array(await this.app.vault.readBinary(image)), canvasEnv);
        },
      });
      const unlocked = await codeMatches(this.settings.code, release.codeHashes);
      const go = (path: string, line: number) => goToLine(this.app, files.get(path)!, line);
      new BookModal(this.app, book, top ? 'Player book' : folder.name, this.settings.folder, unlocked, go).open();
    } catch {
      new Notice('Export failed. No file was written.');
    }
  }

  async exportNoteFile(file: TFile) {
    try {
      const prepared = await prepareNote(this.app, file);
      new ExportModal(this.app, file, prepared, this.settings.folder).open();
    } catch {
      // Error text can hold note text or paths, so it is not shown or logged.
      new Notice('Export failed. No page was saved.');
    }
  }
}
