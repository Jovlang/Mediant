// Keep the database open while editing. A pagehide flush must be able to
// start a transaction immediately, without waiting for a timer or a fetch.
// Heading line numbers are meaningful only in the snapshot that supplied
// them. Pending edits and static documents have no server digest yet.
export type DestinationSnapshot = { version: string } | { content: string };

export interface DraftRecord {
  id: string;
  scope: string;
  updated: number;
}

export class DraftStore<T extends DraftRecord> {
  readonly items = new Map<string, T>();
  private database?: IDBDatabase;
  private pending = new Set<string>();
  private timer?: number;
  private deadline?: number;
  private writing = 0;
  private failed = false;

  constructor(private changed: () => void) {}

  get volatile() { return this.failed; }
  get unsettled() { return (!this.failed && this.pending.size > 0) || this.writing > 0; }

  open(scope: string) {
    try {
      const request = indexedDB.open("mediant-drafts", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("drafts", { keyPath: "id" }).createIndex("scope", "scope");
      };
      request.onerror = request.onblocked = () => this.failure();
      request.onsuccess = () => {
        const db = this.database = request.result;
        db.onversionchange = () => { db.close(); this.failure(); };
        const read = db.transaction("drafts").objectStore("drafts").index("scope").getAll(scope);
        read.onerror = () => this.failure();
        read.onsuccess = () => {
          for (const item of read.result as T[]) {
            if (!this.items.has(item.id) && !this.pending.has(item.id)) this.items.set(item.id, item);
          }
          this.changed();
        };
        this.flush();
      };
    } catch { this.failure(); }
  }

  put(item: T, immediate = false) {
    this.items.set(item.id, item);
    this.pending.add(item.id);
    if (immediate) return this.flush();
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.flush(), 150);
    // Also checkpoint during continuous typing.
    this.deadline ??= window.setTimeout(() => this.flush(), 500);
  }

  remove(id: string) {
    if (!this.items.delete(id)) return;
    this.pending.add(id);
    this.flush();
    this.changed();
  }

  flush() {
    window.clearTimeout(this.timer);
    window.clearTimeout(this.deadline);
    this.timer = this.deadline = undefined;
    if (!this.database || !this.pending.size) return;
    const ids = [...this.pending];
    try {
      const tx = this.database.transaction("drafts", "readwrite");
      const store = tx.objectStore("drafts");
      for (const id of ids) {
        const item = this.items.get(id);
        if (item) store.put(item);
        else store.delete(id);
      }
      this.pending.clear();
      this.writing++;
      tx.oncomplete = () => {
        this.writing--;
        if (this.failed && !this.pending.size) { this.failed = false; this.changed(); }
      };
      tx.onabort = () => {
        this.writing--;
        ids.forEach(id => this.pending.add(id));
        this.failure();
      };
    } catch { this.failure(); }
  }

  private failure() {
    this.failed = true;
    this.changed();
  }
}
