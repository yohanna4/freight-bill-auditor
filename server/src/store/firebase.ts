import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { Config } from '../config/config.js';
import { FirestoreStore } from './firestore.store.js';
import type { Store } from './store.js';

export function firebaseApp(config: Config) {
  const { project_id, client_email, private_key } = config.firebaseServiceAccount;
  return getApps()[0] ?? initializeApp({ credential: cert({ projectId: project_id, clientEmail: client_email, privateKey: private_key }) });
}

export const openStore = (config: Config): Store => new FirestoreStore(getFirestore(firebaseApp(config)), config.companyId);
