import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileCheck2,
  FileText,
  Info,
  Loader2,
  MessageCircle,
  Printer,
  QrCode,
  ShieldCheck,
  Sparkles,
  Tag,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  BookingRecord,
  DocumentCategory,
  Offer,
  ParticipantDraft,
  PaymentOption,
  PdfTemplateType,
  ServiceItem,
  ServicePackage,
  WebsiteSettings,
} from '../types/models';
import {
  buildWhatsAppLink,
  calculateBookingPrice,
  calculateRentalDays,
  formatINR,
  prepareDocumentUpload,
  pricingUnitLabel,
} from '../lib/utils';
import { generateBrandPdf, PDF_TEMPLATE_OPTIONS } from '../lib/pdfTemplates';
import { submitCustomerBooking } from '../lib/firestoreService';
import { useToast } from './Toast';

interface BookingModalProps {
  services: ServiceItem[];
  packages: ServicePackage[];
  offers: Offer[];
  settings: WebsiteSettings;
  initialService: ServiceItem;
  initialPackage: ServicePackage | null;
  onClose: () => void;
  onTrackBooking: (bookingId: string, mobile: string) => void;
}

const DRAFT_STORAGE_KEY = 'rsyc_booking_draft_v2';
const SUBMITTED_TOKENS_KEY = 'rsyc_submitted_booking_tokens';

const ID_OPTIONS = [
  'Aadhaar Card',
  'PAN Card',
  'Driving Licence',
  'Voter ID',
  'Passport',
  'Other Valid ID',
];

const SCOOTY_MODELS = [
  'Honda Activa 6G',
  'TVS NTorq 125',
  'Suzuki Access 125',
  'Honda Dio',
  'Any Available Scooter',
];

const STAGES = [
  { id: 1, label: 'Service' },
  { id: 2, label: 'Details' },
  { id: 3, label: 'Review' },
  { id: 4, label: 'Payment' },
  { id: 5, label: 'Confirmed' },
] as const;

function createEmptyParticipant(idx: number): ParticipantDraft {
  return {
    id: `p_${idx}_${Date.now()}`,
    fullName: '',
    age: '',
    gender: '',
    mobile: '',
    idType: 'Aadhaar Card',
    idNumber: '',
    idFront: null,
    idBack: null,
    photo: null,
    drivingLicence: null,
  };
}

function createIdempotencyKey(): string {
  return `rsyc_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

interface PreparedPaymentState {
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

export function BookingModal({
  services,
  packages,
  offers,
  settings,
  initialService,
  initialPackage,
  onClose,
  onTrackBooking,
}: BookingModalProps) {
  const { notify } = useToast();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());
  const submissionInFlightRef = useRef<boolean>(false);

  // Restore non-sensitive saved draft if matching service
  const savedDraft = useMemo(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }, []);

  const [selectedServiceId, setSelectedServiceId] = useState(initialService.id);
  const service = useMemo(
    () => services.find((s) => s.id === selectedServiceId) || initialService,
    [services, selectedServiceId, initialService]
  );

  const servicePackages = useMemo(
    () => packages.filter((p) => p.serviceId === service.id && p.active),
    [packages, service.id]
  );

  const [selectedPackageId, setSelectedPackageId] = useState<string>(initialPackage?.id || '');
  useEffect(() => {
    const exists = servicePackages.some((p) => p.id === selectedPackageId);
    if (!exists) {
      setSelectedPackageId(servicePackages[0]?.id || '');
    }
  }, [servicePackages, selectedPackageId]);

  const selectedPackage = useMemo(
    () => servicePackages.find((p) => p.id === selectedPackageId) || null,
    [servicePackages, selectedPackageId]
  );

  const todayStr = new Date().toISOString().slice(0, 10);
  const [customerName, setCustomerName] = useState<string>(
    typeof savedDraft?.customerName === 'string' ? savedDraft.customerName : ''
  );
  const [mobile, setMobile] = useState<string>(
    typeof savedDraft?.mobile === 'string' ? savedDraft.mobile : ''
  );
  const [whatsapp, setWhatsapp] = useState<string>(
    typeof savedDraft?.whatsapp === 'string' ? savedDraft.whatsapp : ''
  );
  const [email, setEmail] = useState<string>(
    typeof savedDraft?.email === 'string' ? savedDraft.email : ''
  );
  const [adults, setAdults] = useState<number>(1);
  const [children, setChildren] = useState<number>(0);
  const [bookingDate, setBookingDate] = useState<string>(service.availableDates?.[0] || todayStr);
  const [endDate, setEndDate] = useState<string>(service.availableDates?.[0] || todayStr);
  const [preferredTime, setPreferredTime] = useState<string>(service.timeSlots?.[0] || '');
  const [pickupLocation, setPickupLocation] = useState<string>('');
  const [scootyModel, setScootyModel] = useState<string>(SCOOTY_MODELS[0]);
  const [emergencyContact, setEmergencyContact] = useState<string>('');
  const [travelFrom, setTravelFrom] = useState<string>('');
  const [travelTo, setTravelTo] = useState<string>('');
  const [travelClass, setTravelClass] = useState<string>('');
  const [specialRequirements, setSpecialRequirements] = useState<string>('');
  const [additionalNotes, setAdditionalNotes] = useState<string>('');

  // Promo & Payment options
  const [offerInput, setOfferInput] = useState('');
  const [appliedOffer, setAppliedOffer] = useState<Offer | null>(null);
  const [paymentOption, setPaymentOption] = useState<PaymentOption>('full');
  const [privacyConsent, setPrivacyConsent] = useState(false);

  // Participants
  const totalTravellers = Math.max(1, adults + children);
  const [participants, setParticipants] = useState<ParticipantDraft[]>([
    {
      ...createEmptyParticipant(1),
      idType: service.requiresDrivingLicence ? 'Driving Licence' : 'Aadhaar Card',
    },
  ]);

  useEffect(() => {
    setParticipants((prev) => {
      if (prev.length === totalTravellers) return prev;
      if (prev.length < totalTravellers) {
        const next = [...prev];
        for (let i = prev.length; i < totalTravellers; i++) {
          next.push(createEmptyParticipant(i + 1));
        }
        return next;
      }
      return prev.slice(0, totalTravellers);
    });
  }, [totalTravellers]);

  // Save safe non-sensitive contact draft only (NEVER saves documents/ID numbers)
  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          customerName,
          mobile,
          whatsapp,
          email,
        })
      );
    } catch {
      // ignore quota errors
    }
  }, [customerName, mobile, whatsapp, email]);

  // Step 4 & 5 state
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState<PreparedPaymentState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [createdBooking, setCreatedBooking] = useState<BookingRecord | null>(null);
  const [selectedPdfTemplate, setSelectedPdfTemplate] = useState<PdfTemplateType>('booking_request');

  const rentalDays =
    service.formType === 'scooty' || service.formType === 'guide'
      ? calculateRentalDays(bookingDate, endDate)
      : 1;

  const activeUnitPrice = selectedPackage ? selectedPackage.price : service.basePrice;
  const activeAdditionalCharges = selectedPackage ? selectedPackage.additionalCharges : 0;
  const activePricingUnit = selectedPackage ? selectedPackage.pricingUnit : service.pricingUnit;

  const priceBreakdown = useMemo(
    () =>
      calculateBookingPrice({
        unitPrice: activeUnitPrice,
        additionalCharges: activeAdditionalCharges,
        pricingUnit: activePricingUnit,
        adults,
        children,
        rentalDays,
        offer: appliedOffer,
        advancePercent: settings.advancePaymentPercent,
        allowPartialPayment: settings.allowPartialPayment,
        paymentOption: activeUnitPrice === 0 ? 'inquiry' : paymentOption,
      }),
    [
      activeUnitPrice,
      activeAdditionalCharges,
      activePricingUnit,
      adults,
      children,
      rentalDays,
      appliedOffer,
      settings.advancePaymentPercent,
      settings.allowPartialPayment,
      paymentOption,
    ]
  );

  const showParticipantsCard =
    totalTravellers > 1 ||
    service.requiresIdProof ||
    service.requiresDrivingLicence ||
    service.requiresParticipantPhoto ||
    service.formType === 'chardham' ||
    service.formType === 'ticket';

  const handleApplyOffer = () => {
    const code = offerInput.trim().toUpperCase();
    if (!code) {
      setAppliedOffer(null);
      return;
    }
    const found = offers.find(
      (o) =>
        o.active &&
        o.code.toUpperCase() === code &&
        (o.applicableCategory === 'all' || o.applicableCategory === service.category)
    );
    if (!found) {
      notify('Promo code is invalid or not applicable to this service.', 'error');
      return;
    }
    if (found.validUntil && found.validUntil < todayStr) {
      notify('This promotional offer has expired.', 'error');
      return;
    }
    if (priceBreakdown.subtotal + priceBreakdown.additionalCharges < found.minBookingAmount) {
      notify(
        `Minimum booking amount of ${formatINR(found.minBookingAmount)} required for ${found.code}.`,
        'error'
      );
      return;
    }
    setAppliedOffer(found);
    notify(`Offer ${found.code} applied!`, 'success');
  };

  const updateParticipant = (index: number, patch: Partial<ParticipantDraft>) => {
    setParticipants((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const handleParticipantFile = async (
    index: number,
    field: 'idFront' | 'idBack' | 'photo' | 'drivingLicence',
    category: DocumentCategory,
    file?: File
  ) => {
    if (!file) return;
    const key = `${index}_${field}`;
    setUploadingKey(key);
    try {
      const preparedDoc = await prepareDocumentUpload(file, category);
      updateParticipant(index, { [field]: preparedDoc });
      notify(`Attached ${file.name} securely.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'File upload failed.', 'error');
    } finally {
      setUploadingKey(null);
    }
  };

  const validateStage1 = (): string | null => {
    if (!bookingDate) return 'Please choose a booking date.';
    if ((service.formType === 'scooty' || service.formType === 'guide') && endDate < bookingDate) {
      return 'End date cannot be earlier than start date.';
    }
    if (adults < 1) return 'Please select at least 1 traveller or scooter.';
    return null;
  };

  const validateStage2 = (): string | null => {
    if (customerName.trim().length < 2) return 'Please enter Customer Full Name.';
    const cleanMobile = mobile.replace(/\D/g, '');
    if (!/^[0-9]{10,15}$/.test(cleanMobile)) return 'Please enter a valid 10-digit Mobile Number.';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return 'Please enter a valid email address or leave it blank.';
    }
    if (service.formType === 'chardham' && emergencyContact.trim().length < 6) {
      return 'Please provide an emergency contact name and phone number for Chardham Yatra.';
    }
    if (service.formType === 'ticket') {
      if (travelFrom.trim().length < 2 || travelTo.trim().length < 2) {
        return 'Please enter both origin (From) and destination (To) locations.';
      }
    }

    if (showParticipantsCard) {
      for (let i = 0; i < participants.length; i++) {
        const p = participants[i];
        const nameToCheck = i === 0 ? p.fullName.trim() || customerName.trim() : p.fullName.trim();
        if (nameToCheck.length < 2) {
          return `Please enter full name for Participant ${i + 1}.`;
        }
        const ageNum = Number(p.age);
        if (!ageNum || ageNum < 1 || ageNum > 120) {
          return `Please enter a valid age for Participant ${i + 1}.`;
        }
        if (service.minAge > 1 && ageNum < service.minAge) {
          return `Participant ${i + 1} must be at least ${service.minAge} years old for ${service.name}.`;
        }
        if (service.requiresDrivingLicence && i === 0 && !p.drivingLicence) {
          return 'Please upload a valid Driving Licence for the primary rider.';
        }
        if (service.requiresIdProof && !p.idFront) {
          return `Please upload a valid ID Proof (front) for Participant ${i + 1}.`;
        }
        if (service.requiresParticipantPhoto && !p.photo) {
          return `Please upload a clear photo for Participant ${i + 1}.`;
        }
      }
    }

    if (!privacyConsent) {
      return 'Please accept the booking terms and secure document privacy consent to continue.';
    }
    return null;
  };

  const goFromStage1To2 = () => {
    const err = validateStage1();
    if (err) {
      notify(err, 'error');
      return;
    }
    setStep(2);
  };

  const goFromStage2To3 = () => {
    const err = validateStage2();
    if (err) {
      notify(err, 'error');
      return;
    }
    setStep(3);
  };

  const handleProceedToPayment = async () => {
    const err = validateStage2();
    if (err) {
      notify(err, 'error');
      setStep(2);
      return;
    }

    setPreparing(true);
    try {
      const res = await fetch('/api/bookings/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          mobile: mobile.replace(/\D/g, ''),
          bookingDate,
          pricingUnit: activePricingUnit,
          unitPrice: activeUnitPrice,
          additionalCharges: activeAdditionalCharges,
          adults,
          children,
          rentalDays,
          offer: appliedOffer
            ? {
                discountType: appliedOffer.discountType,
                discountValue: appliedOffer.discountValue,
                minBookingAmount: appliedOffer.minBookingAmount,
              }
            : null,
          paymentOption: activeUnitPrice === 0 ? 'inquiry' : paymentOption,
          advancePaymentPercent: settings.advancePaymentPercent,
          allowPartialPayment: settings.allowPartialPayment,
          upiId: settings.upiId || '',
          upiDisplayName: settings.upiDisplayName || settings.businessName,
          existingBookingId: prepared?.bookingId || undefined,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not calculate booking quote.');
      }
      setPrepared(data);
      setStep(4);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Unable to prepare payment summary.', 'error');
    } finally {
      setPreparing(false);
    }
  };

  const handleIHavePaidClick = async () => {
    if (!prepared) return;
    if (submissionInFlightRef.current || alreadySubmitted) {
      notify('Your payment confirmation request has already been submitted.', 'info');
      return;
    }

    // Check sessionStorage duplicate guard for this Booking ID
    try {
      const submittedRaw = sessionStorage.getItem(SUBMITTED_TOKENS_KEY);
      const submittedList: string[] = submittedRaw ? JSON.parse(submittedRaw) : [];
      if (submittedList.includes(prepared.bookingId)) {
        notify('This booking has already been submitted. Please track its status below.', 'info');
        setAlreadySubmitted(true);
        return;
      }
    } catch {
      // ignore storage access issues
    }

    submissionInFlightRef.current = true;
    setSubmitting(true);

    try {
      const syncedParticipants = participants.map((p, i) => ({
        ...p,
        fullName: i === 0 && !p.fullName.trim() ? customerName.trim() : p.fullName.trim(),
        mobile:
          i === 0 && !p.mobile.trim()
            ? mobile.replace(/\D/g, '')
            : p.mobile.replace(/\D/g, ''),
      }));

      const hasPayableUpi =
        prepared.payableNowAmount > 0 && Boolean(settings.upiId || settings.customQrImageUrl);

      const saved = await submitCustomerBooking({
        bookingId: prepared.bookingId,
        lookupKey: prepared.lookupKey,
        service,
        selectedPackage,
        customerName: customerName.trim(),
        mobile: mobile.replace(/\D/g, ''),
        whatsapp: whatsapp.replace(/\D/g, '') || mobile.replace(/\D/g, ''),
        email: email.trim(),
        adults,
        children,
        bookingDate,
        endDate: service.formType === 'scooty' || service.formType === 'guide' ? endDate : '',
        rentalDays,
        preferredTime,
        pickupLocation,
        scootyModel: service.formType === 'scooty' ? scootyModel : '',
        emergencyContact: service.formType === 'chardham' ? emergencyContact : '',
        travelFrom: service.formType === 'ticket' ? travelFrom : '',
        travelTo: service.formType === 'ticket' ? travelTo : '',
        travelClass: service.formType === 'ticket' ? travelClass : '',
        specialRequirements,
        additionalNotes,
        offerCode: appliedOffer?.code || '',
        subtotal: prepared.subtotal,
        additionalCharges: prepared.additionalCharges,
        discountAmount: prepared.discountAmount,
        totalAmount: prepared.totalAmount,
        payableNowAmount: prepared.payableNowAmount,
        paymentOption: activeUnitPrice === 0 ? 'inquiry' : paymentOption,
        upiIdUsed: settings.upiId || '',
        confirmationMethod: hasPayableUpi ? 'i_have_paid_button' : 'inquiry_request',
        participants: syncedParticipants,
        privacyConsent: true,
      });

      // Record Booking ID in sessionStorage to strictly block duplicate requests
      try {
        const submittedRaw = sessionStorage.getItem(SUBMITTED_TOKENS_KEY);
        const submittedList: string[] = submittedRaw ? JSON.parse(submittedRaw) : [];
        if (!submittedList.includes(saved.bookingId)) {
          sessionStorage.setItem(
            SUBMITTED_TOKENS_KEY,
            JSON.stringify([...submittedList.slice(-20), saved.bookingId])
          );
        }
      } catch {
        // ignore
      }

      setAlreadySubmitted(true);
      setCreatedBooking(saved);
      setStep(5);
      notify('Thank you! Your payment confirmation request has been submitted.', 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : 'Could not submit payment confirmation. Please try again.',
        'error'
      );
    } finally {
      submissionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCopyBookingId = (id: string) => {
    void navigator.clipboard?.writeText(id);
    notify(`Booking ID ${id} copied!`, 'success');
  };

  const handleDownloadPdf = (template: PdfTemplateType, mode: 'download' | 'print' = 'download') => {
    if (!createdBooking) return;
    generateBrandPdf({
      template,
      booking: createdBooking,
      settings,
      service,
      mode,
    });
  };

  const ownerName = settings.ownerName?.trim() || 'PREM SAGAR KUSHWAHA';
  const hasPayableAmount = (prepared?.payableNowAmount ?? priceBreakdown.payableNowAmount) > 0;
  const hasQrAvailable = Boolean(prepared?.qrDataUrl || settings.customQrImageUrl);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#071B33]/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 24, scale: 0.98 }}
        transition={{ duration: 0.22 }}
        className="bg-white rounded-t-3xl sm:rounded-3xl max-w-4xl w-full max-h-[94vh] overflow-hidden border border-slate-200 shadow-2xl flex flex-col"
      >
        {/* Royal Navy App Header + 5-Stage Progress Indicator */}
        <div className="bg-gradient-to-r from-[#0B2545] to-[#134074] text-white px-5 sm:px-7 py-4 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                {settings.businessName}
              </p>
              <h2
                id="booking-modal-title"
                className="font-display text-lg sm:text-xl font-bold text-white truncate"
              >
                {step === 5 ? 'Payment Confirmation Submitted' : `Book ${service.name}`}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close booking dialog"
              className="w-10 h-10 inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 5-Stage Visual Progress Bar */}
          <div className="mt-4">
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
              {STAGES.map((st) => {
                const isDone = step > st.id;
                const isActive = step === st.id;
                return (
                  <div key={st.id} className="flex flex-col gap-1">
                    <div
                      className={`h-1.5 rounded-full transition-all duration-300 ${
                        isDone
                          ? 'bg-emerald-400'
                          : isActive
                          ? 'bg-[#F5B700]'
                          : 'bg-white/20'
                      }`}
                    />
                    <span
                      className={`text-[10px] sm:text-xs font-semibold truncate ${
                        isActive
                          ? 'text-[#F5B700]'
                          : isDone
                          ? 'text-emerald-300'
                          : 'text-slate-300/75'
                      }`}
                    >
                      {st.id}. {st.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7 bg-[#F8FAFD]">
          <AnimatePresence mode="wait">
            {/* ==============================================================
                STAGE 1: SERVICE, PACKAGE, DATE & TRAVELLERS
               ============================================================== */}
            {step === 1 && (
              <motion.div
                key="stage-1"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.18 }}
                className="space-y-6"
              >
                {service.formType === 'ticket' && (
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-sm text-amber-950">
                    <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Ticket Booking Request Notice</p>
                      <p className="text-xs text-amber-900/90 mt-0.5 leading-relaxed">
                        Final ticket confirmation, PNR/e-ticket issuance, and carrier fare are subject to actual seat availability and official booking confirmation from our Rishikesh desk.
                      </p>
                    </div>
                  </div>
                )}

                {/* Service selector */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2545] mb-1.5">
                        1. Select Service *
                      </label>
                      <select
                        value={selectedServiceId}
                        onChange={(e) => setSelectedServiceId(e.target.value)}
                        className="w-full min-h-[46px] px-3.5 py-2.5 text-sm font-medium border border-slate-300 rounded-xl bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/20 focus:border-[#0B2545]"
                      >
                        {services
                          .filter((s) => s.active)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2545] mb-1.5">
                        2. Select Date *
                      </label>
                      {service.availableDates?.length > 0 ? (
                        <select
                          value={bookingDate}
                          onChange={(e) => setBookingDate(e.target.value)}
                          className="w-full min-h-[46px] px-3.5 py-2.5 text-sm font-medium border border-slate-300 rounded-xl bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/20"
                        >
                          {service.availableDates.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="date"
                          min={todayStr}
                          value={bookingDate}
                          onChange={(e) => {
                            setBookingDate(e.target.value);
                            if (endDate < e.target.value) setEndDate(e.target.value);
                          }}
                          className="w-full min-h-[46px] px-3.5 py-2.5 text-sm font-medium border border-slate-300 rounded-xl bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B2545]/20"
                        />
                      )}
                    </div>
                  </div>

                  {/* End Date & Time Slot */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {(service.formType === 'scooty' || service.formType === 'guide') && (
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2545] mb-1.5">
                          {service.formType === 'scooty' ? 'Rental End Date *' : 'Tour End Date'}
                        </label>
                        <input
                          type="date"
                          min={bookingDate || todayStr}
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="w-full min-h-[46px] px-3.5 py-2.5 text-sm font-medium border border-slate-300 rounded-xl bg-white text-slate-900"
                        />
                        <p className="text-xs font-semibold text-[#0B2545] mt-1">
                          Duration: {rentalDays} {rentalDays === 1 ? 'day' : 'days'}
                        </p>
                      </div>
                    )}

                    {service.formType !== 'ticket' && (
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2545] mb-1.5">
                          Preferred Time Slot
                        </label>
                        {service.timeSlots?.length > 0 ? (
                          <select
                            value={preferredTime}
                            onChange={(e) => setPreferredTime(e.target.value)}
                            className="w-full min-h-[46px] px-3.5 py-2.5 text-sm font-medium border border-slate-300 rounded-xl bg-white text-slate-900"
                          >
                            {service.timeSlots.map((slot) => (
                              <option key={slot} value={slot}>
                                {slot}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={preferredTime}
                            onChange={(e) => setPreferredTime(e.target.value)}
                            placeholder="e.g. 09:00 AM Morning Batch"
                            className="w-full min-h-[46px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white text-slate-900"
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Package Cards */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3 shadow-xs">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2545]">
                    3. Choose Package
                  </label>
                  {servicePackages.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {servicePackages.map((pkg) => {
                        const active = selectedPackageId === pkg.id;
                        return (
                          <button
                            key={pkg.id}
                            type="button"
                            onClick={() => setSelectedPackageId(pkg.id)}
                            className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                              active
                                ? 'border-[#0B2545] bg-[#EFF6FF] shadow-xs'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-display font-bold text-sm text-[#0B2545]">
                                {pkg.name}
                              </span>
                              <span className="text-sm font-extrabold text-[#0B2545] tabular-nums shrink-0">
                                {pkg.price > 0 ? formatINR(pkg.price) : 'On Request'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                              {pkg.description}
                            </p>
                            <p className="text-[11px] font-semibold text-[#D99B16] mt-2">
                              {pkg.price > 0
                                ? `${pricingUnitLabel(pkg.pricingUnit)}${pkg.duration ? ` • ${pkg.duration}` : ''}`
                                : 'Rate confirmed by Rishikesh desk'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-[#EFF6FF] border border-blue-100 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-[#0B2545]">Standard {service.name}</p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {service.basePrice > 0
                            ? `${formatINR(service.basePrice)} ${pricingUnitLabel(service.pricingUnit)}`
                            : 'Pricing will be shared & confirmed by our Rishikesh travel desk.'}
                        </p>
                      </div>
                      <CheckCircle2 className="w-5 h-5 text-[#0B2545] shrink-0" />
                    </div>
                  )}
                </div>

                {/* Guest / Quantity Stepper */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2545] mb-3">
                    4. Number of {service.formType === 'scooty' ? 'Scooters' : 'People'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                      <div>
                        <p className="text-sm font-bold text-[#0B2545]">
                          {service.formType === 'scooty' ? 'Scooters' : 'Adults'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {service.formType === 'scooty' ? '125cc / Activa fleet' : 'Age 12+ years'}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setAdults((a) => Math.max(1, a - 1))}
                          className="w-10 h-10 rounded-xl bg-white border border-slate-300 text-[#0B2545] font-bold text-lg hover:bg-slate-100 cursor-pointer"
                        >
                          −
                        </button>
                        <span className="w-8 text-center font-bold text-base text-[#0B2545] tabular-nums">
                          {adults}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAdults((a) => Math.min(50, a + 1))}
                          className="w-10 h-10 rounded-xl bg-[#0B2545] text-white font-bold text-lg hover:bg-[#134074] cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    {service.formType !== 'scooty' && (
                      <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                        <div>
                          <p className="text-sm font-bold text-[#0B2545]">Children</p>
                          <p className="text-xs text-slate-500">
                            {service.minAge > 0 ? `Min age ${service.minAge} yrs` : 'Accompanied minors'}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setChildren((c) => Math.max(0, c - 1))}
                            className="w-10 h-10 rounded-xl bg-white border border-slate-300 text-[#0B2545] font-bold text-lg hover:bg-slate-100 cursor-pointer"
                          >
                            −
                          </button>
                          <span className="w-8 text-center font-bold text-base text-[#0B2545] tabular-nums">
                            {children}
                          </span>
                          <button
                            type="button"
                            onClick={() => setChildren((c) => Math.min(50, c + 1))}
                            className="w-10 h-10 rounded-xl bg-[#0B2545] text-white font-bold text-lg hover:bg-[#134074] cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}

            {/* ==============================================================
                STAGE 2: CUSTOMER & SERVICE-SPECIFIC DETAILS + REQUIRED DOCS
               ============================================================== */}
            {step === 2 && (
              <motion.div
                key="stage-2"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.18 }}
                className="space-y-5"
              >
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
                  <h3 className="font-display text-sm sm:text-base font-bold text-[#0B2545]">
                    Primary Contact Details (No Account Required)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g. Aarav Sharma"
                        maxLength={120}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Mobile Number *
                      </label>
                      <input
                        type="tel"
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value.replace(/[^0-9+\s-]/g, ''))}
                        placeholder="10-digit mobile number"
                        maxLength={15}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl tabular-nums focus:outline-none focus:border-[#0B2545]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        WhatsApp Number (optional)
                      </label>
                      <input
                        type="tel"
                        value={whatsapp}
                        onChange={(e) => setWhatsapp(e.target.value.replace(/[^0-9+\s-]/g, ''))}
                        placeholder="Same as mobile if empty"
                        maxLength={15}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl tabular-nums focus:outline-none focus:border-[#0B2545]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Email Address (optional)
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        maxLength={160}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                      />
                    </div>
                  </div>
                </div>

                {/* Service-Specific Fields Only */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
                  <h3 className="font-display text-sm sm:text-base font-bold text-[#0B2545]">
                    {service.name} Details
                  </h3>

                  {service.formType === 'ticket' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          From City / Station *
                        </label>
                        <input
                          type="text"
                          value={travelFrom}
                          onChange={(e) => setTravelFrom(e.target.value)}
                          placeholder="e.g. Rishikesh / Dehradun"
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          To Destination *
                        </label>
                        <input
                          type="text"
                          value={travelTo}
                          onChange={(e) => setTravelTo(e.target.value)}
                          placeholder="e.g. New Delhi"
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Class / Seat Preference
                        </label>
                        <input
                          type="text"
                          value={travelClass}
                          onChange={(e) => setTravelClass(e.target.value)}
                          placeholder="e.g. 3AC / Economy / Sleeper"
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                        />
                      </div>
                    </div>
                  )}

                  {service.formType === 'scooty' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Preferred Scooty Model
                      </label>
                      <select
                        value={scootyModel}
                        onChange={(e) => setScootyModel(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white"
                      >
                        {SCOOTY_MODELS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {service.formType === 'chardham' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Emergency Contact Name & Phone *
                      </label>
                      <input
                        type="text"
                        value={emergencyContact}
                        onChange={(e) => setEmergencyContact(e.target.value)}
                        placeholder="e.g. Rajesh Verma — 98XXXXXXXX"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Pickup / Reporting Location (Optional)
                      </label>
                      <input
                        type="text"
                        value={pickupLocation}
                        onChange={(e) => setPickupLocation(e.target.value)}
                        placeholder="e.g. Laxman Jhula / Tapovan / Hotel Name"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Special Requirements / Notes (Optional)
                      </label>
                      <input
                        type="text"
                        value={specialRequirements}
                        onChange={(e) => setSpecialRequirements(e.target.value)}
                        placeholder="Dietary needs, child seat, hotel drop, etc."
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                      />
                    </div>
                  </div>
                </div>

                {/* Conditional Participant Details & Required Document Uploads */}
                {showParticipantsCard && (
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
                    <div className="flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#D99B16]" />
                      <h3 className="font-display text-sm sm:text-base font-bold text-[#0B2545]">
                        Participant Details ({participants.length})
                      </h3>
                    </div>

                    {(service.requiresIdProof ||
                      service.requiresDrivingLicence ||
                      service.requiresParticipantPhoto) && (
                      <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-blue-200 flex items-start gap-2.5 text-xs text-[#0B2545]">
                        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Why documents are required for {service.name}</p>
                          <p className="mt-0.5 text-slate-700">{service.idRequirementReason}</p>
                          <p className="mt-1 text-slate-500">
                            Stored privately & accessible strictly to authorized Riddhi Siddhi Yatra Club admins.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="space-y-4">
                      {participants.map((p, idx) => (
                        <div
                          key={p.id}
                          className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                        >
                          <p className="text-xs font-bold text-[#0B2545]">
                            Participant #{idx + 1} {idx === 0 ? '(Primary)' : ''}
                          </p>

                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Full Name *
                              </label>
                              <input
                                type="text"
                                value={idx === 0 && !p.fullName ? customerName : p.fullName}
                                onChange={(e) => updateParticipant(idx, { fullName: e.target.value })}
                                placeholder="Full name as on ID"
                                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Age *
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={120}
                                value={p.age}
                                onChange={(e) => updateParticipant(idx, { age: e.target.value })}
                                placeholder="Age"
                                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Gender
                              </label>
                              <select
                                value={p.gender}
                                onChange={(e) => updateParticipant(idx, { gender: e.target.value })}
                                className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                              >
                                <option value="">Select</option>
                                <option value="Male">Male</option>
                                <option value="Female">Female</option>
                                <option value="Other">Other</option>
                              </select>
                            </div>
                          </div>

                          {(service.requiresIdProof ||
                            service.requiresDrivingLicence ||
                            service.requiresParticipantPhoto) && (
                            <>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                    ID Type
                                  </label>
                                  <select
                                    value={p.idType}
                                    onChange={(e) => updateParticipant(idx, { idType: e.target.value })}
                                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                                  >
                                    {ID_OPTIONS.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                    ID Number (Optional)
                                  </label>
                                  <input
                                    type="text"
                                    value={p.idNumber}
                                    onChange={(e) => updateParticipant(idx, { idNumber: e.target.value })}
                                    placeholder="Last 4 digits or full ID number"
                                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {service.requiresDrivingLicence && idx === 0 && (
                                  <label className="flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl border border-dashed border-[#0B2545]/40 bg-white hover:bg-[#EFF6FF] cursor-pointer text-xs font-medium">
                                    <span className="flex items-center gap-2 truncate text-[#0B2545]">
                                      {p.drivingLicence ? (
                                        <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                      ) : (
                                        <Upload className="w-4 h-4 text-[#D99B16] shrink-0" />
                                      )}
                                      <span className="truncate">
                                        {p.drivingLicence
                                          ? p.drivingLicence.fileName
                                          : 'Upload Driving Licence *'}
                                      </span>
                                    </span>
                                    {uploadingKey === `${idx}_drivingLicence` && (
                                      <Loader2 className="w-4 h-4 animate-spin text-[#0B2545] shrink-0" />
                                    )}
                                    <input
                                      type="file"
                                      accept="image/jpeg,image/png,image/webp,application/pdf"
                                      className="hidden"
                                      onChange={(e) =>
                                        void handleParticipantFile(
                                          idx,
                                          'drivingLicence',
                                          'driving_licence',
                                          e.target.files?.[0]
                                        )
                                      }
                                    />
                                  </label>
                                )}

                                {service.requiresIdProof && (
                                  <>
                                    <label className="flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl border border-dashed border-[#0B2545]/40 bg-white hover:bg-[#EFF6FF] cursor-pointer text-xs font-medium">
                                      <span className="flex items-center gap-2 truncate text-[#0B2545]">
                                        {p.idFront ? (
                                          <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                        ) : (
                                          <Upload className="w-4 h-4 text-[#D99B16] shrink-0" />
                                        )}
                                        <span className="truncate">
                                          {p.idFront ? p.idFront.fileName : 'Upload ID Front *'}
                                        </span>
                                      </span>
                                      {uploadingKey === `${idx}_idFront` && (
                                        <Loader2 className="w-4 h-4 animate-spin text-[#0B2545] shrink-0" />
                                      )}
                                      <input
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp,application/pdf"
                                        className="hidden"
                                        onChange={(e) =>
                                          void handleParticipantFile(
                                            idx,
                                            'idFront',
                                            'id_front',
                                            e.target.files?.[0]
                                          )
                                        }
                                      />
                                    </label>
                                    <label className="flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl border border-dashed border-slate-300 bg-white hover:bg-[#EFF6FF] cursor-pointer text-xs font-medium">
                                      <span className="flex items-center gap-2 truncate text-slate-700">
                                        {p.idBack ? (
                                          <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                        ) : (
                                          <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                                        )}
                                        <span className="truncate">
                                          {p.idBack ? p.idBack.fileName : 'ID Back (Optional)'}
                                        </span>
                                      </span>
                                      {uploadingKey === `${idx}_idBack` && (
                                        <Loader2 className="w-4 h-4 animate-spin text-[#0B2545] shrink-0" />
                                      )}
                                      <input
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp,application/pdf"
                                        className="hidden"
                                        onChange={(e) =>
                                          void handleParticipantFile(
                                            idx,
                                            'idBack',
                                            'id_back',
                                            e.target.files?.[0]
                                          )
                                        }
                                      />
                                    </label>
                                  </>
                                )}

                                {service.requiresParticipantPhoto && (
                                  <label className="flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl border border-dashed border-[#0B2545]/40 bg-white hover:bg-[#EFF6FF] cursor-pointer text-xs font-medium">
                                    <span className="flex items-center gap-2 truncate text-[#0B2545]">
                                      {p.photo ? (
                                        <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                      ) : (
                                        <Upload className="w-4 h-4 text-[#D99B16] shrink-0" />
                                      )}
                                      <span className="truncate">
                                        {p.photo ? p.photo.fileName : 'Participant Photo *'}
                                      </span>
                                    </span>
                                    {uploadingKey === `${idx}_photo` && (
                                      <Loader2 className="w-4 h-4 animate-spin text-[#0B2545] shrink-0" />
                                    )}
                                    <input
                                      type="file"
                                      accept="image/jpeg,image/png,image/webp"
                                      className="hidden"
                                      onChange={(e) =>
                                        void handleParticipantFile(
                                          idx,
                                          'photo',
                                          'participant_photo',
                                          e.target.files?.[0]
                                        )
                                      }
                                    />
                                  </label>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Additional notes + Privacy Consent */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Additional Message for our Rishikesh Desk (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={additionalNotes}
                      onChange={(e) => setAdditionalNotes(e.target.value)}
                      placeholder="Any questions or special arrangements..."
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                    />
                  </div>
                  <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={privacyConsent}
                      onChange={(e) => setPrivacyConsent(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-[#0B2545] shrink-0"
                    />
                    <span className="text-xs text-slate-700 leading-relaxed">
                      I confirm the above details are accurate and consent to Riddhi Siddhi Yatra Club processing my booking and required ID documents securely. I understand payment confirmation is manually verified by admin before booking approval.
                    </span>
                  </label>
                </div>
              </motion.div>
            )}

            {/* ==============================================================
                STAGE 3: REVIEW BOOKING SUMMARY & PROMO CODE
               ============================================================== */}
            {step === 3 && (
              <motion.div
                key="stage-3"
                initial={{ opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -12 }}
                transition={{ duration: 0.18 }}
                className="space-y-5"
              >
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="font-display font-bold text-base text-[#0B2545]">
                        Review Your Booking Summary
                      </h3>
                      <p className="text-xs text-slate-500">
                        Check all details before generating your UPI payment QR.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="text-xs font-bold text-[#0B2545] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div className="p-3.5 rounded-xl bg-[#F4F8FC] border border-blue-100">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Experience
                      </p>
                      <p className="font-bold text-[#0B2545] mt-0.5">{service.name}</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {selectedPackage ? selectedPackage.name : 'Standard Package'}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#F4F8FC] border border-blue-100">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Date & Guests
                      </p>
                      <p className="font-bold text-[#0B2545] mt-0.5 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#D99B16]" />
                        {service.formType === 'scooty' || service.formType === 'guide'
                          ? `${bookingDate} to ${endDate} (${rentalDays}d)`
                          : bookingDate}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#D99B16]" />
                        {service.formType === 'scooty'
                          ? `${adults} Scooter(s)`
                          : `${adults} Adult(s)${children > 0 ? `, ${children} Child(ren)` : ''}`}
                        {preferredTime ? ` • ${preferredTime}` : ''}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 sm:col-span-2 flex flex-wrap justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Customer
                        </p>
                        <p className="font-bold text-[#0B2545]">{customerName}</p>
                      </div>
                      <div className="text-left sm:text-right">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Mobile
                        </p>
                        <p className="font-bold text-[#0B2545] tabular-nums">{mobile}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Promo Code & Payment Split */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  {activeUnitPrice > 0 && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Tag className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={offerInput}
                          onChange={(e) => setOfferInput(e.target.value.toUpperCase())}
                          placeholder="Have an offer / promo code?"
                          className="w-full min-h-[44px] pl-10 pr-3 py-2 text-sm uppercase border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyOffer}
                        className="min-h-[44px] px-5 rounded-xl bg-[#0B2545] text-white text-sm font-bold hover:bg-[#134074] cursor-pointer"
                      >
                        Apply Offer
                      </button>
                    </div>
                  )}

                  {activeUnitPrice > 0 && settings.allowPartialPayment && settings.advancePaymentPercent > 0 && (
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                        Payment Option
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setPaymentOption('full')}
                          className={`p-3.5 rounded-xl border-2 text-left cursor-pointer transition ${
                            paymentOption === 'full'
                              ? 'border-[#0B2545] bg-[#EFF6FF]'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <p className="text-sm font-bold text-[#0B2545]">Pay Full Amount</p>
                          <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                            {formatINR(priceBreakdown.totalAmount)} now
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentOption('advance')}
                          className={`p-3.5 rounded-xl border-2 text-left cursor-pointer transition ${
                            paymentOption === 'advance'
                              ? 'border-[#0B2545] bg-[#EFF6FF]'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <p className="text-sm font-bold text-[#0B2545]">
                            Pay {settings.advancePaymentPercent}% Advance
                          </p>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Balance payable at Rishikesh check-in
                          </p>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Price Breakdown Box */}
                  <div className="rounded-2xl bg-[#0B2545] text-white p-5 space-y-2.5">
                    <div className="flex justify-between text-sm text-slate-200">
                      <span>Base Subtotal</span>
                      <span className="font-semibold tabular-nums">
                        {activeUnitPrice > 0 ? formatINR(priceBreakdown.subtotal) : 'Desk Quote'}
                      </span>
                    </div>
                    {priceBreakdown.additionalCharges > 0 && (
                      <div className="flex justify-between text-sm text-slate-200">
                        <span>Additional Charges</span>
                        <span className="font-semibold tabular-nums">
                          {formatINR(priceBreakdown.additionalCharges)}
                        </span>
                      </div>
                    )}
                    {priceBreakdown.discountAmount > 0 && (
                      <div className="flex justify-between text-sm text-emerald-300">
                        <span>Offer Discount ({appliedOffer?.code})</span>
                        <span className="font-semibold tabular-nums">
                          − {formatINR(priceBreakdown.discountAmount)}
                        </span>
                      </div>
                    )}
                    <div className="border-t border-white/15 pt-3 flex justify-between items-baseline">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-[#F5B700]">
                          Total Payable Now
                        </p>
                        {paymentOption === 'advance' && priceBreakdown.totalAmount > priceBreakdown.payableNowAmount && (
                          <p className="text-[11px] text-slate-300 tabular-nums">
                            Total Trip Value: {formatINR(priceBreakdown.totalAmount)}
                          </p>
                        )}
                      </div>
                      <span className="text-2xl font-extrabold text-white tabular-nums">
                        {priceBreakdown.payableNowAmount > 0
                          ? formatINR(priceBreakdown.payableNowAmount)
                          : 'Quote Request'}
                      </span>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* ==============================================================
                STAGE 4: DYNAMIC UPI QR & LARGE "I HAVE PAID" BUTTON (NO UTR!)
               ============================================================== */}
            {step === 4 && prepared && (
              <motion.div
                key="stage-4"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.22 }}
                className="space-y-5"
              >
                {/* Payment Summary Header Strip */}
                <div className="rounded-2xl bg-gradient-to-r from-[#0B2545] to-[#134074] text-white p-5 shadow-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                      Booking ID: {prepared.bookingId}
                    </p>
                    <h3 className="font-display text-lg font-bold mt-0.5">{service.name}</h3>
                    <p className="text-xs text-slate-200 mt-0.5">
                      Customer: <strong className="text-white">{customerName}</strong> • Date:{' '}
                      {bookingDate}
                    </p>
                  </div>
                  <div className="sm:text-right bg-white/10 rounded-xl px-4 py-2.5 border border-white/15">
                    <p className="text-[11px] uppercase tracking-wider text-[#F5B700] font-bold">
                      Total Payable Amount
                    </p>
                    <p className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                      {prepared.payableNowAmount > 0
                        ? formatINR(prepared.payableNowAmount)
                        : 'Pending Quote'}
                    </p>
                  </div>
                </div>

                {/* Dynamic QR Code & Payment Instructions */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
                  <div className="md:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col items-center justify-center text-center shadow-xs">
                    {hasPayableAmount && hasQrAvailable ? (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.3 }}
                        className="flex flex-col items-center"
                      >
                        <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0B2545] mb-3">
                          <QrCode className="w-4 h-4 text-[#D99B16]" />
                          <span>Scan With Any UPI App</span>
                        </div>
                        <div className="p-3 rounded-2xl bg-white border-2 border-[#0B2545] shadow-sm">
                          <img
                            src={prepared.qrDataUrl || settings.customQrImageUrl}
                            alt={`UPI Payment QR Code for ${prepared.bookingId}`}
                            className="w-52 h-52 object-contain"
                          />
                        </div>
                        {settings.upiId && (
                          <p className="mt-3 text-xs font-semibold text-slate-700 break-all">
                            UPI ID: <span className="text-[#0B2545] font-bold">{settings.upiId}</span>
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500 mt-1">
                          Google Pay • PhonePe • Paytm • BHIM UPI
                        </p>
                        {prepared.upiUri && (
                          <a
                            href={prepared.upiUri}
                            className="mt-3 inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#EFF6FF] text-[#0B2545] border border-blue-200 text-xs font-bold hover:bg-blue-100 transition"
                          >
                            Open UPI App on Mobile
                          </a>
                        )}
                      </motion.div>
                    ) : (
                      <div className="py-6 space-y-2.5 text-center">
                        <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#0B2545] flex items-center justify-center mx-auto">
                          <Info className="w-6 h-6 text-[#D99B16]" />
                        </div>
                        <h4 className="font-display font-bold text-sm text-[#0B2545]">
                          {prepared.payableNowAmount === 0
                            ? 'Custom Quote Request'
                            : 'Direct Desk Payment Coordination'}
                        </h4>
                        <p className="text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
                          {prepared.payableNowAmount === 0
                            ? 'This service is confirmed with live rates from our Rishikesh desk. Click the button below to submit your booking request.'
                            : 'UPI QR is currently being updated by Admin. Submit your booking request now and our desk will share official UPI payment details on WhatsApp.'}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-5 shadow-xs">
                    <div className="space-y-4">
                      <h4 className="font-display font-bold text-base text-[#0B2545]">
                        Simple 2-Step Payment Instructions
                      </h4>
                      <ol className="space-y-2.5 text-sm text-slate-700">
                        <li className="flex items-start gap-2.5">
                          <span className="w-6 h-6 rounded-full bg-[#0B2545] text-[#F5B700] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                            1
                          </span>
                          <span>
                            Scan the UPI QR code above using Google Pay, PhonePe, Paytm, or BHIM and pay{' '}
                            <strong className="text-[#0B2545] tabular-nums">
                              {prepared.payableNowAmount > 0
                                ? formatINR(prepared.payableNowAmount)
                                : 'the confirmed desk amount'}
                            </strong>
                            .
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <span className="w-6 h-6 rounded-full bg-[#0B2545] text-[#F5B700] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                            2
                          </span>
                          <span>
                            Once payment is completed in your UPI app, tap the{' '}
                            <strong className="text-[#0B2545]">"I HAVE PAID"</strong> button below. No UTR or transaction ID typing needed!
                          </span>
                        </li>
                      </ol>

                      {settings.paymentInstructions && (
                        <div className="p-3.5 rounded-xl bg-[#F4F8FC] border border-blue-100 text-xs text-slate-700 leading-relaxed">
                          {settings.paymentInstructions}
                        </div>
                      )}

                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                        <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          <strong>Manual Admin Verification:</strong> Clicking "I HAVE PAID" submits a payment verification request. Our team ({ownerName}) verifies your UPI credit manually before marking status as <strong>Payment Verified</strong>.
                        </span>
                      </div>
                    </div>

                    {/* LARGE ATTRACTIVE "I HAVE PAID" CTA BUTTON */}
                    <div className="space-y-2.5 pt-2">
                      <button
                        type="button"
                        disabled={submitting || alreadySubmitted}
                        onClick={() => void handleIHavePaidClick()}
                        className="w-full min-h-[56px] px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#D99B16] via-[#F5B700] to-[#D99B16] text-[#0B2545] font-display font-extrabold text-base sm:text-lg tracking-wide shadow-lg shadow-[#D99B16]/25 hover:brightness-105 active:scale-[0.98] disabled:opacity-60 transition-all flex items-center justify-center gap-2.5 cursor-pointer"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Submitting Payment Request...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-5 h-5" />
                            <span>
                              {hasPayableAmount && hasQrAvailable
                                ? 'I HAVE PAID'
                                : 'SUBMIT BOOKING REQUEST'}
                            </span>
                          </>
                        )}
                      </button>
                      <p className="text-center text-[11px] text-slate-500">
                        Protected against duplicate submissions • Booking ID: {prepared.bookingId}
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* ==============================================================
                STAGE 5: ANIMATED CONFIRMATION & 5 BRAND PDF TEMPLATES
               ============================================================== */}
            {step === 5 && createdBooking && (
              <motion.div
                key="stage-5"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.28 }}
                className="space-y-6"
              >
                {/* Success Animation Header */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-xs">
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                    className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto mb-3 ring-8 ring-emerald-50"
                  >
                    <Check className="w-8 h-8 stroke-[3]" />
                  </motion.div>

                  <h3 className="font-display text-xl sm:text-2xl font-extrabold text-[#0B2545]">
                    Thank you! Your payment confirmation request has been submitted.
                  </h3>
                  <p className="text-sm text-slate-600 mt-2 max-w-xl mx-auto leading-relaxed">
                    Your booking is currently marked as{' '}
                    <strong className="text-amber-700">Payment Verification Pending</strong>. Admin ({ownerName}) will manually verify your UPI payment in our bank account and update your status to <strong>Payment Verified</strong> &amp; <strong>Booking Confirmed</strong>.
                  </p>

                  {/* Booking ID Copy Pill */}
                  <div className="mt-5 inline-flex flex-wrap items-center justify-center gap-3 px-4 py-2.5 rounded-2xl bg-[#EFF6FF] border border-blue-200">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Booking ID
                    </span>
                    <span className="font-mono font-extrabold text-base text-[#0B2545]">
                      {createdBooking.bookingId}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyBookingId(createdBooking.bookingId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B2545] text-white text-xs font-semibold hover:bg-[#134074] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>
                </div>

                {/* 5 Colourful Brand PDF Templates Picker */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="font-display font-bold text-base text-[#0B2545] flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#D99B16]" />
                        <span>Download or Print Branded PDF Documents</span>
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Choose from 5 official Riddhi Siddhi Yatra Club templates with Royal Navy &amp; Gold styling.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {PDF_TEMPLATE_OPTIONS.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setSelectedPdfTemplate(tpl.id)}
                        className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          selectedPdfTemplate === tpl.id
                            ? 'border-[#0B2545] bg-[#EFF6FF] ring-2 ring-[#0B2545]/15'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <p className="text-xs font-bold text-[#0B2545] leading-tight">
                          {tpl.shortLabel}
                        </p>
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(selectedPdfTemplate, 'download')}
                      className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B2545] text-white text-sm font-bold hover:bg-[#134074] transition cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#F5B700]" />
                      <span>
                        Download{' '}
                        {PDF_TEMPLATE_OPTIONS.find((t) => t.id === selectedPdfTemplate)?.shortLabel} PDF
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(selectedPdfTemplate, 'print')}
                      className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-[#0B2545] text-sm font-bold hover:bg-slate-50 transition cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Print</span>
                    </button>
                  </div>
                </div>

                {/* Next Action Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onTrackBooking(createdBooking.bookingId, createdBooking.mobile)}
                    className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] text-sm font-bold hover:bg-[#ffca2c] cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Track My Booking Status</span>
                  </button>

                  <a
                    href={buildWhatsAppLink(
                      settings.whatsappNumber,
                      `Hello Riddhi Siddhi Yatra Club, I just submitted booking ${createdBooking.bookingId} for ${createdBooking.serviceName} (${createdBooking.bookingDate}). Please check my payment confirmation.`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#25D366] text-white text-sm font-bold hover:bg-[#1ebe5d]"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Message Desk on WhatsApp</span>
                  </a>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Sticky Bottom Navigation Bar inside Modal (Stages 1-4) */}
        {step < 5 && (
          <div className="bg-white border-t border-slate-200 px-5 sm:px-7 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <div>
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
              ) : (
                <div>
                  <p className="text-[11px] text-slate-500 uppercase font-bold tracking-wider">
                    Estimated Total
                  </p>
                  <p className="text-base sm:text-lg font-extrabold text-[#0B2545] tabular-nums">
                    {priceBreakdown.totalAmount > 0
                      ? formatINR(priceBreakdown.totalAmount)
                      : 'Desk Quote'}
                  </p>
                </div>
              )}
            </div>

            {step === 1 && (
              <button
                type="button"
                onClick={goFromStage1To2}
                className="inline-flex items-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#0B2545] text-white text-sm font-bold hover:bg-[#134074] active:scale-[0.98] transition cursor-pointer"
              >
                <span>Continue to Details</span>
                <ArrowRight className="w-4 h-4 text-[#F5B700]" />
              </button>
            )}

            {step === 2 && (
              <button
                type="button"
                onClick={goFromStage2To3}
                className="inline-flex items-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#0B2545] text-white text-sm font-bold hover:bg-[#134074] active:scale-[0.98] transition cursor-pointer"
              >
                <span>Review Booking</span>
                <ArrowRight className="w-4 h-4 text-[#F5B700]" />
              </button>
            )}

            {step === 3 && (
              <button
                type="button"
                disabled={preparing}
                onClick={() => void handleProceedToPayment()}
                className="inline-flex items-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-[#F5B700] text-[#0B2545] text-sm font-extrabold hover:bg-[#ffca2c] active:scale-[0.98] disabled:opacity-60 transition cursor-pointer shadow-sm"
              >
                {preparing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparing UPI QR...</span>
                  </>
                ) : (
                  <>
                    <span>Proceed to Payment</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            )}

            {step === 4 && (
              <span className="text-xs font-medium text-slate-500 hidden sm:inline">
                Complete UPI scan and tap "I HAVE PAID" above
              </span>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}
