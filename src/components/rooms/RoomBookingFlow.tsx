import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BedDouble,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
} from 'lucide-react';
import type {
  Offer,
  RoomDateAllocation,
  RoomItem,
  WebsiteSettings,
} from '../../types/models';
import {
  buildHindiRoomWhatsAppMessage,
  computeRoomAvailabilityForRange,
  getEnabledFacilityLabels,
  prepareRoomBooking,
  ROOM_CATEGORY_LABELS,
  submitRoomBooking,
  type PreparedRoomBookingResult,
} from '../../lib/roomService';
import { printRoomBookingPdf } from '../../lib/roomBookingPdf';
import { formatINR, normalizeDigits, todayIsoDate as todayIso } from '../../lib/utils';
import { WhatsAppAppSelectorModal } from '../bikeRental/WhatsAppAppSelectorModal';

interface RoomBookingFlowProps {
  room: RoomItem;
  allocations: RoomDateAllocation[];
  offers: Offer[];
  settings: WebsiteSettings;
  initialCheckIn: string;
  initialCheckOut: string;
  initialGuests: number;
  initialRoomsBooked: number;
  onBack: () => void;
  onBookingCreated: () => Promise<void> | void;
  onGoToTrack: (bookingId: string) => void;
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function RoomBookingFlow({
  room,
  allocations,
  offers,
  settings,
  initialCheckIn,
  initialCheckOut,
  initialGuests,
  initialRoomsBooked,
  onBack,
  onBookingCreated,
  onGoToTrack,
}: RoomBookingFlowProps) {
  const minDate = todayIso();
  const [step, setStep] = useState<'form' | 'payment' | 'success'>('form');
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  // Ultra-short Room Booking Form state
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [checkInDate, setCheckInDate] = useState(initialCheckIn || minDate);
  const [checkOutDate, setCheckOutDate] = useState(
    initialCheckOut && initialCheckOut > (initialCheckIn || minDate)
      ? initialCheckOut
      : addDaysIso(initialCheckIn || minDate, 1),
  );
  const [roomsBooked, setRoomsBooked] = useState(Math.max(1, initialRoomsBooked || 1));
  const [guests, setGuests] = useState(Math.max(1, initialGuests || 2));
  const [specialRequest, setSpecialRequest] = useState('');

  // Optional promo & payment choice
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedOffer, setAppliedOffer] = useState<Offer | null>(null);
  const [promoMessage, setPromoMessage] = useState('');
  const [paymentOption, setPaymentOption] = useState<'full' | 'advance'>(
    settings.allowPartialPayment && settings.advancePaymentPercent > 0 && settings.advancePaymentPercent < 100
      ? 'advance'
      : 'full',
  );

  const [idempotencyKey] = useState(
    () => `rm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
  );
  const [prepared, setPrepared] = useState<PreparedRoomBookingResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [submittedBookingId, setSubmittedBookingId] = useState('');

  const photos = room.images.length > 0 ? room.images : ['/src/assets/images/rooms_hero_rishikesh_1796735200417.jpg'];
  const enabledFacilities = useMemo(() => getEnabledFacilityLabels(room.facilities), [room.facilities]);

  // Ensure check-out always stays after check-in
  useEffect(() => {
    if (checkInDate && (!checkOutDate || checkOutDate <= checkInDate)) {
      setCheckOutDate(addDaysIso(checkInDate, 1));
    }
  }, [checkInDate, checkOutDate]);

  // Live real availability calculation for selected dates
  const availability = useMemo(
    () => computeRoomAvailabilityForRange(room, allocations, checkInDate, checkOutDate, roomsBooked),
    [room, allocations, checkInDate, checkOutDate, roomsBooked],
  );

  // Clamp roomsBooked when availability drops (never exceeding real free rooms)
  const maxBookableRooms = Math.max(1, Math.min(room.totalRooms, availability.availableRooms || 1));
  const maxGuestsAllowed = room.maxGuestsPerRoom * roomsBooked;

  useEffect(() => {
    if (availability.availableRooms > 0 && roomsBooked > availability.availableRooms) {
      setRoomsBooked(availability.availableRooms);
    }
  }, [availability.availableRooms, roomsBooked]);

  useEffect(() => {
    if (guests > maxGuestsAllowed) {
      setGuests(maxGuestsAllowed);
    }
  }, [guests, maxGuestsAllowed]);

  // Automatic live pricing preview
  const liveCalc = useMemo(() => {
    const nights = Math.max(1, availability.nights || 1);
    const roomCharges = Math.round(room.pricePerNight * nights * roomsBooked);
    const additionalCharges = Math.round((room.additionalCharges || 0) * roomsBooked);
    let discountAmount = 0;
    if (appliedOffer && roomCharges + additionalCharges >= appliedOffer.minBookingAmount) {
      discountAmount =
        appliedOffer.discountType === 'percentage'
          ? Math.round(((roomCharges + additionalCharges) * Math.min(appliedOffer.discountValue, 90)) / 100)
          : Math.round(Math.min(appliedOffer.discountValue, roomCharges + additionalCharges));
    }
    const totalAmount = Math.max(0, roomCharges + additionalCharges - discountAmount);
    const allowAdvance =
      settings.allowPartialPayment &&
      settings.advancePaymentPercent > 0 &&
      settings.advancePaymentPercent < 100;
    const effectiveOption: 'full' | 'advance' =
      paymentOption === 'advance' && allowAdvance ? 'advance' : 'full';
    const advancePayment =
      effectiveOption === 'advance' && totalAmount > 0
        ? Math.max(1, Math.round((totalAmount * settings.advancePaymentPercent) / 100))
        : totalAmount;
    const remainingAmount = Math.max(0, totalAmount - advancePayment);
    return {
      nights,
      roomCharges,
      additionalCharges,
      discountAmount,
      totalAmount,
      advancePayment,
      remainingAmount,
      effectiveOption,
    };
  }, [availability.nights, room.pricePerNight, room.additionalCharges, roomsBooked, appliedOffer, paymentOption, settings]);

  const handleApplyPromo = () => {
    const code = promoCodeInput.trim().toUpperCase();
    if (!code) {
      setAppliedOffer(null);
      setPromoMessage('');
      return;
    }
    const match = offers.find(
      (o) =>
        o.active &&
        o.code.toUpperCase() === code &&
        (!o.validUntil || o.validUntil >= minDate),
    );
    if (!match) {
      setAppliedOffer(null);
      setPromoMessage('Promo code is invalid or expired.');
      return;
    }
    if (liveCalc.roomCharges + liveCalc.additionalCharges < match.minBookingAmount) {
      setAppliedOffer(null);
      setPromoMessage(`Minimum stay amount ${formatINR(match.minBookingAmount)} required for ${match.code}.`);
      return;
    }
    setAppliedOffer(match);
    setPromoMessage(`Applied ${match.code}: ${match.title}`);
  };

  const handleProceedToPayment = async (e: React.FormEvent) => {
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
    if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
      setError('Check-out date must be after check-in date.');
      return;
    }
    if (!availability.isAvailable) {
      setError(availability.reason || 'Selected dates are not available for this room.');
      return;
    }
    if (guests < 1 || guests > maxGuestsAllowed) {
      setError(`Maximum ${maxGuestsAllowed} guests allowed for ${roomsBooked} room${roomsBooked > 1 ? 's' : ''}.`);
      return;
    }

    setLoading(true);
    try {
      const roomOccupied = allocations
        .filter((a) => a.roomId === room.id)
        .map((a) => ({
          date: a.date,
          unitNumber: a.unitNumber,
          source: a.source,
        }));

      const prep = await prepareRoomBooking({
        roomId: room.id,
        customerName: customerName.trim(),
        mobile: cleanMobile,
        checkInDate,
        checkOutDate,
        guests,
        roomsBooked,
        totalRooms: room.totalRooms,
        maxGuestsPerRoom: room.maxGuestsPerRoom,
        pricePerNight: room.pricePerNight,
        additionalCharges: room.additionalCharges || 0,
        paymentOption: liveCalc.effectiveOption,
        allowPartialPayment: settings.allowPartialPayment,
        advancePaymentPercent: settings.advancePaymentPercent,
        upiId: settings.upiId,
        upiDisplayName: settings.upiDisplayName,
        idempotencyKey,
        offer: appliedOffer,
        occupiedAllocations: roomOccupied,
      });

      setPrepared(prep);
      setStep('payment');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to lock room availability right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPaid = async () => {
    if (!prepared || submitting || submittedBookingId) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await submitRoomBooking({
        prepared,
        room,
        customerName: customerName.trim(),
        mobile: normalizeDigits(mobile),
        checkInDate,
        checkOutDate,
        guests,
        roomsBooked,
        specialRequest: specialRequest.trim() || undefined,
        offerCode: appliedOffer?.code,
      });
      setSubmittedBookingId(res.bookingId);
      setStep('success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      await onBookingCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit room booking. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const hindiWhatsAppMessage = useMemo(() => {
    if (!prepared) return '';
    return buildHindiRoomWhatsAppMessage({
      bookingId: submittedBookingId || prepared.bookingId,
      customerName: customerName.trim(),
      mobile: normalizeDigits(mobile),
      roomName: room.name,
      checkInDate,
      checkOutDate,
      nights: prepared.nights,
      guests,
      roomsBooked,
      totalAmount: prepared.totalAmount,
      paymentStatus: 'Payment Verification Pending',
    });
  }, [prepared, submittedBookingId, customerName, mobile, room.name, checkInDate, checkOutDate, guests, roomsBooked]);

  const handleCopyBookingId = async () => {
    const id = submittedBookingId || prepared?.bookingId || '';
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      setCopiedId(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!prepared) return;
    printRoomBookingPdf(
      {
        bookingId: submittedBookingId || prepared.bookingId,
        customerName: customerName.trim(),
        mobile: normalizeDigits(mobile),
        roomName: room.name,
        roomCategory: room.category,
        checkInDate,
        checkOutDate,
        nights: prepared.nights,
        guests,
        roomsBooked,
        specialRequest: specialRequest.trim() || undefined,
        roomCharges: prepared.roomCharges,
        additionalCharges: prepared.additionalCharges,
        discountAmount: prepared.discountAmount,
        totalAmount: prepared.totalAmount,
        advancePayment: prepared.advancePayment,
        remainingAmount: prepared.remainingAmount,
        payableNowAmount: prepared.payableNowAmount,
        paymentStatus: 'Payment Verification Pending',
        bookingStatus: 'Payment Verification Pending',
        roomRules: room.roomRules,
        checkInTime: room.checkInTime,
        checkOutTime: room.checkOutTime,
        location: room.location,
      },
      settings,
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
      {/* Top Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <button
          type="button"
          onClick={step === 'payment' ? () => setStep('form') : onBack}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white border border-slate-200 hover:bg-slate-50 text-sm font-bold text-[#0B2545] shadow-2xs cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          {step === 'payment' ? 'Edit Stay Details' : 'Back to All Rooms'}
        </button>

        {/* Simple 3-Step Indicator */}
        <div className="flex items-center gap-2 text-xs font-bold">
          <span
            className={`px-3 py-1.5 rounded-xl ${
              step === 'form' ? 'bg-[#0B2545] text-white' : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            1. Room & Dates
          </span>
          <span className="text-slate-300">→</span>
          <span
            className={`px-3 py-1.5 rounded-xl ${
              step === 'payment'
                ? 'bg-[#0B2545] text-white'
                : step === 'success'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-500'
            }`}
          >
            2. UPI Payment
          </span>
          <span className="text-slate-300">→</span>
          <span
            className={`px-3 py-1.5 rounded-xl ${
              step === 'success' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'
            }`}
          >
            3. Confirmed Request
          </span>
        </div>
      </div>

      {/* =================================================================== */}
      {/* STEP 1: ROOM DETAILS + ULTRA-SHORT ROOM BOOKING FORM                */}
      {/* =================================================================== */}
      {step === 'form' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
          {/* LEFT: Room Photo Gallery & Complete Admin-Configured Room Details */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
              <div className="relative aspect-[16/10] bg-slate-100 overflow-hidden">
                <img
                  src={photos[activePhotoIndex] || photos[0]}
                  alt={room.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-4 left-4 flex flex-wrap gap-2">
                  <span className="px-3 py-1 rounded-xl bg-[#0B2545]/90 text-white text-xs font-bold backdrop-blur-xs">
                    {ROOM_CATEGORY_LABELS[room.category]}
                  </span>
                  <span
                    className={`px-3 py-1 rounded-xl text-xs font-bold backdrop-blur-xs ${
                      availability.isAvailable
                        ? 'bg-emerald-600/95 text-white'
                        : 'bg-rose-600/95 text-white'
                    }`}
                  >
                    {availability.isAvailable
                      ? `${availability.availableRooms} Room${availability.availableRooms > 1 ? 's' : ''} Available`
                      : availability.reason || 'Unavailable'}
                  </span>
                </div>
              </div>

              {photos.length > 1 && (
                <div className="p-3.5 flex gap-2.5 overflow-x-auto bg-slate-50 border-t border-slate-100">
                  {photos.map((url, idx) => (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      onClick={() => setActivePhotoIndex(idx)}
                      className={`w-20 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                        idx === activePhotoIndex
                          ? 'border-[#D99B16] scale-[1.02]'
                          : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img src={url} alt={`${room.name} photo ${idx + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}

              <div className="p-5 sm:p-7 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B2545]">
                      {room.name}
                    </h1>
                    <p className="text-sm text-slate-500 flex items-center gap-1.5 mt-1.5">
                      <MapPin className="w-4 h-4 text-[#D99B16] shrink-0" />
                      {room.location}
                    </p>
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="text-2xl sm:text-3xl font-extrabold text-[#0B2545]">
                      {formatINR(room.pricePerNight)}
                    </div>
                    <p className="text-xs font-semibold text-slate-500">per night / room</p>
                  </div>
                </div>

                {/* Key Specs Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase">
                      <BedDouble className="w-3.5 h-3.5 text-[#0B2545]" />
                      Beds
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-[#0B2545] mt-1">{room.bedDetails}</p>
                  </div>
                  <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase">
                      <Users className="w-3.5 h-3.5 text-[#0B2545]" />
                      Max Guests
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-[#0B2545] mt-1">
                      Up to {room.maxGuestsPerRoom} / room
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase">
                      <Clock className="w-3.5 h-3.5 text-[#0B2545]" />
                      Check-in
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-[#0B2545] mt-1">{room.checkInTime}</p>
                  </div>
                  <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase">
                      <Clock className="w-3.5 h-3.5 text-[#0B2545]" />
                      Check-out
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-[#0B2545] mt-1">{room.checkOutTime}</p>
                  </div>
                </div>

                {/* Description */}
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    About This Room
                  </h2>
                  <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                    {room.description}
                  </p>
                </div>

                {/* ONLY Admin-Enabled Facilities */}
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                    Included Room Facilities
                  </h2>
                  {enabledFacilities.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {enabledFacilities.map((f) => (
                        <div
                          key={f.key}
                          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs font-bold text-emerald-950"
                        >
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{f.label}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Basic stay essentials included. Contact us on WhatsApp for any extra requests.
                    </p>
                  )}
                </div>

                {/* Room Rules */}
                {room.roomRules && (
                  <div className="rounded-2xl bg-amber-50/70 border border-amber-200/80 p-4">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-amber-900 mb-2">
                      Important Check-in & Room Guidelines
                    </h2>
                    <ul className="space-y-1.5 text-xs text-amber-950/90 leading-relaxed">
                      {room.roomRules
                        .split('\n')
                        .map((line) => line.trim())
                        .filter(Boolean)
                        .map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT: Ultra-Short Fast Room Booking Form */}
          <div className="lg:col-span-5 lg:sticky lg:top-24">
            <form
              onSubmit={handleProceedToPayment}
              className="bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden"
            >
              <div className="bg-[#0B2545] text-white px-5 py-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                    Fast Room Booking • No Login Needed
                  </p>
                  <h2 className="font-display text-lg font-extrabold mt-0.5">
                    Reserve Your Stay
                  </h2>
                </div>
                <span className="text-right">
                  <span className="block text-lg font-extrabold text-[#F5B700]">
                    {formatINR(liveCalc.totalAmount)}
                  </span>
                  <span className="text-[10px] text-blue-100">
                    {liveCalc.nights} night{liveCalc.nights > 1 ? 's' : ''} • {roomsBooked} room{roomsBooked > 1 ? 's' : ''}
                  </span>
                </span>
              </div>

              <div className="p-5 space-y-4">
                {error && (
                  <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 text-xs font-semibold text-rose-800 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {!availability.isAvailable && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3.5 text-xs font-semibold text-amber-950 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      {availability.reason || 'Selected dates are unavailable.'}{' '}
                      {availability.blockedDates.length > 0 && (
                        <>Unavailable night(s): {availability.blockedDates.join(', ')}.</>
                      )}
                    </span>
                  </div>
                )}

                {/* Dates */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Check-in Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={minDate}
                      value={checkInDate}
                      onChange={(e) => setCheckInDate(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] focus:bg-white focus:border-[#0B2545] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Check-out Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={addDaysIso(checkInDate || minDate, 1)}
                      value={checkOutDate}
                      onChange={(e) => setCheckOutDate(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] focus:bg-white focus:border-[#0B2545] outline-none"
                    />
                  </div>
                </div>

                {/* Rooms & Guests Steppers */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-slate-200 p-3 bg-slate-50/70">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Rooms *
                    </span>
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setRoomsBooked((v) => Math.max(1, v - 1))}
                        disabled={roomsBooked <= 1}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-display text-base font-extrabold text-[#0B2545]">
                        {roomsBooked}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRoomsBooked((v) => Math.min(maxBookableRooms, v + 1))}
                        disabled={roomsBooked >= maxBookableRooms || !availability.isAvailable}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1.5 text-center">
                      {availability.availableRooms} free for dates
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 p-3 bg-slate-50/70">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                      Guests *
                    </span>
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setGuests((v) => Math.max(1, v - 1))}
                        disabled={guests <= 1}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-display text-base font-extrabold text-[#0B2545]">
                        {guests}
                      </span>
                      <button
                        type="button"
                        onClick={() => setGuests((v) => Math.min(maxGuestsAllowed, v + 1))}
                        disabled={guests >= maxGuestsAllowed}
                        className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1.5 text-center">
                      Max {maxGuestsAllowed} guests
                    </p>
                  </div>
                </div>

                {/* Required Name & Mobile */}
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
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-[#0B2545] focus:border-[#0B2545] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Mobile Number (WhatsApp / Call) *
                  </label>
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-[#0B2545] focus:border-[#0B2545] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Special Request <span className="text-slate-400 font-normal normal-case">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={specialRequest}
                    onChange={(e) => setSpecialRequest(e.target.value)}
                    placeholder="e.g. Early check-in, ground floor, extra mattress..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0B2545] focus:border-[#0B2545] outline-none"
                  />
                </div>

                {/* Optional Promo Code */}
                {offers.some((o) => o.active) && (
                  <div>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={promoCodeInput}
                          onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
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
                    {promoMessage && (
                      <p className={`text-[11px] mt-1 font-semibold ${appliedOffer ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {promoMessage}
                      </p>
                    )}
                  </div>
                )}

                {/* Payment Option (Advance vs Full) */}
                {settings.allowPartialPayment &&
                  settings.advancePaymentPercent > 0 &&
                  settings.advancePaymentPercent < 100 && (
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPaymentOption('advance')}
                        className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                          paymentOption === 'advance'
                            ? 'border-[#D99B16] bg-amber-50/70'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <p className="text-xs font-extrabold text-[#0B2545]">
                          Pay {settings.advancePaymentPercent}% Advance
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Rest at check-in
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentOption('full')}
                        className={`p-3 rounded-2xl border-2 text-left transition-all cursor-pointer ${
                          paymentOption === 'full'
                            ? 'border-[#0B2545] bg-[#F4F8FC]'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <p className="text-xs font-extrabold text-[#0B2545]">Pay Full Amount</p>
                        <p className="text-[11px] text-slate-600 mt-0.5">Zero balance later</p>
                      </button>
                    </div>
                  )}

                {/* Transparent Price Breakdown */}
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>
                      Room Charges ({liveCalc.nights} night{liveCalc.nights > 1 ? 's' : ''} × {formatINR(room.pricePerNight)} × {roomsBooked})
                    </span>
                    <span className="font-bold text-[#0B2545]">{formatINR(liveCalc.roomCharges)}</span>
                  </div>
                  {liveCalc.additionalCharges > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Additional Charges</span>
                      <span className="font-bold text-[#0B2545]">{formatINR(liveCalc.additionalCharges)}</span>
                    </div>
                  )}
                  {liveCalc.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Discount ({appliedOffer?.code})</span>
                      <span>- {formatINR(liveCalc.discountAmount)}</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-blue-200 flex justify-between text-sm font-extrabold text-[#0B2545]">
                    <span>Total Amount</span>
                    <span>{formatINR(liveCalc.totalAmount)}</span>
                  </div>
                  <div className="flex justify-between text-xs font-bold text-amber-800">
                    <span>Payable Now ({liveCalc.effectiveOption === 'advance' ? 'Advance' : 'Full'})</span>
                    <span>{formatINR(liveCalc.advancePayment)}</span>
                  </div>
                  {liveCalc.remainingAmount > 0 && (
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>Remaining at Check-in</span>
                      <span className="font-bold">{formatINR(liveCalc.remainingAmount)}</span>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading || !availability.isAvailable}
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#D99B16] hover:bg-[#c58a10] disabled:opacity-50 text-[#0B2545] font-display font-extrabold text-sm sm:text-base shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Checking Real Room Availability...
                    </>
                  ) : (
                    <>
                      <CalendarDays className="w-4 h-4" />
                      BOOK ROOM • {formatINR(liveCalc.advancePayment)}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 2: UPI QR PAYMENT & "I HAVE PAID" BUTTON                       */}
      {/* =================================================================== */}
      {step === 'payment' && prepared && (
        <div className="max-w-2xl mx-auto bg-white rounded-3xl border border-slate-200 shadow-xl overflow-hidden">
          <div className="bg-[#0B2545] text-white p-6 text-center">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F5B700]/20 text-[#F5B700] text-[11px] font-bold uppercase tracking-wider">
              <QrCode className="w-3.5 h-3.5" />
              Scan & Pay via Any UPI App
            </span>
            <h2 className="font-display text-2xl font-extrabold mt-2">
              Pay {formatINR(prepared.payableNowAmount)}
            </h2>
            <p className="text-xs text-blue-100 mt-1">
              Booking ID: <strong className="text-white">{prepared.bookingId}</strong> • {room.name}
            </p>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {error && (
              <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs font-semibold text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Compact Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 text-xs">
              <div>
                <p className="text-slate-500">Guest</p>
                <p className="font-bold text-[#0B2545] mt-0.5 truncate">{customerName}</p>
              </div>
              <div>
                <p className="text-slate-500">Check-in</p>
                <p className="font-bold text-[#0B2545] mt-0.5">{checkInDate}</p>
              </div>
              <div>
                <p className="text-slate-500">Check-out</p>
                <p className="font-bold text-[#0B2545] mt-0.5">{checkOutDate}</p>
              </div>
              <div>
                <p className="text-slate-500">Rooms / Guests</p>
                <p className="font-bold text-[#0B2545] mt-0.5">
                  {roomsBooked} Rm • {guests} Guests
                </p>
              </div>
            </div>

            {/* Dynamic UPI QR or Custom QR */}
            <div className="flex flex-col items-center text-center space-y-3">
              {prepared.qrDataUrl ? (
                <div className="p-4 rounded-3xl bg-white border-2 border-[#0B2545] shadow-md">
                  <img
                    src={prepared.qrDataUrl}
                    alt={`UPI QR code for ${formatINR(prepared.payableNowAmount)}`}
                    className="w-56 h-56 sm:w-64 sm:h-64 object-contain"
                  />
                </div>
              ) : settings.customQrImageUrl ? (
                <div className="p-4 rounded-3xl bg-white border-2 border-[#0B2545] shadow-md">
                  <img
                    src={settings.customQrImageUrl}
                    alt="Official UPI Payment QR"
                    className="w-56 h-56 sm:w-64 sm:h-64 object-contain"
                  />
                </div>
              ) : (
                <div className="w-full rounded-2xl bg-amber-50 border border-amber-200 p-5 text-sm text-amber-950">
                  <p className="font-bold">Direct UPI ID is not configured yet in Admin Settings.</p>
                  <p className="text-xs mt-1">
                    You can still tap <strong>&ldquo;I HAVE PAID&rdquo;</strong> below to submit your room reservation request and coordinate payment directly with our Rishikesh desk on WhatsApp (+91 {settings.whatsappNumber}).
                  </p>
                </div>
              )}

              {settings.upiId && (
                <p className="text-xs font-bold text-[#0B2545]">
                  UPI ID: <span className="font-mono bg-slate-100 px-2.5 py-1 rounded-lg">{settings.upiId}</span>
                </p>
              )}

              <p className="text-xs text-slate-600 max-w-md leading-relaxed">
                {settings.paymentInstructions ||
                  'Scan using Google Pay, PhonePe, Paytm, or any UPI app. Once completed, tap "I HAVE PAID" below so our admin can verify your payment.'}
              </p>
            </div>

            {/* Manual Verification Notice */}
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-950 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#0B2545] shrink-0 mt-0.5" />
              <span>
                <strong>Manual Payment Verification:</strong> Clicking <strong>&ldquo;I HAVE PAID&rdquo;</strong> submits your room booking with status <strong>Payment Verification Pending</strong>. Your room is officially confirmed only after our Rishikesh admin verifies the payment in our bank/UPI account.
              </span>
            </div>

            <button
              type="button"
              onClick={() => void handleConfirmPaid()}
              disabled={submitting}
              className="w-full py-4 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-display font-extrabold text-base shadow-lg transition-all flex items-center justify-center gap-2.5 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Submitting Payment Verification Request...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" />
                  I HAVE PAID ({formatINR(prepared.payableNowAmount)})
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 3: BOOKING SUCCESS + WHATSAPP TWO-APP SELECTOR + ROOM PDF      */}
      {/* =================================================================== */}
      {step === 'success' && prepared && (
        <div className="max-w-2xl mx-auto bg-white rounded-3xl border border-slate-200 shadow-xl overflow-hidden">
          <div className="bg-gradient-to-br from-[#0B2545] via-[#133A6B] to-[#0B2545] text-white p-7 text-center">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500 text-white flex items-center justify-center mx-auto shadow-lg">
              <Sparkles className="w-8 h-8" />
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold mt-4">
              Thank You! Room Booking Submitted
            </h2>
            <p className="text-sm text-blue-100 mt-1.5 max-w-md mx-auto">
              Your payment confirmation request has been submitted. Our Rishikesh team will manually verify your payment and confirm your stay.
            </p>

            <div className="mt-5 inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-white/10 border border-white/20">
              <span className="text-xs uppercase tracking-wider text-[#F5B700] font-bold">
                Booking ID
              </span>
              <span className="font-mono text-base sm:text-lg font-extrabold tracking-wider">
                {submittedBookingId || prepared.bookingId}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyBookingId()}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer"
                aria-label="Copy Room Booking ID"
              >
                {copiedId ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 text-xs">
              <div>
                <p className="text-slate-500">Room</p>
                <p className="font-bold text-[#0B2545] mt-0.5">{room.name}</p>
              </div>
              <div>
                <p className="text-slate-500">Stay Dates</p>
                <p className="font-bold text-[#0B2545] mt-0.5">
                  {checkInDate} → {checkOutDate}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Total Amount</p>
                <p className="font-bold text-[#0B2545] mt-0.5">{formatINR(prepared.totalAmount)}</p>
              </div>
              <div>
                <p className="text-slate-500">Paid / Advance</p>
                <p className="font-bold text-emerald-700 mt-0.5">{formatINR(prepared.payableNowAmount)}</p>
              </div>
              <div>
                <p className="text-slate-500">Remaining</p>
                <p className="font-bold text-amber-800 mt-0.5">{formatINR(prepared.remainingAmount)}</p>
              </div>
              <div>
                <p className="text-slate-500">Payment Status</p>
                <p className="font-bold text-amber-700 mt-0.5">Verification Pending</p>
              </div>
            </div>

            {/* Action Buttons: WhatsApp Selector + Download PDF + Track */}
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setShowWhatsAppModal(true)}
                className="w-full py-3.5 px-5 rounded-2xl bg-[#25D366] hover:bg-[#1fb959] text-white font-display font-extrabold text-sm sm:text-base shadow-md flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <MessageCircle className="w-5 h-5" />
                WhatsApp / WhatsApp Business par Details Bhejein
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="py-3 px-4 rounded-2xl bg-[#0B2545] hover:bg-[#133A6B] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#F5B700]" />
                  Download Room Booking PDF
                </button>
                <button
                  type="button"
                  onClick={() => onGoToTrack(submittedBookingId || prepared.bookingId)}
                  className="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Track Booking Status
                </button>
              </div>
            </div>

            <div className="text-center pt-2">
              <button
                type="button"
                onClick={onBack}
                className="text-xs font-bold text-slate-500 hover:text-[#0B2545] underline underline-offset-4 cursor-pointer"
              >
                Browse More Rooms in Rishikesh
              </button>
            </div>
          </div>
        </div>
      )}

      {showWhatsAppModal && (
        <WhatsAppAppSelectorModal
          phoneNumber={settings.whatsappNumber}
          message={hindiWhatsAppMessage}
          onClose={() => setShowWhatsAppModal(false)}
        />
      )}
    </div>
  );
}
