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

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId || '';
export const FIREBASE_STORAGE_BUCKET = firebaseConfig.storageBucket || '';
export const MAX_STORAGE_FILE_BYTES = 20 * 1024 * 1024; // 20 MB max per file

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);

// Keep upload retries responsive (45s for 20 MB files) without hanging 10 minutes on broken buckets
storage.maxUploadRetryTime = 45000;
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
  if (
    lower.includes('storage/') ||
    lower.includes('file-size-exceeded') ||
    lower.includes('maximum file size allowed')
  ) {
    return formatStorageUploadError(error);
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

export interface StorageBucketStatus {
  projectId: string;
  storageBucket: string;
  firebaseBucketExists: boolean;
  httpStatus: number;
  message: string;
}

export interface VideoUploadProgressInfo {
  percent: number;
  bytesTransferred: number;
  totalBytes: number;
  state: 'running' | 'paused';
  backend: 'firebase_storage' | 'server_storage';
}

export interface VideoUploadController {
  pause: () => void;
  resume: () => void;
  cancel: () => void;
}

class CodedUploadError extends Error {
  code: string;
  serverResponse?: string;
  constructor(code: string, message: string, serverResponse?: string) {
    super(message);
    this.name = 'CodedUploadError';
    this.code = code;
    this.serverResponse = serverResponse;
  }
}

/**
 * Formats Firebase Storage & upload errors into clear messages that include the exact
 * Firebase error code while logging safe non-PII diagnostics (never logging tokens or keys).
 */
export function formatStorageUploadError(error: unknown): string {
  const errObj = error as { code?: string; message?: string; serverResponse?: string } | null;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  const rawMsg = typeof errObj?.message === 'string' ? errObj.message : String(error || '');
  const serverResp = typeof errObj?.serverResponse === 'string' ? errObj.serverResponse : '';
  const lower = `${code} ${rawMsg} ${serverResp}`.toLowerCase();

  console.error(
    `[StorageUploadDiagnostic] code=${code || 'unknown'} bucket=${FIREBASE_STORAGE_BUCKET || 'unset'} hasServerResponse=${Boolean(serverResp)}`
  );

  if (code === 'file-size-exceeded' || lower.includes('maximum file size allowed')) {
    return 'Maximum file size allowed: 20 MB per file.';
  }
  if (code === 'invalid-file-type') {
    return rawMsg || 'Invalid file type. Please select a valid MP4 or WEBM video file.';
  }
  if (code === 'storage/canceled' || lower.includes('storage/canceled')) {
    return 'Upload canceled (storage/canceled). No video entry was saved.';
  }
  if (code === 'storage/unauthenticated' || lower.includes('storage/unauthenticated')) {
    return 'Admin authentication required (storage/unauthenticated). Please sign in again with an authorized admin Google account.';
  }
  if (code === 'storage/unauthorized' || lower.includes('storage/unauthorized')) {
    return 'Permission denied (storage/unauthorized). Only authorized admins (godrikuop@gmail.com or riddhisiddhiyatraclub@gmail.com) can upload MP4/WEBM videos up to 20 MB.';
  }
  if (
    code === 'storage/bucket-not-found' ||
    lower.includes('storage/bucket-not-found') ||
    lower.includes('does not exist') ||
    (code === 'storage/unknown' && (lower.includes('404') || lower.includes('not found')))
  ) {
    return `Firebase Storage bucket "${FIREBASE_STORAGE_BUCKET}" was not found (storage/bucket-not-found). Enable Firebase Storage in Firebase Console for project ${FIREBASE_PROJECT_ID}.`;
  }
  if (code === 'storage/quota-exceeded' || lower.includes('storage/quota-exceeded')) {
    return 'Storage quota exceeded (storage/quota-exceeded). Free up storage space or check Firebase billing/quota limits.';
  }
  if (code === 'storage/retry-limit-exceeded' || lower.includes('storage/retry-limit-exceeded')) {
    return 'Upload timed out after multiple retries (storage/retry-limit-exceeded). Please check your internet connection and retry.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('offline')) {
    return 'Network error during upload. Please verify your internet connection and retry.';
  }
  if (code === 'storage/unknown' || lower.includes('storage/unknown')) {
    return `Firebase Storage returned an unknown error (storage/unknown). Verify that Firebase Storage is enabled for bucket "${FIREBASE_STORAGE_BUCKET}" and Storage Rules are deployed.`;
  }
  if (code) {
    return `${rawMsg || 'Upload failed.'} (${code})`;
  }
  return rawMsg || 'Video upload failed. Please try again.';
}

/**
 * Checks whether the configured Firebase Storage bucket actually exists in Google Cloud.
 */
export async function fetchStorageBucketStatus(forceRefresh = false): Promise<StorageBucketStatus> {
  try {
    const res = await fetch(`/api/storage/status${forceRefresh ? '?refresh=1' : ''}`, {
      method: 'GET',
      cache: 'no-store',
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && contentType.includes('application/json')) {
      return (await res.json()) as StorageBucketStatus;
    }
  } catch {
    // Fall through to honest unknown status
  }
  return {
    projectId: FIREBASE_PROJECT_ID,
    storageBucket: FIREBASE_STORAGE_BUCKET,
    firebaseBucketExists: false,
    httpStatus: 0,
    message: `Could not verify Firebase Storage bucket (${FIREBASE_STORAGE_BUCKET}).`,
  };
}

async function readFileHeaderBase64Local(file: File, byteCount = 32): Promise<string> {
  const buf = await file.slice(0, byteCount).arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Resumable chunked upload to the app's Firebase-Auth-verified server video endpoint
 * used automatically when the Firebase Storage bucket has not been provisioned yet (HTTP 404).
 * Supports real-time progress, pause, resume, and cancel. Never stores binary video in Firestore.
 */
async function uploadVideoViaAuthorizedServer(
  file: File,
  onProgress?: (info: VideoUploadProgressInfo) => void,
  onControllerReady?: (controller: VideoUploadController) => void
): Promise<{ downloadUrl: string; storagePath: string; backend: 'server_storage' }> {
  const user = auth.currentUser;
  if (!user) {
    throw new CodedUploadError('storage/unauthenticated', 'Please sign in as an authorized admin.');
  }
  const idToken = await user.getIdToken();
  const headerBase64 = await readFileHeaderBase64Local(file, 32);

  let paused = false;
  let canceled = false;
  let resumeWaiter: (() => void) | null = null;
  let activeAbort: AbortController | null = null;
  let sessionId = '';

  const controller: VideoUploadController = {
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
      if (resumeWaiter) {
        const fn = resumeWaiter;
        resumeWaiter = null;
        fn();
      }
    },
    cancel: () => {
      canceled = true;
      paused = false;
      if (resumeWaiter) {
        const fn = resumeWaiter;
        resumeWaiter = null;
        fn();
      }
      if (activeAbort) {
        try {
          activeAbort.abort();
        } catch {
          // ignore
        }
      }
      if (sessionId) {
        void fetch(`/api/admin/videos/upload/${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => {});
      }
    },
  };
  onControllerReady?.(controller);

  const waitIfPaused = async (bytesTransferred: number) => {
    while (paused && !canceled) {
      onProgress?.({
        percent: Math.min(99, Math.round((bytesTransferred / file.size) * 100)),
        bytesTransferred,
        totalBytes: file.size,
        state: 'paused',
        backend: 'server_storage',
      });
      await new Promise<void>((resolve) => {
        resumeWaiter = resolve;
      });
    }
    if (canceled) {
      throw new CodedUploadError('storage/canceled', 'Upload canceled by administrator.');
    }
  };

  // Step 1: Initialize upload session
  const initRes = await fetch('/api/admin/videos/upload/init', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fileName: file.name.slice(0, 180),
      mimeType: file.type,
      sizeBytes: file.size,
      headerBase64,
    }),
  });
  const initData = (await initRes.json().catch(() => ({}))) as {
    sessionId?: string;
    maxChunkBytes?: number;
    code?: string;
    error?: string;
  };
  if (!initRes.ok || !initData.sessionId) {
    throw new CodedUploadError(
      initData.code || (initRes.status === 401 ? 'storage/unauthenticated' : initRes.status === 403 ? 'storage/unauthorized' : 'storage/unknown'),
      initData.error || 'Could not initialize video upload.'
    );
  }

  sessionId = initData.sessionId;
  const chunkSize = Math.min(1024 * 1024, Math.max(256 * 1024, initData.maxChunkBytes || 1024 * 1024));
  let offset = 0;

  // Step 2: Upload binary chunks sequentially with real-time progress, pause, resume, cancel
  while (offset < file.size) {
    await waitIfPaused(offset);
    const end = Math.min(file.size, offset + chunkSize);
    const chunkBlob = file.slice(offset, end);

    activeAbort = new AbortController();
    let chunkRes: Response;
    try {
      chunkRes = await fetch(`/api/admin/videos/upload/${encodeURIComponent(sessionId)}/chunk`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Upload-Offset': String(offset),
          Authorization: `Bearer ${idToken}`,
        },
        body: chunkBlob,
        signal: activeAbort.signal,
      });
    } catch (err) {
      if (canceled) {
        throw new CodedUploadError('storage/canceled', 'Upload canceled by administrator.');
      }
      throw err;
    } finally {
      activeAbort = null;
    }

    const chunkData = (await chunkRes.json().catch(() => ({}))) as {
      receivedBytes?: number;
      code?: string;
      error?: string;
    };
    if (!chunkRes.ok) {
      throw new CodedUploadError(
        chunkData.code || 'storage/unknown',
        chunkData.error || 'Failed to upload video chunk.'
      );
    }

    offset = typeof chunkData.receivedBytes === 'number' ? chunkData.receivedBytes : end;
    onProgress?.({
      percent: Math.min(99, Math.round((offset / file.size) * 100)),
      bytesTransferred: offset,
      totalBytes: file.size,
      state: paused ? 'paused' : 'running',
      backend: 'server_storage',
    });
  }

  await waitIfPaused(offset);

  // Step 3: Finalize upload & verify signature on disk
  const completeRes = await fetch(`/api/admin/videos/upload/${encodeURIComponent(sessionId)}/complete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const completeData = (await completeRes.json().catch(() => ({}))) as {
    downloadUrl?: string;
    storagePath?: string;
    code?: string;
    error?: string;
  };
  if (!completeRes.ok || !completeData.downloadUrl || !completeData.storagePath) {
    throw new CodedUploadError(
      completeData.code || 'storage/unknown',
      completeData.error || 'Failed to finalize uploaded video.'
    );
  }

  onProgress?.({
    percent: 100,
    bytesTransferred: file.size,
    totalBytes: file.size,
    state: 'running',
    backend: 'server_storage',
  });

  return {
    downloadUrl: completeData.downloadUrl,
    storagePath: completeData.storagePath,
    backend: 'server_storage',
  };
}

/**
 * Uploads an authorized admin homepage looping background video (MP4/WEBM, max 20 MB per file).
 * Uses Firebase Storage uploadBytesResumable with progress, pause, resume, and cancel when the
 * configured bucket is provisioned; automatically uses Firebase-Auth-verified resumable server
 * video storage if Firebase Storage bucket returns HTTP 404 (not yet enabled in Firebase Console).
 * Never stores video binary data in Firestore.
 */
export async function uploadPublicVideoWithProgress(
  file: File,
  onProgress?: (info: VideoUploadProgressInfo) => void,
  onControllerReady?: (controller: VideoUploadController) => void
): Promise<{ downloadUrl: string; storagePath: string; backend: 'firebase_storage' | 'server_storage' }> {
  // 1. Verify authorized admin session BEFORE uploading
  if (!auth.currentUser) {
    throw new CodedUploadError(
      'storage/unauthenticated',
      'Admin sign-in is required before uploading videos.'
    );
  }
  if (!isAuthorizedAdminUser(auth.currentUser)) {
    throw new CodedUploadError(
      'storage/unauthorized',
      'Only authorized administrator accounts can upload homepage videos.'
    );
  }

  // 2. Enforce strict 20 MB per file limit & MP4/WEBM type BEFORE uploading
  if (file.size <= 0) {
    throw new CodedUploadError('invalid-file', 'Selected video file is empty.');
  }
  if (file.size > MAX_STORAGE_FILE_BYTES) {
    throw new CodedUploadError('file-size-exceeded', 'Maximum file size allowed: 20 MB per file.');
  }
  if (file.type !== 'video/mp4' && file.type !== 'video/webm') {
    throw new CodedUploadError(
      'invalid-file-type',
      'Unsupported video format. Please select an MP4 or WEBM video file.'
    );
  }

  // 3. Check real Firebase Storage bucket availability (never guess bucket name)
  const bucketStatus = await fetchStorageBucketStatus();
  if (!bucketStatus.firebaseBucketExists) {
    console.warn(
      `[StorageUploadDiagnostic] Firebase bucket ${bucketStatus.storageBucket || 'unset'} returned HTTP ${bucketStatus.httpStatus} (not provisioned). Using authorized server video storage.`
    );
    return uploadVideoViaAuthorizedServer(file, onProgress, onControllerReady);
  }

  // 4. Primary path: Firebase Cloud Storage resumable upload (uploadBytesResumable)
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const storagePath = `public-videos/${Date.now()}_${safeName}`;
  const objectRef = ref(storage, storagePath);
  const task = uploadBytesResumable(objectRef, file, {
    contentType: file.type,
    cacheControl: 'public, max-age=31536000',
  });

  onControllerReady?.({
    pause: () => {
      try {
        task.pause();
      } catch {
        // ignore
      }
    },
    resume: () => {
      try {
        task.resume();
      } catch {
        // ignore
      }
    },
    cancel: () => {
      try {
        task.cancel();
      } catch {
        // ignore
      }
    },
  });

  try {
    await new Promise<void>((resolve, reject) => {
      task.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            const percent = Math.min(
              99,
              Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
            );
            onProgress?.({
              percent,
              bytesTransferred: snapshot.bytesTransferred,
              totalBytes: snapshot.totalBytes,
              state: snapshot.state === 'paused' ? 'paused' : 'running',
              backend: 'firebase_storage',
            });
          }
        },
        (err) => reject(err),
        () => {
          onProgress?.({
            percent: 100,
            bytesTransferred: file.size,
            totalBytes: file.size,
            state: 'running',
            backend: 'firebase_storage',
          });
          resolve();
        }
      );
    });

    const downloadUrl = await getDownloadURL(objectRef);
    return { downloadUrl, storagePath, backend: 'firebase_storage' };
  } catch (err) {
    // Re-throw with clear formatted Firebase Storage error code
    throw new CodedUploadError(
      (err as { code?: string })?.code || 'storage/unknown',
      formatStorageUploadError(err),
      (err as { serverResponse?: string })?.serverResponse
    );
  }
}

/**
 * Uploads private customer document (up to 20 MB) to private-documents/{bookingId}/{docId}.
 * Never generates a public download URL. Times out cleanly so booking submission never hangs.
 */
export async function uploadPrivateDocToStorageIfEnabled(
  blob: Blob,
  bookingId: string,
  docId: string,
  mimeType: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  try {
    const status = await fetchStorageBucketStatus();
    if (!status.firebaseBucketExists) {
      return '';
    }
    const path = `private-documents/${bookingId}/${docId}`;
    const objectRef = ref(storage, path);
    const task = uploadBytesResumable(objectRef, blob, { contentType: mimeType });
    const timeoutMs = blob.size > 2 * 1024 * 1024 ? 45000 : 15000;
    await runResumableUploadWithTimeout(task, timeoutMs, onProgress);
    return path;
  } catch (err) {
    console.warn('Private document Storage upload unavailable:', (err as { code?: string })?.code || 'unknown');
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
 * Admin-only best-effort deletion of a stored video/media object (supports both Firebase Storage
 * and authorized server-backed video storage).
 */
export async function deleteStorageObjectBestEffort(storagePath: string): Promise<void> {
  if (!storagePath) return;
  try {
    if (storagePath.startsWith('server-videos/')) {
      const fileName = storagePath.slice('server-videos/'.length);
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken && fileName) {
        await fetch(`/api/admin/videos/${encodeURIComponent(fileName)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${idToken}` },
        });
      }
      return;
    }
    const objectRef = ref(storage, storagePath);
    await deleteObject(objectRef);
  } catch (err) {
    console.warn('Best-effort Storage delete skipped:', (err as { code?: string })?.code || 'unknown');
  }
}
