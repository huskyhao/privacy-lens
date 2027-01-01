import { findMasks, type Span } from "./mask";

interface Piece extends Span {
  node: Text | HTMLElement;
}

let nextId = 0;
const block = "p, div, h1, h2, h3, h4, h5, h6, li, ul, ol, td, th, tr, blockquote, section, br, hr";
const ignore = "pre, script, style, textarea, .pl-mask, .pl-delimiter, .metadata-container";
const atom = "code, img, video, canvas, .internal-embed, .math";

function decorate(piece: Piece, from: number, to: number, id?: string): void {
  const { node } = piece;
  let element: HTMLElement;
  if (node.nodeType === 3) {
    const text = node as Text;
    const end = Math.min(to, piece.to) - piece.from;
    if (end < text.length) text.splitText(end);
    const selected = from > piece.from ? text.splitText(from - piece.from) : text;
    element = text.ownerDocument.createElement("span");
    selected.replaceWith(element);
    element.append(selected);
  } else {
    element = node as HTMLElement;
  }
  element.classList.add(id ? "pl-mask" : "pl-delimiter");
  if (id) element.dataset.plId = id;
}

/**
 * Map delimiters across rendered Markdown without re-parsing HTML. A single
 * mask may include multiple text nodes, an emphasized link and an embed.
 * Process right-to-left so splitting text preserves earlier offsets and all
 * existing elements, event handlers, image loaders and link destinations.
 */
export function maskReadingView(root: HTMLElement): void {
  if (root.closest(ignore) || !root.textContent?.includes("++")) return;
  let line = "";
  let pieces: Piece[] = [];
  function flush(): void {
    const spans = findMasks(line, []);
    let index = pieces.length - 1;
    function mark(from: number, to: number, id?: string): void {
      for (; index >= 0; index--) {
        const piece = pieces[index];
        if (piece.to <= from) break;
        if (piece.from < to) decorate(piece, from, to, id);
        if (piece.from < from) break;
      }
    }
    for (const { from, to } of spans.reverse()) {
      mark(to - 2, to);
      mark(from + 2, to - 2, "r" + nextId++);
      mark(from, from + 2);
    }
    line = "";
    pieces = [];
  }

  function visit(parent: HTMLElement): void {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === 3) {
        const from = line.length;
        line += node.textContent;
        if (line.length > from) pieces.push({ node: node as Text, from, to: line.length });
      } else if (node.nodeType === 1) {
        const element = node as HTMLElement;
        if (element.matches(ignore)) {
          flush();
        } else if (element.matches(atom)) {
          pieces.push({ node: element, from: line.length, to: line.length + 1 });
          line += "\uFFFC";
        } else {
          const boundary = element.matches(block);
          if (boundary) flush();
          visit(element);
          if (boundary) flush();
        }
      }
    }
  }
  visit(root);
  flush();
}
