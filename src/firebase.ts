import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

// Force HTTP long polling so mobile hotspots / carrier CGNAT links never stall on WebChannel half-open drops
export const db = initializeFirestore(
  app,
  {
    experimentalForceLongPolling: true,
  },
  firebaseConfig.firestoreDatabaseId,
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let activeReconnectPromise: Promise<void> | null = null;

/**
 * Safely refreshes Firebase auth credentials (and ensures Firestore network is enabled)
 * WITHOUT calling disableNetwork(db), which tears down active long-polling Watch targets
 * and triggers Firestore SDK internal assertion failures (ca9/b815).
 */
export async function reconnectFirestoreNetwork(
  refreshAuth = false,
): Promise<void> {
  if (!activeReconnectPromise) {
    activeReconnectPromise = (async () => {
      try {
        await enableNetwork(db);
      } catch {
        // Ignore if already enabled or offline
      }
      if (refreshAuth && auth.currentUser) {
        try {
          await auth.currentUser.getIdToken(true);
        } catch {
          // Ignore transient token refresh failures
        }
      }
    })();
    try {
      await activeReconnectPromise;
    } finally {
      activeReconnectPromise = null;
    }
  } else {
    await activeReconnectPromise;
    if (refreshAuth && auth.currentUser) {
      try {
        await auth.currentUser.getIdToken(true);
      } catch {
        // Ignore transient token refresh failures
      }
    }
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase client is offline; online PvP requires an active connection.');
    }
  }
}
