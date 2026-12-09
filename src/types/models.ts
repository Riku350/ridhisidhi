export type ServiceCategory = 'adventure' | 'spiritual' | 'transport';
export type ServiceFormType = 'standard' | 'scooty' | 'chardham' | 'ticket' | 'guide';
export type PricingUnit = 'per_person' | 'per_day' | 'per_package' | 'per_hour' | 'service_charge';

export type PaymentStatus =
  | 'Payment Verification Pending'
  | 'Payment Verified'
  | 'Payment Rejected';

export type BookingStatus =
  | 'Booking Submitted'
  | 'Payment Verification Pending'
  | 'Payment Verified'
  | 'Booking Confirmed'
  | 'Service Scheduled'
  | 'Service Completed'
  | 'Booking Rejected'
  | 'Booking Cancelled';

export type PaymentOption = 'full' | 'advance' | 'inquiry';

export type DocumentCategory =
  | 'id_front'
  | 'id_back'
  | 'driving_licence'
  | 'participant_photo'
  | 'payment_screenshot';

export type GalleryCategory =
  | 'rafting'
  | 'bungee'
  | 'camping'
  | 'yatra'
  | 'ganga_aarti'
  | 'customer_experience';

export type BannerDisplayMode = 'fit_full' | 'responsive_cover' | 'natural_aspect';

export type PdfTemplateType =
  | 'booking_request'
  | 'payment_receipt'
  | 'confirmed_voucher'
  | 'travel_itinerary'
  | 'customer_invoice';

export interface HeroBanner {
  id: string;
  title?: string;
  subtitle?: string;
  buttonText?: string;
  buttonDestination?: string;
  desktopImageUrl: string;
  desktopWidth: number;
  desktopHeight: number;
  desktopAspectRatio: number;
  mobileImageUrl?: string;
  mobileWidth?: number;
  mobileHeight?: number;
  mobileAspectRatio?: number;
  displayMode: BannerDisplayMode;
  priority: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HeroVideo {
  id: string;
  title: string;
  videoUrl: string;
  storagePath: string;
  mimeType: 'video/mp4' | 'video/webm';
  sizeBytes: number;
  durationSeconds: number;
  displayDurationSeconds: number; // 0 means play full natural video duration
  displayOrder: number;
  active: boolean;
  isHomepagePrimary: boolean;
  fallbackImageUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WebsiteSettings {
  businessName: string;
  ownerName?: string;
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  heroImageUrl?: string;
  bannerText?: string;
  logoUrl?: string;
  email: string;
  whatsappNumber: string;
  callNumber: string;
  address: string;
  aboutText?: string;
  upiId?: string;
  upiDisplayName: string;
  customQrImageUrl?: string;
  paymentInstructions?: string;
  advancePaymentPercent: number;
  allowPartialPayment: boolean;
  refundPolicy?: string;
  privacyPolicy?: string;
  termsPolicy?: string;
  updatedAt?: unknown;
}

export interface ServiceItem {
  id: string;
  slug: string;
  name: string;
  category: ServiceCategory;
  formType: ServiceFormType;
  shortDescription: string;
  description: string;
  images: string[];
  pricingUnit: PricingUnit;
  basePrice: number;
  priceConfigured: boolean;
  active: boolean;
  availableDates: string[];
  timeSlots: string[];
  maxDailyBookings: number;
  instructions: string;
  safetyRequirements: string;
  minAge: number;
  requiresIdProof: boolean;
  idRequirementReason: string;
  requiresDrivingLicence: boolean;
  requiresParticipantPhoto: boolean;
  itinerary: string;
  inclusions: string[];
  exclusions: string[];
  duration: string;
  location?: string;
  videoUrl?: string;
  bookingConditions?: string;
  sortOrder: number;
  updatedAt?: unknown;
}

export interface ServicePackage {
  id: string;
  serviceId: string;
  name: string;
  description: string;
  price: number;
  additionalCharges: number;
  pricingUnit: PricingUnit;
  duration?: string;
  inclusions?: string[];
  exclusions?: string[];
  active: boolean;
  updatedAt?: unknown;
}

export interface Offer {
  id: string;
  code: string;
  title: string;
  description?: string;
  discountType: 'percentage' | 'flat';
  discountValue: number;
  minBookingAmount: number;
  applicableCategory: 'all' | ServiceCategory;
  validUntil?: string;
  active: boolean;
  updatedAt?: unknown;
}

export interface GalleryPhoto {
  id: string;
  title: string;
  category: GalleryCategory;
  imageUrl: string;
  caption?: string;
  customerConsentConfirmed: boolean;
  sortOrder: number;
  createdAt?: unknown;
}

export interface UploadedDocDraft {
  docId: string;
  category: DocumentCategory;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  sizeBytes: number;
  dataUrl?: string;
  storagePath?: string;
  rawFile?: File;
}

export interface ParticipantDraft {
  id: string;
  fullName: string;
  age: string;
  gender: string;
  mobile: string;
  idType: string;
  idNumber: string;
  idFront?: UploadedDocDraft | null;
  idBack?: UploadedDocDraft | null;
  photo?: UploadedDocDraft | null;
  drivingLicence?: UploadedDocDraft | null;
}

export interface ParticipantRecord {
  id: string;
  bookingId: string;
  fullName: string;
  age: number;
  gender?: string;
  mobile?: string;
  idType?: string;
  idNumber?: string;
  idFrontDocId?: string;
  idBackDocId?: string;
  photoDocId?: string;
  drivingLicenceDocId?: string;
  createdAt?: unknown;
}

export interface PrivateDocumentRecord {
  id: string;
  bookingId: string;
  category: DocumentCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath?: string;
  dataUrl?: string;
  createdAt?: unknown;
}

export interface TimelineEntry {
  step: string;
  timestamp: string;
  note?: string;
}

export interface CustomerProfile {
  uid: string;
  mobile: string; // 10-digit Indian mobile number
  phoneE164: string; // Verified E.164 phone number e.g. +919876543210
  name: string;
  status: 'active' | 'disabled';
  createdAt?: unknown;
  lastLoginAt?: unknown;
  updatedAt?: unknown;
}

export interface BookingRecord {
  id?: string;
  bookingId: string;
  lookupKey: string;
  customerUid?: string;
  serviceId: string;
  serviceName: string;
  serviceCategory: ServiceCategory;
  formType: ServiceFormType;
  packageId?: string;
  packageName?: string;
  customerName: string;
  mobile: string;
  whatsapp?: string;
  email?: string;
  adults: number;
  children: number;
  bookingDate: string;
  endDate?: string;
  rentalDays?: number;
  preferredTime?: string;
  pickupLocation?: string;
  scootyModel?: string;
  emergencyContact?: string;
  travelFrom?: string;
  travelTo?: string;
  travelClass?: string;
  specialRequirements?: string;
  additionalNotes?: string;
  offerCode?: string;
  subtotal: number;
  additionalCharges: number;
  discountAmount: number;
  totalAmount: number;
  payableNowAmount: number;
  paymentOption: PaymentOption;
  paymentStatus: PaymentStatus;
  bookingStatus: BookingStatus;
  privacyConsent: boolean;
  isTicketRequest: boolean;
  adminNotes?: string;
  rejectionReason?: string;
  participantCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  bookingId: string;
  amountExpected: number;
  amountClaimed: number;
  paymentOption: PaymentOption;
  upiIdUsed?: string;
  utrNumber?: string;
  screenshotDocId?: string;
  confirmationMethod?: 'i_have_paid_button' | 'inquiry_request' | 'legacy_utr';
  status: PaymentStatus;
  verifiedBy?: string;
  rejectionReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BookingLookupRecord {
  bookingId: string;
  customerDisplayName: string;
  serviceName: string;
  serviceCategory: ServiceCategory;
  packageName?: string;
  bookingDate: string;
  endDate?: string;
  guestCount: number;
  subtotal?: number;
  additionalCharges?: number;
  discountAmount?: number;
  totalAmount: number;
  payableNowAmount: number;
  paymentStatus: PaymentStatus;
  bookingStatus: BookingStatus;
  isTicketRequest: boolean;
  rejectionReason?: string;
  timeline: TimelineEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BookingStatusLog {
  id: string;
  bookingId: string;
  previousStatus?: string;
  newStatus: string;
  actionType: string;
  actorEmail: string;
  note?: string;
  createdAt?: unknown;
}

// ============================================================================
// ADVANCED BIKE & SCOOTY RENTAL SYSTEM (COMPLETELY SEPARATE FROM TRAVEL)
// ============================================================================

export type VehicleCategory =
  | 'scooty'
  | 'scooter'
  | 'motorcycle'
  | 'premium_bike'
  | 'other';

export type VehicleAvailabilityStatus = 'available' | 'unavailable' | 'maintenance';

export type RentalBookingStatus =
  | 'Booking Request Submitted'
  | 'Admin Verification Pending'
  | 'Documents Verification'
  | 'Payment Pending'
  | 'Booking Confirmed'
  | 'Vehicle Handed Over'
  | 'Vehicle Returned'
  | 'Deposit Refund Pending'
  | 'Booking Completed'
  | 'Booking Rejected'
  | 'Booking Cancelled';

export type RentalDepositStatus =
  | 'Not Collected'
  | 'Collected'
  | 'Refund Pending'
  | 'Refunded'
  | 'Adjusted';

export type RentalDocumentCategory =
  | 'driving_licence_front'
  | 'driving_licence_back'
  | 'additional_id_proof'
  | 'customer_live_photo';

export interface RentalVehicle {
  id: string;
  slug: string;
  name: string;
  brand: string;
  model: string;
  category: VehicleCategory;
  images: string[];
  description: string;
  perHourPrice?: number;
  perDayPrice: number;
  securityDeposit: number;
  additionalCharges?: number;
  availabilityStatus: VehicleAvailabilityStatus;
  fuelPolicy: string;
  helmetAvailability: string;
  rentalTerms: string;
  depositRefundPolicy: string;
  pickupLocation: string;
  features: string[];
  minAge: number;
  requiresDrivingLicence: boolean;
  requiresAdditionalId: boolean;
  requiresLivePhoto: boolean;
  active: boolean;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RentalVehiclePrivate {
  vehicleId: string;
  registrationNumber: string;
  insuranceValidUntil?: string;
  rcNote?: string;
  updatedAt?: unknown;
}

export interface RentalDateLock {
  id: string; // `${vehicleId}_${YYYY-MM-DD}`
  vehicleId: string;
  date: string; // YYYY-MM-DD
  bookingId: string; // RSBR-* or ADMIN_BLOCK
  source: 'booking' | 'admin_block';
  note?: string;
  createdAt?: unknown;
}

export interface RentalUploadedDocDraft {
  docId: string;
  category: RentalDocumentCategory;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  sizeBytes: number;
  dataUrl?: string;
  storagePath?: string;
  rawFile?: File;
}

export interface RentalPrivateDocumentRecord {
  id: string;
  bookingId: string;
  category: RentalDocumentCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath?: string;
  dataUrl?: string;
  createdAt?: unknown;
}

export interface RentalBookingRecord {
  id?: string;
  bookingId: string; // RSBR-YYYY-XXXXXX
  lookupKey: string;
  customerUid?: string;
  vehicleId: string;
  vehicleName: string;
  vehicleBrand: string;
  vehicleModel: string;
  vehicleCategory: VehicleCategory;
  customerName: string;
  mobile: string;
  whatsapp: string;
  email?: string;
  currentAddress: string;
  riderAge: number;
  startDate: string;
  startTime: string;
  returnDate: string;
  returnTime: string;
  pickupLocation: string;
  returnLocation: string;
  billingMode: 'daily' | 'hourly';
  durationDays: number;
  durationHours: number;
  drivingLicenceNumber?: string;
  licenceFrontDocId?: string;
  licenceBackDocId?: string;
  additionalIdType?: string;
  additionalIdNumber?: string;
  additionalIdDocId?: string;
  livePhotoDocId?: string;
  documentStatus: string;
  rentalCharges: number;
  additionalCharges: number;
  discountAmount: number;
  offerCode?: string;
  securityDeposit: number;
  totalRequired: number;
  advancePayment: number;
  remainingAmount: number;
  paymentStatus: PaymentStatus;
  depositStatus: RentalDepositStatus;
  depositCollectedAmount?: number;
  depositRefundedAmount?: number;
  depositRefundNote?: string;
  bookingStatus: RentalBookingStatus;
  agreedToRentalTerms: boolean;
  adminNotes?: string;
  rejectionReason?: string;
  lockedDates: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RentalBookingLookupRecord {
  bookingId: string;
  customerDisplayName: string;
  vehicleName: string;
  vehicleCategory: VehicleCategory;
  startDate: string;
  startTime: string;
  returnDate: string;
  returnTime: string;
  pickupLocation: string;
  returnLocation: string;
  durationDays: number;
  durationHours: number;
  rentalCharges: number;
  additionalCharges: number;
  discountAmount: number;
  securityDeposit: number;
  totalRequired: number;
  advancePayment: number;
  remainingAmount: number;
  paymentStatus: PaymentStatus;
  depositStatus: RentalDepositStatus;
  bookingStatus: RentalBookingStatus;
  rejectionReason?: string;
  timeline: TimelineEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

// ============================================================================
// SEPARATE ROOM BOOKING SYSTEM (COMPLETELY INDEPENDENT FROM SERVICES & RENTALS)
// ============================================================================

export type RoomCategory =
  | 'single_room'
  | 'double_bed_room'
  | 'family_room'
  | 'deluxe_room'
  | 'ac_room'
  | 'non_ac_room';

export type RoomAvailabilityStatus = 'available' | 'unavailable' | 'maintenance';

export type RoomBookingStatus =
  | 'Booking Submitted'
  | 'Payment Verification Pending'
  | 'Payment Verified'
  | 'Booking Confirmed'
  | 'Checked In'
  | 'Checked Out'
  | 'Booking Rejected'
  | 'Booking Cancelled';

export interface RoomFacilities {
  ac: boolean;
  attachedBathroom: boolean;
  wifi: boolean;
  hotWater: boolean;
  balcony: boolean;
  parking: boolean;
  powerBackup: boolean;
  riverView: boolean;
  tv: boolean;
  extraMattress: boolean;
}

export interface RoomItem {
  id: string;
  slug: string;
  name: string;
  category: RoomCategory;
  images: string[];
  description: string;
  bedDetails: string;
  pricePerNight: number;
  weekendPrice?: number;
  seasonalPrice?: number;
  seasonalPriceActive?: boolean;
  specialDiscountPercent?: number;
  extraGuestCharge?: number;
  additionalCharges: number;
  totalRooms: number;
  maintenanceRooms?: number;
  maxGuestsPerRoom: number;
  checkInTime: string;
  checkOutTime: string;
  location: string;
  facilities: RoomFacilities;
  otherFacilities?: string[];
  roomRules?: string;
  availabilityStatus: RoomAvailabilityStatus;
  active: boolean;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoomDateAllocation {
  id: string; // `${roomId}_${YYYY-MM-DD}_u${unitNumber}` or `${roomId}_${YYYY-MM-DD}_ADMIN_BLOCK`
  roomId: string;
  date: string; // YYYY-MM-DD (night stayed)
  unitNumber: number; // 1..totalRooms for bookings, 0 for admin block
  bookingId: string; // RSRM-* or ADMIN_BLOCK
  source: 'booking' | 'admin_block';
  note?: string;
  createdAt?: unknown;
}

export interface RoomBookingRecord {
  id?: string;
  bookingId: string; // RSRM-YYYY-XXXXXX
  lookupKey: string;
  customerUid?: string;
  roomId: string;
  roomName: string;
  roomCategory: RoomCategory;
  customerName: string;
  mobile: string;
  checkInDate: string; // YYYY-MM-DD
  checkOutDate: string; // YYYY-MM-DD
  nights: number;
  guests: number;
  roomsBooked: number;
  specialRequest?: string;
  pricePerNight: number;
  roomCharges: number;
  additionalCharges: number;
  discountAmount: number;
  offerCode?: string;
  totalAmount: number;
  advancePayment: number;
  remainingAmount: number;
  payableNowAmount: number;
  paymentOption: 'full' | 'advance';
  paymentStatus: PaymentStatus;
  bookingStatus: RoomBookingStatus;
  allocatedSlotIds: string[];
  adminNotes?: string;
  rejectionReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoomBookingLookupRecord {
  bookingId: string;
  customerDisplayName: string;
  roomName: string;
  roomCategory: RoomCategory;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  guests: number;
  roomsBooked: number;
  roomCharges: number;
  additionalCharges: number;
  discountAmount: number;
  totalAmount: number;
  advancePayment: number;
  remainingAmount: number;
  payableNowAmount: number;
  paymentStatus: PaymentStatus;
  bookingStatus: RoomBookingStatus;
  rejectionReason?: string;
  timeline: TimelineEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

// ============================================================================
// BUNGEE JUMPING & ADVENTURE COMBOS SYSTEM
// ============================================================================

export type BungeeActivityCategory = 'individual' | 'combo';
export type BungeePricingType = 'per_person' | 'couple';

export interface BungeeActivityItem {
  id: string;
  name: string;
  category: BungeeActivityCategory;
  price: number;
  pricingType: BungeePricingType;
  includesText: string;
  description: string;
  imageUrl: string;
  highlightLabel?: string;
  active: boolean;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BungeeConfig {
  heroImageUrl: string;
  pickupHeadline: string;
  pickupDetails: string;
  cabDepartureSlots: string[];
  openDaysHeadline: string;
  openDaysDetails: string;
  blockedDates: string[];
  updatedAt?: unknown;
}


