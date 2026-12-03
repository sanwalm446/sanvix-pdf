import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type User } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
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
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function getFirestoreErrorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export async function syncUserProfileToFirestore(user: User): Promise<boolean> {
  if (!user.uid || !user.email || !user.emailVerified) return false;
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const summaryRef = doc(db, 'analytics_summary', 'global');

  const sanitizedUid = user.uid.slice(0, 128);
  const sanitizedEmail = user.email.slice(0, 254);
  const sanitizedDisplayName = (user.displayName || '').slice(0, 120);
  const sanitizedPhotoUrl = (user.photoURL || '').slice(0, 1000);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!exists) {
    const newProfile = {
      uid: sanitizedUid,
      email: sanitizedEmail,
      displayName: sanitizedDisplayName,
      photoURL: sanitizedPhotoUrl,
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(ref, newProfile);
      batch.update(summaryRef, {
        totalUsers: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return true;
    } catch (error) {
      const code = getFirestoreErrorCode(error);
      if (code === 'not-found' || code === 'permission-denied') {
        try {
          const createBatch = writeBatch(db);
          createBatch.set(ref, newProfile);
          createBatch.set(summaryRef, {
            totalUsers: 1,
            totalSessions: 0,
            totalToolRuns: 0,
            successfulToolRuns: 0,
            failedToolRuns: 0,
            updatedAt: serverTimestamp(),
          });
          await createBatch.commit();
          return true;
        } catch (retryError) {
          const retryCode = getFirestoreErrorCode(retryError);
          if (retryCode === 'permission-denied' || retryCode === 'already-exists') {
            try {
              const raceBatch = writeBatch(db);
              raceBatch.set(ref, newProfile);
              raceBatch.update(summaryRef, {
                totalUsers: increment(1),
                updatedAt: serverTimestamp(),
              });
              await raceBatch.commit();
              return true;
            } catch {
              try {
                const recheck = await getDoc(ref);
                if (recheck.exists()) {
                  await updateDoc(ref, {
                    email: sanitizedEmail,
                    displayName: sanitizedDisplayName,
                    photoURL: sanitizedPhotoUrl,
                    lastLoginAt: serverTimestamp(),
                  });
                  return true;
                }
                await setDoc(ref, newProfile);
                return true;
              } catch (finalError) {
                handleFirestoreError(finalError, OperationType.CREATE, userPath);
              }
            }
          }
          handleFirestoreError(retryError, OperationType.CREATE, userPath);
        }
      }
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else {
    try {
      await updateDoc(ref, {
        email: sanitizedEmail,
        displayName: sanitizedDisplayName,
        photoURL: sanitizedPhotoUrl,
        lastLoginAt: serverTimestamp(),
      });
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }
}
