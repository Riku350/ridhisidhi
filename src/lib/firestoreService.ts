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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  dataUrlToBlob,
  db,
  deleteStorageObjectBestEffort,
  handleFirestoreError,
  OperationType,
  uploadPrivateDocToStorageIfEnabled,
} from './firebase';
import {
  DEFAULT_BANNERS,
  DEFAULT_GALLERY_ITEMS,
  DEFAULT_SERVICES_STRUCTURE,
  DEFAULT_SETTINGS,
} from './defaults';
import { computeLookupHashWithFallback } from './bookingEngine';
import {
  getActiveCustomerUid,
  syncCustomerNameFromBookingBestEffort,
} from './customerAuth';
import type {
  BookingLookupRecord,
  BookingRecord,
  BookingStatus,
  BookingStatusLog,
  GalleryPhoto,
  HeroBanner,
  HeroVideo,
  Offer,
  ParticipantDraft,
  ParticipantRecord,
  PaymentOption,
  PaymentRecord,
  PaymentStatus,
  PrivateDocumentRecord,
  ServiceItem,
  ServicePackage,
  TimelineEntry,
  UploadedDocDraft,
  WebsiteSettings,
} from '../types/models';

export interface PublicSiteData {
  settings: WebsiteSettings;
  banners: HeroBanner[];
  heroVideos: HeroVideo[];
  services: ServiceItem[];
  packages: ServicePackage[];
  offers: Offer[];
  gallery: GalleryPhoto[];
  hasDbServices: boolean;
  hasDbSettings: boolean;
  hasDbBanners: boolean;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

const PUBLIC_CACHE_TTL_MS = 3 * 60 * 1000;

export interface HomeEssentialData {
  settings: WebsiteSettings;
  banners: HeroBanner[];
  heroVideos: HeroVideo[];
  services: ServiceItem[];
  packages: ServicePackage[];
  hasDbServices: boolean;
  hasDbSettings: boolean;
  hasDbBanners: boolean;
}

let homeEssentialCache: { data: HomeEssentialData; expiresAt: number } | null = null;
let offersCache: { data: Offer[]; expiresAt: number } | null = null;
let galleryCache: { data: GalleryPhoto[]; expiresAt: number } | null = null;

export function invalidatePublicCache(): void {
  homeEssentialCache = null;
  offersCache = null;
  galleryCache = null;
}

export async function fetchHomeEssentialData(forceRefresh = false): Promise<HomeEssentialData> {
  if (!forceRefresh && homeEssentialCache && Date.now() < homeEssentialCache.expiresAt) {
    return homeEssentialCache.data;
  }

  const [settingsRes, bannersRes, servicesRes, packagesRes, videosRes] = await Promise.all([
    getDoc(doc(db, 'website_settings', 'main'))
      .then((snap) =>
        snap.exists()
          ? { settings: { ...DEFAULT_SETTINGS, ...(snap.data() as WebsiteSettings) }, hasDb: true }
          : { settings: { ...DEFAULT_SETTINGS }, hasDb: false }
      )
      .catch((error) => {
        console.warn('Unable to read website_settings/main, using defaults:', error);
        return { settings: { ...DEFAULT_SETTINGS }, hasDb: false };
      }),
    getDocs(query(collection(db, 'banners'), limit(20)))
      .then((snap) =>
        !snap.empty
          ? {
              banners: snap.docs
                .map((d) => ({ ...(d.data() as HeroBanner), id: d.id }))
                .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)),
              hasDb: true,
            }
          : { banners: DEFAULT_BANNERS, hasDb: false }
      )
      .catch((error) => {
        console.warn('Unable to read banners collection, using defaults:', error);
        return { banners: DEFAULT_BANNERS, hasDb: false };
      }),
    getDocs(query(collection(db, 'services'), limit(60)))
      .then((snap) =>
        !snap.empty
          ? {
              services: snap.docs
                .map((d) => ({ ...(d.data() as ServiceItem), id: d.id }))
                .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)),
              hasDb: true,
            }
          : { services: DEFAULT_SERVICES_STRUCTURE, hasDb: false }
      )
      .catch((error) => {
        console.warn('Unable to read services collection, using defaults:', error);
        return { services: DEFAULT_SERVICES_STRUCTURE, hasDb: false };
      }),
    getDocs(query(collection(db, 'packages'), limit(120)))
      .then((snap) => snap.docs.map((d) => ({ ...(d.data() as ServicePackage), id: d.id })))
      .catch((error) => {
        console.warn('Unable to read packages collection:', error);
        return [] as ServicePackage[];
      }),
    getDocs(query(collection(db, 'hero_videos'), limit(15)))
      .then((snap) =>
        !snap.empty
          ? snap.docs
              .map((d) => ({ ...(d.data() as HeroVideo), id: d.id }))
              .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99))
          : ([] as HeroVideo[])
      )
      .catch((error) => {
        console.warn('Unable to read hero_videos collection, falling back to banners:', error);
        return [] as HeroVideo[];
      }),
  ]);

  const data: HomeEssentialData = {
    settings: settingsRes.settings,
    hasDbSettings: settingsRes.hasDb,
    banners: bannersRes.banners,
    hasDbBanners: bannersRes.hasDb,
    services: servicesRes.services,
    hasDbServices: servicesRes.hasDb,
    packages: packagesRes,
    heroVideos: videosRes,
  };

  homeEssentialCache = { data, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
  return data;
}

export async function fetchPublicOffers(forceRefresh = false): Promise<Offer[]> {
  if (!forceRefresh && offersCache && Date.now() < offersCache.expiresAt) {
    return offersCache.data;
  }
  try {
    const snap = await getDocs(query(collection(db, 'offers'), limit(50)));
    const offers = snap.docs.map((d) => ({ ...(d.data() as Offer), id: d.id }));
    offersCache = { data: offers, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
    return offers;
  } catch (error) {
    console.warn('Unable to read offers collection:', error);
    return [];
  }
}

export async function fetchPublicGallery(forceRefresh = false): Promise<GalleryPhoto[]> {
  if (!forceRefresh && galleryCache && Date.now() < galleryCache.expiresAt) {
    return galleryCache.data;
  }
  try {
    const snap = await getDocs(query(collection(db, 'gallery'), limit(60)));
    const gallery = !snap.empty
      ? snap.docs
          .map((d) => ({ ...(d.data() as GalleryPhoto), id: d.id }))
          .sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99))
      : DEFAULT_GALLERY_ITEMS;
    galleryCache = { data: gallery, expiresAt: Date.now() + PUBLIC_CACHE_TTL_MS };
    return gallery;
  } catch (error) {
    console.warn('Unable to read gallery collection, using defaults:', error);
    return DEFAULT_GALLERY_ITEMS;
  }
}

export async function fetchPublicSiteData(forceRefresh = false): Promise<PublicSiteData> {
  const [essential, offers, gallery] = await Promise.all([
    fetchHomeEssentialData(forceRefresh),
    fetchPublicOffers(forceRefresh),
    fetchPublicGallery(forceRefresh),
  ]);

  return {
    ...essential,
    offers,
    gallery,
  };
}

export interface SubmitBookingInput {
  bookingId: string;
  lookupKey: string;
  service: ServiceItem;
  selectedPackage: ServicePackage | null;
  customerName: string;
  mobile: string;
  whatsapp: string;
  email: string;
  adults: number;
  children: number;
  bookingDate: string;
  endDate: string;
  rentalDays: number;
  preferredTime: string;
  pickupLocation: string;
  scootyModel: string;
  emergencyContact: string;
  travelFrom: string;
  travelTo: string;
  travelClass: string;
  specialRequirements: string;
  additionalNotes: string;
  offerCode: string;
  subtotal: number;
  additionalCharges: number;
  discountAmount: number;
  totalAmount: number;
  payableNowAmount: number;
  paymentOption: PaymentOption;
  upiIdUsed: string;
  confirmationMethod: 'i_have_paid_button' | 'inquiry_request';
  participants: ParticipantDraft[];
  privacyConsent: boolean;
}

export async function submitCustomerBooking(input: SubmitBookingInput): Promise<BookingRecord> {
  const nowIso = new Date().toISOString();
  const initialStatus: BookingStatus = 'Payment Verification Pending';
  const initialPaymentStatus: PaymentStatus = 'Payment Verification Pending';

  const privateDocsToWrite: {
    docId: string;
    category: UploadedDocDraft['category'];
    fileName: string;
    mimeType: UploadedDocDraft['mimeType'];
    sizeBytes: number;
    dataUrl?: string;
    storagePath?: string;
  }[] = [];

  const registerDoc = async (draft?: UploadedDocDraft | null): Promise<string | undefined> => {
    if (!draft) return undefined;
    let storagePath = draft.storagePath || '';
    const uploadSource: Blob | null =
      draft.rawFile || (draft.dataUrl ? dataUrlToBlob(draft.dataUrl) : null);

    if (!storagePath && uploadSource) {
      storagePath = await uploadPrivateDocToStorageIfEnabled(
        uploadSource,
        input.bookingId,
        draft.docId,
        draft.mimeType
      );
    }

    const safeDataUrl = draft.dataUrl ? draft.dataUrl.slice(0, 699000) : undefined;
    if (!storagePath && !safeDataUrl) {
      throw new Error(
        `Could not upload "${draft.fileName}" to secure document storage. Please retry or upload a JPG/PNG photo of the document.`
      );
    }

    privateDocsToWrite.push({
      docId: draft.docId,
      category: draft.category,
      fileName: draft.fileName.slice(0, 155),
      mimeType: draft.mimeType,
      sizeBytes: Math.max(1, Math.min(20971520, draft.sizeBytes)),
      dataUrl: safeDataUrl,
      storagePath: storagePath || undefined,
    });
    return draft.docId;
  };

  const isPaymentClicked = input.confirmationMethod === 'i_have_paid_button' && input.payableNowAmount > 0;

  const normalizedParticipants: {
    id: string;
    payload: Record<string, unknown>;
  }[] = [];

  const effectiveParticipants: ParticipantDraft[] =
    input.participants.length > 0
      ? input.participants
      : [
          {
            id: 'p_1',
            fullName: input.customerName.trim(),
            age: '25',
            gender: '',
            mobile: input.mobile.replace(/\D/g, ''),
            idType: '',
            idNumber: '',
          },
        ];

  for (let idx = 0; idx < effectiveParticipants.length; idx++) {
    const p = effectiveParticipants[idx];
    const idFrontDocId = await registerDoc(p.idFront);
    const idBackDocId = await registerDoc(p.idBack);
    const photoDocId = await registerDoc(p.photo);
    const drivingLicenceDocId = await registerDoc(p.drivingLicence);

    const parsedAge = Math.max(1, Math.min(120, Number(p.age) || 18));
    normalizedParticipants.push({
      id: `part_${idx + 1}_${Math.random().toString(36).slice(2, 7)}`,
      payload: stripUndefined({
        bookingId: input.bookingId,
        fullName: (p.fullName.trim() || input.customerName.trim()).slice(0, 120),
        age: parsedAge,
        gender: p.gender?.trim().slice(0, 30) || undefined,
        mobile: p.mobile?.replace(/\D/g, '').slice(0, 15) || undefined,
        idType: p.idType?.trim().slice(0, 60) || undefined,
        idNumber: p.idNumber?.trim().slice(0, 60) || undefined,
        idFrontDocId,
        idBackDocId,
        photoDocId,
        drivingLicenceDocId,
        createdAt: serverTimestamp(),
      }),
    });
  }

  const customerUid = getActiveCustomerUid();
  const bookingPayload = stripUndefined({
    bookingId: input.bookingId,
    lookupKey: input.lookupKey,
    customerUid,
    serviceId: input.service.id,
    serviceName: input.service.name.slice(0, 120),
    serviceCategory: input.service.category,
    formType: input.service.formType,
    packageId: input.selectedPackage?.id || undefined,
    packageName: input.selectedPackage?.name.slice(0, 120) || undefined,
    customerName: input.customerName.trim().slice(0, 120),
    mobile: input.mobile.replace(/\D/g, '').slice(0, 15),
    whatsapp: input.whatsapp.replace(/\D/g, '').slice(0, 15) || undefined,
    email: input.email.trim().slice(0, 160) || undefined,
    adults: Math.max(1, Math.min(100, input.adults)),
    children: Math.max(0, Math.min(100, input.children)),
    bookingDate: input.bookingDate,
    endDate: input.endDate || undefined,
    rentalDays: input.rentalDays >= 1 ? Math.min(90, input.rentalDays) : undefined,
    preferredTime: input.preferredTime.trim().slice(0, 60) || undefined,
    pickupLocation: input.pickupLocation.trim().slice(0, 200) || undefined,
    scootyModel: input.scootyModel.trim().slice(0, 100) || undefined,
    emergencyContact: input.emergencyContact.trim().slice(0, 120) || undefined,
    travelFrom: input.travelFrom.trim().slice(0, 120) || undefined,
    travelTo: input.travelTo.trim().slice(0, 120) || undefined,
    travelClass: input.travelClass.trim().slice(0, 80) || undefined,
    specialRequirements: input.specialRequirements.trim().slice(0, 1000) || undefined,
    additionalNotes: input.additionalNotes.trim().slice(0, 1000) || undefined,
    offerCode: input.offerCode.trim().toUpperCase().slice(0, 40) || undefined,
    subtotal: Math.max(0, Math.round(input.subtotal)),
    additionalCharges: Math.max(0, Math.round(input.additionalCharges)),
    discountAmount: Math.max(0, Math.round(input.discountAmount)),
    totalAmount: Math.max(0, Math.round(input.totalAmount)),
    payableNowAmount: Math.max(0, Math.min(Math.round(input.totalAmount), Math.round(input.payableNowAmount))),
    paymentOption: input.paymentOption,
    paymentStatus: initialPaymentStatus,
    bookingStatus: initialStatus,
    privacyConsent: true,
    isTicketRequest: input.service.formType === 'ticket',
    participantCount: normalizedParticipants.length,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const initialTimeline: TimelineEntry[] = [
    {
      step: 'Booking Submitted',
      timestamp: nowIso,
      note: 'Booking received by Riddhi Siddhi Yatra Club.',
    },
    {
      step: 'Payment Verification Pending',
      timestamp: nowIso,
      note: isPaymentClicked
        ? 'Customer clicked "I HAVE PAID" — payment verification pending manual admin check.'
        : 'Booking request submitted — awaiting manual quote & verification by our Rishikesh desk.',
    },
  ];

  const lookupPayload = stripUndefined({
    bookingId: input.bookingId,
    customerDisplayName: input.customerName.trim().slice(0, 120),
    serviceName: input.service.name.slice(0, 120),
    serviceCategory: input.service.category,
    packageName: input.selectedPackage?.name.slice(0, 120) || undefined,
    bookingDate: input.bookingDate,
    endDate: input.endDate || undefined,
    guestCount: Math.max(1, input.adults + input.children),
    subtotal: Math.max(0, Math.round(input.subtotal)),
    additionalCharges: Math.max(0, Math.round(input.additionalCharges)),
    discountAmount: Math.max(0, Math.round(input.discountAmount)),
    totalAmount: Math.max(0, Math.round(input.totalAmount)),
    payableNowAmount: Math.max(0, Math.min(Math.round(input.totalAmount), Math.round(input.payableNowAmount))),
    paymentStatus: initialPaymentStatus,
    bookingStatus: initialStatus,
    isTicketRequest: input.service.formType === 'ticket',
    timeline: initialTimeline,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const paymentId = `pay_${input.bookingId.replace(/[^a-zA-Z0-9]/g, '_')}`;
  const paymentPayload = stripUndefined({
    bookingId: input.bookingId,
    amountExpected: Math.max(0, Math.round(input.payableNowAmount)),
    amountClaimed: Math.max(0, Math.round(input.payableNowAmount)),
    paymentOption: input.paymentOption,
    upiIdUsed: input.upiIdUsed.trim().slice(0, 120) || undefined,
    confirmationMethod: input.confirmationMethod,
    status: initialPaymentStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const logPayload = stripUndefined({
    bookingId: input.bookingId,
    newStatus: initialStatus,
    actionType: 'booking_submitted',
    actorEmail: 'customer',
    note: isPaymentClicked
      ? 'Customer clicked "I HAVE PAID" button — awaiting manual admin UPI/bank verification.'
      : 'Customer submitted booking inquiry request.',
    createdAt: serverTimestamp(),
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'bookings', input.bookingId), bookingPayload);
    batch.set(doc(db, 'booking_lookups', input.lookupKey), lookupPayload);
    batch.set(doc(db, 'payments', paymentId), paymentPayload);
    batch.set(doc(db, 'booking_status_logs', logId), logPayload);

    for (const part of normalizedParticipants) {
      batch.set(doc(db, 'bookings', input.bookingId, 'participants', part.id), part.payload);
    }

    for (const pdoc of privateDocsToWrite) {
      batch.set(
        doc(db, 'private_documents', pdoc.docId),
        stripUndefined({
          bookingId: input.bookingId,
          category: pdoc.category,
          fileName: pdoc.fileName,
          mimeType: pdoc.mimeType,
          sizeBytes: pdoc.sizeBytes,
          storagePath: pdoc.storagePath || undefined,
          dataUrl: pdoc.dataUrl,
          createdAt: serverTimestamp(),
        })
      );
    }

    await batch.commit();
    void syncCustomerNameFromBookingBestEffort(input.customerName);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `bookings/${input.bookingId}`);
  }

  return {
    ...(bookingPayload as unknown as BookingRecord),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function lookupCustomerBooking(
  bookingId: string,
  mobile: string
): Promise<BookingLookupRecord | null> {
  const data = await computeLookupHashWithFallback(
    '/api/lookup/hash',
    bookingId,
    mobile,
    /^(RSSC|RSBR|RSRM)-[0-9]{4}-[A-Z0-9]{5,10}$/,
    'Invalid Booking ID format. Example: RSSC-2026-AB12CD, RSBR-2026-AB12CD, or RSRM-2026-AB12CD'
  );

  try {
    const snap = await getDoc(doc(db, 'booking_lookups', data.lookupKey));
    if (!snap.exists()) return null;
    return snap.data() as BookingLookupRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `booking_lookups/${data.lookupKey}`);
  }
}

// ============================================================================
// ADMIN FIRESTORE OPERATIONS
// ============================================================================

export async function fetchAdminBookingsAndPayments(): Promise<{
  bookings: BookingRecord[];
  payments: PaymentRecord[];
  logs: BookingStatusLog[];
}> {
  try {
    const [bSnap, pSnap, lSnap] = await Promise.all([
      getDocs(query(collection(db, 'bookings'), orderBy('createdAt', 'desc'), limit(200))),
      getDocs(query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(200))),
      getDocs(query(collection(db, 'booking_status_logs'), orderBy('createdAt', 'desc'), limit(120))),
    ]);

    return {
      bookings: bSnap.docs.map((d) => ({ ...(d.data() as BookingRecord), id: d.id })),
      payments: pSnap.docs.map((d) => ({ ...(d.data() as PaymentRecord), id: d.id })),
      logs: lSnap.docs.map((d) => ({ ...(d.data() as BookingStatusLog), id: d.id })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bookings');
  }
}

export async function fetchBookingParticipantsAdmin(bookingId: string): Promise<ParticipantRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'bookings', bookingId, 'participants'), limit(100))
    );
    return snap.docs.map((d) => ({ ...(d.data() as ParticipantRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `bookings/${bookingId}/participants`);
  }
}

export async function fetchPrivateDocumentAdmin(docId: string): Promise<PrivateDocumentRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'private_documents', docId));
    if (!snap.exists()) return null;
    return { ...(snap.data() as PrivateDocumentRecord), id: snap.id };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `private_documents/${docId}`);
  }
}

export async function adminUpdateBookingStatus(params: {
  booking: BookingRecord;
  payment?: PaymentRecord | null;
  newBookingStatus: BookingStatus;
  newPaymentStatus: PaymentStatus;
  adminNotes: string;
  rejectionReason: string;
  actionType: string;
  actorEmail: string;
  logNote: string;
}): Promise<void> {
  const {
    booking,
    payment,
    newBookingStatus,
    newPaymentStatus,
    adminNotes,
    rejectionReason,
    actionType,
    actorEmail,
    logNote,
  } = params;

  try {
    const lookupRef = doc(db, 'booking_lookups', booking.lookupKey);
    const lookupSnap = await getDoc(lookupRef);
    const existingTimeline: TimelineEntry[] = lookupSnap.exists()
      ? ((lookupSnap.data() as BookingLookupRecord).timeline || [])
      : [];

    const nextTimeline: TimelineEntry[] = [
      ...existingTimeline.slice(-13),
      {
        step: newBookingStatus,
        timestamp: new Date().toISOString(),
        note: rejectionReason.trim() || logNote || `Updated to ${newBookingStatus}`,
      },
    ];

    const batch = writeBatch(db);
    batch.update(doc(db, 'bookings', booking.bookingId), {
      paymentStatus: newPaymentStatus,
      bookingStatus: newBookingStatus,
      adminNotes: adminNotes.slice(0, 2000),
      rejectionReason: rejectionReason.slice(0, 500),
      updatedAt: serverTimestamp(),
    });

    if (lookupSnap.exists()) {
      batch.update(lookupRef, {
        paymentStatus: newPaymentStatus,
        bookingStatus: newBookingStatus,
        rejectionReason: rejectionReason.slice(0, 500),
        timeline: nextTimeline,
        updatedAt: serverTimestamp(),
      });
    }

    if (payment?.id) {
      batch.update(doc(db, 'payments', payment.id), {
        status: newPaymentStatus,
        verifiedBy: actorEmail.slice(0, 160),
        rejectionReason: rejectionReason.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    }

    const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    batch.set(
      doc(db, 'booking_status_logs', logId),
      stripUndefined({
        bookingId: booking.bookingId,
        previousStatus: booking.bookingStatus,
        newStatus: newBookingStatus,
        actionType: actionType.slice(0, 60),
        actorEmail: actorEmail.slice(0, 160),
        note: (logNote || rejectionReason || `Status updated to ${newBookingStatus}`).slice(0, 500),
        createdAt: serverTimestamp(),
      })
    );

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bookings/${booking.bookingId}`);
  }
}

export async function adminSaveWebsiteSettings(settings: WebsiteSettings): Promise<void> {
  const payload = stripUndefined({
    businessName: settings.businessName.trim().slice(0, 120),
    ownerName: (settings.ownerName || 'PREM SAGAR KUSHWAHA').trim().slice(0, 120),
    tagline: settings.tagline.trim().slice(0, 180),
    heroTitle: settings.heroTitle.trim().slice(0, 180),
    heroSubtitle: settings.heroSubtitle.trim().slice(0, 320),
    heroImageUrl: settings.heroImageUrl?.slice(0, 700000) || '',
    bannerText: settings.bannerText?.trim().slice(0, 240) || '',
    logoUrl: settings.logoUrl?.slice(0, 700000) || '',
    email: settings.email.trim().slice(0, 160),
    whatsappNumber: settings.whatsappNumber.replace(/\D/g, '').slice(0, 15),
    callNumber: settings.callNumber.replace(/\D/g, '').slice(0, 15),
    address: settings.address.trim().slice(0, 300),
    aboutText: settings.aboutText?.trim().slice(0, 3000) || '',
    upiId: settings.upiId?.trim().slice(0, 120) || '',
    upiDisplayName: settings.upiDisplayName.trim().slice(0, 120),
    customQrImageUrl: settings.customQrImageUrl?.slice(0, 700000) || '',
    paymentInstructions: settings.paymentInstructions?.trim().slice(0, 1500) || '',
    advancePaymentPercent: Math.max(0, Math.min(100, Number(settings.advancePaymentPercent) || 0)),
    allowPartialPayment: Boolean(settings.allowPartialPayment),
    refundPolicy: settings.refundPolicy?.trim().slice(0, 4000) || '',
    privacyPolicy: settings.privacyPolicy?.trim().slice(0, 4000) || '',
    termsPolicy: settings.termsPolicy?.trim().slice(0, 4000) || '',
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'website_settings', 'main'), payload);
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'website_settings/main');
  }
}

export async function adminSaveBanner(banner: HeroBanner): Promise<void> {
  const bannerId =
    banner.id && /^[a-zA-Z0-9_-]+$/.test(banner.id)
      ? banner.id
      : `banner_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const desktopW = Math.max(50, Math.min(12000, Math.round(Number(banner.desktopWidth) || 1600)));
  const desktopH = Math.max(50, Math.min(12000, Math.round(Number(banner.desktopHeight) || 900)));
  const desktopRatio = Number(
    Math.max(0.06, Math.min(20, Number(banner.desktopAspectRatio) || desktopW / desktopH)).toFixed(4)
  );

  const hasMobile = Boolean(banner.mobileImageUrl && banner.mobileImageUrl.trim().length > 0);
  const mobileW = hasMobile ? Math.max(50, Math.min(12000, Math.round(Number(banner.mobileWidth) || 1080))) : undefined;
  const mobileH = hasMobile ? Math.max(50, Math.min(12000, Math.round(Number(banner.mobileHeight) || 1080))) : undefined;
  const mobileRatio =
    hasMobile && mobileW && mobileH
      ? Number(Math.max(0.06, Math.min(20, Number(banner.mobileAspectRatio) || mobileW / mobileH)).toFixed(4))
      : undefined;

  const ref = doc(db, 'banners', bannerId);

  try {
    const existingSnap = await getDoc(ref);
    const createdAtValue = existingSnap.exists()
      ? (existingSnap.data() as HeroBanner).createdAt || serverTimestamp()
      : serverTimestamp();

    const payload = stripUndefined({
      title: (banner.title || '').trim().slice(0, 180) || undefined,
      subtitle: (banner.subtitle || '').trim().slice(0, 320) || undefined,
      buttonText: (banner.buttonText || '').trim().slice(0, 60) || undefined,
      buttonDestination: (banner.buttonDestination || '').trim().slice(0, 120) || undefined,
      desktopImageUrl: banner.desktopImageUrl.slice(0, 700000),
      desktopWidth: desktopW,
      desktopHeight: desktopH,
      desktopAspectRatio: desktopRatio,
      mobileImageUrl: hasMobile ? banner.mobileImageUrl!.slice(0, 700000) : undefined,
      mobileWidth: mobileW,
      mobileHeight: mobileH,
      mobileAspectRatio: mobileRatio,
      displayMode: banner.displayMode || 'fit_full',
      priority: Math.max(0, Math.min(999, Math.round(Number(banner.priority) || 1))),
      active: Boolean(banner.active),
      createdAt: createdAtValue,
      updatedAt: serverTimestamp(),
    });

    await setDoc(ref, payload);
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `banners/${bannerId}`);
  }
}

export async function adminDeleteBanner(bannerId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'banners', bannerId));
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `banners/${bannerId}`);
  }
}

export async function adminReorderBanners(orderedBanners: HeroBanner[]): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (let i = 0; i < orderedBanners.length; i++) {
      const b = orderedBanners[i];
      const ref = doc(db, 'banners', b.id);
      const snap = await getDoc(ref);
      const createdAtVal = snap.exists()
        ? (snap.data() as HeroBanner).createdAt || serverTimestamp()
        : serverTimestamp();
      const desktopW = Math.max(50, Math.min(12000, Math.round(Number(b.desktopWidth) || 1600)));
      const desktopH = Math.max(50, Math.min(12000, Math.round(Number(b.desktopHeight) || 900)));
      const desktopRatio = Number(
        Math.max(0.06, Math.min(20, Number(b.desktopAspectRatio) || desktopW / desktopH)).toFixed(4)
      );
      const hasMobile = Boolean(b.mobileImageUrl && b.mobileImageUrl.trim().length > 0);
      batch.set(
        ref,
        stripUndefined({
          title: b.title || undefined,
          subtitle: b.subtitle || undefined,
          buttonText: b.buttonText || undefined,
          buttonDestination: b.buttonDestination || undefined,
          desktopImageUrl: b.desktopImageUrl.slice(0, 700000),
          desktopWidth: desktopW,
          desktopHeight: desktopH,
          desktopAspectRatio: desktopRatio,
          mobileImageUrl: hasMobile ? b.mobileImageUrl!.slice(0, 700000) : undefined,
          mobileWidth: hasMobile ? b.mobileWidth : undefined,
          mobileHeight: hasMobile ? b.mobileHeight : undefined,
          mobileAspectRatio: hasMobile ? b.mobileAspectRatio : undefined,
          displayMode: b.displayMode || 'fit_full',
          priority: i + 1,
          active: Boolean(b.active),
          createdAt: createdAtVal,
          updatedAt: serverTimestamp(),
        })
      );
    }
    await batch.commit();
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'banners');
  }
}

export async function adminSaveService(service: ServiceItem): Promise<void> {
  const docId = service.id || service.slug;
  const payload = stripUndefined({
    slug: service.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 80),
    name: service.name.trim().slice(0, 120),
    category: service.category,
    formType: service.formType,
    shortDescription: service.shortDescription.trim().slice(0, 280),
    description: service.description.trim().slice(0, 3000),
    images: (service.images || []).filter(Boolean).slice(0, 10),
    pricingUnit: service.pricingUnit,
    basePrice: Math.max(0, Number(service.basePrice) || 0),
    priceConfigured: Number(service.basePrice) > 0 || Boolean(service.priceConfigured),
    active: Boolean(service.active),
    availableDates: (service.availableDates || []).filter(Boolean).slice(0, 60),
    timeSlots: (service.timeSlots || []).filter(Boolean).slice(0, 20),
    maxDailyBookings: Math.max(1, Math.min(500, Number(service.maxDailyBookings) || 20)),
    instructions: (service.instructions || '').trim().slice(0, 2000),
    safetyRequirements: (service.safetyRequirements || '').trim().slice(0, 2000),
    minAge: Math.max(0, Math.min(100, Number(service.minAge) || 0)),
    requiresIdProof: Boolean(service.requiresIdProof),
    idRequirementReason: (service.idRequirementReason || '').trim().slice(0, 600),
    requiresDrivingLicence: Boolean(service.requiresDrivingLicence),
    requiresParticipantPhoto: Boolean(service.requiresParticipantPhoto),
    itinerary: (service.itinerary || '').trim().slice(0, 4000),
    inclusions: (service.inclusions || []).filter(Boolean).slice(0, 20),
    exclusions: (service.exclusions || []).filter(Boolean).slice(0, 20),
    duration: (service.duration || '').trim().slice(0, 100),
    location: (service.location || '').trim().slice(0, 250) || undefined,
    videoUrl: (service.videoUrl || '').trim().slice(0, 2000) || undefined,
    bookingConditions: (service.bookingConditions || '').trim().slice(0, 3000) || undefined,
    sortOrder: Math.max(0, Math.min(999, Number(service.sortOrder) || 1)),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'services', docId), payload);
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `services/${docId}`);
  }
}

export async function adminDeleteService(serviceId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'services', serviceId));
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `services/${serviceId}`);
  }
}

export async function adminInitializeCoreCatalog(): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const svc of DEFAULT_SERVICES_STRUCTURE) {
      const { id, ...rest } = svc;
      batch.set(
        doc(db, 'services', id),
        stripUndefined({
          ...rest,
          updatedAt: serverTimestamp(),
        })
      );
    }
    await batch.commit();
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'services');
  }
}

export async function adminSavePackage(pkg: ServicePackage): Promise<void> {
  const pkgId = pkg.id || `pkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const payload = stripUndefined({
    serviceId: pkg.serviceId,
    name: pkg.name.trim().slice(0, 120),
    description: pkg.description.trim().slice(0, 1500),
    price: Math.max(0, Number(pkg.price) || 0),
    additionalCharges: Math.max(0, Number(pkg.additionalCharges) || 0),
    pricingUnit: pkg.pricingUnit,
    duration: (pkg.duration || '').trim().slice(0, 100),
    inclusions: (pkg.inclusions || []).filter(Boolean).slice(0, 20),
    exclusions: (pkg.exclusions || []).filter(Boolean).slice(0, 20),
    active: Boolean(pkg.active),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'packages', pkgId), payload);
    // Mark parent service priceConfigured if price > 0
    if (Number(pkg.price) > 0) {
      const svcRef = doc(db, 'services', pkg.serviceId);
      const svcSnap = await getDoc(svcRef);
      if (svcSnap.exists()) {
        const current = svcSnap.data() as ServiceItem;
        await updateDoc(svcRef, {
          ...current,
          priceConfigured: true,
          updatedAt: serverTimestamp(),
        });
      }
    }
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `packages/${pkgId}`);
  }
}

export async function adminDeletePackage(pkgId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'packages', pkgId));
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `packages/${pkgId}`);
  }
}

export async function adminSaveOffer(offer: Offer): Promise<void> {
  const offerId = offer.id || `offer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const payload = stripUndefined({
    code: offer.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30),
    title: offer.title.trim().slice(0, 120),
    description: (offer.description || '').trim().slice(0, 500),
    discountType: offer.discountType,
    discountValue: Math.max(0, Number(offer.discountValue) || 0),
    minBookingAmount: Math.max(0, Number(offer.minBookingAmount) || 0),
    applicableCategory: offer.applicableCategory,
    validUntil: (offer.validUntil || '').trim().slice(0, 10),
    active: Boolean(offer.active),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'offers', offerId), payload);
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `offers/${offerId}`);
  }
}

export async function adminDeleteOffer(offerId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'offers', offerId));
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `offers/${offerId}`);
  }
}

export async function adminSaveGalleryPhoto(photo: GalleryPhoto): Promise<void> {
  const photoId = photo.id || `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const payload = stripUndefined({
    title: photo.title.trim().slice(0, 120),
    category: photo.category,
    imageUrl: photo.imageUrl.slice(0, 700000),
    caption: (photo.caption || '').trim().slice(0, 300),
    customerConsentConfirmed: Boolean(photo.customerConsentConfirmed),
    sortOrder: Math.max(0, Math.min(999, Number(photo.sortOrder) || 1)),
    createdAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'gallery', photoId), payload);
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `gallery/${photoId}`);
  }
}

export async function adminDeleteGalleryPhoto(photoId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'gallery', photoId));
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `gallery/${photoId}`);
  }
}

export async function fetchServiceBookingCountOnDate(
  serviceId: string,
  bookingDate: string
): Promise<number> {
  // Admin-only helper for checking capacity
  try {
    const q = query(
      collection(db, 'bookings'),
      where('serviceId', '==', serviceId),
      where('bookingDate', '==', bookingDate),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bookings');
  }
}

// ============================================================================
// ADMIN 24/7 LOOPING HOMEPAGE VIDEO MANAGEMENT
// ============================================================================

export async function fetchAdminHeroVideos(): Promise<HeroVideo[]> {
  try {
    const snap = await getDocs(query(collection(db, 'hero_videos'), limit(50)));
    return snap.docs
      .map((d) => ({ ...(d.data() as HeroVideo), id: d.id }))
      .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'hero_videos');
  }
}

export async function adminSaveHeroVideo(
  video: Omit<HeroVideo, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: unknown }
): Promise<string> {
  const videoId = video.id || `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const docRef = doc(db, 'hero_videos', videoId);
  const existing = video.id ? await getDoc(docRef) : null;

  const payload = stripUndefined({
    title: video.title.trim().slice(0, 120),
    videoUrl: video.videoUrl.trim().slice(0, 2000),
    storagePath: video.storagePath.trim().slice(0, 300),
    mimeType: video.mimeType === 'video/webm' ? 'video/webm' : 'video/mp4',
    sizeBytes: Math.max(1, Math.min(20971520, Math.round(Number(video.sizeBytes) || 1))),
    durationSeconds: Math.max(0, Math.min(3600, Math.round(Number(video.durationSeconds) || 0))),
    displayDurationSeconds: Math.max(
      0,
      Math.min(600, Math.round(Number(video.displayDurationSeconds) || 0))
    ),
    displayOrder: Math.max(0, Math.min(999, Math.round(Number(video.displayOrder) || 0))),
    active: Boolean(video.active),
    isHomepagePrimary: Boolean(video.isHomepagePrimary),
    fallbackImageUrl: video.fallbackImageUrl?.trim().slice(0, 2000) || undefined,
    createdAt: existing?.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(docRef, payload);
    invalidatePublicCache();
    return videoId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `hero_videos/${videoId}`);
  }
}

export async function adminDeleteHeroVideo(videoId: string, storagePath?: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'hero_videos', videoId));
    invalidatePublicCache();
    if (storagePath) {
      await deleteStorageObjectBestEffort(storagePath);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `hero_videos/${videoId}`);
  }
}

export async function adminSetPrimaryHeroVideo(
  primaryVideoId: string,
  allVideos: HeroVideo[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const v of allVideos) {
      const shouldBePrimary = v.id === primaryVideoId;
      if (v.isHomepagePrimary !== shouldBePrimary) {
        batch.update(doc(db, 'hero_videos', v.id), {
          isHomepagePrimary: shouldBePrimary,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `hero_videos/${primaryVideoId}`);
  }
}

export async function adminReorderHeroVideos(orderedVideos: HeroVideo[]): Promise<void> {
  try {
    const batch = writeBatch(db);
    orderedVideos.forEach((v, idx) => {
      batch.update(doc(db, 'hero_videos', v.id), {
        displayOrder: idx + 1,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    invalidatePublicCache();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'hero_videos');
  }
}

export async function fetchAllPrivateDocumentsAdmin(): Promise<PrivateDocumentRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'private_documents'), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => ({ ...(d.data() as PrivateDocumentRecord), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'private_documents');
  }
}

