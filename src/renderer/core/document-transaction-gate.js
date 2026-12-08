export class DocumentTransactionGate {
  constructor(getDocument, getMode = () => null, getProjectionEpoch = () => null) {
    this.getDocument = getDocument;
    this.getMode = getMode;
    this.getProjectionEpoch = getProjectionEpoch;
    this.editRequest = 0;
  }

  capture() {
    const doc = this.getDocument();
    if (!doc) return null;
    return {
      documentId: doc.id,
      sourceRevision: doc.sourceRevision || 0,
      mode: this.getMode(),
      projectionEpoch: this.getProjectionEpoch()
    };
  }

  isCurrent(transaction, { revision = true, mode = true, projection = true } = {}) {
    if (!transaction) return false;
    const doc = this.getDocument();
    return Boolean(doc
      && doc.id === transaction.documentId
      && (!revision || (doc.sourceRevision || 0) === transaction.sourceRevision)
      && (!mode || this.getMode() === transaction.mode)
      && (!projection || this.getProjectionEpoch() === transaction.projectionEpoch));
  }

  captureEdit(editor, { source = false } = {}) {
    const document = this.capture();
    const selection = editSelection(editor, source);
    if (!document || !selection) return null;
    return { document, editor, source, selection, path: this.getDocument().path, request: ++this.editRequest };
  }

  isEditCurrent(intent) {
    if (!intent || intent.request !== this.editRequest || !this.isCurrent(intent.document)
      || this.getDocument().path !== intent.path) return false;
    const selection = editSelection(intent.editor, intent.source);
    return Boolean(selection && selection.every((value, index) => value === intent.selection[index]));
  }

  refresh(transaction) {
    const current = this.capture();
    if (!transaction || !current || current.documentId !== transaction.documentId) return false;
    Object.assign(transaction, current);
    return true;
  }
}

function editSelection(editor, source) {
  if (source) return [editor.selectionStart, editor.selectionEnd, editor.selectionDirection];
  const selection = editor.ownerDocument.getSelection();
  if (!selection?.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return null;
  return [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset];
}
