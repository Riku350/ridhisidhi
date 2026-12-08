import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export const AUTHORIZED_ADMIN_EMAILS = [
  'godrikuop@gmail.com',
  'riddhisiddhiyatraclub@gmail.com',
] as const;

export function isAuthorizedAdminUser(user: User | null): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return (AUTHORIZED_ADMIN_EMAILS as readonly string[]).includes(user.email.toLowerCase());
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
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
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInAdminWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  if (!isAuthorizedAdminUser(result.user)) {
    await signOut(auth);
    throw new Error(
      'Access denied. Only authorized Riddhi Siddhi Yatra Club administrator accounts can sign in.'
    );
  }
  return result.user;
}

export async function signOutAdmin(): Promise<void> {
  await signOut(auth);
}

/**
 * Attempts Firebase Storage upload for public admin media (hero, gallery, service photos).
 * Falls back cleanly to the compressed Data URL if Storage bucket is not yet activated on the project.
 */
export async function uploadPublicMediaWithFallback(
  file: File,
  folder: string,
  compressedDataUrl: string
): Promise<string> {
  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
    const objectRef = ref(storage, `public-media/${folder}/${Date.now()}_${safeName}`);
    await uploadBytes(objectRef, file, { contentType: file.type || 'image/jpeg' });
    return await getDownloadURL(objectRef);
  } catch {
    return compressedDataUrl;
  }
}

/**
 * Attempts Firebase Storage upload to private-documents/{bookingId}/{docId} (never generates a public URL).
 * Returns the private storage path if Storage is active, otherwise empty string (private Firestore vault stores the document).
 */
export async function uploadPrivateDocToStorageIfEnabled(
  blob: Blob,
  bookingId: string,
  docId: string,
  mimeType: string
): Promise<string> {
  try {
    const path = `private-documents/${bookingId}/${docId}`;
    const objectRef = ref(storage, path);
    await uploadBytes(objectRef, blob, { contentType: mimeType });
    return path;
  } catch {
    return '';
  }
}
