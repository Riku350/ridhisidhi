/**
 * Firestore Security Rules Verification Specification (Dirty Dozen Suite)
 * Run with Firebase Emulator Suite & @firebase/rules-unit-testing when emulators are available.
 */

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Unauthorized Admin Read on Bookings',
    collectionPath: 'bookings/RSSC-2026-10001',
    operation: 'get',
    auth: { uid: 'user-1', email: 'attacker@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Admin Email Spoof',
    collectionPath: 'website_settings/main',
    operation: 'update',
    auth: { uid: 'spoof-1', email: 'godrikuop@gmail.com', email_verified: false },
    payload: { upiId: 'attacker@upi' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Forged Verified Payment on Create',
    collectionPath: 'bookings/RSSC-2026-AAAAA',
    operation: 'create',
    auth: null,
    payload: {
      bookingId: 'RSSC-2026-AAAAA',
      paymentStatus: 'Payment Verified',
      bookingStatus: 'Booking Confirmed',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Ghost Field Injection',
    collectionPath: 'bookings/RSSC-2026-AAAAB',
    operation: 'create',
    auth: null,
    payload: {
      bookingId: 'RSSC-2026-AAAAB',
      isAdminApproved: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned Booking Without Lookup Doc',
    collectionPath: 'bookings/RSSC-2026-AAAAC',
    operation: 'create',
    auth: null,
    payload: {
      bookingId: 'RSSC-2026-AAAAC',
      lookupKey: 'a'.repeat(64),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'PII Scraping on Private Documents',
    collectionPath: 'private_documents/doc_aadhaar_1',
    operation: 'get',
    auth: { uid: 'user-2', email: 'random@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Booking Lookup Enumeration',
    collectionPath: 'booking_lookups',
    operation: 'list',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client-Forged Timestamp',
    collectionPath: 'bookings/RSSC-2026-AAAAD',
    operation: 'create',
    auth: null,
    payload: {
      bookingId: 'RSSC-2026-AAAAD',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'ID Poisoning Attack',
    collectionPath: `bookings/${'x'.repeat(200)}`,
    operation: 'create',
    auth: null,
    payload: { bookingId: 'x'.repeat(200) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-Admin Price Tampering',
    collectionPath: 'packages/pkg-rafting-16km',
    operation: 'update',
    auth: { uid: 'user-3', email: 'customer@gmail.com', email_verified: true },
    payload: { price: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Customer Self-Approval Update',
    collectionPath: 'bookings/RSSC-2026-10001',
    operation: 'update',
    auth: null,
    payload: { bookingStatus: 'Booking Confirmed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Disallowed MIME Upload in Private Documents',
    collectionPath: 'private_documents/doc_bad_mime',
    operation: 'create',
    auth: null,
    payload: {
      bookingId: 'RSSC-2026-10001',
      category: 'id_front',
      fileName: 'exploit.html',
      mimeType: 'text/html',
      sizeBytes: 50000000,
    },
    expected: 'PERMISSION_DENIED',
  },
];
