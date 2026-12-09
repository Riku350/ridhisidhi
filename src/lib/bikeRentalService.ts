import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  uploadPrivateDocToStorageIfEnabled,
} from './firebase';
import {
  DEFAULT_DEPOSIT_REFUND_POLICY,
  DEFAULT_RENTAL_TERMS,
  DEFAULT_RENTAL_VEHICLES_TEMPLATES,
} from './defaults';
import {
  getActiveCustomerUid,
  syncCustomerNameFromBookingBestEffort,
} from './customerAuth';
import type {
  Offer,
  PaymentStatus,
  RentalBookingLookupRecord,
  RentalBookingRecord,
  RentalBookingStatus,
  RentalDateLock,
  RentalDepositStatus,
  RentalPrivateDocumentRecord,
  RentalUploadedDocDraft,
  RentalVehicle,
  RentalVehiclePrivate,
  TimelineEntry,
  VehicleCategory,
} from '../types/models';
import { dataUrlToBlob, formatINR, normalizeDigits } from './utils';
import {
  computeLookupHashWithFallback,
  prepareBikeRentalWithFallback,
} from './bookingEngine';

export const RENTAL_STATUS_STEPS: RentalBookingStatus[] = [
  'Booking Request Submitted',
  'Admin Verification Pending',
  'Documents Verification',
  'Payment Pending',
  'Booking Confirmed',
  'Vehicle Handed Over',
  'Vehicle Returned',
  'Deposit Refund Pending',
  'Booking Completed',
];

export const ALL_RENTAL_STATUSES: RentalBookingStatus[] = [
  ...RENTAL_STATUS_STEPS,
  'Booking Rejected',
  'Booking Cancelled',
];

export const VEHICLE_CATEGORY_LABELS: Record<VehicleCategory, string> = {
  scooty: 'Scooty',
  scooter: 'Scooter',
  motorcycle: 'Motorcycle',
  premium_bike: 'Premium Bike',
  other: 'Other Vehicles',
};

export interface PublicBikeRentalData {
  vehicles: RentalVehicle[];
  dateLocks: RentalDateLock[];
  hasDbVehicles: boolean;
  loadError?: string;
}

export async function fetchPublicBikeRentalData(): Promise<PublicBikeRentalData> {
  try {
    const [vehiclesSnap, locksSnap] = await Promise.all([
      getDocs(query(collection(db, 'rental_vehicles'), limit(100))),
      getDocs(query(collection(db, 'rental_date_locks'), limit(500))),
    ]);

    const dbVehicles: RentalVehicle[] = vehiclesSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<RentalVehicle, 'id'>) }))
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

    const dateLocks: RentalDateLock[] = locksSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RentalDateLock, 'id'>),
    }));

    return {
      vehicles: dbVehicles,
      dateLocks,
      hasDbVehicles: dbVehicles.length > 0,
    };
  } catch (err) {
    console.error('[BikeRental] Failed to load live vehicles from Firestore:', err instanceof Error ? err.message : 'unknown');
    return {
      vehicles: [],
      dateLocks: [],
      hasDbVehicles: false,
      loadError: 'Unable to load live vehicle availability right now. Please tap Retry or contact us.',
    };
  }
}

export interface LiveVehicleAvailabilityResult {
  available: boolean;
  reason?: string;
  lockedDates: string[];
  conflictingDates: string[];
}

/**
 * Checks real-time vehicle status and date locks directly in Firebase Firestore
 * right before preparing or finalizing a bike rental booking.
 */
export async function checkLiveVehicleAvailabilityFromFirestore(
  vehicleId: string,
  startDate: string,
  returnDate: string
): Promise<LiveVehicleAvailabilityResult> {
  const requestedDates = enumerateRentalDateRange(startDate, returnDate);
  if (requestedDates.length === 0) {
    return {
      available: false,
      reason: 'Please select valid pickup and return dates.',
      lockedDates: [],
      conflictingDates: [],
    };
  }

  let vehicleSnap;
  let locksSnap;
  try {
    [vehicleSnap, locksSnap] = await Promise.all([
      getDoc(doc(db, 'rental_vehicles', vehicleId)),
      getDocs(query(collection(db, 'rental_date_locks'), where('vehicleId', '==', vehicleId), limit(300))),
    ]);
  } catch {
    throw new Error(
      'Unable to verify live vehicle availability with the database right now. Please check your internet connection and try again.'
    );
  }

  if (!vehicleSnap.exists()) {
    return {
      available: false,
      reason: 'This vehicle is no longer available in our fleet. Please select another vehicle or contact us.',
      lockedDates: [],
      conflictingDates: [],
    };
  }

  const liveVehicle = vehicleSnap.data() as Partial<RentalVehicle>;
  if (liveVehicle.active === false) {
    return {
      available: false,
      reason: 'This vehicle is currently inactive. Please select another available vehicle.',
      lockedDates: [],
      conflictingDates: [],
    };
  }
  if (liveVehicle.availabilityStatus !== 'available') {
    const statusReason =
      liveVehicle.availabilityStatus === 'maintenance'
        ? 'This vehicle is currently under maintenance. Please choose another available vehicle.'
        : 'This vehicle is currently marked unavailable. Please choose another available vehicle or contact us.';
    return {
      available: false,
      reason: statusReason,
      lockedDates: [],
      conflictingDates: [],
    };
  }

  const lockedDates = locksSnap.docs
    .map((d) => String((d.data() as Partial<RentalDateLock>).date || ''))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const lockedSet = new Set(lockedDates);
  const conflictingDates = requestedDates.filter((d) => lockedSet.has(d));

  if (conflictingDates.length > 0) {
    return {
      available: false,
      reason: `This vehicle is already booked or blocked on ${conflictingDates.map(formatDateReadable).join(', ')}. Please pick different dates or another available vehicle.`,
      lockedDates,
      conflictingDates,
    };
  }

  return {
    available: true,
    lockedDates,
    conflictingDates: [],
  };
}

export function enumerateRentalDateRange(startDate: string, returnDate: string): string[] {
  const out: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(returnDate)) {
    return out;
  }
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${returnDate}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime()) || end < cursor) return out;
  let guard = 0;
  while (cursor <= end && guard < 62) {
    out.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return out;
}

export function formatTime12Hour(time24: string): string {
  const parts = time24.split(':');
  if (parts.length < 2) return time24;
  const h = Number(parts[0]);
  const m = parts[1];
  if (Number.isNaN(h)) return time24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${m} ${suffix}`;
}

export function formatDateReadable(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
}

export interface HindiWhatsAppPayload {
  customerName: string;
  mobile: string;
  vehicleName: string;
  startDate: string;
  startTime: string;
  returnDate: string;
  returnTime: string;
  pickupLocation: string;
  returnLocation: string;
  documentStatus: string;
  rentalAmount: number;
  deposit: number;
  totalAmount: number;
  bookingId: string;
}

/**
 * Generates the exact Hindi WhatsApp booking message with all real customer values filled in.
 * Never returns empty placeholders or sample values.
 */
export function buildHindiRentalWhatsAppMessage(data: HindiWhatsAppPayload): string {
  const fmtMoney = (n: number) => Math.round(Math.max(0, n)).toLocaleString('en-IN');
  const startTimeLabel = formatTime12Hour(data.startTime);
  const returnTimeLabel = formatTime12Hour(data.returnTime);

  return [
    'नमस्ते RIDDHI SIDDHI YATRA CLUB 🙏',
    '',
    'मुझे आपकी बाइक / स्कूटी किराये पर बुक करनी है।',
    '',
    'मेरी बुकिंग की जानकारी:',
    '',
    `👤 ग्राहक का नाम: ${data.customerName.trim()}`,
    '',
    `📱 मोबाइल नंबर: ${data.mobile.trim()}`,
    '',
    `🏍️ वाहन का नाम: ${data.vehicleName.trim()}`,
    '',
    `📅 लेने की तारीख: ${formatDateReadable(data.startDate)}`,
    '',
    `⏰ लेने का समय: ${startTimeLabel}`,
    '',
    `📅 वापस करने की तारीख: ${formatDateReadable(data.returnDate)}`,
    '',
    `⏰ वापस करने का समय: ${returnTimeLabel}`,
    '',
    `📍 पिकअप लोकेशन: ${data.pickupLocation.trim()}`,
    '',
    `📍 वापसी लोकेशन: ${data.returnLocation.trim()}`,
    '',
    `🪪 ड्राइविंग लाइसेंस: ${data.documentStatus.trim()}`,
    '',
    `💰 किराया: ₹${fmtMoney(data.rentalAmount)}`,
    '',
    `🔐 सिक्योरिटी डिपॉजिट: ₹${fmtMoney(data.deposit)}`,
    '',
    `💵 कुल राशि: ₹${fmtMoney(data.totalAmount)}`,
    '',
    `🆔 बुकिंग आईडी: ${data.bookingId.trim()}`,
    '',
    'कृपया मेरी बुकिंग की उपलब्धता और आगे की प्रक्रिया बता दीजिए।',
    '',
    'धन्यवाद!',
    '',
    'RIDDHI SIDDHI YATRA CLUB',
    '📍 Laxman Jhula, Rishikesh',
  ].join('\n');
}

export interface PrepareRentalRequest {
  vehicleId: string;
  customerName: string;
  mobile: string;
  whatsapp: string;
  currentAddress: string;
  riderAge: number;
  minAge: number;
  startDate: string;
  startTime: string;
  returnDate: string;
  returnTime: string;
  billingMode: 'daily' | 'hourly';
  perDayPrice: number;
  perHourPrice: number;
  securityDeposit: number;
  additionalCharges: number;
  requiresDrivingLicence: boolean;
  drivingLicenceNumber: string;
  unavailableDates: string[];
  offer: Offer | null;
  allowPartialPayment: boolean;
  advancePaymentPercent: number;
  upiId?: string;
  upiDisplayName?: string;
  idempotencyKey: string;
}

export interface PrepareRentalResponse {
  bookingId: string;
  lookupKey: string;
  billingMode: 'daily' | 'hourly';
  durationDays: number;
  durationHours: number;
  lockedDates: string[];
  rentalCharges: number;
  additionalCharges: number;
  discountAmount: number;
  securityDeposit: number;
  totalRequired: number;
  advancePayment: number;
  remainingAmount: number;
  upiUri: string;
  qrDataUrl: string;
}

export async function prepareBikeRentalBooking(
  payload: PrepareRentalRequest
): Promise<PrepareRentalResponse> {
  // 1. Live Firestore check of vehicle status + locked dates (never rely on stale client cache)
  const liveAvailability = await checkLiveVehicleAvailabilityFromFirestore(
    payload.vehicleId,
    payload.startDate,
    payload.returnDate
  );
  if (!liveAvailability.available) {
    throw new Error(
      liveAvailability.reason ||
        'Selected vehicle is not available for these dates. Please choose different dates or another vehicle.'
    );
  }

  // Merge fresh Firestore locks with any passed dates so both server & local checks have 100% live data
  const mergedUnavailableDates = Array.from(
    new Set([...(payload.unavailableDates || []), ...liveAvailability.lockedDates])
  );

  // 2. Prepare booking ID, pricing, lookup hash, and UPI QR via Express API with resilient local parity engine
  return prepareBikeRentalWithFallback({
    ...payload,
    unavailableDates: mergedUnavailableDates,
  });
}

export interface SubmitBikeRentalInput {
  prepared: PrepareRentalResponse;
  vehicle: RentalVehicle;
  customerName: string;
  mobile: string;
  whatsapp: string;
  email: string;
  currentAddress: string;
  riderAge: number;
  startDate: string;
  startTime: string;
  returnDate: string;
  returnTime: string;
  pickupLocation: string;
  returnLocation: string;
  drivingLicenceNumber: string;
  licenceFrontDoc: RentalUploadedDocDraft | null;
  licenceBackDoc: RentalUploadedDocDraft | null;
  additionalIdType: string;
  additionalIdNumber: string;
  additionalIdDoc: RentalUploadedDocDraft | null;
  livePhotoDoc: RentalUploadedDocDraft | null;
  documentStatus: string;
  offerCode: string;
  agreedToRentalTerms: boolean;
}

export async function submitBikeRentalBooking(
  input: SubmitBikeRentalInput
): Promise<{ bookingId: string; lookupKey: string; record: RentalBookingRecord }> {
  const { prepared, vehicle } = input;
  const bookingId = prepared.bookingId;
  const nowIso = new Date().toISOString();

  // Re-verify live vehicle availability & overlapping locks in Firestore immediately before committing
  const liveCheck = await checkLiveVehicleAvailabilityFromFirestore(
    vehicle.id,
    input.startDate,
    input.returnDate
  );
  if (!liveCheck.available) {
    throw new Error(
      liveCheck.reason ||
        'This vehicle is no longer available for your selected dates. Please pick different dates or another vehicle.'
    );
  }

  // Attempt private Firebase Storage upload for each customer document (strictly private path, never public URL)
  const uploadedDocs: RentalUploadedDocDraft[] = [];
  for (const d of [
    input.licenceFrontDoc,
    input.licenceBackDoc,
    input.additionalIdDoc,
    input.livePhotoDoc,
  ]) {
    if (!d) continue;
    let storagePath = d.storagePath || '';
    const uploadSource: Blob | null = d.rawFile || (d.dataUrl ? dataUrlToBlob(d.dataUrl) : null);
    if (!storagePath && uploadSource) {
      storagePath = await uploadPrivateDocToStorageIfEnabled(uploadSource, bookingId, d.docId, d.mimeType);
    }
    const safeDataUrl = d.dataUrl ? d.dataUrl.slice(0, 699000) : undefined;
    if (!storagePath && !safeDataUrl) {
      throw new Error(
        `Could not upload "${d.fileName}" to secure document storage. Please retry or upload a JPG/PNG photo of the document.`
      );
    }
    uploadedDocs.push({ ...d, dataUrl: safeDataUrl, storagePath: storagePath || undefined });
  }

  const batch = writeBatch(db);

  const customerUid = getActiveCustomerUid();
  const rentalBookingDoc: Record<string, unknown> = {
    bookingId,
    lookupKey: prepared.lookupKey,
    ...(customerUid ? { customerUid } : {}),
    vehicleId: vehicle.id,
    vehicleName: vehicle.name.slice(0, 120),
    vehicleBrand: vehicle.brand.slice(0, 80),
    vehicleModel: vehicle.model.slice(0, 80),
    vehicleCategory: vehicle.category,
    customerName: input.customerName.trim().slice(0, 120),
    mobile: normalizeDigits(input.mobile).slice(0, 15),
    whatsapp: normalizeDigits(input.whatsapp || input.mobile).slice(0, 15),
    currentAddress: input.currentAddress.trim().slice(0, 400),
    riderAge: input.riderAge,
    startDate: input.startDate,
    startTime: input.startTime,
    returnDate: input.returnDate,
    returnTime: input.returnTime,
    pickupLocation: input.pickupLocation.trim().slice(0, 250),
    returnLocation: input.returnLocation.trim().slice(0, 250),
    billingMode: prepared.billingMode,
    durationDays: prepared.durationDays,
    durationHours: prepared.durationHours,
    documentStatus: input.documentStatus.trim().slice(0, 120),
    rentalCharges: prepared.rentalCharges,
    additionalCharges: prepared.additionalCharges,
    discountAmount: prepared.discountAmount,
    securityDeposit: prepared.securityDeposit,
    totalRequired: prepared.totalRequired,
    advancePayment: prepared.advancePayment,
    remainingAmount: prepared.remainingAmount,
    paymentStatus: 'Payment Verification Pending' as PaymentStatus,
    depositStatus: 'Not Collected' as RentalDepositStatus,
    bookingStatus: 'Booking Request Submitted' as RentalBookingStatus,
    agreedToRentalTerms: true,
    adminNotes: '',
    rejectionReason: '',
    lockedDates: prepared.lockedDates,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.email.trim()) rentalBookingDoc.email = input.email.trim().slice(0, 160);
  if (input.drivingLicenceNumber.trim()) {
    rentalBookingDoc.drivingLicenceNumber = input.drivingLicenceNumber.trim().toUpperCase().slice(0, 40);
  }
  if (input.licenceFrontDoc?.docId) rentalBookingDoc.licenceFrontDocId = input.licenceFrontDoc.docId;
  if (input.licenceBackDoc?.docId) rentalBookingDoc.licenceBackDocId = input.licenceBackDoc.docId;
  if (input.additionalIdType.trim()) rentalBookingDoc.additionalIdType = input.additionalIdType.trim().slice(0, 60);
  if (input.additionalIdNumber.trim()) {
    rentalBookingDoc.additionalIdNumber = input.additionalIdNumber.trim().slice(0, 60);
  }
  if (input.additionalIdDoc?.docId) rentalBookingDoc.additionalIdDocId = input.additionalIdDoc.docId;
  if (input.livePhotoDoc?.docId) rentalBookingDoc.livePhotoDocId = input.livePhotoDoc.docId;
  if (input.offerCode.trim()) rentalBookingDoc.offerCode = input.offerCode.trim().toUpperCase().slice(0, 40);

  batch.set(doc(db, 'rental_bookings', bookingId), rentalBookingDoc);

  // Private documents vault (admin-read only)
  for (const docItem of uploadedDocs) {
    const privatePayload: Record<string, unknown> = {
      bookingId,
      category: docItem.category,
      fileName: docItem.fileName.slice(0, 160),
      mimeType: docItem.mimeType,
      sizeBytes: Math.max(1, Math.min(20971520, docItem.sizeBytes)),
      createdAt: serverTimestamp(),
    };
    if (docItem.dataUrl) privatePayload.dataUrl = docItem.dataUrl.slice(0, 699000);
    if (docItem.storagePath) privatePayload.storagePath = docItem.storagePath;
    batch.set(doc(db, 'rental_private_documents', docItem.docId), privatePayload);
  }

  // Atomic per-day locks to prevent two customers from overlapping the same vehicle
  for (const dateStr of prepared.lockedDates) {
    const lockId = `${vehicle.id}_${dateStr}`;
    batch.set(doc(db, 'rental_date_locks', lockId), {
      vehicleId: vehicle.id,
      date: dateStr,
      bookingId,
      source: 'booking',
      createdAt: serverTimestamp(),
    });
  }

  // PII-minimized tracker document keyed by SHA-256(bookingId::mobile)
  const timeline: TimelineEntry[] = [
    {
      step: 'Booking Request Submitted',
      timestamp: nowIso,
      note: 'Request received. Awaiting admin verification of vehicle availability, documents, and payment.',
    },
  ];

  batch.set(doc(db, 'rental_booking_lookups', prepared.lookupKey), {
    bookingId,
    customerDisplayName: input.customerName.trim().slice(0, 120),
    vehicleName: vehicle.name.slice(0, 120),
    vehicleCategory: vehicle.category,
    startDate: input.startDate,
    startTime: input.startTime,
    returnDate: input.returnDate,
    returnTime: input.returnTime,
    pickupLocation: input.pickupLocation.trim().slice(0, 250),
    returnLocation: input.returnLocation.trim().slice(0, 250),
    durationDays: prepared.durationDays,
    durationHours: prepared.durationHours,
    rentalCharges: prepared.rentalCharges,
    additionalCharges: prepared.additionalCharges,
    discountAmount: prepared.discountAmount,
    securityDeposit: prepared.securityDeposit,
    totalRequired: prepared.totalRequired,
    advancePayment: prepared.advancePayment,
    remainingAmount: prepared.remainingAmount,
    paymentStatus: 'Payment Verification Pending',
    depositStatus: 'Not Collected',
    bookingStatus: 'Booking Request Submitted',
    timeline,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Audit log
  const logId = `rlog_${bookingId}_${Date.now()}`;
  batch.set(doc(db, 'booking_status_logs', logId), {
    bookingId,
    newStatus: 'Booking Request Submitted',
    actionType: 'rental_booking_submitted',
    actorEmail: 'customer',
    note: `Bike rental request for ${vehicle.name} (${prepared.durationDays}d, rental ${formatINR(prepared.rentalCharges)}, deposit ${formatINR(prepared.securityDeposit)})`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    void syncCustomerNameFromBookingBestEffort(input.customerName);
  } catch (err) {
    console.error('Bike rental booking commit failed:', err);
    // Verify whether an actual date lock collision happened rather than masking a real validation error
    try {
      const lockChecks = await Promise.all(
        prepared.lockedDates
          .slice(0, 8)
          .map((dateStr) => getDoc(doc(db, 'rental_date_locks', `${vehicle.id}_${dateStr}`)))
      );
      if (lockChecks.some((snap) => snap.exists())) {
        throw new Error(
          'One or more selected dates were just booked by another rider. Please refresh and choose different dates or another vehicle.'
        );
      }
    } catch (checkErr) {
      if (checkErr instanceof Error && checkErr.message.includes('just booked')) {
        throw checkErr;
      }
    }
    handleFirestoreError(err, OperationType.WRITE, `rental_bookings/${bookingId}`);
  }

  return {
    bookingId,
    lookupKey: prepared.lookupKey,
    record: {
      ...(rentalBookingDoc as unknown as RentalBookingRecord),
      id: bookingId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  };
}

export async function lookupBikeRentalBooking(
  bookingId: string,
  mobile: string
): Promise<RentalBookingLookupRecord | null> {
  const data = await computeLookupHashWithFallback(
    '/api/bike-rental/lookup-hash',
    bookingId,
    mobile,
    /^RSBR-[0-9]{4}-[A-Z0-9]{5,10}$/,
    'Invalid Bike Rental Booking ID format. Example: RSBR-2026-AB12CD'
  );
  try {
    const snap = await getDoc(doc(db, 'rental_booking_lookups', data.lookupKey));
    if (!snap.exists()) return null;
    return snap.data() as RentalBookingLookupRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `rental_booking_lookups/${data.lookupKey}`);
  }
}

// ============================================================================
// ADMIN BIKE RENTAL MANAGEMENT OPERATIONS
// ============================================================================

export interface AdminBikeRentalSnapshot {
  vehicles: RentalVehicle[];
  privateMap: Record<string, RentalVehiclePrivate>;
  bookings: RentalBookingRecord[];
  dateLocks: RentalDateLock[];
}

export async function fetchAdminBikeRentalData(): Promise<AdminBikeRentalSnapshot> {
  try {
    const [vehiclesSnap, privateSnap, bookingsSnap, locksSnap] = await Promise.all([
      getDocs(query(collection(db, 'rental_vehicles'), limit(150))),
      getDocs(query(collection(db, 'rental_vehicle_private'), limit(150))),
      getDocs(query(collection(db, 'rental_bookings'), orderBy('createdAt', 'desc'), limit(250))),
      getDocs(query(collection(db, 'rental_date_locks'), limit(600))),
    ]);

    const vehicles: RentalVehicle[] = vehiclesSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<RentalVehicle, 'id'>) }))
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

    const privateMap: Record<string, RentalVehiclePrivate> = {};
    for (const d of privateSnap.docs) {
      privateMap[d.id] = d.data() as RentalVehiclePrivate;
    }

    const bookings: RentalBookingRecord[] = bookingsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as RentalBookingRecord),
    }));

    const dateLocks: RentalDateLock[] = locksSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RentalDateLock, 'id'>),
    }));

    return { vehicles, privateMap, bookings, dateLocks };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'rental_bookings');
  }
}

export async function fetchRentalBookingDocuments(
  bookingId: string
): Promise<RentalPrivateDocumentRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'rental_private_documents'), where('bookingId', '==', bookingId), limit(20))
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RentalPrivateDocumentRecord, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'rental_private_documents');
  }
}

export async function adminInitializeStarterFleet(): Promise<void> {
  const batch = writeBatch(db);
  for (const v of DEFAULT_RENTAL_VEHICLES_TEMPLATES) {
    const { id, ...rest } = v;
    batch.set(doc(db, 'rental_vehicles', id), {
      ...rest,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'rental_vehicle_private', id), {
      vehicleId: id,
      registrationNumber: '',
      insuranceValidUntil: '',
      rcNote: 'Add official Uttarakhand RC registration number in Admin Edit Vehicle.',
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'rental_vehicles');
  }
}

export async function adminSaveRentalVehicle(
  vehicle: RentalVehicle,
  privateInfo: {
    registrationNumber: string;
    insuranceValidUntil?: string;
    rcNote?: string;
  }
): Promise<void> {
  const cleanSlug =
    (vehicle.slug || vehicle.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || `vehicle-${Date.now()}`;
  const id = vehicle.id || cleanSlug;

  const existingSnap = await getDoc(doc(db, 'rental_vehicles', id));
  const createdAtVal = existingSnap.exists()
    ? existingSnap.data().createdAt || serverTimestamp()
    : serverTimestamp();

  // Strictly public vehicle payload — registrationNumber is NEVER included here
  const publicPayload: Record<string, unknown> = {
    slug: cleanSlug,
    name: vehicle.name.trim().slice(0, 120),
    brand: vehicle.brand.trim().slice(0, 80),
    model: vehicle.model.trim().slice(0, 80),
    category: vehicle.category,
    images: (vehicle.images || []).filter(Boolean).slice(0, 10),
    description: (vehicle.description || '').trim().slice(0, 3000),
    perHourPrice: Math.max(0, Math.round(Number(vehicle.perHourPrice) || 0)),
    perDayPrice: Math.max(0, Math.round(Number(vehicle.perDayPrice) || 0)),
    securityDeposit: Math.max(0, Math.round(Number(vehicle.securityDeposit) || 0)),
    additionalCharges: Math.max(0, Math.round(Number(vehicle.additionalCharges) || 0)),
    availabilityStatus: vehicle.availabilityStatus,
    fuelPolicy: (vehicle.fuelPolicy || 'Same-to-same fuel level').trim().slice(0, 500),
    helmetAvailability: (vehicle.helmetAvailability || '2 ISI Helmets Included').trim().slice(0, 300),
    rentalTerms: (vehicle.rentalTerms || DEFAULT_RENTAL_TERMS).trim().slice(0, 4000),
    depositRefundPolicy: (vehicle.depositRefundPolicy || DEFAULT_DEPOSIT_REFUND_POLICY)
      .trim()
      .slice(0, 2000),
    pickupLocation: (
      vehicle.pickupLocation || 'Anand Dham Ashram, Near Paidal Marg, Laxman Jhula, Rishikesh'
    )
      .trim()
      .slice(0, 250),
    features: (vehicle.features || []).map((f) => f.trim()).filter(Boolean).slice(0, 20),
    minAge: Math.min(75, Math.max(18, Math.round(Number(vehicle.minAge) || 18))),
    requiresDrivingLicence: Boolean(vehicle.requiresDrivingLicence),
    requiresAdditionalId: Boolean(vehicle.requiresAdditionalId),
    requiresLivePhoto: Boolean(vehicle.requiresLivePhoto),
    active: Boolean(vehicle.active),
    sortOrder: Math.max(0, Math.min(999, Math.round(Number(vehicle.sortOrder) || 10))),
    createdAt: createdAtVal,
    updatedAt: serverTimestamp(),
  };

  const privatePayload: Record<string, unknown> = {
    vehicleId: id,
    registrationNumber: (privateInfo.registrationNumber || '').trim().toUpperCase().slice(0, 40),
    insuranceValidUntil: (privateInfo.insuranceValidUntil || '').trim().slice(0, 20),
    rcNote: (privateInfo.rcNote || '').trim().slice(0, 500),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'rental_vehicles', id), publicPayload);
  batch.set(doc(db, 'rental_vehicle_private', id), privatePayload);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rental_vehicles/${id}`);
  }
}

export async function adminDeleteRentalVehicle(vehicleId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'rental_vehicles', vehicleId));
  batch.delete(doc(db, 'rental_vehicle_private', vehicleId));
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `rental_vehicles/${vehicleId}`);
  }
}

export async function adminToggleVehicleDateBlock(
  vehicleId: string,
  dateStr: string,
  block: boolean,
  note = 'Blocked by Admin'
): Promise<void> {
  const lockId = `${vehicleId}_${dateStr}`;
  const ref = doc(db, 'rental_date_locks', lockId);
  try {
    if (block) {
      await setDoc(ref, {
        vehicleId,
        date: dateStr,
        bookingId: 'ADMIN_BLOCK',
        source: 'admin_block',
        note: note.slice(0, 200),
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rental_date_locks/${lockId}`);
  }
}

const RELEASE_LOCK_STATUSES: RentalBookingStatus[] = [
  'Booking Rejected',
  'Booking Cancelled',
  'Vehicle Returned',
  'Deposit Refund Pending',
  'Booking Completed',
];

export async function adminUpdateRentalBooking(params: {
  booking: RentalBookingRecord;
  bookingStatus: RentalBookingStatus;
  paymentStatus: PaymentStatus;
  depositStatus: RentalDepositStatus;
  depositCollectedAmount?: number;
  depositRefundedAmount?: number;
  depositRefundNote?: string;
  adminNotes?: string;
  rejectionReason?: string;
  adminEmail: string;
}): Promise<void> {
  const { booking } = params;
  const nowIso = new Date().toISOString();

  const lookupRef = doc(db, 'rental_booking_lookups', booking.lookupKey);
  const lookupSnap = await getDoc(lookupRef);
  const existingTimeline: TimelineEntry[] = lookupSnap.exists()
    ? (lookupSnap.data().timeline as TimelineEntry[]) || []
    : [];

  const noteParts: string[] = [];
  if (params.bookingStatus !== booking.bookingStatus) {
    noteParts.push(`Status: ${params.bookingStatus}`);
  }
  if (params.paymentStatus !== booking.paymentStatus) {
    noteParts.push(`Payment: ${params.paymentStatus}`);
  }
  if (params.depositStatus !== booking.depositStatus) {
    noteParts.push(`Deposit: ${params.depositStatus}`);
  }
  if (params.rejectionReason?.trim()) {
    noteParts.push(`Reason: ${params.rejectionReason.trim()}`);
  }

  const nextTimeline: TimelineEntry[] = [
    ...existingTimeline.slice(-18),
    {
      step: params.bookingStatus,
      timestamp: nowIso,
      note: noteParts.join(' • ') || 'Updated by administrator',
    },
  ];

  const batch = writeBatch(db);

  const bookingUpdate: Record<string, unknown> = {
    bookingStatus: params.bookingStatus,
    paymentStatus: params.paymentStatus,
    depositStatus: params.depositStatus,
    adminNotes: (params.adminNotes ?? booking.adminNotes ?? '').slice(0, 2000),
    rejectionReason: (params.rejectionReason ?? booking.rejectionReason ?? '').slice(0, 500),
    updatedAt: serverTimestamp(),
  };

  if (params.depositCollectedAmount !== undefined) {
    bookingUpdate.depositCollectedAmount = Math.max(0, Math.round(params.depositCollectedAmount));
  }
  if (params.depositRefundedAmount !== undefined) {
    bookingUpdate.depositRefundedAmount = Math.max(0, Math.round(params.depositRefundedAmount));
  }
  if (params.depositRefundNote !== undefined) {
    bookingUpdate.depositRefundNote = params.depositRefundNote.slice(0, 500);
  }

  batch.update(doc(db, 'rental_bookings', booking.bookingId), bookingUpdate);

  if (lookupSnap.exists()) {
    batch.update(lookupRef, {
      bookingStatus: params.bookingStatus,
      paymentStatus: params.paymentStatus,
      depositStatus: params.depositStatus,
      rejectionReason: (params.rejectionReason ?? booking.rejectionReason ?? '').slice(0, 500),
      timeline: nextTimeline,
      updatedAt: serverTimestamp(),
    });
  }

  // Automatically release vehicle date locks once rejected, cancelled, returned, or completed
  if (RELEASE_LOCK_STATUSES.includes(params.bookingStatus) && Array.isArray(booking.lockedDates)) {
    for (const dateStr of booking.lockedDates) {
      batch.delete(doc(db, 'rental_date_locks', `${booking.vehicleId}_${dateStr}`));
    }
  }

  const logId = `rlog_${booking.bookingId}_${Date.now()}`;
  batch.set(doc(db, 'booking_status_logs', logId), {
    bookingId: booking.bookingId,
    previousStatus: booking.bookingStatus,
    newStatus: params.bookingStatus,
    actionType: 'rental_admin_update',
    actorEmail: params.adminEmail || 'admin',
    note: (noteParts.join(' | ') || 'Admin updated bike rental booking').slice(0, 500),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rental_bookings/${booking.bookingId}`);
  }
}

export async function fetchAllRentalPrivateDocumentsAdmin(): Promise<RentalPrivateDocumentRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'rental_private_documents'), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => ({ ...(d.data() as RentalPrivateDocumentRecord), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'rental_private_documents');
  }
}

