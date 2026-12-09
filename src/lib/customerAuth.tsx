import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  FIREBASE_PROJECT_ID,
  handleFirestoreError,
  isAuthorizedAdminUser,
  OperationType,
} from './firebase';
import type {
  BookingRecord,
  CustomerProfile,
  RentalBookingRecord,
  RoomBookingRecord,
} from '../types/models';

export const PHONE_OTP_RESEND_SECONDS = 45;

export interface PhoneAuthErrorDetails {
  code: string;
  message: string;
  requiresVisibleCaptcha?: boolean;
  providerDisabled?: boolean;
  billingOrQuota?: boolean;
  canRetry?: boolean;
}

export interface CustomerBookingsBundle {
  serviceBookings: BookingRecord[];
  roomBookings: RoomBookingRecord[];
  rentalBookings: RentalBookingRecord[];
}

export interface PhoneProviderStatus {
  projectId: string;
  phoneProviderEnabled: boolean | null;
  authorizedDomains: string[];
  checkedAt: number;
  detail: string;
}

/**
 * Extracts a clean 10-digit Indian mobile number from +91XXXXXXXXXX, 91XXXXXXXXXX, or XXXXXXXXXX.
 */
export function extractIndianMobile10(raw: string | null | undefined): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

/**
 * Validates and formats a 10-digit Indian mobile number to E.164 (+91XXXXXXXXXX).
 */
export function formatIndianPhoneE164(rawInput: string): {
  valid: boolean;
  mobile10: string;
  phoneE164: string;
  error?: string;
} {
  const mobile10 = extractIndianMobile10(rawInput);
  if (!/^[6-9][0-9]{9}$/.test(mobile10)) {
    return {
      valid: false,
      mobile10,
      phoneE164: '',
      error: 'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
    };
  }
  return {
    valid: true,
    mobile10,
    phoneE164: `+91${mobile10}`,
  };
}

/**
 * Strictly separates phone-authenticated customers from Google-authenticated administrators.
 */
export function isCustomerPhoneUser(user: User | null): boolean {
  if (!user) return false;
  if (isAuthorizedAdminUser(user)) return false;
  return Boolean(user.phoneNumber && user.phoneNumber.trim().length >= 10);
}

/**
 * Maps real Firebase Authentication Phone Provider errors into clear, honest user messages.
 */
export function mapPhoneAuthError(error: unknown): PhoneAuthErrorDetails {
  const errObj = error as { code?: string; message?: string } | null;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message : String(error || '');
  const lower = `${code} ${rawMessage}`.toLowerCase();

  if (code === 'auth/invalid-phone-number' || lower.includes('invalid_phone_number')) {
    return {
      code: code || 'auth/invalid-phone-number',
      message: 'Please enter a valid 10-digit Indian mobile number (+91).',
      canRetry: true,
    };
  }
  if (code === 'auth/missing-phone-number') {
    return {
      code,
      message: 'Please enter your 10-digit mobile number to receive an OTP.',
      canRetry: true,
    };
  }
  if (
    code === 'auth/invalid-verification-code' ||
    lower.includes('invalid_code') ||
    lower.includes('invalid verification code')
  ) {
    return {
      code: code || 'auth/invalid-verification-code',
      message: 'Incorrect OTP. Please double-check the 6-digit SMS code and try again.',
      canRetry: true,
    };
  }
  if (
    code === 'auth/code-expired' ||
    code === 'auth/session-expired' ||
    lower.includes('session_expired')
  ) {
    return {
      code: code || 'auth/code-expired',
      message: 'This OTP has expired. Tap RESEND OTP to get a fresh verification code.',
      canRetry: true,
    };
  }
  if (code === 'auth/too-many-requests' || lower.includes('too_many_attempts')) {
    return {
      code: code || 'auth/too-many-requests',
      message:
        'Too many OTP requests from this device or mobile number. Please wait a few minutes before trying again.',
      canRetry: false,
    };
  }
  if (code === 'auth/quota-exceeded' || lower.includes('quota_exceeded')) {
    return {
      code: code || 'auth/quota-exceeded',
      message:
        'Firebase SMS OTP quota has been reached for now. Please try again shortly or contact our support desk on WhatsApp.',
      billingOrQuota: true,
      canRetry: false,
    };
  }
  if (code === 'auth/billing-not-enabled' || lower.includes('billing_not_enabled')) {
    return {
      code: code || 'auth/billing-not-enabled',
      message:
        'Real SMS OTP delivery to +91 numbers requires the Firebase Blaze plan to be enabled in Firebase Console for this project.',
      billingOrQuota: true,
      canRetry: false,
    };
  }
  if (code === 'auth/operation-not-allowed' || lower.includes('operation_not_allowed')) {
    return {
      code: code || 'auth/operation-not-allowed',
      message: `Phone Number OTP sign-in is currently turned off in Firebase Console (project: ${FIREBASE_PROJECT_ID}). Enable Authentication → Sign-in method → Phone to send real SMS OTPs.`,
      providerDisabled: true,
      canRetry: false,
    };
  }
  if (code === 'auth/unauthorized-domain' || lower.includes('unauthorized_domain')) {
    return {
      code: code || 'auth/unauthorized-domain',
      message:
        'This domain is not authorized for Firebase Phone Auth. Add this domain in Firebase Console → Authentication → Settings → Authorized domains.',
      canRetry: false,
    };
  }
  if (
    code === 'auth/captcha-check-failed' ||
    code === 'auth/invalid-app-credential' ||
    code === 'auth/missing-app-credential' ||
    code === 'auth/app-not-authorized' ||
    lower.includes('recaptcha')
  ) {
    return {
      code: code || 'auth/captcha-check-failed',
      message:
        'Security verification (reCAPTCHA) did not complete. Please tick the "I am not a robot" box below and tap CONTINUE again.',
      requiresVisibleCaptcha: true,
      canRetry: true,
    };
  }
  if (code === 'auth/network-request-failed' || lower.includes('network')) {
    return {
      code: code || 'auth/network-request-failed',
      message: 'Network error while connecting to Firebase SMS service. Check your internet and try again.',
      canRetry: true,
    };
  }
  if (code === 'auth/user-disabled') {
    return {
      code,
      message: 'This account is currently disabled. Please contact Riddhi Siddhi Yatra Club support.',
      canRetry: false,
    };
  }

  return {
    code: code || 'auth/unknown',
    message:
      'Unable to complete SMS OTP verification right now. Please check your mobile number and try again.',
    canRetry: true,
  };
}

let activeRecaptchaVerifier: RecaptchaVerifier | null = null;
let activeRecaptchaContainerId: string | null = null;

/**
 * Safely destroys any existing Firebase RecaptchaVerifier instance and clears its DOM host
 * so resending OTP or switching from invisible to visible reCAPTCHA never throws a widget conflict.
 */
export function clearPhoneRecaptchaVerifier(containerId?: string): void {
  if (activeRecaptchaVerifier) {
    try {
      activeRecaptchaVerifier.clear();
    } catch {
      // Ignore cleanup errors if DOM node already unmounted
    }
    activeRecaptchaVerifier = null;
  }
  const targetId = containerId || activeRecaptchaContainerId;
  if (targetId && typeof document !== 'undefined') {
    const el = document.getElementById(targetId);
    if (el) {
      el.innerHTML = '';
    }
  }
  activeRecaptchaContainerId = null;
}

/**
 * Sends a real SMS OTP via Firebase Authentication Phone Provider (signInWithPhoneNumber).
 * NEVER generates or fakes an OTP locally.
 */
export async function sendRealFirebasePhoneOtp(
  rawIndianMobile: string,
  recaptchaContainerId: string,
  mode: 'invisible' | 'normal' = 'invisible',
  onCaptchaSolved?: () => void,
  onCaptchaExpired?: () => void
): Promise<{
  confirmationResult: ConfirmationResult;
  mobile10: string;
  phoneE164: string;
}> {
  const formatted = formatIndianPhoneE164(rawIndianMobile);
  if (!formatted.valid) {
    throw { code: 'auth/invalid-phone-number', message: formatted.error };
  }

  const host = typeof document !== 'undefined' ? document.getElementById(recaptchaContainerId) : null;
  if (!host) {
    throw new Error('reCAPTCHA container is not ready. Please reload and try again.');
  }

  // Always rebuild cleanly to avoid stale/expired reCAPTCHA tokens
  clearPhoneRecaptchaVerifier(recaptchaContainerId);

  auth.languageCode = 'en';

  const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
    size: mode,
    callback: () => {
      onCaptchaSolved?.();
    },
    'expired-callback': () => {
      onCaptchaExpired?.();
    },
  });

  activeRecaptchaVerifier = verifier;
  activeRecaptchaContainerId = recaptchaContainerId;

  try {
    const confirmationResult = await signInWithPhoneNumber(auth, formatted.phoneE164, verifier);
    return {
      confirmationResult,
      mobile10: formatted.mobile10,
      phoneE164: formatted.phoneE164,
    };
  } catch (err) {
    clearPhoneRecaptchaVerifier(recaptchaContainerId);
    throw err;
  }
}

/**
 * Verifies a 6-digit SMS OTP strictly through Firebase's ConfirmationResult.confirm().
 * NEVER verifies OTP manually in frontend code.
 */
export async function verifyRealFirebasePhoneOtp(
  confirmationResult: ConfirmationResult,
  sixDigitOtp: string
): Promise<User> {
  const cleaned = sixDigitOtp.replace(/\D/g, '');
  if (!/^[0-9]{6}$/.test(cleaned)) {
    throw {
      code: 'auth/invalid-verification-code',
      message: 'Please enter the complete 6-digit OTP sent to your mobile number.',
    };
  }
  const credential = await confirmationResult.confirm(cleaned);
  clearPhoneRecaptchaVerifier();
  return credential.user;
}

/**
 * Checks whether Firebase Phone Auth provider is enabled on the configured project (non-secret status check).
 */
export async function fetchPhoneProviderStatus(): Promise<PhoneProviderStatus | null> {
  try {
    const res = await fetch('/api/auth/phone-status', {
      method: 'GET',
      cache: 'no-store',
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && contentType.includes('application/json')) {
      return (await res.json()) as PhoneProviderStatus;
    }
  } catch {
    // Ignore diagnostic probe errors
  }
  return null;
}

/**
 * Creates or updates the verified customer's profile in Firestore (`customers/{uid}`).
 */
export async function upsertCustomerProfileRecord(
  user: User,
  preferredName?: string
): Promise<CustomerProfile | null> {
  if (!isCustomerPhoneUser(user) || !user.phoneNumber) return null;

  const uid = user.uid;
  const phoneE164 = user.phoneNumber.trim();
  const mobile = extractIndianMobile10(phoneE164);
  if (!/^[0-9]{10}$/.test(mobile)) return null;

  const cleanName = (preferredName || '').trim().slice(0, 120);
  const customerRef = doc(db, 'customers', uid);

  try {
    const snap = await getDoc(customerRef);
    if (!snap.exists()) {
      const payload = {
        uid,
        mobile,
        phoneE164,
        name: cleanName,
        status: 'active' as const,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(customerRef, payload);
      return {
        uid,
        mobile,
        phoneE164,
        name: cleanName,
        status: 'active',
      };
    }

    const existing = snap.data() as CustomerProfile;
    const nextName = cleanName || existing.name || '';
    await updateDoc(customerRef, {
      name: nextName,
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      ...existing,
      uid,
      mobile: existing.mobile || mobile,
      phoneE164: existing.phoneE164 || phoneE164,
      name: nextName,
      status: existing.status || 'active',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `customers/${uid}`);
  }
}

/**
 * Reads the currently signed-in customer's profile from Firestore.
 */
export async function fetchCustomerProfileRecord(uid: string): Promise<CustomerProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'customers', uid));
    if (!snap.exists()) return null;
    return snap.data() as CustomerProfile;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `customers/${uid}`);
  }
}

/**
 * Updates the signed-in customer's display name in Firestore (`customers/{uid}`).
 */
export async function saveCustomerProfileName(
  uid: string,
  name: string
): Promise<void> {
  const cleanName = name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error('Please enter your full name (at least 2 characters).');
  }
  try {
    await updateDoc(doc(db, 'customers', uid), {
      name: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customers/${uid}`);
  }
}

/**
 * Silently updates the signed-in customer's profile name when they submit their first booking
 * if their profile name was still empty.
 */
export async function syncCustomerNameFromBookingBestEffort(customerName: string): Promise<void> {
  const user = auth.currentUser;
  if (!isCustomerPhoneUser(user) || !user) return;
  const cleanName = customerName.trim().slice(0, 120);
  if (cleanName.length < 2) return;
  try {
    const ref = doc(db, 'customers', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await upsertCustomerProfileRecord(user, cleanName);
      return;
    }
    const data = snap.data() as Partial<CustomerProfile>;
    if (!data.name || data.name.trim().length < 2) {
      await updateDoc(ref, {
        name: cleanName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal: never block a successful booking submission
  }
}

function createdAtMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const fn = (value as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn();
  }
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const sec = (value as { seconds?: number }).seconds;
    if (typeof sec === 'number') return sec * 1000;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

/**
 * Fetches ONLY the authenticated customer's own bookings across services, rooms, and bike rentals.
 * Uses single-field `where('customerUid', '==', uid)` + `limit(50)` (enforced by Firestore Security Rules).
 */
export async function fetchMyCustomerBookings(uid: string): Promise<CustomerBookingsBundle> {
  const currentUser = auth.currentUser;
  if (!currentUser || !isCustomerPhoneUser(currentUser) || currentUser.uid !== uid) {
    throw new Error('Please sign in with your verified mobile number to view your bookings.');
  }

  const [servicesSnap, roomsSnap, rentalsSnap] = await Promise.all([
    getDocs(query(collection(db, 'bookings'), where('customerUid', '==', uid), limit(50))).catch(
      (err) => handleFirestoreError(err, OperationType.LIST, 'bookings')
    ),
    getDocs(
      query(collection(db, 'room_bookings'), where('customerUid', '==', uid), limit(50))
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'room_bookings')),
    getDocs(
      query(collection(db, 'rental_bookings'), where('customerUid', '==', uid), limit(50))
    ).catch((err) => handleFirestoreError(err, OperationType.LIST, 'rental_bookings')),
  ]);

  const serviceBookings = servicesSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as BookingRecord) }))
    .sort((a, b) => createdAtMillis(b.createdAt) - createdAtMillis(a.createdAt));

  const roomBookings = roomsSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as RoomBookingRecord) }))
    .sort((a, b) => createdAtMillis(b.createdAt) - createdAtMillis(a.createdAt));

  const rentalBookings = rentalsSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as RentalBookingRecord) }))
    .sort((a, b) => createdAtMillis(b.createdAt) - createdAtMillis(a.createdAt));

  return {
    serviceBookings,
    roomBookings,
    rentalBookings,
  };
}

/**
 * Returns the verified customer UID if a phone-authenticated customer is currently signed in.
 * Returns undefined for guests or admin Google sessions so bookings never attach an invalid UID.
 */
export function getActiveCustomerUid(): string | undefined {
  const user = auth.currentUser;
  if (!isCustomerPhoneUser(user) || !user) return undefined;
  return user.uid;
}

interface CustomerAuthContextValue {
  user: User | null;
  authReady: boolean;
  isCustomerSignedIn: boolean;
  isAdminSignedIn: boolean;
  customerProfile: CustomerProfile | null;
  profileLoading: boolean;
  verifiedMobile10: string;
  verifiedPhoneE164: string;
  refreshProfile: () => Promise<CustomerProfile | null>;
  saveCustomerName: (name: string) => Promise<void>;
  signOutCustomer: () => Promise<void>;
}

const CustomerAuthContext = createContext<CustomerAuthContextValue | null>(null);

export function CustomerAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const isAdminSignedIn = isAuthorizedAdminUser(user);
  const isCustomerSignedIn = isCustomerPhoneUser(user);

  const verifiedPhoneE164 = isCustomerSignedIn && user?.phoneNumber ? user.phoneNumber : '';
  const verifiedMobile10 = verifiedPhoneE164 ? extractIndianMobile10(verifiedPhoneE164) : '';

  const loadOrCreateProfile = useCallback(async (activeUser: User): Promise<CustomerProfile | null> => {
    if (!isCustomerPhoneUser(activeUser)) {
      setCustomerProfile(null);
      return null;
    }
    setProfileLoading(true);
    try {
      const existing = await fetchCustomerProfileRecord(activeUser.uid);
      if (existing) {
        setCustomerProfile(existing);
        return existing;
      }
      const created = await upsertCustomerProfileRecord(activeUser);
      setCustomerProfile(created);
      return created;
    } catch (err) {
      console.warn('Unable to sync customer profile:', err);
      // Still keep minimal verified phone identity from Firebase Auth token
      const fallback: CustomerProfile = {
        uid: activeUser.uid,
        mobile: extractIndianMobile10(activeUser.phoneNumber || ''),
        phoneE164: activeUser.phoneNumber || '',
        name: '',
        status: 'active',
      };
      setCustomerProfile(fallback);
      return fallback;
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser && isCustomerPhoneUser(currentUser)) {
        void loadOrCreateProfile(currentUser);
      } else {
        setCustomerProfile(null);
        setProfileLoading(false);
      }
    });
    return unsub;
  }, [loadOrCreateProfile]);

  const refreshProfile = useCallback(async (): Promise<CustomerProfile | null> => {
    if (!user || !isCustomerPhoneUser(user)) return null;
    return loadOrCreateProfile(user);
  }, [user, loadOrCreateProfile]);

  const saveCustomerName = useCallback(
    async (name: string): Promise<void> => {
      if (!user || !isCustomerPhoneUser(user)) {
        throw new Error('Please login with your mobile number first.');
      }
      const cleanName = name.trim().slice(0, 120);
      if (cleanName.length < 2) {
        throw new Error('Please enter your name (at least 2 characters).');
      }
      const existing = await fetchCustomerProfileRecord(user.uid);
      if (!existing) {
        const created = await upsertCustomerProfileRecord(user, cleanName);
        setCustomerProfile(created);
      } else {
        await saveCustomerProfileName(user.uid, cleanName);
        setCustomerProfile((prev) =>
          prev
            ? { ...prev, name: cleanName }
            : {
                uid: user.uid,
                mobile: extractIndianMobile10(user.phoneNumber || ''),
                phoneE164: user.phoneNumber || '',
                name: cleanName,
                status: 'active',
              }
        );
      }
    },
    [user]
  );

  const signOutCustomer = useCallback(async (): Promise<void> => {
    clearPhoneRecaptchaVerifier();
    await signOut(auth);
    setCustomerProfile(null);
  }, []);

  const value = useMemo<CustomerAuthContextValue>(
    () => ({
      user,
      authReady,
      isCustomerSignedIn,
      isAdminSignedIn,
      customerProfile,
      profileLoading,
      verifiedMobile10,
      verifiedPhoneE164,
      refreshProfile,
      saveCustomerName,
      signOutCustomer,
    }),
    [
      user,
      authReady,
      isCustomerSignedIn,
      isAdminSignedIn,
      customerProfile,
      profileLoading,
      verifiedMobile10,
      verifiedPhoneE164,
      refreshProfile,
      saveCustomerName,
      signOutCustomer,
    ]
  );

  return <CustomerAuthContext.Provider value={value}>{children}</CustomerAuthContext.Provider>;
}

export function useCustomerAuth(): CustomerAuthContextValue {
  const ctx = useContext(CustomerAuthContext);
  if (!ctx) {
    throw new Error('useCustomerAuth must be used inside CustomerAuthProvider.');
  }
  return ctx;
}
