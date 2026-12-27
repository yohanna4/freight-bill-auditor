import type { Records } from '../src/store/records.js';
import type { Collection, Store, Transaction } from '../src/store/store.js';

/** Used by the tests. Behaves like Firestore, including refusing a read after a write. */
export class MemoryStore implements Store {
  private readonly data = new Map<string, unknown>();
  private queue: Promise<unknown> = Promise.resolve();

  private read<C extends Collection>(collection: C, id: string): Records[C] | null {
    return structuredClone((this.data.get(`${collection}/${id}`) as Records[C] | undefined) ?? null);
  }

  async get<C extends Collection>(collection: C, id: string) {
    return this.read(collection, id);
  }

  async list<C extends Collection>(collection: C, where: Partial<Records[C]> = {}) {
    return [...this.data.entries()]
      .filter(([key]) => key.startsWith(`${collection}/`))
      .map(([, record]) => structuredClone(record) as Records[C])
      .filter((record) => Object.entries(where).every(([field, value]) => record[field as keyof Records[C]] === value));
  }

  async put<C extends Collection>(collection: C, id: string, record: Records[C]) {
    this.data.set(`${collection}/${id}`, structuredClone(record));
  }

  async create<C extends Collection>(collection: C, id: string, record: Records[C]) {
    if (this.data.has(`${collection}/${id}`)) return false;
    await this.put(collection, id, record);
    return true;
  }

  async clear(collection: Collection) {
    for (const key of [...this.data.keys()]) if (key.startsWith(`${collection}/`)) this.data.delete(key);
  }

  transaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
    const run = async () => {
      const writes: (() => void)[] = [];
      const result = await work({
        get: async (collection, id) => {
          if (writes.length > 0) throw new Error('Firestore needs every read before the first write');
          return this.read(collection, id);
        },
        put: (collection, id, record) => {
          const copy = structuredClone(record);
          writes.push(() => this.data.set(`${collection}/${id}`, copy));
        },
        remove: (collection, id) => void writes.push(() => this.data.delete(`${collection}/${id}`)),
      });
      for (const write of writes) write();
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }
}
