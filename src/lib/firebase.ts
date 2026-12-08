import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytesResumable,
  type UploadTask,
} from 'firebase/storage';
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

// Prevent 10-minute default Storage retry hangs if Storage bucket or network hiccups occur
storage.maxUploadRetryTime = 20000;
storage.maxOperationRetryTime = 20000;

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

/**
 * Converts technical Firestore/network errors (including JSON-serialized FirestoreErrorInfo)
 * into clean, accurate, human-readable messages for customers & admins while logging technical details.
 */
export function formatUserFriendlyError(
  error: unknown,
  fallback = 'Something went wrong while saving your request. Please check your details and try again.'
): string {
  if (!error) return fallback;
  const rawMessage = error instanceof Error ? error.message : String(error);

  // Unwrap JSON-encoded FirestoreErrorInfo if thrown by handleFirestoreError
  let innerMessage = rawMessage;
  if (rawMessage.startsWith('{') && rawMessage.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: string; path?: string };
      if (parsed.error) innerMessage = parsed.error;
    } catch {
      // Keep rawMessage
    }
  }

  const lower = innerMessage.toLowerCase();

  if (lower.includes('offline') || lower.includes('network') || lower.includes('failed to fetch')) {
    return 'Network connection seems unstable or offline. Please check your internet connection and try again.';
  }
  if (lower.includes('too many requests') || lower.includes('429')) {
    return 'Too many requests in a short time. Please wait a minute and try again.';
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'Submission was rejected by server validation. Please double-check your mobile number (10 digits), dates, and required fields, then try again.';
  }
  if (lower.includes('already-exists') || lower.includes('already exists')) {
    return 'This booking or selected date slot was already submitted. Please refresh or choose another date.';
  }
  if (lower.includes('unavailable') || lower.includes('deadline-exceeded') || lower.includes('timed out')) {
    return 'Our booking server is taking longer than expected. Please try again in a few seconds.';
  }
  if (lower.includes('storage/unauthorized') || lower.includes('storage/canceled')) {
    return 'File upload could not be completed. Please verify the file type and size (max 20 MB) and retry.';
  }

  // If the message is already clean human-readable text (not JSON or stack trace), show it directly
  if (
    innerMessage &&
    !innerMessage.startsWith('{') &&
    !innerMessage.includes('FirebaseError:') &&
    innerMessage.length <= 240
  ) {
    return innerMessage;
  }

  return fallback;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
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

function runResumableUploadWithTimeout(
  task: UploadTask,
  timeoutMs: number,
  onProgress?: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          task.cancel();
        } catch {
          // ignore
        }
        reject(new Error('Upload timed out.'));
      }
    }, timeoutMs);

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          const pct = Math.min(99, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          onProgress(pct);
        }
      },
      (err) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(err);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          if (onProgress) onProgress(100);
          resolve();
        }
      }
    );
  });
}

/**
 * Attempts Firebase Storage upload for public admin media (hero, gallery, service, room, vehicle photos).
 * Falls back cleanly to the compressed Data URL if Storage is slow/unavailable (with 15s cap so UI never hangs).
 */
export async function uploadPublicMediaWithFallback(
  file: File,
  folder: string,
  compressedDataUrl: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
    const objectRef = ref(storage, `public-media/${folder}/${Date.now()}_${safeName}`);
    const task = uploadBytesResumable(objectRef, file, {
      contentType: file.type || 'image/jpeg',
    });
    await runResumableUploadWithTimeout(task, 18000, onProgress);
    return await getDownloadURL(objectRef);
  } catch (err) {
    console.warn('Public media Storage upload unavailable, using optimized fallback:', err);
    if (onProgress) onProgress(100);
    return compressedDataUrl;
  }
}

/**
 * Uploads an admin homepage looping background video (MP4/WEBM up to 200 MB) to Firebase Storage.
 * Never stores raw video bytes in Firestore.
 */
export async function uploadPublicVideoWithProgress(
  file: File,
  onProgress?: (pct: number) => void,
  onCancelReady?: (cancelFn: () => void) => void
): Promise<{ downloadUrl: string; storagePath: string }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `public-videos/${Date.now()}_${safeName}`;
  const objectRef = ref(storage, storagePath);
  const task = uploadBytesResumable(objectRef, file, {
    contentType: file.type || 'video/mp4',
    cacheControl: 'public, max-age=31536000',
  });

  if (onCancelReady) {
    onCancelReady(() => {
      try {
        task.cancel();
      } catch {
        // ignore
      }
    });
  }

  await new Promise<void>((resolve, reject) => {
    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          const pct = Math.min(99, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          onProgress(pct);
        }
      },
      (err) => reject(err),
      () => {
        if (onProgress) onProgress(100);
        resolve();
      }
    );
  });

  const downloadUrl = await getDownloadURL(objectRef);
  return { downloadUrl, storagePath };
}

/**
 * Uploads private customer document (up to 20 MB) to private-documents/{bookingId}/{docId}.
 * Never generates a public download URL. Times out cleanly after 18s so booking submission never hangs.
 */
export async function uploadPrivateDocToStorageIfEnabled(
  blob: Blob,
  bookingId: string,
  docId: string,
  mimeType: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  try {
    const path = `private-documents/${bookingId}/${docId}`;
    const objectRef = ref(storage, path);
    const task = uploadBytesResumable(objectRef, blob, { contentType: mimeType });
    // Allow longer upload window for multi-MB files (up to 45s for 20 MB, 15s for small files)
    const timeoutMs = blob.size > 2 * 1024 * 1024 ? 45000 : 15000;
    await runResumableUploadWithTimeout(task, timeoutMs, onProgress);
    return path;
  } catch (err) {
    console.warn('Private document Storage upload failed:', err);
    return '';
  }
}

/**
 * Admin-only helper to resolve a signed temporary download URL for private documents stored in Firebase Storage.
 * Protected by storage.rules (requires verified admin auth).
 */
export async function getPrivateDocumentDownloadUrlAdmin(storagePath: string): Promise<string> {
  if (!storagePath) return '';
  const objectRef = ref(storage, storagePath);
  return await getDownloadURL(objectRef);
}

/**
 * Admin-only best-effort deletion of a Firebase Storage object (e.g. when deleting/replacing a hero video).
 */
export async function deleteStorageObjectBestEffort(storagePath: string): Promise<void> {
  if (!storagePath) return;
  try {
    const objectRef = ref(storage, storagePath);
    await deleteObject(objectRef);
  } catch (err) {
    console.warn('Best-effort Storage delete skipped:', err);
  }
}
