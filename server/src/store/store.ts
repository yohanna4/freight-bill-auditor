import type { Records } from './records.js';

export type Collection = keyof Records;

/** What the agent collected and did. Nothing else can be cleared. */
export const HISTORY = ['issues', 'bills', 'emails', 'outbox', 'events', 'runs'] as const satisfies Collection[];

export interface Transaction {
  get<C extends Collection>(collection: C, id: string): Promise<Records[C] | null>;
  put<C extends Collection>(collection: C, id: string, record: Records[C]): void;
  remove(collection: Collection, id: string): void;
}

/** Everything in a store belongs to one company. */
export interface Store {
  get<C extends Collection>(collection: C, id: string): Promise<Records[C] | null>;
  list<C extends Collection>(collection: C, where?: Partial<Records[C]>): Promise<Records[C][]>;
  put<C extends Collection>(collection: C, id: string, record: Records[C]): Promise<void>;
  /** Returns false, and changes nothing, when the ID is already used. */
  create<C extends Collection>(collection: C, id: string, record: Records[C]): Promise<boolean>;
  /** Deletes every record in it, for good. */
  clear(collection: (typeof HISTORY)[number]): Promise<void>;
  /** All or nothing. Do every read before the first write. */
  transaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T>;
}

export const STORE = Symbol('Store');

/** Bill and load numbers come from documents, so they are made safe to use as an ID. */
export const safeId = (value: string) => `n_${encodeURIComponent(value.trim().toLowerCase()).replaceAll('.', '%2E')}`;
