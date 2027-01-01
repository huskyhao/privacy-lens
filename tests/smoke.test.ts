import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { EditorState, type Text } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { JSDOM } from "jsdom";
import type { EditorPosition, EditorTransaction } from "obsidian";
import { editorLivePreviewField, Events, MarkdownView, Notice, TFile } from "./host";

function loadBundle() {
  // Load the exact CommonJS asset installed by a user. Only Obsidian itself
  // is substituted. In particular the CodeMirror classes are the real ones.
  const hook = registerHooks({
    resolve(specifier, context, next) {
      return specifier === "obsidian"
        ? { shortCircuit: true, url: pathToFileURL(require.resolve("./host")).href }
        : next(specifier, context);
    },
  });
  try {
    return require("../main.js").default;
  } finally {
    hook.deregister();
  }
}

function editorAdapter(cm: EditorView) {
  const offset = (doc: Text, p: EditorPosition) => doc.line(p.line + 1).from + p.ch;
  const pos = (offset: number) => {
    const line = cm.state.doc.lineAt(offset);
    return { line: line.number - 1, ch: offset - line.from };
  };
  return {
    getCursor: (key = "head") => pos(cm.state.selection.main[key]),
    getLine: i => cm.state.doc.line(i + 1).text,
    listSelections: () => cm.state.selection.ranges.map(s => ({
      anchor: pos(s.anchor), head: pos(s.head),
    })),
    transaction({ changes, selections }: EditorTransaction) {
      const { doc } = cm.state;
      const changeSet = cm.state.changes(changes.map(({ from, to = from, text }) => ({
        from: offset(doc, from), to: offset(doc, to), insert: text,
      })));
      const after = changeSet.apply(doc);
      const [range] = selections;
      cm.dispatch({
        changes: changeSet,
        selection: { anchor: offset(after, range.from), head: offset(after, range.to ?? range.from) },
      });
    },
  };
}

function contextMenu(workspace: Events, editor: ReturnType<typeof editorAdapter>) {
  const items = [];
  workspace.trigger("editor-menu", {
    addItem(populate) {
      const item = {
        setTitle(label) { this.label = label; return this; },
        setIcon() { return this; },
        onClick(action) { this.click = action; return this; },
      };
      populate(item);
      items.push(item);
    },
  }, editor);
  return items;
}

test("release bundle in a synthetic vault", async t => {
  const { window } = new JSDOM("<!doctype html><body></body>", { pretendToBeVisual: true });
  t.after(() => window.close());
  for (const key of ["window", "document", "Window", "Element", "HTMLElement", "Node",
    "NodeFilter", "MutationObserver", "DOMRect", "Text", "Range", "MouseEvent"]) {
    globalThis[key] = window[key];
  }
  globalThis.activeDocument = document;
  globalThis.createSpan = () => document.createElement("span");
  t.after(() => { delete globalThis.createSpan; });
  globalThis.activeWindow = window;
  window.HTMLElement.prototype.setCssProps = function(props) {
    for (const [key, value] of Object.entries(props)) this.style.setProperty(key, value);
  };
  window.Range.prototype.getClientRects = () => [];
  window.Range.prototype.getBoundingClientRect = () => new window.DOMRect();
  const stylesheet = document.createElement("style");
  stylesheet.textContent = readFileSync(require.resolve("../styles.css"), "utf8");
  document.head.append(stylesheet);
  const blurred = (el: Element) => {
    const filter = window.getComputedStyle(el).filter;
    // jsdom leaves var() unresolved. Follow the inherited override here.
    // tests/styles.html independently checks computed values in Chromium.
    const local = filter.match(/^var\(--pl-inner-filter,\s*(.*)\)$/);
    if (!local) return filter.startsWith("blur(");
    for (let node: Element | null = el; node; node = node.parentElement) {
      const value = window.getComputedStyle(node).getPropertyValue("--pl-inner-filter").trim();
      if (value === "initial") break;
      if (value) return value.startsWith("blur(");
    }
    return local[1].startsWith("blur(");
  };

  const Plugin = loadBundle();
  const publicNote = new MarkdownView(new TFile("Plan.md"));
  const diary = new MarkdownView(new TFile("Diary.md"));
  const explorer = document.createElement("div");
  explorer.className = "workspace-leaf-content";
  document.body.append(explorer);
  const leaves = [{ view: publicNote }, { view: diary },
    { view: { containerEl: explorer, getViewType: () => "file-explorer" } }];
  const workspace = Object.assign(new Events(), {
    containerEl: document.body,
    onLayoutReady: fn => fn(),
    iterateAllLeaves: fn => leaves.forEach(fn),
    getActiveViewOfType: () => publicNote,
    activeLeaf: leaves[0],
  });
  const tagged = new Set([diary.file]);
  const metadataCache = Object.assign(new Events(), {
    getFileCache: file => ({ tags: tagged.has(file) ? [{ tag: "#private" }] : [] }),
  });
  const plugin = new Plugin({ workspace, metadataCache, vault: new Events() }, require("../manifest.json"));
  const intervals = t.mock.method(window, "setInterval");
  await plugin.onload();
  const idleCheck = intervals.mock.calls.find(call => call.arguments[1] === 1000).arguments[0];
  intervals.mock.restore();
  t.after(() => { if (plugin.cleanup.length) plugin.unload(); });

  const root = publicNote.containerEl;
  await t.test("private folders redraw immediately, stop at path boundaries, and persist", async () => {
    publicNote.file.path = "Projects/2027/Plan.md";
    const set = folders => plugin.settingsTab.setControlValue("folders", folders);
    await set("Proj");
    assert.ok(!root.matches(".pl-veiled"));
    await set("Projects");
    assert.ok(root.matches(".pl-veiled"));
    assert.equal(plugin.savedData.folders, "Projects");
    const row = document.createElement("div");
    row.className = "nav-file-title";
    row.dataset.path = publicNote.file.path;
    explorer.append(row);
    await Promise.resolve();
    assert.ok(row.matches(".pl-private-path"));
    await set("");
    assert.ok(!row.matches(".pl-private-path"));
    assert.ok(!root.matches(".pl-veiled"));
  });

  await t.test("a changed privacy tag hides or restores an open note", () => {
    tagged.add(publicNote.file);
    metadataCache.trigger("changed", publicNote.file);
    assert.ok(root.matches(".pl-veiled"));
    tagged.delete(publicNote.file);
    metadataCache.trigger("changed", publicNote.file);
    assert.ok(!root.matches(".pl-veiled"));
  });

  await t.test("ribbon switches all panes and honors the private tag", () => {
    const buttons = plugin.ribbon.map(item => item.el);
    assert.deepEqual(plugin.ribbon.map(item => item.icon), ["eye-closed", "eye-off", "glasses", "eye"]);
    const preview = document.createElement("div");
    preview.className = "markdown-reading-view";
    preview.innerHTML = '<div class="markdown-preview-section markdown-rendered"><div class="el-h2">Heading</div><div class="el-p">Body ++text++</div></div>';
    for (const process of plugin.processors) process(preview, {});
    const marked = preview.querySelector(".pl-mask");
    const heading = preview.querySelector(".el-h2");
    const body = preview.querySelector(".el-p");
    root.append(preview);
    buttons[0].click();
    assert.ok(blurred(heading) && blurred(body));
    assert.ok(!blurred(marked));
    assert.ok(root.matches(".pl-veiled") && diary.containerEl.matches(".pl-veiled"));
    assert.ok(explorer.matches(".pl-veiled.pl-panel"));
    buttons[1].click();
    assert.ok(!blurred(body) && blurred(marked));
    assert.ok(!root.matches(".pl-veiled") && diary.containerEl.matches(".pl-veiled"));
    assert.ok(!explorer.matches(".pl-panel"));
    buttons[2].click();
    assert.ok(!blurred(heading) && blurred(body));
    assert.ok(!blurred(marked));
    assert.ok(root.matches(".pl-headings") && diary.containerEl.matches(".pl-headings"));
    buttons[3].click();
    assert.ok(!blurred(heading) && !blurred(body));
    assert.ok(!blurred(marked));
    preview.remove();
    assert.ok(root.matches(".pl-clear") && diary.containerEl.matches(".pl-clear"));
    assert.ok(!root.matches(".pl-headings,.pl-veiled"));
  });

  await t.test("right-click and command work on a real CodeMirror 6 selection", t => {
    const original = "城市 北京 天气";
    const cm = new EditorView({
      parent: root,
      state: EditorState.create({
        doc: original, selection: { anchor: 5, head: 3 },
        extensions: [editorLivePreviewField, ...plugin.extensions],
      }),
    });
    t.after(() => cm.destroy());
    const editor = editorAdapter(cm);
    const [hide] = contextMenu(workspace, editor);
    assert.match(hide.label, /hide selection/i);
    hide.click();
    assert.equal(cm.state.doc.toString(), "城市 ++北京++ 天气");
    assert.ok(!root.matches(".pl-clear"), "hiding must exit reveal-all mode");
    assert.equal(root.querySelector(".pl-mask")?.textContent, "北京");
    assert.ok(blurred(root.querySelector(".pl-mask")));
    plugin.ribbon[3].el.click();
    assert.ok(!blurred(root.querySelector(".pl-mask")));
    plugin.ribbon[1].el.click();
    assert.ok(blurred(root.querySelector(".pl-mask")));
    cm.focus();
    cm.dispatch({ selection: { anchor: 6 } });
    assert.ok(!blurred(root.querySelector(".pl-mask")), "editing inside a mask reveals it");
    const [unhide] = contextMenu(workspace, editor);
    assert.match(unhide.label, /unhide/i);
    unhide.click();
    assert.equal(cm.state.doc.toString(), original);
    assert.equal(root.querySelector(".pl-mask"), null);
    const toggle = plugin.commands.get("toggle-selection-mask").editorCallback;
    cm.dispatch({ selection: { anchor: 3, head: 5 } });
    toggle(editor);
    assert.equal(cm.state.doc.toString(), "城市 ++北京++ 天气");
    cm.dispatch({ selection: { anchor: 3, head: 9 } });
    toggle(editor);
    assert.equal(cm.state.doc.toString(), original);
    const multi = "甲\n\n- 乙";
    cm.dispatch({ changes: { from: 0, to: original.length, insert: multi },
      selection: { anchor: 0, head: multi.length } });
    contextMenu(workspace, editor)[0].click();
    const hidden = "++甲++\n\n- ++乙++";
    assert.equal(cm.state.doc.toString(), hidden);
    cm.dispatch({ selection: { anchor: 0, head: hidden.length } });
    contextMenu(workspace, editor)[0].click();
    assert.equal(cm.state.doc.toString(), multi);
    cm.dispatch({ selection: { anchor: 0, head: 1 } });
    const [stale] = contextMenu(workspace, editor);
    cm.dispatch({ changes: { from: 0, to: 1, insert: "丙" } });
    stale.click();
    assert.equal(cm.state.doc.toString(), "丙\n\n- 乙");
    assert.match(Notice.latest, /changed/i);
  });

  await t.test("Live Preview masks a marked image widget but leaves its neighbor visible", async t => {
    class Picture extends WidgetType {
      toDOM() {
        const block = document.createElement("div");
        block.className = "cm-embed-block markdown-rendered";
        block.innerHTML = '<span class="image-embed internal-embed"><img></span>';
        return block;
      }
    }
    const secret = "++![[a.png]]++";
    const doc = secret + "\n![[b.png]]";
    const image = () => Decoration.replace({ widget: new Picture(), block: true });
    const images = EditorView.decorations.of(Decoration.set([
      image().range(0, secret.length),
      image().range(secret.length + 1, doc.length),
    ]));
    const cm = new EditorView({
      parent: root,
      state: EditorState.create({ doc, extensions: [editorLivePreviewField, ...plugin.extensions, images] }),
    });
    t.after(() => cm.destroy());
    await Promise.resolve();
    const [first, second] = cm.contentDOM.querySelectorAll("img");
    assert.ok(first.closest(".pl-mask"));
    assert.ok(blurred(first.closest(".pl-mask")));
    assert.equal(second.closest(".pl-mask"), null);
  });

  await t.test("reading view supports formatted fragments and skips code", async () => {
    const rendered = document.createElement("div");
    rendered.classList.add("markdown-rendered");
    rendered.innerHTML = "<p>open ++one <strong>two</strong>++</p><pre><code>++literal++</code></pre><p>++<img>++</p>";
    root.append(rendered);
    for (const process of plugin.processors) process(rendered, {});
    const masked = [...rendered.querySelectorAll(".pl-mask")].map(el => el.textContent).join("");
    assert.equal(masked, "one two");
    assert.equal(rendered.querySelector("strong")?.textContent, "two");
    assert.equal(rendered.querySelector("code .pl-mask"), null);
    assert.ok(rendered.querySelector("img.pl-mask"));
    const fragment = rendered.querySelector("strong .pl-mask");
    assert.ok(blurred(fragment));
    fragment.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    assert.equal(rendered.querySelectorAll(".pl-revealed").length, 2);
    assert.ok(!blurred(fragment));
    fragment.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    assert.equal(rendered.querySelector(".pl-revealed"), null);
    await plugin.settingsTab.setControlValue("gesture", "double");
    fragment.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    assert.equal(rendered.querySelector(".pl-revealed"), null);
    fragment.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    assert.equal(rendered.querySelectorAll(".pl-revealed").length, 2);
    const toggle = plugin.commands.get("toggle-view-masks").checkCallback;
    assert.equal(toggle(true), true);
    assert.ok(!root.matches(".pl-show-marked"));
    toggle(false);
    assert.ok(root.matches(".pl-show-marked") && !diary.containerEl.matches(".pl-show-marked"));
    assert.ok(!blurred(rendered.querySelector("img")));
    workspace.trigger("file-open", diary.file);
    assert.ok(!root.matches(".pl-show-marked"));
    assert.ok(blurred(rendered.querySelector("img")));
    assert.equal(rendered.querySelector(".pl-revealed"), null);
  });

  await t.test("idle mode hides text under the resting pointer and caret until input", async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    await plugin.settingsTab.setControlValue("seconds", 5);
    await plugin.settingsTab.setControlValue("caret", true);
    plugin.commands.get("mode-clear").callback();
    now += 4000;
    idleCheck();
    assert.ok(root.matches(".pl-clear.pl-on-hover.pl-caret"));
    now += 1000;
    idleCheck();
    assert.ok(root.matches(".pl-veiled"));
    assert.ok(!root.matches(".pl-on-hover,.pl-caret,.pl-show-marked"));
    assert.ok(!document.body.matches(".pl-tab-hover"));
    root.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
    assert.ok(root.matches(".pl-veiled.pl-on-hover.pl-caret"));
    assert.ok(document.body.matches(".pl-tab-hover"));
    now += 5000;
    idleCheck();
    assert.ok(!root.matches(".pl-on-hover,.pl-caret"));
    document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowDown" }));
    assert.ok(root.matches(".pl-veiled.pl-on-hover.pl-caret"));
  });

  assert.ok(document.body.matches(".pl-hide-tabs"));
  const fragment = root.querySelector(".pl-mask");
  plugin.unload();
  assert.ok(!root.matches(".pl-clear,.pl-headings,.pl-veiled,.pl-live,.pl-hover,.pl-double"));
  assert.ok(!diary.containerEl.matches(".pl-veiled"));
  assert.ok(!document.body.matches(".pl-hide-tabs,.pl-tab-hover"));
  assert.equal(document.body.style.getPropertyValue("--pl-blur"), "");
  fragment.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  assert.equal(root.querySelector(".pl-revealed"), null);
});
