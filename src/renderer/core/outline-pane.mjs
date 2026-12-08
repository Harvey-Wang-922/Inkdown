export function buildOutlineTree(headings) {
  const roots = [], stack = [], occurrences = new Map();
  for (const heading of headings) {
    while (stack.length && stack.at(-1).level >= heading.level) stack.pop();
    const parent = stack.at(-1);
    const identity = heading.identity ?? heading.text;
    const signature = JSON.stringify([heading.level, identity]), counts = parent?.occurrences || occurrences;
    const ordinal = counts.get(signature) || 0;
    counts.set(signature, ordinal + 1);
    const path = [...(parent?.path || []), [heading.level, identity, ordinal]];
    const node = { ...heading, key: JSON.stringify(path), path, occurrences: new Map(), depth: stack.length, children: [] };
    (parent ? parent.children : roots).push(node);
    stack.push(node);
  }
  return roots;
}

// Outline expansion is view state owned by the open document object, never source.
export class OutlinePane {
  constructor(root, navigate) {
    this.root = root;
    this.navigate = navigate;
    this.documents = new WeakMap();
    root.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      const branch = event.target.closest('.outline-branch');
      if (!branch) return;
      const toggle = branch.querySelector(':scope > .outline-item > .outline-toggle');
      const expanded = toggle?.getAttribute('aria-expanded') === 'true';
      event.preventDefault(); event.stopPropagation();
      if ((event.key === 'ArrowLeft' && expanded) || (event.key === 'ArrowRight' && toggle && !expanded)) toggle.click();
      else if (event.key === 'ArrowLeft') branch.parentElement.closest('.outline-branch')?.querySelector(':scope > .outline-item > .outline-label')?.focus();
      else branch.querySelector(':scope > .outline-children > .outline-branch > .outline-item > .outline-label')?.focus();
    });
  }

  render(doc, headings) {
    const previous = this.doc && this.documents.get(this.doc);
    if (previous) previous.scroll = this.root.scrollTop;
    const focused = this.root.contains(this.root.ownerDocument.activeElement)
      ? this.root.ownerDocument.activeElement : null;
    const focusKey = focused?.closest('.outline-branch')?.dataset.key;
    const focusClass = focused?.classList.contains('outline-toggle') ? 'outline-toggle' : 'outline-label';
    this.doc = doc;
    this.root.replaceChildren();
    if (!doc || !headings.length) {
      const empty = document.createElement('div'); empty.className = 'empty-side'; empty.textContent = '当前文档还没有标题。';
      this.root.append(empty); return;
    }
    if (!this.documents.has(doc)) this.documents.set(doc, { collapsed: new Set(), scroll: 0 });
    const state = this.documents.get(doc), liveKeys = new Set(), buttons = new Map();
    let groupId = 0;
    const append = (nodes, list) => {
      for (const node of nodes) {
        liveKeys.add(node.key);
        const branch = document.createElement('li'); branch.className = 'outline-branch'; branch.dataset.key = node.key;
        const row = document.createElement('div'); row.className = `outline-item level-${node.level}`;
        row.style.setProperty('--outline-depth', String(node.depth));
        const label = document.createElement('button'); label.type = 'button'; label.className = 'outline-label';
        label.textContent = node.text; label.title = node.text;
        label.onclick = () => { if (this.doc === doc) this.navigate(doc, node); };
        buttons.set(node.key, { label });
        if (node.children.length) {
          const children = document.createElement('ul'); children.className = 'outline-children'; children.id = `outline-children-${++groupId}`;
          const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'outline-toggle';
          toggle.setAttribute('aria-controls', children.id);
          const update = () => {
            children.hidden = state.collapsed.has(node.key);
            toggle.setAttribute('aria-expanded', String(!children.hidden));
            toggle.textContent = children.hidden ? '▸' : '▾';
            toggle.title = `${children.hidden ? '展开' : '收起'}子标题`;
            toggle.setAttribute('aria-label', `${toggle.title}：${node.text}`);
          };
          toggle.onclick = () => {
            if (this.doc !== doc) return;
            if (state.collapsed.has(node.key)) state.collapsed.delete(node.key); else state.collapsed.add(node.key);
            update();
          };
          buttons.get(node.key).toggle = toggle;
          update(); row.append(toggle, label); branch.append(row, children); append(node.children, children);
        } else {
          const spacer = document.createElement('span'); spacer.className = 'outline-spacer'; spacer.setAttribute('aria-hidden', 'true');
          row.append(spacer, label); branch.append(row);
        }
        list.append(branch);
      }
    };
    const list = document.createElement('ul'); list.className = 'outline-tree';
    append(buildOutlineTree(headings), list); this.root.append(list);
    for (const key of state.collapsed) if (!liveKeys.has(key)) state.collapsed.delete(key);
    this.root.scrollTop = state.scroll;
    const control = buttons.get(focusKey)?.[focusClass === 'outline-toggle' ? 'toggle' : 'label'];
    if (focused && control && !control.closest('[hidden]')) control.focus({ preventScroll: true });
  }
}
