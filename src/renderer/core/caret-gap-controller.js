// Empty display space has no Markdown node. Keep its editable landing point transient
// until input, then promote it to a normal paragraph at the same DOM-order boundary.
export function gapAtY(rows, y) {
  if (rows.some(row => row.top <= y && row.bottom >= y)) return null;
  const before = rows.filter(row => row.bottom < y).sort((a, b) => b.bottom - a.bottom)[0];
  const after = rows.filter(row => row.top > y).sort((a, b) => a.top - b.top)[0];
  return before && after && after.top - before.bottom >= 8 ? { before, after } : null;
}

export class CaretGapController {
  constructor(editor, place) {
    this.editor = editor;
    this.place = place;
    editor.addEventListener('beforeinput', event => this.promote(event), true);
    editor.addEventListener('input', event => this.completeInput(event), true);
    editor.addEventListener('compositionstart', () => this.promote(), true);
    editor.addEventListener('keydown', event => {
      if (!event.ctrlKey && !event.metaKey && ['Enter', 'Tab', 'Backspace', 'Delete'].includes(event.key)) this.promote();
    }, true);
    editor.addEventListener('blur', () => this.clear());
    document.addEventListener('selectionchange', () => {
      if (this.slot && !this.slot.contains(window.getSelection().anchorNode)) this.clear();
    });
  }

  clear() {
    this.slot?.remove();
    this.slot = null;
    this.pendingInput = null;
  }

  rows() {
    return [...this.editor.querySelectorAll('[data-list-content],p,h1,h2,h3,h4,h5,h6,pre,td,th')]
      .filter(node => !node.closest('[data-caret-gap]') &&
        !(node.matches('p') && node.closest('[data-list-content],pre,td,th')))
      .flatMap(node => {
        const range = document.createRange(); range.selectNodeContents(node);
        return [...range.getClientRects()].filter(rect => rect.height > 0 && (rect.width > 0 || !node.textContent))
          .map(rect => ({ node, top: rect.top, bottom: rect.bottom }));
      });
  }

  handlePointerDown(event) {
    this.clear();
    const gap = gapAtY(this.rows(), event.clientY);
    if (!gap) return false;
    const a = gap.before.node, b = gap.after.node;
    // Existing blank lines inside a block already have native BR/text positions.
    if (a === b) return false;
    if (a.closest('pre,table') || b.closest('pre,table')) return false;
    let container = a.parentElement;
    while (container !== this.editor && !container.contains(b)) container = container.parentElement;
    let boundary = b;
    while (boundary.parentElement !== container) boundary = boundary.parentElement;
    if (container.matches('ul,ol')) {
      let previous = a;
      while (previous.parentElement !== container) previous = previous.parentElement;
      container = previous; boundary = null;
    }
    if (!container.matches('li,blockquote') && container !== this.editor) return false;
    const height = parseFloat(getComputedStyle(a).lineHeight) || 24;
    // A native caret needs a real line box; keep it wholly inside available space.
    if (gap.after.top - gap.before.bottom < height) return false;
    const top = Math.max(gap.before.bottom, Math.min(event.clientY - height / 2, gap.after.top - height));
    const slot = document.createElement('p');
    slot.dataset.caretGap = '';
    if (container.tagName === 'LI') slot.dataset.listGap = '';
    slot.innerHTML = '<br>';
    slot.style.cssText = `margin:0;height:${height}px;line-height:${height}px;position:absolute;top:0;left:0;`;
    container.insertBefore(slot, boundary);
    // Reserve no document height while merely positioning a caret. No source edit.
    const origin = slot.getBoundingClientRect();
    slot.style.top = `${top - origin.top}px`;
    slot.style.left = `${a.getBoundingClientRect().left - origin.left}px`;
    this.slot = slot;
    event.preventDefault();
    this.editor.focus({ preventScroll: true });
    this.place(slot, true);
    return true;
  }

  promote(event = null) {
    this.pendingInput = null;
    const slot = this.slot;
    if (!slot || !slot.isConnected || !slot.contains(window.getSelection().anchorNode)) return;
    this.pendingInput = event?.inputType === 'insertText' && !event.isComposing && typeof event.data === 'string' && event.data.length
      ? { slot, text: event.data } : null;
    // The normal input transaction owns the resulting Markdown/history change.
    const top = slot.getBoundingClientRect().top;
    slot.removeAttribute('data-caret-gap');
    slot.style.position = 'relative';
    slot.style.top = '';
    slot.style.left = '';
    slot.style.height = '';
    slot.style.marginBottom = '';
    slot.style.marginTop = `${top - slot.getBoundingClientRect().top}px`;
    this.slot = null;
  }

  completeInput(event) {
    const pending = this.pendingInput;
    this.pendingInput = null;
    if (!pending || event.inputType !== 'insertText' || event.isComposing) return;
    const { slot, text } = pending, selection = window.getSelection();
    if (!this.editor.contains(slot) || !selection.isCollapsed || !slot.contains(selection.anchorNode) || slot.textContent !== text) return;
    // Promotion changes an empty line's layout during beforeinput. Chromium can
    // retain a caret offset from that old line box. Bind the first insertion's
    // caret to its verified payload before normal input/source/history handling.
    const walker = document.createTreeWalker(slot, NodeFilter.SHOW_TEXT);
    let node, last;
    while ((node = walker.nextNode())) last = node;
    if (!last) return;
    const range = document.createRange(); range.setStart(last, last.length); range.collapse(true);
    selection.removeAllRanges(); selection.addRange(range);
  }
}
