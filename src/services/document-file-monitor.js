const path = require('node:path');

// Metadata-only polling survives atomic replacement and unreliable directory events.
class DocumentFileMonitor {
  constructor({ stat, changed, concurrency = 4, interval = 500, now = Date.now, settle = 150,
    setTimer = callback => setInterval(callback, interval), clearTimer = clearInterval }) {
    Object.assign(this, { stat, changed, concurrency, setTimer, clearTimer, now, settle });
    this.entries = new Map();
    this.timer = null;
    this.pending = null;
    this.again = false;
  }
  setPaths(paths) {
    if (!Array.isArray(paths) || paths.length > 512 || paths.some(p => typeof p !== 'string' || !path.isAbsolute(p)))
      throw new Error('无效的文件监测列表');
    const next = new Map();
    for (const file of paths) {
      const key = path.resolve(file).toLowerCase();
      next.set(key, this.entries.get(key) || { path: file, observed: null, published: null });
    }
    this.entries = next;
    if (next.size && this.timer === null) {
      this.timer = this.setTimer(() => { void this.check(); });
      this.timer?.unref?.();
    } else if (!next.size && this.timer !== null) {
      this.clearTimer(this.timer); this.timer = null;
    }
    void this.check();
    return next.size;
  }
  check() {
    if (this.pending) { this.again = true; return this.pending; }
    const entries = [...this.entries];
    let offset = 0;
    const worker = async () => {
      while (offset < entries.length) {
        const [key, entry] = entries[offset++];
        let stamp;
        try {
          const s = await this.stat(entry.path);
          stamp = JSON.stringify([s.size, s.mtimeMs, s.ctimeMs, s.ino]);
        } catch (error) { stamp = `error:${error.code || 'unknown'}`; }
        if (this.entries.get(key) !== entry) continue;
        if (entry.published === null) entry.published = stamp;
        if (entry.observed !== stamp) entry.observedAt = this.now();
        if (entry.observed === stamp && entry.published !== stamp && this.now() - entry.observedAt >= this.settle) {
          entry.published = stamp;
          this.changed(entry.path);
        }
        entry.observed = stamp;
      }
    };
    this.pending = Promise.all(Array.from({ length: Math.min(this.concurrency, entries.length) }, worker)).finally(() => {
      this.pending = null;
      if (this.again) { this.again = false; void this.check(); }
    });
    return this.pending;
  }
}
module.exports = { DocumentFileMonitor };
