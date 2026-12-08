import { normalizeContainerWhitespace } from './projection-whitespace.js';

const blocks = new Set(['P', 'DIV', 'UL', 'OL', 'PRE', 'BLOCKQUOTE', 'TABLE', 'HR',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'NAV', 'DETAILS', 'DL']);
const isBlock = node => blocks.has(node?.tagName);
const isCheckbox = node => node?.matches?.('input[type="checkbox"]');

// Only the leading text row belongs to the marker. Following blocks keep
// their original DOM order and remain independent editable blocks.
export function listItemContent(item, create = false) {
  if (item?.tagName !== 'LI') return item;
  let content = item.querySelector(':scope > [data-list-content]');
  if (!create) return content || item;
  const doc = item.ownerDocument;
  const selection = doc.getSelection();
  const onItem = selection.isCollapsed && selection.anchorNode === item;
  const start = onItem && selection.anchorOffset === 0;
  if (!content) {
    normalizeContainerWhitespace(item);
    const first = item.firstChild;
    const directCheckbox = isCheckbox(first) ? first : null;
    const rowStart = directCheckbox ? first.nextSibling : first;
    const paragraph = rowStart?.matches?.('p:not([data-list-gap],[data-caret-gap]),div') ? rowStart : null;

    content = doc.createElement('span');
    content.dataset.listContent = '';
    item.insertBefore(content, rowStart);
    if (paragraph) {
      content.append(...paragraph.childNodes);
      paragraph.remove();
    }
  }

  const checkbox = isCheckbox(item.firstChild) ? item.firstChild
    : isCheckbox(content.firstChild) ? content.firstChild : null;
  if (checkbox) {
    checkbox.removeAttribute('disabled');
    if (checkbox.nextSibling !== content) item.insertBefore(checkbox, content);
  }

  // A browser edit can leave inline siblings outside the marker span. Group
  // those runs without crossing a structural block or flattening paragraphs.
  while (content.nextSibling && !isBlock(content.nextSibling)) content.append(content.nextSibling);
  let continuation = null;
  for (const node of [...item.childNodes]) {
    if (node === checkbox || node === content || isBlock(node)) {
      continuation = null;
    } else if (!continuation) {
      continuation = doc.createElement('p');
      item.insertBefore(continuation, node);
      continuation.append(node);
    } else {
      continuation.append(node);
    }
  }

  if (!content.childNodes.length) content.append(doc.createElement('br'));
  if (onItem && (start || content === item.lastChild)) selection.collapse(content, start ? 0 : content.childNodes.length);
  return content;
}
