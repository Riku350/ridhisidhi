import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { DEFAULT_ROOMS_TEMPLATES, DEFAULT_ROOM_RULES } from './defaults';
import { formatINR, normalizeDigits } from './utils';
import {
  computeLookupHashWithFallback,
  prepareRoomBookingWithFallback,
} from './bookingEngine';
import {
  getActiveCustomerUid,
  syncCustomerNameFromBookingBestEffort,
} from './customerAuth';
import type {
  Offer,
  PaymentStatus,
  RoomBookingLookupRecord,
  RoomBookingRecord,
  RoomBookingStatus,
  RoomCategory,
  RoomDateAllocation,
  RoomFacilities,
  RoomItem,
  TimelineEntry,
} from '../types/models';

export const ROOM_CATEGORY_LABELS: Record<RoomCategory, string> = {
  single_room: 'Single Room',
  double_bed_room: 'Double Bed Room',
  family_room: 'Family Room',
  deluxe_room: 'Deluxe Room',
  ac_room: 'AC Room',
  non_ac_room: 'Non-AC Room',
};

export const ALL_ROOM_CATEGORIES: RoomCategory[] = [
  'single_room',
  'double_bed_room',
  'family_room',
  'deluxe_room',
  'ac_room',
  'non_ac_room',
];

export const ROOM_BOOKING_STEPS: RoomBookingStatus[] = [
  'Booking Submitted',
  'Payment Verification Pending',
  'Payment Verified',
  'Booking Confirmed',
  'Checked In',
  'Checked Out',
];

export const ALL_ROOM_BOOKING_STATUSES: RoomBookingStatus[] = [
  'Booking Submitted',
  'Payment Verification Pending',
  'Payment Verified',
  'Booking Confirmed',
  'Checked In',
  'Checked Out',
  'Booking Rejected',
  'Booking Cancelled',
];

export const ROOM_FACILITY_META: Array<{ key: keyof RoomFacilities; label: string; shortLabel: string }> = [
  { key: 'ac', label: 'Air Conditioning (AC)', shortLabel: 'AC' },
  { key: 'attachedBathroom', label: 'Attached Private Bathroom', shortLabel: 'Attached Bath' },
  { key: 'wifi', label: 'Free Wi-Fi', shortLabel: 'Wi-Fi' },
  { key: 'hotWater', label: '24×7 Hot Water / Geyser', shortLabel: 'Hot Water' },
  { key: 'balcony', label: 'Private Balcony', shortLabel: 'Balcony' },
  { key: 'riverView', label: 'Ganga / Mountain View', shortLabel: 'Scenic View' },
  { key: 'powerBackup', label: 'Power Backup', shortLabel: 'Power Backup' },
  { key: 'parking', label: 'Parking Support', shortLabel: 'Parking' },
  { key: 'tv', label: 'LED TV', shortLabel: 'TV' },
  { key: 'extraMattress', label: 'Extra Mattress Available', shortLabel: 'Extra Mattress' },
];

export function createDefaultRoomFacilities(): RoomFacilities {
  return {
    ac: true,
    attachedBathroom: true,
    wifi: true,
    hotWater: true,
    balcony: false,
    parking: false,
    powerBackup: true,
    riverView: false,
    tv: false,
    extraMattress: false,
  };
}

export function getEnabledFacilityLabels(facilities: RoomFacilities): Array<{ key: keyof RoomFacilities; label: string; shortLabel: string }> {
  return ROOM_FACILITY_META.filter((item) => Boolean(facilities?.[item.key]));
}

export function enumerateStayNights(checkInDate: string, checkOutDate: string): string[] {
  const nights: string[] = [];
  if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) return nights;
  const cursor = new Date(`${checkInDate}T00:00:00Z`);
  const end = new Date(`${checkOutDate}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime())) return nights;
  let guard = 0;
  while (cursor < end && guard < 61) {
    nights.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return nights;
}

export interface RoomAvailabilityResult {
  nights: number;
  stayNights: string[];
  availableRooms: number;
  isAvailable: boolean;
  blockedDates: string[];
  reason?: string;
}

export function getEffectiveTotalRooms(room: Pick<RoomItem, 'totalRooms' | 'maintenanceRooms'>): number {
  const total = Math.max(0, Math.floor(Number(room.totalRooms) || 0));
  const maint = Math.max(0, Math.floor(Number(room.maintenanceRooms) || 0));
  return Math.max(0, total - maint);
}

export interface RoomPricingBreakdown {
  nights: number;
  weekendNights: number;
  seasonalApplied: boolean;
  effectiveNightlyAvg: number;
  roomCharges: number;
  extraGuests: number;
  extraGuestCharges: number;
  baseAdditionalCharges: number;
  additionalCharges: number;
  specialDiscountAmount: number;
  promoDiscountAmount: number;
  discountAmount: number;
  totalAmount: number;
  advancePayment: number;
  remainingAmount: number;
  effectiveOption: 'full' | 'advance';
}

export function calculateRoomStayPricing(params: {
  room: Pick<
    RoomItem,
    | 'pricePerNight'
    | 'weekendPrice'
    | 'seasonalPrice'
    | 'seasonalPriceActive'
    | 'specialDiscountPercent'
    | 'extraGuestCharge'
    | 'additionalCharges'
    | 'maxGuestsPerRoom'
  >;
  stayNights: string[];
  roomsBooked: number;
  guests: number;
  appliedOffer?: Offer | null;
  paymentOption: 'full' | 'advance';
  allowPartialPayment: boolean;
  advancePaymentPercent: number;
}): RoomPricingBreakdown {
  const { room, stayNights, roomsBooked, guests, appliedOffer } = params;
  const nights = Math.max(1, stayNights.length || 1);
  const safeRooms = Math.max(1, roomsBooked || 1);
  const baseRate = Math.max(0, Number(room.pricePerNight) || 0);
  const weekendRate = Math.max(0, Number(room.weekendPrice) || 0);
  const seasonalRate = Math.max(0, Number(room.seasonalPrice) || 0);
  const seasonalApplied = Boolean(room.seasonalPriceActive && seasonalRate > 0);

  let perRoomStayTotal = 0;
  let weekendNights = 0;

  if (stayNights.length > 0) {
    for (const isoDate of stayNights) {
      const d = new Date(`${isoDate}T00:00:00Z`);
      const day = d.getUTCDay(); // 5 = Friday, 6 = Saturday
      const isWeekend = day === 5 || day === 6;
      if (isWeekend) weekendNights += 1;

      if (seasonalApplied) {
        perRoomStayTotal += seasonalRate;
      } else if (isWeekend && weekendRate > 0) {
        perRoomStayTotal += weekendRate;
      } else {
        perRoomStayTotal += baseRate;
      }
    }
  } else {
    perRoomStayTotal = (seasonalApplied ? seasonalRate : baseRate) * nights;
  }

  const roomCharges = Math.round(perRoomStayTotal * safeRooms);
  const effectiveNightlyAvg = Math.round(perRoomStayTotal / nights);

  const extraGuestRate = Math.max(0, Number(room.extraGuestCharge) || 0);
  const baseGuestsPerRoom = Math.min(2, Math.max(1, Number(room.maxGuestsPerRoom) || 2));
  const includedGuests = baseGuestsPerRoom * safeRooms;
  const extraGuests = extraGuestRate > 0 ? Math.max(0, guests - includedGuests) : 0;
  const extraGuestCharges = Math.round(extraGuests * extraGuestRate * nights);

  const baseAdditionalCharges = Math.round(Math.max(0, Number(room.additionalCharges) || 0) * safeRooms);
  const additionalCharges = baseAdditionalCharges + extraGuestCharges;

  const specialPct = Math.max(0, Math.min(90, Number(room.specialDiscountPercent) || 0));
  const specialDiscountAmount = specialPct > 0 ? Math.round((roomCharges * specialPct) / 100) : 0;

  const afterSpecial = Math.max(0, roomCharges + additionalCharges - specialDiscountAmount);
  let promoDiscountAmount = 0;
  if (appliedOffer && afterSpecial >= appliedOffer.minBookingAmount) {
    promoDiscountAmount =
      appliedOffer.discountType === 'percentage'
        ? Math.round((afterSpecial * Math.min(appliedOffer.discountValue, 90)) / 100)
        : Math.round(Math.min(appliedOffer.discountValue, afterSpecial));
  }

  const discountAmount = specialDiscountAmount + promoDiscountAmount;
  const totalAmount = Math.max(0, roomCharges + additionalCharges - discountAmount);

  const allowAdvance =
    params.allowPartialPayment &&
    params.advancePaymentPercent > 0 &&
    params.advancePaymentPercent < 100;
  const effectiveOption: 'full' | 'advance' =
    params.paymentOption === 'advance' && allowAdvance ? 'advance' : 'full';
  const advancePayment =
    effectiveOption === 'advance' && totalAmount > 0
      ? Math.max(1, Math.round((totalAmount * params.advancePaymentPercent) / 100))
      : totalAmount;
  const remainingAmount = Math.max(0, totalAmount - advancePayment);

  return {
    nights,
    weekendNights,
    seasonalApplied,
    effectiveNightlyAvg,
    roomCharges,
    extraGuests,
    extraGuestCharges,
    baseAdditionalCharges,
    additionalCharges,
    specialDiscountAmount,
    promoDiscountAmount,
    discountAmount,
    totalAmount,
    advancePayment,
    remainingAmount,
    effectiveOption,
  };
}

/**
 * Pure real-inventory calculation: NEVER fabricates availability.
 * A room's availability across [checkInDate, checkOutDate) is the minimum across all stay nights of:
 *   (room.totalRooms - room.maintenanceRooms) - bookedUnitsOnThatNight (or 0 if admin blocked or room unavailable).
 */
export function computeRoomAvailabilityForRange(
  room: RoomItem,
  allocations: RoomDateAllocation[],
  checkInDate: string,
  checkOutDate: string,
  requestedRooms = 1,
): RoomAvailabilityResult {
  const effectiveTotal = getEffectiveTotalRooms(room);

  if (!room.active || room.availabilityStatus !== 'available' || effectiveTotal <= 0) {
    return {
      nights: 0,
      stayNights: [],
      availableRooms: 0,
      isAvailable: false,
      blockedDates: [],
      reason:
        room.availabilityStatus === 'maintenance' || effectiveTotal <= 0
          ? 'Under Maintenance'
          : 'Currently Unavailable',
    };
  }

  const stayNights = enumerateStayNights(checkInDate, checkOutDate);
  if (stayNights.length === 0) {
    return {
      nights: 0,
      stayNights: [],
      availableRooms: effectiveTotal,
      isAvailable: true,
      blockedDates: [],
    };
  }

  const roomAllocations = allocations.filter((a) => a.roomId === room.id);
  const blockedDates: string[] = [];
  let minFree = effectiveTotal;

  for (const night of stayNights) {
    const nightItems = roomAllocations.filter((a) => a.date === night);
    const hasAdminBlock = nightItems.some((a) => a.source === 'admin_block' || a.unitNumber === 0);
    if (hasAdminBlock) {
      blockedDates.push(night);
      minFree = 0;
      continue;
    }
    const occupiedUnits = new Set(
      nightItems
        .filter((a) => a.source === 'booking' && a.unitNumber >= 1 && a.unitNumber <= effectiveTotal)
        .map((a) => a.unitNumber),
    );
    const freeCount = Math.max(0, effectiveTotal - occupiedUnits.size);
    if (freeCount < requestedRooms) {
      blockedDates.push(night);
    }
    minFree = Math.min(minFree, freeCount);
  }

  return {
    nights: stayNights.length,
    stayNights,
    availableRooms: minFree,
    isAvailable: minFree >= requestedRooms && blockedDates.length === 0,
    blockedDates,
    reason:
      minFree === 0
        ? 'Sold Out / Blocked on Selected Dates'
        : minFree < requestedRooms
          ? `Only ${minFree} room${minFree > 1 ? 's' : ''} free for selected dates`
          : undefined,
  };
}

export function buildHindiRoomWhatsAppMessage(params: {
  bookingId: string;
  customerName: string;
  mobile: string;
  roomName: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  guests: number;
  roomsBooked: number;
  totalAmount: number;
  paymentStatus: string;
}): string {
  return [
    'नमस्ते Riddhi Siddhi Yatra Club,',
    'मैंने आपकी वेबसाइट से Room Booking की है।',
    '',
    `Booking ID: ${params.bookingId}`,
    `नाम: ${params.customerName}`,
    `मोबाइल नंबर: ${params.mobile}`,
    `कमरा: ${params.roomName} (${params.roomsBooked} Room${params.roomsBooked > 1 ? 's' : ''})`,
    `Check-in: ${params.checkInDate}`,
    `Check-out: ${params.checkOutDate}`,
    `कुल रातें: ${params.nights}`,
    `कुल मेहमान: ${params.guests}`,
    `कुल राशि: ${formatINR(params.totalAmount)}`,
    `भुगतान स्थिति: ${params.paymentStatus}`,
    '',
    'कृपया मेरी Room Booking verify करके confirm करें।',
    'धन्यवाद।',
  ].join('\n');
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) cleaned[k] = v;
  }
  return cleaned as T;
}

function normalizeRoomDoc(id: string, raw: Record<string, unknown>): RoomItem {
  const facRaw = (raw.facilities && typeof raw.facilities === 'object' ? raw.facilities : {}) as Partial<RoomFacilities>;
  const facilities: RoomFacilities = {
    ac: Boolean(facRaw.ac),
    attachedBathroom: Boolean(facRaw.attachedBathroom),
    wifi: Boolean(facRaw.wifi),
    hotWater: Boolean(facRaw.hotWater),
    balcony: Boolean(facRaw.balcony),
    parking: Boolean(facRaw.parking),
    powerBackup: Boolean(facRaw.powerBackup),
    riverView: Boolean(facRaw.riverView),
    tv: Boolean(facRaw.tv),
    extraMattress: Boolean(facRaw.extraMattress),
  };

  return {
    id,
    slug: String(raw.slug || id),
    name: String(raw.name || 'Room'),
    category: (raw.category as RoomCategory) || 'double_bed_room',
    images: Array.isArray(raw.images) ? raw.images.filter((x): x is string => typeof x === 'string') : [],
    description: String(raw.description || ''),
    bedDetails: String(raw.bedDetails || '1 Double Bed'),
    pricePerNight: typeof raw.pricePerNight === 'number' ? raw.pricePerNight : 0,
    weekendPrice: typeof raw.weekendPrice === 'number' && raw.weekendPrice > 0 ? raw.weekendPrice : undefined,
    seasonalPrice: typeof raw.seasonalPrice === 'number' && raw.seasonalPrice > 0 ? raw.seasonalPrice : undefined,
    seasonalPriceActive: Boolean(raw.seasonalPriceActive),
    specialDiscountPercent:
      typeof raw.specialDiscountPercent === 'number' && raw.specialDiscountPercent > 0
        ? Math.min(90, raw.specialDiscountPercent)
        : undefined,
    extraGuestCharge:
      typeof raw.extraGuestCharge === 'number' && raw.extraGuestCharge > 0 ? raw.extraGuestCharge : undefined,
    additionalCharges: typeof raw.additionalCharges === 'number' ? raw.additionalCharges : 0,
    totalRooms: typeof raw.totalRooms === 'number' && raw.totalRooms >= 1 ? raw.totalRooms : 1,
    maintenanceRooms:
      typeof raw.maintenanceRooms === 'number' && raw.maintenanceRooms > 0
        ? Math.floor(raw.maintenanceRooms)
        : 0,
    maxGuestsPerRoom: typeof raw.maxGuestsPerRoom === 'number' && raw.maxGuestsPerRoom >= 1 ? raw.maxGuestsPerRoom : 2,
    checkInTime: String(raw.checkInTime || '12:00 PM'),
    checkOutTime: String(raw.checkOutTime || '11:00 AM'),
    location: String(raw.location || 'Near Paidal Marg, Laxman Jhula, Rishikesh'),
    facilities,
    otherFacilities: Array.isArray(raw.otherFacilities)
      ? raw.otherFacilities.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 20)
      : [],
    roomRules: typeof raw.roomRules === 'string' ? raw.roomRules : DEFAULT_ROOM_RULES,
    availabilityStatus: (raw.availabilityStatus as RoomItem['availabilityStatus']) || 'available',
    active: raw.active !== false,
    sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : 1,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export async function fetchPublicRoomData(): Promise<{
  rooms: RoomItem[];
  allocations: RoomDateAllocation[];
  isFromFirestore: boolean;
}> {
  try {
    const [roomsSnap, allocSnap] = await Promise.all([
      getDocs(collection(db, 'rooms')),
      getDocs(collection(db, 'room_date_allocations')),
    ]);

    const firestoreRooms: RoomItem[] = roomsSnap.docs
      .map((d) => normalizeRoomDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

    const allocations: RoomDateAllocation[] = allocSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RoomDateAllocation, 'id'>),
    }));

    return {
      rooms: firestoreRooms.length > 0 ? firestoreRooms : DEFAULT_ROOMS_TEMPLATES,
      allocations,
      isFromFirestore: firestoreRooms.length > 0,
    };
  } catch (err) {
    console.warn('Unable to fetch Firestore rooms; falling back to starter templates:', err);
    return {
      rooms: DEFAULT_ROOMS_TEMPLATES,
      allocations: [],
      isFromFirestore: false,
    };
  }
}

export interface PrepareRoomBookingPayload {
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
  offer?: Offer | null;
  occupiedAllocations: Array<{ date: string; unitNumber: number; source: 'booking' | 'admin_block' }>;
}

export interface PreparedRoomBookingResult {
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

export async function prepareRoomBooking(
  payload: PrepareRoomBookingPayload,
): Promise<PreparedRoomBookingResult> {
  // Fetch fresh live allocations for this room directly from Firestore before preparing
  let mergedAllocations = payload.occupiedAllocations || [];
  try {
    const liveAllocSnap = await getDocs(
      query(collection(db, 'room_date_allocations'), where('roomId', '==', payload.roomId))
    );
    const liveAllocs = liveAllocSnap.docs.map((d) => {
      const data = d.data() as Partial<RoomDateAllocation>;
      return {
        date: String(data.date || ''),
        unitNumber: Number(data.unitNumber) || 0,
        source: (data.source === 'admin_block' ? 'admin_block' : 'booking') as 'booking' | 'admin_block',
      };
    });
    if (liveAllocs.length > 0) {
      mergedAllocations = liveAllocs;
    }
  } catch {
    // Fall back to caller's allocations if live read momentarily fails
  }

  return prepareRoomBookingWithFallback({
    ...payload,
    occupiedAllocations: mergedAllocations,
  });
}

export interface SubmitRoomBookingInput {
  prepared: PreparedRoomBookingResult;
  room: RoomItem;
  customerName: string;
  mobile: string;
  checkInDate: string;
  checkOutDate: string;
  guests: number;
  roomsBooked: number;
  specialRequest?: string;
  offerCode?: string;
}

export async function submitRoomBooking(input: SubmitRoomBookingInput): Promise<{
  bookingId: string;
  lookupKey: string;
}> {
  const { prepared, room } = input;
  const bookingId = prepared.bookingId;
  const lookupKey = prepared.lookupKey;
  const cleanMobile = normalizeDigits(input.mobile);
  const nowIso = new Date().toISOString();

  const initialTimeline: TimelineEntry[] = [
    {
      step: 'Booking Submitted',
      timestamp: nowIso,
      note: `Room booking submitted for ${room.name} (${input.roomsBooked} room${input.roomsBooked > 1 ? 's' : ''}, ${prepared.nights} night${prepared.nights > 1 ? 's' : ''}).`,
    },
    {
      step: 'Payment Verification Pending',
      timestamp: nowIso,
      note: 'Customer clicked "I HAVE PAID". Awaiting manual UPI/bank verification by Rishikesh admin.',
    },
  ];

  const batch = writeBatch(db);

  const customerUid = getActiveCustomerUid();

  // 1. Private Room Booking record
  batch.set(
    doc(db, 'room_bookings', bookingId),
    stripUndefined({
      bookingId,
      lookupKey,
      customerUid,
      roomId: room.id,
      roomName: room.name,
      roomCategory: room.category,
      customerName: input.customerName.trim(),
      mobile: cleanMobile,
      checkInDate: input.checkInDate,
      checkOutDate: input.checkOutDate,
      nights: prepared.nights,
      guests: input.guests,
      roomsBooked: input.roomsBooked,
      specialRequest: input.specialRequest?.trim() || undefined,
      pricePerNight: room.pricePerNight,
      roomCharges: prepared.roomCharges,
      additionalCharges: prepared.additionalCharges,
      discountAmount: prepared.discountAmount,
      offerCode: input.offerCode?.trim().toUpperCase() || undefined,
      totalAmount: prepared.totalAmount,
      advancePayment: prepared.advancePayment,
      remainingAmount: prepared.remainingAmount,
      payableNowAmount: prepared.payableNowAmount,
      paymentOption: prepared.paymentOption,
      paymentStatus: 'Payment Verification Pending' as PaymentStatus,
      bookingStatus: 'Payment Verification Pending' as RoomBookingStatus,
      allocatedSlotIds: prepared.allocatedSlotIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );

  // 2. Atomic room night unit allocations (prevents double-booking in Firestore!)
  for (const slot of prepared.allocatedSlots) {
    batch.set(doc(db, 'room_date_allocations', slot.id), {
      roomId: slot.roomId,
      date: slot.date,
      unitNumber: slot.unitNumber,
      bookingId,
      source: 'booking',
      createdAt: serverTimestamp(),
    });
  }

  // 3. SHA-256 keyed PII-minimized room booking tracker document
  batch.set(
    doc(db, 'room_booking_lookups', lookupKey),
    stripUndefined({
      bookingId,
      customerDisplayName: input.customerName.trim(),
      roomName: room.name,
      roomCategory: room.category,
      checkInDate: input.checkInDate,
      checkOutDate: input.checkOutDate,
      nights: prepared.nights,
      guests: input.guests,
      roomsBooked: input.roomsBooked,
      roomCharges: prepared.roomCharges,
      additionalCharges: prepared.additionalCharges,
      discountAmount: prepared.discountAmount,
      totalAmount: prepared.totalAmount,
      advancePayment: prepared.advancePayment,
      remainingAmount: prepared.remainingAmount,
      payableNowAmount: prepared.payableNowAmount,
      paymentStatus: 'Payment Verification Pending' as PaymentStatus,
      bookingStatus: 'Payment Verification Pending' as RoomBookingStatus,
      timeline: initialTimeline,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );

  // 4. Immutable audit log
  batch.set(doc(db, 'booking_status_logs', `log_${bookingId}_${Date.now()}`), {
    bookingId,
    newStatus: 'Payment Verification Pending',
    actionType: 'room_booking_submitted',
    actorEmail: 'customer',
    note: `Room booking submitted for ${room.name} (${input.checkInDate} to ${input.checkOutDate}). Awaiting manual payment verification.`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    void syncCustomerNameFromBookingBestEffort(input.customerName);
  } catch (err) {
    console.error('Room booking commit failed:', err);
    // Check whether an actual slot allocation conflict occurred rather than masking validation errors
    try {
      const checks = await Promise.all(
        prepared.allocatedSlots
          .slice(0, 8)
          .map((slot) => getDoc(doc(db, 'room_date_allocations', slot.id)))
      );
      if (checks.some((snap) => snap.exists())) {
        throw new Error(
          'One or more rooms for these dates were just booked by another guest. Please refresh availability and select another room or date.'
        );
      }
    } catch (checkErr) {
      if (checkErr instanceof Error && checkErr.message.includes('just booked')) {
        throw checkErr;
      }
    }
    throw err;
  }

  return { bookingId, lookupKey };
}

export async function lookupRoomBooking(
  bookingIdInput: string,
  mobileInput: string,
): Promise<RoomBookingLookupRecord | null> {
  const data = await computeLookupHashWithFallback(
    '/api/rooms/lookup-hash',
    bookingIdInput,
    mobileInput,
    /^RSRM-[0-9]{4}-[A-Z0-9]{5,10}$/,
    'Invalid Room Booking ID format. Example: RSRM-2026-AB12CD'
  );

  const snap = await getDoc(doc(db, 'room_booking_lookups', data.lookupKey));
  if (!snap.exists()) return null;
  return snap.data() as RoomBookingLookupRecord;
}

// ============================================================================
// ADMIN ROOM MANAGEMENT OPERATIONS
// ============================================================================

export async function fetchAdminRoomData(): Promise<{
  rooms: RoomItem[];
  allocations: RoomDateAllocation[];
  bookings: RoomBookingRecord[];
}> {
  const [roomsSnap, allocSnap, bookingsSnap] = await Promise.all([
    getDocs(collection(db, 'rooms')),
    getDocs(collection(db, 'room_date_allocations')),
    getDocs(query(collection(db, 'room_bookings'), orderBy('createdAt', 'desc'))),
  ]);

  const rooms: RoomItem[] = roomsSnap.docs
    .map((d) => normalizeRoomDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));

  const allocations: RoomDateAllocation[] = allocSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<RoomDateAllocation, 'id'>),
  }));

  const bookings: RoomBookingRecord[] = bookingsSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as RoomBookingRecord),
  }));

  return { rooms, allocations, bookings };
}

export async function adminInitializeStarterRooms(): Promise<void> {
  const batch = writeBatch(db);
  for (const room of DEFAULT_ROOMS_TEMPLATES) {
    const { id, ...rest } = room;
    batch.set(
      doc(db, 'rooms', id),
      stripUndefined({
        ...rest,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  }
  await batch.commit();
}

export async function adminSaveRoom(room: RoomItem, isNew: boolean): Promise<void> {
  const { id, createdAt, ...rest } = room;
  const payload = stripUndefined({
    ...rest,
    createdAt: isNew || !createdAt ? serverTimestamp() : createdAt,
    updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'rooms', id), payload, { merge: !isNew });
}

export async function adminDeleteRoom(roomId: string): Promise<void> {
  await deleteDoc(doc(db, 'rooms', roomId));
}

export async function adminToggleRoomDateBlock(
  roomId: string,
  date: string,
  shouldBlock: boolean,
  note = 'Blocked manually by admin',
): Promise<void> {
  const allocId = `${roomId}_${date}_ADMIN_BLOCK`;
  if (shouldBlock) {
    await setDoc(doc(db, 'room_date_allocations', allocId), {
      roomId,
      date,
      unitNumber: 0,
      bookingId: 'ADMIN_BLOCK',
      source: 'admin_block',
      note,
      createdAt: serverTimestamp(),
    });
  } else {
    await deleteDoc(doc(db, 'room_date_allocations', allocId));
  }
}

export async function adminUpdateRoomBooking(params: {
  booking: RoomBookingRecord;
  actorEmail: string;
  bookingStatus: RoomBookingStatus;
  paymentStatus: PaymentStatus;
  adminNotes?: string;
  rejectionReason?: string;
  timelineNote?: string;
}): Promise<void> {
  const { booking, actorEmail, bookingStatus, paymentStatus } = params;
  const batch = writeBatch(db);

  // Release allocated room night slots when booking is Cancelled, Rejected, or Checked Out
  const shouldReleaseSlots =
    bookingStatus === 'Booking Cancelled' ||
    bookingStatus === 'Booking Rejected' ||
    bookingStatus === 'Checked Out';

  if (shouldReleaseSlots && Array.isArray(booking.allocatedSlotIds)) {
    for (const slotId of booking.allocatedSlotIds) {
      batch.delete(doc(db, 'room_date_allocations', slotId));
    }
  }

  batch.update(
    doc(db, 'room_bookings', booking.bookingId),
    stripUndefined({
      bookingStatus,
      paymentStatus,
      adminNotes: params.adminNotes ?? booking.adminNotes ?? '',
      rejectionReason: params.rejectionReason ?? booking.rejectionReason ?? '',
      allocatedSlotIds: shouldReleaseSlots ? [] : booking.allocatedSlotIds || [],
      updatedAt: serverTimestamp(),
    }),
  );

  // Update public tracker lookup timeline
  const lookupRef = doc(db, 'room_booking_lookups', booking.lookupKey);
  const lookupSnap = await getDoc(lookupRef);
  const existingTimeline: TimelineEntry[] = lookupSnap.exists()
    ? ((lookupSnap.data().timeline as TimelineEntry[]) || [])
    : [];

  const updatedTimeline: TimelineEntry[] = [
    ...existingTimeline,
    {
      step: bookingStatus,
      timestamp: new Date().toISOString(),
      note:
        params.timelineNote ||
        `Status updated to ${bookingStatus} (Payment: ${paymentStatus}).`,
    },
  ].slice(-20);

  if (lookupSnap.exists()) {
    batch.update(
      lookupRef,
      stripUndefined({
        bookingStatus,
        paymentStatus,
        rejectionReason: params.rejectionReason ?? booking.rejectionReason ?? '',
        timeline: updatedTimeline,
        updatedAt: serverTimestamp(),
      }),
    );
  }

  batch.set(doc(db, 'booking_status_logs', `log_${booking.bookingId}_${Date.now()}`), {
    bookingId: booking.bookingId,
    previousStatus: booking.bookingStatus,
    newStatus: bookingStatus,
    actionType: 'admin_room_update',
    actorEmail,
    note:
      params.timelineNote ||
      `Updated room booking to ${bookingStatus} | Payment: ${paymentStatus}${shouldReleaseSlots ? ' | Room slots released' : ''}`,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
}
