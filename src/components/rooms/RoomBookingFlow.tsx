import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BedDouble,
  CalendarDays,
  Check,
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  ShieldAlert,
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
  calculateRoomStayPricing,
  computeRoomAvailabilityForRange,
  getEffectiveTotalRooms,
  getEnabledFacilityLabels,
  prepareRoomBooking,
  ROOM_CATEGORY_LABELS,
  submitRoomBooking,
  type PreparedRoomBookingResult,
} from '../../lib/roomService';
import { ASSET_IMAGES } from '../../lib/defaults';
import { formatUserFriendlyError } from '../../lib/firebase';
import { printRoomBookingPdf } from '../../lib/roomBookingPdf';
import { formatINR, normalizeDigits, todayIsoDate as todayIso } from '../../lib/utils';
import { PremiumPaymentView } from '../PremiumPaymentView';
import { SafeImage } from '../SafeImage';
import { WhatsAppAppSelectorModal } from '../bikeRental/WhatsAppAppSelectorModal';
import { useCustomerAuth } from '../../lib/customerAuth';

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

function formatDayChip(isoDate: string): { dayShort: string; dateShort: string } {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return { dayShort: '', dateShort: isoDate };
  return {
    dayShort: d.toLocaleDateString('en-IN', { weekday: 'short' }),
    dateShort: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
  };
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
  const { isCustomerSignedIn, verifiedMobile10, customerProfile } = useCustomerAuth();
  // Always open Dedicated Customer Room Details Page FIRST
  const [step, setStep] = useState<'details' | 'form' | 'payment' | 'success'>('details');
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  // Simple Room Booking Form state
  const [customerName, setCustomerName] = useState(customerProfile?.name || '');
  const [mobile, setMobile] = useState(verifiedMobile10 || '');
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
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [submittedBookingId, setSubmittedBookingId] = useState('');

  const photos = room.images.length > 0 ? room.images : [ASSET_IMAGES.roomsHero];
  const enabledFacilities = useMemo(() => getEnabledFacilityLabels(room.facilities), [room.facilities]);
  const effectiveTotalRooms = useMemo(() => getEffectiveTotalRooms(room), [room]);

  // Ensure check-out always stays after check-in
  useEffect(() => {
    if (checkInDate && (!checkOutDate || checkOutDate <= checkInDate)) {
      setCheckOutDate(addDaysIso(checkInDate, 1));
    }
  }, [checkInDate, checkOutDate]);

  useEffect(() => {
    if (isCustomerSignedIn && verifiedMobile10 && !mobile) {
      setMobile(verifiedMobile10);
    }
    if (isCustomerSignedIn && customerProfile?.name && !customerName) {
      setCustomerName(customerProfile.name);
    }
  }, [isCustomerSignedIn, verifiedMobile10, customerProfile?.name]);

  // Live real availability calculation for selected dates
  const availability = useMemo(
    () => computeRoomAvailabilityForRange(room, allocations, checkInDate, checkOutDate, roomsBooked),
    [room, allocations, checkInDate, checkOutDate, roomsBooked],
  );

  // Live 14-day calendar preview from Firestore allocations
  const next14DaysAvailability = useMemo(() => {
    const items: Array<{ iso: string; dayShort: string; dateShort: string; freeRooms: number; blocked: boolean }> = [];
    for (let i = 0; i < 14; i++) {
      const iso = addDaysIso(minDate, i);
      const nextIso = addDaysIso(iso, 1);
      const res = computeRoomAvailabilityForRange(room, allocations, iso, nextIso, 1);
      const chip = formatDayChip(iso);
      items.push({
        iso,
        dayShort: chip.dayShort,
        dateShort: chip.dateShort,
        freeRooms: res.availableRooms,
        blocked: !res.isAvailable,
      });
    }
    return items;
  }, [room, allocations, minDate]);

  // Clamp roomsBooked when availability drops (never exceeding real free rooms)
  const maxBookableRooms = Math.max(1, Math.min(effectiveTotalRooms || 1, availability.availableRooms || 1));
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

  // Automatic live pricing preview (weekend, seasonal, extra guest, special discount, promo)
  const liveCalc = useMemo(
    () =>
      calculateRoomStayPricing({
        room,
        stayNights: availability.stayNights,
        roomsBooked,
        guests,
        appliedOffer,
        paymentOption,
        allowPartialPayment: settings.allowPartialPayment,
        advancePaymentPercent: settings.advancePaymentPercent,
      }),
    [room, availability.stayNights, roomsBooked, guests, appliedOffer, paymentOption, settings],
  );

  const displayNightlyRate =
    room.seasonalPriceActive && room.seasonalPrice && room.seasonalPrice > 0
      ? room.seasonalPrice
      : room.pricePerNight;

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
        maintenanceRooms: room.maintenanceRooms || 0,
        maxGuestsPerRoom: room.maxGuestsPerRoom,
        pricePerNight: room.pricePerNight,
        weekendPrice: room.weekendPrice || 0,
        seasonalPrice: room.seasonalPrice || 0,
        seasonalPriceActive: Boolean(room.seasonalPriceActive),
        specialDiscountPercent: room.specialDiscountPercent || 0,
        extraGuestCharge: room.extraGuestCharge || 0,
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
      setError(formatUserFriendlyError(err, 'Unable to lock room availability right now.'));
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
      setError(formatUserFriendlyError(err, 'Unable to submit room booking. Please try again.'));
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

  const handleBackAction = () => {
    if (step === 'payment') {
      setStep('form');
    } else if (step === 'form') {
      setStep('details');
    } else {
      onBack();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 pb-28 sm:pb-12 page-fade">
      {/* Top Back Bar & 4-Step Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <button
          type="button"
          onClick={handleBackAction}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-bold text-[#0B2545] shadow-2xs cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4 text-[#D99B16]" />
          {step === 'payment'
            ? 'Back to Booking Form'
            : step === 'form'
              ? 'Back to Room Details'
              : 'Back to All Rooms'}
        </button>

        <div className="flex items-center gap-1.5 text-[11px] font-bold overflow-x-auto">
          <span
            className={`px-2.5 py-1 rounded-xl whitespace-nowrap ${
              step === 'details' ? 'bg-[#0B2545] text-[#F5B700]' : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            1. Room Details
          </span>
          <span className="text-slate-300">→</span>
          <span
            className={`px-2.5 py-1 rounded-xl whitespace-nowrap ${
              step === 'form'
                ? 'bg-[#0B2545] text-[#F5B700]'
                : step === 'payment' || step === 'success'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-500'
            }`}
          >
            2. Booking Form
          </span>
          <span className="text-slate-300">→</span>
          <span
            className={`px-2.5 py-1 rounded-xl whitespace-nowrap ${
              step === 'payment'
                ? 'bg-[#0B2545] text-[#F5B700]'
                : step === 'success'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-500'
            }`}
          >
            3. UPI Payment
          </span>
          <span className="text-slate-300">→</span>
          <span
            className={`px-2.5 py-1 rounded-xl whitespace-nowrap ${
              step === 'success' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'
            }`}
          >
            4. Request Sent
          </span>
        </div>
      </div>

      {/* =================================================================== */}
      {/* STEP 1: DEDICATED CUSTOMER ROOM DETAILS PAGE (NO FORM MIXED HERE)   */}
      {/* =================================================================== */}
      {step === 'details' && (
        <div className="space-y-5">
          <section className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
            {/* Large Room Photo Gallery */}
            <div className="relative aspect-[16/10] sm:aspect-[16/8] bg-slate-100 overflow-hidden">
              <SafeImage
                src={photos[activePhotoIndex] || photos[0]}
                alt={room.name}
                className="w-full h-full object-cover"
              />
              <div className="absolute top-3.5 left-3.5 flex flex-wrap gap-2">
                <span className="px-3 py-1 rounded-xl bg-[#0B2545]/90 text-[#F5B700] text-xs font-bold backdrop-blur-xs">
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
              {room.specialDiscountPercent && room.specialDiscountPercent > 0 ? (
                <span className="absolute top-3.5 right-3.5 px-3 py-1 rounded-xl bg-[#F5B700] text-[#0B2545] text-xs font-extrabold shadow-xs">
                  {room.specialDiscountPercent}% OFF
                </span>
              ) : null}
            </div>

            {photos.length > 1 && (
              <div className="p-3 flex gap-2 overflow-x-auto bg-slate-50 border-t border-slate-100">
                {photos.map((url, idx) => (
                  <button
                    key={`${url.slice(0, 24)}-${idx}`}
                    type="button"
                    onClick={() => setActivePhotoIndex(idx)}
                    className={`w-20 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition ${
                      idx === activePhotoIndex
                        ? 'border-[#0B2545] ring-2 ring-[#F5B700]/60'
                        : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                  >
                    <SafeImage src={url} alt={`${room.name} photo ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}

            <div className="p-5 sm:p-7 space-y-5">
              {/* Name, Location & Price Per Night */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B2545]">
                    {room.name}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 flex items-start gap-1.5 mt-1.5">
                    <MapPin className="w-4 h-4 text-[#D99B16] shrink-0 mt-0.5" />
                    <span>{room.location}</span>
                  </p>
                </div>

                <div className="sm:text-right rounded-2xl bg-[#0B2545] text-white px-4 py-3 shrink-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#F5B700]">
                    {room.seasonalPriceActive && room.seasonalPrice ? 'Seasonal Price' : 'Per Night Price'}
                  </p>
                  <p className="font-mono-tabular text-2xl font-extrabold text-white">
                    {formatINR(displayNightlyRate)}
                  </p>
                  <p className="text-[11px] text-slate-300">per night / room</p>
                </div>
              </div>

              {/* Extra Pricing Details Strip (Weekend / Special Discount / Extra Guest) */}
              {((room.weekendPrice && room.weekendPrice > 0) ||
                (room.specialDiscountPercent && room.specialDiscountPercent > 0) ||
                (room.extraGuestCharge && room.extraGuestCharge > 0) ||
                (room.additionalCharges && room.additionalCharges > 0)) && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {room.weekendPrice && room.weekendPrice > 0 ? (
                    <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 font-bold">
                      Weekend (Fri–Sat): {formatINR(room.weekendPrice)}/night
                    </span>
                  ) : null}
                  {room.specialDiscountPercent && room.specialDiscountPercent > 0 ? (
                    <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold">
                      Special Room Discount: {room.specialDiscountPercent}% Off
                    </span>
                  ) : null}
                  {room.extraGuestCharge && room.extraGuestCharge > 0 ? (
                    <span className="px-3 py-1.5 rounded-xl bg-[#F4F8FC] border border-blue-200 text-[#0B2545] font-bold">
                      Extra Guest: {formatINR(room.extraGuestCharge)}/night
                    </span>
                  ) : null}
                  {room.additionalCharges && room.additionalCharges > 0 ? (
                    <span className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
                      Service / Cleaning: {formatINR(room.additionalCharges)}/room
                    </span>
                  ) : null}
                </div>
              )}

              {/* Key Specs Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase">
                    <BedDouble className="w-3.5 h-3.5 text-[#D99B16]" />
                    Bed Type
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[#0B2545] mt-1">{room.bedDetails}</p>
                </div>
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase">
                    <Users className="w-3.5 h-3.5 text-[#D99B16]" />
                    Max Guests
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[#0B2545] mt-1">
                    Up to {room.maxGuestsPerRoom} / room
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase">
                    <Clock className="w-3.5 h-3.5 text-[#D99B16]" />
                    Check-in
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[#0B2545] mt-1">{room.checkInTime}</p>
                </div>
                <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 uppercase">
                    <Clock className="w-3.5 h-3.5 text-[#D99B16]" />
                    Check-out
                  </div>
                  <p className="text-xs sm:text-sm font-bold text-[#0B2545] mt-1">{room.checkOutTime}</p>
                </div>
              </div>

              {/* Description */}
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  About This Room / रूम की जानकारी
                </h2>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {room.description}
                </p>
              </div>

              {/* Facilities + Other Facilities */}
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  Room Facilities / सुविधाएँ
                </h2>
                {enabledFacilities.length > 0 || (room.otherFacilities && room.otherFacilities.length > 0) ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {enabledFacilities.map((f) => (
                      <div
                        key={f.key}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs font-bold text-emerald-950"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>{f.label}</span>
                      </div>
                    ))}
                    {(room.otherFacilities || []).map((item, idx) => (
                      <div
                        key={`${item}-${idx}`}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs font-bold text-emerald-950"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Clean standard stay essentials included.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Live Available Dates Preview (Next 14 Days) */}
          <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#0B2545] flex items-center gap-2">
                <CalendarDays className="w-5 h-5 text-[#D99B16]" />
                Available Dates / उपलब्ध तारीखें
              </h2>
              <span className="text-[11px] font-semibold text-slate-500">
                Tap a date to pre-select Check-in
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
              {next14DaysAvailability.map((day) => {
                const isSelected = checkInDate === day.iso;
                return (
                  <button
                    key={day.iso}
                    type="button"
                    disabled={day.blocked}
                    onClick={() => {
                      setCheckInDate(day.iso);
                      setCheckOutDate(addDaysIso(day.iso, 1));
                    }}
                    className={`rounded-2xl border p-2.5 text-center transition cursor-pointer disabled:cursor-not-allowed ${
                      day.blocked
                        ? 'bg-rose-50 border-rose-200 text-rose-800 opacity-75'
                        : isSelected
                          ? 'bg-[#0B2545] border-[#0B2545] text-white'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-950 hover:border-[#0B2545]'
                    }`}
                  >
                    <p className="text-[10px] font-bold uppercase opacity-75">{day.dayShort}</p>
                    <p className="text-xs font-mono-tabular font-extrabold">{day.dateShort}</p>
                    <p
                      className={`text-[10px] font-bold mt-0.5 ${
                        isSelected ? 'text-[#F5B700]' : ''
                      }`}
                    >
                      {day.blocked ? 'Sold Out' : `${day.freeRooms} Free`}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Room Rules */}
          {room.roomRules && (
            <section className="bg-white rounded-3xl border border-amber-200 p-5 sm:p-6 space-y-2 shadow-xs">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#0B2545] flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-600" />
                Room Rules / रूम नियम
              </h2>
              <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
                {room.roomRules
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
              </ul>
            </section>
          )}

          {/* Desktop Bottom Bar: BACK + CONTINUE TO BOOKING */}
          <div className="hidden sm:flex items-center justify-between gap-4 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[48px] px-6 py-3 rounded-2xl border-2 border-slate-300 hover:border-[#0B2545] text-[#0B2545] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition"
            >
              <ArrowLeft className="w-4 h-4" />
              BACK
            </button>

            <button
              type="button"
              disabled={effectiveTotalRooms <= 0 || room.availabilityStatus !== 'available'}
              onClick={() => {
                setStep('form');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="min-h-[48px] px-8 py-3 rounded-2xl bg-[#F5B700] hover:bg-[#e5aa00] disabled:bg-slate-200 disabled:text-slate-500 text-[#0B2545] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer transition"
            >
              CONTINUE TO BOOKING
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Mobile Sticky Bottom Bar: BACK + CONTINUE TO BOOKING */}
          <div className="sm:hidden fixed bottom-16 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 py-2.5 shadow-lg">
            <div className="max-w-5xl mx-auto grid grid-cols-12 gap-2.5">
              <button
                type="button"
                onClick={onBack}
                className="col-span-4 min-h-[46px] px-3 py-2.5 rounded-xl border-2 border-slate-300 text-[#0B2545] font-display font-extrabold text-xs inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                BACK
              </button>
              <button
                type="button"
                disabled={effectiveTotalRooms <= 0 || room.availabilityStatus !== 'available'}
                onClick={() => {
                  setStep('form');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="col-span-8 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#F5B700] hover:bg-[#e5aa00] disabled:bg-slate-200 disabled:text-slate-500 text-[#0B2545] font-display font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                CONTINUE TO BOOKING
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 2: SIMPLE ROOM BOOKING FORM (CLEAN & FAST)                     */}
      {/* =================================================================== */}
      {step === 'form' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Clean Simple Form */}
          <form
            noValidate
            onSubmit={handleProceedToPayment}
            className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden"
          >
            <div className="bg-[#0B2545] text-white px-5 py-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#F5B700]">
                  Simple Room Booking • No Login Required
                </p>
                <h2 className="font-display text-lg font-extrabold mt-0.5">{room.name}</h2>
              </div>
              <span className="text-right shrink-0">
                <span className="block text-base font-mono-tabular font-extrabold text-[#F5B700]">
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

              {/* 1. Customer Name & Mobile */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Name / आपका नाम *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-[#0B2545] focus:border-[#0B2545] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Mobile Number / मोबाइल नंबर *
                  </label>
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="10-digit WhatsApp / Mobile"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-[#0B2545] focus:border-[#0B2545] outline-none"
                  />
                </div>
              </div>

              {/* 2. Check-in & Check-out Dates */}
              <div className="grid grid-cols-2 gap-3.5">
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
                    className="w-full min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] focus:bg-white focus:border-[#0B2545] outline-none"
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
                    className="w-full min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-[#0B2545] focus:bg-white focus:border-[#0B2545] outline-none"
                  />
                </div>
              </div>

              {/* 3. Number of Rooms & Guests */}
              <div className="grid grid-cols-2 gap-3.5">
                <div className="rounded-2xl border border-slate-200 p-3 bg-slate-50/70">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Number of Rooms *
                  </span>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setRoomsBooked((v) => Math.max(1, v - 1))}
                      disabled={roomsBooked <= 1}
                      className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="font-display text-lg font-extrabold text-[#0B2545]">
                      {roomsBooked}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRoomsBooked((v) => Math.min(maxBookableRooms, v + 1))}
                      disabled={roomsBooked >= maxBookableRooms || !availability.isAvailable}
                      className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1.5 text-center">
                    {availability.availableRooms} free for selected dates
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 p-3 bg-slate-50/70">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Number of Guests *
                  </span>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setGuests((v) => Math.max(1, v - 1))}
                      disabled={guests <= 1}
                      className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="font-display text-lg font-extrabold text-[#0B2545]">
                      {guests}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGuests((v) => Math.min(maxGuestsAllowed, v + 1))}
                      disabled={guests >= maxGuestsAllowed}
                      className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0B2545] disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1.5 text-center">
                    Max {maxGuestsAllowed} guests
                  </p>
                </div>
              </div>

              {/* Optional Special Request */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Special Request <span className="text-slate-400 font-normal normal-case">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={specialRequest}
                  onChange={(e) => setSpecialRequest(e.target.value)}
                  placeholder="e.g. Early check-in, ground floor..."
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0B2545] focus:border-[#0B2545] outline-none"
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
                        className="w-full min-h-[42px] pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-bold uppercase text-[#0B2545] outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleApplyPromo}
                      className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0B2545] cursor-pointer"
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

              {/* Payment Choice (Advance vs Full) */}
              {settings.allowPartialPayment &&
                settings.advancePaymentPercent > 0 &&
                settings.advancePaymentPercent < 100 && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setPaymentOption('advance')}
                      className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer ${
                        paymentOption === 'advance'
                          ? 'border-[#D99B16] bg-amber-50/70'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-[#0B2545]">
                        Pay {settings.advancePaymentPercent}% Advance
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">Balance at check-in</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentOption('full')}
                      className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer ${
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

              <button
                type="submit"
                disabled={loading || !availability.isAvailable}
                className="w-full min-h-[50px] py-3.5 px-5 rounded-2xl bg-[#F5B700] hover:bg-[#e5aa00] disabled:opacity-50 text-[#0B2545] font-display font-extrabold text-sm sm:text-base shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Checking Room Availability...
                  </>
                ) : (
                  <>
                    CONFIRM &amp; PAY {formatINR(liveCalc.advancePayment)}
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Right: Complete Booking Summary Card */}
          <aside className="lg:col-span-5 lg:sticky lg:top-24 bg-white rounded-3xl border border-slate-200 p-5 space-y-4 shadow-xs">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className="w-16 h-14 rounded-xl overflow-hidden bg-slate-100 shrink-0">
                <SafeImage src={photos[0]} alt={room.name} className="w-full h-full object-cover" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#D99B16]">
                  Selected Room
                </p>
                <h3 className="font-display font-bold text-base text-[#0B2545] truncate">
                  {room.name}
                </h3>
                <p className="text-[11px] text-slate-500 truncate">{room.location}</p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Check-in → Check-out</span>
                <span className="font-mono-tabular font-bold text-[#0B2545]">
                  {checkInDate} → {checkOutDate}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Total Nights &amp; Rooms</span>
                <span className="font-bold text-[#0B2545]">
                  {liveCalc.nights} night{liveCalc.nights > 1 ? 's' : ''} · {roomsBooked} room{roomsBooked > 1 ? 's' : ''}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Guests</span>
                <span className="font-bold text-[#0B2545]">{guests} Guest{guests > 1 ? 's' : ''}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F4F8FC] border border-blue-100 p-4 space-y-2 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>
                  Room Charges
                  {liveCalc.seasonalApplied
                    ? ' (Seasonal)'
                    : liveCalc.weekendNights > 0
                      ? ` (${liveCalc.weekendNights} wknd)`
                      : ''}
                </span>
                <span className="font-mono-tabular font-bold text-[#0B2545]">
                  {formatINR(liveCalc.roomCharges)}
                </span>
              </div>
              {liveCalc.extraGuestCharges > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Extra Guest ({liveCalc.extraGuests})</span>
                  <span className="font-mono-tabular font-bold text-[#0B2545]">
                    {formatINR(liveCalc.extraGuestCharges)}
                  </span>
                </div>
              )}
              {liveCalc.baseAdditionalCharges > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Additional Charges</span>
                  <span className="font-mono-tabular font-bold text-[#0B2545]">
                    {formatINR(liveCalc.baseAdditionalCharges)}
                  </span>
                </div>
              )}
              {liveCalc.specialDiscountAmount > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Room Special Discount ({room.specialDiscountPercent}%)</span>
                  <span className="font-mono-tabular">- {formatINR(liveCalc.specialDiscountAmount)}</span>
                </div>
              )}
              {liveCalc.promoDiscountAmount > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Promo ({appliedOffer?.code})</span>
                  <span className="font-mono-tabular">- {formatINR(liveCalc.promoDiscountAmount)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-blue-200 flex justify-between text-sm font-extrabold text-[#0B2545]">
                <span>Total Amount</span>
                <span className="font-mono-tabular">{formatINR(liveCalc.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-xs font-bold text-amber-800">
                <span>Advance Payment ({liveCalc.effectiveOption === 'advance' ? 'Pay Now' : 'Full'})</span>
                <span className="font-mono-tabular">{formatINR(liveCalc.advancePayment)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-600">
                <span>Remaining Amount (at Check-in)</span>
                <span className="font-mono-tabular font-bold">{formatINR(liveCalc.remainingAmount)}</span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 2 & STEP 3: ANIMATED PREMIUM PAYMENT & CONFIRMATION VIEW       */}
      {/* =================================================================== */}
      {(step === 'payment' || step === 'success') && prepared && (
        <div className="max-w-2xl mx-auto space-y-4">
          <PremiumPaymentView
            bookingId={submittedBookingId || prepared.bookingId}
            customerName={customerName.trim()}
            serviceTitle={room.name}
            subTitle={`${roomsBooked} Room${roomsBooked > 1 ? 's' : ''} • ${guests} Guest${guests > 1 ? 's' : ''} • ${prepared.nights} Night${prepared.nights > 1 ? 's' : ''}`}
            dateSummary={`${checkInDate} → ${checkOutDate}`}
            totalAmount={prepared.totalAmount}
            payableNowAmount={prepared.payableNowAmount}
            remainingAmount={prepared.remainingAmount}
            upiId={settings.upiId}
            upiDisplayName={settings.upiDisplayName}
            qrDataUrl={prepared.qrDataUrl}
            customQrImageUrl={settings.customQrImageUrl}
            paymentInstructions={settings.paymentInstructions}
            isInquiryOnly={prepared.payableNowAmount <= 0}
            submitting={submitting}
            submitted={step === 'success'}
            error={error}
            onBack={step === 'payment' ? () => setStep('form') : undefined}
            onConfirmPaid={() => void handleConfirmPaid()}
            onDownloadPdf={handleDownloadPdf}
            onDone={() => onGoToTrack(submittedBookingId || prepared.bookingId)}
            doneLabel="Track My Booking"
          />

          {step === 'success' && (
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => setShowWhatsAppModal(true)}
                className="flex-1 py-3.5 px-5 rounded-2xl bg-[#25D366] hover:bg-[#1fb959] text-white font-display font-extrabold text-sm sm:text-base shadow-md flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <MessageCircle className="w-5 h-5" />
                WhatsApp / WhatsApp Business par Details Bhejein
              </button>
              <button
                type="button"
                onClick={onBack}
                className="py-3.5 px-5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#0B2545] font-bold text-sm cursor-pointer"
              >
                Browse More Rooms
              </button>
            </div>
          )}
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
