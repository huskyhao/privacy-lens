/** Offsets always refer to the original line, including both ++ delimiters. */
export interface Span {
  from: number;
  to: number;
}

function escaped(line: string, offset: number): boolean {
  let i = offset;
  while (i > 0 && line[i - 1] === "\\") i--;
  return (offset - i) % 2 !== 0;
}

/** Keep ++ in inline code literal. A whole code span may itself be masked. */
function codeSpans(line: string): Span[] {
  const result: Span[] = [];
  let open: RegExpExecArray | null = null;
  const ticks = /`+/g;
  let match;
  while ((match = ticks.exec(line))) {
    if (!open) {
      if (!escaped(line, match.index)) open = match;
    } else if (match[0].length === open[0].length) {
      result.push({ from: open.index, to: ticks.lastIndex });
      open = null;
    }
  }
  return result;
}

export function findMasks(line: string, ignored: Span[] = codeSpans(line)): Span[] {
  const spans: Span[] = [];
  const runs = /\+{2,}/g;
  let start = -1;
  let skipped = 0;
  let token;
  while ((token = runs.exec(line))) {
    const i = token.index;
    while (skipped < ignored.length && ignored[skipped].to <= i) skipped++;
    if ((ignored[skipped]?.from ?? Infinity) <= i || escaped(line, i)) continue;
    const length = token[0].length;
    const cpp = /[Cc]/.test(line.charAt(i - 1)) && !/[\w]/.test(line.charAt(i - 2));
    const canOpen = /\S/.test(line.charAt(runs.lastIndex));
    if (start < 0) {
      if (length === 2 && !cpp && canOpen) start = i;
      continue;
    }
    // ++C++++ is a mask around C++. Four plus signs can also join two masks.
    if (length === 4 && cpp && (!canOpen || /[\p{P}]/u.test(line.charAt(runs.lastIndex)))) {
      spans.push({ from: start, to: runs.lastIndex });
      start = -1;
      continue;
    }
    if (length !== 2 && length !== 4) continue;
    if (cpp && length === 2) {
      const next = line.indexOf("++", runs.lastIndex);
      if (next >= 0 && !/[^\s\p{P}]/u.test(line.charAt(next + 2)) &&
        /[^\s\p{P}]/u.test(line.charAt(next - 1))) continue;
    }
    if (!/\S/.test(line.charAt(i - 1))) {
      start = canOpen && !cpp ? i : -1;
      continue;
    }
    spans.push({ from: start, to: i + 2 });
    start = length === 4 && canOpen ? i + 2 : -1;
  }
  return spans;
}

interface Edit extends Span {
  line: number;
  text: string;
}

export type MaskPlan =
  | { action: "hide" | "unhide"; changes: Edit[] }
  | { action: "empty" | "ambiguous" };

// Preserve block structure when a full Markdown line is selected.
function prefixLength(line: string): number {
  return line.match(/^\s*(?:>\s*)*(?:(?:[-+*]|\d+[.)])\s+(?:\[[^\]]?\]\s+)?)?(?:#{1,6}\s+)?/)![0].length;
}

// Inserting a delimiter inside a link can change its target. Accept a whole
// link or embed, including the leading !, and never cut across its boundaries.
function cutsLink(line: string, from: number, to: number): boolean {
  const links = /!?\[\[[^\]]+\]\]|!?\[(?:\\.|[^\]\\])*\]\(/g;
  let link;
  while ((link = links.exec(line))) {
    if (escaped(line, link.index)) continue;
    if (link[0].endsWith("(")) {
      let depth = 1;
      while (depth && links.lastIndex < line.length) {
        const ch = line.charAt(links.lastIndex++);
        if (ch === "\\") links.lastIndex++;
        if (ch === "(") depth++;
        if (ch === ")") depth--;
      }
    }
    const end = links.lastIndex;
    if ((from > link.index && from < end) || (to > link.index && to < end)) return true;
  }
  return false;
}

/**
 * Plan a single, reversible editor transaction. Rows contain the entire first
 * and last lines so a selection inside an existing mask can unhide it.
 */
export function planMasks(rows: string[], firstColumn: number, lastColumn: number): MaskPlan {
  const changes: Edit[] = [];
  const caret = rows.length === 1 && firstColumn === lastColumn;
  let action: "hide" | "unhide" | undefined;
  for (const [line, row] of rows.entries()) {
    let from = line === 0 ? firstColumn : 0;
    let to = line === rows.length - 1 ? lastColumn : row.length;
    if (!caret) {
      from = Math.max(from, prefixLength(row));
      while (from < to && /\s/.test(row.charAt(from))) from++;
      while (to > from && /\s/.test(row.charAt(to - 1))) to--;
      if (from >= to) continue;
    }

    const code = codeSpans(row);
    const existing = findMasks(row, code);
    const hit = existing.filter(m => caret ? from >= m.from && from <= m.to : m.from < to && from < m.to);
    if (hit.length) {
      const span = hit[0];
      if (hit.length !== 1 || action === "hide" || from < span.from || to > span.to) {
        return { action: "ambiguous" };
      }
      action = "unhide";
      changes.push({ line, ...span, text: row.slice(span.from + 2, span.to - 2) });
      continue;
    }
    if (caret) return { action: "empty" };
    if (action === "unhide" || cutsLink(row, from, to) ||
      code.some(m => (from > m.from && from < m.to) || (to > m.from && to < m.to))) {
      return { action: "ambiguous" };
    }

    const text = "++" + row.slice(from, to) + "++";
    const after = findMasks(row.slice(0, from) + text + row.slice(to));
    if (after.length !== existing.length + 1 || !after.some(m => m.from === from && m.to === to + 4)) {
      return { action: "ambiguous" };
    }
    action = "hide";
    changes.push({ line, from, to, text });
  }
  return action ? { action, changes } : { action: "empty" };
}

/** Block structural changes in frontmatter and fenced code, including fences. */
export function inProtectedBlock(getLine: (i: number) => string, first: number, last: number): boolean {
  let fence = "";
  let yaml = false;
  for (let i = 0; i <= last; i++) {
    const line = getLine(i);
    if (!i && /^---\s*$/.test(line)) {
      if (!first) return true;
      yaml = true;
    } else if (yaml) {
      if (i >= first) return true;
      if (/^(?:---|\.\.\.)\s*$/.test(line)) yaml = false;
    } else {
      const marker = line.match(/^\s*(?:>\s*)*(`{3,}|~{3,})(.*)$/);
      if (i >= first && (fence || marker)) return true;
      if (!marker) continue;
      if (!fence) fence = marker[1]!;
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
    }
  }
  return false;
}
