// The public "obsidian" package only provides types. Supply the small runtime
// surface used by the release bundle, without opening a real vault.
import { StateField } from "@codemirror/state";

export class Events {
  private listeners = new Map<string, Set<(...args: unknown[]) => unknown>>();
  on(event: string, callback: (...args: unknown[]) => unknown) {
    const list = this.listeners.get(event) ?? new Set();
    list.add(callback);
    this.listeners.set(event, list);
    return () => list.delete(callback);
  }
  trigger(event: string, ...args: unknown[]) {
    this.listeners.get(event)?.forEach(listener => listener(...args));
  }
}

export const getLanguage = () => "en";
export const getAllTags = cache => cache.tags?.map(t => t.tag) ?? [];
export const editorLivePreviewField = StateField.define<boolean>({
  create: () => true,
  update: value => value,
});
export class PluginSettingTab {}
export class Notice {
  static latest = "";
  constructor(message: string) { Notice.latest = message; }
}
export class TFile {
  constructor(public path: string) {}
}
export class FileView {
  containerEl = document.createElement("div");
  constructor(public file: TFile) {
    this.containerEl.className = "workspace-leaf-content";
    document.body.append(this.containerEl);
  }
}
export class MarkdownView extends FileView {
  getViewType() { return "markdown"; }
}
export class Plugin {
  ribbon = [];
  commands = new Map();
  extensions = [];
  processors = [];
  cleanup = [];
  constructor(public app, public manifest) {}
  loadData() { return Promise.resolve({}); }
  saveData(data) { this.savedData = structuredClone(data); return Promise.resolve(); }
  addSettingTab(tab) { this.settingsTab = tab; }
  addRibbonIcon(icon, label, click) {
    const el = document.createElement("button");
    el.addEventListener("click", click);
    this.ribbon.push({ icon, label, el });
    return el;
  }
  addCommand(command) { this.commands.set(command.id, command); }
  registerMarkdownPostProcessor(cb) { this.processors.push(cb); }
  registerEditorExtension(extension) { this.extensions.push(extension); }
  register(fn) { this.cleanup.push(fn); }
  registerEvent(unsubscribe) { this.register(unsubscribe); }
  registerInterval(id) { this.register(() => window.clearInterval(id)); }
  registerDomEvent(target, type, fn, options) {
    target.addEventListener(type, fn, options);
    this.register(() => target.removeEventListener(type, fn, options));
  }
  unload() {
    this.onunload?.();
    this.cleanup.splice(0).reverse().forEach(fn => fn());
  }
}
