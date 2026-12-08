import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CarTaxiFront,
  CheckCircle2,
  Clock,
  Heart,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  Tag,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  BookingRecord,
  BungeeActivityItem,
  BungeeConfig,
  Offer,
  PaymentOption,
  ServiceItem,
  ServicePackage,
  WebsiteSettings,
} from '../types/models';
import { submitCustomerBooking } from '../lib/firestoreService';
import { formatUserFriendlyError } from '../lib/firebase';
import { buildWhatsAppLink, formatINR } from '../lib/utils';
import { generateBrandPdf } from '../lib/pdfTemplates';
import { PremiumPaymentView } from './PremiumPaymentView';
import { useToast } from './Toast';

interface BungeeBookingModalProps {
  initialActivity: BungeeActivityItem;
  allActivities: BungeeActivityItem[];
  config: BungeeConfig;
  offers: Offer[];
  settings: WebsiteSettings;
  onClose: () => void;
  onTrackBooking: (bookingId: string, mobile: string) => void;
}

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

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function BungeeBookingModal({
  initialActivity,
  allActivities,
  config,
  offers,
  settings,
  onClose,
  onTrackBooking,
}: BungeeBookingModalProps) {
  const { notify } = useToast();
  const todayIso = useMemo(() => getTodayIso(), []);
  const activeList = useMemo(
    () => allActivities.filter((a) => a.active),
    [allActivities]
  );

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedActivityId, setSelectedActivityId] = useState(initialActivity.id);
  const activity =
    activeList.find((a) => a.id === selectedActivityId) || initialActivity;

  const isCouple = activity.pricingType === 'couple';
  const cabSlots =
    config.cabDepartureSlots && config.cabDepartureSlots.length > 0
      ? config.cabDepartureSlots
      : ['9:00 AM', '11:00 AM', '1:00 PM', '3:00 PM'];

  const blockedSet = useMemo(() => new Set(config.blockedDates || []), [config.blockedDates]);

  // Short & easy customer fields
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [bookingDate, setBookingDate] = useState(todayIso);
  const [participants, setParticipants] = useState(1); // For couple: number of couple packages (1 couple = 2 guests)
  const [cabSlot, setCabSlot] = useState(cabSlots[0]);
  const [notes, setNotes] = useState('');
  const [eligibilityConfirmed, setEligibilityConfirmed] = useState(true);
  const [paymentOption, setPaymentOption] = useState<PaymentOption>(() =>
    settings.allowPartialPayment &&
    settings.advancePaymentPercent > 0 &&
    settings.advancePaymentPercent < 100
      ? 'advance'
      : 'full'
  );

  // Promo code
  const [offerInput, setOfferInput] = useState('');
  const [appliedOffer, setAppliedOffer] = useState<Offer | null>(null);
  const [offerMessage, setOfferMessage] = useState('');

  // Async submission state
  const [formError, setFormError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState<PreparedBooking | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savedBooking, setSavedBooking] = useState<BookingRecord | null>(null);

  const idempotencyKeyRef = useRef<string>(
    `bungee_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );

  // Reset couple/participant count cleanly when switching between individual & couple package
  useEffect(() => {
    setParticipants(1);
    setFormError('');
  }, [selectedActivityId]);

  const isSelectedDateBlocked = Boolean(bookingDate && blockedSet.has(bookingDate));

  // Pricing computation: Couple package charges flat package price (per couple), NOT per person!
  const livePricing = useMemo(() => {
    const subtotal = Math.round(activity.price * participants);
    let discountAmount = 0;
    if (appliedOffer && subtotal >= appliedOffer.minBookingAmount) {
      discountAmount =
        appliedOffer.discountType === 'percentage'
          ? Math.round((subtotal * Math.min(appliedOffer.discountValue, 90)) / 100)
          : Math.round(Math.min(appliedOffer.discountValue, subtotal));
    }
    const totalAmount = Math.max(0, subtotal - discountAmount);
    const payableNowAmount =
      paymentOption === 'advance' &&
      settings.allowPartialPayment &&
      settings.advancePaymentPercent > 0 &&
      settings.advancePaymentPercent < 100
        ? Math.max(1, Math.round((totalAmount * settings.advancePaymentPercent) / 100))
        : totalAmount;
    const remainingAmount = Math.max(0, totalAmount - payableNowAmount);
    const guestCount = isCouple ? participants * 2 : participants;
    return { subtotal, discountAmount, totalAmount, payableNowAmount, remainingAmount, guestCount };
  }, [
    activity.price,
    participants,
    appliedOffer,
    paymentOption,
    settings.allowPartialPayment,
    settings.advancePaymentPercent,
    isCouple,
  ]);

  const handleApplyOffer = () => {
    setOfferMessage('');
    const code = offerInput.trim().toUpperCase();
    if (!code) return;
    const match = offers.find(
      (o) =>
        o.active &&
        o.code.toUpperCase() === code &&
        (o.applicableCategory === 'all' || o.applicableCategory === 'adventure')
    );
    if (!match) {
      setAppliedOffer(null);
      setOfferMessage('Promo code is invalid or not applicable to adventure combos.');
      return;
    }
    if (livePricing.subtotal < match.minBookingAmount) {
      setAppliedOffer(null);
      setOfferMessage(`Minimum booking amount ${formatINR(match.minBookingAmount)} required.`);
      return;
    }
    setAppliedOffer(match);
    setOfferMessage(`Offer ${match.code} applied!`);
  };

  const handleProceedToPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (customerName.trim().length < 2) {
      setFormError('Please enter your full name (minimum 2 characters).');
      return;
    }
    const cleanMobile = mobile.replace(/\D/g, '');
    if (!/^[0-9]{10,15}$/.test(cleanMobile)) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!bookingDate || bookingDate < todayIso) {
      setFormError('Please select today or an upcoming booking date.');
      return;
    }
    if (blockedSet.has(bookingDate)) {
      setFormError(
        `Selected date (${bookingDate}) is currently unavailable for Bungee / Jump operations. Please pick another date.`
      );
      return;
    }
    if (!eligibilityConfirmed) {
      setFormError('Please confirm age (12+ yrs) and weight (40–110 kg) safety eligibility.');
      return;
    }

    setPreparing(true);
    try {
      // For couple packages, send pricingUnit='per_group' with unitPrice = activity.price * participants
      // so the server charges the exact couple package rate (not multiplied by 2 guests!)
      const res = await fetch('/api/bookings/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: idempotencyKeyRef.current,
          customerName: customerName.trim(),
          mobile: cleanMobile,
          serviceId: 'bungee-jumping',
          serviceName: 'Bungee Jumping & Adventure Combos',
          packageName: activity.name,
          bookingDate,
          adults: isCouple ? livePricing.guestCount : participants,
          children: 0,
          rentalDays: 1,
          unitPrice: isCouple ? activity.price * participants : activity.price,
          pricingUnit: isCouple ? 'per_group' : 'per_person',
          additionalCharges: 0,
          offer: appliedOffer
            ? {
                discountType: appliedOffer.discountType,
                discountValue: appliedOffer.discountValue,
                minBookingAmount: appliedOffer.minBookingAmount,
              }
            : null,
          paymentOption,
          advancePaymentPercent: settings.advancePaymentPercent,
          allowPartialPayment: settings.allowPartialPayment,
          isTicketRequest: false,
          upiId: settings.upiId,
          upiDisplayName: settings.upiDisplayName || settings.businessName,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not prepare booking summary. Please try again.');
      }

      setPrepared(data as PreparedBooking);
      setStep(2);
    } catch (err) {
      setFormError(formatUserFriendlyError(err));
    } finally {
      setPreparing(false);
    }
  };

  const handleConfirmPaid = async () => {
    if (!prepared || submitting) return;
    setSubmitting(true);
    setFormError('');

    const cleanMobile = mobile.replace(/\D/g, '');
    const packageSummaryNote = [
      `Activity/Combo: ${activity.name}`,
      isCouple
        ? `Pricing: Couple Package (${participants} couple${participants > 1 ? 's' : ''} / ${livePricing.guestCount} guests @ ${formatINR(activity.price)} per couple)`
        : `Pricing: ${participants} participant${participants > 1 ? 's' : ''} @ ${formatINR(activity.price)} per person`,
      `Includes: ${activity.includesText || 'Video & Cab'}`,
      `Cab Departure Slot: ${cabSlot} (Complimentary pickup & drop from Tapovan Office)`,
      notes.trim() ? `Customer Note: ${notes.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    try {
      const bungeeServicePayload: ServiceItem = {
        id: 'bungee-jumping',
        slug: 'bungee-jumping',
        name: `Bungee & Adventure — ${activity.name}`,
        category: 'adventure',
        formType: 'standard',
        shortDescription: activity.description || activity.name,
        description: activity.description || activity.name,
        images: activity.imageUrl ? [activity.imageUrl] : [],
        pricingUnit: activity.pricingType === 'couple' ? 'per_package' : 'per_person',
        basePrice: activity.price,
        priceConfigured: true,
        active: true,
        availableDates: [],
        timeSlots: config.cabDepartureSlots,
        maxDailyBookings: 50,
        instructions: config.pickupDetails,
        safetyRequirements: 'Standard medical & weight eligibility applies at jump site.',
        minAge: 12,
        requiresIdProof: false,
        idRequirementReason: '',
        requiresDrivingLicence: false,
        requiresParticipantPhoto: false,
        itinerary: `Tapovan Office Cab (${cabSlot}) -> Jump Site -> Activity & HD Video -> Return Cab`,
        inclusions: [activity.includesText || 'Video & Cab', 'Complimentary Tapovan Office Cab'],
        exclusions: [],
        duration: '2-3 Hours',
        sortOrder: activity.sortOrder,
      };

      const selectedPkgPayload: ServicePackage = {
        id: activity.id,
        serviceId: 'bungee-jumping',
        name: activity.name,
        description: activity.description || activity.name,
        price: activity.price,
        additionalCharges: 0,
        pricingUnit: activity.pricingType === 'couple' ? 'per_package' : 'per_person',
        duration: `Cab Slot ${cabSlot}`,
        inclusions: [activity.includesText || 'Video & Cab'],
        exclusions: [],
        active: true,
      };

      const record = await submitCustomerBooking({
        bookingId: prepared.bookingId,
        lookupKey: prepared.lookupKey,
        service: bungeeServicePayload,
        selectedPackage: selectedPkgPayload,
        customerName: customerName.trim(),
        mobile: cleanMobile,
        whatsapp: cleanMobile,
        email: '',
        adults: livePricing.guestCount,
        children: 0,
        bookingDate,
        endDate: '',
        rentalDays: 1,
        preferredTime: cabSlot,
        pickupLocation: 'Tapovan Office (Complimentary Cab)',
        scootyModel: '',
        emergencyContact: '',
        travelFrom: '',
        travelTo: '',
        travelClass: '',
        specialRequirements: '',
        additionalNotes: packageSummaryNote,
        offerCode: appliedOffer?.code || '',
        subtotal: prepared.subtotal,
        additionalCharges: prepared.additionalCharges,
        discountAmount: prepared.discountAmount,
        totalAmount: prepared.totalAmount,
        payableNowAmount: prepared.payableNowAmount,
        paymentOption,
        upiIdUsed: settings.upiId || '',
        confirmationMethod: 'i_have_paid_button',
        privacyConsent: true,
        participants: [
          {
            id: 'p_1',
            fullName: customerName.trim(),
            age: '22',
            gender: '',
            mobile: cleanMobile,
            idType: '',
            idNumber: '',
          },
        ],
      });

      setSavedBooking(record);
      setStep(3);
      notify('Booking & payment confirmation submitted for admin verification!', 'success');
    } catch (err) {
      const msg = formatUserFriendlyError(err);
      setFormError(msg);
      notify(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappConfirmUrl = savedBooking
    ? buildWhatsAppLink(
        settings.whatsappNumber,
        [
          'नमस्ते Riddhi Siddhi Yatra Club 🙏',
          'मैंने Bungee Jumping / Adventure Combo की booking submit की है:',
          '',
          `Booking ID: ${savedBooking.bookingId}`,
          `नाम: ${savedBooking.customerName}`,
          `मोबाइल: ${savedBooking.mobile}`,
          `पैकेज: ${activity.name}`,
          `तारीख: ${savedBooking.bookingDate}`,
          `Cab Departure Time: ${cabSlot} (Tapovan Office)`,
          isCouple
            ? `पैकेज प्रकार: Couple Package (${livePricing.guestCount} guests)`
            : `प्रतिभागी: ${participants} person${participants > 1 ? 's' : ''}`,
          `कुल राशि: ${formatINR(savedBooking.totalAmount)}`,
          `भुगतान स्थिति: Payment Verification Pending`,
          '',
          'कृपया मेरी booking verify करके confirm करें। धन्यवाद!',
        ].join('\n')
      )
    : '';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#071B33]/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bungee-booking-modal-title"
    >
      <div className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="bg-[#0B2545] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F97316]">
              Bungee Jumping &amp; Adventure Combos • Step {step} of 3
            </p>
            <h3
              id="bungee-booking-modal-title"
              className="font-display text-base sm:text-lg font-extrabold truncate mt-0.5"
            >
              {activity.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking modal"
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {formError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-900">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="font-semibold leading-relaxed">{formError}</p>
            </div>
          )}

          {/* STEP 1: EASY BOOKING FORM */}
          {step === 1 && (
            <form onSubmit={handleProceedToPayment} noValidate className="space-y-4">
              {/* Selected Activity & Quick Package Switcher */}
              <div className="rounded-2xl bg-[#071B33] text-white p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <label
                      htmlFor="bungee-package-select"
                      className="text-[11px] font-bold uppercase tracking-wider text-[#F5B700] block mb-1"
                    >
                      Selected Activity / Combo Package
                    </label>
                    <select
                      id="bungee-package-select"
                      value={selectedActivityId}
                      onChange={(e) => setSelectedActivityId(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-white text-sm font-bold focus:outline-none focus:border-[#F5B700]"
                    >
                      <optgroup label="Individual Activities" className="text-[#0B2545]">
                        {activeList
                          .filter((a) => a.category === 'individual')
                          .map((a) => (
                            <option key={a.id} value={a.id} className="text-[#0B2545]">
                              {a.name} — {formatINR(a.price)}/person
                            </option>
                          ))}
                      </optgroup>
                      <optgroup label="Special Adventure Combo Packages" className="text-[#0B2545]">
                        {activeList
                          .filter((a) => a.category === 'combo')
                          .map((a) => (
                            <option key={a.id} value={a.id} className="text-[#0B2545]">
                              {a.name} — {formatINR(a.price)}{' '}
                              {a.pricingType === 'couple' ? '(Couple Package)' : '/person'}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[#F5B700] font-semibold">
                    <Video className="w-3.5 h-3.5 text-[#F97316]" />
                    Includes: {activity.includesText || 'Video & Cab'}
                  </span>
                  <span className="font-mono-tabular font-extrabold text-base text-white">
                    {formatINR(activity.price)}{' '}
                    <span className="text-[11px] font-medium text-slate-300">
                      {isCouple ? '(Couple Package)' : '/ person'}
                    </span>
                  </span>
                </div>

                {isCouple && (
                  <p className="text-xs text-amber-200 bg-white/10 rounded-xl px-3 py-2 flex items-center gap-2">
                    <Heart className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                    <span>
                      <strong>Couple Package Rate:</strong> {formatINR(activity.price)} covers both partners (2 guests total) — not charged per person.
                    </span>
                  </p>
                )}
              </div>

              {/* Customer Name & Mobile */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Full Name (आपका नाम) *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Enter your full name"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Mobile / WhatsApp Number *
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value.replace(/[^\d+\s-]/g, ''))}
                    placeholder="10-digit mobile number"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                  />
                </div>
              </div>

              {/* Booking Date & Participant / Couple Count */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    Booking Date (यात्रा तिथि) *
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="date"
                      min={todayIso}
                      value={bookingDate}
                      onChange={(e) => setBookingDate(e.target.value)}
                      className={`w-full min-h-[44px] pl-9 pr-3 py-2 text-sm border rounded-xl focus:outline-none ${
                        isSelectedDateBlocked
                          ? 'border-rose-500 bg-rose-50 text-rose-900'
                          : 'border-slate-300 focus:border-[#0B2545]'
                      }`}
                    />
                  </div>
                  {isSelectedDateBlocked && (
                    <p className="text-[11px] font-semibold text-rose-600 mt-1">
                      This date is blocked by admin. Please select another date.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#0B2545] mb-1">
                    {isCouple
                      ? 'Couple Packages (1 Couple = 2 Guests)'
                      : 'Number of Participants (कितने लोग)'}
                  </label>
                  <div className="flex items-center justify-between min-h-[44px] px-2 border border-slate-300 rounded-xl bg-white">
                    <button
                      type="button"
                      onClick={() => setParticipants((p) => Math.max(1, p - 1))}
                      aria-label="Decrease count"
                      className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-[#0B2545] cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <div className="text-center">
                      <span className="font-mono-tabular text-base font-extrabold text-[#0B2545]">
                        {participants}
                      </span>
                      <span className="ml-1.5 text-xs text-slate-500">
                        {isCouple
                          ? `Couple${participants > 1 ? 's' : ''} (${livePricing.guestCount} guests)`
                          : `Person${participants > 1 ? 's' : ''}`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setParticipants((p) => Math.min(isCouple ? 10 : 20, p + 1))}
                      aria-label="Increase count"
                      className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-[#0B2545] cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Preferred Cab Departure Time */}
              <div>
                <label className="flex items-center gap-1.5 text-xs font-bold text-[#0B2545] mb-1.5">
                  <CarTaxiFront className="w-4 h-4 text-[#EA580C]" />
                  Preferred Cab Departure Time (Tapovan Office Pickup) *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {cabSlots.map((slot) => {
                    const active = cabSlot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setCabSlot(slot)}
                        className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold font-mono-tabular border transition cursor-pointer flex items-center justify-center gap-1.5 ${
                          active
                            ? 'bg-[#0B2545] text-[#F5B700] border-[#0B2545] shadow-xs'
                            : 'bg-[#F4F8FC] text-[#0B2545] border-slate-200 hover:border-[#0B2545]/40'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>{slot}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Message */}
              <div>
                <label className="block text-xs font-bold text-[#0B2545] mb-1">
                  Optional Note (वैकल्पिक संदेश)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Any pickup or participant note (optional)"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                />
              </div>

              {/* Promo Code (only when active offers exist) */}
              {offers.some((o) => o.active) && (
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={offerInput}
                      onChange={(e) => setOfferInput(e.target.value.toUpperCase())}
                      placeholder="Have a promo code?"
                      className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleApplyOffer}
                    className="min-h-[40px] px-4 rounded-xl bg-[#EFF6FF] text-[#0B2545] text-xs font-bold border border-blue-200 hover:bg-blue-100 cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
              )}
              {offerMessage && (
                <p className="text-xs font-semibold text-emerald-700">{offerMessage}</p>
              )}

              {/* Payment Option Toggle (when partial advance is enabled by admin) */}
              {settings.allowPartialPayment &&
                settings.advancePaymentPercent > 0 &&
                settings.advancePaymentPercent < 100 && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPaymentOption('advance')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        paymentOption === 'advance'
                          ? 'bg-[#EFF6FF] border-[#0B2545] text-[#0B2545]'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <p className="text-xs font-extrabold">
                        Pay {settings.advancePaymentPercent}% Advance
                      </p>
                      <p className="font-mono-tabular text-sm font-extrabold text-[#0B2545] mt-0.5">
                        {formatINR(
                          Math.max(
                            1,
                            Math.round(
                              (livePricing.totalAmount * settings.advancePaymentPercent) / 100
                            )
                          )
                        )}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentOption('full')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        paymentOption === 'full'
                          ? 'bg-[#EFF6FF] border-[#0B2545] text-[#0B2545]'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <p className="text-xs font-extrabold">Pay 100% Full</p>
                      <p className="font-mono-tabular text-sm font-extrabold text-[#0B2545] mt-0.5">
                        {formatINR(livePricing.totalAmount)}
                      </p>
                    </button>
                  </div>
                )}

              {/* Safety Eligibility Checkbox */}
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={eligibilityConfirmed}
                  onChange={(e) => setEligibilityConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-[#0B2545]"
                />
                <span>
                  I confirm participants meet standard jump safety eligibility (age 12+ yrs, weight 40–110 kg, medically fit) and understand cab pickup is complimentary from Tapovan Office.
                </span>
              </label>

              {/* Live Summary & CTA */}
              <div className="rounded-2xl bg-[#F4F8FC] border border-blue-200/80 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    {activity.name} ×{' '}
                    {isCouple
                      ? `${participants} Couple Package${participants > 1 ? 's' : ''}`
                      : `${participants} Person${participants > 1 ? 's' : ''}`}
                  </span>
                  <span className="font-mono-tabular font-bold text-[#0B2545]">
                    {formatINR(livePricing.subtotal)}
                  </span>
                </div>
                {livePricing.discountAmount > 0 && (
                  <div className="flex items-center justify-between text-xs text-emerald-700 font-semibold">
                    <span>Promo Discount ({appliedOffer?.code})</span>
                    <span className="font-mono-tabular">-{formatINR(livePricing.discountAmount)}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-blue-200/80 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-[#0B2545]">
                      {paymentOption === 'advance' ? 'Payable Now (Advance)' : 'Total Payable Amount'}
                    </p>
                    {livePricing.remainingAmount > 0 && (
                      <p className="text-[11px] text-slate-500">
                        Total: {formatINR(livePricing.totalAmount)} • Balance at Office:{' '}
                        {formatINR(livePricing.remainingAmount)}
                      </p>
                    )}
                  </div>
                  <span className="font-mono-tabular text-2xl font-extrabold text-[#0B2545]">
                    {formatINR(livePricing.payableNowAmount)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={preparing || isSelectedDateBlocked}
                className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-[#EA580C] to-[#F97316] hover:from-[#d94d08] hover:to-[#ea580c] text-white font-extrabold text-sm tracking-wide shadow-lg disabled:opacity-50 transition cursor-pointer"
              >
                {preparing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating Booking ID &amp; UPI QR...
                  </>
                ) : (
                  <>
                    <span>Proceed to UPI Payment ({formatINR(livePricing.payableNowAmount)})</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* STEP 2: ANIMATED UPI QR & "I HAVE PAID" */}
          {step === 2 && prepared && (
            <div className="space-y-4">
              <PremiumPaymentView
                bookingId={prepared.bookingId}
                customerName={customerName.trim()}
                serviceTitle={activity.name}
                subTitle={`Includes ${activity.includesText || 'Video & Cab'} • ${
                  activity.pricingType === 'couple'
                    ? `${participants} Couple Package${participants > 1 ? 's' : ''} (${livePricing.guestCount} Guests)`
                    : `${livePricing.guestCount} Guest${livePricing.guestCount > 1 ? 's' : ''}`
                }`}
                dateSummary={`${bookingDate} • Tapovan Cab ${cabSlot}`}
                totalAmount={prepared.totalAmount}
                payableNowAmount={prepared.payableNowAmount}
                remainingAmount={Math.max(0, prepared.totalAmount - prepared.payableNowAmount)}
                upiId={settings.upiId}
                upiDisplayName={settings.upiDisplayName || settings.businessName}
                qrDataUrl={prepared.qrDataUrl}
                customQrImageUrl={settings.customQrImageUrl}
                paymentInstructions={settings.paymentInstructions}
                submitting={submitting}
                submitted={false}
                error={formError || null}
                onBack={() => setStep(1)}
                onConfirmPaid={() => void handleConfirmPaid()}
              />
            </div>
          )}

          {/* STEP 3: ANIMATED PAYMENT VERIFICATION PENDING CONFIRMATION */}
          {step === 3 && savedBooking && (
            <div className="space-y-4">
              <PremiumPaymentView
                bookingId={savedBooking.bookingId}
                customerName={savedBooking.customerName}
                serviceTitle={activity.name}
                subTitle={`Includes ${activity.includesText || 'Video & Cab'}`}
                dateSummary={`${savedBooking.bookingDate} • Tapovan Cab ${cabSlot}`}
                totalAmount={savedBooking.totalAmount}
                payableNowAmount={savedBooking.payableNowAmount}
                remainingAmount={Math.max(
                  0,
                  savedBooking.totalAmount - savedBooking.payableNowAmount
                )}
                upiId={settings.upiId}
                upiDisplayName={settings.upiDisplayName || settings.businessName}
                submitting={false}
                submitted={true}
                onConfirmPaid={() => {}}
                whatsappHref={whatsappConfirmUrl}
                onDownloadPdf={() =>
                  generateBrandPdf({
                    template: 'booking_request',
                    booking: savedBooking,
                    settings,
                  })
                }
                onDone={() => onTrackBooking(savedBooking.bookingId, savedBooking.mobile)}
                doneLabel="Track My Booking Status"
              />

              <div className="rounded-2xl bg-[#EFF6FF] border border-blue-200 p-3.5 flex items-start gap-2.5 text-xs text-[#0B2545]">
                <ShieldCheck className="w-4 h-4 text-[#D99B16] shrink-0 mt-0.5" />
                <span>
                  <strong>Complimentary Cab Reminder:</strong> Please report at Tapovan Office 15 minutes before your chosen <strong>{cabSlot}</strong> cab departure slot once admin confirms your booking.
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
