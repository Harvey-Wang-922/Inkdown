const pathKey = value => String(value).replaceAll('\\', '/').toLowerCase();

// Disk baselines and pending reads are transient; only apply() may commit source.
export class ExternalDocumentController {
  constructor({ documents, read, watch, context, busy, apply, changed = () => {},
    setTimer = callback => setTimeout(callback, 200), clearTimer = clearTimeout, concurrency = 4 }) {
    Object.assign(this, { documents, read, watch, context, busy, apply, changed, setTimer, clearTimer, concurrency });
    this.entries = new Map(); this.queue = new Set(); this.deferred = new Set();
    this.active = 0; this.timer = null; this.watchSignature = ''; this.watchRevision = 0;
  }
  current(entry) {
    return this.entries.get(entry.doc.id) === entry && entry.doc.path === entry.path && this.documents().includes(entry.doc);
  }
  snapshot(entry) { return { revision: entry.doc.sourceRevision || 0, content: entry.doc.content, context: this.context(entry.doc) }; }
  valid(entry, snapshot) {
    return this.current(entry) && (entry.doc.sourceRevision || 0) === snapshot.revision && entry.doc.content === snapshot.content &&
      this.context(entry.doc) === snapshot.context && !this.busy(entry.doc);
  }
  sync() {
    const docs = this.documents().filter(doc => doc.path);
    for (const [id, entry] of this.entries) if (!docs.includes(entry.doc) || entry.path !== entry.doc.path) this.entries.delete(id);
    for (const doc of docs) if (!this.entries.has(doc.id)) {
      const entry = { doc, path: doc.path, baseline: doc.dirty ? undefined : doc.content, state: null };
      this.entries.set(doc.id, entry); this.enqueue(entry);
    }
    const paths = [...new Set(docs.map(doc => doc.path))].sort();
    const signature = JSON.stringify(paths);
    if (signature !== this.watchSignature) {
      this.watchSignature = signature;
      const revision = ++this.watchRevision;
      void Promise.resolve().then(() => this.watch(paths)).catch(error => {
        if (revision === this.watchRevision) for (const entry of this.entries.values()) this.setState(entry, { kind: 'error', message: error.message });
      });
    }
    if (!docs.length && this.timer !== null) { this.clearTimer(this.timer); this.timer = null; this.deferred.clear(); }
  }
  state(doc) { return this.entries.get(doc?.id)?.state || null; }
  setState(entry, state) {
    if (!this.current(entry)) return;
    const previous = entry.state, recoveryRequired = Boolean(entry.doc.recoveryRequired); entry.state = state;
    entry.doc.recoveryRequired = state?.kind === 'missing' || state?.kind === 'error';
    if (previous?.kind !== state?.kind || previous?.message !== state?.message || recoveryRequired !== entry.doc.recoveryRequired) this.changed(entry.doc);
  }
  notify(file) {
    for (const entry of this.entries.values()) if (pathKey(entry.path) === pathKey(file)) this.enqueue(entry);
  }
  retry(entry) {
    if (!this.current(entry)) return;
    this.deferred.add(entry);
    if (this.timer !== null) return;
    this.timer = this.setTimer(() => {
      this.timer = null;
      const entries = [...this.deferred]; this.deferred.clear();
      for (const entry of entries) this.enqueue(entry);
    });
  }
  enqueue(entry) {
    if (!this.current(entry)) return;
    if (entry.running) { entry.again = true; return; }
    this.queue.add(entry); this.drain();
  }
  drain() {
    while (this.active < this.concurrency && this.queue.size) {
      const entry = this.queue.values().next().value; this.queue.delete(entry);
      if (!this.current(entry)) continue;
      entry.running = true; this.active++;
      void this.refresh(entry).catch(error => this.setState(entry, { kind: 'error', message: error.message })).finally(() => {
        entry.running = false; this.active--;
        if (entry.again) { entry.again = false; this.retry(entry); }
        this.drain();
      });
    }
  }
  async readCurrent(entry) {
    const snapshot = this.snapshot(entry);
    try {
      const file = await this.read(entry.path);
      if (!this.valid(entry, snapshot)) { this.retry(entry); return null; }
      return file;
    } catch (error) {
      if (!this.valid(entry, snapshot)) { this.retry(entry); return null; }
      this.setState(entry, { kind: /ENOENT|不存在|not found/i.test(error.message) ? 'missing' : 'error', message: error.message });
      return null;
    }
  }
  async refresh(entry) {
    if (this.busy(entry.doc)) { this.retry(entry); return; }
    const file = await this.readCurrent(entry);
    if (!file) return;
    const content = String(file.content ?? '');
    if (content === entry.doc.content || content === entry.baseline) {
      if (content === entry.doc.content) entry.baseline = content;
      this.setState(entry, null); return;
    }
    if (entry.doc.dirty) { this.setState(entry, { kind: 'changed' }); return; }
    await this.install(entry, content);
  }
  async install(entry, content) {
    entry.baseline = content; this.setState(entry, null);
    await this.apply(entry.doc, content);
  }
  async reload(doc) {
    const entry = this.entries.get(doc?.id);
    if (!entry || !this.current(entry) || this.busy(doc)) return false;
    const file = await this.readCurrent(entry);
    if (!file) return false;
    await this.install(entry, String(file.content ?? ''));
    return true;
  }
  async prepareSave(doc) {
    const entry = this.entries.get(doc?.id);
    if (!entry || !this.current(entry)) return { stale: true };
    const revision = doc.sourceRevision || 0, content = doc.content, filePath = doc.path;
    let file;
    try { file = await this.read(filePath); }
    catch (error) {
      if (!this.current(entry) || doc.path !== filePath || (doc.sourceRevision || 0) !== revision || doc.content !== content) return { stale: true };
      if (/ENOENT|不存在|not found/i.test(error.message)) return { missing: true };
      throw error;
    }
    if (!this.current(entry) || doc.path !== filePath || (doc.sourceRevision || 0) !== revision || doc.content !== content) return { stale: true };
    const conflict = file.content !== entry.baseline && file.content !== content;
    if (conflict) this.setState(entry, { kind: 'changed' });
    return { conflict };
  }
  saved(doc, content) {
    this.sync();
    const entry = this.entries.get(doc?.id);
    if (entry && this.current(entry)) { entry.baseline = content; this.setState(entry, null); }
  }
}
