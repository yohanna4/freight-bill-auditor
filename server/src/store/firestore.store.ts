import type { Firestore, Query } from 'firebase-admin/firestore';
import type { Records } from './records.js';
import type { Collection, Store, Transaction } from './store.js';

const ALREADY_EXISTS = 6;

export class FirestoreStore implements Store {
  constructor(
    private readonly db: Firestore,
    private readonly companyId: string,
  ) {}

  private collection(name: Collection) {
    return this.db.collection('companies').doc(this.companyId).collection(name);
  }

  async get<C extends Collection>(collection: C, id: string) {
    const found = await this.collection(collection).doc(id).get();
    return (found.data() as Records[C] | undefined) ?? null;
  }

  async list<C extends Collection>(collection: C, where: Partial<Records[C]> = {}) {
    let query: Query = this.collection(collection);
    for (const [field, value] of Object.entries(where)) query = query.where(field, '==', value);
    return (await query.get()).docs.map((document) => document.data() as Records[C]);
  }

  async put<C extends Collection>(collection: C, id: string, record: Records[C]) {
    await this.collection(collection).doc(id).set(record as object);
  }

  async create<C extends Collection>(collection: C, id: string, record: Records[C]) {
    try {
      await this.collection(collection).doc(id).create(record as object);
      return true;
    } catch (error) {
      if ((error as { code?: number }).code === ALREADY_EXISTS) return false;
      throw error;
    }
  }

  async clear(collection: Collection) {
    await this.db.recursiveDelete(this.collection(collection));
  }

  transaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
    return this.db.runTransaction((native) =>
      work({
        get: async <C extends Collection>(collection: C, id: string) => {
          const found = await native.get(this.collection(collection).doc(id));
          return (found.data() as Records[C] | undefined) ?? null;
        },
        put: (collection, id, record) => void native.set(this.collection(collection).doc(id), record as object),
        remove: (collection, id) => void native.delete(this.collection(collection).doc(id)),
      }),
    );
  }
}
