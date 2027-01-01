import { FileView, MarkdownView, Plugin, getAllTags, getLanguage } from "obsidian";
import { registerInline } from "./inline";
import { PrivateNotes, defaults, modes, readSettings, type Mode } from "./policy";
import { LensSettings } from "./settings";

const paneClasses = [
  "pl-veiled", "pl-panel", "pl-headings", "pl-clear", "pl-hover", "pl-double",
  "pl-live", "pl-caret", "pl-on-hover", "pl-show-marked",
];
const explorerRows = ".nav-folder-title[data-path], .nav-file-title[data-path]";

export default class PrivacyLens extends Plugin {
  readonly zh = getLanguage().startsWith("zh");
  override settings = defaults;
  private mode: Mode = defaults.startup;
  private rules = new PrivateNotes(defaults);
  private buttons = new Map<Mode, HTMLElement>();
  private lastInput = Date.now();
  private idle = false;
  private stopped = false;
  private documents = new Map<Document, () => void>();
  private explorers = new Map<HTMLElement, MutationObserver>();

  override async onload() {
    this.stopped = false;
    this.settings = readSettings(await this.loadData());
    this.rules = new PrivateNotes(this.settings);
    this.mode = this.settings.startup;
    this.addSettingTab(new LensSettings(this));
    for (const key of Object.keys(modes) as Mode[]) {
      const item = modes[key];
      const label = this.zh ? item.zh : item.en;
      const choose = () => this.select(key);
      const button = this.addRibbonIcon(item.icon, label, choose);
      button.classList.add("pl-button");
      this.buttons.set(key, button);
      this.addCommand({ id: "mode-" + key, name: label, callback: choose });
    }

    registerInline(this, this.zh, () => {
      if (this.mode === "clear") this.select("private");
    });

    const { workspace, metadataCache, vault } = this.app;
    const refresh = () => this.refresh();
    this.registerEvent(workspace.on("active-leaf-change", refresh));
    this.registerEvent(workspace.on("file-open", refresh));
    this.registerEvent(workspace.on("layout-change", refresh));
    this.registerEvent(workspace.on("window-open", (_, win) => {
      this.trackDocument(win.document);
      this.refresh();
    }));
    this.registerEvent(workspace.on("window-close", (_, win) => {
      this.documents.get(win.document)?.();
      this.documents.delete(win.document);
    }));
    this.registerEvent(vault.on("rename", refresh));
    this.registerEvent(metadataCache.on("changed", file => {
      if (this.mode !== "private") return;
      workspace.iterateAllLeaves(({ view }) => {
        if (view instanceof MarkdownView && view.file === file) {
          view.containerEl.classList.toggle("pl-veiled", this.isPrivate(view));
        }
      });
    }));
    this.registerEvent(metadataCache.on("resolved", refresh));
    this.registerInterval(window.setInterval(() => {
      const limit = this.settings.seconds;
      if (limit > 0 && !this.idle && Date.now() - this.lastInput >= limit * 1000) {
        // A resting pointer or insertion point must not defeat the idle timer.
        this.select("all", true);
      }
    }, 1000));
    workspace.onLayoutReady(refresh);
  }

  async changeSettings(input: unknown) {
    this.settings = readSettings(input);
    this.rules = new PrivateNotes(this.settings);
    this.refresh();
    await this.saveData(this.settings);
  }

  private select(mode: Mode, idle = false) {
    this.idle = idle;
    this.lastInput = Date.now();
    this.mode = mode;
    this.app.workspace.iterateAllLeaves(({ view }) => {
      const root = view.containerEl;
      root.classList.remove("pl-show-marked");
      root.querySelectorAll(".pl-revealed").forEach(el => el.classList.remove("pl-revealed"));
    });
    this.refresh();
  }

  private trackDocument(doc: Document) {
    if (this.documents.has(doc)) return;
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    const ping = () => {
      this.lastInput = Date.now();
      if (this.idle) {
        this.idle = false;
        this.refresh();
      }
    };
    for (const event of events) doc.addEventListener(event, ping, { capture: true, passive: true });
    this.documents.set(doc, () => {
      for (const event of events) doc.removeEventListener(event, ping, true);
      doc.body.classList.remove("pl-hide-tabs", "pl-tab-hover");
      doc.body.setCssProps({ "--pl-blur": "", "--pl-local": "", "--pl-duration": "" });
    });
  }

  private isPrivate(view: FileView): boolean {
    const file = view.file;
    if (!file) return false;
    const cache = view instanceof MarkdownView ? this.app.metadataCache.getFileCache(file) : null;
    return this.rules.matches(file.path, cache ? getAllTags(cache) : null);
  }

  private markExplorerRows(root: HTMLElement) {
    for (const row of root.querySelectorAll<HTMLElement>(explorerRows)) {
      row.classList.toggle("pl-private-path", this.mode === "private" && this.rules.inFolder(row.dataset.path ?? ""));
    }
  }

  private refresh() {
    if (this.stopped) return;
    const { workspace } = this.app;
    const { mode, settings } = this;
    const hidePanels = mode === "all" || mode === "headings";
    this.trackDocument(workspace.containerEl.ownerDocument);
    for (const [key, button] of this.buttons) {
      button.setAttribute("aria-pressed", String(key === mode));
    }

    const activeExplorers = new Set<HTMLElement>();
    workspace.iterateAllLeaves(({ view }) => {
      const el = view.containerEl;
      this.trackDocument(el.ownerDocument);
      const markdown = view instanceof MarkdownView;
      const hide = (mode === "private" && view instanceof FileView && this.isPrivate(view))
        || mode === "all" || (mode === "headings" && !markdown);
      el.classList.toggle("pl-veiled", hide);
      el.classList.toggle("pl-panel", !markdown && hide);
      el.classList.toggle("pl-headings", mode === "headings" && markdown);
      el.classList.toggle("pl-clear", mode === "clear");
      el.classList.toggle("pl-hover", settings.gesture === "hover");
      el.classList.toggle("pl-double", settings.gesture === "double");
      el.classList.toggle("pl-on-hover", settings.hover && !this.idle);
      el.classList.toggle("pl-caret", settings.caret && !this.idle);
      el.classList.toggle("pl-live", settings.live);
      if (view.getViewType() === "file-explorer" && settings.folders.trim() && mode === "private") {
        activeExplorers.add(el);
        this.markExplorerRows(el);
        if (!this.explorers.has(el)) {
          const watch = new MutationObserver(() => this.markExplorerRows(el));
          watch.observe(el, { childList: true, subtree: true, attributeFilter: ["data-path"] });
          this.explorers.set(el, watch);
        }
      }
    });
    for (const root of this.explorers.keys()) {
      if (!activeExplorers.has(root)) this.stopExplorer(root);
    }
    for (const doc of this.documents.keys()) {
      doc.body.classList.toggle("pl-hide-tabs", hidePanels);
      doc.body.classList.toggle("pl-tab-hover", settings.hover && !this.idle);
      doc.body.setCssProps({
        "--pl-blur": settings.strength + "px", "--pl-local": settings.maskStrength + "px",
        "--pl-duration": settings.duration + "ms",
      });
    }
  }

  private stopExplorer(root: HTMLElement) {
    this.explorers.get(root)?.disconnect();
    this.explorers.delete(root);
    root.querySelectorAll(".pl-private-path").forEach(el => el.classList.remove("pl-private-path"));
  }

  override onunload() {
    this.stopped = true;
    for (const root of this.explorers.keys()) this.stopExplorer(root);
    for (const dispose of this.documents.values()) dispose();
    this.documents.clear();
    this.buttons.clear();
    this.app.workspace.iterateAllLeaves(({ view }) => view.containerEl.classList.remove(...paneClasses));
  }
}
