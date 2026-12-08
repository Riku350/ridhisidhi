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
  dataUrl: string;
  storagePath?: string;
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

export interface BookingRecord {
  id?: string;
  bookingId: string;
  lookupKey: string;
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
