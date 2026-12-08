import { CaretGapController } from './caret-gap-controller.js';

export class CaretModel {
  constructor(editor, resolveListContent) {
    this.editor = editor;
    this.resolveListContent = resolveListContent;
    this.pointerPlacementHandled = false;
    this.gaps = new CaretGapController(editor, (node, start) => this.place(node, start));
  }

  bind() {
    this.editor.addEventListener('pointerdown', event => this.handlePointerDown(event));
    this.editor.addEventListener('pointerup', event => this.handlePointerUp(event));
    this.editor.addEventListener('pointermove', event => {
      if (!this.pointerAnchor || !(event.buttons & 1)) return;
      const point = document.caretPositionFromPoint(event.clientX, event.clientY);
      if (point && this.editor.contains(point.offsetNode)) {
        const anchor = this.pointerAnchor;
        window.getSelection().setBaseAndExtent(anchor.node, anchor.offset, point.offsetNode, point.offset);
      }
    });
    document.addEventListener('pointerup', () => { this.pointerAnchor = null; });
  }

  place(element, atStart = false) {
    if (!element) return;
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(atStart);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  textOffset(root, node, offset) {
    const range = document.createRange();
    range.selectNodeContents(root);
    try { range.setEnd(node, offset); } catch { return this.cleanLength(root.textContent); }
    return this.cleanLength(range.toString());
  }

  placeAtTextOffset(root, offset) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let remaining = Math.max(0, offset); let node;
    while ((node = walker.nextNode())) {
      const length = this.cleanLength(node.nodeValue);
      if (remaining <= length) {
        const range = document.createRange(); range.setStart(node, Math.min(remaining, node.nodeValue.length)); range.collapse(true);
        const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); return;
      }
      remaining -= length;
    }
    this.place(root, false);
  }

  handlePointerDown(event) {
    this.pointerPlacementHandled = false;
    this.pointerAnchor = null;
    if (event.button !== 0 || event.shiftKey || event.detail > 1 || event.target.closest?.('input[type="checkbox"]')) return;
    if (this.gaps.handlePointerDown(event)) { this.rememberPointerAnchor(); return; }
    const target = this.pointerTarget(event);
    if (!target) return;
    const rect = target.rect;
    if (event.clientX >= rect.left && event.clientX <= rect.right) return;
    event.preventDefault();
    this.pointerPlacementHandled = true;
    this.editor.focus({ preventScroll: true });
    this.placeOnRow(target, event.clientX);
    this.rememberPointerAnchor();
  }

  rememberPointerAnchor() {
    this.pointerPlacementHandled = true;
    const selection = window.getSelection();
    this.pointerAnchor = { node: selection.anchorNode, offset: selection.anchorOffset };
  }

  handlePointerUp(event) {
    if (this.pointerPlacementHandled) { this.pointerPlacementHandled = false; return; }
    if (event.button !== 0 || event.shiftKey || event.target.closest?.('input[type="checkbox"]')) return;
    const selection = window.getSelection();
    if (!selection.rangeCount || !selection.isCollapsed) return;
    const target = this.pointerTarget(event);
    if (!target || target.content.contains(selection.anchorNode)) return;
    this.placeOnRow(target, event.clientX);
  }

  pointerTarget(event) {
    // Only actual text rows are eligible for marker-side correction. Margins are
    // handled by the shared gap boundary, never by snapping to another row.
    const rows = [...this.editor.querySelectorAll('li')].flatMap(item => {
      const content = this.resolveListContent(item, false);
      const range = document.createRange(); range.selectNodeContents(content);
      return [...range.getClientRects()].filter(rect => rect.height > 0 && event.clientY >= rect.top && event.clientY <= rect.bottom)
        .map(rect => ({ item, content, rect }));
    });
    return rows.sort((a, b) => this.depth(b.item) - this.depth(a.item) ||
      Math.max(a.rect.left - event.clientX, event.clientX - a.rect.right, 0) -
      Math.max(b.rect.left - event.clientX, event.clientX - b.rect.right, 0))[0] || null;
  }

  placeOnRow({ content, rect }, x) {
    const point = document.caretPositionFromPoint(Math.max(rect.left + .5, Math.min(x, rect.right - .5)), (rect.top + rect.bottom) / 2);
    if (!point || !content.contains(point.offsetNode)) return;
    const range = document.createRange(); range.setStart(point.offsetNode, point.offset); range.collapse(true);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  }

  depth(item) {
    let depth = 0; let node = item.parentElement;
    while (node && node !== this.editor) { if (node.tagName === 'LI') depth++; node = node.parentElement; }
    return depth;
  }

  cleanLength(value) { return String(value || '').replace(/[\uFEFF\u200B]/g, '').length; }
}
