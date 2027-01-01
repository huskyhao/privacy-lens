import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Range } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type Editor, editorLivePreviewField, MarkdownView, Notice, type Plugin } from "obsidian";
import { findMasks, inProtectedBlock, planMasks, type MaskPlan } from "./mask";
import { maskReadingView } from "./reader";

const delimiter = Decoration.mark({ class: "pl-delimiter" });

function isLiteral(state: EditorState, pos: number): boolean {
  for (let node = syntaxTree(state).resolveInner(pos); ; ) {
    if (/codeblock|frontmatter|inline-code|math-block/i.test(node.name)) return true;
    if (!node.parent) return false;
    node = node.parent;
  }
}

function liveMasks(view: EditorView): DecorationSet {
  const { state } = view;
  if (!state.field(editorLivePreviewField, false)) return Decoration.none;
  const marks: Range<Decoration>[] = [];
  let last = -1;
  for (const range of view.visibleRanges) {
    for (let pos = range.from; pos <= range.to;) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (line.from === last || !line.text.includes("++")) continue;
      last = line.from;
      for (const span of findMasks(line.text)) {
        const from = line.from + span.from;
        const to = line.from + span.to;
        if (isLiteral(state, from + 1)) continue;
        const editing = state.selection.ranges.some(r => r.empty && r.head > from && r.head < to);
        if (!editing) marks.push(delimiter.range(from, from + 2));
        const mask = Decoration.mark({
          class: editing ? "pl-mask pl-editing" : "pl-mask",
          attributes: { "data-pl-id": "e" + from }
        });
        marks.push(mask.range(from + 2, to - 2));
        if (!editing) marks.push(delimiter.range(to - 2, to));
      }
    }
  }
  return Decoration.set(marks);
}

const inlineExtension = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  private readonly observer: MutationObserver;
  private readonly images = new Set<HTMLElement>();
  private pending = false;
  private destroyed = false;

  constructor(view: EditorView) {
    this.decorations = liveMasks(view);
    // Block widgets replace entire lines and don't inherit inline marks.
    // Embedded media can finish rendering after CodeMirror has drawn the row.
    this.observer = new MutationObserver(() => {
      if (!this.pending) this.updateImages(view);
    });
    this.observer.observe(view.contentDOM, { childList: true, subtree: true, characterData: true });
    this.scheduleImages(view);
  }

  // Enabling this extension or reusing an existing widget may not mutate the
  // DOM. Wait for the current CodeMirror transaction to finish drawing.
  private scheduleImages(view: EditorView): void {
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      if (this.destroyed) return;
      this.observer.takeRecords();
      this.updateImages(view);
    });
  }

  private updateImages(view: EditorView): void {
    const stale = new Set(this.images);
    if (view.state.field(editorLivePreviewField, false)) {
      for (const image of view.contentDOM.querySelectorAll<HTMLElement>("img, .image-embed")) {
        if (image.tagName === "IMG" && image.closest(".image-embed")) continue;
        if (image.parentElement?.closest(".pl-mask") || image.closest(".cm-content") !== view.contentDOM) continue;
        if (!this.images.has(image) && image.classList.contains("pl-mask")) continue;
        let pos: number;
        try {
          pos = view.posAtDOM(image);
        } catch {
          // A separately managed widget may be between mounts. Leave any
          // existing mask intact until the next render or until it detaches.
          if (view.contentDOM.contains(image)) stale.delete(image);
          continue;
        }
        const line = view.state.doc.lineAt(pos);
        if (!line.text.includes("![") || !line.text.includes("++") || isLiteral(view.state, pos)) continue;
        const spans = findMasks(line.text).filter(m => line.text.slice(m.from, m.to).includes("!["));
        // A widget at a line edge may have the whole row as its source range.
        const onlyImage = line.text.indexOf("![") === line.text.lastIndexOf("![");
        const hit = spans.find(m => onlyImage || (pos >= line.from + m.from && pos < line.from + m.to));
        if (!hit) continue;
        stale.delete(image);
        this.images.add(image);
        image.classList.add("pl-mask");
        image.dataset.plId = "e" + (line.from + hit.from);
      }
    }
    for (const image of stale) this.removeImage(image);
  }

  private removeImage(image: HTMLElement): void {
    image.classList.remove("pl-mask", "pl-revealed");
    delete image.dataset.plId;
    this.images.delete(image);
  }

  destroy(): void {
    this.destroyed = true;
    this.observer.disconnect();
    for (const image of this.images) this.removeImage(image);
  }

  update(update: ViewUpdate): void {
    const { state, startState } = update;
    const modeChanged = state.field(editorLivePreviewField, false) !== startState.field(editorLivePreviewField, false);
    if (update.docChanged || modeChanged) this.scheduleImages(update.view);
    if (update.docChanged || update.viewportChanged || update.selectionSet || modeChanged ||
      syntaxTree(startState) !== syntaxTree(state)) {
      this.decorations = liveMasks(update.view);
    }
  }
}, { decorations: plugin => plugin.decorations });

function maskAt(target: EventTarget | null): HTMLElement | null {
  return (target as Element | null)?.closest?.<HTMLElement>(".pl-mask[data-pl-id]") ?? null;
}

function reveal(event: MouseEvent): void {
  const source = maskAt(event.target);
  const id = source?.dataset.plId;
  const pane = source?.closest(".workspace-leaf-content");
  if (!source || !id || !/^[er]\d+$/.test(id) || !pane) return;
  const leaving = event.type === "mouseout";
  if (leaving && maskAt(event.relatedTarget)?.dataset.plId === id) return;
  if (!leaving && !pane.classList.contains(event.type === "dblclick" ? "pl-double" : "pl-hover")) return;
  const visible = !leaving && (event.type !== "dblclick" || !source.classList.contains("pl-revealed"));
  const container = source.closest(".cm-content") ?? pane;
  for (const fragment of container.querySelectorAll('[data-pl-id="' + id + '"]')) {
    fragment.classList.toggle("pl-revealed", visible);
  }
}

function selection(editor: Editor) {
  const from = editor.getCursor("from");
  const to = editor.getCursor("to");
  // Triple-clicking a paragraph often includes the next line's first column.
  const last = to.line > from.line && to.ch === 0 ? to.line - 1 : to.line;
  const rows: string[] = [];
  for (let line = from.line; line <= last; line++) rows.push(editor.getLine(line));
  const plan: MaskPlan = editor.listSelections().length > 1
    ? { action: "ambiguous" }
    : planMasks(rows, from.ch, last === to.line ? to.ch : rows[rows.length - 1].length);
  return { first: from.line, last, rows, plan };
}

export function registerInline(plugin: Plugin, zh: boolean, onMaskAdded: () => void): void {
  const { workspace } = plugin.app;
  plugin.registerEditorExtension(inlineExtension);
  plugin.registerMarkdownPostProcessor(maskReadingView);
  const documents = new WeakSet<Document>();
  function listen(doc: Document): void {
    if (documents.has(doc)) return;
    documents.add(doc);
    plugin.registerDomEvent(doc, "mouseover", reveal);
    plugin.registerDomEvent(doc, "mouseout", reveal);
    plugin.registerDomEvent(doc, "dblclick", reveal);
  }
  listen(activeDocument);
  workspace.iterateAllLeaves(leaf => listen(leaf.view.containerEl.ownerDocument));
  plugin.registerEvent(workspace.on("window-open", (_, win) => listen(win.document)));

  function reset(): void {
    workspace.iterateAllLeaves(leaf => {
      leaf.view.containerEl.classList.remove("pl-show-marked");
      leaf.view.containerEl.querySelectorAll(".pl-revealed").forEach(el => el.classList.remove("pl-revealed"));
    });
  }
  plugin.registerEvent(workspace.on("file-open", reset));
  plugin.register(reset);

  function apply(editor: Editor, snapshot = selection(editor)): void {
    const { plan, first, last, rows } = snapshot;
    if (plan.action === "empty") {
      new Notice(zh ? "请先选中文字，或把光标放在已隐藏的内容中。" : "Select text or place the cursor inside a mask.");
      return;
    }
    if (!("changes" in plan)) {
      new Notice(zh ? "请分别选择已隐藏和未隐藏的文字，避开代码和重叠标记。链接或图片请完整选中。" :
        "Select plain or hidden text separately. Include whole links and images and avoid overlapping markers.");
      return;
    }
    if (rows.some((row, i) => editor.getLine(first + i) !== row)) {
      new Notice(zh ? "内容有变动，请重新选择。" : "The text changed. Select it again.");
      return;
    }
    if (inProtectedBlock(i => editor.getLine(i), first, last)) {
      new Notice(zh ? "无法在属性或代码块中添加隐藏标记。" : "Masks are unavailable inside properties or code blocks.");
      return;
    }
    const changes = plan.changes.map(({ line, from, to, text }) => ({
      from: { line: first + line, ch: from }, to: { line: first + line, ch: to }, text
    }));
    const end = changes[changes.length - 1];
    editor.transaction({
      changes,
      selections: [{ from: { line: end.from.line, ch: end.from.ch + end.text.length } }]
    });
    if (plan.action === "hide") {
      workspace.getActiveViewOfType(MarkdownView)?.containerEl.classList.remove("pl-show-marked");
      onMaskAdded();
    }
  }

  plugin.registerEvent(workspace.on("editor-menu", (menu, editor) => {
    const snapshot = selection(editor);
    if (snapshot.plan.action === "empty") return;
    const remove = snapshot.plan.action === "unhide";
    const hideLabel = zh ? "隐藏选中文字" : "Hide selection";
    const showLabel = zh ? "取消隐藏" : "Unhide selection";
    menu.addItem(item => item.setTitle(remove ? showLabel : hideLabel)
      .setIcon(remove ? "eye" : "eye-off").onClick(() => apply(editor, snapshot)));
  }));
  plugin.addCommand({
    id: "toggle-selection-mask",
    name: zh ? "隐藏或取消隐藏选中文字" : "Toggle mask on selection",
    editorCallback: editor => apply(editor)
  });
  plugin.addCommand({
    id: "toggle-view-masks",
    name: zh ? "临时显示或隐藏本窗格的全部局部标记" : "Toggle all marked text in this view",
    checkCallback: checking => {
      const pane = workspace.getActiveViewOfType(MarkdownView)?.containerEl;
      if (!pane) return false;
      if (!checking) {
        if (pane.classList.contains("pl-clear")) onMaskAdded();
        else pane.classList.toggle("pl-show-marked");
      }
      return true;
    }
  });
}
