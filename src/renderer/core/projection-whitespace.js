const CONTAINERS = new Set(['UL', 'OL', 'LI', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'SECTION', 'NAV']);
const BLOCKS = new Set([...CONTAINERS, 'P', 'DIV', 'PRE', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

// Renderer indentation around block tags is not Markdown text. Inline spaces,
// explicit BRs, code, tabs and text inside paragraphs remain editable content.
export function projectionBoundaryText(value, beforeBlock, afterBlock) {
  let start = 0, end = value.length;
  const whitespace = char => char === ' ' || char === '\t' || char === '\r' || char === '\n';
  if (beforeBlock) {
    let index = start, lineBreak = false;
    while (index < end && whitespace(value[index])) { lineBreak ||= value[index] === '\r' || value[index] === '\n'; index++; }
    if (lineBreak) start = index;
  }
  if (afterBlock) {
    let index = end, lineBreak = false;
    while (index > start && whitespace(value[index - 1])) { index--; lineBreak ||= value[index] === '\r' || value[index] === '\n'; }
    if (lineBreak) end = index;
  }
  return value.slice(start, end);
}

export function normalizeContainerWhitespace(parent, root = false) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType !== 3) continue;
    if ((root || parent.tagName === 'UL' || parent.tagName === 'OL' || parent.tagName === 'TR') && /^[ \t\r\n]*$/.test(node.nodeValue)) {
      node.remove(); continue;
    }
    const value = projectionBoundaryText(node.nodeValue,
      !node.previousSibling || BLOCKS.has(node.previousSibling.tagName),
      !node.nextSibling || BLOCKS.has(node.nextSibling.tagName));
    if (!value) node.remove();
    else node.nodeValue = value;
  }
}

export function normalizeProjectionWhitespace(root) {
  const pending = [root];
  while (pending.length) {
    const parent = pending.pop();
    if (parent.tagName === 'PRE' || parent.tagName === 'CODE') continue;
    // Markdown task renderers may put a formatting newline after their generated
    // checkbox, inside a paragraph. Explicit source line breaks are BR elements.
    for (const node of parent.childNodes) {
      if (node.nodeType === 3 && node.previousSibling?.matches?.('input[type="checkbox"]')) {
        node.nodeValue = projectionBoundaryText(node.nodeValue, true, false);
      }
    }
    if (parent === root || CONTAINERS.has(parent.tagName)) normalizeContainerWhitespace(parent, parent === root);
    for (const node of parent.childNodes) if (node.nodeType === 1) pending.push(node);
  }
}
