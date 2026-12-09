import type { Offer } from '../types/models';

// ============================================================================
// SAFE DIAGNOSTIC LOGGER (Never logs PII, customer documents, or secret keys)
// ============================================================================
function logSafeBookingDiagnostic(context: string, detail: string) {
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(`[BookingEngine] ${context}: ${detail}`);
  }
}

// ============================================================================
// CRYPTO & ID HELPERS (Browser Web Crypto API — exact parity with server.ts)
// ============================================================================
const ID_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateSecureId(prefix: 'RSSC' | 'RSBR' | 'RSRM'): string {
  const year = new Date().getFullYear();
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return `${prefix}-${year}-${suffix}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  throw new Error('Secure cryptographic hashing is unavailable in this browser.');
}

export async function computeLookupKeyLocal(bookingId: string, mobile: string): Promise<string> {
  const cleanId = bookingId.trim().toUpperCase();
  const cleanMobile = mobile.replace(/\D/g, '');
  return sha256Hex(`${cleanId}::${cleanMobile}`);
}

async function generateUpiQr(
  upiIdRaw: string | undefined,
  upiDisplayNameRaw: string | undefined,
  amount: number,
  note: string
): Promise<{ upiUri: string; qrDataUrl: string }> {
  const upiId = (upiIdRaw || '').trim();
  const upiDisplayName = (upiDisplayNameRaw || 'Riddhi Siddhi Yatra Club').trim();

  if (
    !upiId ||
    !/^[a-zA-Z0-9.\-_]{2,80}@[a-zA-Z0-9.\-_]{2,40}$/.test(upiId) ||
    !Number.isFinite(amount) ||
    amount <= 0
  ) {
    return { upiUri: '', qrDataUrl: '' };
  }

  const params = new URLSearchParams({
    pa: upiId,
    pn: upiDisplayName,
    am: amount.toFixed(2),
    cu: 'INR',
    tn: note,
  });
  const upiUri = `upi://pay?${params.toString()}`;
  try {
    const { default: QRCode } = await import('qrcode');
    const qrDataUrl = await QRCode.toDataURL(upiUri, {
      width: 300,
      margin: 2,
      color: { dark: '#0B2545', light: '#FFFFFF' },
    });
    return { upiUri, qrDataUrl };
  } catch {
    return { upiUri, qrDataUrl: '' };
  }
}

export function sanitizeOfferForTransport(
  offer?: Offer | { discountType: string; discountValue: number; minBookingAmount: number } | null
): { discountType: 'percentage' | 'flat'; discountValue: number; minBookingAmount: number } | null {
  if (!offer || typeof offer !== 'object') return null;
  if ('active' in offer && offer.active === false) return null;
  if (offer.discountType !== 'percentage' && offer.discountType !== 'flat') return null;
  return {
    discountType: offer.discountType,
    discountValue: Number(offer.discountValue) || 0,
    minBookingAmount: Number(offer.minBookingAmount) || 0,
  };
}

// ============================================================================
// RESILIENT API HELPER
// Tries Express /api/* first. Respects ALL real JSON business/validation errors
// (400 / 409 / 429). Falls back locally ONLY when /api/* is unreachable or
// returns a non-JSON proxy/static response (404 / 405 / 502 / 503 / HTML).
// ============================================================================
async function postApiJsonWithFallback<T>(
  url: string,
  payload: unknown,
  fallbackFn: () => Promise<T>,
  defaultError: string
): Promise<T> {
  let response: Response | null = null;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    logSafeBookingDiagnostic(url, 'API endpoint unreachable; executing resilient local engine.');
    return fallbackFn();
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');

  if (isJson) {
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (response.ok && data) {
      return data as T;
    }
    if (!response.ok && data && typeof data.error === 'string' && data.error.trim()) {
      // Real backend validation / conflict / rate-limit error — ALWAYS surface it directly
      if (response.status >= 400 && response.status < 500 && response.status !== 404 && response.status !== 405) {
        throw new Error(data.error);
      }
      if (response.status === 404 || response.status === 405 || response.status >= 500) {
        logSafeBookingDiagnostic(url, `HTTP ${response.status} JSON fallback triggered.`);
        return fallbackFn();
      }
      throw new Error(data.error || defaultError);
    }
  }

  // Non-JSON response (e.g., static hosting HTML 404/405/502/503) — run local parity engine
  logSafeBookingDiagnostic(url, `HTTP ${response.status} non-JSON response; executing local parity engine.`);
  return fallbackFn();
}

// Local idempotency caches so double-clicks never generate duplicate Booking IDs
const localServiceIdempotency = new Map<string, string>();
const localRentalIdempotency = new Map<string, string>();
const localRoomIdempotency = new Map<string, string>();

// ============================================================================
// 1. SERVICE & BUNGEE BOOKING PREPARATION (All 12 Services + Adventure Combos)
// ============================================================================
export interface ServicePreparePayload {
  serviceId: string;
  serviceName?: string;
  packageId?: string;
  packageName?: string;
  customerName: string;
  mobile: string;
  bookingDate: string;
  adults: number;
  children: number;
  rentalDays: number;
  isCamping?: boolean;
  isScooty?: boolean;
  isTicketRequest?: boolean;
  unitPrice: number;
  pricingUnit: string;
  additionalCharges: number;
  paymentOption: 'full' | 'advance' | 'inquiry';
  allowPartialPayment: boolean;
  advancePaymentPercent: number;
  upiId?: string;
  upiDisplayName?: string;
  idempotencyKey?: string;
  existingBookingId?: string;
  offer?: Offer | { discountType: 'percentage' | 'flat'; discountValue: number; minBookingAmount: number } | null;
}

export interface ServicePreparedResult {
  bookingId: string;
  lookupKey: string;
  subtotal: number;
  additionalCharges: number;
  discountAmount: number;
  totalAmount: number;
  payableNowAmount: number;
  upiUri: string;
  qrDataUrl: string;
}

async function prepareServiceBookingLocally(payload: ServicePreparePayload): Promise<ServicePreparedResult> {
  const customerName = String(payload.customerName || '').trim();
  const mobile = String(payload.mobile || '').replace(/\D/g, '');
  const bookingDate = String(payload.bookingDate || '').trim();
  const adults = Number.isInteger(payload.adults) ? payload.adults : 1;
  const children = Number.isInteger(payload.children) ? payload.children : 0;
  const rentalDays = Number.isInteger(payload.rentalDays) ? payload.rentalDays : 1;

  if (customerName.length < 2) {
    throw new Error('Please enter a valid full name.');
  }
  if (!/^[0-9]{10,15}$/.test(mobile)) {
    throw new Error('Please enter a valid 10-digit mobile number.');
  }
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(bookingDate)) {
    throw new Error('Please select a valid booking date.');
  }
  if (adults < 1 || adults > 100 || children < 0 || children > 100) {
    throw new Error('Guest count must be between 1 and 100.');
  }
  if (rentalDays < 1 || rentalDays > 90) {
    throw new Error('Duration must be between 1 and 90 days.');
  }

  const unitPrice = Number.isFinite(payload.unitPrice) && payload.unitPrice >= 0 ? payload.unitPrice : 0;
  const additionalCharges = Math.round(
    Number.isFinite(payload.additionalCharges) && payload.additionalCharges >= 0 ? payload.additionalCharges : 0
  );
  const totalGuests = adults + children;
  const pricingUnit = payload.pricingUnit || 'per_person';

  let subtotal = 0;
  if (pricingUnit === 'per_person') {
    subtotal = payload.isCamping
      ? Math.round(unitPrice * totalGuests * rentalDays)
      : Math.round(unitPrice * totalGuests);
  } else if (pricingUnit === 'per_day') {
    subtotal = payload.isScooty
      ? Math.round(unitPrice * rentalDays)
      : Math.round(unitPrice * rentalDays * Math.max(1, adults));
  } else if (pricingUnit === 'per_hour') {
    subtotal = Math.round(unitPrice * rentalDays);
  } else {
    subtotal = Math.round(unitPrice);
  }

  let discountAmount = 0;
  const cleanOffer = sanitizeOfferForTransport(payload.offer);
  if (cleanOffer && subtotal + additionalCharges >= cleanOffer.minBookingAmount) {
    if (cleanOffer.discountType === 'percentage') {
      discountAmount = Math.round(((subtotal + additionalCharges) * Math.min(cleanOffer.discountValue, 90)) / 100);
    } else {
      discountAmount = Math.round(Math.min(cleanOffer.discountValue, subtotal + additionalCharges));
    }
  }

  const totalAmount = Math.max(0, subtotal + additionalCharges - discountAmount);
  const advancePercent =
    typeof payload.advancePaymentPercent === 'number' &&
    payload.advancePaymentPercent >= 0 &&
    payload.advancePaymentPercent <= 100
      ? payload.advancePaymentPercent
      : 30;

  let payableNowAmount = totalAmount;
  if (totalAmount === 0 || payload.paymentOption === 'inquiry') {
    payableNowAmount = 0;
  } else if (
    payload.paymentOption === 'advance' &&
    payload.allowPartialPayment &&
    advancePercent > 0 &&
    advancePercent < 100
  ) {
    payableNowAmount = Math.max(1, Math.round((totalAmount * advancePercent) / 100));
  }

  const idem = payload.idempotencyKey || '';
  let bookingId = idem ? localServiceIdempotency.get(idem) || '' : '';
  if (!bookingId) {
    if (payload.existingBookingId && /^RSSC-[0-9]{4}-[A-Z0-9]{5,10}$/.test(payload.existingBookingId)) {
      bookingId = payload.existingBookingId;
    } else {
      bookingId = generateSecureId('RSSC');
    }
    if (idem) localServiceIdempotency.set(idem, bookingId);
  }

  const lookupKey = await computeLookupKeyLocal(bookingId, mobile);
  const { upiUri, qrDataUrl } = await generateUpiQr(
    payload.upiId,
    payload.upiDisplayName,
    payableNowAmount,
    `Booking ${bookingId}`
  );

  return {
    bookingId,
    lookupKey,
    subtotal,
    additionalCharges,
    discountAmount,
    totalAmount,
    payableNowAmount,
    upiUri,
    qrDataUrl,
  };
}

export async function prepareServiceBooking(
  payload: ServicePreparePayload
): Promise<ServicePreparedResult> {
  const cleanPayload = {
    ...payload,
    offer: sanitizeOfferForTransport(payload.offer),
  };
  return postApiJsonWithFallback<ServicePreparedResult>(
    '/api/bookings/prepare',
    cleanPayload,
    () => prepareServiceBookingLocally(cleanPayload),
    'Unable to prepare your booking right now. Please check the form details and try again.'
  );
}

// ============================================================================
// 2. BIKE & SCOOTY RENTAL PREPARATION (Real Availability + Overlap Protection)
// ============================================================================
export interface BikeRentalPrepareInput {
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
  offer: Offer | { discountType: 'percentage' | 'flat'; discountValue: number; minBookingAmount: number } | null;
  allowPartialPayment: boolean;
  advancePaymentPercent: number;
  upiId?: string;
  upiDisplayName?: string;
  idempotencyKey: string;
}

export interface BikeRentalPreparedOutput {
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

function enumerateDateRangeUtc(startDate: string, returnDate: string): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${returnDate}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime()) || end < cursor) {
    return dates;
  }
  let guard = 0;
  while (cursor <= end && guard < 62) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return dates;
}

async function prepareBikeRentalLocally(
  payload: BikeRentalPrepareInput
): Promise<BikeRentalPreparedOutput> {
  const vehicleId = String(payload.vehicleId || '').trim();
  const customerName = String(payload.customerName || '').trim();
  const mobile = String(payload.mobile || '').replace(/\D/g, '');
  const whatsapp = String(payload.whatsapp || payload.mobile || '').replace(/\D/g, '');
  const currentAddress = String(payload.currentAddress || '').trim();
  const riderAge = Number.isInteger(payload.riderAge) ? payload.riderAge : 0;
  const minAge = Number.isInteger(payload.minAge) ? Math.max(18, payload.minAge) : 18;
  const startDate = String(payload.startDate || '').trim();
  const startTime = /^\d{2}:\d{2}$/.test(payload.startTime || '') ? payload.startTime : '09:00';
  const returnDate = String(payload.returnDate || '').trim();
  const returnTime = /^\d{2}:\d{2}$/.test(payload.returnTime || '') ? payload.returnTime : '18:00';
  const drivingLicenceNumber = String(payload.drivingLicenceNumber || '').trim().toUpperCase();

  if (!vehicleId || !/^[a-zA-Z0-9_\-]+$/.test(vehicleId)) {
    throw new Error('Please select a valid vehicle.');
  }
  if (customerName.length < 2) {
    throw new Error('Please enter customer full name.');
  }
  if (!/^[0-9]{10,15}$/.test(mobile)) {
    throw new Error('Please enter a valid 10-digit mobile number.');
  }
  if (!/^[0-9]{10,15}$/.test(whatsapp)) {
    throw new Error('Please enter a valid 10-digit WhatsApp number.');
  }
  if (currentAddress.length < 5) {
    throw new Error('Please enter your current address or Rishikesh hotel/stay address.');
  }
  if (riderAge < minAge || riderAge > 85) {
    throw new Error(`Rider must be at least ${minAge} years old for this vehicle.`);
  }
  if (payload.requiresDrivingLicence) {
    const dlClean = drivingLicenceNumber.replace(/[\s\-]/g, '');
    if (dlClean.length < 6 || !/^[A-Z0-9]{6,25}$/.test(dlClean)) {
      throw new Error('Please enter a valid Driving Licence number (e.g. UK0720220012345).');
    }
  }
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(startDate) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(returnDate)) {
    throw new Error('Please select valid pickup and return dates.');
  }

  const startMs = Date.parse(`${startDate}T${startTime}:00Z`);
  const returnMs = Date.parse(`${returnDate}T${returnTime}:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(returnMs) || returnMs <= startMs) {
    throw new Error('Return date & time must be after pickup date & time.');
  }

  const lockedDates = enumerateDateRangeUtc(startDate, returnDate);
  if (lockedDates.length === 0 || lockedDates.length > 60) {
    throw new Error('Rental duration must be between 1 and 60 days.');
  }

  const unavailableSet = new Set<string>(
    Array.isArray(payload.unavailableDates)
      ? payload.unavailableDates.filter((d) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d))
      : []
  );
  const conflictingDates = lockedDates.filter((d) => unavailableSet.has(d));
  if (conflictingDates.length > 0) {
    throw new Error(
      `This vehicle is already booked or blocked on ${conflictingDates.join(', ')}. Please pick different dates or another available vehicle.`
    );
  }

  const perDayPrice = Number.isFinite(payload.perDayPrice) && payload.perDayPrice >= 0 ? payload.perDayPrice : 0;
  const perHourPrice = Number.isFinite(payload.perHourPrice) && payload.perHourPrice >= 0 ? payload.perHourPrice : 0;
  const securityDeposit =
    Number.isFinite(payload.securityDeposit) && payload.securityDeposit >= 0
      ? Math.round(payload.securityDeposit)
      : 0;
  const additionalCharges =
    Number.isFinite(payload.additionalCharges) && payload.additionalCharges >= 0
      ? Math.round(payload.additionalCharges)
      : 0;

  const durationHours = Math.max(1, Math.ceil((returnMs - startMs) / (1000 * 60 * 60)));
  const durationDays = Math.max(1, Math.ceil(durationHours / 24));
  const billingMode: 'daily' | 'hourly' =
    payload.billingMode === 'hourly' && perHourPrice > 0 && durationHours <= 12 ? 'hourly' : 'daily';

  const rentalCharges =
    billingMode === 'hourly'
      ? Math.round(perHourPrice * durationHours)
      : Math.round(perDayPrice * durationDays);

  let discountAmount = 0;
  const cleanOffer = sanitizeOfferForTransport(payload.offer);
  if (cleanOffer && rentalCharges + additionalCharges >= cleanOffer.minBookingAmount) {
    if (cleanOffer.discountType === 'percentage') {
      discountAmount = Math.round(((rentalCharges + additionalCharges) * Math.min(cleanOffer.discountValue, 90)) / 100);
    } else {
      discountAmount = Math.round(Math.min(cleanOffer.discountValue, rentalCharges + additionalCharges));
    }
  }

  const netRentalAmount = Math.max(0, rentalCharges + additionalCharges - discountAmount);
  const totalRequired = netRentalAmount + securityDeposit;
  const advancePercent =
    typeof payload.advancePaymentPercent === 'number' &&
    payload.advancePaymentPercent >= 0 &&
    payload.advancePaymentPercent <= 100
      ? payload.advancePaymentPercent
      : 30;
  const advancePayment =
    payload.allowPartialPayment && advancePercent > 0 && advancePercent < 100 && netRentalAmount > 0
      ? Math.max(1, Math.round((netRentalAmount * advancePercent) / 100))
      : netRentalAmount;
  const remainingAmount = Math.max(0, totalRequired - advancePayment);

  const idem = payload.idempotencyKey || '';
  let bookingId = idem ? localRentalIdempotency.get(idem) || '' : '';
  if (!bookingId) {
    bookingId = generateSecureId('RSBR');
    if (idem) localRentalIdempotency.set(idem, bookingId);
  }

  const lookupKey = await computeLookupKeyLocal(bookingId, mobile);
  const { upiUri, qrDataUrl } = await generateUpiQr(
    payload.upiId,
    payload.upiDisplayName,
    advancePayment,
    `Bike Rental ${bookingId}`
  );

  return {
    bookingId,
    lookupKey,
    billingMode,
    durationDays,
    durationHours,
    lockedDates,
    rentalCharges,
    additionalCharges,
    discountAmount,
    securityDeposit,
    totalRequired,
    advancePayment,
    remainingAmount,
    upiUri,
    qrDataUrl,
  };
}

export async function prepareBikeRentalWithFallback(
  payload: BikeRentalPrepareInput
): Promise<BikeRentalPreparedOutput> {
  const cleanPayload: BikeRentalPrepareInput = {
    ...payload,
    offer: sanitizeOfferForTransport(payload.offer),
  };
  return postApiJsonWithFallback<BikeRentalPreparedOutput>(
    '/api/bike-rental/prepare',
    cleanPayload,
    () => prepareBikeRentalLocally(cleanPayload),
    'Selected vehicle is not available for these dates. Please choose different dates or contact us.'
  );
}

// ============================================================================
// 3. ROOM BOOKING PREPARATION (Real Unit Allocation + Overlap Protection)
// ============================================================================
export interface RoomPrepareInput {
  roomId: string;
  customerName: string;
  mobile: string;
  checkInDate: string;
  checkOutDate: string;
  guests: number;
  roomsBooked: number;
  totalRooms: number;
  maintenanceRooms?: number;
  maxGuestsPerRoom: number;
  pricePerNight: number;
  weekendPrice?: number;
  seasonalPrice?: number;
  seasonalPriceActive?: boolean;
  specialDiscountPercent?: number;
  extraGuestCharge?: number;
  additionalCharges: number;
  paymentOption: 'full' | 'advance';
  allowPartialPayment: boolean;
  advancePaymentPercent: number;
  upiId?: string;
  upiDisplayName?: string;
  idempotencyKey: string;
  offer?: Offer | { discountType: 'percentage' | 'flat'; discountValue: number; minBookingAmount: number } | null;
  occupiedAllocations: Array<{ date: string; unitNumber: number; source: 'booking' | 'admin_block' }>;
}

export interface RoomPreparedOutput {
  bookingId: string;
  lookupKey: string;
  nights: number;
  stayNights: string[];
  allocatedSlots: Array<{ id: string; roomId: string; date: string; unitNumber: number }>;
  allocatedSlotIds: string[];
  roomCharges: number;
  additionalCharges: number;
  discountAmount: number;
  totalAmount: number;
  advancePayment: number;
  remainingAmount: number;
  payableNowAmount: number;
  paymentOption: 'full' | 'advance';
  upiUri: string;
  qrDataUrl: string;
}

function enumerateStayNightsUtc(checkInDate: string, checkOutDate: string): string[] {
  const nights: string[] = [];
  const cursor = new Date(`${checkInDate}T00:00:00Z`);
  const end = new Date(`${checkOutDate}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime()) || end <= cursor) {
    return nights;
  }
  let guard = 0;
  while (cursor < end && guard < 61) {
    nights.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return nights;
}

async function prepareRoomBookingLocally(payload: RoomPrepareInput): Promise<RoomPreparedOutput> {
  const roomId = String(payload.roomId || '').trim();
  const customerName = String(payload.customerName || '').trim();
  const mobile = String(payload.mobile || '').replace(/\D/g, '');
  const checkInDate = String(payload.checkInDate || '').trim();
  const checkOutDate = String(payload.checkOutDate || '').trim();

  if (!roomId || !/^[a-zA-Z0-9_\-]+$/.test(roomId) || payload.totalRooms < 1 || payload.maxGuestsPerRoom < 1) {
    throw new Error('Please select a valid room.');
  }
  if (customerName.length < 2) {
    throw new Error('Please enter customer full name.');
  }
  if (!/^[0-9]{10,15}$/.test(mobile)) {
    throw new Error('Please enter a valid 10-digit mobile number.');
  }
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(checkInDate) || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(checkOutDate)) {
    throw new Error('Please select valid check-in and check-out dates.');
  }
  if (checkOutDate <= checkInDate) {
    throw new Error('Check-out date must be after check-in date.');
  }

  const stayNights = enumerateStayNightsUtc(checkInDate, checkOutDate);
  if (stayNights.length < 1 || stayNights.length > 60) {
    throw new Error('Room stay duration must be between 1 and 60 nights.');
  }
  const maintenanceRooms = Math.max(0, Math.floor(Number(payload.maintenanceRooms) || 0));
  const effectiveTotalRooms = Math.max(0, payload.totalRooms - maintenanceRooms);

  if (effectiveTotalRooms < 1) {
    throw new Error('All units of this room are currently under maintenance.');
  }
  if (payload.roomsBooked < 1 || payload.roomsBooked > effectiveTotalRooms) {
    throw new Error(`You can book between 1 and ${effectiveTotalRooms} room(s) of this type.`);
  }
  const maxAllowedGuests = payload.maxGuestsPerRoom * payload.roomsBooked;
  if (payload.guests < 1 || payload.guests > maxAllowedGuests) {
    throw new Error(
      `Maximum ${maxAllowedGuests} guest(s) allowed for ${payload.roomsBooked} room(s). Please increase the number of rooms.`
    );
  }

  const adminBlockedDates = new Set<string>();
  const occupiedUnitsByDate = new Map<string, Set<number>>();
  for (const item of payload.occupiedAllocations || []) {
    if (!item || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(item.date)) continue;
    if (item.source === 'admin_block' || item.unitNumber === 0) {
      adminBlockedDates.add(item.date);
    } else if (Number.isInteger(item.unitNumber) && item.unitNumber >= 1) {
      const set = occupiedUnitsByDate.get(item.date) || new Set<number>();
      set.add(item.unitNumber);
      occupiedUnitsByDate.set(item.date, set);
    }
  }

  const unavailableDates: string[] = [];
  let minAvailableAcrossStay = effectiveTotalRooms;
  const allocatedSlots: Array<{ id: string; roomId: string; date: string; unitNumber: number }> = [];

  for (const nightDate of stayNights) {
    if (adminBlockedDates.has(nightDate)) {
      unavailableDates.push(nightDate);
      minAvailableAcrossStay = 0;
      continue;
    }
    const takenUnits = occupiedUnitsByDate.get(nightDate) || new Set<number>();
    const freeUnits: number[] = [];
    for (let u = 1; u <= effectiveTotalRooms; u += 1) {
      if (!takenUnits.has(u)) freeUnits.push(u);
    }
    minAvailableAcrossStay = Math.min(minAvailableAcrossStay, freeUnits.length);
    if (freeUnits.length < payload.roomsBooked) {
      unavailableDates.push(nightDate);
      continue;
    }
    for (let i = 0; i < payload.roomsBooked; i += 1) {
      const unitNumber = freeUnits[i];
      allocatedSlots.push({
        id: `${roomId}_${nightDate}_u${unitNumber}`,
        roomId,
        date: nightDate,
        unitNumber,
      });
    }
  }

  if (unavailableDates.length > 0) {
    throw new Error(
      minAvailableAcrossStay === 0
        ? `This room is sold out or blocked on ${unavailableDates.join(', ')}. Please choose different dates or another available room.`
        : `Only ${minAvailableAcrossStay} room(s) available for your dates (insufficient on ${unavailableDates.join(', ')}).`
    );
  }

  const nights = stayNights.length;
  const baseNightPrice = Math.max(0, Number(payload.pricePerNight) || 0);
  const weekendPrice = Math.max(0, Number(payload.weekendPrice) || 0);
  const seasonalPrice = Math.max(0, Number(payload.seasonalPrice) || 0);
  const seasonalActive = Boolean(payload.seasonalPriceActive && seasonalPrice > 0);
  let perRoomStayTotal = 0;
  for (const nightDate of stayNights) {
    const day = new Date(`${nightDate}T00:00:00Z`).getUTCDay();
    const isWeekend = day === 5 || day === 6;
    if (seasonalActive) {
      perRoomStayTotal += seasonalPrice;
    } else if (isWeekend && weekendPrice > 0) {
      perRoomStayTotal += weekendPrice;
    } else {
      perRoomStayTotal += baseNightPrice;
    }
  }
  const roomCharges = Math.round(perRoomStayTotal * payload.roomsBooked);

  const extraGuestCharge = Math.max(0, Number(payload.extraGuestCharge) || 0);
  const baseGuestsPerRoom = Math.min(2, Math.max(1, payload.maxGuestsPerRoom));
  const extraGuests = extraGuestCharge > 0 ? Math.max(0, payload.guests - baseGuestsPerRoom * payload.roomsBooked) : 0;
  const extraGuestCharges = Math.round(extraGuests * extraGuestCharge * nights);
  const additionalCharges =
    Math.round(Math.max(0, payload.additionalCharges) * payload.roomsBooked) + extraGuestCharges;

  const specialPct = Math.max(0, Math.min(90, Number(payload.specialDiscountPercent) || 0));
  const specialDiscount = specialPct > 0 ? Math.round((roomCharges * specialPct) / 100) : 0;
  const afterSpecial = Math.max(0, roomCharges + additionalCharges - specialDiscount);

  let promoDiscount = 0;
  const cleanOffer = sanitizeOfferForTransport(payload.offer);
  if (cleanOffer && afterSpecial >= cleanOffer.minBookingAmount) {
    if (cleanOffer.discountType === 'percentage') {
      promoDiscount = Math.round((afterSpecial * Math.min(cleanOffer.discountValue, 90)) / 100);
    } else {
      promoDiscount = Math.round(Math.min(cleanOffer.discountValue, afterSpecial));
    }
  }

  const discountAmount = specialDiscount + promoDiscount;
  const totalAmount = Math.max(0, roomCharges + additionalCharges - discountAmount);
  const advancePercent =
    typeof payload.advancePaymentPercent === 'number' &&
    payload.advancePaymentPercent >= 0 &&
    payload.advancePaymentPercent <= 100
      ? payload.advancePaymentPercent
      : 30;
  const paymentOption: 'full' | 'advance' =
    payload.paymentOption === 'advance' &&
    payload.allowPartialPayment &&
    advancePercent > 0 &&
    advancePercent < 100
      ? 'advance'
      : 'full';
  const advancePayment =
    paymentOption === 'advance' && totalAmount > 0
      ? Math.max(1, Math.round((totalAmount * advancePercent) / 100))
      : totalAmount;
  const payableNowAmount = advancePayment;
  const remainingAmount = Math.max(0, totalAmount - payableNowAmount);

  const idem = payload.idempotencyKey || '';
  let bookingId = idem ? localRoomIdempotency.get(idem) || '' : '';
  if (!bookingId) {
    bookingId = generateSecureId('RSRM');
    if (idem) localRoomIdempotency.set(idem, bookingId);
  }

  const lookupKey = await computeLookupKeyLocal(bookingId, mobile);
  const { upiUri, qrDataUrl } = await generateUpiQr(
    payload.upiId,
    payload.upiDisplayName,
    payableNowAmount,
    `Room Booking ${bookingId}`
  );

  return {
    bookingId,
    lookupKey,
    nights,
    stayNights,
    allocatedSlots,
    allocatedSlotIds: allocatedSlots.map((s) => s.id),
    roomCharges,
    additionalCharges,
    discountAmount,
    totalAmount,
    advancePayment,
    remainingAmount,
    payableNowAmount,
    paymentOption,
    upiUri,
    qrDataUrl,
  };
}

export async function prepareRoomBookingWithFallback(
  payload: RoomPrepareInput
): Promise<RoomPreparedOutput> {
  const cleanPayload: RoomPrepareInput = {
    ...payload,
    offer: sanitizeOfferForTransport(payload.offer),
  };
  return postApiJsonWithFallback<RoomPreparedOutput>(
    '/api/rooms/prepare',
    cleanPayload,
    () => prepareRoomBookingLocally(cleanPayload),
    'Unable to prepare room booking right now. Please verify dates and guest count.'
  );
}

// ============================================================================
// 4. LOOKUP HASH (Booking Tracker — RSSC / RSBR / RSRM)
// ============================================================================
export async function computeLookupHashWithFallback(
  endpoint: '/api/lookup/hash' | '/api/bike-rental/lookup-hash' | '/api/rooms/lookup-hash',
  bookingIdInput: string,
  mobileInput: string,
  idPattern: RegExp,
  invalidFormatError: string
): Promise<{ bookingId: string; lookupKey: string }> {
  const bookingId = bookingIdInput.trim().toUpperCase();
  const mobile = mobileInput.replace(/\D/g, '');

  const localFallback = async () => {
    if (!idPattern.test(bookingId)) {
      throw new Error(invalidFormatError);
    }
    if (!/^[0-9]{10,15}$/.test(mobile)) {
      throw new Error('Please enter the 10-digit registered mobile number.');
    }
    const lookupKey = await computeLookupKeyLocal(bookingId, mobile);
    return { bookingId, lookupKey };
  };

  return postApiJsonWithFallback<{ bookingId: string; lookupKey: string }>(
    endpoint,
    { bookingId, mobile },
    localFallback,
    'Unable to verify booking lookup details.'
  );
}

// ============================================================================
// 5. FILE MAGIC-BYTE VALIDATION (Resilient Mirror of /api/uploads/validate)
// ============================================================================
export async function validateFileHeaderWithFallback(params: {
  file: File;
  headerBytes: Uint8Array;
  headerBase64: string;
  purpose: 'customer_document' | 'public_image' | 'admin_video';
}): Promise<void> {
  const { file, headerBytes, headerBase64, purpose } = params;

  const verifyMagicBytesLocally = async (): Promise<{ valid: boolean }> => {
    const asciiDecoder = new TextDecoder('utf-8', { fatal: false });
    const asciiHead = asciiDecoder.decode(headerBytes.slice(0, 32)).trimStart().toLowerCase();

    // Block Windows PE (MZ), Linux ELF, scripts, HTML, SVG, PHP
    if (
      (headerBytes.length >= 2 && headerBytes[0] === 0x4d && headerBytes[1] === 0x5a) ||
      (headerBytes.length >= 4 &&
        headerBytes[0] === 0x7f &&
        headerBytes[1] === 0x45 &&
        headerBytes[2] === 0x4c &&
        headerBytes[3] === 0x46) ||
      asciiHead.startsWith('#!') ||
      asciiHead.startsWith('<html') ||
      asciiHead.startsWith('<!doctype') ||
      asciiHead.startsWith('<script') ||
      asciiHead.startsWith('<svg') ||
      asciiHead.startsWith('<?php')
    ) {
      throw new Error('Blocked suspicious or executable file signature.');
    }

    const mime = file.type.toLowerCase();
    let signatureValid = false;
    if (mime === 'image/jpeg') {
      signatureValid =
        headerBytes.length >= 3 &&
        headerBytes[0] === 0xff &&
        headerBytes[1] === 0xd8 &&
        headerBytes[2] === 0xff;
    } else if (mime === 'image/png') {
      signatureValid =
        headerBytes.length >= 8 &&
        headerBytes[0] === 0x89 &&
        headerBytes[1] === 0x50 &&
        headerBytes[2] === 0x4e &&
        headerBytes[3] === 0x47 &&
        headerBytes[4] === 0x0d &&
        headerBytes[5] === 0x0a &&
        headerBytes[6] === 0x1a &&
        headerBytes[7] === 0x0a;
    } else if (mime === 'image/webp') {
      const riff = asciiDecoder.decode(headerBytes.slice(0, 4));
      const webp = asciiDecoder.decode(headerBytes.slice(8, 12));
      signatureValid = headerBytes.length >= 12 && riff === 'RIFF' && webp === 'WEBP';
    } else if (mime === 'application/pdf') {
      const pdfHead = asciiDecoder.decode(headerBytes.slice(0, 5));
      signatureValid = headerBytes.length >= 5 && pdfHead === '%PDF-';
    } else if (mime === 'video/mp4') {
      const ftyp = asciiDecoder.decode(headerBytes.slice(4, 8));
      signatureValid = headerBytes.length >= 8 && ftyp === 'ftyp';
    } else if (mime === 'video/webm') {
      signatureValid =
        headerBytes.length >= 4 &&
        headerBytes[0] === 0x1a &&
        headerBytes[1] === 0x45 &&
        headerBytes[2] === 0xdf &&
        headerBytes[3] === 0xa3;
    }

    if (!signatureValid) {
      throw new Error('File content does not match its file format. Please select a genuine file.');
    }
    return { valid: true };
  };

  const result = await postApiJsonWithFallback<{ valid?: boolean; error?: string }>(
    '/api/uploads/validate',
    {
      fileName: file.name.slice(0, 180),
      mimeType: file.type,
      sizeBytes: file.size,
      purpose,
      headerBase64,
    },
    verifyMagicBytesLocally,
    'File failed security validation. Please select a valid file.'
  );

  if (!result || !result.valid) {
    throw new Error(result?.error || 'File failed security validation. Please select a valid file.');
  }
}
