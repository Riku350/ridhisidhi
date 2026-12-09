import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BedDouble,
  Bike,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  MessageCircle,
  Printer,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  BookingLookupRecord,
  BookingStatus,
  PdfTemplateType,
  RentalBookingLookupRecord,
  RentalVehicle,
  RoomBookingLookupRecord,
  RoomItem,
  ServiceItem,
  WebsiteSettings,
} from '../types/models';
import { lookupCustomerBooking } from '../lib/firestoreService';
import {
  formatDateReadable,
  formatTime12Hour,
  lookupBikeRentalBooking,
  RENTAL_STATUS_STEPS,
} from '../lib/bikeRentalService';
import {
  lookupRoomBooking,
  ROOM_BOOKING_STEPS,
  ROOM_CATEGORY_LABELS,
} from '../lib/roomService';
import { buildWhatsAppLink, formatINR } from '../lib/utils';
import { generateBrandPdf, PDF_TEMPLATE_OPTIONS } from '../lib/pdfTemplates';
import { generateBikeRentalPdf } from '../lib/bikeRentalPdf';
import { fromRoomLookupRecord, printRoomBookingPdf } from '../lib/roomBookingPdf';
import { useCustomerAuth } from '../lib/customerAuth';
import { MyBookingsSection } from './MyBookingsSection';

interface TrackBookingPageProps {
  settings: WebsiteSettings;
  services?: ServiceItem[];
  rentalVehicles?: RentalVehicle[];
  rooms?: RoomItem[];
  prefillBookingId?: string;
  prefillMobile?: string;
  onGoToLogin?: () => void;
  onExploreServices?: () => void;
}

const STANDARD_STEPS: BookingStatus[] = [
  'Booking Submitted',
  'Payment Verification Pending',
  'Payment Verified',
  'Booking Confirmed',
  'Service Scheduled',
  'Service Completed',
];

function getStepIndex(status: BookingStatus): number {
  const idx = STANDARD_STEPS.indexOf(status);
  return idx >= 0 ? idx : 1;
}

export function TrackBookingPage({
  settings,
  services = [],
  rentalVehicles = [],
  rooms = [],
  prefillBookingId = '',
  prefillMobile = '',
  onGoToLogin,
  onExploreServices,
}: TrackBookingPageProps) {
  const { isCustomerSignedIn, verifiedMobile10 } = useCustomerAuth();
  const [bookingId, setBookingId] = useState(prefillBookingId);
  const [mobile, setMobile] = useState(prefillMobile || verifiedMobile10);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BookingLookupRecord | null>(null);
  const [rentalResult, setRentalResult] = useState<RentalBookingLookupRecord | null>(null);
  const [roomResult, setRoomResult] = useState<RoomBookingLookupRecord | null>(null);
  const [searched, setSearched] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<PdfTemplateType>('booking_request');

  const runLookup = async (idValue: string, mobileValue: string) => {
    setError('');
    setSearched(false);
    setResult(null);
    setRentalResult(null);
    setRoomResult(null);

    const cleanId = idValue.trim().toUpperCase();
    const cleanMob = mobileValue.replace(/\D/g, '');
    if (!cleanId || !cleanMob) {
      setError('Please enter both your Booking ID and registered mobile number.');
      return;
    }

    setLoading(true);
    try {
      if (cleanId.startsWith('RSRM-')) {
        const roomRecord = await lookupRoomBooking(cleanId, cleanMob);
        setRoomResult(roomRecord);
        setSearched(true);
      } else if (cleanId.startsWith('RSBR-')) {
        const bikeRecord = await lookupBikeRentalBooking(cleanId, cleanMob);
        setRentalResult(bikeRecord);
        setSearched(true);
      } else {
        const record = await lookupCustomerBooking(cleanId, cleanMob);
        setResult(record);
        if (record) {
          setSelectedTemplate(
            record.bookingStatus === 'Booking Confirmed' ||
              record.bookingStatus === 'Service Scheduled' ||
              record.bookingStatus === 'Service Completed'
              ? 'confirmed_voucher'
              : record.paymentStatus === 'Payment Verified'
              ? 'payment_receipt'
              : 'booking_request'
          );
        }
        setSearched(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to look up booking.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (prefillBookingId && prefillMobile) {
      setBookingId(prefillBookingId);
      setMobile(prefillMobile);
      void runLookup(prefillBookingId, prefillMobile);
    } else if (isCustomerSignedIn && verifiedMobile10 && !mobile) {
      setMobile(verifiedMobile10);
    }
  }, [prefillBookingId, prefillMobile, isCustomerSignedIn, verifiedMobile10]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLookup(bookingId, mobile);
  };

  const isNegativeTerminal =
    result &&
    (result.bookingStatus === 'Booking Rejected' ||
      result.bookingStatus === 'Booking Cancelled' ||
      result.paymentStatus === 'Payment Rejected');

  const currentIdx = result ? getStepIndex(result.bookingStatus) : 0;
  const matchedService = result
    ? services.find((s) => s.name === result.serviceName) || null
    : null;

  return (
    <section className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <div className="bg-gradient-to-r from-[#0B2545] to-[#134074] rounded-3xl p-6 sm:p-8 text-white shadow-md">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5B700]">
          My Bookings &amp; Live Status
        </p>
        <h1 className="font-display text-2xl sm:text-4xl font-bold mt-1 tracking-tight">
          {isCustomerSignedIn ? 'My Bookings' : 'My Bookings & Tracker'}
        </h1>
        <p className="mt-2 text-sm sm:text-base text-slate-200 max-w-2xl leading-relaxed">
          {isCustomerSignedIn
            ? 'All bookings linked to your verified mobile number appear below. You can also look up an earlier guest Booking ID anytime.'
            : 'Login with your mobile number OTP to view all your bookings automatically, or enter any Booking ID below.'}
        </p>
      </div>

      {/* Authenticated Customer My Bookings Section */}
      <MyBookingsSection
        settings={settings}
        services={services}
        rentalVehicles={rentalVehicles}
        rooms={rooms}
        onGoToLogin={() => onGoToLogin?.()}
        onExploreServices={onExploreServices}
      />

      <div className="pt-2 space-y-3">
        <h2 className="font-display text-lg font-bold text-[#0B2545]">
          Track by Booking ID
        </h2>
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
        >
        <div className="md:col-span-5">
          <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2545] mb-1.5">
            Booking ID *
          </label>
          <input
            type="text"
            value={bookingId}
            onChange={(e) => setBookingId(e.target.value.toUpperCase())}
            placeholder="e.g. RSSC-..., RSRM-..., or RSBR-..."
            maxLength={32}
            className="w-full min-h-[46px] px-3.5 py-2.5 text-sm font-mono-tabular uppercase border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
          />
        </div>
        <div className="md:col-span-4">
          <label className="block text-xs font-bold uppercase tracking-wider text-[#0B2545] mb-1.5">
            Registered Mobile *
          </label>
          <input
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="10-digit mobile number"
            maxLength={15}
            className="w-full min-h-[46px] px-3.5 py-2.5 text-sm font-mono-tabular border border-slate-300 rounded-xl focus:outline-none focus:border-[#0B2545]"
          />
        </div>
        <div className="md:col-span-3">
          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-[#0B2545] bg-[#F5B700] rounded-xl hover:bg-[#ffca2c] disabled:opacity-60 transition-colors cursor-pointer shadow-xs"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Check Status
          </button>
        </div>
      </form>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-center gap-3 text-sm text-rose-800">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {searched && !result && !rentalResult && !roomResult && !error && (
        <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center space-y-2 shadow-xs">
          <p className="font-display font-bold text-lg text-[#0B2545]">No matching booking found</p>
          <p className="text-sm text-slate-600">
            Double-check both your Booking ID (RSSC-... for Services, RSRM-... for Rooms, or RSBR-... for Bike Rental) and registered mobile number. Need assistance? WhatsApp our desk at{' '}
            <span className="font-mono-tabular font-bold text-[#0B2545]">{settings.whatsappNumber}</span>.
          </p>
        </div>
      )}

      {roomResult && (
        <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-md">
          <div className="p-6 sm:p-7 bg-[#0B2545] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-1.5 font-mono-tabular text-xs font-bold uppercase tracking-wider text-[#F5B700]">
                <BedDouble className="w-4 h-4" />
                {roomResult.bookingId} • Rishikesh Room Booking
              </p>
              <h2 className="font-display text-2xl font-bold text-white mt-1">
                {roomResult.roomName}
              </h2>
              <p className="text-sm text-slate-200 mt-1">
                {roomResult.customerDisplayName} • {ROOM_CATEGORY_LABELS[roomResult.roomCategory]} •{' '}
                {roomResult.checkInDate} → {roomResult.checkOutDate} ({roomResult.nights} night
                {roomResult.nights > 1 ? 's' : ''}, {roomResult.roomsBooked} room
                {roomResult.roomsBooked > 1 ? 's' : ''}, {roomResult.guests} guest
                {roomResult.guests > 1 ? 's' : ''})
              </p>
            </div>
            <div className="sm:text-right bg-white/10 rounded-2xl px-4 py-3 border border-white/15">
              <span className="block text-[11px] uppercase tracking-wider text-slate-300">
                Room Status
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-bold mt-0.5 text-[#F5B700]">
                {roomResult.bookingStatus}
              </span>
              <span className="block text-xs text-slate-200 mt-1">
                Payment: <strong className="text-white">{roomResult.paymentStatus}</strong>
              </span>
            </div>
          </div>

          <div className="p-6 sm:p-7 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#F4F8FC] border border-blue-100">
                <p className="text-slate-500">Room Charges</p>
                <p className="font-mono-tabular font-extrabold text-base text-[#0B2545] mt-0.5">
                  {formatINR(roomResult.roomCharges)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F4F8FC] border border-blue-100">
                <p className="text-slate-500">Total Amount</p>
                <p className="font-mono-tabular font-extrabold text-base text-[#0B2545] mt-0.5">
                  {formatINR(roomResult.totalAmount)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-emerald-800">Paid / Advance</p>
                <p className="font-mono-tabular font-extrabold text-base text-emerald-950 mt-0.5">
                  {formatINR(roomResult.payableNowAmount)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-amber-800">Remaining at Check-in</p>
                <p className="font-mono-tabular font-extrabold text-base text-amber-950 mt-0.5">
                  {formatINR(roomResult.remainingAmount)}
                </p>
              </div>
            </div>

            {roomResult.rejectionReason && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-900">
                <p className="font-bold">Admin Desk Note:</p>
                <p className="mt-1">{roomResult.rejectionReason}</p>
              </div>
            )}

            <div>
              <h3 className="font-display text-base font-bold text-[#0B2545] mb-3">
                Room Booking Progress
              </h3>
              <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {ROOM_BOOKING_STEPS.map((stepLabel, idx) => {
                  const activeIdx = ROOM_BOOKING_STEPS.indexOf(roomResult.bookingStatus);
                  const neg =
                    roomResult.bookingStatus === 'Booking Rejected' ||
                    roomResult.bookingStatus === 'Booking Cancelled';
                  const done = !neg && activeIdx >= idx;
                  const current = !neg && activeIdx === idx;
                  return (
                    <li
                      key={stepLabel}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs ${
                        current
                          ? 'border-[#0B2545] bg-[#EFF6FF] font-bold text-[#0B2545]'
                          : done
                            ? 'border-emerald-200 bg-emerald-50/50 text-slate-800 font-semibold'
                            : 'border-slate-200 bg-slate-50/50 text-slate-400'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold ${
                          done ? 'bg-[#0B2545] text-[#F5B700]' : 'bg-white border border-slate-300'
                        }`}
                      >
                        {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : idx + 1}
                      </span>
                      <span>{stepLabel}</span>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const matchedRoom = rooms.find((r) => r.name === roomResult.roomName);
                  printRoomBookingPdf(
                    fromRoomLookupRecord(roomResult, {
                      roomRules: matchedRoom?.roomRules,
                      checkInTime: matchedRoom?.checkInTime,
                      checkOutTime: matchedRoom?.checkOutTime,
                      location: matchedRoom?.location,
                    }),
                    settings,
                  );
                }}
                className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                Download / Print Room Booking PDF
              </button>
              <a
                href={buildWhatsAppLink(
                  settings.whatsappNumber,
                  `Namaste RIDDHI SIDDHI YATRA CLUB, checking Room Booking ID ${roomResult.bookingId} (${roomResult.roomName}, ${roomResult.checkInDate} to ${roomResult.checkOutDate}).`,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold hover:bg-[#1ebe5d]"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp Support
              </a>
            </div>
          </div>
        </div>
      )}

      {rentalResult && (
        <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-md">
          <div className="p-6 sm:p-7 bg-[#0B2545] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-1.5 font-mono-tabular text-xs font-bold uppercase tracking-wider text-[#F5B700]">
                <Bike className="w-4 h-4" />
                {rentalResult.bookingId} • Bike &amp; Scooty Rental
              </p>
              <h2 className="font-display text-2xl font-bold text-white mt-1">
                {rentalResult.vehicleName}
              </h2>
              <p className="text-sm text-slate-200 mt-1">
                {rentalResult.customerDisplayName} • {formatDateReadable(rentalResult.startDate)} (
                {formatTime12Hour(rentalResult.startTime)}) →{' '}
                {formatDateReadable(rentalResult.returnDate)} (
                {formatTime12Hour(rentalResult.returnTime)})
              </p>
            </div>
            <div className="sm:text-right bg-white/10 rounded-2xl px-4 py-3 border border-white/15">
              <span className="block text-[11px] uppercase tracking-wider text-slate-300">
                Rental Status
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-bold mt-0.5 text-[#F5B700]">
                {rentalResult.bookingStatus}
              </span>
              <span className="block text-xs text-slate-200 mt-1">
                Payment: <strong className="text-white">{rentalResult.paymentStatus}</strong>
              </span>
              <span className="block text-xs text-slate-200 mt-0.5">
                Deposit: <strong className="text-white">{rentalResult.depositStatus}</strong>
              </span>
            </div>
          </div>

          <div className="p-6 sm:p-7 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#F4F8FC] border border-blue-100">
                <p className="text-slate-500">Rental Charges</p>
                <p className="font-mono-tabular font-extrabold text-base text-[#0B2545] mt-0.5">
                  {formatINR(rentalResult.rentalCharges)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-amber-800">Refundable Deposit</p>
                <p className="font-mono-tabular font-extrabold text-base text-amber-950 mt-0.5">
                  {formatINR(rentalResult.securityDeposit)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F4F8FC] border border-blue-100">
                <p className="text-slate-500">Total Required</p>
                <p className="font-mono-tabular font-extrabold text-base text-[#0B2545] mt-0.5">
                  {formatINR(rentalResult.totalRequired)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F4F8FC] border border-blue-100">
                <p className="text-slate-500">Remaining at Pickup</p>
                <p className="font-mono-tabular font-extrabold text-base text-[#0B2545] mt-0.5">
                  {formatINR(rentalResult.remainingAmount)}
                </p>
              </div>
            </div>

            {rentalResult.rejectionReason && (
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-900">
                <p className="font-bold">Admin Desk Note:</p>
                <p className="mt-1">{rentalResult.rejectionReason}</p>
              </div>
            )}

            <div>
              <h3 className="font-display text-base font-bold text-[#0B2545] mb-3">
                9-Stage Bike Rental Verification Progress
              </h3>
              <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {RENTAL_STATUS_STEPS.map((step, idx) => {
                  const activeIdx = RENTAL_STATUS_STEPS.indexOf(rentalResult.bookingStatus);
                  const neg =
                    rentalResult.bookingStatus === 'Booking Rejected' ||
                    rentalResult.bookingStatus === 'Booking Cancelled';
                  const done = !neg && activeIdx >= idx;
                  const current = !neg && activeIdx === idx;
                  return (
                    <li
                      key={step}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs ${
                        current
                          ? 'border-[#0B2545] bg-[#EFF6FF] font-bold text-[#0B2545]'
                          : done
                            ? 'border-emerald-200 bg-emerald-50/50 text-slate-800 font-semibold'
                            : 'border-slate-200 bg-slate-50/50 text-slate-400'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold ${
                          done ? 'bg-[#0B2545] text-[#F5B700]' : 'bg-white border border-slate-300'
                        }`}
                      >
                        {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : idx + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap gap-2.5">
              {(
                [
                  { kind: 'rental_agreement', label: 'Rental Agreement PDF' },
                  { kind: 'rental_invoice', label: 'Rental Invoice & Deposit PDF' },
                  { kind: 'rental_request_receipt', label: 'Booking Receipt PDF' },
                ] as const
              ).map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() =>
                    generateBikeRentalPdf({
                      kind: item.kind,
                      booking: rentalResult,
                      vehicle:
                        rentalVehicles.find((v) => v.name === rentalResult.vehicleName) || null,
                      settings,
                      mode: 'download',
                    })
                  }
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#0B2545] text-white text-xs font-bold hover:bg-[#134074] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#F5B700]" />
                  {item.label}
                </button>
              ))}
              <a
                href={buildWhatsAppLink(
                  settings.whatsappNumber,
                  `Namaste RIDDHI SIDDHI YATRA CLUB, checking Bike Rental Booking ID ${rentalResult.bookingId} (${rentalResult.vehicleName}).`
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold hover:bg-[#1ebe5d]"
              >
                <MessageCircle className="w-4 h-4" />
                WhatsApp Support
              </a>
            </div>
          </div>
        </div>
      )}

      {result && (
        <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-md">
          {/* Royal Navy Summary Header */}
          <div className="p-6 sm:p-7 bg-[#0B2545] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="font-mono-tabular text-xs font-bold uppercase tracking-wider text-[#F5B700]">
                {result.bookingId}
              </p>
              <h2 className="font-display text-2xl font-bold text-white mt-1">
                {result.serviceName}
                {result.packageName ? ` — ${result.packageName}` : ''}
              </h2>
              <p className="text-sm text-slate-200 mt-1">
                {result.customerDisplayName} • {result.bookingDate}
                {result.endDate ? ` to ${result.endDate}` : ''} • {result.guestCount}{' '}
                {result.guestCount === 1 ? 'traveller' : 'travellers'}
              </p>
            </div>
            <div className="sm:text-right bg-white/10 rounded-2xl px-4 py-3 border border-white/15">
              <span className="block text-[11px] uppercase tracking-wider text-slate-300">
                Booking Status
              </span>
              <span
                className={`inline-flex items-center gap-1.5 text-sm font-bold mt-0.5 ${
                  isNegativeTerminal
                    ? 'text-rose-300'
                    : result.bookingStatus === 'Booking Confirmed' ||
                      result.bookingStatus === 'Service Scheduled' ||
                      result.bookingStatus === 'Service Completed'
                    ? 'text-emerald-300'
                    : 'text-[#F5B700]'
                }`}
              >
                {isNegativeTerminal ? (
                  <XCircle className="w-4 h-4" />
                ) : result.paymentStatus === 'Payment Verified' ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Clock className="w-4 h-4" />
                )}
                {result.bookingStatus}
              </span>
              <span className="block text-xs text-slate-200 mt-1">
                Payment: <strong className="text-white">{result.paymentStatus}</strong>
              </span>
            </div>
          </div>

          {result.isTicketRequest && (
            <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 font-medium">
              Ticket Request Notice: Ticket confirmation is subject to live carrier availability and official ticket issuance by our Rishikesh desk.
            </div>
          )}

          {isNegativeTerminal && result.rejectionReason && (
            <div className="mx-6 mt-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-900">
              <p className="font-bold">Admin Desk Note:</p>
              <p className="mt-1">{result.rejectionReason}</p>
            </div>
          )}

          {/* Status Stepper */}
          <div className="p-6 sm:p-7 space-y-6">
            <h3 className="font-display text-base font-bold text-[#0B2545]">
              Status Progress Timeline
            </h3>

            <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {STANDARD_STEPS.map((stepLabel, idx) => {
                const completed = !isNegativeTerminal && idx <= currentIdx;
                const isCurrent = !isNegativeTerminal && idx === currentIdx;
                return (
                  <li
                    key={stepLabel}
                    className={`flex items-center gap-3 p-3 rounded-xl border ${
                      isCurrent
                        ? 'border-[#0B2545] bg-[#EFF6FF]'
                        : completed
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold tabular-nums ${
                        completed
                          ? 'bg-[#0B2545] text-[#F5B700]'
                          : 'bg-white border border-slate-300 text-slate-400'
                      }`}
                    >
                      {completed ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                    </div>
                    <p
                      className={`text-xs font-semibold ${
                        isCurrent
                          ? 'text-[#0B2545]'
                          : completed
                          ? 'text-slate-800'
                          : 'text-slate-400'
                      }`}
                    >
                      {stepLabel}
                    </p>
                  </li>
                );
              })}
            </ol>

            {/* Activity History */}
            {result.timeline && result.timeline.length > 0 && (
              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Verification Log
                </h4>
                {result.timeline.map((entry, idx) => (
                  <div
                    key={`${entry.step}-${idx}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs p-3.5 rounded-xl bg-[#F4F8FC] border border-blue-100"
                  >
                    <div>
                      <span className="font-bold text-[#0B2545]">{entry.step}</span>
                      {entry.note && <span className="text-slate-600"> — {entry.note}</span>}
                    </div>
                    <span className="font-mono-tabular text-slate-500 shrink-0">
                      {new Date(entry.timestamp).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* 5 Brand PDF Templates Section */}
            <div className="pt-5 border-t border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display font-bold text-base text-[#0B2545] flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#D99B16]" />
                    <span>Download Branded PDF Documents</span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Total:{' '}
                    <strong className="text-[#0B2545] tabular-nums">
                      {result.totalAmount > 0 ? formatINR(result.totalAmount) : 'Pending Desk Quote'}
                    </strong>
                    {result.payableNowAmount > 0 && (
                      <>
                        {' '}
                        • Payable/Claimed:{' '}
                        <strong className="text-[#0B2545] tabular-nums">
                          {formatINR(result.payableNowAmount)}
                        </strong>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {PDF_TEMPLATE_OPTIONS.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedTemplate(tpl.id)}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      selectedTemplate === tpl.id
                        ? 'border-[#0B2545] bg-[#EFF6FF] ring-2 ring-[#0B2545]/15'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <p className="text-xs font-bold text-[#0B2545]">{tpl.shortLabel}</p>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    generateBrandPdf({
                      template: selectedTemplate,
                      booking: result,
                      settings,
                      service: matchedService,
                      mode: 'download',
                    })
                  }
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-bold text-white bg-[#0B2545] rounded-xl hover:bg-[#134074] cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#F5B700]" />
                  Download {PDF_TEMPLATE_OPTIONS.find((t) => t.id === selectedTemplate)?.shortLabel} PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    generateBrandPdf({
                      template: selectedTemplate,
                      booking: result,
                      settings,
                      service: matchedService,
                      mode: 'print',
                    })
                  }
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-bold text-[#0B2545] border border-slate-300 bg-white rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Print
                </button>
                <a
                  href={buildWhatsAppLink(
                    settings.whatsappNumber,
                    `Hello Riddhi Siddhi Yatra Club, I am checking on Booking ID ${result.bookingId} (${result.serviceName}).`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-bold text-white bg-[#25D366] rounded-xl hover:bg-[#1ebe5d]"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp Support
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 text-xs text-slate-500">
        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
        <span>
          Protected by rate-limited cryptographic lookup; personal ID documents are never exposed publicly.
        </span>
      </div>
    </section>
  );
}
