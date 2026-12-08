import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import type {
  BookingRecord,
  Offer,
  ParticipantDraft,
  PaymentOption,
  ServiceItem,
  ServicePackage,
  UploadedDocDraft,
  WebsiteSettings,
} from '../types/models';
import { submitCustomerBooking } from '../lib/firestoreService';
import { generateBrandPdf } from '../lib/pdfTemplates';
import {
  compressPrivateDocument,
  formatINR,
  normalizeDigits,
  todayIsoDate as todayIso,
} from '../lib/utils';
import { WhatsAppAppSelectorModal } from './bikeRental/WhatsAppAppSelectorModal';

interface BookingModalProps {
  isOpen?: boolean;
  initialService: ServiceItem | null;
  initialPackage?: ServicePackage | null;
  services: ServiceItem[];
  packages: ServicePackage[];
  offers: Offer[];
  settings: WebsiteSettings;
  onClose: () => void;
  onTrackBooking?: (bookingId: string, mobile: string) => void;
  onGoToTrack?: (bookingId: string) => void;
  onGoToBikeRental?: () => void;
}

type SimpleStep = 'details' | 'summary' | 'payment' | 'success';

interface PreparedBooking {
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

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function countDaysInclusive(start: string, end: string): number {
  if (!start || !end) return 1;
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return 1;
  return Math.max(1, Math.min(30, Math.round((e - s) / 86400000)));
}

export function BookingModal({
  isOpen = true,
  initialService,
  initialPackage = null,
  services,
  packages,
  offers,
  settings,
  onClose,
  onTrackBooking,
  onGoToTrack,
  onGoToBikeRental,
}: BookingModalProps) {
  const activeServices = useMemo(() => services.filter((s) => s.active), [services]);
  const minDate = todayIso();

  const [step, setStep] = useState<SimpleStep>('details');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');

  // Common simple fields (ONLY what is needed)
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [bookingDate, setBookingDate] = useState(minDate);
  const [endDate, setEndDate] = useState(addDaysIso(minDate, 1));
  const [persons, setPersons] = useState(1);
  const [optionalMessage, setOptionalMessage] = useState('');

  // Service-specific ONLY when legally or operationally required
  const [bungeeSafetyConfirmed, setBungeeSafetyConfirmed] = useState(false);
  const [emergencyContact, setEmergencyContact] = useState('');
  const [passengerDetailsNote, setPassengerDetailsNote] = useState('');
  const [travelFrom, setTravelFrom] = useState('');
  const [travelTo, setTravelTo] = useState('');
  const [travelClass, setTravelClass] = useState('');
  const [drivingLicenceDoc, setDrivingLicenceDoc] = useState<UploadedDocDraft | null>(null);
  const [uploadingDl, setUploadingDl] = useState(false);

  // Payment & promo
  const [promoInput, setPromoInput] = useState('');
  const [appliedOffer, setAppliedOffer] = useState<Offer | null>(null);
  const [promoMsg, setPromoMsg] = useState('');
  const [paymentOption, setPaymentOption] = useState<PaymentOption>('full');

  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `bk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  );
  const [prepared, setPrepared] = useState<PreparedBooking | null>(null);
  const [savedBooking, setSavedBooking] = useState<BookingRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);

  // Reset modal state whenever opened for a service
  useEffect(() => {
    if (!isOpen) return;
    const svc = initialService || activeServices[0] || null;
    setStep('details');
    setSelectedServiceId(svc?.id || '');
    setSelectedPackageId(initialPackage?.id || '');
    setCustomerName('');
    setMobile('');
    setBookingDate(minDate);
    setEndDate(addDaysIso(minDate, 1));
    setPersons(1);
    setOptionalMessage('');
    setBungeeSafetyConfirmed(false);
    setEmergencyContact('');
    setPassengerDetailsNote('');
    setTravelFrom('');
    setTravelTo('');
    setTravelClass('');
    setDrivingLicenceDoc(null);
    setPromoInput('');
    setAppliedOffer(null);
    setPromoMsg('');
    setPrepared(null);
    setSavedBooking(null);
    setError('');
    setIdempotencyKey(`bk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
  }, [isOpen, initialService, activeServices, minDate]);

  const service = useMemo(
    () => activeServices.find((s) => s.id === selectedServiceId) || activeServices[0] || null,
    [activeServices, selectedServiceId],
  );

  const servicePackages = useMemo(
    () =>
      service
        ? packages.filter((p) => p.active && p.serviceId === service.id)
        : [],
    [packages, service],
  );

  useEffect(() => {
    if (servicePackages.length > 0) {
      if (!servicePackages.some((p) => p.id === selectedPackageId)) {
        setSelectedPackageId(servicePackages[0].id);
      }
    } else {
      setSelectedPackageId('');
    }
  }, [servicePackages, selectedPackageId]);

  const selectedPackage = useMemo(
    () => servicePackages.find((p) => p.id === selectedPackageId) || null,
    [servicePackages, selectedPackageId],
  );

  // Detect exact service conditional requirements
  const slugLower = (service?.slug || service?.id || '').toLowerCase();
  const isBungee = slugLower.includes('bungee');
  const isCamping = slugLower.includes('camp');
  const isScooty = service?.formType === 'scooty' || slugLower.includes('scooty') || slugLower.includes('bike');
  const isChardham = service?.formType === 'chardham' || slugLower.includes('chardham');
  const isTicket = service?.formType === 'ticket' || slugLower.includes('ticket');
  const needsCheckoutDate = isCamping || isScooty;

  // Ensure endDate stays after bookingDate when needed
  useEffect(() => {
    if (needsCheckoutDate && bookingDate && (!endDate || endDate <= bookingDate)) {
      setEndDate(addDaysIso(bookingDate, 1));
    }
  }, [needsCheckoutDate, bookingDate, endDate]);

  const durationDays = needsCheckoutDate ? countDaysInclusive(bookingDate, endDate) : 1;

  // Live price preview
  const unitPrice = selectedPackage ? selectedPackage.price : service?.basePrice || 0;
  const pricingUnit = selectedPackage ? selectedPackage.pricingUnit : service?.pricingUnit || 'per_person';
  const extraCharges = selectedPackage ? selectedPackage.additionalCharges || 0 : 0;
  const hasConfiguredPrice = unitPrice > 0;

  useEffect(() => {
    if (!hasConfiguredPrice) {
      setPaymentOption('inquiry');
    } else if (
      settings.allowPartialPayment &&
      settings.advancePaymentPercent > 0 &&
      settings.advancePaymentPercent < 100
    ) {
      setPaymentOption('advance');
    } else {
      setPaymentOption('full');
    }
  }, [hasConfiguredPrice, settings.allowPartialPayment, settings.advancePaymentPercent, selectedServiceId, selectedPackageId]);

  const liveSummary = useMemo(() => {
    let subtotal = 0;
    if (unitPrice > 0) {
      if (pricingUnit === 'per_person') {
        subtotal = Math.round(unitPrice * persons * (isCamping ? durationDays : 1));
      } else if (pricingUnit === 'per_day' || pricingUnit === 'per_hour') {
        subtotal = Math.round(unitPrice * durationDays * (isScooty ? 1 : persons));
      } else {
        subtotal = Math.round(unitPrice);
      }
    }
    const additionalCharges = Math.round(extraCharges);
    let discountAmount = 0;
    if (appliedOffer && subtotal + additionalCharges >= appliedOffer.minBookingAmount) {
      discountAmount =
        appliedOffer.discountType === 'percentage'
          ? Math.round(((subtotal + additionalCharges) * Math.min(appliedOffer.discountValue, 90)) / 100)
          : Math.round(Math.min(appliedOffer.discountValue, subtotal + additionalCharges));
    }
    const totalAmount = Math.max(0, subtotal + additionalCharges - discountAmount);
    const payableNowAmount =
      paymentOption === 'inquiry' || totalAmount === 0
        ? 0
        : paymentOption === 'advance' &&
            settings.allowPartialPayment &&
            settings.advancePaymentPercent > 0 &&
            settings.advancePaymentPercent < 100
          ? Math.max(1, Math.round((totalAmount * settings.advancePaymentPercent) / 100))
          : totalAmount;

    return {
      subtotal,
      additionalCharges,
      discountAmount,
      totalAmount,
      payableNowAmount,
    };
  }, [unitPrice, pricingUnit, persons, durationDays, isCamping, isScooty, extraCharges, appliedOffer, paymentOption, settings]);

  if (!isOpen || !service) return null;

  const handleUploadDrivingLicence = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setUploadingDl(true);
    try {
      const compressed = await compressPrivateDocument(file);
      setDrivingLicenceDoc({
        docId: `doc_dl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        category: 'driving_licence',
        fileName: compressed.fileName,
        mimeType: compressed.mimeType,
        sizeBytes: compressed.sizeBytes,
        dataUrl: compressed.dataUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload Driving Licence image.');
    } finally {
      setUploadingDl(false);
    }
  };

  const handleApplyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setAppliedOffer(null);
      setPromoMsg('');
      return;
    }
    const match = offers.find(
      (o) =>
        o.active &&
        o.code.toUpperCase() === code &&
        (o.applicableCategory === 'all' || o.applicableCategory === service.category) &&
        (!o.validUntil || o.validUntil >= minDate),
    );
    if (!match) {
      setAppliedOffer(null);
      setPromoMsg('Promo code is invalid or not applicable.');
      return;
    }
    if (liveSummary.subtotal + liveSummary.additionalCharges < match.minBookingAmount) {
      setAppliedOffer(null);
      setPromoMsg(`Minimum amount ${formatINR(match.minBookingAmount)} required.`);
      return;
    }
    setAppliedOffer(match);
    setPromoMsg(`Applied ${match.code}: ${match.title}`);
  };

  const handleGoToSummary = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanMobile = normalizeDigits(mobile);
    if (customerName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!/^[0-9]{10,15}$/.test(cleanMobile)) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!bookingDate) {
      setError('Please select your preferred booking date.');
      return;
    }
    if (needsCheckoutDate && (!endDate || endDate <= bookingDate)) {
      setError('Check-out / return date must be after check-in / start date.');
      return;
    }
    if (isBungee && !bungeeSafetyConfirmed) {
      setError('Please confirm Bungee Jumping age, weight & medical safety eligibility.');
      return;
    }
    if (isTicket && (travelFrom.trim().length < 2 || travelTo.trim().length < 2)) {
      setError('Please enter both From and To city/station for ticket booking.');
      return;
    }
    if (isChardham && normalizeDigits(emergencyContact).length < 10) {
      setError('Please enter a valid 10-digit emergency contact number for Chardham Yatra.');
      return;
    }
    if (isScooty && !drivingLicenceDoc) {
      setError('Please upload a clear photo of your Driving Licence for two-wheeler rental.');
      return;
    }

    setStep('summary');
  };

  const handleConfirmBookingPrepare = async () => {
    setError('');
    setLoading(true);
    try {
      const cleanMobile = normalizeDigits(mobile);
      const res = await fetch('/api/bookings/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: service.id,
          packageId: selectedPackage?.id || '',
          customerName: customerName.trim(),
          mobile: cleanMobile,
          bookingDate,
          adults: persons,
          children: 0,
          rentalDays: durationDays,
          unitPrice,
          pricingUnit,
          additionalCharges: extraCharges,
          paymentOption,
          allowPartialPayment: settings.allowPartialPayment,
          advancePaymentPercent: settings.advancePaymentPercent,
          upiId: settings.upiId,
          upiDisplayName: settings.upiDisplayName,
          idempotencyKey,
          offer: appliedOffer,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to prepare booking.');
      }
      setPrepared(data as PreparedBooking);
      setStep('payment');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare booking right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitFinal = async () => {
    if (!prepared || submitting || savedBooking) return;
    setError('');
    setSubmitting(true);
    try {
      const cleanMobile = normalizeDigits(mobile);
      const primaryParticipant: ParticipantDraft = {
        id: 'p_1',
        fullName: customerName.trim(),
        age: '25',
        gender: '',
        mobile: cleanMobile,
        idType: '',
        idNumber: '',
        drivingLicence: isScooty ? drivingLicenceDoc : null,
      };

      const combinedNotes = [
        optionalMessage.trim(),
        passengerDetailsNote.trim() ? `Passengers: ${passengerDetailsNote.trim()}` : '',
        isBungee ? 'Bungee safety & medical eligibility confirmed by participant.' : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const record = await submitCustomerBooking({
        bookingId: prepared.bookingId,
        lookupKey: prepared.lookupKey,
        service,
        selectedPackage,
        customerName: customerName.trim(),
        mobile: cleanMobile,
        whatsapp: cleanMobile,
        email: '',
        adults: persons,
        children: 0,
        bookingDate,
        endDate: needsCheckoutDate ? endDate : '',
        rentalDays: durationDays,
        preferredTime: '',
        pickupLocation: '',
        scootyModel: '',
        emergencyContact: isChardham ? normalizeDigits(emergencyContact) : '',
        travelFrom: isTicket ? travelFrom.trim() : '',
        travelTo: isTicket ? travelTo.trim() : '',
        travelClass: isTicket ? travelClass.trim() : '',
        specialRequirements: combinedNotes,
        additionalNotes: optionalMessage.trim(),
        offerCode: appliedOffer?.code || '',
        subtotal: prepared.subtotal,
        additionalCharges: prepared.additionalCharges,
        discountAmount: prepared.discountAmount,
        totalAmount: prepared.totalAmount,
        payableNowAmount: prepared.payableNowAmount,
        paymentOption: prepared.payableNowAmount > 0 ? paymentOption : 'inquiry',
        upiIdUsed: settings.upiId || '',
        confirmationMethod: prepared.payableNowAmount > 0 ? 'i_have_paid_button' : 'inquiry_request',
        participants: [primaryParticipant],
        privacyConsent: true,
      });

      setSavedBooking(record);
      setStep('success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save booking. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const hindiWhatsAppMessage = savedBooking
    ? [
        'नमस्ते Riddhi Siddhi Yatra Club,',
        'मैंने आपकी वेबसाइट से Booking की है।',
        '',
        `Booking ID: ${savedBooking.bookingId}`,
        `नाम: ${savedBooking.customerName}`,
        `मोबाइल नंबर: ${savedBooking.mobile}`,
        `सेवा: ${savedBooking.serviceName}${savedBooking.packageName ? ` (${savedBooking.packageName})` : ''}`,
        `तारीख: ${savedBooking.bookingDate}${savedBooking.endDate ? ` से ${savedBooking.endDate}` : ''}`,
        `व्यक्ति: ${savedBooking.adults}`,
        savedBooking.totalAmount > 0 ? `कुल राशि: ${formatINR(savedBooking.totalAmount)}` : 'राशि: Quote / Ticket Confirmation Pending',
        `भुगतान स्थिति: ${savedBooking.paymentStatus}`,
        '',
        'कृपया मेरी booking verify करके confirm करें।',
        'धन्यवाद।',
      ].join('\n')
    : '';

  const handleCopyBookingId = async () => {
    const id = savedBooking?.bookingId || prepared?.bookingId || '';
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setCopiedId(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#071B33]/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="simple-booking-title"
    >
      <div className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        {/* Compact Navy Header */}
        <div className="bg-[#0B2545] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
              Fast Booking • No Login Required
            </p>
            <h2
              id="simple-booking-title"
              className="font-display text-lg font-extrabold truncate mt-0.5"
            >
              {step === 'success' ? 'Booking Submitted!' : service.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking modal"
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean 4-Step Progress Strip */}
        <div className="px-5 py-2.5 bg-[#F4F8FC] border-b border-blue-100 flex items-center justify-between text-[11px] font-bold shrink-0">
          {(['details', 'summary', 'payment', 'success'] as SimpleStep[]).map((s, idx) => {
            const labels = ['1. Details', '2. Summary', '3. Pay QR', '4. Done'];
            const order = ['details', 'summary', 'payment', 'success'];
            const currentIdx = order.indexOf(step);
            const active = idx === currentIdx;
            const done = idx < currentIdx;
            return (
              <span
                key={s}
                className={`px-2.5 py-1 rounded-lg ${
                  active
                    ? 'bg-[#0B2545] text-white'
                    : done
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'text-slate-400'
                }`}
              >
                {labels[idx]}
              </span>
            );
          })}
        </div>

        {/* Scrollable Content Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 text-xs font-semibold text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* =============================================================== */}
          {/* STEP 1: SIMPLE DETAILS                                          */}
          {/* =============================================================== */}
          {step === 'details' && (
            <form onSubmit={handleGoToSummary} className="space-y-4">
              {/* Auto-selected Service (changeable) */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Selected Service
                </label>
                <select
                  value={service.id}
                  onChange={(e) => setSelectedServiceId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none focus:border-[#0B2545]"
                >
                  {activeServices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Shortcut to dedicated Bike Rental Fleet when Scooty selected */}
              {isScooty && onGoToBikeRental && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold text-amber-950">
                    Want to pick a specific Bike/Scooty with live date availability?
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToBikeRental();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#0B2545] text-white text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    Open Bike Fleet
                  </button>
                </div>
              )}

              {/* Package Cards (only if admin configured packages for this service) */}
              {servicePackages.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Select Package
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {servicePackages.map((pkg) => {
                      const active = pkg.id === selectedPackage?.id;
                      return (
                        <button
                          key={pkg.id}
                          type="button"
                          onClick={() => setSelectedPackageId(pkg.id)}
                          className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                            active
                              ? 'border-[#D99B16] bg-amber-50/70'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-extrabold text-[#0B2545]">{pkg.name}</span>
                            <span className="text-xs font-extrabold text-[#D99B16] shrink-0">
                              {pkg.price > 0 ? formatINR(pkg.price) : 'Ask Price'}
                            </span>
                          </div>
                          {pkg.duration && (
                            <p className="text-[11px] text-slate-500 mt-0.5">{pkg.duration}</p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Customer Name & Mobile Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-[#0B2545] outline-none focus:border-[#0B2545]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="10-digit WhatsApp / Call number"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-[#0B2545] outline-none focus:border-[#0B2545]"
                  />
                </div>
              </div>

              {/* Date(s) & Persons */}
              <div className={`grid grid-cols-1 ${needsCheckoutDate ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    {isCamping ? 'Check-in Date *' : isScooty ? 'Pickup Date *' : 'Booking Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    min={minDate}
                    value={bookingDate}
                    onChange={(e) => setBookingDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none focus:border-[#0B2545]"
                  />
                </div>

                {needsCheckoutDate && (
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      {isCamping ? 'Check-out Date *' : 'Return Date *'}
                    </label>
                    <input
                      type="date"
                      required
                      min={addDaysIso(bookingDate || minDate, 1)}
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] outline-none focus:border-[#0B2545]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Number of Persons *
                  </label>
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setPersons((p) => Math.max(1, p - 1))}
                      disabled={persons <= 1}
                      className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-display text-base font-extrabold text-[#0B2545]">
                      {persons}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPersons((p) => Math.min(50, p + 1))}
                      className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* CONDITIONAL ONLY: Bungee Jumping Safety & Eligibility */}
              {isBungee && (
                <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bungeeSafetyConfirmed}
                    onChange={(e) => setBungeeSafetyConfirmed(e.target.checked)}
                    className="mt-0.5 rounded accent-[#0B2545]"
                  />
                  <span>
                    <strong>Required Bungee Safety Eligibility:</strong> All jumpers are at least 12 years old, weigh between 40–110 kg, and do not have severe heart, spine, or pregnancy conditions.
                  </span>
                </label>
              )}

              {/* CONDITIONAL ONLY: Train / Flight / Bus Journey Details */}
              {isTicket && (
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3.5 space-y-3">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B2545]">
                    Required Journey &amp; Passenger Details
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={travelFrom}
                      onChange={(e) => setTravelFrom(e.target.value)}
                      placeholder="From City / Station *"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#0B2545] outline-none"
                    />
                    <input
                      type="text"
                      required
                      value={travelTo}
                      onChange={(e) => setTravelTo(e.target.value)}
                      placeholder="To City / Station *"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#0B2545] outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    value={travelClass}
                    onChange={(e) => setTravelClass(e.target.value)}
                    placeholder="Class / Seat preference (e.g. 3AC, Sleeper, Economy, Volvo AC)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#0B2545] outline-none"
                  />
                  <input
                    type="text"
                    value={passengerDetailsNote}
                    onChange={(e) => setPassengerDetailsNote(e.target.value)}
                    placeholder="Passenger names & ages (e.g. Rahul 28M, Priya 26F)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#0B2545] outline-none"
                  />
                </div>
              )}

              {/* CONDITIONAL ONLY: Chardham Passenger & Emergency Contact */}
              {isChardham && (
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3.5 space-y-3">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B2545]">
                    Required Chardham Yatra Details
                  </p>
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    value={emergencyContact}
                    onChange={(e) => setEmergencyContact(e.target.value)}
                    placeholder="Emergency Family Contact Number (10 digits) *"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#0B2545] outline-none"
                  />
                  <input
                    type="text"
                    value={passengerDetailsNote}
                    onChange={(e) => setPassengerDetailsNote(e.target.value)}
                    placeholder="Yatri names & ages / Pickup city (Haridwar / Rishikesh / Dehradun)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-[#0B2545] outline-none"
                  />
                </div>
              )}

              {/* CONDITIONAL ONLY: Driving Licence for Scooty / Bike */}
              {isScooty && (
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3.5 space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B2545]">
                    Required Driving Licence Photo *
                  </p>
                  <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-slate-300 bg-white hover:border-[#0B2545] text-xs font-bold text-[#0B2545] cursor-pointer">
                    <Upload className="w-4 h-4 text-[#D99B16]" />
                    {uploadingDl
                      ? 'Optimizing image...'
                      : drivingLicenceDoc
                        ? `Uploaded: ${drivingLicenceDoc.fileName}`
                        : 'Upload Driving Licence Front Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleUploadDrivingLicence(e.target.files?.[0])}
                    />
                  </label>
                </div>
              )}

              {/* One Optional Message */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Optional Message <span className="text-slate-400 font-normal normal-case">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={optionalMessage}
                  onChange={(e) => setOptionalMessage(e.target.value)}
                  placeholder="Preferred time slot or any special request..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0B2545] outline-none focus:border-[#0B2545]"
                />
              </div>

              <button
                type="submit"
                className="w-full py-3.5 px-5 rounded-2xl bg-[#D99B16] hover:bg-[#c58a10] text-[#0B2545] font-display font-extrabold text-sm sm:text-base shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                Review Summary &amp; Price
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}

          {/* =============================================================== */}
          {/* STEP 2: BOOKING SUMMARY & TOTAL PRICE -> CONFIRM BOOKING        */}
          {/* =============================================================== */}
          {step === 'summary' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Service</span>
                  <span className="font-extrabold text-[#0B2545]">{service.name}</span>
                </div>
                {selectedPackage && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Package</span>
                    <span className="font-bold text-[#0B2545]">{selectedPackage.name}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Guest Name</span>
                  <span className="font-bold text-[#0B2545]">{customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Mobile</span>
                  <span className="font-bold text-[#0B2545]">+91 {normalizeDigits(mobile)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Date</span>
                  <span className="font-bold text-[#0B2545]">
                    {bookingDate}
                    {needsCheckoutDate ? ` → ${endDate} (${durationDays} day${durationDays > 1 ? 's' : ''})` : ''}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Persons</span>
                  <span className="font-bold text-[#0B2545]">{persons}</span>
                </div>
                {isTicket && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Route</span>
                    <span className="font-bold text-[#0B2545]">
                      {travelFrom} → {travelTo}
                    </span>
                  </div>
                )}
              </div>

              {/* Promo Code */}
              {hasConfiguredPrice && offers.some((o) => o.active) && (
                <div>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={promoInput}
                        onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                        placeholder="Promo code (optional)"
                        className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-bold uppercase text-[#0B2545] outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyPromo}
                      className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0B2545] cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                  {promoMsg && (
                    <p className={`text-[11px] mt-1 font-semibold ${appliedOffer ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {promoMsg}
                    </p>
                  )}
                </div>
              )}

              {/* Advance vs Full */}
              {hasConfiguredPrice &&
                settings.allowPartialPayment &&
                settings.advancePaymentPercent > 0 &&
                settings.advancePaymentPercent < 100 && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPaymentOption('advance')}
                      className={`p-3 rounded-2xl border-2 text-left cursor-pointer ${
                        paymentOption === 'advance'
                          ? 'border-[#D99B16] bg-amber-50/70'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-[#0B2545]">
                        Pay {settings.advancePaymentPercent}% Advance
                      </p>
                      <p className="text-[11px] text-slate-500">Pay rest at arrival</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentOption('full')}
                      className={`p-3 rounded-2xl border-2 text-left cursor-pointer ${
                        paymentOption === 'full'
                          ? 'border-[#0B2545] bg-[#F4F8FC]'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-[#0B2545]">Pay Full Amount</p>
                      <p className="text-[11px] text-slate-500">Complete upfront</p>
                    </button>
                  </div>
                )}

              {/* Price Summary Box */}
              <div className="rounded-2xl border-2 border-[#0B2545]/15 bg-white p-4 space-y-2 text-xs">
                {hasConfiguredPrice ? (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="font-bold text-[#0B2545]">{formatINR(liveSummary.subtotal)}</span>
                    </div>
                    {liveSummary.additionalCharges > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Additional Charges</span>
                        <span className="font-bold text-[#0B2545]">{formatINR(liveSummary.additionalCharges)}</span>
                      </div>
                    )}
                    {liveSummary.discountAmount > 0 && (
                      <div className="flex justify-between text-emerald-700 font-semibold">
                        <span>Discount</span>
                        <span>- {formatINR(liveSummary.discountAmount)}</span>
                      </div>
                    )}
                    <div className="pt-2 border-t border-slate-200 flex justify-between text-base font-extrabold text-[#0B2545]">
                      <span>Total Price</span>
                      <span>{formatINR(liveSummary.totalAmount)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-amber-800">
                      <span>Payable Now</span>
                      <span>{formatINR(liveSummary.payableNowAmount)}</span>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-600 leading-relaxed">
                    <strong>Fare / Package Quote:</strong> Our Rishikesh desk will verify live availability and share the exact tariff with you on WhatsApp/call. No online payment required right now.
                  </p>
                )}
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('details')}
                  className="px-4 py-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Edit
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleConfirmBookingPrepare()}
                  className="flex-1 py-3.5 px-5 rounded-2xl bg-[#D99B16] hover:bg-[#c58a10] disabled:opacity-50 text-[#0B2545] font-display font-extrabold text-sm sm:text-base shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Generating Booking ID...
                    </>
                  ) : (
                    <>
                      <CalendarDays className="w-4 h-4" />
                      CONFIRM BOOKING
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* STEP 3: UPI QR PAYMENT & "I HAVE PAID" BUTTON                   */}
          {/* =============================================================== */}
          {step === 'payment' && prepared && (
            <div className="space-y-5 text-center">
              <div className="rounded-2xl bg-[#0B2545] text-white p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700]">
                  Booking ID: {prepared.bookingId}
                </p>
                <p className="font-display text-2xl font-extrabold mt-1">
                  {prepared.payableNowAmount > 0
                    ? `Pay ${formatINR(prepared.payableNowAmount)}`
                    : 'Submit Booking Request'}
                </p>
                <p className="text-xs text-blue-100 mt-0.5">
                  {customerName} • {service.name}
                </p>
              </div>

              {prepared.payableNowAmount > 0 ? (
                <div className="flex flex-col items-center space-y-3">
                  {prepared.qrDataUrl ? (
                    <div className="p-3.5 rounded-3xl bg-white border-2 border-[#0B2545] shadow-md">
                      <img
                        src={prepared.qrDataUrl}
                        alt="Dynamic UPI QR Code"
                        className="w-52 h-52 object-contain"
                      />
                    </div>
                  ) : settings.customQrImageUrl ? (
                    <div className="p-3.5 rounded-3xl bg-white border-2 border-[#0B2545] shadow-md">
                      <img
                        src={settings.customQrImageUrl}
                        alt="Official Payment QR"
                        className="w-52 h-52 object-contain"
                      />
                    </div>
                  ) : (
                    <div className="w-full rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-950 text-left">
                      UPI ID is not set yet in Admin Settings. Tap <strong>&ldquo;I HAVE PAID&rdquo;</strong> to submit your booking request and receive payment details from our Rishikesh desk on WhatsApp.
                    </div>
                  )}

                  {settings.upiId && (
                    <p className="text-xs font-bold text-[#0B2545] inline-flex items-center gap-1.5">
                      <QrCode className="w-3.5 h-3.5 text-[#D99B16]" />
                      UPI ID: <span className="font-mono bg-slate-100 px-2 py-0.5 rounded-lg">{settings.upiId}</span>
                    </p>
                  )}

                  <p className="text-xs text-slate-600 max-w-md leading-relaxed">
                    Scan using Google Pay, PhonePe, Paytm, or any UPI app. After payment, tap <strong>&ldquo;I HAVE PAID&rdquo;</strong> below.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 text-xs text-slate-700 text-left">
                  Click below to register your request with Booking ID <strong>{prepared.bookingId}</strong>. Our Rishikesh desk will contact you shortly with exact fare &amp; seat confirmation.
                </div>
              )}

              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-left text-[11px] text-amber-950 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0B2545] shrink-0 mt-0.5" />
                <span>
                  Your booking stays in <strong>Payment Verification Pending</strong> status until our admin manually verifies your payment in our bank/UPI account.
                </span>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitFinal()}
                className="w-full py-4 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-display font-extrabold text-base shadow-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Submitting Request...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    {prepared.payableNowAmount > 0 ? 'I HAVE PAID' : 'SUBMIT BOOKING REQUEST'}
                  </>
                )}
              </button>
            </div>
          )}

          {/* =============================================================== */}
          {/* STEP 4: BOOKING SUCCESS SCREEN                                  */}
          {/* =============================================================== */}
          {step === 'success' && savedBooking && (
            <div className="space-y-5 text-center">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500 text-white flex items-center justify-center mx-auto shadow-lg">
                <Sparkles className="w-8 h-8" />
              </div>

              <div>
                <h3 className="font-display text-2xl font-extrabold text-[#0B2545]">
                  Thank You! Booking Submitted
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Your payment confirmation request has been submitted. Our admin will manually verify your payment and confirm your booking.
                </p>
              </div>

              <div className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[#0B2545] text-white">
                <span className="text-[11px] uppercase tracking-wider text-[#F5B700] font-bold">
                  Booking ID
                </span>
                <span className="font-mono text-base font-extrabold">{savedBooking.bookingId}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyBookingId()}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
                  aria-label="Copy Booking ID"
                >
                  {copiedId ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowWhatsAppModal(true)}
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#25D366] hover:bg-[#1fb959] text-white font-display font-extrabold text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp / WhatsApp Business par Bhejein
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      generateBrandPdf({
                        template: 'booking_request',
                        booking: savedBooking,
                        settings,
                        service,
                        mode: 'download',
                      })
                    }
                    className="py-3 px-4 rounded-2xl bg-[#0B2545] hover:bg-[#133A6B] text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#F5B700]" />
                    Download Booking PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = savedBooking.bookingId;
                      const mob = savedBooking.mobile;
                      onClose();
                      if (onTrackBooking) {
                        onTrackBooking(id, mob);
                      } else if (onGoToTrack) {
                        onGoToTrack(id);
                      }
                    }}
                    className="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Track My Booking
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {showWhatsAppModal && savedBooking && (
        <WhatsAppAppSelectorModal
          phoneNumber={settings.whatsappNumber}
          message={hindiWhatsAppMessage}
          onClose={() => setShowWhatsAppModal(false)}
        />
      )}
    </div>
  );
}
