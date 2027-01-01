# Privacy Lens

[简体中文](./README.zh-CN.md)

Blur a name, a few paragraphs, or an image in an Obsidian note. Use the four ribbon buttons to switch from everyday writing to sharing just the headings or hiding the whole workspace.

![A name, a budget and a guest pass are blurred in a studio visit note. Hovering over the pass reveals only the image.](./docs/images/preview.png)

**Before sharing your screen**, check the result in Reading view, especially for images. Some embeds render differently in Live Preview. Blur is a visual effect. The original text and files remain readable in your vault. Switching to Source mode, searching, or opening a file elsewhere can expose the contents.

## Hide a selection

1. Choose the **crossed-out eye** on the ribbon. This is the default mode.
2. In a regular note, drag to select some text, right-click the selection, and choose **Hide selection**. You can select several paragraphs at once.
3. Move the pointer away to see the blur in Live Preview or Reading view. Hover to read the text, or choose double-click in the settings.
4. To edit a hidden passage, place the cursor inside it. Move the cursor outside the passage to hide it again. To remove its markers, right-click inside it and choose **Unhide selection**.

![In Live Preview, drag across Riley Chen, right-click and choose Hide selection. Hover to read the name and move away to hide it again.](./docs/images/selection.gif)

Privacy Lens wraps each selected passage in `++` and marks each nonblank line of a multiline selection separately.

**To hide an image**, select the entire embed, including the `!`, brackets and any width setting. You can also type the markers yourself. Replace `pass.png` below with an image from your vault.

```markdown
Meet ++Riley Chen++ at the west entrance at **10:30**.

++The production budget is $18,500, including installation.++

++![[pass.png|610]]++
```

If a selection mixes marked and unmarked text, handle each part separately. The editor command skips note properties and fenced code blocks.

Search for **Privacy Lens** in the command palette. **Toggle mask on selection** adds or removes markers. **Toggle all marked text in this view** temporarily shows or hides marked passages in the current pane. Opening another note or switching modes resets that temporary reveal. Assign shortcuts under **Settings → Hotkeys**.

## Choose a ribbon mode

![The same note with the workspace blurred, only marked items blurred, only headings visible, and everything visible.](./docs/images/modes.png)

| Button | What you see |
| --- | --- |
| Closed eye | Blurs notes and supporting panes across the workspace. |
| Crossed-out eye | Blurs private notes. In other notes, only marked passages and images are blurred. |
| Glasses | Keeps Markdown headings visible while blurring the body of the note. |
| Open eye | Shows everything, including marked passages. The markers stay in the file. |

Mode changes apply across windows. Adding a mask while **Reveal all** is active switches back to the crossed-out eye so you can see the new blur.

## Exporting to PDF

**Check the exported file before sharing.** In tests with Privacy Lens 1.0.1 and Obsidian 1.16.2 on Windows, Obsidian’s built-in PDF exporter produced the same page in all four modes. Text and embedded PNGs wrapped in `++` stayed blurred even with **Reveal all** selected. Unmarked content stayed visible even with **Hide all** or **Show headings only** selected.

For sensitive material, make a copy of the note, remove the private text and image embeds, then export the copy. Blur alone cannot guarantee permanent redaction.

## Settings

Open **Settings → Privacy Lens** to adjust the following.

- To mark a **private note**, add `#private` to the body or `private` to its tags property. For more tags or private folders, enter comma-separated lists. A path such as `Work/Clients` includes all its subfolders.
- Under **Screen privacy**, choose a startup mode and an idle timeout in seconds (`0` disables it). You can reveal a block on hover or show the active line while typing.
- Under **Selected text and images**, hover reveals a mask instantly. Double-click has an adjustable transition. You can turn off masks in Live Preview.
- Screen blur and selection blur have separate sliders. If a whole line or paragraph is blurred, marked text and images use only that same screen blur. When the surrounding text is visible again, the selection keeps its own protection.

## Install manually

Requires Obsidian 1.16.0 or later. Disable other blur plugins first to avoid overlapping effects.

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/huskyhao/privacy-lens/releases/latest).
2. Place all three files directly in `.obsidian/plugins/privacy-lens/` inside your vault.
3. Reload Obsidian and enable **Privacy Lens** under **Settings → Community plugins**.

## Build and test

With Node.js 24 and npm, run `npm ci`, then `npm test` and `npm run lint` in the repository root. To rebuild just the plugin, run `npm run build`. The generated `main.js` goes next to `manifest.json` and `styles.css`.

## Privacy and credits

Privacy Lens runs locally and makes no network requests. It does not encrypt or redact the underlying content. If you need to share a file, remove sensitive material from the copy you share.

This independent implementation draws on the four ribbon controls in Privacy Glasses by Jill Alberts (the original repository is unavailable) and the `++` syntax in [Privacy mosaic by ivicaudaxw2](https://github.com/ivicaudaxw2/obsidian-privacy-mosaic).

[MIT license](./LICENSE)
