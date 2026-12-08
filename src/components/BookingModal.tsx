import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  Info,
  Loader2,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Tag,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BookingRecord,
  DocumentCategory,
  Offer,
  ParticipantDraft,
  PaymentOption,
  ServiceItem,
  ServicePackage,
  UploadedDocDraft,
  WebsiteSettings,
} from '../types/models';
import {
  buildWhatsAppLink,
  calculateBookingPrice,
  calculateRentalDays,
  downloadBookingReceiptPdf,
  formatINR,
  prepareDocumentUpload,
  pricingUnitLabel,
} from '../lib/utils';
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

function createEmptyParticipant(idx: number): ParticipantDraft {
  return {
    id: `p_${idx}_${Date.now()}`,
    fullName: '',
    age: '',
    gender: '',
    mobile: '',
    idType: 'Driving Licence',
    idNumber: '',
    idFront: null,
    idBack: null,
    photo: null,
    drivingLicence: null,
  };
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
  const [step, setStep] = useState<1 | 2 | 3>(1);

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

  // Customer fields
  const todayStr = new Date().toISOString().slice(0, 10);
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [bookingDate, setBookingDate] = useState(
    service.availableDates?.[0] || todayStr
  );
  const [endDate, setEndDate] = useState(todayStr);
  const [preferredTime, setPreferredTime] = useState(service.timeSlots?.[0] || '');
  const [pickupLocation, setPickupLocation] = useState('');
  const [scootyModel, setScootyModel] = useState(SCOOTY_MODELS[0]);
  const [emergencyContact, setEmergencyContact] = useState('');
  const [travelFrom, setTravelFrom] = useState('');
  const [travelTo, setTravelTo] = useState('');
  const [travelClass, setTravelClass] = useState('');
  const [specialRequirements, setSpecialRequirements] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');

  // Promo offer
  const [offerInput, setOfferInput] = useState('');
  const [appliedOffer, setAppliedOffer] = useState<Offer | null>(null);

  // Payment choice
  const [paymentOption, setPaymentOption] = useState<PaymentOption>('full');
  const [privacyConsent, setPrivacyConsent] = useState(false);

  // Dynamic group participants
  const totalTravellers = Math.max(1, adults + children);
  const [participants, setParticipants] = useState<ParticipantDraft[]>([
    { ...createEmptyParticipant(1), idType: service.requiresDrivingLicence ? 'Driving Licence' : 'Passport' },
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

  // Step 2 Payment state
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState<PreparedPaymentState | null>(null);
  const [utrNumber, setUtrNumber] = useState('');
  const [paymentScreenshot, setPaymentScreenshot] = useState<UploadedDocDraft | null>(null);
  const [confirmBeforeSubmit, setConfirmBeforeSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  // Step 3 Success state
  const [createdBooking, setCreatedBooking] = useState<BookingRecord | null>(null);

  const rentalDays =
    service.formType === 'scooty'
      ? calculateRentalDays(bookingDate, endDate)
      : service.formType === 'guide'
        ? Math.max(1, calculateRentalDays(bookingDate, endDate))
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
      notify(`Minimum booking amount of ${formatINR(found.minBookingAmount)} required for ${found.code}.`, 'error');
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

  const handlePaymentScreenshotUpload = async (file?: File) => {
    if (!file) return;
    setUploadingKey('payment_screenshot');
    try {
      const preparedDoc = await prepareDocumentUpload(file, 'payment_screenshot');
      setPaymentScreenshot(preparedDoc);
      notify('Payment screenshot attached.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Screenshot upload failed.', 'error');
    } finally {
      setUploadingKey(null);
    }
  };

  const validateStep1 = (): string | null => {
    if (customerName.trim().length < 2) return 'Please enter Customer Full Name.';
    const cleanMobile = mobile.replace(/\D/g, '');
    if (!/^[0-9]{10,15}$/.test(cleanMobile)) return 'Please enter a valid 10-digit Mobile Number.';
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return 'Please enter a valid email address or leave it blank.';
    }
    if (!bookingDate) return 'Please choose a booking date.';
    if (service.formType === 'scooty' && endDate < bookingDate) {
      return 'Rental end date cannot be earlier than start date.';
    }
    if (service.formType === 'chardham' && emergencyContact.trim().length < 6) {
      return 'Please provide an emergency contact name and phone number for Chardham Yatra.';
    }
    if (service.formType === 'ticket') {
      if (travelFrom.trim().length < 2 || travelTo.trim().length < 2) {
        return 'Please enter both origin (From) and destination (To) locations.';
      }
    }

    // Validate participants
    for (let i = 0; i < participants.length; i++) {
      const p = participants[i];
      const nameToCheck = i === 0 ? (p.fullName.trim() || customerName.trim()) : p.fullName.trim();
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

    if (!privacyConsent) {
      return 'Please confirm your consent for booking terms and secure document handling.';
    }
    return null;
  };

  const handleProceedToPayment = async () => {
    const err = validateStep1();
    if (err) {
      notify(err, 'error');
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
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not calculate booking quote.');
      }
      setPrepared(data);
      setStep(2);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Unable to prepare payment summary.', 'error');
    } finally {
      setPreparing(false);
    }
  };

  const handleFinalSubmit = async () => {
    if (!prepared) return;
    if (!confirmBeforeSubmit) {
      notify('Please check the final confirmation box before submitting your booking.', 'error');
      return;
    }
    if (prepared.payableNowAmount > 0 && settings.upiId && !utrNumber.trim() && !paymentScreenshot) {
      notify('Please enter your UPI UTR / Reference Number or attach your payment screenshot.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const syncedParticipants = participants.map((p, i) => ({
        ...p,
        fullName: i === 0 && !p.fullName.trim() ? customerName.trim() : p.fullName.trim(),
        mobile: i === 0 && !p.mobile.trim() ? mobile.replace(/\D/g, '') : p.mobile.replace(/\D/g, ''),
      }));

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
        utrNumber: utrNumber.trim(),
        paymentScreenshot,
        participants: syncedParticipants,
        privacyConsent: true,
      });

      setCreatedBooking(saved);
      setStep(3);
      notify(`Booking ${saved.bookingId} submitted successfully!`, 'success');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to submit booking. Please try again.',
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const showParticipantsCard =
    totalTravellers > 1 ||
    service.requiresIdProof ||
    service.requiresDrivingLicence ||
    service.requiresParticipantPhoto ||
    service.formType === 'chardham' ||
    service.formType === 'ticket';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
    >
      <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] overflow-y-auto border border-slate-200 shadow-2xl flex flex-col">
        {/* Sticky Top Header */}
        <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm px-5 sm:px-8 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="booking-modal-title" className="font-display text-xl sm:text-2xl font-semibold text-slate-900">
              {step === 3 ? 'Booking Submitted' : `Book ${service.name}`}
            </h2>
            <div className="flex items-center gap-3 mt-1 text-xs text-slate-500">
              <span className={step === 1 ? 'font-semibold text-[#0B4F6C]' : ''}>1. Details & Documents</span>
              <span aria-hidden="true">/</span>
              <span className={step === 2 ? 'font-semibold text-[#0B4F6C]' : ''}>2. Summary & UPI Payment</span>
              <span aria-hidden="true">/</span>
              <span className={step === 3 ? 'font-semibold text-emerald-700' : ''}>3. Booking ID & Receipt</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* STEP 1: FORM */}
        {step === 1 && (
          <div className="p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 space-y-6">
              {service.formType === 'ticket' && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-sm text-amber-950">
                  <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Ticket Booking Request Notice</p>
                    <p className="text-xs text-amber-900/90 mt-0.5 leading-relaxed">
                      This submission is a ticket booking request. Final ticket confirmation, PNR/e-ticket issuance, and carrier fare are subject to live availability and official confirmation from our travel desk.
                    </p>
                  </div>
                </div>
              )}

              {/* Service & Package Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Selected Service *</label>
                  <select
                    value={selectedServiceId}
                    onChange={(e) => setSelectedServiceId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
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
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Selected Package</label>
                  {servicePackages.length > 0 ? (
                    <select
                      value={selectedPackageId}
                      onChange={(e) => setSelectedPackageId(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
                    >
                      {servicePackages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.price > 0 ? `${formatINR(p.price)} (${pricingUnitLabel(p.pricingUnit)})` : 'Rate on Request'}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-600">
                      {service.basePrice > 0
                        ? `Standard (${formatINR(service.basePrice)} ${pricingUnitLabel(service.pricingUnit)})`
                        : 'Standard Request (Confirmed by Desk)'}
                    </div>
                  )}
                </div>
              </div>

              {/* Primary Contact Details */}
              <div className="space-y-4 pt-2 border-t border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">Primary Customer Details (No Login Needed)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Full Name *</label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Aarav Sharma"
                      maxLength={120}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Mobile Number *</label>
                    <input
                      type="tel"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value.replace(/[^0-9+\s-]/g, ''))}
                      placeholder="10-digit mobile number"
                      maxLength={15}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono-tabular focus:outline-none focus:border-[#0B4F6C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      WhatsApp Number (optional if same)
                    </label>
                    <input
                      type="tel"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value.replace(/[^0-9+\s-]/g, ''))}
                      placeholder="Same as mobile if left empty"
                      maxLength={15}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono-tabular focus:outline-none focus:border-[#0B4F6C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">Email Address (optional)</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      maxLength={160}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                    />
                  </div>
                </div>
              </div>

              {/* Service-Specific Schedule & Trip Fields */}
              <div className="space-y-4 pt-2 border-t border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">Schedule & Trip Specifications</h3>

                {service.formType === 'ticket' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">From *</label>
                      <input
                        type="text"
                        value={travelFrom}
                        onChange={(e) => setTravelFrom(e.target.value)}
                        placeholder="e.g. Rishikesh / Dehradun"
                        maxLength={120}
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">To *</label>
                      <input
                        type="text"
                        value={travelTo}
                        onChange={(e) => setTravelTo(e.target.value)}
                        placeholder="e.g. New Delhi"
                        maxLength={120}
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Class / Seat Preference</label>
                      <input
                        type="text"
                        value={travelClass}
                        onChange={(e) => setTravelClass(e.target.value)}
                        placeholder="e.g. 3AC / Economy / Lower Sleeper"
                        maxLength={80}
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      {service.formType === 'scooty'
                        ? 'Rental Start Date *'
                        : service.formType === 'ticket'
                          ? 'Journey Date *'
                          : service.formType === 'chardham'
                            ? 'Preferred Yatra Date *'
                            : 'Booking Date *'}
                    </label>
                    {service.availableDates?.length > 0 ? (
                      <select
                        value={bookingDate}
                        onChange={(e) => setBookingDate(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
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
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                      />
                    )}
                  </div>

                  {(service.formType === 'scooty' || service.formType === 'guide') && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        {service.formType === 'scooty' ? 'Rental End Date *' : 'End Date'}
                      </label>
                      <input
                        type="date"
                        min={bookingDate || todayStr}
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                      />
                      <span className="block text-[11px] text-[#0B4F6C] mt-1 font-medium">
                        Auto duration: {rentalDays} {rentalDays === 1 ? 'day' : 'days'}
                      </span>
                    </div>
                  )}

                  {service.formType === 'scooty' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Scooty Selection *</label>
                      <select
                        value={scootyModel}
                        onChange={(e) => setScootyModel(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
                      >
                        {SCOOTY_MODELS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {service.formType !== 'ticket' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Preferred Time Slot</label>
                      {service.timeSlots?.length > 0 ? (
                        <select
                          value={preferredTime}
                          onChange={(e) => setPreferredTime(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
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
                          placeholder="e.g. 09:00 AM"
                          maxLength={60}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                        />
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      {service.formType === 'scooty' ? 'Number of Scooters *' : 'Adults *'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={adults}
                      onChange={(e) => setAdults(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono-tabular focus:outline-none focus:border-[#0B4F6C]"
                    />
                  </div>
                  {service.formType !== 'scooty' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">Children</label>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={children}
                        onChange={(e) => setChildren(Math.max(0, Math.min(50, Number(e.target.value) || 0)))}
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg font-mono-tabular focus:outline-none focus:border-[#0B4F6C]"
                      />
                    </div>
                  )}
                  <div className={service.formType === 'scooty' ? 'sm:col-span-2' : ''}>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Pickup Location (Ashram / Hotel / Laxman Jhula)
                    </label>
                    <input
                      type="text"
                      value={pickupLocation}
                      onChange={(e) => setPickupLocation(e.target.value)}
                      placeholder="e.g. Near Laxman Jhula / Tapovan"
                      maxLength={200}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                    />
                  </div>
                </div>

                {service.formType === 'chardham' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Emergency Contact Name & Phone *
                    </label>
                    <input
                      type="text"
                      value={emergencyContact}
                      onChange={(e) => setEmergencyContact(e.target.value)}
                      placeholder="e.g. Rajesh Verma — 98XXXXXXXX"
                      maxLength={120}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                    />
                  </div>
                )}
              </div>

              {/* Dynamic Participants & Required Document Uploads */}
              {showParticipantsCard && (
                <div className="space-y-4 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-[#0B4F6C]" />
                      <h3 className="text-sm font-semibold text-slate-900">
                        Participant Details ({participants.length})
                      </h3>
                    </div>
                  </div>

                  {/* Transparent Document Privacy Explanation */}
                  {(service.requiresIdProof || service.requiresDrivingLicence || service.requiresParticipantPhoto) && (
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3 text-xs text-slate-700 leading-relaxed">
                      <ShieldCheck className="w-4 h-4 text-[#146C43] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-slate-900">Why we request documents for {service.name}</p>
                        <p className="mt-0.5">{service.idRequirementReason}</p>
                        <p className="mt-1 text-slate-500">
                          Accepted IDs: Aadhaar Card, PAN Card, Driving Licence, Voter ID, Passport, or other valid government ID. Documents are stored privately and visible solely to authorized admins.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="space-y-5">
                    {participants.map((p, idx) => (
                      <div key={p.id} className="p-4 rounded-xl border border-slate-200 bg-white space-y-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#0B4F6C]">
                            Traveller #{idx + 1} {idx === 0 ? '(Primary)' : ''}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-xs text-slate-600 mb-1">Full Name *</label>
                            <input
                              type="text"
                              value={idx === 0 && !p.fullName ? customerName : p.fullName}
                              onChange={(e) => updateParticipant(idx, { fullName: e.target.value })}
                              placeholder="Full name as on ID"
                              maxLength={120}
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-600 mb-1">Age *</label>
                            <input
                              type="number"
                              min={1}
                              max={120}
                              value={p.age}
                              onChange={(e) => updateParticipant(idx, { age: e.target.value })}
                              placeholder="Age"
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular focus:outline-none focus:border-[#0B4F6C]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-600 mb-1">Gender</label>
                            <select
                              value={p.gender}
                              onChange={(e) => updateParticipant(idx, { gender: e.target.value })}
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
                            >
                              <option value="">Select</option>
                              <option value="Male">Male</option>
                              <option value="Female">Female</option>
                              <option value="Other">Other</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs text-slate-600 mb-1">Mobile (optional)</label>
                            <input
                              type="tel"
                              value={p.mobile}
                              onChange={(e) => updateParticipant(idx, { mobile: e.target.value.replace(/\D/g, '') })}
                              placeholder="Mobile number"
                              maxLength={15}
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular focus:outline-none focus:border-[#0B4F6C]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-600 mb-1">ID Document Type</label>
                            <select
                              value={p.idType}
                              onChange={(e) => updateParticipant(idx, { idType: e.target.value })}
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
                            >
                              {ID_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-slate-600 mb-1">ID Number (last 4 or full)</label>
                            <input
                              type="text"
                              value={p.idNumber}
                              onChange={(e) => updateParticipant(idx, { idNumber: e.target.value })}
                              placeholder="Optional unless required"
                              maxLength={60}
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular focus:outline-none focus:border-[#0B4F6C]"
                            />
                          </div>
                        </div>

                        {/* File Uploaders (only when needed or optional ID) */}
                        {(service.requiresIdProof || service.requiresDrivingLicence || service.requiresParticipantPhoto) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            {service.requiresDrivingLicence && idx === 0 && (
                              <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 hover:border-[#0B4F6C] cursor-pointer text-xs">
                                <span className="flex items-center gap-2 text-slate-700 truncate">
                                  {p.drivingLicence ? (
                                    <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0" />
                                  ) : (
                                    <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                                  )}
                                  <span className="truncate">
                                    {p.drivingLicence ? p.drivingLicence.fileName : 'Upload Driving Licence *'}
                                  </span>
                                </span>
                                {uploadingKey === `${idx}_drivingLicence` && (
                                  <Loader2 className="w-4 h-4 animate-spin text-[#0B4F6C] shrink-0" />
                                )}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp,application/pdf"
                                  className="hidden"
                                  onChange={(e) =>
                                    void handleParticipantFile(idx, 'drivingLicence', 'driving_licence', e.target.files?.[0])
                                  }
                                />
                              </label>
                            )}

                            {service.requiresIdProof && (
                              <>
                                <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 hover:border-[#0B4F6C] cursor-pointer text-xs">
                                  <span className="flex items-center gap-2 text-slate-700 truncate">
                                    {p.idFront ? (
                                      <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0" />
                                    ) : (
                                      <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                                    )}
                                    <span className="truncate">
                                      {p.idFront ? p.idFront.fileName : 'Upload ID Front *'}
                                    </span>
                                  </span>
                                  {uploadingKey === `${idx}_idFront` && (
                                    <Loader2 className="w-4 h-4 animate-spin text-[#0B4F6C] shrink-0" />
                                  )}
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp,application/pdf"
                                    className="hidden"
                                    onChange={(e) =>
                                      void handleParticipantFile(idx, 'idFront', 'id_front', e.target.files?.[0])
                                    }
                                  />
                                </label>

                                <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 hover:border-[#0B4F6C] cursor-pointer text-xs">
                                  <span className="flex items-center gap-2 text-slate-700 truncate">
                                    {p.idBack ? (
                                      <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0" />
                                    ) : (
                                      <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                                    )}
                                    <span className="truncate">
                                      {p.idBack ? p.idBack.fileName : 'Upload ID Back (if applicable)'}
                                    </span>
                                  </span>
                                  {uploadingKey === `${idx}_idBack` && (
                                    <Loader2 className="w-4 h-4 animate-spin text-[#0B4F6C] shrink-0" />
                                  )}
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp,application/pdf"
                                    className="hidden"
                                    onChange={(e) =>
                                      void handleParticipantFile(idx, 'idBack', 'id_back', e.target.files?.[0])
                                    }
                                  />
                                </label>
                              </>
                            )}

                            {service.requiresParticipantPhoto && (
                              <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 hover:border-[#0B4F6C] cursor-pointer text-xs">
                                <span className="flex items-center gap-2 text-slate-700 truncate">
                                  {p.photo ? (
                                    <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0" />
                                  ) : (
                                    <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                                  )}
                                  <span className="truncate">
                                    {p.photo ? p.photo.fileName : 'Upload Participant Photo *'}
                                  </span>
                                </span>
                                {uploadingKey === `${idx}_photo` && (
                                  <Loader2 className="w-4 h-4 animate-spin text-[#0B4F6C] shrink-0" />
                                )}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  className="hidden"
                                  onChange={(e) =>
                                    void handleParticipantFile(idx, 'photo', 'participant_photo', e.target.files?.[0])
                                  }
                                />
                              </label>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Special Requirements & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Special Requirements</label>
                  <textarea
                    rows={2}
                    value={specialRequirements}
                    onChange={(e) => setSpecialRequirements(e.target.value)}
                    placeholder="Medical notes, meal preferences, seat request..."
                    maxLength={1000}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Additional Notes</label>
                  <textarea
                    rows={2}
                    value={additionalNotes}
                    onChange={(e) => setAdditionalNotes(e.target.value)}
                    placeholder="Arrival train/flight time or questions"
                    maxLength={1000}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                  />
                </div>
              </div>

              {/* Privacy & Terms Consent */}
              <label className="flex items-start gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={privacyConsent}
                  onChange={(e) => setPrivacyConsent(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 accent-[#0B4F6C]"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  I consent to Riddhi Siddhi Yatra Club collecting my booking details and required identity proofs strictly for permits, safety verification, and booking processing. I understand payment confirmation is verified manually by the desk before final booking confirmation.
                </span>
              </label>
            </div>

            {/* Right Sticky Price Summary Column */}
            <aside className="lg:col-span-4 space-y-5">
              <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 space-y-4 lg:sticky lg:top-24">
                <h3 className="font-display text-lg font-semibold text-slate-900">Price Breakdown</h3>

                {/* Promo Code Input */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700">Have an Offer Code?</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={offerInput}
                      onChange={(e) => setOfferInput(e.target.value.toUpperCase())}
                      placeholder="Enter promo code"
                      maxLength={30}
                      className="flex-1 px-3 py-2 text-xs font-mono-tabular uppercase border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#0B4F6C]"
                    />
                    <button
                      type="button"
                      onClick={handleApplyOffer}
                      className="px-3.5 py-2 text-xs font-medium text-[#0B4F6C] border border-[#0B4F6C] rounded-lg hover:bg-[#0B4F6C] hover:text-white transition-colors cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                  {appliedOffer && (
                    <div className="flex items-center justify-between text-xs text-emerald-700 font-medium">
                      <span className="inline-flex items-center gap-1">
                        <Tag className="w-3.5 h-3.5" />
                        {appliedOffer.code} applied
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedOffer(null);
                          setOfferInput('');
                        }}
                        className="underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                {/* Price Math */}
                <div className="space-y-2.5 text-sm border-t border-slate-200 pt-4">
                  <div className="flex justify-between text-slate-600">
                    <span>
                      Subtotal ({totalTravellers} {service.formType === 'scooty' ? 'scooty' : totalTravellers === 1 ? 'guest' : 'guests'}
                      {rentalDays > 1 ? ` × ${rentalDays} days` : ''})
                    </span>
                    <span className="font-mono-tabular font-medium text-slate-900">
                      {activeUnitPrice > 0 ? formatINR(priceBreakdown.subtotal) : 'Desk Quote'}
                    </span>
                  </div>
                  {priceBreakdown.additionalCharges > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Additional Charges</span>
                      <span className="font-mono-tabular font-medium text-slate-900">
                        + {formatINR(priceBreakdown.additionalCharges)}
                      </span>
                    </div>
                  )}
                  {priceBreakdown.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Offer Discount</span>
                      <span className="font-mono-tabular font-medium">
                        - {formatINR(priceBreakdown.discountAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-semibold text-slate-950 border-t border-slate-200 pt-3">
                    <span>Final Total</span>
                    <span className="font-mono-tabular">
                      {priceBreakdown.totalAmount > 0 ? formatINR(priceBreakdown.totalAmount) : 'On Confirmation'}
                    </span>
                  </div>
                </div>

                {/* Advance vs Full Payment Toggle */}
                {priceBreakdown.totalAmount > 0 && settings.allowPartialPayment && settings.advancePaymentPercent > 0 && settings.advancePaymentPercent < 100 && (
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <span className="block text-xs font-medium text-slate-700">Payment Mode</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentOption('full')}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          paymentOption === 'full'
                            ? 'bg-[#0B4F6C] text-white border-[#0B4F6C]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        Full ({formatINR(priceBreakdown.totalAmount)})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentOption('advance')}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          paymentOption === 'advance'
                            ? 'bg-[#0B4F6C] text-white border-[#0B4F6C]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {settings.advancePaymentPercent}% Advance
                      </button>
                    </div>
                  </div>
                )}

                {priceBreakdown.payableNowAmount > 0 && (
                  <div className="p-3 rounded-lg bg-[#0B4F6C]/10 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#0B4F6C]">Payable Now via UPI</span>
                    <span className="font-mono-tabular text-lg font-bold text-[#0B4F6C]">
                      {formatINR(priceBreakdown.payableNowAmount)}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={preparing}
                  onClick={() => void handleProceedToPayment()}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {preparing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Validating Quote...
                    </>
                  ) : (
                    <>
                      Continue to Summary & Payment
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* STEP 2: SUMMARY & DYNAMIC UPI QR PAYMENT */}
        {step === 2 && prepared && (
          <div className="p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-6 space-y-5">
              <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-lg font-semibold text-slate-900">Booking Summary</h3>
                  <span className="font-mono-tabular text-xs font-semibold text-[#0B4F6C]">
                    {prepared.bookingId}
                  </span>
                </div>
                <dl className="divide-y divide-slate-200 text-sm">
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Service</dt>
                    <dd className="font-medium text-slate-900 text-right">{service.name}</dd>
                  </div>
                  {selectedPackage && (
                    <div className="py-2 flex justify-between gap-4">
                      <dt className="text-slate-500">Package</dt>
                      <dd className="font-medium text-slate-900 text-right">{selectedPackage.name}</dd>
                    </div>
                  )}
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Customer</dt>
                    <dd className="font-medium text-slate-900 text-right">
                      {customerName} · {mobile}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Date</dt>
                    <dd className="font-mono-tabular font-medium text-slate-900 text-right">
                      {bookingDate}
                      {service.formType === 'scooty' && endDate ? ` to ${endDate} (${rentalDays}d)` : ''}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Guests / Units</dt>
                    <dd className="font-mono-tabular font-medium text-slate-900 text-right">
                      {adults} Adult{adults > 1 ? 's' : ''}
                      {children > 0 ? `, ${children} Child${children > 1 ? 'ren' : ''}` : ''}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Total Amount</dt>
                    <dd className="font-mono-tabular font-semibold text-slate-950 text-right">
                      {prepared.totalAmount > 0 ? formatINR(prepared.totalAmount) : 'Confirmed by Desk'}
                    </dd>
                  </div>
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="font-semibold text-[#0B4F6C]">Payable Now</dt>
                    <dd className="font-mono-tabular text-lg font-bold text-[#0B4F6C] text-right">
                      {prepared.payableNowAmount > 0 ? formatINR(prepared.payableNowAmount) : '₹0 (Request Only)'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed space-y-1.5">
                <p className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-amber-700" />
                  Manual Payment Verification Security Policy
                </p>
                <p>
                  Displaying this QR or uploading a screenshot does not automatically confirm your booking. Your booking status remains <strong>Payment Verification Pending</strong> until our Rishikesh desk verifies the credit in our bank/UPI statement.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Edit Booking Details
              </button>
            </div>

            {/* Dynamic UPI QR & UTR Upload Column */}
            <div className="lg:col-span-6 space-y-5">
              <div className="p-6 rounded-xl border border-slate-200 bg-white space-y-5">
                <div className="flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-[#0B4F6C]" />
                  <h3 className="font-display text-lg font-semibold text-slate-900">UPI Payment</h3>
                </div>

                {prepared.payableNowAmount === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 space-y-2">
                    <p className="font-medium text-slate-900">No Advance Payment Required Right Now</p>
                    <p className="text-xs leading-relaxed">
                      Pricing for this service/request will be confirmed by our Rishikesh desk based on live availability and package customization. Submit your request below to receive your official Booking ID.
                    </p>
                  </div>
                ) : prepared.qrDataUrl ? (
                  <div className="flex flex-col items-center text-center p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <img
                      src={prepared.qrDataUrl}
                      alt={`Dynamic UPI QR code for ${formatINR(prepared.payableNowAmount)}`}
                      className="w-56 h-56 rounded-lg bg-white p-2 border border-slate-200"
                    />
                    <div>
                      <p className="text-xs text-slate-500">Exact Payable Amount</p>
                      <p className="font-mono-tabular text-2xl font-bold text-slate-950">
                        {formatINR(prepared.payableNowAmount)}
                      </p>
                      <p className="text-xs text-slate-600 mt-1">
                        Payee: <strong>{settings.upiDisplayName}</strong> ·{' '}
                        <span className="font-mono-tabular">{settings.upiId}</span>
                      </p>
                    </div>
                  </div>
                ) : settings.customQrImageUrl ? (
                  <div className="flex flex-col items-center text-center p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <img
                      src={settings.customQrImageUrl}
                      alt="Business UPI Payment QR"
                      referrerPolicy="no-referrer"
                      className="w-56 h-56 object-contain rounded-lg bg-white p-2 border border-slate-200"
                    />
                    <p className="font-mono-tabular text-xl font-bold text-slate-950">
                      Pay Exact Amount: {formatINR(prepared.payableNowAmount)}
                    </p>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2">
                    <p className="font-semibold flex items-center gap-1.5">
                      <Info className="w-4 h-4 text-amber-700" />
                      UPI ID Pending Admin Configuration
                    </p>
                    <p className="leading-relaxed">
                      Our administrator has not yet configured the live UPI ID in Admin Settings. You can still submit your booking request now and complete payment after our desk shares verified UPI details on WhatsApp ({settings.whatsappNumber}).
                    </p>
                  </div>
                )}

                {settings.paymentInstructions && prepared.payableNowAmount > 0 && (
                  <p className="text-xs text-slate-600 leading-relaxed">{settings.paymentInstructions}</p>
                )}

                {prepared.payableNowAmount > 0 && (
                  <div className="space-y-4 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Payment Reference / UTR Number (12 digits)
                      </label>
                      <input
                        type="text"
                        value={utrNumber}
                        onChange={(e) => setUtrNumber(e.target.value)}
                        placeholder="e.g. 423519876543"
                        maxLength={80}
                        className="w-full px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:border-[#0B4F6C]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Upload Payment Screenshot (JPG / PNG / WebP)
                      </label>
                      <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border border-dashed border-slate-300 hover:border-[#0B4F6C] cursor-pointer text-xs">
                        <span className="flex items-center gap-2 text-slate-700 truncate">
                          {paymentScreenshot ? (
                            <FileCheck2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          ) : (
                            <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span className="truncate">
                            {paymentScreenshot ? paymentScreenshot.fileName : 'Click to attach UPI payment screenshot'}
                          </span>
                        </span>
                        {uploadingKey === 'payment_screenshot' && (
                          <Loader2 className="w-4 h-4 animate-spin text-[#0B4F6C]" />
                        )}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          className="hidden"
                          onChange={(e) => void handlePaymentScreenshotUpload(e.target.files?.[0])}
                        />
                      </label>
                    </div>
                  </div>
                )}

                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={confirmBeforeSubmit}
                    onChange={(e) => setConfirmBeforeSubmit(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#0B4F6C]"
                  />
                  <span>
                    I confirm all participant details are accurate and understand this booking remains pending manual verification until approved by Riddhi Siddhi Yatra Club.
                  </span>
                </label>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleFinalSubmit()}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold text-white bg-[#146C43] rounded-lg hover:bg-[#115937] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Submitting Booking Securely...
                    </>
                  ) : prepared.payableNowAmount > 0 ? (
                    'I HAVE COMPLETED PAYMENT'
                  ) : (
                    'SUBMIT BOOKING REQUEST'
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: SUCCESS CONFIRMATION */}
        {step === 3 && createdBooking && (
          <div className="p-6 sm:p-10 max-w-2xl mx-auto w-full space-y-6 text-center">
            <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-emerald-700" />
            </div>

            <div>
              <h3 className="font-display text-2xl sm:text-3xl font-semibold text-slate-900">
                Booking Request Received
              </h3>
              <p className="text-sm text-slate-600 mt-2">
                Save your Booking ID below. Use your Booking ID and registered mobile number anytime on the Track My Booking page.
              </p>
            </div>

            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-left">
                <span className="text-xs text-slate-500">Unique Booking ID</span>
                <p className="font-mono-tabular text-2xl font-bold text-[#0B4F6C] tracking-tight">
                  {createdBooking.bookingId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(createdBooking.bookingId);
                  notify('Booking ID copied to clipboard.', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy ID
              </button>
            </div>

            <div className="text-left bg-white border border-slate-200 rounded-xl p-5">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Customer Name</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{createdBooking.customerName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Selected Service</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {createdBooking.serviceName}
                    {createdBooking.packageName ? ` (${createdBooking.packageName})` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Booking Date</dt>
                  <dd className="font-mono-tabular font-medium text-slate-900 mt-0.5">
                    {createdBooking.bookingDate}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Travellers</dt>
                  <dd className="font-mono-tabular font-medium text-slate-900 mt-0.5">
                    {createdBooking.adults + createdBooking.children}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Total Amount</dt>
                  <dd className="font-mono-tabular font-semibold text-slate-950 mt-0.5">
                    {createdBooking.totalAmount > 0 ? formatINR(createdBooking.totalAmount) : 'Pending Desk Quote'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Payment & Booking Status</dt>
                  <dd className="font-medium text-amber-800 mt-0.5">
                    {createdBooking.paymentStatus}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => downloadBookingReceiptPdf(createdBooking, settings)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0B4F6C] rounded-lg hover:bg-[#093E56] cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Summary PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onTrackBooking(createdBooking.bookingId, createdBooking.mobile);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Track My Booking
              </button>
              <a
                href={buildWhatsAppLink(
                  settings.whatsappNumber,
                  `Hello Riddhi Siddhi Yatra Club, I just submitted booking ${createdBooking.bookingId} for ${createdBooking.serviceName} on ${createdBooking.bookingDate}.`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#146C43] rounded-lg hover:bg-[#115937]"
              >
                <MessageCircle className="w-4 h-4" />
                Share on WhatsApp
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
